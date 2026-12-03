import assert from 'node:assert/strict';
import { spawnBudgeted } from './receipt-child.mjs';

// Gun-collar axis receipt (object292-gun-center-280, Kevin 2026-11-30: "center the object 292s cannon on here, also the
// super black components there are out of place"; his markup: the Object 292's gunMountDark front face at gun z .6525,
// its centre 52 mm over the bore). The Object 292's cradle flange, recoil housing, clamp bands, dark lip, step and cone
// stood at hard-coded heights over the bore (+.012 to +.052 m since 67dcb69c5d) to hold their undersides over the deck;
// they are now built by onBore (profiles/object292X.ts), which takes no x or y, with radii that keep those undersides.
// Re-measured on the built tank: every round face the bore passes through is centred on it within 2 mm (R1), and every
// dark band, ring and lip sits on its neighbour with an even reveal of at least 1 mm all round (R2). The planted control
// lifts the gunMountDark meshes 4 mm, which must read as a ~4 mm offset and an uneven reveal; the reverted control (the
// base 56aeaffc64) read 52 mm on the lip, recorded in the lane's evidence.
const run = (...args) => spawnBudgeted(process.execPath, ['--max-old-space-size=4096', 'tools/gun-collar-axis-census.mjs', ...args],
  { encoding: 'utf8', budgetS: 600 });

const live = run('--ids=object292', '--gate', '--verbose');
assert.equal(live.status, 0, `object292's gun assembly is coaxial with its bore (exit ${live.status})\n${live.stdout}\n${live.stderr}`);
const faces = [...live.stdout.matchAll(/^ {3}collar (\w+) at ([\d.-]+) mm fwd of trunnion, half ([\d.]+) mm: offset ([\d.]+) mm(.*)$/gm)];
const dark = faces.filter((m) => m[1] === 'gunMountDark' && /seat ok/.test(m[5]));
// The receipt is not vacuous: the lip, the two clamp bands and the cone's band are all measured as seated dark faces.
assert.ok(dark.length >= 4, `at least 4 seated gunMountDark collar faces (read ${dark.length})\n${live.stdout}`);
assert.ok(dark.some((m) => Math.abs(Number(m[2]) - 652.5) < 2), `Kevin's face (the lip's front, 652.5 mm ahead of the trunnion) is measured\n${live.stdout}`);

const seeded = run('--ids=object292', '--gate', '--seed-collar-dy=0.004');
assert.equal(seeded.status, 1, `the planted 4 mm lift must fail the gate (exit ${seeded.status})\n${seeded.stdout}\n${seeded.stderr}`);
const lifted = [...seeded.stdout.matchAll(/collar gunMountDark .*?offset ([\d.]+) mm/g)].map((m) => Number(m[1]));
assert.ok(lifted.length && lifted.every((mm) => mm >= 3.5 && mm <= 4.5), `the planted lift reads 3.5-4.5 mm on every dark collar face (read ${lifted.join(', ')})\n${seeded.stdout}`);
assert.match(seeded.stdout, /seat FAIL/, `the planted lift makes an uneven reveal\n${seeded.stdout}`);
console.log(`gun-collar-axis-census.selftest: object292 coaxial (${faces.length} collar faces, ${dark.length} seated dark), planted 4 mm lift caught (${lifted.length} faces)`);
