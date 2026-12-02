import { useRef, useMemo, useState, useEffect, memo } from 'react';
import { Canvas, useFrame } from '@react-three/fiber';
import { OrbitControls, Sky } from '@react-three/drei';
import * as THREE from 'three';
import { useTheme } from '../../theme.js';
import { post } from '../../config.js';
import Icon from '../ui/Icon.jsx';
import AutoMerge from './AutoMerge.jsx';

// Camera positions per lane. Index order MUST match the app-wide canonical
// lane order used everywhere else (useTrafficData.js LANE_DIRS and the
// dashboards): [North, South, East, West] — i.e. signals[0] is North,
// signals[3] is West. getPos/VEHICLE_ROT/POLE_CONFIGS below all follow this
// same order so a given lane index always means the same real-world
// approach across the pole lights, the vehicles, and the rest of the app.
const CAMERA_CONFIGS = [
  { name: 'North',  position: [0,   6.5,  15],  lookAt: [0, 0, 0], color: '#00f5ff', dir: '↓' },
  { name: 'South',  position: [0,   6.5, -15],  lookAt: [0, 0, 0], color: '#8040ff', dir: '↑' },
  { name: 'East',   position: [15,  6.5,   0],  lookAt: [0, 0, 0], color: '#00ff88', dir: '←' },
  { name: 'West',   position: [-15, 6.5,   0],  lookAt: [0, 0, 0], color: '#ffcc00', dir: '→' },
];

// Fixed default overview position for the main camera. Scaled up to match
// the bigger ground plane/road below (was tuned for a 15-unit road) so the
// whole widened intersection still fits comfortably in frame. This is
// intentionally NOT tied to the active lane, so the view no longer
// snaps/resets every time a different lane gets the green signal.
const DEFAULT_MAIN_CAMERA = { position: [-7.7, 6.4, 7.7], fov: 42 };

// Ground footprint — bumped up so the wider 4-lane road and the bigger
// houses along it both have room to breathe.
const ROAD_LEN   = 22; // full length of each straight road span
const PLAZA_SIZE = 22; // sidewalk / plaza footprint

// Road cross-section — was a single lane each way (2 lanes total, 2.2 wide).
// Now 2 lanes per direction (4 lanes total) split by a raised center median.
const ROAD_HALF         = 1.4;                            // half-width of the full road (kept fixed)
const MEDIAN_HALF        = 0.08;                          // half-width of the center divider (narrowed from 0.15)
const LANE_WIDTH        = (ROAD_HALF - MEDIAN_HALF) / 2;   // width of one lane — widens slightly to fill the space the narrower median frees up
const ROAD_WIDTH        = ROAD_HALF * 2;                  // 2.8 total road width
const LANE_DIVIDER_X    = MEDIAN_HALF + LANE_WIDTH;       // dashed line between the 2 lanes on the same side
const LANE_CENTER_INNER = MEDIAN_HALF + LANE_WIDTH / 2;   // inner lane centerline
const LANE_CENTER_OUTER = MEDIAN_HALF + LANE_WIDTH * 1.5; // outer lane centerline

// Turns vehicle spawning on/off without touching the LaneVehicle
// model/component itself. Traffic now spawns on all 4 approaches.
const SHOW_VEHICLES = true;

// Where a vehicle's front bumper stops on red — expressed as a fraction (t)
// of the approach. `position` from getPos() is a vehicle's BODY CENTER, not
// its bumper — the largest models (bus/truck, ~0.6 local length x the 1.6
// BASE_SCALE below) extend roughly another 0.48 world units ahead of that
// center in their direction of travel. So clearing the crosswalk band means
// clearing CROSSWALK_OUTER_EDGE (~2.34 world units from center) PLUS that
// body-length allowance, not just the edge itself — 0.387 only accounted
// for the edge and still left the front bumper sitting on the stripes.
// 0.367 adds the body-length clearance so even the longest vehicles stop
// fully behind the crosswalk. Vehicles that have already crossed this
// point when the light turns red are allowed to finish crossing instead of
// freezing mid-intersection.
const STOP_T   = 0.367;
// Minimum bumper-to-bumper spacing (in the same t-units) enforced between
// a vehicle and whichever one is queued directly ahead of it. Much tighter
// than the ~0.25 cruising spacing cars start with, so a stopped queue
// compresses realistically instead of just freezing at cruising gaps.
const CAR_GAP  = 0.07;
// How close to the stop line (in the same t-units used by STOP_T) a
// vehicle has to already be at the moment its light turns yellow before
// it's allowed to keep going instead of joining the queue. Real drivers
// this close are already committed — braking here would just stop them
// on top of the crosswalk — so they clear the intersection instead.
// Vehicles further back than this still have room to brake comfortably,
// so they start slowing for the line right away rather than cruising
// through on yellow and slamming to a stop the instant it goes red.
// Average spawn spacing is ~0.1 t-units apart (1 / VEHICLES_PER_SUBLANE),
// so this window is sized to usually catch just the single closest
// vehicle, occasionally two when they happen to be spaced tighter.
const YELLOW_CLEARANCE_ZONE = 0.1;

// ── Night sky — starfield filling the empty space around the horizon in
// the intersection view. Lives outside the scene's gentle sway group so
// the sky itself stays put while the ground subtly rocks.
//
// NOTE on placement: the main camera sits at DEFAULT_MAIN_CAMERA.position
// (elevated, pitched down ~32° to look at the origin) with only a 42°
// vertical FOV — so the visible band is entirely below true horizontal.
// What reads as "sky" in the card is really just the background showing
// through just above the treeline, a fairly shallow slice. Placing stars
// at a large radius AND a large height (the naive "dome in the sky"
// approach) puts them well outside that slice entirely. Instead these are
// kept at a moderate radius, in two thin bands (just above roof height,
// and mirrored just below the ground plane) so they land in whatever part
// of the visible frustum is actually empty background — above the
// rooftops or peeking in past the road's edge. ───────────────────────────
function Starfield({ visible = true }) {
  const pointsRef = useRef();
  const materialRef = useRef();

  const { positions, sizes } = useMemo(() => {
    const COUNT = 280;
    const pos = new Float32Array(COUNT * 3);
    const siz = new Float32Array(COUNT);
    for (let i = 0; i < COUNT; i++) {
      const theta = Math.random() * Math.PI * 2;       // full circle around the scene
      const radius = 12 + Math.random() * 22;          // just past the houses/trees (~7-10 out)
      // Two thin bands — just above roof height, and mirrored below the
      // ground plane — instead of only one side of the horizon.
      const above = Math.random() < 0.5;
      const height = above
        ? 0.5 + Math.random() * 6
        : -(0.5 + Math.random() * 6);
      pos[i * 3]     = radius * Math.cos(theta);
      pos[i * 3 + 1] = height;
      pos[i * 3 + 2] = radius * Math.sin(theta);
      siz[i] = 0.15 + Math.random() * 0.35;
    }
    return { positions: pos, sizes: siz };
  }, []);

  return (
    <points ref={pointsRef} visible={visible}>
      <bufferGeometry>
        <bufferAttribute attach="attributes-position" count={positions.length / 3} array={positions} itemSize={3} />
        <bufferAttribute attach="attributes-size" count={sizes.length} array={sizes} itemSize={1} />
      </bufferGeometry>
      <pointsMaterial
        ref={materialRef}
        size={0.12}
        sizeAttenuation
        color="#dbe8ff"
        transparent
        opacity={1}
        depthWrite={false}
        fog={false}
      />
    </points>
  );
}

function NightSkyImpl({ visible }) {
  return <Starfield visible={visible} />;
}
// Static scenery: memoized so the scene's twice-a-second re-renders
// (signal/countdown updates) skip reconciling it entirely.
const NightSky = memo(NightSkyImpl);

// ── Cheap canvas-generated lit-window texture for a house facade ─────────────
function useHouseWindowTexture(wallColor, winColor, seed) {
  return useMemo(() => {
    const canvas = document.createElement('canvas');
    const W = 32, H = 24;
    canvas.width = W; canvas.height = H;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = wallColor;
    ctx.fillRect(0, 0, W, H);
    let s = seed || 1;
    const rand = () => { s = (s * 9301 + 49297) % 233280; return s / 233280; };
    // two lit windows, occasionally one dark
    [6, 20].forEach((cx) => {
      const lit = rand() > 0.1;
      ctx.fillStyle = lit ? winColor : 'rgba(0,0,0,0.4)';
      ctx.globalAlpha = lit ? 0.55 + rand() * 0.15 : 0.5;
      ctx.fillRect(cx, 6, 8, 10);
      ctx.strokeStyle = 'rgba(0,0,0,0.5)';
      ctx.lineWidth = 1;
      ctx.strokeRect(cx, 6, 8, 10);
    });
    ctx.globalAlpha = 1;
    return new THREE.CanvasTexture(canvas);
  }, [wallColor, winColor, seed]);
}

// ── Small residential house — pitched roof, door, lit windows, porch light ───
function HouseImpl({ position, rot, wall, roof, door, win, seed }) {
  const tex = useHouseWindowTexture(wall, win, seed);
  const s = seed || 1;
  const hasChimney = s % 2 === 0;
  const hasHedge = s % 3 !== 0;

  // Deterministic per-house size factor so neighboring houses read as genuinely
  // different builds — some noticeably bigger, some smaller — instead of
  // identical copies stamped down a straight row.
  const S = useMemo(() => {
    let rs = s * 37 + 11;
    const rnd = () => { rs = (rs * 9301 + 49297) % 233280; return rs / 233280; };
    // Bumped up (was 0.7x–1.1x) — houses now read as noticeably bigger.
    // ARM_OUT/ARM_IN spacing and the fence/lawn offsets below were widened
    // to match so bigger houses still have clear air between neighbors.
    return 1.15 + rnd() * 0.5; // 1.15x – 1.65x of the base size below
  }, [s]);

  const wallW = 0.55 * S, wallH = 0.44 * S, wallD = 0.48 * S;
  const lawnW = 0.85 * S, lawnD = 0.78 * S;
  const roofR = 0.38 * S, roofH = 0.28 * S, roofYOff = 0.14 * S;
  const chimW = 0.05 * S, chimH = 0.22 * S;
  const chimPosX = 0.13 * S, chimPosY = wallH + 0.28 * S, chimPosZ = -0.09 * S;
  const doorW = 0.095 * S, doorH = 0.23 * S, doorD = 0.015 * S;
  const doorPosX = 0.03 * S, doorPosY = 0.115 * S, doorPosZOff = 0.007 * S;
  const porchR = 0.017 * S;
  const porchPosX = -0.15 * S, porchPosY = 0.23 * S, porchPosZOff = 0.007 * S;
  const hedgeW = wallW + 0.09 * S, hedgeH = 0.1 * S, hedgeD = 0.075 * S;
  const hedgePosY = 0.05 * S, hedgePosZOff = 0.13 * S;

  return (
    <group position={[position[0], 0, position[1]]} rotation={[0, rot, 0]}>
      {/* lawn patch */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.028, 0]}>
        <planeGeometry args={[lawnW, lawnD]} />
        <meshStandardMaterial color="#123018" roughness={0.95} />
      </mesh>

      {/* walls */}
      <mesh position={[0, wallH / 2, 0]}>
        <boxGeometry args={[wallW, wallH, wallD]} />
        <meshStandardMaterial map={tex} emissiveMap={tex} emissive={win} emissiveIntensity={0.35} color="#ffffff" roughness={0.85} metalness={0.05} />
      </mesh>

      {/* pitched (hip) roof */}
      <mesh position={[0, wallH + roofYOff, 0]} rotation={[0, Math.PI / 4, 0]}>
        <coneGeometry args={[roofR, roofH, 4]} />
        <meshStandardMaterial color={roof} roughness={0.75} />
      </mesh>

      {hasChimney && (
        <mesh position={[chimPosX, chimPosY, chimPosZ]}>
          <boxGeometry args={[chimW, chimH, chimW]} />
          <meshStandardMaterial color="#3a2a22" roughness={0.9} />
        </mesh>
      )}

      {/* front door */}
      <mesh position={[doorPosX, doorPosY, -wallD / 2 - doorPosZOff]}>
        <boxGeometry args={[doorW, doorH, doorD]} />
        <meshStandardMaterial color={door} roughness={0.55} />
      </mesh>

      {/* porch light */}
      <mesh position={[porchPosX, porchPosY, -wallD / 2 - porchPosZOff]}>
        <sphereGeometry args={[porchR, 6, 6]} />
        <meshStandardMaterial color="#ffe9a0" emissive="#ffdf8a" emissiveIntensity={2.2} />
      </mesh>

      {/* small front hedge */}
      {hasHedge && (
        <mesh position={[0, hedgePosY, -wallD / 2 - hedgePosZOff]}>
          <boxGeometry args={[hedgeW, hedgeH, hedgeD]} />
          <meshStandardMaterial color="#173a20" roughness={0.9} />
        </mesh>
      )}
    </group>
  );
}
// Static scenery: memoized so the scene's twice-a-second re-renders
// (signal/countdown updates) skip reconciling it entirely.
const House = memo(HouseImpl);

// Palette rotates across houses so a lined street doesn't look copy-pasted
const HOUSE_PALETTE = [
  { wall: '#3a3244', roof: '#8a3b3b', door: '#c96a3b', win: '#ffe9b8' },
  { wall: '#2f3a44', roof: '#3b5f8a', door: '#e0ded6', win: '#c2ecff' },
  { wall: '#443a2f', roof: '#5a7a3b', door: '#f0c05a', win: '#ffe8b8' },
  { wall: '#2f4438', roof: '#8a6a3b', door: '#e0ded6', win: '#b8ffe0' },
  { wall: '#442f3a', roof: '#3b3b6a', door: '#f0a05a', win: '#ffc9e5' },
  { wall: '#333a44', roof: '#6a4b3b', door: '#d9c48a', win: '#fff0c2' },
];

// Facing rotation (rad, Y) so a house's default -Z front (door side) faces the road.
const FACE_POS_X = -Math.PI / 2; // door faces +x
const FACE_NEG_X =  Math.PI / 2; // door faces -x
const FACE_POS_Z =  Math.PI;     // door faces +z
const FACE_NEG_Z =  0;           // door faces -z

function houseRow(alongIsZ, lateral, alongValues, rot, seedStart) {
  return alongValues.map((along, i) => {
    const seed = seedStart + i * 5 + 3;
    // Small deterministic jitter per house — some sit a bit closer to the curb,
    // some a bit further along — so the row reads as an actual street, not a grid.
    let js = seed * 19 + 5;
    const jrand = () => { js = (js * 9301 + 49297) % 233280; return js / 233280; };
    const lateralJitter = (jrand() - 0.5) * 0.14;
    const alongJitter    = (jrand() - 0.5) * 0.12;
    const lat = lateral + lateralJitter;
    const alg = along + alongJitter;
    const pos = alongIsZ ? [lat, alg] : [alg, lat];
    const pal = HOUSE_PALETTE[(seedStart + i) % HOUSE_PALETTE.length];
    return { pos, rot, seed, ...pal };
  });
}

// Wider, even spacing (step bumped from 1.45 to 1.9, start pushed out from
// 2.3 to 2.9) so the now-bigger houses still have clear air on both sides,
// and the tree slotted between neighbors has real breathing room instead of
// touching both lawns.
const ARM_OUT  = [2.9, 4.8, 6.7, 8.6];     // spacing along the positive direction of an arm
const ARM_IN   = [-2.9, -4.8, -6.7, -8.6]; // spacing along the negative direction of an arm

// Lateral offset of each house row from the road centerline — pushed out
// from 2.0 to 2.6 to clear the wider 4-lane road + median below.
const HOUSE_LATERAL = 2.6;

// Houses lined along both edges of all four road arms, doors facing the street
const HOUSES = [
  // +Z arm — west side faces +x, east side faces -x
  ...houseRow(true, -HOUSE_LATERAL, ARM_OUT, FACE_POS_X, 1),
  ...houseRow(true,  HOUSE_LATERAL, ARM_OUT, FACE_NEG_X, 7),
  // -Z arm
  ...houseRow(true, -HOUSE_LATERAL, ARM_IN, FACE_POS_X, 13),
  ...houseRow(true,  HOUSE_LATERAL, ARM_IN, FACE_NEG_X, 19),
  // +X arm — south side faces +z, north side faces -z
  ...houseRow(false, -HOUSE_LATERAL, ARM_OUT, FACE_POS_Z, 25),
  ...houseRow(false,  HOUSE_LATERAL, ARM_OUT, FACE_NEG_Z, 31),
  // -X arm
  ...houseRow(false, -HOUSE_LATERAL, ARM_IN, FACE_POS_Z, 37),
  ...houseRow(false,  HOUSE_LATERAL, ARM_IN, FACE_NEG_Z, 43),
];

// ── Simple roadside tree ──────────────────────────────────────────────────────
function TreeImpl({ position }) {
  return (
    <group position={[position[0], 0, position[1]]}>
      <mesh position={[0, 0.16, 0]}>
        <cylinderGeometry args={[0.03, 0.045, 0.32, 6]} />
        <meshStandardMaterial color="#4a2f1a" roughness={0.9} />
      </mesh>
      <mesh position={[0, 0.42, 0]}>
        <coneGeometry args={[0.17, 0.36, 7]} />
        <meshStandardMaterial color="#2fa855" emissive="#155c2c" emissiveIntensity={0.55} roughness={0.7} />
      </mesh>
      <mesh position={[0, 0.58, 0]}>
        <coneGeometry args={[0.12, 0.26, 7]} />
        <meshStandardMaterial color="#3fc169" emissive="#1c6e35" emissiveIntensity={0.6} roughness={0.65} />
      </mesh>
    </group>
  );
}
// Static scenery: memoized so the scene's twice-a-second re-renders
// (signal/countdown updates) skip reconciling it entirely.
const Tree = memo(TreeImpl);

// Midpoints between consecutive house positions along a row — used to slot a tree
// neatly between every pair of neighboring houses.
function treesBetweenHouses(alongIsZ, lateral, alongValues) {
  const mids = [];
  for (let i = 0; i < alongValues.length - 1; i++) mids.push((alongValues[i] + alongValues[i + 1]) / 2);
  return mids.map(m => (alongIsZ ? [lateral, m] : [m, lateral]));
}

const CORNER_TREES = [[-2.2, -2.5], [2.3, -2.4], [-2.3, 2.5], [2.2, 2.7], [-2.5, 2.0], [2.5, -2.0]];

