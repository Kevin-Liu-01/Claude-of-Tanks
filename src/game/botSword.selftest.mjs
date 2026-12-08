// botSword.selftest — the bot's melee layer in Sword Tanks (sword-tanks-281; game/botSword.ts), on planted hulls:
//   - the swing: inside reach the aim is thrown swingDeg past the target, one way then the other each half period, so a
//     turret chasing it crosses the target; outside reach the aim is the target (no stroke wasted); the phase is a
//     function of the clock and the bot's id only (a migrated brain swings as the old host's did);
//   - the lunge: lined up on the bow at lunge range with the blade forward; never off the bow, too near, too far or with
//     the blade turned aside;
//   - the guard: a hard bot lays its blade across an enemy blade sweeping toward it; a normal bot does not; a blade
//     sweeping away is no threat;
//   - the drive: onto the target's flank turned toward its stern, at a pace the hull can turn at close in.
// Whole matches: server/swordBots.selftest.mjs.
import assert from 'node:assert/strict';
import { Vector3 } from 'three';
import { BOT_SWORD, swingPhase, swordAim, swordDrive, swordLungeDue } from './botSword.ts';

const hull = (id, x, z, yaw, extra = {}) => ({ id, state: { pos: new Vector3(x, 0, z), yaw, turretYaw: 0, turretYawRate: 0, speed: 0, ...extra } });
const bearing = (from, to) => Math.atan2(to.x - from.x, to.z - from.z);
const deg = (r) => r * 180 / Math.PI;
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

// ---- the swing --------------------------------------------------------------------------------------------------------
{
  const self = hull('bot-3', 0, 0, 0), target = hull('enemy', 0, 8, Math.PI / 2);
  const aim = new Vector3();
  const period = BOT_SWORD.swingPeriodS; // skill 1
  const sides = new Set();
  for (let k = 0; k < 8; k++) {
    const t = k * period / 8;
    assert.equal(swordAim(self, target, t, 1, aim, 0), 'swing', 'inside reach the blade swings');
    const off = deg(wrap(bearing(self.state.pos, aim) - bearing(self.state.pos, target.state.pos)));
    assert.ok(Math.abs(Math.abs(off) - BOT_SWORD.swingDeg) < 1e-6, `the aim is thrown ${BOT_SWORD.swingDeg}° past the target (${off.toFixed(2)})`);
    sides.add(Math.sign(off));
  }
  assert.deepEqual([...sides].sort(), [-1, 1], 'one way, then the other, within a period');
  // a turret chasing the aim at the blade's rate crosses the target's bearing each half period
  let yaw = 0, crossings = 0, prev = null;
  for (let t = 0; t < 4 * period; t += 1 / 60) {
    swordAim(self, target, t, 1, aim, 0);
    const want = wrap(bearing(self.state.pos, aim));
    yaw += Math.max(-Math.PI / 60, Math.min(Math.PI / 60, wrap(want - yaw)));
    const side = Math.sign(wrap(yaw - bearing(self.state.pos, target.state.pos)));
    if (prev !== null && side !== prev) crossings++;
    prev = side;
  }
  assert.ok(crossings >= 7, `the chasing blade crosses the target about twice a period (${crossings} in 4 periods)`);
  // the same clock and id lay the same aim (stateless: nothing for a migration to carry)
  const a1 = new Vector3(), a2 = new Vector3();
  swordAim(self, target, 3.21, 0.6, a1, 0); swordAim(hull('bot-3', 0, 0, 0), target, 3.21, 0.6, a2, 0);
  assert.deepEqual(a1.toArray(), a2.toArray(), 'the swing is the clock\'s and the id\'s');
  assert.notEqual(swingPhase('bot-3'), swingPhase('bot-4'), 'two bots do not swing in step');
  // outside reach: the target itself
  const far = hull('enemy', 0, 40, 0);
  assert.equal(swordAim(self, far, 1, 1, aim, 2), 'track', 'outside reach the blade tracks');
  assert.deepEqual([aim.x, aim.y, aim.z], [0, 2 + BOT_SWORD.strikeHeightM, 40], 'at the target, at hull height');
}

// ---- the lunge --------------------------------------------------------------------------------------------------------
{
  const due = (z, yaw, turretYaw, speed = 8) => swordLungeDue(hull('a', 0, 0, yaw, { turretYaw, speed }), hull('b', 0, z, 0));
  assert.equal(due(12, 0, 0), true, 'lined up at lunge range, the blade forward: lunge');
  assert.equal(due(12, 0.5, 0), false, 'off the bow: no lunge');
  assert.equal(due(12, 0, 1), false, 'the blade turned aside: no lunge (a lunge without the blade forward is a ram)');
  assert.equal(due(5, 0, 0), false, 'too near: no lunge');
  assert.equal(due(BOT_SWORD.lungeMaxM + 2, 0, 0), false, 'too far: no lunge (it rams short of a swing)');
  assert.equal(due(12, 0, 0, 0.5), false, 'standing: no lunge');
}

// ---- the guard --------------------------------------------------------------------------------------------------------
{
  // the enemy 8 m ahead facing -Z (toward the bot), its blade 30° off the line to the bot and sweeping toward it
  const self = hull('bot-1', 0, 0, 0);
  const sweeping = (rate) => hull('enemy', 0, 8, Math.PI, { turretYaw: -0.5, turretYawRate: rate });
  const aim = new Vector3();
  const toward = Math.sign(wrap(bearing(new Vector3(0, 0, 8), self.state.pos) - (Math.PI - 0.5)));
  assert.equal(swordAim(self, sweeping(2 * toward), 0.3, 1, aim, 0), 'guard', 'a hard bot guards a blade sweeping in');
  const enemy = sweeping(0);
  const mid = new Vector3(Math.sin(Math.PI - 0.5) * BOT_SWORD.guardAlongM, BOT_SWORD.guardHeightM, 8 + Math.cos(Math.PI - 0.5) * BOT_SWORD.guardAlongM);
  assert.ok(aim.distanceTo(mid) < 1e-9 && enemy, 'laid across the middle of the enemy blade');
  assert.notEqual(swordAim(self, sweeping(2 * toward), 0.3, 0.56, aim, 0), 'guard', 'a normal bot does not guard');
  assert.notEqual(swordAim(self, sweeping(-2 * toward), 0.3, 1, aim, 0), 'guard', 'a blade sweeping away is no threat');
}

// ---- the drive --------------------------------------------------------------------------------------------------------
{
  // the target 30 m ahead, facing +X: the flank point is on the bot's side (-Z of it) turned toward its stern (-X)
  const self = hull('a', 0, 0, 0, { speed: 10 }), target = hull('b', 0, 30, Math.PI / 2);
  const out = { throttle: 0, steer: 0, brake: false };
  swordDrive(self, target, out);
  // the flank point stands at -X (the stern side) of the line to it: a falling yaw turns the bow toward -X
  assert.ok(out.steer < 0, `it steers toward the stern side (${out.steer.toFixed(2)})`);
  assert.equal(out.throttle, 1, 'far off it runs in');
  // close in and fast: it slows to a pace it can turn round at
  const close = hull('a', 0, 24, 0, { speed: 20 });
  swordDrive(close, target, out);
  assert.equal(out.throttle, 0, 'close in at 20 m/s it comes off the throttle');
  assert.equal(out.brake, true, 'and brakes');
}
console.log('botSword.selftest: the swing crosses the target each half period, the lunge only lined up with the blade forward, the guard a hard bot\'s, the drive onto the stern quarter');
