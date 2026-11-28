import React, { useMemo, useRef, useEffect, useState } from "react";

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
  U: "Currently uploading to the peer (interested and not choked)",
  u: "The peer wants your client to upload, but your client doesn't want to (interested and choked)",
  X: "Peer was included in peer lists obtained through Peer Exchange (PEX)",
};

export function PeerStats ({ torrents }) {
    const peers = useMemo(() => getPeers(torrents), [torrents]);
    const [showLegend, setShowLegend] = useState(false);

    const ipv4Peers = peers.filter(p => isIPv4(p.address));
    const ipv6Peers = peers.filter(p => isIPv6(p.address));

    ipv4Peers.sort((a,b) => parseIPv4(a.address) - parseIPv4(b.address));

    return (
        <div className="PeerStats">
            <p>Ratio: {ipv6Peers.length} IPv6 / {ipv4Peers.length} IPv4</p>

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

            <IPv4Map peers={ipv4Peers} />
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

    const width = 1024;
    const height = 1024;

    useEffect(() => {
        if (ref.current) {

            const pixelWidth = width * devicePixelRatio;
            const pixelHeight = height * devicePixelRatio;

            const ctx = ref.current.getContext("2d");

            if (!ctx) {
                return;
            }

            ctx.globalAlpha = 0.5;

            ref.current.width = pixelWidth;
            ref.current.height = pixelHeight;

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
        }
    }, [peers, width, height]);

    return <canvas ref={ref} className="PeerStats-Map" style={{width, height, maxWidth: "100%"}}/>;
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

function getPeers(torrents) {
    const map = new Map();

    for (const torrent of torrents) {
        for (const peer of torrent.peers) {
            const key = `[${peer.address}]:${peer.port}`;

            if (map.has(key)) {
                const p = map.get(key);
                p.torrents.push(torrent);
            } else {
                map.set(key, {
                  ...peer,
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
