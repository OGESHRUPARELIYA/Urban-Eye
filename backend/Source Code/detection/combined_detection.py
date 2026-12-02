"""
Combined Detection Module - Urban Eye
Runs the vehicle model (yolov8s.pt) and the emergency/helmet model (best.pt)
on the SAME frame, CONCURRENTLY in two threads (PyTorch releases the GIL
during tensor compute, so this overlaps real work even on CPU), then draws
both sets of boxes into a single window. Neither existing single-model
script is modified.
"""

import os
os.environ["KMP_DUPLICATE_LIB_OK"] = "TRUE"

import sys
import time
import threading
import traceback
from collections import defaultdict
import cv2
import numpy as np
import torch
from ultralytics import YOLO

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from config import (
    DEVICE, HALF, MODEL_PATH, DISPLAY_WIDTH,
    TARGET_CLASSES, CLASS_COLORS, CONFIDENCE_THRESHOLDS, MIN_CONFIDENCE,
    EMERGENCY_MODEL_PATH, EMERGENCY_CLASSES, EMERGENCY_CLASS_COLORS,
    EMERGENCY_CONFIDENCE_THRESHOLDS, EMERGENCY_MIN_CONFIDENCE,
    EMERGENCY_TRACKER_CONFIG, EMERGENCY_IMG_SIZE, EMERGENCY_VOTE_WINDOW,
    EMERGENCY_COUNT_CONFIRM_FRAMES,
    EMERGENCY_ROI_MIN_OVERLAP, EMERGENCY_CROP_TO_ROI, EMERGENCY_ROI_PAD_FRAC,
    VEHICLE_CROP_TO_ROI, VEHICLE_ROI_PAD_FRAC,
    TRACKER_CONFIG, PRINT_INTERVAL,
    PROJECT_ROOT, DETECT_EVERY_N_FRAMES, DETECT_SKIP_MIN_SOURCE_FPS,
)
from traffic_signal.signal_calculator import SignalCalculator

# Reuse ROI + ASCII summary-table helpers already defined elsewhere.
from detection.vehicle_detection import (
    select_roi, is_inside_roi,
    _mid, _title_row, _plain_row, _data_row, _trunc, INNER, _LABEL_W, _COUNT_W, _BAR_W,
    _print_signal_table_multi, _print_summary_multi, _build_grid,
    CELL_W, CELL_H,
)
from detection.roi_utils import build_roi_mask, box_in_roi, roi_bbox, VoteTracker

WINDOW_TITLE = "Urban Eye - Combined Detection"


# --- Frame-skip support (see DETECT_EVERY_N_FRAMES in config.py) ------------

_scaled_tracker_cache = {}
_scaled_tracker_lock = threading.Lock()


def _scaled_tracker_config(path, stride):
    """Return a tracker YAML whose `track_buffer` is divided by `stride`.

    ByteTrack counts `track_buffer` in *processed* frames (Ultralytics builds
    it with a fixed 30 fps assumption), so when the models only run on every
    Nth frame a lost track would otherwise be kept N times longer in real
    time - raising the chance of re-attaching an old ID to a different
    vehicle. Writing a scaled copy keeps the original real-time behaviour.
    The original YAML files are never modified."""
    if stride <= 1:
        return path
    key = (path, stride)
    with _scaled_tracker_lock:
        if key in _scaled_tracker_cache:
            return _scaled_tracker_cache[key]
        import yaml
        with open(path, "r") as fh:
            cfg = yaml.safe_load(fh) or {}
        cfg["track_buffer"] = max(1, int(round(cfg.get("track_buffer", 30) / stride)))
        out_dir = os.path.join(PROJECT_ROOT, "trackers", "_generated")
        os.makedirs(out_dir, exist_ok=True)
        base = os.path.splitext(os.path.basename(path))[0]
        out_path = os.path.join(out_dir, f"{base}_stride{stride}.yaml")
        with open(out_path, "w") as fh:
            yaml.safe_dump(cfg, fh, sort_keys=False)
        _scaled_tracker_cache[key] = out_path
        return out_path


def _clear_tracker_tracks(model):
    """Forget every active/lost track in a model's ByteTrack tracker(s)
    without resetting the track-ID counter (resetting it would hand out IDs
    that the vote/count trackers have already seen)."""
    try:
        trackers = getattr(getattr(model, "predictor", None), "trackers", None) or []
        for t in trackers:
            for attr in ("tracked_stracks", "lost_stracks", "removed_stracks"):
                if hasattr(t, attr):
                    setattr(t, attr, [])
    except Exception:
        traceback.print_exc()


