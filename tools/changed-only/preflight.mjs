// (arch-21, T-tools-6) The chain's preflight: before a step runs, every git-ignored file the graph names as one of its
// inputs is in this checkout, and matches its pin where tools/oracle-pins.mjs pins it. Integ's whole-fleet regen ran 16
// minutes and then died in fills-part2 on ENOENT public/models/community-candidates/merkava4_barak_x_source.glb (2026-11-30;
// the arch lane, leo2a7 and roster-growth hit the same miss that week): the graph keys a public/models file by its path
// alone (graph.mjs header), so a key reads the same without the file, and nothing opened it before the step did.
//
// The input set is the graph's own (no second list): a step's tool and foreign-table files, and for a world step its tool
// and planned maps' files, filtered by one `git check-ignore --stdin` batch (the class, not a folder name). node_modules is
// the toolchain's (installDrift refuses a foreign install first) and is left out. Outcomes, per file:
//   - absent, or present with bytes that are not its pin: a problem, which fails the chain before the step, naming the
//     path, both hashes and where the canonical store holds it;
//   - the same miss on a step that declares it runs without the file (`stamp`, today the gate's --absent=skip): reported,
//     never failed (the step stamps the id not runnable here, 268) and never dropped;
//   - present with no pin: required to exist only, and listed (report-only), so pin coverage stays visible.
// An input a tool opens for some ids only is scoped to them (ID_SCOPED): a lane's --ids=t72 fills run needs no Barak GLB.
// git runs as an awaited child through the caller's spawn (the chain's child groups): the chain starts no synchronous child.
// First-party tooling: Kevin B. Liu.
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { BARAK_SOURCE_CONFIGURATION } from '../barak-source-openings.mjs';
import { ORACLE_PINS } from '../oracle-pins.mjs';

/** Where integ keeps every git-ignored public/models file (a copy of public/models); COT_GITIGNORED_STORE overrides. */
export const STORE = resolve(process.env.COT_GITIGNORED_STORE ?? join(homedir(), 'cot-integ/gitignored-public-models'));

/** Inputs a step's tool opens only for these ids (gen-interior-fills' bay policy reads the Barak source for its own id). */
export const ID_SCOPED = Object.freeze({
  [BARAK_SOURCE_CONFIGURATION.source.path]: Object.freeze([BARAK_SOURCE_CONFIGURATION.id]),
});

const PUBLIC = 'public/', MODELS = 'public/models/';

/** The pin of a checkout path: tools/oracle-pins.mjs keys a public file by the path the page fetches it at. */
export const pinOf = (path, pins = ORACLE_PINS) => (path.startsWith(PUBLIC) ? pins[`/${path.slice(PUBLIC.length)}`]?.sha256 ?? null : null);

/** The canonical store's copy of a checkout path, or null outside its scope (public/models). */
export const storeOf = (path, store = STORE) => (path.startsWith(MODELS) ? join(store, path.slice(MODELS.length)) : null);

/** git `args` in `root` through `spawnChild` (child_process.spawn's shape), `input` on its stdin: { code, stdout, stderr }. */
function runGit(spawnChild, root, args, input = null) {
  return new Promise((done, fail) => {
    const child = spawnChild('git', args, { cwd: root, stdio: [input === null ? 'ignore' : 'pipe', 'pipe', 'pipe'] });
    const out = [], err = [];
    child.stdout.on('data', (chunk) => out.push(chunk));
    child.stderr.on('data', (chunk) => err.push(chunk));
    child.once('error', fail);
    child.once('close', (code, signal) => done({ code: code ?? signal, stdout: Buffer.concat(out).toString('utf8'),
      stderr: Buffer.concat(err).toString('utf8').trim() }));
    if (input !== null) child.stdin.end(input);
  });
}

/** The paths among `paths` that git ignores in `root` (one batch; exit 1 is "none"), or null when `root` is no git work
 *  tree (a receipt's fixture fleet): there nothing is git-ignored, and the report says so. */
export async function gitIgnored(root, paths, { spawnChild = spawn } = {}) {
  if ((await runGit(spawnChild, root, ['rev-parse', '--is-inside-work-tree'])).code !== 0) return null;
  const list = [...new Set(paths)];
  if (!list.length) return new Set();
  const run = await runGit(spawnChild, root, ['check-ignore', '--stdin', '--no-index'], `${list.join('\n')}\n`);
  if (run.code === 0) return new Set(run.stdout.split('\n').filter(Boolean));
  if (run.code === 1) return new Set();
  throw new Error(`preflight: git check-ignore exited ${run.code}: ${run.stderr}`);
}

/** A step's input files in the graph's resolved state: a tank step's tool and foreign tables, a world step's tool and the
 *  files of the maps it would run (`ids` null: every map). */
