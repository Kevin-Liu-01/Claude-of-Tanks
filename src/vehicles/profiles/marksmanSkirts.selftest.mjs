// The Marksman (T-55)'s side skirts (marksman-t55-skirts-280; the owner 2026-11-30: "update the marksma t55 sideskirts
// too!"), read from what is drawn against Finland's own skirt: P1 Commons File:Marksman_SPAAG.jpg (the ItPsv 90 itself)
// and P2 File:Parola_Tank_Museum_073_-_T-55_(26793833929).jpg (a Finnish T-55M, square side at hub height). Horizontal
// rays from each side (x = +/-6, the photos' side positions) toward the hull, and their first drawn hit. A hit is the
// skirt when its triangle lies in a part the build tagged 'skirt:*' (profiles/namedPart.ts; the merged mesh's
// namedPartRanges), whatever its material. Each read is one photo row (docs/references/tanks/marksman_t55.md): flat plumb
// panels on the fender edge's rail (no cloth flare), their foot 0.65 m over the ground so three quarters of each road
// wheel shows, about 0.6 m panels (ten pieces a side: the front piece, eight flat panels, the tapered rear panel), the
// curved front piece over the idler, the rear panel's foot rising over the sprocket, and the arched cutout over the third
// road wheel. The base build (seven cloth flaps to 0.50-0.54 m, flared 3-5 cm, untagged) fails every read; a planted
// control retags one panel and must open the cover over it.
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createTank } from '../tankFactory.ts';
import { namedPartAt } from './namedPart.ts';
import { betweenBuilds } from '../../../tools/build-loop-yield.mjs';

const WHEEL_ZS = [1.82, 0.68, -0.16, -1.00, -1.84];
/** The pieces that make the skirt's face (the rail's bolts and the seams' hinges are kit on it). */
const FACE = /^skirt:(rail|front|panel\d+)$/;
const drawn = (h) => !h.object.name.startsWith('procShadow') && h.object.material?.visible !== false
  && (() => { for (let u = h.object; u; u = u.parent) if (u.visible === false) return false; return true; })();
const inGear = (object) => { for (let u = object; u; u = u.parent) if (u.name.startsWith('gear')) return true; return false; };

