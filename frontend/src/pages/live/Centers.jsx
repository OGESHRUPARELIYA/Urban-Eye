import { motion } from 'framer-motion';
import { useNavigate } from 'react-router-dom';
import GlassCard from '../../components/ui/GlassCard.jsx';
import { useTrafficData } from '../../hooks/useTrafficData.js';
import { CENTERS } from '../../config.js';
import { getSession, isHQ, setActiveCenter, logout } from '../../utils/auth.js';
import { stopLiveDetection } from '../../utils/videoFeedStore.js';
import Icon, { EmojiText } from '../../components/ui/Icon.jsx';
import Footer from '../../components/Footer.jsx';

const LANE_DIRS = ['North', 'South', 'East', 'West'];

/**
 * HQ COMMAND — main center that monitors ALL Urban Eye centers.
 * Only the 'hq' role can open this page. Clicking a center switches the
 * whole app (Monitor / Map / controls) to that center's live data.
 */
export default function Centers() {
  const navigate = useNavigate();
  const session = getSession();
  const { centers, connection, centerId } = useTrafficData({ forceMode: 'live' });

  if (!isHQ(session)) {
    // non-HQ users get bounced to their own center's home
    navigate('/home');
    return null;
  }

  const openCenter = (cid) => {
    setActiveCenter(cid);
    navigate('/live/monitor');
  };

  const totals = centers
    ? Object.values(centers).reduce(
        (acc, c) => ({
          vehicles: acc.vehicles + (c.totalVehicles || 0),
          emergencies: acc.emergencies + (c.emergency?.active ? 1 : 0),
          corridors: acc.corridors + (c.corridor?.active ? 1 : 0),
          dispatches: acc.dispatches + (c.dispatches?.length || 0),
        }),
        { vehicles: 0, emergencies: 0, corridors: 0, dispatches: 0 })
    : { vehicles: 0, emergencies: 0, corridors: 0, dispatches: 0 };

  return (
    <div className="min-h-screen flex flex-col" style={{ background: 'var(--page-bg, #04040f)', fontFamily: "'Space Mono',monospace" }}>

      {/* Nav */}
      <motion.nav initial={false}
        className="relative z-10 flex items-center justify-between px-8 py-4">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-[7px] flex items-center justify-center"
            style={{ background: 'linear-gradient(135deg,#0050ff,#8000ff)', boxShadow: '0 0 20px rgba(0,80,255,0.4)' }}>
            <span className="text-sm font-black" style={{ color: '#ffffff' }}>HQ</span>
          </div>
          <span className="text-lg font-bold text-white" style={{ fontFamily: "'Orbitron',monospace" }}>URBAN EYE</span>
        </div>
        <div className="flex items-center gap-2">
          {[{ label: 'Home', path: '/home' }, { label: 'Overview', path: '/live/overview' }, { label: 'Monitor', path: '/live/monitor' },
            { label: 'City Map', path: '/live/map' }, { label: 'Helmet AI', path: '/live/helmet' }, { label: 'SDG', path: '/live/sdg' }, { label: 'Analytics', path: '/live/analytics' },
            { label: 'HQ Centers', path: '/live/centers' }].map(({ label, path }) => (
            <button key={path} onClick={() => { if (label === 'Home') stopLiveDetection(); navigate(path); }}
              className={`relative overflow-hidden text-xs font-mono px-3 py-1.5 rounded-lg transition-colors nav-btn${path === '/live/centers' ? ' nav-btn-active' : ''}`}
              style={{ color: path === '/live/centers' ? '#ffffff' : 'var(--t-9ca3af, #9ca3af)' }}>
              <span className="relative z-10">{label}</span>
            </button>
          ))}
          <button onClick={() => { stopLiveDetection(); logout(); navigate('/'); }}
            className="text-xs font-mono px-3 py-1.5 rounded-lg transition-colors nav-btn-logout"
            style={{ color: '#ffffff', background: 'linear-gradient(135deg,#cc0022,#ff4444)' }}>
            Logout
          </button>
        </div>
      </motion.nav>

      <div className="relative z-10 flex-1 px-6 py-8 max-w-6xl mx-auto w-full">
        <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="mb-6 flex items-center justify-between">
          <div>
            <h1 className="text-2xl font-black text-white" style={{ fontFamily: "'Orbitron',monospace" }}>HQ Command — All Centers</h1>
            <p className="text-xs font-mono text-gray-600 mt-1">City-wide overview · click a center to take control of it</p>
          </div>
          <span className="text-xs font-mono flex items-center gap-1.5" style={{ color: connection === 'live' ? 'var(--t-00ff88, #00ff88)' : connection === 'empty' ? 'var(--t-556677, #556677)' : 'var(--t-ffcc00, #ffcc00)' }}>
            <motion.span
              animate={{ opacity: [1, 0.3, 1] }}
              transition={{ duration: 2, repeat: Infinity }}
              className="w-2 h-2 rounded-full"
              style={{ background: connection === 'live' ? 'var(--t-00ff88, #00ff88)' : connection === 'empty' ? 'var(--t-556677, #556677)' : 'var(--t-ffcc00, #ffcc00)' }}
            />
            {connection === 'live' ? 'ALL CENTERS LIVE' : connection === 'empty' ? 'NO DATA' : 'CONNECTING…'}
          </span>
        </motion.div>

        {/* City totals */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-8">
          {[
            { label: 'City Vehicles Live', value: totals.vehicles, color: 'var(--t-00f5ff, #00f5ff)', icon: '🚗' },
            { label: 'Active Emergencies', value: totals.emergencies, color: 'var(--t-ff4444, #ff4444)', icon: '🚨' },
            { label: 'Open Corridors', value: totals.corridors, color: 'var(--t-ff8040, #ff8040)', icon: '🚑' },
            { label: 'Units Dispatched', value: totals.dispatches, color: 'var(--t-ffcc00, #ffcc00)', icon: '📡' },
          ].map((s, i) => (
            <GlassCard key={i} delay={i * 0.06}>
              <div className="p-4">
                <div className="text-lg mb-1"><span style={{ color: s.color }}><EmojiText text={s.icon} /></span></div>
                <motion.div key={s.value} initial={{ opacity: 0.6 }} animate={{ opacity: 1 }}
                  className="text-2xl font-bold font-mono" style={{ color: s.color }}>{s.value}</motion.div>
                <div className="text-xs font-mono text-gray-600 mt-1">{s.label}</div>
              </div>
            </GlassCard>
          ))}
        </div>

        {/* Center cards */}
        <div className="grid md:grid-cols-2 gap-4">
          {CENTERS.map((c, i) => {
            const data = centers?.[c.id];
            const em = data?.emergency?.active;
            const cor = data?.corridor?.active;
            const alert = em || cor;
            return (
              <motion.div key={c.id}
                initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.1 + i * 0.07 }}
                whileHover={{ y: -4, scale: 1.01 }} whileTap={{ scale: 0.98 }}
                onClick={() => openCenter(c.id)}
                className="rounded-2xl p-5 cursor-pointer relative overflow-hidden"
                style={{
                  background: 'var(--card-bg, rgba(8,8,24,0.8))',
                  border: `1px solid ${alert ? 'rgba(255,60,60,0.4)' : centerId === c.id ? 'rgba(0,245,255,0.3)' : 'var(--line, rgba(255,255,255,0.07))'}`,
                  boxShadow: alert ? '0 0 25px rgba(255,40,40,0.15)' : 'none',
                }}>
                {alert && (
                  <motion.div animate={{ opacity: [0.15, 0.35, 0.15] }} transition={{ duration: 1, repeat: Infinity }}
                    className="absolute inset-0 pointer-events-none"
                    style={{ background: 'radial-gradient(circle at top right, rgba(255,40,40,0.25), transparent 60%)' }} />
                )}
                <div className="flex items-start justify-between mb-3">
                  <div>
                    <div className="text-sm font-bold font-mono text-white">{c.name}</div>
                    <div className="text-xs font-mono text-gray-600">{c.area} area · {c.id}</div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    {em && <span className="text-xs font-mono text-red-400 animate-pulse"><Icon emoji="🚨" /> EMRG</span>}
                    {cor && <span className="text-xs font-mono text-orange-400"><Icon emoji="🚑" /> CORRIDOR</span>}
                    {!alert && <span className="text-xs font-mono text-green-500">● NORMAL</span>}
                  </div>
                </div>

                {data ? (
                  <div className="grid grid-cols-4 gap-2 text-center">
                    {[
                      { v: data.totalVehicles, l: 'vehicles', c: 'var(--t-00f5ff, #00f5ff)' },
                      { v: `${data.efficiency}%`, l: 'efficiency', c: 'var(--t-00ff88, #00ff88)' },
                      { v: `${data.avgWaitTime}s`, l: 'avg wait', c: 'var(--t-ffcc00, #ffcc00)' },
                      { v: LANE_DIRS[data.signalPhaseIndex ?? 0] || '—', l: 'lane', c: 'var(--t-c040ff, #c040ff)' },
                    ].map((x, xi) => (
                      <div key={xi} className="rounded-lg py-2" style={{ background: 'var(--chip-bg, rgba(255,255,255,0.03))' }}>
                        <motion.div key={x.v} initial={{ opacity: 0.6 }} animate={{ opacity: 1 }}
                          className="text-sm font-bold font-mono" style={{ color: x.c }}>{x.v}</motion.div>
                        <div className="text-xs font-mono text-gray-700" style={{ fontSize: '9px' }}>{x.l}</div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="text-xs font-mono text-gray-700 text-center py-3">waiting for backend…</div>
                )}

                <div className="mt-3 text-xs font-mono text-blue-500 text-right">take control →</div>
              </motion.div>
            );
          })}
        </div>
      </div>
      <Footer />
    </div>
  );
}
