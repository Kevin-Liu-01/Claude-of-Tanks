import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { box, jitterUV } from './propGeometry.ts';
import { roughenChunk } from './maps/regional/ruinGrammar.ts'; // (props census #7 moved the masonry roughening out of props.ts)
import { craterEjectaPiece } from './maps/groundDressing.ts';
import { boxClearOfPoints, boxClearOfRoadCore, shiftClearOfRoadCore } from './roadFootprint.ts';
import { terrainNearMeshHeightAt } from './terrain.ts';
import { placeWreckCollision, placeWreckShellCollision } from './wreckCollision.ts';
import { polygonGap, shapePolygons } from './parkedVehicleSeparation.ts';
import { WRECK_STATES, WRECK_VIEW_M, statesForSite, wreckLook } from './wreckStates.ts';
import { assertNoBuildScopeOpen } from './maps/buildScopes.ts';
import { PROPS_PHASE_LABELS, PROPS_PROGRESS_SCALE, propsPhaseOf, propsProgress, propsWreckLabel } from './propsProgress.ts';
import { sourceSlice } from '../../tools/source-slice.test-support.mjs';

// Execute the actual public scheduling wrapper with an owned generator fixture.
// Geometry/output equivalence is separately checked by the whole-world profile;
// this test isolates awaited failure and IteratorClose propagation.
const source = readFileSync(new URL('./props.ts', import.meta.url), 'utf8');
// (b44) props.ts contactDarkeningMaterial and its shader-anchor helper, sliced and evaluated over the real THREE
function contactMaterialFromSource() {
  const slice = (head, tail) => {
    const at = source.indexOf(head), end = source.indexOf(tail, at);
    assert.ok(at >= 0 && end > at, `props.ts: ${head}`);
    return source.slice(at, end + tail.length);
  };
  return new Function('THREE', stripTypeScriptTypes(slice('function _mustReplace(src: string, anchor: string, replacement: string): string {', '\n}\n')
    + slice('function contactDarkeningMaterial(tex: THREE.Texture): THREE.MeshBasicMaterial {', '\n  return mat;\n}\n')) + '\nreturn contactDarkeningMaterial;')(THREE);
}
const start = source.indexOf('export async function createPropsAsync(');
const end = source.indexOf('\nfunction* propsBuildSteps(', start);
assert.ok(start >= 0 && end > start);
const wrapper = stripTypeScriptTypes(source.slice(start, end)).replace('export ', '');
function fixture(steps, acquire = async () => {}, close = () => {}, workerClient = null,
  now = () => performance.now(),
  mainBake = function* () { throw new Error('unexpected main-thread wreck bake'); },
  bar = { PROPS_PHASE_LABELS, PROPS_PROGRESS_SCALE, propsPhaseOf, propsProgress, propsWreckLabel }) {
  const events = [], runtime = {}, args = [];
  const nested = (function* () {
    try {
      for (const step of steps) { events.push(['work', step]); yield step; }
      events.push(['complete']);
      return runtime;
    } finally { events.push(['closed']); close(); }
  })();
  function* build(...values) {
    args.push(values);
    return yield* nested;
  }
  // (2026-11-02 audit R1) the wrapper asserts no kit build scope is open at a slice (maps/buildScopes.ts)
  const run = new Function('propsBuildSteps', 'ensureTankBuilder', 'Worker', 'createWreckBakeClient', 'performance',
    'bakeTankWreckSteps', 'assertNoBuildScopeOpen', 'PROPS_PHASE_LABELS', 'PROPS_PROGRESS_SCALE', 'propsPhaseOf', 'propsProgress',
    'propsWreckLabel',
    wrapper + '\nreturn createPropsAsync;')(build, acquire,
    workerClient ? function Worker() {} : undefined, () => workerClient, { now }, mainBake, assertNoBuildScopeOpen,
    bar.PROPS_PHASE_LABELS, bar.PROPS_PROGRESS_SCALE, bar.propsPhaseOf, bar.propsProgress, bar.propsWreckLabel ?? propsWreckLabel);
  return { run, events, runtime, args };
}

function deferred() {
  let resolve, reject;
  const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}
const flush = async () => { for (let i = 0; i < 12; i++) await Promise.resolve(); };

// All clocks are page-clock elapsed intervals, not CPU samples. The worker
// interval includes its checkpoint; adding the two would double-count 7ms.
{
  let clock = 100, disposed = 0;
  const sliceTick = deferred(), beforeCheckpoint = deferred(), checkpointTick = deferred();
  const afterCheckpoint = deferred(), enteredBake = deferred(), enteredCheckpoint = deferred();
  const request = { specId: 't90am', options: {}, result: null }, baked = {};
  const client = {
    prepare() {}, dispose() { disposed++; },
    async bake(id, options, checkpoint) {
      enteredBake.resolve();
      await beforeCheckpoint.promise;
      const pending = checkpoint();
      assert.equal(pending, checkpointTick.promise, 'observer retains original pacing promise identity');
      enteredCheckpoint.resolve();
      await pending;
      await afterCheckpoint.promise;
      return baked;
    },
  };
  const steps = { *[Symbol.iterator]() {
    clock += 2; yield { fine: true };
    clock += 3; yield { fine: true, progress: false, wreckBake: request };
    clock += 2;
  } };
  const f = fixture(steps, undefined, undefined, client, () => clock);
  const ticks = [];
  const result = f.run({}, {}, 2002, null, i => {
    ticks.push(i);
    if (ticks.length === 1) return sliceTick.promise;
    if (ticks.length === 2) return checkpointTick.promise;
    clock += 4;
  }, true);
  assert.equal(clock, 102);
  clock = 107; sliceTick.resolve();
  await enteredBake.promise;
  assert.equal(clock, 110);
  clock = 130; beforeCheckpoint.resolve();
  await enteredCheckpoint.promise;
  clock = 137; checkpointTick.resolve();
  await flush();
  assert.equal(request.result, null, 'held bake never advances the generator');
  clock = 150; afterCheckpoint.resolve();
  const runtime = await result;
  const timing = runtime._buildDetail.awaitTimings;
  assert.equal(runtime._buildDetail.synchronousMs, 7);
  assert.deepEqual(timing.sliceTicks, { count: 2, totalMs: 9, maxMs: 5 });
  assert.deepEqual(timing.wreckCheckpoints, { count: 1, totalMs: 7, maxMs: 7 });
  assert.deepEqual(timing.wreckBakes, { count: 1, totalMs: 40, maxMs: 40 });
  assert.deepEqual(timing.builderImports, { count: 0, totalMs: 0, maxMs: 0 });
  assert.deepEqual(timing.wreckRows, [{ specId: 't90am', startMs: 110, endMs: 150,
    elapsedMs: 40, includedCheckpointMs: 7 }]);
  assert.equal(timing.wreckRowsDropped, 0);
  assert.equal(clock - 100, 7 + timing.sliceTicks.totalMs + timing.wreckBakes.totalMs);
  assert.deepEqual(ticks, [3, 3, 3], 'one progress step: propsProgress(1) of 1000');
  assert.equal(request.result, baked);
  assert.equal(disposed, 1);
}
{
  let clock = 20;
  const imported = deferred();
  const f = fixture([{ tankBuilder: 't90am', fine: true }], () => imported.promise,
    undefined, null, () => clock);
  const pending = f.run({}, {}, 2002, null, () => { clock += 2; }, true);
  assert.deepEqual(f.events.map(([kind]) => kind), ['work']);
  clock = 33; imported.resolve();
  const runtime = await pending;
  assert.deepEqual(runtime._buildDetail.awaitTimings.builderImports, { count: 1, totalMs: 13, maxMs: 13 });
  assert.deepEqual(runtime._buildDetail.awaitTimings.sliceTicks, { count: 1, totalMs: 2, maxMs: 2 });
  assert.deepEqual(runtime._buildDetail.awaitTimings.wreckRows, []);
}
{
  let clock = 0;
  const client = { prepare() {}, dispose() {}, async bake(_id, _options, checkpoint) {
    clock += 3; await checkpoint(); return null;
  } };
  const requests = Array.from({ length: 35 }, (_, i) => ({ fine: true,
    wreckBake: { specId: `fixture-${i}`, options: {}, result: null } }));
  const f = fixture(requests, undefined, undefined, client, () => clock);
  const timing = (await f.run({}, {}, 2002, null, null, true))._buildDetail.awaitTimings;
  assert.deepEqual(timing.wreckBakes, { count: 35, totalMs: 105, maxMs: 3 });
  assert.equal(timing.wreckRowsLimit, 32);
  assert.equal(timing.wreckRows.length, 32);
  assert.equal(timing.wreckRowsDropped, 3);
  assert.deepEqual(timing.wreckCheckpoints, { count: 0, totalMs: 0, maxMs: 0 }, 'absent tick is not pacing');
  assert.deepEqual(timing.sliceTicks, { count: 0, totalMs: 0, maxMs: 0 });
}
{
  let clock = 0, index = 0;
  const values = [undefined, null, false, 0, 7, 'ignored', { then: 3 }];
  const f = fixture(values.map(() => ({ fine: true })), undefined, undefined, null, () => clock);
  const runtime = await f.run({}, {}, 2002, null, () => { clock += 2; return values[index++]; }, true);
  assert.equal(index, values.length, 'void callbacks may return ignored synchronous values');
  assert.deepEqual(runtime._buildDetail.awaitTimings.sliceTicks, { count: 7, totalMs: 14, maxMs: 2 });
}
for (const failureAt of ['tick', 'bake', 'import']) {
  let disposed = 0;
  const rejection = deferred();
  const client = { prepare() {}, dispose() { disposed++; }, bake: () => rejection.promise };
  const steps = failureAt === 'bake'
    ? [{ wreckBake: { specId: 't90am', options: {}, result: null } }]
    : [{ tankBuilder: 't90am' }];
  const f = fixture(steps, () => rejection.promise, undefined, failureAt === 'import' ? null : client);
  const pending = f.run({}, {}, 2002, null, () => rejection.promise, true);
  rejection.reject(0);
  await assert.rejects(pending, error => error === 0, 'timing cannot replace falsy rejections');
  assert.equal(f.runtime._buildDetail, undefined);
  assert.equal(f.args[0][6].signal.aborted, true);
  assert.equal(disposed, failureAt === 'import' ? 0 : 1);
  assert.deepEqual(f.events.map(([kind]) => kind), ['work', 'closed']);
}

