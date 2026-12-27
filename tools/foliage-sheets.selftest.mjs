// foliage-sheets.selftest.mjs — the photographed leaves, sprigs, barks and grass (look-288) are the generators', from the
// scans docs/ATTRIBUTION.md credits. No encoder runs here: each tool's --check compares its sheets with its ledger's
// digests, so a hand edit or a regenerated sheet with no ledger fails.
// 1. every generator's own --check passes, and fails on a sheet that is not its ledger's (the control);
// 2. each sheet is the size its ledger records, and the five together stay under what a battle's budget was told (1.75 MB);
// 3. every sheet is credited;
// 4. the spray atlas, which the tanks' garnish brings to the Gallery and the Garage, imports no photographed painter: the
//    battle's photoLeaves.ts registers it (setPhotoSprays).
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const SHEETS = { leaf: 'photoLeaves', needle: 'photoNeedles', bark: 'photoBark', grass: 'photoGrass' };
const check = (root, name) => spawnSync(process.execPath, [path.join(root, `tools/foliage-${name}-sheet.mjs`), '--check'], { encoding: 'utf8' });
const ledgerOf = (stem) => JSON.parse(readFileSync(path.join(ROOT, `src/world/${stem}.ledger.json`), 'utf8'));
const credits = readFileSync(path.join(ROOT, 'docs/ATTRIBUTION.md'), 'utf8');

let bytes = 0, count = 0;
for (const [name, stem] of Object.entries(SHEETS)) {
  const run = check(ROOT, name);
  assert.equal(run.status, 0, `foliage-${name}-sheet --check: ${run.stderr}`);
  const ledger = ledgerOf(stem);
  for (const { file, bytes: recorded } of ledger.files ?? [ledger]) {
    assert.equal(statSync(path.join(ROOT, file)).size, recorded, `${file} is its ledger's size`);
    assert.ok(credits.includes(path.basename(file).replace(/-normal(?=\.webp)/, '')) || credits.includes(path.basename(file)), `${file} is credited`);
    bytes += recorded; count += 1;
  }
}
assert.equal(count, 5, 'leaves, needles, bark and its relief, grass');
assert.ok(bytes < 1_750_000, `the foliage sheets together: ${bytes} B`);

// the control: one byte more in a copy's sheet, and its --check fails
const copy = mkdtempSync(path.join(os.tmpdir(), 'foliage-sheets-'));
try {
  const { file } = ledgerOf('photoLeaves');
  for (const f of ['tools/foliage-leaf-sheet.mjs', 'src/world/photoLeaves.ledger.json', file]) {
    mkdirSync(path.dirname(path.join(copy, f)), { recursive: true });
    cpSync(path.join(ROOT, f), path.join(copy, f));
  }
  for (const m of readFileSync(path.join(ROOT, 'tools/foliage-leaf-sheet.mjs'), 'utf8').matchAll(/from '\.\/([^']+)'/g)) cpSync(path.join(ROOT, 'tools', m[1]), path.join(copy, 'tools', m[1]));
  assert.equal(check(copy, 'leaf').status, 0, 'the copy matches');
  writeFileSync(path.join(copy, file), Buffer.concat([readFileSync(path.join(copy, file)), Buffer.from([0])]));
  assert.equal(check(copy, 'leaf').status, 1, 'an edited sheet fails its check');
} finally { rmSync(copy, { recursive: true, force: true }); }

const atlas = readFileSync(path.join(ROOT, 'src/world/treeSprayAtlas.ts'), 'utf8');
assert.doesNotMatch(atlas, /from '\.\/photo/, 'the spray atlas imports no photographed painter');
assert.match(readFileSync(path.join(ROOT, 'src/world/photoLeaves.ts'), 'utf8'), /^setPhotoSprays\(/m, 'photoLeaves.ts registers its painter when it loads');

console.log(`foliage-sheets.selftest: ${count} sheets, ${bytes} B, match their ledgers`);
