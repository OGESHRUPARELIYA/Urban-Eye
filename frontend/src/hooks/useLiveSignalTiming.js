import { useEffect, useState } from 'react';
import { subscribeFeeds, getFeeds } from '../utils/videoFeedStore.js';
import { DETECTION_WS_BASE } from '../config.js';
import { setActiveCamera } from '../utils/detectionApi.js';

/**
 * useLiveSignalTiming — drives Live Monitor's Signal Timing card from the
 * real detection backend instead of useTrafficData's forceMode:'live'
 * (which intentionally never runs any sim and just sits on its hardcoded
 * `emptyState()` defaults — signalPhaseIndex: 0, greenTimes: [30,30,30,30],
 * every lane frozen at 0 forever — see useTrafficData.js).
 *
 * The detection backend already computes a real recommended green time per
 * camera every frame (backend/Source Code/backend/stream.py's
 * `camera_snapshot()` → `state.signal_calc.get_signal_data()` →
 * `signal.greenTimeSeconds`), alongside the real momentary vehicle count
 * (`signal.totalVehicles`, the same number useLiveVehicleCounts/
 * useLiveAnalytics use), confirmed ambulance/fire-engine counts
 * (`emergencyCounts` — cumulative, never goes back down, used only to
 * notice a NEW emergency vehicle) and THIS-frame confirmed emergency boxes
 * (`emergencyLiveCounts` — resets every frame, used to know whether that
 * vehicle is still actually on screen right now). This hook is the piece
 * that turns those per-camera numbers into one physically-plausible 4-way
 * intersection: one lane green at a time, each getting *its own real* AI
 * green-time recommendation for the duration of its turn — the instant it
 * hits 0, the next lane opens directly at its own real recommendation (no
 * yellow transition).
 *
 * Emergency pre-emption: the instant a NEW ambulance/fire engine is
 * confirmed on a lane, that lane jumps to green immediately. It then stays
 * green for as long as `emergencyLiveCounts` keeps reporting it on screen —
 * there is no fixed timer — and once it's no longer detected, the lane
 * holds green for one more EMERGENCY_EXIT_GRACE_MS as a buffer (in case the
 * model drops a frame or the vehicle is briefly occluded) before the cycle
 * resumes at the next lane. A safety ceiling (MAX_EMERGENCY_HOLD_MS) forces
 * the override to end even if detection stalls entirely, so a camera glitch
 * can never freeze the intersection on one lane forever.
 *
 * Module-level singleton (own WebSocket + own cycle state), same pattern as
 * useLiveAnalytics.js / useLiveEventLog.js, so the light keeps cycling in
 * the background for as long as a session runs, regardless of which page
 * is mounted, and going Analytics → Monitor → Analytics never resets or
 * skips a phase.
 */
const LANES = ['Lane 1', 'Lane 2', 'Lane 3', 'Lane 4'];
const LANE_DIRS = ['North', 'South', 'East', 'West'];
const EMERGENCY_TYPES = { Ambulance: 'Ambulance', 'Fire Engine': 'Fire Engine' };

const TICK_MS = 500;
// Extra hold time after the emergency vehicle is no longer detected on
// screen (emergencyLiveCounts drops to 0 for its lane) before the lane
// actually releases — a short buffer against a dropped frame / brief
// occlusion, not a "how long it stays green" timer.
const EMERGENCY_EXIT_GRACE_MS = 5000;
// Safety ceiling: if an emergency override has held a lane for this long —
// e.g. detection stalls and emergencyLiveCounts never reports the vehicle
// gone — force the cycle to resume anyway rather than freeze indefinitely.
const MAX_EMERGENCY_HOLD_MS = 90000;
// Purely a display value for the indefinite part of the hold (vehicle still
// on screen, phase not actually counting down toward anything — see tick()).
// Must be above the Monitor page's own "closing soon" threshold (5s) so the
// tile doesn't flash amber the whole time it's holding; the real countdown
// — and the real amber warning — only starts once EMERGENCY_EXIT_GRACE_MS
// is armed after the vehicle leaves frame.
const EMERGENCY_HOLD_DISPLAY_MS = 15000;
const DEFAULT_GREEN_SEC = 20;    // used only before a camera has reported its first real reading

function freshSignals() {
  return LANES.map((name, i) => ({
    id: i, name, state: i === 0 ? 'green' : 'red',
    isActive: i === 0, vehicleCount: 0, isEmergency: false,
  }));
}

