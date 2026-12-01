// Static input graph for the changed-only resolver (tools/changed-ids.mjs).
// First-party tooling: Kevin B. Liu.
//
// Each file's inputs come from the selftest cache's own parser (tools/selftest-inputs.mjs), so a receipt key and a
// changed-only key read the same syntax. This module adds what the resolver needs on top: typed edges (an executed
// import versus a file merely named), closures that stop at chosen files, and three parser corrections that only ever
// narrow a false input, never a real one:
//   - a `join`/`resolve` call whose literal segments carry no letter or digit (`.join('')`, `.join('/')`) names no file;
//     the selftest parser reads `parts.join('')` in materials.ts as "the directory src/vehicles";
//   - a declared import helper (`imp('src/x.ts')` in spare-track-placement-check.mjs) is followed as an executed import of
//     its literal argument; a call with any other argument fails the step closed;
//   - a template string in the app's own source (src/) that starts at a whole top-level directory (`/docs/${topic}`) is a
//     route, not a read: page code cannot list a directory, and localeRouting.ts's docs topics put every byte of docs/
//     (the ledgers other steps write there included) into the GPU steps' keys (265).
// Rows name a file under public/models/ (gitignored whole: source and comparison GLBs) by its path alone, never its bytes
// or presence, so a key the committed manifest holds reads the same in a checkout without it; a tool that reads one
// verifies it against a sha256 pinned in a tracked file (tools/barak-source-openings.mjs).
// Everything the parser flags as computed (opaque import, whole environment, unresolved template import) or broad
// (child processes, directory reads, servers, browsers) is reported, and the resolver fails that step closed unless
// the step table (steps.mjs) declares the file's dynamic reads and pins its dynamic call sites.
import { createHash } from 'node:crypto';
import { closeSync, mkdirSync, openSync, readFileSync, readSync, readdirSync, readlinkSync, realpathSync, renameSync,
  statSync, writeFileSync } from 'node:fs';
import { dirname, extname, join, relative, resolve, sep } from 'node:path';
import ts from 'typescript-compiler-api';
import { collectSelftestInputs } from '../selftest-inputs.mjs';
import { resolveInputPath } from '../static-import-closure.mjs';
import { cotCacheDir } from '../durable-paths.mjs';
import { codeTokens, selfLocated } from './code-tokens.mjs';

export const GRAPH_VERSION = 1;
/** The first segments a root-relative named input may start with here (narrower than the receipt cache's list). */
export const ROOT_DIRS = new Set(['src', 'tools', 'docs', 'public', 'server', 'scripts', 'shots', 'tests', 'cloudflare', 'node_modules']);
const SOURCE_EXTENSIONS = new Set(['.ts', '.mts', '.mjs', '.js', '.cjs', '.json', '.tsx', '.jsx', '.html']);
const MODULE_EXTENSIONS = new Set(['.ts', '.mts', '.mjs', '.js', '.cjs', '.tsx', '.jsx']);
/** (arch-18) Files read as code for path-blind rows (code-tokens.mjs): the modules and the pages that hold inline scripts. */
const CODE_EXTENSIONS = new Set([...MODULE_EXTENSIONS, '.html']);
const SKIP_DIRS = new Set(['node_modules', '.git', 'dist', '.vercel', '.qa-dev', '.qa-map-environment']);
const LEAF_FILE = /(?:^|\/)(?:package-lock\.json|\.package-lock\.json|[^/]+\.lock)$|\/node_modules\//;
const DYNAMIC_CALLS = new Set(['execFileSync', 'execSync', 'spawnSync',
  'readdirSync', 'readdir', 'glob', 'globSync', 'createServer', 'opendirSync', 'opendir']);
// Names other objects share (`re.exec`, `world.spawn`): they count as a child process only when the call reaches
// node:child_process (a named import, or a member of its default/namespace import).
const CHILD_PROCESS_CALLS = new Set(['spawn', 'fork', 'execFile', 'exec']);
// A file read whose path is not a string literal reads something the import graph cannot name (a literal path is a
// named input already). fetch and XMLHttpRequest read whatever a page or server serves.
const PATH_READS = new Set(['readFileSync', 'readFile', 'createReadStream', 'openSync', 'readlinkSync', 'statSync',
  'lstatSync', 'existsSync', 'accessSync', 'readJsonSync']);
const URL_READS = new Set(['fetch']);

