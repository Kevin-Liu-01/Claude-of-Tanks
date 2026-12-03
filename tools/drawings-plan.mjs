// drawings-plan.mjs — the technical drawings' changed-only planner (tank-photos-281, CPU only). First-party tooling:
// Kevin B. Liu.
//
// A drawing (<id>_drawing.json and its plates, tools/genDrawings.mjs) is fingerprinted by what it was drawn from, the
// way a hero card is (tools/hero-cards-plan.mjs): `in` is [geometryHash, metadataHash, technical sidecar sha256/16] from
// the tank's tank-asset row when it was drawn, and `audit` the exterior fingerprint the drawing page measured on the
// tank it drew. A drawing is current when its `in` equals what its row says today and the page drew that geometry
// (`audit[0] === in[0]`; otherwise the row was stale when the drawing was made). Until 281 a drawing recorded neither,
// so nothing could tell an old drawing from a current one, and 64 tanks that arrived in 263–280 had none at all.
//
// The drawings are a regen-chain dependent after the icons step (tools/changed-only/steps.mjs DEPENDENTS: --check, then
// --write when due, then --check again). The check holds the family to the production roster
// (tools/production-roster.mjs): a production tank with no drawing, or with no tank-asset row to key one, is reported.
//
//   node tools/drawings-plan.mjs              list the due ids with their reasons
//   node tools/drawings-plan.mjs --ids-only   the due ids (with a tank-asset row) as one comma list
//   node tools/drawings-plan.mjs --check      exit 1 when any production tank's drawing is missing or stale
//   node tools/drawings-plan.mjs --write      draw the due ids into public/icons (genDrawings: warm while queued, draw
//                                             inside one render hold per browser chunk; a hold that hits its alarm
//                                             continues in a new one)
// COT_DRAWINGS_DIR names another drawings directory (a review run), as for src/ui/technicalDrawing.selftest.mjs.

import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { productionTankIds } from './production-roster.mjs';
import { readTankAssetRow } from './tank-assets-store.mjs';

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const ICONS_DIR = resolve(ROOT, 'public/icons');
export const DRAWINGS_DIR = resolve(process.env.COT_DRAWINGS_DIR || ICONS_DIR);
const SUFFIX = '_drawing.json';

/** A drawing's input fingerprint from its tank's tank-asset row: [geometryHash, metadataHash, technical sidecar sha/16]. */
export function drawingInputs(row) {
  return [row?.geometryHash || '', row?.metadataHash || '', String(row?.assets?.technicalLabels?.sha256 || '').slice(0, 16)];
}

const FIELDS = ['geometry', 'metadata', 'technical'];

/** Why one drawing is due ([] when current): `data` the parsed <id>_drawing.json or null, `row` its tank-asset row. */
export function drawingDue(data, row) {
  if (!row) return ['no tank-asset row (run the icons step)'];
  if (!data) return ['no drawing'];
  const want = drawingInputs(row), have = Array.isArray(data.in) ? data.in : [];
  if (!have.length) return ['unkeyed (drawn before 281)'];
  const why = FIELDS.flatMap((field, i) => (have[i] === want[i] ? [] : [`${field} ${have[i] || '-'} -> ${want[i] || '-'}`]));
  if (data.audit?.[0] !== have[0]) why.push(`drawn off its row (page measured ${data.audit?.[0] || '-'}, row said ${have[0] || '-'})`);
  return why;
}

/**
 * The plan over `roster`: { due: [{ id, why }], extra }, `extra` being drawings of ids not on the roster. `read(id)` gives
 * the parsed drawing or null and `rowOf(id)` the tank-asset row or null (injectable for the receipt's planted cases).
 */
export function planDrawings({ roster, read = readDrawing, rowOf = (id) => readTankAssetRow(ICONS_DIR, id), drawn = drawingIds() }) {
  const due = [];
  for (const id of roster) {
    const why = drawingDue(read(id), rowOf(id));
    if (why.length) due.push({ id, why });
  }
  const known = new Set(roster);
  return { due, extra: drawn.filter((id) => !known.has(id)) };
}

/** The parsed <id>_drawing.json in DRAWINGS_DIR, or null. */
export function readDrawing(id) {
  const path = resolve(DRAWINGS_DIR, `${id}${SUFFIX}`);
  return existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : null;
}

/** Every id with a drawing in DRAWINGS_DIR. */
export function drawingIds() {
  return existsSync(DRAWINGS_DIR) ? readdirSync(DRAWINGS_DIR).filter((name) => name.endsWith(SUFFIX)).map((name) => name.slice(0, -SUFFIX.length)).sort() : [];
}

/** The ids --write can draw: due, with a row to key them. */
const drawable = (plan) => plan.due.filter((row) => !row.why[0].startsWith('no tank-asset row')).map((row) => row.id);

/** genDrawings exits 3 when a hold's alarm stopped it with ids left: it runs again (a fresh ticket) while that makes progress. */
function writeDrawings(plan, { attempts = 8 } = {}) {
  const unrowed = plan.due.length - drawable(plan).length;
  if (unrowed) { console.error(`[drawings-plan] --write: ${unrowed} production tanks have no tank-asset row; run the icons step first`); return 2; }
  let ids = drawable(plan);
  for (let attempt = 1; ids.length && attempt <= attempts; attempt++) {
    const status = spawnSync(process.execPath, ['tools/genDrawings.mjs', `--ids=${ids.join(',')}`, '--out', DRAWINGS_DIR],
      { cwd: ROOT, stdio: 'inherit' }).status ?? 1;
    if (status !== 0 && status !== 3) return status;
    const left = ids.filter((id) => drawingDue(readDrawing(id), readTankAssetRow(ICONS_DIR, id)).length);
    if (status === 0 || left.length === ids.length) return left.length ? 1 : 0;
    ids = left;
  }
  return ids.length ? 1 : 0;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const roster = await productionTankIds();
  const plan = planDrawings({ roster });
  const args = process.argv.slice(2);
  if (args.includes('--ids-only')) {
    console.log(drawable(plan).join(','));
  } else {
    console.log(`[drawings-plan] ${plan.due.length} of ${roster.length} production tanks due; ${plan.extra.length} drawings of ids off the roster`);
    for (const row of plan.due.slice(0, 40)) console.log(`  ${row.id}: ${row.why.join(', ')}`);
    if (plan.due.length > 40) console.log(`  ... ${plan.due.length - 40} more`);
    for (const id of plan.extra) console.log(`  extra drawing (not in the roster): ${id}`);
  }
  if (args.includes('--write')) process.exit(writeDrawings(plan));
  if (args.includes('--check') && (plan.due.length || plan.extra.length)) process.exit(1);
}
