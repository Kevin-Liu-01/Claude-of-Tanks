// 279 (era-seat): the drawn-armour seat on planted cassettes (eraCassetteSeat.ts). Each case is built so the old placement
// fails it, and the receipt reads the drawn geometry after the pass, not the census alone:
// - a cassette 100 mm off the armour is 'off' as merged, and the pass sets its whole back face SEAT_EMBED_M into the plate;
// - a cassette bolted to an external-armour carrier 'touches' and stays as built (the Leopard 2A4M's skirt course: an
//   armour-only reference sank it 171 mm onto the hull side);
// - mirror twins off by 100 and 60 mm (a pad under one) take one move, the smaller, so each lies where its twin does (Main's Q2);
// - a cassette tilted 10 deg to the plate turns flat onto it; one tilted 25 deg turns the 15 deg cap and is named;
// - a cassette with a detail cube drawn inside it, and one with an equipment box drawn round it, are named by the
//   intrusion census (body, role, depth), and nothing else;
// - a cassette with a one-sided shroud behind it, its back towards the cassette, passes it and seats on the armour;
// - a cassette in an unevenly scaled mesh frame (the turret's 1.1 x 1.54 x 1.1) is read off its drawn back face, whose
//   normal leans off its front-to-back axis: it seats flat.
// The closed outcome set (Main): through the factory's recorder, with the turret seat stood in by a clamp that bends two
// 'off' cassettes, every cassette ends seated or drawn with exactly its 278 bytes:
// - off-first: off as merged and bent by the clamp, it is seated from its as-built bytes (flat, not bent);
// - lostOff: off as merged, bent by the clamp, and a surface the seat brings up behind it makes it lost to the pass: it
//   draws the clamp's bytes exactly (before the closed set it stood as built, 140 mm off the Sheridan's turret).
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { classifyEraCassettes, eraCassetteRecorder, seatEraCassettes, SEAT_EMBED_M, SEAT_TILT_CAP_DEG } from './eraCassetteSeat.ts';

const W = 0.28, H = 0.13, D = 0.07;

/** A non-indexed box (the merge's layout: BoxGeometry in index order) under `matrix`. */
const boxPart = (w, h, d, matrix) => new THREE.BoxGeometry(w, h, d).toNonIndexed().applyMatrix4(matrix);
const concat = (parts) => {
  const positions = [], normals = [];
  for (const part of parts) {
    positions.push(...part.getAttribute('position').array);
    normals.push(...part.getAttribute('normal').array);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  return geometry;
};
const meshOf = (name, role, geometry, parent) => {
  const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial());
  mesh.name = name;
  mesh.userData.combatHitboxRole = role;
  parent.add(mesh);
  return mesh;
};
/** A cassette's body and lid as the factory puts them: the lid inset on the body's front (+z). */
const cassetteParts = (matrix) => {
  const lidDepth = Math.min(0.014, D * 0.32);
  const lid = new THREE.Matrix4().makeTranslation(0, 0, D / 2 + lidDepth / 2 - 0.003);
  return [boxPart(W, H, D, matrix), boxPart(W * 0.82, H * 0.82, lidDepth, matrix.clone().multiply(lid))];
};

const root = new THREE.Group();
const hullG = new THREE.Group(), turretG = new THREE.Group(), gunG = new THREE.Group();
root.add(hullG); root.add(turretG); turretG.add(gunG);
turretG.position.set(0, 3, 0);

// the hull: an armour plate whose face is z = 0, cassettes in front of it facing +z
meshOf('hull', 'armor', boxPart(3, 2, 0.05, new THREE.Matrix4().makeTranslation(0, 0, -0.025)), hullG);
const at = (x, y, backZ, tiltDeg = 0) => new THREE.Matrix4().makeTranslation(x, y, backZ)
  .multiply(new THREE.Matrix4().makeRotationX(THREE.MathUtils.degToRad(tiltDeg)))
  .multiply(new THREE.Matrix4().makeTranslation(0, 0, D / 2));