export const sha256 = (text) => createHash('sha256').update(text).digest('hex');
export const h16 = (text) => sha256(text).slice(0, 16);
// Cached parses are valid only for this parser and this module's own readers (dynamicSites, helperImports, workers).
const parserHash = sha256(readFileSync(new URL('../selftest-inputs.mjs', import.meta.url))
  + readFileSync(new URL(import.meta.url)) + readFileSync(new URL('./code-tokens.mjs', import.meta.url)) + `graph:${GRAPH_VERSION}`);
const isDirOnDisk = (path) => { try { return statSync(path).isDirectory(); } catch { return false; } };
const isFileOnDisk = (path) => { try { return statSync(path).isFile(); } catch { return false; } };
const inside = (root, path) => path === root || path.startsWith(root + sep);
const hasWord = (text) => /[A-Za-z0-9]/.test(text);
const machineLocal = (path) => path === 'public/models' || path.startsWith('public/models/');

export function defaultGraphCacheDir(env = process.env) {
  return env.COT_CHANGED_ONLY_CACHE_DIR
    ? resolve(env.COT_CHANGED_ONLY_CACHE_DIR)
    : cotCacheDir(join('cot-changed-only', `v${GRAPH_VERSION}`), { env }); // out of $TMPDIR: a reboot cleared it (practice audit 2026-11-26)
}

