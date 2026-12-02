// URBAN EYE — theme system
// 'dark'    = original neon dark theme
// 'feldera' = warm cream retro-technical theme (grid + sunburst + orange ink)

import { useState, useEffect } from 'react';

export const THEMES = [
  { id: 'dark',    label: 'Neon Dark',     icon: '🌙' },
  { id: 'feldera', label: 'Feldera Light', icon: '☀️' },
];

export function getTheme() {
  return localStorage.getItem('urbaneye_theme') || 'dark';
}

// Silent restore for initial page load — no animation, no overlay.
export function restoreTheme(id) {
  document.body.dataset.theme = id;
  window.dispatchEvent(new CustomEvent('urbaneye-theme', { detail: id }));
}

// ── Live cursor tracking ────────────────────────────────────────────────
// Continuously mirrors the pointer's real screen position, so the theme
// switch always has an accurate origin even for keyboard-triggered clicks.
let liveX = typeof window !== 'undefined' ? window.innerWidth / 2 : 0;
let liveY = typeof window !== 'undefined' ? window.innerHeight / 2 : 0;
if (typeof window !== 'undefined') {
  const track = (e) => {
    liveX = e.clientX;
    liveY = e.clientY;
  };
  window.addEventListener('pointermove', track, { passive: true });
  window.addEventListener('pointerdown', track, { passive: true });
}
export function getLiveCursorPosition() {
  return { x: liveX, y: liveY };
}

// ── Telegram-style circular reveal ──────────────────────────────────────
// Deliberately NOT using the View Transitions API — its root pseudo-element
// coordinate space (document vs viewport, scroll offsets, snapshot sizing)
// proved unreliable here. Instead: the real theme switches INSTANTLY under
// an opaque `position: fixed` overlay painted with the OLD theme's flat
// background color (so nothing visibly changes yet). A growing circular
// HOLE is then punched through that overlay via `mask-image` — not
// `clip-path` — because clip-path can only show/hide a solid shape (the
// overlay itself), whereas mask-image lets the hole be genuinely
// transparent, so the real (already-switched) page content shows through
// it live as it grows, instead of a flat color swatch that only reveals
// the real content once the animation finishes. The hole starts at radius
// 0 exactly at the click point and grows to cover the screen — driven by
// a manual rAF loop (mask-image gradients don't animate via the Web
// Animations API), so its coordinates are always plain viewport pixels.
let activeOverlay = null;
let activeRafId = null;

// cubic-bezier(0.65, 0, 0.35, 1) evaluated at a given time-progress t,
// via Newton-Raphson — mirrors the easing used by the old WAAPI version.
function bezierEase(x1, y1, x2, y2) {
  const A = (a1, a2) => 1 - 3 * a2 + 3 * a1;
  const B = (a1, a2) => 3 * a2 - 6 * a1;
  const C = (a1) => 3 * a1;
  const calcX = (t) => ((A(x1, x2) * t + B(x1, x2)) * t + C(x1)) * t;
  const calcY = (t) => ((A(y1, y2) * t + B(y1, y2)) * t + C(y1)) * t;
  const calcSlope = (t) => 3 * A(x1, x2) * t * t + 2 * B(x1, x2) * t + C(x1);
  return (x) => {
    if (x <= 0) return 0;
    if (x >= 1) return 1;
    let t = x;
    for (let i = 0; i < 6; i++) {
      const slope = calcSlope(t);
      if (Math.abs(slope) < 1e-6) break;
      t -= (calcX(t) - x) / slope;
    }
    return calcY(t);
  };
}
const revealEasing = bezierEase(0.65, 0, 0.35, 1);

function setHoleRadius(overlay, x, y, r) {
  // Hard-stop radial-gradient used as a mask: fully transparent (the hole)
  // inside r, fully opaque (still showing the overlay's old color) outside
  // it. r is clamped to a hair above 0 — some engines reject `0px 0px`.
  //
  // IMPORTANT: mask-image gradients default to LUMINANCE masking, not
  // alpha. `black` and `transparent` are both RGB (0,0,0) — identical
  // luminance — so a transparent→black gradient masks out the ENTIRE
  // overlay everywhere, not just inside the hole. The "stay visible" stop
  // must be `white` (full luminance) for luminance masking to treat it as
  // opaque.
  const clamped = Math.max(r, 0.01);
  const gradient = `radial-gradient(circle at ${x}px ${y}px, transparent ${clamped}px, white ${clamped}px)`;
  overlay.style.maskImage = gradient;
  overlay.style.webkitMaskImage = gradient;
}

export function applyTheme(id, originX, originY) {
  const commit = () => {
    document.body.dataset.theme = id;
    localStorage.setItem('urbaneye_theme', id);
    window.dispatchEvent(new CustomEvent('urbaneye-theme', { detail: id }));
  };

  const prefersReducedMotion =
    typeof window !== 'undefined' &&
    window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

  const rawX = originX ?? getLiveCursorPosition().x;
  const rawY = originY ?? getLiveCursorPosition().y;
  const x = Number.isFinite(rawX) ? rawX : window.innerWidth / 2;
  const y = Number.isFinite(rawY) ? rawY : window.innerHeight / 2;

  if (prefersReducedMotion || typeof document === 'undefined') {
    commit();
    return;
  }

  // A previous reveal still mid-flight (fast double-toggle) — stop its
  // rAF loop and drop its overlay immediately rather than letting two
  // reveals run at once.
  if (activeOverlay) {
    if (activeRafId != null) cancelAnimationFrame(activeRafId);
    activeOverlay.remove();
    activeOverlay = null;
    activeRafId = null;
  }

  // Freeze the OLD theme's flat background color now, before switching —
  // referencing var(--page-bg) directly would live-update the instant the
  // theme flips underneath, making the overlay match the NEW theme instead
  // of masking the OLD one.
  const oldBg = getComputedStyle(document.body).getPropertyValue('--page-bg').trim() || '#04040f';

  const maxRadius = Math.hypot(
    Math.max(x, window.innerWidth - x),
    Math.max(y, window.innerHeight - y)
  );

  const overlay = document.createElement('div');
  overlay.style.position = 'fixed';
  overlay.style.inset = '0';
  overlay.style.zIndex = '2147483647';
  overlay.style.pointerEvents = 'none';
  overlay.style.background = oldBg;
  setHoleRadius(overlay, x, y, 0);
  document.body.appendChild(overlay);
  activeOverlay = overlay;

  // Switch the real theme now, instantly, hidden behind the still-fully-
  // opaque overlay — the growing mask hole is what reveals it, live.
  commit();

  const duration = 850;
  const start = performance.now();

  const step = (now) => {
    const t = Math.min(1, (now - start) / duration);
    setHoleRadius(overlay, x, y, revealEasing(t) * maxRadius);
    if (t < 1) {
      activeRafId = requestAnimationFrame(step);
    } else {
      activeRafId = null;
      if (activeOverlay === overlay) activeOverlay = null;
      overlay.remove();
    }
  };
  activeRafId = requestAnimationFrame(step);
}

// react hook — stays in sync across the app
export function useTheme() {
  const [theme, setThemeState] = useState(getTheme());
  useEffect(() => {
    const on = (e) => setThemeState(e.detail);
    window.addEventListener('urbaneye-theme', on);
    return () => window.removeEventListener('urbaneye-theme', on);
  }, []);
  return [theme, applyTheme];
}
