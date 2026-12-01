// Ray visibility of gun-assembly parts from the census cameras (gun-collar-fleet-280, Main 2026-11-30: "judge what's
// drawn"; R2 reads visible faces only). The cameras: the gallery's fit distance (galleryFitDistance, fov 34, a 1.6
// viewport) round the tank's bounds centre, every 15 degrees of azimuth at elevations 0/15/30/50/75 degrees, with
// the gun at pitch -5, 0 and +10. A part is seen from a camera when a sample point on one of its faces turned toward
// that camera (centroid and three inner points of each triangle, lifted 0.3 mm off the face) has nothing between it
// and the camera: an exact ray test (Moller-Trumbore) against every other colour-writing, visible, LOD-0 triangle of
// the tank, instanced meshes included. Glass under half opacity does not hide. Screen-space binning only narrows
// which triangles each ray is tested against; it never decides visibility.
import * as THREE from 'three';
import { galleryFitDistance } from '../src/gallery/cameraFit.ts';

const DEG = Math.PI / 180;
export const VISIBILITY_PITCHES_DEG = [-5, 0, 10];
const AZ_STEP_DEG = 15, ELEVATIONS_DEG = [0, 15, 30, 50, 75], FOV_DEG = 34, ASPECT = 1.6, LIFT_M = 0.0003, GRID = 24;

function shown(o) { for (let p = o; p; p = p.parent) if (!p.visible) return false; return true; }
function hides(o) {
  const ms = Array.isArray(o.material) ? o.material : [o.material];
  return ms.some((m) => m && m.visible !== false && m.colorWrite !== false && !(m.transparent && (m.opacity ?? 1) < 0.5));
}

/** Every hiding triangle of the tank in world space: flat xyz (9 per triangle) and its owner key `${uuid}:${t}`. */
function worldTriangles(root) {
  const xyz = [], keys = [], p = new THREE.Vector3(), m = new THREE.Matrix4(), im = new THREE.Matrix4();
  root.traverse((o) => {
    if (!o.isMesh || !o.geometry?.getAttribute('position') || /shadow/i.test(o.name || '') || !shown(o) || !hides(o)) return;
    const pos = o.geometry.getAttribute('position'), index = o.geometry.index, n = index ? index.count / 3 : pos.count / 3;
    const copies = o.isInstancedMesh ? o.count : 1;
    for (let c = 0; c < copies; c++) {
      if (o.isInstancedMesh) { o.getMatrixAt(c, im); m.multiplyMatrices(o.matrixWorld, im); } else m.copy(o.matrixWorld);
      for (let t = 0; t < n; t++) {
        for (let e = 0; e < 3; e++) {
          const i = index ? index.getX(3 * t + e) : 3 * t + e;
          p.fromBufferAttribute(pos, i).applyMatrix4(m); xyz.push(p.x, p.y, p.z);
        }
        keys.push(o.isInstancedMesh ? null : `${o.uuid}:${t}`);
      }
    }
  });
  return { xyz: Float64Array.from(xyz), keys };
}

/** A part's sample points (world) with their face normals, from its mesh and triangle-index list. */
function samplesOf(obj, triIndices) {
  const pos = obj.geometry.getAttribute('position'), index = obj.geometry.index, out = [];
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), n = new THREE.Vector3(), q = new THREE.Vector3();
  const at = (t, e, v) => v.fromBufferAttribute(pos, index ? index.getX(3 * t + e) : 3 * t + e).applyMatrix4(obj.matrixWorld);
  const W = [[1 / 3, 1 / 3, 1 / 3], [.6, .2, .2], [.2, .6, .2], [.2, .2, .6]];
  for (const t of triIndices) {
    at(t, 0, a); at(t, 1, b); at(t, 2, c);
    n.subVectors(b, a).cross(q.subVectors(c, a));
    if (n.lengthSq() < 1e-16) continue;
    n.normalize();
    for (const [wa, wb, wc] of W) out.push({ p: new THREE.Vector3().addScaledVector(a, wa).addScaledVector(b, wb).addScaledVector(c, wc).addScaledVector(n, LIFT_M), n: n.clone() });
  }
  return out;
}

