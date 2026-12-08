// turboBallSweep.test-support — the Turbo Ball receipts' runs, judged over several starts (bot-leap-drive-282, Main's
// registration of 2026-12-03). Copyright (c) 2026 Kevin B. Liu.
//
// The receipts' old "a goal on one of four seeds" judged a pair on one or a few chaotic runs, flipped by any change to a bot
// (about 10 of 330 runs per change, bot-leap-drive-282's sweep). The match seed moves only the long runs: one that scores
// inside about 30 s plays alike on every seed, one that runs longer can go either way (desert->bravo from 60 m scores on
// seed 6767 and not on 6768). The receipts now play each pair from several starts (the ball 50-70 m before the goal) on
// two seeds (SWEEP_SEEDS) and judge a change by
// the runs whose outcome left its pin: a one-sided sign test of losses against gains (signTestP), a fleet band set from
// the pinned rate alone (fleetBand), and per-pair counts. Pins are each receipt's own run on its own commit, written
// only by an explicit --write (Main's OK); no candidate is ever run to set one.
//
// The runs fan out over WORKERS child processes (this file with --worker): a run builds its own match and world, and its
// outcome does not depend on the runs before it in the process (330 runs over four workers played as one process did).
// Production anatomy: each worker awaits ensureAuthorityFleet() before its first run.
import { spawn } from 'node:child_process';
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { placeTurboBallRun } from './turboBallRun.test-support.mjs';

/** The starts every pair is played from: the ball this many metres before the goal. */
export const SWEEP_FROM_M = Object.freeze([50, 55, 60, 65, 70]);
/** The seeds every start is played on (Main's ruling of 2026-12-03: the seed moves the long runs). */
export const SWEEP_SEEDS = Object.freeze([6767, 2]);
/** The seed a run key leaves unnamed. */
export const SWEEP_SEED = SWEEP_SEEDS[0];
/** The sign test's level, fixed before measuring (Main's registration): a red at it is a judgement for Main, not proof. */
export const SIGN_TEST_ALPHA = 0.05;
const WORKERS = 4;
/** A goal within this many ticks (2 s) of the first boosted landing is the leap's (botTurboSpin P1). */
export const LEAP_GOAL_TICKS = 120;
/** The world 277 committed on the moon, the commons back on both lanes (botObjectives O5's reverted control). */
const MOON_REVERTED_AT = '1e7afa12dc';

/** One run's key: `map->team@fromM` (plus the mode when it is not the plain run). */
export const runKey = (spec) => `${spec.mapId}->${spec.goalTeam}@${spec.fromM}${spec.mode && spec.mode !== 'plain' ? `:${spec.mode}` : ''}`
  + (spec.world && spec.world !== 'live' ? `:${spec.world}` : '') + (spec.seed != null && spec.seed !== SWEEP_SEED ? `:seed${spec.seed}` : '');

/** P(X >= losses) for X ~ Binomial(losses + gains, 1/2): the one-sided sign test of more losses than gains. */
export function signTestP(losses, gains) {
  const n = losses + gains;
  if (n === 0 || losses === 0) return 1;
  let p = 0, c = 1;
  for (let k = 0; k <= n; k++) {
    if (k >= losses) p += c;
    c = c * (n - k) / (k + 1);
  }
  return p / 2 ** n;
}

/** The fleet's floor: the pinned goals less two binomial standard deviations at the pinned rate (base alone sets it). */
export function fleetBand(pinnedGoals, runs) {
  const p = pinnedGoals / runs;
  return Math.floor(pinnedGoals - 2 * Math.sqrt(runs * p * (1 - p)));
}

/** The runs whose outcome left its pin: `losses` (pinned true, now false) and `gains`, and the sign test's p. */
export function comparePins(pinned, now) {
  const losses = [], gains = [];
  for (const [key, was] of Object.entries(pinned)) {
    if (!(key in now)) throw new Error(`pinned run ${key} was not played`);
    if (was && !now[key]) losses.push(key);
    if (!was && now[key]) gains.push(key);
  }
  for (const key of Object.keys(now)) if (!(key in pinned)) throw new Error(`run ${key} has no pin (--write records it, with Main's OK)`);
  return { losses, gains, p: signTestP(losses.length, gains.length) };
}

/** Every pair's runs: each start on each seed (`extra` merged into each spec). */
export const sweepSpecs = (pairs, extra = {}) => pairs.flatMap(({ mapId, goalTeam }) =>
  SWEEP_SEEDS.flatMap((seed) => SWEEP_FROM_M.map((fromM) => ({ mapId, goalTeam, fromM, seed, ...extra }))));

