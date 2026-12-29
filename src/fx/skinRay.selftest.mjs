// (waste-292) A hit mark finds its skin with one ray that reads only the triangles near it (skinRay.ts), and finds the same
// skin three's own Raycaster does. Before, a mark cast two rays that tested every triangle of every part they passed.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import * as THREE from 'three';
import { nearestSkin } from './skinRay.ts';
import { createImpactDecals, isImpactDecalSkin } from './impactDecals.ts';

let corners = 0;
const vertexOf = THREE.Mesh.prototype.getVertexPosition;
THREE.Mesh.prototype.getVertexPosition = function (index, target) { corners++; return vertexOf.call(this, index, target); };
const trianglesRead = (run) => { corners = 0; const value = run(); return [corners / 3, value]; };
let seed = 11;
const random = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };

// a lumpy body of some 20,000 triangles, as a merged hull is
const lumpy = (radius) => {
  const geometry = new THREE.SphereGeometry(radius, 128, 80), at = geometry.attributes.position;
  for (let i = 0; i < at.count; i++) { const k = 1 + 0.06 * Math.sin(at.getX(i) * 9) * Math.cos(at.getZ(i) * 7); at.setXYZ(i, at.getX(i) * k, at.getY(i) * k * 0.6, at.getZ(i) * k); }
  return geometry;
};
const steel = () => new THREE.MeshStandardMaterial();
const root = new THREE.Group(); root.position.set(40, 2, -7); root.rotation.set(0.1, 0.8, -0.05);
const hull = new THREE.Mesh(lumpy(1.6), steel()); root.add(hull);
const turret = new THREE.Group(); turret.name = 'rig_turret'; turret.position.set(0, 1, 0.2); turret.rotation.y = 0.5; root.add(turret);
const dome = new THREE.Mesh(lumpy(0.8).toNonIndexed(), steel()); dome.scale.set(1.2, 0.8, 1); turret.add(dome);
const split = lumpy(0.5); split.clearGroups(); split.addGroup(0, 9000, 0); split.addGroup(9000, Infinity, 1);
const pack = new THREE.Mesh(split, [steel(), new THREE.MeshStandardMaterial({ side: THREE.BackSide })]); pack.position.set(0.9, 0.4, -1); root.add(pack);
const part = new THREE.Mesh(lumpy(0.6), steel()); part.geometry.setDrawRange(3000, 21000); part.position.set(-1, 0.5, 1); root.add(part);
const track = new THREE.Mesh(lumpy(0.5), steel()); track.geometry.attributes.position.setUsage(THREE.DynamicDrawUsage); track.position.set(1.4, -0.3, 1); root.add(track);
const glass = new THREE.Mesh(lumpy(2), new THREE.MeshStandardMaterial({ transparent: true })); root.add(glass);
const stowed = new THREE.Group(); stowed.visible = false; stowed.add(new THREE.Mesh(lumpy(1.9), steel())); root.add(stowed);
const raycaster = new THREE.Raycaster(); raycaster.near = 0; raycaster.far = 1.45;
const takes = (object) => isImpactDecalSkin(root, object);
const threes = () => raycaster.intersectObject(root, true).find((hit) => takes(hit.object)) ?? null;
/** `rays` short rays from round the vehicle: the same first skin as three's, and the triangles each way read. */
function compare(label, rays = 200) {
  root.updateMatrixWorld(true);
  let met = 0, blocked = 0, whole = 0;
  for (let i = 0; i < rays; i++) {
    raycaster.ray.direction.set(random() - 0.5, random() - 0.5, random() - 0.5).normalize();
    raycaster.ray.origin.set((random() - 0.5) * 3, (random() - 0.5) * 2, (random() - 0.5) * 3).applyMatrix4(root.matrixWorld).addScaledVector(raycaster.ray.direction, -0.9);
    const [read, mine] = trianglesRead(() => nearestSkin(root, raycaster, takes)), [all, theirs] = trianglesRead(threes);
    blocked += read; whole += all;
    assert.equal(!!mine, !!theirs, `${label} ray ${i}: a skin met or not, as three answers`);
    if (!mine) continue;
    met++;
    assert.equal(mine.object, theirs.object, `${label} ray ${i}: the same part`);
    assert.equal(mine.faceIndex, theirs.faceIndex, `${label} ray ${i}: the same triangle`);
    assert.ok(mine.point.equals(theirs.point) && mine.face.normal.equals(theirs.face.normal), `${label} ray ${i}: the same place and normal`);
  }
  assert.ok(met > rays / 10 && met < rays, `${label}: some rays meet skin and some do not (${met} of ${rays})`);
  return [blocked / rays, whole / rays];
}
const [read, whole] = compare('as built');
track.visible = false;
const [still, stillWhole] = compare('without the running track');
assert.ok(still < stillWhole / 15, `a ray reads the triangles near it: ${still.toFixed(0)} of ${stillWhole.toFixed(0)}`);
// a part that changes shape is read as it stands
for (const at of [hull.geometry.attributes.position, dome.geometry.attributes.position]) {
  for (let i = 0; i < at.count; i++) if (at.getX(i) > 0.3) at.setX(i, at.getX(i) * 0.6 - 0.1);
  at.needsUpdate = true;
}
hull.geometry.computeBoundingSphere(); dome.geometry.computeBoundingSphere();
compare('dented');
const kept = hull.geometry.index; hull.geometry.setIndex(new THREE.BufferAttribute(kept.array.slice(0, 30000).reverse(), 1));
compare('another index');
part.geometry.setDrawRange(4, 9001);
compare('a draw range off the triangles\' grid');
assert.deepEqual({ ...part.geometry.drawRange }, { start: 4, count: 9001 }, 'the draw range is left as it was');

// a mark on such a vehicle: one ray, the near triangles
const { createCanvas } = createRequire(import.meta.url)('@napi-rs/canvas');
globalThis.document = { createElement: () => createCanvas(1, 1) };
const decals = createImpactDecals({ seed: 5 });
const target = new THREE.Group(); target.add(new THREE.Mesh(lumpy(1.6), steel()));
const rig = new THREE.Group(); rig.name = 'rig_turret'; rig.position.y = 1; target.add(rig); rig.add(new THREE.Mesh(lumpy(0.8), steel()));
const mark = (x, z) => ({ kind: 'nonpen', targetId: 'tank', caliberMm: 120, zone: 'x', impactFrame: 'hull', impactLocalPos: [x, 0, z],
  impactLocalNormal: [x / 1.6, 0, z / 1.6], impactLocalDir: [-x / 1.6, 0, -z / 1.6] });
const entity = { visual: { root: target, isDestroyed: () => false }, state: {}, spec: { id: 'lumpy' } };
const [perMark, marked] = trianglesRead(() => { let n = 0; for (let i = 0; i < 20; i++) if (decals.stampFromEvent(mark(1.6 * Math.cos(i), 1.6 * Math.sin(i)), entity)) n++; return n; });
assert.equal(marked, 20, 'every contact on the skin is marked');
assert.ok(perMark / 20 < 2500, `a mark reads the triangles near it, once: ${(perMark / 20).toFixed(0)} of the vehicle's 40,000`);
console.log(`skinRay.selftest: PASS (the skin three finds, at ${read.toFixed(0)} triangles a ray for ${whole.toFixed(0)}; ${(perMark / 20).toFixed(0)} a mark)`);
process.exit(0);