/** Is the segment C->P (exclusive of its ends) blocked by triangle k? */
function blocks(xyz, k, C, D) {
  const o = 9 * k, e1x = xyz[o + 3] - xyz[o], e1y = xyz[o + 4] - xyz[o + 1], e1z = xyz[o + 5] - xyz[o + 2];
  const e2x = xyz[o + 6] - xyz[o], e2y = xyz[o + 7] - xyz[o + 1], e2z = xyz[o + 8] - xyz[o + 2];
  const px = D.y * e2z - D.z * e2y, py = D.z * e2x - D.x * e2z, pz = D.x * e2y - D.y * e2x;
  const det = e1x * px + e1y * py + e1z * pz;
  if (Math.abs(det) < 1e-14) return false;
  const inv = 1 / det, tx = C.x - xyz[o], ty = C.y - xyz[o + 1], tz = C.z - xyz[o + 2];
  const u = (tx * px + ty * py + tz * pz) * inv;
  if (u < 0 || u > 1) return false;
  const qx = ty * e1z - tz * e1y, qy = tz * e1x - tx * e1z, qz = tx * e1y - ty * e1x;
  const v = (D.x * qx + D.y * qy + D.z * qz) * inv;
  if (v < 0 || u + v > 1) return false;
  const t = (e2x * qx + e2y * qy + e2z * qz) * inv;
  return t > 1e-9 && t < 1 - 1e-9;   // D spans C->P exactly, so t in (0, 1) is between them
}

/**
 * Visibility of parts ([{ obj, tris: triangle indices into obj's geometry }]) under rig_gun at the census pitches.
 * Returns one entry per part: { visible, pitches: { [deg]: { cameras, bestFraction } } } (cameras that see any sample;
 * the largest share of camera-facing samples one camera sees).
 */
