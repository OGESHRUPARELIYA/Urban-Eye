"""
URBAN EYE — Emergency Fleet Manager
engine/fleet.py

Station inventory + dispatch lifecycle:

  READY ──dispatch──▶ ENROUTE ──ETA≤20s──▶ PREEMPTED (🛰 GPS opens corridor)
        ──ETA≤10s──▶ DETECTED (📹 camera confirms vehicle in lane)
        ──ETA≤0s───▶ PASSING ──▶ CLEARED ──▶ vehicle returns to READY pool

The two thresholds implement the requested behaviour:
  * 20 s before arrival  → lane opens automatically (GPS-based pre-emption)
  * 10 s before arrival  → detection in-lane confirms and locks the corridor

After the vehicle clears, the normal adaptive optimization resumes
automatically (corridor timer expires → TrafficState continues AI cycle).
"""

from __future__ import annotations
import itertools
import time

VEHICLE_META = {
    "ambulance": {"icon": "🚑", "label": "Ambulance",  "total": 3},
    "fire":      {"icon": "🚒", "label": "Fire Truck", "total": 2},
    "police":    {"icon": "🚓", "label": "Police",     "total": 2},
}

PREEMPT_AT = 20   # seconds before arrival: GPS opens the corridor
DETECT_AT  = 10   # seconds before arrival: camera confirms in-lane
PASS_HOLD  = 5    # corridor stays open this long after the vehicle passes
RETURN_AT  = -15  # vehicle back in READY pool 15 s after passing


class FleetManager:
    def __init__(self):
        self.available = {k: v["total"] for k, v in VEHICLE_META.items()}
        self.dispatches: list[dict] = []
        self._ids = itertools.count(1)

    # ── dispatch a unit (someone called) ─────────────────────────────────────
    def dispatch(self, vtype: str, hospital: str, lane: int, travel: int = 45):
        vtype = vtype.lower()
        if vtype not in VEHICLE_META:
            return {"error": f"unknown vehicle type '{vtype}'"}
        if self.available[vtype] <= 0:
            return {"error": f"no {VEHICLE_META[vtype]['label']} available"}

        self.available[vtype] -= 1
        d = {
            "id": next(self._ids),
            "vtype": vtype,
            "icon": VEHICLE_META[vtype]["icon"],
            "label": VEHICLE_META[vtype]["label"],
            "hospital": hospital,
            "lane": lane % 4,
            "totalEta": travel,
            "eta": travel,
            "phase": "enroute",
            "startedAt": time.time(),
        }
        self.dispatches.append(d)
        return d

    # ── advance all dispatches (called every backend tick) ───────────────────
    def tick(self, state):
        for d in self.dispatches:
            elapsed = time.time() - d["startedAt"]
            d["eta"] = round(d["totalEta"] - elapsed)
            eta = d["eta"]

            if d["phase"] == "enroute" and eta <= PREEMPT_AT:
                d["phase"] = "preempted"
                # open corridor long enough to cover arrival + pass-through
                state.request_corridor(d["hospital"], d["lane"],
                                       max(eta, 1) + PASS_HOLD)
                state._add_event(
                    f"🛰 GPS pre-emption — {d['icon']} {d['label']} "
                    f"ETA {eta}s, corridor opening", "emergency")

            elif d["phase"] == "preempted" and eta <= DETECT_AT:
                d["phase"] = "detected"
                state._add_event(
                    f"📹 Camera confirmed {d['icon']} {d['label']} in lane "
                    f"— corridor locked", "emergency")

            elif d["phase"] == "detected" and eta <= 0:
                d["phase"] = "passing"
                state._add_event(
                    f"{d['icon']} {d['label']} passing junction", "info")

            elif d["phase"] == "passing" and eta <= -PASS_HOLD:
                d["phase"] = "cleared"
                state._add_event(
                    f"✅ {d['icon']} {d['label']} cleared junction — "
                    f"adaptive optimization resumed", "success")

            elif d["phase"] == "cleared" and eta <= RETURN_AT:
                d["phase"] = "done"
                self.available[d["vtype"]] += 1
                state._add_event(
                    f"{d['icon']} {d['label']} unit back in service", "info")

        self.dispatches = [d for d in self.dispatches if d["phase"] != "done"]

    # ── payload for the frontend ──────────────────────────────────────────────
    def to_payload(self) -> dict:
        return {
            "fleet": {
                k: {
                    "ready": self.available[k],
                    "total": VEHICLE_META[k]["total"],
                    "icon": VEHICLE_META[k]["icon"],
                    "label": VEHICLE_META[k]["label"],
                }
                for k in VEHICLE_META
            },
            "dispatches": [
                {k: v for k, v in d.items() if k != "startedAt"}
                for d in self.dispatches
            ],
        }