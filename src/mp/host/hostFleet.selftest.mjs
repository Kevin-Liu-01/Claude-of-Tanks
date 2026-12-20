// The host Worker carries vehicle specs, not vehicles (ARCH-P3, 2026-10-01). Its static module graph holds no fleet
// builder, geometry kit, calibration literal, interior fill or marking seat (the eager tankFactory.ts used to put the
// whole 217-vehicle fleet, 11.55 MB, into the Worker); the actor admits a roster only after its combat anatomy
// loaded (authorityFleet.ts), and the host core loads exactly the roster's calibration groups at boot.
import assert from 'node:assert/strict';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseAst } from 'rolldown/parseAst';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');

/** Repository files a module statically imports at runtime (type-only imports and dynamic import() excluded). */
function staticImports(file) {
  if (!/\.(?:ts|mjs|js)$/.test(file)) return []; // JSON, CSS and other data imports have no imports of their own
  const source = readFileSync(resolve(root, file), 'utf8');
  const ast = parseAst(source, { lang: file.endsWith('.ts') ? 'ts' : 'js' }, file);
  const out = [];
  for (const node of ast.body) {
    const declaration = node.type === 'ImportDeclaration' || node.type === 'ExportAllDeclaration'
      || (node.type === 'ExportNamedDeclaration' && node.source);
    if (!declaration || typeof node.source?.value !== 'string') continue;
    if (node.importKind === 'type' || node.exportKind === 'type') continue;
    if (node.type === 'ImportDeclaration' && node.specifiers?.length
      && node.specifiers.every((specifier) => specifier.importKind === 'type')) continue;
    const specifier = node.source.value;
    if (!specifier.startsWith('.')) continue;
    const target = resolve(root, dirname(file), specifier);
    if (existsSync(target)) out.push(relative(root, target));
  }
  return out;
}

function staticClosure(entry) {
  const seen = new Set([entry]);
  const queue = [entry];
  while (queue.length) for (const next of staticImports(queue.shift())) if (!seen.has(next)) { seen.add(next); queue.push(next); }
  return [...seen].sort();
}

