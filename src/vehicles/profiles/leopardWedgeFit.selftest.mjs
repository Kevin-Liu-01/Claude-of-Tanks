// The Leopard 2 wedge fit (leo2-wedge-fit-280; the owner 2026-11-28: "i can see turret peeking out behind the cheeks
// which are not aligned properly" on the 2A5s and 2A7s). Each wedge turret's wedge starts on its own drawn cheek fronts,
// as the 2A6's is the forward run of its cheeks, so no turret front shows at or behind the wedge's back edge.
//
// Read from what is drawn: the wedge's back edge is the most forward rear-facing cap of the turret shell forward of the
// gun's receiver (edges on the gun channel's cut planes border the mantlet, not a cheek). From the front arc, rays aimed
// just outside that edge in its plane must not meet a turret front face (a face turned forward, n_z >= 0.9) between the
// edge's plane and 20 cm behind it: that face is turret showing beside the wedge, a ledge or a slot. The exposed width
// along each ray family, contiguous from the edge, is held to WEDGE_FIT_LIMIT_M. The same scan must fail on a planted
// 3 cm slot (the wedge's triangles moved 3 cm forward of the cheeks), and every id carries its spaced wedge plates.
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createTank } from '../tankFactory.ts';
import { getSpec } from '../specs.ts';
import { betweenBuilds } from '../../../tools/build-loop-yield.mjs';

const WEDGE_FIT_IDS = Object.freeze(['leo2a5', 'leo2a5dk', 'leo2a5m', 'leo2a6m', 'leo2a7v', 'leo2a7dk']);
/** The widest turret front a wedge's back edge may leave showing: under a centimetre (the shell bevels' rounding). */
const WEDGE_FIT_LIMIT_M = 0.010;
const DEPTH_M = 0.20, FRONT_TOL_M = 0.015, STEP_M = 0.0025, REACH_M = 0.15, SAMPLE_M = 0.02, END_M = 0.002, SLOT_M = 0.03;
const YAWS = [-45, -30, -15, 0, 15, 30, 45], PITCHES = [-10, 0, 10, 25];

const insideGun = (object, gun) => { for (let up = object; up; up = up.parent) if (up === gun) return true; return false; };

/** Every triangle of the turret's drawn meshes (world frame, turret at rest), tagged shell / blocker. */
function turretTriangles(tank) {
  tank.root.updateMatrixWorld(true);
  const turret = tank.root.getObjectByName('rig_turret'), gun = tank.root.getObjectByName('rig_gun');
  const tris = [];
  turret.traverse((object) => {
    if (!object.isMesh || object.name.startsWith('procShadow') || object.name.includes('ghillie')) return;
    for (let up = object; up; up = up.parent) if (up.visible === false) return;
    if (object.material?.visible === false || object.material?.colorWrite === false) return;
    const position = object.geometry.getAttribute('position'), index = object.geometry.index;
    const count = index ? index.count : position.count, v = new THREE.Vector3();
    const world = (k) => v.fromBufferAttribute(position, index ? index.getX(k) : k).applyMatrix4(object.matrixWorld).toArray();
    // the shell: its armour bucket and the faces of it partitioned into bound ERA cover (sourceEraCover.ts)
    const gunOwned = insideGun(object, gun), shell = object.name === 'turret' || object.name === 'turretExternalArmor';
    for (let k = 0; k + 2 < count; k += 3) tris.push({ a: world(k), b: world(k + 1), c: world(k + 2), shell, gunOwned });
  });
  return { tris, gunX: gun.getWorldPosition(new THREE.Vector3()).x, gunZ: gun.getWorldPosition(new THREE.Vector3()).z };
}

const sub = (p, q) => [p[0] - q[0], p[1] - q[1], p[2] - q[2]];
const cross = (p, q) => [p[1] * q[2] - p[2] * q[1], p[2] * q[0] - p[0] * q[2], p[0] * q[1] - p[1] * q[0]];
const dot = (p, q) => p[0] * q[0] + p[1] * q[1] + p[2] * q[2];
const unit = (p) => { const l = Math.hypot(...p); return [p[0] / l, p[1] / l, p[2] / l]; };
function normal(t) { const n = cross(sub(t.b, t.a), sub(t.c, t.a)); const l = Math.hypot(...n); return l < 1e-14 ? null : [n[0] / l, n[1] / l, n[2] / l]; }

