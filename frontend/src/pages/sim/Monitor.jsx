import { Suspense, useState, useEffect, lazy } from 'react';
import { useNavigate } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
const CameraGrid = lazy(() => import('../../components/3d/CameraGrid.jsx'));
import SimSignalLight from '../../components/dashboard/SimSignalLight.jsx';
import SimVehicleTypePanel from '../../components/dashboard/SimVehicleTypePanel.jsx';
import SimControlPanel from '../../components/dashboard/SimControlPanel.jsx';
import GlassCard from '../../components/ui/GlassCard.jsx';
import { useTrafficData } from '../../hooks/useTrafficData.js';
import { useSmoothScroll } from '../../hooks/useSmoothScroll.js';
import { getSession, canControl, isHQ } from '../../utils/auth.js';
import { CENTERS, CENTER_LOCATIONS, NODE_LOCATION } from '../../config.js';
import { useWeather, weatherMeta } from '../../hooks/useWeather.js';
import { useTheme } from '../../theme.js';
import { distributeVehicleTypesByLane, computeGreenTime, computeDensity, forecastCongestion, capLaneVehicles } from '../../utils/vehicleDensity.js';
import { getDisplayLaneState } from '../../utils/signalDisplay.js';
import Icon, { EmojiText } from '../../components/ui/Icon.jsx';
import Footer from '../../components/Footer.jsx';


