/* eslint-disable react/no-unknown-property */
'use client';
// Horizontal chain of physical ID-card lanyards for the "Group Members"
// section — rope, card, rope, card, rope, card, rope, card, rope, strung
// between two fixed anchor points and left to hang/sway under gravity like
// real elastic string. Built on the same rapier rope-joint + meshline band
// recipe as the reactbits.dev Lanyard component (see ./card.glb credit
// below), just repeated per segment instead of a single vertical drop.
import { useEffect, useMemo, useRef, useState } from 'react';
import { Canvas, extend, useFrame } from '@react-three/fiber';
import { useGLTF, useTexture, Environment, Lightformer, Html } from '@react-three/drei';
import { BallCollider, CuboidCollider, Physics, RigidBody, useRopeJoint, useSphericalJoint } from '@react-three/rapier';
import { MeshLineGeometry, MeshLineMaterial } from 'meshline';
import * as THREE from 'three';

// card.glb / lanyard.png are the stock assets from the reactbits.dev
// "Lanyard" component (github.com/DavidHDev/react-bits) — same card mesh,
// clip, clamp and rope texture, reused as-is here.
import cardGLB from './card.glb';
import lanyardTexture from './lanyard.png';

import hirvaFront from '../../assets/team/hirva-trivedi.png';
import hirvaBack from '../../assets/team/hirva-trivedi-back.png';
import darshanFront from '../../assets/team/darshan-patel.png';
import darshanBack from '../../assets/team/darshan-patel-back.png';
import ogeshFront from '../../assets/team/ogesh-rupareliya.png';
import ogeshBack from '../../assets/team/ogesh-rupareliya-back.png';
import karmdipsinhFront from '../../assets/team/karmdipsinh-vaghela.png';
import karmdipsinhBack from '../../assets/team/karmdipsinh-vaghela-back.png';

extend({ MeshLineGeometry, MeshLineMaterial });

const MEMBERS = [
  { name: 'Hirva Trivedi', front: hirvaFront, back: hirvaBack, accent: '#00f5ff' },
  { name: 'Darshan Patel', front: darshanFront, back: darshanBack, accent: '#00ff88' },
  { name: 'Ogesh Rupareliya', front: ogeshFront, back: ogeshBack, accent: '#ff4444' },
  { name: 'Karmdipsinh Vaghela', front: karmdipsinhFront, back: karmdipsinhBack, accent: '#c040ff' },
];

// The card model's front face is UV-mapped to the LEFT half of the texture
// atlas and the back face to the RIGHT half (measured from card.glb).
const FRONT_UV_RECT = { x: 0, y: 0, w: 0.5, h: 0.755 };
const BACK_UV_RECT = { x: 0.5, y: 0, w: 0.5, h: 0.757 };

const CARD_TOP_ANCHOR = [0, 1.5, 0]; // local top-clip point every rope segment attaches to
const ANCHOR_Y = 3;
const ANCHOR_X = 7;
const SAG_DEPTH = 3.1; // how far the middle of the string dips below the anchors

// Rest shape (a shallow catenary-like dip) used to seed initial positions so
// the sim doesn't have to violently correct from a perfectly straight line
// on the first physics step.
function sagY(x) {
  const t = x / ANCHOR_X;
  return ANCHOR_Y - SAG_DEPTH * (1 - t * t);
}

const CARD_X = [-4.2, -1.4, 1.4, 4.2];

