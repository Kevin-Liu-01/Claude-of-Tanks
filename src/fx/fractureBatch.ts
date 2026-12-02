/**
 * fractureBatch.ts — a struck building's flying bodies drawn as batches (ruinspires-gpu-step-279).
 *
 * On ANGLE Metal the GPU process grows with the separate draw calls a frame makes with one program and keeps what it
 * grew to (the lane's probe5, one bucket program, still drive: 30 meshes drawn at once +2 MB, 120 +487 MB, 240 +975 MB;
 * the same 240 as one InstancedMesh +8 MB, as one BatchedMesh +10 MB). A fracture's bodies are that burst: each a mesh
 * a material of its building's bucket (structureFracture spawn), ~150-250 at once on a house, every one in the main pass
 * and the cascades, so the first fracture of a battle took the GPU process up 0.8-1.1 GB for good (Ruinspires, the level
 * drive's control tripping the browser guard at 10 GB).
 *
 * A draw proxy, not a second owner: the fracture keeps every body mesh as it is — its geometry, its matrix (writePose),
 * its crack, bake, plates and merge — and hands it here when it adds it (adopt). The mesh is parked on PARKED_LAYER (no
 * camera draws it; its matrices still update) and drawn instead as an instance of its geometry in a BatchedMesh, one a
 * material variant, shadow flag and attribute layout, under the same parent (the fx veil: hidden with it). Every sync
 * (each fx update, after the fracture's) compares each adopted mesh with what its instance holds — its world matrix
 * (parent's times its own), visibility, material, shadow flag, geometry and the geometry's attribute versions — and
 * writes only what differs; a mesh out of its parent or whose geometry was disposed leaves its batch. Nothing has to tell
 * the batch that something changed, so nothing can forget to. audit() checks the same in full (the receipts').
 *
 * The batch's material is the world's batching variant of the body's (world.batchVariantOf: its own copy wearing the
 * plain one's hook and program key; three re-resolves a shared material's program at every switch between a batched
 * and a plain draw). A material with no variant (not a props surface, or one a later hook changed) is not adopted: that
 * mesh draws as it is.
 *
 * Under a static shadow root (the settled faces and heaps, round 2): a batch draws a face's custom depth material through
 * its own batching variant, keeps `userData.cotShadowEpoch` (shadowStaticCache.ts casterSignatureParts) moving on every
 * change to it and on every change of its faces' owners' epochs (the mask reshaping their structure: cotShadowEpochOf),
 * so the cached static layer is never stale; a mesh drawing a part of its geometry (a room whose ceilings a fallen roof
 * took by the draw range) is not adopted.
 *
 * Space: deleteGeometry frees an id but not its vertices (three's BatchedMesh appends); a batch compacts (optimize) when
 * a geometry would not fit and half its reserved vertices or more are freed, else it doubles (only while at least half
 * of what it reserved is live: its room stays within four times the most it held at once); a batch with no instance left
 * is disposed (the fracture lies baked: its heaps are meshes of their own). So a battle of fractures holds at most what
 * its largest burst needed, and a churn at one size stops growing.
 */
import * as THREE from 'three';
import { PARKED_LAYER } from '../engine/renderLayers.ts';

export interface FractureBatchOptions {
  /** The group the adopted meshes are children of, and where the batches draw (the fx veil). */
  parent: THREE.Object3D;
  /** A body material's batching variant (patched as the plain one is), or null: the mesh is not adopted. */
  variantOf(material: THREE.Material): THREE.Material | null;
  /** A new batch's room (instances, vertices); doubled on demand. */
  instances?: number;
  vertices?: number;
  /** The batches' name (default 'fx-fracture-bodies'). */
  name?: string;
}

export interface FractureBatchStats {
  adopted: number;
  batches: number;
  instances: number;
  reservedVertices: number;
  usedVertices: number;
  /** Every batch's vertex room (its attribute buffers' size): at most four times the most it held at once. */
  capacityVertices: number;
  grows: number;
  compactions: number;
  disposedBatches: number;
}

