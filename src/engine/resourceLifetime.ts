/**
 * GPU-resident resource budgets and deterministic scene disposal.
 *
 * Phones need lifetime limits in addition to smaller individual textures.
 * A hidden Object3D still owns every WebGL buffer/texture it has uploaded, so
 * merely setting `visible = false` does not protect the browser from reclaiming
 * the context after several map or showroom switches.
 */
import type {
  BufferGeometry,
  Material,
  Object3D,
  Texture,
} from 'three';

export interface ResourceLimits {
  readonly pedestalVisuals: number;
  readonly worldScenes: number;
}

interface RetainedObject3DResources {
  geometries?: Iterable<BufferGeometry>;
  materials?: Iterable<Material>;
  textures?: Iterable<Texture>;
}

export interface ResourceDisposalReceipt {
  objects: number;
  geometries: number;
  materials: number;
  textures: number;
}

type ResourceKind = 'geometry' | 'material' | 'texture';
type DisposableResource = BufferGeometry | Material | Texture;
type RuntimeValue = object | string | number | boolean | bigint | symbol | null | undefined;

interface ResourceDisposalOptions {
  preserveRoots?: Object3D[];
  releaseMaterials?: boolean;
  onDispose?: ((kind: ResourceKind, resource: DisposableResource) => void) | null;
}

interface ResourceObject extends Object3D {
  geometry?: BufferGeometry;
  material?: Material | Material[];
  skeleton?: { boneTexture?: Texture | null };
  isBatchedMesh?: boolean;
  isInstancedMesh?: boolean;
  dispose?(): void;
}

interface ResourceBag {
  geometries: Set<BufferGeometry>;
  materials: Set<Material>;
  textures: Set<Texture>;
}

function createResourceBag(): ResourceBag {
  return { geometries: new Set(), materials: new Set(), textures: new Set() };
}

const LIMITS = Object.freeze({
  // Keep enough recent heroes/maps for quick backtracking without allowing a
  // long browsing session to become an unbounded GPU/heap residency policy.
  // Six preview tanks (four recently shown heroes plus the two adjacent cards
  // built ahead in the quiet window, FSP-01 R2) and two worlds preserve useful
  // reuse while putting a deterministic ceiling on hidden scene graphs,
  // textures and programs. A phone keeps three: the shown hero, the one before
  // it, and the next card built ahead (click-perf-248: with two, every switch
  // after the first back-and-forth rebuilt its tank).
  desktop: Object.freeze({ pedestalVisuals: 6, worldScenes: 2 }),
  mobile: Object.freeze({ pedestalVisuals: 3, worldScenes: 1 }),
});

// Some owners retain valid GPU resources outside the active Object3D tree
// (terrain LOD alternatives are the canonical example). A WeakMap keeps that
// ownership explicit without putting Sets/functions into serializable
// userData or extending the lifetime of a released scene root.
const RETAINED_RESOURCES = new WeakMap<Object3D, RetainedObject3DResources>();

/**
 * Declare resources owned by an Object3D but not necessarily attached to its
 * current render tree. Collections stay live, so streamed additions made
 * after registration are included in eventual disposal.
 */
export function registerRetainedObject3DResources(
  owner: Object3D,
  resources: RetainedObject3DResources,
): void {
  if (!owner?.isObject3D || !resources || typeof resources !== 'object') {
    throw new TypeError('retained Object3D resources require an owner and resource collections');
  }
  RETAINED_RESOURCES.set(owner, resources);
}

/**
 * (roster-growth-279) Whether the Garage releases the dormant battlefield on its return (worldActivationRuntime
 * releaseDormantUnlessNext). Desktop: yes, unless the Garage's next battle is on that map. A desktop page climbed about
 * 450 MB a battle on new maps because the last battle's world was released only at the next entry and was still alive
 * through that build's peak (the Garage-return probe: worlds "alive" at the next start, "collected" only by its Garage);
 * released at the Garage, it is gone before the next build. A phone keeps it: its one world slot and its own plateau
 * (battle-memory-probe, verdant x6) already hold, and its rematch stays instant.
 */
export function releasesDormantWorldAtGarage(tier: string | null | undefined): boolean {
  return tier !== 'mobile';
}

/** @returns {{pedestalVisuals:number, worldScenes:number}} */
export function residentResourceLimits(tier: string | null | undefined): ResourceLimits {
  return LIMITS[tier === 'mobile' ? 'mobile' : 'desktop'];
}

function isTexture(value: RuntimeValue): value is Texture {
  return value !== null && typeof value === 'object'
    && 'isTexture' in value && value.isTexture === true;
}

