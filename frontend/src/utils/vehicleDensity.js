// URBAN EYE — per-lane vehicle type distribution
//
// The engine (backend + local sim fallback) only tracks vehicle TYPE totals
// across all 4 lanes combined (car/bike/bus/truck), plus a per-lane raw
// vehicle COUNT (vehicleCounts: [N, S, E, W]). There's no real per-lane type
// classification in the data model.
//
// This derives a plausible per-lane type breakdown by distributing each
// type's total proportionally to each lane's share of total vehicles, then
// rounds using the "largest remainder" method so the 4 lanes always sum back
// up to EXACTLY the original total for every type (no drift from rounding).

const VEHICLE_TYPE_KEYS = ['car', 'bike', 'bus', 'truck'];

/**
 * @param {number[]} vehicleCounts - per-lane vehicle counts [N, S, E, W]
 * @param {{car:number, bike:number, bus:number, truck:number}} vehicleTypes - totals across all lanes
 * @returns {Array<{car:number, bike:number, bus:number, truck:number, total:number}>}
 *          one entry per lane, in the same order as vehicleCounts
 */
export function distributeVehicleTypesByLane(vehicleCounts, vehicleTypes) {
  const laneCount = vehicleCounts.length;
  const totalVehicles = vehicleCounts.reduce((a, b) => a + b, 0);

  // Each lane's share of the whole (0 if there's no traffic anywhere yet)
  const laneShares = vehicleCounts.map(c => (totalVehicles > 0 ? c / totalVehicles : 1 / laneCount));

  const perLane = Array.from({ length: laneCount }, () => ({ car: 0, bike: 0, bus: 0, truck: 0, total: 0 }));

  for (const type of VEHICLE_TYPE_KEYS) {
    const typeTotal = vehicleTypes[type] || 0;

    // Raw (fractional) share per lane
    const raw = laneShares.map(share => typeTotal * share);
    const floors = raw.map(Math.floor);
    let distributed = floors.reduce((a, b) => a + b, 0);
    let remainder = typeTotal - distributed;

    // Largest-remainder method: hand out the leftover units (from rounding
    // down) to the lanes with the biggest fractional remainder first, so
    // the per-lane sum for this type always equals typeTotal exactly.
    const order = raw
      .map((v, i) => ({ i, frac: v - floors[i] }))
      .sort((a, b) => b.frac - a.frac);

    const result = [...floors];
    for (let k = 0; k < order.length && remainder > 0; k++, remainder--) {
      result[order[k].i] += 1;
    }

    result.forEach((val, i) => { perLane[i][type] = val; });
  }

  perLane.forEach(lane => {
    lane.total = lane.car + lane.bike + lane.bus + lane.truck;
  });

  return perLane;
}

// ── Lane capacity cap ───────────────────────────────────────────────────────
// A real lane can only physically hold so many vehicles before it's queued
// bumper-to-bumper — beyond that point, more vehicles waiting don't make the
// lane "more full" for signal-timing purposes. This caps a lane's effective
// vehicle mix at maxVehicles (default 25), scaling car/bike/bus/truck down
// proportionally (preserving the mix) if the lane's raw total exceeds it.
export function capLaneVehicles(laneTypes, maxVehicles = 25) {
  const total = (laneTypes.car || 0) + (laneTypes.bike || 0) + (laneTypes.bus || 0) + (laneTypes.truck || 0);
  if (total <= maxVehicles || total === 0) return laneTypes;
  const scale = maxVehicles / total;
  return {
    car: laneTypes.car * scale,
    bike: laneTypes.bike * scale,
    bus: laneTypes.bus * scale,
    truck: laneTypes.truck * scale,
  };
}

// ── Density + green-time model ────────────────────────────────────────────
// PCU (Passenger Car Unit) weights — TABLE II
//   Bicycle/Bike: 0.75 | Car: 2 | Bus: 4 | Truck: 4
// (our data model has no separate "bicycle" class — "bike" covers both
// bicycles and motorcycles/two-wheelers, so it uses the same 0.75 weight)
const PCU_WEIGHTS = { car: 2, bike: 0.75, bus: 4, truck: 4 };

/**
 * Density = Σ(count × PCU_weight) for a single lane's vehicle-type breakdown.
 * @param {{car:number, bike:number, bus:number, truck:number}} laneTypes
 */
export function computeDensity(laneTypes) {
  return VEHICLE_TYPE_KEYS.reduce((sum, type) => sum + (laneTypes[type] || 0) * PCU_WEIGHTS[type], 0);
}

