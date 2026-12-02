import { motion } from 'framer-motion';
import GlassCard from '../ui/GlassCard.jsx';
import Icon from '../ui/Icon.jsx';

const TYPE_META = [
  { key: 'car',   label: 'Cars',    icon: '🚗', color: 'var(--t-00f5ff, #00f5ff)' },
  { key: 'bike',  label: 'Bikes',   icon: '🏍️', color: 'var(--t-00ff88, #00ff88)' },
  { key: 'bus',   label: 'Buses',   icon: '🚌', color: 'var(--t-c040ff, #c040ff)' },
  { key: 'truck', label: 'Trucks',  icon: '🚚', color: 'var(--t-ff8040, #ff8040)' },
];

/**
 * Feature 1 — Vehicle Type Breakdown (SIM MONITOR ONLY)
 * Shows the classification output (teammate's item 2) live, with the
 * "AI classified" tag and per-type bar chart.
 *
 * Standalone component dedicated to Sim Monitor — does NOT share code with
 * Live Monitor's version (LiveVehicleTypePanel.jsx). Data comes from
 * `vehicleTypes` in useTrafficData.
 */
export default function SimVehicleTypePanel({ vehicleTypes = {}, totalCountToday = 0 }) {
  const total = Object.values(vehicleTypes).reduce((a, b) => a + (b || 0), 0) || 1;

  return (
    <GlassCard delay={0.22} glowColor="rgba(0,245,255,0.15)">
      <div className="p-4">
        <div className="flex items-center justify-between mb-3">
          <div className="flex items-center gap-2">
            <div className="w-1 h-4 rounded-full bg-cyan-400" />
            <h2 className="text-xs font-mono text-gray-400 uppercase tracking-widest">Vehicle Types</h2>
          </div>
          <span className="text-xs font-mono text-gray-600">AI classified</span>
        </div>

        <div className="flex flex-col gap-2">
          {TYPE_META.map(({ key, label, icon, color }, i) => {
            const count = vehicleTypes[key] || 0;
            const pct = Math.round((count / total) * 100);
            return (
              <motion.div
                key={key}
                initial={{ opacity: 0, x: -10 }}
                animate={{ opacity: 1, x: 0 }}
                transition={{ delay: i * 0.05 }}
                className="flex items-center gap-2"
              >
                <span className="text-sm w-6 text-center" style={{ color }}><Icon emoji={icon} /></span>
                <span className="text-xs font-mono text-gray-500 w-12">{label}</span>
                <div className="flex-1 h-1.5 rounded-full bg-white/5 overflow-hidden">
                  <motion.div
                    className="h-full rounded-full"
                    animate={{ width: `${pct}%` }}
                    transition={{ duration: 0.6, ease: 'easeOut' }}
                    style={{ background: `linear-gradient(90deg, color-mix(in srgb, ${color} 53%, transparent), ${color})` }}
                  />
                </div>
                <motion.span
                  key={count}
                  initial={{ opacity: 0.5, y: -3 }}
                  animate={{ opacity: 1, y: 0 }}
                  className="text-xs font-mono font-bold w-7 text-right"
                  style={{ color }}
                >
                  {count}
                </motion.span>
              </motion.div>
            );
          })}
        </div>

        {/* Total count today — teammate's item 4 */}
        <div className="mt-3 pt-3 border-t flex items-center justify-between"
          style={{ borderColor: 'var(--line, rgba(255,255,255,0.07))' }}>
          <span className="text-xs font-mono text-gray-600">Total counted today</span>
          <motion.span
            key={totalCountToday}
            initial={{ opacity: 0.6 }}
            animate={{ opacity: 1 }}
            className="text-sm font-bold font-mono text-neon-blue"
          >
            {Number(totalCountToday).toLocaleString()}
          </motion.span>
        </div>
      </div>
    </GlassCard>
  );
}