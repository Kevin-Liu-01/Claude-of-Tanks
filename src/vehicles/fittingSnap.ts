// Seated fittings (owner 2026-10-19: "check for any floating tank parts on hull and turret, as well as floating tank
// decorations and props"). A fitting a builder authors inside P.snapGroup(label, build) is seated once the profile is
// done (tankFactoryCore, after the hanging pass): when the group's nearest point stands between TOUCH_M and its reach
// off the other stock of its own rig group (the hull, the turret, the gun mount), the whole group moves along that
// shortest vector until it sits EMBED_M into the surface. A group already touching or embedded, one with nothing within
// reach, or one the move would carry into the running gear stays as authored; root.userData.fittingSnaps records each.
// Contact is the census's law (tools/hull-contact-census-lib.mjs): a vertex within TOUCH_M of a stock face, or inside
// a closed stock solid.
import * as THREE from 'three';

export interface SnapGroupRequest {
  readonly label: string;
  readonly parts: readonly THREE.BufferGeometry[];
  /** Standalone fitting objects (antenna whips, mounted fittings) children of the same rig group, moved with it. */
  readonly objects?: readonly THREE.Object3D[];
  /** 'down' drops the group straight onto the stock under its lowest band (a mast on a roof) instead of along its
   * shortest gap; `direction` moves it along that direction instead (a door plate onto its recessed face). */
  readonly mode?: 'nearest' | 'down';
  readonly direction?: readonly [number, number, number];
  /** Farthest the group may move, metres. */
  readonly reachM: number;
  /** Hears the move once the group has moved. */
  readonly onMove?: (move: readonly [number, number, number]) => void;
}

export interface SnapReceipt {
  readonly label: string;
  readonly moved: boolean;
  /** The group's clearance to the stock before the move (0: embedded; null: nothing within reach). */
  readonly gapM: number | null;
  readonly vector?: readonly [number, number, number];
  readonly reason?: 'touching' | 'beyond-reach' | 'running-gear';
}

const TOUCH_M = 0.004;
const EMBED_M = 0.002;
const CELL_M = 0.05;

function soupOf(geometry: THREE.BufferGeometry): Float32Array {
  const position = geometry.getAttribute('position'), index = geometry.index;
  const count = index ? index.count : position.count, out = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    const v = index ? index.getX(i) : i;
    out[i * 3] = position.getX(v); out[i * 3 + 1] = position.getY(v); out[i * 3 + 2] = position.getZ(v);
  }
  return out;
}

/** A triangle spanning more than this many cells is kept out of the cells (click-perf-248: a hull plate binned into
 *  thousands of 5 cm cells was most of a seated build's snap pass) and visited by its cell box instead. */
const LARGE_TRIANGLE_CELLS = 64;

interface LargeTriangle {
  readonly soup: number;
  readonly offset: number;
  readonly order: number;
  readonly x0: number; readonly x1: number; readonly y0: number; readonly y1: number; readonly z0: number; readonly z1: number;
}

