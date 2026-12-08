#!/usr/bin/env node
// browser-tree-cap.selftest: the browser guard's whole-tree cap only goes down (integ/278, Main's ruling 2026-11-25 14:12).
//
// 1. A launch's cap: the option, then COT_BROWSER_TREE_CAP_MB, then the ceiling; an ask above the ceiling is clamped
//    to it and logged once. The ceiling is the default 10240 MB, or a REVIEWED_TREE_CAPS row keyed by the guard label's
//    first word (the tool).
// 2. REVIEWED_TREE_CAPS is frozen, every row dated and reasoned; it is empty since guard-gpu-282 deleted the
//    battle-spike-census 16384 MB row (Main's ruling 2026-12-08: the census's rest of the tree peaked at 7093 MB).
// 3. battle-spike-census takes the default: no treeCapMb option, no COT_BROWSER_TREE_CAP_MB read, 10240 by its label.
// 4. No tracked tool or source asks a literal treeCapMb above the default (a reviewed raise is a table row, not an option).
// Reverted controls: the 277 browserGuardConfig (option/env win) returns 20000 for case 1 and fails here; the 281 table
// (the census row) gives the census label 16384 and fails cases 1 and 2.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { clampedTreeCapMb, DEFAULT_TREE_CAP_MB, REVIEWED_TREE_CAPS, treeCapCeilingMb } from './browser-launch.mjs';

const root = new URL('..', import.meta.url).pathname;
const asks = (guard, env = {}) => { const lines = []; const mb = clampedTreeCapMb(guard, { envCapMb: env.COT_BROWSER_TREE_CAP_MB, log: (line) => lines.push(line) }); return { mb, lines }; };

// 1. the clamp
assert.equal(DEFAULT_TREE_CAP_MB, 10240, 'the default tree cap is 10 GB');
assert.equal(asks({ label: 'my-probe' }).mb, 10240, 'no ask: the default');
assert.equal(asks({ label: 'my-probe', treeCapMb: 4096 }).mb, 4096, 'an option may lower it');
assert.equal(asks({ label: 'my-probe' }, { COT_BROWSER_TREE_CAP_MB: '8000' }).mb, 8000, 'the environment may lower it');
{
  const raised = asks({ label: 'my-probe', treeCapMb: 20000 });
  assert.equal(raised.mb, 10240, 'an option above the ceiling is clamped');
  assert.equal(raised.lines.length, 1, 'and logged');
  assert.match(raised.lines[0], /20000 MB asked, clamped to 10240 MB/);
  assert.equal(asks({ label: 'my-probe', treeCapMb: 20000 }).lines.length, 0, 'once per label and ask');
}
assert.equal(asks({ label: 'my-probe-env' }, { COT_BROWSER_TREE_CAP_MB: '30000' }).mb, 10240, 'the environment cannot raise it');
const census = 'battle-spike-census steinburg:standard 7v7';
assert.equal(treeCapCeilingMb(census), 10240, 'the census: the default (its row is deleted)');
assert.equal(asks({ label: census }).mb, 10240, 'the census with no ask: the default');
assert.equal(asks({ label: census, treeCapMb: 16384 }).mb, 10240, 'the census cannot ask for its old row');
assert.equal(treeCapCeilingMb(undefined), 10240, 'an unlabelled launch: the default');
{
  const table = Object.freeze({ 'some-tool': Object.freeze({ mb: 12288, reason: '2026-12-08: a receipt row' }) });
  assert.equal(treeCapCeilingMb('some-tool a b', table), 12288, 'a row: its ceiling, keyed by the label\'s first word');
  assert.equal(treeCapCeilingMb('some-tool-copy a', table), 10240, 'the key is the first word, exactly');
}

// 2. the table
assert.ok(Object.isFrozen(REVIEWED_TREE_CAPS), 'the table is frozen');
assert.deepEqual(Object.keys(REVIEWED_TREE_CAPS), [], 'no reviewed raise (a new row is Main\'s or Kevin\'s ruling)');
for (const [key, row] of Object.entries(REVIEWED_TREE_CAPS)) {
  assert.ok(Object.isFrozen(row), `${key}: its row is frozen`);
  assert.ok(row.mb > DEFAULT_TREE_CAP_MB, `${key}: a row raises the cap (or it is no row)`);
  assert.match(row.reason, /^\d{4}-\d{2}-\d{2}: \S/, `${key}: its reason is dated`);
}

// 3. the census takes the default
{
  const source = readFileSync(new URL('./battle-spike-census.mjs', import.meta.url), 'utf8');
  assert.doesNotMatch(source, /COT_BROWSER_TREE_CAP_MB/, 'battle-spike-census reads no tree cap from the environment');
  assert.doesNotMatch(source, /treeCapMb\s*:/, 'battle-spike-census passes no tree cap option');
}

// 4. no literal raise anywhere
{
  let out = '';
  try {
    out = execFileSync('git', ['grep', '-n', '-I', '-E', 'treeCapMb\\s*:\\s*[0-9_]+', '--', 'api', 'scripts', 'server', 'src', 'tools'], { cwd: root, encoding: 'utf8' });
  } catch (error) { if (error.status !== 1) throw error; }
  const over = out.split('\n').filter(Boolean).filter((line) => Number(line.match(/treeCapMb\s*:\s*([0-9_]+)/)[1].replaceAll('_', '')) > DEFAULT_TREE_CAP_MB);
  assert.deepEqual(over, [], 'no tracked source asks a tree cap above the default');
}

console.log('browser-tree-cap.selftest: PASS (asks above the ceiling clamp and log; no reviewed row; battle-spike-census at the default; no literal raise)');
