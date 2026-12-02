// Named carries for the fleet receipts (fleet-reds-281, Main's ruling 2026-12-02).
//
// A fleet receipt used to stop each audit at its first failing tank. Once a receipt was red, every later regression in
// the same audit landed unseen behind that first failure: fleetPassDefault's tankAssets audit failed at setup from
// integ/271 on, so ten releases of tank-asset checks never ran, and the reds every lane "inherited" grew under it.
//
// The fleet pass (src/vehicles/fleetPass.test-support.mjs) now measures every (audit, tank) and judges the failing rows
// against docs/geometry-gate/fleet-carry.json, which names each known red row of each receipt with the commit that
// turned it red and its class. A receipt passes while its failing rows are exactly its carried ones. It fails on:
//   - a failing row with no carry (a new red);
//   - a carried row that passes now (the row is stale: delete it, so it can never excuse a later red);
//   - a carried row of an audit the receipt no longer runs;
//   - a carried row whose failure has a size (circular cap groups, a sketch's share outside its armour, a fill ratio)
//     that differs from the size the row records: grown, it is a new regression; fallen, the row must be lowered to it
//     (watertight's leakL ratchet), so a row only ever shrinks.
// Rows are only ever deleted or lowered. Never add a row to turn a new red green: fix it, or take it to Main.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
/** The named-carry list the fleet receipts read. */
export const FLEET_CARRY_FILE = resolve(ROOT, 'docs/geometry-gate/fleet-carry.json');
const ROW_FIELDS = ['birth', 'class', 'note'];
const SIZED_ROW_FIELDS = ['birth', 'class', 'note', 'size'];
/** Row ids that are not tanks: an audit that failed before any tank, or in its whole-fleet finish(). */
export const FLEET_CARRY_PSEUDO_IDS = Object.freeze(['setup', 'fleet']);

/** The key of one (audit, id) row. */
export const carryKey = (audit, id) => `${audit} ${id}`;

/** The whole list, { note, receipts: { [receipt]: { [key]: { birth, class, note, size? } } } }. A missing or bad list throws. */
export function readFleetCarryList(file = FLEET_CARRY_FILE) {
  const list = JSON.parse(readFileSync(file, 'utf8'));
  if (!list || typeof list.receipts !== 'object' || Array.isArray(list.receipts)) throw new Error(`${file}: no "receipts" table`);
  return list;
}

/** One receipt's carried rows, { [key]: row }; a receipt without a table carries nothing. */
export function readFleetCarry(receipt, file = FLEET_CARRY_FILE) {
  return readFleetCarryList(file).receipts[receipt] ?? {};
}

/** Every problem with the list, as strings (empty when well formed). `roster` is every fleet and development id. */
export function validateFleetCarry(list, roster) {
  const problems = [];
  const known = new Set([...roster, ...FLEET_CARRY_PSEUDO_IDS]);
  for (const [receipt, rows] of Object.entries(list.receipts ?? {})) {
    if (!rows || typeof rows !== 'object' || Array.isArray(rows)) { problems.push(`${receipt}: the table is not an object`); continue; }
    const keys = Object.keys(rows);
    if (keys.join('\n') !== [...keys].sort().join('\n')) problems.push(`${receipt}: rows are not sorted by key`);
    for (const key of keys) {
      const at = `${receipt} [${key}]`;
      const match = /^([A-Za-z][\w-]*) ([a-z0-9_]+)$/.exec(key);
      if (!match) { problems.push(`${at}: the key is not "<audit> <id>"`); continue; }
      if (!known.has(match[2])) problems.push(`${at}: ${match[2]} is not a fleet id (renamed or retired? move or delete the row)`);
      const row = rows[key];
      if (!row || typeof row !== 'object' || Array.isArray(row)) { problems.push(`${at}: the row is not an object`); continue; }
      const fields = Object.keys(row).sort();
      if (fields.join() !== ROW_FIELDS.join() && fields.join() !== SIZED_ROW_FIELDS.join()) {
        problems.push(`${at}: fields are ${fields.join(', ')}; expected ${ROW_FIELDS.join(', ')} (and size, for a sized failure)`);
      }
      if ('size' in row && !(typeof row.size === 'number' && Number.isFinite(row.size) && row.size > 0)) {
        problems.push(`${at}: size ${row.size} is not the positive number its failure measures`);
      }
      if (typeof row.birth !== 'string' || !/^[0-9a-f]{10}$/.test(row.birth)) {
        problems.push(`${at}: birth ${row.birth} is not the 10-hex commit that turned the row red`);
      }
      if (typeof row.class !== 'string' || row.class.trim().length < 10) problems.push(`${at}: no class`);
      if (typeof row.note !== 'string' || row.note.trim().length < 10) problems.push(`${at}: no note`);
    }
  }
  return problems;
}

/** Why a carried row's measured size breaks its row, or null when it matches (sizes compare as reported). */
export function carriedSizeProblem(size, row) {
  const sized = typeof size === 'number', recorded = Object.hasOwn(row, 'size');
  if (!sized && !recorded) return null;
  if (sized && !recorded) return `its failure measures ${size}; record "size": ${size} in its row`;
  if (!sized) return `its row records size ${row.size}, its failure measures none`;
  if (size > row.size) return `${size} grew past its carried size ${row.size}`;
  if (size < row.size) return `${size} is below its carried size ${row.size}: lower its row to ${size}`;
  return null;
}

