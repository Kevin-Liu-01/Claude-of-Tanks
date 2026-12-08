#!/usr/bin/env node
// browser-gpu-cap.selftest: the browser guard's two fixed caps (guard-gpu-282, Kevin's ruling 2026-12-04 via Main).
// The guard reads the GPU process's physical footprint on every sample, whatever its RSS, and judges it against its own
// cap (DEFAULT_GPU_CAP_MB); the rest of the tree keeps the 10 GB tree cap; a trip names the cap it hit. Planted ps rows
// and footprint output drive guardSample, the code the guard's tick runs.
//
// 1. A sample with the GPU process's RSS under 1024 MB still counts its footprint, on every tick (not only the 5th).
// 2. A planted GPU footprint over the GPU cap trips, naming the GPU cap; one at the cap does not; an ask above the cap
//    is clamped and logged.
// 3. A planted non-GPU tree over 10 GB trips, naming the tree cap; a 15 GB GPU process beside a 6 GB rest trips neither
//    cap (the whole tree, 21 GB, is no measure any more).
// 4. Reverted control: the 281 guard's footprint rule (every 5th tick, processes with RSS >= min(1024, renderer cap / 2))
//    never reads case 1's GPU process, so its sample counts 850 MB where the footprint is 15 GB.
import assert from 'node:assert/strict';
import {
  browserGuardConfig, clampedGpuCapMb, DEFAULT_GPU_CAP_MB, DEFAULT_TREE_CAP_MB, GPU_CAP_DERIVATION, guardSample,
  guardVerdict, measureTree,
} from './browser-launch.mjs';

const ROOT = 500;
const row = (pid, type, rssMb) => ({
  pid, pgid: ROOT, ppid: pid === ROOT ? 1 : ROOT, rssKb: Math.round(rssMb * 1024),
  command: type === 'browser' ? '/Applications/Chrome --headless' : `/Applications/Chrome Helper --type=${type}`,
});
const footprintText = (mbByPid) => Object.entries(mbByPid).map(([pid, mb]) =>
  `Helper [${pid}]: 64-bit    Footprint: ${Math.round(mb * 1048576)} B (16384 bytes per page)\n\nAuxiliary data:\n`
  + `    phys_footprint: ${Math.round(mb * 1048576)} B\n`).join('');
/** A reader over planted footprints that records which pids each sample asked for. */
const reader = (mbByPid) => {
  const calls = [];
  const read = async (pids) => { calls.push([...pids]); return footprintText(Object.fromEntries(pids.filter((pid) => pid in mbByPid).map((pid) => [pid, mbByPid[pid]]))); };
  return { read, calls };
};
const fresh = () => ({ ticks: 0, gpu: new Map(), others: new Map() });
const config = browserGuardConfig({ label: 'browser-gpu-cap-selftest' });

// the derivation is the source's: 1.25 x the highest GPU footprint seen, up to the next GB (1024 MB, as 10 GB = 10240)
assert.equal(DEFAULT_TREE_CAP_MB, 10240, 'the tree cap stays 10 GB');
assert.equal(GPU_CAP_DERIVATION.factor, 1.25);
assert.ok(Object.isFrozen(GPU_CAP_DERIVATION), 'the derivation is frozen');
assert.equal(DEFAULT_GPU_CAP_MB, Math.ceil(GPU_CAP_DERIVATION.peakGpuFootprintMb * 1.25 / 1024) * 1024);
assert.equal(DEFAULT_GPU_CAP_MB % 1024, 0, 'a whole GB');
assert.equal(config.gpuCapMb, DEFAULT_GPU_CAP_MB, 'a launch with no ask: the default GPU cap');

// case 1's tree: browser 300, GPU process 850 MB RSS (15 GB footprint), renderer 3000, utility 200
const GPU = 501, RENDERER = 502, UTILITY = 503;
const case1 = [row(ROOT, 'browser', 300), row(GPU, 'gpu-process', 850), row(RENDERER, 'renderer', 3000), row(UTILITY, 'utility', 200)];
const planted1 = { [GPU]: 15000, [RENDERER]: 3100 };

// 1. the GPU footprint counts on every sample, RSS under 1024 MB
{
  const state = fresh(), { read, calls } = reader(planted1);
  for (let tick = 1; tick <= 5; tick += 1) {
    const before = calls.length;
    const { sample, verdict } = await guardSample(state, case1, ROOT, config, read);
    assert.ok(calls.length === before + 1 && calls.at(-1).includes(GPU), `tick ${tick}: the GPU process's footprint is read`);
    assert.equal(Math.round(sample.gpuTreeMb), 15000, `tick ${tick}: the GPU measure is its 15 GB footprint, not its 850 MB RSS`);
    assert.equal(Math.round(sample.gpuMb), 15000);
    assert.equal(Math.round(sample.restMb), tick === 5 ? 300 + 3100 + 200 : 300 + 3000 + 200, `tick ${tick}: the rest of the tree`);
    assert.equal(verdict, null, `tick ${tick}: 15 GB is under the GPU cap and 3.5 GB under the tree cap`);
  }
  assert.deepEqual(calls.slice(0, 4), [[GPU], [GPU], [GPU], [GPU]], 'ticks 1-4 read only the GPU process');
  assert.deepEqual(calls[4], [GPU, RENDERER], 'tick 5 adds the large renderer (RSS 3000 >= 1024)');
  // a failed read keeps the GPU process's last footprint
  const { sample } = await guardSample(state, case1, ROOT, config, async () => '');
  assert.equal(Math.round(sample.gpuTreeMb), 15000, 'a failed footprint read keeps the last one');
}

