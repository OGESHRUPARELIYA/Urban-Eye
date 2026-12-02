import { useEffect, useState } from 'react';
import { computeGreenTime, capLaneVehicles, distributeVehicleTypesByLane } from '../utils/vehicleDensity.js';
import { subscribeFeeds, getFeeds } from '../utils/videoFeedStore.js';
import { DETECTION_WS_BASE } from '../config.js';

/**
 * useLiveSustainability — real fuel/CO₂/time savings for the SDG dashboard
 * in Live mode, derived from the same real per-lane detection data Live
 * Monitor's cards use, instead of the empty `sustain` accumulator
 * useTrafficData({forceMode:'live'}) always returns (that hook intentionally
 * never runs the backend/local sim in Live mode — see hooks/useTrafficData.js).
 *
 * Implemented as a module-level singleton (own WebSocket + own accumulator
 * state, not per-component state) — same pattern as useLiveEventLog.js and
 * useLiveEfficiency.js — so the running totals keep accumulating in the
 * background for as long as a detection session is active, regardless of
 * which page (if any) is currently mounted. Without this, navigating from
 * the SDG page to another page and back would unmount the component,
 * destroying its useState and restarting every total from zero — this
 * hook's engine lives outside any component, so that no longer happens.
 * Totals only reset when the active detection session itself changes (a
 * new session starts), tracked via videoFeedStore's session id.
 *
 * Mirrors backend/engine/state.py's per-tick formula exactly (kept in sync
 * so a Live reading and a Sim reading mean the same thing):
 *   savedSec = max(0, FIXED_BASELINE_SEC - adaptiveGreenSec)   // vs a fixed-timer signal
 *   idleMl   = laneVehicles * savedSec * IDLE_BURN_ML_PER_S / 60
 *   fuelSavedL  += idleMl / 1000
 *   co2SavedKg  += fuelSavedL * CO2_PER_L
 *   timeSavedH  += (laneVehicles * savedSec) / 3600 / 60
 * `adaptiveGreenSec` is this lane's real AI green time — computeGreenTime()
 * on that lane's live (capped) vehicle-type mix, the exact same call
 * Live Monitor's Signal Timing card and useTrafficData's local-sim fallback
 * use — so "saved" means "seconds this lane's real demand needs less than
 * a fixed 55s phase would give it".
 *
 * Ticks once per second internally — the underlying accumulation never
 * misses a second of real data. But not every value publishes at that
 * cadence: Sim mode's cards only visibly change when something meaningful
 * happens (a lane's signal phase finishing — see useTrafficData.js's
 * `laneChanged`, roughly every 10-90s), not on a constant 1s redraw, so
 * this matches that slower, step-like feel rather than a value flickering
 * every second:
 *   - `totals` (the 4 top stat cards) publish every 1s — those are meant to
 *     tick up continuously.
 *   - `perLane` ("CO₂ Saved by Lane" bar chart) publishes every
 *     LANE_PUSH_MS (5s) — bars still only ever grow, just in slower steps.
 *   - `trend` ("CO₂ Saved per Cycle" area chart) publishes every
 *     TREND_PUSH_MS (10s), rotating in one new point per push.
 */
const FIXED_BASELINE_SEC = 55;   // fixed-timer signal this compares against
const IDLE_BURN_ML_PER_S = 0.5;  // idle fuel burn per vehicle
const CO2_PER_L = 2.31;          // kg CO2 per litre petrol
const LANE_CAP = 25;             // matches useTrafficData's capLaneVehicles cap
const TICK_MS = 1000;
const LANE_PUSH_MS = 5000;       // "CO₂ Saved by Lane" bar chart republishes every 5s
const TREND_PUSH_MS = 10000;     // new graph point every 10s — matches Sim's step-like cadence
const TREND_WINDOW = 10;         // last 10 points (same length as Sim's waitingHistory)

const emptyLaneTotals = () => ({ fuelSavedL: 0, co2SavedKg: 0, timeSavedH: 0 });
const freshTrend = () => Array.from({ length: TREND_WINDOW }, (_, i) => ({ time: `T-${TREND_WINDOW - i}`, saved: 0 }));

// ── module-level state (the persistent "engine") ───────────────────────────
let totals = emptyLaneTotals();
let perLane = [0, 1, 2, 3].map(emptyLaneTotals);
let trend = freshTrend();
let connection = 'empty'; // 'empty' | 'connecting' | 'live'

let laneVehicleCounts = [0, 0, 0, 0];
let liveLaneTypes = [0, 1, 2, 3].map(() => ({ car: 0, bike: 0, bus: 0, truck: 0 }));
let windowCo2Kg = 0; // CO2 saved since the last trend point was pushed

