// r280 (the owner, 2026-11-30, on the K2 and the K2B: "connect these to the turret and fill them in properly, they are
// supposed to be part of the light"; then "make it a lamp"; r2, overruling r1's cover and box: "the k2 boxes should be one
// connected box"): the light over the K2's mantlet (k2X.ts addK2GunFront) is one closed box riding the gun, seated in the
// mantlet's lip and, aft of it, riding the turret's concentric seat (profiles/gunSeat.ts) 8 mm clear at every pitch; the
// K2B's crown is held inside that seat; its window is a night searchlight. Measured on what is drawn, per id
// (k2_black_panther, k2b; proceduralOnly, high, camoSeed 4242).
// FRAME: the gun frame at rest (rig_gun): +x is the tank's LEFT, y up, z forward, origin the trunnion; metres. (The
// gallery markup's header calls +x "vehicle right"; the window at +x 0.21 sits over the coax, tank-left, as in the MSPO 2026
// photo.)
//  1 drawn rays: from the owner's two cameras (K2 (-4.651,1.858,6.024)->(0,2.343,0); K2B (12.958,0.362,3.750)->(0,2.285,0)
//    at gun -0.2 deg) and a sweep (yaw 0..345 by 15 x elevation -15/0/15/35 at 4 m, aimed at the light), rays to a grid over
//    the light's box. No first hit on the light is a back face, and none is an open hit: a downward face of the light with
//    more than 12 mm of air under it (the lamp's hood over its lens excepted, by name; the box's floor is rules 3 and 6's).
//  2 seated: every downward face of the light (gun y > 0.32) but its floor, and the seat's foot, has, 2 mm under its
//    centroid, stock within 3 mm or is inside stock.
//  3 sweep: gun pitch -10..+20 (0.25 deg; the turret-relative range of both ids): no vertex of the light outside the
//    mantlet, and no vertex of the mantlet's lip under it, enters any turret stock, on either id (r1's K2B allowance, as
//    deep as the lip under it, is gone: the K2B's roof over the mantlet is cut to the seat).
//  6 one box: at gun -10, 0 and +20, no drawn ray of rule 1 travels more than 12 mm through air inside the box's run over
//    the turret (its section from its rear, z -0.0065, to the lid joint, z 0.3796: the top line, the floor circle r 0.461 to
//    46.9 deg and on to the lip): no slot, no V, no daylight between box and turret, and no void under a sheet.
//  7 pocket (r3; Kevin 2026-11-30: close the gun-port cavity; the K2): the mantlet's upper rear is filled to the light
//    box's floor circle (k2X.ts addPocketFill). a: no corner of the fill enters any turret stock over gun -10..+20 (0.25 deg). b: rule 1's
//    eye sweep, aimed at a grid over the pocket (gun frame x -0.2888..0.4018, the box's width 1 mm inside the light seat's
//    own sides; y 0.03..0.335; z 0.20..0.53; 44 deg or more forward of up), at gun -10, 0, 10, 15 and 20: at most
//    POCKET_RAYS_MAX rays first meet turret or recoil stock in the pocket (the seam's edge-on slivers).
//  4 lamp: one searchlight on the light's glass, lit at rest; its cone takes in no vertex of its own barrel outside the
//    vehicle's CN-7 beam clearance, and no other stock within 3 m; its lower edge meets the ground 15..150 m ahead at gun 0.
//  5 pool: two of these vehicles at night through the night-light runtime: the scene holds exactly the budget's lights,
//    none casting a shadow.
// Controls: COT_K2_LIGHT_ROOT=<a checkout> runs this on that tree (reverted controls: r2 6b0bef8e20 fails 7 on the K2, no
// fill and 2116 rays into the pocket; r1 034c30dd82 fails 6 on the slot,
// both ids, and 3 on the K2B, its lip 137 mm into the roof at -10; the base ea6f4bdba8 fails 1, 2, 3 (K2B), 4 and 6);
// COT_K2_LIGHT_CONTROL=planted deletes the light box's fill and its run over the turret, its lid a sheet over a void again
// (1, 2 and 6 fail); COT_K2_LIGHT_CONTROL=capsule shrinks the beam clearance to nothing (4 fails).
import assert from 'node:assert/strict';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { resolve } from 'node:path';

const ROOT = process.env.COT_K2_LIGHT_ROOT || resolve(fileURLToPath(new URL('.', import.meta.url)), '../../..');
const CONTROL = process.env.COT_K2_LIGHT_CONTROL || '';
const load = (rel) => import(pathToFileURL(resolve(ROOT, rel)).href);
const T = await load('node_modules/three/build/three.module.js');
const { createTank } = await load('src/vehicles/tankFactory.ts');
const { vehicleNightLightEmittersFor, SEARCHLIGHT_CONE_RAD } = await load('src/vehicles/vehicleNightLighting.ts');
const nightRuntime = await load('src/engine/nightLightingRuntime.ts');
const { betweenBuilds } = await load('tools/build-loop-yield.mjs');

