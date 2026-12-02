import { motion } from 'framer-motion';
import { useEffect, useRef, useState } from 'react';
import { useTheme } from '../../theme.js';
import { getDisplayLaneState } from '../../utils/signalDisplay.js';
import Icon from '../ui/Icon.jsx';

// Dark (Neon Dark) vs light (Feldera) palettes — light mode uses the same
// darkened tones as the CSS theme variables so this card actually responds
// to the theme instead of always rendering full-brightness neon.
const PALETTE = {
  dark: {
    red: '#ff3344', yellow: '#ffcc00', green: '#00ff88', emergency: '#ff6600',
    gradGreen: 'linear-gradient(90deg, #00ff88, #00ccff)',
    gradYellow: 'linear-gradient(90deg, #ffcc00, #ff8800)',
    gradRed: 'linear-gradient(90deg, #ff3344, #ff6600)',
    gradEmergency: 'linear-gradient(90deg, #ff6600, #ff2200)',
  },
  feldera: {
    red: '#ad2a19', yellow: '#865d00', green: '#0c6e3b', emergency: '#a1430e',
    gradGreen: 'linear-gradient(90deg, #0c6e3b, #0b6680)',
    gradYellow: 'linear-gradient(90deg, #865d00, #a1500e)',
    gradRed: 'linear-gradient(90deg, #ad2a19, #a1430e)',
    gradEmergency: 'linear-gradient(90deg, #a1430e, #ad2a19)',
  },
};

