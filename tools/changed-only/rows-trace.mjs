#!/usr/bin/env node
// Runtime proofs of the rows keys (arch-30; steps.mjs `keys: 'rows'` and TABLES `rowReadsOnly`). It runs the steps' tools for
// real and writes their outputs (it puts each step's output files back after a moved run): run it in a scratch tree.
// First-party tooling: Kevin B. Liu.
//
//   node tools/changed-only/rows-trace.mjs --root=<tree> --steps=crewSeats --ids=kf51_u,mbt70 --coverage
//   node tools/changed-only/rows-trace.mjs --root=<tree> --steps=crewSeats --ids=... --rows=unnamed
//   node tools/changed-only/rows-trace.mjs --root=<tree> --ids=... --rows=crewSeats          # the seat trace (--seats)
//   node tools/changed-only/rows-trace.mjs --root=<tree> --steps=crewSeats --ids=... --rows=combatAnatomy:plateFits,eraPlates
//   [--table-module=<fixture step table>] [--json=<out>]
//
// --coverage: a rows step's tool runs under NODE_V8_COVERAGE and calls fleetLoaded() (fleet-loaded.mjs) once its imports
// are done. Every function that runs after that mark must lie in the step's tool closure (tool'), the tables its rows
// key or what those tables import, or outside the repository. A builder's code, an entry's, or a core module beyond
// tool' running then fails: the rows key cannot see it. A process that runs repository code and never marks fails.
// --rows=<table>[:<field>,...][;...]: each step runs on the ids plain twice and once with the table's rows moved on disk
// (rows-move.mjs: every non-integer number +0.01, or only under those fields; the file put back after the run), so the
// tool, its children and a GPU step's page read the same moved rows. What a step writes is judged: its table rows and the
// bytes of its files and `writes` (icons' images and drawings), each put back after every run. An output that follows the
// move must be keyed: the table, or a projection of it that keeps every moved field. An output that differs between the
// two plain runs is reported, never judged; a written JSON file is compared with its generatedAt stamps masked. `unnamed` moves, for each step, every module or json table its rows do not
// key, one at a time. A step's own output tables are never moved for it. A GPU step (name it in --steps) runs inside a
// render hold (with-capture-lock).
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { computeState, readRows } from './fingerprint.mjs';
import { expandGlobs } from './globs.mjs';
import { moveTableOnDisk, writtenDigest } from './rows-move.mjs';

const args = process.argv.slice(2);
const value = (name) => args.find((arg) => arg.startsWith(`--${name}=`))?.slice(name.length + 3);
const root = resolve(value('root') ?? process.cwd());
const tableModule = value('table-module') ? resolve(value('table-module')) : null;
const table = tableModule ? await import(pathToFileURL(tableModule).href) : await import('./steps.mjs');
const STEPS = table.STEPS, TABLES = table.TABLES;
const env = { ...process.env, NODE_OPTIONS: '' };
const state = computeState({ root, steps: STEPS, env, ...(table.CONFIG ? { config: table.CONFIG } : {}),
  rows: readRows(root, env, tableModule) });
const ids = (value('ids') ?? state.ids.slice(0, 2).join(',')).split(',').filter(Boolean);
const names = value('steps')?.split(',') ?? STEPS.filter((step) => step.device === 'cpu').map((step) => step.name);
const problems = [], report = { root, ids, coverage: {}, rows: {} };

/** Run one step's tool on the ids with extra env (a GPU step inside a render hold: its page draws); resolves to { error, stderr }. */
const run = (step, extra) => new Promise((done) => {
  const command = ['nice', '-n', '10', process.execPath, step.tool, ...step.flags, ...step.scoped(ids)];
  const held = step.device === 'gpu' ? [process.execPath, join(root, 'tools/with-capture-lock.mjs'), '--lock-class=render', '--place=rows-trace', '--', ...command] : command;
  execFile(held[0], held.slice(1), {
    cwd: root, maxBuffer: 256 * 1024 * 1024, timeout: 3_600_000,
    env: { ...process.env, NODE_OPTIONS: '--max-old-space-size=4096', ...extra },
  }, (error, stdout, stderr) => done({ error: error ? `exit ${error.code ?? 1}: ${String(stderr).trim().split('\n').slice(-2).join(' / ')}` : null, stderr: String(stderr) }));
});
const hashOf = (path) => (existsSync(path) ? createHash('sha256').update(readFileSync(path)).digest('hex').slice(0, 16) : 'absent');
/** What a run wrote, as compared between runs: JSON with its generatedAt stamps masked (rows-move.mjs writtenDigest). */
const digestOf = (path) => (existsSync(path) ? writtenDigest(path, readFileSync(path)) : 'absent');
const rowsOf = (step) => {
  const all = readRows(root, env, tableModule).rows;
  return step.outputs.flatMap((name) => ids.map((id) => [`${name}[${id}]`, all[name]?.[id] ?? 'absent']));
};

