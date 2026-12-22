#!/usr/bin/env node
// Frame-budget probe (2026-10-02, the frame-budget lane): per-pass GPU and CPU cost of a live battle frame, in
// A B B A pairs across production builds, with the mid-range projection the docs' frame budget reads.
//
//   node tools/frame-budget-probe.mjs --roots=<treeA>,<treeB> --labels=base,new --maps=verdant,desert,whiteout,monsoon \
//        [--pattern=ABBA] [--views=chase,centre-far] [--viewports=1600x900,1920x1080] [--frames=240] [--block=30] \
//        [--sides=13x14] [--spec=t90m] [--preset=high] [--governor=pinned|live] [--emulate=<proxy>] \
//        [--queries=,<query>] [--toggle=<name> [--toggle-cycles=N] [--toggle-warm]] [--shots] [--port=5395] [--session-mutex=<dir>] [--budget-min=18] \
//        [--hide-bots[=0|1]] [--gpu-quiet=25] [--gpu-quiet-wait-min=15] [--out=<dir>] [--tag=<tag>]
//   node tools/frame-budget-probe.mjs --report=<dir>[,<dir>...] [--labels=base,new] [--bar-pct=<n>] [--aa-noise=<file>]
//
// Every root is a checkout with a production build in <root>/dist (`npm run build`); the probe serves one root at
// a time through `vite preview` on --port (127.0.0.1) and opens a fresh headless Chrome (hardware ANGLE, the repo's
// capture flags) for every staging, the previous one closed first (see "One browser per staging" below). Per slot (one
// page): the desktop preset pinned in storage before boot (an explicit
// choice, so the session auto tier cannot step down), the sides switch at --sides (13x14 = the 14 v 14 preset), a
// pinned roster (every production id but the player, sorted, every k-th — the same 27 opponents on every build of
// one catalog; the receipt lists them), a solo battle through __DEBUG.beginSoloBattle, the sourced textures
// awaited, every bot frozen, the render governor pinned at full scale (unless --governor=live), then per viewport
// (a resize in the same page) and per view: the pose, a settle, and --frames rendered frames through the per-pass
// timer (tools/frame-pass-timer.mjs; segmented and whole-frame blocks alternate, the whole frames check the
// per-pass sum). --toggle=<name> samples A B B A blocks of a runtime switch inside the page at every pose (the
// same scene, the same pose: the tightest A/B there is). --emulate=<proxy> adds a GPU-only load after every frame
// that tracks (1/ratio − 1) × the frame's own GPU time, so this GPU presents the proxy's frame times to a live
// governor. Locks: the machine-wide capture FIFO (tools/capture-lock.mjs) for the whole run; with --session-mutex,
// that directory too, taken only once the FIFO is ours and released with it (a busy mutex gives the FIFO back).
//
// The pages' agreement (2026-10-05, the ground lane's hold 51: the base's page drew 685 scene draws and 3.50 M triangles,
// its twin — the same dist — 369 and 3.20 M, and the twin's "null" of −8.3 ms compared two scenes): every slot reads its
// scene's draws and triangles at the first pose before it measures, with a census of its visible meshes, and
// judgeScenes holds it against the slots before it. Scene identity is the twins' triangles (slots of one root) within
// --twin-tris-tol (3 %); draws may wander --draws-tol (25 %: dynamic culling moves them ±11 % within one dist, and
// they only need to catch a gross difference such as hold 51's 46 %); another build's own delta is accepted
// once two of its stagings in a row repeat their triangles within --stable-tol (1 %). A slot that fails is staged again
// before it measures (three readings at most); an earlier slot the judgement implicates is measured again at the end of
// the run; a slot whose measured counts leave its staged reading, or a report whose slots disagree at a pose, is VOID.
// --scene-check=off turns the gate off (a change that adds or removes draws on purpose).
//
// --hide-bots (cost rule v3, amended 2026-10-07; the mr2 draw census): every bot's vehicle is taken out of the frame
// (its render root hidden, every layer of it off, so no camera nor shadow camera draws it, and its near-shadow detail
// record cleared, so it takes no near-vehicle shadow slot from the player's hull) once the battle is frozen.
// The frozen bots stand wherever their routes put them at entry, and a build that changes a map's routes put a 62-draw
// ally in its chase frame in every cycle: tank draws, not the map's cost. Default on for map holds (the default staging
// --spec) and off for a vehicle hold (one that names its own --spec); =0 / =1 overrides. Each slot records the count.
//
// The terrain's LOD stream (2026-10-07, mr3; the whole-PR census): a staged map keeps building its fine terrain grids for
// ~10 s or more (terrain.ts updateLOD: 9,801 height samples a chunk, up to ~2 ms a frame until every chunk is done), longer
// on a map with costlier heights, so the pages of a hold sampled different loads. Every still pose now settles the stream
// first (world-residency-acquisition's settleResidencyTerrain: the lookahead built job by job until none is pending at the
// camera), and every sample records the geometries streamed while it ran (streamedDuring: 0 when the settle held).
//
// One browser per staging (2026-11-24, probe-fresh-browser-276): the run used to open ONE Chrome and a page per slot in
// it. Its tree grew slot by slot (what a closed page leaves behind in the browser's GPU and browser processes), and
// the browser guard's 10 GB tree cap (COT_BROWSER_TREE_CAP_MB) killed two ABBA runs on ruinspires desktop while the
// second slot's page staged, after the first had measured; a single-slot run of the same map finished clean. Every
// staging (a slot's page, and a page the agreement sends back to be staged again) now gets its own browser through the
// same guarded launch, and the browser before it is closed (its tree killed by its exact pids) before the launch. A slot
// is the unit of isolation: the ABBA order, the agreement and each page's own warm-up (entry, settle, terrain stream)
// are unchanged, and every slot starts from the same cold browser, where a later slot used to inherit the GPU process
// of the slots before it. Each slot record keeps its stagings' guard peaks (`browsers`: peak tree and renderer MB),
// so a run shows whether the tree stays flat across slots (tools/frame-budget-probe-browsers.selftest.mjs).
//
// Foreign GPU (2026-11-25, tree-breakdown-277): the second A/A of one dist on ruinspires had two samples at +164 % and
// +71 % GPU while the 1-min load stayed under 15. Each lined up with another program's GPU process at 88-141 % CPU, which
// the load average cannot see. foreignGpuCpu also counted the probe's own GPU process as foreign: it left out only direct
// children of the probe, and Chrome's GPU process is a grandchild. It now leaves out the probe's whole process tree.
// Before each slot the probe waits until the foreign GPU CPU, averaged over 10 s, is at most --gpu-quiet (25 %; 0 turns
// the gate off), for up to --gpu-quiet-wait-min (15). While the slot runs, it samples every 2 s. A slot in which any
// 10 s window went over the limit is tainted (record.foreignGpu.tainted), and the report marks each pair that has a
// tainted slot (tools/foreign-gpu.selftest.mjs).
//
// Clock and heat (2026-11-25, tree-breakdown-277): the third A/A ran chase 1080p 4.4 ms slower in both middle slots than
// in the outer ones, with no foreign GPU to blame. ABBA cancels a linear drift, not a bump in the middle of the run. Every
// sample now keeps its clock (start, end) and the machine's thermal state at each end (thermalState: macOS
// ProcessInfo.thermalState and pmset's CPU speed limit, no sudo), and so does the 15 s machine sampler. A bump can then
// be told apart: one that follows slot position, or one that follows clock time or heat (tools/probe-sample-clock.selftest.mjs).
//
// The A/A noise rule (2026-11-25, tree-breakdown-277; docs/PERFORMANCE.md "Frame budget"): one dist against itself on
// ruinspires desktop read up to +21.7 % GPU at chase 1080p from one ABBA. A delta is only as good as its view's A/A
// spread. tools/frame-budget-aa-noise.json keeps each view's spread: the widest single-ABBA delta of the clean A/A runs on
// record. `--report` puts it beside every delta (judgeReport). A delta of fewer than four pairs (one ABBA is two) inside
// the spread is INCONCLUSIVE, never a pass or a fail, and so is one within twice the spread of the bar the caller passes
// as --bar-pct. A view with no A/A of its own map borrows the widest spread on record at that view, and says so.
// Measure a near-bar change with --pattern=ABBAABBA (four pairs) or more (tools/aa-noise-rule.selftest.mjs).

