import { useState } from 'react';
import { motion } from 'framer-motion';
import { API_BASE } from '../../config.js';
import Icon from '../ui/Icon.jsx';

/**
 * Feature 5 — Live Video Feed
 * MJPEG stream from the backend (/video/feed) showing the camera view with
 * YOLO-style detection boxes. Works now with the synthetic annotated feed;
 * shows the teammate's real annotated camera frames once his code is wired.
 */
export default function VideoFeed({ connection }) {
  const [errored, setErrored] = useState(false);
  const isLive = connection === 'live';

  if (!isLive || errored) {
    return (
      <div className="w-full h-full flex flex-col items-center justify-center gap-3 rounded-xl"
        style={{ background: 'var(--overlay-bg, rgba(4,4,15,0.75))', border: '1px dashed rgba(255,255,255,0.1)' }}>
        <motion.div
          animate={{ opacity: [0.4, 1, 0.4] }}
          transition={{ duration: 2, repeat: Infinity }}
          className="text-3xl"
        ><Icon emoji="📡" /></motion.div>
        <div className="text-xs font-mono text-gray-500 text-center px-6">
          {errored ? 'VIDEO STREAM INTERRUPTED' : 'CAMERA FEED OFFLINE'}
          <br />
          <span className="text-gray-700">start the backend to receive the detection stream</span>
        </div>
      </div>
    );
  }

  return (
    <div className="relative w-full h-full rounded-xl overflow-hidden"
      style={{ border: '1px solid rgba(0,245,255,0.2)' }}>
      <img
        src={`${API_BASE}/video/feed`}
        alt="Live detection feed"
        className="w-full h-full object-cover"
        onError={() => setErrored(true)}
      />
      {/* REC indicator */}
      <div className="absolute top-2 right-2 flex items-center gap-1.5 px-2 py-1 rounded-lg"
        style={{ background: 'var(--overlay-bg, rgba(4,4,20,0.8))' }}>
        <motion.span
          animate={{ opacity: [1, 0.2, 1] }}
          transition={{ duration: 1, repeat: Infinity }}
          className="w-2 h-2 rounded-full bg-red-500"
        />
        <span className="text-xs font-mono text-red-400">REC</span>
      </div>
      <div className="absolute bottom-2 left-2 text-xs font-mono px-2 py-1 rounded-lg"
        style={{ background: 'var(--overlay-bg, rgba(4,4,20,0.8))', color: 'var(--t-00f5ff, #00f5ff)' }}>
        DETECTION STREAM — YOLOv8
      </div>
    </div>
  );
}