/** The wedge's back edge: boundary loops of the shell's rear-facing cap forward of the receiver that no front cap at the
 *  same plane closes (a convex piece's seam inside one solid is closed by the next piece's front cap). */
function wedgeBackEdge({ tris, gunX, gunZ }) {
  const groups = new Map();
  for (const t of tris) {
    if (!t.shell) continue;
    const n = normal(t);
    if (!n || Math.abs(n[2]) < 0.98) continue;
    const z = (t.a[2] + t.b[2] + t.c[2]) / 3;
    if (z < gunZ + 0.2 || [t.a, t.b, t.c].some((p) => Math.abs(p[2] - z) > 1e-4)) continue;
    const key = Math.round(z * 1000);
    const area = Math.hypot(...cross(sub(t.b, t.a), sub(t.c, t.a))) / 2;
    const g = groups.get(key) ?? { z, rear: 0, front: 0, tris: [] };
    if (n[2] < 0) { g.rear += area; g.tris.push(t); } else g.front += area;
    groups.set(key, g);
  }
  const cap = [...groups.values()].filter((g) => g.rear - g.front > 0.01).sort((p, q) => (q.rear - q.front) - (p.rear - p.front))[0];
  if (!cap) return null;
  const key = (p) => `${p[0].toFixed(5)},${p[1].toFixed(5)}`;
  const edges = new Map();
  for (const t of cap.tris) {
    const pts = [t.a, t.b, t.c];
    for (let e = 0; e < 3; e++) {
      const a = pts[e], b = pts[(e + 1) % 3], c = pts[(e + 2) % 3], k = [key(a), key(b)].sort().join('|');
      const seen = edges.get(k);
      if (seen) seen.n++; else edges.set(k, { a, b, c, n: 1 });
    }
  }
  const onChannel = (p) => Math.abs(Math.abs(p[0] - gunX) - 0.40) < 2e-3;
  const segments = [...edges.values()].filter((e) => e.n === 1 && !(onChannel(e.a) && onChannel(e.b)));
  return { z: cap.z, segments };
}

/** Möller-Trumbore over the triangles near the wedge; the first hit's distance, triangle and face normal. */
function firstHit(tris, origin, dir) {
  let best = Infinity, hit = null;
  for (const t of tris) {
    const e1 = sub(t.b, t.a), e2 = sub(t.c, t.a), p = cross(dir, e2), det = dot(e1, p);
    if (Math.abs(det) < 1e-12) continue;
    const s = sub(origin, t.a), u = dot(s, p) / det;
    if (u < 0 || u > 1) continue;
    const q = cross(s, e1), v = dot(dir, q) / det;
    if (v < 0 || u + v > 1) continue;
    const d = dot(e2, q) / det;
    if (d > 1e-6 && d < best) { best = d; hit = t; }
  }
  return hit ? { distance: best, tri: hit } : null;
}

