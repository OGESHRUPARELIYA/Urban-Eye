import { useState, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import LiveVehicleTypePanel from '../../components/dashboard/LiveVehicleTypePanel.jsx';
import LiveControlPanel from '../../components/dashboard/LiveControlPanel.jsx';
import GlassCard from '../../components/ui/GlassCard.jsx';
import { useTrafficData } from '../../hooks/useTrafficData.js';
import { useSmoothScroll } from '../../hooks/useSmoothScroll.js';
import { useTheme } from '../../theme.js';
import { getSession, canControl, isHQ } from '../../utils/auth.js';
import { useVideoFeeds, stopLiveDetection } from '../../utils/videoFeedStore.js';
import { useDetectionSocket } from '../../utils/detectionApi.js';
import { CENTERS } from '../../config.js';
import { distributeVehicleTypesByLane, computeDensity, forecastCongestion, estimateAvgWait } from '../../utils/vehicleDensity.js';
import { useLiveEfficiency } from '../../hooks/useLiveEfficiency.js';
import { useLiveVehicleCounts } from '../../hooks/useLiveVehicleCounts.js';
import { useLiveEventLog } from '../../hooks/useLiveEventLog.js';
import { primeLiveAnalytics } from '../../hooks/useLiveAnalytics.js';
import { primeLiveSustainability } from '../../hooks/useLiveSustainability.js';
import { useLiveSignalTiming } from '../../hooks/useLiveSignalTiming.js';
import Icon, { EmojiText } from '../../components/ui/Icon.jsx';
import Footer from '../../components/Footer.jsx';

// Shared theme-aware accent colors for the AI Congestion Forecast card —
// a local copy (not imported from the Sim Monitor page) so this Live page's
// forecast card stays fully independent and can be tweaked without touching
// the Sim version.
function neonColors(theme) {
  const light = theme === 'feldera';
  return {
    heavyHex: light ? '#8a2013' : '#ff3344',
    moderateHex: light ? '#6b4900' : '#ffcc00',
    lowHex: light ? '#094f2a' : '#00ff88',
    trendUp: light ? '#8a281a' : '#ff6666',
    trendDown: light ? '#094f2a' : '#00ff88',
    trendSteady: light ? '#5f5c50' : '#8899aa',
  };
}

const FEED_LANE_META = [
  { key: 'north', label: 'North' },
  { key: 'south', label: 'South' },
  { key: 'east',  label: 'East'  },
  { key: 'west',  label: 'West'  },
];

// Fixed bulb-color palette for the uploaded-feed signal box — intentionally NOT
// theme-dependent (unlike the Signal Timing card's SignalLight), so the *lit*
// bulb color reads the same in both light and dark mode.
const BULB_COLORS = { red: '#ff3344', yellow: '#ffcc00', green: '#00ff88' };

// The *unlit* bulb still needs a theme-aware color: the near-black tint below
// reads as a soft, barely-there tint against the dark theme's dark card, but
// against the light theme's cream card that same near-black just reads as
// flat black. Light mode gets a pale tint of the same hue instead, so an
// unlit bulb looks like "the same lamp, off" in both themes rather than a
// black dot in one of them.
const BULB_OFF = {
  dark:    { red: '#1a0008', yellow: '#1a1100', green: '#001a08' },
  feldera: { red: 'rgba(205, 172, 176, 0.5)', yellow: 'rgba(206, 197, 162, 0.5)', green: 'rgba(173, 199, 181, 0.5)' },
};

// Same box-shadow shape in both states (two shadow layers, same blur radii),
// differing only by alpha. Framer Motion can only smoothly interpolate
// box-shadow between two values that share the same structure — mismatched
// shadow lists (e.g. two layers vs. one, or differing radii) make it snap
// instantly instead of fading, which showed up as a flashing ring right at
// the midpoint of the blink. Keeping the shape identical fixes that.
const YELLOW_GLOW_ON  = '0 0 6px rgba(255,204,0,1), 0 0 14px rgba(255,204,0,1)';
const YELLOW_GLOW_OFF = '0 0 6px rgba(255,204,0,0), 0 0 14px rgba(255,204,0,0)';

// Tall version of the signal-light "bulb housing" from the Signal Timing card,
// stretched (via the parent's flex items-stretch) to match the video's height.
// Mirrors that card's SignalStateTile: lit red/green follows the lane's real
// `signal.state`, and the last 5 seconds of a green phase reads as a steady
// (non-blinking) amber warning. Blinking amber is reserved for the operator's
// "Make all signals yellow" override, which still wins over everything else
// and pins every box on the page into the same blinking yellow (caution/
// flash) mode via the Operator Control panel.
function SignalBoxTall({ signal, greenSeconds, phaseRemaining, flashYellow }) {
  const [theme] = useTheme();
  const pal = BULB_COLORS;
  // Both themes use the dark-mode unlit tints: in light mode the housing
  // itself is now a blackish-grey box (below), so the dark-mode bulbs read
  // exactly as they do in dark mode.
  const off = BULB_OFF.dark;

  const isGreenState = signal?.state === 'green';
  const secondsLeft = isGreenState ? (phaseRemaining ?? greenSeconds) : null;
  const closingSoon = isGreenState && secondsLeft != null && secondsLeft <= 5;
  const isBlinkYellow  = !!flashYellow;
  const isSteadyYellow = closingSoon && !isBlinkYellow;
  const isYellow = isBlinkYellow || isSteadyYellow;
  const isGreen  = isGreenState && !isYellow;
  const isRed    = !isGreenState && !isYellow;

  return (
    <div
      className="w-[6.25rem] h-[16.5rem] shrink-0 rounded-xl flex flex-col items-center justify-center gap-4 py-5"
      style={theme === 'feldera'
        ? { background: '#25272e', border: '1px solid #1a1b20' }
        : { background: 'transparent', border: '1px solid var(--line-strong, rgba(255,255,255,0.12))' }}
    >
      {/* key={theme} on each bulb: forces a remount (not an animated tween) the
          instant the theme flips, so the off-tint snaps straight to its new
          value instead of cross-fading. Mode changes (red/yellow-blink)
          don't touch this key, so those keep animating normally. Glow is a
          fixed (non-pulsing) box-shadow, only applied while that bulb is lit. */}
      <motion.div
        key={`r-${theme}`}
        initial={false}
        className="w-[3.6rem] h-[3.6rem] rounded-full"
        animate={{ backgroundColor: isRed ? pal.red : off.red }}
        style={{ boxShadow: isRed ? `0 0 6px ${pal.red}, 0 0 14px ${pal.red}` : 'none' }}
        transition={{ duration: 0.3 }}
      />
      <motion.div
        key={`y-${theme}`}
        initial={false}
        className="w-[3.6rem] h-[3.6rem] rounded-full"
        animate={isBlinkYellow
          ? {
              backgroundColor: [pal.yellow, off.yellow, pal.yellow],
              boxShadow: [YELLOW_GLOW_ON, YELLOW_GLOW_OFF, YELLOW_GLOW_ON],
            }
          : isSteadyYellow
            ? { backgroundColor: pal.yellow, boxShadow: YELLOW_GLOW_ON }
            : { backgroundColor: off.yellow, boxShadow: YELLOW_GLOW_OFF }}
        transition={isBlinkYellow ? { duration: 0.8, repeat: Infinity, ease: 'easeInOut' } : { duration: 0.3 }}
      />
      <motion.div
        key={`g-${theme}`}
        initial={false}
        className="w-[3.6rem] h-[3.6rem] rounded-full"
        animate={{ backgroundColor: isGreen ? pal.green : off.green }}
        style={{ boxShadow: isGreen ? `0 0 6px ${pal.green}, 0 0 14px ${pal.green}` : 'none' }}
        transition={{ duration: 0.3 }}
      />
    </div>
  );
}

// Hoisted to module scope: defining this inline inside UploadedFeedCard's render
// (as it was before) created a brand-new component type on every re-render, so
// any state change elsewhere on the page (like toggling the yellow-blink button)
// made React tear down and remount every <video> — causing it to reload/flash.
// A stable, module-level component keeps the same identity across renders, so
// the video element itself never remounts and just keeps playing.
function VideoTile({ t, variant = 'grid' }) {
  const done = t.camSnapshot?.done;
  const sizingClass = variant === 'full'
    ? 'aspect-video w-full'
    : 'aspect-video shrink-0 h-[16.5rem]';
  return (
    <div
      className={`relative rounded-xl overflow-hidden ${sizingClass}`}
      style={{ border: '1px solid rgba(255,255,255,0.08)' }}
    >
      {t.isStream ? (
        // MJPEG multipart stream from the detection backend — a plain <img>
        // tag, not <video>, is how the browser plays multipart/x-mixed-replace.
        <img src={t.url} alt={t.label} className="absolute inset-0 w-full h-full object-cover" />
      ) : (
        <video src={t.url} autoPlay loop muted playsInline className="absolute inset-0 w-full h-full object-cover" />
      )}
      {/* Just the LIVE/ENDED badge in the corner — the feed label and the
          vehicle-count/green-time readout are shown elsewhere on the page
          already, so they're kept off the video itself to leave the
          detection boxes and plate/vehicle labels the camera draws in
          fully unobstructed. */}
      <div className="absolute top-0 inset-x-0 flex items-center justify-between p-3">
        {/* Lane direction, top-left — same size/OSD style as the LIVE text. */}
        <span className="text-xs font-mono cam-osd">{t.laneIndex != null ? t.label : ''}</span>
        <div className="flex items-center gap-2 shrink-0 cam-osd">
          <motion.span
            animate={done ? { opacity: 1 } : { opacity: [1, 0.2, 1] }}
            transition={done ? {} : { duration: 2, repeat: Infinity, ease: 'easeInOut' }}
            className="w-2.5 h-2.5 rounded-full"
            style={{ background: done ? '#8899aa' : '#ef4444' }}
          />
          <span className="text-xs font-mono">{done ? 'ENDED' : 'LIVE'}</span>
        </div>
      </div>
    </div>
  );
}

// ─── Uploaded Video Feed card ──────────────────────────────────────────────
function UploadedFeedCard({ signals, signalPhaseIndex, greenTimes, phaseRemaining, flashYellow }) {
  const feeds = useVideoFeeds();
  const session = feeds.session;
  // Live counts/signal data for every camera in the active session, pushed
  // over its websocket ~2x/sec (see backend/Source Code/backend/routes.py).
  const wsSnapshot = useDetectionSocket(session?.id);
  const snapshotByIndex = (wsSnapshot?.cameras || []).reduce((acc, c) => {
    acc[c.index] = c; return acc;
  }, {});

  if (!feeds.mode) return null; // nothing uploaded — don't show the card

  // Prefer the running detection session's live streams; fall back to the
  // raw uploaded video (shouldn't normally happen — Run Detection now
  // always creates a session before landing on this page — but keeps the
  // card usable if the session ever fails to start).
  const tiles = session
    ? (session.mode === 'single'
        ? [{ label: session.streamsByIndex[0]?.label || 'Uploaded Feed', url: session.single, laneIndex: null, isStream: true, camSnapshot: snapshotByIndex[0] }]
        : FEED_LANE_META
            .map((l, idx) => ({
              label: l.label,
              url: session.lanes[l.key],
              laneIndex: idx,
              isStream: true,
              camSnapshot: snapshotByIndex[idx],
            }))
            .filter((t) => t.url))
    : (feeds.mode === 'single'
        ? [{ label: 'Uploaded Feed', url: feeds.single, laneIndex: null }]
        : FEED_LANE_META
            .map((l, idx) => ({ label: l.label, url: feeds.lanes[l.key], laneIndex: idx }))
            .filter((t) => t.url));

  if (tiles.length === 0) return null;

  return (
    <GlassCard delay={0.05} glowColor="rgba(255,136,0,0.2)" legacyMotion>
      <div className="p-4">
        <div className="flex items-center gap-2 mb-4">
          <div className="w-1 h-4 rounded-full bg-orange-400" />
          <h2 className="text-xs font-mono text-gray-400 uppercase tracking-widest">Uploaded Video Feed</h2>
        </div>
        <div className="mx-auto">
          {tiles.length === 1 ? (
            // Single uploaded feed, no lane/signal to pair it with — just show the video full width.
            <div className="flex justify-center">
              <div className="relative w-full max-w-3xl">
                <VideoTile t={tiles[0]} variant="full" />
              </div>
            </div>
          ) : (
          // Signal boxes pushed to the outer left/right edges; videos grouped together
          // in the center. Tiles are chunked two-per-row: [box][video][video][box] —
          // across two rows that gives 2 boxes on the left, 2 on the right, and all
          // four videos forming a 2×2 block in the middle.
          <div className="flex flex-col gap-5">
            {Array.from({ length: Math.ceil(tiles.length / 2) }, (_, rowIdx) => {
              const rowTiles = tiles.slice(rowIdx * 2, rowIdx * 2 + 2);
              const [leftTile, rightTile] = rowTiles;
              const leftBox = leftTile?.laneIndex != null && signals?.[leftTile.laneIndex];
              const rightBox = rightTile?.laneIndex != null && signals?.[rightTile.laneIndex];

              return (
                <div key={rowIdx} className="flex items-stretch justify-center gap-3">
                  {leftBox && (
                    <SignalBoxTall
                      signal={leftBox}
                      greenSeconds={greenTimes?.[leftTile.laneIndex]}
                      phaseRemaining={leftTile.laneIndex === signalPhaseIndex ? phaseRemaining : null}
                      flashYellow={flashYellow}
                    />
                  )}
                  {leftTile && <VideoTile t={leftTile} />}
                  {rightTile && <VideoTile t={rightTile} />}
                  {rightBox && (
                    <SignalBoxTall
                      signal={rightBox}
                      greenSeconds={greenTimes?.[rightTile.laneIndex]}
                      phaseRemaining={rightTile.laneIndex === signalPhaseIndex ? phaseRemaining : null}
                      flashYellow={flashYellow}
                    />
                  )}
                </div>
              );
            })}
          </div>
          )}
        </div>
      </div>
    </GlassCard>
  );
}

// ─── Stat Counter ────────────────────────────────────────────────────────────
function StatItem({ label, value, unit, color, animate = true }) {
  const [theme] = useTheme();
  // Light-mode-only "chip" background — matches the resting-state rectangle
  // behind the Operator Control panel's "Make all signals yellow" button
  // (var(--chip-bg) fill + var(--line) border). Dark mode keeps its original
  // fixed styling untouched.
  const boxStyle = theme === 'feldera'
    ? { border: '1px solid var(--line, rgba(30,34,48,0.12))', background: 'var(--chip-bg, rgba(30,34,48,0.045))' }
    : { border: '1px solid rgba(255,255,255,0.07)', background: 'rgba(255,255,255,0.02)' };
  // Only the number itself animates on change (below) — the surrounding
  // box stays static so the card isn't fading/remounting every tick.
  return (
    <div
      className="flex flex-col gap-0.5 rounded-xl px-3 py-2.5 min-h-[5.75rem]"
      style={boxStyle}
    >
      <span className="text-xs font-mono text-gray-500 uppercase tracking-widest">{label}</span>
      <div className="flex items-baseline gap-1">
        {animate ? (
          <motion.span
            key={value}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ duration: 0.4 }}
            className="text-2xl font-bold font-mono"
            style={{ color }}
          >
            {value}
          </motion.span>
        ) : (
          <span className="text-2xl font-bold font-mono" style={{ color }}>
            {value}
          </span>
        )}
        {unit && <span className="text-xs text-gray-500 font-mono">{unit}</span>}
      </div>
    </div>
  );
}

