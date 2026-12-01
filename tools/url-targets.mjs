#!/usr/bin/env node
// (T-tools-3, arch-20) Every `new URL('<relative literal>', import.meta.url)` in the tree's code names something that is
// there. tools/mp-soak.mjs spawned `server/match/main.ts` for two months after the multiplayer cutover deleted it
// (509170998d, 2026-09-29): a dead target is invisible to the type checker and the bundler when the URL feeds a child
// process, a fetch or a file read, so this census reads the code itself.
//
// A site is a `new URL(<string or plain template literal>, import.meta.url)` the TypeScript parser finds in code: comments
// and strings that only mention one are not sites. The literal is resolved against the file's own directory with its
// `?query` and `#hash` stripped (Vite's `?worker`, a receipt's cache-buster); absolute URLs (`https:`, `data:`) and bare
// package names are not this census's. Receipts and their support (`*.selftest.*`, `*.test-support.*`, `*TestOracle*`,
// `*.gencheck.*`) name missing files on purpose (fixtures, planted absences) and are left out.
// First-party tooling: Kevin B. Liu.
//
//   node tools/url-targets.mjs            list every site whose target is missing
//   node tools/url-targets.mjs --all      list every site
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript-compiler-api';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const CODE = ['*.ts', '*.mts', '*.cts', '*.tsx', '*.mjs', '*.js', '*.cjs', '*.jsx'];
const KIND = { ts: ts.ScriptKind.TS, mts: ts.ScriptKind.TS, cts: ts.ScriptKind.TS, tsx: ts.ScriptKind.TSX,
  mjs: ts.ScriptKind.JS, js: ts.ScriptKind.JS, cjs: ts.ScriptKind.JS, jsx: ts.ScriptKind.JSX };
const RECEIPT = /\.selftest\.|\.test-support\.|TestOracle|\.gencheck\./;

/** Tracked code files the census reads: not receipts, not vendored or generated trees. */
export function censusFiles(root = ROOT) {
  return execFileSync('git', ['ls-files', '-z', '--', ...CODE], { cwd: root, encoding: 'utf8', maxBuffer: 1 << 28 })
    .split('\0').filter(Boolean)
    .filter((file) => !RECEIPT.test(file) && !file.startsWith('public/') && !file.includes('node_modules/'));
}

const isImportMetaUrl = (node) => ts.isPropertyAccessExpression(node) && node.name.text === 'url'
  && ts.isMetaProperty(node.expression) && node.expression.keywordToken === ts.SyntaxKind.ImportKeyword;

/** The `new URL('<literal>', import.meta.url)` sites in one module's code: { line, spec }. */
export function urlSites(text, file) {
  if (!text.includes('import.meta.url')) return [];
  const kind = KIND[file.slice(file.lastIndexOf('.') + 1)];
  if (kind === undefined) return [];
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, kind);
  const sites = [];
  const visit = (node) => {
    if (ts.isNewExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === 'URL' && node.arguments?.length === 2
      && (ts.isStringLiteral(node.arguments[0]) || ts.isNoSubstitutionTemplateLiteral(node.arguments[0])) && isImportMetaUrl(node.arguments[1])) {
      sites.push({ line: source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1, spec: node.arguments[0].text });
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return sites;
}

/** Where a site's literal points, or null when it is not relative to the file (an absolute URL or path). A URL resolves
 *  any other literal against the file's directory, `'x.ts'` as `'./x.ts'`; `''` or a bare `'?query'` is the file itself. */
export function targetOf(file, spec, root = ROOT) {
  const path = spec.replace(/[?#].*$/s, '');
  if (/^[a-z][a-z0-9+.-]*:/i.test(path) || path.startsWith('/')) return null;
  return path === '' ? resolve(root, file) : resolve(root, dirname(file), decodeURIComponent(path));
}

/** "In the tree" is tracked: a tracked file, a directory holding one, or the root. A gitignored file a machine happens to
 *  hold (a build output, a local capture) is not, so the census reads the same on every checkout. */
export function trackedTree(root = ROOT) {
  const files = new Set(execFileSync('git', ['ls-files', '-z'], { cwd: root, encoding: 'utf8', maxBuffer: 1 << 28 }).split('\0').filter(Boolean));
  const dirs = new Set(['']);
  for (const file of files) for (let at = file.lastIndexOf('/'); at > 0; at = file.lastIndexOf('/', at - 1)) dirs.add(file.slice(0, at));
  return (path) => files.has(path) || dirs.has(path);
}

/** Every site, with whether its target is in the tree. `files`, `read` and `inTree` are injectable for the receipt. */
export function census({ root = ROOT, files = censusFiles(root), read = (file) => readFileSync(resolve(root, file), 'utf8'),
  inTree = trackedTree(root) } = {}) {
  const out = [];
  for (const file of files) {
    for (const { line, spec } of urlSites(read(file), file)) {
      const target = targetOf(file, spec, root);
      if (target === null) continue;
      const path = relative(root, target).split(sep).join('/');
      out.push({ file, line, spec, target: path, exists: !path.startsWith('..') && inTree(path) });
    }
  }
  return out;
}

/** A site's pin key: its file and literal (not its line, so an edit above it does not move the pin). */
export const siteKey = ({ file, spec }) => `${file} ${spec}`;

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  const all = process.argv.includes('--all');
  const sites = census();
  const shown = all ? sites : sites.filter((site) => !site.exists);
  for (const site of shown) console.log(`${site.exists ? 'ok     ' : 'MISSING'} ${site.file}:${site.line} ${site.spec}`);
  console.log(`[url-targets] ${sites.length} sites, ${sites.filter((site) => !site.exists).length} missing`);
}
