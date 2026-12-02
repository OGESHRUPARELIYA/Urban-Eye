"""
URBAN EYE — Backend API (v3: multi-center)
main.py

Runs one traffic engine per Urban Eye center. HQ monitors all of them.

Run:
    pip install -r requirements.txt
    python main.py
    → API : http://localhost:8000  (docs at /docs)
    → WS  : ws://localhost:8000/ws/traffic   pushes ALL centers every 1 s

Every control endpoint takes ?center=node1 (default node1).
"""

from __future__ import annotations
import asyncio
import os
import time as _time

import uvicorn
from fastapi import FastAPI, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware

from engine.detector import make_detector, LANE_NAMES
from engine.state import TrafficState
from engine.greenwave import GreenWaveManager
from engine.analytics import AnalyticsStore

TICK_SECONDS = 1.0

# ── Urban Eye centers (area-wise nodes; HQ sees all) ─────────────────────────
CENTERS = {
    "node1": {"name": "Akota Junction",     "area": "Akota"},
    "node2": {"name": "Alkapuri Circle",    "area": "Alkapuri"},
    "node3": {"name": "Makarpura Crossing", "area": "Makarpura"},
    "node4": {"name": "Fatehgunj Junction", "area": "Fatehgunj"},
}

app = FastAPI(
    title="Urban Eye API",
    description="AI traffic flow intelligence — multi-center backend",
    version="3.0.0",
)
app.add_middleware(
    CORSMiddleware, allow_origins=["*"], allow_methods=["*"], allow_headers=["*"],
)

detector_kind = os.getenv("DETECTOR", "sim")
states: dict[str, TrafficState] = {
    cid: TrafficState(make_detector(detector_kind)) for cid in CENTERS
}
greenwave = GreenWaveManager(states)
analytics = {cid: AnalyticsStore(states[cid], cid) for cid in CENTERS}


def get_state(center: str) -> TrafficState:
    return states.get(center, states["node1"])


# ── broadcast loop ────────────────────────────────────────────────────────────
class ConnectionManager:
    def __init__(self):
        self.active: list[WebSocket] = []

    async def connect(self, ws: WebSocket):
        await ws.accept()
        self.active.append(ws)

    def disconnect(self, ws: WebSocket):
        if ws in self.active:
            self.active.remove(ws)

    async def broadcast(self, payload: dict):
        dead = []
        for ws in self.active:
            try:
                await ws.send_json(payload)
            except Exception:
                dead.append(ws)
        for ws in dead:
            self.disconnect(ws)


manager = ConnectionManager()


def full_payload() -> dict:
    return {
        "type": "traffic_update",
        "centers": {
            cid: {**states[cid].to_payload(),
                  "centerName": CENTERS[cid]["name"],
                  "area": CENTERS[cid]["area"]}
            for cid in CENTERS
        },
        "centerList": [{"id": cid, **meta} for cid, meta in CENTERS.items()],
        "greenWaves": greenwave.to_payload(),
        "timestamp": _time.time(),
    }


@app.on_event("startup")
async def start_loop():
    async def loop():
        while True:
            for st in states.values():
                st.tick()
            greenwave.tick()
            await manager.broadcast(full_payload())
            await asyncio.sleep(TICK_SECONDS)
    asyncio.create_task(loop())


@app.websocket("/ws/traffic")
async def ws_traffic(ws: WebSocket):
    await manager.connect(ws)
    await ws.send_json(full_payload())
    try:
        while True:
            await ws.receive_text()
    except WebSocketDisconnect:
        manager.disconnect(ws)


# ── REST ──────────────────────────────────────────────────────────────────────
@app.get("/")
def root():
    return {"service": "urban-eye", "status": "online",
            "centers": len(CENTERS), "detector": detector_kind}

@app.get("/api/centers")
def api_centers():
    return {"centers": [{"id": cid, **meta} for cid, meta in CENTERS.items()]}