// ── module-level state (the persistent "engine") ───────────────────────────
let laneGreenTimes = [0, 0, 0, 0];      // latest real AI green-time recommendation per lane
let laneVehicleCounts = [0, 0, 0, 0];   // latest real momentary vehicle count per lane
let camerasReady = [false, false, false, false];

let signals = freshSignals();
let signalPhaseIndex = 0;
let greenTimes = [DEFAULT_GREEN_SEC, DEFAULT_GREEN_SEC, DEFAULT_GREEN_SEC, DEFAULT_GREEN_SEC];
let phaseRemaining = DEFAULT_GREEN_SEC;
let emergency = null; // { active, lane, laneDir, type } | null
let connection = 'empty'; // 'empty' | 'connecting' | 'live'

let currentLane = 0;
let phase = 'green'; // always 'green' now — no yellow transition between lanes
let phaseRemainingMs = DEFAULT_GREEN_SEC * 1000;
let emergencyActive = false;
// Whether the emergency vehicle holding `currentLane` is still visible on
// screen THIS frame (from emergencyLiveCounts). While true, tick() doesn't
// touch phaseRemainingMs at all — the lane just stays green. The moment it
// goes false, phaseRemainingMs is armed with EMERGENCY_EXIT_GRACE_MS and
// counts down normally from there.
let emergencyPresent = false;
let emergencyHoldStartedAt = 0; // wall-clock ms — backs MAX_EMERGENCY_HOLD_MS

// Operator Control's MANUAL mode + green-time slider (see LiveControlPanel.jsx)
// — while enabled, every lane's green time (both the badges on all four
// Signal Timing tiles and the tall signal boxes next to the videos) is
// pinned to this single operator-chosen value instead of each camera's own
// real AI recommendation. Off by default (AI mode).
let manualOverride = { enabled: false, greenTime: DEFAULT_GREEN_SEC };

const prevEmergencyCounts = {}; // laneIdx -> { Ambulance, 'Fire Engine' }
const pendingEmergencies = {};  // laneIdx -> { lastSeenAt }

const listeners = new Set();
let started = false;
let ws = null;
let wsSessionId = null;
let retryTimer = null;

function realGreenSecFor(laneIdx) {
  if (manualOverride.enabled) return manualOverride.greenTime;
  return camerasReady[laneIdx] ? laneGreenTimes[laneIdx] : DEFAULT_GREEN_SEC;
}

function notify() {
  const snapshot = { signals, signalPhaseIndex, greenTimes, phaseRemaining, emergency, connection };
  listeners.forEach((listener) => listener(snapshot));
}

// ── "only the green lane runs" ────────────────────────────────────────────
// In 4-lane sessions the backend only decodes + runs detection on the
// camera whose lane is green; the other three are paused at their current
// frame. This keeps it in sync with whichever lane this engine has green
// (normal cycle, emergency pre-emption, or operator Force-green alike).
let syncedActive = { sessionId: null, lane: null };
let syncRetryTimer = null;

function syncActiveCamera() {
  const session = getFeeds().session;
  if (!session || session.mode !== 'four') return;
  if (syncedActive.sessionId === session.id && syncedActive.lane === currentLane) return;
  const target = { sessionId: session.id, lane: currentLane };
  syncedActive = target;
  clearTimeout(syncRetryTimer);
  setActiveCamera(session.id, currentLane).catch(() => {
    // Network hiccup — allow a resend on the next tick if still current.
    if (syncedActive === target) syncedActive = { sessionId: null, lane: null };
  });
}

function pushSignals() {
  signals = LANES.map((name, i) => ({
    id: i, name,
    vehicleCount: laneVehicleCounts[i],
    state: i === currentLane ? phase : 'red',
    isActive: i === currentLane && phase === 'green',
    isEmergency: emergencyActive && i === currentLane,
  }));
  signalPhaseIndex = currentLane;
  greenTimes = manualOverride.enabled
    ? [manualOverride.greenTime, manualOverride.greenTime, manualOverride.greenTime, manualOverride.greenTime]
    : [...laneGreenTimes];
  phaseRemaining = phase === 'green' ? Math.max(0, Math.ceil(phaseRemainingMs / 1000)) : 0;
  syncActiveCamera();
  notify();
}

