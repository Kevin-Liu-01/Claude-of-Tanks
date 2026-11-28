// Release 280 (Kevin 2026-11-28, his markup on challenger1_mk1 faces 568-571: "the geometry of the challenger turrets
// is wrong and tilted and making the turret non symetric"; Main narrowed it to "just this specific section"). The
// supplied Challenger 1 turret's front, on the three marks that share it (challenger1XSuppliedTurret.ts):
//   R1 no flat wall across the front: at the body's last station only the gun opening (|x| <= its half-width) may carry
//      a face at that plane; the full-width end cap there was the marked wall.
//   R2 the front is symmetric about the turret axis: every front vertex mirrored across x = 0 lies within 2 mm of the
//      front's surface (a planted 5 cm cheek offset must fail it).
//   R3 the front is level: the shell's top at mirrored stations along the front differs by at most 1 mm; the slot back
//      and the cheeks' inner walls are flat planes.
//   R4 the shell is sealed: welded, every edge is shared by exactly two triangles (the opening's closure removed must
//      fail it).
//   R5 the gun assembly: the mantlet rides rig_gun (it pitches about the trunnion), is centred on the turret axis within
//      1 mm and keeps 8 mm from each cheek wall; the sleeve runs through its face with no gap round the barrel (rays at
//      the barrel's root meet the gun or its mount); over -10..+20 degrees, in battery and recoiled, everything of the
//      gun ahead of the opening keeps GUN_SLOT_KEEP_M from the turret (gunSlotProbe), and a rod across the opening fails.
//   R6 the armour follows the drawing (Main's ruling B): the mantlet slot plate is drawn on the build, its window (x and
//      height) equals the gun opening's bounds within 1 mm and is symmetric about x = 0 within 1 mm; main's plate (the
//      Challenger 2 layout calibrated onto the asymmetric turret, x -0.204..+0.256) must fail it; level rounds at mirrored
//      stations either side of the axis read the same plate (the slot inside the opening, the cheeks outside it).
// The pass rules were written before measuring (~/cot-lanes/challenger1-front-280/NOTES.md).
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createTank } from '../tankFactory.ts';
import { VEHICLE_SIZE_FACTORS } from '../vehicleSizePolicy.ts';
import { c1Length, c1Point, CHALLENGER1_SUPPLIED_DATUMS as D } from './challenger1XSuppliedFrame.ts';
import { betweenBuilds } from '../../../tools/build-loop-yield.mjs';
import { GUN_SLOT_KEEP_M, gunSlotProbe } from '../gunHullClearance.test-support.mjs';
import { CHALLENGER1_SUPPLIED_GUN_OPENING, CHALLENGER1_SUPPLIED_SIZE } from './challenger1XSuppliedFrame.ts';
import { getSpec } from '../specs.ts';
import { tankPoseFromState, traceTank } from '../../sim/armor.ts';

const IDS = ['challenger1_mk1', 'challenger1_mk2', 'challenger1_mk3'];

/** The shell's triangles (rig_turret local metres) from every mesh the turret bucket emits. */
function shellTriangles(rig) {
  const tris = [];
  rig.updateMatrixWorld(true);
  const inverse = rig.matrixWorld.clone().invert(), m = new THREE.Matrix4();
  rig.traverse((o) => {
    if (!o.isMesh || o.name !== 'turret') return;
    m.multiplyMatrices(inverse, o.matrixWorld);
    const g = o.geometry, p = g.attributes.position, n = g.index ? g.index.count : p.count;
    for (let i = 0; i < n; i += 3) {
      tris.push([0, 1, 2].map((k) => new THREE.Vector3().fromBufferAttribute(p, g.index ? g.index.getX(i + k) : i + k).applyMatrix4(m)));
    }
  });
  return tris;
}
const normalOf = (t) => new THREE.Triangle(...t).getNormal(new THREE.Vector3());
const areaOf = (t) => new THREE.Triangle(...t).getArea();

/** The front's datums in the built frame: the body's last station and the opening's half-width about the turret axis. */
function frame(id) {
  const s = VEHICLE_SIZE_FACTORS[id] ?? 1;
  return { s, zF: (c1Point(0, 0, 14)[2] - D.turretPivot[2]) * s, hO: c1Length(8.5) * s };
}

