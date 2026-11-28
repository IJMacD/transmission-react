import { useCallback, useEffect, useState } from "react";
import { useSavedState } from "../hooks/useSavedState";
import { formatBytes } from "../util";

/** @typedef {import('../..').SearchResult} SearchResult */

/**
 * @typedef {{ url: string, type: "json"|"torznab", apiKey: string }} SearchConfig
 */

export function defaultSearchUrl () {
  const host = window.location.hostname === "localhost" ? "nas.home.ijmacd.com" : window.location.hostname;
  return `//${host}/magnet_search.php`;
}

/** @type {SearchConfig} */
export const DEFAULT_SEARCH_CONFIG = {
  url: typeof window !== "undefined" ? defaultSearchUrl() : "/magnet_search.php",
  type: "json",
  apiKey: "",
};

/**
 * @param {string} base
 * @param {Record<string, string>} params
 */
function withParams (base, params) {
  const url = new URL(base, window.location.href);
  for (const [key, value] of Object.entries(params)) {
    if (value != null && value !== "") {
      url.searchParams.set(key, value);
    }
  }
  return url.toString();
}

/**
 * @param {Element} item
 * @param {string} name
 */
function getTorznabAttr (item, name) {
  for (const el of item.getElementsByTagName("*")) {
    if (el.localName === "attr" && el.getAttribute("name") === name) {
      return el.getAttribute("value");
    }
  }
  return null;
}

/**
 * @param {string} xmlText
 * @returns {SearchResult[]}
 */
export function parseTorznabXml (xmlText) {
  const doc = new DOMParser().parseFromString(xmlText, "text/xml");
  if (doc.querySelector("parsererror")) {
    throw new Error("Invalid Torznab response");
  }

  return [...doc.querySelectorAll("item")].map((item, index) => {
    const title = item.querySelector("title")?.textContent || `Result ${index + 1}`;
    const link = item.querySelector("link")?.textContent || "";
    const guid = item.querySelector("guid")?.textContent || "";
    const enclosure = item.querySelector("enclosure")?.getAttribute("url") || "";
    const magnet =
      getTorznabAttr(item, "magneturl") ||
      (link.startsWith("magnet:") ? link : "") ||
      (guid.startsWith("magnet:") ? guid : "") ||
      (enclosure.startsWith("magnet:") ? enclosure : "") ||
      link ||
      enclosure ||
      guid;
    const sizeRaw = getTorznabAttr(item, "size") || item.querySelector("size")?.textContent || "";
    const sizeNum = Number(sizeRaw);
    const seeds = Number(getTorznabAttr(item, "seeders") || getTorznabAttr(item, "seeds") || 0);
    const peers = Number(getTorznabAttr(item, "peers") || 0);
    const leechers = Number(getTorznabAttr(item, "leechers") || Math.max(0, peers - seeds));

    return {
      name: title,
      link: link || magnet,
      magnet,
      size: Number.isFinite(sizeNum) && sizeNum > 0 ? formatBytes(sizeNum) : (sizeRaw || "—"),
      seeds: Number.isFinite(seeds) ? seeds : 0,
      leeches: Number.isFinite(leechers) ? leechers : 0,
    };
  }).filter(r => r.magnet);
}

/**
 * @param {SearchConfig} config
 * @param {AbortSignal} [signal]
 */
export async function probeSearchBackend (config, signal) {
  const url = (config.url || "").trim();
  if (!url) {
    throw new Error("Search URL is not configured");
  }

  let probeUrl;
  if (config.type === "torznab") {
    probeUrl = withParams(url, {
      t: "caps",
      apikey: config.apiKey || "",
    });
  } else {
    // Hit the endpoint itself; empty search may 4xx on some PHP scripts.
    probeUrl = url;
  }

  const response = await fetch(probeUrl, { signal, credentials: "omit" });
  if (!response.ok && response.status !== 404) {
    // 404 on the bare script is still "reachable" for some hosts; real searches report errors.
    if (config.type === "torznab" || response.status >= 500) {
      throw new Error(`Search backend returned ${response.status}`);
    }
  }
  if (config.type === "torznab") {
    const text = await response.text();
    if (!text.includes("<") || text.toLowerCase().includes("unauthorized")) {
      throw new Error("Torznab caps probe failed");
    }
  }
  return true;
}

