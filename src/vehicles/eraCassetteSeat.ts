// 279 (era-seat; Main's rulings): an ERA cassette P.eraCluster puts that stands off every drawn surface behind it is
// turned to that surface and seated on it, back face SEAT_EMBED_M into it.
//
// A profile places its cassettes on an authored plane before the merge, and the surfaces under them are drawn otherwise:
// the Challenger 2E's upper cheek cassettes stood 31-172 mm off the cheek, so the anatomy re-fit floated them (release 279).
// Main's rulings, all of them:
// - the surfaces are every drawn non-ERA surface of the cassette's owner frame: armour, external-armour carriers (a
//   skirt course's backing plate), detail, dark and equipment; never ERA (its cluster spans), glass, cloth, canvas, the
//   tracks and running gear, or shadow proxies (SURFACE_ROLES, NOT_SURFACE);
// - 9 rays along -n (n: the drawn back face's own normal, facing out; a mesh frame scaled unevenly skews the box, so its
//   front-to-back axis leans off it: the turret's 1.1 x 1.54 x 1.1, 18.8 deg on the Challenger 2E's cheek) from an inset
//   3x3 grid on the back face, from SEAT_REACH_FRONT_M in front of it to SEAT_REACH_BACK_M behind it;
// - contact first, read once on the build as merged, before the turret seat (classifyEraCassettes): a cassette with at
//   least SEAT_MIN_HITS rays meeting a surface within SEAT_TOUCH_M of its back face 'touches' and stays as built; one
//   meeting a surface within SEAT_TOUCH_M or inside its own depth 'straddles' and stays as built (a surface beyond its
//   front face does not touch it); one whose every hit lies behind it
//   is 'off' (at least SEAT_MIN_HITS of them), else 'unseated'. The outcome set is closed (Main): every cassette leaves
//   this pass either SEATED or drawn with exactly the bytes the 278 path draws for it (the turret seat's clamp where it
//   clamped it), whatever route led there; nothing else is drawn as built unless 278 drew it so. The turret seat runs as
//   in 278 over every cassette; an 'off' one is seated from its as-built bytes, and one this pass does not seat ('lostOff',
//   'tooFar', 'heldByTwin', 'unseated' after the seat) gets its 278 bytes back (eraCassetteRecorder). An unseated
//   cassette is named with how far it lies under the turret seat plane as built;
// - after the turret seat (seatEraCassettes) each 'off' cassette is read again: a least-squares plane through the
//   surface its rays meet behind it gives that surface's normal; the cassette (body and lid, one rigid body) turns about
//   its back-face centre to face it, by at most SEAT_TILT_CAP_DEG (a larger turn is capped and named), and moves along
//   the turned normal until its nearest sample lies SEAT_EMBED_M into that plane, never onto a surface in front of it.
//   No move exceeds SEAT_MAX_MOVE_M ('tooFar', named, as built);
// - mirror twins (centres mirrored in x within SEAT_TWIN_TOL_M, the same owner) take one mirrored normal (their two fits
//   averaged); moves of one sign take the smaller in size; moves of opposite signs, or a twin not seated, hold both as
//   built, the pair named with each one's wanted move;
// - after the pass no seated turret cassette corner lies under the turret seat plane (turretSeatPlane.ts): a corner that
//   does is named in `clearance`, never lifted by another rule.
// A seated mesh draws its own copy of its geometry, as the turret seat's does: `onSeated(built, seated)` lets the build's
// followers (ERA cluster ranges and their reset corners, camouflage projection, damage ranges) move to the copy. Vertex
// order is kept.
import * as THREE from 'three';
import { combatAnatomyCalibration } from './combatAnatomyCalibrationRegistry.ts';
import { turretSeatPlane, type TurretSeatLimits, type TurretSeatPlane } from './turretSeatPlane.ts';

export const SEAT_EMBED_M = 0.004;
export const SEAT_TOUCH_M = 0.008;
export const SEAT_REACH_FRONT_M = 0.15;
export const SEAT_REACH_BACK_M = 0.30;
export const SEAT_MIN_HITS = 5;
export const SEAT_MAX_MOVE_M = 0.25;
export const SEAT_TILT_CAP_DEG = 15;
/** a fitted turn smaller than this is no turn (the fit's own noise) */
export const SEAT_TILT_MIN_DEG = 0.25;
export const SEAT_TWIN_TOL_M = 0.005;
/** two crossings of one body nearer than this along a ray are one (a shared triangle edge) */
const SEAM_M = 1e-5;
/** a corner this far under the seat plane fails the clearance check */
export const SEAT_CLEARANCE_TOL_M = 0.001;

/** The mesh roles whose surfaces a cassette can stand on, and the buckets among them that are no surface for it. */
const SURFACE_ROLES = new Set(['armor', 'externalArmor', 'nonArmor', 'equipment']);
const NOT_SURFACE = /Glass|Cloth|Canvas|Shadow|RunningGear|^procShadow_|^hullTrack$|^hullTrack(Trim|Detail)[LR]$|TrackLinks$/;

/** One cassette's body and lid spans in their merged mesh (BoxGeometry parts, merged non-indexed in index order). */
export interface EraCassetteSpan {
  cluster: string;
  owner: 'hull' | 'turret';
  /** put order within the cluster */
  serial: number;
  mesh: THREE.Mesh;
  body: { start: number; count: number };
  lid: { start: number; count: number } | null;
}

export type EraSeatAction = 'touches' | 'straddles' | 'unseated' | 'shape' | 'seated' | 'heldByTwin' | 'tooFar' | 'lostOff';

