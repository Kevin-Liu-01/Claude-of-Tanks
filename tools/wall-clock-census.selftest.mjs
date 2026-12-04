// wall-clock-census.selftest.mjs — the receipts whose verdict depends on wall time are listed and declared
// (tools/wall-clock-census.mjs, arch-38). Pass rules, written before measuring (~/cot-lanes/arch-governance/r38/PASS-RULES.md):
// CE1 one planted snippet per form (K1-K5) is detected; pacing snippets (a sleep in a poll, a setInterval pump, a time only
//     printed, a fake timer's own method, a loop that only lets time pass) are not.
// CE2 the forms Main named are found: matchSessionEntryReports' (K1, K2) and rowsReadStop's until (K2), as they stood.
// CE4 the ledger (tools/wall-clock-census.json) equals the detection and only shrinks: planted, a new receipt with a
//     watchdog is undeclared, a declared one that gained a form grew, and a row whose receipt lost every form is gone.
// (CE3, precision, was measured by hand once: 22 of 25 seeded lines were real verdicts; r38/PASS-RULES.md.)
// First-party tooling: Kevin B. Liu.
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { census, detect, KINDS, ledgerDrift, readLedger } from './wall-clock-census.mjs';

const root = resolve(import.meta.dirname, '..');
const kinds = (text) => detect(text).map((entry) => entry.kind);

// CE1: each form
const FORMS = {
  K1: "const watchdog = setTimeout(() => { console.error('stuck'); process.exit(1); }, 120_000);",
  K2: "while (!ready()) { if (Date.now() - started > timeoutMs) throw new Error('timeout'); await sleep(10); }",
  K3: "const run = spawnSync(process.execPath, ['tool.mjs'], {\n  encoding: 'utf8',\n  timeout: 60_000,\n});",
  K4: "await Promise.race([work, new Promise((_, reject) => setTimeout(() => reject(new Error('late')), 2000))]);",
  K5: "const waited = performance.now() - from;\nassert.ok(waited < 500, 'fast enough');",
};
for (const [kind, snippet] of Object.entries(FORMS)) assert.ok(kinds(snippet).includes(kind), `CE1: the ${kind} snippet (${KINDS[kind]}) is detected`);
// (arch-38, Main 2026-12-03) the measurement inside the assert itself is K5 too
assert.ok(kinds("const started = Date.now();\nawait stop();\nassert.ok(Date.now() - started < 380, 'stopped at its cap');").includes('K5'), 'CE1: an inline elapsed assert is K5');
assert.ok(kinds('assert.ok(performance.now() - startedAt < 2000);').includes('K5'), 'CE1: an inline performance.now() elapsed assert is K5');
const deadlineLoop = 'async function within(ms, test) {\n  const end = Date.now() + ms;\n  while (Date.now() < end) { if (test()) return true; await sleep(5); }\n  return false;\n}';
assert.ok(kinds(deadlineLoop).includes('K2'), 'CE1: a wait bounded by a wall deadline (rowsReadStop\'s within) is K2');
// (arch-38 35/n) the same wait written as a difference: cpu-burners' goneWithin
assert.ok(kinds('const gone = async (pids, limitMs) => {\n  const started = Date.now();\n  while (Date.now() - started <= limitMs) {\n    if (!pids.some(alive)) return Date.now() - started;\n    await sleep(20);\n  }\n  return null;\n};').includes('K2'), 'CE1: a wait bounded by a wall difference (cpu-burners\' goneWithin) is K2');
assert.ok(kinds("setTimeout(function () { process.exit(1); }, 5000);").includes('K1'), 'CE1: a watchdog written as setTimeout(function () {...}) is K1 (the fake-method rule leaves it)');
// CE1 controls: pacing, never a verdict
const PACING = {
  'a sleep in a poll': 'const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));\nawait sleep(10);',
  'a setInterval pump': 'const pump = setInterval(() => session.update(performance.now(), 1 / 60), 16);',
  'a time only printed': "const took = performance.now() - from;\nconsole.log(`took ${took} ms`);",
  "a fake timer's own method": 'const timers = {\n  setTimeout(callback, delay) { queue.push({ callback, delay }); return queue.length; },\n};',
  'a loop that only lets time pass': 'while (performance.now() < until + 1500) await new Promise((resolve) => requestAnimationFrame(resolve));',
  'a comment naming a timeout': '// setTimeout(() => process.exit(1), 5000) was the old watchdog',
  // (the arch-38 review) a regex's exec and a page's goto are no child call; an unref'd abort timer is no watchdog
  "a regex's exec near a timeout": "const hit = /x/.exec(line);\nawait page.goto(url, { timeout: 30_000 });",
  "a browser page's goto": "const page = await browser.newPage();\nawait page.goto(url, { timeout: 30_000 });",
  // (arch-38 10/n) a fake timer's own method inside an object literal, mid-line
  // (a stand-in's throw within the window: the old method rule, at a line's start only, read it as a watchdog)
  'an inline fake timer method': "const fake = { now: () => 0, setTimeout(fn) { timers.set(1, fn); return 1; }, clearTimeout(id) { timers.delete(id); },\n  post: { render() { if (broken) throw Error('render'); } } };",
  "an unref'd abort timer": "setTimeout(() => ac.abort(), 5000).unref();\ntry { await fetch(url, { signal: ac.signal }); } catch (error) {\n  throw error;\n}",
};
for (const [name, snippet] of Object.entries(PACING)) assert.deepEqual(kinds(snippet), [], `CE1 control: ${name} is not a wall-clock verdict`);

