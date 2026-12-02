/**
 * URBAN EYE — useTrafficData (v2, backend-connected)
 *
 * Connects to the FastAPI backend over WebSocket (ws://localhost:8000/ws/traffic)
 * and streams live state into the UI once per second.
 *
 * SAFETY NET: if the backend is unreachable (not started, crashed, demo
 * laptop offline), the hook automatically falls back to the original local
 * simulation — the UI keeps working, and a `connection` field tells
 * you which mode you're in ("live" | "simulation" | "connecting").
 * It keeps retrying every 3 s and auto-upgrades back to live.
 *
 * FORCED MODE: pass { forceMode: 'simulation' } to connect to the real
 * backend feed (shows "connecting" while waiting/retrying — never fakes
 * data). Pass { forceMode: 'live' } to stay fully empty/idle — no backend
 * call, no local demo data, `connection` is always "empty". Used by the
 * dedicated /live/* and /sim/* page sets so each mode is fully independent.
 *
 * Pass { forceMode: 'live-isolated' } to mirror a module-level singleton
 * simulation engine (see liveIsolatedEngine.js) instead of connecting to
 * the shared backend. That engine never opens a WebSocket and never writes
 * to localStorage/shared state, so nothing it produces (including
 * emergency/dispatch events) ever reaches any other page — sim or live.
 * Because the engine lives outside this hook/component, it also keeps
 * running across navigation — switching to another page and back does NOT
 * reset it. Used only by /live/map so that page can "work" like the sim
 * City Map, persistently, without ever leaking data elsewhere.
 *
 * Return shape is a SUPERSET of v1 — every existing page keeps working,
 * plus new fields: vehicleTypes, totalCountToday, greenTimes, phaseRemaining,
 * connection.
 */

import { useState, useEffect, useRef, useCallback } from 'react';
import { distributeVehicleTypesByLane, capLaneVehicles, computeGreenTime } from '../utils/vehicleDensity.js';
import { getLiveIsolatedEngine } from './liveIsolatedEngine.js';

const WS_URL = import.meta.env.VITE_BACKEND_WS || 'ws://localhost:8000/ws/traffic';
const RECONNECT_MS = 3000;

const LANES = ['Lane 1', 'Lane 2', 'Lane 3', 'Lane 4'];
const LANE_DIRS = ['North', 'South', 'East', 'West'];
const EMERGENCY_TYPES = ['🚑 Ambulance', '🚒 Fire Truck', '🚓 Police'];
const YELLOW_DURATION = 1000;
const EMERGENCY_DURATION = 15000; // kept in sync with EMERGENCY_HOLD in backend/engine/state.py
// 2s all-red pause after an emergency vehicle clears, before the next lane
// gets green — kept in sync with POST_EMERGENCY_ALL_RED in
// backend/engine/state.py so the Signal Timing card and the 3D signal-pole
// lights (CameraGrid) always agree, live or in local-sim fallback.
const POST_EMERGENCY_ALL_RED_MS = 2000;

const rand = (min, max) => Math.floor(Math.random() * (max - min + 1)) + min;
// Random walk for a red lane's queue: irregular pause/burst arrivals while
// it's still below its own randomised cap, then a real pull-down once it
// reaches that cap — so the number keeps visibly bouncing near the ceiling
// instead of clipping flat and freezing there for many ticks.
const queueStep = (count, cap) => {
  if (count >= cap) return -rand(1, 3);
  return Math.random() < 0.65 ? rand(2, 6) : 0;
};