/** The widest turret front the back edge leaves showing, over its samples and the front arc. */
function measureWedgeFit(built) {
  const edge = wedgeBackEdge(built);
  if (!edge) return { seam: false, worst: 0, at: null, samples: 0 };
  const near = built.tris.filter((t) => Math.max(t.a[2], t.b[2], t.c[2]) >= edge.z - DEPTH_M - 0.02);
  const dirs = [[0, 0, -1]];
  for (const yaw of YAWS) for (const pitch of PITCHES) {
    if (yaw === 0 && pitch === 0) continue;
    const y = yaw * Math.PI / 180, p = pitch * Math.PI / 180;
    dirs.push([-Math.cos(p) * Math.sin(y), -Math.sin(p), -Math.cos(p) * Math.cos(y)]);
  }
  const exposes = (aim, dir) => {
    const origin = [aim[0] - dir[0] * 5, aim[1] - dir[1] * 5, aim[2] - dir[2] * 5];
    const hit = firstHit(near, origin, dir);
    if (!hit || !hit.tri.shell) return false; // fittings and the gun block the view but are not turret showing
    const n = normal(hit.tri), z = origin[2] + dir[2] * hit.distance;
    return n[2] >= 0.9 && dot(n, dir) < 0 && z <= edge.z + FRONT_TOL_M && z >= edge.z - DEPTH_M;
  };
  let worst = 0, at = null, samples = 0;
  for (const { a, b, c } of edge.segments) {
    const along = unit(sub(b, a));
    let out = [-along[1], along[0], 0];
    if (dot(out, sub(c, a)) > 0) out = out.map((x) => -x);
    // samples stay END_M inside the segment's ends: at a corner the outward offset runs along the next edge, on the
    // boundary two faces share (the sight step's wall and the cheek beside it), where the first hit is a tie
    const length = Math.hypot(b[0] - a[0], b[1] - a[1]), steps = Math.max(1, Math.round(length / SAMPLE_M));
    const end = Math.min(END_M, length / 4) / length;
    for (let s = 0; s <= steps; s++) {
      const t = end + (1 - 2 * end) * s / steps, S = a.map((x, i) => x + (b[i] - x) * t);
      samples++;
      for (const dir of dirs) {
        if (out[0] * -dir[0] + out[1] * -dir[1] < -1e-9) continue; // only from the edge's outward side
        let width = 0;
        for (let k = STEP_M; k <= REACH_M + 1e-9; k += STEP_M) {
          if (!exposes([S[0] + out[0] * k, S[1] + out[1] * k, S[2] + 0.001], dir)) break;
          width = k;
        }
        if (width > worst) { worst = width; at = { point: S.map((x) => +x.toFixed(3)), out: out.map((x) => +x.toFixed(2)), dir: dir.map((x) => +x.toFixed(2)) }; }
      }
    }
  }
  return { seam: true, z: edge.z, worst, at, samples };
}

/** The same build with the wedge's triangles moved forward of its cheeks: a slot the scan must see. */
function plantSlot(built, slot = SLOT_M) {
  const edge = wedgeBackEdge(built);
  const moved = built.tris.map((t) => {
    if (!t.shell || Math.min(t.a[2], t.b[2], t.c[2]) < edge.z - 1e-5) return t;
    const n = normal(t);
    if (n && n[2] > 0.98 && [t.a, t.b, t.c].every((p) => Math.abs(p[2] - edge.z) < 1e-5)) return t; // a cheek's front cap
    const shift = (p) => [p[0], p[1], p[2] + slot];
    return { ...t, a: shift(t.a), b: shift(t.b), c: shift(t.c) };
  });
  return { ...built, tris: moved };
}

const isMain = import.meta.url === `file://${process.argv[1]}`;
if (isMain) {
  const ids = process.env.COT_WEDGE_FIT_IDS ? process.env.COT_WEDGE_FIT_IDS.split(',') : WEDGE_FIT_IDS;
  const report = [];
  for (const id of ids) {
    const plates = getSpec(id).armor.turretPlates.filter((p) => /^turret_wedge_[LR]$/.test(p.name));
    assert.ok(['L', 'R'].every((side) => plates.some((p) => p.name === `turret_wedge_${side}` && p.kind === 'spaced')),
      `${id}: its drawn wedge carries spaced turret_wedge_L/R plates`);
    const tank = createTank(id, null, { proceduralOnly: true, geometryReceipt: true, quality: 'high' });
    const built = turretTriangles(tank);
    tank.dispose();
    const fit = measureWedgeFit(built);
    assert.ok(fit.seam, `${id}: a wedge back edge is drawn`);
    report.push(`${id} ${(fit.worst * 100).toFixed(2)} cm`);
    assert.ok(fit.worst <= WEDGE_FIT_LIMIT_M + 1e-9,
      `${id}: ${(fit.worst * 100).toFixed(2)} cm of turret front shows beside the wedge's back edge (limit ${WEDGE_FIT_LIMIT_M * 100} cm) at ${JSON.stringify(fit.at)}`);
    if (id === ids[0]) {
      const planted = measureWedgeFit(plantSlot(built));
      assert.ok(planted.worst > WEDGE_FIT_LIMIT_M, `${id}: the scan sees a planted ${SLOT_M * 100} cm slot (${(planted.worst * 100).toFixed(2)} cm)`);
      report.push(`planted slot ${(planted.worst * 100).toFixed(2)} cm`);
    }
    await betweenBuilds();
  }
  console.log(`leopardWedgeFit.selftest: every Leopard 2 wedge starts on its drawn cheeks (${report.join(', ')})`);
}
