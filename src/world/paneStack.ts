// A regional window's pane stack (local-fps-266): the room's dark at the back of the reveal (house.ts holedPolygon,
// -reveal - 0.004), the unit's pane 1.6 cm in front of it (openings.ts windowUnit, back + 0.012; the craft's leaning
// glass back + 0.02 with its lean and turn) and the frame and glazing bars a further 1-3 cm out (back + frameOut). Past
// about 300 m those gaps are under one step of the scene's 24-bit depth (near 0.5 m: 1.3 cm a step at 330 m), so the
// draw order chose what showed. Three's material order happened to draw the curtain after the dark and the frame after
// the pane; the program-first order (engine/opaqueProgramOrder.ts) drew the dark last, and Urban's distant lit windows
// went dark. Each farther face of a stack now draws in a mesh of its own a fixed count of depth steps behind the faces
// in front of it (a polygon offset in depth units: the same steps at every range): a pane behind its frame one layer,
// the dark behind a framed pane two. So the nearer face wins in any draw order; where nothing stands in front (an open
// doorway, a damage stage's hidden glass) a face draws as before.
import * as THREE from 'three';

/** A face this far or nearer behind another facing its way, overlapping it, is the farther face of their stack. */
export const PANE_STACK_MAX_GAP_M = 0.05;
/** Depth-buffer steps between a stack's layers (one rounding step either way still leaves the nearer face in front). */
export const PANE_STACK_UNITS_PER_LAYER = 2;

/**
 * (hover-build-280) The faces a stack test asks about, indexed once: each triangle's corners, unit normal and centre in one
 * flat array (fifteen numbers a face, a degenerate face left out) and, for every metre cell its box (grown by the gap)
 * meets, the faces there. The test was the build's largest allocator (about 2.6 GB of the blackglass build's 12.8 GB: five
 * vectors, a cloned box and a string key per cell for every triangle, the same `others` indexed again for every pane);
 * paneStackLayers now indexes each list once, and the arithmetic is the vectors' own, in their order.
 */
export interface PaneStackFaces {
  readonly data: Float64Array;
  readonly count: number;
  readonly cells: Map<number, number[]>;
}

// a metre cell's key: exact within +-32 km. A key shared by two cells past that only adds candidates, and a candidate
// counts only when it is within the gap of the face and over it, which puts it in one of the face's own cells anyway.
const CELL_BIAS = 1 << 15, CELL_SPAN = 1 << 16;
const cellKey = (x: number, y: number, z: number) => ((x + CELL_BIAS) * CELL_SPAN + (y + CELL_BIAS)) * CELL_SPAN + (z + CELL_BIAS);

/** Triangle `t` of `src` into `out` at `at` (corners, normal, centre): false for a degenerate one. */
function faceInto(src: ArrayLike<number>, t: number, out: Float64Array, at: number): boolean {
  const o = t * 9;
  const ax = src[o], ay = src[o + 1], az = src[o + 2], bx = src[o + 3], by = src[o + 4], bz = src[o + 5];
  const cx = src[o + 6], cy = src[o + 7], cz = src[o + 8];
  // (b - a) x (c - a), as Vector3.subVectors(...).cross(...)
  const ux = bx - ax, uy = by - ay, uz = bz - az, vx = cx - ax, vy = cy - ay, vz = cz - az;
  let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
  const length = Math.sqrt(nx * nx + ny * ny + nz * nz);
  if (length < 1e-9) return false;
  const inv = 1 / length;
  nx *= inv; ny *= inv; nz *= inv;
  out[at] = ax; out[at + 1] = ay; out[at + 2] = az; out[at + 3] = bx; out[at + 4] = by; out[at + 5] = bz;
  out[at + 6] = cx; out[at + 7] = cy; out[at + 8] = cz; out[at + 9] = nx; out[at + 10] = ny; out[at + 11] = nz;
  const third = 1 / 3;
  out[at + 12] = (((0 + ax) + bx) + cx) * third; out[at + 13] = (((0 + ay) + by) + cy) * third; out[at + 14] = (((0 + az) + bz) + cz) * third;
  return true;
}

