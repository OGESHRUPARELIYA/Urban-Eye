"""
Urban Eye - Live Mode API

Run from backend/Source Code/:
    python -m uvicorn backend.app:app --reload --port 8001

(`python -m uvicorn`, not the bare `uvicorn` command, so Source Code/ is
guaranteed to be on sys.path and `backend.app` resolves as a package.)

NOTE: port 8001, not 8000 - the existing sim-mode engine backend
(backend/main.py) already listens on 8000. Keep both running side by side.

(the sys.path juggling in sessions.py/routes.py lets `detection` and
`config` import cleanly whether this is launched from Source Code/ or
from inside backend/ - same trick the CLI scripts already use).
"""

import os
import sys
import asyncio
import threading

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))          # backend/
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))  # Source Code/

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

import routes
import sessions

app = FastAPI(title="Urban Eye Live Mode API")

# Dev-friendly: the Vite frontend runs on a different port (5173) than this
# API (8000). Tighten allow_origins to the real frontend URL before deploying.
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(routes.router)
app.include_router(routes.ws_router)


@app.on_event("startup")
def _start_reaper():
    def loop():
        import time
        while True:
            time.sleep(60)
            sessions.reap_stale_sessions()
    threading.Thread(target=loop, daemon=True).start()


@app.get("/api/health")
async def health():
    return {"status": "ok"}


if __name__ == "__main__":
    import uvicorn
    uvicorn.run(app, host="0.0.0.0", port=8001)
