import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createDeploymentShadowWarmOwner } from './deploymentShadowWarm.ts';
import { warmDepthProgramSteps } from './depthProgramWarm.ts';
import { installArticulatedShadowBatch } from './articulatedShadowBatch.ts';
import { markShadowOnly, routeShadowOnlyLayer, SHADOW_ONLY_LAYER } from './renderLayers.ts';
import { graphLabels } from '../../tools/receipt-kit.test-support.mjs';

function preparable(render) {
  return Object.assign(render, { *prepareProgramsSteps() { return { status: 'complete', pending: 0 }; } });
}

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(55, 1, 0.1, 2_000);
const world = new THREE.Group();
world.name = 'world';
for (let index = 0; index < 5; index += 1) {
  const cohort = new THREE.Group();
  cohort.name = `world-${index}`;
  const caster = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial());
  caster.castShadow = true;
  cohort.add(caster);
  world.add(cohort);
}
const actors = new THREE.Group();
actors.name = 'actors';
const actor = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial());
actor.castShadow = true;
actors.add(actor);
const lightRoot = new THREE.Group();
const lights = [new THREE.DirectionalLight(), new THREE.DirectionalLight()];
for (const light of lights) {
  light.castShadow = true;
  light.shadow.autoUpdate = true;
  light.shadow.needsUpdate = true;
  lightRoot.add(light);
}
scene.add(world, actors, lightRoot);

let clock = 0;
let forwardRenders = 0;
let shadowRenders = 0;
let disposed = false;
let updateFovCalls = 0;
let updateCalls = 0;
let preserveCalls = 0;
let primedFov = 0;
const shadowWarm = Object.assign(() => { shadowRenders += 1; }, {
  dispose() { disposed = true; },
});
const lighting = {
  csm: { lights },
  updateFov() { updateFovCalls += 1; },
  update(force, dt) {
    updateCalls += 1;
    assert.equal(force, true);
    assert.equal(dt, 1 / 60);
  },
  preservePrimedCascadesForNextFrame() {
    preserveCalls += 1;
    for (const light of lights) {
      light.shadow.autoUpdate = false;
      light.shadow.needsUpdate = false;
    }
  },
};
const owner = createDeploymentShadowWarmOwner({
  renderer: {},
  scene,
  camera,
  lighting,
  warmRender: preparable(() => {
    forwardRenders += 1;
    if (forwardRenders === 1) {
      assert.equal(scene.overrideMaterial?.name, 'DeploymentBufferUpload',
        'geometry upload uses the one shared unlit material');
    }
  }),
  getWorldGroup: () => world,
  noteFovPrimed(fov) { primedFov = fov; },
  simDt: 1 / 60,
  now: () => { clock += 2; return clock; },
  shadowOnlyWarmRender: shadowWarm,
});

const yieldFlags = [];
const receipt = await owner.prime(async (covered) => { yieldFlags.push(covered); });
assert.equal(receipt.cascades, 2);
assert.equal(receipt.casterCount, 6);
assert.equal(receipt.casterBatches, 1);
assert.equal(shadowRenders, 3, 'one caster batch plus two exact cascades render');
assert.equal(updateFovCalls, 1);
assert.equal(updateCalls, 1);
assert.equal(preserveCalls, 1);
assert.equal(primedFov, camera.fov);
assert.deepEqual(yieldFlags, [true, true, true, true, true, true]);
assert.equal(receipt.uploadProgramPreparation.variants, 1);
assert.equal(receipt.geometryUploadBatchMs.length, 1);
assert.equal(receipt.geometryUploadMs, receipt.geometryUploadBatchMs[0]);
assert.ok([world, actors, ...world.children].every((object) => object.visible));
assert.ok([actor, ...world.children.map((group) => group.children[0])]
  .every((object) => object.castShadow), 'all exact casters are restored');
assert.equal(receipt.drawAttribution.renders.length, 4);
assert.ok(receipt.drawAttribution.renders.every(sample =>
  !sample.available && sample.unavailableReason === 'missing-method'),
'injected renderers without renderBufferDirect retain an explicit unavailable receipt');

