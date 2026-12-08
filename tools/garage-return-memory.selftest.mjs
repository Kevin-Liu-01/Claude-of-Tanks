// garage-return-memory.selftest (battle-retention-279): the memory probe's pure rules and its judgement gate, on
// synthetic Garage-after-GC readings (no browser). A run that took a heap snapshot is diagnostic and never judged (278:
// two snapshots read as +1.7 GB retention steps); the slope rule (Main 2026-11-27: >= 6 battles, 5 % of battle 1 a
// battle), the repeat-roster rule and the ruin-fire rule decide as pre-registered, each with a retaining series as its
// control. The registry ledger (v3): a page-lifetime pool's tagged materials are counted apart, an untagged undrawn
// entry of a released world is stale.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { allocSites, drawnVerdict, installBattleDraws, installWarmGrows, judgement, parseArgs, registryLedger, registryV3, repeatRule, ruinFireRule, shaderLinks, slopeRule } from './garage-return-memory.mjs';

const garage = (series) => series.map((r, i) => ({ point: 'garage-after-gc', battle: i + 1, ...r }));
const flat = garage([2200, 2260, 2240, 2290, 2270, 2300].map((mb) => ({ rendererMb: mb, gpuMb: 2600, jsHeapUsedMb: 240 })));
const climbing = garage([2200, 2400, 2600, 2800, 3000, 3200].map((mb) => ({ rendererMb: mb, gpuMb: 2600, jsHeapUsedMb: 240 })));

// the gate: --snapshots makes the run diagnostic, whatever its readings
const snap = parseArgs(['--dist=/tmp/x', '--battles=6', '--snapshots=2']);
const verdict = judgement(snap, climbing);
assert.equal(verdict.diagnostic, true, 'a run with --snapshots is diagnostic');
assert.equal('pass' in verdict, false, 'a diagnostic run carries no PASS/FAIL');
assert.match(verdict.note, /diagnostic, not judged/, 'it says so');
// control: the same readings without --snapshots are judged (and the climbing series fails the band)
const judged = judgement(parseArgs(['--dist=/tmp/x', '--battles=6']), climbing);
assert.equal(judged.diagnostic, undefined, 'control: without --snapshots the run is judged');
assert.equal(judged.pass, false, 'control: the climbing series fails the band');
assert.equal(judgement(parseArgs(['--dist=/tmp/x', '--battles=6']), flat).pass, true, 'a flat series passes the band');
// --pressure purges the allocators every later reading measures: diagnostic, like --snapshots
const pressed = judgement(parseArgs(['--dist=/tmp/x', '--battles=6', '--pressure']), flat);
assert.equal(pressed.diagnostic, true, 'a --pressure run is diagnostic');
assert.equal('pass' in pressed, false, 'and carries no PASS/FAIL, even on a flat series');
assert.equal(judgement(parseArgs(['--dist=/tmp/x', '--battles=6', '--alloc-sampling=1']), flat).diagnostic, true, 'an --alloc-sampling run is diagnostic');
// (roster-growth-280) the late GC pass and the conditional snapshot are diagnostics too; the boot-Garage pick (battle 0) parses
assert.equal(judgement(parseArgs(['--dist=/tmp/x', '--battles=6', '--late-gag']), flat).diagnostic, true, 'a --late-gag run is diagnostic');
assert.equal(judgement(parseArgs(['--dist=/tmp/x', '--battles=6', '--snapshot-if-alive']), flat).diagnostic, true, 'a --snapshot-if-alive run is diagnostic');
assert.deepEqual(parseArgs(['--dist=/tmp/x', '--battles=2', '--garage-pick=0:verdant,1:verdant']).garagePick, { 0: 'verdant', 1: 'verdant' }, 'the boot Garage pick is battle 0');
{
  // a sampling profile's live bytes by stack, innermost frame first
  const frame = (functionName, url, lineNumber) => ({ functionName, url, lineNumber });
  const profile = { head: { callFrame: frame('(root)', '', -1), selfSize: 0, children: [
    { callFrame: frame('build', 'https://x/terrain.js', 9), selfSize: 100, children: [
      { callFrame: frame('alloc', 'https://x/materials.js', 41), selfSize: 3000, children: [] }] },
    { callFrame: frame('', 'https://x/map.js', 0), selfSize: 50, children: [] }] } };
  const sites = allocSites(profile);
  assert.equal(sites.total, 3150);
  assert.deepEqual(sites.top.map((r) => [r.stack, r.bytes]), [
    ['alloc@materials.js:42 < build@terrain.js:10 < (root)@:0', 3000], ['build@terrain.js:10 < (root)@:0', 100], ['(anon)@map.js:1 < (root)@:0', 50]]);
}