/** The failure text a sign-test red carries (Main's registration): the runs that moved and what the red is. */
export function signTestRed(what, { losses, gains, p }) {
  return `${what}: ${losses.length} runs lost against ${gains.length} gained since the pin (one-sided sign test p=${p.toFixed(4)} < ${SIGN_TEST_ALPHA}). `
    + `A sign-test red is a judgement for Main, not proof (at ${SIGN_TEST_ALPHA} about 1 in 20 neutral bot changes reds). `
    + `Lost: ${losses.join(', ') || 'none'}. Gained: ${gains.join(', ') || 'none'}.`;
}

/** A receipt's pins (`file` beside it): read, or written from `outcomes` under --write. */
export function pinsFor(fileUrl, outcomes, meta) {
  if (process.argv.includes('--write')) {
    const commit = execFileSync('git', ['rev-parse', '--short=10', 'HEAD'], { cwd: fileURLToPath(new URL('..', import.meta.url)), encoding: 'utf8' }).trim();
    writeFileSync(fileUrl, `${JSON.stringify({ ...meta, pinnedAt: commit, ...outcomes }, null, 1)}\n`);
    console.log(`pins written: ${fileURLToPath(fileUrl)} (from ${commit}'s own run)`);
  }
  return JSON.parse(readFileSync(fileUrl, 'utf8'));
}

/** Plays `specs` over the workers; the results keyed by runKey, in the specs' order. */
export async function sweep(specs) {
  const groups = Array.from({ length: Math.min(WORKERS, specs.length) }, () => []);
  specs.forEach((spec, i) => groups[i % groups.length].push(spec));
  const results = await Promise.all(groups.map((group) => new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [fileURLToPath(import.meta.url), '--worker'], { stdio: ['pipe', 'pipe', 'inherit'] });
    let out = '';
    child.stdout.on('data', (chunk) => { out += chunk; });
    child.on('error', reject);
    child.on('close', (code) => {
      if (code !== 0) { reject(new Error(`sweep worker exited ${code}`)); return; }
      resolve(out.split('\n').filter((line) => line.startsWith('{')).map((line) => JSON.parse(line)));
    });
    child.stdin.end(JSON.stringify(group));
  })));
  const byKey = new Map(results.flat().map((r) => [r.key, r]));
  return new Map(specs.map((spec) => [runKey(spec), byKey.get(runKey(spec))]));
}

// ---- the worker: plays its specs in order, one JSON line each
let lib = null;
async function load() {
  if (lib) return lib;
  const { ensureAuthorityFleet } = await import('../src/vehicles/authorityFleet.ts');
  await ensureAuthorityFleet();
  const [{ createAuthoritativeMatch }, { SIM_DT, tankAirborne }, { createDedicatedWorldCollision }, { PLAYER_ACTION_BITS },
    { BOOST_NOZZLES }, { decodeCollisionManifest }, { createHeadlessCollisionWorld }, { createHeightField }, { getMapConfig }] = await Promise.all([
    import('../src/sim/authoritativeMatch.ts'), import('../src/sim/movement.ts'), import('./dedicatedWorldCollision.ts'),
    import('../src/sim/playerActions.ts'), import('../src/sim/hullFlight.ts'), import('./collisionManifestCodec.ts'),
    import('../src/world/headlessCollisionWorld.ts'), import('../src/world/terrain.ts'), import('../src/world/maps/index.ts')]);
  lib = { createAuthoritativeMatch, SIM_DT, tankAirborne, createDedicatedWorldCollision, PLAYER_ACTION_BITS, BOOST_NOZZLES,
    decodeCollisionManifest, createHeadlessCollisionWorld, createHeightField, getMapConfig };
  return lib;
}
function worldFor(L, spec) {
  if (!spec.world || spec.world === 'live') return L.createDedicatedWorldCollision(spec.mapId);
  if (spec.world !== `moon@${MOON_REVERTED_AT}` || spec.mapId !== 'moon') throw new Error(`no world ${spec.world} for ${spec.mapId}`);
  const manifest = L.decodeCollisionManifest(JSON.parse(execFileSync('git', ['show', `${MOON_REVERTED_AT}:server/world-collision-manifests/moon.json`],
    { cwd: fileURLToPath(new URL('..', import.meta.url)), encoding: 'utf8', maxBuffer: 1 << 28 })));
  return L.createHeadlessCollisionWorld({ mapId: 'moon', heightField: L.createHeightField(1337, L.getMapConfig('moon')), manifest });
}
/** The control's bot (botTurboSpin): each in-flight TURBO its brain presses fires the belly (AIR_SPIN) instead. */
function asBellyBot(L, entity) {
  const ctl = entity.aiCtl;
  if (!ctl || ctl.__belly) return;
  const update = ctl.update.bind(ctl), { TURBO, AIR_SPIN } = L.PLAYER_ACTION_BITS;
  ctl.update = (dt, timeS) => {
    update(dt, timeS);
    const bits = entity.input.actionBits | 0;
    if ((bits & TURBO) && L.tankAirborne(entity.state)) entity.input.actionBits = (bits & ~TURBO) | AIR_SPIN;
  };
  ctl.__belly = true;
}
/**
 * One run: the ball `fromM` before `goalTeam`'s goal, the runner behind it where turboBallRun.test-support.mjs places it,
 * a passive opponent aside, no ammunition, `capS` seconds. `mode` 'butt' and 'belly' watch the runner's boosted landings
 * (the butt's Turbo burn, or the control's belly boost): the first one's tick, how many, how many stood overturned 1 s on,
 * and whether the goal came within LEAP_GOAL_TICKS of the first (`leap`); a belly run ends once that window has passed.
 * `plantOverturn` is the planted control for botTurboSpin's T3' (integ's plantOverturn for the 5% judge it replaced): every
 * boosted landing is counted overturned at touchdown instead of looked at 1 s on. It changes the count, never the run.
 */