import { browserGuardOf, launchGuardedBrowser } from './browser-launch.mjs';
import { openCaptureHold } from './capture-hold.mjs';
import { heldItemOutcome, heldRunExitCode, heldStopWhy } from './held-items.mjs';
import path from 'node:path';
import os from 'node:os';
import { execFileSync, execSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { preview } from 'vite';
import { bindFirstFree } from './capture-ports.mjs';
import puppeteer from 'puppeteer';
import {
  HULL_RELATIVE_POSES, MAP_PROBE_BROWSER_ARGS, MAP_PROBE_FOV, applyGroundPose, beginSoloBattle, isMainModule,
  resolveHullRelativePose, sleep,
} from './map-probe-runtime.mjs';
import { selectMapViews } from './map-view-probe-views.mjs';
import { CAPTURE_QUEUE_DIR, claimSessionMutex, createCaptureLock, reapDeadSessionMutex, releaseSessionMutexAt,
  sessionMutexHeldByAncestor, sessionMutexState } from './capture-lock.mjs';
import { settleResidencyTerrain } from './world-residency-acquisition.mjs';
import { captureLuminance, encodeLum } from './frame-capture-compare.mjs';
import {
  FRAME_PASS_TIMER_PROTOCOL, MID_RANGE_PROXIES, installFramePassTimer, pairDeltas, projectFrameMs, proxyRatios,
  summarizePassFrames,
} from './frame-pass-timer.mjs';
import { BOOT_LOADED_EXPRESSION } from './game-readiness.mjs';

const TOOL = 'frame-budget-probe';
const DEFAULTS = Object.freeze({
  pattern: 'ABBA', views: ['chase', 'centre-far'], viewports: ['1600x900', '1920x1080'], frames: 240, block: 30,
  sides: '13x14', spec: 't90m', preset: 'high', governor: 'pinned', port: 5395, budgetMin: 18, settleMs: 2500,
  tier: 'desktop', profileSeconds: 0, prefixFrames: 330, noFlush: false, segmented: false, scales: null, liveSeconds: 40,
  twinTrisTol: 3, drawsTol: 25, stableTol: 1, sceneCheck: true,
  hideBots: 'auto', gpuQuiet: 25, gpuQuietWaitMin: 15, gpuWindowMs: 10_000, barPct: null, aaNoise: null,
});
/** The prefix checkpoints a toggle block rotates through (its last one is the whole frame). */
const TOGGLE_CHECKPOINTS = Object.freeze(['world', 'clouds', 'shadow', 'scene', 'upscale']);
/** The CPU / draw labels each prefix step covers (the timer's labels refine world and shadow by render target). */
const STEP_LABELS = Object.freeze({
  world: ['world', 'world-water', 'world-grass', 'world-ocean'], clouds: ['clouds'],
  shadow: ['shadow', 'shadow-c0', 'shadow-c1', 'shadow-c2', 'shadow-c3'], scene: ['scene'],
});
/** The bank facing's switch (page side): every terrain program's uBank kind set to 0, or back to the value it was built with. */
function bankFacingToggle(on) {
  return `(() => {
    const D = window.__DEBUG, props = D.renderer.properties;
    let n = 0;
    D.scene.traverse((o) => {
      const mats = Array.isArray(o.material) ? o.material : o.material ? [o.material] : [];
      for (const m of mats) {
        const u = props.get(m)?.uniforms?.uBank;
        if (!u) continue;
        u.__bankKind ??= u.value.x;
        u.value.x = ${on ? 'u.__bankKind' : '0'};
        n++;
      }
    });
    if (!n) throw new Error('no terrain program carries uBank');
    return n;
  })()`;
}

/** The in-page switch of the paving (the street-paving toggle): off sets the terrain material's uRoadTex to 0 and its
 *  styled road net off (uRoadClass.z 0), so no road pixel runs the paving block (terrain.ts gRoadTex) — the paving the
 *  built-environment rows gave a map that had none (coastal, frontier, saltwind); on restores the row's values. */
function streetPavingToggle(on) {
  return `(() => {
    const D = window.__DEBUG, props = D.renderer.properties;
    let n = 0;
    D.scene.traverse((o) => {
      const mats = Array.isArray(o.material) ? o.material : o.material ? [o.material] : [];
      for (const m of mats) {
        const us = props.get(m)?.uniforms;
        if (!us?.uRoadTex || !us.uRoadClass) continue;
        us.uRoadTex.__pave ??= us.uRoadTex.value;
        us.uRoadClass.__net ??= us.uRoadClass.value.z;
        us.uRoadTex.value = ${on ? 'us.uRoadTex.__pave' : '0'};
        us.uRoadClass.value.z = ${on ? 'us.uRoadClass.__net' : '0'};
        n++;
      }
    });
    if (!n) throw new Error('no terrain program carries uRoadTex');
    return n;
  })()`;
}

/** Runtime A/B switches the probe can flip inside one page (off = the baseline). */
const FRAME_PROBE_TOGGLES = Object.freeze({
  // (built-env-270, DECISIONS 2026-11-05: "measure the bank-facing term's per-pixel cost against base on both quality
  // tiers") the terrain material's bank facing (terrain.ts uBank): off sets its kind to 0, so the uniform-gated block is
  // skipped on every terrain draw; on restores the map's row. The delta is the term's whole per-pixel cost.
  'bank-facing': Object.freeze({ on: bankFacingToggle(true), off: bankFacingToggle(false) }),
  // (built-env-270: the base-vs-lane scene step +4.6..6.2 ms on desktop) the paving on the roads of a map the rows paved
  'street-paving': Object.freeze({ on: streetPavingToggle(true), off: streetPavingToggle(false) }),
  // the static shadow-caster cache (engine/shadowStaticCache.ts): off forces every caster every frame
  'shadow-cache': Object.freeze({ on: 'window.__SHADOW_DEBUG = Object.assign(window.__SHADOW_DEBUG || {}, { noStaticCache: false })',
    off: 'window.__SHADOW_DEBUG = Object.assign(window.__SHADOW_DEBUG || {}, { noStaticCache: true })' }),
  // the cache's depth copy (2026-10-08, the perf lane: what one copy costs): the cache on both sides; on copies every depth
  // texture twice (the same texels again, so the picture holds), off once — the delta is one copy per copy the cache made
  // (the block's cache record counts them). The wrapper is installed by the first switch and stays, so both sides run it.
  'shadow-cache-copy2': Object.freeze({ on: shadowCacheCopyToggle(true), off: shadowCacheCopyToggle(false) }),
  // the scenery lane's field walls and everything on them (gauntlet wave 34): the wall pools (their modules carry a snow
  // map's snow load), the field prints' buckets (the run heads, the foot stones, the breaches, the mud aprons) and the
  // snow drifts; off hides them all, so the delta is the walls' whole frame cost (an upper bound on what the dressing
  // added to them)
  'field-walls': Object.freeze({
    on: `window.__DEBUG.scene.traverse((o) => { if (/^(destructible-wall(stone|adobe)(-broken)?|props-bucket-field(Stone|Mud)|props-snow-drifts)$/.test(o.name)) o.visible = true; })`,
    off: `window.__DEBUG.scene.traverse((o) => { if (/^(destructible-wall(stone|adobe)(-broken)?|props-bucket-field(Stone|Mud)|props-snow-drifts)$/.test(o.name)) o.visible = false; })` }),
  // the scenery lane (wave 34): the sandbag stacks and the nests' bedding (sceneryKit.ts buildSandbagStack and
  // buildSandbagBedding: the spoil, the spill and the emptied bag); off hides them, so the delta is their whole cost
  'sandbag-nests': Object.freeze({
    on: `window.__DEBUG.scene.traverse((o) => { if (/^(destructible-sandbag(big|small|wall)(-broken)?|props-sandbag-beds)$/.test(o.name)) o.visible = true; })`,
    off: `window.__DEBUG.scene.traverse((o) => { if (/^(destructible-sandbag(big|small|wall)(-broken)?|props-sandbag-beds)$/.test(o.name)) o.visible = false; })` }),
  // the scenery lane (wave 48, the merge's bench): both of the above at once — the field walls with their dressing and
  // the sandbag nests with their bedding
  'scenery-dressing': Object.freeze({
    on: `window.__DEBUG.scene.traverse((o) => { if (/^(destructible-wall(stone|adobe)(-broken)?|props-bucket-field(Stone|Mud)|props-snow-drifts|destructible-sandbag(big|small|wall)(-broken)?|props-sandbag-beds)$/.test(o.name)) o.visible = true; })`,
    off: `window.__DEBUG.scene.traverse((o) => { if (/^(destructible-wall(stone|adobe)(-broken)?|props-bucket-field(Stone|Mud)|props-snow-drifts|destructible-sandbag(big|small|wall)(-broken)?|props-sandbag-beds)$/.test(o.name)) o.visible = false; })` }),
  // the scenery lane (wave 48): the power lines' conductors on the wire material (wireMaterial.ts, one mesh); a tree
  // without that mesh has nothing to hide (its conductors are in the baked bucket), so read the toggle on the new tree
  'pylon-wires': Object.freeze({
    on: `window.__DEBUG.scene.traverse((o) => { if (o.name === 'props-pylon-wires') o.visible = true; })`,
    off: `window.__DEBUG.scene.traverse((o) => { if (o.name === 'props-pylon-wires') o.visible = false; })` }),
  // the wrecks lane (wrecks-270): the battlefield's static tank hulks, the merged wreck mesh and its shadow proxy
  // (props.ts finalizeWreckMeshes); off hides both, so the delta is the wrecks' whole frame cost on either build
  'tank-wrecks': Object.freeze({
    on: `window.__DEBUG.scene.traverse((o) => { if (o.name === 'tank-wrecks' || o.name === 'tank-wrecks-shadow') o.visible = true; })`,
    off: `window.__DEBUG.scene.traverse((o) => { if (o.name === 'tank-wrecks' || o.name === 'tank-wrecks-shadow') o.visible = false; })` }),
  // the scenery lane (wave 52): the boulders (props.ts rock-variant-0..2, and since the wave-74 cascade trim each one's
  // -far pool and its -shadow pool for the far cascades); off hides them, so the delta is their whole frame cost. Both
  // sides run without the static shadow cache, so every cascade redraws every boulder every frame, as it does while the
  // camera moves (an upper bound). ('on' restores a pool's own visibility: an empty LOD pool stays hidden.)
  'boulders': Object.freeze({
    on: `window.__SHADOW_DEBUG = Object.assign(window.__SHADOW_DEBUG || {}, { noStaticCache: true }); window.__DEBUG.scene.traverse((o) => { if (/^rock-variant-\\d(-far|-shadow)?$/.test(o.name)) o.visible = o.isInstancedMesh ? o.count > 0 : true; })`,
    off: `window.__SHADOW_DEBUG = Object.assign(window.__SHADOW_DEBUG || {}, { noStaticCache: true }); window.__DEBUG.scene.traverse((o) => { if (/^rock-variant-\\d(-far|-shadow)?$/.test(o.name)) o.visible = false; })` }),
  // (2026-10-19, black-screen-228) the battle's black-world guard (engine/blackWorldGuard.ts): its per-frame CPU checks
  // and the probe every 12 frames (two 16 x 9 fullscreen draws under occlusion queries, no readback); off, the wrappers
  // pass straight through. A page whose battle never armed the guard fails the toggle rather than measuring nothing.
  'black-guard': Object.freeze({
    on: `(() => { const g = window.__COT_BLACK_GUARD; if (!g) throw new Error('the black-world guard is not armed'); g.enabled = true; return g.stats(); })()`,
    off: `(() => { const g = window.__COT_BLACK_GUARD; if (!g) throw new Error('the black-world guard is not armed'); g.enabled = false; return g.stats(); })()` }),
  // the null control beside a toggle under a millisecond (docs/PERFORMANCE.md, "Light presets"): the same static
  // shadow cache state as the boulders' toggle, and a switch nothing reads, so its on-off delta is the machine's own
  // drift between blocks under other sessions' load
  'null-control': Object.freeze({
    on: `window.__SHADOW_DEBUG = Object.assign(window.__SHADOW_DEBUG || {}, { noStaticCache: true }); window.__COT_NULL_CONTROL = 1`,
    off: `window.__SHADOW_DEBUG = Object.assign(window.__SHADOW_DEBUG || {}, { noStaticCache: true }); window.__COT_NULL_CONTROL = 0` }),
  // the scenery lane (after wave 57): the telegraph poles (props.ts baked-pole-full and baked-pole-distance, the two
  // instanced pools of the sourced pole and its distance model); off hides them, so the delta is their whole frame cost.
  // Both sides run without the static shadow cache (an upper bound, as for the boulders)
  'telegraph-poles': Object.freeze({
    on: `window.__SHADOW_DEBUG = Object.assign(window.__SHADOW_DEBUG || {}, { noStaticCache: true }); window.__DEBUG.scene.traverse((o) => { if (/^baked-pole-(full|distance)$/.test(o.name)) o.visible = o.isInstancedMesh ? o.count > 0 : true; })`,
    off: `window.__SHADOW_DEBUG = Object.assign(window.__SHADOW_DEBUG || {}, { noStaticCache: true }); window.__DEBUG.scene.traverse((o) => { if (/^baked-pole-(full|distance)$/.test(o.name)) o.visible = false; })` }),
  // the water / grass simulations' idle sleep (waterRipples.ts, groundPressure.ts): off steps them every frame; the
  // ripple field falls asleep only after 20 s of quiet, so an 'on' block that follows an 'off' one waits that long
  'sim-sleep': Object.freeze({ on: 'window.__WORLD_SIM_DEBUG = Object.assign(window.__WORLD_SIM_DEBUG || {}, { noSleep: false })',
    off: 'window.__WORLD_SIM_DEBUG = Object.assign(window.__WORLD_SIM_DEBUG || {}, { noSleep: true })', onSettleMs: 21000 }),
  // the map-borders lane's additions past the edge (gauntlet wave 40): the farmsteads (hamlets, villages, churches, the
  // regional kits' buildings), the hedgerows and the ring forest's rows (shelter belts, road avenues: the placements
  // keyed below zero), drawn and cast; off hides them all, so the delta is their whole frame cost (an upper bound on
  // what the lane added: the head's own farms and hedges go too). Both sides run without the static shadow cache, so
  // every cascade redraws every caster every frame, as it does while the camera moves.
  'border-additions': Object.freeze({ on: borderAdditionsToggle(true), off: borderAdditionsToggle(false) }),
  // the mountains lane (2026-10-04, waves 53-54's bird views): the far shell's ground over its skyline under a high
  // camera's horizon (horizonPanorama.ts, the far earth and the apron); off is the shell before it (every texel over the
  // skyline open), so the delta is its whole cost on the shell's sky-reading fragments
  'far-earth': Object.freeze({
    on: `(() => { let n = 0; window.__DEBUG.scene.traverse((o) => { const a = o.userData && o.userData.panoAir; if (!a) return; if (a.offSkyline !== undefined) { a.uPanoSkyline.value = a.offSkyline; delete a.offSkyline; } a.uPanoHaze.value.w = a.uPanoHaze.value.x > 0 ? 1 : 0; n++; }); return { shells: n }; })()`,
    off: `(() => { let n = 0; window.__DEBUG.scene.traverse((o) => { const a = o.userData && o.userData.panoAir; if (!a) return; if (a.offSkyline === undefined) a.offSkyline = a.uPanoSkyline.value; a.uPanoSkyline.value = null; a.uPanoHaze.value.w = 0; n++; }); return { shells: n }; })()` }),
  // (2026-10-22) the map's air (world/mapAmbience.ts): its one or two late-FX draws; off hides them, so the delta is their
  // whole cost (in a live battle the pools keep the late pass running on both sides)
  'map-ambience': Object.freeze({
    on: `(() => { const a = window.__DEBUG.mapAmbience; a.setEnabled(true); return a.current ? { ...a.current.stats } : null; })()`,
    off: `(() => { const a = window.__DEBUG.mapAmbience; a.setEnabled(false); return a.current ? { ...a.current.stats } : null; })()` }),
  // its null control (docs/PERFORMANCE.md: a control beside any toggle under a millisecond): the same scene walk and
  // the same shells found, a flag the shader never reads switched, so its quartets give the blocks' own noise
  'far-earth-null': Object.freeze({
    on: `(() => { let n = 0; window.__DEBUG.scene.traverse((o) => { const a = o.userData && o.userData.panoAir; if (!a) return; a.nullControl = 1; n++; }); return { shells: n }; })()`,
    off: `(() => { let n = 0; window.__DEBUG.scene.traverse((o) => { const a = o.userData && o.userData.panoAir; if (!a) return; a.nullControl = 0; n++; }); return { shells: n }; })()` }),
  // the trees lane (2026-10-07, the coordinator's vegetation perf step 0): the near tree pools culled to the main
  // camera's view and their shadows' reach (vegetation.ts updateNearViewCull, opt-in since 2026-10-23); off draws every
  // near tree. The A/B that decides the cull's default
  // ground-269 (2026-11-04): the ground-surface table's laws in the terrain splat (groundSurfaceShader.ts: the sward's mosaic,
  // the close stones, the town floor, the detail relief's cap); off zeroes their four vectors on every terrain program —
  // the legacy look on the same build — so the delta is the laws' whole cost
  'ground-surfaces': Object.freeze({ on: groundSurfacesToggle(true), off: groundSurfacesToggle(false) }),
  // its null control: the same walk over the same programs, a uniform's value rewritten to itself
  'ground-surfaces-null': Object.freeze({ on: groundSurfacesToggle(null), off: groundSurfacesToggle(null) }),
  // (occlusion-cull-287) the colour pass's view gate (engine/viewGate.ts); off draws every pool and vehicle in the list
  'view-gate': Object.freeze({
    on: `(() => { const g = window.__VIEW_GATE = Object.assign(window.__VIEW_GATE || {}, { off: false }); return { ...g.stats }; })()`,
    off: `(() => { const g = window.__VIEW_GATE = Object.assign(window.__VIEW_GATE || {}, { off: true }); return { ...g.stats }; })()` }),
  'tree-cull': Object.freeze({
    on: `(() => { window.__TREE_DEBUG = Object.assign(window.__TREE_DEBUG || {}, { noViewCull: false }); return { noViewCull: false }; })()`,
    off: `(() => { window.__TREE_DEBUG = Object.assign(window.__TREE_DEBUG || {}, { noViewCull: true }); return { noViewCull: true }; })()` }),
});

/** The in-page switch of the ground-surface table's laws (the ground-surfaces toggle): true restores every terrain
 * program's four vectors as the build set them, false zeroes them, null rewrites them unchanged (the null control). */
function groundSurfacesToggle(on) {
  const act = on === true
    ? 'for (const k of NAMES) u[k].value.copy(keep[k]);'
    : on === false ? 'for (const k of NAMES) u[k].value.set(0, 0, 0, 0);' : 'for (const k of NAMES) u[k].value.copy(u[k].value);';
  return `(() => {
    const D = window.__DEBUG, props = D.renderer.properties, NAMES = ['uGsOpen', 'uGsWorn', 'uGsTown', 'uGsNear'];
    let n = 0;
    D.scene.traverse((o) => {
      const mats = Array.isArray(o.material) ? o.material : o.material ? [o.material] : [];
      for (const m of mats) {
        const u = props.get(m)?.uniforms;
        if (!u || !u.uGsOpen) continue;
        const keep = (u.__gsKeep ||= Object.fromEntries(NAMES.map((k) => [k, u[k].value.clone()])));
        ${act}
        n++;
      }
    });
    if (!n) throw new Error('no terrain program carries the ground-surface vectors');
    return { programs: n };
  })()`;
}

/** The in-page switch of the cache's depth copy (the shadow-cache-copy2 toggle): copy each depth texture twice, or once. */
export function shadowCacheCopyToggle(twice) {
  return `(() => {
    const R = window.__DEBUG.renderer;
    window.__SHADOW_DEBUG = Object.assign(window.__SHADOW_DEBUG || {}, { noStaticCache: false });
    if (!R.__fbpCopyOnce) {
      const once = R.copyTextureToTexture;
      R.__fbpCopyOnce = once;
      R.copyTextureToTexture = function (src, dst, ...rest) {
        once.call(this, src, dst, ...rest);
        if (R.__fbpCopyTwice && src && src.isDepthTexture) once.call(this, src, dst, ...rest);
      };
    }
    R.__fbpCopyTwice = ${twice ? 'true' : 'false'};
    return { copies: ${twice ? 2 : 1} };
  })()`;
}

/**
 * The in-page switch for the border additions: shows or hides the farmsteads and the hedgerows, and draws each ring
 * forest pool (impostors, shadow proxies, lobes) with or without its row trees. The first call moves each pool's row
 * instances behind the rest (every instanced attribute alike, matched by the instance's position to the row
 * placements); after that the switch only sets the pool's draw count.
 */
export function borderAdditionsToggle(show) {
  return `(() => {
    const show = ${show ? 'true' : 'false'};
    window.__SHADOW_DEBUG = Object.assign(window.__SHADOW_DEBUG || {}, { noStaticCache: true });
    const out = { farms: 0, hedges: 0, rows: 0, pools: 0, hidden: 0, impostors: 0 };
    window.__DEBUG.scene.traverse((o) => {
      if (o.name === 'border-farmsteads') { o.visible = show; out.farms++; }
      if (o.name === 'border-hedgerows') { o.visible = show; out.hedges++; }
      const record = o.userData && o.userData.horizonForest;
      if (!record || !record.placements) return;
      const P = record.placements, rows = new Set();
      for (let o2 = 0; o2 + 9 < P.length; o2 += 10) if (P[o2 + 8] < 0) rows.add(P[o2] + ',' + P[o2 + 2]);
      out.rows += rows.size;
      if (o.userData.horizonForestImpostors) out.impostors++;
      for (const mesh of o.children) {
        if (!mesh.isInstancedMesh) continue;
        let split = mesh.userData.borderRowSplit;
        if (!split) {
          const full = mesh.count, m = mesh.instanceMatrix.array, keep = [], drop = [];
          for (let j = 0; j < full; j++) (rows.has(m[j * 16 + 12] + ',' + m[j * 16 + 14]) ? drop : keep).push(j);
          const order = keep.concat(drop);
          const permute = (attr) => {
            if (!attr) return;
            const size = attr.itemSize, src = attr.array.slice();
            for (let k = 0; k < order.length; k++) for (let c = 0; c < size; c++) attr.array[k * size + c] = src[order[k] * size + c];
            attr.needsUpdate = true;
          };
          permute(mesh.instanceMatrix);
          permute(mesh.instanceColor);
          for (const name of Object.keys(mesh.geometry.attributes)) {
            const attr = mesh.geometry.attributes[name];
            if (attr.isInstancedBufferAttribute && attr.count === full) permute(attr);
          }
          split = mesh.userData.borderRowSplit = { full, kept: keep.length };
        }
        mesh.count = show ? split.full : split.kept;
        out.pools++;
        out.hidden += split.full - mesh.count;
      }
    });
    return out;
  })()`;
}

// ---------------------------------------------------------------------------------------------- arguments

export function parseFrameProbeArgs(argv) {
  const o = { ...DEFAULTS, roots: null, labels: null, maps: null, queries: null, toggle: null, shots: false, out: null,
    tag: 'fb', sessionMutex: null, report: null, emulate: null };
  const list = (v) => v.split(',').map((s) => s.trim()).filter(Boolean);
  for (const arg of argv) {
    const m = /^--([a-z][a-z-]*)(?:=(.*))?$/s.exec(arg);
    if (!m) throw new Error(`Unknown argument "${arg}" (flags are --name=value)`);
    const [, name, raw] = m;
    const need = () => { if (raw === undefined || raw === '') throw new Error(`--${name} needs a value`); return raw; };
    switch (name) {
      case 'roots': o.roots = list(need()).map((r) => path.resolve(r)); break;
      case 'labels': o.labels = list(need()); break;
      case 'maps': o.maps = list(need()); break;
      case 'views': o.views = list(need()); break;
      case 'viewports': o.viewports = list(need()); break;
      case 'pattern': o.pattern = need().toUpperCase(); break;
      case 'frames': o.frames = Math.max(30, Number(need()) || DEFAULTS.frames); break;
      case 'block': o.block = Math.max(5, Number(need()) || DEFAULTS.block); break;
      case 'sides': o.sides = need(); break;
      case 'spec': o.spec = need(); break;
      case 'preset': o.preset = need(); break;
      case 'governor': o.governor = need(); break;
      case 'emulate': o.emulate = need(); break;
      case 'queries': o.queries = (raw ?? '').split(','); break;
      case 'toggle': o.toggle = need(); break;
      case 'toggle-cycles': o.toggleCycles = Math.max(1, Number(need()) || 1); break;
      case 'toggle-warm': if (raw !== undefined) throw new Error('--toggle-warm takes no value'); o.toggleWarm = true; break;
      case 'shots': if (raw !== undefined) throw new Error('--shots takes no value'); o.shots = true; break;
      case 'hide-bots':
        if (raw === undefined || raw === '1') o.hideBots = true;
        else if (raw === '0') o.hideBots = false;
        else throw new Error('--hide-bots takes no value, =0 or =1');
        break;
      case 'port': o.port = Number(need()); break;
      case 'session-mutex': o.sessionMutex = path.resolve(need()); break;
      case 'budget-min': o.budgetMin = Number(need()); break;
      case 'settle-ms': o.settleMs = Number(need()); break;
      case 'prefix-frames': o.prefixFrames = Math.max(0, Number(need()) || 0); break;
      case 'no-flush': if (raw !== undefined) throw new Error('--no-flush takes no value'); o.noFlush = true; break;
      case 'segmented': if (raw !== undefined) throw new Error('--segmented takes no value'); o.segmented = true; break;
      case 'scales': o.scales = list(need()).map(Number); break;
      case 'live-seconds': o.liveSeconds = Math.max(5, Number(need()) || 40); break;
      case 'tier': o.tier = need(); break;
      case 'profile': o.profileSeconds = Math.max(1, Number(raw ?? 4) || 4); break;
      case 'out': o.out = path.resolve(need()); break;
      case 'tag': o.tag = need(); break;
      case 'report': o.report = list(need()).map((r) => path.resolve(r)); break;
      case 'twin-tris-tol': o.twinTrisTol = Number(need()); break;
      case 'draws-tol': o.drawsTol = Number(need()); break;
      case 'stable-tol': o.stableTol = Number(need()); break;
      case 'scene-check': o.sceneCheck = need() !== 'off'; break;
      case 'gpu-quiet': o.gpuQuiet = Number(need()); break;
      case 'gpu-quiet-wait-min': o.gpuQuietWaitMin = Number(need()); break;
      case 'bar-pct': o.barPct = Number(need()); break;
      case 'aa-noise': o.aaNoise = path.resolve(need()); break;
      default: throw new Error(`Unknown argument --${name}`);
    }
  }
  if (o.report) return o;
  if (!o.roots?.length) throw new Error('--roots=<tree>[,<tree>...] is required');
  if (!o.maps?.length) throw new Error('--maps=<id>[,<id>...] is required');
  if (!o.labels) o.labels = o.roots.map((r) => path.basename(r));
  if (o.labels.length !== o.roots.length) throw new Error('--labels must match --roots');
  if (o.queries && o.queries.length !== o.roots.length) throw new Error('--queries must match --roots');
  if (!/^[A-Z]+$/.test(o.pattern)) throw new Error('--pattern is a string of A, B, ... letters');
  for (const ch of o.pattern) if (ch.charCodeAt(0) - 65 >= o.roots.length) throw new Error(`--pattern letter ${ch} has no root`);
  if (!/^\d+x\d+$/.test(o.sides)) throw new Error('--sides is <allies>x<enemies> (13x14 = the 14 v 14 preset)');
  for (const v of o.viewports) if (!/^\d+x\d+$/.test(v)) throw new Error(`--viewports entries are WxH, got ${v}`);
  for (const v of o.views) {
    const [base, speed] = v.split('@');
    if (speed !== undefined && !(Number(speed) > 0 && Number(speed) <= 30)) throw new Error(`a moving view is <view>@<m/s> (0..30], got ${v}`);
    if (!(base in HULL_RELATIVE_POSES)) selectMapViews([base]);
  }
  if (!['pinned', 'live'].includes(o.governor)) throw new Error('--governor is pinned or live');
  if (o.scales && (o.governor !== 'pinned' || o.scales.some((v) => !(v > 0 && v <= 1)))) throw new Error('--scales are pinned render scales in (0, 1]');
  if (o.toggle && !FRAME_PROBE_TOGGLES[o.toggle]) throw new Error(`--toggle must be one of ${Object.keys(FRAME_PROBE_TOGGLES).join(', ')}`);
  if (o.emulate && !MID_RANGE_PROXIES[o.emulate]) throw new Error(`--emulate must be one of ${Object.keys(MID_RANGE_PROXIES).join(', ')}`);
  // a map hold stages the default tank; a vehicle hold names its own and keeps the field as it is
  if (o.hideBots === 'auto') o.hideBots = o.spec === DEFAULTS.spec;
  if (!(o.port >= 1024 && o.port < 65536)) throw new Error('--port must be a TCP port');
  for (const k of ['twinTrisTol', 'drawsTol', 'stableTol']) if (!(o[k] >= 0)) throw new Error('--twin-tris-tol, --draws-tol and --stable-tol are percentages');
  if (!o.out) o.out = path.resolve('.qa-dev', 'reports', TOOL);
  if (!/^[a-z0-9][a-z0-9-]*$/i.test(o.tag)) throw new Error('--tag must be a file-name token');
  return o;
}

/** The pinned opponents: every catalog id but the player, sorted, every k-th, `count` of them. */
export function pinnedOpponents(ids, playerSpecId, count) {
  const pool = [...new Set(ids)].filter((id) => id !== playerSpecId).sort();
  if (pool.length < count) throw new Error(`the catalog has ${pool.length} opponents for ${count} seats`);
  const stride = pool.length / count;
  const picked = [];
  for (let i = 0; i < count; i++) picked.push(pool[Math.floor(i * stride)]);
  return picked;
}

// ---------------------------------------------------------------------------------------------- page side

/** Before boot: long tasks, the preset (an explicit stored choice) and the sides switch. */
export function installObservers({ preset, allies, enemies }) {
  const tasks = [];
  window.__FBP = { tasks };
  try {
    window.localStorage.setItem('cot.gfxPreset', preset);
    window.localStorage.removeItem('cot.gfxAutoTier');
    const arrangement = { allies, enemies, waveSize: null, enemyNation: null };
    const all = {};
    for (const mode of ['standard', 'capture_the_flag', 'king_of_the_hill', 'turbo_ball', 'mars']) all[mode] = arrangement;
    window.localStorage.setItem('cot.game.teams.v1', JSON.stringify(all));
  } catch { /* storage blocked */ }
  try {
    new PerformanceObserver((list) => {
      for (const e of list.getEntries()) tasks.push({ t: +e.startTime.toFixed(1), ms: +e.duration.toFixed(1) });
    }).observe({ type: 'longtask', buffered: true });
  } catch { /* unsupported */ }
}

/** Freeze every bot and the player's inputs; pin (or release) the governor. */
export function freezeBattle(governor) {
  const D = window.__DEBUG;
  const roster = [];
  for (const e of D.game.tanks) {
    roster.push({ id: e.id, specId: e.specId, team: e.team, isPlayer: !!e.isPlayer });
    if (!e.isPlayer) e.aiCtl = null;
    if (e.input) { e.input.actionBits = 0; if ('throttle' in e.input) e.input.throttle = 0; if ('steer' in e.input) e.input.steer = 0; }
    if (e.state) e.state.speed = 0;
  }
  const P = D.post;
  try { P.resetPerfTrims?.(); } catch { /* optional */ }
  if (governor === 'pinned') {
    try { P.setAdaptiveSuspended?.(true); } catch { /* optional */ }
    try { P.pinDynScale?.(1); } catch { /* optional */ }
  } else {
    try { P.setAdaptiveSuspended?.(false); } catch { /* optional */ }
    try { P.pinDynScale?.(null); } catch { /* optional */ }
  }
  return { roster, dynScale: P.dynScale, perfTrim: P.perfTrim };
}

/**
 * --hide-bots: every vehicle but the player's out of the frame (root hidden, all its layers off); the count hidden.
 *
 * (2026-10-07, the whole-PR census) The hidden hulls also leave the near-vehicle shadow policy
 * (engine/nearVehicleShadowDetail.ts): it gives its slots to the nearest scene-child hulls that are `visible` and carry
 * `userData.nearShadowDetail` (VEHICLE_SHADOW_DETAIL_KEY), and battlePresentationRuntime sets every ally's root visible
 * again each frame, so hidden allies spawned nearer the camera took the slots and the player's hull cast through its convex
 * proxies — on one build and not the other wherever a layout moved the spawns (±16–19 shadow draws in the player's
 * cascades). Clearing the hidden hulls' detail record keeps the player in its slot on every build.
 */
export function hideOtherVehicles() {
  let hidden = 0;
  for (const e of window.__DEBUG.game.tanks) {
    const root = e.isPlayer ? null : e.visual?.root;
    if (!root) continue;
    root.visible = false;
    root.traverse((o) => o.layers.disableAll());
    if (root.userData) delete root.userData.nearShadowDetail;
    hidden++;
  }
  return hidden;
}

export async function awaitTextures(timeoutMs) {
  const state = window.__DEBUG.world?.minimapTextureState;
  if (!state?.promise) return { available: false };
  let timer;
  const started = performance.now();
  try {
    await Promise.race([state.promise, new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('timeout')), timeoutMs); })]);
  } catch { return { available: true, settled: !!state.settled, timedOut: true, waitedMs: Math.round(performance.now() - started) }; }
  finally { clearTimeout(timer); }
  return { available: true, settled: !!state.settled, waitedMs: Math.round(performance.now() - started) };
}

