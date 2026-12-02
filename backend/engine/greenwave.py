"""
URBAN EYE — Green Wave
engine/greenwave.py

City-level sequential corridor: an emergency vehicle travels through SEVERAL
junctions; each junction's corridor opens automatically ~20 s before the
vehicle arrives there and closes after it passes, one after another —
a rolling "green wave" across the city.

Lifecycle per junction (hop):
    PENDING → (eta ≤ 20s) OPENING 🛰 → (eta ≤ 0) PASSING → CLEARED ✅
"""

from __future__ import annotations
import itertools
import time

PREEMPT_AT = 20     # open each junction 20 s before arrival
PASS_HOLD = 6       # corridor stays open this long after passing
CLEANUP_AT = -12    # wave removed this many secs after last junction

VEHICLE_ICONS = {"ambulance": "🚑", "fire": "🚒", "police": "🚓"}


class GreenWaveManager:
    def __init__(self, states: dict):
        self.states = states          # {center_id: TrafficState}
        self.waves: list[dict] = []
        self._ids = itertools.count(1)

    def start(self, vehicle: str, route: list[str], lanes: list[int],
              segment: int = 25) -> dict:
        """route: ordered center ids; lanes: approach lane per junction."""
        route = [c for c in route if c in self.states]
        if len(route) < 2:
            return {"error": "green wave needs at least 2 junctions"}
        icon = VEHICLE_ICONS.get(vehicle, "🚑")
        wave = {
            "id": next(self._ids),
            "vehicle": vehicle,
            "icon": icon,
            "segment": segment,
            "startedAt": time.time(),
            "hops": [
                {
                    "center": cid,
                    "lane": (lanes[i] if i < len(lanes) else 3) % 4,
                    "eta": segment * (i + 1),
                    "status": "pending",
                }
                for i, cid in enumerate(route)
            ],
        }
        self.waves.append(wave)
        first = self.states[route[0]]
        first._add_event(
            f"🌊 GREEN WAVE started — {icon} {vehicle} via "
            f"{len(route)} junctions", "emergency")
        return wave

    def tick(self):
        now = time.time()
        for w in self.waves:
            elapsed = now - w["startedAt"]
            for i, hop in enumerate(w["hops"]):
                hop["eta"] = round(w["segment"] * (i + 1) - elapsed)
                st = self.states[hop["center"]]

                if hop["status"] == "pending" and hop["eta"] <= PREEMPT_AT:
                    hop["status"] = "opening"
                    st.request_corridor(
                        f"Green Wave {w['icon']}", hop["lane"],
                        max(hop["eta"], 1) + PASS_HOLD)
                    st._add_event(
                        f"🌊 Green Wave: {w['icon']} ETA {hop['eta']}s — "
                        f"corridor opening (junction {i + 1}/{len(w['hops'])})",
                        "emergency")

                elif hop["status"] == "opening" and hop["eta"] <= 0:
                    hop["status"] = "passing"
                    st._add_event(
                        f"🌊 {w['icon']} passing junction "
                        f"{i + 1}/{len(w['hops'])}", "info")

                elif hop["status"] == "passing" and hop["eta"] <= -PASS_HOLD:
                    hop["status"] = "cleared"
                    st._add_event(
                        f"✅ Green Wave junction {i + 1}/{len(w['hops'])} "
                        f"cleared — AI resumed", "success")

        # remove finished waves
        self.waves = [
            w for w in self.waves
            if w["hops"][-1]["eta"] > CLEANUP_AT
        ]

    def to_payload(self) -> list[dict]:
        return [
            {k: v for k, v in w.items() if k != "startedAt"}
            for w in self.waves
        ]