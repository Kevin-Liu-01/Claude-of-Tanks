// The recorder's staging of what the step reads behind it (replay-drift-281; game/replay/replayRecorder.ts). No world: a
// one-hull battle stand-in stepped by the recorder's taps alone. Live 281: replay-ui-flow path B wrote
// `__DEBUG.game.ruleset` (its clock) between steps, no recording carried it, and the replay drifted at a checksum
// (src/game/replay/replayDebugClock.selftest.mjs, MANUAL 'sims', holds that on the real step). Here:
//  1. a battle nothing writes behind the recorder is not staged;
//  2. the clock through the recorder's battle-action wrapper is one recorded action and stages nothing;
//  3. a ruleset written past the wrapper stages the recording at the step that first reads it, and so does one written
//     past it after a recorded action (the wrapper vouches only for the ruleset its own call left); a recorded call
//     naming another battle vouches for nothing;
//  4. the dev battle hold, armed or released between steps, stages at that step; armed before setup, at step 1;
//  5. markStaged (the debug surface's slayEnemies and spawnKillShell) stages at the next step.
import assert from 'node:assert/strict';
import { Vector3 } from 'three';
import { createReplayRecorder } from './replayRecorder.ts';
import { decodeReplay } from '../../sim/replayFormat.ts';

function battle() {
  const player = {
    id: 'p', specId: 'm1a1_abrams_hc', team: 'player', isPlayer: true, bot: false, combat: { hp: 100, destroyed: false },
    state: { pos: new Vector3(1, 2, 3), yaw: 0, speed: 0, turretYaw: 0, gunPitch: 0 },
    input: { throttle: 0, steer: 0, brake: false, fire: false, aimLocked: false, shellSlot: 0, actionBits: 0, auxiliaryBits: 0,
      fireIntentSeq: -1, aimPoint: new Vector3(1, 2, 50) },
  };
  return { tanks: [player], tankById: new Map([['p', player]]), player, shells: [], nextShellId: 0, timeS: 0, tick: 0, rosterSeed: 1,
    battleCount: 0, result: null, resultReason: null, mapId: 'verdant', gameMode: 'standard',
    ruleset: Object.freeze({ mode: 'standard', timeLimitS: 900 }) };
}
const setBattleTimeLimit = (game, seconds) => { game.ruleset = Object.freeze({ ...game.ruleset, timeLimitS: seconds }); return true; };

/** A battle recorded for `steps` steps; `between(game, tick, rules)` runs before each step (tick = steps so far). */
function record(steps, between = () => {}, before = () => {}) {
  const recorder = createReplayRecorder({ storageProto: null, storage: null, now: () => 0 });
  const game = battle();
  before(game);
  recorder.beginSetup(game, 'm1a1_abrams_hc', {});
  recorder.endSetup();
  assert.ok(recorder.active, 'the recorder armed');
  const rules = recorder.wrapBattleRules({ setBattleTimeLimit });
  for (let n = 0; n < steps; n++) {
    between(game, game.tick, rules, recorder);
    recorder.beforeStep();
    game.tick++;
    game.timeS += 1 / 60;
    recorder.afterStep();
  }
  const finished = recorder.finish();
  return decodeReplay(finished.bytes);
}

// 1
assert.equal(record(20).end.stagedAtTick, null, '1. nothing written behind the recorder: not staged');

// 2
const clocked = record(20, (game, tick, rules) => { if (tick === 5) rules.setBattleTimeLimit(game, 39); });
assert.equal(clocked.end.stagedAtTick, null, '2. the recorded clock stages nothing');
assert.deepEqual(clocked.actions.map((a) => [a.tick, a.seat, a.kind, ...a.args]), [[6, -1, 'setBattleTimeLimit', 39]],
  '2. the clock is one battle action before step 6');

// 3
const raw = (game) => { game.ruleset = Object.freeze({ ...game.ruleset, timeLimitS: 39 }); };
assert.equal(record(20, (game, tick) => { if (tick === 5) raw(game); }).end.stagedAtTick, 6, '3. a raw ruleset write stages the step that reads it');
assert.equal(record(20, (game, tick, rules) => { if (tick === 5) rules.setBattleTimeLimit(game, 39); if (tick === 9) raw(game); }).end.stagedAtTick, 10,
  '3. a raw write after a recorded clock stages at its own step');
assert.equal(record(20, (game, tick, rules) => { if (tick === 5) { raw(game); rules.setBattleTimeLimit({ ruleset: null }, 39); } }).end.stagedAtTick, 6,
  '3. a recorded call on another battle vouches for nothing');

// 4
assert.equal(record(20, (game, tick) => { if (tick === 3) game.devBattleHold = true; if (tick === 8) game.devBattleHold = false; }).end.stagedAtTick, 4,
  '4. the dev battle hold armed between steps stages at that step');
assert.equal(record(20, () => {}, (game) => { game.devBattleHold = true; }).end.stagedAtTick, 1, '4. armed before setup: staged at step 1');

// 5
assert.equal(record(20, (game, tick, rules, recorder) => { if (tick === 12) recorder.markStaged(); }).end.stagedAtTick, 13, '5. markStaged stages the next step');

console.log('replayRecorderStaging.selftest: a recorded clock stages nothing; a ruleset written past the recorded battle actions, the dev battle '
  + 'hold switched (or armed at setup) and markStaged each stage the recording at the step that reads them');
