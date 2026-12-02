import { useState } from 'react';
import { motion } from 'framer-motion';
import { useNavigate } from 'react-router-dom';
import { login, getSession } from '../utils/auth.js';

/**
 * Feature 6 — Login with roles
 * Demo accounts:  admin/admin123 · operator/operator123 · viewer/viewer123
 * admin+operator → full control panels, viewer → read-only dashboards.
 */
export default function Login() {
  const navigate = useNavigate();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [shaking, setShaking] = useState(false);

  if (getSession()) { navigate('/home'); }

  const submit = () => {
    const res = login(username, password);
    if (res.ok) { navigate('/home'); }
    else {
      setError(res.error);
      setShaking(true);
      setTimeout(() => setShaking(false), 500);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center px-6"
      style={{ background: 'var(--page-bg, #04040f)', fontFamily: "'Space Mono',monospace" }}>

      <motion.div
        initial={{ opacity: 0, y: 20, scale: 0.97 }}
        animate={{ opacity: 1, y: 0, scale: 1, x: shaking ? [0, -8, 8, -6, 6, 0] : 0 }}
        transition={{ duration: shaking ? 0.4 : 0.6, ease: [0.16, 1, 0.3, 1] }}
        className="relative z-10 w-full max-w-4xl rounded-2xl overflow-hidden flex flex-col md:flex-row"
        style={{
          background: 'var(--card-bg, rgba(8,8,24,0.8))',
          backdropFilter: 'blur(16px)',
          border: '1px solid rgba(255,255,255,0.08)',
          boxShadow: '0 8px 40px rgba(0,0,0,0.5), 0 0 60px rgba(0,80,255,0.08)',
        }}
      >
        {/* Left panel — branding */}
        <div className="relative flex flex-col justify-center items-center md:items-start w-full md:w-[42%] p-10 md:p-12"
          style={{
            background: 'linear-gradient(160deg, rgba(0,80,255,0.12), rgba(128,0,255,0.10))',
            borderRight: '1px solid rgba(255,255,255,0.06)',
          }}>
          <div className="w-16 h-16 rounded-xl flex items-center justify-center mb-6"
            style={{ background: 'linear-gradient(135deg,#0050ff,#8000ff)', boxShadow: '0 0 30px rgba(0,80,255,0.4)' }}>
            <svg width="30" height="30" viewBox="0 0 18 18" fill="none">
              <circle cx="9" cy="9" r="2.5" fill="white"/>
              <line x1="9" y1="0" x2="9" y2="6" stroke="white" strokeWidth="1.5" strokeLinecap="round"/>
              <line x1="9" y1="12" x2="9" y2="18" stroke="white" strokeWidth="1.5" strokeLinecap="round"/>
              <line x1="0" y1="9" x2="6" y2="9" stroke="white" strokeWidth="1.5" strokeLinecap="round"/>
              <line x1="12" y1="9" x2="18" y2="9" stroke="white" strokeWidth="1.5" strokeLinecap="round"/>
            </svg>
          </div>
          <span className="text-2xl font-black text-white text-center md:text-left" style={{ fontFamily: "'Orbitron',monospace" }}>URBAN EYE</span>
          <span className="text-xs font-mono text-gray-400 mt-2 text-center md:text-left">Command Center Access</span>
          <p className="hidden md:block text-xs font-mono text-gray-500 mt-8 leading-relaxed max-w-[240px]">
            AI-powered traffic intelligence. Sign in to monitor, optimize, and control your city's intersections in real time.
          </p>
        </div>

        {/* Right panel — form */}
        <div className="flex-1 p-8 md:p-12">
          {/* Fields */}
          <div className="flex flex-col gap-3.5 mb-5">
            <input
              value={username}
              onChange={e => { setUsername(e.target.value); setError(''); }}
              onKeyDown={e => e.key === 'Enter' && submit()}
              placeholder="username"
              className="w-full px-4 py-3.5 rounded-xl text-sm font-mono text-white outline-none transition-all"
              style={{ background: 'var(--chip-bg, rgba(255,255,255,0.03))', border: '1px solid rgba(255,255,255,0.08)' }}
              onFocus={e => e.target.style.borderColor = 'rgba(0,245,255,0.4)'}
              onBlur={e => e.target.style.borderColor = 'var(--line, rgba(255,255,255,0.07))'}
            />
            <input
              type="password"
              value={password}
              onChange={e => { setPassword(e.target.value); setError(''); }}
              onKeyDown={e => e.key === 'Enter' && submit()}
              placeholder="password"
              className="w-full px-4 py-3.5 rounded-xl text-sm font-mono text-white outline-none transition-all"
              style={{ background: 'var(--chip-bg, rgba(255,255,255,0.03))', border: '1px solid rgba(255,255,255,0.08)' }}
              onFocus={e => e.target.style.borderColor = 'rgba(0,245,255,0.4)'}
              onBlur={e => e.target.style.borderColor = 'var(--line, rgba(255,255,255,0.07))'}
            />
          </div>

          {error && (
            <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }}
              className="text-xs font-mono text-red-400 text-center mb-3">✕ {error}</motion.div>
          )}

          <motion.button
            whileHover={{ scale: 1.02 }} whileTap={{ scale: 0.97 }}
            onClick={submit}
            className="w-full py-3.5 rounded-xl text-sm font-bold font-mono text-white mb-5"
            style={{ background: 'linear-gradient(135deg,#0050ff,#8000ff)', boxShadow: '0 0 25px rgba(0,80,255,0.3)' }}>
            ACCESS SYSTEM →
          </motion.button>

          <div className="text-center text-xs font-mono text-gray-600 mb-5">
            New area operator?{' '}
            <button onClick={() => navigate('/register')} className="text-cyan-400 hover:text-cyan-300">Register</button>
          </div>

          {/* Demo accounts hint */}
          <div className="rounded-xl p-4 text-xs font-mono grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1.5"
            style={{ background: 'var(--chip-bg, rgba(255,255,255,0.03))', border: '1px solid rgba(255,255,255,0.05)' }}>
            <div className="text-gray-600 col-span-full mb-0.5">Demo accounts:</div>
            <div className="text-gray-500">hq / hq123 <span className="text-gray-700">— MAIN CENTER, all areas</span></div>
            <div className="text-gray-500">admin / admin123 <span className="text-gray-700">— full control</span></div>
            <div className="text-gray-500">operator / operator123 <span className="text-gray-700">— monitor + override</span></div>
            <div className="text-gray-500">viewer / viewer123 <span className="text-gray-700">— read only</span></div>
          </div>
        </div>
      </motion.div>
    </div>
  );
}