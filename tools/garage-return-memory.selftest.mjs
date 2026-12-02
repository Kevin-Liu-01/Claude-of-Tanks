// garage-return-memory.selftest (battle-retention-279): the memory probe's pure rules and its judgement gate, on
// synthetic Garage-after-GC readings (no browser). A run that took a heap snapshot is diagnostic and never judged (278:
// two snapshots read as +1.7 GB retention steps); the slope rule (Main 2026-11-27: >= 6 battles, 5 % of battle 1 a
// battle), the repeat-roster rule and the ruin-fire rule decide as pre-registered, each with a retaining series as its
// control. The registry ledger (v3): a page-lifetime pool's tagged materials are counted apart, an untagged undrawn
// entry of a released world is stale.
import assert from 'node:assert/strict';
import { allocSites, drawnVerdict, judgement, parseArgs, registryLedger, registryV3, repeatRule, ruinFireRule, slopeRule } from './garage-return-memory.mjs';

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

console.log('garage-return-memory.selftest: a snapshot run is diagnostic, never judged; slope, repeat and ruin rules decide as pre-registered (each with a retaining control); the registry ledger counts pool-tagged materials apart and v3 fails an untagged stale entry; D v2 needs a FIX rebuild within the BASE-against-BASE noise and a control that fails');
