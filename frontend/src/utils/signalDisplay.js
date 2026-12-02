/**
 * URBAN EYE — shared signal display logic
 *
 * The Signal Timing card (SignalLight.jsx) and the 3D signal-pole lights
 * (CameraGrid.jsx) both need to show the SAME thing for
 * the SAME lane at the SAME moment — otherwise the dashboard says "yellow"
 * while the pole in the video/3D view still looks solid green.
 *
 * This is the single source of truth for that: given a lane's raw state
 * (as reported by the data source) and how many seconds are left in its
 * green phase, it returns what should actually be displayed everywhere —
 * green until the last YELLOW_PREVIEW_SECONDS, yellow for those last few
 * seconds, then red the instant the countdown hits 0.
 */

export const YELLOW_PREVIEW_SECONDS = 5;

/**
 * @param {'red'|'yellow'|'green'} rawState - the lane's real state
 * @param {number|null|undefined} secondsLeft - seconds left in this lane's
 *   green phase, or null/undefined if not applicable (lane isn't green, or
 *   no countdown is available)
 * @returns {'red'|'yellow'|'green'}
 */
export function getDisplayLaneState(rawState, secondsLeft) {
  if (rawState !== 'green') {
    // Fold any real "yellow" transition state the data source might still
    // send into red — the preview below already covers the yellow warning,
    // so we don't want a second yellow flash right after it.
    return rawState === 'yellow' ? 'red' : rawState;
  }
  if (secondsLeft == null) return 'green';
  if (secondsLeft <= 0) return 'red';
  if (secondsLeft <= YELLOW_PREVIEW_SECONDS) return 'yellow';
  return 'green';
}
