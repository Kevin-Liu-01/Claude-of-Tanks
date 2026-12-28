/**
 * areaRuns.ts (2026-12-28, props-cull-292): a merged mesh drawn only where the camera looks.
 *
 * The props merge every piece of a material over the whole map into one mesh, so one house in view drew every house, in the
 * colour pass and in every shadow cascade. The mesh stays one mesh. Its pieces are laid in the merge by 48 m cells, along a
 * curve that keeps neighbours in place neighbours in the buffer, and this record keeps each cell's box and its vertices.
 * renderLayers.ts asks it at each draw which stretches of the buffer meet the camera then drawing (the player's, a cascade's,
 * a second pane's, the minimap's) and draws those by three's own draw range: same program, same buffers, nothing written.
 *
 * A stretch out of view is skipped only when it holds more than AREA_GAP_TRIANGLES: that is the price of one more draw call.
 * The choice is made afresh at every draw, so there is no last answer to show at a cut.
 */
import { Frustum, Matrix4, type BufferGeometry, type Camera } from 'three';

export const AREA_CELL_M = 48;
export const AREA_GAP_TRIANGLES = 6000;
/** Round a cell's pieces, metres: what a surface hook moves a vertex (a wall's settling), a crushed heap's skirt. */
const PAD_M = 1;

const vertexCount = (piece: BufferGeometry): number => piece.index?.count ?? piece.getAttribute('position').count;
const cellOf = (low: number, high: number): number => Math.floor((low + high) / 2 / AREA_CELL_M) + 0x4000;

/** The cell's place along a Hilbert curve over a 32768-cell square. */
function alongCurve(x: number, y: number): number {
  let place = 0;
  for (let s = 0x4000; s > 0; s >>= 1) {
    const rx = (x & s) > 0 ? 1 : 0, ry = (y & s) > 0 ? 1 : 0;
    place += s * s * ((3 * rx) ^ ry);
    if (ry) continue;
    if (rx) { x = 0x7fff - x; y = 0x7fff - y; }
    const t = x; x = y; y = t;
  }
  return place;
}

export interface StructureReach { foot: number; top: number; low: [x: number, z: number]; high: [x: number, z: number]; topples: boolean }
type Reaches = ReadonlyMap<number, StructureReach>;
const reachOf = (piece: BufferGeometry, reaches: Reaches): StructureReach | undefined => reaches.get(piece.userData.structureIdx as number);

/** A piece's cell: its structure's where it belongs to one. Boards and tiles of one building share planes, and where two do
 * the one drawn last is seen: a building's pieces stay together, in the order they came. */
function placeOf(piece: BufferGeometry, reaches: Reaches): number {
  if (!piece.boundingBox) piece.computeBoundingBox();
  const box = piece.boundingBox!, reach = reachOf(piece, reaches);
  if (reach) return alongCurve(cellOf(reach.low[0], reach.high[0]), cellOf(reach.low[1], reach.high[1]));
  return box.isEmpty() ? 0 : alongCurve(cellOf(box.min.x, box.max.x), cellOf(box.min.z, box.max.z));
}

/** The pieces cell by cell along the curve, in the order they came within a cell. */
export function orderByArea(pieces: readonly BufferGeometry[], reaches: Reaches): BufferGeometry[] {
  return pieces.map((piece) => ({ piece, place: placeOf(piece, reaches) })).sort((a, b) => a.place - b.place).map(({ piece }) => piece);
}

/** Where each structure (userData.structureIdx) stands, how low and how high, over all its pieces in every bucket, and whether it
 * can go over sideways (toppleHinge.ts canTopple). */
export function structureReaches(lists: Iterable<readonly BufferGeometry[]>, topples: (structureIdx: number) => boolean): Map<number, StructureReach> {
  const reaches = new Map<number, StructureReach>();
  for (const list of lists) for (const piece of list) {
    const id: unknown = piece.userData.structureIdx;
    if (typeof id !== 'number') continue;
    if (!piece.boundingBox) piece.computeBoundingBox();
    const box = piece.boundingBox!, { min, max } = box;
    if (box.isEmpty()) continue;
    const reach = reaches.get(id);
    if (!reach) { reaches.set(id, { foot: min.y, top: max.y, low: [min.x, min.z], high: [max.x, max.z], topples: topples(id) }); continue; }
    reach.foot = Math.min(reach.foot, min.y); reach.top = Math.max(reach.top, max.y);
    reach.low = [Math.min(reach.low[0], min.x), Math.min(reach.low[1], min.z)]; reach.high = [Math.max(reach.high[0], max.x), Math.max(reach.high[1], max.z)];
  }
  return reaches;
}

const clip = new Matrix4(), lastClip = new Matrix4(), frustum = new Frustum();
let lastSystem: number | undefined, lastReversed: boolean | undefined, frustumRead = false;

