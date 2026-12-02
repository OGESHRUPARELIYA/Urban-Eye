import { motion, AnimatePresence } from 'framer-motion';
import { useNavigate, useLocation } from 'react-router-dom';
import { getSession, isHQ } from '../../utils/auth.js';
import { stopLiveDetection } from '../../utils/videoFeedStore.js';

function GridIcon({ size = 18 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 18 18" fill="none" className="shrink-0">
      <rect x="1" y="1" width="7" height="7" rx="1.5" fill="white" />
      <rect x="10" y="1" width="7" height="7" rx="1.5" fill="white" opacity="0.55" />
      <rect x="1" y="10" width="7" height="7" rx="1.5" fill="white" opacity="0.55" />
      <rect x="10" y="10" width="7" height="7" rx="1.5" fill="white" />
    </svg>
  );
}

function EyeIcon({ size = 18 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 18 18" fill="none" className="shrink-0">
      <path d="M1 9C1 9 4.3 3.5 9 3.5C13.7 3.5 17 9 17 9C17 9 13.7 14.5 9 14.5C4.3 14.5 1 9 1 9Z"
        stroke="white" strokeWidth="1.5" strokeLinejoin="round" />
      <circle cx="9" cy="9" r="2.4" fill="white" />
    </svg>
  );
}

function MapPinIcon({ size = 18 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 20 20" fill="none" className="shrink-0">
      <path d="M10 18.5C10 18.5 16.5 12.4 16.5 7.8C16.5 4.05 13.59 1.5 10 1.5C6.41 1.5 3.5 4.05 3.5 7.8C3.5 12.4 10 18.5 10 18.5Z" fill="white" />
      <circle cx="10" cy="7.7" r="2.5" fill="#8000ff" />
    </svg>
  );
}

function HelmetIcon({ size = 18 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 20 20" fill="none" className="shrink-0">
      <path d="M2.5 14.5C2.5 8.5 5.8 4 10 4s7.5 4.5 7.5 10.5H2.5Z" fill="white" />
      <rect x="1.5" y="14.5" width="17" height="2.4" rx="1.2" fill="white" />
      <rect x="8.7" y="1.5" width="2.6" height="3" rx="1" fill="white" />
    </svg>
  );
}

function SproutIcon({ size = 18 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 20 20" fill="none" className="shrink-0">
      <path d="M10 18V10" stroke="white" strokeWidth="1.6" strokeLinecap="round" />
      <path d="M10 10C10 10 3.5 10 3.5 3.5C10 3.5 10 10 10 10Z" fill="white" />
      <path d="M10 7.5C10 7.5 16.5 7.5 16.5 2.5C10.5 2.5 10 7.5 10 7.5Z" fill="white" />
    </svg>
  );
}

function BarsIcon({ size = 18 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 18 18" fill="none" className="shrink-0">
      <rect x="1.5" y="9" width="3.5" height="7.5" rx="1" fill="white" />
      <rect x="7.25" y="4" width="3.5" height="12.5" rx="1" fill="white" />
      <rect x="13" y="0.5" width="3.5" height="16" rx="1" fill="white" />
    </svg>
  );
}

function HQBadge() {
  return <span className="text-sm font-black" style={{ color: '#ffffff' }}>HQ</span>;
}

// One entry per page — same gradient/icon this page's own logo used to show,
// now reused so the nav pill + logo mark match whichever tab is active.
const NAV_CONFIG = {
  overview:   { label: 'Overview',    gradient: 'linear-gradient(135deg,#ff0080,#ff4da6)', glow: 'rgba(255,0,128,0.4)',   Icon: GridIcon },
  monitor:    { label: 'Monitor',     gradient: 'linear-gradient(135deg,#cc5500,#ff8800)', glow: 'rgba(255,136,0,0.4)',   Icon: EyeIcon },
  map:        { label: 'City Map',    gradient: 'linear-gradient(135deg,#00c8ff,#00f5ff)', glow: 'rgba(0,245,255,0.4)',   Icon: MapPinIcon },
  helmet:     { label: 'Helmet AI',   gradient: 'linear-gradient(135deg,#ff3344,#aa0022)', glow: 'rgba(255,51,68,0.4)',   Icon: HelmetIcon },
  sdg:        { label: 'SDG',         gradient: 'linear-gradient(135deg,#00aa44,#00ff88)', glow: 'rgba(0,255,136,0.35)',  Icon: SproutIcon },
  analytics:  { label: 'Analytics',   gradient: 'linear-gradient(135deg,#6000cc,#c040ff)', glow: 'rgba(192,64,255,0.4)',  Icon: BarsIcon },
  centers:    { label: 'HQ Centers',  gradient: 'linear-gradient(135deg,#cc8800,#ffcc00)', glow: 'rgba(255,200,0,0.4)',   Icon: HQBadge },
};