def _detection_stride(cap):
    """How many decoded frames per model pass, for this source."""
    n = max(1, int(DETECT_EVERY_N_FRAMES))
    if n == 1:
        return 1
    fps = cap.get(cv2.CAP_PROP_FPS) or 0
    # Unknown/low frame rate: process every frame, as before.
    if fps < DETECT_SKIP_MIN_SOURCE_FPS:
        return 1
    return n


class _Tracker:
    """Holds per-track majority-vote state for one model's classes."""

    def __init__(self, classes):
        self.classes = classes
        self.history = defaultdict(lambda: defaultdict(int))
        self.majority = {}
        self.unique_counts = {name: 0 for name in classes.values()}
        self.unique_total = 0

    def update(self, track_id, raw_label):
        self.history[track_id][raw_label] += 1
        voted_label = max(self.history[track_id], key=self.history[track_id].get)

        prev_label = self.majority.get(track_id)
        if prev_label is None:
            self.majority[track_id] = voted_label
            self.unique_counts[voted_label] += 1
            self.unique_total += 1
        elif prev_label != voted_label:
            self.unique_counts[prev_label] -= 1
            self.unique_counts[voted_label] += 1
            self.majority[track_id] = voted_label
        return voted_label


def _draw_box(frame, x1, y1, x2, y2, color, text, font_scale, thickness):
    cv2.rectangle(frame, (x1, y1), (x2, y2), color, 2)
    (tw, th), _ = cv2.getTextSize(text, cv2.FONT_HERSHEY_SIMPLEX, font_scale, thickness)
    cv2.rectangle(frame, (x1, y1 - th - 10), (x1 + tw, y1), color, -1)
    cv2.putText(frame, text, (x1, y1 - 5),
                cv2.FONT_HERSHEY_SIMPLEX, font_scale, (0, 0, 0), thickness, cv2.LINE_AA)


def _print_combined_summary(source, veh_tracker, emg_tracker):
    name = _trunc(os.path.basename(source), INNER - 12)
    print()
    print(_mid(double=True))
    print(_title_row("  COMBINED DETECTION SUMMARY"))
    print(_mid(double=True))
    print(_plain_row(f"Source : {name}"))

    print(_mid())
    print(_plain_row("Vehicles"))
    print(_mid())
    for vname, count in veh_tracker.unique_counts.items():
        print(_data_row(vname, count))
    print(_mid())
    print(_data_row("Vehicle TOTAL", veh_tracker.unique_total, show_bar=False))

    print(_mid())
    print(_plain_row("Emergency / Helmet"))
    print(_mid())
    for cname, count in emg_tracker.unique_counts.items():
        print(_data_row(cname, count))
    print(_mid())
    print(_data_row("Emg/Helmet TOTAL", emg_tracker.unique_total, show_bar=False))
    print(_mid(double=True))
    print()