/** Called by LiveControlPanel whenever MANUAL mode is toggled or its green-time
 * slider moves. When enabling (or already enabled and the slider changes), the
 * lane currently mid-green-phase also has its live countdown snapped to the
 * new value immediately — not just the other three lanes' badges — so
 * dragging the slider visibly speeds up/slows down whichever lane is green
 * right now. Disabling hands the currently-active lane's countdown back to
 * its real AI recommendation the same way. */
export function setManualGreenOverride({ enabled, greenTime } = {}) {
  manualOverride = {
    enabled: !!enabled,
    greenTime: greenTime != null ? greenTime : manualOverride.greenTime,
  };
  if (phase === 'green') {
    phaseRemainingMs = realGreenSecFor(currentLane) * 1000;
  }
  pushSignals();
}

/** Called by LiveControlPanel's "Force lane green" buttons (manual mode
 * only). Immediately jumps the actual currently-green lane in the engine —
 * not just a badge — to `laneIdx`, exactly like the normal end-of-phase
 * handoff in tick() does: the lane that was green switches straight to red
 * with no yellow transition, and the forced lane opens at its real green
 * time (the operator's manual slider value if MANUAL override is on,
 * otherwise that lane's own AI recommendation). Also clears any in-progress
 * emergency pre-emption, since the operator is now manually taking over the
 * cycle. */
export function forceLaneGreen(laneIdx) {
  if (laneIdx == null || laneIdx < 0 || laneIdx > 3 || laneIdx === currentLane) return;
  emergencyActive = false;
  emergencyPresent = false;
  emergency = null;
  currentLane = laneIdx;
  phase = 'green';
  phaseRemainingMs = realGreenSecFor(currentLane) * 1000;
  pushSignals();
}

function resetAccumulators() {
  laneGreenTimes = [0, 0, 0, 0];
  laneVehicleCounts = [0, 0, 0, 0];
  camerasReady = [false, false, false, false];
  signals = freshSignals();
  signalPhaseIndex = 0;
  greenTimes = [DEFAULT_GREEN_SEC, DEFAULT_GREEN_SEC, DEFAULT_GREEN_SEC, DEFAULT_GREEN_SEC];
  phaseRemaining = DEFAULT_GREEN_SEC;
  emergency = null;
  currentLane = 0;
  phase = 'green';
  phaseRemainingMs = DEFAULT_GREEN_SEC * 1000;
  emergencyActive = false;
  emergencyPresent = false;
  emergencyHoldStartedAt = 0;
  Object.keys(prevEmergencyCounts).forEach((k) => delete prevEmergencyCounts[k]);
  Object.keys(pendingEmergencies).forEach((k) => delete pendingEmergencies[k]);
}

