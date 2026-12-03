import assert from 'node:assert/strict';
import * as THREE from 'three';
import {
  createDeploymentForwardWarmBatches,
  createIsolatedForwardWarmBatches,
} from './deploymentWarm.ts';

const scene = new THREE.Scene();
const world = new THREE.Group();
world.name = 'world';
const terrain = new THREE.Group();
terrain.name = 'terrain';
terrain.add(new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial()));
const props = new THREE.Group();
props.name = 'props';
for (let i = 0; i < 9; i++) {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial());
  mesh.name = `prop-${i}`;
  props.add(mesh);
}
world.add(terrain, props);

const player = new THREE.Group();
player.name = 'player';
for (let i = 0; i < 7; i++) {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial());
  mesh.name = `player-${i}`;
  player.add(mesh);
}
const lightRoot = new THREE.Group();
lightRoot.name = 'lights';
lightRoot.add(new THREE.DirectionalLight());
scene.add(world, player, lightRoot);

const shadow = { autoUpdate: true, needsUpdate: true };
let clock = 0;
let calls = 0;
const batches = [...createDeploymentForwardWarmBatches({
  scene,
  csmLights: [{ shadow }],
  worldGroup: world,
  playerRoot: player,
  now: () => { clock += 2; return clock; },
  warmRender() {
    calls += 1;
    assert.equal(shadow.autoUpdate, false, 'private binds do not refresh CSM');
    assert.equal(lightRoot.visible, true, 'lighting remains present for program keys');
  },
})];

assert.deepEqual(
  batches.filter((batch) => batch.label.startsWith('world:props')).map((batch) => batch.objects),
  [4, 4, 1],
  'props are split into bounded four-renderable cohorts',
);
assert.deepEqual(
  batches.filter((batch) => batch.label.startsWith('player:')).map((batch) => batch.objects),
  [3, 3, 1],
  'the player hierarchy is split into bounded three-renderable cohorts',
);
assert.equal(calls, batches.length);
assert.ok(batches.every((batch) => batch.ms === 2));
assert.equal(world.visible, true);
assert.equal(player.visible, true);
assert.ok([...world.children, ...player.children].every((object) => object.visible),
  'every temporary visibility change is restored before yielding');
assert.deepEqual(shadow, { autoUpdate: true, needsUpdate: true },
  'CSM latches are restored after the generator completes');

let isolatedCalls = 0;
const isolated = [...createIsolatedForwardWarmBatches({
  scene,
  root: player,
  cohortSize: 2,
  now: () => { clock += 3; return clock; },
  warmRender() {
    isolatedCalls += 1;
    assert.equal(lightRoot.visible, true, 'isolated binds retain the production light set');
    assert.equal(world.visible, false, 'unrelated scene content is hidden');
  },
})];
assert.deepEqual(isolated.map((batch) => batch.objects), [2, 2, 2, 1]);
assert.equal(isolatedCalls, 4);
assert.equal(world.visible, true);
assert.equal(player.visible, true);

