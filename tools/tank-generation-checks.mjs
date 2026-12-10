#!/usr/bin/env node
// npm run gen:checks [-- <name>...] — the tank-generation checks a lane runs by hand while it builds: the body-height
// parts, the opening ray collector and the profile probes (points first measured on a comparison model, now constants).
// None reads a model (the comparison tools and their checks retired 2026-12-09 with the source model files). They are not
// receipts: npm test, test:heavy, test:lane, tank:release:check and the release gate never run them.
//   npm run gen:checks                       every tools/*.gencheck.mjs and src/vehicles/profiles/*.gencheck.mjs, one at a time
//   npm run gen:checks -- body-height-parts source-opening-rays   only these
import { readdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { GENERATION_CHECKS } from './generation-checks.mjs';

const TOOLS = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.dirname(TOOLS);
const DIRS = ['tools', 'src/vehicles/profiles'];
const all = DIRS.flatMap((dir) => readdirSync(path.join(ROOT, dir)).filter((name) => name.endsWith('.gencheck.mjs'))
  .map((name) => `${dir}/${name}`)).sort();
const listed = [...GENERATION_CHECKS].sort();
if (JSON.stringify(all) !== JSON.stringify(listed)) {
  console.error(`[gen:checks] tools/generation-checks.mjs lists ${listed.length} checks, ${DIRS.join(' and ')} hold ${all.length}: keep them equal`);
  process.exit(2);
}
const wanted = process.argv.slice(2).filter((arg) => !arg.startsWith('--'));
const byName = new Map(all.map((file) => [path.basename(file, '.gencheck.mjs'), file]));
const unknown = wanted.filter((name) => !byName.has(name));
if (unknown.length) {
  console.error(`[gen:checks] no such check: ${unknown.join(', ')} (have: ${[...byName.keys()].join(', ')})`);
  process.exit(2);
}
const files = wanted.length ? wanted.map((name) => byName.get(name)) : all;
const failed = [];
for (const name of files) {
  const run = spawnSync(process.execPath, [name], { cwd: ROOT, stdio: 'inherit' });
  if (run.status !== 0) failed.push(name);
}
console.log(`[gen:checks] ${files.length - failed.length}/${files.length} pass${failed.length ? `; FAIL: ${failed.join(', ')}` : ''}`);
process.exit(failed.length ? 1 : 0);