// ---------------------------------------------------------------- --coverage
if (args.includes('--coverage')) {
  // coverage names scripts by their real path (a temporary root under /var is /private/var on macOS)
  const realRoot = realpathSync(root);
  for (const name of names) {
    const entry = state.steps[name], step = entry.step;
    if (entry.keys !== 'rows') { problems.push(`${name}: not keyed on its rows (${entry.rowsRefused?.join('; ') || 'keys is not rows'})`); continue; }
    const named = new Set(entry.rowTables.map((row) => row.split('!')[0]));
    const allowed = new Set([...entry.toolFiles, step.tool, ...state.partition.tableImports,
      ...Object.entries(TABLES).filter(([tableName]) => named.has(tableName) || step.outputs.includes(tableName))
        .flatMap(([, declaration]) => expandGlobs(root, declaration.files))]);
    const dir = mkdtempSync(join(tmpdir(), `cot-rows-coverage-${name}-`));
    const { error, stderr } = await run(step, { NODE_V8_COVERAGE: dir, COT_ROWS_TRACE: '1' });
    if (error) { problems.push(`${name}: ${error}`); rmSync(dir, { recursive: true, force: true }); continue; }
    const marks = new Map([...stderr.matchAll(/\[rows-trace\] fleet loaded pid=(\d+) at=(\d+)/g)].map((match) => [match[1], Number(match[2])]));
    const files = readdirSync(dir).map((file) => /^coverage-(\d+)-(\d+)-(\d+)\.json$/.exec(file)).filter(Boolean)
      .map(([file, pid, at]) => ({ file, pid, at: Number(at) }));
    const outside = new Map();
    let judged = 0;
    for (const { file, pid, at } of files) {
      const scripts = JSON.parse(readFileSync(join(dir, file), 'utf8')).result ?? [];
      const repoScripts = scripts.filter((script) => script.url.startsWith('file:'))
        .map((script) => ({ ...script, rel: relative(realRoot, fileURLToPath(script.url)) }))
        .filter((script) => !script.rel.startsWith('..') && !script.rel.startsWith('node_modules/'));
      if (!repoScripts.length) continue;
      if (!marks.has(pid)) { problems.push(`${name}: process ${pid} ran repository code and never called fleetLoaded()`); marks.set(pid, Infinity); continue; }
      if (at <= marks.get(pid)) continue; // the load
      judged++;
      for (const script of repoScripts) {
        if (allowed.has(script.rel)) continue;
        for (const fn of script.functions) {
          if (!(fn.ranges[0]?.count > 0)) continue;
          const key = `${script.rel} ${fn.functionName || '<module body>'}`;
          outside.set(key, (outside.get(key) ?? 0) + fn.ranges[0].count);
        }
      }
    }
    if (!judged && !problems.some((line) => line.startsWith(`${name}: process`))) problems.push(`${name}: no coverage after fleetLoaded() (did the tool mark?)`);
    for (const [key, count] of outside) problems.push(`${name}: ${key} ran ${count}x after the fleet loaded, outside its tool closure and keyed tables`);
    report.coverage[name] = { processes: marks.size, judged, outside: [...outside.keys()] };
    rmSync(dir, { recursive: true, force: true });
    console.log(`[rows-trace] coverage ${name}: ${judged} work file(s), ${outside.size} outside`);
  }
}

