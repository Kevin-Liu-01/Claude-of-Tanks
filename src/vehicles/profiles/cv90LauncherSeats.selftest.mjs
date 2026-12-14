// 284 (the owner 12-14, of the CV9035 DK: "fix the overlapping textures of gun assembly and turret, and the smoke canisters
// glitching into turret too. do for all variations"). Every CV90 id, read from what it draws:
// - no face of the pitching gun assembly lies on a same-facing turret face at rest (the Mk IV cradle's face sat on the
//   turret's nose cap: 572 cm2 of barrel paint on armour paint);
// - no smoke canister is cut by the turret's armour where the cut shows: along each canister's skin (24 generators from
//   its mouth to its back), every point where the skin passes into or out of the armour shell must lie inside another
//   closed turret part (its base plate, bracket or housing) or within 10 mm of its back end (where a tube stands on a
//   face), and no mouth may lie inside the armour (the Mk IV arrays'
//   mouths sat up to 18 cm inside its lower shell, the -X array's shown only as dark discs in the shoulder roof).
// Canisters are the drawn launch sockets (smokeSocketsFor) with the radius and length of the tube wall drawn round each
// socket's axis. Negative controls on the Mk IV: its cradle face moved onto the nose plane, and its +X array sunk 150 mm
// down its bores (its mouths under its seat, as the -X mouths were under the shoulder roof), both caught.
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createTank } from '../tankFactory.ts';
import { smokeSocketsFor } from '../vehicleAuxiliaryGeometry.ts';
import { censusPart, insideClosed } from '../cnTurretGeometry.test-support.mjs';
import { zFightCensus } from '../coplanarOverlap.test-support.mjs';
import { betweenBuilds } from '../../../tools/build-loop-yield.mjs';

const IDS = ['cv90', 'cv9035dk', 'cv9040c', 'ua_cv9040c', 'cv90_mk4', 'cv90_mk4_concept', 'cv90105_tml'];
const LOW_IDS = new Set(['cv9035dk', 'cv90_mk4']);
const ARMOUR = new Set(['turret', 'turretExternalArmor']);
const MAX_COPLANAR_M2 = 1e-5; // 0.1 cm2 visible
const GENERATORS = 24, STEP_M = .003, SKIN_OUT_M = .0005;
// a crossing within 10 mm of a canister's back end is where it stands on a face (its seat), not a cut through it
const SEAT_M = .010;

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a) => { const l = Math.hypot(...a); return a.map((v) => v / l); };
const insideAny = (parts, p) => parts.some((q) => p[0] >= q.box.min.x && p[0] <= q.box.max.x && p[1] >= q.box.min.y
  && p[1] <= q.box.max.y && p[2] >= q.box.min.z && p[2] <= q.box.max.z && insideClosed(q, p[0], p[1], p[2]));
const label = (p) => `${p.bucket}[${p.box.min.toArray().map((v) => v.toFixed(3))}..${p.box.max.toArray().map((v) => v.toFixed(3))}]`;
/** A census-shaped soup (turret frame) of a scene mesh. */
function soupOf(mesh, toTurret, bucket) {
  const m = new THREE.Matrix4().multiplyMatrices(toTurret, mesh.matrixWorld), pos = mesh.geometry.attributes.position;
  const index = mesh.geometry.index, n = index ? index.count : pos.count, tri = new Float64Array(n * 3), v = new THREE.Vector3();
  const box = new THREE.Box3();
  for (let i = 0; i < n; i++) { v.fromBufferAttribute(pos, index ? index.getX(i) : i).applyMatrix4(m); tri.set([v.x, v.y, v.z], i * 3); box.expandByPoint(v); }
  return { bucket, tri, box };
}

/** The tube wall round a socket: turret triangles lying on one cylinder about the socket's axis (all three corners at one
 *  radius within 1 mm, the face along the axis; the socket's own mesh may hold only the mouth ring); the largest such
 *  radius under 60 mm is the canister's outside, its deepest point behind the mouth the canister's length. */
function canisterOf(soups, mouth, axis) {
  let r = 0, rows = [];
  for (const soup of soups) for (let t = 0; t < soup.tri.length; t += 9) {
    const corners = [0, 1, 2].map((k) => { const d = sub([soup.tri[t + 3 * k], soup.tri[t + 3 * k + 1], soup.tri[t + 3 * k + 2]], mouth), a = dot(d, axis);
      return { a, rad: Math.hypot(...sub(d, axis.map((v) => v * a))) }; });
    if (corners.some((c) => c.a > .002 || c.a < -.6 || c.rad > .06 || c.rad < .015)) continue;
    const rads = corners.map((c) => c.rad);
    if (Math.max(...rads) - Math.min(...rads) > .001) continue;
    const p = [0, 1, 2].map((k) => [soup.tri[t + 3 * k], soup.tri[t + 3 * k + 1], soup.tri[t + 3 * k + 2]]);
    const normal = unit(cross(sub(p[1], p[0]), sub(p[2], p[0])));
    if (!normal.every(Number.isFinite) || Math.abs(dot(normal, axis)) > .3) continue;
    rows.push({ rad: rads[0], depth: -Math.min(...corners.map((c) => c.a)) });
  }
  // a wall is at least 8 triangles on one radius (a tube's has 2 per segment); a stray face at a matching radius is not
  for (const row of rows) if (row.rad > r && rows.filter((q) => Math.abs(q.rad - row.rad) < .001).length >= 8) r = row.rad;
  const len = Math.max(0, ...rows.filter((row) => Math.abs(row.rad - r) < .001).map((row) => row.depth));
  return { mouth, axis, r, len };
}