export interface EraSeatRow {
  cluster: string;
  serial: number;
  owner: 'hull' | 'turret';
  /** where it is drawn, for a receipt to read it back: its merged mesh's name (one mesh per name: the record is the same
   *  for every build of the tank, deferred or in-core, so never a uuid) and its body's and lid's vertex spans */
  mesh: string;
  body: readonly [number, number];
  lid: readonly [number, number] | null;
  /** the class read before the turret seat */
  before: 'touches' | 'straddles' | 'unseated' | 'shape' | 'off';
  action: EraSeatAction;
  /** rays meeting a surface, and how many of them within SEAT_TOUCH_M of the back face, as merged */
  hits: number;
  touching: number;
  /** min / max back-face gap to the first surface each ray meets, as merged (m; positive: it stands off) */
  gapMinM: number | null;
  gapMaxM: number | null;
  /** min / max back-face gap to the fitted plane behind it after the pass (m) */
  afterMinM: number | null;
  afterMaxM: number | null;
  /** the turn applied (deg) and whether the fit asked for more than SEAT_TILT_CAP_DEG */
  tiltDeg: number;
  capped: boolean;
  /** the move this cassette wanted and the one applied along its turned normal (m; positive sinks it) */
  wantM: number | null;
  moveM: number;
  twin: string | null;
}

export interface EraSeatPlan {
  rows: Map<EraCassetteSpan, EraSeatWorkingRow>;
  /** the cassettes off every surface as merged: seated by this pass from as built, or given their 278 bytes back */
  off: EraCassetteSpan[];
  /** drawn non-ERA, non-armour bodies inside a cassette's outline, as merged (see EraSeatCensus) */
  intrusions: EraSeatCensus['intrusions'];
}

/** A row between the two passes: an 'off' cassette waits there for seatEraCassettes to give it its outcome (settledRows). */
type EraSeatWorkingRow = Omit<EraSeatRow, 'action'> & { action: EraSeatAction | 'off' };

/** The rows as seatEraCassettes leaves them: every 'off' cassette has its outcome; one still 'off' is a broken pass. */
function settledRows(rows: Iterable<EraSeatWorkingRow>, specId: string): EraSeatRow[] {
  return [...rows].map((row) => {
    if (row.action === 'off') throw new Error(`${specId}: ERA cassette ${row.cluster}#${row.serial} left 'off' by the seat pass`);
    return row as EraSeatRow;
  });
}

export interface EraSeatCensus {
  rows: EraSeatRow[];
  /** unseated cassettes, each with how far it lay under the turret seat plane as merged (m; 0 when over it) */
  unseated: Array<{ key: string; underM: number }>;
  /** twin pairs held as built, with each one's wanted move (m; null when it was not seated) */
  heldPairs: Array<{ a: string; b: string; wantA: number | null; wantB: number | null }>;
  /** seated turret cassette corners left under the turret seat plane after the pass (m under it) */
  clearance: Array<{ key: string; underM: number }>;
  /** each drawn non-ERA, non-armour body (equipment, detail, lamp, stowage, a carrier) a cassette's outline holds, as
   *  merged: its mesh and role, how deep it runs into the cassette along the back face's normal (m, the most of any ray)
   *  and on how many of the 9 rays. An authoring clash for the profile (the Challenger 2E's cheek smoke-launcher carrier
   *  through its outer ERA column), never moved by this pass */
  intrusions: Array<{ key: string; mesh: string; role: string; depthM: number; rays: number; at: [number, number, number] }>;
  /** each 'off' cassette this pass did not seat that the 278 path draws otherwise than as built (the turret seat clamped
   *  it): drawn with exactly those bytes again (eraCassetteRecorder) */
  restored278: string[];
}

export interface EraSeatGroups {
  specId: string;
  hullG: THREE.Object3D;
  turretG: THREE.Object3D;
  gunG: THREE.Object3D;
  /** each mesh's ERA vertex spans (every ERA cluster's parts): no surface for a cassette */
  eraSpans: (mesh: THREE.Mesh) => readonly (readonly [number, number])[];
}

// BoxGeometry face order px, nx, py, ny, pz, nz, 6 vertices each as [a,b,d],[b,c,d]: +z (front) from 24, -z (back) from 30
const FRONT = 24;
const BACK = 30;
const GRID = [0.1, 0.5, 0.9] as const;

const _v = new THREE.Vector3(), _w = new THREE.Vector3();

interface Measured {
  span: EraCassetteSpan;
  key: string;
  centre: THREE.Vector3;
  backCentre: THREE.Vector3;
  normal: THREE.Vector3;
  /** the body's depth along the back face's normal (m) */
  depth: number;
  samples: THREE.Vector3[];
}

interface Read {
  /** per non-armour mesh index: the deepest run into the cassette (m), on how many rays, and where (root frame: the middle
   *  of the deepest run) */
  intrusion: Map<number, { depth: number; rays: number; at: THREE.Vector3 }>;
  hits: number;
  touching: number;
  /** any ray meeting a surface inside the cassette (between its back face, past SEAT_TOUCH_M, and its front face): a
   *  surface beyond its front face does not touch it */
  inside: boolean;
  /** each ray's first gap (m), for the receipt */
  first: number[];
  /** each ray's nearest surface point behind the back face (root frame) */
  behind: THREE.Vector3[];
}

/** The owner frame's drawn surfaces a cassette can stand on: root-frame triangles (9 numbers each) and each one's mesh. */
interface Surfaces {
  T: Float64Array;
  /** per triangle, its index in `meshes` */
  owner: Int32Array;
  meshes: Array<{ name: string; role: string }>;
}

