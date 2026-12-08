// botTurboSpin.selftest.mjs — bots take Turbo, and in flight its butt burn (bot-turbo-276; turbo-spin-275 shipped both for
// players only; thrust-boosts-279, Main's ruling 5 as amended 2026-11-27: in flight a bot fires the butt's nozzles at 277's
// dodge moment, never the belly, a side or the nose). Copyright (c) 2026 Kevin B. Liu.
//
// Pass rules (written before measuring):
//   - the planner (game/botAbilities.ts) presses TURBO only where the mode stamped it (modeTurbo), off cooldown
//     (modeMoves.ts turboReadyIn): on the ground at a chase dead ahead with its landing probed; in flight once, early in a
//     real climb with the burn still ahead of the landing, no boost yet this flight, W or no drive held. It never presses
//     AIR_SPIN, and never the jump (F, which boosts in flight) once the ride has left the ground;
//   - a Turbo Ball deal (seed 2, three bots a side, on the authority's step: sim/hullActions.ts applyHullActions, the one
//     action path both drivers and every seat take) sees a bot take Turbo on the ground and a bot fire the butt in flight
//     inside 30 s, no bot boost at all (no tank_air_spin), and two runs tick-identical; a Standard deal sees neither. Its
//     landings are a reported trace, not an assertion (281, Main's ruling 2026-12-02: one chaotic deal was judged on its
//     outcome; the seat-search-279 crew seats moved a shell hit near tick 628 and one landing of that game ended
//     overturned, crew alive, while the sweep below held 0 of 8). The landing is judged on the sweep;
//   - the Turbo Ball sweep's 8 pairs the belly lost (server/botObjectives.selftest.mjs, from 60 m, 4 seeds, 120 s) each
//     score on some seed, at most 5% of the butt-burned landings there end overturned 1 s on, and the reverted control (the
//     ruling-5 bot: the same press fires the belly, AIR_SPIN for TURBO in flight) scores on none of them; planted control
//     (281): one sweep run re-run with every landing read overturned (at touchdown) reaches the same judge, which rejects it.
//   - (bot-turbo-anatomy-282, Main's re-registration P1 of 2026-12-02, before measuring) the last clause is now the claim
//     ruling 5 made: on each of the 8 pairs the butt bot scores within 2 s of its first butt-burned landing on some seed,
//     and the belly control does not score within 2 s of its first belly-boosted landing on any seed. (The old clause, the
//     control scoring on none in 120 s, judged what the striker did on the ground after a failed leap, which a bot bug
//     decided: game/ai.ts offensiveJumpDue leapt at a ball swept through the bow mid go-round. With it fixed the belly
//     pushes the ball in some 20 s on, the butt carries it in within a quarter second of landing.) Reported beside the 5%
//     clause: the overturned share of the landings that reached their 1 s look (a run that scores first never looks).
//   - (bot-turbo-anatomy-282, Main's ruling Q2 of 2026-12-02) the runs start where server/turboBallRun.test-support.mjs
//     places them, the runner's hull clear of world solids; the planted control: desert->bravo's old spot, 22 m behind the
//     ball from the height field alone, reports a blocked spawn (its hull stood in an earthwork).
import assert from 'node:assert/strict';
import { createAuthoritativeMatch } from './authoritativeMatch.ts';
import { SIM_DT, tankAirborne } from './movement.ts';
import { matchRulesetFor } from './matchRuleset.ts';
import { PLAYER_ACTION_BITS } from './playerActions.ts';
import { BOOST_BURN_S, BOOST_NOZZLES } from './hullFlight.ts';
import { createDedicatedWorldCollision } from '../../server/dedicatedWorldCollision.ts';
import { BOT_TURBO, createBotAbilityPlanner } from '../game/botAbilities.ts';
import { ensureAuthorityFleet } from '../vehicles/authorityFleet.ts';
import { placeTurboBallRun, RUNNER_BEHIND_M } from '../../server/turboBallRun.test-support.mjs';

const { TURBO, AIR_SPIN, SELF_RIGHT } = PLAYER_ACTION_BITS;