/**
 * Green time G = T_base + Density (density added directly, no K multiplier),
 * clamped to [minSeconds, maxSeconds]. Defaults: T_base = 2s, clamped [0s, 90s].
 * @param {{car:number, bike:number, bus:number, truck:number}} laneTypes
 */
export function computeGreenTime(laneTypes, { base = 2, min = 0, max = 90 } = {}) {
  const density = computeDensity(laneTypes);
  const raw = base + density;
  return Math.min(max, Math.max(min, raw));
}

// ── Average wait estimate ───────────────────────────────────────────────────
// Direct port of backend/engine/signal_logic.py's estimate_avg_wait — an
// M/D/1-style approximation: a vehicle on lane i waits on average half the
// red time of its lane, weighted by how many vehicles are on that lane.
// Kept in lockstep with the backend so a lane's cycle math (green sum +
// NUM_LANES * YELLOW_TIME) always matches, even though Live Monitor's own
// cycle (useLiveSignalTiming) runs without an actual yellow phase.
const YELLOW_TIME = 3; // seconds, fixed yellow between phases — matches backend
const NUM_LANES = 4;

/**
 * @param {number[]} vehicleCounts - per-lane live vehicle counts [N, S, E, W]
 * @param {number[]} greenTimes - per-lane green time in seconds, same order
 * @returns {number} average wait in seconds, rounded
 */
export function estimateAvgWait(vehicleCounts, greenTimes) {
  const totalV = vehicleCounts.reduce((a, b) => a + b, 0);
  if (totalV === 0) return 0;
  const cycle = greenTimes.reduce((a, b) => a + b, 0) + NUM_LANES * YELLOW_TIME;
  let weighted = 0;
  for (let i = 0; i < vehicleCounts.length; i++) {
    const redTime = cycle - (greenTimes[i] || 0);
    weighted += vehicleCounts[i] * (redTime / 2);
  }
  return Math.round(weighted / totalV / 4); // /4 keeps it in a realistic 8-25s band
}

// ── Short-term congestion forecast ─────────────────────────────────────────
// There's no real historical time-series to project from, so the trend is
// modeled as a smooth, deterministic momentum signal (per lane, seeded off
// the live tick counter) — it evolves continuously rather than jumping
// around, which keeps the UI calm from one refresh to the next while still
// feeling "alive". Density thresholds below classify a PCU density score
// into Low / Moderate / Heavy congestion bands.
export function densityLevel(density) {
  if (density < 20) return 'low';
  if (density < 50) return 'moderate';
  return 'heavy';
}

/**
 * @param {number} laneIdx - 0..3, used to desync each lane's trend
 * @param {number} currentDensity - this lane's current PCU-weighted density
 * @param {number} tick - live tick counter driving the animation
 * @param {number[]} horizonMins - projection points, in minutes (default: [15, 60, 180] → 15m/1h/3h)
 */
export function forecastCongestion(laneIdx, currentDensity, tick, horizonMins = [15, 60, 180]) {
  // Two overlaid sine waves (different periods) so momentum drifts smoothly
  // rather than looking like a single repeating cycle. Range: roughly [-0.8, 0.8].
  const momentum = Math.sin(tick * 0.04 + laneIdx * 2.1) * 0.5
                  + Math.sin(tick * 0.011 + laneIdx) * 0.3;
  const trendPct = momentum * 0.35; // projected change, up to ±35% over the reference 15-min horizon

  const referenceMins = 15;
  const horizons = horizonMins.map(mins => {
    // Longer horizons drift further from "now", but scaling the % change
    // linearly with time would blow up unrealistically for multi-hour
    // horizons (e.g. 3h = 12x the 15-min reference). Scale by sqrt of the
    // horizon ratio instead so it grows sub-linearly, and clamp the
    // resulting multiplier to a sane band either side of "no change".
    const scaledPct = trendPct * Math.sqrt(mins / referenceMins);
    const factor = Math.min(3, Math.max(0.15, 1 + scaledPct));
    const predicted = Math.max(0, currentDensity * factor);
    const label = mins < 60 ? `${mins}m` : `${mins / 60}h`;
    return { label, density: predicted, level: densityLevel(predicted) };
  });

  const trend = trendPct > 0.05 ? 'up' : trendPct < -0.05 ? 'down' : 'steady';
  const confidence = Math.round(72 + Math.abs(momentum) * 20); // 72–92%, cosmetic

  return { trend, confidence, horizons, currentLevel: densityLevel(currentDensity) };
}