// Execute the actual map wrapper: the archive request begins before independent
// work, but only time spent at its existing consumer await is reported.
{
  const mapSource = readFileSync(new URL('./map.ts', import.meta.url), 'utf8');
  const begin = mapSource.indexOf('export async function createMapAsync(');
  const end = mapSource.indexOf('\n/**', begin);
  assert.ok(begin > 0 && end > begin);
  const code = stripTypeScriptTypes(mapSource.slice(begin, end)).replace('export ', '');
  for (const fail of [false, true]) {
    let clock = 0, cancelled = 0;
    const events = [], archive = deferred(), props = { _buildDetail: {} }, world = {};
    const height = { _layout: { spawns: { player: {} } } };
    const ports = {
      getMapConfig: () => ({ id: 'urban', splat: {} }),
      // (2026-10-08, the time-to-battle lane) the world build's config (worldBuildConfig.ts) and the horizon ring's
      // prefetch, supplied to the terrain build through the ring's hook: none here
      worldBuildConfig: () => ({ id: 'urban', splat: {} }), getDeviceTier: () => 'desktop',
      startHorizonRingBuild: () => ({ stats: {}, dispose() {} }), supplyHorizonRing: () => {}, withdrawHorizonRing: () => {}, finishHorizonRingAsync: async () => {},
      // (the horizons stream, 2026-10-13, HL-3) a migrated map builds the Hinterland instead of the ring; Urban keeps the ring
      selectHinterland: () => false, startHinterlandBuild: () => null, supplyHinterland: () => {}, withdrawHinterland: () => {},
      // (the 228 entry diet) the land mask of a sky that draws the Earth loads with its world (earthLandAccess.ts): Urban's draws none
      skyDrawsEarth: (sky) => (sky?.earth ?? 0) > 0.5, loadEarthLand: () => assert.fail('Urban draws no Earth'),
      preloadPropModels: () => { events.push('archive-request'); return archive.promise; },
      // (2026-10-15, the perf lane) the map's kits load beside the terrain (worldKits.ts): loaded at once here
      loadMapKits: async () => {},
      prepareSourcedTerrain: () => ({ cancel() { cancelled++; } }),
      createHeightFieldAsync: async () => { clock += 10; return height; },
      createHeightField: () => assert.fail('fine path stays async'),
      requireTerrainRoot: value => value,
      buildTerrainMeshesAsync: async () => { clock += 20; return { userData: {} }; },
      createVegetationAsync: async () => { clock += 30; return {}; },
      createPropsAsync: async () => { events.push('props'); clock += 5; return props; },
      assembleWorldPaced: async () => { events.push('assemble'); return world; },
      // (2026-10-07, the time-to-battle lane) the wrapper starts the planned wreck bakes and the fixed-input prints beside
      // the terrain (wreckBakePrefetch.ts, surfacePaintPrefetch.ts); none here, so the props build bakes and paints itself
      startPlannedWreckBakes: () => null,
      startSurfacePaints: () => null,
      plannedSurfacePaints: () => [],
      // (look-288) the photographed foliage starts beside the terrain and is awaited before the vegetation
      loadPhotoLeaves: async () => { events.push('photo-leaves'); return true; },
      loadPhotoGrass: async () => true,
      performance: { now: () => clock },
    };
    const run = new Function(...Object.keys(ports), code + '\nreturn createMapAsync;')(...Object.values(ports));
    const pending = run({}, { mapId: 'urban' }, label => { clock++; events.push(label); }, { fineSlices: true });
    await flush();
    assert.equal(clock, 64);
    assert.equal(events[0], 'archive-request');
    assert.equal(events.includes('props'), false);
    clock = 164;
    if (fail) {
      archive.reject(0);
      await assert.rejects(pending, error => error === 0);
      assert.equal(cancelled, 1);
      assert.equal(events.includes('props'), false);
      assert.equal(events.includes('assemble'), false);
    } else {
      archive.resolve();
      assert.equal(await pending, world);
      assert.equal(cancelled, 0);
      assert.deepEqual(world._buildDetail.props.propModelsAwait,
        { count: 1, totalMs: 100, maxMs: 100, startMs: 64, endMs: 164 });
    }
  }
}

{
  const calls = [], request = { specId: 't90am', options: { seed: 2002, state: 'burnt_out' }, result: null };
  const baked = {};
  const client = {
    prepare() {},
    async bake(id, options, checkpoint) {
      calls.push([id, options]);
      await checkpoint(); await checkpoint();
      return baked;
    },
    dispose() { calls.push('disposed'); },
  };
  const f = fixture([{ fine: true, tankBuilder: 't90am' },
    { fine: true, progress: false, wreckBake: request }],
  () => { throw new Error('worker path must not load a main-thread donor'); }, () => {}, client);
  const ticks = [], labels = [];
  await f.run({}, {}, 2002, null, (value, total, label) => { ticks.push(value); labels.push(label); }, true);
  // (mp-fixes-277, slot12) the bake's checkpoints name the wreck and its place (no prefetch plan here: its place alone);
  // the slice after it returns to the build's part
  assert.deepEqual(labels, ['Placing structures', 'Placing wrecks · 1', 'Placing wrecks · 1', 'Placing structures']);
  assert.equal(propsWreckLabel(3, 13), 'Placing wrecks · 3/13', 'a planned bake names its place in the plan');
  assert.equal(propsWreckLabel(14, 13), 'Placing wrecks · 14', 'a bake past the plan names its place alone');
  assert.equal(f.args[0][5], true, 'browser wrapper selects remote generator seam');
  assert.equal(f.args[0][6].worker, true);
  assert.equal(f.args[0][6].signal.aborted, false, 'successful build retains pending source settlement');
  assert.equal(request.result, baked);
  assert.deepEqual(ticks, [3, 3, 3, 3], 'worker waits check ownership without fake progress');
  assert.deepEqual(calls, [['t90am', request.options], 'disposed']);
}
{
  // (the wreck-worker lane, 2026-10-09) a failed worker bake no longer fails the build: the same request is baked on the
  // main thread (src/world/wreckWorkerFallback.selftest.mjs drives the real client's failure modes)
  const failure = new Error('worker transfer failed');
  let disposed = 0;
  const client = { prepare() {}, async bake() { throw failure; }, dispose() { disposed++; } };
  const request = { specId: 'xk2_black_panther', options: { seed: 7, state: 'turret_blown_off' }, result: null };
  const fallback = { specId: 'xk2_black_panther', mainThread: true };
  const acquired = [];
  const f = fixture([{ fine: true, wreckBake: request }], async (id) => { acquired.push(id); }, undefined, client,
    undefined, function* (ctx, id, options) {
      assert.deepEqual([ctx, id, options], [{}, 'xk2_black_panther', request.options], 'the worker\'s own bake of the same request');
      yield { fine: true, progress: false };
      return fallback;
    });
  const warn = console.warn; console.warn = () => {};
  try { await f.run({}, {}, 2002, null, null, true); } finally { console.warn = warn; }
  assert.equal(request.result, fallback);
  assert.deepEqual(acquired, ['xk2_black_panther'], 'the donor builder loads on the main thread for the fallback only');
  assert.equal(disposed, 1);
  assert.deepEqual(f.events.map(([event]) => event), ['work', 'complete', 'closed']);
  assert.equal(f.args[0][6].signal.aborted, false, 'a worker failure no longer cancels this build');
}
{
  // (the time-to-battle lane, 2026-10-08) the map's planned bakes already run in the prefetch's own worker: this build's
  // worker is not started up front; a planned request is the prefetch's, a request the plan lacks starts the worker
  const calls = [];
  const client = { prepare() { calls.push('prepare'); }, async bake(id) { calls.push(['bake', id]); return { id }; },
    dispose() { calls.push('disposed'); } };
  const planned = { specId: 'm60a2', options: { seed: 2002, state: 'overturned' }, result: null };
  const unplanned = { specId: 'xk2_black_panther', options: { seed: 2133, state: 'burnt_out' }, result: null };
  const prefetch = { stats: { planned: 1 }, take: (specId) => (specId === 'm60a2' ? Promise.resolve({ id: 'planned' }) : null) };
  const f = fixture([{ fine: true, progress: false, wreckBake: planned }, { fine: true, progress: false, wreckBake: unplanned }],
    undefined, undefined, client);
  await f.run({}, {}, 2002, null, null, true, null, prefetch);
  assert.deepEqual(planned.result, { id: 'planned' }, 'the planned bake is the prefetch\'s');
  assert.deepEqual(unplanned.result, { id: 'xk2_black_panther' });
  assert.deepEqual(calls, [['bake', 'xk2_black_panther'], 'disposed'], 'no eager start: only the miss starts this build\'s worker');
}
for (const props of [{ wrecks: 0 }, { tankWrecks: { count: 0 } }]) {
  const client = { prepare() { assert.fail('empty wreck cast must not start a worker'); },
    dispose() { assert.fail('no worker owner was admitted'); } };
  const f = fixture([], undefined, undefined, client);
  await f.run({}, {}, 2002, { props });
  assert.equal(f.args[0][5], false);
}

