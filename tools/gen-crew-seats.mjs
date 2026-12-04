#!/usr/bin/env node
// Fit the crew and module seats inside the committed combat anatomy and publish the seat table combatAnatomy.ts joins
// into each tank's calibration (281: their own table, src/vehicles/crewSeatGroups; tools/gen-combat-anatomy.mjs measures
// the anatomy and never runs the fit).
//
//   node tools/gen-crew-seats.mjs                    # re-fit the whole fleet
//   node tools/gen-crew-seats.mjs --ids=a,b          # re-fit those tanks; every other row is kept as committed
//   node tools/gen-crew-seats.mjs --check [--ids=a,b] [--jobs=4]  # fail when a fit no longer gives the committed seats
//   node tools/gen-crew-seats.mjs --ids=a,b --out-dir=<dir>       # one part of a parallel run: its rows into <dir> alone
//                                                                  # (journaled per tank; a re-run resumes)
//   node tools/gen-crew-seats.mjs [--ids=a,b,c,d] --merge-from=<dir>,<dir>  # write the parts' rows as this run's
//
// Each row (235, tools/crew-seat-fit.mjs): a P50 body per crew station, seated jointly in its role's posture inside the
// shell the tank's anatomy row describes, and (266) its module seats, the sketched modules placed around the crew in one
// priority order inside their armour. The fit reads the authored spec and the anatomy row as finalizeCombatAnatomy
// applies it in measurement mode (every field but plateFits and eraPlates, which measurement mode skips); it builds no
// tank. The committed seats are the fit's incumbent (279): a crew keeps its seat-by-seat relaxation where its total
// holds, and an unchanged tank's fit writes its committed row (the fit is a fixed point).
//
// Parts (as tools/gen-combat-anatomy.mjs, 268): a part reads the tree and writes nothing in it; the merge takes the
// parts' rows in place of fitting them and is otherwise this run, so the group files, the index and the loader map are
// written once, byte for byte as one process writes them (tools/crew-seat-files.selftest.mjs).

import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, unlinkSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { uniqueIds } from './id-list.mjs';
import { anatomyRows, crewSeatOutputFiles } from './combat-anatomy-files.mjs';
import { readPartRows, writePartRows } from './changed-only/parts.mjs';
import { journaled, partJournal } from './changed-only/part-journal.mjs';
import { fitToFixedPoint } from './crew-seat-fixpoint.mjs';
import { FLEET_GROUP_BY_ID } from '../src/vehicles/fleetManifest.ts';
import { enableCombatAnatomyMeasurementMode } from '../src/vehicles/combatAnatomyMeasurementMode.ts';

// Before the eager fleet factory evaluates: the specs are finalized as authored, so authoredCombatAnatomy holds them.
enableCombatAnatomyMeasurementMode();
await import('../src/vehicles/tankFactory.ts');
const { ALL_TANK_IDS } = await import('../src/vehicles/specs.ts');
const { authoredCombatAnatomy, finalizeCombatAnatomy, moduleHitShapes } = await import('../src/vehicles/combatAnatomy.ts');
const { INTERNAL_LAYOUT_BY_TANK } = await import('../src/vehicles/internalLayoutRegistry.ts');
const { COMBAT_ANATOMY_CALIBRATIONS } = await import('../src/vehicles/combatAnatomyCalibrations.ts');
const { CREW_SEATS } = await import('../src/vehicles/crewSeats.generated.ts');
const { fitCrewSeats, MODULE_OUTSIDE_SHARE_LIMIT, placeModules } = await import('./crew-seat-fit.mjs');
// the rows key's runtime proof (arch-30): after this mark only the tool's own closure and the tables its rows key run
const { fleetLoaded } = await import('./changed-only/fleet-loaded.mjs');
fleetLoaded();

