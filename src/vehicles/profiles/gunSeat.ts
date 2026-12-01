// The concentric gun seat (r280 r2; the owner, 2026-11-30, on the K2 and the K2B light: "the k2 boxes should be one
// connected box"). Stock that rides an elevating gun clears the turret round it only if, wherever the gun's stock passes
// over turret stock, the two meet on circles about the trunnion axis: the gun's stock outside one radius, the turret's
// inside a slightly smaller one. Then elevation slides one along the other and the joint is one seam of constant width
// at every pitch. A flat floor or a flat rear face cannot do this: the gap it needs changes with pitch, and the slot it
// leaves at rest is that gap (r280 r1's cover and box).
//
// Frames: a seat is held in the turret frame by its trunnion `pivot` (the gun's datum, spec.armor.gunPivot); about it the
// gun frame at rest has y up and z forward, and an angle phi = atan2(z, y) is measured forward of straight up. The axis
// is parallel to x.
import * as THREE from 'three';
import { ConvexHull } from 'three/addons/math/ConvexHull.js';
import { ConvexGeometry } from 'three/addons/geometries/ConvexGeometry.js';

export interface GunSeat {
  /** The trunnion in the turret frame. */
  readonly pivot: readonly [number, number, number];
  /** The radius turret stock is held inside, ahead of the trunnion. */
  readonly r: number;
  /** The gun's width with its seam, x from the trunnion (r3): convex armour shell handed to seatedStock is held out of
   * the sweep between these planes. Without it seatedStock draws the shell as authored. */
  readonly sweepX?: readonly [number, number];
  /** How far ahead of the trunnion (turret frame) the gun's stock reaches over its pitch range, with its seam: shell ahead of
   * it stands as authored (holdOutOfGunSweep). */
  readonly sweepZ?: number;
}

/** Points [y, z] (gun frame at rest) on the circle of radius `r`, from `fromDeg` to `toDeg` (forward of straight up), at
 * whole-degree stations between the two ends. */
export function seatArc(r: number, fromDeg: number, toDeg: number): [number, number][] {
  const out: [number, number][] = [], dir = toDeg >= fromDeg ? 1 : -1;
  const at = (deg: number): [number, number] => [r * Math.cos(deg * Math.PI / 180), r * Math.sin(deg * Math.PI / 180)];
  out.push(at(fromDeg));
  for (let d = dir > 0 ? Math.floor(fromDeg) + 1 : Math.ceil(fromDeg) - 1; dir > 0 ? d < toDeg : d > toDeg; d += dir) out.push(at(d));
  out.push(at(toDeg));
  return out;
}

// The disc's polygon: whole-degree chords (inscribed, so a chord's sag of 0.02 mm at r 0.45 stays inside the circle) from
// straight up to 160 degrees forward. Only stock at or ahead of the trunnion is held (a chord's plane, extended behind
// the trunnion, would cut stock the gun never sweeps).
const CHORD_FROM = 0, CHORD_TO = 160;

/** A convex stock's corners (turret frame) held inside the seat: `cut` false and the corners as given when it lies inside
 * already, null when nothing of it does. Throws for stock reaching behind the trunnion. */
export function clipToGunSeat(points: readonly THREE.Vector3[], seat: GunSeat): { cut: boolean; points: THREE.Vector3[] } | null {
  const [, py, pz] = seat.pivot, eps = 1e-9;
  if (points.some((p) => p.z < pz - 1e-6)) throw new Error(`gun seat: stock reaches ${(pz - Math.min(...points.map((p) => p.z))).toFixed(3)} m behind the trunnion`);
  const half = 0.5 * Math.PI / 180, d = seat.r * Math.cos(half);
  let pts = points.map((p) => p.clone()), cut = false;
  for (let a = CHORD_FROM; a < CHORD_TO; a++) {
    const m = (a + 0.5) * Math.PI / 180, cy = Math.cos(m), cz = Math.sin(m);
    const dist = pts.map((p) => (p.y - py) * cy + (p.z - pz) * cz - d);
    if (dist.every((q) => q <= eps)) continue;
    if (dist.every((q) => q >= -eps)) return null;
    cut = true;
    const next: THREE.Vector3[] = pts.filter((_, i) => dist[i] <= eps);
    for (let i = 0; i < pts.length; i++) for (let j = i + 1; j < pts.length; j++) {
      if ((dist[i] < -eps && dist[j] > eps) || (dist[i] > eps && dist[j] < -eps)) {
        next.push(pts[i].clone().lerp(pts[j], dist[i] / (dist[i] - dist[j])));
      }
    }
    pts = hullCorners(next);
    if (pts.length < 4) return null;
  }
  return { cut, points: pts };
}