for (const failureAt of ['tick', 'import', 'generator']) {
  const failure = new Error(`cancel ${failureAt}`);
  const steps = failureAt === 'generator' ? {
    *[Symbol.iterator]() { yield undefined; throw failure; },
  } : [failureAt === 'import' ? { tankBuilder: 'xk2_black_panther', fine: true } : undefined];
  const f = fixture(steps, async () => { throw failure; });
  await assert.rejects(f.run({}, {}, 2002, null,
    failureAt === 'tick' ? () => { throw failure; } : null, true), error => error === failure);
  assert.equal(f.args[0][6].signal.aborted, true, `${failureAt}: cancel only the failed build source lease`);
}
{
  const failure = new Error('first generator advance failed');
  let disposed = 0;
  const client = { prepare() { assert.fail('first advance never completed'); }, dispose() { disposed++; } };
  const steps = { *[Symbol.iterator]() { throw failure; } };
  const f = fixture(steps, undefined, undefined, client);
  await assert.rejects(f.run({}, {}, 2002, null, null, true), error => error === failure);
  assert.equal(f.args[0][6].signal.aborted, true, 'first advance failure cancels newly launched source work');
  assert.equal(disposed, 1, 'first advance failure releases the admitted wreck worker');
  assert.deepEqual(f.events, [['closed']]);
}

// Execute the real remote bake/cache seam and close it at the transfer/tick
// boundary. A result cannot leak while waiting to enter the map-owned cache.
{
  const begin = source.indexOf('      function* bakeFor(');
  const end = source.indexOf('\n      function* placeWreck(', begin);
  assert.ok(begin > 0 && end > begin);
  const code = stripTypeScriptTypes(source.slice(begin, end));
  // P4 (the map-vehicles lane): a bake request carries the paint the map's tanks wore (wrecks.ts wreckRemnantPaint)
  // (wreck-bake-after-reveal-278) without the map's wreck facts: every request goes to the worker as before
  const make = (cache, disposed) => new Function('bakeCache', 'workerWrecks', 'seed', 'disposeWreckGeometry', 'wreckRemnantPaint', 'mapId',
    'bakeOptions', 'useFacts', 'wreckFacts', 'wreckFactsBakeKey', 'bakeTankWreckSteps', 'engineCtx',
    code + '\nreturn bakeFor;')(cache, true, 2002, geo => disposed.push(geo), (id) => (id === 'verdant' ? 0x4e5834 : -1), 'verdant',
    new Map(), false, null, () => assert.fail('no facts key without facts'), () => assert.fail('a worker build bakes on the worker'), {});
  const cache = new Map(), disposed = [], geo = {}, shadowGeo = {};
  const bake = make(cache, disposed);
  const abandoned = bake('xk2_black_panther', 'turret_blown_off');
  const step = abandoned.next().value;
  assert.deepEqual(step.wreckBake.options, { seed: 2002, state: 'turret_blown_off', remnant: 0x4e5834 });
  step.wreckBake.result = { geo, shadowGeo };
  abandoned.return();
  assert.deepEqual(disposed, [geo, shadowGeo]);
  assert.equal(cache.size, 0);
  disposed.length = 0;
  const adopted = bake('xk2_black_panther', 'turret_blown_off');
  adopted.next().value.wreckBake.result = { geo, shadowGeo };
  assert.deepEqual(adopted.next(), { done: true, value: { geo, shadowGeo } });
  assert.deepEqual(disposed, [], 'cache owns successful transfer');
  assert.equal(cache.size, 1);
  assert.equal(bake('xk2_black_panther', 'turret_blown_off').next().done, true, 'cached recipe never queues a duplicate worker job');
}