// the slope rule
assert.equal(slopeRule(flat).result, 'FLAT', 'slope: the flat series is FLAT');
assert.equal(slopeRule(climbing).result, 'RETAINS', 'slope control: +200 MB a battle on 2200 RETAINS');
assert.match(slopeRule(climbing.slice(0, 3)).result, /^TOO FEW/, 'slope: fewer than 6 battles is not a verdict');

// the repeat-roster rule (battles 1..4 new specs, 5..8 the same rosters)
const repeat = (heap8) => garage([
  [2130, 2700, 200], [2260, 2670, 220], [2290, 2680, 229], [2300, 2680, 238],
  [2360, 2790, 244], [2380, 2790, 245], [2380, 2390, 246], [2380, 2800, heap8],
].map(([rendererMb, gpuMb, jsHeapUsedMb]) => ({ rendererMb, gpuMb, jsHeapUsedMb })));
assert.equal(repeatRule(repeat(244), 4).pass, true, 'repeat: the heap within 8 MB of battle 4 passes');
const held = repeatRule(repeat(303), 4);
assert.equal(held.pass, false, 'repeat control: +65 MB over the repeat half fails');
assert.equal(held.rows.find((r) => r.half === 'repeat' && r.key === 'jsHeapUsedMb').pass, false, 'repeat control: the heap row is the one that fails');

// k laps (battle-growth-281's J2' shape: --battles=kN, k >= 2): the repeat half reads the last lap's end against the lap
// before's; a growth the second lap settles passes, one the third lap still makes fails; the new half stays battle 1 -> N
const rotate = (battles) => parseArgs(['--dist=/tmp/x', '--roster=rotate', '--repeat-after=4', `--battles=${battles}`]);
assert.equal(rotate(12).battles, 12, 'laps: --battles=3N is a run');
assert.throws(() => rotate(10), /--battles=kN, k >= 2/, 'laps: --battles not a multiple of N is refused');
assert.throws(() => rotate(4), /--battles=kN, k >= 2/, 'laps: one lap is refused');
const laps3 = (heap12) => garage([
  [2130, 2700, 200], [2260, 2670, 220], [2290, 2680, 229], [2300, 2680, 238],
  [2360, 2790, 244], [2380, 2790, 260], [2380, 2390, 270], [2380, 2800, 280],
  [2390, 2800, 279], [2390, 2800, 281], [2390, 2800, 280], [2390, 2800, heap12],
].map(([rendererMb, gpuMb, jsHeapUsedMb]) => ({ rendererMb, gpuMb, jsHeapUsedMb })));
assert.equal(repeatRule(laps3(282), 4).pass, false, 'laps: two laps of these readings read battle 4 -> 8 (+42 MB heap) and fail');
const settled = repeatRule(laps3(282), 4, { laps: 3 });
assert.equal(settled.pass, true, 'laps: the third lap within 8 MB of battle 8 passes (the second lap settled)');
assert.deepEqual([settled.rows[0].toMb, settled.rows[2].fromBattle, settled.rows[2].toBattle], [2300, 8, 12], 'laps: new half 1 -> N, repeat half 2N -> 3N');
const still = repeatRule(laps3(300), 4, { laps: 3 });
assert.equal(still.pass, false, 'laps control: +20 MB over the third lap fails');
assert.equal(still.rows.find((r) => r.half === 'repeat' && r.key === 'jsHeapUsedMb').pass, false, 'laps control: the heap row is the one that fails');
assert.equal(judgement(rotate(12), laps3(300)).pass, false, 'laps: the run judges its own lap count (battles / N)');
assert.equal(judgement(rotate(12), laps3(282)).pass, true, 'laps: and passes the settled run');
assert.equal(repeatRule(laps3(282), 4, { laps: 2.5 }).pass, false, 'laps: a fractional lap count is no verdict');

