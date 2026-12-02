"""
Session manager - Urban Eye Live Mode

Owns the lifecycle of one "Run Detection" request from the frontend:

  1. create_session()   - save uploaded video(s) to disk, grab first frame
                           of each so the browser can show an ROI picker.
  2. set_roi()           - store the polygon (or None/skip) the user drew
                           for one camera, in ORIGINAL frame pixel coords.
  3. start_session()     - once every camera has an ROI decision, spin up
                           one detection thread per camera (reusing the
                           existing desktop _CombinedStreamState /
                           _combined_stream_worker from combined_detection.py
                           unchanged) and flip status to "running".
  4. get_session()/stop_session() - used by the streaming + websocket layer
                           and by cleanup.

In-memory only (dict keyed by session id) - fine for a single-process dev
server. Nothing here touches cv2.imshow/waitKey, so it's safe to run
headless on a server.
"""

import os
import sys
import time
import uuid
import shutil
import threading
import base64

import cv2
import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))          # .../backend
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))  # .../Source Code

from detection.combined_detection import _CombinedStreamState, _combined_stream_worker
from config import PROJECT_ROOT

UPLOAD_ROOT = os.path.join(PROJECT_ROOT, "uploads_live")
os.makedirs(UPLOAD_ROOT, exist_ok=True)

# How long a session survives with no client polling it (stream/ws) before
# cleanup() reaps it - guards against a browser tab being closed mid-run.
SESSION_TTL_SECONDS = 60 * 30

LANE_LABELS = ["North", "South", "East", "West"]


class Camera:
    """One uploaded video: its file on disk, first-frame preview, ROI
    decision, and (once running) the live _CombinedStreamState."""

    def __init__(self, index, path, label):
        self.index = index
        self.path = path
        self.label = label

        cap = cv2.VideoCapture(path)
        if not cap.isOpened():
            raise ValueError(f"Cannot open uploaded video: {label}")
        self.orig_w = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH))
        self.orig_h = int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT))
        ok, frame = cap.read()
        cap.release()
        if not ok:
            raise ValueError(f"Cannot read first frame: {label}")

        # Preview frame handed to the browser for ROI drawing - capped at
        # 960px wide so the payload stays small; ROI points come back
        # normalized (0..1) so this display size never has to match the
        # original resolution.
        disp_w = min(960, self.orig_w)
        disp_h = int(self.orig_h * (disp_w / self.orig_w))
        preview = cv2.resize(frame, (disp_w, disp_h))
        ok, buf = cv2.imencode(".jpg", preview, [cv2.IMWRITE_JPEG_QUALITY, 85])
        self.preview_b64 = base64.b64encode(buf.tobytes()).decode("ascii") if ok else None
        self.preview_w = disp_w
        self.preview_h = disp_h

        self.roi_polygon = None   # np.int32 array in ORIGINAL pixel coords, or None
        self.roi_set = False      # True once the user confirms or explicitly skips
        self.state = None         # _CombinedStreamState, set on start()

    def set_roi(self, norm_points):
        """norm_points: list of [x,y] each in [0,1], or None/[] to skip ROI
        (full-frame detection) for this camera."""
        if norm_points and len(norm_points) >= 3:
            pts = np.array(
                [(int(x * self.orig_w), int(y * self.orig_h)) for x, y in norm_points],
                dtype=np.int32,
            )
            self.roi_polygon = pts
        else:
            self.roi_polygon = None
        self.roi_set = True

    def to_public_dict(self):
        return {
            "index": self.index,
            "label": self.label,
            "width": self.orig_w,
            "height": self.orig_h,
            "previewWidth": self.preview_w,
            "previewHeight": self.preview_h,
            "previewImage": f"data:image/jpeg;base64,{self.preview_b64}" if self.preview_b64 else None,
        }


class Session:
    def __init__(self, session_id, cameras):
        self.id = session_id
        self.cameras = cameras           # list[Camera], len 1 or 4
        self.status = "awaiting_roi"     # awaiting_roi -> running -> stopped
        self.stop_event = threading.Event()
        self.threads = []
        self.created_at = time.time()
        self.last_touch = time.time()
        self.lock = threading.Lock()
        # 4-lane sessions run only the camera whose signal is green (set by
        # the frontend's signal engine via POST /active); the other three
        # are paused. Lane 0 starts green, matching the frontend's cycle.
        self.active_index = 0 if len(cameras) > 1 else None

    def touch(self):
        self.last_touch = time.time()

    def all_roi_set(self):
        return all(cam.roi_set for cam in self.cameras)

    def start(self):
        with self.lock:
            if self.status != "awaiting_roi":
                return
            multi = len(self.cameras) > 1
            for cam in self.cameras:
                cam.state = _CombinedStreamState(
                    cam.index, cam.path, cam.roi_polygon,
                    loop=True,
                    start_paused=multi and cam.index != self.active_index,
                )
                t = threading.Thread(
                    target=_combined_stream_worker,
                    args=(cam.state, self.stop_event),
                    daemon=True,
                )
                self.threads.append(t)
                t.start()
            self.status = "running"

    def set_active(self, cam_index):
        """Run only `cam_index` (the green lane); pause every other camera.
        Paused cameras keep their position, trackers and last annotated
        frame, and continue from the next frame when resumed. None = run
        all cameras. No-op for single-feed sessions."""
        with self.lock:
            if len(self.cameras) <= 1:
                return
            self.active_index = cam_index
            for cam in self.cameras:
                if cam.state is None:
                    continue
                if cam_index is None or cam.index == cam_index:
                    cam.state.run_event.set()
                else:
                    cam.state.run_event.clear()

    def is_paused(self, cam):
        return cam.state is not None and not cam.state.run_event.is_set()

    def stop(self):
        self.stop_event.set()
        # Wake any paused workers so they notice stop_event and exit.
        for cam in self.cameras:
            if cam.state is not None:
                cam.state.run_event.set()
        for t in self.threads:
            t.join(timeout=5)
        for cam in self.cameras:
            if cam.state is not None:
                try:
                    cam.state.cap.release()
                except Exception:
                    pass
        self.status = "stopped"


_sessions = {}
_sessions_lock = threading.Lock()


def create_session(files):
    """files: list of (label, tmp_upload_path) already saved to disk by the
    route handler. Builds the Session + per-camera first-frame previews."""
    session_id = uuid.uuid4().hex[:12]
    session_dir = os.path.join(UPLOAD_ROOT, session_id)
    os.makedirs(session_dir, exist_ok=True)

    cameras = []
    for idx, (label, tmp_path) in enumerate(files):
        ext = os.path.splitext(tmp_path)[1] or ".mp4"
        dest = os.path.join(session_dir, f"cam{idx}{ext}")
        shutil.move(tmp_path, dest)
        cameras.append(Camera(idx, dest, label))

    session = Session(session_id, cameras)
    with _sessions_lock:
        _sessions[session_id] = session
    return session


def get_session(session_id):
    with _sessions_lock:
        session = _sessions.get(session_id)
    if session:
        session.touch()
    return session


def remove_session(session_id):
    with _sessions_lock:
        session = _sessions.pop(session_id, None)
    if session:
        session.stop()
        shutil.rmtree(os.path.join(UPLOAD_ROOT, session_id), ignore_errors=True)


def reap_stale_sessions():
    """Call periodically (see app.py startup) to release resources for
    sessions whose browser tab was closed without hitting DELETE."""
    now = time.time()
    stale = []
    with _sessions_lock:
        for sid, s in _sessions.items():
            if now - s.last_touch > SESSION_TTL_SECONDS:
                stale.append(sid)
    for sid in stale:
        remove_session(sid)