/**
 * A staged page's scene (page function): visible meshes, their instances and triangles (index or position count over
 * three, the draw range applied, times the instance count) by the scene's top two levels of groups — so a page that draws
 * more than its twin names the subtree that carries the extra draws.
 */
function sceneCensus() {
  const scene = window.__DEBUG?.scene;
  if (!scene) return null;
  const out = {};
  const name = (o) => (o.name || o.type || '?').slice(0, 48);
  const visit = (o, key) => {
    if (!o.visible) return;
    if (o.isMesh || o.isLine || o.isPoints || o.isSprite) {
      const g = o.geometry;
      const n = g ? (g.index ? g.index.count : (g.attributes?.position?.count ?? 0)) : 0;
      const dr = g?.drawRange, cnt = dr && Number.isFinite(dr.count) ? Math.min(dr.count, n) : n;
      const inst = o.isInstancedMesh ? o.count : 1;
      const e = out[key] ??= { meshes: 0, tris: 0, instances: 0 };
      e.meshes++; e.tris += Math.round(cnt / 3) * inst; e.instances += inst;
    }
    for (const c of o.children) visit(c, key);
  };
  for (const top of scene.children) {
    if (!top.visible) continue;
    if (top.children.length && !(top.isMesh || top.isLine || top.isPoints)) for (const c of top.children) visit(c, `${name(top)}/${name(c)}`);
    else visit(top, name(top));
  }
  return out;
}

/** Geometries the terrain LOD stream built while a sample ran (null when either reading is missing). */
export function streamedDuring(before, after) {
  const a = before?.terrainStreamed, b = after?.terrainStreamed;
  return Number.isFinite(a) && Number.isFinite(b) ? b - a : null;
}

/** Settle the terrain LOD stream at the current pose (a page without the API reports why instead of failing the slot). */
async function settleTerrainStream(page) {
  return page.evaluate(settleResidencyTerrain).catch((error) => ({ error: String(error?.message ?? error).slice(0, 200) }));
}

/** A summary's scene pass counts (the draws and triangles the agreement reads) and the frame's draws. */
const sceneOf = (summary) => (summary ? { calls: summary.passes?.scene?.calls?.med ?? null, tris: summary.passes?.scene?.tris?.med ?? null,
  all: summary.calls?.med ?? null } : null);

/** Percent difference of two counts against the smaller (Infinity when either is missing or zero). */
const pctOff = (a, b) => (a > 0 && b > 0 ? Math.abs(a - b) / Math.min(a, b) * 100 : Infinity);

/**
 * The pages' agreement. `pages` is [{ key, root, history: [{ calls, tris, seq? }, …] }] — every staging of a page, the
 * latest last (seq orders the stagings of one root across its pages). Twins (pages of one root) agree on triangles within
 * twinTris % and on draws within draws %; of two that do not, the one with more triangles is staged again (the over-drawn
 * state of holds 48 and 51 adds geometry). A page of another root than the base may differ from the base twins' median —
 * its own geometry — once the reading before it on its root (its own earlier staging, or another page of that root)
 * repeats its triangles within stable % and its draws within draws %; with no reading before it, it is staged again, or
 * waits when its root has stagings still to come (expectMore). A page still unsettled after maxReadings readings voids
 * the judgement. Returns { verdict: 'agree' | 'restage' | 'void', restage: [key], accepted: [{ key, trisPct, drawsPct }],
 * pending: [key], notes }.
 */
export function judgeScenes(pages, { twinTris = 3, draws = 25, stable = 1, maxReadings = 3, expectMore = [], baseRoot = pages[0]?.root } = {}) {
  const notes = [], restage = new Set(), accepted = [], pending = [];
  let voided = false;
  const last = (p) => p.history[p.history.length - 1] ?? {};
  const median = (xs) => {
    const v = xs.filter((x) => x > 0).sort((a, b) => a - b), m = v.length >> 1;
    return v.length ? (v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2) : null;
  };
  const live = pages.filter((p) => p.history.length);
  const byRoot = new Map();
  for (const p of live) byRoot.set(p.root, [...(byRoot.get(p.root) ?? []), p]);
  const unsettled = (p, why) => {
    if (p.history.length >= maxReadings) { voided = true; notes.push(`${p.key}: ${why} after ${p.history.length} reading(s) — void`); }
    else { restage.add(p.key); notes.push(`${p.key}: ${why} — staged again`); }
  };
  // 1. twins: every page of a root against the root's median
  for (const [root, group] of byRoot) {
    if (group.length < 2) continue;
    const mt = median(group.map((p) => last(p).tris)), mc = median(group.map((p) => last(p).calls));
    // (two twins pairwise — against their mean each would get half the gap; three or more against their median)
    const off = group.length === 2
      ? (pctOff(last(group[0]).tris, last(group[1]).tris) > twinTris || pctOff(last(group[0]).calls, last(group[1]).calls) > draws ? group : [])
      : group.filter((p) => pctOff(last(p).tris, mt) > twinTris || pctOff(last(p).calls, mc) > draws);
    if (!off.length) continue;
    if (group.length === 2) {
      const [x, y] = group;
      const worse = (last(x).tris ?? 0) !== (last(y).tris ?? 0) ? ((last(x).tris ?? 0) > (last(y).tris ?? 0) ? x : y)
        : ((last(x).calls ?? 0) >= (last(y).calls ?? 0) ? x : y);
      unsettled(worse, `twins of ${root === baseRoot ? 'the base' : 'one build'} disagree (${last(x).calls}/${last(y).calls} draws, `
        + `${last(x).tris}/${last(y).tris} triangles)`);
    } else for (const p of off) unsettled(p, `off its twins' median (${last(p).calls} draws against ${mc}, ${last(p).tris} triangles against ${mt})`);
  }
  // 2. another root's pages against the base twins' median: equal, or its own delta once a staging repeats it
  const base = byRoot.get(baseRoot) ?? [];
  const bt = median(base.map((p) => last(p).tris)), bc = median(base.map((p) => last(p).calls));
  const baseSettled = !voided && base.length > 0 && base.every((p) => !restage.has(p.key));
  for (const [root, group] of byRoot) {
    if (!baseSettled || root === baseRoot || group.some((p) => restage.has(p.key))) continue;
    const readings = group.flatMap((p) => p.history.map((h, i) => ({ ...h, key: p.key, order: h.seq ?? i }))).sort((a, b) => a.order - b.order);
    const latestKey = readings[readings.length - 1]?.key;
    for (const p of group) {
      const r = last(p), tp = pctOff(r.tris, bt), dp = pctOff(r.calls, bc);
      if (tp <= twinTris && dp <= draws) continue;
      // its root's stagings either side of it (a re-stage of the same page, or another page of the root): one that repeats
      // it makes the delta the build's own geometry
      const at = readings.findIndex((x) => x.key === p.key && x.order === (r.seq ?? p.history.length - 1));
      const near = [readings[at - 1], readings[at + 1]].filter(Boolean);
      const prev = near[0] ?? null;
      const twin = near.find((x) => pctOff(r.tris, x.tris) <= stable && pctOff(r.calls, x.calls) <= draws);
      if (twin) {
        accepted.push({ key: p.key, trisPct: +(((r.tris - bt) / bt) * 100).toFixed(2), drawsPct: +(((r.calls - bc) / bc) * 100).toFixed(2) });
        notes.push(`${p.key}: its own delta, repeated across a staging (${r.calls} draws, ${r.tris} triangles against the base's ${bc} / ${bt}) — accepted`);
      } else if (prev && p.key !== latestKey) notes.push(`${p.key}: not repeated by its root's next staging — that staging answers for the pair`);
      else if (prev) unsettled(p, `moved between stagings (${prev.calls} → ${r.calls} draws, ${prev.tris} → ${r.tris} triangles)`);
      else if (expectMore.includes(root)) { pending.push(p.key); notes.push(`${p.key}: off the base by ${tp.toFixed(1)} % triangles — its root's next staging must repeat it`); }
      else unsettled(p, `off the base by ${tp.toFixed(1)} % triangles / ${dp.toFixed(1)} % draws (its own geometry only if a re-stage repeats it)`);
    }
  }
  return { verdict: voided ? 'void' : restage.size ? 'restage' : 'agree', restage: [...restage], accepted, pending, notes };
}