def run_combined_detection(source):
    """Run vehicle + emergency/helmet detection together, one window, one loop."""
    print(f"  Device: {'GPU (' + torch.cuda.get_device_name(0) + ')' if DEVICE == 0 else 'CPU'}")
    model_v = YOLO(MODEL_PATH)
    model_e = YOLO(EMERGENCY_MODEL_PATH)

    cap = cv2.VideoCapture(source)
    if not cap.isOpened():
        print(f"[ERROR] Cannot open video source: {source}")
        sys.exit(1)

    orig_w    = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH))
    orig_h    = int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT))
    display_h = int(orig_h * (DISPLAY_WIDTH / orig_w))

    ret, first_frame = cap.read()
    if not ret:
        print("[ERROR] Cannot read first frame.")
        sys.exit(1)

    roi_polygon = select_roi(first_frame, DISPLAY_WIDTH, display_h)
    cap.set(cv2.CAP_PROP_POS_FRAMES, 0)
    roi_mask = build_roi_mask(roi_polygon, (orig_h, orig_w))

    # Padded crop around the ROI, fed to the emergency model.
    if EMERGENCY_CROP_TO_ROI:
        crop_x0, crop_y0, crop_x1, crop_y1 = roi_bbox(
            roi_polygon, (orig_h, orig_w), EMERGENCY_ROI_PAD_FRAC)
    else:
        crop_x0, crop_y0, crop_x1, crop_y1 = 0, 0, orig_w, orig_h

    # Separate, more loosely-padded crop for the vehicle model - cars/trucks
    # are much bigger than helmets, so a tighter crop risks clipping one
    # that's mostly inside the ROI but extends past its edge.
    if VEHICLE_CROP_TO_ROI:
        veh_crop_x0, veh_crop_y0, veh_crop_x1, veh_crop_y1 = roi_bbox(
            roi_polygon, (orig_h, orig_w), VEHICLE_ROI_PAD_FRAC)
    else:
        veh_crop_x0, veh_crop_y0, veh_crop_x1, veh_crop_y1 = 0, 0, orig_w, orig_h

    cv2.namedWindow(WINDOW_TITLE, cv2.WINDOW_NORMAL)
    cv2.resizeWindow(WINDOW_TITLE, DISPLAY_WIDTH, display_h)

    veh_tracker = _Tracker(TARGET_CLASSES)
    emg_tracker = VoteTracker(EMERGENCY_CLASSES, window=EMERGENCY_VOTE_WINDOW,
                               confirm_frames=EMERGENCY_COUNT_CONFIRM_FRAMES)
    signal_calc = SignalCalculator(silent=False)

    font_scale = min(0.8, max(0.35, (orig_w / 1280) * 0.4))
    thickness  = max(1, int(round(font_scale * 2)))

    last_print = time.time()

    # Two separate tracker YAML instances so the vehicle and emergency models
    # don't share/clobber internal ByteTrack state when run concurrently.
    def _track_vehicle(frame, out):
        out["v"] = model_v.track(
            frame, classes=list(TARGET_CLASSES.keys()),
            conf=MIN_CONFIDENCE, tracker=TRACKER_CONFIG,
            persist=True, verbose=False, device=DEVICE, half=HALF,
        )

    def _track_emergency(crop, out):
        out["e"] = model_e.track(
            crop, classes=list(EMERGENCY_CLASSES.keys()),   # Motorbike/PNumber excluded
            conf=EMERGENCY_MIN_CONFIDENCE, imgsz=EMERGENCY_IMG_SIZE,
            tracker=EMERGENCY_TRACKER_CONFIG,
            persist=True, verbose=False, device=DEVICE, half=HALF,
        )

    while True:
        ret, frame = cap.read()
        if not ret:
            print("[INFO] End of video stream.")
            break

        # --- Run both models concurrently ---
        # Each model gets its own padded ROI crop (vehicle crop is more
        # loosely padded — see VEHICLE_ROI_PAD_FRAC in config.py). frame/crop
        # are only read (never written) by either model.track() call, so
        # sharing across threads is safe. Drawing happens afterwards, back
        # on the main thread, once both have finished.
        veh_crop = frame[veh_crop_y0:veh_crop_y1, veh_crop_x0:veh_crop_x1]
        emg_crop = frame[crop_y0:crop_y1, crop_x0:crop_x1]
        results_out = {}
        t_v = threading.Thread(target=_track_vehicle, args=(veh_crop, results_out))
        t_e = threading.Thread(target=_track_emergency, args=(emg_crop, results_out))
        t_v.start()
        t_e.start()
        t_v.join()
        t_e.join()

        results_v = results_out["v"]
        results_e = results_out["e"]

        live_counts = {name: 0 for name in TARGET_CLASSES.values()}

        for result in results_v:
            boxes = result.boxes
            if boxes is None or boxes.id is None:
                continue
            for box in boxes:
                cls_id   = int(box.cls[0])
                conf     = float(box.conf[0])
                track_id = int(box.id[0])
                raw_label = TARGET_CLASSES.get(cls_id)
                if raw_label is None:
                    continue
                if conf < CONFIDENCE_THRESHOLDS.get(cls_id, MIN_CONFIDENCE):
                    continue

                # Box coords are relative to veh_crop — shift back to
                # full-frame coordinates before ROI-testing/drawing on `frame`.
                cx1, cy1, cx2, cy2 = map(int, box.xyxy[0])
                x1, y1, x2, y2 = cx1 + veh_crop_x0, cy1 + veh_crop_y0, cx2 + veh_crop_x0, cy2 + veh_crop_y0
                cx, cy = (x1 + x2) // 2, (y1 + y2) // 2
                if roi_polygon is not None and not is_inside_roi(cx, cy, roi_polygon):
                    continue

                voted_label = veh_tracker.update(track_id, raw_label)
                voted_cls_id = next(k for k, v in TARGET_CLASSES.items() if v == voted_label)
                live_counts[voted_label] += 1

                color = CLASS_COLORS[voted_cls_id]
                _draw_box(frame, x1, y1, x2, y2, color,
                          f"ID:{track_id} {voted_label} {conf:.2f}", font_scale, thickness)

        signal_calc.update(live_counts)

        # --- Draw emergency/helmet results (already computed above, in parallel) ---
        for result in results_e:
            boxes = result.boxes
            if boxes is None or boxes.id is None:
                continue
            for box in boxes:
                cls_id   = int(box.cls[0])
                conf     = float(box.conf[0])
                track_id = int(box.id[0])
                raw_label = EMERGENCY_CLASSES.get(cls_id)
                if raw_label is None:
                    continue
                if conf < EMERGENCY_CONFIDENCE_THRESHOLDS.get(cls_id, EMERGENCY_MIN_CONFIDENCE):
                    continue

                # Box coords are relative to emg_crop — shift back to full-frame
                # coordinates before ROI-testing/drawing on `frame`.
                cx1, cy1, cx2, cy2 = map(int, box.xyxy[0])
                x1, y1, x2, y2 = cx1 + crop_x0, cy1 + crop_y0, cx2 + crop_x0, cy2 + crop_y0
                if not box_in_roi(roi_mask, x1, y1, x2, y2, EMERGENCY_ROI_MIN_OVERLAP):
                    continue

                # Emergency tracker uses its own track-id namespace (separate model.track
                # call), so prefix to avoid colliding with vehicle track IDs in the vote map.
                voted_label = emg_tracker.update(f"e{track_id}", raw_label)
                voted_cls_id = next(k for k, v in EMERGENCY_CLASSES.items() if v == voted_label)

                color = EMERGENCY_CLASS_COLORS[voted_cls_id]
                _draw_box(frame, x1, y1, x2, y2, color,
                          f"ID:{track_id} {voted_label} {conf:.2f}", font_scale, thickness)

        display_frame = cv2.resize(frame, (DISPLAY_WIDTH, display_h))
        cv2.imshow(WINDOW_TITLE, display_frame)

        if time.time() - last_print >= PRINT_INTERVAL:
            last_print = time.time()
            bd = " ".join(f"{k}:{v}" for k, v in emg_tracker.unique_counts.items() if v > 0) or "-"
            print(f"[LIVE] Emergency/Helmet -> {bd}")

        if cv2.waitKey(1) & 0xFF == ord("q"):
            break

    print()
    cap.release()
    cv2.destroyAllWindows()
    _print_combined_summary(source, veh_tracker, emg_tracker)


