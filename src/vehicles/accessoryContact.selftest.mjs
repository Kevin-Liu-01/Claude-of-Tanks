// Accessory contact receipt (tank-accessories round 5, 2026-10-08; the coordinator after wave 253: "extend your support
// audit so any accessory triangle more than a few mm from its support fails ... make it a receipt, so nothing floats
// again"). Every connected piece of the accessory geometry (decor under rig_decor_*, and every FITTINGS group) on the
// critics' wave tanks and a fixed fleet sample must touch the rest of the vehicle: the nearest distance from its
// vertices to any other piece's triangles is at most 15 mm (a gap a close-up shows as daylight). Ghillie suits are
// measured by their own receipts.
//
// The round-4 census found 64 pieces that touch nothing by that vertex measure (contact occlusion quads riding 5 cm
// above a turret roof, a 2.4 m rack rail with nothing within 10 cm, RWS covers and remote-gun parts on standoffs that
// were never modelled, light-cluster guards, tow cables). The floating count is a ratchet: a tank may not gain a floating
// piece, and every fix lowers its entry; round 5 drives it to zero.
//
// Round 5 (2026-10-08, the props helper with the coordinator): the vertex measure missed contact along an edge. A piece
// whose vertices all lie more than 15 mm from every other piece can still lie along a surface (a gasket band round a
// rounded case) or cross one (a smoke-bank bracket set diagonally into the turret cheek), so its edges are sampled
// every 3 cm as well: 51 of the 64 were in contact, 13 really float. A piece in contact only because an edge crosses
// another piece's triangle is CLIPPING (flasks standing through a closed crate lid, a tool handle through a solid clamp
// block, a foot plate cut into a sloped plate, a pad tilted through a crowned roof): that is a defect of its own, held
// by its own ratchet (its `clipping` rows), so a fix in geometry can't come back unseen.
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createTank } from './tankFactory.ts';
import { installCanvasFixture } from './canvasFixture.test-support.mjs';
import { betweenBuilds } from '../../tools/build-loop-yield.mjs';
import { createFleetCarryRows } from '../../tools/fleet-carry.mjs';

const TOUCH_M = 0.015;
const CELL_M = 0.1;
/** Edge sample spacing (m): a crossing lies within half of it of a sample, so within TOUCH_M of the surface it crosses. */
const SAMPLE_M = 0.03;
// the waves' close-up tanks, the weathering wave's Leopard 2A6, and every 24th fleet id (ALL_TANK_IDS index 7, 31, ...)
const IDS = Object.freeze([
  'm1a1_abrams_fep', 'leo2a2', 't90m_proryv', 't84bm_oplot_m', 'challenger1_mk2', 'm60a1', 'ztz99_longwei', 'pt91a_twardy', 'strv103a',
  'leclerc_s2', 'merkava4_trophy', 't72b3m_2022', 'm1a1_abrams_sa', 'leo2a4',
  'abramsx', 'cv9040c', 'bmp2', 'leo2_revolution', 'fv510_milan', 'm46_patton', 'bmp3m_dragun125', 't62mv1', 'griffin_viper',
]);
// The ratchets (fleet-reds-281: moved from this file's KNOWN_FLOATING / KNOWN_CLIPPING to the named carries,
// docs/geometry-gate/fleet-carry.json, rows `floating <id>` and `clipping <id>`, each sized by its piece count; any other
// tank is held to 0, a carried count that grows fails and one that falls fails until its row is lowered or deleted).
// Round 4's census at fcc68d78b found 13 floating and 49 clipping; round 5 (2026-10-08) took them to 0 and 6; the
// 2026-10-09 launch RC seated the field roof station face to face (leo2_revolution 3 -> 0, the Oplot-M 5 -> 0). What
// stays carried: the T-72B3M's left (+X) smoke bank, which no wall seat backs and keeps the old fan so its sockets hold,
// and the PT-91's hung load whose L-arm runs 5 mm through its own wall cleat (262, decorations.ts turret-side carriage).

function accessoryKind(object) {
  let kind = null;
  for (let p = object; p; p = p.parent) {
    if (/^rig_decor_/.test(p.name || '')) kind = 'decor';
    if (p.userData?.fittingRoot) kind = kind || `fitting:${p.userData.fitting}`;
  }
  return /_ghillie_/.test(object.name) ? null : kind;
}

