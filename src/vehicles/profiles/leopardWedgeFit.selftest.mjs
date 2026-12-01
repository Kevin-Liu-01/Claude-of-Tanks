// The Leopard 2 wedge fit (leo2-wedge-fit-280; the owner 2026-11-28: "i can see turret peeking out behind the cheeks
// which are not aligned properly" on the 2A5s and 2A7s), widened to every seam (leo2a7-cheeks-fenders-280; the owner
// 2026-11-30: "the 2a7 cheeks are still not covering the turret properly. I can see the turret through this cheek"). Each
// front solid of a wedge turret starts on the drawn solid behind it: the wedge on its cheeks, the cheeks and the sight
// floor on the body shell's front section. No turret front shows at or behind any of those seams.
//
// Read from what is drawn: the seams are the turret shell's rear-facing caps forward of its ring (a solid starting there)
// whose edges no front cap on the plane continues flush; edges on the gun channel's cut planes border the mantlet. The
// sight's open approach is scanned too: its back is the window wall, and body face round that wall counts. From the front arc and from the owner's markup
// cameras, rays aimed just outside each edge in its plane must not first meet a turret front face (n_z >= 0.9; the ring's
// drum is the ring) between the edge's plane and 20 cm behind it, with the hull drawn as a blocker. The exposed width
// along each ray family, contiguous from the edge, is held to WEDGE_FIT_LIMIT_M. The scan must fail on a planted 3 cm slot
// (the wedge's triangles moved 3 cm forward of the cheeks) and on the 2A7V's forward cheek planted 3 cm short of the body,
// and every id carries its spaced wedge plates.
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createTank } from '../tankFactory.ts';
import { getSpec } from '../specs.ts';
import { betweenBuilds } from '../../../tools/build-loop-yield.mjs';
import { LEOPARD_X_CHEEKS } from '../leopardXWedges.ts';

const WEDGE_FIT_IDS = Object.freeze(['leo2a5', 'leo2a5dk', 'leo2a5m', 'leo2a6m', 'leo2a7v', 'leo2a7dk']);
/** The widest turret front a wedge's back edge may leave showing: under a centimetre (the shell bevels' rounding). */
const WEDGE_FIT_LIMIT_M = 0.010;
const DEPTH_M = 0.20, FRONT_TOL_M = 0.015, STEP_M = 0.0025, REACH_M = 0.15, SAMPLE_M = 0.02, END_M = 0.002, SLOT_M = 0.03;
const YAWS = [-45, -30, -15, 0, 15, 30, 45], PITCHES = [-10, 0, 10, 25];

const insideGun = (object, gun) => { for (let up = object; up; up = up.parent) if (up === gun) return true; return false; };

/** Every triangle of the tank's drawn meshes (world frame, the gallery's 0/0/0 pose), tagged turret shell or blocker. The
 *  hull blocks too, as it is drawn (the turret's ring drum shows under the cheeks' bottoms only behind the hull's seat
 *  race); hull faces under 1.2 m are left out, which can only show more. */
function turretTriangles(tank) {
  tank.root.updateMatrixWorld(true);
  const turret = tank.root.getObjectByName('rig_turret'), gun = tank.root.getObjectByName('rig_gun');
  const tris = [], axis = turret.getWorldPosition(new THREE.Vector3());
  tank.root.traverse((object) => {
    if (!object.isMesh || object.name.startsWith('procShadow') || object.name.includes('ghillie')) return;
    for (let up = object; up; up = up.parent) if (up.visible === false) return;
    if (object.material?.visible === false || object.material?.colorWrite === false) return;
    const position = object.geometry.getAttribute('position'), index = object.geometry.index;
    const count = index ? index.count : position.count, v = new THREE.Vector3();
    const world = (k) => v.fromBufferAttribute(position, index ? index.getX(k) : k).applyMatrix4(object.matrixWorld).toArray();
    // the shell: its armour bucket and the faces of it partitioned into bound ERA cover (sourceEraCover.ts)
    const onTurret = insideGun(object, turret), gunOwned = insideGun(object, gun);
    const shell = onTurret && (object.name === 'turret' || object.name === 'turretExternalArmor');
    for (let k = 0; k + 2 < count; k += 3) {
      const t = { a: world(k), b: world(k + 1), c: world(k + 2), shell, gunOwned };
      // the turret ring's drum (a cylinder about the turret's axis) shows in the gap over the hull's seat race on every
      // turret: it blocks, but it is the ring, not a front face beside a seam
      const r = [t.a, t.b, t.c].map((q) => Math.hypot(q[0] - axis.x, q[2] - axis.z));
      if (shell && r[0] > 0.5 && Math.max(...r) - Math.min(...r) < 1e-3) t.shell = false;
      if (onTurret || Math.max(t.a[1], t.b[1], t.c[1]) >= 1.2) tris.push(t);
    }
  });
  return { tris, gunX: gun.getWorldPosition(new THREE.Vector3()).x, gunZ: gun.getWorldPosition(new THREE.Vector3()).z,
    ringZ: turret.getWorldPosition(new THREE.Vector3()).z };
}