// ---- the planner
const ball = matchRulesetFor('turbo_ball');
function planned(over = {}, context = {}) {
  const { state, ...rest } = over;
  const entity = {
    modeJumpMps: ball.jumpMps, modeTurbo: ball.turbo, modeAirSpin: ball.airSpin,
    combat: { hp: 100, maxHp: 100, destroyed: false },
    state: { yaw: 0, turretYaw: 0, speed: 10, verticalSpeed: 0, grounded: true, overturned: false, _ride: { airTime: 0 }, _body: {}, _boostBurnS: 0, _boostsUsed: 0, ...state },
    input: { throttle: 1, steer: 0 },
    ...rest,
  };
  const ctx = { hitBearing: 0, hitAtS: -Infinity, retreating: false, reloadS: 0, contactM: Infinity, safeJump: false,
    chaseM: 40, safeTurbo: true, flightS: 0, ...context };
  const planner = createBotAbilityPlanner({ id: 'fixture' });
  return { eligible: planner.turboEligible(entity, 10, ctx), bits: planner.update(entity, 10, ctx) };
}
const flight = { grounded: false, verticalSpeed: 6, _ride: { airTime: 0.3 } };
const AIR = { flightS: 3 };
assert.ok(planned().bits & TURBO, 'a chase dead ahead on the ground: Turbo');
assert.equal(planned({ modeTurbo: null }).bits & TURBO, 0, 'no Turbo where the mode has none');
assert.equal(planned({ turboReadyS: 11 }).bits & TURBO, 0, 'no Turbo while it cools');
assert.equal(planned({}, { safeTurbo: false }).bits & TURBO, 0, 'no Turbo where the landing probe refuses');
assert.equal(planned({}, { chaseM: Infinity }).bits & TURBO, 0, 'no Turbo with nothing to chase');
assert.equal(planned({}, { chaseM: BOT_TURBO.groundMaxM + 1 }).bits & TURBO, 0, 'no ground Turbo at a chase past its reach');
assert.equal(planned({}, { retreating: true }).bits & TURBO, 0, 'no Turbo falling back');
assert.equal(planned({ state: { speed: 1 } }).bits & TURBO, 0, 'no ground Turbo from a standstill');
assert.ok(planned({ state: flight }, AIR).bits & TURBO, 'early in a climb with the burn ahead: the butt burn');
assert.ok(planned({ state: flight, input: { throttle: 0, steer: 0 } }, AIR).bits & TURBO, 'no drive held: the butt too');
assert.equal(planned({ state: flight, modeTurbo: null }, AIR).bits & TURBO, 0, 'no butt burn where the mode has no Turbo');
assert.equal(planned({ state: flight, modeAirSpin: null }, AIR).bits & TURBO, 0, 'nor where it has no flight rules');
assert.equal(planned({ state: flight, turboReadyS: 11 }, AIR).bits & TURBO, 0, 'nor while Turbo cools');
assert.equal(planned({ state: flight, input: { throttle: 0, steer: 1 } }, AIR).bits & TURBO, 0, 'nor while the drive holds a side');
assert.equal(planned({ state: flight, input: { throttle: -1, steer: 0 } }, AIR).bits & TURBO, 0, 'nor S');
const burnAhead = BOOST_BURN_S + BOT_TURBO.spinMarginS;
assert.equal(planned({ state: flight }, { flightS: burnAhead - 0.05 }).bits & TURBO, 0, 'none without the burn ahead of the landing');
assert.ok(planned({ state: flight }, { flightS: burnAhead + 0.05 }).bits & TURBO, 'and the burn once it is');
assert.equal(planned({ state: { ...flight, verticalSpeed: 0.5 } }, { chaseM: 60, flightS: 2 }).bits & TURBO, 0, 'none off a hop or a spent climb');
assert.equal(planned({ state: { ...flight, _ride: { airTime: 1.2 } } }, AIR).bits & TURBO, 0, 'none late in a flight');
assert.equal(planned({ state: { ...flight, _boostsUsed: 1 } }, AIR).bits & TURBO, 0, 'once a flight');
assert.equal(planned({ state: { ...flight, _boostBurnS: 0.1 } }, AIR).bits & TURBO, 0, 'none while a burn runs');
for (const [state, why] of [[{}, 'the ground'], [flight, 'flight'], [{ ...flight, _boostsUsed: 1 }, 'a spent flight']]) {
  assert.equal(planned({ state }, AIR).bits & AIR_SPIN, 0, `never the boost (${why})`);
}
// the jump wants the ride on its support: F once it has left it boosts (sim/modeMoves.ts pressSelfRight)
const offensive = { offensive: true, safeJump: true, chaseM: Infinity };
assert.ok(planned({}, offensive).bits & SELF_RIGHT, 'on the ground an offensive jump is pressed');
assert.equal(planned({ state: { _ride: { airTime: 0.2 } } }, offensive).bits & SELF_RIGHT, 0,
  'not once the ride has left its support, though the hull reads grounded');