/**
 * The accessory pieces of one built tank that touch nothing within TOUCH_M (floating), and those in contact only because
 * an edge crosses another piece's triangle (clipping).
 */
function contactCensus(root) {
  root.traverse((o) => { if (o.isLOD && o.levels?.length) o.levels.forEach((level, i) => { level.object.visible = i === 0; }); });
  root.updateMatrixWorld(true);
  const tris = [], pieces = [];
  root.traverse((o) => {
    if (!o.isMesh || o.isInstancedMesh || !o.geometry?.attributes?.position || /procShadow/.test(o.name)) return;
    for (let p = o; p; p = p.parent) if (!p.visible) return;
    const kind = accessoryKind(o);
    const pos = o.geometry.attributes.position, index = o.geometry.index, n = pos.count;
    const parent = new Int32Array(n).map((_, i) => i);
    const find = (i) => { while (parent[i] !== i) { parent[i] = parent[parent[i]]; i = parent[i]; } return i; };
    const welded = new Map();
    for (let i = 0; i < n; i++) {
      const key = `${pos.getX(i).toFixed(4)},${pos.getY(i).toFixed(4)},${pos.getZ(i).toFixed(4)}`;
      if (welded.has(key)) parent[find(i)] = find(welded.get(key)); else welded.set(key, i);
    }
    const corners = index ? index.count : n;
    const at = (t) => (index ? index.getX(t) : t);
    for (let t = 0; t < corners; t += 3) { parent[find(at(t + 1))] = find(at(t)); parent[find(at(t + 2))] = find(at(t)); }
    const world = Array.from({ length: n }, (_, i) => new THREE.Vector3().fromBufferAttribute(pos, i).applyMatrix4(o.matrixWorld));
    const local = new Map();
    for (let i = 0; i < n; i++) {
      const r = find(i);
      if (!local.has(r)) { local.set(r, pieces.length); pieces.push({ mesh: o.name, kind, verts: [], tris: [], box: new THREE.Box3() }); }
      const piece = pieces[local.get(r)]; piece.verts.push(world[i]); piece.box.expandByPoint(world[i]);
    }
    for (let t = 0; t < corners; t += 3) {
      const piece = local.get(find(at(t)));
      pieces[piece].tris.push(tris.length);
      tris.push({ piece, a: world[at(t)], b: world[at(t + 1)], c: world[at(t + 2)] });
    }
  });
  const grid = new Map();
  const cell = (v) => grid.get(`${Math.floor(v.x / CELL_M)},${Math.floor(v.y / CELL_M)},${Math.floor(v.z / CELL_M)}`) ?? [];
  tris.forEach((t, i) => {
    // 2026-10-09 (launch RC): a zero-area triangle (the collapsed centre of a fan-capped tube, measuredPrimitives'
    // blindTube) has no surface to touch or cross, and its closest point is NaN, which made every distance it entered NaN
    // (leo2_revolution's 30 mm station barrel was reported as clipping, "nearest > 10 cm")
    if (new THREE.Triangle(t.a, t.b, t.c).getArea() < 1e-12) return;
    // registered in every cell within TOUCH_M of the triangle, so a vertex finds a triangle across a cell border
    const box = new THREE.Box3().setFromPoints([t.a, t.b, t.c]).expandByScalar(TOUCH_M);
    for (let x = Math.floor(box.min.x / CELL_M); x <= Math.floor(box.max.x / CELL_M); x++)
      for (let y = Math.floor(box.min.y / CELL_M); y <= Math.floor(box.max.y / CELL_M); y++)
        for (let z = Math.floor(box.min.z / CELL_M); z <= Math.floor(box.max.z / CELL_M); z++) {
          const key = `${x},${y},${z}`; if (!grid.has(key)) grid.set(key, []); grid.get(key).push(i);
        }
  });
  const triangle = new THREE.Triangle(), closest = new THREE.Vector3(), q = new THREE.Vector3();
  const ray = new THREE.Ray(), hit = new THREE.Vector3(), dir = new THREE.Vector3();
  const floating = [], clipping = [];
  pieces.forEach((piece, pi) => {
    if (!piece.kind) return;
    let best = Infinity;
    for (const v of piece.verts) {
      for (const ti of cell(v)) {
        const t = tris[ti]; if (t.piece === pi) continue;
        triangle.set(t.a, t.b, t.c); triangle.closestPointToPoint(v, closest);
        best = Math.min(best, v.distanceTo(closest));
        if (best <= TOUCH_M) break;
      }
      if (best <= TOUCH_M) break;
    }
    if (best <= TOUCH_M) return;
    // every edge sampled every SAMPLE_M: a sample within TOUCH_M of another piece is contact along that edge; an edge
    // that crosses another piece's triangle is contact by clipping
    let crosses = false;
    for (const ti0 of piece.tris) {
      const t0 = tris[ti0];
      for (const [p0, p1] of [[t0.a, t0.b], [t0.b, t0.c], [t0.c, t0.a]]) {
        const len = p0.distanceTo(p1);
        if (len < 1e-6) continue;
        dir.subVectors(p1, p0).divideScalar(len);
        ray.set(p0, dir);
        const steps = Math.max(1, Math.ceil(len / SAMPLE_M));
        for (let k = 0; k <= steps; k++) {
          q.lerpVectors(p0, p1, k / steps);
          for (const ti of cell(q)) {
            const t = tris[ti]; if (t.piece === pi) continue;
            triangle.set(t.a, t.b, t.c); triangle.closestPointToPoint(q, closest);
            best = Math.min(best, q.distanceTo(closest));
            if (!crosses && ray.intersectTriangle(t.a, t.b, t.c, false, hit) && hit.distanceTo(p0) <= len) crosses = true;
          }
        }
      }
    }
    if (best > TOUCH_M) floating.push({ ...piece, gap: best });
    else if (crosses) clipping.push({ ...piece, gap: best });
  });
  return { checked: pieces.filter((p) => p.kind).length, floating, clipping };
}

