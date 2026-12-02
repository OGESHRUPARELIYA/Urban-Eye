import { motion } from 'framer-motion';
import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { markLandingSeen, getSession } from '../utils/auth.js';
// Both popups only matter after a click, so their code (the details modal
// alone is ~60 KB) is fetched on demand instead of with the landing page.
const loadLoginModal = () => import('../components/LoginModal.jsx');
const loadDetailsModal = () => import('../components/ProjectDetailsModal.jsx');
const LoginModal = lazy(loadLoginModal);
const ProjectDetailsModal = lazy(loadDetailsModal);
import HowItWorksTimeline from '../components/HowItWorksTimeline.jsx';
import GroupMembersGrid from '../components/team/GroupMembersGrid.jsx';
import { useTrafficData } from '../hooks/useTrafficData.js';
import { useSmoothScroll } from '../hooks/useSmoothScroll.js';
import { useTheme } from '../theme.js';
import Footer from '../components/Footer.jsx';

/**
 * Small animated traffic-signal glyph — cycles green → yellow → red → green,
 * used in place of the static 🚦 emoji on the "Get Started" buttons.
 * Sized to sit inline with button text without growing the button's height.
 */
function TrafficLightIcon({ height = 18 }) {
  const [active, setActive] = useState(0); // 0 = green, 1 = yellow, 2 = red
  useEffect(() => {
    const id = setInterval(() => setActive((a) => (a + 1) % 3), 900);
    return () => clearInterval(id);
  }, []);
  const LIGHTS = [
    { color: '#00ff66', glow: 'rgba(0,255,102,0.9)' },
    { color: '#ffcc00', glow: 'rgba(255,204,0,0.9)' },
    { color: '#ff3344', glow: 'rgba(255,51,68,0.9)' },
  ];
  return (
    <svg
      width={height * 0.48}
      height={height}
      viewBox="0 0 20 42"
      fill="none"
      className="shrink-0"
    >
      <rect x="1.5" y="1.5" width="17" height="39" rx="6" fill="#15152a" stroke="rgba(255,255,255,0.3)" strokeWidth="1.2" />
      {LIGHTS.map((l, i) => (
        <circle
          key={i}
          cx="10"
          cy={9 + i * 12}
          r="4.3"
          fill={l.color}
          opacity={active === i ? 1 : 0.16}
          style={{
            transition: 'opacity 0.35s ease, filter 0.35s ease',
            filter: active === i ? `drop-shadow(0 0 5px ${l.glow})` : 'none',
          }}
        />
      ))}
    </svg>
  );
}

/**
 * Feature & Access-Role icons — bespoke SVGs (not emoji) so this section
 * matches the hand-drawn icon language already used in the dashboard
 * Navbar (grid/eye/map-pin/helmet/sprout) instead of falling back to
 * OS-rendered Unicode glyphs. Each takes `color` so it can pick up the
 * same accent used for that card's title/tag.
 */
