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
 * Feature 1 — Vehicle Type Breakdown (LIVE MONITOR ONLY)
 * Shows the classification output (teammate's item 2) live — icon, label,
 * and count per vehicle type. No "AI classified" tag and no bar chart
 * (removed per request for Live Monitor specifically).
 *
 * Standalone component dedicated to Live Monitor — does NOT share code with
 * Sim Monitor's version (SimVehicleTypePanel.jsx). Data comes from
 * `vehicleTypes` in useTrafficData.
 */
export default function LiveVehicleTypePanel({ vehicleTypes = {}, totalCountToday = 0 }) {
  return (
    <GlassCard delay={0.3} glowColor="rgba(0,245,255,0.15)" legacyMotion className="flex-1">
      <div className="p-4 h-full flex flex-col">
        <div className="flex items-center gap-2 mb-4">
          <div className="w-1 h-4 rounded-full bg-cyan-400" />
          <h2 className="text-xs font-mono text-gray-400 uppercase tracking-widest">Vehicle Types</h2>
        </div>

        <div className="flex-1 flex flex-col justify-between gap-2">
          {TYPE_META.map(({ key, label, icon, color }, i) => {
            const count = vehicleTypes[key] || 0;
            return (
              <motion.div
                key={key}
                initial={{ opacity: 0, x: -10 }}
                animate={{ opacity: 1, x: 0 }}
                transition={{ delay: i * 0.05 }}
                className="flex items-center justify-between gap-2.5"
              >
                <div className="flex items-center gap-3">
                  <span className="text-xl w-8 text-center" style={{ color }}><Icon emoji={icon} /></span>
                  <span className="text-base font-mono text-gray-500">{label}</span>
                </div>
                <motion.span
                  key={count}
                  initial={{ opacity: 0.5, y: -3 }}
                  animate={{ opacity: 1, y: 0 }}
                  className="text-base font-mono font-bold text-right"
                  style={{ color }}
                >
                  {count}
                </motion.span>
              </motion.div>
            );
          })}
        </div>

        {/* Total count today — teammate's item 4. Pinned to the bottom of
            the card via mt-auto so it lines up with the total-count row
            in the other two 3-column cards even when this card is taller
            than its content (grid row stretch). */}
        <div className="mt-auto pt-3 border-t flex items-center justify-between"
          style={{ borderColor: 'var(--line, rgba(255,255,255,0.07))' }}>
          <span className="text-sm font-mono text-gray-600">Total counted today</span>
          <motion.span
            key={totalCountToday}
            initial={{ opacity: 0.6 }}
            animate={{ opacity: 1 }}
            className="text-base font-bold font-mono text-neon-blue"
          >
            {Number(totalCountToday).toLocaleString()}
          </motion.span>
        </div>
      </div>
    </GlassCard>
  );
}