const TREES = [
  ...CORNER_TREES,
  // one tree in every gap between neighboring houses, on all 8 rows
  ...treesBetweenHouses(true, -2.0, ARM_OUT),
  ...treesBetweenHouses(true,  2.0, ARM_OUT),
  ...treesBetweenHouses(true, -2.0, ARM_IN),
  ...treesBetweenHouses(true,  2.0, ARM_IN),
  ...treesBetweenHouses(false, -2.0, ARM_OUT),
  ...treesBetweenHouses(false,  2.0, ARM_OUT),
  ...treesBetweenHouses(false, -2.0, ARM_IN),
  ...treesBetweenHouses(false,  2.0, ARM_IN),
];

// ── Roadside fence — low rail fence running along each road edge, between
// the crosswalks and the houses, so the sidewalk strip reads as bounded.
// Posts get a domed cap and slim pickets between the rails so the fence
// reads as a real volumetric object instead of a flat ribbon, and a short
// corner joint stitches each pair of adjacent runs together right at the
// plaza corner — next to the signal-light pole — instead of leaving two
// dangling, unconnected ends. ──
const FENCE_LATERAL  = 1.65;  // just outside the road edge (road half-width now 1.4)
const FENCE_INNER    = 2.5;   // main runs start just past the crosswalk band
const FENCE_OUTER    = 9.3;   // ends just past the last house row (rows moved outward)
const FENCE_POST_GAP = 0.5;
const FENCE_PICKET_GAP = 0.16;
const FENCE_POST_R    = 0.022;   // slightly chunkier post radius for a 3D read
const FENCE_POST_H    = 0.26;
const FENCE_RAIL_TOP  = 0.2;
const FENCE_RAIL_BOT  = 0.075;
const FENCE_RAIL_SZ   = 0.028;   // rail cross-section (was a thin 0.022 sliver)

// One post: tapered cylinder + domed cap, so it catches light on more than
// one face and reads as round rather than a flat sliver from most angles.
function FencePost({ x, z }) {
  return (
    <group position={[x, 0, z]}>
      <mesh position={[0, FENCE_POST_H / 2 + 0.02, 0]} castShadow receiveShadow>
        <cylinderGeometry args={[FENCE_POST_R * 0.82, FENCE_POST_R, FENCE_POST_H, 8]} />
        <meshStandardMaterial color="#84848c" metalness={0.5} roughness={0.4} />
      </mesh>
      <mesh position={[0, FENCE_POST_H + 0.02, 0]} castShadow>
        <sphereGeometry args={[FENCE_POST_R * 1.15, 8, 6]} />
        <meshStandardMaterial color="#96969e" metalness={0.55} roughness={0.3} />
      </mesh>
    </group>
  );
}

// A straight fence segment between two points on the same axis (either both
// x equal — running along z — or both z equal — running along x).
function FenceSegment({ alongIsZ, lateral, from, to }) {
  const length = Math.abs(to - from);
  if (length < 0.02) return null;
  const mid = (from + to) / 2;

  const postCount = Math.max(2, Math.round(length / FENCE_POST_GAP) + 1);
  const posts = Array.from({ length: postCount }, (_, i) =>
    from + (i * (to - from)) / (postCount - 1)
  );

  const picketCount = Math.max(3, Math.round(length / FENCE_PICKET_GAP) + 1);
  const pickets = Array.from({ length: picketCount }, (_, i) =>
    from + (i * (to - from)) / (picketCount - 1)
  );

  return (
    <group>
      {posts.map((v, i) =>
        alongIsZ ? <FencePost key={i} x={lateral} z={v} /> : <FencePost key={i} x={v} z={lateral} />
      )}
      {/* slim pickets between the rails — the vertical repetition is what
          sells the fence as a solid screen with real depth, not a plane */}
      {pickets.map((v, i) => (
        <mesh
          key={i}
          position={alongIsZ ? [lateral, 0.145, v] : [v, 0.145, lateral]}
        >
          <cylinderGeometry args={[0.009, 0.009, FENCE_RAIL_TOP - FENCE_RAIL_BOT + 0.03, 5]} />
          <meshStandardMaterial color="#b3b5bb" metalness={0.35} roughness={0.5} />
        </mesh>
      ))}
      {[FENCE_RAIL_BOT, FENCE_RAIL_TOP].map((y, ri) => (
        <mesh
          key={ri}
          position={alongIsZ ? [lateral, y, mid] : [mid, y, lateral]}
          castShadow
          receiveShadow
        >
          <boxGeometry
            args={alongIsZ ? [FENCE_RAIL_SZ, FENCE_RAIL_SZ, length] : [length, FENCE_RAIL_SZ, FENCE_RAIL_SZ]}
          />
          <meshStandardMaterial color="#c7c9ce" metalness={0.32} roughness={0.35} />
        </mesh>
      ))}
    </group>
  );
}

// Corner joint — bends the fence 90° right at the plaza corner (by the
// signal pole) so the two runs on either side of the corner read as one
// continuous fence instead of two dangling ends.
function FenceCornerJoint({ sx, sz }) {
  const corner = FENCE_LATERAL;
  return (
    <group>
      <FenceSegment alongIsZ lateral={sx * corner} from={sz * FENCE_INNER} to={sz * corner} />
      <FenceSegment alongIsZ={false} lateral={sz * corner} from={sx * FENCE_INNER} to={sx * corner} />
      <FencePost x={sx * corner} z={sz * corner} />
    </group>
  );
}

function RoadsideFenceImpl() {
  return (
    <group>
      <FenceSegment alongIsZ lateral={-FENCE_LATERAL} from={FENCE_INNER} to={FENCE_OUTER} />
      <FenceSegment alongIsZ lateral={-FENCE_LATERAL} from={-FENCE_INNER} to={-FENCE_OUTER} />
      <FenceSegment alongIsZ lateral={FENCE_LATERAL} from={FENCE_INNER} to={FENCE_OUTER} />
      <FenceSegment alongIsZ lateral={FENCE_LATERAL} from={-FENCE_INNER} to={-FENCE_OUTER} />
      <FenceSegment alongIsZ={false} lateral={-FENCE_LATERAL} from={FENCE_INNER} to={FENCE_OUTER} />
      <FenceSegment alongIsZ={false} lateral={-FENCE_LATERAL} from={-FENCE_INNER} to={-FENCE_OUTER} />
      <FenceSegment alongIsZ={false} lateral={FENCE_LATERAL} from={FENCE_INNER} to={FENCE_OUTER} />
      <FenceSegment alongIsZ={false} lateral={FENCE_LATERAL} from={-FENCE_INNER} to={-FENCE_OUTER} />

      {/* Corner joints — one per plaza corner, right next to each signal pole */}
      <FenceCornerJoint sx={-1} sz={-1} />
      <FenceCornerJoint sx={1} sz={-1} />
      <FenceCornerJoint sx={-1} sz={1} />
      <FenceCornerJoint sx={1} sz={1} />
    </group>
  );
}
// Static scenery: memoized so the scene's twice-a-second re-renders
// (signal/countdown updates) skip reconciling it entirely.
const RoadsideFence = memo(RoadsideFenceImpl);

// ── Procedural tileable asphalt texture — grain speckle + subtle patch marks ──
function useAsphaltTexture(repeatX, repeatY) {
  return useMemo(() => {
    const canvas = document.createElement('canvas');
    const W = 64, H = 64;
    canvas.width = W; canvas.height = H;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#5c5c62';
    ctx.fillRect(0, 0, W, H);
    let s = 42;
    const rand = () => { s = (s * 9301 + 49297) % 233280; return s / 233280; };
    // fine grain speckle
    for (let i = 0; i < 900; i++) {
      const x = rand() * W, y = rand() * H;
      ctx.fillStyle = rand() > 0.5 ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.1)';
      ctx.fillRect(x, y, 1, 1);
    }
    // faint resurfacing patches
    for (let i = 0; i < 5; i++) {
      const x = rand() * W, y = rand() * H, r = 3 + rand() * 6;
      ctx.fillStyle = 'rgba(0,0,0,0.14)';
      ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
    }
    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(repeatX, repeatY);
    return tex;
  }, [repeatX, repeatY]);
}

// ── Procedural tileable grass texture — green outfield filling the corners
//    between the road arms (previously a dark concrete plaza) ────────────────
function useConcreteTexture(repeatX, repeatY) {
  return useMemo(() => {
    const canvas = document.createElement('canvas');
    const W = 64, H = 64;
    canvas.width = W; canvas.height = H;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#1c5c2e';
    ctx.fillRect(0, 0, W, H);
    let s = 7;
    const rand = () => { s = (s * 9301 + 49297) % 233280; return s / 233280; };
    // blades / mottling for a grassy look
    for (let i = 0; i < 900; i++) {
      const x = rand() * W, y = rand() * H;
      ctx.fillStyle = rand() > 0.5 ? 'rgba(120,220,140,0.12)' : 'rgba(0,40,10,0.15)';
      ctx.fillRect(x, y, 1, 2);
    }
    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(repeatX, repeatY);
    return tex;
  }, [repeatX, repeatY]);
}

// ── Road surface, curbs & painted markings ────────────────────────────────────
// A small shrub — short stem + two stacked cones in the same palette as the
// roadside Tree, just scaled down, so it reads as a plant with real height
// instead of a flat dot.
function MedianBush({ position, scale = 1 }) {
  return (
    <group position={position} scale={scale}>
      <mesh position={[0, 0.035, 0]} castShadow>
        <cylinderGeometry args={[0.018, 0.024, 0.07, 6]} />
        <meshStandardMaterial color="#4a2f1a" roughness={0.9} />
      </mesh>
      <mesh position={[0, 0.1, 0]} castShadow>
        <coneGeometry args={[0.085, 0.13, 7]} />
        <meshStandardMaterial color="#2fa855" emissive="#155c2c" emissiveIntensity={0.55} roughness={0.7} />
      </mesh>
      <mesh position={[0, 0.18, 0]} castShadow>
        <coneGeometry args={[0.055, 0.09, 7]} />
        <meshStandardMaterial color="#3fc169" emissive="#1c6e35" emissiveIntensity={0.6} roughness={0.65} />
      </mesh>
    </group>
  );
}

// How far out a crosswalk band actually extends along the road (half-span,
// from its centerline) — used so the median and lane-divider dashes both
// start clear of the crosswalk instead of cutting across it.
const CROSSWALK_HALF_SPAN = (ROAD_WIDTH * 0.42) / 2;
const CROSSWALK_OUTER_EDGE = ROAD_HALF + 0.35 + CROSSWALK_HALF_SPAN;

// Raised center-line divider — a physical median (not just paint) running
// down each of the 4 road arms, splitting the 2 inbound lanes from the 2
// outbound lanes. Starts clear of the crosswalk band on every approach so
// it doesn't cut across the crossing, and carries small shrubs along its
// length.
// Rounded-end median arm — a flat "stadium" footprint (straight sides,
// semicircle caps at both ends) extruded up to the curb height, so the
// ends of the divider curve around instead of stopping in a hard square
// edge.
function useStadiumGeometry(length, width, height, lengthAlongX) {
  return useMemo(() => {
    const r = width / 2;
    const L = Math.max(length / 2 - r, 0);
    const shape = new THREE.Shape();
    shape.moveTo(-L, -r);
    shape.lineTo(L, -r);
    shape.absarc(L, 0, r, -Math.PI / 2, Math.PI / 2, false);
    shape.lineTo(-L, r);
    shape.absarc(-L, 0, r, Math.PI / 2, (3 * Math.PI) / 2, false);
    shape.closePath();

    const geo = new THREE.ExtrudeGeometry(shape, { depth: height, bevelEnabled: false });
    geo.translate(0, 0, -height / 2); // center on its own height, like a boxGeometry
    if (!lengthAlongX) geo.rotateZ(Math.PI / 2); // swap x/y footprint for the cross-street arms
    return geo;
  }, [length, width, height, lengthAlongX]);
}

function MedianArm({ position, length, width, height, lengthAlongX }) {
  const geo = useStadiumGeometry(length, width, height, lengthAlongX);
  return (
    <mesh position={position} rotation={[-Math.PI / 2, 0, 0]} geometry={geo} castShadow receiveShadow>
      <meshStandardMaterial color="#d8d4c4" roughness={0.8} />
    </mesh>
  );
}

function MedianDivider() {
  const half = ROAD_LEN / 2;
  const innerEdge = CROSSWALK_OUTER_EDGE + 0.3; // clear of the crosswalk band
  const armLen = half - innerEdge - 0.3;         // length of divider on one arm
  const armMid = innerEdge + armLen / 2;
  const armStart = innerEdge + 0.15;
  const armEnd = half - 0.35;

  const arms = [
    { pos: [0, armMid], vertical: true, sign: 1, seed: 11 },   // +Z arm
    { pos: [0, -armMid], vertical: true, sign: -1, seed: 47 },  // -Z arm
    { pos: [armMid, 0], vertical: false, sign: 1, seed: 83 },  // +X arm
    { pos: [-armMid, 0], vertical: false, sign: -1, seed: 129 }, // -X arm
  ];

  // Irregular, hand-planted-looking spacing per arm — a seeded RNG so it's
  // deterministic across renders but genuinely uneven: gaps vary between
  // ~0.45 and ~1.35 units, each bush gets a slightly different size and a
  // small lateral wobble, instead of one bush every fixed 0.85 units.
  const bushesForArm = (seed) => {
    let s = seed;
    const rand = () => { s = (s * 9301 + 49297) % 233280; return s / 233280; };
    const out = [];
    let d = armStart + rand() * 0.4;
    while (d < armEnd) {
      out.push({
        d,
        scale: 0.7 + rand() * 0.7,
        lateral: (rand() - 0.5) * 0.05,
      });
      d += 0.45 + rand() * 0.9;
    }
    return out;
  };

  return (
    <group>
      {arms.map((arm, i) => {
        const bushes = bushesForArm(arm.seed);
        return (
          <group key={i}>
            <MedianArm
              position={[arm.pos[0], 0.02, arm.pos[1]]}
              length={armLen}
              width={MEDIAN_HALF * 2}
              height={0.09}
              lengthAlongX={!arm.vertical}
            />
            {bushes.map((b, bi) => (
              <MedianBush
                key={bi}
                scale={b.scale}
                position={
                  arm.vertical
                    ? [b.lateral, 0.065, arm.sign * b.d]
                    : [arm.sign * b.d, 0.065, b.lateral]
                }
              />
            ))}
          </group>
        );
      })}
    </group>
  );
}

