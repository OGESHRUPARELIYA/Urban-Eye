import { useEffect, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { useNavigate } from 'react-router-dom';
import { useTheme } from '../../theme.js';
import { setSingleFeed, setLaneFeeds, setDetectionSession } from '../../utils/videoFeedStore.js';
import { createSession, submitRoi, startSession, deleteSession, waitForStreamsReady } from '../../utils/detectionApi.js';
import { generateVideoThumbnail } from '../../utils/videoThumbnail.js';
import { getCachedRoi, setCachedRoi } from '../../utils/roiCache.js';
import RoiSelectorModal from './RoiSelectorModal.jsx';
import { listCombos, saveCombo, touchCombo, deleteCombo } from '../../utils/comboStore.js';

const LANES = [
  { key: 'north', label: 'North Lane' },
  { key: 'south', label: 'South Lane' },
  { key: 'east',  label: 'East Lane'  },
  { key: 'west',  label: 'West Lane'  },
];

// Bespoke SVG icons — replacing the 🎬 / 🎞️ / ⏳ emoji this modal used to
// fall back on, so it matches the hand-drawn icon language used in the
// dashboard Navbar and the Landing/Home pages instead of OS-rendered glyphs.
function VideoClipIcon({ size = 20, color = 'currentColor' }) {
  return (
    <svg width={size} height={size} viewBox="0 0 20 20" fill="none">
      <rect x="1.5" y="4" width="13.5" height="12" rx="2" fill={color} />
      <path d="M15 8.2L18.5 5.8V14.2L15 11.8V8.2Z" fill={color} />
      <path d="M6.8 8L11 10L6.8 12V8Z" fill={color === 'currentColor' ? '#0a0a20' : '#0a0a20'} />
    </svg>
  );
}
function SingleClipIcon({ size = 22, color = 'currentColor' }) {
  return (
    <svg width={size} height={size} viewBox="0 0 18 18" fill="none">
      <rect x="1.5" y="1.5" width="15" height="15" rx="2.5" stroke={color} strokeWidth="1.4" />
      <path d="M7 6L12.5 9L7 12V6Z" fill={color} />
    </svg>
  );
}
function GridFourIcon({ size = 22, color = 'currentColor' }) {
  return (
    <svg width={size} height={size} viewBox="0 0 18 18" fill="none">
      <rect x="1" y="1" width="7" height="7" rx="1.5" fill={color} />
      <rect x="10" y="1" width="7" height="7" rx="1.5" fill={color} opacity="0.55" />
      <rect x="1" y="10" width="7" height="7" rx="1.5" fill={color} opacity="0.55" />
      <rect x="10" y="10" width="7" height="7" rx="1.5" fill={color} />
    </svg>
  );
}
function SpinnerIcon({ size = 16, color = 'currentColor' }) {
  return (
    <svg width={size} height={size} viewBox="0 0 20 20" fill="none" className="animate-spin">
      <circle cx="10" cy="10" r="7.5" stroke={color} strokeWidth="2" opacity="0.25" />
      <path d="M17.5 10a7.5 7.5 0 0 0-7.5-7.5" stroke={color} strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}

function formatSize(bytes) {
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/**
 * DropSlot — a drag-and-drop target used for both single-feed mode and
 * each of the 4 lane feeds. Shows a dashed drop box until a file is
 * picked, then collapses into a thin file-info rectangle (with a
 * hover-reveal remove button) instead.
 */
function DropSlot({ label, file, onPick, accent, compact, number, thumbnail }) {
  const inputRef = useRef(null);
  const [dragging, setDragging] = useState(false);

  const handleFiles = (fileList) => {
    const f = fileList?.[0];
    if (f) onPick(f);
  };

  if (file) {
    return (
      <div className="flex items-center gap-0">
        <div
          className="flex-1 min-w-0 flex items-center gap-3 px-4 py-3 rounded-xl"
          style={{ background: 'var(--chip-bg, rgba(255,255,255,0.03))', border: '1px solid var(--line, rgba(255,255,255,0.08))' }}
        >
          <input
            ref={inputRef}
            type="file"
            accept="video/*"
            className="hidden"
            onChange={(e) => handleFiles(e.target.files)}
          />

          <div
            className="w-9 h-9 rounded-md flex items-center justify-center text-sm font-mono font-bold shrink-0"
            style={{ background: 'var(--icon-chip-bg, rgba(255,255,255,0.08))', color: 'var(--icon-chip-fg, #9ca3af)' }}
          >
            {number ?? <VideoClipIcon size={16} color="var(--icon-chip-fg, #9ca3af)" />}
          </div>

          <div
            className="w-11 h-9 rounded-md overflow-hidden shrink-0 flex items-center justify-center"
            style={{ background: 'var(--icon-chip-bg, rgba(255,255,255,0.08))', border: '1px solid var(--line, rgba(255,255,255,0.08))' }}
          >
            {thumbnail ? (
              <img src={thumbnail} alt="" className="w-full h-full object-cover" />
            ) : (
              <SpinnerIcon size={16} color="#6b7280" />
            )}
          </div>

          <div className="flex-1 min-w-0">
            <div className="text-xs font-mono font-bold text-gray-300">{label}</div>
            <div className="text-xs font-mono truncate text-gray-400">
              {file.name} · {formatSize(file.size)}
            </div>
          </div>

          <button
            onClick={() => onPick(null)}
            className="w-9 h-9 rounded-full flex items-center justify-center text-gray-400 hover:text-white transition-colors shrink-0"
            style={{ background: 'var(--chip-bg, rgba(255,255,255,0.05))', border: '1px solid var(--line, rgba(255,255,255,0.08))' }}
          >
            ✕
          </button>
        </div>
      </div>
    );
  }

  return (
    <div
      onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
      onDragLeave={() => setDragging(false)}
      onDrop={(e) => { e.preventDefault(); setDragging(false); handleFiles(e.dataTransfer.files); }}
      onClick={() => inputRef.current?.click()}
      className={`flex flex-col items-center justify-center gap-2 rounded-xl cursor-pointer transition-all text-center px-6 ${compact ? 'py-4' : 'py-8'}`}
      style={{
        minHeight: compact ? 92 : 176,
        background: dragging ? `color-mix(in srgb, ${accent} 8%, transparent)` : 'var(--chip-bg, rgba(255,255,255,0.03))',
        border: `1.5px dashed ${dragging ? `color-mix(in srgb, ${accent} 53%, transparent)` : 'var(--line-strong, rgba(255,255,255,0.12))'}`,
      }}
    >
      <input
        ref={inputRef}
        type="file"
        accept="video/*"
        className="hidden"
        onChange={(e) => handleFiles(e.target.files)}
      />

      <div
        className={`rounded-xl flex items-center justify-center shrink-0 ${compact ? 'w-9 h-9' : 'w-12 h-12'}`}
        style={{ background: 'var(--chip-bg, rgba(255,255,255,0.05))' }}
      >
        <VideoClipIcon size={compact ? 18 : 24} color={accent} />
      </div>

      <div className={`font-mono font-bold text-gray-300 ${compact ? 'text-xs' : 'text-sm'}`}>{label}</div>
      <div className="text-xs font-mono truncate max-w-full" style={{ color: '#9ca3af' }}>
        Click or drop a video file
      </div>
    </div>
  );
}

/**
 * MultiDropzone — a single shared drag-and-drop box used for 4-lane mode.
 * Accepts one or more files at a time and assigns them to the next empty
 * lane slots in order. Stays visible until all 4 lanes are filled.
 */
function MultiDropzone({ remaining, onPickFiles, accent }) {
  const inputRef = useRef(null);
  const [dragging, setDragging] = useState(false);

  const handleFiles = (fileList) => {
    const files = Array.from(fileList || []).slice(0, remaining);
    if (files.length) onPickFiles(files);
  };

  return (
    <div
      onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
      onDragLeave={() => setDragging(false)}
      onDrop={(e) => { e.preventDefault(); setDragging(false); handleFiles(e.dataTransfer.files); }}
      onClick={() => inputRef.current?.click()}
      className="flex flex-col items-center justify-center gap-2 rounded-xl cursor-pointer transition-all text-center px-6 py-8"
      style={{
        minHeight: 176,
        background: dragging ? `color-mix(in srgb, ${accent} 8%, transparent)` : 'var(--chip-bg, rgba(255,255,255,0.03))',
        border: `1.5px dashed ${dragging ? `color-mix(in srgb, ${accent} 53%, transparent)` : 'var(--line-strong, rgba(255,255,255,0.12))'}`,
      }}
    >
      <input
        ref={inputRef}
        type="file"
        accept="video/*"
        multiple
        className="hidden"
        onChange={(e) => handleFiles(e.target.files)}
      />

      <div
        className="w-12 h-12 rounded-xl flex items-center justify-center shrink-0"
        style={{ background: 'var(--chip-bg, rgba(255,255,255,0.05))' }}
      >
        <GridFourIcon size={24} color={accent} />
      </div>

      <div className="text-sm font-mono font-bold text-gray-300">Lane Feeds</div>
      <div className="text-xs font-mono truncate max-w-full" style={{ color: '#9ca3af' }}>
        Click or drop {remaining === 4 ? 'up to 4 videos' : `${remaining} more video${remaining === 1 ? '' : 's'}`}
      </div>
    </div>
  );
}

/**
 * SavedComboRow — one previously-run 4-lane set in the picker: a 2×2 of
 * the lane thumbnails, its four file names and how
 * many lanes have a drawn ROI. Clicking it runs detection on it directly.
 */
function SavedComboRow({ combo, index, onRun, onDelete, busy, disabled, accent }) {
  const drawn = (combo.rois || []).filter((r) => Array.isArray(r) && r.length).length;
  return (
    <motion.div
      layout
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: disabled && !busy ? 0.5 : 1, y: 0 }}
      exit={{ opacity: 0, height: 0 }}
      className="group flex items-center gap-3 px-3 py-2.5 rounded-xl"
      style={{ background: 'var(--chip-bg, rgba(255,255,255,0.03))', border: '1px solid var(--line, rgba(255,255,255,0.08))' }}
    >
      <button
        type="button"
        disabled={disabled}
        onClick={onRun}
        className="flex-1 min-w-0 flex items-center gap-3 text-left"
        style={{ cursor: disabled ? 'not-allowed' : 'pointer' }}
      >
        <div className="grid grid-cols-2 gap-0.5 w-[4.5rem] shrink-0 rounded-md overflow-hidden">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="aspect-video" style={{ background: 'var(--icon-chip-bg, rgba(255,255,255,0.08))' }}>
              {combo.thumbs?.[i] && <img src={combo.thumbs[i]} alt="" className="w-full h-full object-cover" />}
            </div>
          ))}
        </div>
        <div className="flex-1 min-w-0">
          <div className="text-xs font-mono font-bold text-gray-300">
            Combo {index + 1}
          </div>
          <div className="text-xs font-mono truncate text-gray-400">
            {combo.files.map((f) => f.name).join(' · ')}
          </div>
          <div className="text-[10px] font-mono mt-0.5" style={{ color: 'var(--t-00ff88, #00ff88)' }}>
            ROI ready · {drawn}/4 drawn{drawn < 4 ? `, ${4 - drawn} full frame` : ''}
          </div>
        </div>
        <span className="shrink-0 text-xs font-mono font-bold flex items-center gap-1.5" style={{ color: accent }}>
          {busy ? <><SpinnerIcon size={14} color={accent} /> Starting…</> : 'Run →'}
        </span>
      </button>
      <button
        type="button"
        onClick={onDelete}
        disabled={disabled}
        title="Remove this combo"
        className="w-8 h-8 rounded-full flex items-center justify-center text-gray-400 hover:text-white transition-colors shrink-0"
        style={{ background: 'var(--chip-bg, rgba(255,255,255,0.05))', border: '1px solid var(--line, rgba(255,255,255,0.08))' }}
      >
        ✕
      </button>
    </motion.div>
  );
}

