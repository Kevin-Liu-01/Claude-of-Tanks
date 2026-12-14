// (arch-21, T-tools-6) The chain's preflight: before a step runs, every git-ignored file the graph names as one of its
// inputs is in this checkout. Integ's whole-fleet regen once ran 16 minutes and then died in fills-part2 on ENOENT for a
// git-ignored input (2026-11-30): the graph keys a git-ignored file by its path alone (graph.mjs header), so a key reads
// the same without the file, and nothing opened it before the step did. (2026-12-09: the model pins and their canonical store
// went with the source models; no step reads one.)
//
// The input set is the graph's own (no second list): a step's tool and foreign-table files, and for a world step its tool
// and planned maps' files, filtered by one `git check-ignore --stdin` batch (the class, not a folder name). node_modules is
// the toolchain's (installDrift refuses a foreign install first) and is left out. Outcomes, per file:
//   - absent: a problem, which fails the chain before the step, naming the path and the steps that need it;
//   - the same miss on a step that declares it runs without the file (`stamp`): reported, never failed (the step stamps
//     the id not runnable here, 268) and never dropped;
//   - present: listed (report-only).
// git runs as an awaited child through the caller's spawn (the chain's child groups): the chain starts no synchronous child.
// First-party tooling: Kevin B. Liu.
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';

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
export async function plannedInputs({ root, state, plan, ignored = gitIgnored, spawnChild = spawn }) {
  const named = new Map();
  for (const { definition, ids } of plan) {
    for (const path of stepInputs(state, definition, ids)) {
      if (path.startsWith('node_modules/') || path.startsWith('../')) continue; // the toolchain's (installDrift), or outside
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

/**
 * Check the planned inputs. `seen` (path -> outcome) carries what an earlier preflight of this chain settled, so a later
 * step's check looks at nothing twice. Returns { workTree, problems, tolerated, present }.
 */
export function checkInputs({ root, inputs, workTree = true, seen = new Map() }) {
  const result = { workTree, problems: [], tolerated: [], present: [] };
  for (const [path, { steps, strict }] of inputs) {
    let outcome = seen.get(path);
    if (!outcome) seen.set(path, outcome = { kind: existsSync(resolve(root, path)) ? 'present' : 'absent' });
    const line = { path, steps, ...outcome };
    if (outcome.kind === 'present') result.present.push(line);
    else (strict ? result.problems : result.tolerated).push(line);
  }
  return result;
}

/** One line per miss: the absent path and the steps that need it. */
export function describe(miss) {
  return `${miss.path} absent (needed by ${miss.steps.join(', ')})`;
}

/** The report lines of one preflight. */
export function report(result, root) {
  if (!result.workTree) return [`preflight: ${root} is no git work tree, so no input is git-ignored: nothing to check`];
  const lines = [`preflight: ${result.present.length + result.problems.length + result.tolerated.length} git-ignored input(s): `
    + `${result.present.length} present, ${result.tolerated.length} tolerated miss(es), ${result.problems.length} problem(s)`];
  for (const line of result.present) lines.push(`preflight: present: ${line.path} (${line.steps.join(', ')})`);
  for (const miss of result.tolerated) lines.push(`preflight: tolerated (the step stamps it not runnable here): ${describe(miss)}`);
  for (const miss of result.problems) lines.push(`preflight: PROBLEM: ${describe(miss)}`);
  return lines;
}
