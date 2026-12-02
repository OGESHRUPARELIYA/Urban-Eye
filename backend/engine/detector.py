"""
URBAN EYE — Detector Layer
engine/detector.py

THIS IS THE PLUG-IN SLOT for the teammate's completed work:
    1. vehicle detection + tracking
    2. vehicle type classification
    3. ROI (region of interest) per lane
    4. live count + total count

Two implementations of the same interface:

  * SimulatedDetector — runs TODAY with zero dependencies. Produces realistic
    counts so the whole stack (backend + frontend) works end-to-end now.

  * YoloDetector — skeleton with clearly marked TODOs. When the teammate's
    code arrives, his detection loop drops into `read_counts()` and NOTHING
    ELSE in the system changes.

Both return the same LaneSnapshot, so main.py / state.py never care which
one is active. Switch with the DETECTOR env var:  DETECTOR=yolo python main.py
"""

from __future__ import annotations
import random
import time
from dataclasses import dataclass, field

LANE_NAMES = ["North", "South", "East", "West"]


@dataclass
class LaneSnapshot:
    """One reading of the intersection, in the shape the frontend expects."""
    lane_counts: list[int]                      # live vehicles per lane [N,S,E,W]
    vehicle_types: dict[str, int]               # {"car": 12, "bike": 5, ...}
    total_live: int = 0                         # live vehicles in all ROIs now
    total_today: int = 0                        # cumulative count since start
    emergency_lane: int | None = None           # lane index if emergency detected
    emergency_type: str | None = None           # "Ambulance" / "Fire Truck" / "Police"
    timestamp: float = field(default_factory=time.time)


class BaseDetector:
    """Common counter bookkeeping shared by both implementations."""

    def __init__(self):
        self._total_today = 0

    def read_counts(self, active_lane: int | None = None) -> LaneSnapshot:  # pragma: no cover - interface
        raise NotImplementedError


# ─────────────────────────────────────────────────────────────────────────────
# 1) SIMULATION MODE — works right now, no camera, no YOLO
# ─────────────────────────────────────────────────────────────────────────────
class SimulatedDetector(BaseDetector):
    """
    Generates believable traffic. Mirrors the behaviour the frontend used to
    fake in useTrafficData.js, but now the BACKEND is the single source of
    truth (which is what a real deployment looks like).
    """

    def __init__(self):
        super().__init__()
        # each lane gets its own randomised ceiling (2-55) — not every lane
        # should realistically back up to the same maximum
        self._lane_caps = [random.randint(2, 55) for _ in range(4)]
        self._counts = [random.randint(2, cap) for cap in self._lane_caps]
        # emergency roughly every 3-6 minutes. This 15s window only affects
        # this detector's OWN bookkeeping (when it stops reporting the lane
        # and re-arms for the next random one) — it no longer drives when
        # TrafficState actually ends the override. That only happens via
        # TrafficState.clear_emergency_now(), called in real time the
        # moment the frontend's 3D view shows the vehicle actually crossing
        # the signal pole, however long that takes.
        self._next_emergency_at = time.time() + random.randint(180, 360)
        self._emergency_until = 0.0
        self._emergency_lane: int | None = None
        self._emergency_type: str | None = None

    @staticmethod
    def _queue_step(count: int, cap: int) -> int:
        """Random walk for a red lane's queue: irregular pause/burst
        arrivals while it's still below its own randomised cap, then a
        real pull-down once it reaches that cap — so the number keeps
        visibly bouncing near the ceiling instead of clipping flat and
        freezing there for dozens of ticks."""
        if count >= cap:
            return -random.randint(1, 3)
        return random.randint(2, 6) if random.random() < 0.65 else 0

    def read_counts(self, active_lane: int | None = None) -> LaneSnapshot:
        now = time.time()

        # The active (green) lane must drain steadily toward 0 — never tick
        # back up mid-green. Every other (red) lane climbs irregularly
        # toward — and keeps bouncing near — its own randomised ceiling
        # rather than clipping flat once it gets there.
        if active_lane is None:
            self._counts = [
                max(0, c + self._queue_step(c, self._lane_caps[i]))
                for i, c in enumerate(self._counts)
            ]
        else:
            new_counts = list(self._counts)
            for i, c in enumerate(self._counts):
                if i == active_lane:
                    drained = max(0, c - random.randint(2, 5))
                    if c > 0 and drained == 0:
                        # queue just cleared — roll a fresh randomised
                        # ceiling (2-55) for this lane's NEXT cycle, so it
                        # doesn't rebuild toward the exact same number
                        # every single time around
                        self._lane_caps[i] = random.randint(2, 55)
                    new_counts[i] = drained
                else:
                    new_counts[i] = max(0, c + self._queue_step(c, self._lane_caps[i]))
            self._counts = new_counts
        arrivals = random.randint(0, 4)
        self._total_today += arrivals

        # emergency lifecycle
        if self._emergency_lane is None and now >= self._next_emergency_at:
            self._emergency_lane = random.randint(0, 3)
            self._emergency_type = random.choice(["Ambulance", "Fire Truck", "Police"])
            self._emergency_until = now + 15
        elif self._emergency_lane is not None and now >= self._emergency_until:
            self._emergency_lane = None
            self._emergency_type = None
            self._next_emergency_at = now + random.randint(180, 360)

        total_live = sum(self._counts)
        # plausible type split (auto-rickshaw share folded into cars/bikes/buses/trucks)
        types = {
            "car":   round(total_live * 0.35),
            "bike":  round(total_live * 0.53),
            "bus":   round(total_live * 0.06),
            "truck": max(0, total_live
                         - round(total_live * 0.35) - round(total_live * 0.53)
                         - round(total_live * 0.06)),
        }

        return LaneSnapshot(
            lane_counts=list(self._counts),
            vehicle_types=types,
            total_live=total_live,
            total_today=self._total_today,
            emergency_lane=self._emergency_lane,
            emergency_type=self._emergency_type,
        )


