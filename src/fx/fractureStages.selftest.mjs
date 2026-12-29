// fractureStages.selftest.mjs — the fracture package on integ/226 end to end through the real structure stages (the
// destruction lane, 2026-10-15: feat/fracture-r2 ported; the owner: "make their collapses much more natural, not slow down
// the game so much", "use the same kind of physics engine [as the turret pops]"). A regional two-storey house:
//   - sections on (DESTRUCTION.md §3.4), the cascade drives it: a hole the sim opens breaks the wall there (no kit hole),
//     a fallen wall section comes down as its cells and keeps its stub, the roof's section comes down as its slabs onto
//     the upper floor, which lets them fall on when its storey drops; the final collapse lets the redrawn faces go;
//   - sections off: rounds break the walls, the collapse brings the whole house down as its own pieces;
//   - in both, every piece ends at rest on what is under it (the ground, the stub, a standing floor), never in the air;
//   - the same run twice lays the same poses; the reset stands the buckets up byte for byte;
// and a lift bridge's named pieces (the E12 contract: its leaves, its counterweights, its barrier arms) leave it at their
// stages as bodies and settle on the bed under the water or on the approach, never hanging.
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { ARCHITECTURE_STYLES, buildRegionalParts, regionalKitPlanOf } from '../world/maps/regional/index.ts';
import { streamFrom } from '../world/maps/regional/geometry.ts';
import { structureDamageKitChain } from '../world/destructionKit.ts';
import { createStructureDamageSeam } from '../world/structureDamageSeam.ts';
import { measureEnclosure } from '../world/structureEnclosure.ts';
import { createStructureMask, STAGE_RUN_TAG } from './structureMask.ts';
import { createStructureDebris } from './structureDebris.ts';
import { createStructureStages } from './structureStages.ts';
import { createFractureStages } from './fractureStages.ts';
import { createHangingSweep } from './structureHanging.ts';
import { createFractureBatch } from './fractureBatch.ts';
import { PARKED_LAYER } from '../engine/renderLayers.ts';

const IDX = 5;
const placement = { x: 30, y: 2, z: -20, yaw: 0.35 };
const c = Math.cos(placement.yaw), s = Math.sin(placement.yaw);
const toWorld = (bx, by, bz) => [placement.x + bx * c + bz * s, placement.y + by, placement.z - bx * s + bz * c];
const GROUND = placement.y;

const [w, d, h] = [8, 10, 7];
const cottageParts = (style) => buildRegionalParts(style, { structureId: 'cottage', info: { w, d, h }, bounds: { minX: -w / 2, maxX: w / 2, minZ: -d / 2, maxZ: d / 2, maxY: h },
  wallBucket: 'stone', rng: streamFrom(7), variant: streamFrom(52), mapId: 'damage', snowCap: false, tier: 'desktop' }, streamFrom(26));
/** A regional cottage's parts as the world merges them: one geometry a bucket, world space, its spans by part. */
function house() {
  const style = ARCHITECTURE_STYLES.find((st) => st.id === 'hessian');
  const parts = cottageParts(style);
  const describe = structureDamageKitChain('cottage', 'hessian').find((k) => k.describe)?.describe;
  const anatomy = describe({ structureIdx: IDX, mapId: 'damage', builder: 'cottage', style: 'hessian', parts, w, d, h, placement,
    massClass: 'house', seed: 11, kitPlan: regionalKitPlanOf(parts) });
  assert.ok(anatomy?.storeys?.length >= 2, 'a two-storey cottage');
  const spans = [], meshes = [];
  for (const [bucket, list] of Object.entries(parts)) {
    if (!Array.isArray(list) || !list.length) continue;
    const pos = [], nrm = [], ranges = [];
    for (const g0 of list) {
      if (!g0?.attributes?.position) continue;
      const g = g0.index ? g0.toNonIndexed() : g0;
      const p = g.attributes.position, n = g.attributes.normal;
      ranges.push([pos.length / 3, p.count]);
      for (let i = 0; i < p.count; i++) {
        pos.push(...toWorld(p.getX(i), p.getY(i), p.getZ(i)));
        const nx = n ? n.getX(i) : 0, ny = n ? n.getY(i) : 1, nz = n ? n.getZ(i) : 0;
        nrm.push(nx * c + nz * s, ny, -nx * s + nz * c);
      }
    }
    if (!pos.length) continue;
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geometry.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
    const mesh = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ name: bucket }));
    meshes.push(mesh);
    const partClass = /roof|straw|thatch/i.test(bucket) ? 'roof' : bucket === 'glass' ? 'glass' : 'wall';
    for (const [first, count] of ranges) spans.push({ mesh, geometryId: null, instanceId: null, position: geometry.getAttribute('position'), bucket,
      partClass, first, count, piece: null });
  }
  return { anatomy, spans, meshes, seam: () => createStructureDamageSeam(IDX, 'cottage', 'hessian', anatomy, spans),
    snapshot: () => meshes.map((m) => Float32Array.from(m.geometry.getAttribute('position').array)) };
}

