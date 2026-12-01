#!/usr/bin/env node
// Each media tank's contact rectangle (src/sim/tankContactShape.ts tankContactRect, the one the Studio's crush plan and
// the battle's collider read): its half length and half width, so the planner's route and lens checks hold every hull
// to its own size — a Challenger 3 prototype runs 9.2 m, a Hetman II stands 4.6 m wide — instead of one long MBT's.
// Since 2026-10-08 (composition wave c3: barrels cut by the frame's edge in a third of the frames) each row also holds
// the muzzle's reach from the hull's centre with the turret ahead (the spec's overall length less half the hull's, never
// short of the hull's own nose) and the silhouette's height; since 281 the main gun's calibre (its first shell's), which
// fx-veil.mjs sizes a muzzle blast's dust by: [halfLength, halfWidth, muzzleReach, heightM, caliberMm].
// (281) A chain-owned generated table (arch-26: a file fed by the tanks' outputs is rewritten by the regen chain or
// checked): at the 280 READY it had not been rewritten since the fleet takes began, 115 of the tanks the takes stage had
// no row (every take of the 280 lane was judged as an 8.2 x 3.9 m default hull) and 62 rows no longer matched their
// specs. Its rows are every tank the site takes stage (the fifty, the owner's nine and the fleet's; heroes, allies and
// foes, by the id each take names: a take may still name a tank by its id before a rename, tank-id schema 1, and its
// spec is read by the current id) and every production tank. --check recomputes every row and fails on a missing,
// stale or unowned one.
//   node tools/media-r5/hull-dims.mjs           write tools/media-r5/hull-dims.json
//   node tools/media-r5/hull-dims.mjs --check   exit 1 on a missing, stale or unowned row
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export const HULL_DIMS_FILE = fileURLToPath(new URL('./hull-dims.json', import.meta.url));

/** The ids the table must hold: every tank a site take stages, and every production tank. */
export async function hullDimsIds() {
  await import('../../src/vehicles/fleetRegistration.ts');
  const { PRODUCTION_TANK_IDS } = await import('../../src/vehicles/specs.ts');
  const { FLEET, SHOTS, OWNER_NINE, siteScene } = await import('./site50.mjs');
  const ids = new Set(PRODUCTION_TANK_IDS);
  for (const shot of [...SHOTS, ...OWNER_NINE, ...FLEET]) for (const a of siteScene(shot).actors) ids.add(a.id);
  return [...ids].sort();
}

/** Each id's row, from its spec (by its current id). */
export async function hullDimsRows(ids) {
  await import('../../src/vehicles/fleetRegistration.ts');
  const { getSpec } = await import('../../src/vehicles/specs.ts');
  const { tankContactRect } = await import('../../src/sim/tankContactShape.ts');
  const { resolveTankId } = await import('../../src/vehicles/tankIdAliases.ts');
  const rows = {};
  for (const id of ids) {
    const spec = getSpec(resolveTankId(id)), rect = tankContactRect(spec), d = spec.dims ?? {};
    const reach = Math.max(rect.halfLength, (d.overallLengthM ?? 0) - (d.hullLengthM ?? 0) / 2);
    rows[id] = [+rect.halfLength.toFixed(3), +rect.halfWidth.toFixed(3), +reach.toFixed(3), +(d.silhouetteHeightM ?? d.heightM ?? 2.4).toFixed(3),
      spec.gun?.shells?.[0]?.caliberMm ?? spec.gun?.caliberMm ?? 120];
  }
  return rows;
}

/** The table's problems against the rows it must hold: a missing row, a stale one (not its spec's) and an unowned one. */
export function hullDimsProblems(table, rows) {
  const out = [];
  for (const [id, row] of Object.entries(rows)) {
    if (!table[id]) out.push(`${id}: no row`);
    else if (JSON.stringify(table[id]) !== JSON.stringify(row)) out.push(`${id}: stale row ${JSON.stringify(table[id])}, its spec gives ${JSON.stringify(row)}`);
  }
  for (const id of Object.keys(table)) if (!rows[id]) out.push(`${id}: a row no take stages and no production tank owns`);
  return out;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const rows = await hullDimsRows(await hullDimsIds());
  if (process.argv.includes('--check')) {
    const table = existsSync(HULL_DIMS_FILE) ? JSON.parse(readFileSync(HULL_DIMS_FILE, 'utf8')) : {};
    const problems = hullDimsProblems(table, rows);
    for (const p of problems.slice(0, 40)) console.log(`[hull-dims] ${p}`);
    console.log(`[hull-dims] ${problems.length ? `${problems.length} problems (node tools/media-r5/hull-dims.mjs writes the table)` : `${Object.keys(rows).length} rows current`}`);
    process.exit(problems.length ? 1 : 0);
  }
  writeFileSync(HULL_DIMS_FILE, `${JSON.stringify(rows, null, 1)}\n`);
  console.log(`[hull-dims] ${Object.keys(rows).length} tanks -> ${HULL_DIMS_FILE}`);
}
