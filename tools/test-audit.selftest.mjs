// test-audit.selftest.mjs — `node tools/test-audit.mjs --check` fails whenever `--write` would change docs/TEST-AUDIT.md
// (arch-6; integ/279 had five registered receipts with no row while --check, then a flag the tool ignored, passed). The
// drift it reports is checked on the real page with planted rows: a registered receipt with no row, a row for one never
// registered, a rewritten row and a moved total each fail, and the page against itself is clean. First-party tooling:
// Kevin B. Liu.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pageDrift } from './test-audit.mjs';

const root = resolve(import.meta.dirname, '..');
const page = readFileSync(resolve(root, 'docs/TEST-AUDIT.md'), 'utf8');
const lines = page.split('\n');
const rowAt = lines.findIndex((line) => /^\| `[^`]+` \| [\d.]+ \| [A-Z]/.test(line));
assert.ok(rowAt > 0, 'the page has receipt rows');
const file = /^\| `([^`]+)` \| /.exec(lines[rowAt])[1];

assert.deepEqual(pageDrift(page, page), [], 'a current page has no drift');
// A receipt registered with no row on the page: --write would add it.
const missing = lines.filter((_, index) => index !== rowAt).join('\n');
assert.deepEqual(pageDrift(page, missing), [`no row for registered receipt ${file}`]);
// A row for a receipt the registry does not hold: --write would drop it.
const extra = [...lines.slice(0, rowAt), '| `tools/planted-unregistered.selftest.mjs` | 1.0 | KEEP | planted | default tier |', ...lines.slice(rowAt)].join('\n');
assert.deepEqual(pageDrift(page, extra), ['row for unregistered receipt tools/planted-unregistered.selftest.mjs']);
// A rewritten row and a moved total.
// a different decision on the row (whatever it holds now), so the plant is never a no-op
const rewrittenRow = lines[rowAt].replace(/\| (KEEP|MANUAL|MERGE|RETIRE) \|/, (_, decision) => `| ${decision === 'KEEP' ? 'RETIRE' : 'KEEP'} |`);
assert.notEqual(rewrittenRow, lines[rowAt], 'the planted row differs');
const rewritten = lines.map((line, index) => (index === rowAt ? rewrittenRow : line)).join('\n');
assert.deepEqual(pageDrift(page, rewritten), [`row differs for ${file}`]);
const totalAt = lines.findIndex((line) => /receipts/.test(line) && !line.startsWith('| `'));
const moved = lines.map((line, index) => (index === totalAt ? `${line} (planted)` : line)).join('\n');
assert.deepEqual(pageDrift(page, moved), ['1 other line differs (counts, totals or notes)']);

console.log('test-audit.selftest: --check reports a registered receipt with no row, an unregistered row, a rewritten row and a moved total; a current page is clean');
