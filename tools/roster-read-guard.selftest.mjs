// (arch-25) tools/roster-read-guard.mjs, which run-selftests preloads into every receipt child: a process that reads the
// tank roster before the fleet registered fails naming the cause; one that registers it first reads the whole roster
// through every export (TANK_CATALOGS included); a file marked "roster-guard: partial roster on purpose" reads the base
// list; the guard rewrites specs.ts's current declarations (it refuses one it no longer finds). Control: without the
// preload the planted read sees 5 ids and passes. First-party tooling: Kevin B. Liu.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { OPT_OUT, ROSTER_ARRAYS, guardSpecsSource } from './roster-read-guard.mjs';
import { SELFTEST_ROSTER_GUARD } from './run-selftests.mjs';

const root = resolve(import.meta.dirname, '..');
const specs = pathToFileURL(join(root, 'src/vehicles/specs.ts')).href;
const registration = pathToFileURL(join(root, 'src/vehicles/fleetRegistration.ts')).href;
const dir = mkdtempSync(join(tmpdir(), 'cot-roster-guard-'));
const write = (name, text) => { const file = join(dir, name); writeFileSync(file, text); return file; };
// the receipt's children get the preload the runner gives every receipt; the control strips it
const withGuard = { ...process.env, NODE_OPTIONS: `${(process.env.NODE_OPTIONS ?? '').replace(SELFTEST_ROSTER_GUARD, '')} ${SELFTEST_ROSTER_GUARD}`.trim() };
const withoutGuard = { ...process.env, NODE_OPTIONS: (process.env.NODE_OPTIONS ?? '').replace(SELFTEST_ROSTER_GUARD, '').trim() };
const run = (file, env) => spawnSync(process.execPath, [file], { cwd: root, env, encoding: 'utf8' });
try {
  // the planted receipt: specs.ts alone, the roster read
  const planted = write('planted.mjs', `const { ALL_TANK_IDS } = await import('${specs}');\nconsole.log('read', ALL_TANK_IDS.length);\n`);
  const caught = run(planted, withGuard);
  assert.equal(caught.status, 1, `the planted read fails under the guard\n${caught.stdout}${caught.stderr}`);
  assert.match(caught.stderr, /roster read before the fleet registered: ALL_TANK_IDS\.length by file:\/\/\S+planted\.mjs \(specs\.ts alone lists 5 ids\)/, 'and names the cause and the reader');
  assert.match(caught.stderr, /fleetRegistration\.ts/, 'and the way to register first');
  // control: the same file without the preload reads the 5 base ids and passes
  const missed = run(planted, withoutGuard);
  assert.deepEqual([missed.status, missed.stdout.trim()], [0, 'read 5'], `control: without the guard the planted read passes on 5 ids\n${missed.stderr}`);
  // the fleet registered first: every export reads the whole roster
  const registered = write('registered.mjs', [`await import('${registration}');`,
    `const s = await import('${specs}');`,
    `console.log(JSON.stringify({ ${ROSTER_ARRAYS.map((name) => `${name}: s.${name}.length`).join(', ')}, catalogs: Object.values(s.TANK_CATALOGS).map((ids) => ids.length), spread: [...s.ALL_TANK_IDS].length, isArray: Array.isArray(s.ALL_TANK_IDS), alias: s.TANK_CATALOGS.bots === s.PRODUCTION_TANK_IDS && s.TANK_CATALOGS.release === s.ALL_TANK_IDS }));`].join('\n'));
  const full = run(registered, withGuard);
  assert.equal(full.status, 0, `the fleet registered first reads freely\n${full.stderr}`);
  const counts = JSON.parse(full.stdout);
  assert.ok(counts.ALL_TANK_IDS > 100 && counts.spread === counts.ALL_TANK_IDS && counts.isArray, `the whole roster (${counts.ALL_TANK_IDS} ids)`);
  assert.ok(Object.values(counts).every((value) => value !== 5), `no export reads the base list once registered: ${full.stdout.trim()}`);
  assert.equal(counts.alias, true, 'an alias stays the same object through the guard (the bot catalog is the production catalog)');
  // a spec pack imported on its own registers its ids (registration code under src/vehicles), and only a reader fails
  const pack = pathToFileURL(join(root, 'src/vehicles/modern3Specs.ts')).href;
  const packOnly = run(write('pack.mjs', `await import('${pack}');\nconsole.log('registered a pack');\n`), withGuard);
  assert.equal(packOnly.status, 0, `a pack registering on its own passes the guard\n${packOnly.stderr}`);
  const packThenRead = run(write('packread.mjs', `await import('${pack}');\nconst { ALL_TANK_IDS } = await import('${specs}');\nconsole.log(ALL_TANK_IDS.length);\n`), withGuard);
  assert.equal(packThenRead.status, 1, 'a reader after a lone pack (the roster still unsealed) fails');
  // the opt-out marker in the file itself
  const marked = write('marked.mjs', `// ${OPT_OUT}: this check reads the base list\nconst { ALL_TANK_IDS } = await import('${specs}');\nconsole.log('read', ALL_TANK_IDS.length);\n`);
  const optOut = run(marked, withGuard);
  assert.deepEqual([optOut.status, optOut.stdout.trim()], [0, 'read 5'], `a marked file reads the base list on purpose\n${optOut.stderr}`);
} finally {
  rmSync(dir, { recursive: true, force: true });
}

// the rewrites hold specs.ts's current declarations, and refuse a moved one rather than guard nothing
const specsText = readFileSync(join(root, 'src/vehicles/specs.ts'), 'utf8');
const guarded = guardSpecsSource(specsText);
for (const name of [...ROSTER_ARRAYS, 'TANK_CATALOGS']) {
  assert.ok(!new RegExp(`^export const ${name}\\b`, 'm').test(guarded) && guarded.includes(`__guarded_${name} as ${name}`), `${name} exported guarded`);
}
assert.throws(() => guardSpecsSource(specsText.replace(/^export const ALL_TANK_IDS\b/m, 'export let ALL_TANK_IDS')), /update the guard/,
  'a declaration the guard no longer finds is refused');
assert.ok(guarded.includes("export function finalizeFirstPartyRoster(): void {\n  globalThis.__cotRosterPhase = 'sealed';"), 'the roster seals when it is finalized');
assert.throws(() => guardSpecsSource(specsText.replace('export function finalizeFirstPartyRoster(): void {', 'export function sealRoster(): void {')), /update the guard/,
  'a moved finalize is refused');

console.log('roster-read-guard.selftest: PASS (a planted read fails naming the cause; registered first, every export reads the whole '
  + 'roster; the opt-out reads 5; without the guard the planted read passes on 5)');
