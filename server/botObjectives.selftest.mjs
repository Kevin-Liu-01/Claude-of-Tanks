import assert from 'node:assert/strict';
import '../src/vehicles/fleetFactory.ts';
import { createAuthoritativeMatch } from '../src/sim/authoritativeMatch.ts';
import { createDedicatedWorldCollision } from './dedicatedWorldCollision.ts';
import { MAP_IDS } from '../src/world/maps/index.ts';
import { ensureAuthorityFleet } from '../src/vehicles/authorityFleet.ts';
import { placeTurboBallRun, RUNNER_BEHIND_M } from './turboBallRun.test-support.mjs';
import { comparePins, fleetBand, pinsFor, runKey, SIGN_TEST_ALPHA, signTestRed, sweep, SWEEP_FROM_M, SWEEP_SEEDS, sweepSpecs } from './turboBallSweep.test-support.mjs';

// Production anatomy (bot-leap-drive-282, Main's registration): every calibration group, as the authority loads it.
await ensureAuthorityFleet();

// Real driving + mode scoring, not a test that teleports a flag carrier home.
// Remove cannon attrition to isolate whether the bot can complete its job.
for (const mapId of ['verdant', 'cliffbridge']) {
  for (const gameMode of ['capture_the_flag', 'turbo_ball']) {
    const world = createDedicatedWorldCollision(mapId);
    const match = createAuthoritativeMatch({
      mapId, gameMode, seed: 6767, countdownS: 0, worldCollision: world,
      players: [
        { id: 'runner', specId: 'm551_sheridan', team: 'alpha', bot: true },
        { id: 'opponent', specId: 't90am', team: 'bravo' },
      ],
    });
    match.onMatchReady();
    for (const entity of match.entities) entity.combat.ammo.fill(0);
    // the ball 60 m before bravo's goal, the runner behind it clear of world solids, a passive opponent aside
    if (gameMode === 'turbo_ball') placeTurboBallRun(match, world, 'bravo', 60);
    const events = new Map(), inputs = new Map();
    const wanted = gameMode === 'turbo_ball' ? 'mode_goal_scored' : 'mode_flag_captured';
    for (let tick = 0; tick < 480 * 60 && !events.has(wanted); tick++) {
      match.step({ dt: 1 / 60, inputs });
      if (tick % 15 !== 0) continue;
      for (const event of match.snapshot({ tick, serverTimeMs: tick * 1000 / 60 }).events) {
        if (event.type.startsWith('mode_')) events.set(event.type, (events.get(event.type) ?? 0) + 1);
      }
      match.afterSnapshotBroadcast();
    }
    console.log(`${mapId}/${gameMode}: ${JSON.stringify(Object.fromEntries(events))}`);
    assert.ok(events.has(wanted), `${mapId}/${gameMode}: bot must score through normal movement and objective rules`);
  }
}
// (landmark-lanes-278) Every map's Turbo Ball, toward both goals. 277's cliffbridge plaza de toros stood on the lane into
// bravo's goal and only this receipt's two maps would have caught it; Earthrise's commons and Steinburg's gates had stood
// on theirs unseen. The geometric rule is src/world/landmarks/landmarkLanes.selftest.mjs; here the ball is played: one
// runner, no ammunition (it drives the ball), a 120 s clock.
// (bot-leap-drive-282, Main's registration and rulings of 2026-12-03, before measuring) "A goal on one of four seeds" judged
// a pair on one or a few chaotic runs, and any bot change flipped about 10 of 330 runs (the leap designs' sweep: base 300,
// straightened 305, arc-judged 302 goals; ~/cot-lanes/bot-leap-drive-282-notes). The seed moves only the long runs: a run
// that scores inside about 30 s plays alike on every seed, a longer one can go either way (desert->bravo from 60 m scores
// on seed 6767 and not on 6768). Each pair is now played from five starts on two seeds (server/turboBallSweep.test-support
// .mjs SWEEP_FROM_M, 50-70 m, and SWEEP_SEEDS: ten runs a pair) on production anatomy, against pins that are this
// receipt's own run on its own commit (server/botObjectives.pins.json, written only by --write with Main's OK):
//   O1 the runs whose outcome left its pin: losses against gains by a one-sided sign test, red at p < SIGN_TEST_ALPHA (a
//      judgement for Main, not proof: about 1 in 20 neutral bot changes reds);
//   O2 the fleet's goals at least the pinned goals less two binomial standard deviations at the pinned rate (fleetBand);
//   O3 a pair pinned to score in 6 or more of its 10 runs that scores in none is a stall regression; KNOWN_STALLS are the
//      pairs pinned to score in none, and one of them scoring in 4 or more fails until it is struck (1-3 are reported);
//   O5 the moon's lane (below), from five starts on both seeds.
const KNOWN_STALLS = new Map([
  ['fjord->alpha', 'stalls from every start; not the leap (bot-leap-drive-282 sweep: base, straightened and arc-judged leaps alike); its own diagnosis is owed (Main\'s TESTS-OWED)'],
  ['ruinspires->bravo', 'the ball never comes nearer than its start (the map has no set piece near the run); the runner has no clear spot within 60 m (turboBallRun.test-support.mjs: its hull stands in a structure at every step, so it keeps 22 m)'],
  ['ruinspires->alpha', 'the ball never comes nearer than its start (the map has no set piece near the run)'],
]);
/** The moon's lane past the moved commons (O5): the ball this far before alpha's goal. */
const MOON_FROM_M = [110, 115, 120, 125, 130];
const pairs = MAP_IDS.flatMap((mapId) => ['alpha', 'bravo'].map((goalTeam) => ({ mapId, goalTeam, pair: `${mapId}->${goalTeam}` })));
const specs = sweepSpecs(pairs);
const moonSpecs = ['live', 'moon@1e7afa12dc'].flatMap((world) => SWEEP_SEEDS.flatMap((seed) =>
  MOON_FROM_M.map((fromM) => ({ mapId: 'moon', goalTeam: 'alpha', fromM, seed, world }))));