@app.get("/api/state")
def api_state(center: str = "node1"):
    return get_state(center).to_payload()

@app.get("/api/analytics")
def api_analytics(center: str = "node1", range: str = "today"):
    """Range-aware analytics: today (hourly) / week (daily) / month (daily)."""
    store = analytics.get(center, analytics["node1"])
    return store.get(range)


@app.get("/api/signal-plan")
def api_signal_plan(center: str = "node1"):
    st = get_state(center)
    return {
        "laneNames": LANE_NAMES,
        "vehicleCounts": st.vehicle_counts,
        "greenTimes": st.green_times,
        "formula": "g_i = clamp((sqrt(c_i)/sum(sqrt(c)))*T_avail, 10, 60)",
    }

@app.post("/api/emergency/trigger")
def api_trigger_emergency(lane: int = 0, etype: str = "Ambulance",
                          center: str = "node1"):
    st = get_state(center)
    st._handle_emergency(lane % 4, etype)
    st._manual_hold_until = _time.time() + 15  # kept in sync with EMERGENCY_HOLD (engine/state.py)
    return {"ok": True, "lane": lane % 4, "type": etype, "center": center}

@app.post("/api/emergency/clear")
def api_clear_emergency(center: str = "node1"):
    st = get_state(center)
    st.clear_emergency_now()
    return {"ok": True}

@app.post("/api/mode")
def api_set_mode(mode: str = "ai", center: str = "node1"):
    st = get_state(center)
    st.set_mode(mode)
    return {"ok": True, "mode": st.mode, "center": center}

@app.post("/api/override/lane")
def api_force_lane(lane: int = 0, center: str = "node1"):
    st = get_state(center)
    st.force_lane(lane)
    return {"ok": True, "lane": lane % 4, "mode": st.mode, "center": center}

@app.post("/api/corridor/request")
def api_corridor_request(hospital: str = "SSG Hospital", lane: int = 0,
                         eta: int = 20, center: str = "node1"):
    st = get_state(center)
    st.request_corridor(hospital, lane, eta)
    return {"ok": True, "corridor": st.corridor, "center": center}

@app.post("/api/corridor/clear")
def api_corridor_clear(center: str = "node1"):
    st = get_state(center)
    if st.corridor and st.corridor.get("active"):
        st._clear_corridor()
    return {"ok": True}

@app.post("/api/dispatch")
def api_dispatch(vehicle: str = "ambulance", hospital: str = "SSG Hospital",
                 lane: int = 0, eta: int = 45, center: str = "node1"):
    st = get_state(center)
    result = st.fleet.dispatch(vehicle, hospital, lane, eta)
    if isinstance(result, dict) and result.get("error"):
        return {"ok": False, **result}
    st._add_event(
        f"{result['icon']} {result['label']} DISPATCHED to {hospital} "
        f"route — ETA {eta}s", "emergency")
    return {"ok": True,
            "dispatch": {k: v for k, v in result.items() if k != "startedAt"},
            "center": center}


# ── green wave (multi-junction corridor) ─────────────────────────────────────
@app.post("/api/greenwave/start")
def api_greenwave_start(vehicle: str = "ambulance",
                        route: str = "node1,node2,node4",
                        lanes: str = "1,1,1",
                        segment: int = 25):
    """
    Start a rolling green corridor across several junctions.
    route: comma-separated center ids in travel order.
    lanes: approach lane per junction (0=N 1=S 2=E 3=W).
    segment: travel seconds between junctions.
    """
    r = [x.strip() for x in route.split(",") if x.strip()]
    l = [int(x) for x in lanes.split(",") if x.strip().isdigit()]
    wave = greenwave.start(vehicle, r, l, segment)
    if wave.get("error"):
        return {"ok": False, **wave}
    return {"ok": True, "wave": {k: v for k, v in wave.items() if k != "startedAt"}}


if __name__ == "__main__":
    uvicorn.run("main:app", host="0.0.0.0", port=int(os.getenv("PORT", "8000")), reload=False)