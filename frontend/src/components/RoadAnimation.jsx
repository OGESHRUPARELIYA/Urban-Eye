import { useMemo } from 'react';
import { motion } from 'framer-motion';

// Same fixed accent palette used everywhere else on the landing page (the
// How It Works stage colors) instead of a separate rainbow set — these are
// theme-aware CSS vars, so vehicles repaint correctly on the Feldera light
// theme for free, same as every other accent on the page.
const PALETTE = [
  'var(--t-00f5ff, #00f5ff)',
  'var(--t-00ff88, #00ff88)',
  'var(--t-ffcc00, #ffcc00)',
  'var(--t-c040ff, #c040ff)',
  'var(--t-ff8040, #ff8040)',
  'var(--t-4488ff, #4488ff)',
];

// Top-down (bird's-eye) vehicle silhouettes — solid filled bodies with a
// darker windshield/cargo panel and small wheel blocks peeking past the
// edges, the way vehicles read from directly overhead (like traffic-cam
// footage), instead of the side-view stroked line-icon look used before.
// Every shape is drawn nose-to-the-right, matching the single travel
// direction of the lane below.

function carSvg(color) {
  return `
  <svg width="40" height="20" viewBox="0 0 40 20" xmlns="http://www.w3.org/2000/svg">
    <!-- wheel blocks, peeking past the body edge top & bottom -->
    <rect x="8" y="0.5" width="7" height="3" rx="1.2" fill="rgba(10,10,18,0.75)"/>
    <rect x="8" y="16.5" width="7" height="3" rx="1.2" fill="rgba(10,10,18,0.75)"/>
    <rect x="25" y="0.5" width="7" height="3" rx="1.2" fill="rgba(10,10,18,0.75)"/>
    <rect x="25" y="16.5" width="7" height="3" rx="1.2" fill="rgba(10,10,18,0.75)"/>
    <!-- body -->
    <path d="M3 10c0-2.6.5-4.3 2.2-5.6C8 2.2 12.7 1 20 1s12 1.2 14.8 3.4C36.5 5.7 37 7.4 37 10s-.5 4.3-2.2 5.6C32 17.8 27.3 19 20 19S8 17.8 5.2 15.6C3.5 14.3 3 12.6 3 10z" fill="${color}"/>
    <!-- rear window -->
    <rect x="7.5" y="6" width="6.5" height="8" rx="2.4" fill="rgba(6,10,20,0.4)"/>
    <!-- windshield (front, leading edge) -->
    <rect x="27" y="5.5" width="7.5" height="9" rx="2.4" fill="rgba(255,255,255,0.55)"/>
    <!-- centerline highlight -->
    <rect x="15" y="8.6" width="10" height="2.8" rx="1.4" fill="rgba(255,255,255,0.18)"/>
    <!-- headlights -->
    <rect x="34.5" y="4.6" width="2.6" height="2.6" rx="1" fill="#fff6cc"/>
    <rect x="34.5" y="12.8" width="2.6" height="2.6" rx="1" fill="#fff6cc"/>
    <!-- taillights -->
    <rect x="3.2" y="5" width="2" height="2.2" rx="0.8" fill="#ff5b5b"/>
    <rect x="3.2" y="12.8" width="2" height="2.2" rx="0.8" fill="#ff5b5b"/>
  </svg>`;
}