function surfaceTriangles(root: THREE.Object3D, ownerGroup: THREE.Object3D, exclude: THREE.Object3D | null,
  eraSpans: EraSeatGroups['eraSpans']): Surfaces {
  const out: number[] = [], owner: number[] = [], meshes: Surfaces['meshes'] = [];
  const toRoot = new THREE.Matrix4();
  const inv = new THREE.Matrix4().copy(root.matrixWorld).invert();
  ownerGroup.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh || (mesh as THREE.InstancedMesh).isInstancedMesh || !SURFACE_ROLES.has(mesh.userData?.combatHitboxRole)
      || NOT_SURFACE.test(mesh.name) || mesh.userData.interiorFill || mesh.userData.vehicleMarking) return;
    for (let p: THREE.Object3D | null = mesh; p && p !== ownerGroup; p = p.parent) if (p === exclude) return;
    const position = mesh.geometry?.getAttribute('position');
    if (!position) return;
    const era = new Uint8Array(position.count);
    for (const [start, count] of eraSpans(mesh)) era.fill(1, Math.max(0, start), Math.max(0, start + count));
    toRoot.multiplyMatrices(inv, mesh.matrixWorld);
    const index = mesh.geometry.index;
    const count = index ? index.count : position.count;
    const meshIndex = meshes.push({ name: mesh.name, role: mesh.userData.combatHitboxRole }) - 1;
    // each triangle keeps its outward winding in the root frame: a mirrored mesh frame reverses it
    const mirrored = toRoot.determinant() < 0;
    for (let k = 0; k + 2 < count; k += 3) {
      const a = index ? index.getX(k) : k, b = index ? index.getX(k + 1) : k + 1, c = index ? index.getX(k + 2) : k + 2;
      if (era[a] || era[b] || era[c]) continue;
      owner.push(meshIndex);
      for (const i of mirrored ? [a, c, b] : [a, b, c]) {
        _v.fromBufferAttribute(position, i).applyMatrix4(toRoot);
        out.push(_v.x, _v.y, _v.z);
      }
    }
  });
  return { T: Float64Array.from(out), owner: Int32Array.from(owner), meshes };
}

/** Every distance along `dir` from `from` to a triangle (either facing) within [0, reach], nearest first, with the
 *  triangle's offset in T and whether it faces the ray (its outward side towards `from`). */
function rayHits(T: Float64Array, candidates: Int32Array, from: THREE.Vector3, dir: THREE.Vector3, reach: number):
  Array<{ t: number; o: number; facing: boolean }> {
  const out: Array<{ t: number; o: number; facing: boolean }> = [];
  for (let k = 0; k < candidates.length; k++) {
    const o = candidates[k];
    const ax = T[o], ay = T[o + 1], az = T[o + 2];
    const e1x = T[o + 3] - ax, e1y = T[o + 4] - ay, e1z = T[o + 5] - az;
    const e2x = T[o + 6] - ax, e2y = T[o + 7] - ay, e2z = T[o + 8] - az;
    const px = dir.y * e2z - dir.z * e2y, py = dir.z * e2x - dir.x * e2z, pz = dir.x * e2y - dir.y * e2x;
    const det = e1x * px + e1y * py + e1z * pz;
    if (Math.abs(det) < 1e-12) continue;
    const inv = 1 / det;
    const tx = from.x - ax, ty = from.y - ay, tz = from.z - az;
    const u = (tx * px + ty * py + tz * pz) * inv;
    if (u < 0 || u > 1) continue;
    const qx = ty * e1z - tz * e1y, qy = tz * e1x - tx * e1z, qz = tx * e1y - ty * e1x;
    const v = (dir.x * qx + dir.y * qy + dir.z * qz) * inv;
    if (v < 0 || u + v > 1) continue;
    const t = (e2x * qx + e2y * qy + e2z * qz) * inv;
    // det = e1 . (dir x e2) = -dir . (e1 x e2): positive when the ray meets the triangle's outward side
    if (t >= 0 && t <= reach) out.push({ t, o, facing: det > 0 });
  }
  return out.sort((a, b) => a.t - b.t);
}

/** Triangle offsets whose box meets the sphere (c, r). */
function near(T: Float64Array, c: THREE.Vector3, r: number): Int32Array {
  const out: number[] = [];
  for (let o = 0; o < T.length; o += 9) {
    const lx = Math.min(T[o], T[o + 3], T[o + 6]), hx = Math.max(T[o], T[o + 3], T[o + 6]);
    if (c.x + r < lx || c.x - r > hx) continue;
    const ly = Math.min(T[o + 1], T[o + 4], T[o + 7]), hy = Math.max(T[o + 1], T[o + 4], T[o + 7]);
    if (c.y + r < ly || c.y - r > hy) continue;
    const lz = Math.min(T[o + 2], T[o + 5], T[o + 8]), hz = Math.max(T[o + 2], T[o + 5], T[o + 8]);
    if (c.z + r < lz || c.z - r > hz) continue;
    out.push(o);
  }
  return Int32Array.from(out);
}

/** A box face's centre: the mean of its four corners (its two triangles [a,b,d],[b,c,d] repeat b and d). */
const faceCentre = (pos: THREE.BufferAttribute | THREE.InterleavedBufferAttribute, toRoot: THREE.Matrix4, first: number): THREE.Vector3 => {
  const c = new THREE.Vector3();
  for (const k of [0, 1, 2, 4]) c.add(_v.fromBufferAttribute(pos, first + k).applyMatrix4(toRoot));
  return c.multiplyScalar(0.25);
};

/** The eigenvector of a symmetric 3x3 matrix (row-major) with the smallest eigenvalue, and the middle eigenvalue (Jacobi). */
function smallestEigen(m: number[]): { vector: THREE.Vector3; middle: number } {
  const a = m.slice(), v = [1, 0, 0, 0, 1, 0, 0, 0, 1];
  for (let sweep = 0; sweep < 50; sweep++) {
    const off = a[1] * a[1] + a[2] * a[2] + a[5] * a[5];
    if (off < 1e-30) break;
    for (const [p, q] of [[0, 1], [0, 2], [1, 2]] as const) {
      const apq = a[p * 3 + q];
      if (Math.abs(apq) < 1e-30) continue;
      const theta = (a[q * 3 + q] - a[p * 3 + p]) / (2 * apq);
      const t = Math.sign(theta || 1) / (Math.abs(theta) + Math.sqrt(theta * theta + 1));
      const c = 1 / Math.sqrt(t * t + 1), s = t * c;
      for (let k = 0; k < 3; k++) {
        const akp = a[k * 3 + p], akq = a[k * 3 + q];
        a[k * 3 + p] = c * akp - s * akq; a[k * 3 + q] = s * akp + c * akq;
      }
      for (let k = 0; k < 3; k++) {
        const apk = a[p * 3 + k], aqk = a[q * 3 + k];
        a[p * 3 + k] = c * apk - s * aqk; a[q * 3 + k] = s * apk + c * aqk;
      }
      for (let k = 0; k < 3; k++) {
        const vkp = v[k * 3 + p], vkq = v[k * 3 + q];
        v[k * 3 + p] = c * vkp - s * vkq; v[k * 3 + q] = s * vkp + c * vkq;
      }
    }
  }
  const order = [0, 1, 2].sort((i, j) => a[i * 3 + i] - a[j * 3 + j]);
  const k = order[0];
  return { vector: new THREE.Vector3(v[k], v[3 + k], v[6 + k]).normalize(), middle: a[order[1] * 3 + order[1]] };
}

