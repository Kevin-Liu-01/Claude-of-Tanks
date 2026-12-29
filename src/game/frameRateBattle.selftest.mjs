// One battle, drawn at 60, 120, 144 and 165 frames a second (fps-292): the page's own frame owner (battleFrameRuntime.ts)
// over the page's own solo step, a real map's collision and a real roster. The drawn rate must change nothing the
// simulation holds: the same steps, and the same state digest at every checkpoint. Between two steps the frames must draw
// the hull in between: at 120 every drawn frame moves it, evenly; the control draws the raw step and shows each picture
// twice. Then the delay from a key press to the drawn hull, over every phase a press can fall in, on the same owner.
// A page import, a world and a fleet per arm, each in its own Worker: MANUAL suite 'sims' (tools/selftest-tiers.mjs).
import assert from 'node:assert/strict';
import { isMainThread, parentPort, Worker, workerData } from 'node:worker_threads';

// (ends between two checkpoints: rounding may leave an arm one step short of the last whole second)
const SECONDS = 47;
const CHECK_EVERY = 300;
const RATES = [60, 120, 144, 165];

if (!isMainThread) {
  parentPort.postMessage(await battle(workerData.rate));
} else {
  const run = (rate) => new Promise((resolve, reject) => {
    const worker = new Worker(new URL(import.meta.url), { workerData: { rate }, resourceLimits: { maxOldGenerationSizeMb: 1024 } });
    worker.once('message', resolve);
    worker.once('error', reject);
  });
  const arms = new Map();
  for (const rate of RATES) arms.set(rate, await run(rate));
  const base = arms.get(60);
  assert.ok(base.shots > 5, `the battle was fought: ${base.shots} rounds`);
  assert.equal(base.digests.length, Math.floor(SECONDS * 60 / CHECK_EVERY));
  assert.equal(new Set(base.digests).size, base.digests.length, 'the digest moves with the battle');
  for (const [rate, arm] of arms) {
    assert.ok(Math.abs(arm.steps - SECONDS * 60) <= 1, `${rate}: ${arm.steps} steps in ${SECONDS} s`);
    assert.deepEqual(arm.digests, base.digests, `${rate}: the same battle, step for step`);
    assert.equal(arm.shots, base.shots, `${rate}: the same rounds`);
    assert.ok(Math.abs(arm.frames - SECONDS * rate) <= 1);
    // each move against the one before it: the ground changes the hull's speed over a second, never between two frames
    const still = arm.drawn.filter((d) => d < 1e-6).length;
    const jolt = Math.max(...arm.drawn.slice(1).map((d, i) => Math.max(d / arm.drawn[i], arm.drawn[i] / d)));
    assert.equal(still, 0, `${rate}: every drawn frame moves the hull`);
    assert.ok(jolt < 1.1, `${rate}: evenly (the most one move differs from the last: ${jolt.toFixed(3)})`);
    const rawStill = arm.raw.filter((d) => d < 1e-6).length / arm.raw.length;
    if (rate === 120) assert.ok(rawStill > 0.45 && rawStill < 0.55, `the control: the raw step shows half its pictures twice (${rawStill.toFixed(2)})`);
  }
  console.log(`frameRateBattle: ${base.steps} steps, ${base.shots} rounds, ${base.digests.length} digests equal at ${RATES.join(', ')} frames a second`);
  await inputDelay();
}

async function battle(rate) {
  const { Group } = await import('three');
  const { ensureAuthorityFleet } = await import('../vehicles/authorityFleet.ts');
  const { createBus, createCollider, createGameState, setupBattle, simStep } = await import('./state.ts');
  const { planBattleParticipantIds, spawnTanks } = await import('./rosterState.ts');
  const { soloRosterPlan } = await import('./soloRosterPlan.ts');
  const { withLayoutSpawnPoints } = await import('./replay/replayRunner.ts');
  const { replayStateDigest } = await import('./replay/replayChecksum.ts');
  const { createDedicatedWorldCollision } = await import('../../server/dedicatedWorldCollision.ts');
  const { createBattleFrameRuntime } = await import('./battleFrameRuntime.ts');
  const { createTankPresentationPose, advanceTankPresentationPose, sampleTankPresentationPose } = await import('./presentationPose.ts');
  const MAP = 'verdant', SPEC = 'm1a1_abrams_hc';
  const world = withLayoutSpawnPoints(createDedicatedWorldCollision(MAP, { retain: true }));
  const game = createGameState({ rosterSeed: 4242 });
  game.mapId = MAP;
  spawnTanks(game, { scene: { remove() {} } });
  for (const hull of game.allTanks) if (hull) hull.visual = { root: new Group(), setVisible() {}, syncFromState() {}, dispose() {}, recoilKick() {}, setDestroyed() {}, resetDestroyed() {} };
  const plan = soloRosterPlan(null, null, true);
  await ensureAuthorityFleet([SPEC, ...planBattleParticipantIds(game, SPEC, true, plan.nations, plan.slots, plan.formationLead, plan.national, plan.exact)]);
  setupBattle(game, SPEC, world, { random: true, deferVisuals: true, deferCamoRepaint: true, deferOpeningRoutes: false });
  game.phase = 'battle';
  game.preBattleS = 0;
  let shots = 0, steps = 0;
  const bus = createBus();
  bus.on('shell:fired', () => { shots++; });
  const collider = createCollider(game, world);
  const player = game.player, tracker = createTankPresentationPose(player.state);
  const digests = [], drawn = [], raw = [];
  let lastDrawn = null, lastRaw = null;
  const owner = createBattleFrameRuntime({
    game,
    settings: { isOpen: () => false }, killcam: { isActive: () => false },
    // the held keys of a player who drives on and fires now and then: a function of battle time, as a hand is
    input: { camera: {}, dispose() {}, poll() {
      player.input.throttle = game.timeS > 0.5 ? 1 : 0;
      player.input.steer = 0;
      player.input.fire = game.timeS % 4 > 3.5;
    } },
    network: { isActive: () => false, pump() {} },
    countdown: { isWarmPending: () => false, advance: (s) => s, show() {}, rollout() {} },
    presentation: {
      captureSoloPose: () => advanceTankPresentationPose(tracker, player.state),
      update(_dt, alpha) {
        const pose = sampleTankPresentationPose(tracker, player.state, alpha).pos.clone();
        // the settled stretch of the drive (its speed steady, before any hill or hull changes it)
        if (lastDrawn && game.timeS > 6 && game.timeS < 7) { drawn.push(pose.distanceTo(lastDrawn)); raw.push(player.state.pos.distanceTo(lastRaw)); }
        lastDrawn = pose;
        lastRaw = player.state.pos.clone();
      },
      updateResult() {},
    },
    getRigMode: () => 'ARCADE',
    stepSimulation() {
      simStep(game, bus, world, null, collider);
      if (++steps % CHECK_EVERY === 0) digests.push(replayStateDigest(game));
    },
    emitPause() {},
  });
  let frames = 0;
  for (; frames < SECONDS * rate; frames++) owner.advance(1 / rate, 1 / rate, (frames + 1) * 1000 / rate, false);
  world.release?.();
  return { steps, frames, shots, digests, drawn, raw };
}