// ---- a deal on the authority's step
const SPEC = 'm1a1_abrams_hc';
await ensureAuthorityFleet([SPEC]);
/** Butt-burned hulls (`burning`, by id): on landing each is looked at 1 s on; returns [landings, overturned]. */
function watchLandings(entityById, plantOverturn = false) {
  const flying = new Set(), due = new Map();
  let landings = 0, overturned = 0, looked = 0, firstLanding = -1;
  return {
    burned(id) { flying.add(id); },
    tick(tick) {
      for (const id of flying) {
        if (tankAirborne(entityById.get(id).state)) continue;
        flying.delete(id); landings++;
        if (firstLanding < 0) firstLanding = tick;
        // the planted control reads the landing overturned at touchdown, so a run that scores inside the second counts it
        if (plantOverturn) overturned++;
        else due.set(id, tick + 60);
      }
      for (const [id, at] of due) {
        if (tick < at) continue;
        due.delete(id); looked++;
        if (entityById.get(id).state.overturned === true) overturned++;
      }
    },
    get landings() { return landings; },
    get overturned() { return overturned; },
    /** Landings whose 1 s look came round (a run that ends first never looks). */
    get looked() { return looked; },
    /** The tick of the first landing watched, else -1. */
    get firstLanding() { return firstLanding; },
  };
}
function deal(gameMode, seconds = 30) {
  const players = [];
  for (let i = 0; i < 3; i++) {
    players.push({ id: `a-${i}`, specId: SPEC, team: 'alpha', bot: true }, { id: `b-${i}`, specId: SPEC, team: 'bravo', bot: true });
  }
  const match = createAuthoritativeMatch({ mapId: 'verdant', seed: 2, gameMode, countdownS: 0, players });
  match.onMatchReady();
  const inputs = new Map(), log = [], landings = watchLandings(match.entityById);
  let boosts = 0, butts = 0;
  for (let tick = 0; tick < 60 * seconds; tick++) {
    match.step({ dt: SIM_DT, inputs });
    const snap = match.snapshot({ tick, serverTimeMs: tick * 1000 / 60, viewerId: 'a-0', ackInputSeq: null });
    for (const ev of snap.events ?? []) {
      if (ev.type !== 'tank_turbo' && ev.type !== 'tank_air_spin') continue;
      assert.equal(match.entityById.get(ev.id)?.bot, true, `${ev.type} from a bot`);
      log.push(`${tick}:${ev.type}:${ev.id}:${ev.nozzle ?? ''}`);
      if (ev.type === 'tank_air_spin') boosts++;
      if (ev.type === 'tank_turbo' && ev.nozzle === BOOST_NOZZLES.FORWARD) { butts++; landings.burned(ev.id); }
    }
    landings.tick(tick);
    match.afterSnapshotBroadcast();
  }
  return { log, boosts, butts, landings: landings.landings, overturned: landings.overturned };
}
const first = deal('turbo_ball');
const turbos = first.log.filter((l) => l.includes(':tank_turbo:')).length;
assert.ok(turbos > first.butts, 'a Turbo Ball bot takes Turbo on the ground inside 30 s');
assert.ok(first.butts > 0, 'a Turbo Ball bot fires the butt in flight inside 30 s');
assert.equal(first.boosts, 0, 'no bot boost (belly, side or nose) at all');
assert.deepEqual(deal('turbo_ball').log, first.log, 'two runs of the deal take them on the same ticks');
assert.deepEqual(deal('standard', 15).log, [], 'a Standard deal sees neither');