export function partVisibility(root, gun, parts) {
  const rest = gun.rotation.x;
  root.updateMatrixWorld(true);
  const box = new THREE.Box3();
  { const w = worldTriangles(root); for (let i = 0; i < w.xyz.length; i += 3) box.expandByPoint(new THREE.Vector3(w.xyz[i], w.xyz[i + 1], w.xyz[i + 2])); }
  const target = box.getCenter(new THREE.Vector3()), up = new THREE.Vector3(0, 1, 0), cams = [];
  for (const el of ELEVATIONS_DEG) for (let az = 0; az < 360; az += AZ_STEP_DEG) {
    const out = new THREE.Vector3(Math.sin(az * DEG) * Math.cos(el * DEG), Math.sin(el * DEG), Math.cos(az * DEG) * Math.cos(el * DEG));
    cams.push(target.clone().addScaledVector(out, galleryFitDistance(box, target, out, up, FOV_DEG, ASPECT)));
  }
  const result = parts.map(() => ({ visible: false, pitches: {} }));
  const D = new THREE.Vector3(), f = new THREE.Vector3(), r = new THREE.Vector3(), u = new THREE.Vector3(), d = new THREE.Vector3();
  for (const pitch of VISIBILITY_PITCHES_DEG) {
    gun.rotation.x = rest - pitch * DEG;
    root.updateMatrixWorld(true);
    const { xyz, keys } = worldTriangles(root), nTri = keys.length;
    const own = parts.map((pt) => new Set(pt.tris.map((t) => `${pt.obj.uuid}:${t}`)));
    const samples = parts.map((pt) => samplesOf(pt.obj, pt.tris));
    const ownerOf = new Int32Array(nTri).fill(-1);
    for (let k = 0; k < nTri; k++) if (keys[k]) for (let j = 0; j < parts.length; j++) if (own[j].has(keys[k])) ownerOf[k] = j;
    const sx = new Float64Array(nTri * 3), sy = new Float64Array(nTri * 3), sz = new Float64Array(nTri * 3);
    const tally = parts.map(() => ({ cameras: 0, bestFraction: 0 }));
    for (const C of cams) {
      f.subVectors(target, C).normalize(); r.crossVectors(f, up).normalize(); u.crossVectors(r, f);
      for (let i = 0; i < nTri * 3; i++) {
        d.set(xyz[3 * i] - C.x, xyz[3 * i + 1] - C.y, xyz[3 * i + 2] - C.z);
        const z = d.dot(f); sz[i] = z; sx[i] = d.dot(r) / Math.max(z, 1e-6); sy[i] = d.dot(u) / Math.max(z, 1e-6);
      }
      for (let j = 0; j < parts.length; j++) {
        const facing = samples[j].filter((s) => d.subVectors(C, s.p).dot(s.n) > 0);
        if (!facing.length) continue;
        const proj = facing.map((s) => { d.subVectors(s.p, C); const z = d.dot(f); return [d.dot(r) / z, d.dot(u) / z, z]; });
        let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity, zMax = 0;
        for (const [x, y, z] of proj) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); zMax = Math.max(zMax, z); }
        const pad = 1e-6, cw = Math.max((x1 - x0) / GRID, pad), ch = Math.max((y1 - y0) / GRID, pad);
        const cells = Array.from({ length: GRID * GRID }, () => []);
        for (let k = 0; k < nTri; k++) {
          if (ownerOf[k] === j) continue;
          const a = 3 * k;
          if (sz[a] <= 1e-3 && sz[a + 1] <= 1e-3 && sz[a + 2] <= 1e-3) continue;
          if (Math.min(sz[a], sz[a + 1], sz[a + 2]) > zMax) continue;
          if (sz[a] <= 1e-3 || sz[a + 1] <= 1e-3 || sz[a + 2] <= 1e-3) { for (const cell of cells) cell.push(k); continue; }
          const tx0 = Math.min(sx[a], sx[a + 1], sx[a + 2]), tx1 = Math.max(sx[a], sx[a + 1], sx[a + 2]);
          const ty0 = Math.min(sy[a], sy[a + 1], sy[a + 2]), ty1 = Math.max(sy[a], sy[a + 1], sy[a + 2]);
          if (tx1 < x0 - pad || tx0 > x1 + pad || ty1 < y0 - pad || ty0 > y1 + pad) continue;
          const i0 = Math.max(0, Math.floor((tx0 - x0) / cw)), i1 = Math.min(GRID - 1, Math.floor((tx1 - x0) / cw));
          const k0 = Math.max(0, Math.floor((ty0 - y0) / ch)), k1 = Math.min(GRID - 1, Math.floor((ty1 - y0) / ch));
          for (let gy = k0; gy <= k1; gy++) for (let gx = i0; gx <= i1; gx++) cells[gy * GRID + gx].push(k);
        }
        let seen = 0;
        facing.forEach((s, i) => {
          const [x, y] = proj[i], cell = cells[Math.min(GRID - 1, Math.max(0, Math.floor((y - y0) / ch))) * GRID + Math.min(GRID - 1, Math.max(0, Math.floor((x - x0) / cw)))];
          D.subVectors(s.p, C);
          if (!cell.some((k) => blocks(xyz, k, C, D))) seen++;
        });
        if (seen) { tally[j].cameras++; tally[j].bestFraction = Math.max(tally[j].bestFraction, seen / facing.length); }
      }
    }
    tally.forEach((t, j) => { result[j].pitches[pitch] = { cameras: t.cameras, bestFraction: +t.bestFraction.toFixed(3) }; if (t.cameras) result[j].visible = true; });
  }
  gun.rotation.x = rest;
  root.updateMatrixWorld(true);
  return result;
}