const farCamera = lights.at(-1).shadow.camera;
const savedFrustum = {
  left: farCamera.left,
  right: farCamera.right,
  top: farCamera.top,
  bottom: farCamera.bottom,
  near: farCamera.near,
  far: farCamera.far,
};
// (2026-10-19) the rare warm's depth-program pass, demand-loaded with the combat warm runtime (depthProgramWarm.ts)
let depthRenders = 0;
const depthSteps = [...warmDepthProgramSteps({ lights, scene, worldGroup: world, warmRender: () => { depthRenders += 1; } })];
assert.equal(depthRenders, depthSteps.length, 'one warm render a step');
assert.equal(depthSteps.length, 4,
  'five world children form four bounded cohorts plus one actor root');
assert.deepEqual({
  left: farCamera.left,
  right: farCamera.right,
  top: farCamera.top,
  bottom: farCamera.bottom,
  near: farCamera.near,
  far: farCamera.far,
}, savedFrustum, 'the production far-cascade camera is restored exactly');
assert.ok(lights.every((light) => light.shadow.needsUpdate),
  'every cascade requests a fresh live map after program warming');

owner.dispose();
assert.equal(disposed, true);

for (const failureStage of [null, 'upload', 'yield']) {
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera();
  const light = new THREE.DirectionalLight();
  light.shadow.autoUpdate = true;
  light.shadow.needsUpdate = true;
  const meshes = Array.from({ length: 27 }, () => new THREE.Mesh(
    new THREE.BoxGeometry(), new THREE.MeshBasicMaterial()));
  scene.add(light, ...meshes);
  const masks = meshes.map(mesh => mesh.layers.mask);
  const priorOverride = new THREE.MeshBasicMaterial();
  scene.overrideMaterial = priorOverride;
  let batches = 0, yields = 0, shadowCalls = 0, preserved = false;
  const seen = [];
  const failure = new Error(`upload ${failureStage}`);
  const owner = createDeploymentShadowWarmOwner({
    renderer: {}, scene, camera,
    lighting: { csm: { lights: [light] }, updateFov() {}, update() {},
      preservePrimedCascadesForNextFrame() { preserved = true; } },
    warmRender: preparable(() => {
      assert.equal(scene.overrideMaterial.name, 'DeploymentBufferUpload');
      const selected = meshes.filter(mesh => mesh.layers.test(camera.layers));
      assert.ok(selected.length > 0 && selected.length <= 12);
      seen.push(...selected);
      if (++batches === 1 && failureStage === 'upload') throw failure;
    }),
    shadowOnlyWarmRender() { shadowCalls++; },
    getWorldGroup: () => scene, noteFovPrimed() {}, simDt: 1 / 60,
  });
  try {
    const prime = owner.prime(async covered => {
      assert.equal(covered, true);
      assert.ok(scene.overrideMaterial === priorOverride);
      assert.deepEqual(meshes.map(mesh => mesh.layers.mask), masks);
      if (++yields === 2 && failureStage === 'yield') throw failure;
    });
    if (failureStage) {
      await assert.rejects(prime, error => error === failure);
      assert.equal(shadowCalls, 0);
      assert.equal(preserved, false);
      assert.equal(light.shadow.autoUpdate, true);
      assert.equal(light.shadow.needsUpdate, true);
    } else {
      const receipt = await prime;
      assert.equal(batches, 3, '27 visible objects cannot be uploaded in one blocking render');
      assert.deepEqual(graphLabels(seen), graphLabels(meshes), 'batching preserves every production object and ordering');
      assert.equal(receipt.geometryUploadBatchMs.length, batches);
      assert.equal(receipt.geometryUploadMs, receipt.geometryUploadBatchMs.reduce((a, b) => a + b, 0));
      assert.equal(receipt.geometryUploadBatchMaxMs, Math.max(...receipt.geometryUploadBatchMs));
      assert.equal(shadowCalls, 1);
      assert.equal(preserved, true);
    }
    assert.ok(scene.overrideMaterial === priorOverride);
    assert.deepEqual(meshes.map(mesh => mesh.layers.mask), masks);
  } finally {
    owner.dispose(); priorOverride.dispose();
    for (const mesh of meshes) { mesh.geometry.dispose(); mesh.material.dispose(); }
  }
}

