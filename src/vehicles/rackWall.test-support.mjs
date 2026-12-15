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