/**
 * Judge one receipt's failing rows against its carries.
 * @param {{ failing: Iterable<string>, carry: Record<string, object>, measured: (key: string) => boolean,
 *   audits: Iterable<string>, sizeOf?: (key: string) => number | undefined }} input failing row keys; the carried rows;
 *   whether this run measured a key (a limited run never calls an unmeasured row healed); the audits the receipt runs;
 *   a failing row's measured size, if its failure has one
 * @returns {{ fresh: string[], carried: string[], resized: { key: string, problem: string }[], healed: string[],
 *   orphaned: string[] }} carried excludes the resized rows
 */
export function judgeFleetCarry({ failing, carry, measured, audits, sizeOf = () => undefined }) {
  const failed = new Set(failing), runs = new Set(audits);
  const fresh = [...failed].filter((key) => !Object.hasOwn(carry, key));
  const resized = [], carried = [];
  for (const key of failed) {
    if (!Object.hasOwn(carry, key)) continue;
    const problem = carriedSizeProblem(sizeOf(key), carry[key]);
    if (problem) resized.push({ key, problem }); else carried.push(key);
  }
  const orphaned = Object.keys(carry).filter((key) => !runs.has(key.slice(0, key.indexOf(' '))));
  const healed = Object.keys(carry).filter((key) => !failed.has(key) && !orphaned.includes(key) && measured(key));
  return { fresh, carried, resized, healed, orphaned };
}

/** An error's message (with the values Node prints into it), indented under its row line, at most maxLines long. */
export function failureMessage(error, maxLines = 24) {
  const lines = String(error?.message ?? error).replace(/\s+$/, '').split('\n');
  return (lines.length > maxLines ? [...lines.slice(0, maxLines), `… ${lines.length - maxLines} more lines`] : lines)
    .map((line, index) => (index && line ? `      ${line}` : line)).join('\n');
}

/**
 * Judge a receipt's failures against its carries and throw once, naming every new, resized, healed and orphaned row.
 * A failure's size is `error.size` when it is a number. Only the first failure of each (audit, id) row is judged.
 * @param {{ receipt: string, failures: { audit: string, id: string, error: unknown }[], carry?: Record<string, object>,
 *   measured: (key: string) => boolean, audits: Iterable<string>, log?: typeof console.log,
 *   logError?: typeof console.error }} input
 * @returns {{ carried: number }} when every failing row is carried at its size and every carried row still fails
 */
export function assertFleetCarry({ receipt, failures, carry = readFleetCarry(receipt), measured, audits,
  log = console.log, logError = console.error }) {
  const firstOf = new Map();
  for (const failure of failures) {
    const key = carryKey(failure.audit, failure.id);
    if (!firstOf.has(key)) firstOf.set(key, failure);
  }
  const auditList = [...audits];
  const sizeOf = (key) => (typeof firstOf.get(key)?.error?.size === 'number' ? firstOf.get(key).error.size : undefined);
  const { fresh, carried, resized, healed, orphaned } = judgeFleetCarry({ failing: firstOf.keys(), carry, measured,
    audits: auditList, sizeOf });
  if (carried.length) log(`[fleet-carry] ${receipt}: ${carried.length} carried red row(s) still red (${FLEET_CARRY_FILE})`);
  if (!fresh.length && !resized.length && !healed.length && !orphaned.length) return { carried: carried.length };
  const freshFailures = fresh.map((key) => firstOf.get(key));
  for (const failure of freshFailures) logError(`\n[fleet-carry] ${receipt}: ${failure.audit} at ${failure.id}:`, failure.error);
  const lines = [];
  const row = (key) => `[${key.replace(' ', '] ')}`;
  if (fresh.length) {
    lines.push(`${receipt}: ${new Set(freshFailures.map((failure) => failure.audit)).size} of ${auditList.length} audits failed`);
    lines.push(...freshFailures.map((failure) => `  [${failure.audit}] ${failure.id}: ${failureMessage(failure.error)}`));
  }
  if (resized.length) {
    lines.push(`${receipt}: ${resized.length} carried row(s) changed size (a carried size only falls, and its row falls with it)`);
    lines.push(...resized.map(({ key, problem }) => `  ${row(key)}: ${problem}`));
  }
  if (healed.length) {
    lines.push(`${receipt}: ${healed.length} carried row(s) pass now; delete them from docs/geometry-gate/fleet-carry.json`);
    lines.push(...healed.map((key) => `  ${row(key)}: carried, passes now`));
  }
  if (orphaned.length) {
    lines.push(`${receipt}: ${orphaned.length} carried row(s) name an audit this receipt no longer runs`);
    lines.push(...orphaned.map((key) => `  ${row(key)}: no such audit`));
  }
  throw new assert.AssertionError({ message: lines.join('\n') });
}

/**
 * A standalone fleet receipt's rows (a receipt that loops over tanks itself rather than through runFleetPass): it names
 * its audits once, calls measure(audit, id) for every row it checks, fail(audit, id, error) for every row that fails (a
 * numeric `error.size` is the row's size), and judge() once after the last tank, which throws as runFleetPass does.
 * @param {string} receipt the receipt's table in docs/geometry-gate/fleet-carry.json
 * @param {{ audits: Iterable<string>, carry?: Record<string, object>, log?: typeof console.log,
 *   logError?: typeof console.error }} options
 */
export function createFleetCarryRows(receipt, { audits, carry, log, logError }) {
  const declared = new Set(audits), measuredKeys = new Set(), failures = [];
  const known = (audit) => assert.ok(declared.has(audit), `${receipt}: ${audit} is not one of its declared audits`);
  return {
    measure(audit, id) { known(audit); measuredKeys.add(carryKey(audit, id)); },
    fail(audit, id, error) { known(audit); measuredKeys.add(carryKey(audit, id)); failures.push({ audit, id, error }); },
    judge: () => assertFleetCarry({ receipt, failures, carry, measured: (key) => measuredKeys.has(key), audits: declared,
      log, logError }),
  };
}
