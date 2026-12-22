// occlusion-cull-287 (2026-12-21): the colour pass's view gate (viewGate.ts, terrainSkyline.ts, colourPassGate.ts).
//   - the skyline never claims ground higher than any triangle a chunk draws, at each LOD, across chunk borders and after
//     a crater lowers a chunk in place: on random relief, every "hidden" cylinder is hidden to a dense fan of real sight
//     lines cast against the drawn triangles; and it does find hidden ones (a ridge) and never one that shows;
//   - broken on purpose (the ground read 6 m higher) the same check fails, so it can see a wrong answer;
//   - a pool is shortened to a triangle only when every instance is off the view, only between the shadow maps and the
//     pass's end, never when another mesh draws its geometry, and is whole the frame an instance enters or is written in;
//   - the player's own vehicle and a wreck in play always draw; a vehicle behind a ridge does not;
//   - what the gate hides is visible again before a shadow map draws and after a render that throws (when it opens at
//     all is mainFrameRuntime.selftest.mjs's).
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createTerrainSkyline } from './terrainSkyline.ts';
import { createViewGate } from './viewGate.ts';
import { routeShadowOnlyLayer } from './renderLayers.ts';

const SIDE = 3, SIZE = 128, HALF = SIDE * SIZE / 2;
/** A chunk geometry as terrain.ts lays it: (s + 1)^2 surface vertices row by row, then 4 s skirt vertices. */
function chunkGeometry(cx0, cz0, segs, height) {
  const n = segs + 1, pos = new Float32Array((n * n + 4 * segs) * 3);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const x = cx0 + i * SIZE / segs, z = cz0 + j * SIZE / segs;
    pos.set([x, height(x, z), z], (j * n + i) * 3);
  }
  for (let k = 0; k < 4 * segs; k++) pos.set([cx0, -100, cz0], (n * n + k) * 3);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geometry.userData.segs = segs;
  return geometry;
}
function terrain(height, lodAt = () => 96) {
  const parent = new THREE.Group(), chunks = [];
  for (let cz = 0; cz < SIDE; cz++) for (let cx = 0; cx < SIDE; cx++) {
    const cx0 = -HALF + cx * SIZE, cz0 = -HALF + cz * SIZE;
    const mesh = new THREE.Mesh(chunkGeometry(cx0, cz0, lodAt(cx, cz), height));
    parent.add(mesh);
    chunks.push({ mesh, cx0, cz0 });
  }
  return chunks;
}
/** The height the mounted triangles draw at x, z (the chunk index's a c b / b c d split). */
function drawnHeight(chunks, x, z) {
  const chunk = chunks.find((c) => x >= c.cx0 && x <= c.cx0 + SIZE && z >= c.cz0 && z <= c.cz0 + SIZE);
  if (!chunk) return -Infinity;
  const { geometry } = chunk.mesh, segs = geometry.userData.segs, y = geometry.attributes.position.array, n = segs + 1;
  const u = (x - chunk.cx0) * segs / SIZE, v = (z - chunk.cz0) * segs / SIZE;
  const i = Math.min(segs - 1, Math.floor(u)), j = Math.min(segs - 1, Math.floor(v)), fu = u - i, fv = v - j;
  const h = (a, b) => y[((j + b) * n + i + a) * 3 + 1];
  return fu + fv <= 1 ? h(0, 0) + (h(1, 0) - h(0, 0)) * fu + (h(0, 1) - h(0, 0)) * fv : h(1, 1) + (h(0, 1) - h(1, 1)) * (1 - fu) + (h(1, 0) - h(1, 1)) * (1 - fv);
}
const settle = (skyline) => { for (let i = 0; i < 40; i++) skyline.sync(); };
/** Whether any sight line of a dense fan from the eye reaches the cylinder over the drawn ground. */
function shows(chunks, eye, target, floor) {
  const dx = target.x - eye.x, dz = target.z - eye.z, d = Math.hypot(dx, dz), px = -dz / d, pz = dx / d;
  for (let a = -4; a <= 4; a++) for (const back of [-1, 0, 1]) for (const lift of [1, 0.75, 0.5, 0]) {
    const off = a / 4 * target.radius, along = back * Math.sqrt(Math.max(0, target.radius ** 2 - off ** 2));
    const x = target.x + px * off + dx / d * along, z = target.z + pz * off + dz / d * along, y = floor + (target.top - floor) * lift;
    let clear = true;
    for (let k = 1; k < 700 && clear; k++) {
      const t = k / 700;
      if (drawnHeight(chunks, eye.x + (x - eye.x) * t, eye.z + (z - eye.z) * t) > eye.y + (y - eye.y) * t) clear = false;
    }
    if (clear) return true;
  }
  return false;
}
let seed = 7;
const rnd = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };

// --- the skyline against the drawn triangles, over relief, LODs and a crater
function judge(liftM) {
  let hidden = 0, wrong = 0, asked = 0;
  for (let round = 0; round < 6; round++) {
    const waves = Array.from({ length: 5 }, () => [rnd() * 0.09 + 0.01, rnd() * 0.09 + 0.01, rnd() * 6.28, 2 + rnd() * 6]);
    const height = (x, z) => waves.reduce((s, [a, b, p, h]) => s + h * Math.sin(a * x + b * z + p), 0);
    const chunks = terrain(height, () => [96, 48, 24][Math.floor(rnd() * 3)]);
    const skyline = createTerrainSkyline(chunks, SIZE);
    settle(skyline);
    assert.equal(skyline.current, SIDE * SIDE, 'every chunk is read');
    if (round % 2) {
      const attribute = chunks[4].mesh.geometry.attributes.position;
      for (let i = 0; i < attribute.count; i++) if (Math.hypot(attribute.getX(i), attribute.getZ(i)) < 30) attribute.setY(i, attribute.getY(i) - 9);
      attribute.needsUpdate = true;
      settle(skyline);
    }
    for (let k = 0; k < 120; k++) {
      const at = () => (rnd() - 0.5) * (2 * HALF - 40);
      const eye = { x: at(), z: at() }, target = { x: at(), z: at(), radius: 3 + rnd() * 5 };
      eye.y = drawnHeight(chunks, eye.x, eye.z) + 2 + rnd() * 5;
      const floor = drawnHeight(chunks, target.x, target.z);
      target.top = floor + 2.5 + rnd() * 2;
      asked++;
      if (!skyline.hides(eye.x, eye.y, eye.z, target, liftM)) continue;
      hidden++;
      if (shows(chunks, eye, target, floor)) wrong++;
    }
  }
  return { hidden, wrong, asked };
}
const honest = judge(0);
assert.equal(honest.wrong, 0, `no cylinder a sight line reaches is hidden (${honest.wrong} of ${honest.hidden})`);
assert.ok(honest.hidden >= honest.asked * 0.1, `the skyline finds hidden ones (${honest.hidden} of ${honest.asked})`);
const broken = judge(6);
assert.ok(broken.wrong > 0, 'with the ground read 6 m too high the same check finds a visible one hidden');

// an unread neighbour hides nothing, and a chunk that is not drawn neither
{
  const ridge = (x) => (Math.abs(x) < 20 ? 30 : 0);
  const chunks = terrain(ridge), skyline = createTerrainSkyline(chunks, SIZE);
  const eye = [-150, 5, 0], target = { x: 150, z: 0, radius: 6, top: 4 };
  skyline.sync();
  assert.equal(skyline.hides(...eye, target), false, 'until the chunks round the ridge are read it hides nothing');
  settle(skyline);
  assert.equal(skyline.hides(...eye, target), true, 'the ridge hides it');
  assert.equal(skyline.hides(-150, 80, 0, target), false, 'seen from above it shows');
  assert.equal(skyline.hides(...eye, { ...target, top: 60 }), false, 'a top over the ridge shows');
  assert.equal(skyline.hides(...eye, { ...target, x: -120 }), false, 'before the ridge it shows');
  chunks[4].mesh.visible = false;
  skyline.sync();
  assert.equal(skyline.hides(...eye, target), false, 'a chunk that is not drawn hides nothing');
}

// --- the pools and the vehicles, through the colour pass
const scene = new THREE.Scene(), world = new THREE.Group(), props = new THREE.Group();
scene.add(world); world.add(props);
const pool = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial(), 3);
const place = (i, x, z) => { pool.setMatrixAt(i, new THREE.Matrix4().makeTranslation(x, 0, z)); pool.instanceMatrix.needsUpdate = true; };
place(0, 0, 40); place(1, 20, 60); place(2, -20, 60);
pool.name = 'destructible-crate';
const free = pool.clone(); free.name = 'utility-wires'; free.geometry = pool.geometry.clone();
const twinA = pool.clone(), twinB = pool.clone(); twinA.geometry = twinB.geometry = pool.geometry.clone();
props.add(pool, free, twinA, twinB);
const ridge = terrain((x) => (Math.abs(x) < 20 ? 30 : 0));
const gate = createViewGate([props], { chunks: ridge, chunkSize: SIZE });
const camera = new THREE.PerspectiveCamera(60, 1, 0.1, 1000);
const look = (x, y, z, tx, ty, tz) => { camera.position.set(x, y, z); camera.lookAt(tx, ty, tz); camera.updateMatrixWorld(); };
const tank = (x, extra) => {
  const root = new THREE.Group(); root.name = 'tank_x'; root.add(new THREE.Mesh(new THREE.BoxGeometry(3, 2.4, 7), new THREE.MeshBasicMaterial()));
  root.position.set(x, 1.2, 0); scene.add(root); root.updateMatrixWorld(true);
  return { visual: { root }, ...extra };
};
const far = tank(150, {}), mine = tank(150, { isPlayer: true }), wreck = tank(150, { combat: { destroyed: true } }), near = tank(-120, {});
const vehicles = [far, mine, wreck, near];
const whole = (mesh) => mesh.geometry.drawRange.count > 3;
let inShadows = null;
const plain = { shadowMap: { render() { inShadows = whole(pool); } } };
let listed = vehicles;
const pass = () => { gate.before(plain, camera, listed); const tanks = vehicles.map((v) => v.visual.root.visible); inShadows = null; plain.shadowMap.render([], scene, camera);
  const seen = { pool: whole(pool), free: whole(free), twin: whole(twinA), tanks }; assert.ok(inShadows, 'the shadow maps draw every pool whole');
  gate.after(); assert.ok(whole(pool) && pool.visible, 'and it is whole after the pass'); return seen; };

