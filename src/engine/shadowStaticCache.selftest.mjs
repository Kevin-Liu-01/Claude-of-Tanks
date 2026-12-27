// Receipt for the static shadow-caster cache (engine/shadowStaticCache.ts, P20): the invalidation rules (snapped
// pose, static content, forced frames, arming once per frame, the debug switch, map reallocation, a failed copy),
// the two-pass render (the static layer with every dynamic caster hidden, the dynamic layer on the copied depth with
// the static subtrees hidden and the clear suppressed), the promotion of world casters that move on consecutive
// frames and their return once still, the settle rule (a cascade whose pose is still moving renders the ordinary way),
// and the router's use of the cache (renderLayers.ts).
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import v8 from 'node:v8';
import vm from 'node:vm';
import * as THREE from 'three';
import {
  STATIC_SHADOW_DEMOTE_FRAMES, STATIC_SHADOW_PROMOTE_FRAMES, STATIC_SHADOW_SETTLE_FRAMES, casterSignature, casterSignatureParts,
  createShadowStaticCache, isStaticShadowRoot,
  planCascade, samePose, stepCasterMotion, writeCascadePose,
} from './shadowStaticCache.ts';
import {
  registerShadowCascadeCamera, routeShadowOnlyLayer, setShadowCascadeCache, setShadowCasterDynamicMask,
} from './renderLayers.ts';

// ---------------------------------------------------------------------------------------------- pure rules

{
  const base = { armed: true, hasTarget: true, settled: true, slotValid: true, poseSame: true, contentSame: true, forced: false };
  assert.equal(planCascade(base), 'reuse', 'a still pose over still content reuses the static copy');
  assert.equal(planCascade({ ...base, poseSame: false }), 'rebuild', 'a cascade snap (or a sun move) re-renders the static layer');
  assert.equal(planCascade({ ...base, contentSame: false }), 'rebuild', 'a static content change re-renders');
  assert.equal(planCascade({ ...base, forced: true }), 'rebuild', 'a forced frame re-renders');
  assert.equal(planCascade({ ...base, slotValid: false }), 'rebuild', 'no copy yet');
  assert.equal(planCascade({ ...base, armed: false }), 'full', 'an unarmed render is the ordinary render');
  assert.equal(planCascade({ ...base, hasTarget: false }), 'full');
  assert.equal(planCascade({ ...base, settled: false }), 'full', 'a cascade still moving renders the ordinary way');
  assert.equal(planCascade({ ...base, settled: false, poseSame: false }), 'full', 'no re-render while it moves');
}
{
  const light = new THREE.DirectionalLight();
  light.position.set(1, 2, 3); light.target.position.set(1.5, 1, 3.2);
  Object.assign(light.shadow.camera, { left: -50, right: 50, top: 50, bottom: -50, near: 1, far: 2000 });
  light.shadow.mapSize.set(2048, 2048);
  const a = writeCascadePose(light, new Float64Array(13));
  const b = writeCascadePose(light, new Float64Array(13));
  assert.ok(samePose(a, b));
  light.position.x += 0.09; // one texel of a 2048 map over a 190 m box
  assert.ok(!samePose(a, writeCascadePose(light, new Float64Array(13))), 'a snapped texel step is a new pose');
  light.position.x -= 0.09;
  light.shadow.camera.right = 51;
  assert.ok(!samePose(a, writeCascadePose(light, new Float64Array(13))), 'a regridded box is a new pose');
  light.shadow.camera.right = 50;
  light.shadow.mapSize.set(1024, 1024);
  assert.ok(!samePose(a, writeCascadePose(light, new Float64Array(13))), 'a resized map is a new pose');
}
{
  const r = { sig: 1, changedRun: 0, stillRun: 0, dynamic: false };
  assert.equal(stepCasterMotion(r, 1), 'none');
  assert.equal(stepCasterMotion(r, 2), 'changed', 'one change: re-render the static layer, stay static');
  assert.equal(STATIC_SHADOW_PROMOTE_FRAMES, 2);
  assert.equal(stepCasterMotion(r, 3), 'promote', 'a second consecutive change: the caster is moving, draw it every frame');
  assert.equal(stepCasterMotion(r, 4), 'none', 'a dynamic caster changing again costs no re-render');
  for (let i = 1; i < STATIC_SHADOW_DEMOTE_FRAMES; i++) assert.equal(stepCasterMotion(r, 4), 'none');
  assert.equal(stepCasterMotion(r, 4), 'demote', `still for ${STATIC_SHADOW_DEMOTE_FRAMES} frames: back to the static layer`);
  assert.equal(r.dynamic, false);
}
{
  const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial(), 4);
  mesh.castShadow = true;
  const fade = new THREE.InstancedBufferAttribute(new Float32Array(4), 1);
  mesh.geometry.setAttribute('aLodF', fade);
  const s0 = casterSignature(mesh);
  assert.equal(casterSignature(mesh), s0, 'the signature is a pure function of the caster');
  mesh.instanceMatrix.needsUpdate = true;
  const s1 = casterSignature(mesh);
  assert.notEqual(s1, s0, 'an instance write (a destruction, a topple step) changes the signature');
  fade.needsUpdate = true;
  const s2 = casterSignature(mesh);
  assert.notEqual(s2, s1, 'an instanced fade stream changes it');
  mesh.count = 3;
  const s3 = casterSignature(mesh);
  assert.notEqual(s3, s2, 'a count change does');
  mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(12), 3);
  mesh.instanceColor.needsUpdate = true;
  assert.equal(casterSignature(mesh), s3, 'colour streams never reach the depth pass');
  mesh.matrixWorld.elements[13] += 0.02;
  const s4 = casterSignature(mesh);
  assert.notEqual(s4, s3, 'a moved world matrix does (a moored hull)');
  setShadowCasterDynamicMask(mesh, 0b0011);
  const s5 = casterSignature(mesh);
  assert.notEqual(s5, s4, 'the router\'s dynamic cascade mask is part of what the cascade draws');
  setShadowCasterDynamicMask(mesh, null);
  mesh.material.needsUpdate = true;
  assert.notEqual(casterSignature(mesh), s4, 'a material version change does');
  mesh.castShadow = false;
  assert.notEqual(casterSignature(mesh), casterSignature(Object.assign(mesh, { castShadow: true })));
  // destruction (2026-10-07): a shape only the GPU changes (the structure mask on a props bucket) reaches the hash
  // through the owner's epoch, bumped on every frame it changes (world structureDamage(id).touchShadows())
  const s6 = casterSignature(mesh);
  mesh.userData.cotShadowEpoch = 1;
  const s7 = casterSignature(mesh);
  assert.notEqual(s7, s6, 'a shadow epoch bump does');
  assert.equal(casterSignature(mesh), s7, 'and holds until the next bump');
  mesh.userData.cotShadowEpoch = 2;
  assert.notEqual(casterSignature(mesh), s7);
  // the frame record's diagnosis (2026-10-08): the signature is its six parts combined, and each change moves its own part
  // alone (flags, geometry, material, matrix, instances, epoch)
  const parts = () => [...casterSignatureParts(mesh, new Uint32Array(6))];
  const moved = (mutate) => { const before = parts(); mutate(); const after = parts(); return after.map((v, i) => (v !== before[i] ? i : -1)).filter((i) => i >= 0); };
  assert.deepEqual(moved(() => setShadowCasterDynamicMask(mesh, 0b0101)), [0], 'the router\'s masks are flags');
  setShadowCasterDynamicMask(mesh, null);
  assert.deepEqual(moved(() => { fade.needsUpdate = true; }), [1], 'an instanced stream is geometry');
  assert.deepEqual(moved(() => { mesh.material.needsUpdate = true; }), [2]);
  assert.deepEqual(moved(() => { mesh.matrixWorld.elements[12] += 1; }), [3]);
  assert.deepEqual(moved(() => { mesh.instanceMatrix.needsUpdate = true; }), [4]);
  assert.deepEqual(moved(() => { mesh.userData.cotShadowEpoch = 3; }), [5]);
  assert.deepEqual(moved(() => {}), [], 'a pure function of the caster');
}

