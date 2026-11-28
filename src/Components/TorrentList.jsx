import { countSeeds, formatBytes, formatBytesPerSecond } from '../util';

export function TorrentList({ torrents, onTorrentClick=null, onStartClick=null, compact=false }) {
  return <ul>
    {torrents.map(t => (
      <li key={t.id} className="torrent-item" onClick={() => onTorrentClick?.(t.id)}>
        <TorrentEntry torrent={t} onStartClick={onStartClick} compact={compact} />
      </li>
    ))}
  </ul>;
}

export function TorrentEntry({ torrent, onStartClick, compact=false }) {
  const { id, isFinished, name, rateDownload, rateUpload, percentDone, totalSize } = torrent;
  const seedCount = countSeeds(torrent);

  if (compact) {
    return (
      <div className="TorrentEntry TorrentEntry--compact">
        <span className="TorrentEntry-Name">{name}</span>
        {' '}
        <span className="hint">{(percentDone * 100).toFixed(1)}%</span>
        {' '}
        <span className="hint">{formatBytes(totalSize)}</span>
      </div>
    );
  }

  return (
    <div style={{ color: isFinished ? "#999" : "#333" }}>
      {name}{' '}
      {rateDownload > 0 && <span>⬇️ {formatBytesPerSecond(rateDownload)}</span>}
      {rateUpload > 0 && <span>⬆️ {formatBytesPerSecond(rateUpload)}</span>}
      {percentDone < 1 && <span className="hint">{(percentDone * 100).toFixed(1)}%</span>}
      {seedCount < 5 && isFinished && onStartClick ? <span title={`Seeds: ${seedCount}`} onClick={e => { e.stopPropagation(); onStartClick(id); }}>⚡</span> : null}
    </div>
  );
}
