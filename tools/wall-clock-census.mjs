#!/usr/bin/env node
// wall-clock-census.mjs — the receipts whose verdict depends on wall time (arch-38, Main 2026-12-02: on a shared 18-core
// Mac with 8 lanes running suites at once, a fixed number of seconds turns into a red that is the machine's, not the
// product's; the load class in TESTS-OWED). It lists every *.selftest.mjs where a fixed wall limit decides the verdict:
//   K1 watchdog: a setTimeout whose callback exits non-zero, throws or rejects (the whole receipt's wall limit);
//   K2 deadline: a `now() - start > limit` test that throws, rejects, fails or exits;
//   K3 child wall timeout: a `timeout:` option on a spawned child (spawnSync, execFileSync, execSync, exec, spawn);
//   K4 race: Promise.race against a timer that rejects;
//   K5 elapsed verdict: an assert on a value measured as a now() difference.
// A timer that only paces work (a sleep in a poll, a setInterval pump) or a time that is only printed is not the class.
// The census is a lower bound: a time measured in another process and asserted here (capture-lock-reentry's `nested.ms`)
// reads like the logical times receipts assert (a battle clock, a fake clock's age, a timeline's ms), which are not the
// class, so K5 counts only a wall time this file measures itself. (arch-38: widening K5 to any `*Ms < N` assert flagged 50
// more receipts, most of them logical clocks.)
// The ledger (tools/wall-clock-census.json) declares each flagged receipt: `owed` (to convert: events or logical ticks,
// a CPU budget, or the STARVED verdict, tools/selftest-verdict.mjs) or `kept` with its reason. It only shrinks:
// tools/wall-clock-census.selftest.mjs fails on a receipt flagged and not declared, and on a declared one no longer flagged.
//
//   node tools/wall-clock-census.mjs            the census: each flagged receipt with its forms and lines
//   node tools/wall-clock-census.mjs --json     machine-readable
//   node tools/wall-clock-census.mjs --check    exit 1 when the detection and the ledger differ
// First-party tooling: Kevin B. Liu.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

export const LEDGER = 'tools/wall-clock-census.json';
export const KINDS = Object.freeze({
  K1: 'watchdog: a timer that ends the receipt red',
  K2: 'deadline: now() - start past a fixed limit ends it red',
  K3: 'child wall timeout: a spawned child killed after fixed seconds',
  K4: 'race: Promise.race against a rejecting timer',
  K5: 'elapsed verdict: an assert on a measured wall time',
});

