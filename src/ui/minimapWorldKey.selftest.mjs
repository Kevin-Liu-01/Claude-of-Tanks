// minimapWorldKey.selftest.mjs (roster-growth-279, Main 2026-11-28): the HUD's height field is its world's. The minimap's
// install, the HUD's only writer of its line-of-sight field (hud.ts heightFieldRef), was keyed by map id: a world rebuilt
// on the same map (the desktop release, then a battle there) never installed, so every HUD kept the released world's
// field (and through createMap's scope the whole world) for the next battle; and nothing let it go at the Garage.
// The install is keyed by the world now (minimapAssetRuntime.ts), a released world is forgotten (worldActivationRuntime's
// onReleased), and every HUD drops its field (hudWorldRelease.ts, main.ts onReleased).
//
// Rows, each with its control: (1) a rebuilt world on the same map installs its own field and the released world is
// unreachable (control: the map-id key skips the install); (2) a rematch on a kept world keeps the field, no reinstall;
// (3) a release with no next battle leaves no HUD holding the field (control: without the releases the world is held).
// Drawn: the field differs only in identity; two builds of a map give the same heights, which is all the line-of-sight
// test, the pointers' ground and the aerial HUD read from it.
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { pathToFileURL } from 'node:url';
import v8 from 'node:v8';
import vm from 'node:vm';
import { createMinimapAssetRuntime } from './minimapAssetRuntime.ts';
import { registerHudHeightFieldReleaser, releaseWorldHeightField } from './hudWorldRelease.ts';
import { createHeightField } from '../world/terrain.ts';
import { worldBuildConfig } from '../world/worldBuildConfig.ts';

v8.setFlagsFromString('--expose-gc');
const collect = vm.runInNewContext('gc');
const settleGc = async () => { for (let i = 0; i < 4; i++) { await new Promise((done) => setTimeout(done, 0)); collect(); } };

/** A page: the active world, a HUD (its field set by the install, its releaser registered), the minimap runtime. */
function page(createRuntime = createMinimapAssetRuntime) {
  const state = { active: null, installs: 0 };
  const hud = { heightFieldRef: null };
  const release = (field) => { if (field === hud.heightFieldRef) hud.heightFieldRef = null; };
  registerHudHeightFieldReleaser(release);
  const runtime = createRuntime({
    isReady: () => true,
    getActiveWorld: () => state.active,
    isPrepared: () => true,
    loadAsset: async (world) => { state.installs++; hud.heightFieldRef = world.heightField; return true; },
    buildFallback: () => {},
    assetUrl: (mapId) => `/minimaps/${mapId}.webp`,
    now: () => 0,
  });
  /** The world's owner releasing it (worldActivationRuntime's onReleased, then main's). */
  const releaseWorld = (world) => { runtime.forget?.(world); releaseWorldHeightField(world.heightField); };
  return { state, hud, release, runtime, releaseWorld };
}
const worldOn = (mapId) => ({ mapId, heightField: { mapId, heights: new Float32Array(1 << 16) } });

