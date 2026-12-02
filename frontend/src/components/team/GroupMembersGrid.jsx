'use client';
// "Group Members" — photo on top (not stretched — a normal cropped
// portrait), solid white panel below it holding the name, role, bio
// and stats.
import { motion } from 'framer-motion';
import { useTheme } from '../../theme.js';

// Light-mode photo set — correctly matched to each person by name.
import hirvaLight from '../../assets/team/light/hirva-trivedi.webp';
import darshanLight from '../../assets/team/light/darshan-patel.webp';
import ogeshLight from '../../assets/team/light/ogesh-rupareliya.webp';
import karmdipsinhLight from '../../assets/team/light/karmdipsinh-vaghela.webp';

// Dark-mode photo set — also correctly matched to each person by name.
import hirvaDark from '../../assets/team/dark/hirva-trivedi.webp';
import darshanDark from '../../assets/team/dark/darshan-patel.webp';
import ogeshDark from '../../assets/team/dark/ogesh-rupareliya.webp';
import karmdipsinhDark from '../../assets/team/dark/karmdipsinh-vaghela.webp';

const MEMBERS = [
  {
    name: 'Hirva Trivedi',
    role: 'Frontend Designer',
    bio: 'Designs the UI and dashboards that make live traffic data easy to read.',
    photoLight: hirvaLight,
    photoDark: hirvaDark,
    accent: 'var(--t-00f5ff, #00f5ff)',
    stats: [{ n: '17', l: 'Screens' }, { n: '20', l: 'Components' }],
  },
  {
    name: 'Darshan Patel',
    role: 'Project Researcher',
    bio: 'Explores new ideas and technologies to optimize detection accuracy.',
    photoLight: darshanLight,
    photoDark: darshanDark,
    accent: 'var(--t-00ff88, #00ff88)',
    stats: [{ n: '30', l: 'Papers' }, { n: '10+', l: 'Experiments' }],
  },
  {
    name: 'Ogesh Rupareliya',
    role: 'Backend Engineer',
    bio: 'Builds the vision models that detect and track vehicles in real time.',
    photoLight: ogeshLight,
    photoDark: ogeshDark,
    accent: 'var(--t-ff4444, #ff4444)',
    stats: [{ n: '17', l: 'Endpoints' }, { n: '8', l: 'Modules' }],
  },
  {
    name: 'Karmdipsinh Vaghela',
    role: 'Traffic Analyst',
    bio: 'Analyzes traffic data and builds the charts and graphs behind it.',
    photoLight: karmdipsinhLight,
    photoDark: karmdipsinhDark,
    accent: 'var(--t-c040ff, #c040ff)',
    stats: [{ n: '12', l: 'Charts' }, { n: '6', l: 'Reports' }],
  },
];

function VerifiedBadge() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" style={{ flexShrink: 0 }}>
      <path
        d="M12 1.5l1.9 1.72 2.51-.62 1.03 2.38 2.38 1.03-.62 2.51L21 11l-1.8 1.98.62 2.51-2.38 1.03-1.03 2.38-2.51-.62L12 20l-1.9-1.72-2.51.62-1.03-2.38-2.38-1.03.62-2.51L3 11l1.8-1.98-.62-2.51 2.38-1.03 1.03-2.38 2.51.62L12 1.5z"
        fill="#00c853"
      />
      <path d="M8.3 12l2.4 2.4 5-5.2" stroke="#ffffff" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" fill="none" />
    </svg>
  );
}

function MemberCard({ member, index, isDark }) {
  const photoSrc = isDark ? member.photoDark : member.photoLight;
  return (
    <motion.div
      initial={{ opacity: 0, y: 24 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, amount: 0.3 }}
      transition={{ duration: 0.5, delay: index * 0.1, ease: 'easeOut' }}
      className="member-simple-card"
    >
      <div className="member-simple-photo-wrap">
        <img
          src={photoSrc}
          alt={member.name}
          className="member-simple-photo"
          draggable="false"
          loading="lazy"
          decoding="async"
          style={member.photoOffsetY ? { transform: `translateY(${member.photoOffsetY}px)` } : undefined}
        />
        {/* Frosted blend strip — blurs the seam between the photo and the
            white panel below so it fades smoothly instead of cutting off
            in a hard line. */}
        <div className="member-simple-blend" />
      </div>

      <div className="member-simple-overlay">
        <div className="flex items-center gap-1.5">
          <span className="text-sm font-bold font-mono text-white truncate">{member.name}</span>
          <VerifiedBadge />
        </div>
        <div className="text-[10px] font-mono font-bold uppercase tracking-wider mt-1" style={{ color: member.accent }}>
          {member.role}
        </div>
        <p className="text-[11px] font-mono text-gray-400 leading-relaxed mt-2">
          {member.bio}
        </p>
        <div className="member-simple-stats">
          {member.stats.map((s) => (
            <div key={s.l} className="leading-none">
              <div className="text-sm font-black font-mono text-white">{s.n}</div>
              <div className="text-[9px] font-mono text-gray-500 mt-1 tracking-wide">{s.l.toUpperCase()}</div>
            </div>
          ))}
        </div>
      </div>
    </motion.div>
  );
}

export default function GroupMembersGrid() {
  const [theme] = useTheme();
  const isDark = theme !== 'feldera';
  return (
    <div className="member-track-grid" role="region" aria-label="Group members">
      {MEMBERS.map((member, i) => (
        <MemberCard key={member.name} member={member} index={i} isDark={isDark} />
      ))}
    </div>
  );
}
