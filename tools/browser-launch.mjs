// One launcher for every browser a tool, probe, capture or receipt starts (2026-10-26, item 244).
//
// On 2026-10-23 the owner's 128 GB Mac crashed twice from memory exhaustion: the jetsam report named a Chrome for
// Testing renderer at 14.1 GB, a runaway capture page, and nothing capped the browsers lanes start. Every launch goes
// through launchGuardedBrowser (tools/browser-launch-census.selftest.mjs fails on a direct puppeteer.launch or
// chromium.launch anywhere else):
//
//   import puppeteer from 'puppeteer';
//   import { launchGuardedBrowser } from './browser-launch.mjs';
//   const browser = await launchGuardedBrowser(puppeteer, { headless: true, args: [...] }, { label: 'my-probe' });
//
// Playwright's browser types work the same (`launchGuardedBrowser(chromium, options)`); `{ method: 'launchServer' }` and
// `{ method: 'launchPersistentContext', userDataDir }` cover their other launches.
//
// - Chrome gets a V8 heap cap (`--js-flags=--max-old-space-size=3072`, merged into the caller's own --js-flags), a
//   renderer process limit (4: two would put a multi-client page set on one main thread) and no back/forward cache,
//   sync, component updates or first-run work.
// - A watchdog samples the browser's whole process tree (its process group: Chrome's helpers stay in the group of the
//   browser process puppeteer and playwright start detached) every 2 s by RSS, and every ~10 s by physical footprint for
//   large renderers, which counts the pages the compressor took from RSS on a Mac under pressure. The GPU process's
//   physical footprint is read on every sample, whatever its RSS (guard-gpu-282: its RSS sat near 0.9 GB while its
//   footprint held 15 GB, so a 1 GB RSS gate made the measure flip between ~6 and ~19 GB on noise). Three caps, each
//   named by the trip it causes: a renderer past 6 GB, the GPU process past its own cap (DEFAULT_GPU_CAP_MB), or the
//   rest of the tree (every process but the GPU process) past 10 GB trips it: the tree is killed by its exact pids, a
//   `[browser-guard]` line on stderr names the cap, the label, the hold, the open pages and the peaks (the JSON record,
//   with `cap`, is appended to /tmp/cot-browser-guard.log), every capture lock this
//   process holds is released at once (tools/capture-lock.mjs releaseAllCaptureHolds: the queue moves on), and the
//   process exits 86 so the caller fails fast instead of freezing the Mac. `exit: false` keeps the process running
//   (browserGuardOf(browser).tripped says why; the browser's pending calls reject as disconnected).
// - What a trip releases (2026-11-02 audit S4): a trip that ends the process releases every hold the process has (they
//   all end with it). One that keeps it running (`exit: false`) releases only what its caller names, `releaseHolds`:
//   'all' (every hold of the process; the caller re-acquires before its next capture, as battle-spike-census does), an
//   array of capture-lock instances (the holds tied to this browser), or 'none'. It is required with `exit: false`: a
//   trip used to release every hold of the process, so another hold's work went on unlocked unless its owner noticed.
// - close() stops the watchdog and kills whatever of the tree outlives it; so do the browser's disconnect, process exit
//   (an uncaught error included) and a perl alarm (SIGALRM, still rc 142). Nothing is killed by pattern: only pids
//   sampled in this browser's own process group.
// - Caps: options on the third argument, else COT_BROWSER_HEAP_MB, COT_BROWSER_RENDERER_CAP_MB, COT_BROWSER_TREE_CAP_MB,
//   COT_BROWSER_GPU_CAP_MB, COT_BROWSER_GUARD_INTERVAL_MS and COT_BROWSER_RENDERER_LIMIT. The tree and GPU caps only go
//   down: an option or the environment may lower them, never raise them.
// - (mp-one-map-274) Every page sees the first-game tutorial skipped (tools/game-readiness.mjs TUTORIAL_SKIP_SCRIPT): a fresh
//   profile's tutorial card blocked the Garage controls the tools press. `{ tutorial: 'keep' }` on the third argument keeps it.
// - (267) The launch is judged on the launching browser's own CPU, never a fixed wall: under machine load Chrome took past
//   30 s to print its DevTools endpoint ("Chrome WS endpoint timeout after 30 s", vehicle-ground-occlusion in 266's tier).
//   The launcher waits without a wall limit, and the caller's `timeout` becomes a budget of that browser's CPU (its
//   processes found by this launch's token, and their children): a browser that spends it without the endpoint is a
//   real slowdown, killed by its exact pids, and the launch fails naming it. Only a launch still waiting after
//   `launchHangMs` of wall (10 min) is called a hang.
import { execFile, execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { keepTutorial, prepareToolBrowser } from './game-readiness.mjs';
import { appendFileSync, writeSync } from 'node:fs';
import { basename } from 'node:path';
import { releaseAllCaptureHolds } from './capture-lock.mjs';

/**
 * Which capture holds a trip releases: every one when the trip ends the process; otherwise the caller's `releaseHolds`
 * ('all', 'none', or an array of capture-lock instances), which `exit: false` must name. Returns the scope:
 * { all: true } | { locks: [...] }. Throws a TypeError for a missing or malformed scope.
 */
export function tripReleaseScope({ exit = true, releaseHolds } = {}) {
  if (exit !== false) return { all: true };
  if (releaseHolds === 'all') return { all: true };
  if (releaseHolds === 'none') return { locks: [] };
  if (Array.isArray(releaseHolds) && releaseHolds.every((lock) => typeof lock?.release === 'function')) return { locks: [...releaseHolds] };
  throw new TypeError('browser guard: exit: false needs releaseHolds (\'all\', \'none\' or the capture locks tied to this browser): '
    + 'a trip that keeps the process running releases only what its caller names, and the caller re-acquires');
}

/** Release the holds `scope` names (tripReleaseScope); returns the tickets released. */
export function releaseForTrip(scope, reason = null) {
  if (scope.all) return releaseAllCaptureHolds(reason);
  const tickets = [];
  for (const lock of scope.locks) {
    const ticket = lock.heldTicket ?? null;
    if (lock.release(reason)) tickets.push(ticket);
  }
  return tickets;
}

/** The exit code of a process whose browser the guard killed. */
export const BROWSER_GUARD_EXIT_CODE = 86;
/** Machine-wide record of every trip, one JSON line each (the job's own log gets the `[browser-guard]` line). */
const BROWSER_GUARD_LOG = '/tmp/cot-browser-guard.log';

const GUARD_SWITCH = '--cot-browser-guard';
// (Main 2026-11-25, modal-layer-277: Kevin heard a lane's battle from its overlap probe's browser) no test browser plays on
// the owner's speakers. Puppeteer and Playwright mute only a headless launch's defaults; a headed one, or one that drops
// its defaults (ignoreDefaultArgs: true, or a list naming the flag), played. The guard adds it to every launch's own args.
export const MUTE_AUDIO = '--mute-audio';
const EXTRA_SWITCHES = Object.freeze(['--disable-back-forward-cache', '--disable-component-update', '--disable-sync',
  '--no-first-run', '--no-default-browser-check']);
const FOOTPRINT_EVERY = 5; // ticks between physical-footprint reads (~10 s at the default interval)
const FOOTPRINT_FROM_MB = 1024; // only processes this large are worth a footprint read

const MB = 1024 * 1024;
const live = new Set(); // guards whose browser has not been closed
const LAUNCH_CPU_BUDGET_MS = 30_000; // the launching browser's CPU when the caller names no timeout
const LAUNCH_HANG_MS = 10 * 60 * 1000;
const LAUNCH_POLL_MS = 500;
let context = {};
let exitHooked = false;

const positive = (value, fallback) => {
  const number = Number(value);
  return value !== undefined && value !== null && value !== '' && Number.isFinite(number) && number >= 0 ? number : fallback;
};

/** The whole-browser tree cap (MB) for every launch without a reviewed row below. */
export const DEFAULT_TREE_CAP_MB = 10240;
/**
 * (integ/278, Main's ruling 2026-11-25 14:12) The only tree caps above the default, keyed by the guard label's first word
 * (the tool). Frozen: a new row, or a higher one, is Main's or Kevin's ruling with its reason and date, never a lane's.
 * An option or COT_BROWSER_TREE_CAP_MB may only lower a launch's cap; a higher ask is clamped to the ceiling and logged.
 * (277: world-pools-278 Monsoon pages passed 15 GB trees; a cap a lane can raise is no rail.) Receipt:
 * tools/browser-tree-cap.selftest.mjs.
 * (guard-gpu-282, Main's ruling 2026-12-08) The battle-spike-census 16384 MB row is deleted: it was raised for the GPU
 * process's footprint, which the GPU cap now judges apart, and the census's rest of the tree peaked at 7093 MB over all
 * 21 battles, cold and warm (blackglass 21v21; ruinspires-gpu-step-279-notes FINDINGS.md "battle-check"), under the
 * 9216 MB bar with no trip. The table stays as the place a ruling's row goes.
 */
export const REVIEWED_TREE_CAPS = Object.freeze({});

/**
 * (guard-gpu-282, Kevin's ruling 2026-12-04 via Main: "two fixed caps") The GPU process's physical footprint cap. The
 * GPU process is measured apart from the tree: its footprint is read on every sample and judged against this cap alone,
 * and the tree cap judges the rest of the tree. Derivation (registered before the census finished): 1.25 x the highest
 * GPU footprint across the six H1 s296 finals takes and the 15 media census films, rounded up to the next GB.
 * GPU_CAP_DERIVATION is that table's maximum: h1-6 at 15484 MB; the 15 census films peaked at 12242 MB (s277-3) and did
 * not raise it (ruinspires-gpu-step-279-notes FINDINGS.md "Census, complete").
 * Frozen like the tree cap: a lane never changes it; an option or COT_BROWSER_GPU_CAP_MB may only lower it.
 * Receipt: tools/browser-gpu-cap.selftest.mjs.
 */
export const GPU_CAP_DERIVATION = Object.freeze({ peakGpuFootprintMb: 15484, peakTake: 'h1-6 (s296 finals, 75d457531b)', factor: 1.25 });
export const DEFAULT_GPU_CAP_MB = Math.ceil(GPU_CAP_DERIVATION.peakGpuFootprintMb * GPU_CAP_DERIVATION.factor / 1024) * 1024;

const clampedGpuCapAsks = new Set();
/** A launch's GPU cap: the option, then COT_BROWSER_GPU_CAP_MB, then DEFAULT_GPU_CAP_MB, never above it. */
export function clampedGpuCapMb(guard = {}, { envCapMb = process.env.COT_BROWSER_GPU_CAP_MB, log = (line) => writeSync(2, `${line}\n`) } = {}) {
  const asked = positive(guard.gpuCapMb, positive(envCapMb, DEFAULT_GPU_CAP_MB));
  if (asked <= DEFAULT_GPU_CAP_MB) return asked;
  const key = `${guard.label ?? ''}:${asked}`;
  if (!clampedGpuCapAsks.has(key)) {
    clampedGpuCapAsks.add(key);
    log(`[browser-guard] ${guard.label ?? 'browser'}: GPU cap ${asked} MB asked, clamped to ${DEFAULT_GPU_CAP_MB} MB (DEFAULT_GPU_CAP_MB; a cap only goes down)`);
  }
  return DEFAULT_GPU_CAP_MB;
}

/** The tree cap ceiling for a guard label: its reviewed row's, else the default (`table` is for the receipt). */
export function treeCapCeilingMb(label = '', table = REVIEWED_TREE_CAPS) {
  return table[String(label ?? '').split(/\s/)[0]]?.mb ?? DEFAULT_TREE_CAP_MB;
}

const clampedTreeCapAsks = new Set();
/** A launch's tree cap: the option, then COT_BROWSER_TREE_CAP_MB, then the ceiling, never above the ceiling. */
export function clampedTreeCapMb(guard = {}, { envCapMb = process.env.COT_BROWSER_TREE_CAP_MB, log = (line) => writeSync(2, `${line}\n`) } = {}) {
  const ceiling = treeCapCeilingMb(guard.label);
  const asked = positive(guard.treeCapMb, positive(envCapMb, ceiling));
  if (asked <= ceiling) return asked;
  const key = `${guard.label ?? ''}:${asked}`;
  if (!clampedTreeCapAsks.has(key)) {
    clampedTreeCapAsks.add(key);
    log(`[browser-guard] ${guard.label ?? 'browser'}: tree cap ${asked} MB asked, clamped to ${ceiling} MB (REVIEWED_TREE_CAPS; a cap only goes down)`);
  }
  return ceiling;
}

/** The caps and limits for one launch: the guard options, then the environment (read by name), then the defaults. */
export function browserGuardConfig(guard = {}) {
  return {
    heapMb: positive(guard.heapMb, positive(process.env.COT_BROWSER_HEAP_MB, 3072)),
    rendererCapMb: positive(guard.rendererCapMb, positive(process.env.COT_BROWSER_RENDERER_CAP_MB, 6144)),
    treeCapMb: clampedTreeCapMb(guard),
    gpuCapMb: clampedGpuCapMb(guard),
    intervalMs: Math.max(100, positive(guard.intervalMs, positive(process.env.COT_BROWSER_GUARD_INTERVAL_MS, 2000))),
    rendererProcessLimit: positive(guard.rendererProcessLimit, positive(process.env.COT_BROWSER_RENDERER_LIMIT, 4)),
  };
}

/** Whether a launch asks for the machine's speakers: it lists --mute-audio among the defaults it drops (the one opt-in;
 *  tools/browser-launch-census.selftest.mjs names every source that writes it). Dropping every default (true) is no ask. */
export function launchWantsSpeakers(options = {}) {
  const ignored = options?.ignoreDefaultArgs;
  return Array.isArray(ignored) && ignored.includes(MUTE_AUDIO);
}

/** Chrome arguments with the guard's flags merged in; the caller's own values win where it set one. Every browser is mute
 *  (`speakers: true` only for a launch that asks, launchWantsSpeakers). */
export function guardedLaunchArgs(args = [], { heapMb = 3072, rendererProcessLimit = 4, token = null, speakers = false } = {}) {
  if (!Array.isArray(args) || !args.every((arg) => typeof arg === 'string')) throw new TypeError('browser guard: args must be strings');
  let jsFlags = false;
  const out = args.map((arg) => {
    if (!arg.startsWith('--js-flags=')) return arg;
    jsFlags = true;
    return /--max-old-space-size[=\s]/.test(arg) ? arg : `${arg} --max-old-space-size=${heapMb}`;
  });
  if (!jsFlags && heapMb > 0) out.push(`--js-flags=--max-old-space-size=${heapMb}`);
  const has = (flag) => out.some((arg) => arg === flag || arg.startsWith(`${flag}=`));
  if (rendererProcessLimit > 0 && !has('--renderer-process-limit')) out.push(`--renderer-process-limit=${rendererProcessLimit}`);
  for (const flag of EXTRA_SWITCHES) if (!has(flag)) out.push(flag);
  if (!speakers && !has(MUTE_AUDIO)) out.push(MUTE_AUDIO);
  if (token) out.push(`${GUARD_SWITCH}=${token}`);
  return out;
}

/** Name the hold (or job) the next trip report belongs to; runWarmHold sets its label. */
export function setBrowserGuardContext(next = {}) {
  context = { ...context, ...next };
}

/** `ps -o pid=,pgid=,ppid=,rss=,command=` lines as rows ({ pid, pgid, ppid, rssKb, command }). */
export function parsePsRows(text) {
  const rows = [];
  for (const line of String(text).split('\n')) {
    const match = line.match(/^\s*(\d+)\s+(\d+)\s+(\d+)\s+(\d+)\s?(.*)$/);
    if (match) rows.push({ pid: +match[1], pgid: +match[2], ppid: +match[3], rssKb: +match[4], command: match[5] ?? '' });
  }
  return rows;
}

/** Seconds of CPU from ps's `time` column ([[dd-]hh:]mm:ss.ss). */
export function psCpuSeconds(text = '') {
  const [days, clock] = String(text).trim().includes('-') ? String(text).trim().split('-') : ['0', String(text).trim()];
  return Number(days) * 86400 + clock.split(':').reduce((sum, part) => sum * 60 + Number(part), 0);
}

/**
 * Watch a launch in progress (267): the CPU of the processes carrying this launch's token and of their children. Past
 * `cpuBudgetMs` of that CPU, or `hangMs` of wall, it kills them by their exact pids and reports why; the launch then
 * rejects and the caller throws the reason. `stop()` ends the watch.
 */
function watchLaunch(token, { cpuBudgetMs, hangMs, pollMs = LAUNCH_POLL_MS }) {
  const startedAt = Date.now();
  let reason = null, timer = null, stopped = false;
  const tick = async () => {
    if (stopped) return;
    // every process's pid, parent and CPU (no commands: the whole table runs past a megabyte), then the commands of this
    // process's children alone, to find the browser carrying the token
    const rows = (await run('ps', ['-A', '-o', 'pid=,ppid=,time='], 15_000).catch(() => '')).split('\n')
      .map((line) => line.match(/^\s*(\d+)\s+(\d+)\s+(\S+)/)).filter(Boolean)
      .map(([, pid, ppid, time]) => ({ pid: +pid, ppid: +ppid, cpuMs: psCpuSeconds(time) * 1000 }));
    const children = rows.filter((row) => row.ppid === process.pid).map((row) => row.pid);
    const roots = new Set(children.length ? (await run('ps', ['-ww', '-o', 'pid=,command=', '-p', children.join(',')], 15_000)
      .catch(() => '')).split('\n').filter((line) => line.includes(`${GUARD_SWITCH}=${token}`)).map((line) => Number.parseInt(line, 10)) : []);
    const tree = rows.filter((row) => roots.has(row.pid) || roots.has(row.ppid));
    const cpuMs = tree.reduce((sum, row) => sum + row.cpuMs, 0);
    const wallMs = Date.now() - startedAt;
    if (!stopped && (cpuMs > cpuBudgetMs || wallMs > hangMs)) {
      reason = cpuMs > cpuBudgetMs
        ? `the browser spent ${(cpuMs / 1000).toFixed(1)} s of CPU (budget ${(cpuBudgetMs / 1000).toFixed(1)} s) without its DevTools endpoint`
        : `the launch waited ${(wallMs / 60000).toFixed(1)} min of wall with the browser at ${(cpuMs / 1000).toFixed(1)} s of CPU: a hang`;
      for (const row of tree) { try { process.kill(row.pid, 'SIGKILL'); } catch { /* gone */ } }
      return;
    }
    if (!stopped) timer = setTimeout(tick, pollMs);
  };
  timer = setTimeout(tick, pollMs);
  return {
    get reason() { return reason; },
    stop() { stopped = true; clearTimeout(timer); },
  };
}

/** Chrome's process type from its command line: renderer, gpu-process, utility, ...; 'browser' for the root. */
export function processType(command = '') {
  return command.match(/\s--type=([\w-]+)/)?.[1] ?? 'browser';
}

/**
 * The browser's tree in a ps sample: its process group (`rootPid` leads it) and every descendant of a member. Returns
 * { pids, rendererMb, rendererPid, gpuMb, gpuTreeMb, restMb, treeMb, processes }; `footprintMb` (pid -> MB) raises a
 * process's RSS to its physical footprint where that was read. gpuMb is the largest GPU process, gpuTreeMb all of them
 * (the GPU cap's measure), restMb the tree without them (the tree cap's measure).
 */
export function measureTree(rows, rootPid, footprintMb = new Map()) {
  const members = new Map();
  for (const row of rows) if (row.pgid === rootPid || row.pid === rootPid) members.set(row.pid, row);
  const children = new Map();
  for (const row of rows) {
    if (!children.has(row.ppid)) children.set(row.ppid, []);
    children.get(row.ppid).push(row);
  }
  const stack = [...members.keys()];
  while (stack.length) {
    for (const child of children.get(stack.pop()) ?? []) {
      if (members.has(child.pid)) continue;
      members.set(child.pid, child);
      stack.push(child.pid);
    }
  }
  let treeMb = 0, rendererMb = 0, rendererPid = null, gpuMb = 0, gpuTreeMb = 0;
  const processes = [];
  for (const row of members.values()) {
    const type = processType(row.command);
    const mb = Math.max(row.rssKb / 1024, footprintMb.get(row.pid) ?? 0);
    treeMb += mb;
    if (type === 'renderer' && mb > rendererMb) { rendererMb = mb; rendererPid = row.pid; }
    if (type === 'gpu-process') { gpuMb = Math.max(gpuMb, mb); gpuTreeMb += mb; }
    processes.push({ pid: row.pid, type, mb, command: row.command });
  }
  return { pids: [...members.keys()], rendererMb, rendererPid, gpuMb, gpuTreeMb, restMb: treeMb - gpuTreeMb, treeMb, processes };
}

/**
 * (guard-gpu-282) One guard sample from a ps sample. `state` ({ ticks, gpu: Map, others: Map }) carries the footprints
 * between samples; `readFootprint(pids)` returns `footprint --noCategories -f bytes` output for those pids. Every sample
 * reads the GPU process's footprint, whatever its RSS (a failed read keeps its last one); every FOOTPRINT_EVERY-th also
 * reads the other large processes (past FOOTPRINT_FROM_MB, or half the renderer cap). Returns { sample, verdict }.
 */
export async function guardSample(state, rows, rootPid, config, readFootprint) {
  state.ticks += 1;
  const pre = measureTree(rows, rootPid).processes;
  const gpuPids = pre.filter((item) => item.type === 'gpu-process').map((item) => item.pid);
  const fifth = state.ticks % FOOTPRINT_EVERY === 0;
  const others = fifth ? pre.filter((item) => item.type !== 'browser' && item.type !== 'gpu-process'
    && item.mb >= Math.min(FOOTPRINT_FROM_MB, config.rendererCapMb / 2)).map((item) => item.pid) : [];
  if (fifth) state.others.clear();
  for (const pid of [...state.gpu.keys()]) if (!gpuPids.includes(pid)) state.gpu.delete(pid);
  const pids = [...gpuPids, ...others];
  if (pids.length) {
    const read = parseFootprint(await readFootprint(pids));
    for (const pid of gpuPids) if (read.has(pid)) state.gpu.set(pid, read.get(pid));
    for (const pid of others) if (read.has(pid)) state.others.set(pid, read.get(pid));
  }
  const sample = measureTree(rows, rootPid, new Map([...state.others, ...state.gpu]));
  return { sample, verdict: guardVerdict(sample, config) };
}

/** (guard-gpu-282) Which cap a sample passes, as { cap: 'renderer' | 'gpu' | 'tree', why }, or null. */
export function guardVerdict(sample, config) {
  if (config.rendererCapMb > 0 && sample.rendererMb > config.rendererCapMb) {
    return { cap: 'renderer', why: `renderer ${sample.rendererPid} at ${fmt(sample.rendererMb)} passed the ${fmt(config.rendererCapMb)} renderer cap` };
  }
  if (config.gpuCapMb > 0 && sample.gpuTreeMb > config.gpuCapMb) {
    return { cap: 'gpu', why: `GPU process at ${fmt(sample.gpuTreeMb)} passed the ${fmt(config.gpuCapMb)} GPU cap` };
  }
  if (config.treeCapMb > 0 && sample.restMb > config.treeCapMb) {
    return { cap: 'tree', why: `browser tree at ${fmt(sample.restMb)} without the GPU process passed the ${fmt(config.treeCapMb)} tree cap` };
  }
  return null;
}

/**
 * (tree-breakdown-277) What a tree sample is made of: MB per Chrome process type (browser, gpu-process, renderer,
 * utility, ...) and the `top` largest processes. The guard keeps it for its tree-peak sample, so a climb outside the
 * renderer has a name (probe-fresh-browser-276's A/A: fresh trees' peaks rose 8.7 -> 9.4 GB, renderers flat).
 */
export function treeBreakdown(sample, { top = 3 } = {}) {
  const byType = {};
  for (const item of sample.processes) byType[item.type] = (byType[item.type] ?? 0) + item.mb;
  for (const type of Object.keys(byType)) byType[type] = Math.round(byType[type]);
  return { treeMb: Math.round(sample.treeMb), byType,
    top: [...sample.processes].sort((a, b) => b.mb - a.mb).slice(0, top).map(({ pid, type, mb }) => ({ pid, type, mb: Math.round(mb) })) };
}

/** One guard sample into the guard's peaks: renderer, tree, each companion's, and the breakdown of the tree-peak sample
 *  (kept from the sample with the largest tree, with that sample's companions). */
export function notePeakSample(guard, sample, companionsMb = {}) {
  guard.peakRendererMb = Math.max(guard.peakRendererMb, sample.rendererMb);
  for (const [name, mb] of Object.entries(companionsMb)) guard.peakCompanionsMb[name] = Math.max(guard.peakCompanionsMb[name] ?? 0, mb);
  if (!guard.peakBreakdown || sample.treeMb > guard.peakTreeMb) guard.peakBreakdown = { ...treeBreakdown(sample), companionsMb };
  guard.peakTreeMb = Math.max(guard.peakTreeMb, sample.treeMb);
}

/** `footprint --noCategories -f bytes` output as pid -> phys_footprint MB. */
export function parseFootprint(text) {
  const out = new Map();
  let pid = null;
  for (const line of String(text).split('\n')) {
    const head = line.match(/\[(\d+)\]:.*Footprint:\s*(\d+)\s*B/);
    if (head) { pid = +head[1]; out.set(pid, +head[2] / MB); continue; }
    const phys = line.match(/^\s*phys_footprint:\s*(\d+)\s*B/);
    if (phys && pid !== null) out.set(pid, +phys[1] / MB);
  }
  return out;
}

const run = (file, args, timeout) => new Promise((done, fail) => {
  execFile(file, args, { encoding: 'utf8', timeout, maxBuffer: 16 * MB }, (error, stdout) => {
    // ps exits 1 when no listed process remains: an empty sample, not a failure
    if (error && !(error.code === 1 && file === 'ps')) fail(error);
    else done(stdout ?? '');
  });
});

// The tree's processes: its process group when the browser leads one (puppeteer and playwright start it detached), else
// (`whole`) every process, from which measureTree keeps the browser's descendants.
const SAMPLE_COLUMNS = ['-ww', '-o', 'pid=,pgid=,ppid=,rss=,command='];
const sampleArgs = (rootPid, whole) => [...SAMPLE_COLUMNS, ...(whole ? ['-A'] : ['-g', String(rootPid)])];
const sampleGroup = (rootPid, whole = false) => run('ps', sampleArgs(rootPid, whole), 15_000).then(parsePsRows);

function sampleGroupSync(rootPid, whole = false) {
  try {
    return parsePsRows(execFileSync('ps', sampleArgs(rootPid, whole),
      { encoding: 'utf8', timeout: 10_000, maxBuffer: 64 * MB, stdio: ['ignore', 'pipe', 'ignore'] }));
  } catch (error) {
    return parsePsRows(error?.stdout ?? '');
  }
}

/** Whether `row` is a browser process this process started: it carries this launch's token, or it is a direct child
 *  of this process running as Chrome's browser process. */
function startedHere(row, token) {
  if (!row) return false;
  if (row.command.includes(`${GUARD_SWITCH}=${token}`)) return true;
  return row.ppid === process.pid && processType(row.command) === 'browser' && /\s--remote-debugging-(?:pipe|port)/.test(row.command);
}

async function processRow(pid) {
  const rows = parsePsRows(await run('ps', ['-ww', '-o', 'pid=,pgid=,ppid=,rss=,command=', '-p', String(pid)], 15_000).catch(() => ''));
  return rows.find((row) => row.pid === pid) ?? null;
}

/** The browser process a playwright launch started (its Browser has no process()): a child of this process with the
 *  launch's token, else (a launcher that rewrote the args) the one unguarded browser child. */
async function findRootPid(token) {
  for (let attempt = 0; attempt < 20; attempt += 1) {
    const children = parsePsRows(await run('ps', ['-A', '-o', 'pid=,pgid=,ppid=,rss='], 15_000).catch(() => ''))
      .filter((row) => row.ppid === process.pid).map((row) => row.pid);
    if (children.length) {
      const rows = parsePsRows(await run('ps', ['-ww', '-o', 'pid=,pgid=,ppid=,rss=,command=', '-p', children.join(',')], 15_000)
        .catch(() => ''));
      const tokened = rows.find((row) => row.command.includes(`${GUARD_SWITCH}=${token}`) && processType(row.command) === 'browser');
      if (tokened) return tokened.pid;
      const watched = new Set([...live].map((guard) => guard.rootPid));
      const untracked = rows.filter((row) => startedHere(row, token) && !watched.has(row.pid));
      if (attempt >= 4 && untracked.length === 1) return untracked[0].pid;
    }
    await new Promise((done) => setTimeout(done, 250));
  }
  return null;
}

/** The install a command line runs from: its .app bundle (Chrome for Testing, Google Chrome) or the binary's folder. */
export function browserInstallPrefix(command = '') {
  const executable = String(command).split(/\s--/)[0];
  const app = executable.indexOf('.app/');
  if (app >= 0) return executable.slice(0, app + 5);
  const slash = executable.lastIndexOf('/');
  return slash > 0 ? executable.slice(0, slash + 1) : executable;
}

/** Kill exactly the sampled tree processes that run from the browser's own install (browser first, so it starts nothing
 *  new); returns the pids signalled. */
function killTree(sample, guard) {
  const ordered = sample.processes
    .filter((item) => !guard.prefix || item.command.startsWith(guard.prefix))
    .map((item) => item.pid)
    .sort((a, b) => (a === guard.rootPid ? -1 : b === guard.rootPid ? 1 : 0));
  const killed = [];
  for (const pid of ordered) {
    if (!Number.isInteger(pid) || pid <= 1 || pid === process.pid) continue;
    try { process.kill(pid, 'SIGKILL'); killed.push(pid); } catch { /* already gone */ }
  }
  return killed;
}

/** Every process of the tree still alive, killed (a fresh sample of its group, so nothing outside it is touched). */
function reapTree(guard) {
  return killTree(measureTree(sampleGroupSync(guard.rootPid, guard.whole), guard.rootPid), guard);
}

const shortUrl = (url) => (String(url).length > 200 ? `${String(url).slice(0, 200)}…` : String(url));

function openPages(target) {
  return listPages(target).map(shortUrl);
}

function listPages(target) {
  try {
    if (typeof target?.targets === 'function') return target.targets().filter((item) => item.type() === 'page').map((item) => item.url());
    if (typeof target?.contexts === 'function') return target.contexts().flatMap((item) => item.pages()).map((page) => page.url());
    if (typeof target?.pages === 'function' && typeof target?.browser === 'function') {
      const pages = target.pages();
      if (Array.isArray(pages)) return pages.map((page) => page.url());
    }
  } catch { /* the connection is already gone */ }
  return [];
}

function hookProcess() {
  if (exitHooked) return;
  exitHooked = true;
  // exit (process.exit, an uncaught error, the end of the event loop): kill every tree still open, synchronously
  process.on('exit', () => {
    for (const guard of [...live]) { guard.stop(); reapTree(guard); }
  });
  // a perl alarm (`perl -e 'alarm shift; exec @ARGV' secs node tool.mjs`) ends node with SIGALRM, which runs no exit
  // handler: kill the trees first, then end with the alarm's usual 142
  if (process.listenerCount('SIGALRM') === 0) {
    process.on('SIGALRM', () => {
      for (const guard of [...live]) {
        guard.stop();
        writeSync(2, `[browser-guard] ${guard.label}: alarm; killed ${reapTree(guard).length} browser process(es)\n`);
      }
      process.exit(142);
    });
  }
}

const fmt = (mb) => `${(mb / 1024).toFixed(2)} GB`;

/** The guard's `companions` ({ name: () => MB }: processes outside the browser's tree, such as the caller's own vite
 *  server) read on each sample, rounded; one that throws is left out of that sample. */
function readCompanions(companions = null) {
  const out = {};
  for (const [name, read] of Object.entries(companions ?? {})) {
    try { const mb = Number(read()); if (Number.isFinite(mb)) out[name] = Math.round(mb); } catch { /* left out */ }
  }
  return out;
}

/**
 * Watch the process tree of a browser already launched (rootPid leads its process group). Returns the guard record:
 * { label, rootPid, peakRendererMb, peakTreeMb, peakGpuMb and peakRestMb (the GPU and tree caps' measures), peakBreakdown
 *   (treeBreakdown of the tree-peak sample, with its companionsMb), peakCompanionsMb, tripped (null, or the trip report), stop(), finish() }.
 */
function watchBrowserTree(target, rootPid, guardOptions = {}) {
  const config = { ...browserGuardConfig(guardOptions), ...guardOptions.resolved };
  config.treeCapMb = Math.min(config.treeCapMb, treeCapCeilingMb(guardOptions.label)); // a resolved config cannot raise it
  config.gpuCapMb = Math.min(config.gpuCapMb ?? DEFAULT_GPU_CAP_MB, DEFAULT_GPU_CAP_MB); // nor the GPU cap
  const label = guardOptions.label ?? (basename(process.argv[1] ?? 'node') || 'browser');
  const exit = guardOptions.exit !== false;
  const releaseScope = tripReleaseScope(guardOptions);
  const say = guardOptions.log ?? ((line) => writeSync(2, `${line}\n`));
  const footprintState = { ticks: 0, gpu: new Map(), others: new Map() };
  let timer = null, stopped = false;
  let root = sampleGroupSync(rootPid).find((row) => row.pid === rootPid);
  const whole = !root; // the browser leads no process group of its own: sample every process
  if (whole) root = sampleGroupSync(rootPid, true).find((row) => row.pid === rootPid);
  const guard = {
    label, rootPid, config, whole, prefix: root ? browserInstallPrefix(root.command) : null,
    peakRendererMb: 0, peakTreeMb: 0, peakGpuMb: 0, peakRestMb: 0, samples: 0, tripped: null, peakBreakdown: null, peakCompanionsMb: {},
    stop() {
      stopped = true;
      if (timer) clearTimeout(timer);
      timer = null;
      live.delete(guard);
      // (round 3 B16) the SIGINT this launch took from puppeteer goes with its watch
      if (guardOptions.sigintKey) giveSigint(guardOptions.sigintKey);
    },
    /** Stop watching and kill whatever of the tree is still alive (close, disconnect). */
    finish() {
      const wasLive = live.has(guard) || !stopped;
      guard.stop();
      return wasLive ? reapTree(guard) : [];
    },
  };

  const trip = (sample, { cap, why }) => {
    guard.stop();
    const pages = openPages(target);
    const killed = killTree(sample, guard);
    const stragglers = reapTree(guard); // a helper started between the sample and the kill
    const hold = context.hold ?? null;
    const released = releaseForTrip(releaseScope, `browser guard: ${why}`);
    guard.tripped = {
      at: new Date().toISOString(), label, hold, why, pid: process.pid, rootPid,
      cap, rendererMb: Math.round(sample.rendererMb), rendererPid: sample.rendererPid, treeMb: Math.round(sample.treeMb),
      gpuMb: Math.round(sample.gpuTreeMb), restMb: Math.round(sample.restMb),
      peakRendererMb: Math.round(guard.peakRendererMb), peakTreeMb: Math.round(guard.peakTreeMb), peakGpuMb: Math.round(guard.peakGpuMb), peakRestMb: Math.round(guard.peakRestMb),
      breakdown: treeBreakdown(sample), rendererCapMb: config.rendererCapMb, treeCapMb: config.treeCapMb, gpuCapMb: config.gpuCapMb,
      pages, killed: [...killed, ...stragglers],
      releasedHolds: released, exitCode: exit ? BROWSER_GUARD_EXIT_CODE : null,
      command: process.argv.slice(1).join(' ').slice(0, 300),
    };
    say(`[browser-guard] ${label}: ${why}; killed the browser's ${guard.tripped.killed.length} processes `
      + `(peak renderer ${fmt(guard.peakRendererMb)}, tree ${fmt(guard.peakTreeMb)}); hold ${hold ?? 'none'}`
      + `${released.length ? ` (capture lock released: ${released.join(', ')})` : ''}; pages: ${pages.join(' | ') || 'none'}`
      + `${exit ? `; exiting ${BROWSER_GUARD_EXIT_CODE}` : ''}`);
    for (const file of new Set([guardOptions.logFile ?? BROWSER_GUARD_LOG, BROWSER_GUARD_LOG])) {
      try { appendFileSync(file, `${JSON.stringify(guard.tripped)}\n`); } catch { /* best effort */ }
    }
    try { guardOptions.onTrip?.(guard.tripped); } catch { /* the report is out; the exit still happens */ }
    if (exit) process.exit(BROWSER_GUARD_EXIT_CODE);
  };

  const tick = async () => {
    timer = null;
    if (stopped) return;
    try {
      const rows = await sampleGroup(rootPid, whole);
      if (stopped) return;
      const { sample, verdict } = await guardSample(footprintState, rows, rootPid, config, (pids) =>
        run('/usr/bin/footprint', ['--noCategories', '-f', 'bytes', ...pids.flatMap((pid) => ['-p', String(pid)])], 30_000).catch(() => ''));
      if (stopped) return;
      guard.samples += 1;
      notePeakSample(guard, sample, readCompanions(guardOptions.companions));
      guard.peakGpuMb = Math.max(guard.peakGpuMb, sample.gpuTreeMb);
      guard.peakRestMb = Math.max(guard.peakRestMb, sample.restMb);
      if (!sample.pids.length) { guard.stop(); return; } // the browser is gone
      if (verdict) { trip(sample, verdict); return; }
    } catch { /* a slow or failed sample: try again next tick */ }
    if (!stopped) { timer = setTimeout(tick, config.intervalMs); timer.unref(); }
  };

  hookProcess();
  live.add(guard);
  timer = setTimeout(tick, Math.min(config.intervalMs, 500));
  timer.unref();
  return guard;
}

const guards = new WeakMap();

/**
 * Stop every guarded browser this process still has open (round 2 U38): each tree killed by its exact pids, as at exit.
 * The open capture hold's default teardown (tools/capture-hold.mjs openCaptureHold): a one-hold tool's browsers stop
 * drawing when its hold is stopped past the cap or by a signal, whoever launched them (a probe session, a helper).
 * Returns the pids signalled (none: nothing of this process draws).
 */
export function stopGuardedBrowsers() {
  const killed = [];
  for (const guard of [...live]) { guard.stop(); killed.push(...reapTree(guard)); }
  return killed;
}

// (round 3 B16) SIGINT: puppeteer-core hands its handleSIGINT (true unless the caller says otherwise) to @puppeteer/browsers,
// whose SIGINT listener kills the browser and calls process.exit(130) inside itself. On Ctrl-C that cut off whatever else
// answered SIGINT before it ran: a capture hold's unwind (tools/capture-hold.mjs owns SIGTERM, SIGINT and SIGHUP; a tool's
// finally never reached its release, its preview child was orphaned, its report never written) and a tool's own
// cooperative handler. SIGTERM was never cut off: puppeteer closes the browser there and exits nothing. So a guarded launch
// hands handleSIGINT: false unless its caller sets it, and the guard answers SIGINT in puppeteer's place only when nothing
// else in the process does: it exits 130, and the exit hooks (this module's and puppeteer's own) kill the browser. Its
// listener lives while a launch it took SIGINT for runs or that browser's guard is live.
const sigintTaken = new Set();
function onGuardSigint() {
  // another owner (a hold's signal owner, a tool's own handler) runs its way out and ends the process itself
  if (process.listeners('SIGINT').some((listener) => listener !== onGuardSigint)) return;
  process.exit(130);
}
function takeSigint(key) {
  // first in line, so it sees every other listener as the signal came (a `once` handler removes itself when it runs)
  if (!sigintTaken.size) process.prependListener('SIGINT', onGuardSigint);
  sigintTaken.add(key);
}
function giveSigint(key) {
  if (sigintTaken.delete(key) && !sigintTaken.size) process.removeListener('SIGINT', onGuardSigint);
}

// (round 2 U38) a stopped hold launches nothing new: teardown runs once per hold, so a tool whose per-row loop caught the
// kill and launched its next browser drew on past the stop (and, once the hold went, unlocked). A hold that is stopped
// (past the cap's grace, its budget, a signal) refuses this process's launches until it is released; a signal's refusal
// stays (the process is on its way out).
const launchRefusals = new Map();
/** Refuse every guarded launch of this process, naming `reason`, until the returned function lifts this refusal. */
export function refuseGuardedLaunches(reason) {
  const key = Symbol('refusal');
  launchRefusals.set(key, String(reason));
  return () => { launchRefusals.delete(key); };
}

/** The guard record of a browser launchGuardedBrowser returned (peaks, tripped), or null. */
export function browserGuardOf(browser) {
  return guards.get(browser) ?? null;
}

/**
 * Launch a browser with the guard: `launcher` is puppeteer (or puppeteer-core) or a playwright browser type (chromium).
 * `options` are the launcher's own (args gain the guard's flags). `guard`: { label, method ('launch', 'launchServer',
 * 'launchPersistentContext'), userDataDir (persistent contexts), heapMb, rendererCapMb, treeCapMb, intervalMs,
 * rendererProcessLimit, exit (false: report and kill, keep the process), releaseHolds (with exit: false: 'all', 'none' or
 * the capture locks a trip releases), onTrip(report), log(line), logFile, companions ({ name: () => MB }, read on each
 * sample into peakCompanionsMb and the tree-peak sample's peakBreakdown) }.
 * A launcher that starts no browser of this process (a test double, or a fixture browser with a fake pid) gets its
 * result back unwatched: the guard only ever samples and kills a process tree this process started.
 */
export async function launchGuardedBrowser(launcher, options = {}, guard = {}) {
  if (launchRefusals.size) {
    throw new Error(`browser launch${guard.label ? ` (${guard.label})` : ''} refused: ${[...launchRefusals.values()].at(-1)}`);
  }
  const method = guard.method ?? 'launch';
  if (typeof launcher?.[method] !== 'function') throw new TypeError(`launchGuardedBrowser: the launcher has no ${method}()`);
  tripReleaseScope(guard); // a malformed scope fails before a browser starts
  const config = browserGuardConfig(guard);
  const token = randomBytes(8).toString('hex');
  // (267) no wall limit on the launch: the caller's timeout is a budget of the launching browser's CPU (watchLaunch)
  const cpuBudgetMs = positive(options?.timeout, LAUNCH_CPU_BUDGET_MS);
  // (round 3 B16) SIGINT is the guard's unless the caller decides it (puppeteer's own exits the process inside itself)
  const takesSigint = options?.handleSIGINT === undefined;
  const launchOptions = { ...(options ?? {}), timeout: 0, ...(takesSigint ? { handleSIGINT: false } : {}),
    args: guardedLaunchArgs(options?.args ?? [], { ...config, token, speakers: launchWantsSpeakers(options) }) };
  if (takesSigint) takeSigint(token);
  let watched = false;
  try {
    const watch = watchLaunch(token, { cpuBudgetMs, hangMs: positive(guard.launchHangMs, LAUNCH_HANG_MS) });
    let target;
    try {
      target = method === 'launchPersistentContext'
        ? await launcher.launchPersistentContext(guard.userDataDir ?? '', launchOptions)
        : await launcher[method](launchOptions);
    } catch (error) {
      if (watch.reason) throw new Error(`browser launch${guard.label ? ` (${guard.label})` : ''}: ${watch.reason}`, { cause: error });
      throw error;
    } finally {
      watch.stop();
    }
    // (2026-11-02 audit S3) every page this browser hands out asks for the harness path before its first navigation,
    // unless its tool asks for another (tools/game-readiness.mjs prepareToolBrowser, src/app/automationPath.ts), and (mp-one-map-274)
    // sees the first-game tutorial skipped unless its tool keeps it (`tutorial: 'keep'`: the tutorial's own tools)
    if (guard.tutorial === 'keep') keepTutorial(target);
    await prepareToolBrowser(target);
    let rootPid = null;
    try { rootPid = target?.process?.()?.pid ?? null; } catch { rootPid = null; }
    if (rootPid) {
      // a pid this process did not start is a test double's (a fixture's fake child): nothing to watch, never to kill
      if (!startedHere(await processRow(rootPid), token)) return target;
    } else {
      // playwright: its Browser (or persistent context) has no process(); anything else without one is a test double
      const playwright = typeof target?.browserType === 'function' || (typeof target?.browser === 'function' && typeof target?.newPage === 'function');
      if (!playwright) return target;
      rootPid = await findRootPid(token);
      if (!rootPid) {
        try { await target.close(); } catch { /* best effort */ }
        throw new Error('browser guard: the launched browser process was not found; refusing to run it unguarded');
      }
    }
    const record = watchBrowserTree(target, rootPid, { ...guard, resolved: config, sigintKey: takesSigint ? token : null });
    watched = true;
    return guardBrowser(target, record, method);
  } finally {
    // a launch that failed or handed back an unwatched double gives SIGINT back; a watched one does when its guard stops
    if (!watched) giveSigint(token);
  }
}

/** Wire a watched browser's close (and a playwright server's kill) and its disconnect to its guard; returns it. */
function guardBrowser(target, record, method) {
  guards.set(target, record);
  // close (and a playwright server's kill) end the watch and leave no helper behind
  for (const name of ['close', 'kill']) {
    if (typeof target[name] !== 'function') continue;
    const original = target[name].bind(target);
    target[name] = async (...args) => {
      try { return await original(...args); } finally { record.finish(); }
    };
  }
  const onGone = () => setTimeout(() => record.finish(), 1000).unref();
  try {
    if (typeof target.on === 'function') for (const event of method === 'launch' ? ['disconnected'] : ['disconnected', 'close']) {
      target.on(event, onGone);
    }
  } catch { /* an emitter without these events */ }
  return target;
}
