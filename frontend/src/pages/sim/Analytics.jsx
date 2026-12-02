import { useState, useEffect, useCallback, useRef } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { motion } from 'framer-motion';
import {
  Bar, LineChart, Line, ComposedChart, XAxis, YAxis, Tooltip,
  ResponsiveContainer, Cell, AreaChart, Area, Legend,
} from 'recharts';
import GlassCard from '../../components/ui/GlassCard.jsx';
import { API_BASE, CENTERS } from '../../config.js';
import { getSession, getActiveCenter, logout, isHQ } from '../../utils/auth.js';
import { useTheme } from '../../theme.js';
import { useTrafficData } from '../../hooks/useTrafficData.js';
import { getGraphPalette } from '../../utils/graphPalette.js';
import Icon, { EmojiText } from '../../components/ui/Icon.jsx';
import Footer from '../../components/Footer.jsx';

const LANES = ['North', 'South', 'East', 'West'];
const RANGES = ['Today', 'Week', 'Month'];

// ── offline fallback so charts never go blank without the backend ────────────
function fallbackData(range) {
  const n = range === 'Today' ? 24 : range === 'Week' ? 7 : 30;
  const labels = range === 'Today'
    ? Array.from({ length: 24 }, (_, h) => `${String(h).padStart(2, '0')}:00`)
    : range === 'Week'
      ? ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
      : Array.from({ length: 30 }, (_, i) => `D-${29 - i}`);
  const series = labels.map((label, i) => {
    const shape = range === 'Today'
      ? Math.max(0.1, Math.sin((i - 4) / 24 * Math.PI * 2) * 0.5 + 0.5)
      : 0.6 + Math.random() * 0.4;
    const fixedWait = Math.round(48 + 18 * shape);
    return {
      label,
      vehicles: Math.round(450 * shape * (range === 'Today' ? 1 : 12)),
      aiWait: Math.round(fixedWait * (0.4 + 0.12 * shape)),
      fixedWait,
      efficiency: Math.round(96 - 13 * shape),
    };
  });
  const act = series.filter(p => p.vehicles > 0);
  const avgAi = Math.round(act.reduce((a, p) => a + p.aiWait, 0) / act.length);
  const avgFx = Math.round(act.reduce((a, p) => a + p.fixedWait, 0) / act.length);

  // synthetic incidents so the log + response-time trend aren't empty offline
  const TYPES = ['🚑 Ambulance', '🚒 Fire Truck', '🚓 Police'];
  const incidentCount = range === 'Today' ? 6 : range === 'Week' ? 12 : 20;
  const rand = (min, max) => Math.floor(Math.random() * (max - min + 1)) + min;
  const incidents = Array.from({ length: incidentCount }, (_, i) => {
    const daysAgo = range === 'Today' ? 0 : rand(0, range === 'Week' ? 6 : 29);
    const d = new Date(Date.now() - daysAgo * 86400000);
    return {
      time: `${String(rand(6, 22)).padStart(2, '0')}:${String(rand(0, 59)).padStart(2, '0')}`,
      date: d.toLocaleDateString(undefined, { day: '2-digit', month: 'short' }),
      type: TYPES[rand(0, 2)],
      lane: LANES[rand(0, 3)],
      duration: `${rand(10, 25)}s`,
      status: 'Cleared',
    };
  }).sort((a, b) => (a.date === b.date ? b.time.localeCompare(a.time) : 0));

  return {
    series,
    lanePerf: LANES.map((lane, i) => ({
      lane, avgWait: 9 + i * 2, vehiclesPerHr: 180 + i * 40,
      totalRange: (180 + i * 40) * (range === 'Today' ? 14 : range === 'Week' ? 98 : 420),
      score: 78 + i * 4,
    })),
    incidents,
    summary: {
      totalVehicles: act.reduce((a, p) => a + p.vehicles, 0),
      avgWait: avgAi,
      waitReduction: Math.round((1 - avgAi / avgFx) * 100),
      peakLabel: act.reduce((m, p) => p.vehicles > m.vehicles ? p : m, act[0]).label,
      emergencies: incidents.length,
      efficiency: 88,
    },
  };
}

