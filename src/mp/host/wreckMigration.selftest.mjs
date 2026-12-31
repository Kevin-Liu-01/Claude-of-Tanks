// What a destroyed tank leaves behind rides a migration keyframe exact (294): its hull and its thrown turret
// (MigrationEntityExtras.wreck and turret, migrationState.ts packHull and packTurret), and the ground its respawn takes
// (NewModeCheckpoint.host.respawns, sim/matchPlacement.ts), and with them when Frontline's attack was last planned
// (waves.line.attackAtS, sim/matchModes.ts). The new host put a wreck back from its row (a pose to the
// millimetre, its springs at rest) and a bot that met it parted from the old host's; a turret in the air came back
// without its velocity and fell straight down; and a respawn was searched clear of the slots the match began on, not of
// the ground the later respawns had taken, so a tank rose metres from where the old host stood it up; and it planned the attack at
// once, then on that beat, so an attacker was told to push at another moment and drove another way.
// [1] a bot meets a wreck after the handover: from the keyframe alone, and through a replayed window, every hull and
//     turret is the old host's to the bit for 8 s. Controls: the same keyframe with the wrecks left to their rows parts
//     the live bots, and one with the turrets left to theirs parts the turret in flight.
// [2] a turret already settled, and shoved awake after the handover, moves as the old host's.
// [3] a newer frame read without a replay: a wreck lying where the keyframe had it is exact; one shoved since is its row's.
// [4] a tank that rises after the handover rises where the old host's does (Infected on Orchard, 18 m apart before), and
//     every hull is the old host's to the bit for 8 s. Control: the keyframe without the respawns' ground parts them.
// [5] Frontline's attackers are told to push on the old host's step (Verdant, 76 m apart before), every hull its to the
//     bit for 8 s. Control: the keyframe without the plan's clock parts them.
import { Vector3 } from 'three';
import { createMatchActor } from '../../../server/match/matchActor.ts';
import { captureEntityRow, captureMeta, createEraIndexer } from '../../../server/match/entityRows.ts';
import { applyResumeState, captureEntityExtras, decodeMigrationKeyframe, encodeMigrationKeyframe, resumeClocksOf, resumeStateFromRetained } from './migrationState.ts';
import { quantizePosition } from '../wire/quantize.ts';
import { ensureAuthorityFleet } from '../../vehicles/authorityFleet.ts';
import { matchRulesetFor } from '../../sim/matchRuleset.ts';

let failures = 0;
const ok = (cond, label) => { if (cond) console.log(`  ok  ${label}`); else { failures++; console.error(`FAIL  ${label}`); } };
const spec = 'm1a1_abrams_hc';
await ensureAuthorityFleet([spec]);
const world = { mapId: 'verdant', heightField: { getHeightAt: () => 0, getGroundType: () => 'hard', getNormalAt: () => new Vector3(0, 1, 0) }, getObstacles: () => [] };
const bots = ['a', 'b'].flatMap((t) => [0, 1, 2].map((i) => ({ playerId: `${t}-${i}`, name: `${t}${i}`, team: t === 'a' ? 'alpha' : 'bravo', specId: spec })));
const make = (resume, mapId = 'verdant', mode = 'standard') => createMatchActor({ roomId: 'wreck-migration', mapId, seed: 9, seats: [{ seat: 0, playerId: 'h0', name: 'H0', team: 'alpha', specId: spec }],
  bots, ruleset: matchRulesetFor(mode), world: { ...world, mapId }, countdownS: 0, autoStart: false, now: () => 0, schedule: () => () => {}, resume });