function computeFromSnapshot(snapshot) {
  const cameras = snapshot?.cameras || [];
  connection = cameras.length === 0 ? 'connecting' : 'live';
  const now = Date.now();

  [0, 1, 2, 3].forEach((laneIdx) => {
    const cam = cameras.find((c) => c.index === laneIdx);
    if (!cam?.signal) return;
    laneGreenTimes[laneIdx] = Math.round(cam.signal.greenTimeSeconds ?? DEFAULT_GREEN_SEC);
    laneVehicleCounts[laneIdx] = cam.signal.totalVehicles ?? 0;
    camerasReady[laneIdx] = true;
  });

  // ── real emergency pre-emption — a confirmed ambulance/fire-engine count
  // going up on a lane that isn't already the emergency lane jumps the
  // cycle there immediately, exactly like the simulation's override ───────
  let preemptLane = null;
  let preemptType = null;
  cameras.forEach((cam) => {
    const laneIdx = cam.index;
    const counts = cam.emergencyCounts || {};
    const prevCounts = prevEmergencyCounts[laneIdx] || {};
    Object.keys(EMERGENCY_TYPES).forEach((cls) => {
      const count = counts[cls] || 0;
      const prevCount = prevCounts[cls] || 0;
      if (count > prevCount && !(emergencyActive && currentLane === laneIdx)) {
        preemptLane = laneIdx;
        preemptType = cls;
      }
      prevCounts[cls] = count;
    });
    prevEmergencyCounts[laneIdx] = prevCounts;
  });

  if (preemptLane !== null) {
    currentLane = preemptLane;
    phase = 'green';
    emergencyActive = true;
    emergencyPresent = true;      // just confirmed this frame — it's on screen now
    emergencyHoldStartedAt = now;
    phaseRemainingMs = EMERGENCY_HOLD_DISPLAY_MS; // held, not counting down — see tick()
    emergency = {
      active: true, lane: preemptLane, laneDir: LANE_DIRS[preemptLane], type: preemptType,
      detectedAt: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }),
    };
  }

  // ── is the emergency vehicle holding currentLane still actually on
  // screen THIS frame? Drives the "green until it leaves, +5s" behaviour.
  // Falls back to the old "recently confirmed" heuristic on older backend
  // payloads that don't send emergencyLiveCounts yet, so nothing breaks
  // mid-rollout. ────────────────────────────────────────────────────────
  if (emergencyActive) {
    const cam = cameras.find((c) => c.index === currentLane);
    const liveCounts = cam?.emergencyLiveCounts;
    const stillVisible = liveCounts
      ? Object.values(liveCounts).some((v) => v > 0)
      : Boolean(pendingEmergencies[currentLane] && now - pendingEmergencies[currentLane].lastSeenAt < 2000);

    if (stillVisible) {
      pendingEmergencies[currentLane] = { lastSeenAt: now };
      if (emergencyPresent === false) {
        // it came back into view before the exit grace ran out — cancel
        // the countdown and go back to holding indefinitely
        emergencyPresent = true;
        phaseRemainingMs = EMERGENCY_HOLD_DISPLAY_MS;
      }
    } else if (emergencyPresent) {
      // just lost it this frame — arm the exit grace countdown; tick()
      // will count this down like a normal phase from here on
      emergencyPresent = false;
      phaseRemainingMs = EMERGENCY_EXIT_GRACE_MS;
    }

    // safety ceiling — never hold a single lane forever on a detection stall
    if (now - emergencyHoldStartedAt >= MAX_EMERGENCY_HOLD_MS) {
      emergencyPresent = false;
      phaseRemainingMs = Math.min(phaseRemainingMs || EMERGENCY_EXIT_GRACE_MS, TICK_MS);
    }
  }

  // clear stale pending emergencies (no confirmed frame for a while) so a
  // fresh emergency later doesn't read a leftover "recently seen" flag
  Object.entries(pendingEmergencies).forEach(([laneIdx, p]) => {
    if (now - p.lastSeenAt >= EMERGENCY_EXIT_GRACE_MS && Number(laneIdx) !== currentLane) {
      delete pendingEmergencies[laneIdx];
    }
  });

  pushSignals();
}

function tick() {
  // While an emergency override is holding its lane and the vehicle is
  // still visible on screen, the phase doesn't count down at all — it just
  // stays green. The instant it's no longer detected, emergencyPresent
  // flips false and phaseRemainingMs gets armed with the exit grace (see
  // computeFromSnapshot above), and from that point on it counts down here
  // exactly like a normal phase.
  if (emergencyActive && emergencyPresent) {
    pushSignals();
    return;
  }

  phaseRemainingMs = Math.max(0, phaseRemainingMs - TICK_MS);

  if (phaseRemainingMs <= 0) {
    // No yellow transition — the moment a lane's real green-time
    // recommendation hits 0, the next lane opens directly at its own
    // real green-time recommendation. Runs the same whether the phase
    // that just ended was a normal green or an emergency override.
    emergencyActive = false;
    emergencyPresent = false;
    emergency = null;
    currentLane = (currentLane + 1) % 4;
    phase = 'green';
    phaseRemainingMs = realGreenSecFor(currentLane) * 1000;
  }

  pushSignals();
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
    syncedActive = { sessionId: null, lane: null };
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
}

/** Starts the engine without subscribing a listener — see primeLiveAnalytics
 * / primeLiveSustainability for why Live Monitor calls this on mount. */
export function primeLiveSignalTiming() {
  ensureStarted();
}

export function useLiveSignalTiming() {
  const [state, setState] = useState(() => (
    { signals, signalPhaseIndex, greenTimes, phaseRemaining, emergency, connection }
  ));

  useEffect(() => {
    ensureStarted();
    listeners.add(setState);
    setState({ signals, signalPhaseIndex, greenTimes, phaseRemaining, emergency, connection });
    return () => listeners.delete(setState);
  }, []);

  return state;
}
