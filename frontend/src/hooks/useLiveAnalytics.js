import { useEffect, useState } from 'react';
import { computeGreenTime, capLaneVehicles, distributeVehicleTypesByLane, estimateAvgWait } from '../utils/vehicleDensity.js';
import { subscribeFeeds, getFeeds } from '../utils/videoFeedStore.js';
import { DETECTION_WS_BASE } from '../config.js';

/**
 * useLiveAnalytics — real analytics for the Live Analytics page, derived
 * from the same per-lane detection data Live Monitor's cards and
 * useLiveSustainability's SDG numbers use, instead of the sim backend's
 * `/api/analytics` endpoint (which reflects the simulation engine, not
 * whatever the camera session is actually seeing, and has no concept of a
 * live detection session at all).
 *
 * Implemented as a module-level singleton (own WebSocket + own accumulator
 * state) — same pattern as useLiveEventLog.js and useLiveSustainability.js —
 * so every number keeps accumulating in the background for as long as a
 * detection session is running, regardless of which page is mounted, and
 * navigating away from and back to Analytics never resets it. Totals only
 * reset when the active detection session itself changes.
 *
 * There is no persisted day/week/month history for a live camera feed —
 * only "since this session started" is real — so unlike the old sim-backed
 * page this hook has no `range` concept. It reports:
 *   - `series`      : one point per minute of the running session (real
 *                     newly-counted vehicles that minute + the real AI vs.
 *                     fixed-timer green time), for the volume / wait charts.
 *   - `lanePerf`     : per-lane average AI green time, live throughput
 *                      (veh/hr, extrapolated from a rolling window), the
 *                      real cumulative count for this lane this session,
 *                      and an efficiency score derived from how much less
 *                      time the real AI green time needs than a fixed timer.
 *   - `waitFuelTrend`: same wait-reduction % / fuel-saved formula as
 *                      useLiveSustainability, republished every 10s.
 *   - `incidents`    : confirmed ambulance / fire-engine detections (mirrors
 *                      useLiveEventLog's diffing), enriched with date and a
 *                      real duration/status derived from how long that
 *                      class's confirmed count kept climbing.
 *   - `summary`      : roll-up of the above for the top stat cards.
 *
 * Mirrors backend/engine/state.py's saved-time formula (kept in sync with
 * useLiveSustainability.js so a Live reading and a Sim reading mean the
 * same thing):
 *   savedSec = max(0, FIXED_BASELINE_SEC - adaptiveGreenSec)
 *   idleMl   = laneVehicles * savedSec * IDLE_BURN_ML_PER_S / 60
 *   fuelSavedL += idleMl / 1000
 */
const LANE_LABELS = ['North', 'South', 'East', 'West'];
const EMERGENCY_TYPES = { Ambulance: '🚑 Ambulance', 'Fire Engine': '🚒 Fire Truck' };

const FIXED_BASELINE_SEC = 55;  // fixed-timer signal this compares against — matches useLiveSustainability.js
const IDLE_BURN_ML_PER_S = 0.5;
const LANE_CAP = 25;            // matches useTrafficData's capLaneVehicles cap

const TICK_MS = 1000;
const BUCKET_MS = 30000;        // one "Traffic Volume" / "AI vs Fixed Wait" point per 30s
const MAX_BUCKETS = 60;         // last 30 minutes of the running session (60 * 30s)
const TREND_PUSH_MS = 10000;    // Wait/Fuel chart republishes every 10s
const MAX_TREND_POINTS = 8;
const RATE_WINDOW_MS = 30000;   // rolling window used to extrapolate veh/hr
const GREEN_HISTORY_LEN = 20;   // rolling samples used to average a lane's AI green time
const INCIDENT_HOLD_MS = 8000;  // no new confirmed frame for this long ⇒ treat as cleared
const MAX_INCIDENTS = 30;

const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));

const freshLaneRollup = () => ({ greenHistory: [], rateHistory: [], total: 0, count: 0 });