/** The least-squares plane through `points`: its centroid and normal, or null when they do not span a plane. */
function fitPlane(points: readonly THREE.Vector3[]): { point: THREE.Vector3; normal: THREE.Vector3 } | null {
  const c = new THREE.Vector3();
  for (const p of points) c.add(p);
  c.multiplyScalar(1 / points.length);
  const m = [0, 0, 0, 0, 0, 0, 0, 0, 0];
  for (const p of points) {
    const d = [p.x - c.x, p.y - c.y, p.z - c.z];
    for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) m[i * 3 + j] += d[i] * d[j] / points.length;
  }
  const { vector, middle } = smallestEigen(m);
  // the hits must spread at least a centimetre both ways across the face
  return middle > 1e-4 ? { point: c, normal: vector } : null;
}

function measure(root: THREE.Object3D, span: EraCassetteSpan): Measured | null {
  if (span.body.count !== 36) return null;
  const pos = span.mesh.geometry.getAttribute('position');
  const toRoot = new THREE.Matrix4().copy(root.matrixWorld).invert().multiply(span.mesh.matrixWorld);
  const start = span.body.start;
  const front = faceCentre(pos, toRoot, start + FRONT), backCentre = faceCentre(pos, toRoot, start + BACK);
  const centre = front.clone().add(backCentre).multiplyScalar(0.5);
  const outward = front.clone().sub(backCentre);
  // the back face's corners a, b, c, d in the order they bound it
  const at = (k: number) => new THREE.Vector3().fromBufferAttribute(pos, start + BACK + k).applyMatrix4(toRoot);
  const [a, b, c, d] = [at(0), at(1), at(4), at(2)];
  const normal = b.clone().sub(a).cross(d.clone().sub(a));
  if (!(outward.length() > 1e-4) || !(normal.length() > 1e-8)) return null;
  normal.normalize();
  if (normal.dot(outward) < 0) normal.negate();
  const samples: THREE.Vector3[] = [];
  for (const s of GRID) for (const t of GRID) {
    samples.push(new THREE.Vector3()
      .addScaledVector(a, (1 - s) * (1 - t)).addScaledVector(b, s * (1 - t))
      .addScaledVector(c, s * t).addScaledVector(d, (1 - s) * t));
  }
  return { span, key: `${span.cluster}#${span.serial}`, centre, backCentre, normal, depth: outward.dot(normal), samples };
}

function read(S: Surfaces, m: Measured): Read {
  const { T } = S;
  const reach = m.centre.distanceTo(m.samples[0]) * 1.5 + SEAT_REACH_BACK_M + SEAT_REACH_FRONT_M;
  const candidates = near(T, m.centre, reach);
  const down = m.normal.clone().negate();
  const out: Read = { intrusion: new Map(), hits: 0, touching: 0, inside: false, first: [], behind: [] };
  for (const p of m.samples) {
    _w.copy(p).addScaledVector(m.normal, SEAT_REACH_FRONT_M);
    const tagged = rayHits(T, candidates, _w, down, SEAT_REACH_FRONT_M + SEAT_REACH_BACK_M);
    const gaps = tagged.map((h) => h.t - SEAT_REACH_FRONT_M);
    // a closed body's crossings along the ray pair up as entry and exit (the ray starts in front of the cassette, outside
    // it): the part of each interval inside the cassette's depth [-depth, 0] is how far that body runs into it
    const crossings = new Map<number, number[]>();
    for (const h of tagged) {
      const mesh = S.owner[h.o / 9];
      if (S.meshes[mesh].role === 'armor') continue;
      const list = crossings.get(mesh) ?? crossings.set(mesh, []).get(mesh)!;
      // a ray through an edge two of the body's triangles share meets it once, not twice
      if (list.length && h.t - SEAT_REACH_FRONT_M - list[list.length - 1] < SEAM_M) continue;
      list.push(h.t - SEAT_REACH_FRONT_M);
    }
    for (const [mesh, list] of crossings) {
      let deepest = 0, middle = 0;
      for (let k = 0; k + 1 < list.length; k += 2) {
        const from = Math.max(list[k], -m.depth), to = Math.min(list[k + 1], 0);
        if (to - from > deepest) { deepest = to - from; middle = (from + to) / 2; }
      }
      if (deepest <= SEAT_TOUCH_M) continue;
      const was = out.intrusion.get(mesh);
      const at = !was || deepest > was.depth ? p.clone().addScaledVector(m.normal, -middle) : was.at;
      out.intrusion.set(mesh, { depth: Math.max(was?.depth ?? 0, deepest), rays: (was?.rays ?? 0) + 1, at });
    }
    if (!gaps.length) continue;
    out.hits++;
    out.first.push(gaps[0]);
    if (gaps.some((g) => Math.abs(g) <= SEAT_TOUCH_M)) out.touching++;
    if (gaps.some((g) => g < -SEAT_TOUCH_M && g >= -m.depth - SEAT_TOUCH_M)) out.inside = true;
    // the surface a cassette would seat on faces it: past the back of a body (where a ray leaves it) to the next one
    const back = tagged.find((h) => h.facing && h.t - SEAT_REACH_FRONT_M > SEAT_TOUCH_M);
    if (back) out.behind.push(p.clone().addScaledVector(m.normal, SEAT_REACH_FRONT_M - back.t));
  }
  return out;
}