function nestedFixture(onlyTerrain = false) {
  const scene = new THREE.Scene(), world = new THREE.Group(), camera = new THREE.Camera();
  world.name = 'world';
  const geometry = new THREE.BoxGeometry(), material = new THREE.MeshBasicMaterial();
  const mesh = name => { const object = new THREE.Mesh(geometry, material); object.name = name; return object; };
  const terrain = new THREE.Group(); terrain.name = 'terrain'; terrain.layers.set(7);
  const parent = mesh('terrain-parent');
  for (let i = 0; i < 4; i++) parent.add(mesh(`terrain-child-${i}`));
  terrain.add(parent);
  for (let i = 0; i < 4; i++) terrain.add(mesh(`terrain-other-${i}`));
  terrain.children.at(-1).layers.enable(29);
  const hidden = new THREE.Group(); hidden.visible = false; hidden.add(mesh('hidden-terrain'));
  terrain.add(hidden);
  world.add(terrain);
  const vegetation = new THREE.Group(); vegetation.name = 'vegetation';
  const lod = new THREE.LOD();
  const near = mesh('near-leaves'), far = mesh('hidden-far-leaves');
  lod.addLevel(near, 0); lod.addLevel(far, 100); far.visible = false;
  let lodUpdates = 0;
  lod.update = () => { lodUpdates++; near.visible = false; far.visible = true; };
  vegetation.add(lod);
  for (let i = 0; i < 8; i++) vegetation.add(mesh(`leaves-${i}`));
  if (!onlyTerrain) world.add(vegetation);
  const lights = new THREE.Group(); lights.add(new THREE.DirectionalLight(), new THREE.AmbientLight());
  scene.add(world, lights);
  const shadows = Array.from({ length: 4 }, (_, i) => ({ autoUpdate: i % 2 === 0, needsUpdate: i < 2 }));
  const shadowBefore = shadows.map(s => ({ ...s }));
  const original = [];
  scene.traverse(object => original.push({ object, visible: object.visible, mask: object.layers.mask }));
  const expected = [];
  world.traverseVisible(object => { if (object.isMesh && object.layers.test(camera.layers)) expected.push(object); });
  const observations = [];
  const failure = new Error('intentional warm failure');
  let throwRender = false;
  const render = () => {
    const drawn = [];
    scene.traverseVisible(object => {
      if (object.isLOD && object.autoUpdate) object.update(camera);
      if (object.isMesh && object.layers.test(camera.layers)) drawn.push(object);
    });
    observations.push({ drawn, lightsVisible: lights.visible,
      shadows: shadows.map(s => ({ ...s })), lodAutoUpdate: lod.autoUpdate });
    if (throwRender) throw failure;
  };
  const steps = () => createDeploymentForwardWarmBatches({ scene, worldGroup: world,
    csmLights: shadows.map(shadow => ({ shadow })), warmRender: render });
  const restored = () => {
    for (const state of original) {
      assert.equal(state.object.visible, state.visible, `${state.object.name}: original visibility`);
      assert.equal(state.object.layers.mask, state.mask, `${state.object.name}: exact layer mask`);
    }
    assert.equal(lod.autoUpdate, true); assert.equal(lodUpdates, 0, 'warm renders cannot overwrite resolved LOD selection');
    assert.deepEqual(shadows, shadowBefore, 'all four CSM latches restore before each observable yield');
  };
  return { scene, world, camera, terrain, vegetation, parent, lod, lights, shadows,
    geometry, material, expected, observations, failure, render, steps, restored,
    fail() { throwRender = true; }, dispose() { geometry.dispose(); material.dispose(); } };
}

for (const onlyTerrain of [false, true]) {
  const f = nestedFixture(onlyTerrain);
  try {
    const actual = [], batches = [];
    for (const batch of f.steps()) {
      f.restored(); batches.push(batch);
      const observed = f.observations.at(-1);
      assert.equal(observed.lightsVisible, true);
      assert.ok(observed.shadows.every(s => !s.autoUpdate && !s.needsUpdate));
      assert.ok(observed.drawn.length <= 4, `${batch.label}: at most four selected renderables`);
      actual.push(...observed.drawn);
    }
    assert.deepEqual(batches.filter(b => b.label.startsWith('world:terrain')).map(b => b.objects), [4, 4, 1]);
    if (!onlyTerrain) assert.deepEqual(batches.filter(b => b.label.startsWith('world:vegetation')).map(b => b.objects), [4, 4, 1]);
    assert.deepEqual(actual, f.expected, 'every originally visible selected draw runs once, including a child whose parent belongs to another cohort');
  } finally { f.dispose(); }
}

for (const terminal of ['return', 'throw', 'render']) {
  const f = nestedFixture();
  try {
    if (terminal === 'render') f.fail();
    const steps = f.steps(); assert.equal(steps.next().done, false); f.restored();
    if (terminal === 'throw') assert.throws(() => steps.throw(f.failure), error => error === f.failure);
    else steps.return();
    f.restored(); assert.equal(f.observations.length, 1, 'iterator closure never submits later cohorts');
  } finally { f.dispose(); }
}

