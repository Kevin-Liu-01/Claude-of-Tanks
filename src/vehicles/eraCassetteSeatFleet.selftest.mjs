// 279 (era-seat): the drawn-armour seat (eraCassetteSeat.ts) on the fleet's eraCluster ids, read back from what is drawn.
// - R3: every seated cassette, read off its drawn position attribute (not the census record), stands with its back face
//   SEAT_EMBED_M into the drawn surface behind it: the nearest of its 9 back-face samples lies 2-6 mm into it, the farthest
//   at most FLOAT_TOL (80 mm) off it, read with three's raycaster against the drawn non-ERA surfaces (not the seat's own
//   ray code); mirror twins take one move.
// - R4: a seated cluster stripped and reset draws its seated corners again, byte for byte.
// - The closed outcome set (Main): no cassette ends unseated and unclamped where 278 clamped it. Every cassette the pass did
//   not seat draws exactly the bytes (every vertex attribute) a build of the 278 path draws for it (eraCassetteSeat:
//   false), read off both builds.
// - Intrusions (Main's ruling): every drawn non-ERA body 20 mm or more inside a cassette is named in INTRUSIONS, as the
//   cassette's own mounting (its carrier, bracket or tray) or as a clash owed to the profile, each with its profile part;
//   the shallower ones are counted per id, so the floor cannot hide a trend. This lane names clashes; it never moves them.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import * as THREE from 'three';
import { createTank } from './tankFactory.ts';
import { betweenBuilds } from '../../tools/build-loop-yield.mjs';

/** Every id whose profile puts P.eraCluster cassettes (the 279 census: 13 of 313). */
const IDS = process.argv[2] ? process.argv[2].split(',') : ['challenger2e', 'ua_challenger2', 'challenger3', 'leo2a4_v', 'leo2a4m', 'leo2a4_otco', 'leo2_improved',
  'ztz99_longwei', 'amx30b2', 'leo2a6_ua', 'm3a3_bradley', 'm551_sheridan', 'm551a1_tts'];
const FLOAT_TOL_M = 0.08, CLASH_M = 0.02;
const SURFACE_ROLES = new Set(['armor', 'externalArmor', 'nonArmor', 'equipment']);
const NOT_SURFACE = /Glass|Cloth|Canvas|Shadow|RunningGear|^procShadow_|^hullTrack$|^hullTrack(Trim|Detail)[LR]$|TrackLinks$/;

