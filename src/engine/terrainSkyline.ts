/**
 * terrainSkyline.ts (2026-12-21, occlusion-cull-287): "is this upright cylinder wholly behind the ground?", answered only
 * when it is certain.
 *
 * The heights are the MOUNTED terrain chunks' own vertices (whatever LOD each chunk draws, craters included), reduced to
 * the lowest vertex of every quad a cell touches, so a cell never stands higher than the ground drawn there: a coarse LOD
 * that cuts a crest off, or a crater, lowers the cell with it. Three wider minima of those cells answer for a whole disc.
 *
 * The test walks from the eye to the cylinder. At a distance s along the axis, every sight line to any point of the
 * cylinder passes within s * R / near of it and no higher than eye + s * steepest, where near is the cylinder's nearest
 * reach along the axis and steepest the largest climb per metre to its top. If the lowest ground of that disc stands above
 * that height, each of those sight lines is already under the drawn surface, so it crossed it on the way and the ground
 * is what the pixel shows. (The cylinder is asked strip by strip, each strip's disc the narrower.) No sampling error can
 * hide a visible object; a missed crest only draws one.
 *
 * A chunk whose mounted geometry changed is re-read a few a frame; until it and its neighbours are current they hide
 * nothing. No allocation after construction.
 */
import type { BufferGeometry, Mesh, Object3D } from 'three';

/** A terrain chunk as terrain.ts publishes it (group.userData.terrainChunks): rows of CHUNKS from the south-west corner. */
export interface SkylineChunk { mesh: Mesh; cx0: number; cz0: number }

export interface SkylineCylinder { x: number; z: number; radius: number; top: number }

/** Cells a chunk side: two fine quads, one middle quad, half a coarse quad each. */
const CELLS = 48;
/** The minima's half widths, cells: a disc of that many cells round any point of the centre cell. */
const REACH = [1, 2, 4] as const;
/** Chunks re-read a frame; the first half second of a battle and a far camera cut take several. */
const READS_PER_FRAME = 2;
/** The cylinder is asked in this many strips side by side: each may be hidden by a crest of its own. */
const STRIPS = 3;
/** The ground must stand this much over the highest sight line, metres. */
const CLEAR_M = 0.05;

export interface TerrainSkyline {
  /** Follow the chunks the terrain has mounted; call once before a frame's tests. */
  sync(): void;
  /** `liftM` reads the ground that much higher than it is: only a check that breaks the test on purpose passes one. */
  hides(eyeX: number, eyeY: number, eyeZ: number, target: SkylineCylinder, liftM?: number): boolean;
  /** The lowest drawn ground of the disc of `REACH[level]` cells round a point; -Infinity where it is not known. */
  lowest(x: number, z: number, level: number): number;
  readonly current: number;
}