/** Visit every metre cell the face at `at` meets, its box grown by the gap. */
function forCells(data: Float64Array, at: number, visit: (key: number) => void): void {
  const g = PANE_STACK_MAX_GAP_M;
  const x0 = Math.floor(Math.min(Math.min(data[at], data[at + 3]), data[at + 6]) - g);
  const y0 = Math.floor(Math.min(Math.min(data[at + 1], data[at + 4]), data[at + 7]) - g);
  const z0 = Math.floor(Math.min(Math.min(data[at + 2], data[at + 5]), data[at + 8]) - g);
  const x1 = Math.floor(Math.max(Math.max(data[at], data[at + 3]), data[at + 6]) + g);
  const y1 = Math.floor(Math.max(Math.max(data[at + 1], data[at + 4]), data[at + 7]) + g);
  const z1 = Math.floor(Math.max(Math.max(data[at + 2], data[at + 5]), data[at + 8]) + g);
  for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) for (let z = z0; z <= z1; z++) visit(cellKey(x, y, z));
}

/** Index `lists` (flat xyz, nine numbers a triangle, one frame) for stackedIn. */
export function paneStackFaces(lists: ReadonlyArray<ArrayLike<number>>): PaneStackFaces {
  let total = 0;
  for (const list of lists) total += Math.floor(list.length / 9);
  const data = new Float64Array(total * 15), cells = new Map<number, number[]>();
  let count = 0;
  for (const list of lists) {
    for (let t = 0; t < Math.floor(list.length / 9); t++) {
      if (!faceInto(list, t, data, count * 15)) continue;
      const face = count++;
      forCells(data, face * 15, (key) => { const at = cells.get(key); if (at) at.push(face); else cells.set(key, [face]); });
    }
  }
  return { data, count, cells };
}

// one scratch set for every test (the test is synchronous)
const triangle = new THREE.Triangle(), closest = new THREE.Vector3(), probe = new THREE.Vector3();
const ownPoints = [0, 1, 2, 3].map(() => new THREE.Vector3()), otherPoints = [0, 1, 2, 3].map(() => new THREE.Vector3());
let seen = new Int32Array(0), seenStamp = 0;

/** A face's centre and its corners drawn a tenth in towards it (a face that only meets the other's edge is not over it). */
function pointsOf(data: Float64Array, at: number, out: THREE.Vector3[]): THREE.Vector3[] {
  const cx = data[at + 12], cy = data[at + 13], cz = data[at + 14];
  out[0].set(cx, cy, cz);
  for (let k = 0; k < 3; k++) {
    const x = data[at + k * 3], y = data[at + k * 3 + 1], z = data[at + k * 3 + 2];
    // Vector3.lerp: v += (centre - v) * 0.1
    out[k + 1].set(x + (cx - x) * 0.1, y + (cy - y) * 0.1, z + (cz - z) * 0.1);
  }
  return out;
}

/** Within 5 mm of the face at `at` (a leaning pane's plane stands a few millimetres off a carried point). */
function insideFace(p: THREE.Vector3, data: Float64Array, at: number): boolean {
  triangle.a.set(data[at], data[at + 1], data[at + 2]);
  triangle.b.set(data[at + 3], data[at + 4], data[at + 5]);
  triangle.c.set(data[at + 6], data[at + 7], data[at + 8]);
  return triangle.closestPointToPoint(p, closest).distanceToSquared(p) < 2.5e-5;
}

/**
 * Which of `subject`'s triangles (flat xyz, nine numbers a triangle) have a triangle of `others` (each flat the same way,
 * in the same frame) facing their way, overlapping them and 0..PANE_STACK_MAX_GAP_M in front of them (`side` 'behind':
 * the subject is the farther face) or behind them ('front': the subject is the nearer face).
 */
export function stacked(subject: ArrayLike<number>, others: ReadonlyArray<ArrayLike<number>>, side: 'behind' | 'front'): boolean[] {
  return stackedIn(subject, others.length ? paneStackFaces(others) : null, side);
}

