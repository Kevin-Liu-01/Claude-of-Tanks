/** Renderer-free integration of the production props runtime, not a copied break policy.
 * Construction supplies actual kit meshes and small deterministic placement records;
 * the unmodified post-build closure owns hashing, mutation, animation and reset.
 * No browser/canvas/GPU performance claim is made by this test.
 */
import { cadenceFrames, presentationRatio } from '../engine/presentationCadence.ts';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import { compileFunction } from 'node:vm';
import * as THREE from 'three';
import { DESTRUCTIBLE_TYPES } from './maps/inhabitKit.ts';
import * as seam from './destructibles.ts';
import * as loose from './loosePropPhysics.ts';
import { createLoosePropBodies } from './loosePropBodies.ts';
import { setToppleAxis, settledToppleAngle } from './topple.ts';
import { registerWorldNightLighting } from './worldNightLighting.ts';
import { installNightEmissionMask } from '../engine/nightEmissionMaterial.ts';
import { setWorldNightFixtureActive } from './worldNightFixtureInstances.ts';
import { createAuthorityObstacles } from '../mp/presentation/authorityObstacles.ts';
import { createPropCrushPresentation } from './propCrushPresentation.ts';
import { CIVILIAN_VEHICLE_RECEIPTS } from './maps/civilianVehicleKit.ts';
import { DESTRUCTIBLE_BUILDING_TYPES } from './maps/structureKit.ts';
import { isFortifiedCoverRecord } from '../sim/fortifiedCover.ts';
import { setCrushedRecords, shellSparesStoppedRecord } from './collision.ts';

const source = readFileSync(new URL('./props.ts', import.meta.url), 'utf8');
const start = source.indexOf('  const D_CELL = 8;');
const end = source.indexOf('\n  return { group, obstacles, colliders,', start);
assert.ok(start > 0 && end > start, 'production post-build runtime boundaries exist');
// (perf-248) the async build's join for the broken-vehicle pool is a generator step; the fixture has no pool (vehiclePool
// null below), so the yield becomes a no-op statement and the plain function compiles
const BROKEN_JOIN = "yield { stage: 'broken-vehicles', brokenVehicles: vehiclePool.settled(BROKEN_VEHICLE_WAIT_MS), stealBrokenVehicle };";
assert.ok(source.slice(start, end).includes(BROKEN_JOIN), 'the runtime tail joins the broken-vehicle pool (perf-248)');
// (battle-spikes-253) and its structure shells' join is a generator a structure a step; the fixture's stub is plain
const SHELL_JOIN = 'yield* joinStructureShells(); // (Plan W)';
assert.ok(source.slice(start, end).includes(SHELL_JOIN), 'the runtime tail joins the structure shell pool (Plan W)');
const runtimeSource = stripTypeScriptTypes(`function fixture() {${source.slice(start, end).replace(BROKEN_JOIN, 'void 0;').replace(SHELL_JOIN, 'joinStructureShells(); // (Plan W)')}
return { crushDestructible, crushProp, resetDestructibles, updateProps, crushAnims, pendingBlasts, registerDestructibles };
}`);
const runtimeBody = runtimeSource.slice(runtimeSource.indexOf('{') + 1, runtimeSource.lastIndexOf('}'));

function seeded(seed) {
  return () => {
    seed = Math.imul(seed ^ (seed >>> 15), 1 | seed) + 0x6d2b79f5 | 0;
    return (seed >>> 0) / 4294967296;
  };
}

// (2026-11-02 audit R2) a toss-class kind (a rammed churn's ballistic arc): no map lays one today, the runtime keeps the path
const FIXTURE_TYPES = { tossbarrel: { ...DESTRUCTIBLE_TYPES.barrel, cls: 'toss' } };
function makeRecord(kind, index, x, z, pools, rng) {
  const meta = FIXTURE_TYPES[kind] ?? DESTRUCTIBLE_TYPES[kind];
  let pool = pools.get(kind);
  if (!pool) {
    pool = { meta, mats4: [], records: [], nBroken: 0 };
    pools.set(kind, pool);
  }
  const record = {
    kind, cls: meta.cls, x, y: 0, z, yaw: 0, sc: 1, r: meta.r, h: meta.h,
    slot: pool.mats4.length, state: 0, ob: null,
  };
  if (meta.contact === 'ob') {
    record.ob = {
      min: [x - meta.r, 0, z - meta.r], max: [x + meta.r, meta.h, z + meta.r],
      propIdx: index, kind, crushable: true, crushed: false,
    };
    if (meta.collider) record.col = { ...record.ob, dead: false };
  } else record.loopRef = { x, y: 0, z, r: meta.r, h: meta.h, recIdx: index, toppled: false };
  if (meta.cls === 'physics') {
    record.body = loose.createLoosePropBody({ x, baseY: 0, z, radius: meta.bodyR,
      height: meta.h, mass: meta.mass, restitution: meta.bounce, spinBias: rng() - 0.5 });
    record.looseListed = false;
  }
  pool.mats4.push(new THREE.Matrix4().makeTranslation(x, 0, z));
  pool.records.push(record);
  return record;
}

