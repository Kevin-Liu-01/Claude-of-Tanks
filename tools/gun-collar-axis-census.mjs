#!/usr/bin/env node
// Gun-collar axis census: is every round face of the gun assembly that the bore passes through centred on the bore?
//
//   node tools/gun-collar-axis-census.mjs --ids=object292[,b] [--json=path] [--gate] [--seed-collar-dy=<m> [--seed-slot=<name>]]
//   node tools/gun-collar-axis-census.mjs --all [--report-mm=5] [--json=path]
//
// object292-gun-center-280 (Kevin 2026-11-30, his markup on the Object 292's gunMountDark front face at gun z .6525:
// "center the object 292s cannon on here, also the super black components there are out of place"). The class: round
// gun-assembly parts that belong on the tube's axis (collars, flanges, clamp bands, lip rings, steps) built off it, a
// clearance limit met by raising the part's centre instead of sizing its radius. Nothing else measures it: the barrel
// census (gun-barrel-align-census.mjs) fits the tube alone and the junction census (gun-junction-census.mjs) looks for
// see-through gaps, so an eccentric collar round a centred tube passes both.
//
// Each tank is built first-party (createTank, proceduralOnly, LOD level 0) at rest. The main-gun mouth the factory
// publishes under rig_gun (userData.physicalMouth: origin on the mouth plane, +Z out of the bore) gives the bore axis.
// In rig_gun's meshes every triangle whose normal lies within 1 degree of the bore's forward direction, between the
// trunnion and the mouth, is a front-face triangle; those of one mesh in one plane (0.25 mm) joined by shared corners
// (0.1 mm) are a patch. A patch the bore passes through (it covers all 24 azimuths round the axis) is a mount face:
//   R1 offset: the distance from the bore axis to the centre of the patch's outer bounding box, in the plane across
//     the axis (Kevin's reading: the centre of the face). PASS at most --max-mm (2) on every ROUND collar face (its outline's
//     radius about its own centre varies at most 2 %). gun-collar-fleet-280 (Main 2026-11-30): the class is round parts
//     that belong on the tube's axis; a box over the gun (the Challenger 2's TOGS housing, a mount block) is another
//     object, so a non-round collar-size face is reported (round: false), not gated.
//   R2 seat, for each mount face in the gunMountDark slot (bands, rings, lips): the dark part (the mesh's
//     connected solid behind that face) against the material just ahead of and behind it, cut 1 mm past its ends, along
//     24 azimuths: reveal = the part's outer radius less the outermost neighbour surface within 2 cm under its rim.
//     PASS when every azimuth has such a neighbour (no float) and the reveals spread at most 2 mm: seated and
//     concentric, which only a coaxial part gives. gun-collar-fleet-280 (Main 2026-12-01): the depth is a design choice,
//     so a lip (reveal >= 1 mm) and an even step under a neighbour at any depth both pass; minRevealMm is reported.
//     Only what is drawn is judged: a face that fails its seat counts against R2 only when gun-collar-visibility.mjs sees
//     it from a census camera (the gallery's fit distance, 24 azimuths x 5 elevations, gun at pitch -5/0/+10); an unseen
//     failing face is reported 'unseen' and does not count (the lane deletes such parts unless something reads them).
//     The tube's own dark bands (gunDark) are read the same way and reported, not gated: they belong to the gun
//     builders, not the mount. A failing one no camera sees (hidden under its caller's mantlet, boot or sleeve) is
//     counted per id as hiddenTubeBands (Main 2026-12-01: left in place, reported, never gated).
// A face is 'collar' size when its outer bounding half-extent is at most 3x the mouth's outer radius, else 'mantlet'
// (a plate on which an off-centre bore can be right: a coaxial port, an offset gun); --all reports both, and each
// collar face over --report-mm (5) for Main's list.
// --seed-collar-dy=<m> is the planted control: it lifts every gunMountDark mesh under rig_gun m metres in the gun's own
// frame before measuring, which must read as an ~m offset (R1) and an uneven reveal (R2) on a coaxial assembly.
// --seed-slot=<name> lifts that slot's meshes instead (a family whose collars are drawn in 'gun' or 'gunMount'); the
// mouth object itself never moves, so the lift always reads against the unmoved bore.
// --seed-ring=<fwdMm>,<rMm>,<lenMm>[,<dvMm>] plants a gunMountDark cylinder on the bore (its front face fwdMm ahead of
// the trunnion, radius rMm, lenMm long, dvMm up the gun's +y off the bore): the gate selftest's fixtures (a part hung
// in the air must count; a buried part must not; an eccentric step must fail its seat).
// --gate exits non-zero when a censused tank fails R1 or R2 (collar faces), or has no main-gun mouth.
import { writeFileSync } from 'node:fs';
import * as THREE from 'three';
import './tank-surface-collect.mjs'; // node canvas shim: builders paint their canvas textures as in the browser
import { uniqueIds } from './id-list.mjs';
import { betweenBuilds } from './build-loop-yield.mjs';
import { partVisibility } from './gun-collar-visibility.mjs';