// Exercise selection through the production layer router and the owner's real
// offscreen camera: layer29 must join bounded cohorts, not remain enabled in all.
for (const failureStage of [null, 'render', 'yield', 'dispose']) {
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera();
  camera.layers.enable(7);
  const geometry = new THREE.BoxGeometry();
  geometry.clearGroups();
  const heavyGeometry = new THREE.BufferGeometry();
  heavyGeometry.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(36_000 * 3), 3));
  const material = new THREE.MeshBasicMaterial();
  const proxyMaterial = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false });
  const invisibleMaterial = new THREE.MeshBasicMaterial({ visible: false });
  const depthMaterial = new THREE.MeshDepthMaterial();
  function mesh(name, layer = 0, shape = geometry) {
    const object = new THREE.Mesh(shape, material);
    object.name = name;
    object.castShadow = true;
    object.layers.set(layer);
    scene.add(object);
    return object;
  }
  const ordinary = Array.from({ length: 25 }, (_, index) => mesh(`ordinary-${index}`));
  const enabledLayer = mesh('enabled-layer', 7);
  const shadowOnly = markShadowOnly(mesh('shadow-only'));
  const rig = new THREE.Group();
  scene.add(rig);
  const sources = Array.from({ length: 3 }, (_, index) => {
    const source = markShadowOnly(new THREE.Mesh(geometry, proxyMaterial));
    source.name = `retained-proxy-${index}`;
    source.castShadow = true;
    source.customDepthMaterial = depthMaterial;
    source.userData.authoredShadowProxy = true;
    rig.add(source);
    return source;
  });
  const articulated = installArticulatedShadowBatch(rig, sources);
  assert.ok(articulated?.isBatchedMesh, 'use the real articulated batch and retained noncasting sources');
  assert.ok(sources.every(source => !source.castShadow));
  const heavy = mesh('heavy', 0, heavyGeometry);
  const heavyShadow = markShadowOnly(mesh('heavy-shadow', 0, heavyGeometry));
  const eligible = [...ordinary, enabledLayer, shadowOnly, articulated, heavy, heavyShadow];
  const excludedLayer = mesh('excluded-layer', 8);
  const noncasting = markShadowOnly(mesh('noncasting'));
  noncasting.castShadow = false;
  const disabled = markShadowOnly(mesh('disabled'));
  disabled.visible = false;
  const invisible = markShadowOnly(mesh('invisible-material'));
  invisible.material = invisibleMaterial;
  const hiddenRoot = new THREE.Group();
  hiddenRoot.visible = false;
  scene.add(hiddenRoot);
  const hidden = markShadowOnly(mesh('hidden-ancestor'));
  hiddenRoot.add(hidden);
  const lod = new THREE.LOD();
  scene.add(lod);
  const lights = Array.from({ length: 4 }, (_, index) => {
    const light = new THREE.DirectionalLight();
    light.castShadow = true;
    light.shadow.autoUpdate = index % 2 === 0;
    light.shadow.needsUpdate = index % 2 !== 0;
    light.shadow.camera.layers.set(index + 2);
    scene.add(light);
    return light;
  });
  const states = [];
  scene.traverse(object => states.push({ object, castShadow: object.castShadow,
    visible: object.visible, mask: object.layers.mask }));
  const cameraMask = camera.layers.mask;
  const cascadeMasks = lights.map(light => light.shadow.camera.layers.mask);
  const shadowFlags = lights.map(light => [light.shadow.autoUpdate, light.shadow.needsUpdate]);
  const priorTarget = { name: 'prior-target' };
  let target = priorTarget;
  let preserved = false;
  const renders = [];
  const failure = new Error(`routed caster ${failureStage}`);
  const renderer = {
    getDrawingBufferSize(size) { return size.set(64, 64); },
    getRenderTarget() { return target; },
    setRenderTarget(value) { target = value; },
    shadowMap: {
      render(actualLights, actualScene, actualCamera) {
        assert.ok(actualLights === lights);
        assert.ok(actualScene === scene);
        assert.ok(actualCamera !== camera, 'use the production offscreen shadow-only camera');
        assert.equal(actualCamera.layers.mask, cameraMask | (1 << SHADOW_ONLY_LAYER));
        const active = lights.filter(light => light.shadow.needsUpdate);
        assert.equal(active.length, 1, 'only the requested native cascade updates');
        const casters = [];
        scene.traverseVisible(object => {
          if (object.isMesh && object.castShadow && object.layers.test(actualCamera.layers)
            && object.material.visible) casters.push(object);
        });
        renders.push({ light: active[0], casters });
        if (failureStage === 'render') throw failure;
      },
    },
    render(actualScene, actualCamera) {
      assert.equal(actualCamera.layers.mask, cameraMask);
      try { this.shadowMap.render(lights, actualScene, actualCamera); }
      finally {
        assert.equal(actualCamera.layers.mask, failureStage === 'render' ? cameraMask : 0,
          'only a successful owned shadow stage suppresses the offscreen forward pass');
      }
    },
  };
  routeShadowOnlyLayer(renderer);
  const owner = createDeploymentShadowWarmOwner({
    renderer, scene, camera,
    lighting: { csm: { lights }, updateFov() {}, update() {},
      preservePrimedCascadesForNextFrame() { preserved = true; } },
    warmRender: preparable(() => {}), getWorldGroup: () => scene,
    noteFovPrimed() {}, simDt: 1 / 60,
  });
  try {
    const prime = owner.prime(async covered => {
      assert.equal(covered, true);
      assert.equal(target, priorTarget, 'offscreen target restores before every yield');
      assert.equal(camera.layers.mask, cameraMask);
      assert.deepEqual(states.map(({ object }) => object.layers.mask), states.map(state => state.mask));
      if (renders.length === 1) {
        if (failureStage === 'yield') throw failure;
        if (failureStage === 'dispose') owner.dispose();
      }
    });
    if (failureStage) {
      await assert.rejects(prime, error => failureStage === 'dispose'
        ? error.message === 'Deployment shadow warmer was disposed' : error === failure);
      assert.equal(renders.length, 1, 'failure or disposal cannot enter a later cohort/cascade');
      assert.equal(preserved, false);
      assert.deepEqual(lights.map(light => [light.shadow.autoUpdate, light.shadow.needsUpdate]), shadowFlags);
    } else {
      const receipt = await prime;
      assert.equal(receipt.casterCount, eligible.length);
      assert.equal(receipt.casterBatches, 5, 'both the 12-object and 45k-weight boundaries apply to layer29');
      const batches = renders.slice(0, receipt.casterBatches);
      assert.deepEqual(batches.map(batch => batch.casters.length), [12, 12, 4, 1, 1]);
      assert.deepEqual(graphLabels(batches.flatMap(batch => batch.casters)), graphLabels(eligible),
        'every eligible caster warms exactly once, including the batch but not its original proxies');
      assert.ok(batches.every(batch => batch.light === lights[0]));
      const cascades = renders.slice(receipt.casterBatches);
      assert.deepEqual(graphLabels(cascades.map(cascade => cascade.light)), graphLabels(lights));
      for (const cascade of cascades) assert.deepEqual(graphLabels(cascade.casters), graphLabels(eligible),
        'each of the four final native cascades retains complete exact caster coverage');
      assert.equal(preserved, true);
      assert.ok(lights.every(light => !light.shadow.autoUpdate && !light.shadow.needsUpdate));
    }
    const excluded = [excludedLayer, noncasting, disabled, invisible, hidden, ...sources];
    assert.ok(renders.every(render => excluded.every(object => !render.casters.includes(object))));
    assert.deepEqual(states.map(({ object }) => [object.castShadow, object.visible, object.layers.mask]),
      states.map(state => [state.castShadow, state.visible, state.mask]), 'all owned and excluded object state restores exactly');
    assert.equal(lod.autoUpdate, true);
    assert.equal(camera.layers.mask, cameraMask);
    assert.deepEqual(lights.map(light => light.shadow.camera.layers.mask), cascadeMasks);
    assert.equal(target, priorTarget);
  } finally {
    owner.dispose(); articulated.dispose();
    geometry.dispose(); heavyGeometry.dispose(); material.dispose();
    proxyMaterial.dispose(); invisibleMaterial.dispose(); depthMaterial.dispose();
  }
}