function ChartTooltip({ active, payload, label }) {
  if (!active || !payload?.length) return null;
  return (
    <div className="rounded-lg px-3 py-2 text-xs font-mono"
      style={{ background: 'var(--panel-bg, #0a0a20)', border: '1px solid rgba(0,245,255,0.3)' }}>
      <div className="text-gray-400 mb-1">{label}</div>
      {payload.map((p, i) => (
        <div key={i} style={{ color: p.color }}>{p.name}: {Number(p.value).toLocaleString()}</div>
      ))}
    </div>
  );
}

function WaitFuelTooltip({ active, payload, label }) {
  if (!active || !payload?.length) return null;
  const reduction = payload.find(p => p.dataKey === 'reduction')?.value ?? 0;
  const fuelSaved = payload.find(p => p.dataKey === 'fuelSaved')?.value ?? 0;
  const baseline  = 45;
  const optimized = Math.round(baseline * (1 - reduction / 100));
  const fuelLitres = (fuelSaved * 1000).toFixed(0); // back to ml for display
  return (
    <div
      className="px-3 py-2.5 rounded-lg text-xs font-mono flex flex-col gap-1.5"
      style={{
        background: 'var(--overlay-bg, rgba(4,4,20,0.8))',
        border: '1px solid rgba(0,200,255,0.25)',
        boxShadow: '0 4px 20px rgba(0,0,0,0.5)',
        minWidth: '180px',
      }}
    >
      <div className="text-gray-500 border-b border-white/5 pb-1.5 mb-0.5">{label}</div>
      <div className="flex justify-between gap-4">
        <span className="text-gray-500">Baseline wait</span>
        <span className="text-gray-300">{baseline}s</span>
      </div>
      <div className="flex justify-between gap-4">
        <span className="text-gray-500">Optimized wait</span>
        <span className="text-cyan-400">~{optimized}s</span>
      </div>
      <div className="flex justify-between gap-4 pt-1.5 mt-0.5 border-t border-white/5 font-bold">
        <span className="text-gray-400">Time saved</span>
        <span style={{ color: 'var(--t-00ff88, #00ff88)' }}>{reduction}%</span>
      </div>
      <div className="flex justify-between gap-4 pt-1 border-t border-white/5 font-bold">
        <span className="text-gray-400"><Icon emoji="⛽" /> Fuel saved</span>
        <span style={{ color: 'var(--t-ffaa00, #ffaa00)' }}>{fuelLitres} ml</span>
      </div>
    </div>
  );
}