// ─── Vehicle Lane Tile (no charts — direct numeric readout) ───────────────────
const LANE_META = [
  { label: 'North', short: 'N', icon: '↓' },
  { label: 'South', short: 'S', icon: '↑' },
  { label: 'East',  short: 'E', icon: '←' },
  { label: 'West',  short: 'W', icon: '→' },
];

function congestionLevel(count, theme) {
  if (theme === 'feldera') {
    if (count >= 36) return { word: 'HEAVY', color: '#b3273f' };
    if (count >= 16) return { word: 'MODERATE', color: '#9a6c00' };
    return { word: 'LIGHT', color: '#0f7a44' };
  }
  if (count >= 36) return { word: 'HEAVY', color: 'var(--t-ff5566, #ff5566)' };
  if (count >= 16) return { word: 'MODERATE', color: 'var(--t-ffcc00, #ffcc00)' };
  return { word: 'LIGHT', color: 'var(--t-00ff88, #00ff88)' };
}

// Theme-aware colors for signal state, matching the dimmer palette used
// in light mode elsewhere on this page (see congestionLevel above).
// NOTE: feldera's `red` is intentionally kept identical to BULB_COLORS.red
// (the fixed neon red used by the signal light box, see above) — in white
// mode only — so the Signal Timing tiles read as the same "red" as the
// signal light box instead of the dimmer default light-mode red tone.
const SIGNAL_COLORS = {
  dark:    { red: '#ff3344', yellow: '#ffcc00', green: '#00ff88', emergency: '#ffcc00' },
  feldera: { red: BULB_COLORS.red, yellow: '#865d00', green: '#0c6e3b', emergency: '#865d00' },
};