# ==============================================================================
# Multi-stream combined detection - up to 4 videos, 2x2 grid
# ==============================================================================

def _print_emergency_summary_multi(active_states):
    all_totals  = {name: 0 for name in EMERGENCY_CLASSES.values()}
    grand_total = 0

    print()
    print(_mid(double=True))
    print(_title_row("  EMERGENCY/HELMET SUMMARY - ALL CAMERAS"))

    for st in active_states:
        name     = _trunc(os.path.basename(st.source), INNER - 18)
        cam_line = f"Camera {st.idx + 1}  |  {name}"

        print(_mid(double=True))
        print(_plain_row(cam_line))
        print(_mid())
        print("|  " + "Class".ljust(_LABEL_W) + "Count".rjust(_COUNT_W)
              + "  " + "".ljust(_BAR_W) + "|")
        print(_mid())

        for cname, count in st.emg_unique_counts.items():
            print(_data_row(cname, count))
            all_totals[cname] += count

        grand_total += st.emg_unique_total
        print(_mid())
        print(_data_row("TOTAL", st.emg_unique_total, show_bar=False))

    print(_mid(double=True))
    print(_title_row("  COMBINED EMERGENCY/HELMET TOTAL"))
    print(_mid())
    print("|  " + "Class".ljust(_LABEL_W) + "Count".rjust(_COUNT_W)
          + "  " + "".ljust(_BAR_W) + "|")
    print(_mid())
    for cname, count in all_totals.items():
        print(_data_row(cname, count))
    print(_mid())
    print(_data_row("GRAND TOTAL", grand_total, show_bar=False))
    print(_mid(double=True))
    print()