/** The live graphics state a record is read against. */
function graphicsState() {
  const D = window.__DEBUG;
  const c = D.renderer.domElement;
  const t = D.lighting?.getShadowTelemetry?.();
  return {
    preset: D.quality?.resolvePresetName?.() ?? null,
    canvas: [c.width, c.height], renderScale: Number(c.dataset.renderScale) || null, dynScale: D.post.dynScale,
    perfTrim: D.post.perfTrim, postAa: c.dataset.postAa || null, lightFx: c.dataset.lightFx || null,
    shadowSizes: t ? t.cascades.map((x) => x.size) : null, shadowMaxFar: t?.maxFar ?? null,
    programs: D.renderer.info.programs?.length ?? null,
    // the terrain LOD stream's running count of streamed geometries (the sample's streamedDuring is its after − before)
    terrainStreamed: D.world?.group?.children?.find?.((c) => c.name === 'terrain')?.userData?.streamingStats?.streamedGeometryCount ?? null,
    // the static shadow-caster cache's running counts (null on a build without it): a sample's paths are the
    // difference of its graphics and graphicsAfter readings
    staticCache: t?.staticCache ? {
      reuses: (t.staticCache.reuses || []).reduce((a, v) => a + (v || 0), 0),
      rebuilds: (t.staticCache.rebuilds || []).reduce((a, v) => a + (v || 0), 0),
      unsettled: t.staticCache.unsettled ?? null, fullRenders: t.staticCache.fullRenders, contentChanges: t.staticCache.contentChanges,
      promoted: t.staticCache.promoted, lastRebuildReason: t.staticCache.lastRebuildReason, targetBytes: t.staticCache.targetBytes,
      hashMs: t.staticCache.hashMs, staticCasters: t.staticCache.staticCasters,
    } : null,
  };
}

/**
 * Mid-range emulation for a LIVE governor: a GPU-only burn (one fullscreen draw into a 64² target, a loop of
 * `iterations`) drawn right before the final pass — inside the governor's own GPU sample (post.ts opens it in
 * dynGovern and closes it after the upscaler) — so the governor sees the proxy's GPU time: real / ratio. The real
 * frame is the governor's sample minus the burn's known cost; the burn's cost per iteration is calibrated with the
 * probe's own query on frames where the governor's timer is paused (a pin at the current scale, released again;
 * every 4 s). The main thread is untouched, so a main-thread-bound frame stays one.
 */
function installGpuEmulator(ratio) {
  if (window.__FBP_EMULATOR) return window.__FBP_EMULATOR.state;
  const D = window.__DEBUG; const R = D.renderer; const gl = R.getContext(); const post = D.post;
  const ext = gl.getExtension('EXT_disjoint_timer_query_webgl2');
  if (!ext) return { ok: false, reason: 'no timer query' };
  const vs = '#version 300 es\nin vec2 p; void main(){ gl_Position = vec4(p, 0.0, 1.0); }';
  const fs = '#version 300 es\nprecision highp float; uniform int uN; uniform float uS; out vec4 o;\n'
    + 'void main(){ vec2 v = gl_FragCoord.xy * 0.001 + uS; float a = 0.0; for (int i = 0; i < 200000; i++) { if (i >= uN) break; v = fract(v * 1.618 + vec2(0.13, 0.37)); a += v.x * v.y; } o = vec4(a * 1e-6); }';
  const compile = (type, src) => { const sh = gl.createShader(type); gl.shaderSource(sh, src); gl.compileShader(sh); return sh; };
  const prog = gl.createProgram();
  gl.attachShader(prog, compile(gl.VERTEX_SHADER, vs)); gl.attachShader(prog, compile(gl.FRAGMENT_SHADER, fs));
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return { ok: false, reason: gl.getProgramInfoLog(prog) };
  const buf = gl.createBuffer(); const vao = gl.createVertexArray(); const tex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 64, 64, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
  const fbo = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  gl.bindVertexArray(vao);
  gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const loc = gl.getAttribLocation(prog, 'p');
  gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
  gl.bindVertexArray(null);
  R.resetState();
  const uN = gl.getUniformLocation(prog, 'uN'), uS = gl.getUniformLocation(prog, 'uS');
  const state = { ok: true, ratio, msPerIteration: 0, iterations: 0, realMs: 0, burnMs: 0, governorMs: null, calibrations: 0, frames: 0 };
  let calibrating = 0, calibrationQ = null, lastCalibrationAt = -1e9, pendingCalibration = null;
  const draw = (n, query) => {
    if (n <= 0 && !query) return;
    if (query) gl.beginQuery(ext.TIME_ELAPSED_EXT, query);
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo); gl.viewport(0, 0, 64, 64);
    gl.disable(gl.BLEND); gl.disable(gl.DEPTH_TEST); gl.disable(gl.CULL_FACE); gl.disable(gl.SCISSOR_TEST);
    gl.useProgram(prog); gl.uniform1i(uN, Math.max(1, n)); gl.uniform1f(uS, (state.frames++ % 97) * 0.01);
    gl.bindVertexArray(vao); gl.drawArrays(gl.TRIANGLES, 0, 3); gl.bindVertexArray(null);
    if (query) gl.endQuery(ext.TIME_ELAPSED_EXT);
    R.resetState(); // three cached the bindings this draw replaced
  };
  const upscaler = post.upscaler;
  const original = upscaler.render;
  upscaler.render = function (...args) {
    const now = performance.now();
    if (pendingCalibration && gl.getQueryParameter(pendingCalibration.q, gl.QUERY_RESULT_AVAILABLE)) {
      const ms = gl.getQueryParameter(pendingCalibration.q, gl.QUERY_RESULT) / 1e6; gl.deleteQuery(pendingCalibration.q);
      if (!gl.getParameter(ext.GPU_DISJOINT_EXT) && ms > 0) {
        const c = ms / pendingCalibration.n;
        state.msPerIteration = state.msPerIteration ? state.msPerIteration * 0.5 + c * 0.5 : c;
        state.calibrations++;
      }
      pendingCalibration = null;
    }
    if (!pendingCalibration && (now - lastCalibrationAt > 4000 || !state.msPerIteration) && !calibrating) {
      // pause the governor's timer for a frame (a pin at the current scale) and time the burn alone
      calibrating = 2; lastCalibrationAt = now;
      post.pinDynScale(post.dynScale);
    }
    if (calibrating === 1) {
      const n = state.iterations > 0 ? state.iterations : 4000;
      const q = gl.createQuery(); draw(n, q); pendingCalibration = { q, n };
    } else if (!calibrating) {
      // the governor's sample holds real + burn; the burn's own cost is known per iteration
      const governorMs = post.gpuFrameMs;
      if (governorMs !== null && state.msPerIteration > 0) {
        state.governorMs = governorMs;
        const real = Math.max(0.5, governorMs - state.burnMs);
        state.realMs = state.realMs ? state.realMs + (real - state.realMs) * 0.25 : real;
        const target = state.realMs * (1 / ratio - 1);
        state.iterations = Math.max(0, Math.min(200000, Math.round(target / state.msPerIteration)));
        state.burnMs = state.iterations * state.msPerIteration;
      }
      if (state.iterations > 0) draw(state.iterations, null);
    }
    if (calibrating) { calibrating--; if (!calibrating) post.pinDynScale(null); }
    return original.apply(this, args);
  };
  window.__FBP_EMULATOR = { state, uninstall() { upscaler.render = original; delete window.__FBP_EMULATOR; } };
  return state;
}

/**
 * A moving view (`<view>@<m/s>`): the pose glides along its own horizontal heading at the given speed, the camera and
 * its target each keeping their clearance over the ground, set just before every lighting update (so the cascades fit
 * the frame's camera). `restart()` returns it to the start of the path. Serialized into the page.
 */
function installMover(speed) {
  const D = window.__DEBUG; const V = D.camera.position.constructor; const hf = D.world.heightField;
  const look = D.camera.getWorldDirection(new V());
  const cam0 = D.camera.position.clone(); const at0 = cam0.clone().addScaledVector(look, 40);
  const dir = new V(look.x, 0, look.z).normalize();
  const camClear = cam0.y - hf.getHeightAt(cam0.x, cam0.z), atClear = at0.y - hf.getHeightAt(at0.x, at0.z);
  const fov = D.camera.fov; const c = new V(), a = new V();
  let t0 = null;
  const L = D.lighting; const original = L.update;
  L.update = function (...args) {
    if (t0 !== null) {
      const d = speed * (performance.now() - t0) / 1000;
      c.copy(cam0).addScaledVector(dir, d); c.y = hf.getHeightAt(c.x, c.z) + camClear;
      a.copy(at0).addScaledVector(dir, d); a.y = hf.getHeightAt(a.x, a.z) + atClear;
      D.rig.setExternalPose(c, a, fov);
    }
    return original.apply(this, args);
  };
  window.__FBP_MOVER = {
    restart() { t0 = performance.now(); },
    uninstall() { L.update = original; t0 = null; D.rig.setExternalPose(cam0, at0, fov); delete window.__FBP_MOVER; },
  };
  return { speed, camClear: +camClear.toFixed(2), heading: [+dir.x.toFixed(3), +dir.z.toFixed(3)] };
}

