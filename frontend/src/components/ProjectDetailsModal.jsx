import { useEffect, useRef } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { EmojiText } from './ui/Icon.jsx';

/**
 * ProjectDetailsModal
 * --------------------
 * Full project write-up shown when the Landing page's "View Details" button
 * is pressed. Renders as a centered glass panel over a softly blurred,
 * semi-transparent backdrop — content scrolls inside the panel, the page
 * behind stays put (scroll-locked) while open.
 *
 * Close on: backdrop click, the × button, or Escape key.
 */
function SectionNum({ n }) {
  return <span className="block text-xs font-mono text-gray-400 mb-1.5 tracking-widest">{n}</span>;
}

function SectionTitle({ children }) {
  return (
    <h2 className="text-lg font-bold text-white mb-3" style={{ fontFamily: "'Orbitron',monospace" }}>
      {children}
    </h2>
  );
}

function GradText({ as: Tag = 'span', className = '', style = {}, restColor = 'var(--pdm-grad-rest, #ffffff)', children }) {
  return (
    <Tag
      className={className}
      style={{
        color: restColor,
        ...style,
      }}
    >
      {children}
    </Tag>
  );
}

function FlowBox({ items }) {
  return (
    <div className="flex flex-col items-center gap-1.5 mb-5">
      {items.map((item, i) => (
        <div key={i} className="flex flex-col items-center gap-1.5 w-full max-w-sm">
          <div className="group w-full text-center rounded-lg border border-white/10 bg-white/5 px-4 py-2.5 font-mono text-sm">
            <GradText className="font-mono">{item}</GradText>
          </div>
          {i < items.length - 1 && <span className="text-blue-300 text-2xl leading-none font-bold">↓</span>}
        </div>
      ))}
    </div>
  );
}

function StatGrid({ items, cols = 'grid-cols-2 sm:grid-cols-3' }) {
  return (
    <div className={`grid ${cols} gap-3 mb-5`}>
      {items.map((item, i) => (
        <div key={i} className="group rounded-xl border border-white/10 bg-white/5 p-4 text-center">
          {item.icon && (
            <div className="text-xl mb-1" aria-hidden="true">
              <EmojiText text={item.icon} />
            </div>
          )}
          <GradText as="div" className="text-sm font-bold font-mono">
            {item.title}
          </GradText>
          {item.sub && <div className="text-[11px] text-gray-400 font-mono mt-0.5">{item.sub}</div>}
        </div>
      ))}
    </div>
  );
}

