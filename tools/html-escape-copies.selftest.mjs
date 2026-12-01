// html-escape-copies.selftest.mjs — no HTML escaper or decoder outside src/htmlEscape.ts, and no second name for it
// (arch-29, T-ui-1 part b). Pass rule, written before measuring: the tree holds no copy outside the leaf except in a
// listed harness tool (and, until the migration lands, a pinned file); a planted encoder, decoder or re-export is
// reported by file and line; a listed or pinned file that holds no copy is reported (the lists only shrink); markup
// that merely contains an entity is not a copy.
// First-party tooling: Kevin B. Liu.
import assert from 'node:assert/strict';
import { HARNESS_COPIES, LEAF, escapeCopyViolations, escapeScanFiles, escaperCopies } from './html-escape-copies.mjs';

// the tree
const files = escapeScanFiles();
assert.ok(files.includes('src/ui/hud.ts') && files.includes('tools/home-premiere.mjs') && files.includes(LEAF),
  'the scan reads the runtime and the tools');
assert.ok(!files.some((file) => file.endsWith('.selftest.mjs')), 'receipts are not scanned');
const copies = escaperCopies({ files });
const violations = escapeCopyViolations(copies);
assert.deepEqual(violations, [], violations.join('\n'));

// planted: an encoder, a decoder, a re-export, and markup that is not a copy
const seeded = {
  [LEAF]: "export const escapeHtml = (v) => String(v).replace(/&/g, '&amp;');\n",
  'src/ui/fresh.ts': "const esc = (t: string) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;');\n",
  'src/docs/plainText.ts': "const plain = (h: string) => h.replace(/&amp;/g, '&');\n",
  'src/ui/numeric.ts': 'const esc = (t: string) => t.replace(/[&<]/g, (c) => `&#${c.charCodeAt(0)};`);\n',
  'src/ui/shim.ts': "export { escapeHtml } from '../htmlEscape.ts';\n",
  'src/ui/markup.ts': "const link = `<a href=\"/g?id=${id}&amp;${stamp}\">&nbsp;</a>`;\nimport { escapeHtml } from '../htmlEscape.ts';\n",
  'tools/review-page.mjs': "const esc = (s) => s.replace(/&/g, '&amp;');\n",
};
const planted = escaperCopies({ files: Object.keys(seeded), read: (file) => seeded[file] });
assert.deepEqual(planted, [
  'src/ui/fresh.ts:1 encoder',
  'src/docs/plainText.ts:1 decoder',
  'src/ui/numeric.ts:1 encoder',
  'src/ui/shim.ts:1 re-export',
  'tools/review-page.mjs:1 encoder',
], 'each planted copy is found by file and line; the leaf, an import of it and markup holding an entity are not copies');
const plantedViolations = escapeCopyViolations(planted, { harness: { 'tools/review-page.mjs': 'a local review page' }, pinned: [] });
assert.equal(plantedViolations.length, 4, plantedViolations.join('\n'));
assert.ok(plantedViolations.every((line) => line.startsWith(`an HTML escaper or decoder outside ${LEAF}`)));

// stale lists: a harness or pinned file with no copy left fails until unlisted
const stale = escapeCopyViolations([], { harness: { 'tools/review-page.mjs': 'gone' }, pinned: ['src/ui/old.ts'] });
assert.deepEqual(stale, [
  'listed harness copy no longer exists (unlist it): tools/review-page.mjs',
  'pinned copy no longer exists (unpin it): src/ui/old.ts',
]);

const harnessFiles = Object.keys(HARNESS_COPIES).length;
console.log(`html-escape-copies.selftest: PASS (${files.length} files read; ${copies.length} copies, all in listed harness tools `
  + `(${harnessFiles}) or pinned files; planted encoder, decoder, numeric encoder and re-export caught; stale lists caught)`);