/** stacked against faces already indexed (paneStackFaces); null: nothing to stand in front. */
export function stackedIn(subject: ArrayLike<number>, others: PaneStackFaces | null, side: 'behind' | 'front'): boolean[] {
  const count = Math.floor(subject.length / 9), out = new Array<boolean>(count).fill(false);
  if (!count || !others || !others.count) return out;
  const { data: od, cells } = others;
  if (seen.length < others.count) { seen = new Int32Array(Math.max(others.count, seen.length * 2)); seenStamp = 0; }
  const own = new Float64Array(15);
  const candidates: number[] = [];
  for (let t = 0; t < count; t++) {
    if (!faceInto(subject, t, own, 0)) continue;
    if (++seenStamp === 0x7fffffff) { seen.fill(0); seenStamp = 1; }
    const stamp = seenStamp;
    candidates.length = 0;
    forCells(own, 0, (key) => {
      const at = cells.get(key);
      if (at) for (const face of at) if (seen[face] !== stamp) { seen[face] = stamp; candidates.push(face); }
    });
    const nx = own[9], ny = own[10], nz = own[11];
    for (const face of candidates) {
      const o = face * 15;
      if (nx * od[o + 9] + ny * od[o + 10] + nz * od[o + 11] < 0.999) continue;
      const gap = nx * (od[o + 12] - own[12]) + ny * (od[o + 13] - own[13]) + nz * (od[o + 14] - own[14]);
      const ahead = side === 'behind' ? gap : -gap;
      if (ahead <= 1e-4 || ahead > PANE_STACK_MAX_GAP_M) continue;
      // overlapping: a point of either carried onto the other's plane lies on it
      const mine = pointsOf(own, 0, ownPoints), theirs = pointsOf(od, o, otherPoints);
      let over = false;
      for (const p of mine) if (insideFace(probe.set(p.x + nx * gap, p.y + ny * gap, p.z + nz * gap), od, o)) { over = true; break; }
      if (!over) for (const p of theirs) if (insideFace(probe.set(p.x + nx * -gap, p.y + ny * -gap, p.z + nz * -gap), own, 0)) { over = true; break; }
      if (over) { out[t] = true; break; }
    }
  }
  return out;
}

/**
 * The layer of each face of a building's pane stacks. A pane behind another face (its frame, a glazing bar, a grille)
 * with nothing but the dark behind it 1, else 0 (a unit laid on a solid face keeps its wall 1.8 cm behind the pane: a
 * pane drawn back would lose to it); the dark behind a pane one more than that pane's.
 */
export function paneStackLayers(panes: ReadonlyArray<ArrayLike<number>>, darks: ReadonlyArray<ArrayLike<number>>,
  others: ReadonlyArray<ArrayLike<number>>): { panes: number[][]; darks: number[][] } {
  const fronts = others.length ? paneStackFaces(others) : null;
  const paneLayers = panes.map((pane) => {
    const framed = stackedIn(pane, fronts, 'behind'), walled = stackedIn(pane, fronts, 'front');
    return framed.map((f, t) => (f && !walled[t] ? 1 : 0));
  });
  const byLayer = [0, 1].map((layer) => panes.map((pane, i) => {
    const out: number[] = [];
    for (let t = 0; t < paneLayers[i].length; t++) if (paneLayers[i][t] === layer) for (let k = 0; k < 9; k++) out.push(pane[t * 9 + k]);
    return out;
  }).filter((list) => list.length));
  const [bare, framedPanes] = byLayer.map((lists) => (lists.length ? paneStackFaces(lists) : null));
  const darkLayers = darks.map((dark) => {
    const behindFramed = stackedIn(dark, framedPanes, 'behind'), behindBare = stackedIn(dark, bare, 'behind');
    return behindFramed.map((framed, t) => (framed ? 2 : behindBare[t] ? 1 : 0));
  });
  return { panes: paneLayers, darks: darkLayers };
}

/**
 * Draw `mesh` (a stack layer's faces in `material`, shared with the bucket's other meshes) `layer` steps behind: its
 * own draws take the offset and give the material back after, so the shared material's other draws, its program and
 * every uniform that drives it (the curtain's night glow) are the bucket's. Shadow passes run neither hook.
 */
export function installPaneStackDepth(mesh: THREE.Mesh, material: THREE.Material, layer: number): void {
  const units = layer * PANE_STACK_UNITS_PER_LAYER;
  const before = mesh.onBeforeRender, after = mesh.onAfterRender;
  let held: [boolean, number, number] | null = null;
  mesh.userData.paneStackLayer = layer;
  mesh.onBeforeRender = function paneStackDepth(renderer, scene, camera, geometry, rendered, group) {
    before.call(this, renderer, scene, camera, geometry, rendered, group);
    if (rendered !== material) return;
    held = [material.polygonOffset, material.polygonOffsetFactor, material.polygonOffsetUnits];
    material.polygonOffset = true;
    material.polygonOffsetFactor = 0;
    material.polygonOffsetUnits = units;
  };
  mesh.onAfterRender = function paneStackDepthDone(renderer, scene, camera, geometry, rendered, group) {
    after.call(this, renderer, scene, camera, geometry, rendered, group);
    if (!held) return;
    [material.polygonOffset, material.polygonOffsetFactor, material.polygonOffsetUnits] = held;
    held = null;
  };
}
