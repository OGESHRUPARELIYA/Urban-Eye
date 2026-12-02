import { useState, useEffect } from 'react';
import { motion } from 'framer-motion';
import GlassCard from '../ui/GlassCard.jsx';
import { post } from '../../config.js';
import { setManualGreenOverride, forceLaneGreen } from '../../hooks/useLiveSignalTiming.js';
import Icon from '../ui/Icon.jsx';

const LANE_BTNS = [
  { lane: 0, label: 'N', full: 'North' },
  { lane: 1, label: 'S', full: 'South' },
  { lane: 2, label: 'E', full: 'East' },
  { lane: 3, label: 'W', full: 'West' },
];

/**
 * Feature 2 — Operator Control Panel (LIVE MONITOR ONLY)
 * AI / MANUAL mode switch + force-lane-green buttons + green time allocation
 * slider (30–90s) + all-signals yellow-blink toggle.
 *
 * This is a standalone component dedicated to the Live Monitor page. It does
 * NOT share code with the Sim Monitor's operator control panel
 * (SimControlPanel.jsx) — the two are intentionally kept separate so changes
 * to one (like this page's green-time slider / yellow-blink toggle) never
 * leak into the other.
 * Fully self-contained on the frontend: works instantly on its own local
 * state, and best-effort syncs with the backend when one happens to be
 * available — but never requires it and never shows a "needs backend" gate.
 */
export default function LiveControlPanel({
  mode: initialMode = 'ai',
  signalPhaseIndex,
  signalBoxBlinking = false,
  onToggleSignalBoxBlink,
}) {
  const [mode, setMode] = useState(initialMode);
  const [greenTime, setGreenTime] = useState(30);
  const isManual = mode === 'manual';
  // The engine's own signalPhaseIndex is now the single source of truth for
  // which lane is green — forceLane() below jumps it directly, so this
  // panel doesn't need to track its own "which lane did I force" copy that
  // could drift out of sync with the real cycle.
  const activeLane = signalPhaseIndex;
  const greenTimePercent = ((greenTime - 30) / (90 - 30)) * 100;

  // Pushes the current MANUAL/green-time state into the Signal Timing engine
  // (see hooks/useLiveSignalTiming.js) — every time either changes, all 4
  // lanes' green-time badges (Signal Timing card + the tall boxes next to
  // the videos) immediately reflect the operator's slider instead of each
  // camera's own AI recommendation, and the lane currently mid-green-phase
  // has its live countdown snapped to the new value too.
  useEffect(() => {
    setManualGreenOverride({ enabled: isManual, greenTime });
  }, [isManual, greenTime]);

  // If this panel goes away (operator loses control access, navigates off
  // the page) while MANUAL was still on, hand the engine back to AI mode
  // rather than leaving every viewer's signals pinned to a stale slider
  // value with no panel left to turn it off.
  useEffect(() => {
    return () => setManualGreenOverride({ enabled: false, greenTime: 30 });
  }, []);

  const setModeAndSync = (m) => {
    setMode(m);
    post(`/api/mode?mode=${m}`).catch(() => { /* no backend, that's fine */ });
  };

  // Jumps the engine's actual currently-green lane to `lane` (see
  // hooks/useLiveSignalTiming.js's forceLaneGreen) — the lane that was
  // green switches straight to red and the forced lane opens for real,
  // instead of just changing which button on this panel looks highlighted.
  const forceLane = (lane) => {
    forceLaneGreen(lane);
    post(`/api/override/lane?lane=${lane}`).catch(() => { /* no backend, that's fine */ });
  };

  const changeGreenTime = (seconds) => {
    setGreenTime(seconds);
    post(`/api/override/green-time?seconds=${seconds}`).catch(() => { /* no backend, that's fine */ });
  };

  return (
    <GlassCard delay={0.1} glowColor="rgba(255,204,0,0.18)" style={{ minHeight: '22.5rem' }}>
      <div className="p-4 flex flex-col h-full">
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
                  className="h-[3.75rem] flex items-center justify-center rounded-lg text-sm font-mono font-bold transition-all"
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

        {/* Green time allocation (manual mode) */}
        <div className="mt-3 pt-3 border-t" style={{ borderColor: 'var(--line, rgba(255,255,255,0.07))' }}>
          <div className="text-xs font-mono text-gray-400 mb-1.5">
            Green time allocated {!isManual && <span className="text-gray-700">(switch to manual)</span>}
          </div>
          <div className="relative pt-7">
            {/* Floating value box — tracks the thumb's horizontal position as the
                slider moves, instead of a fixed readout in the corner. Position is
                approximated from the value's percentage across the track, with a
                small compensation so it stays centered over the thumb (which itself
                is clamped within the track and can't go edge-to-edge). */}
            <div
              className="absolute -top-0.5 px-1.5 py-0.5 rounded text-xs font-mono font-bold pointer-events-none whitespace-nowrap"
              style={{
                left: `calc(${greenTimePercent}% - ${greenTimePercent * 0.14}px + 7px)`,
                transform: 'translateX(-50%)',
                background: 'rgba(0,255,136,0.15)',
                border: '1px solid rgba(0,255,136,0.4)',
                color: 'var(--t-00ff88, #00ff88)',
                opacity: isManual ? 1 : 0.55,
              }}
            >
              {greenTime}s
            </div>
            <input
              type="range"
              min={30}
              max={90}
              step={1}
              value={greenTime}
              disabled={!isManual}
              onChange={(e) => changeGreenTime(Number(e.target.value))}
              className="w-full accent-[#00ff88]"
              style={{
                cursor: isManual ? 'pointer' : 'not-allowed',
                opacity: isManual ? 1 : 0.55,
              }}
            />
          </div>
          <div className="flex items-center justify-between mt-1">
            <span className="text-xs font-mono text-gray-400">30s</span>
            <span className="text-xs font-mono text-gray-400">90s</span>
          </div>
        </div>

        {/* Force every uploaded-feed signal box into blinking yellow (caution/flash mode) */}
        <div className="mt-3 pt-3 border-t" style={{ borderColor: 'var(--line, rgba(255,255,255,0.07))' }}>
          <div className="text-xs font-mono text-gray-400 mb-1.5">
            Feed signal boxes {signalBoxBlinking && <span className="text-yellow-400">(flashing)</span>}
          </div>
          <motion.button
            whileTap={{ scale: 0.97 }}
            onClick={onToggleSignalBoxBlink}
            className="w-full py-2 rounded-lg text-xs font-mono font-bold transition-all flex items-center justify-center gap-2"
            style={{
              background: signalBoxBlinking ? 'rgba(255,204,0,0.15)' : 'var(--chip-bg, rgba(255,255,255,0.03))',
              border: `1px solid ${signalBoxBlinking ? 'rgba(255,204,0,0.4)' : 'var(--line, rgba(255,255,255,0.07))'}`,
              color: signalBoxBlinking ? 'var(--t-ffcc00, #ffcc00)' : 'var(--t-99a, #99a)',
              cursor: 'pointer',
            }}
          >
            <Icon emoji="🟡" /> {signalBoxBlinking ? 'Stop yellow signals' : 'Make all signals yellow'}
          </motion.button>
        </div>
      </div>
    </GlassCard>
  );
}