/** From a key press to the drawn hull: the frame owner and the drawn pose, a hull that moves with the held key. */
async function inputDelay() {
  const { createBattleFrameRuntime } = await import('./battleFrameRuntime.ts');
  const { createTankPresentationPose, advanceTankPresentationPose, sampleTankPresentationPose } = await import('./presentationPose.ts');
  const SPEED_M = 0.1; // a step's travel with the key held
  const measure = (rate, pressMs, phaseMs) => {
    const state = { pos: { x: 0, y: 0, z: 0 } }, input = { throttle: 0 }, game = { phase: 'battle', preBattleS: 0, result: null, player: { input, combat: {} } };
    const tracker = createTankPresentationPose(state);
    let now = 0, first = null, half = null, whole = null;
    const owner = createBattleFrameRuntime({
      game, settings: { isOpen: () => false }, killcam: { isActive: () => false },
      input: { camera: {}, dispose() {}, poll() { input.throttle = now >= pressMs ? 1 : 0; } },
      network: { isActive: () => false, pump() {} },
      countdown: { isWarmPending: () => false, advance: (s) => s, show() {}, rollout() {} },
      presentation: {
        captureSoloPose: () => advanceTankPresentationPose(tracker, state),
        update(_dt, alpha) {
          const x = sampleTankPresentationPose(tracker, state, alpha).pos.x;
          if (first === null && x > SPEED_M * 0.05) first = now - pressMs;
          if (half === null && x > SPEED_M * 0.5) half = now - pressMs;
          if (whole === null && x > SPEED_M * 0.999) whole = now - pressMs;
        },
        updateResult() {},
      },
      getRigMode: () => 'ARCADE', stepSimulation() { state.pos.x += input.throttle * SPEED_M; }, emitPause() {},
    });
    // where the screen's refreshes fall between two steps is chance: every phase is measured
    owner.advance(phaseMs / 1000, phaseMs / 1000, 0, false);
    for (let i = 1; whole === null; i++) { const dt = 1000 / rate; now = i * dt; owner.advance(dt / 1000, dt / 1000, now, false); }
    return [first, half, whole];
  };
  const rows = RATES.map((rate) => {
    const seen = [];
    for (let phase = 0.21; phase < 16.6; phase += 0.43) for (let press = 200; press < 234; press += 0.37) seen.push(measure(rate, press, phase));
    const mean = (i) => seen.reduce((sum, row) => sum + row[i], 0) / seen.length;
    return { rate, first: mean(0), half: mean(1), whole: mean(2), worst: Math.max(...seen.map((row) => row[2])) };
  });
  const [at60, ...faster] = rows;
  for (const row of faster) {
    for (const mark of ['first', 'half', 'whole']) {
      assert.ok(row[mark] <= at60[mark] + 1, `${row.rate}: ${mark} no later than at 60 (${row[mark].toFixed(1)} ms, ${at60[mark].toFixed(1)} ms)`);
    }
    assert.ok(row.worst <= at60.worst + 5, `${row.rate}: the worst press within 5 ms of 60's, far under a step`);
  }
  console.log(`key press to drawn hull (mean ms: movement begins, half a step, a whole step, the worst whole step): ${rows.map((r) => `${r.rate}: ${r.first.toFixed(1)}, ${r.half.toFixed(1)}, ${r.whole.toFixed(1)}, ${r.worst.toFixed(1)}`).join('; ')}`);
}
