"""
Urban Eye - Configuration
All project-wide settings and constants.
"""

import os
import torch

# --- Device -------------------------------------------------------------------
DEVICE = 0 if torch.cuda.is_available() else "cpu"

# Use FP16 inference on GPU (no-op / ignored on CPU). Standard speed win for
# YOLO on CUDA with negligible accuracy impact. Resolved once here so call
# sites just pass half=HALF instead of each re-checking cuda availability.
USE_HALF_PRECISION = True
HALF = USE_HALF_PRECISION and torch.cuda.is_available()

# --- Model --------------------------------------------------------------------
PROJECT_ROOT = os.path.dirname(os.path.abspath(__file__))
MODEL_PATH           = os.path.join(PROJECT_ROOT, "models", "yolov8s.pt")

# --- Display ------------------------------------------------------------------
DISPLAY_WIDTH = 1280
WINDOW_TITLE  = "Urban Eye - Vehicle Detection"

# --- Vehicle Classes (COCO IDs -> Display Labels) ----------------------------
TARGET_CLASSES = {
    1: "Bicycle",
    2: "Car",
    3: "Bike",
    5: "Bus",
    7: "Truck",
}

# --- Class Colors (BGR) -------------------------------------------------------
CLASS_COLORS = {
    1: (0, 255, 255),   # Bicycle  - Yellow
    2: (0, 255, 0),     # Car      - Green
    3: (255, 0, 255),   # Bike     - Magenta
    5: (0, 165, 255),   # Bus      - Orange
    7: (255, 0, 0),     # Truck    - Blue
}

# --- Adaptive Confidence Thresholds ------------------------------------------
CONFIDENCE_THRESHOLDS = {
    1: 0.25,   # Bicycle
    2: 0.40,   # Car
    3: 0.25,   # Bike
    5: 0.35,   # Bus
    7: 0.35,   # Truck
}
MIN_CONFIDENCE = min(CONFIDENCE_THRESHOLDS.values())

# --- Tracker ------------------------------------------------------------------
# Dedicated ByteTrack config for the vehicle model (see
# trackers/bytetrack_vehicle.yaml) - same as the stock bytetrack.yaml except
# for a longer track_buffer, so vehicles briefly occluded by other traffic
# keep their ID/vote-history instead of being re-counted as new.
TRACKER_CONFIG = os.path.join(PROJECT_ROOT, "trackers", "bytetrack_vehicle.yaml")

# --- Vehicle ROI Crop -----------------------------------------------------------
# Crop each frame down to a padded box around the drawn ROI before running
# the vehicle model, instead of running it over the whole frame - the same
# speed/small-object technique already used for the emergency model (see
# EMERGENCY_CROP_TO_ROI below). The ROI membership test itself is unchanged
# (is_inside_roi still checks the full, un-cropped polygon once box
# coordinates are translated back to full-frame space), so this only
# reduces how many pixels the model has to process per frame. Falls back
# to the full frame automatically if ROI was skipped (ESC) for a stream.
VEHICLE_CROP_TO_ROI = True

# Larger than EMERGENCY_ROI_PAD_FRAC (0.08) on purpose: vehicles are much
# bigger than helmets, so a tight crop risks clipping a car/truck that's
# mostly inside the ROI but extends past its edge, which would weaken
# detection confidence right at the boundary. The extra margin gives up a
# little of the speed win in exchange for keeping boundary detections
# exactly as reliable as before.
VEHICLE_ROI_PAD_FRAC = 0.20

# --- Live Detection Frame Skipping --------------------------------------------
# Run both models on every Nth decoded frame instead of every frame; the
# frames in between are still streamed, with the most recent boxes redrawn
# on them, so the video stays smooth while model work drops by ~50% at N=2.
#
# Only applied when the source video is at least DETECT_SKIP_MIN_SOURCE_FPS
# (e.g. 30 fps -> models run at 15 fps, which ByteTrack handles cleanly).
# Lower-fps sources are processed on every frame as before, since skipping
# there would leave too few detections per second for stable track IDs.
#
# Frame-count based settings are scaled by N automatically so their
# real-time meaning doesn't change: each tracker's `track_buffer`, the
# emergency VoteTracker window, and EMERGENCY_COUNT_CONFIRM_FRAMES.
# Set to 1 to disable.
DETECT_EVERY_N_FRAMES = 2
DETECT_SKIP_MIN_SOURCE_FPS = 24

# --- PCU Weights (Passenger Car Unit) ----------------------------------------
PCU_WEIGHTS = {
    "Bike":    0.75,
    "Bicycle": 0.75,
    "Car":     2,
    "Bus":     4,
    "Truck":   4,
}