function finalizePools(pools, rng) {
  const material = new THREE.MeshBasicMaterial();
  for (const pool of pools.values()) {
    pool.imI = new THREE.InstancedMesh(pool.meta.build(rng), material, pool.mats4.length);
    pool.mats4.forEach((matrix, index) => pool.imI.setMatrixAt(index, matrix));
    pool.imB = pool.meta.broken
      ? new THREE.InstancedMesh(pool.meta.broken(rng), material, pool.mats4.length) : null;
    if (pool.imB) { pool.imB.count = 0; pool.imB.visible = false; }
  }
  return material;
}

function fixture(specs = [['crate', 0, 0], ['wallstone', 0, 0], ['barrel', 0, 0]]) {
  const rng = seeded(7719), pools = new Map();
  const records = specs.map(([kind, x, z], i) => makeRecord(kind, i, x, z, pools, rng));
  const material = finalizePools(pools, rng);
  const obstacles = records.flatMap((r) => r.ob ? [r.ob] : []);
  const bodies = records.filter((r) => r.body);
  bodies.forEach((r, i) => { r.looseIndex = i; });
  const group = new THREE.Group();
  new THREE.Scene().add(group);
  const mats = Object.fromEntries(['curtain', 'dark', 'glass', 'structureWood', 'structureMetal', 'structureCanvas']
    .map(key => [key, new THREE.MeshStandardMaterial()]));
  const events = [];
  seam.setDestroyedEventSink((event) => events.push(event));
  const context = {
    THREE, ...seam, ...loose, createLoosePropBodies, setToppleAxis, settledToppleAngle, setCrushedRecords,
    registerWorldNightLighting, installNightEmissionMask, setWorldNightFixtureActive, mats,
    // (props-291) the pools with authored lamps wear copies of their family's material: the registration reads those
    fixtureVariants: new Map(['structureWood', 'structureMetal', 'structureCanvas'].map((key) => [key, mats[key]])),
    destructibles: records, dPools: pools, obstacles, looseRecords: bodies, activeLoose: [],
    heightField: { getHeightAt: () => 0, getNormalAt: () => ({ x: 0, y: 1, z: 0 }) },
    group, mapId: 'authority-fixture', worldKey: 'authority-fixture', seed: 7719, drng: rng, mulberry32: seeded,
    utilityNetwork: null, poleIM: null, crushables: records.flatMap((r) => r.loopRef ? [r.loopRef] : []),
    // Poles are absent. The tested runtime still executes every destruction/
    // loose-body/reset function; only unrelated earlier pole LOD is inert.
    updatePoleLod() {},
    // and so are the boulders: their near/far repartition (the scenery lane's cascade trim) is inert here too
    updateRockLod() {},
    // and the field walls' near and far forms (PH.15: fieldBoundaryWorks.ts createFieldWallLod), none here
    createFieldWallLod: () => () => {},
    _quat: new THREE.Quaternion(), _upAxis: new THREE.Vector3(0, 1, 0),
    _mat4: new THREE.Matrix4(), _posv: new THREE.Vector3(), _zeroScale: new THREE.Vector3(),
    // settlement pass 2 (2026-09-12): the runtime reads chimney tops for hearth smoke; none here.
    exteriorChimneyTops: () => [], carryExteriorChimneyTops() {},
    // round 67 (2026-09-24): the frame update poses the moored hulls the build detached; none in this fixture.
    mooredHulls: [],
    // destruction (2026-10-07, §16): the runtime's tail reads every structure's placement back; no structures here
    structurePlacements: new Map(), structureDamage: new Map(), structureSpans: new Map(), structureMaterials: [],
    // (destruction core, 2026-10-10) the hull's crush presses the map vehicles, huts, stalls and tents (propCrushPresentation)
    createPropCrushPresentation, DESTRUCTIBLE_BUILDING_TYPES,
    // (the car-wreck lane, 2026-10-20) the map's cars: the press reads their anatomy, their break throws metal
    CIVILIAN_VEHICLE_RECEIPTS,
    // (Plan W, 2026-10-13) the build joins its pooled structure shells before it returns; none are pooled here
    joinStructureShells() {},
    // (F2, 2026-10-13) and merges its buildings' roof decks into the records before it returns; no structures here either
    mergeStructureDecks() {}, colliders: [],
    // (perf-248) and joins its pooled broken vehicle bodies; no pool here
    vehiclePool: null, pendingBroken: [], joinBrokenVehicles() {}, BROKEN_VEHICLE_WAIT_MS: 15000, stealBrokenVehicle: () => false,
    // (the maps lane, 228) the props' stream counters the runtime's tail publishes (the civic receipts read them)
    placementDraws: null, mainDraws: 0,
    // (fps-292) what counts drawn frames, and a loose prop drawn between its steps over 60
    presentationRatio, cadenceFrames,
  };
  const runtime = compileFunction(runtimeBody, Object.keys(context),
    { filename: 'props.ts:production-destructible-runtime' })(...Object.values(context));
  assert.equal(mats.curtain.userData.nightEmissionMask, true,
    'the real post-build lighting dependency executes on the fixture owner');
  assert.equal(mats.curtain.userData.nightLightKind, 'window');
  assert.ok(mats.dark.userData.nightEmissionMask === true && mats.dark.userData.nightLightKind === undefined,
    'the window dark wears the curtain\'s hook and is no light');
  for (const key of ['glass', 'structureWood', 'structureMetal', 'structureCanvas']) {
    assert.equal(mats[key].userData.nightEmissionMask, undefined,
      'unprepared fixture materials are not accidentally enrolled by registration');
  }
  // map.ts registers only after completed scene assembly, not during props
  // construction. Exercise that real registration/disposal contract here too.
  const unregisterDestructibles = runtime.registerDestructibles();
  function dispose() {
    unregisterDestructibles();
    for (const pool of pools.values()) {
      pool.imI.geometry.dispose(); pool.imI.dispose();
      if (pool.imB) { pool.imB.geometry.dispose(); pool.imB.dispose(); }
    }
    material.dispose(); Object.values(mats).forEach(mat => mat.dispose());
    group.removeFromParent(); seam.setDestroyedEventSink(null);
  }
  return { ...runtime, records, pools, events, crushables: context.crushables, obstacles, dispose };
}