const closure = staticClosure('src/mp/host/matchHostWorker.ts');
const FLEET_PAYLOAD = /^src\/vehicles\/(?:tankFactory|tankFactoryCore|fleetFactory|profiledProcedurals|modern[123]|france|combatAnatomyCalibrations|vehicleMarkingSeats\.generated|interiorFills|profiles\/kit)\.ts$|^src\/vehicles\/(?:combatAnatomyGroups|interiorFillGroups|vehicleMarkingSeatGroups)\//;
assert.deepEqual(closure.filter((file) => FLEET_PAYLOAD.test(file)), [], 'no fleet builder, kit, calibration literal, fill or seat in the host Worker');
// The Worker builds its world from the verified collision manifest and createHeightField (worldCollision.ts); the
// visual horizon, its border farmsteads and the regional building kits are not authority inputs. terrain.ts reaches the
// horizon only through horizonRingHook.ts (2026-10-08: terrain.ts → maps/horizon.ts → borderFarmsteads.ts →
// maps/regional/index.ts had put every regional kit, 1.9 MB of 7.07 MB, into the Worker).
// (2026-10-13, HL-0: the Hinterland that replaces the ring is client-only visual too, B-architecture §4.4)
const VISUAL_WORLD = /^src\/world\/(?:maps\/horizon|borderFarmsteads|horizonPanorama|horizonVista)\.ts$|^src\/world\/maps\/regional\/|^src\/world\/hinterland\//;
assert.deepEqual(closure.filter((file) => VISUAL_WORLD.test(file)), [], 'no visual horizon, hinterland, farmstead or regional building kit in the host Worker');
// The authority takes a row onto a hull through src/mp/match/authorityRow.ts, never through the client's predictor:
// round two of the 2026-11-02 audit imported its two row helpers from prediction.ts into the host restore and the actor,
// which put the predictor, its interpolator and the wire barrel (81 KB) into the Worker.
const CLIENT_PRESENTATION = /^src\/mp\/match\/(?:prediction|interpolation|matchClient)\.ts$|^src\/mp\/wire\/index\.ts$/;
assert.deepEqual(closure.filter((file) => CLIENT_PRESENTATION.test(file)), [], 'no client predictor, interpolator, match client or wire barrel in the host Worker');
for (const file of ['server/match/matchActor.ts', 'src/vehicles/authorityFleet.ts', 'src/vehicles/fleetRegistration.ts']) {
  assert.ok(closure.includes(file), `the host Worker registers the fleet through ${file}`);
}
const sourceBytes = closure.reduce((sum, file) => sum + statSync(resolve(root, file)).size, 0);
// The bound guards against eager fleet imports: the fleet alone is 18.9 MB of static source plus every calibration group,
// so one stray import of a builder, a kit or a calibration literal fails it by a wide margin. What the Worker does carry
// grows with the maps: the simulation, the world's height field, the wire, the server actor, three's math and the i18n
// catalogs. Its world collision comes from the captured manifests, not from kit geometry, so the regional building kits
// stay out (above). 4.45 MB on 2026-10-01; 5.81 MB at PR head 5d2461283; 6.06 MB with the five map revival lane 2 kits
// combined (2026-10-05); 7.07 MB at e65122a84 through the horizon chain, 5.13 MB once terrain.ts stopped importing the
// horizon (2026-10-08). 7.23 MB at main 5010f76522 (deploy 250), the simulation and the world grown past the old 7 MB line
// (this receipt read red on main); the bound moves to 8 MB (mp-scale-251), still 18.9 MB short of one stray fleet import.
// 7.37 MB at integ/231 for release 252 (pinned math's detMath and the world-kernel bindings, rust-support-solve-253, on
// mp-scale's wire): the coordinator's ruling re-pins the bound to that measure plus 2 % (7.52 MB); the host Worker's
// size goes to the lockdown budgets next.
// 7.57 MB at integ/231 for release 263 (fourteen new tanks' specs and armour models, the fleet at 235; no builder, kit
// or calibration literal entered): the bound re-pinned by the same rule, that measure plus 2 % (7.72 MB).
// 7.80 MB (7,798,230 B) at integ/265 dd53e635f8 for release 265 (the fleet at 255: the Centurion family's six, the four
// M48s, the Longwei family's four, the Leopard 1A2A1, the fourth-batch 2A3, the three PT-84s and the rebuilt 2A4 family's
// armour tables; no builder, kit or calibration literal entered: the assertion above holds): the same rule, plus 2 % (7.95 MB).
// 7.97 MB (7,965,134 B) at integ/266 for release 266 (the fleet at 276: the four Danish Leopards, the four M41s, the T49
// and the CV9035 DK, the Brazil line's eight, the Magach 6B and 7C, the Ukrainian CV9040C; no builder, kit or calibration
// literal entered: the assertion above holds): the same rule, plus 2 % (8.12 MB).
// 7.93 MB (7,934,589 B) at integ/267 for release 267 (the fleet at 279: the Leopard 2A7 DK, the Centurion Mk 5/2 DK and
// the Type 90 (B); the sim's plate-along-shot planes; no builder, kit or calibration literal entered): the same rule,
// plus 2 % (8.09 MB).
// 8.16 MB (8,159,375 B, 449 files) on item/sm-fix-integration for round two of the 2026-11-02 audit (from 8,080,307 B:
// the migration handover's restore and sealed extras, migrationState.ts +15.5 KB and migrationStore.ts +4.5 KB; the bots'
// resume legs and event order, ai.ts +11.6 KB; the actor's unseen rounds, falls and resume hint, matchActor.ts +7.0 KB;
// wire 11's destroyed falls and unseen rounds, codec.ts, destroyedSet.ts and constants.ts +11 KB; the sim's obstacle falls,
// roof-gun switch and mode rules, obstacleFall.ts and roofGunSwitch.ts new, authoritativeMatch.ts and matchModes.ts +8 KB;
// the shared row restore, authorityRow.ts new, after the client predictor it had pulled in left the Worker, above; no
// builder, kit or calibration literal entered: the assertion above holds): the same rule, plus 2 % (8.32 MB).
// 8.18 MB (8,175,479 B) at integ/268 a2e4bf429e for release 268 (the fleet at 286: the BMPT Terminator, the Tunguska-M,
// the Pantsir-S1, the Gepard 1A2, the PGZ-95, the PGZ-09 and the M3A2 Bradley; core-parity's shared sim stages (player
// input, hull actions, tank pair contact, ram module damage, mode route push, camo paint) and the bots' construction;
// no builder, kit or calibration literal entered: the assertion above holds): the same rule, plus 2 % (8.34 MB).
// 8.43 MB (8,430,276 B, 468 files) on item/sm-fix-integration with release 268 merged in at round four (origin/main
// baff0f6924: 268's 8,175,479 B above plus the 2026-11-02 audit's rounds one to four, the migration handover, the bots'
// resume legs and news queue, wire 11/12, the actor's unseen rounds, the shared crush press, ram rule and bot events; no
// builder, kit or calibration literal entered: the assertion above holds): the same rule, plus 2 % (8.60 MB).
// 8.45 MB (8,452,434 B) at integ/270 e4e9a3208c for release 270 (473 modules from 268's 464: Air Support's strike
// controller and fire, +43.6 KB; ground-269's surface table and the terrain splat's GLSL that terrain.ts now imports,
// +42.6 KB; the buildings' style and built-environment tables and three civic plans, +43.5 KB; edits to existing
// modules, +46.4 KB; the fleet unchanged at 299, no builder, kit or calibration literal entered: the assertion above
// holds): the same rule, plus 2 % (8.62 MB).
// 8.75 MB (8,748,246 B, 484 files) on item/sm-fix8-merge with release 270 merged in (round 8 Y11: the 2026-11-02
// audit's rounds one to eight over 269, the couch session owner, the hunt and raid checkpoint records and the sealed
// boot configuration, beside 270's Air Support, ground and buildings tables above; no builder, kit or calibration
// literal entered: the assertion above holds): the same rule, plus 2 % (8.92 MB).
// 9.27 MB (9,269,240 B, 523 files) at origin/main 1e7afa12dc (277: the fleet at 313 and 277's thrusters, airframe volumes
// and landmarks) read red on this bound, which stays. host-fleet-bytes-278 cut the fleet's largest table at its source:
// the auxiliary inventory went from 488 kB of keyed JSON (each smoke tube and roof gun an object, a variant's launcher set
// and weapon body repeated) to 103 kB in its compact form (auxiliaryInventoryCodec.ts: each smoke set and weapon body
// once, mirrored sets halved, exact integers of 1/10000 m, the roof-gun table's bodies shared; every record back exactly):
// 8.89 MB (8,893,880 B, 524 files); in the built Worker the table goes from 424 kB minified to about 101 kB.
// 2026-11-27 Main ruling: 8,899,901 -> 9,022,582 B (+122.7 KB), 97.6% mp-migration-drift-279 (PROTOCOL 18 migration
// state + carried sim fields), fleet-debt +2.3 KB, life-reset +0.7 KB; closure unchanged at 524 files; bound = measure
// + 2% (9.20 MB).
// 2026-12-10 Main ruling (integ/283, sword-combos-283 merged at add05186d1): 9,155,827 B (532 files) at the sfx merge
// 6b0686e5a6 -> 9,230,507 B (536 files), +74,680 B, all Sword Tanks: the files added are src/sim/swordMoves.ts (15.8 KB),
// src/sim/swordStances.ts (15.7 KB), src/sim/swordRules.ts (8.4 KB) and src/mp/rulesetWire.ts (2.2 KB); grown are
// src/game/botSword.ts +14.1 KB, src/sim/swordBlades.ts +10.7 KB, matchRuleset +1.6 KB, authoritativeMatch +1.3 KB,
// ai +1.2 KB, wire/constants +1.0 KB and the sim's movement, hullActions, matchModes and playerActions (+2.1 KB); no
// builder, kit or calibration literal entered (the assertions above hold): the same rule, plus 2 % (9.42 MB).
assert.ok(sourceBytes < 9.42e6, `the host Worker's static source stays spec-sized (${(sourceBytes / 1e6).toFixed(2)} MB)`);