{
  const f = fixture([{ fine: true, stage: 'first' }, undefined, { fine: true, stage: 'last' }]);
  const ticks = [], height = {}, engine = {}, config = {}, vegetation = {};
  const result = await f.run(height, engine, 82, config,
    (done, total) => ticks.push([done, total]), true, vegetation);
  assert.equal(result, f.runtime);
  assert.deepEqual(f.args, [[height, engine, 82, config, vegetation, false, f.args[0][6], null]]);
  assert.equal(f.args[0][6].worker, true);
  assert.equal(f.args[0][6].signal.aborted, false);
  // (mp-fixes-277) a fine build reports props.ts propsProgress out of 1000, not its step count out of a fixed 180
  assert.deepEqual(ticks, [[3, 1000], [6, 1000], [9, 1000]]);
  assert.equal(result._buildDetail.sliceCount, 4);
  assert.equal(f.events.filter(([event]) => event === 'closed').length, 1);
  assert.equal(f.events.at(-2)[0], 'complete');
}
{
  const f = fixture([{ fine: true }, undefined, { stage: 'coarse' }]);
  const ticks = [];
  await f.run({}, {}, 2002, null, (done, total) => ticks.push([done, total]), false);
  assert.deepEqual(ticks, [[1, 9], [2, 9]], 'legacy coarse callers keep their paint cadence');
}
{
  // (mp-fixes-277, slot11) the loader names the part of the build under way, from the stages the build already yields, and
  // never steps back to an earlier part; a progress:false slice still names its part
  const f = fixture([{ fine: true, stage: 'yard-clutter' }, { fine: true, progress: false, stage: 'landmarks' },
    { fine: true, stage: 'rock-forms' }, { fine: true, stage: 'structure-shells-join' }, { fine: true, stage: 'wreck-t90am:worker' },
    { fine: true }]);
  const labels = [];
  await f.run({}, {}, 2002, null, (done, total, label) => labels.push(label), true);
  assert.deepEqual(labels, ['Placing structures', 'Raising landmarks', 'Setting rocks', 'Setting rocks',
    'Dressing the battlefield', 'Dressing the battlefield']);
  const coarse = [];
  await fixture([{ stage: 'landmarks' }]).run({}, {}, 2002, null, (done, total, label) => coarse.push(label), false);
  assert.deepEqual(coarse, [undefined], 'a coarse build keeps its one label');
}
{
  // (mp-fixes-277, slot11: verdant took 283 progress steps warm and 363 cold; a fixed 180 filled the bar after a third of a
  // cold build and held it 15.5 s) the bar never steps back and never fills before the build returns
  let previous = -1;
  for (let steps = 0; steps <= 3000; steps++) {
    const done = propsProgress(steps);
    assert.ok(done >= previous, `step ${steps} never moves the bar back (${previous} -> ${done})`);
    assert.ok(done < PROPS_PROGRESS_SCALE, `step ${steps} leaves the bar short of its end`);
    previous = done;
  }
  assert.ok(propsProgress(180) < 600, 'the old fixed count no longer fills the bar');
  for (const steps of [283, 363, 500]) assert.ok(propsProgress(steps + 40) > propsProgress(steps), `${steps}+ steps keep moving`);
  assert.equal(propsPhaseOf('material-convert:stone'), 0, 'a stage that begins no part names none');
}
{
  // (mp-fixes-277, Main: "the bar's drawn value still moves after step 180 on a cold profile") slot11's cold solo entry on
  // verdant (4 Mbps / 100 ms / 4x CPU): the page-clock ms between its 363 progress steps (a diagnostic build's record, 22.4 s),
  // its parts begun no later than the steps that closed that run's longest stretches naming them (landmarks 225, rock
  // colliders 237, the pillbox footprint 241, the kv2 wreck 243). The real wrapper's ticks go through map.ts's props range (0.82-0.96)
  // and the solo entry's world range (0.02 + 0.53 f) into battleLoad's drawn percent and label.
  const COLD_STEP_MS = [112,64,13,16,1,3,1,1,2,1,1,2,1,0,2,1,6,1,0,2,10,7,55,11,17,4,3,4,5,44,4,7,3,9,3,4,1,7,9,3,5,3,5,6,4,4,3,4,8,3,4,3,4,53,1,22,4,28,60,4533,4,7,4,9,15,5,7,7,5,6,13,21,22,8,55,13,13,7,8,10,12,19,13,11,7,8,9,3,4,3,2,71,51,16,57,13,13,4,3,3,3,3,45,3,5,3,3,3,8,3,2,25,2,2,5,18,14,19,13,19,14,17,15,59,15,18,14,21,14,18,15,39,28,32,29,31,27,31,28,29,30,27,29,30,27,27,70,154,12,15,10,12,10,14,14,14,12,15,11,12,11,13,9,13,9,14,9,12,11,14,10,58,9,14,11,10,6,4,4,0,31,355,20,142,43,1,9,69,24,19,54,23,11,35,23,6,60,11,0,4,3,40,3,18,8,15,46,13,6,2,38,9,1,1,9,0,15,11,10,13,2,1,1,1,2763,204,2,6,31,1,45,201,8,26,9,13,763,54,43,34,550,2,4458,2,45,20,0,9,0,0,2,4,3,34,12,0,8,1,2,0,0,37,1,29,13,0,9,0,4,2,28,11,0,3,1,7,2,30,11,0,5,21,44,321,186,47,508,4,7,7,0,0,1,1,0,0,0,15,2,2,2,5,2,2,0,0,6,2,0,4,8,2,215,200,83,128,42,13,121,102,16,18,9,9,8,36,18,53,7,9,153,21,5,15,218,145,101,112,10,11,11,8,6,9,9,100,109,16,4,8,9,4,20,23,80,77,14,222,13,24,14,18,549];
  const at = []; COLD_STEP_MS.reduce((sum, ms) => { at.push(sum + ms); return sum + ms; }, 0);
  const begins = new Map([[225, 'landmarks'], [237, 'rock-colliders'], [241, 'pillbox-footprint'], [243, 'wreck-kv2:worker']]);
  const steps = COLD_STEP_MS.map((ms, index) => ({ fine: true, stage: begins.get(index + 1) ?? 'placed' }));
  const drawn = async (bar) => {
    const states = [];
    await fixture(steps, undefined, undefined, null, undefined, undefined, bar).run({}, {}, 2002, null, (done, total, label) => {
      const world = 0.82 + 0.14 * Math.min(1, done / Math.max(1, total));
      states.push({ percent: Math.round((0.02 + world * 0.53) * 100), label: label ?? 'Placing structures' });
    }, true);
    assert.equal(states.length, at.length, 'one drawn state per progress step');
    let longest = 0, since = 0, last = null, movedAfter180 = false;
    states.forEach((state, index) => {
      const key = `${state.percent}|${state.label}`;
      if (key !== last) { longest = Math.max(longest, at[index] - since); since = at[index]; if (index >= 180 && last !== null) movedAfter180 = true; last = key; }
    });
    return { longest: Math.max(longest, at.at(-1) - since), movedAfter180 };
  };
  const fixed = await drawn({ PROPS_PHASE_LABELS, PROPS_PROGRESS_SCALE, propsPhaseOf, propsProgress });
  assert.ok(fixed.movedAfter180, 'the drawn bar still moves after step 180');
  assert.ok(fixed.longest < 10_000, `the cold profile's longest still drawn state is ${fixed.longest} ms (< 10 s)`);
  // the reverted control: the fixed total of 180 and one label (before mp-fixes-277) must fail both
  const reverted = await drawn({ PROPS_PHASE_LABELS: Array(4).fill('Placing structures'), PROPS_PROGRESS_SCALE: 180,
    propsPhaseOf: () => 0, propsProgress: (stepsDone) => Math.min(stepsDone, 180) });
  assert.equal(reverted.movedAfter180, false, 'control: the old fixed total holds the drawn bar after step 180');
  assert.ok(reverted.longest > 15_000, `control: the old fixed total held one drawn state ${reverted.longest} ms on the cold profile`);
  console.log(`propsScheduling: cold profile longest still drawn state ${fixed.longest} ms (the old fixed 180: ${reverted.longest} ms)`);
}
{
  const f = fixture([{ fine: true, tankBuilder: 't90am' },
    ...Array.from({ length: 300 }, () => ({ fine: true, progress: false, stage: 'vertex-batch' })),
    { fine: true, stage: 'placed' }]);
  const ticks = [];
  const runtime = await f.run({}, {}, 2002, null, done => ticks.push(done), true);
  assert.equal(ticks.length, 302, 'every internal batch still reaches the task/paint scheduler');
  assert.deepEqual(ticks.slice(0, -1), Array(301).fill(3));
  assert.equal(ticks.at(-1), 6, 'micro-batches cannot prematurely fill the structure loading bar');
  assert.equal(runtime._buildDetail.sliceCount, 303, 'timing records every actual batch');
}
for (const failureStage of ['tick', 'builder']) {
  const failure = new Error('original ' + failureStage + ' rejection');
  const f = fixture([{ fine: true, tankBuilder: 't90am' }, { fine: true }],
    async () => { if (failureStage === 'builder') throw failure; });
  await assert.rejects(f.run({}, {}, 2002, null, async () => { throw failure; }, true),
    error => error === failure);
  assert.deepEqual(f.events.map(([event]) => event), ['work', 'closed'],
    'awaited rejection reaches the delegated producer finally, without another construction step');
  assert.equal(f.runtime._buildDetail, undefined, 'partial runtime is never published');
}
{
  const failure = new Error('original tick failure');
  const f = fixture([{ stage: 'owned' }], async () => {}, () => { throw new Error('disposer failed'); });
  await assert.rejects(f.run({}, {}, 2002, null, async () => { throw failure; }, true),
    error => error === failure, 'IteratorClose cannot mask the original failure');
}
{
  const helperStart = source.indexOf('      function disposeWreckBakeCache()');
  const helperEnd = source.indexOf('\n      try {\n        yield* placeAuthoredWrecks();', helperStart);
  assert.ok(helperStart > 0 && helperEnd > helperStart);
  const helpers = stripTypeScriptTypes(source.slice(helperStart, helperEnd));
  const seen = [];
  const geometry = name => ({ dispose() { seen.push(name); if (name === 'failed') throw new Error(name); } });
  const cache = new Map([['first', { geo: geometry('failed'), shadowGeo: geometry('shadow') }],
    ['empty', null], ['last', { geo: geometry('last') }]]);
  const drain = new Function('bakeCache', helpers + '\nreturn { cache: disposeWreckBakeCache, placed: disposePlacedWreckGeometries };')(cache);
  drain.cache(); drain.cache();
  assert.equal(cache.size, 0);
  assert.deepEqual(seen, ['failed', 'shadow', 'last'], 'failed disposal cannot strand the remaining cache');
  seen.length = 0;
  const placed = [geometry('last'), geometry('failed')];
  drain.placed(placed); drain.placed(placed);
  assert.equal(placed.length, 0);
  assert.deepEqual(seen, ['failed', 'last'], 'ownership removed before each disposer; never double-dispose');
}
{
  let release, entered;
  const boundary = new Promise(resolve => { release = resolve; });
  const paused = new Promise(resolve => { entered = resolve; });
  const failure = new Error('abandoned loading ownership');
  const f = fixture([{ stage: 'owned-wreck' }, { stage: 'must-not-start' }]);
  const pending = f.run({}, {}, 2002, null, async () => {
    entered(); await boundary; throw failure;
  }, true);
  const rejected = assert.rejects(pending, error => error === failure);
  await paused;
  assert.deepEqual(f.events.map(([event]) => event), ['work']);
  release(); await rejected;
  assert.deepEqual(f.events.map(([event]) => event), ['work', 'closed']);
}

// Exercise the actual nested placement generator. Only geometry/terrain/bake
// dependencies are small fixtures; donor selection and success/rejection
// ordering below are production source, not a second selection algorithm.
// (wrecks-270) from the donor-and-state picker the placement calls
// (inherited-reds-276) the placement stage runs as a props.ts slice (tools/source-slice.test-support.mjs): it closes over the
// module's imports it reads (sceneryClearances, baf8dc459d's scenery keep-out, was missing) and names any other it gains
const props = sourceSlice(new URL('./props.ts', import.meta.url));
const placementSource = stripTypeScriptTypes(props.section('      function chooseWreckBake(', '\n      let placedW = 0;'));
const wreckCast = ['m551_sheridan', 'marder1a3', 'leo2_improved', 'm1a1', 't90a_2004'];