export function playRun(L, spec) {
  const { mapId, goalTeam, fromM, seed = SWEEP_SEED, capS = 120, mode = 'plain', plantOverturn = false } = spec;
  const world = worldFor(L, spec);
  const match = L.createAuthoritativeMatch({
    mapId, gameMode: 'turbo_ball', seed, countdownS: 0, worldCollision: world,
    players: [{ id: 'runner', specId: 'm551_sheridan', team: goalTeam === 'bravo' ? 'alpha' : 'bravo', bot: true }, { id: 'opponent', specId: 't90am', team: goalTeam }],
  });
  match.onMatchReady();
  for (const entity of match.entities) entity.combat.ammo.fill(0);
  const spot = placeTurboBallRun(match, world, goalTeam, fromM);
  const bot = match.entityById.get('runner'), inputs = new Map();
  let scoredAt = -1, flying = false, firstLanding = -1, landings = 0, overturned = 0, looked = 0, lookAt = -1;
  for (let tick = 0; tick < capS * 60 && scoredAt < 0; tick++) {
    if (mode === 'belly' && firstLanding >= 0 && tick > firstLanding + LEAP_GOAL_TICKS) break;
    if (mode === 'belly') asBellyBot(L, bot);
    match.step({ dt: L.SIM_DT, inputs });
    if (flying && !L.tankAirborne(bot.state)) {
      flying = false; landings++;
      if (plantOverturn) overturned++;
      else lookAt = tick + 60;
      if (firstLanding < 0) firstLanding = tick;
    }
    if (tick === lookAt) { looked++; if (bot.state.overturned === true) overturned++; }
    if (tick % 15 !== 0) continue;
    for (const ev of match.snapshot({ tick, serverTimeMs: tick * 1000 / 60 }).events) {
      if (ev.type === 'mode_goal_scored') scoredAt = tick;
      if (mode === 'butt' && ev.type === 'tank_turbo' && ev.id === 'runner' && ev.nozzle === L.BOOST_NOZZLES.FORWARD) flying = true;
      if (mode === 'belly' && ev.type === 'tank_air_spin' && ev.id === 'runner') flying = true;
    }
    match.afterSnapshotBroadcast();
  }
  return {
    key: runKey(spec), scored: scoredAt >= 0, scoredS: scoredAt >= 0 ? scoredAt / 60 : null,
    leap: scoredAt >= 0 && firstLanding >= 0 && scoredAt - firstLanding <= LEAP_GOAL_TICKS, landed: firstLanding >= 0,
    landings, overturned, looked, behindM: spot.behindM, clear: spot.clear, blocked: spot.blocked.map((b) => ({ behindM: b.behindM, blocker: b.blocker })),
  };
}

if (process.argv[1] === fileURLToPath(import.meta.url) && process.argv.includes('--worker')) {
  let input = '';
  for await (const chunk of process.stdin) input += chunk;
  const L = await load();
  for (const spec of JSON.parse(input)) process.stdout.write(`${JSON.stringify(playRun(L, spec))}\n`);
}