function isRecord(value: RuntimeValue): value is Record<string, RuntimeValue> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function collectTextureValue(value: RuntimeValue, out: Set<Texture>): void {
  if (isTexture(value)) {
    out.add(value);
    return;
  }
  if (!Array.isArray(value)) return;
  for (const item of value) if (isTexture(item)) out.add(item);
}

function collectUniformTextures(material: Material, out: Set<Texture>): void {
  const candidate = (material as Material & { uniforms?: RuntimeValue }).uniforms;
  if (!isRecord(candidate)) return;
  for (const uniform of Object.values(candidate)) {
    collectTextureValue(isRecord(uniform) ? uniform.value : null, out);
  }
}

function collectMaterialTextures(material: Material | null | undefined, out: Set<Texture>): void {
  if (!material) return;
  for (const value of Object.values(material)) collectTextureValue(value, out);
  collectUniformTextures(material, out);
}

function collectDeclaredResources(object: Object3D, bag: ResourceBag): void {
  const declared = RETAINED_RESOURCES.get(object);
  if (!declared) return;
  for (const geometry of declared.geometries || []) {
    if (geometry) bag.geometries.add(geometry);
  }
  for (const material of declared.materials || []) {
    if (!material) continue;
    bag.materials.add(material);
    collectMaterialTextures(material, bag.textures);
  }
  for (const texture of declared.textures || []) {
    if (texture) bag.textures.add(texture);
  }
}

function collectTreeResources(root: Object3D | null | undefined, bag: ResourceBag): void {
  if (!root?.traverse) return;
  root.traverse((object) => {
    collectObjectResources(object, bag);
  });
}

function collectObjectResources(object: Object3D, bag: ResourceBag): ResourceObject {
  collectDeclaredResources(object, bag);
  const resourceObject = object as ResourceObject;
  if (resourceObject.geometry) bag.geometries.add(resourceObject.geometry);
  const materials = Array.isArray(resourceObject.material)
    ? resourceObject.material : (resourceObject.material ? [resourceObject.material] : []);
  for (const material of materials) {
    bag.materials.add(material);
    collectMaterialTextures(material, bag.textures);
  }
  if (resourceObject.skeleton?.boneTexture) bag.textures.add(resourceObject.skeleton.boneTexture);
  return resourceObject;
}

function collectOwnedTreeResources(
  root: Object3D | null | undefined,
  bag: ResourceBag,
  disposeMeshContainers: boolean,
): number {
  let objects = 0;
  root?.traverse?.((object) => {
    objects += 1;
    const resourceObject = collectObjectResources(object, bag);
    if (disposeMeshContainers
      && (resourceObject.isBatchedMesh || resourceObject.isInstancedMesh)
      && typeof resourceObject.dispose === 'function') {
      resourceObject.dispose();
    }
  });
  return objects;
}

/** Explicit read-only diagnostics, including live off-tree ownership declarations.
 * The visitor must not mutate or retain resources. Nothing is cached globally.
 */
export function visitOwnedObject3DGeometries(
  root: Object3D, visit: (geometry: BufferGeometry) => void,
): number {
  const owned = createResourceBag();
  collectOwnedTreeResources(root, owned, false);
  for (const geometry of owned.geometries) visit(geometry);
  return owned.geometries.size;
}

/**
 * Release the WebGL allocations owned by a retained Object3D subtree without
 * destroying its CPU-side scene graph. Three.js resources are intentionally
 * reusable after `dispose()`: their next render uploads the same typed arrays,
 * images and shader state again. This lets mutually exclusive phases trade
 * GPU residency while preserving an exact, rebuild-free presentation.
 *
 * BatchedMesh's own `dispose()` is deliberately not called here because it
 * nulls the private matrix/indirect textures and makes the object unusable.
 * Its public geometry/material resources are still released normally; the
 * small private control textures remain as the bounded cost of retaining the
 * live batch.
 *
 * @param {import('three').Object3D} root
 * @param {{preserveRoots?: import('three').Object3D[], releaseMaterials?: boolean,
 *   onDispose?: Function}} [opts]
 * @returns {{objects:number, geometries:number, materials:number, textures:number}}
 */