const hullCases = [
  { name: 'floater', matrix: at(0, 0.6, 0.100) },
  { name: 'twinL', matrix: at(-0.6, 0.3, 0.100) },
  { name: 'twinR', matrix: at(0.6, 0.3, 0.100) },
  { name: 'carried', matrix: at(0, -0.6, 0.050) },
  { name: 'tilt10', matrix: at(-0.9, -0.2, 0.080, 10) },
  { name: 'tilt25', matrix: at(0.9, -0.2, 0.120, 25) },
  { name: 'intruded', matrix: at(0.3, -0.25, 0) },
  { name: 'enclosed', matrix: at(-0.35, -0.25, 0) },
  { name: 'shrouded', matrix: at(-0.35, 0.6, 0.100) },
];
// a one-sided shroud 50 mm behind the shrouded cassette, its outward side towards the armour: the back of a body is no
// seat, so the cassette passes it to the armour (Challenger 3's turret-side L#11 sank onto such a back by 58 mm)
meshOf('hullDetail', 'nonArmor', new THREE.PlaneGeometry(0.4, 0.2).rotateY(Math.PI).translate(-0.35, 0.6, 0.05), hullG);
// a 50 mm detail cube drawn inside the intruded cassette (an authoring clash: the census names it, the pass moves nothing)
meshOf('hullDetail', 'nonArmor', boxPart(0.05, 0.05, 0.05, new THREE.Matrix4().makeTranslation(0.3, -0.25, D / 2)), hullG);
// an equipment box drawn round the enclosed cassette, from 5 mm behind its back face to 40 mm past its front (the
// Challenger 2E's cheek smoke-launcher carrier round its outer ERA column): no crossing of it lies inside the cassette
meshOf('hullEquipment', 'equipment', boxPart(0.32, 0.18, 0.115, new THREE.Matrix4().makeTranslation(-0.35, -0.25, 0.0525)), hullG);
// the drawn armour is not mirror-exact: a 40 mm pad under the right twin only, so it stands 60 mm off and the left 100
meshOf('hullPad', 'armor', boxPart(0.4, 0.3, 0.04, new THREE.Matrix4().makeTranslation(0.6, 0.3, 0.02)), hullG);
// the carrier: a 50 mm backing plate on the armour behind the carried cassette
const carrier = boxPart(0.4, 0.2, 0.05, new THREE.Matrix4().makeTranslation(0, -0.6, 0.025));
const hullParts = [carrier], hullSpans = [], eraSpans = new Map();
let start = 36;
for (const c of hullCases) {
  const [body, lid] = cassetteParts(c.matrix);
  hullParts.push(body, lid);
  c.span = { cluster: `test_${c.name}`, owner: 'hull', serial: 0, body: { start, count: 36 }, lid: { start: start + 36, count: 36 } };
  start += 72;
}
const hullEra = meshOf('hullExternalArmor', 'externalArmor', concat(hullParts), hullG);
for (const c of hullCases) { c.span.mesh = hullEra; hullSpans.push(c.span); }
eraSpans.set(hullEra, hullCases.map((c) => [c.span.body.start, 72]));

// the turret: a mesh frame scaled 1.1 x 1.54 x 1.1 (the turret's), a cassette leaning 30 deg in it, 90 mm off a plate
const scale = new THREE.Vector3(1.1, 1.54, 1.1);
const skewFrame = new THREE.Group();
skewFrame.scale.copy(scale);
turretG.add(skewFrame);
const lean = new THREE.Matrix4().makeRotationX(THREE.MathUtils.degToRad(30));
const backPoint = new THREE.Vector3(0, 0, 0.6), drawnNormal = new THREE.Vector3(0, 0, 1).applyMatrix4(lean)
  .divide(scale).normalize(); // the drawn back face's normal in the turret frame (normals scale inversely)
const skewMatrix = new THREE.Matrix4().makeTranslation(backPoint.x / scale.x, backPoint.y / scale.y, backPoint.z / scale.z)
  .multiply(lean).multiply(new THREE.Matrix4().makeTranslation(0, 0, D / 2));
// the turret's plate lies 90 mm behind the drawn back face, parallel to it, in the turret frame
const plateAt = backPoint.clone().addScaledVector(drawnNormal, -0.090 - 0.025);
const plateMatrix = new THREE.Matrix4().lookAt(new THREE.Vector3(), drawnNormal.clone().negate(), new THREE.Vector3(0, 1, 0))
  .setPosition(plateAt);