const played = await sweep([...specs, ...moonSpecs]);
const now = Object.fromEntries(specs.map((spec) => [runKey(spec), played.get(runKey(spec)).scored]));
const pairOf = (key) => key.slice(0, key.indexOf('@'));
const runsScored = (runs) => Object.fromEntries(pairs.map(({ pair }) => [pair, Object.keys(runs).filter((key) => runs[key] && pairOf(key) === pair).length]));
const pins = pinsFor(new URL('./botObjectives.pins.json', import.meta.url), { runs: now, pairs: runsScored(now) },
  { receipt: 'server/botObjectives.selftest.mjs', fromM: SWEEP_FROM_M, seeds: SWEEP_SEEDS, capS: 120, anatomy: 'production (ensureAuthorityFleet())' });
const pinnedGoals = Object.values(pins.runs).filter(Boolean).length, runs = Object.keys(pins.runs).length;
const goals = Object.values(now).filter(Boolean).length;
// O1
const moved = comparePins(pins.runs, now);
assert.ok(moved.p >= SIGN_TEST_ALPHA, signTestRed('Turbo Ball sweep (O1)', moved));
// O2
const band = fleetBand(pinnedGoals, runs);
assert.ok(goals >= band, `Turbo Ball sweep (O2): ${goals} of ${runs} runs score, under the fleet band ${band} (pinned ${pinnedGoals})`);
// O3
const pinnedPairs = runsScored(pins.runs), nowPairs = runsScored(now), perPair = specs.length / pairs.length;
assert.deepEqual(Object.keys(pinnedPairs).filter((pair) => pinnedPairs[pair] === 0).sort(), [...KNOWN_STALLS.keys()].sort(),
  `KNOWN_STALLS are the pairs pinned to score in none of their ${perPair} runs`);
const stalls = pairs.filter(({ pair }) => pinnedPairs[pair] >= 6 && nowPairs[pair] === 0)
  .map(({ pair }) => `${pair}: pinned to score in ${pinnedPairs[pair]} of ${perPair} runs, scores in none`);
const struck = [...KNOWN_STALLS.keys()].filter((pair) => nowPairs[pair] >= 4)
  .map((pair) => `${pair} scores in ${nowPairs[pair]} of ${perPair} runs: strike it off KNOWN_STALLS`);
assert.deepEqual([...stalls, ...struck], [], `Turbo Ball sweep (O3):\n${[...stalls, ...struck].join('\n')}`);
const stirring = [...KNOWN_STALLS.keys()].filter((pair) => nowPairs[pair] > 0).map((pair) => `${pair} ${nowPairs[pair]}/${perPair}`);

// The lane a set piece stood on, played: Earthrise's south commons stood at (-12, -88) on the run into alpha's goal until
// 278. (O5) From 110-130 m out on both seeds the run into that goal scores in 6 or more of its 10 runs; the reverted
// control, the world as 277 committed it (the commons back on both lanes, read from 1e7afa12dc's shard), in fewer.
const moonLane = (world) => moonSpecs.filter((spec) => spec.world === world && played.get(runKey(spec)).scored).length;
const moonNow = moonLane('live'), moonReverted = moonLane('moon@1e7afa12dc'), moonRuns = moonSpecs.length / 2;
assert.ok(moonNow >= 6, `moon: the run into alpha's goal past the moved commons scores in ${moonNow} of ${moonRuns} runs (6 wanted)`);
assert.ok(moonReverted < moonNow, `the reverted control: with the commons back on the lane the run scores in ${moonReverted} of ${moonRuns} runs (fewer than ${moonNow} wanted)`);
const spots = [...played.values()].filter((r) => r.behindM !== RUNNER_BEHIND_M || !r.clear)
  .map((r) => `${r.key} ${r.clear ? `${r.behindM} m` : 'no clear spot'}`);
console.log(`botObjectives.selftest: real-map flag captures and ball goals passed; Turbo Ball from ${SWEEP_FROM_M.join('/')} m on seeds ${SWEEP_SEEDS.join(', ')}: ${goals} of `
  + `${runs} runs score (pinned ${pinnedGoals} at ${pins.pinnedAt}, band ${band}), ${moved.losses.length} lost and ${moved.gains.length} gained since `
  + `the pin (sign test p=${moved.p.toFixed(3)}), ${KNOWN_STALLS.size} known stalls${stirring.length ? ` (scoring in some runs: ${stirring.join(', ')})` : ''}; `
  + `moon's lane in ${moonNow}/${moonRuns} runs against the reverted control's ${moonReverted}/${moonRuns}; runner spots off the 22 m one: ${spots.length} runs`);