// ---- the Turbo Ball sweep's pairs the belly lost, and the reverted control
// The ruling-5 bot pressed the belly at this moment: the control swaps each in-flight TURBO a bot's brain presses for
// AIR_SPIN after it thinks (entity.aiCtl.update, sim/playerInputStage.ts applyBotInput), on the same action path.
const BELLY_LOST = [['desert', 'bravo'], ['coastal', 'bravo'], ['autumn', 'bravo'], ['railyard', 'alpha'], ['blackglass', 'alpha'],
  ['oasis', 'alpha'], ['longleaf', 'alpha'], ['longleaf', 'bravo']];
const SEEDS = [6767, 1, 2, 3];
function asBellyBot(entity) {
  const ctl = entity.aiCtl;
  if (!ctl || ctl.__belly) return;
  const update = ctl.update.bind(ctl);
  ctl.update = (dt, timeS) => {
    update(dt, timeS);
    const bits = entity.input.actionBits | 0;
    if ((bits & TURBO) && tankAirborne(entity.state)) entity.input.actionBits = (bits & ~TURBO) | AIR_SPIN;
  };
  ctl.__belly = true;
}
/** A goal within this many ticks (2 s) of the first boosted landing is the leap's (P1). The goal is read on the 15-tick
 *  snapshots, so it lands up to 15 ticks late. */
const LEAP_GOAL_TICKS = 120;
/**
 * One run (server/botObjectives.selftest.mjs ballRun): the ball 60 m before `goalTeam`'s goal, the runner behind it where
 * server/turboBallRun.test-support.mjs places it (22 m, or the first spot past it its hull stands clear of world solids).
 * Returns whether it scored and whether that goal was the leap's (within LEAP_GOAL_TICKS of the first butt-burned landing,
 * or of the first belly-boosted one for the control). A belly run ends once its leap's window has passed: only the leap
 * is judged.
 */
