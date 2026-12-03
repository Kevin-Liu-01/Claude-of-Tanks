// A battle ended by a receipt's clock, under a planted stall schedule (replay-drift-281). Live 281: tools/replay-ui-flow
// path B at machine load 168-215 failed "replay drifted at step 2400". The receipt ended its battle by writing
// `__DEBUG.game.ruleset` (timeLimitS: the clock now + 3 s), which no recording carries: the page reached its verdict at
// step 2341, the replay played on with no verdict, and the checksum at 2400 fell inside the recorded window after the
// verdict (until the end screen's Watch replay, 188 steps on). Load decided only WHERE: the page's frame loop steps at
// most four fixed steps a frame (game/battleFrameRuntime.ts maxSimulationSteps), so a long frame loses battle time and
// a wall-timed write lands at an earlier step. At normal load the window crossed no checksum and the wrong replay went
// unnoticed (DEPLOYS 277: "replay-ui-flow path B, known flake").
//
// Here the page is modelled in Node: the frame loop's capped accumulator over a wall clock, the recorder's taps around
// the real step, the receipt's write at a wall time (the clock set to ceil(timeS) + 3), and the end screen's Watch
// press 1.5 s of wall time after the verdict (the recording ends there). Registered pass rules (before measuring):
//  [1] the window: with no stall the verdict's window crosses no checksum; under the planted stall schedule (six
//      half-second frames before the write) it crosses one (the live phase, made deterministic);
//  [2] the fix, recorded: the clock set through the recorded battle action (battleClock.ts setBattleTimeLimit, wrapped by the
//      recorder as main.ts wraps it) under the stall schedule replays bitwise over the whole battle: every checksum, the
//      final digest, the verdict at the page's step, every step recorded;
//  [3] control, the fix reverted: the same recording without its clock action drifts at the checksum in the window;
//  [4] the receipt's raw write under the stall schedule: the recorder stages the recording at the step that first read
//      it, and the replay holds every checksum up to there and stops (no drift); with the staging cleared (the recorder
//      before 281) it drifts at the checksum in the window, as live 281 did;
//  [5] the raw write with no stall: the window crosses no checksum, the recorder still stages it (before 281 that
//      replay passed every checksum and never reached the verdict the battle had).
// A page import, a world and a roster's anatomy: MANUAL suite 'sims'. Bounded as replayRoundTrip is.
import assert from 'node:assert/strict';
import { isMainThread, parentPort, Worker } from 'node:worker_threads';

const RSS_CAP = 1.5 * 2 ** 30;
const gib = (bytes) => `${(bytes / 2 ** 30).toFixed(2)} GiB`;

if (isMainThread) {
  const worker = new Worker(new URL(import.meta.url), { resourceLimits: { maxOldGenerationSizeMb: 1024 } });
  let peak = process.memoryUsage.rss(), failure = null;
  const lines = [];
  const sampler = setInterval(() => {
    const rss = process.memoryUsage.rss();
    peak = Math.max(peak, rss);
    if (rss > RSS_CAP && !failure) { failure = `resident memory ${gib(rss)} passed the cap ${gib(RSS_CAP)}`; void worker.terminate(); }
  }, 100);
  worker.on('message', (line) => lines.push(line));
  worker.on('error', (error) => { failure ??= error.stack ?? String(error); });
  await new Promise((resolve) => worker.on('exit', resolve));
  clearInterval(sampler);
  if (failure || !lines.some((line) => line.startsWith('PASS'))) throw new Error(`replayDebugClock.selftest: ${failure ?? lines.join('\n')}`);
  console.log(`${lines.join('\n')}; peak resident memory ${gib(peak)}`);
} else {
  await body((line) => parentPort.postMessage(line));
}

