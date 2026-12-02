# URBAN EYE — Complete Project (v2)

AI-powered traffic flow intelligence. Team Synapsys.

Vision-based automated traffic optimization system that uses real-time vehicle detection and tracking to dynamically adjust traffic signal timings. By estimating traffic density in each lane using Passenger Car Unit (PCU) weights, the system allocates green time more efficiently compared to fixed-time signals. The system supports both single-camera and multi-camera (up to 4 simultaneous streams) modes.

## Project Structure

```
urban-eye/
├── frontend/                     React + Vite + Tailwind + Three.js + Google Maps
└── backend/                      FastAPI + WebSocket traffic engine (YOLO plug-in ready)
    ├── main.py                   Sim mode + HQ/multi-center demo backend (port 8000)
    ├── engine/                   Signal state machine, detector interface, signal logic
    └── Source Code/              Live mode: real video processing (YOLO + ByteTrack)
        ├── backend/              Headless FastAPI service wrapping the detection engine (port 8001)
        ├── detection/            Core detection and tracking logic
        ├── models/               YOLOv8 model weights (.pt files)
        ├── traffic_signal/       Signal timing calculation
        ├── videos/               Sample / test traffic videos
        ├── config.py             All global settings and constants
        └── main.py               Desktop CLI entry point (cv2.imshow, ROI selection)
```

## Running the Project

### Frontend (terminal 1)
```bash
cd frontend
npm install
npm run dev               # → http://localhost:5173
```

### Backend — both engines, one command (terminal 2)
```bash
cd backend
pip install -r requirements.txt
pip install -r "Source Code/requirements.txt"
python run_all.py         # sim engine :8000 + live detection API :8001
```
This starts the sim engine on :8000 and the live detection API on :8001 together, with prefixed `[SIM ]` / `[LIVE]` log lines in one terminal. Ctrl+C stops both; if either one crashes, the other is torn down too. Custom ports (if 8000/8001 are already taken):
```bash
python run_all.py --sim-port 8010 --live-port 8011
```

<details>
<summary>Running the two backends separately instead</summary>

```bash
# Terminal A — sim engine
cd backend
python main.py

# Terminal B — live detection API
cd backend/Source Code
python -m uvicorn backend.app:app --reload --port 8001
```
</details>

- API docs: http://localhost:8000/docs
- WebSocket: ws://localhost:8000/ws/traffic
- If the backend is stopped, the frontend auto-falls back to local simulation and auto-reconnects when the backend returns. The demo can never break.
- The Monitor header switches from **SIMULATION MODE** (yellow) to **LIVE — BACKEND** (green) once a backend is running.

## Login

The app requires login. Demo accounts:

| user | password | access |
|---|---|---|
| admin | admin123 | everything |
| operator | operator123 | monitor + control panel + corridor |
| viewer | viewer123 | read-only dashboards |

## Features (v2)

1. **Vehicle Types panel** (Monitor, left) — live car/bike/auto/bus/truck breakdown + total counted today.
2. **Operator Control panel** (Monitor, right — admin/operator only) — AI/MANUAL switch, force any lane green, trigger/clear emergency. Needs live backend.
3. **City Map page** (Google Maps) — junction pin, congestion-colored lane arms, hospitals.
   ⚠ Needs an API key: copy `frontend/.env.example` to `frontend/.env`, paste your key in `VITE_GOOGLE_MAPS_KEY`, restart `npm run dev`. Until then the page shows setup instructions.
4. **Ambulance Access** (City Map, right) — pick a hospital → REQUEST GREEN CORRIDOR → route drawn on map, corridor lane goes green for 20s, everything else red.
5. **Live video feed** (Monitor, center — "📹 LIVE FEED" tab) — MJPEG detection stream with YOLO-style boxes. Synthetic now; becomes the teammate's real annotated camera when his code is wired.
6. **Login + roles** — see table above.

## Demo Cheatsheet (impress the judges)