export interface FractureBatchAudit {
  adopted: number;
  instances: number;
  problems: string[];
}

export interface FractureBatch {
  /** Draw `mesh` (a child of the parent) through a batch; false: not adoptable (it draws as it is). `warm`: a warm's
   *  caster (one triangle, there to compile the batch's programs): a batch it is the first into is made at the floor
   *  size, not the bodies' room, and grows to that room at once if a body ever joins it. */
  adopt(mesh: THREE.Mesh, warm?: boolean): boolean;
  /** Bring every batch in line with its meshes (each frame, after the meshes changed and before the render). */
  sync(): void;
  /** Every adopted mesh against its instance, and every instance against a mesh: the problems found (none: in step). */
  audit(): FractureBatchAudit;
  stats(): FractureBatchStats;
  /** Every batch gone, every adopted mesh back on its own layers. */
  reset(): void;
}

interface Batch {
  key: string;
  mesh: THREE.BatchedMesh;
  /** The static cache's epoch (shadowStaticCache.ts): moved on every change the cache cannot see in the batch itself. */
  epoch: number;
  live: number;
  reserved: number;
  freed: number;
}

interface Entry {
  mesh: THREE.Mesh;
  layers: number;
  material: THREE.Material;
  variant: THREE.Material;
  /** Its custom depth material and that one's variant (null: three's own depth). */
  depth: THREE.Material | null;
  depthVariant: THREE.Material | null;
  /** Its shadow owner's epoch when last seen (userData.cotShadowEpochOf's cotShadowEpoch; NaN: none). */
  ownerEpoch: number;
  key: string;
  geometry: THREE.BufferGeometry;
  version: number;
  count: number;
  batch: Batch | null;
  geometryId: number;
  instanceId: number;
  matrix: Float64Array;
  visible: boolean;
  disposed: boolean;
  onDispose: () => void;
  /** A warm's caster (adopt's `warm`): a batch it is the first into is made at the floor size. */
  warm: boolean;
}

const _m = new THREE.Matrix4();
const _read = new THREE.Matrix4();

/** The attribute layout a batch is keyed on: names, item sizes, normalisation and array types (an index, or a draw range
 *  short of the whole: not batched). */
export function layoutSignature(geometry: THREE.BufferGeometry): string | null {
  const position = geometry.getAttribute('position');
  if (geometry.getIndex() !== null || !position) return null;
  const range = geometry.drawRange;
  if (range.start !== 0 || (Number.isFinite(range.count) && range.count < position.count)) return null;
  const parts: string[] = [];
  for (const name of Object.keys(geometry.attributes).sort()) {
    const a = geometry.attributes[name] as THREE.BufferAttribute | THREE.InterleavedBufferAttribute;
    const array = (a as THREE.InterleavedBufferAttribute).isInterleavedBufferAttribute ? (a as THREE.InterleavedBufferAttribute).data.array : (a as THREE.BufferAttribute).array;
    parts.push(`${name}:${a.itemSize}:${a.normalized ? 1 : 0}:${array.constructor.name}`);
  }
  return parts.join(',');
}

/** The sum of a geometry's attribute versions (an interleaved attribute's buffer's): a change anywhere moves it. */
function versionOf(geometry: THREE.BufferGeometry): number {
  let v = 0;
  for (const name in geometry.attributes) {
    const a = geometry.attributes[name] as THREE.BufferAttribute | THREE.InterleavedBufferAttribute;
    v += (a as THREE.InterleavedBufferAttribute).isInterleavedBufferAttribute ? (a as THREE.InterleavedBufferAttribute).data.version : (a as THREE.BufferAttribute).version;
  }
  return v;
}

/** The epoch a mesh's shadow owner shows (NaN: none). */
function ownerEpochOf(mesh: THREE.Mesh): number {
  const owner = mesh.userData.cotShadowEpochOf as { userData?: { cotShadowEpoch?: unknown } } | undefined;
  const epoch = owner?.userData?.cotShadowEpoch;
  return typeof epoch === 'number' ? epoch : NaN;
}

