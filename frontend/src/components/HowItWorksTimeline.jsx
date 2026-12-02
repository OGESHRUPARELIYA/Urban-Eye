import { useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';

/**
 * HowItWorksTimeline — "expanding aperture" panel row.
 *
 * Six stages, six rectangles. One sits open at rest; hovering (desktop) or
 * tapping (mobile/touch) opens another and the rest fold back down to a
 * narrow strip — the interaction pattern from the reference mock, rebuilt
 * around Urban Eye's own visual language (no decorative circle motif).
 *
 * Fully theme-aware: every color is a CSS var already defined for both the
 * dark and Feldera-light themes, so it repaints on toggle for free.
 */

const STEPS = [
  {
    iconKind: 'camera',
    tag: 'Sense',
    title: 'Cameras & Loop Detectors',
    desc: 'Every lane — north, south, east, west — is watched continuously. Vehicle counts are captured every second, day and night.',
    color: 'var(--t-00f5ff, #00f5ff)',
  },
  {
    iconKind: 'cpu',
    tag: 'Process',
    title: 'Edge Processor',
    desc: 'Raw footage is crunched on-site, in milliseconds. Ambulances, fire trucks and police are flagged the instant they enter frame.',
    color: 'var(--t-00ff88, #00ff88)',
  },
  {
    iconKind: 'network',
    tag: 'Decide',
    title: 'AI Signal Logic',
    desc: 'A live model weighs queue length, wait time and emergency priority to compute the optimal green/yellow/red cycle — fresh, every cycle.',
    color: 'var(--t-ffcc00, #ffcc00)',
  },
  {
    iconKind: 'signal',
    tag: 'Transmit',
    title: 'Comm Module',
    desc: 'The decision is pushed to every signal controller on the corridor in under 50ms — fast enough to feel instantaneous.',
    color: 'var(--t-c040ff, #c040ff)',
  },
  {
    iconKind: 'trafficLight',
    tag: 'Act',
    title: 'Signals Act',
    desc: 'Lights change on command. When an emergency vehicle is inbound, its corridor clears automatically while cross traffic holds.',
    color: 'var(--t-ff8040, #ff8040)',
  },
  {
    iconKind: 'barChart',
    tag: 'Learn',
    title: 'Node Health & Analytics',
    desc: 'Every camera, controller and comm module is pinged continuously. Outcomes feed straight back into the model for the next cycle.',
    color: 'var(--t-4488ff, #4488ff)',
  },
];

const EASE = [0.65, 0, 0.35, 1]; // same bezier the theme-switch reveal uses

// Same glass treatment as the "Platform Features" cards further down the
// landing page — reused here so collapsed panels read as the same family
// of surface, not a one-off.
const PANEL_SURFACE = {
  background: 'var(--landing-glass-bg, rgba(255,255,255,0.04))',
  backdropFilter: 'blur(24px) saturate(160%)',
  WebkitBackdropFilter: 'blur(24px) saturate(160%)',
  border: '1px solid var(--landing-glass-border, rgba(255,255,255,0.12))',
  boxShadow: 'var(--landing-glass-shadow, inset 0 1px 0 rgba(255,255,255,0.1), inset 0 -1px 0 rgba(0,0,0,0.15), 0 8px 24px rgba(0,0,0,0.35))',
};

/** Transparent, single-stroke line icons — no fills, so the panel's own
 * glow/color always shows through. Kept as hand-drawn paths (not an icon
 * font/emoji) to match the console's technical, wireframe aesthetic. */
function LineIcon({ kind, size = 22, color = 'currentColor', strokeWidth = 1.5 }) {
  const common = {
    width: size,
    height: size,
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: color,
    strokeWidth,
    strokeLinecap: 'round',
    strokeLinejoin: 'round',
  };
  switch (kind) {
    case 'camera':
      return (
        <svg {...common}>
          <path d="M3 8.5A2 2 0 0 1 5 6.5h1.7L8 4.5h8l1.3 2H19a2 2 0 0 1 2 2V18a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z" />
          <circle cx="12" cy="13" r="3.4" />
        </svg>
      );
    case 'cpu':
      return (
        <svg {...common}>
          <rect x="6.5" y="6.5" width="11" height="11" rx="1.5" />
          <rect x="9.5" y="9.5" width="5" height="5" />
          <path d="M9 3v2.3M15 3v2.3M9 21v-2.3M15 21v-2.3M3 9h2.3M3 15h2.3M21 9h-2.3M21 15h-2.3" />
        </svg>
      );
    case 'network':
      return (
        <svg {...common}>
          <circle cx="12" cy="5" r="1.8" />
          <circle cx="5.5" cy="17.5" r="1.8" />
          <circle cx="18.5" cy="17.5" r="1.8" />
          <path d="M11.1 6.6 6.4 16M12.9 6.6l4.7 9.4M7.3 17.5h9.4" />
        </svg>
      );
    case 'signal':
      return (
        <svg {...common}>
          <path d="M12 21v-9" />
          <path d="M8.5 21h7" />
          <circle cx="12" cy="10.5" r="1" fill={color} stroke="none" />
          <path d="M9.2 8.7a4 4 0 0 1 5.6 0" />
          <path d="M6.8 6.3a7.4 7.4 0 0 1 10.4 0" />
        </svg>
      );
    case 'trafficLight':
      return (
        <svg {...common}>
          <rect x="8.5" y="2.5" width="7" height="17" rx="3.5" />
          <circle cx="12" cy="6.7" r="1.15" />
          <circle cx="12" cy="11" r="1.15" />
          <circle cx="12" cy="15.3" r="1.15" />
          <path d="M12 19.5V21.5" />
        </svg>
      );
    case 'barChart':
      return (
        <svg {...common}>
          <path d="M4 20h16" />
          <rect x="6" y="13.5" width="3" height="6.5" />
          <rect x="10.5" y="9" width="3" height="11" />
          <rect x="15" y="5" width="3" height="15" />
        </svg>
      );
    default:
      return null;
  }
}

function DesktopPanel({ s, i, active, onEnter, onFocus }) {
  return (
    <motion.div
      role="button"
      tabIndex={0}
      aria-expanded={active}
      onMouseEnter={onEnter}
      onFocus={onFocus}
      onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onEnter(); } }}
      animate={{ flexGrow: active ? 5 : 1 }}
      transition={{ duration: 0.6, ease: EASE }}
      className="relative overflow-hidden rounded-[1.5rem] cursor-pointer outline-none"
      style={{
        ...PANEL_SURFACE,
        flexBasis: 0,
        minWidth: 0,
        height: '100%',
        background: active
          ? `linear-gradient(155deg, var(--howitworks-active-from, var(--panel-bg, #0a0a20)) 0%, var(--howitworks-active-to, #000) 105%)`
          : PANEL_SURFACE.background,
        borderColor: active ? `color-mix(in srgb, ${s.color} 45%, transparent)` : 'var(--landing-glass-border, rgba(255,255,255,0.10))',
        boxShadow: PANEL_SURFACE.boxShadow,
      }}
    >
      {/* grid texture */}
      <div
        className="absolute inset-0 pointer-events-none"
        style={{
          backgroundImage: 'radial-gradient(rgba(255,255,255,0.06) 1px, transparent 1px)',
          backgroundSize: '18px 18px',
          opacity: 0.5,
        }}
      />

      {/* number — a single element that layout-animates between the small
          centered digit (collapsed) and the large top-left digit (active),
          so it visibly grows/shrinks and slides instead of popping */}
      <motion.div
        layout
        transition={{ duration: 0.6, ease: EASE }}
        className={active ? 'absolute top-6 left-6 font-mono font-black text-4xl z-10 text-left' : 'absolute top-5 inset-x-0 font-mono font-semibold text-[15px] z-10 text-center'}
        style={{ color: active ? s.color : 'var(--t-9ca3af, #9ca3af)' }}
      >
        <motion.span layout="position" className="inline-block">{String(i + 1).padStart(2, '0')}</motion.span>
      </motion.div>

      {/* collapsed state — icon sits above the aperture ring, between it and
          the number; the tag below sits where it always did, but as a
          stack of upright letters (not rotated sideways text). Both fade/
          slide in and out via AnimatePresence instead of popping in/out. */}
      <AnimatePresence>
        {!active && (
          <motion.div
            key="collapsed-extras"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.25, ease: EASE }}
          >
            <motion.div
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 10 }}
              transition={{ duration: 0.3, ease: EASE }}
              className="absolute inset-x-0 top-[128px] z-10 flex justify-center"
            >
              <LineIcon kind={s.iconKind} color={s.color} size={26} strokeWidth={1.4} />
            </motion.div>
            <div
              className="absolute inset-x-0 bottom-[68px] flex flex-col items-center gap-0 z-10 overflow-hidden"
              style={{ paddingTop: 2 }}
            >
              {s.tag.split('').map((ch, idx) => (
                <motion.span
                  key={idx}
                  initial={{ y: '110%', opacity: 0 }}
                  animate={{ y: '0%', opacity: 1 }}
                  exit={{ y: '110%', opacity: 0 }}
                  transition={{ duration: 0.4, ease: EASE, delay: idx * 0.035 }}
                  className="font-mono text-[15px] font-semibold uppercase leading-none block"
                  style={{ color: 'var(--t-9ca3af, #9ca3af)' }}
                >
                  {ch}
                </motion.span>
              ))}
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* expanded content */}
      <AnimatePresence>
        {active && (
          <motion.div
            key="content"
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 8 }}
            transition={{ duration: 0.35, delay: 0.15, ease: 'easeOut' }}
            className="absolute left-0 right-0 bottom-20 px-6 z-10"
          >
            <div className="font-mono text-xs font-bold tracking-[0.25em] uppercase mb-3" style={{ color: s.color }}>
              Stage {String(i + 1).padStart(2, '0')} · {s.tag}
            </div>
            <h3 className="text-3xl font-bold font-mono mb-4 leading-snug" style={{ color: 'var(--howitworks-title, #fff)' }}>
              {s.title}
            </h3>
            <p className="text-base font-mono leading-relaxed max-w-sm" style={{ color: 'var(--t-9ca3af, #9ca3af)' }}>
              {s.desc}
            </p>
          </motion.div>
        )}
      </AnimatePresence>
    </motion.div>
  );
}