const DEG = Math.PI / 180, OPTIONS = { proceduralOnly: true, quality: 'high', geometryReceipt: true, batchStatic: false, camoSeed: 4242 };
const BOX = { min: new T.Vector3(-0.30, 0.32, -0.02), max: new T.Vector3(0.42, 0.56, 0.875) }; // the light and its cover
const HOOD = { min: new T.Vector3(0.074, 0.36, 0.672), max: new T.Vector3(0.348, 0.52, 0.79) };  // the lamp's hood recess
const inBox = (p, b, pad = 0.005) => p.x >= b.min.x - pad && p.x <= b.max.x + pad && p.y >= b.min.y - pad && p.y <= b.max.y + pad
  && p.z >= b.min.z - pad && p.z <= b.max.z + pad;
// The mantlet's source outline (k2X.ts addGunMantlet, canonical y/z less the trunnion; the K2B's trimmed 0.24 under the
// bore): a face on it is the mantlet's own (its lip included), not the light's.
const MANTLET = [[1.63853,1.64502],[1.63853,1.732],[1.770,2.219],[1.955,2.36902],[2.0567,2.36],[2.188,2.302],[2.330,2.241],
  [2.34023,1.740],[2.310,1.771],[2.307,1.897],[2.042,1.897],[2.040,1.64502]].map(([y, z]) => [y - 1.99253, z - 1.36815]);
const MANTLET_X = [-0.3162, 0.4319];
function onMantlet(id, pts) {
  const ring = MANTLET.map(([y, z]) => [id === 'k2b' ? Math.max(y, -0.24) : y, z]);
  const onEdge = (p) => ring.some(([y0, z0], i) => {
    const [y1, z1] = ring[(i + 1) % ring.length], dy = y1 - y0, dz = z1 - z0, L = dy * dy + dz * dz;
    const t = L ? Math.max(0, Math.min(1, ((p.y - y0) * dy + (p.z - z0) * dz) / L)) : 0;
    return Math.hypot(p.y - (y0 + dy * t), p.z - (z0 + dz * t)) < 2e-4;
  });
  return pts.every((p) => onEdge(p)) || MANTLET_X.some((x) => pts.every((p) => Math.abs(p.x - x) < 2e-4));
}
// The box's run over the turret (gun frame [y, z], at rest), re-derived here from the canonical numbers (k2X.ts
// K2_LIGHT_SEAT and the old rear lid's lines), not read from the builder: the floor circle r 0.461 from the rear (z -0.0065)
// to 46.9 deg, the front up to the lip's seat (0.343, 0.3796), the lid joint, the top line back.
const FLOOR_R = 0.461, FLOOR_FRONT = 46.9 * DEG, REAR_Z = 1.36165 - 1.36815, JOINT_Z = 1.74772 - 1.36815;
const FLOOR = [];
for (let a = Math.asin(REAR_Z / FLOOR_R); a < FLOOR_FRONT; a = Math.min(FLOOR_FRONT, a + DEG)) FLOOR.push([FLOOR_R * Math.cos(a), FLOOR_R * Math.sin(a)]);
FLOOR.push([FLOOR_R * Math.cos(FLOOR_FRONT), FLOOR_R * Math.sin(FLOOR_FRONT)], [2.33553 - 1.99253, JOINT_Z]);
const RUN = [...FLOOR, [2.5417 - 1.99253, JOINT_Z], [2.467 - 1.99253, REAR_Z]];
const RUN_X = [-0.2898, 0.4028];
const segDist = (p, [y0, z0], [y1, z1]) => {
  const dy = y1 - y0, dz = z1 - z0, L = dy * dy + dz * dz, t = L ? Math.max(0, Math.min(1, ((p.y - y0) * dy + (p.z - z0) * dz) / L)) : 0;
  return Math.hypot(p.y - (y0 + dy * t), p.z - (z0 + dz * t));
};
const inRing = (ring, p) => { let c = false; for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
  const [yi, zi] = ring[i], [yj, zj] = ring[j];
  if ((zi > p.z) !== (zj > p.z) && p.y < (yj - yi) * (p.z - zi) / (zj - zi) + yi) c = !c; } return c; };
/** How deep (m) a gun-frame point lies inside the box's run: 0 outside it. */
const runDepth = (p) => {
  if (p.x <= RUN_X[0] || p.x >= RUN_X[1] || !inRing(RUN, p)) return 0;
  let d = Math.min(p.x - RUN_X[0], RUN_X[1] - p.x);
  for (let i = 0; i < RUN.length; i++) d = Math.min(d, segDist(p, RUN[i], RUN[(i + 1) % RUN.length]));
  return d;
};
/** A face of the box's floor: its corners on the floor circle or its front run to the lip. */
const onFloor = (pts) => pts.every((p) => p.x >= RUN_X[0] - 1e-4 && p.x <= RUN_X[1] + 1e-4
  && FLOOR.some((q, i) => i < FLOOR.length - 1 && segDist(p, q, FLOOR[i + 1]) < 5e-4));