// ---------------------------------------------------------------------------------------------- the two passes

function fixture() {
  const scene = new THREE.Scene();
  const world = new THREE.Group();
  world.name = 'world-test';
  world.userData.matrixTraversalFrozen = true;
  const terrain = new THREE.Mesh(new THREE.PlaneGeometry(), new THREE.MeshStandardMaterial());
  terrain.castShadow = true; terrain.name = 'terrain';
  const trees = new THREE.InstancedMesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial(), 8);
  trees.castShadow = true; trees.name = 'trees';
  const props = new THREE.Group(); props.name = 'props';
  const hull = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial());
  hull.castShadow = true; hull.name = 'moored-hull';
  const crate = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial());
  crate.castShadow = true; crate.name = 'crate';
  props.add(hull, crate);
  world.add(terrain, trees, props);
  const tank = new THREE.Group(); tank.name = 'tank_1';
  const tankProxy = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial());
  tankProxy.castShadow = true; tankProxy.name = 'tank-proxy';
  tank.add(tankProxy);
  const light = new THREE.DirectionalLight();
  light.castShadow = true;
  Object.assign(light.shadow.camera, { left: -50, right: 50, top: 50, bottom: -50, near: 1, far: 2000 });
  light.shadow.mapSize.set(256, 256);
  light.shadow.autoUpdate = false;
  scene.add(world, tank, light, light.target);
  const live = new THREE.WebGLRenderTarget(256, 256, { depthTexture: new THREE.DepthTexture(256, 256) });
  light.shadow.map = live;
  const log = [];
  let copyFails = false;
  const renderer = {
    info: { render: { calls: 0 } },
    clear() { log.push({ kind: 'clear' }); },
    copyTextureToTexture(src, dst) {
      if (copyFails) throw new Error('blit refused');
      log.push({ kind: 'copy', from: src === live.depthTexture ? 'live' : 'cache', to: dst === live.depthTexture ? 'live' : 'cache' });
    },
    initRenderTarget(target) { log.push({ kind: 'init', width: target.width }); },
  };
  const realClear = renderer.clear;
  /** three's per-light render: a clear, then every visible caster drawn (one call each). */
  const render = () => {
    renderer.clear();
    const drawn = [];
    scene.traverseVisible((o) => { if (o.isMesh && o.castShadow) { drawn.push(o.name); renderer.info.render.calls++; } });
    log.push({ kind: 'render', drawn, cleared: renderer.clear === realClear, needsUpdate: light.shadow.needsUpdate });
    light.shadow.needsUpdate = false;
  };
  return { scene, world, terrain, trees, props, hull, crate, tank, tankProxy, light, live, log, renderer, render,
    failCopies() { copyFails = true; } };
}

function frame(f, cache, { forced = false, enabled = true, mutate = null } = {}) {
  mutate?.();
  cache.beginFrame({ scene: f.scene, lights: [f.light], forced, enabled });
  f.light.shadow.needsUpdate = true;
  f.log.length = 0;
  const handled = cache.renderCascade(f.renderer, f.render, [f.light], f.light, 0, f.scene, f.camera ?? new THREE.Camera());
  if (!handled) f.render();
  return { handled, log: f.log.slice() };
}