const inputs = new Map();
const step = (actor, n = 1) => { for (let k = 0; k < n; k++) { actor.authority.step({ dt: 1 / 60, inputs }); actor.authority.afterEventBroadcast(); } };
const hullOf = (actor, id) => actor.authority.entityById.get(id);
const era = createEraIndexer();
function frameOf(actor, tick) {
  const sim = actor.authority, ms = Math.round(sim.battleS * 1000), snap = sim.snapshot({ tick, serverTimeMs: ms, viewerId: 'h0', ackInputSeq: null });
  return { tick, serverTimeMs: ms, ackedInputTick: 0xffffffff, ackedFireSeq: 0, ackedActionSeq: 0, inputMarginTicks: 127, meta: captureMeta({ ...snap.meta, battleTimeMs: ms }, false), destroyed: [...(snap.meta.destroyedObstacleIndices ?? [])],
    destruction: (snap.meta.destructionLog ?? []).map((entry) => ({ ...entry })), entities: sim.entities.map((e) => captureEntityRow(e, actor.wireIdOf(e.id), era, tick)), shells: [], viewer: null, modeStateJson: snap.meta?.modeState ? JSON.stringify(snap.meta.modeState) : null };
}
/** A keyframe through its bytes, its extras less the parts named. */
const seal = (actor, tick, drop = []) => decodeMigrationKeyframe(encodeMigrationKeyframe({ tick, battleTimeMs: Math.round(actor.authority.battleS * 1000), timeS: actor.authority.timeS,
  battleS: actor.authority.battleS, phase: 'playing', modeCheckpoint: actor.authority.captureModeCheckpoint(), frame: frameOf(actor, tick),
  entities: captureEntityExtras(actor).map((entry) => Object.fromEntries(Object.entries(entry).filter(([key]) => !drop.includes(key)))) }));
function resume(keyframe, latest = null, replay = true, on = []) {
  const { state } = resumeStateFromRetained(keyframe, 0, latest, latest ? 500 : null, [], [], []);
  if (!replay) delete state.replay;
  const fresh = make({ tick: state.tick, ...resumeClocksOf(state) }, ...on);
  const applied = applyResumeState(fresh, state);
  fresh.authority.onMatchReady();
  return { fresh, applied };
}
const POSE = ['yaw', 'visualPitch', 'visualRoll', 'turretYaw', 'gunPitch', 'speed'];
const sameHull = (a, b) => ['x', 'y', 'z'].every((k) => Object.is(a.state.pos[k], b.state.pos[k])) && POSE.every((k) => Object.is(a.state[k], b.state[k]));
const sameTurret = (a, b) => (!a._wreckTurret && !b._wreckTurret) || (!!a._wreckTurret && !!b._wreckTurret && a._wreckTurret.every((v, k) => Object.is(v, b._wreckTurret[k])));

/**
 * The old host `settleS` after a hull is destroyed 14 m ahead of a bot under way, its turret thrown; the wreck lies in the
 * bot's way. Returns the actor, its tick, the bot and the wreck.
 */
function stage(settleSteps) {
  const old = make(null);
  old.authority.onMatchReady();
  let tick = 0;
  const run = (n) => { step(old, n); tick += n; };
  run(420);
  const mover = old.authority.entities.filter((e) => e.bot).reduce((best, e) => (Math.abs(e.state.speed) > Math.abs(best.state.speed) ? e : best));
  const wreck = old.authority.entities.find((e) => e.bot && e.team === mover.team && e !== mover);
  const at = mover.state, to = wreck.state;
  to.pos.set(at.pos.x + Math.sin(at.yaw) * 14 + 0.123456789, at.pos.y, at.pos.z + Math.cos(at.yaw) * 14 + 0.987654321);
  to.yaw = at.yaw + 1.2345;
  wreck.combat.hp = 0; wreck.combat.destroyed = true;
  old.authority.restoreWreckTurret(wreck.id, { x: to.pos.x, y: to.pos.y + 9, z: to.pos.z, qx: 0.3, qy: 0.2, qz: 0.1, qw: Math.sqrt(0.86), asleep: false });
  run(settleSteps);
  return { old, tick, mover: mover.id, wreck: wreck.id, run };
}
/** Steps until the wreck, pushed by the bot that met it, lies still (840) and its turret sleeps (960). */
const SETTLED = 1080;
/** Both hosts on for 8 s: the first step a live hull, a wreck and a turret part, and how near the bot came to the wreck. */
function playOn(old, fresh, { mover, wreck }) {
  const out = { live: 0, wreck: 0, turret: 0, widestLive: 0, nearest: Infinity };
  for (let k = 1; k <= 480; k++) {
    step(old); step(fresh);
    for (const e of old.authority.entities) {
      const f = hullOf(fresh, e.id), key = e.combat.destroyed ? 'wreck' : 'live';
      if (!sameHull(e, f)) out[key] ||= k;
      if (!sameTurret(e, f)) out.turret ||= k;
      if (key === 'live') out.widestLive = Math.max(out.widestLive, e.state.pos.distanceTo(f.state.pos));
    }
    out.nearest = Math.min(out.nearest, hullOf(old, mover).state.pos.distanceTo(hullOf(old, wreck).state.pos));
  }
  return out;
}
const say = (r) => `live hulls ${r.live ? `apart from step ${r.live}, ${r.widestLive.toFixed(4)} m at the widest` : 'exact'}, wrecks ${r.wreck ? `from step ${r.wreck}` : 'exact'}, turrets ${r.turret ? `from step ${r.turret}` : 'exact'}`;