/** The stages and the fracture over one flat ground, stepped at 60 Hz on their own clock. */
function rig(ground = () => GROUND, records = [], phone = false, batched = false) {
  let now = 50;
  const mask = createStructureMask(64);
  const debris = createStructureDebris({ now: () => now, groundY: ground });
  const group = new THREE.Group();
  const env = {
    groundAt: ground,
    queryStatic: (minX, minZ, maxX, maxZ, out) => {
      out.length = 0;
      for (const r of records) if (!(r.max[0] < minX || r.min[0] > maxX || r.max[2] < minZ || r.min[2] > maxZ)) out.push(r);
      return out;
    },
    isSolid: (r) => !r.crushed && !r.dead,
  };
  // (ruinspires-gpu-step-279) the bodies and the collapse's pieces drawn through batches: a variant a material
  const variants = new Map();
  const variantOf = (m) => {
    if ([...variants.values()].includes(m)) return m;
    if (!variants.has(m)) variants.set(m, m.clone());
    return variants.get(m);
  };
  // (and what stands still under a static root of its own, as effects.ts lays it: the faces, the rooms, the heaps)
  const settled = batched ? new THREE.Group() : null;
  if (settled) group.add(settled);
  const bodyBatch = batched ? createFractureBatch({ parent: group, variantOf }) : null;
  const settledBatch = batched ? createFractureBatch({ parent: settled, variantOf, name: 'fx-fracture-settled' }) : null;
  const fx = createFractureStages({ group, now: () => now, environment: () => env, groundAt: ground, materialFor: () => null,
    ...(bodyBatch ? { bodyBatch, settledBatch, settled } : {}),
    ...(phone ? { sweepOnly: true, capacity: 16, poolShare: 0, hangingSteps: 4, hangingSlice: 4000 } : {}) });
  const stages = createStructureStages({ mask, debris, now: () => now, materialFor: () => null, fracture: fx.attach });
  const step = (seconds) => {
    for (let k = Math.round(seconds * 60); k > 0; k--) { now += 1 / 60; stages.update(); fx.update(); debris.update(); }
  };
  return { mask, debris, group, fx, stages, step, bodyBatch, settledBatch, settled, get now() { return now; } };
}

/** The world box of a mesh's own vertices (through its matrix: a tilted slab's corners, not its box's). */
const _bv = new THREE.Vector3();
const boxOf = (m) => {
  const box = new THREE.Box3(), p = m.geometry.getAttribute('position');
  for (let i = 0; i < p.count; i++) box.expandByPoint(_bv.fromBufferAttribute(p, i).applyMatrix4(m.matrix));
  return box;
};
const named = (r, prefix) => r.group.children.filter((m) => m.isMesh && m.name.startsWith(prefix) && m.geometry.getAttribute('position')?.count);
/** What rests: every fracture body and heap and every collapse piece and its baked heap (not the standing faces, the
 *  rooms, the remnant). */
const resting = (r) => [...named(r, 'fx-fracture-body'), ...named(r, 'fx-fracture-heap'),
  ...r.group.children.filter((m) => m.isMesh && m.name.startsWith('fx-collapse-') && !m.name.startsWith('fx-collapse-remnant'))];

const H = house();
const st0 = H.anatomy.storeys[0], st1 = H.anatomy.storeys[1];
const front = st0.faces.reduce((best, f) => (f.width > best.width ? f : best), st0.faces[0]);
const fi = st0.faces.indexOf(front);
const facePoint = (f, u, v, depth = 0.05) => toWorld(f.origin[0] + f.u[0] * u + f.out[0] * depth, f.origin[1] + v, f.origin[2] + f.u[2] * u + f.out[2] * depth);
const outW = [front.out[0] * c + front.out[2] * s, 0, -front.out[0] * s + front.out[2] * c];
const identity = { structureId: IDX, massClass: 'house', cx: placement.x, cz: placement.z, hw: H.anatomy.w / 2, hd: H.anatomy.d / 2, yaw: placement.yaw,
  baseY: placement.y, topY: placement.y + H.anatomy.h };
const stageEvent = (stage, previous, extra = {}) => {
  const [x, y, z] = facePoint(front, 0.6, 1.5);
  return { ...identity, stage, previous, cause: 'blast', munition: 'he', x, y, z, dirX: -outW[0], dirZ: -outW[2], points: 40, integrity: 0.4, ...extra };
};

