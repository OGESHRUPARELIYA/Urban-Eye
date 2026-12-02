/**
 * Monochrome line-icon set used everywhere the UI previously showed emoji.
 *
 * Every icon is a 24×24 stroke drawing in `currentColor`, so it always takes
 * the color of the text around it (and therefore follows the dark/light
 * theme for free). Sized in `em` by default so an icon dropped into a line
 * of text matches that text's font size.
 *
 * Data strings coming out of hooks (event-log messages, vehicle labels,
 * weather metadata…) still carry the original emoji characters as stable
 * keys — <EmojiText> swaps those characters for these icons at render time,
 * and emojiSvg() does the same for raw HTML strings (Leaflet map markers).
 */

const P = {
  car: '<path d="M5 17H3v-5l2.5-5h10l3.5 5h2v5h-2"/><path d="M3 12h18M9.5 17h5"/><circle cx="7.5" cy="17" r="2"/><circle cx="16.5" cy="17" r="2"/>',
  police: '<path d="M5 17H3v-5l2.5-5h10l3.5 5h2v5h-2"/><path d="M3 12h18M9.5 17h5M10 3.5h4M12 3.5V7"/><circle cx="7.5" cy="17" r="2"/><circle cx="16.5" cy="17" r="2"/>',
  ambulance: '<path d="M3 17V6h11v11"/><path d="M14 9.5h4l3 4V17h-1"/><path d="M9 17h6M8.5 8.5v5M6 11h5"/><circle cx="7" cy="17" r="2"/><circle cx="17" cy="17" r="2"/>',
  fireTruck: '<path d="M3 17V10h11v7"/><path d="M14 11.5h3.5l3.5 3.5V17h-1"/><path d="M9 17h6M3 7l10-3M6 6.2V10M10 5v5"/><circle cx="7" cy="17" r="2"/><circle cx="17" cy="17" r="2"/>',
  truck: '<path d="M14 17V6H3v11h1"/><path d="M14 9h4l3 4v4h-1"/><path d="M8.5 17h6"/><circle cx="6.5" cy="17" r="2"/><circle cx="17.5" cy="17" r="2"/>',
  bus: '<rect x="4" y="3" width="16" height="14" rx="2"/><path d="M4 10h16M7 17v3M17 17v3M8 13.5h.01M16 13.5h.01"/>',
  motorbike: '<circle cx="5" cy="17" r="3"/><circle cx="19" cy="17" r="3"/><path d="M5 17l4-6h5l5 6M13 11l-2-4h3"/>',
  bicycle: '<circle cx="6" cy="17" r="3.5"/><circle cx="18" cy="17" r="3.5"/><path d="M6 17l4-8h5l3 8M12 17l3-8M10 9L9 6H7"/>',
  siren: '<path d="M7 18v-6a5 5 0 0 1 10 0v6"/><path d="M5 18h14v3H5zM12 2v2M4.2 5.2l1.4 1.4M19.8 5.2l-1.4 1.4"/>',
  checkCircle: '<circle cx="12" cy="12" r="9"/><path d="M8 12.5l2.5 2.5L16 9.5"/>',
  wave: '<path d="M2 9c2.5-2.5 4.5-2.5 7 0s4.5 2.5 7 0 4-2 6-.5M2 15c2.5-2.5 4.5-2.5 7 0s4.5 2.5 7 0 4-2 6-.5"/>',
  fuel: '<path d="M4 21V5a2 2 0 0 1 2-2h6a2 2 0 0 1 2 2v16M3 21h12M4 10h10"/><path d="M14 8h2a2 2 0 0 1 2 2v6a1.5 1.5 0 0 0 3 0V9l-3-3"/>',
  camera: '<path d="M3 8a2 2 0 0 1 2-2h2l1.5-2h7L17 6h2a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><circle cx="12" cy="13" r="3.5"/>',
  video: '<rect x="2" y="6" width="14" height="12" rx="2"/><path d="M16 10.5l6-3.5v10l-6-3.5"/>',
  satellite: '<path d="M3.5 9.5l3-3 3 3-3 3zM14.5 20.5l-3-3 3-3 3 3zM9.5 9.5l5 5M15 3a6 6 0 0 1 6 6M15 6.5A2.5 2.5 0 0 1 17.5 9"/>',
  antenna: '<path d="M12 12v9M8 21h8"/><circle cx="12" cy="10" r="2"/><path d="M8.5 6.5a5 5 0 0 0 0 7M15.5 6.5a5 5 0 0 1 0 7M5.6 3.6a9 9 0 0 0 0 12.8M18.4 3.6a9 9 0 0 1 0 12.8"/>',
  pin: '<path d="M12 21s-7-6.2-7-11.5a7 7 0 0 1 14 0C19 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/>',
  signal: '<path d="M4 20v-3M9 20v-7M14 20V9M19 20V4"/>',
  bolt: '<path d="M13 2L4 14h7l-1 8 9-12h-7z"/>',
  timer: '<circle cx="12" cy="13" r="8"/><path d="M12 9v4l2.5 2M9 2h6"/>',
  trafficLight: '<rect x="7" y="2" width="10" height="20" rx="3"/><circle cx="12" cy="7" r="1.6"/><circle cx="12" cy="12" r="1.6"/><circle cx="12" cy="17" r="1.6"/>',
  alert: '<path d="M12 3L2 20h20z"/><path d="M12 10v4M12 17h.01"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
  moon: '<path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z"/>',
  cloud: '<path d="M7 18h10a4 4 0 0 0 .5-7.97A6 6 0 0 0 6 10.5 3.75 3.75 0 0 0 7 18z"/>',
  cloudSun: '<path d="M8 3v1.5M3 8h1.5M4.5 4.5l1 1M12.5 6.5A4 4 0 0 0 5 9"/><path d="M9 20h8a3.5 3.5 0 0 0 .4-7A5 5 0 0 0 8 13a3.5 3.5 0 0 0 1 7z"/>',
  fog: '<path d="M4 8h16M2 12h20M5 16h14M8 20h8"/>',
  rain: '<path d="M7 14h10a4 4 0 0 0 .5-7.97A6 6 0 0 0 6 6.5 3.75 3.75 0 0 0 7 14z"/><path d="M8 17l-1 3M12 17l-1 3M16 17l-1 3"/>',
  storm: '<path d="M7 14h10a4 4 0 0 0 .5-7.97A6 6 0 0 0 6 6.5 3.75 3.75 0 0 0 7 14z"/><path d="M12.5 15l-2 3.5h3.5L12 22"/>',
  snow: '<path d="M7 14h10a4 4 0 0 0 .5-7.97A6 6 0 0 0 6 6.5 3.75 3.75 0 0 0 7 14z"/><path d="M8 18h.01M12 18h.01M16 18h.01M10 21h.01M14 21h.01"/>',
  thermometer: '<path d="M14 14.8V4a2 2 0 0 0-4 0v10.8a4 4 0 1 0 4 0z"/><path d="M12 9v6"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
  monitor: '<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/>',
  repeat: '<path d="M17 2l3 3-3 3"/><path d="M4 11V9a4 4 0 0 1 4-4h12"/><path d="M7 22l-3-3 3-3"/><path d="M20 13v2a4 4 0 0 1-4 4H4"/>',
  flame: '<path d="M12 22a7 7 0 0 0 7-7c0-4-3-6-4-10-2 2-3 4-3 6-1-1-2-2-2-4-2 2-5 5-5 8a7 7 0 0 0 7 7z"/>',
  shield: '<path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z"/>',
  map: '<path d="M9 4L3 6v14l6-2 6 2 6-2V4l-6 2z"/><path d="M9 4v14M15 6v14"/>',
  globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/>',
  wind: '<path d="M3 8h11a3 3 0 1 0-3-3M3 12h16a3 3 0 1 1-3 3M3 16h8"/>',
  tree: '<path d="M12 22v-5"/><path d="M12 3l6 8h-3l4 6H5l4-6H6z"/>',
  helmet: '<path d="M4 15a8 8 0 0 1 16 0v1H4z"/><path d="M3 19h18M12 7v4"/>',
  chip: '<rect x="6" y="6" width="12" height="12" rx="2"/><rect x="9.5" y="9.5" width="5" height="5"/><path d="M9 2v3M15 2v3M9 19v3M15 19v3M2 9h3M2 15h3M19 9h3M19 15h3"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
};