// The isolated FX path shares descendant-safe masking without changing its
// existing error propagation or its temporary root-visibility policy.
for (const fail of [false, true]) {
  const f = nestedFixture(true);
  try {
    f.scene.remove(f.world); f.scene.add(f.terrain);
    f.terrain.visible = false;
    const nestedLight = new THREE.PointLight(); f.parent.add(nestedLight);
    const unrelated = new THREE.Group(); unrelated.add(new THREE.Mesh(f.geometry, f.material)); f.scene.add(unrelated);
    let nestedLightVisible = false;
    const drawn = [];
    const steps = createIsolatedForwardWarmBatches({ scene: f.scene, root: f.terrain, cohortSize: 4,
      warmRender() {
        assert.equal(unrelated.visible, false); assert.equal(f.lights.visible, true);
        f.scene.traverseVisible(object => {
          if (object === nestedLight) nestedLightVisible = true;
          if (object.isMesh && object.layers.test(f.camera.layers)) drawn.push(object);
        });
        if (fail) throw f.failure;
      } });
    if (fail) assert.throws(() => steps.next(), error => error === f.failure);
    else {
      for (const _ of steps) {
        assert.equal(f.terrain.visible, false); assert.equal(unrelated.visible, true);
        assert.ok(f.expected.every(object => object.visible));
      }
      assert.deepEqual(drawn, f.expected);
    }
    assert.equal(nestedLightVisible, true, 'masking a renderable parent retains its nested light');
    assert.equal(f.terrain.visible, false); assert.equal(unrelated.visible, true);
    assert.equal(f.parent.layers.mask, 1); assert.equal(f.terrain.children.at(-2).layers.mask, 1 | (1 << 29));
  } finally { f.dispose(); }
}

// (2026-10-24, perf-245) a cohort draws whatever the warm camera frames: its renderables' culling is off for that one
// private render and back after it — culled to the deployment camera, the far side of the map (and a staged opponent
// anywhere but in front) met its first draw when a camera was thrown onto it
{
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera();
  camera.lookAt(0, 0, -1);
  camera.updateMatrixWorld(true);
  const root = new THREE.Group();
  scene.add(root);
  const geometry = new THREE.BoxGeometry();
  const material = new THREE.MeshBasicMaterial();
  const behind = new THREE.Mesh(geometry, material);
  behind.position.set(0, 0, 500);
  const ahead = new THREE.Mesh(geometry, material);
  ahead.position.set(0, 0, -20);
  const always = new THREE.Mesh(geometry, material);
  always.frustumCulled = false;
  root.add(behind, ahead, always);
  const renders = [];
  for (const _ of createIsolatedForwardWarmBatches({ scene, root, cohortSize: 1, warmRender() {
    const selected = [behind, ahead, always].filter((mesh) => mesh.layers.mask !== 0);
    renders.push(selected.map((mesh) => mesh.frustumCulled));
  } })) { /* one cohort a step */ }
  assert.equal(renders.length, 3, 'one render per cohort');
  assert.ok(renders.every((flags) => flags.length === 1 && flags[0] === false), 'each cohort draws uncull\'d, whatever the camera frames');
  assert.equal(behind.frustumCulled, true, 'culling is back after the render');
  assert.equal(ahead.frustumCulled, true);
  assert.equal(always.frustumCulled, false, 'an object that never culls is left as it was');
  geometry.dispose(); material.dispose();
}

