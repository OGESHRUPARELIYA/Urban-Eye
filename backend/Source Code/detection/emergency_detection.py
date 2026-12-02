"""
Emergency & Helmet Detection Module - Urban Eye
Detects Ambulance, Fire Engine, Helmet, NHelmet using a separate model (best.pt).
'Motorbike' and 'PNumber' classes from the model are intentionally not shown.
"""

import os
os.environ["KMP_DUPLICATE_LIB_OK"] = "TRUE"

import sys
import time
import cv2
import torch
from ultralytics import YOLO

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from config import (
    DEVICE, HALF, EMERGENCY_MODEL_PATH, DISPLAY_WIDTH,
    EMERGENCY_CLASSES, EMERGENCY_CLASS_COLORS,
    EMERGENCY_CONFIDENCE_THRESHOLDS, EMERGENCY_MIN_CONFIDENCE,
    EMERGENCY_TRACKER_CONFIG, EMERGENCY_IMG_SIZE, EMERGENCY_VOTE_WINDOW,
    EMERGENCY_COUNT_CONFIRM_FRAMES,
    EMERGENCY_ROI_MIN_OVERLAP, EMERGENCY_CROP_TO_ROI, EMERGENCY_ROI_PAD_FRAC,
    PRINT_INTERVAL,
)

# Reuse ROI selection + ASCII summary-table helpers already defined for the
# vehicle model instead of duplicating them here.
from detection.vehicle_detection import (
    select_roi,
    _mid, _title_row, _plain_row, _data_row, _trunc, INNER, _LABEL_W,
)
from detection.roi_utils import build_roi_mask, box_in_roi, roi_bbox, VoteTracker

WINDOW_TITLE = "Urban Eye - Emergency & Helmet Detection"


def _print_summary(source, unique_counts, unique_total):
    name = _trunc(os.path.basename(source), INNER - 12)
    print()
    print(_mid(double=True))
    print(_title_row("  EMERGENCY/HELMET DETECTION SUMMARY"))
    print(_mid(double=True))
    print(_plain_row(f"Source : {name}"))
    print(_mid())
    print("|  " + "Class".ljust(_LABEL_W) + "Count".rjust(8)
          + "  " + "".ljust(INNER - 2 - _LABEL_W - 8 - 2) + "|")
    print(_mid())
    for cname, count in unique_counts.items():
        print(_data_row(cname, count))
    print(_mid())
    print(_data_row("TOTAL", unique_total, show_bar=False))
    print(_mid(double=True))
    print()


def run_emergency_detection(source):
    """Run emergency-vehicle/helmet detection and tracking on a single video source."""
    print(f"  Device: {'GPU (' + torch.cuda.get_device_name(0) + ')' if DEVICE == 0 else 'CPU'}")
    model = YOLO(EMERGENCY_MODEL_PATH)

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

    # Crop to a padded box around the ROI before running the model, instead
    # of the whole frame — cheaper per-inference AND effectively upscales
    # small objects (helmets) inside the ROI once Ultralytics resizes the
    # crop to EMERGENCY_IMG_SIZE. Falls back to the full frame if no ROI
    # was drawn (crop_x0=0, crop_y0=0, crop_x1=orig_w, crop_y1=orig_h).
    if EMERGENCY_CROP_TO_ROI:
        crop_x0, crop_y0, crop_x1, crop_y1 = roi_bbox(
            roi_polygon, (orig_h, orig_w), EMERGENCY_ROI_PAD_FRAC)
    else:
        crop_x0, crop_y0, crop_x1, crop_y1 = 0, 0, orig_w, orig_h

    cv2.namedWindow(WINDOW_TITLE, cv2.WINDOW_NORMAL)
    cv2.resizeWindow(WINDOW_TITLE, DISPLAY_WIDTH, display_h)

    vote_tracker    = VoteTracker(EMERGENCY_CLASSES, window=EMERGENCY_VOTE_WINDOW,
                                   confirm_frames=EMERGENCY_COUNT_CONFIRM_FRAMES)
    font_scale      = min(0.8, max(0.35, (orig_w / 1280) * 0.4))
    thickness       = max(1, int(round(font_scale * 2)))

    last_print = time.time()

    while True:
        ret, frame = cap.read()
        if not ret:
            print("[INFO] End of video stream.")
            break

        crop = frame[crop_y0:crop_y1, crop_x0:crop_x1]

        results = model.track(
            crop,
            classes=list(EMERGENCY_CLASSES.keys()),   # only Ambulance/Fire Engine/Helmet/NHelmet
            conf=EMERGENCY_MIN_CONFIDENCE,
            imgsz=EMERGENCY_IMG_SIZE,
            tracker=EMERGENCY_TRACKER_CONFIG,
            persist=True,
            verbose=False,
            device=DEVICE,
            half=HALF,
        )

        for result in results:
            boxes = result.boxes
            if boxes is None or boxes.id is None:
                continue
            for box in boxes:
                cls_id    = int(box.cls[0])
                conf      = float(box.conf[0])
                track_id  = int(box.id[0])
                raw_label = EMERGENCY_CLASSES.get(cls_id)
                if raw_label is None:
                    continue
                # each class uses its own confidence threshold
                if conf < EMERGENCY_CONFIDENCE_THRESHOLDS.get(cls_id, EMERGENCY_MIN_CONFIDENCE):
                    continue

                # Box coords are relative to the crop — shift back to full-frame
                # coordinates before ROI-testing/drawing on `frame`.
                cx1, cy1, cx2, cy2 = map(int, box.xyxy[0])
                x1, y1, x2, y2 = cx1 + crop_x0, cy1 + crop_y0, cx2 + crop_x0, cy2 + crop_y0
                if not box_in_roi(roi_mask, x1, y1, x2, y2, EMERGENCY_ROI_MIN_OVERLAP):
                    continue

                voted_label  = vote_tracker.update(track_id, raw_label)
                voted_cls_id = next(k for k, v in EMERGENCY_CLASSES.items() if v == voted_label)

                color = EMERGENCY_CLASS_COLORS[voted_cls_id]
                cv2.rectangle(frame, (x1, y1), (x2, y2), color, 2)
                text = f"ID:{track_id} {voted_label} {conf:.2f}"
                (tw, th), _ = cv2.getTextSize(text, cv2.FONT_HERSHEY_SIMPLEX, font_scale, thickness)
                cv2.rectangle(frame, (x1, y1 - th - 10), (x1 + tw, y1), color, -1)
                cv2.putText(frame, text, (x1, y1 - 5),
                            cv2.FONT_HERSHEY_SIMPLEX, font_scale, (0, 0, 0), thickness, cv2.LINE_AA)

        display_frame = cv2.resize(frame, (DISPLAY_WIDTH, display_h))
        cv2.imshow(WINDOW_TITLE, display_frame)

        if time.time() - last_print >= PRINT_INTERVAL:
            last_print = time.time()
            bd = " ".join(f"{k}:{v}" for k, v in vote_tracker.unique_counts.items() if v > 0) or "-"
            print(f"[LIVE] {bd}")

        if cv2.waitKey(1) & 0xFF == ord("q"):
            break

    print()
    cap.release()
    cv2.destroyAllWindows()
    _print_summary(source, vote_tracker.unique_counts, vote_tracker.unique_total)


if __name__ == "__main__":
    if len(sys.argv) < 2:
        print("Usage: python emergency_detection.py <video>")
        sys.exit(1)
    run_emergency_detection(sys.argv[1])