/** A gun-frame point inside the mantlet's own section by more than 0.5 mm. */
function inMantlet(id, p) {
  const ring = MANTLET.map(([y, z]) => [id === 'k2b' ? Math.max(y, -0.24) : y, z]);
  if (p.x <= MANTLET_X[0] + 5e-4 || p.x >= MANTLET_X[1] - 5e-4 || !inRing(ring, p)) return false;
  return ring.every((q, i) => segDist(p, q, ring[(i + 1) % ring.length]) > 5e-4);
}
const CAMERAS = {
  k2_black_panther: { eye: [-4.651, 1.858, 6.024], at: [0, 2.343, 0], gunDeg: 0 },
  k2b: { eye: [12.958, 0.362, 3.750], at: [0, 2.285, 0], gunDeg: -0.2 },
};
const POCKET_IDS = ['k2_black_panther']; // rule 7's ids (the K2B's pocket lands with its loft cut)
// rule 7's allowance: rays that graze the pocket's 8 mm concentric seam edge-on (Main accepted the seam's 1-2 px lines,
// 2026-12-01); r3 measures 39 on the K2, 6b0bef8e20 2116
const POCKET_RAYS_MAX = 40;
const failures = [], report = [];
const check = (ok, message) => { if (!ok) failures.push(message); };

function rendered(root) {
  const out = [];
  root.traverse((o) => {
    if (!o.isMesh || o.userData?.shadowOnly || /shadow/i.test(o.name)) return;
    for (let p = o; p; p = p.parent) if (!p.visible) return;
    const ms = [o.material].flat();
    if (ms.every((m) => !m || m.visible === false || m.colorWrite === false || (m.transparent && m.opacity <= 0))) return;
    out.push(o);
  });
  return out;
}
const under = (o, anc) => { for (let p = o; p; p = p.parent) if (p === anc) return true; return false; };
function triangles(mesh, frameInv, visit) {
  const pos = mesh.geometry.getAttribute('position'), idx = mesh.geometry.index, n = (idx ? idx.count : pos.count) / 3;
  const m = new T.Matrix4().multiplyMatrices(frameInv, mesh.matrixWorld), a = new T.Vector3(), b = new T.Vector3(), c = new T.Vector3();
  for (let i = 0; i < n; i++) {
    const v = [0, 1, 2].map((k) => (idx ? idx.getX(3 * i + k) : 3 * i + k));
    a.fromBufferAttribute(pos, v[0]).applyMatrix4(m); b.fromBufferAttribute(pos, v[1]).applyMatrix4(m); c.fromBufferAttribute(pos, v[2]).applyMatrix4(m);
    visit(a, b, c, i, v);
  }
}