const TOOL = 'gen-crew-seats';
const outPath = resolve('src/vehicles/crewSeats.generated.ts');
const groupOutputDir = resolve('src/vehicles/crewSeatGroups');
const loaderOutputPath = resolve('src/vehicles/crewSeatLoaders.generated.ts');
const optionValue = (name) => process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3) ?? null;
const check = process.argv.includes('--check');
const onlyIds = optionValue('ids') ? new Set(uniqueIds(optionValue('ids').split(',').filter(Boolean), `${TOOL} --ids`)) : null;
const partDir = optionValue('out-dir');
const mergeFrom = optionValue('merge-from')?.split(',').filter(Boolean) ?? null;
if (partDir && (!onlyIds || check || mergeFrom)) throw new Error(`[${TOOL}] --out-dir fits one part: it takes --ids, never --check or --merge-from`);
if (mergeFrom && check) throw new Error(`[${TOOL}] --merge-from writes the parts' rows: never with --check`);

// --check --jobs=N: N --check --ids parts and no merge (a check writes nothing)
const checkJobs = check ? Math.max(1, Number(optionValue('jobs') ?? 1) | 0) : 1;
const checkIds = ALL_TANK_IDS.filter((id) => !onlyIds || onlyIds.has(id));
if (checkJobs > 1 && checkIds.length >= 8) {
  const lists = Array.from({ length: Math.min(checkJobs, Math.ceil(checkIds.length / 4)) }, () => []);
  checkIds.forEach((id, index) => lists[index % lists.length].push(id));
  const passOn = process.argv.slice(2).filter((arg) => !/^--(?:ids|jobs)=/.test(arg));
  const codes = await Promise.all(lists.map((list) => new Promise((done) => {
    spawn(process.execPath, [fileURLToPath(import.meta.url), ...passOn, `--ids=${list.join(',')}`], { stdio: 'inherit' })
      .on('close', (code) => done(code ?? 1));
  })));
  const code = codes.find((each) => each !== 0) ?? 0;
  console.log(`[${TOOL}] ${code ? `FAIL (exit ${code})` : 'PASS'} — ${checkIds.length} tanks checked in ${lists.length} parts (exits ${codes.join(', ')})`);
  process.exit(code);
}

/** A module sketch with MODULE_OUTSIDE_SHARE_LIMIT of its box outside its armour (crew-seat-fit.mjs; the
 *  module-outside-share receipt fails on it), or keeping less than DATA_FIX_KEPT_SHARE of it once placed, is reported
 *  as a data fix. */
const DATA_FIX_KEPT_SHARE = 0.1;

/** One tank's seats: its authored spec finalized against its anatomy row, the crew seated jointly inside the turret
 *  ring's limits with the committed seats as incumbent, then its sketched modules placed around them. */
function seatsFor(id) {
  const calibration = COMBAT_ANATOMY_CALIBRATIONS[id];
  if (!calibration) throw new Error(`[${TOOL}] ${id}: no combat anatomy row to seat the crew in`);
  const probe = authoredCombatAnatomy(id);
  if (!probe) throw new Error(`[${TOOL}] ${id}: no authored combat anatomy to seat the crew in`);
  finalizeCombatAnatomy(probe, calibration);
  const ring = calibration.turretRing ?? null;
  // fitted from its own output until a pass reproduces its incumbent (crew-seat-fixpoint.mjs): every row written is a
  // fixed point, and --check (incumbent: the committed row) refits a current row in one pass
  const { seats: crewSeats, passes } = fitToFixedPoint((incumbent) => fitCrewSeats(probe,
    INTERNAL_LAYOUT_BY_TANK[id]?.layoutKey ?? null, ring, { incumbent }), CREW_SEATS[id]?.crewSeats ?? null, { id });
  if (passes > 1) console.log(`[${TOOL}] ${id}: the crew fit reached its fixed point in ${passes} passes`);
  const drawn = new Set((calibration.moduleShapes || []).map((receipt) => `${receipt.module}|${!!receipt.turretLocal}`));
  const { seats: moduleSeats, report } = placeModules(probe, crewSeats, { drawn, ring, hitShapes: moduleHitShapes });
  // a sketch that lies largely outside its armour, or has almost no room, is wrong data: the pass keeps what fits, and
  // says so
  for (const entry of report) {
    if (entry.outside >= MODULE_OUTSIDE_SHARE_LIMIT || entry.kept < DATA_FIX_KEPT_SHARE || entry.unplaced) {
      console.log(`[${TOOL}] data fix: ${id} ${entry.module} (${entry.frame}) sketch ${entry.sketchedL} L, `
        + `${Math.round(entry.outside * 100)}% outside its armour, ${Math.round(entry.kept * 100)}% kept${entry.unplaced ? ', UNPLACED' : ''}`);
    }
  }
  // node --expose-gc: the live heap after each tank, so a part's growth across its tanks reads as a curve
  const heap = globalThis.gc ? (globalThis.gc(), ` (heap ${Math.round(process.memoryUsage().heapUsed / 2 ** 20)} MB)`) : '';
  console.log(`[${TOOL}] seated ${id}${heap}`);
  return { crewSeats, moduleSeats };
}