// CE2: the forms Main named, as they stood before arch-38 converted them (embedded: the receipts change as they convert)
const ENTRY_REPORTS = [
  "const watchdog = setTimeout(() => { console.error(`matchSessionEntryReports.selftest: stuck at ${stage}`); process.exit(1); }, 120_000);",
  'watchdog.unref();',
  'const until = async (predicate, label, timeoutMs = 8000) => {',
  '  const started = Date.now();',
  "  while (!predicate()) { if (Date.now() - started > timeoutMs) throw new Error(`timeout: ${label}`); await sleep(10); }",
  '};',
].join('\n');
const ROWS_READ_UNTIL = [
  'async function until(test, ms, step = 25) {',
  '  const end = Date.now() + ms;',
  '  while (Date.now() < end) { if (test()) return true; await sleep(step); }',
  '  return test();',
  '}',
].join('\n');
assert.deepEqual([...new Set(kinds(ENTRY_REPORTS))], ['K1', 'K2'], 'CE2: matchSessionEntryReports as it stood (its watchdog and its waitFor)');
assert.deepEqual([...new Set(kinds(ROWS_READ_UNTIL))], ['K2'], 'CE2: rowsReadStop\'s until as it stood');
const found = census(root);

// CE4: the ledger is the detection
const ledger = readLedger(root);
assert.deepEqual(ledgerDrift(found, ledger), { undeclared: [], gone: [], grew: [] },
  'CE4: every receipt judged by wall time is declared, each with its forms (node tools/wall-clock-census.mjs --check names the difference)');
for (const [file, row] of Object.entries(ledger.receipts)) {
  assert.ok(row.status === 'owed' || (row.status === 'kept' && row.reason), `CE4: ${file} is owed, or kept with its reason`);
}
// planted: a new receipt, a declared one gaining a form, a declared one converted
const planted = { ...found, 'tools/new.selftest.mjs': detect(FORMS.K1) };
assert.deepEqual(ledgerDrift(planted, ledger).undeclared, ['tools/new.selftest.mjs'], 'CE4 planted: a new receipt with a watchdog is undeclared');
const someOwed = Object.keys(ledger.receipts).find((file) => !ledger.receipts[file].kinds.includes('K5'));
const gained = { ...found, [someOwed]: [...found[someOwed], ...detect(FORMS.K5)] };
assert.deepEqual(ledgerDrift(gained, ledger).grew, [{ file: someOwed, kinds: ['K5'] }], 'CE4 planted: a declared receipt that gained a form grew');
const converted = { ...found };
delete converted[someOwed];
assert.deepEqual(ledgerDrift(converted, ledger).gone, [someOwed], 'CE4 planted: a converted receipt\'s row must leave the ledger');

const owed = Object.values(ledger.receipts).filter((row) => row.status === 'owed').length;
console.log(`wall-clock-census.selftest: PASS (${Object.keys(found).length} receipts judged by wall time, ${owed} owed and `
  + `${Object.keys(found).length - owed} kept; each form detected, ${Object.keys(PACING).length} pacing shapes not; planted: new, grown and converted rows caught)`);
