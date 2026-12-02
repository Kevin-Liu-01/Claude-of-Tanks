// The rows keys' runtime proofs (tools/changed-only/rows-trace.mjs, arch-30) bite on a fixture fleet whose tools Node runs.
// First-party tooling: Kevin B. Liu.
//
// Pass rules, written before measuring (~/cot-lanes/arch-governance/r30/PASS-RULES.md R14, R15):
// R14 --coverage: the rows tool that calls nothing beyond its closure after fleetLoaded() passes. Planted: one that calls
//     a builder's function through a core registry an entry filled at load fails naming that function (a static walk of
//     the tool cannot see it); one that never marks fails.
// R15 --rows: moving the anatomy rows' plateFits and eraPlates moves none of the crew rows (its projection omits them):
//     passes; moving the whole anatomy table moves them and is keyed: passes. Planted: a crew tool that reads plateFits
//     fails. The seat trace: a builder step whose build follows the crew rows (rowReadsOnly) fails until its rowReads
//     name them. Two plain runs that differ are reported, never judged.
// R17 (follow-up) the rows are moved on disk and a step's written files are judged: a step whose drawing happens in a
//     process the tool's hooks never reach (a GPU step's page: here a child with a clean environment) and that writes
//     public/icons/<id>.json from the crew rows fails until its rowReads name crew; control: named, it passes; the files
//     it wrote are put back after every run. (Before: rows-perturb.mjs moved rows inside the tool's process alone, and
//     compared table rows alone, so such a step read "does not follow" whatever it drew.)
// R18 (follow-up) a written JSON file is compared with its generatedAt stamps masked: a page that stamps generatedAt into its
//     drawing reads stable across two plain runs and passes keyed. Control: the same stamp under another name reads
//     "differs between two plain runs". The files are put back byte for byte.
// The entry names a rows tool may import (steps.mjs ROWS_ENTRY_EXPORTS) are data on the real fleet, never functions.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { rmSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { crewTool, marksTool, rowsFixture } from './rows-fixture.test-support.mjs';
import { ROWS_ENTRY_EXPORTS } from './steps.mjs';

const fixture = rowsFixture({ name: 'cot-rows-trace' });
const { root, put, tableModule } = fixture;
const trace = (flags, extraEnv = {}) => {
  try {
    const out = execFileSync(process.execPath, [join(import.meta.dirname, 'rows-trace.mjs'), `--root=${root}`, `--table-module=${tableModule}`, ...flags],
      { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, NODE_OPTIONS: '', ...extraEnv } });
    return { rc: 0, out };
  } catch (error) { return { rc: error.status ?? 1, out: `${error.stdout ?? ''}${error.stderr ?? ''}` }; }
};
const withTool = (rel, text, run) => { const before = fixture.read(rel); put(rel, text); try { return run(); } finally { put(rel, before); } };

// R14
let result = trace(['--steps=crew', '--ids=a1,b1', '--coverage']);
assert.equal(result.rc, 0, `R14: a tool that stays in its closure passes:\n${result.out}`);
result = withTool('tools/gen-crew.mjs', crewTool({ head: "import { lookup } from '../src/vehicles/registry.ts';",
  body: 'const seat = (id) => lookup(id) + ANATOMY[id].turretRing;' }), () => trace(['--steps=crew', '--ids=a1,b1', '--coverage']));
assert.equal(result.rc, 1, 'R14 planted: a builder function run through a registry fails');
assert.match(result.out, /src\/vehicles\/profiles\/alpha\.ts alphaHook ran 2x after the fleet loaded/, `R14: it names the function:\n${result.out}`);
result = withTool('tools/gen-crew.mjs', crewTool({ mark: '' }), () => trace(['--steps=crew', '--ids=a1', '--coverage']));
assert.equal(result.rc, 1, 'R14 planted: a tool that never marks fails');
assert.match(result.out, /never called fleetLoaded\(\)/);

// R15
result = trace(['--steps=crew', '--ids=a1,b1', '--rows=anatomy:plateFits,eraPlates']);
assert.equal(result.rc, 0, `R15: the omitted fields move no crew row:\n${result.out}`);
assert.match(result.out, /rows crew anatomy:plateFits,eraPlates: [1-9]\d* numbers moved; does not follow/, 'R15: the move happened');
result = trace(['--steps=crew', '--ids=a1,b1', '--rows=anatomy']);
assert.equal(result.rc, 0, `R15: the whole table moves the crew rows, keyed:\n${result.out}`);
assert.match(result.out, /rows crew anatomy: \d+ numbers moved; follows on \d+ \(keyed\)/);
result = withTool('tools/gen-crew.mjs', crewTool({ body: 'const seat = (id) => ANATOMY[id].plateFits[0] + ANATOMY[id].turretRing;' }),
  () => trace(['--steps=crew', '--ids=a1,b1', '--rows=anatomy:plateFits']));
