"""
URBAN EYE — Traffic State Manager
engine/state.py

The backend's single source of truth. Every second it:
  1. reads a LaneSnapshot from the detector (simulated or YOLO),
  2. advances the signal phase using adaptive green times,
  3. handles emergency override (pause cycle -> hold corridor green until
     the vehicle actually clears the intersection -> resume),
  4. maintains event log + wait/fuel history,
  5. exposes to_payload() — the exact JSON the frontend consumes.
"""

from __future__ import annotations
import random
import time
from datetime import datetime

from .detector import BaseDetector, LaneSnapshot, LANE_NAMES
from .fleet import FleetManager
from .signal_logic import (
    compute_green_times, efficiency_score, estimate_avg_wait,
)

EMERGENCY_HOLD = 15         # seconds a corridor stays open
# Seconds of all-red pause after an emergency vehicle has cleared the
# intersection (either the fixed EMERGENCY_HOLD window elapsing, or the
# frontend reporting the vehicle crossed its pole via clear_emergency_now())
# before the next lane gets green. Gives the intersection a clear beat
# instead of snapping straight from the emergency lane to the next green.
# Kept in sync with POST_EMERGENCY_ALL_RED_MS in
# frontend/src/hooks/useTrafficData.js so the Signal Timing card and the
# 3D signal-pole lights (both driven by the same lane_states/phase_duration
# this produces) always agree.
POST_EMERGENCY_ALL_RED = 2
HISTORY_LEN = 10