function truckSvg(color) {
  return `
  <svg width="52" height="22" viewBox="0 0 52 22" xmlns="http://www.w3.org/2000/svg">
    <!-- wheel blocks -->
    <rect x="6" y="0.5" width="7" height="3" rx="1.2" fill="rgba(10,10,18,0.75)"/>
    <rect x="6" y="18.5" width="7" height="3" rx="1.2" fill="rgba(10,10,18,0.75)"/>
    <rect x="21" y="0.5" width="7" height="3" rx="1.2" fill="rgba(10,10,18,0.75)"/>
    <rect x="21" y="18.5" width="7" height="3" rx="1.2" fill="rgba(10,10,18,0.75)"/>
    <rect x="34" y="0.5" width="6" height="3" rx="1.2" fill="rgba(10,10,18,0.75)"/>
    <rect x="34" y="18.5" width="6" height="3" rx="1.2" fill="rgba(10,10,18,0.75)"/>
    <!-- cargo bed (rear, duller shade) -->
    <rect x="2" y="3" width="27" height="16" rx="2.6" fill="${color}" opacity="0.82"/>
    <rect x="5" y="6.4" width="21" height="3" rx="1.2" fill="rgba(255,255,255,0.14)"/>
    <!-- cab (front) -->
    <path d="M29 5.5h9.5c1.6 0 2.7.5 3.6 1.7l4.3 5.6c.5.7.8 1.4.8 2.4v.8c0 1.7-1 2.6-2.7 2.6H29z" fill="${color}"/>
    <!-- windshield -->
    <rect x="32.5" y="7.6" width="7" height="7.6" rx="2" fill="rgba(255,255,255,0.55)"/>
    <!-- headlights -->
    <rect x="45.8" y="6.4" width="2.4" height="2.4" rx="0.9" fill="#fff6cc"/>
    <rect x="45.8" y="13.2" width="2.4" height="2.4" rx="0.9" fill="#fff6cc"/>
    <!-- taillights -->
    <rect x="2.4" y="4.4" width="2" height="2.2" rx="0.8" fill="#ff5b5b"/>
    <rect x="2.4" y="15.4" width="2" height="2.2" rx="0.8" fill="#ff5b5b"/>
  </svg>`;
}

function bikeSvg(color) {
  return `
  <svg width="26" height="14" viewBox="0 0 26 14" xmlns="http://www.w3.org/2000/svg">
    <!-- wheels — top-down a motorbike reads as one narrow in-line silhouette -->
    <rect x="1" y="5.4" width="4.5" height="3.2" rx="1.4" fill="rgba(10,10,18,0.8)"/>
    <rect x="20.5" y="5.4" width="4.5" height="3.2" rx="1.4" fill="rgba(10,10,18,0.8)"/>
    <!-- body / rider silhouette from above -->
    <path d="M5 7c0-1.3.9-2.1 2.4-2.4l4-.8c1-.2 1.7-.2 2.6.1l3.6 1.1c1.4.4 2.4 1.1 2.4 2s-1 1.6-2.4 2l-3.6 1.1c-.9.3-1.6.3-2.6.1l-4-.8C5.9 9.1 5 8.3 5 7z" fill="${color}"/>
    <rect x="10.5" y="5" width="4.5" height="4" rx="1.6" fill="rgba(255,255,255,0.35)"/>
    <rect x="22.6" y="5.7" width="2" height="2" rx="0.8" fill="#fff6cc"/>
    <rect x="1.6" y="5.8" width="1.6" height="1.8" rx="0.7" fill="#ff5b5b"/>
  </svg>`;
}

function vehicleSvg(color) {
  const roll = Math.random();
  if (roll < 0.55) return carSvg(color);
  if (roll < 0.8) return truckSvg(color);
  return bikeSvg(color);
}

/**
 * Builds a single lane of vehicles that can never overlap: every vehicle
 * shares the SAME animation duration (speed), and start delays are evenly
 * spaced around the loop, so the gap between consecutive vehicles stays
 * constant forever. One lane only — a single road, one direction of travel.
 */
function buildLane({ duration, vehicleCount }) {
  const vehicles = [];
  for (let i = 0; i < vehicleCount; i++) {
    const color = PALETTE[i % PALETTE.length];
    vehicles.push({
      id: `v-${i}`,
      duration,
      delay: -(i / vehicleCount) * duration,
      svg: vehicleSvg(color),
    });
  }
  return vehicles;
}

const ROAD_HEIGHT = 80;

