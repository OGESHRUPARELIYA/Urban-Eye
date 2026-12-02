import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import Landing   from './pages/Landing.jsx';
import { lazy, Suspense } from 'react';

// Every page except Landing (the entry page) is loaded on demand, so the
// first visit only downloads Landing's code — not the map (Leaflet), the
// charts (Recharts) or any of the dashboard pages until they're opened.
const Login     = lazy(() => import('./pages/Login.jsx'));
const Register  = lazy(() => import('./pages/Register.jsx'));
const Home      = lazy(() => import('./pages/Home.jsx'));

// Simulation page set — forced local demo data, never touches the backend.
const SimOverview  = lazy(() => import('./pages/sim/Overview.jsx'));
const SimMonitor   = lazy(() => import('./pages/sim/Monitor.jsx'));
const SimAnalytics = lazy(() => import('./pages/sim/Analytics.jsx'));
const SimCityMap   = lazy(() => import('./pages/sim/CityMap.jsx'));
const SimCenters   = lazy(() => import('./pages/sim/Centers.jsx'));
const SimSustainability = lazy(() => import('./pages/sim/Sustainability.jsx'));

// Live page set — forced real backend feed, never fakes data.
const LiveOverview  = lazy(() => import('./pages/live/Overview.jsx'));
const LiveMonitor   = lazy(() => import('./pages/live/Monitor.jsx'));
const LiveAnalytics = lazy(() => import('./pages/live/Analytics.jsx'));
const LiveCityMap   = lazy(() => import('./pages/live/CityMap.jsx'));
const LiveCenters   = lazy(() => import('./pages/live/Centers.jsx'));
const LiveHelmet    = lazy(() => import('./pages/live/Helmet.jsx'));
const LiveSustainability = lazy(() => import('./pages/live/Sustainability.jsx'));

import { getSession, hasSeenLanding } from './utils/auth.js';
import ThemeToggle from './components/ui/ThemeToggle.jsx';
import { getTheme, restoreTheme } from './theme.js';

restoreTheme(getTheme()); // restore saved theme on load — no animation

function Protected({ children }) {
  // Fresh browser session (new tab/window, or first load) and the user
  // landed directly on a protected route (e.g. a bookmarked /home link)
  // without passing through Landing yet — send them to Landing first,
  // even if they're already logged in.
  if (!hasSeenLanding()) return <Navigate to="/" replace />;
  return getSession() ? children : <Navigate to="/login" replace />;
}

export default function App() {
  return (
    <BrowserRouter>
      {/* Blank page-colored fallback for the split-second a page's code is
          loading, so there's no white flash between pages. */}
      <Suspense fallback={<div className="min-h-screen" style={{ background: 'var(--page-bg, #04040f)' }} />}>
      <Routes>
        <Route path="/"          element={<Landing />} />
        <Route path="/login"     element={<Login />} />
        <Route path="/register"  element={<Register />} />

        {/* Home — the shared mode switcher (Live vs Simulation) */}
        <Route path="/home"      element={<Protected><Home /></Protected>} />

        {/* Simulation mode — its own copy of every page, forced local demo data */}
        <Route path="/sim/overview"  element={<Protected><SimOverview /></Protected>} />
        <Route path="/sim/monitor"   element={<Protected><SimMonitor /></Protected>} />
        <Route path="/sim/map"       element={<Protected><SimCityMap /></Protected>} />
        <Route path="/sim/centers"   element={<Protected><SimCenters /></Protected>} />
        <Route path="/sim/sdg"       element={<Protected><SimSustainability /></Protected>} />
        <Route path="/sim/analytics" element={<Protected><SimAnalytics /></Protected>} />

        {/* Live mode — its own copy of every page, forced real backend feed */}
        <Route path="/live/overview"  element={<Protected><LiveOverview /></Protected>} />
        <Route path="/live/monitor"   element={<Protected><LiveMonitor /></Protected>} />
        <Route path="/live/map"       element={<Protected><LiveCityMap /></Protected>} />
        <Route path="/live/centers"   element={<Protected><LiveCenters /></Protected>} />
        <Route path="/live/helmet"    element={<Protected><LiveHelmet /></Protected>} />
        <Route path="/live/sdg"       element={<Protected><LiveSustainability /></Protected>} />
        <Route path="/live/analytics" element={<Protected><LiveAnalytics /></Protected>} />

        <Route path="*"          element={<Navigate to="/" replace />} />
      </Routes>
      </Suspense>
      <ThemeToggle />
    </BrowserRouter>
  );
}
