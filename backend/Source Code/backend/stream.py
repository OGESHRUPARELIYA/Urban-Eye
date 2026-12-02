"""
Streaming helpers - Urban Eye Live Mode

Two things live here:
  - mjpeg_generator(): turns one camera's `state.latest_frame` (kept fresh
    by the worker thread in sessions.py) into a multipart/x-mixed-replace
    byte stream that a plain <img src="..."> tag can play.
  - camera_snapshot(): a JSON-able dict of a camera's current counts, used
    by the /ws endpoint to push live numbers alongside the video.
"""

import time
import cv2

FPS_CAP = 20
FRAME_INTERVAL = 1.0 / FPS_CAP
# Once the source video ends (state.done), keep serving the final frame at
# a slower cadence for a while so the browser <img> doesn't just hang/error
# out, then stop - the frontend treats a closed stream as "finished".
DONE_LINGER_SECONDS = 5


def mjpeg_generator(camera, stop_event):
    """Streams `state.latest_frame` — every class combined (vehicles,
    Ambulance/Fire Engine, Helmet/NHelmet). Shared by the Live Monitor
    page and the Helmet AI page."""
    boundary = b"--frame"
    done_since = None

    while not stop_event.is_set():
        state = camera.state
        if state is None:
            time.sleep(FRAME_INTERVAL)
            continue

        with state.frame_lock:
            frame = state.latest_frame.copy()

        ok, buf = cv2.imencode(".jpg", frame, [cv2.IMWRITE_JPEG_QUALITY, 80])
        if ok:
            jpg = buf.tobytes()
            yield (
                boundary + b"\r\n"
                b"Content-Type: image/jpeg\r\n"
                b"Content-Length: " + str(len(jpg)).encode() + b"\r\n\r\n"
                + jpg + b"\r\n"
            )

        if state.done:
            done_since = done_since or time.time()
            if time.time() - done_since > DONE_LINGER_SECONDS:
                break
            time.sleep(FRAME_INTERVAL * 4)
        elif getattr(state, "run_event", None) is not None and not state.run_event.is_set():
            # Paused (red lane): the frame isn't changing, so resend it only
            # twice a second - enough for a newly opened page to get the
            # frozen frame and to keep the connection alive - instead of
            # re-encoding the same picture 20 times a second. Wakes up
            # immediately when the lane turns green again.
            state.run_event.wait(timeout=0.5)
        else:
            time.sleep(FRAME_INTERVAL)


def camera_snapshot(camera):
    """One camera's current detection state, JSON-ready. Safe to call
    before start() (state is None) or after the source video has ended
    (state.done)."""
    state = camera.state
    if state is None:
        return {
            "index": camera.index,
            "label": camera.label,
            "ready": False,
            "frameReady": False,
        }

    total_vehicles, density, green_time = state.signal_calc.get_signal_data(state.live_counts)

    return {
        "index": camera.index,
        "label": camera.label,
        "ready": True,
        "frameReady": bool(getattr(state, "frame_ready", True)),
        "done": state.done,
        # True while this lane's signal is red (video + both models paused).
        "paused": bool(getattr(state, "run_event", None) is not None and not state.run_event.is_set()),
        "liveCounts": dict(state.live_counts),
        "vehicleCounts": dict(state.unique_counts),
        "vehicleTotal": state.unique_total,
        "emergencyCounts": dict(state.emg_unique_counts),
        "emergencyTotal": state.emg_unique_total,
        # Confirmed emergency-class boxes in THIS frame only — used by the
        # frontend to know whether the ambulance/fire engine that pre-empted
        # the signal is still actually on screen right now, so it can hold
        # the lane green for as long as that's true (plus a short exit
        # grace) instead of releasing it on a fixed timer.
        "emergencyLiveCounts": dict(getattr(state, "emg_live_counts", {})),
        "signal": {
            "totalVehicles": total_vehicles,
            "density": density,
            "greenTimeSeconds": green_time,
        },
    }