function MobilePanel({ s, i, active, onToggle }) {
  return (
    <div
      className="relative overflow-hidden rounded-2xl"
      style={{
        ...PANEL_SURFACE,
        background: active
          ? 'linear-gradient(155deg, var(--howitworks-active-from, var(--panel-bg, #0a0a20)) 0%, var(--howitworks-active-to, #000) 105%)'
          : PANEL_SURFACE.background,
        borderColor: active ? `color-mix(in srgb, ${s.color} 33%, transparent)` : 'var(--landing-glass-border, rgba(255,255,255,0.10))',
      }}
    >
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={active}
        className="relative w-full flex items-center gap-4 p-5 text-left z-10"
      >
        <span
          className="shrink-0 w-11 h-11 rounded-xl flex items-center justify-center"
          style={{ background: `color-mix(in srgb, ${s.color} 10%, transparent)`, border: `1px solid color-mix(in srgb, ${s.color} 27%, transparent)` }}
        >
          <LineIcon kind={s.iconKind} color={s.color} size={20} />
        </span>
        <span className="flex-1 min-w-0">
          <span className="block font-mono text-[10px] font-bold tracking-[0.2em] uppercase mb-1" style={{ color: s.color }}>
            {String(i + 1).padStart(2, '0')} · {s.tag}
          </span>
          <span className="block font-mono text-sm font-bold" style={{ color: 'var(--howitworks-title, #fff)' }}>
            {s.title}
          </span>
        </span>
        <motion.span
          animate={{ rotate: active ? 45 : 0 }}
          transition={{ duration: 0.3 }}
          className="shrink-0 text-xl leading-none font-mono"
          style={{ color: s.color }}
        >
          +
        </motion.span>
      </button>

      <AnimatePresence initial={false}>
        {active && (
          <motion.div
            key="body"
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.35, ease: EASE }}
            className="relative z-10 overflow-hidden"
          >
            <p className="px-5 pb-5 -mt-1 font-mono text-xs leading-relaxed max-w-md" style={{ color: 'var(--t-9ca3af, #9ca3af)' }}>
              {s.desc}
            </p>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

export default function HowItWorksTimeline() {
  const [active, setActive] = useState(0);
  const [mobileOpen, setMobileOpen] = useState(0);

  return (
    <section className="relative z-10 px-8 py-20 md:py-28 max-w-5xl mx-auto w-full">
      <motion.h2
        initial={{ opacity: 0 }}
        whileInView={{ opacity: 1 }}
        viewport={{ once: true }}
        className="text-xs font-mono text-gray-400 uppercase tracking-widest text-center mb-4"
      >
        — How It Works —
      </motion.h2>
      <motion.p
        initial={{ opacity: 0, y: 8 }}
        whileInView={{ opacity: 1, y: 0 }}
        viewport={{ once: true }}
        transition={{ delay: 0.1 }}
        className="text-center font-mono text-[13px] mb-12 max-w-xl mx-auto"
        style={{ color: 'var(--t-9ca3af, #9ca3af)' }}
      >
        Six stages, one continuous loop. Hover a panel to open it.
      </motion.p>

      {/* Desktop: hover-expand aperture row */}
      <motion.div
        initial={{ opacity: 0, y: 24 }}
        whileInView={{ opacity: 1, y: 0 }}
        viewport={{ once: true, amount: 0.2 }}
        transition={{ duration: 0.6, ease: 'easeOut' }}
        className="hidden md:flex gap-3"
        style={{ height: '640px' }}
      >
        {STEPS.map((s, i) => (
          <DesktopPanel
            key={s.title}
            s={s}
            i={i}
            active={i === active}
            onEnter={() => setActive(i)}
            onFocus={() => setActive(i)}
          />
        ))}
      </motion.div>

      {/* Mobile: tap-expand accordion */}
      <div className="flex md:hidden flex-col gap-3">
        {STEPS.map((s, i) => (
          <MobilePanel
            key={s.title}
            s={s}
            i={i}
            active={i === mobileOpen}
            onToggle={() => setMobileOpen((prev) => (prev === i ? -1 : i))}
          />
        ))}
      </div>

    </section>
  );
}
