// seat-search-279 (282): the seat fitter reads the gun and a hull gun's mount by their hit shapes, grown by
// CREW_MODULE_KEEP_M (tools/crew-seat-obstacle-shapes.mjs shapeChord): a body point at (x, z) must lie outside each one's vertical
// chord. The chord is checked against a direct point test on 3000 seeded shapes (capsules, vertical capsules, points;
// ellipsoids; elliptic cylinders standing and lying along x and z), every 3 mm down a line through each, 4 mm of slack at
// the chord's ends. The reverted control: a chord that drops the pad (the old 0-margin cut) is caught.
// (282) The depth floor the fit's branch and bound reads (depthFloor) never exceeds the depth's least over the interval
// (sampled every 0.5 mm) and is within a step of it, on 2000 seeded chord sets; its control, the sampled least without
// the half-step allowance, overshoots somewhere.
import assert from 'node:assert/strict';
import { CREW_MODULE_KEEP_M, pointInShape } from './crew-seat-fit.mjs';
import { DEPTH_STEP_M, depthAt, depthFloor, shapeChord } from './crew-seat-obstacle-shapes.mjs';

const insideCylinder = (shape, p, pad) => {
  const radial = [0, 1, 2].filter((k) => k !== shape.axis);
  if (Math.abs(p[shape.axis] - shape.center[shape.axis]) > shape.halfLength + pad) return false;
  return radial.reduce((sum, k, i) => sum + ((p[k] - shape.center[k]) / (shape.radii[i] + pad)) ** 2, 0) <= 1;
};
const inside = (shape, p, pad) => (shape.kind === 'ellipticCylinder' ? insideCylinder(shape, p, pad) : pointInShape(shape, p, pad));

function mismatches(chordOf) {
  let seed = 7;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
  let bad = 0, samples = 0;
  for (let n = 0; n < 3000; n++) {
    const kind = ['capsule', 'ellipsoid', 'ellipticCylinder'][n % 3];
    const c = [rnd() - 0.5, rnd() - 0.5, rnd() - 0.5];
    const shape = kind === 'capsule' ? { kind, a: c, b: c.map((v) => v + (rnd() - 0.5) * (n % 9 === 0 ? 0 : 1)), radius: 0.05 + rnd() * 0.2 }
      : kind === 'ellipsoid' ? { kind, center: c, radii: [0.05 + rnd() * 0.3, 0.05 + rnd() * 0.3, 0.05 + rnd() * 0.3] }
        : { kind, center: c, axis: n % 4 === 0 ? 1 : (n % 2 ? 0 : 2), halfLength: 0.05 + rnd() * 0.3, radii: [0.05 + rnd() * 0.3, 0.05 + rnd() * 0.3] };
    if (kind === 'capsule' && n % 7 === 0) shape.b = [shape.a[0], shape.a[1] + 0.4, shape.a[2]];
    const x = c[0] + (rnd() - 0.5) * 0.8, z = c[2] + (rnd() - 0.5) * 0.8;
    const chord = chordOf(shape, x, z);
    for (let y = -1.5; y <= 1.5; y += 0.003) {
      const p = [x, y, z];
      const held = !!chord && y >= chord[0] - 1e-9 && y <= chord[1] + 1e-9;
      samples++;
      if (inside(shape, p, CREW_MODULE_KEEP_M) !== held && !(chord && Math.min(Math.abs(y - chord[0]), Math.abs(y - chord[1])) < 0.004)) bad++;
    }
  }
  return { bad, samples };
}

const { bad, samples } = mismatches((shape, x, z) => shapeChord(shape, x, z, CREW_MODULE_KEEP_M));
assert.equal(bad, 0, `the chord disagrees with the point test at ${bad} of ${samples} samples`);
const reverted = mismatches((shape, x, z) => shapeChord(shape, x, z, 0));
assert.ok(reverted.bad > 1000, `the reverted control (no pad) is caught (${reverted.bad} disagreements)`);
assert.throws(() => shapeChord({ kind: 'box' }, 0, 0), /no chord/, 'an unknown hit shape kind throws');
function floorChecks(floorOf) {
  let seed = 11;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
  let over = 0, loose = 0;
  for (let n = 0; n < 2000; n++) {
    const chords = Array.from({ length: 1 + Math.floor(rnd() * 20) }, () => { const a = rnd() * 2 - 1; return [a, a + rnd() * 0.6]; });
    const lo = rnd() * 2 - 1.2, hi = lo + rnd() * 0.8;
    let least = Infinity;
    for (let y = lo; y <= hi + 1e-12; y += 0.0005) least = Math.min(least, depthAt(chords, Math.min(y, hi)));
    least = Math.min(least, depthAt(chords, hi));
    const floor = floorOf(chords, lo, hi);
    if (floor > least + 1e-9) over++;
    if (least - floor > DEPTH_STEP_M + 1e-9) loose++;
  }
  return { over, loose };
}
const floors = floorChecks(depthFloor);
assert.deepEqual(floors, { over: 0, loose: 0 }, 'the depth floor is a lower bound within a step of the least depth');
const naive = floorChecks((chords, lo, hi) => depthFloor(chords, lo, hi) + (depthFloor(chords, lo, hi) > 0 ? DEPTH_STEP_M / 2 : 0));
assert.ok(naive.over > 0, `the control (no half-step allowance) overshoots the least depth (${naive.over} of 2000)`);
console.log(`crew-seat-chord: ${samples} samples on 3000 shapes agree with the point test at ${CREW_MODULE_KEEP_M} m; the unpadded control disagrees at ${reverted.bad}; the depth floor holds on 2000 chord sets (its control overshoots at ${naive.over}) PASS`);
