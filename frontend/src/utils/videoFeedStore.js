import { useEffect, useState } from 'react';
import { streamUrl as detectionStreamUrl, deleteSession } from './detectionApi.js';

/**
 * videoFeedStore — tiny in-memory pub/sub that holds:
 *   - the raw uploaded video file(s) (as blob URLs), for pages that just
 *     play them back locally before a detection session exists.
 *   - the active backend detection `session` (if Run Detection completed
 *     ROI selection and the detection API confirmed it's running), which
 *     is what both the Live Monitor page and the Helmet AI page render —
 *     live annotated MJPEG streams instead of the raw upload. Both pages
 *     use the exact same stream from the same session/camera.
 *
 * Object URLs live only for the current SPA session (they're revoked and
 * regenerated whenever a new set of feeds is uploaded), which is fine since
 * BrowserRouter navigation never unloads the page/module state.
 */

const LANE_KEYS = ['north', 'south', 'east', 'west'];

let state = { mode: null, single: null, lanes: {}, session: null }; // mode: null | 'single' | 'four'
const listeners = new Set();

function notify() {
  listeners.forEach((listener) => listener(state));
}

function revokeAll() {
  if (state.single) URL.revokeObjectURL(state.single);
  Object.values(state.lanes || {}).forEach((url) => URL.revokeObjectURL(url));
}

export function setSingleFeed(file) {
  revokeAll();
  state = { mode: 'single', single: URL.createObjectURL(file), lanes: {}, session: null };
  notify();
}

export function setLaneFeeds(laneFiles) {
  revokeAll();
  const lanes = {};
  Object.entries(laneFiles).forEach(([key, file]) => {
    if (file) lanes[key] = URL.createObjectURL(file);
  });
  state = { mode: 'four', single: null, lanes, session: null };
  notify();
}

/**
 * setDetectionSession — called once the backend confirms a session is
 * `running` (ROI submitted for every camera, POST /start succeeded).
 * `cameras` is the array returned by the sessions API (index, label, ...),
 * in the same order the files were uploaded (single → 1 entry;
 * four-lane → North/South/East/West order).
 */
export function setDetectionSession({ sessionId, mode, cameras }) {
  // Each camera gets one stream URL, shared by both the Live Monitor page
  // and the Helmet AI page — see backend/Source Code/backend/routes.py.
  const streamsByIndex = cameras.map((cam) => ({
    index: cam.index,
    label: cam.label,
    url: detectionStreamUrl(sessionId, cam.index),
  }));

  const session = { id: sessionId, mode, streamsByIndex };
  if (mode === 'single') {
    session.single = streamsByIndex[0]?.url || null;
  } else {
    session.lanes = {};
    LANE_KEYS.forEach((key, i) => {
      if (streamsByIndex[i]) {
        session.lanes[key] = streamsByIndex[i].url;
      }
    });
  }

  state = { ...state, session };
  notify();
}

export function clearSession() {
  state = { ...state, session: null };
  notify();
}

export function clearFeeds() {
  revokeAll();
  state = { mode: null, single: null, lanes: {}, session: null };
  notify();
}

/**
 * stopLiveDetection — full teardown for "leaving Live mode" actions (the
 * nav bar's Home and Logout buttons). Unlike clearSession (which just
 * drops the session so the raw upload can show through) or clearFeeds
 * (a local-only reset), this also tells the backend to actually stop
 * processing/kill the detection session — otherwise the detector threads
 * keep running server-side even though nobody's watching, and the stale
 * session/videos would still be sitting in the store if the person comes
 * back to Live mode later.
 *
 * Best-effort + fire-and-forget on the network call: navigation should
 * never be blocked or fail just because the DELETE request is slow or
 * the backend is unreachable (deleteSession already swallows its own
 * errors — see detectionApi.js).
 */
export function stopLiveDetection() {
  const sessionId = state.session?.id;
  if (sessionId) deleteSession(sessionId);
  clearFeeds();
}

export function getFeeds() {
  return state;
}

export function subscribeFeeds(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** React hook — re-renders the component whenever the uploaded feeds change. */
export function useVideoFeeds() {
  const [feeds, setFeeds] = useState(getFeeds());
  useEffect(() => subscribeFeeds(setFeeds), []);
  return feeds;
}