// the ruin-fire rule: growth from the 10 s reading within 600 MB
const fire = (gpuStep) => [0, 5, 10, 15, 20, 25].map((driveS) => ({ point: 'fire', driveS, shots: driveS / 2,
  rendererMb: 3600, gpuMb: driveS >= 20 ? 3800 + gpuStep : 3800, treeMb: 8300, jsHeapUsedMb: 350 }));
assert.equal(ruinFireRule(fire(100)).pass, true, 'ruin: +100 MB passes');
assert.equal(ruinFireRule(fire(1000)).pass, false, 'ruin control: a +1 GB GPU step fails');

// the registry ledger (v3, Main 2026-11-27): the in-page function on a stand-in page. Battle 1 on verdant adds a pool's
// material (tagged) and the impostor material (untagged, the 278 holder); at the Garage after battle 2 (desert resident)
// neither is drawn: the impostor is stale, the pool's is counted per pool only. Control: the same entry untagged is stale.
const material = (name, pool) => ({ type: 'MeshStandardMaterial', name, userData: pool ? { cotPagePool: pool } : {} });
const ledger = (impostorTagged, vehicleCheck = true) => {
  const pool = material('fx-crater-marks', 'fx-crater-marks');
  const impostor = material('horizon-forest-impostor-v2', impostorTagged ? 'fx-crater-marks' : null);
  const track = material('cot:track-steel');
  const shaders = new Map([[material('cot:gunmetal'), {}]]);
  const scene = { traverse() {} };
  const isVehicleMaterial = vehicleCheck ? (m) => m === track : undefined;
  globalThis.window = { __DEBUG: { lighting: { csm: { shaders } }, scene, world: { mapId: 'verdant', group: scene }, isVehicleMaterial } };
  registryLedger('garage-boot-gc', 0);
  shaders.set(pool, {}); shaders.set(impostor, {}); shaders.set(track, {});
  registryLedger('start', 1);
  window.__DEBUG.world = { mapId: 'desert', group: scene };
  registryLedger('start', 2);
  const reading = registryLedger('garage-after-gc', 2);
  delete globalThis.window;
  return { reading, keep: [pool, impostor, track] };
};
const v3 = ledger(false).reading;
assert.equal(v3.staleTotal, 1, 'ledger: the untagged undrawn impostor of the released world is stale');
assert.deepEqual(v3.pooled, { 'fx-crater-marks': 1 }, 'ledger: the pool-tagged material is counted per pool, not stale');
assert.equal(ledger(true).reading.staleTotal, 0, 'ledger: tagged, the same entry is pooled');
// the v3 scope (Main 2026-11-27): a vehicle-registered entry is listed apart in full, never judged; control: a page
// without the vehicle check counts it as a world entry
assert.deepEqual(v3.vehicle, { 'b1:verdant': { count: 1, kinds: { 'MeshStandardMaterial:cot:track-steel': 1 } } }, 'ledger: the vehicle entry is listed by kind');
assert.equal(v3.vehicleTotal, 1, 'ledger: the vehicle count');
const unscoped = ledger(true, false).reading;
assert.equal(unscoped.staleTotal, 1, 'ledger control: without the page\'s vehicle check the vehicle entry is stale');
assert.match(registryV3([{ point: 'garage-after-gc', battle: 2, registry: unscoped }]).note, /counted as world/, 'v3: an unscoped page is said');
const v3Sample = (r) => ({ point: 'garage-after-gc', battle: 2, registry: r });
assert.equal(registryV3([v3Sample(v3)]).pass, false, 'v3: an untagged stale entry fails');
assert.equal(registryV3([v3Sample({ staleTotal: 0, stale: {}, pooledTotal: 3, pooled: { 'fx-crater-marks': 3 } })]).pass, true, 'v3: pool-tagged entries alone pass');
assert.equal(registryV3([]).pass, null, 'v3: no readings, no verdict');