// ── module-level state (the persistent "engine") ───────────────────────────
let laneVehicleCounts = [0, 0, 0, 0];   // momentary occupancy — cam.signal.totalVehicles
let laneVehicleTotals = [0, 0, 0, 0];   // cumulative unique — cam.vehicleTotal
let liveLaneTypes = [0, 1, 2, 3].map(() => ({ car: 0, bike: 0, bus: 0, truck: 0 }));
let laneRollups = [0, 1, 2, 3].map(freshLaneRollup);

let series = [];
let lastBucketTotalSum = 0;

let waitFuelTrend = Array.from({ length: MAX_TREND_POINTS }, (_, i) => ({
  time: `T-${MAX_TREND_POINTS - i}`, reduction: 0, fuelSaved: 0,
}));
let windowReductionSum = 0;
let windowReductionCount = 0;
let windowFuelL = 0;

let incidents = [];
const prevEmergencyCounts = {}; // laneIdx -> { Ambulance, 'Fire Engine' }
const pending = {}; // `${laneIdx}-${cls}` -> { incidentIndex, startedAt, lastSeenAt }

let connection = 'empty'; // 'empty' | 'connecting' | 'live'

const listeners = new Set();
let started = false;
let ws = null;
let wsSessionId = null;
let retryTimer = null;

function summarize() {
  const lanePerf = LANE_LABELS.map((lane, i) => {
    const r = laneRollups[i];
    const avgWait = r.greenHistory.length
      ? r.greenHistory.reduce((a, b) => a + b, 0) / r.greenHistory.length
      : 0;
    const oldest = r.rateHistory[0];
    const now = Date.now();
    const elapsedMin = oldest ? (now - oldest.t) / 60000 : 0;
    const vehiclesPerHr = elapsedMin > 0
      ? Math.round((Math.max(0, r.total - oldest.total) / elapsedMin) * 60)
      : 0;
    const score = clamp(Math.round((1 - avgWait / FIXED_BASELINE_SEC) * 100), 0, 100);
    return {
      lane, avgWait: Math.round(avgWait), vehiclesPerHr,
      totalRange: r.total, score,
    };
  });

  const activeLanes = lanePerf.filter((_, i) => laneRollups[i].greenHistory.length > 0);
  const waitReduction = activeLanes.length
    ? clamp(Math.round((1 - (activeLanes.reduce((a, l) => a + l.avgWait, 0) / activeLanes.length) / FIXED_BASELINE_SEC) * 100), 0, 100) : 0;
  const peak = series.reduce((m, p) => (p.vehicles > (m?.vehicles ?? -1) ? p : m), null);

  // Top "Avg Wait (AI)" stat — same real M/D/1-style estimate as Live
  // Monitor/Overview's System Status card (utils/vehicleDensity.js's
  // estimateAvgWait, a port of the backend's estimate_avg_wait), using this
  // hook's own real momentary per-lane counts and each lane's latest real
  // AI green-time recommendation. Kept separate from lanePerf[].avgWait
  // below (average green time per lane), which still drives the Lane
  // Performance score bars / waitReduction and Wait/Fuel chart — changing
  // that definition would ripple into the fuel-savings numbers shared with
  // the SDG page.
  const latestGreenTimes = laneRollups.map((r) => r.greenHistory[r.greenHistory.length - 1] ?? 0);
  const avgWait = estimateAvgWait(laneVehicleCounts, latestGreenTimes);

  return {
    lanePerf,
    summary: {
      totalVehicles: laneVehicleTotals.reduce((a, b) => a + b, 0),
      avgWait,
      waitReduction,
      peakLabel: peak?.label || '—',
      emergencies: incidents.length,
    },
  };
}

function notify() {
  const { lanePerf, summary } = summarize();
  const snapshot = { series, lanePerf, incidents, waitFuelTrend, summary, connection };
  listeners.forEach((listener) => listener(snapshot));
}