// ─── Stat Counter ────────────────────────────────────────────────────────────
function StatItem({ label, value, unit, color }) {
  return (
    <div className="flex flex-col gap-0.5">
      <span className="text-xs font-mono text-gray-500 uppercase tracking-widest">{label}</span>
      <div className="flex items-baseline gap-1">
        <span className="text-2xl font-bold font-mono" style={{ color }}>
          {value}
        </span>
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

// Shared theme-aware accent colors for the density heat cells and the AI
// congestion forecast card — mirrors the darkened light-mode palette used
// elsewhere on this page, so these newer cards don't stay full-brightness
// neon when the Feldera light theme is active.
function neonColors(theme) {
  const light = theme === 'feldera';
  return {
    heavyHex: light ? '#ad2a19' : '#ff3344',
    moderateHex: light ? '#865d00' : '#ffcc00',
    lowHex: light ? '#0c6e3b' : '#00ff88',
    heavyRGB: light ? '173,42,25' : '255,60,80',
    moderateRGB: light ? '134,93,0' : '255,190,0',
    lowRGB: light ? '12,110,59' : '0,255,136',
    trendUp: light ? '#ad3a26' : '#ff6666',
    trendDown: light ? '#0c6e3b' : '#00ff88',
    trendSteady: light ? '#7c7869' : '#8899aa',
  };
}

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

function VehicleCountTile({ laneIdx, count }) {
  const meta = LANE_META[laneIdx];
  const [theme] = useTheme();
  const level = congestionLevel(count, theme);
  const accent = '#8060ff';
  return (
    <div
      className="relative rounded-xl px-3 pt-2.5 pb-7 overflow-hidden"
      style={{
        border: '1px solid rgba(255,255,255,0.07)',
        background: 'rgba(255,255,255,0.02)',
      }}
    >
      <div className="flex items-center gap-1.5 mb-1.5">
        <span className="text-sm leading-none" style={{ color: accent }}><EmojiText text={meta.icon} /></span>
        <span className="text-xs font-mono text-gray-400 uppercase tracking-widest">{meta.label}</span>
      </div>
      <div className="text-2xl font-bold font-mono leading-none mt-1" style={{ color: accent }}>
        {count}
      </div>
      <span
        className="absolute bottom-2 right-2 text-[10px] font-mono tracking-widest px-1.5 py-0.5 rounded"
        style={{ color: level.color, background: `color-mix(in srgb, ${level.color} 9%, transparent)` }}
      >
        {level.word}
      </span>
    </div>
  );
}

// ─── Header ──────────────────────────────────────────────────────────────────
function Header({ totalVehicles, tick, navigate, connection, centerId }) {
  const session = getSession();
  const navItems = [
    { label: 'Home', path: '/home' }, { label: 'Overview', path: '/sim/overview' }, { label: 'Monitor', path: '/sim/monitor' },
    { label: 'City Map', path: '/sim/map' }, { label: 'SDG', path: '/sim/sdg' }, { label: 'Analytics', path: '/sim/analytics' },
    ...(isHQ(session) ? [{ label: 'HQ Centers', path: '/sim/centers' }] : []),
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
          <button key={path} onClick={() => navigate(path)}
            className={`relative overflow-hidden text-xs font-mono px-3 py-1.5 rounded-lg transition-colors nav-btn${path === '/sim/monitor' ? ' nav-btn-active' : ''}`}
            style={{ color: path === '/sim/monitor' ? '#ffffff' : 'var(--t-9ca3af, #9ca3af)' }}>
            <span className="relative z-10">{label}</span>
          </button>
        ))}
        <button onClick={() => { localStorage.removeItem('urbaneye_session'); navigate('/'); }}
          className="text-xs font-mono px-3 py-1.5 rounded-lg transition-colors nav-btn-logout"
          style={{ color: '#ffffff', background: 'linear-gradient(135deg,#cc0022,#ff4444)' }}>Logout</button>
      </div>
    </motion.header>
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
      className="mx-4 mt-3 rounded-xl px-5 py-4 flex items-center justify-between"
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


export default function Monitor() {
  const navigate = useNavigate();

  // Same eased wheel-scroll feel as the Landing page (see
  // hooks/useSmoothScroll.js). Ctrl/Cmd+wheel (zoom) is left untouched so
  // page zoom keeps working normally.
  useSmoothScroll();

  const {
    signals,
    vehicleCounts,
    cars,
    totalVehicles,
    efficiency,
    avgWaitTime,
    signalPhaseIndex,
    tick,
    emergency,
    eventLog,
    connection,
    vehicleTypes,
    totalCountToday,
    mode,
    corridor,
    dispatches,
    centerId,
    phaseRemaining,
  } = useTrafficData({ forceMode: 'simulation' });

  // This is the dedicated Simulation page, so default to the 3D view.
  const session = getSession();

  // resolve the currently active center to a real junction name + coordinates
  const activeCenterMeta = CENTERS.find(c => c.id === centerId);
  const activeCenterLoc = CENTER_LOCATIONS[centerId];
  const activeNode = activeCenterMeta && activeCenterLoc
    ? { lat: activeCenterLoc.lat, lng: activeCenterLoc.lng, name: activeCenterMeta.name }
    : NODE_LOCATION;
  const { weather, status: weatherStatus } = useWeather(activeNode.lat, activeNode.lng);
  const [theme] = useTheme();
  const neon = neonColors(theme);

  // ── Per-lane density → green-time (seconds), per the PCU-weighted formula ──
  // The engine only gives us vehicle TYPE totals across all lanes plus a
  // per-lane vehicle COUNT, so we distribute the totals across lanes
  // proportionally (exact-sum rounding), then compute each lane's density
  // and green time from that.
  const perLaneVehicleTypes = distributeVehicleTypesByLane(vehicleCounts, vehicleTypes);
  // Cap each lane's effective mix at 25 vehicles (max lane capacity) before
  // computing density-based outputs — a lane queued past 25 is already
  // "full" and shouldn't get extra green time/heavier forecast just for
  // having more overflow stacked up behind it. Raw counts shown elsewhere
  // (Vehicle Count, Throughput Map, etc.) are untouched and stay accurate.
  const cappedLaneTypes = perLaneVehicleTypes.map(t => capLaneVehicles(t, 25));
  const laneGreenSeconds = cappedLaneTypes.map(laneTypes => Math.round(computeGreenTime(laneTypes)));
  const laneForecasts = cappedLaneTypes.map((laneTypes, i) => forecastCongestion(i, computeDensity(laneTypes), tick, [15, 60, 180]));

  // The 3D signal-pole lights (CameraGrid) need to show the exact same
  // yellow/red preview as the Signal Timing card, driven by the exact same
  // countdown — otherwise the pole in the video view can still look green
  // while the dashboard already says yellow/red. Precompute a synced copy
  // of `signals` here, once, from the same phaseRemaining used below.
  const displaySignals = signals.map((s, i) => ({
    ...s,
    state: getDisplayLaneState(s.state, i === signalPhaseIndex ? phaseRemaining : null),
  }));


  return (
    <div
      className="min-h-screen flex flex-col"
      style={{
        background: 'var(--page-bg, #080818)',
        fontFamily: "'Space Mono', monospace",
      }}
    >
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

        {/* ── INCOMING DISPATCH — live link with the City Map dispatch system ── */}
        <AnimatePresence>
          {(dispatches || []).length > 0 && (
            <motion.div
              initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} exit={{ opacity: 0, height: 0 }}
              className="px-4 pt-3"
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
                    <button onClick={() => navigate('/sim/map')} className="text-xs font-mono text-blue-400 hover:text-blue-300 shrink-0">
                      Track on Map →
                    </button>
                  </motion.div>
                );
              })}
            </motion.div>
          )}
        </AnimatePresence>

        {/* ── Status strip — center location + live time ── */}
        <StatusStrip centerId={centerId} />

        {/* Main content grid */}
        <div className="flex-1 grid grid-cols-12 gap-3 p-4 overflow-hidden">

          {/* ── Left Sidebar — live traffic-at-a-glance cards ── */}
          <div className="col-span-12 lg:col-span-3 flex flex-col gap-3">

            {/* Quick Stats */}
            <GlassCard disableEnterAnimation glowColor="rgba(0,100,255,0.2)" legacyMotion>
              <div className="p-4">
                <div className="flex items-center gap-2 mb-4">
                  <div className="w-1 h-4 rounded-full bg-blue-400" />
                  <h2 className="text-xs font-mono text-gray-400 uppercase tracking-widest">System Status</h2>
                </div>
                <div className="grid grid-cols-2 gap-4">
                  <StatItem label="Live Vehicles" value={totalVehicles} color="var(--t-00ccff, #00ccff)" />
                  <StatItem label="Efficiency" value={efficiency} unit="%" color="var(--t-00ff88, #00ff88)" />
                  <StatItem label="Avg Wait" value={avgWaitTime} unit="sec" color="var(--t-ff8040, #ff8040)" />
                  <StatItem label="Active Lane" value={LANE_META[signalPhaseIndex]?.label || '—'} color="var(--t-c040ff, #c040ff)" />
                </div>
              </div>
            </GlassCard>

            {/* Vehicle Counts per Lane */}
            <GlassCard disableEnterAnimation glowColor="rgba(80,0,255,0.2)" legacyMotion>
              <div className="p-4">
                <div className="flex items-center gap-2 mb-4">
                  <div className="w-1 h-4 rounded-full bg-purple-400" />
                  <h2 className="text-xs font-mono text-gray-400 uppercase tracking-widest">Vehicle Count</h2>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  {vehicleCounts.map((count, i) => (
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
            <SimVehicleTypePanel vehicleTypes={vehicleTypes} totalCountToday={totalCountToday} />

            {/* Weather */}
            <GlassCard disableEnterAnimation glowColor="rgba(56,189,248,0.2)">
              <div className="p-4">
                <div className="flex items-center gap-2 mb-3">
                  <div className="w-1 h-4 rounded-full" style={{ background: '#38bdf8' }} />
                  <h2 className="text-xs font-mono text-gray-400 uppercase tracking-widest">Weather</h2>
                </div>

                {weatherStatus === 'loading' && (
                  <div className="text-xs font-mono text-gray-700 text-center py-2">Fetching conditions…</div>
                )}
                {weatherStatus === 'error' && (
                  <div className="text-xs font-mono text-yellow-600 text-center py-2">weather feed unavailable</div>
                )}
                {weather && (
                  <>
                    <div className="flex items-center gap-3 mb-3">
                      <span className="text-3xl leading-none"><EmojiText text={weatherMeta(weather.code).icon} /></span>
                      <div className="min-w-0">
                        <div className="text-xl font-bold font-mono text-white">{weather.temp}°C</div>
                        <div className="text-xs font-mono text-gray-500 truncate">{weatherMeta(weather.code).label}</div>
                      </div>
                      {weather.rainChance !== null && (
                        <div className="ml-auto text-right shrink-0">
                          <div className="text-xs font-mono font-bold" style={{ color: 'var(--t-38bdf8, #38bdf8)' }}>{weather.rainChance}%</div>
                          <div className="text-xs font-mono text-gray-700" style={{ fontSize: '9px' }}>rain</div>
                        </div>
                      )}
                    </div>
                    <div className="flex items-center gap-2 text-xs font-mono text-gray-500">
                      <span className="flex items-center gap-1">
                        <span className="w-2 h-2 rounded-full shrink-0" style={{ background: '#38bdf8' }} />
                        <span>{weather.humidity}% hum</span>
                      </span>
                      <span className="flex items-center gap-1 ml-auto">
                        <span className="w-2 h-2 rounded-full shrink-0" style={{ background: '#8ec5ff' }} />
                        <span>{weather.wind} km/h</span>
                      </span>
                    </div>
                    {weather.code >= 51 && (
                      <div className="mt-2 text-xs font-mono rounded-lg px-2 py-1.5"
                        style={{ background: 'rgba(255,204,0,0.08)', color: 'var(--t-ffcc00, #ffcc00)', fontSize: '10px' }}>
                        <Icon emoji="⚠" /> wet conditions — camera detection confidence may dip
                      </div>
                    )}
                  </>
                )}
              </div>
            </GlassCard>

            {/* Event Log — fixed height (not flex-1) so it holds a static
                size regardless of the surrounding layout, with its own
                internal scroll — the list no longer grows unbounded as
                events accumulate. */}
            <GlassCard disableEnterAnimation glowColor="rgba(0,255,80,0.1)" legacyMotion className="flex flex-col" style={{ height: '320px' }}>
              <div className="p-4 flex-1 flex flex-col min-h-0">
                <div className="flex items-center gap-2 mb-3 shrink-0">
                  <div className="w-1 h-4 rounded-full bg-green-400" />
                  <h2 className="text-xs font-mono text-gray-400 uppercase tracking-widest">Event Log</h2>
                </div>
                <div className="flex-1 flex flex-col gap-1 overflow-y-auto min-h-0">
                  <AnimatePresence initial={false}>
                    {eventLog.filter(ev => !/^Phase \d+ activated/i.test(ev.msg)).map((ev) => (
                      <motion.div
                        key={ev.id}
                        initial={{ opacity: 0, x: 10 }}
                        animate={{ opacity: 1, x: 0 }}
                        exit={{ opacity: 0 }}
                        transition={{ duration: 0.25 }}
                        className="flex items-start gap-2 text-xs font-mono py-0.5 shrink-0"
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

          {/* ── Center 3D Grid ── */}
          <div className="col-span-12 lg:col-span-6 flex flex-col gap-3">
            <GlassCard
              disableEnterAnimation
              floating={false}
              glowColor="rgba(0,150,255,0.25)"
            >
              <div className="p-3 pb-0 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <div className="w-1 h-4 rounded-full bg-cyan-400" />
                  <span className="text-xs font-mono text-gray-400 uppercase tracking-widest">
                    Intersection View — Node-1
                  </span>
                </div>
              </div>
              <div className="h-[420px] md:h-[480px] p-2">
                <Suspense fallback={
                  <div className="h-full flex items-center justify-center text-xs font-mono text-blue-400/50">
                    INITIALIZING CAMERA FEEDS...
                  </div>
                }>
                  <CameraGrid
                    signals={displaySignals}
                    signalPhaseIndex={signalPhaseIndex}
                    emergency={emergency}
                    phaseRemaining={phaseRemaining}
                    connection={connection}
                  />
                </Suspense>
              </div>
            </GlassCard>

            {/* Throughput heatmap — moved here from the right sidebar so the
                center column uses the space below the 3D view instead of
                leaving it empty, and pairs naturally with the intersection view */}
            <GlassCard disableEnterAnimation glowColor="rgba(255,100,0,0.15)" legacyMotion className="flex-1" style={{ minHeight: '260px' }}>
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
                    const baseLoad = vehicleCounts[laneIdx] / 18; // 0–1
                    return (
                      <div key={laneIdx} className="flex items-center gap-2">
                        {/* Lane label */}
                        <div className="w-10 shrink-0 text-right">
                          <span
                            className="text-xs font-mono font-bold"
                            style={{ color: isActive ? 'var(--t-00f5ff, #00f5ff)' : 'var(--t-445566, #445566)' }}
                          >
                            {dir}
                          </span>
                          <div className="text-xs font-mono text-gray-600" style={{ fontSize: '9px' }}>
                            {label}
                          </div>
                        </div>

                        {/* 8 time-slice heat cells */}
                        <div className="flex gap-0.5 flex-1">
                          {Array.from({ length: 8 }, (_, sliceIdx) => {
                            // Older slices (left) are historical, newest (right) is current
                            const ageFactor = (sliceIdx + 1) / 8; // 0.125 → 1.0
                            // Add slight noise per cell
                            const noise = ((laneIdx * 7 + sliceIdx * 13 + tick) % 17) / 17 * 0.25;
                            const intensity = Math.min(1, baseLoad * ageFactor + noise);
                            const bg = intensity > 0.65
                              ? `rgba(${neon.heavyRGB},${0.4 + intensity * 0.6})`
                              : intensity > 0.35
                              ? `rgba(${neon.moderateRGB},${0.4 + intensity * 0.5})`
                              : `rgba(${neon.lowRGB},${0.25 + intensity * 0.6})`;
                            return (
                              <motion.div
                                key={`${laneIdx}-${sliceIdx}`}
                                animate={{ scaleY: 1, opacity: 1, backgroundColor: bg }}
                                initial={false}
                                transition={{ duration: 0.4 }}
                                className="flex-1 rounded-sm"
                                style={{
                                  height: '14px',
                                  boxShadow: isActive && sliceIdx === 7
                                    ? `0 0 6px rgba(0,245,255,0.5)`
                                    : 'none',
                                }}
                                title={`${label} — ${Math.round(intensity * 100)}% load`}
                              />
                            );
                          })}
                        </div>

                        {/* Live load % */}
                        <span
                          className="text-xs font-mono w-7 text-right shrink-0"
                          style={{ color: isActive ? 'var(--t-00f5ff, #00f5ff)' : 'var(--t-556677, #556677)', fontSize: '10px' }}
                        >
                          {Math.round(baseLoad * 100)}%
                        </span>
                      </div>
                    );
                  })}
                </div>

                {/* Legend */}
                <div className="flex items-center justify-between mt-3 pt-2 border-t border-white/5">
                  <div className="flex items-center gap-1.5">
                    <div className="w-2 h-2 rounded-sm bg-green-400 opacity-80" />
                    <span className="text-xs font-mono text-gray-600">Low</span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <div className="w-2 h-2 rounded-sm bg-yellow-400 opacity-80" />
                    <span className="text-xs font-mono text-gray-600">Med</span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <div className="w-2 h-2 rounded-sm bg-red-400 opacity-80" />
                    <span className="text-xs font-mono text-gray-600">High</span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <span className="text-xs font-mono text-gray-600">← older</span>
                    <span className="text-xs font-mono text-cyan-600">now</span>
                  </div>
                </div>
              </div>
            </GlassCard>

            {/* AI Congestion Forecast — per-lane outlook at 15 min, 1 hour,
                and 3 hour horizons, projected from the current PCU-weighted
                density trend */}
            <GlassCard disableEnterAnimation glowColor="rgba(140,80,255,0.18)" legacyMotion className="flex-1" style={{ minHeight: '260px' }}>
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

                    return (
                      <div key={laneIdx} className="flex items-center gap-2">
                        {/* Lane label */}
                        <div className="w-9 shrink-0 text-right">
                          <span className="text-xs font-mono font-bold" style={{ color: levelColor }}>{dir}</span>
                          <div className="text-xs font-mono text-gray-600" style={{ fontSize: '9px' }}>{label}</div>
                        </div>

                        {/* Current level chip — fixed width so MODERATE
                            doesn't push the horizon chips around vs. LOW/HEAVY */}
                        <span
                          className="text-xs font-mono uppercase px-1 py-0.5 rounded shrink-0 text-center"
                          style={{ color: levelColor, background: `color-mix(in srgb, ${levelColor} 10%, transparent)`, fontSize: '9px', border: `1px solid color-mix(in srgb, ${levelColor} 20%, transparent)`, width: '58px' }}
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
                                animate={{ borderColor: `${hc}55`, backgroundColor: `${hc}1f` }}
                                transition={{ duration: 0.4 }}
                                className="flex-1 rounded text-center py-1"
                                style={{ border: '1px solid' }}
                                title={`${label} ${h.label} — ${h.level}`}
                              >
                                <span className="text-xs font-mono" style={{ color: hc, fontSize: '9px' }}>{h.label}</span>
                              </motion.div>
                            );
                          })}
                        </div>

                        {/* Trend + confidence */}
                        <span
                          className="text-xs font-mono w-12 text-right shrink-0"
                          style={{ color: trendColor, fontSize: '10px' }}
                        >
                          {trendIcon} {fc.confidence}%
                        </span>
                      </div>
                    );
                  })}
                </div>

                <div className="mt-3 pt-2 border-t border-white/5">
                  <span className="text-xs font-mono text-gray-600" style={{ fontSize: '10px' }}>
                    15m / 1h / 3h projection from current density trend — not a guarantee.
                  </span>
                </div>
              </div>
            </GlassCard>

          </div>

          {/* ── Right Sidebar — operator control & diagnostics ── */}
          <div className="col-span-12 lg:col-span-3 flex flex-col gap-3">

            {/* Feature 2: Operator Control (admin/operator only) */}
            {canControl(session) && (
              <SimControlPanel
                mode={mode}
                signalPhaseIndex={signalPhaseIndex}
              />
            )}

            {/* Signal Timing */}
            <GlassCard disableEnterAnimation glowColor="rgba(200,0,255,0.2)" legacyMotion>
              <div className="p-4">
                <div className="flex items-center gap-2 mb-4">
                  <div className="w-1 h-4 rounded-full bg-fuchsia-400" />
                  <h2 className="text-xs font-mono text-gray-400 uppercase tracking-widest">Signal Timing</h2>
                </div>
                <div className="flex flex-col gap-2">
                  {signals.map((signal, i) => (
                    <SimSignalLight
                      key={signal.id}
                      signal={signal}
                      index={i}
                      greenSeconds={laneGreenSeconds[i]}
                      phaseRemaining={i === signalPhaseIndex ? phaseRemaining : null}
                    />
                  ))}
                </div>
              </div>
            </GlassCard>

            {/* Node health mini grid — grouped here with the other
                operator-facing/diagnostic cards rather than the live
                traffic-glance cards on the left */}
            <GlassCard disableEnterAnimation glowColor="rgba(0,200,100,0.15)" legacyMotion className="flex-1" style={{ minHeight: '260px' }}>
              <div className="p-4 h-full flex flex-col">
                <div className="flex items-center justify-between mb-3 shrink-0">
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
                <div className="flex-1 flex flex-col justify-between gap-1.5">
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
                    <div
                      key={node.id}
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
                    </div>
                  ))}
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