function observationFixture({ inherited = false, locked = false, fail = '',
  replace = false, callsPerRender = 3, casterCount = 1 } = {}) {
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera();
  const otherCamera = new THREE.PerspectiveCamera();
  const light = new THREE.DirectionalLight();
  light.castShadow = true;
  light.shadow.autoUpdate = true;
  light.shadow.needsUpdate = true;
  scene.add(light);
  const geometry = new THREE.BoxGeometry();
  const material = new THREE.MeshBasicMaterial();
  const depth = new THREE.MeshDepthMaterial();
  depth.name = 'actual-depth';
  const object = new THREE.InstancedMesh(geometry, material, 4);
  object.count = 3;
  object.castShadow = true;
  object.customDepthMaterial = depth;
  object.name = 'actual-caster';
  scene.add(object);
  for (let index = 1; index < casterCount; index++) {
    const additional = new THREE.Mesh(geometry, material);
    additional.castShadow = true;
    scene.add(additional);
  }
  const group = { start: 3, count: 6, materialIndex: 0 };
  const failure = new Error(`original ${fail}`);
  const result = {};
  let clock = 0, renders = 0, draws = 0, yields = 0;
  let replacementInstalled = false, replacementDescriptor;
  let priorTarget = null;
  const received = [];
  function original(...args) {
    assert.equal(this, receiver, 'original direct draw retains its exact receiver');
    received.push(args);
    draws++;
    clock += [7, 5, 3][(draws - 1) % 3];
    renderer.info.programs.push({});
    if (!scene.overrideMaterial) {
      if (replace && !replacementInstalled) {
        renderer.renderBufferDirect = replacement;
        replacementInstalled = true;
        replacementDescriptor = Object.getOwnPropertyDescriptor(renderer, 'renderBufferDirect');
      }
      if (fail === 'draw') throw failure;
    }
    return result;
  }
  function replacement(...args) { return original.apply(this, args); }
  const renderer = inherited ? Object.create({ renderBufferDirect: original }) : { renderBufferDirect: original };
  if (locked) Object.defineProperty(renderer, 'renderBufferDirect', {
    value: original, writable: false, configurable: false,
  });
  Object.assign(renderer, {
    info: { programs: [{}, {}] },
    properties: { get() { assert.fail('diagnostic must not allocate renderer property bags'); } },
    getContext() { assert.fail('diagnostic must not query GL'); },
    getDrawingBufferSize(size) { return size.set(128, 128); },
    getRenderTarget() { return priorTarget; },
    setRenderTarget(target) { priorTarget = target; },
    render(actualScene, forwardCamera) {
      assert.ok(actualScene === scene);
      renders++;
      if (locked) assert.equal(renderer.renderBufferDirect, original);
      clock += 3;
      for (let index = 0; index < callsPerRender; index++) {
        const selectedCamera = scene.overrideMaterial ? forwardCamera : [light.shadow.camera, forwardCamera, otherCamera][index % 3];
        const args = [selectedCamera, index === 1 ? scene : null, geometry, scene.overrideMaterial ?? depth, object, group];
        const value = renderer.renderBufferDirect.apply(receiver, args);
        assert.equal(value, result, 'the observer preserves the original return value');
        assert.deepEqual(graphLabels(received.at(-1)), graphLabels(args));
        for (let arg = 0; arg < args.length; arg++) assert.ok(received.at(-1)[arg] === args[arg]);
        if (index === 0) clock += 2;
        if (index === 1) clock += 1;
      }
      if (fail === 'render' && !scene.overrideMaterial) throw failure;
      clock += 4;
    },
  });
  const receiver = Object.create(renderer);
  const descriptor = Object.getOwnPropertyDescriptor(renderer, 'renderBufferDirect');
  const warm = createDeploymentShadowWarmOwner({
    renderer, scene, camera,
    lighting: { csm: { lights: [light] }, updateFov() {}, update() {}, preservePrimedCascadesForNextFrame() {} },
    warmRender: preparable(() => { renderer.render(scene, camera); }),
    getWorldGroup: () => scene, noteFovPrimed() {}, simDt: 1 / 60, now: () => clock,
  });
  const assertRestored = () => {
    assert.equal(renderer.renderBufferDirect, replacementInstalled ? replacement : original);
    assert.deepEqual(Object.getOwnPropertyDescriptor(renderer, 'renderBufferDirect'),
      replacementInstalled ? replacementDescriptor : descriptor,
      'restore the original own/inherited property contract');
  };
  return {
    scene, object, geometry, depth, renderer, failure, assertRestored,
    get draws() { return draws; }, get renders() { return renders; },
    prime: () => warm.prime(async covered => {
      assert.equal(covered, true);
      assertRestored();
      yields++;
      if (fail === 'yield' && yields === 4) throw failure;
    }),
    dispose() { warm.dispose(); geometry.dispose(); material.dispose(); depth.dispose(); },
  };
}

