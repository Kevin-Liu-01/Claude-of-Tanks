#!/usr/bin/env node
// capture-class-census.mjs — the capture-hold callers that name no lock class (arch-38, Main 2026-12-03). A hold whose
// caller names no `lockClass` is classed by the capture lock's default, timing: exclusive, so a deterministic render left
// unnamed waits behind every hold and blocks the render queue behind it (tank-regen-changed's GPU steps idled render slot
// 1 behind integ's whole-fleet regen). The census lists every call of runInCaptureHold, withCaptureHold, runWarmHold and
// openCaptureHold whose argument text has no `lockClass`; tools/capture-class-census.json holds the callers found on
// 2026-12-03 and only shrinks: a new unnamed call fails (name its class: 'render' for a deterministic still or film,
// 'timing' for what measures time), and a file that names its classes leaves the ledger. The modules that define these
// holds and forward their options (capture-hold.mjs, chain-lifecycle.mjs) are not callers.
//   node tools/capture-class-census.mjs            list the unnamed calls
//   node tools/capture-class-census.mjs --check    exit 1 when the calls differ from the ledger
// First-party tooling: Kevin B. Liu.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

export const LEDGER = 'tools/capture-class-census.json';
const HOLDS = /\b(runInCaptureHold|withCaptureHold|runWarmHold|openCaptureHold)\(/g;
const DEFINERS = new Set(['tools/capture-hold.mjs', 'tools/chain-lifecycle.mjs']);

/** The unnamed hold calls in `text`: [{ fn, line }]. A call's arguments run to its matching parenthesis. */
export function detect(text) {
  const found = [];
  for (const match of text.matchAll(HOLDS)) {
    const before = text.slice(Math.max(0, match.index - 40), match.index);
    if (/function\s*\*?\s*$/.test(before)) continue; // a definition, not a call
    let depth = 0, end = text.length;
    for (let index = match.index + match[0].length - 1; index < text.length; index++) {
      if (text[index] === '(') depth++;
      else if (text[index] === ')' && --depth === 0) { end = index; break; }
    }
    if (!/\blockClass\b/.test(text.slice(match.index, end + 1))) found.push({ fn: match[1], line: text.slice(0, match.index).split('\n').length });
  }
  return found;
}

/** Every tracked tool and source module's unnamed calls: { file: count }. */
export function census(root) {
  const files = execFileSync('git', ['ls-files', '--', 'tools/**/*.mjs', 'src/**/*.mjs', 'tools/*.mjs'], { cwd: root, encoding: 'utf8' })
    .split('\n').filter((file) => file && !file.endsWith('.selftest.mjs') && !DEFINERS.has(file));
  const counts = {};
  for (const file of [...new Set(files)].sort()) {
    const calls = detect(readFileSync(join(root, file), 'utf8'));
    if (calls.length) counts[file] = calls.length;
  }
  return counts;
}

export const readLedger = (root) => JSON.parse(readFileSync(join(root, LEDGER), 'utf8'));

/** How the census differs from the ledger: { undeclared, grew, shrank, gone } (files). The ledger only shrinks. */
export function ledgerDrift(found, ledger) {
  const rows = ledger.callers;
  return {
    undeclared: Object.keys(found).filter((file) => !(file in rows)).sort(),
    grew: Object.keys(found).filter((file) => file in rows && found[file] > rows[file]).sort(),
    shrank: Object.keys(found).filter((file) => file in rows && found[file] < rows[file]).sort(),
    gone: Object.keys(rows).filter((file) => !(file in found)).sort(),
  };
}

if (import.meta.main) {
  const root = resolve(import.meta.dirname, '..');
  const found = census(root);
  if (process.argv.includes('--check')) {
    const drift = ledgerDrift(found, readLedger(root));
    for (const file of drift.undeclared) console.error(`capture-class-census: ${file} holds the capture lock with no lockClass (the default is exclusive timing): name it`);
    for (const file of drift.grew) console.error(`capture-class-census: ${file} gained an unnamed hold call: name its lockClass`);
    for (const file of [...drift.shrank, ...drift.gone]) console.error(`capture-class-census: ${file} names more of its classes now: lower its row in ${LEDGER}`);
    const bad = Object.values(drift).some((files) => files.length);
    if (!bad) console.log(`capture-class-census: ${Object.values(found).reduce((sum, count) => sum + count, 0)} unnamed hold calls in ${Object.keys(found).length} files, each declared`);
    process.exitCode = bad ? 1 : 0;
  } else {
    for (const [file, count] of Object.entries(found)) console.log(`${file}: ${count}`);
  }
}
