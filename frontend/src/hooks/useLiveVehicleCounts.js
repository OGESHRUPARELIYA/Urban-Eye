import { useEffect, useRef, useState } from 'react';

/**
 * useLiveVehicleCounts — the same per-lane "Live Vehicles" numbers Live
 * Monitor's System Status / Vehicle Count cards show: each lane's real
 * live occupancy (`cam.signal.totalVehicles`, the same momentary count
 * the backend's own signal-timing logic uses — not the ever-growing
 * cumulative `vehicleTotal`), read off the detection websocket's camera
 * array and indexed 0-3 onto North/South/East/West.
 *
 * The backend pushes a new snapshot ~2x/sec, faster than these cards
 * should visibly refresh, so — exactly like Monitor.jsx originally did
 * inline — a ref always holds the newest snapshot the instant it arrives,
 * and a separate 1s interval is what actually copies that into state and
 * triggers a re-render. Pulled out into a shared hook so every page
 * reading "live vehicles" (Monitor's System Status card, the Overview
 * page's quick stats, etc.) computes it the exact same way from the exact
 * same source instead of drifting out of sync with its own logic.
 *
 * `resetKey` (typically the detection session id) restarts the interval
 * and zeroes the counts when a new session begins.
 */
export function useLiveVehicleCounts(detectionCameras, resetKey) {
  const camerasRef = useRef(detectionCameras);
  camerasRef.current = detectionCameras;
  const [laneVehicleCounts, setLaneVehicleCounts] = useState([0, 0, 0, 0]);

  useEffect(() => {
    const computeCounts = () =>
      [0, 1, 2, 3].map((laneIdx) => {
        const cam = camerasRef.current.find((c) => c.index === laneIdx);
        return cam?.signal?.totalVehicles ?? 0;
      });

    setLaneVehicleCounts(computeCounts()); // paint immediately, don't wait a full second
    const id = setInterval(() => setLaneVehicleCounts(computeCounts()), 1000);
    return () => clearInterval(id);
  }, [resetKey]);

  return laneVehicleCounts;
}