// ── Radial glow texture used for the soft light pool each streetlamp casts
// on the road surface below it ──────────────────────────────────────────────
// One shared texture for every lamp (was one canvas per lamp).
let sharedGlowTexture = null;
function useGlowTexture() {
  return useMemo(() => {
    if (sharedGlowTexture) return sharedGlowTexture;
    const size = 128;
    const canvas = document.createElement('canvas');
    canvas.width = size; canvas.height = size;
    const ctx = canvas.getContext('2d');
    const grad = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    // Brighter than before: this pool now stands in for the per-lamp
    // spotLight that used to light the asphalt (removed for performance).
    grad.addColorStop(0,    'rgba(255,240,215,0.95)');
    grad.addColorStop(0.3,  'rgba(255,236,208,0.6)');
    grad.addColorStop(0.65, 'rgba(255,232,200,0.2)');
    grad.addColorStop(1,    'rgba(255,232,200,0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
    sharedGlowTexture = new THREE.CanvasTexture(canvas);
    return sharedGlowTexture;
  }, []);
}

// T-shaped street lights mounted on the raised center median — one vertical
// pole per fixture with a horizontal crossbar centered on top (the "T"),
// spanning sideways across the median so a lamp head hangs over each of the
// two lanes it splits. Each lamp is a compact cobra-head fixture that faces
// straight down at the road, casting a real downward spotlight (so the road
// and passing vehicles pick up the light) plus a soft glow pool decal on the
// asphalt — without spilling light sideways onto the pole itself.
const STREETLIGHT_COUNT = 3; // per direction/arm, equally spaced

function StreetLampHead({ position, isLight }) {
  // A target object the spotlight aims at, offset straight down in local
  // space. Nothing above this in the tree rotates, so local "down" is also
  // world "down" — the cone points straight at the road, never sideways at
  // the pole a short distance away.
  const glowTex = useGlowTexture();

  return (
    <group position={position}>
      {/* Short drop hanger from the crossbar down to the head */}
      <mesh position={[0, -0.02, 0]} castShadow>
        <cylinderGeometry args={[0.014, 0.014, 0.04, 6]} />
        <meshStandardMaterial color="#8b8f97" metalness={0.5} roughness={0.35} />
      </mesh>
      {/* Compact housing — a simple rounded fixture, small enough to read
          clearly as a lamp head rather than a dark blob */}
      <group position={[0, -0.06, 0]}>
        <mesh castShadow>
          <boxGeometry args={[0.12, 0.045, 0.075]} />
          <meshStandardMaterial color="#585d66" metalness={0.45} roughness={0.35} />
        </mesh>
        {/* Slim hood rim along the top edge for a bit of shape definition */}
        <mesh position={[0, 0.026, 0]}>
          <boxGeometry args={[0.125, 0.012, 0.08]} />
          <meshStandardMaterial color="#7a7f88" metalness={0.5} roughness={0.3} />
        </mesh>
        {/* Lens on the underside, facing straight down — lit (emissive) only
            at night; in daylight it's just an unlit fixture. */}
        <mesh position={[0, -0.026, 0]} rotation={[Math.PI / 2, 0, 0]}>
          <circleGeometry args={[0.045, 14]} />
          <meshStandardMaterial
            color="#fffaf0"
            emissive="#ffedcc"
            emissiveIntensity={isLight ? 0 : 1.3}
            side={THREE.DoubleSide}
          />
        </mesh>
      </group>
      {/* No real spotLight per lamp anymore: 24 of them made every material
          in the scene evaluate 24 extra lights per pixel (even in daylight
          at 0 intensity), which was a large share of the GPU cost. The
          additive glow pool below gives the same "pool of light on the road"
          look at night for almost nothing. */}
      {/* Soft glow pool on the road surface directly below the fixture */}
      <mesh position={[0, -1.17, 0]} rotation={[-Math.PI / 2, 0, 0]} visible={!isLight} userData={{ noMerge: true }}>
        <planeGeometry args={[2.1, 2.1]} />
        <meshBasicMaterial
          map={glowTex}
          transparent
          opacity={0.75}
          depthWrite={false}
          blending={THREE.AdditiveBlending}
        />
      </mesh>
    </group>
  );
}

function MedianStreetLight({ position, axis, isLight }) {
  const poleHeight = 1.05;
  const baseHeight = 0.1;
  const mountY = baseHeight + poleHeight; // height of the crossbar off the ground
  // How far the crossbar reaches to each side — kept short so it reads as
  // a compact T-top fixture right over the median rather than a long
  // mast-arm stretching out over the lanes.
  const armHalf = 0.24;
  const crossbarRotation = axis === 'x' ? [0, 0, Math.PI / 2] : [Math.PI / 2, 0, 0];

  return (
    <group position={position}>
      {/* Base/pedestal */}
      <mesh position={[0, baseHeight / 2, 0]} castShadow receiveShadow>
        <cylinderGeometry args={[0.05, 0.06, baseHeight, 8]} />
        <meshStandardMaterial color="#3a3d44" metalness={0.4} roughness={0.6} />
      </mesh>
      {/* Vertical post — the stem of the T */}
      <mesh position={[0, baseHeight + poleHeight / 2, 0]} castShadow>
        <cylinderGeometry args={[0.028, 0.035, poleHeight, 8]} />
        <meshStandardMaterial color="#b7bac1" metalness={0.5} roughness={0.4} />
      </mesh>
      {/* Horizontal crossbar — centered on the post top, reaching out evenly
          to both sides so it forms a symmetric "T" over the two lanes the
          median divides. */}
      <mesh position={[0, mountY, 0]} rotation={crossbarRotation} castShadow>
        <cylinderGeometry args={[0.02, 0.02, armHalf * 2, 8]} />
        <meshStandardMaterial color="#b7bac1" metalness={0.5} roughness={0.4} />
      </mesh>
      {/* One downward-facing cobra-head lamp at each end of the crossbar */}
      {[-armHalf, armHalf].map((off, i) => {
        const lampPos = axis === 'x' ? [off, mountY, 0] : [0, mountY, off];
        return <StreetLampHead key={i} position={lampPos} isLight={isLight} />;
      })}
    </group>
  );
}

function MedianStreetLights({ isLight }) {
  const half = ROAD_LEN / 2;
  const innerEdge = CROSSWALK_OUTER_EDGE + 0.3; // clear of the crosswalk band, same as MedianDivider
  const armStart = innerEdge + 0.15;
  const armEnd = half - 0.35;
  const span = armEnd - armStart;

  // 3 equally spaced positions along the usable length of one arm.
  const offsets = Array.from(
    { length: STREETLIGHT_COUNT },
    (_, i) => armStart + (span * (i + 0.5)) / STREETLIGHT_COUNT
  );

  const arms = [
    { axis: 'x', vertical: true, sign: 1 },   // +Z arm (North)
    { axis: 'x', vertical: true, sign: -1 },  // -Z arm (South)
    { axis: 'z', vertical: false, sign: 1 },  // +X arm (East)
    { axis: 'z', vertical: false, sign: -1 }, // -X arm (West)
  ];

  return (
    <group>
      {arms.map((arm, ai) =>
        offsets.map((d, di) => {
          const position = arm.vertical ? [0, 0, arm.sign * d] : [arm.sign * d, 0, 0];
          return (
            <MedianStreetLight
              key={`${ai}-${di}`}
              position={position}
              axis={arm.axis}
              isLight={isLight}
            />
          );
        })
      )}
    </group>
  );
}

function RoadMarkingsImpl({ isLight }) {
  const half = ROAD_LEN / 2;
  const dashStart = CROSSWALK_OUTER_EDGE + 0.35; // clear of the crosswalk band
  const dashes = [];
  for (let d = dashStart; d < half - 0.3; d += 1.5) dashes.push(-d, d);

  // Lane-divider dashes sit at ±LANE_DIVIDER_X — the boundary between the
  // 2 lanes travelling the same direction (the solid median above already
  // marks the boundary between opposing directions).
  return (
    <group>
      {[-LANE_DIVIDER_X, LANE_DIVIDER_X].map((x, li) =>
        dashes.map((z, i) => (
          <mesh key={`ns${li}-${i}`} rotation={[-Math.PI / 2, 0, 0]} position={[x, -0.033, z]}>
            <planeGeometry args={[0.04, 0.5]} />
            <meshStandardMaterial color="#f5f5f5" emissive="#f5f5f5" emissiveIntensity={0.15} />
          </mesh>
        ))
      )}
      {[-LANE_DIVIDER_X, LANE_DIVIDER_X].map((z, li) =>
        dashes.map((x, i) => (
          <mesh key={`ew${li}-${i}`} rotation={[-Math.PI / 2, 0, 0]} position={[x, -0.033, z]}>
            <planeGeometry args={[0.5, 0.04]} />
            <meshStandardMaterial color="#f5f5f5" emissive="#f5f5f5" emissiveIntensity={0.15} />
          </mesh>
        ))
      )}
      <MedianDivider />
      <MedianStreetLights isLight={isLight} />
      {/* crosswalks on all four approaches — widened to span all 4 lanes */}
      {[
        { pos: [0, ROAD_HALF + 0.35], vertical: true },
        { pos: [0, -(ROAD_HALF + 0.35)], vertical: true },
        { pos: [ROAD_HALF + 0.35, 0], vertical: false },
        { pos: [-(ROAD_HALF + 0.35), 0], vertical: false },
      ].map((cw, ci) => (
        <group key={ci} position={[cw.pos[0], -0.032, cw.pos[1]]}>
          {Array.from({ length: 9 }, (_, si) => {
            const off = -ROAD_HALF + si * (ROAD_WIDTH / 8) + 0.1;
            return (
              <mesh
                key={si}
                rotation={[-Math.PI / 2, 0, 0]}
                position={cw.vertical ? [off, 0, 0] : [0, 0, off]}
              >
                <planeGeometry args={cw.vertical ? [0.16, ROAD_WIDTH * 0.42] : [ROAD_WIDTH * 0.42, 0.16]} />
                <meshStandardMaterial color="#dcdcdc" emissive="#dcdcdc" emissiveIntensity={0.1} />
              </mesh>
            );
          })}
        </group>
      ))}
      {/* curb outline around the intersection — positioned just past the
          crosswalk's outer edge so it no longer cuts a stray line across it */}
      {[[0, CROSSWALK_OUTER_EDGE + 0.1], [0, -(CROSSWALK_OUTER_EDGE + 0.1)]].map((p, i) => (
        <mesh key={`ch${i}`} position={[p[0], -0.015, p[1]]}>
          <boxGeometry args={[ROAD_WIDTH + 0.1, 0.05, 0.06]} />
          <meshStandardMaterial color="#5a5a66" roughness={0.7} />
        </mesh>
      ))}
      {[[CROSSWALK_OUTER_EDGE + 0.1, 0], [-(CROSSWALK_OUTER_EDGE + 0.1), 0]].map((p, i) => (
        <mesh key={`cv${i}`} position={[p[0], -0.015, p[1]]}>
          <boxGeometry args={[0.06, 0.05, ROAD_WIDTH + 0.1]} />
          <meshStandardMaterial color="#5a5a66" roughness={0.7} />
        </mesh>
      ))}
    </group>
  );
}
// Static scenery: memoized so the scene's twice-a-second re-renders
// (signal/countdown updates) skip reconciling it entirely.
const RoadMarkings = memo(RoadMarkingsImpl);

// ── Vehicle models (procedural, no external assets) ───────────────────────────

// A proper wheel: dark rubber tire + a slightly-protruding metallic rim on each
// face, so from the elevated camera angle it reads as a wheel with a hubcap
// rather than a flat black disc. `radius`/`width` match the old cylinder args.
function Wheel({ position, radius, width }) {
  return (
    <group position={position} rotation={[0, 0, Math.PI / 2]}>
      {/* tire */}
      <mesh>
        <cylinderGeometry args={[radius, radius, width, 14]} />
        <meshStandardMaterial color="#17171b" roughness={0.92} metalness={0.05} />
      </mesh>
      {/* rim / hubcap — pokes slightly past the tire faces so it's visible
          from the side and reads as a bright disc against the dark tire */}
      <mesh>
        <cylinderGeometry args={[radius * 0.52, radius * 0.52, width * 1.04, 10]} />
        <meshStandardMaterial color="#c7cad2" roughness={0.28} metalness={0.85} />
      </mesh>
      {/* small center cap for a bit more detail up close */}
      <mesh>
        <cylinderGeometry args={[radius * 0.16, radius * 0.16, width * 1.08, 8]} />
        <meshStandardMaterial color="#4a4d55" roughness={0.4} metalness={0.6} />
      </mesh>
    </group>
  );
}

function CarModel({ color, emissive, intensity }) {
  return (
    <group>
      <mesh position={[0, 0.09, 0]}>
        <boxGeometry args={[0.22, 0.09, 0.42]} />
        <meshStandardMaterial color={color} emissive={emissive} emissiveIntensity={intensity} roughness={0.3} metalness={0.6} />
      </mesh>
      <mesh position={[0, 0.155, -0.03]}>
        <boxGeometry args={[0.17, 0.07, 0.22]} />
        <meshStandardMaterial color="#3a5a7a" emissive="#22405c" emissiveIntensity={0.35} roughness={0.15} metalness={0.4} />
      </mesh>
      {[[-0.09, 0.045, 0.14], [0.09, 0.045, 0.14], [-0.09, 0.045, -0.14], [0.09, 0.045, -0.14]].map((p, i) => (
        <Wheel key={i} position={p} radius={0.045} width={0.05} />
      ))}
      <mesh position={[-0.07, 0.09, -0.21]}><sphereGeometry args={[0.02, 6, 6]} /><meshStandardMaterial color="#fff" emissive="#ffffaa" emissiveIntensity={2} /></mesh>
      <mesh position={[0.07, 0.09, -0.21]}><sphereGeometry args={[0.02, 6, 6]} /><meshStandardMaterial color="#fff" emissive="#ffffaa" emissiveIntensity={2} /></mesh>
      <mesh position={[-0.07, 0.09, 0.21]}><sphereGeometry args={[0.016, 6, 6]} /><meshStandardMaterial color="#ff2222" emissive="#ff0000" emissiveIntensity={1.5} /></mesh>
      <mesh position={[0.07, 0.09, 0.21]}><sphereGeometry args={[0.016, 6, 6]} /><meshStandardMaterial color="#ff2222" emissive="#ff0000" emissiveIntensity={1.5} /></mesh>
    </group>
  );
}

function BikeModel({ color, emissive, intensity }) {
  return (
    <group>
      <mesh position={[0, 0.06, 0]}>
        <boxGeometry args={[0.05, 0.05, 0.24]} />
        <meshStandardMaterial color={color} emissive={emissive} emissiveIntensity={intensity} roughness={0.4} metalness={0.5} />
      </mesh>
      <mesh position={[0, 0.13, 0.01]}>
        <boxGeometry args={[0.07, 0.11, 0.08]} />
        <meshStandardMaterial color="#3d5a80" roughness={0.6} />
      </mesh>
      <mesh position={[0, 0.2, 0.04]}>
        <sphereGeometry args={[0.035, 8, 8]} />
        <meshStandardMaterial color="#5c4d7d" roughness={0.5} />
      </mesh>
      {[[0, 0.035, 0.1], [0, 0.035, -0.1]].map((p, i) => (
        <Wheel key={i} position={p} radius={0.035} width={0.025} />
      ))}
      <mesh position={[0, 0.09, -0.13]}><sphereGeometry args={[0.014, 6, 6]} /><meshStandardMaterial color="#fff" emissive="#ffffaa" emissiveIntensity={2} /></mesh>
    </group>
  );
}

function TruckModel({ color, emissive, intensity }) {
  return (
    <group>
      <mesh position={[0, 0.11, -0.19]}>
        <boxGeometry args={[0.22, 0.16, 0.14]} />
        <meshStandardMaterial color={color} emissive={emissive} emissiveIntensity={intensity} roughness={0.4} metalness={0.5} />
      </mesh>
      <mesh position={[0, 0.14, 0.08]}>
        <boxGeometry args={[0.24, 0.22, 0.42]} />
        <meshStandardMaterial color="#cfd3da" roughness={0.6} metalness={0.2} />
      </mesh>
      {[[-0.11, 0.045, -0.19], [0.11, 0.045, -0.19], [-0.11, 0.045, 0.0], [0.11, 0.045, 0.0], [-0.11, 0.045, 0.22], [0.11, 0.045, 0.22]].map((p, i) => (
        <Wheel key={i} position={p} radius={0.05} width={0.05} />
      ))}
      <mesh position={[-0.08, 0.11, -0.26]}><sphereGeometry args={[0.02, 6, 6]} /><meshStandardMaterial color="#fff" emissive="#ffffaa" emissiveIntensity={2} /></mesh>
      <mesh position={[0.08, 0.11, -0.26]}><sphereGeometry args={[0.02, 6, 6]} /><meshStandardMaterial color="#fff" emissive="#ffffaa" emissiveIntensity={2} /></mesh>
    </group>
  );
}

function BusModel({ color, emissive, intensity }) {
  const WIN = '#8fd6ff', WIN_GLOW = '#2a5f7a';
  // Vertical window-pane dividers down both sides -- breaks the single glass
  // band into readable individual windows instead of one plain strip.
  const mullionZ = [-0.24, -0.145, -0.05, 0.05, 0.145, 0.24];
  return (
    <group>
      {/* Main body shell */}
      <mesh position={[0, 0.15, 0]}>
        <boxGeometry args={[0.24, 0.22, 0.6]} />
        <meshStandardMaterial color={color} emissive={emissive} emissiveIntensity={intensity} roughness={0.35} metalness={0.4} />
      </mesh>

      {/* Window band, wrapped front-to-back */}
      <mesh position={[0, 0.19, 0]}>
        <boxGeometry args={[0.245, 0.06, 0.58]} />
        <meshStandardMaterial color={WIN} emissive={WIN_GLOW} emissiveIntensity={0.6} roughness={0.2} metalness={0.1} />
      </mesh>
      {/* Slightly darker windshield glass at the very front so the front reads
          differently from the flat side glass */}
      <mesh position={[0, 0.185, -0.298]}>
        <boxGeometry args={[0.2, 0.075, 0.01]} />
        <meshStandardMaterial color="#bfe8ff" emissive="#3a6a85" emissiveIntensity={0.55} roughness={0.15} metalness={0.15} />
      </mesh>
      {/* Rear glass, slightly smaller than the windshield */}
      <mesh position={[0, 0.185, 0.298]}>
        <boxGeometry args={[0.18, 0.06, 0.01]} />
        <meshStandardMaterial color="#bfe8ff" emissive="#3a6a85" emissiveIntensity={0.55} roughness={0.15} metalness={0.15} />
      </mesh>

      {/* Window mullions -- thin frame strips breaking up the glass into panes */}
      {mullionZ.map((z, i) => (
        <group key={`mul${i}`}>
          <mesh position={[-0.123, 0.19, z]}>
            <boxGeometry args={[0.004, 0.062, 0.012]} />
            <meshStandardMaterial color="#1a2530" roughness={0.6} metalness={0.3} />
          </mesh>
          <mesh position={[0.123, 0.19, z]}>
            <boxGeometry args={[0.004, 0.062, 0.012]} />
            <meshStandardMaterial color="#1a2530" roughness={0.6} metalness={0.3} />
          </mesh>
        </group>
      ))}

      {/* Roof cap + rooftop A/C unit */}
      <mesh position={[0, 0.263, 0]}>
        <boxGeometry args={[0.205, 0.02, 0.56]} />
        <meshStandardMaterial color="#d8dadf" roughness={0.5} metalness={0.2} />
      </mesh>
      <mesh position={[0, 0.29, -0.02]}>
        <boxGeometry args={[0.11, 0.035, 0.16]} />
        <meshStandardMaterial color="#aab0b8" roughness={0.55} metalness={0.3} />
      </mesh>

      {/* Front grille + bumpers */}
      <mesh position={[0, 0.075, -0.303]}>
        <boxGeometry args={[0.18, 0.035, 0.01]} />
        <meshStandardMaterial color="#20242c" roughness={0.7} metalness={0.4} />
      </mesh>
      <mesh position={[0, 0.045, -0.308]}>
        <boxGeometry args={[0.22, 0.025, 0.02]} />
        <meshStandardMaterial color="#33383f" roughness={0.6} metalness={0.5} />
      </mesh>
      <mesh position={[0, 0.045, 0.308]}>
        <boxGeometry args={[0.22, 0.025, 0.02]} />
        <meshStandardMaterial color="#33383f" roughness={0.6} metalness={0.5} />
      </mesh>

      {/* Amber destination-sign strip above the windshield */}
      <mesh position={[0, 0.233, -0.298]}>
        <boxGeometry args={[0.15, 0.018, 0.008]} />
        <meshStandardMaterial color="#ffd27a" emissive="#ffb347" emissiveIntensity={1.4} roughness={0.4} />
      </mesh>

      {/* Side mirrors, mounted just behind the windshield */}
      {[-0.135, 0.135].map((x, i) => (
        <group key={`mir${i}`} position={[x, 0.185, -0.27]}>
          <mesh rotation={[0, 0, Math.PI / 2]}>
            <cylinderGeometry args={[0.005, 0.005, 0.02, 6]} />
            <meshStandardMaterial color="#222233" metalness={0.6} roughness={0.4} />
          </mesh>
          <mesh position={[x > 0 ? 0.02 : -0.02, 0, 0]}>
            <boxGeometry args={[0.015, 0.03, 0.03]} />
            <meshStandardMaterial color="#cfd3da" roughness={0.3} metalness={0.6} />
          </mesh>
        </group>
      ))}

      {/* Folding-door outline, driver's side, second bay */}
      <mesh position={[-0.121, 0.1, -0.09]}>
        <boxGeometry args={[0.006, 0.14, 0.09]} />
        <meshStandardMaterial color="#1a1e26" roughness={0.6} metalness={0.3} />
      </mesh>
      <mesh position={[-0.1225, 0.1, -0.045]}>
        <boxGeometry args={[0.003, 0.14, 0.005]} />
        <meshStandardMaterial color="#0d0f14" roughness={0.5} />
      </mesh>

      {/* Wheels */}
      {[[-0.12, 0.045, -0.22], [0.12, 0.045, -0.22], [-0.12, 0.045, 0.0], [0.12, 0.045, 0.0], [-0.12, 0.045, 0.22], [0.12, 0.045, 0.22]].map((p, i) => (
        <Wheel key={i} position={p} radius={0.055} width={0.05} />
      ))}

      {/* Headlights */}
      <mesh position={[-0.08, 0.06, -0.312]}><sphereGeometry args={[0.02, 6, 6]} /><meshStandardMaterial color="#fff" emissive="#ffffaa" emissiveIntensity={2} /></mesh>
      <mesh position={[0.08, 0.06, -0.312]}><sphereGeometry args={[0.02, 6, 6]} /><meshStandardMaterial color="#fff" emissive="#ffffaa" emissiveIntensity={2} /></mesh>
      {/* Taillights */}
      <mesh position={[-0.08, 0.06, 0.312]}><sphereGeometry args={[0.017, 6, 6]} /><meshStandardMaterial color="#ff2222" emissive="#ff0000" emissiveIntensity={1.5} /></mesh>
      <mesh position={[0.08, 0.06, 0.312]}><sphereGeometry args={[0.017, 6, 6]} /><meshStandardMaterial color="#ff2222" emissive="#ff0000" emissiveIntensity={1.5} /></mesh>
    </group>
  );
}

// ── Emergency light bar — shared roof beacon used by both the ambulance and
// fire truck models below. Alternates red/blue by directly nudging each
// material's emissiveIntensity in useFrame (no React state/re-render), the
// same pattern PoleCountdownDisplay/SignalHead already use for their own
// emergency-preemption flash.
function LightBar({ position = [0, 0, 0], width = 0.14 }) {
  const redRef = useRef();
  const blueRef = useRef();
  useFrame(({ clock }) => {
    const onRed = Math.floor(clock.getElapsedTime() * 5) % 2 === 0;
    if (redRef.current)  redRef.current.emissiveIntensity  = onRed ? 3 : 0.25;
    if (blueRef.current) blueRef.current.emissiveIntensity = onRed ? 0.25 : 3;
  });
  return (
    <group position={position}>
      {/* base bar housing */}
      <mesh>
        <boxGeometry args={[width, 0.02, 0.06]} />
        <meshStandardMaterial color="#1a1a22" roughness={0.5} metalness={0.4} />
      </mesh>
      <mesh position={[-width * 0.26, 0.014, 0]}>
        <boxGeometry args={[width * 0.46, 0.02, 0.05]} />
        <meshStandardMaterial ref={redRef} color="#ff2222" emissive="#ff0000" emissiveIntensity={3} toneMapped={false} />
      </mesh>
      <mesh position={[width * 0.26, 0.014, 0]}>
        <boxGeometry args={[width * 0.46, 0.02, 0.05]} />
        <meshStandardMaterial ref={blueRef} color="#2255ff" emissive="#0033ff" emissiveIntensity={0.25} toneMapped={false} />
      </mesh>
    </group>
  );
}

// ── Ambulance — boxy van body (cab + raised patient compartment), a red
// cross panel on each flank, and a flashing roof beacon. Built at the same
// local scale/orientation convention as the other procedural models (faces
// -Z, sits on the shared Wheel component) so it drops straight into
// VEHICLE_MODELS/VEHICLE_ROT/BASE_SCALE like any other vehicle type.
function AmbulanceModel({ emissive, intensity }) {
  const BODY = '#f2f4f7';
  const STRIPE = '#e02020';
  const GLASS = '#8fb8cc';
  const DARK = '#14161c';
  const CHROME = '#9aa0ab';
  return (
    <group>
      {/* lower chassis/skirt — thin dark band tying the body to the wheels
          so there's no floating gap between painted panels and tires */}
      <mesh position={[0, 0.048, 0.03]}>
        <boxGeometry args={[0.235, 0.028, 0.5]} />
        <meshStandardMaterial color={DARK} roughness={0.7} metalness={0.2} />
      </mesh>

      {/* front hood/nose — lower and narrower than the cab, van-style snout */}
      <mesh position={[0, 0.088, -0.255]}>
        <boxGeometry args={[0.2, 0.075, 0.09]} />
        <meshStandardMaterial color={BODY} roughness={0.35} metalness={0.25} />
      </mesh>
      {/* front bumper */}
      <mesh position={[0, 0.065, -0.302]}>
        <boxGeometry args={[0.205, 0.04, 0.02]} />
        <meshStandardMaterial color="#c7cad2" roughness={0.4} metalness={0.5} />
      </mesh>
      {/* grille */}
      <mesh position={[0, 0.1, -0.301]}>
        <boxGeometry args={[0.15, 0.035, 0.008]} />
        <meshStandardMaterial color={DARK} roughness={0.55} metalness={0.3} />
      </mesh>

      {/* cab — set back and slightly taller than the hood */}
      <mesh position={[0, 0.135, -0.175]}>
        <boxGeometry args={[0.22, 0.16, 0.13]} />
        <meshStandardMaterial color={BODY} roughness={0.35} metalness={0.25} />
      </mesh>
      {/* raked windshield */}
      <mesh position={[0, 0.165, -0.236]} rotation={[0.28, 0, 0]}>
        <boxGeometry args={[0.185, 0.09, 0.008]} />
        <meshStandardMaterial color={GLASS} emissive="#3a6a85" emissiveIntensity={0.45} roughness={0.1} metalness={0.2} />
      </mesh>
      {/* cab side windows (driver/passenger) */}
      <mesh position={[-0.111, 0.15, -0.165]}>
        <boxGeometry args={[0.006, 0.07, 0.1]} />
        <meshStandardMaterial color={GLASS} emissive="#3a6a85" emissiveIntensity={0.4} roughness={0.1} metalness={0.2} />
      </mesh>
      <mesh position={[0.111, 0.15, -0.165]}>
        <boxGeometry args={[0.006, 0.07, 0.1]} />
        <meshStandardMaterial color={GLASS} emissive="#3a6a85" emissiveIntensity={0.4} roughness={0.1} metalness={0.2} />
      </mesh>
      {/* side mirrors */}
      {[-0.122, 0.122].map((x, i) => (
        <mesh key={i} position={[x, 0.155, -0.205]}>
          <boxGeometry args={[0.014, 0.025, 0.045]} />
          <meshStandardMaterial color={DARK} roughness={0.5} metalness={0.4} />
        </mesh>
      ))}

      {/* raised patient-compartment box */}
      <mesh position={[0, 0.175, 0.1]}>
        <boxGeometry args={[0.245, 0.25, 0.36]} />
        <meshStandardMaterial color={BODY} emissive={emissive} emissiveIntensity={intensity * 0.25} roughness={0.3} metalness={0.15} />
      </mesh>
      {/* subtle roofline cap so the box doesn't read as a flat-topped block */}
      <mesh position={[0, 0.303, 0.1]}>
        <boxGeometry args={[0.25, 0.006, 0.365]} />
        <meshStandardMaterial color="#dfe2e8" roughness={0.4} metalness={0.2} />
      </mesh>
      {/* red waist stripe wrapping the box */}
      <mesh position={[0, 0.115, 0.1]}>
        <boxGeometry args={[0.248, 0.045, 0.36]} />
        <meshStandardMaterial color={STRIPE} roughness={0.4} />
      </mesh>
      {/* thin chrome trim under the stripe for a body-line break */}
      <mesh position={[0, 0.089, 0.1]}>
        <boxGeometry args={[0.249, 0.006, 0.36]} />
        <meshStandardMaterial color={CHROME} roughness={0.3} metalness={0.6} />
      </mesh>
      {/* small side window on the patient box, forward of the cross */}
      <mesh position={[-0.1235, 0.235, -0.03]}>
        <boxGeometry args={[0.004, 0.06, 0.09]} />
        <meshStandardMaterial color={GLASS} emissive="#3a6a85" emissiveIntensity={0.35} roughness={0.15} metalness={0.15} />
      </mesh>
      <mesh position={[0.1235, 0.235, -0.03]}>
        <boxGeometry args={[0.004, 0.06, 0.09]} />
        <meshStandardMaterial color={GLASS} emissive="#3a6a85" emissiveIntensity={0.35} roughness={0.15} metalness={0.15} />
      </mesh>
      {/* red cross emblem on each flank */}
      {[-0.1235, 0.1235].map((x, i) => (
        <group key={i} position={[x, 0.2, 0.1]}>
          <mesh><boxGeometry args={[0.003, 0.09, 0.026]} /><meshStandardMaterial color={STRIPE} /></mesh>
          <mesh><boxGeometry args={[0.003, 0.026, 0.09]} /><meshStandardMaterial color={STRIPE} /></mesh>
        </group>
      ))}
      {/* rear doors seam + handles */}
      <mesh position={[0, 0.175, 0.279]}>
        <boxGeometry args={[0.003, 0.24, 0.005]} />
        <meshStandardMaterial color="#1a1e26" roughness={0.6} />
      </mesh>
      {[-0.05, 0.05].map((x, i) => (
        <mesh key={i} position={[x, 0.16, 0.279]}>
          <boxGeometry args={[0.03, 0.012, 0.012]} />
          <meshStandardMaterial color={CHROME} roughness={0.3} metalness={0.6} />
        </mesh>
      ))}
      {/* rear step bumper */}
      <mesh position={[0, 0.06, 0.29]}>
        <boxGeometry args={[0.2, 0.03, 0.025]} />
        <meshStandardMaterial color="#c7cad2" roughness={0.4} metalness={0.5} />
      </mesh>

      {/* wheel-arch flares — dark trim above each tire so the wheels read
          as recessed into the body rather than bolted to a flat panel */}
      {[[-0.11, -0.19], [0.11, -0.19], [-0.11, 0.03], [0.11, 0.03], [-0.11, 0.23], [0.11, 0.23]].map((p, i) => (
        <mesh key={i} position={[p[0], 0.085, p[1]]}>
          <boxGeometry args={[0.06, 0.018, 0.11]} />
          <meshStandardMaterial color={DARK} roughness={0.7} metalness={0.1} />
        </mesh>
      ))}
      {/* wheels */}
      {[[-0.11, 0.045, -0.19], [0.11, 0.045, -0.19], [-0.11, 0.045, 0.03], [0.11, 0.045, 0.03], [-0.11, 0.045, 0.23], [0.11, 0.045, 0.23]].map((p, i) => (
        <Wheel key={i} position={p} radius={0.05} width={0.05} />
      ))}
      {/* headlights / taillights */}
      <mesh position={[-0.08, 0.075, -0.298]}><boxGeometry args={[0.045, 0.03, 0.012]} /><meshStandardMaterial color="#fff" emissive="#ffffaa" emissiveIntensity={2} /></mesh>
      <mesh position={[0.08, 0.075, -0.298]}><boxGeometry args={[0.045, 0.03, 0.012]} /><meshStandardMaterial color="#fff" emissive="#ffffaa" emissiveIntensity={2} /></mesh>
      <mesh position={[-0.09, 0.13, 0.298]}><sphereGeometry args={[0.017, 6, 6]} /><meshStandardMaterial color="#ff2222" emissive="#ff0000" emissiveIntensity={1.5} /></mesh>
      <mesh position={[0.09, 0.13, 0.298]}><sphereGeometry args={[0.017, 6, 6]} /><meshStandardMaterial color="#ff2222" emissive="#ff0000" emissiveIntensity={1.5} /></mesh>
      {/* flashing roof beacon */}
      <LightBar position={[0, 0.31, -0.02]} width={0.16} />
    </group>
  );
}

// ── Cheap canvas-generated reflective chevron stripe — used on the fire
// truck's rear tailboard so it reads as real reflective safety chevron
// tape rather than a flat painted stripe. Same canvas-texture convention
// as useHouseWindowTexture above.
function useChevronTexture(colorA, colorB) {
  return useMemo(() => {
    const canvas = document.createElement('canvas');
    const W = 128, H = 32;
    canvas.width = W; canvas.height = H;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = colorA;
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = colorB;
    const stripe = 18;
    for (let x = -H; x < W + H; x += stripe * 2) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x + H, H);
      ctx.lineTo(x + H + stripe, H);
      ctx.lineTo(x + stripe, 0);
      ctx.closePath();
      ctx.fill();
    }
    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    return tex;
  }, [colorA, colorB]);
}