// Lane labels for this card only — "Lane 1..4" instead of the compass
// names used elsewhere (Vehicle Count, etc.), which keep LANE_META as-is.
const SIGNAL_LANE_LABELS = ['Lane 1', 'Lane 2', 'Lane 3', 'Lane 4'];

// Signal Timing card, in the same "4 small rectangles" shell as the
// Vehicle Count card (VehicleCountTile). Each tile has a static neutral
// background; the countdown's draining fill lives in the pill under the
// value instead — full the instant the lane enters its current state
// (red/yellow/green) and draining left-to-right as that state's
// seconds-remaining countdown reaches 0.
function SignalStateTile({ signal, laneIdx, greenSeconds, phaseRemaining, blinkYellow }) {
  const meta = LANE_META[laneIdx];
  const label = SIGNAL_LANE_LABELS[laneIdx];
  const [theme] = useTheme();
  const pal = theme === 'feldera' ? SIGNAL_COLORS.feldera : SIGNAL_COLORS.dark;

  const isGreen  = signal.state === 'green';
  // Last 5 seconds of a green phase read as amber — an early warning that
  // the lane is about to switch, even though there's no separate timed
  // yellow phase in the underlying cycle (see hooks/useLiveSignalTiming.js
  // — the next lane still opens the instant this counts down to 0).
  const secondsLeft = isGreen ? (phaseRemaining ?? greenSeconds) : null;
  const closingSoon = isGreen && secondsLeft != null && secondsLeft <= 5;
  // While the operator's "Make all signals yellow" mode is on, this tile's
  // color is pinned to the same fixed neon yellow the signal light box
  // uses, regardless of the lane's real state.
  // Both the operator's "make all signals yellow" override and the
  // automatic last-5-seconds warning use the exact same fixed neon amber
  // — same color in both light and dark mode, not theme-swapped like
  // red/green — so a lane about to switch reads identically to the
  // operator's manual all-yellow flash.
  const stateColor = (blinkYellow || closingSoon) ? BULB_COLORS.yellow : isGreen ? pal.green : pal.red;

  // Same override: show "SLOW" instead of a numeric countdown while the
  // flash mode is active.
  //
  // Red/yellow lanes now show the SAME real AI green-time recommendation
  // (`greenSeconds`, live from the detection model — see
  // hooks/useLiveSignalTiming.js) that lane will actually start counting
  // down from the instant it turns green, instead of its raw vehicle
  // count mislabeled with an "s" suffix. That old behavior is why a lane
  // with 1 car sitting at red could show "1s" and then jump to "5s" the
  // moment it went green — 5s was always the real number, the red-state
  // badge just wasn't showing it.
  const badgeText = blinkYellow
    ? 'SLOW'
    : `${Math.max(0, Math.round(isGreen && secondsLeft != null ? secondsLeft : (greenSeconds ?? 0)))}s`;

  // The number this tile is currently counting down — the same number the
  // badge above displays. For the active (green) lane this drains toward
  // 0 as its real phase countdown ticks down; for every other lane it's
  // the same real green-time recommendation shown in the badge, so the
  // fill bar and the badge always agree.
  const currentValue = isGreen
    ? Math.max(0, secondsLeft ?? 0)
    : Math.max(0, Math.round(greenSeconds ?? 0));

  // The bar's own max isn't a fixed constant — it's whatever `currentValue`
  // was the moment this lane switched into its *current* state (green,
  // yellow, or red). That gets frozen as the 100%-full baseline, exactly
  // like the green progress bar elsewhere on this page freezes its
  // duration at the start of each green phase, so the fill drains
  // smoothly from full to empty over the course of one state instead of
  // being measured against some unrelated fixed number.
  const stateRef = useRef(signal.state);
  const [maxValue, setMaxValue] = useState(() => Math.max(currentValue, 1));

  useEffect(() => {
    if (stateRef.current !== signal.state) {
      // Lane just switched color — re-arm the baseline for the new state.
      stateRef.current = signal.state;
      setMaxValue(Math.max(currentValue, 1));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signal.state, currentValue]);

  // While the operator's "Make all signals yellow" mode is on, these tiles
  // should stay their normal neutral track background — no yellow fill —
  // and just show the "SLOW" text.
  // Red and yellow lanes are always shown fully filled — they're "waiting
  // for their turn", not counting down toward anything, so there's nothing
  // for a partial fill to represent. Only the active (green) lane drains
  // from full to empty as its real phase countdown ticks toward 0; the
  // instant a lane turns green it resets to full via `maxValue` above and
  // drains down from there.
  const fillPercent = blinkYellow
    ? 0
    : isGreen
      ? Math.min(100, Math.max(0, (currentValue / maxValue) * 100))
      : 100;

  // Neutral "track" background/border for the drained portion — same chip
  // style used by the Vehicle Count tiles, in both themes (no state-colored
  // border). The whole card sits on this now; only the pill below drains.
  const trackStyle = theme === 'feldera'
    ? { border: '1px solid var(--line, rgba(30,34,48,0.12))', background: 'var(--chip-bg, rgba(30,34,48,0.045))' }
    : { border: '1px solid rgba(255,255,255,0.07)', background: 'rgba(255,255,255,0.02)' };

  return (
    <div className="relative rounded-xl h-full overflow-hidden" style={trackStyle}>
      <div className="relative z-10 px-5 pt-4 pb-4 h-full flex flex-col">
        {/* Lane label — top-left, in normal flow */}
        <div className="flex items-center gap-1.5">
          <span className="text-base leading-none text-gray-400"><EmojiText text={meta.icon} /></span>
          <span className="text-xs font-mono uppercase tracking-widest text-gray-400">{label}</span>
        </div>
        {/* Value — the countdown, vertically centered in the space below the
            label, so the gap above it (to the label) and below it (to the
            card's bottom edge) stay equal no matter the tile's height.
            `-mt-2` nudges it down slightly off dead-center so the pill
            below it clears the tile's bottom edge comfortably. */}
        <div className="flex-1 flex flex-col justify-center -mt-2">
          <div className={`${blinkYellow ? 'text-3xl' : 'text-5xl'} font-bold font-mono leading-none text-gray-400`}>
            {badgeText}
          </div>
          {/* Pill IS the drain bar now — a static-neutral track (same
              trackStyle as the card itself, not tinted with stateColor) with
              a solid stateColor fill that drains left-to-right in lockstep
              with the countdown. Fill is rounded on the left only
              (rounded-l-full) so its right edge stays a flat vertical line
              as it shrinks — only fully rounded when it happens to fill the
              whole pill, at which point the container's own rounded-full +
              overflow-hidden takes over. */}
          <div
            className="relative w-full h-6 rounded-full mt-5 overflow-hidden"
            style={{ ...trackStyle, border: `1px solid color-mix(in srgb, ${stateColor} 40%, transparent)` }}
          >
            <div
              className="absolute inset-y-0 left-0 rounded-l-full"
              style={{ width: `${fillPercent}%`, background: stateColor, transition: 'width 1s linear' }}
            />
          </div>
        </div>
      </div>
    </div>
  );
}

function VehicleCountTile({ laneIdx, count }) {
  const meta = LANE_META[laneIdx];
  const [theme] = useTheme();
  const level = congestionLevel(count, theme);
  const accent = '#8060ff';
  // Light-mode-only "chip" background — matches the resting-state rectangle
  // behind the Operator Control panel's "Make all signals yellow" button.
  // Dark mode keeps its original fixed styling untouched.
  const boxStyle = theme === 'feldera'
    ? { border: '1px solid var(--line, rgba(30,34,48,0.12))', background: 'var(--chip-bg, rgba(30,34,48,0.045))' }
    : { border: '1px solid rgba(255,255,255,0.07)', background: 'rgba(255,255,255,0.02)' };
  return (
    <div
      className="relative rounded-xl px-3 pt-2.5 pb-3 min-h-[5.75rem] overflow-hidden"
      style={boxStyle}
    >
      <div className="flex items-center gap-1.5 mb-1.5">
        <span className="text-sm leading-none" style={{ color: accent }}><EmojiText text={meta.icon} /></span>
        <span className="text-xs font-mono text-gray-400 uppercase tracking-widest">{meta.label}</span>
      </div>
      <motion.div
        key={count}
        initial={{ opacity: 0.5 }}
        animate={{ opacity: 1 }}
        className="text-2xl font-bold font-mono leading-none mt-1"
        style={{ color: accent }}
      >
        {count}
      </motion.div>
      <span
        className="absolute bottom-2 right-2 text-[10px] font-mono tracking-widest px-1.5 py-0.5 rounded"
        style={{ color: level.color, background: `color-mix(in srgb, ${level.color} 9%, transparent)` }}
      >
        {level.word}
      </span>
    </div>
  );
}

// ─── Status Strip — center location + live time ────────────────────────────
function useLiveClock() {
  const [now, setNow] = useState(new Date());
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(id);
  }, []);
  return now;
}