/** Every photo read on one built tank; returns the failures and a summary per side. */
function readSkirts(tank, quality, only = null) {
  const fails = [], report = [], ray = new THREE.Raycaster();
  for (const side of [-1, 1]) {
    const tag = `${quality} ${side > 0 ? 'left' : 'right'}`;
    const first = (y, z) => { ray.set(new THREE.Vector3(side * 6, y, z), new THREE.Vector3(-side, 0, 0)); return ray.intersectObject(tank.root, true).find(drawn); };
    const piece = (h) => (h ? namedPartAt(h.object, h.faceIndex) : null);
    const isSkirt = (h) => FACE.test(piece(h) ?? '');
    const what = (h) => (h ? `${piece(h) ?? h.object.name}@${Math.abs(h.point.x).toFixed(3)}` : 'nothing');
    const expect = (ok, msg) => { if (!ok) fails.push(`${tag}: ${msg}`); };
    // cover: the panels hide the top run and the wheels' tops from the side, end to end
    const open = [];
    // (the 0.72 m row starts ahead of the rear panel, whose foot rises over the sprocket)
    for (const y of [0.72, 0.85, 1.00]) for (let z = y < 0.8 ? -2.3 : -2.6; z <= 2.5 + 1e-9; z += 0.1) {
      // the 12 mm seams are allowed; a ray at a seam reads the panel 1 cm either side
      if (!isSkirt(first(y, z)) && !isSkirt(first(y, z + 0.01)) && !isSkirt(first(y, z - 0.01))) open.push(`${y}/${z.toFixed(1)}`);
    }
    expect(open.length === 0, `the skirt leaves ${open.length} side rays open (${open.slice(0, 6).join(' ')})`);
    if (only === 'cover') { report.push(`${tag} open ${open.length}`); continue; }
    // foot: under 0.65 m the road wheels show; over it, the panel
    for (const z of WHEEL_ZS) {
      // (the panel read 5 cm behind the wheel's centre: the cutout stands just ahead of the third wheel's)
      const low = first(0.58, z), high = first(0.70, z - 0.05);
      expect(low && inGear(low.object), `wheel z ${z}: at y 0.58 the first hit is ${what(low)}, not the road wheel`);
      expect(isSkirt(high), `wheel z ${z}: at y 0.70 (z - 0.05) the first hit is ${what(high)}, not the skirt`);
    }
    // plumb: no cloth flare between the rail and the foot
    let flare = 0, plumbReads = 0;
    for (let z = -2.5; z <= 2.5 + 1e-9; z += 0.1) {
      const a = first(0.70, z), b = first(1.00, z);
      if (isSkirt(a) && isSkirt(b) && piece(a) === piece(b)) { plumbReads++; flare = Math.max(flare, Math.abs(Math.abs(a.point.x) - Math.abs(b.point.x))); }
    }
    expect(plumbReads >= 40 && flare < 0.01, `the panels lean ${(flare * 100).toFixed(1)} cm between y 1.00 and 0.70 over ${plumbReads} reads (plumb: < 1 cm)`);
    // pitch: ten pieces along the run at y 0.85 (front piece, eight flat panels, tapered rear panel), each its own tag
    const runs = [];
    let last = null;
    for (let z = -3.05; z <= 3.10 + 1e-9; z += 0.005) {
      const p = piece(first(0.85, z)), s = FACE.test(p ?? '') && p !== 'skirt:rail' ? p : null;
      if (s && s !== last) runs.push(s);
      last = s;
    }
    expect(runs.length === 10 && new Set(runs).size === 10, `the skirt reads ${runs.length} pieces along y 0.85 (photos: 10): ${runs.join(' ')}`);
    // front piece over the idler, outboard of the scoop
    for (const z of [2.70, 2.85]) { const h = first(0.95, z); expect(piece(h) === 'skirt:front', `front piece z ${z}: the first hit is ${what(h)}`); }
    // rear taper: the sprocket shows under the last panel's rising foot
    { const low = first(0.72, -2.85), high = first(0.95, -2.85);
      expect(low && inGear(low.object), `rear z -2.85: at y 0.72 the first hit is ${what(low)}, not the sprocket or track`);
      expect(isSkirt(high), `rear z -2.85: at y 0.95 the first hit is ${what(high)}, not the skirt`); }
    // the arched cutout over the third road wheel, in a panel that stands either side of it
    { const h = first(0.69, -0.05), l = first(0.69, -0.15), r = first(0.69, 0.05);
      expect(h && inGear(h.object) && isSkirt(l) && isSkirt(r), `cutout (z -0.05, y 0.69): ${what(l)} | ${what(h)} | ${what(r)} (panel | wheel | panel)`); }
    report.push(`${tag} ${runs.length} pieces, flare ${(flare * 100).toFixed(1)} cm`);
  }
  return { fails, report };
}

const fails = [], report = [];
for (const quality of ['high', 'low']) {
  const tank = createTank('marksman_t55', null, { proceduralOnly: true, geometryReceipt: true, quality });
  tank.root.updateMatrixWorld(true);
  const read = readSkirts(tank, quality);
  fails.push(...read.fails);
  report.push(...read.report);
  tank.dispose();
  await betweenBuilds(); // the last build is free to go (tools/build-loop-yield.mjs)
}
assert.deepEqual(fails, [], `the Marksman (T-55)'s skirts do not read as the photos:\n  ${fails.join('\n  ')}`);
// planted control: the panel over the third road wheel retagged, so the rays read it as not skirt
{
  const tank = createTank('marksman_t55', null, { proceduralOnly: true, geometryReceipt: true, quality: 'high' });
  tank.root.updateMatrixWorld(true);
  let planted = 0;
  tank.root.traverse((o) => {
    const ranges = o.userData?.namedPartRanges;
    if (ranges) o.userData.namedPartRanges = ranges.map((r) => (r.kind === 'skirt:panel4' ? (planted++, { ...r, kind: 'planted' }) : r));
  });
  const control = readSkirts(tank, 'planted', 'cover');
  assert.equal(planted, 2, `the planted control finds the panel over the third wheel on both sides (${planted})`);
  assert.equal(control.fails.length, 2, `the planted control (panel4 retagged) opens the cover on both sides: ${control.fails.join('; ') || 'it did not'}`);
  report.push(`planted: ${control.report.join(', ')}`);
  tank.dispose();
}
console.log(`marksmanSkirts.selftest: the Marksman (T-55)'s skirts read as Finland's (${report.join('; ')})`);