// Behaviour, in this fresh process: nothing loaded until the roster asks.
const { createMatchActor } = await import('../../../server/match/matchActor.ts');
const { ensureAuthorityFleet } = await import('../../vehicles/authorityFleet.ts');
const { isCombatAnatomyCalibrationReady } = await import('../../vehicles/combatAnatomyCalibrationLoader.ts');
const { getSpec } = await import('../../vehicles/specs.ts');
const { createHostPortPair } = await import('./hostProtocol.ts');
const { createMatchHostCore } = await import('./matchHostCore.ts');
const { matchRulesetFor } = await import('../../sim/matchRuleset.ts');

const seats = [
  { seat: 0, playerId: 'p1', name: 'One', team: 'alpha', specId: 'type96b' },
  { seat: 1, playerId: 'p2', name: 'Two', team: 'bravo', specId: 'm1a1_abrams_hc' },
  { seat: 9, playerId: 'w', name: 'Watcher', team: 'spectator', specId: 'leo2_improved' },
];
const options = { roomId: 'fleet', mapId: 'verdant', ruleset: matchRulesetFor('standard'), seed: 3, seats, world: 'terrain', autoStart: false, countdownS: 1 };
assert.equal(isCombatAnatomyCalibrationReady('type96b'), false);
assert.throws(() => createMatchActor(options), /combat anatomy is not loaded for type96b, m1a1_abrams_hc/,
  'an unloaded roster is refused, naming the hulls');