function assertCoverIntact(f, label) {
  for (const record of f.records.filter((r) => r.ob || r.col)) {
    assert.equal(record.state, 0, `${label}: ${record.kind} needs authority before breaking`);
    if (record.ob) assert.equal(record.ob.crushed, false, `${label}: movement still blocks`);
    if (record.col) assert.equal(record.col.dead, false, `${label}: shells still block`);
    const matrix = new THREE.Matrix4();
    const pool = f.pools.get(record.kind);
    pool.imI.getMatrixAt(record.slot, matrix);
    assert.deepEqual(matrix.elements, pool.mats4[record.slot].elements, `${label}: intact upload retained`);
  }
}

for (const [label, callback] of [
  ['sweep', () => seam.notifyShellSweep(-3, 0.1, 0, 3, 0.1, 0)],
  ['AP impact', () => seam.notifyShellImpact(0, 0.1, 0, { r: 1, he: false })],
  ['HE impact', () => seam.notifyShellImpact(0, 0.1, 0, { r: 4.6, he: true })],
]) {
  const f = fixture();
  try {
    callback();
    assertCoverIntact(f, label);
    assert.equal(f.records[2].state, 1, `${label}: non-colliding barrel still breaks`);
    assert.deepEqual(f.events.map((event) => event.kind), ['barrel']);
    callback();
    assert.equal(f.events.length, 1, `${label}: repeated visual traffic is idempotent`);
  } finally { f.dispose(); }
}