for (const inherited of [false, true]) {
  const f = observationFixture({ inherited });
  try {
    const receipt = await f.prime();
    f.assertRestored();
    assert.equal(f.renders, 3, 'one unchanged upload, caster batch and cascade');
    const samples = receipt.drawAttribution.renders;
    assert.deepEqual(samples.map(sample => [sample.phase, sample.index]),
      [['geometry-upload', 0], ['caster-batch', 0], ['cascade', 0]]);
    assert.ok(samples.every(sample => sample.available));
    assert.ok(samples[0].draws.every(draw => draw.camera === 'forward'
      && draw.materialName === 'DeploymentBufferUpload'), 'upload draws use the actual main camera and override material');
    const sample = samples[1];
    assert.equal(sample.totalMs, 25);
    assert.equal(sample.beforeFirstDrawMs, 3);
    assert.equal(sample.directDrawMs, 15);
    assert.equal(sample.residualMs, 7);
    assert.deepEqual([sample.programsBefore, sample.programsAfter], [5, 8]);
    assert.deepEqual(sample.draws.map(draw => draw.camera), ['shadow', 'forward', 'other'],
      'off-frustum forward/other draws remain visible, never mislabeled as shadow casters');
    assert.deepEqual(sample.draws.map(draw => draw.elapsedMs), [7, 5, 3]);
    assert.deepEqual(sample.draws.map(draw => [draw.programsBefore, draw.programsAfter]), [[5, 6], [6, 7], [7, 8]]);
    const draw = sample.draws[0];
    assert.deepEqual([draw.objectId, draw.objectName, draw.objectType], [f.object.id, 'actual-caster', 'Mesh']);
    assert.deepEqual([draw.materialUuid, draw.materialName, draw.materialType, draw.customDepthMaterial],
      [f.depth.uuid, 'actual-depth', 'MeshDepthMaterial', true]);
    assert.deepEqual([draw.geometryId, draw.vertices, draw.indices, draw.instances, draw.groupStart, draw.groupCount],
      [f.geometry.id, 24, 36, 3, 3, 6]);
  } finally { f.dispose(); }
}