# --- Signal Timing Parameters -------------------------------------------------
# GreenTime = T_BASE + (K x Density)
T_BASE         = 2     # Base green time (seconds)
K              = 1.5   # Extra seconds per PCU density unit
MIN_GREEN_TIME = 0     # seconds
MAX_GREEN_TIME = 90    # seconds
PRINT_INTERVAL = 3     # Signal output interval (seconds)

# --- Emergency / Helmet Model (best.pt) ---------------------------------------
# Raw model classes: {0: 'Ambulance', 1: 'Fire Engine', 2: 'Helmet',
#                      3: 'Motorbike', 4: 'NHelmet', 5: 'PNumber'}
# 'Motorbike' and 'PNumber' are intentionally excluded — not shown/used.
EMERGENCY_MODEL_PATH = os.path.join(PROJECT_ROOT, "models", "best.pt")

# Dedicated ByteTrack config for this model (see trackers/bytetrack_emergency.yaml).
# Kept separate from the vehicle model's TRACKER_CONFIG so tuning one never
# affects the other, even though each already gets its own tracker STATE
# (separate YOLO() instances).
EMERGENCY_TRACKER_CONFIG = os.path.join(PROJECT_ROOT, "trackers", "bytetrack_emergency.yaml")

# Kept at the stock 640 — combined with EMERGENCY_CROP_TO_ROI below, the
# model effectively "zooms in" on the ROI before this resize happens, so
# small/far-away helmets end up with MORE pixels than a naive 960px pass
# over the full, un-cropped frame would give them - for less compute, not
# more. Only raise this if you still need extra reach after cropping.
EMERGENCY_IMG_SIZE = 640

# Crop each frame down to (a padded box around) the drawn ROI before
# running the emergency model, instead of running it over the whole
# frame. See detection.roi_utils.roi_bbox for why this helps both speed
# and small-object accuracy at once. Falls back to the full frame
# automatically if ROI was skipped (ESC) for a stream.
EMERGENCY_CROP_TO_ROI = True
EMERGENCY_ROI_PAD_FRAC = 0.08   # extra margin around the ROI's bounding box

# How many recent frames of a track's history to use for the majority-vote
# label (see detection/roi_utils.VoteTracker). Smooths single-frame flicker
# without letting one early bad frame permanently mislabel a track.
EMERGENCY_VOTE_WINDOW = 15

# A track is only added to the running counts once it has been detected for
# at least this many frames (using the majority label over those frames -
# see VoteTracker.update). Prevents a single stray high-confidence frame
# (e.g. a red delivery van briefly misread as 'Ambulance') from counting
# immediately; the track must persist and keep agreeing with itself first.
#
# Only listed here for Ambulance / Fire Engine - Helmet and NHelmet are
# intentionally left OUT of this dict, so they fall back to VoteTracker's
# default of 1 frame and keep counting immediately, exactly as before this
# feature was added. Set a class's value to 1 (or remove it) to get that
# same "count on first detection" behavior for it too.
EMERGENCY_COUNT_CONFIRM_FRAMES = {
    "Ambulance":    30,
    "Fire Engine":  30,
}

# Minimum fraction of a detection's own box area that must fall inside the
# hand-drawn ROI polygon to count it (see detection/roi_utils.box_in_roi).
# Replaces the old "is the box's center point inside the ROI" test, which
# was too strict for boxes that straddle the ROI boundary.
EMERGENCY_ROI_MIN_OVERLAP = 0.15

EMERGENCY_CLASSES = {
    0: "Ambulance",
    1: "Fire Engine",
    2: "Helmet",
    4: "NHelmet",
}

# --- Class Colors (BGR) -------------------------------------------------------
EMERGENCY_CLASS_COLORS = {
    0: (0, 0, 255),      # Ambulance  - Red
    1: (0, 100, 255),    # Fire Engine- Orange-Red
    2: (0, 255, 0),      # Helmet     - Green
    4: (0, 0, 128),      # NHelmet    - Dark Red
}

# --- Per-class Confidence Thresholds ------------------------------------------
EMERGENCY_CONFIDENCE_THRESHOLDS = {
    0: 0.60,   # Ambulance
    1: 0.60,   # Fire Engine
    2: 0.20,   # Helmet
    4: 0.20,   # NHelmet
}
EMERGENCY_MIN_CONFIDENCE = min(EMERGENCY_CONFIDENCE_THRESHOLDS.values())