// a part journals each tank's row as it is seated (changed-only/part-journal.mjs). A re-run of a part that died, under
// --resume (no chain step passes it), seats only the tanks it had not reached; a journal left without --resume throws
const resume = process.argv.includes('--resume');
if (resume && !partDir) throw new Error(`[${TOOL}] --resume takes a part's journal: it needs --out-dir`);
const journal = partDir ? partJournal(partDir, TOOL, onlyIds, { resume }) : null;
if (journal?.kept) console.log(`[${TOOL}] part: ${journal.kept} rows kept from ${partDir}'s journal`);
const rows = anatomyRows({
  roster: ALL_TANK_IDS, only: onlyIds, committed: CREW_SEATS, part: !!partDir, label: TOOL,
  parts: mergeFrom ? readPartRows(mergeFrom, TOOL) : null,
  measure: journal ? journaled(seatsFor, journal) : seatsFor,
});
if (partDir) {
  writePartRows(partDir, TOOL, rows);
  console.log(`[${TOOL}] part: fitted ${Object.keys(rows).length} rows into ${partDir}`);
  process.exit(0);
}

const { outputs, groupNames } = crewSeatOutputFiles(rows, FLEET_GROUP_BY_ID,
  { outPath, groupDir: groupOutputDir, loaderPath: loaderOutputPath });
const staleGroupPaths = existsSync(groupOutputDir)
  ? readdirSync(groupOutputDir)
    .filter((name) => name.endsWith('.generated.ts'))
    .map((name) => join(groupOutputDir, name))
    .filter((filePath) => !(filePath in outputs))
  : [];

if (check) {
  const ids = ALL_TANK_IDS.filter((id) => !onlyIds || onlyIds.has(id));
  const changed = ids.filter((id) => JSON.stringify(CREW_SEATS[id]) !== JSON.stringify(rows[id]));
  const staleOutputs = Object.entries(outputs)
    .filter(([filePath, expected]) => !existsSync(filePath) || readFileSync(filePath, 'utf8') !== expected)
    .map(([filePath]) => filePath);
  if (changed.length || staleOutputs.length || staleGroupPaths.length) {
    console.error(`[${TOOL}] stale seats; run node tools/gen-crew-seats.mjs --ids=${changed.join(',') || '<ids>'}`);
    if (changed.length) console.error(`[${TOOL}] changed rows: ${changed.join(', ')}`);
    for (const filePath of [...staleOutputs, ...staleGroupPaths]) console.error(`  ${filePath}`);
    process.exit(2);
  }
  console.log(`[${TOOL}] PASS — ${ids.length} tanks' seats are current across ${groupNames.length} demand groups`);
} else {
  mkdirSync(groupOutputDir, { recursive: true });
  for (const [filePath, contents] of Object.entries(outputs)) writeFileSync(filePath, contents);
  for (const filePath of staleGroupPaths) unlinkSync(filePath);
  console.log(`[${TOOL}] wrote ${Object.keys(rows).length} rows across ${groupNames.length} demand groups`);
}