// 2. a GPU footprint over the GPU cap trips, naming it
{
  const over = await guardSample(fresh(), case1, ROOT, config, reader({ [GPU]: DEFAULT_GPU_CAP_MB + 512 }).read);
  assert.equal(over.verdict?.cap, 'gpu', 'a GPU footprint past the GPU cap trips the GPU cap');
  assert.match(over.verdict.why, /^GPU process at [\d.]+ GB passed the [\d.]+ GB GPU cap$/);
  const at = await guardSample(fresh(), case1, ROOT, config, reader({ [GPU]: DEFAULT_GPU_CAP_MB }).read);
  assert.equal(at.verdict, null, 'a footprint at the cap does not trip');
  const lines = [];
  assert.equal(clampedGpuCapMb({ label: 'x', gpuCapMb: DEFAULT_GPU_CAP_MB * 2 }, { log: (line) => lines.push(line) }), DEFAULT_GPU_CAP_MB, 'an ask above the cap is clamped');
  assert.equal(lines.length, 1, 'and logged');
  assert.equal(clampedGpuCapMb({ label: 'x' }, { envCapMb: String(DEFAULT_GPU_CAP_MB * 2), log: () => {} }), DEFAULT_GPU_CAP_MB, 'the environment cannot raise it');
  assert.equal(clampedGpuCapMb({ label: 'x', gpuCapMb: 4096 }, { log: () => {} }), 4096, 'an option may lower it');
}

// 3. the rest of the tree over 10 GB trips the tree cap; the GPU process is not in that measure
{
  const big = [row(ROOT, 'browser', 400), row(GPU, 'gpu-process', 700), row(RENDERER, 'renderer', 5000), row(504, 'renderer', 5000), row(UTILITY, 'utility', 300)];
  const over = await guardSample(fresh(), big, ROOT, config, reader({ [GPU]: 2000 }).read);
  assert.equal(Math.round(over.sample.restMb), 10700);
  assert.equal(over.verdict?.cap, 'tree', 'a non-GPU tree past 10 GB trips the tree cap');
  assert.match(over.verdict.why, /^browser tree at [\d.]+ GB without the GPU process passed the 10\.00 GB tree cap$/);
  const split = await guardSample(fresh(), [row(ROOT, 'browser', 400), row(GPU, 'gpu-process', 900), row(RENDERER, 'renderer', 5600)],
    ROOT, config, reader({ [GPU]: 15000 }).read);
  assert.ok(split.sample.treeMb > 20000, 'the whole tree is 21 GB');
  assert.equal(split.verdict, null, 'a 15 GB GPU process beside a 6 GB rest trips neither cap');
  // the renderer cap is unchanged and judged first
  const hog = measureTree([row(ROOT, 'browser', 300), row(RENDERER, 'renderer', 7000)], ROOT);
  assert.equal(guardVerdict(hog, config)?.cap, 'renderer');
}

// 4. reverted control: the 281 rule (tools/browser-launch.mjs at 4bd67259ae, watchBrowserTree's tick) misses case 1
{
  const FOOTPRINT_EVERY = 5, FOOTPRINT_FROM_MB = 1024;
  const footprints = new Map(), { read, calls } = reader(planted1);
  let gpuSeen = [];
  for (let ticks = 1; ticks <= 5; ticks += 1) {
    if (ticks % FOOTPRINT_EVERY === 0) {
      const large = measureTree(case1, ROOT).processes
        .filter((item) => item.type !== 'browser' && item.mb >= Math.min(FOOTPRINT_FROM_MB, config.rendererCapMb / 2));
      footprints.clear();
      if (large.length) for (const [pid, mb] of Object.entries(await read(large.map((item) => item.pid)).then((t) => Object.fromEntries(
        [...t.matchAll(/\[(\d+)\]:.*Footprint:\s*(\d+)\s*B/g)].map((m) => [m[1], +m[2] / 1048576]))))) footprints.set(+pid, mb);
    }
    gpuSeen.push(Math.round(measureTree(case1, ROOT, footprints).gpuMb));
  }
  assert.ok(calls.every((pids) => !pids.includes(GPU)), 'the 281 rule never reads the GPU process at RSS 850 MB');
  assert.deepEqual(gpuSeen, [850, 850, 850, 850, 850], 'so its GPU measure is the RSS, 850 MB, where the footprint is 15 GB');
}

console.log(`browser-gpu-cap.selftest: PASS (GPU footprint read every sample at RSS 850 MB; GPU cap ${DEFAULT_GPU_CAP_MB} MB trips by name; `
  + 'a non-GPU tree past 10 GB trips the tree cap; the 281 rule misses the 15 GB footprint)');