const NOW = /\b(?:Date|performance)\.now\(\)/;
/** A statement that ends the receipt red (or rejects/throws out of a wait). */
const FAILS = /process\.exit\(\s*(?:[1-9]\d*|code|[A-Z_]+)\s*\)|\bthrow\b|\breject\(|assert\.fail\(|process\.exitCode\s*=\s*[1-9]/;
// a child_process call, named or on its module (`cp.spawnSync(`); never a method of another object (`/x/.exec(`, `page.goto(`)
const CHILD_CALL = /(?:(?<![.\w])|\b(?:child_process|childProcess|cp)\.)(?:spawnSync|execFileSync|execSync|execFile|exec|spawn)\(/;

/**
 * The code of each line with its comments dropped and its string literals blanked (a fixture's source held in a string,
 * as a receipt's planted snippets are, is not that receipt's own wait). A template literal may span lines; its `${...}`
 * holes are code and stay.
 */
function codeLines(text) {
  const out = [];
  const stack = []; // open template literals ({ tpl: true }) and their `${` holes ({ braces })
  for (const line of text.split('\n')) {
    const inTemplate = () => stack.at(-1)?.tpl === true;
    if (!inTemplate()) {
      const trimmed = line.trimStart();
      if (trimmed.startsWith('//') || trimmed.startsWith('*') || trimmed.startsWith('/*')) { out.push(''); continue; }
    }
    let kept = '', quote = null; // quote: an open '...' or "..." (never spans lines)
    for (let i = 0; i < line.length; i++) {
      const ch = line[i], next = line[i + 1], top = stack.at(-1);
      if (top?.tpl) {
        if (ch === '\\') { kept += '  '; i++; }
        else if (ch === '`') { stack.pop(); kept += ch; }
        else if (ch === '$' && next === '{') { stack.push({ braces: 0 }); kept += '${'; i++; }
        else kept += ' ';
        continue;
      }
      if (quote) {
        if (ch === '\\') { kept += '  '; i++; }
        else if (ch === quote) { quote = null; kept += ch; }
        else kept += ' ';
        continue;
      }
      if (ch === '\'' || ch === '"') { quote = ch; kept += ch; continue; }
      if (ch === '`') { stack.push({ tpl: true }); kept += ch; continue; }
      if (top && !top.tpl && ch === '{') top.braces++;
      if (top && !top.tpl && ch === '}') {
        if (top.braces === 0) { stack.pop(); kept += ch; continue; }
        top.braces--;
      }
      if (ch === '/' && next === '/') break;
      kept += ch;
    }
    out.push(kept);
  }
  return out;
}

/** The wall-clock verdict forms in a receipt's source: [{ kind, line (1-based), text }]. */
export function detect(text) {
  const lines = codeLines(text);
  const found = [];
  const add = (kind, index) => { if (!found.some((entry) => entry.kind === kind && entry.line === index + 1)) found.push({ kind, line: index + 1, text: lines[index].trim().slice(0, 160) }); };
  const window = (index, after) => lines.slice(index, index + after + 1).join('\n');
  // names holding a measured wall time: `const waited = performance.now() - waitFrom`
  const elapsed = new Set();
  for (const line of lines) {
    const match = line.match(/\b(?:const|let|var)\s+(\w+)\s*=\s*(?:\(?\s*)?(?:Date|performance)\.now\(\)\s*-/);
    if (match) elapsed.add(match[1]);
  }
  lines.forEach((line, index) => {
    if (!line.trim()) return;
    // K1: setTimeout(() => { ... fails ... }, <delay>) within a few lines; a bare resolve is pacing
    // (a fake timer's own method, `setTimeout(callback, delay) {`, is a stand-in, not a timer: at the line's start or after
    // a comma or brace (an object literal's method), its parameters bare names, so `setTimeout(function () {` still counts)
    if (/\bsetTimeout\(/.test(line) && !/(?:^|[,{])\s*setTimeout\(\s*[\w$]+(?:\s*,\s*[\w$]+)*\s*\)\s*\{/.test(line)) {
      const body = window(index, 3).slice(window(index, 3).indexOf('setTimeout('));
      const callback = body.split(/,\s*[\w.]+\s*\)(?:\.unref\(\))?\s*;?\s*$/m)[0];
      if (FAILS.test(callback) && !/^\s*setTimeout\(\s*(?:resolve|r|done|next)\s*,/.test(body)) add('K1', index);
    }
    // K2: a now() difference compared to a limit, failing within the next two lines
    if (NOW.test(line) && /\bnow\(\)\s*-\s*[\w.]+\s*[<>]=?|[<>]=?\s*[\w.]+\s*-\s*(?:Date|performance)\.now\(\)|\bnow\(\)\s*[<>]=?\s*\w+/.test(line)
      && FAILS.test(window(index, 2))) add('K2', index);
    // K2: a wait bounded by a wall deadline (`while (Date.now() < end)`) that tests something on the way (a predicate in
    // its condition, or an `if` or `return` in its body): what it holds at the deadline is the verdict. A loop that only
    // lets a fixed time pass (frames, checkpoints) decides nothing.
    // (the difference form too, `while (Date.now() - started <= limit)`: cpu-burners' goneWithin, arch-38 35/n)
    if (/\b(?:while|for)\s*\(/.test(line) && /(?:Date|performance)\.now\(\)\s*(?:-\s*[\w.]+\s*)?[<>]=?\s*[\w.]+|[\w.]+\s*[<>]=?\s*(?:Date|performance)\.now\(\)/.test(line)
      && (/!\w|&&|\|\|/.test(line.slice(0, line.indexOf('{') >= 0 ? line.indexOf('{') : line.length)) || /\bif\s*\(|\breturn\b/.test(window(index, 2)))) add('K2', index);
    // K3: a `timeout:` option inside a child call (the call's line through the next six)
    if (/\btimeout\s*:\s*[\w.]/.test(line)) {
      const from = Math.max(0, index - 6);
      if (lines.slice(from, index + 1).some((candidate) => CHILD_CALL.test(candidate))) add('K3', index);
    }
    // K4: Promise.race with a timer
    if (/Promise\.race\(/.test(line) && /setTimeout|timeout|delay|sleep/i.test(window(index, 3))) add('K4', index);
    // K5: an assert reading a measured wall time
    if (/\bassert[\w.]*\(/.test(line) && [...elapsed].some((name) => new RegExp(`\\b${name}\\b\\s*[<>]=?|[<>]=?\\s*${name}\\b`).test(line))) add('K5', index);
    // K5 inline (arch-38, Main 2026-12-03): the measurement inside the assert itself, `assert.ok(Date.now() - started < 380)`
    else if (/\bassert[\w.]*\(/.test(line) && /(?:Date|performance)\.now\(\)\s*-\s*[\w.]+\s*[<>]=?|[<>]=?\s*(?:Date|performance)\.now\(\)\s*-/.test(line)) add('K5', index);
  });
  return found.sort((a, b) => a.line - b.line || a.kind.localeCompare(b.kind));
}

/** Every tracked receipt's forms: { file: [{ kind, line, text }] }, only the flagged ones. */
export function census(root) {
  const files = execFileSync('git', ['ls-files', '*.selftest.mjs'], { cwd: root, encoding: 'utf8' }).trim().split('\n').filter(Boolean);
  const out = {};
  for (const file of files.sort()) {
    const forms = detect(readFileSync(resolve(root, file), 'utf8'));
    if (forms.length) out[file] = forms;
  }
  return out;
}

export const readLedger = (root) => JSON.parse(readFileSync(resolve(root, LEDGER), 'utf8'));

/**
 * Where the detection and the ledger differ: { undeclared: [file], gone: [file], grew: [{ file, kinds }] }. A declared
 * receipt that gained a form its row does not name grew; one that lost a form keeps its row until it loses them all.
 */
export function ledgerDrift(found, ledger) {
  const grew = [];
  for (const [file, forms] of Object.entries(found)) {
    if (!Object.hasOwn(ledger.receipts, file)) continue;
    const kinds = [...new Set(forms.map((entry) => entry.kind))].filter((kind) => !ledger.receipts[file].kinds.includes(kind));
    if (kinds.length) grew.push({ file, kinds });
  }
  return {
    undeclared: Object.keys(found).filter((file) => !Object.hasOwn(ledger.receipts, file)),
    gone: Object.keys(ledger.receipts).filter((file) => !Object.hasOwn(found, file)),
    grew,
  };
}

if (import.meta.main) {
  const root = resolve(import.meta.dirname, '..');
  const found = census(root);
  if (process.argv.includes('--json')) console.log(JSON.stringify(found, null, 1));
  else if (process.argv.includes('--check')) {
    const drift = ledgerDrift(found, readLedger(root));
    for (const file of drift.undeclared) console.error(`wall-clock-census: ${file} judges by wall time and is not in ${LEDGER}: ${found[file].map((entry) => `${entry.kind}@${entry.line}`).join(' ')}`);
    for (const file of drift.gone) console.error(`wall-clock-census: ${file} is in ${LEDGER} but no longer judges by wall time: remove its row`);
    for (const { file, kinds } of drift.grew) console.error(`wall-clock-census: ${file} gained ${kinds.join(', ')}, which its row does not name`);
    if (drift.undeclared.length || drift.gone.length || drift.grew.length) process.exitCode = 1;
    else console.log(`wall-clock-census: ${Object.keys(found).length} receipts judge by wall time, each declared`);
  } else {
    const counts = Object.fromEntries(Object.keys(KINDS).map((kind) => [kind, Object.values(found).flat().filter((entry) => entry.kind === kind).length]));
    for (const [file, forms] of Object.entries(found)) console.log(`${file}: ${forms.map((entry) => `${entry.kind}@${entry.line}`).join(' ')}`);
    console.log(`wall-clock-census: ${Object.keys(found).length} receipts; ${Object.entries(counts).map(([kind, n]) => `${kind} ${n}`).join(', ')}`);
  }
}