function RopeSegment({ start, startAnchor, end, endAnchor, isMobile, maxDistance = 0.95 }) {
  const j1 = useRef(null);
  const j2 = useRef(null);
  const band = useRef(null);
  const texture = useTexture(lanyardTexture);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;

  const [curve] = useState(
    () => new THREE.CatmullRomCurve3([new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()])
  );
  curve.curveType = 'chordal';

  const segmentProps = { type: 'dynamic', canSleep: true, colliders: false, angularDamping: 4, linearDamping: 4 };

  useRopeJoint(start, j1, [startAnchor, [0, 0, 0], maxDistance]);
  useRopeJoint(j1, j2, [[0, 0, 0], [0, 0, 0], maxDistance]);
  useSphericalJoint(j2, end, [[0, 0, 0], endAnchor]);

  useFrame((_, delta) => {
    if (!start.current || !end.current || !j1.current || !j2.current || !band.current) return;
    [j1, j2].forEach((ref) => {
      if (!ref.current.lerped) ref.current.lerped = new THREE.Vector3().copy(ref.current.translation());
      const clamped = Math.max(0.1, Math.min(1, ref.current.lerped.distanceTo(ref.current.translation())));
      ref.current.lerped.lerp(ref.current.translation(), delta * (10 + clamped * 30));
    });
    // Attachment points must rotate with whatever they're anchored to (a
    // swinging card, not just a static fixed post) — a plain translation()
    // + offset would ignore that rotation and visually detach the rope
    // from the clip the moment a card tilts, so the local anchor is
    // rotated by the body's current orientation before being added.
    const sRot = start.current.rotation();
    const startWorld = new THREE.Vector3().copy(start.current.translation()).add(
      new THREE.Vector3(...startAnchor).applyQuaternion(new THREE.Quaternion(sRot.x, sRot.y, sRot.z, sRot.w))
    );
    const eRot = end.current.rotation();
    const endWorld = new THREE.Vector3().copy(end.current.translation()).add(
      new THREE.Vector3(...endAnchor).applyQuaternion(new THREE.Quaternion(eRot.x, eRot.y, eRot.z, eRot.w))
    );
    curve.points[0].copy(startWorld);
    curve.points[1].copy(j1.current.lerped);
    curve.points[2].copy(j2.current.lerped);
    curve.points[3].copy(endWorld);
    band.current.geometry.setPoints(curve.getPoints(isMobile ? 12 : 24));
  });

  return (
    <>
      <RigidBody position={[0, 0, 0]} ref={j1} {...segmentProps}>
        <BallCollider args={[0.09]} />
      </RigidBody>
      <RigidBody position={[0, 0, 0]} ref={j2} {...segmentProps}>
        <BallCollider args={[0.09]} />
      </RigidBody>
      <mesh ref={band}>
        <meshLineGeometry />
        <meshLineMaterial
          color="white"
          depthTest={false}
          resolution={isMobile ? [1000, 2000] : [1000, 1000]}
          useMap
          map={texture}
          repeat={[-4, 1]}
          lineWidth={1}
        />
      </mesh>
    </>
  );
}

function MemberCard({ bodyRef, position, isMobile, member }) {
  const vec = useRef(new THREE.Vector3()).current;
  const dir = useRef(new THREE.Vector3()).current;
  const [dragged, drag] = useState(false);
  const [hovered, hover] = useState(false);
  const { nodes, materials } = useGLTF(cardGLB);
  const frontTex = useTexture(member.front);
  const backTex = useTexture(member.back);

  const cardMap = useMemo(() => {
    const baseMap = materials.base.map;
    const baseImg = baseMap.image;
    const W = baseImg.width;
    const H = baseImg.height;
    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext('2d');
    if (!ctx) return baseMap;
    ctx.drawImage(baseImg, 0, 0, W, H);

    const drawFitted = (img, rect, fit) => {
      const rx = rect.x * W;
      const ry = rect.y * H;
      const rw = rect.w * W;
      const rh = rect.h * H;
      const pick = fit === 'contain' ? Math.min : Math.max;
      const scale = pick(rw / img.width, rh / img.height);
      const dw = img.width * scale;
      const dh = img.height * scale;
      const dx = rx + (rw - dw) / 2;
      const dy = ry + (rh - dh) / 2;
      ctx.save();
      ctx.beginPath();
      ctx.rect(rx, ry, rw, rh);
      ctx.clip();
      ctx.drawImage(img, dx, dy, dw, dh);
      ctx.restore();
    };

    if (frontTex.image) drawFitted(frontTex.image, FRONT_UV_RECT, 'contain');
    if (backTex.image) drawFitted(backTex.image, BACK_UV_RECT, 'cover');

    const composite = new THREE.CanvasTexture(canvas);
    composite.colorSpace = THREE.SRGBColorSpace;
    composite.flipY = baseMap.flipY;
    composite.anisotropy = 16;
    composite.needsUpdate = true;
    return composite;
  }, [frontTex, backTex, materials.base.map]);

  useEffect(() => {
    if (hovered) {
      document.body.style.cursor = dragged ? 'grabbing' : 'grab';
      return () => void (document.body.style.cursor = 'auto');
    }
  }, [hovered, dragged]);

  useFrame((state) => {
    if (dragged) {
      vec.set(state.pointer.x, state.pointer.y, 0.5).unproject(state.camera);
      dir.copy(vec).sub(state.camera.position).normalize();
      vec.add(dir.multiplyScalar(state.camera.position.length()));
      bodyRef.current?.wakeUp();
      bodyRef.current?.setNextKinematicTranslation({ x: vec.x - dragged.x, y: vec.y - dragged.y, z: vec.z - dragged.z });
    }
  });

  return (
    <RigidBody
      ref={bodyRef}
      position={position}
      type={dragged ? 'kinematicPosition' : 'dynamic'}
      canSleep
      colliders={false}
      angularDamping={4}
      linearDamping={4}
    >
      <CuboidCollider args={[0.8, 1.125, 0.01]} />
      <group
        scale={2.25}
        position={[0, -1.2, -0.05]}
        onPointerOver={() => hover(true)}
        onPointerOut={() => hover(false)}
        onPointerUp={(e) => (e.target.releasePointerCapture(e.pointerId), drag(false))}
        onPointerDown={(e) => (
          e.target.setPointerCapture(e.pointerId),
          drag(new THREE.Vector3().copy(e.point).sub(vec.copy(bodyRef.current.translation())))
        )}
      >
        <mesh geometry={nodes.card.geometry}>
          <meshPhysicalMaterial
            map={cardMap}
            map-anisotropy={16}
            clearcoat={isMobile ? 0 : 1}
            clearcoatRoughness={0.15}
            roughness={0.9}
            metalness={0.8}
          />
        </mesh>
        <mesh geometry={nodes.clip.geometry} material={materials.metal} material-roughness={0.3} />
        <mesh geometry={nodes.clamp.geometry} material={materials.metal} />
      </group>
      <Html position={[0, -2.65, 0]} center distanceFactor={9} style={{ pointerEvents: 'none' }}>
        <div
          className="font-mono text-xs whitespace-nowrap px-3 py-1 rounded-full"
          style={{
            background: 'rgba(6,8,18,0.75)',
            border: `1px solid ${member.accent}55`,
            color: member.accent,
            backdropFilter: 'blur(6px)',
          }}
        >
          {member.name}
        </div>
      </Html>
    </RigidBody>
  );
}

