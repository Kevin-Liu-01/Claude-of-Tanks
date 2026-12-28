// src/world/sharedVertices.ts — the town's merged meshes draw each corner once (props-291).
//
// The props' buckets and batches are triangle soup: three vertices a triangle, none shared, because the destruction
// writes them by vertex range (structureDamageSeam.ts spans, crushableClutter.ts pieces) and reads three to a triangle.
// The GPU then ran the vertex shader for every one: at Ruin Spires' chase view 3.6 M vertices, of which 2.0 M differ.
//
// An index over the soup lets it skip the copies and leaves the soup as it is: slot i of the index draws vertex i, or an
// earlier vertex within WINDOW of it that is the same in every attribute, bit for bit. Every span, tag and reader of the
// positions stays right, and the same triangles draw. A write to any attribute range puts the slots that could point into
// it back on their own vertices, so a falling house moves as it did.
import * as THREE from 'three';

/** How far back a slot may point. A corner's copies lie in its own and the next few triangles: 24 slots find 97 % of what
 *  a search of the whole mesh finds, and a write has to release no more than this many slots past its range. */
export const SHARE_WINDOW = 24;
/** The group's meshes to share, by name: the buckets and batches, and the instanced pools. */
const SHARED = ['props-', 'destructible-'];
/** Slots searched between two pauses of a paced build. */
const SLICE = 1 << 17;
/** Under this many vertices a mesh is left alone: nothing to gain. */
const MIN_VERTICES = 600;

/** Each shared attribute's index (a weak table and one module-level setter, never a closure an attribute: see
 *  tools/accessor-closures.selftest.mjs). */
const indexOf = new WeakMap<THREE.BufferAttribute, THREE.BufferAttribute>();

type Bits = { array: Uint32Array | Uint16Array | Uint8Array; size: number };

/** An attribute's bits, so the comparison is exact and never takes two NaNs or the two zeros for each other. */
function bitsOf(attribute: THREE.BufferAttribute): Bits | null {
  const { array, itemSize: size } = attribute;
  if (array.BYTES_PER_ELEMENT === 4) return { array: new Uint32Array(array.buffer, array.byteOffset, array.length), size };
  if (array.BYTES_PER_ELEMENT === 2) return { array: new Uint16Array(array.buffer, array.byteOffset, array.length), size };
  if (array.BYTES_PER_ELEMENT === 1) return { array: new Uint8Array(array.buffer, array.byteOffset, array.length), size };
  return null;
}

/** Give a triangle-soup geometry an index onto its first copies (see above). False when it is not one to share. */
export function* shareVertices(geometry: THREE.BufferGeometry): Generator<void, boolean, void> {
  const position = geometry.getAttribute('position');
  if (geometry.index || !position || position.count < MIN_VERTICES || Object.keys(geometry.morphAttributes).length) return false;
  // (a pool's per-copy streams say nothing of a vertex)
  const attributes = (Object.values(geometry.attributes) as THREE.BufferAttribute[])
    .filter((attribute) => !(attribute as Partial<THREE.InstancedBufferAttribute>).isInstancedBufferAttribute), bits: Bits[] = [];
  for (const attribute of attributes) {
    // (one index an attribute: a stream another geometry already shares by would release only that one)
    const b = attribute.isBufferAttribute && attribute.count === position.count && !indexOf.has(attribute) ? bitsOf(attribute) : null;
    if (!b) return false;
    if (attribute !== position) bits.push(b); // (the search compares the position itself)
  }
  const n = position.count, first = bitsOf(position as THREE.BufferAttribute)!.array;
  const slots = n > 0xffff ? new Uint32Array(n) : new Uint16Array(n);
  // the window's slots by their position's hash, newest first: `last` a hash's newest slot, `before` the one it followed
  const last = new Int32Array(64).fill(-1), before = new Int32Array(SHARE_WINDOW + 1);
  for (let i = 0, p = 0; i < n; i++, p += 3) {
    const x = first[p], y = first[p + 1], z = first[p + 2], end = Math.max(0, i - SHARE_WINDOW);
    const hash = Math.imul(x ^ Math.imul(y, 0x9e3779b1) ^ Math.imul(z, 0x85ebca6b), 0x9e3779b1) >>> 26;
    slots[i] = i;
    search: for (let j = last[hash]; j >= end; j = before[j % (SHARE_WINDOW + 1)]) {
      if (first[j * 3] !== x || first[j * 3 + 1] !== y || first[j * 3 + 2] !== z) continue;
      for (let b = 0; b < bits.length; b++) {
        const { array, size } = bits[b], theirs = j * size, own = i * size;
        for (let k = 0; k < size; k++) if (array[theirs + k] !== array[own + k]) continue search;
      }
      // the copy's own first copy when that is in reach, so a fan of triangles draws one vertex
      slots[i] = i - slots[j] <= SHARE_WINDOW ? slots[j] : j;
      break;
    }
    before[i % (SHARE_WINDOW + 1)] = last[hash];
    last[hash] = i;
    if ((i + 1) % SLICE === 0) yield;
  }
  const index = new THREE.BufferAttribute(slots, 1);
  geometry.setIndex(index);
  geometry.userData.sharedVertices = true;
  for (const attribute of attributes) { indexOf.set(attribute, index); Object.defineProperty(attribute, 'needsUpdate', RELEASE_ON_WRITE); }
  return true;
}

/** Whether a geometry's index is only this module's: its vertices are still a soup, three to a triangle in order. */
export const isSharedSoup = (geometry: THREE.BufferGeometry): boolean => geometry.userData.sharedVertices === true;

/** Share the props group's merged meshes and pools, once every attribute is on them. Only a page that draws them asks
 *  (createPropsAsync): the Node builds read the soup.
 *
 *  `batches`: the batched meshes too. Not where the structures' shader has flat varyings (every tier but the phone's,
 *  structureMask.ts `holes`): Chrome's Metal backend rewrites the index of such a draw into a fresh buffer, a batch is a
 *  draw a part, and at Urban's far view 12 frames in a row took 5 GB of GPU memory and kept it. */
export function* sharePropsVertices(group: THREE.Object3D, batches: boolean): Generator<void, void, void> {
  for (const child of group.children) {
    const mesh = child as THREE.Mesh;
    if (mesh.isMesh && (batches || !(mesh as THREE.BatchedMesh).isBatchedMesh) && SHARED.some((prefix) => mesh.name.startsWith(prefix))) yield* shareVertices(mesh.geometry);
  }
}

/** Put the slots of [from, to) back on their own vertices. */
function release(index: THREE.BufferAttribute, from: number, to: number): void {
  const slots = index.array as Uint32Array | Uint16Array;
  let changed = false;
  for (let i = from; i < to; i++) if (slots[i] !== i) { slots[i] = i; changed = true; }
  if (!changed) return;
  index.addUpdateRange(from, to - from);
  index.needsUpdate = true;
}

/** A write of a shared attribute (three's one signal for it, needsUpdate) puts the slots that may draw the written
 *  vertices back on their own: its ranges and the window past each, or every slot for a write that names no range. */
const RELEASE_ON_WRITE: PropertyDescriptor = {
  configurable: true,
  set(this: THREE.BufferAttribute, value: boolean) {
    if (value !== true) return;
    this.version++;
    const index = indexOf.get(this);
    if (!index) return;
    if (!this.updateRanges.length) { release(index, 0, index.count); return; }
    for (const { start, count } of this.updateRanges) {
      release(index, Math.floor(start / this.itemSize), Math.min(index.count, Math.ceil((start + count) / this.itemSize) + SHARE_WINDOW));
    }
  },
};