for (const fail of ['draw', 'render', 'yield']) {
  const f = observationFixture({ fail });
  try {
    await assert.rejects(f.prime(), error => error === f.failure, 'preserve the exact original failure');
    f.assertRestored();
    assert.equal(f.renders, 2, 'failure/cancellation cannot enter the following warm render');
    assert.equal(f.object.castShadow, true);
    assert.equal(f.scene.children[0].shadow.autoUpdate, true);
    assert.equal(f.scene.children[0].shadow.needsUpdate, true);
  } finally { f.dispose(); }
}

{
  const f = observationFixture({ locked: true });
  try {
    const receipt = await f.prime();
    f.assertRestored();
    assert.equal(f.draws, 9);
    assert.ok(receipt.drawAttribution.renders.every(sample =>
      !sample.available && sample.unavailableReason === 'unwrappable-method'));
  } finally { f.dispose(); }
}

{
  const f = observationFixture({ callsPerRender: 140 });
  try {
    const receipt = await f.prime();
    const attribution = receipt.drawAttribution;
    assert.equal(f.draws, 420, 'sample caps cannot drop actual submissions');
    assert.equal(attribution.renders.reduce((sum, sample) => sum + sample.draws.length, 0), 256);
    assert.equal(attribution.drawsDropped, 164);
    assert.equal(attribution.renders.reduce((sum, sample) => sum + sample.drawCount, 0), 420);
    f.assertRestored();
  } finally { f.dispose(); }
}

{
  const f = observationFixture({ casterCount: 769, callsPerRender: 0 });
  try {
    const receipt = await f.prime();
    const attribution = receipt.drawAttribution;
    assert.equal(f.renders, receipt.casterBatches + receipt.geometryUploadBatchMs.length + 1);
    assert.equal(attribution.renders.length, 57);
    assert.deepEqual(['geometry-upload', 'caster-batch', 'cascade'].map(phase =>
      attribution.renders.filter(sample => sample.phase === phase).length), [32, 24, 1],
    'large geometry uploads cannot consume the later shadow observation budget');
    assert.equal(attribution.rendersDropped, f.renders - attribution.renders.length);
    assert.ok(attribution.renders.every(sample => sample.beforeFirstDrawMs === null && sample.directDrawMs === 0));
    f.assertRestored();
  } finally { f.dispose(); }
}

