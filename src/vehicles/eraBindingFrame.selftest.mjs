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
// Rows (Main's ruling, 2026-11-28): a legacy or mixed zone keeps one receipt row per authored plate row (398 rows on the
// Merkava 4B's turret_era_R), so each plate name is stripped once and its rows' distinct faces (by centre) are measured once.
// INHERITED (Main's ruling, 2026-11-28): faces past ON_ERA_M at the base df1371c63e, measured identical there and on the
// lane, at rig scale 1 (per-row fits standing off stepped courses, not this frame class; TESTS-OWED). The list is
// shrink-only: a pinned face that grows past its pin + 1 mm fails, a pinned face back within ON_ERA_M fails until it comes
// off the list, and any face not on the list past ON_ERA_M fails.
// Usage: node eraBindingFrame.selftest.mjs [id,id,...] (default: every id with registered ERA)
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createTank } from './tankFactory.ts';
import { ALL_TANK_IDS } from './specs.ts';
import { betweenBuilds } from '../../tools/build-loop-yield.mjs';

/** A face's centre lies on its drawn ERA within this (a lid's outer face, a fitted plane over a stepped course). */
const ON_ERA_M = 0.025;
/** A pinned face fails when it grows past its pin by more than this. */
const PIN_GROWTH_MM = 1;
const ids = process.argv[2] ? process.argv[2].split(',') : ALL_TANK_IDS;
const PLANT_ID = 't72b3', CR2_TURRET_SQUASH = [1.1, 1.54, 1.1];
const tri = new THREE.Triangle(), q = new THREE.Vector3();

/** id/plate@x,y,z (face centre, rig frame, mm) -> measured mm at the base df1371c63e. Shrink-only. */
const INHERITED = Object.freeze({
  'c2_ariete_proto/ariete_c2_turret_era_L@-1083,668,1957': 55,
  'c2_ariete_proto/ariete_c2_turret_era_L@-663,669,2082': 56,
  'c2_ariete_proto/ariete_c2_turret_era_R@1084,669,1955': 55,
  'c2_ariete_proto/ariete_c2_turret_era_R@682,670,2083': 59,
  'centurion5_avre/centurion5_avre_turret_era_L@-1148,467,1071': 97,
  'centurion5_avre/centurion5_avre_turret_era_R@1162,472,1073': 102,
  'leclerc_s1/amx56_cheek_era_L@-808,379,-153': 29,
  'leclerc_s1/amx56_cheek_era_L@-808,379,1137': 29,
  'leclerc_s1/amx56_cheek_era_L@-808,379,277': 29,
  'leclerc_s1/amx56_cheek_era_L@-808,379,707': 29,
  'leclerc_s1/amx56_cheek_era_R@810,383,-147': 34,
  'leclerc_s1/amx56_cheek_era_R@810,383,1143': 34,
  'leclerc_s1/amx56_cheek_era_R@810,383,283': 34,
  'leclerc_s1/amx56_cheek_era_R@810,383,713': 34,
  'merkava2d/merkava_merkava2d_turret_era_L@-777,130,1721': 46,
  'merkava2d/merkava_merkava2d_turret_era_R@1042,621,-1638': 51,
  'merkava3_baz/merkava_merkava3d_turret_era_R@1256,542,-1636': 33,
  'merkava3_baz/merkava_merkava3d_turret_era_R@1436,575,-1474': 34,
  'merkava3_baz/merkava_merkava3d_turret_era_R@1528,500,-1574': 48,
  'merkava4b/merkava_merkava4b_turret_era_L@-1037,922,1659': 38,
  'merkava4b/merkava_merkava4b_turret_era_L@-1049,949,1666': 44,
  'merkava4b/merkava_merkava4b_turret_era_L@-1613,232,1102': 27,
  'merkava4b/merkava_merkava4b_turret_era_L@-1625,298,-1': 26,
  'merkava4b/merkava_merkava4b_turret_era_L@-685,635,-1873': 69,
  'merkava4b/merkava_merkava4b_turret_era_L@-685,798,-1872': 69,
  'merkava4b/merkava_merkava4b_turret_era_L@-686,473,-1873': 70,
  'merkava4b/merkava_merkava4b_turret_era_R@1081,964,1666': 57,
  'merkava4b/merkava_merkava4b_turret_era_R@1140,1033,465': 42,
  'merkava4b/merkava_merkava4b_turret_era_R@1155,1060,467': 44,
  'merkava4b/merkava_merkava4b_turret_era_R@1184,869,-672': 68,
  'merkava4b/merkava_merkava4b_turret_era_R@1250,215,-59': 36,
  'merkava4b/merkava_merkava4b_turret_era_R@1256,564,-1643': 32,
  'merkava4b/merkava_merkava4b_turret_era_R@1257,157,-68': 46,
  'merkava4b/merkava_merkava4b_turret_era_R@1368,568,-1353': 30,
  'merkava4b/merkava_merkava4b_turret_era_R@1384,556,-1694': 49,
  'merkava4b/merkava_merkava4b_turret_era_R@1611,362,-2': 29,
  'merkava4b/merkava_merkava4b_turret_era_R@1613,232,1102': 27,
  'merkava4b/merkava_merkava4b_turret_era_R@303,783,1876': 34,
  'merkava4b/merkava_merkava4b_turret_era_R@487,896,21': 34,
  'merkava4b/merkava_merkava4b_turret_era_R@510,1216,37': 46,
  'strv105/strv105_turret_era_L@-1155,526,1062': 43,
  'strv105/strv105_turret_era_R@1151,527,1062': 45,
});