const sub = (p, q) => [p[0] - q[0], p[1] - q[1], p[2] - q[2]];
const cross = (p, q) => [p[1] * q[2] - p[2] * q[1], p[2] * q[0] - p[0] * q[2], p[0] * q[1] - p[1] * q[0]];
const dot = (p, q) => p[0] * q[0] + p[1] * q[1] + p[2] * q[2];
const unit = (p) => { const l = Math.hypot(...p); return [p[0] / l, p[1] / l, p[2] / l]; };
function normal(t) { const n = cross(sub(t.b, t.a), sub(t.c, t.a)); const l = Math.hypot(...n); return l < 1e-14 ? null : [n[0] / l, n[1] / l, n[2] / l]; }

/** The seams the turret's front solids start on: every shell z-plane forward of the turret's ring carrying a rear-facing
 *  cap (a solid starting there), and of each the rear caps' boundary edges that no front cap's boundary edge on the same
 *  plane matches (where the solid ahead runs on flush from the solid behind, nothing can show). Dropped: edges on the gun
 *  channel's cut planes (they border the mantlet's channel). The sight's open approach is scanned like every edge: its
 *  back is the sight's window wall (a fitting), so a turret face showing round that wall counts. (leo2a7-cheeks-fenders-280: the receipt read only the
 *  plane whose rear caps outweighed its front caps, forward of the receiver, so the 2A7's forward cheek starting smaller
 *  than the body at z 1.65 never came up: the body's front cap stood 17 cm over the cheek, the owner 2026-11-30.) */
function seams({ tris, gunX, ringZ }) {
  const groups = new Map();
  for (const t of tris) {
    if (!t.shell) continue;
    const n = normal(t);
    if (!n || Math.abs(n[2]) < 0.98) continue;
    const z = (t.a[2] + t.b[2] + t.c[2]) / 3;
    if (z < ringZ || [t.a, t.b, t.c].some((p) => Math.abs(p[2] - z) > 1e-4)) continue;
    const key = Math.round(z * 1000);
    const g = groups.get(key) ?? { z, rear: [], front: [] };
    (n[2] < 0 ? g.rear : g.front).push(t);
    groups.set(key, g);
  }
  const key = (p) => `${p[0].toFixed(4)},${p[1].toFixed(4)}`;
  const boundary = (caps) => {
    const edges = new Map();
    for (const t of caps) {
      const pts = [t.a, t.b, t.c];
      for (let e = 0; e < 3; e++) {
        const a = pts[e], b = pts[(e + 1) % 3], c = pts[(e + 2) % 3], k = [key(a), key(b)].sort().join('|');
        const seen = edges.get(k);
        if (seen) seen.n++; else edges.set(k, { k, a, b, c, n: 1 });
      }
    }
    return [...edges.values()].filter((e) => e.n === 1);
  };
  const onChannel = (p) => Math.abs(Math.abs(p[0] - gunX) - 0.40) < 2e-3;
  const out = [];
  for (const g of groups.values()) {
    if (!g.rear.length) continue;
    const flush = new Set(boundary(g.front).map((e) => e.k));
    const segments = boundary(g.rear).filter((e) => !flush.has(e.k) && !(onChannel(e.a) && onChannel(e.b)));
    if (segments.length) out.push({ z: g.z, segments, rearArea: g.rear.length });
  }
  return out.sort((p, q) => p.z - q.z);
}

/** The wedge's back edge: the most forward seam whose rear caps outweigh its front caps (the planted slot moves what
 *  starts there). */