export default function Analytics() {
  const navigate = useNavigate();
  const location = useLocation();
  const [theme] = useTheme();
  const axisStroke = theme === 'feldera' ? '#334' : '#9ca3af';
  // Chart accent colors — same neon set on dark, a muted/darker variant on
  // Feldera light mode (see utils/graphPalette.js), matching Live Analytics'
  // theme-aware palette instead of hardcoded neon hexes that stayed bright
  // (and clashed) on the light theme.
  const gp = getGraphPalette(theme);
  const LANE_COLORS = gp.laneColors;
  const [range, setRange] = useState('Today');
  const [data, setData] = useState(null);
  const [live, setLive] = useState(false);
  const [loading, setLoading] = useState(true);
  const { waitingHistory, totalCountToday, avgWaitTime: liveAvgWait } = useTrafficData({ forceMode: 'simulation' });

  // Track a per-hour "base" so the current hour's chart count restarts near
  // zero at the top of each new hour instead of carrying the whole day's
  // cumulative total forward.
  const [hourAnchor, setHourAnchor] = useState(() => ({ hour: new Date().getHours(), base: totalCountToday }));
  useEffect(() => {
    const h = new Date().getHours();
    if (h !== hourAnchor.hour) setHourAnchor({ hour: h, base: totalCountToday });
  }, [totalCountToday, hourAnchor.hour]);
  const currentHourCount = Math.max(0, totalCountToday - hourAnchor.base);

  const load = useCallback(async (r) => {
    setLoading(true);
    try {
      const cid = getActiveCenter();
      const res = await fetch(`${API_BASE}/api/analytics?center=${cid}&range=${r.toLowerCase()}`);
      const d = await res.json();
      setData(d);
      setLive(true);
    } catch {
      setData(fallbackData(r));
      setLive(false);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    load(range);
    const t = setInterval(() => load(range), 30000);  // refresh every 30 s
    return () => clearInterval(t);
  }, [range, load]);

  // Arrived here via Overview's "See all →" link — scroll all the way down
  // once the data (and therefore the full page height) has actually rendered.
  // Captured once via ref: reading location.state directly as an effect
  // dependency caused the "clear the flag" navigate() call below to retrigger
  // this same effect and cancel its own pending timeout before it could fire.
  const scrollPendingRef = useRef(location.state?.scrollToBottom === true);
  const [highlightIncidents, setHighlightIncidents] = useState(false);
  useEffect(() => {
    if (!scrollPendingRef.current || loading) return;
    const t = setTimeout(() => {
      window.scrollTo({ top: document.body.scrollHeight, behavior: 'smooth' });
      scrollPendingRef.current = false;
      // clear the flag afterward so refreshing or revisiting doesn't keep forcing a scroll
      navigate(location.pathname, { replace: true, state: {} });
      // give the smooth scroll a moment to land, then highlight the incident log card
      setTimeout(() => {
        setHighlightIncidents(true);
      }, 500);
    }, 400); // give charts a moment to render so scrollHeight is final
    return () => clearTimeout(t);
  }, [loading]);

  const centerName = CENTERS.find(c => c.id === getActiveCenter())?.name || '';
  const s = data?.summary;
  const wfChartData = waitingHistory.slice(-8);

  // "Today" charts should only show hours up to right now, and the current
  // hour's point should track the live per-hour vehicle count / live avg
  // wait time instead of the static fallback numbers, so the chart updates
  // as they tick — and resets when a new hour starts.
  const currentHour = new Date().getHours();
  const todaySeries = (data?.series || []).slice(0, currentHour + 1).map((p, i) =>
    i === currentHour ? { ...p, vehicles: currentHourCount, aiWait: liveAvgWait } : p
  );
  const chartSeries = range === 'Today' ? todaySeries : (data?.series || []);

  // Peak Hour/Day now reflects whatever is actually plotted in the Traffic
  // Volume chart above, rather than the static fallback's precomputed value.
  const peakPoint = chartSeries.length
    ? chartSeries.reduce((m, p) => (p.vehicles > m.vehicles ? p : m), chartSeries[0])
    : null;
  const peakLabel = peakPoint ? peakPoint.label : s?.peakLabel;

  const navItems = [
    { label: 'Home', path: '/home' }, { label: 'Overview', path: '/sim/overview' }, { label: 'Monitor', path: '/sim/monitor' },
    { label: 'City Map', path: '/sim/map' }, { label: 'SDG', path: '/sim/sdg' }, { label: 'Analytics', path: '/sim/analytics' },
    ...(isHQ(getSession()) ? [{ label: 'HQ Centers', path: '/sim/centers' }] : []),
  ];

  return (
    <div className="min-h-screen flex flex-col" style={{ background: 'var(--page-bg, #04040f)', fontFamily: "'Space Mono',monospace" }}>
      <style>{`
        @keyframes incidentHighlightFade {
          0%   { opacity: 0; }
          12%  { opacity: 1; }
          100% { opacity: 0; }
        }
        .incident-highlight-overlay {
          animation: incidentHighlightFade 1.5s cubic-bezier(0.4, 0, 0.2, 1) 1 forwards;
          will-change: opacity;
          transform: translateZ(0);
          backface-visibility: hidden;
        }
      `}</style>

      {/* Nav */}
      <motion.nav initial={false}
        className="relative z-10 flex items-center justify-between px-8 py-4">
        <div className="flex items-center gap-3 cursor-pointer" onClick={() => navigate('/sim/overview')}>
          <div className="w-9 h-9 rounded-[7px] flex items-center justify-center"
            style={{ background: 'linear-gradient(135deg,#0050ff,#8000ff)', boxShadow: '0 0 20px rgba(0,80,255,0.4)' }}>
            <svg width="18" height="18" viewBox="0 0 18 18" fill="none">
              <rect x="1.5" y="9"  width="3.5" height="7.5" rx="1" fill="white"/>
              <rect x="7.25" y="4" width="3.5" height="12.5" rx="1" fill="white"/>
              <rect x="13" y="0.5" width="3.5" height="16" rx="1" fill="white"/>
            </svg>
          </div>
          <span className="text-lg font-bold text-white" style={{ fontFamily: "'Orbitron',monospace" }}>URBAN EYE</span>
        </div>
        <div className="flex items-center gap-2">
          {navItems.map(({ label, path }) => (
            <button key={path} onClick={() => navigate(path)}
              className={`relative overflow-hidden text-xs font-mono px-3 py-1.5 rounded-lg transition-colors nav-btn${path === '/sim/analytics' ? ' nav-btn-active' : ''}`}
              style={{ color: path === '/sim/analytics' ? '#ffffff' : 'var(--t-9ca3af, #9ca3af)' }}>
              <span className="relative z-10">{label}</span>
            </button>
          ))}
          <button onClick={() => { logout(); navigate('/'); }}
            className="text-xs font-mono px-3 py-1.5 rounded-lg transition-colors nav-btn-logout"
            style={{ color: '#ffffff', background: 'linear-gradient(135deg,#cc0022,#ff4444)' }}>Logout</button>
        </div>
      </motion.nav>

      <div className="relative z-10 flex-1 px-6 py-8 max-w-6xl mx-auto w-full">
        {/* Header + range tabs */}
        <div className="flex flex-wrap items-center justify-between gap-3 mb-6">
          <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }}>
            <h1 className="text-2xl font-black text-white" style={{ fontFamily: "'Orbitron',monospace" }}>Analytics</h1>
            <p className="text-xs font-mono text-gray-400 mt-1">
              <Icon emoji="📍" /> {centerName}
            </p>
          </motion.div>
          <div className="flex rounded-xl overflow-hidden border" style={{ borderColor: 'var(--line-strong, rgba(255,255,255,0.1))' }}>
            {RANGES.map(r => (
              <button key={r} onClick={() => setRange(r)}
                className="px-5 py-2 text-xs font-mono font-bold transition-all"
                style={{
                  background: range === r ? 'rgba(192,64,255,0.15)' : 'transparent',
                  color: range === r ? 'var(--t-c040ff, #c040ff)' : 'var(--t-556, #556)',
                }}>
                {r.toUpperCase()}
              </button>
            ))}
          </div>
        </div>

        {loading && !data ? (
          <div className="text-center text-xs font-mono text-gray-600 py-20">LOADING ANALYTICS…</div>
        ) : data && (
          <motion.div key={range} initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
            {/* Summary cards */}
            <div className="grid grid-cols-2 md:grid-cols-5 gap-3 mb-6">
              {[
                { v: (range === 'Today' ? totalCountToday : s.totalVehicles).toLocaleString(), l: 'Total Vehicles', c: gp.cyan },
                { v: `${s.avgWait}s`, l: 'Avg Wait (AI)', c: gp.green },
                { v: `${s.waitReduction}%`, l: 'Wait Reduction', c: gp.yellow },
                { v: peakLabel, l: `Peak ${range === 'Today' ? 'Hour' : 'Day'}`, c: gp.purple },
                { v: s.emergencies, l: 'Emergencies', c: gp.red },
              ].map((x, i) => (
                <GlassCard key={i} delay={i * 0.05}>
                  <div className="p-3.5">
                    <motion.div key={x.v} initial={{ opacity: 0.6 }} animate={{ opacity: 1 }}
                      className="text-lg font-bold font-mono truncate" style={{ color: x.c }}>{x.v}</motion.div>
                    <div className="text-xs font-mono text-gray-400 mt-0.5">{x.l}</div>
                  </div>
                </GlassCard>
              ))}
            </div>

            <div className="grid md:grid-cols-2 gap-4 mb-4">
              {/* Traffic volume */}
              <GlassCard delay={0.15} glowColor="rgba(0,200,255,0.15)">
                <div className="p-5">
                  <div className="flex items-center gap-2 mb-3">
                    <div className="w-1 h-4 rounded-full bg-cyan-400" />
                    <h2 className="text-xs font-mono text-gray-400 uppercase tracking-widest">
                      Traffic Volume — {range}
                    </h2>
                  </div>
                  <div style={{ height: 200 }}>
                    <ResponsiveContainer width="100%" height="100%">
                      <AreaChart data={chartSeries.filter(p => p.vehicles > 0)}>
                        <defs>
                          <linearGradient id="tv" x1="0" y1="0" x2="0" y2="1">
                            <stop offset="0%" stopColor={gp.cyan} stopOpacity={0.5} />
                            <stop offset="100%" stopColor={gp.cyan} stopOpacity={0} />
                          </linearGradient>
                        </defs>
                        <XAxis dataKey="label" stroke={axisStroke} fontSize={9} fontFamily="monospace"
                          interval={range === 'Month' ? 4 : range === 'Today' ? 3 : 0} />
                        <YAxis stroke={axisStroke} fontSize={9} fontFamily="monospace" />
                        <Tooltip content={<ChartTooltip />} />
                        <Area type="monotone" dataKey="vehicles" name="vehicles"
                          stroke={gp.cyan} strokeWidth={2} fill="url(#tv)" />
                      </AreaChart>
                    </ResponsiveContainer>
                  </div>
                </div>
              </GlassCard>

              {/* AI vs Fixed wait */}
              <GlassCard delay={0.2} glowColor="rgba(0,255,136,0.15)">
                <div className="p-5">
                  <div className="flex items-center gap-2 mb-3">
                    <div className="w-1 h-4 rounded-full bg-green-400" />
                    <h2 className="text-xs font-mono text-gray-400 uppercase tracking-widest">
                      Avg Wait: AI vs Fixed-Timer (s)
                    </h2>
                  </div>
                  <div style={{ height: 200 }}>
                    <ResponsiveContainer width="100%" height="100%">
                      <LineChart data={chartSeries.filter(p => p.aiWait > 0)}>
                        <XAxis dataKey="label" stroke={axisStroke} fontSize={9} fontFamily="monospace"
                          interval={range === 'Month' ? 4 : range === 'Today' ? 3 : 0} />
                        <YAxis stroke={axisStroke} fontSize={9} fontFamily="monospace" />
                        <Tooltip content={<ChartTooltip />} />
                        <Legend wrapperStyle={{ fontSize: 10, fontFamily: 'monospace' }} />
                        <Line type="monotone" dataKey="fixedWait" name="Fixed timer"
                          stroke={gp.red} strokeWidth={2} dot={false} strokeDasharray="6 4" />
                        <Line type="monotone" dataKey="aiWait" name="Urban Eye AI"
                          stroke={gp.green} strokeWidth={2} dot={false} />
                      </LineChart>
                    </ResponsiveContainer>
                  </div>
                </div>
              </GlassCard>
            </div>

            <GlassCard delay={0.25} glowColor="rgba(255,204,0,0.12)" className="mb-4">
              <div className="p-5">
                <div className="flex items-center gap-2 mb-4">
                  <div className="w-1 h-4 rounded-full bg-yellow-400" />
                  <h2 className="text-xs font-mono text-gray-400 uppercase tracking-widest">Lane Performance — {range}</h2>
                </div>
                <div className="grid md:grid-cols-4 gap-3">
                  {data.lanePerf.map((l, i) => (
                    <div key={l.lane} className="rounded-xl p-3"
                      style={{ background: 'var(--chip-bg, rgba(255,255,255,0.03))', border: `1px solid color-mix(in srgb, ${LANE_COLORS[i]} 20%, transparent)` }}>
                      <div className="flex items-center justify-between mb-2">
                        <span className="text-xs font-bold font-mono" style={{ color: LANE_COLORS[i] }}>{l.lane}</span>
                        <motion.span key={l.score} initial={{ opacity: 0.6 }} animate={{ opacity: 1 }}
                          className="text-xs font-mono text-gray-400">{l.score}%</motion.span>
                      </div>
                      <div className="h-1.5 rounded-full bg-white/5 overflow-hidden mb-2">
                        <motion.div className="h-full rounded-full"
                          initial={{ width: 0 }} animate={{ width: `${l.score}%` }}
                          style={{ background: LANE_COLORS[i] }} />
                      </div>
                      <div className="text-xs font-mono text-gray-400">
                        {l.avgWait}s avg · {l.vehiclesPerHr}/hr
                      </div>
                      <div className="text-xs font-mono text-gray-400" style={{ fontSize: '9px' }}>
                        {Number(l.totalRange).toLocaleString()} total in range
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </GlassCard>

            {/* Wait Time & Fuel Saved */}
            <GlassCard delay={0.26} glowColor="rgba(0,200,200,0.15)" className="mb-4">
              <div className="p-4">
                <div className="flex items-center gap-2 mb-1">
                  <div className="w-1 h-4 rounded-full bg-cyan-400" />
                  <h2 className="text-xs font-mono text-gray-400 uppercase tracking-widest">
                    Wait Time &amp; Fuel Saved
                  </h2>
                </div>
                <p className="text-xs text-gray-400 font-mono mb-2 pl-3">
                  % wait reduction (bars) · fuel saved in ml (line) vs. fixed-timer signals
                </p>
                {/* Summary totals */}
                <div className="flex gap-4 mb-3 pl-3">
                  <div>
                    <span className="text-xs font-mono text-gray-400">Total saved </span>
                    <span className="text-xs font-bold font-mono" style={{ color: 'var(--t-00ff88, #00ff88)' }}>
                      {wfChartData.reduce((a, b) => a + (b.reduction || 0), 0).toFixed(0)}%
                    </span>
                  </div>
                  <div>
                    <span className="text-xs font-mono text-gray-400"><Icon emoji="⛽" /> Fuel </span>
                    <span className="text-xs font-bold font-mono" style={{ color: 'var(--t-ffaa00, #ffaa00)' }}>
                      {(wfChartData.reduce((a, b) => a + (b.fuelSaved || 0), 0) * 1000).toFixed(0)} ml
                    </span>
                  </div>
                </div>
                <div className="h-32">
                  <ResponsiveContainer width="100%" height="100%">
                    <ComposedChart data={wfChartData} barGap={2}>
                      <XAxis dataKey="time" tick={{ fontSize: 9, fill: '#445', fontFamily: 'monospace' }} axisLine={false} tickLine={false} />
                      <YAxis yAxisId="left"  hide domain={[0, 80]} />
                      <YAxis yAxisId="right" orientation="right" hide domain={[0, 0.04]} />
                      <Tooltip content={<WaitFuelTooltip />} cursor={{ fill: 'rgba(0,200,255,0.04)' }} />
                      <Bar yAxisId="left" dataKey="reduction" radius={[3,3,0,0]} name="Wait reduction %">
                        {wfChartData.map((_, i) => (
                          <Cell key={i} fill={`url(#barGrad-${i % 2})`} />
                        ))}
                      </Bar>
                      <Line yAxisId="right" type="monotone" dataKey="fuelSaved" stroke={gp.orange}
                        strokeWidth={2} dot={{ fill: gp.orange, r: 3 }} name="Fuel saved (L)" />
                      <defs>
                        <linearGradient id="barGrad-0" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="0%" stopColor={gp.cyan} />
                          <stop offset="100%" stopColor={gp.blueGradEnd} />
                        </linearGradient>
                        <linearGradient id="barGrad-1" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="0%" stopColor={theme === 'feldera' ? gp.purple : '#8040ff'} />
                          <stop offset="100%" stopColor={gp.purpleGradEnd} />
                        </linearGradient>
                      </defs>
                    </ComposedChart>
                  </ResponsiveContainer>
                </div>
                {/* Legend */}
                <div className="flex items-center gap-4 mt-1 pl-1">
                  <div className="flex items-center gap-1.5">
                    <div className="w-3 h-3 rounded-sm" style={{ background: `linear-gradient(${gp.cyan},${gp.blueGradEnd})` }} />
                    <span className="text-xs font-mono text-gray-400">Wait reduction %</span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <div className="w-6 h-0.5 rounded" style={{ background: gp.orange }} />
                    <span className="text-xs font-mono text-gray-400"><Icon emoji="⛽" /> Fuel saved</span>
                  </div>
                </div>
              </div>
            </GlassCard>

            {/* Incident response time trend */}
            {(() => {
              const trend = [...data.incidents].reverse().map(inc => ({
                time: inc.time, duration: parseInt(inc.duration, 10) || 0, type: inc.type,
              }));
              const avgDuration = trend.length
                ? Math.round(trend.reduce((a, t) => a + t.duration, 0) / trend.length) : null;
              return (
                <GlassCard delay={0.27} glowColor="rgba(255,68,102,0.12)" className="mb-4">
                  <div className="p-5">
                    <div className="flex items-center justify-between mb-3">
                      <div className="flex items-center gap-2">
                        <div className="w-1 h-4 rounded-full" style={{ background: gp.red }} />
                        <h2 className="text-xs font-mono text-gray-400 uppercase tracking-widest">
                          Incident Response Time — {range}
                        </h2>
                      </div>
                      {avgDuration !== null && (
                        <span className="text-xs font-mono text-gray-600">avg {avgDuration}s</span>
                      )}
                    </div>
                    {trend.length === 0 ? (
                      <div className="text-xs font-mono text-gray-700 text-center py-6">no incidents in this range</div>
                    ) : (
                      <div style={{ height: 180 }}>
                        <ResponsiveContainer width="100%" height="100%">
                          <LineChart data={trend}>
                            <XAxis dataKey="time" stroke={axisStroke} fontSize={9} fontFamily="monospace" />
                            <YAxis stroke={axisStroke} fontSize={9} fontFamily="monospace" />
                            <Tooltip content={<ChartTooltip />} />
                            <Line type="monotone" dataKey="duration" name="Override (s)"
                              stroke={gp.red} strokeWidth={2} dot={{ r: 3, fill: gp.red }} />
                          </LineChart>
                        </ResponsiveContainer>
                      </div>
                    )}
                  </div>
                </GlassCard>
              );
            })()}

            {/* Incident log */}
            <GlassCard
              delay={0.3}
              glowColor={highlightIncidents ? 'rgba(170,170,170,0.35)' : 'rgba(255,40,40,0.1)'}
            >
              {highlightIncidents && (
                <div
                  className="absolute inset-0 z-20 pointer-events-none incident-highlight-overlay"
                  style={{ background: 'rgba(170,170,170,0.4)' }}
                  onAnimationEnd={() => setHighlightIncidents(false)}
                />
              )}
              <div className="p-5">
                <div className="flex items-center justify-between mb-3">
                  <div className="flex items-center gap-2">
                    <div className="w-1 h-4 rounded-full bg-red-400" />
                    <h2 className="text-xs font-mono text-gray-400 uppercase tracking-widest">Emergency Incident Log — {range}</h2>
                  </div>
                  <span className="text-xs font-mono text-gray-600">{data.incidents.length} incidents</span>
                </div>
                {data.incidents.length === 0 ? (
                  <div className="text-xs font-mono text-gray-700 text-center py-6">no incidents in this range</div>
                ) : (
                  <div className="overflow-x-auto overflow-y-auto" style={{ maxHeight: '360px' }}>
                    <table className="w-full text-xs font-mono">
                      <thead>
                        <tr className="text-gray-400 text-left sticky top-0 z-10"
                          style={{ background: 'var(--panel-bg, #0a0a20)', boxShadow: '0 1px 0 var(--line, rgba(255,255,255,0.07))' }}>
                          <th className="py-2 pr-4 font-normal">Time</th>
                          <th className="py-2 pr-4 font-normal">Date</th>
                          <th className="py-2 pr-4 font-normal">Type</th>
                          <th className="py-2 pr-4 font-normal">Lane</th>
                          <th className="py-2 pr-4 font-normal">Override</th>
                          <th className="py-2 font-normal">Status</th>
                        </tr>
                      </thead>
                      <tbody>
                        {data.incidents.map((inc, i) => (
                          <tr key={i} className="border-t" style={{ borderColor: 'var(--chip-bg, rgba(255,255,255,0.03))' }}>
                            <td className="py-2 pr-4 text-gray-500">{inc.time}</td>
                            <td className="py-2 pr-4 text-gray-600">{inc.date}</td>
                            <td className="py-2 pr-4 text-gray-300"><EmojiText text={inc.type} /></td>
                            <td className="py-2 pr-4 text-yellow-500">{inc.lane}</td>
                            <td className="py-2 pr-4 text-gray-500">{inc.duration}</td>
                            <td className="py-2">
                              <span className="px-2 py-0.5 rounded text-green-400"
                                style={{ background: 'rgba(0,255,136,0.08)', border: '1px solid rgba(0,255,136,0.2)' }}>
                                {inc.status}
                              </span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </GlassCard>
          </motion.div>
        )}
      </div>
      <Footer />
    </div>
  );
}