/**
 * @param {SearchConfig} config
 * @param {string} searchTerm
 * @param {AbortSignal} [signal]
 * @returns {Promise<SearchResult[]>}
 */
export async function runSearch (config, searchTerm, signal) {
  const url = (config.url || "").trim();
  if (!url) {
    throw new Error("Search URL is not configured");
  }

  if (config.type === "torznab") {
    const probeUrl = withParams(url, {
      t: "search",
      q: searchTerm,
      apikey: config.apiKey || "",
    });
    const response = await fetch(probeUrl, { signal, credentials: "omit" });
    if (!response.ok) {
      throw new Error(`Search failed (${response.status})`);
    }
    return parseTorznabXml(await response.text());
  }

  const response = await fetch(withParams(url, { search: searchTerm }), {
    signal,
    credentials: "omit",
  });
  if (!response.ok) {
    throw new Error(`Search failed (${response.status})`);
  }
  const data = await response.json();
  if (!Array.isArray(data)) {
    throw new Error("Search backend returned unexpected JSON");
  }
  return data;
}

/**
 * @param {object} props
 * @param {import('../Transmission').default} props.transmission
 */
export default function SearchPage ({ transmission }) {
  const [searchConfig, setSearchConfig] = useSavedState("TRANSMISSION_SEARCH_CONFIG", DEFAULT_SEARCH_CONFIG);
  const [searchTerm, setSearchTerm] = useState("");
  const [results, setResults] = useState(/** @type {SearchResult[]} */([]));
  const [fetching, setFetching] = useState(false);
  const [error, setError] = useState(/** @type {string?} */(null));
  const [availability, setAvailability] = useState(/** @type {"checking"|"ok"|"down"} */("checking"));
  const [availabilityError, setAvailabilityError] = useState(/** @type {string?} */(null));
  const [addedMessage, setAddedMessage] = useState(/** @type {string?} */(null));
  const [hasSearched, setHasSearched] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [draftConfig, setDraftConfig] = useState(searchConfig);

  const config = {
    ...DEFAULT_SEARCH_CONFIG,
    ...(searchConfig && typeof searchConfig === "object" ? searchConfig : {}),
  };

  const checkAvailability = useCallback(async (nextConfig = config) => {
    setAvailability("checking");
    setAvailabilityError(null);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    try {
      await probeSearchBackend(nextConfig, controller.signal);
      setAvailability("ok");
    } catch (e) {
      setAvailability("down");
      setAvailabilityError(e instanceof Error ? e.message : "Search backend unavailable");
    } finally {
      clearTimeout(timer);
    }
  }, [config.url, config.type, config.apiKey]);

  useEffect(() => {
    checkAvailability();
  }, [checkAvailability]);

  useEffect(() => {
    setDraftConfig(config);
  }, [config.url, config.type, config.apiKey]);

  /**
   * @param {React.FormEvent<HTMLFormElement>} e
   */
  function handleSubmit (e) {
    e.preventDefault();
    if (availability !== "ok" || fetching) {
      return;
    }

    const term = searchTerm.trim();
    if (!term) {
      return;
    }

    setError(null);
    setAddedMessage(null);
    setHasSearched(true);
    setFetching(true);
    setResults([]);

    const controller = new AbortController();
    runSearch(config, term, controller.signal)
      .then(setResults, err => {
        setError(err instanceof Error ? err.message : "Search failed");
        setResults([]);
      })
      .finally(() => setFetching(false));
  }

  /**
   * @param {React.MouseEvent<HTMLAnchorElement>} e
   * @param {SearchResult} item
   */
  function handleClick (e, item) {
    e.preventDefault();

    if (transmission && item.magnet) {
      transmission.addMagnet(item.magnet);
      setAddedMessage(`Added: ${item.name}`);
    }
  }

  function saveSettings (e) {
    e.preventDefault();
    const next = {
      url: draftConfig.url.trim() || defaultSearchUrl(),
      type: draftConfig.type === "torznab" ? "torznab" : "json",
      apiKey: draftConfig.apiKey || "",
    };
    setSearchConfig(next);
    setShowSettings(false);
    setResults([]);
    setHasSearched(false);
    checkAvailability(next);
  }

  const unavailable = availability !== "ok";

  return (
    <div className="SearchPage">
      <div className="SearchPage-Status">
        {availability === "checking" && <p className="hint">Checking search backend…</p>}
        {availability === "down" && (
          <p className="SearchPage-Unavailable">
            Search unavailable{availabilityError ? `: ${availabilityError}` : ""}.
            {" "}Configure a working JSON or Torznab (Jackett/Prowlarr) endpoint below.
          </p>
        )}
        {availability === "ok" && (
          <p className="hint">
            Using {config.type === "torznab" ? "Torznab" : "JSON"} · {config.url}
          </p>
        )}
        <button type="button" className="SearchPage-SettingsToggle" onClick={() => setShowSettings(s => !s)}>
          {showSettings ? "Hide settings" : "Search settings"}
        </button>
      </div>

      {showSettings && (
        <form className="SearchPage-Settings" onSubmit={saveSettings}>
          <label className="SettingsPage-Field">
            <span>Backend URL</span>
            <input
              value={draftConfig.url}
              onChange={e => setDraftConfig(c => ({ ...c, url: e.target.value }))}
              placeholder={defaultSearchUrl()}
            />
          </label>
          <label className="SettingsPage-Field">
            <span>Type</span>
            <select
              value={draftConfig.type}
              onChange={e => setDraftConfig(c => ({
                ...c,
                type: e.target.value === "torznab" ? "torznab" : "json",
              }))}
            >
              <option value="json">PHP / JSON (magnet_search.php)</option>
              <option value="torznab">Torznab (Jackett / Prowlarr)</option>
            </select>
          </label>
          {draftConfig.type === "torznab" && (
            <label className="SettingsPage-Field">
              <span>API key</span>
              <input
                value={draftConfig.apiKey}
                onChange={e => setDraftConfig(c => ({ ...c, apiKey: e.target.value }))}
                placeholder="Optional / required by your indexer"
                autoComplete="off"
              />
            </label>
          )}
          <div className="SettingsPage-Actions">
            <button type="submit">Save</button>
            <button type="button" onClick={() => checkAvailability(draftConfig)}>Test</button>
          </div>
        </form>
      )}

      <form className="SearchForm" onSubmit={handleSubmit}>
        <input
          value={searchTerm}
          onChange={e => setSearchTerm(e.target.value)}
          placeholder="Search Term"
          className="SearchBox"
          disabled={fetching || unavailable}
        />
        <button className="SearchButton" disabled={fetching || unavailable || !searchTerm.trim()}>
          {fetching ? "Searching…" : "Search"}
        </button>
      </form>

      {error && <p className="SearchPage-Error">{error}</p>}
      {addedMessage && <p className="SearchPage-Added">{addedMessage}</p>}

      {!fetching && !error && !hasSearched && availability === "ok" && (
        <p className="hint">Enter a search term to find torrents.</p>
      )}
      {!fetching && !error && hasSearched && results.length === 0 && availability === "ok" && (
        <p className="hint">No results.</p>
      )}

      {results.length > 0 && (
        <table>
          <thead>
            <tr>
              <th>Name</th>
              <th>Size</th>
              <th>Seeds</th>
              <th>Leeches</th>
            </tr>
          </thead>
          <tbody>
            {results.map(item => (
              <tr key={item.link || item.magnet || item.name}>
                <td>
                  <a href={item.magnet} onClick={e => handleClick(e, item)}>{item.name}</a>
                </td>
                <td>{item.size}</td>
                <td>{item.seeds}</td>
                <td>{item.leeches}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
