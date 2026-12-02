/**
 * comboStore — saved "4-lane combos": the exact four lane videos
 * (North/South/East/West) plus the ROI decided for each, kept so the same
 * set can be re-run later straight from the Start Real Time Monitoring popup
 * without re-uploading files or redrawing ROIs.
 *
 * Stored client-side in IndexedDB (not localStorage) because the records
 * hold the video files themselves as Blobs — IndexedDB keeps File objects
 * as-is and has room for video-sized data; localStorage can't do either.
 * Nothing here touches the backend: when a combo is run, its files are
 * uploaded to a fresh detection session exactly like a normal upload.
 *
 * Identity: a combo is "the same" as an existing one if all four lane
 * videos match (name + size + lastModified, same idea as roiCache.js), in
 * the same lane order — re-running or re-uploading that set just refreshes
 * the existing entry (new ROIs, moved to the top) instead of duplicating it.
 *
 * Capped at MAX_COMBOS; the least recently used combos are evicted first.
 */

import { videoKey } from './roiCache.js';

const DB_NAME = 'urbaneye_combos';
const DB_VERSION = 1;
const STORE = 'combos';
const MAX_COMBOS = 6;

function openDb() {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') { reject(new Error('IndexedDB unavailable')); return; }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE, { keyPath: 'id' });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function tx(db, mode, fn) {
  return new Promise((resolve, reject) => {
    const t = db.transaction(STORE, mode);
    const store = t.objectStore(STORE);
    let result;
    Promise.resolve(fn(store)).then((r) => { result = r; });
    t.oncomplete = () => resolve(result);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error || new Error('transaction aborted'));
  });
}

function reqAsPromise(req) {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export function comboId(files) {
  return files.map(videoKey).join('||');
}

/** All saved combos, most recently used first. Never throws. */
export async function listCombos() {
  try {
    const db = await openDb();
    const all = await tx(db, 'readonly', (store) => reqAsPromise(store.getAll()));
    db.close();
    return (all || []).sort((a, b) => b.usedAt - a.usedAt);
  } catch {
    return [];
  }
}

/**
 * files:  [north, south, east, west] File objects
 * rois:   [points | null, ...] per lane (null = full frame / skipped)
 * thumbs: [dataUrl | null, ...] per lane, for the picker preview
 * Best-effort: failure (private mode, quota) is swallowed so it can never
 * break the detection run that triggered the save.
 */
export async function saveCombo({ files, rois, thumbs }) {
  if (!files || files.length !== 4 || files.some((f) => !f)) return;
  try {
    const db = await openDb();
    const id = comboId(files);
    const now = Date.now();
    await tx(db, 'readwrite', async (store) => {
      const existing = await reqAsPromise(store.get(id));
      store.put({
        id,
        files,
        rois,
        thumbs: thumbs.map((t, i) => t || existing?.thumbs?.[i] || null),
        createdAt: existing?.createdAt || now,
        usedAt: now,
      });
    });
    // Evict least-recently-used beyond the cap.
    const all = await tx(db, 'readonly', (store) => reqAsPromise(store.getAll()));
    const extra = (all || []).sort((a, b) => b.usedAt - a.usedAt).slice(MAX_COMBOS);
    if (extra.length) await tx(db, 'readwrite', (store) => extra.forEach((c) => store.delete(c.id)));
    db.close();
  } catch {
    // Saving combos is a convenience — never surface storage errors.
  }
}

/** Marks a combo as just used so it sorts to the top. */
export async function touchCombo(id) {
  try {
    const db = await openDb();
    await tx(db, 'readwrite', async (store) => {
      const c = await reqAsPromise(store.get(id));
      if (c) store.put({ ...c, usedAt: Date.now() });
    });
    db.close();
  } catch { /* ignore */ }
}

export async function deleteCombo(id) {
  try {
    const db = await openDb();
    await tx(db, 'readwrite', (store) => store.delete(id));
    db.close();
  } catch { /* ignore */ }
}