function DataTable({ headers, rows }) {
  return (
    <div className="rounded-xl overflow-hidden border border-white/10 bg-white/5 mb-5">
      <table className="w-full text-sm border-collapse">
        <thead>
          <tr className="border-b border-white/10">
            {headers.map((h, i) => (
              <th key={i} className="text-left px-4 py-3 font-mono text-[11px] uppercase tracking-wider text-gray-400">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, ri) => (
            <tr key={ri} className={`hover:bg-white/5 transition-colors ${ri < rows.length - 1 ? 'border-b border-white/5' : ''}`}>
              {row.map((cell, ci) => (
                <td key={ci} className={`px-4 py-3 font-mono ${ci === 0 ? 'text-white whitespace-nowrap' : 'text-gray-400'}`}>
                  {cell}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Formula({ children, big }) {
  return (
    <div className="rounded-xl border border-white/10 bg-white/5 px-4 py-3 mb-3 text-center">
      <code className={`font-mono text-blue-300 ${big ? 'text-lg' : 'text-sm'}`}>{children}</code>
    </div>
  );
}

function BulletList({ items }) {
  return (
    <ul className="space-y-1.5 mb-5">
      {items.map((item, i) => (
        <li key={i} className="flex items-start gap-2 text-sm leading-relaxed text-gray-300 font-mono">
          <span className="text-blue-300 mt-0.5">›</span>
          <span>{item}</span>
        </li>
      ))}
    </ul>
  );
}

export default function ProjectDetailsModal({ open, onClose }) {
  const panelRef = useRef(null);

  // Lock body scroll while open, restore on close/unmount.
  useEffect(() => {
    if (!open) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [open]);

  // Close on Escape.
  useEffect(() => {
    if (!open) return;
    const onKey = (e) => {
      if (e.key === 'Escape') onClose?.();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          className="pdm-backdrop fixed inset-0 z-[200] flex items-start sm:items-center justify-center p-4 sm:p-6"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.22, ease: 'easeOut' }}
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) onClose?.();
          }}
        >
          <motion.div
            ref={panelRef}
            role="dialog"
            aria-modal="true"
            aria-label="Project details"
            initial={{ opacity: 0, y: 24, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 16, scale: 0.98 }}
            transition={{ duration: 0.28, ease: [0.16, 1, 0.3, 1] }}
            className="pdm-panel relative w-full max-w-4xl mt-10 sm:mt-0 rounded-3xl overflow-hidden"
          >
            {/* Close button — pinned to the panel's actual top-right corner */}
            <button
              onClick={onClose}
              aria-label="Close"
              className="pdm-close-btn absolute top-4 right-4 sm:top-5 sm:right-5 z-20 w-9 h-9 rounded-full flex items-center justify-center transition-colors flex-shrink-0"
            >
              <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
                <line x1="2" y1="2" x2="14" y2="14" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
                <line x1="14" y1="2" x2="2" y2="14" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
              </svg>
            </button>

            {/* Header spacer — keeps content clear of the close button, no visible bg/border of its own */}
            <div className="pdm-header sticky top-0 z-10 h-14" />

            {/* Scrollable content — sections are injected here; the page's own title lives here too.
        onWheel stops the event from bubbling up to window, where Landing's
        useSmoothScroll hook listens and calls preventDefault() on every wheel
        event (to drive its own eased page-scroll) — left unstopped, that swallows
        scrolling inside this panel too. */}
            <div
              className="px-6 sm:px-9 pb-9 pt-2 overflow-y-auto"
              style={{ maxHeight: 'calc(100vh - 120px)' }}
              onWheel={(e) => e.stopPropagation()}
            >
              {/* ROUND_CONTENT_START */}

              {/* ── Centered title block ─────────────────────────────── */}
              <div className="flex flex-col items-center text-center pt-4 pb-10">
                <span className="text-xs font-mono tracking-widest text-gray-400 mb-3">AI • COMPUTER VISION • SMART CITY</span>
                <h1 className="text-4xl sm:text-5xl font-black leading-tight mb-3" style={{ fontFamily: "'Orbitron',monospace" }}>
                  <span className="text-white">URBAN</span>{' '}
                  <span
                    style={{
                      background: 'linear-gradient(135deg,#00f5ff,#8000ff)',
                      WebkitBackgroundClip: 'text',
                      WebkitTextFillColor: 'transparent',
                    }}
                  >
                    EYE
                  </span>
                </h1>
                <p className="text-sm sm:text-base text-gray-300 font-mono max-w-xl mb-1">Vision-Based Automated Traffic Optimization</p>
                <p className="text-sm text-gray-400 font-mono max-w-xl mb-6">Turning traffic cameras into intelligent traffic signals.</p>
              </div>

              <p className="w-full text-left text-sm leading-relaxed text-gray-300 font-mono mb-3">
                UrbanEye is an AI-powered traffic management system developed to make traffic signals responsive to actual road conditions.
                Instead of relying on fixed signal timings, the system uses computer vision to detect and track vehicles, estimate traffic
                density, and allocate green time according to the traffic present in each lane.
              </p>
              <p className="w-full text-left text-sm leading-relaxed text-gray-300 font-mono mb-10">
                The platform combines{' '}
                <span className="text-white">
                  YOLOv8, ByteTrack, PCU-based traffic analysis, adaptive signal control, and emergency vehicle prioritization
                </span>{' '}
                into a unified intelligent traffic management system.
              </p>

              {/* 01 */}
              <section className="mb-10">
                <SectionNum n="01" />
                <SectionTitle>The Complete Process</SectionTitle>
                <p className="text-sm leading-relaxed text-gray-300 font-mono mb-5">
                  UrbanEye follows a complete pipeline that converts traffic video into meaningful traffic information and finally into an
                  adaptive signal control decision.
                </p>
                <FlowBox
                  items={[
                    'Traffic Video',
                    'Frame Processing',
                    'Region of Interest (ROI)',
                    'YOLOv8 Vehicle Detection',
                    'ByteTrack Vehicle Tracking',
                    'Vehicle Classification',
                    'Lane Assignment',
                    'PCU-Based Density Calculation',
                    'Adaptive Signal Timing',
                    'Traffic Signal Control',
                    'Web Dashboard',
                  ]}
                />
                <h3 className="text-sm font-bold text-white font-mono mb-3 mt-9">Emergency Response Flow</h3>
                <p className="text-sm leading-relaxed text-gray-300 font-mono mb-5">
                  When an emergency vehicle is detected, this flow takes over from the normal cycle — tracking the vehicle, selecting its
                  route, and opening a green wave corridor so it reaches its destination with priority signal control the whole way.
                </p>
                <FlowBox
                  items={[
                    'Emergency Vehicle',
                    'Emergency Detection / Trigger',
                    'Ambulance Tracking',
                    'Route Selection',
                    'Green Wave Corridor',
                    'Priority Signal Control',
                  ]}
                />
              </section>

              {/* 02 */}
              <section className="mb-10">
                <SectionNum n="02" />
                <SectionTitle>Traffic Video Input</SectionTitle>
                <p className="text-sm leading-relaxed text-gray-300 font-mono mb-3">
                  The first stage of UrbanEye is obtaining the traffic scene that needs to be analyzed. The system is designed to work with
                  camera feeds, while recorded traffic videos are currently used to simulate CCTV traffic conditions during development and
                  testing.
                </p>
                <p className="text-sm leading-relaxed text-gray-300 font-mono mb-5">
                  A video can represent one approach of an intersection, while the multi-camera configuration can process up to{' '}
                  <span className="text-white">four simultaneous streams</span>, allowing the four approaches of an intersection to be
                  monitored together.
                </p>
                <BulletList
                  items={[
                    'Single-camera processing',
                    'Multi-camera processing',
                    'Recorded traffic videos',
                    'Annotated detection output',
                    'Browser-based live processing',
                  ]}
                />
              </section>

              {/* 03 */}
              <section className="mb-10">
                <SectionNum n="03" />
                <SectionTitle>Frame Processing</SectionTitle>
                <p className="text-sm leading-relaxed text-gray-300 font-mono mb-5">
                  A traffic video is made up of a sequence of individual frames. UrbanEye reads these frames one after another and sends
                  them through the detection pipeline.
                </p>
                <FlowBox items={['Video', 'Frame 1', 'Frame 2', 'Frame 3', '...']} />
                <p className="text-sm leading-relaxed text-gray-300 font-mono">
                  Each frame is analyzed for vehicles so that the traffic situation can be continuously updated rather than making a
                  decision from only a single image.
                </p>
              </section>

              {/* 04 */}
              <section className="mb-10">
                <SectionNum n="04" />
                <SectionTitle>Region of Interest (ROI)</SectionTitle>
                <h3 className="text-sm font-bold text-white font-mono mb-3">Focusing the AI on the Road</h3>
                <p className="text-sm leading-relaxed text-gray-300 font-mono mb-3">
                  One of the important parts of the UrbanEye detection pipeline is the{' '}
                  <span className="text-white">Region of Interest (ROI)</span>. A traffic camera can capture much more than the roadway,
                  including buildings, footpaths, trees, poles, signboards, and other background objects.
                </p>
                <p className="text-sm leading-relaxed text-gray-300 font-mono mb-5">
                  UrbanEye allows the user to define a polygonal ROI around the relevant road area. Only detections within the selected
                  region are considered for traffic analysis.
                </p>

                <div className="rounded-xl border border-white/10 bg-white/5 p-6 mb-6 flex items-center justify-center">
                  <div
                    className="relative w-full max-w-sm aspect-video rounded-lg border border-dashed flex items-center justify-center"
                    style={{ borderColor: 'var(--pdm-frame-border, rgba(255,255,255,0.2))' }}
                  >
                    <span className="absolute top-2 left-3 text-[11px] font-mono uppercase tracking-wider text-gray-400">Camera Frame</span>
                    <div
                      className="w-2/3 h-2/3 rounded-md flex items-center justify-center text-center px-2"
                      style={{
                        background: 'var(--pdm-roi-bg, rgba(0,245,255,0.08))',
                        border: '1.5px dashed var(--pdm-roi-border, rgba(0,245,255,0.4))',
                      }}
                    >
                      <span className="text-xs font-mono text-blue-300 leading-relaxed">
                        ROAD / TRAFFIC
                        <br />
                        ROI AREA
                      </span>
                    </div>
                  </div>
                </div>

                <h3 className="text-sm font-bold text-white font-mono mb-3">Why ROI is Important</h3>
                <BulletList
                  items={[
                    'Reduces irrelevant detections',
                    'Focuses computation on the roadway',
                    'Improves counting reliability',
                    'Adapts to different camera positions',
                    'Defines the area used for lane analysis',
                  ]}
                />

                <h3 className="text-sm font-bold text-white font-mono mb-3">Interactive ROI Selection</h3>
                <p className="text-sm leading-relaxed text-gray-300 font-mono mb-5">
                  UrbanEye supports interactive polygon selection. At the beginning of processing, the user can define the ROI by selecting
                  points around the required road region.
                </p>
                <StatGrid
                  cols="grid-cols-2 sm:grid-cols-4"
                  items={[
                    { title: 'Left Click', sub: 'Add polygon point' },
                    { title: 'Right Click', sub: 'Undo previous point' },
                    { title: 'ENTER', sub: 'Confirm ROI' },
                    { title: 'ESC', sub: 'Skip ROI selection' },
                  ]}
                />
                <p className="text-sm leading-relaxed text-gray-300 font-mono">
                  For multiple cameras, an ROI decision can be made independently for each camera.
                </p>
              </section>

              {/* 05 */}
              <section className="mb-10">
                <SectionNum n="05" />
                <SectionTitle>YOLOv8 Vehicle Detection</SectionTitle>
                <p className="text-sm leading-relaxed text-gray-300 font-mono mb-5">
                  Once the relevant road region is defined, UrbanEye uses <span className="text-white">YOLOv8</span> for vehicle detection.
                  YOLO is an object detection model capable of identifying objects within an image and locating them using bounding boxes.
                </p>
                <StatGrid
                  cols="grid-cols-2 sm:grid-cols-4"
                  items={[
                    { title: 'Bounding Box', sub: 'Vehicle location' },
                    { title: 'Class', sub: 'Vehicle category' },
                    { title: 'Confidence', sub: 'Detection confidence' },
                    { title: 'Location', sub: 'Position in frame' },
                  ]}
                />
                <h3 className="text-sm font-bold text-white font-mono mb-3">Detected Vehicle Categories</h3>
                <StatGrid
                  cols="grid-cols-2 sm:grid-cols-5"
                  items={[
                    { icon: '🚗', title: 'Car' },
                    { icon: '🏍️', title: 'Bike' },
                    { icon: '🚲', title: 'Bicycle' },
                    { icon: '🚌', title: 'Bus' },
                    { icon: '🚚', title: 'Truck' },
                  ]}
                />
              </section>

              {/* 06 */}
              <section className="mb-10">
                <SectionNum n="06" />
                <SectionTitle>Vehicle Tracking with ByteTrack</SectionTitle>
                <h3 className="text-sm font-bold text-white font-mono mb-3">From Detection to Movement</h3>
                <p className="text-sm leading-relaxed text-gray-300 font-mono mb-5">
                  YOLO can identify a vehicle in an individual frame, but traffic analysis requires the system to understand whether a
                  vehicle appearing in the next frame is the same vehicle or a new one.
                </p>
                <div className="grid grid-cols-3 gap-3 mb-5">
                  {['Frame 1 → Car ID 01', 'Frame 2 → Car ID 01', 'Frame 3 → Car ID 01'].map((t, i) => (
                    <div key={i} className="group rounded-lg border border-white/10 bg-white/5 px-3 py-2.5 text-center text-xs font-mono">
                      <GradText className="font-mono">{t}</GradText>
                    </div>
                  ))}
                </div>
                <p className="text-sm leading-relaxed text-gray-300 font-mono mb-5">
                  ByteTrack associates detections between consecutive frames and assigns a tracking identity to each vehicle. This allows
                  UrbanEye to maintain vehicle identities while they move through the ROI.
                </p>
                <BulletList
                  items={[
                    'Avoids duplicate counting',
                    'Follows vehicle movement',
                    'Maintains vehicle identities',
                    'Supports future speed and waiting-time analysis',
                    'Improves consistency of vehicle classification',
                  ]}
                />
                <p className="text-sm leading-relaxed text-gray-300 font-mono">
                  The system also uses majority-vote label smoothing for individual tracks to reduce temporary changes in predicted vehicle
                  classes.
                </p>
              </section>

              {/* 07 */}
              <section className="mb-10">
                <SectionNum n="07" />
                <SectionTitle>Vehicle Classification</SectionTitle>
                <p className="text-sm leading-relaxed text-gray-300 font-mono mb-5">
                  After detecting and tracking vehicles, UrbanEye maintains information about the types of vehicles present in the traffic
                  scene.
                </p>
                <StatGrid
                  cols="grid-cols-2 sm:grid-cols-5"
                  items={[
                    { title: '8', sub: 'Cars' },
                    { title: '12', sub: 'Bikes' },
                    { title: '2', sub: 'Bicycles' },
                    { title: '1', sub: 'Buses' },
                    { title: '2', sub: 'Trucks' },
                  ]}
                />
                <p className="text-sm leading-relaxed text-gray-300 font-mono">
                  Vehicle type is important because vehicle count alone does not fully represent traffic load. A large vehicle occupies
                  considerably more road space than a motorcycle, so the system considers vehicle type while calculating traffic density.
                </p>
              </section>

              {/* 08 */}
              <section className="mb-10">
                <SectionNum n="08" />
                <SectionTitle>PCU-Based Traffic Density</SectionTitle>
                <h3 className="text-sm font-bold text-white font-mono mb-3">Making Different Vehicles Comparable</h3>
                <p className="text-sm leading-relaxed text-gray-300 font-mono mb-5">
                  UrbanEye uses <span className="text-white">Passenger Car Unit (PCU)</span> weighting to represent the relative effect of
                  different vehicle types on traffic load.
                </p>
                <DataTable
                  headers={['Vehicle', 'PCU Weight']}
                  rows={[
                    ['Bike', '0.75'],
                    ['Bicycle', '0.75'],
                    ['Car', '2.00'],
                    ['Bus', '4.00'],
                    ['Truck', '4.00'],
                  ]}
                />
                <Formula>Density = Σ (Vehicle Count × PCU Weight)</Formula>
                <h3 className="text-sm font-bold text-white font-mono mb-3 mt-5">Example</h3>
                <p className="text-sm leading-relaxed text-gray-300 font-mono mb-3">Suppose a lane contains:</p>
                <BulletList items={['4 Bikes', '3 Cars', '1 Bus']} />
                <Formula>Density = (4 × 0.75) + (3 × 2) + (1 × 4)</Formula>
                <Formula>Density = 3 + 6 + 4 = 13</Formula>
                <p className="text-sm leading-relaxed text-gray-300 font-mono">
                  Instead of simply reporting eight vehicles, UrbanEye represents the lane using a weighted traffic load of 13 PCU units.
                </p>
              </section>

              {/* 09 */}
              <section className="mb-10">
                <SectionNum n="09" />
                <SectionTitle>Lane-Wise Traffic Analysis</SectionTitle>
                <p className="text-sm leading-relaxed text-gray-300 font-mono mb-5">
                  Detected vehicles are associated with the appropriate traffic lane based on their position within the defined ROI. This
                  allows UrbanEye to maintain separate traffic values for each approach.
                </p>
                <StatGrid
                  cols="grid-cols-2 sm:grid-cols-4"
                  items={[
                    { title: 'Lane 1', sub: 'Density 13' },
                    { title: 'Lane 2', sub: 'Density 6' },
                    { title: 'Lane 3', sub: 'Density 21' },
                    { title: 'Lane 4', sub: 'Density 0' },
                  ]}
                />
                <p className="text-sm leading-relaxed text-gray-300 font-mono">
                  This lane-wise information becomes the primary input for adaptive signal timing.
                </p>
              </section>

              {/* 10 */}
              <section className="mb-10">
                <SectionNum n="10" />
                <SectionTitle>Adaptive Green Signal Timing</SectionTitle>
                <p className="text-sm leading-relaxed text-gray-300 font-mono mb-5">
                  UrbanEye does not use one fixed green duration for every lane. Instead, the green time is calculated according to the
                  traffic density detected in that lane.
                </p>
                <Formula big>GreenTime = T_BASE + (K × Density)</Formula>
                <div className="mb-5" />
                <DataTable
                  headers={['Parameter', 'Value']}
                  rows={[
                    ['Base Time', '2 seconds'],
                    ['K', '1.5 seconds'],
                    ['Minimum Green Time', '0 seconds'],
                    ['Maximum Green Time', '90 seconds'],
                  ]}
                />
                <h3 className="text-sm font-bold text-white font-mono mb-3">Example</h3>
                <p className="text-sm leading-relaxed text-gray-300 font-mono mb-3">For a lane with a density of 13:</p>
                <Formula>GreenTime = 2 + (1.5 × 13)</Formula>
                <Formula>GreenTime = 21.5 seconds</Formula>
                <p className="text-sm leading-relaxed text-gray-300 font-mono">
                  Therefore, the system can assign approximately 22 seconds of green time to that lane. A lane with greater traffic density
                  receives a longer green duration.
                </p>
              </section>

              {/* 11 */}
              <section className="mb-10">
                <SectionNum n="11" />
                <SectionTitle>Empty Lane Handling</SectionTitle>
                <p className="text-sm leading-relaxed text-gray-300 font-mono mb-5">
                  UrbanEye also considers situations where no vehicles are detected in a lane. When the traffic density is zero, the current
                  implementation can assign zero green time to that phase.
                </p>
                <Formula>Density = 0 → GreenTime = 0</Formula>
                <p className="text-sm leading-relaxed text-gray-300 font-mono">
                  This allows an empty signal phase to be skipped instead of giving green time to a lane where no traffic is present.
                </p>
              </section>

              {/* 12 */}
              <section className="mb-10">
                <SectionNum n="12" />
                <SectionTitle>AI and Manual Signal Control</SectionTitle>
                <h3 className="text-sm font-bold text-white font-mono mb-3">AI Mode</h3>
                <p className="text-sm leading-relaxed text-gray-300 font-mono mb-5">
                  In AI mode, signal timing is automatically determined using the detected traffic information and adaptive signal
                  algorithm.
                </p>
                <FlowBox items={['Vehicle Detection', 'Traffic Density', 'Signal Algorithm', 'Automatic Green Time']} />
                <h3 className="text-sm font-bold text-white font-mono mb-3">Manual Mode</h3>
                <p className="text-sm leading-relaxed text-gray-300 font-mono">
                  In manual mode, an authorized operator can select a particular lane and force it to green when required. This can be
                  useful during traffic incidents, road closures, emergencies, or system testing.
                </p>
              </section>

              {/* 13 */}
              <section className="mb-10">
                <SectionNum n="13" />
                <SectionTitle>Emergency Vehicle Priority</SectionTitle>
                <p className="text-sm leading-relaxed text-gray-300 font-mono mb-5">
                  Normal traffic optimization is temporarily overridden when an emergency situation requires immediate priority.
                </p>
                <StatGrid
                  cols="grid-cols-3"
                  items={[
                    { icon: '🚑', title: 'Ambulance' },
                    { icon: '🚒', title: 'Fire Truck' },
                    { icon: '🚓', title: 'Police' },
                  ]}
                />
                <p className="text-sm leading-relaxed text-gray-300 font-mono mb-5">
                  When an emergency event is triggered, the required lane can receive priority over the normal signal sequence.
                </p>
                <div className="rounded-xl border border-white/10 bg-white/5 p-5">
                  <p className="text-xs font-mono uppercase tracking-wider text-gray-400 mb-2">Normal Mode</p>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 mb-4">
                    {['Lane 1 → RED', 'Lane 2 → GREEN', 'Lane 3 → RED', 'Lane 4 → RED'].map((t, i) => (
                      <div key={i} className="group rounded-lg border border-white/10 bg-white/5 px-3 py-2 text-center text-xs font-mono">
                        <GradText className="font-mono" restColor="var(--pdm-grad-rest-dim, #d1d5db)">{t}</GradText>
                      </div>
                    ))}
                  </div>
                  <hr className="border-white/10 mb-4" />
                  <p className="text-xs font-mono uppercase tracking-wider text-gray-400 mb-2">Emergency detected on Lane 1</p>
                  <div className="grid grid-cols-2 gap-2">
                    <div className="rounded-lg border border-green-400/30 bg-green-400/10 px-3 py-2 text-center text-xs font-mono text-green-300 font-bold">
                      Lane 1 → GREEN PRIORITY
                    </div>
                    <div className="group rounded-lg border border-white/10 bg-white/5 px-3 py-2 text-center text-xs font-mono">
                      <GradText className="font-mono" restColor="var(--pdm-grad-rest-dim, #d1d5db)">Other lanes → RED</GradText>
                    </div>
                  </div>
                </div>
              </section>

              {/* 14 */}
              <section className="mb-10">
                <SectionNum n="14" />
                <SectionTitle>Ambulance Tracking</SectionTitle>
                <p className="text-sm leading-relaxed text-gray-300 font-mono mb-3">
                  UrbanEye includes a dedicated interface for emergency vehicle management. The system displays ambulance locations, traffic
                  intersections, hospitals, and traffic congestion.
                </p>
                <p className="text-sm leading-relaxed text-gray-300 font-mono">
                  The operator can select an available ambulance and choose the destination hospital. This allows the system to move beyond
                  simply detecting an emergency vehicle and instead support its movement through the traffic network.
                </p>
              </section>

              {/* 15 */}
              <section className="mb-10">
                <SectionNum n="15" />
                <SectionTitle>Green Wave</SectionTitle>
                <p className="text-sm leading-relaxed text-gray-300 font-mono mb-5">
                  The Green Wave mechanism is designed to provide priority movement for emergency vehicles across successive intersections.
                </p>
                <FlowBox items={['Ambulance', 'Intersection 1 → GREEN', 'Intersection 2 → GREEN', 'Intersection 3 → GREEN', 'Hospital']} />
                <p className="text-sm leading-relaxed text-gray-300 font-mono">
                  After selecting the ambulance and destination, the route is generated through the relevant intersections. The
                  corresponding traffic signals can then be coordinated to reduce unnecessary stopping along the route.
                </p>
              </section>

              {/* 16 */}
              <section className="mb-10">
                <SectionNum n="16" />
                <SectionTitle>Real-Time Monitoring Dashboard</SectionTitle>
                <p className="text-sm leading-relaxed text-gray-300 font-mono mb-5">
                  The UrbanEye monitoring dashboard brings the traffic detection, signal control, and system-status information together in
                  a single interface.
                </p>
                <div className="grid sm:grid-cols-3 gap-3">
                  {[
                    {
                      title: 'Vehicle Information',
                      items: ['Total vehicle count', 'Vehicle categories', 'Lane-wise counts', 'Traffic density'],
                    },
                    {
                      title: 'Signal Information',
                      items: ['Current signal phase', 'Green duration', 'Remaining phase time', 'AI / Manual mode'],
                    },
                    { title: 'System Information', items: ['Node health', 'Throughput', 'Waiting time', 'Emergency events'] },
                  ].map((col, i) => (
                    <div key={i} className="group rounded-xl border border-white/10 bg-white/5 p-4">
                      <GradText as="h4" className="text-sm font-bold font-mono mb-2">
                        {col.title}
                      </GradText>
                      <ul className="space-y-1">
                        {col.items.map((it, j) => (
                          <li key={j} className="text-xs font-mono text-gray-400">
                            {it}
                          </li>
                        ))}
                      </ul>
                    </div>
                  ))}
                </div>
              </section>

              {/* 17 */}
              <section className="mb-10">
                <SectionNum n="17" />
                <SectionTitle>Real-Time Backend Communication</SectionTitle>
                <p className="text-sm leading-relaxed text-gray-300 font-mono mb-5">
                  UrbanEye uses FastAPI for backend services and React for the web interface. Traffic information is transmitted through
                  WebSocket communication so that the dashboard can receive continuous updates without repeatedly refreshing the page.
                </p>
                <div className="flex flex-wrap gap-2">
                  {[
                    'Vehicle Counts',
                    'Vehicle Types',
                    'Signal States',
                    'Green Times',
                    'Emergency Status',
                    'Waiting History',
                    'Traffic Efficiency',
                  ].map((tag, i) => (
                    <span key={i} className="group px-3 py-1.5 rounded-full text-xs font-mono border border-white/10 bg-white/5">
                      <GradText className="font-mono" restColor="var(--pdm-grad-rest-dim, #d1d5db)">{tag}</GradText>
                    </span>
                  ))}
                </div>
              </section>

              {/* 18 */}
              <section className="mb-10">
                <SectionNum n="18" />
                <SectionTitle>Live Video Processing</SectionTitle>
                <p className="text-sm leading-relaxed text-gray-300 font-mono mb-5">
                  The live processing backend provides a browser-based workflow for uploading traffic videos, defining ROIs, starting
                  detection, and viewing the resulting annotated video stream.
                </p>
                <div className="grid sm:grid-cols-2 gap-3">
                  {[
                    { n: '01', title: 'Upload', body: 'Upload one or more traffic videos.' },
                    { n: '02', title: 'ROI', body: 'Define the relevant road region.' },
                    { n: '03', title: 'Start', body: 'Start the detection threads.' },
                    { n: '04', title: 'Detect', body: 'YOLOv8 identifies vehicles.' },
                    { n: '05', title: 'Track', body: 'ByteTrack maintains vehicle IDs.' },
                    { n: '06', title: 'Stream', body: 'Annotated frames are returned to the browser.' },
                    { n: '07', title: 'Analyze', body: 'Traffic information is continuously updated.' },
                  ].map((s) => (
                    <div key={s.n} className="group rounded-xl border border-white/10 bg-white/5 p-4">
                      <div className="text-xs font-mono text-blue-300 mb-1">{s.n}</div>
                      <GradText as="div" className="text-sm font-bold font-mono mb-1">
                        {s.title}
                      </GradText>
                      <p className="text-xs font-mono text-gray-400">{s.body}</p>
                    </div>
                  ))}
                </div>
              </section>

              {/* 19 */}
              <section className="mb-10">
                <SectionNum n="19" />
                <SectionTitle>Helmet Detection</SectionTitle>
                <p className="text-sm leading-relaxed text-gray-300 font-mono mb-3">
                  UrbanEye also includes a separate AI-based helmet detection module. Users can upload traffic footage and allow the system
                  to analyze two-wheeler riders for helmet compliance.
                </p>
                <p className="text-sm leading-relaxed text-gray-300 font-mono">
                  The detection results are presented through the web interface together with the generated report. This demonstrates how
                  the UrbanEye platform can accommodate additional computer-vision applications related to traffic safety and monitoring.
                </p>
              </section>

              {/* 20 */}
              <section className="mb-10">
                <SectionNum n="20" />
                <SectionTitle>Traffic Analytics</SectionTitle>
                <p className="text-sm leading-relaxed text-gray-300 font-mono mb-5">
                  The Analytics section converts collected traffic information into useful visual insights. Instead of examining individual
                  detections, operators can use the analytics dashboard to understand overall traffic behavior and system performance.
                </p>
                <StatGrid
                  cols="grid-cols-2 sm:grid-cols-3"
                  items={[
                    { title: 'Traffic Volume' },
                    { title: 'Vehicle Distribution' },
                    { title: 'Lane Performance' },
                    { title: 'Waiting-Time Trends' },
                    { title: 'Emergency Events' },
                    { title: 'Traffic Efficiency' },
                  ]}
                />
              </section>

              {/* 21 */}
              <section className="mb-10">
                <SectionNum n="21" />
                <SectionTitle>Sustainability Dashboard</SectionTitle>
                <p className="text-sm leading-relaxed text-gray-300 font-mono mb-5">
                  Traffic optimization can provide benefits beyond reducing waiting time. When vehicles spend less time waiting
                  unnecessarily, fuel consumption and vehicle idling can potentially be reduced.
                </p>
                <StatGrid
                  cols="grid-cols-2 sm:grid-cols-4"
                  items={[
                    { title: 'CO₂', sub: 'Emissions Avoided' },
                    { title: 'Fuel', sub: 'Fuel Saved' },
                    { title: 'Time', sub: 'Commuter Time Saved' },
                    { title: 'SDGs', sub: 'Sustainable Development' },
                  ]}
                />
                <p className="text-sm leading-relaxed text-gray-300 font-mono">
                  The dashboard connects these indicators with relevant Sustainable Development Goals related to sustainable cities,
                  innovation, health, and climate action.
                </p>
              </section>

              {/* 22 */}
              <section className="mb-10">
                <SectionNum n="22" />
                <SectionTitle>3D Traffic Visualization</SectionTitle>
                <p className="text-sm leading-relaxed text-gray-300 font-mono mb-3">
                  The frontend also provides a three-dimensional representation of the traffic intersection using Three.js. This provides an
                  alternative way to visualize the intersection, traffic conditions, and signal states.
                </p>
                <p className="text-sm leading-relaxed text-gray-300 font-mono">
                  The 3D view is particularly useful during demonstrations and provides a foundation for future improvements in traffic
                  simulation and visualization.
                </p>
              </section>

              {/* 23 */}
              <section className="mb-10">
                <SectionNum n="23" />
                <SectionTitle>City-Level Emergency View</SectionTitle>
                <p className="text-sm leading-relaxed text-gray-300 font-mono mb-3">
                  The Google Maps-based interface provides a wider view of the traffic network. It can display traffic intersections,
                  hospitals, emergency vehicles, congestion information, and emergency routes.
                </p>
                <p className="text-sm leading-relaxed text-gray-300 font-mono">
                  This creates a connection between individual intersection management and network-level emergency response.
                </p>
              </section>

              {/* 24 */}
              <section className="mb-10">
                <SectionNum n="24" />
                <SectionTitle>User Roles</SectionTitle>
                <p className="text-sm leading-relaxed text-gray-300 font-mono mb-5">
                  UrbanEye provides role-based access so that different users receive different levels of control over the system.
                </p>
                <DataTable
                  headers={['Role', 'Access']}
                  rows={[
                    ['Admin', 'Full access to monitoring and control'],
                    ['Operator', 'Monitoring, signal control and emergency corridor'],
                    ['Viewer', 'Read-only dashboards'],
                  ]}
                />
              </section>

              {/* 25 */}
              <section className="mb-10">
                <SectionNum n="25" />
                <SectionTitle>System Architecture</SectionTitle>
                <p className="text-sm leading-relaxed text-gray-300 font-mono mb-5">
                  The UrbanEye architecture can be divided into five major layers, with each layer handling a different part of the
                  traffic-management process.
                </p>
                <div className="flex flex-col items-center gap-1.5">
                  {[
                    { title: 'CAMERA LAYER', sub: 'Traffic Video / CCTV' },
                    { title: 'COMPUTER VISION LAYER', sub: 'YOLOv8 + OpenCV + ROI + ByteTrack' },
                    { title: 'TRAFFIC INTELLIGENCE', sub: 'Classification + PCU + Density + Signal Calculation' },
                    { title: 'CONTROL LAYER', sub: 'Adaptive Signals + Emergency Green Wave + Manual Mode' },
                    { title: 'PRESENTATION LAYER', sub: 'React + Tailwind + Maps + Analytics' },
                  ].map((l, i, arr) => (
                    <div key={i} className="flex flex-col items-center gap-1.5 w-full max-w-md">
                      <div className="group w-full text-center rounded-lg border border-white/10 bg-white/5 px-4 py-3">
                        <GradText
                          as="div"
                          className="text-sm font-bold font-mono"
                          style={{ fontFamily: "'Orbitron',monospace" }}
                        >
                          {l.title}
                        </GradText>
                        <div className="text-[11px] text-gray-400 font-mono mt-0.5">{l.sub}</div>
                      </div>
                      {i < arr.length - 1 && <span className="text-blue-300 text-2xl leading-none font-bold">↓</span>}
                    </div>
                  ))}
                </div>
              </section>

              {/* 26 */}
              <section className="mb-10">
                <SectionNum n="26" />
                <SectionTitle>Technology Stack</SectionTitle>
                <StatGrid
                  cols="grid-cols-2 sm:grid-cols-5"
                  items={[
                    { title: 'YOLOv8', sub: 'Vehicle Detection' },
                    { title: 'ByteTrack', sub: 'Object Tracking' },
                    { title: 'OpenCV', sub: 'Video Processing & ROI' },
                    { title: 'Python', sub: 'AI & Traffic Engine' },
                    { title: 'FastAPI', sub: 'Backend Services' },
                    { title: 'React', sub: 'Web Interface' },
                    { title: 'Tailwind CSS', sub: 'UI Design' },
                    { title: 'WebSocket', sub: 'Real-Time Communication' },
                    { title: 'Google Maps', sub: 'Route Visualization' },
                    { title: 'Three.js', sub: '3D Visualization' },
                  ]}
                />
              </section>

              {/* 27 */}
              <section className="mb-10">
                <SectionNum n="27" />
                <SectionTitle>Single Camera to Smart Intersection</SectionTitle>
                <h3 className="text-sm font-bold text-white font-mono mb-3">Single Camera</h3>
                <FlowBox
                  items={['One Traffic Video', 'Vehicle Detection', 'Vehicle Tracking', 'Vehicle Count', 'Traffic Density', 'Green Time']}
                />
                <h3 className="text-sm font-bold text-white font-mono mb-3">Multi-Camera</h3>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-5">
                  {['Camera 1', 'Camera 2', 'Camera 3', 'Camera 4'].map((c, i) => (
                    <div key={i} className="group rounded-xl border border-white/10 bg-white/5 p-4 text-center text-sm font-mono">
                      <GradText className="font-mono">{c}</GradText>
                    </div>
                  ))}
                </div>
                <p className="text-sm leading-relaxed text-gray-300 font-mono">
                  The multi-camera configuration allows the four approaches of an intersection to be monitored simultaneously.
                </p>
              </section>

              {/* 28 */}
              <section className="mb-10">
                <SectionNum n="28" />
                <SectionTitle>What Happens Every Second?</SectionTitle>
                <p className="text-sm leading-relaxed text-gray-300 font-mono mb-5">
                  During operation, UrbanEye continuously repeats the following processing cycle so that the traffic decision can respond to
                  changing road conditions.
                </p>
                <div className="grid sm:grid-cols-2 gap-2">
                  {[
                    'Read video frame',
                    'Apply ROI',
                    'Detect vehicles',
                    'Track vehicles',
                    'Classify vehicle types',
                    'Assign vehicles to lanes',
                    'Calculate PCU density',
                    'Calculate green time',
                    'Update signal state',
                    'Send information to dashboard',
                    'Process next frame',
                  ].map((t, i) => (
                    <div
                      key={i}
                      className="group rounded-lg border border-white/10 bg-white/5 px-3 py-2 text-xs font-mono flex items-center gap-2"
                    >
                      <span className="text-blue-300 font-bold">{String(i + 1).padStart(2, '0')}</span>
                      <GradText className="font-mono" restColor="var(--pdm-grad-rest-dim, #d1d5db)">{t}</GradText>
                    </div>
                  ))}
                </div>
              </section>

              {/* 29 */}
              <section className="mb-10">
                <SectionNum n="29" />
                <SectionTitle>Why UrbanEye?</SectionTitle>
                <div className="grid sm:grid-cols-2 gap-3 mb-5">
                  <div className="group rounded-xl border border-white/10 bg-white/5 p-4">
                    <span className="text-[11px] font-mono uppercase tracking-wider text-gray-400">Traditional Traffic Signal</span>
                    <GradText as="h3" className="text-sm font-bold font-mono mt-1 mb-1.5">
                      &ldquo;How much time has passed?&rdquo;
                    </GradText>
                    <p className="text-xs font-mono text-gray-400">Fixed timing regardless of current traffic.</p>
                  </div>
                  <div className="group rounded-xl border border-blue-400/30 bg-blue-400/5 p-4">
                    <span className="text-[11px] font-mono uppercase tracking-wider text-blue-300">UrbanEye</span>
                    <GradText as="h3" className="text-sm font-bold font-mono mt-1 mb-1.5">
                      &ldquo;How much traffic is actually waiting?&rdquo;
                    </GradText>
                    <p className="text-xs font-mono text-gray-400">Signal timing responds to the detected traffic conditions.</p>
                  </div>
                </div>
                <p className="text-sm leading-relaxed text-gray-300 font-mono">
                  This difference represents the central idea behind UrbanEye. Instead of treating every lane equally, the system considers
                  vehicle presence, vehicle type, traffic density, lane demand, and emergency situations before making a signal decision.
                </p>
              </section>

              {/* 30 */}
              <section className="mb-2">
                <SectionNum n="30" />
                <SectionTitle>The Bigger Picture</SectionTitle>
                <p className="text-sm leading-relaxed text-gray-300 font-mono mb-3">
                  UrbanEye brings together computer vision, object tracking, traffic-density estimation, adaptive signal control, emergency
                  response, web technologies, mapping, analytics, and sustainability monitoring into a single platform.
                </p>
                <p className="text-sm leading-relaxed text-gray-300 font-mono mb-6">
                  The current implementation provides a foundation using recorded traffic footage and simulated traffic-control scenarios.
                  The architecture is designed so that the detection engine can later be connected to actual CCTV feeds and, eventually,
                  physical traffic signal controllers.
                </p>

                <div className="rounded-2xl border border-white/10 bg-white/5 px-6 py-10 text-center">
                  <div className="text-2xl sm:text-3xl font-black mb-4 tracking-wider" style={{ fontFamily: "'Orbitron',monospace" }}>
                    <span className="text-white">URBAN</span>
                    <span
                      style={{
                        background: 'linear-gradient(135deg,#00f5ff,#8000ff)',
                        WebkitBackgroundClip: 'text',
                        WebkitTextFillColor: 'transparent',
                      }}
                    >
                      EYE
                    </span>
                  </div>
                  <h3 className="text-base sm:text-lg font-bold text-white font-mono leading-relaxed">
                    See the traffic, understand the traffic, make the signal respond
                  </h3>
                </div>
              </section>

              {/* ROUND_CONTENT_END */}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
