'use client';
// "Group Members" — ported from Framer's CurvedGalleryArc component
// (https://www.framer.community — CurvedGalleryArc-qwHMD7), adapted to
// render member profile cards instead of plain images.
//
// The key difference from a hand-rolled coverflow: positions are computed
// on a real circular arc (polar coordinates: theta, radius) rather than a
// linear track bent with ad-hoc scale/opacity curves. Every card keeps its
// natural CSS size — the size difference you see between the center and
// the edges comes entirely from real perspective foreshortening (cards
// further from center sit further back on the arc in Z, so the browser's
// own perspective projection shrinks them, exactly like a camera would).
// No opacity fade, no manual scale — it's just geometry.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useInView } from 'framer-motion';
import hirva from '../../assets/team/hirva-trivedi.png';
import darshan from '../../assets/team/darshan-patel.png';
import ogesh from '../../assets/team/ogesh-rupareliya.png';
import karmdipsinh from '../../assets/team/karmdipsinh-vaghela.png';

const MEMBERS = [
  {
    name: 'Hirva Trivedi',
    role: 'Frontend Engineer',
    bio: 'Builds the live dashboards operators stare at all shift — fast, legible, never a dropped frame.',
    photo: hirva,
    accent: 'var(--t-00f5ff, #00f5ff)',
    stats: [{ n: '340', l: 'Commits' }, { n: '56', l: 'PRs Merged' }],
  },
  {
    name: 'Darshan Patel',
    role: 'Backend Engineer',
    bio: 'Architects the signal logic that keeps every intersection in sync, block by block.',
    photo: darshan,
    accent: 'var(--t-00ff88, #00ff88)',
    stats: [{ n: '512', l: 'Commits' }, { n: '89', l: 'PRs Merged' }],
  },
  {
    name: 'Ogesh Rupareliya',
    role: 'Computer Vision Engineer',
    bio: 'Trains the models that spot an ambulance a block away and clear its path automatically.',
    photo: ogesh,
    accent: 'var(--t-ff4444, #ff4444)',
    stats: [{ n: '275', l: 'Commits' }, { n: '41', l: 'PRs Merged' }],
  },
  {
    name: 'Karmdipsinh Vaghela',
    role: 'Systems & Fleet Lead',
    bio: 'Keeps the citywide fleet and sustainability pipeline running live, twenty-four seven.',
    photo: karmdipsinh,
    accent: 'var(--t-c040ff, #c040ff)',
    stats: [{ n: '398', l: 'Commits' }, { n: '62', l: 'PRs Merged' }],
  },
];

function modulo(value, length) {
  return ((value % length) + length) % length;
}

function VerifiedBadge({ color }) {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" style={{ flexShrink: 0 }}>
      <path
        d="M12 2l2.4 1.2 2.6-.6 1.4 2.3 2.3 1.4-.6 2.6L21.3 11l.6 2.6-2.3 1.4-1.4 2.3-2.6-.6L12 18.3l-2.4-1.2-2.6.6-1.4-2.3-2.3-1.4.6-2.6L2.7 11l-.6-2.6 2.3-1.4 1.4-2.3 2.6.6L12 2z"
        fill={color}
      />
      <path d="M8.5 12.2l2.2 2.2 4.4-4.6" stroke="#06070d" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" fill="none" />
    </svg>
  );
}

// Breakpoint-tiered geometry — card footprint, gap, arc curvature and
// perspective depth all scale down together on smaller viewports.
function tierFor(width) {
  if (width < 560) return { cardSize: 168, cardHeight: 256, gap: 12, curveDeg: 13, perspective: 900 };
  if (width < 900) return { cardSize: 197, cardHeight: 282, gap: 13, curveDeg: 15, perspective: 1050 };
  return { cardSize: 234, cardHeight: 308, gap: 15, curveDeg: 16, perspective: 1150 };
}

const AUTO_SCROLL_SPEED = 0.26; // offset units (of one card+gap) per second
const DRAG_SPEED = 1;
const INERTIA = 0.75;

