import { motion } from 'framer-motion';
import { useNavigate } from 'react-router-dom';
import {
  AreaChart, Area, BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, Cell,
} from 'recharts';
import GlassCard from '../../components/ui/GlassCard.jsx';
import { useAirQuality, aqiMeta } from '../../hooks/useAirQuality.js';
import { useLiveSustainability } from '../../hooks/useLiveSustainability.js';
import { CENTERS, CENTER_LOCATIONS, NODE_LOCATION } from '../../config.js';
import { getSession, logout, isHQ } from '../../utils/auth.js';
import { stopLiveDetection } from '../../utils/videoFeedStore.js';
import { useTheme } from '../../theme.js';
import { getGraphPalette } from '../../utils/graphPalette.js';
import Icon, { EmojiText } from '../../components/ui/Icon.jsx';
import Footer from '../../components/Footer.jsx';

const LANE_DIRS = ['North', 'South', 'East', 'West'];

/**
 * Simple solid-black sprout glyph for the SDG page nav logo — used instead
 * of the 🌱 emoji so the icon renders as a clean, fully-black shape in the
 * box regardless of platform emoji styling.
 */
function SproutIcon({ size = 18 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 20 20" fill="none" className="shrink-0">
      <path d="M10 18V10" stroke="white" strokeWidth="1.6" strokeLinecap="round" />
      <path
        d="M10 10C10 10 3.5 10 3.5 3.5C10 3.5 10 10 10 10Z"
        fill="white"
      />
      <path
        d="M10 7.5C10 7.5 16.5 7.5 16.5 2.5C10.5 2.5 10 7.5 10 7.5Z"
        fill="white"
      />
    </svg>
  );
}

const SDGS = [
  { n: 3,  title: 'Good Health & Well-being', desc: 'Faster ambulance corridors save lives; less idling means cleaner air at junctions.', color: 'var(--t-4c9f38, #4C9F38)' },
  { n: 9,  title: 'Industry & Innovation',    desc: 'AI + computer vision infrastructure modernizing city traffic management.', color: 'var(--t-f36d25, #F36D25)' },
  { n: 11, title: 'Sustainable Cities',       desc: 'Adaptive signals reduce congestion and make urban mobility efficient.', color: 'var(--t-f99d26, #F99D26)' },
  { n: 13, title: 'Climate Action',           desc: 'Every litre of fuel not burned idling directly cuts CO₂ emissions.', color: 'var(--t-3f7e44, #3F7E44)' },
];

const fmt = (n, d = 1) => Number(n || 0).toLocaleString(undefined, { maximumFractionDigits: d });