function ballRun(mapId, goalTeam, seed, belly, landings, plantOverturn = false) {
  const runnerTeam = goalTeam === 'bravo' ? 'alpha' : 'bravo';
  const world = createDedicatedWorldCollision(mapId);
  const match = createAuthoritativeMatch({
    mapId, gameMode: 'turbo_ball', seed, countdownS: 0, worldCollision: world,
    players: [{ id: 'runner', specId: 'm551_sheridan', team: runnerTeam, bot: true }, { id: 'opponent', specId: 't90am', team: goalTeam }],
  });
  match.onMatchReady();
  for (const entity of match.entities) entity.combat.ammo.fill(0);
  placements.set(`${mapId}->${goalTeam}`, placeTurboBallRun(match, world, goalTeam, 60));
  const bot = match.entityById.get('runner');
  const inputs = new Map(), watch = watchLandings(match.entityById, plantOverturn);
  let scored = false, scoredAt = -1;
  for (let tick = 0; tick < 120 * 60 && !scored; tick++) {
    if (belly && watch.firstLanding >= 0 && tick > watch.firstLanding + LEAP_GOAL_TICKS) break;
    if (belly) asBellyBot(bot);
    match.step({ dt: SIM_DT, inputs });
    watch.tick(tick);
    if (tick % 15 !== 0) continue;
    for (const ev of match.snapshot({ tick, serverTimeMs: tick * 1000 / 60 }).events) {
      if (ev.type === 'mode_goal_scored') { scored = true; scoredAt = tick; }
      if (ev.type === 'tank_turbo' && ev.id === 'runner' && ev.nozzle === BOOST_NOZZLES.FORWARD) watch.burned('runner');
      if (belly && ev.type === 'tank_air_spin' && ev.id === 'runner') watch.burned('runner');
    }
    match.afterSnapshotBroadcast();
  }
  landings.n += watch.landings; landings.over += watch.overturned; landings.looked += watch.looked;
  const leap = scored && watch.firstLanding >= 0 && scoredAt - watch.firstLanding <= LEAP_GOAL_TICKS;
  return { scored, leap, landed: watch.firstLanding >= 0 };
}
/** The landing judge: some butt-burned landings, at most 5% of them overturned 1 s on. */
const landingsHold = ({ n, over }) => n > 0 && over <= 0.05 * n;
const now = [], control = [], bellyLeaps = [], placements = new Map(), scoring = [];
const buttLandings = { n: 0, over: 0, looked: 0 }, bellyLandings = { n: 0, over: 0, looked: 0 };
for (const [mapId, goalTeam] of BELLY_LOST) {
  const key = `${mapId}->${goalTeam}`;
  // the seeds in order until one scores and one scores off the leap (the same seed, where the leap scores first)
  let seed = null, leapSeed = null;
  for (const s of SEEDS) {
    const run = ballRun(mapId, goalTeam, s, false, buttLandings);
    if (run.scored && seed == null) seed = s;
    if (run.leap && leapSeed == null) leapSeed = s;
    if (seed != null && leapSeed != null) break;
  }
  if (seed != null) scoring.push([mapId, goalTeam, seed]);
  now.push(seed == null ? `${key}: none` : `${key}: seed ${seed}${leapSeed == null ? '' : `, leap seed ${leapSeed}`}`);
  assert.ok(seed != null, `${key} scores on one of seeds ${SEEDS.join(', ')} with the butt burn`);
  assert.ok(leapSeed != null, `${key}: the butt's leap scores within 2 s of its landing on one of seeds ${SEEDS.join(', ')}`);
  let bellyLanded = 0;
  for (const s of SEEDS) {
    const run = ballRun(mapId, goalTeam, s, true, bellyLandings);
    if (run.landed) bellyLanded++;
    if (run.leap) { control.push(`${key} (seed ${s})`); break; }
  }
  bellyLeaps.push(`${key} ${bellyLanded}/${SEEDS.length}`);
}
// the planted control (Main's ruling Q2): the old placement, 22 m behind the ball from the height field alone, stands
// desert->bravo's runner in a world solid; every pair's spot off the 22 m one is reported
const desertSpot = placements.get('desert->bravo');
assert.equal(desertSpot.blocked[0]?.behindM, RUNNER_BEHIND_M, 'desert->bravo: the old 22 m spot reports a blocked spawn');
assert.ok(desertSpot.clear && desertSpot.behindM > RUNNER_BEHIND_M, `desert->bravo: the runner starts clear, ${desertSpot.behindM} m behind`);
const moved = [...placements].filter(([, p]) => p.behindM !== RUNNER_BEHIND_M || !p.clear)
  .map(([key, p]) => `${key} ${p.clear ? `${p.behindM} m` : 'no clear spot'} (${p.blocked[0].blocker})`);
assert.ok(landingsHold(buttLandings),
  `at most 5% of butt-burned landings overturned 1 s on: ${buttLandings.over} of ${buttLandings.n}`);
// planted control: the first scoring run again, every landing read overturned at touchdown; the judge must reject it
const planted = { n: 0, over: 0, looked: 0 };
for (const [mapId, goalTeam, seed] of scoring) {
  ballRun(mapId, goalTeam, seed, false, planted, true);
  if (planted.n > 0) break;
}
assert.ok(planted.n > 0 && planted.over === planted.n, `planted: every landing counted overturned (${planted.over} of ${planted.n})`);
assert.equal(landingsHold(planted), false, 'control: an always-overturned landing fails the judge');
assert.deepEqual(control, [],
  `the reverted control (the belly at the same press) scores within 2 s of its landing on none of the 8 pairs: ${control.join(', ')}`);

console.log(`botTurboSpin: the planner presses Turbo on the ground at a chase dead ahead and the butt burn once early in a real `
  + `climb with the burn ahead, never the boost and never a jump off a lifted ride; Turbo Ball seed 2, 3v3 bots, 30 s: `
  + `${turbos} turbos (${first.butts} butt burns; trace: ${first.landings} landings, ${first.overturned} overturned), no boost, two runs `
  + `tick-identical; Standard sees neither; the belly's 8 lost pairs score again (${now.join(', ')}), ${buttLandings.over} of `
  + `${buttLandings.n} butt-burned landings overturned 1 s on (${buttLandings.over} of the ${buttLandings.looked} that reached `
  + `their look; planted always-overturn rejected); the reverted control (belly) scores off its leap on none (seeds with a belly-boosted landing: `
  + `${bellyLeaps.join(', ')}); runner spots off the 22 m one: ${moved.join(', ') || 'none'}`);
