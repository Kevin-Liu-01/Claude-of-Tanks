// Render-layer contracts shared by the always-resident post stack and the
// demand-loaded combat effects runtime. Keep this module data-only: importing
// a layer number must never pull particle pools into the garage boot graph.

export const LATE_FX_LAYER = 30;

/** An object as the late layer keeps it (three's Object3D, named by its fields so this module imports nothing). */
interface LateObject { readonly layers: { set(layer: number): void } }

/** Every object put on the late layer, in order, held weakly: a battle's effects and a map's ambience go with their owner. */
const lateObjects: WeakRef<LateObject>[] = [];

/**
 * Puts `object` on the late layer: the one way onto it (lateFxSceneView.selftest.mjs reads the source for another).
 * (waste-292) The late pass drew the few of them there are by walking the whole scene for them twice a frame, once to
 * read their callbacks and once to draw (engine/lateFxSceneView.ts); it asks forEachLateObject now.
 */
export function drawLate(object: LateObject): void {
  object.layers.set(LATE_FX_LAYER);
  lateObjects.push(new WeakRef(object));
}

/** Calls `visit` with every living object drawLate was given, in or out of a scene, in the order given. */
export function forEachLateObject<T>(visit: (object: T) => void): void {
  let kept = 0;
  for (let i = 0; i < lateObjects.length; i++) {
    const object = lateObjects[i].deref();
    if (!object) continue;
    lateObjects[kept++] = lateObjects[i];
    visit(object as T);
  }
  lateObjects.length = kept;
}