export function createFractureBatch(o: FractureBatchOptions): FractureBatch {
  const entries = new Map<THREE.Mesh, Entry>();
  const batchName = o.name ?? 'fx-fracture-bodies';
  const batches = new Map<string, Batch>();
  const firstInstances = Math.max(8, o.instances ?? 256), firstVertices = Math.max(1024, o.vertices ?? 65536);
  // (ruinspires-gpu-step-281) a warm's batch: every warm laid a full-room batch per surface layout (about 80 at a
  // Ruinspires entry, 65,536 vertices each for three), uploaded in its first frames beside the world's own
  const WARM_INSTANCES = 8, WARM_VERTICES = 1024;
  const counts = { grows: 0, compactions: 0, disposedBatches: 0 };

  function keyOf(variant: THREE.Material, depthVariant: THREE.Material | null, castShadow: boolean, signature: string): string {
    return `${variant.uuid}|${depthVariant?.uuid ?? '-'}|${castShadow ? 1 : 0}|${signature}`;
  }
  const bump = (b: Batch): void => { b.epoch++; b.mesh.userData.cotShadowEpoch = b.epoch; };

  function batchFor(e: Entry, warm: boolean): Batch {
    let b = batches.get(e.key);
    if (b) return b;
    const mesh = warm ? new THREE.BatchedMesh(WARM_INSTANCES, WARM_VERTICES, 0, e.variant)
      : new THREE.BatchedMesh(firstInstances, firstVertices, 0, e.variant);
    mesh.name = batchName;
    if (e.depthVariant) mesh.customDepthMaterial = e.depthVariant;
    mesh.userData.cotShadowEpoch = 0;
    mesh.castShadow = e.mesh.castShadow;
    mesh.receiveShadow = e.mesh.receiveShadow;
    mesh.matrixAutoUpdate = false;
    // the bodies fly: the batch's own sphere would be stale; each instance is culled by its own (its geometry's, moved)
    mesh.frustumCulled = false;
    mesh.perObjectFrustumCulled = true;
    b = { key: e.key, mesh, epoch: 0, live: 0, reserved: 0, freed: 0 };
    batches.set(e.key, b);
    o.parent.add(mesh);
    return b;
  }

  /** Room for `vertices` more in `b`: compacted when half its reserve is freed, else doubled (a warm's batch: grown to
   *  the bodies' room at once, not doubled up to it a step a body). */
  function makeRoom(b: Batch, vertices: number): void {
    if (b.mesh.unusedVertexCount < vertices && b.freed > 0 && b.freed * 2 >= b.reserved) {
      b.mesh.optimize();
      b.reserved -= b.freed;
      b.freed = 0;
      counts.compactions++;
    }
    if (b.mesh.unusedVertexCount < vertices) {
      // (reserved counts every geometry placed since the last compaction, the freed holes among them)
      const max = b.reserved + b.mesh.unusedVertexCount;
      b.mesh.setGeometrySize(Math.max(max * 2, max + vertices, firstVertices), 0);
      counts.grows++;
    }
    if (b.mesh.instanceCount >= b.mesh.maxInstanceCount) {
      b.mesh.setInstanceCount(Math.max(b.mesh.maxInstanceCount * 2, firstInstances));
      counts.grows++;
    }
  }

  function worldMatrix(mesh: THREE.Mesh): THREE.Matrix4 {
    return mesh.parent ? _m.multiplyMatrices(mesh.parent.matrixWorld, mesh.matrix) : _m.copy(mesh.matrix);
  }

  function place(e: Entry): void {
    const b = batchFor(e, e.warm);
    e.count = e.geometry.getAttribute('position').count;
    makeRoom(b, e.count);
    e.geometryId = b.mesh.addGeometry(e.geometry);
    e.instanceId = b.mesh.addInstance(e.geometryId);
    e.version = versionOf(e.geometry);
    const m = worldMatrix(e.mesh);
    b.mesh.setMatrixAt(e.instanceId, m);
    e.matrix.set(m.elements);
    e.visible = e.mesh.visible;
    b.mesh.setVisibleAt(e.instanceId, e.visible);
    b.live++;
    b.reserved += e.count;
    e.batch = b;
    e.ownerEpoch = ownerEpochOf(e.mesh);
    bump(b);
  }

  function unplace(e: Entry): void {
    const b = e.batch;
    if (!b) return;
    b.mesh.deleteGeometry(e.geometryId);
    b.live--;
    b.freed += e.count;
    e.batch = null;
    bump(b);
    if (b.live === 0) {
      b.mesh.removeFromParent();
      b.mesh.dispose();
      batches.delete(b.key);
      counts.disposedBatches++;
    }
  }

  function release(e: Entry): void {
    unplace(e);
    e.geometry.removeEventListener('dispose', e.onDispose);
    e.mesh.layers.mask = e.layers;
    entries.delete(e.mesh);
  }

  /** The entry's batch key now, or null (no longer adoptable as it stands: released to draw as it is). */
  function currentKey(e: Entry): string | null {
    const material = e.mesh.material;
    if (Array.isArray(material)) return null;
    if (material !== e.material) {
      const variant = o.variantOf(material);
      if (!variant) return null;
      e.material = material;
      e.variant = variant;
    }
    const depth = e.mesh.customDepthMaterial ?? null;
    if (depth !== e.depth) {
      const depthVariant = depth ? o.variantOf(depth) : null;
      if (depth && !depthVariant) return null;
      e.depth = depth;
      e.depthVariant = depthVariant;
    }
    const signature = layoutSignature(e.mesh.geometry);
    return signature === null ? null : keyOf(e.variant, e.depthVariant, e.mesh.castShadow, signature);
  }

  function track(e: Entry): void {
    e.onDispose = () => { e.disposed = true; };
    e.geometry.addEventListener('dispose', e.onDispose);
  }

  return {
    adopt(mesh, warm = false) {
      if (entries.has(mesh)) return true;
      if (mesh.parent !== o.parent || Array.isArray(mesh.material)) return false;
      const variant = o.variantOf(mesh.material);
      const signature = layoutSignature(mesh.geometry);
      if (!variant || signature === null) return false;
      const depth = mesh.customDepthMaterial ?? null;
      const depthVariant = depth ? o.variantOf(depth) : null;
      if (depth && !depthVariant) return false;
      const e: Entry = { mesh, layers: mesh.layers.mask, material: mesh.material, variant, depth, depthVariant, ownerEpoch: NaN,
        key: keyOf(variant, depthVariant, mesh.castShadow, signature),
        geometry: mesh.geometry, version: 0, count: 0, batch: null, geometryId: -1, instanceId: -1, matrix: new Float64Array(16),
        visible: true, disposed: false, onDispose: () => {}, warm };
      track(e);
      entries.set(mesh, e);
      mesh.layers.set(PARKED_LAYER);
      place(e);
      return true;
    },
    sync() {
      for (const e of [...entries.values()]) {
        if (e.disposed || e.mesh.parent !== o.parent) { release(e); continue; }
        const key = currentKey(e);
        if (key === null) { release(e); continue; }
        if (key !== e.key || e.mesh.geometry !== e.geometry) {
          unplace(e);
          if (e.mesh.geometry !== e.geometry) {
            e.geometry.removeEventListener('dispose', e.onDispose);
            e.geometry = e.mesh.geometry;
            track(e);
          }
          e.key = key;
          place(e);
          continue;
        }
        const b = e.batch!;
        const version = versionOf(e.geometry);
        if (version !== e.version) {
          // edited in place (a plate laid flat): copied again where it stands, or placed anew when it outgrew its room
          if (e.geometry.getAttribute('position').count <= e.count) { b.mesh.setGeometryAt(e.geometryId, e.geometry); e.version = version; bump(b); } else { unplace(e); place(e); continue; }
        }
        const m = worldMatrix(e.mesh).elements;
        let moved = false;
        for (let k = 0; k < 16; k++) if (m[k] !== e.matrix[k]) { moved = true; break; }
        if (moved) { b.mesh.setMatrixAt(e.instanceId, _m); e.matrix.set(m); bump(b); }
        if (e.mesh.visible !== e.visible) { e.visible = e.mesh.visible; b.mesh.setVisibleAt(e.instanceId, e.visible); bump(b); }
        const ownerEpoch = ownerEpochOf(e.mesh);
        if (!Object.is(ownerEpoch, e.ownerEpoch)) { e.ownerEpoch = ownerEpoch; bump(b); }
      }
    },
    audit() {
      const problems: string[] = [];
      let instances = 0;
      const claimed = new Map<Batch, Set<number>>();
      for (const e of entries.values()) {
        const name = e.mesh.name || e.mesh.uuid.slice(0, 8);
        if (e.disposed) { problems.push(`${name}: geometry disposed, still batched`); continue; }
        if (e.mesh.parent !== o.parent) { problems.push(`${name}: out of its parent, still batched`); continue; }
        if (e.mesh.layers.mask !== 1 << PARKED_LAYER) problems.push(`${name}: not parked (drawn twice)`);
        const b = e.batch;
        if (!b || batches.get(b.key) !== b) { problems.push(`${name}: no batch`); continue; }
        let geometryId = -1;
        try { geometryId = b.mesh.getGeometryIdAt(e.instanceId); } catch { /* an inactive instance */ }
        if (geometryId !== e.geometryId) { problems.push(`${name}: its instance is gone`); continue; }
        instances++;
        (claimed.get(b) ?? claimed.set(b, new Set()).get(b)!).add(e.instanceId);
        if (e.key !== keyOf(e.variant, e.depthVariant, e.mesh.castShadow, layoutSignature(e.mesh.geometry) ?? '')) problems.push(`${name}: in the wrong batch`);
        if (e.mesh.material !== e.material) problems.push(`${name}: its material changed`);
        if ((e.mesh.customDepthMaterial ?? null) !== e.depth) problems.push(`${name}: its depth material changed`);
        // (a batch with no depth material of ours takes the engine's default for its kind on its first shadow draw: lighting.ts
        // settleShadowDepthKind, as every batched caster does; only a variant of ours must stay)
        if (e.depthVariant && b.mesh.customDepthMaterial !== e.depthVariant) problems.push(`${name}: its batch casts through another depth`);
        if (!Object.is(ownerEpochOf(e.mesh), e.ownerEpoch)) problems.push(`${name}: its shadow owner's epoch moved unseen`);
        if (e.mesh.geometry !== e.geometry || versionOf(e.geometry) !== e.version) problems.push(`${name}: its geometry changed`);
        if (b.mesh.getVisibleAt(e.instanceId) !== e.mesh.visible) problems.push(`${name}: visibility differs`);
        b.mesh.getMatrixAt(e.instanceId, _read);
        const want = worldMatrix(e.mesh).elements;
        for (let k = 0; k < 16; k++) {
          if (Math.fround(want[k]) !== _read.elements[k]) { problems.push(`${name}: matrix differs`); break; }
        }
      }
      for (const b of batches.values()) {
        const own = claimed.get(b)?.size ?? 0;
        if (b.mesh.instanceCount !== own) problems.push(`${b.mesh.name}: ${b.mesh.instanceCount} instances, ${own} meshes`);
        if (b.mesh.parent !== o.parent) problems.push(`${b.mesh.name}: out of its parent`);
      }
      return { adopted: entries.size, instances, problems };
    },
    stats() {
      let instances = 0, reserved = 0, used = 0, capacity = 0;
      for (const b of batches.values()) {
        instances += b.mesh.instanceCount; reserved += b.reserved; used += b.reserved - b.freed; capacity += b.reserved + b.mesh.unusedVertexCount;
      }
      return { adopted: entries.size, batches: batches.size, instances, reservedVertices: reserved, usedVertices: used, capacityVertices: capacity, ...counts };
    },
    reset() {
      for (const e of [...entries.values()]) release(e);
      for (const b of [...batches.values()]) { b.mesh.removeFromParent(); b.mesh.dispose(); batches.delete(b.key); }
    },
  };
}
