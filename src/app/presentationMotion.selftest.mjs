// What is drawn between two simulation steps besides the hulls (fps-292, presentationMotion.ts): rounds, the mode's moving
// objects, the player's own aircraft and the battle clock. The simulation's own objects are frozen here: a write throws.
import assert from 'node:assert/strict';
import { Vector3 } from 'three';
import { createPresentationMotion, createSoloPoses } from './presentationMotion.ts';

const near = (a, b, tolerance, message) => assert.ok(Math.abs(a - b) <= tolerance, `${message}: ${a} against ${b}`);
const freeze = (value) => { for (const v of Object.values(value)) if (v && typeof v === 'object') Object.freeze(v); return Object.freeze(value); };
const STEP = 1 / 60;

// ---- a round at 120 frames a second: from its muzzle, evenly, never past where the step put it
{
  const motion = createPresentationMotion();
  const muzzle = 3, speed = 1665;
  const at = (step) => freeze({ id: 7, pos: new Vector3(0, 2, muzzle + speed * STEP * step), prevPos: new Vector3(0, 2, muzzle + speed * STEP * (step - 1)),
    vel: new Vector3(0, 0, speed), ageS: STEP * step, distM: speed * STEP * step, spec: { guided: false }, dead: false });
  const drawn = [], raw = [];
  const live = at(1);
  // a 120 Hz screen: alpha 0 and 0.5 of each step
  for (let step = 1; step <= 20; step++) {
    const round = step === 1 ? live : at(step);
    for (const alpha of [0, 0.5]) {
      const [out] = motion.rounds([round], alpha);
      assert.notEqual(out, round, 'a copy is drawn');
      assert.equal(out.id, 7);
      assert.equal(out.vel, round.vel, 'its velocity is its own');
      near(out.distM, out.pos.z - muzzle, 1e-6, 'its flight so far is the drawn one');
      near(out.ageS, STEP * (step - 1 + alpha), 1e-9, 'and its age');
      assert.ok(out.pos.z <= round.pos.z, 'never ahead of the simulation');
      drawn.push(out.pos.z);
      raw.push(round.pos.z);
    }
  }
  assert.equal(drawn[0], muzzle, 'the first picture is at the muzzle');
  const moves = drawn.slice(1).map((z, i) => z - drawn[i]);
  for (const move of moves) near(move, speed / 120, 1e-6, 'every picture moves it by the same');
  assert.equal(raw.slice(1).filter((z, i) => z === raw[i]).length, 20, 'the control: drawn from the raw step, half the pictures repeat');
  assert.deepEqual(motion.rounds([live], 1), [live], 'a network round and a replay draw the live round itself');
  assert.equal(motion.rounds([live], 1)[0], live);
  assert.deepEqual(motion.rounds([], 0.5), []);
}

// ---- two rounds: each keeps its own fields when the one before it in the list ends
{
  const motion = createPresentationMotion();
  const rocket = freeze({ id: 1, pos: new Vector3(1, 0, 0), prevPos: new Vector3(), rocket: { stage: 1 }, strikeId: 'x' });
  const shell = freeze({ id: 2, pos: new Vector3(2, 0, 0), prevPos: new Vector3() });
  motion.rounds([rocket, shell], 0.5);
  const [left] = motion.rounds([shell], 0.5);
  assert.equal(left.id, 2);
  assert.ok(!('rocket' in left) && !('strikeId' in left), 'no mark of the round that ended');
  assert.equal(left.pos.x, 1);
  assert.equal(motion.rounds([shell], 0.5)[0], left, 'the same copy each frame');
}