// ---- sections on: the cascade drives the fracture ------------------------------------------------------------------
function sectionsRun() {
  const r = rig();
  const seam = H.seam();
  r.stages.stage(stageEvent('damaged', 'intact', { sections: true }), seam);
  r.step(1);
  // a hole the sim opened: the wall breaks there, no kit hole in the mask
  const [hx, hy, hz] = facePoint(front, -1.2, 1.6);
  r.stages.breach({ ...identity, section: fi, sectionKind: 'wall', y0: placement.y, y1: placement.y + st0.y1, hole: 0, x: hx, y: hy, z: hz,
    nx: outW[0], ny: 0, nz: outW[2], radiusM: 0.6, munition: 'he', sectionDown: false }, seam);
  r.step(0.6);
  const holes = r.mask.holes(IDX);
  const faces = named(r, 'fx-fracture-face').length;
  // the front section falls (the ground storey keeps its stub: a metre over the base)
  const [fx, fy, fz] = facePoint(front, 0, (st0.y1 - st0.y0) / 2);
  r.stages.breach({ ...identity, section: fi, sectionKind: 'wall', y0: placement.y + st0.y0, y1: placement.y + st0.y1, hole: 255, x: fx, y: fy, z: fz,
    nx: outW[0], ny: 0, nz: outW[2], radiusM: 0, munition: 'he', sectionDown: true }, seam);
  r.step(0.5);
  const thrown = r.fx.stats().bodies;
  r.step(8);
  const panel = resting(r).map(boxOf);
  // the stub stands as the face's own cells (its lowest metre)
  const stub = named(r, 'fx-fracture-face').map(boxOf).filter((b) => b.min.y < GROUND + 0.5);
  // the top storey's faces fall (the sim brings the roof down once three have)
  for (let k = 0; k < st1.faces.length; k++) {
    const f = st1.faces[k];
    const [px, py, pz] = facePoint(f, 0, (st1.y1 - st1.y0) / 2);
    const o = [f.out[0] * c + f.out[2] * s, -f.out[0] * s + f.out[2] * c];
    r.stages.breach({ ...identity, section: 4 + k, sectionKind: 'wall', y0: placement.y + st1.y0, y1: placement.y + st1.y1, hole: 255, x: px, y: py, z: pz,
      nx: o[0], ny: 0, nz: o[1], radiusM: 0, munition: 'he', sectionDown: true }, seam);
    r.step(0.4);
  }
  r.step(4);
  // the roof's section falls: its slabs come down onto the upper floor, which holds them until its storey drops
  const roofAt = toWorld(0, H.anatomy.roof.eaveY + 0.5, 0);
  r.stages.breach({ ...identity, section: H.anatomy.storeys.length * 4, sectionKind: 'roof', y0: placement.y + H.anatomy.roof.eaveY,
    y1: placement.y + H.anatomy.roof.ridgeY, hole: 255, x: roofAt[0], y: roofAt[1], z: roofAt[2], nx: 0, ny: 1, nz: 0, radiusM: 0, munition: 'he',
    sectionDown: true }, seam);
  r.step(0.3);
  const roofPieces = named(r, 'fx-collapse-roof').length;
  r.step(8);
  const onFloor = named(r, 'fx-collapse-roof').map(boxOf);
  // the upper storey drops: its floor lets go of what lay on it
  r.fx.breach({ ...identity, section: 4, sectionKind: 'wall', y0: placement.y + st1.y0, y1: placement.y + st1.y1, hole: 255, x: fx, y: fy + 3, z: fz,
    nx: 0, ny: 0, nz: 1, radiusM: 0, munition: 'he', sectionDown: true, storeyDown: true });
  r.step(8);
  // (by now its slabs lay still and were baked into the heap: one mesh)
  const down = [...named(r, 'fx-collapse-roof'), ...named(r, 'fx-collapse-baked')].map(boxOf);
  // the final collapse (after the cascade): the redrawn faces go with the building, the kit's remnant stands
  r.stages.stage(stageEvent('collapsed', 'breached', { sections: true }), seam);
  // (destruction-slabs 227 round 5: verdant #8's upper storey, drawn by the fracture, vanished in one frame at the collapse while
  // the walls round it crumbled for four seconds) the faces stay drawn as the mask's own stage runs (its tag on every vertex:
  // the collapse carries them down and folds them with the walls), and go once it has
  const facesAtEvent = r.group.children.filter((m) => m.userData.structureFractureFace);
  const tag = STAGE_RUN_TAG + seam.structureIdx + 1;
  const carried = facesAtEvent.every((m) => m.geometry.userData.stageTag === tag && m.geometry.getAttribute('aDamage')?.array.every((v) => v === tag));
  r.step(7);
  const facesAfter = named(r, 'fx-collapse-roof').length >= 0 ? r.group.children.filter((m) => m.userData.structureFractureFace).length : -1;
  const digest = resting(r).map((m) => Array.from(m.matrix.elements, (v) => v.toFixed(3)).join(',')).join('|');
  const stats = r.fx.stats();
  r.stages.reset(); r.fx.reset(); r.mask.reset(); r.debris.reset();
  return { holes, faces, thrown, panel, stub, roofPieces, onFloor, down, facesAtEvent: facesAtEvent.length, carried, facesAfter, digest, stats, left: r.group.children.length };
}
const before = H.snapshot();
const A = sectionsRun();
assert.equal(A.holes, 0, 'sections on: the sim\'s hole breaks the wall itself (no kit hole in the mask)');
assert.ok(A.faces >= 1, `sections on: the struck face is drawn as its cells (${A.faces} meshes)`);
assert.ok(A.thrown >= 4, `the fallen section comes down as bodies (${A.thrown} in the pool)`);
assert.ok(A.stub.length >= 1, 'its stub stands as the face\'s own cells');
for (const b of A.panel) {
  assert.ok(b.min.y < GROUND + 1.3, `a piece of the section lies on the ground or the stub, not in the air (its foot ${(b.min.y - GROUND).toFixed(2)} m over the ground)`);
  assert.ok(b.min.y > GROUND - 0.4, `and not sunk in it (${(b.min.y - GROUND).toFixed(2)} m)`);
}
assert.ok(A.roofPieces >= 2, `the roof's section comes down as its slabs (${A.roofPieces} meshes)`);
const floorY = GROUND + st1.y0;
// (destruction-slabs 227 round 3: the chimney the roof left standing over the eaves comes down on the pile once nothing holds
// it — structureHanging.ts — and a slab under it lies on it, a little over the floor)
for (const b of A.onFloor) assert.ok(b.min.y < floorY + 1.5, `a roof slab lies on the upper floor or under it, never at the eaves (${(b.min.y - GROUND).toFixed(2)} m)`);
// (its slabs fall into the top storey: some rest on its floor, some slide off it over the fallen face to the ground)
assert.ok(A.onFloor.some((b) => b.min.y < floorY + 0.3 && b.max.y > floorY - 0.1), 'the upper floor holds slabs while its storey stands');
assert.ok(A.down.length >= 1, 'its slabs are still there, lying or baked');
const eaveWorld = GROUND + H.anatomy.roof.eaveY;
// (baked, a heap is one mesh a material: a piece stacked on others lies over the ground by their height)
assert.ok(Math.min(...A.down.map((b) => b.min.y)) < GROUND + 0.3, 'what fell lies on the ground');
for (const b of A.down) {
  assert.ok(b.min.y < GROUND + 2.0, `its storey dropped, nothing of it hovers (its lowest ${(b.min.y - GROUND).toFixed(2)} m over the ground)`);
  assert.ok(b.max.y < eaveWorld - 0.5, `it came down from the eaves (its top ${(b.max.y - GROUND).toFixed(2)} m, the eaves ${(eaveWorld - GROUND).toFixed(2)} m)`);
}
assert.ok(A.facesAtEvent > 0 && A.carried, `the final collapse's redrawn faces fall with the mask (${A.facesAtEvent} faces, its stage-run tag on each)`);
assert.equal(A.facesAfter, 0, 'and go once it has folded them (the kit\'s remnant stands)');
H.snapshot().forEach((arr, i) => assert.deepEqual(arr, before[i], `the reset stands bucket ${i} up byte for byte`));
const B = sectionsRun();
assert.equal(B.digest, A.digest, 'the same cascade twice lays the same poses');
assert.equal(B.left, A.left, 'and leaves the same');

