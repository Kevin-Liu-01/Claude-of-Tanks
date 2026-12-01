// The Marksman (T-55)'s side skirts (marksman-t55-skirts-280; the owner 2026-11-30: "update the marksma t55 sideskirts too!",
// then "for the marksman, i t55, i wanted the skirts to look like how we did the t80 skirts"): the T-80 family's segmented
// rubber skirts (profiles/rubberSkirt.ts, release 274) hung on the T-55's fender lip, read from what is drawn. Horizontal
// rays from each side (x = +/-6) toward the hull, and their first drawn hit; a hit is a sheet, a clamp strip or a bolt when
// its triangle lies in a part the builder tagged 'skirt:*' (rubberSkirtRun's `part`; the merged mesh's namedPartRanges).
// The reads:
//   - seven separate sheets a side, in order, with open joints between them;
//   - each sheet hung from the fender lip under its clamp strip, nothing of it over the fender;
//   - its foot at 0.65 m, so the wheels show under it;
//   - alternate sheets at their own lean;
//   - the run inside 3.44 m, outboard of the track and 5 mm clear of the gear under it;
//   - the sheets drawn in the hull rubber with its broken-up tile (COT_RUBBER_TILES).
// The Finnish panels before it (eda76aa13f) fail every read. A planted control retags one sheet and must break the count.
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { installCanvasFixture } from '../canvasFixture.test-support.mjs';
import { betweenBuilds } from '../../../tools/build-loop-yield.mjs';

const restoreCanvas = installCanvasFixture();
const { createTank, ensureTankBuilder } = await import('../fleetFactory.ts');
const { namedPartAt } = await import('./namedPart.ts');

const WHEEL_ZS = [1.82, 0.68, -0.16, -1.00, -1.84];
/** The run's hang (profiles/t54Family.ts RUBBER_SKIRT): seven sheets over the shelf, the top at the fender lip. */
const Z0 = -2.94, Z1 = 2.58, SHEETS = 7, LIP_X = 1.641, OUTER_LIMIT = 1.72, TRACK_OUT = 1.623;
const sheetMid = (i) => Z0 + (i + 0.5) * (Z1 - Z0) / SHEETS;
const SHEET = /^skirt:sheet(\d+)$/, SKIRT = /^skirt:/;
const drawn = (h) => !h.object.name.startsWith('procShadow') && h.object.material?.visible !== false
  && (() => { for (let u = h.object; u; u = u.parent) if (u.visible === false) return false; return true; })();
const inGear = (object) => { for (let u = object; u; u = u.parent) if (u.name.startsWith('gear')) return true; return false; };

/** Every skirt-tagged vertex of the drawn build, as [kind, x, y, z]. */
function skirtVertices(tank) {
  const out = [], v = new THREE.Vector3();
  tank.root.traverse((o) => {
    const ranges = o.userData?.namedPartRanges;
    if (!o.isMesh || !ranges) return;
    const pos = o.geometry.getAttribute('position'), index = o.geometry.index;
    for (const r of ranges) {
      if (!SKIRT.test(r.kind ?? '')) continue;
      for (let s = r.start; s < r.start + r.count; s++) {
        v.fromBufferAttribute(pos, index ? index.getX(s) : s).applyMatrix4(o.matrixWorld);
        out.push([r.kind, v.x, v.y, v.z]);
      }
    }
  });
  return out;
}

/** The drawn gear's points outboard of |x| 1.60 on one side, between the sheets' foot and the fender, one per 1 cm cell. */
function gearOutboard(tank, side) {
  const cells = new Map(), v = new THREE.Vector3(), m = new THREE.Matrix4();
  tank.root.traverse((g) => {
    if (!g.isMesh || !g.name.startsWith('gear')) return;
    const pos = g.geometry.getAttribute('position');
    const each = (mat) => { for (let k = 0; k < pos.count; k++) {
      v.fromBufferAttribute(pos, k).applyMatrix4(mat);
      if (Math.sign(v.x) !== side || Math.abs(v.x) <= 1.60 || v.y < 0.60 || v.y > 1.11 || v.z < Z0 || v.z > Z1) continue;
      const key = `${Math.round(v.y * 100)}:${Math.round(v.z * 100)}`, c = cells.get(key);
      if (!c || Math.abs(v.x) > Math.abs(c[1])) cells.set(key, [g.name, v.x, v.y, v.z]);
    } };
    if (g.isInstancedMesh) for (let i = 0; i < g.count; i++) { g.getMatrixAt(i, m); each(m.premultiply(g.matrixWorld)); }
    else each(g.matrixWorld);
  });
  return [...cells.values()];
}

