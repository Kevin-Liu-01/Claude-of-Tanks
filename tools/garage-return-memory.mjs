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
    // logs the battle's programs over 30 draws a frame (ANGLE Metal keeps GPU memory per draw of a heavy program past ~30)
    battleDraws: argv.includes('--battle-draws'),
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
  if (!['keys', 'raise', 'level'].includes(o.drive)) throw new Error(`${TOOL}: --drive=keys|raise|level`);
  return o;
}

/** In-page, before boot (--battle-draws): per battle, each program's most separate draw calls in one frame. */
export function installBattleDraws() {
  const byBattle = new Map(); // battle -> Map<WebGLProgram, max draws a frame>
  let frame = new Map(), current = null, frameTotal = 0;
  const totals = new Map(); // battle -> max draws a frame (all programs)
  const flush = () => {
    const battle = window.__BR279_BATTLE ?? 0;
    let maxes = byBattle.get(battle); if (!maxes) byBattle.set(battle, maxes = new Map());
    for (const [program, n] of frame) if (n > (maxes.get(program) ?? 0)) maxes.set(program, n);
    if (frameTotal > (totals.get(battle) ?? 0)) totals.set(battle, frameTotal);
    frame = new Map(); frameTotal = 0;
    requestAnimationFrame(flush);
  };
  requestAnimationFrame(flush);
  const count = () => { if (current) { frame.set(current, (frame.get(current) ?? 0) + 1); frameTotal++; } };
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
  window.__BATTLE_DRAWS = (battle, over = 30) => {
    const programs = window.__DEBUG?.renderer?.info?.programs ?? [];
    const nameOf = (gl) => { const p = programs.find((x) => x.program === gl); return p ? `${p.name ?? '?'}|${String(p.cacheKey ?? '').slice(0, 60)}` : '(released)'; };
    const maxes = [...(byBattle.get(battle) ?? new Map())].sort((a, b) => b[1] - a[1]);
    const heavy = maxes.filter(([, n]) => n > over);
    return { battle, programs: maxes.length, maxFrameDraws: totals.get(battle) ?? 0, over, heavyPrograms: heavy.length,
      excessDraws: heavy.reduce((sum, [, n]) => sum + n - over, 0), top: maxes.slice(0, 12).map(([gl, n]) => ({ n, program: nameOf(gl) })) };
  };
}

/** In-page, before boot: count the live WebGL objects by kind (create adds, delete removes; a lost context's are gone). */
export function installGlCensus(options = {}) {
  const live = { texture: new Set(), buffer: new Set(), framebuffer: new Set(), renderbuffer: new Set(), program: new Set(),
    shader: new Set(), vertexArray: new Set(), query: new Set() };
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
  const shaderInfo = new Map();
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
  window.__GL_CENSUS = () => ({ live: Object.fromEntries(Object.entries(live).map(([k, s]) => [k, s.size])), created: { ...created }, canvas: canvasCensus(),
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
    if (o.battleDraws) await page.evaluateOnNewDocument(installBattleDraws);
    if (o.bufferCensus) await page.evaluateOnNewDocument(installBufferCensus, o.bufferCensusMinKb);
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
          const e = { point: 'entry', battle, map, tMs: Date.now() - t0, rendererMb: Math.round(tree.rendererMb), gpuMb: Math.round(tree.gpuMb), treeMb: Math.round(tree.treeMb),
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
        await page.mouse.click(at.x, Math.round(vp.height * 0.47)); // the stage takes the pointer (headless may refuse it)
        await sleep(300);
        if (o.drive === 'raise') { await page.mouse.move(at.x, Math.round(vp.height * 0.47)); await page.mouse.move(at.x, at.y, { steps: 8 }); }
        const started = Date.now(), until = started + o.seconds * 1000;
        let shots = 0, nextSample = o.sampleEvery > 0 ? started + o.sampleEvery * 1000 : Infinity;
        await page.keyboard.down('KeyW');
        try {
          for (let turn = 0; Date.now() < until; turn++) {
            const key = turn % 2 ? 'KeyA' : 'KeyD';
            await page.keyboard.down(key); await sleep(900); await page.keyboard.up(key);
            await page.mouse.click(at.x, at.y); shots++;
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
        if (o.tankRetainers) log(`  tank markers ${battle}: ${JSON.stringify(await page.evaluate(plantTankMarkers, battle))}`);
        await page.evaluate(() => window.__DEBUG.leaveBattleToGarage());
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
