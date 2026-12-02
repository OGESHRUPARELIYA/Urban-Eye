import { useLayoutEffect, useRef } from 'react';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/**
 * AutoMerge — draw-call batching for static procedural geometry.
 *
 * The intersection scene is built from thousands of tiny declarative
 * meshes (every fence post, wheel hub, tree cone and road dash is its own
 * <mesh> with its own geometry + material), which made the GPU issue
 * ~1,500 separate draw calls per frame — plus the same again for the
 * shadow pass. That, not triangle count, was what made the Monitor page
 * heavy.
 *
 * Wrap a subtree whose meshes don't move relative to each other and
 * AutoMerge will, right after it mounts:
 *   1. bucket every descendant mesh by an exact "looks identical" key —
 *      material type + all visual props (color, emissive, roughness,
 *      metalness, map, opacity, …) + castShadow/receiveShadow;
 *   2. for each bucket with 2+ meshes, bake each mesh's transform
 *      (relative to the wrapper) into a copy of its geometry and merge
 *      them into ONE mesh that reuses the bucket's first material;
 *   3. hide the originals (they stay mounted, so React keeps owning them).
 *
 * Because the merged mesh shares the first original's material instance,
 * prop updates React applies to that material (e.g. a vehicle's glow
 * intensity) still show up on the merged mesh. The wrapper group itself
 * can move freely (moving vehicles) — the merge is in its local space.
 *
 * `rebuildKey`: pass anything that changes the subtree's materials in a way
 * that could make previously-identical meshes diverge (e.g. the theme), and
 * the merge is redone when it changes.
 *
 * Opt a mesh out with userData={{ noMerge: true }} (e.g. meshes whose
 * `visible` prop toggles, or whose material is animated on its own).
 */

const tmpInv = new THREE.Matrix4();
const tmpMat = new THREE.Matrix4();

function hex(c) { return c && c.isColor ? c.getHexString() : ''; }
function uuid(t) { return t ? t.uuid : ''; }

function materialKey(m) {
  return [
    m.type, hex(m.color), hex(m.emissive), m.emissiveIntensity, m.roughness, m.metalness,
    uuid(m.map), uuid(m.emissiveMap), uuid(m.normalMap), uuid(m.roughnessMap), uuid(m.alphaMap),
    m.transparent, m.opacity, m.side, m.depthWrite, m.depthTest, m.blending, m.alphaTest,
    m.vertexColors, m.flatShading, m.toneMapped, m.wireframe, m.fog,
  ].join('|');
}

function mergeInto(root) {
  root.updateWorldMatrix(true, true);
  tmpInv.copy(root.matrixWorld).invert();

  const buckets = new Map();
  root.traverse((o) => {
    if (!o.isMesh || o.isInstancedMesh || o.isSkinnedMesh || o.userData.noMerge || o.userData.autoMerged) return;
    if (!o.visible || Array.isArray(o.material) || !o.geometry?.attributes?.position) return;
    // Any invisible ancestor (below root) means this mesh's visibility is
    // being managed elsewhere — leave it alone.
    for (let p = o.parent; p && p !== root; p = p.parent) if (!p.visible) return;
    const key = `${materialKey(o.material)}#${o.castShadow ? 1 : 0}${o.receiveShadow ? 1 : 0}#${Object.keys(o.geometry.attributes).sort().join(',')}`;
    if (!buckets.has(key)) buckets.set(key, []);
    buckets.get(key).push(o);
  });

  const created = [];
  const hidden = [];
  buckets.forEach((meshes) => {
    if (meshes.length < 2) return;
    const geos = meshes.map((m) => {
      tmpMat.multiplyMatrices(tmpInv, m.matrixWorld);
      const g = (m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone());
      g.clearGroups();
      g.applyMatrix4(tmpMat);
      return g;
    });
    const merged = mergeGeometries(geos, false);
    geos.forEach((g) => g.dispose());
    if (!merged) return;
    merged.computeBoundingSphere();
    const first = meshes[0];
    const mesh = new THREE.Mesh(merged, first.material);
    mesh.castShadow = first.castShadow;
    mesh.receiveShadow = first.receiveShadow;
    mesh.userData.autoMerged = true;
    root.add(mesh);
    created.push(mesh);
    meshes.forEach((m) => { m.visible = false; hidden.push(m); });
  });

  return () => {
    created.forEach((m) => { root.remove(m); m.geometry.dispose(); });
    hidden.forEach((m) => { m.visible = true; });
  };
}

export default function AutoMerge({ children, rebuildKey }) {
  const ref = useRef(null);
  useLayoutEffect(() => {
    if (!ref.current) return undefined;
    return mergeInto(ref.current);
  }, [rebuildKey]);
  return <group ref={ref}>{children}</group>;
}
