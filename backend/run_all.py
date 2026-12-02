#!/usr/bin/env python3
"""
Urban Eye — start BOTH backends with one command.

  Sim engine     (backend/main.py)              -> http://localhost:8000
  Live detection (backend/Source Code/backend)   -> http://localhost:8001

The frontend (src/config.js) already points Sim-mode traffic data at 8000
and Live-mode video/ROI/detection calls at 8001 — this just launches both
processes together so you don't have to open two terminals.

Usage:
    cd backend
    python run_all.py

    # custom ports, if 8000/8001 are taken:
    python run_all.py --sim-port 8000 --live-port 8001

Stops both cleanly on Ctrl+C. If either process dies on its own, this
script tears the other one down too and exits non-zero.
"""

from __future__ import annotations

import argparse
import os
import signal
import subprocess
import sys
import threading
import time

HERE = os.path.dirname(os.path.abspath(__file__))          # .../backend
SOURCE_CODE_DIR = os.path.join(HERE, "Source Code")          # .../backend/Source Code


def stream_output(name: str, proc: subprocess.Popen) -> None:
    """Relay a child process's stdout to ours, prefixed so the two
    interleaved logs stay distinguishable in one terminal."""
    assert proc.stdout is not None
    for line in iter(proc.stdout.readline, ""):
        if not line:
            break
        sys.stdout.write(f"[{name}] {line}")
        sys.stdout.flush()


def start(name: str, cmd: list[str], cwd: str, env: dict) -> subprocess.Popen:
    print(f"[run_all] starting {name}: {' '.join(cmd)}  (cwd={cwd})")
    proc = subprocess.Popen(
        cmd,
        cwd=cwd,
        env=env,
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
        text=True,
        bufsize=1,
    )
    threading.Thread(target=stream_output, args=(name, proc), daemon=True).start()
    return proc


def shutdown(procs: list[tuple[str, subprocess.Popen]]) -> None:
    print("\n[run_all] shutting down...")
    for name, proc in procs:
        if proc.poll() is None:
            print(f"[run_all] stopping {name} (pid {proc.pid})")
            try:
                proc.terminate()
            except OSError:
                pass
    for name, proc in procs:
        try:
            proc.wait(timeout=8)
        except subprocess.TimeoutExpired:
            print(f"[run_all] {name} didn't exit in time, killing it")
            proc.kill()


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--sim-port", type=int, default=int(os.getenv("SIM_PORT", "8000")),
                         help="Port for the sim-mode traffic engine (default: 8000)")
    parser.add_argument("--live-port", type=int, default=int(os.getenv("LIVE_PORT", "8001")),
                         help="Port for the live-mode detection API (default: 8001)")
    parser.add_argument("--detector", default=os.getenv("DETECTOR", "sim"),
                         help="Sim engine's DETECTOR env var, e.g. 'sim' or 'yolo' (default: sim)")
    parser.add_argument("--no-reload", action="store_true",
                         help="Disable uvicorn --reload on the live detection API")
    args = parser.parse_args()

    if not os.path.isdir(SOURCE_CODE_DIR):
        print(f"[run_all] ERROR: expected 'Source Code' dir at {SOURCE_CODE_DIR}", file=sys.stderr)
        return 1

    py = sys.executable  # reuse whichever python/venv this script was launched with

    # backend/main.py reads its port from the PORT env var (falls back to
    # 8000), so a non-default --sim-port is passed through the environment
    # rather than a CLI flag (main.py doesn't parse argv at all).
    sim_env = {**os.environ, "DETECTOR": args.detector, "PORT": str(args.sim_port)}
    sim_cmd = [py, "main.py"]

    live_cmd = [
        py, "-m", "uvicorn", "backend.app:app",
        "--host", "0.0.0.0",
        "--port", str(args.live_port),
    ]
    if not args.no_reload:
        live_cmd.append("--reload")

    procs: list[tuple[str, subprocess.Popen]] = []
    try:
        procs.append((f"SIM :{args.sim_port}", start("SIM ", sim_cmd, cwd=HERE, env=sim_env)))
        procs.append((f"LIVE:{args.live_port}", start("LIVE", live_cmd, cwd=SOURCE_CODE_DIR, env=os.environ)))
    except FileNotFoundError as e:
        print(f"[run_all] ERROR: {e}", file=sys.stderr)
        shutdown(procs)
        return 1

    def handle_signal(signum, frame):
        raise KeyboardInterrupt

    signal.signal(signal.SIGTERM, handle_signal)

    print(f"[run_all] SIM engine  -> http://localhost:{args.sim_port}  (docs: /docs)")
    print(f"[run_all] LIVE detect -> http://localhost:{args.live_port} (docs: /docs)")
    print("[run_all] both backends running — Ctrl+C to stop both\n")

    try:
        while True:
            for name, proc in procs:
                code = proc.poll()
                if code is not None:
                    print(f"\n[run_all] {name} exited unexpectedly (code {code}) — stopping the other backend")
                    shutdown(procs)
                    return 1
            time.sleep(0.5)
    except KeyboardInterrupt:
        shutdown(procs)
        return 0


if __name__ == "__main__":
    raise SystemExit(main())