/** Convex corners split by the plane n.p = d: the part on its negative side and the part on its positive side (null for a
 * side with no volume). */
function splitConvex(points: readonly THREE.Vector3[], n: THREE.Vector3, d: number): [THREE.Vector3[] | null, THREE.Vector3[] | null] {
  const eps = 1e-9, dist = points.map((p) => n.dot(p) - d);
  if (dist.every((q) => q <= eps)) return [points.map((p) => p.clone()), null];
  if (dist.every((q) => q >= -eps)) return [null, points.map((p) => p.clone())];
  const cuts: THREE.Vector3[] = [];
  for (let i = 0; i < points.length; i++) for (let j = i + 1; j < points.length; j++) {
    if ((dist[i] < -eps && dist[j] > eps) || (dist[i] > eps && dist[j] < -eps)) cuts.push(points[i].clone().lerp(points[j], dist[i] / (dist[i] - dist[j])));
  }
  const side = (sign: number): THREE.Vector3[] | null => {
    const pts = hullCorners([...points.filter((_, i) => sign * dist[i] >= -eps), ...cuts]);
    return pts.length >= 4 ? pts : null;
  };
  return [side(-1), side(1)];
}

/**
 * Convex turret stock held out of the gun's sweep (r3; Kevin, 2026-11-30: close the K2 gun-port cavity): its part between
 * the planes x `x0` and `x1` (the gun's width and its seam), ahead of the trunnion and less than HOLD_TO_DEG forward of
 * straight up, is held inside the
 * seat (clipToGunSeat); the rest stands as authored. Null when the seat cuts nothing of it (draw it as authored); else the
 * convex pieces to draw in its place.
 */
/** How far forward of straight up holdOutOfGunSweep's bite runs: the K2 pocket fill's lower end (84 degrees at rest) at
 * full depression (94), and a margin. */
export const HOLD_TO_DEG = 100;

export function holdOutOfGunSweep(points: readonly THREE.Vector3[], seat: GunSeat, x0: number, x1: number): THREE.Vector3[][] | null {
  const [px, py, pz] = seat.pivot, X = new THREE.Vector3(1, 0, 0), Z = new THREE.Vector3(0, 0, 1);
  const pieces: THREE.Vector3[][] = [];
  const [left, restL] = splitConvex(points, X, px + x0);
  if (left) pieces.push(left);
  if (!restL) return null;
  const [middle, right] = splitConvex(restL, X, px + x1);
  if (right) pieces.push(right);
  if (!middle) return null;
  const [behind, aheadAll] = splitConvex(middle, Z, pz);
  if (behind) pieces.push(behind);
  if (!aheadAll) return null;
  // nothing of the gun's stock reaches past sweepZ: the shell beyond stands as authored (r3: the K2B's gun-bay shadow
  // wall, once enclosed by the loft there, would show at full elevation)
  const [ahead, beyond] = seat.sweepZ === undefined ? [aheadAll, null] : splitConvex(aheadAll, Z, pz + seat.sweepZ);
  if (beyond) pieces.push(beyond);
  if (!ahead) return null;
  // the bite runs from straight up to HOLD_TO_DEG forward (past the bore: depression carries the gun's stock down)
  const t = HOLD_TO_DEG * Math.PI / 180, radial = new THREE.Vector3(0, -Math.sin(t), Math.cos(t));
  const [above, below] = splitConvex(ahead, radial, radial.y * py + radial.z * pz);
  if (below) pieces.push(below);
  if (!above) return null;
  const held = clipToGunSeat(above, seat);
  if (held && !held.cut) return null;
  if (held) pieces.push(held.points);
  return pieces;
}