for (const id of ['k2_black_panther', 'k2b']) {
  await betweenBuilds();
  const tank = createTank(id, null, OPTIONS);
  try {
    const root = tank.root, gun = root.getObjectByName('rig_gun'), turret = root.getObjectByName('rig_turret');
    root.updateMatrixWorld(true);
    const stock = rendered(root);
    const gunStock = stock.filter((o) => under(o, gun)), turretStock = stock.filter((o) => under(o, turret) && !under(o, gun));
    const gunInv = () => new T.Matrix4().copy(gun.matrixWorld).invert();
    if (CONTROL === 'planted') {
      // delete the light box's fill (its body, the pocket fill behind the front plate) and its run over the turret: the lid is
      // a sheet over a void again and the box ends at the lid joint
      const FILL = [{ min: [-0.2766, 0.324, 0.3795], max: [0.3936, 0.5085, 0.6725] }, { min: [-0.2766, 0.334, 0.667], max: [0.0106, 0.5056, 0.855] },
        { min: [-0.2899, 0.30, -0.0066], max: [0.4029, 0.5492, 0.37958] }];
      const inFill = (p) => FILL.some((b) => [p.x, p.y, p.z].every((q, k) => q >= b.min[k] - 1e-4 && q <= b.max[k] + 1e-4));
      let removed = 0;
      for (const mesh of gunStock.filter((o) => o.name === 'gunMount')) {
        const idx = mesh.geometry.index, pos = mesh.geometry.getAttribute('position'), keep = [], gone = [];
        triangles(mesh, gunInv(), (a, b, c, i, v) => { if ([a, b, c].every(inFill)) { removed++; gone.push(v); } else keep.push(...v); });
        if (idx) mesh.geometry.setIndex(keep);
        else for (const [v0, v1, v2] of gone) for (const v of [v1, v2]) pos.setXYZ(v, pos.getX(v0), pos.getY(v0), pos.getZ(v0)); // degenerate
        pos.needsUpdate = true; mesh.geometry.computeBoundingSphere(); mesh.geometry.computeBoundingBox();
      }
      report.push(`${id}: planted control: removed ${removed} triangles of the light box's fill`);
    }
    for (const o of stock) for (const m of [o.material].flat()) { m.userData.k2Side ??= m.side; m.side = T.DoubleSide; }
    const rc = new T.Raycaster(), recoil = root.getObjectByName('rig_recoil');
    const support = stock.filter((o) => !under(o, recoil)); // the light is never seated on its own barrel
    const castFirst = (origin, dir, far = 60, set = stock) => { rc.set(origin, dir); rc.far = far; return rc.intersectObjects(set, false)[0]; };
    // A point's air along `dir` within `far` over `set`: 0 when it is inside stock (more back-face than front-face crossings
    // ahead of it: overlapping closed solids count), else the distance to the first surface.
    const airAlong = (origin, dir, far, set) => {
      rc.set(origin, dir); rc.far = far;
      const hits = rc.intersectObjects(set, false);
      let w = 0; for (const h of hits) w += facing(h, dir) > 0 ? 1 : -1;
      return w > 0 ? 0 : hits.length ? hits[0].distance : Infinity;
    };
    const hitTri = (h) => { // the hit face's corners in the gun frame
      const pos = h.object.geometry.getAttribute('position'), m = new T.Matrix4().multiplyMatrices(gunInv(), h.object.matrixWorld);
      return [h.face.a, h.face.b, h.face.c].map((k) => new T.Vector3().fromBufferAttribute(pos, k).applyMatrix4(m));
    };
    const facing = (h, dir) => h.face.normal.clone().transformDirection(h.object.matrixWorld).dot(dir);
    const setPitch = (deg) => { gun.rotation.x = -deg * DEG; root.updateMatrixWorld(true); };

    // 1 drawn rays
    const cam = CAMERAS[id];
    setPitch(cam.gunDeg);
    const toWorld = (x, y, z) => new T.Vector3(x, y, z).applyMatrix4(gun.matrixWorld);
    const centre = toWorld(0.06, 0.45, 0.35);
    const eyes = [['owner', new T.Vector3(...cam.eye)]];
    for (let yaw = 0; yaw < 360; yaw += 15) for (const el of [-15, 0, 15, 35]) {
      eyes.push([`sweep ${yaw}/${el}`, centre.clone().add(new T.Vector3(Math.sin(yaw * DEG) * Math.cos(el * DEG), Math.sin(el * DEG), Math.cos(yaw * DEG) * Math.cos(el * DEG)).multiplyScalar(4))]);
    }
    let rays = 0, lightHits = 0, back = 0, open = 0;
    const openAt = [], gunUp = () => new T.Vector3(0, 1, 0).transformDirection(gun.matrixWorld);
    const inv = gunInv();
    for (const [label, eye] of eyes) {
      for (let ix = 0; ix <= 7; ix++) for (let iy = 0; iy <= 4; iy++) for (let iz = 0; iz <= 9; iz++) {
        const target = toWorld(BOX.min.x + (BOX.max.x - BOX.min.x) * ix / 7, BOX.min.y + (BOX.max.y - BOX.min.y) * iy / 4,
          BOX.min.z + (BOX.max.z - BOX.min.z) * iz / 9);
        const dir = target.clone().sub(eye).normalize(), h = castFirst(eye, dir);
        rays++;
        if (!h) continue;
        const local = h.point.clone().applyMatrix4(inv);
        if (!inBox(local, BOX) || (under(h.object, gun) && onMantlet(id, hitTri(h)))) continue;
        lightHits++;
        if (facing(h, dir) > 1e-6) { back++; if (openAt.length < 6) openAt.push(`${label} back ${h.object.name}@${local.toArray().map((v) => v.toFixed(3))}`); continue; }
        const n = h.face.normal.clone().transformDirection(h.object.matrixWorld);
        if (n.dot(gunUp()) > -0.5 || inBox(local, HOOD, 0) || (under(h.object, gun) && onFloor(hitTri(h)))) continue;
        const air = airAlong(h.point.clone().addScaledVector(gunUp(), -0.002), gunUp().negate(), 3, support);
        if (air > 0.012) { open++; if (openAt.length < 12) openAt.push(`${label} open ${h.object.name}@${local.toArray().map((v) => v.toFixed(3))} air ${air === Infinity ? '>3' : air.toFixed(3)}`); }
      }
    }
    report.push(`${id}: 1 rays ${rays}, on the light ${lightHits}, back-face ${back}, open ${open}`);
    check(lightHits > 0, `${id}: rays reach the light`);
    check(back === 0 && open === 0, `${id}: 1 drawn rays: ${back} back-face and ${open} open hits on the light (${openAt.join('; ')})`);

    // 2 seated
    setPitch(0);
    let faces = 0, floating = 0; const floatAt = [];
    // the seat's only downward face is its foot, 0.30 over the bore inside the turret; the box's floor rides the seat 8 mm
    // clear (rules 3 and 6)
    const SEAT = { min: new T.Vector3(-0.29, 0.295, -0.275), max: new T.Vector3(0.403, 0.305, 0.31) };
    const seatFaces = [...gunStock.filter((o) => /^gunMount/.test(o.name)), ...turretStock.filter((o) => o.name === 'turretDetail')];
    for (const mesh of seatFaces) {
      const ginv = gunInv();
      triangles(mesh, ginv, (a, b, c) => {
        const cr = new T.Vector3().subVectors(c, b).cross(new T.Vector3().subVectors(a, b));
        if (cr.length() / 2 < 2e-5 || (under(mesh, gun) && (onMantlet(id, [a, b, c]) || onFloor([a, b, c])))) return;
        const n = cr.normalize(), cen = a.clone().add(b).add(c).divideScalar(3);
        if (n.y > -0.7 || !inBox(cen, under(mesh, gun) ? BOX : SEAT, 0) || inBox(cen, HOOD, 0)) return;
        faces++;
        const down = gunUp().negate(), from = cen.clone().add(new T.Vector3(0, -0.002, 0)).applyMatrix4(gun.matrixWorld);
        const gap = airAlong(from, down, 3, support);
        if (gap > 0.003) { floating++; if (floatAt.length < 12) floatAt.push(`${mesh.name}@${cen.toArray().map((v) => v.toFixed(3))} gap ${gap === Infinity ? '>3' : gap.toFixed(3)}`); }
      });
    }
    report.push(`${id}: 2 downward faces ${faces}, floating ${floating}`);
    check(faces > 0 && floating === 0, `${id}: 2 seated: ${floating} of ${faces} downward light faces over air (${floatAt.join('; ')})`);

    // 3 sweep: every vertex of the light outside the mantlet (the gun mount's stock in the light's box, off the mantlet's own
    // section) against all turret stock, and the mantlet lip's top (its source line) under the light beside it
    const lightVerts = [], lipVerts = [];
    for (const mesh of gunStock.filter((o) => /^gunMount/.test(o.name))) {
      const pos = mesh.geometry.getAttribute('position'), m = new T.Matrix4().multiplyMatrices(gunInv(), mesh.matrixWorld);
      for (let i = 0; i < pos.count; i++) {
        const v = new T.Vector3().fromBufferAttribute(pos, i).applyMatrix4(m);
        if (!inBox(v, BOX) || inMantlet(id, v) || lightVerts.some((q) => q.distanceToSquared(v) < 1e-8)) continue;
        if (onMantlet(id, [v])) { if (v.y > 0.30 && !lipVerts.some((q) => q.distanceToSquared(v) < 1e-8)) lipVerts.push(v); continue; }
        lightVerts.push(v);
      }
    }
    const UP = new T.Vector3(0, 1, 0);
    const depthIn = (meshes, p) => { // how deep (m, along +up) world point p sits inside the meshes' closed solids; 0 outside
      rc.set(p, UP); rc.far = 2;
      const hits = rc.intersectObjects(meshes, false);
      let k = 0; for (const h of hits) k += facing(h, UP) > 0 ? 1 : -1;
      if (k <= 0) return 0;
      for (const h of hits) { k += facing(h, UP) > 0 ? -1 : 1; if (k <= 0) return h.distance; }
      return 2;
    };
    let entries = 0, deepest = 0, worstAt = '', lipEntries = 0, lipDeepest = 0, lipAt = '';
    for (let deg = -10; deg <= 20 + 1e-9; deg += 0.25) {
      setPitch(deg);
      for (const v of lightVerts) {
        const d = depthIn(turretStock, v.clone().applyMatrix4(gun.matrixWorld));
        if (d <= 0.0005) continue;
        entries++;
        if (d > deepest) { deepest = d; worstAt = `${v.toArray().map((q) => q.toFixed(3))} at ${deg} deg`; }
      }
      for (const v of lipVerts) {
        const d = depthIn(turretStock, v.clone().applyMatrix4(gun.matrixWorld));
        if (d <= 0.0005) continue;
        lipEntries++;
        if (d > lipDeepest) { lipDeepest = d; lipAt = `${v.toArray().map((q) => q.toFixed(3))} at ${deg} deg`; }
      }
    }
    setPitch(0);
    report.push(`${id}: 3 sweep -10..20: light vertices ${lightVerts.length}, entries into turret stock ${entries} (deepest `
      + `${deepest.toFixed(4)} m${worstAt ? ` at ${worstAt}` : ''}); the mantlet lip (${lipVerts.length} vertices) ${lipEntries} entries, `
      + `deepest ${lipDeepest.toFixed(4)} m${lipAt ? ` at ${lipAt}` : ''}`);
    check(lightVerts.length > 0 && entries === 0, `${id}: 3 the light enters the turret's stock at ${entries} vertex-poses, ${deepest.toFixed(4)} m deep (${worstAt})`);
    check(lipEntries === 0, `${id}: 3 the mantlet lip under the light enters the turret's stock at ${lipEntries} vertex-poses, ${lipDeepest.toFixed(4)} m deep (${lipAt})`);

    // 6 one box: rule 1's rays at gun -10, 0 and +20, each marched (2 mm) from where it enters the run's box to its first hit
    let marched = 0, inside = 0, deepAir = 0; const insideAt = [];
    const RUN_BOX = { min: new T.Vector3(RUN_X[0], 0.30, REAR_Z), max: new T.Vector3(RUN_X[1], 0.55, JOINT_Z) };
    for (const deg of [-10, 0, 20]) {
      setPitch(deg);
      const ginv = gunInv(), runBox = new T.Box3(RUN_BOX.min, RUN_BOX.max);
      const toW = (x, y, z) => new T.Vector3(x, y, z).applyMatrix4(gun.matrixWorld);
      const ctr = toW(0.06, 0.45, 0.35);
      const eyes6 = [new T.Vector3(...cam.eye)];
      for (let yaw = 0; yaw < 360; yaw += 15) for (const el of [-15, 0, 15, 35]) {
        eyes6.push(ctr.clone().add(new T.Vector3(Math.sin(yaw * DEG) * Math.cos(el * DEG), Math.sin(el * DEG), Math.cos(yaw * DEG) * Math.cos(el * DEG)).multiplyScalar(4)));
      }
      for (const eye of eyes6) {
        const eyeL = eye.clone().applyMatrix4(ginv);
        for (let ix = 0; ix <= 7; ix++) for (let iy = 0; iy <= 4; iy++) for (let iz = 0; iz <= 9; iz++) {
          const target = toW(BOX.min.x + (BOX.max.x - BOX.min.x) * ix / 7, BOX.min.y + (BOX.max.y - BOX.min.y) * iy / 4, BOX.min.z + (BOX.max.z - BOX.min.z) * iz / 9);
          const dir = target.clone().sub(eye).normalize(), h = castFirst(eye, dir), far = h ? h.distance : 60;
          const dirL = dir.clone().transformDirection(ginv), ray = new T.Ray(eyeL, dirL);
          const enter = ray.intersectBox(runBox, new T.Vector3());
          if (!enter) continue;
          marched++;
          const t0 = enter.distanceTo(eyeL);
          let deepestHere = 0;
          for (let t = t0; t < Math.min(far, t0 + 1.2); t += 0.002) deepestHere = Math.max(deepestHere, runDepth(ray.at(t, new T.Vector3())));
          if (deepestHere > 0.012) { inside++; deepAir = Math.max(deepAir, deepestHere);
            if (insideAt.length < 8) insideAt.push(`gun ${deg}: ${h ? `${h.object.name}@${h.point.clone().applyMatrix4(ginv).toArray().map((v) => v.toFixed(3))}` : 'no hit (daylight)'} ${(deepestHere * 1000).toFixed(0)} mm in`); }
        }
      }
    }
    setPitch(0);
    report.push(`${id}: 6 one box: ${marched} rays through the run's box at gun -10/0/20, ${inside} with air more than 12 mm inside the run (deepest ${(deepAir * 1000).toFixed(0)} mm)`);
    check(marched > 0 && inside === 0, `${id}: 6 ${inside} rays see air inside the box's run over the turret: a slot (${insideAt.join('; ')})`);

    if (POCKET_IDS.includes(id)) {
    // 7 pocket (r3): the mantlet's upper rear is filled to the light box's floor circle, so no eye sees into the pocket
    // between the mantlet and the turret, and the fill rides the turret clear at every pitch
    // the pocket over the box's width, 1 mm inside the light seat's sides (whose own faces are the turret's exterior)
    const POCKET = { min: new T.Vector3(-0.2888, 0.03, 0.20), max: new T.Vector3(0.4018, 0.335, 0.53) };
    const inPocket = (p) => inBox(p, POCKET, 0) && Math.atan2(p.z, p.y) > 44 * DEG;
    const fillVerts = [];
    for (const mesh of gunStock.filter((o) => /^gunMount/.test(o.name))) {
      const pos = mesh.geometry.getAttribute('position'), m = new T.Matrix4().multiplyMatrices(gunInv(), mesh.matrixWorld);
      for (let i = 0; i < pos.count; i++) {
        const v = new T.Vector3().fromBufferAttribute(pos, i).applyMatrix4(m);
        // the fill's own corners (k2X.ts K2_POCKET_FILL): on its sides, on its outline (the floor circle, its floor, wall, ceiling)
        const [fx0, fx1] = id === 'k2b' ? [-0.3157, 0.4314] : [-0.3300, 0.4450];
        if (Math.abs(v.x - fx0) > 1e-4 && Math.abs(v.x - fx1) > 1e-4) continue;
        const onOutline = Math.abs(Math.hypot(v.y, v.z) - 0.461) < 2e-4 || Math.abs(v.y - 0.045) < 2e-4 || Math.abs(v.z - 0.533) < 2e-4 || Math.abs(v.y - 0.318) < 2e-4;
        if (!onOutline || v.y < 0.04 || v.y > 0.33 || v.z < 0.30 || v.z > 0.54 || fillVerts.some((q) => q.distanceToSquared(v) < 1e-8)) continue;
        fillVerts.push(v);
      }
    }
    let fillEntries = 0, fillDeepest = 0, fillAt = '';
    for (let deg = -10; deg <= 20 + 1e-9; deg += 0.25) {
      setPitch(deg);
      for (const v of fillVerts) {
        const d = depthIn(turretStock, v.clone().applyMatrix4(gun.matrixWorld));
        if (d <= 0.0005) continue;
        fillEntries++;
        if (d > fillDeepest) { fillDeepest = d; fillAt = `${v.toArray().map((q) => q.toFixed(3))} at ${deg} deg`; }
      }
    }
    let pocketRays = 0, intoPocket = 0; const pocketAt = [], pocketByPitch = {};
    for (const deg of [-10, 0, 10, 15, 20]) {
      setPitch(deg);
      const ginv = gunInv(), toW = (x, y, z) => new T.Vector3(x, y, z).applyMatrix4(gun.matrixWorld), ctr = toW(0.06, 0.2, 0.38);
      pocketByPitch[deg] = 0;
      for (let yaw = 0; yaw < 360; yaw += 15) for (const el of [-15, 0, 15, 35]) {
        const eye = ctr.clone().add(new T.Vector3(Math.sin(yaw * DEG) * Math.cos(el * DEG), Math.sin(el * DEG), Math.cos(yaw * DEG) * Math.cos(el * DEG)).multiplyScalar(4));
        for (let ix = 0; ix <= 7; ix++) for (let iy = 0; iy <= 4; iy++) for (let iz = 0; iz <= 7; iz++) {
          const target = toW(POCKET.min.x + (POCKET.max.x - POCKET.min.x) * ix / 7, POCKET.min.y + (POCKET.max.y - POCKET.min.y) * iy / 4,
            POCKET.min.z + (POCKET.max.z - POCKET.min.z) * iz / 7);
          const h = castFirst(eye, target.clone().sub(eye).normalize());
          pocketRays++;
          if (!h || (under(h.object, gun) && !under(h.object, recoil))) continue;
          const local = h.point.clone().applyMatrix4(ginv);
          if (!inPocket(local)) continue;
          intoPocket++; pocketByPitch[deg]++;
          if (pocketAt.length < 8) pocketAt.push(`gun ${deg} yaw ${yaw}/${el}: ${h.object.name}@${local.toArray().map((v) => v.toFixed(3))}`);
        }
      }
    }
    setPitch(0);
    report.push(`${id}: 7 pocket: fill vertices ${fillVerts.length}, entries into turret stock over -10..20 ${fillEntries} (deepest `
      + `${fillDeepest.toFixed(4)} m${fillAt ? ` at ${fillAt}` : ''}); ${intoPocket} of ${pocketRays} rays see turret or recoil stock in the pocket `
      + `(${Object.entries(pocketByPitch).map(([d, n]) => `gun ${d}: ${n}`).join(', ')})`);
    check(fillVerts.length > 0 && fillEntries === 0, `${id}: 7 the pocket fill enters the turret's stock at ${fillEntries} vertex-poses, ${fillDeepest.toFixed(4)} m deep (${fillAt})`);
    check(intoPocket <= POCKET_RAYS_MAX, `${id}: 7 ${intoPocket} rays (allowed ${POCKET_RAYS_MAX}) see into the mantlet's pocket (${pocketAt.join('; ')})`);
    }

    // 4 lamp
    setPitch(0);
    const lamps = [];
    root.traverse((o) => { for (const lamp of vehicleNightLightEmittersFor(o)) if (lamp.searchlight && under(o, gun)) lamps.push([o, lamp]); });
    check(lamps.length === 1, `${id}: 4 one searchlight on the light (found ${lamps.length})`);
    if (lamps.length === 1) {
      const [owner, lamp] = lamps[0];
      check(owner.name === 'gunMountGlass', `${id}: 4 the searchlight is the light's glass (${owner.name})`);
      check(!lamp.isActive || lamp.isActive(), `${id}: 4 lit at rest`);
      const cone = lamp.coneRad ?? SEARCHLIGHT_CONE_RAD;
      const clearance = nightRuntime.nightBeamClearanceOf(root);
      check(Boolean(clearance), `${id}: 4 the vehicle registers its CN-7 beam clearance`);
      const radius = CONTROL === 'capsule' ? 0 : clearance?.radius ?? 0;
      const barrel = stock.filter((o) => under(o, root.getObjectByName('rig_recoil')));
      const others = stock.filter((o) => !barrel.includes(o) && o !== owner);
      let lit = 0, outside = 0, otherLit = 0;
      for (const deg of [-10, 0, 20]) {
        setPitch(deg);
        const at = new T.Vector3(...lamp.position).applyMatrix4(owner.matrixWorld);
        const aim = new T.Vector3(...(lamp.direction ?? [0, 0, 1])).transformDirection(owner.matrixWorld);
        const segA = clearance ? clearance.start.clone().applyMatrix4(clearance.gun.matrixWorld) : null;
        const segB = clearance ? clearance.end.clone().applyMatrix4(clearance.gun.matrixWorld) : null;
        const inCone = (w, reach) => { const d = w.clone().sub(at), len = d.length(); return len > 0.05 && len < reach && d.dot(aim) >= len * Math.cos(cone); };
        for (const mesh of barrel) {
          const pos = mesh.geometry.getAttribute('position');
          for (let i = 0; i < pos.count; i++) {
            const w = new T.Vector3().fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld);
            if (!inCone(w, lamp.range ?? 150)) continue;
            lit++;
            if (!segA || new T.Line3(segA, segB).closestPointToPoint(w, true, new T.Vector3()).distanceTo(w) > radius) outside++;
          }
        }
        for (const mesh of others) {
          const pos = mesh.geometry.getAttribute('position');
          for (let i = 0; i < pos.count; i += 1) {
            const w = new T.Vector3().fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld);
            if (inCone(w, 3)) otherLit++;
          }
        }
      }
      setPitch(0);
      const at = new T.Vector3(...lamp.position).applyMatrix4(owner.matrixWorld);
      const aim = new T.Vector3(...(lamp.direction ?? [0, 0, 1])).transformDirection(owner.matrixWorld);
      const lowEdge = aim.clone().applyAxisAngle(new T.Vector3().crossVectors(aim, new T.Vector3(0, 1, 0)).normalize(), -cone);
      const groundM = lowEdge.y < 0 ? at.y / -lowEdge.y * Math.hypot(lowEdge.x, lowEdge.z) : Infinity;
      report.push(`${id}: 4 lamp at gun-local ${at.clone().applyMatrix4(gunInv()).toArray().map((v) => v.toFixed(3))}, cone ${cone}, `
        + `barrel vertices in its cone ${lit} (outside the CN-7 clearance ${outside}), other stock in its cone within 3 m ${otherLit}, `
        + `lower edge on the ground at ${groundM.toFixed(1)} m`);
      check(outside === 0, `${id}: 4 the beam takes in ${outside} barrel vertices outside the beam clearance`);
      check(otherLit === 0, `${id}: 4 the beam takes in ${otherLit} other vertices of its own vehicle within 3 m`);
      check(groundM >= 15 && groundM <= 150, `${id}: 4 the beam's lower edge meets the ground at ${groundM.toFixed(1)} m (15..150)`);
    }
    for (const o of stock) for (const m of [o.material].flat()) m.side = m.userData.k2Side;
  } finally { tank.dispose?.(); }
}