/** The frames a new pose must hold before the cache takes the cascade (ordinary renders). */
function settle(f, cache) {
  for (let i = 0; i < STATIC_SHADOW_SETTLE_FRAMES; i++) assert.equal(frame(f, cache).handled, false, 'settling: the ordinary render');
}

const renders = (log) => log.filter((e) => e.kind === 'render');
const copies = (log) => log.filter((e) => e.kind === 'copy').map((e) => `${e.from}>${e.to}`);

{
  const f = fixture();
  assert.ok(isStaticShadowRoot(f.world) && !isStaticShadowRoot(f.tank));
  const cache = createShadowStaticCache();
  assert.equal(STATIC_SHADOW_SETTLE_FRAMES, 2);
  settle(f, cache);
  let r = frame(f, cache);
  assert.equal(r.handled, true);
  let [staticPass, dynamicPass] = renders(r.log);
  assert.deepEqual(staticPass.drawn, ['terrain', 'trees', 'moored-hull', 'crate'], 'the static layer: the frozen world alone');
  assert.equal(staticPass.cleared, true, 'the static layer starts from a cleared map');
  assert.deepEqual(copies(r.log), ['live>cache'], 'the static depth is copied out once');
  assert.deepEqual(dynamicPass.drawn, ['tank-proxy'], 'the dynamic layer: every caster outside the frozen world');
  assert.equal(dynamicPass.cleared, false, 'the dynamic layer draws on the static depth: no clear');
  assert.equal(dynamicPass.needsUpdate, true, 'the dynamic pass re-arms the light three just rendered');
  for (const o of [f.world, f.tank, f.terrain, f.trees, f.props, f.hull, f.crate, f.tankProxy]) assert.equal(o.visible, true, `${o.name} restored`);
  assert.equal(f.renderer.clear.name, 'clear', 'the clear is restored');

  r = frame(f, cache);
  assert.deepEqual(renders(r.log).map((e) => e.drawn), [['tank-proxy']], 'a still frame draws only the dynamic casters');
  assert.deepEqual(copies(r.log), ['cache>live'], 'after the copy of the static depth back into the live map');
  assert.equal(cache.telemetry().reuses[0], 1);

  // a snapped pose change: the ordinary render while it moves, then one re-render once it holds
  r = frame(f, cache, { mutate: () => { f.light.position.x += 0.4; } });
  assert.equal(r.handled, false, 'the frame of the snap renders the ordinary way');
  assert.deepEqual(renders(r.log)[0].drawn, ['terrain', 'trees', 'moored-hull', 'crate', 'tank-proxy']);
  for (let i = 1; i < STATIC_SHADOW_SETTLE_FRAMES; i++) assert.equal(frame(f, cache).handled, false, 'and while it settles');
  r = frame(f, cache);
  assert.equal(renders(r.log).length, 2, 'held: the static layer is re-rendered at the new pose');
  assert.equal(cache.telemetry().lastRebuildReason, 'pose');
  // a camera on the move (a new snap every frame) never pays the two passes and the copy
  const before = cache.telemetry();
  for (let i = 0; i < 6; i++) {
    r = frame(f, cache, { mutate: () => { f.light.position.x += 0.4; } });
    assert.equal(r.handled, false, 'moving: the ordinary render');
    assert.deepEqual(copies(r.log), [], 'no copy while moving');
  }
  const after = cache.telemetry();
  assert.equal(after.unsettled - before.unsettled, 6);
  assert.equal(after.rebuilds[0], before.rebuilds[0], 'no re-render while moving');
  f.light.position.x -= 2.4;
  settle(f, cache);
  r = frame(f, cache);
  assert.equal(renders(r.log).length, 2, 'back at a held pose: one re-render');

  r = frame(f, cache, { mutate: () => { f.trees.instanceMatrix.needsUpdate = true; } });
  assert.equal(renders(r.log).length, 2, 'a destroyed instance re-renders the static layer');
  assert.equal(cache.telemetry().lastRebuildReason, 'content');
  r = frame(f, cache);
  assert.equal(renders(r.log).length, 1, 'one change is one re-render');

  // a forced frame redraws every cascade the ordinary way (2026-10-08: a shot-mode page forces every frame, and the cache's
  // two passes and copy for a layer the next forced frame discards cost 4.4 ms of GPU a frame), then one re-render
  r = frame(f, cache, { forced: true });
  assert.equal(r.handled, false, 'a forced frame renders the ordinary way');
  assert.deepEqual(renders(r.log).map((e) => e.drawn), [['terrain', 'trees', 'moored-hull', 'crate', 'tank-proxy']]);
  assert.deepEqual(copies(r.log), [], 'no copy on a forced frame');
  r = frame(f, cache, { forced: true });
  assert.equal(r.handled, false, 'nor on the forced frames after it');
  assert.equal(cache.telemetry().forcedFrames, 2);
  r = frame(f, cache);
  assert.equal(renders(r.log).length, 2, 'the first unforced frame re-renders the static layer, once');
  assert.equal(cache.telemetry().lastRebuildReason, 'forced');
  r = frame(f, cache);
  assert.equal(renders(r.log).length, 1, 'and the next reuses it');

  // the moored hull bobs every frame: first one re-render, then it leaves the static layer for good
  const bob = () => { f.hull.position.y += 0.01; f.hull.updateMatrixWorld(); };
  r = frame(f, cache, { mutate: bob });
  assert.equal(renders(r.log).length, 2);
  r = frame(f, cache, { mutate: bob });
  [staticPass, dynamicPass] = renders(r.log);
  assert.deepEqual(staticPass.drawn, ['terrain', 'trees', 'crate'], 'the promoted hull is no longer part of the static layer');
  assert.deepEqual(dynamicPass.drawn, ['moored-hull', 'tank-proxy'], 'it is drawn every frame on top, with the hulls');
  for (let i = 0; i < 5; i++) {
    r = frame(f, cache, { mutate: bob });
    assert.deepEqual(renders(r.log).map((e) => e.drawn), [['moored-hull', 'tank-proxy']], 'a dynamic world caster moving costs no re-render');
  }
  assert.equal(cache.telemetry().promoted, 1);
  assert.equal(f.props.visible && f.terrain.visible && f.crate.visible, true, 'the static cover is restored after the dynamic pass');
  for (let i = 0; i < STATIC_SHADOW_DEMOTE_FRAMES - 1; i++) frame(f, cache);
  r = frame(f, cache);
  assert.equal(renders(r.log).length, 2, 'once still, the hull rejoins the static layer (one re-render)');
  assert.deepEqual(renders(r.log)[0].drawn, ['terrain', 'trees', 'moored-hull', 'crate']);
  assert.equal(cache.telemetry().demotions, 1);

  // a reuse always copies the static layer back (the live map may hold a render the cache did not make: the
  // deployment warm, the covered prime, a second render in a frame)
  f.tank.visible = false;
  frame(f, cache);
  r = frame(f, cache);
  assert.deepEqual(copies(r.log), ['cache>live'], 'even after a dynamic pass that drew nothing');
  f.tank.visible = true;

  // arming: one render per cascade per lighting update
  f.light.shadow.needsUpdate = true;
  assert.equal(cache.renderCascade(f.renderer, f.render, [f.light], f.light, 0, f.scene, new THREE.Camera()), false,
    'a second render in the same frame is the ordinary render');
  cache.disarm();
  r = frame(f, cache, { enabled: false });
  assert.equal(r.handled, false, '__SHADOW_DEBUG.noStaticCache: the ordinary render');
  r = frame(f, cache);
  assert.equal(renders(r.log).length, 2, 're-enabled: the static layer is rebuilt before it is trusted (the pose held throughout)');

  // a reallocated map (preset change): a new copy target of the new size
  const resized = new THREE.WebGLRenderTarget(128, 128, { depthTexture: new THREE.DepthTexture(128, 128) });
  f.light.shadow.map = resized;
  f.light.shadow.mapSize.set(128, 128);
  r = frame(f, cache); // the map size is part of the pose: this frame and the next settle
  assert.equal(r.handled, false);
  assert.ok(r.log.some((e) => e.kind === 'init' && e.width === 128), 'the copy target follows the live map size');
  for (let i = 1; i < STATIC_SHADOW_SETTLE_FRAMES; i++) assert.equal(frame(f, cache).handled, false);
  r = frame(f, cache);
  assert.equal(renders(r.log).length, 2);
  f.light.shadow.map = null;
  r = frame(f, cache);
  assert.equal(r.handled, false, 'a light without its map renders the ordinary way (three allocates it)');

  // a refused blit fails open for the session
  f.light.shadow.map = f.live;
  f.light.shadow.mapSize.set(256, 256);
  settle(f, cache);
  f.failCopies();
  r = frame(f, cache);
  assert.equal(r.handled, true);
  const last = renders(r.log).at(-1);
  assert.deepEqual(last.drawn, ['terrain', 'trees', 'moored-hull', 'crate', 'tank-proxy'], 'the failed frame renders every caster');
  assert.ok(cache.telemetry().failed);
  r = frame(f, cache);
  assert.equal(r.handled, false, 'and the cache stays off');
  cache.dispose();
}

