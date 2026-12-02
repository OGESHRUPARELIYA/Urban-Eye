// URBAN EYE — central config

// CARTO now requires a free API key for its basemap tiles (previously
// anonymous). Get one in ~1 min, no account needed: https://carto.com/basemaps/apikey
// then put it in frontend/.env as VITE_CARTO_API_KEY=your_key_here.
// Without it, tiles still load but are watermarked "API KEY REQUIRED".
export const CARTO_API_KEY = import.meta.env.VITE_CARTO_API_KEY || '';

export const API_BASE = import.meta.env.VITE_BACKEND_HTTP || 'http://localhost:8000';
export const WS_URL   = import.meta.env.VITE_BACKEND_WS   || 'ws://localhost:8000/ws/traffic';

// Live Mode's real-video detection API (backend/Source Code/backend/app.py)
// — a separate FastAPI process from the sim-mode engine above, on its own
// port (8001) so the two backends can run side by side.
export const DETECTION_API_BASE = import.meta.env.VITE_DETECTION_API_HTTP || 'http://localhost:8001';
export const DETECTION_WS_BASE  = import.meta.env.VITE_DETECTION_API_WS   || 'ws://localhost:8001';

// Urban Eye Node-1 — Vadodara (update with exact junction later)
export const NODE_LOCATION = { lat: 22.3072, lng: 73.1812, name: 'Node - 1' };

// Emergency stations per vehicle type (approx Vadodara coords — adjust later)
export const STATIONS = {
  ambulance: [
    { id: 'ssg',      name: 'SSG Hospital',                  lat: 22.3039, lng: 73.1893 },
    { id: 'bhailal',  name: 'Bhailal Amin General Hospital',  lat: 22.3395, lng: 73.1650 },
    { id: 'sterling', name: 'Sterling Hospital',              lat: 22.3252, lng: 73.1636 },
  ],
  fire: [
    { id: 'dandia',    name: 'Dandia Bazaar Fire Station', lat: 22.3000, lng: 73.2000 },
    { id: 'makarpura', name: 'Makarpura Fire Station',     lat: 22.2620, lng: 73.1880 },
    { id: 'panigate',  name: 'Panigate Fire Station',      lat: 22.3050, lng: 73.2210 },
  ],
  police: [
    { id: 'sayajigunj', name: 'Sayajigunj Police Station', lat: 22.3100, lng: 73.1900 },
    { id: 'raopura',    name: 'Raopura Police Station',    lat: 22.2990, lng: 73.2030 },
    { id: 'gorwa',      name: 'Gorwa Police Station',      lat: 22.3330, lng: 73.1550 },
  ],
};

// flat list for lookups
export const ALL_STATIONS = [...STATIONS.ambulance, ...STATIONS.fire, ...STATIONS.police];

// Urban Eye centers (must match backend CENTERS)
export const CENTERS = [
  { id: 'node1', name: 'Akota Junction',     area: 'Akota' },
  { id: 'node2', name: 'Alkapuri Circle',    area: 'Alkapuri' },
  { id: 'node3', name: 'Makarpura Crossing', area: 'Makarpura' },
  { id: 'node4', name: 'Fatehgunj Junction', area: 'Fatehgunj' },
];

// Junction coordinates for the city map (approx Vadodara — adjust later)
export const CENTER_LOCATIONS = {
  node1: { lat: 22.2960, lng: 73.1650 },
  node2: { lat: 22.3110, lng: 73.1710 },
  node3: { lat: 22.2620, lng: 73.1880 },
  node4: { lat: 22.3260, lng: 73.1900 },
};

// Green wave route presets (travel order through junctions)
export const WAVE_PRESETS = [
  { id: 'sn', label: 'Makarpura → Akota → Alkapuri → Fatehgunj', route: ['node3','node1','node2','node4'], lanes: [1,1,1,1] },
  { id: 'ne', label: 'Akota → Alkapuri → Fatehgunj',             route: ['node1','node2','node4'],        lanes: [1,1,1] },
  { id: 'rev', label: 'Fatehgunj → Alkapuri → Akota',            route: ['node4','node2','node1'],        lanes: [0,0,0] },
];

// POST helper — automatically targets the active center
export const post = (path) => {
  const cid = localStorage.getItem('urbaneye_active_center') || 'node1';
  const sep = path.includes('?') ? '&' : '?';
  return fetch(`${API_BASE}${path}${sep}center=${cid}`, { method: 'POST' }).then(r => r.json());
};