/** Source text of every call that makes a file broad or computed, normalised: the pin a dynamic-read declaration binds. */
export function dynamicSites(text, filename) {
  if (!/\.(?:[cm]?[jt]sx?)$/.test(filename)) return [];
  const source = ts.createSourceFile(filename, text, ts.ScriptTarget.Latest, true,
    filename.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const sites = [];
  const norm = (node) => node.getText(source).replace(/\s+/g, ' ');
  const childNamed = new Set(), childModules = new Set();
  for (const statement of source.statements) {
    if (!ts.isImportDeclaration(statement) || !/^(?:node:)?child_process$/.test(statement.moduleSpecifier.text ?? '')) continue;
    const clause = statement.importClause;
    if (clause?.name) childModules.add(clause.name.text);
    const bindings = clause?.namedBindings;
    if (bindings && ts.isNamespaceImport(bindings)) childModules.add(bindings.name.text);
    if (bindings && ts.isNamedImports(bindings)) for (const element of bindings.elements) childNamed.add(element.name.text);
  }
  const childProcessCall = (callee, name) => CHILD_PROCESS_CALLS.has(name) && (ts.isIdentifier(callee)
    ? childNamed.has(name)
    : ts.isPropertyAccessExpression(callee) && ts.isIdentifier(callee.expression) && childModules.has(callee.expression.text));
  const visit = (node) => {
    if (ts.isCallExpression(node)) {
      const callee = node.expression;
      const name = ts.isIdentifier(callee) ? callee.text : ts.isPropertyAccessExpression(callee) ? callee.name.text : '';
      if (callee.kind === ts.SyntaxKind.ImportKeyword) {
        if (!ts.isStringLiteralLike(node.arguments[0] ?? {})) sites.push(norm(node));
      } else if (DYNAMIC_CALLS.has(name) || childProcessCall(callee, name)) sites.push(norm(node));
      else if (PATH_READS.has(name) && node.arguments[0] && !ts.isStringLiteralLike(node.arguments[0])) sites.push(norm(node));
      else if (ts.isIdentifier(callee) && URL_READS.has(name)) sites.push(norm(node));
    }
    if (ts.isNewExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === 'XMLHttpRequest') {
      sites.push(norm(node));
    }
    if (ts.isSpreadAssignment(node) || ts.isSpreadElement(node)) {
      const text = norm(node.expression);
      if (text === 'process.env') sites.push(norm(node));
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return sites;
}

/** The sorted, trimmed source lines that name `exportName`: what a per-id accessor declaration is pinned to. */
export function accessorPin(text, exportName) {
  return h16(text.split('\n').map((line) => line.trim()).filter((line) => line.includes(exportName)).sort().join('\n'));
}

/** Literal first arguments of calls to `helper` (an import helper), plus any call whose argument is not a literal. */
export function helperImports(text, filename, helper) {
  const source = ts.createSourceFile(filename, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const literals = [], computed = [];
  const visit = (node) => {
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === helper) {
      const arg = node.arguments[0];
      if (arg && ts.isStringLiteralLike(arg)) literals.push(arg.text);
      else computed.push(node.getText(source));
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return { literals, computed };
}

/**
 * `overlay` (274, the replay receipts only: tools/changed-only/regen-keys.selftest.mjs): { repository path: text } read in
 * place of those files' bytes, so a receipt keys an edit without writing the tree. (arch-18) A path the tree lacks adds a
 * file, and `null` deletes one, so a receipt replays a move or a rename (path-blind-keys.selftest.mjs); directory listings
 * still read the disk.
 */
export function createGraph({ root, cacheDir = defaultGraphCacheDir(), importHelpers = {}, overlay = {} } = {}) {
  root = resolve(root);
  const overlaid = new Map(Object.entries(overlay).map(([path, text]) => [resolve(root, path), text]));
  const hashes = new Map(), infos = new Map(), edgeMap = new Map(), dirPrints = new Map();
  const storePath = join(cacheDir, 'edges.json');
  let store;
  try { store = JSON.parse(readFileSync(storePath, 'utf8')); } catch {}
  if (store?.parserHash !== parserHash) store = { parserHash, byHash: {} };
  let dirty = false;
  const buffer = Buffer.allocUnsafe(256 * 1024);
  // existence through the overlay (arch-18): an overlaid text is a file, an overlaid null is no file
  // memoised: one graph reads one tree (hashFile caches the same way)
  const kinds = new Map();
  const kindOnDisk = (path) => {
    if (!kinds.has(path)) { let kind = 'none'; try { const stat = statSync(path); kind = stat.isFile() ? 'file' : stat.isDirectory() ? 'dir' : 'other'; } catch {} kinds.set(path, kind); }
    return kinds.get(path);
  };
  const isFile = (path) => (overlaid.has(path) ? overlaid.get(path) !== null : kindOnDisk(path) === 'file');
  const isDir = (path) => !overlaid.has(path) && kindOnDisk(path) === 'dir';
  const exists = { isFile, isDir };

  const hashFile = (file) => {
    if (hashes.has(file)) return hashes.get(file);
    if (overlaid.has(file)) { const text = overlaid.get(file), digest = text === null ? 'missing' : sha256(text); hashes.set(file, digest); return digest; }
    let fd, digest = 'missing';
    try {
      fd = openSync(file, 'r');
      const hash = createHash('sha256');
      for (;;) { const n = readSync(fd, buffer, 0, buffer.length, null); if (!n) break; hash.update(buffer.subarray(0, n)); }
      digest = hash.digest('hex');
    } catch (error) {
      if (!['ENOENT', 'ENOTDIR', 'EISDIR'].includes(error.code)) throw error;
    } finally { if (fd !== undefined) closeSync(fd); }
    hashes.set(file, digest);
    return digest;
  };
  /** hashFile for large inputs read per id (comparison oracles, 266): the digest is kept in the store against the
   *  file's size, mtime and inode, so a run rehashes only a file that changed. */
  const hashLargeFile = (file) => {
    let stat;
    try { stat = statSync(file); } catch (error) { if (['ENOENT', 'ENOTDIR'].includes(error.code)) return 'missing'; throw error; }
    if (!stat.isFile()) return 'missing';
    const id = `${stat.size}:${stat.mtimeMs}:${stat.ino}`;
    const known = store.digests?.[file];
    if (known?.id === id) return known.sha256;
    const sha256 = hashFile(file);
    (store.digests ??= {})[file] = { id, sha256 };
    dirty = true;
    return sha256;
  };
  /** A file's text, through the overlay. */
  const readText = (file) => {
    if (!overlaid.has(file)) return readFileSync(file, 'utf8');
    if (overlaid.get(file) === null) throw Object.assign(new Error(`ENOENT (overlay): ${file}`), { code: 'ENOENT' });
    return overlaid.get(file);
  };
  const walk = (dir, out, seen = new Set()) => {
    let canonical, entries;
    try { canonical = realpathSync(dir); entries = readdirSync(dir, { withFileTypes: true }); }
    catch (error) { if (['ENOENT', 'ENOTDIR'].includes(error.code)) return; throw error; }
    if (seen.has(canonical)) return;
    seen.add(canonical);
    for (const entry of entries) {
      if (SKIP_DIRS.has(entry.name)) continue;
      const full = join(dir, entry.name);
      out.push(full);
      if (entry.isDirectory() || (entry.isSymbolicLink() && isDirOnDisk(full))) walk(full, out, seen);
    }
  };
  /** Directory fingerprint (names, link targets, file bytes), leaving out `exclude` paths (a step's own outputs). */
  const fingerprintDir = (dir, exclude = null) => {
    const key = exclude ? null : dir;
    if (key && dirPrints.has(key)) return dirPrints.get(key);
    const files = []; walk(dir, files); files.sort();
    const hash = createHash('sha256');
    for (const file of files) {
      if (exclude?.has(file) || machineLocal(relative(root, file))) continue;
      let link = '';
      try { link = readlinkSync(file); } catch {}
      hash.update(`${relative(root, file)}\0${link}\0${isDir(file) ? 'directory' : hashFile(file)}\n`);
    }
    const digest = hash.digest('hex');
    if (key) dirPrints.set(key, digest);
    return digest;
  };
  // memoised by directory: a value names the same input from every file in one directory (resolveInputPath)
  const resolved = new Map();
  const inputPath = (from, value, required = false) => {
    const key = `${dirname(from)}\0${value}\0${required}`;
    if (!resolved.has(key)) resolved.set(key, resolveInputPath(root, from, value, { required, rootDirs: ROOT_DIRS, exists }));
    return resolved.get(key);
  };
  const info = (file) => {
    if (infos.has(file)) return infos.get(file);
    const helperName = importHelpers[relative(root, file)] ?? '';
    const id = `${relative(root, file)}:${hashFile(file)}:${helperName}`;
    let value = store.byHash[id];
    if (!value) {
      const text = readText(file);
      value = { ...collectSelftestInputs(text, file), sites: dynamicSites(text, file),
        // Can this module read a file or a URL by itself (fs, a child process, fetch, XHR, a dynamic import())?
        // Module URLs handed to a Worker (or fetched): `new URL('./x.ts', import.meta.url)`. Browser steps run them.
        urls: [...text.matchAll(/new\s+URL\(\s*['"](\.{1,2}\/[^'"]+)['"]\s*,\s*import\.meta\.url\s*\)/g)].map((match) => match[1]),
        fileAccess: /\bfrom\s*['"](?:node:)?(?:fs|fs\/promises|child_process)['"]|\brequire\(\s*['"](?:node:)?fs|\bfetch\s*\(|XMLHttpRequest|\bprocess\.binding\b/.test(text) };
      // (arch-18) the module's path-blind code (code-tokens.mjs) and whether it reads its own location
      if (CODE_EXTENSIONS.has(extname(file))) Object.assign(value, { code: codeTokens(text, file), selfLocated: selfLocated(text) });
      if (helperName) value.helper = helperImports(text, file, helperName);
      store.byHash[id] = value; dirty = true;
    }
    infos.set(file, value);
    return value;
  };
  // Gitignored scratch (.qa-dev, dist, .vercel, ...) a file names is never an input (266: map-probe-runtime names its
  // receipt directory, .qa-dev/reports, and the world keys followed whatever reports a checkout had left there).
  const scratch = (target) => {
    const top = relative(root, target).split(sep)[0];
    return top !== 'node_modules' && SKIP_DIRS.has(top);
  };
  /** { exec, mention, flags } for one file: exec = executed imports; mention = named files and directories. */
  const edges = (file) => {
    if (edgeMap.has(file)) return edgeMap.get(file);
    const exec = new Set(), mention = new Set(), urls = new Set();
    const flags = { broad: false, opaqueImport: false, opaqueEnvironment: false, unresolved: false, git: false,
      browser: false, fileAccess: false, environment: [], sites: [], helperComputed: [] };
    const result = { exec, mention, urls, flags };
    edgeMap.set(file, result);
    if (!SOURCE_EXTENSIONS.has(extname(file)) || LEAF_FILE.test(file) || !isFile(file)) return result;
    const meta = info(file);
    const appSource = relative(root, file).startsWith(`src${sep}`);
    for (const specifier of meta.imports) {
      const target = inputPath(file, specifier, true);
      if (target && target !== file) exec.add(target);
    }
    for (const specifier of meta.specifiers) {
      if (meta.imports.includes(specifier)) continue;
      const target = inputPath(file, specifier);
      if (!target || target === file || scratch(target)) continue;
      if (!(isDir(target) && target.includes(`${sep}node_modules`))) mention.add(target);
    }
    for (const segments of meta.joined) {
      if (!segments.some(hasWord)) continue; // `.join('')` names no file (see header)
      for (const base of [dirname(file), root]) {
        const target = resolve(base, ...segments);
        if (!inside(root, target) || target === root || target === file || scratch(target)) continue;
        if (isFile(target) || isDir(target)) mention.add(target);
      }
    }
    for (const { prefix, suffix, execute } of meta.dynamic) {
      if (/[?#]/.test(prefix)) {
        const target = inputPath(file, prefix, true);
        if (target) (execute ? exec : mention).add(target);
        continue;
      }
      const slash = prefix.lastIndexOf('/');
      const dir = slash >= 0 ? inputPath(file, prefix.slice(0, slash + 1)) : null;
      if (!execute && appSource && dir && ROOT_DIRS.has(relative(root, dir))) continue; // an app route (see header)
      if (!dir || !isDir(dir)) { if (execute) flags.unresolved = true; else flags.broad = true; continue; }
      if (!execute && scratch(dir)) continue;
      mention.add(dir);
      if (!execute) continue;
      const members = []; walk(dir, members);
      const tail = suffix.split(/[?#]/, 1)[0], start = prefix.slice(slash + 1);
      for (const member of members) if (isFile(member) && MODULE_EXTENSIONS.has(extname(member))
        && relative(dir, member).startsWith(start) && member.endsWith(tail)) exec.add(member);
    }
    for (const url of meta.urls ?? []) {
      const target = inputPath(file, url, true);
      if (target && target !== file) urls.add(target);
    }
    if (meta.helper) {
      // The helper resolves its argument against the repository root (spare-track-placement-check.mjs `imp`).
      for (const literal of meta.helper.literals) {
        const target = resolve(root, literal);
        if (!inside(root, target) || target.includes(`${sep}node_modules${sep}`)) continue;
        exec.add(isFile(target) ? target : (inputPath(join(root, 'x'), literal, true) ?? target));
      }
      flags.helperComputed = meta.helper.computed;
    }
    Object.assign(flags, { broad: flags.broad || meta.broad, opaqueImport: meta.opaqueImport,
      opaqueEnvironment: meta.opaqueEnvironment, git: meta.git, browser: meta.browser, fileAccess: !!meta.fileAccess,
      environment: meta.environment, sites: meta.sites ?? [] });
    return result;
  };
  /**
   * Closure from `roots`: executed imports and JSON files are expanded; a named non-JSON file or a directory is an input
   * but is not expanded. A node in `stop` is recorded and not expanded. `skip(from, to)` drops one edge entirely.
   * `browser` also runs module URLs handed to workers (a page runs them; a Node tool does not).
   */
  const closure = (roots, { stop = new Set(), skip = null, browser = false } = {}) => {
    const seen = new Set(), stopped = new Set(), expanded = new Set();
    const stack = roots.map((file) => [resolve(root, file), true]);
    while (stack.length) {
      const [current, execute] = stack.pop();
      seen.add(current);
      if (stop.has(current)) { stopped.add(current); continue; }
      if (isDir(current) || expanded.has(current) || (!execute && extname(current) !== '.json')) continue;
      expanded.add(current);
      const { exec, mention, urls } = edges(current);
      for (const target of exec) if (!skip?.(current, target)) stack.push([target, true]);
      if (browser) for (const target of urls) if (!skip?.(current, target)) stack.push([target, true]);
      for (const target of mention) if (!skip?.(current, target)) stack.push([target, false]);
    }
    return { files: seen, stopped, expanded };
  };
  /** Sorted `kind:path:hash` rows for a set of nodes (directories by fingerprint; public/models by path, see header).
   *  `masked` (274): node -> its text with its shader text masked (shader-text.mjs), keyed in place of its bytes.
   *  `pathBlind` (arch-18, T-graph-3): a member file no member names other than through an import slot is keyed by what it
   *  computes, not where it lies: a module by its code (code-tokens.mjs), each slot filled with its target's identity (a
   *  member's code, or the path of a file outside the set or keyed by path), and any other file by its bytes. A file a
   *  member reads by name, a directory member, a helper's argument, a module that reads its own location and a module the
   *  parser refuses keep their path-and-bytes rows. So a move or a rename keys nothing, and a swap of two files' contents,
   *  an import re-pointed or an edit to code still moves the key. */
  const maskedCodes = new Map();
  const codeOf = (node, masked) => {
    if (masked?.has(node)) {
      const text = masked.get(node);
      if (!maskedCodes.has(text)) {
        // kept in the store by the masked text's hash: the shader-bearing file is the core's largest module
        const id = `masked-code:${relative(root, node)}:${sha256(text)}`;
        if (!(id in store.byHash)) { store.byHash[id] = codeTokens(text, node); dirty = true; }
        maskedCodes.set(text, store.byHash[id]);
      }
      return maskedCodes.get(text);
    }
    return CODE_EXTENSIONS.has(extname(node)) && isFile(node) && !LEAF_FILE.test(node) ? info(node).code ?? null : null;
  };
  const pathRow = (node, path, exclude, masked) => {
    if (machineLocal(path)) return `local:${path}`;
    if (masked?.has(node)) return `masked:${path}:${sha256(masked.get(node))}`;
    return isDir(node) ? `dir:${path}:${fingerprintDir(node, exclude)}` : `file:${path}:${hashFile(node)}`;
  };
  /** The files any of `members` names by path (not through an import slot), and the members that read their own location:
   *  these keep path rows. `computeState` takes it once over every member of every key of a tree (the `collect` pass),
   *  so a tool that reads a core file by name keeps that file's path in the core key. */
  const pathNamed = (members) => {
    const named = new Set();
    for (const node of members) {
      if (!isFile(node)) continue;
      const { exec, mention, urls } = edges(node);
      const code = codeOf(node, null);
      const slots = new Set(code ? code.specs.map((spec) => inputPath(node, spec, true)).filter(Boolean) : []);
      for (const target of [...exec, ...mention, ...urls]) if (!slots.has(target)) named.add(target);
      if (code && info(node).selfLocated) named.add(node);
    }
    return named;
  };
  /** `collect` (a Set): record the members and key nothing (computeState's first pass). `named`: pathNamed over every key's
   *  members; without it the call's own members stand in (a receipt or a lone call). */
  const rowsOf = (nodes, { exclude = null, masked = null, pathBlind = false, named = null, collect = null } = {}) => {
    const members = new Set([...nodes].filter((node) => !exclude?.has(node)));
    if (collect) { for (const node of members) collect.add(node); return [...members].map((node) => relative(root, node)).sort(); }
    if (!pathBlind) return [...members].map((node) => pathRow(node, relative(root, node), exclude, masked)).sort();
    const own = pathNamed(members);
    const blind = (node) => !own.has(node) && !named?.has(node) && !machineLocal(relative(root, node)) && isFile(node);
    const identity = (from, spec) => {
      const target = inputPath(from, spec, true);
      if (!target) return `p:${spec}`;
      if (!members.has(target) || !blind(target)) return `f:${relative(root, target)}`;
      const code = codeOf(target, masked);
      return code ? `c:${code.l1}` : `b:${hashFile(target)}`;
    };
    return [...members].map((node) => {
      const path = relative(root, node);
      if (!blind(node)) return pathRow(node, path, exclude, masked);
      const code = codeOf(node, masked);
      if (code) return `${masked?.has(node) ? 'mcode' : 'code'}:${sha256([code.l1, ...code.specs.map((spec) => identity(node, spec))].join('\n'))}`;
      if (CODE_EXTENSIONS.has(extname(node))) return pathRow(node, path, exclude, masked); // the parser refused it
      return `blob:${hashFile(node)}`;
    }).sort();
  };
  /** (arch-18) A value derived from a file's bytes, kept in the store under `id` (which must name those bytes' hash). */
  const memo = (id, compute) => {
    if (!(id in store.byHash)) { store.byHash[id] = compute(); dirty = true; }
    return store.byHash[id];
  };
  /** (arch-18) A module's path-blind code and whether it reads its own location, or null for a file that is no module. */
  const codeInfo = (file) => (CODE_EXTENSIONS.has(extname(file)) && isFile(file) && !LEAF_FILE.test(file)
    ? { code: info(file).code ?? null, selfLocated: !!info(file).selfLocated } : null);
  const persist = () => {
    if (!dirty || overlaid.size) return; // an overlay's parses are a receipt's, never the shared cache's
    let previous;
    try { previous = JSON.parse(readFileSync(storePath, 'utf8')); } catch {}
    if (previous?.parserHash === parserHash) {
      store.byHash = { ...previous.byHash, ...store.byHash };
      store.digests = { ...previous.digests, ...store.digests };
    }
    mkdirSync(cacheDir, { recursive: true });
    const temporary = `${storePath}.${process.pid}.tmp`;
    writeFileSync(temporary, JSON.stringify(store));
    renameSync(temporary, storePath);
    dirty = false;
  };
  return { root, hashFile, hashLargeFile, readText, fingerprintDir, edges, closure, rowsOf, pathNamed, codeInfo, memo, persist, isDir, isFile,
    rel: (path) => relative(root, path), abs: (path) => resolve(root, path) };
}