{
  // no frozen world root (the Garage, a sandbox): never armed
  const f = fixture();
  f.world.userData.matrixTraversalFrozen = false;
  const cache = createShadowStaticCache();
  assert.equal(frame(f, cache).handled, false);
}

// ---------------------------------------------------------------------------------------------- nested static roots
// (battle-spikes-253) a dynamic root's static subtrees (the fx group's settled rubble): their casters join the static
// layer, the root's other children stay dynamic; the structure's epoch and the root's visibility re-render it
{
  const f = fixture();
  const fx = new THREE.Group(); fx.name = 'fx'; fx.userData.staticShadowNest = true;
  const settled = new THREE.Group(); settled.name = 'fx-settled'; settled.userData.staticShadowRoot = true;
  const face = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial());
  face.castShadow = true; face.name = 'fracture-face';
  face.userData.cotShadowEpochOf = f.crate; // drawn under its structure's mask: the crate stands in for its spans
  const body = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial());
  body.castShadow = true; body.name = 'fracture-body';
  settled.add(face);
  fx.add(settled, body);
  f.scene.add(fx);
  assert.ok(isStaticShadowRoot(settled) && !isStaticShadowRoot(fx));
  const cache = createShadowStaticCache();
  settle(f, cache);
  let r = frame(f, cache);
  let [staticPass, dynamicPass] = renders(r.log);
  assert.deepEqual(staticPass.drawn, ['terrain', 'trees', 'moored-hull', 'crate', 'fracture-face'], 'the settled rubble in the static layer');
  assert.deepEqual(dynamicPass.drawn, ['tank-proxy', 'fracture-body'], 'the falling body stays dynamic');
  for (const o of [fx, settled, face, body]) assert.equal(o.visible, true, `${o.name} restored`);
  r = frame(f, cache);
  assert.deepEqual(renders(r.log).map((e) => e.drawn), [['tank-proxy', 'fracture-body']], 'a still frame: the rubble from the copy');
  // the structure's mask reshapes it (the seam bumps its spans' epoch): the face's static shadow is re-rendered
  r = frame(f, cache, { mutate: () => { f.crate.userData.cotShadowEpoch = (f.crate.userData.cotShadowEpoch ?? 0) + 1; } });
  assert.equal(renders(r.log).length, 2, 'its structure\'s epoch re-renders the static layer');
  assert.equal(frame(f, cache).log.filter((e) => e.kind === 'render').length, 1, 'once');
  // the fx root hidden (the killcam): the rubble's shadow goes with it, and comes back
  r = frame(f, cache, { mutate: () => { fx.visible = false; } });
  [staticPass] = renders(r.log);
  assert.equal(renders(r.log).length, 2, 'hiding the fx root re-renders the static layer');
  assert.ok(!staticPass.drawn.includes('fracture-face'), 'without the hidden rubble');
  assert.equal(frame(f, cache).log.filter((e) => e.kind === 'render').length, 1);
  r = frame(f, cache, { mutate: () => { fx.visible = true; } });
  assert.ok(renders(r.log)[0].drawn.includes('fracture-face'), 'shown again, it is back in the static layer');
  // the A/B switch: __SHADOW_DEBUG.noNestedRoots keeps the fx root whole and dynamic
  globalThis.window = { __SHADOW_DEBUG: { noNestedRoots: true } };
  try {
    const plain = createShadowStaticCache();
    settle(f, plain);
    r = frame(f, plain);
    [staticPass, dynamicPass] = renders(r.log);
    assert.ok(!staticPass.drawn.includes('fracture-face') && dynamicPass.drawn.includes('fracture-face'), 'switched off: the rubble draws every frame');
  } finally { delete globalThis.window; }
}
// (round 2 U31) a nest inside the nest: the fx root holds its lights and the veil its visuals are made under (the
// killcam's suppression hides the veil): the settled rubble under the veil still joins the static layer, and the veil
// hidden takes it and the falling body out of both layers
{
  const f = fixture();
  const fx = new THREE.Group(); fx.name = 'fx'; fx.userData.staticShadowNest = true;
  const veil = new THREE.Group(); veil.name = 'fx-replay-veil'; veil.userData.staticShadowNest = true;
  const settled = new THREE.Group(); settled.name = 'fx-settled'; settled.userData.staticShadowRoot = true;
  const face = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial());
  face.castShadow = true; face.name = 'fracture-face';
  face.userData.cotShadowEpochOf = f.crate;
  const body = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial());
  body.castShadow = true; body.name = 'fracture-body';
  settled.add(face);
  veil.add(settled, body);
  fx.add(veil);
  f.scene.add(fx);
  const cache = createShadowStaticCache();
  settle(f, cache);
  let r = frame(f, cache);
  let [staticPass, dynamicPass] = renders(r.log);
  assert.deepEqual(staticPass.drawn, ['terrain', 'trees', 'moored-hull', 'crate', 'fracture-face'], 'the rubble under the veil in the static layer');
  assert.deepEqual(dynamicPass.drawn, ['tank-proxy', 'fracture-body'], 'the falling body under the veil stays dynamic');
  r = frame(f, cache);
  assert.deepEqual(renders(r.log).map((e) => e.drawn), [['tank-proxy', 'fracture-body']], 'a still frame: the rubble from the copy');
  r = frame(f, cache, { mutate: () => { veil.visible = false; } });
  [staticPass, dynamicPass] = renders(r.log);
  assert.ok(!staticPass.drawn.includes('fracture-face') && !dynamicPass.drawn.includes('fracture-body'), 'the veil hidden: neither layer draws it');
  r = frame(f, cache, { mutate: () => { veil.visible = true; } });
  assert.ok(renders(r.log)[0].drawn.includes('fracture-face'), 'shown again, the rubble is back in the static layer');
}