const args = process.argv.slice(2);
const opt = (name, fallback) => { const hit = args.find((a) => a.startsWith(`--${name}=`)); return hit ? hit.slice(name.length + 3) : fallback; };
const flag = (name) => args.includes(`--${name}`);
const MAX_MM = Number(opt('max-mm', '2')), REPORT_MM = Number(opt('report-mm', '5'));
const SEED_DY = Number(opt('seed-collar-dy', '0')), SEED_SLOT = opt('seed-slot', 'gunMountDark');
const SEED_RING = opt('seed-ring', '') ? opt('seed-ring', '').split(',').map(Number) : null;
const AZ = 24, FRONT_COS = Math.cos(Math.PI / 180), PLANE_MM = 0.25, KEY_MM = 0.1;
const SEAT_WITHIN_M = 0.02, REVEAL_SPREAD_M = 0.002, CUT_PAST_M = 0.001, COLLAR_FACTOR = 3;
const DARK_SLOT = /^(gunDark|gunMountDark)$/, GATED_SEAT = 'gunMountDark';

const { createTank } = await import('../src/vehicles/tankFactory.ts');
const { ALL_TANK_IDS } = await import('../src/vehicles/specs.ts');
const ids = flag('all') ? [...ALL_TANK_IDS] : uniqueIds(opt('ids', '').split(',').map((s) => s.trim()).filter(Boolean), 'gun-collar-axis-census --ids');
if (!ids.length) { console.error('gun-collar-axis-census: pass --ids=<a,b> or --all'); process.exit(2); }

function visibleInTree(o) { for (let p = o; p; p = p.parent) if (!p.visible) return false; return true; }
function writesColor(mesh) {
  const ms = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
  return ms.some((m) => m && m.visible !== false && m.colorWrite !== false);
}
function nearestLodOnly(root) {
  root.traverse((o) => { if (o.isLOD) o.levels.forEach((l, i) => { if (i > 0) l.object.visible = false; }); });
}

/** The main-gun mouth under rig_gun with the widest seat (the cannon, not a coaxial gun): origin, axis, outer radius. */
function mainMouth(gun) {
  let best = null;
  gun.traverse((o) => {
    const seat = o.userData?.muzzleSeatReceipt;
    if (!o.userData?.physicalMouth || !seat || !visibleInTree(o)) return;
    const inner = Number(seat.physicalInnerRadiusM ?? seat.innerRadiusM) || 0;
    const outer = Math.max(inner, Number(seat.outerRadiusM ?? seat.measuredOuterRadiusM) || 0, Number(seat.supportOuterRadiusM) || 0) || 0.05;
    if (best && inner <= best.inner) return;
    best = { name: o.name, inner, outer, origin: new THREE.Vector3().setFromMatrixPosition(o.matrixWorld),
      axis: new THREE.Vector3(0, 0, 1).transformDirection(o.matrixWorld).normalize() };
  });
  return best;
}

/** The axis frame: s metres behind the mouth along the bore, (u, v) across it with v toward the gun's own +y. */
function axisFrame(mouth, gun) {
  const a = mouth.axis, up = new THREE.Vector3(0, 1, 0).transformDirection(gun.matrixWorld);
  const ev = up.clone().addScaledVector(a, -up.dot(a)).normalize();
  const eu = new THREE.Vector3().crossVectors(ev, a).normalize();
  const O = mouth.origin, d = new THREE.Vector3();
  return (p) => { d.copy(p).sub(O); return [-d.dot(a), d.dot(eu), d.dot(ev)]; };
}