// ---- a storey's last wall (waste-292): its cells are cut over the updates, not at the event, and the storey drops from the
// event's instant once they stand; a new event on the building starts the drop at once -------------------------------
{
  const sectionAt = (k, storeyDown) => {
    const f = st1.faces[k], [x, y, z] = facePoint(f, 0, (st1.y1 - st1.y0) / 2);
    return { ...identity, section: 4 + k, sectionKind: 'wall', y0: placement.y + st1.y0, y1: placement.y + st1.y1, hole: 255, x, y, z,
      nx: f.out[0] * c + f.out[2] * s, ny: 0, nz: -f.out[0] * s + f.out[2] * c, radiusM: 0, munition: 'he', sectionDown: true, storeyDown };
  };
  const drop = (interrupted) => {
    const r = rig(), seam = H.seam(), last = st1.faces.length - 1;
    r.stages.stage(stageEvent('damaged', 'intact', { sections: true }), seam);
    for (let k = 0; k < last; k++) { r.stages.breach(sectionAt(k, false), seam); r.step(0.5); }
    r.step(2);
    const drawn = () => named(r, 'fx-fracture-face').length, stood = drawn();
    const t0 = r.now, e = sectionAt(last, true);
    r.stages.breach(e, seam); r.fx.breach(e);
    const atEvent = drawn() - stood;
    // the highest corner over the band: what the drop carries down
    const top = () => Math.max(...H.snapshot().map((arr) => { let y = -Infinity; for (let i = 1; i < arr.length; i += 3) y = Math.max(y, arr[i]); return y; }));
    const topAt = top();
    let updates = 0, worst = 0;
    if (interrupted) r.stages.breach({ ...sectionAt(0, false), storeyDown: false }, seam);
    else {
      assert.equal(r.stages.stats().dropping, 1, 'the storey is about to drop');
      while (top() === topAt && updates < 60) { r.step(1 / 60); updates++; }
      for (let k = 0; k < 20; k++) { worst = Math.max(worst, Math.abs(topAt - top() - 0.5 * 9.81 * (r.now - t0) ** 2)); r.step(1 / 60); }
    }
    r.step(6);
    const end = H.snapshot(), dropping = r.stages.stats().dropping;
    r.stages.reset(); r.fx.reset(); r.mask.reset(); r.debris.reset();
    return { atEvent, updates, worst, end, dropping };
  };
  const live = drop(false), cut = drop(true);
  assert.equal(live.atEvent, 0, `no face is cut in the frame of the event (${live.atEvent} meshes drawn there)`);
  assert.ok(live.updates <= 12, `the drop starts within a fifth of a second (${live.updates} updates)`);
  assert.ok(live.worst < 0.002, `and is where gravity has it since the event (${(live.worst * 1000).toFixed(1)} mm off)`);
  assert.equal(live.dropping + cut.dropping, 0, 'both landed');
  live.end.forEach((arr, i) => assert.deepEqual(arr, cut.end[i], `a drop started by a new event ends the same (bucket ${i})`));
  H.snapshot().forEach((arr, i) => assert.deepEqual(arr, before[i], `the storey drop: the reset stands bucket ${i} up`));
  console.log(`fractureStages.selftest: a storey dropped ${live.updates} updates after its event, ${(live.worst * 1000).toFixed(2)} mm off its fall`);
}

// ---- the eaves of a roofless house (waste-292): what the roof carried is looked at once for walls that fall in one tick --
{
  const style = ARCHITECTURE_STYLES.find((st) => st.id === 'hessian');
  const own = { ...H.anatomy, enclosure: measureEnclosure(cottageParts(style), H.anatomy) };
  assert.ok(own.enclosure, 'the cottage has a drawn enclosure');
  // the same meshes, each read of their geometry counted (the look over the eaves reads it once a span)
  let reads = 0;
  const counted = new Map(H.meshes.map((mesh) => [mesh, Object.defineProperty(mesh.clone(), 'geometry', { get: () => { reads++; return mesh.geometry; } })]));
  const spans = H.spans.map((span) => ({ ...span, mesh: counted.get(span.mesh) }));
  const seam = createStructureDamageSeam(IDX, 'cottage', 'hessian', own, spans);
  const r = rig();
  r.stages.stage(stageEvent('damaged', 'intact', { sections: true }), seam);
  const roof = own.roof;
  r.stages.breach({ ...identity, section: roof.section, sectionKind: 'roof', y0: placement.y + roof.eaveY, y1: placement.y + roof.ridgeY, hole: 255,
    x: placement.x, y: placement.y + roof.eaveY, z: placement.z, nx: 0, ny: 1, nz: 0, radiusM: 0, munition: 'he', sectionDown: true, storeyDown: false }, seam);
  r.step(4);
  const wall = (k) => {
    const f = st1.faces[k], [x, y, z] = facePoint(f, 0, (st1.y1 - st1.y0) / 2);
    return { ...identity, section: f.section, sectionKind: 'wall', y0: placement.y + st1.y0, y1: placement.y + st1.y1, hole: 255, x, y, z,
      nx: f.out[0] * c + f.out[2] * s, ny: 0, nz: -f.out[0] * s + f.out[2] * c, radiusM: 0, munition: 'he', sectionDown: true, storeyDown: false };
  };
  const looks = [0, 1, 2].map((k) => { reads = 0; r.stages.breach(wall(k), seam); return reads; });
  console.log(`fractureStages.selftest: ${looks.join(', ')} spans read for three walls down in one tick`);
  assert.ok(looks[0] > 0, 'the first wall down looks over the eaves again');
  assert.equal(looks[1] + looks[2], 0, 'the walls after it in the tick read nothing again');
  r.stages.reset(); r.fx.reset(); r.mask.reset(); r.debris.reset();
  H.snapshot().forEach((arr, i) => assert.deepEqual(arr, before[i], `the eaves: the reset stands bucket ${i} up`));
}