/** Every read on one built tank; returns the failures and a summary per side. */
function readSkirts(tank, quality, only = null) {
  const fails = [], report = [], ray = new THREE.Raycaster();
  const verts = skirtVertices(tank);
  for (const side of [-1, 1]) {
    const tag = `${quality} ${side > 0 ? 'left' : 'right'}`;
    const first = (y, z) => { ray.set(new THREE.Vector3(side * 6, y, z), new THREE.Vector3(-side, 0, 0)); return ray.intersectObject(tank.root, true).find(drawn); };
    const piece = (h) => (h ? namedPartAt(h.object, h.faceIndex) : null);
    const sheetOf = (h) => SHEET.exec(piece(h) ?? '')?.[1] ?? null;
    const what = (h) => (h ? `${piece(h) ?? h.object.name}@${Math.abs(h.point.x).toFixed(3)}` : 'nothing');
    const expect = (ok, msg) => { if (!ok) fails.push(`${tag}: ${msg}`); };
    // count and joints: along the sheets' middle band, seven sheets in order, an open joint (>= 1.5 cm) between neighbours
    const runs = [], joints = [];
    let last = null, open = 0;
    for (let z = Z0 - 0.10; z <= Z1 + 0.10 + 1e-9; z += 0.005) {
      const s = sheetOf(first(0.875, z));
      if (s !== null && s !== last) { if (runs.length) joints.push(open); runs.push(s); }
      if (s === null) open += 0.005; else { open = 0; last = s; }
    }
    const inOrder = runs.length === SHEETS && runs.every((s, i) => Number(s) === i);
    expect(inOrder, `the skirt reads ${runs.length} sheets along y 0.875 (the T-80's run: ${SHEETS} separate sheets in order): ${runs.join(' ')}`);
    expect(joints.length === SHEETS - 1 && joints.every((g) => g >= 0.015 - 1e-9),
      `the joints between the sheets are ${joints.map((g) => `${(g * 100).toFixed(1)} cm`).join(' ') || 'none'} (each open, >= 1.5 cm)`);
    if (only === 'count') { report.push(`${tag} ${runs.length} sheets`); continue; }
    // hang: each sheet under its clamp strip on the fender lip, nothing of the skirt over the fender
    const kicks = [];
    for (let i = 0; i < SHEETS; i++) {
      const z = sheetMid(i), clamp = first(1.07, z), sheet = first(1.02, z), over = first(1.14, z);
      expect(piece(clamp) === 'skirt:clamp' && Math.abs(clamp.point.x) > LIP_X && Math.abs(clamp.point.x) < OUTER_LIMIT,
        `sheet ${i} (z ${z.toFixed(2)}): at y 1.07 the first hit is ${what(clamp)}, not its clamp strip on the fender lip`);
      expect(sheetOf(sheet) === String(i), `sheet ${i}: at y 1.02 the first hit is ${what(sheet)}, not the sheet under its clamp`);
      expect(!SKIRT.test(piece(over) ?? ''), `sheet ${i}: at y 1.14, over the fender, the first hit is ${what(over)}`);
      // foot: the sheet at 0.70 m, its kick its own
      const foot = first(0.70, z);
      expect(sheetOf(foot) === String(i), `sheet ${i}: at y 0.70 the first hit is ${what(foot)}, not the sheet`);
      if (foot) kicks.push(Math.abs(foot.point.x).toFixed(3));
    }
    // the wheels show under the foot (0.65 m)
    for (const z of WHEEL_ZS) {
      const low = first(0.58, z);
      expect(low && inGear(low.object), `wheel z ${z}: at y 0.58 the first hit is ${what(low)}, not the road wheel`);
    }
    // the rear sheet's foot rises over the sprocket
    { const h = first(0.72, -2.88); expect(h && !SKIRT.test(piece(h) ?? ''), `rear z -2.88: at y 0.72 the first hit is ${what(h)}, not the sprocket or track`); }
    // the sheets differ: alternate leans and twists put their feet at their own |x|
    expect(new Set(kicks).size >= 5, `the sheets' feet stand at ${kicks.join(' ')} (the T-80's sheets each lean their own way: >= 5 of 7 differ)`);
    // width and track: the run inside 3.44 m over the skirts, the sheets outboard of the track's outer edge
    const mine = verts.filter(([, x]) => Math.sign(x) === side);
    const outer = mine.length ? Math.max(...mine.map(([, x]) => Math.abs(x))) : NaN;
    const low = mine.filter(([k, , y]) => SHEET.test(k) && y < 0.93).map(([, x]) => Math.abs(x));
    const inner = low.length ? Math.min(...low) : NaN;
    expect(outer <= OUTER_LIMIT + 1e-6, `the skirt reaches |x| ${outer.toFixed(4)} (inside ${OUTER_LIMIT}: 3.44 m over the skirts)`);
    expect(inner > TRACK_OUT + 0.005, `the sheets come in to |x| ${inner.toFixed(4)} under y 0.93 (outboard of the track's ${TRACK_OUT} by 5 mm)`);
    // the gear under the sheets: every drawn gear point outboard of |x| 1.60 under a sheet stays 5 mm inside the sheet's
    // inner face there (the innermost sheet surface a ray crosses at its height; the sprocket hub's hardware the nearest)
    let least = Infinity, leastAt = 'none';
    for (const [name, gx, gy, gz] of gearOutboard(tank, side)) {
      ray.set(new THREE.Vector3(side * 3, gy, gz), new THREE.Vector3(-side, 0, 0)); ray.far = 1.4;
      let face = Infinity;
      for (const h of ray.intersectObject(tank.root, true)) if (SHEET.test(piece(h) ?? '')) face = Math.min(face, Math.abs(h.point.x));
      ray.far = Infinity;
      if (Number.isFinite(face) && face - Math.abs(gx) < least) { least = face - Math.abs(gx); leastAt = `${name} at y ${gy.toFixed(2)} z ${gz.toFixed(2)}`; }
    }
    expect(least >= 0.005, `the sheets clear the gear under them by ${(least * 1000).toFixed(1)} mm (${leastAt}; >= 5 mm)`);
    report.push(`${tag} ${runs.length} sheets, gear clear ${(least * 1000).toFixed(1)} mm, joints >= ${(Math.min(...joints) * 100).toFixed(1)} cm, ${new Set(kicks).size} leans, |x| ${inner.toFixed(3)}-${outer.toFixed(3)}`);
  }
  return { fails, report };
}