// ---------------------------------------------------------------------------------------------- scoped re-renders
// (battle-spikes-253) a bounded content change re-renders only the cascades whose box its bounds meet
{
  const scene = new THREE.Scene();
  const world = new THREE.Group(); world.name = 'world-scoped'; world.userData.matrixTraversalFrozen = true;
  const pool = new THREE.InstancedMesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial(), 4);
  pool.castShadow = true; pool.name = 'pool';
  const place = (i, x) => { pool.setMatrixAt(i, new THREE.Matrix4().makeTranslation(x, 0, 0)); pool.instanceMatrix.needsUpdate = true; };
  place(0, 0); place(1, 2); place(2, 500); place(3, 502);
  const plank = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial());
  plank.castShadow = true; plank.name = 'plank'; plank.position.set(500, 0, 3);
  world.add(pool, plank);
  scene.add(world);
  // two cascades 500 m apart, each a 40 m box seen from up-sun (cascade 0 over x = 0, cascade 1 over x = 500)
  const lights = [0, 500].map((x) => {
    const light = new THREE.DirectionalLight();
    light.castShadow = true; light.position.set(x + 30, 60, 20); light.target.position.set(x, 0, 0);
    Object.assign(light.shadow.camera, { left: -20, right: 20, top: 20, bottom: -20, near: 1, far: 200 });
    light.shadow.mapSize.set(64, 64); light.shadow.autoUpdate = false;
    light.shadow.map = new THREE.WebGLRenderTarget(64, 64, { depthTexture: new THREE.DepthTexture(64, 64) });
    scene.add(light, light.target);
    return light;
  });
  const renderer = { clear() {}, copyTextureToTexture() {}, initRenderTarget() {} };
  const cache = createShadowStaticCache();
  // (a change and a still frame: two changed frames in a row promote the caster to the dynamic layer)
  const step = (mutate) => {
    if (mutate) { step(); mutate(); }
    world.updateMatrixWorld(true);
    cache.beginFrame({ scene, lights, forced: false, enabled: true });
    lights.forEach((light, i) => {
      light.shadow.needsUpdate = true;
      cache.renderCascade(renderer, () => { light.shadow.needsUpdate = false; }, [light], light, i, scene, new THREE.Camera());
    });
    const r = cache.frameRecord;
    return { rebuilt: r.rebuildMask, reused: r.reuseMask, kept: r.keptMask, content: r.content };
  };
  for (let i = 0; i < STATIC_SHADOW_SETTLE_FRAMES; i++) step();
  assert.equal(step().rebuilt, 3, 'both copies taken');
  assert.equal(step().reused, 3);
  let r = step(() => place(0, 0.5));
  assert.deepEqual([r.rebuilt, r.kept], [3, 0], 'an instanced caster\'s first change re-renders every cascade (its snapshot taken)');
  r = step(() => place(1, 2.5));
  assert.deepEqual([r.rebuilt, r.reused, r.kept, r.content], [1, 2, 2, 'instances'], 'an instance moved by cascade 0: cascade 0 alone');
  r = step(() => place(2, 499.5));
  assert.deepEqual([r.rebuilt, r.reused, r.kept], [2, 1, 1], 'one by cascade 1: cascade 1 alone');
  r = step(() => { pool.count = 3; });
  assert.deepEqual([r.rebuilt, r.kept], [2, 1], 'an instance hidden by the count: where it stood');
  r = step(() => { pool.instanceMatrix.needsUpdate = true; });
  assert.deepEqual([r.rebuilt, r.reused, r.kept], [0, 3, 3], 'a version bumped with no matrix changed re-renders nothing');
  r = step(() => { plank.layers.enable(3); });
  assert.deepEqual([r.rebuilt, r.kept, r.content], [2, 1, 'flags'], 'a caster\'s flags (its matrix held): where it stands');
  r = step(() => { plank.castShadow = false; });
  assert.deepEqual([r.rebuilt, r.kept], [3, 0], 'a cast flag turned off is structure: every cascade');
  plank.castShadow = true; step();
  r = step(() => { plank.geometry = new THREE.BoxGeometry(2, 2, 2); });
  assert.deepEqual([r.rebuilt, r.kept, r.content], [3, 0, 'geometry'], 'a geometry change cannot be bounded: every cascade');
  r = step(() => { pool.visible = false; });
  assert.deepEqual([r.rebuilt, r.kept], [3, 0], 'a visibility flip: every cascade');
  assert.ok(cache.telemetry().scopedKept >= 6, 'the kept cascades counted');
}

