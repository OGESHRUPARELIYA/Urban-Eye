"""
ROI + label-voting helpers - Urban Eye

Two small utilities factored out so both the vehicle and emergency/helmet
pipelines can share the same, more accurate logic:

1. Area-overlap ROI test (build_roi_mask / box_in_roi)
   -------------------------------------------------
   The original is_inside_roi(cx, cy, roi_polygon) only checks whether a
   box's CENTER point falls inside the drawn ROI polygon. That silently
   drops perfectly valid detections whose center happens to land just
   outside the line the user drew - which happens a lot for helmets,
   since a rider's head is often near the top/edge of the ROI while the
   rest of the bike is inside (or vice versa). Building a boolean mask
   once per stream and checking what fraction of the BOX overlaps it is
   far more forgiving of an imperfect hand-drawn polygon while still
   fully respecting the ROI feature.

2. Sliding-window majority vote (VoteTracker)
   -------------------------------------------------
   The original majority vote counted labels for a track ID over its
   ENTIRE lifetime. That means one bad early frame (e.g. a helmet
   misread as NHelmet before the rider gets closer to the camera) can
   permanently "lock in" the wrong label for a track, even though every
   later frame is correct. Using a fixed-size recent window keeps the
   flicker-smoothing benefit (a single stray misclassification won't
   flip the label) while letting the displayed label recover quickly
   once the model consistently agrees on something else.
"""

from collections import deque

import numpy as np
import cv2


def build_roi_mask(roi_polygon, frame_shape):
    """Rasterize the ROI polygon (original-frame coordinates) into a
    boolean mask sized to the frame. Returns None if there's no ROI."""
    if roi_polygon is None:
        return None
    mask = np.zeros(frame_shape[:2], dtype=np.uint8)
    cv2.fillPoly(mask, [roi_polygon], 1)
    return mask.astype(bool)


def roi_bbox(roi_polygon, frame_shape, pad_frac=0.08):
    """Axis-aligned crop box (x0, y0, x1, y1) around the ROI polygon, with
    `pad_frac` extra margin on each side (clamped to the frame). Falls back
    to the full frame if there's no ROI.

    Cropping to this box before running inference does two things at once:
      - Speed: the model only has to process the region that matters
        (often a fraction of the full frame) instead of the whole scene.
      - Accuracy on small objects: after Ultralytics resizes the crop up
        to its inference size, a small object (like a helmet) occupies far
        more pixels than it would have in the un-cropped frame — the same
        effect as "zooming in" before detecting.
    """
    h, w = frame_shape[:2]
    if roi_polygon is None:
        return 0, 0, w, h

    x, y, bw, bh = cv2.boundingRect(roi_polygon)
    pad_x = int(bw * pad_frac)
    pad_y = int(bh * pad_frac)

    x0 = max(0, x - pad_x)
    y0 = max(0, y - pad_y)
    x1 = min(w, x + bw + pad_x)
    y1 = min(h, y + bh + pad_y)
    return x0, y0, x1, y1


def box_in_roi(mask, x1, y1, x2, y2, min_overlap=0.15):
    """True if the box overlaps the ROI mask by at least `min_overlap`
    (fraction of the box's own area). Always True if mask is None
    (i.e. ROI was skipped for this stream)."""
    if mask is None:
        return True

    h, w = mask.shape
    x1c, y1c = max(0, x1), max(0, y1)
    x2c, y2c = min(w, x2), min(h, y2)
    if x2c <= x1c or y2c <= y1c:
        return False

    region = mask[y1c:y2c, x1c:x2c]
    if region.size == 0:
        return False

    return region.mean() >= min_overlap


class VoteTracker:
    """Per-track-id majority vote over a recent sliding window, plus the
    running unique-object counts by (voted) label. Drop-in replacement
    for the old defaultdict(lambda: defaultdict(int)) + dict pattern
    used for track_class_history / track_majority.

    A track is only added to unique_counts/unique_total once it has been
    seen for at least its label's required confirmation-frame count (a
    single stray high-confidence detection - e.g. a red van momentarily
    read as 'Ambulance' - no longer counts on frame one). Once confirmed,
    the counted label can still be corrected later if the majority vote
    shifts (see update() below); only the initial COUNT is gated, not the
    ongoing label smoothing.

    `confirm_frames` can be either:
      - an int: the same requirement applies to every class, or
      - a dict {label: frames}: only the listed labels are gated: any
        label NOT in the dict defaults to 1 (counted immediately, i.e.
        effectively excluded from the confirmation gate).
    """

    def __init__(self, classes, window=15, confirm_frames=1):
        self.classes = classes
        self.window = window
        if isinstance(confirm_frames, dict):
            self._confirm_frames_map = confirm_frames
            self._default_confirm_frames = 1
        else:
            self._confirm_frames_map = {}
            self._default_confirm_frames = max(1, confirm_frames)
        self.history = {}          # track_id -> deque[label]
        self.majority = {}         # track_id -> current voted label (only set once confirmed)
        self.confirmed = set()     # track_ids that have cleared confirmation and been counted
        self.unique_counts = {name: 0 for name in classes.values()}
        self.unique_total = 0

    def _required_frames(self, label):
        """How many frames `label` needs before a track carrying it as its
        majority vote gets counted. Labels absent from a dict-style
        confirm_frames default to 1 (no gate - counted immediately)."""
        return max(1, self._confirm_frames_map.get(label, self._default_confirm_frames))

    def update(self, track_id, raw_label):
        hist = self.history.setdefault(track_id, deque(maxlen=self.window))
        hist.append(raw_label)

        counts = {}
        for lbl in hist:
            counts[lbl] = counts.get(lbl, 0) + 1
        voted_label = max(counts, key=counts.get)

        if track_id not in self.confirmed:
            required = self._required_frames(voted_label)
            if len(hist) >= required:
                # Enough frames have now been seen for this track (per its
                # own label's requirement) - confirm it and count it for
                # the first time, using the majority label over those
                # frames (not just the very first frame).
                self.confirmed.add(track_id)
                self.majority[track_id] = voted_label
                self.unique_counts[voted_label] += 1
                self.unique_total += 1
            # else: not yet confirmed - unique_counts/unique_total are left
            # untouched. voted_label is still returned below so the caller
            # can draw a live best-guess box while the track builds up its
            # confirmation frames.
        else:
            prev_label = self.majority[track_id]
            if prev_label != voted_label:
                self.unique_counts[prev_label] -= 1
                self.unique_counts[voted_label] += 1
                self.majority[track_id] = voted_label

        return voted_label