// ── Cheap canvas-generated department lettering — a small "RESCUE" panel
// applied to each flank of the hose-bed body so the truck reads as a real
// apparatus rather than an unmarked red box.
function useFireLetteringTexture() {
  return useMemo(() => {
    const canvas = document.createElement('canvas');
    const W = 256, H = 64;
    canvas.width = W; canvas.height = H;
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, W, H);
    ctx.font = 'bold 40px Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineWidth = 6;
    ctx.strokeStyle = '#ffcc33';
    ctx.strokeText('RESCUE', W / 2, H / 2);
    ctx.fillStyle = '#f2f4f7';
    ctx.fillText('RESCUE', W / 2, H / 2);
    const tex = new THREE.CanvasTexture(canvas);
    tex.transparent = true;
    return tex;
  }, []);
}

// ── Fire truck — cab-over-engine pumper apparatus: flat-front cab with a
// real windshield/door structure, a long hose-bed body with side tool
// compartments, a pump panel, roof ladder rack with braced supports, rear
// hose reel + reflective chevron tailboard, dual rear wheels, and a wide
// flashing beacon plus corner scene lights. Same scale/orientation
// convention as the rest (faces -Z, sits on the shared Wheel component).
function FireTruckModel({ emissive, intensity }) {
  const RED     = '#c81e1e';
  const RED_DK  = '#8f1414';
  const WHITE   = '#f2f4f7';
  const CHROME  = '#c9ccd3';
  const DARK    = '#14161c';
  const PANEL   = '#3a3d44';
  const GLASS   = '#8fb8cc';
  const chevronTex   = useChevronTexture('#ffcc00', '#c81e1e');
  const letteringTex = useFireLetteringTexture();

  return (
    <group>
      {/* lower chassis/skirt — ties the painted body down to the wheels */}
      <mesh position={[0, 0.05, 0.03]}>
        <boxGeometry args={[0.27, 0.03, 0.64]} />
        <meshStandardMaterial color={DARK} roughness={0.7} metalness={0.2} />
      </mesh>

      {/* front bumper + winch block */}
      <mesh position={[0, 0.075, -0.338]}>
        <boxGeometry args={[0.28, 0.05, 0.03]} />
        <meshStandardMaterial color={CHROME} roughness={0.25} metalness={0.75} />
      </mesh>
      <mesh position={[0, 0.09, -0.35]}>
        <boxGeometry args={[0.08, 0.05, 0.02]} />
        <meshStandardMaterial color={PANEL} roughness={0.5} metalness={0.4} />
      </mesh>
      {/* grille + slats */}
      <mesh position={[0, 0.135, -0.328]}>
        <boxGeometry args={[0.22, 0.06, 0.012]} />
        <meshStandardMaterial color={DARK} roughness={0.5} metalness={0.4} />
      </mesh>
      {Array.from({ length: 4 }).map((_, i) => (
        <mesh key={i} position={[0, 0.112 + i * 0.015, -0.331]}>
          <boxGeometry args={[0.2, 0.004, 0.006]} />
          <meshStandardMaterial color={CHROME} roughness={0.25} metalness={0.75} />
        </mesh>
      ))}

      {/* cab — flat-front cab-over-engine box, roomier and taller than a car cab */}
      <mesh position={[0, 0.175, -0.245]}>
        <boxGeometry args={[0.28, 0.23, 0.19]} />
        <meshStandardMaterial color={RED} emissive={emissive} emissiveIntensity={intensity * 0.25} roughness={0.35} metalness={0.3} />
      </mesh>
      {/* cab roof cap, slightly overhanging for a real cab silhouette */}
      <mesh position={[0, 0.293, -0.245]}>
        <boxGeometry args={[0.29, 0.02, 0.2]} />
        <meshStandardMaterial color={WHITE} roughness={0.4} />
      </mesh>
      {/* windshield, split by a center pillar */}
      <mesh position={[0, 0.205, -0.338]} rotation={[0.12, 0, 0]}>
        <boxGeometry args={[0.235, 0.13, 0.01]} />
        <meshStandardMaterial color={GLASS} emissive="#3a6a85" emissiveIntensity={0.5} roughness={0.1} metalness={0.2} />
      </mesh>
      <mesh position={[0, 0.205, -0.342]}>
        <boxGeometry args={[0.008, 0.13, 0.006]} />
        <meshStandardMaterial color={DARK} roughness={0.5} />
      </mesh>
      {/* side door windows + door seam/handle detail on each flank */}
      {[-0.141, 0.141].map((x, i) => (
        <group key={`door${i}`}>
          <mesh position={[x, 0.2, -0.235]}>
            <boxGeometry args={[0.006, 0.095, 0.14]} />
            <meshStandardMaterial color={GLASS} emissive="#3a6a85" emissiveIntensity={0.4} roughness={0.1} metalness={0.2} />
          </mesh>
          <mesh position={[x, 0.11, -0.2]}>
            <boxGeometry args={[0.006, 0.16, 0.003]} />
            <meshStandardMaterial color={RED_DK} roughness={0.4} metalness={0.3} />
          </mesh>
          <mesh position={[x > 0 ? 0.144 : -0.144, 0.14, -0.235]}>
            <boxGeometry args={[0.006, 0.012, 0.045]} />
            <meshStandardMaterial color={CHROME} roughness={0.3} metalness={0.6} />
          </mesh>
        </group>
      ))}
      {/* side mirrors, mounted just ahead of the doors */}
      {[-0.15, 0.15].map((x, i) => (
        <group key={`mir${i}`} position={[x, 0.22, -0.31]}>
          <mesh rotation={[0, 0, Math.PI / 2]}>
            <cylinderGeometry args={[0.006, 0.006, 0.03, 6]} />
            <meshStandardMaterial color={DARK} metalness={0.6} roughness={0.4} />
          </mesh>
          <mesh position={[x > 0 ? 0.025 : -0.025, 0, 0]}>
            <boxGeometry args={[0.018, 0.035, 0.035]} />
            <meshStandardMaterial color={CHROME} roughness={0.3} metalness={0.6} />
          </mesh>
        </group>
      ))}
      {/* cab step rails, below each door */}
      {[-0.14, 0.14].map((x, i) => (
        <mesh key={`step${i}`} position={[x, 0.075, -0.2]}>
          <boxGeometry args={[0.03, 0.012, 0.09]} />
          <meshStandardMaterial color={PANEL} roughness={0.5} metalness={0.4} />
        </mesh>
      ))}

      {/* main hose-bed body */}
      <mesh position={[0, 0.185, 0.1]}>
        <boxGeometry args={[0.29, 0.22, 0.48]} />
        <meshStandardMaterial color={RED} emissive={emissive} emissiveIntensity={intensity * 0.25} roughness={0.35} metalness={0.3} />
      </mesh>
      {/* white waist stripe wrapping the body */}
      <mesh position={[0, 0.12, 0.1]}>
        <boxGeometry args={[0.293, 0.038, 0.48]} />
        <meshStandardMaterial color={WHITE} roughness={0.4} />
      </mesh>
      {/* thin chrome trim breaking up the stripe/body line */}
      <mesh position={[0, 0.098, 0.1]}>
        <boxGeometry args={[0.294, 0.006, 0.48]} />
        <meshStandardMaterial color={CHROME} roughness={0.25} metalness={0.7} />
      </mesh>

      {/* side tool/equipment compartment doors — recessed panels with
          louvered lines and a handle, two per flank */}
      {[-0.146, 0.146].map((x, i) => (
        <group key={`comp${i}`}>
          {[-0.03, 0.19].map((z, j) => (
            <group key={j} position={[x, 0.185, z]}>
              <mesh>
                <boxGeometry args={[0.006, 0.13, 0.15]} />
                <meshStandardMaterial color={RED_DK} roughness={0.45} metalness={0.25} />
              </mesh>
              {Array.from({ length: 3 }).map((_, k) => (
                <mesh key={k} position={[x > 0 ? 0.0035 : -0.0035, 0.03 - k * 0.028, 0]}>
                  <boxGeometry args={[0.001, 0.004, 0.13]} />
                  <meshStandardMaterial color={DARK} roughness={0.6} />
                </mesh>
              ))}
              <mesh position={[x > 0 ? 0.006 : -0.006, -0.045, 0.05]}>
                <boxGeometry args={[0.01, 0.01, 0.03]} />
                <meshStandardMaterial color={CHROME} roughness={0.25} metalness={0.7} />
              </mesh>
            </group>
          ))}
        </group>
      ))}

      {/* pump panel — control gauges just behind the cab on the driver's side */}
      <group position={[-0.147, 0.145, -0.16]}>
        <mesh>
          <boxGeometry args={[0.006, 0.11, 0.1]} />
          <meshStandardMaterial color={PANEL} roughness={0.45} metalness={0.4} />
        </mesh>
        {[[-0.02, 0.02], [0.02, 0.02], [-0.02, -0.02], [0.02, -0.02]].map((p, i) => (
          <mesh key={i} position={[-0.006, p[0], p[1]]} rotation={[0, Math.PI / 2, 0]}>
            <cylinderGeometry args={[0.009, 0.009, 0.004, 10]} />
            <meshStandardMaterial color={CHROME} roughness={0.3} metalness={0.6} />
          </mesh>
        ))}
      </group>

      {/* dept lettering plaque on each flank */}
      {[-0.147, 0.147].map((x, i) => (
        <mesh key={i} position={[x, 0.185, 0.13]} rotation={[0, x > 0 ? Math.PI / 2 : -Math.PI / 2, 0]}>
          <planeGeometry args={[0.2, 0.05]} />
          <meshStandardMaterial map={letteringTex} transparent roughness={0.5} />
        </mesh>
      ))}

      {/* rooftop water-tank hatch */}
      <mesh position={[0, 0.302, 0.12]}>
        <cylinderGeometry args={[0.03, 0.03, 0.015, 12]} />
        <meshStandardMaterial color={PANEL} roughness={0.5} metalness={0.4} />
      </mesh>

      {/* roof ladder rack, braced by angled support struts down to the body */}
      <mesh position={[0, 0.31, 0.06]}>
        <boxGeometry args={[0.13, 0.025, 0.54]} />
        <meshStandardMaterial color="#8a8f99" roughness={0.5} metalness={0.4} />
      </mesh>
      {Array.from({ length: 9 }).map((_, i) => (
        <mesh key={i} position={[0, 0.31, -0.19 + i * 0.06]}>
          <boxGeometry args={[0.13, 0.01, 0.008]} />
          <meshStandardMaterial color="#5c6068" roughness={0.5} metalness={0.5} />
        </mesh>
      ))}
      {[-0.2, 0.13].map((z, i) => (
        [-0.055, 0.055].map((x, j) => (
          <mesh key={`${i}-${j}`} position={[x, 0.25, z]} rotation={[0, 0, x > 0 ? -0.25 : 0.25]}>
            <boxGeometry args={[0.012, 0.12, 0.012]} />
            <meshStandardMaterial color="#5c6068" roughness={0.5} metalness={0.5} />
          </mesh>
        ))
      ))}

      {/* rear hose reel */}
      <mesh position={[0, 0.155, 0.325]} rotation={[Math.PI / 2, 0, 0]}>
        <cylinderGeometry args={[0.075, 0.075, 0.035, 16]} />
        <meshStandardMaterial color={PANEL} roughness={0.5} metalness={0.4} />
      </mesh>
      <mesh position={[0, 0.155, 0.325]} rotation={[Math.PI / 2, 0, 0]}>
        <torusGeometry args={[0.06, 0.008, 8, 16]} />
        <meshStandardMaterial color="#5c6068" roughness={0.6} metalness={0.4} />
      </mesh>

      {/* reflective chevron tailboard */}
      <mesh position={[0, 0.075, 0.34]}>
        <boxGeometry args={[0.27, 0.05, 0.006]} />
        <meshStandardMaterial map={chevronTex} roughness={0.5} />
      </mesh>
      {/* rear step/tailboard grating */}
      <mesh position={[0, 0.045, 0.345]}>
        <boxGeometry args={[0.24, 0.015, 0.03]} />
        <meshStandardMaterial color={PANEL} roughness={0.6} metalness={0.3} />
      </mesh>

      {/* exhaust stack, driver's side, behind the cab */}
      <mesh position={[-0.135, 0.12, -0.08]}>
        <cylinderGeometry args={[0.012, 0.012, 0.14, 8]} />
        <meshStandardMaterial color="#8a8f99" roughness={0.4} metalness={0.6} />
      </mesh>

      {/* wheel-arch flares */}
      {[[-0.135, -0.26], [0.135, -0.26], [-0.135, 0.02], [0.135, 0.02], [-0.135, 0.28], [0.135, 0.28]].map((p, i) => (
        <mesh key={i} position={[p[0], 0.09, p[1]]}>
          <boxGeometry args={[0.07, 0.02, 0.12]} />
          <meshStandardMaterial color={DARK} roughness={0.7} metalness={0.1} />
        </mesh>
      ))}
      {/* front wheels (single) */}
      {[[-0.135, 0.062, -0.26], [0.135, 0.062, -0.26]].map((p, i) => (
        <Wheel key={`f${i}`} position={p} radius={0.065} width={0.065} />
      ))}
      {/* rear wheels — dual (two tires per side) on both rear axles, as on
          a real pumper apparatus */}
      {[0.02, 0.28].map((z, ai) => (
        [-0.135, 0.135].map((x, si) => (
          [-0.032, 0.032].map((dx, di) => (
            <Wheel key={`r${ai}-${si}-${di}`} position={[x + dx, 0.062, z]} radius={0.065} width={0.05} />
          ))
        ))
      ))}

      {/* headlights */}
      <mesh position={[-0.1, 0.115, -0.34]}><sphereGeometry args={[0.022, 6, 6]} /><meshStandardMaterial color="#fff" emissive="#ffffaa" emissiveIntensity={2} /></mesh>
      <mesh position={[0.1, 0.115, -0.34]}><sphereGeometry args={[0.022, 6, 6]} /><meshStandardMaterial color="#fff" emissive="#ffffaa" emissiveIntensity={2} /></mesh>
      {/* amber corner marker lights */}
      <mesh position={[-0.14, 0.13, -0.335]}><sphereGeometry args={[0.01, 6, 6]} /><meshStandardMaterial color="#ffaa22" emissive="#ff9900" emissiveIntensity={1.8} /></mesh>
      <mesh position={[0.14, 0.13, -0.335]}><sphereGeometry args={[0.01, 6, 6]} /><meshStandardMaterial color="#ffaa22" emissive="#ff9900" emissiveIntensity={1.8} /></mesh>
      {/* taillights */}
      <mesh position={[-0.11, 0.13, 0.345]}><sphereGeometry args={[0.018, 6, 6]} /><meshStandardMaterial color="#ff2222" emissive="#ff0000" emissiveIntensity={1.5} /></mesh>
      <mesh position={[0.11, 0.13, 0.345]}><sphereGeometry args={[0.018, 6, 6]} /><meshStandardMaterial color="#ff2222" emissive="#ff0000" emissiveIntensity={1.5} /></mesh>
      {/* amber side-marker lights along the body */}
      {[-0.18, 0, 0.18].map((z, i) => (
        <mesh key={i} position={[-0.148, 0.185, z]}><boxGeometry args={[0.004, 0.012, 0.012]} /><meshStandardMaterial color="#ffaa22" emissive="#ff9900" emissiveIntensity={1.5} /></mesh>
      ))}
      {[-0.18, 0, 0.18].map((z, i) => (
        <mesh key={i} position={[0.148, 0.185, z]}><boxGeometry args={[0.004, 0.012, 0.012]} /><meshStandardMaterial color="#ffaa22" emissive="#ff9900" emissiveIntensity={1.5} /></mesh>
      ))}

      {/* front corner strobes, in addition to the main roof beacon */}
      <LightBar position={[-0.11, 0.293, -0.245]} width={0.06} />
      <LightBar position={[0.11, 0.293, -0.245]} width={0.06} />
      {/* flashing roof beacon */}
      <LightBar position={[0, 0.325, -0.1]} width={0.24} />
    </group>
  );
}

