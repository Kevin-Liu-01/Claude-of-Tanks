// The 2A7s' front fenders (leo2a7-cheeks-fenders-280; the owner 2026-11-30: "add the front parts of the fenders to the
// 2a7s"): from above, each front track run, from the hull's front corner to the flap, is covered by its fender, not seen.
// Read from what is drawn: rays straight down over each side's track (x 1.18-1.78, z 2.45-3.55, 5 cm grid) first meet
// a hull part above 1.2 m, never the running gear (the base build showed its track pads at every ray forward of the
// hull's corner face). The camouflage net is passed through, so the fender itself must cover. The two marks' fenders are
// the same in the photos; the German flap carries a V retaining wire the Danish one does not show: rays back along the
// V's line meet a fitting proud of the German flap and the flap itself on the Danish. The two fenders are one drawing:
// the down grid's hit heights and a grid of rays back across the flaps read the same on both, but where the wire stands.
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createTank } from '../tankFactory.ts';
import { betweenBuilds } from '../../../tools/build-loop-yield.mjs';

const IDS = Object.freeze({ leo2a7v: { wire: true }, leo2a7dk: { wire: false } });
const drawn = (h) => !h.object.name.includes('ghillie') && !h.object.name.startsWith('procShadow')
  && h.object.material?.visible !== false && (() => { for (let u = h.object; u; u = u.parent) if (u.visible === false) return false; return true; })();
const inGear = (object) => { for (let u = object; u; u = u.parent) if (u.name.startsWith('gear')) return true; return false; };

const report = [], reads = {};
for (const [id, { wire }] of Object.entries(IDS)) {
  const tank = createTank(id, null, { proceduralOnly: true, geometryReceipt: true, quality: 'high' });
  tank.root.updateMatrixWorld(true);
  const ray = new THREE.Raycaster(), down = new THREE.Vector3(0, -1, 0), back = new THREE.Vector3(0, 0, -1);
  const first = (origin, dir) => { ray.set(origin, dir); return ray.intersectObject(tank.root, true).find(drawn); };
  const seen = [];
  let rays = 0;
  for (const side of [-1, 1]) {
    for (let x = 1.18; x <= 1.78 + 1e-9; x += 0.05) for (let z = 2.45; z <= 3.55 + 1e-9; z += 0.05) {
      rays++;
      const hit = first(new THREE.Vector3(side * x, 5, z), down);
      if (!hit || inGear(hit.object) || hit.point.y < 1.2) seen.push(`${(side * x).toFixed(2)},${z.toFixed(2)}`);
      (reads[id] ??= []).push(`d ${(side * x).toFixed(2)},${z.toFixed(2)} ${hit?.point.y.toFixed(3)} ${hit?.object.name}`);
    }
  }
  assert.deepEqual(seen, [], `${id}: its front track runs show from above at ${seen.length} of ${rays} rays (${seen.slice(0, 8).join(' ')})`);
  let proud = 0;
  for (const side of [-1, 1]) for (const end of [-1, 1]) for (const t of [0.3, 0.5, 0.7]) {
    const x = side * 1.48 + end * 0.30 * (1 - t), y = 1.03 + (1.175 - 1.03) * (1 - t);
    const hit = first(new THREE.Vector3(x, y, 9), back);
    if (hit && hit.object.name === 'hullDetail' && hit.point.z > 3.66) proud++;
  }
  for (const side of [-1, 1]) for (let x = 1.16; x <= 1.80 + 1e-9; x += 0.02) for (let y = 1.04; y <= 1.17 + 1e-9; y += 0.01) {
    const hit = first(new THREE.Vector3(side * x, y, 9), back);
    reads[id].push(`f ${(side * x).toFixed(2)},${y.toFixed(2)} ${hit?.point.z.toFixed(3)} ${hit?.object.name}`);
  }
  assert.equal(proud > 0, wire, `${id}: ${wire ? 'its flap carries' : 'its flap carries no'} V retaining wire (${proud} of 12 rays meet one)`);
  report.push(`${id} ${rays} rays covered, V wire ${proud}/12`);
  tank.dispose();
  await betweenBuilds();
}
// one drawing: every read the same on both marks except the German flap's wire, a fitting proud of its face
const [german, danish] = [reads.leo2a7v, reads.leo2a7dk], apart = german.filter((r, i) => r !== danish[i]);
assert.equal(german.length, danish.length);
const notWire = apart.filter((r) => !(r.startsWith('f ') && r.endsWith(' hullDetail')));
assert.deepEqual(notWire, [], `the 2A7V's and 2A7 DK's fenders differ beyond the flap's wire: ${notWire.slice(0, 6).join('; ')}`);
assert.ok(apart.length > 0, 'the German flap\'s wire is read where the Danish flap is bare');
report.push(`${german.length} reads, ${apart.length} apart, all on the wire`);
console.log(`leopard2A7FrontFender.selftest: the 2A7s' front track runs are covered by their fenders (${report.join('; ')})`);
