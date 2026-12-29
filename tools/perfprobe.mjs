import { launchGuardedBrowser } from './browser-launch.mjs';
import { openCaptureHold } from './capture-hold.mjs';
// Performance probe harness (perf engineer tooling).
// Usage: node tools/perfprobe.mjs [--seconds 60] [--width 1920] [--height 1080]
//        [--dsf 1|2] [--out file] [--preset low|medium|high|ultra] [--dump file]
//        [--note tag] [--no-trend] [--roster random|id1,id2,...]
//        [--map verdant|desert|winter|urban] [--scene battle|garage] [--breakdown]
//        [--tier desktop|mobile] [--mobile-preset mobile-low|mobile|mobile-high]
//        [--fps-target 60|120] [--frame-rate 60|match] [--msaa 0|2|4] [--entry player|sync] [--night]
//        [--production] [--dist=/path/to/existing/build] [--early-window] [--native-cadence]
//        [--camera-input] [--profile-window --out=/absolute/report.json]
//        [--draw-attribution --out=/absolute/report.json]
// Starts Vite (or previews an EXISTING dist with --production; never builds),
// loads the game headless, measures load-to-__GAME_READY, enters
// battle through the real player loading/warm-up path by default, simulates
// combat (drive via synthetic keys + forceFire debug flag) for N seconds while
// sampling inter-submission rAF observations, renderer.info, and JS heap.
// Browser callbacks without draw submissions remain separate diagnostics.
// Neither observation acknowledges GPU completion or display presentation.
// Prints a JSON report to stdout
// (and --out file if given), and
// appends a one-line summary to .qa-dev/reports/perf-trend.jsonl so local creep
// (load-to-ready, texture MB, triangles) is visible as a series.
//
// THE CERTIFICATION WINDOW IS 60 s (default). Real battles run 5-7 minutes and
// the frame-time tail only develops as wrecks/smoke columns/end-flow
// accumulate: a 20 s slice measured p95 ~10 ms on the same build where the
// 40-60 s window hit p99 30+ ms. Short runs (--seconds 20) are fine for quick
// iteration but are NOT evidence the budget holds.
// Default: settled/sustained throughput, including pre-window forced GC.
// --early-window: first observed normal player-control-release RAF onward,
// without settling/GLB waits/pre-GC. --native-cadence retains browser vsync;
// this requests ordinary cadence, not proof of a physical display's refresh.
// --camera-input adds trusted horizontal mouse pulses during the same timed
// battle and reports input-to-camera/RAF observations, never display latency.
// --profile-window adds a raw CPU profile around the same gameplay sample.
// Diagnostic only: unchanged budgets are reported, never speed certification.