/** Each intrusion class: the ids, the cassettes (key pattern) and the drawn body (mesh), and the profile part behind it. */
const INTRUSIONS = [
  // mounting: the cassette's own carrier, bracket or tray
  { ids: ['amx30b2'], key: /^amx30b2_turret_era#\d+$/, mesh: 'turretDetail', class: 'mounting', cite: 'misc.ts bracket pads: wall -> brick back' },
  { ids: ['amx30b2'], key: /^amx30b2_nose_era#\d+$/, mesh: 'hullDark', class: 'mounting', cite: 'misc.ts nose carrier rails' },
  { ids: ['challenger2e', 'ua_challenger2'], key: /^cr2e_skirt_era_[LR]#\d+$/, mesh: 'hullDark', class: 'mounting', cite: "challenger.ts the skirt carrier's dark rail (skirtBand)" },
  { ids: ['challenger3'], key: /^c3x_skirt_era_[LR]#\d+$/, mesh: 'hullDetail', class: 'mounting', cite: 'challenger.ts the skirt plate\'s panel-seam posts' },
  // clash: an unrelated body drawn in the cassette's place, owed to the profile (a follow-up lane)
  { ids: ['challenger2e', 'ua_challenger2'], key: /^cr2e_turret_era_[LR]#[3489]$/, mesh: 'turretEquipment', class: 'clash', cite: 'challenger.ts the cheek smoke-launcher carrier' },
  { ids: ['challenger2e', 'ua_challenger2'], key: /^cr2e_turret_era_[LR]#4$/, mesh: 'turretDark', class: 'clash', cite: 'challenger.ts the turret\'s recessed underside course' },
  { ids: ['challenger2e', 'ua_challenger2'], key: /^cr2e_glacis_era_R#14$/, mesh: 'hullDark', class: 'clash', cite: 'challenger.ts the tow cable' },
  { ids: ['challenger3'], key: /^c3x_glacis_era_[LR]#12$/, mesh: 'hullDetail', class: 'clash', cite: 'challenger.ts the glacis splash V' },
  { ids: ['m551_sheridan', 'm551a1_tts'], key: /^sheridan_turret_era_[LR]#[123]$/, mesh: 'turretFittingPaint', class: 'clash', cite: 'sheridan.ts the smoke-discharger tubes' },
  { ids: ['m551a1_tts'], key: /^sheridan_turret_era_[LR]#[123]$/, mesh: 'turretDark', class: 'clash', cite: 'sheridan.ts the smoke-discharger tube feet' },
  { ids: ['m551a1_tts'], key: /^m551a1_tts_glacis_era#[89]$/, mesh: 'hullDetail', class: 'clash', cite: "sheridan.ts the driver's periscope" },
  { ids: ['leo2a6_ua'], key: /^ua_skirt_era_[LR]#47$/, mesh: 'hullDetail', class: 'clash', cite: 'leopardA6X.ts the skirt hinge knuckle' },
];

const under = (object, group) => { for (let o = object; o; o = o.parent) if (o === group) return true; return false; };
const used = new Set();
let seated = 0, stripped = 0, kept278 = 0, restored278 = 0;
/** Every vertex attribute's bytes over a cassette's spans. */
const spanBytes = (mesh, row) => Object.entries(mesh.geometry.attributes).map(([name, a]) => {
  const bytes = new Uint8Array(a.array.buffer, a.array.byteOffset, a.array.byteLength), size = a.itemSize * a.array.BYTES_PER_ELEMENT;
  return [name, ...[row.body, row.lid].filter(Boolean).map(([start, count]) => createHash('sha256').update(bytes.subarray(start * size, (start + count) * size)).digest('hex'))].join(':');
}).join();
const meshesOf = (root) => { const out = []; root.traverse((o) => { if (o.isMesh) out.push(o); }); return out; };
// the seat record names each cassette's merged mesh (one mesh per name, so the record is the same for every build)
const meshNamed = (root, name) => {
  const found = meshesOf(root).filter((o) => o.name === name);
  assert.equal(found.length, 1, `the seat record's mesh "${name}" is exactly one drawn mesh`);
  return found[0];
};
const shallow = {};
for (const id of IDS) {
  await betweenBuilds();
  const t = createTank(id, null, { quality: 'high', proceduralOnly: true, geometryReceipt: true, batchStatic: false, camoSeed: 4242 });
  const t278 = createTank(id, null, { quality: 'high', proceduralOnly: true, geometryReceipt: true, batchStatic: false, camoSeed: 4242, eraCassetteSeat: false });
  try {
    const seat = t.root.userData.eraSeat;
    assert.ok(seat, `${id}: the seat census`);
    t.root.updateMatrixWorld(true);
    const hullG = t.root.getObjectByName('rig_hull'), turretG = t.root.getObjectByName('rig_turret'), gunG = t.root.getObjectByName('rig_gun');
    // every cassette's drawn spans, by mesh: no surface for the rays
    const eraSpans = new Map();
    for (const r of seat.rows) for (const s of [r.body, r.lid]) if (s) (eraSpans.get(r.mesh) ?? eraSpans.set(r.mesh, []).get(r.mesh)).push(s);
    const surfaces = (owner) => {
      const out = [];
      (owner === 'turret' ? turretG : hullG).traverse((o) => {
        if (!o.isMesh || o.isInstancedMesh || !SURFACE_ROLES.has(o.userData.combatHitboxRole) || NOT_SURFACE.test(o.name)) return;
        if (owner === 'turret' ? under(o, gunG) : under(o, turretG)) return;
        out.push(o);
      });
      return out;
    };
    const ray = new THREE.Raycaster();
    // R3: each seated cassette's back face, read off its drawn position attribute
    for (const r of seat.rows.filter((row) => row.action === 'seated')) {
      const key = `${r.cluster}#${r.serial}`;
      const mesh = meshNamed(t.root, r.mesh);
      assert.ok(mesh, `${id}/${key}: its drawn mesh`);
      const p = mesh.geometry.getAttribute('position');
      const v = (k) => new THREE.Vector3().fromBufferAttribute(p, r.body[0] + k).applyMatrix4(mesh.matrixWorld);
      const [a, b, c, d] = [v(30), v(31), v(34), v(32)];
      const front = [0, 1, 2, 4].reduce((sum, k) => sum.add(v(24 + k)), new THREE.Vector3()).multiplyScalar(0.25);
      const back = [a, b, c, d].reduce((sum, q) => sum.add(q), new THREE.Vector3()).multiplyScalar(0.25);
      const n = b.clone().sub(a).cross(d.clone().sub(a)).normalize();
      if (n.dot(front.clone().sub(back)) < 0) n.negate();
      const targets = surfaces(r.owner);
      const gaps = [];
      for (const s of [0.1, 0.5, 0.9]) for (const u of [0.1, 0.5, 0.9]) {
        const q = new THREE.Vector3().addScaledVector(a, (1 - s) * (1 - u)).addScaledVector(b, s * (1 - u))
          .addScaledVector(c, s * u).addScaledVector(d, (1 - s) * u);
        ray.set(q.clone().addScaledVector(n, 0.02), n.clone().negate());
        ray.far = 0.02 + FLOAT_TOL_M + 0.1;
        const hit = ray.intersectObjects(targets, false).find((h) => {
          const spans = eraSpans.get(h.object.uuid) ?? [];
          const vertex = h.object.geometry.index ? h.object.geometry.index.getX(h.faceIndex * 3) : h.faceIndex * 3;
          return !spans.some(([start, count]) => vertex >= start && vertex < start + count);
        });
        if (hit) gaps.push(hit.distance - 0.02);
      }
      assert.ok(gaps.length >= 5, `${id}/${key}: its drawn back face meets a drawn surface (${gaps.length} of 9 rays)`);
      const near = Math.min(...gaps), far = Math.max(...gaps);
      assert.ok(near >= -0.006 && near <= -0.002, `${id}/${key}: its nearest drawn sample lies 2-6 mm into the surface (${(near * 1000).toFixed(1)} mm)`);
      assert.ok(far <= FLOAT_TOL_M, `${id}/${key}: its farthest drawn sample within FLOAT_TOL (${(far * 1000).toFixed(1)} mm)`);
      const twin = r.twin && seat.rows.find((o) => `${o.cluster}#${o.serial}` === r.twin);
      if (twin?.action === 'seated') assert.ok(Math.abs(Math.abs(twin.moveM) - Math.abs(r.moveM)) < 0.001, `${id}/${key}: one move with its twin`);
      seated++;
    }
    // R4: each seated cluster strips and resets onto its seated corners
    for (const cluster of new Set(seat.rows.filter((r) => r.action === 'seated').map((r) => r.cluster))) {
      const meshes = [...new Set(seat.rows.filter((r) => r.cluster === cluster).map((r) => r.mesh))].map((name) => meshNamed(t.root, name));
      const digest = () => meshes.map((m) => {
        const arr = m.geometry.getAttribute('position').array;
        return createHash('sha256').update(Buffer.from(arr.buffer, arr.byteOffset, arr.byteLength)).digest('hex');
      }).join();
      const seatedCorners = digest();
      assert.equal(t.stripEra(cluster), true, `${id}/${cluster}: strips`);
      assert.notEqual(digest(), seatedCorners, `${id}/${cluster}: the strip blanks the drawn (seated) cassettes`);
      assert.equal(t.resetEra(), true);
      assert.equal(digest(), seatedCorners, `${id}/${cluster}: a reset restores the seated corners exactly`);
      stripped++;
    }
    // the closed outcome set: every cassette not seated draws the 278 path's bytes
    {
      assert.equal(t278.root.userData.eraSeat, undefined, `${id}: the 278 build seats nothing`);
      const lane = meshesOf(t.root), old = meshesOf(t278.root);
      assert.equal(lane.length, old.length, `${id}: the 278 build draws the same meshes`);
      for (const r of seat.rows.filter((row) => row.action !== 'seated')) {
        const k = lane.findIndex((m) => m.name === r.mesh);
        assert.ok(k >= 0 && old[k].name === lane[k].name, `${id}/${r.cluster}#${r.serial}: its mesh in the 278 build`);
        assert.equal(spanBytes(lane[k], r), spanBytes(old[k], r), `${id}/${r.cluster}#${r.serial} (${r.before} -> ${r.action}): not seated, yet drawn otherwise than the 278 path draws it`);
        kept278++;
      }
      restored278 += seat.restored278.length;
    }
    // intrusions: every one 20 mm or deeper is named; the shallower ones are counted
    for (const i of seat.intrusions) {
      if (i.depthM < CLASH_M) { shallow[id] = (shallow[id] || 0) + 1; continue; }
      const row = INTRUSIONS.find((e) => e.ids.includes(id) && e.key.test(i.key) && e.mesh === i.mesh);
      assert.ok(row, `${id}/${i.key}: ${i.mesh}/${i.role} runs ${(i.depthM * 1000).toFixed(0)} mm into it, named in no INTRUSIONS row`);
      used.add(row);
    }
  } finally {
    t.dispose();
    t278.dispose();
  }
}
for (const row of INTRUSIONS.filter((r) => r.ids.some((id) => IDS.includes(id)))) assert.ok(used.has(row), `INTRUSIONS row ${row.ids.join(',')} ${row.key} ${row.mesh} matches nothing: retire it`);
const clashes = INTRUSIONS.filter((r) => r.class === 'clash').length;
console.log(`eraCassetteSeatFleet: ${IDS.length} ids, ${seated} seated cassettes read back 2-6 mm into their drawn surface and within FLOAT_TOL, ${stripped} seated clusters strip and reset exactly; ${kept278} not seated drawn as the 278 path draws them (${restored278} given their 278 clamp back); ${INTRUSIONS.length - clashes} mounting and ${clashes} clash intrusion classes named; under ${CLASH_M * 1000} mm: ${JSON.stringify(shallow)}`);