```bash
# emergency override
curl -X POST "http://localhost:8000/api/emergency/trigger?lane=2&etype=Fire%20Truck"
# manual mode + force North green
curl -X POST "http://localhost:8000/api/mode?mode=manual"
curl -X POST "http://localhost:8000/api/override/lane?lane=0"
# back to AI
curl -X POST "http://localhost:8000/api/mode?mode=ai"
```
…or just use the Operator Control panel buttons on the Monitor page (login as admin). Lanes: 0=North, 1=South, 2=East, 3=West. Emergency types: Ambulance, Fire Truck, Police.

## Backend Architecture

This is actually two separate backends the frontend expects side by side:

| Backend                              | Port | Powers                                              |
|---------------------------------------|------|------------------------------------------------------|
| `backend/main.py`                    | 8000 | Sim mode + HQ/multi-center demo                      |
| `backend/Source Code/backend/app.py` | 8001 | Live mode real video processing (YOLO + ByteTrack)   |

### Sim engine data flow (`backend/main.py`)

```
Camera/Video ──▶ engine/detector.py ──▶ engine/state.py ──▶ main.py ──▶ WebSocket ──▶ React
                 (YOLO or simulated)     (signal cycle,      (FastAPI)                (useTrafficData.js)
                                          emergency,
                                          adaptive greens)
```

- `engine/signal_logic.py` — the adaptive green-time formula (√-weighted allocation, clamped 10–60s in a 120s cycle).
- `engine/detector.py` — the detector interface. `SimulatedDetector` runs now; `YoloDetector` is the integration slot below.
- `engine/state.py` — signal state machine, emergency override, event log.
- `main.py` — FastAPI app, WebSocket broadcast, REST endpoints.

### Integrating the real YOLO pipeline into the sim engine

The Source Code detection work maps into ONE class: `YoloDetector` in `engine/detector.py`.

| Detection work                    | Where it goes                              |
|-----------------------------------|--------------------------------------------|
| Detection + tracking              | `__init__` (model/tracker) + `read_counts` |
| Vehicle type classification       | map labels → `vehicle_types` dict          |
| ROI per lane                      | assign detections → `lane_counts[0..3]`    |
| Live count + total count          | → `total_live` / `total_today`             |
| Signal logic formula              | already done in `signal_logic.py` ✅        |

`read_counts()` must return a `LaneSnapshot`. That's the entire contract — nothing else in the backend or frontend changes. Then run with:

```bash
pip install ultralytics opencv-python-headless   # uncomment in requirements.txt
DETECTOR=yolo python main.py
```

### WebSocket payload (what the frontend receives every second)

```json
{
  "type": "traffic_update",
  "signals": [{"id":0,"name":"Lane 1","state":"green","isActive":true,"vehicleCount":12,"isEmergency":false}, ...],
  "vehicleCounts": [12,5,8,3],
  "vehicleTypes": {"car":18,"bike":12,"auto":6,"bus":2,"truck":1},
  "totalVehicles": 28,
  "totalCountToday": 4821,
  "efficiency": 94,
  "avgWaitTime": 11,
  "signalPhaseIndex": 0,
  "greenTimes": [34,18,25,20],
  "phaseRemaining": 12,
  "emergency": null,
  "eventLog": [...],
  "waitingHistory": [...]
}
```

## Detection Engine (`backend/Source Code`)

### Features
- Real-time vehicle detection and tracking using YOLOv8 + ByteTrack
- Detects 5 standard vehicle classes: Car, Bike, Bicycle, Bus, Truck
- PCU-based traffic density estimation per lane
- Adaptive green signal timing: `GreenTime = T_BASE + (K x Density)`, 0 when no vehicles detected
- Interactive polygonal ROI selection per camera at startup
- Per-track majority-vote label smoothing to reduce class flicker
- Single-stream and multi-stream (2x2 grid) modes, each camera on its own thread
- Configurable confidence thresholds, PCU weights, colors, and timing via `config.py`
- Clean signal table printed every `PRINT_INTERVAL` seconds, full summary at end of session