look(0, 2, 0, 0, 0, 100);
look(0, 2, 0, 0, 0, 100);
assert.equal(pass().pool, true, 'an instance in view draws the pool');
look(0, 2, 0, 0, 0, -100);
{
  const { pool: known, free: other, twin } = pass();
  assert.deepEqual([known, other, twin], [false, true, true], 'none in view: a pool of a known kind is shortened; any other, or one that shares its geometry, is not');
}
look(0, 2, 0, 0, 0, 100);
assert.equal(pass().pool, true, 'a cut back shows it in the same frame');
look(0, 2, 0, 0, 0, -100);
place(1, 0, -50);
assert.equal(pass().pool, true, 'an instance written into the view shows the same frame');
place(1, 20, 60);
assert.equal(pass().pool, false, 'moved away again it is shortened');
pool.setMatrixAt(0, new THREE.Matrix4().makeScale(0, 0, 0)); pool.instanceMatrix.needsUpdate = true;
look(0, 2, 10, 0, 0, -100);
assert.equal(pass().pool, false, 'an instance scaled away is no reason to draw');

look(-150, 5, 0, 150, 0, 0);
for (let i = 0; i < 40; i++) pass();
assert.deepEqual(pass().tanks, [false, true, true, true], 'behind the ridge only a live vehicle that is not the player\'s leaves');
far.visual.root.position.y = 90;
assert.deepEqual(pass().tanks, [true, true, true, true], 'lifted over the ridge it draws the same frame');
far.visual.root.position.y = 1.2;
far.visual.root.add(new THREE.Mesh(new THREE.BoxGeometry(1, 80, 1), new THREE.MeshBasicMaterial()));
far.visual.root.updateMatrixWorld(true);
for (let i = 0; i < 80; i++) pass();
assert.equal(pass().tanks[0], true, 'a fitting that stands over the ridge keeps it drawn');
far.visual.root.children.at(-1).removeFromParent();
for (let i = 0; i < 80; i++) pass();
far.visual.root.userData.viewKeep = true;
assert.equal(pass().tanks[0], true, 'a vehicle its owner marked keeps drawing');
delete far.visual.root.userData.viewKeep;
assert.equal(pass().tanks[0], false);
listed = null;
assert.deepEqual(pass().tanks, [true, true, true, true], 'without a vehicle list every vehicle draws');
listed = vehicles;

// --- the shadow router and the way out
let shadowSaw = null;
const shadowMap = { render: () => { shadowSaw = far.visual.root.visible; } };
const renderer = { shadowMap, renderBufferDirect() {} };
routeShadowOnlyLayer(renderer);
const routed = shadowMap.render;
gate.before(renderer, camera, vehicles);
assert.equal(far.visual.root.visible, false);
shadowMap.render([], scene, camera);
assert.equal(shadowSaw, true, 'the shadow maps see what the colour pass leaves out');
assert.equal(shadowMap.render, routed, 'and the router\'s own render is back');
gate.before(renderer, camera, vehicles);
gate.before(renderer, camera, vehicles);
gate.after(); // a render that threw before its shadow maps
assert.equal(far.visual.root.visible, true, 'a second gate before the release loses nothing');
assert.equal(shadowMap.render, routed);
gate.before(renderer, camera, vehicles);
const standIn = shadowMap.render;
shadowMap.render([], scene, camera);
shadowMap.render = standIn; // a probe that saved the render while the gate stood in it puts the stand-in back
for (let i = 0; i < 2; i++) {
  shadowSaw = null;
  gate.before(renderer, camera, vehicles);
  shadowMap.render([], scene, camera);
  assert.equal(shadowSaw, true, 'and the maps still draw, everything back');
  gate.after();
}
console.log(`view gate: ${honest.hidden} of ${honest.asked} random cylinders hidden, 0 wrongly; broken on purpose ${broken.wrong} wrong; the pools, the vehicles and the shadow router hold`);
