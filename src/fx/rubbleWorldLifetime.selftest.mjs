// rubbleWorldLifetime.selftest.mjs — a rubble body's material lives as long as the world whose texture it draws
// (roster-growth-279, Main 2026-11-27). The bodies made one material per bucket albedo map and kept it for the page: each
// new map added its own (verdant 11, desert 2, urban 9 in the Garage-return probe's registry ledger), each holding that
// world's texture and a cascade registration nothing drew.
//
// Pins: a second world's binding drops the first world's materials (disposed, released from the cascades), their meshes
// and geometry, and their bodies; a rematch on the same textures keeps every material and warms nothing again; the fx
// runtime's world binding (effects.ts attachWorld) is what calls it. Control: without the drop, the first world's
// materials stay registered after the second world binds (the shape the ledger saw), so the pins would fail.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import * as THREE from 'three';
import { createRubbleBodies } from './rubbleBodies.ts';
import { createFx } from './effects.ts';

const require = createRequire(import.meta.url);
const { createCanvas } = require('@napi-rs/canvas');
globalThis.document ??= { createElement: () => createCanvas(1, 1) };

/** A world: its buckets' surface materials, each on its own albedo texture. */
const worldOf = (buckets) => {
  const surfaces = new Map(buckets.map((b) => [b, new THREE.MeshStandardMaterial({ map: new THREE.Texture() })]));
  return { surfaces, materialFor: (bucket) => surfaces.get(bucket) ?? null };
};
const ledger = () => {
  const registered = new Set();
  const disposed = new Set();
  return {
    registered, disposed,
    setupMaterial(m) { registered.add(m); m.addEventListener('dispose', () => disposed.add(m)); },
    releaseMaterial(m) { registered.delete(m); },
  };
};
const bodyMaterials = (bodies) => new Set(bodies.group.children.map((c) => c.material));
const throwOne = (bodies, bucket) => bodies.throw(bucket, 'block', 0, 2, 0, 0, 0, 0, 1, 0.5, 0.5, 0.5, 0, 0, 0, 0, 0, 0, 1, 1, 1, 0);

/** Two worlds in sequence; `drop` false is the reverted fix (the bodies never told of the second world). */
function twoWorlds(drop) {
  let now = 0;
  const reg = ledger();
  let current = worldOf(['brick', 'plaster', 'slate']);
  const bodies = createRubbleBodies({ now: () => now, environment: () => ({ groundAt: () => 0 }),
    materialFor: (b) => current.materialFor(b), capacity: 8, setupMaterial: reg.setupMaterial, releaseMaterial: reg.releaseMaterial });
  bodies.prewarm(current.surfaces.keys());
  assert.ok(throwOne(bodies, 'brick'), 'a body on the first world');
  const first = bodyMaterials(bodies);
  const firstGeometries = bodies.group.children.map((c) => c.geometry);
  let geometriesDisposed = 0;
  for (const g of firstGeometries) g.addEventListener('dispose', () => geometriesDisposed++);
  assert.equal(first.size, 3, 'one body material per bucket map');
  current = worldOf(['brick', 'stone']); // the next map: a brick of its own texture, and a bucket the first had not
  if (drop) assert.equal(bodies.retainBuckets(current.surfaces.keys()), 3, 'the first world\'s three materials drop');
  bodies.prewarm(current.surfaces.keys());
  return { bodies, reg, first, firstGeometries, geometriesDisposed: () => geometriesDisposed, current };
}