// ---- sections off: rounds break the walls, the collapse brings the house down as its own pieces ----------------------
{
  const r = rig();
  const seam = H.seam();
  r.stages.stage(stageEvent('damaged', 'intact'), seam);
  for (const [u, v] of [[-1.5, 1.4], [1.6, 2.2], [0, 1.0]]) {
    const [x, y, z] = facePoint(front, u, v);
    r.stages.strike(IDX, seam, x, y, z, -outW[0], -outW[2], 'he', 2.9, 125);
    r.step(0.5);
  }
  assert.equal(r.mask.holes(IDX), 0, 'sections off: a round breaks the wall itself (no kit hole)');
  assert.ok(named(r, 'fx-fracture-face').length >= 1, 'the struck face is drawn as its cells');
  r.step(3);
  r.stages.stage(stageEvent('collapsed', 'breached'), seam);
  r.step(0.6);
  assert.ok(r.fx.took(IDX), 'the collapse is taken as bodies');
  assert.equal(named(r, 'fx-fracture-face').length, 0, 'its redrawn faces were cut with it');
  r.step(14);
  const pieces = r.group.children.filter((m) => m.isMesh && m.name.startsWith('fx-collapse-') && !m.name.startsWith('fx-collapse-remnant'));
  assert.ok(pieces.length >= 3, `its pieces lie where they fell (${pieces.length} meshes)`);
  for (const m of pieces) {
    const b = boxOf(m);
    assert.ok(b.min.y < GROUND + 1.6, `${m.name}: on the ground or the heap, not in the air (${(b.min.y - GROUND).toFixed(2)} m)`);
  }
  r.stages.reset(); r.fx.reset(); r.mask.reset(); r.debris.reset();
  H.snapshot().forEach((arr, i) => assert.deepEqual(arr, before[i], `sections off: the reset stands bucket ${i} up`));
}

// ---- the phone (round 4; the round-3 critics: "phones get none of the round-3 hanging fix"): the kit draws every break,
// the stages' hanging sweep alone runs — what the kit's hides leave without what held it comes down ----------------------
let phoneDropped = 0;
{
  const r = rig(() => GROUND, [], true);
  const seam = H.seam();
  const tag = STAGE_RUN_TAG + IDX + 1;
  r.stages.stage(stageEvent('damaged', 'intact', { sections: true }), seam);
  r.step(1);
  const [hx, hy, hz] = facePoint(front, -1.2, 1.6);
  r.stages.breach({ ...identity, section: fi, sectionKind: 'wall', y0: placement.y, y1: placement.y + st0.y1, hole: 0, x: hx, y: hy, z: hz,
    nx: outW[0], ny: 0, nz: outW[2], radiusM: 0.6, munition: 'he', sectionDown: false }, seam);
  r.step(0.6);
  assert.ok(r.mask.holes(IDX) >= 1, 'the phone: a hole the sim opened is the kit\'s hole in the mask');
  assert.equal(r.group.children.filter((m) => m.userData.structureFractureFace).length, 0, 'the phone: no wall is redrawn as cells');
  const wallEvent = (k) => {
    const f = st1.faces[k];
    const [px, py, pz] = facePoint(f, 0, (st1.y1 - st1.y0) / 2);
    const o = [f.out[0] * c + f.out[2] * s, -f.out[0] * s + f.out[2] * c];
    return { ...identity, section: 4 + k, sectionKind: 'wall', y0: placement.y + st1.y0, y1: placement.y + st1.y1, hole: 255, x: px, y: py, z: pz,
      nx: o[0], ny: 0, nz: o[1], radiusM: 0, munition: 'he', sectionDown: true };
  };
  for (let k = 0; k < st1.faces.length; k++) { r.stages.breach(wallEvent(k), seam); r.step(0.4); }
  assert.equal(r.fx.stats().fracture, 0, 'the phone: a fallen section throws no fracture body (the kit\'s pieces)');
  const roofAt = toWorld(0, H.anatomy.roof.eaveY + 0.5, 0);
  r.stages.breach({ ...identity, section: H.anatomy.storeys.length * 4, sectionKind: 'roof', y0: placement.y + H.anatomy.roof.eaveY,
    y1: placement.y + H.anatomy.roof.ridgeY, hole: 255, x: roofAt[0], y: roofAt[1], z: roofAt[2], nx: 0, ny: 1, nz: 0, radiusM: 0, munition: 'he',
    sectionDown: true }, seam);
  r.step(0.3);
  assert.equal(named(r, 'fx-collapse-roof').length, 0, 'the phone: the roof\'s fall is the kit\'s (no slabs as bodies)');
  assert.ok(r.fx.hangingPending(), 'the roof\'s fall asks for a sweep');
  const settle = () => { let waited = 0; while (r.fx.hangingPending() && waited < 30) { r.step(0.5); waited += 0.5; } return waited; };
  const waited = settle();
  assert.ok(!r.fx.hangingPending(), `the sweep is done (${waited} s)`);
  // what it left stands on something (a fresh sweep of the same state and the same holders takes nothing more): the
  // chimney's head over the ridge stands on the kit's roof frame (its rafters, standing where the covering was)
  const fresh = () => {
    const all = r.debris.standingRuns(tag);
    return createHangingSweep({ originalOf: (span) => before[H.meshes.indexOf(span.mesh)].slice(span.first * 3, (span.first + span.count) * 3),
      groundAt: () => GROUND }).sweep(seam, { faces: [], runs: all.filter((m) => m.userData.room !== true), rooms: all.filter((m) => m.userData.room === true) });
  };
  const left = fresh();
  assert.ok(!left.groups.length && !left.runs.length && !left.rooms.length, `the phone's sweep left nothing hanging (${left.groups.length} parts, ${left.runs.length} run pieces)`);
  // the roof frame gone (its runs let go), the next change asks for a sweep: the chimney's head, held by nothing now, comes down
  const roofSection = H.anatomy.storeys.length * 4;
  let frameRuns = 0;
  for (const m of r.debris.standingRuns(tag)) if (m.userData.runOwner?.section === roofSection) { r.debris.dropRun(m); frameRuns++; }
  assert.ok(frameRuns >= 1, 'the roof\'s fall laid its frame');
  r.stages.breach(wallEvent(0), seam);
  settle();
  r.step(6);
  const dropped = named(r, 'fx-landmark-piece-');
  phoneDropped = dropped.length;
  assert.ok(dropped.length >= 1, `the chimney's head, held by nothing, comes down (${dropped.length} pieces)`);
  for (const m of dropped) {
    const b = boxOf(m);
    assert.ok(b.min.y < GROUND + st1.y0 + 1.5, `${m.name}: down on the floor or the ground, not in the air (${(b.min.y - GROUND).toFixed(2)} m)`);
  }
  const after = fresh();
  assert.ok(!after.groups.length, `and nothing of it is left in the air (${after.groups.length} parts)`);
  r.stages.stage(stageEvent('collapsed', 'breached', { sections: true }), seam);
  r.step(2);
  assert.ok(!r.fx.took(IDX) && !r.fx.hangingPending(), 'the phone: the collapse is the mask\'s, and a fallen building is swept no more');
  r.stages.reset(); r.fx.reset(); r.mask.reset(); r.debris.reset();
  H.snapshot().forEach((arr, i) => assert.deepEqual(arr, before[i], `the phone: the reset stands bucket ${i} up`));
}