// Independently exercise shell-only ownership too. Production normally links
// both records for walls; neither field alone may grant cosmetic permission.
const shellOnly = fixture([['wallstone', 0, 0], ['barrel', 0, 0]]);
try {
  shellOnly.records[0].ob = null;
  seam.notifyShellSweep(-3, 0.1, 0, 3, 0.1, 0);
  seam.notifyShellImpact(0, 0.1, 0, { r: 4.6, he: true });
  assertCoverIntact(shellOnly, 'shell-only record');
  assert.equal(shellOnly.records[1].state, 1);
} finally { shellOnly.dispose(); }

// Exercise the two actual authority callers, using the same world->props seam.
// The dedicated suite separately proves server hit resolution/revision emission.
function sourceFunction(path, name, next) {
  const text = readFileSync(new URL(path, import.meta.url), 'utf8');
  const from = text.indexOf(`function ${name}(`), to = text.indexOf(next, from);
  assert.ok(from >= 0 && to > from, `${name}: actual caller exists`);
  return stripTypeScriptTypes(text.slice(from, to));
}
const soloCaller = sourceFunction('../game/state.ts', 'crushWorldPropFromShell',
  'const MAX_SHELL_PASS_THROUGH_HITS_PER_STEP');
// The multiplayer caller is the battle presentation's `world_prop_destroyed` event case
// (src/mp/presentation/battlePresentation.ts), sliced into a function over the same closure ports — the world, the
// bus, and (ghost-crunch lane, 2026-10-02) the real resolver of which record is the authority's obstacle.
const netCaller = (() => {
  const text = readFileSync(new URL('../mp/presentation/battlePresentation.ts', import.meta.url), 'utf8');
  const from = text.indexOf("case 'world_prop_destroyed': {"), to = text.indexOf("case 'module_state':", from);
  assert.ok(from >= 0 && to > from, 'world_prop_destroyed: actual caller exists');
  return stripTypeScriptTypes(`function emitWorldPropDestroyed(payload) { switch ('world_prop_destroyed') { ${text.slice(from, to)} } }`);
})();

function exerciseAuthority(mode, f) {
  const world = {
    getObstacles: () => f.records.filter((r) => r.ob).map((r) => r.ob),
    crushObstacle: (ob, dx, dz, speed, cause) => f.crushDestructible(ob.propIdx, dx, dz, speed, cause),
  };
  const bus = { emit() {} };
  if (mode === 'solo') {
    // (2026-10-09: the solo caller asks the pillbox ledger first, sim/fortifiedCover.ts; none of these is a pillbox)
    const call = compileFunction(`${soloCaller};return crushWorldPropFromShell;`, ['_seg', 'isFortifiedCoverRecord', 'shellSparesStoppedRecord'])({ x: 1, z: 0 },
      isFortifiedCoverRecord, shellSparesStoppedRecord);
    for (const record of f.records.filter((r) => r.ob)) {
      call(world, bus, { spec: { velocityMps: 900 } }, { record: record.col || record.ob });
    }
  } else {
    const call = compileFunction(`${netCaller};return emitWorldPropDestroyed;`, ['worldCollision', 'bus', 'authorityObstacles'])(world, bus, createAuthorityObstacles(world));
    for (let index = 0; index < world.getObstacles().length; index++) {
      call({ obstacleIndex: index, directionX: 1, directionZ: 0, speedMps: 900, cause: 'shell' });
    }
  }
}