import { createServer, preview } from 'vite';
import puppeteer from 'puppeteer';
import {nativeBrowserLaunchOptions,verifyNativeBrowserLaunch} from './native-browser-launch.mjs';
import { readFileSync, writeFileSync, appendFileSync, mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { createHash } from 'node:crypto';
import os from 'node:os';
import { execSync, execFileSync } from 'node:child_process';
import { readPhaseEnvironment } from './phase-environment-receipt.mjs';
import { CAMERA_INPUT_PROTOCOL, runCameraInputWindow } from './perfprobe-camera-input.mjs';
import { startPerfWindowProfile, installPerfWindowTiming } from './perfprobe-profile-window.mjs';
import { installPerfDrawAttribution } from './perfprobe-draw-attribution.mjs';
import { installPerfSchedulerTrace } from './perfprobe-scheduler-trace.mjs';
import { REFERENCE_MIXED_ROSTER, createPerfRosterRequest, inspectPerfRosterEligibility,
  recordPerfRosterCheckpoint, recordPerfRosterEdges, preservePerfRosterFailure, requirePerfRoster } from './perfprobe-roster.mjs';
import { readinessExpression, waitForBootLoaded } from './game-readiness.mjs';

// Standalone functions are also exercised in the browser-free focused test.
function perfModes(args, scene, entry) {
  const earlyWindow = args.includes('--early-window');
  const cameraInput = args.includes('--camera-input');
  if (earlyWindow && (scene !== 'battle' || entry !== 'player')) {
    throw new Error('--early-window requires --scene battle --entry player');
  }
  if (cameraInput && (scene !== 'battle' || entry !== 'player')) {
    throw new Error('--camera-input requires --scene battle --entry player');
  }
  return {
    production: args.includes('--production'),
    earlyWindow,
    cameraInput,
    nativeCadence: args.includes('--native-cadence'),
    windowMode: earlyWindow ? 'early-control-release' : 'sustained',
  };
}

function perfBrowserArgs(nativeCadence) {
  return [
    '--use-gl=angle', '--enable-webgl', '--no-sandbox', '--disable-dev-shm-usage',
    '--enable-precise-memory-info',
    ...(nativeCadence ? [] : ['--disable-frame-rate-limit', '--disable-gpu-vsync']),
    // Throughput mode is diagnostic. Native cadence preserves the browser's
    // real scheduling policy, including occlusion/background decisions.
    ...(nativeCadence ? [] : ['--disable-background-timer-throttling',
      '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding']),
    // Early mode uses this only AFTER its timed sample.
    '--js-flags=--expose-gc',
  ];
}

function installPerfSampler({ sampleMs, waitForControl, profileWindow = false, drawAttribution = false, schedulerTrace = false }) {
  const D = window.__DEBUG;
  const R = D.renderer;
  const P = window.__PERF = {
    protocol: 'perfprobe-submission-v3',
    deltas: [], times: [], calls: [], tris: [], points: [], lines: [],
    shadowMasks: [], heap: [], done: false, startedAt: null,
    nativeCallbacks: { times: [], deltas: [], calls: [], skipped: 0 },
    lastSubmissionAt: null, trailingNoSubmissionMs: null,
    windowMode: waitForControl ? 'early-control-release' : 'sustained',
    armedAt: performance.now(), timeOrigin: performance.timeOrigin,
  };
  let last = -1, lastCallback = -1;
  let heapIv;
  const profile = profileWindow ? window.__PERF_WINDOW_TIMING : null;
  const draws = drawAttribution ? window.__PERF_DRAW_ATTRIBUTION : null;
  const scheduler = schedulerTrace ? window.__PERF_SCHEDULER_TRACE : null;
  const receipt = () => ({
    ...window.__PERF_READ_ENVIRONMENT(),
    phase: D.game.phase, preBattleS: D.game.preBattleS, timeS: D.game.timeS,
    playerSpecId: D.game.player?.specId ?? null,
    roster: D.game.tanks.map(entity => ({ id: entity.id, specId: entity.specId, team: entity.team })),
  });
  function start(now, pageMs) {
    P.startedAt = now;
    scheduler?.start(now);
    profile?.start(now, pageMs ?? performance.now());
    P.environmentStart = receipt();
    // Manual reset counts all passes between RAF samples, as in legacy mode.
    R.info.autoReset = false;
    draws?.start();
    if (performance.memory) P.heap.push(performance.memory.usedJSHeapSize);
    heapIv = setInterval(() => {
      if (performance.memory) P.heap.push(performance.memory.usedJSHeapSize);
    }, 1000);
  }
  function frame(now) {
    scheduler?.frame(now);
    const pageMs = profile ? performance.now() : null;
    if (P.startedAt === null) {
      if (D.game.phase !== 'battle' || !(D.game.preBattleS <= 0)) {
        requestAnimationFrame(frame);
        return;
      }
      // This RAF observes the runtime-owned countdown edge; no CDP polling
      // round trip, settling, or collection can postpone opening the window.
      start(now, pageMs);
    }
    profile?.frame(now, pageMs);
    if (now - P.startedAt > sampleMs) {
      clearInterval(heapIv);
      P.endedAt = now;
      P.trailingNoSubmissionMs = now - (P.lastSubmissionAt ?? P.startedAt);
      profile?.end(now, pageMs);
      P.drawAttribution = draws?.finish() ?? null;
      P.schedulerTrace = scheduler?.finish(now) ?? null;
      P.info = {
        geometries: R.info.memory.geometries, textures: R.info.memory.textures,
        programs: R.info.programs.length,
      };
      R.info.autoReset = true;
      P.environmentEnd = receipt();
      P.done = true;
      return;
    }
    if (lastCallback >= 0) {
      P.nativeCallbacks.deltas.push(now - lastCallback);
      P.nativeCallbacks.times.push(now - P.startedAt);
      P.nativeCallbacks.calls.push(R.info.render.calls);
      if (!(R.info.render.calls > 0)) P.nativeCallbacks.skipped++;
    }
    // A high-refresh browser can deliver two callbacks per capped runtime
    // frame. Only positive renderer submissions advance this interval anchor;
    // skipped callbacks must remain inside the next inter-submission interval.
    // The first callback anchors the window and discards pre-window counters.
    if (last >= 0 && R.info.render.calls > 0) {
      P.deltas.push(now - last);
      P.times.push(now - P.startedAt);
      P.calls.push(R.info.render.calls);
      P.tris.push(R.info.render.triangles);
      P.points.push(R.info.render.points);
      P.lines.push(R.info.render.lines);
      P.shadowMasks.push(D.lighting.scheduledMask | 0);
      last = now;
      P.lastSubmissionAt = now;
    }
    // Same admitted callback cohort as the counters; discard the initial and
    // right-censored terminal frames instead of attributing outside the window.
    if (last >= 0) draws?.frame(now, R.info.render.calls);
    else draws?.start();
    R.info.reset();
    if (last < 0) last = now;
    lastCallback = now;
    requestAnimationFrame(frame);
  }
  if (!waitForControl) start(performance.now());
  requestAnimationFrame(frame);
}

function inspectPerfSubmissionWindow(perf, { scene, sampleMs, frameMsP99Max }) {
  // The uncompleted terminal interval cannot enter a completed-frame quantile.
  // Conservatively require it to fit the EXISTING frame-time ceiling instead;
  // never invent a render at the deadline or add a looser stall tolerance.
  const terminalNoSubmissionLimitMs = frameMsP99Max;
  const reasons = [];
  if (scene !== 'battle') reasons.push('Dormant Garage submission cadence is not battle FPS certification');
  const complete = perf.done === true && Number.isFinite(perf.startedAt)
    && Number.isFinite(perf.endedAt) && perf.endedAt - perf.startedAt >= sampleMs;
  if (!complete) reasons.push('Incomplete or invalid timed submission window');
  if (perf.deltas.length < 2) reasons.push('Require at least two positive submission intervals');
  if (perf.deltas.some(value => !Number.isFinite(value) || value <= 0)
      || perf.calls.length !== perf.deltas.length
      || perf.calls.some(value => !Number.isFinite(value) || value <= 0)) {
    reasons.push('Invalid submission intervals or draw counters');
  }
  const terminalNoSubmissionMs = Number.isFinite(perf.lastSubmissionAt)
    ? perf.endedAt - perf.lastSubmissionAt : null;
  if (terminalNoSubmissionMs === null || !Number.isFinite(terminalNoSubmissionMs)
      || terminalNoSubmissionMs < 0 || terminalNoSubmissionMs > terminalNoSubmissionLimitMs) {
    reasons.push('Unobserved terminal submission interval exceeds the existing frame-time ceiling');
  }
  return {
    protocol: 'perfprobe-submission-admission-v1', pass: reasons.length === 0, reasons,
    scene, submissionIntervals: perf.deltas.length, terminalNoSubmissionMs,
    terminalNoSubmissionLimitMs, terminalLimitSource: 'BUDGET.frameMsP99Max; conservative right-censored admission, not a completed-frame sample',
  };
}

function perfSourceReceipt() {
  const git = args => execFileSync('git', args, { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 }).trim();
  const digest = createHash('sha256');
  const files = git(['ls-files', '-co', '--exclude-standard', '--', 'src'])
    .split('\n').filter(Boolean);
  for (const file of [...new Set(files)].sort()) {
    digest.update(file); digest.update(readFileSync(file));
  }
  return {
    revision: git(['rev-parse', 'HEAD']),
    dirtyPaths: git(['status', '--short']).split('\n').filter(Boolean),
    sourceHash: digest.digest('hex'),
    sourceHashScope: 'sorted tracked and non-ignored untracked src paths and bytes',
  };
}

function readPerfHeapSnapshot(forceGC) {
  const forcedGC = forceGC && typeof window.gc === 'function';
  if (forcedGC) { window.gc(); window.gc(); }
  return { bytes: performance.memory ? performance.memory.usedJSHeapSize : -1, forcedGC };
}

async function closePerfServer(server) {
  if (typeof server.close === 'function') await server.close();
  else await new Promise((resolveClose, rejectClose) => {
    server.httpServer.close(error => error ? rejectClose(error) : resolveClose());
  });
}

// ---------------------------------------------------------------------------
// Harness serialization (performance_budget r2, critic minor #8): this machine
// hosts multiple agent sessions whose vite+puppeteer harnesses share one GPU —
// the r2 review window never saw a quiet cert because probes ran concurrently.
// Take the SAME advisory lock the screenshot harness and shot tools use
// (mkdir is atomic; stale dirs from crashed runs are reclaimed by mtime) so at
// most one GPU-bound harness runs at a time. The contention stamps below stay:
// the lock serializes THIS repo's tooling, the stamps catch everything else.
//
// performance_budget r4 (critic major: lock starvation): the original
// randomized mkdir spin is NOT fair — with 8+ sibling harnesses queued, a
// waiter can lose every wakeup race for its entire 15-minute budget (the r4
// review's certification runs starved to timeout exactly this way). Waiters
// now take a FIFO TICKET (ordered file in /tmp/cot-shots.queue); only the
// lowest live ticket contends for the mkdir, so handoff is first-come-first-
// served and starvation-free among ticket-aware tools. The shared atomic lock directory
// remains the actual exclusion primitive, so tools still running the old
// spin protocol stay mutually excluded (they just don't queue); dead ticket
// owners are reaped via kill(pid, 0) liveness, crashed holders via lock
// mtime staleness, exactly as before.

// (2026-11-02 audit U38, round 3) the one hold wrapper keeps the lock fresh through a long certification, owns its
// cap and signals, and releases it at exit
const hold = await openCaptureHold({ label: 'perfprobe', timeoutMs: 15 * 60 * 1000 });

const args = process.argv.slice(2);
function opt(name, fallback) {
  const inline = args.find(arg => arg.startsWith(`--${name}=`));
  if (inline) return inline.slice(name.length + 3);
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : fallback;
}
const seconds = parseFloat(opt('seconds', '60'));
const width = parseInt(opt('width', '1920'), 10);
const height = parseInt(opt('height', '1080'), 10);
const dsf = parseFloat(opt('dsf', '1')); // deviceScaleFactor: 2 = retina default
const outFile = opt('out', '');
const profileWindow = args.includes('--profile-window');
const drawAttribution = args.includes('--draw-attribution');
const schedulerTrace = args.includes('--scheduler-trace');
if (schedulerTrace && (!outFile || !Number.isFinite(seconds) || seconds <= 0 || seconds > 120)) {
  throw new Error('--scheduler-trace requires --out and a positive --seconds <=120');
}
if (drawAttribution && (!outFile || !Number.isFinite(seconds) || seconds <= 0 || seconds > 120)) {
  throw new Error('--draw-attribution requires --out and a positive --seconds <=120');
}
if (profileWindow && (!outFile || !Number.isFinite(seconds) || seconds <= 0 || seconds > 120)) {
  throw new Error('--profile-window requires --out and a positive --seconds <=120; no sample truncation');
}
const noTrend = args.includes('--no-trend'); // skip the perf-trend.jsonl append
// A/B tooling: --preset forces a quality tier (writes localStorage before
// load, exactly what the settings UI persists); --dump writes the raw
// per-frame {t, ms} series for temporal tail bucketing; --note tags the
// trend row so experiment rows never read as regressions.
const forcePreset = opt('preset', '');
const forceNight = args.includes('--night'); // r280: battle times = night only (game/battlePreferences.ts), lamps lit
const deviceTier = opt('tier', 'desktop');
if (!['desktop', 'mobile'].includes(deviceTier)) {
  console.error(`[perf] unknown --tier ${deviceTier} (want desktop|mobile)`);
  process.exit(2);
}
const mobilePreset = opt('mobile-preset', 'mobile');
const MOBILE_PRESETS = ['mobile-low', 'mobile', 'mobile-high'];
if (!MOBILE_PRESETS.includes(mobilePreset)) {
  console.error(`[perf] unknown --mobile-preset ${mobilePreset} (want ${MOBILE_PRESETS.join('|')})`);
  process.exit(2);
}
// (fps-292) the player's Frame rate setting. This probe's callback clock is uncapped, so "Match screen" would draw at up to
// 165 there: it measures on the 60 grid, as its whole series did, unless asked.
const frameRate = opt('frame-rate', '60') === 'match' ? 'match' : '60';
const fpsTarget = Math.max(30, parseFloat(opt('fps-target', '60')) || 60);
// The synchronous debug entry intentionally skips the loading screen, chunked
// vehicle bake, combat shader warm-up and visible countdown. It remains useful
// for cold-path diagnosis, but cannot certify the frame pacing a player gets.
// Certification defaults to the real entry and opens its window only after the
// countdown releases controls.
const entryMode = opt('entry', 'player');
if (!['player', 'sync'].includes(entryMode)) {
  console.error(`[perf] unknown --entry ${entryMode} (want player|sync)`);
  process.exit(2);
}
const forcedMsaaRaw = opt('msaa', '');
const forcedMsaa = forcedMsaaRaw === '' ? null : Math.max(0, parseInt(forcedMsaaRaw, 10) || 0);
const dumpFile = opt('dump', '');
const trendNote = opt('note', '');
// A repeatable mixed 13-opponent workload, not a claim of the fleet's worst
// case. Validate against the served build before entry and compare actual
// entity/spec order at entry and both sample edges. Invalid/retired IDs must
// not silently become the game's ordinary seeded top-up roster.
// `--roster random` measures a separately labeled seeded draw; custom pinned
// runs require exactly 13 distinct eligible opponents (the full 14-tank battle).
const rosterRequest = createPerfRosterRequest(opt('roster', REFERENCE_MIXED_ROSTER.join(',')));
const forceRoster = rosterRequest.requestedOpponents;
// PERF r4: --map makes the triangle-ratchet flip criterion executable
// (carryover-from-r3 §7: flip RATCHET.trianglesMedianMax into BUDGET only
// after it holds across desert/winter/urban probes, not just verdant).
// Certification lines are defined on verdant; other maps are evidence runs —
// tag them via the trend note so cross-map rows never read as regressions.
const mapId = opt('map', 'verdant');
// PERF r7: --scene garage measures the GARAGE screen instead of battle. The
// garage is where a player spends most of their session (carousel browsing
// and camo selection) and it was never on the perf gate: the pedestal is staged
// at (-1500,-1500) INSIDE the same THREE.Scene as the 1 km battlefield, so
// every garage frame could be paying the battle world's traversal, LOD update
// and shadow cascades. Garage mode skips startBattle + the drive script and
// certifies the steady-state garage dwell (staged-visual pump drained).
const sceneMode = opt('scene', 'battle');
if (sceneMode !== 'battle' && sceneMode !== 'garage') {
  console.error(`[perf] unknown --scene ${sceneMode} (want battle|garage)`);
  process.exit(2);
}
// PERF r7: attribution pass — after the timed window, re-measure single frames
// with subsets of the scene hidden (battle world off, staged tanks off, ...) so
// draw calls / triangles are ATTRIBUTED to a subsystem instead of guessed.
const wantBreakdown = args.includes('--breakdown');
const { production, earlyWindow, nativeCadence, windowMode, cameraInput } = perfModes(args, sceneMode, entryMode);
if (drawAttribution && sceneMode !== 'battle') throw new Error('--draw-attribution requires --scene battle');
if (schedulerTrace && (sceneMode !== 'battle' || !nativeCadence || profileWindow || drawAttribution)) {
  throw new Error('--scheduler-trace requires native-cadence battle with no other attribution modes');
}
const distPath = resolve(opt('dist', 'dist'));
const sha256 = content => createHash('sha256').update(content).digest('hex');
// Preview consumes exactly this artifact. A checkout hash does not claim that
// this artifact was built from the current (possibly dirty) source snapshot.
const buildIndexHash = production ? sha256(readFileSync(resolve(distPath, 'index.html'))) : null;
const acquisitionHash = sha256([
  readFileSync(new URL('./perfprobe.mjs', import.meta.url)),
  readFileSync(new URL('./phase-environment-receipt.mjs', import.meta.url)),
  readFileSync(new URL('./perfprobe-camera-input.mjs', import.meta.url)),
  readFileSync(new URL('./perfprobe-roster.mjs', import.meta.url)),
  readFileSync(new URL('./perfprobe-profile-window.mjs', import.meta.url)),
  readFileSync(new URL('./perfprobe-draw-attribution.mjs', import.meta.url)),
  readFileSync(new URL('./perfprobe-scheduler-trace.mjs', import.meta.url)),
  readFileSync(new URL('./garage-action-timing.mjs', import.meta.url)),
].join('\n'));
const source = perfSourceReceipt();

// Tracked performance budget (docs/PERFORMANCE.md). Every line is
// evaluated in the report's `budget` block so regressions surface in the
// probe output itself instead of by manual comparison against old JSONs.
// - drawCalls is budgeted on the WORST frame, not the median: firing-burst
//   spikes are deterministic and a AAA perf gate ships peak-frame compliance.
// - frameMs p99 <= 25 ms keeps contention hitches under 2 vsyncs at 60 Hz.
// - triangles median is across ALL passes (3 CSM cascades + main; the GTAO
//   G-buffer prepass no longer exists) — the creep guard for content/prop
//   integration. Hard gate 7 M = the 2026-07-28 content level (6.36 M) +10%;
//   RATCHET TARGET 6 M once cascade shadow-proxy LODs land (see
//   docs/PERFORMANCE.md).
const BUDGET = {
  fpsMedianMin: fpsTarget,
  fpsP5Min: fpsTarget * 0.75,
  frameMsP99Max: 1500 / fpsTarget,
  drawCallsWorstFrameMax: 900,
  // FROZEN 2026-07-28 (perf-owner): the triangle and texture gates were each
  // raised once to "observed +10%" after content rounds — a budget that moves
  // to whatever the last round shipped is not a budget. These two values do
  // not go UP again without a perf-owner sign-off note in docs/perf-*.json;
  // the RATCHET targets below are printed as warning deltas on every run so
  // the remaining creep is visible at review time.
  trianglesMedianMax: 7_000_000,
  loadToReadyMaxMs: 5000,
  // GPU texture creep guard: the scene-material texture estimate DOUBLED in
  // one content round (442 MB -> 806 MB, r2 -> r3; ~30 MB of generated canvas
  // maps per vehicle x a 17-vehicle pool resident at boot). This headless Mac
  // can't observe the consequence, but on 2-4 GB VRAM cards eviction thrash
  // collapses fps entirely. 512 = the ratchet target promised when the gate
  // was first widened; the parked-pool visual eviction (game/state.ts) is what
  // makes it holdable — only fielded vehicles keep generated maps resident.
  sceneTextureMBMax: 512,
  // "Stable heap": gate on min(raw trend, post-GC floor trend) — a leak
  // raises both; GC phase skews one. The GC sawtooth on this app's ~250-400 MB
  // battle heap swings a 20 s start->end trend by roughly +-1.5 MB/s even with
  // zero leak (60 s controls trend NEGATIVE: -0.4 both trees). The 1.0 MB/s
  // line applies only at the 60 s certification window: 40-59 s runs sit in a
  // no-man's land where a single rising GC phase can dominate a thirds-floor
  // comparison (measured: a 45 s run flagged +1.18 MB/s "growth" while both
  // 60 s controls trended NEGATIVE), so anything below 60 s gets 2.0.
  heapGrowthMaxMBperS: seconds >= 60 ? 1.0 : 2.0,
};

// Ratchet targets (NOT gates yet): printed as warning deltas on every run so
// content creep toward the frozen gates is visible per-commit, not at cert
// time. Flipping a ratchet into BUDGET requires the owning module's fix to
// have landed (see docs/PERFORMANCE.md) + a perf-owner sign-off note.
const RATCHET = {
  trianglesMedianMax: 6_000_000, // after cascade shadow-proxy LODs (handoff §4)
};

// Machine-contention guard: perf-trend.jsonl carries six rows measured while
// 4-6 sibling agent sessions ran their own vite+puppeteer probes (load avg
// 9-13 on 18 cores) — a total budget collapse indistinguishable from a real
// regression. Certification REQUIRES a quiet machine: when the AMBIENT
// 1-minute load average (sampled before the probe spins up its own
// vite+chromium, which contribute ~3-5 themselves) exceeds 0.5x the core
// count — or the end-of-run load shows a mid-run spike beyond the probe's own
// footprint — the report is stamped contended, the trend row is flagged, and
// the budget block refuses certification (numbers still print for iteration).
const CORES = os.cpus().length;
const CONTENTION_LOAD_LIMIT = CORES * 0.5;
const PROBE_SELF_LOAD = 5; // measured own footprint headroom for the end check
const load1Start = os.loadavg()[0];
// Mid-run sampling (r7): the start/end checks missed 1-minute-scale load
// BURSTS from sibling agent sessions (2026-07-28 12:17 dsf1 run: start 8.2,
// certified FAIL with p99 40.4 ms — yet slow frames carried IDENTICAL draw
// calls/triangles to fast ones, the signature of external GPU/CPU contention,
// and the same tree certified PASS with p99 16.6 ms in a quiet window).
// Sample the 1-min load every 5 s while the probe runs and apply the SAME
// end-check formula to the true maximum — strictly better sampling, no limit
// change. A contended stamp refuses certification of BOTH outcomes.
let load1Max = load1Start;
const loadSampler = setInterval(() => {
  load1Max = Math.max(load1Max, os.loadavg()[0]);
}, 5000);
// GPU-contention guard (r7): CPU load average CANNOT see a sibling harness
// hammering the shared GPU — measured 2026-07-28: a 60 s run at load1Max 8.9
// (CPU-valid) produced mean fps 153 vs MEDIAN 60 with p99 63 ms, the bimodal
// burst/stall signature of GPU time-slicing, while scene draw calls/triangles
// on slow frames were identical to fast ones. Detect the actual contender:
// any FOREIGN headless-Chromium render process (another agent's
// puppeteer/vite probe or screenshot harness) alive during the run. Ours are
// excluded by walking each candidate's parent chain up to our browser PID.
// Symmetric like the load stamp: a foreign-GPU-contended run certifies
// NEITHER pass nor fail.
function countForeignHeadless(ownBrowserPid) {
  try {
    const rows = execSync('ps -axo pid=,ppid=,pcpu=,command=', { encoding: 'utf8' })
      .split('\n')
      .map((l) => l.match(/^\s*(\d+)\s+(\d+)\s+([\d.]+)\s+(.*)$/))
      .filter(Boolean);
    const ppidOf = new Map(rows.map((m) => [+m[1], +m[2]]));
    let foreign = 0;
    for (const m of rows) {
      const cmd = m[4];
      if (!/Chrome for Testing|--headless/.test(cmd) || !/[Cc]hrom/.test(cmd)) continue;
      // idle corpses (a crashed run's leaked browser at ~0% CPU) are not GPU
      // contenders and must not block certification forever; only count
      // processes actually burning CPU (renderer/GPU helpers of a live run).
      if (+m[3] < 5) continue;
      let pid = +m[1];
      let ours = false;
      for (let hop = 0; hop < 12 && pid; hop++) {
        if (pid === ownBrowserPid || pid === process.pid) { ours = true; break; }
        pid = ppidOf.get(pid) || 0;
      }
      if (!ours) foreign++;
    }
    return foreign;
  } catch (_) {
    return -1; // detection unavailable — never blocks certification by itself
  }
}
// Interactive GPU-contention guard (r5): the foreign-HEADLESS stamp misses
// the third GPU sharer on a dev box — the user's own browser. Measured
// 2026-07-28: three back-to-back valid-stamped 60 s dsf-2 runs on an
// IDENTICAL build swung p99 14.4 -> 16.5 -> 30.3 ms; during the 30.3 run the
// interactive Chrome GPU helper was burning 24 % CPU (video/WebGL), during
// the 14.4 run it idled at <3 %. A window where a foreground app is actively
// feeding the shared GPU can certify NEITHER outcome — sample the summed
// %CPU of every non-headless browser gpu-process during the run and stamp
// the report contended past a threshold comfortably above idle (~0-5 %).
const GPU_CONTENDER_CPU_LIMIT = 15;
function foreignGpuProcessCpu(ownBrowserPid) {
  try {
    const rows = execSync('ps -axo pid=,ppid=,pcpu=,command=', { encoding: 'utf8' })
      .split('\n')
      .map((l) => l.match(/^\s*(\d+)\s+(\d+)\s+([\d.]+)\s+(.*)$/))
      .filter(Boolean);
    const ppidOf = new Map(rows.map((m) => [+m[1], +m[2]]));
    let cpu = 0;
    for (const m of rows) {
      if (!/--type=gpu-process/.test(m[4])) continue;
      let pid = +m[1];
      let ours = false;
      for (let hop = 0; hop < 12 && pid; hop++) {
        if (pid === ownBrowserPid || pid === process.pid) { ours = true; break; }
        pid = ppidOf.get(pid) || 0;
      }
      if (!ours) cpu += +m[3];
    }
    return +cpu.toFixed(1);
  } catch (_) {
    return -1; // detection unavailable — never blocks certification by itself
  }
}

const port = 5900 + Math.floor(Math.random() * 90);
let server;
let browser;
let page;
let foreignSampler;
let cameraAbort;
let cameraJob;
let failed = false;
let report = null;
let rosterProvenance = null;
let windowProfile = null;
let windowProfileError = null;
let windowTiming = null;
let sampledPerf = null;
let profileFinished = false;
async function beginWindowProfile() {
  await page.evaluate(installPerfWindowTiming);
  windowProfile = await startPerfWindowProfile(page, {
    timeoutMs: (seconds + (earlyWindow ? 180 : 30)) * 1000,
    writeProfile: async profile => {
      const path = resolve(`${outFile}.cpuprofile`);
      const bytes = JSON.stringify(profile);
      writeFileSync(path, `${bytes}\n`, { flag: 'wx' });
      return { path, sha256: sha256(`${bytes}\n`), bytes: Buffer.byteLength(`${bytes}\n`) };
    },
  });
}
async function finishWindowProfile(failure = null) {
  if (!windowProfile || profileFinished) return;
  profileFinished = true;
  try { windowTiming = await windowProfile.readPage(() => window.__PERF_WINDOW_TIMING?.finish()); }
  catch (error) { windowProfileError ??= String(error); }
  const receipt = await windowProfile.stop(sampledPerf ? {
    startedAt: sampledPerf.startedAt, endedAt: sampledPerf.endedAt, timeOrigin: sampledPerf.timeOrigin,
    done: sampledPerf.done, environmentStart: sampledPerf.environmentStart, environmentEnd: sampledPerf.environmentEnd,
  } : null, failure ?? windowProfileError);
  if (receipt.status !== 'complete') {
    failed = true;
    windowProfileError ??= receipt.error ?? 'Gameplay profile cleanup failed';
  }
}
try {
// hmr:false (content r4, same fix as tools/screenshot.mjs): concurrent
// sessions editing src/ mid-probe trigger a vite full reload that destroys
// the puppeteer execution context.
server = production
  ? await preview({ root: process.cwd(), logLevel: 'error', build: { outDir: distPath }, preview: { port, strictPort: false } })
  : await createServer({ root: process.cwd(), logLevel: 'error', server: { port, strictPort: false, hmr: false } });
if (!production) await server.listen();
const address = server.httpServer.address();
if (!address || typeof address === 'string') throw new Error('Vite did not expose a listening port');
const url = `http://localhost:${address.port}/?tier=${deviceTier}`;
console.error(`[perf] ${production ? 'production preview' : 'vite dev'} up at ${url}; ${windowMode}; ${nativeCadence ? 'native cadence' : 'unlocked throughput'}`);

const launchArgs = perfBrowserArgs(nativeCadence);
const launchOptions={headless:'new',args:launchArgs};
browser = await launchGuardedBrowser(puppeteer, nativeCadence ? nativeBrowserLaunchOptions(launchOptions) : launchOptions);
const nativeLaunch=nativeCadence ? verifyNativeBrowserLaunch(browser) : null;
const browserVersion = await browser.version();
const ownBrowserPid = browser.process() ? browser.process().pid : -1;
let foreignHeadlessMax = countForeignHeadless(ownBrowserPid);
let foreignGpuCpuMax = foreignGpuProcessCpu(ownBrowserPid);
foreignSampler = setInterval(() => {
  foreignHeadlessMax = Math.max(foreignHeadlessMax, countForeignHeadless(ownBrowserPid));
  foreignGpuCpuMax = Math.max(foreignGpuCpuMax, foreignGpuProcessCpu(ownBrowserPid));
}, 10000);

page = await browser.newPage();
await page.setViewport({ width, height, deviceScaleFactor: dsf });

const consoleErrors = [];
page.on('console', (m) => { if (m.type() === 'error' && !m.text().includes('favicon')) consoleErrors.push(m.text()); });
page.on('pageerror', (e) => consoleErrors.push(String(e)));

await page.evaluateOnNewDocument((tier, desktopPreset, phonePreset, night, rate) => {
  try {
    window.localStorage.setItem('cot.graphics.frameRate.v1', rate);
    if (desktopPreset) window.localStorage.setItem('cot.gfxPreset', desktopPreset);
    if (tier === 'mobile') window.localStorage.setItem('cot.gfxMobilePreset', phonePreset);
    if (night) window.localStorage.setItem('cot.battle.times.v2', JSON.stringify(['night']));
  } catch (_) { /* storage can be blocked in hardened browser contexts */ }
}, deviceTier, forcePreset, mobilePreset, forceNight, frameRate);

  const navigationAttempts = [];
  // PERF r3 (harness parity): one retry on navigation/ready timeout with the
  // screenshot harness's 90 s budget — cold vite transforms under machine
  // load blew the old 30 s goto and killed certification attempts before a
  // single frame was measured (this round's first dsf1 run died exactly
  // there). A retried load resets the page's time origin, so the app-owned
  // BOOT_MS + imports mark still measures the successful load only.
  for (let attempt = 0; ; attempt++) {
    try {
      await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 90000 });
      await waitForBootLoaded(page, { timeout: 90000 });
      navigationAttempts.push({ attempt: attempt + 1, ready: true });
      break;
    } catch (err) {
      navigationAttempts.push({ attempt: attempt + 1, ready: false, error: err.message });
      if (attempt >= 1) throw err;
      console.error(`[perf] load attempt ${attempt + 1} failed (${err.message}) — retrying`);
      consoleErrors.length = 0;
    }
  }
  // Exact navigation-time ready mark. The former 25 ms interval could lose
  // its last callback during a long task and report -1 despite GAME_READY.
  const loadToReadyMs = await page.evaluate(() => {
    const boot = Number(window.__BOOT_MS);
    const imports = Number(window.__BOOT_TIMINGS?.imports);
    return Number.isFinite(boot) && Number.isFinite(imports)
      ? boot + imports
      : performance.now();
  });

  if (sceneMode === 'battle') {
    const available = await page.evaluate(() => Array.from(window.__DEBUG.game.tankById.values(),
      entity => ({ id: entity.id, specId: entity.specId })));
    rosterProvenance = inspectPerfRosterEligibility(rosterRequest, available);
    requirePerfRoster(rosterProvenance.eligibility);
    await page.evaluate(roster => {
      const flags = window.__DEBUG.flags;
      delete flags.forceRoster;
      delete flags.rosterExact;
      if (roster) flags.forceRoster = roster;
    }, forceRoster);
  }

  // Install the maintained read-only checkpoint helper before arming. Early
  // start/end receipts execute at the sample edges, not after a CDP wait.
  await page.evaluate(`window.__PERF_READ_ENVIRONMENT = ${readPhaseEnvironment.toString()}`);
  if (drawAttribution) await page.evaluate(installPerfDrawAttribution);
  if (schedulerTrace) await page.evaluate(installPerfSchedulerTrace);
  if (earlyWindow) {
    if (forcedMsaa !== null) {
      await page.evaluate(samples => window.__DEBUG.post.sceneAA.setSamples(samples), forcedMsaa);
    }
    // Starting before entry includes every early control frame without adding
    // a profiler/IPC wait at control release. Raw lead-in is labeled separately.
    if (profileWindow) await beginWindowProfile();
    await page.evaluate(installPerfSampler, { sampleMs: seconds * 1000, waitForControl: true, profileWindow, drawAttribution, schedulerTrace });
  }

  if (sceneMode === 'battle') {
    // Enter battle with the preflight-validated reference mixed roster by
    // default. This exercises the same loading,
    // vehicle painting, shader warm-up and countdown path as the BATTLE button.
    // --entry sync is a deliberate cold-path diagnostic only.
    if (entryMode === 'player') {
      await page.evaluate(async (map) => {
        const D = window.__DEBUG;
        D.flags.forceFire = true; // fire whenever reloaded after release
        await D.beginBattleEntry('m1a1_abrams_hc', map);
      }, mapId);
    } else {
      await page.evaluate(async (map) => {
        const D = window.__DEBUG;
        await D.startBattle('m1a1_abrams_hc', map);
        D.flags.forceFire = true;
      }, mapId);
    }
    const actualEntry = await page.evaluate(() => ({
      phase: window.__DEBUG.game.phase, preBattleS: window.__DEBUG.game.preBattleS,
      playerSpecId: window.__DEBUG.game.player?.specId ?? null,
      roster: window.__DEBUG.game.tanks.map(entity => ({ id: entity.id, specId: entity.specId, team: entity.team })),
    }));
    requirePerfRoster(recordPerfRosterCheckpoint(rosterProvenance, 'entry', actualEntry));
    if (entryMode === 'player') {
      // Entry has finished its mandatory reveal/warm path, but the ordinary
      // visible countdown still owns control release. Hold W before that edge.
      if (earlyWindow) await page.keyboard.down('KeyW');
      await page.waitForFunction(
        readinessExpression('controlsReleased'),
        { timeout: 120000 },
      );
    }
  } else if (mapId !== 'verdant') {
    // garage on a non-default battlefield: switch the staged world only
    await page.evaluate((map) => window.__DEBUG.switchMap(map), mapId);
  }
  if (!earlyWindow && forcedMsaa !== null) {
    await page.evaluate((samples) => window.__DEBUG.post.sceneAA.setSamples(samples), forcedMsaa);
  }
  if (!earlyWindow) {
  // Legacy sustained protocol, deliberately absent from the early window.
  // small settle so shaders/instances for battle HUD compile
  await new Promise((r) => setTimeout(r, 1500));
  // r2: certify the SUSTAINED battle regime — wait (bounded) for the roster's
  // GLB swap queue to drain before opening the window. The battle-staging
  // design intentionally lands sourced models during the opening flyby
  // (modelLoader idle gate + 6 s grace); starting the measurement mid-landing
  // billed each model's one-time parse/upload retention (~90 MB across 5-7
  // GLB vehicles) to the SUSTAINED heap gate and its upload hitches to the
  // frame tail. Bounded at 20 s so a broken loader can never hang the probe —
  // and the load-to-ready gate above still covers the boot path itself.
  // "Settled" must also be STABLE: __GLB_STATS.started grows as staged loads
  // kick in over the first seconds (measured: 0/2 at battle+1.5 s, 5/5 by
  // t=15 — a bare settled>=started check passes between waves). Require the
  // queue drained AND unchanged for 3 s.
  await page.waitForFunction(
    `(() => {
      const s = window.__GLB_STATS;
      if (!s) return true;
      const key = s.settled + '/' + s.started;
      if (s.settled < s.started) { window.__GLB_STABLE = null; return false; }
      if (!window.__GLB_STABLE || window.__GLB_STABLE.key !== key) {
        window.__GLB_STABLE = { key, at: performance.now() };
        return false;
      }
      return performance.now() - window.__GLB_STABLE.at > 3000;
    })()`,
    { timeout: 30000, polling: 250 },
  ).catch(() => console.error('[perf] GLB queue did not settle within 30 s — window opens anyway'));
  if (sceneMode === 'garage') {
    // The staged-battle visual pump (main.ts pumpStagedVisuals) streams the
    // roster in one-per-idle-slice DURING the garage dwell. Measuring across
    // that pump bills one-time bake cost to the steady-state garage gate, so
    // wait for every staged entity to own a visual (bounded).
    await page.waitForFunction(
      '(() => { const t = window.__DEBUG.game.tanks || []; return t.length > 0 && t.every((e) => !!e.visual); })()',
      { timeout: 30000, polling: 250 },
    ).catch(() => console.error('[perf] staged visuals did not finish within 30 s — window opens anyway'));
    await new Promise((r) => setTimeout(r, 1000));
  }
  }
  // Warmup collection before the measured window (standard bench hygiene, NOT
  // a masking trick): the boot bake creates ~300 MB of one-shot large-object
  // garbage (getImageData buffers of the 2048² vehicle canvases). V8 reclaims
  // large objects only on MAJOR GCs, and because this probe enters battle ~2 s
  // after boot, those majors used to land inside the certification window
  // (tail diagnosis 2026-07-28: 27-30 ms frames clustered t<30 s, flat
  // afterwards; a real player's garage dwell absorbs them long before combat).
  // Sustained-combat allocation behavior is untouched — the heap gate still
  // watches the full 60 s window, and a warmup GC makes its floor baseline
  // STRICTER (starts post-collection, so any battle growth is real).
  const heapPreGc = earlyWindow ? null : await page.evaluate(readPerfHeapSnapshot, true);
  const heapRetainedStart = heapPreGc?.bytes ?? null;

  // Default drive: hold W and alternate A/D steering, with forceFire unchanged.
  // Only --camera-input adds real mouse pulses; default runs send no camera input.
  // Garage mode has no drive script — the garage screen IS a hold pose; the
  // whole point is to measure what an idle garage dwell costs.
  let steerTimer = Promise.resolve();
  if (sceneMode === 'battle') {
    await page.keyboard.down('KeyW');
    steerTimer = (async () => {
      const keys = ['KeyA', 'KeyD'];
      for (let i = 0; i < Math.floor(seconds / 2); i++) {
        const k = keys[i % 2];
        // A page that dies mid-window (Chromium killed under host load,
        // "Session closed" from the CDP keyboard) rejects these calls. This
        // promise is only awaited AFTER the sampler wait below — and when the
        // page dies, the sampler wait throws FIRST, so an escaped rejection
        // here was an unhandled rejection that crashed node before the
        // finally could close the browser/server and release the shots lock
        // (observed 2026-08-01 under load ~300). A dead page just ends the
        // drive script; the sampler wait is what fails the run through the
        // normal [perf] FAILED path.
        try {
          await page.keyboard.down(k);
          await new Promise((r) => setTimeout(r, 800));
          await page.keyboard.up(k);
        } catch (_) {
          return;
        }
        await new Promise((r) => setTimeout(r, 1200));
      }
    })().catch(() => { /* belt-and-braces: never let a steer rejection escape */ });
  }

  // In-page sampler: rAF deltas + per-frame renderer.info + heap once/second.
  if (!earlyWindow) {
    if (profileWindow) await beginWindowProfile();
    await page.evaluate(installPerfSampler, { sampleMs: seconds * 1000, waitForControl: false, profileWindow, drawAttribution, schedulerTrace });
  }

  // Opt-in observation starts only AFTER the timed sampler is armed/running.
  // It must never add settling, collection, or input overrides before early control.
  if (cameraInput) {
    cameraAbort = new AbortController();
    cameraJob = runCameraInputWindow(page, { sampleMs: seconds * 1000, signal: cameraAbort.signal })
      .catch(error => ({ requested: true, status: 'failed', coveragePass: false, errors: [String(error)] }));
  }

  await page.waitForFunction('window.__PERF && window.__PERF.done === true', { timeout: (seconds + 30) * 1000 });
  // Copy and validate the sampler's already-recorded edges immediately. A
  // subsequent keyboard, heap, GPU inventory or diagnostic failure must not
  // erase the actual workload which produced these frames.
  const perf = await page.evaluate(() => window.__PERF);
  sampledPerf = perf;
  const submissionAdmission = inspectPerfSubmissionWindow(perf, {
    scene: sceneMode, sampleMs: seconds * 1000, frameMsP99Max: BUDGET.frameMsP99Max,
  });
  if (!submissionAdmission.pass) failed = true;
  if (drawAttribution && !perf.drawAttribution?.pass) failed = true;
  if (schedulerTrace && !perf.schedulerTrace?.pass) failed = true;
  recordPerfRosterEdges(rosterProvenance, perf);
  if (rosterProvenance && !rosterProvenance.pass) failed = true;
  if (profileWindow) await finishWindowProfile();
  if (sceneMode === 'battle') await page.keyboard.up('KeyW');
  await steerTimer;
  const cameraInputReport = cameraJob ? await cameraJob : null;
  if (cameraInputReport && !cameraInputReport.coveragePass) {
    // This is an explicit opt-in evidence failure, not a changed FPS budget.
    // Keep all frame and input rows even when lock/input support is unavailable.
    failed = true;
    console.error(`[perf] camera input ${cameraInputReport.status}: ${cameraInputReport.reason || 'incomplete response coverage'}`);
  }

  // RETAINED-SET heap measure (performance_budget r2): force a full major GC
  // at both window boundaries and difference the true retained set. The
  // existing raw/floor trends stay (trend continuity + they need no --expose-gc
  // outside this probe), but both are MAJOR-GC-PHASE estimators: V8 sizes its
  // old-gen allocation budget as a multiple of the live heap, so after the
  // content expansion grew the live battle heap ~+140 MB (5-7 parsed GLB
  // vehicles), a 60 s window often contains NO major GC and the "floor"
  // metric reads the accumulation of perfectly collectable garbage as growth.
  // Measured on HEAD (2026-07-28, 65 s diag): sawtooth floor climbed ~1.3
  // MB/s all window, then a single natural major at t=64 dropped 552 -> 430 MB
  // — back to the post-boot baseline; the identical build measured
  // floorGrowth 1.49-1.99 across probe runs. A REAL leak still fails this
  // metric — leaked objects survive the forced majors by definition — so the
  // 1.0 MB/s gate value is unchanged; it now gates a phase-noise-free number.
  const heapPostGc = await page.evaluate(readPerfHeapSnapshot, true);
  const heapRetainedEnd = heapPostGc.bytes;
  // Early mode has no post-GC starting baseline. Never label a raw-to-post-GC
  // difference as retained growth; the unchanged gate uses its raw/floor fallback.
  const heapRetainedMBs = (heapRetainedStart > 0 && heapRetainedEnd > 0)
    ? ((heapRetainedEnd - heapRetainedStart) / seconds) / 1048576
    : null;

  // GPU texture memory estimate: walk scene materials + render targets.
  const texEstimate = await page.evaluate(() => {
    const D = window.__DEBUG;
    const seen = new Set();
    let bytes = 0;
    function addTex(t) {
      if (!t || seen.has(t.uuid)) return;
      seen.add(t.uuid);
      const img = t.image;
      let w = 0; let h = 0;
      if (img) { w = img.width || 0; h = img.height || 0; }
      else if (t.isDataTexture && t.source && t.source.data) {
        w = t.source.data.width || 0; h = t.source.data.height || 0;
      }
      if (!w || !h) return;
      const bpp = 4;
      const mip = t.generateMipmaps ? 1.3333 : 1;
      bytes += w * h * bpp * mip * (t.isCubeTexture ? 6 : 1);
    }
    D.scene.traverse((o) => {
      const mats = Array.isArray(o.material) ? o.material : (o.material ? [o.material] : []);
      for (const m of mats) {
        for (const k of Object.keys(m)) {
          const v = m[k];
          if (v && v.isTexture) addTex(v);
        }
      }
    });
    if (D.scene.environment) addTex(D.scene.environment);
    if (D.scene.background && D.scene.background.isTexture) addTex(D.scene.background);
    // shadow maps + post targets
    let rtBytes = 0;
    D.scene.traverse((o) => {
      if (o.isLight && o.shadow && o.shadow.map) {
        rtBytes += o.shadow.map.width * o.shadow.map.height * 4;
      }
    });
    return { textureBytes: Math.round(bytes), shadowRtBytes: rtBytes, uniqueTextures: seen.size };
  });

  // PERF r7 ATTRIBUTION: measure single-config frames with subsets of the scene
  // hidden so draw calls / triangles / frame ms are attributed to a subsystem.
  // Runs AFTER the timed window so it cannot perturb the certified numbers, and
  // restores every flag it touched.
  let breakdown = null;
  if (wantBreakdown) {
    breakdown = await page.evaluate(async (frames) => {
      const D = window.__DEBUG;
      const R = D.renderer;
      const world = D.world;
      const kids = world.group.children;
      const named = (frag) => kids.find((c) => (c.name || '').toLowerCase().includes(frag));
      const terrain = named('terrain') || kids[0];
      const veg = named('veget') || kids[1];
      const props = named('prop') || kids[2];
      // The live roster may be swapped after staging and parked pool entries
      // are still scene children. Attribute every procedural tank root that
      // can render, rather than only the current game.tanks array.
      const tankRoots = D.scene.children.filter((o) => (o.name || '').startsWith('tank_'));
      const renderedPrimitiveCount = (object) => {
        if (object.isBatchedMesh && object._multiDrawCounts) {
          let count = 0;
          for (let i = 0; i < object._multiDrawCount; i++) {
            count += Math.abs(object._multiDrawCounts[i] || 0);
          }
          return count;
        }
        const positionCount = object.geometry?.getAttribute?.('position')?.count || 0;
        const baseCount = object.geometry?.index?.count || positionCount;
        return baseCount * (object.isInstancedMesh ? Math.max(0, object.count || 0) : 1);
      };
      const effectivelyVisible = (object, root) => {
        for (let node = object; node; node = node.parent) {
          if (node.visible === false) return false;
          if (node === root) return true;
        }
        return false;
      };
      const worldInventory = [];
      world.group.traverse((object) => {
        if (!(object.isMesh || object.isPoints || object.isLine) || !object.geometry ||
            !effectivelyVisible(object, world.group)) return;
        let subsystem = object;
        while (subsystem.parent && subsystem.parent !== world.group) subsystem = subsystem.parent;
        const primitives = renderedPrimitiveCount(object);
        worldInventory.push({
          name: object.name || '(unnamed)',
          path: `${subsystem.name || subsystem.type}/${object.name || object.type}`,
          type: object.type,
          subsystem: subsystem.name || subsystem.type,
          instances: object.isInstancedMesh ? object.count : 1,
          triangles: object.isMesh ? Math.floor(primitives / 3) : 0,
          points: object.isPoints ? primitives : 0,
          lines: object.isLine ? Math.floor(primitives / 2) : 0,
          castShadow: !!object.castShadow,
        });
      });
      worldInventory.sort((a, b) => b.triangles - a.triangles || b.points - a.points);
      const worldBySubsystem = Object.values(worldInventory.reduce((groups, entry) => {
        const group = groups[entry.subsystem] ||= {
          subsystem: entry.subsystem,
          objects: 0,
          instances: 0,
          triangles: 0,
          points: 0,
          lines: 0,
          shadowTriangles: 0,
        };
        group.objects += 1;
        group.instances += entry.instances;
        group.triangles += entry.triangles;
        group.points += entry.points;
        group.lines += entry.lines;
        if (entry.castShadow) group.shadowTriangles += entry.triangles;
        return groups;
      }, {})).sort((a, b) => b.triangles - a.triangles || b.points - a.points);
      const tankInventory = tankRoots.map((root) => {
        let meshes = 0;
        let visibleMeshes = 0;
        let shadowCasters = 0;
        let visibleTriangles = 0;
        const mergeGroups = new Map();
        root.traverse((object) => {
          if (!object.isMesh && !object.isInstancedMesh) return;
          meshes++;
          let shown = object.visible !== false;
          for (let parent = object.parent; shown && parent; parent = parent.parent) {
            if (parent.visible === false) shown = false;
            if (parent === root) break;
          }
          if (!shown || root.visible === false || !root.parent) return;
          visibleMeshes++;
          if (object.castShadow) shadowCasters++;
          visibleTriangles += Math.floor(renderedPrimitiveCount(object) / 3);
          if (object.isMesh && !object.isInstancedMesh && !object.children.length
              && !Array.isArray(object.material)) {
            const attrs = Object.entries(object.geometry?.attributes || {})
              .map(([name, attr]) => `${name}:${attr.itemSize}:${attr.normalized ? 1 : 0}`)
              .sort().join(',');
            const key = `${object.parent?.uuid}|${object.material?.uuid}|${attrs}`;
            const group = mergeGroups.get(key) || {
              parent: object.parent?.name || '(unnamed parent)',
              names: [],
            };
            group.names.push(object.name || '(anonymous)');
            mergeGroups.set(key, group);
          }
        });
        return {
          name: root.name,
          visible: root.visible !== false && !!root.parent,
          distanceM: Number(root.position.distanceTo(D.camera.position).toFixed(1)),
          meshes,
          visibleMeshes,
          shadowCasters,
          visibleTriangles,
          battleDetailGroups: root.userData.battleDetailGroupCount || 0,
          battleDetailObjects: root.userData.battleDetailObjectCount || 0,
          mergeCandidates: [...mergeGroups.values()]
            .filter((group) => group.names.length > 1)
            .sort((a, b) => b.names.length - a.names.length),
        };
      });
      const state = [];
      const save = (o) => { if (o) state.push([o, o.visible]); };
      const nextFrame = () => new Promise((r) => requestAnimationFrame(r));

      async function sample(label) {
        R.info.autoReset = false;
        // let the toggles settle (LOD/wind updates react to visibility)
        for (let i = 0; i < 3; i++) await nextFrame();
        const calls = []; const tris = []; const points = []; const lines = []; const ms = [];
        let last = performance.now();
        for (let i = 0; i < frames; i++) {
          R.info.reset();
          await nextFrame();
          const now = performance.now();
          calls.push(R.info.render.calls);
          tris.push(R.info.render.triangles);
          points.push(R.info.render.points);
          lines.push(R.info.render.lines);
          ms.push(now - last);
          last = now;
        }
        R.info.autoReset = true;
        const med = (a) => a.slice().sort((x, y) => x - y)[Math.floor(a.length / 2)];
        return {
          label,
          calls: med(calls),
          triangles: med(tris),
          points: med(points),
          lines: med(lines),
          frameMs: +med(ms).toFixed(2),
        };
      }

      const out = [];
      out.push(await sample('full'));

      // battle world off (terrain + vegetation + props, the whole 1 km map)
      save(world.group); world.group.visible = false;
      out.push(await sample('noBattleWorld'));
      world.group.visible = true;

      // all battle/parked procedural tanks off
      // Detach instead of toggling visibility: the live spotting/presentation
      // update legitimately calls visual.setVisible() every frame and would
      // otherwise undo the probe between samples.
      const tankParents = tankRoots.map((r) => r.parent);
      tankRoots.forEach((r) => r.removeFromParent());
      out.push(await sample('noTanks'));
      tankRoots.forEach((r, i) => tankParents[i]?.add(r));

      // world AND tanks off = what the garage screen alone costs
      world.group.visible = false;
      tankRoots.forEach((r) => r.removeFromParent());
      out.push(await sample('garageOnly'));
      world.group.visible = true;
      tankRoots.forEach((r, i) => tankParents[i]?.add(r));

      // sub-attribution inside the world group
      for (const [label, obj] of [['noVegetation', veg], ['noProps', props], ['noTerrain', terrain]]) {
        if (!obj) continue;
        const prev = obj.visible;
        obj.visible = false;
        out.push(await sample(label));
        obj.visible = prev;
      }

      // shadow-pass cost: disabling shadowMap skips every CSM cascade render
      const shadowPrev = R.shadowMap.enabled;
      R.shadowMap.enabled = false;
      out.push(await sample('noShadows'));
      R.shadowMap.enabled = shadowPrev;

      for (const [o, v] of state) o.visible = v;
      await nextFrame();
      return {
        phase: D.game.phase,
        frames,
        tanks: tankInventory,
        worldBySubsystem,
        worldTopGeometry: worldInventory.slice(0, 80),
        samples: out,
      };
    }, 30);
  }

  const sourceEnd = perfSourceReceipt();
  if (production && sha256(readFileSync(resolve(distPath, 'index.html'))) !== buildIndexHash) {
    throw new Error('Production build changed during the performance probe');
  }
  const adaptive = await page.evaluate(() => {
    const canvas = window.__DEBUG.renderer.domElement;
    const quality = window.__DEBUG.telemetry().quality;
    return {
      ...quality,
      renderScale: Number(canvas.dataset.renderScale || 0),
      frameEmaMs: Number(canvas.dataset.frameEmaMs || 0),
      frameBudgetMs: Number(canvas.dataset.dynBudgetMs || 0),
      measuredFps: Number(canvas.dataset.fps || 0),
      fpsBaseline: Number(canvas.dataset.fpsBaseline || 0),
    };
  });
  if (dumpFile) {
    writeFileSync(resolve(dumpFile), JSON.stringify({
      schemaVersion: 3,
      protocol: perf.protocol,
      windowMode,
      production,
      distPath: production ? distPath : null,
      nativeCadence,
      cameraInput: cameraInputReport,
      buildIndexHash,
      acquisitionHash,
      browserVersion,
      nativeLaunch,
      startedAt: perf.startedAt,
      timeOrigin: perf.timeOrigin,
      times: perf.times,
      deltas: perf.deltas,
      calls: perf.calls,
      tris: perf.tris,
      points: perf.points,
      lines: perf.lines,
      shadowMasks: perf.shadowMasks,
      nativeCallbacks: perf.nativeCallbacks,
      schedulerTrace: perf.schedulerTrace ?? null,
      lastSubmissionAt: perf.lastSubmissionAt,
      trailingNoSubmissionMs: perf.trailingNoSubmissionMs,
      submissionAdmission,
      environment: { start: perf.environmentStart, end: perf.environmentEnd },
      rosterProvenance,
    }));
    console.error(`[perf] raw frame series dumped to ${dumpFile}`);
  }
  const deltas = perf.deltas.slice().sort((a, b) => a - b);
  const fpsList = perf.deltas.map((d) => 1000 / d).sort((a, b) => a - b);
  // Empty submission windows keep explicit null JSON metrics and an admission
  // failure, rather than throwing before their structured failure is written.
  const q = (arr, p) => arr.length ? arr[Math.min(arr.length - 1, Math.floor(arr.length * p))] : NaN;
  const heap = perf.heap;
  const heapGrowthMBs = heap.length > 2
    ? ((heap[heap.length - 1] - heap[0]) / (heap.length - 1)) / (1024 * 1024)
    : 0;
  // Leak detector robust to GC phase: raw start->end growth over a 20 s window
  // swings roughly -4..+2.5 MB/s depending on where the last major GC fell
  // (measured across seven otherwise-identical runs; a 60 s run trends -0.4).
  // The post-GC FLOOR is what a leak actually raises, so compare the minimum
  // of the first third of samples against the minimum of the last third.
  let heapFloorGrowthMBs = 0;
  if (heap.length >= 6) {
    const third = Math.floor(heap.length / 3);
    const lo = Math.min(...heap.slice(0, third));
    const hi = Math.min(...heap.slice(-third));
    heapFloorGrowthMBs = ((hi - lo) / (heap.length - third)) / (1024 * 1024);
  }
  const shadowWork = Object.entries(perf.shadowMasks.reduce((groups, mask, index) => {
    const key = String(mask | 0);
    const group = groups[key] || (groups[key] = { calls: [], deltas: [] });
    group.calls.push(perf.calls[index]);
    group.deltas.push(perf.deltas[index]);
    return groups;
  }, {})).map(([mask, group]) => {
    const calls = group.calls.slice().sort((a, b) => a - b);
    const frameMs = group.deltas.slice().sort((a, b) => a - b);
    return {
      mask: +mask,
      frames: group.calls.length,
      drawCallsMedian: q(calls, 0.5),
      drawCallsMax: calls[calls.length - 1],
      frameMsP99: +q(frameMs, 0.99).toFixed(2),
    };
  }).sort((a, b) => a.mask - b.mask);

  report = {
    schemaVersion: 3,
    date: new Date().toISOString(),
    production,
    distPath: production ? distPath : null,
    windowMode,
    measurementMode: schedulerTrace ? 'scheduler-trace-only' : drawAttribution ? 'draw-attribution-only' : profileWindow ? 'cpu-profile-attribution-only' : 'unprofiled-performance',
    schedulerTrace: perf.schedulerTrace ?? null,
    drawAttribution: perf.drawAttribution ?? null,
    cadence: nativeCadence ? 'native-requested' : 'unlocked-throughputput',
    buildIndexHash,
    acquisitionHash,
    source: {
      ...source, end: sourceEnd, unchanged: source.sourceHash === sourceEnd.sourceHash,
      buildAssociation: production ? 'checkout observed separately; build source not inferred' : 'Vite serves this checkout',
    },
    browser: { version: browserVersion, nativeLaunch, executable: puppeteer.executablePath(), args: launchArgs, pid: ownBrowserPid },
    acquisition: {
      protocol: perf.protocol,
      url,
      navigationAttempts,
      windowMode,
      startCondition: earlyWindow ? 'first RAF observing battle && preBattleS<=0' : 'after legacy settle and pre-GC',
      armedAt: perf.armedAt,
      startedAt: perf.startedAt,
      endedAt: perf.endedAt,
      observedWindowMs: perf.endedAt - perf.startedAt,
      timeOrigin: perf.timeOrigin,
      preWindowForcedGC: heapPreGc?.forcedGC ?? false,
      drive: sceneMode === 'battle' ? 'hold W; alternating A/D steering; forceFire' : 'none',
      cameraInput: cameraInput ? CAMERA_INPUT_PROTOCOL : 'none',
      frameMetric: 'RAF-observed positive renderer submissions; includes intervening skipped callbacks; not GPU/display duration',
      firstIntervalAnchor: 'first in-window callback; preceding render counters discarded',
      nativeCallbackCount: perf.nativeCallbacks.deltas.length,
      skippedCallbackCount: perf.nativeCallbacks.skipped,
      lastSubmissionAt: perf.lastSubmissionAt,
      trailingNoSubmissionMs: perf.trailingNoSubmissionMs,
      submissionAdmission,
    },
    environment: { start: perf.environmentStart, end: perf.environmentEnd },
    cameraInput: cameraInputReport,
    ...(forcePreset ? { forcedPreset: forcePreset } : {}),
    ...(forcedMsaa !== null ? { forcedMsaa } : {}),
    deviceTier,
    ...(deviceTier === 'mobile' ? { mobilePreset } : {}),
    fpsTarget,
    frameRate,
    entry: sceneMode === 'battle' ? entryMode : null,
    scene: sceneMode,
    map: mapId,
    roster: sceneMode === 'battle' ? rosterRequest.label : 'not-applicable',
    rosterProvenance,
    viewport: { width, height, deviceScaleFactor: dsf },
    sampleSeconds: seconds,
    frames: perf.deltas.length,
    loadToReadyMs: Math.round(loadToReadyMs),
    fps: {
      median: +q(fpsList, 0.5).toFixed(1),
      p5: +q(fpsList, 0.05).toFixed(1),
      p1: +q(fpsList, 0.01).toFixed(1),
      mean: +(fpsList.reduce((a, b) => a + b, 0) / fpsList.length).toFixed(1),
    },
    frameMs: { median: +q(deltas, 0.5).toFixed(2), p95: +q(deltas, 0.95).toFixed(2), p99: +q(deltas, 0.99).toFixed(2) },
    drawCalls: {
      median: q(perf.calls.slice().sort((a, b) => a - b), 0.5),
      max: Math.max(...perf.calls),
    },
    shadowWork,
    triangles: {
      median: q(perf.tris.slice().sort((a, b) => a - b), 0.5),
      max: Math.max(...perf.tris),
    },
    points: {
      median: q(perf.points.slice().sort((a, b) => a - b), 0.5),
      max: Math.max(...perf.points),
    },
    lines: {
      median: q(perf.lines.slice().sort((a, b) => a - b), 0.5),
      max: Math.max(...perf.lines),
    },
    adaptive,
    rendererInfo: perf.info || null,
    heap: {
      startMB: +(heap[0] / 1048576).toFixed(1),
      endMB: +(heap[heap.length - 1] / 1048576).toFixed(1),
      growthMBperS: +heapGrowthMBs.toFixed(2),
      floorGrowthMBperS: +heapFloorGrowthMBs.toFixed(2),
      // forced-major-GC retained-set delta across the window (see comment at
      // the measurement site) — null when --expose-gc/memory API unavailable
      retainedStartMB: heapRetainedStart > 0 ? +(heapRetainedStart / 1048576).toFixed(1) : null,
      retainedEndMB: heapRetainedEnd > 0 ? +(heapRetainedEnd / 1048576).toFixed(1) : null,
      retainedGrowthMBperS: heapRetainedMBs === null ? null : +heapRetainedMBs.toFixed(2),
      preWindowForcedGC: heapPreGc?.forcedGC ?? false,
      postWindowGc: {
        forcedGC: heapPostGc.forcedGC,
        heapMB: heapRetainedEnd > 0 ? +(heapRetainedEnd / 1048576).toFixed(1) : null,
      },
      gateMetric: heapRetainedMBs === null ? 'min(raw,floor)' : 'retained-growth',
    },
    gpuTextureEstimate: {
      sceneTextureMB: +(texEstimate.textureBytes / 1048576).toFixed(1),
      shadowRtMB: +(texEstimate.shadowRtBytes / 1048576).toFixed(1),
      uniqueTextures: texEstimate.uniqueTextures,
    },
    ...(breakdown ? { breakdown } : {}),
    consoleErrors: consoleErrors.slice(0, 10),
  };
  if (breakdown) {
    const base = breakdown.samples[0];
    console.error(`[perf] attribution (${breakdown.phase}) baseline calls=${base.calls} tris=${base.triangles} frameMs=${base.frameMs}`);
    for (const s of breakdown.samples.slice(1)) {
      console.error(`[perf]   ${s.label.padEnd(15)} calls ${String(s.calls).padStart(5)} (${s.calls - base.calls}) tris ${String(s.triangles).padStart(9)} (${s.triangles - base.triangles}) frameMs ${String(s.frameMs).padStart(6)} (${(s.frameMs - base.frameMs).toFixed(2)})`);
    }
  }
  // Machine contention stamp (see CONTENTION_LOAD_LIMIT above).
  const load1End = os.loadavg()[0];
  clearInterval(loadSampler);
  clearInterval(foreignSampler);
  load1Max = Math.max(load1Max, load1End);
  foreignHeadlessMax = Math.max(foreignHeadlessMax, countForeignHeadless(ownBrowserPid));
  foreignGpuCpuMax = Math.max(foreignGpuCpuMax, foreignGpuProcessCpu(ownBrowserPid));
  const contended = load1Start > CONTENTION_LOAD_LIMIT
    || load1Max > CONTENTION_LOAD_LIMIT + PROBE_SELF_LOAD
    || foreignHeadlessMax > 0
    || foreignGpuCpuMax > GPU_CONTENDER_CPU_LIMIT;
  report.machine = {
    cores: CORES,
    load1Start: +load1Start.toFixed(2),
    load1End: +load1End.toFixed(2),
    load1Max: +load1Max.toFixed(2),
    // foreign headless-Chromium render processes seen during the run (another
    // agent's probe/harness sharing this GPU); -1 = detection unavailable
    foreignHeadlessMax,
    // summed %CPU of non-headless browser gpu-processes (the user's own
    // browser actively using the shared GPU); -1 = detection unavailable
    foreignGpuCpuMax,
    contended,
  };
  // Budget evaluation (see BUDGET above) — machine-checkable pass/fail lines.
  const lines = {
    submissionAdmission: {
      limit: 'usable battle submission window; terminal interval <= existing frameMsP99Max',
      actual: submissionAdmission.pass ? 'admitted' : submissionAdmission.reasons.join('; '),
      pass: submissionAdmission.pass,
    },
    fpsMedian: { limit: `>=${BUDGET.fpsMedianMin}`, actual: report.fps.median, pass: report.fps.median >= BUDGET.fpsMedianMin },
    fpsP5: { limit: `>=${BUDGET.fpsP5Min}`, actual: report.fps.p5, pass: report.fps.p5 >= BUDGET.fpsP5Min },
    frameMsP99: { limit: `<=${BUDGET.frameMsP99Max}`, actual: report.frameMs.p99, pass: report.frameMs.p99 <= BUDGET.frameMsP99Max },
    drawCallsWorstFrame: { limit: `<=${BUDGET.drawCallsWorstFrameMax}`, actual: report.drawCalls.max, pass: report.drawCalls.max <= BUDGET.drawCallsWorstFrameMax },
    trianglesMedian: { limit: `<=${BUDGET.trianglesMedianMax}`, actual: report.triangles.median, pass: report.triangles.median <= BUDGET.trianglesMedianMax },
    loadToReady: { limit: `<${BUDGET.loadToReadyMaxMs}`, actual: report.loadToReadyMs, pass: report.loadToReadyMs < BUDGET.loadToReadyMaxMs },
    sceneTextureMB: {
      limit: `<=${BUDGET.sceneTextureMBMax} (frozen; holdable via parked-pool visual eviction)`,
      actual: report.gpuTextureEstimate.sceneTextureMB,
      pass: report.gpuTextureEstimate.sceneTextureMB <= BUDGET.sceneTextureMBMax,
    },
    // Stable heap: a real leak raises BOTH the raw start->end trend AND the
    // post-GC floor trend; GC-cycle phase in a 20 s window skews one or the
    // other (raw measured -4.6..+2.5 MB/s across identical no-leak runs, and
    // a 60 s control trends -0.4). Gate on the smaller of the two.
    // r2: prefer the forced-GC retained-set delta when available (this probe
    // always launches with --expose-gc) — it is the phase-noise-free form of
    // exactly what this gate documents ("a leak raises the post-GC floor");
    // raw/floor trends remain in report.heap for continuity. Gate UNCHANGED.
    heapStableMBperS: {
      limit: `<=${BUDGET.heapGrowthMaxMBperS}`,
      actual: report.heap.retainedGrowthMBperS !== null
        ? report.heap.retainedGrowthMBperS
        : Math.min(report.heap.growthMBperS, report.heap.floorGrowthMBperS),
      pass: (report.heap.retainedGrowthMBperS !== null
        ? report.heap.retainedGrowthMBperS
        : Math.min(report.heap.growthMBperS, report.heap.floorGrowthMBperS)) <= BUDGET.heapGrowthMaxMBperS,
    },
    consoleErrors: { limit: '=0', actual: consoleErrors.length, pass: consoleErrors.length === 0 },
  };
  if (rosterProvenance) lines.rosterProvenance = {
    limit: 'battle/released sample edges; eligible full 7:7 roster; exact pinned or stable seeded identities/teams',
    actual: rosterProvenance.pass ? 'matched' : 'mismatch', pass: rosterProvenance.pass,
  };
  if (drawAttribution) lines.drawAttribution = {
    limit: 'complete per-submission accounting without truncation or observer errors',
    actual: perf.drawAttribution?.pass ? 'reconciled' : 'incomplete',
    pass: perf.drawAttribution?.pass === true,
  };
  if (schedulerTrace) lines.schedulerTrace = {
    limit: 'complete actual scheduler decisions, sampler ordering and owned cleanup; no drops/errors',
    actual: perf.schedulerTrace?.pass ? 'complete' : 'incomplete', pass: perf.schedulerTrace?.pass === true,
  };
  report.budget = { pass: Object.values(lines).every((l) => l.pass), ...lines };
  // Certification validity: a contended machine cannot certify EITHER outcome.
  report.budget.certification = contended
    ? `REFUSED — machine contended (load1 ${report.machine.load1Start}->${report.machine.load1End}, mid-run max ${report.machine.load1Max}, foreign headless-GPU procs ${foreignHeadlessMax}, interactive-browser GPU cpu ${foreignGpuCpuMax}% (limit ${GPU_CONTENDER_CPU_LIMIT}), on ${CORES} cores, load limit ${CONTENTION_LOAD_LIMIT}); re-run quiet`
    : (report.budget.pass ? 'PASS' : 'FAIL');
  if (!submissionAdmission.pass) {
    report.budget.certification = `REFUSED — unusable submission window: ${submissionAdmission.reasons.join('; ')}; ${report.budget.certification}`;
  }
  if (profileWindow) {
    report.budget.certification = `REFUSED — CPU-profile diagnostic overhead; ${report.budget.certification}`;
  }
  if (drawAttribution) {
    report.budget.certification = `REFUSED — draw-attribution diagnostic overhead; ${report.budget.certification}`;
  }
  if (schedulerTrace) report.budget.certification = `REFUSED — scheduler-trace diagnostic overhead; ${report.budget.certification}`;
  if (contended) {
    console.error(`[perf] CONTENDED MACHINE: load1 ${report.machine.load1Start} -> ${report.machine.load1End} (mid-run max ${report.machine.load1Max}), foreign headless-GPU procs ${foreignHeadlessMax}, on ${CORES} cores (load limit ${CONTENTION_LOAD_LIMIT}). Numbers are for iteration only — certification refused.`);
  }
  if (!report.budget.pass) {
    failed = true;
    const failedLines = Object.entries(lines).filter(([, l]) => l && l.pass === false).map(([k, l]) => `${k}=${l.actual} (want ${l.limit})`);
    console.error(`[perf] BUDGET FAIL: ${failedLines.join(', ')}`);
  }
  // Ratchet warnings (frozen-gate creep visibility — see RATCHET above).
  report.ratchet = {
    trianglesMedian: { target: RATCHET.trianglesMedianMax, actual: report.triangles.median, met: report.triangles.median <= RATCHET.trianglesMedianMax },
  };
  for (const [k, r] of Object.entries(report.ratchet)) {
    if (!r.met) console.error(`[perf] RATCHET WARN: ${k}=${r.actual} still above the ${r.target} ratchet target (gate frozen — do not raise)`);
  }
  // Local trend line: the load-to-ready and
  // texture-footprint regressions crept in ~15% per round without tripping any
  // gate — a series makes the creep visible at review time, not at cert time.
  if (!noTrend && !profileWindow && !drawAttribution && !schedulerTrace) {
    try {
      mkdirSync(resolve('.qa-dev/reports'), { recursive: true });
      appendFileSync(resolve('.qa-dev/reports/perf-trend.jsonl'), `${JSON.stringify({
        date: report.date,
        dsf,
        seconds,
        windowMode,
        production,
        distPath: report.distPath,
        cadence: report.cadence,
        cameraInput,
        cameraInputStatus: report.cameraInput?.status ?? 'not-requested',
        buildIndexHash,
        acquisitionHash,
        acquisitionProtocol: report.acquisition.protocol,
        rosterProvenance,
        // PERF r7: garage rows must never read as battle regressions
        ...(sceneMode !== 'battle' ? { scene: sceneMode } : {}),
        loadToReadyMs: report.loadToReadyMs,
        fpsMedian: report.fps.median,
        fpsP5: report.fps.p5,
        frameMsP99: report.frameMs.p99,
        drawCallsMax: report.drawCalls.max,
        trianglesMedian: report.triangles.median,
        sceneTextureMB: report.gpuTextureEstimate.sceneTextureMB,
        heapFloorMBperS: report.heap.floorGrowthMBperS,
        heapRetainedMBperS: report.heap.retainedGrowthMBperS,
        budgetPass: report.budget.pass,
        ...(forcePreset ? { preset: forcePreset } : {}),
        ...(deviceTier !== 'desktop' ? { deviceTier, mobilePreset } : {}),
        ...(fpsTarget !== 60 ? { fpsTarget } : {}),
        ...(mapId !== 'verdant' ? { map: mapId } : {}),
        // contaminated rows must never read as regressions (see machine stamp)
        ...(contended ? { note: trendNote ? `contended; ${trendNote}` : 'contended', load1: report.machine.load1End, cores: CORES } : (trendNote ? { note: trendNote } : {})),
      })}\n`);
    } catch (err) {
      console.error(`[perf] trend append skipped: ${err.message}`);
    }
  }
} catch (err) {
  failed = true;
  if (profileWindow) windowProfileError ??= String(err);
  console.error(`[perf] FAILED: ${err.message}`);
  await preservePerfRosterFailure(rosterProvenance, () => page.evaluate(() => ({
    environmentStart: window.__PERF?.environmentStart,
    environmentEnd: window.__PERF?.environmentEnd,
  })));
  if ((rosterProvenance || profileWindow || schedulerTrace) && !report) report = {
    schemaVersion: 3, date: new Date().toISOString(), production,
    distPath: production ? distPath : null,
    buildIndexHash, acquisitionHash, source, windowMode, rosterProvenance,
    acquisition: { protocol: 'perfprobe-submission-v3' },
    failure: err.message,
    budget: { pass: false, certification: 'REFUSED — incomplete acquisition; see failure and roster provenance' },
  };
} finally {
  cameraAbort?.abort();
  if (schedulerTrace && page && !page.isClosed()) {
    try {
      const evidence = await page.evaluate(() => window.__PERF_SCHEDULER_TRACE?.finish());
      if (report) { report.schedulerTrace = evidence; report.measurementMode = 'scheduler-trace-only'; }
      if (!evidence?.pass) failed = true;
    } catch (error) { failed = true; if (report) report.schedulerTraceCleanup = { error: String(error) }; }
  }
  if (drawAttribution && page && !page.isClosed()) {
    try {
      const stopped = await page.evaluate(() => window.__PERF_DRAW_ATTRIBUTION?.stop());
      if (report) report.drawAttributionCleanup = stopped;
      if (!stopped?.restored) failed = true;
    } catch (error) { failed = true; if (report) report.drawAttributionCleanup = { error: String(error) }; }
  }
  if (profileWindow) {
    try {
      if (windowProfile && !profileFinished) {
        sampledPerf ??= await windowProfile.readPage(() => window.__PERF).catch(() => null);
      }
      await finishWindowProfile(windowProfileError ?? (sampledPerf?.done ? null : 'Incomplete gameplay sample'));
    } catch (error) { failed = true; windowProfileError ??= String(error); }
  }
  clearInterval(loadSampler);
  clearInterval(foreignSampler);
  // A preview owns an HTTP server, not the dev server's close API. Always
  // attempt both releases, including partial acquisition/cleanup failures.
  for (const close of [() => browser?.close(), () => server && closePerfServer(server)]) {
    try { await close(); }
    catch (error) { failed = true; console.error(`[perf] cleanup FAILED: ${error.message}`); }
  }
  // Browser closure wakes any in-flight CDP dispatch; join the owned input job
  // before releasing the shared capture lease, including sampler failures.
  if (cameraJob) await cameraJob;
  await hold.release();
}

if (report) {
  if (profileWindow) {
    report.measurementMode = 'cpu-profile-attribution-only';
    report.profileWindow = { requested: true, ...windowProfile?.receipt, error: windowProfileError,
      timing: windowTiming, diagnosticOverhead: true, speedCertification: false,
      envelope: earlyWindow ? 'before entry through sample-edge capture; use exact gameplay edges' : 'before sampler arm through sample-edge capture' };
  }
  const json = JSON.stringify(report, null, 2);
  console.log(json);
  if (outFile) writeFileSync(resolve(outFile), json);
}
process.exit(failed ? 1 : 0);