export function stepInputs(state, definition, ids) {
  if (definition.universe === 'maps') {
    const entry = state.world?.steps?.[definition.name];
    if (!entry) return [];
    const maps = ids ?? Object.keys(entry.mapFiles ?? {});
    return [...entry.toolFiles, ...maps.flatMap((map) => entry.mapFiles?.[map] ?? [])];
  }
  const entry = state.steps[definition.name];
  return entry ? [...entry.toolFiles, ...entry.foreignTables] : [];
}

/**
 * The git-ignored inputs of a plan ([{ definition, ids }], ids null for the whole roster): { workTree, inputs }, inputs a
 * Map path -> { steps, strict }, `strict` when some planned step that needs the file does not declare it runs without it.
 */
export async function plannedInputs({ root, state, plan, scoped = ID_SCOPED, ignored = gitIgnored, spawnChild = spawn }) {
  const named = new Map();
  for (const { definition, ids } of plan) {
    for (const path of stepInputs(state, definition, ids)) {
      if (path.startsWith('node_modules/') || path.startsWith('../')) continue; // the toolchain's (installDrift), or outside
      const only = scoped[path];
      if (only && ids && definition.universe !== 'maps' && !ids.some((id) => only.includes(id))) continue;
      (named.get(path) ?? named.set(path, []).get(path)).push(definition);
    }
  }
  const kept = await ignored(root, [...named.keys()], { spawnChild });
  const out = new Map();
  for (const path of [...(kept ?? [])].sort()) {
    const steps = named.get(path);
    if (!steps) continue;
    out.set(path, { steps: steps.map((step) => step.name), strict: steps.some((step) => typeof step.stamp !== 'function') });
  }
  return { workTree: kept !== null, inputs: out };
}

export const fileSha256 = (file) => createHash('sha256').update(readFileSync(file)).digest('hex');

/**
 * Check the planned inputs. `seen` (path -> outcome) carries what an earlier preflight of this chain settled, so a later
 * step's check hashes nothing twice. Returns { problems, tolerated, unpinned, verified, hashed: { files, bytes, ms } }.
 */
export function checkInputs({ root, inputs, workTree = true, pins = ORACLE_PINS, store = STORE, hash = fileSha256, seen = new Map() }) {
  const result = { workTree, problems: [], tolerated: [], unpinned: [], verified: [], hashed: { files: 0, bytes: 0, ms: 0 } };
  for (const [path, { steps, strict }] of inputs) {
    let outcome = seen.get(path);
    if (!outcome) {
      const file = resolve(root, path), pinned = pinOf(path, pins);
      if (!existsSync(file)) outcome = { kind: 'absent', pinned };
      else if (!pinned) outcome = { kind: 'unpinned' };
      else {
        const started = Date.now(), actual = hash(file);
        result.hashed.files++; result.hashed.bytes += statSync(file).size; result.hashed.ms += Date.now() - started;
        outcome = actual === pinned ? { kind: 'verified' } : { kind: 'mismatch', pinned, actual };
      }
      seen.set(path, outcome);
    }
    const line = { path, steps, ...outcome };
    if (outcome.kind === 'verified') result.verified.push(line);
    else if (outcome.kind === 'unpinned') result.unpinned.push(line);
    else (strict ? result.problems : result.tolerated).push({ ...line, store: storeOf(path, store) });
  }
  return result;
}

/** One line per miss: what is wrong, which steps need it, and where to get it. */
export function describe(miss, root) {
  const what = miss.kind === 'absent' ? 'absent' : `is ${miss.actual}, not the pinned ${miss.pinned}`;
  const where = miss.store ? (existsSync(miss.store) ? `copy it from the canonical store: cp '${miss.store}' '${resolve(root, miss.path)}'`
    : `the canonical store has no copy either (${miss.store})`) : 'outside the canonical store\'s scope (public/models)';
  return `${miss.path} ${what} (needed by ${miss.steps.join(', ')}); ${where}`;
}

/** The report lines of one preflight. */
export function report(result, root) {
  const { files, bytes, ms } = result.hashed;
  if (!result.workTree) return [`preflight: ${root} is no git work tree, so no input is git-ignored: nothing to check`];
  const lines = [`preflight: ${result.verified.length + result.unpinned.length + result.problems.length + result.tolerated.length} git-ignored input(s): `
    + `${result.verified.length} match their pins, ${result.unpinned.length} unpinned, ${result.tolerated.length} tolerated miss(es), `
    + `${result.problems.length} problem(s); hashed ${files} file(s), ${(bytes / 1e6).toFixed(1)} MB in ${ms} ms`];
  for (const line of result.unpinned) lines.push(`preflight: unpinned (exists; no pin in tools/oracle-pins.mjs): ${line.path} (${line.steps.join(', ')})`);
  for (const miss of result.tolerated) lines.push(`preflight: tolerated (the step stamps it not runnable here): ${describe(miss, root)}`);
  for (const miss of result.problems) lines.push(`preflight: PROBLEM: ${describe(miss, root)}`);
  return lines;
}