function StatusStrip({ centerId }) {
  const now = useLiveClock();
  const center = CENTERS.find(c => c.id === centerId) || CENTERS[0];
  const timeStr = now.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: true });
  const dateStr = now.toLocaleDateString('en-IN', { day: '2-digit', month: 'short' });
  const session = getSession();

  return (
    <div
      className="mx-8 mt-3 rounded-xl px-5 py-4 flex items-center justify-between"
      style={{
        background: 'var(--card-bg, rgba(8, 8, 24, 0.75))',
        backdropFilter: 'blur(16px)',
        WebkitBackdropFilter: 'blur(16px)',
        border: '1px solid var(--card-border, rgba(255, 255, 255, 0.08))',
      }}
    >
      <div className="flex items-center gap-2.5">
        <span className="text-lg leading-none" style={{ color: 'var(--t-ff8800, #ff8800)' }}><Icon emoji="📍" /></span>
        <span className="text-sm font-mono uppercase tracking-widest text-white">{center.name}</span>
      </div>
      {session && (
        <div className="flex items-center gap-2.5">
          <span className="text-lg leading-none" style={{ color: 'var(--t-c040ff, #c040ff)' }}><Icon emoji="👤" /></span>
          <span className="text-sm font-mono text-white">{session.name}</span>
        </div>
      )}
      <div className="flex items-center gap-2.5">
        <span className="text-sm font-mono text-gray-500">{dateStr}</span>
        <span className="text-sm font-mono text-gray-700">|</span>
        <span className="text-base font-bold font-mono tracking-widest" style={{ color: 'var(--t-ff8800, #ff8800)' }}>{timeStr}</span>
      </div>
    </div>
  );
}

// ─── Header ──────────────────────────────────────────────────────────────────
function Header({ totalVehicles, tick, navigate, connection, centerId }) {
  const session = getSession();
  const navItems = [
    { label: 'Home', path: '/home' }, { label: 'Overview', path: '/live/overview' }, { label: 'Monitor', path: '/live/monitor' },
    { label: 'City Map', path: '/live/map' }, { label: 'Helmet AI', path: '/live/helmet' },
    { label: 'SDG', path: '/live/sdg' }, { label: 'Analytics', path: '/live/analytics' },
    ...(isHQ(session) ? [{ label: 'HQ Centers', path: '/live/centers' }] : []),
  ];
  return (
    <motion.header
      initial={false}
      className="flex items-center justify-between px-8 py-4"
    >
      <div className="flex items-center gap-3">
        {/* Logo mark */}
        <div className="relative w-9 h-9">
          <div
            className="absolute inset-0 rounded-[7px]"
            style={{
              background: 'linear-gradient(135deg,#0050ff,#8000ff)',
              boxShadow: '0 0 20px rgba(0,80,255,0.4)',
            }}
          />
          <div className="absolute inset-0 flex items-center justify-center" style={{ color: '#ffffff' }}>
            <svg width="18" height="18" viewBox="0 0 18 18" fill="none">
              <path
                d="M1 9C1 9 4.3 3.5 9 3.5C13.7 3.5 17 9 17 9C17 9 13.7 14.5 9 14.5C4.3 14.5 1 9 1 9Z"
                stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round"
              />
              <circle cx="9" cy="9" r="2.4" fill="currentColor" />
            </svg>
          </div>
        </div>
        <span className="text-lg font-bold text-white" style={{ fontFamily: "'Orbitron', monospace" }}>URBAN EYE</span>
      </div>

      <div className="flex items-center gap-2">
        {navItems.map(({ label, path }) => (
          <button key={path} onClick={() => { if (label === 'Home') stopLiveDetection(); navigate(path); }}
            className={`relative overflow-hidden text-xs font-mono px-3 py-1.5 rounded-lg transition-colors nav-btn${path === '/live/monitor' ? ' nav-btn-active' : ''}`}
            style={{ color: path === '/live/monitor' ? '#ffffff' : 'var(--t-9ca3af, #9ca3af)' }}>
            <span className="relative z-10">{label}</span>
          </button>
        ))}
        <button onClick={() => { stopLiveDetection(); localStorage.removeItem('urbaneye_session'); navigate('/'); }}
          className="text-xs font-mono px-3 py-1.5 rounded-lg transition-colors nav-btn-logout"
          style={{ color: '#ffffff', background: 'linear-gradient(135deg,#cc0022,#ff4444)' }}>Logout</button>
      </div>
    </motion.header>
  );
}

