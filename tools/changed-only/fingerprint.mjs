// Changed-only fingerprints: which (step, tank id) pairs must be regenerated. First-party tooling: Kevin B. Liu.
//
// Every (step, id) has an input key and an output key, recorded in release/fingerprints.tsv when the step last ran:
//   inKey(step, id)  = H(schema, toolchain, tool(step), builderKey(id), rowsKey(step, id))
//   outKey(step, id) = H(the id's rows in every table the step writes)
//   tool(step)       = the tool's static closure stopped at the fleet (core and per-id tables), its declared dynamic
//                      reads, the environment variables any closure file reads (with values) and the step definition
//                      (canonical flags included)
//   builderKey(id)   = H(core, roster, group(g) for every fleet group on the id's spec chain)
//   core             = every file the fleet entry modules reach without going through a group's builder registration
//                      (specs, the factory, kits, materials, generated spec data, the index/loader maps); a file with
//                      declared shader text (steps.mjs SHADER_TEXT, 274; its marked regions, 279) keyed with that text
//                      masked, which only the GPU steps key (their page compiles it)
//   group(g)         = the files fleetFactory GROUP_LOADERS[g] reaches beyond the core
//   rowsKey          = the rows of every per-id table the fleet reaches, for every id on the spec chain, minus the
//                      step's own rows of this id; with the balance pass out of the core (steps.mjs BALANCE), each id's
//                      registered spec without its combat leaves (SPEC_REST), and the leaves too (SPEC_COMBAT) for a step
//                      whose rowReads name them
// A file in any of these sets is one row (arch-18, T-graph-3, graph.mjs rowsOf `pathBlind`): a module reached only through
// import statements is its code (code-tokens.mjs: comments and whitespace dropped, bundler annotations kept, each import
// slot filled with what it imports), with no path, so a move, a rename or a comment keys nothing; a file any member names
// by path, a directory, and a module that reads its own location keep their path and bytes. KEYS_279 keys every file by
// path and bytes, for the re-key (rekey.mjs --from=279).
// (arch-30) A step with `keys: 'rows'` (steps.mjs ROWS_ENTRY_EXPORTS) builds no tank and is keyed on its rows alone:
//   inKey(step, id)  = H(schema, toolchain, tool'(step), roster, rowsKey(step, id))
// tool' walks the tool through the shared core and stops at the fleet entries and loaders; rowsKey keys its rowReads (a
// projection where one names it) and the spec rest row, never every table the build reaches. A tool that imports more
// than a listed data lookup from an entry, or reaches a group file or an unnamed table, is keyed as a builder step and
// the step records why (rowsRefused). A `rowReadsOnly` table keys only the steps whose rowReads name it.
// An id is changed when its row is missing, its inKey moved or its outKey moved (an output edited outside the chain).
// Anything the graph cannot see fails closed: an undeclared dynamic read or a computed import makes the step run on
// every id; a roster change, a missing manifest or a frame edit of an output file runs the step on the whole fleet.
// The roster is recorded per step (272): `roster <step> <hash>`, the roster that step's keys were last taken against on
// the whole fleet. A single table-wide line moved only with a chain that selected every step, so a partial chain (every
// step but the gate, --no-world) recorded keys under the new roster and left the old line, and every later resolve read
// "full 311 (roster)" for every step: no pass could ever settle (the 271/272 Abrams "fixpoint", whose 8 ids were only
// the roster's first 8).
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import ts from 'typescript-compiler-api';
import { accessorPin, createGraph, h16, sha256 } from './graph.mjs';
import { budgetedSync, watchChild } from './childBudget.mjs';
import { AGGREGATES, BALANCE, DECLARED_DYNAMIC, FLEET_API_TOKENS, FLEET_API_USERS, FLEET_ENTRIES, GROUP_LOADERS_FILE, LOADER_FILES,
  isCatalogFile, MAP_REGISTRY_FILE, PER_ID_ACCESSORS, PROCESS_MARKER_ENV, ROWS_ENTRY_EXPORTS, rowReadName, rowReadTable, SCHEDULING_ENV, SHADER_TEXT,
  SPEC_COMBAT, SPEC_REST, STEPS, TABLES, WORLD_OUTPUTS, WORLD_STEPS, stepDefinition } from './steps.mjs';
import { maskShaderText, switchSites } from './shader-text.mjs';
import { expandGlobs, declaredNotInput, tableFileList } from './globs.mjs';
import { computeWorldState, tokenPin } from './world.mjs';

export const SCHEMA = 1;
// A receipt a fleet record only names (docs/references/concepts/*.json lists its receipts) is no build input either: no
// fleet module runs a receipt or reads a file (266: five such receipts sat in the core key, so an edit to one marked
// every id). One a fleet module imports is still executed, and keyed.
const MENTION_ONLY_DATA = /(?:\.(?:md|txt|pdf|glb|gltf|obj|fbx|blend|png|jpe?g|webp|svg)$)|^public\/models\/|\.selftest\.mjs$/;
export const MANIFEST_PATH = 'release/fingerprints.tsv';
const H = (...parts) => h16(parts.join('\n'));