/** A face's name: its plate and its centre in the rig frame, in whole millimetres. */
const faceKey = (id, plate, c) => `${id}/${plate}@${c.toArray().map((v) => Math.round(v * 1000)).join(',')}`;

/** Every bound ERA plate of one build, read back: each distinct fitted face's distance to its own drawn ERA, in the rig's frame. */
function bindingFaces(id, options = {}) {
  const t = createTank(id, null, { quality: 'high', proceduralOnly: true, geometryReceipt: true, batchStatic: false, camoSeed: 4242, ...options });
  // over: faces past ON_ERA_M (key -> mm), apart from what is printed; turretFaces: distinct faces of turret-owned plates
  const out = { plates: 0, faces: 0, turretFaces: 0, over: new Map(), worst: [] };
  try {
    const receipt = t.root.userData.eraVisualBindingReceipt;
    const bound = receipt?.plates?.filter((p) => p.registered && p.partCount > 0 && p.fittedSurfaces?.length) ?? [];
    // one entry per plate name: its owner and the distinct faces of every row (a row repeats a face it shares)
    const byName = new Map();
    for (const plate of bound) {
      const entry = byName.get(plate.name) ?? { owner: plate.owner, faces: new Map() };
      assert.equal(entry.owner, plate.owner, `${id}/${plate.name}: one owner across its rows`);
      for (const surface of plate.fittedSurfaces) {
        const c = surface.reduce((s, p) => s.add(new THREE.Vector3(...p).multiplyScalar(1 / surface.length)), new THREE.Vector3());
        const k = c.toArray().map((v) => Math.round(v * 1e4)).join(',');
        if (!entry.faces.has(k)) entry.faces.set(k, c);
      }
      byName.set(plate.name, entry);
    }
    t.root.updateMatrixWorld(true);
    for (const [name, { owner, faces }] of byName) {
      const rig = t.root.getObjectByName(owner === 'turret' ? 'rig_turret' : 'rig_hull');
      // the rig's metre frame: its place and turn, never its scale (the binding's faces are in metres)
      const at = new THREE.Vector3(), turn = new THREE.Quaternion(), unused = new THREE.Vector3();
      rig.matrixWorld.decompose(at, turn, unused);
      const toRig = new THREE.Matrix4().compose(at, turn, new THREE.Vector3(1, 1, 1)).invert();
      const meshes = [];
      rig.traverse((o) => { if (o.isMesh && !o.isInstancedMesh && o.geometry?.getAttribute('position')) meshes.push(o); });
      const before = meshes.map((m) => m.geometry.getAttribute('position').array.slice());
      if (!t.stripEra(name)) continue;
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
      assert.equal(t.resetEra(), true, `${id}/${name}: resets`);
      if (!triangles.length) continue;
      out.plates++;
      for (const c of faces.values()) {
        let d = Infinity;
        for (const [a, b, e] of triangles) { tri.set(a, b, e); tri.closestPointToPoint(c, q); d = Math.min(d, q.distanceTo(c)); }
        out.faces++;
        if (owner === 'turret') out.turretFaces++;
        out.worst.push([d, `${id}/${name}`]);
        if (d > ON_ERA_M) out.over.set(faceKey(id, name, c), Math.round(d * 1000));
      }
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
assert.deepEqual([...planted.over.keys()].filter((k) => !(k in INHERITED)), [], `${PLANT_ID} under the planted squash: every face on its drawn ERA`);
await betweenBuilds();
const bypassed = bindingFaces(PLANT_ID, { eraBindingPlant: { turretScale: CR2_TURRET_SQUASH, rigFrame: true } });
assert.ok(bypassed.turretFaces > 0, `${PLANT_ID}: the planted build binds turret ERA faces`);
// the full count, not a sample: the squash moves every turret face off its cassette, and every one is over
assert.equal(bypassed.over.size, bypassed.turretFaces, `${PLANT_ID} under the planted squash, conversion bypassed: all ${bypassed.turretFaces} turret faces past ${ON_ERA_M * 1000} mm`);

let plates = 0, faces = 0, checkedIds = 0;
const worst = [], problems = [], pinned = [], pastTolerance = new Set();
const ran = new Set();
for (const id of ids) {
  await betweenBuilds();
  const out = bindingFaces(id);
  ran.add(id);
  if (!out.plates) continue;
  checkedIds++;
  plates += out.plates; faces += out.faces;
  // the fleet binds tens of thousands of faces: the printed list keeps the farthest few (never spread onto the stack);
  // every face past the tolerance is judged below
  for (const w of out.worst) worst.push(w);
  worst.sort((a, b) => b[0] - a[0]).length = Math.min(worst.length, 3);
  for (const [key, mm] of out.over) {
    pastTolerance.add(key);
    const pin = INHERITED[key];
    if (pin === undefined) problems.push(`${key}: ${mm} mm off its own drawn ERA (rig frame), not on the inherited list`);
    else if (mm > pin + PIN_GROWTH_MM) problems.push(`${key}: ${mm} mm off its own drawn ERA, grown past its inherited ${pin} mm`);
    else pinned.push(key);
  }
}
// shrink-only: a pinned face of an id that ran and is no longer past the tolerance comes off the list
for (const key of Object.keys(INHERITED)) {
  const id = key.slice(0, key.indexOf('/'));
  if (ran.has(id) && !pastTolerance.has(key)) problems.push(`${key}: inherited ${INHERITED[key]} mm, now within ${ON_ERA_M * 1000} mm or gone: take it off INHERITED`);
}
for (const line of problems) console.log(`  PROBLEM: ${line}`);
assert.deepEqual(problems, [], `${problems.length} binding face problem(s), listed above`);
console.log(`eraBindingFrame: ${checkedIds} ids, ${plates} plates, ${faces} distinct binding faces on their own drawn ERA within ${ON_ERA_M * 1000} mm (rig frame), ${pinned.length} inherited faces held to their pins; farthest ${worst.slice(0, 3).map(([d, k]) => `${k} ${(d * 1000).toFixed(1)} mm`).join(', ')}; planted ${PLANT_ID} under the Challenger 2 squash: ${planted.faces} faces clean, all ${bypassed.over.size} turret faces off with the conversion bypassed`);