// ---- the mode's objects: a rolling ball between its last two steps, a placement not drawn across
const mode = (x, extra = {}) => freeze({ ball: freeze({ x, y: 1, z: 0 }), flags: [], pickups: [], ...extra });
{
  const motion = createPresentationMotion();
  motion.step(mode(0));
  const next = mode(0.5);
  motion.step(next);
  assert.equal(motion.mode(next, 0, STEP, false).ball.x, 0);
  assert.equal(motion.mode(next, 0.5, STEP, false).ball.x, 0.25);
  assert.equal(motion.mode(next, 1, STEP, false), next, 'at the step the state itself');
  const spot = mode(40);
  motion.step(spot);
  assert.equal(motion.mode(spot, 0.1, STEP, false).ball.x, 40, 'a ball put back on its spot is there at once');
  motion.reset();
  assert.equal(motion.mode(next, 0.5, STEP, false).ball.x, 0.5, 'a new battle draws nothing of the last one');
  assert.equal(motion.mode(null, 0.5, STEP, false), null);
  // a field the next state no longer carries is gone from what is drawn
  motion.step(mode(0, { boss: { id: 'x' } }));
  const bare = mode(0.1);
  assert.ok('boss' in motion.mode(mode(0, { boss: { id: 'x' } }), 0.5, STEP, false));
  motion.step(bare);
  assert.ok(!('boss' in motion.mode(bare, 0.5, STEP, false)));
}

// ---- the mode's objects over the network: a server's snapshots at 20 a second drawn as even motion at 120 frames
{
  const motion = createPresentationMotion();
  const xs = [];
  let state = null;
  for (let frame = 0; frame < 240; frame++) {
    if (frame % 6 === 0) state = mode(frame / 6 * 0.5);
    xs.push(motion.mode(state, 1, 1 / 120, true).ball.x);
  }
  const moves = xs.slice(1).map((x, i) => x - xs[i]).slice(60);
  for (const move of moves) near(move, 0.5 / 6, 0.02, 'even motion between snapshots');
  assert.ok(xs.every((x, frame) => x <= Math.floor(frame / 6) * 0.5 + 1e-9), 'never ahead of the server');
}

// ---- the player's own aircraft: its lens rides the drawn moment, and the flight's state is never written
{
  const motion = createPresentationMotion();
  const live = { kind: 'drone', active: true, launching: false, x: 0, y: 30, z: 0, yaw: Math.PI - 0.01, pitch: 0, batteryS: 20, cooldownS: 0 };
  motion.step(null, live);
  Object.assign(live, { x: 0.4, yaw: -Math.PI + 0.01, batteryS: 20 - STEP });
  motion.step(null, live);
  const held = { ...live };
  const half = motion.aerial(live, 0.5);
  near(half.x, 0.2, 1e-9, 'half way');
  near(Math.cos(half.yaw), -1, 1e-6, 'the short way round');
  assert.ok(half.active && half.kind === 'drone');
  assert.deepEqual(live, held);
  assert.equal(motion.aerial(live, 1), live);
  assert.equal(motion.aerial(null, 0.5), null);
  live.active = false;
  assert.equal(motion.aerial(live, 0.5), live, 'on the ground the flight itself');
}

// ---- the clock
{
  const motion = createPresentationMotion();
  near(motion.timeS(10, 0.25), 10 - 0.75 * STEP, 1e-12, 'the drawn moment');
  near(motion.drawnTimeS, 10 - 0.75 * STEP, 1e-12, 'kept for the panes');
  assert.equal(motion.timeS(10, 1), 10);
}
// ---- a solo step is taken as one, hulls first, and a new battle restarts all of it
{
  const calls = [];
  const aerial = { active: true };
  let game = { matchModeState: mode(0), player: { aerial } };
  const motion = { step: (state, air) => calls.push(['step', state, air]), reset: () => calls.push(['reset']) };
  const poses = createSoloPoses(motion, { captureSoloPoses: () => calls.push(['hulls']), resetSoloPoses: () => calls.push(['hulls reset']) }, () => game);
  poses.capture();
  assert.deepEqual(calls.splice(0), [['hulls'], ['step', game.matchModeState, aerial]]);
  game = { matchModeState: null, player: null };
  poses.capture();
  assert.deepEqual(calls.splice(0), [['hulls'], ['step', null, undefined]], 'no mode and no player yet');
  poses.reset();
  assert.deepEqual(calls, [['hulls reset'], ['reset']]);
}

console.log('presentationMotion: rounds, mode objects, the aircraft and the clock are drawn between steps, the simulation unwritten');
