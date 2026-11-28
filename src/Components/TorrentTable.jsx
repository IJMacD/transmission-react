import { useMemo, useState } from 'react';
import { ProgressBar } from './ProgressBar';
import { formatBytesPerSecond, formatBytes, formatRatio, countSeeds, formatDuration } from '../util';

export function TorrentTable({ torrents, onTorrentClick = null, onStopClick = null, downloadMode = false }) {
  const [filter, setFilter] = useState("");

  const filtered = useMemo(() => {
    const q = filter.trim().toLowerCase();
    if (!q) {
      return torrents;
    }
    return torrents.filter(t => t.name.toLowerCase().includes(q));
  }, [torrents, filter]);

  return (
    <div className="TorrentTable">
      <div className="TorrentTable-Toolbar">
        <input
          type="search"
          className="TorrentTable-Filter"
          placeholder={downloadMode ? "Filter downloading…" : "Filter uploading…"}
          value={filter}
          onChange={e => setFilter(e.target.value)}
          aria-label={downloadMode ? "Filter downloading torrents" : "Filter uploading torrents"}
        />
        <span className="TorrentTable-Count hint">
          {filtered.length === torrents.length
            ? `${torrents.length}`
            : `${filtered.length} / ${torrents.length}`}
        </span>
      </div>
      {filtered.length === 0 ? (
        <p className="TorrentTable-Empty hint">
          {torrents.length === 0 ? "No torrents." : "No matches for this filter."}
        </p>
      ) : (
        <table>
          <thead>
            <tr>
              <th>Name</th>
              { downloadMode && <th>Download Speed</th> }
              <th>{ downloadMode ? "ETA" : "Upload Speed" }</th>
              <th>Seeds</th>
              <th>Peers</th>
              { !downloadMode && <th>Uploaded</th> }
            </tr>
          </thead>
          <tbody>
            {filtered.map(t => {
              const ratioLimit = t.seedRatioLimit;
              const hasRatioLimit = Number.isFinite(ratioLimit) && ratioLimit > 0;
              const uploadProgress = hasRatioLimit ? t.uploadRatio / ratioLimit : 0;
              const uploadPercentLabel = hasRatioLimit
                ? `${(uploadProgress * 100).toFixed(1)}%`
                : null;

              return (
                <tr key={t.id} onClick={() => onTorrentClick?.(t.id)}>
                  <td>
                    {t.name}{' '}
                    {t.percentDone < 1 && <span className="hint">{(t.percentDone * 100).toFixed(1)}%</span>}
                    { downloadMode && <ProgressBar value={t.percentDone} color="#8F8" /> }
                    { t.percentDone === 1 && uploadPercentLabel && <span className="hint">{uploadPercentLabel}</span>}
                    { !downloadMode && hasRatioLimit && <ProgressBar value={uploadProgress} color="#F88" /> }
                  </td>
                  { downloadMode && <td>{t.rateDownload > 0 && formatBytesPerSecond(t.rateDownload)}</td> }
                  { downloadMode ?
                    <td>{t.percentDone < 1 && t.rateDownload > 0 && <span>{formatDuration(t.desiredAvailable / t.rateDownload)}</span>}</td>
                    :
                    <td>{t.rateUpload > 0 && formatBytesPerSecond(t.rateUpload)}</td>
                  }
                  <td>{countSeeds(t)} {countSeeds(t) > 10 && hasRatioLimit && ratioLimit < t.uploadRatio ? <span onClick={e => { e.stopPropagation(); onStopClick?.(t.id); }}>⚠️</span> : null}</td>
                  <td>{t.peersGettingFromUs + t.peersSendingToUs}</td>
                  { !downloadMode &&
                    <td>
                      {formatBytes(t.uploadedEver)} <span className="hint">({formatRatio(t.uploadRatio)})</span>
                      {hasRatioLimit && t.uploadRatio < ratioLimit && (
                        <> [{formatBytes(ratioLimit * t.sizeWhenDone)} <span className="hint">({formatRatio(ratioLimit)})</span>] </>
                      )}
                    </td>
                  }
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </div>
  );
}