console.log('[1] a bot meets a wreck after the handover');
for (const [name, drop, window] of [['the keyframe alone', [], 0], ['a replayed window', [], 30], ['control: wrecks from their rows', ['wreck'], 0], ['control: turrets from their rows', ['turret'], 0]]) {
  const staged = stage(20), { old } = staged;
  const keyframe = seal(old, staged.tick, drop);
  const body = hullOf(old, staged.wreck)._wreckTurret;
  if (window) staged.run(window);
  const { fresh, applied } = resume(keyframe, window ? frameOf(old, staged.tick + window) : null);
  const flying = body[7] === 0;
  const r = playOn(old, fresh, staged);
  if (name === 'the keyframe alone') ok(flying && r.nearest < 8, `the case is built: the turret is in flight at the keyframe, and the bot comes within ${r.nearest.toFixed(2)} m of the wreck`);
  if (window) ok(applied.replayed?.steps === window && applied.replayed.corrected === 0, `the window is played again (${applied.replayed?.steps} steps, ${applied.replayed?.corrected} rows correcting it)`);
  if (drop.includes('wreck')) ok(r.live > 0 && r.wreck > 0, `${name}: the bots part (${say(r)})`);
  else if (drop.includes('turret')) ok(r.turret > 0, `${name}: the turret parts (${say(r)})`);
  else ok(!r.live && !r.wreck && !r.turret, `${name}: every hull and turret as the old host's to the bit for 8 s (${say(r)})`);
  old.stop(); fresh.stop();
}

console.log('[2] a settled turret shoved after the handover');
{
  const staged = stage(SETTLED), { old } = staged;
  const settled = hullOf(old, staged.wreck)._wreckTurret[7] === 1;
  const { fresh } = resume(seal(old, staged.tick));
  // the hull lies where its turret does, moving: a sleeper a moving hull reaches wakes (rigidBody.ts sleeperMetByMover)
  for (const actor of [old, fresh]) {
    const e = hullOf(actor, staged.mover), t = hullOf(actor, staged.wreck)._wreckTurret;
    e.state.pos.set(t[0] - Math.sin(e.state.yaw) * 5, e.state.pos.y, t[2] - Math.cos(e.state.yaw) * 5); e.state.speed = 9;
  }
  let woke = false, apart = 0;
  for (let k = 1; k <= 240; k++) {
    step(old); step(fresh);
    const a = hullOf(old, staged.wreck), b = hullOf(fresh, staged.wreck);
    woke ||= a._wreckTurret[7] === 0;
    if (!sameTurret(a, b)) apart ||= k;
  }
  ok(settled && woke && !apart, `settled at the keyframe (${settled}), shoved awake (${woke}), it moves as the old host's to the bit${apart ? ` (apart from step ${apart})` : ''}`);
  old.stop(); fresh.stop();
}

