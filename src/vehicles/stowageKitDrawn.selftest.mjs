// stowageKitDrawn.selftest.mjs — the national stowage kit as drawn (lane stowage-kits-286; Kevin, 2026-12-14, on a rear
// basket of plain green cylinders and flat grey boxes: "should we totally customize and improve and make national
// versions for all of these rear basket primitives?").
//
// Built with its decor, every kit vehicle (stowagePacker.ts STOWAGE_KIT_IDS):
// 1. seats every row of its basket's load (decorations.ts stowageKitRows): nothing turned away;
// 2. draws that load inside its basket: every decor vertex over the basket's footprint (grown 25 cm) lies inside the
//    basket's envelope grown 2 cm, from its floor up to its load line (the rails plus RACK_LOAD_HEAD), and the basket
//    is full (its load's vertices inside it);
// 3. carries none of its builder's old load in the basket: no cloth bucket vertex inside the envelope shrunk 3 cm.
// Control: against the envelope shrunk 10 cm, the same drawn load fails rule 2.
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { installCanvasFixture } from './canvasFixture.test-support.mjs';
import { decorManifestFor } from './decorations.ts';
import './fleetRegistration.ts';
import { createTank } from './tankFactory.ts';
import { getSpec } from './specs.ts';
import { LIVED_IN_RACKS, RACK_LOAD_HEAD } from './stowageRacks.ts';
import { STOWAGE_KIT_IDS } from './stowagePacker.ts';
import { betweenBuilds } from '../../tools/build-loop-yield.mjs';

const warn = console.warn;
console.warn = () => {};
const restoreCanvas = installCanvasFixture();
let checks = 0;
const ok = (value, message) => { assert.ok(value, message); checks++; };

/** The vertices of the meshes `pick` keeps, in the rack's frame (the turret's rig or the hull root, unscaled). */
function frameVertices(root, frame, pick) {
  root.updateMatrixWorld(true);
  const owner = frame === 'turret' ? root.getObjectByName('rig_turret') : root;
  const inverse = new THREE.Matrix4().copy(owner.matrixWorld)
    .scale(new THREE.Vector3(1 / owner.scale.x, 1 / owner.scale.y, 1 / owner.scale.z)).invert();
  const out = [], v = new THREE.Vector3(), m = new THREE.Matrix4();
  owner.traverse((o) => {
    if (!o.isMesh || !o.geometry?.attributes?.position || !pick(o)) return;
    m.multiplyMatrices(inverse, o.matrixWorld);
    const pos = o.geometry.attributes.position;
    for (let i = 0; i < pos.count; i++) out.push(v.fromBufferAttribute(pos, i).applyMatrix4(m).toArray());
  });
  return out;
}
const isDecor = (o) => o.userData?.__decor === true;
const inside = ([x, y, z], r, grow) => x >= r.x0 - grow && x <= r.x1 + grow && z >= r.z0 - grow && z <= r.z1 + grow
  && y >= r.floor - grow && y <= r.edge + RACK_LOAD_HEAD + grow;
const overFootprint = ([x, , z], r, grow) => x >= r.x0 - grow && x <= r.x1 + grow && z >= r.z0 - grow && z <= r.z1 + grow;
/** Rule 2: the decor vertices over the footprint that leave the envelope grown 2 cm. */
const strays = (vertices, r) => vertices.filter((p) => overFootprint(p, r, 0.25) && !inside(p, r, 0.02));
const shrink = (r, d) => ({ ...r, x0: r.x0 + d, x1: r.x1 - d, z0: r.z0 + d, z1: r.z1 - d, edge: r.edge - d });

const rows = [];
try {
  ok(STOWAGE_KIT_IDS.size > 0, 'the pilot names its vehicles');
  for (const id of STOWAGE_KIT_IDS) {
    await betweenBuilds(); // the last build is free to go (tools/build-loop-yield.mjs)
    const racks = LIVED_IN_RACKS[id] ?? [];
    ok(racks.length > 0, `${id}: its basket's envelope is in LIVED_IN_RACKS`);
    const kitRows = decorManifestFor(getSpec(id), () => 0.5).filter((row) => row.kit === 'stowkit');
    ok(kitRows.length >= 3, `${id}: its basket is packed (${kitRows.length} kit rows)`);
    const tank = createTank(id, null, { camoSeed: 4242, quality: 'high', decor: true, staticPreview: true });
    try {
      const summary = tank.root.userData.__decorSummary;
      rows.push(`${id}: decor ${summary.tris} tris ${summary.drawCalls} draws`);
      const seated = summary.pieces.filter((piece) => String(piece.kit).startsWith('stowkit:')).length;
      const turned = summary.skipped.filter(([kit]) => String(kit).startsWith('stowkit'));
      ok(seated === kitRows.length && !turned.length, `${id}: every kit row seated (${seated}/${kitRows.length}; turned away ${JSON.stringify(turned)})`);
      for (const r of racks) {
        const decor = frameVertices(tank.root, r.frame, isDecor);
        const out = strays(decor, r);
        ok(!out.length, `${id}: the kit load is drawn inside its basket (${out.length} vertices out, first ${JSON.stringify(out[0])})`);
        const held = decor.filter((p) => inside(p, r, 0)).length;
        const own = kitRows.filter((row) => row.slot[1].turret === (r.frame === 'turret') && overFootprint([row.slot[1].at[0][0], 0, row.slot[1].at[0][1]], r, 0)).length;
        ok(own > 0 && held >= 200 * own / 2, `${id}: the ${r.place ?? 'basket'}'s load is drawn (${own} rows, ${held} vertices inside)`);
        const cloth = frameVertices(tank.root, r.frame, (o) => !isDecor(o) && /cloth/i.test(o.name))
          .filter((p) => inside(p, shrink({ ...r, floor: r.floor + 0.03 }, 0.03), 0));
        ok(!cloth.length, `${id}: none of the builder's old load in the basket (${cloth.length} cloth vertices)`);
        // control: a basket 10 cm smaller does not hold the same drawn load
        ok(strays(decor, shrink(r, 0.1)).length > 0, `${id}: control: the load leaves a basket 10 cm smaller`);
        rows.push(`${id} ${r.frame} ${r.place ?? 'basket'} x ${r.x0}..${r.x1}: ${own} items, ${held} vertices inside`);
      }
    } finally {
      tank.dispose();
    }
  }
} finally {
  restoreCanvas?.();
  console.warn = warn;
}
console.log(`stowageKitDrawn.selftest: ${checks} checks\n  ${rows.join('\n  ')}`);