assert.equal(result.rc, 1, 'R15 planted: a tool reading an omitted field fails');
assert.match(result.out, /crew\[a1\] follows anatomy:plateFits, which its key does not hold/);
// the seat trace: a builder step whose build reads the crew rows
result = withTool('tools/gen-marks.mjs', marksTool('crew'), () => trace(['--steps=marking', '--ids=a1,b1', '--rows=crew']));
assert.equal(result.rc, 1, 'R15 seats: a builder step following the rowReadsOnly crew rows fails');
assert.match(result.out, /marks\[a1\] follows crew, which its key does not hold/);
result = withTool('tools/gen-marks.mjs', marksTool('crew'), () => trace(['--steps=marking', '--ids=a1,b1', '--rows=crew'],
  { COT_ROWS_FIXTURE_STEPS: JSON.stringify({ marking: { rowReads: ['crew'] } }) }));
assert.equal(result.rc, 0, `R15 seats: naming them in its rowReads passes:\n${result.out}`);
result = trace(['--steps=marking', '--ids=a1,b1', '--rows=crew']);
assert.equal(result.rc, 0, `R15 seats: a builder step whose rows ignore them passes:\n${result.out}`);
// R17: a drawing process the hooks never reach, judged by the files it writes
const drawn = () => fixture.read('public/icons/a1.json');
const committedDrawing = drawn(), crewBefore = fixture.read('src/vehicles/crew.generated.ts');
result = trace(['--steps=page', '--ids=a1,b1', '--rows=crew']);
assert.equal(result.rc, 1, `R17: a page that draws the moved crew rows without naming them fails:\n${result.out}`);
assert.match(result.out, /file public\/icons\/a1\.json follows crew, which its key does not hold/, 'R17: judged by the file it wrote');
assert.equal(drawn(), committedDrawing, 'R17: the files it wrote are put back');
result = trace(['--steps=page', '--ids=a1,b1', '--rows=crew'], { COT_ROWS_FIXTURE_STEPS: JSON.stringify({ page: { rowReads: ['crew'] } }) });
assert.equal(result.rc, 0, `R17 control: naming crew, it passes:\n${result.out}`);
assert.match(result.out, /rows page crew: \d+ numbers moved; follows on \d+ \(keyed\)/, 'R17 control: it follows, keyed');
assert.equal(fixture.read('src/vehicles/crew.generated.ts'), crewBefore, 'R17: the moved table is put back on disk, byte for byte');

// R18: a drawing stamped with its run's clock
const stampedDraw = (key) => ["import { mkdirSync, writeFileSync } from 'node:fs';",
  "import { createTank } from '../src/vehicles/tankFactory.ts';",
  "mkdirSync('public/icons', { recursive: true });",
  `for (const id of process.argv[2].split(',')) writeFileSync(\`public/icons/\${id}.json\`, JSON.stringify({ ${key}: process.hrtime.bigint().toString(), crew: createTank(id).crew }));`, ''].join('\n');
const pageKeyed = { COT_ROWS_FIXTURE_STEPS: JSON.stringify({ page: { rowReads: ['crew'] } }) };
result = withTool('tools/page-draw.mjs', stampedDraw('generatedAt'), () => trace(['--steps=page', '--ids=a1,b1', '--rows=crew'], pageKeyed));
assert.equal(result.rc, 0, `R18: a generatedAt stamp is masked:\n${result.out}`);
assert.match(result.out, /rows page crew: \d+ numbers moved; follows on \d+ \(keyed\)/, 'R18: the moved rows are still judged');
assert.equal(drawn(), committedDrawing, 'R18: the stamped files are put back byte for byte');
result = withTool('tools/page-draw.mjs', stampedDraw('stamp'), () => trace(['--steps=page', '--ids=a1,b1', '--rows=crew'], pageKeyed));
assert.equal(result.rc, 1, 'R18 control: a stamp under another name is not masked');
assert.match(result.out, /file public\/icons\/a1\.json differs between two plain runs \(not judged\)/, 'R18 control: reported unstable');
assert.equal(drawn(), committedDrawing, 'R18 control: put back');

// the unstable control
result = withTool('tools/gen-crew.mjs', crewTool({ body: 'const seat = () => Math.random();' }), () => trace(['--steps=crew', '--ids=a1', '--rows=aux']));
assert.match(result.out, /differs between two plain runs \(not judged\)/, 'R15: rows that differ between plain runs are reported');
// unnamed: every module table the crew rows do not key
result = trace(['--steps=crew', '--ids=a1', '--rows=unnamed']);
assert.equal(result.rc, 0, `R15 unnamed:\n${result.out}`);
assert.match(result.out, /rows crew aux: /);

// the entry names a rows tool may import are data
for (const [file, exported] of Object.entries(ROWS_ENTRY_EXPORTS)) {
  const module = await import(pathToFileURL(join(import.meta.dirname, '../..', file)).href);
  for (const name of exported) {
    assert.ok(name in module, `${file} exports ${name}`);
    assert.notEqual(typeof module[name], 'function', `${file} ${name} is data, not a function`);
  }
}

rmSync(root, { recursive: true, force: true });
rmSync(fixture.cacheDir, { recursive: true, force: true });
console.log('changed-only rows-trace.selftest: PASS (R14 coverage passes its closure, fails a builder hook and an unmarked tool; '
  + 'R15 omitted fields unread, whole table keyed, a planted omitted read fails, the seat trace fails an unnamed reader; '
  + `R17 a page process drawing moved rows on disk fails unnamed, passes named, its files put back; `
  + `R18 a generatedAt stamp is masked, control: another stamp reads unstable; ${Object.values(ROWS_ENTRY_EXPORTS).flat().length} entry names are data)`);
