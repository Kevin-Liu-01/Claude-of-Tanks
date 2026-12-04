// A part's per-id journal (part-journal.mjs, 282): a part that dies after some ids re-runs measuring only the rest, and
// its rows equal one uninterrupted run's. On a fixture roster through anatomyRows, the path gen-crew-seats.mjs runs.
// Control: the same crash and re-run without the journal measures every id again.
import assert from 'node:assert/strict';
import { appendFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { anatomyRows } from '../combat-anatomy-files.mjs';
import { journaled, partJournal } from './part-journal.mjs';

const TOOL = 'gen-crew-seats';
const roster = ['a1', 'b1', 'c1', 'd1', 'e1'], ids = new Set(['b1', 'c1', 'd1', 'e1']);
const measure = (id) => ({ id, seat: id.charCodeAt(0) * 0.125 });
const scratch = mkdtempSync(join(tmpdir(), 'part-journal-'));
try {
  /** A part over `ids` in `dir` that dies measuring `dieAt` (null: runs through), with or without its journal. */
  function run(dir, { dieAt = null, journal = true } = {}) {
    const measured = [];
    const counted = (id) => {
      if (id === dieAt) throw new Error(`died at ${id}`);
      measured.push(id);
      return measure(id);
    };
    const book = journal ? partJournal(dir, TOOL, ids) : null;
    try {
      const rows = anatomyRows({ roster, only: ids, committed: {}, part: true, label: TOOL, measure: book ? journaled(counted, book) : counted });
      return { rows, measured };
    } catch (error) {
      if (!String(error.message).startsWith('died at')) throw error;
      return { rows: null, measured };
    }
  }
  const whole = run(join(scratch, 'whole')).rows;

  const dir = join(scratch, 'resumed');
  assert.deepEqual(run(dir, { dieAt: 'd1' }).measured, ['b1', 'c1'], 'the part dies at d1');
  const again = run(dir);
  assert.deepEqual(again.measured, ['d1', 'e1'], 'the re-run measures only the ids the dead part had not reached');
  assert.deepEqual(again.rows, whole, 'and its rows equal one uninterrupted run\'s');

  const control = join(scratch, 'control');
  run(control, { dieAt: 'd1', journal: false });
  assert.deepEqual(run(control, { journal: false }).measured, ['b1', 'c1', 'd1', 'e1'], 'control: no journal, every id again');

  // a torn last line (the process died mid-append) is dropped, and its id measured again
  const torn = join(scratch, 'torn');
  run(torn, { dieAt: 'd1' });
  appendFileSync(join(torn, 'rows.jsonl'), '{"tool":"gen-crew-seats","id":"d1","ro');
  const mended = run(torn);
  assert.deepEqual(mended.measured, ['d1', 'e1'], 'a torn line is measured again');
  assert.deepEqual(mended.rows, whole);
  assert.equal(readFileSync(join(torn, 'rows.jsonl'), 'utf8').split('\n').filter(Boolean).length, 4, 'one line per id, the torn one gone');

  // another tool's journal, or an id outside the part's --ids, throws
  const stray = join(scratch, 'stray');
  mkdirSync(stray);
  writeFileSync(join(stray, 'rows.jsonl'), `${JSON.stringify({ tool: TOOL, id: 'a1', row: measure('a1') })}\n`, { flag: 'w' });
  assert.throws(() => partJournal(stray, TOOL, ids), /a1 is not one of this part's --ids/);
  assert.throws(() => partJournal(dir, 'gen-combat-anatomy', ids), /a journal of gen-crew-seats, not gen-combat-anatomy/);
  console.log('part-journal: a dead part re-runs only its unmeasured ids and writes one uninterrupted run\'s rows; torn line dropped; control re-measures all PASS');
} finally {
  rmSync(scratch, { recursive: true, force: true });
}
