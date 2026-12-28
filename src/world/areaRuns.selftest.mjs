// props-cull-292 (2026-12-28): a merged props mesh draws only the areas a camera can see (areaRuns.ts, asked by the draw
// router in engine/renderLayers.ts).
//   - for random towns and random cameras (perspective, off-centre, a cascade's box) every piece that meets the view is
//     drawn, whole, in stretches that never overlap, and most of a town behind the camera is not;
//   - broken on purpose (the boxes shrunk) the same check fails, so it can see a missing piece;
//   - a caster behind the player still reaches the light's map: each camera asks for its own view;
//   - a toppling shaft and a falling roof stay inside their cell's box;
//   - every stretch is one of the renderer's own draws, so its counters hold the calls and the triangles;
//   - an unknown camera, a geometry another length than the record, a range or a group set by someone else: drawn whole;
//   - the draw range is back after every draw, a throwing one included.
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { AREA_GAP_TRIANGLES, AreaRuns, areaRunsOf, orderByArea, structureReaches } from './areaRuns.ts';
import { canTopple } from './toppleHinge.ts';
import { structureTopple } from '../fx/structureStages.ts';
import { routeZeroCountDraws } from '../engine/renderLayers.ts';

let seed = 1;
const rnd = () => { seed = (Math.imul(seed, 1103515245) + 12345) >>> 0; return seed / 4294967296; };
/** A house of 12 * n * n triangles, its number in the vertices' uv so a draw can be read back. */
function house(id, x, z, n = 9) {
  const h = 3 + rnd() * 9, g = new THREE.BoxGeometry(4 + rnd() * 10, h, 4 + rnd() * 10, n, n, n).toNonIndexed().rotateY(rnd() * 3).translate(x, h / 2, z);
  g.getAttribute('uv').array.fill(id);
  g.userData.structureIdx = id;
  return g;
}
const town = (count, side) => Array.from({ length: count }, (_, i) => house(i, (rnd() - 0.5) * side, (rnd() - 0.5) * side));
const merged = (pieces, reaches = structureReaches([pieces], () => false)) => {
  const list = orderByArea(pieces, reaches), mesh = new THREE.Mesh(mergeGeometries(list, false), new THREE.MeshBasicMaterial());
  mesh.areaRuns = areaRunsOf(list, reaches);
  return mesh;
};
/** A renderer that draws as three r185 does: the range cut to the geometry, counted, or nothing. */
function fakeRenderer() {
  const drawn = [], info = { render: { calls: 0, triangles: 0 } };
  const renderer = { info, drawn, failAt: -1, renderBufferDirect(camera, scene, geometry, material, object, group) {
    if (drawn.length === this.failAt) throw new Error('lost');
    const start = Math.max(0, geometry.drawRange.start, group?.start ?? 0);
    const end = Math.min(geometry.drawRange.start + geometry.drawRange.count, geometry.getAttribute('position').count, group ? group.start + group.count : Infinity);
    if (end - start < 0) return;
    info.render.calls++; info.render.triangles += (end - start) / 3; drawn.push([start, end]);
  } };
  routeZeroCountDraws(renderer);
  return renderer;
}
const scene = new THREE.Scene();
const draw = (mesh, camera, pass = scene, renderer = fakeRenderer()) => {
  renderer.renderBufferDirect(camera, pass, mesh.geometry, mesh.material, mesh, null);
  const { drawRange } = mesh.geometry;
  assert.deepEqual([drawRange.start, drawRange.count], [0, Infinity], 'the range is back');
  return renderer;
};
const frustumOf = (camera) => new THREE.Frustum().setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
const posed = (camera, eye, at) => { camera.position.set(...eye); camera.lookAt(...at); camera.updateMatrixWorld(true); return camera; };
const cameras = () => {
  const eye = [(rnd() - 0.5) * 800, 2 + rnd() * 60, (rnd() - 0.5) * 800], at = [(rnd() - 0.5) * 800, 0, (rnd() - 0.5) * 800];
  const player = posed(new THREE.PerspectiveCamera(8 + rnd() * 60, 1.78, 0.1, 2000), eye, at);
  player.setViewOffset(1920, 1080, rnd() - 0.5, rnd() - 0.5, 1920, 1080); // the temporal pass's jitter
  const r = 20 + rnd() * 150, sun = posed(new THREE.OrthographicCamera(-r, r, r, -r, 1, 900), [at[0] + 200, 300, at[2] + 100], at);
  return [player, sun];
};
/** The pieces the view meets that no stretch holds whole. */
function missing(mesh, pieces, camera, stretches) {
  const view = frustumOf(camera), ids = mesh.geometry.getAttribute('uv');
  const held = new Map();
  for (const [start, end] of stretches) for (let i = start; i < end; i++) held.set(ids.getX(i), (held.get(ids.getX(i)) ?? 0) + 1);
  return pieces.filter((piece, id) => view.intersectsBox(piece.boundingBox) && held.get(id) !== piece.getAttribute('position').count).length;
}