function resetAccumulators() {
  laneVehicleCounts = [0, 0, 0, 0];
  laneVehicleTotals = [0, 0, 0, 0];
  liveLaneTypes = [0, 1, 2, 3].map(() => ({ car: 0, bike: 0, bus: 0, truck: 0 }));
  laneRollups = [0, 1, 2, 3].map(freshLaneRollup);
  series = [];
  lastBucketTotalSum = 0;
  waitFuelTrend = Array.from({ length: MAX_TREND_POINTS }, (_, i) => ({
    time: `T-${MAX_TREND_POINTS - i}`, reduction: 0, fuelSaved: 0,
  }));
  windowReductionSum = 0;
  windowReductionCount = 0;
  windowFuelL = 0;
  incidents = [];
  Object.keys(prevEmergencyCounts).forEach((k) => delete prevEmergencyCounts[k]);
  Object.keys(pending).forEach((k) => delete pending[k]);
}

function computeFromSnapshot(snapshot) {
  const cameras = snapshot?.cameras || [];
  connection = cameras.length === 0 ? 'connecting' : 'live';

  const vehicleTypes = cameras.reduce((acc, cam) => {
    const vc = cam.vehicleCounts || {};
    acc.car += vc.Car || 0;
    acc.bike += (vc.Bike || 0) + (vc.Bicycle || 0);
    acc.bus += vc.Bus || 0;
    acc.truck += vc.Truck || 0;
    return acc;
  }, { car: 0, bike: 0, bus: 0, truck: 0 });

  laneVehicleCounts = [0, 1, 2, 3].map((laneIdx) => {
    const cam = cameras.find((c) => c.index === laneIdx);
    return cam?.signal?.totalVehicles ?? 0;
  });
  laneVehicleTotals = [0, 1, 2, 3].map((laneIdx) => {
    const cam = cameras.find((c) => c.index === laneIdx);
    return cam?.vehicleTotal ?? 0;
  });
  liveLaneTypes = distributeVehicleTypesByLane(laneVehicleCounts, vehicleTypes);

  const now = Date.now();
  const nowClock = new Date();
  const timeLabel = nowClock.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  const dateLabel = nowClock.toLocaleDateString(undefined, { day: '2-digit', month: 'short' });

  cameras.forEach((cam) => {
    const laneIdx = cam.index;
    const laneLabel = LANE_LABELS[laneIdx] || `Lane ${laneIdx + 1}`;
    const counts = cam.emergencyCounts || {};
    const prevCounts = prevEmergencyCounts[laneIdx] || {};
    Object.keys(EMERGENCY_TYPES).forEach((cls) => {
      const count = counts[cls] || 0;
      const prevCount = prevCounts[cls] || 0;
      const key = `${laneIdx}-${cls}`;
      if (count > prevCount) {
        const existing = pending[key];
        if (existing) {
          existing.lastSeenAt = now;
        } else {
          incidents = [{
            id: `${key}-${count}-${now}`,
            time: timeLabel, date: dateLabel,
            type: EMERGENCY_TYPES[cls], lane: laneLabel,
            duration: '—', status: 'Active',
          }, ...incidents].slice(0, MAX_INCIDENTS);
          pending[key] = { startedAt: now, lastSeenAt: now };
        }
      }
    });
    prevEmergencyCounts[laneIdx] = counts;
  });
}

function tick() {
  const now = Date.now();

  // ── per-lane rollups: AI green time + throughput rate window ───────────
  laneRollups = laneRollups.map((r, i) => {
    const capped = capLaneVehicles(liveLaneTypes[i] || { car: 0, bike: 0, bus: 0, truck: 0 }, LANE_CAP);
    const greenSec = computeGreenTime(capped);
    const greenHistory = [...r.greenHistory, greenSec].slice(-GREEN_HISTORY_LEN);

    const rateHistory = [...r.rateHistory, { t: now, total: laneVehicleTotals[i] }]
      .filter((s) => now - s.t <= RATE_WINDOW_MS);

    return { greenHistory, rateHistory, total: laneVehicleTotals[i] };
  });

  // ── wait-reduction / fuel-saved window accumulators (same formula as
  // useLiveSustainability.js) ─────────────────────────────────────────────
  laneRollups.forEach((r, i) => {
    const greenSec = r.greenHistory[r.greenHistory.length - 1] ?? 0;
    const savedSec = Math.max(0, FIXED_BASELINE_SEC - greenSec);
    windowReductionSum += (savedSec / FIXED_BASELINE_SEC) * 100;
    windowReductionCount += 1;
    const idleMl = (laneVehicleCounts[i] * savedSec * IDLE_BURN_ML_PER_S) / 60;
    windowFuelL += idleMl / 1000;
  });

  // ── incident hold-timeout: no confirmed frame for INCIDENT_HOLD_MS ⇒
  // finalize as cleared with a real duration ─────────────────────────────
  Object.entries(pending).forEach(([key, p]) => {
    if (now - p.lastSeenAt >= INCIDENT_HOLD_MS) {
      const idx = incidents.findIndex((inc) => inc.id.startsWith(`${key}-`) && inc.status === 'Active');
      if (idx !== -1) {
        const seconds = Math.max(1, Math.round((p.lastSeenAt - p.startedAt) / 1000) + Math.round(INCIDENT_HOLD_MS / 1000));
        incidents = incidents.map((inc, i) => (i === idx ? { ...inc, status: 'Cleared', duration: `${seconds}s` } : inc));
      }
      delete pending[key];
    }
  });

  notify();
}

