// One writer for the per-tank census ledgers (arch-24): docs/geometry-gate/gun-junction.json, roof-pockets.json and
// gun-barrel-align.json are written here, one row per tank, sorted, under the ledger's own fields. A row whose id is not
// in the roster (a retired tank) is dropped on every write, so each census's receipt ("no row for a retired id") never
// waits on a hand edit after a roster change; the three censuses each carried their own copy of this formatter, and only
// one of them pruned. The roster is the fleet's once it is registered (import src/vehicles/tankFactory.ts first: specs.ts
// alone lists a handful of ids), so a write that would drop more than a few rows is refused, not taken as retirements:
// tanks retire a few at a time, and an unregistered roster would wipe the ledger. First-party tooling: Kevin B. Liu.
import { writeFileSync } from 'node:fs';

/** At most this many rows (and a tenth of the ledger) dropped in one write without `allowDrop` naming the count. */
const MAX_DROP = 10;

/** The ledger's text for `book` ({ ...fields, tanks: { id: row } }) and the ids dropped as retired (not in `roster`).
 *  `allowDrop`: the number of retirements a caller means (a large roster cut), past the guard. */
export function censusLedgerText(book, roster, { allowDrop = 0 } = {}) {
  if (!Array.isArray(roster) || !roster.length) throw new TypeError('censusLedgerText: pass the roster (ALL_TANK_IDS)');
  const known = new Set(roster);
  const ids = Object.keys(book.tanks ?? {}).sort();
  const dropped = ids.filter((id) => !known.has(id));
  if (dropped.length > Math.max(allowDrop, Math.min(MAX_DROP, Math.ceil(ids.length / 10)))) {
    throw new Error(`census ledger: the roster (${roster.length} ids) would drop ${dropped.length} of ${ids.length} rows `
      + `(${dropped.slice(0, 5).join(', ')}${dropped.length > 5 ? ', ...' : ''}): an unregistered fleet? import src/vehicles/tankFactory.ts `
      + 'before reading ALL_TANK_IDS; a roster cut that large passes --allow-drop=<count> to the census (allowDrop)');
  }
  const head = JSON.stringify({ ...book, tanks: undefined }, null, 1).replace(/\n}$/, '');
  const body = ids.filter((id) => known.has(id)).map((id) => `  ${JSON.stringify(id)}: ${JSON.stringify(book.tanks[id])}`).join(',\n');
  return { text: `${head},\n "tanks": {\n${body}\n }\n}\n`, dropped, held: ids.length - dropped.length };
}

/** Write `book` to `path` (see censusLedgerText); each retired id dropped is said once. Returns { held, dropped }. */
export function writeCensusLedger(path, book, { roster, allowDrop = 0, log = console.log } = {}) {
  const { text, dropped, held } = censusLedgerText(book, roster, { allowDrop });
  for (const id of dropped) log(`${id}: retired (not in the roster), its row dropped`);
  writeFileSync(path, text);
  return { held, dropped };
}