/** Every triangle of rig_gun's visible LOD-0 colour meshes in the axis frame, grouped by mesh. */
function gunTriangles(gun, toAxis) {
  const out = [], p = new THREE.Vector3();
  gun.traverse((o) => {
    if (!o.isMesh || o.isInstancedMesh || !o.geometry?.getAttribute('position')) return;
    if (/muzzleBore|shadow/i.test(o.name || '') || !visibleInTree(o) || !writesColor(o)) return;
    const pos = o.geometry.getAttribute('position'), index = o.geometry.index;
    const v = new Float64Array(pos.count * 3);
    for (let i = 0; i < pos.count; i++) { p.fromBufferAttribute(pos, i).applyMatrix4(o.matrixWorld); v.set(toAxis(p), i * 3); }
    const n = index ? index.count / 3 : pos.count / 3, tris = [];
    for (let t = 0; t < n; t++) { const tri = index ? [index.getX(3 * t), index.getX(3 * t + 1), index.getX(3 * t + 2)] : [3 * t, 3 * t + 1, 3 * t + 2]; tri.k = t; tris.push(tri); }
    out.push({ slot: o.name || '(unnamed)', v, tris, obj: o });
  });
  return out;
}

const key = (v, i) => `${Math.round(v[i * 3] * 1e3 / KEY_MM)},${Math.round(v[i * 3 + 1] * 1e3 / KEY_MM)},${Math.round(v[i * 3 + 2] * 1e3 / KEY_MM)}`;
/** Connected components of a triangle list by shared (rounded) corners. */
function components(mesh, tris) {
  const parent = new Map(), find = (k) => { while (parent.get(k) !== k) { parent.set(k, parent.get(parent.get(k))); k = parent.get(k); } return k; };
  for (const t of tris) for (const i of t) { const k = key(mesh.v, i); if (!parent.has(k)) parent.set(k, k); }
  for (const t of tris) { const r = find(key(mesh.v, t[0])); for (const i of t.slice(1)) parent.set(find(key(mesh.v, i)), r); }
  const groups = new Map();
  for (const t of tris) { const r = find(key(mesh.v, t[0])); if (!groups.has(r)) groups.set(r, []); groups.get(r).push(t); }
  return [...groups.values()];
}

const DIRS = Array.from({ length: AZ }, (_, k) => [Math.cos(2 * Math.PI * k / AZ), Math.sin(2 * Math.PI * k / AZ)]);
/** Distances along azimuth ray k at which a 2D segment (u0,v0)-(u1,v1) crosses it, or null. */
function rayHit(k, u0, v0, u1, v1) {
  const [dx, dy] = DIRS[k], ex = u1 - u0, ey = v1 - v0, den = dx * ey - dy * ex;
  if (Math.abs(den) < 1e-14) return null;
  const t = (u0 * ey - v0 * ex) / den, w = (u0 * dy - v0 * dx) / den;
  return t >= 0 && w >= -1e-9 && w <= 1 + 1e-9 ? t : null;
}
function containsOrigin(a, b, c) {
  const s = (p, q) => p[0] * q[1] - p[1] * q[0], d1 = s([b[0] - a[0], b[1] - a[1]], [-a[0], -a[1]]),
    d2 = s([c[0] - b[0], c[1] - b[1]], [-b[0], -b[1]]), d3 = s([a[0] - c[0], a[1] - c[1]], [-c[0], -c[1]]);
  return (d1 >= 0 && d2 >= 0 && d3 >= 0) || (d1 <= 0 && d2 <= 0 && d3 <= 0);
}

/** A patch's outer radius along each azimuth (NaN where it does not reach), from its triangles' edges in (u, v). */
function outerByAzimuth(mesh, tris) {
  const r = new Array(AZ).fill(NaN), at = (i) => [mesh.v[i * 3 + 1], mesh.v[i * 3 + 2]];
  for (const t of tris) {
    const P = t.map(at);
    for (let e = 0; e < 3; e++) {
      const [p, q] = [P[e], P[(e + 1) % 3]];
      for (let k = 0; k < AZ; k++) { const h = rayHit(k, p[0], p[1], q[0], q[1]); if (h !== null && !(h <= r[k])) r[k] = h; }
    }
  }
  return r;
}