let asked = 0, whole = 0, drew = 0, calls = 0;
const towns = [town(120, 900), town(60, 500), town(200, 1000)];
for (const pieces of towns) {
  const mesh = merged(pieces), total = mesh.geometry.getAttribute('position').count;
  assert.ok(mesh.areaRuns instanceof AreaRuns && mesh.areaRuns.vertices === total);
  for (let k = 0; k < 60; k++) for (const camera of cameras()) {
    const { drawn, info } = draw(mesh, camera);
    let last = -1;
    for (const [start, end] of drawn) {
      assert.ok(start % 3 === 0 && end % 3 === 0 && end > start, 'whole triangles');
      if (last >= 0) assert.ok(start - last > AREA_GAP_TRIANGLES * 3, 'a stretch is skipped only for more triangles than a call is worth');
      last = end;
    }
    assert.equal(info.render.calls, drawn.length); assert.equal(info.render.triangles, drawn.reduce((n, [a, b]) => n + (b - a) / 3, 0), 'the counters hold every stretch');
    assert.equal(missing(mesh, pieces, camera, drawn), 0, 'nothing in view is left out');
    asked++; whole += total / 3; drew += info.render.triangles; calls += drawn.length;
  }
}
assert.ok(drew < 0.5 * whole, `most of a town out of view is not drawn (${(drew / whole * 100).toFixed(0)} %)`);
assert.ok(calls / asked < 6, `for ${(calls / asked).toFixed(1)} calls a draw`);

// broken on purpose: boxes 12 m short on every side
{
  const pieces = towns[0], mesh = merged(pieces), { boxes, ends } = mesh.areaRuns;
  mesh.areaRuns = new AreaRuns(boxes.map((v, i) => (i % 6 < 3 ? v + 12 : v - 12)), ends);
  let lost = 0;
  for (let k = 0; k < 60; k++) for (const camera of cameras()) lost += missing(mesh, pieces, camera, draw(mesh, camera).drawn);
  assert.ok(lost > 0, 'the check sees a piece left out');
}

// each camera its own view: a house behind the player, in the light's box
{
  const pieces = [house(0, 0, -60, 30), house(1, 0, 60, 30)], mesh = merged(pieces), renderer = fakeRenderer();
  const player = posed(new THREE.PerspectiveCamera(50, 1.78, 0.1, 1000), [0, 3, 0], [0, 3, 100]);
  const sun = posed(new THREE.OrthographicCamera(-120, 120, 120, -120, 1, 900), [50, 300, 0], [0, 0, 0]);
  draw(mesh, player, scene, renderer); const seen = renderer.info.render.triangles;
  draw(mesh, sun, null, renderer);
  assert.equal(seen, pieces[1].getAttribute('position').count / 3, 'the player\'s draw holds the house before it alone');
  assert.equal(renderer.info.render.triangles - seen, mesh.areaRuns.vertices / 3, 'the shadow map holds both');
  const away = posed(player.clone(), [0, 3, 200], [0, 3, 400]);
  assert.equal(draw(mesh, away).info.render.triangles, 1, 'none in view: one triangle in the colour pass');
  assert.equal(draw(mesh, away, null).info.render.calls, 0, 'and none in a shadow map');
  const fresh = merged(pieces);
  assert.deepEqual([draw(fresh, away, null).info.render.triangles, draw(fresh, away, null).info.render.calls], [1, 0], 'but for the mesh\'s first: its depth program links there');
  // what the record does not answer for draws whole
  const total = mesh.areaRuns.vertices / 3, odd = new THREE.Camera(); odd.projectionMatrix.copy(player.projectionMatrix);
  for (const camera of [new THREE.ArrayCamera([player]), odd]) assert.equal(draw(mesh, camera).info.render.triangles, total, 'an unknown camera draws the whole mesh');
  const group = { start: 0, count: 300, materialIndex: 0 };
  renderer.renderBufferDirect(player, scene, mesh.geometry, mesh.material, mesh, group);
  assert.deepEqual(renderer.drawn.at(-1), [0, 300], 'a group draws as its owner set it');
  mesh.geometry.setDrawRange(0, 0);
  renderer.renderBufferDirect(player, scene, mesh.geometry, mesh.material, mesh, null);
  assert.deepEqual([renderer.drawn.at(-1), mesh.geometry.drawRange.count], [[0, 0], 0], 'so does a range someone else holds (the deployment warm\'s)');
  mesh.geometry.setDrawRange(0, Infinity);
  const other = new THREE.Mesh(pieces[0], mesh.material); other.areaRuns = mesh.areaRuns;
  assert.equal(draw(other, player).info.render.triangles, pieces[0].getAttribute('position').count / 3, 'and a geometry the record was not made for');
  // a draw that throws, on the first stretch and on a later one
  const long = merged(towns[0]);
  let wide = null, length = 0;
  for (let k = 0; k < 200 && length < 3; k++) { [wide] = cameras(); ({ length } = draw(long, wide).drawn); }
  assert.ok(length >= 3, `a view of ${length} stretches`);
  for (let failAt = 0; failAt < length; failAt++) {
    const failing = fakeRenderer(); failing.failAt = failAt;
    assert.throws(() => failing.renderBufferDirect(wide, scene, long.geometry, long.material, long, null), /lost/);
    assert.deepEqual([long.geometry.drawRange.start, long.geometry.drawRange.count], [0, Infinity], 'the range is back after a throw');
  }
}

