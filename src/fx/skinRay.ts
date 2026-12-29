/**
 * skinRay.ts — the nearest drawn skin of a vehicle along a short ray, for the hit marks (impactDecals.ts).
 * Copyright © 2026 Kevin B. Liu.
 *
 * (waste-292) Every shell that landed cast two rays at the whole vehicle, each testing every triangle of every part it
 * passed, the hidden and the see-through among them, and sorted all it met for the first drawn one: 5 ms a mark, 18 ms in
 * a frame where several landed. Here only a part that may take a mark is read, and of its triangles only those in the
 * blocks the ray passes: BLOCK_TRIANGLES in a row in the geometry's own order, each with its box, made once a geometry
 * and again when its vertices or its index change. The triangles themselves go through three's own Mesh.raycast, so a hit
 * is the one it always gave.
 */
import * as THREE from 'three';

const BLOCK_TRIANGLES = 64;
/** A box is read this much wider (m), so rounding never drops a triangle on its face. */
const SLACK = 1e-4;

interface Blocks {
  readonly position: THREE.BufferAttribute;
  readonly positionVersion: number;
  readonly index: THREE.BufferAttribute | null;
  readonly indexVersion: number;
  /** Corners (index entries, or vertices without an index) the boxes cover. */
  readonly corners: number;
  /** x0, y0, z0, x1, y1, z1 a block. */
  readonly boxes: Float32Array;
}
const blocksOfGeometry = new WeakMap<THREE.BufferGeometry, Blocks>();

/** The geometry's blocks, or null where its vertices move by more than its attributes say (morphs), are streamed every
 *  frame (a running track: a box pass would cost what the test does) or are not plain. */
function blocksOf(mesh: THREE.Mesh): Blocks | null {
  const geometry = mesh.geometry;
  const position = geometry.getAttribute('position') as THREE.BufferAttribute | THREE.InterleavedBufferAttribute | undefined;
  if (!position || !(position as THREE.BufferAttribute).isBufferAttribute || (mesh as Partial<THREE.SkinnedMesh>).isSkinnedMesh) return null;
  const plain = position as THREE.BufferAttribute;
  if (plain.usage !== THREE.StaticDrawUsage || plain.itemSize !== 3 || geometry.morphAttributes.position) return null;
  const index = geometry.index;
  const corners = index ? index.count : plain.count;
  if (corners < BLOCK_TRIANGLES * 6) return null;
  const kept = blocksOfGeometry.get(geometry);
  if (kept && kept.position === plain && kept.positionVersion === plain.version && kept.index === index
    && kept.indexVersion === (index?.version ?? 0) && kept.corners === corners) return kept;
  const perBlock = BLOCK_TRIANGLES * 3;
  const boxes = new Float32Array(Math.ceil(corners / perBlock) * 6);
  const array = plain.array, scale = plain.normalized ? null : array;
  for (let block = 0, at = 0; at < corners; block++) {
    let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity;
    for (const end = Math.min(corners, at + perBlock); at < end; at++) {
      const i = index ? index.array[at] : at;
      const x = scale ? scale[i * 3] : plain.getX(i), y = scale ? scale[i * 3 + 1] : plain.getY(i), z = scale ? scale[i * 3 + 2] : plain.getZ(i);
      if (x < x0) x0 = x; if (x > x1) x1 = x;
      if (y < y0) y0 = y; if (y > y1) y1 = y;
      if (z < z0) z0 = z; if (z > z1) z1 = z;
    }
    boxes.set([x0 - SLACK, y0 - SLACK, z0 - SLACK, x1 + SLACK, y1 + SLACK, z1 + SLACK], block * 6);
  }
  const blocks: Blocks = { position: plain, positionVersion: plain.version, index, indexVersion: index?.version ?? 0, corners, boxes };
  blocksOfGeometry.set(geometry, blocks);
  return blocks;
}

const inverse = new THREE.Matrix4();
const from = new THREE.Vector3(), to = new THREE.Vector3(), sphere = new THREE.Sphere(), sphereHit = new THREE.Vector3();

