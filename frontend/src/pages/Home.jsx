import { useState } from 'react';
import { motion } from 'framer-motion';
import { useNavigate } from 'react-router-dom';
import GlassCard from '../components/ui/GlassCard.jsx';
import UploadFeedsModal from '../components/ui/UploadFeedsModal.jsx';
import { stopLiveDetection } from '../utils/videoFeedStore.js';
import Footer from '../components/Footer.jsx';

// Mode-card icons — bespoke SVGs matching the dashboard Navbar's hand-drawn
// icon language (grid/eye/map-pin/helmet/sprout), used instead of the
// generic 📹 / 🧪 emoji so this page doesn't read as a different, lower-
// effort visual system from the rest of the app.
function CameraIcon({ size = 28 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <rect x="2" y="7" width="15" height="12" rx="2.5" fill="white" />
      <path d="M17 10.5L22 8V16L17 13.5V10.5Z" fill="white" />
      <circle cx="9.5" cy="13" r="3.2" fill="#1a1a2e" />
      <rect x="7" y="4.3" width="5" height="3" rx="1" fill="white" />
    </svg>
  );
}
function FlaskIcon({ size = 28 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <path d="M10 3H14" stroke="white" strokeWidth="1.6" strokeLinecap="round" />
      <path
        d="M10.5 3V8.5L4.8 18C4.1 19.2 5 20.7 6.4 20.7H17.6C19 20.7 19.9 19.2 19.2 18L13.5 8.5V3"
        stroke="white" strokeWidth="1.6" strokeLinejoin="round" strokeLinecap="round"
      />
      <path d="M7 15.5H17" stroke="white" strokeWidth="1.4" strokeLinecap="round" opacity="0.7" />
      <circle cx="9.5" cy="18" r="0.9" fill="white" />
      <circle cx="13" cy="17" r="0.7" fill="white" />
    </svg>
  );
}

// Same "frosted glass" panel styling used on the Landing page (hero pill,
// stat cards, role cards, feature cards, the Live-vs-Sim split panel) —
// applied here too so the Real Time Monitoring / Simulation cards match the
// Landing page's card look instead of the default GlassCard background.
const GLASS_PANEL_STYLE = {
  background: 'var(--home-mode-card-bg, rgba(16,16,28,0.88))',
  backdropFilter: 'blur(24px) saturate(160%)',
  WebkitBackdropFilter: 'blur(24px) saturate(160%)',
  border: '1px solid var(--landing-glass-border, rgba(255,255,255,0.12))',
  boxShadow: 'var(--landing-glass-shadow, inset 0 1px 0 rgba(255,255,255,0.1), inset 0 -1px 0 rgba(0,0,0,0.15), 0 8px 24px rgba(0,0,0,0.35))',
};

// The two entry points into Monitor — same page, different starting view.
// Text/tag styling stays neutral (shared) so neither mode reads as more
// important than the other, but each mode keeps its own accent on the
// icon badge and the CTA button so they're still visually distinct.
const CARD_GLOW_LIVE = 'rgba(255,59,59,0.18)';
const CARD_GLOW_SIM = 'rgba(255,176,32,0.18)';

const MODES = [
  {
    key: 'live',
    route: 'live',
    title: 'Real Time Monitoring',
    tag: 'REAL-TIME',
    icon: CameraIcon,
    grad: 'linear-gradient(135deg,#cc1122,#ff3b3b)',
    glow: CARD_GLOW_LIVE,
    desc: 'Upload either one or all four traffic lane videos, then view real-time detection and monitoring on the dashboard.',
    bullet: 'Runs YOLOv8 object detection on defined ROIs per lane to track vehicles and flag helmet violations in real time.',
  },
  {
    key: 'simulation',
    route: 'sim',
    title: 'Simulation',
    tag: 'DEMO MODE',
    icon: FlaskIcon,
    grad: 'linear-gradient(135deg,#e0900a,#ffb020)',
    glow: CARD_GLOW_SIM,
    desc: 'Gives a full overview of the system in a simulated view — signals, counts, and analytics all play out on demo traffic.',
    bullet: 'Requires the Urban Eye backend to be running; shows "connecting" while it waits for a connection.',
  },
];

export default function Home() {
  const navigate = useNavigate();
  const [showUploadModal, setShowUploadModal] = useState(false);

  return (
    <div className="min-h-screen flex flex-col" style={{ background: 'var(--page-bg, #04040f)', fontFamily: "'Space Mono',monospace" }}>

      {/* Nav */}
      <motion.nav
        initial={false}
        className="relative z-10 flex items-center justify-between px-8 py-4"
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
        <div className="flex items-center gap-2">
          {[{ label: 'Logout', path: '/' }].map(({ label, path }) => (
            <button key={path} onClick={() => { if (label === 'Logout') { stopLiveDetection(); localStorage.removeItem('urbaneye_session'); } navigate(path); }}
              className="text-xs font-mono px-3 py-1.5 rounded-lg transition-colors nav-btn-logout"
              style={{ color: '#ffffff', background: 'linear-gradient(135deg,#cc0022,#ff4444)' }}>
              {label}
            </button>
          ))}
        </div>
      </motion.nav>

      {/* Mode selection */}
      <div className="relative z-10 flex-1 flex flex-col items-center justify-start pt-4 pb-12 px-6 gap-10">
        <motion.div
          initial={{ opacity: 0, y: -10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.5 }}
          className="text-center max-w-xl"
        >
          <h1 className="text-2xl md:text-3xl font-bold text-white" style={{ fontFamily: "'Orbitron',monospace" }}>
            Select your mode
          </h1>
          <p className="text-sm font-mono text-gray-500 mt-2">
            Same dashboard, two ways in — go live with real camera feeds, or explore a simulated intersection.
          </p>
        </motion.div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-8 w-full max-w-5xl">
          {MODES.map((m, i) => (
            <GlassCard key={m.key} delay={i * 0.1} glowColor={m.glow}
              style={{ minHeight: '460px', ...GLASS_PANEL_STYLE }}
            >
              <div
                className="flex flex-col gap-5 p-8 h-full"
              >
                <div className="flex items-center justify-between">
                  <div className="w-16 h-16 rounded-xl flex items-center justify-center shrink-0"
                    style={{ background: m.grad }}>
                    <m.icon size={28} />
                  </div>
                  <span className="text-xs font-mono font-bold tracking-widest px-2.5 py-1.5 rounded-full mode-card-title mode-card-badge"
                    style={{ background: 'rgba(255,255,255,0.05)', border: `1px solid rgba(255,255,255,0.2)` }}>
                    {m.tag}
                  </span>
                </div>

                <div>
                  <div className="text-2xl font-bold font-mono mode-card-title">{m.title}</div>
                  <p className="text-sm font-mono text-gray-500 mt-3 leading-relaxed">{m.desc}</p>
                </div>

                <div className="text-xs font-mono text-gray-600 mt-auto pt-4 border-t"
                  style={{ borderColor: 'rgba(255,255,255,0.06)' }}>
                  {m.bullet}
                </div>

                <button
                  onClick={() => (m.key === 'live' ? setShowUploadModal(true) : navigate(`/${m.route}/monitor`))}
                  className="text-sm font-mono font-bold px-5 py-3 rounded-lg transition-transform hover:scale-[1.02]"
                  style={{ background: m.grad, color: 'white' }}
                >
                  Open {m.title} →
                </button>
              </div>
            </GlassCard>
          ))}
        </div>
      </div>

      <Footer />

      {showUploadModal && (
        <UploadFeedsModal onClose={() => setShowUploadModal(false)} />
      )}
    </div>
  );
}