// ---- a lift bridge's named pieces (the E12 contract) -----------------------------------------------------------------
{
  const BI = 9;
  const bridge = { x: -158, y: 0, z: 265, yaw: 0.2 };
  const bc = Math.cos(bridge.yaw), bs = Math.sin(bridge.yaw);
  const W = (bx, by, bz) => [bridge.x + bx * bc + bz * bs, bridge.y + by, bridge.z - bx * bs + bz * bc];
  // the channel: the bed 2.5 m under the banks across the lift span (|z| < 6.5 in the bridge's frame)
  const ground = (x, z) => { const bz = (x - bridge.x) * bs + (z - bridge.z) * bc; return Math.abs(bz) < 6.5 ? bridge.y - 2.5 : bridge.y; };
  const deckY = 1.5;
  const boxes = [];
  const box = (piece, bucket, x0, y0, z0, x1, y1, z1) => boxes.push({ piece, bucket, g: new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0).translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2) });
  for (const [n, z0, z1] of [['deck-0', -6, -0.02], ['deck-1', 0.02, 6]]) {
    box(n, 'structureWood', -2.75, deckY - 0.5, z0, 2.75, deckY, z1);
    box(n, 'structureWood', -2.75, deckY, z0, -2.6, deckY + 1.05, z1);
    box(n, 'structureWood', 2.6, deckY, z0, 2.75, deckY + 1.05, z1);
  }
  for (const [n, zs] of [['counterweight-0', -1], ['counterweight-1', 1]]) box(n, 'structureWood', -3.2, 6.8, zs * 11.6, 3.2, 7.3, zs * 12.1);
  for (const [i, zs] of [[0, -1], [1, 1]]) for (let k = 0; k < 4; k++) box(`barrier-arm-${i}-${k}`, 'structureWood', zs * 3.3 - 0.06, deckY + 1.15 + k * 1.1, zs * 15 - 0.06, zs * 3.3 + 0.06, deckY + 2.25 + k * 1.1, zs * 15 + 0.06);
  // the rest of it: the piers and the approaches (no piece of the bodies')
  box(null, 'stone', -3.6, -3, -7.5, 3.6, deckY - 0.5, -6.05); box(null, 'stone', -3.6, -3, 6.05, 3.6, deckY - 0.5, 7.5);
  const pos = [], ranges = [];
  for (const b of boxes) {
    const g = b.g.toNonIndexed(), p = g.getAttribute('position');
    ranges.push([pos.length / 3, p.count, b.piece, b.bucket]);
    for (let i = 0; i < p.count; i++) pos.push(...W(p.getX(i), p.getY(i), p.getZ(i)));
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geometry.computeVertexNormals();
  const mesh = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ name: 'structureWood' }));
  const spans = ranges.map(([first, count, piece, bucket]) => ({ mesh, geometryId: null, instanceId: null, position: geometry.getAttribute('position'),
    bucket, partClass: 'wall', first, count, piece }));
  const bridgeBefore = Float32Array.from(geometry.getAttribute('position').array);
  const anatomy = { structureIdx: BI, kit: 'liftBridge', massClass: 'landmark', seed: 77, placement: bridge, w: 7, d: 32, h: 9, storeys: [], roof: null,
    chimneys: [], plinth: null, interior: { color: [0.02, 0.02, 0.02], open: false }, rubble: [], remnant: { stubHeightM: 0, corners: false, chimneys: false } };
  const seam = { structureIdx: BI, builder: 'liftBridge', style: null, anatomy, spans, touchShadows() {} };
  // its records: the lift span's deck (no longer holding the leaves once they go) and the approaches (they hold)
  const obb = (x0, y0, z0, x1, y1, z1) => {
    const [cx, , cz] = W((x0 + x1) / 2, 0, (z0 + z1) / 2), hw = (x1 - x0) / 2, hl = (z1 - z0) / 2;
    const ex = Math.abs(bc) * hw + Math.abs(bs) * hl, ez = Math.abs(bs) * hw + Math.abs(bc) * hl;
    return { min: [cx - ex, y0, cz - ez], max: [cx + ex, y1, cz + ez], shape2: { kind: 'obb', cx, cz, hw, hl, yaw: bridge.yaw, y0, y1 }, structureIdx: BI };
  };
  const records = [obb(-2.75, deckY - 1, -6, 2.75, deckY - 0.5, 6), obb(-2.75, deckY - 1, -16, 2.75, deckY, -7.5), obb(-2.75, deckY - 1, 7.5, 2.75, deckY, 16)];
  const r = rig(ground, records);
  const kept = [];
  const host = { o: { mask: r.mask, debris: r.debris, now: () => r.now }, keep: (span) => kept.push(span), dropRuns: () => false, clampPanel: () => false,
    finishFalls() {}, run() {}, worldMaterial: () => null, spanMaterials: () => new Map(), roomMaterialFor: (m) => m ?? new THREE.MeshStandardMaterial() };
  const hook = r.fx.attach(host);
  const lm = { ...identity, structureId: BI, massClass: 'landmark', cx: bridge.x, cz: bridge.z, hw: 3.5, hd: 16, yaw: bridge.yaw, baseY: -3, topY: 9,
    cause: 'blast', munition: 'he', x: bridge.x, y: deckY, z: bridge.z, dirX: 0, dirZ: 0, points: 40, integrity: 0.6 };
  const spanFlat = (name) => spans.filter((sp) => sp.piece?.startsWith(name)).every((sp) => {
    const a = sp.position.array;
    for (let i = sp.first; i < sp.first + sp.count; i++) if (a[i * 3] !== a[sp.first * 3] || a[i * 3 + 1] !== a[sp.first * 3 + 1]) return false;
    return true;
  });
  hook.stage({ ...lm, stage: 'damaged', previous: 'intact' }, seam);
  assert.ok(spanFlat('barrier-arm') && !spanFlat('deck') && !spanFlat('counterweight'), 'the damaged stage takes the barrier arms, the deck and the counterweights stand');
  r.step(6);
  hook.stage({ ...lm, stage: 'breached', previous: 'damaged' }, seam);
  assert.ok(spanFlat('deck') && spanFlat('counterweight'), 'the breach stage takes the leaves and the counterweights out of the buckets');
  r.step(10);
  const pieces = named(r, 'fx-landmark-piece-');
  assert.equal(pieces.length, 6, `two arms, two leaves, two counterweights as bodies (${pieces.length})`);
  const localOf = (b) => { const cx = (b.min.x + b.max.x) / 2, cz = (b.min.z + b.max.z) / 2;
    return [(cx - bridge.x) * bc - (cz - bridge.z) * bs, (cx - bridge.x) * bs + (cz - bridge.z) * bc]; };
  const local = (b) => localOf(b)[1];
  for (const m of pieces) {
    const b = boxOf(m), [bx, bz] = localOf(b);
    // under it: the bed in the channel, an approach's boards over |x| ≤ 2.75 past the piers, else the bank
    const ground0 = Math.abs(bz) < 6.5 ? bridge.y - 2.5 : bridge.y;
    const deck = Math.abs(bz) >= 7.5 && Math.abs(bz) <= 16 && Math.abs(bx) <= 2.75 ? deckY : -Infinity;
    const ok = Math.abs(b.min.y - ground0) < 0.45 || Math.abs(b.min.y - deck) < 0.45;
    assert.ok(ok, `${m.name} rests on what is under it (its foot ${b.min.y.toFixed(2)}, the ground ${ground0}, x ${bx.toFixed(1)} z ${bz.toFixed(1)})`);
    assert.ok(b.max.y - b.min.y < 3, `${m.name} lies down (${(b.max.y - b.min.y).toFixed(2)} m tall)`);
  }
  const leaves = pieces.filter((m) => Math.abs(local(boxOf(m))) < 6.5);
  assert.equal(leaves.length, 2, 'the two leaves lie in the channel, on its bed under the water');
  assert.ok(r.fx.stats().landmark >= 6, 'counted as the fracture\'s landmark bodies');
  r.fx.reset();
  for (const sp of kept) sp.position.array.set(bridgeBefore.subarray(sp.first * 3, (sp.first + sp.count) * 3), sp.first * 3);
  assert.equal(named(r, 'fx-landmark-piece-').length, 0, 'the reset takes the pieces away');
}

