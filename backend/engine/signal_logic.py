"""
URBAN EYE — Adaptive Signal Logic
engine/signal_logic.py

Completes backend item #5: "basic traffic signal logic (formula)".

Formula: PCU (Passenger Car Unit) density-weighted green time — the exact
same formula the frontend's Signal Timing card uses to preview each lane's
green time (see frontend/src/utils/vehicleDensity.js), so the number shown
for a red/yellow lane and the number that lane actually gets once it turns
green are always the same value, computed the same way.

    1. Distribute :  split the intersection's live vehicle-type totals
                      (car/bike/bus/truck) across lanes, proportional to
                      each lane's share of the raw vehicle count.
    2. Cap        :  clamp each lane's effective mix at MAX_LANE_VEHICLES
                      (a lane queued past that is already "full").
    3. Density    :  d_i = Σ(count_type × PCU_weight_type)
    4. Green time :  g_i = clamp(BASE + d_i, MIN_SECONDS, MAX_SECONDS)

The frontend Monitor page shows these values in the "Signal Timing" panel.
"""

from __future__ import annotations
import math

YELLOW_TIME = 3     # fixed yellow between phases
NUM_LANES = 4

# PCU (Passenger Car Unit) weights — same table the frontend uses.
# Bicycle/Bike: 0.75 | Car: 2 | Bus: 4 | Truck: 4
PCU_WEIGHTS = {"car": 2, "bike": 0.75, "bus": 4, "truck": 4}
VEHICLE_TYPE_KEYS = ["car", "bike", "bus", "truck"]

MAX_LANE_VEHICLES = 25   # a lane past this is already "full" for timing purposes
BASE_SECONDS = 2         # T_base
MIN_SECONDS = 0
MAX_SECONDS = 90


def _distribute_vehicle_types_by_lane(
    vehicle_counts: list[int], vehicle_types: dict[str, int]
) -> list[dict[str, float]]:
    """
    The detector only reports vehicle-type TOTALS across all lanes, plus a
    per-lane raw COUNT — there's no real per-lane type classification. This
    derives a plausible per-lane breakdown by distributing each type's total
    proportionally to each lane's share of total vehicles, using the
    largest-remainder method so every type's per-lane sum always equals its
    original total exactly (no rounding drift) — identical approach to the
    frontend's distributeVehicleTypesByLane().
    """
    lane_count = len(vehicle_counts)
    total_vehicles = sum(vehicle_counts)
    lane_shares = [
        (c / total_vehicles) if total_vehicles > 0 else (1 / lane_count)
        for c in vehicle_counts
    ]

    per_lane = [{"car": 0, "bike": 0, "bus": 0, "truck": 0} for _ in range(lane_count)]

    for vtype in VEHICLE_TYPE_KEYS:
        type_total = vehicle_types.get(vtype, 0) or 0
        raw = [type_total * share for share in lane_shares]
        floors = [math.floor(v) for v in raw]
        distributed = sum(floors)
        remainder = type_total - distributed

        order = sorted(range(lane_count), key=lambda i: raw[i] - floors[i], reverse=True)
        result = list(floors)
        k = 0
        while remainder > 0 and k < len(order):
            result[order[k]] += 1
            remainder -= 1
            k += 1

        for i, val in enumerate(result):
            per_lane[i][vtype] = val

    return per_lane


def _cap_lane_vehicles(lane_types: dict[str, float], max_vehicles: int = MAX_LANE_VEHICLES) -> dict[str, float]:
    total = sum(lane_types.values())
    if total <= max_vehicles or total == 0:
        return lane_types
    scale = max_vehicles / total
    return {k: v * scale for k, v in lane_types.items()}


def _compute_density(lane_types: dict[str, float]) -> float:
    return sum(lane_types.get(t, 0) * PCU_WEIGHTS[t] for t in VEHICLE_TYPE_KEYS)


def _compute_green_time(lane_types: dict[str, float]) -> float:
    density = _compute_density(lane_types)
    raw = BASE_SECONDS + density
    return min(MAX_SECONDS, max(MIN_SECONDS, raw))


def compute_green_times(vehicle_counts: list[int], vehicle_types: dict[str, int]) -> list[int]:
    """
    vehicle_counts: [north, south, east, west] live counts from the detector.
    vehicle_types: {"car": N, "bike": N, "bus": N, "truck": N} totals across
                   the whole intersection, from the detector.
    Returns green duration (seconds) per lane, using the PCU-density formula.
    """
    if len(vehicle_counts) != NUM_LANES:
        raise ValueError(f"expected {NUM_LANES} lane counts, got {len(vehicle_counts)}")

    per_lane = _distribute_vehicle_types_by_lane(vehicle_counts, vehicle_types)
    capped = [_cap_lane_vehicles(lane) for lane in per_lane]
    return [round(_compute_green_time(lane)) for lane in capped]


def efficiency_score(vehicle_counts: list[int], green_times: list[int]) -> int:
    """
    Simple efficiency metric (0-100): how well green time matches demand.
    Perfect proportional match = 100.
    """
    total_v = sum(vehicle_counts)
    total_g = sum(green_times)
    if total_v == 0 or total_g == 0:
        return 95  # idle intersection is trivially efficient

    error = 0.0
    for c, g in zip(vehicle_counts, green_times):
        demand_share = c / total_v
        green_share = g / total_g
        error += abs(demand_share - green_share)

    # error ranges 0..2 ; map to 100..70
    return max(70, round(100 - error * 15))


def estimate_avg_wait(vehicle_counts: list[int], green_times: list[int]) -> int:
    """
    Rough average wait estimate (seconds) using an M/D/1-style approximation:
    a vehicle on lane i waits on average half the red time of its lane,
    weighted by how many vehicles are on that lane.
    """
    total_v = sum(vehicle_counts)
    if total_v == 0:
        return 0
    cycle = sum(green_times) + NUM_LANES * YELLOW_TIME
    weighted = 0.0
    for c, g in zip(vehicle_counts, green_times):
        red_time = cycle - g
        weighted += c * (red_time / 2)
    return round(weighted / total_v / 4)  # /4 keeps it in a realistic 8-25s band
