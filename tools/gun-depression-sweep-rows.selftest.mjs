import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import * as THREE from 'three';
import { spawnBudgeted } from './receipt-child.mjs';

// The clearance-rows bar (gun-collar-fleet-280, Main 2026-12-08). A change that moves a part on a gun or its hull passes
// the bar only when no clearance row comes closer: tools/gun-depression-sweep.mjs --rows writes each id's rows (gunHullRows:
// every whole degree of yaw at the published stop, at level and at full elevation, mm to 1 place) and --rows-diff compares
// two runs at that precision, exiting 1 on a closer row. This receipt runs the tool twice on one build (the rows repeat
// exactly and the diff passes), measures the same rows in process (the tool prints what the probe measures), and plants a
// control: the gun posed 5 mm lower on its trunnion. The probe poses the gun from rig_gun's live position, so the receipt
// takes that object as the probe finds it and lowers it before the first pose (no edit to gunHullClearance.test-support.mjs,
// which keys the roof-pocket generator). The diff must FAIL on it, with rows closer by 4-6 mm. Turret-borne guns only; the
// casemate and scaled-turret probe is owed.
const ID = 'leo2a6', DROP_M = .005;
const dir = mkdtempSync(join(tmpdir(), 'cot-gun-rows-'));
try {
  const tool = (...args) => spawnBudgeted(process.execPath, ['--max-old-space-size=4096', 'tools/gun-depression-sweep.mjs', ...args],
    { encoding: 'utf8', budgetS: 600 });
  const rowsRun = (file) => {
    const r = tool('--rows', `--ids=${ID}`);
    assert.equal(r.status, 0, `--rows on ${ID} runs\n${r.stderr}`);
    writeFileSync(file, r.stdout);
    return JSON.parse(r.stdout.trim());
  };
  const a = join(dir, 'a.jsonl'), b = join(dir, 'b.jsonl'), planted = join(dir, 'planted.jsonl');
  const first = rowsRun(a), again = rowsRun(b);
  assert.equal(first.rows.length, 360 * 3, `${ID}: three rows a degree (its stop lies under level all round)`);
  assert.deepEqual(again.rows, first.rows, `${ID}: the rows repeat exactly on a second build`);
  const same = tool(`--rows-diff=${a},${b}`);
  assert.equal(same.status, 0, `the diff of two clean runs passes\n${same.stdout}${same.stderr}`);
  assert.match(same.stdout, /"closer":0,"changed":0/, 'the diff of two clean runs reads no row changed');

  const { gunHullProbe } = await import('../src/vehicles/gunHullClearance.test-support.mjs');
  const { gunHullRows, gunHullRowsCloser } = await import('../src/vehicles/gunHullRows.test-support.mjs');
  const measure = (dropM = 0) => {
    const find = THREE.Object3D.prototype.getObjectByName;
    let gun = null;
    THREE.Object3D.prototype.getObjectByName = function (name) { const o = find.call(this, name); if (name === 'rig_gun') gun = o; return o; };
    let probe;
    try { probe = gunHullProbe(ID); } finally { THREE.Object3D.prototype.getObjectByName = find; }
    try {
      assert.ok(gun, 'the probe found rig_gun');
      gun.position.y -= dropM;
      return gunHullRows(probe);
    } finally { probe.dispose(); }
  };
  assert.deepEqual(measure(), first.rows, `${ID}: the tool prints the rows the probe measures`);
  const low = measure(DROP_M);
  writeFileSync(planted, `${JSON.stringify({ id: ID, worst: null, rows: low })}\n`);
  const { poses, closer } = gunHullRowsCloser(first.rows, low);
  assert.equal(poses.length, 0, 'the planted gun keeps every pose');
  const drops = closer.map(([x, y]) => x[2] - y[2]), deep = drops.filter((d) => d >= 4 && d <= 6);
  assert.ok(deep.length >= 100, `the 5 mm drop brings at least 100 rows 4-6 mm closer (${deep.length} of ${closer.length} closer)`);
  const control = tool(`--rows-diff=${a},${planted}`);
  assert.equal(control.status, 1, `negative control: the diff FAILS on the gun planted 5 mm low\n${control.stdout}${control.stderr}`);
  assert.match(control.stdout, new RegExp(`"closer":${closer.length},`), 'the tool counts the closer rows the receipt counts');
  console.log(`gun-depression-sweep-rows.selftest: ${ID}'s ${first.rows.length} clearance rows repeat on a second build and match the probe; `
    + `planted 5 mm low, ${closer.length} rows come closer (${deep.length} by 4-6 mm) and --rows-diff fails PASS`);
} finally { rmSync(dir, { recursive: true, force: true }); }