console.log('[3] a newer frame read without a replay');
for (const shoved of [false, true]) {
  const staged = stage(SETTLED), { old } = staged;
  const keyframe = seal(old, staged.tick);
  hullOf(old, staged.mover).state.pos.x += 60;
  if (shoved) hullOf(old, staged.wreck).state.pos.x += 0.4321;
  staged.run(30);
  const { fresh } = resume(keyframe, frameOf(old, staged.tick + 30), false);
  const was = hullOf(old, staged.wreck).state.pos.x, now = hullOf(fresh, staged.wreck).state.pos.x;
  ok(shoved ? now === quantizePosition(was) / 1000 && now !== was : Math.abs(now - was) < 1e-6 && now !== quantizePosition(was) / 1000,
    `${shoved ? 'a wreck shoved since the keyframe stands on its row' : 'a wreck lying where the keyframe had it is exact'} (${now} against the old host's ${was})`);
  old.stop(); fresh.stop();
}

/** Both hosts on for 8 s from a keyframe at 20.3 s, `strip` taking a part out of it: what the old host's play held, the first
 *  step a hull parted and by how much. */
function playMode(on, strip) {
  const old = make(null, ...on), AT = 1217;
  old.authority.onMatchReady();
  step(old, AT);
  const keyframe = seal(old, AT);
  strip?.(keyframe.modeCheckpoint);
  const { fresh } = resume(keyframe, null, true, on);
  const pushing = () => new Set((old.authority.captureModeCheckpoint().mode.waves?.line?.attack ?? []).filter(([, plan]) => plan.pushing).map(([id]) => id));
  const lives = new Map(old.authority.entities.map((e) => [e.id, e.modeLives])), before = pushing();
  const out = { checkpoint: keyframe.modeCheckpoint, rose: 0, pushed: 0, apart: 0, widest: 0 };
  for (let k = 1; k <= 480; k++) {
    step(old); step(fresh);
    for (const e of old.authority.entities) {
      const f = hullOf(fresh, e.id);
      if (e.modeLives !== lives.get(e.id)) { lives.set(e.id, e.modeLives); out.rose++; }
      if (!sameHull(e, f)) out.apart ||= k;
      out.widest = Math.max(out.widest, e.state.pos.distanceTo(f.state.pos));
    }
    if (k % 10 === 0) for (const id of pushing()) if (!before.has(id)) { before.add(id); out.pushed++; }
  }
  old.stop(); fresh.stop();
  return out;
}
const parted = (r) => (r.apart ? `apart from step ${r.apart}, ${r.widest.toFixed(2)} m at the widest` : 'every hull exact');

console.log('[4] a respawn after the handover');
{
  const r = playMode(['orchard', 'infected']), held = r.checkpoint.host.respawns?.length ?? 0;
  ok(held > 0 && r.rose > 0 && !r.apart, `Infected on Orchard: the old host's to the bit for 8 s (${held} hulls' ground carried, ${r.rose} respawns after the handover, ${parted(r)})`);
  const control = playMode(['orchard', 'infected'], (checkpoint) => { delete checkpoint.host.respawns; });
  ok(control.apart > 0 && control.widest > 1, `control: without the respawns' ground the hulls part (${parted(control)})`);
}

console.log('[5] Frontline\'s attack planned on the old host\'s second');
{
  const r = playMode(['verdant', 'frontline_assault']), at = r.checkpoint.mode.waves.line.attackAtS;
  ok(Number.isFinite(at) && r.pushed > 0 && !r.apart, `Frontline on Verdant: the old host's to the bit for 8 s (planned at ${at?.toFixed(3)} s, ${r.pushed} told to push after the handover, ${parted(r)})`);
  const control = playMode(['verdant', 'frontline_assault'], (checkpoint) => { delete checkpoint.mode.waves.line.attackAtS; });
  ok(control.apart > 0 && control.widest > 1, `control: without the plan's clock the hulls part (${parted(control)})`);
}

if (failures) { console.error(`wreckMigration.selftest: ${failures} failed`); process.exit(1); }
console.log('wreckMigration.selftest: a destroyed hull, its thrown turret, the ground its respawn took and the clock of Frontline\'s attack ride a migration keyframe exact; a bot that meets the wreck, rises or is told to push after the handover does as on the old host');