// Emoji character → icon name. Variation selectors (U+FE0F) are stripped
// before lookup, so '☀️' and '☀' both resolve.
const EMOJI = {
  '🚗': 'car', '🚓': 'police', '🚑': 'ambulance', '🚒': 'fireTruck', '🚚': 'truck',
  '🚌': 'bus', '🏍': 'motorbike', '🚲': 'bicycle', '🚨': 'siren', '✅': 'checkCircle',
  '🌊': 'wave', '⛽': 'fuel', '📷': 'camera', '📹': 'video', '🛰': 'satellite',
  '📡': 'antenna', '📍': 'pin', '📶': 'signal', '⚡': 'bolt', '⏱': 'timer',
  '🚦': 'trafficLight', '🟡': 'trafficLight', '⚠': 'alert', '☀': 'sun', '🌙': 'moon',
  '☁': 'cloud', '🌤': 'cloudSun', '⛅': 'cloudSun', '🌫': 'fog', '🌦': 'rain',
  '🌧': 'rain', '⛈': 'storm', '🌨': 'snow', '❄': 'snow', '🌡': 'thermometer',
  '👤': 'user', '🖥': 'monitor', '🔁': 'repeat', '🔥': 'flame', '🛡': 'shield',
  '🗺': 'map', '🌍': 'globe', '💨': 'wind', '🌳': 'tree', '🪖': 'helmet',
  '🧠': 'chip', '✚': 'plus',
};

const EMOJI_RE = /(\p{Extended_Pictographic}️?|✚)/u;
const EMOJI_SPLIT_RE = /(\p{Extended_Pictographic}️?|✚)/gu;

const nameFor = (emoji) => EMOJI[String(emoji).replace(/️/g, '')];

export default function Icon({ name, emoji, size = '1.1em', strokeWidth = 1.8, className = '', style, title }) {
  const key = name || nameFor(emoji);
  const body = P[key];
  if (!body) return null;
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={`inline-block shrink-0 ${className}`}
      style={{ verticalAlign: '-0.18em', ...style }}
      aria-hidden={title ? undefined : true}
      role={title ? 'img' : undefined}
      dangerouslySetInnerHTML={{ __html: (title ? `<title>${title}</title>` : '') + body }}
    />
  );
}

/** Renders a string, swapping any emoji characters for <Icon>s. */
export function EmojiText({ text, size, className }) {
  if (text == null || text === false) return null;
  const str = String(text);
  if (!EMOJI_RE.test(str)) return str;
  const parts = str.split(EMOJI_SPLIT_RE);
  return (
    <>
      {parts.map((part, i) => {
        if (i % 2 === 1) {
          return nameFor(part) ? <Icon key={i} emoji={part} size={size} className={className} /> : null;
        }
        return part;
      })}
    </>
  );
}

/** Raw SVG markup for an emoji — for HTML strings (Leaflet divIcons). */
export function emojiSvg(emoji, size = 14, color = 'currentColor') {
  const body = P[nameFor(emoji)];
  if (!body) return '';
  return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="${color}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="display:block">${body}</svg>`;
}