function hullCorners(points: readonly THREE.Vector3[]): THREE.Vector3[] {
  const hull = new ConvexHull().setFromPoints([...points]), out: THREE.Vector3[] = [];
  for (const face of hull.faces) {
    let e = face.edge;
    do {
      const p = e.head().point;
      if (!out.some((q) => q.distanceToSquared(p) < 1e-14)) out.push(p.clone());
      e = e.next;
    } while (e !== face.edge);
  }
  return out;
}

/** A closed convex stock over held corners (turret frame), with planar uvs like k2bHullKit.ts convexStock. */
export function gunSeatStock(points: readonly THREE.Vector3[]): THREE.BufferGeometry {
  const geometry = new ConvexGeometry([...points]);
  const position = geometry.getAttribute('position'), uv: number[] = [];
  for (let i = 0; i < position.count; i++) uv.push(position.getX(i), position.getZ(i));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  return geometry;
}

/** A builder's `add` (bucket, geometry, then the kit's place transform) and the kit's place (`xform`). */
export type GunSeatAdd = (bucket: string, geometry: THREE.BufferGeometry, ...transform: number[]) => void;
export type GunSeatPlace = (geometry: THREE.BufferGeometry, ...transform: number[]) => THREE.BufferGeometry;

/** An `add` that holds convex turret stock inside `seat` (the K2B's crown over the mantlet; owner 2026-11-30: "the k2
 * boxes should be one connected box"): stock reaching behind the trunnion or below the bore, or that the seat leaves
 * whole, is added as authored; stock the seat cuts is added as its held stock; stock the seat removes is not added. The
 * gun front's light box rides the seat's circle 8 mm outside. With no seat, `add` itself. */
export function seatedAdd(add: GunSeatAdd, place: GunSeatPlace, seat: GunSeat | undefined): GunSeatAdd {
  if (!seat) return add;
  const [, py, pz] = seat.pivot;
  return (bucket, geometry, ...transform) => {
    const placed = place(geometry.clone(), ...transform);
    const pos = placed.getAttribute('position'), corners: THREE.Vector3[] = [];
    for (let i = 0; i < pos.count; i++) {
      const p = new THREE.Vector3().fromBufferAttribute(pos, i);
      if (!corners.some((q) => q.distanceToSquared(p) < 1e-14)) corners.push(p);
    }
    placed.dispose();
    if (corners.some((p) => p.z < pz - 1e-6 || p.y < py)) { add(bucket, geometry, ...transform); return; }
    const held = clipToGunSeat(corners, seat);
    if (!held) return;
    if (!held.cut) { add(bucket, geometry, ...transform); return; }
    add(bucket, gunSeatStock(held.points));
  };
}

/** Convex armour shell (its geometry, the stock role it carries) added through `add`, held out of the gun's sweep when
 * the seat names one (holdOutOfGunSweep; r3, the K2B's loft nose stood in the mantlet's pocket). */
export function seatedStock(add: (geometry: THREE.BufferGeometry) => void, geometry: THREE.BufferGeometry, seat: GunSeat | undefined, role: string): void {
  geometry.userData.primaryStockRole = role;
  if (!seat?.sweepX) { add(geometry); return; }
  const pos = geometry.getAttribute('position'), corners: THREE.Vector3[] = [];
  for (let i = 0; i < pos.count; i++) {
    const p = new THREE.Vector3().fromBufferAttribute(pos, i);
    if (!corners.some((q) => q.distanceToSquared(p) < 1e-14)) corners.push(p);
  }
  const pieces = holdOutOfGunSweep(corners, seat, seat.sweepX[0], seat.sweepX[1]);
  if (!pieces) { add(geometry); return; }
  geometry.dispose();
  for (const piece of pieces) { const stock = gunSeatStock(piece); stock.userData.primaryStockRole = role; add(stock); }
}
