import { useEffect, useState } from 'react';

/**
 * useLiveEfficiency — simulated AI efficiency reading, not tied to real
 * detection data (kept a random walk, same as before). Implemented as a
 * module-level singleton (state + listeners), rather than per-component
 * state, so every page showing an "Efficiency" stat — Live Monitor's
 * System Status card, Live Overview's quick stats — reads the exact same
 * number at all times, instead of each page rolling its own independent
 * value that drifts out of sync with the others.
 *
 * Wanders within [88, 96], re-rolling every 10s, with each step moving at
 * most ±2 from the previous value (so from 91 it can only land somewhere
 * in [89, 93] next tick, still clamped to the [88, 96] band). The walker
 * starts on first use and keeps running for the lifetime of the tab —
 * navigating between pages never resets or restarts it.
 */
const EFFICIENCY_MIN = 88;
const EFFICIENCY_MAX = 96;
const EFFICIENCY_MAX_STEP = 2;
const EFFICIENCY_INTERVAL_MS = 10000;

const randomInRange = (lo, hi) => Math.floor(Math.random() * (hi - lo + 1)) + lo;

// Starts at a fixed 94 (rather than a fully random pick in [88, 96]) so a
// freshly loaded session opens on a reassuringly high reading instead of
// possibly starting near the bottom of the band.
let efficiencyValue = 94;
const listeners = new Set();
let started = false;

function step() {
  const lo = Math.max(EFFICIENCY_MIN, efficiencyValue - EFFICIENCY_MAX_STEP);
  const hi = Math.min(EFFICIENCY_MAX, efficiencyValue + EFFICIENCY_MAX_STEP);
  efficiencyValue = randomInRange(lo, hi);
  listeners.forEach((listener) => listener(efficiencyValue));
}

function ensureStarted() {
  if (started) return;
  started = true;
  setInterval(step, EFFICIENCY_INTERVAL_MS);
}

export function useLiveEfficiency() {
  const [value, setValue] = useState(efficiencyValue);

  useEffect(() => {
    ensureStarted();
    listeners.add(setValue);
    // Pick up any value the walker already advanced to between this
    // component's first render and this effect running.
    setValue(efficiencyValue);
    return () => listeners.delete(setValue);
  }, []);

  return value;
}