function MemberCardFace({ member }) {
  return (
    <div className="group-member-card-inner" style={{ '--accent': member.accent }}>
      <div className="group-member-photo-wrap">
        <img src={member.photo} alt={member.name} className="group-member-photo" draggable="false" />
        <div className="group-member-photo-fade" />
      </div>
      <div className="relative z-10 px-5 pb-5 pt-3">
        <div className="flex items-center gap-1.5">
          <span className="text-sm font-bold font-mono text-white truncate">{member.name}</span>
          <VerifiedBadge color={member.accent} />
        </div>
        <div className="text-[11px] font-mono font-bold uppercase tracking-wider mt-0.5" style={{ color: member.accent }}>
          {member.role}
        </div>
        <p className="text-xs font-mono text-gray-400 leading-relaxed mt-2 min-h-[48px]">{member.bio}</p>
        <div className="flex items-center gap-5 mt-4 pt-3 border-t" style={{ borderColor: 'var(--landing-glass-border, rgba(255,255,255,0.12))' }}>
          {member.stats.map((s) => (
            <div key={s.l} className="leading-none">
              <div className="text-sm font-black font-mono text-white">{s.n}</div>
              <div className="text-[10px] font-mono text-gray-500 mt-1">{s.l}</div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

export default function GroupMembersCarousel() {
  const rootRef = useRef(null);
  const rafRef = useRef(null);
  const sizeRef = useRef({ width: 1200 });
  const [tick, setTick] = useState(0);
  const [tier, setTier] = useState(() => tierFor(1200));
  const inView = useInView(rootRef, { amount: 0.05 });

  const motionRef = useRef({
    offset: 0,
    velocity: AUTO_SCROLL_SPEED,
    dragging: false,
    pointerId: -1,
    lastX: 0,
    samples: [],
    lastTime: 0,
  });

  const { cardSize, cardHeight, gap, curveDeg, perspective } = tier;
  const span = useMemo(() => Math.max(1, cardSize + gap), [cardSize, gap]);

  // Real circular-arc geometry: a fixed angle between adjacent cards
  // (curveDeg), an arc radius derived from it, and how many cards are
  // needed to fill the current viewport width.
  const geometry = useMemo(() => {
    const count = Math.max(10, Math.min(40, Math.ceil(sizeRef.current.width / span) + 10));
    const half = Math.floor(count / 2);
    const angleStep = (curveDeg * Math.PI) / 180;
    const radius = span / angleStep;
    const maxTheta = half * angleStep;
    const edgeCos = Math.cos(maxTheta);
    return { angleStep, radius, count, half, maxTheta, edgeCos };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [curveDeg, span, tick]);

  const releaseVelocity = useCallback(() => {
    const samples = motionRef.current.samples;
    if (samples.length < 2) return motionRef.current.velocity;
    const first = samples[0];
    const last = samples[samples.length - 1];
    const dt = (last.t - first.t) / 1000;
    if (dt <= 0) return motionRef.current.velocity;
    const pxPerSecond = (last.x - first.x) / dt;
    return -((pxPerSecond * DRAG_SPEED) / span) * 0.95;
  }, [span]);

  // Track container width — drives the tier (card size/curve/perspective)
  // and how many cards are needed to cover it.
  useEffect(() => {
    const node = rootRef.current;
    if (!node) return undefined;
    const observer = new ResizeObserver((entries) => {
      const next = entries[0]?.contentRect;
      if (!next) return;
      sizeRef.current = { width: next.width };
      setTier(tierFor(next.width));
      setTick((v) => v + 1);
    });
    observer.observe(node);
    sizeRef.current = { width: node.clientWidth || 1200 };
    return () => observer.disconnect();
  }, []);

  // Main animation loop — glides at a constant auto-scroll speed, with
  // drag/inertia layered on top exactly like the source component.
  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    if (!inView) return undefined;
    const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    let disposed = false;

    const frame = (time) => {
      if (disposed) return;
      const motion = motionRef.current;
      if (motion.lastTime === 0) motion.lastTime = time;
      const dt = Math.max(0.001, Math.min(0.05, (time - motion.lastTime) / 1000));
      motion.lastTime = time;
      if (!motion.dragging && !reducedMotion) {
        const retentionPerFrame = 0.82 + Math.max(0, Math.min(1, INERTIA)) * 0.17;
        const damping = Math.pow(retentionPerFrame, dt * 60);
        motion.velocity *= damping;
        const pull = 1 - Math.exp(-1.2 * dt);
        motion.velocity += (AUTO_SCROLL_SPEED - motion.velocity) * pull;
        motion.offset += motion.velocity * dt;
      }
      setTick((v) => v + 1);
      rafRef.current = window.requestAnimationFrame(frame);
    };

    rafRef.current = window.requestAnimationFrame(frame);
    return () => {
      disposed = true;
      if (rafRef.current !== null) window.cancelAnimationFrame(rafRef.current);
      motionRef.current.lastTime = 0;
    };
  }, [inView]);

  const handlePointerDown = useCallback((event) => {
    const node = rootRef.current;
    if (!node) return;
    motionRef.current.dragging = true;
    motionRef.current.pointerId = event.pointerId;
    motionRef.current.lastX = event.clientX;
    motionRef.current.samples = [{ x: event.clientX, t: performance.now() }];
    node.setPointerCapture(event.pointerId);
  }, []);

  const handlePointerMove = useCallback((event) => {
    const motion = motionRef.current;
    if (!motion.dragging || motion.pointerId !== event.pointerId) return;
    const dx = event.clientX - motion.lastX;
    motion.lastX = event.clientX;
    motion.offset += (-dx / span) * DRAG_SPEED;
    const now = performance.now();
    motion.samples.push({ x: event.clientX, t: now });
    while (motion.samples.length > 8) motion.samples.shift();
    while (motion.samples.length > 2 && now - motion.samples[0].t > 120) motion.samples.shift();
    motion.velocity = releaseVelocity();
    setTick((v) => v + 1);
  }, [releaseVelocity, span]);

  const handlePointerUp = useCallback((event) => {
    const node = rootRef.current;
    const motion = motionRef.current;
    if (!motion.dragging || motion.pointerId !== event.pointerId) return;
    motion.dragging = false;
    motion.velocity = releaseVelocity();
    motion.samples = [];
    if (node && node.hasPointerCapture(event.pointerId)) node.releasePointerCapture(event.pointerId);
  }, [releaseVelocity]);

  const cards = useMemo(() => {
    const { angleStep, radius, count, half, edgeCos } = geometry;
    const offset = motionRef.current.offset;
    const startIndex = Math.floor(offset) - half;
    return Array.from({ length: count }, (_, slot) => {
      const virtualIndex = startIndex + slot;
      const relative = virtualIndex - offset;
      const memberIndex = modulo(virtualIndex, MEMBERS.length);
      const member = MEMBERS[memberIndex];
      const theta = relative * angleStep;
      const x = Math.sin(theta) * radius;
      const centeredCos = Math.cos(theta) - (1 + edgeCos) / 2;
      const z = centeredCos * radius;
      const rotateY = (theta * 180) / Math.PI;
      return { key: `${slot}-${memberIndex}`, member, x, z, rotateY, zIndex: 1000 - Math.abs(Math.round(theta * 100)) };
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [geometry, span, tick]);

  return (
    <div
      ref={rootRef}
      className="group-members-carousel"
      style={{ height: cardHeight + 40 }}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
      role="region"
      aria-label="Group members"
    >
      <div className="group-members-stage" style={{ perspective: `${perspective}px` }}>
        {cards.map((card) => (
          <div
            key={card.key}
            className="group-member-card"
            style={{
              width: cardSize,
              height: cardHeight,
              transform: `translate3d(-50%, -50%, 0) translateX(${card.x}px) translateZ(${card.z}px) rotateY(${card.rotateY}deg)`,
              zIndex: card.zIndex,
            }}
          >
            <MemberCardFace member={card.member} />
          </div>
        ))}
      </div>
    </div>
  );
}