function placementFixture({ authored = true, random = () => 0.25, code = placementSource, roadDistance = 1e9 } = {}) {
  const state = { nullBake: false, maxEmbed: 0, bakes: [], bakeDrains: 0, randomCalls: 0 };
  const outputs = { wreckGeos: [], wreckShadowGeos: [], obstacles: [], colliders: [],
    wreckScorch: [], tankWreckSpots: [], decorationGroundingReceipts: [] };
  const geometry = { clone: () => ({ rotateY() {}, applyQuaternion() {}, translate() {} }) };
  // one posed hull solid (props.ts places the wreck's collision from baked.solids since f6be3a54d): the hx/hz/h box
  const hullSolid = [-2, 0, -3, -2, 2, -3, 2, 0, -3, 2, 2, -3, 2, 0, 3, 2, 2, 3, -2, 0, 3, -2, 2, 3];
  const baked = { geo: geometry, shadowGeo: geometry, tris: 12, hx: 2, hz: 3, h: 2, solids: [hullSolid] };
  const dependencies = {
    ...outputs, pool: wreckCast,
    wCfg: { debris: false, ...(authored ? { ids: wreckCast } : {}) },
    wrng() { state.randomCalls++; return random(); },
    // (wrecks-270) a hulk's bake is its donor and damage state; the picker keeps the bakes already standing in view
    castStates: WRECK_STATES, statesForSite, wreckLook, WRECK_VIEW_M, placedBakes: [],
    *bakeFor(specId, wreckState) {
      state.bakes.push({ specId, state: wreckState });
      try { yield { fine: true, stage: 'fixture-bake' }; return state.nullBake ? null : baked; }
      finally { state.bakeDrains++; }
    },
    planGroundedObbPose: () => ({ y: 0, normalX: 0, normalY: 1, normalZ: 0,
      min: 0, max: 0, spread: 0, maxEmbed: state.maxEmbed, maxFloat: 0 }),
    // (Lane C, #8 r2) a bake with its ground contact seats on its tracks (wrecks.ts seatHulk): the same fixture pose
    seatHulk: () => ({ y: 0, normalX: 0, normalY: 1, normalZ: 0,
      min: 0, max: 0, spread: 0, maxEmbed: state.maxEmbed, maxFloat: 0 }),
    // the road footprint law (roadFootprint.ts): far from every road unless a case puts the wreck on one
    heightField: { _roadDist: () => roadDistance }, shiftClearOfRoadCore, boxClearOfRoadCore, placedB: [],
    // the sharp-bend law (roadFootprint.ts): no bend near the fixture's seats
    boxClearOfPoints, sharpBends: [],
    // the wreck's collision pose reads the support quaternion (identity on the fixture's level ground)
    // (2026-10-07, the hitbox lane: the wreck's shell record is its own slabs, placeWreckShellCollision)
    // (battle-spikes-253: the commit makes its own quaternion from the support's normal, a step between its transforms)
    THREE, placeWreckCollision, placeWreckShellCollision, _upAxis: new THREE.Vector3(0, 1, 0), _posv: new THREE.Vector3(),
    setObbShape: record => record, cloneCollisionRecord: record => structuredClone(record),
    // (2026-10-08) a hulk refuses a seat that meets a tall solid or a tree (props.ts hulkMeetsTallSolid): the fixture's
    // ground holds neither
    sceneryTrees: [], shapePolygons, polygonGap,
    // nor one on a match objective's disc (props.ts hulkOnObjective): the fixture's map has none
    mapId: 'fixture', MATCH_OBJECTIVE_LAYOUTS: {},
    // nor one in a deployment slot's clearing (2026-10-08, a10a37b37): the fixture's map has no deployment slots
    deploymentSlots: [], DEPLOYMENT_CLEAR_M: 20,
    // nor nearer a spawn than the spawn floor (wrecks-270): the fixture's spawns stand far off
    L: { spawns: { player: { x: 1e9, z: 1e9 }, enemies: [] } }, WRECK_SPAWN_CLEAR_M: 36,
    // (sealed lane 2026-10-10) a placed hulk's drawn footprint for the parked vehicles' seat passes (props.ts
    // wreckDrawnFootprints): the fixture runs no seat pass
    pushWreckDrawnFootprint() { return null; },
    // (wreck-bake-after-reveal-278) the fixture's bakes are real (geometry in hand): no recorded facts, nothing deferred
    pushRecordedWreckFootprint() { return null; }, wreckFacts: null, bakeCache: new Map(), workerWrecks: false, engineCtx: {},
    bakeOptions: { get: () => ({ seed: 2002, state: 'burnt_out', remnant: 0 }) },
    standInGeos: [], standInShadowGeos: [], deferredHulks: [],
    // nor is it built as a 180-degree pair (2026-10-11, PropsMapConfig.rotationalCentre: no twin hulks)
    P: {},
    // (wrecks-270, Main 11-07) the fixture's map is the lane's own cast, not one reverted whole to base
    baseWrecks: false,
    // (inherited-reds-276) the build's own inputs the stage reads (the slice names each): the map config the hulks keep
    // off its authored scenery by (props.ts hulkOnScenery; none here), the build seed and the cast's era (debris off here)
    cfg: null, seed: 2002, era: 'ww2',
  };
  const api = props.compile(dependencies, `
    let bakedTris = 0, wreckSerial = 0, wreckPickSerial = 0;
    ${code}
    return { placeWreck, selectedSlots: () => wreckPickSerial, triangles: () => bakedTris };
  `);
  return { ...api, state, outputs };
}

function attemptWreck(f, x = 12, z = 24) {
  const steps = f.placeWreck(x, z, 0.3, 'roadside'), checkpoints = [];
  try {
    let step = steps.next();
    while (!step.done) { checkpoints.push(step.value); step = steps.next(); }
    return { placed: step.value, selected: checkpoints[0].tankBuilder };
  } finally { steps.return(); }
}

function assertNoPlacement(f) {
  assert.equal(f.selectedSlots(), 0, 'failed/cancelled attempt does not consume an authored donor');
  assert.equal(f.triangles(), 0);
  for (const output of Object.values(f.outputs)) assert.equal(output.length, 0,
    'failed/cancelled attempt publishes no placement, collision, shadow or grounding record');
}

function assertRejectedWreckRetry(code = placementSource) {
  const f = placementFixture({ code });
  f.state.maxEmbed = 2;
  assert.deepEqual(attemptWreck(f), { placed: false, selected: wreckCast[0] });
  assertNoPlacement(f);
  f.state.maxEmbed = 0; f.state.nullBake = true;
  assert.deepEqual(attemptWreck(f), { placed: false, selected: wreckCast[0] },
    'null bake retries the same donor after rejected terrain');
  assertNoPlacement(f);
  f.state.nullBake = false;
  // (wrecks-270, 11-09) each donor on its own seat 10 m apart: props.ts hulkMeetsTallSolid refuses a hulk through one
  // placed before it, so a second hulk on the first one's seat is (rightly) rejected
  for (const [index, id] of wreckCast.entries()) {
    assert.deepEqual(attemptWreck(f, 12 + index * 10, 24), { placed: true, selected: id });
    assert.equal(f.selectedSlots(), index + 1, 'only a completed placement consumes one slot');
  }
  assert.deepEqual(f.outputs.tankWreckSpots.map(spot => spot.specId), wreckCast,
    'a count-sized authored cast places every donor once despite earlier rejections');
  assert.equal(f.outputs.wreckGeos.length, wreckCast.length);
  assert.equal(f.outputs.wreckShadowGeos.length, wreckCast.length);
  assert.equal(f.outputs.colliders.length, wreckCast.length);
}
assertRejectedWreckRetry();
{
  // a hull whose footprint the road core takes everywhere within 8 m is not placed, and keeps its authored slot
  const onRoad = placementFixture({ roadDistance: 0 });
  assert.deepEqual(attemptWreck(onRoad), { placed: false, selected: wreckCast[0] });
  assertNoPlacement(onRoad);
}

// Restore the observed defect in memory: selection itself consumed the slot.
// The same functional assertion must reject this exact old ordering.
const selection = 'pool[(wreckPickSerial + tries + d) % pool.length]';
const commitSelection = '        wreckPickSerial++;';
assert.equal(placementSource.split(selection).length, 2);
assert.equal(placementSource.split(commitSelection).length, 2);
const rejectedSelectionControl = placementSource.replace(selection,
  'pool[(wreckPickSerial++ + tries + d) % pool.length]').replace(commitSelection, '');
assert.throws(() => assertRejectedWreckRetry(rejectedSelectionControl), assert.AssertionError,
  'pre-fix attempt-based selection fails the actual placement regression');

for (const cancelAt of ['builder', 'bake']) {
  const f = placementFixture(), steps = f.placeWreck(12, 24, 0.3, 'roadside');
  assert.equal(steps.next().value.tankBuilder, wreckCast[0]);
  if (cancelAt === 'bake') assert.equal(steps.next().value.stage, 'fixture-bake');
  steps.return();
  assertNoPlacement(f);
  assert.equal(f.state.bakeDrains, cancelAt === 'bake' ? 1 : 0,
    'IteratorClose drains an entered bake before a later placement attempt');
  assert.deepEqual(attemptWreck(f), { placed: true, selected: wreckCast[0] },
    `${cancelAt}: cancellation before placement preserves the authored slot`);
}