export function releaseObject3DGpuResources(
  root: Object3D | null | undefined,
  {
    preserveRoots = [],
    releaseMaterials = true,
    releaseTextures = true,
    additionalRoots = [],
    onDispose = null,
  }: ResourceDisposalOptions & { releaseTextures?: boolean; additionalRoots?: Object3D[] } = {},
): ResourceDisposalReceipt {
  const keep = createResourceBag();
  for (const preserveRoot of preserveRoots) collectTreeResources(preserveRoot, keep);

  const owned = createResourceBag();
  let objects = collectOwnedTreeResources(root, owned, false);
  for (const additionalRoot of additionalRoots) objects += collectOwnedTreeResources(additionalRoot, owned, false);

  // Three keys native buffers by BufferAttribute identity (or the shared
  // InterleavedBuffer). A different geometry may still borrow an active buffer.
  const attributes = (geometry: BufferGeometry): object[] => [
    ...Object.values(geometry.attributes),
    ...(geometry.index ? [geometry.index] : []),
    ...Object.values(geometry.morphAttributes).flat(),
  ].map(attribute => 'isInterleavedBufferAttribute' in attribute ? attribute.data : attribute);
  const keepAttributes = new Set<object>();
  for (const geometry of keep.geometries) for (const attribute of attributes(geometry)) keepAttributes.add(attribute);
  const receipt = { objects, geometries: 0, materials: 0, textures: 0 };
  for (const geometry of owned.geometries) {
    if (keep.geometries.has(geometry) || attributes(geometry).some(attribute => keepAttributes.has(attribute))) continue;
    onDispose?.('geometry', geometry);
    geometry.dispose?.();
    receipt.geometries += 1;
  }
  if (releaseMaterials) {
    for (const material of owned.materials) {
      if (keep.materials.has(material)) continue;
      onDispose?.('material', material);
      material.dispose?.();
      receipt.materials += 1;
    }
  }
  if (releaseTextures) for (const texture of owned.textures) {
    if (keep.textures.has(texture)) continue;
    onDispose?.('texture', texture);
    texture.dispose?.();
    receipt.textures += 1;
  }
  return receipt;
}

/**
 * Detach a scene subtree and release resources not referenced by preserved
 * roots. Shared materials/textures used by the active world or garage remain
 * live; disposed Three resources may still be lazily re-uploaded if a module
 * cache later reuses their JS object.
 *
 * @param {import('three').Object3D} root
 * @param {{preserveRoots?: import('three').Object3D[], onDispose?: Function}} [opts]
 * @returns {{objects:number, geometries:number, materials:number, textures:number}}
 */
export function disposeObject3DResources(
  root: Object3D | null | undefined,
  options: ResourceDisposalOptions = {},
): ResourceDisposalReceipt {
  const steps = disposeObject3DResourcesSteps(root, options, Infinity);
  let step = steps.next();
  while (!step.done) step = steps.next();
  return step.value;
}

/**
 * (battle-spikes-253) disposeObject3DResources in steps: the root detached and both resource sets collected first, then
 * `perStep` disposals a step (the dormant battlefield's release disposed a whole world in one task: nav-perf's room leave,
 * 1.0 s). Drained, the same disposals in the same order. (2026-11-02 audit R1) A paced caller hands `next(roots)` the
 * roots that began sharing resources since the release started (a world cached between its slices): theirs are kept too.
 */
export function* disposeObject3DResourcesSteps(
  root: Object3D | null | undefined,
  { preserveRoots = [], onDispose = null }: ResourceDisposalOptions = {},
  perStep = 48,
): Generator<void, ResourceDisposalReceipt, readonly Object3D[] | undefined> {
  const keep = createResourceBag();
  for (const preserveRoot of preserveRoots) collectTreeResources(preserveRoot, keep);
  const keepLate = (late: readonly Object3D[] | undefined): void => {
    if (late) for (const lateRoot of late) collectTreeResources(lateRoot, keep);
  };

  const owned = createResourceBag();
  // Batched/instanced meshes may own private GPU textures that are not
  // reachable through `material` (matrices, visibility, morph data).
  const objects = collectOwnedTreeResources(root, owned, true);

  root?.removeFromParent?.();
  let done = 0;
  let geometries = 0;
  for (const geometry of owned.geometries) {
    if (keep.geometries.has(geometry)) continue;
    onDispose?.('geometry', geometry);
    geometry.dispose?.();
    geometries += 1;
    if (++done % perStep === 0) keepLate(yield);
  }
  let materials = 0;
  for (const material of owned.materials) {
    if (keep.materials.has(material)) continue;
    onDispose?.('material', material);
    material.dispose?.();
    materials += 1;
    if (++done % perStep === 0) keepLate(yield);
  }
  let textures = 0;
  for (const texture of owned.textures) {
    if (keep.textures.has(texture)) continue;
    onDispose?.('texture', texture);
    texture.dispose?.();
    textures += 1;
    if (++done % perStep === 0) keepLate(yield);
  }
  return { objects, geometries, materials, textures };
}