// Maps the event log's emergency label (see EMERGENCY_TYPES in
// useTrafficData.js — "🚑 Ambulance" / "🚒 Fire Truck" / "🚓 Police") to the
// dedicated model spawned in the intersection view. Police keeps riding as
// a regular car (no dedicated model was requested), and anything else
// unrecognized also falls back to 'car' rather than null — the spawn
// effect below needs SOME key to actually create an EmergencyVehicle;
// returning null here used to make it bail out entirely, so a Police
// (or any other unmapped) emergency never got a vehicle at all, which
// meant its pole's blinking-yellow preemption light — tied to that
// vehicle actually crossing the stop line — never cleared and blinked
// forever.
function emergencyModelKey(type) {
  if (!type) return 'car';
  if (type.includes('Ambulance')) return 'ambulance';
  if (type.includes('Fire')) return 'firetruck';
  return 'car';
}

const MERGEABLE_VEHICLES = new Set(['car', 'bike', 'truck', 'bus']);
const VEHICLE_MODELS = { car: CarModel, bike: BikeModel, truck: TruckModel, bus: BusModel, ambulance: AmbulanceModel, firetruck: FireTruckModel };
// Rotation (rad, Y axis) that turns each model's default -Z "forward" to face the lane's direction of travel.
// Lane order is [North, South, East, West] — matches the canonical order everywhere else.
const VEHICLE_ROT = [0, Math.PI, Math.PI / 2, -Math.PI / 2];

// ── Turning geometry ──────────────────────────────────────────────────────
// Unit forward/right vectors per lane, in the same (x, z) terms getPos()
// already used (right = forward rotated -90°, i.e. the side a vehicle's
// own offset `o` sits on — see the getPos comment below for how that was
// derived from the original per-lane switch statement).
const LANE_FORWARD = [[0, -1], [0, 1], [-1, 0], [1, 0]];
const LANE_RIGHT   = [[-1, 0], [1, 0], [0, 1], [0, -1]];
// Where lane N's own approach starts (its spawn edge), matching the old
// getPos()'s case statement (half = ROAD_LEN / 2).
const LANE_START = [[0, ROAD_LEN / 2], [0, -ROAD_LEN / 2], [ROAD_LEN / 2, 0], [-ROAD_LEN / 2, 0]];

// Which lane a vehicle merges onto after turning right/left out of lane N —
// e.g. lane 0 (heading south) turning right now heads west, the same
// direction lane 2's traffic already travels. Derived once (see the
// accompanying design notes) from LANE_FORWARD being a plain ±90° rotation
// pair for every lane, so it's fixed regardless of which lane you start in.
const TARGET_LANE_RIGHT = [2, 3, 1, 0];
const TARGET_LANE_LEFT  = [3, 2, 0, 1];

// t-fractions (0-1 along a full approach) where a vehicle's centerline
// crosses the intersection box edges — same box every lane shares, so
// these are constant. Used both to know when to start/stop curving and,
// for a turning vehicle, to locate the point on the TARGET lane's own
// path it merges into.
const T_ENTER = (ROAD_LEN / 2 - ROAD_HALF) / ROAD_LEN;
const T_EXIT  = (ROAD_LEN / 2 + ROAD_HALF) / ROAD_LEN;

// World position for lane `lane` at progress `t` (0-1), offset `o` from
// that lane's centerline — the same formula every straight approach used
// (and, for a turning vehicle, what it collapses to before/after the
// curve). Kept lane-generic (vs. the old per-lane switch) so it can be
// reused for the target lane a turning vehicle merges into.
function laneAxisPos(lane, t, o) {
  const [fx, fz] = LANE_FORWARD[lane];
  const [rx, rz] = LANE_RIGHT[lane];
  const [sx, sz] = LANE_START[lane];
  return new THREE.Vector3(sx + fx * t * ROAD_LEN + rx * o, 0, sz + fz * t * ROAD_LEN + rz * o);
}

// How many vehicles spawn per sub-lane (inner/outer) on each approach — was
// a fixed 4, then 6, then 8, now bumped up further so each direction
// carries noticeably more traffic (2 sub-lanes x 10 = up to 20 vehicles per
// approach, 80 across all 4 approaches, instead of 16/64).
const VEHICLES_PER_SUBLANE = 10;

// Vehicles now start with NEGATIVE progress — physically positioned behind
// the road's entry edge, along the same straight lane line, instead of
// somewhere already on/inside the visible road. laneAxisPos() is a plain
// linear formula (start + forward * t * ROAD_LEN), so a negative t is a
// perfectly real point further back along that incoming lane — off past
// the visible ground plane, hidden by scale (fade() below returns 0 scale
// for t < 0) and by the scene fog. These vehicles then drive toward the
// intersection using the exact same per-frame motion as everything else
// (see the useFrame loop in LaneVehicle) — there's no separate timer or
// visibility flag; they cross into view at t=0 purely because they
// actually travelled there, arriving staggered simply because they
// started at different distances behind the line.
// APPROACH_LEAD is how far behind (in the same t-units as the rest of the
// lane) the initial queue starts — 1.0 is a full lane-length behind, which
// at SPEED (0.10 t/sec, see LaneVehicle) takes up to ~10s to arrive.
const APPROACH_LEAD = 1.0;

// How close (in the same t-units, behind the entry line) a vehicle gets
// pulled in the instant it's converted into the emergency model — see
// `emergencyOverride` in LaneVehicle. Whichever queued slot gets picked
// could otherwise still be sitting anywhere up to a full APPROACH_LEAD
// (~10s at SPEED) back, depending on how much of the queue had already
// spawned by the time the emergency fired. Snapping it in to this much
// closer starting point (~1.5s away at SPEED 0.10) makes it show up
// promptly after conversion while still staying negative — i.e. it's still
// off-road/invisible at the moment of conversion, so it still always
// converts strictly before it spawns, it just doesn't have to drive nearly
// as far to get there. This only ever pulls a vehicle CLOSER, never
// further away, so it can't undo a slot that was already nearer than this.
const EMERGENCY_CLOSE_LEAD = 0.15;

// Deterministic-but-varied per-lane traffic generator. Replaces the old
// fixed, identically-spaced grid (every lane reused the exact same
// [0.05, 0.3, 0.55, 0.8] positions and cycled through the same type
// sequence) with irregular spacing and a randomized vehicle mix, seeded per
// lane/sub-lane so it's stable across re-renders but genuinely different
// from one approach — and one sub-lane — to the next.
//
// `turnOptions` is the pair of moves legal from this sub-lane — real
// intersections only let the median-side ("inner") lane go straight or
// left, and the curb-side ("outer") lane go straight or right, so callers
// pass ['straight','left'] or ['straight','right']. Each vehicle rolls
// independently between the two (weighted toward straight) so a sub-lane
// reads as mixed through-and-turning traffic rather than everyone turning.
function makeLaneSpawn(count, seed, turnOptions = ['straight']) {
  let s = seed;
  const rand = () => { s = (s * 9301 + 49297) % 233280; return s / 233280; };
  // Slots spread out across APPROACH_LEAD worth of NEGATIVE t (behind the
  // road's entry edge), instead of across the full [0, 1) lane length —
  // so every vehicle starts off the visible road and has to actually drive
  // in to appear, rather than being scattered (visible) across the lane
  // from the first frame.
  const base = APPROACH_LEAD / count;
  // Random slot offset, rolled once per sub-lane from its own seed. Without
  // this, inner and outer both used the exact same (i + 0.5) * base slots
  // with only tiny jitter, so vehicle i in one sub-lane always sat almost
  // directly beside vehicle i in the other — reading as pairs of cars
  // magically moving in lockstep. Shifting one sub-lane's whole slot grid
  // by a random fraction of a slot breaks that alignment so the two lanes'
  // traffic looks properly independent.
  const phase = rand() * base;
  const items = [];
  for (let i = 0; i < count; i++) {
    // Jitter kept well inside the slot width so spawn gaps never dip below
    // CAR_GAP (the minimum queueing distance) even after randomizing.
    const jitter = (rand() - 0.5) * base * 0.5;
    // Negative: -(i + 0.5) * base places vehicle 0 closest to the line
    // (arrives first) and the last vehicle furthest back (arrives last).
    let pos = -((i + 0.5) * base + phase + jitter);
    pos = Math.min(-0.001, pos); // stay strictly behind the entry edge
    const r = rand();
    const type = r < 0.5 ? 'car' : r < 0.7 ? 'bike' : r < 0.88 ? 'truck' : 'bus';
    const colorSeed = Math.floor(rand() * 997);
    // 50/50 split: half the vehicles in each sub-lane take the turning
    // option available to them (left for inner, right for outer), the
    // other half go straight through.
    const turn = (turnOptions.length > 1 && rand() < 0.5) ? turnOptions[1] : 'straight';
    items.push({ pos, type, colorSeed, turn });
  }
  // Must stay sorted ascending by position — the queueing logic assumes
  // array index order matches spatial order (index N+1 is always the
  // vehicle ahead of index N). Ascending still holds with negative values
  // (e.g. -0.9 behind -0.1): index N+1 is always closer to the line.
  items.sort((a, b) => a.pos - b.pos);

  // The jitter above is bounded well inside a slot, but with enough
  // vehicles packed into one lane two adjacent jittered spawns can still
  // land closer together than CAR_GAP — the in-motion queueing logic only
  // stops them from getting closer than CAR_GAP from then on, it never
  // fixes an overlap they spawned with. Walk the sorted list once and push
  // any pair that's already tighter than the queueing minimum apart, so no
  // two vehicles ever start (or can therefore ever be) overlapping.
  const SPAWN_MIN_GAP = CAR_GAP + 0.02; // small safety margin above the moving-queue minimum
  for (let i = 1; i < items.length; i++) {
    if (items[i].pos - items[i - 1].pos < SPAWN_MIN_GAP) {
      items[i].pos = items[i - 1].pos + SPAWN_MIN_GAP;
    }
  }

  return {
    positions: items.map((it) => it.pos),
    types: items.map((it) => it.type),
    colorSeeds: items.map((it) => it.colorSeed),
    turns: items.map((it) => it.turn),
  };
}