function SirenIcon({ size = 22, color = '#fff' }) {
  return (
    <svg width={size} height={size} viewBox="0 0 20 20" fill="none">
      <path d="M5 14V11C5 7.5 7.2 5 10 5C12.8 5 15 7.5 15 11V14" stroke={color} strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
      <rect x="3" y="14" width="14" height="2.6" rx="1.3" fill={color} />
      <path d="M10 1.8V3.3" stroke={color} strokeWidth="1.6" strokeLinecap="round" />
      <path d="M5.3 3.1L6.2 4.4" stroke={color} strokeWidth="1.6" strokeLinecap="round" />
      <path d="M14.7 3.1L13.8 4.4" stroke={color} strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  );
}
function ChipLogicIcon({ size = 22, color = '#fff' }) {
  return (
    <svg width={size} height={size} viewBox="0 0 20 20" fill="none">
      <circle cx="10" cy="4.6" r="2.4" fill={color} />
      <circle cx="4.6" cy="15.5" r="2.2" fill={color} opacity="0.85" />
      <circle cx="15.4" cy="15.5" r="2.2" fill={color} opacity="0.85" />
      <path d="M10 7V10M10 10L5.6 13.4M10 10L14.4 13.4" stroke={color} strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  );
}
function PulseIcon({ size = 22, color = '#fff' }) {
  return (
    <svg width={size} height={size} viewBox="0 0 20 20" fill="none">
      <path d="M1.5 10H5.2L7 4.5L11 15.5L13 10H18.5" stroke={color} strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
function HeatmapGridIcon({ size = 22, color = '#fff' }) {
  return (
    <svg width={size} height={size} viewBox="0 0 20 20" fill="none">
      <rect x="1.5" y="1.5" width="7" height="7" rx="1.5" fill={color} opacity="0.3" />
      <rect x="11.5" y="1.5" width="7" height="7" rx="1.5" fill={color} opacity="0.9" />
      <rect x="1.5" y="11.5" width="7" height="7" rx="1.5" fill={color} opacity="0.55" />
      <rect x="11.5" y="11.5" width="7" height="7" rx="1.5" fill={color} />
    </svg>
  );
}
function TrendBarsIcon({ size = 22, color = '#fff' }) {
  return (
    <svg width={size} height={size} viewBox="0 0 20 20" fill="none">
      <rect x="2" y="11" width="3.2" height="7" rx="1" fill={color} opacity="0.5" />
      <rect x="8.4" y="6.5" width="3.2" height="11.5" rx="1" fill={color} opacity="0.8" />
      <rect x="14.8" y="2.5" width="3.2" height="15.5" rx="1" fill={color} />
    </svg>
  );
}
function CubeIcon({ size = 22, color = '#fff' }) {
  return (
    <svg width={size} height={size} viewBox="0 0 20 20" fill="none">
      <path d="M10 1.5L18 6V14L10 18.5L2 14V6L10 1.5Z" stroke={color} strokeWidth="1.4" strokeLinejoin="round" />
      <path d="M2 6L10 10.4L18 6" stroke={color} strokeWidth="1.4" strokeLinejoin="round" />
      <path d="M10 10.4V18.5" stroke={color} strokeWidth="1.4" />
    </svg>
  );
}
function SatelliteIcon({ size = 22, color = '#fff' }) {
  return (
    <svg width={size} height={size} viewBox="0 0 20 20" fill="none">
      <path d="M3.2 12.2L7.8 7.6C10.3 10.1 10.3 10.1 12.8 12.6L8.2 17.2L3.2 12.2Z" fill={color} />
      <path d="M11 3.2C14 4.4 16 6.4 17 9.4" stroke={color} strokeWidth="1.4" strokeLinecap="round" />
      <path d="M13.3 1.4C16.8 2.8 18.6 5.5 19.4 8.6" stroke={color} strokeWidth="1.2" strokeLinecap="round" opacity="0.55" />
      <circle cx="5.6" cy="15.8" r="1.4" fill={color} />
    </svg>
  );
}
function WrenchIcon({ size = 22, color = '#fff' }) {
  return (
    <svg width={size} height={size} viewBox="0 0 20 20" fill="none">
      <path
        d="M13.6 2.4a4 4 0 0 0-5.3 5l-5.4 5.4a1.8 1.8 0 0 0 2.6 2.6l5.4-5.4a4 4 0 0 0 5-5.3L13 7.6l-2-.6-.6-2 2.6-2.6Z"
        stroke={color} strokeWidth="1.4" strokeLinejoin="round" strokeLinecap="round"
      />
    </svg>
  );
}
function SignalHeadIcon({ height = 22, color = '#fff' }) {
  return (
    <svg width={height * 0.48} height={height} viewBox="0 0 20 42" fill="none">
      <rect x="1.5" y="1.5" width="17" height="39" rx="6" stroke={color} strokeWidth="1.4" />
      <circle cx="10" cy="9" r="4" fill={color} opacity="0.3" />
      <circle cx="10" cy="21" r="4" fill={color} opacity="0.3" />
      <circle cx="10" cy="33" r="4" fill={color} />
    </svg>
  );
}
function ViewerEyeIcon({ size = 22, color = '#fff' }) {
  return (
    <svg width={size} height={size} viewBox="0 0 18 18" fill="none">
      <path d="M1 9C1 9 4.3 3.5 9 3.5C13.7 3.5 17 9 17 9C17 9 13.7 14.5 9 14.5C4.3 14.5 1 9 1 9Z" stroke={color} strokeWidth="1.5" strokeLinejoin="round" />
      <circle cx="9" cy="9" r="2.4" fill={color} />
    </svg>
  );
}

/**
 * Hero subtext — fixed 3-line layout (one sentence-chunk per line), plain
 * static text. `white-space: nowrap` per line plus a clamp()'d font-size
 * keeps it locked to exactly 3 lines on any viewport width instead of a
 * long line wrapping onto a 4th.
 */
const HERO_SHINY_LINES = [
  'AI-powered traffic flow intelligence.',
  'Real-time signal optimization, emergency vehicle override,',
  'and live intersection monitoring.',
];

function HeroShinyLines() {
  return (
    <p
      className="max-w-[96vw] sm:max-w-2xl mx-auto mb-4 font-mono leading-relaxed px-2 text-gray-300"
      style={{ fontSize: 'clamp(11px, 2.4vw, 18px)' }}
    >
      {HERO_SHINY_LINES.map((line, i) => (
        <span key={i} className="block" style={{ whiteSpace: 'nowrap' }}>
          {line}
        </span>
      ))}
    </p>
  );
}

// Shared "frosted glass" panel styling used throughout the landing page
// (hero pill, hero secondary button, stat cards, role cards, feature cards,
// the Live-vs-Sim split panel). Backed by theme-aware CSS vars in index.css
// so it reads correctly on both the dark and light (Feldera) themes instead
// of the fixed dark-only rgba(255,255,255,...) values used previously.
const GLASS_PANEL_STYLE = {
  background: 'var(--landing-glass-bg, rgba(255,255,255,0.04))',
  backdropFilter: 'blur(24px) saturate(160%)',
  WebkitBackdropFilter: 'blur(24px) saturate(160%)',
  border: '1px solid var(--landing-glass-border, rgba(255,255,255,0.12))',
  boxShadow: 'var(--landing-glass-shadow, inset 0 1px 0 rgba(255,255,255,0.1), inset 0 -1px 0 rgba(0,0,0,0.15), 0 8px 24px rgba(0,0,0,0.35))',
};

const FEATURES = [
  {
    icon: SirenIcon,
    title: 'Emergency Override',
    desc: 'Detects ambulances, fire trucks & police in real time. Instantly clears a corridor — all other lanes halt automatically.',
    color: 'var(--t-ff4444, #ff4444)',
  },
  {
    icon: ChipLogicIcon,
    title: 'AI Signal Logic',
    desc: 'Adaptive green/yellow/red cycling based on live vehicle counts. Reduces average wait time by up to 65%.',
    color: 'var(--t-00f5ff, #00f5ff)',
  },
  {
    icon: PulseIcon,
    title: 'Node Health Monitoring',
    desc: 'Tracks every camera, signal controller, edge processor and comm module. Instant alerts on any device going offline.',
    color: 'var(--t-00ff88, #00ff88)',
  },
  {
    icon: HeatmapGridIcon,
    title: 'Live Throughput Map',
    desc: 'Per-lane heatmap showing vehicle load history across N/S/E/W directions in real time.',
    color: 'var(--t-ffcc00, #ffcc00)',
  },
  {
    icon: TrendBarsIcon,
    title: 'Analytics Dashboard',
    desc: 'Historical trends, peak-hour heatmaps, lane performance comparisons and incident reports.',
    color: 'var(--t-c040ff, #c040ff)',
  },
  {
    icon: CubeIcon,
    title: '3D Intersection View',
    desc: 'Real-time 3D visualization of vehicle flow powered by React Three Fiber. Drag, zoom and inspect.',
    color: 'var(--t-ff8040, #ff8040)',
  },
];

const CAPABILITIES = [
  'Multi-Center Access',
  'Signal Control',
  'Emergency Override',
  'Account Management',
  'Analytics Access',
  'Live Viewing',
];

const ROLES = [
  {
    key: 'hq',
    title: 'HQ Command',
    tag: 'MULTI-CENTER',
    icon: SatelliteIcon,
    color: 'var(--t-c040ff, #c040ff)',
    caps: [true, true, true, true, true, true],
  },
  {
    key: 'admin',
    title: 'Administrator',
    tag: 'FULL CONTROL',
    icon: WrenchIcon,
    color: 'var(--t-ff4444, #ff4444)',
    caps: [false, true, true, true, true, true],
  },
  {
    key: 'operator',
    title: 'Traffic Operator',
    tag: 'OPERATIONAL',
    icon: SignalHeadIcon,
    color: 'var(--t-00f5ff, #00f5ff)',
    caps: [false, true, true, false, true, true],
  },
  {
    key: 'viewer',
    title: 'Viewer',
    tag: 'READ-ONLY',
    icon: ViewerEyeIcon,
    color: 'var(--t-00ff88, #00ff88)',
    caps: [false, false, false, false, true, true],
  },
];

/**
 * Live stats bar — subscribes to the simulated traffic feed on its own, so
 * the ~2 updates per second re-render only these four cards instead of the
 * entire landing page (hero, marquee, role/feature cards, team section…).
 */
function LiveStatsBar() {
  const { totalCountToday, efficiency, eventLog } = useTrafficData({ forceMode: 'simulation' });
  const emergenciesHandled = eventLog.filter((e) => e.type === 'emergency').length;
  return (
    <motion.div
      initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.5 }}
      className="mt-14 grid grid-cols-2 md:grid-cols-4 gap-5 w-full max-w-4xl"
    >
      {[
        { label: 'Vehicles Today',    value: (totalCountToday || 48291).toLocaleString(), color: 'var(--t-00f5ff, #00f5ff)' },
        { label: 'Avg Wait Reduction',value: `${efficiency || 61}%`,    color: 'var(--t-00ff88, #00ff88)' },
        { label: 'Emergencies Handled',value: String(emergenciesHandled || 14),   color: 'var(--t-ff4444, #ff4444)' },
        { label: 'Nodes Online',      value: '11/12',  color: 'var(--t-ff9800, #ff9800)' },
      ].map((stat, i) => (
        <motion.div
          key={i} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.6 + i * 0.1 }}
          className="relative overflow-hidden rounded-2xl p-7 text-center"
          style={{
            ...GLASS_PANEL_STYLE,
          }}
        >
          <div className="relative z-10">
            <motion.div key={stat.value} initial={{ opacity: 0.6 }} animate={{ opacity: 1 }}
              className="text-3xl md:text-4xl font-bold font-mono" style={{ color: stat.color }}>{stat.value}</motion.div>
            <div className="text-sm font-mono text-gray-400 mt-2">{stat.label}</div>
          </div>
        </motion.div>
      ))}
    </motion.div>
  );
}