/** The outermost surface along each azimuth where the plane s cuts the given meshes (excluding one component). */
function cutOuter(meshes, s, skip, limit) {
  const r = new Array(AZ).fill(NaN);
  for (const mesh of meshes) for (const t of mesh.tris) {
    if (skip && skip.has(t)) continue;
    const pts = [];
    for (let e = 0; e < 3; e++) {
      const i = t[e], j = t[(e + 1) % 3], si = mesh.v[i * 3], sj = mesh.v[j * 3];
      if ((si - s) * (sj - s) > 0 || si === sj) continue;
      const w = (s - si) / (sj - si);
      pts.push([mesh.v[i * 3 + 1] + (mesh.v[j * 3 + 1] - mesh.v[i * 3 + 1]) * w, mesh.v[i * 3 + 2] + (mesh.v[j * 3 + 2] - mesh.v[i * 3 + 2]) * w]);
    }
    if (pts.length < 2) continue;
    for (let k = 0; k < AZ; k++) {
      const h = rayHit(k, pts[0][0], pts[0][1], pts[1][0], pts[1][1]);
      if (h !== null && h <= limit[k] && !(h <= r[k])) r[k] = h;
    }
  }
  return r;
}

function census(tank) {
  const root = tank.root, gun = root.getObjectByName('rig_gun');
  nearestLodOnly(root);
  if (SEED_DY) gun?.traverse((o) => { if (o.isMesh && o.name === SEED_SLOT && !o.userData?.physicalMouth) o.position.y += SEED_DY; });
  root.updateMatrixWorld(true);
  const mouth = gun && mainMouth(gun);
  if (!mouth) return { status: 'no-mouth', faces: [] };
  let toAxis = axisFrame(mouth, gun);
  const sTrunnion = toAxis(new THREE.Vector3().setFromMatrixPosition(gun.matrixWorld))[0];
  if (SEED_RING) { plantRing(gun, mouth, sTrunnion, SEED_RING); root.updateMatrixWorld(true); toAxis = axisFrame(mouth, gun); }
  const meshes = gunTriangles(gun, toAxis), faces = [], seen = [];
  for (const mesh of meshes) {
    // front faces: normal along the bore's forward direction, between the mouth and the trunnion. The axis frame
    // (s back along the bore, u, v) is left-handed, so a triangle's cross product there is its outward normal mirrored
    // in s: a face toward the mouth has n.s > 0.
    const planes = new Map();
    for (const t of mesh.tris) {
      const [A, B, C] = t.map((i) => [mesh.v[i * 3], mesh.v[i * 3 + 1], mesh.v[i * 3 + 2]]);
      const ab = [B[0] - A[0], B[1] - A[1], B[2] - A[2]], ac = [C[0] - A[0], C[1] - A[1], C[2] - A[2]];
      const n = [ab[1] * ac[2] - ab[2] * ac[1], ab[2] * ac[0] - ab[0] * ac[2], ab[0] * ac[1] - ab[1] * ac[0]];
      const len = Math.hypot(...n);
      if (len < 1e-12 || n[0] / len < FRONT_COS) continue;
      const s = (A[0] + B[0] + C[0]) / 3;
      if (s < 0 || s > sTrunnion) continue;
      const k = Math.round(s * 1e3 / PLANE_MM);
      if (!planes.has(k)) planes.set(k, []);
      planes.get(k).push(t);
    }
    for (const tris of planes.values()) for (const patch of components(mesh, tris)) {
      const outer = outerByAzimuth(mesh, patch);
      const pierced = patch.some((t) => containsOrigin(...t.map((i) => [mesh.v[i * 3 + 1], mesh.v[i * 3 + 2]])));
      if (!pierced && outer.some(Number.isNaN)) continue;   // the bore does not pass through it
      let minU = Infinity, maxU = -Infinity, minV = Infinity, maxV = -Infinity, s = 0;
      for (const t of patch) for (const i of t) {
        const u = mesh.v[i * 3 + 1], v = mesh.v[i * 3 + 2]; s += mesh.v[i * 3] / (patch.length * 3);
        minU = Math.min(minU, u); maxU = Math.max(maxU, u); minV = Math.min(minV, v); maxV = Math.max(maxV, v);
      }
      const du = (minU + maxU) / 2, dv = (minV + maxV) / 2, half = Math.max(maxU - minU, maxV - minV) / 2;
      // round: the outline's radius about the face's own centre varies by at most 2 % (a disc or ring, not a plate)
      const about = outerByAzimuth({ v: mesh.v.map((x, i) => (i % 3 === 1 ? x - du : i % 3 === 2 ? x - dv : x)) }, patch).filter(Number.isFinite);
      const round = about.length === AZ && Math.max(...about) - Math.min(...about) <= Math.max(0.001, 0.02 * Math.max(...about));
      const face = { slot: mesh.slot, sMm: +(s * 1e3).toFixed(1), fwdOfTrunnionMm: +((sTrunnion - s) * 1e3).toFixed(1),
        halfExtentMm: +(half * 1e3).toFixed(1), kind: half <= COLLAR_FACTOR * mouth.outer ? 'collar' : 'mantlet', round,
        offsetMm: +(Math.hypot(du, dv) * 1e3).toFixed(2), duMm: +(du * 1e3).toFixed(2), dvMm: +(dv * 1e3).toFixed(2) };
      if (DARK_SLOT.test(mesh.slot)) {
        face.seat = seatOf(mesh, patch, meshes, s, outer);
        if (!face.seat.pass && face.kind === 'collar') seen.push({ face, obj: mesh.obj, tris: seatSolid.get(face.seat).map((t) => t.k) });
      }
      faces.push(face);
    }
  }
  if (seen.length) partVisibility(root, gun, seen).forEach((v, i) => { seen[i].face.seat.visibility = v; });
  for (const f of faces) if (f.seat) f.seat.counts = f.slot === GATED_SEAT && f.kind === 'collar' && !f.seat.pass && f.seat.visibility?.visible !== false;
  faces.sort((a, b) => a.sMm - b.sMm || a.slot.localeCompare(b.slot));
  return { status: 'measured', mouth: mouth.name, mouthOuterMm: +(mouth.outer * 1e3).toFixed(1), faces };
}

