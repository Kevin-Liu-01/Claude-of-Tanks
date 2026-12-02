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
//   - a carried row of an audit the receipt no longer runs.
// Rows are only ever deleted. Never add a row to turn a new red green: fix it, or take it to Main.
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
/** The named-carry list the fleet receipts read. */
export const FLEET_CARRY_FILE = resolve(ROOT, 'docs/geometry-gate/fleet-carry.json');
const ROW_FIELDS = ['birth', 'class', 'note'];
/** Row ids that are not tanks: an audit that failed before any tank, or in its whole-fleet finish(). */
export const FLEET_CARRY_PSEUDO_IDS = Object.freeze(['setup', 'fleet']);

/** The key of one (audit, id) row. */
export const carryKey = (audit, id) => `${audit} ${id}`;

/** The whole list, { note, receipts: { [receipt]: { [key]: { birth, class, note } } } }. A missing or bad list throws. */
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
      if (fields.join() !== ROW_FIELDS.join()) problems.push(`${at}: fields are ${fields.join(', ')}; expected ${ROW_FIELDS.join(', ')}`);
      if (typeof row.birth !== 'string' || !/^[0-9a-f]{10}$/.test(row.birth)) {
        problems.push(`${at}: birth ${row.birth} is not the 10-hex commit that turned the row red`);
      }
      if (typeof row.class !== 'string' || row.class.trim().length < 10) problems.push(`${at}: no class`);
      if (typeof row.note !== 'string' || row.note.trim().length < 10) problems.push(`${at}: no note`);
    }
  }
  return problems;
}

/**
 * Judge one receipt's failing rows against its carries.
 * @param {{ failing: Iterable<string>, carry: Record<string, object>, measured: (key: string) => boolean,
 *   audits: Iterable<string> }} input failing row keys; the carried rows; whether this run measured a key (a limited
 *   run never calls an unmeasured row healed); the audits the receipt runs
 * @returns {{ fresh: string[], carried: string[], healed: string[], orphaned: string[] }}
 */
export function judgeFleetCarry({ failing, carry, measured, audits }) {
  const failed = new Set(failing), runs = new Set(audits);
  const fresh = [...failed].filter((key) => !Object.hasOwn(carry, key));
  const carried = [...failed].filter((key) => Object.hasOwn(carry, key));
  const orphaned = Object.keys(carry).filter((key) => !runs.has(key.slice(0, key.indexOf(' '))));
  const healed = Object.keys(carry).filter((key) => !failed.has(key) && !orphaned.includes(key) && measured(key));
  return { fresh, carried, healed, orphaned };
}