class _CombinedStreamState:
    """All mutable state for one video stream, both models."""

    def __init__(self, idx, source, roi_polygon, loop=False, start_paused=False):
        self.idx         = idx
        self.source      = source
        self.roi_polygon = roi_polygon

        # Live Mode "only the green lane runs" support (see sessions.py):
        #   run_event set   -> this camera decodes + runs both models
        #   run_event clear -> paused: no decoding, no vehicle model, no
        #                      emergency/helmet model; latest_frame keeps the
        #                      last annotated frame (boxes stay visible) and
        #                      resuming continues from the very next frame.
        # The first frame is always processed even when starting paused, so
        # every tile has a real (annotated) picture right away.
        self.run_event = threading.Event()
        if not start_paused:
            self.run_event.set()
        # loop=True: when the video ends, jump back to the first frame and
        # keep going instead of finishing (Live Mode sessions).
        self.loop = loop
        self.model_v     = YOLO(MODEL_PATH)
        self.model_e     = YOLO(EMERGENCY_MODEL_PATH)

        self.cap = cv2.VideoCapture(source)
        if not self.cap.isOpened():
            raise RuntimeError(f"[ERROR] Cannot open: {source}")

        self.orig_w = int(self.cap.get(cv2.CAP_PROP_FRAME_WIDTH))
        self.orig_h = int(self.cap.get(cv2.CAP_PROP_FRAME_HEIGHT))

        # Frame skipping: run the models on every `stride`-th frame only.
        # Frame-count based settings below are scaled by the same factor so
        # their real-time meaning is unchanged (see config.py).
        self.stride = _detection_stride(self.cap)
        self.veh_tracker_cfg = _scaled_tracker_config(TRACKER_CONFIG, self.stride)
        self.emg_tracker_cfg = _scaled_tracker_config(EMERGENCY_TRACKER_CONFIG, self.stride)
        self.frame_no = 0
        # Boxes drawn on the last processed frame, redrawn on skipped frames
        # so the streamed video doesn't flicker between boxed/unboxed frames.
        self.last_boxes = []

        # Vehicle-side state (attribute names match _StreamState in
        # vehicle_detection.py so _print_signal_table_multi / _print_summary_multi
        # can be reused directly without modification).
        self.veh_tracker  = _Tracker(TARGET_CLASSES)
        self.unique_counts = self.veh_tracker.unique_counts
        self.unique_total  = 0
        self.live_counts   = {name: 0 for name in TARGET_CLASSES.values()}
        self.signal_calc   = SignalCalculator(silent=True)

        # Emergency/helmet-side state (separate names, own summary printer).
        s = self.stride
        self.emg_tracker = VoteTracker(
            EMERGENCY_CLASSES,
            window=max(1, -(-EMERGENCY_VOTE_WINDOW // s)),
            confirm_frames={k: max(1, -(-v // s)) for k, v in EMERGENCY_COUNT_CONFIRM_FRAMES.items()},
        )
        self.emg_unique_counts = self.emg_tracker.unique_counts
        self.emg_unique_total  = 0
        # THIS frame's confirmed emergency boxes only (unlike emg_unique_counts,
        # which is a cumulative "how many distinct ambulances/fire engines have
        # ever been seen" counter that never goes back down). The frontend uses
        # this to know whether the emergency vehicle is still actually on
        # screen right now, so it can hold the lane green for exactly as long
        # as that's true (plus a short exit grace) instead of a fixed timer.
        self.emg_live_counts = {name: 0 for name in EMERGENCY_CLASSES.values()}

        self.roi_mask = build_roi_mask(roi_polygon, (self.orig_h, self.orig_w))
        if EMERGENCY_CROP_TO_ROI:
            self.crop_x0, self.crop_y0, self.crop_x1, self.crop_y1 = roi_bbox(
                roi_polygon, (self.orig_h, self.orig_w), EMERGENCY_ROI_PAD_FRAC)
        else:
            self.crop_x0, self.crop_y0 = 0, 0
            self.crop_x1, self.crop_y1 = self.orig_w, self.orig_h

        # Separate, more loosely-padded crop for the vehicle model - see
        # VEHICLE_ROI_PAD_FRAC in config.py for why it differs from the
        # emergency model's crop above.
        if VEHICLE_CROP_TO_ROI:
            self.veh_crop_x0, self.veh_crop_y0, self.veh_crop_x1, self.veh_crop_y1 = roi_bbox(
                roi_polygon, (self.orig_h, self.orig_w), VEHICLE_ROI_PAD_FRAC)
        else:
            self.veh_crop_x0, self.veh_crop_y0 = 0, 0
            self.veh_crop_x1, self.veh_crop_y1 = self.orig_w, self.orig_h

        # latest_frame: EVERY class combined — vehicles, Ambulance/Fire Engine,
        # and Helmet/NHelmet — this is what both the Live Monitor page and
        # the Helmet AI page stream (same frame, same session/camera).
        self.latest_frame = np.zeros((CELL_H, CELL_W, 3), dtype=np.uint8)
        self.frame_lock   = threading.Lock()
        self.done         = False
        # False until the worker thread below has processed and written at
        # least one real frame — lets callers (the /roi start flow, the
        # frontend before it navigates to Monitor) tell "stream is open but
        # still showing the black placeholder frame" apart from "actually
        # has real video in it".
        self.frame_ready  = False


def _combined_stream_worker(state: _CombinedStreamState, stop_event: threading.Event):
    """Worker thread: runs BOTH models for this camera, sequentially within
    the thread (the 4 cameras already run in their own threads, giving
    plenty of parallelism across cores). Silent on the happy path — but if
    a frame throws (bad crop shape, decoder hiccup, GPU OOM, etc.) it logs
    the traceback with this camera's index and retries the next frame,
    instead of the thread dying silently and leaving the tile stuck black
    forever with no visible error."""
    font_scale = min(0.8, max(0.35, (state.orig_w / 1280) * 0.4))
    thickness  = max(1, int(round(font_scale * 2)))

    while not stop_event.is_set():
        # Paused (red signal): hold here without decoding or running either
        # model. Only after the first frame, so the tile always has a picture.
        if state.frame_ready and not state.run_event.is_set():
            state.run_event.wait(timeout=0.25)
            continue

        ret, frame = state.cap.read()
        if not ret and state.loop:
            # End of video: loop back to the start. Drop the trackers' live
            # tracks first (but keep their ID counter running), so vehicles
            # at the end of the clip can't be matched to the different
            # vehicles at the start - each replayed vehicle gets a fresh ID.
            _clear_tracker_tracks(state.model_v)
            _clear_tracker_tracks(state.model_e)
            state.cap.set(cv2.CAP_PROP_POS_FRAMES, 0)
            ret, frame = state.cap.read()
        if not ret:
            state.done = True
            break

        state.frame_no += 1
        if state.stride > 1 and (state.frame_no - 1) % state.stride != 0:
            # Skipped frame: no model pass. Redraw the last processed frame's
            # boxes so the stream stays smooth; counts/signal keep their last
            # values until the next processed frame.
            try:
                for (bx1, by1, bx2, by2, bcolor, btext) in state.last_boxes:
                    _draw_box(frame, bx1, by1, bx2, by2, bcolor, btext, font_scale, thickness)
                cell = cv2.resize(frame, (CELL_W, CELL_H))
                with state.frame_lock:
                    state.latest_frame = cell
            except Exception:
                traceback.print_exc()
            continue

        drawn_boxes = []
        try:
            # Take the emergency-model crop from the CLEAN frame, before any
            # vehicle boxes/labels are drawn onto `frame` below. .copy() so it's
            # an independent buffer — otherwise it would be a view into `frame`
            # and the vehicle drawing step further down would corrupt it too.
            emg_crop = frame[state.crop_y0:state.crop_y1, state.crop_x0:state.crop_x1].copy()

            # --- Vehicle model pass, on its own (more loosely-padded) ROI crop ---
            veh_crop = frame[state.veh_crop_y0:state.veh_crop_y1, state.veh_crop_x0:state.veh_crop_x1]
            results_v = state.model_v.track(
                veh_crop, classes=list(TARGET_CLASSES.keys()),
                conf=MIN_CONFIDENCE, tracker=state.veh_tracker_cfg,
                persist=True, verbose=False, device=DEVICE, half=HALF,
            )

            live_counts = {name: 0 for name in TARGET_CLASSES.values()}

            for result in results_v:
                boxes = result.boxes
                if boxes is None or boxes.id is None:
                    continue
                for box in boxes:
                    cls_id   = int(box.cls[0])
                    conf     = float(box.conf[0])
                    track_id = int(box.id[0])
                    raw_label = TARGET_CLASSES.get(cls_id)
                    if raw_label is None:
                        continue
                    if conf < CONFIDENCE_THRESHOLDS.get(cls_id, MIN_CONFIDENCE):
                        continue

                    # Box coords are relative to veh_crop — shift back to
                    # full-frame coordinates before ROI-testing/drawing on `frame`.
                    cx1, cy1, cx2, cy2 = map(int, box.xyxy[0])
                    x1 = cx1 + state.veh_crop_x0
                    y1 = cy1 + state.veh_crop_y0
                    x2 = cx2 + state.veh_crop_x0
                    y2 = cy2 + state.veh_crop_y0
                    cx, cy = (x1 + x2) // 2, (y1 + y2) // 2
                    if state.roi_polygon is not None and not is_inside_roi(cx, cy, state.roi_polygon):
                        continue

                    voted_label = state.veh_tracker.update(track_id, raw_label)
                    state.unique_total = state.veh_tracker.unique_total
                    voted_cls_id = next(k for k, v in TARGET_CLASSES.items() if v == voted_label)
                    live_counts[voted_label] += 1

                    color = CLASS_COLORS[voted_cls_id]
                    text = f"ID:{track_id} {voted_label} {conf:.2f}"
                    _draw_box(frame, x1, y1, x2, y2, color, text, font_scale, thickness)
                    drawn_boxes.append((x1, y1, x2, y2, color, text))

            state.live_counts = live_counts
            state.signal_calc.update(live_counts)

            # --- Emergency/helmet model pass, on the clean crop taken above ---
            results_e = state.model_e.track(
                emg_crop, classes=list(EMERGENCY_CLASSES.keys()),   # Motorbike/PNumber excluded
                conf=EMERGENCY_MIN_CONFIDENCE, imgsz=EMERGENCY_IMG_SIZE,
                tracker=state.emg_tracker_cfg,
                persist=True, verbose=False, device=DEVICE, half=HALF,
            )

            # Reset every frame — this is a snapshot of what's confirmed
            # visible THIS frame only, not a running total (see emg_live_counts
            # comment in _CombinedStreamState.__init__).
            emg_live_counts = {name: 0 for name in EMERGENCY_CLASSES.values()}

            for result in results_e:
                boxes = result.boxes
                if boxes is None or boxes.id is None:
                    continue
                for box in boxes:
                    cls_id   = int(box.cls[0])
                    conf     = float(box.conf[0])
                    track_id = int(box.id[0])
                    raw_label = EMERGENCY_CLASSES.get(cls_id)
                    if raw_label is None:
                        continue
                    if conf < EMERGENCY_CONFIDENCE_THRESHOLDS.get(cls_id, EMERGENCY_MIN_CONFIDENCE):
                        continue

                    # Box coords are relative to emg_crop — shift back to full-frame
                    # coordinates before ROI-testing/drawing on `frame`.
                    cx1, cy1, cx2, cy2 = map(int, box.xyxy[0])
                    x1 = cx1 + state.crop_x0
                    y1 = cy1 + state.crop_y0
                    x2 = cx2 + state.crop_x0
                    y2 = cy2 + state.crop_y0
                    if not box_in_roi(state.roi_mask, x1, y1, x2, y2, EMERGENCY_ROI_MIN_OVERLAP):
                        continue

                    voted_label = state.emg_tracker.update(f"e{track_id}", raw_label)
                    state.emg_unique_total = state.emg_tracker.unique_total
                    voted_cls_id = next(k for k, v in EMERGENCY_CLASSES.items() if v == voted_label)
                    emg_live_counts[voted_label] += 1

                    color = EMERGENCY_CLASS_COLORS[voted_cls_id]
                    label_text = f"ID:{track_id} {voted_label} {conf:.2f}"
                    # `frame` (shared by both the Live Monitor page and the
                    # Helmet AI page) always gets every class combined:
                    # vehicles + Ambulance/Fire Engine + Helmet/NHelmet.
                    _draw_box(frame, x1, y1, x2, y2, color, label_text, font_scale, thickness)
                    drawn_boxes.append((x1, y1, x2, y2, color, label_text))

            state.emg_live_counts = emg_live_counts
            state.last_boxes = drawn_boxes

            cell = cv2.resize(frame, (CELL_W, CELL_H))
            with state.frame_lock:
                state.latest_frame = cell
                state.frame_ready = True
        except Exception:
            print(f"[ERROR] Camera {state.idx}: detection frame failed, retrying next frame:", file=sys.stderr)
            traceback.print_exc()
            time.sleep(0.1)
            continue


def run_combined_detection_multi(sources):
    """
    Run vehicle + emergency/helmet detection together on 2-4 video sources,
    displayed in a single 2x2 grid window.
    """
    n = len(sources)
    if n < 1 or n > 4:
        print(f"[ERROR] Expected 2-4 video paths, but received {n}: {sources}")
        print("        TIP: Wrap paths containing spaces in double-quotes.")
        sys.exit(1)

    padded = list(sources)
    while len(padded) < 4:
        padded.append(padded[-1])

    print(f"  Device: {'GPU (' + torch.cuda.get_device_name(0) + ')' if DEVICE == 0 else 'CPU'}")
    print(f"  {n} video(s) - 2x2 grid mode - combined vehicle + emergency/helmet")
    print()

    # -- Phase 1: Sequential fullscreen ROI selection --------------------------
    rois = []
    for idx in range(n):
        src = padded[idx]
        cap = cv2.VideoCapture(src)
        if not cap.isOpened():
            print(f"[ERROR] Cannot open: {src}")
            sys.exit(1)

        orig_w    = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH))
        orig_h    = int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT))
        display_h = int(orig_h * (DISPLAY_WIDTH / orig_w))

        ret, first_frame = cap.read()
        cap.release()
        if not ret:
            print(f"[ERROR] Cannot read first frame: {src}")
            sys.exit(1)

        print(f"[ROI] Camera {idx + 1} of {n}: {src}")
        print("      Left-click: add point | Right-click: undo | ENTER: confirm | ESC: skip")
        print()

        banner = first_frame.copy()
        cv2.putText(banner,
                    f"Camera {idx + 1} / {n}  -  ENTER to confirm  |  ESC to skip ROI",
                    (10, 36), cv2.FONT_HERSHEY_SIMPLEX, 0.9, (0, 220, 255), 2, cv2.LINE_AA)

        roi = select_roi(banner, DISPLAY_WIDTH, display_h)
        rois.append(roi)
        print(f"      Camera {idx + 1} ROI: {'set' if roi is not None else 'skipped (full frame)'}")
        print()

    while len(rois) < 4:
        rois.append(rois[-1])

    # -- Phase 2: Init states & launch threads (one per camera) ---------------
    states = [_CombinedStreamState(idx, padded[idx], rois[idx]) for idx in range(4)]

    stop_event = threading.Event()
    threads = [
        threading.Thread(target=_combined_stream_worker, args=(st, stop_event), daemon=True)
        for st in states
    ]
    for t in threads:
        t.start()

    # -- Phase 3: Main thread - grid display + signal table --------------------
    grid_title = "Urban Eye - Combined Live 2x2 Grid  (Q to quit)"
    cv2.namedWindow(grid_title, cv2.WINDOW_NORMAL)
    cv2.resizeWindow(grid_title, CELL_W * 2, CELL_H * 2)

    last_signal_print = time.time()
    summary_printed   = False

    try:
        while True:
            cv2.imshow(grid_title, _build_grid(states))

            now = time.time()
            if now - last_signal_print >= PRINT_INTERVAL:
                last_signal_print = now
                _print_signal_table_multi(states[:n])

            if cv2.waitKey(1) & 0xFF == ord("q"):
                break

            if all(states[i].done for i in range(n)):
                print("[INFO] All streams finished.")
                break

    finally:
        stop_event.set()
        for t in threads:
            t.join(timeout=5)
        for st in states:
            st.cap.release()
        cv2.destroyAllWindows()

        if not summary_printed:
            summary_printed = True
            _print_summary_multi(states[:n])
            _print_emergency_summary_multi(states[:n])


if __name__ == "__main__":
    if len(sys.argv) < 2:
        print("Usage: python combined_detection.py <video1> [video2 video3 video4]")
        sys.exit(1)
    srcs = sys.argv[1:]
    if len(srcs) == 1:
        run_combined_detection(srcs[0])
    else:
        run_combined_detection_multi(srcs)