/** Each turned sample's gap (m, positive: it stands off) to the first drawn surface its ray meets at or behind the
 *  cassette's front face along the turned normal, when that surface faces it: the drawn surface it seats on, never one in
 *  front of it and never the back of a body. */
function recast(S: Surfaces, m: Measured, samples: readonly THREE.Vector3[], normal: THREE.Vector3): number[] {
  const reach = m.centre.distanceTo(m.samples[0]) * 1.5 + SEAT_REACH_BACK_M + SEAT_REACH_FRONT_M;
  const candidates = near(S.T, m.centre, reach);
  const down = normal.clone().negate(), out: number[] = [];
  for (const p of samples) {
    _w.copy(p).addScaledVector(normal, SEAT_REACH_FRONT_M);
    const hit = rayHits(S.T, candidates, _w, down, SEAT_REACH_FRONT_M + SEAT_REACH_BACK_M)
      .find((h) => h.facing && h.t - SEAT_REACH_FRONT_M >= -m.depth);
    if (hit) out.push(hit.t - SEAT_REACH_FRONT_M);
  }
  return out;
}

const shellsOf = (root: THREE.Object3D, groups: EraSeatGroups) => ({
  hull: surfaceTriangles(root, groups.hullG, groups.turretG, groups.eraSpans),
  turret: surfaceTriangles(root, groups.turretG, groups.gunG, groups.eraSpans),
});

const seatPlaneOf = (groups: EraSeatGroups): TurretSeatPlane | null =>
  turretSeatPlane(combatAnatomyCalibration(groups.specId)?.turretRing, groups.turretG.userData as TurretSeatLimits);

/** How far a cassette's body lies under the turret seat plane at its worst corner (m; 0 when over it). */
function underSeatPlane(span: EraCassetteSpan, plane: TurretSeatPlane, hullInverse: THREE.Matrix4): number {
  const toHull = hullInverse.clone().multiply(span.mesh.matrixWorld);
  const pos = span.mesh.geometry.getAttribute('position');
  let under = 0;
  for (let i = span.body.start; i < span.body.start + span.body.count; i++) {
    _v.fromBufferAttribute(pos, i).applyMatrix4(toHull);
    under = Math.max(under, plane.planeAt(Math.max(plane.keepR, Math.hypot(_v.x - plane.cx, _v.z - plane.cz))) - _v.y);
  }
  return under;
}

/**
 * Contact first, on the build as merged (before the turret seat): each cassette's class, and the 'off' ones for
 * seatEraCassettes to seat from their as-built bytes. Each unseated turret cassette is named with how
 * far it lies under the turret seat plane, read here, before the seat bends it (278).
 */
export function classifyEraCassettes(root: THREE.Object3D, spans: readonly EraCassetteSpan[], groups: EraSeatGroups):
  EraSeatPlan & { unseated: EraSeatCensus['unseated'] } {
  const plan: EraSeatPlan & { unseated: EraSeatCensus['unseated'] } = { rows: new Map(), off: [], unseated: [], intrusions: [] };
  if (!spans.length) return plan;
  root.updateMatrixWorld(true);
  const shells = shellsOf(root, groups);
  const seatPlane = seatPlaneOf(groups);
  groups.hullG.updateWorldMatrix(true, false);
  const hullInverse = new THREE.Matrix4().copy(groups.hullG.matrixWorld).invert();
  const named = new Map<string, THREE.Mesh>();
  for (const span of spans) {
    const had = named.get(span.mesh.name);
    if (!span.mesh.name || (had && had !== span.mesh)) {
      throw new Error(`${groups.specId}: ERA cassette ${span.cluster}#${span.serial}: the seat record names its merged mesh, and "${span.mesh.name}" is not one mesh's own name`);
    }
    named.set(span.mesh.name, span.mesh);
  }
  for (const span of spans) {
    const row: EraSeatWorkingRow = { cluster: span.cluster, serial: span.serial, owner: span.owner, mesh: span.mesh.name,
      body: [span.body.start, span.body.count], lid: span.lid ? [span.lid.start, span.lid.count] : null, before: 'shape', action: 'shape',
      hits: 0, touching: 0, gapMinM: null, gapMaxM: null, afterMinM: null, afterMaxM: null, tiltDeg: 0, capped: false,
      wantM: null, moveM: 0, twin: null };
    plan.rows.set(span, row);
    const m = measure(root, span);
    if (!m) continue;
    const r = read(shells[span.owner], m);
    row.hits = r.hits; row.touching = r.touching;
    for (const [mesh, { depth, rays, at }] of r.intrusion) {
      const { name, role } = shells[span.owner].meshes[mesh];
      plan.intrusions.push({ key: m.key, mesh: name, role, depthM: depth, rays, at: [at.x, at.y, at.z] });
    }
    row.gapMinM = r.first.length ? Math.min(...r.first) : null;
    row.gapMaxM = r.first.length ? Math.max(...r.first) : null;
    row.before = row.action = r.touching >= SEAT_MIN_HITS ? 'touches'
      : r.touching > 0 || r.inside ? 'straddles'
        : r.behind.length >= SEAT_MIN_HITS ? 'off' : 'unseated';
    if (row.before === 'off') plan.off.push(span);
    if (row.before === 'unseated') {
      plan.unseated.push({ key: m.key, underM: span.owner === 'turret' && seatPlane ? underSeatPlane(span, seatPlane, hullInverse) : 0 });
    }
  }
  return plan;
}

interface Seat {
  m: Measured;
  row: EraSeatWorkingRow;
  surfaces: Surfaces;
  plane: { point: THREE.Vector3; normal: THREE.Vector3 } | null;
  turn: THREE.Quaternion | null;
  move: number | null;
  after: number[];
}