// ---- (roster-growth-279) the D receipt, v2: FIX and its control against two BASE runs at battle 2, BASE vs BASE the noise ----
{
  const W = 32, H = 32; // sky rows 0-7, world rows 8-31
  const img = (sky, world, patch = []) => {
    const d = new Uint8Array(W * H);
    for (let p = 0; p < W * H; p++) d[p] = p < 8 * W ? sky : world;
    for (const [p, v] of patch) d[p] = v;
    return { width: W, height: H, data: d };
  };
  const block = (r0, r1, v) => { const out = []; for (let r = r0; r < r1; r++) for (let c = 2; c < W - 2; c++) out.push([r * W + c, v]); return out; };
  const files = {
    base: img(200, 100), fix: img(200, 100, [[20 * W + 16, 103]]), // FIX: one world pixel a step of 3 off
    moved: img(200, 100, block(12, 24, 160)), // the control: 12 rows x 28 = 336 world pixels drawn differently
    sky: img(196, 100), // the sky's mean 4 levels off
  };
  const run = (file, same, hidden = 0) => [
    { battle: 1, map: 'verdant', sameWorldAsBattle1: null, files: ['base', 'base'] },
    { battle: 2, map: 'verdant', sameWorldAsBattle1: same, files: [file, file], controlHidden: hidden ? { n: hidden, names: [] } : 0 },
  ];
  const read = (f) => files[f];
  const four = (over = {}) => ({ baseA: run('base', true), baseB: run('base', true), fix: run('fix', false), control: run('moved', false, 3), ...over });
  const v = drawnVerdict(four(), read);
  assert.deepEqual(v.noise, { wCount: 0, wMax: 0, skyDelta: 0 }, 'two BASE runs drawing alike: no noise');
  assert.deepEqual(v.bar, { count: 200, step: 20, sky: 2 }, 'the bar: noise + 200 changes, a step of max(noise, 20), 2 sky levels');
  assert.deepEqual(v.fix.map((r) => [r.wCount, r.wMax, r.fails.length]), [[1, 3, 0], [1, 3, 0]], 'FIX against each BASE: one small step');
  assert.equal(v.control.every((r) => r.wCount > 200 && r.fails.includes('W count')), true, 'the control fails the world count');
  assert.equal(v.pass, true, 'FIX within the noise, its control failing: PASS');
  assert.equal(drawnVerdict(four({ fix: run('sky', false) }), read).fix[0].fails.includes('sky'), true, 'a sky 4 levels off fails the sky bar');
  assert.equal(drawnVerdict(four({ fix: run('moved', false) }), read).pass, false, 'a FIX drawing like the control fails');
  assert.equal(drawnVerdict(four({ fix: run('fix', true) }), read).why, 'FIX kept the world: nothing was released');
  assert.match(drawnVerdict(four({ baseB: run('base', false) }), read).why, /BASE run rebuilt/);
  assert.equal(drawnVerdict(four({ control: run('moved', false, 0) }), read).why, 'the control hid nothing');
  assert.equal(drawnVerdict(four({ control: run('base', false, 3) }), read).why, 'the control did not fail the world count: receipt invalid',
    'a control that draws like BASE voids the receipt');
  assert.match(drawnVerdict(four({ fix: [] }), read).why, /needs battle 2/);
  assert.equal(judgement({ drawnView: 'centre-far', snapshots: [] }, []).judged, false, 'a drawn run\'s memory is not judged');
}