export function createTerrainSkyline(chunks: readonly SkylineChunk[], chunkSize: number): TerrainSkyline | null {
  const side = Math.round(Math.sqrt(chunks.length));
  if (!side || side * side !== chunks.length) return null;
  const n = side * CELLS, cell = chunkSize / CELLS;
  let x0 = Infinity, z0 = Infinity;
  for (const chunk of chunks) { x0 = Math.min(x0, chunk.cx0); z0 = Math.min(z0, chunk.cz0); }
  /** The chunk standing at each place of the grid (the list's own order is the builder's). */
  const at: SkylineChunk[] = [];
  for (const chunk of chunks) at[Math.round((chunk.cz0 - z0) / chunkSize) * side + Math.round((chunk.cx0 - x0) / chunkSize)] = chunk;
  for (let i = 0; i < chunks.length; i++) if (!at[i]) return null;
  const base = new Float32Array(n * n).fill(-Infinity);
  const wide = REACH.map(() => new Float32Array(n * n).fill(-Infinity));
  const rows = new Float32Array((CELLS + 2 * REACH[2]) * (CELLS + 2 * REACH[2]));
  /** The highest of a chunk's cells: a sight line that stays over it cannot be hidden anywhere in the chunk. */
  const peak = new Float32Array(at.length).fill(-Infinity);
  const geometryOf: (BufferGeometry | null)[] = at.map(() => null);
  const versionOf = new Int32Array(at.length).fill(-1);
  /** 1: the chunk's own cells are the drawn ones; 2: its geometry has no lattice we know; `ready`: it and its eight
   * neighbours are current. */
  const own = new Uint8Array(at.length), ready = new Uint8Array(at.length);
  let current = 0, next = 0;

  /** The segments a side of a chunk geometry: (s + 1)^2 surface vertices, then 4 s skirt vertices; 0 for any other. */
  const segmentsOf = (count: number): number => {
    const s = Math.round(Math.sqrt(count + 8) - 3);
    return s > 0 && (s + 1) * (s + 1) + 4 * s === count && (s % CELLS === 0 || CELLS % s === 0) ? s : 0;
  };

  function readChunk(index: number): boolean {
    const geometry = at[index].mesh.geometry;
    const position = geometry.getAttribute('position');
    const segs = position ? segmentsOf(position.count) : 0;
    if (!segs) return false;
    const y = position.array as Float32Array, row = segs + 1;
    peak[index] = -Infinity;
    const cx = (index % side) * CELLS, cz = Math.floor(index / side) * CELLS;
    for (let j = 0; j < CELLS; j++) {
      const v0 = Math.floor(j * segs / CELLS), v1 = Math.ceil((j + 1) * segs / CELLS);
      for (let i = 0; i < CELLS; i++) {
        const u0 = Math.floor(i * segs / CELLS), u1 = Math.ceil((i + 1) * segs / CELLS);
        let low = Infinity;
        for (let v = v0; v <= v1; v++) for (let u = u0; u <= u1; u++) low = Math.min(low, y[(v * row + u) * 3 + 1]);
        if (!Number.isFinite(low)) low = -Infinity;
        base[(cz + j) * n + cx + i] = low;
        peak[index] = Math.max(peak[index], low);
      }
    }
    return true;
  }

  /** The wide minima of a chunk's cells and of the cells round it that its heights reach. */
  function widen(index: number): void {
    const cx = (index % side) * CELLS, cz = Math.floor(index / side) * CELLS;
    for (let level = 0; level < REACH.length; level++) {
      const r = REACH[level], out = wide[level];
      const i0 = Math.max(0, cx - r), i1 = Math.min(n - 1, cx + CELLS - 1 + r);
      const j0 = Math.max(0, cz - r), j1 = Math.min(n - 1, cz + CELLS - 1 + r);
      const w = i1 - i0 + 1;
      // across, then along; past the square's edge nothing is known, so nothing there hides
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
        let low = i - r < 0 || i + r >= n ? -Infinity : Infinity;
        for (let k = Math.max(0, i - r); k <= Math.min(n - 1, i + r); k++) low = Math.min(low, base[j * n + k]);
        rows[(j - j0) * w + i - i0] = low;
      }
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
        let low = j - r < j0 || j + r > j1 ? wideColumn(j, i, r) : Infinity;
        if (low === Infinity) for (let k = j - r; k <= j + r; k++) low = Math.min(low, rows[(k - j0) * w + i - i0]);
        out[j * n + i] = low;
      }
    }
  }
  /** One cell's full window, for the rim whose rows `widen` did not gather. */
  function wideColumn(j: number, i: number, r: number): number {
    if (j - r < 0 || j + r >= n || i - r < 0 || i + r >= n) return -Infinity;
    let low = Infinity;
    for (let b = j - r; b <= j + r; b++) for (let a = i - r; a <= i + r; a++) low = Math.min(low, base[b * n + a]);
    return low;
  }

  function settle(): void {
    current = 0;
    for (let index = 0; index < at.length; index++) {
      const cx = index % side, cz = Math.floor(index / side);
      let all = 1;
      for (let b = Math.max(0, cz - 1); b <= Math.min(side - 1, cz + 1); b++) {
        for (let a = Math.max(0, cx - 1); a <= Math.min(side - 1, cx + 1); a++) all &= own[b * side + a] === 1 ? 1 : 0;
      }
      ready[index] = all;
      current += all;
    }
  }

  function lowestAt(x: number, z: number, level: number): number {
    const i = Math.floor((x - x0) / cell), j = Math.floor((z - z0) / cell);
    if (i < 0 || j < 0 || i >= n || j >= n) return -Infinity;
    return ready[Math.floor(j / CELLS) * side + Math.floor(i / CELLS)] ? wide[level][j * n + i] : -Infinity;
  }

  const drawn = (mesh: Object3D): boolean => mesh.visible && mesh.parent !== null;

  return {
    sync() {
      let moved = false;
      for (let index = 0; index < at.length; index++) {
        const mesh = at[index].mesh, position = mesh.geometry.getAttribute('position');
        const version = position ? (position as { version?: number }).version ?? 0 : -1;
        if (own[index] && (mesh.geometry !== geometryOf[index] || version !== versionOf[index] || !drawn(mesh))) { own[index] = 0; moved = true; }
      }
      for (let step = 0, reads = 0; step < at.length && reads < READS_PER_FRAME; step++) {
        const index = (next + step) % at.length, mesh = at[index].mesh;
        if (own[index] || !drawn(mesh)) continue;
        reads++;
        geometryOf[index] = mesh.geometry;
        versionOf[index] = (mesh.geometry.getAttribute('position') as { version?: number } | undefined)?.version ?? 0;
        own[index] = readChunk(index) ? 1 : 2;
        if (own[index] === 1) widen(index);
        moved = true;
        if (reads === READS_PER_FRAME) next = (index + 1) % at.length;
      }
      if (moved) settle();
    },
    hides(eyeX, eyeY, eyeZ, target, liftM = 0) {
      const dx = target.x - eyeX, dz = target.z - eyeZ;
      const d = Math.sqrt(dx * dx + dz * dz), near = d - target.radius;
      if (!(near > 4 * cell)) return false;
      const rise = target.top - eyeY, steepest = rise > 0 ? rise / near : rise / (d + target.radius);
      const ux = dx / d, uz = dz / d, half = target.radius / STRIPS;
      for (let strip = 0; strip < STRIPS; strip++) {
        // the strip's middle line, `middle` metres to the side at the cylinder's axis, and how far from that line, per
        // metre of s, any sight line into the strip runs (its own half width, and the depth it may be met at)
        const middle = (2 * strip + 1 - STRIPS) * half;
        const spread = half / near + Math.abs(middle) * (1 / near - 1 / d);
        const vx = ux - uz * middle / d, vz = uz + ux * middle / d;
        let hidden = false;
        for (let s = 2 * cell; s < near && !hidden;) {
          const x = eyeX + vx * s, z = eyeZ + vz * s;
          const i = Math.floor((x - x0) / chunkSize), j = Math.floor((z - z0) / chunkSize);
          if (i < 0 || j < 0 || i >= side || j >= side) { s += cell; continue; }
          // where the line leaves this chunk; over the chunk's peak all the way, it is stepped over whole
          const leavesX = vx === 0 ? near : (x0 + (vx > 0 ? i + 1 : i) * chunkSize - eyeX) / vx;
          const leavesZ = vz === 0 ? near : (z0 + (vz > 0 ? j + 1 : j) * chunkSize - eyeZ) / vz;
          const leaves = Math.min(near, leavesX, leavesZ);
          const lowest = eyeY + steepest * (steepest > 0 ? s : leaves) + CLEAR_M;
          if (peak[j * side + i] + liftM <= lowest) { s = Math.max(s + cell, leaves); continue; }
          for (const end = Math.max(s + cell, leaves); s < end && s < near && !hidden; s += cell) {
            const reach = s * spread;
            const level = reach <= REACH[0] * cell ? 0 : reach <= REACH[1] * cell ? 1 : reach <= REACH[2] * cell ? 2 : -1;
            if (level < 0) return false;
            hidden = lowestAt(eyeX + vx * s, eyeZ + vz * s, level) + liftM > eyeY + steepest * s + CLEAR_M;
          }
        }
        if (!hidden) return false;
      }
      return true;
    },
    lowest: lowestAt,
    get current() { return current; },
  };
}