/** The camera's frustum in the mesh's own space (kept while the next mesh asks for the same one). */
function readFrustum(camera: Camera, world: Matrix4): void {
  const { coordinateSystem, reversedDepth } = camera as Camera & { reversedDepth?: boolean };
  clip.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).multiply(world);
  if (frustumRead && coordinateSystem === lastSystem && reversedDepth === lastReversed && clip.equals(lastClip)) return;
  frustum.setFromProjectionMatrix(clip, coordinateSystem, reversedDepth);
  lastClip.copy(clip);
  lastSystem = coordinateSystem; lastReversed = reversedDepth; frustumRead = true;
}

export class AreaRuns {
  /** The vertices the record covers: a geometry that holds another number is not the one it was made for. */
  readonly vertices: number;
  /** The stretches the last select() chose: `starts[i]`, `counts[i]`. */
  readonly starts: Int32Array;
  readonly counts: Int32Array;
  /** Has the mesh been in a shadow map yet (renderLayers.ts)? */
  castOnce = false;
  /** Per cell: its box, x y z low then high, and the end of its vertices. */
  private readonly boxes: Float64Array;
  private readonly ends: Int32Array;

  constructor(boxes: Float64Array, ends: Int32Array) {
    this.boxes = boxes;
    this.ends = ends;
    this.vertices = ends[ends.length - 1];
    this.starts = new Int32Array(ends.length);
    this.counts = new Int32Array(ends.length);
  }

  /** How many stretches `camera` needs, or -1 for the whole mesh: a camera whose view one frustum does not say. */
  // hot-path: every draw of a merged props mesh, in every pass
  select(camera: Camera, world: Matrix4): number {
    const kind = camera as Camera & { isPerspectiveCamera?: boolean; isOrthographicCamera?: boolean; isArrayCamera?: boolean };
    if (kind.isArrayCamera || !(kind.isPerspectiveCamera || kind.isOrthographicCamera)) return -1;
    readFrustum(camera, world);
    const { planes } = frustum, { boxes, ends, starts, counts } = this;
    let runs = 0, first = 0, drawnTo = 0;
    for (let c = 0; c < ends.length; c++) {
      const b = c * 6, end = ends[c];
      let inside = true;
      for (let p = 0; p < 6 && inside; p++) {
        const { normal, constant } = planes[p];
        // (written so that a plane that is not a number keeps the cell)
        inside = !(normal.x * boxes[normal.x > 0 ? b + 3 : b] + normal.y * boxes[normal.y > 0 ? b + 4 : b + 1]
          + normal.z * boxes[normal.z > 0 ? b + 5 : b + 2] + constant < 0);
      }
      if (inside) {
        if (runs > 0 && first - drawnTo <= AREA_GAP_TRIANGLES * 3) counts[runs - 1] = end - starts[runs - 1];
        else { starts[runs] = first; counts[runs] = end - first; runs++; }
        drawnTo = end;
      }
      first = end;
    }
    return runs;
  }
}

/**
 * The record of a mesh merged from `pieces` in this order (orderByArea's), or null where nothing could ever be skipped. A
 * structure's cell reaches down to its foot (a roof falls), and a shaft's as far sideways as it stands high (it topples).
 */
export function areaRunsOf(pieces: readonly BufferGeometry[], reaches: Reaches): AreaRuns | null {
  const boxes: number[] = [], ends: number[] = [];
  let place = NaN, total = 0;
  for (const piece of pieces) {
    const count = vertexCount(piece);
    if (count % 3) return null; // a triangle across two pieces
    const at = placeOf(piece, reaches), box = piece.boundingBox!;
    total += count;
    if (at !== place) { boxes.push(Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity); ends.push(total); place = at; }
    ends[ends.length - 1] = total;
    if (box.isEmpty()) continue;
    const reach = reachOf(piece, reaches);
    const side = PAD_M + (reach?.topples ? reach.top - reach.foot : 0), b = boxes.length - 6;
    boxes[b] = Math.min(boxes[b], box.min.x - side); boxes[b + 3] = Math.max(boxes[b + 3], box.max.x + side);
    boxes[b + 1] = Math.min(boxes[b + 1], (reach ? reach.foot : box.min.y) - PAD_M); boxes[b + 4] = Math.max(boxes[b + 4], box.max.y + PAD_M);
    boxes[b + 2] = Math.min(boxes[b + 2], box.min.z - side); boxes[b + 5] = Math.max(boxes[b + 5], box.max.z + side);
  }
  if (ends.length < 2 || total <= AREA_GAP_TRIANGLES * 3) return null;
  return new AreaRuns(Float64Array.from(boxes), Int32Array.from(ends));
}