export default function Sustainability() {
  const navigate = useNavigate();

  // ── Real sustainability savings — persistent singleton engine ────────────
  // Own detection websocket + own accumulator, running independently of this
  // component (see hooks/useLiveSustainability.js) so navigating away from
  // and back to this page does NOT reset the running totals to zero.
  const { fuelSavedL, co2SavedKg, timeSavedH, perLane, trend, connection } = useLiveSustainability();

  const centerId = localStorage.getItem('urbaneye_active_center') || 'node1';

  // resolve the currently active center to a real junction name + coordinates
  // (same pattern as the City Map page) — AQI is fetched for this location
  const activeCenterMeta = CENTERS.find(c => c.id === centerId);
  const activeCenterLoc = CENTER_LOCATIONS[centerId];
  const activeNode = activeCenterMeta && activeCenterLoc
    ? { lat: activeCenterLoc.lat, lng: activeCenterLoc.lng, name: activeCenterMeta.name }
    : NODE_LOCATION;

  const { aqi, status: aqiStatus } = useAirQuality(activeNode.lat, activeNode.lng);
  const [theme] = useTheme();
  const axisStroke = theme === 'feldera' ? '#334' : '#9ca3af';
  // Chart accent colors — same neon set on dark, a muted/darker variant on
  // Feldera light mode (see utils/graphPalette.js), same as the Live
  // Analytics page, so the CO₂ and per-lane charts read comfortably against
  // the light background instead of full-brightness neon looking washed out.
  const gp = getGraphPalette(theme);

  const city = { fuel: fuelSavedL, co2: co2SavedKg, time: timeSavedH };

  const trees = city.co2 / 21;           // 1 tree absorbs ~21 kg CO2 / year
  const km = city.fuel * 14;             // ~14 km per litre average two/four-wheeler mix

  // Economic impact — converts fuel/time savings into ₹ using local reference
  // rates. These are editable assumptions, not live prices, so they're
  // labelled under the card for transparency.
  const FUEL_PRICE_PER_L = 96;   // ₹/litre, avg petrol price — Vadodara
  const WAGE_PER_HOUR = 150;     // ₹/hour, avg commuter time-value reference
  const fuelSavingsINR = city.fuel * FUEL_PRICE_PER_L;
  const timeSavingsINR = city.time * WAGE_PER_HOUR;

  // per-lane CO₂ (real, from the active junction's 4 cameras) — Live mode
  // has one active junction, not the multi-node HQ sim, so this replaces the
  // sim's "per center" breakdown with the real North/South/East/West split.
  const perCenter = LANE_DIRS.map((name, i) => ({
    name,
    co2: Number((perLane?.[i]?.co2SavedKg || 0).toFixed(3)),
  }));

  const navItems = [
    { label: 'Home', path: '/home' }, { label: 'Overview', path: '/live/overview' }, { label: 'Monitor', path: '/live/monitor' },
    { label: 'City Map', path: '/live/map' }, { label: 'Helmet AI', path: '/live/helmet' },
    { label: 'SDG', path: '/live/sdg' }, { label: 'Analytics', path: '/live/analytics' },
    ...(isHQ(getSession()) ? [{ label: 'HQ Centers', path: '/live/centers' }] : []),
  ];

  return (
    <div className="min-h-screen flex flex-col" style={{ background: 'var(--page-bg, #04040f)', fontFamily: "'Space Mono',monospace" }}>

      {/* Nav */}
      <motion.nav initial={false}
        className="relative z-10 flex items-center justify-between px-8 py-4">
        <div className="flex items-center gap-3 cursor-pointer" onClick={() => navigate('/live/overview')}>
          <div className="w-9 h-9 rounded-[7px] flex items-center justify-center"
            style={{ background: 'linear-gradient(135deg,#0050ff,#8000ff)', boxShadow: '0 0 20px rgba(0,80,255,0.4)' }}>
            <SproutIcon size={18} />
          </div>
          <span className="text-lg font-bold text-white" style={{ fontFamily: "'Orbitron',monospace" }}>URBAN EYE</span>
        </div>
        <div className="flex items-center gap-2">
          {navItems.map(({ label, path }) => (
            <button key={path} onClick={() => { if (label === 'Home') stopLiveDetection(); navigate(path); }}
              className={`relative overflow-hidden text-xs font-mono px-3 py-1.5 rounded-lg transition-colors nav-btn${path === '/live/sdg' ? ' nav-btn-active' : ''}`}
              style={{ color: path === '/live/sdg' ? '#ffffff' : 'var(--t-9ca3af, #9ca3af)' }}>
              <span className="relative z-10">{label}</span>
            </button>
          ))}
          <button onClick={() => { stopLiveDetection(); logout(); navigate('/'); }}
            className="text-xs font-mono px-3 py-1.5 rounded-lg transition-colors nav-btn-logout"
            style={{ color: '#ffffff', background: 'linear-gradient(135deg,#cc0022,#ff4444)' }}>Logout</button>
        </div>
      </motion.nav>

      <div className="relative z-10 flex-1 px-6 py-8 max-w-6xl mx-auto w-full">
        <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="mb-6">
          <h1 className="text-2xl font-black text-white" style={{ fontFamily: "'Orbitron',monospace" }}><Icon emoji="🌍" /> Sustainability Impact — SDG Dashboard</h1>
          <p className="text-xs font-mono text-gray-400 mt-1">
            Measuring every litre of fuel and kg of CO₂ saved
            {connection === 'empty' && <span className="text-gray-600"> · no active camera session</span>}
            {connection === 'connecting' && <span className="text-yellow-600"> · connecting…</span>}
          </p>
        </motion.div>

        {/* Impact totals */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-6">
          {[
            { icon: '💨', value: `${fmt(city.co2, 2)} kg`, label: 'CO₂ emissions avoided', color: 'var(--t-00ff88, #00ff88)' },
            { icon: '⛽', value: `${fmt(city.fuel, 2)} L`, label: 'Fuel saved from idling', color: 'var(--t-00f5ff, #00f5ff)' },
            { icon: '⏱', value: `${fmt(city.time, 2)} h`, label: 'Commuter hours saved', color: 'var(--t-ffcc00, #ffcc00)', iconClass: 'commuter-hours-icon' },
            { icon: '🌳', value: fmt(trees, 2), label: 'Tree-years equivalent', color: 'var(--t-88ff44, #88ff44)' },
          ].map((s, i) => (
            <GlassCard key={i} delay={i * 0.07} glowColor={`color-mix(in srgb, ${s.color} 20%, transparent)`}>
              <div className="p-4">
                <div className={`text-lg mb-1 ${s.iconClass || ''}`}><span style={{ color: s.color }}><EmojiText text={s.icon} /></span></div>
                <motion.div key={s.value} initial={{ opacity: 0.6 }} animate={{ opacity: 1 }}
                  className="text-xl font-bold font-mono" style={{ color: s.color }}>{s.value}</motion.div>
                <div className="text-xs font-mono text-gray-400 mt-1">{s.label}</div>
              </div>
            </GlassCard>
          ))}
        </div>

        <div className="grid md:grid-cols-2 gap-4 mb-6">
          {/* CO2 trend */}
          <GlassCard delay={0.2} glowColor="rgba(0,255,136,0.15)">
            <div className="p-5">
              <div className="flex items-center gap-2 mb-3">
                <div className="w-1 h-4 rounded-full bg-green-400" />
                <h2 className="text-xs font-mono text-gray-400 uppercase tracking-widest">CO₂ Saved per Cycle (g)</h2>
              </div>
              <div style={{ height: 190 }}>
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={trend}>
                    <defs>
                      <linearGradient id="co2g" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor={gp.green} stopOpacity={0.5} />
                        <stop offset="100%" stopColor={gp.green} stopOpacity={0} />
                      </linearGradient>
                    </defs>
                    <XAxis dataKey="time" stroke={axisStroke} fontSize={9} fontFamily="monospace" />
                    <YAxis stroke={axisStroke} fontSize={9} fontFamily="monospace" />
                    <Tooltip contentStyle={{ background: 'var(--panel-bg, #0a0a20)', border: '1px solid rgba(0,255,136,0.3)', borderRadius: 8, fontFamily: 'monospace', fontSize: 11 }} />
                    <Area type="monotone" dataKey="saved" stroke={gp.green} strokeWidth={2} fill="url(#co2g)" />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </div>
          </GlassCard>

          {/* Per-center CO2 */}
          <GlassCard delay={0.28} glowColor="rgba(0,245,255,0.15)">
            <div className="p-5">
              <div className="flex items-center gap-2 mb-3">
                <div className="w-1 h-4 rounded-full bg-cyan-400" />
                <h2 className="text-xs font-mono text-gray-400 uppercase tracking-widest">CO₂ Saved by Lane (kg)</h2>
              </div>
              <div style={{ height: 190 }}>
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={perCenter}>
                    <XAxis dataKey="name" stroke={axisStroke} fontSize={9} fontFamily="monospace" />
                    <YAxis stroke={axisStroke} fontSize={9} fontFamily="monospace" />
                    <Tooltip cursor={false} contentStyle={{ background: 'var(--panel-bg, #0a0a20)', border: '1px solid rgba(0,245,255,0.3)', borderRadius: 8, fontFamily: 'monospace', fontSize: 11 }} />
                    <Bar dataKey="co2" radius={[6, 6, 0, 0]}>
                      {perCenter.map((_, i) => (
                        <Cell key={i} fill={gp.laneColors[i % 4]} />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          </GlassCard>

          {/* Air Quality Index — active junction */}
          <GlassCard delay={0.32} glowColor={`color-mix(in srgb, ${aqiMeta(aqi?.aqi).color} 20%, transparent)`}>
            <div className="p-5">
              <div className="flex items-center justify-between mb-3">
                <div className="flex items-center gap-2">
                  <div className="w-1 h-4 rounded-full" style={{ background: aqiMeta(aqi?.aqi).color }} />
                  <h2 className="text-xs font-mono text-gray-400 uppercase tracking-widest">Air Quality — {activeNode.name}</h2>
                </div>
                {aqiStatus === 'ok' && (
                  <span className="text-xs font-mono font-bold" style={{ color: aqiMeta(aqi?.aqi).color }}>
                    {aqiMeta(aqi?.aqi).label}
                  </span>
                )}
              </div>

              {aqiStatus === 'loading' && (
                <div className="text-xs font-mono text-gray-700 text-center py-3">Fetching air quality…</div>
              )}
              {aqiStatus === 'error' && (
                <div className="text-xs font-mono text-yellow-600 text-center py-3">air quality feed unavailable</div>
              )}
              {aqi && (
                <div className="grid grid-cols-2 gap-4">
                  {[
                    { label: 'AQI',      value: aqi.aqi, unit: '', color: aqiMeta(aqi.aqi).color },
                    { label: 'Visibility',  value: aqi.visibilityPct ?? '—', unit: aqi.visibilityPct != null ? '%' : '', color: 'var(--t-00f5ff, #00f5ff)' },
                  ].map((m, i) => (
                    <div key={i} className="rounded-xl p-3" style={{ background: 'var(--chip-bg, rgba(255,255,255,0.03))', border: '1px solid var(--line, rgba(255,255,255,0.07))' }}>
                      <motion.div key={m.value} initial={{ opacity: 0.6 }} animate={{ opacity: 1 }}
                        className="text-xl font-bold font-mono" style={{ color: m.color }}>
                        {m.value}<span className="text-xs ml-1 font-normal text-gray-600">{m.unit}</span>
                      </motion.div>
                      <div className="text-xs font-mono text-gray-400 mt-1">{m.label}</div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </GlassCard>

          {/* Economic Impact */}
          <GlassCard delay={0.36} glowColor="rgba(255,204,0,0.15)">
            <div className="p-5">
              <div className="flex items-center gap-2 mb-3">
                <div className="w-1 h-4 rounded-full" style={{ background: 'var(--t-ffcc00, #ffcc00)' }} />
                <h2 className="text-xs font-mono text-gray-400 uppercase tracking-widest">Economic Impact</h2>
              </div>
              <div className="grid grid-cols-2 gap-4">
                {[
                  { label: 'Fuel Cost Saved',     value: `₹${fmt(fuelSavingsINR, 0)}`, color: 'var(--t-00ff88, #00ff88)' },
                  { label: 'Commuter Value Saved', value: `₹${fmt(timeSavingsINR, 0)}`, color: 'var(--t-ffcc00, #ffcc00)' },
                ].map((m, i) => (
                  <div key={i} className="rounded-xl p-3" style={{ background: 'var(--chip-bg, rgba(255,255,255,0.03))', border: '1px solid var(--line, rgba(255,255,255,0.07))' }}>
                    <div className="text-xl font-bold font-mono" style={{ color: m.color }}>{m.value}</div>
                    <div className="text-xs font-mono text-gray-400 mt-1">{m.label}</div>
                  </div>
                ))}
              </div>
              <div className="text-xs font-mono text-gray-700 mt-2" style={{ fontSize: '9px' }}>
                assumes ₹{FUEL_PRICE_PER_L}/L fuel · ₹{WAGE_PER_HOUR}/hr commuter time value
              </div>
            </div>
          </GlassCard>
        </div>

        {/* SDG alignment */}
        <div className="text-xs font-mono text-gray-600 uppercase tracking-widest text-center mb-4">— UN Sustainable Development Goals —</div>
        <div className="grid md:grid-cols-4 gap-3 mb-6">
          {SDGS.map((g, i) => (
            <motion.div key={g.n} initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.3 + i * 0.08 }}
              className="rounded-2xl p-4"
              style={{ background: 'var(--card-bg, rgba(8,8,24,0.8))', border: `1px solid color-mix(in srgb, ${g.color} 27%, transparent)` }}>
              <div className="w-10 h-10 rounded-lg flex items-center justify-center text-white font-black font-mono mb-2"
                style={{ background: g.color }}>{g.n}</div>
              <div className="text-xs font-bold font-mono text-white mb-1">{g.title}</div>
              <div className="text-xs font-mono text-gray-500 leading-relaxed" style={{ fontSize: '10px' }}>{g.desc}</div>
            </motion.div>
          ))}
        </div>

        <div className="text-center text-xs font-mono text-gray-700" style={{ fontSize: '10px' }}>
          Assumptions: 0.5 ml/s idle fuel burn per vehicle · 2.31 kg CO₂ per litre petrol · 21 kg CO₂ per tree-year · ≈{fmt(km, 0)} km of driving offset
        </div>
      </div>
      <Footer />
    </div>
  );
}
