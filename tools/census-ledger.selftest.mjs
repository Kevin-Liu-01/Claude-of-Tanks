// (arch-24) The per-tank census ledgers have one writer (tools/census-ledger.mjs): it writes each committed ledger back
// byte for byte, drops a retired id's row on every write (the census receipts' "no row for a retired id"), and no tool
// keeps a copy of the formatter (gun-junction, roof-pocket and gun-barrel-align each carried one, and only roof-pocket's
// pruned). Control: the same write with the retired id still in the roster keeps the row. First-party tooling: Kevin B. Liu.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { censusLedgerText } from './census-ledger.mjs';

const root = resolve(import.meta.dirname, '..');
// the fleet registers its roster as it loads (specs.ts alone lists a handful of ids)
await import('../src/vehicles/tankFactory.ts');
const { ALL_TANK_IDS } = await import('../src/vehicles/specs.ts');
const LEDGERS = ['docs/geometry-gate/gun-junction.json', 'docs/geometry-gate/roof-pockets.json'];
const RETIRED = 'zz_retired_tank';

for (const file of LEDGERS) {
  const text = readFileSync(resolve(root, file), 'utf8');
  const book = JSON.parse(text);
  const written = censusLedgerText(book, ALL_TANK_IDS);
  assert.equal(written.text, text, `${file}: the writer writes the committed ledger back byte for byte`);
  assert.deepEqual(written.dropped, [], `${file}: holds no retired id`);
  // a retired id's row planted: dropped, and the rest byte-identical
  const planted = { ...book, tanks: { ...book.tanks, [RETIRED]: { planted: true } } };
  const pruned = censusLedgerText(planted, ALL_TANK_IDS);
  assert.deepEqual([pruned.dropped, pruned.text === text], [[RETIRED], true], `${file}: a retired id's row is dropped, the ledger byte-identical`);
  // control: with the id in the roster the row stays (the prune is what drops it)
  assert.ok(censusLedgerText(planted, [...ALL_TANK_IDS, RETIRED]).text.includes(`"${RETIRED}"`), `${file}: control: a rostered id's row stays`);
}
assert.throws(() => censusLedgerText({ tanks: {} }, []), /roster/, 'the writer refuses to run without the roster (it would drop every row)');
// an unregistered roster (a handful of ids) would wipe a ledger: refused, naming the cause; a cut that large passes by count
const book = JSON.parse(readFileSync(resolve(root, LEDGERS[0]), 'utf8'));
const handful = ALL_TANK_IDS.slice(0, 5);
assert.throws(() => censusLedgerText(book, handful), /unregistered fleet/, 'a write that would drop most rows is refused');
assert.equal(censusLedgerText(book, handful, { allowDrop: ALL_TANK_IDS.length }).held, 5, 'a roster cut named by its count passes');
assert.equal(censusLedgerText(book, ALL_TANK_IDS.filter((id, index) => index % 50)).dropped.length, Math.ceil(ALL_TANK_IDS.length / 50),
  'a few retirements at once (under the guard) are taken');

// the class: every census writes through it, and no tool keeps its own copy of the formatter
const CENSUSES = ['tools/gun-junction-census.mjs', 'tools/roof-pocket-census.mjs', 'tools/gun-barrel-align-census.mjs'];
for (const file of CENSUSES) {
  const text = readFileSync(resolve(root, file), 'utf8');
  assert.match(text, /import \{ writeCensusLedger \} from '\.\/census-ledger\.mjs';/, `${file} writes its ledger through the one writer`);
  assert.match(text, /writeCensusLedger\(resolve\(LEDGER_PATH\), book, \{ roster: ALL_TANK_IDS, allowDrop: Number\(opt\('allow-drop', '0'\)\) \|\| 0 \}\)/,
    `${file} passes the roster and its --allow-drop`);
  assert.ok(text.indexOf("import('../src/vehicles/tankFactory.ts')") >= 0 || /from '\.\.\/src\/vehicles\/tankFactory\.ts'/.test(text) || /import\('\.\.\/src\/vehicles\/tankFactory\.ts'\)/.test(text),
    `${file} loads the fleet itself before it reads the roster`);
}
// git grep exits 1 when nothing matches: no copy anywhere (the writer itself included while it is untracked)
const grep = () => { try { return execFileSync('git', ['grep', '-l', '-F', '"tanks": {\\n${body}', '--', 'tools/*.mjs', 'tools/**/*.mjs'], { cwd: root, encoding: 'utf8' }); }
  catch (error) { if (error.status === 1) return ''; throw error; } };
const copies = grep().split('\n').filter((file) => file && file !== 'tools/census-ledger.mjs' && !file.endsWith('.selftest.mjs'));
assert.deepEqual(copies, [], 'no tool keeps its own copy of the census-ledger formatter');

console.log(`census-ledger.selftest: PASS (${LEDGERS.length} ledgers written back byte for byte; a retired row dropped, kept when rostered; `
  + `${CENSUSES.length} censuses on the one writer, no copy left)`);
