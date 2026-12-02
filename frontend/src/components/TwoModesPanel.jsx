import { useMemo, useState } from 'react';
import { motion } from 'framer-motion';

/**
 * TwoModesPanel
 * Second pass at the "Two Modes, One Platform" section. The first redesign
 * still boxed each mode into a bordered card — visually safe, but exactly
 * the "card grid" look the rest of this page already deliberately avoids
 * for this section (see the original comment: "intentionally not a card
 * grid"). This version drops all card chrome: no backgrounds, no borders,
 * no shadows. The two modes live directly on the page as a single piece
 * of oversized typography, split by one hairline, with copy sitting
 * underneath in the open.
 *
 * SIGNATURE ELEMENT — the signal-bar readout.
 * In place of a card border or a floating "VS" badge, the divider between
 * LIVE and SIMULATION is a row of animated bars — reading as a live
 * signal/equalizer display, on-brand for a product about reading traffic
 * signals in real time. Idle, both halves breathe gently at low amplitude.
 * Hovering (or focusing) either side "boosts the signal" on that half —
 * taller, brighter bars — while the other half quiets down, so attention
 * follows the same story: LIVE pulls focus in real time, SIMULATION
 * responds to input, and the readout is one continuous strip rather than
 * two separate decorations.
 *
 * Every color here is one of the app's existing theme vars (--t-00f5ff,
 * --t-c040ff, --line, --t-9ca3af) — nothing is hardcoded white/black, so
 * both themes stay correct without a separate light-mode patch.
 */

const MODES = {
  live: {
    key: 'live',
    label: 'LIVE',
    sub: 'MODE',
    color: 'var(--t-00f5ff, #00f5ff)',
    desc: 'Actual camera feeds, actual signal controllers, actual traffic. Every decision here changes real-world lights in under 50ms.',
    points: ['Live camera & sensor feeds', 'Direct signal hardware control', 'Real emergency vehicle override'],
  },
  sim: {
    key: 'sim',
    label: 'SIMULATION',
    sub: 'MODE',
    color: 'var(--t-c040ff, #c040ff)',
    desc: 'A fully modeled intersection with generated traffic. Test signal logic, emergency routing and load spikes with zero real-world risk.',
    points: ['Synthetic traffic generation', 'Safe scenario & stress testing', 'Instant replay and tuning'],
  },
};

const BARS_PER_SIDE = 22;

// Fixed pseudo-random base heights so the bars read as an organic signal
// trace rather than a perfectly uniform pattern, but stay stable across
// re-renders (no Math.random() inside render).
function makeBaseHeights(n) {
  return Array.from({ length: n }, (_, i) => {
    const wobble = Math.sin(i * 0.9) * 0.5 + Math.sin(i * 2.3) * 0.3;
    return 8 + Math.abs(wobble) * 16; // 8–~22px idle range
  });
}
const LIVE_HEIGHTS = makeBaseHeights(BARS_PER_SIDE);
const SIM_HEIGHTS = makeBaseHeights(BARS_PER_SIDE).slice().reverse();

function SignalBars({ side, heights, color, active }) {
  const boosted = active === side;
  const quieted = active && active !== side;
  return (
    <div className={`flex items-end gap-[3px] ${side === 'sim' ? 'flex-row-reverse' : ''}`}>
      {heights.map((h, i) => {
        const mult = boosted ? 1.9 : quieted ? 0.45 : 1;
        const top = Math.max(3, h * mult);
        return (
          <motion.div
            key={i}
            className="w-[3px] rounded-full"
            style={{ background: color }}
            animate={{
              height: [top * 0.65, top, top * 0.65],
              opacity: quieted ? 0.25 : boosted ? 1 : 0.6,
            }}
            transition={{
              height: { duration: 1 + (i % 5) * 0.12, repeat: Infinity, ease: 'easeInOut', delay: i * 0.04 },
              opacity: { duration: 0.4 },
            }}
          />
        );
      })}
    </div>
  );
}