function frontWallArea(tris, { zF, hO }) {
  let area = 0;
  for (const t of tris) {
    if (Math.abs(normalOf(t).z) < .999 || t.some((v) => Math.abs(v.z - zF) > .001)) continue;
    if (t.some((v) => Math.abs(v.x) > hO + .001)) area += areaOf(t);
  }
  return area;
}

function frontMirrorGap(tris, { zF }) {
  const front = tris.filter((t) => t.every((v) => v.z >= zF - .001)).map((t) => new THREE.Triangle(...t)).filter((t) => t.getArea() > 1e-10);
  const q = new THREE.Vector3(), c = new THREE.Vector3();
  let worst = 0, at = null;
  for (const t of front) for (const v of [t.a, t.b, t.c]) {
    q.set(-v.x, v.y, v.z);
    let best = Infinity;
    for (const u of front) { u.closestPointToPoint(q, c); best = Math.min(best, c.distanceTo(q)); }
    if (best > worst) { worst = best; at = v.toArray().map((x) => +x.toFixed(4)); }
  }
  return { worst, at };
}

function frontLevel(tris, { zF, hO }) {
  const mesh = new THREE.Mesh(new THREE.BufferGeometry().setFromPoints(tris.flat()), new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
  const ray = new THREE.Raycaster();
  let worst = 0, at = null;
  for (let x = .02; x < 1.6; x += .02) {
    const top = [x, -x].map((sx) => {
      ray.set(new THREE.Vector3(sx, 5, zF + .004), new THREE.Vector3(0, -1, 0));
      return ray.intersectObject(mesh, false)[0]?.point.y ?? null;
    });
    if (top[0] === null && top[1] === null) continue;
    const d = top[0] === null || top[1] === null ? Infinity : Math.abs(top[0] - top[1]);
    if (d > worst) { worst = d; at = +x.toFixed(2); }
  }
  // flat planes: the slot back at the station and the cheeks' inner walls at the opening's half-width
  let off = 0;
  for (const t of tris) {
    const n = normalOf(t);
    if (Math.abs(n.z) > .999 && t.every((v) => Math.abs(v.z - zF) < .002)) off = Math.max(off, ...t.map((v) => Math.abs(v.z - zF)));
    if (Math.abs(n.x) > .999 && t.every((v) => Math.abs(Math.abs(v.x) - hO) < .002 && v.z >= zF - .001)) {
      off = Math.max(off, ...t.map((v) => Math.abs(Math.abs(v.x) - hO)));
    }
  }
  return { worst, at, off };
}

function openEdges(tris) {
  const key = (v) => `${Math.round(v.x * 1e6)},${Math.round(v.y * 1e6)},${Math.round(v.z * 1e6)}`;
  const edges = new Map();
  for (const t of tris) {
    const k = t.map(key);
    if (k[0] === k[1] || k[1] === k[2] || k[0] === k[2]) continue;
    for (let i = 0; i < 3; i++) {
      const e = [k[i], k[(i + 1) % 3]].sort().join('|');
      edges.set(e, (edges.get(e) ?? 0) + 1);
    }
  }
  let open = 0, nonManifold = 0;
  for (const n of edges.values()) { if (n === 1) open++; else if (n > 2) nonManifold++; }
  return { open, nonManifold };
}

function rigOf(t, name) {
  let rig = null;
  t.root.traverse((o) => { if (o.name === name) rig ??= o; });
  assert.ok(rig, `${name} exists`);
  return rig;
}

const failures = [];
const check = (ok, message) => { if (!ok) failures.push(message); };
for (const id of IDS) {
  await betweenBuilds();
  const t = createTank(id, null, { quality: 'high', proceduralOnly: true, geometryReceipt: true, batchStatic: false });
  const f = frame(id), tris = shellTriangles(rigOf(t, 'rig_turret'));
  assert.ok(tris.length > 100, `${id}: the turret shell is drawn`);

  const wall = frontWallArea(tris, f);
  check(wall < 1e-6, `${id}: R1 no face at the front station outside the gun opening (${wall.toFixed(4)} m2)`);

  const mirror = frontMirrorGap(tris, f);
  check(mirror.worst <= .002, `${id}: R2 the front is symmetric within 2 mm (worst ${(mirror.worst * 1000).toFixed(1)} mm at ${mirror.at})`);
  const planted = tris.map((tri) => tri.map((v) => (v.x > f.hO + .001 && v.z >= f.zF - .001 ? v.clone().setX(v.x + .05) : v)));
  const plantedGap = frontMirrorGap(planted, f);
  assert.ok(plantedGap.worst > .002, `${id}: R2 control: a 5 cm cheek offset fails the symmetry rule`);

  const level = frontLevel(tris, f);
  check(level.worst <= .001, `${id}: R3 the front's top is level within 1 mm (worst ${(level.worst * 1000).toFixed(2)} mm at x ±${level.at})`);
  check(level.off <= .0005, `${id}: R3 the slot back and cheek walls are planar within 0.5 mm (${(level.off * 1000).toFixed(2)} mm)`);

  const seal = openEdges(tris);
  check(seal.open === 0 && seal.nonManifold === 0, `${id}: R4 the turret shell is sealed and manifold (${JSON.stringify(seal)})`);
  const unclosed = tris.filter((tri) => !(Math.abs(normalOf(tri).z) > .999
    && tri.every((v) => Math.abs(v.z - f.zF) < .001 && Math.abs(v.x) <= f.hO + .001)));
  if (unclosed.length < tris.length) {
    assert.ok(openEdges(unclosed).open > 0, `${id}: R4 control: without the opening's closure the shell is open`);
  }
  check(VEHICLE_SIZE_FACTORS[id] === CHALLENGER1_SUPPLIED_SIZE, `${id}: the opening receipt's size is the policy's`);
  const gun = rigOf(t, 'rig_gun'), turret = rigOf(t, 'rig_turret'), mounts = [];
  gun.traverse((o) => { if (o.isMesh && o.name === 'gunMount') mounts.push(o); });
  check(mounts.length > 0 && gun.parent === turret, `${id}: R5 the mantlet rides rig_gun under the turret`);
  const box = new THREE.Box3(), inv = turret.matrixWorld.clone().invert();
  for (const mesh of mounts) box.union(mesh.geometry.boundingBox.clone().applyMatrix4(new THREE.Matrix4().multiplyMatrices(inv, mesh.matrixWorld)));
  const centre = (box.min.x + box.max.x) / 2, side = f.hO - Math.max(box.max.x, -box.min.x);
  check(Math.abs(centre) <= .001, `${id}: R5 the mantlet is centred on the turret axis (${(centre * 1000).toFixed(2)} mm)`);
  check(side >= .008, `${id}: R5 the mantlet keeps 8 mm from each cheek wall (${(side * 1000).toFixed(1)} mm)`);
  // no gap round the barrel at the mantlet's face: rays parallel to the bore just outside the barrel meet the gun first
  const gunMeshes = []; gun.traverse((o) => { if (o.isMesh) gunMeshes.push(o); });
  const all = []; t.root.traverse((o) => { if (o.isMesh && o.visible) all.push(o); });
  const origin = new THREE.Vector3(), dir = new THREE.Vector3(0, 0, -1).transformDirection(gun.matrixWorld), ray = new THREE.Raycaster();
  let leaks = 0;
  for (let a = 0; a < 24; a++) for (const r of [.10, .12, .14]) {
    origin.set(Math.cos(a * Math.PI / 12) * r, Math.sin(a * Math.PI / 12) * r, .9).applyMatrix4(gun.matrixWorld);
    ray.set(origin, dir);
    const hit = ray.intersectObjects(all, false)[0];
    if (!hit || !gunMeshes.includes(hit.object)) leaks++;
  }
  check(leaks === 0, `${id}: R5 the sleeve and mantlet close round the barrel (${leaks} rays passed them)`);
  console.log(`${id}: R1 wall ${wall.toFixed(4)} m2, R2 mirror ${(mirror.worst * 1000).toFixed(2)} mm, R3 level ${(level.worst * 1000).toFixed(2)} mm / planes ${(level.off * 1000).toFixed(2)} mm, R4 ${JSON.stringify(seal)} (${tris.length} tris)`);
}
// R5 the sweep, through the fleet's turret-borne gun probe (the Challenger 3 TD's)
for (const id of IDS) {
  await betweenBuilds();
  const probe = gunSlotProbe(id);
  try {
    let worst = null;
    for (const pitch of probe.pitchesDeg) {
      const m = probe.measure(pitch);
      if (!worst || m.clearance < worst.clearance) worst = m;
      check(m.ahead > 2000 && m.clearance >= GUN_SLOT_KEEP_M, `${id} pitch ${pitch}: ${m.part} ${(m.clearance * 1000).toFixed(1)} mm from the gun at ${m.at}`);
    }
    check(probe.pitchesDeg[0] === -10 && probe.pitchesDeg.at(-1) === 20, `${id}: the sweep runs -10 to +20 degrees`);
    const rod = new THREE.Mesh(new THREE.BoxGeometry(probe.slot.halfWidth * 2.2, .03, .03));
    rod.name = 'negativeControlRod'; rod.position.set(0, .30, probe.slot.faceZ + .18);
    const crossed = probe.withTurretMesh(rod, () => probe.measure(0));
    assert.ok(crossed.clearance < GUN_SLOT_KEEP_M && crossed.part === 'negativeControlRod', `${id}: R5 control: a rod across the opening fails`);
    rod.geometry.dispose();
    console.log(`${id}: R5 the gun clears its turret at every pitch (nearest ${(worst.clearance * 1000).toFixed(1)} mm from ${worst.part} at ${worst.pitchDeg} deg)`);
  } finally { probe.dispose(); }
}
// R6 the mantlet slot plate on the drawn opening
/** The plate's window against the opening (built turret frame): its worst bound error and its centre's offset, in metres. */
function slotWindow(verts) {
  const o = CHALLENGER1_SUPPLIED_GUN_OPENING, k = CHALLENGER1_SUPPLIED_SIZE;
  const xs = verts.map((v) => v[0]), ys = verts.map((v) => v[1]);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  return { bounds: Math.max(Math.abs(x0 + o.halfWidth * k), Math.abs(x1 - o.halfWidth * k), Math.abs(y0 - o.footY * k), Math.abs(y1 - o.topY * k)),
    centre: Math.abs(x0 + x1) / 2 };
}
const MAIN_SLOT = [[-0.2039, 0.1668, 1.8436], [0.2564, 0.1668, 1.8436], [0.2564, 0.5539, 1.7536], [-0.2039, 0.5539, 1.7536]];
const control = slotWindow(MAIN_SLOT);
assert.ok(control.bounds > .001 && control.centre > .001, `R6 control: main's mantlet slot fails the window (${JSON.stringify(control)})`);
const V = (x, y, z) => new THREE.Vector3(x, y, z);
const pose = tankPoseFromState({ pos: V(0, 0, 0), yaw: 0, visualPitch: 0, visualRoll: 0, turretYaw: 0, gunPitch: 0 });
for (const id of IDS) {
  const spec = getSpec(id), slot = spec.armor.turretPlates.find((plate) => plate.name === 'mantlet_slot');
  check(slot?.drawn === true && slot.template?.name === 'mantlet_slot', `${id}: R6 the mantlet slot is drawn on the build, keeping its template`);
  const w = slotWindow(slot.verts);
  check(w.bounds <= .001, `${id}: R6 the slot's window is the opening's within 1 mm (${(w.bounds * 1000).toFixed(2)} mm)`);
  check(w.centre <= .001, `${id}: R6 the slot is symmetric about the turret axis (${(w.centre * 1000).toFixed(2)} mm)`);
  // level rounds at mirrored stations: 0.12 m (inside the opening) and 0.24 m (on the cheeks, inside main's right window)
  const [px, py] = spec.armor.turretPivot, y = py + .3 * CHALLENGER1_SUPPLIED_SIZE, reads = {};
  for (const x of [-.24, -.12, .12, .24]) {
    reads[x] = traceTank(V(px + x, y, 12), V(px + x, y, -12), pose, spec.armor).find((h) => h.kind === 'plate')?.plate?.name;
  }
  check(reads[-.12] === 'mantlet_slot' && reads[.12] === 'mantlet_slot', `${id}: R6 rounds inside the opening read the slot (${JSON.stringify(reads)})`);
  check(reads[-.24] !== 'mantlet_slot' && reads[.24] !== 'mantlet_slot' && reads[-.24]?.replace('_L', '') === reads[.24]?.replace('_R', ''),
    `${id}: R6 rounds on the cheeks read the mirrored cheek (${JSON.stringify(reads)})`);
  console.log(`${id}: R6 slot window ${(w.bounds * 1000).toFixed(2)} mm off the opening, centre ${(w.centre * 1000).toFixed(2)} mm, rounds ${JSON.stringify(reads)}`);
}
console.log(`R6 control: main's slot ${(control.bounds * 1000).toFixed(1)} mm off the opening, centre ${(control.centre * 1000).toFixed(1)} mm off the axis`);

assert.deepEqual(failures, [], failures.join('\n'));
console.log('challenger1SuppliedFront: ok');
process.exit(0);
