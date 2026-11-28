import React, { useMemo, useRef, useEffect, useState } from "react";
import { formatBytesPerSecond } from "../util";

/** @type {Record<string, string>} */
const PEER_FLAG_MEANINGS = {
  "?": "Your client unchoked the peer but the peer is not interested",
  D: "Currently downloading from the peer (interested and not choked)",
  d: "Your client wants to download, but peer doesn't want to send (interested and choked)",
  E: "Peer is using Protocol Encryption (all traffic)",
  e: "Peer is using Protocol Encryption (handshake)",
  F: "Peer was involved in a hashfailed piece",
  H: "Peer was obtained through DHT",
  h: "Peer connection established via UDP hole-punching",
  I: "Peer established an incoming connection",
  K: "Peer unchoked your client, but your client is not interested",
  L: "Peer has been or discovered via Local Peer Discovery",
  O: "Optimistic unchoke",
  P: "Peer is communicating and transporting data over uTP",
  S: "Peer is snubbed",
  T: "Peer is connected via µTP (uTP)",
  U: "Currently uploading to the peer (interested and not choked)",
  u: "The peer wants your client to upload, but your client doesn't want to (interested and choked)",
  X: "Peer was included in peer lists obtained through Peer Exchange (PEX)",
};

const CLIENT_BAR_COLORS = [
  "#3b82f6", "#22c55e", "#f59e0b", "#a855f7", "#ef4444",
  "#06b6d4", "#84cc16", "#f97316", "#6366f1", "#14b8a6",
];

export function PeerStats ({ torrents }) {
    const peers = useMemo(() => getPeers(torrents), [torrents]);
    const [showLegend, setShowLegend] = useState(false);

    const ipv4Peers = useMemo(
      () => peers.filter(p => isIPv4(p.address)).sort((a, b) => parseIPv4(a.address) - parseIPv4(b.address)),
      [peers]
    );
    const ipv6Peers = useMemo(
      () => peers.filter(p => isIPv6(p.address)),
      [peers]
    );

    const totalDown = useMemo(
      () => peers.reduce((sum, p) => sum + (p.rateToClient || 0), 0),
      [peers]
    );
    const totalUp = useMemo(
      () => peers.reduce((sum, p) => sum + (p.rateToPeer || 0), 0),
      [peers]
    );

    const clientStats = useMemo(() => buildClientStats(peers), [peers]);

    return (
        <div className="PeerStats">
            <p>Ratio: {ipv6Peers.length} IPv6 / {ipv4Peers.length} IPv4</p>

            <TransferGraphic downloadRate={totalDown} uploadRate={totalUp} />

            <ClientStatsSection stats={clientStats} />

            <div className="PeerStats-LegendToggle">
              <button type="button" onClick={() => setShowLegend(open => !open)}>
                {showLegend ? "Hide flag legend" : "Show flag legend"}
              </button>
            </div>
            {showLegend && (
              <dl className="PeerStats-FlagLegend">
                {Object.entries(PEER_FLAG_MEANINGS).map(([flag, meaning]) => (
                  <div key={flag} className="PeerStats-FlagLegend-Row">
                    <dt><code>{flag}</code></dt>
                    <dd>{meaning}</dd>
                  </div>
                ))}
              </dl>
            )}

            {ipv6Peers.length > 0 && (
              <>
                <h2>IPv6 ({ipv6Peers.length})</h2>
                <PeerTable peers={ipv6Peers} />
              </>
            )}

            {ipv4Peers.length > 0 && (
              <>
                <h2>IPv4 ({ipv4Peers.length})</h2>
                <PeerTable peers={ipv4Peers} showTorrentNames />
              </>
            )}

            <h2>IPv4 map</h2>
            <IPv4Map peers={ipv4Peers} />
        </div>
    );
}

/**
 * @param {object} props
 * @param {number} props.downloadRate
 * @param {number} props.uploadRate
 * @param {boolean} [props.compact]
 */
