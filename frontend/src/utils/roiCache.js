/**
 * roiCache — remembers each video's *drawn* ROI polygon across uploads,
 * purely client-side via localStorage. No backend/database involved —
 * this is just so re-uploading a clip you already drew an ROI for
 * doesn't make you redraw it every time.
 *
 * Explicitly skipped ROIs (full-frame) are NOT cached on purpose: if you
 * skip ROI for a video, uploading that same video again should still
 * offer the ROI selector rather than silently reusing "no ROI" forever.
 *
 * Identity: a video is "the same" if its name, byte size, and
 * lastModified timestamp all match — cheap to compute (no need to hash
 * file contents) and good enough for a personal library of a couple
 * dozen reused clips, which is the expected scale here (<=25 videos).
 *
 * Capped at MAX_ENTRIES; oldest entries (by when they were saved) are
 * evicted first once the cap is exceeded.
 */

const STORAGE_KEY = 'urbaneye_roi_cache_v1';
const MAX_ENTRIES = 25;

function readCache() {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY)) || {};
  } catch {
    return {};
  }
}

function writeCache(cache) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(cache));
  } catch {
    // localStorage unavailable/full — caching is a nice-to-have, so just
    // silently skip persisting rather than breaking the upload flow.
  }
}

export function videoKey(file) {
  return `${file.name}::${file.size}::${file.lastModified}`;
}

/**
 * Returns the cached polygon points for this exact file, or undefined if
 * there's no cached *drawn* ROI for it — which is also what you get back
 * for a video that was previously skipped, since skips are never cached.
 */
export function getCachedRoi(file) {
  const entry = readCache()[videoKey(file)];
  return entry ? entry.points : undefined;
}

/**
 * points: array of [normX, normY] polygon points. Skips (points === null)
 * are intentionally not persisted — see module docblock — so calling
 * this with null just clears any stale cached entry for the file instead.
 */
export function setCachedRoi(file, points) {
  const cache = readCache();
  const key = videoKey(file);

  if (points === null) {
    delete cache[key];
    writeCache(cache);
    return;
  }

  cache[key] = { points, savedAt: Date.now() };

  const keys = Object.keys(cache);
  if (keys.length > MAX_ENTRIES) {
    keys
      .sort((a, b) => cache[a].savedAt - cache[b].savedAt)
      .slice(0, keys.length - MAX_ENTRIES)
      .forEach((k) => delete cache[k]);
  }

  writeCache(cache);
}
