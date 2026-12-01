// html-escape-copies.mjs — one HTML escaper and one decoder, in src/htmlEscape.ts (arch-29, T-ui-1 part b, 2026-12-01).
//
// The class (arch-27): about thirty hand-rolled entity encoders, a third of them partial (no quotes, no apostrophe, or
// attributes only), each trusted by its own call sites. A value that reached the wrong one could write markup. Every
// shipped file escapes through src/htmlEscape.ts now; this tool finds any other encoder or decoder body, and any module
// that re-exports the leaf's functions (a second name for the one escaper is a shim).
//
// What it reads: the runtime (src, server, api, cloudflare, middleware.ts) and every tool, receipts and their support
// aside. A tool whose escaped output never ships (a local review page) may keep its copy only while it is listed in
// HARNESS_COPIES with its reason; every other tool is held like the runtime, so a new copy anywhere fails until it is
// moved to the leaf or classified.
// First-party tooling: Kevin B. Liu.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { PINNED_COPIES } from './html-escape-copies.pin.mjs';

/** The one home of the escaper and decoder. */
export const LEAF = 'src/htmlEscape.ts';
const SELF = 'tools/html-escape-copies.mjs';

const ROOTS = Object.freeze(['src', 'server', 'api', 'cloudflare', 'middleware.ts', 'tools']);
const SCRIPT_RE = /\.(?:[cm]?[jt]sx?)$/;
/** Receipts, their support and fixtures: they plant and read entities on purpose. */
const NOT_SHIPPED_RE = /(?:\.(?:selftest|test-support|test|gencheck|fixture)\.|\/fixtures\/|\/test\/|\.d\.ts$|\/node_modules\/)/;

/**
 * Tools whose entity work never ships: local review pages under shots/ or a kit folder, and readers that write nothing.
 * Their copies are the follow-up row T-ui-1c in docs/architecture/BACKLOG.md; remove a line when its copy goes (the
 * receipt fails until you do). Never add a tool here whose output lands in public/, site/ or a shipped image or film.
 */
export const HARNESS_COPIES = Object.freeze({
  'tools/media-production/campaignArtwork.mjs': 'the production review page beside the campaign artwork (local)',
  'tools/media-production/pipeline.mjs': "the pipeline's review.html (local)",
  'tools/media-r5/kit-page.mjs': 'the media kit review page under shots/media-r5/kit (local)',
  'tools/media-r5/site50-book.mjs': "the site fifty's shot book, local, never published",
  'tools/i18n-catalog-shape.mjs': 'reads the catalogs to check their shape; writes nothing',
  'tools/media-page-scan.mjs': 'reads the built pages for the media receipts; writes nothing',
  'tools/share-tags.mjs': 'prints a build\'s share tags for review; writes nothing',
});

/**
 * An encoder writes an entity as a replacement string; a decoder matches one in a regular expression. Literal text, so
 * markup that merely contains an entity (a template's `&amp;${query}`, a `&nbsp;`) is not a copy.
 */
const ENCODER_MARKS = Object.freeze(["'&amp;'", '"&amp;"', "'&lt;'", '"&lt;"', "'&gt;'", '"&gt;"', "'&quot;'", '"&quot;"',
  "'&#39;'", '"&#39;"', '&#${']);
const DECODER_MARKS = Object.freeze(['/&amp;/', '/&lt;/', '/&gt;/', '/&quot;/', '/&#39;', '&(?:amp', '&(amp']);
const LEAF_EXPORTS = Object.freeze(['escapeHtml', 'unescapeHtml']);

/** The files it reads: git's index under ROOTS, scripts only, receipts aside. */
export function escapeScanFiles(root = process.cwd()) {
  return execFileSync('git', ['ls-files', ...ROOTS], { cwd: root, encoding: 'utf8' }).split('\n')
    .filter((file) => SCRIPT_RE.test(file) && !NOT_SHIPPED_RE.test(file));
}

/** Each copy as 'file:line kind', in file order. `read(file)` supplies sources, so a receipt can plant one. */
export function escaperCopies({ root = process.cwd(), files = escapeScanFiles(root), read = (file) => readFileSync(resolve(root, file), 'utf8') } = {}) {
  const found = [];
  for (const file of files) {
    if (file === LEAF || file === SELF) continue; // (the leaf, and this file's list of what a copy looks like)
    const lines = read(file).split('\n');
    lines.forEach((line, index) => {
      const at = `${file}:${index + 1}`;
      if (ENCODER_MARKS.some((mark) => line.includes(mark))) found.push(`${at} encoder`);
      else if (DECODER_MARKS.some((mark) => line.includes(mark))) found.push(`${at} decoder`);
      if (/^\s*export\b/.test(line) && line.includes('htmlEscape') && LEAF_EXPORTS.some((name) => line.includes(name))) {
        found.push(`${at} re-export`);
      }
    });
  }
  return found;
}

/**
 * The verdict: copies in a file neither listed as harness nor pinned, and a listed or pinned file that no longer holds
 * a copy (unlist it: both lists only shrink).
 */
export function escapeCopyViolations(copies = escaperCopies(), { harness = HARNESS_COPIES, pinned = PINNED_COPIES } = {}) {
  const fileOf = (copy) => copy.slice(0, copy.slice(0, copy.lastIndexOf(' ')).lastIndexOf(':'));
  const allowed = new Set([...Object.keys(harness), ...pinned]);
  const violations = copies.filter((copy) => !allowed.has(fileOf(copy)))
    .map((copy) => `an HTML escaper or decoder outside ${LEAF} (import it from there): ${copy}`);
  const held = new Set(copies.map(fileOf));
  for (const file of Object.keys(harness)) {
    if (!held.has(file)) violations.push(`listed harness copy no longer exists (unlist it): ${file}`);
  }
  for (const file of pinned) {
    if (!held.has(file)) violations.push(`pinned copy no longer exists (unpin it): ${file}`);
  }
  return violations;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const copies = escaperCopies();
  const violations = escapeCopyViolations(copies);
  if (process.argv.includes('--list')) for (const copy of copies) console.log(copy);
  for (const violation of violations) console.error(violation);
  console.log(`html-escape-copies: ${copies.length} copies (${Object.keys(HARNESS_COPIES).length} harness tools listed); ${violations.length} violation(s)`);
  process.exitCode = violations.length ? 1 : 0;
}