// 5 pool: two K2s at night through the runtime
{
  const scene = new T.Scene(), tanks = [];
  for (const id of ['k2_black_panther', 'k2b']) { await betweenBuilds(); tanks.push(createTank(id, null, OPTIONS)); }
  try {
    tanks[1].root.position.set(6, 0, 0);
    for (const t of tanks) scene.add(t.root);
    scene.updateMatrixWorld(true);
    const budget = { spotLights: 4, pointLights: 1 };
    const runtime = nightRuntime.createNightLightingRuntime(scene, budget);
    runtime.prepare(tanks.map((t, i) => ({ root: t.root, priority: i ? 0 : 1 })), true);
    runtime.update(new T.Vector3(3, 2, 20), true, new T.Vector3(0, 0, -1));
    const lights = []; scene.traverse((o) => { if (o.isLight) lights.push(o); });
    const spots = lights.filter((l) => l.isSpotLight).length, points = lights.filter((l) => l.isPointLight).length;
    report.push(`5 pool: two K2s at night: ${lights.length} scene lights (${spots} spot, ${points} point), shadow casters ${lights.filter((l) => l.castShadow).length}`);
    check(spots === budget.spotLights && points === budget.pointLights, `5 the scene holds the budget's lights only (${spots} spot, ${points} point)`);
    check(lights.every((l) => !l.castShadow), '5 no night light casts a shadow');
    runtime.dispose?.();
  } finally { for (const t of tanks) t.dispose?.(); }
}

console.log(report.join('\n'));
if (failures.length) {
  console.log(`k2LightHousing: FAIL (${failures.length})\n  ${failures.join('\n  ')}`);
  if (!CONTROL && !process.env.COT_K2_LIGHT_ROOT) assert.fail(failures.join('\n'));
  process.exitCode = 1;
} else console.log('k2LightHousing: PASS');
