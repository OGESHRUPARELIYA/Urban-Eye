import { useEffect, useRef, useState } from 'react';
import { DETECTION_API_BASE, DETECTION_WS_BASE } from '../config.js';

/**
 * Client for the Live Mode detection API (backend/Source Code/backend/).
 * Flow: createSession(files) -> submitRoi(...) per camera -> startSession()
 * -> streamUrl(...) for each <img> tile + useDetectionSocket() for counts.
 */

async function asJson(res) {
  if (!res.ok) {
    let detail = res.statusText;
    try { detail = (await res.json()).detail || detail; } catch { /* ignore */ }
    throw new Error(detail);
  }
  return res.json();
}

/** files: array of File, in camera order (length 1 or 4). */
export async function createSession(files) {
  const form = new FormData();
  files.forEach((f) => form.append('files', f));
  const res = await fetch(`${DETECTION_API_BASE}/api/sessions`, { method: 'POST', body: form });
  return asJson(res);
}

/** points: array of [normX, normY] in 0..1, or null to skip ROI for this camera. */
export async function submitRoi(sessionId, camIndex, points) {
  const res = await fetch(`${DETECTION_API_BASE}/api/sessions/${sessionId}/roi`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ camIndex, points }),
  });
  return asJson(res);
}

/**
 * 4-lane sessions: run only `camIndex` (the lane whose signal is green) —
 * the backend pauses the other cameras' video AND both detection models,
 * keeping each one's position so it continues from the same frame when its
 * lane turns green again. null = run every camera.
 */
export async function setActiveCamera(sessionId, camIndex) {
  const res = await fetch(`${DETECTION_API_BASE}/api/sessions/${sessionId}/active`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ camIndex }),
  });
  return asJson(res);
}

export async function startSession(sessionId) {
  const res = await fetch(`${DETECTION_API_BASE}/api/sessions/${sessionId}/start`, { method: 'POST' });
  return asJson(res);
}

export async function deleteSession(sessionId) {
  try {
    await fetch(`${DETECTION_API_BASE}/api/sessions/${sessionId}`, { method: 'DELETE' });
  } catch { /* best-effort cleanup */ }
}

// Single combined stream per camera — every class drawn in (vehicles,
// Ambulance/Fire Engine, Helmet/NHelmet). Shared by the Live Monitor page
// and the Helmet AI page.
export function streamUrl(sessionId, camIndex) {
  return `${DETECTION_API_BASE}/api/sessions/${sessionId}/stream/${camIndex}`;
}

/**
 * Resolves once every camera in the session has processed and served its
 * first real frame (state.frameReady, pushed over the same /ws the live
 * counts use — see backend/stream.py's camera_snapshot). Used right after
 * startSession() so the upload modal can keep showing "Starting
 * detection..." until Live Monitor would actually have real video to
 * show, instead of navigating immediately into a few seconds of black
 * placeholder tiles while each detector thread spins up.
 *
 * Falls back to resolving after `timeoutMs` regardless, so a stalled/
 * failed camera can't leave the person stuck on the upload modal forever.
 */
export function waitForStreamsReady(sessionId, expectedCount, { timeoutMs = 20000 } = {}) {
  return new Promise((resolve) => {
    let settled = false;
    let timer = null;

    const ws = new WebSocket(`${DETECTION_WS_BASE}/api/sessions/${sessionId}/ws`);

    const finish = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      ws.close();
      resolve();
    };

    ws.onmessage = (evt) => {
      try {
        const snapshot = JSON.parse(evt.data);
        const cams = snapshot.cameras || [];
        if (cams.length >= expectedCount && cams.every((c) => c.frameReady)) finish();
      } catch {
        // ignore malformed frame, next message (or the timeout) will resolve it
      }
    };
    ws.onerror = finish; // don't block navigation forever if the socket itself fails

    timer = setTimeout(finish, timeoutMs);
  });
}

/**
 * Live counts/signal hook — opens the session's websocket and returns the
 * latest snapshot ({ status, cameras: [...] }), reconnecting on drop.
 * Returns null until the first message arrives.
 */
export function useDetectionSocket(sessionId) {
  const [snapshot, setSnapshot] = useState(null);
  const sockRef = useRef(null);

  useEffect(() => {
    if (!sessionId) return undefined;
    let cancelled = false;
    let retryTimer = null;

    const connect = () => {
      if (cancelled) return;
      const ws = new WebSocket(`${DETECTION_WS_BASE}/api/sessions/${sessionId}/ws`);
      sockRef.current = ws;
      ws.onmessage = (evt) => {
        try { setSnapshot(JSON.parse(evt.data)); } catch { /* ignore malformed frame */ }
      };
      ws.onclose = () => {
        if (!cancelled) retryTimer = setTimeout(connect, 1500);
      };
      ws.onerror = () => ws.close();
    };
    connect();

    return () => {
      cancelled = true;
      clearTimeout(retryTimer);
      sockRef.current?.close();
    };
  }, [sessionId]);

  return snapshot;
}
