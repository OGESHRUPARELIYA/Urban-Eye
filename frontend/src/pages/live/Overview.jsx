import { motion } from 'framer-motion';
import { useNavigate } from 'react-router-dom';
import { useTrafficData } from '../../hooks/useTrafficData.js';
import { getSession, isHQ } from '../../utils/auth.js';
import { useVideoFeeds, stopLiveDetection } from '../../utils/videoFeedStore.js';
import { useDetectionSocket } from '../../utils/detectionApi.js';
import { useLiveEfficiency } from '../../hooks/useLiveEfficiency.js';
import { useLiveVehicleCounts } from '../../hooks/useLiveVehicleCounts.js';
import { useLiveEventLog } from '../../hooks/useLiveEventLog.js';
import { useLiveSignalTiming } from '../../hooks/useLiveSignalTiming.js';
import { estimateAvgWait } from '../../utils/vehicleDensity.js';
import GlassCard from '../../components/ui/GlassCard.jsx';
import Icon, { EmojiText } from '../../components/ui/Icon.jsx';
import Footer from '../../components/Footer.jsx';

const LANE_DIRS = ['North', 'South', 'East', 'West'];

// Same solid map-pin glyph used as the City Map page's nav logo.
function MapPinIcon({ size = 20 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 20 20" fill="none" className="shrink-0">
      <path
        d="M10 18.5C10 18.5 16.5 12.4 16.5 7.8C16.5 4.05 13.59 1.5 10 1.5C6.41 1.5 3.5 4.05 3.5 7.8C3.5 12.4 10 18.5 10 18.5Z"
        fill="white"
      />
      <circle cx="10" cy="7.7" r="2.5" fill="#8000ff" />
    </svg>
  );
}