/**
 * UploadFeedsModal — shown from Home when the user opens Real Time Monitoring.
 * Step 1: choose 1 combined feed or 4 individual lane feeds.
 * Step 2: upload the corresponding file(s), then "Run Detection" carries
 * them into /live/monitor.
 */
export default function UploadFeedsModal({ onClose }) {
  const navigate = useNavigate();
  const [theme] = useTheme();
  const [step, setStep] = useState('select'); // 'select' | 'upload' | 'preparing' | 'roi' | 'starting'
  const [uploadMode, setUploadMode] = useState(null); // 'single' | 'four'
  const [singleFile, setSingleFile] = useState(null);
  const [laneFiles, setLaneFiles] = useState({});
  const [pendingSession, setPendingSession] = useState(null); // { sessionId, cameras } once created
  const [error, setError] = useState(null);
  const [singleThumb, setSingleThumb] = useState(null);
  const [laneThumbs, setLaneThumbs] = useState({}); // { [laneKey]: dataUrl }
  // Saved 4-lane combos (utils/comboStore.js) shown on the first screen.
  const [combos, setCombos] = useState([]);
  // When the current lane files came from a saved combo: its id + the ROI
  // stored with it per lane, used instead of the per-video ROI cache so a
  // lane that was run full-frame stays full-frame.
  const [activeCombo, setActiveCombo] = useState(null); // { id, rois } | null
  // ROI decided for every camera of the session being started (cached or
  // freshly drawn), so the 4-lane set can be saved as a combo once it runs.
  const sessionRoisRef = useRef({});

  useEffect(() => {
    let cancelled = false;
    listCombos().then((list) => { if (!cancelled) setCombos(list); });
    return () => { cancelled = true; };
  }, []);

  // Generate a preview thumbnail (grabbed frame) whenever the single feed
  // file changes. Guarded so a stale async result can't overwrite a newer
  // pick if the user swaps files quickly.
  useEffect(() => {
    if (!singleFile) { setSingleThumb(null); return; }
    let cancelled = false;
    setSingleThumb(null);
    generateVideoThumbnail(singleFile)
      .then((dataUrl) => { if (!cancelled) setSingleThumb(dataUrl); })
      .catch(() => { if (!cancelled) setSingleThumb(null); });
    return () => { cancelled = true; };
  }, [singleFile]);

  // Same idea per-lane: generate a thumbnail for any lane file that
  // doesn't have one yet, and drop thumbnails for lanes that got cleared.
  useEffect(() => {
    setLaneThumbs((prev) => {
      const next = {};
      Object.keys(laneFiles).forEach((key) => { if (prev[key]) next[key] = prev[key]; });
      return next;
    });

    Object.entries(laneFiles).forEach(([key, f]) => {
      setLaneThumbs((prev) => {
        if (prev[key]) return prev; // already have one for this exact pick
        generateVideoThumbnail(f)
          .then((dataUrl) => setLaneThumbs((cur) => (laneFiles[key] === f ? { ...cur, [key]: dataUrl } : cur)))
          .catch(() => {});
        return prev;
      });
    });
  }, [laneFiles]);

  const accent = '#ff3b3b';

  const laneCount = Object.keys(laneFiles).length;
  const canRun = uploadMode === 'single' ? !!singleFile : laneCount === 4;

  const statusLine = uploadMode === 'single'
    ? `${singleFile ? 1 : 0}/1 feed`
    : `${laneCount}/4 lane feeds`;

  // Same idea as statusLine, but for how many of the currently-selected
  // videos already have a saved ROI (see utils/roiCache.js) — so the
  // person can tell up front whether "Run Detection" will need to stop
  // for manual ROI drawing or can go straight through.
  const selectedFiles = uploadMode === 'single'
    ? (singleFile ? [singleFile] : [])
    : Object.values(laneFiles);
  const roiCachedCount = activeCombo
    ? selectedFiles.length
    : selectedFiles.filter((f) => getCachedRoi(f) !== undefined).length;
  const roiReady = selectedFiles.length > 0 && roiCachedCount === selectedFiles.length;
  const roiStatusLine = uploadMode === 'single'
    ? `${roiCachedCount}/1 ROI`
    : `${roiCachedCount}/4 ROI saved`;

  const chooseMode = (id) => {
    setUploadMode(id);
    setStep('upload');
  };

  const goBack = () => {
    setSingleFile(null);
    setLaneFiles({});
    setActiveCombo(null);
    setError(null);
    setStep('select');
  };

  const assignLaneFiles = (files) => {
    setActiveCombo(null);
    setLaneFiles((prev) => {
      const next = { ...prev };
      const emptyKeys = LANES.map((l) => l.key).filter((k) => !next[k]);
      files.slice(0, emptyKeys.length).forEach((f, i) => { next[emptyKeys[i]] = f; });
      return next;
    });
  };

  const removeLaneFile = (key) => {
    setActiveCombo(null);
    setLaneFiles((prev) => {
      const next = { ...prev };
      delete next[key];
      return next;
    });
  };

  // Ordered so index 0..3 always means North/South/East/West for 4-lane mode
  // — the backend labels cameras by this same order (see LANE_LABELS in
  // backend/Source Code/backend/routes.py).
  const orderedFiles = () =>
    uploadMode === 'single' ? [singleFile] : LANES.map((l) => laneFiles[l.key]);

  // `override` is used when running a saved combo straight from the first
  // screen: React state for mode/files/combo hasn't re-rendered yet at that
  // point, so everything this run needs is passed in explicitly.
  const runDetection = async (override) => {
    const mode = override ? 'four' : uploadMode;
    const combo = override ? override.combo : activeCombo;
    const laneMap = override ? override.laneMap : laneFiles;
    if (!override && !canRun) return;
    setError(null);

    // Keep the raw blob playback available too (Helmet AI page still uses
    // it directly) — harmless alongside the detection session below.
    if (mode === 'single') setSingleFeed(singleFile);
    else setLaneFeeds(laneMap);

    setStep('preparing');
    try {
      const files = mode === 'single' ? [singleFile] : LANES.map((l) => laneMap[l.key]);
      const { sessionId, cameras } = await createSession(files);
      sessionRoisRef.current = {};

      // Split cameras into ones whose exact video has a previously drawn
      // ROI saved (see utils/roiCache.js) vs ones that need a fresh
      // manual step. Note: a video that was explicitly skipped last time
      // is intentionally NOT cached, so it lands back in manualCams here
      // and gets asked again.
      const manualCams = [];
      const autoSubmissions = [];
      cameras.forEach((cam) => {
        // A saved combo carries its own ROI per lane (null = full frame),
        // so it never needs the manual step.
        const cached = combo ? (combo.rois?.[cam.index] ?? null) : getCachedRoi(files[cam.index]);
        if (cached === undefined) manualCams.push(cam);
        else {
          sessionRoisRef.current[cam.index] = cached;
          autoSubmissions.push(submitRoi(sessionId, cam.index, cached));
        }
      });
      await Promise.all(autoSubmissions);

      if (manualCams.length === 0) {
        // Every camera reused a cached ROI — no manual step needed at all.
        setStep('starting');
        await finishSession(sessionId, cameras, { mode, files, comboId: combo?.id });
      } else {
        setPendingSession({ sessionId, cameras: manualCams, allCameras: cameras });
        setStep('roi');
      }
    } catch (e) {
      setError(e.message || 'Could not reach the detection server.');
      setStep('upload');
    }
  };

  const finishSession = async (sessionId, cameras, { mode = uploadMode, files = orderedFiles(), comboId } = {}) => {
    await startSession(sessionId);

    // Remember this exact 4-lane set (+ the ROI each lane ended up with) as
    // a combo, so next time it can be picked from the first screen and run
    // directly. Fire-and-forget: storage problems never block detection.
    if (mode === 'four' && files.length === 4) {
      if (comboId) touchCombo(comboId);
      else {
        saveCombo({
          files,
          rois: files.map((_, i) => sessionRoisRef.current[i] ?? null),
          thumbs: LANES.map((l) => laneThumbs[l.key] || null),
        });
      }
    }

    // Keep showing "Starting detection..." until every camera has an
    // actual processed frame ready, instead of navigating straight to
    // Monitor and showing a few seconds of black placeholder tiles while
    // each detector thread spins up.
    await waitForStreamsReady(sessionId, cameras.length);
    setDetectionSession({ sessionId, mode, cameras });
    onClose();
    navigate('/live/monitor');
  };

  // Pick a saved combo on the first screen: load its four videos into the
  // lane slots (so the upload view shows them while it uploads) and run
  // detection on it straight away with its stored ROIs.
  const runCombo = (combo) => {
    const laneMap = {};
    const thumbMap = {};
    LANES.forEach((l, i) => {
      laneMap[l.key] = combo.files[i];
      if (combo.thumbs?.[i]) thumbMap[l.key] = combo.thumbs[i];
    });
    setUploadMode('four');
    setLaneThumbs(thumbMap);
    setLaneFiles(laneMap);
    setActiveCombo({ id: combo.id, rois: combo.rois });
    runDetection({ combo: { id: combo.id, rois: combo.rois }, laneMap });
  };

  const removeCombo = (id) => {
    setCombos((prev) => prev.filter((c) => c.id !== id));
    deleteCombo(id);
  };

  const cancelRoi = () => {
    if (pendingSession) deleteSession(pendingSession.sessionId);
    setPendingSession(null);
    setStep('upload');
  };

  // Called by RoiSelectorModal once every (previously-unseen or skipped)
  // camera has an ROI decision (drawn or skipped): submit each one,
  // cache only the drawn ones against that exact video file for next
  // time (skips are deliberately not cached — see utils/roiCache.js),
  // start the backend detection threads, hand the running session to the
  // store, then jump to Live Monitor.
  const completeRoi = async (roisByIndex) => {
    if (!pendingSession) return;
    setStep('starting');
    try {
      const { sessionId, allCameras } = pendingSession;
      const files = orderedFiles();
      await Promise.all(
        Object.entries(roisByIndex).map(([camIndex, points]) => {
          setCachedRoi(files[Number(camIndex)], points);
          sessionRoisRef.current[Number(camIndex)] = points;
          return submitRoi(sessionId, Number(camIndex), points);
        })
      );
      await finishSession(sessionId, allCameras);
    } catch (e) {
      setError(e.message || 'Could not start detection.');
      setStep('roi');
    }
  };

  return (
    <AnimatePresence>
      <motion.div
        initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
        onClick={onClose}
        className="fixed inset-0 z-50 flex items-center justify-center px-6"
        style={{ background: theme === 'feldera' ? 'rgba(38,34,25,0.28)' : 'rgba(2,2,10,0.75)', backdropFilter: 'blur(4px)' }}
      >
        <motion.div
          layout
          onClick={(e) => e.stopPropagation()}
          initial={{ opacity: 0, y: 20, scale: 0.97 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: 10, scale: 0.97 }}
          transition={{
            layout: { duration: 0.45, ease: [0.16, 1, 0.3, 1] },
            default: { duration: 0.4, ease: [0.16, 1, 0.3, 1] },
          }}
          className="relative w-full max-w-2xl rounded-2xl overflow-hidden"
          style={{
            // Light mode: same solid page-bg color + soft ink border/shadow
            // recipe as LoginModal's --card-shadow anatomy, so this popup
            // reads as part of the site's own card language instead of a
            // dark floating box. Dark mode keeps its original red-glow look.
            background: theme === 'feldera' ? '#EDEAE1' : 'var(--card-bg, rgba(8,8,24,0.94))',
            backdropFilter: 'blur(16px)',
            border: theme === 'feldera' ? '1px solid rgba(30,34,48,0.10)' : '1px solid var(--line, rgba(255,255,255,0.08))',
            boxShadow: theme === 'feldera'
              ? 'inset 0 1px 0 rgba(255,255,255,0.6), 0 12px 40px rgba(30,34,48,0.12), 0 2px 8px rgba(30,34,48,0.06)'
              : '0 8px 40px rgba(0,0,0,0.5), 0 0 60px rgba(255,59,59,0.08)',
          }}
        >
          {/* Close / back button */}
          <button
            onClick={step === 'upload' ? goBack : onClose}
            className="absolute top-4 right-4 z-10 w-9 h-9 rounded-full flex items-center justify-center text-gray-400 hover:text-white transition-colors"
            style={{ background: 'var(--chip-bg, rgba(255,255,255,0.05))', border: '1px solid var(--line, rgba(255,255,255,0.08))' }}
          >
            <span className={step === 'upload' ? 'text-2xl' : 'text-base'}>{step === 'upload' ? '←' : '✕'}</span>
          </button>

          <div className="p-8">
            {/* Header */}
            <div className="flex items-center gap-3 mb-2">
              <div>
                <div className="text-2xl font-bold font-mono" style={{ color: accent }}>Start Real Time Monitoring</div>
              </div>
            </div>
            <p className="text-xs font-mono text-gray-400 mb-6 leading-relaxed">
              {step === 'select'
                ? 'Choose how you want to feed traffic video into the AI.'
                : uploadMode === 'single'
                  ? 'Upload 1 traffic feed to run detection.'
                  : 'Upload all 4 individual lane feeds to run detection.'}
            </p>

            <AnimatePresence mode="popLayout" initial={false}>
              {step === 'select' ? (
                <motion.div
                  key="select"
                  initial={{ opacity: 0, x: -12 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={{ opacity: 0, x: -12 }}
                  transition={{ duration: 0.25 }}
                >
                  <div className="grid grid-cols-2 gap-4">
                  {[
                    { id: 'single', Icon: SingleClipIcon, label: '1 Lane Feed', desc: 'Upload 1 feed to run detection on it' },
                    { id: 'four', Icon: GridFourIcon, label: '4 Lane Feeds', desc: 'A separate video for each of the 4 lanes' },
                  ].map((opt) => (
                    <motion.button
                      key={opt.id}
                      whileHover={{ scale: 1.02, borderColor: `color-mix(in srgb, ${accent} 40%, transparent)` }}
                      whileTap={{ scale: 0.98 }}
                      onClick={() => chooseMode(opt.id)}
                      className="flex flex-col items-center text-center gap-2 px-5 py-8 rounded-xl transition-colors"
                      style={{ background: 'var(--chip-bg, rgba(255,255,255,0.03))', border: '1px solid var(--line, rgba(255,255,255,0.08))' }}
                    >
                      <div
                        className="w-12 h-12 rounded-xl flex items-center justify-center"
                        style={{ background: 'var(--icon-chip-bg, rgba(255,255,255,0.08))' }}
                      >
                        <opt.Icon size={24} color={accent} />
                      </div>
                      <div className="text-sm font-bold font-mono text-white mt-1">{opt.label}</div>
                      <div className="text-xs font-mono text-gray-400 leading-relaxed">{opt.desc}</div>
                    </motion.button>
                  ))}
                  </div>

                  {/* Saved 4-lane combos — every 4-video set that has been
                      run (after its ROIs were set) is kept here, so it can
                      be run again in one click without re-uploading. */}
                  <div className="mt-6">
                    <div className="flex items-center gap-2 mb-2.5">
                      <GridFourIcon size={14} color="var(--t-9ca3af, #9ca3af)" />
                      <span className="text-xs font-mono text-gray-400 uppercase tracking-widest">Saved 4-Lane Combos</span>
                    </div>
                    {combos.length === 0 ? (
                      <div
                        className="px-4 py-3 rounded-xl text-xs font-mono text-gray-400 leading-relaxed"
                        style={{ background: 'var(--chip-bg, rgba(255,255,255,0.03))', border: '1px dashed var(--line-strong, rgba(255,255,255,0.12))' }}
                      >
                        No saved combos yet. Run detection on 4 lane feeds once and the set is saved here with its ROIs.
                      </div>
                    ) : (
                      <div className="flex flex-col gap-2 max-h-64 overflow-y-auto pr-1">
                        <AnimatePresence initial={false}>
                          {combos.map((c, i) => (
                            <SavedComboRow
                              key={c.id}
                              combo={c}
                              index={i}
                              accent={accent}
                              busy={false}
                              disabled={false}
                              onRun={() => runCombo(c)}
                              onDelete={() => removeCombo(c.id)}
                            />
                          ))}
                        </AnimatePresence>
                      </div>
                    )}
                  </div>
                </motion.div>
              ) : (
                <motion.div
                  key="upload"
                  initial={{ opacity: 0, x: 12 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={{ opacity: 0, x: 12 }}
                  transition={{ duration: 0.25 }}
                >
                  {/* Upload slots */}
                  <div className="flex flex-col gap-2.5 mb-5">
                    {uploadMode === 'single' ? (
                      <DropSlot
                        label="Traffic Feed"
                        file={singleFile}
                        onPick={setSingleFile}
                        accent={accent}
                        thumbnail={singleThumb}
                      />
                    ) : (
                      <>
                        {laneCount < 4 && (
                          <MultiDropzone
                            remaining={4 - laneCount}
                            onPickFiles={assignLaneFiles}
                            accent={accent}
                          />
                        )}
                        {LANES.filter((lane) => laneFiles[lane.key]).map((lane) => (
                          <DropSlot
                            key={lane.key}
                            label={lane.label}
                            file={laneFiles[lane.key]}
                            onPick={() => removeLaneFile(lane.key)}
                            accent={accent}
                            number={LANES.findIndex((l) => l.key === lane.key) + 1}
                            thumbnail={laneThumbs[lane.key]}
                          />
                        ))}
                      </>
                    )}
                  </div>

                  {/* File status summary — lane-feeds count and ROI-cache
                      count sit side by side in the same row, split by a
                      thin vertical divider. */}
                  <div
                    className="flex items-stretch px-4 py-2.5 rounded-xl mb-3 text-xs font-mono"
                    style={{ background: 'var(--chip-bg, rgba(255,255,255,0.03))', border: '1px solid var(--line, rgba(255,255,255,0.06))' }}
                  >
                    <div className="flex-1 flex items-center justify-between min-w-0 pr-3">
                      <span className="text-gray-400">Status</span>
                      <span style={{ color: canRun ? 'var(--t-00ff88, #00ff88)' : 'var(--t-ffcc00, #ffcc00)' }}>{statusLine}</span>
                    </div>
                    <div className="w-px shrink-0" style={{ background: 'var(--line, rgba(255,255,255,0.08))' }} />
                    <div className="flex-1 flex items-center justify-between min-w-0 pl-3">
                      <span className="text-gray-400">ROI</span>
                      <span style={{ color: roiReady ? 'var(--t-00ff88, #00ff88)' : 'var(--t-ffcc00, #ffcc00)' }}>{roiStatusLine}</span>
                    </div>
                  </div>

                  {error && (
                    <div className="px-4 py-2.5 rounded-xl mb-3 text-xs font-mono" style={{ color: '#ff6666', background: 'rgba(255,59,59,0.08)', border: '1px solid rgba(255,59,59,0.25)' }}>
                      {error}
                    </div>
                  )}

                  {/* Run detection */}
                  <motion.button
                    whileHover={canRun && step === 'upload' ? { scale: 1.02 } : {}}
                    whileTap={canRun && step === 'upload' ? { scale: 0.97 } : {}}
                    onClick={() => runDetection()}
                    disabled={!canRun || step !== 'upload'}
                    className="run-detection-btn w-full py-3.5 rounded-xl text-sm font-bold font-mono text-white transition-opacity"
                    style={{
                      background: 'linear-gradient(135deg,#cc1122,#ff3b3b)',
                      boxShadow: canRun ? '0 0 25px rgba(255,59,59,0.3)' : 'none',
                      opacity: canRun && step === 'upload' ? 1 : 0.4,
                      cursor: canRun && step === 'upload' ? 'pointer' : 'not-allowed',
                    }}
                  >
                    {step === 'preparing' ? 'Uploading…' : step === 'starting' ? 'Starting detection…' : 'Run Detection →'}
                  </motion.button>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </motion.div>
      </motion.div>

      {step === 'roi' && pendingSession && (
        <RoiSelectorModal
          cameras={pendingSession.cameras}
          onComplete={completeRoi}
          onCancel={cancelRoi}
        />
      )}
    </AnimatePresence>
  );
}
