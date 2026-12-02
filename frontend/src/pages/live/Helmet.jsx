import { Fragment, useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { useNavigate } from 'react-router-dom';
import GlassCard from '../../components/ui/GlassCard.jsx';
import { getSession, logout, isHQ } from '../../utils/auth.js';
import { stopLiveDetection } from '../../utils/videoFeedStore.js';
import { useVideoFeeds } from '../../utils/videoFeedStore.js';
import { useDetectionSocket } from '../../utils/detectionApi.js';
import Icon from '../../components/ui/Icon.jsx';
import Footer from '../../components/Footer.jsx';

// Maps camera slot number (1-4) to the lane key used by the 4-lane upload flow.
const SLOT_LANE = { 1: 'north', 2: 'south', 3: 'east', 4: 'west' };

/**
 * Simple solid-white helmet glyph for the nav logo — used instead of the
 * 🪖 emoji so the icon renders as a clean, fully-white shape in the box
 * regardless of platform emoji styling.
 */
function HelmetIcon({ size = 18 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 20 20" fill="none" className="shrink-0">
      <path
        d="M2.5 14.5C2.5 8.5 5.8 4 10 4s7.5 4.5 7.5 10.5H2.5Z"
        fill="white"
      />
      <rect x="1.5" y="14.5" width="17" height="2.4" rx="1.2" fill="white" />
      <rect x="8.7" y="1.5" width="2.6" height="3" rx="1" fill="white" />
    </svg>
  );
}

/**
 * HELMET DETECTION
 * Design-only pass: 4-camera grid lives inside one big Detection Report
 * card, with a separate stats strip underneath. Upload/analyze wiring
 * intentionally left out — to be added later.
 */
export default function Helmet() {
  const navigate = useNavigate();
  const session = getSession();
  const feeds = useVideoFeeds();
  // Running backend detection session (if Run Detection has started) — this is
  // what carries the live annotated MJPEG streams. The Helmet AI page now shows
  // the exact same feed as the Live Monitor page (same session, same stream)
  // instead of a separate helmet-only stream. Falls back to the raw uploaded
  // video if detection hasn't started yet.
  const detectionSession = feeds.session;

  // Live counts/signal data for every camera in the active session, pushed
  // over its websocket ~2x/sec (see backend/Source Code/backend/routes.py) —
  // same feed the Live Monitor page reads to drive its stat boxes.
  const wsSnapshot = useDetectionSocket(detectionSession?.id);

  // Keep the very latest snapshot in a ref (no re-render), and copy it into
  // displayed state on a steady 1s tick. This decouples the Stats card's
  // refresh cadence from however often the backend happens to push a
  // websocket frame (~0.5s) or from React re-render timing — the numbers
  // shown always reflect the latest model output, but visibly update once
  // per second.
  const latestSnapshotRef = useRef(wsSnapshot);
  latestSnapshotRef.current = wsSnapshot;

  const [riderStats, setRiderStats] = useState({ helmetCount: 0, noHelmetCount: 0 });

  useEffect(() => {
    const computeFromSnapshot = (snapshot) => {
      const cams = snapshot?.cameras || [];
      const helmetCount = cams.reduce((sum, c) => sum + (c.emergencyCounts?.Helmet || 0), 0);
      const noHelmetCount = cams.reduce((sum, c) => sum + (c.emergencyCounts?.NHelmet || 0), 0);
      return { helmetCount, noHelmetCount };
    };

    // Set immediately so the first paint isn't stuck on zeros for a full
    // second, then refresh every 1s off the latest snapshot in the ref.
    setRiderStats(computeFromSnapshot(latestSnapshotRef.current));
    const id = setInterval(() => {
      setRiderStats(computeFromSnapshot(latestSnapshotRef.current));
    }, 1000);
    return () => clearInterval(id);
  }, [detectionSession?.id]);

  // Sum Helmet / NHelmet across every camera's cumulative unique-track
  // counts (state.emg_unique_counts on the backend) to get junction-wide
  // rider stats: total riders seen, how many wore a helmet, how many
  // didn't, and the resulting compliance percentage.
  const { helmetCount, noHelmetCount } = riderStats;
  const totalRiders = helmetCount + noHelmetCount;
  const compliancePct = totalRiders > 0 ? Math.round((helmetCount / totalRiders) * 100) : null;

  // Resolve which (if any) feed should play in a given camera slot, and
  // whether it's the live detection stream (isStream) or the raw upload.
  const feedForSlot = (slotId) => {
    if (detectionSession) {
      if (detectionSession.mode === 'single') {
        return slotId === 1 ? { url: detectionSession.single, isStream: true } : null;
      }
      const url = detectionSession.lanes[SLOT_LANE[slotId]];
      return url ? { url, isStream: true } : null;
    }
    if (feeds.mode === 'single') return slotId === 1 ? { url: feeds.single, isStream: false } : null;
    if (feeds.mode === 'four') {
      const url = feeds.lanes[SLOT_LANE[slotId]];
      return url ? { url, isStream: false } : null;
    }
    return null;
  };

  const isSingleFeed = (detectionSession ? detectionSession.mode : feeds.mode) === 'single';

  // One camera tile — shared by both the single-feed view and the 2x2 grid.
  // Called as a plain function (renderCameraTile(...)), NOT as <CameraTile/>:
  // a component defined inside this page gets a brand-new identity on every
  // render (this page re-renders ~2x/sec on websocket updates), which made
  // React unmount/remount each tile's <img> every time — reopening the
  // video stream over and over. As a function call its elements are
  // reconciled in place, so the stream connection stays open.
  function renderCameraTile(slot, tall) {
    const feed = feedForSlot(slot.id);
    return (
      <div
        className="relative rounded-xl flex flex-col items-center justify-center gap-3 w-full overflow-hidden"
        style={{
          aspectRatio: tall ? undefined : '16 / 9',
          height: tall ? '100%' : undefined,
          border: feed ? 'none' : '2px dashed rgba(255,255,255,0.12)',
          background: 'var(--chip-bg, rgba(255,255,255,0.03))',
        }}>
        <span className={`absolute top-3 left-3 z-10 text-xs font-mono ${feed ? 'cam-osd' : 'text-gray-300'}`}>
          {slot.label}
        </span>

        {feed ? (
          <>
            {feed.isStream ? (
              // MJPEG multipart stream from the detection backend, with vehicle
              // and helmet/no-helmet detection boxes drawn in — a plain <img>
              // tag, not <video>, is how the browser plays multipart/x-mixed-replace.
              <img
                key={feed.url}
                src={feed.url}
                alt={slot.label}
                className="absolute inset-0 w-full h-full object-cover"
              />
            ) : (
              <video
                key={feed.url}
                src={feed.url}
                autoPlay
                loop
                muted
                playsInline
                className="absolute inset-0 w-full h-full object-cover"
              />
            )}
            <div className="absolute top-3 right-3 z-10 flex items-center gap-2 cam-osd">
              <motion.span animate={{ opacity: [1, 0.3, 1] }} transition={{ duration: 2, repeat: Infinity, ease: 'easeInOut' }}
                className="w-2.5 h-2.5 rounded-full" style={{ background: '#ef4444' }} />
              <span className="text-xs font-mono">LIVE</span>
            </div>
          </>
        ) : (
          <>
            <motion.div animate={{ opacity: [0.3, 1, 0.3] }} transition={{ duration: 2, repeat: Infinity, delay: slot.id * 0.15 }}
              className="text-3xl"><Icon emoji="🪖" /></motion.div>
            <div className="text-xs font-mono text-gray-600">Awaiting video</div>
          </>
        )}
      </div>
    );
  }

  const navItems = [
    { label: 'Home', path: '/home' }, { label: 'Overview', path: '/live/overview' }, { label: 'Monitor', path: '/live/monitor' },
    { label: 'City Map', path: '/live/map' }, { label: 'Helmet AI', path: '/live/helmet' },
    { label: 'SDG', path: '/live/sdg' }, { label: 'Analytics', path: '/live/analytics' },
    ...(isHQ(getSession()) ? [{ label: 'HQ Centers', path: '/live/centers' }] : []),
  ];

  // Placeholder slots for the 4-camera grid — no file/report state yet,
  // upload + run wiring will be added later.
  const cameraSlots = [
    { id: 1, label: 'Camera 1' },
    { id: 2, label: 'Camera 2' },
    { id: 3, label: 'Camera 3' },
    { id: 4, label: 'Camera 4' },
  ];

  const stats = [
    { v: totalRiders > 0 ? totalRiders : '—', l: 'Riders', c: 'var(--t-00f5ff, #00f5ff)' },
    { v: totalRiders > 0 ? helmetCount : '—', l: 'Helmet', c: 'var(--t-00ff88, #00ff88)' },
    { v: totalRiders > 0 ? noHelmetCount : '—', l: 'No helmet', c: 'var(--t-ff4444, #ff4444)' },
    { v: compliancePct !== null ? `${compliancePct}%` : '—', l: 'Compliance', c: 'var(--t-ffcc00, #ffcc00)' },
  ];

  return (
    <div className="min-h-screen flex flex-col" style={{ background: 'var(--page-bg, #04040f)', fontFamily: "'Space Mono',monospace" }}>

      {/* Nav */}
      <motion.nav initial={false}
        className="relative z-10 flex items-center justify-between px-8 py-4">
        <div className="flex items-center gap-3 cursor-pointer" onClick={() => navigate('/live/overview')}>
          <div className="w-9 h-9 rounded-[7px] flex items-center justify-center"
            style={{ background: 'linear-gradient(135deg,#0050ff,#8000ff)', boxShadow: '0 0 20px rgba(0,80,255,0.4)' }}>
            <HelmetIcon size={18} />
          </div>
          <span className="text-lg font-bold text-white" style={{ fontFamily: "'Orbitron',monospace" }}>URBAN EYE</span>
        </div>
        <div className="flex items-center gap-2">
          {navItems.map(({ label, path }) => (
            <button key={path} onClick={() => { if (label === 'Home') stopLiveDetection(); navigate(path); }}
              className={`relative overflow-hidden text-xs font-mono px-3 py-1.5 rounded-lg transition-colors nav-btn${path === '/live/helmet' ? ' nav-btn-active' : ''}`}
              style={{ color: path === '/live/helmet' ? '#ffffff' : 'var(--t-9ca3af, #9ca3af)' }}>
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
          <h1 className="text-2xl font-black text-white" style={{ fontFamily: "'Orbitron',monospace" }}><Icon emoji="🪖" /> Helmet Detection AI</h1>
          <p className="text-xs font-mono text-gray-400 mt-1">
            {isSingleFeed ? 'Single feed' : '4-camera junction feed'} — AI flags riders without helmets & generates e-challans
          </p>
        </motion.div>

        {/* ── Detection Report — big card holding the 4-camera grid ── */}
        <GlassCard delay={0.1} glowColor="rgba(255,204,0,0.15)">
          <div className="p-5">
            <div className="flex items-center gap-2 mb-4">
              <div className="w-1 h-4 rounded-full bg-red-500" />
              <h2 className="text-xs font-mono text-gray-400 uppercase tracking-widest">Detection Report</h2>
            </div>

            {isSingleFeed ? (
              // Single uploaded feed — one big tile, no empty camera slots.
              <div style={{ aspectRatio: '16 / 9' }}>
                {renderCameraTile(cameraSlots[0], true)}
              </div>
            ) : (
              // No upload yet, or 4 lane feeds uploaded — 2x2 grid of camera slots.
              <div className="grid grid-cols-2 gap-4">
                {cameraSlots.map((slot) => (
                  <Fragment key={slot.id}>{renderCameraTile(slot, false)}</Fragment>
                ))}
              </div>
            )}
          </div>
        </GlassCard>

        {/* ── Stats — separate strip under the big box ── */}
        <div className="mt-4">
          <GlassCard delay={0.2} glowColor="rgba(0,245,255,0.15)">
            <div className="p-5">
              <div className="flex items-center gap-2 mb-4">
                <div className="w-1 h-4 rounded-full bg-yellow-400" />
                <h2 className="text-xs font-mono text-gray-400 uppercase tracking-widest">Stats</h2>
              </div>
              <div className="grid grid-cols-4 gap-2">
                {stats.map((s, i) => (
                  <div key={i} className="rounded-lg py-6 text-center" style={{ background: 'var(--chip-bg, rgba(255,255,255,0.03))' }}>
                    <motion.div key={s.v} initial={{ opacity: 0.6 }} animate={{ opacity: 1 }}
                      className="text-3xl font-bold font-mono" style={{ color: s.c }}>{s.v}</motion.div>
                    <div className="text-xs font-mono text-gray-300 mt-1.5 tracking-wide" style={{ fontSize: '11px' }}>{s.l}</div>
                  </div>
                ))}
              </div>
            </div>
          </GlassCard>
        </div>

        <div className="text-center text-xs font-mono text-gray-700 mt-6" style={{ fontSize: '10px' }}>
          Detection engine: simulated results until the helmet model (YOLOv8 custom-trained) is integrated in backend/engine/helmet.py
        </div>
      </div>
      <Footer />
    </div>
  );
}