const warn = console.warn;
console.warn = () => {};
const restoreCanvas = installCanvasFixture();
const counts = {}, clips = {};
const report = [];
let checked = 0;
const line = (id, what, f) => {
  const c = f.box.getCenter(new THREE.Vector3());
  return `${id} ${what} ${f.kind} ${f.mesh} at ${c.toArray().map((x) => x.toFixed(2)).join(',')}: nearest ${Number.isFinite(f.gap) ? `${(f.gap * 100).toFixed(1)} cm` : '> 10 cm'}`;
};
try {
  for (const id of IDS) {
    await betweenBuilds(); // the last build is free to go (tools/build-loop-yield.mjs)
    const tank = createTank(id, null, { camoSeed: 4242, quality: 'high', decor: true, staticPreview: true });
    try {
      const result = contactCensus(tank.root);
      checked += result.checked;
      counts[id] = result.floating.length;
      clips[id] = result.clipping.length;
      for (const f of result.floating) report.push(line(id, 'floating', f));
      for (const f of result.clipping) report.push(line(id, 'clipping', f));
    } finally { tank.dispose(); }
  }
} finally { restoreCanvas(); console.warn = warn; }
if (process.env.ACCESSORY_CONTACT_PRINT) console.log(JSON.stringify({ floating: counts, clipping: clips }), '\n' + report.join('\n'));
const rows = createFleetCarryRows('accessoryContact', { audits: ['floating', 'clipping'] });
for (const id of IDS) {
  for (const [audit, count, what] of [['floating', counts[id], `touch nothing within ${TOUCH_M * 1000} mm`],
    ['clipping', clips[id], "touch only by crossing another piece's surface"]]) {
    rows.measure(audit, id);
    if (!count) continue;
    rows.fail(audit, id, Object.assign(new assert.AssertionError({ message: `${id}: ${count} accessory piece(s) ${what}:\n  `
      + report.filter((entry) => entry.startsWith(`${id} ${audit} `)).join('\n  ') }), { size: count }));
  }
}
const { carried } = rows.judge();
const sum = (o) => Object.values(o).reduce((a, b) => a + b, 0);
console.log(`accessoryContact: ${IDS.length} tanks, ${checked} accessory pieces, ${sum(counts)} touch nothing within ${TOUCH_M * 1000} mm, `
  + `${sum(clips)} touch only by clipping (${carried} carried rows at their counts)`);