/** Triangles binned in a uniform 3D grid. */
class TriangleGrid {
  private readonly cells = new Map<number, number[]>();
  private readonly soups: Float32Array[] = [];
  /** The first triangle's order in each soup: a triangle's order is the order the grid was given it in. */
  private readonly bases: number[] = [];
  private readonly large: LargeTriangle[] = [];
  private count = 0;
  private key(i: number, j: number, k: number): number { return ((i + 512) * 1024 + (j + 512)) * 1024 + (k + 512); }
  add(soup: Float32Array): void {
    const s = this.soups.push(soup) - 1, c = (v: number) => Math.floor(v / CELL_M);
    this.bases.push(this.count);
    this.count += soup.length / 9;
    for (let o = 0; o < soup.length; o += 9) {
      const x0 = c(Math.min(soup[o], soup[o + 3], soup[o + 6])), x1 = c(Math.max(soup[o], soup[o + 3], soup[o + 6]));
      const y0 = c(Math.min(soup[o + 1], soup[o + 4], soup[o + 7])), y1 = c(Math.max(soup[o + 1], soup[o + 4], soup[o + 7]));
      const z0 = c(Math.min(soup[o + 2], soup[o + 5], soup[o + 8])), z1 = c(Math.max(soup[o + 2], soup[o + 5], soup[o + 8]));
      if ((x1 - x0 + 1) * (y1 - y0 + 1) * (z1 - z0 + 1) > LARGE_TRIANGLE_CELLS) {
        this.large.push({ soup: s, offset: o, order: this.bases[s]! + o / 9, x0, x1, y0, y1, z0, z1 });
        continue;
      }
      for (let i = x0; i <= x1; i++) for (let j = y0; j <= y1; j++) for (let k = z0; k <= z1; k++) {
        const key = this.key(i, j, k);
        let list = this.cells.get(key);
        if (!list) this.cells.set(key, list = []);
        list.push(s, o);
      }
    }
  }
  /** Visits each triangle once whose cells meet the box, in the order a grid holding every triangle in every cell it
   *  meets would: cell by cell (x, then y, then z), each cell's triangles in the order the grid was given them. A large
   *  triangle is met first at its box's nearest corner within the query's. */
  query(min: THREE.Vector3, max: THREE.Vector3, visit: (soup: Float32Array, offset: number) => void): void {
    const c = (v: number) => Math.floor(v / CELL_M), seen = new Set<number>();
    const qx0 = c(min.x), qx1 = c(max.x), qy0 = c(min.y), qy1 = c(max.y), qz0 = c(min.z), qz1 = c(max.z);
    let firstAt: Map<number, LargeTriangle[]> | null = null;
    for (const t of this.large) {
      if (t.x1 < qx0 || t.x0 > qx1 || t.y1 < qy0 || t.y0 > qy1 || t.z1 < qz0 || t.z0 > qz1) continue;
      const key = this.key(Math.max(qx0, t.x0), Math.max(qy0, t.y0), Math.max(qz0, t.z0));
      firstAt ??= new Map();
      const list = firstAt.get(key);
      if (list) list.push(t); else firstAt.set(key, [t]);
    }
    for (let i = qx0; i <= qx1; i++) for (let j = qy0; j <= qy1; j++) for (let k = qz0; k <= qz1; k++) {
      const key = this.key(i, j, k);
      const list = this.cells.get(key), large = firstAt?.get(key);
      if (!list && !large) continue;
      // both runs are already in the grid's order (cells fill as triangles arrive; large ones were kept in arrival order)
      let n = 0, m = 0;
      const cellCount = list ? list.length : 0, largeCount = large ? large.length : 0;
      while (n < cellCount || m < largeCount) {
        const cellOrder = n < cellCount ? this.bases[list![n]!]! + list![n + 1]! / 9 : Infinity;
        if (m < largeCount && large![m]!.order < cellOrder) {
          const t = large![m++]!;
          visit(this.soups[t.soup]!, t.offset);
          continue;
        }
        const soup = list![n]!, offset = list![n + 1]!;
        n += 2;
        const id = soup * 1e8 + offset;
        if (seen.has(id)) continue;
        seen.add(id);
        visit(this.soups[soup]!, offset);
      }
    }
  }
}

const triangle = new THREE.Triangle(), closest = new THREE.Vector3();
const lo = new THREE.Vector3(), hi = new THREE.Vector3();

/** Whether p stands inside closed stock: an odd count of faces along +X (jittered off shared edges). */
function insideStock(grid: TriangleGrid, p: THREE.Vector3, farX: number): boolean {
  const y = p.y + 1.37e-6, z = p.z + 2.71e-6;
  let crossings = 0;
  grid.query(lo.set(p.x, y, z), hi.set(farX, y, z), (T, o) => {
    const ay = T[o + 1], az = T[o + 2], by = T[o + 4], bz = T[o + 5], cy = T[o + 7], cz = T[o + 8];
    const d = (bz - cz) * (ay - cy) + (cy - by) * (az - cz);
    if (Math.abs(d) < 1e-14) return;
    const u = ((bz - cz) * (y - cy) + (cy - by) * (z - cz)) / d, v = ((cz - az) * (y - cy) + (ay - cy) * (z - cz)) / d;
    if (u < 0 || v < 0 || u + v > 1) return;
    if (u * T[o] + v * T[o + 3] + (1 - u - v) * T[o + 6] > p.x) crossings++;
  });
  return crossings % 2 === 1;
}

