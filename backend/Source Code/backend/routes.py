"""
Routes - Urban Eye Live Mode

  POST   /api/sessions                 upload 1 or 4 videos -> session + first-frame previews
  POST   /api/sessions/{sid}/roi       submit one camera's ROI polygon (or skip)
  POST   /api/sessions/{sid}/start     all ROIs set -> spin up detection threads
  POST   /api/sessions/{sid}/active    run only the green lane's camera, pause the rest
  GET    /api/sessions/{sid}/stream/{cam_index}   MJPEG live-annotated video (shared by Monitor & Helmet AI pages)
  WS     /api/sessions/{sid}/ws        live counts/signal JSON, ~2x/sec, all cameras
  DELETE /api/sessions/{sid}           stop workers, free the video files
"""

import os
import json
import shutil
import asyncio
import tempfile

from fastapi import APIRouter, UploadFile, File, HTTPException, WebSocket, WebSocketDisconnect
from fastapi.responses import StreamingResponse, JSONResponse
from pydantic import BaseModel

import sessions
from stream import mjpeg_generator, camera_snapshot

router = APIRouter(prefix="/api/sessions")

MAX_CAMERAS = 4
LANE_LABELS = ["North", "South", "East", "West"]


@router.post("")
async def create_session(files: list[UploadFile] = File(...)):
    if not files or len(files) not in (1, MAX_CAMERAS):
        raise HTTPException(400, f"Upload exactly 1 video, or {MAX_CAMERAS} for 4-lane mode.")

    saved = []
    try:
        for idx, f in enumerate(files):
            label = LANE_LABELS[idx] if len(files) > 1 else "Uploaded Feed"
            suffix = os.path.splitext(f.filename or "")[1] or ".mp4"
            with tempfile.NamedTemporaryFile(delete=False, suffix=suffix) as tmp:
                shutil.copyfileobj(f.file, tmp)
                tmp_path = tmp.name
            saved.append((label, tmp_path))

        session = sessions.create_session(saved)
    except ValueError as e:
        for _, p in saved:
            if os.path.exists(p):
                os.remove(p)
        raise HTTPException(400, str(e))

    return {
        "sessionId": session.id,
        "status": session.status,
        "cameras": [cam.to_public_dict() for cam in session.cameras],
    }


class RoiPayload(BaseModel):
    camIndex: int
    points: list[list[float]] | None = None  # normalized [0,1] x,y pairs, or None to skip


@router.post("/{session_id}/roi")
async def set_roi(session_id: str, payload: RoiPayload):
    session = sessions.get_session(session_id)
    if not session:
        raise HTTPException(404, "Session not found")
    if payload.camIndex < 0 or payload.camIndex >= len(session.cameras):
        raise HTTPException(400, "Invalid camIndex")

    session.cameras[payload.camIndex].set_roi(payload.points)
    return {
        "camIndex": payload.camIndex,
        "roiSet": True,
        "allRoiSet": session.all_roi_set(),
    }


@router.post("/{session_id}/start")
async def start_session(session_id: str):
    session = sessions.get_session(session_id)
    if not session:
        raise HTTPException(404, "Session not found")
    if not session.all_roi_set():
        raise HTTPException(400, "Every camera needs an ROI decision (drawn or skipped) before starting.")
    session.start()
    return {"status": session.status}


class ActivePayload(BaseModel):
    camIndex: int | None = None  # the green lane; None = run every camera


@router.post("/{session_id}/active")
async def set_active(session_id: str, payload: ActivePayload):
    session = sessions.get_session(session_id)
    if not session:
        raise HTTPException(404, "Session not found")
    if payload.camIndex is not None and not (0 <= payload.camIndex < len(session.cameras)):
        raise HTTPException(400, "Invalid camIndex")
    session.set_active(payload.camIndex)
    return {"activeIndex": session.active_index}


@router.get("/{session_id}/stream/{cam_index}")
async def stream_camera(session_id: str, cam_index: int):
    session = sessions.get_session(session_id)
    if not session:
        raise HTTPException(404, "Session not found")
    if cam_index < 0 or cam_index >= len(session.cameras):
        raise HTTPException(400, "Invalid cam_index")
    if session.status != "running":
        raise HTTPException(409, "Session hasn't started yet - POST /start first.")

    camera = session.cameras[cam_index]
    return StreamingResponse(
        mjpeg_generator(camera, session.stop_event),
        media_type="multipart/x-mixed-replace; boundary=frame",
    )


@router.delete("/{session_id}")
async def delete_session(session_id: str):
    session = sessions.get_session(session_id)
    if not session:
        return JSONResponse({"ok": True})
    sessions.remove_session(session_id)
    return {"ok": True}


ws_router = APIRouter()


@ws_router.websocket("/api/sessions/{session_id}/ws")
async def session_ws(websocket: WebSocket, session_id: str):
    await websocket.accept()
    session = sessions.get_session(session_id)
    if not session:
        await websocket.send_text(json.dumps({"error": "Session not found"}))
        await websocket.close()
        return

    try:
        while True:
            session.touch()
            payload = {
                "status": session.status,
                "cameras": [camera_snapshot(cam) for cam in session.cameras],
            }
            await websocket.send_text(json.dumps(payload))
            await asyncio.sleep(0.5)
    except WebSocketDisconnect:
        pass
