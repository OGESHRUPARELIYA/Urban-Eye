/**
 * URBAN EYE — liveIsolatedEngine
 *
 * A self-contained traffic simulation that lives at MODULE scope (a
 * singleton), not inside any React component. This is what powers
 * /live/map's "isolated" mode: it behaves like the sim City Map (signals
 * cycle, vehicles queue, emergencies happen, fleet can be dispatched,
 * green waves can be started) but:
 *
 *   - never opens a WebSocket to the real backend
 *   - never writes to localStorage or any other shared state
 *   - therefore never reaches any other page, live or sim
 *
 * Because it's a module singleton instead of component state, it keeps
 * running (signals keep cycling, dispatches keep progressing) even while
 * the CityMap page is unmounted — e.g. when the user navigates to another
 * page and comes back, nothing has reset; it picks up wherever it left off.
 * It only truly resets on a full page reload.
 */

import { distributeVehicleTypesByLane, capLaneVehicles, computeGreenTime } from '../utils/vehicleDensity.js';

const LANES = ['Lane 1', 'Lane 2', 'Lane 3', 'Lane 4'];
const LANE_DIRS = ['North', 'South', 'East', 'West'];
const EMERGENCY_TYPES = ['🚑 Ambulance', '🚒 Fire Truck', '🚓 Police'];
const YELLOW_DURATION = 1000;
const EMERGENCY_DURATION = 15000; // kept in sync with EMERGENCY_HOLD in backend/engine/state.py
const POST_EMERGENCY_ALL_RED_MS = 2000; // kept in sync with POST_EMERGENCY_ALL_RED in backend/engine/state.py
const TICK_MS = 500;

// thresholds mirror backend/engine/fleet.py and backend/engine/greenwave.py
const VEHICLE_META = {
  ambulance: { icon: '🚑', label: 'Ambulance', total: 3 },
  fire:      { icon: '🚒', label: 'Fire Truck', total: 2 },
  police:    { icon: '🚓', label: 'Police',     total: 2 },
};
const FLEET_PREEMPT_AT = 20;
const FLEET_DETECT_AT = 10;
const FLEET_PASS_HOLD = 5;
const FLEET_RETURN_AT = -15;

const WAVE_PREEMPT_AT = 20;
const WAVE_PASS_HOLD = 6;
const WAVE_CLEANUP_AT = -12;
const WAVE_VEHICLE_ICONS = { ambulance: '🚑', fire: '🚒', police: '🚓' };

const rand = (min, max) => Math.floor(Math.random() * (max - min + 1)) + min;
const queueStep = (count, cap) => {
  if (count >= cap) return -rand(1, 3);
  return Math.random() < 0.65 ? rand(2, 6) : 0;
};

function initialState() {
  return {
    signals: LANES.map((name, i) => ({
      id: i, name, state: i === 0 ? 'green' : 'red',
      isActive: i === 0, vehicleCount: 0, isEmergency: false,
    })),
    vehicleCounts: [0, 0, 0, 0],
    vehicleTypes: { car: 0, bike: 0, bus: 0, truck: 0 },
    totalVehicles: 0,
    totalCountToday: rand(30000, 50000),
    efficiency: 90,
    avgWaitTime: rand(8, 22),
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
    centerId: 'node1',
    fleet: {
      ambulance: { ready: 3, total: 3, icon: '🚑', label: 'Ambulance' },
      fire:      { ready: 2, total: 2, icon: '🚒', label: 'Fire Truck' },
      police:    { ready: 2, total: 2, icon: '🚓', label: 'Police' },
    },
    dispatches: [],
    eventLog: [{
      id: 1,
      time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      msg: 'Local simulation running — independent of backend/other pages', type: 'info',
    }],
    waitingHistory: Array.from({ length: 10 }, (_, i) => ({
      time: `T-${10 - i}`, reduction: rand(10, 60), baseline: rand(40, 80),
      fuelSaved: parseFloat((rand(8, 35) * 0.001).toFixed(3)),
    })),
    cars: [],
    tick: 0,
    connection: 'simulation',
  };
}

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