# ─────────────────────────────────────────────────────────────────────────────
# 2) YOLO MODE — teammate's code plugs in here
# ─────────────────────────────────────────────────────────────────────────────
class YoloDetector(BaseDetector):
    """
    Wire the teammate's existing pipeline into this class.

    Expected mapping of his 5 completed items:
      item 1 (detect+track)  -> his model/tracker init goes in __init__
      item 2 (vehicle type)  -> map his class labels into car/bike/bus/truck keys
      item 3 (ROI)           -> his per-lane ROI polygons -> lane_counts index
      item 4 (live + total)  -> his two counters -> total_live / total_today
      item 5 (signal logic)  -> NOT here; engine/signal_logic.py handles it

    Nothing else in the backend needs to change when this is filled in.
    """

    def __init__(self, video_source: str | int = 0, model_path: str = "yolov8s.pt"):
        super().__init__()
        self.video_source = video_source
        self.model_path = model_path
        # TODO(teammate): initialise here, e.g.
        #   from ultralytics import YOLO
        #   import cv2
        #   self.model = YOLO(model_path)
        #   self.cap = cv2.VideoCapture(video_source)
        #   self.rois = load_roi_polygons(...)   # his item 3
        #   self.tracker = ...                   # his item 1
        raise NotImplementedError(
            "YoloDetector is the integration slot for the teammate's code. "
            "Run in simulation mode until it's wired: just `python main.py`."
        )

    def read_counts(self, active_lane: int | None = None) -> LaneSnapshot:
        # TODO(teammate): one frame of his pipeline:
        #   frame = read frame
        #   detections = self.model.track(frame)          # item 1
        #   per_lane = assign_to_roi(detections, self.rois)  # item 3
        #   types = classify(detections)                  # item 2
        #   live, today = his counters                    # item 4
        #   emergency = detect_emergency(detections)      # future custom model
        #   return LaneSnapshot(...)
        raise NotImplementedError


def make_detector(kind: str) -> BaseDetector:
    if kind.lower() == "yolo":
        return YoloDetector()
    return SimulatedDetector()
