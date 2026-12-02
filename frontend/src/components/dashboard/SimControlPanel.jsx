import { useState, useEffect, useRef } from 'react';
import { motion } from 'framer-motion';
import GlassCard from '../ui/GlassCard.jsx';
import { post } from '../../config.js';
import Icon from '../ui/Icon.jsx';

const LANE_BTNS = [
  { lane: 0, label: 'N', full: 'North' },
  { lane: 1, label: 'S', full: 'South' },
  { lane: 2, label: 'E', full: 'East' },
  { lane: 3, label: 'W', full: 'West' },
];

const EMERGENCY_TYPES = ['Ambulance', 'Fire Truck', 'Police'];
// Kept in sync with EMERGENCY_HOLD in backend/engine/state.py — how long a
// triggered emergency override holds before the backend auto-clears it, so
// the "Trigger Emrg" button's own highlight doesn't stay lit forever if the
// operator never presses "Clear Emrg".
const EMERGENCY_HOLD_MS = 15000;

/**
 * Feature 2 — Operator Control Panel (SIM MONITOR ONLY)
 * AI / MANUAL mode switch + force-lane-green buttons.
 *
 * This is a standalone component dedicated to the Sim Monitor page. It does
 * NOT share code with the Live Monitor's operator control panel
 * (LiveControlPanel.jsx) — the two are intentionally kept separate. In
 * particular, the green-time-allocation slider and the all-signals
 * yellow-blink toggle live only in LiveControlPanel and are not part of
 * this component.
 * Fully self-contained on the frontend: works instantly on its own local
 * state, and best-effort syncs with the backend when one happens to be
 * available — but never requires it and never shows a "needs backend" gate.
 */