const rngStart = source.indexOf('export function mulberry32(');
const rngEnd = source.indexOf('\nfunction clamp(', rngStart);
assert.ok(rngStart > 0 && rngEnd > rngStart);
const seededRandom = new Function(stripTypeScriptTypes(source.slice(rngStart, rngEnd))
  .replace('export ', '') + '\nreturn mulberry32;')();
{
  const random = seededRandom(2911), expectedRandom = seededRandom(2911);
  // (wrecks-270) the cast's donors in turn, each with a state the site shows from one draw; hulks a view apart
  const f = placementFixture({ authored: false, random }), expected = [], roadside = statesForSite('roadside');
  for (let i = 0; i < 8; i++) {
    const specId = wreckCast[i % wreckCast.length];
    expected.push({ specId, state: roadside[(expectedRandom() * roadside.length) | 0] });
    assert.deepEqual(attemptWreck(f, 12 + i * 2 * WRECK_VIEW_M, 24), { placed: true, selected: specId });
  }
  assert.deepEqual(f.state.bakes, expected, 'donors in turn and their states retain seeded RNG order');
  assert.equal(f.state.randomCalls, 8, 'each placement consumes one state draw');
}
{
  // (wrecks-270, the repeat critic) hulks in one view take a look not already standing there while the site has one,
  // then a state not already standing there; the donors still go in turn, only the state moves on; once every roadside
  // state stands in view, one is shared
  const f = placementFixture({ authored: false, random: () => 0 }), roadside = statesForSite('roadside');
  const looks = new Set(roadside.map(wreckLook));
  for (let i = 0; i < roadside.length + 1; i++) {
    assert.deepEqual(attemptWreck(f, 12 + i * 10, 24), { placed: true, selected: wreckCast[i % wreckCast.length] });
  }
  const states = f.state.bakes.map((b) => b.state);
  assert.equal(new Set(states.slice(0, looks.size).map(wreckLook)).size, looks.size,
    'each hulk in one view takes a look not yet standing there while the site has one');
  assert.equal(new Set(states.slice(0, roadside.length)).size, roadside.length,
    'then a state not yet standing there');
  assert.ok(roadside.includes(states[roadside.length]), 'a state is shared only once every state stands');
  const noLook = placementFixture({ authored: false, random: () => 0,
    code: placementSource.replace(': looksInView.has(wreckLook(state)) ? 1 : 0', ': 0') });
  for (let i = 0; i < looks.size; i++) attemptWreck(noLook, 12 + i * 10, 24);
  assert.ok(new Set(noLook.state.bakes.map((b) => wreckLook(b.state))).size < looks.size,
    'control: without the look rule two hulks in view share a look');
  const control = placementFixture({ authored: false, random: () => 0,
    code: placementSource.replace('const rank = donorRank + (', 'const rank = 0 * (') });
  for (let i = 0; i < 3; i++) attemptWreck(control, 12 + i * 10, 24);
  assert.equal(new Set(control.state.bakes.map((b) => b.state)).size, 1, 'control: without the rule one state repeats in view');
}

