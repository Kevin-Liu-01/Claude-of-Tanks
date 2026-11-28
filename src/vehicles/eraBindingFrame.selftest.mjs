// 279 (era-seat): every ERA binding face (eraVisualBindingReceipt.fittedSurfaces, the faces the anatomy and the live ERA
// hit test read in the owner rig's frame) lies on its own drawn ERA, read back in that frame. Each plate's drawn
// triangles are found from what is drawn: the plate's ERA is stripped, the vertices it collapses are its own, and it is
// reset. The Challenger 2E's turret ERA mesh carries a scale of its own in rig_turret (1.1 x 1.54 x 1.1); fitted in the
// mesh's frame, its cheek faces stood ~195 mm off their cassettes (the anatomy floated or dropped them, the hit test met
// them in the air).
// The faces are read in the owner rig's metre frame (its place and turn, never its scale).
// Planted control (Main's ruling): the class must not rest on the Challenger 2 pair alone. A turret-ERA tank with no squash
// of its own (PLANT_ID) is built with the Challenger 2's turret squash planted on rig_turret before the binding fits
// (the factory's eraBindingPlant): on the real path its faces lie on their drawn ERA; with the metre conversion bypassed
// (rigFrame, the binding before 279) the receipt must name them.
// Usage: node eraBindingFrame.selftest.mjs [id,id,...] (default: every id with registered ERA)
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createTank } from './tankFactory.ts';
import { ALL_TANK_IDS } from './specs.ts';
import { betweenBuilds } from '../../tools/build-loop-yield.mjs';

/** A face's centre lies on its drawn ERA within this (a lid's outer face, a fitted plane over a stepped course). */
const ON_ERA_M = 0.025;
const ids = process.argv[2] ? process.argv[2].split(',') : ALL_TANK_IDS;
const PLANT_ID = 't72b3', CR2_TURRET_SQUASH = [1.1, 1.54, 1.1];
const tri = new THREE.Triangle(), q = new THREE.Vector3();

/** Every bound ERA plate of one build, read back: each fitted face's distance to its own drawn ERA, in the rig's frame. */
function bindingFaces(id, options = {}) {
  const t = createTank(id, null, { quality: 'high', proceduralOnly: true, geometryReceipt: true, batchStatic: false, camoSeed: 4242, ...options });
  const out = { plates: 0, faces: 0, worst: [], problems: [] };
  try {
    const receipt = t.root.userData.eraVisualBindingReceipt;
    const bound = receipt?.plates?.filter((p) => p.registered && p.partCount > 0 && p.fittedSurfaces?.length) ?? [];
    t.root.updateMatrixWorld(true);
    for (const plate of bound) {
      const rig = t.root.getObjectByName(plate.owner === 'turret' ? 'rig_turret' : 'rig_hull');
      // the rig's metre frame: its place and turn, never its scale (the binding's faces are in metres)
      const at = new THREE.Vector3(), turn = new THREE.Quaternion(), unused = new THREE.Vector3();
      rig.matrixWorld.decompose(at, turn, unused);
      const toRig = new THREE.Matrix4().compose(at, turn, new THREE.Vector3(1, 1, 1)).invert();
      const meshes = [];
      rig.traverse((o) => { if (o.isMesh && !o.isInstancedMesh && o.geometry?.getAttribute('position')) meshes.push(o); });
      const before = meshes.map((m) => m.geometry.getAttribute('position').array.slice());
      if (!t.stripEra(plate.name)) continue;
      // the plate's own drawn triangles, as built, in the rig's frame
      const triangles = [];
      meshes.forEach((m, n) => {
        const now = m.geometry.getAttribute('position').array, was = before[n];
        const local = toRig.clone().multiply(m.matrixWorld), index = m.geometry.index;
        const count = index ? index.count : now.length / 3;
        for (let k = 0; k + 2 < count; k += 3) {
          const v = [0, 1, 2].map((c) => (index ? index.getX(k + c) : k + c));
          if (!v.some((i) => now[i * 3] !== was[i * 3] || now[i * 3 + 1] !== was[i * 3 + 1] || now[i * 3 + 2] !== was[i * 3 + 2])) continue;
          triangles.push(v.map((i) => new THREE.Vector3(was[i * 3], was[i * 3 + 1], was[i * 3 + 2]).applyMatrix4(local)));
        }
      });
      assert.equal(t.resetEra(), true, `${id}/${plate.name}: resets`);
      if (!triangles.length) continue;
      out.plates++;
      plate.fittedSurfaces.forEach((surface, k) => {
        const c = surface.reduce((s, p) => s.add(new THREE.Vector3(...p).multiplyScalar(1 / surface.length)), new THREE.Vector3());
        let d = Infinity;
        for (const [a, b, e] of triangles) { tri.set(a, b, e); tri.closestPointToPoint(c, q); d = Math.min(d, q.distanceTo(c)); }
        out.faces++;
        out.worst.push([d, `${id}/${plate.name}`]);
        if (d > ON_ERA_M) out.problems.push(`${id}/${plate.name} face ${k} at ${c.toArray().map((v) => v.toFixed(3)).join(',')}: ${(d * 1000).toFixed(0)} mm off its own drawn ERA (rig frame)`);
      });
    }
  } finally {
    t.dispose();
  }
  return out;
}

// the planted control: the real path is clean under the squash, the bypassed conversion is named
await betweenBuilds();
const planted = bindingFaces(PLANT_ID, { eraBindingPlant: { turretScale: CR2_TURRET_SQUASH } });
assert.ok(planted.faces > 0, `${PLANT_ID}: the planted build binds ERA faces`);
assert.deepEqual(planted.problems, [], `${PLANT_ID} under the planted squash: every face on its drawn ERA`);
await betweenBuilds();
const bypassed = bindingFaces(PLANT_ID, { eraBindingPlant: { turretScale: CR2_TURRET_SQUASH, rigFrame: true } });
assert.ok(bypassed.problems.length > 0, `${PLANT_ID} under the planted squash, conversion bypassed: the receipt names its faces`);

let plates = 0, faces = 0, checkedIds = 0;
const worst = [], problems = [];
for (const id of ids) {
  await betweenBuilds();
  const out = bindingFaces(id);
  if (!out.plates) continue;
  checkedIds++;
  plates += out.plates; faces += out.faces; worst.push(...out.worst); problems.push(...out.problems);
}
worst.sort((a, b) => b[0] - a[0]);
for (const line of problems) console.log(`  PROBLEM: ${line}`);
assert.deepEqual(problems, [], `${problems.length} binding face(s) off their drawn ERA, listed above`);
console.log(`eraBindingFrame: ${checkedIds} ids, ${plates} plates, ${faces} binding faces on their own drawn ERA within ${ON_ERA_M * 1000} mm (rig frame); farthest ${worst.slice(0, 3).map(([d, k]) => `${k} ${(d * 1000).toFixed(1)} mm`).join(', ')}; planted ${PLANT_ID} under the Challenger 2 squash: ${planted.faces} faces clean, ${bypassed.problems.length} named with the conversion bypassed`);
