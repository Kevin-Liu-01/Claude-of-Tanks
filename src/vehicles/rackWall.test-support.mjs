// rackWall.test-support.mjs — which side of a stowage rack its cage wall stands on, read from what is drawn (lane
// stowage-kits-286; Kevin 12-14 on the TTD's basket: "the actual basket is facing the wrong way, like the caged part is
// facing the tank so all the stuff in there could theoretically esily fall out"). A rack hangs from its plate by a low
// mount face (bolt pads, brackets, the arms' feet) and stands its tall wall (posts, mesh, slats, rails) on the far side,
// so a load leans on the wall; turned the wrong way, the wall leans on the turret and the load faces open air.
//
// The reading: the rack's drawn vertices in the upper 45 % of its cage (floor to rails), within a quarter of its depth of
// each depth face (the depth axis is its shorter footprint axis). The face with more is the wall. The wall is right when
// it is the face farther from the frame's vertical axis (the turret's, for a turret rack; the hull root's, for a hull
// rack), its mount face the nearer.
import * as THREE from 'three';

/** A rack's frame owner (the turret rig or the hull root) and the inverse of its unscaled world matrix. */
export function rackFrame(root, frame) {
  root.updateMatrixWorld(true);
  const owner = frame === 'turret' ? root.getObjectByName('rig_turret') : root;
  const inverse = new THREE.Matrix4().copy(owner.matrixWorld)
    .scale(new THREE.Vector3(1 / owner.scale.x, 1 / owner.scale.y, 1 / owner.scale.z)).invert();
  return { owner, inverse };
}

/** The vertices of the meshes under `from` that `pick` keeps, in the frame `inverse` maps to. */
export function frameVertices(from, inverse, pick = () => true) {
  const out = [], v = new THREE.Vector3(), m = new THREE.Matrix4();
  from.updateMatrixWorld(true);
  from.traverse((o) => {
    if (!o.isMesh || !o.geometry?.attributes?.position || !pick(o)) return;
    m.multiplyMatrices(inverse, o.matrixWorld);
    const pos = o.geometry.attributes.position;
    for (let i = 0; i < pos.count; i++) out.push(v.fromBufferAttribute(pos, i).applyMatrix4(m).toArray());
  });
  return out;
}

/**
 * The wall of a rack `r` (x0..x1, z0..z1, floor, edge: frame-local) read from `points`: `faces` the depth faces (low,
 * high), `counts` the upper-cage vertices near each, `wall` the index of the wall face (-1 when neither has more),
 * `outer` the index of the face farther from the frame's axis, `ok` when they are the same face.
 */
export function rackWallSide(points, r) {
  const alongX = Math.abs(r.x1 - r.x0) >= Math.abs(r.z1 - r.z0);
  const d = alongX ? 2 : 0, w = alongX ? 0 : 2;
  const a0 = Math.min(alongX ? r.z0 : r.x0, alongX ? r.z1 : r.x1), a1 = Math.max(alongX ? r.z0 : r.x0, alongX ? r.z1 : r.x1);
  const w0 = Math.min(alongX ? r.x0 : r.z0, alongX ? r.x1 : r.z1), w1 = Math.max(alongX ? r.x0 : r.z0, alongX ? r.x1 : r.z1);
  const yLo = r.floor + 0.55 * (r.edge - r.floor), yHi = r.edge + 0.04, band = Math.max(0.05, (a1 - a0) * 0.25);
  const counts = [0, 0];
  for (const p of points) {
    if (p[1] < yLo || p[1] > yHi || p[w] < w0 - 0.01 || p[w] > w1 + 0.01) continue;
    if (p[d] >= a0 - 0.01 && p[d] <= a0 + band) counts[0]++;
    else if (p[d] <= a1 + 0.01 && p[d] >= a1 - band) counts[1]++;
  }
  const outer = Math.abs(a0) > Math.abs(a1) ? 0 : 1;
  const wall = counts[0] === counts[1] ? -1 : counts[0] > counts[1] ? 0 : 1;
  return { axis: alongX ? 'z' : 'x', faces: [a0, a1], counts, wall, outer, ok: wall === outer };
}