/** Distance along the unit direction from the origin to the triangle (Möller-Trumbore), or null. */
function rayTriangle(T: Float32Array, o: number, origin: THREE.Vector3, direction: THREE.Vector3): number | null {
  const e1x = T[o + 3] - T[o], e1y = T[o + 4] - T[o + 1], e1z = T[o + 5] - T[o + 2];
  const e2x = T[o + 6] - T[o], e2y = T[o + 7] - T[o + 1], e2z = T[o + 8] - T[o + 2];
  const px = direction.y * e2z - direction.z * e2y, py = direction.z * e2x - direction.x * e2z, pz = direction.x * e2y - direction.y * e2x;
  const det = e1x * px + e1y * py + e1z * pz;
  if (Math.abs(det) < 1e-14) return null;
  const inv = 1 / det, tx = origin.x - T[o], ty = origin.y - T[o + 1], tz = origin.z - T[o + 2];
  const u = (tx * px + ty * py + tz * pz) * inv;
  if (u < 0 || u > 1) return null;
  const qx = ty * e1z - tz * e1y, qy = tz * e1x - tx * e1z, qz = tx * e1y - ty * e1x;
  const v = (direction.x * qx + direction.y * qy + direction.z * qz) * inv;
  if (v < 0 || u + v > 1) return null;
  const t = (e2x * qx + e2y * qy + e2z * qz) * inv;
  return t >= 0 ? t : null;
}

/** Moves the group's parts and objects unless the moved bounds meet the running gear. */
function moveGroup(request: SnapGroupRequest, move: THREE.Vector3, objectBox: THREE.Box3,
  gearTouches: (box: THREE.Box3) => boolean): boolean {
  const moved = objectBox.isEmpty() ? new THREE.Box3() : objectBox.clone().translate(move);
  for (const part of request.parts) {
    if (!part.boundingBox) part.computeBoundingBox();
    if (part.boundingBox) moved.union(part.boundingBox.clone().translate(move));
  }
  if (gearTouches(moved)) return false;
  for (const part of request.parts) part.translate(move.x, move.y, move.z);
  for (const object of request.objects ?? []) object.position.add(move);
  request.onMove?.([move.x, move.y, move.z]);
  return true;
}

/** The snap pass pauses at its grid's parts and between requests once this much work has run (UI-LOCKDOWN E). */
const SNAP_SLICE_MS = 4;

function drainSnap<Result>(steps: Generator<void, Result, void>): Result {
  for (;;) {
    const result = steps.next();
    if (result.done) return result.value;
  }
}

/**
 * Seats every requested group on `stock` (its rig group's other parts, in that group's frame). `gearTouches` says
 * whether a box in that frame meets the running gear (hull groups only).
 */
export function snapFittings(
  requests: readonly SnapGroupRequest[],
  stock: readonly THREE.BufferGeometry[],
  gearTouches: (box: THREE.Box3) => boolean = () => false,
  rig: THREE.Object3D | null = null,
): SnapReceipt[] {
  return drainSnap(snapFittingsSteps(requests, stock, gearTouches, rig));
}

/** snapFittings a slice at a time: the grid and the stock box are the pass's own, the requests are measured against
 *  the stock alone (a moved group is not stock), so a pause between them changes nothing. */