// (2026-10-26, the room-stalls lane) preUpload: each cohort first renders with its drawn geometries' draw counts at 0 (an
// 'upload' batch: three uploads the buffers and binds the programs, nothing draws), then draws; the counts come back
{
  const scene = new THREE.Scene(), world = new THREE.Group(), props = new THREE.Group();
  props.name = 'props';
  const shared = new THREE.BoxGeometry();
  shared.setDrawRange(0, 30);
  const meshes = Array.from({ length: 5 }, (_, i) => new THREE.Mesh(i < 2 ? shared : new THREE.BoxGeometry(), new THREE.MeshBasicMaterial()));
  props.add(...meshes);
  world.add(props);
  scene.add(world);
  const original = meshes.map((mesh) => mesh.geometry.drawRange.count);
  const seen = [];
  const run = (preUpload) => [...createDeploymentForwardWarmBatches({ scene, worldGroup: world, preUpload,
    warmRender() {
      seen.push(meshes.map((mesh) => (mesh.layers.mask === 0 ? 'masked' : mesh.geometry.drawRange.count)));
    } })];
  const batches = run(true);
  assert.deepEqual(batches.map((batch) => batch.phase ?? 'draw'), ['upload', 'draw', 'upload', 'draw'],
    'every cohort uploads before it draws');
  assert.deepEqual(batches.map((batch) => batch.objects), [4, 4, 1, 1]);
  assert.deepEqual(seen[0], [0, 0, 0, 0, 'masked'], 'the upload render draws nothing: its cohort\'s counts at 0, the rest masked');
  assert.deepEqual(seen[1], [30, 30, ...original.slice(2, 4), 'masked'], 'the draw render meets the real counts');
  assert.deepEqual(seen[2], ['masked', 'masked', 'masked', 'masked', 0]);
  assert.deepEqual(meshes.map((mesh) => mesh.geometry.drawRange.count), original, 'every count restored, a shared geometry once');
  seen.length = 0;
  assert.ok(run(false).every((batch) => batch.phase === undefined), 'without preUpload the batches are as before');
  assert.equal(seen.length, 2);
}

// the room's opening warm opts in and lets the GPU catch up after every batch (main.ts openingEffects)
{
  const { readFileSync } = await import('node:fs');
  const main = readFileSync(new URL('../main.ts', import.meta.url), 'utf8');
  const opening = main.slice(main.indexOf('openingEffects: async'), main.indexOf('shotCards:', main.indexOf('openingEffects: async')));
  assert.ok(opening.includes('preUpload: true,') && opening.includes('catchUpFrames += await waitForGpuCatchUp(catchUp);'),
    'the room opening uploads each cohort ahead of its draws and waits for the GPU between batches');
}

