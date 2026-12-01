import assert from 'node:assert/strict';
import { createDugHeightFieldProxy, createLiveHeightFieldProxy, releaseDugGround } from './liveHeightFieldProxy.ts';
import v8 from 'node:v8';
import vm from 'node:vm';
import { createTerrainDeformation } from '../sim/terrainDeformation.ts';

const calls = { exact: 0, fast: 0 };
const normal = { x: 0, y: 1, z: 0 };
let exactMode = false;
let world = {
  heightField: {
    size: 800,
    minY: -12,
    maxY: 44,
    getHeightAt: (x, z) => { calls.exact += 1; return x + z + 100; },
    getHeightAtFast: (x, z) => { calls.fast += 1; return x + z; },
    getNormalAt: () => normal,
    getGroundType: () => 'soft',
    getWaterMaskAt: () => 0.25,
    getTrackSurfaceAt: () => 3,
  },
};
const fallbackNormal = { x: 0, y: 1, z: 0, fallback: true };
const proxy = createLiveHeightFieldProxy({
  getWorld: () => world,
  useExactHeight: () => exactMode,
  upNormal: fallbackNormal,
});

assert.equal(proxy.getHeightAt(2, 3), 5);
assert.deepEqual(calls, { exact: 0, fast: 1 });
exactMode = true;
assert.equal(proxy.getHeightAt(2, 3), 105);
assert.equal(proxy.getHeightAtFast(2, 3), 5);
assert.equal(proxy.getHeightAtExact(2, 3), 105);
assert.deepEqual(calls, { exact: 2, fast: 2 });
assert.equal(proxy.getNormalAt(0, 0), normal);
assert.equal(proxy.getGroundType(0, 0), 'soft');
assert.equal(proxy.getWaterMaskAt(0, 0), 0.25);
assert.equal(proxy.getTrackSurfaceAt(0, 0), 3);
const priorField = world.heightField;
world = { heightField: { ...priorField, getTrackSurfaceAt: () => 2 } };
assert.equal(proxy.getTrackSurfaceAt(0, 0), 2, 'same proxy follows rematch/map replacement');
world = { heightField: { ...priorField, getTrackSurfaceAt: undefined } };
assert.equal(proxy.getTrackSurfaceAt(0, 0), 0, 'older/mock field stays ordinary');
assert.equal(proxy.size, 800);
assert.equal(proxy.minY, -12);
assert.equal(proxy.maxY, 44);
assert.equal(proxy.getWaterSurfaceHeightAt(2, 3), 105, 'unbuilt sheet falls back to authored bed');
world = { heightField: { ...priorField, getWaterDepthAt: () => 0.58,
  getWaterSurfaceHeightAt: () => 106.25 } };
assert.equal(proxy.getWaterSurfaceHeightAt(2, 3), 106.25, 'contact uses rendered sheet, not analytic depth');
exactMode = false;
assert.equal(proxy.getWaterSurfaceHeightAt(2, 3), 106.25, 'live/capture modes agree on visible waterline');
world = { heightField: { ...priorField, getWaterSurfaceHeightAt: () => 203 } };
assert.equal(proxy.getWaterSurfaceHeightAt(2, 3), 203, 'map replacement cannot retain the previous sampler');

world = null;
assert.equal(proxy.getHeightAt(2, 3), 0);
assert.equal(proxy.getNormalAt(0, 0), fallbackNormal);
assert.equal(proxy.getGroundType(0, 0), 'hard');
assert.equal(proxy.getWaterMaskAt(0, 0), 0);
assert.equal(proxy.getTrackSurfaceAt(0, 0), 0);
assert.equal(proxy.getWaterSurfaceHeightAt(0, 0), 0);
assert.equal(proxy.size, 1000);

// DST-04 (2026-10-15): the dug ground — the world's bound overlay added as the simulation adds it, every other member
// read through; a rebind swaps the wrapper, an unbind returns the base
{
  const flatNormal = { x: 0, y: 1, z: 0 };
  const base = { size: 1000, minY: 0, maxY: 10, getHeightAt: () => 2, getHeightAtFast: () => 2, getContactHeightAt: () => 2,
    getNormalAt: () => flatNormal, getGroundType: () => 'soft' };
  let bound = null;
  const dug = createDugHeightFieldProxy(base, () => bound);
  assert.equal(dug.getHeightAt(0, 0), 2, 'unbound: the base');
  assert.equal(dug.getNormalAt(0, 0), flatNormal);
  const ground = createTerrainDeformation();
  ground.addCrater(0, 0, 3.4, 1.37, 0.41, 77);
  bound = ground;
  assert.equal(dug.getHeightAt(0, 0), 2 + ground.offsetAt(0, 0), 'heights add offsetAt (the sim\'s getHeightAt)');
  assert.equal(dug.getHeightAtFast(0.3, 0.2), 2 + ground.offsetAt(0.3, 0.2));
  assert.equal(dug.getContactHeightAt(0.4, -0.7), 2 + ground.contactOffsetAt(0.4, -0.7), 'the contact surface adds contactOffsetAt');
  assert.ok(dug.getHeightAt(0, 0) < 1, 'into the bowl');
  const wall = dug.getNormalAt(2.2, 0);
  assert.ok(wall.y < 0.99 && wall.x < 0, 'the bowl wall\'s normal leans into it');
  assert.equal(dug.getGroundType(0, 0), 'soft', 'the rest reads through');
  assert.equal(dug.size, 1000);
  assert.ok(dug.maxY >= 10 + 0.41, 'maxY counts the overlay\'s raise');
  assert.equal(dug.getHeightAt(300, 300), 2, 'far from every stamp: the base');
  bound = null;
  assert.equal(dug.getHeightAt(0, 0), 2, 'unbound again: the base');
}

// (roster-growth-279) a released world's overlay leaves the dug proxy: with no query after the release (the Garage), the
// proxy kept it bound (the control); releaseDugGround lets it go, and the next query binds the live overlay again
v8.setFlagsFromString('--expose-gc');
const collect = vm.runInNewContext('gc');
const settleGc = async () => { for (let i = 0; i < 3; i++) { await new Promise((done) => setTimeout(done, 0)); collect(); } };
for (const release of [false, true]) {
  const base = { size: 1000, minY: 0, maxY: 10, getHeightAt: () => 2, getHeightAtFast: () => 2, getContactHeightAt: () => 2,
    getNormalAt: () => ({ x: 0, y: 1, z: 0 }), getGroundType: () => 'soft' };
  let bound = null;
  const dug = createDugHeightFieldProxy(base, () => bound);
  let ref = null;
  (() => {
    const ground = createTerrainDeformation();
    ground.addCrater(0, 0, 3.4, 1.37, 0.41, 77);
    bound = ground;
    assert.ok(dug.getHeightAt(0, 0) < 1, 'setup: the battle\'s crater is drawn');
    ref = new WeakRef(ground);
    bound = null; // the world released: its overlay is no longer the live world's
  })();
  if (release) releaseDugGround(dug);
  await settleGc();
  if (!release) { assert.ok(ref.deref(), 'control: with no query since, the proxy keeps the released overlay'); continue; }
  assert.equal(ref.deref(), undefined, 'released: the overlay is unreachable through the proxy');
  const next = createTerrainDeformation();
  next.addCrater(0, 0, 3.4, 1.37, 0.41, 77);
  bound = next;
  assert.equal(dug.getHeightAt(0, 0), 2 + next.offsetAt(0, 0), 'the next query binds the live overlay, as before');
}

console.log('liveHeightFieldProxy.selftest: fast live and exact authoring terrain paths pass; the dug ground follows the bound overlay, and lets a released one go');