/** The quaternion turning `from` onto `to`, capped at SEAT_TILT_CAP_DEG; with the angle it asked for. */
function cappedTurn(from: THREE.Vector3, to: THREE.Vector3): { turn: THREE.Quaternion; askedDeg: number; appliedDeg: number } {
  const askedDeg = THREE.MathUtils.radToDeg(from.angleTo(to));
  if (askedDeg < SEAT_TILT_MIN_DEG) return { turn: new THREE.Quaternion(), askedDeg, appliedDeg: 0 };
  const axis = from.clone().cross(to).normalize();
  const appliedDeg = Math.min(askedDeg, SEAT_TILT_CAP_DEG);
  return { turn: new THREE.Quaternion().setFromAxisAngle(axis, THREE.MathUtils.degToRad(appliedDeg)), askedDeg, appliedDeg };
}

/**
 * After the turret seat: turn and seat every 'off' cassette of `plan` on the drawn surface behind it, and name the held
 * twin pairs and any seated corner left under the turret seat plane.
 */
export function seatEraCassettes(
  root: THREE.Object3D,
  plan: EraSeatPlan & { unseated: EraSeatCensus['unseated'] },
  groups: EraSeatGroups,
  disposables: { push(geometry: THREE.BufferGeometry): unknown },
  onSeated?: (built: THREE.BufferGeometry, seated: THREE.BufferGeometry) => void,
): EraSeatCensus {
  const census: EraSeatCensus = { rows: [], unseated: plan.unseated, heldPairs: [], clearance: [], intrusions: plan.intrusions, restored278: [] };
  if (!plan.off.length) {
    census.rows = settledRows(plan.rows.values(), groups.specId);
    return census;
  }
  root.updateMatrixWorld(true);
  const shells = shellsOf(root, groups);
  const seats: Seat[] = [];
  for (const span of plan.off) {
    const row = plan.rows.get(span)!;
    const m = measure(root, span)!;
    const r = read(shells[span.owner], m);
    const seat: Seat = { m, row, surfaces: shells[span.owner], plane: null, turn: null, move: null, after: [] };
    seats.push(seat);
    // the turret seat may have brought a surface up to it: then it is no longer off, and it stays as built
    if (r.touching > 0 || r.inside || r.behind.length < SEAT_MIN_HITS) { row.action = 'lostOff'; continue; }
    const plane = fitPlane(r.behind);
    if (!plane) { row.action = 'unseated'; continue; }
    if (plane.normal.dot(m.normal) < 0) plane.normal.negate();
    seat.plane = plane;
  }
  // mirror twins share one fitted normal (the two fits averaged, mirrored in x)
  const twinOf = new Map<Seat, Seat>();
  for (const s of seats) {
    if (twinOf.has(s) || s.m.centre.x <= SEAT_TWIN_TOL_M) continue;
    let twin: Seat | null = null, bestD = SEAT_TWIN_TOL_M;
    for (const o of seats) {
      if (o === s || twinOf.has(o) || o.m.span.owner !== s.m.span.owner || o.m.centre.x >= -SEAT_TWIN_TOL_M) continue;
      const d = Math.hypot(o.m.centre.x + s.m.centre.x, o.m.centre.y - s.m.centre.y, o.m.centre.z - s.m.centre.z);
      if (d <= bestD) { bestD = d; twin = o; }
    }
    if (!twin) continue;
    twinOf.set(s, twin); twinOf.set(twin, s);
    s.row.twin = twin.m.key; twin.row.twin = s.m.key;
    if (s.plane && twin.plane) {
      const mirrored = twin.plane.normal.clone().setX(-twin.plane.normal.x);
      s.plane.normal = s.plane.normal.clone().add(mirrored).normalize();
      twin.plane.normal = s.plane.normal.clone().setX(-s.plane.normal.x);
    }
  }
  // each cassette's own turn and move onto its fitted plane
  for (const s of seats) {
    if (!s.plane) continue;
    const { turn, askedDeg, appliedDeg } = cappedTurn(s.m.normal, s.plane.normal);
    s.row.capped = askedDeg > SEAT_TILT_CAP_DEG;
    s.row.tiltDeg = appliedDeg;
    const turned = s.m.normal.clone().applyQuaternion(turn);
    // the plane sets the turn; the move is read off the drawn surface itself along the turned normal (a curved cheek
    // lies deeper than its fitted plane under some samples: the Challenger 2E's R#5, 9.4 mm in by the plane's move)
    const samples = s.m.samples.map((p) => p.clone().sub(s.m.backCentre).applyQuaternion(turn).add(s.m.backCentre));
    s.after = recast(s.surfaces, s.m, samples, turned);
    if (s.after.length < SEAT_MIN_HITS) { s.row.action = 'lostOff'; continue; }
    const want = Math.min(...s.after) + SEAT_EMBED_M;
    s.row.wantM = want;
    if (Math.abs(want) > SEAT_MAX_MOVE_M) { s.row.action = 'tooFar'; continue; }
    s.turn = appliedDeg > 0 ? turn : null;
    s.move = want;
  }
  // twins: one sign, the smaller move; opposite signs, or a twin not seated, hold both as built and name the pair
  for (const [s, twin] of twinOf) {
    if (s.m.centre.x <= 0) continue;
    if (s.move === null || twin.move === null || Math.sign(s.move) * Math.sign(twin.move) < 0) {
      census.heldPairs.push({ a: s.m.key, b: twin.m.key, wantA: s.row.wantM, wantB: twin.row.wantM });
      for (const one of [s, twin]) if (one.move !== null) { one.move = null; one.turn = null; one.row.action = 'heldByTwin'; }
      continue;
    }
    const shared = Math.abs(s.move) <= Math.abs(twin.move) ? s.move : twin.move;
    s.move = shared; twin.move = shared;
  }
  // apply: one drawn copy per touched mesh, each cassette one rigid motion (the turn about its back-face centre, then the
  // move along its turned normal), carried into its mesh's frame
  const byMesh = new Map<THREE.Mesh, Seat[]>();
  for (const s of seats) {
    if (s.move === null) continue;
    const embedded = s.after.map((g) => g - s.move!);
    s.row.afterMinM = Math.min(...embedded);
    s.row.afterMaxM = Math.max(...embedded);
    s.row.action = 'seated';
    s.row.moveM = s.move;
    (byMesh.get(s.m.span.mesh) ?? byMesh.set(s.m.span.mesh, []).get(s.m.span.mesh)!).push(s);
  }
  for (const [mesh, moves] of byMesh) {
    const built = mesh.geometry as THREE.BufferGeometry;
    const seated = built.clone();
    const position = seated.getAttribute('position') as THREE.BufferAttribute;
    const normalAttr = seated.getAttribute('normal') as THREE.BufferAttribute | undefined;
    const toRoot = new THREE.Matrix4().copy(root.matrixWorld).invert().multiply(mesh.matrixWorld);
    const fromRoot = toRoot.clone().invert();
    for (const s of moves) {
      const turn = s.turn ?? new THREE.Quaternion();
      const turned = s.m.normal.clone().applyQuaternion(turn);
      const b = s.m.backCentre;
      // root frame: x -> R (x - b) + b - turned * move
      const motion = new THREE.Matrix4().makeTranslation(b.x, b.y, b.z)
        .multiply(new THREE.Matrix4().makeRotationFromQuaternion(turn))
        .multiply(new THREE.Matrix4().makeTranslation(-b.x, -b.y, -b.z))
        .premultiply(new THREE.Matrix4().makeTranslation(-turned.x * s.move!, -turned.y * s.move!, -turned.z * s.move!));
      const local = fromRoot.clone().multiply(motion).multiply(toRoot);
      const normalMatrix = new THREE.Matrix3().getNormalMatrix(local);
      for (const part of [s.m.span.body, s.m.span.lid]) {
        if (!part) continue;
        for (let i = part.start; i < part.start + part.count; i++) {
          _v.fromBufferAttribute(position, i).applyMatrix4(local);
          position.setXYZ(i, _v.x, _v.y, _v.z);
          if (normalAttr) {
            _v.fromBufferAttribute(normalAttr, i).applyMatrix3(normalMatrix).normalize();
            normalAttr.setXYZ(i, _v.x, _v.y, _v.z);
          }
        }
      }
    }
    position.needsUpdate = true;
    if (normalAttr) normalAttr.needsUpdate = true;
    seated.computeBoundingBox();
    seated.computeBoundingSphere();
    disposables.push(seated);
    mesh.geometry = seated;
    onSeated?.(built, seated);
  }
  // clearance: no seated turret cassette corner under the turret seat plane (named, never lifted)
  const seatPlane = seatPlaneOf(groups);
  if (seatPlane) {
    groups.hullG.updateWorldMatrix(true, false);
    const hullInverse = new THREE.Matrix4().copy(groups.hullG.matrixWorld).invert();
    for (const s of seats) {
      if (s.m.span.owner !== 'turret' || s.row.action !== 'seated') continue;
      const under = underSeatPlane(s.m.span, seatPlane, hullInverse);
      if (under > SEAT_CLEARANCE_TOL_M) census.clearance.push({ key: s.m.key, underM: under });
    }
  }
  census.rows = settledRows(plan.rows.values(), groups.specId);
  return census;
}