for (const mode of ['solo', 'authoritative event']) {
  const f = fixture();
  const buffers = [...f.pools.values()].flatMap((pool) => [pool.imI, pool.imB])
    .filter(Boolean).map((mesh) => [mesh, mesh.geometry, mesh.instanceMatrix.array, mesh.material]);
  try {
    for (let rematch = 0; rematch < 3; rematch++) {
      seam.notifyShellImpact(0, 0, 0, { r: 4.6, he: true });
      assertCoverIntact(f, mode);
      exerciseAuthority(mode, f);
      assert.ok(f.records.every((r) => r.state === 1), `${mode}: direct hit destroys every selected record`);
      assert.ok(f.records.filter((r) => r.ob).every((r) => r.ob.crushed));
      assert.ok(f.records.filter((r) => r.col).every((r) => r.col.dead));
      const eventCount = f.events.length;
      exerciseAuthority(mode, f);
      assert.equal(f.events.length, eventCount, `${mode}: duplicate authority is idempotent`);
      f.updateProps(1 / 60);
      f.resetDestructibles();
      assertCoverIntact(f, `${mode} reset`);
      assert.ok(f.records.every((r) => !r.state && !r.loopRef?.toppled));
      for (const pool of f.pools.values()) {
        assert.equal(pool.nBroken, 0); assert.equal(pool.imB?.count, 0);
        assert.equal(pool.imB?.visible, false);
      }
    }
    for (const [mesh, geometry, buffer, material] of buffers) {
      assert.ok(mesh.geometry === geometry, 'no replacement geometry across destruction/rematches');
      assert.equal(mesh.instanceMatrix.array, buffer, 'fixed instance capacity across rematches');
      assert.ok(mesh.material === material, 'existing shared material reused across rematches');
    }
  } finally { f.dispose(); }
}

// Explosive decoration can chain and kick loose bodies, but not breach nearby
// collidable cover. It uses the real deferred max-two-blasts update path.
const cascade = fixture([['drumred', 0, 0], ['drumred', 3, 0], ['wallstone', 3, 0], ['bucket', 3, 0]]);
try {
  seam.notifyShellSweep(-1, 0.2, 0, 1, 0.2, 0);
  assert.equal(cascade.pendingBlasts.length, 1);
  cascade.updateProps(1 / 60);
  assert.equal(cascade.records[1].state, 1, 'deferred cosmetic drum chain preserved');
  assert.equal(cascade.records[3].body.active, true, 'cosmetic loose debris still receives blast impulse');
  assertCoverIntact(cascade, 'deferred drum blast');
  cascade.resetDestructibles();
  assert.equal(cascade.pendingBlasts.length, 0);
  assert.equal(cascade.crushAnims.length, 0);
  assert.equal(cascade.records[3].body.active, false);
  assert.equal(cascade.records[3].x, 3);
  assertCoverIntact(cascade, 'cascade reset');
} finally { cascade.dispose(); }

for (const [mode, cap] of [['sweep', 3], ['impact', 6]]) {
  const f = fixture(Array.from({ length: 9 }, () => ['barrel', 0, 0]));
  try {
    if (mode === 'sweep') seam.notifyShellSweep(-1, 0.2, 0, 1, 0.2, 0);
    else seam.notifyShellImpact(0, 0.2, 0, { r: 4.6, he: true });
    assert.equal(f.records.filter((r) => r.state).length, cap, `${mode}: original per-call cap preserved`);
  } finally { f.dispose(); }
}

// ---- 2026-11-02 audit M9: a cosmetic caller that reaches cover is refused by breakRecord itself (not by its callers' habit):
// a crushable entry naming a wall (a new hull-loop path, a kit gone wrong) leaves its records closed
const guarded = fixture([['wallstone', 0, 0], ['barrel', 0, 0]]);
try {
  guarded.crushables.push({ x: 0, y: 0, z: 0, r: 1.6, h: 1.15, recIdx: 0, kind: 'wallstone', toppled: false });
  const warn = console.warn; console.warn = () => {};
  try { assert.equal(guarded.crushProp(guarded.crushables.length - 1, 1, 0, 8), false, 'the hull loop cannot break a wall'); }
  finally { console.warn = warn; }
  assertCoverIntact(guarded, 'cosmetic caller on cover');
  assert.ok(guarded.crushDestructible(0, 1, 0, 8, 'ram'), 'the authority\'s crush still breaks it');
} finally { guarded.dispose(); }