// Execute the entire unchanged decal owner, including conformed geometry,
// seeded scars and churn alpha processing. Canvas commands use deterministic
// spies, not native rasterization; no WebGL, image loading or timers are needed.
const groundStart = source.indexOf('  function* placeGroundBlendDecals()');
const groundEnd = source.indexOf('\n  yield* placeGroundBlendDecals();', groundStart);
assert.ok(groundStart > 0 && groundEnd > groundStart);
const groundCandidate = source.slice(groundStart, groundEnd);
const groundOriginal = groundCandidate
  .replace('function* placeGroundBlendDecals(): Generator<PropsBuildSlice, void, void>',
    'function placeGroundBlendDecals(): void')
  .replace(/function\* (collectFoundationDecals|collectCourtyardDecals|placeFoundationDecals|placeBattleScars)(\([\s\S]*?\)): Generator<PropsBuildSlice, void, void>/g,
    'function $1$2: void')
  .replace(/yield\* (collectFoundationDecals|collectCourtyardDecals|placeFoundationDecals|placeBattleScars)\(/g, '$1(')
  .replace(/\n        yield \{ fine: true, progress: false, stage: 'ground-foundation-instances' \};/g, '')
  .replace(/      let collected = false;\n      try \{\n([\s\S]*?)        collected = true;\n      } finally \{[\s\S]*?^      }\n/m,
    (_owner, collection) => collection.replace(/^  /gm, ''))
  .replace(/\n    \/\/ Yield only after a complete family transfers its meshes to the props\n    \/\/ group\. Foundation inputs above stay private until collection completes\./, '')
  // (260) and the checkpoints between the foundations' layers, with their release of the inputs still private
  .replace(/      let layered = false;\n      try \{\n        yield \{[^\n]*\n(        lowStones\.layScuffs[^\n]*\n)        yield \{[^\n]*\n        layered = true;\n      \} finally \{[\s\S]*?^      \}\n/m,
    (_owner, lay) => lay.replace(/^  /gm, ''))
  // (battle-spikes-253) and the scars' slice a scar inside their loop
  .replace(/\n +yield \{ fine: true, progress: false, stage: 'ground-(foundations|scars)' \};/g, '');
// 2026-10-01 (frozen pins retired): the synchronous control above is derived from the live body by removing only the
// scheduling yields; the sha256 pin of that derived body froze every decal formula and is gone. Formula changes are
// owned by the decal receipts, scheduling by the comparisons below.
const mathStart = source.indexOf('function clamp('), mathEnd = source.indexOf('\n// ---', mathStart);
assert.ok(mathEnd > mathStart);
const groundHelpers = source.slice(mathStart, mathEnd);

function groundFixture(code = groundCandidate, streetRows = true, foundry = false, {
  buildings = 1, crushables = 1, stacks = 1, rocks = 0, rejectCourtyards = false, disposeFailureAt = -1,
} = {}) {
  const group = new THREE.Group(), buckets = { stone: [], baked: [] }, commands = [], randoms = [], textures = [], craterSites = [];
  const inputs = [], disposedInputs = [], heightQueries = [], privateRandoms = [];
  class InputGeometry extends THREE.BufferGeometry {
    constructor() {
      super();
      const index = inputs.length;
      inputs.push(this);
      this.addEventListener('dispose', () => {
        disposedInputs.push(this);
        if (index === disposeFailureAt) throw new Error('input disposal failed');
      });
    }
  }
  const buildingFeatures = Array.from({ length: buildings }, (_, index) =>
    ({ x: 38 + index * 10, z: 40, w: 6, d: 9, rot: 0.35 }));
  const random = seededRandom(2002);
  const canvas = {};
  const ctx = {
    clearRect(...args) { commands.push(['clear', ...args]); },
    createLinearGradient(...args) {
      const gradient = { stops: [], addColorStop(...stop) { this.stops.push(stop); } };
      commands.push(['gradient', ...args, gradient.stops]); return gradient;
    },
    fillRect(...args) { commands.push(['fill', typeof this.fillStyle === 'string' ? this.fillStyle : this.fillStyle.stops, ...args]); },
    getImageData(_x, _y, width, height) {
      return { data: Uint8ClampedArray.from({ length: width * height * 4 }, (_, index) => index % 251) };
    },
    putImageData(image) { canvas.pixels = image.data; },
  };
  const dependencies = { terrainNearMeshHeightAt, richCount: (n, fallback = 0) => n ?? fallback,
    // (2026-10-08) props.ts's near-mesh vertex memo, as the plain field query it memoizes (nearMeshVertexMemo.selftest)
    nearMeshVertexHeight: (px, pz) => dependencies.heightField.getHeightAt(px, pz), // 2026-09-14: props.ts reads counts through richCount; control and scheduled bodies share this authored-count port
    THREE: { ...THREE, BufferGeometry: InputGeometry }, mergeGeometries, box, jitterUV, group, buckets, buildingFeatures,
    // (props lane A #19, 2026-10-15: a clod draws the map's ejecta in the baked bucket, its box the collision proxy)
    craterEjectaPiece, mapId: 'verdant',
    rng() { const value = random(); randoms.push(value); return value; },
    mulberry32(seed) {
      const next = seededRandom(seed);
      return () => { const value = next(); privateRandoms.push([seed, value]); return value; };
    },
    seed: 2002, aniso: 4, noi: { noise: (x, y) => Math.sin(x + y) * 0.5 },
    document: { createElement(tag) { assert.equal(tag, 'canvas'); return canvas; } },
    canvas2d() { return ctx; },
    engineCtx: { setupShadowMaterial() {} },
    makeGroundDecalTexture(_noise, anisotropy, kind) {
      const texture = new THREE.Texture(); texture.name = kind; texture.anisotropy = anisotropy;
      textures.push(texture); commands.push(['texture', kind]); return texture;
    },
    P: { streetRows, townCraters: true, craters: 8 },
    L: { spawns: { player: { x: -100, z: -100 }, enemies: [{ x: 100, z: 100 }] } },
    v: { cx: 10, cz: 40, x0: -65, x1: 65, z0: -65, z1: 65 },
    // the settlement the props dress (props.ts town: the village rect unless P.town names another)
    town: { cx: 10, cz: 40, x0: -65, x1: 65, z0: -65, z1: 65 },
    heightField: { getHeightAt(x, z) { heightQueries.push([x, z]); return x * 0.001 + z * 0.002; },
      _roadDist: () => 10, getGroundType: () => 'hard', getNormalAt: () => ({ y: 1 }) },
    noVeg: () => rejectCourtyards, placedB: [],
    crushables: Array.from({ length: crushables }, (_, index) => ({ x: 12 + index, z: 18 })),
    stackSpots: Array.from({ length: stacks }, (_, index) => ({ x: 8 + index, z: 16, r: 2 })), wreckScorch: [[-20, 50]],
    // 2026-10-04 (boulder round 2): every boulder's soil collar is one more private foundation input
    rockSpots: Array.from({ length: rocks }, (_, index) => ({ x: -14 - index * 3, z: 22, r: 1.6 + index * 0.2 })),
    // (b16) the contact patch's profile, read from props.ts, and the beds' shades (none here: the fixture lays no bed)
    ROCK_PATCH_SHARES: JSON.parse(/const ROCK_PATCH_SHARES: readonly number\[\] = (\[[^\]]*\]);/.exec(source)[1]),
    CONTACT_PATCH_RINGS: JSON.parse(/const CONTACT_PATCH_RINGS: readonly number\[\] = (\[[^\]]*\]);/.exec(source)[1]),
    rockBedShades: [],
    // (round 3, rubbleKit.ts LowStones) no crushable low stone here: no scuff to conform, release or lay
    lowStones: { *collectScuffs() {}, releasePendingDiscs() {}, layScuffs() {} },
    // (b44) the contact layer's own material: a multiplicative darkening of the ground (props.ts), sliced with its helper
    contactDarkeningMaterial: contactMaterialFromSource(),
    // (ground-269) the street-row aprons' hook toward the ground-surface table's town floor (a shader hook: no draw here)
    apronGroundTableHook: () => {},
    foundryDonors: foundry ? [{ feature: buildingFeatures[0] }] : null,
    // (sealed lane 2026-10-11) a crater clod's drawn footprint for the parked vehicles' seat passes: the fixture runs none
    drawnPlanRecord: () => null, craterClodFootprints: [],
    // (DST-04) the battle scars are crater sites now (props.ts mapCraterSites; world/mapCraters.ts lays their bowls)
    mapCraterSites: craterSites,
    roughenChunk, // (props census #7: ruinGrammar.ts)
    // (the maps lane, 228) no civic area here (world/civic): no room or keep-out leaves a scar out
    civicVetoes: [], civicVetoed: {}, civicGroundVetoAt: () => false,
  };
  const api = new Function(...Object.keys(dependencies), stripTypeScriptTypes(
    groundHelpers + '\nlet reconformFoundryFoundations = null;\n' + code)
    + '\nreturn { run: placeGroundBlendDecals, reconform: () => reconformFoundryFoundations?.() };')(...Object.values(dependencies));
  const geometry = geo => ({ index: geo.index ? Array.from(geo.index.array) : null,
    attributes: Object.fromEntries(Object.entries(geo.attributes).map(([name, attr]) => [name, Array.from(attr.array)])) });
  return { ...api, group, buckets, randoms, commands, buildingFeatures, inputs, disposedInputs, craterSites,
    foundationCount: buildings + crushables + stacks + rocks + (streetRows && !rejectCourtyards ? 84 : 0),
    kinds: () => group.children.map(mesh => mesh.userData.terrainDecalKind),
    snapshot: () => ({ randoms, privateRandoms, heightQueries, commands, pixels: canvas.pixels, clods: buckets.baked.map(geometry),
      meshes: group.children.map(mesh => ({ geometry: geometry(mesh.geometry), data: mesh.userData,
        receiveShadow: mesh.receiveShadow, castShadow: mesh.castShadow, order: mesh.renderOrder,
        map: mesh.material.map.name, transparent: mesh.material.transparent, depthWrite: mesh.material.depthWrite })) }),
    dispose() {
      for (const mesh of group.children) {
        mesh.geometry.dispose(); textures.push(mesh.material.map); mesh.material.dispose();
      }
      for (const geo of [...buckets.stone, ...buckets.baked]) geo.dispose();
      for (const texture of new Set(textures)) texture.dispose();
    },
  };
}

function advanceFoundationInputs(h, iterator) {
  for (let index = 0; index < h.foundationCount; index++) {
    assert.deepEqual(iterator.next(), { done: false,
      value: { fine: true, progress: false, stage: 'ground-foundation-instances' } });
    assert.equal(h.inputs.length, index + 1, 'only one complete instance precedes each private checkpoint');
    const geometry = h.inputs[index];
    assert.ok(geometry.index && geometry.getAttribute('position') && geometry.getAttribute('normal'));
    assert.deepEqual(h.kinds(), [], 'no partially collected foundation mesh is published');
    assert.deepEqual(h.commands, [], 'no texture or Canvas work begins during collection');
    assert.deepEqual(h.disposedInputs, [], 'private inputs remain available until resume or cancellation');
  }
}

for (const [streetRows, foundry, options] of [
  [true, false, {}], [false, true, { buildings: 5, crushables: 3, stacks: 2, rocks: 3 }],
  [true, false, { buildings: 2, rejectCourtyards: true }],
]) {
  const before = groundFixture(groundOriginal, streetRows, foundry, options);
  const after = groundFixture(groundCandidate, streetRows, foundry, options);
  try {
    before.run();
    const iterator = after.run();
    advanceFoundationInputs(after, iterator);
    // (260) a checkpoint after the contact layer and after the scuffs' pool, the aprons still private
    for (let k = 0; k < 2; k++) {
      assert.deepEqual(iterator.next(), { done: false, value: { fine: true, progress: false, stage: 'ground-foundation-layers' } });
      assert.deepEqual(after.kinds(), ['ground-contact'], 'the contact layer alone is published');
    }
    assert.deepEqual(iterator.next(), { done: false, value: { fine: true, progress: false, stage: 'ground-foundations' } });
    assert.deepEqual(after.kinds(), streetRows ? ['ground-contact', 'apron'] : ['ground-contact']);
    // (b44) the contact layer darkens the ground (a multiplicative, unlit, premultiplied blend); the aprons stay lit
    for (const mesh of after.group.children) {
      const contact = mesh.userData.terrainDecalKind === 'ground-contact';
      assert.equal(mesh.material.blending === THREE.MultiplyBlending && mesh.material.isMeshBasicMaterial === true, contact,
        `${mesh.userData.terrainDecalKind}: ${contact ? 'the contact darkening' : 'a lit decal'}`);
    }
    assert.equal(after.randoms.length, 0, 'scar RNG has not started at the first boundary');
    // (battle-spikes-253) a slice a scar, its discs private till the pass ends: no scar decal is published mid-pass
    let scarStep = iterator.next(), scarSlices = 0;
    while (!after.kinds().includes('scorch')) {
      assert.deepEqual(scarStep, { done: false, value: { fine: true, progress: false, stage: 'ground-scars' } });
      scarSlices++;
      scarStep = iterator.next();
    }
    assert.deepEqual(scarStep, { done: false, value: { fine: true, progress: false, stage: 'ground-scars' } });
    assert.equal(scarSlices > 0, after.craterSites.length > 0, 'the scars yield a slice each');
    // (DST-04) a crater is a site now, its bowl laid by world/mapCraters.ts: no flat decal of its own
    assert.equal(after.kinds().includes('crater'), false);
    assert.equal(after.craterSites.length > 0, !options.rejectCourtyards, 'the scars laid their crater sites');
    assert.ok(after.kinds().includes('scorch'));
    assert.equal(after.commands.some(command => command[0] === 'clear'), false, 'churn painter has not started');
    assert.equal(iterator.next().done, true);
    assert.equal(after.kinds().includes('churn'), !options.rejectCourtyards);
    assert.equal(after.buckets.baked.length > 0, !options.rejectCourtyards, 'the craters threw their ejecta');
    assert.ok(after.randoms.length > 0);
    assert.deepEqual(after.snapshot(), before.snapshot(), 'exact geometry, RNG, material policy and canvas command/alpha parity');
    if (foundry) {
      before.buildingFeatures[0].x += 4; after.buildingFeatures[0].x += 4;
      before.reconform(); after.reconform();
      assert.deepEqual(after.snapshot(), before.snapshot(), 'foundry retains the same merged foundation geometry and vertex windows');
    }
  } finally { before.dispose(); after.dispose(); }
}

// Real async wrapper must pace both new boundaries without advancing coarse
// progress. Rejection closes the delegated iterator before another family runs.
for (const cancelAt of ['ground-foundation-layers', 'ground-foundations', 'ground-scars', null]) {
  const h = groundFixture(), iterator = h.run(), failure = new Error('cancel decal family'), ticks = [];
  const steps = (function* () { yield* iterator; yield { fine: true, stage: 'ground-decals' }; })();
  const f = fixture(steps);
  try {
    const pending = f.run({}, {}, 2002, { props: { wrecks: 0 } }, (done, total) => {
      ticks.push([done, total]);
      if (f.events.at(-1)[1]?.stage === cancelAt) throw failure;
    }, true);
    if (cancelAt === null) {
      await pending;
      // (battle-spikes-253) and a slice a scar before the scars' boundary
      const scarSlices = f.events.filter(([, value]) => value?.stage === 'ground-scars').length - 1;
      assert.ok(scarSlices > 0, 'the scars yield a slice each');
      assert.deepEqual(ticks, [...Array.from({ length: h.foundationCount }, () => [0, 1000]),
        [0, 1000], [0, 1000], [0, 1000], ...Array.from({ length: scarSlices }, () => [0, 1000]), [0, 1000], [3, 1000]]);
      assert.ok(h.kinds().includes('churn'));
    } else {
      await assert.rejects(pending, error => error === failure);
      assert.equal(iterator.next().done, true);
      // (DST-04) the scars' craters are sites (world/mapCraters.ts), laid by the scar pass the cancellation reached
      assert.equal(h.craterSites.length > 0, cancelAt === 'ground-scars');
      assert.equal(h.kinds().includes('churn'), false);
      assert.equal(h.commands.some(command => command[0] === 'clear'), false);
      assert.equal(f.runtime._buildDetail, undefined, 'cancelled props cannot publish a runtime');
      assert.equal(f.args[0][6].signal.aborted, true);
      // (260) closed between the layers: the aprons' private discs released
      if (cancelAt === 'ground-foundation-layers') assert.ok(h.disposedInputs.length > 0, 'the private aprons are released');
    }
    assert.equal(f.events.filter(([event]) => event === 'closed').length, 1);
  } finally { h.dispose(); }
}

// Cancel at first/last building, last crushable/stack and first/last courtyard.
// The real public wrapper closes both delegated collectors, including when an
// individual disposer throws; no later instance, Canvas command or runtime runs.
for (const cancelAt of [0, 2, 4, 6, 7, 90]) {
  const h = groundFixture(groundCandidate, true, false,
    { buildings: 3, crushables: 2, stacks: 2, disposeFailureAt: cancelAt === 7 ? 0 : -1 });
  const iterator = h.run(), f = fixture(iterator), failure = new Error('cancel private foundation'), ticks = [];
  try {
    await assert.rejects(f.run({}, {}, 2002, { props: { wrecks: 0 } }, (done, total) => {
      ticks.push([done, total]);
      if (ticks.length - 1 === cancelAt) return Promise.reject(failure);
    }, true), error => error === failure);
    assert.equal(h.inputs.length, cancelAt + 1);
    assert.deepEqual(new Set(h.disposedInputs), new Set(h.inputs), 'release every completed private input');
    assert.equal(h.disposedInputs.length, h.inputs.length, 'dispose each input exactly once');
    assert.deepEqual(h.commands, []);
    assert.deepEqual(h.kinds(), []);
    assert.deepEqual(h.randoms, []);
    assert.deepEqual(ticks, Array.from({ length: cancelAt + 1 }, () => [0, 1000]));
    assert.equal(iterator.next().done, true);
    assert.equal(f.runtime._buildDetail, undefined);
    assert.equal(f.args[0][6].signal.aborted, true);
    assert.equal(f.events.filter(([event]) => event === 'closed').length, 1);
  } finally { h.dispose(); }
}
{
  const h = groundFixture(), iterator = h.run(), f = fixture(iterator);
  const failure = new Error('held foundation checkpoint rejected');
  let rejectTick;
  const heldTick = new Promise((_resolve, reject) => { rejectTick = reject; });
  const pending = f.run({}, {}, 2002, { props: { wrecks: 0 } }, () => heldTick, true);
  try {
    assert.equal(h.inputs.length, 1, 'an unresolved tick holds exactly its completed instance');
    assert.deepEqual(h.commands, []);
    assert.deepEqual(h.kinds(), []);
    assert.deepEqual(h.disposedInputs, []);
    rejectTick(failure);
    await assert.rejects(pending, error => error === failure);
    assert.equal(h.inputs.length, 1);
    assert.deepEqual(h.disposedInputs, h.inputs);
    assert.equal(iterator.next().done, true);
    assert.equal(f.runtime._buildDetail, undefined);
  } finally { h.dispose(); }
}
{
  const before = groundFixture(groundOriginal, false), after = groundFixture(groundCandidate, false);
  const f = fixture(after.run()), ticks = [];
  try {
    before.run();
    await f.run({}, {}, 2002, { props: { wrecks: 0 } }, (...tick) => ticks.push(tick), false);
    assert.deepEqual(ticks, [], 'coarse callers gain no callbacks or awaited foundation boundary');
    assert.deepEqual(after.snapshot(), before.snapshot());
  } finally { before.dispose(); after.dispose(); }
}

// The street control is the live block with only its two completed-family yields removed (2026-10-01: the sha256
// pin of that block, which froze the street geometry code at 03748e0b0, is retired).
const streetStart = source.indexOf('  function beginWaterworksRubbleCapture()');
const streetLast = "  yield { fine: true, stage: 'street-details' };\n";
const streetEnd = source.indexOf(streetLast, streetStart);
assert.ok(streetStart > 0 && streetEnd > streetStart);
const streetCandidate = source.slice(streetStart, streetEnd + streetLast.length);
const streetOriginal = streetCandidate.replace(
  /\n  yield \{ fine: true, progress: false, stage: 'street-(rubble|curbs)' \};/g, '');

function streetFixture(code = streetCandidate) {
  const completed = [], randoms = [], packets = [], random = seededRandom(2002);
  const complete = family => { completed.push(family); randoms.push(random()); };
  const operations = {
    beginWaterworksRubbleCapture() { return packets; },
    // (battle-spikes-253) the rubble and the kerbs are generators now (a slice a pile, a street): yield* takes them
    *placeStreetRubble() { complete('rubble'); },
    *placeStreetCurbs() { complete('curbs'); },
    placeCentralMonument() { complete('monument'); },
  };
  // Replace only the operation declarations with completed-operation spies;
  // retain the actual caller/yield scheduling text.
  for (const name of Object.keys(operations)) {
    const declaration = new RegExp(`^  function\\*? ${name}\\([^\\n]*\\n[\\s\\S]*?^  }\\n`, 'm');
    assert.ok(declaration.test(code), name);
    code = code.replace(declaration, '');
  }
  const run = new Function(...Object.keys(operations),
    `return function* () {\n${code}\n};`)(...Object.values(operations));
  return { iterator: run(), completed, randoms };
}

const streetControl = streetFixture(streetOriginal);
assert.deepEqual([...streetControl.iterator], [{ fine: true, stage: 'street-details' }]);
for (const cancelAt of [0, 1, null]) {
  const h = streetFixture(), f = fixture(h.iterator), ticks = [];
  const failure = new Error('cancel street family');
  const pending = f.run({}, {}, 2002, { props: { wrecks: 0 } }, (done, total) => {
    ticks.push([done, total]);
    assert.deepEqual(h.completed, ['rubble', 'curbs', 'monument'].slice(0, ticks.length),
      'each checkpoint follows only its completed family');
    if (ticks.length - 1 === cancelAt) throw failure;
  }, true);
  if (cancelAt === null) {
    await pending;
    assert.deepEqual(ticks, [[0, 1000], [0, 1000], [3, 1000]]);
    assert.deepEqual(h.completed, streetControl.completed);
    assert.deepEqual(h.randoms, streetControl.randoms, 'new waits preserve deterministic operation order');
    assert.deepEqual(f.events.filter(([event]) => event === 'work').map(([, step]) => step), [
      { fine: true, progress: false, stage: 'street-rubble' },
      { fine: true, progress: false, stage: 'street-curbs' },
      { fine: true, stage: 'street-details' },
    ]);
  } else {
    await assert.rejects(pending, error => error === failure);
    assert.deepEqual(ticks, Array.from({ length: cancelAt + 1 }, () => [0, 1000]));
    assert.deepEqual(h.completed, streetControl.completed.slice(0, cancelAt + 1));
    assert.deepEqual(h.randoms, streetControl.randoms.slice(0, cancelAt + 1));
    assert.equal(h.iterator.next().done, true, 'IteratorClose prevents every later family');
    assert.equal(f.runtime._buildDetail, undefined, 'cancelled street work cannot publish a runtime');
    assert.equal(f.args[0][6].signal.aborted, true);
  }
  assert.equal(f.events.filter(([event]) => event === 'closed').length, 1);
}
{
  const h = streetFixture(), f = fixture(h.iterator), ticks = [];
  await f.run({}, {}, 2002, null, (...tick) => ticks.push(tick), false);
  assert.deepEqual(ticks, [], 'legacy coarse callers do not gain a new paint boundary');
  assert.deepEqual(h.completed, streetControl.completed);
  assert.deepEqual(h.randoms, streetControl.randoms);
}

// Each checkpoint follows completed work, before the next expensive owner;
// no geometry formula, RNG draw or source-acquisition order is rewritten.
for (const [operation, stage, next] of [
  ['yield* placeTankWrecks();', 'wrecks-finalized', 'function beginWaterworksRubbleCapture'],
  ['yield* placeStreetRubble();', 'street-rubble', 'function* placeStreetCurbs'],
  ['yield* placeStreetCurbs();', 'street-curbs', 'function placeCentralMonument'],
  ['placeCentralMonument();', 'street-details', 'function* placeGroundBlendDecals'],
  ['yield* placeFoundationDecals();', 'ground-foundations', 'placeBattleScars(corridors);'],
  ['placeBattleScars(corridors);', 'ground-scars', 'placeTrackTears(corridors);'],
  ['yield* placeGroundBlendDecals();', 'ground-decals', 'let poleIM:'],
  ['  yield* dressMapExtrasSteps({', 'map-extras', 'function composeAuthoredLoggingYard'],
]) {
  const op = source.indexOf(operation), checkpoint = source.indexOf("stage: '" + stage + "'", op);
  assert.ok(op > 0 && checkpoint > op && checkpoint < source.indexOf(next, op), stage);
}
assert.match(source, /if \(!workerWrecks\) return yield\* bakeTankWreckSteps/, 'headless path still uses the cooperative bake');
assert.match(source, /const baked = yield\* bakeFor\(specId, state\)/);
assert.match(source, /finally \{[\s\S]*disposeWreckBakeCache\(\);/);
console.log('propsScheduling.selftest: real wrapper cadence, cleanup, completed-work boundaries and placement-committed wreck selection pass');