// ─── initial empty state (shape matches backend payload) ─────────────────────
function emptyState() {
  return {
    signals: LANES.map((name, i) => ({
      id: i, name, state: i === 0 ? 'green' : 'red',
      isActive: i === 0, vehicleCount: 0, isEmergency: false,
    })),
    vehicleCounts: [0, 0, 0, 0],
    vehicleTypes: { car: 0, bike: 0, bus: 0, truck: 0 },
    totalVehicles: 0,
    totalCountToday: 0,
    efficiency: 90,
    avgWaitTime: 12,
    signalPhaseIndex: 0,
    greenTimes: [30, 30, 30, 30],
    phaseRemaining: 0,
    emergency: null,
    mode: 'ai',
    corridor: null,
    centers: null,
    greenWaves: [],
    sustain: { fuelSavedL: 0, co2SavedKg: 0, timeSavedH: 0 },
    centerList: [],
    centerId: localStorage.getItem('urbaneye_active_center') || 'node1',
    fleet: {
      ambulance: { ready: 3, total: 3, icon: '🚑', label: 'Ambulance' },
      fire:      { ready: 2, total: 2, icon: '🚒', label: 'Fire Truck' },
      police:    { ready: 2, total: 2, icon: '🚓', label: 'Police' },
    },
    dispatches: [],
    eventLog: [{
      id: 1,
      time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      msg: 'Connecting to Urban Eye backend…', type: 'info',
    }],
    waitingHistory: Array.from({ length: 10 }, (_, i) => ({
      time: `T-${10 - i}`, reduction: rand(10, 60), baseline: rand(40, 80),
      fuelSaved: parseFloat((rand(8, 35) * 0.001).toFixed(3)),
    })),
  };
}

// ─── car tokens for the 3D view (derived client-side from phase) ─────────────
function generateCars(activeIdx, emergencyLane = null) {
  const cars = [];
  for (let lane = 0; lane < 4; lane++) {
    const count = rand(1, 3);
    for (let i = 0; i < count; i++) {
      const isEmergencyLane = lane === emergencyLane;
      const isMoving = isEmergencyLane || lane === activeIdx;
      cars.push({
        id: `car-${lane}-${i}-${Date.now()}`,
        lane, progress: Math.random(),
        speed: isMoving ? rand(2, 5) * 0.01 : 0,
        color: isEmergencyLane ? '#ff4400' : isMoving ? '#00f5ff' : '#ff6b6b',
        isEmergency: isEmergencyLane && i === 0,
      });
    }
  }
  return cars;
}