export default function SimControlPanel({
  mode: initialMode = 'ai',
  signalPhaseIndex,
}) {
  const [mode, setMode] = useState(initialMode);
  const [forcedLane, setForcedLane] = useState(null);
  const [emergencyActive, setEmergencyActive] = useState(false);
  const emergencyTimerRef = useRef(null);
  const isManual = mode === 'manual';
  const activeLane = isManual && forcedLane !== null ? forcedLane : signalPhaseIndex;

  useEffect(() => () => clearTimeout(emergencyTimerRef.current), []);

  const setModeAndSync = (m) => {
    setMode(m);
    if (m !== 'manual') setForcedLane(null);
    post(`/api/mode?mode=${m}`).catch(() => { /* no backend, that's fine */ });
  };

  const forceLane = (lane) => {
    setForcedLane(lane);
    post(`/api/override/lane?lane=${lane}`).catch(() => { /* no backend, that's fine */ });
  };

  // Emergency vehicle model is already wired up in the 3D scene (CameraGrid)
  // — it spawns/despawns purely off the backend's `emergency` state, so all
  // this needs to do is hit the trigger/clear endpoints.
  const triggerEmergency = () => {
    const lane = forcedLane ?? signalPhaseIndex ?? 0;
    const etype = EMERGENCY_TYPES[Math.floor(Math.random() * EMERGENCY_TYPES.length)];
    setEmergencyActive(true);
    clearTimeout(emergencyTimerRef.current);
    emergencyTimerRef.current = setTimeout(() => setEmergencyActive(false), EMERGENCY_HOLD_MS);
    post(`/api/emergency/trigger?lane=${lane}&etype=${encodeURIComponent(etype)}`)
      .catch(() => { /* no backend, that's fine */ });
  };

  const clearEmergency = () => {
    setEmergencyActive(false);
    clearTimeout(emergencyTimerRef.current);
    post('/api/emergency/clear').catch(() => { /* no backend, that's fine */ });
  };

  return (
    <GlassCard delay={0.1} glowColor="rgba(255,204,0,0.18)">
      <div className="p-4">
        <div className="flex items-center gap-2 mb-3">
          <div className="w-1 h-4 rounded-full bg-yellow-400" />
          <h2 className="text-xs font-mono text-gray-400 uppercase tracking-widest">Operator Control</h2>
        </div>

        {/* AI / MANUAL switch */}
        <div className="flex rounded-lg overflow-hidden mb-3 border" style={{ borderColor: 'var(--line, rgba(255,255,255,0.07))' }}>
          {['ai', 'manual'].map((m) => (
            <button
              key={m}
              onClick={() => setModeAndSync(m)}
              className="flex-1 py-2 text-xs font-mono font-bold transition-all"
              style={{
                background: mode === m
                  ? (m === 'ai' ? 'color-mix(in srgb, var(--t-00f5ff, #00f5ff) 18%, transparent)' : 'color-mix(in srgb, var(--t-ffcc00, #ffcc00) 18%, transparent)')
                  : 'transparent',
                color: mode === m
                  ? (m === 'ai' ? 'var(--t-00f5ff, #00f5ff)' : 'var(--t-ffcc00, #ffcc00)')
                  : '#556',
                cursor: 'pointer',
              }}
            >
              {m === 'ai' ? 'AI MODE' : 'MANUAL'}
            </button>
          ))}
        </div>

        {/* Force lane green (manual mode) */}
        <div>
          <div className="text-xs font-mono text-gray-400 mb-1.5">
            Force lane green {!isManual && <span className="text-gray-700">(switch to manual)</span>}
          </div>
          <div className="grid grid-cols-4 gap-1.5">
            {LANE_BTNS.map(({ lane, label, full }) => {
              const active = activeLane === lane;
              return (
                <motion.button
                  key={lane}
                  whileTap={isManual ? { scale: 0.92 } : {}}
                  onClick={() => isManual && forceLane(lane)}
                  title={`Force ${full} green`}
                  className="py-2 rounded-lg text-xs font-mono font-bold transition-all"
                  style={{
                    background: active ? 'color-mix(in srgb, var(--t-00ff88, #00ff88) 16%, transparent)' : 'var(--chip-bg, rgba(255,255,255,0.03))',
                    border: `1px solid ${active ? 'color-mix(in srgb, var(--t-00ff88, #00ff88) 40%, transparent)' : 'var(--line, rgba(255,255,255,0.07))'}`,
                    color: active ? 'var(--t-00ff88, #00ff88)' : isManual ? 'var(--t-99a, #99a)' : 'var(--t-445, #445)',
                    cursor: isManual ? 'pointer' : 'not-allowed',
                    opacity: isManual ? 1 : 0.55,
                  }}
                >
                  {label}
                </motion.button>
              );
            })}
          </div>
        </div>

        {/* Emergency override */}
        <div className="mt-3">
          <div className="text-xs font-mono text-gray-400 mb-1.5">Emergency Override</div>
          <div className="grid grid-cols-2 gap-1.5">
            <motion.button
              whileTap={{ scale: 0.92 }}
              onClick={triggerEmergency}
              title="Spawn an emergency vehicle and force its lane green"
              className="py-2 rounded-lg text-xs font-mono font-bold transition-all"
              style={{
                background: emergencyActive ? 'rgba(255,51,68,0.18)' : 'var(--chip-bg, rgba(255,255,255,0.03))',
                border: `1px solid ${emergencyActive ? 'rgba(255,51,68,0.5)' : 'var(--line, rgba(255,255,255,0.07))'}`,
                color: emergencyActive ? 'var(--t-ff3344, #ff3344)' : 'var(--t-99a, #99a)',
                cursor: 'pointer',
              }}
            >
              <Icon emoji="🚨" /> Trigger Emrg
            </motion.button>
            <motion.button
              whileTap={{ scale: 0.92 }}
              onClick={clearEmergency}
              title="Clear the active emergency override immediately"
              className="py-2 rounded-lg text-xs font-mono font-bold transition-all"
              style={{
                background: 'var(--chip-bg, rgba(255,255,255,0.03))',
                border: '1px solid var(--line, rgba(255,255,255,0.07))',
                color: 'var(--t-99a, #99a)',
                cursor: 'pointer',
              }}
            >
              <Icon emoji="✅" /> Clear Emrg
            </motion.button>
          </div>
        </div>

      </div>
    </GlassCard>
  );
}