function* snapFittingsSteps(
  requests: readonly SnapGroupRequest[],
  stock: readonly THREE.BufferGeometry[],
  gearTouches: (box: THREE.Box3) => boolean,
  rig: THREE.Object3D | null,
): Generator<void, SnapReceipt[], void> {
  if (!requests.length) return [];
  const grid = new TriangleGrid(), stockBox = new THREE.Box3();
  let sliceAt = performance.now();
  for (const part of stock) {
    const soup = soupOf(part);
    if (!soup.length) continue;
    grid.add(soup);
    if (!part.boundingBox) part.computeBoundingBox();
    if (part.boundingBox) stockBox.union(part.boundingBox);
    if (performance.now() - sliceAt >= SNAP_SLICE_MS) { yield; sliceAt = performance.now(); }
  }
  const farX = stockBox.isEmpty() ? 0 : stockBox.max.x + 1;
  const receipts: SnapReceipt[] = [], p = new THREE.Vector3();
  for (const request of requests) {
    if (performance.now() - sliceAt >= SNAP_SLICE_MS) { yield; sliceAt = performance.now(); }
    const vertices: number[] = [], keys = new Set<string>(), objectBox = new THREE.Box3();
    const take = (x: number, y: number, z: number): void => {
      const key = `${Math.round(x * 1e5)},${Math.round(y * 1e5)},${Math.round(z * 1e5)}`;
      if (keys.has(key)) return;
      keys.add(key); vertices.push(x, y, z);
    };
    for (const part of request.parts) {
      const position = part.getAttribute('position');
      for (let i = 0; i < position.count; i++) take(position.getX(i), position.getY(i), position.getZ(i));
    }
    if (request.objects?.length && rig) {
      // the objects' meshes in the rig's frame
      rig.updateMatrixWorld(true);
      const toRig = new THREE.Matrix4().copy(rig.matrixWorld).invert(), matrix = new THREE.Matrix4(), v = new THREE.Vector3();
      for (const object of request.objects) object.traverse((child) => {
        const mesh = child as THREE.Mesh;
        if (!mesh.isMesh || !mesh.geometry) return;
        matrix.multiplyMatrices(toRig, mesh.matrixWorld);
        const position = mesh.geometry.getAttribute('position');
        for (let i = 0; i < position.count; i++) {
          v.fromBufferAttribute(position, i).applyMatrix4(matrix);
          take(v.x, v.y, v.z); objectBox.expandByPoint(v);
        }
      });
    }
    const direction = request.direction ? new THREE.Vector3(...request.direction).normalize()
      : request.mode === 'down' ? new THREE.Vector3(0, -1, 0) : null;
    if (direction) {
      // along the direction from the group's leading 10 mm band onto the first stock ahead of it
      let lead = -Infinity;
      for (let n = 0; n < vertices.length; n += 3) lead = Math.max(lead, vertices[n] * direction.x + vertices[n + 1] * direction.y + vertices[n + 2] * direction.z);
      let travel = Infinity, embedded = false;
      for (let n = 0; n < vertices.length && !embedded; n += 3) {
        if (vertices[n] * direction.x + vertices[n + 1] * direction.y + vertices[n + 2] * direction.z < lead - 0.01) continue;
        p.set(vertices[n], vertices[n + 1], vertices[n + 2]);
        const far = p.clone().addScaledVector(direction, request.reachM + 0.01), back = p.clone().addScaledVector(direction, -2);
        let ahead = Infinity, behind = 0;
        grid.query(lo.copy(back).min(far), hi.copy(back).max(far), (T, o) => {
          const t = rayTriangle(T, o, back, direction);
          if (t === null) return;
          const along = t - 2;
          if (along < 0) behind++;
          else ahead = Math.min(ahead, along);
        });
        // an odd count of faces behind the vertex (along the ray from 2 m back) puts it inside closed stock
        if (behind % 2 === 1 || ahead <= TOUCH_M) embedded = true;
        else travel = Math.min(travel, ahead);
      }
      if (embedded) { receipts.push({ label: request.label, moved: false, gapM: 0, reason: 'touching' }); continue; }
      if (!Number.isFinite(travel) || travel > request.reachM) {
        receipts.push({ label: request.label, moved: false, gapM: null, reason: 'beyond-reach' });
        continue;
      }
      const move = direction.clone().multiplyScalar(travel + EMBED_M);
      if (!moveGroup(request, move, objectBox, gearTouches)) {
        receipts.push({ label: request.label, moved: false, gapM: travel, reason: 'running-gear' });
        continue;
      }
      receipts.push({ label: request.label, moved: true, gapM: travel, vector: [move.x, move.y, move.z] });
      continue;
    }
    let gap = Infinity, inside = false;
    const from = new THREE.Vector3(), to = new THREE.Vector3();
    for (let n = 0; n < vertices.length && !inside; n += 3) {
      p.set(vertices[n], vertices[n + 1], vertices[n + 2]);
      grid.query(lo.copy(p).subScalar(request.reachM), hi.copy(p).addScalar(request.reachM), (T, o) => {
        triangle.a.set(T[o], T[o + 1], T[o + 2]); triangle.b.set(T[o + 3], T[o + 4], T[o + 5]); triangle.c.set(T[o + 6], T[o + 7], T[o + 8]);
        const d = triangle.closestPointToPoint(p, closest).distanceTo(p);
        if (d < gap) { gap = d; from.copy(p); to.copy(closest); }
      });
      if (insideStock(grid, p, farX)) inside = true;
    }
    if (inside || gap <= TOUCH_M) { receipts.push({ label: request.label, moved: false, gapM: inside ? 0 : gap, reason: 'touching' }); continue; }
    if (!Number.isFinite(gap) || gap > request.reachM) {
      receipts.push({ label: request.label, moved: false, gapM: null, reason: 'beyond-reach' });
      continue;
    }
    const move = to.clone().sub(from).multiplyScalar((gap + EMBED_M) / gap);
    if (!moveGroup(request, move, objectBox, gearTouches)) {
      receipts.push({ label: request.label, moved: false, gapM: gap, reason: 'running-gear' });
      continue;
    }
    receipts.push({ label: request.label, moved: true, gapM: gap, vector: [move.x, move.y, move.z] });
  }
  return receipts;
}