// ---- (shader-key-mask-279-fb; inherited from 278) the warm's casters each draw their shadow through a depth material of
// their own: three's shared one re-resolves its program only on some state changes (not a draw's normals or the map it
// copies), so a caster drawn through it took the program the draw before had left, and a flying body linked the one with
// normals and no map at a battle's first collapse (tools/destruction-first-use.browser.selftest.mjs)
{
  const r = rig();
  const plain = new THREE.MeshStandardMaterial({ name: 'plaster' });
  const mapped = new THREE.MeshStandardMaterial({ name: 'stone', map: new THREE.Texture() });
  const uvGeometry = () => { const g = new THREE.BufferGeometry(); g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(6), 2)); return g; };
  const surfaces = [{ material: plain, geometry: uvGeometry() }, { material: mapped, geometry: uvGeometry() }];
  const casters = () => r.group.children.filter((mesh) => mesh.name === 'fx-fracture-warm');
  assert.ok(r.fx.warm({ x: 1, y: 2, z: 3 }, surfaces) >= 2, 'the warm lays a caster a surface material');
  const first = casters();
  for (const mesh of first) {
    assert.ok(mesh.castShadow && mesh.geometry.getAttribute('normal'), 'a caster with normals, as a body');
    assert.ok(mesh.customDepthMaterial?.isMeshDepthMaterial, `${mesh.material.name}: its own depth material`);
    assert.equal(mesh.customDepthMaterial.depthPacking, THREE.RGBADepthPacking, 'at the packing every shadow draw takes');
  }
  // uuids, never the materials: a failed equality assert on a material dumps and diffs both (object3d-assert-lint)
  const depthOf = (material) => first.find((mesh) => mesh.material === material)?.customDepthMaterial?.uuid;
  assert.ok(depthOf(plain) && depthOf(mapped), 'each surface material\'s caster names its depth material');
  assert.notEqual(depthOf(plain), depthOf(mapped),
    'one depth material a surface material: each resolves the program its own map asks for');
  let disposed = 0;
  for (const mesh of first) mesh.customDepthMaterial.addEventListener('dispose', () => { disposed += 1; });
  r.fx.clearWarm();
  assert.equal(casters().length, 0, 'clearWarm takes the casters away');
  r.fx.warm({ x: 1, y: 2, z: 3 }, surfaces);
  assert.equal(casters().find((mesh) => mesh.material === plain)?.customDepthMaterial?.uuid, depthOf(plain), 'a later warm keeps the same one');
  r.fx.reset();
  assert.equal(casters().length, 0, 'the reset takes them away');
  assert.equal(disposed, 0, 'and never disposes their depth materials (a release would drop the program a body needs)');
}