class LiveIsolatedEngine {
  constructor() {
    this.state = initialState();
    this.listeners = new Set();
    this.started = false;

    // mutable simulation locals (mirrors the old per-hook closure)
    this.currentLane = 0;
    this.phase = 'green';
    this.emergencyActive = false;
    this.laneCaps = LANES.map(() => rand(2, 55));
    this.counts = this.laneCaps.map((cap) => rand(Math.min(2, cap), cap));
    this.phaseRemainingMs = 0;
    this.greenQueueStart = 0;
    this.greenPhaseTotalMs = 0;
    this.lanesCompletedThisCycle = 0;
    this.simTotalToday = this.state.totalCountToday;
    this.avgWaitTime = this.state.avgWaitTime;
    this.waitingHistory = [...this.state.waitingHistory];

    // fleet / green-wave locals
    this.fleetAvailable = { ambulance: 3, fire: 2, police: 2 };
    this.dispatches = [];
    this.greenWaves = [];
    this.corridor = null;
    this.dispatchId = 1;
    this.waveId = 1;

    this.tickTimer = null;
    this.emergencyTimer = null;
  }

  subscribe(listener) {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  getSnapshot() {
    return this.state;
  }

  notify() {
    for (const l of this.listeners) l(this.state);
  }

  setState(patch) {
    this.state = { ...this.state, ...patch };
    this.notify();
  }

  addEvent(msg, type = 'info') {
    const time = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    this.setState({
      eventLog: [{ id: Date.now(), time, msg, type }, ...this.state.eventLog].slice(0, 20),
    });
  }

  computeLaneGreenSeconds(laneIdx, countsArr) {
    const total = countsArr.reduce((a, b) => a + b, 0);
    const vt = {
      car: Math.round(total * 0.35), bike: Math.round(total * 0.53),
      bus: Math.round(total * 0.06),
      truck: Math.max(0, total - Math.round(total * 0.35) - Math.round(total * 0.53) - Math.round(total * 0.06)),
    };
    const perLane = distributeVehicleTypesByLane(countsArr, vt);
    const capped = capLaneVehicles(perLane[laneIdx] || { car: 0, bike: 0, bus: 0, truck: 0 }, 25);
    return Math.round(computeGreenTime(capped));
  }

  start() {
    if (this.started) return; // singleton — already running, just keep going
    this.started = true;
    this.phaseRemainingMs = this.computeLaneGreenSeconds(this.currentLane, this.counts) * 1000;
    this.greenQueueStart = this.counts[this.currentLane];
    this.greenPhaseTotalMs = this.phaseRemainingMs;
    this.state = { ...this.state, cars: generateCars(this.currentLane) };
    this.pushState();
    this.tickTimer = setInterval(() => this.tick(), TICK_MS);
    this.scheduleEmergency();
  }

  pushState(extra = {}) {
    const total = this.counts.reduce((a, b) => a + b, 0);
    this.simTotalToday += rand(0, 1);
    const s = this.state;
    this.setState({
      vehicleCounts: [...this.counts],
      totalVehicles: total,
      totalCountToday: this.simTotalToday,
      vehicleTypes: {
        car: Math.round(total * 0.35), bike: Math.round(total * 0.53),
        bus: Math.round(total * 0.06),
        truck: Math.max(0, total - Math.round(total * 0.35) - Math.round(total * 0.53) - Math.round(total * 0.06)),
      },
      efficiency: rand(78, 97),
      avgWaitTime: this.avgWaitTime,
      greenTimes: this.counts.map((c) => Math.min(60, Math.max(10, Math.round(Math.sqrt(c) * 10)))),
      signalPhaseIndex: this.currentLane,
      phaseRemaining: this.phase === 'green' ? Math.max(0, Math.ceil(this.phaseRemainingMs / 1000)) : 0,
      signals: s.signals.map((sig, i) => ({
        ...sig,
        vehicleCount: this.counts[i],
        state: i === this.currentLane ? this.phase : 'red',
        isActive: i === this.currentLane && this.phase === 'green',
        isEmergency: this.emergencyActive && i === this.currentLane,
      })),
      dispatches: this.dispatches,
      greenWaves: this.greenWaves,
      corridor: this.corridor,
      fleet: {
        ambulance: { ready: this.fleetAvailable.ambulance, total: 3, icon: '🚑', label: 'Ambulance' },
        fire:      { ready: this.fleetAvailable.fire,      total: 2, icon: '🚒', label: 'Fire Truck' },
        police:    { ready: this.fleetAvailable.police,    total: 2, icon: '🚓', label: 'Police' },
      },
      ...extra,
    });
  }

  advanceFleetAndWaves() {
    const now = Date.now();

    this.dispatches = this.dispatches.map((d) => {
      const elapsed = (now - d.startedAt) / 1000;
      const eta = Math.round(d.totalEta - elapsed);
      let phaseD = d.phase;
      if (phaseD === 'enroute' && eta <= FLEET_PREEMPT_AT) {
        phaseD = 'preempted';
        this.corridor = { active: true, hospital: d.hospital, lane: d.lane };
        this.addEvent(`🛰 GPS pre-emption — ${d.icon} ${d.label} ETA ${eta}s, corridor opening`, 'emergency');
      } else if (phaseD === 'preempted' && eta <= FLEET_DETECT_AT) {
        phaseD = 'detected';
        this.addEvent(`📹 Camera confirmed ${d.icon} ${d.label} in lane — corridor locked`, 'emergency');
      } else if (phaseD === 'detected' && eta <= 0) {
        phaseD = 'passing';
        this.addEvent(`${d.icon} ${d.label} passing junction`, 'info');
      } else if (phaseD === 'passing' && eta <= -FLEET_PASS_HOLD) {
        phaseD = 'cleared';
        if (this.corridor?.hospital === d.hospital) this.corridor = null;
        this.addEvent(`✅ ${d.icon} ${d.label} cleared junction — adaptive optimization resumed`, 'success');
      } else if (phaseD === 'cleared' && eta <= FLEET_RETURN_AT) {
        phaseD = 'done';
        this.fleetAvailable[d.vtype] = (this.fleetAvailable[d.vtype] ?? 0) + 1;
        this.addEvent(`${d.icon} ${d.label} unit back in service`, 'info');
      }
      return { ...d, eta, phase: phaseD };
    }).filter((d) => d.phase !== 'done');

    this.greenWaves = this.greenWaves.map((w) => {
      const elapsed = (now - w.startedAt) / 1000;
      const hops = w.hops.map((hop, i) => {
        const eta = Math.round(w.segment * (i + 1) - elapsed);
        let status = hop.status;
        if (status === 'pending' && eta <= WAVE_PREEMPT_AT) {
          status = 'opening';
          this.corridor = { active: true, hospital: `Green Wave ${w.icon}`, lane: hop.lane };
          this.addEvent(`🌊 Green Wave: ${w.icon} ETA ${eta}s — corridor opening (junction ${i + 1}/${w.hops.length})`, 'emergency');
        } else if (status === 'opening' && eta <= 0) {
          status = 'passing';
          this.addEvent(`🌊 ${w.icon} passing junction ${i + 1}/${w.hops.length}`, 'info');
        } else if (status === 'passing' && eta <= -WAVE_PASS_HOLD) {
          status = 'cleared';
          if (this.corridor?.hospital === `Green Wave ${w.icon}` && this.corridor?.lane === hop.lane) {
            this.corridor = null;
          }
          this.addEvent(`✅ Green Wave junction ${i + 1}/${w.hops.length} cleared — AI resumed`, 'success');
        }
        return { ...hop, eta, status };
      });
      return { ...w, hops };
    }).filter((w) => w.hops[w.hops.length - 1].eta > WAVE_CLEANUP_AT);
  }

  tick() {
    let laneChanged = false;
    this.phaseRemainingMs = Math.max(0, this.phaseRemainingMs - TICK_MS);

    if (!this.emergencyActive) {
      if (this.phaseRemainingMs <= 0) {
        if (this.phase === 'red') {
          this.phase = 'green';
          this.phaseRemainingMs = this.computeLaneGreenSeconds(this.currentLane, this.counts) * 1000;
          this.greenQueueStart = this.counts[this.currentLane];
          this.greenPhaseTotalMs = this.phaseRemainingMs;
          laneChanged = true;
        } else {
          this.currentLane = (this.currentLane + 1) % 4;
          this.phaseRemainingMs = this.computeLaneGreenSeconds(this.currentLane, this.counts) * 1000;
          this.greenQueueStart = this.counts[this.currentLane];
          this.greenPhaseTotalMs = this.phaseRemainingMs;
          laneChanged = true;
        }
      }
    }

    this.counts = this.counts.map((c, i) => {
      if (i === this.currentLane) {
        const next = this.greenPhaseTotalMs > 0
          ? Math.round(this.greenQueueStart * (this.phaseRemainingMs / this.greenPhaseTotalMs))
          : 0;
        if (c > 0 && next === 0) this.laneCaps[i] = rand(2, 55);
        return next;
      }
      return Math.max(0, c + queueStep(c, this.laneCaps[i]));
    });

    const extra = {};
    if (laneChanged) {
      this.waitingHistory = [
        ...this.waitingHistory.slice(1).map((e, i, arr) => ({ ...e, time: `T-${arr.length - i}` })),
        { time: 'T-0', reduction: rand(15, 65), baseline: rand(40, 80),
          fuelSaved: parseFloat((rand(8, 35) * 0.001).toFixed(3)) },
      ];
      extra.waitingHistory = [...this.waitingHistory];
      this.lanesCompletedThisCycle += 1;
      if (this.lanesCompletedThisCycle >= 4) {
        this.lanesCompletedThisCycle = 0;
        this.avgWaitTime = rand(8, 22);
      }
    }

    this.advanceFleetAndWaves();
    this.pushState(extra);

    if (laneChanged) {
      const emLane = this.emergencyActive ? this.currentLane : null;
      this.setState({ cars: generateCars(this.currentLane, emLane), tick: this.state.tick + 1 });
    }
  }

  scheduleEmergency() {
    this.emergencyTimer = setTimeout(() => {
      const lane = rand(0, 3);
      const type = EMERGENCY_TYPES[rand(0, 2)];
      this.emergencyActive = true;
      this.currentLane = lane;
      this.phase = 'green';
      this.phaseRemainingMs = EMERGENCY_DURATION;
      this.greenQueueStart = this.counts[lane];
      this.greenPhaseTotalMs = this.phaseRemainingMs;
      this.setState({
        signalPhaseIndex: lane,
        signals: this.state.signals.map((s, i) => ({
          ...s, state: i === lane ? 'green' : 'red',
          isActive: i === lane, isEmergency: i === lane,
        })),
        emergency: {
          active: true, lane, laneDir: LANE_DIRS[lane], type,
          detectedAt: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }),
          clearedAt: null,
        },
        cars: generateCars(lane, lane),
      });
      this.addEvent(`${type} detected on ${LANE_DIRS[lane]} lane — override active`, 'emergency');

      setTimeout(() => {
        this.setState({
          emergency: this.state.emergency ? { ...this.state.emergency, active: false } : null,
          signals: this.state.signals.map((s) => ({ ...s, isEmergency: false, state: 'red', isActive: false })),
        });
        this.addEvent(`${type} cleared — resuming normal cycle`, 'success');
        this.emergencyActive = false;
        this.phase = 'red';
        this.phaseRemainingMs = POST_EMERGENCY_ALL_RED_MS;
        this.greenQueueStart = 0;
        this.greenPhaseTotalMs = this.phaseRemainingMs;
        setTimeout(() => this.setState({ emergency: null }), 3000);
        this.scheduleEmergency();
      }, EMERGENCY_DURATION);
    }, rand(180000, 360000));
  }

  // ── public actions used by the CityMap page ──────────────────────────────
  dispatchUnit(vtype, hospital, lane, travel = 45) {
    const meta = VEHICLE_META[vtype];
    if (!meta) return { error: `unknown vehicle type '${vtype}'` };
    if ((this.fleetAvailable[vtype] ?? 0) <= 0) return { error: `no ${meta.label} available` };
    this.fleetAvailable[vtype] -= 1;
    const d = {
      id: this.dispatchId++,
      vtype, icon: meta.icon, label: meta.label,
      hospital, lane: ((lane % 4) + 4) % 4,
      totalEta: travel, eta: travel, phase: 'enroute', startedAt: Date.now(),
    };
    this.dispatches = [...this.dispatches, d];
    this.setState({
      dispatches: this.dispatches,
      fleet: {
        ambulance: { ready: this.fleetAvailable.ambulance, total: 3, icon: '🚑', label: 'Ambulance' },
        fire:      { ready: this.fleetAvailable.fire,      total: 2, icon: '🚒', label: 'Fire Truck' },
        police:    { ready: this.fleetAvailable.police,    total: 2, icon: '🚓', label: 'Police' },
      },
    });
    this.addEvent(`${meta.icon} ${meta.label} dispatched to ${hospital} — ETA ${travel}s`, 'info');
    return d;
  }

  startGreenWave(vehicle, route, lanes, segment = 25) {
    if (!Array.isArray(route) || route.length < 2) return { error: 'green wave needs at least 2 junctions' };
    const icon = WAVE_VEHICLE_ICONS[vehicle] || '🚑';
    const wave = {
      id: this.waveId++,
      vehicle, icon, segment, startedAt: Date.now(),
      hops: route.map((cid, i) => ({
        center: cid,
        lane: ((lanes?.[i] ?? 3) % 4 + 4) % 4,
        eta: segment * (i + 1),
        status: 'pending',
      })),
    };
    this.greenWaves = [...this.greenWaves, wave];
    this.setState({ greenWaves: this.greenWaves });
    this.addEvent(`🌊 GREEN WAVE started — ${icon} ${vehicle} via ${route.length} junctions`, 'emergency');
    return wave;
  }
}

// module-level singleton — created once per page load (tab), survives
// component mount/unmount across client-side route changes.
let engine = null;
export function getLiveIsolatedEngine() {
  if (!engine) engine = new LiveIsolatedEngine();
  return engine;
}