export default function Landing() {
  const navigate = useNavigate();
  const [loginOpen, setLoginOpen] = useState(false);
  const [pendingPath, setPendingPath] = useState('/home');
  const [detailsOpen, setDetailsOpen] = useState(false);
  // Keep each popup mounted after its first open so its close animation
  // still plays; before that it isn't loaded at all.
  const [loginMounted, setLoginMounted] = useState(false);
  const [detailsMounted, setDetailsMounted] = useState(false);
  useEffect(() => { if (loginOpen) setLoginMounted(true); }, [loginOpen]);
  useEffect(() => { if (detailsOpen) setDetailsMounted(true); }, [detailsOpen]);
  // Warm both popups' code once the page is idle, so the first click opens
  // them instantly instead of waiting on the download.
  useEffect(() => {
    const warm = () => { loadLoginModal(); loadDetailsModal(); };
    if ('requestIdleCallback' in window) {
      const id = window.requestIdleCallback(warm, { timeout: 4000 });
      return () => window.cancelIdleCallback(id);
    }
    const t = setTimeout(warm, 2500);
    return () => clearTimeout(t);
  }, []);
  const dotsRegionRef = useRef(null);
  const twoModesHeadingRef = useRef(null);
  const heroImageRef = useRef(null);
  const [theme] = useTheme();

  // Same live-data source the Analytics pages use — so the stats bar here
  // updates in real time instead of sitting on fixed demo numbers.

  useEffect(() => {
    markLandingSeen();
  }, []);

  // Slow down scrolling on this page — even a fast, hard wheel flick gets
  // smoothed into a gentler glide instead of jumping the page instantly.
  // Extracted into a shared hook (see hooks/useSmoothScroll.js) so Monitor
  // pages can opt into the exact same feel; it also leaves Ctrl/Cmd+wheel
  // (zoom) untouched so page zoom keeps working normally.
  useSmoothScroll();

  const enter = (path) => {
    if (getSession()) { navigate(path); }
    else { setPendingPath(path); setLoginOpen(true); }
  };

  return (
    <div className="min-h-screen flex flex-col" style={{ background: 'var(--page-bg, #04040f)', fontFamily: "'Space Mono', monospace", overflowX: 'hidden' }}>

      {/* Nav — sits below the Project Details popup's backdrop (z-[200]) so
          it stays visible but gets caught in the popup's blur/dim like the
          rest of the page, instead of floating sharply on top of it. */}
      <motion.nav
        className="relative z-10 flex items-center justify-between px-8 py-5"
      >
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-[7px] flex items-center justify-center" style={{ background: 'linear-gradient(135deg,#0050ff,#8000ff)', boxShadow: '0 0 20px rgba(0,80,255,0.4)' }}>
            <svg width="18" height="18" viewBox="0 0 18 18" fill="none">
              <circle cx="9" cy="9" r="2.5" fill="white"/>
              <line x1="9" y1="0" x2="9" y2="6" stroke="white" strokeWidth="1.5" strokeLinecap="round"/>
              <line x1="9" y1="12" x2="9" y2="18" stroke="white" strokeWidth="1.5" strokeLinecap="round"/>
              <line x1="0" y1="9" x2="6" y2="9" stroke="white" strokeWidth="1.5" strokeLinecap="round"/>
              <line x1="12" y1="9" x2="18" y2="9" stroke="white" strokeWidth="1.5" strokeLinecap="round"/>
            </svg>
          </div>
          <span className="text-lg font-bold text-white" style={{ fontFamily: "'Orbitron',monospace" }}>URBAN EYE</span>
        </div>
        <div className="flex items-center gap-3">
          <button onClick={() => enter('/home')} className="nav-btn-login text-xs font-mono px-4 py-2 rounded-lg" style={{ background: 'linear-gradient(135deg,#0050ff,#8000ff)', color: 'white' }}>
            Login
          </button>
        </div>
      </motion.nav>

      {/* Foreground content — hidden (but kept mounted, so component state
          and scroll position aren't lost) while the Project Details popup
          is open, so only the animated background (and the nav above) keep
          showing behind it. */}
      <div
        style={{
          opacity: detailsOpen ? 0 : 1,
          visibility: detailsOpen ? 'hidden' : 'visible',
          pointerEvents: detailsOpen ? 'none' : 'auto',
          transition: 'opacity 0.25s ease, visibility 0.25s ease',
        }}
      >
      {/* Hero + stats bar */}
      <div ref={dotsRegionRef} className="relative">
      {/* Hero */}
      <div className="relative z-10 flex flex-col items-center justify-center text-center px-6 pt-9 pb-24">
        <motion.div initial={{ opacity: 0, scale: 0.9 }} animate={{ opacity: 1, scale: 1 }} transition={{ duration: 0.6 }}>
          <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full mb-8 text-xs font-mono"
            style={{
              ...GLASS_PANEL_STYLE,
              color: 'var(--t-4488ff, #4488ff)',
            }}>
            <motion.span animate={{ opacity: [1,0.3,1] }} transition={{ duration: 2, repeat: Infinity }} className="w-1.5 h-1.5 rounded-full bg-blue-400 inline-block" />
            LIVE SYSTEM — NODE ALPHA-1 ONLINE
          </div>

          <h1 className="text-5xl md:text-7xl font-black mb-6 leading-tight" style={{ fontFamily: "'Orbitron',monospace" }}>
            <span className="text-white">URBAN</span>{' '}
            <span style={{ background: 'linear-gradient(135deg,#00f5ff,#8000ff)', WebkitBackgroundClip: 'text', WebkitTextFillColor: 'transparent' }}>EYE</span>
          </h1>

          <HeroShinyLines />
          <p className="text-sm text-gray-400 font-mono mb-10">Reducing city wait times by up to 65% — one intersection at a time.</p>

          <div className="flex flex-col sm:flex-row items-center justify-center gap-4">
            <motion.button
              whileHover={{ scale: 1.04 }} whileTap={{ scale: 0.97 }}
              onClick={() => enter('/home')}
              className="gradient-anim inline-flex items-center justify-center gap-2 px-8 py-3.5 rounded-xl text-sm font-bold font-mono"
              style={{ background: 'linear-gradient(135deg,#0050ff,#8000ff,#0050ff)', boxShadow: '0 0 30px rgba(0,80,255,0.3)', color: '#ffffff', height: '48px', lineHeight: 1, width: '210px' }}
            >
              <TrafficLightIcon height={26} /> Get Started
            </motion.button>
            <motion.button
              whileHover={{ scale: 1.04 }} whileTap={{ scale: 0.97 }}
              onClick={() => setDetailsOpen(true)}
              className="inline-flex items-center justify-center gap-2 px-8 py-3.5 rounded-2xl text-sm font-mono text-gray-100 view-details-btn transition-colors"
              style={{
                ...GLASS_PANEL_STYLE,
                height: '48px', lineHeight: 1, width: '210px',
              }}
            >
              View Details
            </motion.button>
          </div>
        </motion.div>

        {/* Live stats bar — its own component so the twice-a-second data
            updates only re-render these four cards, not the whole page. */}
        <LiveStatsBar />

        {/* Tag marquee — two rows drifting opposite directions, pills styled
            to match the stat cards above (same GLASS_PANEL_STYLE). */}
        <motion.div
          initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 1 }}
          className="mt-8 w-full max-w-4xl flex flex-col gap-3"
        >
          {[
            {
              track: 'marquee-track-left',
              items: ['YOLOv8 Detection', 'Live Traffic Feed', 'Emergency Override', 'Signal AI', 'Helmet Detection', 'Congestion Forecast', 'Multi-Lane Tracking', 'Node Alpha-1'],
            },
            {
              track: 'marquee-track-right',
              items: ['Real-Time Analytics', 'Vehicle Density', 'Simulation Mode', 'Smart Signals', 'Adaptive Timing', 'Camera Grid', 'Edge Inference', 'City-Wide Sync'],
            },
          ].map((row, ri) => (
            <div
              key={ri}
              className="overflow-hidden w-full"
              style={{ WebkitMaskImage: 'linear-gradient(90deg, transparent, black 8%, black 92%, transparent)', maskImage: 'linear-gradient(90deg, transparent, black 8%, black 92%, transparent)' }}
            >
              <div className={`flex gap-3 w-max ${row.track}`}>
                {[...row.items, ...row.items].map((label, i) => (
                  <span
                    key={i}
                    className={`rounded-full px-4 py-1.5 text-xs font-mono whitespace-nowrap ${theme === 'feldera' ? 'text-gray-300' : 'text-gray-400'}`}
                    style={{ ...GLASS_PANEL_STYLE }}
                  >
                    {label}
                  </span>
                ))}
              </div>
            </div>
          ))}
        </motion.div>
      </div>
      </div>

      {/* Live vs Simulation — diagonal split panel, intentionally not a card grid */}
      <div className="relative z-10 px-8 py-16 max-w-5xl mx-auto w-full">
        <motion.h2
          ref={twoModesHeadingRef}
          initial={{ opacity: 0 }} whileInView={{ opacity: 1 }} viewport={{ once: true }}
          className="text-xs font-mono text-gray-400 uppercase tracking-widest text-center mb-10"
        >— Two Modes, One Platform —</motion.h2>

        <motion.div
          initial={{ opacity: 0, y: 30 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true }}
          transition={{ duration: 0.6 }}
          className="relative rounded-[2rem] overflow-hidden"
          style={{
            ...GLASS_PANEL_STYLE,
            minHeight: '340px',
          }}
        >
          <div className="relative flex flex-col md:flex-row">
            {/* LIVE panel */}
            <motion.div
              whileHover={{ flex: 1.08 }}
              className="group relative flex-1 px-8 py-12 md:py-16 overflow-hidden"
              style={{ clipPath: 'polygon(0 0, 100% 0, 100% 85%, 0% 100%)' }}
            >
              <div className="relative">
                <div className="flex items-center gap-2.5 mb-4">
                  <motion.span animate={{ opacity: [1, 0.35, 1] }} transition={{ duration: 1.6, repeat: Infinity }}
                    className="w-2.5 h-2.5 rounded-full inline-block" style={{ background: 'var(--t-00f5ff, #00f5ff)', boxShadow: '0 0 8px var(--t-00f5ff, #00f5ff)' }} />
                  <h3 className="text-2xl md:text-3xl font-bold font-mono mode-heading-live" style={{ color: 'var(--t-00f5ff, #00f5ff)' }}>
                    LIVE MODE
                  </h3>
                </div>
                <p className="text-sm font-mono max-w-xs mb-6" style={{ color: 'var(--t-9ca3af, #9ca3af)' }}>
                  Actual camera feeds, actual signal controllers, actual traffic. Every decision here changes real-world lights in under 50ms.
                </p>
                <ul className="space-y-1.5">
                  {['Live camera & sensor feeds', 'Direct signal hardware control', 'Real emergency vehicle override'].map((t) => (
                    <li key={t} className="text-xs font-mono flex items-center gap-2" style={{ color: 'var(--t-9ca3af, #9ca3af)' }}>
                      <span style={{ color: 'var(--t-00f5ff, #00f5ff)' }}>▸</span>{t}
                    </li>
                  ))}
                </ul>
              </div>
            </motion.div>

            {/* Center divider badge */}
            <div className="hidden md:flex absolute left-1/2 top-1/2 z-20 items-center justify-center"
              style={{ transform: 'translate(-50%, -50%)' }}>
              <motion.div
                className="w-14 h-14 rounded-full flex items-center justify-center text-[10px] font-mono font-black tracking-wider mode-vs-badge"
                style={{ background: 'var(--panel-bg, #0a0a20)', border: '1px solid var(--line-strong, rgba(255,255,255,0.1))', color: '#ffffff', boxShadow: 'none' }}
              >
                VS
              </motion.div>
            </div>

            {/* SIMULATION panel */}
            <motion.div
              whileHover={{ flex: 1.08 }}
              className="group relative flex-1 px-8 py-12 md:py-16 overflow-hidden"
              style={{ clipPath: 'polygon(0 15%, 100% 0, 100% 100%, 0% 100%)', marginTop: '-1px' }}
            >
              <div className="relative md:text-right md:ml-auto">
                <div className="flex items-center gap-2.5 mb-4 md:justify-end">
                  <h3 className="text-2xl md:text-3xl font-bold font-mono mode-heading-sim" style={{ color: 'var(--t-c040ff, #c040ff)' }}>
                    SIMULATION MODE
                  </h3>
                  <motion.span animate={{ opacity: [1, 0.35, 1] }} transition={{ duration: 1.6, repeat: Infinity }}
                    className="w-2.5 h-2.5 rounded-full inline-block" style={{ background: 'var(--t-c040ff, #c040ff)', boxShadow: '0 0 8px var(--t-c040ff, #c040ff)' }} />
                </div>
                <p className="text-sm font-mono max-w-xs mb-6 md:ml-auto" style={{ color: 'var(--t-9ca3af, #9ca3af)' }}>
                  A fully modeled intersection with generated traffic. Test signal logic, emergency routing and load spikes with zero real-world risk.
                </p>
                <ul className="space-y-1.5 md:flex md:flex-col md:items-end">
                  {['Synthetic traffic generation', 'Safe scenario & stress testing', 'Instant replay and tuning'].map((t) => (
                    <li key={t} className="text-xs font-mono flex items-center gap-2 md:flex-row-reverse" style={{ color: 'var(--t-9ca3af, #9ca3af)' }}>
                      <span style={{ color: 'var(--t-c040ff, #c040ff)' }}>▸</span>{t}
                    </li>
                  ))}
                </ul>
              </div>
            </motion.div>
          </div>
        </motion.div>
      </div>

      {/* Access Roles */}
      <div className="relative z-10 px-8 py-16 max-w-5xl mx-auto w-full">
        <motion.h2
          initial={{ opacity: 0 }} whileInView={{ opacity: 1 }} viewport={{ once: true }}
          className="text-xs font-mono text-gray-400 uppercase tracking-widest text-center mb-10"
        >— Access Roles —</motion.h2>
        <div className="grid md:grid-cols-2 gap-4">
          {ROLES.map((r, i) => (
            <motion.div
              key={r.key} initial={{ opacity: 0, y: 15 }} whileInView={{ opacity: 1, y: 0 }}
              transition={{ delay: i * 0.08 }} viewport={{ once: true }}
              whileHover={{ y: -3 }}
              className="relative overflow-hidden rounded-2xl p-5"
              style={{
                ...GLASS_PANEL_STYLE,
              }}
            >
              <div className="relative z-10">
              <div className="flex items-center justify-between mb-3">
                <div className="flex items-center gap-2.5">
                  {r.key === 'operator'
                    ? <r.icon height={22} color={r.color} />
                    : <r.icon size={20} color={r.color} />}
                  <span className="text-sm font-bold font-mono" style={{ color: r.color }}>{r.title}</span>
                </div>
                <span className="text-[10px] font-mono font-bold tracking-widest px-2 py-1 rounded-full"
                  style={{ color: r.color, background: 'var(--chip-bg, rgba(255,255,255,0.05))', border: `1px solid color-mix(in srgb, ${r.color} 20%, transparent)` }}>
                  {r.tag}
                </span>
              </div>
              <ul className="space-y-1.5">
                {CAPABILITIES.map((cap, j) => (
                  <li key={cap} className="text-xs font-mono text-gray-300 flex items-center gap-2">
                    {r.caps[j]
                      ? <span style={{ color: 'var(--t-00ff88, #00ff88)' }} className="font-bold">✓</span>
                      : <span style={{ color: 'var(--t-ff4444, #ff4444)' }} className="font-bold">✗</span>}
                    {r.caps[j]
                      ? <span className="text-gray-300">{cap}</span>
                      : <span className="cap-cross-text" style={{ color: '#6b7280' }}>{cap}</span>}
                  </li>
                ))}
              </ul>
              </div>
            </motion.div>
          ))}
        </div>
      </div>

      {/* How it works — scroll-driven alternating timeline (separate component) */}
      <HowItWorksTimeline />

      {/* Features */}
      <div className="relative z-10 px-8 py-16 max-w-5xl mx-auto w-full">
        <motion.h2
          initial={{ opacity: 0 }} whileInView={{ opacity: 1 }} viewport={{ once: true }}
          className="text-xs font-mono text-gray-400 uppercase tracking-widest text-center mb-10"
        >— Platform Features —</motion.h2>
        <div className="grid md:grid-cols-3 gap-4">
          {FEATURES.map((f, i) => (
            <motion.div
              key={i} initial={{ opacity: 0, scale: 0.95 }} whileInView={{ opacity: 1, scale: 1 }}
              transition={{ delay: i * 0.08 }} viewport={{ once: true }}
              whileHover={{ y: -4 }}
              className="relative overflow-hidden rounded-2xl p-5"
              style={{
                ...GLASS_PANEL_STYLE,
              }}
            >
              <div className="relative z-10">
                <div className="mb-3"><f.icon size={24} color={f.color} /></div>
                <div className="text-sm font-bold font-mono mb-2" style={{ color: f.color }}>{f.title}</div>
                <div className="text-xs font-mono text-gray-300 leading-relaxed">{f.desc}</div>
              </div>
            </motion.div>
          ))}
        </div>
      </div>

      {/* Group Members */}
      <div className="relative z-10 pt-4 pb-8 w-full">
        <motion.h2
          initial={{ opacity: 0 }} whileInView={{ opacity: 1 }} viewport={{ once: true }}
          className="text-xs font-mono text-gray-400 uppercase tracking-widest text-center mb-8 px-8"
        >— Group Members —</motion.h2>
        <GroupMembersGrid />
      </div>

      {/* CTA */}
      <motion.div
        initial={{ opacity: 0 }} whileInView={{ opacity: 1 }} viewport={{ once: true }}
        className="relative z-10 text-center py-20 px-8"
      >
        <h2 className="text-3xl font-black font-mono text-white mb-4" style={{ fontFamily: "'Orbitron',monospace" }}>
          Ready to take control?
        </h2>
        <p className="text-sm font-mono text-gray-300 mb-8">Open the live command center and watch Urban Eye in action.</p>
        <motion.button
          whileHover={{ scale: 1.04 }} whileTap={{ scale: 0.97 }}
          onClick={() => enter('/home')}
          className="gradient-anim inline-flex items-center justify-center gap-2 px-10 py-4 rounded-xl text-sm font-bold font-mono"
          style={{ background: 'linear-gradient(135deg,#0050ff,#8000ff,#0050ff)', boxShadow: '0 0 40px rgba(0,80,255,0.3)', color: '#ffffff', height: '52px', lineHeight: 1 }}
        >
          <TrafficLightIcon height={30} /> Get Started →
        </motion.button>
      </motion.div>

      <Footer />
      </div>
      {/* end foreground content wrapper */}

      <Suspense fallback={null}>
      {loginMounted && <LoginModal
        open={loginOpen}
        onClose={() => setLoginOpen(false)}
        onSuccess={() => { setLoginOpen(false); navigate(pendingPath); }}
        onRegister={() => { setLoginOpen(false); navigate('/register'); }}
      />}

      {detailsMounted && <ProjectDetailsModal
        open={detailsOpen}
        onClose={() => setDetailsOpen(false)}
      />}
      </Suspense>
    </div>
  );
}