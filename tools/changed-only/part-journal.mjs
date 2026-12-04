// A part's rows written as it measures them (282, seat-search-279): one JSON line per id appended to rows.jsonl in the
// part's own directory the moment its row is measured, so a part that dies (a heap blow-up after 70 of 79 tanks) loses
// the one id it was measuring, not the part. A re-run of the same part takes the journaled rows in place of measuring
// them again. The merge still reads only rows.json (parts.mjs writePartRows), written once the part has every row.
// A journal left in the part's directory is taken only under resume (the generator's --resume, which no chain step
// passes: part-journal.selftest.mjs holds STEPS to it); otherwise it throws, so a chain part never reads a file its key
// misses (steps.mjs DECLARED_DYNAMIC declares this module's reads as none).
// Its own module so the generators that import parts.mjs keep their step keys; a generator adopts it by wrapping its
// measure (journaled).
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const JOURNAL = 'rows.jsonl';

/** The journal of `tool`'s part in `dir` over `ids`: under `resume`, rows a past run of it measured (get); put appends
 *  one. Without `resume`, a journal already in `dir` throws with its path. A torn last line (the process died
 *  mid-write) is dropped; a line of another tool, an id twice, or an id outside `ids` throws. */
export function partJournal(dir, tool, ids, { resume = false } = {}) {
  const home = resolve(dir);
  mkdirSync(home, { recursive: true });
  const file = join(home, JOURNAL), rows = new Map();
  if (existsSync(file) && !resume) {
    throw new Error(`${file}: a journal left by an earlier run of this part; re-run the part with --resume to take its rows, or remove it`);
  }
  if (existsSync(file)) {
    const text = readFileSync(file, 'utf8');
    const lines = text.split('\n').slice(0, -1); // the piece after the last newline is empty or torn
    for (const line of lines) {
      const entry = JSON.parse(line);
      if (entry.tool !== tool) throw new Error(`${file}: a journal of ${entry.tool}, not ${tool}`);
      if (rows.has(entry.id)) throw new Error(`${file}: ${entry.id} journaled twice`);
      if (!ids.has(entry.id)) throw new Error(`${file}: ${entry.id} is not one of this part's --ids`);
      rows.set(entry.id, entry.row);
    }
    if (!text.endsWith('\n') && text.length) writeFileSync(file, lines.map((line) => `${line}\n`).join(''));
  }
  return {
    kept: rows.size,
    get: (id) => rows.get(id),
    put(id, row) {
      appendFileSync(file, `${JSON.stringify({ tool, id, row })}\n`);
      rows.set(id, row);
    },
  };
}

/** `measure` through a journal: a journaled id's row is taken as it was written; any other is measured and journaled. */
export const journaled = (measure, journal) => (id) => {
  const kept = journal.get(id);
  if (kept !== undefined) return kept;
  const row = JSON.parse(JSON.stringify(measure(id)));
  journal.put(id, row);
  return row;
};