async function body(say) {
  const { Group } = await import('three');
  const { ensureAuthorityFleet } = await import('../../vehicles/authorityFleet.ts');
  const { createBus, createCollider, createGameState, setupBattle, simStep } = await import('../state.ts');
  const { setBattleTimeLimit } = await import('../battleClock.ts');
  const { planBattleParticipantIds, spawnTanks } = await import('../rosterState.ts');
  const { soloRosterPlan } = await import('../soloRosterPlan.ts');
  const { endingHoldExpired } = await import('../../sim/matchRuleset.ts');
  const { SIM_DT } = await import('../../sim/movement.ts');
  const { REPLAY_CHECKSUM_EVERY, decodeReplay } = await import('../../sim/replayFormat.ts');
  const { createReplayRecorder } = await import('./replayRecorder.ts');
  const { createReplayRun, withLayoutSpawnPoints } = await import('./replayRunner.ts');
  const { replayStateDigest } = await import('./replayChecksum.ts');
  const { createDedicatedWorldCollision } = await import('../../../server/dedicatedWorldCollision.ts');

  const MAP = 'verdant'; // live 281's battle
  const SPEC = 'm1a1_abrams_hc';
  const MAX_STEPS_A_FRAME = 4; // game/battleFrameRuntime.ts maxSimulationSteps (its default, the page's)
  const WRITE_AT_S = 18.5; // the receipt's write: wall seconds after the battle opened (path B drives 20 s)
  const PRESS_AFTER_S = 1.5; // the end screen's Watch replay, wall seconds after the verdict
  // the planted stall schedule: six half-second frames (a loaded machine's), at these wall seconds, all before the write
  const STALLS = [3, 5, 7, 9, 11, 13];
  const STALL_S = 0.5;
  const worldFor = () => withLayoutSpawnPoints(createDedicatedWorldCollision(MAP, { retain: true }));
  const stub = () => ({ root: new Group(), setVisible() {}, syncFromState() {}, dispose() {}, recoilKick() {}, setDestroyed() {}, resetDestroyed() {} });
  class FakeStorage { constructor() { this.v = new Map(); } getItem(k) { return this.v.get(k) ?? null; } setItem(k, x) { this.v.set(k, String(x)); } removeItem(k) { this.v.delete(k); } }

  /** One battle as the page plays it: `stalls` the wall seconds of the long frames, `clock` how the receipt ends it. */
  async function playBattle({ stalls, clock }) {
    const storage = new FakeStorage();
    const world = worldFor();
    Object.defineProperty(globalThis, 'localStorage', { value: storage, configurable: true, writable: true });
    try {
      const recorder = createReplayRecorder({ storageProto: FakeStorage.prototype, storage, now: () => 0 });
      const game = createGameState({ rosterSeed: 2810 });
      game.mapId = MAP;
      spawnTanks(game, { scene: { remove() {} } });
      for (const hull of game.allTanks) if (hull) hull.visual = stub();
      const plan = soloRosterPlan(null, null, true);
      await ensureAuthorityFleet([SPEC, ...planBattleParticipantIds(game, SPEC, true, plan.nations, plan.slots, plan.formationLead, plan.national, plan.exact)]);
      const options = { random: true, deferVisuals: true, deferCamoRepaint: true, deferOpeningRoutes: false };
      recorder.beginSetup(game, SPEC, options);
      setupBattle(game, SPEC, world, options);
      recorder.endSetup();
      game.phase = 'battle';
      for (const hull of game.tanks) hull.visual ??= stub();
      const bus = createBus((type, payload) => recorder.onEvent(type, payload));
      const collider = createCollider(game, world);
      // the debug surface's clock as main.ts wraps it: a recorded battle action
      const rules = recorder.wrapBattleRules({ setBattleTimeLimit });
      const player = game.player;
      const pending = [...stalls];
      let wallS = 0, acc = 0, written = null, verdictWallS = null, verdictTick = null;
      for (;;) {
        // the frame: a stall where planted, else one fixed step's worth of wall time
        const frameS = pending.length && wallS >= pending[0] ? (pending.shift(), STALL_S) : SIM_DT;
        wallS += frameS;
        if (!written && wallS >= WRITE_AT_S) {
          const limitS = Math.ceil(game.timeS) + 3;
          if (clock === 'raw') game.ruleset = Object.freeze({ ...game.ruleset, timeLimitS: limitS });
          else assert.equal(rules.setBattleTimeLimit(game, limitS), true, 'the clock is set');
          written = { tick: game.tick, limitS };
        }
        if (verdictWallS !== null && wallS >= verdictWallS + PRESS_AFTER_S) break;
        acc = Math.min(acc + frameS, SIM_DT * MAX_STEPS_A_FRAME);
        while (acc >= SIM_DT) {
          acc -= SIM_DT;
          // past the post-verdict hold the page steps no more
          if (endingHoldExpired(game.ruleset, game.resultTimeS, game.timeS)) continue;
          if (!player.combat.destroyed) {
            player.input.throttle = game.tick > 60 ? 1 : 0;
            player.input.steer = Math.sin(game.tick / 90) * 0.6;
            player.input.fire = game.tick % 120 === 100;
          }
          recorder.beforeStep(); simStep(game, bus, world, null, collider); recorder.afterStep();
          if (verdictTick === null && game.result !== null) { verdictTick = game.tick; verdictWallS = wallS; }
        }
        assert.ok(wallS < 120, 'the battle reached its verdict');
      }
      const finished = recorder.finish();
      return { recording: decodeReplay(finished.bytes), written, verdictTick, ticks: game.tick, digest: replayStateDigest(game), result: game.result };
    } finally {
      world.release?.();
      delete globalThis.localStorage;
    }
  }

  function replay(recording) {
    const world = worldFor();
    let verdictTick = null;
    const run = createReplayRun(recording, world, { onEvent: (type, _payload, tick) => { if (type === 'battle:ended') verdictTick ??= tick; } });
    try {
      while (run.step());
      return { mismatch: run.mismatch, tick: run.tick, lastTick: run.lastTick, digest: replayStateDigest(run.game), verdictTick };
    } finally { run.dispose(); world.release?.(); }
  }
  /** The checksum steps inside (verdict, last recorded step]. */
  const windowChecksums = (battle) => battle.recording.checksums.map(([tick]) => tick).filter((tick) => tick > battle.verdictTick);
  const withRecording = (recording, change) => ({ ...recording, ...change });

  // [2] the fix: the recorded clock under the stall schedule
  const fixed = await playBattle({ stalls: STALLS, clock: 'recorded' });
  // [1] the window crosses a checksum under the stalls
  const crossed = windowChecksums(fixed);
  assert.equal(crossed.length, 1, `[1] under the stalls the verdict's window crosses one checksum (verdict ${fixed.verdictTick}, recorded to ${fixed.ticks}: ${crossed})`);
  assert.equal(fixed.recording.end.stagedAtTick, null, '[2] the recorded clock stages nothing');
  assert.deepEqual(fixed.recording.actions.filter((a) => a.kind === 'setBattleTimeLimit').map((a) => [a.tick, a.args[0]]),
    [[fixed.written.tick + 1, fixed.written.limitS]], '[2] the clock is one recorded battle action, before the step after the write');
  const fixedReplay = replay(fixed.recording);
  assert.equal(fixedReplay.mismatch, null, `[2] the recorded clock replays bitwise (${fixedReplay.mismatch?.message})`);
  assert.equal(fixedReplay.tick, fixed.ticks, '[2] every recorded step replays');
  assert.equal(fixedReplay.digest, fixed.digest, '[2] the replay ends where the battle ended');
  assert.equal(fixedReplay.verdictTick, fixed.verdictTick, '[2] the replay reaches the verdict at the page\'s step');
  say(`[1][2] stalls ${STALLS.length}x${STALL_S}s: the clock written at step ${fixed.written.tick} (limit ${fixed.written.limitS} s), verdict ${fixed.verdictTick}, `
    + `recorded to ${fixed.ticks} over the checksum at ${crossed[0]}; recorded clock replays bitwise, verdict at ${fixedReplay.verdictTick}`);

  // [3] the fix reverted: the recording without its clock action
  const reverted = replay(withRecording(fixed.recording, { actions: fixed.recording.actions.filter((a) => a.kind !== 'setBattleTimeLimit') }));
  assert.equal(reverted.mismatch?.code, 'checksum', `[3] control: without its clock the replay must drift (${reverted.mismatch?.message})`);
  assert.equal(reverted.mismatch.tick, crossed[0], '[3] control: it drifts at the checksum in the verdict\'s window');
  assert.equal(reverted.verdictTick, null, '[3] control: the replay never reached the verdict');
  say(`[3] control (no clock action): ${reverted.mismatch.message}`);

  // [4] the receipt's raw write under the stalls: staged at the step that read it; before 281 (no staging) it drifts
  const raw = await playBattle({ stalls: STALLS, clock: 'raw' });
  assert.equal(raw.written.tick, fixed.written.tick, '[4] the raw write lands on the same step');
  assert.equal(raw.verdictTick, fixed.verdictTick, '[4] the page\'s battle is the same battle');
  assert.equal(raw.recording.end.stagedAtTick, raw.written.tick + 1, '[4] the recorder stages the recording at the step that first read the write');
  const staged = replay(raw.recording);
  assert.equal(staged.mismatch, null, `[4] the staged replay holds to where it stops (${staged.mismatch?.message})`);
  assert.equal(staged.tick, raw.written.tick, '[4] the staged replay stops before the write');
  const before281 = replay(withRecording(raw.recording, { end: { ...raw.recording.end, stagedAtTick: null } }));
  assert.equal(before281.mismatch?.code, 'checksum', `[4] the recorder before 281 drifts (${before281.mismatch?.message})`);
  assert.equal(before281.mismatch.tick, crossed[0], '[4] before 281 it drifts at the checksum in the window, as live 281 did at 2400');
  say(`[4] raw write: staged from step ${raw.recording.end.stagedAtTick}, the replay holds to ${staged.tick}; unstaged (before 281): ${before281.mismatch.message}`);

  // [5] the raw write with no stall: no checksum in the window; staged all the same
  const calm = await playBattle({ stalls: [], clock: 'raw' });
  assert.deepEqual(windowChecksums(calm), [], `[5] with no stall the window crosses no checksum (verdict ${calm.verdictTick}, recorded to ${calm.ticks})`);
  assert.equal(calm.recording.end.stagedAtTick, calm.written.tick + 1, '[5] the raw write is staged with no stall too');
  const calmBefore281 = replay(withRecording(calm.recording, { end: { ...calm.recording.end, stagedAtTick: null } }));
  assert.equal(calmBefore281.mismatch, null, '[5] before 281 every checksum passed');
  assert.equal(calmBefore281.verdictTick, null, '[5] and the replay never reached the battle\'s verdict');
  say(`[5] no stall: clock written at step ${calm.written.tick}, verdict ${calm.verdictTick}, recorded to ${calm.ticks}: no checksum in the window `
    + `(every ${REPLAY_CHECKSUM_EVERY}); before 281 that replay passed every checksum with no verdict; now staged from ${calm.recording.end.stagedAtTick}`);
  say('PASS replayDebugClock');
}