for (const fail of ['', 'draw']) {
  const f = observationFixture({ replace: true, fail });
  try {
    if (fail) await assert.rejects(f.prime(), error => error === f.failure);
    else {
      const receipt = await f.prime();
      const interrupted = receipt.drawAttribution.renders[1];
      assert.equal(interrupted.available, false);
      assert.equal(interrupted.unavailableReason, 'ownership-lost');
      assert.equal(interrupted.drawCount, 1, 'partial observation is never reported as complete');
    }
    f.assertRestored(); // A hook's replacement, never our saved original, remains installed.
  } finally { f.dispose(); }
}

// (2026-10-24, perf-245) every caster batch draws whatever the cascades frame (a caster kind found only away from the
// spawn made its depth pipeline at its first live draw), and the culling flags are back before the cascades prime
{
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera();
  camera.updateMatrixWorld(true);
  const light = new THREE.DirectionalLight();
  scene.add(light);
  const geometry = new THREE.BoxGeometry();
  const material = new THREE.MeshBasicMaterial();
  const casters = Array.from({ length: 5 }, (_, index) => {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.castShadow = true;
    mesh.position.set(index * 300, 0, 0);
    scene.add(mesh);
    return mesh;
  });
  casters[4].frustumCulled = false;
  const renders = [];
  const owner = createDeploymentShadowWarmOwner({
    renderer: {}, scene, camera,
    lighting: { csm: { lights: [light] }, updateFov() {}, update() {}, preservePrimedCascadesForNextFrame() {} },
    warmRender: preparable(() => {}),
    shadowOnlyWarmRender() { renders.push(casters.filter((mesh) => mesh.castShadow).map((mesh) => mesh.frustumCulled)); },
    getWorldGroup: () => scene, noteFovPrimed() {}, simDt: 1 / 60,
  });
  try {
    await owner.prime(async () => {});
    assert.deepEqual(renders[0], [false, false, false, false, false], 'the caster batch draws uncull\'d');
    assert.deepEqual(renders.at(-1), [true, true, true, true, false], 'the cascades prime with the casters as they were');
    assert.deepEqual(casters.map((mesh) => mesh.frustumCulled), [true, true, true, true, false], 'every flag restored');
  } finally {
    owner.dispose(); geometry.dispose(); material.dispose();
  }
}