meshOf('turret', 'armor', boxPart(2, 2, 0.05, plateMatrix), turretG);
const [skewBody, skewLid] = cassetteParts(skewMatrix);
const turretEra = meshOf('turretExternalArmor', 'externalArmor', concat([skewBody, skewLid]), skewFrame);
const skewSpan = { cluster: 'test_skewed', owner: 'turret', serial: 0, mesh: turretEra, body: { start: 0, count: 36 }, lid: { start: 36, count: 36 } };
eraSpans.set(turretEra, [[0, 72]]);
root.updateMatrixWorld(true);

// the drawn back face's own normal leans off the front-to-back axis here (the case is meaningful)
{
  const p = turretEra.geometry.getAttribute('position'), toRoot = turretEra.matrixWorld;
  const v = (k) => new THREE.Vector3().fromBufferAttribute(p, k).applyMatrix4(toRoot);
  const centre = (first) => [0, 1, 2, 4].reduce((c, k) => c.add(v(first + k)), new THREE.Vector3()).multiplyScalar(0.25);
  const axis = centre(24).sub(centre(30)).normalize();
  const face = v(31).sub(v(30)).cross(v(32).sub(v(30))).normalize();
  const leanDeg = THREE.MathUtils.radToDeg(Math.acos(Math.abs(axis.dot(face))));
  assert.ok(leanDeg > 5, `the skewed cassette's axis leans ${leanDeg.toFixed(1)} deg off its drawn back face`);
}