function Chain({ isMobile }) {
  const leftAnchor = useRef(null);
  const rightAnchor = useRef(null);
  const card0 = useRef(null);
  const card1 = useRef(null);
  const card2 = useRef(null);
  const card3 = useRef(null);
  const cardRefs = [card0, card1, card2, card3];

  const fixedProps = { type: 'fixed', colliders: false };

  return (
    <group position={[0, 1, 0]}>
      <RigidBody ref={leftAnchor} position={[-ANCHOR_X, sagY(-ANCHOR_X), 0]} {...fixedProps} />
      <RigidBody ref={rightAnchor} position={[ANCHOR_X, sagY(ANCHOR_X), 0]} {...fixedProps} />

      {MEMBERS.map((member, i) => (
        <MemberCard
          key={member.name}
          bodyRef={cardRefs[i]}
          position={[CARD_X[i], sagY(CARD_X[i]), 0]}
          isMobile={isMobile}
          member={member}
        />
      ))}

      {/* rope, card, rope, card, rope, card, rope, card, rope */}
      <RopeSegment start={leftAnchor} startAnchor={[0, 0, 0]} end={card0} endAnchor={CARD_TOP_ANCHOR} isMobile={isMobile} />
      <RopeSegment start={card0} startAnchor={CARD_TOP_ANCHOR} end={card1} endAnchor={CARD_TOP_ANCHOR} isMobile={isMobile} />
      <RopeSegment start={card1} startAnchor={CARD_TOP_ANCHOR} end={card2} endAnchor={CARD_TOP_ANCHOR} isMobile={isMobile} />
      <RopeSegment start={card2} startAnchor={CARD_TOP_ANCHOR} end={card3} endAnchor={CARD_TOP_ANCHOR} isMobile={isMobile} />
      <RopeSegment start={card3} startAnchor={CARD_TOP_ANCHOR} end={rightAnchor} endAnchor={[0, 0, 0]} isMobile={isMobile} />
    </group>
  );
}

export default function GroupMembersLanyard() {
  const [isMobile, setIsMobile] = useState(() => typeof window !== 'undefined' && window.innerWidth < 768);

  useEffect(() => {
    const onResize = () => setIsMobile(window.innerWidth < 768);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  return (
    <div className="relative w-full" style={{ height: isMobile ? '620px' : '480px' }}>
      <Canvas
        camera={{ position: [0, -0.5, 34], fov: 32 }}
        dpr={[1, isMobile ? 1.5 : 2]}
        gl={{ alpha: true }}
        onCreated={({ gl }) => gl.setClearColor(new THREE.Color(0x000000), 0)}
      >
        <ambientLight intensity={Math.PI} />
        <Physics gravity={[0, -22, 0]} timeStep={isMobile ? 1 / 30 : 1 / 60}>
          <Chain isMobile={isMobile} />
        </Physics>
        <Environment blur={0.75}>
          <Lightformer intensity={2} color="white" position={[0, -1, 5]} rotation={[0, 0, Math.PI / 3]} scale={[100, 0.1, 1]} />
          <Lightformer intensity={3} color="white" position={[-1, -1, 1]} rotation={[0, 0, Math.PI / 3]} scale={[100, 0.1, 1]} />
          <Lightformer intensity={3} color="white" position={[1, 1, 1]} rotation={[0, 0, Math.PI / 3]} scale={[100, 0.1, 1]} />
          <Lightformer intensity={10} color="white" position={[-10, 0, 14]} rotation={[0, Math.PI / 2, Math.PI / 3]} scale={[100, 10, 1]} />
        </Environment>
      </Canvas>
    </div>
  );
}
