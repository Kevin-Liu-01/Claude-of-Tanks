import { Material, Object3D, type Camera, type Scene } from 'three';
import { forEachLateObject, LATE_FX_LAYER } from '../fx/layers.ts';

const defaultBeforeRender = Object3D.prototype.onBeforeRender;
const defaultAfterRender = Object3D.prototype.onAfterRender;
const defaultMaterialRender = Material.prototype.onBeforeRender;

type Renderable = Object3D & {
  isMesh?: boolean;
  isLine?: boolean;
  isPoints?: boolean;
  isSprite?: boolean;
  isLOD?: boolean;
  isLight?: boolean;
  autoUpdate?: boolean;
  material?: Material | Material[];
};

function canBorrowMaterial(material: Material): boolean {
  // Transmission allocates renderer-owned targets under the render-state key.
  // Keep that uncommon path's existing lifetime as well as callback identity.
  return material.onBeforeRender === defaultMaterialRender
    && !(((material as Material & { transmission?: number }).transmission ?? 0) > 0);
}

function canBorrowMaterials(material: Material | Material[]): boolean {
  if (!Array.isArray(material)) return canBorrowMaterial(material);
  for (let i = 0; i < material.length; i++) {
    if (!canBorrowMaterial(material[i])) return false;
  }
  return true;
}

function canBorrowLayerObject(object: Renderable): boolean {
  // A LOD can expose previously hidden callbacks during projectObject().
  // Shadow callbacks likewise require the exact source-scene argument.
  if (object.isLOD && object.autoUpdate) return false;
  if (object.isLight && object.castShadow) return false;
  if (!object.isMesh && !object.isLine && !object.isPoints && !object.isSprite) return true;
  // (2026-10-19, the 229 perf pass) an owner whose callbacks never read the scene marks the object
  // userData.lateFxSceneAgnostic (the projectile tracers', the missile trails' and wires' viewport reads): it draws
  // through the view too. Before, any round in flight sent the FX draw down the scene's own path, whose zero-light hash
  // re-resolved every lit material's program on the next world draw (the 229 battle census: ~180 getProgram calls a
  // frame while shells flew)
  return (object.userData.lateFxSceneAgnostic === true
    || (object.onBeforeRender === defaultBeforeRender && object.onAfterRender === defaultAfterRender))
    && (!object.material || canBorrowMaterials(object.material));
}

function canBorrowObject(object: Renderable, camera: Camera): boolean {
  if (object.visible === false) return true;
  if (object.layers.test(camera.layers) && !canBorrowLayerObject(object)) return false;
  for (let i = 0; i < object.children.length; i++) {
    if (!canBorrowObject(object.children[i], camera)) return false;
  }
  return true;
}

/** Whether a late object shows in the scene, and not through another late object it hangs on (drawn with that one). */
function showsIn(object: Renderable, scene: Scene, camera: Camera): boolean {
  if (!object.visible || !object.layers.test(camera.layers)) return false;
  for (let up = object.parent; up; up = up.parent) {
    if (up === scene) return scene.visible;
    if (!up.visible || up.layers.test(camera.layers)) return false;
  }
  return false;
}

/**
 * Three keys render/light state by scene identity and render-call depth. The
 * FX-only draw must not replace the world's light-count hash with zero lights.
 * This retained view inherits every live scene property; it never reparents
 * objects or owns geometry, materials or GPU resources.
 * (waste-292) Its children are the late layer's objects that show in the scene,
 * not the scene's: the renderer reads an object's own visibility, layers and
 * matrix, so it draws the same list without walking the world, the tanks and
 * the props for it. Nothing between the scene and a late object speaks to the
 * draw but its visibility: a group, a light or a LOD counts on its own layer.
 */
export class LateFxSceneView {
  private readonly scene: Scene;
  private readonly view: Scene;
  private readonly late: Renderable[] = [];

  constructor(scene: Scene) {
    this.scene = scene;
    this.view = Object.create(scene, { children: { value: this.late } }) as Scene;
    // Pinned WebGLRenderer only reads scene fields in this path. Its one
    // mutating scene operation must keep the real root receiver and flags,
    // including standalone warming where no source matrix token is available.
    this.view.updateMatrixWorld = (force?: boolean): void => {
      if (force === undefined) scene.updateMatrixWorld();
      else scene.updateMatrixWorld(force);
    };
  }

  select(camera: Camera): Scene {
    const scene = this.scene;
    // Custom callbacks receive the exact original scene/receiver through the
    // original path. Read live each frame, over the late layer's own objects:
    // visibility, layers, callbacks and parents need no invalidation.
    if (camera.layers.mask !== (1 << LATE_FX_LAYER) || scene.background !== null
      || scene.onBeforeRender !== defaultBeforeRender || scene.onAfterRender !== defaultAfterRender
      || (scene.overrideMaterial && !canBorrowMaterials(scene.overrideMaterial))
      || !this.gather(camera)) return scene;
    return this.view;
  }

  /** Lists the late objects that show in the scene; false when one must be handed the scene itself. */
  private gather(camera: Camera): boolean {
    const { scene, late } = this;
    late.length = 0;
    let borrowable = true;
    forEachLateObject<Renderable>((object) => {
      if (!borrowable || !showsIn(object, scene, camera)) return;
      if (canBorrowObject(object, camera)) late.push(object);
      else borrowable = false;
    });
    if (!borrowable) late.length = 0;
    return borrowable;
  }
}