export function useTrafficData(options = {}) {
  const { forceMode } = options; // 'live' | 'live-isolated' | 'simulation' | undefined (legacy auto)
  const [data, setData] = useState(emptyState);
  const [connection, setConnection] = useState('connecting'); // connecting | live | simulation
  const [cars, setCars] = useState(() => generateCars(0));
  const [tick, setTick] = useState(0);

  const wsRef = useRef(null);
  const simCleanupRef = useRef(null);
  const lastPhaseRef = useRef(0);
  const aliveRef = useRef(true);
  const startSimulationRef = useRef(null);

  // ── FALLBACK MODE: the original local simulation (demo never breaks) ─────
  const TICK_MS = 500;

  const startSimulation = useCallback(() => {
    if (simCleanupRef.current) return; // already running
    let tickTimer, emergencyTimer;
    let currentLane = lastPhaseRef.current;
    let phase = 'green';           // 'green' | 'yellow' — phase of currentLane
    let remaining = YELLOW_DURATION; // ms left, only counted down during 'yellow'
    let emergencyActive = false;
    let simTotalToday = rand(30000, 50000);

    // Per-lane queue of waiting vehicles — persists and accumulates over time
    // instead of being re-randomized on every phase switch.
    // each lane gets its own randomised ceiling (2-55) — not every lane
    // should realistically back up to the same maximum
    let laneCaps = LANES.map(() => rand(2, 55));
    let counts = laneCaps.map(cap => rand(Math.min(2, cap), cap));

    // Real wall-clock countdown (ms) for however long the current lane's
    // green phase has left. This uses the exact same PCU density formula
    // the Signal Timing card displays as "Xs" for that lane, so the
    // countdown shown to the user and the moment the light actually
    // switches are always the same value — no more separate "estimate"
    // that drifts from what's really driving the signal.
    const computeLaneGreenSeconds = (laneIdx, countsArr) => {
      const total = countsArr.reduce((a, b) => a + b, 0);
      const vt = {
        car: Math.round(total * 0.35), bike: Math.round(total * 0.53),
        bus: Math.round(total * 0.06),
        truck: Math.max(0, total - Math.round(total * 0.35) - Math.round(total * 0.53) - Math.round(total * 0.06)),
      };
      const perLane = distributeVehicleTypesByLane(countsArr, vt);
      const capped = capLaneVehicles(perLane[laneIdx] || { car: 0, bike: 0, bus: 0, truck: 0 }, 25);
      return Math.round(computeGreenTime(capped));
    };
    let phaseRemainingMs = computeLaneGreenSeconds(currentLane, counts) * 1000;
    // The active lane's vehicle count should hit exactly 0 at the exact
    // moment its green countdown hits 0 — not drain at some unrelated
    // random rate. So we freeze how many vehicles were queued and the
    // total phase length the instant green starts, then derive the
    // live count each tick as that same fraction of time remaining.
    let greenQueueStart = counts[currentLane];
    let greenPhaseTotalMs = phaseRemainingMs;

    let waitingHistory = Array.from({ length: 10 }, (_, i) => ({
      time: `T-${10 - i}`, reduction: rand(10, 60), baseline: rand(40, 80),
      fuelSaved: parseFloat((rand(8, 35) * 0.001).toFixed(3)),
    }));
    // avg wait only refreshes once a full 4-lane cycle completes, not
    // every tick — see lanesCompletedThisCycle below.
    let avgWaitTime = rand(8, 22);
    let lanesCompletedThisCycle = 0;

    const addEvent = (msg, type = 'info') => {
      const time = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
      setData(prev => ({
        ...prev,
        eventLog: [{ id: Date.now(), time, msg, type }, ...prev.eventLog].slice(0, 20),
      }));
    };

    // Single source of truth for what's rendered — signals, counts, and phase
    // are always written together so the UI never sees an inconsistent frame.
    const pushState = (extra = {}) => {
      const total = counts.reduce((a, b) => a + b, 0);
      simTotalToday += rand(0, 1);
      setData(prev => ({
        ...prev,
        vehicleCounts: [...counts],
        totalVehicles: total,
        totalCountToday: simTotalToday,
        vehicleTypes: {
          car: Math.round(total * 0.35), bike: Math.round(total * 0.53),
          bus: Math.round(total * 0.06),
          truck: Math.max(0, total - Math.round(total * 0.35) - Math.round(total * 0.53) - Math.round(total * 0.06)),
        },
        efficiency: rand(78, 97),
        avgWaitTime,
        greenTimes: counts.map(c => Math.min(60, Math.max(10, Math.round(Math.sqrt(c) * 10)))),
        signalPhaseIndex: currentLane,
        // Real seconds left in the current lane's green (or emergency)
        // phase — the single source of truth behind the "Xs" countdown,
        // so the UI number and the actual switch always agree.
        phaseRemaining: phase === 'green' ? Math.max(0, Math.ceil(phaseRemainingMs / 1000)) : 0,
        signals: prev.signals.map((s, i) => ({
          ...s,
          vehicleCount: counts[i],
          state: i === currentLane ? phase : 'red',
          isActive: i === currentLane && phase === 'green',
          isEmergency: emergencyActive && i === currentLane,
        })),
        ...extra,
      }));
    };

    // One tick drives everything: phase countdown, lane switching, and the
    // gradual drain/queue of vehicle counts — all in one atomic step, so
    // there's no race between "which lane is active" and "which lane drains".
    const tick = () => {
      let laneChanged = false;

      // Real wall-clock countdown, decremented by the actual tick interval
      // every tick — so "1 second" here really is one elapsed second.
      phaseRemainingMs = Math.max(0, phaseRemainingMs - TICK_MS);

      if (!emergencyActive) {
        if (phaseRemainingMs <= 0) {
          if (phase === 'red') {
            // The 2s all-red buffer opened right after an emergency
            // vehicle cleared (see scheduleEmergency below) has just run
            // out — bring the pre-empted lane's green back with a fresh,
            // real duration instead of advancing to a different lane.
            phase = 'green';
            phaseRemainingMs = computeLaneGreenSeconds(currentLane, counts) * 1000;
            greenQueueStart = counts[currentLane];
            greenPhaseTotalMs = phaseRemainingMs;
            laneChanged = true;
          } else {
            // This lane's allotted green time — the exact value the UI
            // counted down from — has fully elapsed. Advance straight to
            // the next lane's green; the on-screen yellow/red warning
            // during the last 5s of green (handled in SignalLight) already
            // covers the transition, so there's no separate real-time
            // pause here anymore.
            currentLane = (currentLane + 1) % 4;
            lastPhaseRef.current = currentLane;
            phaseRemainingMs = computeLaneGreenSeconds(currentLane, counts) * 1000;
            greenQueueStart = counts[currentLane];
            greenPhaseTotalMs = phaseRemainingMs;
            laneChanged = true;
          }
        }
      }

      // The lane whose turn it is drains toward 0 in lockstep with its own
      // countdown — reaching exactly 0 vehicles at the exact same instant
      // the green timer reaches 0s. Every other lane keeps queuing up new
      // arrivals as before.
      counts = counts.map((c, i) => {
        if (i === currentLane) {
          const next = greenPhaseTotalMs > 0
            ? Math.round(greenQueueStart * (phaseRemainingMs / greenPhaseTotalMs))
            : 0;
          if (c > 0 && next === 0) {
            // queue just cleared — pick a fresh randomised ceiling (2-55)
            // for this lane's NEXT queuing phase, instead of reusing the
            // same cap for the whole session
            laneCaps[i] = rand(2, 55);
          }
          return next;
        }
        return Math.max(0, c + queueStep(c, laneCaps[i]));
      });

      const extra = {};
      if (laneChanged) {
        waitingHistory = [
          ...waitingHistory.slice(1).map((e, i, arr) => ({ ...e, time: `T-${arr.length - i}` })),
          { time: 'T-0', reduction: rand(15, 65), baseline: rand(40, 80),
            fuelSaved: parseFloat((rand(8, 35) * 0.001).toFixed(3)) },
        ];
        extra.waitingHistory = [...waitingHistory];

        // a "cycle" = every lane has had its green once — only then refresh
        // the average-wait estimate, instead of jittering every tick.
        lanesCompletedThisCycle += 1;
        if (lanesCompletedThisCycle >= 4) {
          lanesCompletedThisCycle = 0;
          avgWaitTime = rand(8, 22);
        }
      }

      pushState(extra);

      if (laneChanged) {
        setCars(generateCars(currentLane));
        setTick(t => t + 1);
      }
    };

    const scheduleEmergency = () => {
      emergencyTimer = setTimeout(() => {
        const lane = rand(0, 3);
        const type = EMERGENCY_TYPES[rand(0, 2)];
        emergencyActive = true;
        currentLane = lane;
        lastPhaseRef.current = lane;
        phase = 'green';
        // Emergency override gets its own real countdown (the fixed
        // EMERGENCY_DURATION) instead of the stale normal-phase timer.
        phaseRemainingMs = EMERGENCY_DURATION;
        greenQueueStart = counts[lane];
        greenPhaseTotalMs = phaseRemainingMs;
        setData(prev => ({
          ...prev,
          signalPhaseIndex: lane,
          signals: prev.signals.map((s, i) => ({
            ...s, state: i === lane ? 'green' : 'red',
            isActive: i === lane, isEmergency: i === lane,
          })),
          emergency: {
            active: true, lane, laneDir: LANE_DIRS[lane], type,
            detectedAt: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }),
            clearedAt: null,
          },
        }));
        setCars(generateCars(lane, lane));
        addEvent(`${type} detected on ${LANE_DIRS[lane]} lane — override active`, 'emergency');
        setTimeout(() => {
          setData(prev => ({
            ...prev,
            emergency: prev.emergency ? { ...prev.emergency, active: false } : null,
            signals: prev.signals.map(s => ({ ...s, isEmergency: false, state: 'red', isActive: false })),
          }));
          addEvent(`${type} cleared — resuming normal cycle`, 'success');
          emergencyActive = false;
          // 2s all-red buffer before the pre-empted lane's green comes
          // back — gives the intersection a clear beat right after the
          // emergency vehicle instead of snapping straight back to green.
          // `phase = 'red'` here makes pushState render every lane red
          // (currentLane included), matching the 3D pole lights; once
          // phaseRemainingMs runs out, the tick loop above flips it back
          // to 'green' with a fresh duration. Kept in sync with
          // POST_EMERGENCY_ALL_RED in backend/engine/state.py.
          phase = 'red';
          phaseRemainingMs = POST_EMERGENCY_ALL_RED_MS;
          greenQueueStart = 0;
          greenPhaseTotalMs = phaseRemainingMs;
          setTimeout(() => setData(prev => ({ ...prev, emergency: null })), 3000);
          scheduleEmergency();
        }, EMERGENCY_DURATION);
      }, rand(180000, 360000));
    };

    addEvent('Backend offline — running local simulation', 'info');
    // seed the initial queue immediately so boxes aren't blank while waiting for the first tick
    pushState();
    tickTimer = setInterval(tick, TICK_MS);
    scheduleEmergency();

    simCleanupRef.current = () => {
      clearInterval(tickTimer);
      clearTimeout(emergencyTimer);
      simCleanupRef.current = null;
    };
  }, []);
  startSimulationRef.current = startSimulation;

  // ── LIVE MODE: consume backend WebSocket ──────────────────────────────────
  const connect = useCallback(() => {
    if (!aliveRef.current) return;
    try {
      const ws = new WebSocket(WS_URL);
      wsRef.current = ws;

      ws.onopen = () => {
        // stop local simulation if it was running — backend takes over
        simCleanupRef.current?.();
        setConnection('live');
      };

      ws.onmessage = (evt) => {
        const raw = JSON.parse(evt.data);
        if (raw.type !== 'traffic_update') return;
        // multi-center: flatten the active center's data to top level,
        // keep all centers available for the HQ overview
        let payload = raw;
        if (raw.centers) {
          const cid = localStorage.getItem('urbaneye_active_center') || 'node1';
          const mine = raw.centers[cid] || raw.centers.node1;
          payload = { ...mine, centers: raw.centers, centerList: raw.centerList, centerId: cid, greenWaves: raw.greenWaves || [] };
        }
        setData(prev => ({ ...prev, ...payload }));
        setTick(t => t + 1);
        // regenerate car tokens on phase change / emergency
        const emLane = payload.emergency?.active ? payload.emergency.lane : null;
        if (payload.signalPhaseIndex !== lastPhaseRef.current || (emLane !== null && !simCleanupRef.current)) {
          lastPhaseRef.current = payload.signalPhaseIndex;
          setCars(generateCars(payload.signalPhaseIndex, emLane));
        }
      };

      ws.onclose = () => {
        if (!aliveRef.current) return;
        // Simulation pages consume the real backend — never fake data,
        // just keep retrying the connection while it's down.
        setConnection('connecting');
        setTimeout(connect, RECONNECT_MS); // keep trying — auto-heal to live
      };
      ws.onerror = () => { try { ws.close(); } catch { /* noop */ } };
    } catch {
      setConnection('connecting');
      setTimeout(connect, RECONNECT_MS);
    }
  }, []);

  useEffect(() => {
    aliveRef.current = true;
    let unsubscribeIsolated = null;
    if (forceMode === 'live') {
      // Live pages are intentionally empty right now — no backend call,
      // no local simulation, just the blank/idle state.
      setConnection('empty');
    } else if (forceMode === 'live-isolated') {
      // Mirror the persistent, module-level singleton engine instead of
      // running a per-mount local simulation. The engine itself is
      // started once and keeps ticking independently of this component,
      // so navigating away and back does NOT reset it — only unsubscribe
      // here, never stop the engine.
      const engine = getLiveIsolatedEngine();
      engine.start();
      const applySnapshot = (snapshot) => {
        const { cars: snapCars, tick: snapTick, connection: snapConnection, ...rest } = snapshot;
        setData(rest);
        setCars(snapCars);
        setTick(snapTick);
        setConnection(snapConnection);
      };
      applySnapshot(engine.getSnapshot());
      unsubscribeIsolated = engine.subscribe(applySnapshot);
    } else {
      // 'simulation' (and legacy default) — connect to the real backend.
      connect();
    }
    return () => {
      aliveRef.current = false;
      try { wsRef.current?.close(); } catch { /* noop */ }
      simCleanupRef.current?.();
      unsubscribeIsolated?.();
    };
  }, [connect, forceMode]);

  // ── local (isolated) fleet dispatch / green-wave triggers ────────────────
  // Delegate straight to the persistent singleton engine — no fetch to the
  // real backend, nothing in localStorage, so these are safe to call even
  // when a real backend is running elsewhere; nothing here can reach it.
  const dispatchLocalUnit = useCallback((vtype, hospital, lane, travel = 45) => {
    return getLiveIsolatedEngine().dispatchUnit(vtype, hospital, lane, travel);
  }, []);

  const startLocalGreenWave = useCallback((vehicle, route, lanes, segment = 25) => {
    return getLiveIsolatedEngine().startGreenWave(vehicle, route, lanes, segment);
  }, []);

  return {
    ...data,
    cars,
    tick,
    connection, // "live" (backend) | "simulation" (fallback / isolated local sim) | "connecting"
    dispatchLocalUnit,
    startLocalGreenWave,
  };
}