/** Whether the ray's reach meets the part's bounding sphere, as Mesh.raycast asks before it reads a triangle. */
function meetsSphere(mesh: THREE.Mesh, raycaster: THREE.Raycaster): boolean {
  const geometry = mesh.geometry;
  if (geometry.boundingSphere === null) geometry.computeBoundingSphere();
  sphere.copy(geometry.boundingSphere!).applyMatrix4(mesh.matrixWorld);
  const { ray, far } = raycaster;
  if (sphere.containsPoint(ray.origin)) return true;
  return ray.intersectSphere(sphere, sphereHit) !== null && ray.origin.distanceToSquared(sphereHit) <= far * far;
}

/** Whether the segment from..to meets the box at `o` of `boxes`. */
function segmentMeets(boxes: Float32Array, o: number): boolean {
  let t0 = 0, t1 = 1;
  for (let axis = 0; axis < 3; axis++) {
    const a = axis === 0 ? from.x : axis === 1 ? from.y : from.z, d = (axis === 0 ? to.x : axis === 1 ? to.y : to.z) - a;
    const lo = boxes[o + axis], hi = boxes[o + axis + 3];
    if (Math.abs(d) < 1e-12) { if (a < lo || a > hi) return false; continue; }
    const p = (lo - a) / d, q = (hi - a) / d;
    t0 = Math.max(t0, Math.min(p, q)); t1 = Math.min(t1, Math.max(p, q));
    if (t0 > t1) return false;
  }
  return true;
}

/** mesh.raycast(raycaster, out) (near 0), reading only the triangles in blocks the ray's reach passes. */
export function raycastBlocks(mesh: THREE.Mesh, raycaster: THREE.Raycaster, out: THREE.Intersection[]): void {
  if (mesh.raycast !== THREE.Mesh.prototype.raycast) { mesh.raycast(raycaster, out); return; }
  if (!mesh.geometry || !meetsSphere(mesh, raycaster)) return;
  const blocks = blocksOf(mesh);
  if (!blocks) { mesh.raycast(raycaster, out); return; }
  inverse.copy(mesh.matrixWorld).invert();
  from.copy(raycaster.ray.origin).applyMatrix4(inverse);
  raycaster.ray.at(raycaster.far, to).applyMatrix4(inverse);
  const { drawRange } = mesh.geometry, { start, count } = drawRange;
  if (start % 3 || (Array.isArray(mesh.material) && mesh.geometry.groups.some((group) => group.start % 3))) { mesh.raycast(raycaster, out); return; }
  const { boxes, corners } = blocks, perBlock = BLOCK_TRIANGLES * 3, end = Math.min(corners, start + count);
  try {
    for (let block = 0, n = boxes.length / 6; block < n; block++) {
      if (!segmentMeets(boxes, block * 6)) continue;
      const first = block;
      while (block + 1 < n && segmentMeets(boxes, (block + 1) * 6)) block++;
      const at = Math.max(start, first * perBlock), stop = Math.min(end, (block + 1) * perBlock);
      if (stop <= at) continue;
      drawRange.start = at; drawRange.count = stop - at;
      mesh.raycast(raycaster, out);
    }
  } finally { drawRange.start = start; drawRange.count = count; }
}

const hits: THREE.Intersection[] = [];

/**
 * The first hit along the raycaster's ray on a part under `node` that `takesMark` accepts, by its distance (the parts'
 * order in the graph between equals, as Raycaster.intersectObject sorts them). A hidden part hides what hangs on it.
 */
export function nearestSkin(node: THREE.Object3D, raycaster: THREE.Raycaster,
  takesMark: (object: THREE.Object3D) => object is THREE.Mesh): THREE.Intersection<THREE.Mesh> | null {
  let nearest: THREE.Intersection | null = null;
  const read = (object: THREE.Object3D): void => {
    if (object.layers.test(raycaster.layers) && takesMark(object)) {
      hits.length = 0;
      raycastBlocks(object, raycaster, hits);
      for (const hit of hits) if (!nearest || hit.distance < nearest.distance) nearest = hit;
    }
    for (const child of object.children) if (child.visible) read(child);
  };
  read(node);
  hits.length = 0;
  return nearest as THREE.Intersection<THREE.Mesh> | null;
}