/** The visible armour crossings along one canister's skin and whether its mouth lies in the armour. */
function canisterCrossings(c, armour, hiders) {
  const e1 = unit(cross(c.axis, Math.abs(c.axis[1]) < .9 ? [0, 1, 0] : [1, 0, 0])), e2 = cross(c.axis, e1), rr = c.r + SKIN_OUT_M;
  const visible = [];
  for (let g = 0; g < GENERATORS; g++) {
    const th = g / GENERATORS * 2 * Math.PI, off = [0, 1, 2].map((k) => rr * (Math.cos(th) * e1[k] + Math.sin(th) * e2[k]));
    let was = null, prev = null;
    for (let s = 0; s <= c.len + 1e-9; s += STEP_M) {
      const p = [0, 1, 2].map((k) => c.mouth[k] - c.axis[k] * s + off[k]), now = insideAny(armour, p);
      if (was !== null && now !== was && s < c.len - SEAT_M) {
        const mid = p.map((v, k) => (v + prev[k]) / 2);
        if (!insideAny(hiders, mid)) visible.push({ s, at: mid });
      }
      was = now; prev = p;
    }
  }
  return { visible, buried: insideAny(armour, c.mouth) };
}

/** One build's census: gun/turret coplanar overlap and every canister's visible armour crossings. */
function censusOf(id, quality) {
  const parts = [];
  const tank = createTank(id, null, { proceduralOnly: true, quality, geometryReceipt: true, camoSeed: 4242,
    finalPartCensus(bucket, g) { parts.push(censusPart(bucket, g)); } });
  try {
    tank.root.updateMatrixWorld(true);
    const turretG = tank.root.getObjectByName('rig_turret'), gunG = tank.root.getObjectByName('rig_gun');
    const toTurret = new THREE.Matrix4().copy(turretG.matrixWorld).invert();
    const turret = parts.filter((p) => p.bucket.startsWith('turret'));
    const gun = parts.filter((p) => p.bucket.startsWith('gun')).map((p) => {
      const tri = Float64Array.from(p.tri);
      for (let i = 0; i < tri.length; i += 3) { tri[i] += gunG.position.x; tri[i + 1] += gunG.position.y; tri[i + 2] += gunG.position.z; }
      return { ...p, tri, box: p.box.clone().translate(gunG.position), gun: true };
    });
    const soups = [], fittings = [], mouths = [];
    tank.root.traverse((o) => {
      if (!o.isMesh || o.isInstancedMesh || /procShadow/.test(o.name)) return;
      let fitting = false, onTurret = false;
      for (let q = o; q && q !== tank.root; q = q.parent) { if (q.userData?.fittingRoot) fitting = true; if (q === turretG) onTurret = true; }
      if (!onTurret || o.parent === gunG || o.parent?.parent === gunG) return;
      const soup = soupOf(o, toTurret, fitting ? `fitting:${o.name}` : o.name);
      soups.push(soup); if (fitting) fittings.push(soup);
      const m = new THREE.Matrix4().multiplyMatrices(toTurret, o.matrixWorld);
      for (const socket of smokeSocketsFor(o)) mouths.push({ mouth: new THREE.Vector3(...socket.position).applyMatrix4(m).toArray(),
        axis: unit(new THREE.Vector3(...socket.direction).transformDirection(m).toArray()) });
    });
    const sockets = mouths.map(({ mouth, axis }) => canisterOf(soups, mouth, axis));
    return { parts, turret, gun, sockets, fittings };
  } finally {
    tank.dispose();
  }
}

/** A tube's own drawn parts (open shells, rings, discs) are not hiders: every corner lies on its canister. */
function coaxial(p, canisters) {
  return canisters.some((c) => {
    for (let i = 0; i < p.tri.length; i += 3) {
      const d = sub([p.tri[i], p.tri[i + 1], p.tri[i + 2]], c.mouth), a = dot(d, c.axis);
      if (a > .005 || a < -c.len - .01 || Math.hypot(...sub(d, c.axis.map((v) => v * a))) > c.r + .004) return false;
    }
    return true;
  });
}

