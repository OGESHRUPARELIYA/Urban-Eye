import { useEffect, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { useTheme } from '../../theme.js';

/**
 * RoiSelectorModal — mirrors the desktop app's ROI picker (select_roi in
 * detection/vehicle_detection.py) but in the browser: shown once per
 * uploaded video, in order, right after "Run Detection" is pressed.
 *
 *   Left-click   add a polygon point
 *   Right-click  undo the last point
 *   Enter        confirm this video's ROI, move to the next
 *   Esc          skip ROI for this video (full-frame detection), move on
 *
 * After the last video is confirmed/skipped, calls onComplete(roisByIndex)
 * where roisByIndex[camIndex] is either an array of [normX, normY] points
 * (>=3) or null (skipped).
 */
export default function RoiSelectorModal({ cameras, onComplete, onCancel }) {
  const [theme] = useTheme();
  const [camPos, setCamPos] = useState(0);
  const [points, setPoints] = useState([]);
  const roisRef = useRef({});
  const imgRef = useRef(null);

  const cam = cameras[camPos];
  const isLast = camPos === cameras.length - 1;

  useEffect(() => setPoints([]), [camPos]);

  const addPoint = (e) => {
    const rect = imgRef.current.getBoundingClientRect();
    const x = (e.clientX - rect.left) / rect.width;
    const y = (e.clientY - rect.top) / rect.height;
    if (x < 0 || x > 1 || y < 0 || y > 1) return;
    setPoints((p) => [...p, [x, y]]);
  };

  const undoPoint = (e) => {
    e.preventDefault();
    setPoints((p) => p.slice(0, -1));
  };

  const advance = (roiPoints) => {
    roisRef.current[cam.index] = roiPoints;
    if (isLast) {
      onComplete(roisRef.current);
    } else {
      setCamPos((i) => i + 1);
    }
  };

  const confirm = () => {
    if (points.length >= 3) advance(points);
    else advance(null); // fewer than 3 points behaves like skip, same as the desktop tool
  };

  const skip = () => advance(null);

  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Enter') { e.preventDefault(); confirm(); }
      else if (e.key === 'Escape') { e.preventDefault(); skip(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [points, camPos]);

  if (!cam) return null;

  return (
    <AnimatePresence>
      <motion.div
        initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
        className="fixed inset-0 z-[60] flex items-center justify-center px-6"
        style={{ background: theme === 'feldera' ? 'rgba(38,34,25,0.28)' : 'rgba(2,2,10,0.75)', backdropFilter: 'blur(6px)' }}
      >
        <motion.div
          initial={{ opacity: 0, y: 20, scale: 0.97 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: 10, scale: 0.97 }}
          className="relative w-full max-w-3xl rounded-2xl overflow-hidden"
          style={{
            background: theme === 'feldera' ? '#EDEAE1' : 'var(--card-bg, rgba(10,10,28,0.96))',
            backdropFilter: 'blur(20px)',
            border: theme === 'feldera' ? '1px solid rgba(30,34,48,0.10)' : '1px solid rgba(255,255,255,0.08)',
            boxShadow: theme === 'feldera'
              ? 'inset 0 1px 0 rgba(255,255,255,0.6), 0 12px 40px rgba(30,34,48,0.12), 0 2px 8px rgba(30,34,48,0.06)'
              : '0 20px 70px rgba(0,0,0,0.6), 0 0 90px rgba(0,80,255,0.12)',
          }}
        >
          <div className="p-6">
            <div className="flex items-center justify-between mb-1">
              <div className="text-lg font-bold font-mono text-white">
                Draw ROI — {cam.label} <span className="text-gray-500">({camPos + 1}/{cameras.length})</span>
              </div>
              <button
                onClick={onCancel}
                className="w-9 h-9 rounded-full flex items-center justify-center text-gray-400 hover:text-white transition-colors"
                style={{ background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.08)' }}
              >
                ✕
              </button>
            </div>
            <p className="text-xs font-mono text-gray-400 mb-4 leading-relaxed">
              Left-click to add a point around the traffic area to watch · right-click to undo ·{' '}
              <span className="text-gray-300">Enter</span> to confirm ·{' '}
              <span className="text-gray-300">Esc</span> to skip (use the full frame)
            </p>

            <div
              className="relative mx-auto rounded-xl overflow-hidden select-none"
              style={{ border: '1px solid rgba(255,255,255,0.1)', cursor: 'crosshair', maxWidth: cam.previewWidth }}
              onClick={addPoint}
              onContextMenu={undoPoint}
            >
              <img ref={imgRef} src={cam.previewImage} alt={cam.label} className="block w-full h-auto pointer-events-none" draggable={false} />
              <svg className="absolute inset-0 w-full h-full pointer-events-none" viewBox="0 0 100 100" preserveAspectRatio="none">
                {points.length >= 2 && (
                  <polyline
                    points={points.map(([x, y]) => `${x * 100},${y * 100}`).join(' ')}
                    fill="none" stroke="#00ff88" strokeWidth="0.4"
                  />
                )}
                {points.length >= 3 && (
                  <line
                    x1={points[points.length - 1][0] * 100} y1={points[points.length - 1][1] * 100}
                    x2={points[0][0] * 100} y2={points[0][1] * 100}
                    stroke="#00ff88" strokeWidth="0.3" strokeDasharray="1.5,1.5"
                  />
                )}
                {points.map(([x, y], i) => (
                  <circle key={i} cx={x * 100} cy={y * 100} r="0.8" fill="#00ff88" />
                ))}
              </svg>
            </div>

            <div className="flex items-center justify-between mt-5">
              <span className="text-xs font-mono text-gray-500">{points.length} point{points.length === 1 ? '' : 's'}</span>
              <div className="flex gap-2.5">
                <button
                  onClick={skip}
                  className="px-4 py-2.5 rounded-xl text-xs font-bold font-mono text-gray-300 transition-colors"
                  style={{ background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.1)' }}
                >
                  Skip ROI (Esc)
                </button>
                <button
                  onClick={confirm}
                  className="roi-confirm-btn px-5 py-2.5 rounded-xl text-xs font-bold font-mono text-white transition-opacity"
                  style={{ background: 'linear-gradient(135deg,#cc1122,#ff3b3b)', boxShadow: '0 0 20px rgba(255,59,59,0.3)' }}
                >
                  {isLast ? 'Confirm & Start Detection' : 'Confirm & Next (Enter)'} →
                </button>
              </div>
            </div>
          </div>
        </motion.div>
      </motion.div>
    </AnimatePresence>
  );
}