// ─── Monitor Page ─────────────────────────────────────────────────────────────
export default function Monitor() {
  const navigate = useNavigate();

  // Same eased wheel-scroll feel as the Landing page (see
  // hooks/useSmoothScroll.js). Ctrl/Cmd+wheel (zoom) is left untouched so
  // page zoom keeps working normally.
  useSmoothScroll();

  const {
    cars,
    totalVehicles,
    tick,
    connection,
    mode,
    corridor,
    dispatches,
    centerId,
  } = useTrafficData({ forceMode: 'live' });

  // ── Signal Timing — real per-camera AI green-time recommendation, cycled
  // into an actual 4-way intersection (see hooks/useLiveSignalTiming.js).
  // useTrafficData's forceMode:'live' never runs any sim, so its own
  // signals/signalPhaseIndex/greenTimes/phaseRemaining stay frozen on
  // hardcoded placeholders — this hook is what makes the Signal Timing
  // card reflect the actual detection model output instead.
  const {
    signals,
    signalPhaseIndex,
    phaseRemaining,
    greenTimes,
  } = useLiveSignalTiming();

  const session = getSession();
  const [allYellowBlink, setAllYellowBlink] = useState(false);
  const [theme] = useTheme();
  const neon = neonColors(theme);

  // ── Vehicle Type card, driven by the real model detection output ──────────
  // Live Monitor intentionally never runs the local/backend simulation (see
  // useTrafficData's forceMode: 'live'), so `vehicleTypes` from that hook is
  // always zero here. The actual per-class counts instead come from the
  // detection session's websocket (backend/Source Code — YOLO classes
  // Bicycle/Car/Bike/Bus/Truck, see config.py TARGET_CLASSES), the same feed
  // that already drives the video tiles in UploadedFeedCard. Summed across
  // every camera in the active session so the card reflects everything the
  // model is currently seeing, live-only — Sim Monitor's SimVehicleTypePanel
  // is untouched.
  const detectionFeeds = useVideoFeeds();
  const detectionSession = detectionFeeds.session;
  const detectionSnapshot = useDetectionSocket(detectionSession?.id);
  const detectionCameras = detectionSnapshot?.cameras || [];

  // ── Event Log — live ambulance / fire-engine detections ────────────────
  // Shared singleton (see hooks/useLiveEventLog.js) so this card and Live
  // Overview's Recent Events card always show the exact same entries.
  const liveEventLog = useLiveEventLog();

  // ── Prime the Analytics & SDG background engines ───────────────────────
  // Both hooks/useLiveAnalytics.js and hooks/useLiveSustainability.js are
  // module-level singletons meant to accumulate "since this session
  // started" totals for as long as a detection session runs — but each
  // engine only actually starts (WS connect + its intervals) the first
  // time its own page's hook mounts. Since Live Monitor is where a
  // session actually begins, priming both here means their totals start
  // counting immediately instead of only once someone visits Analytics or
  // the SDG page. `prime*` just calls the same idempotent start the real
  // hook does, without subscribing Monitor to their tick-by-tick updates.
  useEffect(() => {
    primeLiveAnalytics();
    primeLiveSustainability();
  }, []);

  const vehicleTypes = detectionCameras.reduce((acc, cam) => {
    const vc = cam.vehicleCounts || {};
    acc.car += vc.Car || 0;
    // "Bicycle" (pedal) and "Bike" (motorcycle) are separate model classes —
    // folded into one "Bikes" tile since that's the only two-wheeler slot
    // the card has.
    acc.bike += (vc.Bike || 0) + (vc.Bicycle || 0);
    acc.bus += vc.Bus || 0;
    acc.truck += vc.Truck || 0;
    return acc;
  }, { car: 0, bike: 0, bus: 0, truck: 0 });
  const totalCountToday = detectionCameras.reduce((sum, cam) => sum + (cam.vehicleTotal || 0), 0);

  // ── Vehicle Count card, driven by the real model detection output ─────────
  // Same detection websocket as vehicleTypes above. Each camera's index
  // (0-3) maps 1:1 onto FEED_LANE_META / LANE_META's North/South/East/West
  // order, so lane i's tile shows that camera's current live count in its
  // ROI (`signal.totalVehicles` — the same momentary occupancy number the
  // backend's own signal-timing logic uses, not the ever-growing cumulative
  // `vehicleTotal`). A lane with no camera in the active session (e.g. a
  // single-feed upload only populates index 0) just reads 0.
  //
  // The backend pushes a new snapshot over the websocket ~2x/sec (see
  // backend/Source Code/backend/routes.py), which is faster than this card
  // should visibly refresh — everywhere else on this page (the signal
  // countdowns, the throughput map, the live clock) advances on a steady
  // 1-second cadence, so the raw 2x/sec snapshot made this one card flicker
  // noticeably faster than its neighbors. `latestCamerasRef` always holds
  // the newest snapshot the instant it arrives; a separate 1s interval is
  // what actually copies that into state and triggers a re-render, so the
  // displayed numbers only ever change once per second, in step with the
  // rest of the page.
  const latestCamerasRef = useRef(detectionCameras);
  latestCamerasRef.current = detectionCameras;
  const laneVehicleCounts = useLiveVehicleCounts(detectionCameras, detectionSession?.id);

  // ── Throughput Map, driven by the real model's cumulative unique-vehicle
  // output ────────────────────────────────────────────────────────────────
  // `cam.vehicleTotal` is the model's ever-growing unique-vehicle counter
  // for that camera/lane (see backend/Source Code/backend/stream.py —
  // state.unique_total): it only increments the instant a *new* track ID
  // is first seen, so a plain second-over-second diff is 0 almost every
  // tick and only spikes for the one second a vehicle actually appears —
  // reads as permanently "0/m". Instead we keep a rolling ~15s window of
  // (timestamp, total) samples per lane and derive the rate from the
  // oldest sample still in that window, so short gaps between new vehicles
  // get smoothed into a real rate instead of flatlining. Recomputed every
  // 1s either way — Sim Monitor's throughput card is untouched.
  const throughputHistoryRef = useRef([[], [], [], []]); // per lane: [{t, total}]
  const THROUGHPUT_WINDOW_MS = 15000;
  const [throughputSlices, setThroughputSlices] = useState([[], [], [], []]);

  useEffect(() => {
    throughputHistoryRef.current = [[], [], [], []];
    setThroughputSlices([[], [], [], []]);

    const computeThroughput = () => {
      const now = Date.now();
      setThroughputSlices((prevSlices) =>
        [0, 1, 2, 3].map((laneIdx) => {
          const cam = latestCamerasRef.current.find((c) => c.index === laneIdx);
          const total = cam?.vehicleTotal ?? 0;
          const hist = throughputHistoryRef.current[laneIdx];
          hist.push({ t: now, total });
          while (hist.length > 1 && now - hist[0].t > THROUGHPUT_WINDOW_MS) hist.shift();
          const oldest = hist[0];
          const elapsedMin = (now - oldest.t) / 60000;
          const ratePerMin = elapsedMin > 0 ? Math.max(0, total - oldest.total) / elapsedMin : 0;
          return [...(prevSlices[laneIdx] || []), ratePerMin].slice(-8);
        })
      );
    };

    computeThroughput(); // paint immediately, don't wait a full second
    const id = setInterval(computeThroughput, 1000);
    return () => clearInterval(id);
  }, [detectionSession?.id]);

  // Live mode never advances useTrafficData's `tick` (forceMode:'live' runs
  // neither the local sim nor the backend socket, both of which are the only
  // places that hook increments it) — forecastCongestion's trend momentum
  // needs a steadily-advancing counter to animate at all, so it's driven off
  // this page's own 1s clock instead of relying on that frozen value.
  const [liveTick, setLiveTick] = useState(0);
  useEffect(() => {
    const id = setInterval(() => setLiveTick(t => t + 1), 1000);
    return () => clearInterval(id);
  }, []);

  // ── Live per-lane vehicle-type breakdown, from the real model output ──────
  // Distributes the model's live type totals (vehicleTypes) across lanes by
  // each lane's share of real live occupancy (laneVehicleCounts).
  const liveLaneTypes = distributeVehicleTypesByLane(laneVehicleCounts, vehicleTypes);

  // ── AI Congestion Forecast — per-lane outlook at 15 min, 1 hour, and ──
  // 3 hour horizons, projected from the current PCU-weighted density
  // trend. Purely client-side (no backend call); mirrors the Sim Monitor's
  // card (same horizons) but is computed independently here so the two
  // pages never share state.
  const laneForecasts = liveLaneTypes.map((laneTypes, i) => forecastCongestion(i, computeDensity(laneTypes), liveTick, [15, 60, 180]));

  // ── System Status card, driven by the real model detection output ─────────
  // Live Vehicles: sum of each lane's real live occupancy (laneVehicleCounts,
  // from cam.signal.totalVehicles above) — everything the model currently
  // sees across all cameras, live-only.
  const liveVehiclesTotal = laneVehicleCounts.reduce((a, b) => a + b, 0);

  // Avg Wait: M/D/1-style estimate from the same real per-lane vehicle
  // counts and real AI green-time recommendations (useLiveSignalTiming) —
  // same formula backend/engine/signal_logic.py's estimate_avg_wait uses,
  // ported to JS in utils/vehicleDensity.js so it stays in lockstep.
  const avgWait = estimateAvgWait(laneVehicleCounts, greenTimes);

  // Efficiency: simulated AI efficiency reading, shared (via useLiveEfficiency)
  // with every other live page's Efficiency stat so they always read the
  // same number — see hooks/useLiveEfficiency.js for the random-walk details.
  const efficiency = useLiveEfficiency();

  return (
    <div
      className="min-h-screen flex flex-col"
      style={{
        background: 'var(--page-bg, #080818)',
        fontFamily: "'Space Mono', monospace",
      }}
    >
      {/* Import fonts */}
      <style>{`
        
        ::-webkit-scrollbar { width: 4px; }
        ::-webkit-scrollbar-track { background: var(--page-bg, #080818); }
        ::-webkit-scrollbar-thumb { background: #2020ff; border-radius: 2px; }

        .scan-line {
          background: linear-gradient(transparent 50%, rgba(0,80,255,0.015) 50%);
          background-size: 100% 4px;
          pointer-events: none;
        }
      `}</style>

      {/* Scanline overlay */}
      <div className="scan-line fixed inset-0 z-0 pointer-events-none" />

      <div className="relative z-10 flex flex-col min-h-screen">
        <Header totalVehicles={totalVehicles} tick={tick} navigate={navigate} connection={connection} centerId={centerId} />

        {/* ── Status strip — center location + live time ── */}
        <StatusStrip centerId={centerId} />

        {/* ── INCOMING DISPATCH — live link with the City Map dispatch system ── */}
        <AnimatePresence>
          {(dispatches || []).length > 0 && (
            <motion.div
              initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} exit={{ opacity: 0, height: 0 }}
              className="px-8 pt-3"
            >
              {dispatches.map(d => {
                const phaseTxt = {
                  enroute:   ['EN ROUTE', 'var(--t-ffcc00, #ffcc00)'],
                  preempted: ['🛰 GPS PRE-EMPT — LANE OPENING', 'var(--t-ff8040, #ff8040)'],
                  detected:  ['📹 DETECTED IN LANE — CORRIDOR LOCKED', 'var(--t-ff4444, #ff4444)'],
                  passing:   ['PASSING JUNCTION', 'var(--t-ff4444, #ff4444)'],
                  cleared:   ['✅ CLEARED — AI RESUMED', 'var(--t-00ff88, #00ff88)'],
                }[d.phase] || ['EN ROUTE', 'var(--t-ffcc00, #ffcc00)'];
                return (
                  <motion.div key={d.id} initial={{ opacity: 0, y: -8 }} animate={{ opacity: 1, y: 0 }}
                    className="rounded-xl px-4 py-2.5 mb-2 flex items-center gap-3"
                    style={{ background: `color-mix(in srgb, ${phaseTxt[1]} 7%, transparent)`, border: `1px solid color-mix(in srgb, ${phaseTxt[1]} 27%, transparent)` }}>
                    <motion.span animate={d.phase !== 'enroute' ? { scale: [1, 1.25, 1] } : {}}
                      transition={{ duration: 0.6, repeat: Infinity }} className="text-lg"><EmojiText text={d.icon} /></motion.span>
                    <div className="flex-1 min-w-0">
                      <span className="text-xs font-bold font-mono" style={{ color: phaseTxt[1] }}>
                        INCOMING {d.label.toUpperCase()} — <EmojiText text={phaseTxt[0]} />
                      </span>
                      <span className="text-xs font-mono text-gray-600 ml-2">
                        from {d.hospital} · {['North','South','East','West'][d.lane]} lane
                      </span>
                    </div>
                    {d.eta > 0 && (
                      <motion.span key={d.eta} initial={{ opacity: 0.6 }} animate={{ opacity: 1 }}
                        className="text-base font-bold font-mono shrink-0" style={{ color: phaseTxt[1] }}>
                        ETA {d.eta}s
                      </motion.span>
                    )}
                    <button onClick={() => navigate('/live/map')} className="text-xs font-mono text-blue-400 hover:text-blue-300 shrink-0">
                      Track on Map →
                    </button>
                  </motion.div>
                );
              })}
            </motion.div>
          )}
        </AnimatePresence>

        {/* Uploaded video feed, if the user uploaded one from the Real Time Monitoring modal — full width, centered, above everything else */}
        <div className="px-8 pt-3">
          <UploadedFeedCard
            signals={signals}
            signalPhaseIndex={signalPhaseIndex}
            greenTimes={greenTimes}
            phaseRemaining={phaseRemaining}
            flashYellow={allYellowBlink}
          />
        </div>

        {/* Main content grid */}
        <div className="flex-1 grid grid-cols-12 gap-3 px-8 py-4 overflow-hidden">

          {/* ── Row 1, left: Operator Control ── */}
          <div className="col-span-12 lg:col-span-6 flex flex-col gap-3">

            {/* Feature 2: Operator Control (admin/operator only) */}
            {canControl(session) && (
              <LiveControlPanel
                mode={mode}
                signalPhaseIndex={signalPhaseIndex}
                signalBoxBlinking={allYellowBlink}
                onToggleSignalBoxBlink={() => setAllYellowBlink(v => !v)}
              />
            )}
          </div>

          {/* ── Row 1, right: Signal Timing ── */}
          <div className="col-span-12 lg:col-span-6 flex flex-col gap-3">

            {/* Signal Timing */}
            <GlassCard delay={0.15} glowColor="rgba(200,0,255,0.2)" legacyMotion className="flex-1" style={{ minHeight: '22.5rem' }}>
              <div className="p-4 flex flex-col h-full">
                <div className="flex items-center gap-2 mb-4">
                  <div className="w-1 h-4 rounded-full bg-fuchsia-400" />
                  <h2 className="text-xs font-mono text-gray-400 uppercase tracking-widest">Signal Timing</h2>
                </div>
                <div className="grid grid-cols-2 grid-rows-2 gap-3 flex-1">
                  {signals.map((signal, i) => (
                    <SignalStateTile
                      key={signal.id}
                      signal={signal}
                      laneIdx={i}
                      greenSeconds={greenTimes?.[i]}
                      phaseRemaining={i === signalPhaseIndex ? phaseRemaining : null}
                      blinkYellow={allYellowBlink}
                    />
                  ))}
                </div>
              </div>
            </GlassCard>
          </div>

          {/* ── Row 2: System Status / Vehicle Count / Vehicle Type — 3-column row ── */}
          <div className="col-span-12 grid grid-cols-1 md:grid-cols-3 gap-3 mt-3">

            {/* Quick Stats */}
            <GlassCard delay={0.1} glowColor="rgba(0,100,255,0.2)" legacyMotion>
              <div className="p-4">
                <div className="flex items-center gap-2 mb-4">
                  <div className="w-1 h-4 rounded-full bg-blue-400" />
                  <h2 className="text-xs font-mono text-gray-400 uppercase tracking-widest">System Status</h2>
                </div>
                <div className="grid grid-cols-2 gap-4">
                  <StatItem label="Live Vehicles" value={liveVehiclesTotal} color="var(--t-00ccff, #00ccff)" />
                  <StatItem label="Efficiency" value={efficiency} unit="%" color="var(--t-00ff88, #00ff88)" />
                  <StatItem label="Avg Wait" value={avgWait} unit="sec" color="var(--t-ff8040, #ff8040)" />
                  <StatItem label="Active Lane" value={LANE_META[signalPhaseIndex]?.label || '—'} color="var(--t-c040ff, #c040ff)" />
                </div>
              </div>
            </GlassCard>

            {/* Vehicle Counts per Lane */}
            <GlassCard delay={0.2} glowColor="rgba(80,0,255,0.2)" legacyMotion>
              <div className="p-4">
                <div className="flex items-center gap-2 mb-4">
                  <div className="w-1 h-4 rounded-full bg-purple-400" />
                  <h2 className="text-xs font-mono text-gray-400 uppercase tracking-widest">Vehicle Count</h2>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  {laneVehicleCounts.map((count, i) => (
                    <VehicleCountTile
                      key={i}
                      laneIdx={i}
                      count={count}
                    />
                  ))}
                </div>
              </div>
            </GlassCard>

            {/* Feature 1: Vehicle Type Breakdown (teammate's classification) */}
            <LiveVehicleTypePanel vehicleTypes={vehicleTypes} totalCountToday={totalCountToday} />
          </div>

          {/* ── Row 3, left: Throughput Map ── */}
          <div className="col-span-12 lg:col-span-6 flex flex-col gap-3 mt-3">

            {/* Throughput heatmap — mapped to 4 lanes */}
            <GlassCard delay={0.35} glowColor="rgba(255,100,0,0.15)" legacyMotion className="flex-1">
              <div className="p-4">
                <div className="flex items-center justify-between mb-3">
                  <div className="flex items-center gap-2">
                    <div className="w-1 h-4 rounded-full bg-orange-400" />
                    <h2 className="text-xs font-mono text-gray-400 uppercase tracking-widest">Throughput Map</h2>
                  </div>
                  <span className="text-xs font-mono text-gray-600">vehicles/min</span>
                </div>

                {/* One row per lane — 8 time-slice cells each */}
                <div className="flex flex-col gap-2">
                  {[
                    { label: 'N →S', dir: '↓', laneIdx: 0 },
                    { label: 'S →N', dir: '↑', laneIdx: 1 },
                    { label: 'W →E', dir: '→', laneIdx: 2 },
                    { label: 'E →W', dir: '←', laneIdx: 3 },
                  ].map(({ label, dir, laneIdx }) => {
                    const isActive = laneIdx === signalPhaseIndex;
                    // Real per-second vehicles/min readings for this lane,
                    // oldest first — see the throughput effect above.
                    const slices = throughputSlices[laneIdx] || [];
                    const currentRate = slices.length ? slices[slices.length - 1] : 0;
                    // Right-align the readings we have into the 8 fixed cells,
                    // so "now" always lands in the rightmost cell even during
                    // the first few seconds before 8 samples exist.
                    const paddedSlices = Array(Math.max(0, 8 - slices.length)).fill(null).concat(slices);
                    // Normalizes a rate into the same 0–1 "load" the cells'
                    // color thresholds were already tuned for. Not a hard
                    // cap — a rate above this just paints solid "High".
                    const REFERENCE_MAX_RATE = 40; // vehicles/min
                    return (
                      <div key={laneIdx} className="flex items-center gap-2">
                        {/* Lane label */}
                        <div className="w-12 shrink-0 text-right">
                          <span
                            className="text-base font-mono font-bold"
                            style={{ color: isActive ? 'var(--t-00f5ff, #00f5ff)' : 'var(--t-445566, #445566)' }}
                          >
                            {dir}
                          </span>
                          <div className="text-xs font-mono text-gray-600" style={{ fontSize: '11px' }}>
                            {label}
                          </div>
                        </div>

                        {/* 8 time-slice heat cells */}
                        <div className="flex gap-0.5 flex-1">
                          {Array.from({ length: 8 }, (_, sliceIdx) => {
                            // Oldest slice (left) is 8s ago, newest (right) is the
                            // most recent 1s reading — real vehicles/min from the
                            // model, not synthetic.
                            const rate = paddedSlices[sliceIdx] ?? 0;
                            const intensity = Math.min(1, rate / REFERENCE_MAX_RATE);
                            // Light theme: same thresholds, but darker/more
                            // saturated RGB (matching the AI Congestion
                            // Forecast card's feldera palette) so cells stay
                            // legible on the light card background instead
                            // of washing out like the dark theme's neon tints do.
                            const heatRgb = theme === 'feldera'
                              ? { high: '173,42,25', mid: '134,93,0', low: '12,110,59' }
                              : { high: '255,60,80', mid: '255,190,0', low: '0,255,136' };
                            const alphaBoost = theme === 'feldera' ? 0.15 : 0;
                            const bg = intensity > 0.65
                              ? `rgba(${heatRgb.high},${0.4 + alphaBoost + intensity * 0.6})`
                              : intensity > 0.35
                              ? `rgba(${heatRgb.mid},${0.4 + alphaBoost + intensity * 0.5})`
                              : `rgba(${heatRgb.low},${0.25 + alphaBoost + intensity * 0.6})`;
                            return (
                              <motion.div
                                key={`${laneIdx}-${sliceIdx}`}
                                initial={{ scaleY: 0.3, opacity: 0 }}
                                animate={{ scaleY: 1, opacity: 1 }}
                                transition={{ delay: sliceIdx * 0.03, duration: 0.3 }}
                                className="flex-1 rounded-sm"
                                style={{
                                  height: '14px',
                                  background: bg,
                                  boxShadow: isActive && sliceIdx === 7 && slices.length > 0
                                    ? `0 0 6px rgba(0,245,255,0.5)`
                                    : 'none',
                                }}
                                title={`${label} — ${Math.round(rate)} veh/min`}
                              />
                            );
                          })}
                        </div>

                        {/* Live throughput (vehicles/min, from the model's output) */}
                        <span
                          className="text-sm font-mono w-11 text-right shrink-0"
                          style={{ color: isActive ? 'var(--t-00f5ff, #00f5ff)' : 'var(--t-556677, #556677)', fontSize: '12px' }}
                        >
                          {Math.round(currentRate)}/m
                        </span>
                      </div>
                    );
                  })}
                </div>

                {/* Legend */}
                <div className="flex items-center justify-between mt-3 pt-2 border-t border-white/5">
                  <div className="flex items-center gap-1.5">
                    <div className="w-2 h-2 rounded-sm bg-green-400 opacity-80" />
                    <span className="text-sm font-mono text-gray-600">Low</span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <div className="w-2 h-2 rounded-sm bg-yellow-400 opacity-80" />
                    <span className="text-sm font-mono text-gray-600">Med</span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <div className="w-2 h-2 rounded-sm bg-red-400 opacity-80" />
                    <span className="text-sm font-mono text-gray-600">High</span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <span className="text-sm font-mono text-gray-600">← older</span>
                    <span className="text-sm font-mono text-cyan-600">now</span>
                  </div>
                </div>
              </div>
            </GlassCard>
          </div>

          {/* ── Row 3, right: AI Congestion Forecast ── */}
          <div className="col-span-12 lg:col-span-6 flex flex-col gap-3 mt-3">

            {/* AI Congestion Forecast — per-lane outlook at 15m/1h/3h,
                projected from the current PCU-weighted density trend. Local
                copy, independent from the Sim Monitor's version. */}
            <GlassCard delay={0.45} glowColor="rgba(140,80,255,0.18)" legacyMotion className="flex-1">
              <div className="p-4">
                <div className="flex items-center justify-between mb-3">
                  <div className="flex items-center gap-2">
                    <div className="w-1 h-4 rounded-full bg-violet-400" />
                    <h2 className="text-xs font-mono text-gray-400 uppercase tracking-widest">AI Congestion Forecast</h2>
                  </div>
                  <span className="text-xs font-mono text-violet-400">15m / 1h / 3h</span>
                </div>

                <div className="flex flex-col gap-2.5">
                  {[
                    { label: 'North', dir: '↓', laneIdx: 0 },
                    { label: 'South', dir: '↑', laneIdx: 1 },
                    { label: 'West',  dir: '→', laneIdx: 2 },
                    { label: 'East',  dir: '←', laneIdx: 3 },
                  ].map(({ label, dir, laneIdx }) => {
                    const fc = laneForecasts[laneIdx];
                    const levelColor = fc.currentLevel === 'heavy' ? neon.heavyHex : fc.currentLevel === 'moderate' ? neon.moderateHex : neon.lowHex;
                    const trendIcon = fc.trend === 'up' ? '▲' : fc.trend === 'down' ? '▼' : '►';
                    const trendColor = fc.trend === 'up' ? neon.trendUp : fc.trend === 'down' ? neon.trendDown : neon.trendSteady;
                    // Light mode: the dark-theme alpha suffixes (~10-20%)
                    // read as washed-out on the light card background —
                    // bump opacity so the (now also darker) chip colors
                    // stay legible. Dark theme unchanged.
                    const chipBgAlpha = theme === 'feldera' ? '40' : '1a';
                    const chipBorderAlpha = theme === 'feldera' ? '80' : '33';
                    const horizonBgAlpha = theme === 'feldera' ? '3d' : '1f';
                    const horizonBorderAlpha = theme === 'feldera' ? '99' : '55';

                    return (
                      <div key={laneIdx} className="flex items-center gap-2">
                        {/* Lane label */}
                        <div className="w-11 shrink-0 text-right">
                          <span className="text-base font-mono font-bold" style={{ color: levelColor }}>{dir}</span>
                          <div className="text-xs font-mono text-gray-600" style={{ fontSize: '11px' }}>{label}</div>
                        </div>

                        {/* Current level chip — fixed width so MODERATE
                            doesn't push the horizon chips around vs. LOW/HEAVY */}
                        <span
                          className="text-sm font-mono uppercase px-1 py-0.5 rounded shrink-0 text-center"
                          style={{ color: levelColor, background: `${levelColor}${chipBgAlpha}`, fontSize: '11px', border: `1px solid ${levelColor}${chipBorderAlpha}`, width: '68px' }}
                        >
                          {fc.currentLevel}
                        </span>

                        {/* +5m / +10m / +15m horizon chips */}
                        <div className="flex gap-1 flex-1">
                          {fc.horizons.map(h => {
                            const hc = h.level === 'heavy' ? neon.heavyHex : h.level === 'moderate' ? neon.moderateHex : neon.lowHex;
                            return (
                              <motion.div
                                key={h.label}
                                animate={{ borderColor: `${hc}${horizonBorderAlpha}`, backgroundColor: `${hc}${horizonBgAlpha}` }}
                                transition={{ duration: 0.4 }}
                                className="flex-1 rounded text-center py-1"
                                style={{ border: '1px solid' }}
                                title={`${label} ${h.label} — ${h.level}`}
                              >
                                <span className="text-sm font-mono" style={{ color: hc, fontSize: '11px' }}>{h.label}</span>
                              </motion.div>
                            );
                          })}
                        </div>

                        {/* Trend + confidence */}
                        <span
                          className="text-sm font-mono w-14 text-right shrink-0"
                          style={{ color: trendColor, fontSize: '12px' }}
                        >
                          {trendIcon} {fc.confidence}%
                        </span>
                      </div>
                    );
                  })}
                </div>

                <div className="mt-3 pt-2 border-t border-white/5">
                  <span className="text-sm font-mono text-gray-600" style={{ fontSize: '12px' }}>
                    15m / 1h / 3h projection from current density trend — not a guarantee.
                  </span>
                </div>
              </div>
            </GlassCard>
          </div>

          {/* ── Row 4, left: Node Health ── */}
          <div className="col-span-12 lg:col-span-6 flex flex-col gap-3 mt-3">

            {/* Node health mini grid */}
            <GlassCard delay={0.25} glowColor="rgba(0,200,100,0.15)" legacyMotion className="flex-1">
              <div className="p-4">
                <div className="flex items-center justify-between mb-3">
                  <div className="flex items-center gap-2">
                    <div className="w-1 h-4 rounded-full bg-green-400" />
                    <h2 className="text-xs font-mono text-gray-400 uppercase tracking-widest">Node Health</h2>
                  </div>
                  <span className="text-xs font-mono text-green-500">
                    {[
                      { id: 'CAM-N', online: true }, { id: 'CAM-S', online: true },
                      { id: 'CAM-E', online: true }, { id: 'CAM-W', online: true },
                      { id: 'SIG-1', online: true }, { id: 'SIG-2', online: true },
                      { id: 'SIG-3', online: true }, { id: 'SIG-4', online: true },
                      { id: 'EDGE-1', online: true }, { id: 'EDGE-2', online: true },
                      { id: 'COMM-1', online: true }, { id: 'COMM-2', online: false },
                    ].filter(n => n.online).length}/12 ONLINE
                  </span>
                </div>
                <div className="flex flex-col gap-1.5">
                  {[
                    { id: 'CAM-N',  label: 'Camera North',      icon: '📷', online: true,  ping: 12  },
                    { id: 'CAM-S',  label: 'Camera South',      icon: '📷', online: true,  ping: 14  },
                    { id: 'CAM-E',  label: 'Camera East',       icon: '📷', online: true,  ping: 11  },
                    { id: 'CAM-W',  label: 'Camera West',       icon: '📷', online: true,  ping: 18  },
                    { id: 'SIG-1',  label: 'Signal Ctrl N/S',   icon: '🚦', online: true,  ping: 4   },
                    { id: 'SIG-2',  label: 'Signal Ctrl E/W',   icon: '🚦', online: true,  ping: 5   },
                    { id: 'EDGE-1', label: 'Edge Processor',    icon: '🖥', online: true,  ping: 2   },
                    { id: 'COMM-1', label: 'Comm Module',       icon: '📶', online: true,  ping: 22  },
                    { id: 'COMM-2', label: 'Comm Module B',     icon: '📶', online: false, ping: null },
                    { id: 'GPS-1',  label: 'GPS Sync',          icon: '🛰', online: true,  ping: 38  },
                    { id: 'PWR-1',  label: 'Power Monitor',     icon: '⚡', online: true,  ping: 3   },
                    { id: 'SENS-1', label: 'Loop Detector',     icon: '🔁', online: true,  ping: 7   },
                  ].map((node, i) => (
                    <motion.div
                      key={node.id}
                      initial={{ opacity: 0, x: -10 }}
                      animate={{ opacity: 1, x: 0 }}
                      transition={{ delay: i * 0.04 }}
                      className="flex items-center gap-2 px-2 py-1 rounded-lg"
                      style={{
                        background: node.online
                          ? 'rgba(0,255,136,0.04)'
                          : 'rgba(255,50,50,0.04)',
                        border: `1px solid ${node.online ? 'rgba(0,255,136,0.08)' : 'rgba(255,50,50,0.1)'}`,
                      }}
                    >
                      {/* Status dot */}
                      <motion.div
                        animate={node.online
                          ? { opacity: [0.5, 1, 0.5], scale: [1, 1.2, 1] }
                          : { opacity: 0.3 }
                        }
                        transition={{ duration: 2, repeat: Infinity, delay: i * 0.3 }}
                        className="w-1.5 h-1.5 rounded-full shrink-0"
                        style={{ background: node.online ? 'var(--t-00ff88, #00ff88)' : 'var(--t-ff3344, #ff3344)' }}
                      />

                      {/* Node ID */}
                      <span
                        className="text-xs font-mono font-bold w-14 shrink-0"
                        style={{ color: node.online ? 'var(--t-00ccaa, #00ccaa)' : 'var(--t-ff5566, #ff5566)' }}
                      >
                        {node.id}
                      </span>

                      {/* Label */}
                      <span className="text-xs font-mono text-gray-600 flex-1 truncate">
                        {node.label}
                      </span>

                      {/* Ping or OFFLINE */}
                      <span
                        className="text-xs font-mono shrink-0"
                        style={{ color: node.online
                          ? node.ping > 30 ? 'var(--t-ffaa00, #ffaa00)' : 'var(--t-00ff88, #00ff88)'
                          : 'var(--t-ff3344, #ff3344)'
                        }}
                      >
                        {node.online ? `${node.ping}ms` : 'OFFLINE'}
                      </span>
                    </motion.div>
                  ))}
                </div>
              </div>
            </GlassCard>
          </div>

          {/* ── Row 4, right: Event Log ── */}
          <div className="col-span-12 lg:col-span-6 flex flex-col gap-3 mt-3">

            {/* System log */}
            <GlassCard delay={0.4} glowColor="rgba(0,255,80,0.1)" legacyMotion className="flex-1">
              <div className="p-4">
                <div className="flex items-center gap-2 mb-3">
                  <div className="w-1 h-4 rounded-full bg-green-400" />
                  <h2 className="text-xs font-mono text-gray-400 uppercase tracking-widest">Event Log</h2>
                </div>
                <div className="flex flex-col gap-1 max-h-36 overflow-y-auto">
                  {liveEventLog.length === 0 && (
                    <span className="text-xs font-mono text-gray-600 py-0.5">
                      No emergency vehicles detected yet.
                    </span>
                  )}
                  <AnimatePresence initial={false}>
                    {liveEventLog.map((ev) => (
                      <motion.div
                        key={ev.id}
                        initial={{ opacity: 0, x: 10, height: 0 }}
                        animate={{ opacity: 1, x: 0, height: 'auto' }}
                        exit={{ opacity: 0, height: 0 }}
                        transition={{ duration: 0.25 }}
                        className="flex items-start gap-2 text-xs font-mono py-0.5"
                      >
                        <span className="shrink-0 mt-0.5" style={{
                          color: ev.type === 'emergency' ? 'var(--t-ff4444, #ff4444)'
                               : ev.type === 'success'   ? 'var(--t-00ff88, #00ff88)'
                               : '#336655'
                        }}>
                          {ev.type === 'emergency' ? <Icon emoji="🚨" /> : ev.type === 'success' ? <Icon emoji="✅" /> : '›'}
                        </span>
                        <span className="text-gray-600 shrink-0">{ev.time}</span>
                        <span style={{
                          color: ev.type === 'emergency' ? 'var(--t-ff8888, #ff8888)'
                               : ev.type === 'success'   ? 'var(--t-88ffcc, #88ffcc)'
                               : '#556677'
                        }}><EmojiText text={ev.msg} /></span>
                      </motion.div>
                    ))}
                  </AnimatePresence>
                </div>
              </div>
            </GlassCard>
          </div>
        </div>

        <Footer />
      </div>
    </div>
  );
}