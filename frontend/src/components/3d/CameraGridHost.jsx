import { createContext, useContext, useRef, useState, useCallback, useEffect, Suspense, lazy } from 'react';
import { createPortal } from 'react-dom';

const CameraGrid = lazy(() => import('./CameraGrid.jsx'));

// Neutral placeholder so the scene has something to render — and its
// shaders/geometry can compile and warm up — before any page has published
// real signal data yet. All-red, no active phase.
const IDLE_SIGNALS = [{ state: 'red' }, { state: 'red' }, { state: 'red' }, { state: 'red' }];
const IDLE_PROPS = {
  signals: IDLE_SIGNALS,
  signalPhaseIndex: -1,
  emergency: null,
  phaseRemaining: null,
  connection: 'simulation',
};

const PublishContext = createContext(null); // setter for live props
const SlotContext = createContext(null);    // setter for the visible DOM slot

/**
 * Keeps exactly ONE CameraGrid instance — its WebGL context, compiled
 * shaders, and built-up 3D scene graph — alive for the whole app session,
 * instead of destroying and rebuilding all of it every time the Sim
 * Monitor page mounts/unmounts (which is what caused the load lag/animation
 * stutter on every visit).
 *
 * Mount this once near the app root. It starts building the scene
 * immediately in a hidden 1x1-ish offscreen container — while the person
 * is still on Landing/Login/Home — so it's already warm by the time they
 * first open Sim → Monitor. Pages never own the canvas directly: they call
 * `useCameraGridSlot()` for a place to render it into while they're
 * mounted, and `usePublishCameraGrid(...)` to feed it their own live
 * signal data each render (so the pole lights stay perfectly in sync with
 * that page's own timing source, exactly as before).
 */
export function CameraGridHost({ children }) {
  const offscreenRef = useRef(null);
  const [slot, setSlot] = useState(null);
  const [props, setProps] = useState(IDLE_PROPS);

  const target = slot || offscreenRef.current;

  return (
    <PublishContext.Provider value={setProps}>
      <SlotContext.Provider value={setSlot}>
        {children}

        {/* Hidden fallback home — keeps the canvas mounted (and its scene
            warm) whenever no page is actively displaying it, instead of
            unmounting/disposing it. */}
        <div
          ref={offscreenRef}
          aria-hidden="true"
          style={{ position: 'fixed', top: 0, left: 0, width: 480, height: 480, overflow: 'hidden', opacity: 0, pointerEvents: 'none', zIndex: -1 }}
        />

        {target && createPortal(
          <Suspense fallback={null}>
            <CameraGrid
              signals={props.signals}
              signalPhaseIndex={props.signalPhaseIndex}
              emergency={props.emergency}
              phaseRemaining={props.phaseRemaining}
              connection={props.connection}
            />
          </Suspense>,
          target
        )}
      </SlotContext.Provider>
    </PublishContext.Provider>
  );
}

// Call every render from the page that "owns" the live data, with its own
// signals/phase/emergency — keeps the shared 3D view perfectly in sync
// with that page's timing source, same as when CameraGrid was mounted
// locally.
export function usePublishCameraGrid({ signals, signalPhaseIndex, emergency, phaseRemaining, connection }) {
  const setProps = useContext(PublishContext);
  useEffect(() => {
    setProps?.({ signals, signalPhaseIndex, emergency, phaseRemaining, connection });
  }, [setProps, signals, signalPhaseIndex, emergency, phaseRemaining, connection]);
}

// Returns a ref callback: attach it to a container div to give the shared
// 3D canvas somewhere to render while this page is mounted. On unmount the
// canvas automatically falls back to the hidden offscreen home instead of
// being torn down — so navigating away and back is instant, not a reload.
export function useCameraGridSlot() {
  const setSlot = useContext(SlotContext);
  return useCallback((node) => {
    setSlot?.(node || null);
  }, [setSlot]);
}