class TrafficState:
    def __init__(self, detector: BaseDetector):
        self.detector = detector
        self.fleet = FleetManager()

        # signal machine
        self.phase = 0                      # active lane index 0-3
        self.lane_states = ["green", "red", "red", "red"]
        self.green_times = [30, 30, 30, 30]
        self.phase_started = time.time()
        # Real, frozen duration (seconds) for the CURRENT phase — snapshotted
        # the instant a lane goes green (or an override starts) from that
        # moment's live green_times. This is what to_payload()'s countdown
        # actually counts down from AND what _advance_signal_cycle actually
        # switches on, so the "Xs" shown to the user and the real switch are
        # always the same number — no more drifting apart.
        self.phase_duration = self.green_times[self.phase]
        self._lanes_completed_this_cycle = 0           # counts toward a full 4-lane cycle

        # metrics
        self.vehicle_counts = [0, 0, 0, 0]
        self.vehicle_types: dict[str, int] = {}
        self.total_live = 0
        self.total_today = 0
        self.efficiency = 90
        self.avg_wait = 12
        # Vehicle count the active lane started its green phase with — frozen
        # the instant a phase begins, so tick() can drive the live count down
        # as a proportion of time remaining, reaching exactly 0 at the exact
        # same instant phase_duration/phase_started says the countdown does.
        self._green_queue_start = self.vehicle_counts[self.phase]

        # emergency
        self.emergency: dict | None = None   # matches frontend shape
        self._resume_phase: int | None = None
        self._manual_hold_until = 0.0        # REST-triggered emergencies
        # Set to a lane index the instant the frontend reports that lane's
        # emergency vehicle has actually crossed its signal pole (real-time
        # clear — see clear_emergency_now()). The simulated detector keeps
        # reporting the SAME emergency_lane for the rest of its own random
        # window (it doesn't know the vehicle already passed), so without
        # this, tick() would just re-open the override on the very next
        # tick. It's reset the moment the detector itself moves on (reports
        # a different lane or None), so a genuinely new emergency in the
        # same lane isn't suppressed.
        self._suppressed_emergency_lane: int | None = None
        # True while the intersection is holding the 2s all-red buffer
        # between an emergency clearing and the next lane going green (see
        # _clear_emergency / _resume_from_all_red_pause). _pending_resume_phase
        # is the lane that pause is holding a spot open for.
        self._all_red_pause_active = False
        self._pending_resume_phase: int | None = None

        # control mode + ambulance corridor
        self.mode = "ai"                     # "ai" | "manual"
        self.corridor: dict | None = None    # active green-corridor request
        self._corridor_until = 0.0

        # sustainability accumulators (CO2 / SDG dashboard)
        # baselines: fixed-timer intersection ≈ 55 s avg wait
        self.sustain = {
            "fuelSavedL": 0.0,     # litres of petrol not burned idling
            "co2SavedKg": 0.0,     # 1 L petrol ≈ 2.31 kg CO2
            "timeSavedH": 0.0,     # commuter hours saved
            "sinceTs": time.time(),
        }

        # incident history for analytics
        self.incidents: list[dict] = []

        # logs & history
        self.event_log: list[dict] = []
        self.waiting_history: list[dict] = [
            self._history_entry(i) for i in range(HISTORY_LEN)
        ]
        self._add_event("System initialised", "info")

    # ── helpers ──────────────────────────────────────────────────────────────
    @staticmethod
    def _now_hm() -> str:
        return datetime.now().strftime("%I:%M %p")

    @staticmethod
    def _now_hms() -> str:
        return datetime.now().strftime("%I:%M:%S %p")

    def _add_event(self, msg: str, kind: str = "info"):
        self.event_log.insert(0, {
            "id": int(time.time() * 1000) + random.randint(0, 999),
            "time": self._now_hm(),
            "msg": msg,
            "type": kind,
        })
        self.event_log = self.event_log[:20]

    def _history_entry(self, age: int = 0) -> dict:
        reduction = random.randint(15, 65)
        return {
            "time": f"T-{age}",
            "reduction": reduction,
            "baseline": random.randint(40, 80),
            # ~0.5 ml/sec idling per vehicle -> litres
            "fuelSaved": round(random.randint(8, 35) * 0.001, 3),
        }

    def _push_history(self):
        entry = self._history_entry(0)
        hist = self.waiting_history[1:]
        for i, e in enumerate(hist):
            e["time"] = f"T-{len(hist) - i}"
        hist.append(entry)
        self.waiting_history = hist

    # ── main tick, called once per second ────────────────────────────────────
    def tick(self):
        snap: LaneSnapshot = self.detector.read_counts(self.phase)
        self.vehicle_counts = snap.lane_counts
        self.vehicle_types = snap.vehicle_types
        self.total_live = snap.total_live
        self.total_today = snap.total_today

        # The active lane's count must hit exactly 0 at the exact same
        # instant its green countdown hits 0s — not drain at whatever rate
        # the detector's own simulation happens to produce. Override it here
        # as a straight proportion of time remaining in this phase, using
        # the queue size frozen at the moment the phase began.
        elapsed = time.time() - self.phase_started
        frac_remaining = max(0.0, min(1.0, (self.phase_duration - elapsed) / self.phase_duration)) \
            if self.phase_duration > 0 else 0.0
        self.vehicle_counts[self.phase] = round(self._green_queue_start * frac_remaining)
        self.total_live = sum(self.vehicle_counts)

        # accumulate sustainability savings vs a fixed-timer baseline (55 s)
        saved_sec = max(0, 55 - self.avg_wait)
        idle_ml = self.total_live * saved_sec * 0.5 / 60      # 0.5 ml/s idle burn, per tick share
        self.sustain["fuelSavedL"] += idle_ml / 1000
        self.sustain["co2SavedKg"] += (idle_ml / 1000) * 2.31
        self.sustain["timeSavedH"] += (self.total_live * saved_sec) / 3600 / 60

        # recompute adaptive plan from live demand (teammate's item 5, done)
        self.green_times = compute_green_times(self.vehicle_counts, self.vehicle_types)
        self.efficiency = efficiency_score(self.vehicle_counts, self.green_times)
        # NOTE: avg_wait is intentionally NOT recomputed here — it only
        # updates once a full 4-lane cycle completes (see
        # _advance_signal_cycle), instead of jittering every tick.

        # advance emergency fleet dispatches (may open a corridor below)
        self.fleet.tick(self)

        # active ambulance corridor keeps its lane green until ETA passes
        if self.corridor and self.corridor.get("active"):
            if time.time() >= self._corridor_until:
                self._clear_corridor()
            else:
                lane = self.corridor["lane"]
                self.phase = lane
                self.lane_states = ["green" if i == lane else "red" for i in range(4)]
                return

        # emergency has absolute priority — unless the frontend already
        # reported this exact lane's vehicle crossed its pole (see
        # clear_emergency_now()), in which case ignore the detector's
        # still-ongoing report for it and fall through (past the active-
        # emergency check below) to resume normal cycling.
        if snap.emergency_lane is not None and snap.emergency_lane != self._suppressed_emergency_lane:
            self._suppressed_emergency_lane = None
            self._handle_emergency(snap.emergency_lane, snap.emergency_type)
            return
        if snap.emergency_lane is None:
            self._suppressed_emergency_lane = None
        if time.time() < self._manual_hold_until:
            return  # manually triggered corridor still open

        # An open emergency override now holds indefinitely — nothing here
        # ends it on a fixed schedule. The ONLY thing that clears it is
        # clear_emergency_now(), called the instant the frontend's 3D view
        # reports the emergency vehicle has actually crossed its signal
        # pole. This used to also auto-clear the moment the (simulated)
        # detector's own internal ~15s window ran out, which could switch
        # the lane away while a real vehicle — slowed by heavy traffic
        # ahead of it — was still mid-crossing. Holding here instead means
        # the green never leaves this lane before the vehicle genuinely
        # clears the intersection.
        if self.emergency and self.emergency["active"]:
            return

        # Holding the 2s all-red buffer after an emergency just cleared —
        # let it run out before resuming the normal cycle (checked ahead of
        # the manual-mode gate below, since this pause should complete
        # regardless of mode; a fresh emergency arriving during it is still
        # handled above with absolute priority).
        if self._all_red_pause_active:
            if time.time() - self.phase_started >= self.phase_duration:
                self._resume_from_all_red_pause()
            return

        # manual mode: operator controls signals, no auto-advance
        if self.mode == "manual":
            return

        self._advance_signal_cycle()

    # ── operator controls ─────────────────────────────────────────────────────
    def set_mode(self, mode: str):
        self.mode = "manual" if mode == "manual" else "ai"
        self._add_event(
            f"Control mode → {'MANUAL (operator)' if self.mode == 'manual' else 'AI (adaptive)'}",
            "info",
        )
        if self.mode == "ai":
            self.phase_started = time.time()
            self.phase_duration = self.green_times[self.phase]
            self._green_queue_start = self.vehicle_counts[self.phase]

    def force_lane(self, lane: int):
        """Operator forces a lane green (only meaningful in manual mode)."""
        lane %= 4
        self.phase = lane
        self.lane_states = ["green" if i == lane else "red" for i in range(4)]
        self.phase_started = time.time()
        self.phase_duration = self.green_times[lane]
        self._green_queue_start = self.vehicle_counts[lane]
        self._add_event(f"Operator forced {LANE_NAMES[lane]} lane GREEN", "info")

    # ── ambulance green corridor ──────────────────────────────────────────────
    def request_corridor(self, hospital: str, lane: int, eta_seconds: int = 20):
        lane %= 4
        self.corridor = {
            "active": True,
            "hospital": hospital,
            "lane": lane,
            "laneDir": LANE_NAMES[lane],
            "etaSeconds": eta_seconds,
            "requestedAt": self._now_hms(),
        }
        self._corridor_until = time.time() + eta_seconds
        self.phase = lane
        self.lane_states = ["green" if i == lane else "red" for i in range(4)]
        self.phase_started = time.time()
        self.phase_duration = eta_seconds
        self._green_queue_start = self.vehicle_counts[lane]
        self._add_event(
            f"🚑 Green corridor OPEN — {hospital} via {LANE_NAMES[lane]} lane ({eta_seconds}s)",
            "emergency",
        )

    def _clear_corridor(self):
        hospital = self.corridor.get("hospital", "") if self.corridor else ""
        self.corridor = None
        self._add_event(f"Green corridor closed — {hospital} route cleared", "success")
        self.phase_started = time.time()
        self.phase_duration = self.green_times[self.phase]
        self._green_queue_start = self.vehicle_counts[self.phase]

    # ── emergency override ────────────────────────────────────────────────────
    def _handle_emergency(self, lane: int, etype: str | None):
        if self.emergency and self.emergency["active"] and self.emergency["lane"] == lane:
            return  # already open
        if self._resume_phase is None:
            self._resume_phase = self.phase
        icon = {"Ambulance": "🚑", "Fire Truck": "🚒", "Police": "🚓"}.get(etype or "", "🚨")
        self.emergency = {
            "active": True,
            "lane": lane,
            "laneDir": LANE_NAMES[lane],
            "type": f"{icon} {etype}",
            "detectedAt": self._now_hms(),
            "clearedAt": None,
        }
        self.phase = lane
        self.lane_states = ["green" if i == lane else "red" for i in range(4)]
        self.phase_started = time.time()
        self.phase_duration = EMERGENCY_HOLD
        self._green_queue_start = self.vehicle_counts[lane]
        self._add_event(
            f"{icon} {etype} detected on {LANE_NAMES[lane]} lane — override active",
            "emergency",
        )
        self.incidents.insert(0, {
            "time": datetime.now().strftime("%H:%M"),
            "date": datetime.now().strftime("%d %b"),
            "type": f"{icon} {etype}",
            "lane": LANE_NAMES[lane],
            "duration": f"{random.randint(10, 25)}s",
            "status": "Cleared",
        })
        self.incidents = self.incidents[:30]

    def _clear_emergency(self):
        etype = self.emergency["type"] if self.emergency else "Emergency"
        self.emergency = {**self.emergency, "active": False,
                          "clearedAt": self._now_hms()} if self.emergency else None
        self._add_event(f"{etype} cleared — resuming normal cycle", "success")
        # Don't jump straight back to green — hold every lane red for
        # POST_EMERGENCY_ALL_RED seconds first (see _resume_from_all_red_pause,
        # which actually flips the pending lane to green once this elapses).
        self._pending_resume_phase = self._resume_phase if self._resume_phase is not None else self.phase
        self._resume_phase = None
        self._all_red_pause_active = True
        self.lane_states = ["red", "red", "red", "red"]
        self.phase_started = time.time()
        self.phase_duration = POST_EMERGENCY_ALL_RED
        self._green_queue_start = 0

    def _resume_from_all_red_pause(self):
        """Ends the 2s all-red buffer opened by _clear_emergency() and puts
        the pre-empted lane's green back on, with a fresh real duration."""
        self._all_red_pause_active = False
        self.phase = self._pending_resume_phase if self._pending_resume_phase is not None else self.phase
        self._pending_resume_phase = None
        self.lane_states = ["green" if i == self.phase else "red" for i in range(4)]
        self.phase_started = time.time()
        self.phase_duration = self.green_times[self.phase]
        self._green_queue_start = self.vehicle_counts[self.phase]
        self._add_event(
            f"Phase {self.phase + 1} activated — "
            f"{LANE_NAMES[self.phase]} green for {self.green_times[self.phase]}s",
            "info",
        )

    def clear_emergency_now(self):
        """Real-time clear: called (via /api/emergency/clear) the instant
        the frontend's 3D view reports the emergency vehicle has actually
        crossed its signal pole — instead of always waiting out the fixed
        EMERGENCY_HOLD window. Also suppresses the simulated detector's
        still-ongoing report of the same lane so it doesn't immediately
        reopen the override it was just told is done (see
        _suppressed_emergency_lane / tick()). A no-op if there's no active
        emergency to clear.
        """
        if not (self.emergency and self.emergency["active"]):
            return
        self._suppressed_emergency_lane = self.emergency["lane"]
        self._manual_hold_until = 0.0
        self._clear_emergency()

    # ── normal adaptive cycle ─────────────────────────────────────────────────
    def _advance_signal_cycle(self):
        elapsed = time.time() - self.phase_started

        if elapsed >= self.phase_duration:
            # This lane's allotted green time — the exact duration shown as
            # the countdown — has fully elapsed. Advance straight to the
            # next lane's green; the on-screen yellow/red warning during
            # the last 5s of green (handled by the frontend) already covers
            # the transition, so there's no separate real-time yellow pause
            # here anymore.
            self.phase = (self.phase + 1) % 4
            self.lane_states = ["green" if i == self.phase else "red" for i in range(4)]
            self.phase_started = time.time()
            # Freeze this lane's real green duration for the phase that's
            # just starting, from the current adaptive plan — this is the
            # value both the countdown and the next switch will honor.
            self.phase_duration = self.green_times[self.phase]
            self._green_queue_start = self.vehicle_counts[self.phase]
            self._push_history()

            # a "cycle" = every lane has had its green once. Only then do
            # we refresh the average-wait estimate, so it doesn't jitter
            # tick-to-tick with the live, constantly-fluctuating counts.
            self._lanes_completed_this_cycle += 1
            if self._lanes_completed_this_cycle >= 4:
                self._lanes_completed_this_cycle = 0
                self.avg_wait = estimate_avg_wait(self.vehicle_counts, self.green_times)

            self._add_event(
                f"Phase {self.phase + 1} activated — "
                f"{LANE_NAMES[self.phase]} green for {self.green_times[self.phase]}s",
                "info",
            )

    # ── payload for the frontend (exact shape useTrafficData returns) ─────────
    def to_payload(self) -> dict:
        signals = []
        for i, name in enumerate(["Lane 1", "Lane 2", "Lane 3", "Lane 4"]):
            signals.append({
                "id": i,
                "name": name,
                "state": self.lane_states[i],
                "isActive": self.lane_states[i] == "green",
                "vehicleCount": self.vehicle_counts[i],
                "isEmergency": bool(self.emergency and self.emergency["active"]
                                    and self.emergency["lane"] == i),
            })
        # While an emergency override is holding a lane, there's no fixed
        # countdown driving it anymore (see tick()) — it just holds until
        # the vehicle actually clears. Freeze the displayed remaining time
        # instead of counting it down, so the Signal Timing card and the
        # 3D pole lights show the hold as genuinely paused, not ticking
        # toward some deadline that doesn't actually end it.
        if self.emergency and self.emergency["active"]:
            remaining = self.phase_duration
        else:
            remaining = max(0, round(self.phase_duration - (time.time() - self.phase_started)))
        return {
            "type": "traffic_update",
            "signals": signals,
            "vehicleCounts": self.vehicle_counts,
            "vehicleTypes": self.vehicle_types,          # NEW (teammate item 2)
            "totalVehicles": self.total_live,
            "totalCountToday": self.total_today,         # NEW (teammate item 4)
            "efficiency": self.efficiency,
            "avgWaitTime": self.avg_wait,
            "signalPhaseIndex": self.phase,
            "greenTimes": self.green_times,              # NEW (adaptive plan)
            "phaseRemaining": remaining,                 # NEW (countdown)
            "emergency": self.emergency,
            "mode": self.mode,                           # NEW: "ai" | "manual"
            "sustain": {k: round(v, 3) for k, v in self.sustain.items()},
            "corridor": self.corridor,                   # NEW: ambulance corridor
            "eventLog": self.event_log,
            "waitingHistory": self.waiting_history,
            "timestamp": time.time(),
            **self.fleet.to_payload(),
        }