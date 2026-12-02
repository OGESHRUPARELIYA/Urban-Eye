"""
URBAN EYE — Analytics Engine
engine/analytics.py

Serves the Analytics page with real range-aware data:

  range=today  → 24 hourly points (past hours backfilled with a stable
                 seeded profile shaped like real city traffic, the current
                 hour fed by the LIVE engine counters)
  range=week   → 7 daily points
  range=month  → 30 daily points

Data is SEEDED per center — refreshing the page gives the same history
(unlike the old frontend mock that re-randomized every load). When a real
database is added later, only this module changes.
"""

from __future__ import annotations
import random
from datetime import datetime, timedelta

LANES = ["North", "South", "East", "West"]

# typical urban traffic shape: quiet nights, morning + evening peaks
HOUR_PROFILE = [
    0.15, 0.10, 0.08, 0.08, 0.12, 0.25, 0.45, 0.80, 1.00, 0.85,
    0.70, 0.75, 0.80, 0.75, 0.70, 0.75, 0.85, 1.00, 0.95, 0.75,
    0.55, 0.40, 0.30, 0.20,
]
DAY_PROFILE = [0.95, 0.90, 0.92, 0.96, 1.00, 0.80, 0.60]  # Mon..Sun


class AnalyticsStore:
    def __init__(self, state, center_id: str):
        self.state = state
        self.rng = random.Random(hash(center_id) & 0xFFFF)  # stable per center
        self.center_id = center_id
        self.base_hourly = self.rng.randint(380, 520)       # peak-hour vehicles

    # ── series builders ───────────────────────────────────────────────────────
    def _point(self, label: str, volume: float, shape: float,
               jitter: float = 0.08) -> dict:
        """volume scales vehicle counts; shape (0..1) drives congestion."""
        r = random.Random(f"{self.center_id}-{label}")     # stable per label
        v = volume * (1 + r.uniform(-jitter, jitter))
        sh = min(1.0, max(0.05, shape * (1 + r.uniform(-jitter, jitter))))
        vehicles = int(self.base_hourly * v)
        fixed_wait = int(48 + 18 * sh + r.uniform(-3, 3))   # fixed-timer baseline
        ai_wait = max(6, int(fixed_wait * (0.38 + 0.14 * sh)))
        return {
            "label": label,
            "vehicles": vehicles,
            "aiWait": ai_wait,
            "fixedWait": fixed_wait,
            "efficiency": min(98, max(70, int(97 - 14 * sh + r.uniform(-2, 2)))),
        }

    def _today(self) -> list[dict]:
        now = datetime.now()
        pts = []
        for h in range(24):
            p = self._point(f"{h:02d}:00", HOUR_PROFILE[h], HOUR_PROFILE[h])
            if h > now.hour:                       # future hours: nothing yet
                p.update(vehicles=0, aiWait=0, fixedWait=0, efficiency=0)
            elif h == now.hour:                    # current hour: live engine
                p["vehicles"] = max(1, self.state.total_today % max(p["vehicles"], 1)
                                    ) if self.state.total_today else p["vehicles"] // 2
                p["aiWait"] = self.state.avg_wait
                p["efficiency"] = self.state.efficiency
            pts.append(p)
        return pts

    def _week(self) -> list[dict]:
        today = datetime.now()
        pts = []
        for i in range(6, -1, -1):
            d = today - timedelta(days=i)
            shape = DAY_PROFILE[d.weekday()]
            pts.append(self._point(d.strftime("%a"), shape * 14, shape, 0.05))
        return pts

    def _month(self) -> list[dict]:
        today = datetime.now()
        pts = []
        for i in range(29, -1, -1):
            d = today - timedelta(days=i)
            shape = DAY_PROFILE[d.weekday()]
            pts.append(self._point(d.strftime("%d %b"), shape * 14, shape, 0.06))
        return pts

    # ── lane performance (live counts + stable per-lane character) ───────────
    def _lane_perf(self, mult: float) -> list[dict]:
        out = []
        for i, lane in enumerate(LANES):
            r = random.Random(f"{self.center_id}-lane-{lane}")
            live = self.state.vehicle_counts[i] if i < len(self.state.vehicle_counts) else 0
            per_hr = int((150 + r.randint(0, 200)) * (0.9 + live / 40))
            out.append({
                "lane": lane,
                "avgWait": max(6, int(self.state.avg_wait * (0.8 + r.uniform(0, 0.5)))),
                "vehiclesPerHr": per_hr,
                "totalRange": int(per_hr * mult),
                "score": min(98, 70 + r.randint(8, 25)),
            })
        return out

    # ── incidents: real engine incidents + seeded backfill ───────────────────
    def _incidents(self, rng_days: int) -> list[dict]:
        real = list(getattr(self.state, "incidents", []))
        r = random.Random(f"{self.center_id}-inc-{rng_days}")
        backfill = []
        n = min(3, rng_days) if rng_days == 1 else min(4 + rng_days // 3, 14)
        types = ["🚑 Ambulance", "🚒 Fire Truck", "🚓 Police"]
        for i in range(n):
            day_off = 0 if rng_days == 1 else r.randint(1, rng_days - 1)
            d = datetime.now() - timedelta(days=day_off)
            backfill.append({
                "time": f"{r.randint(7, 21):02d}:{r.randint(0, 59):02d}",
                "date": d.strftime("%d %b"),
                "type": r.choice(types),
                "lane": r.choice(LANES),
                "duration": f"{r.randint(10, 25)}s",
                "status": "Cleared",
            })
        combined = real + backfill
        return combined[:20]

    # ── public API ────────────────────────────────────────────────────────────
    def get(self, rng: str) -> dict:
        rng = rng.lower()
        if rng == "week":
            series, mult, days = self._week(), 14 * 7, 7
        elif rng == "month":
            series, mult, days = self._month(), 14 * 30, 30
        else:
            rng, series, mult, days = "today", self._today(), 14, 1

        active = [p for p in series if p["vehicles"] > 0]
        total_v = sum(p["vehicles"] for p in active)
        avg_ai = round(sum(p["aiWait"] for p in active) / max(len(active), 1))
        avg_fx = round(sum(p["fixedWait"] for p in active) / max(len(active), 1))
        peak = max(active, key=lambda p: p["vehicles"], default={"label": "—"})
        incidents = self._incidents(days)

        return {
            "range": rng,
            "series": series,
            "lanePerf": self._lane_perf(mult),
            "incidents": incidents,
            "summary": {
                "totalVehicles": total_v,
                "avgWait": avg_ai,
                "waitReduction": max(0, round((1 - avg_ai / max(avg_fx, 1)) * 100)),
                "peakLabel": peak["label"],
                "emergencies": len(incidents),
                "efficiency": round(sum(p["efficiency"] for p in active) / max(len(active), 1)),
            },
        }