// (fx-light-root-281) a light root lends another root's cohort its lights, nothing it draws. The fx root holds the pooled
// muzzle and explosion lights beside fx-replay-veil, under which every effect lives: a light root is never hidden (the
// program keys count its lights), so every cohort drew the whole veil (ruinspires-gpu-step-281: a warm's stale fracture
// batches, 1,186-1,830 draws a frame at entry). Here a heavy mesh sits under a veil like fx's, beside a lamp mesh that
// parents a light: no cohort of another root draws either, every light stays on the drawn path, and every flag and mask
// is back before each yield. (Control: this block against 9a95336245's deploymentWarm.ts fails "the veil draws".)
{
  const geometry = new THREE.BoxGeometry(), material = new THREE.MeshBasicMaterial();
  const mesh = (name) => { const object = new THREE.Mesh(geometry, material); object.name = name; return object; };
  const scene = new THREE.Scene(), camera = new THREE.Camera();
  const world = new THREE.Group(); world.name = 'world';
  const props = new THREE.Group(); props.name = 'props';
  for (let i = 0; i < 5; i++) props.add(mesh(`prop-${i}`));
  world.add(props);
  const player = new THREE.Group(); player.name = 'player';
  for (let i = 0; i < 4; i++) player.add(mesh(`hull-${i}`));
  const fx = new THREE.Group(); fx.name = 'fx';
  const veil = new THREE.Group(); veil.name = 'fx-replay-veil';
  const heavy = mesh('planted-heavy');
  const pool = new THREE.Group(); pool.name = 'pool';
  pool.add(mesh('pooled-0'), mesh('pooled-1'));
  const parked = new THREE.Group(); parked.name = 'parked'; parked.visible = false; parked.add(mesh('parked-0'));
  const nested = new THREE.Group(); nested.name = 'nested-root'; nested.add(mesh('nested-0'), mesh('nested-1'));
  veil.add(heavy, pool, parked, nested);
  const muzzle = new THREE.PointLight(); muzzle.name = 'muzzle';
  const explosion = new THREE.PointLight(); explosion.name = 'explosion';
  explosion.add(mesh('light-child'));
  const lamp = mesh('lamp'); lamp.layers.enable(3);
  const lampLight = new THREE.PointLight(); lampLight.name = 'lamp-light';
  lamp.add(lampLight, mesh('lamp-shade'));
  fx.add(muzzle, explosion, veil, lamp);
  const plainLights = new THREE.Group(); plainLights.add(new THREE.DirectionalLight());
  scene.add(world, player, fx, plainLights);
  const fxDrawables = [];
  fx.traverse((object) => { if (object.isMesh) fxDrawables.push(object); });
  const original = [];
  scene.traverse((object) => original.push({ object, visible: object.visible, mask: object.layers.mask }));
  const restored = (label) => {
    for (const state of original) {
      assert.equal(state.object.visible, state.visible, `${label}: ${state.object.name || state.object.type} visibility restored`);
      assert.equal(state.object.layers.mask, state.mask, `${label}: ${state.object.name || state.object.type} mask restored`);
    }
  };
  const observe = () => {
    const drawn = [], lit = [];
    scene.traverseVisible((object) => {
      if (!object.layers.test(camera.layers)) return;
      if (object.isMesh) drawn.push(object.name);
      if (object.isLight) lit.push(object.name || object.type);
    });
    return { drawn, lit };
  };
  const allLights = ['muzzle', 'explosion', 'lamp-light', 'DirectionalLight'];
  const renders = [];
  for (const _ of createDeploymentForwardWarmBatches({ scene, worldGroup: world, playerRoot: player,
    warmRender: () => renders.push(observe()) })) restored('deployment');
  assert.ok(renders.length >= 4, 'the deployment warm rendered its cohorts');
  for (const { drawn, lit } of renders) {
    assert.deepEqual(drawn.filter((name) => fxDrawables.some((object) => object.name === name)), [],
      'the veil draws in no deployment cohort: a light root lends its lights only');
    assert.deepEqual([...lit].sort(), [...allLights].sort(), 'every light, the lamp\'s nested one too, stays on the drawn path');
  }
  assert.deepEqual(renders.flatMap((render) => render.drawn).sort(),
    [...props.children, ...player.children].map((object) => object.name).sort(), 'each world and player renderable draws once');

  // an isolated warm of another root: the same lending
  renders.length = 0;
  for (const _ of createIsolatedForwardWarmBatches({ scene, root: player, cohortSize: 2,
    warmRender: () => renders.push(observe()) })) restored('isolated player');
  assert.equal(renders.length, 2);
  for (const { drawn, lit } of renders) {
    assert.ok(drawn.every((name) => name.startsWith('hull-')), `the isolated player cohort draws its hull only (drew ${drawn})`);
    assert.deepEqual([...lit].sort(), [...allLights].sort());
  }

  // fx's own warm (root === the light root) is as before: one fx renderable a cohort, the lights lit
  renders.length = 0;
  for (const _ of createIsolatedForwardWarmBatches({ scene, root: fx, cohortSize: 1,
    warmRender: () => renders.push(observe()) })) restored('isolated fx');
  assert.deepEqual(renders.map((render) => render.drawn.filter((name) => !name.startsWith('hull-') && !name.startsWith('prop-'))),
    renders.map((render) => render.drawn), 'fx\'s own warm hides every other root');
  assert.deepEqual(renders.map((render) => render.drawn.length), renders.map(() => 1), 'one fx renderable a cohort');
  assert.ok(renders.some((render) => render.drawn[0] === 'planted-heavy'), 'fx\'s own warm still draws its own drawables');

  // a cohort root inside a light root keeps its chain: the nested group draws, its veil siblings do not
  renders.length = 0;
  for (const _ of createIsolatedForwardWarmBatches({ scene, root: nested, cohortSize: 4,
    warmRender: () => renders.push(observe()) })) restored('isolated nested');
  assert.deepEqual(renders.map((render) => render.drawn.sort()), [['nested-0', 'nested-1']]);
  assert.deepEqual([...renders[0].lit].sort(), [...allLights].sort());
  geometry.dispose(); material.dispose();
}

console.log('deploymentWarm.selftest: bounded terrain/vegetation/props/player cohorts, descendant-safe masks, LOD/light/CSM restoration and iterator cleanup passed; preUpload uploads each cohort with zero draw counts before it draws; a light root lends other cohorts its lights only');