function wedgeBackZ({ tris, gunZ }) {
  const groups = new Map();
  for (const t of tris) {
    if (!t.shell) continue;
    const n = normal(t);
    if (!n || Math.abs(n[2]) < 0.98) continue;
    const z = (t.a[2] + t.b[2] + t.c[2]) / 3;
    if (z < gunZ + 0.2 || [t.a, t.b, t.c].some((p) => Math.abs(p[2] - z) > 1e-4)) continue;
    const area = Math.hypot(...cross(sub(t.b, t.a), sub(t.c, t.a))) / 2, k = Math.round(z * 1000);
    const g = groups.get(k) ?? { z, net: 0 };
    g.net += n[2] < 0 ? area : -area;
    groups.set(k, g);
  }
  return [...groups.values()].filter((g) => g.net > 0.01).sort((p, q) => q.net - p.net)[0]?.z ?? null;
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

/** Kevin's markup cameras (2026-11-30, leo2a7dk in the Tank Gallery; gallery frame + (0, .025, .05) is the hull frame)
 *  and their mirrors: the seen-through view (front right, 44 degrees, level), the cheek view and the front fender view. */
const OWNER_CAMERAS = Object.freeze([[10.143, 3.483, 10.551], [4.161, 2.08, 7.768], [-6.703, 2.7, 9.876]]
  .flatMap(([x, y, z]) => [[x, y, z], [-x, y, z]]));

/** The widest turret front any seam leaves showing, over its samples, the front arc and the owner's cameras. */
function measureWedgeFit(built) {
  const found = seams(built);
  if (!found.length) return { seam: false, worst: 0, at: null, samples: 0 };
  const dirs = [[0, 0, -1]];
  for (const yaw of YAWS) for (const pitch of PITCHES) {
    if (yaw === 0 && pitch === 0) continue;
    const y = yaw * Math.PI / 180, p = pitch * Math.PI / 180;
    dirs.push([-Math.cos(p) * Math.sin(y), -Math.sin(p), -Math.cos(p) * Math.cos(y)]);
  }
  let worst = 0, at = null, samples = 0;
  const over = new Map();
  for (const seam of found) {
    const near = built.tris.filter((t) => Math.max(t.a[2], t.b[2], t.c[2]) >= seam.z - DEPTH_M - 0.02);
    const exposes = (aim, dir) => {
      const origin = [aim[0] - dir[0] * 5, aim[1] - dir[1] * 5, aim[2] - dir[2] * 5];
      const hit = firstHit(near, origin, dir);
      if (!hit || !hit.tri.shell) return false; // fittings and the gun block the view but are not turret showing
      const n = normal(hit.tri), z = origin[2] + dir[2] * hit.distance;
      return n[2] >= 0.9 && dot(n, dir) < 0 && z <= seam.z + FRONT_TOL_M && z >= seam.z - DEPTH_M;
    };
    for (const { a, b, c } of seam.segments) {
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
        const camera = OWNER_CAMERAS.map((eye) => unit(sub(S, eye)));
        for (const dir of [...dirs, ...camera]) {
          if (out[0] * -dir[0] + out[1] * -dir[1] < -1e-9) continue; // only from the edge's outward side
          let width = 0;
          for (let k = STEP_M; k <= REACH_M + 1e-9; k += STEP_M) {
            if (!exposes([S[0] + out[0] * k, S[1] + out[1] * k, S[2] + 0.001], dir)) break;
            width = k;
          }
          if (width > WEDGE_FIT_LIMIT_M && process.env.COT_WEDGE_FIT_DEBUG) {
            const k = `${seam.z.toFixed(3)} ${a.map((x) => x.toFixed(3))}->${b.map((x) => x.toFixed(3))}`;
            over.set(k, Math.max(over.get(k) ?? 0, width));
          }
          if (width > worst) { worst = width; at = { z: +seam.z.toFixed(3), point: S.map((x) => +x.toFixed(3)), out: out.map((x) => +x.toFixed(2)), dir: dir.map((x) => +x.toFixed(2)) }; }
        }
      }
    }
  }
  if (over.size) console.log([...over].map(([k, w]) => `  ${k} ${(w * 100).toFixed(2)} cm`).join('\n'));
  return { seam: true, seams: found.map((f) => +f.z.toFixed(3)), worst, at, samples };
}

/** The same build with the wedge's triangles moved forward of its cheeks: a slot the scan must see. */
function plantSlot(built, slot = SLOT_M) {
  const z0 = wedgeBackZ(built);
  const moved = built.tris.map((t) => {
    if (!t.shell || Math.min(t.a[2], t.b[2], t.c[2]) < z0 - 1e-5) return t;
    const n = normal(t);
    if (n && n[2] > 0.98 && [t.a, t.b, t.c].every((p) => Math.abs(p[2] - z0) < 1e-5)) return t; // a cheek's front cap
    const shift = (p) => [p[0], p[1], p[2] + slot];
    return { ...t, a: shift(t.a), b: shift(t.b), c: shift(t.c) };
  });
  return { ...built, tris: moved };
}