/** Every KIT.fittings.stowageRack a built tank carries, with its own drawn vertices in its frame and its envelope. */
export function fittingRacks(root) {
  root.updateMatrixWorld(true);
  const turret = root.getObjectByName('rig_turret');
  const out = [];
  root.traverse((f) => {
    if (f.userData?.fitting !== 'stowageRack' || !f.userData.rackEnvelope) return;
    let onTurret = false;
    for (let p = f; p && p !== root; p = p.parent) if (p === turret) onTurret = true;
    const frame = onTurret ? 'turret' : 'hull';
    const points = frameVertices(f, rackFrame(root, frame).inverse);
    if (!points.length) return;
    const b = new THREE.Box3().setFromPoints(points.map((p) => new THREE.Vector3(...p)));
    out.push({ frame, points, rack: { x0: b.min.x, x1: b.max.x, z0: b.min.z, z1: b.max.z, floor: b.min.y,
      edge: b.min.y + f.userData.rackEnvelope.heightM } });
  });
  return out;
}

/**
 * A roof-U rack's reading (stowageRacks.ts StowageRack.kind, Main 12-14: an open-front rail standing on a turret's roof
 * hangs from no plate, so the wall rule does not apply to it). Down-rays over the rack, in its frame, through the frame
 * owner's drawn meshes (`pick` keeps them; decor never): `onRoof` the share of the rays inside the footprint whose first
 * hit is the frame's own shell (a mesh named `shell`) within 2 cm of the rack's floor, the floor being that roof and not a
 * basket hung off it; `outerRail` / `innerRail` the share of the stations along the outer / inner depth face (its middle
 * 80 %) where a ray within 2 cm of the face meets something in the cage's upper 45 % (a rail). A roof-U stands on its roof
 * (onRoof >= 0.9) with its rail along the outer face (>= 0.8) and none along the inner one (<= 0.1).
 */
export function roofUReading(owner, inverse, r, pick, shell) {
  const out = railReading(owner, inverse, r, pick, shell);
  return { ...out, ok: out.onRoof >= 0.9 && out.outerRail >= 0.8 && out.innerRail <= 0.1 };
}

/**
 * A shelf rack's reading (stowageRacks.ts StowageRack.kind 'shelf', 286): a plate hung off the hull's stern on hanger
 * rods with one rail along its outer edge (rearFieldStowage.ts, the Bulat-M's). Its rail is one long beam whose vertices
 * stand only at its ends, beyond the rack's width, so a vertex count reads its outer face bare (0:42); read instead by
 * the roof-U's down-rays: the rail along its outer face (>= 0.8) and along its inner face only the hanger rods' feet
 * (<= 0.25). `flip` reads it turned round, its faces swapped (the control).
 */
export function shelfReading(owner, inverse, r, pick, flip = false) {
  const { outerRail, innerRail } = railReading(owner, inverse, r, pick, () => false);
  const [outer, inner] = flip ? [innerRail, outerRail] : [outerRail, innerRail];
  return { outerRail: outer, innerRail: inner, ok: outer >= 0.8 && inner <= 0.25 };
}

