import { useEffect, useState } from 'react';
import { subscribeFeeds, getFeeds } from '../utils/videoFeedStore.js';
import { DETECTION_WS_BASE } from '../config.js';

/**
 * useLiveEventLog — the same emergency-detection event log Live Monitor's
 * Event Log card shows. Implemented as a module-level singleton (own
 * WebSocket connection + own diffing state), NOT as per-component state,
 * so every page reading it — Live Monitor's Event Log card, Live
 * Overview's Recent Events card — sees the exact same list of entries at
 * the exact same times, instead of each page re-deriving its own log from
 * scratch (which would either miss events that happened while that page
 * wasn't mounted, or wrongly re-log the session's entire history the
 * moment a page mounts and its diffing starts from zero).
 *
 * Mirrors Monitor.jsx's original per-camera diffing: the backend only
 * bumps a class's count once its tracked box has agreed with itself for
 * EMERGENCY_COUNT_CONFIRM_FRAMES (30) consecutive frames (see
 * backend/Source Code/config.py), so a rise in `emergencyCounts` is
 * already a confirmed detection, not a single noisy frame. Follows the
 * active detection session from videoFeedStore and keeps running in the
 * background regardless of which page (if any) is currently mounted —
 * navigating away and back never resets it or loses events.
 */
const LANE_LABELS = ['North', 'South', 'East', 'West'];
const MAX_LOG_ENTRIES = 20;

let eventLog = [];
const listeners = new Set();
let started = false;
let ws = null;
let wsSessionId = null;
let retryTimer = null;
const prevEmergencyCounts = {}; // laneIdx -> { Ambulance, 'Fire Engine' }

function notify() {
  listeners.forEach((listener) => listener(eventLog));
}

function handleSnapshot(snapshot) {
  const cameras = snapshot?.cameras || [];
  let changed = false;
  const nextLog = [...eventLog];

  cameras.forEach((cam) => {
    const laneIdx = cam.index;
    const laneLabel = LANE_LABELS[laneIdx] || `Lane ${laneIdx + 1}`;
    const counts = cam.emergencyCounts || {};
    const prevCounts = prevEmergencyCounts[laneIdx] || {};
    ['Ambulance', 'Fire Engine'].forEach((cls) => {
      const count = counts[cls] || 0;
      const prevCount = prevCounts[cls] || 0;
      if (count > prevCount) {
        const icon = cls === 'Ambulance' ? '🚑' : '🚒';
        const time = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
        nextLog.unshift({
          id: `${laneIdx}-${cls}-${count}-${Date.now()}`,
          time,
          msg: `${icon} ${cls} detected on ${laneLabel} lane`,
          type: 'emergency',
        });
        changed = true;
      }
    });
    prevEmergencyCounts[laneIdx] = counts;
  });

  if (changed) {
    eventLog = nextLog.slice(0, MAX_LOG_ENTRIES);
    notify();
  }
}

function closeSocket() {
  clearTimeout(retryTimer);
  retryTimer = null;
  if (ws) {
    try { ws.close(); } catch { /* noop */ }
    ws = null;
  }
}

function connectToSession(sessionId) {
  if (sessionId === wsSessionId && ws) return;
  closeSocket();
  wsSessionId = sessionId;
  if (!sessionId) return;

  const open = () => {
    const socket = new WebSocket(`${DETECTION_WS_BASE}/api/sessions/${sessionId}/ws`);
    ws = socket;
    socket.onmessage = (evt) => {
      try { handleSnapshot(JSON.parse(evt.data)); } catch { /* ignore malformed frame */ }
    };
    socket.onclose = () => {
      if (wsSessionId === sessionId) retryTimer = setTimeout(open, 1500);
    };
    socket.onerror = () => socket.close();
  };
  open();
}

function ensureStarted() {
  if (started) return;
  started = true;
  connectToSession(getFeeds().session?.id || null);
  subscribeFeeds((state) => connectToSession(state.session?.id || null));
}

export function useLiveEventLog() {
  const [log, setLog] = useState(eventLog);

  useEffect(() => {
    ensureStarted();
    listeners.add(setLog);
    setLog(eventLog);
    return () => listeners.delete(setLog);
  }, []);

  return log;
}