// ---------------------------------------------------------------------------------------------- the router

{
  const camera = new THREE.PerspectiveCamera();
  const scene = new THREE.Scene();
  const lights = [new THREE.DirectionalLight(), new THREE.DirectionalLight()];
  lights.forEach((l, i) => registerShadowCascadeCamera(l.shadow.camera, i));
  const seen = [];
  const renderer = { shadowMap: { render(ls) { seen.push(['three', ls.length]); } } };
  routeShadowOnlyLayer(renderer);
  const calls = [];
  setShadowCascadeCache({ renderCascade(r, render, single, light, index) {
    calls.push([r === renderer, index]);
    if (index === 0) { render(single, scene, camera); return true; }
    return false;
  } });
  renderer.shadowMap.render(lights, scene, camera);
  setShadowCascadeCache(null);
  assert.deepEqual(calls, [[true, 0], [true, 1]], 'the router offers every cascade to the cache with its renderer');
  assert.deepEqual(seen, [['three', 1], ['three', 1]], 'a declined cascade still renders the ordinary way, one light at a time');
  seen.length = 0;
  renderer.shadowMap.render([lights[0]], scene, camera);
  assert.deepEqual(seen, [['three', 1]], 'a single-light render (the deployment warm) never consults the cache');
}

// lighting.ts arms the cache last in its update, after the caster masks it hashes, and disarms on a dormant frame
{
  const lighting = await readFile(new URL('./lighting.ts', import.meta.url), 'utf8');
  assert.match(lighting, /evaluateCasterProfiles\(false\);\s*if \(!staticShadowCacheRequested && scene\.children\.some\(isFrozenWorldRoot\)\) requestStaticShadowCache\(\);\s*\/\/ last:[^\n]*\n\s*staticShadowCache\?\.beginFrame\(/,
    'the cache hashes the static content after this frame\'s caster profiles');
  assert.match(lighting, /consumeDormantOrPrimedFrame\(force\)\) \{ staticShadowCache\?\.disarm\(\); return; \}/);
  // the module loads with the first battle world, outside the boot entry (tools/bundle-budget.mjs), on every tier
  assert.match(lighting, /let staticShadowCacheRequested = false;/, 'every tier asks, the phones too (phone-290)');
  assert.match(lighting, /import\('\.\/shadowStaticCache\.ts'\)\.then\(\(module\) => \{\s*staticShadowCache = module\.createShadowStaticCache\(\);\s*setShadowCascadeCache\(staticShadowCache\);/);
  assert.doesNotMatch(lighting, /^import \{[^}]*\} from '\.\/shadowStaticCache\.ts';/m, 'no static import pulls the cache into the entry');
  assert.match(lighting, /const isFrozenWorldRoot = \(object: THREE\.Object3D\): boolean => object\.userData\.matrixTraversalFrozen === true;/,
    'the trigger is the same frozen world root the cache partitions on');
  assert.equal(isStaticShadowRoot({ userData: { matrixTraversalFrozen: true } }), true);
  assert.match(lighting, /function forceAllCascades\(\): void \{[\s\S]{0,80}staticShadowCache\?\.invalidate\('force'\)/);
  assert.match(lighting, /invalidateShadowMaps\(\): void \{[\s\S]{0,140}staticShadowCache\?\.dispose\(\)/);
}

// the frame record (2026-10-08, the coordinator's ask after fifo2's latch audit: a static view paid c0+c1 0.4 ms reused
// or 5 ms rebuilt, at random per page and visit): what each cascade did at each lighting update and why — one live
// record, rewritten every update, read by the cost probes before the next one
{
  const f = fixture();
  const cache = createShadowStaticCache();
  const rec = cache.frameRecord;
  frame(f, cache);
  assert.deepEqual([rec.frame, rec.fullMask, rec.unsettledMask, rec.moveMask], [1, 1, 1, 0],
    'the first render: the ordinary way, unsettled; a cascade\'s first pose is no move');
  assert.equal(rec.content, 'initial', 'the first hash of the static world');
  frame(f, cache);
  assert.deepEqual([rec.unsettledMask, rec.content], [1, ''], 'settling: the ordinary render, unsettled');
  for (let i = 2; i < STATIC_SHADOW_SETTLE_FRAMES; i++) frame(f, cache);
  frame(f, cache);
  assert.deepEqual([rec.rebuildMask, rec.reason], [1, 'cold'], 'the first copy');
  frame(f, cache);
  assert.deepEqual([rec.reuseMask, rec.rebuildMask, rec.fullMask, rec.reason, rec.content], [1, 0, 0, '', ''], 'a still frame reuses, for no reason');
  assert.equal(cache.frameRecord, rec, 'one live record');
  // a snap: the pose moves (the field and the step named), the cascade settles the ordinary way, then one re-render
  frame(f, cache, { mutate: () => { f.light.position.x += 0.4; } });
  assert.deepEqual([rec.moveMask, rec.moveField, rec.unsettledMask, rec.reuseMask], [1, 0, 1, 0]);
  assert.ok(Math.abs(rec.moveDelta - 0.4) < 1e-9, 'the step');
  for (let i = 1; i < STATIC_SHADOW_SETTLE_FRAMES; i++) frame(f, cache);
  frame(f, cache);
  assert.deepEqual([rec.rebuildMask, rec.reason, rec.poseField, rec.moveMask], [1, 'pose', 0, 0], 'held: rebuilt for its pose');
  assert.ok(Math.abs(rec.poseDelta - 0.4) < 1e-9, 'the step from the copy\'s pose');
  // the static content: what changed, in which caster
  frame(f, cache, { mutate: () => { f.trees.instanceMatrix.needsUpdate = true; } });
  assert.deepEqual([rec.reason, rec.content, rec.changed], ['content', 'instances', 'trees']);
  frame(f, cache, { mutate: () => { f.crate.material.needsUpdate = true; } });
  assert.deepEqual([rec.content, rec.changed], ['material', 'crate']);
  frame(f, cache, { mutate: () => { f.terrain.geometry.attributes.position.needsUpdate = true; } });
  assert.deepEqual([rec.content, rec.changed], ['geometry', 'terrain']);
  frame(f, cache, { mutate: () => { f.crate.position.x += 1; f.crate.updateMatrixWorld(); } });
  assert.deepEqual([rec.content, rec.changed], ['matrix', 'crate']);
  frame(f, cache, { mutate: () => { f.crate.position.x -= 1; f.crate.updateMatrixWorld(); } });
  assert.deepEqual([rec.content, rec.changed, cache.telemetry().promoted], ['matrix', 'crate', 1], 'the second consecutive change promotes it, still named');
  frame(f, cache);
  assert.equal(rec.content, '', 'a promoted caster at rest changes nothing');
  frame(f, cache, { mutate: () => { f.crate.material.needsUpdate = true; } });
  assert.equal(rec.content, '', 'nor while it changes (it draws with the dynamic layer)');
  // destruction's shadow epoch (structureDamage touchShadows) names itself
  frame(f, cache, { mutate: () => { f.trees.userData.cotShadowEpoch = 1; } });
  assert.deepEqual([rec.content, rec.changed], ['epoch', 'trees']);
  const late = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial());
  late.name = 'late-caster'; late.castShadow = true; f.props.add(late); late.updateMatrixWorld();
  frame(f, cache);
  assert.deepEqual([rec.content, rec.changed], ['insert', 'late-caster'], 'a caster that arrives late');
  frame(f, cache, { mutate: () => { late.visible = false; } });
  assert.deepEqual([rec.content, rec.changed], ['structure', ''], 'a visibility flip no caster step names');
  frame(f, cache, { forced: true });
  assert.deepEqual([rec.forced, rec.reason, rec.rebuildMask, rec.reuseMask, rec.fullMask], [true, 'forced', 0, 0, 0],
    'a forced frame: the ordinary render, the cache unarmed');
  frame(f, cache);
  assert.deepEqual([rec.forced, rec.reason, rec.rebuildMask], [false, 'forced', 1], 'the first unforced frame re-renders for them');
  // the promoted crate, still since its promotion, rejoins the static layer: named as a demotion
  let waited = 0;
  while (rec.content !== 'demote' && waited < STATIC_SHADOW_DEMOTE_FRAMES + 2) { frame(f, cache); waited++; }
  assert.deepEqual([rec.content, rec.changed, rec.reason, cache.telemetry().demotions], ['demote', 'crate', 'content', 1]);
  // its material changed while it was dynamic: its next change, a move, is named as the move (its parts followed it)
  frame(f, cache, { mutate: () => { f.crate.position.x += 1; f.crate.updateMatrixWorld(); } });
  assert.deepEqual([rec.content, rec.changed], ['matrix', 'crate'], 'a dynamic caster\'s parts follow it');
  frame(f, cache, { enabled: false });
  assert.deepEqual([rec.reason, rec.rebuildMask, rec.reuseMask], ['disabled', 0, 0]);
  const t = cache.telemetry();
  assert.deepEqual([t.reasons.cold, t.reasons.pose, t.reasons.forced], [1, 1, 1]);
  assert.equal(t.reasons.content, 10, 'one re-render per content change');
  assert.deepEqual(t.contentKinds,
    { initial: 1, instances: 1, material: 1, geometry: 1, matrix: 3, epoch: 1, insert: 1, structure: 1, demote: 1 });
  assert.equal(Object.values(t.reasons).reduce((a, v) => a + v, 0), t.rebuilds[0], 'every re-render has its reason');
}

// ---------------------------------------------------------------------------------------------- the partition's lifetime
// (roster-growth-279) no lighting update keeps the scene's last children: an arming one refills the partition from the
// scene, and one that arms nothing (the Garage's dormant lighting disarms every frame; a disabled or a forced frame)
// drops it: the partition held the last battle's tanks (their geometry and paint
// canvases) through the Garage until the next battle. Control: a cache that keeps its partition keeps the tank alive.
v8.setFlagsFromString('--expose-gc');
const collect = vm.runInNewContext('gc');
const settleGc = async () => { for (let i = 0; i < 3; i++) { await new Promise((done) => setTimeout(done, 0)); collect(); } };
for (const garage of ['armed', 'disarm', 'disabled', 'forced']) {
  const f = fixture();
  const cache = createShadowStaticCache();
  settle(f, cache);
  assert.equal(frame(f, cache).handled, true);
  let ref = null;
  (() => {
    const battleTank = new THREE.Group(); battleTank.name = 'battle-tank';
    const hull = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial());
    hull.castShadow = true; hull.name = 'battle-hull';
    battleTank.add(hull);
    f.scene.add(battleTank);
    const r = frame(f, cache);
    assert.ok(renders(r.log).at(-1).drawn.includes('battle-hull'), 'the battle draws its tank in the dynamic layer');
    f.scene.remove(battleTank); // the Garage return disposes and detaches it
    ref = new WeakRef(battleTank);
  })();
  if (garage === 'disarm') cache.disarm();
  else if (garage === 'armed') cache.beginFrame({ scene: f.scene, lights: [f.light], forced: false, enabled: true });
  else frame(f, cache, garage === 'disabled' ? { enabled: false } : { forced: true });
  await settleGc();
  assert.equal(ref.deref(), undefined, `${garage}: the cache keeps no caster the scene let go`);
  // the next frames draw what they drew before: the partition is refilled before any cascade reads it
  const r = frame(f, cache);
  assert.equal(r.handled, true, `${garage}: the next frame takes the cascade`);
  const passes = renders(r.log);
  // a disarm left the copy valid (reuse: the dynamic layer alone); a disabled or forced frame re-renders the static layer
  assert.equal(passes.length, garage === 'disabled' || garage === 'forced' ? 2 : 1);
  if (passes.length === 2) assert.deepEqual(passes[0].drawn, ['terrain', 'trees', 'moored-hull', 'crate']);
  assert.deepEqual(passes.at(-1).drawn, ['tank-proxy'], 'the dynamic layer: the scene\'s own casters, as before');
}
{
  // the control: the same tank, held by a partition nothing dropped (the scene's children as an armed frame saw them)
  const f = fixture();
  const kept = [];
  let ref = null;
  (() => {
    const battleTank = new THREE.Group();
    f.scene.add(battleTank);
    kept.push(...f.scene.children);
    f.scene.remove(battleTank);
    ref = new WeakRef(battleTank);
  })();
  await settleGc();
  assert.ok(ref.deref(), 'control: a kept partition keeps the tank alive, so the pin above can fail');
  assert.ok(kept.length);
}

// (roster-growth-279) the casters a battle left: a released world root whose moving crate was promoted, its children in
// the cover lists. The Garage's dormant lighting only disarms, which keeps the cover and the promoted (the control: the
// world stays reachable); releaseCasters (run at the battle scope's end, lighting.ts) lets it go, and the next frames
// draw as a fresh cache's do.
for (const release of [false, true]) {
  const f = fixture();
  const cache = createShadowStaticCache();
  settle(f, cache);
  frame(f, cache);
  let ref = null;
  (() => {
    for (let i = 0; i < 3; i++) frame(f, cache, { mutate: () => { f.crate.position.x += 1; f.crate.updateMatrixWorld(); } });
    assert.ok(cache.telemetry().promoted >= 1, 'setup: the moving crate is promoted');
    f.scene.remove(f.world); // the world released at the Garage
    ref = new WeakRef(f.world);
    for (const key of ['world', 'terrain', 'trees', 'props', 'hull', 'crate']) delete f[key];
  })();
  cache.disarm(); // the Garage's dormant lighting
  if (release) cache.releaseCasters();
  await settleGc();
  if (!release) { assert.ok(ref.deref(), 'control: disarm alone keeps the released world\'s casters (cover, promoted)'); continue; }
  assert.equal(ref.deref(), undefined, 'releaseCasters: the released world is unreachable through the cache');
  assert.equal(cache.telemetry().promoted, 0, 'and nothing stays promoted');
  // the first frame on the next scene draws every caster it has (the ordinary render, or the cache's static rebuild and its
  // dynamic layer): nothing of the scene is left out by the release
  const g = fixture();
  const first = renders(frame(g, cache).log).flatMap((p) => p.drawn).sort();
  assert.deepEqual(first, ['crate', 'moored-hull', 'tank-proxy', 'terrain', 'trees'], 'the next frame draws all of the scene\'s casters');
}

console.log('shadow static cache: pose/content invalidation, forced frames the ordinary way, two-pass render, promotion and demotion, the settle rule, arming, fail-open, router, the frame record, the partition lifetime PASS');