// ---- a second world drops the first world's materials, meshes, geometry and bodies ----
{
  const { bodies, reg, first, firstGeometries, geometriesDisposed, current } = twoWorlds(true);
  for (const m of first) {
    assert.ok(!reg.registered.has(m), `${m.uuid.slice(0, 8)}: released from the cascades`);
    assert.ok(reg.disposed.has(m), 'and disposed');
    assert.ok(m.map?.isTexture && m.map.version === 0, 'its map is the world\'s: never disposed by the bodies');
  }
  assert.equal(geometriesDisposed(), firstGeometries.length, 'every mesh of theirs gives up its own geometry');
  const now = bodyMaterials(bodies);
  for (const m of now) assert.ok(!first.has(m), 'no body mesh draws a dropped material');
  assert.equal(now.size, 2, 'the second world\'s two buckets, warmed (the brick again, on its own texture)');
  assert.deepEqual([...now].map((m) => m.map).sort(), [...current.surfaces.values()].map((s) => s.map).sort(),
    'each drawing the second world\'s textures');
  assert.equal(bodies.stats().live, 0, 'the first world\'s body went with its mesh');
  assert.equal(bodies.pool.stats().bodies, 0, 'and its handle with the pool');
  assert.equal(reg.registered.size, 2, 'only the second world\'s registrations stay');
}

// ---- a rematch on the same textures keeps every material and warms nothing ----
{
  let now = 0;
  const reg = ledger();
  const world = worldOf(['brick', 'plaster']);
  const bodies = createRubbleBodies({ now: () => now, environment: () => ({ groundAt: () => 0 }),
    materialFor: (b) => world.materialFor(b), capacity: 8, setupMaterial: reg.setupMaterial, releaseMaterial: reg.releaseMaterial });
  assert.ok(bodies.prewarm(world.surfaces.keys()) > 0);
  const before = bodyMaterials(bodies);
  const meshesBefore = bodies.stats().meshes;
  assert.equal(bodies.retainBuckets(world.surfaces.keys()), 0, 'the same maps: nothing dropped');
  assert.equal(bodies.prewarm(world.surfaces.keys()), 0, 'and nothing warmed again');
  assert.ok(bodies.stats().meshes === meshesBefore, 'and no mesh added or dropped');
  assert.deepEqual(bodyMaterials(bodies), before);
  assert.equal(reg.disposed.size, 0);
}

// ---- control: the reverted fix keeps the first world's registrations (what the ledger saw), so the pins above fail ----
{
  const { reg, first } = twoWorlds(false);
  const kept = [...first].filter((m) => reg.registered.has(m) && !reg.disposed.has(m));
  assert.equal(kept.length, 3, 'without the drop the first world\'s three materials stay registered, undrawn');
}