/** One cassette's body and lid spans as [start, count]. */
const spansOf = (s: EraCassetteSpan): [number, number][] => [[s.body.start, s.body.count], ...(s.lid ? [[s.lid.start, s.lid.count] as [number, number]] : [])];

/** Every vertex attribute's bytes over one cassette's spans, as drawn now (its position, normal, uv, colour). */
function drawnBytes(s: EraCassetteSpan, specId: string): Map<string, Uint8Array> {
  const out = new Map<string, Uint8Array>();
  for (const [name, attribute] of Object.entries(s.mesh.geometry.attributes)) {
    if ((attribute as THREE.InterleavedBufferAttribute).isInterleavedBufferAttribute) {
      throw new Error(`${specId}: ERA cassette ${s.cluster}#${s.serial}: interleaved '${name}' (its bytes cannot be kept)`);
    }
    const array = (attribute as THREE.BufferAttribute).array, size = attribute.itemSize * array.BYTES_PER_ELEMENT;
    const bytes = new Uint8Array(array.buffer, array.byteOffset, array.byteLength);
    out.set(name, Uint8Array.from(spansOf(s).flatMap(([start, count]) => [...bytes.subarray(start * size, (start + count) * size)])));
  }
  return out;
}

const sameBytes = (a: Map<string, Uint8Array>, b: Map<string, Uint8Array>): boolean =>
  a.size === b.size && [...a].every(([name, bytes]) => { const o = b.get(name); return !!o && o.length === bytes.length && o.every((v, i) => v === bytes[i]); });

/**
 * Draw each cassette with the given bytes on its mesh's own copy of its geometry (vertex order kept), so the build's
 * followers (ERA cluster ranges and their reset corners, damage ranges) move to the copy. No camouflage projection: the
 * bytes carry their own uv.
 */
