/**
 * URBAN EYE — shared graph color palette (Live Analytics + Live SDG pages)
 *
 * Both pages' charts (recharts <Line>/<Area>/<Bar>/gradient stops) render
 * these same neon accents directly as SVG attribute strings (stroke="...",
 * fill="...", stopColor="..."), so they can't pick up the app's usual
 * `var(--t-XXXXXX)` CSS-custom-property theme remap the way plain text/
 * background colors elsewhere do — some of them (LANE_COLORS in particular)
 * also get a hex alpha suffix appended as a plain string (`${color}33`),
 * which only works with a real hex literal, not a var() expression.
 *
 * So instead this mirrors the same "dark default, muted/darker Feldera
 * light-mode variant" pattern index.css uses for --t-* tokens, just as a
 * plain JS lookup keyed by the current theme — same darkened hexes as their
 * --t-* counterparts where one already exists, so a chart line and a text
 * accent using "the same color" still visually match in both themes.
 */
export function getGraphPalette(theme) {
  if (theme === 'feldera') {
    return {
      cyan: '#1d40ba',        // was #00f5ff — matches --t-00f5ff
      green: '#0c6e3b',       // was #00ff88 — matches --t-00ff88
      yellow: '#865d00',      // was #ffcc00 — matches --t-ffcc00
      purple: '#572eba',      // was #c040ff — matches --t-c040ff
      red: '#ad2a19',         // was #ff4444 / #ff4466 — matches --t-ff4444
      orange: '#865d00',      // was #ffaa00 — matches --t-ffaa00
      blueGradEnd: '#142f8c', // was #0040ff — darker end-stop for the same blue gradient
      purpleGradEnd: '#3f2090', // was #4000cc — darker end-stop for the same purple gradient
      laneColors: ['#1d40ba', '#0c6e3b', '#865d00', '#572eba'],
    };
  }
  return {
    cyan: '#00f5ff',
    green: '#00ff88',
    yellow: '#ffcc00',
    purple: '#c040ff',
    red: '#ff4466',
    orange: '#ffaa00',
    blueGradEnd: '#0040ff',
    purpleGradEnd: '#4000cc',
    laneColors: ['#00f5ff', '#00ff88', '#ffcc00', '#c040ff'],
  };
}