// ---- 2026-11-02 audit M9: the page world's crush writes what the headless authority's writes, record for record
// (collision.ts setCrushedRecords): the movement record ghost, the shell record ghost and out of the casts
{
  const { createHeadlessCollisionWorld } = await import('./headlessCollisionWorld.ts');
  const { packWorldCollision } = await import('../../tools/headlessWorldCollision.mjs');
  const page = fixture([['crate', 0, 0], ['wallstone', 3, 0], ['wallstone', 6, 0]]);
  try {
    const colliders = page.records.flatMap((r) => r.col ? [r.col] : []);
    const headless = createHeadlessCollisionWorld({ mapId: 'authority-fixture',
      heightField: { getHeightAt: () => 0, getNormalAt: () => new THREE.Vector3(0, 1, 0) },
      manifest: packWorldCollision({ obstacles: page.obstacles, colliders, concealers: [] }) });
    const flags = (r) => r ? [!!r.crushed, !!r.dead] : null;
    for (const [i, record] of page.records.entries()) {
      assert.ok(page.crushDestructible(i, 1, 0, 8, 'ram'), `${record.kind}: the page world breaks it`);
      const ob = headless.getObstacles().find((o) => o.propIdx === i);
      assert.ok(headless.crushObstacle(ob), `${record.kind}: the headless world crushes it`);
      const col = headless.getColliders().find((c) => c.propIdx === i);
      assert.deepEqual(flags(record.ob), flags(ob), `${record.kind}: the same movement record flags in both worlds`);
      assert.deepEqual(flags(record.col), flags(col), `${record.kind}: the same shell record flags in both worlds`);
    }
    page.resetDestructibles();
    for (const record of page.records) assert.deepEqual([flags(record.ob), flags(record.col)], [[false, false], record.col ? [false, false] : null],
      `${record.kind}: the rematch stands every record`);
  } finally { page.dispose(); }
}

// ---- 2026-11-02 audit R2: a tossed prop lands where it landed the battle before (the build's destruction stream, never
// reset, gave each toss its scatter: another landing per rematch, per peer and per late joiner's settled restore)
{
  const tossed = fixture([['tossbarrel', 0, 0], ['crate', 4, 0]]);
  try {
    const landing = () => {
      assert.ok(tossed.crushDestructible(0, 1, 0.3, 8, 'ram'), 'the toss record flies');
      for (let i = 0; i < 120 && tossed.crushAnims.length; i++) tossed.updateProps(1 / 60);
      assert.equal(tossed.crushAnims.length, 0, 'the toss lands');
      const m = new THREE.Matrix4();
      tossed.pools.get('tossbarrel').imI.getMatrixAt(tossed.records[0].slot, m);
      return m.elements.map((v) => Math.round(v * 1e6));
    };
    const first = landing();
    tossed.crushDestructible(1, 1, 0, 8, 'ram'); // another break between the battles
    tossed.resetDestructibles();
    assert.deepEqual(landing(), first, 'the rematch\'s toss lands where the first battle\'s did');
  } finally { tossed.dispose(); }
}

// ---- (round 2 U28) the authority's crush of cover never waits on draw readiness: a prop whose pool has no intact
// instances yet (finalizeDestructiblePools runs before any battle today, so this is the guard) still opens its movement and
// shell records; a cosmetic path still opens nothing (before: breakRecord returned on the pool before the transition)
{
  const undrawn = fixture([['wallstone', 0, 0], ['crate', 4, 0]]);
  const pool = undrawn.pools.get('wallstone');
  const imI = pool.imI;
  try {
    pool.imI = null;
    seam.notifyShellImpact(0, 0.1, 0, { r: 4.6, he: true });
    assert.equal(undrawn.records[0].ob.crushed, false, 'undrawn: a cosmetic burst still opens no cover');
    assert.ok(undrawn.crushDestructible(0, 1, 0, 8, 'ram'), 'undrawn: the authority\'s crush breaks it');
    assert.deepEqual([undrawn.records[0].state, undrawn.records[0].ob.crushed, undrawn.records[0].col?.dead ?? true], [1, true, true],
      'undrawn: its movement and shell records open (collision never waits on draw readiness)');
  } finally { pool.imI = imI; undrawn.dispose(); }
}

// ---- (round 2 U13) a reset leaves no press state on the world's records: the hull's press is the battle's own ledger
// (sim/crushPress.ts); the reset wrote two dead fields onto every movement record
{
  const pressed = fixture([['crate', 0, 0], ['wallstone', 4, 0]]);
  try {
    pressed.crushDestructible(0, 1, 0, 8, 'ram');
    pressed.resetDestructibles();
    for (const record of pressed.records) {
      assert.ok(record.ob && !('_pressS' in record.ob) && !('_pressT' in record.ob), `${record.kind}: no press fields on its record`);
    }
  } finally { pressed.dispose(); }
}

console.log('destructibleAuthority.selftest: cosmetic/authority boundary, actual solo/network callers, fixed pools, deferred blasts and rematch reset passed');