// Standalone component dedicated to the Sim Monitor page's Signal Timing
// card. Does NOT share code with Live Monitor's version (LiveSignalLight.jsx)
// — split apart so future edits to one never leak into the other.
export default function SimSignalLight({ signal, index, greenSeconds, phaseRemaining }) {
  const [theme] = useTheme();
  const pal = theme === 'feldera' ? PALETTE.feldera : PALETTE.dark;

  const isGreen     = signal.state === 'green';
  const isEmergency = signal.isEmergency;

  // Bar should be full width while red/yellow, then start at full the
  // instant green begins and drain down over the course of the green
  // phase — reaching empty exactly as the light switches away. It tracks
  // the *time* the lane has had green, not the vehicle queue.
  // The "Xs" readout should count down by exactly 1 every real second while
  // a lane is green, and land on 0 at the exact moment the light actually
  // switches. When the caller passes a real `phaseRemaining` (the same
  // value driving the switch), that's authoritative and used directly —
  // it's already a genuine wall-clock countdown, guaranteed in sync with
  // the pole. Otherwise fall back to a local 1-second timer seeded from the
  // live estimate, for callers that don't have a backend countdown to hand.
  const hasRealCountdown = phaseRemaining != null;
  const [displaySeconds, setDisplaySeconds] = useState(greenSeconds);
  // `greenSeconds` is recomputed by the caller every tick from live traffic
  // data, so it drifts *during* a green phase — it is NOT a stable total to
  // divide by. We freeze it the instant green starts and keep using that
  // frozen value as the 100% baseline for the rest of the phase, exactly
  // like `phaseRemaining` itself counts down from a fixed starting point.
  const [greenDuration, setGreenDuration] = useState(() => (isGreen ? greenSeconds : null));
  const wasGreen = useRef(isGreen);

  useEffect(() => {
    if (isGreen && !wasGreen.current) {
      // Just turned green — lock in the baseline duration for this phase.
      setDisplaySeconds(greenSeconds);
      setGreenDuration(greenSeconds || 1);
    }
    wasGreen.current = isGreen;
  }, [isGreen, greenSeconds]);

  // Real 1-second-per-tick countdown, only while this lane is green, and
  // only when we don't already have an authoritative value from the caller.
  useEffect(() => {
    if (!isGreen || hasRealCountdown) return undefined;
    const id = setInterval(() => {
      setDisplaySeconds(s => Math.max(0, s - 1));
    }, 1000);
    return () => clearInterval(id);
  }, [isGreen]);

  // Elapsed-time-based drain: 100% the instant green starts, 0% the
  // instant it ends. Uses the frozen per-phase duration as the denominator,
  // not the live (constantly-recomputed) greenSeconds value, so the bar
  // shrinks smoothly instead of jittering or barely moving.
  const secondsLeft = hasRealCountdown ? phaseRemaining : displaySeconds;
  const greenBarPercent = greenDuration
    ? Math.min(100, Math.max(0, (secondsLeft / greenDuration) * 100))
    : 100;

  // Preview the upcoming switch using the same countdown that drives the
  // bar — via the shared helper, so this card and the 3D signal-pole
  // lights (CameraGrid) always show the exact same thing for
  // the exact same lane at the exact same moment.
  const displayState  = getDisplayLaneState(signal.state, isGreen ? secondsLeft : null);
  const displayGreen  = displayState === 'green';
  const displayYellow = displayState === 'yellow';
  const displayRed    = displayState === 'red';

  const redColor    = displayRed    ? pal.red    : '#1a0008';
  // Emergency no longer lights the green bulb orange — it blinks the
  // yellow bulb instead (see the `isEmergency` blink animation below),
  // so the yellow bulb's steady-state color here is just its normal
  // on/off value; the blink itself overrides it via framer-motion.
  const yellowColor = displayYellow ? pal.yellow : '#1a1100';
  // BUGFIX: the emergency lane's underlying signal.state really is
  // 'green' (that's how the override actually runs the intersection), so
  // displayGreen alone used to leave the green bulb lit solid at the same
  // time as the blinking yellow — showing two different signals at once.
  // The intent above was for emergency to show ONLY the blinking yellow +
  // siren badge, so the green bulb is explicitly suppressed while an
  // emergency is active, regardless of the real underlying state.
  const greenColor  = (displayGreen && !isEmergency) ? pal.green : '#001a08';

  const borderColor = isEmergency ? 'rgba(255,204,0,0.4)'
    : displayGreen ? 'rgba(0,255,136,0.15)'
    : displayYellow ? 'rgba(255,204,0,0.2)'
    : 'rgba(255,50,70,0.15)';

  const bgColor = isEmergency ? 'rgba(255,204,0,0.08)'
    : displayGreen ? 'rgba(0,255,136,0.05)'
    : displayYellow ? 'rgba(255,204,0,0.05)'
    : 'rgba(255,50,70,0.05)';

  const stateColor = isEmergency ? pal.yellow
    : displayGreen ? pal.green
    : displayYellow ? pal.yellow
    : pal.red;

  const stateLabel = isEmergency ? 'EMRG'
    : displayGreen ? 'GREEN'
    : displayYellow ? 'YELLOW'
    : 'RED';

  return (
    <motion.div
      initial={{ opacity: 0, x: -20 }}
      animate={{ opacity: 1, x: 0 }}
      transition={{ delay: index * 0.1 + 0.3, duration: 0.5 }}
      className="flex items-center gap-3 py-2 px-3 rounded-lg"
      style={theme === 'feldera'
        // Light mode: a deeper tint of the (already darkened) state color so
        // the tile reads clearly on cream instead of a barely-there wash.
        ? { background: `color-mix(in srgb, ${stateColor} 16%, transparent)`, border: `1px solid color-mix(in srgb, ${stateColor} 40%, transparent)` }
        : { background: bgColor, border: `1px solid ${borderColor}` }}
    >
      {/* 3-bulb housing */}
      <div className="flex flex-col gap-1 p-1.5 rounded bg-black/40 border border-white/5 relative">
        {isEmergency && (
          <motion.div
            animate={{ opacity: [0.6, 1, 0.6] }}
            transition={{ duration: 0.5, repeat: Infinity }}
            className="absolute -top-1 -right-1 text-xs"
          ><Icon emoji="🚨" /></motion.div>
        )}
        <motion.div
          className={`w-3 h-3 rounded-full ${displayRed ? 'signal-pulse-red' : ''}`}
          animate={{ backgroundColor: redColor }}
          transition={{ duration: 0.3 }}
        />
        <motion.div
          className={`w-3 h-3 rounded-full ${(displayYellow || isEmergency) ? 'signal-pulse-yellow' : ''}`}
          animate={isEmergency
            ? { backgroundColor: [pal.yellow, '#1a1100', pal.yellow] }
            : { backgroundColor: yellowColor }}
          transition={isEmergency
            ? { duration: 0.8, repeat: Infinity, ease: 'easeInOut' }
            : { duration: 0.3 }}
        />
        <motion.div
          className={`w-3 h-3 rounded-full ${displayGreen && !isEmergency ? 'signal-pulse-green' : ''}`}
          animate={{ backgroundColor: greenColor }}
          transition={{ duration: 0.3 }}
        />
      </div>

      {/* Lane info */}
      <div className="flex-1 min-w-0">
        <div className="flex items-center justify-between">
          <span className="text-xs font-mono text-gray-400">{signal.name}</span>
          <motion.span
            key={stateLabel + String(isEmergency)}
            initial={{ scale: 0.8, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            className="text-xs font-bold font-mono"
            style={{ color: stateColor }}
          >
            {stateLabel}
          </motion.span>
        </div>
        <div className="flex items-center gap-1.5 mt-0.5">
          <div className="flex-1 h-1 rounded-full bg-white/5 overflow-hidden">
            <motion.div
              className="h-full rounded-full"
              animate={{ width: isGreen ? `${greenBarPercent}%` : '100%' }}
              transition={{ duration: 0.8, ease: 'easeOut' }}
              style={{
                background: isEmergency
                  ? pal.gradYellow
                  : displayGreen
                  ? pal.gradGreen
                  : displayYellow
                  ? pal.gradYellow
                  : pal.gradRed,
              }}
            />
          </div>
          <span className="text-xs font-mono" style={{ color: stateColor }}>
            {greenSeconds != null
              ? `${isGreen ? secondsLeft : greenSeconds}s`
              : `${signal.vehicleCount}v`}
          </span>
        </div>
      </div>
    </motion.div>
  );
}