// ---- (1) a rebuilt world on the same map installs its own field; the released world is unreachable ----
async function rebuiltSameMap(createRuntime) {
  const p = page(createRuntime);
  let ref = null;
  (() => {
    const a = worldOn('verdant');
    p.state.active = a;
    return p.runtime.queue(a);
  })();
  await new Promise((done) => setTimeout(done, 0));
  (() => {
    const a = p.state.active;
    ref = new WeakRef(a);
    p.state.active = null;
    p.releaseWorld(a); // the desktop Garage release
  })();
  const b = worldOn('verdant'); // the next battle on verdant builds a new world
  p.state.active = b;
  await p.runtime.queue(b);
  await settleGc();
  return { p, b, aAlive: !!ref.deref() };
}
{
  const { p, b, aAlive } = await rebuiltSameMap();
  assert.equal(p.state.installs, 2, '(1) the rebuilt world installs its own minimap');
  assert.equal(p.hud.heightFieldRef, b.heightField, '(1) the HUD\'s field is the new world\'s');
  assert.equal(aAlive, false, '(1) the released world is unreachable through the runtime and the HUD');
}
{
  // control: the map-id key (the runtime as it was, this one comparison reverted) skips the rebuilt world's install
  const source = readFileSync(new URL('./minimapAssetRuntime.ts', import.meta.url), 'utf8');
  const mapKeyed = source.replace('|| installedWorld === world) return null;', '|| installedWorld?.mapId === world.mapId) return null;');
  assert.notEqual(mapKeyed, source, 'control: the key comparison found');
  const dir = mkdtempSync(join(tmpdir(), 'rg279-minimap-'));
  try {
    const file = join(dir, 'minimapAssetRuntime.mapkey.ts');
    writeFileSync(file, mapKeyed.replace("import type { RuntimeValue } from '../runtimeTypes.ts';", 'type RuntimeValue = unknown;'));
    const { createMinimapAssetRuntime: mapKeyedFactory } = await import(pathToFileURL(file).href);
    // the runtime as it was: keyed by map id, and nothing forgot a released world
    const mapKeyedRuntime = (options) => { const { forget: _dropped, ...rest } = mapKeyedFactory(options); return rest; };
    const { p } = await rebuiltSameMap(mapKeyedRuntime);
    assert.equal(p.state.installs, 1, 'control: keyed by map id, the rebuilt world never installs');
    assert.equal(p.hud.heightFieldRef, null, 'control: and the HUD runs the next battle without the new world\'s field');
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

// ---- (2) a rematch on a kept world: the field stays, nothing reinstalls ----
{
  const p = page();
  const a = worldOn('desert');
  p.state.active = a;
  await p.runtime.queue(a);
  assert.equal(p.runtime.queue(a), null, '(2) the kept world is the installed one: no reinstall');
  assert.equal(p.state.installs, 1);
  assert.equal(p.hud.heightFieldRef, a.heightField, '(2) the HUD keeps its field through the rematch');
}

// ---- (3) a release with no next battle: no HUD holds the field ----
for (const released of [false, true]) {
  const p = page();
  let ref = null;
  await (async () => {
    const a = worldOn('frontier');
    p.state.active = a;
    await p.runtime.queue(a);
    ref = new WeakRef(a.heightField);
    p.state.active = null;
    if (released) p.releaseWorld(a);
  })();
  await settleGc();
  if (!released) { assert.ok(ref.deref(), '(3) control: without the releases the HUD keeps the released world\'s field'); continue; }
  assert.equal(p.hud.heightFieldRef, null, '(3) the HUD holds no field at the Garage');
  assert.equal(ref.deref(), undefined, '(3) the released world\'s field is unreachable');
}

// ---- drawn: two builds of a map read the same heights (the HUD's reads: line of sight, pointer ground, aerial ground) ----
{
  // (as the live world builds its field: createHeightField over the map's build config, world/map.ts)
  const first = createHeightField(1337, worldBuildConfig('verdant', null));
  const second = createHeightField(1337, worldBuildConfig('verdant', null));
  assert.notEqual(first, second, 'two builds, two fields');
  let compared = 0;
  for (let x = -480; x <= 480; x += 37) for (let z = -480; z <= 480; z += 41) {
    assert.equal(second.getHeightAt(x, z), first.getHeightAt(x, z), `the same height at ${x}, ${z}`);
    compared++;
  }
  assert.ok(compared > 600);
}

// ---- the wiring: the world runtime forgets the world and every HUD releases its field on onReleased ----
{
  const activation = readFileSync(new URL('../world/worldActivationRuntime.ts', import.meta.url), 'utf8');
  assert.match(activation, /onReleased: \(world\) => \{\s*minimapAssets\.forget\(world\);\s*coordinatorDependencies\.onReleased\?\.\(world\);/,
    'the world runtime forgets a released world before the caller\'s owners run');
  const hud = readFileSync(new URL('./hud.ts', import.meta.url), 'utf8');
  assert.match(hud, /registerHudHeightFieldReleaser\(releaseHeightField\);/, 'each HUD registers its releaser');
  assert.match(hud, /\n {4}releaseHeightField,\n/, 'and keeps it alive through its runtime');
}

console.log('minimapWorldKey.selftest: the HUD\'s field is its world\'s: a rebuilt world installs its own (the map-id key skipped it), a '
  + 'kept world keeps it, a released world is held by no HUD; two builds of a map read the same heights');
