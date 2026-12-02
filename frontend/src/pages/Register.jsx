import { useState } from 'react';
import { motion } from 'framer-motion';
import { useNavigate } from 'react-router-dom';
import { register } from '../utils/auth.js';
import { CENTERS } from '../config.js';
import Icon from '../components/ui/Icon.jsx';

export default function Register() {
  const navigate = useNavigate();
  const [form, setForm] = useState({ username: '', password: '', confirm: '', role: 'operator', center: 'node1' });
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);

  const set = (k) => (e) => { setForm({ ...form, [k]: e.target.value }); setError(''); };

  const submit = () => {
    if (form.password !== form.confirm) { setError('Passwords do not match'); return; }
    const res = register(form.username, form.password, form.role, form.center);
    if (!res.ok) { setError(res.error); return; }
    setDone(true);
    setTimeout(() => navigate('/login'), 1500);
  };

  const inputStyle = {
    background: 'var(--chip-bg, rgba(255,255,255,0.03))',
    border: '1px solid rgba(255,255,255,0.08)',
  };

  return (
    <div className="min-h-screen flex items-center justify-center px-6"
      style={{ background: 'var(--page-bg, #04040f)', fontFamily: "'Space Mono',monospace" }}>
      <style>{`select option { background: #0a0a20; color: #ccd; }`}</style>

      <div className="fixed inset-0 pointer-events-none overflow-hidden">
        <div className="absolute w-96 h-96 rounded-full blur-3xl opacity-10" style={{ background: '#0040ff', top: '10%', left: '15%' }} />
        <div className="absolute w-80 h-80 rounded-full blur-3xl opacity-10" style={{ background: '#8000ff', bottom: '10%', right: '15%' }} />
      </div>

      <motion.div
        initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }}
        className="relative z-10 w-full max-w-sm rounded-2xl p-8"
        style={{
          background: 'var(--card-bg, rgba(8,8,24,0.8))', backdropFilter: 'blur(16px)',
          border: '1px solid rgba(255,255,255,0.08)',
          boxShadow: '0 8px 40px rgba(0,0,0,0.5), 0 0 60px rgba(0,80,255,0.08)',
        }}
      >
        <div className="flex flex-col items-center mb-6">
          <span className="text-xl font-black text-white" style={{ fontFamily: "'Orbitron',monospace" }}>URBAN EYE</span>
          <span className="text-xs font-mono text-gray-600 mt-1">Register — Area Access</span>
        </div>

        {done ? (
          <motion.div initial={{ scale: 0.9, opacity: 0 }} animate={{ scale: 1, opacity: 1 }}
            className="text-center py-8">
            <div className="text-3xl mb-3"><Icon emoji="✅" /></div>
            <div className="text-sm font-mono text-green-400">Account created!</div>
            <div className="text-xs font-mono text-gray-600 mt-1">Redirecting to login…</div>
          </motion.div>
        ) : (
          <>
            <div className="flex flex-col gap-3 mb-4">
              <input value={form.username} onChange={set('username')} placeholder="username"
                className="w-full px-4 py-2.5 rounded-xl text-sm font-mono text-white outline-none" style={inputStyle} />
              <input type="password" value={form.password} onChange={set('password')} placeholder="password (min 6 chars)"
                className="w-full px-4 py-2.5 rounded-xl text-sm font-mono text-white outline-none" style={inputStyle} />
              <input type="password" value={form.confirm} onChange={set('confirm')} placeholder="confirm password"
                className="w-full px-4 py-2.5 rounded-xl text-sm font-mono text-white outline-none" style={inputStyle} />

              <div>
                <div className="text-xs font-mono text-gray-600 mb-1.5">Role</div>
                <div className="grid grid-cols-2 gap-1.5">
                  {['operator', 'viewer'].map(r => (
                    <button key={r} onClick={() => setForm({ ...form, role: r })}
                      className="py-2 rounded-lg text-xs font-mono font-bold"
                      style={{
                        background: form.role === r ? 'rgba(0,245,255,0.1)' : 'var(--chip-bg, rgba(255,255,255,0.03))',
                        border: `1px solid ${form.role === r ? 'rgba(0,245,255,0.35)' : 'var(--line, rgba(255,255,255,0.07))'}`,
                        color: form.role === r ? 'var(--t-00f5ff, #00f5ff)' : 'var(--t-667, #667)',
                      }}>
                      {r.toUpperCase()}
                    </button>
                  ))}
                </div>
                <div className="text-xs font-mono text-gray-700 mt-1" style={{ fontSize: '9px' }}>
                  admin & HQ accounts are provisioned by the main center only
                </div>
              </div>

              <div>
                <div className="text-xs font-mono text-gray-600 mb-1.5">Urban Eye Center (area)</div>
                <select value={form.center} onChange={set('center')}
                  className="w-full px-3 py-2.5 rounded-xl text-sm font-mono text-white outline-none"
                  style={inputStyle}>
                  {CENTERS.map(c => (
                    <option key={c.id} value={c.id}>{c.name} — {c.area}</option>
                  ))}
                </select>
              </div>
            </div>

            {error && <div className="text-xs font-mono text-red-400 text-center mb-3">✕ {error}</div>}

            <motion.button whileHover={{ scale: 1.02 }} whileTap={{ scale: 0.97 }} onClick={submit}
              className="w-full py-3 rounded-xl text-sm font-bold font-mono text-white mb-4"
              style={{ background: 'linear-gradient(135deg,#0050ff,#8000ff)', boxShadow: '0 0 25px rgba(0,80,255,0.3)' }}>
              CREATE ACCOUNT →
            </motion.button>

            <div className="text-center text-xs font-mono text-gray-600">
              Already have access?{' '}
              <button onClick={() => navigate('/login')} className="text-cyan-400 hover:text-cyan-300">Login</button>
            </div>
          </>
        )}
      </motion.div>
    </div>
  );
}