### Signal timing formula
```
Density   = sum(vehicle_count * PCU_weight)
GreenTime = T_BASE + (K * Density)
GreenTime = clamped to [MIN_GREEN_TIME, MAX_GREEN_TIME]
```

Default values (`config.py`):

| Parameter        | Value | Description                          |
|------------------|-------|--------------------------------------|
| T_BASE           | 2 s   | Base green time per cycle            |
| K                | 1.5   | Extra seconds per PCU density unit   |
| MIN_GREEN_TIME   | 0 s   | Minimum allowed green time           |
| MAX_GREEN_TIME   | 90 s  | Maximum allowed green time           |
| PRINT_INTERVAL   | 3 s   | Console output interval              |

### PCU weights

| Vehicle  | PCU Weight |
|----------|------------|
| Bike     | 0.75       |
| Bicycle  | 0.75       |
| Car      | 2.00       |
| Bus      | 4.00       |
| Truck    | 4.00       |

### Installation

1. Python 3.9+ recommended.
2. Create and activate a virtual environment:
   ```bash
   python -m venv .venv
   # Windows
   .venv\Scripts\activate
   # macOS / Linux
   source .venv/bin/activate
   ```
3. Install dependencies: `pip install -r requirements.txt`
4. Place YOLOv8 model weights at `models/yolov8s.pt` (auto-downloaded by Ultralytics on first run if missing).
5. *(Optional)* For GPU acceleration, install the CUDA-compatible PyTorch build from [pytorch.org](https://pytorch.org) before installing requirements.

### CLI usage

**Single video:**
```bash
python main.py videos/traffic.mp4
```
**Multiple videos (2-4 cameras, 2x2 grid):**
```bash
python main.py videos/cam1.mp4 videos/cam2.mp4 videos/cam3.mp4 videos/cam4.mp4
```
> Wrap paths containing spaces in double-quotes.

**ROI selection (shown at startup):** left-click to add polygon points, right-click to undo last point, **ENTER** to confirm, **ESC** to skip (full frame used). **During detection:** press **Q** to quit.

### Live Mode Web API (`Source Code/backend/`)

The CLI tool above is desktop-only (opens a `cv2.imshow` window, needs mouse clicks for ROI). The `backend/` package wraps the same detection engine (`detection/combined_detection.py`, unmodified) in a headless FastAPI service that the React frontend's Live Monitor page talks to, so a browser can upload video(s), draw ROI, and watch annotated detection stream back live.

**Install & run** (from `Source Code/`, not from inside `backend/`):
```bash
pip install -r requirements.txt
python -m uvicorn backend.app:app --reload --port 8001
```
Use `python -m uvicorn` rather than the bare `uvicorn` command so this directory is guaranteed to be on `sys.path`. Port **8001**, not 8000 — the sim-mode engine backend (`backend/main.py`) already listens on 8000. Both can run at the same time; the frontend talks to whichever mode is active.

**Flow (mirrors the desktop app's controls, in the browser):**
1. `POST /api/sessions` — upload 1 video (single-lane) or 4 (one per lane). Returns a `sessionId` plus each camera's first frame for the ROI-drawing popup.
2. `POST /api/sessions/{id}/roi` — submit each camera's polygon (or skip it).
3. `POST /api/sessions/{id}/start` — once every camera has an ROI decision, spins up one detection thread per camera.
4. `GET /api/sessions/{id}/stream/{camIndex}` — MJPEG stream of the annotated frames for that camera.
5. `WS /api/sessions/{id}/ws` — live JSON every ~0.5s with each camera's vehicle/emergency counts and recommended green time.
6. `DELETE /api/sessions/{id}` — stop the detection threads and free the uploaded video files.

**Requirements:** both `models/yolov8s.pt` and `models/best.pt` must exist before `/start` will succeed — same requirement as the CLI tool.