function ModeBlock({ mode, align, active, onEnter, onLeave }) {
  const isRight = align === 'right';
  const dimmed = active && active !== mode.key;
  return (
    <motion.div
      onMouseEnter={onEnter}
      onFocus={onEnter}
      onMouseLeave={onLeave}
      onBlur={onLeave}
      tabIndex={0}
      animate={{ opacity: dimmed ? 0.55 : 1 }}
      transition={{ duration: 0.3 }}
      className="relative outline-none"
      style={{ textAlign: isRight ? 'right' : 'left' }}
    >
      <h3 className="font-mono font-black leading-[0.9] mb-1" style={{ color: mode.color }}>
        <span className="block text-4xl md:text-6xl tracking-tight">{mode.label}</span>
        <span
          className="block text-xs md:text-sm font-bold tracking-[0.3em] mt-1.5"
          style={{ color: 'var(--t-9ca3af, #9ca3af)' }}
        >
          {mode.sub}
        </span>
      </h3>

      <p
        className="text-sm font-mono leading-relaxed mt-5 mb-5 max-w-sm"
        style={{ color: 'var(--t-9ca3af, #9ca3af)', marginLeft: isRight ? 'auto' : 0 }}
      >
        {mode.desc}
      </p>

      <div
        className={`flex flex-wrap gap-x-2 gap-y-1.5 text-xs font-mono ${isRight ? 'justify-end' : ''}`}
        style={{ color: 'var(--t-9ca3af, #9ca3af)' }}
      >
        {mode.points.map((t, i) => (
          <span key={t} className="inline-flex items-center gap-2">
            {i > 0 && <span style={{ color: mode.color, opacity: 0.5 }}>·</span>}
            {t}
          </span>
        ))}
      </div>
    </motion.div>
  );
}

export default function TwoModesPanel() {
  const [active, setActive] = useState(null); // 'live' | 'sim' | null
  const liveHeights = useMemo(() => LIVE_HEIGHTS, []);
  const simHeights = useMemo(() => SIM_HEIGHTS, []);

  return (
    <div className="relative z-10 px-8 py-16 max-w-5xl mx-auto w-full">
      <motion.h2
        initial={{ opacity: 0 }} whileInView={{ opacity: 1 }} viewport={{ once: true }}
        className="text-xs font-mono text-gray-400 uppercase tracking-widest text-center mb-14"
      >— Two Modes, One Platform —</motion.h2>

      <div className="grid md:grid-cols-2 gap-10 md:gap-0 relative">
        {/* center hairline — full height of the grid, no card border anywhere else */}
        <div
          className="hidden md:block absolute top-0 bottom-0 left-1/2 w-px -translate-x-1/2"
          style={{ background: 'var(--line, rgba(255,255,255,0.07))' }}
        />

        <div className="md:pr-10">
          <ModeBlock
            mode={MODES.live}
            align="left"
            active={active}
            onEnter={() => setActive('live')}
            onLeave={() => setActive(null)}
          />
        </div>
        <div className="md:pl-10">
          <ModeBlock
            mode={MODES.sim}
            align="right"
            active={active}
            onEnter={() => setActive('sim')}
            onLeave={() => setActive(null)}
          />
        </div>
      </div>

      {/* signal-bar readout — one continuous strip spanning both halves,
          mirrored outward from the center so it reads as a single trace
          rather than two disconnected widgets */}
      <div className="flex items-end justify-center gap-1 mt-14 h-8">
        <SignalBars side="live" heights={liveHeights} color={MODES.live.color} active={active} />
        <div className="w-px self-stretch mx-2" style={{ background: 'var(--line-strong, rgba(255,255,255,0.1))' }} />
        <SignalBars side="sim" heights={simHeights} color={MODES.sim.color} active={active} />
      </div>
    </div>
  );
}
