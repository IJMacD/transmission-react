export function formatBytes(n) {
  if (n >= 1024 * 1024 * 1024)
    return `${(n / (1024 * 1024 * 1024)).toFixed(1)} GB`;
  if (n >= 1024 * 1024)
    return `${(n / (1024 * 1024)).toFixed(1)} MB`;
  if (n >= 1024)
    return `${(n / 1024).toFixed(1)} kB`;
  return `${n.toFixed()} bytes`;
}

/**
 * @param {number} n
 * @returns {string}
 */
export function formatRatio(n) {
  if (!Number.isFinite(n)) {
    return "0.00";
  }
  return n.toFixed(2);
}

export function formatBytesPerSecond(n) {
  return formatBytes(n) + "/s";
}

export function sortBy (array, field, desc=false) {
  const sorter = (array.length && typeof array[0][field] === "string") ?
    (a,b) => (desc ? -1 : 1) * (a[field].localeCompare(b[field]))
    :
    (a,b) => (desc ? -1 : 1) * (a[field] - b[field]);

  return array.sort(sorter);
}

export function formatDuration (seconds, fractionalSeconds = false) {
  const out = [];
  if (seconds > 24 * 60 * 60) {
    const days = Math.floor(seconds / (24 * 60 * 60));
    seconds -= days * 24 * 60 * 60;
    out.push(days + (days === 1 ? " day" : " days"));
  }
  if (seconds > 60 * 60) {
    const hours = Math.floor(seconds / (60 * 60));
    seconds -= hours * 60 * 60;
    out.push(hours + (hours === 1 ? " hour" : " hours"));
  }
  if (seconds > 60) {
    const minutes = Math.floor(seconds / (60));
    seconds -= minutes * 60;
    out.push(minutes + (minutes === 1 ? " minute" : " minutes"));
  }
  if (seconds > 0) {
    if (!fractionalSeconds) {
      seconds = Math.round(seconds);
    }
    out.push(seconds + (seconds === 1 ? " second" : " seconds"));
  }
  return out.join(" ");
}

export function countSeeds(torrent) {
  return Math.max(0, ...torrent.trackerStats.map(s => s.seederCount));
}

export function isActive (torrent) {
  return torrent.rateDownload > 0 || torrent.rateUpload > 0;
}

export function isRecentlyFinished (torrent) {
  return Date.now() - (torrent.doneDate * 1000) < (7 * 24 * 60 * 60 * 1000);
}

const IMAGE_EXT_RE = /\.(jpe?g|png|webp|gif)$/i;
const COVER_NAME_RE = /(cover|poster|folder|thumb)/i;

/**
 * @param {string} downloadDir
 * @param {{ base: string, path: string }[]} pathMappings
 * @returns {string|null}
 */
export function resolvePathMapping (downloadDir, pathMappings) {
  if (!downloadDir || !pathMappings?.length) {
    return null;
  }
  const found = pathMappings.find(m => downloadDir.startsWith(m.base));
  if (!found) {
    return null;
  }
  return found.path + downloadDir.substring(found.base.length);
}

/**
 * @param {{ name: string }[]} files
 * @returns {string|null} relative file path within the torrent
 */
export function pickCoverFile (files) {
  if (!files?.length) {
    return null;
  }
  const images = files.filter(f => IMAGE_EXT_RE.test(f.name));
  if (!images.length) {
    return null;
  }
  const preferred = images.find(f => {
    const base = f.name.split("/").pop() || f.name;
    return COVER_NAME_RE.test(base);
  });
  return (preferred || images[0]).name;
}

/**
 * @param {string} downloadDir
 * @param {{ name: string }[]} files
 * @param {{ base: string, path: string }[]} pathMappings
 * @returns {string|null}
 */
export function resolveCoverUrl (downloadDir, files, pathMappings) {
  const mappedBase = resolvePathMapping(downloadDir, pathMappings);
  const coverFile = pickCoverFile(files);
  if (!mappedBase || !coverFile) {
    return null;
  }
  const base = mappedBase.replace(/\/$/, "");
  const file = coverFile.replace(/^\//, "");
  return `${base}/${file}`;
}

/** Release / quality / group tokens that should not feed placeholder initials. */
const INITIALS_SKIP_RE = /^(?:webrip|webdl|web|bluray|bdrip|brrip|hdtv|dvdrip|hdrip|pdtv|cam|telesync|x264|x265|h264|h265|hevc|aac|ac3|dts|truehd|atmos|flac|remux|proper|repack|internal|extended|unrated|directors?|cut|multi|dual|subs?|subbed|dubbed|yts|yify|rarbg|ettv|mx|amzn|nf|dsnp|hulu|uhd|hdr10?|sdr|10bit|8bit|hdr|complete|limited|readnfo)$/i;

/**
 * @param {string} name
 * @returns {string}
 */
export function torrentInitials (name) {
  if (!name) {
    return "?";
  }
  const parts = (name.match(/[A-Za-z0-9]+/g) || [])
    .filter(part => !/^\d/.test(part))
    .filter(part => !INITIALS_SKIP_RE.test(part));
  if (parts.length >= 2) {
    return (parts[0][0] + parts[1][0]).toUpperCase();
  }
  if (parts.length === 1) {
    return parts[0].slice(0, 2).toUpperCase();
  }
  return "?";
}

/**
 * @param {string|number|undefined|null} mime
 * @returns {string}
 */
export function mimePlaceholderLabel (mime) {
  if (mime == null || mime === "" || mime === 0) {
    return "FILE";
  }
  const text = String(mime);
  const slash = text.indexOf("/");
  if (slash >= 0) {
    return text.slice(0, slash).toUpperCase();
  }
  return text.toUpperCase().slice(0, 8);
}