/** The same build with the right cheek's back section 3 cm lower on top than the body it starts on: the 2A7 defect. */
function plantShortCheek(built, drop = SLOT_M) {
  const { body: [back], x1 } = built.cheeks;
  // the solids starting there: their faces running forward from it and their rear caps on it (not the body's front cap)
  const starts = (t) => Math.abs(Math.min(t.a[2], t.b[2], t.c[2]) - back) < 1e-5
    && (Math.max(t.a[2], t.b[2], t.c[2]) > back + 1e-5 || (normal(t)?.[2] ?? 0) < 0);
  const top = Math.max(...built.tris.filter((t) => t.shell && starts(t)).flatMap((t) => [t.a, t.b, t.c])
    .filter((p) => Math.abs(p[2] - back) < 1e-5 && p[0] > x1 + 0.05).map((p) => p[1]));
  const lower = (p) => (Math.abs(p[2] - back) < 1e-5 && p[0] > x1 + 0.05 && p[1] > top - 0.30 ? [p[0], p[1] - drop, p[2]] : p);
  return { ...built, tris: built.tris.map((t) => (t.shell && starts(t) ? { ...t, a: lower(t.a), b: lower(t.b), c: lower(t.c) } : t)) };
}

const CHEEKS_OF = Object.freeze({ leo2a5: 'leo2a5', leo2a5dk: 'leo2a5', leo2a5m: 'leo2a5m', leo2a6m: 'leo2a6m',
  leo2a7v: 'leo2a7v', leo2a7dk: 'leo2a7v' });

const isMain = import.meta.url === `file://${process.argv[1]}`;
if (isMain) {
  const ids = process.env.COT_WEDGE_FIT_IDS ? process.env.COT_WEDGE_FIT_IDS.split(',') : WEDGE_FIT_IDS;
  const report = [], failures = [];
  for (const id of ids) {
    const plates = getSpec(id).armor.turretPlates.filter((p) => /^turret_wedge_[LR]$/.test(p.name));
    assert.ok(['L', 'R'].every((side) => plates.some((p) => p.name === `turret_wedge_${side}` && p.kind === 'spaced')),
      `${id}: its drawn wedge carries spaced turret_wedge_L/R plates`);
    const tank = createTank(id, null, { proceduralOnly: true, geometryReceipt: true, quality: 'high' });
    const built = { ...turretTriangles(tank), cheeks: LEOPARD_X_CHEEKS[CHEEKS_OF[id]] };
    tank.dispose();
    const fit = measureWedgeFit(built);
    assert.ok(fit.seam, `${id}: a seam is drawn`);
    report.push(`${id} ${(fit.worst * 100).toFixed(2)} cm`);
    if (fit.worst > WEDGE_FIT_LIMIT_M + 1e-9) failures.push(
      `${id}: ${(fit.worst * 100).toFixed(2)} cm of turret front shows beside a seam (limit ${WEDGE_FIT_LIMIT_M * 100} cm) at ${JSON.stringify(fit.at)}`);
    if (id === ids[0]) {
      const planted = measureWedgeFit(plantSlot(built));
      assert.ok(planted.worst > WEDGE_FIT_LIMIT_M, `${id}: the scan sees a planted ${SLOT_M * 100} cm slot (${(planted.worst * 100).toFixed(2)} cm)`);
      report.push(`${id} planted slot ${(planted.worst * 100).toFixed(2)} cm`);
    }
    if (id === 'leo2a7v') { // the owner's 2026-11-30 defect: its forward cheek flush with the body, so 3 cm short shows
      const short = measureWedgeFit(plantShortCheek(built));
      assert.ok(short.worst > WEDGE_FIT_LIMIT_M, `${id}: the scan sees a planted ${SLOT_M * 100} cm short cheek (${(short.worst * 100).toFixed(2)} cm)`);
      report.push(`${id} planted short cheek ${(short.worst * 100).toFixed(2)} cm`);
    }
    await betweenBuilds();
  }
  assert.deepEqual(failures, [], failures.join('\n'));
  console.log(`leopardWedgeFit.selftest: every Leopard 2 front solid starts on the solid behind it (${report.join(', ')})`);
}