function pushBucket() {
  const totalSum = laneVehicleTotals.reduce((a, b) => a + b, 0);
  const vehicles = Math.max(0, totalSum - lastBucketTotalSum);
  lastBucketTotalSum = totalSum;

  const activeGreens = laneRollups.flatMap((r) => (r.greenHistory.length ? [r.greenHistory[r.greenHistory.length - 1]] : []));
  const aiWait = activeGreens.length ? Math.round(activeGreens.reduce((a, b) => a + b, 0) / activeGreens.length) : 0;

  const label = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  series = [...series, { label, vehicles, aiWait, fixedWait: FIXED_BASELINE_SEC }].slice(-MAX_BUCKETS);
  notify();
}

function pushTrendPoint() {
  const reduction = windowReductionCount > 0 ? Math.round(windowReductionSum / windowReductionCount) : 0;
  const fuelSaved = parseFloat(windowFuelL.toFixed(4));
  windowReductionSum = 0;
  windowReductionCount = 0;
  windowFuelL = 0;

  const time = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  waitFuelTrend = [...waitFuelTrend.slice(1), { time, reduction, fuelSaved }];
  notify();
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
  const isNewSession = sessionId !== wsSessionId;
  wsSessionId = sessionId;

  if (isNewSession) {
    resetAccumulators();
    connection = sessionId ? 'connecting' : 'empty';
    notify();
  }

  if (!sessionId) return;

  const open = () => {
    const socket = new WebSocket(`${DETECTION_WS_BASE}/api/sessions/${sessionId}/ws`);
    ws = socket;
    socket.onmessage = (evt) => {
      try { computeFromSnapshot(JSON.parse(evt.data)); } catch { /* ignore malformed frame */ }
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
  setInterval(tick, TICK_MS);
  // seed the first bucket / trend point immediately so the Volume and
  // Wait/Fuel charts aren't blank while waiting for the first interval tick
  pushBucket();
  pushTrendPoint();
  setInterval(pushBucket, BUCKET_MS);
  setInterval(pushTrendPoint, TREND_PUSH_MS);
}

/**
 * primeLiveAnalytics — starts the engine (WS connection + tick/bucket/trend
 * intervals) without subscribing a listener, so a page that just wants the
 * numbers running in the background (Live Monitor, as soon as a session
 * starts) can call this without re-rendering on every tick. Safe to call
 * from multiple places — `ensureStarted` is idempotent. Without this, the
 * engine only ever started when the Analytics page itself first mounted,
 * so the running series/incidents silently missed everything that
 * happened before the person navigated there.
 */
export function primeLiveAnalytics() {
  ensureStarted();
}

export function useLiveAnalytics() {
  const [state, setState] = useState(() => {
    const { lanePerf, summary } = summarize();
    return { series, lanePerf, incidents, waitFuelTrend, summary, connection };
  });

  useEffect(() => {
    ensureStarted();
    listeners.add(setState);
    const { lanePerf, summary } = summarize();
    setState({ series, lanePerf, incidents, waitFuelTrend, summary, connection });
    return () => listeners.delete(setState);
  }, []);

  return state;
}