const fails = [], report = [];
await ensureTankBuilder('marksman_t55');
for (const quality of ['high', 'low']) {
  const tank = createTank('marksman_t55', null, { proceduralOnly: true, geometryReceipt: true, quality });
  tank.root.updateMatrixWorld(true);
  const read = readSkirts(tank, quality);
  fails.push(...read.fails);
  report.push(...read.report);
  tank.dispose();
  await betweenBuilds(); // the last build is free to go (tools/build-loop-yield.mjs)
}
// the material: the drawn build's sheets in the hull rubber with its broken-up tile, as the T-80B's
{
  const tank = createTank('marksman_t55', null, { camoSeed: 7, quality: 'high' });
  const wear = [];
  tank.root.traverse((o) => {
    if (o.isMesh && o.userData?.namedPartRanges?.some((r) => SHEET.test(r.kind ?? ''))) {
      wear.push(`${o.material.name}/${o.material.userData?.appearanceRole}/tiles ${o.material.defines?.COT_RUBBER_TILES ?? 'none'}`);
    }
  });
  if (!(wear.length > 0 && wear.every((w) => w === 'cot:hull-rubber/hullRubber/tiles 1'))) {
    fails.push(`the sheets are drawn in ${wear.join(', ') || 'nothing tagged'} (the T-80B's: cot:hull-rubber/hullRubber/tiles 1)`);
  }
  report.push(`drawn in ${[...new Set(wear)].join(', ') || 'nothing tagged'}`);
  tank.dispose();
  await betweenBuilds();
}
assert.deepEqual(fails, [], `the Marksman (T-55)'s skirts do not read as the T-80's:\n  ${fails.join('\n  ')}`);
// planted control: the middle sheet retagged, so the rays read the run as six sheets
{
  const tank = createTank('marksman_t55', null, { proceduralOnly: true, geometryReceipt: true, quality: 'high' });
  tank.root.updateMatrixWorld(true);
  let planted = 0;
  tank.root.traverse((o) => {
    const ranges = o.userData?.namedPartRanges;
    if (ranges) o.userData.namedPartRanges = ranges.map((r) => (r.kind === 'skirt:sheet3' ? (planted++, { ...r, kind: 'planted' }) : r));
  });
  const control = readSkirts(tank, 'planted', 'count');
  assert.ok(planted >= 1, `the planted control finds the middle sheet (${planted} ranges)`);
  assert.equal(control.fails.filter((f) => f.includes('sheets along')).length, 2,
    `the planted control (sheet3 retagged) breaks the count on both sides: ${control.fails.join('; ') || 'it did not'}`);
  report.push(`planted: ${control.report.join(', ')}`);
  tank.dispose();
}
restoreCanvas();
console.log(`marksmanSkirts.selftest: the Marksman (T-55) hangs the T-80's rubber skirts (${report.join('; ')})`);