// ---- the fx runtime drops them when it binds a new world (effects.ts attachWorld) ----
{
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(55, 16 / 9, 0.5, 5000);
  const reg = ledger();
  let current = null;
  let recordQueries = 0;
  const seamOf = (w) => ({
    // the rubble bodies' environment reads the world's static records once per bound world
    bodyRecordQuery() { recordQueries++; return (minX, minZ, maxX, maxZ, out) => out; },
    patchStructureMaterials(patch) {
      let n = 0;
      for (const [bucket, material] of w.surfaces) { patch(material, { role: 'surface', bucket, batched: false, mesh: null }); n++; }
      return n;
    },
  });
  const fx = createFx({ scene, camera, renderer: null, anisotropy: 1, setupShadowMaterial: reg.setupMaterial,
    releaseShadowMaterial: reg.releaseMaterial }, { getHeightAt: () => 0, getNormalAt: () => new THREE.Vector3(0, 1, 0) },
  { seed: 7, world: () => current });
  const rubbleMaterials = () => {
    const out = new Set();
    fx.group.traverse((o) => { if (o.isInstancedMesh && o.name.startsWith('fx-rubble-body-')) out.add(o.material); });
    return out;
  };
  const a = worldOf(['brick', 'plaster']);
  current = seamOf(a);
  fx.warmStructures(new THREE.Vector3(0, 0, 0));
  const first = rubbleMaterials();
  assert.equal(first.size, 2, 'the first world\'s bucket maps warmed as body materials');
  const b = worldOf(['brick']);
  current = seamOf(b);
  fx.prepareWorldMaterials();
  for (const m of first) assert.ok(!reg.registered.has(m) && reg.disposed.has(m), 'the runtime\'s next world drops the first\'s');
  fx.warmStructures(new THREE.Vector3(0, 0, 0));
  const second = rubbleMaterials();
  assert.equal(second.size, 1);
  assert.equal([...second][0].map, b.surfaces.get('brick').map, 'the next world\'s brick on its own texture');
  fx.resetAll();

  // (roster-growth-279) a released world leaves the runtime: its materials go now, not at the next battle's binding
  // (patchedWorld kept the desktop-released world reachable through the Garage); another world's release changes nothing
  assert.equal(fx.releaseWorld({}), false, 'a world the runtime is not bound to: nothing');
  assert.equal(rubbleMaterials().size, 1, 'and its materials stay');
  const bound = current;
  const queriesBound = recordQueries;
  assert.ok(queriesBound > 0, 'the bodies bound the world\'s records');
  assert.equal(fx.releaseWorld(bound), true, 'the bound world lets go');
  for (const m of second) assert.ok(!reg.registered.has(m) && reg.disposed.has(m), 'its rubble materials released and disposed');
  assert.equal(rubbleMaterials().size, 0, 'no body mesh draws them');
  assert.equal(fx.releaseWorld(bound), false, 'released once');
  // the bodies' environment let it go too: bound again, the same world's records are read afresh
  current = bound;
  fx.warmStructures(new THREE.Vector3(0, 0, 0));
  assert.equal(recordQueries, queriesBound + 1, 'the bodies\' environment no longer held the released world');
  assert.equal(fx.releaseWorld(bound), true);
  const c = worldOf(['plaster']);
  current = seamOf(c);
  fx.warmStructures(new THREE.Vector3(0, 0, 0));
  assert.equal([...rubbleMaterials()][0].map, c.surfaces.get('plaster').map, 'the next world binds afresh');
  fx.resetAll();
}

// ---- main.ts: every world the coordinator releases leaves the fx runtime (worldBuildCoordinator onReleased) ----
{
  const { readFileSync } = await import('node:fs');
  const main = readFileSync(new URL('../main.ts', import.meta.url), 'utf8');
  assert.match(main, /onReleased: \(world\) => \{\s*fxRuntimeAccess\.current\?\.releaseWorld\(world\);/,
    'the coordinator\'s release reaches the fx runtime');
}

// ---- (roster-growth-280) every world the fx runtime keeps between calls is one releaseWorld lets go: a factory `let` typed
// as the world seam (FxWorldSeam) is named in releaseWorld's body. A seam kept anywhere else (the drones' flight-home seam
// was) holds a released world through the Garage until the next battle replaces it. Control: a planted kept seam fails.
{
  const { readFileSync } = await import('node:fs');
  const effects = readFileSync(new URL('./effects.ts', import.meta.url), 'utf8');
  const keptSeams = (text) => [...text.matchAll(/\blet (\w+): FxWorldSeam \| null\b/g)].map((m) => m[1]);
  const releaseBody = (text) => { const at = text.indexOf('function releaseWorld(w: unknown): boolean {'); return at < 0 ? '' : text.slice(at, text.indexOf('\n  }\n', at)); };
  const unreleased = (text) => keptSeams(text).filter((name) => !new RegExp(`\\b${name} === w\\b`).test(releaseBody(text)));
  assert.ok(keptSeams(effects).length >= 3, `the runtime's kept seams are found (${keptSeams(effects).join(', ')})`);
  assert.ok(releaseBody(effects).length > 0, 'releaseWorld is found');
  assert.deepEqual(unreleased(effects), [], 'every seam the fx runtime keeps is released with its world');
  const planted = effects.replace('function releaseWorld(w: unknown): boolean {', 'let plantedSeam: FxWorldSeam | null = null;\n  function releaseWorld(w: unknown): boolean {');
  assert.deepEqual(unreleased(planted), ['plantedSeam'], 'control: a kept seam releaseWorld never names is found');
}

console.log('rubbleWorldLifetime selftest: ok');