const LIVE_KEYS = ['overview', 'monitor', 'map', 'helmet', 'sdg', 'analytics'];
const SIM_KEYS  = ['overview', 'monitor', 'map', 'sdg', 'analytics'];

// Persistent navbar rendered once per mode section (see App.jsx layouts) so the
// active-tab pill and logo can smoothly slide + crossfade between pages instead
// of popping — mounting a fresh <nav> per page (as before) can't animate that.
export default function Navbar({ mode }) {
  const navigate = useNavigate();
  const location = useLocation();
  const session = getSession();
  const prefix = `/${mode}`;

  const keys = [...(mode === 'live' ? LIVE_KEYS : SIM_KEYS), ...(isHQ(session) ? ['centers'] : [])];
  const items = [{ key: 'home', label: 'Home', path: '/home' }, ...keys.map((k) => ({ key: k, path: `${prefix}/${k}` }))];

  const activeKey = keys.find((k) => location.pathname === `${prefix}/${k}`);
  const active = activeKey ? NAV_CONFIG[activeKey] : null;
  const LogoIcon = active?.Icon;

  // Leaving Live mode entirely (Home or Logout) must fully stop any running
  // detection session — not just navigate away from it — otherwise the
  // backend keeps processing frames nobody's watching, and the stale
  // uploaded feeds/session would still be sitting there if the user comes
  // back into Live mode later. Staying inside Live mode (switching tabs
  // like Monitor/City Map/Analytics) intentionally leaves it running.
  const goHome = () => { if (mode === 'live') stopLiveDetection(); navigate('/home'); };
  const logout = () => { if (mode === 'live') stopLiveDetection(); localStorage.removeItem('urbaneye_session'); navigate('/'); };

  return (
    <motion.nav initial={false} className="relative z-10 flex items-center justify-between px-8 py-4">
      <div className="flex items-center gap-3 cursor-pointer" onClick={() => navigate(`${prefix}/overview`)}>
        <div className="relative w-9 h-9 rounded-lg overflow-hidden">
          <AnimatePresence mode="wait" initial={false}>
            <motion.div
              key={activeKey || 'none'}
              className="absolute inset-0 flex items-center justify-center"
              style={{ background: 'linear-gradient(135deg,#0050ff,#8000ff)', boxShadow: '0 0 20px rgba(0,80,255,0.4)' }}
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.25, ease: 'easeInOut' }}
            >
              {LogoIcon && <LogoIcon size={18} />}
            </motion.div>
          </AnimatePresence>
        </div>
        <span className="text-lg font-bold text-white" style={{ fontFamily: "'Orbitron',monospace" }}>URBAN EYE</span>
      </div>

      <div className="flex items-center gap-2">
        {items.map(({ key, label, path }) => {
          if (key === 'home') {
            return (
              <button key={path} onClick={goHome}
                className="text-xs font-mono px-3 py-1.5 rounded-lg transition-colors nav-btn"
                style={{ color: 'var(--t-9ca3af, #9ca3af)' }}>
                {label}
              </button>
            );
          }
                    const isActive = key === activeKey;
          return (
            <button key={path} onClick={() => navigate(path)}
              className={`relative overflow-hidden text-xs font-mono px-3 py-1.5 rounded-lg transition-colors nav-btn${isActive ? ' nav-btn-active' : ''}`}
              style={{ color: isActive ? '#ffffff' : 'var(--t-9ca3af, #9ca3af)' }}>
              <span className="relative z-10">{label}</span>
            </button>
          );
        })}
        <button onClick={logout}
          className="text-xs font-mono px-3 py-1.5 rounded-lg transition-colors"
          style={{ color: '#ffffff', background: 'linear-gradient(135deg,#cc0022,#ff4444)' }}>
          Logout
        </button>
      </div>
    </motion.nav>
  );
}