function TransferGraphic ({ downloadRate, uploadRate, compact = false }) {
  const canvasRef = useRef(/** @type {HTMLCanvasElement?} */(null));
  const ratesRef = useRef({ downloadRate, uploadRate });
  ratesRef.current = { downloadRate, uploadRate };

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) {
      return;
    }

    const ctx = canvas.getContext("2d");
    if (!ctx) {
      return;
    }

    /** @type {{ x: number, y: number, vx: number, kind: "down"|"up", size: number }[]} */
    let particles = [];
    let spawnAccDown = 0;
    let spawnAccUp = 0;
    let raf = 0;
    let last = performance.now();
    let width = 0;
    let height = 0;
    let dpr = 1;
    const cssHeight = compact ? 28 : 96;
    /** Compact cells must stay fixed so table layout cannot stretch them. */
    const compactWidth = 72;
    /** Reference width for the full chart's original absolute px/s feel. */
    const REFERENCE_WIDTH = 800;
    /** Full chart only — mini spawn is scaled separately so density stays readable. */
    const fullSpawnFactor = 28;

    function resize () {
      const parent = canvas.parentElement;
      const cssWidth = compact
        ? compactWidth
        : Math.max(280, parent?.clientWidth || canvas.clientWidth || 280);
      dpr = window.devicePixelRatio || 1;
      width = cssWidth;
      height = cssHeight;
      canvas.width = Math.floor(cssWidth * dpr);
      canvas.height = Math.floor(cssHeight * dpr);
      canvas.style.width = `${cssWidth}px`;
      canvas.style.height = `${cssHeight}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }

    /**
     * Log-scaled activity in ~[0, 1] for rates from ~0 to ~50 MB/s.
     * @param {number} rate
     */
    function activity (rate) {
      if (!(rate > 0)) {
        return 0;
      }
      return Math.min(1, Math.log1p(rate / 1024) / Math.log1p((50 * 1024 * 1024) / 1024));
    }

    /**
     * Full chart keeps the original absolute px/s. Mini chart is slowed so
     * pieces take about as long to cross as on a full chart of REFERENCE_WIDTH.
     * @param {number} rate
     */
    function particleSpeed (rate) {
      const a = activity(rate);
      const absolutePxPerSec = 30 + a * 180 + Math.random() * 30;
      if (!compact) {
        return absolutePxPerSec;
      }
      return absolutePxPerSec * (width / REFERENCE_WIDTH);
    }

    function spawn (kind, midY) {
      const above = kind === "down";
      const rate = kind === "down" ? ratesRef.current.downloadRate : ratesRef.current.uploadRate;
      // Download: right→left above the line. Upload: left→right below.
      const goingLeft = kind === "down";
      const band = compact ? height * 0.32 : height * 0.28;
      const yOffset = compact
        ? 3 + Math.random() * band
        : 8 + Math.random() * band;
      particles.push({
        x: goingLeft ? width + 6 : -6,
        y: midY + (above ? -1 : 1) * yOffset,
        vx: (goingLeft ? -1 : 1) * particleSpeed(rate),
        kind,
        // Mini dots stay small so they read as discrete pieces, not a solid streak.
        size: compact ? (0.7 + Math.random() * 0.7) : (2.5 + Math.random() * 2.5),
      });
    }

    function frame (now) {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const midY = height / 2;
      const downA = activity(ratesRef.current.downloadRate);
      const upA = activity(ratesRef.current.uploadRate);

      // Mini: lower spawn with speed so particles don't pack into a solid line.
      const spawnFactor = compact
        ? fullSpawnFactor * (compactWidth / REFERENCE_WIDTH)
        : fullSpawnFactor;

      spawnAccDown += downA * spawnFactor * dt;
      spawnAccUp += upA * spawnFactor * dt;
      while (spawnAccDown >= 1) {
        spawnAccDown -= 1;
        spawn("down", midY);
      }
      while (spawnAccUp >= 1) {
        spawnAccUp -= 1;
        spawn("up", midY);
      }

      ctx.clearRect(0, 0, width, height);

      ctx.strokeStyle = "#cbd5e1";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(0, midY);
      ctx.lineTo(width, midY);
      ctx.stroke();

      if (!compact) {
        ctx.fillStyle = "#64748b";
        ctx.font = "11px system-ui, sans-serif";
        ctx.textAlign = "left";
        ctx.fillText(`⬇️ ${formatBytesPerSecond(ratesRef.current.downloadRate)}`, 8, 14);
        ctx.textAlign = "right";
        ctx.fillText(`⬆️ ${formatBytesPerSecond(ratesRef.current.uploadRate)}`, width - 8, height - 6);
      }

      particles = particles.filter(p => {
        p.x += p.vx * dt;
        if (p.kind === "down" && p.x < -10) {
          return false;
        }
        if (p.kind === "up" && p.x > width + 10) {
          return false;
        }
        ctx.beginPath();
        ctx.fillStyle = p.kind === "down" ? "#22c55e" : "#ef4444";
        ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
        ctx.fill();
        return true;
      });

      raf = requestAnimationFrame(frame);
    }

    resize();
    /** @type {ResizeObserver?} */
    let ro = null;
    if (!compact && canvas.parentElement) {
      ro = new ResizeObserver(resize);
      ro.observe(canvas.parentElement);
    }
    raf = requestAnimationFrame(frame);

    return () => {
      cancelAnimationFrame(raf);
      ro?.disconnect();
    };
  }, [compact]);

  if (compact) {
    return (
      <canvas
        ref={canvasRef}
        className="PeerStats-TransferCanvas PeerStats-TransferCanvas--compact"
        aria-label="Peer transfer rates"
        title={`⬇️ ${formatBytesPerSecond(downloadRate)} · ⬆️ ${formatBytesPerSecond(uploadRate)}`}
      />
    );
  }

  return (
    <div className="PeerStats-Transfer">
      <h2>Transfer</h2>
      <canvas ref={canvasRef} className="PeerStats-TransferCanvas" aria-label="Peer transfer rates animation" />
      <p className="hint">Green pieces move right→left above the line (download). Red pieces move left→right below (upload). Density and speed scale with log(rate).</p>
    </div>
  );
}

/**
 * @param {object} props
 * @param {{ family: string, count: number, versions: { version: string, count: number }[] }[]} props.stats
 */
function ClientStatsSection ({ stats }) {
  if (!stats.length) {
    return null;
  }

  const maxCount = Math.max(...stats.map(s => s.count));

  return (
    <div className="PeerStats-Clients">
      <h2>Clients</h2>
      <p className="hint">Bar width is proportional to peer count; each bar is split horizontally by version.</p>
      <ul className="PeerStats-ClientList">
        {stats.map((row, index) => {
          const widthPct = maxCount > 0 ? (row.count / maxCount) * 100 : 0;
          const color = CLIENT_BAR_COLORS[index % CLIENT_BAR_COLORS.length];
          return (
            <li key={row.family} className="PeerStats-ClientRow">
              <div className="PeerStats-ClientLabel">
                <span className="PeerStats-ClientName">{row.family}</span>
                <span className="hint">{row.count}</span>
              </div>
              <div className="PeerStats-ClientBarTrack">
                <div className="PeerStats-ClientBar" style={{ width: `${Math.max(widthPct, 4)}%` }}>
                  {row.versions.map((ver, vIndex) => {
                    const segPct = row.count > 0 ? (ver.count / row.count) * 100 : 0;
                    const shade = 1 - (vIndex / Math.max(row.versions.length, 1)) * 0.35;
                    return (
                      <div
                        key={`${row.family}-${ver.version}`}
                        className="PeerStats-ClientSegment"
                        style={{
                          width: `${segPct}%`,
                          background: color,
                          filter: `brightness(${shade})`,
                        }}
                        title={`${row.family} ${ver.version}: ${ver.count}`}
                      >
                        {segPct >= 14 ? ver.version : ""}
                      </div>
                    );
                  })}
                </div>
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/**
 * @param {object} props
 * @param {any[]} props.peers
 * @param {boolean} [props.showTorrentNames]
 */
function PeerTable ({ peers, showTorrentNames = false }) {
  return (
    <div className="PeerStats-TableWrap">
      <table className="PeerStats-Table">
        <thead>
          <tr>
            <th>Address</th>
            <th>Client</th>
            <th>Transfer</th>
            <th>Down</th>
            <th>Up</th>
            <th>Flags</th>
            <th>Torrents</th>
            {showTorrentNames && <th>Names</th>}
          </tr>
        </thead>
        <tbody>
          {peers.map(p => (
              <tr key={`${p.address}:${p.port}`}>
                <td>
                  <img
                    src={`https://dbip.ijmacd.com/ip/${p.address}.png`}
                    alt=""
                    className="TorrentDetails-PeerFlag"
                    onError={(e) => { e.currentTarget.style.display = "none"; }}
                  />
                  [{p.address}]:{p.port}
                </td>
                <td>{p.clientName || "—"}</td>
                <td className="PeerStats-TransferCell">
                  <TransferGraphic
                    downloadRate={p.rateToClient || 0}
                    uploadRate={p.rateToPeer || 0}
                    compact
                  />
                </td>
                <td className={p.rateToClient > 0 ? "PeerStats-Rate PeerStats-Rate--down" : "PeerStats-Rate"}>
                  {p.rateToClient > 0 ? formatBytesPerSecond(p.rateToClient) : "—"}
                </td>
                <td className={p.rateToPeer > 0 ? "PeerStats-Rate PeerStats-Rate--up" : "PeerStats-Rate"}>
                  {p.rateToPeer > 0 ? formatBytesPerSecond(p.rateToPeer) : "—"}
                </td>
                <td>
                  <PeerFlagStr flagStr={p.flagStr} />
                </td>
                <td>{p.torrents.length} {_n(p.torrents.length, "torrent")}</td>
                {showTorrentNames && (
                  <td className="PeerStats-TorrentNames">
                    {p.torrents.map(t => t.name).join(", ")}
                  </td>
                )}
              </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/**
 * @param {object} props
 * @param {string} [props.flagStr]
 */
function PeerFlagStr ({ flagStr }) {
  if (!flagStr) {
    return <span className="hint">—</span>;
  }

  return (
    <span className="PeerStats-Flags" title={describeFlagStr(flagStr)}>
      {[...flagStr].map((flag, index) => (
        <abbr
          key={`${flag}-${index}`}
          className="PeerStats-Flag"
          title={PEER_FLAG_MEANINGS[flag] || `Unknown flag: ${flag}`}
        >
          {flag}
        </abbr>
      ))}
    </span>
  );
}

/**
 * @param {string} flagStr
 */
function describeFlagStr (flagStr) {
  return [...flagStr]
    .map(flag => `${flag}: ${PEER_FLAG_MEANINGS[flag] || "Unknown"}`)
    .join("\n");
}

function IPv4Map ({ peers }) {
    /** @type {import("react").MutableRefObject<HTMLCanvasElement?>} */
    const ref = useRef(null);
    const wrapRef = useRef(/** @type {HTMLDivElement?} */(null));
    const [size, setSize] = useState(320);

    useEffect(() => {
      const el = wrapRef.current;
      if (!el) {
        return;
      }
      const update = () => {
        const next = Math.max(200, Math.floor(el.clientWidth));
        setSize(next);
      };
      update();
      const ro = new ResizeObserver(update);
      ro.observe(el);
      return () => ro.disconnect();
    }, []);

    useEffect(() => {
        if (!ref.current) {
          return;
        }

        const pixelWidth = size * devicePixelRatio;
        const pixelHeight = size * devicePixelRatio;

        const ctx = ref.current.getContext("2d");

        if (!ctx) {
            return;
        }

        ref.current.width = pixelWidth;
        ref.current.height = pixelHeight;
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.globalAlpha = 0.5;

        for (const peer of peers) {
            const octets = peer.address.split(".").map(s => parseInt(s, 10));

            let [x, y, w, h] = ipv4Block2Area(octets.slice(0,1), pixelWidth, pixelHeight);

            ctx.fillStyle = "#CFC";
            ctx.fillRect(x, y, w, h);

            [x, y, w, h] = ipv4Block2Area(octets.slice(0,2), pixelWidth, pixelHeight);

            ctx.fillStyle = "#8C8";
            ctx.fillRect(x, y, w, h);
        }

        markReserved(ctx, [0], pixelWidth, pixelHeight);
        markReserved(ctx, [10], pixelWidth, pixelHeight);
        for (let i = 64; i < 128; i++) {
            markReserved(ctx, [100,i], pixelWidth, pixelHeight);
        }
        markReserved(ctx, [127], pixelWidth, pixelHeight);
        markReserved(ctx, [169,254], pixelWidth, pixelHeight);
        for (let i = 16; i < 32; i++) {
            markReserved(ctx, [172,i], pixelWidth, pixelHeight);
        }
        markReserved(ctx, [192,168], pixelWidth, pixelHeight);
        markReserved(ctx, [198,18], pixelWidth, pixelHeight);
        markReserved(ctx, [198,19], pixelWidth, pixelHeight);
        for (let i = 224; i < 256; i++) {
            markReserved(ctx, [i], pixelWidth, pixelHeight);
        }
    }, [peers, size]);

    return (
      <div ref={wrapRef} className="PeerStats-MapWrap">
        <canvas ref={ref} className="PeerStats-Map" style={{ width: size, height: size, maxWidth: "100%" }} />
      </div>
    );
}

/**
 * Mark a /8 octet as reserved
 * @param {CanvasRenderingContext2D} ctx
 * @param {number[]} octets
 * @param {number} width
 * @param {number} height
 */
function markReserved (ctx, octets, width, height) {
    const [x, y, w, h] = ipv4Block2Area(octets, width, height);

    ctx.strokeStyle = "#F00";
    ctx.lineWidth = devicePixelRatio;

    ctx.beginPath();

    ctx.moveTo(x, y);
    ctx.lineTo(x + w, y + h);
    ctx.moveTo(x, y + h);
    ctx.lineTo(x + w, y);

    ctx.stroke();
}

/**
 * @param {number[]} octets
 * @param {number} width
 * @param {number} height
 */
function ipv4Block2Area (octets, width, height) {
    let x = 0;
    let y = 0;

    let dX = width;
    let dY = height;

    for (let ii = 0; ii < octets.length; ii++) {
        dX /= 16;
        dY /= 16;

        const i = octets[ii] % 16;
        const j = (octets[ii] / 16) | 0;

        x += i * dX;
        y += j * dY;
    }

    return [x, y, dX, dY];
}

/**
 * @param {string} [clientName]
 * @returns {{ family: string, version: string }}
 */
export function parseClientName (clientName) {
  const raw = (clientName || "").trim() || "Unknown";
  const match = raw.match(/^(.*?)[/ ]+v?(\d+(?:\.\d+)*)\s*(.*)$/i);
  if (match) {
    const family = match[1].trim() || "Unknown";
    const version = `${match[2]}${match[3] ? match[3] : ""}`.trim();
    return { family, version: version || "—" };
  }
  return { family: raw, version: "—" };
}

/**
 * @param {string} version
 * @returns {number[]|null}
 */
export function parseSemverParts (version) {
  const match = String(version).match(/\d+(?:\.\d+)*/);
  if (!match) {
    return null;
  }
  return match[0].split(".").map(part => parseInt(part, 10));
}

/**
 * Ascending semver compare. Non-numeric versions sort after numeric ones.
 * @param {string} a
 * @param {string} b
 */
export function compareSemver (a, b) {
  const partsA = parseSemverParts(a);
  const partsB = parseSemverParts(b);
  if (!partsA && !partsB) {
    return String(a).localeCompare(String(b));
  }
  if (!partsA) {
    return 1;
  }
  if (!partsB) {
    return -1;
  }
  const len = Math.max(partsA.length, partsB.length);
  for (let i = 0; i < len; i++) {
    const diff = (partsA[i] || 0) - (partsB[i] || 0);
    if (diff !== 0) {
      return diff;
    }
  }
  return String(a).localeCompare(String(b));
}

/**
 * @param {any[]} peers
 */
function buildClientStats (peers) {
  /** @type {Map<string, Map<string, number>>} */
  const byFamily = new Map();

  for (const peer of peers) {
    const { family, version } = parseClientName(peer.clientName);
    if (!byFamily.has(family)) {
      byFamily.set(family, new Map());
    }
    const versions = byFamily.get(family);
    versions.set(version, (versions.get(version) || 0) + 1);
  }

  return [...byFamily.entries()]
    .map(([family, versions]) => {
      const versionRows = [...versions.entries()]
        .map(([version, count]) => ({ version, count }))
        .sort((a, b) => compareSemver(a.version, b.version));
      const count = versionRows.reduce((sum, row) => sum + row.count, 0);
      return { family, count, versions: versionRows };
    })
    .sort((a, b) => b.count - a.count || a.family.localeCompare(b.family));
}

function getPeers(torrents) {
    const map = new Map();

    for (const torrent of torrents) {
        for (const peer of torrent.peers) {
            const key = `[${peer.address}]:${peer.port}`;

            if (map.has(key)) {
                const p = map.get(key);
                p.torrents.push(torrent);
                p.rateToClient = (p.rateToClient || 0) + (peer.rateToClient || 0);
                p.rateToPeer = (p.rateToPeer || 0) + (peer.rateToPeer || 0);
            } else {
                map.set(key, {
                  ...peer,
                  rateToClient: peer.rateToClient || 0,
                  rateToPeer: peer.rateToPeer || 0,
                  torrents: [torrent],
                });
            }
        }
    }

    return [...map.values()];
}

/**
 *
 * @param {string} address
 */
function isIPv4 (address) {
    return address.indexOf(":") === -1;
}

/**
 *
 * @param {string} address
 */
function isIPv6 (address) {
    return address.indexOf(":") !== -1;
}

/**
 * @param {string} address
 */
function parseIPv4 (address) {
    const octets = address.split(".").map(s => parseInt(s, 10));

    return (octets[0] * Math.pow(2,24)) + (octets[1] << 16) + (octets[2] << 8) + octets[3];
}

/**
 * @param {number} n
 * @param {string} term
 * @param {string} plural
 */
function _n (n, term, plural = `${term}s`) {
    return n === 1 ? term : plural;
}