export default function Overview() {
  const navigate = useNavigate();
  const { signals, emergency, signalPhaseIndex } = useTrafficData({ forceMode: 'live' });

  // Recent Events reads off the exact same shared event log Live Monitor's
  // Event Log card shows (see hooks/useLiveEventLog.js) so both pages
  // always list the same detections.
  const eventLog = useLiveEventLog();

  // Live Vehicles + Efficiency read off the exact same shared sources as
  // Live Monitor's System Status card (see hooks/useLiveVehicleCounts.js
  // and hooks/useLiveEfficiency.js) so both pages always show the same
  // numbers instead of each computing its own.
  const detectionFeeds = useVideoFeeds();
  const detectionSession = detectionFeeds.session;
  const detectionSnapshot = useDetectionSocket(detectionSession?.id);
  const detectionCameras = detectionSnapshot?.cameras || [];
  const laneVehicleCounts = useLiveVehicleCounts(detectionCameras, detectionSession?.id);
  const liveVehiclesTotal = laneVehicleCounts.reduce((a, b) => a + b, 0);
  const efficiency = useLiveEfficiency();

  // Avg Wait: same real-model estimate as Live Monitor's System Status card
  // (see hooks/useLiveSignalTiming.js for greenTimes and
  // utils/vehicleDensity.js's estimateAvgWait, a port of the backend's
  // estimate_avg_wait) so both pages always show the same number.
  const { greenTimes } = useLiveSignalTiming();
  const avgWait = estimateAvgWait(laneVehicleCounts, greenTimes);

  const quickStats = [
    { label: 'Live Vehicles',     value: liveVehiclesTotal,   unit: '',   color: 'var(--t-00f5ff, #00f5ff)', icon: '🚗' },
    { label: 'Efficiency',        value: `${efficiency}%`,    unit: '',   color: 'var(--t-00ff88, #00ff88)', icon: '⚡' },
    { label: 'Avg Wait Time',     value: `${avgWait}s`,   unit: '',   color: 'var(--t-ffcc00, #ffcc00)', icon: '⏱' },
    { label: 'Active Lane',       value: LANE_DIRS[signalPhaseIndex] || '—', unit: '', color: 'var(--t-c040ff, #c040ff)', icon: '🚦' },
  ];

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
              <rect x="1" y="1" width="7" height="7" rx="1.5" fill="white"/>
              <rect x="10" y="1" width="7" height="7" rx="1.5" fill="white" opacity="0.55"/>
              <rect x="1" y="10" width="7" height="7" rx="1.5" fill="white" opacity="0.55"/>
              <rect x="10" y="10" width="7" height="7" rx="1.5" fill="white"/>
            </svg>
          </div>
          <span className="text-lg font-bold text-white" style={{ fontFamily: "'Orbitron',monospace" }}>URBAN EYE</span>
        </div>
        <div className="flex items-center gap-2">
          {[{ label: 'Home', path: '/home' }, { label: 'Overview', path: '/live/overview' }, { label: 'Monitor', path: '/live/monitor' }, { label: 'City Map', path: '/live/map' }, { label: 'Helmet AI', path: '/live/helmet' }, { label: 'SDG', path: '/live/sdg' }, { label: 'Analytics', path: '/live/analytics' }, ...(isHQ(getSession()) ? [{ label: 'HQ Centers', path: '/live/centers' }] : []), { label: 'Logout', path: '/' }].map(({ label, path }) => (
            <button key={path} onClick={() => { if (label === 'Logout' || label === 'Home') stopLiveDetection(); if (label === 'Logout') localStorage.removeItem('urbaneye_session'); navigate(path); }}
              className={`relative overflow-hidden text-xs font-mono px-3 py-1.5 rounded-lg transition-colors${label === 'Logout' ? ' nav-btn-logout' : ' nav-btn'}${path === '/live/overview' ? ' nav-btn-active' : ''}`}
              style={label === 'Logout'
                ? { color: '#ffffff', background: 'linear-gradient(135deg,#cc0022,#ff4444)' }
                : { color: path === '/live/overview' ? '#ffffff' : 'var(--t-9ca3af, #9ca3af)' }}>
              <span className="relative z-10">{label}</span>
            </button>
          ))}
        </div>
      </motion.nav>

      <div className="relative z-10 flex-1 px-6 py-8 max-w-6xl mx-auto w-full">
        {/* Header */}
        <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="mb-8">
          <h1 className="text-2xl font-black text-white" style={{ fontFamily: "'Orbitron',monospace" }}>Command Overview</h1>
          <p className="text-xs font-mono text-gray-600 mt-1">Urban Eye Node-1 — Real-time summary</p>
        </motion.div>

        {/* Emergency banner */}
        {emergency?.active && (
          <motion.div initial={{ opacity: 0, y: -10 }} animate={{ opacity: 1, y: 0 }}
            className="mb-6 rounded-xl px-4 py-3 flex items-center gap-3"
            style={{ background: 'rgba(255,40,40,0.1)', border: '1px solid rgba(255,40,40,0.35)' }}
          >
            <motion.span animate={{ scale: [1,1.3,1] }} transition={{ duration: 0.5, repeat: Infinity }} className="text-xl"><Icon emoji="🚨" /></motion.span>
            <div>
              <div className="text-sm font-bold font-mono text-red-400">EMERGENCY OVERRIDE ACTIVE</div>
              <div className="text-xs font-mono text-gray-500"><EmojiText text={emergency.type} /> on {emergency.laneDir} Lane — corridor open</div>
            </div>
            <button onClick={() => navigate('/live/monitor')} className="ml-auto text-xs font-mono text-blue-400 hover:text-blue-300">View Live →</button>
          </motion.div>
        )}

        {/* Quick stats */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-8">
          {quickStats.map((stat, i) => (
            <GlassCard key={i} delay={i * 0.08}>
              <div className="p-4">
                <div className={`text-lg mb-2${stat.label === 'Avg Wait Time' ? ' wait-time-icon' : ''}`}><span style={{ color: stat.color }}><EmojiText text={stat.icon} /></span></div>
                <motion.div key={stat.value} initial={{ opacity: 0, y: -5 }} animate={{ opacity: 1, y: 0 }}
                  className="text-2xl font-bold font-mono" style={{ color: stat.color }}>
                  {stat.value}
                </motion.div>
                <div className="text-xs font-mono text-gray-600 ov-card-dim mt-1">{stat.label}</div>
              </div>
            </GlassCard>
          ))}
        </div>

        <div className="grid md:grid-cols-2 gap-4 mb-6">
          {/* Signal status */}
          <GlassCard delay={0.2} glowColor="rgba(0,100,255,0.15)">
            <div className="p-5 h-full flex flex-col">
              <div className="flex items-center gap-2 mb-4">
                <div className="w-1 h-4 rounded-full bg-blue-400" />
                <h2 className="text-xs font-mono text-gray-400 uppercase tracking-widest">Signal Status</h2>
              </div>
              <div className="grid grid-cols-2 grid-rows-2 gap-2 flex-1">
                {signals.map((sig) => {
                  const vehicleCount = laneVehicleCounts[sig.id] ?? sig.vehicleCount;
                  return (
                    <div key={sig.id} className="flex flex-col justify-center gap-1 p-2 rounded-lg w-full h-full"
                      style={{ background: 'var(--chip-bg, rgba(255,255,255,0.03))', border: '1px solid var(--line, rgba(255,255,255,0.07))' }}>
                      <div className="flex items-center gap-2">
                        <div className="w-2 h-2 rounded-full shrink-0"
                          style={{ background: sig.state === 'green' ? 'var(--t-00ff88, #00ff88)' : sig.state === 'yellow' ? 'var(--t-ffcc00, #ffcc00)' : 'var(--t-ff3344, #ff3344)',
                            boxShadow: sig.isActive ? '0 0 6px #00ff88' : 'none' }} />
                        <span className="text-xs font-mono text-gray-400">{sig.name}</span>
                      </div>
                      <div className="flex items-baseline gap-1.5">
                        <motion.span key={vehicleCount} initial={{ opacity: 0.6 }} animate={{ opacity: 1 }}
                          className="text-2xl font-bold font-mono inline-block text-right" style={{ color: 'var(--t-9ca3af, #9ca3af)', minWidth: '3ch' }}>{vehicleCount}</motion.span>
                        <span className="text-xs font-mono text-gray-500">vehicles</span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </GlassCard>

          {/* Recent events */}
          <GlassCard delay={0.3} glowColor="rgba(0,255,80,0.1)">
            <div className="p-5">
              <div className="flex items-center justify-between mb-4">
                <div className="flex items-center gap-2">
                  <div className="w-1 h-4 rounded-full bg-green-400" />
                  <h2 className="text-xs font-mono text-gray-400 uppercase tracking-widest">Recent Events</h2>
                </div>
                <button onClick={() => navigate('/live/analytics', { state: { scrollToBottom: true } })} className="text-xs font-mono text-blue-500 hover:text-blue-400">See all →</button>
              </div>
              <div className="flex flex-col gap-1.5 max-h-44 overflow-y-auto">
                {eventLog.filter(ev => !/^Phase \d+ activated/.test(ev.msg)).slice(0, 8).map((ev) => (
                  <div key={ev.id} className="flex items-start gap-2 text-xs font-mono">
                    <span style={{ color: ev.type === 'emergency' ? 'var(--t-ff4444, #ff4444)' : ev.type === 'success' ? 'var(--t-00ff88, #00ff88)' : 'var(--t-334, #334)' }}>
                      {ev.type === 'emergency' ? <Icon emoji="🚨" /> : ev.type === 'success' ? <Icon emoji="✅" /> : '›'}
                    </span>
                    <span className="text-gray-700 ov-card-dim shrink-0">{ev.time}</span>
                    <span style={{ color: ev.type === 'emergency' ? 'var(--t-ff8888, #ff8888)' : ev.type === 'success' ? 'var(--t-88ffcc, #88ffcc)' : 'var(--t-445, #445)' }}><EmojiText text={ev.msg} /></span>
                  </div>
                ))}
              </div>
            </div>
          </GlassCard>
        </div>

        {/* Quick nav cards */}
        <div className="grid md:grid-cols-2 gap-4">
          {[
            { title: 'City Map', desc: 'Live junction map, green-wave routing, vehicle tracking', icon: 'citymap', path: '/live/map', color: 'var(--t-00f5ff, #00f5ff)', grad: 'linear-gradient(135deg,#0050ff,#8000ff)' },
            { title: 'Analytics',    desc: 'Historical data, peak hours, performance trends',    icon: 'analytics', path: '/live/analytics', color: 'var(--t-c040ff, #c040ff)', grad: 'linear-gradient(135deg,#0050ff,#8000ff)' },
          ].map((card, i) => (
            <motion.div key={i} whileHover={{ y: -4, scale: 1.01 }} whileTap={{ scale: 0.98 }}
              onClick={() => navigate(card.path)} className="rounded-2xl p-6 cursor-pointer"
              style={{ background: 'var(--card-bg, rgba(8,8,24,0.8))', border: '1px solid rgba(255,255,255,0.07)' }}
            >
              <div className="flex items-center gap-4">
                <div className="w-12 h-12 rounded-xl flex items-center justify-center shrink-0" style={{ background: card.grad }}>
                  {card.icon === 'analytics' ? (
                    <svg width="20" height="20" viewBox="0 0 18 18" fill="none">
                      <rect x="1.5" y="9"  width="3.5" height="7.5" rx="1" fill="white"/>
                      <rect x="7.25" y="4" width="3.5" height="12.5" rx="1" fill="white"/>
                      <rect x="13" y="0.5" width="3.5" height="16" rx="1" fill="white"/>
                    </svg>
                  ) : (
                    <MapPinIcon size={20} />
                  )}
                </div>
                <div>
                  <div className="text-sm font-bold font-mono" style={{ color: card.color }}>{card.title}</div>
                  <div className="text-xs font-mono text-gray-600 ov-card-dim mt-0.5">{card.desc}</div>
                </div>
                <span className="ml-auto text-gray-700 font-mono text-lg">→</span>
              </div>
            </motion.div>
          ))}
        </div>
      </div>

      <Footer />
    </div>
  );
}