await ensureAuthorityFleet(seats.map((seat) => seat.specId).slice(0, 2));
assert.equal(isCombatAnatomyCalibrationReady('leo2_improved'), false, 'a spectator\'s vehicle is not loaded');
assert.equal(isCombatAnatomyCalibrationReady('t90am'), false, 'only the roster\'s groups are loaded');
const actor = createMatchActor(options);
const hull = actor.authority.entities.find((entity) => entity.id === 'p1');
assert.equal(hull.spec, getSpec('type96b'));
assert.ok(hull.spec.armor.collisionShells.turret.length > 0, 'the authority traces the finalized hit shells');
actor.stop();

// The browser host's core loads the booted roster (seats and bots) before it builds the actor.
{
  const pair = createHostPortPair();
  const core = createMatchHostCore({ port: pair.worker, buildWorld: async () => 'terrain', reportIntervalMs: 60_000, keyframeIntervalMs: 60_000, configIntervalMs: 60_000 });
  const ready = new Promise((resolveReady, reject) => pair.main.onMessage((message) => {
    if (message.type === 'ready') resolveReady(message);
    if (message.type === 'boot_failed') reject(new Error(message.error));
  }));
  pair.main.post({ type: 'boot', config: {
    roomId: 'FLEET1', matchId: 'm-1', generation: 1, mapId: 'verdant', mode: 'standard', seed: 7,
    seats: [{ seat: 0, playerId: 'p1', name: 'One', team: 'alpha', specId: 't90am', equipment: [] }],
    bots: [{ playerId: 'b1', name: 'Bot', team: 'bravo', specId: 'type96_80_feng' }],
    countdownS: 1, battleLimitS: null, hostSecret: 'host-secret-0123456789abcdef', manifestBase: null, resume: null,
  } });
  await ready;
  assert.equal(isCombatAnatomyCalibrationReady('t90am'), true, 'the seat\'s group loaded at boot');
  assert.equal(isCombatAnatomyCalibrationReady('type96_80_feng'), true, 'the bot\'s group loaded at boot');
  assert.equal(core.actor?.authority.entities.length, 2);
  core.dispose();
  pair.main.close();
}

console.log(`hostFleet.selftest: the host Worker's static graph is ${closure.length} modules / ${(sourceBytes / 1e6).toFixed(2)} MB of source with no fleet builder or calibration literal; the actor refuses an unloaded roster and the host core loads exactly the booted roster's anatomy`);