// ---------------------------------------------------------------- --rows
const moves = value('rows');
if (moves) {
  for (const name of names) {
    const entry = state.steps[name], step = entry.step;
    const keyed = entry.rowTables;
    const plan = moves === 'unnamed'
      ? Object.keys(TABLES).filter((tableName) => ['module', 'json'].includes(TABLES[tableName].kind) && !step.outputs.includes(tableName)
        && !keyed.some((row) => row.split('!')[0] === tableName)).map((tableName) => ({ table: tableName, fields: null }))
      : moves.split(';').map((move) => { const [tableName, fields] = move.split(':'); return { table: tableName, fields: fields ? fields.split(',') : null }; })
        .filter((move) => !step.outputs.includes(move.table));
    // What the step writes: its tables' rows, and the bytes of its files and `writes` (icons' images and drawings).
    // A snapshot of them is taken once and put back after every run, so each run starts from the tree as found.
    const written = () => [...new Set([...entry.outputFiles, ...expandGlobs(root, step.writes ?? [])])].sort();
    const backup = mkdtempSync(join(tmpdir(), `cot-rows-written-${name}-`));
    const before = new Map(written().map((file) => [file, hashOf(join(root, file))]));
    for (const file of before.keys()) { mkdirSync(dirname(join(backup, file)), { recursive: true }); copyFileSync(join(root, file), join(backup, file)); }
    const restoreWritten = () => {
      for (const file of written()) {
        if (!before.has(file)) rmSync(join(root, file), { force: true });
        else if (hashOf(join(root, file)) !== before.get(file)) copyFileSync(join(backup, file), join(root, file));
      }
      for (const file of before.keys()) if (!existsSync(join(root, file))) copyFileSync(join(backup, file), join(root, file));
    };
    const outputsOf = () => [...rowsOf(step), ...written().map((file) => [`file ${file}`, digestOf(join(root, file))]),
      ...[...before.keys()].filter((file) => !existsSync(join(root, file))).map((file) => [`file ${file}`, 'absent'])];
    try {
      for (const move of plan) {
        const declaration = TABLES[move.table];
        if (!declaration || !['module', 'json'].includes(declaration.kind)) { problems.push(`${name}: ${move.table} is not a module or json table (only those can be moved)`); continue; }
        const label = `${move.table}${move.fields ? `:${move.fields.join(',')}` : ''}`;
        // What the step keys of the moved rows: the table, or a projection of it; a move of named fields only counts as keyed
        // where the projection keeps every one of them (the fields it omits are proven by moving them alone)
        const keys = keyed.some((row) => {
          const [base, omit = ''] = row.split('!omit=');
          return base === move.table && !(move.fields ?? []).some((field) => omit.split(',').includes(field));
        });
        const errors = [];
        errors.push((await run(step, {})).error); const plain1 = outputsOf(); restoreWritten();
        errors.push((await run(step, {})).error); const plain2 = outputsOf(); restoreWritten();
        const moved = await moveTableOnDisk(root, declaration, expandGlobs(root, declaration.files), move.fields);
        let after;
        try { errors.push((await run(step, {})).error); after = outputsOf(); }
        finally { moved.restore(); restoreWritten(); }
        const index = (list) => new Map(list);
        const differ = (a, b) => { const other = index(b); return [...new Set([...a.map(([key]) => key), ...b.map(([key]) => key)])]
          .filter((key) => index(a).get(key) !== other.get(key)); };
        const unstable = differ(plain1, plain2), follows = differ(plain1, after).filter((key) => !unstable.includes(key));
        const failed = [...errors.filter(Boolean), ...unstable.map((key) => `${key} differs between two plain runs (not judged)`),
          ...(keys ? [] : follows.map((key) => `${key} follows ${label}, which its key does not hold`))];
        for (const line of failed) problems.push(`${name}: ${line}`);
        (report.rows[name] ??= {})[label] = { keys, follows, unstable, numbersMoved: moved.numbers };
        console.log(`[rows-trace] rows ${name} ${label}: ${moved.numbers} numbers moved; ${follows.length ? `follows on ${follows.length}` : 'does not follow'}${keys ? ' (keyed)' : ''}`);
      }
    } finally {
      restoreWritten();
      rmSync(backup, { recursive: true, force: true });
    }
  }
}

if (value('json')) writeFileSync(value('json'), `${JSON.stringify({ problems, report }, null, 1)}\n`);
for (const problem of problems) console.error(`[rows-trace] ${problem}`);
console.log(`[rows-trace] ${problems.length ? `FAIL (${problems.length})` : 'PASS'}: ${names.join(', ')} on ${ids.join(', ')}`);
if (problems.length) process.exitCode = 1;