function judge({ turret, gun, sockets, fittings }) {
  const armour = turret.filter((p) => ARMOUR.has(p.bucket));
  const hiders = [...turret.filter((p) => !ARMOUR.has(p.bucket) && !/Glass$|OpenLattice$/.test(p.bucket) && !coaxial(p, sockets)), ...fittings];
  const zf = zFightCensus([...turret, ...gun], { involve: (p) => Boolean(p.gun), minArea: MAX_COPLANAR_M2 })
    .filter((z) => Boolean(z.A.gun) !== Boolean(z.B.gun));
  const rows = sockets.map((c) => ({ c, ...canisterCrossings(c, armour, hiders) }));
  return { zf, rows };
}
const fmt = (v) => v.map((x) => x.toFixed(3)).join(',');

let failures = [];
// CV90_SEATS_IDS=<ids> limits a local run (the receipt runs all seven)
for (const id of (process.env.CV90_SEATS_IDS ?? IDS.join(',')).split(',')) for (const quality of LOW_IDS.has(id) ? ['high', 'low'] : ['high']) {
  await betweenBuilds();
  const census = censusOf(id, quality), { zf, rows } = judge(census), at = `${id}/${quality}`;
  assert.ok(census.sockets.length > 0, `${at}: smoke launchers drawn`);
  for (const row of rows) assert.ok(row.c.r > .02 && row.c.len > .1, `${at}: canister at ${fmt(row.c.mouth)} measured r ${row.c.r} len ${row.c.len}`);
  const shown = zf.map((z) => `${(z.visible * 1e4).toFixed(1)} cm2 ${label(z.A)} | ${label(z.B)}`);
  const cut = rows.filter((row) => row.visible.length || row.buried)
    .map((row) => `mouth ${fmt(row.c.mouth)}${row.buried ? ' BURIED' : ''}: ${row.visible.length} visible crossings from ${(Math.min(...row.visible.map((v) => v.s), Infinity) * 1000).toFixed(0)} mm behind the mouth`);
  const msg = [...shown.map((s) => `COPLANAR ${s}`), ...cut.map((s) => `CUT ${s}`)];
  if (msg.length) { failures.push(`${at}:\n  ${msg.join('\n  ')}`); if (process.env.CV90_SEATS_VERBOSE) console.log(`  ${msg.join('\n  ')}`); }
  // CV90_SEATS_VERBOSE also prints where each cut canister's crossings are (turret frame, mm behind the mouth)
  if (process.env.CV90_SEATS_VERBOSE) for (const row of rows) if (row.visible.length) console.log(`    ${fmt(row.c.mouth)} len ${(row.c.len * 1000).toFixed(0)}: `
    + row.visible.map((v) => `${(v.s * 1000).toFixed(0)}@${fmt(v.at)}`).join(' '));
  console.log(`${at}: ${rows.length} canisters (r ${[...new Set(rows.map((r) => (r.c.r * 1000).toFixed(0)))].join('/')} mm), `
    + `${cut.length} cut by the turret, gun/turret coplanar ${zf.length ? shown.join('; ') : 'none'}${msg.length ? ' FAIL' : ' PASS'}`);

  // negative controls on the Mk IV's own build: the cradle face on the nose plane, the +X array moved into armour
  if (id === 'cv90_mk4' && quality === 'high') {
    // the cradle moved so its front face stands on the turret's nose plane (the turret shell's foremost face)
    const cradle = census.gun.find((p) => p.bucket === 'gunMount');
    const nose = Math.max(...census.turret.filter((p) => p.bucket === 'turret').map((p) => p.box.max.z)), dz = nose - cradle.box.max.z;
    assert.ok(dz < 1e-6 && dz > -.05, `negative control: the cradle's front face ${(-dz * 1000).toFixed(0)} mm proud of the nose`);
    const back = { ...cradle, tri: Float64Array.from(cradle.tri), box: cradle.box.clone().translate(new THREE.Vector3(0, 0, dz)), gun: true };
    for (let i = 2; i < back.tri.length; i += 3) back.tri[i] += dz;
    const z = zFightCensus([...census.turret, back], { involve: (p) => p === back, minArea: MAX_COPLANAR_M2 }).reduce((s, q) => s + q.visible, 0);
    assert.ok(z > .04, `negative control: the cradle face on the nose plane shows ${(z * 1e4).toFixed(1)} cm2 on the nose cap`);
    const sunk = census.sockets.filter((c) => c.mouth[0] > 0).map((c) => ({ ...c, mouth: c.mouth.map((v, k) => v - c.axis[k] * .15) }));
    const moved = judge({ ...census, sockets: sunk }).rows.filter((row) => row.visible.length || row.buried).length;
    assert.equal(moved, sunk.length, `negative control: the +X array sunk 150 mm has ${moved}/${sunk.length} canisters cut`);
    console.log(`negative controls cv90_mk4: cradle face on the nose plane ${(z * 1e4).toFixed(1)} cm2 coplanar; +X array sunk 150 mm `
      + `${moved}/${sunk.length} canisters cut PASS`);
  }
}
assert.deepEqual(failures, [], `CV90 gun assemblies and smoke canisters clear of the turret:\n${failures.join('\n')}`);
console.log(`cv90LauncherSeats: ${IDS.length} CV90 ids, gun assemblies off the turret faces and every canister seated PASS`);
