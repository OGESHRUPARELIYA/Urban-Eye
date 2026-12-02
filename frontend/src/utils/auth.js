// URBAN EYE — auth with registration + area-wise centers
// Predefined accounts:
//   hq / hq123            → MAIN CENTER: monitors ALL Urban Eye centers
//   admin / admin123      → center admin (node1)
//   operator / operator123→ center operator (node1)
//   viewer / viewer123    → read-only (node1)
// Registered accounts are stored in localStorage (demo; swap for real DB later).

const DEFAULT_USERS = {
  hq:       { password: 'hq123',       role: 'hq',       center: 'all',   name: 'HQ Command' },
  admin:    { password: 'admin123',    role: 'admin',    center: 'node1', name: 'Administrator' },
  operator: { password: 'operator123', role: 'operator', center: 'node1', name: 'Traffic Operator' },
  viewer:   { password: 'viewer123',   role: 'viewer',   center: 'node1', name: 'Viewer' },
};

function registeredUsers() {
  try { return JSON.parse(localStorage.getItem('urbaneye_users')) || {}; }
  catch { return {}; }
}

export function register(username, password, role, center) {
  const u = username?.toLowerCase()?.trim();
  if (!u || u.length < 3) return { ok: false, error: 'Username must be at least 3 characters' };
  if (!password || password.length < 6) return { ok: false, error: 'Password must be at least 6 characters' };
  if (DEFAULT_USERS[u] || registeredUsers()[u]) return { ok: false, error: 'Username already taken' };
  if (!['operator', 'viewer'].includes(role)) return { ok: false, error: 'Role must be operator or viewer' };

  const users = registeredUsers();
  users[u] = { password, role, center, name: username.trim() };
  localStorage.setItem('urbaneye_users', JSON.stringify(users));
  return { ok: true };
}

export function login(username, password) {
  const u = username?.toLowerCase()?.trim();
  const all = { ...DEFAULT_USERS, ...registeredUsers() };
  const rec = all[u];
  if (rec && rec.password === password) {
    const session = { username: u, role: rec.role, center: rec.center, name: rec.name, at: Date.now() };
    localStorage.setItem('urbaneye_session', JSON.stringify(session));
    // active center: HQ starts on node1 but can switch; others locked to their center
    localStorage.setItem('urbaneye_active_center', rec.center === 'all' ? 'node1' : rec.center);
    return { ok: true, session };
  }
  return { ok: false, error: 'Invalid username or password' };
}

export function getSession() {
  try { return JSON.parse(localStorage.getItem('urbaneye_session')); }
  catch { return null; }
}

export function logout() {
  localStorage.removeItem('urbaneye_session');
  localStorage.removeItem('urbaneye_active_center');
}

// Tracks whether the Landing page has been shown yet in this browser tab
// session. Uses sessionStorage (not localStorage) on purpose: it resets on
// every new tab/window/browser open, but doesn't re-trigger on every
// in-app navigation — so a logged-in user opening a bookmarked /home link
// gets bounced to Landing first, but clicking around the app afterward
// works normally without bouncing back each time.
const LANDING_SEEN_KEY = 'urbaneye_landing_seen';

export function hasSeenLanding() {
  return sessionStorage.getItem(LANDING_SEEN_KEY) === '1';
}
export function markLandingSeen() {
  sessionStorage.setItem(LANDING_SEEN_KEY, '1');
}

export const canControl = (s) => s && ['admin', 'operator', 'hq'].includes(s.role);
export const isHQ = (s) => s && s.role === 'hq';

// which center's data this user is viewing right now
export function getActiveCenter() {
  return localStorage.getItem('urbaneye_active_center') || getSession()?.center || 'node1';
}
export function setActiveCenter(cid) {
  localStorage.setItem('urbaneye_active_center', cid);
}