const listeners = new Set();
let started = false;
let ws = null;
let wsSessionId = null;
let retryTimer = null;

function notify() {
  const snapshot = { ...totals, perLane, trend, connection };
  listeners.forEach((listener) => listener(snapshot));
}

function resetAccumulators() {
  totals = emptyLaneTotals();
  perLane = [0, 1, 2, 3].map(emptyLaneTotals);
  trend = freshTrend();
  windowCo2Kg = 0;
}

function tick() {
  let laneAcc = perLane;
  let tickCo2Kg = 0;

  laneAcc = laneAcc.map((laneTotal, i) => {
    const laneTypes = liveLaneTypes[i] || { car: 0, bike: 0, bus: 0, truck: 0 };
    const adaptiveGreenSec = computeGreenTime(capLaneVehicles(laneTypes, LANE_CAP));
    const savedSec = Math.max(0, FIXED_BASELINE_SEC - adaptiveGreenSec);
    const count = laneVehicleCounts[i] || 0;

    const idleMl = (count * savedSec * IDLE_BURN_ML_PER_S) / 60;
    const fuelL = idleMl / 1000;
    const co2Kg = fuelL * CO2_PER_L;
    const timeH = (count * savedSec) / 3600 / 60;

    tickCo2Kg += co2Kg;
    return {
      fuelSavedL: laneTotal.fuelSavedL + fuelL,
      co2SavedKg: laneTotal.co2SavedKg + co2Kg,
      timeSavedH: laneTotal.timeSavedH + timeH,
    };
  });

  perLane = laneAcc; // keeps accumulating every second in the background
  windowCo2Kg += tickCo2Kg;
  totals = laneAcc.reduce((a, l) => ({
    fuelSavedL: a.fuelSavedL + l.fuelSavedL,
    co2SavedKg: a.co2SavedKg + l.co2SavedKg,
    timeSavedH: a.timeSavedH + l.timeSavedH,
  }), emptyLaneTotals());

  notify(); // totals publish every 1s
}

function pushLanePoint() {
  notify(); // perLane already current — this just republishes it to the chart
}

function pushTrendPoint() {
  trend = [
    ...trend.slice(1).map((e, i, arr) => ({ ...e, time: `T-${arr.length - i}` })),
    { time: 'T-0', saved: windowCo2Kg * 1000 }, // g CO2
  ];
  windowCo2Kg = 0;
  notify();
}

function computeFromSnapshot(snapshot) {
  const cameras = snapshot?.cameras || [];
  connection = cameras.length === 0 ? 'connecting' : 'live';

  const vehicleTypes = cameras.reduce((accTypes, cam) => {
    const vc = cam.vehicleCounts || {};
    accTypes.car += vc.Car || 0;
    accTypes.bike += (vc.Bike || 0) + (vc.Bicycle || 0);
    accTypes.bus += vc.Bus || 0;
    accTypes.truck += vc.Truck || 0;
    return accTypes;
  }, { car: 0, bike: 0, bus: 0, truck: 0 });

  laneVehicleCounts = [0, 1, 2, 3].map((laneIdx) => {
    const cam = cameras.find((c) => c.index === laneIdx);
    return cam?.signal?.totalVehicles ?? 0;
  });
  liveLaneTypes = distributeVehicleTypesByLane(laneVehicleCounts, vehicleTypes);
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
    // a genuinely new (or cleared) session — start the running totals over
    resetAccumulators();
    laneVehicleCounts = [0, 0, 0, 0];
    liveLaneTypes = [0, 1, 2, 3].map(() => ({ car: 0, bike: 0, bus: 0, truck: 0 }));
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
  setInterval(pushLanePoint, LANE_PUSH_MS);
  setInterval(pushTrendPoint, TREND_PUSH_MS);
}

/**
 * primeLiveSustainability — starts the engine (WS connection + accumulator
 * intervals) without subscribing a listener, so a page that just wants the
 * numbers running in the background (Live Monitor, as soon as a session
 * starts) can call this without re-rendering every time a total ticks.
 * Safe to call from multiple places — `ensureStarted` is idempotent, so
 * this is a no-op once the engine is already running. Without this, the
 * engine only ever started when the SDG page itself first mounted, so
 * "since this session started" totals silently missed everything that
 * happened before the person navigated there.
 */
export function primeLiveSustainability() {
  ensureStarted();
}

export function useLiveSustainability() {
  const [state, setState] = useState({ ...totals, perLane, trend, connection });

  useEffect(() => {
    ensureStarted();
    listeners.add(setState);
    // pick up whatever the engine already produced between module load and
    // this component mounting
    setState({ ...totals, perLane, trend, connection });
    return () => listeners.delete(setState);
  }, []);

  return state;
}