// a structure's reach: a shaft over its foot edge, any way it topples, and its roof dropped to the foot
{
  const shaft = new THREE.CylinderGeometry(1, 1.5, 40, 16, 200).toNonIndexed().translate(100, 25, 100), foot = new THREE.BoxGeometry(4, 5, 4).toNonIndexed().translate(100, 2.5, 100);
  shaft.userData.structureIdx = foot.userData.structureIdx = 7;
  const away = house(0, -300, -300, 30), reach = structureReaches([[shaft, away], [foot]], (id) => id === 7), list = orderByArea([shaft, away], reach), runs = areaRunsOf(list, reach);
  const cell = list.indexOf(shaft), box = new THREE.Box3(new THREE.Vector3().fromArray(runs.boxes, cell * 6), new THREE.Vector3().fromArray(runs.boxes, cell * 6 + 3));
  const plain = areaRunsOf(list, structureReaches([[shaft, away], [foot]], () => false));
  assert.deepEqual([...plain.boxes].slice(cell * 6, cell * 6 + 6).map((x) => Math.round(x * 10) / 10), [97.5, -1, 97.5, 102.5, 46, 102.5], 'one that comes straight down reaches its foot, not sideways');
  const position = shaft.getAttribute('position'), v = new THREE.Vector3(), down = new THREE.Vector3();
  for (let turn = 0; turn < 16; turn++) for (let lean = 0; lean <= 1.0001; lean += 0.1) {
    const a = turn * Math.PI / 8, axis = new THREE.Vector3(Math.cos(a), 0, Math.sin(a)), hinge = new THREE.Vector3(100, 5, 100).add(new THREE.Vector3(-axis.z, 0, axis.x).multiplyScalar(-1.5));
    for (let i = 0; i < position.count; i += 7) {
      v.fromBufferAttribute(position, i);
      down.copy(v).setY(v.y * (1 - lean)); assert.ok(box.containsPoint(down), 'a falling piece stays in its cell');
      v.sub(hinge).applyAxisAngle(axis, lean * Math.PI / 2).add(hinge); if (v.y > 0) assert.ok(box.containsPoint(v), 'a toppling shaft stays in its cell');
    }
  }
}

// what may go over sideways is what the presentation's topple takes (fx/structureStages.ts), and anything unknown
{
  const event = { topY: 20, baseY: 0, dirX: 1, dirZ: 0, stage: 'collapsed' };
  const kinds = [{ kitPlan: { damage: { shaft: {} } } }, { kitPlan: { damage: {} } }, { kitPlan: undefined }];
  for (const anatomy of kinds) assert.equal(canTopple(anatomy), structureTopple({ seed: 1, ...anatomy }, event) !== null);
  assert.ok(canTopple({ kitPlan: { bodies: [kinds[1], kinds[0]] } }), 'a church with its tower');
  assert.ok(canTopple(null) && canTopple(undefined), 'one never described');
}

// two boards of one building in one plane: the one drawn last is seen, so a building's pieces keep their order
{
  const tile = (id, x) => { const g = new THREE.BoxGeometry(2, 1, 1).toNonIndexed().translate(x, 5, 0); g.userData = { structureIdx: id, x }; return g; };
  const pieces = [40, 300, 60, 45, 310, 41, 58].map((x) => tile(x > 200 ? 2 : 1, x)), reach = structureReaches([pieces], () => false);
  const order = orderByArea(pieces, reach).map((g) => g.userData.x);
  assert.deepEqual([order.filter((x) => x < 200), order.filter((x) => x > 200)], [[40, 60, 45, 41, 58], [300, 310]], 'each in the order it came');
  assert.ok(order.indexOf(300) % 5 === 0, 'and together');
}

// nothing to gain: one cell, or no more than a call's worth
assert.equal(areaRunsOf([house(0, 0, 0, 30)], new Map()), null);
assert.equal(areaRunsOf(orderByArea([house(0, -300, 0, 9), house(1, 300, 0, 9)], new Map()), new Map()), null);
console.log(`areaRuns: ${asked} draws of 3 towns, ${(drew / whole * 100).toFixed(0)} % of their triangles in ${(calls / asked).toFixed(1)} calls each, nothing in view left out; shrunk boxes are caught; counters, odd cameras, throws and falling structures hold`);