{
  // 2026-11-02 audit R4 (review round 1): another owner takes casters off while the warm waits between its renders.
  // A vehicle finishing assembly behind the cover installs its articulated shadow batch over two retained proxies the
  // warm had collected, while the warm primes its cascades (the batch refuses sources that are off, so the caster
  // batches' isolation never meets it). The warm's end used to force castShadow = true on every caster it had
  // collected: the proxies then cast beside the batch that casts for them (a doubled shadow after the reveal). Now the
  // warm's isolation is a named hold (castShadowHolds.ts) and its end gives back only that hold.
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera();
  const lights = [new THREE.DirectionalLight(), new THREE.DirectionalLight()];
  for (const light of lights) { light.castShadow = true; scene.add(light); }
  const geometry = new THREE.BoxGeometry();
  const material = new THREE.MeshBasicMaterial();
  const proxyMaterial = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false });
  const depthMaterial = new THREE.MeshDepthMaterial();
  const proxyGeometry = new THREE.BoxGeometry();
  proxyGeometry.clearGroups(); // the batch takes only full static geometry
  const plain = Array.from({ length: 3 }, (_, index) => {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = `plain-${index}`;
    mesh.castShadow = true;
    scene.add(mesh);
    return mesh;
  });
  const rig = new THREE.Group();
  scene.add(rig);
  const sources = Array.from({ length: 2 }, (_, index) => {
    const source = markShadowOnly(new THREE.Mesh(proxyGeometry, proxyMaterial));
    source.name = `late-proxy-${index}`;
    source.castShadow = true;
    source.customDepthMaterial = depthMaterial;
    source.userData.authoredShadowProxy = true;
    source.position.set(index * 4, 0, -10);
    rig.add(source);
    return source;
  });
  scene.updateMatrixWorld(true);
  let articulated = null;
  const renders = [];
  const owner = createDeploymentShadowWarmOwner({
    renderer: {}, scene, camera,
    lighting: { csm: { lights }, updateFov() {}, update() {}, preservePrimedCascadesForNextFrame() {} },
    warmRender: preparable(() => {}),
    shadowOnlyWarmRender() {
      renders.push({ batched: Boolean(articulated), proxiesCasting: sources.filter((source) => source.castShadow).length });
    },
    getWorldGroup: () => scene, noteFovPrimed() {}, simDt: 1 / 60,
  });
  try {
    const receipt = await owner.prime(async () => {
      // the yield after the first cascade: the vehicle's batch takes its proxies over
      if (!articulated && renders.length === 2) articulated = installArticulatedShadowBatch(rig, sources);
    });
    assert.equal(receipt.casterBatches, 1);
    assert.equal(receipt.casterCount, plain.length + sources.length, 'the warm collected the proxies');
    assert.equal(renders[0].proxiesCasting, 2, 'the caster batch warmed them');
    assert.ok(articulated?.isBatchedMesh, 'the real articulated batch installed mid-warm');
    assert.deepEqual(renders.filter((render) => render.batched).map((render) => render.proxiesCasting), [0],
      'the last cascade draws the proxies through their batch only');
    assert.deepEqual(sources.map((source) => source.castShadow), [false, false],
      'the batch still holds its proxies off after the warm');
    assert.ok(plain.every((mesh) => mesh.castShadow), 'the warm restores its other casters');
    articulated.dispose();
    assert.deepEqual(sources.map((source) => source.castShadow), [true, true],
      'the proxies come back on only when their batch lets go');
  } finally {
    owner.dispose(); geometry.dispose(); proxyGeometry.dispose(); material.dispose(); proxyMaterial.dispose();
    depthMaterial.dispose();
  }
}

// (shader-key-mask-279-fb) the prime's staged casters (the fracture's warm casters, combatWarmComposition): laid before
// the casters are collected, so the caster batch draws them, and taken away once after the prime, a failed one too
{
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera();
  camera.updateMatrixWorld(true);
  const light = new THREE.DirectionalLight();
  scene.add(light);
  const geometry = new THREE.BoxGeometry();
  const material = new THREE.MeshBasicMaterial();
  const resident = new THREE.Mesh(geometry, material);
  resident.castShadow = true;
  scene.add(resident);
  const staged = new THREE.Mesh(geometry, material);
  staged.name = 'staged';
  staged.castShadow = true;
  let stages = 0, unstages = 0, fail = false;
  const renders = [];
  const owner = createDeploymentShadowWarmOwner({
    renderer: {}, scene, camera,
    lighting: { csm: { lights: [light] }, updateFov() {}, update() {}, preservePrimedCascadesForNextFrame() {} },
    warmRender: preparable(() => {}),
    shadowOnlyWarmRender() {
      if (fail) throw new Error('a failed render');
      renders.push(scene.children.filter((mesh) => mesh.isMesh && mesh.castShadow).map((mesh) => mesh.name || 'resident'));
    },
    getWorldGroup: () => scene, noteFovPrimed() {}, simDt: 1 / 60,
    stageCasters: () => { stages += 1; scene.add(staged); return () => { unstages += 1; staged.removeFromParent(); }; },
  });
  try {
    const receipt = await owner.prime(async () => {});
    assert.equal(receipt.casterCount, 2, 'the staged caster is collected with the resident one');
    assert.deepEqual(renders[0], ['resident', 'staged'], 'the caster batch draws the staged caster');
    assert.deepEqual([stages, unstages], [1, 1], 'laid once and taken away once');
    assert.equal(staged.parent?.uuid, undefined, 'nothing staged stays in the scene');
    fail = true;
    await assert.rejects(owner.prime(async () => {}), /a failed render/);
    assert.deepEqual([stages, unstages], [2, 2], 'a failed prime takes them away too');
    assert.equal(staged.parent?.uuid, undefined, 'nor after a failed one');
  } finally {
    owner.dispose(); geometry.dispose(); material.dispose();
  }
}

console.log('deploymentShadowWarm.selftest: exact cascades, bounded casters, and restoration passed');
