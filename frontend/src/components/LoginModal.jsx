import { useState } from 'react';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { login } from '../utils/auth.js';
import { useTheme } from '../theme.js';
import { EmojiText } from './ui/Icon.jsx';

/**
 * Login as an on-page popup (used by Landing instead of a separate /login route).
 * Dims the page behind it and renders the horizontal login card centered on screen.
 */
export default function LoginModal({ open, onClose, onSuccess, onRegister }) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [shaking, setShaking] = useState(false);
  const [theme] = useTheme();

  const submit = () => {
    const res = login(username, password);
    if (res.ok) { onSuccess?.(res.session); }
    else {
      setError(res.error);
      setShaking(true);
      setTimeout(() => setShaking(false), 500);
    }
  };

  // Portaled straight to <body> instead of rendering inline in Landing's
  // tree. Landing has several framer-motion elements upstream (nav, CTA,
  // the scroll-driven background) that set inline transform/opacity and
  // can create their own stacking contexts — a nested `fixed` modal is at
  // the mercy of whatever context it happens to land in there, so a plain
  // z-index bump isn't reliable. Mounting at the document root sidesteps
  // that entirely: the modal always stacks in the top-level context, above
  // every page element including the theme toggle.
  return createPortal(
    <AnimatePresence>
      {open && (
        <motion.div
          key="backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.3, ease: 'easeOut' }}
          onMouseDown={(e) => { if (e.target === e.currentTarget) onClose?.(); }}
          className="fixed inset-0 flex items-center justify-center px-6"
          style={{
            zIndex: 100,
            // Light mode: a soft warm-ink dim instead of near-black — a
            // heavy black scrim behind a cream page reads as a harsh,
            // separate overlay rather than a dimmed version of the page
            // itself. Dark mode's near-black scrim is unchanged, since it
            // already sits naturally on the near-black page.
            background: theme === 'feldera' ? 'rgba(38,34,25,0.28)' : 'rgba(2,2,10,0.75)',
            backdropFilter: 'blur(6px)',
          }}
        >
          <motion.div
            key="card"
            // Spring-based entrance instead of a fixed-duration tween — a
            // real spring settles with a natural, slightly organic ease
            // rather than following a flat curve, which is what actually
            // reads as "smooth" rather than mechanical. Kept critically
            // damped (no visible overshoot/bounce) so it settles cleanly
            // instead of wobbling. Closing uses a quick plain tween instead
            // — dismissing something should feel snappy, not lingering.
            initial={{ opacity: 0, y: 36, scale: 0.92 }}
            animate={{
              opacity: 1,
              y: 0,
              scale: 1,
              x: shaking ? [0, -8, 8, -6, 6, 0] : 0,
              transition: shaking
                ? { x: { duration: 0.4, ease: 'easeInOut' } }
                : { type: 'spring', stiffness: 280, damping: 28, mass: 0.9 },
            }}
            exit={{ opacity: 0, y: 16, scale: 0.96, transition: { duration: 0.2, ease: 'easeIn' } }}
            onMouseDown={(e) => e.stopPropagation()}
            className="relative w-full max-w-4xl rounded-2xl overflow-hidden flex flex-col md:flex-row"
            style={{
              // Light mode: use the exact same solid color as the landing
              // page's own background (--page-bg: #EDEAE1), not the
              // translucent --card-bg token — so the popup reads as an
              // extension of the page itself rather than a distinct
              // "card" color. Dark mode keeps the original translucent
              // --card-bg glass look, unchanged.
              background: theme === 'feldera' ? '#EDEAE1' : 'var(--card-bg, rgba(10,10,28,0.96))',
              backdropFilter: 'blur(20px)',
              // Light mode: swap the white 8%-opacity border (invisible on
              // a cream background) for the same soft-ink border the rest
              // of the light theme's glass panels use (--landing-glass-border),
              // and replace the heavy black + neon-blue shadow with that
              // theme's own soft ink shadow (--landing-glass-shadow /
              // --card-shadow anatomy) — a faint warm drop shadow instead
              // of a black halo, so the popup reads as part of the site's
              // existing card language rather than a floating dark box.
              // Dark mode keeps its original border/shadow untouched.
              border: theme === 'feldera' ? '1px solid rgba(30,34,48,0.10)' : '1px solid rgba(255,255,255,0.08)',
              boxShadow: theme === 'feldera'
                ? 'inset 0 1px 0 rgba(255,255,255,0.6), 0 12px 40px rgba(30,34,48,0.12), 0 2px 8px rgba(30,34,48,0.06)'
                : '0 20px 70px rgba(0,0,0,0.6), 0 0 90px rgba(0,80,255,0.12)',
            }}
          >

            {/* Close */}
            <button
              onClick={onClose}
              className="login-modal-close absolute top-5 right-5 z-20 w-9 h-9 rounded-full flex items-center justify-center text-gray-200 hover:text-white transition-colors"
              style={{ background: 'rgba(255,255,255,0.10)', border: '1px solid rgba(255,255,255,0.14)' }}
            >
              ✕
            </button>

            {/* Left panel — branding */}
            <div className="relative flex flex-col justify-start items-center w-full md:w-[48%] px-12 md:px-16 pt-16 pb-8 md:pt-14 md:pb-12 text-center">
              <div className="gradient-anim relative w-20 h-20 rounded-2xl flex items-center justify-center mb-7"
                style={{ background: 'linear-gradient(135deg,#0050ff,#8000ff,#0050ff)', boxShadow: '0 0 40px rgba(0,80,255,0.45)' }}>
                <svg width="36" height="36" viewBox="0 0 18 18" fill="none">
                  <circle cx="9" cy="9" r="2.5" fill="white"/>
                  <line x1="9" y1="0" x2="9" y2="6" stroke="white" strokeWidth="1.5" strokeLinecap="round"/>
                  <line x1="9" y1="12" x2="9" y2="18" stroke="white" strokeWidth="1.5" strokeLinecap="round"/>
                  <line x1="0" y1="9" x2="6" y2="9" stroke="white" strokeWidth="1.5" strokeLinecap="round"/>
                  <line x1="12" y1="9" x2="18" y2="9" stroke="white" strokeWidth="1.5" strokeLinecap="round"/>
                </svg>
              </div>
              <span className="relative text-3xl font-black text-white" style={{ fontFamily: "'Orbitron',monospace" }}>URBAN EYE</span>
              <span className="relative text-xs font-mono text-gray-400 mt-2">Command Center Access</span>
              <p className="relative text-xs font-mono text-gray-500 mt-8 leading-relaxed max-w-[260px]">
                AI-powered traffic intelligence. Sign in to monitor, optimize, and control your city's intersections in real time.
              </p>

              <div className="relative flex flex-col gap-2.5 mt-auto pt-9 w-full max-w-[260px] text-left">
                {[
                  { icon: '🚨', text: 'Emergency vehicle override' },
                  { icon: '🧠', text: 'Adaptive AI signal logic' },
                  { icon: '📡', text: 'Live node health monitoring' },
                ].map((f, i) => (
                  <div key={i} className="login-feature-chip flex items-center gap-2.5 rounded-lg px-3 py-2"
                    style={{ background: 'rgba(255,255,255,0.04)', border: '1px solid rgba(255,255,255,0.06)' }}>
                    <span className="text-sm"><EmojiText text={f.icon} /></span>
                    <span className="text-xs font-mono text-gray-400"><EmojiText text={f.text} /></span>
                  </div>
                ))}
              </div>
            </div>

            {/* Separator */}
            <div className="login-separator-v hidden md:block w-px self-stretch my-8" style={{ background: 'linear-gradient(to bottom, transparent, rgba(255,255,255,0.14), transparent)' }} />
            <div className="login-separator-h md:hidden h-px w-full" style={{ background: 'linear-gradient(to right, transparent, rgba(255,255,255,0.14), transparent)' }} />

            {/* Right panel — form */}
            <div className="flex-1 p-8 md:p-12 flex flex-col justify-start">
              <div className="flex flex-col gap-3.5 mb-5 mt-6">
                <div className="login-input-wrap relative rounded-xl">
                  <input
                    autoFocus
                    value={username}
                    onChange={e => { setUsername(e.target.value); setError(''); }}
                    onKeyDown={e => e.key === 'Enter' && submit()}
                    placeholder="username"
                    className="w-full px-4 py-3.5 text-sm font-mono text-white outline-none border-0 bg-transparent"
                    style={{ display: 'block' }}
                  />
                </div>
                <div className="login-input-wrap relative rounded-xl">
                  <input
                    type="password"
                    value={password}
                    onChange={e => { setPassword(e.target.value); setError(''); }}
                    onKeyDown={e => e.key === 'Enter' && submit()}
                    placeholder="password"
                    className="w-full px-4 py-3.5 text-sm font-mono text-white outline-none border-0 bg-transparent"
                    style={{ display: 'block' }}
                  />
                </div>
              </div>

              {error && (
                <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }}
                  className="text-xs font-mono text-red-400 text-center mb-3">✕ {error}</motion.div>
              )}

              <motion.button
                whileHover={{ scale: 1.02 }} whileTap={{ scale: 0.97 }}
                onClick={submit}
                className="login-submit-btn gradient-anim w-full py-3.5 rounded-xl text-sm font-bold font-mono text-white mb-5"
                style={{ background: 'linear-gradient(135deg,#0050ff,#8000ff,#0050ff)', boxShadow: '0 0 25px rgba(0,80,255,0.3)' }}>
                ACCESS SYSTEM →
              </motion.button>

              <div className="text-center text-xs font-mono text-gray-600 mb-5">
                New area operator?{' '}
                <button
                  onClick={onRegister}
                  className="font-semibold bg-clip-text text-transparent hover:opacity-80 transition-opacity"
                  style={{ backgroundImage: 'linear-gradient(135deg,#0050ff,#8000ff,#0050ff)' }}
                >
                  Register
                </button>
              </div>

              <div className="login-feature-chip rounded-xl p-4 text-xs font-mono grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1.5 mt-auto"
                style={{ background: 'rgba(255,255,255,0.04)', border: '1px solid rgba(255,255,255,0.06)' }}>
                <div className="text-gray-600 col-span-full mb-0.5">Demo accounts:</div>
                <div className="text-gray-500">hq / hq123 <span className="text-gray-700">— MAIN CENTER, all areas</span></div>
                <div className="text-gray-500">admin / admin123 <span className="text-gray-700">— full control</span></div>
                <div className="text-gray-500">operator / operator123 <span className="text-gray-700">— monitor + override</span></div>
                <div className="text-gray-500">viewer / viewer123 <span className="text-gray-700">— read only</span></div>
              </div>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body
  );
}
