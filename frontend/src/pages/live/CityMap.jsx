import { Fragment, useState, useCallback, useMemo, useEffect } from 'react';
import { motion } from 'framer-motion';
import { useNavigate } from 'react-router-dom';
import { MapContainer, TileLayer, Marker, Polyline, Circle, Popup, useMap } from 'react-leaflet';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import GlassCard from '../../components/ui/GlassCard.jsx';
import { useTrafficData } from '../../hooks/useTrafficData.js';
import { useWeather, weatherMeta } from '../../hooks/useWeather.js';
import { NODE_LOCATION, STATIONS, ALL_STATIONS, CENTERS, CENTER_LOCATIONS, WAVE_PRESETS, CARTO_API_KEY } from '../../config.js';
import { getSession, canControl, logout, isHQ } from '../../utils/auth.js';
import { stopLiveDetection } from '../../utils/videoFeedStore.js';

/**
 * Simple solid-black map-pin glyph for the City Map page nav logo — matches
 * the pattern used on the SDG and Helmet pages: a clean SVG shape instead of
 * an emoji, so the color is guaranteed rather than left to platform emoji styling.
 */
function MapPinIcon({ size = 18 }) {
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
import { useTheme } from '../../theme.js';
import Icon, { EmojiText, emojiSvg } from '../../components/ui/Icon.jsx';
import Footer from '../../components/Footer.jsx';

const LANE_DIRS = ['North', 'South', 'East', 'West'];
// small lat/lng offsets to draw the 4 lane arms around the junction
const LANE_OFFSETS = [
  { lat: 0.0035, lng: 0 },       // North arm
  { lat: -0.0035, lng: 0 },      // South arm
  { lat: 0, lng: 0.0042 },       // East arm
  { lat: 0, lng: -0.0042 },      // West arm
];

const congestionColor = (count) =>
  count >= 13 ? 'var(--t-ff3344, #ff3344)' : count >= 7 ? 'var(--t-ffcc00, #ffcc00)' : 'var(--t-00ff88, #00ff88)';

// Leaflet renders blank if the container size settles after init — force a refresh
// (uses a ResizeObserver instead of blind timers so it doesn't snap the map into
// place mid/after the card's entrance animation, which read as a visible "jump")
function FixMapSize() {
  const map = useMap();
  useEffect(() => {
    map.invalidateSize();
    const container = map.getContainer();
    const ro = new ResizeObserver(() => map.invalidateSize());
    ro.observe(container);
    const onResize = () => map.invalidateSize();
    window.addEventListener('resize', onResize);
    return () => { ro.disconnect(); window.removeEventListener('resize', onResize); };
  }, [map]);
  return null;
}

// which lane arm faces a hospital (bearing → N/S/E/W)
function hospitalToLane(h, node) {
  const dLat = h.lat - node.lat;
  const dLng = h.lng - node.lng;
  if (Math.abs(dLat) >= Math.abs(dLng)) return dLat > 0 ? 0 : 1; // North / South
  return dLng > 0 ? 2 : 3;                                       // East / West
}

// ─── Neon marker icons (divIcon avoids Leaflet's default-icon asset bug) ─────
const nodeIcon = L.divIcon({
  className: '',
  html: `<div style="width:26px;height:26px;border-radius:8px;background:linear-gradient(135deg,#0050ff,#8000ff);
    display:flex;align-items:center;justify-content:center;color:#fff;font-size:14px;font-weight:bold;
    box-shadow:0 0 18px rgba(0,80,255,0.8);border:2px solid rgba(255,255,255,0.4);">✛</div>`,
  iconSize: [26, 26], iconAnchor: [13, 13],
});

const STATION_STYLE = {
  ambulance: { symbol: '✚', on: '#cc0022', off: '#661122', glow: '255,40,40' },
  fire:      { symbol: '🔥', on: '#cc5500', off: '#663311', glow: '255,120,0' },
  police:    { symbol: '🛡', on: '#0044cc', off: '#112266', glow: '60,120,255' },
};

const stationIcon = (type, selected) => {
  const st = STATION_STYLE[type] || STATION_STYLE.ambulance;
  return L.divIcon({
    className: '',
    html: `<div style="width:22px;height:22px;border-radius:50%;background:${selected ? st.on : st.off};
      display:flex;align-items:center;justify-content:center;color:#fff;font-size:11px;font-weight:bold;
      box-shadow:0 0 ${selected ? `14px rgba(${st.glow},0.9)` : `6px rgba(${st.glow},0.4)`};
      border:2px solid rgba(255,255,255,${selected ? '0.6' : '0.25'});opacity:${selected ? 1 : 0.75};">${emojiSvg(st.symbol, 12, '#fff')}</div>`,
    iconSize: [22, 22], iconAnchor: [11, 11],
  });
};

// moving emergency-vehicle marker
const vehicleIcon = (icon, phase) => L.divIcon({
  className: '',
  html: `<div style="width:26px;height:26px;border-radius:50%;background:#15152a;color:#fff;display:flex;align-items:center;justify-content:center;border:1.5px solid rgba(255,255,255,0.6);filter:drop-shadow(0 0 ${phase === 'enroute' ? '4px rgba(255,204,0,0.8)' : '8px rgba(255,50,50,0.9)'});
    animation:${phase !== 'enroute' ? 'ueyepulse 0.5s infinite alternate' : 'none'};">${emojiSvg(icon, 15, '#fff')}</div>
    <style>@keyframes ueyepulse { from {transform:scale(1);} to {transform:scale(1.25);} }</style>`,
  iconSize: [24, 24], iconAnchor: [12, 12],
});

const PHASE_META = {
  enroute:   { text: 'EN ROUTE',                color: 'var(--t-ffcc00, #ffcc00)' },
  preempted: { text: '🛰 GPS PRE-EMPT — CORRIDOR OPENING', color: 'var(--t-ff8040, #ff8040)' },
  detected:  { text: '📹 DETECTED IN LANE — LOCKED',       color: 'var(--t-ff4444, #ff4444)' },
  passing:   { text: 'PASSING JUNCTION',        color: 'var(--t-ff4444, #ff4444)' },
  cleared:   { text: '✅ CLEARED — RETURNING',  color: 'var(--t-00ff88, #00ff88)' },
};

const VEHICLE_BTNS = [
  { id: 'ambulance', icon: '🚑', label: 'Ambulance' },
  { id: 'fire',      icon: '🚒', label: 'Fire Truck' },
  { id: 'police',    icon: '🚓', label: 'Police' },
];

// junction marker (all Urban Eye centers)
const junctionIcon = (color, active) => L.divIcon({
  className: '',
  html: `<div style="width:${active ? 26 : 20}px;height:${active ? 26 : 20}px;border-radius:8px;
    background:linear-gradient(135deg,#0050ff,#8000ff);display:flex;align-items:center;justify-content:center;
    color:#fff;font-size:${active ? 13 : 10}px;font-weight:bold;
    box-shadow:0 0 ${active ? 18 : 8}px ${color};border:2px solid ${color};">✛</div>`,
  iconSize: [26, 26], iconAnchor: [13, 13],
});

const HOP_COLORS = { pending: '#556', opening: 'var(--t-ff8040, #ff8040)', passing: 'var(--t-ff4444, #ff4444)', cleared: 'var(--t-00ff88, #00ff88)' };

// position of a green-wave vehicle along its route
function wavePos(w) {
  const pts = w.hops.map(h => CENTER_LOCATIONS[h.center]).filter(Boolean);
  if (!pts.length) return null;
  const i = w.hops.findIndex(h => h.eta > 0);
  if (i === -1) return [pts[pts.length - 1].lat, pts[pts.length - 1].lng]; // past last junction
  const target = pts[i];
  let src;
  if (i === 0) {
    const next = pts[1] || target;
    src = { lat: target.lat - (next.lat - target.lat) * 0.6, lng: target.lng - (next.lng - target.lng) * 0.6 };
  } else src = pts[i - 1];
  const frac = Math.min(1, Math.max(0, (w.segment - Math.min(w.hops[i].eta, w.segment)) / w.segment));
  return [src.lat + (target.lat - src.lat) * frac, src.lng + (target.lng - src.lng) * frac];
}

export default function CityMap() {
  const navigate = useNavigate();
  const session = getSession();
  const { signals, vehicleCounts, signalPhaseIndex, emergency, corridor, connection, fleet, dispatches, centers, centerId, greenWaves, dispatchLocalUnit, startLocalGreenWave } = useTrafficData({ forceMode: 'live-isolated' });

  // resolve the currently active center to a real junction name + coordinates
  // (declared below — weather is fetched for that same location once it's resolved)
  // (falls back to the original hardcoded node if the id isn't recognized)
  const activeCenterMeta = CENTERS.find(c => c.id === centerId);
  const activeCenterLoc = CENTER_LOCATIONS[centerId];
  const activeNode = activeCenterMeta && activeCenterLoc
    ? { lat: activeCenterLoc.lat, lng: activeCenterLoc.lng, name: activeCenterMeta.name }
    : NODE_LOCATION;

  const { weather, status: weatherStatus } = useWeather(activeNode.lat, activeNode.lng);

  const [selectedVehicle, setSelectedVehicle] = useState('ambulance');
  const [wavePreset, setWavePreset] = useState(WAVE_PRESETS[0].id);
  const [theme] = useTheme();
  const [waveStarting, setWaveStarting] = useState(false);
  const [selectedStation, setSelectedStation] = useState(STATIONS.ambulance[0].id);

  // when vehicle type changes, jump to that type's first station
  useEffect(() => {
    setSelectedStation(STATIONS[selectedVehicle][0].id);
  }, [selectedVehicle]);
  const [requesting, setRequesting] = useState(false);

  const station = useMemo(
    () => STATIONS[selectedVehicle].find(h => h.id === selectedStation) || STATIONS[selectedVehicle][0],
    [selectedVehicle, selectedStation]
  );
  const corridorActive = corridor?.active;
  // In isolated live-map mode there's no real backend to be "live" against —
  // controls are enabled as soon as the local, self-contained simulation is
  // running, and every action below stays inside this page only.
  const isLive = connection === 'simulation';

  const dispatchUnit = useCallback(() => {
    if (!isLive || requesting) return;
    setRequesting(true);
    const lane = hospitalToLane(station, activeNode);
    dispatchLocalUnit(selectedVehicle, station.name, lane, 45);
    setRequesting(false);
  }, [station, selectedVehicle, isLive, requesting, dispatchLocalUnit, activeNode]);

  const startWave = useCallback(() => {
    if (!isLive || waveStarting) return;
    setWaveStarting(true);
    const p = WAVE_PRESETS.find(x => x.id === wavePreset) || WAVE_PRESETS[0];
    startLocalGreenWave(selectedVehicle, p.route, p.lanes, 25);
    setWaveStarting(false);
  }, [wavePreset, selectedVehicle, isLive, waveStarting, startLocalGreenWave]);

  // interpolate a dispatched vehicle's position between hospital and junction
  const vehiclePos = (d) => {
    const h = ALL_STATIONS.find(x => x.name === d.hospital) || station;
    const p = Math.min(1, Math.max(0, (d.totalEta - Math.max(d.eta, 0)) / d.totalEta));
    return [h.lat + (activeNode.lat - h.lat) * p, h.lng + (activeNode.lng - h.lng) * p];
  };

  const maxCount = Math.max(...(vehicleCounts.length ? vehicleCounts : [0]));

  return (
    <div className="min-h-screen flex flex-col" style={{ background: 'var(--page-bg, #04040f)', fontFamily: "'Space Mono',monospace" }}>
      <style>{`
        .leaflet-container { background: #06061a; font-family: 'Space Mono', monospace; }
        .leaflet-popup-content-wrapper { background: rgba(8,8,24,0.95); color: #ccd; border: 1px solid rgba(0,245,255,0.25); border-radius: 10px; font-family: 'Space Mono', monospace; font-size: 11px; }
        .leaflet-popup-tip { background: rgba(8,8,24,0.95); }
        .leaflet-control-attribution { background: rgba(4,4,15,0.7) !important; color: #556 !important; font-size: 9px !important; }
        .leaflet-control-attribution a { color: #667 !important; }
        .leaflet-control-zoom a { background: rgba(8,8,24,0.9) !important; color: #00f5ff !important; border-color: rgba(255,255,255,0.1) !important; }
      `}</style>

      {/* Nav */}
      <motion.nav initial={false}
        className="relative z-10 flex items-center justify-between px-8 py-4">
        <div className="flex items-center gap-3 cursor-pointer" onClick={() => navigate('/live/overview')}>
          <div className="w-9 h-9 rounded-[7px] flex items-center justify-center"
            style={{ background: 'linear-gradient(135deg,#0050ff,#8000ff)', boxShadow: '0 0 20px rgba(0,80,255,0.4)' }}>
            <MapPinIcon size={18} />
          </div>
          <span className="text-lg font-bold text-white" style={{ fontFamily: "'Orbitron',monospace" }}>URBAN EYE</span>
        </div>
        <div className="flex items-center gap-2">
          {[{ label: 'Home', path: '/home' }, { label: 'Overview', path: '/live/overview' }, { label: 'Monitor', path: '/live/monitor' },
            { label: 'City Map', path: '/live/map' }, { label: 'Helmet AI', path: '/live/helmet' }, { label: 'SDG', path: '/live/sdg' }, { label: 'Analytics', path: '/live/analytics' },
            ...(isHQ(getSession()) ? [{ label: 'HQ Centers', path: '/live/centers' }] : [])].map(({ label, path }) => (
            <button key={path} onClick={() => { if (label === 'Home') stopLiveDetection(); navigate(path); }}
              className={`relative overflow-hidden text-xs font-mono px-3 py-1.5 rounded-lg transition-colors nav-btn${path === '/live/map' ? ' nav-btn-active' : ''}`}
              style={{ color: path === '/live/map' ? '#ffffff' : 'var(--t-9ca3af, #9ca3af)' }}>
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
        <h1 className="text-2xl font-black text-white" style={{ fontFamily: "'Orbitron',monospace" }}><Icon emoji="🗺" /> City Map</h1>
        <p className="text-xs font-mono text-gray-400 mt-1 mb-6">Live intersection network — Vadodara</p>

        <div className="flex flex-col lg:flex-row gap-3">
        {/* ── Map ── */}
        <div className="w-full lg:flex-1 min-w-0">
          <GlassCard delay={0.05} floating={false} className="h-full" style={{ minHeight: '560px' }}>
            <div className="h-full flex flex-col">
            <div className="p-3 pb-2 flex items-center justify-between shrink-0">
              <div className="flex items-center gap-2">
                <div className="w-1 h-4 rounded-full bg-cyan-400" />
                <span className="text-xs font-mono text-gray-400 uppercase tracking-widest">{activeNode.name}</span>
              </div>
              <div className="flex items-center gap-3 text-xs font-mono">
                <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full" style={{ background: 'var(--t-00ff88, #00ff88)' }} /> <span className="text-gray-600">Low</span></span>
                <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full" style={{ background: 'var(--t-ffcc00, #ffcc00)' }} /> <span className="text-gray-600">Med</span></span>
                <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full" style={{ background: 'var(--t-ff3344, #ff3344)' }} /> <span className="text-gray-600">High</span></span>
              </div>
            </div>
            <div className="rounded-xl overflow-hidden m-2 mt-0 flex-1 min-h-0" style={{ minHeight: '400px' }}>
              <MapContainer
                center={[activeNode.lat, activeNode.lng]}
                zoom={14}
                style={{ width: '100%', height: '100%' }}
                zoomControl={true}
              >
                <FixMapSize />
                {/* CARTO Dark Matter / Positron tiles. CARTO now requires a free
                    API key (see CARTO_API_KEY in config.js) — without one the
                    tiles still load but show an "API KEY REQUIRED" watermark. */}
                <TileLayer
                  key={theme}
                  url={(theme === 'feldera'
                    ? 'https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}{r}.png'
                    : 'https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png') +
                    (CARTO_API_KEY ? `?key=${CARTO_API_KEY}` : '')}
                  attribution='&copy; OpenStreetMap &copy; CARTO'
                />

                {/* Junction node */}
                <Marker position={[activeNode.lat, activeNode.lng]} icon={nodeIcon}>
                  <Popup>
                    <b style={{ color: 'var(--t-00f5ff, #00f5ff)' }}>{activeNode.name}</b><br />
                    Active lane: {LANE_DIRS[signalPhaseIndex]}<br />
                    {signals.map(s => <span key={s.id}>{s.name}: {s.vehicleCount}v ({s.state})<br /></span>)}
                  </Popup>
                </Marker>

                {/* Lane arms — congestion colored */}
                {LANE_OFFSETS.map((off, i) => (
                  <Polyline
                    key={i}
                    positions={[
                      [activeNode.lat, activeNode.lng],
                      [activeNode.lat + off.lat, activeNode.lng + off.lng],
                    ]}
                    pathOptions={{
                      color: (corridorActive && corridor.lane === i) || (emergency?.active && emergency.lane === i)
                        ? 'var(--t-ff3344, #ff3344)'
                        : congestionColor(vehicleCounts[i] || 0),
                      weight: signalPhaseIndex === i ? 7 : 4,
                      opacity: signalPhaseIndex === i ? 1 : 0.7,
                    }}
                  />
                ))}

                {/* Congestion halo at junction */}
                <Circle
                  center={[activeNode.lat, activeNode.lng]}
                  radius={110}
                  pathOptions={{
                    color: congestionColor(maxCount),
                    opacity: 0.7, weight: 2,
                    fillColor: congestionColor(maxCount),
                    fillOpacity: 0.12,
                  }}
                />

                {/* All Urban Eye junctions with live congestion color */}
                {CENTERS.map(c => {
                  const loc = CENTER_LOCATIONS[c.id];
                  const cdata = centers?.[c.id];
                  const maxC = cdata ? Math.max(...(cdata.vehicleCounts || [0])) : 0;
                  const col = congestionColor(maxC);
                  const waveHere = (greenWaves || []).some(w =>
                    w.hops.some(h => h.center === c.id && (h.status === 'opening' || h.status === 'passing')));
                  return (
                    <Fragment key={c.id}>
                      <Marker position={[loc.lat, loc.lng]} icon={junctionIcon(waveHere ? 'var(--t-00ff88, #00ff88)' : col, c.id === centerId)}>
                        <Popup>
                          <b style={{ color: 'var(--t-00f5ff, #00f5ff)' }}>{c.name}</b> · {c.area}<br />
                          {cdata ? `${cdata.totalVehicles} vehicles · ${cdata.efficiency}% eff · ${LANE_DIRS[cdata.signalPhaseIndex ?? 0]}` : 'waiting…'}
                          {waveHere && <><br /><b style={{ color: 'var(--t-00ff88, #00ff88)' }}><Icon emoji="🌊" /> GREEN WAVE ACTIVE</b></>}
                        </Popup>
                      </Marker>
                      {waveHere && (
                        <Circle center={[loc.lat, loc.lng]} radius={160}
                          pathOptions={{ color: 'var(--t-00ff88, #00ff88)', weight: 2, opacity: 0.9, fillColor: 'var(--t-00ff88, #00ff88)', fillOpacity: 0.15 }} />
                      )}
                    </Fragment>
                  );
                })}

                {/* Green wave routes + moving vehicles */}
                {(greenWaves || []).map(w => {
                  const pts = w.hops.map(h => CENTER_LOCATIONS[h.center]).filter(Boolean).map(p => [p.lat, p.lng]);
                  const vp = wavePos(w);
                  return (
                    <Fragment key={`wave-${w.id}`}>
                      <Polyline positions={pts}
                        pathOptions={{ color: 'var(--t-00ffcc, #00ffcc)', weight: 4, opacity: 0.8, dashArray: '12 8' }} />
                      {vp && (
                        <Marker position={vp} icon={vehicleIcon(w.icon, 'preempted')}>
                          <Popup><b><Icon emoji="🌊" /> Green Wave <EmojiText text={w.icon} /></b><br />
                            {w.hops.map((h, i) => `J${i + 1}: ${h.status}`).join(' · ')}</Popup>
                        </Marker>
                      )}
                    </Fragment>
                  );
                })}

                {/* Stations — hospitals, fire stations, police stations */}
                {Object.entries(STATIONS).flatMap(([type, list]) => list.map(h => (
                  <Marker
                    key={h.id}
                    position={[h.lat, h.lng]}
                    icon={stationIcon(type, type === selectedVehicle && h.id === selectedStation)}
                    eventHandlers={{ click: () => { setSelectedVehicle(type); setSelectedStation(h.id); } }}
                  >
                    <Popup>
                      <b style={{ color: 'var(--t-ff6666, #ff6666)' }}><EmojiText text={STATION_STYLE[type].symbol} /> {h.name}</b><br />
                      → {LANE_DIRS[hospitalToLane(h, activeNode)]} lane approach
                    </Popup>
                  </Marker>
                )))}

                {/* Dispatched vehicles moving on the map */}
                {(dispatches || []).map(d => {
                  const h = ALL_STATIONS.find(x => x.name === d.hospital);
                  return (
                    <Fragment key={d.id}>
                      {h && (
                        <Polyline
                          positions={[[h.lat, h.lng], [activeNode.lat, activeNode.lng]]}
                          pathOptions={{
                            color: PHASE_META[d.phase]?.color || 'var(--t-ffcc00, #ffcc00)',
                            weight: 3, opacity: 0.7, dashArray: '8 8',
                          }}
                        />
                      )}
                      <Marker position={vehiclePos(d)} icon={vehicleIcon(d.icon, d.phase)}>
                        <Popup>
                          <b><EmojiText text={d.icon} /> {d.label}</b><br />
                          <EmojiText text={PHASE_META[d.phase]?.text} /><br />
                          ETA: {Math.max(d.eta, 0)}s · via {LANE_DIRS[d.lane]} lane
                        </Popup>
                      </Marker>
                    </Fragment>
                  );
                })}

                {/* Ambulance corridor route */}
                {corridorActive && (() => {
                  const ch = ALL_STATIONS.find(x => x.name === corridor.hospital) || station;
                  return (
                    <Polyline
                      positions={[[ch.lat, ch.lng], [activeNode.lat, activeNode.lng]]}
                      pathOptions={{ color: 'var(--t-ff3344, #ff3344)', weight: 5, opacity: 0.9, dashArray: '10 8' }}
                    />
                  );
                })()}
              </MapContainer>
            </div>
            </div>
          </GlassCard>
        </div>

        {/* ── Right panel: Ambulance Access ── */}
        <div className="w-full lg:w-80 lg:shrink-0 flex flex-col gap-3 lg:justify-between">
          <GlassCard delay={0.15} glowColor="rgba(255,50,50,0.2)">
            <div className="p-4">
              <div className="flex items-center gap-2 mb-3">
                <div className="w-1 h-4 rounded-full bg-red-400" />
                <h2 className="text-xs font-mono text-gray-400 uppercase tracking-widest">Emergency Fleet</h2>
              </div>

              {/* Station inventory — units ready to leave */}
              <div className="grid grid-cols-3 gap-1.5 mb-3">
                {VEHICLE_BTNS.map(({ id, icon, label }) => {
                  const f = fleet?.[id] || { ready: 0, total: 0 };
                  const selected = selectedVehicle === id;
                  return (
                    <button key={id} onClick={() => setSelectedVehicle(id)}
                      className="rounded-lg py-2 flex flex-col items-center gap-0.5 transition-all"
                      style={{
                        background: selected ? 'rgba(255,50,50,0.1)' : 'var(--chip-bg, rgba(255,255,255,0.03))',
                        border: `1px solid ${selected ? 'rgba(255,50,50,0.4)' : 'var(--line, rgba(255,255,255,0.07))'}`,
                      }}>
                      <span className="text-base"><Icon emoji={icon} /></span>
                      <span className="text-xs font-mono font-bold"
                        style={{ color: f.ready > 0 ? 'var(--t-00ff88, #00ff88)' : 'var(--t-ff4444, #ff4444)' }}>
                        {f.ready}/{f.total}
                      </span>
                      <span className="text-xs font-mono" style={{ fontSize: '9px', color: selected ? 'var(--t-ff8888, #ff8888)' : 'var(--t-556, #556)' }}>
                        {f.ready > 0 ? 'READY' : 'ALL OUT'}
                      </span>
                    </button>
                  );
                })}
              </div>
              {/* Station list — follows selected vehicle type */}
              <div className="text-xs font-mono text-gray-600 mb-1.5">
                Dispatch from {selectedVehicle === 'ambulance' ? 'hospital' : selectedVehicle === 'fire' ? 'fire station' : 'police station'}:
              </div>
              <div className="flex flex-col gap-1.5 mb-3">
                {STATIONS[selectedVehicle].map(h => (
                  <button key={h.id} onClick={() => setSelectedStation(h.id)}
                    className="text-left px-3 py-1.5 rounded-lg text-xs font-mono transition-all"
                    style={{
                      background: h.id === selectedStation ? 'rgba(255,50,50,0.08)' : 'var(--chip-bg, rgba(255,255,255,0.03))',
                      border: `1px solid ${h.id === selectedStation ? 'rgba(255,50,50,0.3)' : 'var(--line, rgba(255,255,255,0.07))'}`,
                      color: h.id === selectedStation ? 'var(--t-ff8888, #ff8888)' : 'var(--t-778, #778)',
                    }}>
                    <EmojiText text={STATION_STYLE[selectedVehicle].symbol} /> {h.name}
                    <span className="block text-gray-700" style={{ fontSize: '9px' }}>→ {LANE_DIRS[hospitalToLane(h, activeNode)]} lane approach</span>
                  </button>
                ))}
              </div>

              <motion.button
                whileTap={isLive && canControl(session) ? { scale: 0.96 } : {}}
                onClick={dispatchUnit}
                disabled={!isLive || !canControl(session) || (fleet?.[selectedVehicle]?.ready ?? 0) <= 0}
                className="w-full py-2.5 rounded-xl text-xs font-bold font-mono mb-1"
                style={{
                  background: isLive && canControl(session) && (fleet?.[selectedVehicle]?.ready ?? 0) > 0
                    ? 'linear-gradient(135deg,#cc0022,#ff4444)' : 'var(--chip-bg, rgba(255,255,255,0.03))',
                  color: isLive && canControl(session) && (fleet?.[selectedVehicle]?.ready ?? 0) > 0 ? 'var(--t-fff, #fff)' : 'var(--t-556, #556)',
                  cursor: isLive && canControl(session) ? 'pointer' : 'not-allowed',
                  boxShadow: isLive && canControl(session) ? '0 0 20px rgba(255,40,40,0.25)' : 'none',
                }}>
                {requesting ? 'DISPATCHING…' : <><EmojiText text={VEHICLE_BTNS.find(v => v.id === selectedVehicle)?.icon} /> DISPATCH UNIT</>}
              </motion.button>
              <div className="text-xs font-mono text-gray-700 text-center mb-2" style={{ fontSize: '9px' }}>
                corridor auto-opens 20s before arrival · camera locks at 10s
              </div>
              {!isLive && <div className="text-xs font-mono text-yellow-600 text-center">backend offline — dispatch unavailable</div>}
              {isLive && !canControl(session) && <div className="text-xs font-mono text-gray-700 text-center">viewer role — read only</div>}
            </div>
          </GlassCard>

          {/* Weather */}
          <GlassCard delay={0.18} glowColor="rgba(56,189,248,0.2)">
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
                      <motion.div key={weather.temp} initial={{ opacity: 0.6 }} animate={{ opacity: 1 }}
                        className="text-xl font-bold font-mono text-white">{weather.temp}°C</motion.div>
                      <div className="text-xs font-mono text-gray-500 truncate">{weatherMeta(weather.code).label}</div>
                    </div>
                    {weather.rainChance !== null && (
                      <div className="ml-auto text-right shrink-0">
                        <motion.div key={weather.rainChance} initial={{ opacity: 0.6 }} animate={{ opacity: 1 }}
                          className="text-xs font-mono font-bold" style={{ color: 'var(--t-38bdf8, #38bdf8)' }}>{weather.rainChance}%</motion.div>
                        <div className="text-xs font-mono text-gray-700" style={{ fontSize: '9px' }}>rain</div>
                      </div>
                    )}
                  </div>
                  <div className="flex items-center gap-2 text-xs font-mono text-gray-500">
                    <span className="flex items-center gap-1">
                      <span className="w-2 h-2 rounded-full shrink-0" style={{ background: '#38bdf8' }} />
                      <motion.span key={weather.humidity} initial={{ opacity: 0.6 }} animate={{ opacity: 1 }}>{weather.humidity}% hum</motion.span>
                    </span>
                    <span className="flex items-center gap-1 ml-auto">
                      <span className="w-2 h-2 rounded-full shrink-0" style={{ background: '#8ec5ff' }} />
                      <motion.span key={weather.wind} initial={{ opacity: 0.6 }} animate={{ opacity: 1 }}>{weather.wind} km/h</motion.span>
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

          {/* Active missions */}
          {(dispatches || []).length > 0 && (
            <GlassCard delay={0.1} glowColor="rgba(255,120,0,0.2)">
              <div className="p-4">
                <div className="flex items-center gap-2 mb-3">
                  <div className="w-1 h-4 rounded-full bg-orange-400" />
                  <h2 className="text-xs font-mono text-gray-400 uppercase tracking-widest">Active Missions</h2>
                </div>
                <div className="flex flex-col gap-2">
                  {dispatches.map(d => {
                    const meta = PHASE_META[d.phase] || PHASE_META.enroute;
                    const prog = Math.min(100, Math.round(((d.totalEta - Math.max(d.eta, 0)) / d.totalEta) * 100));
                    return (
                      <motion.div key={d.id} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }}
                        className="rounded-xl p-2.5"
                        style={{ background: 'var(--chip-bg, rgba(255,255,255,0.03))', border: `1px solid color-mix(in srgb, ${meta.color} 20%, transparent)` }}>
                        <div className="flex items-center gap-2">
                          <motion.span animate={d.phase !== 'enroute' ? { scale: [1, 1.2, 1] } : {}}
                            transition={{ duration: 0.6, repeat: Infinity }} className="text-base"><EmojiText text={d.icon} /></motion.span>
                          <div className="flex-1 min-w-0">
                            <div className="text-xs font-mono font-bold truncate" style={{ color: meta.color }}><EmojiText text={meta.text} /></div>
                            <div className="text-xs font-mono text-gray-600 truncate" style={{ fontSize: '9px' }}>
                              {d.label} · {d.hospital} · {LANE_DIRS[d.lane]} lane
                            </div>
                          </div>
                          <motion.span key={d.eta} initial={{ opacity: 0.6 }} animate={{ opacity: 1 }}
                            className="text-sm font-mono font-bold shrink-0" style={{ color: meta.color }}>
                            {d.eta > 0 ? `${d.eta}s` : '—'}
                          </motion.span>
                        </div>
                        <div className="mt-1.5 h-1 rounded-full bg-white/5 overflow-hidden">
                          <motion.div className="h-full rounded-full"
                            animate={{ width: `${prog}%` }}
                            style={{ background: `linear-gradient(90deg, color-mix(in srgb, ${meta.color} 53%, transparent), ${meta.color})` }} />
                        </div>
                      </motion.div>
                    );
                  })}
                </div>
              </div>
            </GlassCard>
          )}

          {/* Green Wave — multi-junction corridor */}
          <GlassCard delay={0.2} glowColor="rgba(0,255,200,0.2)">
            <div className="p-4">
              <div className="flex items-center gap-2 mb-3">
                <div className="w-1 h-4 rounded-full" style={{ background: 'var(--t-00ffcc, #00ffcc)' }} />
                <h2 className="text-xs font-mono text-gray-400 uppercase tracking-widest"><Icon emoji="🌊" /> Green Wave</h2>
              </div>

              {(greenWaves || []).length > 0 ? (
                <div className="flex flex-col gap-2">
                  {greenWaves.map(w => (
                    <div key={w.id} className="rounded-xl p-2.5"
                      style={{ background: 'rgba(0,255,200,0.04)', border: '1px solid rgba(0,255,200,0.2)' }}>
                      <div className="flex items-center gap-2 mb-2">
                        <motion.span animate={{ x: [0, 4, 0] }} transition={{ duration: 0.8, repeat: Infinity }}><EmojiText text={w.icon} /></motion.span>
                        <span className="text-xs font-bold font-mono" style={{ color: 'var(--t-00ffcc, #00ffcc)' }}>WAVE #{w.id} ROLLING</span>
                      </div>
                      <div className="flex flex-col gap-1">
                        {w.hops.map((h, i) => {
                          const c = CENTERS.find(x => x.id === h.center);
                          return (
                            <div key={i} className="flex items-center gap-2 text-xs font-mono">
                              <span className="w-2 h-2 rounded-full shrink-0" style={{ background: HOP_COLORS[h.status] }} />
                              <span className="text-gray-500 truncate">{c?.name || h.center}</span>
                              <span className="ml-auto shrink-0" style={{ color: HOP_COLORS[h.status] }}>
                                {h.status === 'pending' && h.eta > 0 ? `${h.eta}s` : h.status.toUpperCase()}
                              </span>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <>
                  <div className="text-xs font-mono text-gray-600 mb-1.5">Route:</div>
                  <div className="flex flex-col gap-1.5 mb-3">
                    {WAVE_PRESETS.map(p => (
                      <button key={p.id} onClick={() => setWavePreset(p.id)}
                        className="text-left px-3 py-1.5 rounded-lg text-xs font-mono transition-all"
                        style={{
                          background: p.id === wavePreset ? 'rgba(0,255,200,0.07)' : 'var(--chip-bg, rgba(255,255,255,0.03))',
                          border: `1px solid ${p.id === wavePreset ? 'rgba(0,255,200,0.3)' : 'var(--line, rgba(255,255,255,0.07))'}`,
                          color: p.id === wavePreset ? 'var(--t-00ffcc, #00ffcc)' : 'var(--t-778, #778)',
                          fontSize: '10px',
                        }}>
                        {p.label}
                      </button>
                    ))}
                  </div>
                  <motion.button
                    whileTap={isLive && canControl(session) ? { scale: 0.96 } : {}}
                    onClick={startWave}
                    disabled={!isLive || !canControl(session)}
                    className="w-full py-2.5 rounded-xl text-xs font-bold font-mono"
                    style={{
                      background: isLive && canControl(session) ? 'linear-gradient(135deg,#008866,#00ffcc)' : 'var(--chip-bg, rgba(255,255,255,0.03))',
                      color: isLive && canControl(session) ? 'var(--t-04231c, #04231c)' : 'var(--t-556, #556)',
                      cursor: isLive && canControl(session) ? 'pointer' : 'not-allowed',
                      boxShadow: isLive && canControl(session) ? '0 0 20px rgba(0,255,200,0.25)' : 'none',
                    }}>
                    {waveStarting ? 'STARTING…' : <><Icon emoji="🌊" /> START GREEN WAVE (<EmojiText text={VEHICLE_BTNS.find(v => v.id === selectedVehicle)?.icon} />)</>}
                  </motion.button>
                  <div className="text-xs font-mono text-gray-700 text-center mt-1.5" style={{ fontSize: '9px' }}>
                    each junction opens 20s before the vehicle arrives, in sequence
                  </div>
                </>
              )}
            </div>
          </GlassCard>
        </div>
        </div>
      </div>
      <Footer />
    </div>
  );
}