/** GROUP_LOADERS in fleetFactory.ts: group -> the literal modules its loader imports. Throws on anything else. */
export function parseGroupLoaders(text, filename = GROUP_LOADERS_FILE) {
  const source = ts.createSourceFile(filename, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  let object = null;
  const find = (node) => {
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.name.text === 'GROUP_LOADERS') {
      const dig = (expr) => {
        if (!expr) return null;
        if (ts.isObjectLiteralExpression(expr)) return expr;
        if (ts.isCallExpression(expr)) return dig(expr.arguments[0]);
        if (ts.isSatisfiesExpression?.(expr) || ts.isAsExpression(expr) || ts.isParenthesizedExpression(expr)) return dig(expr.expression);
        return null;
      };
      object = dig(node.initializer);
    }
    ts.forEachChild(node, find);
  };
  find(source);
  if (!object) throw new Error(`${filename}: GROUP_LOADERS object not found`);
  const groups = {};
  for (const property of object.properties) {
    if (!ts.isPropertyAssignment(property)) throw new Error(`${filename}: GROUP_LOADERS entry is not a plain property`);
    const name = property.name.getText(source).replace(/^['"]|['"]$/g, '');
    const modules = [];
    const visit = (node) => {
      if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword) {
        const arg = node.arguments[0];
        if (!arg || !ts.isStringLiteralLike(arg)) throw new Error(`${filename}: GROUP_LOADERS.${name} has a computed import`);
        modules.push(arg.text);
      }
      ts.forEachChild(node, visit);
    };
    visit(property.initializer);
    if (!modules.length) throw new Error(`${filename}: GROUP_LOADERS.${name} imports no module`);
    groups[name] = modules;
  }
  return groups;
}

/** The rows child's CPU budget: about 60 s of CPU warm. Its limit is the CPU its tree spends, never wall: at load ~500
 *  (2026-10-20) a healthy read overran a 5-minute wall limit and failed the chain, and 30 minutes only moved the load
 *  where it fails (268). Watched like the chain's own children (childBudget.mjs watchChild), with its hang cap. */
const ROWS_CPU_S = 1800;
/** The rows JSON's ceiling (the whole fleet's rows are about 30 MB). */
const ROWS_MAX_BYTES = 256 * 1024 * 1024;

/** The rows child's command line and options, one shape for both reads. */
export function rowsChildArgv(root, tableModule = null) {
  return ['--max-old-space-size=4096', join(import.meta.dirname, 'rows-child.mjs'), root, ...(tableModule ? [tableModule] : [])];
}
const rowsChildEnv = (env) => ({ ...env, NODE_OPTIONS: '' });

/** The rows, read synchronously for a caller outside a chain (computeState without `rows`): the runner and its child stay
 *  in the caller's process group, so a terminal's ^C reaches them, and the runner stops the child's tree when it is
 *  signalled or its caller dies (childBudget.mjs budgetedSync). */
export function readRows(root, env, tableModule = null) {
  const out = budgetedSync(process.execPath, rowsChildArgv(root, tableModule), {
    budgetS: ROWS_CPU_S, cwd: root, encoding: 'utf8', maxBuffer: ROWS_MAX_BYTES,
    env: rowsChildEnv(env), stdio: ['ignore', 'pipe', 'pipe'],
  });
  return JSON.parse(out);
}

/**
 * (round 8 Y10 s6-06) The rows, read by a chain: rows-child starts through the chain's own child groups (chain-lifecycle
 * createChildGroups: its own process group, which the chain's stop signals, waits for and sweeps) and is awaited, watched
 * by the same CPU budget and hang cap as the synchronous read. The synchronous read held the chain's event loop, so its
 * stop handler waited for the whole read (minutes under load), and a run of zero-change steps chained their reads through
 * microtasks without ever letting it run. Resolves with the rows; rejects on a budget or hang verdict, a failed child or
 * output past ROWS_MAX_BYTES, and with a stop marker (chain-lifecycle isChainStop) when the chain's stop ended the read or
 * refused to start it. `watch`: watchChild's hangS, pollMs and graceMs (the selftests shorten them).
 */
export function readRowsAsync(root, env, tableModule = null, { groups, watch: watchOptions = {} } = {}) {
  if (typeof groups?.spawn !== 'function') throw new TypeError('readRowsAsync reads through the chain\'s child groups (chain-lifecycle createChildGroups)');
  return new Promise((resolveRows, rejectRows) => {
    const child = groups.spawn(process.execPath, rowsChildArgv(root, tableModule),
      { cwd: root, env: rowsChildEnv(env), stdio: ['ignore', 'pipe', 'pipe'] });
    const out = [], err = [];
    let bytes = 0, errBytes = 0, overflow = false, failed = null;
    const watch = watchChild(child.pid, { budgetS: ROWS_CPU_S, ...watchOptions });
    child.stdout.on('data', (chunk) => {
      if (overflow) return;
      bytes += chunk.length;
      if (bytes > ROWS_MAX_BYTES) { overflow = true; try { child.kill('SIGTERM'); } catch { /* gone */ } return; }
      out.push(chunk);
    });
    child.stderr.on('data', (chunk) => { err.push(chunk); errBytes += chunk.length; while (errBytes > 65_536 && err.length > 1) errBytes -= err.shift().length; });
    child.once('error', (error) => {
      failed = error;
      // a child that never started never closes its watch's tree: settle here (close, if it comes, finds it settled)
      if (!child.pid) { watch.stop(); rejectRows(new Error(`rows-child did not start: ${error.message}`)); }
    });
    child.once('close', (code, signal) => {
      watch.stop();
      const stderr = Buffer.concat(err).toString('utf8').trim().split('\n').slice(-8).join('\n');
      if (groups.stopping) { rejectRows(groups.stopMarker(`the rows read ended (${signal ?? `exit ${code}`})`)); return; }
      if (watch.verdict) { rejectRows(new Error(`rows-child stopped: ${watch.verdict.message}`)); return; }
      if (overflow) { rejectRows(new Error(`rows-child wrote more than ${ROWS_MAX_BYTES} bytes`)); return; }
      if (failed || code !== 0) { rejectRows(new Error(`rows-child ${failed ? `failed: ${failed.message}` : `exited ${code ?? signal}`}${stderr ? `: ${stderr}` : ''}`)); return; }
      try { resolveRows(JSON.parse(Buffer.concat(out).toString('utf8'))); } catch (error) { rejectRows(new Error(`rows-child wrote no rows JSON: ${error.message}`)); }
    });
  });
}

/**
 * The toolchain: what runs every tool, by what changes its output (268): the schema, Node, the platform and
 * package-lock.json. Two checkouts on one lock agree whatever their installs' bookkeeping (node_modules/.package-lock.json
 * differs between in-sync installs of one lock by npm's peer flags) and NODE_OPTIONS (the chain sets its tools' own; a
 * heap cap decides nothing); installDrift holds the install to the lock instead. A change runs every step on every id.
 */
export function toolchainOf(root, readLock = (file) => (existsSync(file) ? readFileSync(file, 'utf8') : null)) {
  const lock = readLock(resolve(root, 'package-lock.json'));
  const parts = [`schema:${SCHEMA}`, `node:${process.version}`, `platform:${process.platform}/${process.arch}`,
    `package-lock:${lock == null ? 'missing' : lockDigest(lock)}`];
  return { toolchain: H(...parts), parts };
}

/**
 * package-lock.json's part of the toolchain: the lock without the root package's own version, at its top level and in its
 * "" package (release-version-280). package.json's version is the release (Kevin 2026-12-01: 280.0.0, 280.1.0, ...) and
 * npm mirrors it there; a release bump changes no tool, so it must not run every step on every id. Everything else in
 * the lock keys (a dependency edit still moves the toolchain); a lock that does not parse keys on its raw bytes.
 * `blankRootVersion: false` is resolver.selftest's control only (the same digest with the bump left in).
 */
export function lockDigest(text, { blankRootVersion = true } = {}) {
  let lock;
  try { lock = JSON.parse(String(text)); } catch { return sha256(String(text)); }
  if (!lock || typeof lock !== 'object') return sha256(String(text));
  if (blankRootVersion) {
    delete lock.version;
    if (lock.packages?.[''] && typeof lock.packages[''] === 'object') delete lock.packages[''].version;
  }
  return sha256(JSON.stringify(lock));
}

/** What moved between a table's toolchain and `parts` (this run's), part by part; a table recorded before 268 keeps
 *  no parts, so this run's are named. */
export function toolchainChange(manifest, parts) {
  if (!manifest?.toolchainParts?.length) return `the table records no parts; this run: ${parts.join(', ')}`;
  const named = (list) => new Map(list.map((part) => [part.slice(0, part.indexOf(':')), part.slice(part.indexOf(':') + 1)]));
  const was = named(manifest.toolchainParts), now = named(parts);
  return [...new Set([...was.keys(), ...now.keys()])].filter((key) => was.get(key) !== now.get(key))
    .map((key) => `${key}: ${was.get(key) ?? 'absent'} recorded, ${now.get(key) ?? 'absent'} here`).join('; ')
    || `the same parts under another formula: ${parts.join(', ')}`;
}

/**
 * How node_modules departs from package-lock.json, by npm's record of the install (node_modules/.package-lock.json):
 * installed versions other than the lock's, packages the lock does not name, and packages it requires (not optional or
 * peer) that are not installed. Empty when the install is the lock's, whatever its bookkeeping (268: the toolchain keys
 * the lock, so a stale install would run other tools under the lock's key).
 */
export function installDrift(root) {
  const packages = (file) => { try { return JSON.parse(readFileSync(resolve(root, file), 'utf8')).packages ?? {}; } catch { return null; } };
  const lock = packages('package-lock.json'), installed = packages('node_modules/.package-lock.json');
  if (!lock) return ['package-lock.json does not read'];
  if (!installed) return ['nothing installed (node_modules/.package-lock.json)'];
  const name = (path) => path.replace(/^node_modules\//, '');
  return [
    ...Object.entries(installed).filter(([path, pkg]) => lock[path] && lock[path].version !== pkg.version)
      .map(([path, pkg]) => `${name(path)} ${pkg.version} installed, ${lock[path].version} locked`),
    ...Object.keys(installed).filter((path) => !lock[path]).map((path) => `${name(path)} installed, not locked`),
    ...Object.entries(lock).filter(([path, pkg]) => path && !installed[path] && !pkg.optional && !pkg.devOptional && !pkg.peer)
      .map(([path]) => `${name(path)} locked, not installed`),
  ];
}

/**
 * Why a checkout's checks must not run (272, plan 043), or null: its install departs from package-lock.json. The gate
 * and the receipt runner refuse such a checkout, since a stale install can lack a tool (Oxlint) and the result cache keys
 * PASSes on the lockfile, not on what is installed. A linked node_modules is read through its link. Never installs.
 */
export function installRefusal(root, drift = installDrift) {
  const found = drift(root);
  if (!found.length) return null;
  const shown = found.slice(0, 12).map((line) => `  ${line}`);
  if (found.length > shown.length) shown.push(`  ... and ${found.length - shown.length} more`);
  return [`node_modules does not match package-lock.json (${found.length} difference${found.length === 1 ? '' : 's'}):`, ...shown,
    'run npm ci'].join('\n');
}

/**
 * The fingerprint state of a tree: the fleet partition, the roster, every row, and per step either a decomposed tool key
 * or a fail-closed reason. `rows` may be injected (tests); otherwise one child process reads them.
 */
export const DEFAULT_CONFIG = Object.freeze({
  tables: TABLES, aggregates: AGGREGATES, fleetEntries: FLEET_ENTRIES, loaderFiles: LOADER_FILES,
  groupLoadersFile: GROUP_LOADERS_FILE, declared: DECLARED_DYNAMIC, accessors: PER_ID_ACCESSORS, balance: BALANCE,
  // (arch-30) what a rows step may import from a fleet entry (steps.mjs ROWS_ENTRY_EXPORTS)
  entryExports: ROWS_ENTRY_EXPORTS,
  // (274) shader text the CPU and world keys mask (steps.mjs SHADER_TEXT)
  shaderText: SHADER_TEXT,
  // (279) which files are string catalogs (steps.mjs isCatalogFile): a step that declares `catalogKeys` keys those keys'
  // values in them, not their bytes
  catalogs: isCatalogFile,
  // (274) stopAtFleetCore: the world closures stop at the whole fleet core, which `fleetKey` holds, not only at its entry
  // modules (world.mjs)
  world: Object.freeze({ registryFile: MAP_REGISTRY_FILE, outputs: WORLD_OUTPUTS, fleetApiUsers: FLEET_API_USERS,
    fleetApiTokens: FLEET_API_TOKENS, stopAtFleetCore: true }),
  // (arch-18, T-graph-3) rows of what a file computes, not where it lies (graph.mjs rowsOf `pathBlind`)
  pathBlind: true,
  // (arch-30) honour `keys: 'rows'` (steps.mjs); the older formulas below predate it and key every step with its builders
  rowsKeys: true,
});

/**
 * (274) The keys as 273 took them: no shader text masked, the world closures stopped at the fleet entry modules alone, and
 * tools/media-r5/paths.mjs's folders still read as inputs. Only tools/changed-only/rekey.mjs (and its receipt) reads it, to
 * carry a table recorded under 273's keys over to these without a regen; delete it with that tool once main's table is
 * re-keyed.
 */
/** (279) The string catalogs as 267 to 274 listed them: the other five locales' catalogs were keyed whole. */
const CATALOGS_274 = Object.freeze(['src/ui/i18nCatalog.en-US.json', 'src/ui/i18nCatalog.zh-CN.json']);
const listedCatalog = (path) => CATALOGS_274.includes(path);

export const KEYS_273 = Object.freeze({ ...DEFAULT_CONFIG, pathBlind: false, rowsKeys: false, shaderText: Object.freeze({}), catalogs: listedCatalog,
  declared: Object.freeze(Object.fromEntries(Object.entries(DECLARED_DYNAMIC).filter(([file]) => file !== 'tools/media-r5/paths.mjs'))),
  world: Object.freeze({ ...DEFAULT_CONFIG.world, stopAtFleetCore: false }) });

/**
 * (279) The keys as 274 took them: the declared constants masked, none of the marked regions (shader-text.mjs),
 * FIELD_DUST_GLSL keyed, and only the en-US and zh-CN string catalogs taken out of the GPU steps' keys. tools/changed-only/rekey.mjs --from=274 carries a table recorded under them over to these
 * without a regen (these key a part of what they keyed); delete it with that option once main's table is re-keyed.
 */
export const KEYS_274 = Object.freeze({ ...DEFAULT_CONFIG, pathBlind: false, rowsKeys: false, shaderText: Object.freeze({
  'src/vehicles/materials.ts': Object.freeze({
    consts: Object.freeze(SHADER_TEXT['src/vehicles/materials.ts'].consts.filter((name) => name !== 'FIELD_DUST_GLSL')),
  }),
}), catalogs: listedCatalog });

/**
 * (arch-18) The keys as 279 took them: every file by its path and bytes, so a move, a rename or a comment re-keyed every id
 * that loads the file (arch-15's src/lazy move: 313 ids and 33 maps for no output byte). tools/changed-only/rekey.mjs
 * --from=279 carries a table recorded under them over to these without a regen (these key a part of what they keyed);
 * delete it with that option once main's table is re-keyed.
 */
export const KEYS_279 = Object.freeze({ ...DEFAULT_CONFIG, pathBlind: false, rowsKeys: false });


/** The tokens that pin the balance pass's importers (steps.mjs BALANCE): its own `tokens` and every name its entries
 *  export, so a new pass's call line is pinned without an edit to the declaration (265: applyBuildFootings's call line
 *  was not). */
export function balanceTokens(root, balance) {
  const exported = balance.entries.flatMap((file) => {
    const path = resolve(root, file);
    return existsSync(path)
      ? [...readFileSync(path, 'utf8').matchAll(/^export\s+(?:async\s+)?(?:function\*?|const|let|var|class)\s+([A-Za-z_$][\w$]*)/gm)].map((match) => match[1])
      : [];
  });
  return [...new Set([...balance.tokens, ...exported])];
}

export function computeState(options = {}) {
  // (arch-18) Path-blind keys take two passes over one graph: the first records the members of every key (no hashing), and
  // the files any of them names by path keep path rows in all of them (graph.mjs pathNamed): a tool that reads a core file
  // by name keeps that file's path in the core key, though the core never names it.
  const config = { ...DEFAULT_CONFIG, ...(options.config ?? {}) };
  if (!config.pathBlind || options.named || options.collect) return computeStateOnce(options);
  const root = resolve(options.root);
  const graph = options.graph ?? graphFor(root, config, options.cacheDir);
  const rows = options.rows ?? readRows(root, options.env ?? process.env, options.tableModule ?? null);
  const collect = new Set();
  computeStateOnce({ ...options, root, graph, rows, collect });
  return computeStateOnce({ ...options, root, graph, rows, named: graph.pathNamed(collect) });
}

function graphFor(root, config, cacheDir) {
  const declared = config.declared ?? DEFAULT_CONFIG.declared;
  const importHelpers = Object.fromEntries(Object.entries(declared)
    .filter(([, declaration]) => declaration.importHelper).map(([file, declaration]) => [file, declaration.importHelper]));
  return createGraph({ root, importHelpers, ...(cacheDir ? { cacheDir } : {}) });
}

function computeStateOnce({ root, steps = STEPS, worldSteps = WORLD_STEPS, env = process.env, rows = null, graph = null, cacheDir,
  config = DEFAULT_CONFIG, tableModule = null, toolchainOverride = null, named = null, collect = null } = {}) {
  root = resolve(root);
  const { tables: TABLES, aggregates: AGGREGATES, fleetEntries: FLEET_ENTRIES, loaderFiles: LOADER_FILES,
    groupLoadersFile: GROUP_LOADERS_FILE, declared: DECLARED_DYNAMIC, accessors: ACCESSORS, balance: BALANCE_PASS,
    shaderText: SHADER_DECLARED = {}, catalogs: isCatalog, entryExports: ENTRY_EXPORTS = {}, rowsKeys: ROWS_KEYS = true } = { ...DEFAULT_CONFIG, ...config };
  const declaredHelpers = Object.fromEntries(Object.entries(DECLARED_DYNAMIC)
    .filter(([, declaration]) => declaration.importHelper).map(([file, declaration]) => [file, declaration.importHelper]));
  graph ??= createGraph({ root, importHelpers: declaredHelpers, ...(cacheDir ? { cacheDir } : {}) });
  const abs = (rel) => resolve(root, rel), rel = (path) => relative(root, path);
  const data = rows ?? readRows(root, env, tableModule);
  const globalReasons = data.errors.map((error) => `rows: ${error}`);
  // Every generator iterates one of these id lists; an id outside the keyed list would never be checked.
  const universe = (list) => JSON.stringify([...new Set(list)].sort());
  if (universe(data.roster.all) !== universe(data.roster.saved) || universe(data.roster.all) !== universe(Object.keys(data.roster.groupById))) {
    globalReasons.push('roster: ALL_TANK_IDS, SAVED_TANK_IDS and the fleet manifest name different ids');
  }

  // Toolchain: what runs every tool (toolchainOf). A change runs every step on every id.
  // (the lock read through the graph, so an overlaid tree's lock is the one keyed)
  const { toolchain: actualToolchain, parts: toolchainParts } = toolchainOf(root, (file) => {
    try { return graph.readText(file); } catch (error) { if (error.code === 'ENOENT') return null; throw error; }
  });
  // toolchainOverride (the freshness receipt only): judge the tree as though it ran on the manifest's toolchain, so a
  // Node or lockfile change on this machine is reported apart instead of marking every id.
  const toolchain = toolchainOverride ?? actualToolchain;

  // Roster: ids, their order, groups, renames. A change runs every step in whole-fleet mode.
  const roster = H(JSON.stringify(data.roster));

  // The values of the catalog keys a step declares (267, steps.mjs `catalogKeys`): one row per key, its value in each
  // catalog the step reaches, in path order ("absent" where it has none). A pattern ending in `*` takes every key with
  // that prefix.
  const catalogCache = new Map();
  const catalogOf = (file) => {
    if (!catalogCache.has(file)) catalogCache.set(file, (() => { try { return JSON.parse(graph.readText(abs(file))); } catch { return {}; } })());
    return catalogCache.get(file);
  };
  const catalogValues = (patterns, files) => {
    const catalogs = [...files].sort().map(catalogOf);
    const keys = [...new Set(catalogs.flatMap((catalog) => Object.keys(catalog)))].filter((key) => patterns.some((pattern) =>
      (pattern.endsWith('*') ? key.startsWith(pattern.slice(0, -1)) : key === pattern)));
    const named = new Set([...patterns.filter((pattern) => !pattern.endsWith('*')), ...keys]);
    return [...named].sort().map((key) => `catalog:${key}:${h16(JSON.stringify(catalogs.map((catalog) => catalog[key] ?? 'absent')))}`);
  };

  // Per-id input files (266): a table's `inputField` names, in each id's row, a file the step writing the table reads for
  // that id, as { path, sha256 } (path as a page fetches it, under public/). Its row is the file's hash when the file is
  // in this checkout, else the hash the row recorded, so a checkout without the file keys the id as the checkout that
  // measured it did. It keys only its own id, never the ids whose spec chains name it. A `graft` beside it (267: a
  // certified second source the registration seats in the first, t90a_burlak_proto's turret) is the id's input as well.
  // Its measured row (267) is the same row from the recorded sha256s alone: what a run stamps (stampedInKeys).
  const inputTables = {}, absentInputs = {}, measuredRows = {};
  for (const [name, table] of Object.entries(TABLES)) {
    if (!table.inputField) continue;
    const input = `${name}.${table.inputField}`;
    inputTables[name] = input;
    const inputRows = {}, measured = (measuredRows[input] = {});
    for (const [id, named] of Object.entries(data.named?.[name] ?? {})) {
      if (typeof named?.path !== 'string') continue;
      const keyOf = (input, what) => {
        const file = abs(join('public', input.path.replace(/^\/+/, '')));
        const digest = graph.hashLargeFile(file);
        if (digest === 'missing') (absentInputs[name] ??= {})[id] ??= `${what} absent here (${rel(file)})`;
        return `${input.path}:${digest === 'missing' ? (input.sha256 ?? 'unrecorded') : digest}`;
      };
      const recordedOf = (input) => `${input.path}:${input.sha256 ?? 'unrecorded'}`;
      const grafted = typeof named.graft?.path === 'string';
      const graft = grafted ? `|${keyOf(named.graft, `${table.inputField} graft`)}` : '';
      inputRows[id] = h16(`${keyOf(named, table.inputField)}${graft}`);
      measured[id] = h16(`${recordedOf(named)}${grafted ? `|${recordedOf(named.graft)}` : ''}`);
    }
    data.rows[input] = inputRows;
  }
  const ownInputs = new Set(Object.values(inputTables));

  // Tables and aggregates.
  const tableFiles = new Map(); // abs file -> table names
  for (const [name, table] of Object.entries(TABLES)) {
    for (const file of tableFileList(root, table, [...new Set([...data.roster.saved, ...data.roster.all])])) {
      if (!tableFiles.has(abs(file))) tableFiles.set(abs(file), new Set());
      tableFiles.get(abs(file)).add(name);
    }
  }
  const aggregateFiles = new Set(AGGREGATES.map(abs));
  const tableStop = new Set([...tableFiles.keys(), ...aggregateFiles]);

  // Fleet partition.
  let groupEntries = {};
  try { groupEntries = parseGroupLoaders(readFileSync(abs(GROUP_LOADERS_FILE), 'utf8')); }
  catch (error) { globalReasons.push(`group loaders: ${error.message}`); }
  const groupEntryFiles = new Map(Object.entries(groupEntries).map(([group, modules]) =>
    [group, modules.map((module) => resolve(dirname(abs(GROUP_LOADERS_FILE)), module))]));
  const allGroupEntries = new Set([...groupEntryFiles.values()].flat());
  const loaderFiles = new Set(LOADER_FILES.map(abs));
  // The balance pass (steps.mjs BALANCE) leaves the core when its pinned importers are the only files importing it: what
  // it does to the registered specs is keyed per id by the spec rows. A stale pin keeps it in the core.
  const balanceEntries = new Set((BALANCE_PASS?.entries ?? []).map(abs).filter((file) => existsSync(file)));
  const balanceImporters = new Set();
  let balanceReason = null;
  if (balanceEntries.size) {
    const stale = Object.entries(BALANCE_PASS.importers).flatMap(([file, declaration]) => {
      const pin = existsSync(abs(file)) ? tokenPin(readFileSync(abs(file), 'utf8'), balanceTokens(root, BALANCE_PASS)) : 'missing';
      return pin === declaration.pin ? [] : [`${file} (now ${pin})`];
    });
    if (stale.length) balanceReason = `importer pin stale: ${stale.join(', ')}`;
    else for (const file of Object.keys(BALANCE_PASS.importers)) balanceImporters.add(abs(file));
  }
  const coreClosure = graph.closure(FLEET_ENTRIES, {
    stop: tableStop,
    skip: (from, to) => (loaderFiles.has(from) && allGroupEntries.has(to)) || (balanceImporters.has(from) && balanceEntries.has(to)),
  });
  // A file only named (never imported) by fleet code is hashed as an input, except data no fleet module can read:
  // fleet sources run in Node tools without file access (checked below) and the playable fleet never loads a source
  // model (AGENTS.md: "Source GLBs are comparison/authoring inputs, never a playable loading path").
  const executed = new Set(coreClosure.expanded);
  const fleetData = (file, closure) => !closure.expanded.has(file) && !graph.isDir(file) && MENTION_ONLY_DATA.test(rel(file));
  const coreSet = new Set([...coreClosure.files].filter((file) => !tableFiles.has(file) && !fleetData(file, coreClosure)));
  const reachedTables = new Set();
  const reach = (stopped) => {
    for (const file of stopped) {
      for (const name of tableFiles.get(file) ?? []) reachedTables.add(name);
      // An index or loader map reaches every shard it imports.
      if (aggregateFiles.has(file)) for (const target of graph.edges(file).exec) for (const name of tableFiles.get(target) ?? []) reachedTables.add(name);
    }
  };
  reach(coreClosure.stopped);
  const groupFiles = {};
  for (const [group, entries] of groupEntryFiles) {
    const closure = graph.closure(entries.map(rel), { stop: new Set([...coreSet, ...tableStop]) });
    for (const file of closure.expanded) executed.add(file);
    groupFiles[group] = new Set([...closure.files].filter((file) => !coreSet.has(file) && !tableStop.has(file) && !fleetData(file, closure)));
    reach(closure.stopped);
  }
  // The balance closure beyond the core: executed (checked below like any fleet module), keyed only through the spec rows.
  // An entry another fleet module imports is in the core already.
  const balanceRoots = [...balanceEntries].filter((file) => !coreSet.has(file));
  const balanceFiles = new Set();
  if (balanceImporters.size && balanceRoots.length) {
    const closure = graph.closure(balanceRoots.map(rel), { stop: new Set([...coreSet, ...tableStop]) });
    for (const file of closure.expanded) executed.add(file);
    for (const file of closure.files) if (!coreSet.has(file) && !tableStop.has(file) && !fleetData(file, closure)) balanceFiles.add(file);
    reach(closure.stopped);
  } else if (balanceEntries.size && !balanceReason) balanceReason = 'another fleet module imports it';
  const specRows = balanceFiles.size > 0;
  // What the module tables and index maps execute beyond the fleet (a decoder: auxiliaryRoofGuns.generated.ts decodes its
  // rows with auxiliaryRoofGunsCodec.ts). It runs whenever a table loads and reaches a build only through the table's
  // exports, which the rows key; the runtime traces (closure-trace.mjs, trace-check.mjs) accept its loads. It is
  // executed, so checked below like any fleet module; one a builder or tool imports itself is in that closure, keyed there.
  const fleetFiles = new Set([...coreSet, ...Object.values(groupFiles).flatMap((files) => [...files]), ...balanceFiles]);
  const tableModules = [...tableStop].filter((file) => graph.isFile(file) && !file.endsWith('.json'));
  const tableClosure = graph.closure(tableModules.map(rel), { stop: fleetFiles });
  const tableImports = new Set([...tableClosure.expanded].filter((file) => !fleetFiles.has(file) && !tableStop.has(file)));
  for (const file of tableImports) executed.add(file);
  // (arch-30) a `rowReadsOnly` table keys only the steps whose rowReads name it (TABLES; rows-trace.mjs --rows proves it)
  const buildReadTables = [...reachedTables].filter((name) => !TABLES[name]?.rowReadsOnly).sort();
  const fleetReadTables = [...reachedTables].sort();

  // Dynamic reads: declared and pinned, or fail closed.
  const dynamicProblem = (file) => {
    const { flags } = graph.edges(file);
    const dynamic = flags.broad || flags.opaqueImport || flags.opaqueEnvironment || flags.unresolved || flags.git
      || flags.browser || flags.helperComputed.length || flags.sites.length;
    if (!dynamic) return null;
    const declaration = DECLARED_DYNAMIC[rel(file)];
    if (!declaration) return `undeclared dynamic read in ${rel(file)}`;
    if (flags.helperComputed.length) return `computed ${declaration.importHelper}() call in ${rel(file)}`;
    const pin = h16(flags.sites.join('\n'));
    if (pin !== declaration.pin) return `declaration pin stale for ${rel(file)} (now ${pin})`;
    return null;
  };
  const environmentOf = (files) => [...new Set([...files].flatMap((file) => graph.edges(file).flags.environment))].sort();
  const envRows = (names) => names.filter((name) => !Object.hasOwn(SCHEDULING_ENV, name))
    .map((name) => `env:${name}=${Object.hasOwn(PROCESS_MARKER_ENV, name) ? '<unset>' : env[name] ?? '<unset>'}`);

  for (const file of executed) {
    const problem = dynamicProblem(file);
    if (problem) globalReasons.push(`fleet: ${problem}`);
    // The mention rule above holds only while no executed fleet module can read a file.
    if (graph.edges(file).flags.fileAccess) {
      globalReasons.push(`fleet: ${rel(file)} can read files`);
    }
  }
  const executedOf = (files) => [...files].filter((file) => executed.has(file));
  // (274) Shader text (steps.mjs SHADER_TEXT): a fleet file's declared GLSL runs only inside a compile hook, which Node never
  // calls, so the core, the groups, the CPU steps and the world key the file with it masked; the GPU steps key its bytes
  // (their page compiles it). A declaration the checker refuses keeps the file keyed by its bytes everywhere.
  // (279) A masked region may set a shader switch (a COT_ define) only no module Node runs for a CPU or world step names
  // outside the masked text: the fleet's executed modules here (else the file is keyed whole), each CPU and world tool's
  // below (else that step runs on every id or map). Then the define steers only the shader compiler.
  const shaderMasked = new Map(), shaderProblems = [], shaderSwitches = [];
  // (arch-18) a file's switch sites, kept in the graph's store by its bytes: computeState's two passes and every later call
  // read each executed file's text once
  const sitesIn = (file, switches) => graph.memo(`switch-sites:${rel(file)}:${graph.hashFile(file)}:${switches.join(',')}`,
    () => switchSites(graph.readText(file), rel(file), switches));
  for (const [file, declaration] of Object.entries(SHADER_DECLARED)) {
    if (!graph.isFile(abs(file))) { shaderProblems.push(`${file}: no such file`); continue; }
    const { masked, problems, switches } = maskShaderText(graph.readText(abs(file)), file, declaration);
    if (masked === null) { shaderProblems.push(...problems.map((problem) => `${file}: ${problem}`)); continue; }
    // (a node the graph holds may name no file here: an untracked build output a module only names)
    const named = [...executed].filter((other) => graph.isFile(other)).sort().flatMap((other) => (other === abs(file) ? switchSites(masked, rel(other), switches) : sitesIn(other, switches))
      .map((name) => `${file}: its switch ${name} is named in ${rel(other)}${other === abs(file) ? ' outside its regions' : ''}`));
    if (named.length) { shaderProblems.push(...named); continue; }
    shaderMasked.set(abs(file), masked); // its masked text (graph.mjs rowsOf keys it: by bytes, or path-blind by its code)
    shaderSwitches.push(...switches);
  }
  /** A tool file that names a masked switch: the step (a CPU or world one) cannot trust the mask. */
  const shaderSwitchProblem = (file) => {
    const named = shaderSwitches.length && !shaderMasked.has(file) && graph.isFile(file) ? sitesIn(file, shaderSwitches) : [];
    return named.length ? `${rel(file)} names the shader switch ${named.join(', ')} that a masked region sets` : null;
  };
  const { pathBlind = false } = { ...DEFAULT_CONFIG, ...config };
  const pageRows = (files, options = {}) => graph.rowsOf(files, { ...options, pathBlind, named, collect });
  const nodeRows = (files, options = {}) => pageRows(files, { ...options, masked: shaderMasked });
  const core = H(...nodeRows(coreSet), ...envRows(environmentOf(executedOf(coreSet))),
    ...[...aggregateFiles].map((file) => `agg:${rel(file)}:${graph.hashFile(file)}`));
  const groups = Object.fromEntries(Object.entries(groupFiles).map(([group, files]) =>
    [group, H(...nodeRows(files), ...envRows(environmentOf(executedOf(files))))]));
  // what a page compiles: the bytes of every masked file the fleet builds with
  const shaderRows = [...shaderMasked.keys()].filter((file) => executed.has(file)).map((file) => `shader:${rel(file)}:${graph.hashFile(file)}`).sort();

  /**
   * (arch-30) What a file of a rows step's closure imports from a fleet entry or loader, held to ENTRY_EXPORTS: a side-effect
   * load (`import './x.ts'`, `await import(...)` as a statement) and the listed names of a named import or of a
   * destructured `await import()` pass; a default or namespace import, a re-export, an unlisted name or an import() used any
   * other way is refused. A listed name is data the roster and spec rows key (ROWS_ENTRY_EXPORTS).
   */
  const entryImportProblems = (file) => {
    const targets = [...graph.edges(file).exec].filter((target) => FLEET_ENTRIES.concat(LOADER_FILES).map(abs).includes(target));
    if (!targets.length) return [];
    const text = graph.readText(file), problems = [];
    const source = ts.createSourceFile(rel(file), text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
    const entryOf = (specifier) => {
      if (!specifier.startsWith('.')) return null;
      const target = resolve(dirname(file), specifier);
      return targets.includes(target) ? rel(target) : null;
    };
    const check = (entry, names, how) => {
      const allowed = ENTRY_EXPORTS[entry] ?? [];
      if (how) problems.push(`${rel(file)}: ${how} of ${entry}`);
      for (const name of names) if (!allowed.includes(name)) problems.push(`${rel(file)} imports ${name} from ${entry} (not a data lookup ROWS_ENTRY_EXPORTS lists)`);
    };
    const seen = new Set();
    const visit = (node) => {
      if ((ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) && node.moduleSpecifier && ts.isStringLiteral(node.moduleSpecifier)) {
        const entry = entryOf(node.moduleSpecifier.text);
        if (entry) {
          seen.add(entry);
          if (ts.isExportDeclaration(node)) check(entry, [], 're-export');
          else {
            const clause = node.importClause;
            if (clause?.name) check(entry, [], 'default import');
            const bindings = clause?.namedBindings;
            if (bindings && ts.isNamespaceImport(bindings)) check(entry, [], 'namespace import');
            else if (bindings) check(entry, bindings.elements.map((element) => (element.propertyName ?? element.name).text), null);
          }
        }
      }
      if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword && node.arguments[0] && ts.isStringLiteralLike(node.arguments[0])) {
        const entry = entryOf(node.arguments[0].text);
        if (entry) {
          seen.add(entry);
          const awaited = ts.isAwaitExpression(node.parent) ? node.parent : null;
          const holder = awaited?.parent;
          if (holder && ts.isExpressionStatement(holder)) { /* a side-effect load */ }
          else if (holder && ts.isVariableDeclaration(holder) && ts.isObjectBindingPattern(holder.name)
            && holder.name.elements.every((element) => !element.dotDotDotToken && ts.isIdentifier(element.propertyName ?? element.name))) {
            check(entry, holder.name.elements.map((element) => (element.propertyName ?? element.name).text), null);
          } else check(entry, [], 'an import() used other than as a load or a destructured lookup');
        }
      }
      ts.forEachChild(node, visit);
    };
    visit(source);
    for (const target of targets) if (!seen.has(rel(target))) problems.push(`${rel(file)}: an import of ${rel(target)} the parser cannot read`);
    return problems;
  };

  // Per-step tool keys.
  // (arch-30) a rows step (steps.mjs `keys: 'rows'`) walks its tool through the shared core and stops at the fleet entries
  // and loaders; the files it imports from them are held to ROWS_ENTRY_EXPORTS
  const entryStop = new Set([...FLEET_ENTRIES, ...LOADER_FILES].map(abs));
  const allGroupFiles = new Set(Object.values(groupFiles).flatMap((files) => [...files]));
  const tableOfFile = (file) => [...(tableFiles.get(file) ?? []),
    ...(aggregateFiles.has(file) ? [...graph.edges(file).exec].flatMap((target) => [...(tableFiles.get(target) ?? [])]) : [])];
  const rowReadNames = (step) => (step.rowReads ?? []).filter((entry) => specRows || entry !== SPEC_COMBAT).map(rowReadName);
  const stepStates = {};
  for (const step of steps) {
    const reasons = [...globalReasons];
    if (step.keys !== undefined && step.keys !== 'rows') reasons.push(`keys: ${JSON.stringify(step.keys)} is not a key mode ('rows')`);
    const ownTables = new Set(step.outputs);
    // What the step writes: its tables' files, files written whole, and `writes` globs (the icon images beside the
    // manifest). None of it is an input of the step's own key.
    const recorded = new Set([...step.files.map(abs),
      ...[...tableFiles].filter(([, names]) => [...names].some((name) => ownTables.has(name))).map(([file]) => file)]);
    const ownFiles = new Set([...recorded, ...expandGlobs(root, step.writes ?? []).map(abs)]);
    const entries = [step.tool, ...(step.entries ?? [])];
    const gpu = step.device === 'gpu';
    // The tool key in one mode: 'builder' (the core and groups keyed by builderKey) or 'rows' (the core the tool runs keyed
    // here, nothing of the builders). `refusals` (rows only): why the mode cannot hold for this tool.
    const measure = (mode) => {
      const rows = mode === 'rows';
      const stepReasons = [], refusals = [];
      // A declaration may name what a tool reads that the fleet keys already cover (see steps.mjs `covered`), and a
      // per-id accessor turns its table into per-id rows (steps.mjs PER_ID_ACCESSORS).
      const perIdTables = new Set();
      const skip = (from, to) => {
        const declaration = DECLARED_DYNAMIC[rel(from)];
        if (declaredNotInput(declaration, rel(to))) return true;
        const accessor = ACCESSORS[rel(from)];
        const names = [...(tableFiles.get(to) ?? [])];
        if (!accessor || !names.length || !names.every((name) => accessor.tables.includes(name))) return false;
        if (accessorPin(readFileSync(from, 'utf8'), accessor.exportName) !== accessor.pin) return false; // stale: whole table
        for (const name of names) perIdTables.add(name);
        return true;
      };
      const closure = graph.closure(entries, { stop: new Set([...(rows ? entryStop : coreSet), ...tableStop]), skip });
      // (arch-30 follow-up) what the tool reaches by itself, stopped at the core as a builder step's walk is: a tool may read
      // what it names, but a fleet module cannot read a file (checked above), so what the core only names is no input. A
      // rows step keys a core file exactly when the core key would (coreSet: its mention-only data, source models among
      // them, left out); the seat branch's crewSeats walked the spec chain into a reference record and took the three
      // source GLBs it names, which exist nowhere, as inputs, and preflight refused the step.
      const own = rows ? graph.closure(entries, { stop: new Set([...coreSet, ...tableStop]), skip }) : closure;
      const namedTables = new Set([...(step.rowReads ?? []).map(rowReadTable), ...step.outputs]);
      const toolFiles = new Set(), foreignTables = new Set(), toolAggregates = new Set();
      for (const file of closure.files) {
        if (ownFiles.has(file)) continue;
        if (rows ? entryStop.has(file) : (coreSet.has(file) || aggregateFiles.has(file))) continue;
        if (rows && !own.files.has(file) && !coreSet.has(file) && !tableFiles.has(file) && !aggregateFiles.has(file)) continue;
        // (267) a receipt the closure only names is no tool input, as in the core (the gate's concept records list theirs);
        // other named data stays keyed here, since a tool, unlike a fleet module, may read what it names
        if (!closure.expanded.has(file) && /\.selftest\.mjs$/.test(file)) continue;
        if (rows && aggregateFiles.has(file)) { toolAggregates.add(file); continue; }
        // (arch-30) a rows tool reads a table its rowReads name at the ids it measures: keyed per id by those rows, not
        // whole (one it does not name refuses the mode, below)
        if (rows && tableFiles.has(file) && [...tableFiles.get(file)].every((name) => namedTables.has(name))) continue;
        if (tableFiles.has(file)) { foreignTables.add(file); continue; }
        toolFiles.add(file);
      }
      const toolExecuted = [...toolFiles].filter((file) => closure.expanded.has(file));
      if (gpu) {
        // A page also runs the worker modules its code hands to `new Worker(new URL(...))`; Node never does, so the
        // fleet partition only names them. Follow them (and what they import) as this step's own inputs.
        const executedCore = new Set([...coreSet].filter((file) => executed.has(file)));
        const roots = new Set();
        for (const file of [...executed, ...closure.expanded]) for (const url of graph.edges(file).urls) roots.add(rel(url));
        const pageWorkers = graph.closure([...roots], { stop: new Set([...executedCore, ...tableStop]), browser: true });
        for (const file of pageWorkers.files) {
          if (executedCore.has(file) || tableStop.has(file) || ownFiles.has(file)) continue;
          toolFiles.add(file);
          if (pageWorkers.expanded.has(file)) toolExecuted.push(file);
        }
      }
      for (const file of toolExecuted) {
        const problem = dynamicProblem(file) ?? (gpu ? null : shaderSwitchProblem(file));
        if (problem) stepReasons.push(problem);
      }
      if (rows) {
        if (!specRows) refusals.push('no spec rows (the balance pass is in the shared core), so the registered specs are unkeyed');
        for (const file of closure.expanded) for (const problem of entryImportProblems(file)) refusals.push(problem);
        const builders = [...closure.files].filter((file) => allGroupFiles.has(file)).map(rel).sort();
        if (builders.length) refusals.push(`its closure reaches builder group files (${builders.join(', ')})`);
        const tables = new Set([...closure.stopped, ...closure.files].flatMap(tableOfFile));
        for (const name of [...tables].filter((table) => !namedTables.has(table) && !perIdTables.has(table)).sort()) {
          refusals.push(`its closure reaches table ${name}, which its rowReads do not name`);
        }
      }
      const declaredReads = toolExecuted.flatMap((file) => DECLARED_DYNAMIC[rel(file)]?.reads ?? []);
      const readGlobs = [...(step.reads ?? []), ...declaredReads];
      const readFiles = readGlobs.length
        ? expandGlobs(root, readGlobs, { exclude: [...(step.excludeReads ?? [])] }).map(abs).filter((file) => !ownFiles.has(file))
        : [];
      // rowReads: tables the step's tool reads at the id it measures, by a declared computed path (steps.mjs); the spec
      // rows when the balance pass is out of the core (the combat row only where rowReads names it). (arch-30) a rows step
      // keys its rowReads alone, never every table the fleet's build reaches.
      const rowTables = [...new Set([...(rows ? [] : buildReadTables), ...perIdTables, ...(specRows ? [SPEC_REST] : []),
        ...rowReadNames(step),
        // the per-id files its own output rows name (266, `inputField`)
        ...step.outputs.filter((table) => inputTables[table]).map((table) => inputTables[table])])].sort();
      // (267) a step that declares the catalog keys its page draws keys their values, not the whole string catalogs
      const catalogFiles = step.catalogKeys ? [...toolFiles].map(rel).filter(isCatalog) : [];
      const catalogRows = step.catalogKeys ? catalogValues(step.catalogKeys, catalogFiles) : [];
      const keyedFiles = step.catalogKeys ? new Set([...toolFiles].filter((file) => !isCatalog(rel(file)))) : toolFiles;
      const tool = H(`step:${stepDefinition(step)}`,
        ...(gpu ? pageRows : nodeRows)(new Set([...keyedFiles, ...foreignTables]), { exclude: ownFiles }),
        ...(gpu ? shaderRows : []),
        ...catalogRows,
        ...readFiles.map((file) => `read:${rel(file)}:${graph.hashFile(file)}`),
        ...envRows(environmentOf(toolExecuted)),
        // (arch-30) an index map the rows tool imports: which shards exist
        ...[...toolAggregates].sort().map((file) => `agg:${rel(file)}:${graph.hashFile(file)}`),
        // (267) a canonical table's frame, its fields beside the rows, decides every id it reads (TABLES `canonical`):
        // keyed whole as canonical content, so a reorder of rows or fields moves no key
        ...[...new Set(rowTables.map((name) => name.split('!')[0]))].filter((table) => data.frames?.[table]).map((table) => `frame:${table}:${data.frames[table]}`));
      return { tool, stepReasons, refusals, toolFiles, foreignTables, rowTables, closureFiles: closure.files };
    };
    let keys = step.keys === 'rows' && ROWS_KEYS ? 'rows' : 'builder';
    let measured = measure(keys);
    const refused = measured.refusals;
    if (keys === 'rows' && refused.length) { keys = 'builder'; measured = measure('builder'); }
    reasons.push(...measured.stepReasons);
    // Recorded (frame-checked) outputs: the tables' files and files written whole. `writes` files are bound to the rows
    // by the tool itself (the icon manifest holds each image's sha256), so they are not tracked file by file.
    const outputFiles = [...recorded].filter((file) => !aggregateFiles.has(file) || step.files.includes(rel(file)));
    stepStates[step.name] = {
      step, tool: measured.tool, reasons, decomposed: reasons.length === 0, keys,
      // (arch-30) why a rows step is keyed as a builder step (its tool reaches what its rows cannot key)
      ...(step.keys === 'rows' ? { rowsRefused: refused } : {}),
      outputFiles: outputFiles.map(rel).sort(),
      toolFiles: [...measured.toolFiles].map(rel).sort(),
      foreignTables: [...measured.foreignTables].map(rel).sort(),
      rowTables: measured.rowTables,
    };
  }

  // Keys.
  const ids = data.roster.all;
  const groupOf = data.roster.groupById;
  const chainOf = (id) => data.chains[id] ?? [id];
  const allGroups = Object.keys(groups).sort();
  const groupChain = (id) => {
    const out = new Set();
    for (const member of chainOf(id)) {
      const group = groupOf[member];
      if (!group || !groups[group]) return allGroups; // no owner: every group could build it
      out.add(group);
    }
    return [...out].sort();
  };
  const builderKey = (id) => H(`core:${core}`, `roster:${roster}`, ...groupChain(id).map((group) => `group:${group}:${groups[group]}`));
  const rowOf = (table, id) => data.rows[table]?.[id] ?? 'absent';
  // `ownRow` (stampedInKeys): the id's own input rows taken from elsewhere (as a run recorded them)
  const rowsKey = (step, id, ownRow = null) => {
    const parts = [];
    for (const table of stepStates[step.name].rowTables) for (const member of chainOf(id)) {
      if (member === id && step.outputs.includes(table)) continue;
      if (member !== id && ownInputs.has(table)) continue;
      parts.push(`${table}:${member}:${ownRow && ownInputs.has(table) ? ownRow(table) : rowOf(table, member)}`);
    }
    return H(...parts);
  };
  const inKey = (name, id, ownRow = null) => {
    const state = stepStates[name];
    // (arch-30) a rows step: no builder key (core and groups), the roster kept
    const builder = state.keys === 'rows' ? `roster:${roster}` : `builder:${builderKey(id)}`;
    return H(`schema:${SCHEMA}`, `toolchain:${toolchain}`, `tool:${state.tool}`, builder, `rows:${rowsKey(state.step, id, ownRow)}`);
  };
  const outKey = (name, id) => H(...stepStates[name].step.outputs.map((table) => `${table}:${rowOf(table, id)}`));
  const fileHash = (file) => graph.hashFile(abs(file)).slice(0, 16);
  // (268) A stamp's key: what would make an id the step could not run here runnable. A stamp naming files (an absent or
  // unpinned oracle) keys the step's tool and those files' bytes, or their absence; one naming none (a page error) keys
  // the id's whole input key, as of the run that stamped it.
  const stampKey = (name, id, files, input = inKey(name, id)) => (files.length
    ? H(`stamp:tool:${stepStates[name].tool}`, ...files.map((file) => `file:${file}:${graph.hashLargeFile(abs(file))}`))
    : H(`stamp:in:${input}`));

  // The world steps' per-map keys (tools/changed-only/world.mjs): null for a tree or fixture without world rows.
  const worldConfig = { ...DEFAULT_CONFIG.world, ...(config.world ?? {}) };
  // Every map reads the fleet's specs (wreck casts, donors): the balance pass reaches the world through every spec row.
  const specsKey = specRows ? [`specs:${H(...[SPEC_COMBAT, SPEC_REST].flatMap((table) =>
    Object.keys(data.rows[table] ?? {}).sort().map((id) => `${table}:${id}:${data.rows[table][id]}`)))}`] : [];
  const world = computeWorldState({
    root, graph, world: data.world, steps: worldSteps, toolchain, schema: SCHEMA, fleetEntries: [...FLEET_ENTRIES.map(abs)],
    fleetKey: H(`core:${core}`, `roster:${roster}`, ...specsKey), builderKey, chainOf, rowOf, buildReadTables: fleetReadTables, dynamicProblem,
    shaderSwitchProblem, environmentOf, envRows, rowsOf: nodeRows, fleetCore: coreSet, loaderFiles: [...loaderFiles],
    config: { ...worldConfig, declared: DECLARED_DYNAMIC, expandGlobs, stepDefinition },
  });

  graph.persist();
  return {
    world,
    root, schema: SCHEMA, toolchain, toolchainParts, roster, core, groups, groupChain, chainOf, buildReadTables,
    tableNames: [...Object.keys(TABLES), ...(specRows ? [SPEC_COMBAT, SPEC_REST] : []), ...ownInputs,
      ...[...new Set(Object.values(stepStates).flatMap((entry) => entry.rowTables))].filter((name) => name.includes('!omit='))],
    ownInputs,
    // why an id cannot run here: the per-id file its row names is absent from this checkout (266, `inputField`)
    inputAbsent: (name, id) => stepStates[name].step.outputs.map((table) => absentInputs[table]?.[id]).find(Boolean) ?? null,
    // the id's own input row as its record says it was measured (267, stampedInKeys)
    measuredRow: (table, id) => measuredRows[table]?.[id] ?? 'absent',
    steps: stepStates, ids, groupById: groupOf, rows: data.rows, fileIds: data.fileIds, errors: data.errors, globalReasons,
    inKey, outKey, builderKey, rowsKey, fileHash, stampKey,
    partition: {
      core: [...coreSet].map(rel).sort(),
      groups: Object.fromEntries(Object.entries(groupFiles).map(([group, files]) => [group, [...files].map(rel).sort()])),
      // the balance pass's files out of the core (keyed through the spec rows), or why it stays in the core
      balance: [...balanceFiles].map(rel).sort(), balanceReason,
      // modules the tables import (keyed through the rows they decode)
      tableImports: [...tableImports].map(rel).sort(),
      // (274) files keyed with their shader text masked, and why a declared one is keyed whole
      shaderText: { masked: [...shaderMasked.keys()].map(rel).sort(), problems: shaderProblems },
    },
  };
}

// ---------------------------------------------------------------- manifest

export function emptyManifest() {
  return { schema: SCHEMA, toolchain: null, toolchainParts: [], rosters: {}, core: null, groups: {}, tools: {}, rows: {}, keys: {},
    files: {}, comps: {}, stamps: {} };
}

/** A stamp's reason on one manifest line: whitespace runs as one space, at most 240 characters. */
const stampReason = (text) => String(text ?? '').replace(/\s+/g, ' ').trim().slice(0, 240);

export function parseManifest(text) {
  const manifest = emptyManifest();
  const lines = text.split('\n').filter(Boolean);
  if (lines[0] !== `#schema ${SCHEMA}`) return null;
  for (const line of lines.slice(1)) {
    const [kind, ...fields] = line.split('\t');
    // the hash, then (268) the parts it was taken on, so a table recorded elsewhere names what moved
    if (kind === 'toolchain') { manifest.toolchain = fields[0]; manifest.toolchainParts = fields.slice(1); }
    // (272) per step: the roster the step's whole-fleet keys were taken against
    else if (kind === 'roster') { if (fields.length !== 2) return null; manifest.rosters[fields[0]] = fields[1]; }
    else if (kind === 'core') manifest.core = fields[0];
    else if (kind === 'group') manifest.groups[fields[0]] = fields[1];
    else if (kind === 'tool') manifest.tools[fields[0]] = fields[1];
    else if (kind === 'row') (manifest.rows[fields[0]] ??= {})[fields[1]] = fields[2];
    else if (kind === 'key') (manifest.keys[fields[0]] ??= {})[fields[1]] = { in: fields[2], out: fields[3] };
    else if (kind === 'file') (manifest.files[fields[0]] ??= {})[fields[1]] = fields[2];
    else if (kind === 'comp') manifest.comps[fields[0]] = fields[1];
    else if (kind === 'stamp') (manifest.stamps[fields[0]] ??= {})[fields[1]] = { key: fields[2], out: fields[3], code: fields[4] ?? '',
      files: fields[5] ? fields[5].split(',') : [], reason: fields[6] ?? '' };
    else return null;
  }
  return manifest;
}

export function serializeManifest(manifest) {
  const lines = [];
  if (manifest.toolchain) lines.push(['toolchain', manifest.toolchain, ...(manifest.toolchainParts ?? [])].join('\t'));
  for (const [step, hash] of Object.entries(manifest.rosters ?? {})) lines.push(`roster\t${step}\t${hash}`);
  if (manifest.core) lines.push(`core\t${manifest.core}`);
  for (const [group, hash] of Object.entries(manifest.groups)) lines.push(`group\t${group}\t${hash}`);
  for (const [step, hash] of Object.entries(manifest.tools)) lines.push(`tool\t${step}\t${hash}`);
  for (const [table, rows] of Object.entries(manifest.rows)) for (const [id, hash] of Object.entries(rows)) lines.push(`row\t${table}\t${id}\t${hash}`);
  for (const [step, keys] of Object.entries(manifest.keys)) for (const [id, key] of Object.entries(keys)) lines.push(`key\t${step}\t${id}\t${key.in}\t${key.out}`);
  for (const [step, files] of Object.entries(manifest.files)) for (const [file, hash] of Object.entries(files)) lines.push(`file\t${step}\t${file}\t${hash}`);
  for (const [name, hash] of Object.entries(manifest.comps ?? {})) lines.push(`comp\t${name}\t${hash}`);
  for (const [step, stamps] of Object.entries(manifest.stamps ?? {})) for (const [id, stamp] of Object.entries(stamps)) {
    lines.push(['stamp', step, id, stamp.key, stamp.out, stamp.code, stamp.files.join(','), stampReason(stamp.reason)].join('\t'));
  }
  return `#schema ${SCHEMA}\n${lines.sort().join('\n')}\n`;
}

export function readManifest(root, path = MANIFEST_PATH) {
  const file = resolve(root, path);
  if (!existsSync(file)) return null;
  try { return parseManifest(readFileSync(file, 'utf8')); } catch { return null; }
}

export function writeManifest(root, manifest, path = MANIFEST_PATH) {
  const file = resolve(root, path);
  mkdirSync(dirname(file), { recursive: true });
  const temporary = `${file}.${process.pid}.tmp`;
  writeFileSync(temporary, serializeManifest(manifest));
  renameSync(temporary, file);
}

/** The manifest to compare against: the working tree's, a file, or a git ref's committed copy (null if none). */
export function loadBase(root, base) {
  if (!base) return readManifest(root);
  try { return parseManifest(readFileSync(resolve(root, base), 'utf8')); } catch {}
  try {
    return parseManifest(execFileSync('git', ['show', `${base}:${MANIFEST_PATH}`], { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }));
  } catch { return null; }
}

/** The world step a world component line names (world:<kind>:<step>[:<map>]); null for the world's own lines. */
const worldStepOf = (key, steps) => (steps.includes(key.split(':')[2]) ? key.split(':')[2] : null);

/**
 * The manifest's component lines refreshed from a state (keys and files are recorded by the chain as steps run): what
 * the resolver names when a step's keys move (reasonsFor). (268) `ran`: the steps this run recorded (every step when
 * omitted). Only their own lines move: a tank step's tool key, a world step's tool, map and donor keys. `shared`: the
 * lines every step reads (the toolchain, core, groups, rows and the world's own) move too; the roster is a step's own
 * line, written by recordStep (272). The chain passes
 * false on a partial chain (--steps, --no-gpu, --no-world). A step that did not run then keeps the lines its keys were
 * taken against. Its keys embed them, so it stays due either way, but its reasons stay true: --steps=gate used to
 * relabel four steps whose tools had moved "inputs rewritten after this step ran".
 */
export function refreshComponents(manifest, state, { ran = null, shared = true } = {}) {
  const moves = (name) => !ran || ran.includes(name);
  if (shared) {
    manifest.toolchain = state.toolchain;
    manifest.toolchainParts = [...state.toolchainParts];
    manifest.core = state.core;
    manifest.groups = { ...state.groups };
    manifest.rows = {};
    for (const table of state.tableNames) {
      const rows = state.rows[table] ?? {};
      if (Object.keys(rows).length) manifest.rows[table] = Object.fromEntries(Object.keys(rows).sort().map((id) => [id, rows[id]]));
    }
  }
  manifest.tools = { ...manifest.tools,
    ...Object.fromEntries(Object.entries(state.steps).filter(([name]) => moves(name)).map(([name, step]) => [name, step.tool])) };
  // The world's component lines (what --explain compares a map against); a tree without world rows keeps them. A world
  // step that moves replaces its own lines (a map it no longer has drops out).
  if (state.world) {
    const worldSteps = Object.keys(state.world.steps), comps = (manifest.comps ??= {});
    const owned = (key) => { const step = worldStepOf(key, worldSteps); return step ? moves(step) : shared; };
    for (const key of Object.keys(comps)) if (owned(key)) delete comps[key];
    for (const [key, value] of Object.entries(state.world.comps)) if (owned(key)) comps[key] = value;
  }
  return manifest;
}

/** The in-keys to record for a run of `name`: `inKeys` as taken `before` it, except that a step which writes the rows
 *  its own key reads (`inputField`: the gate's oracle, which the record names) takes them as the run recorded them
 *  (`after`'s sha256s). Stamped as they stood before, every id whose record gained or moved its oracle was due again
 *  after the run that wrote it (267's bootstrap: 118 ids gated twice). A file changed after the run hashed it still
 *  differs from the recorded sha256, so its id stays due. */
export function stampedInKeys(before, after, name, inKeys) {
  const step = before.steps[name];
  if (!step?.rowTables?.some((table) => before.ownInputs?.has(table))) return inKeys; // a map step: none
  return Object.fromEntries(Object.keys(inKeys).map((id) => [id, before.inKey(name, id, (table) => after.measuredRow(table, id))]));
}

/**
 * Record that `step` ran on `ids` (every id when null): inKeys taken before the run, outKeys and files after. `skip`:
 * ids the tool reported it could not run here (steps.mjs `skipped`), left as they were recorded. (268) `stamps`: those of
 * them the step's `stamp` could name, { id: { code, reason, files } }: each keeps its key row and gets a stamp, keyed on
 * what would make it runnable (stampKey) and holding the output its last run left (its key row's, else the first stamp's),
 * so an output edited since still reads due. A run that measures an id clears its stamp.
 */
export function recordStep(manifest, name, ids, inKeys, after, { skip = new Set(), stamps = {} } = {}) {
  const keys = (manifest.keys[name] ??= {}), stamped = ((manifest.stamps ??= {})[name] ??= {});
  const ran = ids ?? after.ids;
  if (!ids) for (const record of [keys, stamped]) for (const id of Object.keys(record)) if (!after.ids.includes(id)) delete record[id];
  for (const id of ran) {
    const stamp = stamps[id];
    if (stamp) {
      stamped[id] = { key: after.stampKey(name, id, stamp.files, inKeys[id]), out: keys[id]?.out ?? stamped[id]?.out ?? after.outKey(name, id),
        code: stamp.code, files: [...stamp.files], reason: stampReason(stamp.reason) };
    } else if (!skip.has(id)) {
      keys[id] = { in: inKeys[id], out: after.outKey(name, id) };
      delete stamped[id];
    }
  }
  if (!Object.keys(stamped).length) delete manifest.stamps[name];
  // (272) the roster moves with a whole-fleet run of this step alone: an --ids run leaves the other ids' keys as they were
  // taken, so their roster change still reads as one
  if (!ids) (manifest.rosters ??= {})[name] = after.roster;
  manifest.files[name] = Object.fromEntries(after.steps[name].outputFiles.map((file) => [file, after.fileHash(file)]));
}

/**
 * (274) Carry a table over a narrowing of the keys without a regen. `before` and `after` are this tree's state under the
 * table's formula (KEYS_273) and under this one, on the same rows. A (step, id) whose recorded keys are current under
 * `before` (its in-key, out-key, and its step's roster) takes its in-key under `after`; any other stays as recorded, so it
 * stays due. Sound only while `after` keys a part of what `before` keys (masked shader text, the world's closures stopped
 * at the core): an id no input of its old key moved for has no input of its new key moved either. A stamp current under
 * `before` is re-taken the same way. The component lines move for every step that carried all of its ids (and the
 * shared lines); a step left with due ids keeps its lines, so its reasons stay true. Returns { step: { carried, left } }.
 * (279) `leave`: steps that carry nothing. rekey.mjs --base takes `before` on an older copy of a file whose code did not
 * move (comments only); the GPU steps key that file's bytes, which did move, so they stay due.
 */
export function rekeyManifest(manifest, before, after, { leave = new Set() } = {}) {
  const report = {}, whole = [];
  const carry = (name, view0, view1) => {
    // (arch-30) a step the old formula does not have, or keyed in another mode there (a rows step: every older formula keys
    // its builders), has no key to carry: every id stays due, its bootstrap
    if (!view0.steps?.[name] || view0.steps[name].keys !== view1.steps[name].keys) {
      report[name] = { carried: 0, left: view1.ids.length, absent: true };
      return;
    }
    const keys = manifest.keys[name] ?? {}, stamps = manifest.stamps?.[name] ?? {};
    const rosterHolds = !leave.has(name) && manifest.rosters?.[name] === view0.roster; // the resolver's first test (resolveChanged)
    let carried = 0, left = 0;
    for (const id of view0.ids) {
      const recorded = keys[id], stamp = stamps[id];
      if (stamp && rosterHolds && stamp.code && stamp.reason && stamp.key === view0.stampKey?.(name, id, stamp.files) && stamp.out === view0.outKey(name, id)) {
        stamp.key = view1.stampKey(name, id, stamp.files, view1.inKey(name, id)); carried++; continue;
      }
      if (recorded && rosterHolds && recorded.in === view0.inKey(name, id) && recorded.out === view0.outKey(name, id)) {
        recorded.in = view1.inKey(name, id); carried++;
      } else left++;
    }
    report[name] = { carried, left };
    if (!left) whole.push(name);
  };
  for (const name of Object.keys(after.steps)) carry(name, before, after);
  if (after.world && before.world) for (const name of Object.keys(after.world.steps)) carry(name, before.world, after.world);
  refreshComponents(manifest, after, { ran: whole, shared: true });
  return report;
}

// ---------------------------------------------------------------- resolve

const reasonsFor = (manifest, state, name, id) => {
  const out = [];
  const step = state.steps[name];
  if (manifest.toolchain !== state.toolchain) out.push('toolchain');
  if (manifest.tools[name] !== step.tool) out.push(`tool ${step.step.tool} or its flags`);
  // (arch-30) a rows step keys neither the core nor the groups
  if (step.keys !== 'rows') {
    if (manifest.core !== state.core) out.push('core');
    for (const group of state.groupChain(id)) if (manifest.groups[group] !== state.groups[group]) out.push(`group ${group}`);
  }
  for (const table of step.rowTables) for (const member of state.chainOf(id)) {
    if (member === id && step.step.outputs.includes(table)) continue;
    if (member !== id && state.ownInputs?.has(table)) continue;
    const before = manifest.rows[table]?.[member] ?? 'absent', now = state.rows[table]?.[member] ?? 'absent';
    if (before !== now) out.push(`row ${table}[${member}]`);
  }
  // Every component matches the manifest's latest snapshot, so the key moved through rows a later step of the last
  // chain rewrote after this step ran (the chain's next pass re-runs it).
  const reasons = out.length ? out : ['inputs rewritten after this step ran (a later step of the last chain)'];
  // (266) the per-id file its row names is not in this checkout: only a checkout holding it can clear the id
  const absent = state.inputAbsent?.(name, id);
  return absent ? [...reasons, `${absent}: run it where the file is present`] : reasons;
};

/**
 * Which ids each step must run on. mode: 'none' | 'ids' (a subset) | 'all' (every id; the tool may run scoped) |
 * 'full' (the whole fleet without --ids: roster change, missing manifest, an output file's frame edited).
 * (272) `only`: judge just these ids (an --ids chain's own), each by its own key rows. A roster the step's whole-fleet
 * keys predate is the other ids' concern: it no longer marks the whole fleet but is named on every judged id whose key
 * moved. Without it an --ids run under a roster change read its own freshly recorded ids as due on every pass.
 */
/** (272) The `step[id]`s a resolve marks due without a reason (neither the id's own nor the step's '*'): never valid. A
 *  summary that dropped the reasons (the --ids final used to write `reasons: {}`) read as due for nothing. */
export function unexplainedIds(result) {
  return Object.entries(result).flatMap(([name, entry]) => (entry.ids ?? [])
    .filter((id) => !(entry.reasons?.[id]?.length || entry.reasons?.['*']?.length)).map((id) => `${name}[${id}]`));
}

export function resolveChanged(state, manifest, { steps = Object.keys(state.steps), only = null } = {}) {
  const result = {};
  const judged = only ? state.ids.filter((id) => only.includes(id)) : state.ids;
  for (const name of steps) {
    const step = state.steps[name];
    const reasons = {};
    const all = (why, mode = 'all') => { result[name] = { mode, ids: [...judged], reasons: { '*': why } }; };
    if (!manifest) { all(['no manifest'], 'full'); continue; }
    const recordedRoster = manifest.rosters?.[name] ?? null;
    const rosterWhy = recordedRoster === state.roster ? null : recordedRoster == null ? 'roster never recorded' : 'roster';
    if (rosterWhy && !only) { all([rosterWhy === 'roster' ? 'roster' : 'never recorded'], 'full'); continue; }
    if (!step.decomposed) { all(step.reasons); continue; }
    const keys = manifest.keys[name] ?? {}, stamps = manifest.stamps?.[name] ?? {};
    const changed = [], stamped = {};
    // (272) under `only`, a moved roster names itself in place of the "rewritten after this step ran" fallback
    const inputsWhy = (id) => {
      const why = state.reasonsFor ? state.reasonsFor(manifest, name, id) : reasonsFor(manifest, state, name, id);
      return rosterWhy ? [rosterWhy, ...why.filter((line) => !line.startsWith('inputs rewritten after'))] : why;
    };
    for (const id of judged) {
      // (268) an id the step could not run here, stamped with why: current while that holds (stampProblem)
      const stamp = stamps[id], loose = stamp ? stampProblem(state, step, name, id, stamp) : null;
      if (stamp && !loose) { stamped[id] = `${stamp.code}: ${stamp.reason}`; continue; }
      const recorded = keys[id];
      if (!recorded) { changed.push(id); reasons[id] = ['no row', ...(loose ? [loose] : [])]; continue; }
      const why = [];
      if (recorded.in !== state.inKey(name, id)) why.push(...inputsWhy(id));
      if (recorded.out !== state.outKey(name, id)) why.push('output edited outside chain');
      if (why.length) { changed.push(id); reasons[id] = loose ? [...why, loose] : why; }
    }
    // A differing output file none of whose ids changed was edited outside its rows (a frame or format edit): only a
    // whole-fleet run rewrites it the way a full regen would.
    const changedSet = new Set(changed);
    const frameEdits = Object.entries(manifest.files[name] ?? {}).filter(([file, hash]) => hash !== state.fileHash(file)
      && !(state.fileIds[file] ?? []).some((id) => changedSet.has(id)));
    const missingFiles = step.outputFiles.filter((file) => !(file in (manifest.files[name] ?? {})));
    if (frameEdits.length || missingFiles.length) {
      all([...frameEdits.map(([file]) => `output file edited: ${file}`), ...missingFiles.map((file) => `output file unrecorded: ${file}`)], 'full');
      continue;
    }
    result[name] = { mode: changed.length === 0 ? 'none' : changed.length === state.ids.length ? 'all' : 'ids', ids: changed, reasons,
      ...(Object.keys(stamped).length ? { stamped } : {}) };
  }
  return result;
}

/** (268) Why a stamp no longer makes its id current (null while it holds): it names no code or reason, the step reports
 *  no skips, what would make the id runnable moved (stampKey), or its output moved since the stamp was taken. */
function stampProblem(state, step, name, id, stamp) {
  if (!stamp.code || !stamp.reason) return 'stamp without a reason';
  if (!step.step.skipped || !state.stampKey) return 'stamp on a step that reports no skips';
  if (stamp.key !== state.stampKey(name, id, stamp.files)) {
    return stamp.files.length ? `stamp's inputs moved (${stamp.files.join(', ')})` : 'stamp\'s inputs moved (the id\'s inputs)';
  }
  if (stamp.out !== state.outKey(name, id)) return 'output edited outside chain since the stamp';
  return null;
}

export const tankHash = sha256;
