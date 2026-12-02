import { useEffect, useRef } from 'react';
import { useTheme } from '../theme.js';

/**
 * Interactive dot-grid background. Fills its absolutely-positioned parent
 * with a grid of small dots that gently part away from the cursor and ease
 * back into place once it moves on.
 *
 * The canvas itself is pointer-events:none (purely decorative, sits behind
 * real content) — mouse position is instead read from `hoverRef`, a ref to
 * the actual interactive container it's layered behind, so hovering over
 * buttons/text inside that container still moves the dots.
 */
export default function DotField({ hoverRef, className = '' }) {
  const canvasRef = useRef(null);
  const [theme] = useTheme();

  useEffect(() => {
    const canvas = canvasRef.current;
    const host = hoverRef?.current;
    if (!canvas || !host) return;
    const ctx = canvas.getContext('2d');

    const GAP = 14;             // px between dots
    const RADIUS = 0.55;        // dot radius
    const REPEL_RADIUS = 190;  // px — cursor influence radius
    const REPEL_STRENGTH = 32; // px — max push distance at cursor center
    const EASE = 0.12;         // per-frame spring-back speed (0-1)

    let dots = [];
    let width = 0, height = 0;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    let mouse = { x: -9999, y: -9999 };
    let raf = null;

    const isLight = theme === 'feldera';
    const dotColor = isLight ? 'rgba(30,34,48,0.22)' : 'rgba(140,150,230,0.26)';

    function buildGrid() {
      const rect = host.getBoundingClientRect();
      width = rect.width;
      height = rect.height;
      canvas.width = Math.max(1, Math.round(width * dpr));
      canvas.height = Math.max(1, Math.round(height * dpr));
      canvas.style.width = width + 'px';
      canvas.style.height = height + 'px';
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      dots = [];
      const cols = Math.ceil(width / GAP) + 1;
      const rows = Math.ceil(height / GAP) + 1;
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const bx = c * GAP;
          const by = r * GAP;
          dots.push({ bx, by, x: bx, y: by });
        }
      }
    }

    function onMove(e) {
      const rect = host.getBoundingClientRect();
      mouse.x = e.clientX - rect.left;
      mouse.y = e.clientY - rect.top;
    }
    function onLeave() {
      mouse.x = -9999;
      mouse.y = -9999;
    }

    function tick() {
      if (document.hidden) {
        raf = requestAnimationFrame(tick);
        return;
      }
      ctx.clearRect(0, 0, width, height);
      ctx.fillStyle = dotColor;
      for (const d of dots) {
        const dx = d.bx - mouse.x;
        const dy = d.by - mouse.y;
        const dist = Math.sqrt(dx * dx + dy * dy);
        let tx = d.bx, ty = d.by;
        if (dist < REPEL_RADIUS) {
          const force = 1 - dist / REPEL_RADIUS;
          const angle = Math.atan2(dy, dx);
          tx = d.bx + Math.cos(angle) * REPEL_STRENGTH * force;
          ty = d.by + Math.sin(angle) * REPEL_STRENGTH * force;
        }
        // Ease toward the target each frame — this is what makes the
        // parting/regrouping feel smooth instead of snapping.
        d.x += (tx - d.x) * EASE;
        d.y += (ty - d.y) * EASE;

        ctx.beginPath();
        ctx.arc(d.x, d.y, RADIUS, 0, Math.PI * 2);
        ctx.fill();
      }
      raf = requestAnimationFrame(tick);
    }

    buildGrid();
    tick();

    const ro = new ResizeObserver(buildGrid);
    ro.observe(host);
    host.addEventListener('mousemove', onMove);
    host.addEventListener('mouseleave', onLeave);

    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      host.removeEventListener('mousemove', onMove);
      host.removeEventListener('mouseleave', onLeave);
    };
  }, [hoverRef, theme]);

  return <canvas ref={canvasRef} className={`absolute inset-0 z-0 pointer-events-none ${className}`} />;
}