/** The --seed-ring fixture: a closed dark cylinder on the bore, fwd metres ahead of the trunnion to its front face. */
function plantRing(gun, mouth, sTrunnion, [fwdMm, rMm, lenMm, dvMm = 0]) {
  const len = lenMm / 1e3, ev = new THREE.Vector3(0, 1, 0).transformDirection(gun.matrixWorld);
  ev.addScaledVector(mouth.axis, -ev.dot(mouth.axis)).normalize();
  const centre = mouth.origin.clone().addScaledVector(mouth.axis, fwdMm / 1e3 - sTrunnion - len / 2).addScaledVector(ev, dvMm / 1e3);
  const geometry = new THREE.CylinderGeometry(rMm / 1e3, rMm / 1e3, len, 48).rotateX(Math.PI / 2);
  const ring = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ color: 0x111111 }));
  ring.name = GATED_SEAT;
  ring.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), mouth.axis);
  ring.position.copy(centre);
  gun.updateMatrixWorld(true);
  gun.attach(ring);
}

const seatSolid = new WeakMap();
/** R2 for a dark face: its solid's ends, the neighbours cut 1 mm past them, and the reveal at each azimuth. */
function seatOf(mesh, patch, meshes, sFront, outer) {
  const solid = components(mesh, mesh.tris).find((c) => c.includes(patch[0]));
  const own = new Set(solid);
  let sBack = sFront;
  for (const t of solid) for (const i of t) sBack = Math.max(sBack, mesh.v[i * 3]);
  const limit = outer.map((r) => r + SEAT_WITHIN_M);
  const ahead = cutOuter(meshes, sFront - CUT_PAST_M, own, limit), behind = cutOuter(meshes, sBack + CUT_PAST_M, own, limit);
  const reveal = outer.map((r, k) => {
    const nb = [ahead[k], behind[k]].filter((x) => Number.isFinite(x) && x >= r - SEAT_WITHIN_M);
    return nb.length ? r - Math.max(...nb) : NaN;
  });
  const fin = reveal.filter(Number.isFinite);
  const floats = AZ - fin.length, minReveal = fin.length ? Math.min(...fin) : NaN, spread = fin.length ? Math.max(...fin) - minReveal : NaN;
  const pass = floats === 0 && spread <= REVEAL_SPREAD_M + 1e-6;
  const seat = { pass, floats, minRevealMm: +(minReveal * 1e3).toFixed(2), revealSpreadMm: +(spread * 1e3).toFixed(2), lengthMm: +((sBack - sFront) * 1e3).toFixed(1) };
  seatSolid.set(seat, solid);
  return seat;
}

