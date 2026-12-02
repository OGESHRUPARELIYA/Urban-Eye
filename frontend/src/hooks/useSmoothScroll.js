import { useEffect } from 'react';

// Smooths native wheel scrolling: even a fast, hard wheel flick gets turned
// into a gentler glide instead of jumping the page instantly. We intercept
// wheel input, clamp+scale how far each tick can move the target, then ease
// the actual scroll position toward that target every animation frame.
//
// IMPORTANT — zoom safety: wheel events fired while the user is zooming
// (Ctrl/Cmd + scroll wheel, or a trackpad pinch, which browsers also report
// as a wheel event with ctrlKey set) must NOT be intercepted or
// preventDefault()'d, or the browser's native page-zoom breaks. Those events
// are ignored here and left to pass through untouched so zooming always
// keeps working normally.
//
// Opt into this per-page by calling the hook inside the component — it's
// scoped to that component's lifetime (listener added/removed with it), so
// pages that don't call it keep normal native scrolling.
export function useSmoothScroll({ enabled = true } = {}) {
  useEffect(() => {
    if (!enabled) return undefined;

    const maxWheelStep = 90;   // px — caps how much one wheel tick can add, however hard it's scrolled
    const speedFactor = 0.55;  // <1 — scales down every tick, so fast scrolling still covers less distance
    const ease = 0.09;         // how quickly the visible scroll catches up to the target each frame — lower = slower/silkier

    let target = window.scrollY;
    let current = window.scrollY;
    let rafId = null;

    const maxScroll = () => document.documentElement.scrollHeight - window.innerHeight;

    const step = () => {
      current += (target - current) * ease;
      if (Math.abs(target - current) < 0.5) {
        current = target;
        window.scrollTo(0, current);
        rafId = null;
        return;
      }
      window.scrollTo(0, current);
      rafId = requestAnimationFrame(step);
    };

    const onWheel = (e) => {
      // Let pinch-zoom / Ctrl+wheel / Cmd+wheel zoom pass through untouched —
      // never preventDefault() or hijack these, or browser zoom breaks.
      if (e.ctrlKey || e.metaKey) return;

      e.preventDefault();
      const clampedDelta = Math.max(-maxWheelStep, Math.min(maxWheelStep, e.deltaY));
      target = Math.max(0, Math.min(maxScroll(), target + clampedDelta * speedFactor));
      if (rafId === null) rafId = requestAnimationFrame(step);
    };

    window.addEventListener('wheel', onWheel, { passive: false });
    return () => {
      window.removeEventListener('wheel', onWheel);
      if (rafId !== null) cancelAnimationFrame(rafId);
    };
  }, [enabled]);
}