/** snapFittings, then a second pass for the groups nothing was within reach of, with the groups the first pass seated
 * (moved or already touching) as stock: a case beside a seated case seats on it. The seated groups' parts already
 * stand where the first pass left them. One receipt per request, in order. */
export function snapFittingsSeated(
  requests: readonly SnapGroupRequest[],
  stock: readonly THREE.BufferGeometry[],
  gearTouches: (box: THREE.Box3) => boolean = () => false,
  rig: THREE.Object3D | null = null,
): SnapReceipt[] {
  return drainSnap(snapFittingsSeatedSteps(requests, stock, gearTouches, rig));
}

/** snapFittingsSeated a slice at a time (the factory's frame-budgeted builds step it). */
export function* snapFittingsSeatedSteps(
  requests: readonly SnapGroupRequest[],
  stock: readonly THREE.BufferGeometry[],
  gearTouches: (box: THREE.Box3) => boolean = () => false,
  rig: THREE.Object3D | null = null,
): Generator<void, SnapReceipt[], void> {
  const receipts = yield* snapFittingsSteps(requests, stock, gearTouches, rig);
  const seated = requests.flatMap((request, i) => receipts[i].moved || receipts[i].reason === 'touching' ? request.parts : []);
  const retry = requests.flatMap((_, i) => receipts[i].reason === 'beyond-reach' ? [i] : []);
  if (retry.length && seated.length) {
    const second = yield* snapFittingsSteps(retry.map((i) => requests[i]), [...stock, ...seated], gearTouches, rig);
    retry.forEach((i, k) => { receipts[i] = second[k]; });
  }
  return receipts;
}

/**
 * Turn every stowage rack fitting (KIT.fittings.stowageRack) so its cage faces out (lane stowage-kits-286; Kevin 12-14 on
 * the TTD's basket: "the actual basket is facing the wrong way, like the caged part is facing the tank so all the stuff
 * in there could theoretically esily fall out"). The fitting hangs from its plate by its mount face at local -Z and
 * stands its fence (posts, rails, mesh) at +Z; a builder that hung it at a turret's rear without turning it put the fence
 * against the turret (26 racks on 24 ids, and the TTD's in its own lane). Here, once the profile is built and before the fittings
 * are seated, a rack whose +Z points toward its frame's vertical axis (the turret rig's, for a rack the turret carries;
 * the hull rig's otherwise) across its long side is turned half round about its own centre: the same footprint, its
 * mount face on the plate and its fence outboard. Returns how many it turned.
 */
export function faceStowageRacksOutward(hullG: THREE.Object3D, turretG: THREE.Object3D): number {
  let turned = 0;
  const racks = new Set<THREE.Object3D>();
  for (const rig of [hullG, turretG]) rig.traverse((o) => { if (o.userData?.fitting === 'stowageRack' && o.userData.rackEnvelope) racks.add(o); });
  const inFrame = new THREE.Matrix4(), local = new THREE.Matrix4(), half = new THREE.Matrix4().makeRotationY(Math.PI), centre = new THREE.Vector3(), along = new THREE.Vector3(), fence = new THREE.Vector3();
  for (const rack of racks) {
    // the rack's matrix in its frame: its own and its parents' up to the turret rig (or the hull rig)
    let frame: THREE.Object3D = hullG;
    for (let p: THREE.Object3D | null = rack; p; p = p.parent) if (p === turretG) { frame = turretG; break; }
    inFrame.identity();
    for (let p: THREE.Object3D | null = rack; p && p !== frame; p = p.parent) {
      inFrame.premultiply(p.matrixAutoUpdate ? local.compose(p.position, p.quaternion, p.scale) : p.matrix);
    }
    centre.setFromMatrixPosition(inFrame);
    along.set(1, 0, 0).transformDirection(inFrame);
    fence.set(0, 0, 1).transformDirection(inFrame);
    // out from the frame's axis across the rack's long side: aft or forward for a rack lying along X, outboard for one
    // along Z
    const outward = Math.abs(along.x) >= Math.abs(along.z)
      ? new THREE.Vector3(0, 0, Math.sign(centre.z) || -1) : new THREE.Vector3(Math.sign(centre.x) || 1, 0, 0);
    if (fence.dot(outward) >= 0) continue;
    rack.rotateY(Math.PI);
    if (rack.matrixAutoUpdate) rack.updateMatrix();
    else rack.matrix.multiply(half);
    turned++;
  }
  return turned;
}