function redraw(cassettes: readonly EraCassetteSpan[], bytesOf: (s: EraCassetteSpan) => Map<string, Uint8Array>, specId: string,
  disposables: { push(geometry: THREE.BufferGeometry): unknown }, follow: (built: THREE.BufferGeometry, copy: THREE.BufferGeometry) => void): void {
  const byMesh = new Map<THREE.Mesh, EraCassetteSpan[]>();
  for (const s of cassettes) (byMesh.get(s.mesh) ?? byMesh.set(s.mesh, []).get(s.mesh)!).push(s);
  for (const [mesh, list] of byMesh) {
    const built = mesh.geometry as THREE.BufferGeometry, copy = built.clone();
    for (const s of list) {
      const bytes = bytesOf(s);
      if (bytes.size !== Object.keys(copy.attributes).length) throw new Error(`${specId}: ERA cassette ${s.cluster}#${s.serial}: its mesh's attributes changed`);
      for (const [name, data] of bytes) {
        const attribute = copy.getAttribute(name) as THREE.BufferAttribute | undefined;
        if (!attribute) throw new Error(`${specId}: ERA cassette ${s.cluster}#${s.serial}: its mesh lost '${name}'`);
        const array = attribute.array, size = attribute.itemSize * array.BYTES_PER_ELEMENT;
        const target = new Uint8Array(array.buffer, array.byteOffset, array.byteLength);
        let at = 0;
        for (const [start, count] of spansOf(s)) { target.set(data.subarray(at, at + count * size), start * size); at += count * size; }
        if (at !== data.length) throw new Error(`${specId}: ERA cassette ${s.cluster}#${s.serial}: '${name}' changed its layout`);
        attribute.needsUpdate = true;
      }
    }
    copy.computeBoundingBox();
    copy.computeBoundingSphere();
    disposables.push(copy);
    mesh.geometry = copy;
    follow(built, copy);
  }
}

/**
 * The factory's cassette bookkeeping, one per build: `part` notes each P.eraCluster cassette's body and lid as added,
 * `merged` each part's vertex span in the mesh it merges into (and every ERA part's span: no surface a cassette seats
 * on), `classify` reads contact on the build as merged (classifyEraCassettes) and keeps each 'off' cassette's as-built
 * bytes, and `seat`, after the last per-vertex warp, closes the outcome set: each 'off' cassette's 278 bytes (as the
 * turret seat and the settle left it) are read, it is drawn as built again and seated (seatEraCassettes), and one this
 * pass does not seat is drawn with its 278 bytes. `enabled: false` builds the 278 path (receipts comparing against it).
 */
export function eraCassetteRecorder(specId: string, isEraPart: (part: THREE.BufferGeometry) => boolean, enabled = true) {
  type Draft = Partial<EraCassetteSpan> & Pick<EraCassetteSpan, 'cluster' | 'owner' | 'serial'>;
  const parts = new Map<THREE.BufferGeometry, { cassette: Draft; role: 'body' | 'lid' }>();
  const serials = new Map<string, number>();
  const eraSpans = new Map<THREE.Object3D, [number, number][]>();
  let last: Draft | null = null;
  let seat: { plan: ReturnType<typeof classifyEraCassettes>; groups: EraSeatGroups; asBuilt: Map<EraCassetteSpan, Map<string, Uint8Array>> } | null = null;
  return {
    part(part: THREE.BufferGeometry | null, cluster: string, owner: 'hull' | 'turret', role: 'body' | 'lid'): void {
      if (role === 'body') {
        const serial = serials.get(cluster) ?? 0;
        serials.set(cluster, serial + 1);
        last = { cluster, owner, serial };
      }
      if (part && last) parts.set(part, { cassette: last, role });
    },
    merged(mesh: THREE.Mesh, part: THREE.BufferGeometry, start: number, count: number): void {
      if (count && isEraPart(part)) (eraSpans.get(mesh) ?? eraSpans.set(mesh, []).get(mesh)!).push([start, count]);
      const entry = parts.get(part);
      if (!entry) return;
      if (entry.cassette.mesh && entry.cassette.mesh !== mesh) {
        throw new Error(`${specId}: ERA cassette ${entry.cassette.cluster}#${entry.cassette.serial} merged into two meshes`);
      }
      entry.cassette.mesh = mesh;
      entry.cassette[entry.role] = { start, count };
    },
    classify(root: THREE.Object3D, rigs: Omit<EraSeatGroups, 'specId' | 'eraSpans'>): void {
      const cassettes = [...new Set([...parts.values()].map((entry) => entry.cassette))]
        .filter((cassette): cassette is EraCassetteSpan => !!cassette.mesh && !!cassette.body);
      parts.clear();
      if (!enabled || !cassettes.length) return;
      const groups: EraSeatGroups = { specId, ...rigs, eraSpans: (mesh) => eraSpans.get(mesh) ?? [] };
      const plan = classifyEraCassettes(root, cassettes, groups);
      seat = { plan, groups, asBuilt: new Map(plan.off.map((s) => [s, drawnBytes(s, specId)])) };
    },
    seat(root: THREE.Object3D, disposables: { push(geometry: THREE.BufferGeometry): unknown },
      onSeated: (built: THREE.BufferGeometry, seated: THREE.BufferGeometry) => void,
      follow: (built: THREE.BufferGeometry, copy: THREE.BufferGeometry) => void): EraSeatCensus | null {
      if (!seat) return null;
      const { plan, groups, asBuilt } = seat;
      const drawn278 = new Map(plan.off.map((s) => [s, drawnBytes(s, specId)]));
      const warped = plan.off.filter((s) => !sameBytes(asBuilt.get(s)!, drawn278.get(s)!));
      // seated from where it was built
      redraw(warped, (s) => asBuilt.get(s)!, specId, disposables, follow);
      const census = seatEraCassettes(root, plan, groups, disposables, onSeated);
      // the closed outcome set: one this pass did not seat draws its 278 bytes
      const back = warped.filter((s) => plan.rows.get(s)!.action !== 'seated');
      redraw(back, (s) => drawn278.get(s)!, specId, disposables, follow);
      census.restored278 = back.map((s) => `${s.cluster}#${s.serial}`);
      for (const s of plan.off) {
        if (plan.rows.get(s)!.action === 'seated' || sameBytes(drawnBytes(s, specId), drawn278.get(s)!)) continue;
        throw new Error(`${specId}: ERA cassette ${s.cluster}#${s.serial} ends neither seated nor as the 278 path draws it`);
      }
      return census;
    },
  };
}
