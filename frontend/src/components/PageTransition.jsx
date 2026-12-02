import { motion } from 'framer-motion';

// Wraps a page's top-level element so route changes slide horizontally
// with a blur, instead of hard-cutting, without touching any page's internals.
export default function PageTransition({ children }) {
  return (
    <motion.div
      initial={{ opacity: 0, x: 60, filter: 'blur(10px)' }}
      animate={{ opacity: 1, x: 0, filter: 'blur(0px)' }}
      exit={{ opacity: 0, x: -60, filter: 'blur(10px)' }}
      transition={{ duration: 0.35, ease: [0.4, 0, 0.2, 1] }}
    >
      {children}
    </motion.div>
  );
}