/** Chunk name of a script URL ('/assets/audioEngine-ab12cd34.js' → 'audioEngine'); V8's pseudo nodes keep their names. */
export function chunkOfUrl(url, functionName = '') {
  if (!url) return /^\(.*\)$/.test(functionName) ? functionName : '(native)';
  const base = url.split(/[?#]/)[0].split('/').pop() || url;
  return base.replace(/\.m?js$/, '').replace(/-[a-z0-9_]{6,}$/i, '');
}

/** Self time per chunk from a CDP profile (each sample charged the delta to the next one). */
export function profileSelfByChunk(profile) {
  const chunkOf = new Map();
  for (const node of profile.nodes) chunkOf.set(node.id, chunkOfUrl(node.callFrame?.url, node.callFrame?.functionName));
  const totals = new Map();
  const { samples = [], timeDeltas = [] } = profile;
  for (let i = 0; i < samples.length; i++) {
    const us = timeDeltas[i + 1] ?? 0;
    const chunk = chunkOf.get(samples[i]) ?? '(unknown)';
    totals.set(chunk, (totals.get(chunk) || 0) + us);
  }
  return [...totals].map(([chunk, us]) => ({ chunk, ms: +(us / 1000).toFixed(2) })).sort((a, b) => b.ms - a.ms);
}

async function profileMainThread(page, seconds) {
  const cdp = await page.target().createCDPSession();
  try {
    await cdp.send('Profiler.enable');
    await cdp.send('Profiler.setSamplingInterval', { interval: 200 });
    await page.evaluate(() => { window.__FBP_PROFILE_FRAMES = 0; const tick = () => { window.__FBP_PROFILE_FRAMES++; window.__FBP_PROFILE_RAF = requestAnimationFrame(tick); }; window.__FBP_PROFILE_RAF = requestAnimationFrame(tick); });
    await cdp.send('Profiler.start');
    await sleep(seconds * 1000);
    const { profile } = await cdp.send('Profiler.stop');
    const frames = await page.evaluate(() => { cancelAnimationFrame(window.__FBP_PROFILE_RAF); return window.__FBP_PROFILE_FRAMES; });
    const byChunk = profileSelfByChunk(profile);
    const perFrame = (ms) => (frames ? +(ms / frames).toFixed(3) : null);
    const audio = byChunk.filter((c) => /audio|sound|voice|vehicleRig|weaponAudio|mixer|procedural|ambience|crewRadio|sfx/i.test(c.chunk));
    const audioMs = audio.reduce((sum, c) => sum + c.ms, 0);
    return { seconds, frames, byChunk: byChunk.slice(0, 24).map((c) => ({ ...c, perFrameMs: perFrame(c.ms) })),
      audio: { chunks: audio.map((c) => c.chunk), ms: +audioMs.toFixed(2), perFrameMs: perFrame(audioMs) } };
  } finally {
    await cdp.send('Profiler.disable').catch(() => {});
    await cdp.detach().catch(() => {});
  }
}

// ---------------------------------------------------------------------------------------------- host side

function loadAverage() { return os.loadavg().map((v) => +v.toFixed(2)); }
const THERMAL_STATES = Object.freeze(['nominal', 'fair', 'serious', 'critical']);
/**
 * The machine's thermal state, read without sudo (2026-11-25, tree-breakdown-277): macOS's own ProcessInfo.thermalState
 * (0 nominal, 1 fair, 2 serious, 3 critical; osascript, about 60 ms) and pmset's CPU speed limit when it has recorded one
 * (`pmset -g therm`; often nothing on Apple silicon). powermetrics needs sudo and is not used. A field is null when its
 * reading is unavailable. `run(file, args)` is for a receipt.
 */
export function thermalState({ run = (file, args) => execFileSync(file, args, { encoding: 'utf8', timeout: 5000, stdio: ['ignore', 'pipe', 'ignore'] }) } = {}) {
  let level = null, speedLimit = null;
  try {
    const n = Number(String(run('osascript', ['-l', 'JavaScript', '-e', "ObjC.import('Foundation'); $.NSProcessInfo.processInfo.thermalState"])).trim());
    if (Number.isInteger(n) && n >= 0 && n < THERMAL_STATES.length) level = n;
  } catch { /* unavailable */ }
  try {
    const m = /CPU_Speed_Limit\s*=\s*(\d+)/.exec(String(run('pmset', ['-g', 'therm'])));
    if (m) speedLimit = Number(m[1]);
  } catch { /* unavailable */ }
  return { level, state: level === null ? null : THERMAL_STATES[level], speedLimit };
}
/**
 * One measured sample with its clock and the machine's thermal state at each end, so a delta can be lined up against
 * time and heat (the chase 1080p bump in the middle slots of an A/A, 2026-11-25). `now` and `thermal` are for a receipt.
 */
export async function timedSample(measure, { now = () => new Date(), thermal = thermalState } = {}) {
  const start = now(), thermalStart = thermal();
  const measured = await measure();
  const end = now();
  return { ...measured, clock: { start: start.toISOString(), end: end.toISOString(), ms: end - start }, thermal: { start: thermalStart, end: thermal() } };
}
/** `ps -axo pid=,ppid=,pcpu=,command=` output as rows. */
export function parseCpuRows(text) {
  const rows = [];
  for (const line of text.split('\n')) {
    const m = line.match(/^\s*(\d+)\s+(\d+)\s+([\d.]+)\s+(.*)$/);
    if (m) rows.push({ pid: Number(m[1]), ppid: Number(m[2]), cpu: Number(m[3]), command: m[4] });
  }
  return rows;
}
/** Whether `pid` is `root` or descends from it through any number of parents (a parent cycle ends the walk). */
export function inTreeOf(pid, root, ppidOf) {
  const seen = new Set();
  for (let p = pid; p > 1 && !seen.has(p); p = ppidOf.get(p) ?? 0) {
    if (p === root) return true;
    seen.add(p);
  }
  return false;
}
/**
 * CPU of the GPU processes outside this process's own tree (another tool's headless Chrome, the user's browser): the
 * shared GPU's foreign load, by proxy. The probe's own GPU process is a grandchild (probe -> Chrome -> GPU) and is
 * reported apart as `own`. `rows` and `ownPid` are for a receipt; by default they are this machine's `ps` and this process.
 */
export function foreignGpuCpu({ rows = null, ownPid = process.pid } = {}) {
  try {
    rows ??= parseCpuRows(execSync('ps -axo pid=,ppid=,pcpu=,command=', { encoding: 'utf8' }));
    const ppidOf = new Map(rows.map((r) => [r.pid, r.ppid]));
    let cpu = 0, n = 0, ownCpu = 0, ownN = 0;
    for (const r of rows) {
      if (!/--type=gpu-process/.test(r.command)) continue;
      if (inTreeOf(r.pid, ownPid, ppidOf)) { ownCpu += r.cpu; ownN++; } else { cpu += r.cpu; n++; }
    }
    return { cpu: +cpu.toFixed(1), processes: n, own: { cpu: +ownCpu.toFixed(1), processes: ownN } };
  } catch { return { cpu: -1, processes: -1 }; }
}
/**
 * A rolling window of foreign GPU CPU samples. `add(at, cpu)` returns the mean over the last `windowMs` and whether the
 * window is full (`windowMs` since the first sample), or null when detection is unavailable (cpu < 0). `summary()` gives
 * the highest full-window mean, and `tainted` when that mean went over `limit` (a limit of 0 never taints).
 */
export function gpuWindow({ limit, windowMs = 10_000 } = {}) {
  const recent = [];
  let first = null, samples = 0, max = 0, maxWindowMean = 0;
  return {
    add(at, cpu) {
      if (!(cpu >= 0)) return null;
      first ??= at;
      samples++;
      max = Math.max(max, cpu);
      recent.push({ at, cpu });
      while (recent[0].at <= at - windowMs) recent.shift();
      const mean = recent.reduce((sum, r) => sum + r.cpu, 0) / recent.length;
      const full = at - first >= windowMs;
      if (full) maxWindowMean = Math.max(maxWindowMean, mean);
      return { mean: +mean.toFixed(1), full };
    },
    summary() {
      return { limit, windowMs, samples, max: +max.toFixed(1), maxWindowMean: +maxWindowMean.toFixed(1),
        tainted: limit > 0 && maxWindowMean > limit };
    },
  };
}
/**
 * The run gate: wait until the foreign GPU CPU, averaged over `windowMs`, is at most `limit`, for up to `maxWaitMs`.
 * The load average cannot see another program on the GPU. Returns { quiet, waitedMs, mean }. A limit of 0 skips the gate,
 * and so does detection being unavailable. `sample`, `pause`, `now` and `aborted` are for a receipt.
 */
export async function waitForQuietGpu({ limit, windowMs = 10_000, everyMs = 1000, maxWaitMs = 15 * 60_000, sample = foreignGpuCpu,
  pause = sleep, now = Date.now, aborted = () => false } = {}) {
  if (!(limit > 0)) return { quiet: true, waitedMs: 0, skipped: 'off' };
  const started = now();
  const recent = gpuWindow({ limit, windowMs });
  for (;;) {
    const reading = recent.add(now(), sample().cpu);
    const waitedMs = now() - started;
    if (reading === null) return { quiet: true, waitedMs, skipped: 'unavailable' };
    if (reading.full && reading.mean <= limit) return { quiet: true, waitedMs, mean: reading.mean };
    if (waitedMs >= maxWaitMs || aborted()) return { quiet: false, waitedMs, mean: reading.mean };
    await pause(everyMs);
  }
}

/**
 * The FIFO, then (optionally) the session mutex — taken only while the FIFO is ours; a busy mutex returns the FIFO.
 * Nested holds (2026-11-02 audit S4): COT_LANE_HOLD=1 skipped both with no check that any hold backed it, so a leftover
 * export ran GPU probes unlocked. A child of a hold nests in the FIFO through the hold's token (capture-lock nestedEnv), or
 * on COT_LANE_HOLD=1 (a lane-hold helper's probe) only when the FIFO's live owner is an ancestor of it: acquire() checks
 * both against the live owner record and otherwise queues. It nests in the session mutex only while the mutex's live owner
 * is an ancestor (`mutexNested`), where it used to wait behind its own parent.
 * (round 2 U38 review) The FIFO half holds through the one wrapper (tools/capture-hold.mjs openCaptureHold). Its five
 * callers (this probe, time-to-battle-probe, battle-spike-census, battle-memory-probe, shadow-cache-truth) held the lock with
 * their own refresh timers and no cap, so past the 20-min cap each kept it however many waited: time-to-battle-probe's
 * budget is 60 min, battle-spike-census has none by default, battle-memory-probe and shadow-cache-truth none at all. Now
 * past the cap with anyone waiting the hold's `signal` aborts, its guarded browsers are stopped after the grace and its
 * launches refused, and a work still running then loses the FIFO; a signal lets the caller's finally run. The turn given
 * back is the hold's release, and the mutex is still taken only while the FIFO is held. `hold` is the wrapper's options (the
 * label is the script's name; `signals: []` for a caller with its own SIGINT/SIGTERM handler). Resolves { round, signal, refresh, release }:
 * release() lets the mutex go, then the FIFO, and resolves once the hold is out.
 */
export async function acquireProbeLocks({ sessionMutex = null, log = () => {}, fifoTimeoutMs = 3 * 60 * 60 * 1000,
  mutexWaitMs = 60_000, mutexIdleWaitMs = 45 * 60_000, lock = createCaptureLock(), tryMutex = defaultTryMutex,
  releaseMutex = defaultReleaseMutex, pause = sleep, mutexBusy = defaultMutexBusy, holderQueued = defaultHolderQueued,
  mutexNested = defaultMutexNested, hold: holdOptions = {} } = {}) {
  let ticket = null; // the first ticket: our place in the FIFO, kept across a turn given back
  for (let round = 1; ; round++) {
    const hold = await openCaptureHold({ label: path.basename(process.argv[1] ?? 'probe-locks').replace(/\.m?js$/, ''), ...holdOptions, lock,
      timeoutMs: fifoTimeoutMs, ...(ticket ? { ticket } : {}) });
    ticket ??= lock.lastTicket ?? null;
    const handle = (mutexHeld) => ({ round, signal: hold.signal, refresh: () => lock.refresh(),
      release: () => { if (mutexHeld) releaseMutex(sessionMutex); return hold.release(); } });
    // nothing of the hold outlives a refusal or its stop (a signal while the mutex is waited for)
    const giveUp = async (error) => { await hold.release(); return error; };
    if (!sessionMutex) return handle(false);
    if (mutexNested(sessionMutex)) {
      log(`session mutex held by an ancestor of this process: nested in it (round ${round})`);
      return handle(false);
    }
    // a holder queued behind us cannot release while we hold the head: give the turn back at once; any other holder
    // (between its own captures) gets mutexWaitMs
    const queued = holderQueued(sessionMutex);
    const started = Date.now();
    for (;;) {
      if (tryMutex(sessionMutex)) {
        log(`capture FIFO and session mutex held (round ${round})`);
        return handle(true);
      }
      if (queued || Date.now() - started >= mutexWaitMs) break;
      if (hold.signal.aborted) throw await giveUp(hold.signal.reason);
      lock.refresh();
      await pause(500);
    }
    if (lock.nested) {
      // (round 2 Q20) nested in an ancestor's FIFO hold (its token, or COT_LANE_HOLD under its live hold): giving the turn
      // back frees nothing, since the ancestor keeps the FIFO, so this looped for good in 45-minute rounds. A mutex holder
      // queued behind that hold can never free it: refused at once. Any other holder gets one bounded wait.
      if (queued) {
        throw await giveUp(new Error(`session mutex ${sessionMutex}: its holder is queued behind the FIFO hold this probe is nested in (an ancestor's), so `
          + 'it can never free; run the probe without --session-mutex, or under the mutex\'s holder'));
      }
      const waitFrom = Date.now();
      while (Date.now() - waitFrom < mutexIdleWaitMs) {
        await pause(5_000);
        if (hold.signal.aborted) throw await giveUp(hold.signal.reason);
        lock.refresh();
        if (tryMutex(sessionMutex)) {
          log(`session mutex held, nested in an ancestor's FIFO hold (round ${round})`);
          return handle(true);
        }
      }
      throw await giveUp(new Error(`session mutex ${sessionMutex} still busy after ${Math.round(mutexIdleWaitMs / 60_000)} min, nested in an ancestor's FIFO hold `
        + '(giving the turn back would free nothing)'));
    }
    await hold.release();
    log(`session mutex busy at the FIFO head (its holder ${queued ? 'is queued behind us' : `kept it ${Math.round(mutexWaitMs / 1000)} s`}): `
      + `turn given back; re-entering at our place once it is free (round ${round})`);
    // no ticket while the holder works, then our original ticket: the next head is not the same standoff, and the
    // turn given back costs one holder's batch, not the whole queue
    const waitFrom = Date.now();
    while (mutexBusy(sessionMutex) && Date.now() - waitFrom < mutexIdleWaitMs) await pause(5_000);
    await pause(2_000);
  }
}
/**
 * (round 3 A5) One owner of a probe unit's end under the pair's hold (acquireProbeLocks): 'done', 'failed' or 'left'.
 * The hold's cap stop lands mid-unit as a rule: its signal aborts at a cap check and its guarded browsers are stopped one
 * grace later, while a unit (a frame-budget slot, a memory scenario, a spike battle, a shadow map, a time-to-battle build)
 * runs for minutes. Each caller read the signal only before a unit, so the unit the stop cut was counted as failed, or
 * crashed the tool (tools/probe-unit-stop.selftest.mjs). A unit the hold's stop came before, or that throws once it came
 * (its browser stopped under it), is 'left' for the next run; one that throws while the hold holds is 'failed'; one that
 * returns is 'done' (what finished after the stop is whole). `unit(signal)` runs the unit; { outcome, value, error, why }.
 * (round 4 review) The rule is tools/held-items.mjs heldItemOutcome's, the long hold users' runHeldItem without its
 * checkpoint (this pair's hold has none between units): one owner, where this was a copy.
 */
export function runProbeUnit(locks, unit) { return heldItemOutcome(locks.signal, unit); }
/** Why the pair's hold was stopped, in one line (the lock's cap with a waiter, a budget, a signal): held-items' heldStopWhy. */
export const probeStopWhy = heldStopWhy;
/** A run with units left for the next one exits 3, unless a signal (128 + n) or a failure already set its code
 *  (held-items' heldRunExitCode, whose failure, `heldRunExitCode({ failed: true })`, outranks this 3 and never a signal's). */
export function markUnitsLeft() { heldRunExitCode({ left: true }); }

function mutexOwner(dir) {
  try { return Number(readFileSync(path.join(dir, 'pid'), 'utf8').trim()) || null; } catch { return null; }
}
// (2026-11-02 audit S4) the session mutex is an owned lock directory (capture-lock.mjs claimSessionMutex): a killed
// holder's mutex is reaped, where a bare mkdir stayed held for good and cost every later round its 45-minute wait
function defaultMutexBusy(dir) {
  const { state } = sessionMutexState(dir);
  return state === 'live' || state === 'unowned';
}
function defaultMutexNested(dir) {
  return sessionMutexHeldByAncestor(dir);
}
function defaultHolderQueued(dir) {
  const owner = mutexOwner(dir);
  if (!owner) return false;
  try { return readdirSync(CAPTURE_QUEUE_DIR).some((name) => name.endsWith(`-${owner}.t`)); } catch { return false; }
}
function defaultTryMutex(dir) {
  if (claimSessionMutex(dir)) return true;
  return reapDeadSessionMutex(dir) && Boolean(claimSessionMutex(dir));
}
function defaultReleaseMutex(dir) {
  releaseSessionMutexAt(dir);
}

/** A preview of `root`'s dist on `port`, or (port 0 or absent) on the capture slot's first free preview port, else an
 *  OS-assigned one (capture-ports.mjs). Resolves { close, port: the port bound }. */
export async function openPreview(root, port = 0) {
  if (!existsSync(path.join(root, 'dist', 'index.html'))) throw new Error(`root ${root} has no dist/index.html (run npm run build there)`);
  const { server } = await bindFirstFree((tried) => preview({ root, configFile: false, logLevel: 'error', preview: { host: '127.0.0.1', port: tried, strictPort: true } }),
    { ports: port ? [port] : null, fallback: !port });
  return { close: () => server.close(), port: server.httpServer.address().port };
}

export async function poseView(page, name) {
  if (name in HULL_RELATIVE_POSES) {
    return page.evaluate(`(() => {
      const resolveHullRelativePose = ${resolveHullRelativePose.toString()};
      const D = window.__DEBUG; const st = D.game.player.state; const V = D.camera.position.constructor;
      const pose = resolveHullRelativePose({ pos: st.pos, yaw: st.yaw }, ${JSON.stringify(name)}, ${JSON.stringify(HULL_RELATIVE_POSES)}, ${MAP_PROBE_FOV});
      D.rig.setExternalPose(new V(...pose.cam), new V(...pose.at), pose.fov);
      return { cam: pose.cam.map((v) => +v.toFixed(1)), at: pose.at.map((v) => +v.toFixed(1)) };
    })()`);
  }
  const pose = await applyGroundPose(page, selectMapViews([name])[0], { settleMs: 0 });
  return { cam: pose.cam.map((v) => +v.toFixed(1)), at: pose.at.map((v) => +v.toFixed(1)) };
}

export const grassSettled = () => {
  const g = window.__DEBUG.world?._tallGrass?.getState?.();
  return !g || !g.enabled || (!g.near.pending && !g.far.pending);
};

async function sampleView(page, options, { moving = false } = {}) {
  // segmented pieces over-count on ANGLE Metal (their command-buffer spans overlap: the pieces summed to 4-5x the
  // whole frame in the 2026-10-02 pilots), so they are a diagnostic only (--segmented); the per-pass split is the
  // prefix decomposition — one query per frame from its start to a rotating checkpoint
  // a live governor owns the TIME_ELAPSED target (post.ts samples every fourth frame): the probe keeps to the CPU
  const modesOf = () => (options.governor === 'live' ? ['cpu'] : options.segmented ? ['whole', 'segmented'] : ['whole']);
  const sample = async (frames, modes = modesOf(), checkpoints = undefined) => {
    // a moving view starts its path again for every sample, so each block of an A B B A covers the same ground
    if (moving) await page.evaluate(() => window.__FBP_MOVER.restart());
    return page.evaluate((cfg) => window.__FRAME_PASS_TIMER.sample(cfg),
      { frames, block: options.block, modes, flush: !options.noFlush, timeoutMs: Math.max(60000, frames * 400), ...(checkpoints ? { checkpoints } : {}) });
  };
  if (options.governor === 'live') {
    // the governor's own record: the scale it holds, its GPU sample, the presented cadence, every half second
    const series = await page.evaluate(async (seconds) => {
      const D = window.__DEBUG; const c = D.renderer.domElement; const out = [];
      const t0 = performance.now();
      while (performance.now() - t0 < seconds * 1000) {
        await new Promise((r) => setTimeout(r, 500));
        const e = window.__FBP_EMULATOR?.state;
        out.push({ t: +((performance.now() - t0) / 1000).toFixed(1), dynScale: D.post.dynScale, gpuMs: D.post.gpuFrameMs,
          frameEmaMs: Number(c.dataset.frameEmaMs) || null, fps: Number(c.dataset.fps) || null, renderScale: Number(c.dataset.renderScale) || null,
          emulatedRealMs: e ? +e.realMs.toFixed(2) : null, burnMs: e ? +e.burnMs.toFixed(2) : null });
      }
      return out;
    }, options.liveSeconds);
    const result = await sample(options.frames);
    return { result, series };
  }
  if (!options.toggle) {
    const result = await sample(options.frames);
    const prefix = options.prefixFrames > 0 ? await sample(options.prefixFrames, ['prefix']) : null;
    return { result, prefix };
  }
  const t = FRAME_PROBE_TOGGLES[options.toggle];
  const half = Math.max(30, Math.round(options.frames / 2));
  const blocks = [];
  let previous = 'on';
  // (wrecks-270, Main 11-09) --toggle-cycles=N repeats the cycle N times, alternating A B B A with B A A B so a warm-up
  // curve cancels as well as a straight drift; --toggle-warm samples one unpooled 'warm' block first (round 6's orchard
  // pages ran their first block 4-9 ms slower than the rest on both builds)
  const order = [...(options.toggleWarm ? ['warm'] : []),
    ...Array.from({ length: options.toggleCycles ?? 1 }, (_, i) => (i % 2 ? ['on', 'off', 'off', 'on'] : ['off', 'on', 'on', 'off'])).flat()];
  for (const sideName of order) {
    const side = sideName === 'warm' ? 'on' : sideName;
    // (what the switch reports it did, kept with the block: a toggle that finds nothing to switch shows it here)
    const switched = await page.evaluate(t[side]);
    await sleep(side === 'on' && previous === 'off' && t.onSettleMs ? t.onSettleMs : 700);
    const state = await page.evaluate(() => {
      const w = window.__DEBUG.world; const g = w?._tallGrass?.pressure; const r = w?.group?.getObjectByName?.('terrain')?.userData?.waterRipples ?? null;
      const c = window.__DEBUG.lighting?.getShadowTelemetry?.().staticCache;
      return { pressureSkipped: g?.skippedFrames ?? null, pressureSteps: g?.steps ?? null, rippleAsleep: r?.asleep ?? null,
        cacheReuses: c ? (c.reuses || []).reduce((a, v) => a + (v || 0), 0) : null, cacheRebuilds: c ? (c.rebuilds || []).reduce((a, v) => a + (v || 0), 0) : null };
    });
    // a toggle block's frames rotate through a few prefix checkpoints: the simulations' step, the shadow maps' step,
    // the scene's and the whole frame (the last checkpoint), each from the same block of one pose; the static shadow
    // cache's own record of the block beside them (cacheTrace: its rebuilds, reuses and copies frame by frame, and why)
    await page.evaluate(cacheTrace, 'start');
    const result = await sample(half, ['prefix'], TOGGLE_CHECKPOINTS);
    const cache = await page.evaluate(cacheTrace, 'stop');
    blocks.push({ side: sideName, state, switched: switched ?? null, result, cache });
    previous = side;
  }
  await page.evaluate(t.on);
  return { toggle: options.toggle, blocks };
}

/**
 * The static shadow cache's record of a sample (engine/shadowStaticCache.ts telemetry, read every frame from rAF; the
 * 2026-10-08 cache question): per cascade the rebuilds and the reuses, the ordinary renders (and those of a cascade whose
 * pose had not settled), the copies, the content changes and promotions, the rebuilds by reason, the hash's time, and the
 * first frames as a pattern (R a rebuild, . reuses only, u reuses beside ordinary renders, f ordinary renders only, - no
 * cascade rendered). A build with the cache's frame record (the telemetry's `reasons` and `contentKinds`, lighting's
 * `staticCacheFrame`) gives the rebuilds by their own reasons, the content changes by kind and the first changed casters,
 * and each cascade's pose moves; a build without it charges a frame's rebuilds to the last reason it gave. Serialized into
 * the page: 'start' arms it, 'stop' returns the record.
 */
export function cacheTrace(cmd) {
  const lighting = () => window.__DEBUG.lighting;
  const tel = () => lighting()?.getShadowTelemetry?.()?.staticCache ?? null;
  let T = window.__FBP_CACHE_TRACE;
  if (!T) {
    T = window.__FBP_CACHE_TRACE = { active: false, last: null, update: -1, frames: [] };
    const grew = (now, before) => {
      if (!now) return null;
      const out = {};
      for (const k of Object.keys(now)) { const d = now[k] - ((before && before[k]) || 0); if (d) out[k] = d; }
      return out;
    };
    const step = () => {
      if (T.active) {
        const t = tel();
        if (t && T.last) {
          const n = Math.max(t.rebuilds.length, t.reuses.length, T.last.rebuilds.length, T.last.reuses.length);
          const rb = [], ru = [];
          for (let i = 0; i < n; i++) {
            rb.push((t.rebuilds[i] || 0) - (T.last.rebuilds[i] || 0));
            ru.push((t.reuses[i] || 0) - (T.last.reuses[i] || 0));
          }
          // the frame record of the lighting update this frame ran (none on a dormant frame: the record keeps the last one's)
          const r = lighting()?.staticCacheFrame ?? null;
          const fresh = !!r && r.frame !== T.update;
          if (r) T.update = r.frame;
          T.frames.push({ rb, ru, copies: t.copies - T.last.copies, full: t.fullRenders - T.last.fullRenders,
            unsettled: t.unsettled - T.last.unsettled, content: t.contentChanges - T.last.contentChanges,
            promotions: t.promotions - T.last.promotions, demotions: t.demotions - T.last.demotions,
            reason: t.lastRebuildReason, hashMs: t.hashMs, reasons: grew(t.reasons, T.last.reasons), kinds: grew(t.contentKinds, T.last.contentKinds),
            moveMask: fresh ? r.moveMask : 0, changed: fresh && r.content ? `${r.content}:${r.changed}` : '' });
        }
        T.last = t;
      }
      requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }
  if (cmd === 'start') {
    T.frames = []; T.last = tel(); T.update = lighting()?.staticCacheFrame?.frame ?? -1; T.active = true;
    return T.last ? { enabled: T.last.enabled } : null;
  }
  T.active = false;
  const end = tel();
  if (!end) return null;
  const f = T.frames;
  const total = (xs) => xs.reduce((a, v) => a + v, 0);
  const sum = (get) => f.reduce((a, x) => a + get(x), 0);
  const record = f.some((x) => x.reasons);
  const cascades = f.reduce((m, x) => Math.max(m, x.rb.length), 0);
  const perCascade = [];
  for (let i = 0; i < cascades; i++) {
    perCascade.push({ rebuilds: sum((x) => x.rb[i] || 0), reuses: sum((x) => x.ru[i] || 0), ...(record ? { moves: sum((x) => (x.moveMask >> i) & 1) } : {}) });
  }
  const reasons = {}, contentKinds = {}, changed = [];
  for (const x of f) {
    if (record) for (const [k, v] of Object.entries(x.reasons || {})) reasons[k] = (reasons[k] || 0) + v;
    else {
      const r = total(x.rb);
      if (r > 0) reasons[x.reason || '?'] = (reasons[x.reason || '?'] || 0) + r;
    }
    for (const [k, v] of Object.entries(x.kinds || {})) contentKinds[k] = (contentKinds[k] || 0) + v;
    if (x.changed && changed.length < 8 && !changed.includes(x.changed)) changed.push(x.changed);
  }
  const hash = f.map((x) => x.hashMs).filter(Number.isFinite).sort((a, b) => a - b);
  const pattern = f.slice(0, 60).map((x) => {
    const r = total(x.rb), u = total(x.ru);
    return r ? 'R' : u ? (x.full ? 'u' : '.') : x.full ? 'f' : '-';
  }).join('');
  return {
    frames: f.length, enabled: end.enabled, failed: end.failed, perCascade,
    rebuilds: sum((x) => total(x.rb)), reuses: sum((x) => total(x.ru)), full: sum((x) => x.full), unsettled: sum((x) => x.unsettled),
    copies: sum((x) => x.copies), contentChanges: sum((x) => x.content), promotions: sum((x) => x.promotions),
    demotions: sum((x) => x.demotions), promoted: end.promoted, staticCasters: end.staticCasters, reasons, exactReasons: record,
    ...(record ? { contentKinds, changed, moves: sum((x) => (x.moveMask ? 1 : 0)) } : {}),
    hashMsMed: hash.length ? hash[Math.floor((hash.length - 1) / 2)] : null, pattern, targetBytes: end.targetBytes,
  };
}

/** A slot the pages' agreement sends back to be staged again before it measures. */
export class RestageSignal extends Error {}

/** One slot: every staging on a page of a fresh browser (`openBrowser()` closes the one before it and launches the next);
 *  `stage` is the page's work (measureOnPage; a receipt's stand-in). */
export async function measureSlot(openBrowser, options, slot, gate = null, stage = measureOnPage) {
  const [w0, h0] = options.viewports[0].split('x').map(Number);
  const [allies, enemies] = options.sides.split('x').map(Number);
  for (;;) {
    const page = await (await openBrowser()).newPage();
    try {
      return await stage(page, options, slot, { w0, h0, allies, enemies }, gate);
    } catch (error) {
      if (!(error instanceof RestageSignal)) throw error;
    } finally {
      await page.close().catch(() => {});
    }
  }
}

async function measureOnPage(page, options, slot, { w0, h0, allies, enemies }, gate = null) {
  const errors = [];
  page.on('pageerror', (error) => errors.push(String(error?.message ?? error).slice(0, 400)));
  await page.setViewport({ width: w0, height: h0, deviceScaleFactor: 1 });
  await page.evaluateOnNewDocument(installObservers, { preset: options.preset, allies, enemies });
  const gotoAt = Date.now();
  const query = [`nosplash=1`, `tier=${options.tier}`, slot.query].filter(Boolean).join('&');
  await page.goto(`http://127.0.0.1:${options.port}/?${query}`, { waitUntil: 'domcontentloaded', timeout: 180000 });
  await page.waitForFunction(BOOT_LOADED_EXPRESSION, { timeout: 300000 });
  const readyMs = Date.now() - gotoAt;
  const catalog = await page.evaluate(() => window.__DEBUG.game.allTanks.map((e) => e.specId));
  const opponents = pinnedOpponents(catalog, options.spec, allies + enemies);
  await page.evaluate((ids) => { const f = window.__DEBUG.flags; f.forceRoster = ids; f.rosterExact = true; }, opponents);
  const entryAt = Date.now();
  await beginSoloBattle(page, { specId: options.spec, mapId: slot.mapId, timeoutMs: 420000 });
  const entryMs = Date.now() - entryAt;
  const textures = await page.evaluate(awaitTextures, 90000);
  const frozen = await page.evaluate(freezeBattle, options.governor);
  const hiddenBots = options.hideBots ? await page.evaluate(hideOtherVehicles) : 0;
  if (options.hideBots) console.log(`[${TOOL} ${new Date().toISOString().slice(11, 19)}] ${slot.key}: ${hiddenBots} bot vehicle(s) hidden (--hide-bots)`);
  await page.waitForFunction(grassSettled, { timeout: 30000, polling: 250 }).catch(() => {});
  const timer = await page.evaluate(installFramePassTimer);
  let emulator = null;
  if (options.emulate) emulator = await page.evaluate(installGpuEmulator, proxyRatios(MID_RANGE_PROXIES[options.emulate]).gpuRatio);
  await sleep(options.settleMs);
  // the pages' agreement: the scene at the first pose — 30 whole frames' scene draws and triangles and the census —
  // judged against the slots before this one; a slot sent back is staged again on a new page, a void one never measures
  let staged = null;
  if (gate) {
    await poseView(page, options.views[0].split('@')[0]);
    await sleep(1200);
    await page.waitForFunction(grassSettled, { timeout: 20000, polling: 250 }).catch(() => {});
    await settleTerrainStream(page);
    const read = await page.evaluate((cfg) => window.__FRAME_PASS_TIMER.sample(cfg),
      { frames: 30, block: options.block, modes: ['whole'], flush: !options.noFlush, timeoutMs: 60000 });
    staged = { ...sceneOf(summarizePassFrames(read)), census: await page.evaluate(sceneCensus).catch(() => null) };
    const verdict = await gate(staged);
    if (verdict.action === 'restage') throw new RestageSignal(verdict.note);
    if (verdict.action === 'void') {
      return { mapId: slot.mapId, readyMs, entryMs, void: `pages disagree: ${verdict.note}`, scene: staged, samples: [], pageErrors: errors };
    }
    staged.accepted = verdict.accepted ?? [];
  }
  const samples = [];
  for (const viewport of options.viewports) {
    const [w, h] = viewport.split('x').map(Number);
    if (w !== page.viewport().width || h !== page.viewport().height) {
      await page.setViewport({ width: w, height: h, deviceScaleFactor: 1 });
      await sleep(1500);
    }
    for (const view of options.views) {
      const [viewName, speedText] = view.split('@');
      const pose = await poseView(page, viewName);
      const moving = speedText !== undefined;
      if (moving) pose.mover = await page.evaluate(installMover, Number(speedText));
      await sleep(1200);
      await page.waitForFunction(grassSettled, { timeout: 20000, polling: 250 }).catch(() => {});
      const terrainSettle = moving ? null : await settleTerrainStream(page);
      if (options.governor === 'live') await sleep(Math.max(0, options.settleMs * 3)); // let the governor walk
      for (const scale of options.scales ?? [null]) {
        if (scale !== null) { await page.evaluate((v) => window.__DEBUG.post.pinDynScale(v), scale); await sleep(1200); }
        await sleep(options.settleMs);
        const graphics = await page.evaluate(graphicsState);
        const measured = await timedSample(() => sampleView(page, options, { moving }));
        const after = await page.evaluate(graphicsState);
        const suffix = scale === null ? '' : `-s${Math.round(scale * 100)}`;
        if (options.shots) {
          const stem = path.join(options.out, `${options.tag}-${slot.key}-${viewport}-${view}${suffix}`);
          await page.screenshot({ path: `${stem}.png` });
          // the pose once more as luminance, rendered and read in one task (tools/frame-capture-compare.mjs)
          writeFileSync(`${stem}.lum`, encodeLum(await page.evaluate(captureLuminance)));
        }
        const emulation = options.emulate ? await page.evaluate(() => ({ ...window.__FBP_EMULATOR?.state })) : null;
        samples.push({ viewport, view: `${view}${suffix}`, scale, pose, graphics, graphicsAfter: after, emulation, terrainSettle,
          streamedDuring: streamedDuring(graphics, after), ...measured });
      }
      if (moving) await page.evaluate(() => window.__FBP_MOVER.uninstall());
      if (options.scales) await page.evaluate(() => window.__DEBUG.post.pinDynScale(1));
    }
  }
  // --profile[=s]: a CDP CPU profile of the main thread at the first pose, self time grouped by chunk (the audio
  // engine, the world, three, the entry...), per presented frame — attribution for what no timer label covers
  let cpuProfile = null;
  if (options.profileSeconds) {
    await poseView(page, options.views[0].split('@')[0]);
    await sleep(1500);
    cpuProfile = await profileMainThread(page, options.profileSeconds);
  }
  const memory = await page.evaluate(() => {
    const R = window.__DEBUG.renderer;
    return { geometries: R.info.memory.geometries, textures: R.info.memory.textures, programs: R.info.programs?.length ?? null,
      heapMB: performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1048576) : null };
  });
  const tasks = await page.evaluate(() => window.__FBP.tasks);
  // the scenery lane (wave 74): the rocks' repartition passes (props.ts rockLodTrace, the last 64), so a moving view's
  // long tasks can be lined up with them
  const rockLod = await page.evaluate(() => {
    const trace = window.__DEBUG.scene.getObjectByName('props')?.userData?.rockLodTrace;
    if (!trace) return null;
    const passes = [];
    for (let k = Math.max(0, trace.n - 64); k < trace.n; k++) passes.push({ t: +trace.at[k % 64].toFixed(1), ms: +trace.ms[k % 64].toFixed(3) });
    return { total: trace.n, passes };
  });
  return { mapId: slot.mapId, readyMs, entryMs, textures, timer, emulator, scene: staged, frozen: { dynScale: frozen.dynScale, perfTrim: frozen.perfTrim },
    bots: { hidden: !!options.hideBots, count: hiddenBots },
    roster: { count: frozen.roster.length, player: frozen.roster.find((r) => r.isPlayer)?.specId ?? null,
      opponents, teams: frozen.roster.reduce((a, r) => { a[r.team] = (a[r.team] || 0) + 1; return a; }, {}) },
    samples, cpuProfile, memory, longTasks: { total: tasks.length, over100: tasks.filter((t) => t.ms >= 100).length, max: tasks.reduce((m, t) => Math.max(m, t.ms), 0),
      list: tasks.slice(-300) }, rockLod,
    pageErrors: errors };
}

/** (tree-breakdown-277) A slot's tree peak for its log line: the largest staging's peak, then what it was made of at
 *  that sample (GB per process type, largest first) and the vite server's RSS, e.g.
 *  `9.22 GB (gpu-process 4.71, renderer 4.12, browser 0.28, utility 0.11; vite 0.41)`. */
export function formatTreePeak(browsers) {
  const watched = browsers.filter((b) => b.peakTreeMb != null);
  if (!watched.length) return 'unwatched';
  const peak = watched.reduce((a, b) => (b.peakTreeMb > a.peakTreeMb ? b : a));
  const gb = (mb) => (mb / 1024).toFixed(2);
  const parts = Object.entries(peak.peakBreakdown?.byType ?? {}).sort((a, b) => b[1] - a[1]).map(([type, mb]) => `${type} ${gb(mb)}`);
  const vite = peak.peakBreakdown?.companionsMb?.vite;
  const tail = [parts.join(', '), vite != null ? `vite ${gb(vite)}` : ''].filter(Boolean).join('; ');
  return `${gb(peak.peakTreeMb)} GB${tail ? ` (${tail})` : ''}`;
}

/** One probe run over the slots still to measure. `deps` (round 3 A5) are the run's outside world, for a receipt that
 *  drives it without a browser: the locks, the browser launch, the preview server, the slot's measurement
 *  (`measure(openBrowser, options, slot, gate)`) and the guard record of a launched browser (its peaks). */
export async function runFrameProbe(options, { acquireLocks = acquireProbeLocks, launchBrowser = (launchOptions, guardOptions) => launchGuardedBrowser(puppeteer, launchOptions, guardOptions),
  openServer = openPreview, measure = measureSlot, guardOf = browserGuardOf, quietGpu = waitForQuietGpu, gpuSample = foreignGpuCpu,
  gpuEveryMs = 2000 } = {}) {
  mkdirSync(options.out, { recursive: true });
  const log = (line) => console.log(`[${TOOL} ${new Date().toISOString().slice(11, 19)}] ${line}`);
  const slotFile = (key) => path.join(options.out, `${options.tag}-${key}.json`);
  const slotsFor = (mapId) => [...options.pattern].map((ch, i) => {
    const r = ch.charCodeAt(0) - 65;
    return { mapId, root: options.roots[r], label: options.labels[r], query: options.queries?.[r] || '', key: `${mapId}-s${i}-${options.labels[r]}` };
  });
  const todo = options.maps.flatMap(slotsFor).filter((s) => {
    try { return !!JSON.parse(readFileSync(slotFile(s.key), 'utf8')).failed; } catch { return true; }
  });
  if (!todo.length) { log('every slot is already measured'); return { ok: true, remaining: 0 }; }
  const locks = await acquireLocks({ sessionMutex: options.sessionMutex, log });
  const refresh = setInterval(() => locks.refresh(), 30000);
  refresh.unref();
  const machine = { cores: os.cpus().length, loadStart: loadAverage(), samples: [] };
  const sampler = setInterval(() => machine.samples.push({ at: new Date().toISOString(), load1: +os.loadavg()[0].toFixed(2), foreignGpu: gpuSample(),
    thermal: thermalState() }), 15000);
  const started = Date.now();
  let browser = null, server = null, serving = null, ok = true, remaining = 0, voided = 0;
  // the pages' agreement: every staging's scene reading per slot (a resumed slot's from its record), judged per map in
  // pattern order with the pattern's first root as the base
  const sceneOpts = { twin: options.twinTrisTol, draws: options.drawsTol, stable: options.stableTol };
  const staging = new Map();
  let seq = 0;
  for (const s of options.maps.flatMap(slotsFor)) {
    try {
      const prior = JSON.parse(readFileSync(slotFile(s.key), 'utf8'));
      if (!prior.failed && prior.scene?.tris) staging.set(s.key, { key: s.key, root: s.root, history: [{ calls: prior.scene.calls, tris: prior.scene.tris, seq: seq++ }] });
    } catch { /* not measured yet */ }
  }
  const revisit = new Set();
  const gateFor = (slot, queue, qi) => async (reading) => {
    const entry = staging.get(slot.key) ?? { key: slot.key, root: slot.root, history: [] };
    staging.set(slot.key, entry);
    entry.history.push({ calls: reading.calls, tris: reading.tris, seq: seq++ });
    const mapSlots = slotsFor(slot.mapId);
    const pagesNow = mapSlots.map((s) => staging.get(s.key)).filter(Boolean);
    const later = queue.slice(qi + 1).filter((s) => s.mapId === slot.mapId).map((s) => s.root);
    const j = judgeScenes(pagesNow, { twinTris: sceneOpts.twin, draws: sceneOpts.draws, stable: sceneOpts.stable,
      expectMore: later, baseRoot: mapSlots[0].root });
    log(`${slot.key} scene ${reading.calls} draws / ${reading.tris} triangles — ${j.verdict}${j.notes.length ? `: ${j.notes.join('; ')}` : ''}`);
    // an earlier slot the judgement sends back measures again at the end of the run (its record is set aside now)
    for (const k of j.restage) {
      if (k === slot.key) continue;
      const earlier = mapSlots.find((s) => s.key === k);
      try {
        const rec = JSON.parse(readFileSync(slotFile(k), 'utf8'));
        writeFileSync(slotFile(k), JSON.stringify({ ...rec, failed: `scene: staged again after ${slot.key} (${j.notes.join('; ')})` }, null, 1));
      } catch { /* not on disk */ }
      if (earlier) revisit.add(earlier);
    }
    if (j.verdict === 'void') return { action: 'void', note: j.notes.join('; ') };
    if (j.restage.includes(slot.key)) return { action: 'restage', note: j.notes.join('; ') };
    return { action: 'measure', accepted: j.accepted };
  };
  // one browser per staging: the slot's stagings' guard peaks (a browser's are read once it is closed)
  const launchOptions = { headless: 'new', protocolTimeout: 900000,
    args: [...MAP_PROBE_BROWSER_ARGS, '--enable-precise-memory-info', '--window-size=1920,1080'] };
  let slotBrowsers = [];
  const closeBrowser = async () => {
    if (!browser) return;
    const closing = browser;
    browser = null;
    await closing.close().catch(() => {});
    const guard = guardOf(closing);
    slotBrowsers.push(guard ? { peakTreeMb: Math.round(guard.peakTreeMb), peakRendererMb: Math.round(guard.peakRendererMb),
      samples: guard.samples, tripped: guard.tripped?.why ?? null, peakBreakdown: guard.peakBreakdown ?? null,
      peakCompanionsMb: guard.peakCompanionsMb ?? {} } : { peakTreeMb: null, unwatched: true });
  };
  // (tree-breakdown-277) vite preview runs in this process: its RSS (the probe's own, server included) is sampled beside
  // the browser's tree, so a climb can be told apart from the server's
  const guardOptions = { companions: { vite: () => process.memoryUsage.rss() / (1024 * 1024) } };
  const openBrowser = async () => {
    await closeBrowser();
    browser = await launchBrowser(launchOptions, guardOptions);
    return browser;
  };
  try {
    const queue = [...todo];
    let revisited = false;
    for (let qi = 0; qi < queue.length; qi++) {
      const slot = queue[qi];
      try {
        // its own budget, or the hold's stop (the lock's cap with a waiter, a signal): the slots left are the next hold's
        if ((options.budgetMin && (Date.now() - started) / 60000 > options.budgetMin) || locks.signal.aborted) { remaining++; continue; }
        if (serving !== slot.root) {
          if (server) await server.close();
          server = await openServer(slot.root, options.port);
          serving = slot.root;
        }
        // (tree-breakdown-277) the GPU gate: another program on the GPU is invisible to the load average
        const gate = await quietGpu({ limit: options.gpuQuiet, windowMs: options.gpuWindowMs, maxWaitMs: options.gpuQuietWaitMin * 60_000,
          sample: gpuSample, aborted: () => locks.signal.aborted });
        if (gate.waitedMs > options.gpuWindowMs + 2000 || !gate.quiet) {
          log(`${slot.key} GPU gate: ${gate.quiet ? 'quiet' : 'still busy, measuring anyway'} after ${Math.round(gate.waitedMs / 1000)} s (foreign GPU ${gate.mean}% over ${options.gpuWindowMs / 1000} s, limit ${options.gpuQuiet}%)`);
        }
        const loadBefore = +os.loadavg()[0].toFixed(2), foreignBefore = gpuSample(), slotStarted = Date.now();
        let record;
        slotBrowsers = [];
        // the slot's own foreign-GPU window: a slot in which any full window went over the limit is tainted
        const gpuSeen = gpuWindow({ limit: options.gpuQuiet, windowMs: options.gpuWindowMs });
        const gpuSampler = setInterval(() => gpuSeen.add(Date.now(), gpuSample().cpu), gpuEveryMs);
        // (round 3 A5) a slot the hold's stop cut (its browser stopped under it) is the next hold's, never a FAILED run
        let unit;
        try {
          unit = await runProbeUnit(locks, () => measure(openBrowser, options, slot, options.sceneCheck ? gateFor(slot, queue, qi) : null));
        } finally {
          clearInterval(gpuSampler);
        }
        const foreignGpu = { gate, before: foreignBefore, during: gpuSeen.summary() };
        // the slot's last browser closes before anything else: the next slot stages in a browser of its own
        await closeBrowser();
        const browsers = slotBrowsers;
        if (unit.outcome === 'left') {
          remaining++;
          log(`${slot.key} left for the next hold: ${unit.why}`);
          writeFileSync(slotFile(slot.key), JSON.stringify({ failed: `left for the next hold: ${unit.why}`, left: true, key: slot.key, label: slot.label,
            mapId: slot.mapId, browsers }, null, 1));
          continue;
        }
        try {
          if (unit.outcome === 'failed') throw unit.error;
          record = unit.value;
          record.label = slot.label; record.key = slot.key; record.root = slot.root; record.query = slot.query;
          record.browsers = browsers;
          record.load1 = { before: loadBefore, after: +os.loadavg()[0].toFixed(2) };
          record.foreignGpu = { ...foreignGpu, after: gpuSample(), tainted: foreignGpu.during.tainted };
          if (record.void) {
            voided++;
            log(`${slot.key} VOID: ${record.void} | tree peak ${formatTreePeak(browsers)}`);
            writeFileSync(slotFile(slot.key), JSON.stringify(record, null, 1));
            continue;
          }
          for (const s of record.samples) {
            if (s.result) s.summary = summarizePassFrames(s.result);
            if (s.prefix) s.prefixSummary = summarizePassFrames(s.prefix);
            for (const b of s.blocks ?? []) b.summary = summarizePassFrames(b.result);
            // the draws and triangles of every measured sample (and toggle block): the agreement's per-cycle record
            s.scene = sceneOf(s.summary);
            for (const b of s.blocks ?? []) b.scene = sceneOf(b.summary);
          }
          const first = record.samples[0];
          const sm = first.summary ?? first.blocks?.[1]?.summary;
          // a slot whose first measured pose left its staged reading (triangles past the twins' tolerance, draws past their
          // wander) is void: its scene changed between the gate and the measurement
          // (a still pose of the whole frame only: a moving view or a toggle's blocks change their own counts)
          const fs = first.scene ?? sceneOf(sm);
          const still = !first.blocks?.length && !String(first.view).includes('@');
          if (still && record.scene?.tris && fs && (pctOff(fs.tris, record.scene.tris) > options.twinTrisTol || pctOff(fs.calls, record.scene.calls) > options.drawsTol)) {
            record.void = `the scene changed mid-run: ${fs.calls} draws / ${fs.tris} triangles measured against ${record.scene.calls} / ${record.scene.tris} staged`;
            voided++;
          }
          log(`${slot.key} ${first.viewport} ${first.view}: gpu ${sm?.gpuFrame.med} ms (pieces ${sm?.gpuSegmentedSum.med}, ratio ${sm?.segmentedOverWhole}) cpu ${sm?.cpuFrame.med} calls ${sm?.calls.med} scene ${fs?.calls} draws / ${fs?.tris} tris | entry ${Math.round(record.entryMs / 1000)} s | load ${loadBefore} fgGPU ${foreignBefore.cpu}% (max ${options.gpuWindowMs / 1000} s mean ${foreignGpu.during.maxWindowMean}%${foreignGpu.during.tainted ? ' TAINTED' : ''}) | ${Math.round((Date.now() - slotStarted) / 1000)} s | tree peak ${formatTreePeak(browsers)}${record.pageErrors.length ? ` (page errors ${record.pageErrors.length})` : ''}${record.void ? ` VOID: ${record.void}` : ''}`);
        } catch (error) {
          ok = false;
          record = { failed: String(error?.stack || error).slice(0, 2000), key: slot.key, label: slot.label, mapId: slot.mapId, browsers };
          log(`${slot.key} FAILED: ${String(error?.message || error).slice(0, 400)} | tree peak ${formatTreePeak(browsers)}`);
        }
        writeFileSync(slotFile(slot.key), JSON.stringify(record, null, 1));
      } finally {
        // a slot that threw past its record still leaves no browser to the next
        await closeBrowser();
        // the slots the agreement sent back measure once more after the pattern, each judged again against the others
        if (qi === queue.length - 1 && revisit.size && !revisited) { revisited = true; queue.push(...revisit); revisit.clear(); }
      }
    }
  } finally {
    clearInterval(sampler);
    clearInterval(refresh);
    await closeBrowser();
    if (server) await server.close().catch(() => {});
    await locks.release();
  }
  machine.loadEnd = loadAverage();
  // the slots the agreement set aside and the budget left unmeasured are the next hold's (their records say failed)
  remaining += revisit.size;
  writeFileSync(path.join(options.out, `${options.tag}.receipt.json`), JSON.stringify({ tool: TOOL, protocol: FRAME_PASS_TIMER_PROTOCOL,
    writtenAt: new Date().toISOString(), options, machine, remaining, voided,
    scenes: Object.fromEntries([...staging].map(([k, v]) => [k, v.history])), node: process.version }, null, 1));
  log(`${ok ? 'done' : 'FAILED'}${remaining ? ` (${remaining} slot(s) left for the next hold)` : ''}${voided ? ` — ${voided} slot(s) VOID` : ''}`);
  // (round 5 U9) the run sets its exit code, as battle-memory-probe's and shadow-cache-truth's runs do: a failed slot
  // 1, never over a signal's 128 + n (heldRunExitCode; `= 1` set it over the signal), else slots left 3. The CLI set
  // the 1 after the run, where no receipt reached it. tools/probe-unit-stop.selftest.mjs pins both halves:
  // 'frame-budget-probe failure writer' (no signal: a FAILED slot exits 1, alone or beside a slot left; this line is
  // the CLI's only exit 1 for a FAILED slot) and 'frame-budget-probe SIGTERM after a failure' (its 1 is never over
  // a signal's 128 + n)
  if (!ok) heldRunExitCode({ failed: true });
  else if (remaining) markUnitsLeft();
  return { ok, remaining };
}

// ---------------------------------------------------------------------------------------------- report

/** Read every slot record of the given directories. */
function readSlotRecords(dirs) {
  const records = [];
  for (const dir of dirs) {
    for (const name of readdirSync(dir).filter((n) => n.endsWith('.json') && !n.endsWith('.receipt.json')).sort()) {
      try {
        const record = JSON.parse(readFileSync(path.join(dir, name), 'utf8'));
        if (record && !record.failed && Array.isArray(record.samples)) records.push(record);
      } catch { /* not a slot record */ }
    }
  }
  return records;
}

/** Slot order inside a map's pattern (the key's s<i>). */
const slotIndex = (record) => Number(/-s(\d+)-/.exec(record.key)?.[1] ?? 0);

/**
 * The static shadow cache's records of a side's blocks (cacheTrace), per frame: what it rebuilt, reused and copied, the
 * rebuilds by reason and (a build with the frame record) the content changes by kind, the frames whose cascades moved and
 * the first changed casters.
 */
export function cacheOfUnits(units) {
  const records = units.map((u) => u.cache).filter((c) => c && c.frames > 0);
  if (!records.length) return null;
  const frames = records.reduce((a, c) => a + c.frames, 0);
  const per = (k) => +(records.reduce((a, c) => a + (c[k] || 0), 0) / frames).toFixed(3);
  const reasons = {}, contentKinds = {}, changed = [];
  for (const c of records) {
    for (const [k, v] of Object.entries(c.reasons || {})) reasons[k] = (reasons[k] || 0) + v;
    for (const [k, v] of Object.entries(c.contentKinds || {})) contentKinds[k] = (contentKinds[k] || 0) + v;
    for (const x of c.changed || []) if (changed.length < 8 && !changed.includes(x)) changed.push(x);
  }
  const record = records.some((c) => c.exactReasons);
  const hash = records.map((c) => c.hashMsMed).filter(Number.isFinite).sort((a, b) => a - b);
  return { frames, enabled: records.some((c) => c.enabled), rebuilds: per('rebuilds'), reuses: per('reuses'), full: per('full'),
    unsettled: per('unsettled'), copies: per('copies'), contentChanges: per('contentChanges'), promotions: per('promotions'), reasons,
    exactReasons: record, ...(record ? { contentKinds, changed, moves: per('moves') } : {}),
    hashMs: hash.length ? hash[Math.floor((hash.length - 1) / 2)] : null, patterns: records.map((c) => c.pattern) };
}

/**
 * One table per map × viewport × view (and per toggle): per step the median GPU ms of each label (median over that
 * label's slots or blocks) from the prefix decomposition, the CPU ms and draw calls of the labels the step covers, and
 * for two labels the A B B A pair deltas with their spread; frame totals (the whole-frame query), CPU, draws.
 */
export function buildFrameReport(records, labels = null, sceneTolerances = {}) {
  const out = {};
  const median = (xs) => { const v = xs.filter((x) => x !== null && x !== undefined && Number.isFinite(x)).sort((a, b) => a - b); return v.length ? +v[Math.floor((v.length - 1) / 2)].toFixed(2) : null; };
  const sumLabels = (summary, names, field) => {
    let total = 0, any = false;
    for (const n of names) { const v = summary?.passes?.[n]?.[field]?.med; if (v !== null && v !== undefined) { total += v; any = true; } }
    return any ? +total.toFixed(3) : null;
  };
  /** One measured unit (a slot's pose, or a toggle block): GPU per step, CPU and draws per step, frame totals. */
  const unitOf = (summary, prefixSummary) => {
    const steps = {};
    const prefix = prefixSummary?.prefixPasses ?? summary?.prefixPasses ?? {};
    const stepNames = Object.keys(prefix);
    for (const step of stepNames) {
      const names = STEP_LABELS[step] ?? [step];
      steps[step] = { gpu: prefix[step]?.med ?? null, gpuP25: prefix[step]?.p25 ?? null,
        cpu: sumLabels(summary, names, 'cpu'), calls: sumLabels(summary, names, 'calls') };
    }
    return { steps, gpuFrame: summary?.gpuFrame?.med ?? null, gpuFrameP25: summary?.gpuFrame?.p25 ?? null,
      cpuFrame: summary?.cpuFrame?.med ?? null, calls: summary?.calls?.med ?? null, tris: summary?.tris?.med ?? null,
      interval: summary?.interval?.med ?? null };
  };
  // a slot the agreement voided before it measured (no samples) voids every row of its map
  const mapVoids = {};
  for (const r of records) if (r.void && !r.samples?.length) (mapVoids[r.mapId] ||= []).push(`${r.key ?? r.label}: ${r.void}`);
  for (const r of records) {
    for (const s of r.samples) {
      if (s.blocks?.length) {
        const k = `${r.mapId} ${s.viewport} ${s.view} toggle:${s.toggle ?? r.toggle ?? '?'}`;
        const row = (out[k] ||= { mapId: r.mapId, viewport: s.viewport, view: s.view, toggle: s.toggle ?? null, units: [] });
        s.blocks.forEach((b, i) => { if (b.summary) row.units.push({ label: b.side, order: slotIndex(r) * 10 + i, unit: unitOf(b.summary, b.summary), state: b.state, cache: b.cache ?? null }); });
        continue;
      }
      if (!s.summary) continue;
      const k = `${r.mapId} ${s.viewport} ${s.view}`;
      (out[k] ||= { mapId: r.mapId, viewport: s.viewport, view: s.view, units: [] }).units.push({ label: r.label, order: slotIndex(r),
        unit: unitOf(s.summary, s.prefixSummary), load1: r.load1, foreignGpu: r.foreignGpu, scene: s.scene ?? sceneOf(s.summary), void: r.void ?? null });
    }
  }
  for (const row of Object.values(out)) {
    row.units.sort((a, b) => a.order - b.order);
    const present = row.toggle ? ['off', 'on'] : (labels ?? [...new Set(row.units.map((u) => u.label))]);
    // the pages' agreement at this pose (the slots of one label are twins; another label's delta must repeat across its
    // slots): a row whose slots disagree, or with a void slot, is VOID — its deltas compare different scenes
    if (!row.toggle) {
      const voids = [...(mapVoids[row.mapId] ?? []), ...row.units.filter((u) => u.void).map((u) => `${u.label} s${u.order}: ${u.void}`)];
      const counted = row.units.filter((u) => u.scene?.tris);
      if (counted.length === row.units.length && counted.length > 1) {
        const j = judgeScenes(counted.map((u) => ({ key: `${u.label} s${u.order}`, root: u.label, history: [{ calls: u.scene.calls, tris: u.scene.tris, seq: u.order }] })),
          { maxReadings: 1, baseRoot: present[0], ...sceneTolerances });
        row.scene = { verdict: j.verdict, accepted: j.accepted, notes: j.notes };
        if (j.verdict !== 'agree') voids.push(...j.notes);
      }
      if (voids.length) row.void = voids;
      // (tree-breakdown-277) a pair (the units pairDeltas pairs: 0-1, 2-3, ...) with a slot that saw foreign GPU use over the
      // gate's limit is tainted: its delta may be another program's, not the build's
      const tainted = [];
      for (let i = 0; i + 1 < row.units.length; i += 2) {
        const pair = [row.units[i], row.units[i + 1]];
        if (pair.some((u) => u.foreignGpu?.tainted)) tainted.push(pair.map((u) => `${u.label} s${u.order}${u.foreignGpu?.tainted ? ` (foreign GPU ${u.foreignGpu.during.maxWindowMean}%)` : ''}`).join(' / '));
      }
      if (tainted.length) row.tainted = tainted;
    }
    const stepNames = [...new Set(row.units.flatMap((u) => Object.keys(u.unit.steps)))];
    row.stepNames = stepNames;
    row.byLabel = {};
    for (const label of present) {
      const units = row.units.filter((u) => u.label === label).map((u) => u.unit);
      row.byLabel[label] = {
        n: units.length,
        gpuFrame: median(units.map((u) => u.gpuFrame)), gpuFrameP25: median(units.map((u) => u.gpuFrameP25)),
        cpuFrame: median(units.map((u) => u.cpuFrame)), calls: median(units.map((u) => u.calls)), tris: median(units.map((u) => u.tris)),
        interval: median(units.map((u) => u.interval)),
        cache: cacheOfUnits(row.units.filter((u) => u.label === label)),
        steps: Object.fromEntries(stepNames.map((p) => [p, {
          gpu: median(units.map((u) => u.steps[p]?.gpu)), cpu: median(units.map((u) => u.steps[p]?.cpu)), calls: median(units.map((u) => u.steps[p]?.calls)),
        }])),
      };
    }
    if (present.length === 2) {
      const [a, b] = present;
      const seq = (get) => row.units.map((u) => ({ label: u.label, value: get(u.unit) }));
      row.deltas = {
        gpuFrame: pairDeltas(seq((u) => u.gpuFrame), a, b), gpuFrameP25: pairDeltas(seq((u) => u.gpuFrameP25), a, b),
        cpuFrame: pairDeltas(seq((u) => u.cpuFrame), a, b), calls: pairDeltas(seq((u) => u.calls), a, b),
        interval: pairDeltas(seq((u) => u.interval), a, b),
        steps: Object.fromEntries(stepNames.map((p) => [p, {
          gpu: pairDeltas(seq((u) => u.steps[p]?.gpu ?? null), a, b), cpu: pairDeltas(seq((u) => u.steps[p]?.cpu ?? null), a, b),
          calls: pairDeltas(seq((u) => u.steps[p]?.calls ?? null), a, b),
        }])),
      };
    }
  }
  return out;
}

/** Per map and label: the median per-frame self time of every chunk across the slots' CPU profiles (--profile). */
export function buildProfileReport(records) {
  const out = {};
  const median = (xs) => { const v = xs.filter(Number.isFinite).sort((p, q) => p - q); return v.length ? +v[Math.floor((v.length - 1) / 2)].toFixed(3) : null; };
  for (const r of records) {
    if (!r.cpuProfile?.byChunk) continue;
    const row = ((out[r.mapId] ||= {})[r.label] ||= { slots: 0, chunks: {}, audio: [] });
    row.slots++;
    for (const c of r.cpuProfile.byChunk) (row.chunks[c.chunk] ||= []).push(c.perFrameMs);
    row.audio.push(r.cpuProfile.audio?.perFrameMs ?? 0);
  }
  for (const labels of Object.values(out)) {
    for (const row of Object.values(labels)) {
      row.chunks = Object.fromEntries(Object.entries(row.chunks).map(([k, v]) => [k, median(v)]).sort((x, y) => y[1] - x[1]));
      row.audio = median(row.audio);
    }
  }
  return out;
}

// ---------------------------------------------------------------------------------------------- the A/A noise rule

/** The committed A/A spreads of this machine (tools/frame-budget-aa-noise.json; see "The A/A noise rule" in the header). */
export const AA_NOISE_FILE = new URL('./frame-budget-aa-noise.json', import.meta.url);
/** A verdict near the bar needs at least this many pairs (one ABBA is two). */
export const MIN_PAIRS_NEAR_BAR = 4;
/** The A/A spreads on record ({ views: [] } when the file is missing or unreadable). */
export function readAaNoise(file = AA_NOISE_FILE) {
  try { return JSON.parse(readFileSync(file, 'utf8')); } catch { return { views: [] }; }
}
/** The A/A spread for one report row: this map's on this tier, else the widest of another map's at the same view and
 *  viewport (the conservative stand-in, named as such), else null. */
export function aaNoiseFor(noise, { mapId, viewport, view, tier = 'desktop' }) {
  const same = (noise?.views ?? []).filter((v) => v.viewport === viewport && v.view === view && (v.tier ?? 'desktop') === tier);
  const exact = same.find((v) => v.map === mapId);
  const stand = exact ?? [...same].sort((a, b) => (b.gpuFramePct ?? 0) - (a.gpuFramePct ?? 0))[0];
  return stand ? { ...stand, from: exact ? stand.map : `${stand.map} (no A/A of ${mapId} on record)` } : null;
}
/**
 * One delta against its view's A/A spread and, when there is one, the bar. A delta of fewer than MIN_PAIRS_NEAR_BAR pairs
 * inside the A/A spread is inconclusive, never a pass or a fail; so is one within twice the spread of the bar. Returns
 * { verdict, why }: verdict is 'inconclusive', 'pass', 'fail' (against the bar: a delta over it fails), 'outside-noise'
 * or 'inside-noise' (no bar), or 'unjudged' (no spread on record, or no delta).
 */
export function judgeDelta({ delta, spread, pairs, bar = null, unit = '%', minPairs = MIN_PAIRS_NEAR_BAR }) {
  if (!Number.isFinite(delta)) return { verdict: 'unjudged', why: 'no delta' };
  if (!Number.isFinite(spread) || spread < 0) return { verdict: 'unjudged', why: 'no A/A spread on record for this view' };
  const enough = pairs >= minPairs;
  if (!enough && Math.abs(delta) <= spread) {
    return { verdict: 'inconclusive', why: `inside the A/A spread ±${spread} ${unit} with ${pairs} pair(s); needs ≥${minPairs}` };
  }
  if (bar !== null && !enough && Math.abs(delta - bar) <= 2 * spread) {
    return { verdict: 'inconclusive', why: `within 2× the A/A spread (±${spread} ${unit}) of the bar ${bar} ${unit} with ${pairs} pair(s); needs ≥${minPairs}` };
  }
  if (bar !== null) return { verdict: delta > bar ? 'fail' : 'pass', why: `${delta > bar ? 'over' : 'under'} the bar ${bar} ${unit} (${pairs} pairs; A/A spread ±${spread} ${unit})` };
  return Math.abs(delta) <= spread
    ? { verdict: 'inside-noise', why: `inside the A/A spread ±${spread} ${unit} (${pairs} pairs)` }
    : { verdict: 'outside-noise', why: `outside the A/A spread ±${spread} ${unit} (${pairs} pairs)` };
}
/**
 * The rule on a report (in place): each A/B row gets its view's A/A noise (row.noise) and a judgement of the GPU median,
 * GPU p25 (in % of the first label's) and CPU (ms) deltas (row.judgement). A VOID or TAINTED row is judged 'void' or
 * 'tainted' whatever its deltas. `barPct` is the caller's bar for the GPU deltas (a cost the change may add, in %).
 */
export function judgeReport(report, { noise = readAaNoise(), barPct = null, tier = 'desktop' } = {}) {
  for (const row of Object.values(report)) {
    if (row.toggle || !row.deltas) continue;
    const [a] = Object.keys(row.byLabel);
    const n = aaNoiseFor(noise, { mapId: row.mapId, viewport: row.viewport, view: row.view, tier });
    row.noise = n && { from: n.from, abbas: n.abbas, gpuFramePct: n.gpuFramePct, gpuFrameP25Pct: n.gpuFrameP25Pct, cpuFrameMs: n.cpuFrameMs };
    const pct = (key) => {
      const d = row.deltas[key], base = row.byLabel[a]?.[key];
      return d?.pairs && base ? +((d.med / base) * 100).toFixed(1) : null;
    };
    const blocked = row.void ? { verdict: 'void', why: 'the pages disagree' } : row.tainted ? { verdict: 'tainted', why: 'another program used the GPU during a pair' } : null;
    const judge = (key, delta, spread, unit, bar) => ({ delta, unit, pairs: row.deltas[key]?.pairs ?? 0, spread: spread ?? null,
      ...(blocked ?? judgeDelta({ delta, spread, pairs: row.deltas[key]?.pairs ?? 0, bar, unit })) });
    row.judgement = {
      gpuFrame: judge('gpuFrame', pct('gpuFrame'), n?.gpuFramePct, '%', barPct),
      gpuFrameP25: judge('gpuFrameP25', pct('gpuFrameP25'), n?.gpuFrameP25Pct, '%', barPct),
      cpuFrame: judge('cpuFrame', row.deltas.cpuFrame?.pairs ? row.deltas.cpuFrame.med : null, n?.cpuFrameMs, 'ms', null),
    };
  }
  return report;
}

/** Markdown for a report: one table per map × viewport × view (and toggle). */
function formatFrameReport(report, { proxy = 'rtx4050-laptop' } = {}) {
  const ratios = proxyRatios(MID_RANGE_PROXIES[proxy]);
  const lines = [];
  const delta = (d) => (d && d.pairs ? `${d.med} [${d.min}..${d.max}]` : '');
  for (const row of Object.values(report)) {
    const labels = Object.keys(row.byLabel);
    lines.push(`### ${row.mapId} · ${row.view} · ${row.viewport}${row.toggle ? ` · toggle ${row.toggle}` : ''}`, '');
    if (row.void) lines.push(`**VOID — the pages disagree; the deltas below compare different scenes:** ${row.void.join('; ')}`, '');
    if (row.tainted) lines.push(`**TAINTED — another program used the GPU over the gate's limit during pair(s):** ${row.tainted.join('; ')}`, '');
    lines.push(`| step | ${labels.map((l) => `${l} GPU ms`).join(' | ')} | Δ GPU (pairs) | ${labels.map((l) => `${l} CPU ms`).join(' | ')} | ${labels.map((l) => `${l} draws`).join(' | ')} |`);
    lines.push(`| --- | ${labels.map(() => '---:').join(' | ')} | ---: | ${labels.map(() => '---:').join(' | ')} | ${labels.map(() => '---:').join(' | ')} |`);
    for (const p of row.stepNames) {
      const cell = (l, f) => row.byLabel[l].steps[p]?.[f] ?? '';
      lines.push(`| ${p} | ${labels.map((l) => cell(l, 'gpu')).join(' | ')} | ${delta(row.deltas?.steps[p]?.gpu)} | ${labels.map((l) => cell(l, 'cpu')).join(' | ')} | ${labels.map((l) => cell(l, 'calls')).join(' | ')} |`);
    }
    for (const [name, key] of [['frame GPU (whole-frame query)', 'gpuFrame'], ['frame GPU p25', 'gpuFrameP25'], ['main-thread CPU (render path)', 'cpuFrame'], ['draw calls', 'calls'], ['frame interval (presented)', 'interval']]) {
      lines.push(`| **${name}** | ${labels.map((l) => row.byLabel[l][key] ?? '').join(' | ')} | ${delta(row.deltas?.[key])} | | |`);
    }
    // the static shadow cache's own record of each side's blocks (cacheTrace), per frame
    const counts = (o) => Object.entries(o).map(([k, v]) => `${k} ${v}`).join(', ');
    const cacheCell = (c) => (c ? `${c.rebuilds} rebuilds, ${c.reuses} reuses, ${c.full} ordinary (${c.unsettled} unsettled), ${c.copies} copies, `
      + `${c.contentChanges} content changes a frame; hash ${c.hashMs} ms${Object.keys(c.reasons).length ? `; rebuilt for ${counts(c.reasons)}${c.exactReasons ? '' : ' (by the frame\'s last reason)'}` : ''}`
      + `${c.contentKinds && Object.keys(c.contentKinds).length ? `; content ${counts(c.contentKinds)}${c.changed?.length ? ` (${c.changed.join(', ')})` : ''}` : ''}`
      + `${c.moves ? `; a cascade pose moved on ${+(c.moves * 100).toFixed(1)} % of frames` : ''}` : '');
    if (labels.some((l) => row.byLabel[l].cache)) lines.push(`| **static shadow cache** | ${labels.map((l) => cacheCell(row.byLabel[l].cache)).join(' | ')} | | | |`);
    const proj = labels.map((l) => projectFrameMs({ gpuMs: row.byLabel[l].gpuFrameP25 ?? row.byLabel[l].gpuFrame, cpuMs: row.byLabel[l].cpuFrame }, ratios));
    lines.push(`| **projected ${proxy} frame (p25 GPU)** | ${proj.map((p) => `${p.frameMs} ms (${p.bound})`).join(' | ')} | | | |`, '');
    // the A/A noise rule: each delta beside its view's A/A spread, and what it may conclude
    if (row.judgement) {
      const j = row.judgement;
      const noiseText = row.noise ? `GPU ±${row.noise.gpuFramePct} %, p25 ±${row.noise.gpuFrameP25Pct} %, CPU ±${row.noise.cpuFrameMs} ms (${row.noise.abbas} A/A ABBAs, ${row.noise.from})` : 'none on record';
      const one = (name, x) => `${name} ${x.delta === null ? '—' : `${x.delta > 0 ? '+' : ''}${x.delta} ${x.unit}`} → **${x.verdict.toUpperCase()}** (${x.why})`;
      lines.push(`A/A noise: ${noiseText}`, '', `- ${one('GPU median', j.gpuFrame)}`, `- ${one('GPU p25', j.gpuFrameP25)}`, `- ${one('CPU', j.cpuFrame)}`, '');
    }
  }
  return lines.join('\n');
}

// ---------------------------------------------------------------------------------------------- CLI

if (isMainModule(import.meta.url)) {
  let options;
  try { options = parseFrameProbeArgs(process.argv.slice(2)); }
  catch (error) { console.error(error.message); process.exit(1); }
  if (options.report) {
    const records = readSlotRecords(options.report);
    const report = judgeReport(buildFrameReport(records, options.labels, { twinTris: options.twinTrisTol, draws: options.drawsTol, stable: options.stableTol }),
      { noise: readAaNoise(options.aaNoise ?? AA_NOISE_FILE), barPct: options.barPct, tier: options.tier });
    const profiles = buildProfileReport(records);
    const outDir = options.report[0];
    writeFileSync(path.join(outDir, 'frame-report.json'), JSON.stringify({ ...report, cpuProfiles: profiles }, null, 1));
    let md = formatFrameReport(report);
    for (const [mapId, labels] of Object.entries(profiles)) {
      md += `\n### ${mapId} · main-thread CPU by chunk (ms per frame, CDP profile at the first pose)\n\n`;
      for (const [label, row] of Object.entries(labels)) {
        md += `- ${label} (${row.slots} slots): audio ${row.audio} · ${Object.entries(row.chunks).slice(0, 10).map(([k, v]) => `${k} ${v}`).join(' · ')}\n`;
      }
    }
    writeFileSync(path.join(outDir, 'frame-report.md'), md);
    console.log(md);
  } else {
    // the run sets its exit code (round 5 U9): a failure 1, never over a signal's 128 + n; slots left 3
    await runFrameProbe(options);
  }
}