// Real-style 3-bulb signal head (red / yellow / green), used on every pole so
// each approach shows its own true state — only one lane lit green (or amber
// mid-transition) at a time, every other approach solid red. Lamps sit in a
// horizontal row (left→right: red, yellow, green) to match a mast-arm-style
// housing that hangs level over the road, rather than a pole-mounted box
// with the lamps stacked vertically.
// ── Countdown display texture — renders "STP" (stop) or a live seconds
// count onto a small canvas, used as the face of the black display box
// mounted on each pole. Recomputed only when the text/color actually
// changes (new second, or a state flip), not every frame.
function useDigitalDisplayTexture(text, color) {
  return useMemo(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 128;
    canvas.height = 96;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#000000';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    // Soft color wash behind the digits — on its own the red STP/yellow EMG
    // text reads as almost pure black at pole distance (red and yellow are
    // much less luminant than the green seconds countdown at the same
    // shadowBlur), so this fills the box with a low-alpha tint of the same
    // color to lift its overall brightness to match the green readout.
    const wash = ctx.createRadialGradient(
      canvas.width / 2, canvas.height / 2, 4,
      canvas.width / 2, canvas.height / 2, canvas.width * 0.6
    );
    wash.addColorStop(0, color);
    ctx.save();
    ctx.globalAlpha = 0.35;
    ctx.fillStyle = wash;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.restore();

    ctx.font = 'bold 66px "Space Mono", monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    // Two glow passes (wide + tight) plus a solid fill — stronger and more
    // even halo than a single shadowBlur pass, so STP/EMG glow as brightly
    // as the green SEC countdown instead of looking dim/unlit.
    ctx.shadowColor = color;
    ctx.shadowBlur = 34;
    ctx.fillStyle = color;
    ctx.fillText(text, canvas.width / 2, canvas.height / 2 + 2, canvas.width * 0.88);
    ctx.shadowBlur = 16;
    ctx.fillText(text, canvas.width / 2, canvas.height / 2 + 2, canvas.width * 0.88);
    ctx.shadowBlur = 0;
    ctx.fillText(text, canvas.width / 2, canvas.height / 2 + 2, canvas.width * 0.88);

    const tex = new THREE.CanvasTexture(canvas);
    tex.needsUpdate = true;
    return tex;
  }, [text, color]);
}

// Black countdown display box — mounted directly on the vertical pole
// (separate from the overhead signal head). Shows "STP" while the
// approach is red/yellow, and counts down live seconds while it's green,
// matching the same secondsLeft/state pairing the Signal Timing card and
// the overhead lamps use (see utils/signalDisplay.js).
function PoleCountdownDisplay({ state, secondsLeft, isEmergency }) {
  const isGreen = !isEmergency && state === 'green';
  const isYellow = !isEmergency && state === 'yellow';
  const showSeconds = isGreen && secondsLeft != null;
  const text = isEmergency ? 'EMG' : showSeconds ? String(Math.max(0, Math.ceil(secondsLeft))) : 'STP';
  // Emergency now reads as blinking yellow (matching the SignalHead bulb
  // above) instead of a steady orange readout.
  const color = isEmergency ? '#ffcc00' : showSeconds ? '#00ff88' : isYellow ? '#ffcc00' : '#ff3344';
  const texture = useDigitalDisplayTexture(text, color);
  const faceMatRef = useRef();

  // Blink the whole "EMG" readout by tinting the texture dark/bright each
  // frame — cheaper than regenerating the canvas texture every frame, and
  // uses the same 0.4s timing as the SignalHead bulb so both blink in sync.
  useFrame(({ clock }) => {
    if (!isEmergency || !faceMatRef.current) return;
    const on = Math.floor(clock.elapsedTime / 0.4) % 2 === 0;
    faceMatRef.current.color.setScalar(on ? 1 : 0.12);
  });

  return (
    <group>
      {/* Black housing */}
      <mesh castShadow>
        <boxGeometry args={[0.26, 0.22, 0.07]} />
        <meshStandardMaterial color="#0a0a0a" metalness={0.6} roughness={0.35} />
      </mesh>
      {/* Digital face */}
      <mesh position={[0, 0, 0.036]}>
        <planeGeometry args={[0.2, 0.16]} />
        <meshBasicMaterial ref={faceMatRef} map={texture} toneMapped={false} transparent />
      </mesh>
    </group>
  );
}

function SignalHead({ state, isEmergency }) {
  const isRed    = !isEmergency && state === 'red';
  const isYellow = !isEmergency && state === 'yellow';
  const isGreen  = !isEmergency && state === 'green';

  const yellowMatRef = useRef();

  // Emergency override now reads as a constantly-blinking yellow bulb
  // (matching a real signal's emergency-preemption behavior) instead of a
  // steady orange light on the red bulb. Driven imperatively every frame
  // via useFrame rather than React state, so it blinks smoothly without
  // triggering a re-render each toggle.
  useFrame(({ clock }) => {
    if (!isEmergency || !yellowMatRef.current) return;
    const on = Math.floor(clock.elapsedTime / 0.4) % 2 === 0;
    yellowMatRef.current.color.set(on ? '#ffcc00' : '#332600');
    yellowMatRef.current.emissive.set(on ? '#ffaa00' : '#221a00');
    yellowMatRef.current.emissiveIntensity = on ? 2.4 : 0.15;
  });

  return (
    <group position={[0, 0, 0.09]}>
      <mesh position={[-0.14, 0, 0]}>
        <sphereGeometry args={[0.06, 10, 10]} />
        <meshStandardMaterial
          color={isRed ? '#ff3344' : '#3a0008'}
          emissive={isRed ? '#ff2233' : '#220008'}
          emissiveIntensity={isRed ? 2.2 : 0.15}
        />
      </mesh>
      <mesh position={[0, 0, 0]}>
        <sphereGeometry args={[0.06, 10, 10]} />
        <meshStandardMaterial
          ref={yellowMatRef}
          color={isYellow || isEmergency ? '#ffcc00' : '#332600'}
          emissive={isYellow || isEmergency ? '#ffaa00' : '#221a00'}
          emissiveIntensity={isYellow || isEmergency ? 2.2 : 0.15}
        />
      </mesh>
      <mesh position={[0.14, 0, 0]}>
        <sphereGeometry args={[0.06, 10, 10]} />
        <meshStandardMaterial
          color={isGreen ? '#00ff88' : '#002211'}
          emissive={isGreen ? '#00cc66' : '#001108'}
          emissiveIntensity={isGreen ? 2.2 : 0.15}
        />
      </mesh>
    </group>
  );
}

// Pole placement — each pole is mounted across the intersection from the
// approach it controls and faces straight down that road toward oncoming
// traffic. `lane` is that approach's index into the `signals` array, using
// the canonical order [North, South, East, West] — so every pole can show
// its OWN true green/yellow/red state instead of copying whichever lane the
// camera is on.
// Swaps which physical approach (North/South/East/West position in the 3D
// scene) lane 2 and lane 3 (signals indices 1 and 2) visually occupy. With
// the original 1:1 mapping, lane 1 turning red was followed by its
// opposite approach (lane 2) turning green instead of the approach on its
// right (lane 3) — this remaps the *visual* position only. The Signal
// Timing card is untouched: it still reads signals[1]/signals[2] by their
// own index/name. Self-inverse (swap is its own undo), so the same array
// converts signals-index -> physical-position and back.
const SWAP_2_3 = [0, 2, 1, 3];

const POLE_CONFIGS = [
  { pos: [-1.55, 0, -1.55], facing: -Math.PI / 2 + Math.PI / 2, lane: 2 }, // SW corner → faces East approach
  { pos: [ 1.55, 0, -1.55], facing: Math.PI + Math.PI / 2,       lane: 0 }, // SE corner → faces North approach
  { pos: [-1.55, 0,  1.55], facing: 0 + Math.PI / 2,             lane: 1 }, // NW corner → faces South approach
  { pos: [ 1.55, 0,  1.55], facing: Math.PI / 2 + Math.PI / 2,   lane: 3 }, // NE corner → faces West approach
];

// ── Minimal intersection scene (same assets, lighter for 4 canvases) ────────
function MiniScene({ activeLane, signals, signalPhaseIndex, laneIndex, emergency, phaseRemaining, isLight, connection }) {
  const groupRef = useRef();
  // Freeze the sway phase offset at mount — it's only meant to desync the
  // subtle idle sway visually, not to track which lane is currently active.
  // Using the live `laneIndex` here caused a visible rotation jump every
  // time a different lane got the green light.
  const swayOffsetRef = useRef(laneIndex);

  // Per-approach, per-sub-lane traffic layout — irregular spacing, mixed
  // vehicle types, generated once at mount (see makeLaneSpawn above) so
  // every direction gets its own distinct, non-repeating arrangement
  // instead of the old identical fixed grid.
  const laneSpawnRef = useRef([0, 1, 2, 3].map((l) => ({
    inner: makeLaneSpawn(VEHICLES_PER_SUBLANE, l * 131 + 17, ['straight', 'left']),
    outer: makeLaneSpawn(VEHICLES_PER_SUBLANE, l * 131 + 59, ['straight', 'right']),
  })));

  // One shared, mutable distance array per approach/sub-lane (4 lanes x
  // inner+outer). Each LaneVehicle writes its own unwrapped travel distance
  // into its slot every frame and reads the slot ahead of it to know how
  // close it's allowed to get — that's what lets a queue form gradually,
  // car by car, instead of every vehicle just freezing in place on red.
  const laneDistRefs = useRef([0, 1, 2, 3].map((l) => ({
    inner: laneSpawnRef.current[l].inner.positions.slice(),
    outer: laneSpawnRef.current[l].outer.positions.slice(),
  })));

  useFrame(({ clock }) => {
    if (groupRef.current) {
      groupRef.current.rotation.y = Math.sin(clock.getElapsedTime() * 0.2 + swayOffsetRef.current) * 0.03;
    }
  });

  // Per-approach state for all 4 lanes (West/South/East/North), used below
  // to spawn traffic on every approach and to stop/start it at the right
  // signal. A pole is physically mounted across the intersection from the
  // approach it controls (real-world convention: the North-approach signal
  // sits on the south corner facing north back at oncoming drivers), so the
  // vehicles that sit nearest a given pole actually belong to that pole's
  // OPPOSITE lane. Driving vehicle motion straight off `signals[l]` made the
  // far-side lane move while the near-side pole showed green, which read as
  // "the wrong side is moving." Pulling each lane's motion from its opposite
  // lane's signal instead makes the vehicles next to a green pole the ones
  // that move — north signal green now starts the south lane, and vice versa
  // (same idea for east/west). The signal heads themselves still show their
  // own correct lane's real state — only vehicle movement is remapped here.
  const OPPOSITE_LANE = [1, 0, 3, 2]; // 0 N<->S 1, 2 E<->W 3
  const laneInfo = [0, 1, 2, 3].map((l) => {
    // OPPOSITE_LANE[l] is the physical approach whose pole sits near
    // physical position l; SWAP_2_3 then converts that physical position
    // to the actual signals index driving it post lane-2/lane-3 swap.
    const src = SWAP_2_3[OPPOSITE_LANE[l]];
    const state = signals?.[src]?.state ?? (src === signalPhaseIndex ? 'green' : 'red');
    const emg = emergency?.active && emergency.lane === src;
    return {
      state,
      isGreen: state === 'green',
      isYellow: state === 'yellow',
      isEmergency: emg,
    };
  });

  // ── Emergency vehicle = a converted normal vehicle, not a spawned extra ──
  // Previously an emergency triggered a wholly separate "phantom"
  // ambulance/firetruck entity layered on top of the existing traffic.
  // Instead, we now reach into that approach's own queue and swap the
  // MODEL of whichever slot hasn't reached the road yet (still negative in
  // its distArray — i.e. it hasn't spawned/become visible) and is closest
  // to doing so, so the conversion always lands before that vehicle
  // actually appears. From then on it drives and behaves exactly like the
  // dedicated vehicle used to (never stops for the light — see `isEmergency`
  // below — beacon glow, right of way), it's just genuinely one of the
  // queue's own vehicles wearing the emergency model instead of an
  // additional one. It keeps that model until it has actually driven all
  // the way off the far edge and wrapped back around to a fresh lap (see
  // LaneVehicle's `wrapped` branch / onEmergencyComplete below) — NOT just
  // because `emergency.active` flips back off, which would make it look
  // like it "turned into" a normal car mid-drive.
  //
  // This is a LIST, not a single slot, on purpose: a fresh emergency on a
  // different approach (or even the same one, back-to-back) can land while
  // an earlier converted vehicle hasn't finished its own pass yet. Keeping
  // every in-flight conversion tracked independently means each one still
  // gets its own pole-cleared/revert-on-completion handling no matter how
  // many are overlapping, instead of a new one silently overwriting and
  // orphaning the previous one (which would leave it stuck as an ambulance
  // forever, un-reverted, and it'd stop honoring the "always moving" rule
  // the instant it stopped being tracked).
  const [emgOverrides, setEmgOverrides] = useState([]);
  const handledEmergencyIdsRef = useRef(new Set());

  useEffect(() => {
    if (!emergency?.active || !emergency.detectedAt) return;
    if (handledEmergencyIdsRef.current.has(emergency.detectedAt)) return;
    const key = emergencyModelKey(emergency.type);
    if (!key) return;
    // Find which physical approach position (l) this emergency's signal
    // index maps to — the inverse of the src = SWAP_2_3[OPPOSITE_LANE[l]]
    // lookup laneInfo uses above (both SWAP_2_3 and OPPOSITE_LANE are
    // involutions, so a small search is simplest/least error-prone here).
    let laneIdx = emergency.lane;
    for (let l = 0; l < 4; l++) {
      if (SWAP_2_3[OPPOSITE_LANE[l]] === emergency.lane) { laneIdx = l; break; }
    }

    // Slots on this approach already claimed by another still-in-flight
    // conversion are off-limits — otherwise two overlapping emergencies on
    // the same approach could both grab the same vehicle.
    const claimed = new Set(
      emgOverrides.filter((o) => o.laneIndex === laneIdx).map((o) => o.idx)
    );

    // Pick the inner-lane slot on that approach that's still behind the
    // entry line (distArray value < 0 → hasn't spawned onto the visible
    // road yet) and nearest to 0 — i.e. whichever vehicle is due to arrive
    // soonest. Converting that one guarantees the swap always happens
    // pre-spawn, exactly like the user asked, instead of an already-visible
    // car changing model mid-drive.
    const dist = laneDistRefs.current[laneIdx].inner;
    let bestIdx = -1;
    let bestPos = -Infinity;
    for (let i = 0; i < dist.length; i++) {
      if (claimed.has(i)) continue;
      if (dist[i] < 0 && dist[i] > bestPos) { bestPos = dist[i]; bestIdx = i; }
    }
    // Rare fallback: every unclaimed slot on this approach already made it
    // onto the road (very light/short queue). Convert whichever one is
    // earliest in its own lap — the one that'll cycle back off-road and
    // cleanly wrap into the emergency model soonest.
    if (bestIdx === -1) {
      for (let i = 0; i < dist.length; i++) {
        if (claimed.has(i)) continue;
        const frac = dist[i] - Math.floor(dist[i]);
        const bestFrac = bestIdx === -1 ? Infinity : dist[bestIdx] - Math.floor(dist[bestIdx]);
        if (frac < bestFrac) bestIdx = i;
      }
    }
    if (bestIdx === -1) return;

    handledEmergencyIdsRef.current.add(emergency.detectedAt);
    // Mutate the spawn layout directly — LaneVehicle reads its vehicleType
    // off this same ref every render, so the swap takes effect as soon as
    // the state update below triggers the next render.
    laneSpawnRef.current[laneIdx].inner.types[bestIdx] = key;
    setEmgOverrides((prev) => [...prev, { id: emergency.detectedAt, laneIndex: laneIdx, idx: bestIdx, crossedPole: false }]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [emergency?.active, emergency?.detectedAt, emergency?.type, emergency?.lane]);

  // Marks the converted vehicle as having crossed its stop line/pole — used
  // below to stop that pole's blinking yellow the moment it happens,
  // instead of only reacting to the backend's fixed override timer. Also
  // tells the real backend right away (POST /api/emergency/clear) so the
  // override itself ends in real time too — not just the local light —
  // matching what the Signal Timing card and Event Log show. Only fired
  // against a real backend (`connection === 'live'`); the local-sim
  // fallback has no backend to call and already clears itself on its own
  // fixed timer.
  const handleEmergencyCrossPole = (id) => {
    setEmgOverrides((prev) => prev.map((o) => (o.id === id ? { ...o, crossedPole: true } : o)));
    if (connection === 'live') {
      post('/api/emergency/clear').catch(() => {});
    }
  };

  // Fires once the converted vehicle has actually driven all the way off
  // the far edge and wrapped around to a fresh lap (see LaneVehicle's
  // `wrapped` branch) — only then does its slot revert to an ordinary,
  // randomly-typed vehicle (the same car/bike/truck/bus mix every other
  // slot rolls), so it doesn't keep reappearing as an ambulance lap after
  // lap, and the slot is freed for the next emergency to pick.
  const handleEmergencyComplete = (id) => {
    setEmgOverrides((prev) => {
      const found = prev.find((o) => o.id === id);
      if (!found) return prev;
      const r = Math.random();
      const revertType = r < 0.5 ? 'car' : r < 0.7 ? 'bike' : r < 0.88 ? 'truck' : 'bus';
      laneSpawnRef.current[found.laneIndex].inner.types[found.idx] = revertType;
      return prev.filter((o) => o.id !== id);
    });
  };


  const concreteTex = useConcreteTexture(PLAZA_SIZE, PLAZA_SIZE);
  const nsAsphaltTex = useAsphaltTexture(2, ROAD_LEN);
  const ewAsphaltTex = useAsphaltTexture(ROAD_LEN, 2);

  return (
    <>
      {/* Sky sits outside the sway group — the ground rocks gently, but
          stars and the moon should stay put like a real distant sky.
          Skipped in light mode — a starfield doesn't make sense once the
          sun's up. */}
      <NightSky visible={!isLight} />
      <group ref={groupRef}>
      {/* Sidewalk / plaza base */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.05, 0]} receiveShadow>
        <planeGeometry args={[PLAZA_SIZE, PLAZA_SIZE]} />
        <meshStandardMaterial map={concreteTex} color="#ffffff" roughness={0.95} />
      </mesh>
      {/* NS road — 4 lanes wide (was 2.2 / 2 lanes) */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.04, 0]} receiveShadow>
        <planeGeometry args={[ROAD_WIDTH, ROAD_LEN]} />
        <meshStandardMaterial map={nsAsphaltTex} color="#ffffff" roughness={0.88} metalness={0.05} />
      </mesh>
      {/* EW road — 4 lanes wide (was 2.2 / 2 lanes).
          BUGFIX: this used to sit at the exact same y (-0.04) as the NS
          road above. The two planes overlap in the box where both roads
          cross (i.e. the area bounded by all four crosswalks), and two
          perfectly coplanar surfaces at identical depth make the GPU's
          depth test come out differently frame to frame — that's what
          read as flickering specifically in that central square. A tiny
          (0.001) y offset puts the EW road unambiguously above the NS
          road there, so the depth test always resolves the same way. */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.039, 0]} receiveShadow>
        <planeGeometry args={[ROAD_LEN, ROAD_WIDTH]} />
        <meshStandardMaterial map={ewAsphaltTex} color="#ffffff" roughness={0.88} metalness={0.05} />
      </mesh>
      {/* Subtle tire-wear streaks — one per lane (4 total per road), real
          geometry so it never repeats oddly.
          BUGFIX: same coplanar-overlap issue as the two road planes above —
          the NS streaks and EW streaks are both full ROAD_LEN strips, so
          they cross each other right in the middle of the intersection box,
          and were both sitting at the same y (-0.0385) there. Nudging the
          EW set to -0.0384 resolves the flicker at those crossing points. */}
      {[-LANE_CENTER_OUTER, -LANE_CENTER_INNER, LANE_CENTER_INNER, LANE_CENTER_OUTER].map((x, i) => (
        <mesh key={`twns${i}`} rotation={[-Math.PI / 2, 0, 0]} position={[x, -0.0385, 0]}>
          <planeGeometry args={[0.25, ROAD_LEN]} />
          <meshStandardMaterial color="#000000" transparent opacity={0.1} />
        </mesh>
      ))}
      {[-LANE_CENTER_OUTER, -LANE_CENTER_INNER, LANE_CENTER_INNER, LANE_CENTER_OUTER].map((z, i) => (
        <mesh key={`twew${i}`} rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.0384, z]}>
          <planeGeometry args={[ROAD_LEN, 0.25]} />
          <meshStandardMaterial color="#000000" transparent opacity={0.1} />
        </mesh>
      ))}

      {/* Static road furniture, batched (re-merged when the theme flips,
          since markings/lamp lenses change color with it). */}
      <AutoMerge rebuildKey={isLight}>
        <RoadMarkings isLight={isLight} />
      </AutoMerge>
      <AutoMerge>
        <RoadsideFence />
      </AutoMerge>

      {/* Moving mixed traffic on ALL 4 approaches — car / bike / bus / truck.
          Each approach uses its own real signal state: vehicles roll on
          green and the yellow clearance window (real drivers don't slam to
          a stop on yellow), and come to a full stop at red.
          Each approach has 2 real lanes (inner + outer), so traffic spawns
          in both — not just the inner one — with the outer lane's start
          positions offset from the inner lane's so vehicles in the two
          lanes don't sit shoulder-to-shoulder in a rigid grid. */}
      {SHOW_VEHICLES && laneInfo.map((info, l) => (
        <group key={l}>
          {laneSpawnRef.current[l].inner.positions.map((startProg, ci) => {
            const ov = emgOverrides.find((o) => o.laneIndex === l && o.idx === ci);
            return (
              <LaneVehicle
                key={`inner-${ci}`}
                laneIndex={l}
                subLane={0}
                turn={laneSpawnRef.current[l].inner.turns[ci]}
                initialProgress={startProg}
                myIndex={ci}
                distArray={laneDistRefs.current[l].inner}
                signalState={info.state}
                isEmergency={info.isEmergency}
                vehicleType={laneSpawnRef.current[l].inner.types[ci]}
                colorSeed={laneSpawnRef.current[l].inner.colorSeeds[ci]}
                emergencyOverride={Boolean(ov)}
                onEmergencyCrossPole={ov ? () => handleEmergencyCrossPole(ov.id) : undefined}
                onEmergencyComplete={ov ? () => handleEmergencyComplete(ov.id) : undefined}
              />
            );
          })}
          {laneSpawnRef.current[l].outer.positions.map((startProg, ci) => (
            <LaneVehicle
              key={`outer-${ci}`}
              laneIndex={l}
              subLane={1}
              turn={laneSpawnRef.current[l].outer.turns[ci]}
              initialProgress={startProg}
              myIndex={ci}
              distArray={laneDistRefs.current[l].outer}
              signalState={info.state}
              isEmergency={info.isEmergency}
              vehicleType={laneSpawnRef.current[l].outer.types[ci]}
              colorSeed={laneSpawnRef.current[l].outer.colorSeeds[ci]}
            />
          ))}
        </group>
      ))}
      {/* Signal poles at corners — every pole reflects its OWN approach's
          real green/yellow/red state via `signals`, so exactly one approach
          is ever green (or amber mid-switch) while the rest stay solid red.
          L-shaped mast-arm pole: a vertical post at the corner with a
          horizontal arm reaching out over the road, so the signal box hangs
          in the air above the lanes instead of sitting on a plain vertical
          post at the curb. */}
      {POLE_CONFIGS.map((pole, pi) => {
        // pole.lane is the physical approach this pole controls; SWAP_2_3
        // converts it to the signals index actually driving it (lane 2 and
        // lane 3 swapped — see SWAP_2_3 above).
        const src = SWAP_2_3[pole.lane];
        const poleState     = signals?.[src]?.state ?? (src === signalPhaseIndex ? 'green' : 'red');
        // Blink for as long as THIS emergency's own (converted) vehicle
        // hasn't yet crossed this pole's stop line — not just while the
        // backend's fixed override window (EMERGENCY_HOLD,
        // backend/engine/state.py — 15s, mirrored as
        // EMERGENCY_DURATION=15000ms in useTrafficData.js' local sim)
        // happens to still read `active`. The converted vehicle itself
        // never stops for the light (see `emergencyOverride` in
        // LaneVehicle), but can still be held up by ordinary traffic ahead
        // of it, so this keeps the pole flashing the whole way there
        // regardless. `emgOverrideForThis` is the queue slot converted for
        // this exact event (see emgOverrides above); once it reports
        // crossing (onEmergencyCrossPole), blinking stops immediately even
        // if `active` is still true. If no slot has been converted yet
        // (e.g. the pick hasn't landed this frame, or the type couldn't be
        // modeled), fall back to the backend's own `active` flag, which is
        // already driven by that same real duration.
        const emgOverrideForThis = emergency?.detectedAt
          ? emgOverrides.find((o) => o.id === emergency.detectedAt)
          : null;
        const poleEmergency = Boolean(
          emergency && emergency.lane === src &&
          (emgOverrideForThis ? !emgOverrideForThis.crossedPole : emergency.active)
        );
        const poleSecondsLeft = src === signalPhaseIndex ? phaseRemaining : null;
        const poleHeight = 1.9;
        const armLength  = LANE_DIVIDER_X; // reach out to the lane 1/lane 2 divider line
        const dropLength = 0.18;
        const baseHeight = 0.2;
        const baseSize   = 0.22;
        return (
          <group key={pi} position={pole.pos} rotation={[0, pole.facing, 0]}>
            {/* Rectangular base/pedestal the pole sits on */}
            <mesh position={[0, baseHeight / 2, 0]} castShadow receiveShadow>
              <boxGeometry args={[baseSize, baseHeight, baseSize]} />
              <meshStandardMaterial color="#3a3d44" metalness={0.4} roughness={0.6} />
            </mesh>
            {/* Vertical post */}
            <mesh position={[0, poleHeight / 2, 0]} castShadow>
              <cylinderGeometry args={[0.045, 0.055, poleHeight, 8]} />
              <meshStandardMaterial color="#b7bac1" metalness={0.5} roughness={0.4} />
            </mesh>
            {/* Pedestrian countdown display — mounted on a short bracket off
                the vertical post, facing forward (same side the arm reaches
                toward the road) so it hangs in front of the pole with the
                post visible behind it. "STP" while red/yellow, live seconds
                while green. */}
            <group rotation={[0, -Math.PI / 2, 0]}>
              <mesh position={[0, poleHeight * 0.5, 0.09]} rotation={[Math.PI / 2, 0, 0]}>
                <cylinderGeometry args={[0.018, 0.018, 0.16, 6]} />
                <meshStandardMaterial color="#3a3d44" metalness={0.5} roughness={0.4} />
              </mesh>
              <group position={[0, poleHeight * 0.5, 0.18]}>
                <PoleCountdownDisplay
                  state={poleState}
                  secondsLeft={poleSecondsLeft}
                  isEmergency={poleEmergency}
                />
              </group>
            </group>
            {/* Horizontal arm — reaches out over the road from the top of the post */}
            <mesh position={[0, poleHeight - 0.04, armLength / 2]} rotation={[Math.PI / 2, 0, 0]} castShadow>
              <cylinderGeometry args={[0.03, 0.035, armLength, 8]} />
              <meshStandardMaterial color="#b7bac1" metalness={0.5} roughness={0.4} />
            </mesh>
            {/* Short vertical hanger dropping the signal box below the arm */}
            <mesh position={[0, poleHeight - 0.04 - dropLength / 2, armLength]} castShadow>
              <cylinderGeometry args={[0.02, 0.02, dropLength, 6]} />
              <meshStandardMaterial color="#b7bac1" metalness={0.5} roughness={0.4} />
            </mesh>
            {/* Signal box — mounted horizontally (long axis across the road),
                hanging under the end of the arm, turned 90° left off the arm's
                own facing so the box/lamps point a quarter-turn away from it */}
            <group position={[0, poleHeight - 0.04 - dropLength - 0.09, armLength]} rotation={[0, -Math.PI / 2, 0]}>
              <mesh castShadow>
                <boxGeometry args={[0.42, 0.16, 0.16]} />
                <meshStandardMaterial color="#0a0a0a" metalness={0.6} roughness={0.35} />
              </mesh>
              <SignalHead state={poleState} isEmergency={poleEmergency} />
            </group>
          </group>
        );
      })}

      {/* Trees + houses never move — batched into a handful of draw
          calls by AutoMerge (see AutoMerge.jsx). */}
      <AutoMerge>
        {TREES.map((p, i) => <Tree key={i} position={p} />)}

        {/* Houses — lined along both edges of every road arm, doors facing the street */}
        {HOUSES.map((h, hi) => (
          <House key={hi} position={h.pos} rot={h.rot} wall={h.wall} roof={h.roof} door={h.door} win={h.win} seed={h.seed} />
        ))}
      </AutoMerge>
      </group>
    </>
  );
}