// (ruinspires-gpu-step-281) with batches, the warm's twins leave their batches at clearWarm itself, not at the next update:
// a batch kept drawing them until its sync, in every isolated warm render between (the fx root holds lights: never hidden)
{
  const r = rig(undefined, [], false, true);
  const plain = new THREE.MeshStandardMaterial({ name: 'plaster' });
  const g = () => { const x = new THREE.BufferGeometry(); x.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(6), 2)); return x; };
  const batchesUnder = () => [...r.group.children, ...r.settled.children].filter((x) => x.isBatchedMesh);
  r.fx.warm({ x: 1, y: 2, z: 3 }, [{ material: plain, geometry: g(), depth: new THREE.MeshDepthMaterial() }]);
  assert.ok(batchesUnder().length >= 1, `the warm's twins draw through batches: ${batchesUnder().length}`);
  r.fx.clearWarm();
  assert.equal(batchesUnder().length, 0, 'clearWarm alone (no update) leaves no batch drawing the warm');
  assert.deepEqual([r.bodyBatch.audit().problems, r.settledBatch.audit().problems], [[], []], 'both batch sets in step after the clear');
}

// (roster-growth-279) the fracture's reset resets its hanging sweep (nothing did: the sweep's builds and its floors' memo
// kept the last structure, and its world, through the Garage)
{
  const { readFileSync } = await import('node:fs');
  const src = readFileSync(new URL('./fractureStages.ts', import.meta.url), 'utf8');
  const resetBody = /\n {4}reset\(\) \{([\s\S]*?)\n {4}\},/.exec(src)?.[1] ?? '';
  assert.match(resetBody, /hangingSweep\.reset\(\);/, 'the fracture\'s reset resets its hanging sweep');
  assert.doesNotMatch(resetBody.replace('hangingSweep.reset();', ''), /hangingSweep\.reset\(\);/, 'control: without the call the pin fails');
}

// ---- (ruinspires-gpu-step-279) the same collapse with its bodies and pieces drawn through batches -----------------------
// the batches change nothing the fracture does (every piece rests where it rested drawn as a mesh), every live body and
// piece is parked and drawn by an instance at its matrix at every step (the audit), and the reset empties them
let batchedShown = 0, settledShown = 0;
{
  const collapse = (batched) => {
    const r = rig(() => GROUND, [], false, batched);
    const seam = H.seam();
    r.stages.stage(stageEvent('damaged', 'intact'), seam);
    const audit = () => {
      if (!batched) return;
      const a = r.bodyBatch.audit(), b = r.settledBatch.audit();
      assert.deepEqual(a.problems, [], `the body batches in step at t ${r.now.toFixed(2)}`);
      assert.deepEqual(b.problems, [], `the settled batches in step at t ${r.now.toFixed(2)}`);
      batchedShown = Math.max(batchedShown, a.instances);
      settledShown = Math.max(settledShown, b.instances);
    };
    for (const [u, v] of [[-1.5, 1.4], [1.6, 2.2], [0, 1.0]]) {
      const [x, y, z] = facePoint(front, u, v);
      r.stages.strike(IDX, seam, x, y, z, -outW[0], -outW[2], 'he', 2.9, 125);
      for (let k = 0; k < 10; k++) { r.step(0.05); audit(); }
    }
    r.step(3);
    r.stages.stage(stageEvent('collapsed', 'breached'), seam);
    for (let k = 0; k < 40; k++) { r.step(0.1); audit(); }
    r.step(10);
    audit();
    const drawnAsMeshes = (m) => m.isMesh && !m.isBatchedMesh && (m.name.startsWith('fx-collapse-') || m.name.startsWith('fx-fracture-body')) && !m.name.startsWith('fx-collapse-baked');
    const meshes = r.group.children.filter(drawnAsMeshes);
    if (batched) for (const m of meshes) assert.equal(m.layers.mask, 1 << PARKED_LAYER, `${m.name}: parked, drawn by its batch`);
    const poses = r.group.children.filter((m) => m.isMesh && !m.isBatchedMesh && m.name.startsWith('fx-collapse-')).map((m) => [m.name, Array.from(m.matrix.elements)]);
    r.stages.reset(); r.fx.reset(); r.mask.reset(); r.debris.reset();
    if (batched) assert.equal([...r.group.children, ...r.settled.children].filter((m) => m.isBatchedMesh).length, 0, 'the reset leaves no batch');
    return poses;
  };
  const plain = collapse(false), batched = collapse(true);
  assert.ok(batchedShown >= 3, `the collapse drawn through batches (${batchedShown} instances at most)`);
  assert.ok(settledShown >= 1, `the struck faces drawn through the settled batches (${settledShown} instances at most)`);
  assert.deepEqual(batched, plain, 'drawn through batches, every piece rests where it rested drawn as a mesh');
  H.snapshot().forEach((arr, i) => assert.deepEqual(arr, before[i], `batched: the reset stands bucket ${i} up`));
}

console.log(`fractureStages.selftest: sections on — a sim hole broke the wall (${A.faces} faces drawn, no kit hole), the fallen section threw `
  + `${A.thrown} bodies that lie on the ground or the stub, the roof's ${A.roofPieces} slabs lay on the upper floor until its storey dropped; `
  + 'sections off — rounds broke the walls and the house came down as its own pieces; the same twice, the reset byte for byte; '
  + `the phone — the kit's holes and falls, its sweep alone left nothing hanging and brought down the chimney's head (${phoneDropped} piece${phoneDropped === 1 ? '' : 's'}) once its roof frame went; `
  + 'the lift bridge\'s arms, leaves and counterweights fell at their stages and lie on the bed and the approach; '
  + 'the warm\'s casters each draw through a depth material of their own; '
  + `the same collapse through batches (${batchedShown} body and piece instances, ${settledShown} settled at most) in step every step, resting where it rested PASS`);
