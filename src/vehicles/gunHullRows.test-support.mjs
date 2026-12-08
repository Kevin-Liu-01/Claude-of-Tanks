// The clearance-rows bar (gun-collar-fleet-280, Main 2026-12-08: a part moved on a gun or its hull passes only when no
// clearance row comes closer), read by tools/gun-depression-sweep.mjs --rows / --rows-diff and its receipt. Kept apart from
// gunHullClearance.test-support.mjs, which the roof-pocket generator imports (tools/roof-pocket.mjs): an edit there
// re-keys the changed-only roofPockets step on every id.
import { minimumMechanicalGunPitch } from '../sim/gunPitchLimits.ts';

const DEG = Math.PI / 180;

/**
 * gunHullSweep's poses with every row kept, for a gunHullProbe: at every whole degree of turret yaw, at that yaw's
 * published depression stop, at level (when the stop lies below it) and at full elevation, [signed yaw deg, pitch deg to
 * 3 places, clearance mm to 1 place (null when no hull lies within the grid's reach), nearest hull mesh]. Turret-borne
 * guns only (gunHullProbe).
 */
export function gunHullRows(probe, curveSpec = probe.spec, parts = 'all') {
  const rows = [];
  for (let yd = -179; yd <= 180; yd++) {
    const yaw = yd * DEG, lo = minimumMechanicalGunPitch(curveSpec, yaw);
    for (const pitch of lo < 0 ? [lo, 0, probe.elevation] : [lo, probe.elevation]) {
      const d = probe.distance(yaw, pitch, 0, parts);
      rows.push([yd, +(pitch / DEG).toFixed(3), Number.isFinite(d) ? +(d * 1e3).toFixed(1) : null, probe.part]);
    }
  }
  return rows;
}

/**
 * Two gunHullRows runs of one gun compared at their printed precision: `poses`, the rows whose yaw or pitch differ (the
 * published curve moved: compare the depression sweeps instead); `closer`, [before, after] for each row whose clearance
 * fell (a row that came within the grid's reach counts); `changed`, the rows whose clearance or nearest mesh differ.
 */
export function gunHullRowsCloser(before, after) {
  const poses = [], closer = [], changed = [];
  for (let k = 0; k < Math.max(before.length, after.length); k++) {
    const a = before[k], b = after[k];
    if (!a || !b || a[0] !== b[0] || a[1] !== b[1]) { poses.push([a ?? null, b ?? null]); continue; }
    if (a[2] !== b[2] || a[3] !== b[3]) changed.push([a, b]);
    if (b[2] !== null && (a[2] === null || b[2] < a[2])) closer.push([a, b]);
  }
  return { poses, closer, changed };
}
