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
//     ruling-5 bot: the same press fires the belly, AIR_SPIN for TURBO in flight) scores on none of them.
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
//   - (bot-leap-drive-282, Main's registration and rulings of 2026-12-03, before measuring) the seeds above judged each pair
//     on one or a few chaotic runs (the seed moves only the long ones: a run scoring inside about 30 s plays alike on
//     every seed), and any bot change flipped about 10 of 330 runs. The 8 pairs are now played from five starts on two
//     seeds (server/turboBallSweep.test-support.mjs SWEEP_FROM_M, 50-70 m, and SWEEP_SEEDS) on production anatomy, each
//     with the butt bot and the belly control, and the claims above become:
//     T1 the butt's leap beats the belly's: runs where only the butt scores off its leap against runs where only the
//        belly does, by a one-sided sign test, the butt ahead at p < SIGN_TEST_ALPHA;
//     T2 the butt's leap goals against their pins (src/sim/botTurboSpin.pins.json, this receipt's own run on its own
//        commit, written only by --write with Main's OK): losses against gains by a one-sided sign test, red at
//        p < SIGN_TEST_ALPHA (a judgement for Main, not proof: about 1 in 20 neutral bot changes reds);
//     T3' the butt-burned landings overturned at their 1 s look no more than pinned, each new one listed (a red is a
//        judgement for Main, not proof). (The 5% clause it replaces failed at base: 2 of the 3 looks, desert->bravo from
//        60 and 65 m, stood overturned; their own diagnosis is owed in Main's TESTS-OWED.) Its planted control (Main,
//        2026-12-08; integ's plantOverturn for the 5% judge, which goes with it): butt runs played again, every landing
//        counted overturned at touchdown through the same watcher, enough of them that their landings outnumber the pinned
//        overturns; the judge must reject the sweep with them in.
//     T4 the planner, the 3v3 deal and the desert 22 m blocked-spawn control as before.
import assert from 'node:assert/strict';
import { createAuthoritativeMatch } from './authoritativeMatch.ts';
import { SIM_DT, tankAirborne } from './movement.ts';
import { matchRulesetFor } from './matchRuleset.ts';
import { PLAYER_ACTION_BITS } from './playerActions.ts';
import { BOOST_BURN_S, BOOST_NOZZLES } from './hullFlight.ts';
import { BOT_TURBO, createBotAbilityPlanner } from '../game/botAbilities.ts';
import { ensureAuthorityFleet } from '../vehicles/authorityFleet.ts';
import { RUNNER_BEHIND_M } from '../../server/turboBallRun.test-support.mjs';
import { comparePins, pinsFor, runKey, SIGN_TEST_ALPHA, signTestP, signTestRed, sweep, SWEEP_FROM_M, SWEEP_SEEDS, sweepSpecs } from '../../server/turboBallSweep.test-support.mjs';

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
await ensureAuthorityFleet(); // production anatomy (bot-leap-drive-282, Main's registration)
/** Butt-burned hulls (`burning`, by id): on landing each is looked at 1 s on; returns [landings, overturned]. */
function watchLandings(entityById) {
  const flying = new Set(), due = new Map();
  let landings = 0, overturned = 0, looked = 0, firstLanding = -1;
  return {
    burned(id) { flying.add(id); },
    tick(tick) {
      for (const id of flying) {
        if (tankAirborne(entityById.get(id).state)) continue;
        flying.delete(id); due.set(id, tick + 60); landings++;
        if (firstLanding < 0) firstLanding = tick;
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
// AIR_SPIN after it thinks (server/turboBallSweep.test-support.mjs asBellyBot), on the same action path. A goal within
// 2 s of the run's first boosted landing (the butt's, or the control's belly) is the leap's; a belly run ends once that
// window has passed (only the leap is judged).
const BELLY_LOST = [['desert', 'bravo'], ['coastal', 'bravo'], ['autumn', 'bravo'], ['railyard', 'alpha'], ['blackglass', 'alpha'],
  ['oasis', 'alpha'], ['longleaf', 'alpha'], ['longleaf', 'bravo']];
const runsOf = (mode) => sweepSpecs(BELLY_LOST.map(([mapId, goalTeam]) => ({ mapId, goalTeam })), { mode });
const played = await sweep([...runsOf('butt'), ...runsOf('belly')]);
const run = (spec, mode) => played.get(runKey({ ...spec, mode }));
const runKeyOf = (spec) => runKey({ ...spec, mode: 'plain' });
const buttLeaps = Object.fromEntries(runsOf('butt').map((spec) => [runKeyOf(spec), run(spec, 'butt').leap]));
const bellyLeaps = Object.fromEntries(runsOf('belly').map((spec) => [runKeyOf(spec), run(spec, 'belly').leap]));
// T1
const onlyButt = Object.keys(buttLeaps).filter((key) => buttLeaps[key] && !bellyLeaps[key]);
const onlyBelly = Object.keys(buttLeaps).filter((key) => bellyLeaps[key] && !buttLeaps[key]);
const t1 = signTestP(onlyButt.length, onlyBelly.length);
assert.ok(t1 < SIGN_TEST_ALPHA, `T1: the butt's leap scores where the belly's does not on ${onlyButt.length} runs, the belly's where the butt's `
  + `does not on ${onlyBelly.length} (one-sided sign test p=${t1.toFixed(4)}, ${SIGN_TEST_ALPHA} wanted); belly-only: ${onlyBelly.join(', ') || 'none'}`);
// T2
const butts = runsOf('butt').map((spec) => run(spec, 'butt'));
const overturnedLooks = Object.fromEntries(runsOf('butt').map((spec) => [runKeyOf(spec), run(spec, 'butt').overturned]));
const pins = pinsFor(new URL('./botTurboSpin.pins.json', import.meta.url), { buttLeaps, overturnedLooks },
  { receipt: 'src/sim/botTurboSpin.selftest.mjs', fromM: SWEEP_FROM_M, seeds: SWEEP_SEEDS, capS: 120, anatomy: 'production (ensureAuthorityFleet())' });
const moved = comparePins(pins.buttLeaps, buttLeaps);
assert.ok(moved.p >= SIGN_TEST_ALPHA, signTestRed("the butt's leap goals (T2)", moved));
// T3'
const landings = butts.reduce((n, r) => n + r.landings, 0), looked = butts.reduce((n, r) => n + r.looked, 0);
const sum = (counts) => Object.values(counts).reduce((n, c) => n + c, 0);
const overturned = sum(overturnedLooks), pinnedOverturned = sum(pins.overturnedLooks);
const newOverturns = Object.keys(overturnedLooks).filter((key) => overturnedLooks[key] > (pins.overturnedLooks[key] ?? 0));
/** The T3' judge: the overturned looks, summed over the runs, no more than pinned. */
const t3Holds = (counts) => sum(counts) <= pinnedOverturned;
assert.ok(t3Holds(overturnedLooks), `T3': ${overturned} butt-burned landings overturned at their 1 s look, over the pinned `
  + `${pinnedOverturned}. A red is a judgement for Main, not proof. New overturned looks: ${newOverturns.join(', ')}`);
// T3' planted control: butt runs that landed, in sweep order, until their landings outnumber the pinned overturns, played
// again with every landing counted overturned at touchdown (playRun plantOverturn); the judge must reject the sweep with
// them in place of their live counts. The plant changes the count, never the run: each lands as often as it did live.
const plantSpecs = [];
for (let n = 0, i = 0; n <= pinnedOverturned && i < butts.length; i++) {
  if (butts[i].landings > 0) { plantSpecs.push(runsOf('butt')[i]); n += butts[i].landings; }
}
const plantedRuns = await sweep(plantSpecs.map((spec) => ({ ...spec, plantOverturn: true })));
const plantedLooks = { ...overturnedLooks };
for (const spec of plantSpecs) {
  const planted = plantedRuns.get(runKey(spec)), live = run(spec, 'butt');
  assert.ok(planted.landings === live.landings && planted.overturned === planted.landings,
    `T3' planted ${runKeyOf(spec)}: every one of its ${live.landings} landings counted overturned (${planted.overturned} of ${planted.landings})`);
  plantedLooks[runKeyOf(spec)] = planted.overturned;
}
assert.equal(t3Holds(plantedLooks), false, `T3' control: ${sum(plantedLooks)} overturned looks with ${plantSpecs.length} planted `
  + `run(s) in, over the pinned ${pinnedOverturned}, fail the judge`);
// T4: the planted control (Main's ruling Q2): the old placement, 22 m behind the ball from the height field alone, stands
// desert->bravo's runner in a world solid (from 60 m, the start it was found at); every run's spot off the 22 m one is reported
const desertSpot = run({ mapId: 'desert', goalTeam: 'bravo', fromM: 60, seed: SWEEP_SEEDS[0] }, 'butt');
assert.equal(desertSpot.blocked[0]?.behindM, RUNNER_BEHIND_M, 'desert->bravo: the old 22 m spot reports a blocked spawn');
assert.ok(desertSpot.clear && desertSpot.behindM > RUNNER_BEHIND_M, `desert->bravo: the runner starts clear, ${desertSpot.behindM} m behind`);
const spotsMoved = butts.filter((r) => r.behindM !== RUNNER_BEHIND_M || !r.clear).length;
const leapCount = (leaps) => Object.values(leaps).filter(Boolean).length;
const bellyLanded = runsOf('belly').filter((spec) => run(spec, 'belly').landed).length;
const overturnedAt = Object.keys(overturnedLooks).filter((key) => overturnedLooks[key] > 0);

console.log(`botTurboSpin: the planner presses Turbo on the ground at a chase dead ahead and the butt burn once early in a real `
  + `climb with the burn ahead, never the boost and never a jump off a lifted ride; Turbo Ball seed 2, 3v3 bots, 30 s: `
  + `${turbos} turbos (${first.butts} butt burns; trace: ${first.landings} landings, ${first.overturned} overturned), no boost, two runs `
  + `tick-identical; Standard sees neither; the belly's 8 lost pairs from ${SWEEP_FROM_M.join('/')} m on seeds ${SWEEP_SEEDS.join(', ')}: the butt's leap scores on `
  + `${leapCount(buttLeaps)} of ${butts.length} runs (pinned ${leapCount(pins.buttLeaps)} at ${pins.pinnedAt}; ${moved.losses.length} lost, `
  + `${moved.gains.length} gained, p=${moved.p.toFixed(3)}), the belly control's on ${leapCount(bellyLeaps)} (${bellyLanded} runs with a belly-`
  + `boosted landing); butt-only ${onlyButt.length} against belly-only ${onlyBelly.length} (p=${t1.toExponential(1)}); ${overturned} of ${looked} `
  + `looked butt landings overturned 1 s on (pinned ${pinnedOverturned}${overturnedAt.length ? `: ${overturnedAt.join(', ')}` : ''}; ${landings} landings; `
  + `the planted control's ${sum(plantedLooks)} from ${plantSpecs.length} run(s) fails the judge); `
  + `runner spots off the 22 m one: ${spotsMoved} of ${butts.length} runs`);