const report = [];
let failures = 0;
for (const id of ids) {
  let tank;
  try { tank = createTank(id, null, { proceduralOnly: true }); } catch (error) { console.log(`${id}: build failed: ${error.message}`); failures++; report.push({ id, status: 'build-failed' }); continue; }
  const row = { id, ...census(tank) };
  const collars = row.faces.filter((f) => f.kind === 'collar');
  row.r1 = collars.every((f) => !f.round || f.offsetMm <= MAX_MM);
  row.r2 = collars.every((f) => !f.seat?.counts);
  row.r2Unseen = collars.filter((f) => f.slot === GATED_SEAT && !f.seat.pass && !f.seat.counts).length;
  row.tubeSeatFails = collars.filter((f) => f.slot !== GATED_SEAT && f.seat && !f.seat.pass).length;
  row.hiddenTubeBands = collars.filter((f) => f.slot !== GATED_SEAT && f.seat && !f.seat.pass && f.seat.visibility?.visible === false).length;
  row.listed = collars.filter((f) => f.offsetMm > REPORT_MM).length;
  if (row.status !== 'measured' || !row.r1 || !row.r2) failures++;
  report.push(row);
  const worst = Math.max(0, ...collars.filter((f) => f.round).map((f) => f.offsetMm));
  console.log(`${id}: ${row.status === 'measured' ? `${row.r1 && row.r2 ? 'PASS' : 'FAIL'} R1 ${row.r1 ? 'ok' : 'FAIL'} R2 ${row.r2 ? 'ok' : 'FAIL'}, ${collars.length} collar / ${row.faces.length - collars.length} mantlet faces, worst round collar ${worst} mm${row.hiddenTubeBands ? `, ${row.hiddenTubeBands} tube band(s) hidden by caller parts` : ''}` : row.status.toUpperCase()}`);
  for (const f of row.faces) {
    if (!flag('verbose') && f.offsetMm <= MAX_MM && (!f.seat || f.seat.pass)) continue;
    const seat = f.seat ? ` seat ${f.seat.pass ? 'ok' : f.seat.counts ? 'FAIL' : f.seat.visibility?.visible === false ? 'off (unseen, not counted)' : 'off (not gated)'} (floats ${f.seat.floats}, reveal ${f.seat.minRevealMm}+${f.seat.revealSpreadMm} mm)${f.seat.visibility ? ` ${f.seat.visibility.visible ? 'VISIBLE' : 'unseen'} ${JSON.stringify(f.seat.visibility.pitches)}` : ''}` : '';
    console.log(`   ${f.kind}${f.round ? '' : ' (not round)'} ${f.slot} at ${f.fwdOfTrunnionMm} mm fwd of trunnion, half ${f.halfExtentMm} mm: offset ${f.offsetMm} mm (u ${f.duMm}, v ${f.dvMm})${seat}`);
  }
  tank.dispose?.();
  await betweenBuilds();
}
if (opt('json', '')) writeFileSync(opt('json', ''), `${JSON.stringify({ maxMm: MAX_MM, reportMm: REPORT_MM, seedCollarDy: SEED_DY, rows: report }, null, 1)}\n`);
console.log(`gun-collar-axis-census: ${report.length} ids, ${failures} failing (R1 ≤${MAX_MM} mm, R2 seat) ${SEED_DY ? `[seeded dy ${SEED_DY} m on ${SEED_SLOT}]` : ''}`);
if (flag('gate') && failures) process.exit(1);