function railReading(owner, inverse, r, pick, shell) {
  const meshes = frameMeshes(owner, inverse, pick);
  const rc = new THREE.Raycaster(), down = new THREE.Vector3(0, -1, 0);
  const first = (x, z) => { rc.set(new THREE.Vector3(x, r.edge + 2, z), down); return rc.intersectObjects(meshes, false)[0] ?? null; };
  const alongX = Math.abs(r.x1 - r.x0) >= Math.abs(r.z1 - r.z0);
  const [w0, w1] = alongX ? [Math.min(r.x0, r.x1), Math.max(r.x0, r.x1)] : [Math.min(r.z0, r.z1), Math.max(r.z0, r.z1)];
  const [a0, a1] = alongX ? [Math.min(r.z0, r.z1), Math.max(r.z0, r.z1)] : [Math.min(r.x0, r.x1), Math.max(r.x0, r.x1)];
  const xz = (w, a) => (alongX ? [w, a] : [a, w]);
  let roof = 0, n = 0;
  for (let w = w0 + 0.03; w <= w1 - 0.03; w += 0.04) for (let a = a0 + 0.03; a <= a1 - 0.03; a += 0.04) {
    const h = first(...xz(w, a)); n++;
    if (h && shell(h.object) && Math.abs(h.point.y - r.floor) <= 0.02) roof++;
  }
  const yLo = r.floor + 0.55 * (r.edge - r.floor), yHi = r.edge + 0.04;
  const rail = (face) => {
    let hit = 0, k = 0;
    for (let w = w0 + 0.1 * (w1 - w0); w <= w1 - 0.1 * (w1 - w0) + 1e-9; w += 0.04) {
      k++;
      for (let d = -0.02; d <= 0.02 + 1e-9; d += 0.005) {
        rc.set(new THREE.Vector3(...[xz(w, face + d)].map(([x, z]) => [x, yHi + 0.5, z])[0]), down);
        if (rc.intersectObjects(meshes, false).some((h) => h.point.y >= yLo && h.point.y <= yHi)) { hit++; break; }
      }
    }
    return k ? hit / k : 0;
  };
  const outerFace = Math.abs(a0) > Math.abs(a1) ? a0 : a1, innerFace = outerFace === a0 ? a1 : a0;
  const out = { onRoof: n ? roof / n : 0, outerRail: rail(outerFace), innerRail: rail(innerFace) };
  for (const mesh of meshes) mesh.geometry.dispose();
  return out;
}

/**
 * A ring rack's reading (stowageRacks.ts StowageRack.kind 'ring', 286): a basket walled on both its depth faces, an arc
 * round its turret's rear with posts and straps along the inner arc as well as the outer (the T-80UK's,
 * t80ukCommandFit.ts rearBasket), so its load leans on a wall either way and no face is open. Its envelope is the
 * rectangle inside the arc, and a vertex count across it reads the inner arc along the whole front band but the outer
 * arc only at its corners; read instead by radius from the frame's axis: the inner face at the rectangle's nearer depth
 * face, the outer at its far corners, each band a quarter of that depth. `counts` the upper-cage vertices in each band;
 * a ring is walled both ways when the thinner face holds at least half the thicker's.
 */
export function ringWallReading(points, r) {
  const a0 = Math.min(Math.abs(r.z0), Math.abs(r.z1));
  const a1 = Math.hypot(Math.max(Math.abs(r.x0), Math.abs(r.x1)), Math.max(Math.abs(r.z0), Math.abs(r.z1)));
  const yLo = r.floor + 0.55 * (r.edge - r.floor), yHi = r.edge + 0.04, band = Math.max(0.05, (a1 - a0) * 0.25);
  const counts = [0, 0];
  for (const p of points) {
    if (p[1] < yLo || p[1] > yHi || p[0] < Math.min(r.x0, r.x1) - 0.01 || p[0] > Math.max(r.x0, r.x1) + 0.01) continue;
    const d = Math.hypot(p[0], p[2]);
    if (d >= a0 - 0.01 && d <= a0 + band) counts[0]++;
    else if (d <= a1 + 0.01 && d >= a1 - band) counts[1]++;
  }
  const share = Math.max(...counts) ? Math.min(...counts) / Math.max(...counts) : 0;
  return { radii: [a0, a1], counts, share, ok: share >= 0.5 };
}

/** The meshes under `owner` that `pick` keeps, as frame-local copies (`inverse`) a raycaster reads; dispose after. */
function frameMeshes(owner, inverse, pick) {
  const meshes = [], m = new THREE.Matrix4();
  owner.updateMatrixWorld(true);
  owner.traverse((o) => {
    if (!o.isMesh || !o.geometry?.attributes?.position || !pick(o)) return;
    const g = o.geometry.clone().applyMatrix4(m.multiplyMatrices(inverse, o.matrixWorld));
    const mesh = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
    mesh.name = o.name; mesh.updateMatrixWorld(true); meshes.push(mesh);
  });
  return meshes;
}

