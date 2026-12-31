// The chase camera's first look (couch-panes-272): 10 degrees under the hull's own pitch, so a spawn on a slope opens
// with the sight up the slope (inside the gun's depression), not on the ground in front of a nose-up hull.
import assert from 'node:assert/strict';
import { chaseStartPitch } from './chaseStart.ts';

const DEG = Math.PI / 180;
const close = (a, b) => Math.abs(a - b) < 1e-12;
assert.ok(close(chaseStartPitch(0), -10 * DEG), 'level ground: the old start, 10 degrees down');
assert.ok(close(chaseStartPitch(8 * DEG), -2 * DEG), 'nose up 8 degrees: the look follows the slope up');
assert.ok(close(chaseStartPitch(-6 * DEG), -16 * DEG), 'nose down: under the hull as well');
assert.ok(close(chaseStartPitch(undefined), -10 * DEG), 'no pitch read: level');
assert.ok(close(chaseStartPitch(Number.NaN), -10 * DEG));
assert.ok(close(chaseStartPitch(80 * DEG), 30 * DEG), 'within the rig\'s range');
assert.ok(close(chaseStartPitch(-80 * DEG), -65 * DEG));
// and no deeper than the gun can follow: a shallow gun starts on a farther ground point
const look = (gunDepressionDeg) => -chaseStartPitch(0, { gunDepressionDeg }) / DEG;
assert.ok(Math.abs(look(10) - 8) < 1e-9, `a 10 degree gun: 8 degrees down, its depression less the margin (${look(10).toFixed(2)})`);
assert.ok(Math.abs(look(5) - 3) < 1e-9, `a 5 degree gun: 3 degrees down (${look(5).toFixed(2)})`);
assert.ok(Math.abs(look(14) - 10) < 1e-9, `a 14 degree gun: the 10 degree look (${look(14).toFixed(2)})`);
// a hull 8.3 degrees nose-up on a mound with a 9 degree gun: the look stays within the gun's reach under the hull
assert.ok(chaseStartPitch(8.3 * DEG, { gunDepressionDeg: 9 }) >= (8.3 - 7) * DEG - 1e-12, 'nose-up on a mound: never past the gun\'s depression under the hull');
assert.ok(look(3) < look(5) && look(5) < look(8), 'shallower guns look farther out');
assert.ok(close(chaseStartPitch(0, { gunDepressionDeg: 40 }), -10 * DEG), 'never deeper than 10 degrees');
assert.ok(chaseStartPitch(8 * DEG, { gunDepressionDeg: 5 }) > 2 * DEG, 'on a slope, under the hull\'s pitch');
assert.ok(close(chaseStartPitch(0, {}), -10 * DEG), 'no depression read: the 10 degree look');
for (const d of [3, 5, 6, 8, 10, 12]) {
  // the gun's need at the start look's ground point, from the muzzle: inside its depression less the margin
  const a = -chaseStartPitch(0, { gunDepressionDeg: d });
  const ground = 6 / Math.tan(a) - 20;
  const need = Math.atan(2.5 / ground) / DEG;
  assert.ok(need <= d - 1.99, `a ${d} degree gun reaches the start point (needs ${need.toFixed(2)})`);
}
// a gun its hull stops higher than its listed depression starts by that stop, the one the simulation holds it to
// (sim/gunPitchLimits.ts); one whose stop straight ahead is its listed depression starts as that depression does, to the
// bit, whatever stops it elsewhere round the hull
const hullStopped = { gunDepressionDeg: 9, gunPitchByYawDeg: [[0, -4.3], [49, -5.3], [180, 0.2]] };
const need = (spec) => Math.atan(2.5 / (6 / Math.tan(-chaseStartPitch(0, spec)) - 20)) / DEG;
assert.ok(need(hullStopped) <= 4.3, `a 9 degree gun its hull stops at 4.3 reaches the start point (needs ${need(hullStopped).toFixed(2)})`);
assert.ok(chaseStartPitch(9.4 * DEG, hullStopped) >= (9.4 - 4.3) * DEG, 'nose up: never past that stop under the hull');
assert.equal(chaseStartPitch(0, hullStopped), chaseStartPitch(0, { gunDepressionDeg: 4.3 }), 'as a gun listed at that stop');
assert.equal(chaseStartPitch(0.05, { gunDepressionDeg: 9, gunPitchByYawDeg: [[0, -9], [140, -9], [180, 1]] }),
  chaseStartPitch(0.05, { gunDepressionDeg: 9 }), 'stopped over the rear deck alone: the listed depression\'s start');
console.log('chaseStart.selftest: the first look is under the hull\'s pitch and within its gun\'s depression, within the rig\'s range PASS');