export default function RoadAnimation() {
  const vehicles = useMemo(
    () => buildLane({ duration: 7.5, vehicleCount: 6 }),
    [],
  );

  return (
    <motion.div
      initial={{ opacity: 0, y: 20 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true }}
      className="relative z-10 w-full px-6"
      style={{ marginTop: '-50px' }}
    >
      <style>{`
        .ra-road-outer {
          position: relative;
          width: 100%;
          height: ${ROAD_HEIGHT}px;
          overflow: hidden;
          border-radius: 16px;
          background: var(--card-bg, rgba(8,8,24,0.8));
          border: 1px solid rgba(255,255,255,0.06);
          box-shadow: 0 0 40px rgba(0,80,255,0.08), inset 0 0 30px var(--road-inset-shadow, rgba(0,0,0,0.5));
        }
        .ra-glow { position: absolute; border-radius: 50%; filter: blur(60px); opacity: 0.15; pointer-events: none; }
        .ra-glow.a { width: 200px; height: 200px; background: #0040ff; top: -80px; left: 5%; }
        .ra-glow.b { width: 180px; height: 180px; background: #8000ff; bottom: -90px; right: 8%; }
        .ra-asphalt {
          position: absolute; inset: 0;
          background: repeating-linear-gradient(90deg, rgba(255,255,255,0.015) 0px, rgba(255,255,255,0.015) 1px, transparent 1px, transparent 40px);
        }
        .ra-fade-l, .ra-fade-r { position: absolute; top: 0; bottom: 0; width: 60px; z-index: 5; pointer-events: none; }
        .ra-fade-l { left: 0; background: linear-gradient(90deg, var(--card-bg, rgba(8,8,24,0.8)), transparent); }
        .ra-fade-r { right: 0; background: linear-gradient(270deg, var(--card-bg, rgba(8,8,24,0.8)), transparent); }

        /* Light theme only: match the frosted-glass treatment used by every
           other card on the page (stat cards, role cards, feature cards)
           instead of the near-opaque --card-bg fill, and drop the two-tone
           blue/purple glow blobs so the road panel doesn't carry its own
           separate color gradient on top of the FloatingLines background. */
        body[data-theme='feldera'] .ra-road-outer {
          background: var(--landing-glass-bg, rgba(255,255,255,0.38));
          backdrop-filter: blur(24px) saturate(160%);
          -webkit-backdrop-filter: blur(24px) saturate(160%);
          border: 1px solid var(--landing-glass-border, rgba(30,34,48,0.08));
          box-shadow: var(--landing-glass-shadow, inset 0 1px 0 rgba(255,255,255,0.5), 0 8px 24px rgba(30,34,48,0.08));
        }
        body[data-theme='feldera'] .ra-glow { display: none; }
        body[data-theme='feldera'] .ra-fade-l { background: linear-gradient(90deg, var(--landing-glass-bg, rgba(255,255,255,0.38)), transparent); }
        body[data-theme='feldera'] .ra-fade-r { background: linear-gradient(270deg, var(--landing-glass-bg, rgba(255,255,255,0.38)), transparent); }

        .ra-vehicle {
          position: absolute; top: 50%;
          animation-name: raDriveRight; animation-timing-function: linear; animation-iteration-count: infinite;
          will-change: left; transform: translateY(-50%);
        }
        @keyframes raDriveRight {
          from { left: -140px; }
          to   { left: calc(100% + 140px); }
        }
        .ra-vehicle svg { display: block; filter: drop-shadow(0 5px 7px rgba(0,0,0,0.45)); overflow: visible; }
      `}</style>

      <div className="max-w-4xl mx-auto w-full">
        <div className="ra-road-outer">
          <div className="ra-glow a" />
          <div className="ra-glow b" />
          <div className="ra-asphalt" />
          {vehicles.map((v) => (
            <div
              key={v.id}
              className="ra-vehicle"
              style={{ animationDuration: `${v.duration}s`, animationDelay: `${v.delay}s` }}
              // eslint-disable-next-line react/no-danger
              dangerouslySetInnerHTML={{ __html: v.svg }}
            />
          ))}
          <div className="ra-fade-l" />
          <div className="ra-fade-r" />
        </div>
      </div>
    </motion.div>
  );
}