const spans = [...hullSpans, skewSpan];
const groups = { specId: 'era-seat-selftest', hullG, turretG, gunG, eraSpans: (mesh) => eraSpans.get(mesh) ?? [] };
const plan = classifyEraCassettes(root, spans, groups);
// the record names each cassette's merged mesh, the same in every build of a tank (never a uuid); a name two meshes
// share, or none, throws before anything is measured
assert.deepEqual([...new Set([...plan.rows.values()].map((r) => r.mesh))].sort(), ['hullExternalArmor', 'turretExternalArmor'], 'the record names its meshes');
for (const name of ['turretExternalArmor', '']) {
  const imposter = new THREE.Mesh(turretEra.geometry, turretEra.material);
  imposter.name = name;
  assert.throws(() => classifyEraCassettes(root, [...spans, { ...skewSpan, cluster: 'test_imposter', mesh: imposter }], groups),
    /not one mesh's own name/, `a cassette on a mesh named "${name}" while the record names meshes: thrown`);
}
const row = (span) => plan.rows.get(span);
const byName = Object.fromEntries(hullCases.map((c) => [c.name, c.span]));
for (const name of ['floater', 'twinL', 'twinR', 'tilt10', 'tilt25', 'shrouded']) assert.equal(row(byName[name]).before, 'off', `${name}: off as merged`);
assert.equal(row(byName.carried).before, 'touches', 'carried: on its carrier, it touches');
assert.equal(row(skewSpan).before, 'off', 'skewed: off as merged');
assert.ok(Math.abs(row(byName.floater).gapMinM - 0.100) < 1e-3, `floater: stands 100 mm off as merged (${row(byName.floater).gapMinM})`);
assert.deepEqual(new Set(plan.off), new Set(spans.filter((s) => ![byName.carried, byName.intruded, byName.enclosed].includes(s))),
  'only the off cassettes are kept out of the turret seat');
// the intrusion census names the planted cube and the enclosing box, and nothing else
assert.equal(plan.intrusions.length, 2, `two intrusions named (${JSON.stringify(plan.intrusions)})`);
const cube = plan.intrusions.find((i) => i.key === 'test_intruded#0'), around = plan.intrusions.find((i) => i.key === 'test_enclosed#0');
assert.ok(cube && around, `both planted bodies named (${JSON.stringify(plan.intrusions)})`);
assert.equal(cube.mesh, 'hullDetail'); assert.equal(cube.role, 'nonArmor');
assert.ok(Math.abs(cube.depthM - 0.05) < 1e-3, `the cube runs 50 mm into it (${cube.depthM})`);
assert.equal(around.mesh, 'hullEquipment'); assert.equal(around.role, 'equipment');
assert.ok(Math.abs(around.depthM - D) < 1e-3 && around.rays === 9, `the enclosing box fills its whole depth on every ray (${JSON.stringify(around)})`);

const builtHull = hullEra.geometry, builtCarried = builtHull.getAttribute('position').array.slice(byName.carried.body.start * 3, (byName.carried.body.start + 72) * 3);
const census = seatEraCassettes(root, plan, groups, [], () => {});
root.updateMatrixWorld(true);

/** Each back-face sample's gap to the plane z = 0 of the hull (or the turret plate), read off the drawn geometry. */
const drawnBack = (mesh, span) => {
  const p = mesh.geometry.getAttribute('position');
  const v = (k) => new THREE.Vector3().fromBufferAttribute(p, span.body.start + k).applyMatrix4(mesh.matrixWorld);
  return [v(30), v(31), v(34), v(32)];
};
const hullGaps = (span) => drawnBack(hullEra, span).map((c) => c.z);
for (const name of ['floater', 'tilt10', 'shrouded']) {
  const gaps = hullGaps(byName[name]);
  for (const g of gaps) assert.ok(Math.abs(g + SEAT_EMBED_M) < 5e-4, `${name}: every drawn back corner sits ${SEAT_EMBED_M * 1000} mm into the plate (${(g * 1000).toFixed(2)} mm)`);
}
assert.ok(Math.abs(row(byName.tilt10).tiltDeg - 10) < 0.5, `tilt10: turned 10 deg (${row(byName.tilt10).tiltDeg})`);
assert.equal(row(byName.tilt25).capped, true, 'tilt25: the fit asks for 25 deg, so the turn is capped and named');
assert.ok(Math.abs(row(byName.tilt25).tiltDeg - SEAT_TILT_CAP_DEG) < 1e-6, 'tilt25: turned the cap');
// twins: one move, the smaller (the right's 64 mm), so the left stays 40 mm off
const [l, r] = [hullGaps(byName.twinL), hullGaps(byName.twinR)];
for (const g of r) assert.ok(Math.abs(g - 0.040 + SEAT_EMBED_M) < 5e-4, `twinR: seated on its pad (${((g - 0.040) * 1000).toFixed(2)} mm)`);
for (const g of l) assert.ok(Math.abs(g - (0.040 - SEAT_EMBED_M)) < 5e-4, `twinL: takes its twin's smaller move (${(g * 1000).toFixed(2)} mm)`);
assert.equal(row(byName.twinL).moveM, row(byName.twinR).moveM, 'twins: one move');
// the carried cassette is drawn exactly as built
const carriedNow = hullEra.geometry.getAttribute('position').array.slice(byName.carried.body.start * 3, (byName.carried.body.start + 72) * 3);
assert.deepEqual(Array.from(carriedNow), Array.from(builtCarried), 'carried: drawn as built');
assert.notEqual(hullEra.geometry.uuid, builtHull.uuid, 'a seated mesh draws its own copy');
// the lid moves with its body: still on its front face
{
  const p = hullEra.geometry.getAttribute('position'), s = byName.floater;
  const z = (k) => new THREE.Vector3().fromBufferAttribute(p, k).applyMatrix4(hullEra.matrixWorld).z;
  assert.ok(Math.abs(z(s.lid.start + 30) - (z(s.body.start + 24) - 0.003)) < 5e-4, 'floater: the lid stays on the body');
}
// the skewed cassette seats flat on the turret plate, read off its drawn back face
{
  const corners = drawnBack(turretEra, skewSpan);
  const plateRoot = plateAt.clone().applyMatrix4(turretG.matrixWorld).addScaledVector(drawnNormal, 0.025);
  for (const c of corners) {
    const g = c.clone().sub(plateRoot).dot(drawnNormal);
    assert.ok(Math.abs(g + SEAT_EMBED_M) < 5e-4, `skewed: every drawn back corner sits ${SEAT_EMBED_M * 1000} mm into the plate (${(g * 1000).toFixed(2)} mm)`);
  }
}
assert.equal(census.rows.length, spans.length);
assert.deepEqual(census.heldPairs, [], 'no held pairs');
assert.deepEqual(census.intrusions, plan.intrusions, 'the census carries the intrusions');
console.log(`eraCassetteSeat: ${census.rows.filter((r) => r.action === 'seated').length} planted floaters seated flat (one through the 15 deg cap, one in a 1.1 x 1.54 x 1.1 frame), twins take the smaller move, the carried cassette stays as built, the planted intrusion is named`);

// the closed outcome set, through the recorder (a scene of its own)
{
  const root = new THREE.Group(), hullG = new THREE.Group(), turretG = new THREE.Group(), gunG = new THREE.Group();
  root.add(hullG); root.add(turretG); turretG.add(gunG);
  meshOf('hull', 'armor', boxPart(3, 2, 0.05, new THREE.Matrix4().makeTranslation(0, 0, -0.025)), hullG);
  // a surface hidden behind the armour that the stand-in turret seat brings up 2 mm behind the lostOff cassette
  const riser = meshOf('hullDetail', 'nonArmor', boxPart(0.4, 0.2, 0.05, new THREE.Matrix4().makeTranslation(0.6, 0, -0.225)), hullG);
  // (not mirror twins: offFirst stands higher, so each takes its own outcome)
  const names = ['offFirst', 'lostOff'], xs = [-0.6, 0.6], ys = [0.5, 0];
  const parts = names.flatMap((name, k) => cassetteParts(at(xs[k], ys[k], 0.100)));
  const eraParts = new Set(parts), recorder = eraCassetteRecorder('era-seat-recorder', (part) => eraParts.has(part));
  names.forEach((name, k) => { recorder.part(parts[k * 2], `test_${name}`, 'hull', 'body'); recorder.part(parts[k * 2 + 1], `test_${name}`, 'hull', 'lid'); });
  const era = meshOf('hullExternalArmor', 'externalArmor', concat(parts), hullG);
  parts.forEach((part, k) => recorder.merged(era, part, k * 36, 36));
  root.updateMatrixWorld(true);
  const bytes = (name) => {
    const k = names.indexOf(name), out = [];
    for (const attribute of Object.values(era.geometry.attributes)) out.push(...attribute.array.slice(k * 72 * attribute.itemSize, (k + 1) * 72 * attribute.itemSize));
    return out;
  };
  const asBuilt = Object.fromEntries(names.map((name) => [name, bytes(name)]));
  recorder.classify(root, { hullG, turretG, gunG });
  // the stand-in turret seat: its own copy, each cassette's lower half bent 30 mm down (the 278 clamp), and the riser up
  const clamped = era.geometry.clone(), position = clamped.getAttribute('position');
  for (let i = 0; i < position.count; i++) if (position.getY(i) < ys[Math.floor(i / 72)]) position.setY(i, position.getY(i) - 0.03);
  era.geometry = clamped;
  riser.geometry = riser.geometry.clone().translate(0, 0, 0.298);
  root.updateMatrixWorld(true);
  const drawn278 = Object.fromEntries(names.map((name) => [name, bytes(name)]));
  for (const name of names) assert.notDeepEqual(drawn278[name], asBuilt[name], `${name}: the stand-in clamp bends it (the case is meaningful)`);
  const census = recorder.seat(root, [], () => {}, () => {});
  const action = (name) => census.rows.find((r) => r.cluster === `test_${name}`).action;
  assert.equal(action('offFirst'), 'seated', 'offFirst: seated');
  assert.equal(action('lostOff'), 'lostOff', 'lostOff: the risen surface touches it, so the pass does not seat it');
  // offFirst is seated from as built: flat on the armour, its bend gone
  const p = era.geometry.getAttribute('position');
  for (const k of [30, 31, 32, 34]) {
    const z = new THREE.Vector3().fromBufferAttribute(p, k).applyMatrix4(era.matrixWorld).z;
    assert.ok(Math.abs(z + SEAT_EMBED_M) < 5e-4, `offFirst: drawn back corner ${k} sits ${SEAT_EMBED_M * 1000} mm into the plate (${(z * 1000).toFixed(2)} mm)`);
  }
  // the receipt row: no cassette ends unseated and unclamped where 278 clamped it
  assert.deepEqual(bytes('lostOff'), drawn278.lostOff, 'lostOff: drawn with exactly the bytes the 278 path drew (its clamp)');
  assert.deepEqual(census.restored278, ['test_lostOff#0'], 'the census names the cassette given its 278 bytes back');
  console.log('eraCassetteSeat (closed outcome set): off-first seated from as built, lostOff drawn with its 278 clamp bytes exactly');
}