// the shader check (shaderLinks, ruinspires-gpu-step-279): a stand-in renderer whose "compiler" fails a program whose vertex
// hook names cotPlantedUndeclared inside a USE_BATCHING branch, compiled on a BatchedMesh. The planted control must reach a
// batched compile and come back failed; with no plant nothing fails; and the harness must read it into report.errors at
// every drive's end (3a4d3e920f's console listener never fired: the game routes compile failures to window.__GL_DIAG and
// turns three's checks off for battles)
{
  class BatchedBase { constructor(_n, _v, _i, material) { this.isBatchedMesh = true; this.isMesh = true; this.material = material; } dispose() {} }
  BatchedBase.prototype.addGeometry = function addGeometry() {};
  class ShadowBatch extends BatchedBase { constructor(a) { super(1, 1, 1, null); this.a = a; } } // the scene's batch is a subclass
  class Scene { constructor() { this.children = []; } add(o) { this.children.push(o); } remove(o) { this.children = this.children.filter((c) => c !== o); } traverse(f) { f(this); for (const c of this.children) f(c); } }
  class Standard { constructor() { this.isMeshStandardMaterial = true; } }
  // three's order (WebGLPrograms getProgramCacheKey): the kind and every parameter first, the custom key last; a real
  // key runs past 300 characters, so its head never carries the custom key (r9-plant's label read only the head)
  const threeKey = (m) => ['physical', 'STANDARD', '', 'highp', 'srgb', 306, 1024, ...Array(60).fill(false), 'srgb', m.customProgramCacheKey?.() ?? m.onBeforeCompile?.toString() ?? ''].join();
  const hook = (tag) => { const m = new Standard(); m.onBeforeCompile = (s) => { s.vertexShader = s.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>\n  // ${tag}`); }; return m; };
  const made = () => {
    const scene = new Scene();
    scene.add(new ShadowBatch('x'));
    const grime = hook('grime'), depth = hook('depth'), mud = hook('mud'), plain = new Standard();
    // an instancing-only hook: reads instanceMatrix bare, has no batching variant, and must never be compiled batched
    const crown = hook('instanceMatrix');
    scene.add({ isMesh: true, material: grime, customDepthMaterial: depth });
    scene.add({ isMesh: true, material: [plain, mud] });
    scene.add({ isMesh: true, material: crown });
    scene.add({ isMesh: true, isInstancedMesh: true, material: hook('instanced') });
    const variants = new Map([grime, depth, mud].map((m) => [m, hook('variant')]));
    const world = { batchVariantOf: (m) => variants.get(m) ?? null };
    const programs = [];
    const renderer = {
      info: { programs },
      getContext: () => ({ LINK_STATUS: 0x8b82, getProgramParameter: (p) => p.links, getProgramInfoLog: (p) => (p.links ? '' : "ERROR: 'cotPlantedUndeclared' : undeclared identifier"), getShaderInfoLog: () => '' }),
      compile(temp) {
        for (const o of temp.children) {
          const s = { vertexShader: '#include <begin_vertex>' };
          o.material.onBeforeCompile?.(s);
          const broken = o.isBatchedMesh && (/#ifdef USE_BATCHING\s+transformed = cotPlantedUndeclared;/.test(s.vertexShader) || /instanceMatrix/.test(s.vertexShader));
          programs.push({ name: '', cacheKey: threeKey(o.material), program: { links: !broken } });
        }
      },
    };
    return { scene, renderer, world };
  };
  const run = (opts, edit) => { const w = made(); edit?.(w); globalThis.window = { __DEBUG: { renderer: w.renderer, scene: w.scene, camera: {}, world: w.world }, __GL_DIAG: { errors: ['boot: VS link failed'] } }; return shaderLinks(opts); };
  const planted = run({ compileBatched: true, plant: true });
  assert.equal(planted.planted, true, 'the plant is made');
  assert.equal(planted.compiled, 4, "the three variants (a depth material's among them) and the plant compile batched; a material with no variant does not");
  assert.equal(planted.failed.length, 1, 'exactly the planted program fails (the instancing-only hook, never batched, is not compiled batched)');
  assert.match(planted.failed[0], /^cot-planted \[cot-planted-shader-error\]: .*undeclared identifier/, 'the failure is named by the plant\'s custom key and carries its log');
  // control: the stand-in's key is long the way three's is, so a label from the key's head (the r9-plant label) misses the plant
  assert.doesNotMatch(threeKey({ customProgramCacheKey: () => 'cot-planted-shader-error' }).slice(0, 80), /cot-planted/, 'control: the first 80 characters of the planted key do not name it');
  assert.deepEqual(planted.boot, ['boot: VS link failed'], "the game's boot collector is read too");
  const clean = run({ compileBatched: true, plant: false });
  assert.equal(clean.failed.length, 0, 'no plant: nothing fails');
  assert.equal(clean.compiled, 3);
  const scanOnly = run({ compileBatched: false, plant: false });
  assert.equal(scanOnly.compiled, 0, 'without the flags only the live programs are read');
  const noWorld = run({ compileBatched: true, plant: false }, (w) => { w.world.batchVariantOf = undefined; });
  assert.match(noWorld.error ?? '', /batchVariantOf/, 'no world to take the variants from is an error, not a pass');
  const noBatch = run({ compileBatched: true, plant: true }, (w) => { w.scene.children = w.scene.children.filter((c) => !c.isBatchedMesh); });
  assert.match(noBatch.error ?? '', /no BatchedMesh/, 'a scene with no batch to take the class from says so (the run records it as an error)');
  delete globalThis.window;
  const harness = readFileSync(new URL('./garage-return-memory.mjs', import.meta.url), 'utf8');
  assert.match(harness, /await page\.evaluate\(shaderLinks, \{ compileBatched: o\.compileBatched, plant: o\.plantShaderError \}\)/, 'every drive ends in the shader check');
  assert.match(harness, /for \(const f of sh\.failed\) report\.errors\.push\(`shader: \$\{f\}`\)/, 'a failed link is a run error');
  assert.match(harness, /if \(sh\.error\) report\.errors\.push/, 'a check that could not compile is a run error');
}

// the battle-draws census (roster-growth-279's per-battle maxima, with ruinspires-gpu-step-279's drive marks, window, owners
// and first use folded in): a stand-in GL context, renderer and frame clock. Program A draws 5 a frame before the mark and in
// the base, then 40 for fracture bodies in the window; B first draws inside the window; C draws only before it.
{
  const saved = { gl2: globalThis.WebGL2RenderingContext, raf: globalThis.requestAnimationFrame, win: globalThis.window, now: performance.now };
  class GL { useProgram() {} drawElements() {} drawArrays() {} getExtension() { return null; } }
  globalThis.WebGL2RenderingContext = GL;
  let tick = null, clock = 0;
  globalThis.requestAnimationFrame = (f) => { tick = f; };
  performance.now = () => clock;
  const A = { id: 'A' }, B = { id: 'B' }, C = { id: 'C' };
  const renderer = { info: { programs: [{ program: A, name: '', cacheKey: 'physical,STANDARD,bucket' }, { program: B, name: '', cacheKey: 'depth,batched' }, { program: C, name: '', cacheKey: 'basic' }] },
    renderBufferDirect(_c, _s, _g, _m, object) { this.gl.useProgram(object.program); this.gl.drawElements(); } };
  globalThis.window = { __DEBUG: { renderer }, __BR279_BATTLE: 1 };
  installBattleDraws();
  const gl = new GL(); renderer.gl = gl;
  const frame = (atMs, draws) => { clock = atMs; for (const [program, name, n] of draws) for (let i = 0; i < n; i++) renderer.renderBufferDirect(null, null, null, null, { program, name }); tick(); };
  // a warm's render: one renderer.render call, 250 draws (the census wraps render when it hooks the renderer)
  renderer.render = function () { for (let i = 0; i < 250; i++) this.renderBufferDirect(null, null, null, null, { program: C, name: 'warm-cast' }); };
  frame(0, []); // hooks the renderer
  window.__BATTLE_DRAWS_MARK(10_000);
  window.__BATTLE_DRAWS_WINDOW(10_000, 20_000, 26_000);
  frame(5_000, [[A, 'props-bucket-stone', 5], [C, 'hud-ring', 2]]);
  frame(15_000, [[A, 'props-bucket-stone', 5]]);
  frame(22_000, [[A, 'fx-fracture-body-17', 40], [B, 'fx-fracture-settled', 1]]);
  frame(30_000, [[A, 'props-bucket-stone', 6]]);
  const rows = window.__BATTLE_DRAWS_DRIVE(0);
  const row = (key) => rows.find((r) => r.program.endsWith(key));
  const a = row('bucket'), b = row('batched'), c = row('basic');
  assert.deepEqual([a.pre, a.post, a.atS], [5, 40, 22], 'battle-draws: a program\'s most before and after the mark, and when');
  assert.deepEqual([a.base, a.win, a.winRise], [5, 40, 35], 'battle-draws: the window against its base');
  assert.equal(a.winWho, 'fx-fracture-bodyx40', 'battle-draws: the window\'s owners by name stem');
  assert.equal(b.firstS, 22, 'battle-draws: a program first drawn in the window says when');
  assert.ok(c.firstS < 20 && c.win === 0, 'battle-draws: a program drawn only before the window is not in it');
  const per = window.__BATTLE_DRAWS(1);
  assert.deepEqual([per.heavyPrograms, per.excessDraws, per.top[0].n], [1, 10, 40], 'battle-draws: the per-battle reading over 30 is kept');
  // (281) the busiest frame before the mark keeps its owners; a heavy frame (over 400 draws) is timed with its
  // renderer.render calls and streamed to the sink as it happens (a guard-killed run keeps it)
  assert.equal(a.preWho, 'props-bucket-stonex5', 'battle-draws: the warm-side maximum keeps its owners');
  const sunk = [];
  window.__br281Frame = (r) => sunk.push(r);
  window.__BR279_BATTLE = 2;
  clock = 31_000; renderer.render(); renderer.render(); tick();
  window.__BR279_BATTLE = 1;
  const heavy = window.__BATTLE_DRAWS_TIMELINE(2);
  assert.ok(heavy.length === 1 && heavy[0].total === 500 && heavy[0].renders === 2 && heavy[0].top[0].who === 'warm-castx500', `battle-draws: a heavy frame timed with its renders: ${JSON.stringify(heavy)}`);
  assert.equal(sunk.length, 1, 'battle-draws: the heavy frame streamed to the sink');
  Object.assign(globalThis, { WebGL2RenderingContext: saved.gl2, requestAnimationFrame: saved.raf }); performance.now = saved.now;
  if (saved.win === undefined) delete globalThis.window; else globalThis.window = saved.win;
}

// (ruinspires-gpu-step-281) --warm-grows: a batch's first sight and each change of its allocated room, under the batch
// roots; the warm's floor batch grown to the bodies' room reads as one change from 1024; a non-batch child is not read
{
  const saved = { raf: globalThis.requestAnimationFrame, win: globalThis.window, now: performance.now };
  let tick = null, t = 0;
  globalThis.requestAnimationFrame = (f) => { tick = f; };
  performance.now = () => t;
  const batch = (name, n) => ({ isBatchedMesh: true, name, geometry: { getAttribute: () => ({ count: n }) } });
  const warm = batch('fx-fracture-bodies', 1024), body = batch('fx-fracture-bodies', 65536);
  const root = { userData: { fractureBatch: {} }, children: [warm, { name: 'plain', geometry: { getAttribute: () => ({ count: 9 }) } }] };
  const scene = { traverse: (f) => { f(scene); f(root); } };
  globalThis.window = { __DEBUG: { scene }, __BR279_BATTLE: 1 };
  installWarmGrows();
  const frame = (ms) => { t += ms; tick(); };
  frame(16); frame(16);
  warm.geometry = { getAttribute: () => ({ count: 65536 }) };
  frame(16);
  root.children.push(body);
  frame(16); frame(16);
  const ev = window.__WARM_GROWS(1);
  assert.deepEqual(ev.map((e) => [e.from, e.to]), [[null, 1024], [1024, 65536], [null, 65536]], `warm-grows events: ${JSON.stringify(ev)}`);
  assert.equal(window.__WARM_GROWS(2).length, 0, 'events are per battle');
  // control: the grown batch read once (a read that never looks again) would miss the grow
  assert.ok(ev.some((e) => e.from === 1024 && e.to === 65536), 'the floor batch grown to the room reads as a change from 1024');
  globalThis.requestAnimationFrame = saved.raf; performance.now = saved.now;
  if (saved.win === undefined) delete globalThis.window; else globalThis.window = saved.win;
}

console.log('garage-return-memory.selftest: a snapshot run is diagnostic, never judged; slope, repeat and ruin rules decide as pre-registered (each with a retaining control); the registry ledger counts pool-tagged materials apart and v3 fails an untagged stale entry; D v2 needs a FIX rebuild within the BASE-against-BASE noise and a control that fails; the shader check fails its planted program and nothing else; the battle-draws census keeps its marks, window, owners and first use; warm-grows reads every batch room as it changes');
