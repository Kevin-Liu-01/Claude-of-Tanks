// (pipelines-292) The merged hull draws (farHullDraw.ts, nearHullDraw.ts) are the battle's: only a vehicle synced with a
// camera distance shows one, and the battle's presentation is what syncs so. It gives them to the factory here
// (battleHullDraws.ts); the factory names their types alone, so a page that builds a vehicle and holds no battle (the
// Gallery) loads none of their code. With none given a vehicle draws its parts and its far LOD's stand-ins.
import type { Mesh, Object3D } from 'three';
import type * as Far from './farHullDraw.ts';
import type * as Near from './nearHullDraw.ts';

export type { NearHull } from './nearHullDraw.ts';
export type HullDraws = Pick<typeof Far, 'buildHullDrawSteps' | 'farHullDrawEnabled' | 'farHullRefusal'>
  & Pick<typeof Near, 'wholeNearHullFor'> & { createNearHull(port: Near.NearHullPort): Near.NearHull };

let given: HullDraws | null = null;
export const hullDraws = (): HullDraws | null => given;
export function giveHullDraws(draws: HullDraws): void { given = draws; }

/** (entry-292) The meshes of a vehicle's whole near draw, once built: hidden while its parts draw. */
export const wholeNearDraws = new WeakMap<Object3D, readonly Mesh[]>();
/** Run one synchronous step with `root`'s whole near draw shown beside its parts (a warm's private draw). */
export function withWholeNearDraw<T>(root: Object3D, step: () => T): T {
  const meshes = wholeNearDraws.get(root) ?? [], shown = meshes.map((mesh) => mesh.visible);
  try {
    for (const mesh of meshes) mesh.visible = true;
    return step();
  } finally { meshes.forEach((mesh, i) => { mesh.visible = shown[i]; }); }
}