/**
 * Where a rack's drawn frame ends on each of its outboard faces (286, Main 12-15: "a published rack derived from a rule,
 * never checked against what's drawn"; M1A1_BUSTLE_RACK published its inner faces at x +-1.355 over a basket whose posts
 * stand at +-1.05). The outboard faces are its two width faces and the depth face farther from its frame's axis (the
 * nearer stands against its plate). Down-rays through the frame owner's meshes that `pick` keeps (the rack's frame, not
 * its load or the shell): scanning out from the rack's centre 1 cm at a time, a station is the rack's while one of its
 * rays (2 cm apart across the rack) meets something between the floor less 5 cm and the rails plus 15 cm; the scan stops
 * after 6 cm of stations meeting nothing, `reach` the last station met. `out` is how far the published face stands past
 * it (outward positive). A face lies on its drawn posts (`ok`) when it stands no more than `tol` outside the reach and no
 * more than a post (`post`) plus `tol` inside it. The scan also stops where it enters one of `others` (the frame's other
 * racks: the M1A1 AIM SA's bustle rack backs onto its rear tray, one drawn frame).
 */
export function drawnRackReach(owner, inverse, r, pick, others = [], tol = 0.03, post = 0.05) {
  const meshes = frameMeshes(owner, inverse, pick);
  const rc = new THREE.Raycaster(), down = new THREE.Vector3(0, -1, 0);
  const yLo = r.floor - 0.05, yHi = r.edge + 0.15;
  const alongX = Math.abs(r.x1 - r.x0) >= Math.abs(r.z1 - r.z0);
  const lo = (a, b) => Math.min(a, b), hi = (a, b) => Math.max(a, b);
  const [w0, w1] = alongX ? [lo(r.x0, r.x1), hi(r.x0, r.x1)] : [lo(r.z0, r.z1), hi(r.z0, r.z1)];
  const [a0, a1] = alongX ? [lo(r.z0, r.z1), hi(r.z0, r.z1)] : [lo(r.x0, r.x1), hi(r.x0, r.x1)];
  const xz = (w, a) => (alongX ? [w, a] : [a, w]);
  const met = (x, z) => {
    rc.set(new THREE.Vector3(x, yHi + 2, z), down);
    return rc.intersectObjects(meshes, false).some((h) => h.point.y >= yLo && h.point.y <= yHi);
  };
  // scan along the width axis (side faces) or the depth axis (the outer face) from the centre in direction `sign`
  const scan = (width, sign) => {
    const [s0, s1, c0, c1] = width ? [w0, w1, a0, a1] : [a0, a1, w0, w1];
    const face = sign > 0 ? s1 : s0, centre = (s0 + s1) / 2;
    let reach = null, gap = 0;
    const mid = (c0 + c1) / 2;
    for (let s = centre; sign * (s - face) <= 0.6; s += sign * 0.01) {
      const [x, z] = width ? xz(s, mid) : xz(mid, s);
      if (sign * (s - face) > 0 && others.some((o) => x > Math.min(o.x0, o.x1) && x < Math.max(o.x0, o.x1) && z > Math.min(o.z0, o.z1) && z < Math.max(o.z0, o.z1))) break;
      let hit = false;
      for (let c = c0 + 0.01; c <= c1 - 0.01 + 1e-9 && !hit; c += 0.02) hit = width ? met(...xz(s, c)) : met(...xz(c, s));
      if (hit) { reach = s; gap = 0; } else if ((gap += 0.01) > 0.06 + 1e-9) break;
    }
    const out = reach === null ? null : sign * (face - reach);
    return { face, reach, out, ok: out !== null && out <= tol + 1e-9 && out >= -(post + tol) - 1e-9 };
  };
  const outer = Math.abs(a0) > Math.abs(a1) ? -1 : 1;
  const faces = { [alongX ? 'x0' : 'z0']: scan(true, -1), [alongX ? 'x1' : 'z1']: scan(true, 1),
    [`${alongX ? 'z' : 'x'}${outer < 0 ? 0 : 1}`]: scan(false, outer) };
  for (const mesh of meshes) mesh.geometry.dispose();
  return { faces, ok: Object.values(faces).every((f) => f.ok) };
}
