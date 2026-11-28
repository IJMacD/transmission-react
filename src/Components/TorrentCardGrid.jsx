import { useEffect, useMemo, useRef, useState } from 'react';
import {
  countSeeds,
  formatBytes,
  mimePlaceholderLabel,
  resolveCoverUrl,
  torrentInitials,
} from '../util';

/**
 * @param {object} props
 * @param {import('../..').Torrent[]} props.torrents
 * @param {import('../..').FileSystemMapping[]} props.pathMappings
 * @param {(id: number) => void} [props.onTorrentClick]
 * @param {(id: number) => void} [props.onStartClick]
 * @param {import('../Transmission').default} props.transmission
 */
export function TorrentCardGrid ({
  torrents,
  pathMappings = [],
  onTorrentClick = null,
  onStartClick = null,
  transmission,
}) {
  const [filter, setFilter] = useState("");
  /** @type {[Record<number, string|null>, Function]} */
  const [coverById, setCoverById] = useState({});
  const [brokenIds, setBrokenIds] = useState(/** @type {Record<number, boolean>} */({}));
  const coverByIdRef = useRef(coverById);
  coverByIdRef.current = coverById;

  const filtered = useMemo(() => {
    const q = filter.trim().toLowerCase();
    if (!q) {
      return torrents;
    }
    return torrents.filter(t => t.name.toLowerCase().includes(q));
  }, [torrents, filter]);

  const torrentIdKey = torrents.map(t => t.id).join(",");
  const mappingKey = pathMappings.map(m => `${m.base}->${m.path}`).join("|");
  const mappingKeyRef = useRef(mappingKey);

  // Reset covers when path mappings change so URLs re-resolve.
  useEffect(() => {
    if (mappingKeyRef.current !== mappingKey) {
      mappingKeyRef.current = mappingKey;
      coverByIdRef.current = {};
      setCoverById({});
      setBrokenIds({});
    }
  }, [mappingKey]);

  // Drop cache entries for torrents that left the list.
  useEffect(() => {
    const ids = new Set(torrents.map(t => t.id));
    setCoverById(prev => {
      const keys = Object.keys(prev);
      if (!keys.length) {
        return prev;
      }
      let changed = false;
      const next = {};
      for (const key of keys) {
        const id = Number(key);
        if (ids.has(id)) {
          next[id] = prev[id];
        } else {
          changed = true;
        }
      }
      if (changed) {
        coverByIdRef.current = next;
      }
      return changed ? next : prev;
    });
  }, [torrentIdKey, torrents]);

  useEffect(() => {
    if (!transmission || !torrents.length) {
      return;
    }

    const missingIds = torrents
      .map(t => t.id)
      .filter(id => !(id in coverByIdRef.current));

    if (!missingIds.length) {
      return;
    }

    // Mark as pending (null) so we don't re-request while in flight.
    const pending = { ...coverByIdRef.current };
    for (const id of missingIds) {
      pending[id] = null;
    }
    coverByIdRef.current = pending;

    let cancelled = false;
    transmission.getTorrentFiles(missingIds).then(details => {
      if (cancelled) {
        return;
      }
      setCoverById(prev => {
        const next = { ...prev };
        for (const id of missingIds) {
          if (!(id in next)) {
            next[id] = null;
          }
        }
        for (const t of details) {
          next[t.id] = resolveCoverUrl(t.downloadDir, t.files, pathMappings);
        }
        coverByIdRef.current = next;
        return next;
      });
    }, console.error);

    return () => {
      cancelled = true;
    };
  }, [torrentIdKey, mappingKey, transmission, torrents, pathMappings]);

  return (
    <div className="TorrentCardGrid">
      <div className="TorrentCardGrid-Toolbar">
        <input
          type="search"
          className="TorrentCardGrid-Filter"
          placeholder="Filter finished…"
          value={filter}
          onChange={e => setFilter(e.target.value)}
          aria-label="Filter finished torrents"
        />
        <span className="TorrentCardGrid-Count hint">
          {filtered.length === torrents.length
            ? `${torrents.length}`
            : `${filtered.length} / ${torrents.length}`}
        </span>
      </div>
      {filtered.length === 0 ? (
        <p className="TorrentCardGrid-Empty hint">
          {torrents.length === 0 ? "No finished torrents." : "No matches for this filter."}
        </p>
      ) : (
        <div className="TorrentCardGrid-Scroll">
          <div className="TorrentCardGrid-Grid">
            {filtered.map(t => (
              <TorrentCard
                key={t.id}
                torrent={t}
                coverUrl={brokenIds[t.id] ? null : coverById[t.id]}
                onClick={onTorrentClick}
                onStartClick={onStartClick}
                onImageError={() => setBrokenIds(prev => ({ ...prev, [t.id]: true }))}
              />
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

/**
 * @param {object} props
 * @param {import('../..').Torrent} props.torrent
 * @param {string|null|undefined} props.coverUrl
 * @param {(id: number) => void} [props.onClick]
 * @param {(id: number) => void} [props.onStartClick]
 * @param {() => void} props.onImageError
 */
function TorrentCard ({ torrent, coverUrl, onClick, onStartClick, onImageError }) {
  const seedCount = countSeeds(torrent);
  const showStart = seedCount < 5 && torrent.isFinished && onStartClick;
  const mime = torrent['primary-mime-type'];
  const showCover = typeof coverUrl === "string" && coverUrl.length > 0;

  return (
    <button
      type="button"
      className="TorrentCard"
      onClick={() => onClick?.(torrent.id)}
    >
      <div className="TorrentCard-Media">
        {showCover ? (
          <img
            className="TorrentCard-Image"
            src={coverUrl}
            alt=""
            loading="lazy"
            onError={onImageError}
          />
        ) : (
          <div className="TorrentCard-Placeholder">
            <span className="TorrentCard-Mime">{mimePlaceholderLabel(mime)}</span>
            <span className="TorrentCard-Initials">{torrentInitials(torrent.name)}</span>
          </div>
        )}
        {showStart ? (
          <span
            className="TorrentCard-Start"
            title={`Seeds: ${seedCount}`}
            onClick={e => {
              e.stopPropagation();
              onStartClick(torrent.id);
            }}
            role="button"
          >
            ⚡
          </span>
        ) : null}
      </div>
      <div className="TorrentCard-Body">
        <div className="TorrentCard-Title" title={torrent.name}>{torrent.name}</div>
        <div className="TorrentCard-Meta hint">
          {formatBytes(torrent.totalSize)}
          {typeof torrent.uploadRatio === "number" ? (
            <> · {torrent.uploadRatio.toFixed(2)}×</>
          ) : null}
        </div>
      </div>
    </button>
  );
}
