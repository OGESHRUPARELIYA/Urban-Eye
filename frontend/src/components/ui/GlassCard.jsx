import { motion } from 'framer-motion';

export default function GlassCard({
  children,
  className = '',
  delay = 0,
  glowColor = 'rgba(0, 120, 255, 0.15)',
  style = {},
  floating = true,
  legacyMotion = false,
  // When true, the card skips its fade/slide/scale mount animation and
  // renders straight into its final position — used on pages where several
  // of these cards stagger in one after another and the cumulative effect
  // reads as the page "jittering" into place on load/reload.
  disableEnterAnimation = false,
}) {
  return (
    <motion.div
      initial={disableEnterAnimation ? false : (legacyMotion ? { opacity: 0, y: 24, scale: 0.97 } : { opacity: 0, y: 14 })}
      animate={legacyMotion ? { opacity: 1, y: 0, scale: 1 } : { opacity: 1, y: 0 }}
      transition={legacyMotion
        ? { delay, duration: 0.6, ease: [0.16, 1, 0.3, 1] }
        : { delay, duration: 0.45, ease: 'easeOut' }}
      whileHover={floating ? { y: -3, transition: { duration: 0.3 } } : {}}
      className={`relative rounded-2xl overflow-hidden ${className}`}
      style={{
        background: 'var(--card-bg, rgba(8, 8, 24, 0.75))',
        backdropFilter: 'blur(16px)',
        WebkitBackdropFilter: 'blur(16px)',
        border: '1px solid var(--card-border, rgba(255, 255, 255, 0.08))',
        boxShadow: 'var(--card-shadow, 0 8px 32px rgba(0,0,0,0.4))',
        ...style,
      }}
    >
      {/* Top glow accent */}
      <div
        className="absolute top-0 left-0 right-0 h-px"
        style={{
          background: `linear-gradient(90deg, transparent, ${glowColor}, transparent)`,
        }}
      />
      <div className="relative z-10 h-full flex flex-col min-h-0">{children}</div>
    </motion.div>
  );
}