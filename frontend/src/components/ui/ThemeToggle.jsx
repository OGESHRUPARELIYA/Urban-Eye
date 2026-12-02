import { motion } from 'framer-motion';
import { useLocation } from 'react-router-dom';
import { useTheme, THEMES } from '../../theme.js';
import { EmojiText } from './Icon.jsx';

/** Floating theme switch — visible on every page (bottom-right). Circular
 * reveal animates outward from the click point.
 *
 * On light theme, Landing's background reads slightly different from every
 * other page: it has the FloatingLines line-art layer tinting the cream
 * page-bg, whereas Home/Monitor/etc. are flat --page-bg with no overlay.
 * So on Landing only, the toggle picks up the same frosted-glass tone
 * Landing already uses for its own cards (--landing-glass-bg/border)
 * instead of the flat --toggle-bg used everywhere else, so it matches its
 * surroundings there without changing how it looks on any other page. */
export default function ThemeToggle() {
  const [theme, setTheme] = useTheme();
  const location = useLocation();
  const next = THEMES.find(t => t.id !== theme) || THEMES[0];
  const isLanding = location.pathname === '/';
  const matchLanding = theme === 'feldera' && isLanding;

  return (
    <motion.button
      initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }}
      whileHover={{ scale: 1.08 }} whileTap={{ scale: 0.92 }}
      onClick={(e) => setTheme(next.id, e.clientX, e.clientY)}
      aria-label={`Switch to ${next.label}`}
      className="fixed bottom-6 right-6 z-50 flex items-center justify-center w-11 h-11 rounded-full"
      style={{
        // Light mode: the same cream as the cards (--card-bg, made opaque),
        // on every page including Landing.
        background: theme === 'feldera' ? '#fffcf5' : 'var(--toggle-bg, rgba(8,8,24,0.9))',
        border: `1px solid ${matchLanding ? 'var(--landing-glass-border, rgba(30,34,48,0.08))' : 'var(--toggle-border, rgba(0,245,255,0.3))'}`,
        // Light mode: plain black icon; dark mode keeps the neon accent.
        color: theme === 'feldera' ? '#000000' : 'var(--toggle-fg, #00f5ff)',
        // Same soft shadow the page's cards use (--card-shadow), so the button
        // sits on the page like a card corner instead of a heavy dark halo.
        boxShadow: 'var(--card-shadow, 0 8px 32px rgba(0,0,0,0.4))',
        backdropFilter: 'blur(10px)',
      }}
    >
      <span className="text-lg leading-none"><EmojiText text={next.icon} /></span>
    </motion.button>
  );
}