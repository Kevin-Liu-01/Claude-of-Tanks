#!/usr/bin/env node
// garage-return-memory.mjs (battle-retention-279): what a page keeps across back-to-back battles on one map.
// Copyright (c) 2026 Kevin B. Liu. First-party tool; see NOTICE.md.
//
// One page, the Garage, then N battles (one map, or --sequence=map:mode[:spec],...), back to the Garage after each. Paths:
//   player:  __DEBUG.beginSoloBattle (the BATTLE button's start), a driven battle, then the player's own Leave: F4 opens
//            Settings and a trusted click presses its LEAVE BATTLE (settings.ts onLeaveBattle -> leaveBattleToGarage);
//   watched: __DEBUG.beginBattleEntry(..., { watch: true }) and __DEBUG.leaveBattleToGarage (the Reddit capture's path).
// Samples at each battle's start (its reveal plus a settle) and in the Garage after each leave and forced collections:
//   - the renderer's and GPU process's physical footprint and the browser tree, measured as the browser guard measures
//     them (ps RSS raised to footprint(1)'s phys_footprint; browser-launch.mjs measureTree);
//   - the page's JS heap and DOM (CDP Performance.getMetrics), per-worker heaps, and with --dump Chrome's memory-infra;
//   - three's own counts and the LIVE WebGL objects by kind (a create/delete hook installed before boot), live canvases;
//   - each battle's world held weakly (collected, current or alive), and the CSM shader registry: its size, its undrawn
//     entries, and (the registry ledger, Main 2026-11-27) the entries each battle's entry added that outlive that
//     battle's released world (registry staleTotal: 0 when no registration outlives its world). A page-lifetime pool's
//     materials (userData.cotPagePool) are counted per pool and a vehicle registration's (__DEBUG isVehicleMaterial)
//     listed apart in full, neither as stale; the "registry v3" line judges the world-owned rest.
// Opt-in censuses: --part-census (each battle's world group, ground occlusion, terrain and crater mesh held weakly; the
// property paths from window to an alive one), --buffer-census (ArrayBuffers >= 256 KB and canvases by creation site and
// battle), --entry-trace (footprint and resident worlds through each entry), --pressure (after each Garage-after-GC reading a
// simulated critical memory-pressure notification and a second reading, garage-after-pressure: what the allocators hand
// back is held free memory, not live; DIAGNOSTIC, NOT JUDGED, since the purge changes every later reading),
// --alloc-sampling=N (V8's sampling heap profiler from the Garage after battle N: at each later Garage, the live JS
// allocations made since, by allocation stack, with no snapshot; DIAGNOSTIC, NOT JUDGED).
// The rules (each pre-registered with Main, 2026-11-27): slopeRule (RETAINS when the Garage-after-GC renderer's slope over
// >= 6 battles exceeds 5 % of battle 1's a battle), repeatRule (--roster=rotate --repeat-after=N), ruinFireRule (one battle
// with a drive), else the band (the last battle's readings within --band of battle 1's).
// --snapshots=1,3 writes V8 heap snapshots of the Garage after those battles (tools/heap-snapshot-diff.mjs, the
// evidence's world-retainers.mjs): such a run is DIAGNOSTIC, NOT JUDGED (`judgement`): a snapshot raises the renderer it
// measures by ~1.5-3 GB for the page's life (278: two snapshots read as +1.7 GB "retention" steps).
//
//   node tools/with-capture-lock.mjs --lock-class=render --place=<key> -- node tools/garage-return-memory.mjs \
//     (--url=<site> | --dist=<dir>) [--path=player|watched] [--map=verdant] [--mode=standard] [--spec=leo2a6] \
//     [--sequence=map:mode:spec,...] [--battles=4] [--seconds=30] [--tier=desktop|phone] [--roster=pinned|random|rotate] \
//     [--repeat-after=N] [--control=hold-visuals] [--drive=keys|raise|level] [--sample-every=s] [--snapshots=1,3] \
//     [--band=0.10] [--label=run] [--out=<dir>] [--gpu=metal|swiftshader] [--ride] [--dump] [--entry-trace] \
//     [--part-census] [--buffer-census] [--serve=preview|vercel] [--no-cache] [--port=4291]
// (--ride, watched path: the Reddit capture's take, fast-forwarded to contact and riding the nearest tank in a fight)
// Exit 0 when the rule holds (or the run is diagnostic), 1 when it does not, 2 on a run that did not finish (a guard
// trip is 86, the guard's). The pure rules are pinned by tools/garage-return-memory.selftest.mjs.
import { snapshotRetainerPaths } from './heap-retainers.mjs';
import { execFile, execFileSync } from 'node:child_process';
import { appendFileSync, createWriteStream, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import os from 'node:os';
import { launchGuardedBrowser, measureTree, parseFootprint, parsePsRows } from './browser-launch.mjs';
import { readinessExpression } from './game-readiness.mjs';
import { awaitTextures, freezeBattle, grassSettled, pinnedOpponents } from './frame-budget-probe.mjs';
import { captureLuminance, compareCaptureSet, decodeLum, encodeLum, interiorChanges } from './frame-capture-compare.mjs';
import { applyGroundPose } from './map-probe-runtime.mjs';
import { selectMapViews } from './map-view-probe-views.mjs';

const TOOL = 'garage-return-memory';
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
const log = (line) => process.stderr.write(`[${TOOL} ${new Date().toISOString().slice(11, 19)}] ${line}\n`);

export function parseArgs(argv = process.argv.slice(2)) {
  const arg = (name, fallback) => argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback;
  const o = {
    url: arg('url', null), dist: arg('dist', null) ? resolve(arg('dist')) : null, port: Number(arg('port', 4291)),
    path: arg('path', 'player'), map: arg('map', 'verdant'), mode: arg('mode', 'standard'), spec: arg('spec', 'leo2a6'),
    battles: Number(arg('battles', 4)), seconds: Number(arg('seconds', 30)), tier: arg('tier', 'desktop'),
    roster: arg('roster', 'pinned'), snapshots: arg('snapshots', '').split(',').filter(Boolean).map(Number),
    band: Number(arg('band', 0.10)), label: arg('label', 'run'), gpu: arg('gpu', 'metal'), ride: argv.includes('--ride'), dump: argv.includes('--dump'), offset: Number(arg('offset', 0)),
    // (--random-deal) a forced roster dealt as a random battle: the random battle's own rolls (bot biome camo) on fixed seats
    randomDeal: argv.includes('--random-deal'), noCache: argv.includes('--no-cache'), serve: arg('serve', 'preview'),
    // (--drive=raise|level, player path) the replay drive (replay-flow.test-support.mjs drive): W, A/D in turn, one click a
    // shot every 2 s at a fifth of the way down the screen (raise: the gun raised into what is ahead) or near the middle
    // (level); (--sample-every=<s>) a sample in the battle every s seconds of the drive (the ruin-fire rule's readings)
    drive: arg('drive', 'keys'), sampleEvery: Number(arg('sample-every', 0)),
    // (--repeat-after=N, rotate roster, --battles=kN, k >= 2) each lap of N battles after the first re-fields battles 1..N's
    // rosters (the repeat-roster bound rule; battle-growth-281's J2' runs 3 laps);
    // (--control=hold-visuals) the page keeps every battle's bot visuals from its start (a per-battle registry: the rule's control)
    repeatAfter: Number(arg('repeat-after', 0)), control: arg('control', null),
    // (--entry-trace) through each battle's entry, about every second: the renderer, GPU process and tree (footprint-raised),
    // the world cache's ids and the page's phase (Main 2026-11-27: does an entry hold three worlds until the new one activates?)
    entryTrace: argv.includes('--entry-trace'), pressure: argv.includes('--pressure'),
    // (--mark-buffers=N or G:B, with --buffer-census and --snapshots=G; diagnostic) markers on battle B's largest surviving
    // buffers and canvases at the Garage after battle G (N: G = B = N), before the snapshot (window.__BUFFER_MARK)
    markBuffers: (() => {
      const v = arg('mark-buffers', null);
      if (v == null) return null;
      const [g, b] = String(v).split(':').map(Number);
      return { garage: g, battle: Number.isFinite(b) ? b : g };
    })(),
    allocSampling: arg('alloc-sampling', null) == null ? null : Number(arg('alloc-sampling')),
    // (--battle-draws, roster-growth-279, diagnostic) each frame's separate draw calls by program (a multi-draw call is one),
    // the most in any frame per program and per battle (window.__BR279_BATTLE; 0 the Garage); each start and Garage sample
    // logs the battle's programs over 30 draws a frame (ANGLE Metal keeps GPU memory per draw of a heavy program past ~30);
    // and at a drive's end, each program's most before and after its 10th second, with owners (<label>.battle-draws.json)
    battleDraws: argv.includes('--battle-draws'),
    // (--warm-grows, ruinspires-gpu-step-281) every fracture batch's allocated room, each frame: a batch's first sight and
    // each change (a warm caster's batch at the 1,024-vertex floor grown to the bodies' room when a body joins it)
    warmGrows: argv.includes('--warm-grows'),
    // (--scene-trace, ruinspires-gpu-step-279) through the drive, every 250 ms: three's geometry count and the scene's objects;
    // a tick that adds or removes 20+ objects logs them grouped by ancestor names, type and name; plus every rAF interval
    // (the frame-time rule's p99 and freezes)
    sceneTrace: argv.includes('--scene-trace'),
    // (--gpu-trace=<ms>) through the drive, the GPU process and tree footprint every <ms> (the no-step rule's 1 s readings)
    gpuTrace: Number(arg('gpu-trace', 0)),
    // (--frame-trace) the rAF intervals alone (the judged runs: no scene walks on the main thread)
    frameTrace: argv.includes('--frame-trace'),
    // (--alloc-trace, diagnostic) GL allocation bytes per 250 ms (bufferData, texImage/texStorage, renderbufferStorage) and draw
    // calls, with every single allocation of 2 MB or more and its call site; (--gpu-categories) each --gpu-trace reading also
    // takes the GPU process's footprint(1) categories (what kind of memory a step is)
    // (--pin-dyn=<scale>, diagnostic) the post governor pinned at that scale from the drive's start (post.pinDynScale)
    pinDyn: arg('pin-dyn', null) === null ? null : Number(arg('pin-dyn')),
    // (--subdata-probe=<s>, diagnostic) <s> seconds into the drive: unchanged floats re-written in the world's largest position
    // buffers (bufferSubData through three's update ranges; nothing drawn changes): 2 buffers for 1 frame, 6 s later 2 others
    // for 30 frames (does a sub-update of a big in-use buffer cost the GPU process whole copies of it?)
    subdataProbe: Number(arg('subdata-probe', 0)),
    // (--probe-plan=<json>, diagnostic) the probe's stages instead of the default two: [{at, skip, count, frames, floats, dispose}]
    probePlan: arg('probe-plan', null) ? JSON.parse(arg('probe-plan')) : null,
    // (--update-sites, diagnostic) from the drive's start, every BufferAttribute.addUpdateRange into an array of 2 MB or more:
    // its caller (bundle file:line:col, resolved against the dist at the end), count, floats and the array's size
    updateSites: argv.includes('--update-sites'),
    // (--draw-window=<from,to>, with --battle-draws) each program's most separate draws in a frame over the drive's [from, to)
    // seconds, against its most over [10, from), with that window's owners and the time each program first drew (a first-use
    // program shows up there): the census of one step's window (Main 2026-11-28, the fix dist's t+20-26 step)
    drawWindow: arg('draw-window', '').split(',').filter(Boolean).map(Number),
    // (--ab-at=<s,...>, the fracture batches' drawn receipt) at those drive times, one frame rendered twice in one task: as
    // drawn (the bodies through their batches) and with the bodies drawn as their own meshes (the batches hidden); the two
    // images (and the cascades' shadow maps) diffed; (--ab-fault) the batches' instances moved 5 cm first (the gate's control)
    abAt: arg('ab-at', '').split(',').filter(Boolean).map(Number), abFault: argv.includes('--ab-fault'),
    // (--batch-audit) every frame of the drive, the body batches' audit (fractureBatch.ts): any problem logged with its time
    batchAudit: argv.includes('--batch-audit'),
    // (--compile-batched) once the drive is over, the world's batching variant of every plain mesh's material compiled on a
    // BatchedMesh (USE_BATCHING defined), so a hook that breaks only under the define fails the run without a fracture having drawn it; (--plant-shader-error)
    // one more hooked material that breaks only under USE_BATCHING goes with them: the shader check's control
    compileBatched: argv.includes('--compile-batched'), plantShaderError: argv.includes('--plant-shader-error'),
    // (--shadow-ms) from the drive's start, the CPU ms of each frame's shadow-map pass (the renderer's routed shadowMap.render,
    // timed around) and the game's sampled GPU frame ms (the canvas's data-gpu-frame-ms, each second): p50 / p99 / max
    shadowMs: argv.includes('--shadow-ms'),
    // (--hide-names=<regex>, diagnostic bisection) from the drive's start, every object added whose name matches is set
    // invisible (never drawn); what makes it, moves it and writes for it still runs
    hideNames: arg('hide-names', null),
    // (--mute-names, with --hide-names) the matching objects stay visible (three still uploads their attributes on its update
    // pass) but draw nothing: geometry.setDrawRange(0, 0) instead of visible = false (upload apart from drawing)
    muteNames: argv.includes('--mute-names'),
    // (--infra-at=<s,...>, diagnostic) a memory-infra dump at those drive times, the GPU process's allocators logged (what kind
    // of memory a step is, past footprint's categories: skia, shared images, gl, viz, partition_alloc ...)
    infraAt: arg('infra-at', '').split(',').filter(Boolean).map(Number),
    // (--shadow-debug=<json>, diagnostic bisection) merged into window.__SHADOW_DEBUG at the drive's start (lighting.ts switches)
    shadowDebug: arg('shadow-debug', null) ? JSON.parse(arg('shadow-debug')) : null,
    allocTrace: argv.includes('--alloc-trace'), gpuCategories: argv.includes('--gpu-categories'),
    // (--buffer-census) every ArrayBuffer of 256 KB or more the page makes (typed-array and ArrayBuffer constructors) or
    // receives from a worker, and every canvas, held weakly with its creation site and the battle it was made in; each
    // Garage-after-GC sample lists the live ones by battle and site (what an earlier battle left alive, without a heap
    // snapshot: a snapshot of a big Garage passes the renderer cap)
    bufferCensus: argv.includes('--buffer-census'),
    // (--shader-census, roster-growth-279, diagnostic) every WebGL shader with its SHADER_NAME (three's define) or source
    // head and the program it was attached to; each Garage-after-GC sample lists the live ones by name and state (attached
    // to a live program, its program deleted, never attached): shaders a program left behind when it was deleted
    shaderCensus: argv.includes('--shader-census'),
    // (--buffer-census-min=<KB>, roster-growth-279) the census's smallest buffer (default 256 KB; tank geometry is many small ones)
    bufferCensusMinKb: Number(arg('buffer-census-min', 256)), bufferCensusTop: Number(arg('buffer-census-top', 30)),
    // (--part-census) each battle's world parts held weakly (its group, ground occlusion handle, terrain group, crater
    // mesh); at each Garage-after-GC the alive ones of earlier battles, and every property path from window that reaches
    // one (values only, getters never called; arrays, Maps and Sets walked; closures are not visible to it)
    partCensus: argv.includes('--part-census'),
    // (--garage-release-lists, roster-growth-279, diagnostic) at each Garage, before its GC: renderer.renderLists.dispose()
    // (does a scene's last-frame render list hold the last battle's tank visuals?)
    garageReleaseLists: argv.includes('--garage-release-lists'),
    // (--tank-retainers, roster-growth-279, diagnostic: takes a heap snapshot, so never judged) before each leave, marker
    // objects on every battle tank's root, its meshes' geometry and its paint textures; at the Garage after GC, which are
    // still alive and (from a snapshot parsed as it streams) their shortest strong retainer paths
    tankRetainers: argv.includes('--tank-retainers'),
    // (--drawn-view=<view>, roster-growth-279, the D receipt) after each entry: the battle frozen, every vehicle hidden, the
    // world's textures and grass settled, the map-view probe's ground pose <view>, and two luminance captures
    // (<label>-b<N>-1.lum, -2.lum), with whether its world was battle 1's or rebuilt. Builds are compared at the same battle
    // (--drawn-pair): each battle's light differs, so battle 1 against battle 2 of one build measures the battle, not the world.
    // A drawn run's memory is not judged (the captures freeze it).
    drawnView: arg('drawn-view', null),
    // (--drawn-control=<name part>, the D receipt's control) from battle 2 on, before the captures, the world's meshes whose
    // own name holds it are hidden (props-bucket-: the merged structures): a rebuild that drops part of the world, which the
    // pair must fail
    drawnControl: arg('drawn-control', null),
    // (--drawn-pair=<base a>,<base b>,<fix>,<control>, no browser) the four drawn runs in --out decide D v2 (drawnVerdict)
    drawnPair: arg('drawn-pair', null),
    // (--late-gag, roster-growth-280, diagnostic) after each Garage-after-GC sample: collect, wait 10 s, collect again, and a
    // second sample (garage-late-gc). A world alive at the first and collected at the second was held by a timer or a
    // promise that settled in between; alive at both, by a reference
    lateGag: argv.includes('--late-gag'),
    // (--snapshot-if-alive, roster-growth-280, diagnostic: a heap snapshot, so never judged) at the first Garage whose
    // after-GC (and late-GC, with --late-gag) sample has a left world still alive, a heap snapshot, then the run ends:
    // an intermittent holder is caught where it shows instead of at a battle picked in advance
    snapshotIfAlive: argv.includes('--snapshot-if-alive'),
    // (--garage-pick=<battle>:<map>,...) at the Garage after that battle, before its GC, the Garage's own map pick
    // (__DEBUG.garage.setSelectedMap: onMapSelect, the desktop release of a dormant battlefield off the pick). Battle 0 is
    // the boot Garage, before battle 1: the pick is in place when Garage 1 decides what it keeps (R4 v3)
    garagePick: Object.fromEntries(arg('garage-pick', '').split(',').filter(Boolean).map((e) => { const [b, m] = e.split(':'); return [Number(b), m]; })),
    // (--sequence=map:mode[:spec],...) a battle per entry in order (the Reddit capture's set a: verdant:standard:leo2a6,
    // desert:air_support:m1a1_abrams_sa, frontier:drone:t90m); --battles is its length
    sequence: arg('sequence', '').split(',').filter(Boolean).map((entry) => { const [map, mode, spec] = entry.split(':'); return { map, mode, spec }; }),
    out: resolve(arg('out', join(os.homedir(), 'cot-lanes', 'garage-return-memory', new Date().toISOString().slice(0, 16).replace(/[:T]/g, '')))),
  };
  if (o.drawnPair) return o; // reads four finished runs, no page
  if (!o.url === !o.dist) throw new Error(`${TOOL}: one of --url or --dist`);
  if (!['pinned', 'random', 'rotate'].includes(o.roster)) throw new Error(`${TOOL}: --roster=pinned|random|rotate`);
  if (!['player', 'watched'].includes(o.path)) throw new Error(`${TOOL}: --path=player|watched`);
  if (!['desktop', 'phone'].includes(o.tier)) throw new Error(`${TOOL}: --tier=desktop|phone`);
  if (o.sequence.length) o.battles = o.sequence.length;
  if (!(o.battles >= (o.sampleEvery > 0 ? 1 : 2))) throw new Error(`${TOOL}: --battles at least 2 (1 with --sample-every)`);
  if (o.repeatAfter && (o.roster !== 'rotate' || o.battles < 2 * o.repeatAfter || o.battles % o.repeatAfter)) throw new Error(`${TOOL}: --repeat-after=N wants --roster=rotate and --battles=kN, k >= 2 laps`);
  if (o.control && o.control !== 'hold-visuals') throw new Error(`${TOOL}: --control=hold-visuals`);
  if (!['keys', 'raise', 'level', 'still'].includes(o.drive)) throw new Error(`${TOOL}: --drive=keys|raise|level|still`);
  return o;
}

/**
 * In-page, before boot (--battle-draws): each frame's separate draw calls by program (a multi-draw call is one). Per battle,
 * each program's most in one frame (__BATTLE_DRAWS); and over the drive (__BATTLE_DRAWS_DRIVE), each program's most before
 * and after a mark (__BATTLE_DRAWS_MARK: the burst a fracture makes), over a base and a window (__BATTLE_DRAWS_WINDOW,
 * --draw-window), the window's owners (the objects three drew it for, by name stem) and when it first drew. One census
 * (roster-growth-279's per-battle maxima; ruinspires-gpu-step-279's drive marks, window, owners and first use folded in).
 */
/** In-page (--warm-grows): the fracture batches' rooms (fractureBatch.ts) under the batch roots, read each frame; the
 *  roots (userData.fractureBatch) found again every 2 s. Events: { wall, battle, name, from (null: first sight), to }. */
export function installWarmGrows() {
  const events = [];
  const seen = new WeakMap();
  let roots = [], found = -Infinity;
  const tick = () => {
    const now = performance.now();
    if (now - found > 2000) {
      found = now; roots = [];
      window.__DEBUG?.scene?.traverse?.((x) => { if (x.userData?.fractureBatch) roots.push(x); });
    }
    for (const r of roots) for (const c of r.children) {
      if (!c.isBatchedMesh) continue;
      const n = c.geometry?.getAttribute?.('position')?.count ?? 0;
      const was = seen.get(c);
      if (was !== n) events.push({ wall: Date.now(), battle: window.__BR279_BATTLE ?? 0, name: c.name, from: was ?? null, to: n });
      seen.set(c, n);
    }
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
  window.__WARM_GROWS = (battle) => events.filter((e) => battle == null || e.battle === battle);
}

export function installBattleDraws() {
  const byBattle = new Map(); // battle -> Map<WebGLProgram, max draws a frame>
  const totals = new Map(); // battle -> max draws a frame (all programs)
  const drive = new Map(); // WebGLProgram -> { pre, post, postAt, who, base, win, winWho, first }
  let frame = new Map(), current = null, frameTotal = 0, drawing = null, frameRenders = 0;
  // (ruinspires-gpu-step-281) the heavy frames (over 400 draws), with their wall time and renderer.render calls
  const timeline = [];
  let mark = Infinity, baseFrom = Infinity, winFrom = Infinity, winTo = -Infinity;
  const whoFrame = new Map(); // WebGLProgram -> Map<stem, n>
  const owners = (p) => [...(whoFrame.get(p) ?? new Map())].sort((a, b) => b[1] - a[1]).slice(0, 6).map(([k, v]) => `${k}x${v}`).join(' ');
  // what drew: the object three is drawing (renderBufferDirect, hooked once the renderer exists)
  const hookRenderer = () => {
    const r = window.__DEBUG?.renderer;
    if (!r || r.__battleDrawsHooked) return;
    r.__battleDrawsHooked = true;
    const render = r.render;
    r.render = function (...args) { frameRenders++; return render.apply(this, args); };
    const rbd = r.renderBufferDirect;
    r.renderBufferDirect = function (camera, scene, geometry, material, object, group) { drawing = object; try { return rbd.call(this, camera, scene, geometry, material, object, group); } finally { drawing = null; } };
  };
  const flush = () => {
    const now = performance.now();
    hookRenderer();
    const battle = window.__BR279_BATTLE ?? 0;
    let maxes = byBattle.get(battle); if (!maxes) byBattle.set(battle, maxes = new Map());
    for (const [program, n] of frame) {
      if (n > (maxes.get(program) ?? 0)) maxes.set(program, n);
      let e = drive.get(program); if (!e) drive.set(program, e = { pre: 0, preAt: 0, preWho: null, post: 0, postAt: 0, who: null, base: 0, win: 0, winWho: null, first: now });
      if (now >= baseFrom && now < winFrom) e.base = Math.max(e.base, n);
      else if (now >= winFrom && now < winTo && n > e.win) { e.win = n; e.winWho = owners(program); }
      if (now < mark) { if (n > e.pre) { e.pre = n; e.preAt = now; e.preWho = owners(program); } }
      else if (n > e.post) { e.post = n; e.postAt = now; e.who = owners(program); }
    }
    if (frameTotal > (totals.get(battle) ?? 0)) totals.set(battle, frameTotal);
    if (frameTotal > 400 && timeline.length < 4000) {
      const nameOf = names();
      const top = [...frame].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([p, n]) => ({ n, program: (nameOf.get(p) ?? '(released)').slice(0, 90), who: owners(p) }));
      const row = { wall: Date.now(), battle, total: frameTotal, renders: frameRenders, programs: frame.size, top };
      timeline.push(row);
      // streamed out as it happens: a run the guard kills keeps its heavy frames (the harness's exposed sink)
      try { window.__br281Frame?.(row); } catch { /* no sink */ }
    }
    frame = new Map(); frameTotal = 0; frameRenders = 0; whoFrame.clear();
    requestAnimationFrame(flush);
  };
  requestAnimationFrame(flush);
  const count = () => {
    if (!current) return;
    frame.set(current, (frame.get(current) ?? 0) + 1); frameTotal++;
    if (drawing) {
      const stem = String(drawing.name || drawing.type).replace(/-\d+.*$/, '').slice(0, 40) + (drawing.isBatchedMesh ? '[batch]' : '');
      let m = whoFrame.get(current); if (!m) whoFrame.set(current, m = new Map());
      m.set(stem, (m.get(stem) ?? 0) + 1);
    }
  };
  for (const proto of [globalThis.WebGL2RenderingContext?.prototype, globalThis.WebGLRenderingContext?.prototype]) {
    if (!proto) continue;
    const use = proto.useProgram;
    proto.useProgram = function (program) { current = program; return use.call(this, program); };
    for (const name of ['drawArrays', 'drawElements', 'drawArraysInstanced', 'drawElementsInstanced', 'drawRangeElements']) {
      const fn = proto[name]; if (typeof fn !== 'function') continue;
      proto[name] = function (...args) { count(); return fn.apply(this, args); };
    }
  }
  const getExtension = (globalThis.WebGL2RenderingContext ?? globalThis.WebGLRenderingContext)?.prototype.getExtension;
  if (getExtension) {
    const patch = function (name) {
      const ext = getExtension.call(this, name);
      if (ext && /multi_draw/i.test(String(name)) && !ext.__br279) {
        ext.__br279 = true;
        for (const key of Object.keys(Object.getPrototypeOf(ext))) {
          const fn = ext[key]; if (typeof fn !== 'function' || !key.startsWith('multiDraw')) continue;
          ext[key] = function (...args) { count(); return fn.apply(this, args); };
        }
      }
      return ext;
    };
    if (globalThis.WebGL2RenderingContext) globalThis.WebGL2RenderingContext.prototype.getExtension = patch;
  }
  const names = () => {
    const out = new Map();
    for (const p of window.__DEBUG?.renderer?.info?.programs ?? []) out.set(p.program, `${p.name ?? '?'}|${String(p.cacheKey ?? '').slice(0, 70)}`);
    return out;
  };
  window.__BATTLE_DRAWS = (battle, over = 30) => {
    const nameOf = names();
    const maxes = [...(byBattle.get(battle) ?? new Map())].sort((a, b) => b[1] - a[1]);
    const heavy = maxes.filter(([, n]) => n > over);
    return { battle, programs: maxes.length, maxFrameDraws: totals.get(battle) ?? 0, over, heavyPrograms: heavy.length,
      excessDraws: heavy.reduce((sum, [, n]) => sum + n - over, 0), top: maxes.slice(0, 12).map(([gl, n]) => ({ n, program: nameOf.get(gl) ?? '(released)' })) };
  };
  window.__BATTLE_DRAWS_MARK = (atMs) => { mark = atMs; };
  window.__BATTLE_DRAWS_WINDOW = (base, from, to) => { baseFrom = base; winFrom = from; winTo = to; };
  window.__BATTLE_DRAWS_DRIVE = (fromMs = 0) => {
    const nameOf = names();
    return [...drive.entries()].map(([p, e]) => ({ program: nameOf.get(p) ?? '(released)', pre: e.pre, post: e.post, rise: e.post - e.pre,
      atS: Math.round((e.postAt - fromMs) / 100) / 10, who: e.who, base: e.base, win: e.win, winRise: e.win - e.base, winWho: e.winWho,
      firstS: Math.round((e.first - fromMs) / 100) / 10, preAtS: Math.round((e.preAt - fromMs) / 100) / 10, preWho: e.preWho })).sort((a, b) => b.rise - a.rise);
  };
  window.__BATTLE_DRAWS_TIMELINE = (battle) => timeline.filter((x) => battle == null || x.battle === battle);
}

/** In-page, before boot: count the live WebGL objects by kind (create adds, delete removes; a lost context's are gone).
 *  The census holds each object weakly (battle-growth-281): Chrome deletes a WebGL object the page no longer references at
 *  GC, as delete*() does, so a strong hold here pinned every object the game releases by GC for the page's life (in the
 *  renderer's webgl estimate and the GPU process). `released` counts the objects collected without a delete*() call. */
export function installGlCensus(options = {}) {
  const released = {};
  const gone = new FinalizationRegistry((key) => { released[key] = (released[key] ?? 0) + 1; });
  class WeakLive {
    constructor(key) { this.key = key; this.refs = new Set(); this.byObject = new WeakMap(); }
    add(o) { const ref = new WeakRef(o); this.refs.add(ref); this.byObject.set(o, ref); gone.register(o, this.key, ref); }
    delete(o) { const ref = this.byObject.get(o); if (!ref) return; this.refs.delete(ref); this.byObject.delete(o); gone.unregister(ref); }
    get size() { let n = 0; for (const o of this) n++; return n; }
    *[Symbol.iterator]() { for (const ref of this.refs) { const o = ref.deref(); if (o) yield o; else this.refs.delete(ref); } }
  }
  const live = Object.fromEntries(['texture', 'buffer', 'framebuffer', 'renderbuffer', 'program', 'shader', 'vertexArray', 'query']
    .map((key) => [key, new WeakLive(key)]));
  const created = Object.fromEntries(Object.keys(live).map((k) => [k, 0]));
  const kinds = [['Texture', 'texture'], ['Buffer', 'buffer'], ['Framebuffer', 'framebuffer'], ['Renderbuffer', 'renderbuffer'],
    ['Program', 'program'], ['Shader', 'shader'], ['VertexArray', 'vertexArray'], ['Query', 'query']];
  for (const proto of [globalThis.WebGL2RenderingContext?.prototype, globalThis.WebGLRenderingContext?.prototype]) {
    if (!proto) continue;
    for (const [name, key] of kinds) {
      const create = proto[`create${name}`], remove = proto[`delete${name}`];
      if (typeof create !== 'function' || typeof remove !== 'function') continue;
      proto[`create${name}`] = function (...args) { const o = create.apply(this, args); if (o) { live[key].add(o); created[key]++; } return o; };
      proto[`delete${name}`] = function (o, ...args) { if (o) live[key].delete(o); return remove.call(this, o, ...args); };
    }
  }
  // (gpu-steps-280) texture and renderbuffer bytes: each allocation call attributed to the bound object, with the
  // battle (window.__BR279_BATTLE) whose span made it; __GL_CENSUS().bytes lists live MB by kind and battle and the largest
  const info = new WeakMap(); // texture/renderbuffer -> { bytes, w, h, d, fmt, battle, kind }
  const bound = new WeakMap(); // context -> { unit, units: Map<unit, Map<target, tex>>, rb }
  const B = (gl) => { let b = bound.get(gl); if (!b) { b = { unit: 0, units: new Map(), rb: null }; bound.set(gl, b); } return b; };
  const bpp = (gl, f, type) => {
    const m = { [gl.RGBA8]: 4, [gl.SRGB8_ALPHA8]: 4, [gl.RGB8]: 4, [gl.RGBA16F]: 8, [gl.RGBA32F]: 16, [gl.RGB16F]: 8, [gl.RGB32F]: 16,
      [gl.R8]: 1, [gl.RG8]: 2, [gl.R16F]: 2, [gl.RG16F]: 4, [gl.R32F]: 4, [gl.RG32F]: 8, [gl.R11F_G11F_B10F]: 4, [gl.RGB10_A2]: 4,
      [gl.DEPTH_COMPONENT16]: 2, [gl.DEPTH_COMPONENT24]: 4, [gl.DEPTH_COMPONENT32F]: 4, [gl.DEPTH24_STENCIL8]: 4, [gl.DEPTH32F_STENCIL8]: 8,
      [gl.R8UI]: 1, [gl.RGBA8UI]: 4, [gl.R16UI]: 2, [gl.R32UI]: 4, [gl.LUMINANCE]: 1, [gl.ALPHA]: 1, [gl.RGBA]: type === gl.FLOAT ? 16 : type === gl.HALF_FLOAT ? 8 : 4, [gl.RGB]: type === gl.FLOAT ? 16 : 4 };
    return m[f] ?? 4;
  };
  const put = (o, kind, bytes, w, h, d, fmt, add) => { if (!o) return; const cur = info.get(o);
    const battle = window.__BR279_BATTLE ?? 0;
    if (add && cur) cur.bytes += bytes; else info.set(o, { bytes, w, h, d, fmt, battle: cur?.battle ?? battle, kind }); };
  for (const proto of [globalThis.WebGL2RenderingContext?.prototype, globalThis.WebGLRenderingContext?.prototype]) {
    if (!proto) continue;
    const wrap = (name, fn) => { const orig = proto[name]; if (typeof orig !== 'function') return; proto[name] = function (...a) { try { fn.call(this, ...a); } catch { /* census only */ } return orig.apply(this, a); }; };
    wrap('activeTexture', function (u) { B(this).unit = u; });
    wrap('bindTexture', function (t, tex) { const b = B(this); let m = b.units.get(b.unit); if (!m) b.units.set(b.unit, m = new Map()); m.set(t, tex); });
    wrap('bindRenderbuffer', function (t, rb) { B(this).rb = rb; });
    const cur = (gl, target) => { const b = B(gl); const t = (target >= gl.TEXTURE_CUBE_MAP_POSITIVE_X && target <= gl.TEXTURE_CUBE_MAP_NEGATIVE_Z) ? gl.TEXTURE_CUBE_MAP : target; return b.units.get(b.unit)?.get(t); };
    wrap('texStorage2D', function (target, levels, f, w, h) { const per = w * h * bpp(this, f) * (target === this.TEXTURE_CUBE_MAP ? 6 : 1); put(cur(this, target), 'texture', Math.round(per * (levels > 1 ? 4 / 3 : 1)), w, h, 1, f, false); });
    wrap('texStorage3D', function (target, levels, f, w, h, d) { put(cur(this, target), 'texture', Math.round(w * h * d * bpp(this, f) * (levels > 1 ? 4 / 3 : 1)), w, h, d, f, false); });
    wrap('texImage2D', function (target, level, f, ...rest) {
      const isDims = typeof rest[0] === 'number' && typeof rest[1] === 'number' && rest.length >= 5; // (w, h, border, format, type, ...)
      const w = isDims ? rest[0] : (rest[2]?.width ?? rest[2]?.videoWidth ?? rest[2]?.codedWidth ?? 0), h = isDims ? rest[1] : (rest[2]?.height ?? rest[2]?.videoHeight ?? rest[2]?.codedHeight ?? 0);
      const type = isDims ? rest[4] : rest[1];
      const face = target >= this.TEXTURE_CUBE_MAP_POSITIVE_X && target <= this.TEXTURE_CUBE_MAP_NEGATIVE_Z;
      // level 0 of a 2D texture (or the first cube face) sets the size; mips and the other five faces add to it
      put(cur(this, target), 'texture', w * h * bpp(this, f, type), w, h, 1, f, level > 0 || (face && target !== this.TEXTURE_CUBE_MAP_POSITIVE_X));
    });
    wrap('texImage3D', function (target, level, f, w, h, d, border, format, type) { put(cur(this, target), 'texture', w * h * d * bpp(this, f, type), w, h, d, f, level > 0); });
    wrap('compressedTexImage2D', function (target, level, f, w, h, border, data) { put(cur(this, target), 'texture', data?.byteLength ?? w * h, w, h, 1, f, level > 0); });
    wrap('renderbufferStorage', function (t, f, w, h) { put(B(this).rb, 'renderbuffer', w * h * bpp(this, f), w, h, 1, f, false); });
    wrap('renderbufferStorageMultisample', function (t, samples, f, w, h) { put(B(this).rb, 'renderbuffer', w * h * bpp(this, f) * Math.max(1, samples), w, h, samples, f, false); });
  }
  const bytesCensus = () => {
    const byBattle = {}, rows = [];
    let total = 0;
    for (const key of ['texture', 'renderbuffer']) for (const o of live[key]) {
      const i = info.get(o); if (!i) continue;
      total += i.bytes; const k = `${key}:b${i.battle}`; byBattle[k] = (byBattle[k] ?? 0) + i.bytes; rows.push(i);
    }
    const mb = (x) => Math.round(x / 1048576 * 10) / 10;
    return { totalMb: mb(total), byBattle: Object.fromEntries(Object.entries(byBattle).map(([k, v]) => [k, mb(v)])),
      top: rows.sort((a, b) => b.bytes - a.bytes).slice(0, 14).map((i) => `${mb(i.bytes)}MB ${i.kind} ${i.w}x${i.h}${i.d > 1 ? 'x' + i.d : ''} f${i.fmt} b${i.battle}`) };
  };
  // canvases: every one made through document.createElement or new OffscreenCanvas, held weakly; alive ones with their
  // pixel area (a 2D or GL backing is width x height x 4 bytes, wherever the browser keeps it)
  const canvases = [];
  const createElement = Document.prototype.createElement;
  Document.prototype.createElement = function (tag, ...rest) {
    const el = createElement.call(this, tag, ...rest);
    if (String(tag).toLowerCase() === 'canvas') canvases.push(new WeakRef(el));
    return el;
  };
  if (globalThis.OffscreenCanvas) {
    const Native = globalThis.OffscreenCanvas;
    globalThis.OffscreenCanvas = new Proxy(Native, { construct(target, args) { const c = new target(...args); canvases.push(new WeakRef(c)); return c; } });
  }
  const canvasCensus = () => {
    let alive = 0, megapixels = 0, big = 0;
    for (let i = canvases.length - 1; i >= 0; i--) {
      const c = canvases[i].deref();
      if (!c) { canvases.splice(i, 1); continue; }
      alive++;
      const px = (c.width || 0) * (c.height || 0);
      megapixels += px / 1e6;
      if (px >= 1024 * 1024) big++;
    }
    return { alive, big, mb: Math.round(megapixels * 4 * 10) / 10 };
  };
  // (--shader-census) a shader's name and its programs; a deleted program's shaders that nobody deleted stay live
  const shaderInfo = new WeakMap();
  const deletedPrograms = new WeakSet();
  if (options.shaders) {
    for (const proto of [globalThis.WebGL2RenderingContext?.prototype, globalThis.WebGLRenderingContext?.prototype]) {
      if (!proto) continue;
      const source = proto.shaderSource, attach = proto.attachShader, removeProgram = proto.deleteProgram, removeShader = proto.deleteShader;
      proto.shaderSource = function (shader, text, ...rest) {
        const named = /#define SHADER_NAME ([^\n]+)/.exec(String(text));
        const head = named ? named[1].trim() : String(text).replace(/^\s*#version[^\n]*\n/, '').replace(/\s+/g, ' ').slice(0, 48);
        shaderInfo.set(shader, { name: head, programs: [] });
        return source.call(this, shader, text, ...rest);
      };
      proto.attachShader = function (program, shader, ...rest) {
        shaderInfo.get(shader)?.programs.push(new WeakRef(program));
        return attach.call(this, program, shader, ...rest);
      };
      proto.deleteProgram = function (program, ...rest) { if (program) deletedPrograms.add(program); return removeProgram.call(this, program, ...rest); };
      proto.deleteShader = function (shader, ...rest) { shaderInfo.delete(shader); return removeShader.call(this, shader, ...rest); };
    }
  }
  const shaderCensus = () => {
    const rows = new Map();
    for (const shader of live.shader) {
      const info = shaderInfo.get(shader);
      const programs = (info?.programs ?? []).map((r) => r.deref()).filter(Boolean);
      const state = !info?.programs.length ? 'unattached' : programs.some((p) => !deletedPrograms.has(p)) ? 'live-program' : 'program-deleted';
      const key = `${state}|${info?.name ?? '(no source)'}`;
      rows.set(key, (rows.get(key) ?? 0) + 1);
    }
    const byState = {};
    for (const [key, n] of rows) { const state = key.split('|')[0]; byState[state] = (byState[state] ?? 0) + n; }
    return { byState, top: [...rows].sort((a, b) => b[1] - a[1]).slice(0, 40) };
  };
  window.__GL_CENSUS = () => ({ live: Object.fromEntries(Object.entries(live).map(([k, s]) => [k, s.size])), created: { ...created }, released: { ...released }, canvas: canvasCensus(), bytes: (() => { try { return bytesCensus(); } catch (e) { return String(e); } })(),
    ...(options.shaders ? { shaders: shaderCensus() } : {}) });
}

/** In-page (--part-census): which earlier battles' world parts are alive, and the property paths from window to them. */
function partCensus() {
  const D = window.__DEBUG;
  const current = D?.world;
  const alive = [];
  const targets = new Map();
  for (const rec of window.__BR279_PARTS ?? []) {
    const row = { battle: rec.battle, map: rec.map };
    for (const [name, ref] of Object.entries(rec.parts)) {
      const o = ref?.deref();
      row[name] = !ref ? 'none' : !o ? 'collected' : (current && (o === current.group || o === current.groundOcclusion)) ? 'current' : 'alive';
      if (o && row[name] === 'alive' && !(current && rec.map === current.mapId)) targets.set(o, `b${rec.battle}.${name}`);
    }
    alive.push(row);
  }
  const paths = [];
  if (targets.size) {
    const seen = new Set();
    const queue = [[window, 'window']];
    seen.add(window);
    let visited = 0;
    const skip = new Set(['__BR279_PARTS', '__WORLD_REFS', '__BUFFER_CENSUS', '__BR279_HOLD']);
    while (queue.length && visited < 4_000_000 && paths.length < 40) {
      const [obj, path] = queue.shift();
      visited++;
      const visit = (value, label) => {
        if (!value || (typeof value !== 'object' && typeof value !== 'function')) return;
        if (targets.has(value)) { paths.push(`${targets.get(value)} <- ${path}${label}`); }
        if (seen.has(value)) return;
        if (ArrayBuffer.isView(value) || value instanceof ArrayBuffer || value instanceof Node && value !== document) return;
        seen.add(value);
        if (path.length < 600) queue.push([value, `${path}${label}`]);
      };
      try {
        if (obj instanceof Map) { let i = 0; for (const [k, v] of obj) { visit(k, `.<mapkey${i}>`); visit(v, `.<map:${String(typeof k === 'string' ? k : i).slice(0, 40)}>`); i++; } }
        else if (obj instanceof Set) { let i = 0; for (const v of obj) visit(v, `.<set${i++}>`); }
        if (Array.isArray(obj)) { for (let i = 0; i < obj.length; i++) visit(obj[i], `[${i}]`); continue; }
        for (const key of Reflect.ownKeys(obj)) {
          if (obj === window && skip.has(key)) continue;
          const d = Object.getOwnPropertyDescriptor(obj, key);
          if (!d || !('value' in d)) continue;
          visit(d.value, `.${String(key).slice(0, 60)}`);
        }
        const proto = Object.getPrototypeOf(obj);
        if (proto && proto !== Object.prototype && proto !== Function.prototype) visit(proto, '.<proto>');
      } catch { /* an exotic object */ }
    }
    paths.push(`(walked ${visited} objects)`);
  }
  return { alive, paths };
}

/** In-page (--buffer-census): large buffers and canvases by creation site and battle, held weakly. */
function installBufferCensus(minKb = 256) {
  const MIN = minKb * 1024;
  const records = []; const seen = new WeakSet();
  const site = (skip) => {
    const stack = String(new Error().stack ?? '').split('\n').slice(1 + skip);
    const frames = [];
    for (const line of stack) {
      const m = line.match(/at (?:(\S+) )?\(?(?:.*\/)?([^/\s)]+?):(\d+):(\d+)\)?$/);
      if (!m) continue;
      if (m[2].startsWith('pptr') || m[2] === '__puppeteer_evaluation_script__') continue;
      frames.push(`${m[1] ?? '?'}@${m[2].replace(/-[A-Za-z0-9_]{8}\.js$/, '')}:${m[4]}`);
      if (frames.length === 4) break;
    }
    return frames.join(' < ') || '(no stack)';
  };
  const battle = () => window.__BR279_BATTLE ?? 0;
  const interned = new Map(); const intern = (text) => { let t = interned.get(text); if (t === undefined) interned.set(text, t = text); return t; };
  const note = (buffer, how, skip) => {
    if (!buffer || seen.has(buffer) || !(buffer.byteLength >= MIN)) return;
    seen.add(buffer);
    records.push({ ref: new WeakRef(buffer), bytes: buffer.byteLength, battle: battle(), site: how ?? intern(site(skip)) });
  };
  // (roster-growth-279) owner tags: each battle's start tags the buffers its tank visuals draw (spec:<id>) and its world
  // draws (world:<map>); the Garage at boot tags its scene (garage). The first tag wins (a shared buffer keeps its first owner).
  const tags = new WeakMap();
  const tagRoot = (root, tag) => {
    let n = 0;
    root?.traverse?.((o) => {
      const g = o.geometry; if (!g) return;
      const arrays = [...Object.values(g.attributes ?? {}), g.index, ...Object.values(g.morphAttributes ?? {}).flat()]
        .map((a) => a?.array ?? a?.data?.array).filter(Boolean);
      for (const a of arrays) { const b = a.buffer; if (b && !tags.has(b)) { tags.set(b, tag); n++; } }
    });
    return n;
  };
  window.__BR279_TAG = () => {
    const D = window.__DEBUG; const out = {};
    for (const t of D?.game?.tanks ?? []) {
      const spec = t.specId ?? t.spec?.id ?? '?'; const v = t.visual;
      out[`spec:${spec}`] = (out[`spec:${spec}`] ?? 0) + tagRoot(v?.root ?? v?.group ?? (v?.isObject3D ? v : null), `spec:${spec}`);
    }
    if (D?.world?.group) out[`world:${D.world.mapId}`] = tagRoot(D.world.group, `world:${D.world.mapId}`);
    if (!(window.__BR279_BATTLE > 0) && D?.scene) out.garage = tagRoot(D.scene, 'garage');
    return out;
  };
  // (roster-growth-279) who holds an earlier battle's buffers: the alive records of battles before the current one, the
  // biggest `count`, searched from window by property (Maps, Sets, arrays, typed arrays' .buffer; closures are invisible)
  // (also the current battle's tank buffers and its canvases of 1 MB or more: what keeps the battle just left at the Garage)
  window.__BR279_BUFFER_OWNERS = (count = 12, minMb = 1) => {
    const now = window.__BR279_BATTLE ?? 0;
    const picked = records.map((r) => ({ r, b: r.ref.deref() })).filter(({ r, b }) => b && r.battle > 0 && r.battle < now && b.byteLength >= minMb * 1048576)
      .sort((x, y) => y.b.byteLength - x.b.byteLength).slice(0, count);
    const targets = new Map(picked.map(({ r, b }) => [b, `b${r.battle} ${(b.byteLength / 1048576).toFixed(1)}MB ${tags.get(b) ?? '-'} ${r.site.split(' < ').slice(0, 2).join(' < ')}`]));
    const specNow = records.map((r) => ({ r, b: r.ref.deref() })).filter(({ r, b }) => b && r.battle === now && String(tags.get(b) ?? '').startsWith('spec:'))
      .sort((x, y) => y.b.byteLength - x.b.byteLength).slice(0, count);
    for (const { r, b } of specNow) targets.set(b, `b${r.battle}-now ${(b.byteLength / 1048576).toFixed(2)}MB ${tags.get(b)} ${r.site.split(' < ').slice(0, 2).join(' < ')}`);
    const canvasNow = canvases.map((c) => ({ c, el: c.ref.deref() })).filter(({ c, el }) => el && c.battle === now && (el.width * el.height * 4) >= minMb * 1048576)
      .sort((x, y) => y.el.width * y.el.height - x.el.width * x.el.height).slice(0, count);
    for (const { c, el } of canvasNow) targets.set(el, `b${c.battle}-now canvas ${el.width}x${el.height} ${c.site.split(' < ').slice(0, 3).join(' < ')}`);
    const paths = []; const found = new Set();
    if (targets.size) {
      const seenObj = new Set([window]); const queue = [[window, 'window']]; let head = 0, visited = 0;
      const skip = new Set(['__BR279_PARTS', '__WORLD_REFS', '__BUFFER_CENSUS', '__BR279_HOLD', '__BR279_BUFFER_OWNERS', '__BR279_TAG']);
      while (head < queue.length && visited < 4_000_000 && paths.length < 60) {
        const [obj, path] = queue[head++]; visited++;
        const visit = (value, label) => {
          if (!value || (typeof value !== 'object' && typeof value !== 'function')) return;
          if (targets.has(value) && !(value instanceof ArrayBuffer)) { const key = `${targets.get(value)}|${path}${label}`; if (!found.has(key) && found.size < 200) { found.add(key); paths.push(`${targets.get(value)} <- ${path}${label}`); } return; }
          const buf = value instanceof ArrayBuffer ? value : ArrayBuffer.isView(value) ? value.buffer : null;
          if (buf) { if (targets.has(buf) && found.size < 200) { const key = `${targets.get(buf)}|${path}${label}`; if (!found.has(key)) { found.add(key); paths.push(`${targets.get(buf)} <- ${path}${label}`); } } return; }
          if (seenObj.has(value) || value instanceof Node && value !== document) return;
          seenObj.add(value);
          if (path.length < 700) queue.push([value, `${path}${label}`]);
        };
        try {
          if (obj instanceof Map) { let i = 0; for (const [k, v] of obj) { visit(k, `.<mapkey${i}>`); visit(v, `.<map:${String(typeof k === 'string' ? k : i).slice(0, 40)}>`); i++; } }
          else if (obj instanceof Set) { let i = 0; for (const v of obj) visit(v, `.<set${i++}>`); }
          if (Array.isArray(obj)) { for (let i = 0; i < obj.length; i++) visit(obj[i], `[${i}]`); continue; }
          for (const key of Reflect.ownKeys(obj)) {
            if (obj === window && skip.has(key)) continue;
            const d = Object.getOwnPropertyDescriptor(obj, key);
            if (!d || !('value' in d)) continue;
            visit(d.value, `.${String(key).slice(0, 60)}`);
          }
          const proto = Object.getPrototypeOf(obj);
          if (proto && proto !== Object.prototype && proto !== Function.prototype) visit(proto, '.<proto>');
        } catch { /* an exotic object */ }
      }
      paths.push(`(walked ${visited} objects)`);
    }
    return { targets: [...targets.values()], paths };
  };
  const bufferOf = (v) => (v instanceof ArrayBuffer ? v : ArrayBuffer.isView(v) && v.buffer instanceof ArrayBuffer ? v.buffer : null);
  for (const name of ['ArrayBuffer', 'Float32Array', 'Float64Array', 'Int8Array', 'Int16Array', 'Int32Array', 'Uint8Array',
    'Uint8ClampedArray', 'Uint16Array', 'Uint32Array', 'BigInt64Array', 'BigUint64Array']) {
    const Native = globalThis[name];
    if (typeof Native !== 'function') continue;
    const wrapped = new Proxy(Native, { construct(target, args, newTarget) {
      const made = Reflect.construct(target, args, newTarget === wrapped ? target : newTarget);
      const buffer = bufferOf(made);
      if (buffer && buffer.byteLength >= MIN && !seen.has(buffer)) note(buffer, null, 2);
      return made;
    } });
    try { Object.defineProperty(Native.prototype, 'constructor', { value: wrapped, writable: true, configurable: true }); } catch {}
    globalThis[name] = wrapped;
  }
  // buffers a worker sends (geometry and plans built off the page): scanned shallowly, tagged with the worker's script
  const scan = (value, how, depth) => {
    if (!value || typeof value !== 'object' || depth > 4) return;
    const buffer = bufferOf(value);
    if (buffer) { note(buffer, how, 0); return; }
    if (Array.isArray(value)) { for (let i = 0; i < Math.min(value.length, 4000); i++) scan(value[i], how, depth + 1); return; }
    if (value instanceof Map) { for (const v of value.values()) scan(v, how, depth + 1); return; }
    for (const key of Object.keys(value).slice(0, 400)) scan(value[key], how, depth + 1);
  };
  if (globalThis.Worker) {
    const NativeWorker = globalThis.Worker;
    globalThis.Worker = new Proxy(NativeWorker, { construct(target, args, newTarget) {
      const w = Reflect.construct(target, args, newTarget === globalThis.Worker ? target : newTarget);
      const how = `worker:${String(args[0]?.href ?? args[0] ?? '?').split('/').pop().replace(/-[A-Za-z0-9_]{8}\.js.*$/, '')}`;
      w.addEventListener('message', (event) => { try { scan(event.data, how, 0); } catch {} });
      return w;
    } });
  }
  const canvases = [];
  const createElement = Document.prototype.createElement;
  Document.prototype.createElement = function (tag, ...rest) {
    const el = createElement.call(this, tag, ...rest);
    if (String(tag).toLowerCase() === 'canvas') canvases.push({ ref: new WeakRef(el), battle: battle(), site: site(1) });
    return el;
  };
  if (globalThis.OffscreenCanvas) {
    const Native = globalThis.OffscreenCanvas;
    globalThis.OffscreenCanvas = new Proxy(Native, { construct(target, args, newTarget) {
      const c = Reflect.construct(target, args, newTarget === globalThis.OffscreenCanvas ? target : newTarget);
      canvases.push({ ref: new WeakRef(c), battle: battle(), site: site(1) });
      return c;
    } });
  }
  // (--mark-buffers=N, roster-growth-279, diagnostic) the largest live buffer and canvas of each of battle N's three
  // largest creation sites carry a marker (BR279Buf_<k>, BR279Canvas_<k>) a snapshot's retainer paths find
  window.__BUFFER_MARK = (wanted) => {
    const marked = [];
    const pick = (list, size, kind) => {
      const bySite = new Map();
      for (const r of list) {
        const v = r.ref.deref();
        if (!v || r.battle !== wanted) continue;
        const bytes = size(v);
        const best = bySite.get(r.site);
        const total = (best?.total ?? 0) + bytes;
        if (!best || bytes > best.bytes) bySite.set(r.site, { v, bytes, total, site: r.site, tag: kind === 'Buf' ? tags.get(v) ?? '' : '' });
        else best.total = total;
      }
      [...bySite.values()].sort((a, b) => b.total - a.total).slice(0, 3).forEach((m, k) => {
        const Marker = ({ [`BR279${kind}_${k + 1}`]: class {} })[`BR279${kind}_${k + 1}`];
        m.v.__br279Marker = new Marker();
        marked.push({ marker: `BR279${kind}_${k + 1}`, mb: Math.round(m.bytes / 104857.6) / 10, siteMb: Math.round(m.total / 104857.6) / 10, tag: m.tag, site: m.site });
      });
    };
    pick(records, (b) => b.byteLength, 'Buf');
    pick(canvases, (c) => (c.width || 0) * (c.height || 0) * 4, 'Canvas');
    return marked;
  };
  window.__BUFFER_CENSUS = (top = 25) => {
    const groups = new Map(); const byBattle = {}; let total = 0;
    const byTag = {};
    const add = (kind, battleOf, siteOf, bytes, tag = '') => {
      const key = `${kind}|${battleOf}|${tag}|${siteOf}`;
      let g = groups.get(key); if (!g) groups.set(key, g = { kind, battle: battleOf, tag, site: siteOf, count: 0, mb: 0 });
      g.count++; g.mb += bytes / 1048576;
      byBattle[`${kind}:${battleOf}`] = (byBattle[`${kind}:${battleOf}`] ?? 0) + bytes / 1048576;
      if (kind === 'buffer') {
        total += bytes / 1048576;
        const tk = `b${battleOf}:${(tag || '-').replace(/^spec:.*/, 'spec')}`;
        byTag[tk] = (byTag[tk] ?? 0) + bytes / 1048576;
        if (tag.startsWith('spec:')) { const sk = `specs:b${battleOf}`; (byTag[sk] ??= new Set()).add?.(tag); }
      }
    };
    let keep = 0;
    for (let i = 0; i < records.length; i++) {
      const b = records[i].ref.deref();
      if (!b) continue;
      records[keep++] = records[i];
      add('buffer', records[i].battle, records[i].site, b.byteLength, tags.get(b) ?? '');
    }
    records.length = keep;
    keep = 0;
    for (let i = 0; i < canvases.length; i++) {
      const c = canvases[i].ref.deref();
      if (!c) continue;
      canvases[keep++] = canvases[i];
      add('canvas', canvases[i].battle, canvases[i].site, (c.width || 0) * (c.height || 0) * 4);
    }
    canvases.length = keep;
    const round = (n) => Math.round(n * 10) / 10;
    return { bufferMb: round(total), byBattle: Object.fromEntries(Object.entries(byBattle).map(([k, v]) => [k, round(v)])),
      byTag: Object.fromEntries(Object.entries(byTag).map(([k, v]) => [k, v instanceof Set ? v.size : round(v)])),
      groups: [...groups.values()].sort((a, b) => b.mb - a.mb).slice(0, top).map((g) => ({ ...g, mb: round(g.mb) })) };
  };
}

/**
 * In-page (battle-retention-279, Main 2026-11-27: no CSM registry entry outlives its world): the registry entries each
 * battle's entry added (between the Garage sample before it and its start sample), and at each Garage-after-GC those of a
 * released world (an earlier battle on another map) still registered while nothing in the scene or the resident world
 * draws them. The raw registry and its undrawn total also count the Garage's cached tank and fx materials, legitimately.
 */
export function registryLedger(point, battle) {
  const D = window.__DEBUG;
  const shaders = D?.lighting?.csm?.shaders;
  if (!shaders) return null;
  const L = (window.__BR279_REG ??= { last: null, entries: [] });
  if (point === 'start') {
    const added = [];
    for (const material of shaders.keys()) if (!L.last || !L.last.has(material)) added.push(new WeakRef(material));
    L.entries.push({ battle, map: D?.world?.mapId ?? null, added });
    return { entryAdded: added.length };
  }
  L.last = new WeakSet(shaders.keys());
  if (point !== 'garage-after-gc' && point !== 'garage-boot-gc') return null;
  const drawn = new Set();
  const collect = (root) => root?.traverse?.((o) => {
    const m = o.material;
    if (Array.isArray(m)) for (const x of m) drawn.add(x); else if (m) drawn.add(m);
    if (o.customDepthMaterial) drawn.add(o.customDepthMaterial);
    if (o.customDistanceMaterial) drawn.add(o.customDistanceMaterial);
  });
  collect(D?.scene);
  collect(D?.world?.group);
  const current = D?.world?.mapId ?? null;
  // (v3 scope, Main 2026-11-27) world-owned entries only: a material holding a vehicle registration (__DEBUG
  // isVehicleMaterial, vehicles/materials.ts) is listed apart, every kind, never cut (the roster-growth card's lead)
  const isVehicle = typeof D?.isVehicleMaterial === 'function' ? D.isVehicleMaterial : null;
  const kindOf = (m) => `${m.type}:${m.name || (typeof m.customProgramCacheKey === 'function' ? String(m.customProgramCacheKey()).slice(0, 40) : '')}`;
  const stale = {};
  const pooled = {};
  const vehicle = {};
  let staleTotal = 0;
  let pooledTotal = 0;
  let vehicleTotal = 0;
  for (const entry of L.entries) {
    if (entry.battle >= battle || entry.map === current) continue;
    const kinds = {};
    let n = 0;
    for (const ref of entry.added) {
      const m = ref.deref();
      if (!m || !shaders.has(m) || drawn.has(m)) continue;
      // (v3, Main 2026-11-27) a page-lifetime pool's material (userData.cotPagePool, fx/pagePoolMaterial.ts) is counted
      // apart: not stale, but printed per pool so a pool that grows with the maps seen still shows
      const pool = m.userData?.cotPagePool;
      if (pool) { pooled[pool] = (pooled[pool] ?? 0) + 1; pooledTotal++; continue; }
      if (isVehicle?.(m)) {
        const key = `b${entry.battle}:${entry.map}`;
        const v = (vehicle[key] ??= { count: 0, kinds: {} });
        v.count++; vehicleTotal++;
        v.kinds[kindOf(m)] = (v.kinds[kindOf(m)] ?? 0) + 1;
        continue;
      }
      n++;
      const k = kindOf(m);
      kinds[k] = (kinds[k] ?? 0) + 1;
    }
    stale[`b${entry.battle}:${entry.map}`] = { count: n, kinds: Object.fromEntries(Object.entries(kinds).sort((a, b) => b[1] - a[1])) };
    staleTotal += n;
  }
  return { staleTotal, stale, pooledTotal, pooled, vehicleScope: Boolean(isVehicle), vehicleTotal, vehicle };
}

/**
 * Registry assertion v3 (Main 2026-11-27, registered before its run): at every Garage-after-GC no ledger entry is stale
 * unless a page-lifetime pool tagged it; the pool-tagged counts ride along per pool.
 */
export function registryV3(samples) {
  const rows = samples.filter((s) => s.point === 'garage-after-gc' && s.registry)
    .map((s) => ({ battle: s.battle, staleTotal: s.registry.staleTotal, pooled: s.registry.pooled ?? {}, vehicleTotal: s.registry.vehicleTotal ?? null, stale: s.registry.stale }));
  if (!rows.length) return { pass: null, note: 'no registry readings', rows };
  // a page without the vehicle check (a dist before it) counts vehicle entries as world ones: judged, but said
  if (samples.some((s) => s.registry && s.registry.vehicleScope === false)) return { pass: rows.every((r) => r.staleTotal === 0), note: 'no isVehicleMaterial on the page: vehicle entries counted as world', rows };
  return { pass: rows.every((r) => r.staleTotal === 0), rows };
}

/**
 * In-page (--scene-trace): every 250 ms, three's geometry count and the scene's objects; a tick that adds or removes 20+
 * objects records them grouped by up to three ancestor names, type and name (what a burst is made of, named without a
 * heap snapshot); and every rAF interval through the drive. window.__SCENE_TRACE() returns { ticks, bursts, raf }.
 */
function installSceneTrace(withScene) {
  const D = window.__DEBUG;
  const t0 = performance.now();
  const label = (o) => {
    const up = [];
    for (let p = o.parent, i = 0; p && i < 3; p = p.parent, i++) up.push(p.name || p.type);
    const g = o.geometry, mat = Array.isArray(o.material) ? o.material[0] : o.material;
    return `${up.reverse().join('/')} > ${o.type}:${o.name || '-'}${g ? ` geo:${g.type}${g.name ? `(${g.name})` : ''}` : ''}${mat ? ` mat:${mat.type}${mat.name ? `(${mat.name})` : ''}` : ''}`;
  };
  const group = (list) => {
    const m = new Map();
    for (const o of list) {
      const k = label(o);
      let e = m.get(k); if (!e) m.set(k, e = { k, n: 0, verts: 0, ud: null });
      e.n++; e.verts += o.geometry?.attributes?.position?.count ?? 0;
      if (!e.ud && o.userData && Object.keys(o.userData).length) { try { e.ud = JSON.stringify(o.userData, (key, v) => (typeof v === 'object' && v && key ? (Array.isArray(v) ? `[${v.length}]` : '{…}') : v)).slice(0, 160); } catch { e.ud = '?'; } }
    }
    return [...m.values()].sort((a, b) => b.n - a.n).slice(0, 25);
  };
  let prev = new Set();
  D?.scene?.traverse((o) => prev.add(o));
  const ticks = [], bursts = [], raf = [];
  let prevGeo = D?.renderer?.info?.memory?.geometries ?? 0;
  const timer = withScene && setInterval(() => {
    const now = new Set();
    D?.scene?.traverse((o) => now.add(o));
    const added = [], removed = [];
    for (const o of now) if (!prev.has(o)) added.push(o);
    for (const o of prev) if (!now.has(o)) removed.push(o);
    const geo = D?.renderer?.info?.memory?.geometries ?? 0;
    const t = Math.round(performance.now() - t0);
    const ds = D?.renderer?.domElement?.dataset ?? {};
    ticks.push([t, geo, now.size, added.length, removed.length, Number(ds.renderScale ?? NaN), Number(ds.dynScale ?? NaN), ds.perfTrim ?? null, ds.tierTrial ?? null, Number(ds.frameEmaMs ?? NaN)]);
    if (added.length >= 20 || removed.length >= 20 || Math.abs(geo - prevGeo) >= 40) {
      bursts.push({ t, geo, dGeo: geo - prevGeo, objects: now.size, added: added.length, removed: removed.length, addedBy: group(added), removedBy: group(removed),
        phase: D?.game?.phase ?? null });
    }
    prev = now; prevGeo = geo;
  }, 250);
  let last = performance.now();
  const frame = (ts) => { raf.push(Math.round((ts - last) * 100) / 100); last = ts; if (!window.__SCENE_TRACE_STOP) requestAnimationFrame(frame); };
  requestAnimationFrame((ts) => { last = ts; requestAnimationFrame(frame); });
  window.__SCENE_TRACE = () => { window.__SCENE_TRACE_STOP = true; if (timer) clearInterval(timer); return { ticks, bursts, raf }; };
}

/** rAF intervals -> p99 and freezes (the frame-time rule). */
export function frameStats(raf) {
  const xs = [...raf].sort((a, b) => a - b);
  const q = (p) => (xs.length ? xs[Math.min(xs.length - 1, Math.floor(p * xs.length))] : null);
  return { frames: raf.length, p50: q(0.5), p99: q(0.99), max: xs.at(-1) ?? null, freezes250: raf.filter((x) => x >= 250).length };
}

/** In-page, before boot (--alloc-trace): GL allocation bytes and draw calls per 250 ms bucket; big single allocations. */
function installAllocTrace() {
  const t0 = performance.now();
  const buckets = new Map(), big = [];
  // each frame's draws and vertices (rAF to rAF); the heaviest frames kept with their time
  let frameDraws = 0, frameVerts = 0;
  const heavy = [];
  const onFrame = () => {
    if (frameDraws) {
      heavy.push({ t: Math.round(performance.now() - t0), draws: frameDraws, verts: frameVerts });
      if (heavy.length > 64) { heavy.sort((a, b) => b.draws - a.draws); heavy.length = 32; }
    }
    frameDraws = 0; frameVerts = 0;
    requestAnimationFrame(onFrame);
  };
  requestAnimationFrame(onFrame);
  // each buffer's size (its last bufferData) and the buffer bound per target, so a bufferSubData knows the whole buffer it
  // writes into (ANGLE Metal may copy a whole in-use buffer on a sub-update)
  const sizeOf = new WeakMap(), bound = new Map(), subTouched = new Map(), idOf = new WeakMap(), firstSub = [];
  let nextId = 1;
  const bucket = () => {
    const k = Math.floor((performance.now() - t0) / 250);
    let b = buckets.get(k); if (!b) buckets.set(k, b = { k, bufMb: 0, bufCalls: 0, subMb: 0, texMb: 0, texCalls: 0, rbMb: 0, draws: 0 });
    return b;
  };
  const site = () => (new Error().stack ?? '').split('\n').slice(3, 7).map((l) => l.trim().replace(/^at /, '').replace(/\(?https?:\/\/[^/]+\/(assets\/)?/, '')).join(' < ').slice(0, 300);
  const bpp = (fmt) => ({ 0x881A: 8, 0x8814: 16, 0x822F: 4, 0x8230: 8, 0x822E: 4, 0x8229: 1, 0x822B: 2, 0x8D48: 1, 0x81A5: 2, 0x81A6: 4, 0x8CAC: 4, 0x88F0: 4, 0x8CAD: 8, 0x8C3A: 4, 0x8C3D: 4, 0x8058: 4, 0x8C43: 4 })[fmt] ?? 4;
  const note = (kind, mb, extra) => { if ((mb >= 2 || extra?.wholeMb >= 2) && big.length < 6000) big.push({ t: Math.round(performance.now() - t0), kind, mb: Math.round(mb * 10) / 10, ...extra, site: site() }); };
  for (const proto of [globalThis.WebGL2RenderingContext?.prototype, globalThis.WebGLRenderingContext?.prototype]) {
    if (!proto) continue;
    const wrap = (name, fn) => { const orig = proto[name]; if (typeof orig === 'function') proto[name] = function (...a) { fn(a); return orig.apply(this, a); }; };
    wrap('bindBuffer', (a) => { bound.set(a[0], a[1]); });
    wrap('bufferData', (a) => { const n = typeof a[1] === 'number' ? a[1] : (a[1]?.byteLength ?? 0); const buf = bound.get(a[0]); if (buf) sizeOf.set(buf, n); const b = bucket(); b.bufMb += n / 1048576; b.bufCalls++; note('bufferData', n / 1048576, { target: a[0] }); });
    wrap('bufferSubData', (a) => {
      const n = (a.length >= 5 && a[4] ? a[4] * (a[2]?.BYTES_PER_ELEMENT ?? 1) : a[2]?.byteLength ?? 0);
      const b = bucket(); b.subMb += n / 1048576; b.subCalls = (b.subCalls ?? 0) + 1;
      const buf = bound.get(a[0]), whole = buf ? sizeOf.get(buf) ?? 0 : 0;
      if (buf && !idOf.has(buf)) { idOf.set(buf, nextId++); if (whole >= 1048576) firstSub.push({ t: Math.round(performance.now() - t0), id: idOf.get(buf), wholeMb: Math.round(whole / 104857.6) / 10 }); }
      let seen = subTouched.get(b.k); if (!seen) subTouched.set(b.k, seen = new Set());
      if (buf && !seen.has(buf)) { seen.add(buf); b.subWholeMb = (b.subWholeMb ?? 0) + whole / 1048576; b.subBuffers = (b.subBuffers ?? 0) + 1; }
      if (whole >= 2 * 1048576) note('bufferSubData', n / 1048576, { wholeMb: Math.round(whole / 104857.6) / 10 });
    });
    wrap('texImage2D', (a) => { if (a.length >= 8) { const mb = a[3] * a[4] * bpp(a[2]) / 1048576; const b = bucket(); b.texMb += mb; b.texCalls++; note('texImage2D', mb, { w: a[3], h: a[4], fmt: a[2] }); } });
    wrap('texImage3D', (a) => { const mb = a[3] * a[4] * a[5] * bpp(a[2]) / 1048576; const b = bucket(); b.texMb += mb; b.texCalls++; note('texImage3D', mb, { w: a[3], h: a[4], d: a[5], fmt: a[2] }); });
    wrap('texStorage2D', (a) => { const mb = a[3] * a[4] * bpp(a[2]) * (a[1] > 1 ? 1.33 : 1) / 1048576; const b = bucket(); b.texMb += mb; b.texCalls++; note('texStorage2D', mb, { w: a[3], h: a[4], levels: a[1], fmt: a[2] }); });
    wrap('texStorage3D', (a) => { const mb = a[3] * a[4] * a[5] * bpp(a[2]) / 1048576; const b = bucket(); b.texMb += mb; b.texCalls++; note('texStorage3D', mb, { w: a[3], h: a[4], d: a[5], fmt: a[2] }); });
    wrap('renderbufferStorage', (a) => { const mb = a[2] * a[3] * bpp(a[1]) / 1048576; bucket().rbMb += mb; note('renderbufferStorage', mb, { w: a[2], h: a[3] }); });
    wrap('renderbufferStorageMultisample', (a) => { const mb = a[3] * a[4] * bpp(a[2]) * a[1] / 1048576; bucket().rbMb += mb; note('renderbufferStorageMS', mb, { w: a[3], h: a[4], samples: a[1] }); });
    // per draw: the vertices it submits (instanced: times its instances), summed a frame
    const vertsOf = { drawArrays: (a) => a[2], drawElements: (a) => a[1], drawRangeElements: (a) => a[3], drawArraysInstanced: (a) => a[2] * a[3], drawElementsInstanced: (a) => a[1] * a[4] };
    for (const d of Object.keys(vertsOf)) wrap(d, (a) => { const b = bucket(); b.draws++; const v = vertsOf[d](a) || 0; b.verts = (b.verts ?? 0) + v; frameDraws++; frameVerts += v; });
  }
  window.__ALLOC_TRACE = (fromMs = 0) => ({ buckets: [...buckets.values()].filter((b) => b.k * 250 >= fromMs).map((b) => ({ ...b, t: b.k * 250,
    bufMb: Math.round(b.bufMb * 100) / 100, subMb: Math.round(b.subMb * 100) / 100, subWholeMb: Math.round((b.subWholeMb ?? 0) * 100) / 100, texMb: Math.round(b.texMb * 100) / 100, rbMb: Math.round(b.rbMb * 100) / 100 })),
    big: big.filter((x) => x.t >= fromMs), firstSub, heavy: [...heavy].filter((x) => x.t >= fromMs).sort((a, b) => b.draws - a.draws).slice(0, 20) });
}

/** In-page (--subdata-probe): re-write unchanged floats in the largest world position buffers over `frames` frames. */
async function subdataProbe({ skip, count, frames, floats = 9, dispose = false, layout = null, buckets = 6, perBucket = 1, attrs = 'all', keep = false, verts = 36 }) {
  const D = window.__DEBUG, found = [], seen = new Set();
  // (layout: 'interleaved' | 'separate') a pipeline probe instead of writes: for each structure bucket's own material (the
  // `buckets` largest), a small mesh 12 m in front of the camera drawn for `frames` frames, then removed and disposed.
  // 'interleaved' is the fracture's layout (structureFracture interleavedOf: position, normal, then the bucket's other
  // attributes in one InterleavedBuffer, no aDamage); 'separate' is the bucket's own (its attributes, their array types)
  if (layout) {
    // three's own classes from its chunk (the page has no THREE global): the export whose prototype says what it is
    let IBuf = null, IBAttr = null;
    for (const r of performance.getEntriesByType('resource')) {
      if (!/three\.(core|module)-[^/]*\.js/.test(r.name)) continue;
      try {
        const mod = await import(r.name);
        // three marks its classes in the constructor (this.isInterleavedBuffer = true), not on the prototype: try the
        // side-effect-free candidates (a prototype with copyAt: the buffers) and read the instance
        const fns = Object.values(mod).filter((v) => typeof v === 'function' && v.prototype);
        for (const v of fns) {
          if (IBuf || typeof v.prototype.copyAt !== 'function') continue;
          try { const x = new v(new Float32Array(6), 3); if (x.isInterleavedBuffer && !x.isInstancedInterleavedBuffer) IBuf = v; } catch { /* not it */ }
        }
        if (IBuf) for (const v of fns) {
          if (IBAttr || typeof v.prototype.getComponent !== 'function') continue;
          try { const x = new v(new IBuf(new Float32Array(6), 3), 3, 0); if (x.isInterleavedBufferAttribute) IBAttr = v; } catch { /* not it */ }
        }
      } catch { /* not importable */ }
      if (IBuf && IBAttr) break;
    }
    if (layout === 'interleaved' && !(IBuf && IBAttr)) return { error: 'no InterleavedBuffer class found' };
    const buckets_ = [];
    (D.world?.group ?? D.scene).traverse((o) => {
      const g = o.geometry, a = g?.attributes?.position;
      if (o.isMesh && a?.isBufferAttribute && g.attributes.aDamage && !o.isBatchedMesh && !seen.has(g)) { seen.add(g); buckets_.push({ o, mb: a.array.byteLength / 1048576 }); }
    });
    buckets_.sort((x, y) => y.mb - x.mb);
    const cam = D.camera, fwd = cam.getWorldDirection(cam.position.clone()).multiplyScalar(12), at = cam.position.clone().add(fwd);
    // three's programs before the arm (a new GL program, or only a new pipeline for an existing one?)
    const progKeys = () => (D.renderer?.info?.programs ?? []).map((pr) => String(pr.cacheKey ?? pr.name ?? pr.id));
    // (layout: 'instanced' | 'batched') `perBucket` copies of one small mesh in the bucket's own layout drawn as ONE object:
    // an InstancedMesh (one draw a pass) with the bucket's material, or a BatchedMesh (multi-draw) with a world batch's own
    // material (its batching variant already drawn); the classes taken from objects already in the scene
    if (layout === 'instanced' || layout === 'batched') {
      let IM = null, BM = null, batchMat = null;
      D.scene.traverse((x) => { if (!IM && x.isInstancedMesh) IM = x.constructor; if (!BM && x.isBatchedMesh) { BM = x.constructor; batchMat = x.material; } });
      const bucket = buckets_[skip ?? 0]?.o;
      if (!bucket || (layout === 'instanced' && !IM) || (layout === 'batched' && !BM)) return { error: `no ${layout} class or bucket` };
      const src = bucket.geometry, n = Math.max(3, Math.round(verts / 3) * 3), g = new src.constructor();
      const BA = Object.getPrototypeOf(src.attributes.position).constructor;
      for (const k of Object.keys(src.attributes)) {
        const sa = src.attributes[k], arr = new sa.array.constructor(n * sa.itemSize);
        if (k === 'position') for (let v = 0; v < n; v++) { arr[v * 3] = (v % 3) * 0.3; arr[v * 3 + 1] = ((v / 3) | 0) * 0.05; }
        g.setAttribute(k, new BA(arr, sa.itemSize, sa.normalized));
      }
      const count = perBucket, Mat4 = D.scene.matrix.constructor, m4 = new Mat4();
      let obj;
      if (layout === 'instanced') {
        obj = new IM(g, bucket.material, count);
      } else {
        obj = new BM(count, n * 2, 0, batchMat);
        const id = obj.addGeometry(g);
        for (let i = 0; i < count; i++) obj.addInstance(id);
      }
      for (let i = 0; i < count; i++) { m4.makeTranslation(at.x + (i % 16) * 0.5, at.y + ((i / 16) | 0) * 0.4, at.z); obj.setMatrixAt(i, m4); }
      if (obj.instanceMatrix) obj.instanceMatrix.needsUpdate = true;
      obj.castShadow = true; obj.receiveShadow = true; obj.frustumCulled = false; obj.name = `probe-${layout}`;
      const before = new Set(progKeys());
      D.scene.add(obj);
      const frame = () => new Promise((done) => requestAnimationFrame(() => done()));
      for (let f = 0; f < frames; f++) await frame();
      obj.removeFromParent();
      if (keep) (window.__PROBE_KEEP ??= []).push(obj); else { obj.geometry?.dispose?.(); obj.dispose?.(); }
      const after = progKeys();
      return { layout, count, multiDraw: !!D.renderer?.extensions?.has?.('WEBGL_multi_draw'), newPrograms: after.filter((k) => !before.has(k)).map((k) => k.slice(0, 90)),
        material: `${(layout === 'batched' ? batchMat : bucket.material).type}`, bucket: bucket.name };
    }
    const made = [];
    const before = new Set(progKeys());
    // (perBucket) meshes a material; (attrs: 'pn') position and normal only; (keep) taken out of the scene but not disposed,
    // so a later arm cannot reuse what this one freed
    for (const { o } of buckets_.slice(skip ?? 0, (skip ?? 0) + buckets)) for (let rep = 0; rep < perBucket; rep++) {
      const src = o.geometry, n = Math.max(3, Math.round(verts / 3) * 3), Geometry = src.constructor, Mesh = o.constructor;
      const g = new Geometry();
      const names = attrs === 'pn' ? [] : Object.keys(src.attributes).filter((k) => k !== 'position' && k !== 'normal' && k !== 'aDamage');
      if (layout === 'interleaved') {
        const sizes = names.map((k) => src.attributes[k].itemSize), stride = 6 + sizes.reduce((x, y) => x + y, 0);
        const list = new Float32Array(n * stride);
        for (let v = 0; v < n; v++) { list[v * stride] = at.x + (v % 3) * 0.3; list[v * stride + 1] = at.y + ((v / 3) | 0) * 0.05; list[v * stride + 2] = at.z; list[v * stride + 5] = 1; }
        const buffer = new IBuf(list, stride);
        const IBA = IBAttr;
        g.setAttribute('position', new IBA(buffer, 3, 0)); g.setAttribute('normal', new IBA(buffer, 3, 3));
        let off = 6; names.forEach((k, i) => { g.setAttribute(k, new IBA(buffer, sizes[i], off)); off += sizes[i]; });
      } else {
        const BA = Object.getPrototypeOf(src.attributes.position).constructor;
        for (const k of Object.keys(src.attributes).filter((x) => attrs !== 'pn' || x === 'position' || x === 'normal')) {
          const sa = src.attributes[k], arr = new sa.array.constructor(n * sa.itemSize);
          if (k === 'position') for (let v = 0; v < n; v++) { arr[v * 3] = at.x + (v % 3) * 0.3; arr[v * 3 + 1] = at.y + ((v / 3) | 0) * 0.05; arr[v * 3 + 2] = at.z; }
          g.setAttribute(k, new BA(arr, sa.itemSize, sa.normalized));
        }
      }
      const m = new Mesh(g, o.material);
      m.castShadow = true; m.receiveShadow = true; m.frustumCulled = false; m.name = 'probe-layout';
      D.scene.add(m); made.push(m);
    }
    const frame = () => new Promise((done) => requestAnimationFrame(() => done()));
    for (let f = 0; f < frames; f++) await frame();
    for (const m of made) { m.removeFromParent(); if (!keep) m.geometry.dispose(); }
    if (keep) (window.__PROBE_KEEP ??= []).push(...made);
    const after = progKeys(), fresh = after.filter((k) => !before.has(k));
    return { layout, programsBefore: before.size, programsAfter: after.length, newPrograms: fresh.map((k) => k.slice(0, 90)), meshes: made.length, materials: made.map((m) => `${m.material.type}:${m.material.name || m.material.uuid.slice(0, 6)}`), buckets: buckets_.slice(skip ?? 0, (skip ?? 0) + buckets).map((b) => b.o.name) };
  }
  (D.world?.group ?? D.scene).traverse((o) => {
    const a = o.geometry?.attributes?.position;
    if (a?.isBufferAttribute && !seen.has(a) && a.array.byteLength >= 2 * 1048576) { seen.add(a); found.push({ o, a, mb: a.array.byteLength / 1048576 }); }
  });
  found.sort((x, y) => y.mb - x.mb);
  const pick = found.slice(skip, skip + count);
  const frame = () => new Promise((done) => requestAnimationFrame(() => done()));
  // (dispose) the geometry's GL buffers freed and uploaded again on its next draw: does that hand the copies back?
  if (dispose) for (const { o } of pick) o.geometry.dispose();
  for (let f = 0; f < frames; f++) {
    for (const { a } of pick) {
      const n = a.count * 3, w = Math.min(n, Math.ceil(floats / 3) * 3), start = Math.min(n - w, Math.floor(n / 6) * 3 + f * w);
      a.addUpdateRange(Math.max(0, start), w); a.needsUpdate = true;
    }
    await frame();
  }
  await frame(); await frame();
  return { candidates: found.length, picked: pick.map((p) => ({ name: p.o.name || p.o.type, mb: Math.round(p.mb * 10) / 10, visible: p.o.visible })) };
}

/** In-page (--update-sites): hook the BufferAttribute prototype's addUpdateRange (found through a drawn attribute). */
function installUpdateSites() {
  const D = window.__DEBUG;
  let proto = null;
  D.scene.traverse((o) => { const a = o.geometry?.attributes?.position; if (!proto && a?.isBufferAttribute && typeof a.addUpdateRange === 'function') proto = Object.getPrototypeOf(a); });
  if (!proto) return false;
  while (proto && !Object.prototype.hasOwnProperty.call(proto, 'addUpdateRange')) proto = Object.getPrototypeOf(proto);
  const orig = proto.addUpdateRange, t0 = performance.now(), sites = new Map(), events = [];
  proto.addUpdateRange = function (start, count) {
    const bytes = this.array?.byteLength ?? 0;
    if (bytes >= 2 * 1048576) {
      const frames = (new Error().stack ?? '').split('\n').slice(2, 5).map((l) => (l.match(/([^/\s(]+\.js):(\d+):(\d+)/) ?? []).slice(1).join(':'));
      const key = `${(bytes / 1048576).toFixed(1)}MB|${frames.join(' < ')}`;
      let e = sites.get(key); if (!e) sites.set(key, e = { key, calls: 0, floats: 0, firstMs: Math.round(performance.now() - t0) });
      e.calls++; e.floats += count; e.lastMs = Math.round(performance.now() - t0);
      if (events.length < 20000) events.push([Math.round(performance.now() - t0), Math.round(bytes / 104857.6) / 10, count]);
    }
    return orig.call(this, start, count);
  };
  window.__UPDATE_SITES = () => ({ sites: [...sites.values()].sort((a, b) => b.floats - a.floats), events });
  return true;
}

/**
 * In-page, after the drive: every live program's link status (ruinspires-gpu-step-279). The game turns three's
 * checkShaderErrors off for battles (deviceDiag.relaxShaderChecks: no wait on a link mid-fight) and routes boot's failures to
 * window.__GL_DIAG through onShaderError, so a broken program writes no console line and draws nothing; the link status read
 * once here costs the drive nothing. `compileBatched`: the world's batching variant of every plain mesh's material (what
 * the fracture batches draw) compiled first on a BatchedMesh of its own, with the scene's lights. `plant`: a hooked material whose vertex hook names an undeclared variable
 * under USE_BATCHING alone goes with them (the control: it must come back failed).
 */
export function shaderLinks({ compileBatched, plant }) {
  const D = window.__DEBUG, r = D.renderer, gl = r.getContext(), scene = D.scene;
  const out = { programs: 0, compiled: 0, failed: [], boot: (window.__GL_DIAG?.errors ?? []).slice(), planted: false };
  const madeMats = [];
  if (compileBatched || plant) {
    let batch = null;
    scene.traverse((x) => { if (!batch && x.isBatchedMesh) batch = x; });
    let BM = batch?.constructor;
    // the class itself, not a subclass with its own arguments (ArticulatedShadowBatch): the one whose prototype has addGeometry
    while (BM && !Object.prototype.hasOwnProperty.call(BM.prototype, 'addGeometry')) BM = Object.getPrototypeOf(BM);
    if (!BM) { out.error = 'no BatchedMesh in the scene to take the class from'; }
    else {
      // only what a BatchedMesh draws: the world's batching variant of each plain mesh's material (the fracture batches
      // take exactly these, fractureBatch.ts variantOf); the other batches' own materials are live programs, read below.
      // An instancing-only hook (vegetation's crowns read instanceMatrix bare) has no variant and is never batched.
      const mats = new Set();
      const variantOf = D.world?.batchVariantOf?.bind(D.world);
      if (compileBatched && !variantOf) out.error = 'no world.batchVariantOf to take the batched materials from';
      const add = (m) => { const v = m && variantOf?.(m); if (v) mats.add(v); };
      if (compileBatched && variantOf) scene.traverse((x) => {
        if (!x.isMesh || x.isBatchedMesh || x.isInstancedMesh) return;
        for (const m of Array.isArray(x.material) ? x.material : [x.material]) add(m);
        add(x.customDepthMaterial);
      });
      let planted = null;
      if (plant) {
        let base = null;
        scene.traverse((x) => { if (!base && x.isMesh && x.material?.isMeshStandardMaterial) base = x.material; });
        if (base) {
          planted = new base.constructor();
          planted.onBeforeCompile = (s) => { s.vertexShader = s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n#ifdef USE_BATCHING\n  transformed = cotPlantedUndeclared;\n#endif'); };
          planted.customProgramCacheKey = () => 'cot-planted-shader-error';
          planted.name = 'cot-planted';
          mats.add(planted);
          out.planted = true;
        }
      }
      const temp = new scene.constructor(), made = [];
      for (const m of mats) { const b = new BM(1, 3, 3, m); made.push(b); temp.add(b); }
      r.compile(temp, D.camera, scene);
      out.compiled = mats.size;
      madeMats.push(...mats);
      for (const b of made) { temp.remove(b); b.dispose(); }
    }
  }
  const progs = r.info.programs ?? [];
  out.programs = progs.length;
  // a failure is named by its material's custom key: three joins a program's key in its own order and puts the material's
  // customProgramCacheKey() last (WebGLPrograms getProgramCacheKey), so the head of a key names only the shader kind and
  // its defines (r9-plant's one failure read "(physical,STANDARD,...)" with the plant's key cut off past 80 characters)
  const keyed = new Map(); // custom key -> material name
  const keyOf = (m) => { if (!m || typeof m.customProgramCacheKey !== 'function') return; const k = String(m.customProgramCacheKey()); if (k && !keyed.has(k)) keyed.set(k, m.name || m.type || 'material'); };
  scene.traverse((x) => { for (const m of Array.isArray(x.material) ? x.material : [x.material]) keyOf(m); keyOf(x.customDepthMaterial); });
  for (const m of madeMats) keyOf(m);
  const nameOf = (p) => {
    const key = String(p.cacheKey ?? '');
    let best = null;
    for (const [k, name] of keyed) if (key.endsWith(`,${k}`) && (!best || k.length > best.k.length)) best = { k, name };
    return best ? `${best.name} [${best.k.replace(/\s+/g, ' ').slice(0, 80)}]` : `${p.name || 'program'} (key ...${key.slice(-80)})`;
  };
  for (const p of progs) {
    if (gl.getProgramParameter(p.program, gl.LINK_STATUS)) continue;
    const log = [gl.getProgramInfoLog(p.program), p.vertexShader && gl.getShaderInfoLog(p.vertexShader), p.fragmentShader && gl.getShaderInfoLog(p.fragmentShader)]
      .map((t) => String(t || '').trim()).filter(Boolean).join(' | ');
    out.failed.push(`${nameOf(p)}: ${log.slice(0, 300) || 'link failed (no info log)'}`);
  }
  return out;
}

/** In-page (--ab-at): one frame drawn as is and with the fracture's bodies as their own meshes, diffed (and the shadow maps). */
function abFrame(fault) {
  const D = window.__DEBUG, r = D.renderer, scene = D.scene, cam = D.camera, gl = r.getContext();
  let veil = null;
  scene.traverse((x) => { if (!veil && x.userData?.fractureBatch) veil = x; });
  if (!veil?.userData.fractureBatch) return { error: 'no fracture batch' };
  const PARKED = 1 << 27;
  const batchers = [], parked = [], batches = [];
  veil.traverse((x) => {
    if (x.userData?.fractureBatch) batchers.push(x.userData.fractureBatch);
    if (x.isBatchedMesh && /^fx-fracture-(bodies|settled)$/.test(x.name)) batches.push(x);
    else if (x.isMesh && x.layers.mask === PARKED) parked.push(x);
  });
  const audit = { problems: batchers.flatMap((b) => b.audit().problems) };
  const stats = { instances: batchers.reduce((n, b) => n + b.stats().instances, 0) };
  // the frame from a camera 22 m off the bodies' middle, toward the view's own camera and a little above, looking at them
  // (from the player's spawn a fracture's bodies cover a few pixels; the cascades are those the frame's lighting fitted,
  // the same for both renders)
  let view = cam, focus = null;
  if (parked.length) {
    const V = cam.position.constructor, c = new V(), p = new V();
    for (const m of parked) c.add(p.setFromMatrixPosition(m.matrixWorld));
    c.multiplyScalar(1 / parked.length);
    view = cam.clone();
    const back = new V().subVectors(cam.position, c).setY(0);
    if (back.lengthSq() < 1e-6) back.set(0, 0, 1);
    view.position.copy(c).addScaledVector(back.normalize(), 22);
    view.position.y = c.y + 8;
    view.lookAt(c);
    view.updateMatrixWorld(true);
    focus = [Math.round(c.x * 10) / 10, Math.round(c.y * 10) / 10, Math.round(c.z * 10) / 10];
  }
  const w = gl.drawingBufferWidth, h = gl.drawingBufferHeight;
  const csm = D.lighting?.csm?.lights ?? [];
  const readShadows = () => csm.map((l) => {
    const rt = l.shadow?.map; if (!rt?.width) return null;
    const px = new Uint8Array(rt.width * rt.height * 4);
    try { r.readRenderTargetPixels(rt, 0, 0, rt.width, rt.height, px); } catch { return null; }
    return px;
  });
  // every cascade drawn again for each render (the game schedules its cascades itself: a manual render would sample the
  // game frame's maps, the same for both)
  const shot = () => { for (const l of csm) if (l.shadow) l.shadow.needsUpdate = true; r.setRenderTarget(null); r.render(scene, view); const px = new Uint8Array(w * h * 4); gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px); return { px, shadows: readShadows() }; };
  // (--ab-fault) the gate's control: every instance 5 cm off where its mesh stands
  const moved = [];
  if (fault) for (const b of batches) for (let i = 0; i < b.maxInstanceCount; i++) {
    try { b.getGeometryIdAt(i); } catch { continue; }
    const m = new D.scene.matrix.constructor(); b.getMatrixAt(i, m); moved.push([b, i, m.clone()]); m.elements[13] += 0.05; b.setMatrixAt(i, m);
  }
  const A = shot();
  for (const m of parked) m.layers.mask = 1;
  for (const b of batches) b.visible = false;
  const B = shot();
  // the noise floor: the same plain frame with the parked meshes drawn in the reverse order (renderOrder among themselves):
  // what an order of draws alone changes (coplanar pieces' depth ties), the measure a batch's own order is judged against
  const order = parked.map((m) => m.renderOrder);
  parked.forEach((m, i) => { m.renderOrder = parked.length - i; });
  const C = shot();
  parked.forEach((m, i) => { m.renderOrder = order[i]; });
  for (const m of parked) m.layers.mask = PARKED;
  for (const b of batches) b.visible = true;
  for (const [b, i, m] of moved) b.setMatrixAt(i, m);
  const diff = (a, b) => {
    let n = 0, max = 0, sum = 0;
    for (let i = 0; i < a.length; i++) { const d = Math.abs(a[i] - b[i]); if (d > max) max = d; if (d > 2) n++; sum += d; }
    return { changed: n, max, mean: Math.round((sum / a.length) * 1e4) / 1e4 };
  };
  // a small view of each image and of the difference, for the eye
  const thumb = (px, mode) => {
    const c = document.createElement('canvas'); const sw = 480, sh = Math.round(480 * h / w); c.width = sw; c.height = sh;
    const ctx = c.getContext('2d'); const img = ctx.createImageData(sw, sh);
    for (let y = 0; y < sh; y++) for (let x = 0; x < sw; x++) {
      const sx = Math.floor(x * w / sw), sy = h - 1 - Math.floor(y * h / sh), si = (sy * w + sx) * 4, di = (y * sw + x) * 4;
      if (mode === 'diff') { const d = Math.min(255, 8 * Math.max(Math.abs(A.px[si] - B.px[si]), Math.abs(A.px[si + 1] - B.px[si + 1]), Math.abs(A.px[si + 2] - B.px[si + 2]))); img.data[di] = d; img.data[di + 1] = d; img.data[di + 2] = d; }
      else { img.data[di] = px[si]; img.data[di + 1] = px[si + 1]; img.data[di + 2] = px[si + 2]; }
      img.data[di + 3] = 255;
    }
    ctx.putImageData(img, 0, 0);
    return c.toDataURL('image/png');
  };
  const shadowDiffs = A.shadows.map((s, i) => (s && B.shadows[i] ? diff(s, B.shadows[i]) : null));
  // each batch's material against the plain material of a mesh it draws: every scalar, colour and vector property, and
  // the two compiled programs' sources less the batching lines (what a variant could draw differently)
  const materialDiffs = [];
  const props = r.properties;
  const sourceOf = (m) => {
    const prog = props.get(m)?.currentProgram;
    if (!prog?.vertexShader || !prog?.fragmentShader) return null;
    const strip = (t) => (t ?? '').split('\n').filter((l) => !/BATCHING|batchingMatrix|batchId|getBatchingMatrix|batchingTexture|batchingIdTexture|getIndirectIndex|batchingColor/i.test(l)).join('\n');
    return { vs: strip(gl.getShaderSource(prog.vertexShader.__gl ?? prog.vertexShader)), fs: strip(gl.getShaderSource(prog.fragmentShader.__gl ?? prog.fragmentShader)), key: String(prog.cacheKey ?? '').slice(0, 60) };
  };
  for (const b of batches) {
    const variant = b.material;
    const plainMesh = parked.find((m) => !Array.isArray(m.material) && (m.material.userData?.propsKind ?? null) === (variant.userData?.propsKind ?? '?'));
    if (!plainMesh) continue;
    const plain = plainMesh.material, diffs = [];
    for (const k of Object.keys(plain)) {
      const a = plain[k], v = variant[k];
      if (typeof a === 'number' || typeof a === 'boolean' || typeof a === 'string') { if (a !== v && k !== 'uuid' && k !== 'id' && k !== 'version') diffs.push(`${k}: ${a} vs ${v}`); }
      else if (a && typeof a.toArray === 'function' && v && typeof v.toArray === 'function') { if (JSON.stringify(a.toArray()) !== JSON.stringify(v.toArray())) diffs.push(`${k}: ${JSON.stringify(a.toArray())} vs ${JSON.stringify(v.toArray())}`); }
      else if (a && a.isTexture) { if (a !== v) diffs.push(`${k}: texture ${a.uuid.slice(0, 6)} vs ${v?.uuid?.slice(0, 6)}`); }
    }
    const sa = sourceOf(plain), sb = sourceOf(variant);
    let src = 'not compiled';
    if (sa && sb) {
      const lines = (x) => new Set(x.split('\n'));
      const onlyPlain = [...lines(sa.fs)].filter((l) => !lines(sb.fs).has(l)).concat([...lines(sa.vs)].filter((l) => !lines(sb.vs).has(l)));
      const onlyVariant = [...lines(sb.fs)].filter((l) => !lines(sa.fs).has(l)).concat([...lines(sb.vs)].filter((l) => !lines(sa.vs).has(l)));
      src = `${onlyPlain.length} lines only in the plain program, ${onlyVariant.length} only in the variant's` + (onlyPlain.length + onlyVariant.length ? `: ${JSON.stringify({ plain: onlyPlain.slice(0, 6), variant: onlyVariant.slice(0, 6) }).slice(0, 900)}` : '');
    }
    materialDiffs.push({ batch: b.name, kind: variant.userData?.propsKind, props: diffs.slice(0, 10), source: src });
  }
  return { size: [w, h], focus, parked: parked.length, batches: batches.length, instances: stats.instances, audit: audit.problems.slice(0, 8), fault: !!fault,
    main: diff(A.px, B.px), noise: diff(B.px, C.px), shadows: shadowDiffs, materials: materialDiffs, thumbs: { batched: thumb(A.px), plain: thumb(B.px), diff: thumb(null, 'diff') } };
}

/** footprint(1) categories text -> { category: dirty MB } (the largest 14). */
export function parseFootprintCategories(text) {
  const unit = { B: 1 / 1048576, KB: 1 / 1024, MB: 1, GB: 1024 };
  const out = [];
  for (const line of String(text).split('\n')) {
    const m = line.match(/^\s*([\d.]+)\s+(B|KB|MB|GB)\s+[\d.]+\s+(?:B|KB|MB|GB)\s+[\d.]+\s+(?:B|KB|MB|GB)\s+\d+\s+(.+?)\s*$/);
    if (m && m[3] !== 'TOTAL') out.push([m[3], Math.round(Number(m[1]) * unit[m[2]] * 10) / 10]);
  }
  return Object.fromEntries(out.sort((a, b) => b[1] - a[1]).slice(0, 14));
}

/** In-page: the game's own counts and its residency. */
function gameCounts() {
  const D = window.__DEBUG;
  const r = D?.renderer;
  let objects = 0;
  D?.scene?.traverse(() => { objects++; });
  const copy = (value) => { try { return JSON.parse(JSON.stringify(value ?? null)); } catch { return null; } };
  return {
    phase: D?.game?.phase ?? null, geometries: r?.info?.memory?.geometries ?? null, textures: r?.info?.memory?.textures ?? null,
    programs: r?.info?.programs?.length ?? null, sceneObjects: objects, gl: window.__GL_CENSUS?.() ?? null,
    worldCacheIds: copy(D?.worldCacheIds), pedestalCacheIds: copy(D?.pedestalCacheIds)?.length ?? null,
    battleVisualPool: copy(D?.battleVisualPool),
    // the lighting rig's CSM shader registry (a Map of every material it patched; lighting.ts releaseCsmShaderMaterial)
    csmShaders: D?.lighting?.csm?.shaders?.size ?? null,
    // (battle-retention-279, Main 2026-11-27: no registry entry outlives its world) the registry's materials no mesh in the
    // scene or the resident world draws: an entry orphaned by a released world, or one registered for nothing
    ...(() => {
      const shaders = D?.lighting?.csm?.shaders;
      if (!shaders) return { csmOrphans: null };
      const drawn = new Set();
      const collect = (root) => root?.traverse?.((o) => {
        const m = o.material;
        if (Array.isArray(m)) for (const x of m) drawn.add(x); else if (m) drawn.add(m);
        if (o.customDepthMaterial) drawn.add(o.customDepthMaterial);
        if (o.customDistanceMaterial) drawn.add(o.customDistanceMaterial);
      });
      collect(D?.scene);
      collect(D?.world?.group);
      const orphans = [];
      for (const material of shaders.keys()) if (!drawn.has(material)) orphans.push(material);
      const kinds = {};
      for (const m of orphans) { const k = `${m.type}:${m.name || (typeof m.customProgramCacheKey === 'function' ? String(m.customProgramCacheKey()).slice(0, 40) : '')}`; kinds[k] = (kinds[k] ?? 0) + 1; }
      return { csmOrphans: orphans.length, csmOrphanKinds: Object.fromEntries(Object.entries(kinds).sort((a, b) => b[1] - a[1]).slice(0, 8)) };
    })(),
    worlds: (window.__WORLD_REFS ?? []).map(({ battle, ref }) => {
      const world = ref.deref();
      return { battle, state: !world ? 'collected' : world === D?.world ? 'current' : 'alive' };
    }),
  };
}

/**
 * Main's retention rule (2026-11-27, replacing the single-point battle-3 reading, which ±200 MB of footprint noise could
 * cross): RETAINS when the least-squares slope of the Garage-after-GC renderer over the battles is positive and more than
 * `perBattle` (5 %) of battle 1's reading per battle, over at least `minBattles` (6) battles.
 */
export function slopeRule(samples, { key = 'rendererMb', perBattle = 0.05, minBattles = 6 } = {}) {
  const rows = samples.filter((s) => s.point === 'garage-after-gc' && s.battle >= 1);
  const n = rows.length;
  if (n < 2) return { key, n, result: 'NOT MEASURED' };
  const xs = rows.map((r) => r.battle), ys = rows.map((r) => r[key]);
  const mx = xs.reduce((a, b) => a + b, 0) / n, my = ys.reduce((a, b) => a + b, 0) / n;
  let sxy = 0, sxx = 0;
  for (let i = 0; i < n; i++) { sxy += (xs[i] - mx) * (ys[i] - my); sxx += (xs[i] - mx) ** 2; }
  const slope = sxy / sxx, first = rows.find((r) => r.battle === 1)?.[key] ?? ys[0];
  const slopePct = Math.round((slope / first) * 1000) / 10;
  const result = n < minBattles ? `TOO FEW (${n} < ${minBattles})` : slope > 0 && slope / first > perBattle ? 'RETAINS' : 'FLAT';
  return { key, n, slopeMbPerBattle: Math.round(slope * 10) / 10, slopePct, limitPct: perBattle * 100, result };
}

/**
 * The ruin-fire rule (pre-registered with Main, 2026-11-27, the Ruinspires guard trips): over one battle's drive sampled every
 * few seconds, the most the renderer and the GPU process reach stays within `boundMb` (600) of their reading 10 s into the
 * drive (the first fire sample at or after 10 s). A guard trip ends the run (exit 86) and fails it outside this function.
 */
export function ruinFireRule(samples, { boundMb = 600, baseS = 10 } = {}) {
  const fire = samples.filter((s) => s.point === 'fire');
  const base = fire.find((s) => s.driveS >= baseS);
  if (!base) return { pass: false, why: 'no fire sample at 10 s' };
  const rows = ['rendererMb', 'gpuMb', 'treeMb', 'jsHeapUsedMb'].map((key) => {
    const max = Math.max(...fire.map((s) => s[key]));
    return { key, baseMb: base[key], maxMb: max, growthMb: Math.round((max - base[key]) * 10) / 10 };
  });
  const judged = rows.filter((r) => r.key === 'rendererMb' || r.key === 'gpuMb');
  return { boundMb, baseAtS: base.driveS, shots: fire[fire.length - 1]?.shots ?? 0, rows, pass: judged.every((r) => r.growthMb <= boundMb) };
}

/**
 * The repeat-roster bound rule (pre-registered with Main, 2026-11-27, for the V8 growth; the class rule: every cache keyed by
 * a tank spec or id has a stated bound or is released at the Garage). Battles 1..N each field 13 opponents new to the run;
 * each later lap of N battles fields battles 1..N's rosters again (`laps` k >= 2; 2 unless the run is longer). PASS when
 * both hold, on the Garage-after-GC readings:
 *   - new specs: the renderer and the GPU process after battle N within `band` (10 %) of battle 1's;
 *   - repeats: the JS heap after the last lap's end (battle kN) within max(`heapMb` 8 MB, `heapPct` 3 %) (the pinned live runs moved ±4 MB a battle) of the lap
 *     before's end ((k-1)N; battle N when k = 2), and the renderer and GPU after battle kN within `band` of battle (k-1)N's.
 * The JS heap is not judged over the new-spec half: a family's code and spec data load on its first battle, once. With k > 2
 * the repeat half reads the last lap against the one before it (battle-growth-281, Main 2026-12-02: a run's steady state, the
 * shape of its J2' rule), so a growth the second lap still settles is not read as retention.
 */
export function repeatRule(samples, n, { band = 0.10, heapMb = 8, heapPct = 0.03, laps = 2 } = {}) {
  if (!(Number.isInteger(laps) && laps >= 2)) return { pass: false, error: `laps must be a whole number >= 2 (got ${laps})` };
  const g = (k) => samples.find((s) => s.point === 'garage-after-gc' && s.battle === k);
  // a: battle 1; e: the first lap's end (N); b: the lap before the last's end ((k-1)N, = e when k = 2); c: the last lap's end (kN)
  const a = g(1), e = g(n), b = g((laps - 1) * n), c = g(laps * n);
  if (!a || !e || !b || !c) return { pass: false, error: 'missing Garage-after-GC rows' };
  const pct = (x, y) => Math.round(((y - x) / x) * 1000) / 10;
  const heapLimit = Math.max(heapMb, b.jsHeapUsedMb * heapPct);
  const rows = [
    { half: 'new', key: 'rendererMb', fromMb: a.rendererMb, toMb: e.rendererMb, risePct: pct(a.rendererMb, e.rendererMb), pass: e.rendererMb <= a.rendererMb * (1 + band) },
    { half: 'new', key: 'gpuMb', fromMb: a.gpuMb, toMb: e.gpuMb, risePct: pct(a.gpuMb, e.gpuMb), pass: e.gpuMb <= a.gpuMb * (1 + band) },
    { half: 'repeat', key: 'jsHeapUsedMb', fromBattle: (laps - 1) * n, toBattle: laps * n, fromMb: b.jsHeapUsedMb, toMb: c.jsHeapUsedMb, riseMb: Math.round((c.jsHeapUsedMb - b.jsHeapUsedMb) * 10) / 10, limitMb: Math.round(heapLimit * 10) / 10, pass: c.jsHeapUsedMb - b.jsHeapUsedMb <= heapLimit },
    { half: 'repeat', key: 'rendererMb', fromMb: b.rendererMb, toMb: c.rendererMb, risePct: pct(b.rendererMb, c.rendererMb), pass: c.rendererMb <= b.rendererMb * (1 + band) },
    { half: 'repeat', key: 'gpuMb', fromMb: b.gpuMb, toMb: c.gpuMb, risePct: pct(b.gpuMb, c.gpuMb), pass: c.gpuMb <= b.gpuMb * (1 + band) },
  ];
  return { n, laps, band, rows, pass: rows.every((r) => r.pass) };
}

/**
 * (battle-retention-279, Main 2026-11-27) The run's judgement. A run that took a heap snapshot is diagnostic, never judged:
 * a snapshot raises the renderer's own footprint by ~1.5-3 GB for the rest of the page's life (278: two snapshots read as
 * +1.7 GB retention steps), so its readings answer "what holds this", never "does it retain". Otherwise the run's rule:
 * the ruin-fire rule (one battle with a drive), the repeat-roster rule (--repeat-after) or the band.
 */
/** (--tank-retainers) In the page before a leave: a marker instance (class BR279Tank<Kind><battle>) on each battle tank's root,
 *  up to 4 of its meshes' geometries and each distinct texture its materials draw, each also held by a WeakRef. Battle
 *  geometry sharing reads userData only at build, so a marker planted at the end of the battle changes nothing drawn. */
export function plantTankMarkers(battle) {
  const make = (kind) => { const C = ({ [`BR279Tank${kind}${battle}`]: class {} })[`BR279Tank${kind}${battle}`]; return C; };
  const Root = make('Root'), Geometry = make('Geometry'), Paint = make('Paint');
  const refs = (window.__BR279_TANK_REFS ??= []);
  const counts = { Root: 0, Geometry: 0, Paint: 0 };
  const player = window.__DEBUG.game.player;
  for (const tank of window.__DEBUG.game.tanks) {
    const root = tank.visual?.root;
    if (!root || tank === player) continue;
    const mark = (target, kind, C) => { target.userData.__br279 = new C(); refs.push({ battle, kind, spec: tank.specId, ref: new WeakRef(target) }); counts[kind]++; };
    mark(root, 'Root', Root);
    let geometries = 0; const textures = new Set();
    root.traverse((o) => {
      if (o.geometry && geometries < 4 && !o.geometry.userData.__br279) { mark(o.geometry, 'Geometry', Geometry); geometries++; }
      for (const m of [o.material].flat()) if (m) for (const k of ['map', 'roughnessMap', 'normalMap']) if (m[k]?.isTexture) textures.add(m[k]);
    });
    for (const t of textures) if (!t.userData.__br279) mark(t, 'Paint', Paint);
  }
  return counts;
}

/** (--alloc-sampling) A sampling heap profile's live bytes by allocation stack (the top 4 frames), largest first. */
export function allocSites(profile) {
  const by = new Map();
  let total = 0;
  const walk = (node, frames) => {
    const f = node.callFrame;
    const here = f.functionName || f.url ? [`${f.functionName || '(anon)'}@${(f.url || '').split('/').pop()}:${f.lineNumber + 1}`, ...frames] : frames;
    if (node.selfSize) {
      const key = here.slice(0, 4).join(' < ') || '(root)';
      by.set(key, (by.get(key) ?? 0) + node.selfSize);
      total += node.selfSize;
    }
    for (const c of node.children ?? []) walk(c, here);
  };
  walk(profile.head, []);
  return { total, top: [...by].map(([stack, bytes]) => ({ stack, bytes })).sort((a, b) => b.bytes - a.bytes).slice(0, 200) };
}

/** (--drawn-pair, D v2) Two runs' captures at one battle: the interior changes (away from any unstable pixel) in the world,
 *  the frame's lower three quarters, and the step of the sky's mean luminance, its top quarter (the sky varies run to run). */
export function drawnRegions(x, y, read) {
  const [a1, a2] = x.files.map(read);
  const [b1, b2] = y.files.map(read);
  const W = a1.width, H = a1.height, cut = (H / 4) | 0;
  const { classes } = compareCaptureSet(a1.data, a2.data, b1.data, b2.data, 1);
  const world = classes.slice();
  world.fill(0, 0, cut * W);
  const w = interiorChanges(world, W, H, a1.data, b1.data);
  const sky = (d) => { let sum = 0; for (let p = 0; p < cut * W; p++) sum += d[p]; return sum / (cut * W); };
  const skyDelta = Math.abs((sky(b1.data) + sky(b2.data)) / 2 - (sky(a1.data) + sky(a2.data)) / 2);
  return { wCount: w.count, wMax: w.max, skyDelta: Math.round(skyDelta * 100) / 100 };
}

/**
 * (roster-growth-279, PASS-RULE D v2, registered with Main 2026-11-28) A release that rebuilds a world draws what the kept
 * world drew. Four drawn runs at `battle` (on battle 1's map): two BASE runs that kept the world, FIX that rebuilt it, and
 * the control (FIX with part of the world hidden). The noise is BASE against BASE; for each BASE run, FIX against it must
 * have world interior changes <= noise + 200, a largest world step <= max(noise, 20) and a sky step <= 2 levels. The
 * control must fail the world count against each BASE run, else the receipt is invalid.
 */
export function drawnVerdict({ baseA, baseB, fix, control }, read, battle = 2) {
  const at = (run) => run?.find((d) => d.battle === battle);
  const [A, B, F, C] = [baseA, baseB, fix, control].map(at);
  const pre = !A || !B || !F || !C ? `needs battle ${battle} in all four runs`
    : new Set([A, B, F, C].map((d) => d.map)).size !== 1 ? 'the four runs drew different maps'
    : A.sameWorldAsBattle1 !== true || B.sameWorldAsBattle1 !== true ? 'a BASE run rebuilt: the pair does not separate them'
    : F.sameWorldAsBattle1 !== false ? 'FIX kept the world: nothing was released'
    : !C.controlHidden?.n ? 'the control hid nothing' : null;
  if (pre) return { pass: false, why: pre };
  const noise = drawnRegions(A, B, read);
  const bar = { count: noise.wCount + 200, step: Math.max(noise.wMax, 20), sky: 2 };
  const judge = (run) => [A, B].map((X) => {
    const r = drawnRegions(X, run, read);
    return { ...r, fails: [r.wCount > bar.count && 'W count', r.wMax > bar.step && 'W step', r.skyDelta > bar.sky && 'sky'].filter(Boolean) };
  });
  const controlRows = judge(C);
  const fixRows = judge(F);
  const controlFails = controlRows.every((r) => r.fails.includes('W count'));
  const fixWithin = fixRows.every((r) => !r.fails.length);
  return { pass: controlFails && fixWithin, why: !controlFails ? 'the control did not fail the world count: receipt invalid'
    : !fixWithin ? 'FIX outside the BASE-against-BASE noise' : null, battle, noise, bar, fix: fixRows, control: controlRows };
}

/** (--drawn-pair=<base a>,<base b>,<fix>,<control>) Reads the four drawn runs' <out>/<label>.json and decides D v2. */
export function drawnPair(o) {
  const labels = o.drawnPair.split(',');
  if (labels.length !== 4) throw new Error(`${TOOL}: --drawn-pair=<base a>,<base b>,<fix>,<control>`);
  const [baseA, baseB, fix, control] = labels.map((l) => JSON.parse(readFileSync(join(o.out, `${l}.json`), 'utf8')).drawn ?? []);
  const verdict = drawnVerdict({ baseA, baseB, fix, control }, (f) => decodeLum(readFileSync(f)));
  log(`drawn verdict ${labels.join(' ')}: ${JSON.stringify(verdict)}`);
  return { verdict };
}

export function judgement(o, samples, ruinRule = null) {
  if (o.snapshots?.length) {
    return { diagnostic: true, judged: false, note: `diagnostic, not judged (--snapshots=${o.snapshots.join(',')}: a heap snapshot inflates the renderer it measures)` };
  }
  if (o.tankRetainers) return { diagnostic: true, judged: false, note: 'diagnostic, not judged (--tank-retainers takes heap snapshots)' };
  if (o.snapshotIfAlive) return { diagnostic: true, judged: false, note: 'diagnostic, not judged (--snapshot-if-alive takes a heap snapshot)' };
  if (o.lateGag) return { diagnostic: true, judged: false, note: 'diagnostic, not judged (--late-gag adds GCs and a wait at every Garage)' };
  if (o.pressure) return { diagnostic: true, judged: false, note: 'diagnostic, not judged (--pressure purges the allocators every later reading measures)' };
  if (o.allocSampling != null) return { diagnostic: true, judged: false, note: 'diagnostic, not judged (--alloc-sampling profiles the heap it measures)' };
  if (o.drawnView) return { diagnostic: true, judged: false, note: 'a drawn receipt: its memory is not judged (the captures freeze and hide the battle)' };
  if (o.battles === 1 && ruinRule) return { pass: ruinRule.pass, ruin: true };
  return o.repeatAfter ? repeatRule(samples, o.repeatAfter, { band: o.band, laps: o.battles / o.repeatAfter }) : bandVerdict(samples, o.band, o.battles);
}

/** The verdict: each reading after the last battle against battle 1's, within `band`. */
export function bandVerdict(samples, band = 0.10, battles = null) {
  const gcRows = samples.filter((s) => s.point === 'garage-after-gc');
  const first = gcRows.find((s) => s.battle === 1);
  const last = battles ? gcRows.find((s) => s.battle === battles) : gcRows[gcRows.length - 1];
  if (!first || !last || first === last) return { pass: false, error: 'missing Garage-after-GC rows', rows: [] };
  const rows = ['rendererMb', 'gpuMb', 'jsHeapUsedMb'].map((key) => {
    const rise = (last[key] - first[key]) / first[key];
    return { key, battle1: first[key], last: last[key], lastBattle: last.battle, risePct: Math.round(rise * 1000) / 10, pass: rise <= band };
  });
  return { band, pass: rows.every((row) => row.pass), rows };
}

/**
 * (--serve=vercel) The dist served as production serves it, not as vite preview does: brotli where the client asks for it
 * (compressible types; compressed once and kept), `public, max-age=31536000, immutable` on /assets/, `public, max-age=0,
 * must-revalidate` elsewhere, and vercel.json's headers for every path (COOP, CSP, ...). Clean URLs: /x serves x.html.
 */
async function serveVercelLike(dist, port) {
  const { createServer } = await import('node:http');
  const { readFile, stat } = await import('node:fs/promises');
  const { brotliCompressSync, constants } = await import('node:zlib');
  const { extname, join: joinPath, normalize } = await import('node:path');
  const root = new URL('..', import.meta.url).pathname;
  const vercel = JSON.parse(await readFile(joinPath(root, 'vercel.json'), 'utf8'));
  const always = (vercel.headers ?? []).find((h) => h.source === '/:path(.*)')?.headers ?? [];
  const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'application/javascript; charset=utf-8', '.mjs': 'application/javascript; charset=utf-8',
    '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.wasm': 'application/wasm', '.svg': 'image/svg+xml',
    '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.avif': 'image/avif', '.gz': 'application/gzip',
    '.bin': 'application/octet-stream', '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg', '.opus': 'audio/ogg', '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8',
    '.webm': 'video/webm', '.mp4': 'video/mp4', '.xml': 'application/xml', '.ico': 'image/x-icon', '.webmanifest': 'application/manifest+json' };
  const COMPRESSIBLE = new Set(['.html', '.js', '.mjs', '.css', '.json', '.svg', '.wasm', '.txt', '.xml', '.bin', '.webmanifest']);
  const brCache = new Map();
  const server = createServer(async (req, res) => {
    try {
      let pathname = decodeURIComponent(new URL(req.url, 'http://x').pathname);
      if (pathname.endsWith('/')) pathname += 'index.html';
      let file = normalize(joinPath(dist, pathname));
      if (!file.startsWith(dist)) { res.writeHead(403).end(); return; }
      let info = await stat(file).catch(() => null);
      if (!info && !extname(file)) { file += '.html'; info = await stat(file).catch(() => null); }
      if (!info || !info.isFile()) { res.writeHead(404).end(); return; }
      const ext = extname(file).toLowerCase();
      const headers = Object.fromEntries(always.map((h) => [h.key, h.value]));
      headers['Content-Type'] = TYPES[ext] ?? 'application/octet-stream';
      headers['Cache-Control'] = pathname.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'public, max-age=0, must-revalidate';
      let body = await readFile(file);
      if (COMPRESSIBLE.has(ext) && /\bbr\b/.test(req.headers['accept-encoding'] ?? '')) {
        let br = brCache.get(file);
        if (!br) { br = brotliCompressSync(body, { params: { [constants.BROTLI_PARAM_QUALITY]: 5 } }); brCache.set(file, br); }
        body = br; headers['Content-Encoding'] = 'br'; headers.Vary = 'Accept-Encoding';
      }
      headers['Content-Length'] = body.length;
      res.writeHead(200, headers);
      res.end(req.method === 'HEAD' ? undefined : body);
    } catch (error) { res.writeHead(500).end(String(error?.message ?? error)); }
  });
  await new Promise((done) => server.listen(port, '127.0.0.1', done));
  return { url: `http://127.0.0.1:${port}`, close: () => new Promise((done) => server.close(() => done())) };
}

async function serveDist(dist, port) {
  const vite = await import('vite');
  const root = new URL('..', import.meta.url).pathname;
  const server = await vite.preview({ root, logLevel: 'error', build: { outDir: dist }, preview: { host: '127.0.0.1', port, strictPort: true, open: false } });
  return { url: `http://127.0.0.1:${port}`, close: () => new Promise((done) => server.httpServer.close(() => done())) };
}

const PHONE = {
  viewport: { width: 390, height: 844, deviceScaleFactor: 3, isMobile: true, hasTouch: true, isLandscape: false },
  userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Mobile/15E148 Safari/604.1',
};

export async function runGarageReturnMemory(o) {
  mkdirSync(o.out, { recursive: true });
  const jsonl = join(o.out, `${o.label}.samples.jsonl`);
  writeFileSync(jsonl, '');
  const report = { tool: TOOL, ...o, samples: [], errors: [], startedAt: new Date().toISOString() };
  const { default: puppeteer } = await import('puppeteer');
  let server = null, browser = null;
  try {
    if (o.dist) server = o.serve === 'vercel' ? await serveVercelLike(o.dist, o.port) : await serveDist(o.dist, o.port);
    const base = o.url ?? server.url;
    const gpuArgs = o.gpu === 'metal' ? ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] : ['--use-gl=angle', '--enable-webgl'];
    browser = await launchGuardedBrowser(puppeteer, { headless: 'new', protocolTimeout: 900_000, defaultViewport: null,
      args: [...gpuArgs, '--no-sandbox', '--disable-dev-shm-usage', '--mute-audio', '--window-size=1920,1200'] }, { label: `${TOOL}:${o.label}` });
    const rootPid = browser.process()?.pid;
    const page = await browser.newPage();
    if (o.tier === 'phone') await page.emulate(PHONE); else await page.setViewport({ width: 1920, height: 1080, deviceScaleFactor: 1 });
    page.on('pageerror', (error) => report.errors.push(String(error?.message ?? error).slice(0, 300)));
    await page.evaluateOnNewDocument(installGlCensus, { shaders: o.shaderCensus });
    if (o.battleDraws) {
      // (ruinspires-gpu-step-281) each heavy frame (over 400 draws) to the samples as it happens, before any guard trip
      await page.exposeFunction('__br281Frame', (row) => { appendFileSync(jsonl, `${JSON.stringify({ point: 'heavy-frame', ...row })}\n`); });
      await page.evaluateOnNewDocument(installBattleDraws);
    }
    if (o.warmGrows) await page.evaluateOnNewDocument(installWarmGrows);
    if (o.bufferCensus) await page.evaluateOnNewDocument(installBufferCensus, o.bufferCensusMinKb);
    if (o.allocTrace) await page.evaluateOnNewDocument(installAllocTrace);
    await page.evaluateOnNewDocument(() => {
      Document.prototype.hasFocus = () => true;
      try {
        localStorage.setItem('cot.telemetry', 'off');
        localStorage.setItem('cot.tutorial.v1', '{"v":2,"garage":"skipped","training":"skipped","debrief":"skipped","tour":"skipped","offer":"later"}');
        localStorage.setItem('cot.battle.hints.v2', JSON.stringify({ battles: 3, learned: [] }));
        localStorage.setItem('cot.armourOverlayDefault.v1', 'done');
      } catch { /* storage blocked */ }
    });
    const cdp = await page.createCDPSession();
    await cdp.send('Performance.enable');
    // (--no-cache) the HTTP memory and disk caches off for this page (CDP Network.setCacheDisabled): a resource or a decoded
    // image kept by URL across battles is not kept
    if (o.noCache) { await cdp.send('Network.enable'); await cdp.send('Network.setCacheDisabled', { cacheDisabled: true }); }
    const collect = async () => {
      // WeakRefs clear only between tasks: collect, yield, collect again
      for (let i = 0; i < 3; i++) {
        await cdp.send('HeapProfiler.collectGarbage');
        for (const worker of page.workers()) await worker.client.send('HeapProfiler.collectGarbage').catch(() => {});
        await page.evaluate(() => new Promise((done) => setTimeout(done, 100)));
      }
      await sleep(2500);
    };
    // (--entry-trace) a light sampler beside the entry's own waits: no GC, no CDP heap calls, the page asked with a time limit
    // (a loading page's main thread can be busy for seconds; a missed answer is recorded as null, not waited for)
    const run = (cmd, args) => new Promise((done) => execFile(cmd, args, { encoding: 'utf8', timeout: 30_000, maxBuffer: 1 << 24 }, (e, out) => done(e ? '' : out)));
    const entryTrace = (battle, map) => {
      let stopped = false;
      const t0 = Date.now();
      let lastIds = null;
      const loop = (async () => {
        while (!stopped) {
          const rows = parsePsRows(await run('ps', ['-ww', '-o', 'pid=,pgid=,ppid=,rss=,command=', '-g', String(rootPid)]));
          const big = measureTree(rows, rootPid).processes.filter((p) => p.type === 'renderer' || p.type === 'gpu-process').map((p) => p.pid);
          const foot = big.length ? parseFootprint(await run('/usr/bin/footprint', ['--noCategories', '-f', 'bytes', ...big.flatMap((pid) => ['-p', String(pid)])])) : new Map();
          const tree = measureTree(rows, rootPid, foot);
          const state = await Promise.race([
            page.evaluate(() => { const D = window.__DEBUG; return { ids: D?.worldCacheIds ?? null, current: D?.world?.mapId ?? null, phase: D?.game?.phase ?? null }; }).catch(() => null),
            sleep(1500).then(() => null),
          ]);
          const e = { point: 'entry', battle, map, tMs: Date.now() - t0, at: Date.now(), rendererMb: Math.round(tree.rendererMb), gpuMb: Math.round(tree.gpuMb), treeMb: Math.round(tree.treeMb),
            footprintRead: foot.size > 0, ids: state?.ids ?? null, current: state?.current ?? null, phase: state?.phase ?? null };
          report.samples.push(e);
          appendFileSync(jsonl, `${JSON.stringify(e)}\n`);
          const ids = JSON.stringify(e.ids);
          if (ids !== lastIds || e.tMs < 1500) log(`  entry ${battle} t+${(e.tMs / 1000).toFixed(1)}s renderer ${e.rendererMb} gpu ${e.gpuMb} tree ${e.treeMb}; cache ${ids}; current ${e.current}; phase ${e.phase}`);
          if (e.ids) lastIds = ids;
          await sleep(700);
        }
      })();
      return { stop: async () => {
        stopped = true; await loop;
        const rows = report.samples.filter((x) => x.point === 'entry' && x.battle === battle);
        const peak = rows.reduce((m, x) => (!m || x.treeMb > m.treeMb ? x : m), null);
        if (peak) log(`  entry ${battle} peak tree ${peak.treeMb} (renderer ${peak.rendererMb}, gpu ${peak.gpuMb}) at t+${(peak.tMs / 1000).toFixed(1)}s; cache then ${JSON.stringify(peak.ids)}`);
      } };
    };
    // (--gpu-trace=<ms>) the drive's footprint trace: ps + footprint(1) only, no page calls (no main-thread cost)
    const gpuTrace = (battle) => {
      let stopped = false;
      const t0 = Date.now();
      const loop = (async () => {
        while (!stopped) {
          const at = Date.now();
          const rows = parsePsRows(await run('ps', ['-ww', '-o', 'pid=,pgid=,ppid=,rss=,command=', '-g', String(rootPid)]));
          const big = measureTree(rows, rootPid).processes.filter((p) => p.type === 'renderer' || p.type === 'gpu-process').map((p) => p.pid);
          const foot = big.length ? parseFootprint(await run('/usr/bin/footprint', ['--noCategories', '-f', 'bytes', ...big.flatMap((pid) => ['-p', String(pid)])])) : new Map();
          const tree = measureTree(rows, rootPid, foot);
          const e = { point: 'gpu-trace', battle, tMs: at - t0, at, rendererMb: Math.round(tree.rendererMb), gpuMb: Math.round(tree.gpuMb), treeMb: Math.round(tree.treeMb), footprintRead: foot.size > 0 };
          if (o.gpuCategories) {
            const gpuPid = tree.processes.find((p) => p.type === 'gpu-process')?.pid;
            if (gpuPid) e.gpuCategories = parseFootprintCategories(await run('/usr/bin/footprint', ['-p', String(gpuPid)]));
          }
          report.samples.push(e);
          appendFileSync(jsonl, `${JSON.stringify(e)}\n`);
          await sleep(Math.max(0, o.gpuTrace - (Date.now() - at)));
        }
      })();
      return { stop: async () => {
        stopped = true; await loop;
        const rows = report.samples.filter((x) => x.point === 'gpu-trace' && x.battle === battle && x.footprintRead);
        let peak = null, step = null;
        for (let i = 0; i < rows.length; i++) {
          if (!peak || rows[i].gpuMb > peak.gpuMb) peak = rows[i];
          if (i > 0) { const d = rows[i].gpuMb - rows[i - 1].gpuMb; if (!step || d > step.mb) step = { mb: d, atS: rows[i].tMs / 1000 }; }
        }
        const peakTree = rows.reduce((m, x) => Math.max(m, x.treeMb), 0);
        const summary = { n: rows.length, peakGpuMb: peak?.gpuMb ?? null, peakAtS: peak ? peak.tMs / 1000 : null, peakTreeMb: peakTree, largestStepMb: step?.mb ?? null, stepAtS: step?.atS ?? null };
        report.gpuTrace = summary;
        log(`  gpu-trace ${battle}: ${JSON.stringify(summary)}`);
      } };
    };
    const sample = async (point, battle = 0) => {
      const rows = parsePsRows(execFileSync('ps', ['-ww', '-o', 'pid=,pgid=,ppid=,rss=,command=', '-g', String(rootPid)], { encoding: 'utf8' }));
      const first = measureTree(rows, rootPid);
      const big = first.processes.filter((p) => p.type === 'renderer' || p.type === 'gpu-process').map((p) => p.pid);
      let foot = new Map();
      if (big.length) {
        try { foot = parseFootprint(execFileSync('/usr/bin/footprint', ['--noCategories', '-f', 'bytes', ...big.flatMap((pid) => ['-p', String(pid)])], { encoding: 'utf8', timeout: 60_000 })); } catch { /* RSS only */ }
      }
      const tree = measureTree(rows, rootPid, foot);
      const metrics = Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map((m) => [m.name, m.value]));
      const mb = (n) => Math.round(n * 10) / 10;
      // each worker's own heap (a worker's isolate is in the renderer, outside the page's heap): used + array buffers
      const workers = [];
      for (const worker of page.workers()) {
        try {
          const u = await worker.client.send('Runtime.getHeapUsage');
          workers.push({ url: worker.url().replace(/^.*\/(assets\/)?/, '').slice(0, 60), usedMb: mb(u.usedSize / 2 ** 20), backingMb: mb((u.backingStorageSize ?? 0) / 2 ** 20) });
        } catch { /* a worker that ended */ }
      }
      const workerMb = mb(workers.reduce((sum, w) => sum + w.usedMb + w.backingMb, 0));
      let infra = null;
      if (o.dump && point !== 'start') {
        const { memoryInfraDump } = await import('./battle-memory-probe.mjs');
        infra = Object.fromEntries(Object.entries(await memoryInfraDump(browser)).filter(([name]) => /renderer/i.test(name)));
      }
      const s = { t: new Date().toISOString(), point, battle, rendererMb: mb(tree.rendererMb), gpuMb: mb(tree.gpuMb), treeMb: mb(tree.treeMb),
        jsHeapUsedMb: mb((metrics.JSHeapUsedSize ?? 0) / 2 ** 20), nodes: metrics.Nodes, listeners: metrics.JSEventListeners,
        documents: metrics.Documents, footprintRead: foot.size > 0, workerMb, workers, ...(infra ? { infra } : {}), ...(await page.evaluate(gameCounts)) };
      s.registry = await page.evaluate(registryLedger, point, battle).catch(() => null);
      report.samples.push(s);
      appendFileSync(jsonl, `${JSON.stringify(s)}\n`);
      log(`${point} ${battle}: renderer ${s.rendererMb} gpu ${s.gpuMb} tree ${s.treeMb} heap ${s.jsHeapUsedMb} MB; geo ${s.geometries} tex ${s.textures} `
        + `prog ${s.programs}; workers ${s.workerMb} MB (${s.workers.length}); canvas ${JSON.stringify(s.gl?.canvas)}; gl ${JSON.stringify(s.gl?.live)}; worlds ${s.worlds.map((w) => `${w.battle}:${w.state}`).join(' ')}; cache ${JSON.stringify(s.worldCacheIds)}; csm ${s.csmShaders} orphans ${s.csmOrphans} ${JSON.stringify(s.csmOrphanKinds ?? {})}`);
      if (infra) for (const [proc, rows] of Object.entries(infra)) log(`  infra ${proc}: ${JSON.stringify(rows).slice(0, 1200)}`);
      if (s.gl?.shaders && point !== 'start') log(`  shaders ${battle}: ${JSON.stringify(s.gl.shaders).slice(0, 2400)}`);
      if (point !== 'start') log(`  workers ${JSON.stringify(workers)}`);
      if (s.registry && point !== 'start') {
        const { vehicle, ...world } = s.registry;
        log(`  registry ${battle}: ${JSON.stringify(world)}`);
        if (vehicle) log(`  registry ${battle} vehicle (not judged; every kind): ${JSON.stringify(vehicle)}`);
      }
      if (s.registry && point === 'start') log(`  registry ${battle}: entry added ${s.registry.entryAdded}`);
      if (o.partCensus && point === 'garage-after-gc') {
        s.partCensus = await page.evaluate(partCensus).catch((e) => ({ error: String(e).slice(0, 200) }));
        appendFileSync(jsonl, `${JSON.stringify({ point: `${point}-parts`, battle, partCensus: s.partCensus })}\n`);
        log(`  parts ${battle}: ${JSON.stringify(s.partCensus).slice(0, 4000)}`);
      }
      if (o.battleDraws) {
        s.battleDraws = await page.evaluate((n) => window.__BATTLE_DRAWS?.(n) ?? null, battle).catch(() => null);
        appendFileSync(jsonl, `${JSON.stringify({ point: `${point}-draws`, battle, battleDraws: s.battleDraws })}\n`);
        const d = s.battleDraws;
        if (d) log(`  draws ${point} ${battle}: programs ${d.programs}, most a frame ${d.maxFrameDraws}, over ${d.over}: ${d.heavyPrograms} programs, +${d.excessDraws} draws; top ${d.top.map((t) => `${t.n} ${t.program}`).join(' ; ')}`);
      }
      if (o.bufferCensus && point !== 'start') {
        s.bufferCensus = await page.evaluate((top) => window.__BUFFER_CENSUS?.(top) ?? null, o.bufferCensusTop).catch(() => null);
        appendFileSync(jsonl, `${JSON.stringify({ point: `${point}-buffers`, battle, bufferCensus: s.bufferCensus })}\n`);
        if (s.bufferCensus) {
          log(`  buffers ${battle}: tracked ${s.bufferCensus.bufferMb} MB; by battle ${JSON.stringify(s.bufferCensus.byBattle)}`);
          log(`  buffer tags ${battle}: ${JSON.stringify(s.bufferCensus.byTag)}`);
          for (const g of s.bufferCensus.groups) log(`    ${String(g.mb).padStart(7)} MB ${g.kind} b${g.battle} x${g.count} ${g.tag || '-'} ${g.site}`);
        }
        if (point === 'garage-after-gc' && battle >= 1) {
          s.bufferOwners = await page.evaluate(() => window.__BR279_BUFFER_OWNERS?.(16, 1) ?? null).catch((e) => ({ error: String(e).slice(0, 200) }));
          appendFileSync(jsonl, `${JSON.stringify({ point: `${point}-owners`, battle, bufferOwners: s.bufferOwners })}\n`);
          for (const t of s.bufferOwners?.targets ?? []) log(`  owner target ${battle}: ${t}`);
          for (const p of s.bufferOwners?.paths ?? []) log(`  owner path ${battle}: ${p.slice(0, 600)}`);
        }
      }
      return s;
    };
    const snapshot = async (battle) => {
      const file = join(o.out, `${o.label}-garage-after-${battle}.heapsnapshot`);
      const stream = createWriteStream(file);
      const onChunk = ({ chunk }) => stream.write(chunk);
      cdp.on('HeapProfiler.addHeapSnapshotChunk', onChunk);
      try { await cdp.send('HeapProfiler.takeHeapSnapshot', { reportProgress: false, captureNumericValue: false }); }
      finally { cdp.off('HeapProfiler.addHeapSnapshotChunk', onChunk); }
      await new Promise((done) => stream.end(done));
      log(`snapshot ${file}`);
      return file;
    };

    const query = `nosplash=1&telemetry=off&tier=${o.tier === 'phone' ? 'mobile' : 'desktop'}`;
    await page.goto(`${base}/?${query}`, { waitUntil: 'domcontentloaded', timeout: 300_000 });
    await page.waitForFunction(`${readinessExpression('garage')} && !!window.__DEBUG`, { timeout: 600_000, polling: 500 });
    await sleep(3000);
    report.version = await page.evaluate(() => document.querySelector('meta[name="cot-version"]')?.content ?? window.__COT_VERSION__ ?? null);
    const catalog = await page.evaluate(() => window.__DEBUG.game.allTanks.map((e) => e.specId));
    const forceRoster = (ids) => page.evaluate((list) => { const f = window.__DEBUG.flags; f.forceRoster = list; f.rosterExact = true; }, ids);
    if (o.roster === 'pinned') await forceRoster(pinnedOpponents(catalog, o.spec, 13));
    if (o.bufferCensus) log(`  tagged garage: ${JSON.stringify(await page.evaluate(() => window.__BR279_TAG?.() ?? null))}`);
    if (o.garagePick[0]) {
      await page.evaluate((m) => window.__DEBUG.garage.setSelectedMap(m), o.garagePick[0]);
      log(`  garage pick 0: ${o.garagePick[0]}`);
      await sleep(2000);
    }
    await collect();
    await sample('garage-boot-gc');
    if (o.snapshots.includes(0)) report.snapshots = [...(report.snapshots ?? []), await snapshot(0)];

    for (let battle = 1; battle <= o.battles; battle++) {
      // (--roster=rotate) 13 opponents of their own each battle, the same ones in every run (a random roster's new specs,
      // reproducibly: the catalog sorted, battle k's seats from offset 13k)
      if (o.roster === 'rotate') {
        const pool = [...new Set(catalog)].filter((id) => id !== o.spec).sort();
        const rosterIndex = o.repeatAfter > 0 ? (battle - 1) % o.repeatAfter : battle - 1;
        await forceRoster(Array.from({ length: 13 }, (_, i) => pool[((rosterIndex + o.offset) * 13 + i * 7) % pool.length]));
      }
      const step = o.sequence[battle - 1] ?? {};
      const B = { map: step.map ?? o.map, mode: step.mode ?? o.mode, spec: step.spec ?? o.spec };
      log(`battle ${battle} ${B.map}:${B.mode} ${B.spec} (${o.path})`);
      await page.evaluate((n) => { window.__BR279_BATTLE = n; }, battle);
      const trace = o.entryTrace ? entryTrace(battle, B.map) : null;
      // (roster-growth-279) entry time: the begin call to the reveal (watched) or controls released (player), polled at 200 ms
      const entryStarted = Date.now();
      if (o.path === 'player') {
        await page.evaluate((r) => { setTimeout(() => window.__DEBUG.beginSoloBattle({ ...r, randomRoster: r.randomRoster }), 0); },
          { specId: B.spec, mapId: B.map, gameMode: B.mode, randomRoster: o.roster === 'random' || o.randomDeal });
        await page.waitForFunction(readinessExpression('controlsReleased'), { timeout: 900_000, polling: 200 });
      } else {
        await page.evaluate((r) => { setTimeout(() => window.__DEBUG.beginBattleEntry(r.specId, r.mapId, { gameMode: r.gameMode, watch: true, randomRoster: r.randomRoster }), 0); },
          { specId: B.spec, mapId: B.map, gameMode: B.mode, randomRoster: o.roster === 'random' });
        await page.waitForFunction(readinessExpression('battleRevealed'), { timeout: 900_000, polling: 200 });
      }
      const entryMs = Date.now() - entryStarted;
      log(`  entry ${battle}: ${(entryMs / 1000).toFixed(2)} s (${o.path === 'player' ? 'controls released' : 'revealed'})`);
      await sleep(4000);
      if (trace) await trace.stop();
      await page.evaluate((n) => {
        const world = window.__DEBUG?.world;
        if (!world) return;
        (window.__WORLD_REFS ??= []).push({ battle: n, ref: new WeakRef(world) });
        // a marker class per battle, held by the world: a heap snapshot names a retained world's holders by it
        // (BR279World_<battle>; a world entered again keeps its first marker)
        const markers = [class BR279World_1 {}, class BR279World_2 {}, class BR279World_3 {}, class BR279World_4 {},
          class BR279World_5 {}, class BR279World_6 {}, class BR279World_7 {}, class BR279World_8 {}];
        world.__br279Marker ??= new markers[(n - 1) % markers.length]();
        const terrain = world.group?.children?.find?.((c) => c?.userData?.terrainChunks) ?? null;
        // a marker class per battle held by the world's group: a heap snapshot names the group's holders by it
        const groupMarkers = [class BR279Group_1 {}, class BR279Group_2 {}, class BR279Group_3 {}, class BR279Group_4 {},
          class BR279Group_5 {}, class BR279Group_6 {}, class BR279Group_7 {}, class BR279Group_8 {}];
        if (world.group) world.group.userData.__br279GroupMarker ??= new groupMarkers[(n - 1) % groupMarkers.length]();
        const ref = (o) => (o && typeof o === 'object' ? new WeakRef(o) : null);
        (window.__BR279_PARTS ??= []).push({ battle: n, map: world.mapId, parts: { group: ref(world.group), groundOcclusion: ref(world.groundOcclusion),
          terrain: ref(terrain), craterMesh: ref(terrain?.userData?.craterMesh) } });
      }, battle);
      if (o.bufferCensus) log(`  tagged ${battle}: ${JSON.stringify(await page.evaluate(() => window.__BR279_TAG?.() ?? null)).slice(0, 1500)}`);
      if (o.drawnView) {
        await page.evaluate(freezeBattle, 'pinned');
        const hidden = await page.evaluate(() => { let n = 0; for (const e of window.__DEBUG.game.tanks) { const r = e.visual?.root; if (!r) continue; r.visible = false; r.traverse((x) => x.layers.disableAll()); delete r.userData?.nearShadowDetail; n++; } return n; });
        const textures = await page.evaluate(awaitTextures, 60_000);
        await page.waitForFunction(grassSettled, { timeout: 60_000, polling: 250 }).catch(() => log('  drawn: grass did not settle in 60 s'));
        const controlHidden = o.drawnControl && battle > 1 ? await page.evaluate((part) => {
          const names = [];
          window.__DEBUG.world?.group?.traverse((x) => { if (x.isMesh && x.visible && x.name?.includes(part)) { x.visible = false; names.push(x.name); } });
          return names.length ? { n: names.length, names: names.slice(0, 40) } : 0;
        }, o.drawnControl) : 0;
        const pose = await applyGroundPose(page, selectMapViews([o.drawnView])[0]);
        await sleep(1500);
        const files = [];
        for (const k of [1, 2]) {
          const lum = await page.evaluate(captureLuminance);
          const file = join(o.out, `${o.label}-b${battle}-${k}.lum`);
          writeFileSync(file, encodeLum(lum)); files.push(file);
          await sleep(700);
        }
        // the frame's light (Main 2026-11-28: battle 2 drew brighter than battle 1 in both builds): every light, the
        // renderer's exposure, the scene's environment/background intensity and fog, to tell a per-battle choice from a carry-over
        const light = await page.evaluate(() => {
          const D = window.__DEBUG, sc = D.scene, r = D.renderer;
          const round = (v) => (typeof v === 'number' ? Math.round(v * 1000) / 1000 : v);
          const lights = [];
          sc?.traverse((x) => { if (x.isLight) lights.push({ type: x.type, name: x.name, on: x.visible, i: round(x.intensity), c: x.color?.getHexString?.(),
            dir: x.isDirectionalLight ? x.position.clone().sub(x.target.position).normalize().toArray().map(round) : undefined }); });
          return { exposure: round(r?.toneMappingExposure), toneMapping: r?.toneMapping, env: round(sc?.environmentIntensity), bg: round(sc?.backgroundIntensity),
            hasEnv: !!sc?.environment, fog: sc?.fog ? { d: round(sc.fog.density), near: round(sc.fog.near), far: round(sc.fog.far), c: sc.fog.color?.getHexString?.() } : null,
            count: lights.length, lights: lights.slice(0, 24) };
        });
        const world = await page.evaluate((n) => { const refs = window.__WORLD_REFS ?? []; const now = window.__DEBUG.world; const first = refs.find((r) => r.battle === 1)?.ref.deref(); return { map: now?.mapId, sameAsBattle1: n > 1 ? first === now : null }; }, battle);
        (report.drawn ??= []).push({ battle, map: world.map, sameWorldAsBattle1: world.sameAsBattle1, hidden, controlHidden, light, textures, pose: { cam: pose.cam, at: pose.at }, files });
        log(`  drawn light ${battle}: ${JSON.stringify(light)}`);
        log(`  drawn ${battle}: ${world.map} hidden ${hidden} textures ${JSON.stringify(textures)} world ${world.sameAsBattle1 == null ? '-' : world.sameAsBattle1 ? 'battle 1\'s' : 'rebuilt'}${controlHidden ? ` control hid ${controlHidden.n}: ${controlHidden.names.join(' ')}` : ''}`);
      }
      const s0 = await sample('start', battle);
      s0.entryMs = entryMs;
      s0.roster = await page.evaluate(() => window.__DEBUG.game.tanks.map((t) => t.specId ?? t.spec?.id ?? '?'));
      log(`  roster ${battle}: ${s0.roster.join(' ')}`);
      if (o.control === 'hold-visuals') {
        s0.held = await page.evaluate(() => {
          const visuals = window.__DEBUG.game.tanks.filter((t) => t !== window.__DEBUG.game.player).map((t) => t.visual).filter(Boolean);
          (window.__BR279_HOLD ??= []).push(visuals);
          return visuals.length;
        });
        log(`  control: holding ${s0.held} visuals of battle ${battle}`);
      }
      if (o.path === 'player' && o.drive !== 'keys') {
        const vp = o.tier === 'phone' ? { width: 390, height: 844 } : { width: 1920, height: 1080 };
        const at = { x: Math.round(vp.width / 2), y: Math.round(vp.height * (o.drive === 'raise' ? 0.2 : 0.39)) };
        // (--drive=still, diagnostic) no keys and no shots: the player sits at its spawn while the battle plays
        const still = o.drive === 'still';
        if (!still) await page.mouse.click(at.x, Math.round(vp.height * 0.47)); // the stage takes the pointer (headless may refuse it)
        await sleep(300);
        if (o.drive === 'raise') { await page.mouse.move(at.x, Math.round(vp.height * 0.47)); await page.mouse.move(at.x, at.y, { steps: 8 }); }
        if (o.pinDyn !== null) log(`  pin-dyn ${JSON.stringify(await page.evaluate((v) => { const P = window.__DEBUG.post; const before = P.dynScale; P.pinDynScale(v); return { before, after: P.dynScale }; }, o.pinDyn))}`);
        if (o.sceneTrace || o.frameTrace) await page.evaluate(installSceneTrace, o.sceneTrace);
        if (o.shadowDebug) log(`  shadow-debug ${JSON.stringify(await page.evaluate((v) => { window.__SHADOW_DEBUG = { ...(window.__SHADOW_DEBUG ?? {}), ...v }; return window.__SHADOW_DEBUG; }, o.shadowDebug))}`);
        if (o.hideNames) log(`  hide-names${o.muteNames ? ' (mute: drawRange 0)' : ''} ${await page.evaluate(([src, mute]) => {
          const re = new RegExp(src), D = window.__DEBUG;
          let proto = Object.getPrototypeOf(D.scene);
          while (proto && !Object.prototype.hasOwnProperty.call(proto, 'add')) proto = Object.getPrototypeOf(proto);
          if (!proto) return 'no add';
          const add = proto.add;
          window.__HIDDEN = 0;
          proto.add = function (...objects) {
            const r = add.apply(this, objects);
            for (const obj of objects) obj?.traverse?.((x) => {
              if (!re.test(x.name ?? '')) return;
              if (mute && x.geometry) {
                // held at zero: a later setDrawRange by the game is overridden too
                const g = x.geometry; g.setDrawRange(0, 0); g.setDrawRange = function () { this.drawRange.start = 0; this.drawRange.count = 0; };
              } else x.visible = false;
              window.__HIDDEN++;
            });
            return r;
          };
          return 'hooked';
        }, [o.hideNames, o.muteNames])}`);
        if (o.updateSites) log(`  update-sites hook ${await page.evaluate(installUpdateSites)}`);
        const allocFrom = o.allocTrace ? await page.evaluate(() => performance.now()) : 0;
        const trace = o.gpuTrace > 0 ? gpuTrace(battle) : null;
        const started = Date.now(), until = started + o.seconds * 1000;
        let shots = 0, nextSample = o.sampleEvery > 0 ? started + o.sampleEvery * 1000 : Infinity;
        const plan = o.probePlan ?? (o.subdataProbe > 0 ? [{ at: o.subdataProbe, skip: 0, count: 2, frames: 1 }, { at: o.subdataProbe + 6, skip: 2, count: 2, frames: 30 }] : []);
        let probeStage = 0, infraNext = 0, abNext = 0;
        if (o.battleDraws) await page.evaluate((t) => window.__BATTLE_DRAWS_MARK(performance.now() + t), 10_000);
        if (o.shadowMs) await page.evaluate(() => {
          const sm = window.__DEBUG.renderer.shadowMap, render = sm.render, frames = [], gpu = [];
          let acc = 0;
          sm.render = function (...a) { const t = performance.now(); try { return render.apply(this, a); } finally { acc += performance.now() - t; } };
          const tick = () => { frames.push(Math.round(acc * 1000) / 1000); acc = 0; if (!window.__SHADOW_MS_STOP) requestAnimationFrame(tick); };
          requestAnimationFrame(tick);
          const timer = setInterval(() => { const v = Number(window.__DEBUG.renderer.domElement.dataset.gpuFrameMs); if (Number.isFinite(v)) gpu.push(v); }, 1000);
          window.__SHADOW_MS = () => { window.__SHADOW_MS_STOP = true; clearInterval(timer); sm.render = render; return { frames, gpu }; };
        });
        const driveFromMs = await page.evaluate(() => performance.now());
        if (o.battleDraws && o.drawWindow.length === 2) await page.evaluate((b, f, t) => window.__BATTLE_DRAWS_WINDOW(b, f, t), driveFromMs + 10_000, driveFromMs + o.drawWindow[0] * 1000, driveFromMs + o.drawWindow[1] * 1000);
        if (o.batchAudit) await page.evaluate(() => {
          const log = window.__BATCH_AUDIT = { frames: 0, bad: 0, first: [], maxInstances: 0, maxCapacity: 0, maxBatches: 0, last: null };
          const t0 = performance.now();
          const tick = () => {
            const fbs = [];
            window.__DEBUG?.scene?.traverse((x) => { if (x.userData?.fractureBatch) fbs.push(x.userData.fractureBatch); });
            if (fbs.length) {
              log.frames++;
              let instances = 0, capacity = 0, nb = 0;
              const problems = [];
              for (const fb of fbs) { const a = fb.audit(), st = fb.stats(); instances += a.instances; capacity += st.capacityVertices; nb += st.batches; problems.push(...a.problems); }
              log.maxInstances = Math.max(log.maxInstances, instances);
              log.maxCapacity = Math.max(log.maxCapacity, capacity); log.maxBatches = Math.max(log.maxBatches, nb); log.last = { instances, capacity, batches: nb };
              if (problems.length) { log.bad++; if (log.first.length < 10) log.first.push({ t: Math.round(performance.now() - t0), problems: problems.slice(0, 4) }); }
            }
            if (!window.__BATCH_AUDIT_STOP) requestAnimationFrame(tick);
          };
          requestAnimationFrame(tick);
        });
        const runProbe = async () => {
          if (probeStage >= plan.length || Date.now() < started + plan[probeStage].at * 1000) return;
          const { at: _at, ...args } = plan[probeStage];
          const t = (Date.now() - started) / 1000;
          const r = await page.evaluate(subdataProbe, args);
          log(`  subdata-probe ${probeStage} at t+${t.toFixed(2)}s -> t+${((Date.now() - started) / 1000).toFixed(2)}s ${JSON.stringify(args)} ${JSON.stringify(r)}`);
          report.samples.push({ point: 'subdata-probe', stage: probeStage, startS: t, endS: (Date.now() - started) / 1000, args, result: r });
          probeStage++;
        };
        if (!still) await page.keyboard.down('KeyW');
        try {
          for (let turn = 0; Date.now() < until; turn++) {
            await runProbe();
            while (abNext < o.abAt.length && Date.now() >= started + o.abAt[abNext] * 1000) {
              const at = (Date.now() - started) / 1000;
              const ab = await page.evaluate(abFrame, o.abFault);
              const label = `${o.label}.ab-${String(o.abAt[abNext]).replace('.', '_')}`;
              if (ab.thumbs) for (const [k, url] of Object.entries(ab.thumbs)) writeFileSync(join(o.out, `${label}.${k}.png`), Buffer.from(url.split(',')[1], 'base64'));
              const row = { point: 'ab', battle, atS: at, ...ab, thumbs: undefined };
              report.samples.push(row);
              appendFileSync(jsonl, `${JSON.stringify(row)}\n`);
              log(`  ab t+${at.toFixed(1)}s ${JSON.stringify(row).slice(0, 900)}`);
              abNext++;
            }
            while (infraNext < o.infraAt.length && Date.now() >= started + o.infraAt[infraNext] * 1000) {
              const at = (Date.now() - started) / 1000;
              const { memoryInfraDump } = await import('./battle-memory-probe.mjs');
              const dump = await memoryInfraDump(browser);
              const gpu = Object.fromEntries(Object.entries(dump).filter(([name]) => /gpu|renderer/i.test(name)));
              report.samples.push({ point: 'infra', battle, atS: at, gpu });
              appendFileSync(jsonl, `${JSON.stringify({ point: 'infra', battle, atS: at, gpu })}\n`);
              for (const [proc, rows] of Object.entries(gpu)) log(`  infra t+${at.toFixed(1)}s ${proc}: ${JSON.stringify(rows).slice(0, 2500)}`);
              infraNext++;
            }
            const key = turn % 2 ? 'KeyA' : 'KeyD';
            if (still) await sleep(900); else { await page.keyboard.down(key); await sleep(900); await page.keyboard.up(key); }
            if (!still) { await page.mouse.click(at.x, at.y); shots++; }
            await sleep(1100);
            if (Date.now() >= nextSample) {
              const s1 = await sample('fire', battle);
              s1.driveS = Math.round((Date.now() - started) / 1000); s1.shots = shots;
              s1.gunPitchDeg = await page.evaluate(() => { const p = window.__DEBUG?.game?.player; return p?.state ? Math.round(p.state.gunPitch * 5730) / 100 : null; });
              log(`  fire t+${s1.driveS}s shots ${shots} pitch ${s1.gunPitchDeg}`);
              nextSample += o.sampleEvery * 1000;
            }
          }
        } finally { await page.keyboard.up('KeyW'); }
        if (trace) await trace.stop();
        if (o.shadowMs) {
          const { frames, gpu } = await page.evaluate(() => window.__SHADOW_MS());
          const q = (xs, p) => { const s = [...xs].sort((a, b) => a - b); return s.length ? s[Math.min(s.length - 1, Math.floor(p * s.length))] : null; };
          report.shadowMs = { frames: frames.length, p50: q(frames, 0.5), p99: q(frames, 0.99), max: q(frames, 1), gpuP50: q(gpu, 0.5), gpuP99: q(gpu, 0.99), gpuN: gpu.length };
          log(`  shadow-ms ${JSON.stringify(report.shadowMs)}`);
        }
        if (o.batchAudit) {
          const ba = await page.evaluate(() => { window.__BATCH_AUDIT_STOP = true; return window.__BATCH_AUDIT; });
          report.batchAudit = ba;
          log(`  batch-audit ${JSON.stringify(ba).slice(0, 1500)}`);
        }
        if (o.battleDraws) {
          const census = await page.evaluate((from) => window.__BATTLE_DRAWS_DRIVE(from), driveFromMs);
          report.driveDraws = census;
          writeFileSync(join(o.out, `${o.label}.battle-draws.json`), `${JSON.stringify(census, null, 1)}\n`);
          for (const c of census.slice(0, 12)) log(`  battle-draws rise ${String(c.rise).padStart(4)} (pre ${c.pre}, post ${c.post} at t+${c.atS}s) ${c.program} :: ${c.who ?? ''}`);
          if (o.drawWindow.length === 2) {
            const [a, b] = o.drawWindow;
            for (const c of [...census].sort((x, y) => y.winRise - x.winRise).slice(0, 15)) log(`  draw-window t+${a}-${b}s rise ${String(c.winRise).padStart(4)} (t+10-${a}s ${c.base}, window ${c.win}) ${c.program} :: ${c.winWho ?? ''}`);
            for (const c of census.filter((x) => x.firstS >= a && x.firstS < b)) log(`  draw-window first use at t+${c.firstS}s: ${c.program} (window ${c.win}) :: ${c.winWho ?? ''}`);
          }
        }
        if (o.updateSites) {
          const us = await page.evaluate(() => window.__UPDATE_SITES?.() ?? null);
          writeFileSync(join(o.out, `${o.label}.update-sites.json`), `${JSON.stringify(us, null, 1)}\n`);
          for (const e of (us?.sites ?? []).slice(0, 15)) {
            const [file, line, col] = (e.key.split('|')[1].split(' < ')[0] ?? '').split(':');
            let code = '';
            try { const { readFileSync } = await import('node:fs'); const src = readFileSync(join(o.dist ?? '', 'assets', file), 'utf8').split('\n')[Number(line) - 1] ?? ''; code = src.slice(Math.max(0, Number(col) - 160), Number(col) + 60).replace(/\s+/g, ' '); } catch { /* not in the dist */ }
            log(`  update-site ${e.key} calls ${e.calls} floats ${e.floats} first t+${(e.firstMs / 1000).toFixed(1)}s last t+${(e.lastMs / 1000).toFixed(1)}s :: ${code}`);
          }
        }
        if (o.allocTrace) {
          const at = await page.evaluate((from) => { const r = window.__ALLOC_TRACE?.(0); return r && { ...r, from }; }, allocFrom);
          writeFileSync(join(o.out, `${o.label}.alloc-trace.json`), `${JSON.stringify(at, null, 1)}\n`);
          log(`  alloc-trace: ${at?.buckets?.length ?? 0} buckets, ${at?.big?.length ?? 0} big allocations (drive from page t ${Math.round(allocFrom)} ms)`);
        }
        if (o.sceneTrace || o.frameTrace) {
          const st = await page.evaluate(() => window.__SCENE_TRACE());
          report.frames = frameStats(st.raf);
          log(`  frames ${battle}: ${JSON.stringify(report.frames)}`);
          if (o.hideNames) log(`  hidden objects ${await page.evaluate(() => window.__HIDDEN ?? null)}`);
          writeFileSync(join(o.out, `${o.label}.scene-trace.json`), `${JSON.stringify({ battle, ...st }, null, 1)}\n`);
          for (const b of st.bursts) {
            log(`  burst t+${(b.t / 1000).toFixed(2)}s geo ${b.geo} (${b.dGeo >= 0 ? '+' : ''}${b.dGeo}) objects ${b.objects} +${b.added} -${b.removed} phase ${b.phase}`);
            for (const g of b.addedBy.slice(0, 12)) log(`    + x${g.n} v${g.verts} ${g.k}${g.ud ? ` ud ${g.ud}` : ''}`);
            for (const g of b.removedBy.slice(0, 6)) log(`    - x${g.n} v${g.verts} ${g.k}`);
          }
        }
        {
          const sh = await page.evaluate(shaderLinks, { compileBatched: o.compileBatched, plant: o.plantShaderError });
          report.shaders = [...(report.shaders ?? []), { battle, ...sh }];
          for (const f of sh.failed) report.errors.push(`shader: ${f}`);
          for (const e of sh.boot) report.errors.push(`shader (boot): ${e}`);
          if (sh.error) report.errors.push(`shader check: ${sh.error}`);
          log(`  shaders ${battle}: ${sh.programs} live programs, ${sh.compiled} hooked materials compiled batched, ${sh.failed.length} failed to link${sh.planted ? ' (one planted)' : ''}${sh.error ? `; ${sh.error}` : ''}`);
        }
        if (o.battles === 1) { report.ruinRule = ruinFireRule(report.samples); if (!o.snapshots.length) log(`ruin-fire rule ${JSON.stringify(report.ruinRule)}`); break; }
        await page.keyboard.press('F4');
        let leave = null;
        for (let i = 0; i < 20 && !leave; i++) {
          await sleep(250);
          leave = await page.evaluate(() => {
            const button = document.querySelector('.cot-settings.open .cot-set-btn.leave');
            const box = button?.getBoundingClientRect();
            return box && box.width > 0 && getComputedStyle(button).display !== 'none' ? { x: box.x + box.width / 2, y: box.y + box.height / 2 } : null;
          });
          if (!leave && i === 8) await page.keyboard.press('Escape');
        }
        if (!leave) throw new Error('no LEAVE BATTLE drawn on the Settings pause');
        await page.mouse.click(leave.x, leave.y);
      } else if (o.path === 'player') {
        // a driven battle: forward, turning, firing (battle-spike-census driveBattle's moves)
        await page.evaluate(() => { window.__DEBUG.flags.forceFire = true; });
        await page.keyboard.down('KeyW');
        const until = Date.now() + o.seconds * 1000;
        for (let turn = 0; Date.now() < until; turn++) {
          const key = turn % 2 ? 'KeyD' : 'KeyA';
          await page.keyboard.down(key); await sleep(800); await page.keyboard.up(key); await sleep(1200);
        }
        await page.keyboard.up('KeyW');
        await page.evaluate(() => { window.__DEBUG.flags.forceFire = false; });
        // the player's Leave: F4 opens Settings (solo), then a trusted click on its LEAVE BATTLE
        await page.keyboard.press('F4');
        let leave = null;
        for (let i = 0; i < 20 && !leave; i++) {
          await sleep(250);
          leave = await page.evaluate(() => {
            const button = document.querySelector('.cot-settings.open .cot-set-btn.leave');
            const box = button?.getBoundingClientRect();
            return box && box.width > 0 && getComputedStyle(button).display !== 'none' ? { x: box.x + box.width / 2, y: box.y + box.height / 2 } : null;
          });
          if (!leave && i === 8) await page.keyboard.press('Escape');
        }
        if (!leave) throw new Error('no LEAVE BATTLE drawn on the Settings pause');
        if (o.tier === 'phone') await page.touchscreen.tap(leave.x, leave.y); else await page.mouse.click(leave.x, leave.y);
      } else {
        // (ruinspires-gpu-step-281) the watched battle's footprint trace too, from before the fast-forward to the leave
        const watchedTrace = o.gpuTrace > 0 ? gpuTrace(battle) : null;
        if (o.ride) {
          // (--ride) the Reddit capture's watched take: fast-forward to contact (8 s at a time, at most 8 times), then ride
          // the nearest tank with an enemy within 180 m
          const pickRide = () => page.evaluate(() => {
            const alive = window.__DEBUG.game.tanks.filter((t) => t.state && !t.combat?.destroyed);
            let best = null;
            for (const a of alive) for (const b of alive) {
              if (a.team === b.team) continue;
              const d = a.state.pos.distanceTo(b.state.pos);
              if (!best || d < best.d) best = { id: a.id, d };
            }
            return best;
          });
          let ride = await pickRide();
          for (let k = 0; k < 8 && ride && ride.d > 180; k++) {
            await page.evaluate(() => { try { window.__DEBUG.fastForward(8); } catch { /* none */ } });
            await sleep(600);
            ride = await pickRide();
          }
          if (ride) await page.evaluate((id) => window.__DEBUG.watch?.rideId?.(id), ride.id);
        }
        await sleep(o.seconds * 1000);
        if (watchedTrace) await watchedTrace.stop();
        if (o.tankRetainers) log(`  tank markers ${battle}: ${JSON.stringify(await page.evaluate(plantTankMarkers, battle))}`);
        await page.evaluate(() => window.__DEBUG.leaveBattleToGarage());
      }
      if (o.warmGrows) {
        const ev = await page.evaluate((b) => window.__WARM_GROWS?.(b) ?? null, battle).catch(() => null);
        appendFileSync(jsonl, `${JSON.stringify({ point: 'warm-grows', battle, events: ev })}\n`);
        const grown = (ev ?? []).filter((e) => e.from !== null), made = (ev ?? []).filter((e) => e.from === null);
        log(`  warm-grows ${battle}: ${made.length} batches made (${made.filter((e) => e.to <= 1024).length} at the floor), ${grown.length} rooms changed${grown.length ? `: ${JSON.stringify(grown.slice(0, 8))}` : ''}`);
      }
      await page.waitForFunction(readinessExpression('garage'), { timeout: 300_000, polling: 500 });
      await sleep(3000);
      if (o.garagePick[battle]) {
        await page.evaluate((m) => window.__DEBUG.garage.setSelectedMap(m), o.garagePick[battle]);
        log(`  garage pick ${battle}: ${o.garagePick[battle]}`);
        await sleep(2000);
      }
      if (o.garageReleaseLists) await page.evaluate(() => window.__DEBUG.renderer?.renderLists?.dispose?.());
      await collect();
      await sample('garage-after-gc', battle);
      if (o.lateGag) {
        await collect();
        await sleep(10_000);
        await collect();
        await sample('garage-late-gc', battle);
      }
      if (o.snapshotIfAlive) {
        const last = report.samples[report.samples.length - 1];
        const alive = (last.worlds ?? []).filter((w) => w.state === 'alive');
        if (alive.length) {
          log(`  alive at Garage ${battle}: ${alive.map((w) => `b${w.battle}`).join(' ')}; snapshot, then the run ends`);
          report.snapshots = [...(report.snapshots ?? []), await snapshot(battle)];
          break;
        }
      }
      if (o.allocSampling != null && battle > o.allocSampling) {
        const { profile } = await cdp.send('HeapProfiler.getSamplingProfile');
        const sites = allocSites(profile);
        writeFileSync(join(o.out, `${o.label}-alloc-${battle}.json`), JSON.stringify(sites));
        log(`  alloc ${battle} (live since Garage ${o.allocSampling}): ${(sites.total / 1e6).toFixed(1)} MB`);
        for (const r of sites.top.slice(0, 25)) log(`    ${(r.bytes / 1e6).toFixed(1).padStart(7)} MB  ${r.stack}`);
      }
      if (o.allocSampling === battle) {
        await cdp.send('HeapProfiler.startSampling', { samplingInterval: 32768 });
        log(`  alloc sampling from Garage ${battle}`);
      }
      if (o.pressure) {
        await cdp.send('Memory.simulatePressureNotification', { level: 'critical' });
        await collect();
        await sample('garage-after-pressure', battle);
      }
      if (o.tankRetainers) {
        const alive = await page.evaluate(() => (window.__BR279_TANK_REFS ?? []).map((r) => ({ battle: r.battle, kind: r.kind, spec: r.spec, alive: !!r.ref.deref() })).filter((r) => r.alive));
        const byKind = {};
        for (const r of alive) { const k = `b${r.battle}:${r.kind}`; byKind[k] = (byKind[k] ?? 0) + 1; }
        log(`  tank markers alive ${battle}: ${JSON.stringify(byKind)}`);
        const names = [...new Set(alive.map((r) => `BR279Tank${r.kind}${r.battle}`))];
        if (names.length) {
          const paths = await snapshotRetainerPaths(cdp, names, 3);
          for (const [name, perMarker] of Object.entries(paths)) {
            for (const list of perMarker) for (const steps of list) log(`  retainer ${battle} ${name}: ${steps.join(' > ').slice(0, 900)}`);
          }
        }
      }
      if (o.markBuffers?.garage === battle) {
        const marked = await page.evaluate((n) => window.__BUFFER_MARK?.(n) ?? null, o.markBuffers.battle);
        for (const m of marked ?? []) log(`  marked ${m.marker}: ${m.mb} MB of its site's ${m.siteMb} MB ${m.tag} ${String(m.site).slice(0, 200)}`);
      }
      if (o.snapshots.includes(battle)) report.snapshots = [...(report.snapshots ?? []), await snapshot(battle)];
    }
    report.registryV3 = registryV3(report.samples);
    log(`registry v3 ${JSON.stringify({ pass: report.registryV3.pass, note: report.registryV3.note, rows: report.registryV3.rows.map(({ battle, staleTotal, pooled, vehicleTotal }) => ({ battle, staleTotal, pooled, vehicleTotal })) })}`);
    report.verdict = judgement(o, report.samples, report.ruinRule ?? null);
    if (report.verdict.diagnostic) { log(`verdict: ${report.verdict.note}`); return report; }
    const base0 = report.samples[0];
    if (o.battles === 1) { log(`ruin verdict ${JSON.stringify(report.verdict)}`); return report; }
    report.rule = { statement: 'retained if the Garage-after-GC renderer after battle 3 is > 10 % above the one after battle 1 (Main 2026-11-27)' };
    const g = (n) => report.samples.find((s) => s.point === 'garage-after-gc' && s.battle === n);
    if (g(1) && g(3)) {
      const rise = (g(3).rendererMb - g(1).rendererMb) / g(1).rendererMb;
      Object.assign(report.rule, { battle1Mb: g(1).rendererMb, battle3Mb: g(3).rendererMb, risePct: Math.round(rise * 1000) / 10, result: rise > 0.10 ? 'RETAINS' : 'FLAT' });
    }
    report.slope = Object.fromEntries(['rendererMb', 'gpuMb', 'jsHeapUsedMb'].map((key) => [key, slopeRule(report.samples, { key })]));
    log(`boot ${base0.rendererMb} MB; rule ${JSON.stringify(report.rule)}`);
    log(`slope rule ${JSON.stringify(report.slope)}`);
    log(`band ${JSON.stringify(report.verdict)}`);
  } catch (error) {
    report.errors.push(String(error?.stack ?? error).slice(0, 1500));
    report.verdict = { pass: false, error: String(error?.message ?? error) };
    log(`FAIL ${error?.message}`);
  } finally {
    report.finishedAt = new Date().toISOString();
    writeFileSync(join(o.out, `${o.label}.json`), `${JSON.stringify(report, null, 1)}\n`);
    if (browser) await browser.close().catch(() => browser.process()?.kill('SIGKILL'));
    if (server) await server.close().catch(() => {});
  }
  return report;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const opts = parseArgs();
  if (opts.drawnPair) process.exit(drawnPair(opts).verdict.pass ? 0 : 1);
  const report = await runGarageReturnMemory(opts);
  process.exit(report.verdict?.error ? 2 : report.verdict?.diagnostic || report.verdict?.pass ? 0 : 1);
}