// Rolls a fresh, vivid paint job (body + a matching glow for the emissive
// rim) — used on first spawn and every time a vehicle wraps back to the
// start of the road, so colors never stay fixed to a lane slot and traffic
// reads as constantly mixed. Saturation/lightness are pushed high so every
// vehicle stays clearly visible against the dark road/night scene instead
// of blending into the shadows.
function randomVehiclePaint() {
  const hue = Math.floor(Math.random() * 360);
  const sat = 70 + Math.random() * 30;   // 70%–100% saturation
  const light = 58 + Math.random() * 17; // 58%–75% lightness
  const body = `hsl(${hue}, ${sat.toFixed(0)}%, ${light.toFixed(0)}%)`;
  const glow = `hsl(${hue}, ${sat.toFixed(0)}%, ${Math.max(30, light - 12).toFixed(0)}%)`;
  return { body, glow };
}

// ── Single lane vehicle (car / bike / bus / truck) ────────────────────────────
// `subLane` picks which of the 2 real lanes on that approach the vehicle
// travels in: 0 = inner (nearer the median), 1 = outer (nearer the curb).
// `turn` is 'straight' | 'left' | 'right' — only the inner lane can carry
// 'left' and only the outer lane can carry 'right' (see makeLaneSpawn); any
// mismatch is treated as 'straight' below as a safety net.
function LaneVehicle({ laneIndex, subLane = 0, turn = 'straight', initialProgress, myIndex = 0, distArray, signalState, isEmergency, vehicleType, colorSeed, emergencyOverride = false, onEmergencyCrossPole, onEmergencyComplete }) {
  const groupRef  = useRef();
  const modelRef  = useRef();
  // Fires once — the instant a converted (emergencyOverride) vehicle's
  // front actually reaches the stop line/pole (STOP_T). Mirrors what the
  // old dedicated EmergencyVehicle did, so the pole's blinking-yellow
  // preemption light still clears the moment this vehicle actually crosses
  // it, not just when the backend's fixed window ends.
  const crossedPoleRef = useRef(false);
  const onEmergencyCrossPoleRef = useRef(onEmergencyCrossPole);
  onEmergencyCrossPoleRef.current = onEmergencyCrossPole;
  const onEmergencyCompleteRef = useRef(onEmergencyComplete);
  onEmergencyCompleteRef.current = onEmergencyComplete;
  // Unwrapped travel distance — grows without bound (never mod'd back to
  // 0). The visual t is `distRef % 1`; keeping the raw value means the
  // stop line and the queue-gap check below can tell "hasn't reached the
  // line yet this lap" from "already past it, let it finish crossing"
  // without the ambiguity a wrapped value would have right at the seam.
  const distRef   = useRef(initialProgress);
  useEffect(() => {
    if (!emergencyOverride) return;
    crossedPoleRef.current = false;
    // Pull a freshly-converted vehicle in closer instead of leaving it
    // wherever it happened to be queued — depending on how much of the
    // approach had already spawned by the time the emergency fired, that
    // could be most of a full APPROACH_LEAD back (see EMERGENCY_CLOSE_LEAD
    // above). Only ever moves it CLOSER (max, not min/overwrite) and only
    // while it's still behind the entry line, so it still always converts
    // strictly before it becomes visible — it just doesn't have to drive
    // nearly as far to get there.
    if (distRef.current < -EMERGENCY_CLOSE_LEAD) {
      distRef.current = -EMERGENCY_CLOSE_LEAD;
    }
  }, [emergencyOverride]);
  // Small fade window right at the true road ends. Also does double duty
  // now: since initialProgress can be negative (vehicle hasn't reached the
  // visible road yet — see APPROACH_LEAD / makeLaneSpawn above), fade()
  // below returns 0 for any t < 0, so a not-yet-arrived vehicle is simply
  // invisible (zero scale) until it actually reaches the road, then it
  // grows in smoothly over this window as it crosses t=0 — no separate
  // timer or visibility flag needed, it's a natural side effect of it
  // actually being positioned off-road and driving in.
  const FADE      = 0.05;

  const o = subLane === 1 ? LANE_CENTER_OUTER : LANE_CENTER_INNER; // inner or outer of the 2 lanes on this approach

  // Resolve which lane this vehicle ends up on after the intersection.
  // 'right' only makes sense from the outer lane and 'left' only from the
  // inner lane — anything else falls back to straight-through instead of
  // producing a physically impossible turn.
  const effectiveTurn =
    (turn === 'right' && subLane === 1) ? 'right' :
    (turn === 'left'  && subLane === 0) ? 'left'  : 'straight';
  const targetLane =
    effectiveTurn === 'right' ? TARGET_LANE_RIGHT[laneIndex] :
    effectiveTurn === 'left'  ? TARGET_LANE_LEFT[laneIndex]  : laneIndex;
  // Original lane's forward axis — z-axis lanes (0/1, North/South) curve
  // differently than x-axis lanes (2/3, East/West) when picking the
  // Bezier control point below (see design notes in getPos()).
  const origIsZAxis = laneIndex === 0 || laneIndex === 1;

  // lane: 0 North (enters from +z, travels south), 1 South (enters from -z,
  // travels north), 2 East (enters from +x, travels west), 3 West (enters
  // from -x, travels east) — canonical order matching CAMERA_CONFIGS above
  // and the app-wide LANE_DIRS order.
  //
  // Straight-through vehicles just ride their own lane's centerline the
  // whole way (laneAxisPos with laneIndex for every t). A turning vehicle
  // does the same up to the intersection box edge (T_ENTER), then follows
  // a quadratic Bezier from that entry point to the equivalent entry point
  // on the TARGET lane's own path at the far box edge (T_EXIT) — the
  // control point is placed where the two lanes' tangent lines actually
  // cross, so the curve starts tangent to the original direction and ends
  // tangent to the new one instead of just snapping a rotation. Past
  // T_EXIT it rides the target lane's centerline out to the far edge.
  const getPos = (t) => {
    if (effectiveTurn === 'straight' || t <= T_ENTER) return laneAxisPos(laneIndex, t, o);
    if (t >= T_EXIT) return laneAxisPos(targetLane, t, o);
    const s  = (t - T_ENTER) / (T_EXIT - T_ENTER);
    const mt = 1 - s;
    const P0 = laneAxisPos(laneIndex, T_ENTER, o);
    const P1 = laneAxisPos(targetLane, T_EXIT, o);
    const C  = origIsZAxis ? new THREE.Vector3(P0.x, 0, P1.z) : new THREE.Vector3(P1.x, 0, P0.z);
    return new THREE.Vector3(
      mt * mt * P0.x + 2 * mt * s * C.x + s * s * P1.x,
      0,
      mt * mt * P0.z + 2 * mt * s * C.z + s * s * P1.z,
    );
  };

  // Heading (Y-rotation) to match getPos() above: fixed while straight,
  // then swept along the Bezier's own tangent through the turn so the
  // vehicle visibly rotates through the curve rather than snapping at the
  // lane switch. VEHICLE_ROT[lane] is exactly the heading laneAxisPos(lane)
  // travels in, so the straight segments before/after the turn reuse it.
  const getHeading = (t) => {
    if (effectiveTurn === 'straight' || t <= T_ENTER) return VEHICLE_ROT[laneIndex];
    if (t >= T_EXIT) return VEHICLE_ROT[targetLane];
    const s  = (t - T_ENTER) / (T_EXIT - T_ENTER);
    const mt = 1 - s;
    const P0 = laneAxisPos(laneIndex, T_ENTER, o);
    const P1 = laneAxisPos(targetLane, T_EXIT, o);
    const C  = origIsZAxis ? new THREE.Vector3(P0.x, 0, P1.z) : new THREE.Vector3(P1.x, 0, P0.z);
    const dx = 2 * mt * (C.x - P0.x) + 2 * s * (P1.x - C.x);
    const dz = 2 * mt * (C.z - P0.z) + 2 * s * (P1.z - C.z);
    return Math.atan2(-dx, -dz);
  };

  const fade = t => t < 0 ? 0 : t < FADE ? t / FADE : t > 1 - FADE ? (1 - t) / FADE : 1;
  const BASE_SCALE = 1.6; // vehicles bumped up so they read clearly against the bigger houses/road

  // Every time a vehicle wraps back to the start of the road it gets a
  // freshly rolled paint job, so the same "slot" doesn't always show the
  // same car color — the street keeps feeling like fresh, mixed traffic.
  const [paint, setPaint] = useState(() => randomVehiclePaint());

  useFrame((_, rawDelta) => {
    if (!groupRef.current) return;

    // Cap the frame delta. requestAnimationFrame can hand back a huge delta
    // after the tab was backgrounded/throttled, or after any GC/jank stall
    // (occasionally several seconds instead of ~0.016s). Multiplied by
    // SPEED that used to move a vehicle's distRef by a huge amount in one
    // frame — instantly appearing far down the road, or several laps ahead
    // of where it actually was, for that single frame before the next
    // frame's normal-sized delta put it back on track. That's what read as
    // vehicles randomly popping up somewhere else for a split second.
    // Clamping delta to a worst-case single frame keeps every step small
    // and continuous no matter how long the real gap since the last frame
    // was — motion just resumes from where it left off instead of leaping.
    const delta = Math.min(rawDelta, 1 / 30);

    const SPEED = 0.10; // slowed further per request (was 0.85, then 0.5, then 0.32)
    const prevDist = distRef.current;

    // Still approaching from behind the visible road (negative progress —
    // see APPROACH_LEAD / makeLaneSpawn above). No signal/queue logic
    // applies yet since it isn't on the road at all; it just drives
    // straight in at normal speed until it reaches the entry edge (t=0).
    // fade() returns 0 scale for t < 0, so it's naturally invisible for
    // this whole stretch and grows in smoothly once it crosses 0 — same
    // mechanism as the existing edge-fade, no separate flag needed.
    if (prevDist < 0) {
      const newDist = prevDist + delta * SPEED;
      distRef.current = newDist;
      if (distArray) distArray[myIndex] = newDist;

      const t = newDist; // no lap wrapping yet — still a straight, un-wrapped approach
      const target = getPos(t);
      groupRef.current.position.lerp(target, 0.2);
      groupRef.current.scale.setScalar(Math.max(0, fade(t)) * BASE_SCALE);
      if (modelRef.current) modelRef.current.rotation.y = getHeading(t);
      return;
    }

    const lapBase   = Math.floor(prevDist);
    const fracNow   = prevDist - lapBase;
    // If we're already past the stop line this lap, it already had the
    // right of way when it committed to crossing — don't cap or brake it
    // at all, just let it drive off normally like it would on a green.
    //
    // BUGFIX HISTORY: this cap used to be `lapBase + 1 + STOP_T` (a full
    // lap ahead PLUS another stop-line's worth of road), which gave it so
    // much slack it never actually braked, but it also meant that once it
    // wrapped/respawned it kept right on cruising up to the NEXT lap's
    // stop line in the same red phase — reading as ignoring the light
    // entirely. Tightening that to `lapBase + 1` (cap right at the exit)
    // fixed the "runs the whole light" issue, but the BRAKE_ZONE easing
    // below then kicked in as it neared that cap, so a car that had
    // already earned the right to cross instead visibly slowed to a stop
    // right at the edge of the road — which looks just as wrong. The
    // actual fix is no cap at all here: `Infinity`, same as a normal
    // green-light vehicle. It exits and wraps exactly like any other
    // moving car. Only once it reincarnates on the next lap (fracNow
    // resets near 0) does the ordinary `lapBase + STOP_T` red-light cap
    // apply again, so the respawned car queues normally like everyone
    // else still waiting on red.
    const stopCap = fracNow > STOP_T ? Infinity : lapBase + STOP_T;

    // On yellow, only vehicles already inside the clearance window right
    // before the stop line keep going — real drivers that close in can't
    // brake comfortably in time, so they clear the intersection instead.
    // Everyone further back starts braking for the line immediately, the
    // same as they would on red, instead of cruising at full speed right
    // up until the light actually turns red. Green and emergency vehicles
    // are always free to move; red vehicles never are.
    const canClearOnYellow = signalState === 'yellow' && fracNow >= STOP_T - YELLOW_CLEARANCE_ZONE;
    const isMoving = isEmergency || emergencyOverride || signalState === 'green' || canClearOnYellow;

    let maxAllowed = isMoving ? Infinity : stopCap;
    // Queue behind whichever vehicle is currently closest ahead of us in
    // this sub-lane.
    //
    // BUGFIX: this used to always treat `distArray[myIndex + 1]` (the next
    // slot up, by fixed spawn order) as the leader, and compare its RAW
    // unwrapped distance straight against ours. distArray values grow
    // without bound lap after lap (see distRef above), so a car that's
    // completed one more lap than us has a bigger raw number regardless of
    // where it actually is on the road right now — e.g. a leader that just
    // wrapped back to the start of a fresh lap (frac ~0.02) still reads as
    // raw ~1.02, which looks "far ahead" of a follower still mid-lap at
    // raw 0.3. maxAllowed came out near 1.0, so the follower drove almost
    // all the way to the stop line completely unconstrained — right into
    // whichever OTHER car (two or three slots further up, also stopped for
    // the red) actually occupied that space, since the follower never
    // checks anyone but its fixed index+1 neighbor. That's what showed up
    // as newly-arriving vehicles overlapping ones already stopped at the
    // light right after a green-to-red switch.
    //
    // Fix: compare everyone's CURRENT LAP-RELATIVE position (the same
    // "comparable" trick EmergencyVehicle already uses below) instead of
    // raw totals, and scan the whole sub-lane rather than trusting a single
    // fixed neighbor — so whichever car is genuinely nearest ahead of us
    // right now is the one we queue behind, no matter how many laps
    // everyone's done.
    if (distArray) {
      let leaderFrac = Infinity;
      for (let i = 0; i < distArray.length; i++) {
        if (i === myIndex) continue;
        const raw = distArray[i];
        const comparable = raw < 0 ? raw : raw - Math.floor(raw);
        if (comparable > fracNow && comparable < leaderFrac) leaderFrac = comparable;
      }
      if (leaderFrac !== Infinity) {
        maxAllowed = Math.min(maxAllowed, lapBase + leaderFrac - CAR_GAP);
      }
    }

    // Real drivers ease off before a turn and take the corner slower than
    // they'd cruise through going straight — so a turning vehicle now
    // genuinely slows down rather than cruising/boosting through at full
    // speed. It starts easing off just before the intersection box
    // (TURN_APPROACH_ZONE) and holds a reduced speed through the curve
    // itself (TURN_SPEED_FACTOR), then returns to normal speed once clear
    // of the box (t >= T_EXIT).
    //
    // Because every follower's maxAllowed below is capped by whatever
    // position the vehicle directly ahead of it has actually reached
    // (distArray[myIndex + 1] - CAR_GAP), a leader that's genuinely moving
    // slower automatically pulls every vehicle behind it into a matching
    // slow-down/queue — no extra follower-side logic needed. The same
    // mechanism that already makes them queue at a red light or behind a
    // stopped car makes them react to a leader slowing for a turn too.
    const TURN_APPROACH_ZONE = 0.05; // how far ahead of the box a turning vehicle starts easing off
    const TURN_SPEED_FACTOR  = 0.55; // reduced speed multiplier while actually turning
    const inTurnBox = effectiveTurn !== 'straight' && fracNow >= T_ENTER && fracNow < T_EXIT;
    const inTurnApproach = effectiveTurn !== 'straight' &&
      fracNow >= T_ENTER - TURN_APPROACH_ZONE && fracNow < T_ENTER;
    let turnFactor = 1;
    if (inTurnBox) {
      turnFactor = TURN_SPEED_FACTOR;
    } else if (inTurnApproach) {
      const approachProgress = (fracNow - (T_ENTER - TURN_APPROACH_ZONE)) / TURN_APPROACH_ZONE;
      turnFactor = 1 - (1 - TURN_SPEED_FACTOR) * approachProgress;
    }

    // Ease off rather than snapping to a dead stop: slow down over a small
    // window as we approach whatever's capping us (the stop line or the
    // car ahead), so the queue forms gradually instead of instantly.
    const BRAKE_ZONE = 0.08;
    const remaining  = maxAllowed - prevDist;
    let step = delta * SPEED * turnFactor;
    if (remaining < BRAKE_ZONE) step *= Math.max(0, remaining / BRAKE_ZONE);

    let newDist = prevDist + Math.max(0, step);
    if (newDist > maxAllowed) newDist = maxAllowed;
    // Defensive: a vehicle already on the road should never move backward.
    // maxAllowed is only meant to cap forward progress (red light / car
    // ahead) — it should never end up below where the vehicle already is,
    // but if it ever did (e.g. a transient bad read on the shared distArray)
    // this stops that from showing up as a visible backward snap.
    if (newDist < prevDist) newDist = prevDist;

    distRef.current = newDist;
    if (distArray) distArray[myIndex] = newDist;

    // Converted vehicle's front has reached the stop line/pole this frame —
    // tell the parent so it can stop blinking that pole's yellow light,
    // regardless of whether the backend's fixed emergency window has
    // finished counting down yet. Mirrors the old dedicated
    // EmergencyVehicle's onCrossPole.
    if (emergencyOverride && !crossedPoleRef.current && fracNow < STOP_T && newDist - lapBase >= STOP_T) {
      crossedPoleRef.current = true;
      onEmergencyCrossPoleRef.current?.();
    }

    const t      = newDist - Math.floor(newDist);
    const target = getPos(t);
    const wrapped = Math.floor(newDist) > lapBase;
    if (wrapped) {
      // An instant position.copy() here used to read as a random vehicle
      // flashing into existence elsewhere for a single frame — the old
      // vehicle vanished and the new lap's vehicle appeared at full scale
      // in the very same frame, with no transition. Forcing scale to 0 on
      // the wrap frame (on top of getting a fresh paint job) means the old
      // instance shrinks away and the new lap's instance grows back in via
      // the normal fade() ramp on the next few frames, instead of an
      // instant same-frame swap.
      groupRef.current.position.copy(target);
      groupRef.current.scale.setScalar(0);
      setPaint(randomVehiclePaint());
      if (modelRef.current) modelRef.current.rotation.y = getHeading(t);
      // The converted vehicle has now actually driven all the way off the
      // far edge and disappeared, same "drives away" exit every other
      // vehicle gets — only now does it hand back to the parent to revert
      // this slot to an ordinary vehicle, never mid-drive.
      if (emergencyOverride) onEmergencyCompleteRef.current?.();
      return;
    }
    groupRef.current.position.lerp(target, 0.2);
    groupRef.current.scale.setScalar(Math.max(0.05, fade(t)) * BASE_SCALE);

    if (modelRef.current) {
      const heading = getHeading(t);
      // Shortest-path angle lerp so the model turns the short way around
      // even across the ±π seam, instead of possibly spinning the long
      // way when the heading wraps from just under π to just over -π.
      const cur = modelRef.current.rotation.y;
      let diff = heading - cur;
      diff = ((diff + Math.PI) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2) - Math.PI;
      modelRef.current.rotation.y = cur + diff * 0.25;
    }
  });

  // Set the vehicle's starting transform ONCE, imperatively, on mount —
  // deliberately NOT as declarative `position`/`rotation` JSX props below.
  //
  // BUGFIX: this used to be `position={getPos(initialProgress).toArray()}`
  // / `rotation={[0, getHeading(initialProgress), 0]}` directly in the JSX.
  // useFrame above already owns position/rotation every frame via
  // groupRef.current.position.lerp(...) and modelRef.current.rotation.y —
  // but `.toArray()` and the rotation array literal build a brand-new
  // array every single render, so R3F's prop-diffing saw a "changed" prop
  // on every re-render and re-applied it, snapping the vehicle straight
  // back to its ORIGINAL spawn transform. Any re-render of this component
  // (e.g. its parent MiniScene re-rendering whenever `signals` or
  // `phaseRemaining` ticks, roughly once a second) briefly snapped every
  // visible vehicle in every direction back to its spawn point, with
  // useFrame yanking it back to the correct position the very next frame —
  // that snap-then-correct is what read as vehicles "flickering in place."
  // Setting the transform once here (mount-only, empty deps) means later
  // re-renders no longer touch position/rotation at all — only useFrame
  // does, so there's nothing left to fight over.
  useEffect(() => {
    if (groupRef.current) groupRef.current.position.copy(getPos(initialProgress));
    if (modelRef.current) modelRef.current.rotation.y = getHeading(initialProgress);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const color    = paint.body;
  const emissive = paint.glow;
  // Render-time glow brightness only — a coarse approximation (not the
  // precise per-vehicle clearance check used for actual motion above)
  // since this just dims parked-looking vehicles a bit, it doesn't need to
  // account for which 1-2 vehicles are still clearing on yellow.
  const intensity = (isEmergency || emergencyOverride) ? 1.4 : signalState !== 'red' ? 0.6 : 0.25;
  const Model    = VEHICLE_MODELS[vehicleType] || CarModel;

  return (
    <group ref={groupRef}>
      <group ref={modelRef}>
        {/* Regular vehicles are rigid (nothing animates inside them), so
            their wheels/lights are batched per vehicle. Emergency models
            animate their light bars on their own, so they're left as-is. */}
        {MERGEABLE_VEHICLES.has(vehicleType) ? (
          <AutoMerge>
            <Model color={color} emissive={emissive} intensity={intensity} />
          </AutoMerge>
        ) : (
          <Model color={color} emissive={emissive} intensity={intensity} />
        )}
      </group>
    </group>
  );
}

// ── Single camera canvas ─────────────────────────────────────────────────────
function CameraCanvas({ laneIndex, signals, signalPhaseIndex, emergency, camConfig, isMain, phaseRemaining, connection }) {
  const [theme] = useTheme();
  const isLight = theme === 'feldera';


  return (
    <Canvas
      shadows
      dpr={[1, 1.25]}
      camera={{
        position: isMain ? DEFAULT_MAIN_CAMERA.position : camConfig.position,
        fov: isMain ? DEFAULT_MAIN_CAMERA.fov : 52,
      }}
      style={{ background: 'transparent' }}
      gl={{ antialias: true, alpha: true, powerPreference: 'high-performance' }}
    >
      {/* Fixed light rig — the SAME light objects (same count, same types,
          same castShadow) stay mounted in both day and night mode; only
          their position/intensity/color values swap. Three.js recompiles
          every material's shader whenever the scene's light *types/counts*
          change (e.g. swapping a directionalLight for a spotLight, or
          adding/removing a pointLight), and that recompile is what showed
          up as a stutter/jitter the instant the theme toggled — even
          though nothing here is animated. Keeping the light graph itself
          constant makes the switch a plain one-frame value change, same as
          every other (CSS-driven) part of the UI. */}
      {/* Kept permanently mounted (visible toggled) rather than added/
          removed — matches the streetlamp/starfield fix below so neither
          toggle direction pays a mount/dispose cost. */}
      <Sky
        sunPosition={[9, 14, 6]}
        turbidity={1.2}
        rayleigh={2.5}
        mieCoefficient={0.003}
        mieDirectionalG={0.7}
        distance={450000}
        visible={isLight}
      />
      <ambientLight intensity={isLight ? 0.55 : 0.4} color={isLight ? '#fff6e6' : '#ffffff'} />
      <hemisphereLight
        skyColor={isLight ? '#8fc6ff' : '#3a4a7a'}
        groundColor={isLight ? '#d8c9a3' : '#050510'}
        intensity={isLight ? 0.7 : 0.5}
      />
      {/* One shadow-casting light for both modes (was a separate
          directionalLight for day / spotLight for night — that swap was
          the main source of the jitter). Same tuned ortho shadow camera
          bounds as before, just repositioned/recolored for night. */}
      <directionalLight
        position={isLight ? [9, 14, 6] : [0, 14, 3]}
        intensity={isLight ? 2.4 : 1.5}
        color={isLight ? '#fff2d6' : '#5b7fe0'}
        castShadow
        shadow-mapSize-width={1024}
        shadow-mapSize-height={1024}
        shadow-camera-left={-14}
        shadow-camera-right={14}
        shadow-camera-top={14}
        shadow-camera-bottom={-14}
        shadow-camera-near={1}
        shadow-camera-far={40}
        shadow-bias={-0.0004}
        shadow-normalBias={0.02}
      />
      <pointLight position={[0, 8, 0]} intensity={isLight ? 0 : 1.6} color="#3060ff" />
      <pointLight position={camConfig.position} intensity={isLight ? 0.35 : 0.7} color={camConfig.color} />
      <fog attach="fog" args={isLight ? ['#a9d4ff', 26, 65] : ['#04040f', 22, 60]} />
      <MiniScene
        laneIndex={laneIndex}
        signals={signals}
        signalPhaseIndex={signalPhaseIndex}
        emergency={emergency}
        phaseRemaining={phaseRemaining}
        isLight={isLight}
        connection={connection}
      />
      {isMain && (
        <OrbitControls enablePan={false} minDistance={9} maxDistance={32}
          minPolarAngle={Math.PI / 8} maxPolarAngle={Math.PI / 2.2}
          autoRotate={false} enableDamping dampingFactor={0.05} />
      )}
    </Canvas>
  );
}

// ── Main export: single big camera view, auto-following the active lane ─────
export default function CameraGrid({ signals, signalPhaseIndex, emergency, phaseRemaining, connection }) {
  const [theme] = useTheme();
  const isLight = theme === 'feldera';
  // No thumbnails to click anymore, so the one view auto-follows whichever
  // lane currently has the right of way (or the emergency lane, if any).
  const mainCam = useMemo(() => {
    if (emergency?.active) return emergency.lane;
    if (signals) {
      const idx = signals.findIndex(s => s.state === 'green');
      if (idx !== -1) return idx;
    }
    return signalPhaseIndex ?? 0;
  }, [signals, signalPhaseIndex, emergency]);

  return (
    <div className="w-full h-full flex flex-col gap-1.5">
      {/* Main camera */}
      <div className="relative flex-1 rounded-xl overflow-hidden" style={{ border: `1px solid ${CAMERA_CONFIGS[mainCam].color}33` }}>
        <CameraCanvas
          laneIndex={mainCam}
          signals={signals}
          signalPhaseIndex={signalPhaseIndex}
          emergency={emergency}
          camConfig={CAMERA_CONFIGS[mainCam]}
          phaseRemaining={phaseRemaining}
          connection={connection}
          isMain
        />
        {/* Overlay label */}
        {emergency?.active && emergency.lane === mainCam && (
          <div className="absolute top-2 left-2 flex items-center gap-1.5 px-2 py-1 rounded-lg"
            style={{
              background: isLight ? 'rgba(255,255,255,0.85)' : 'rgba(4,4,20,0.75)',
              border: `1px solid ${isLight ? 'rgba(179,39,63,0.4)' : CAMERA_CONFIGS[mainCam].color + '44'}`,
            }}>
            <span
              className="text-xs font-mono animate-pulse"
              style={{ color: isLight ? '#b3273f' : '#f87171' }}
            >
              <Icon emoji="🚨" /> EMERGENCY
            </span>
          </div>
        )}
        <div className="absolute top-2 right-2 text-xs font-mono text-gray-600">DRAG TO ROTATE</div>
      </div>
    </div>
  );
}
