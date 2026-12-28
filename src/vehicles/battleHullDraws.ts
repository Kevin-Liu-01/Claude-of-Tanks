// (pipelines-292) The battle's side of hullDraws.ts: whoever syncs vehicles with a camera distance calls this first.
import type { Material, Mesh, Object3D } from 'three';
import type { ForwardProgramWarmOwner } from '../engine/programWarm.ts';
import { buildHullDrawSteps, farHullDrawEnabled, farHullRefusal } from './farHullDraw.ts';
import { createNearHull, wholeNearHullFor, type HullDrawLink } from './nearHullDraw.ts';
import { giveHullDraws } from './hullDraws.ts';

/** What links a whole draw's programs in the battle's frames: the forward pass's, and the heat sight's stand-ins. */
export interface HullDrawPrograms {
  readonly forward: Pick<ForwardProgramWarmOwner, 'prepareSceneSteps'>;
  /** The material `mesh` of the vehicle `root` draws with in the heat sight (its own where the sight has none for it yet). */
  heatOf(root: Object3D, mesh: Mesh): Material;
}

/** One mesh and one look at a time, so a frame submits one program at most: shown and in that look for the step alone. */
const linkBy = ({ forward, heatOf }: HullDrawPrograms): HullDrawLink => function* (root, meshes) {
  for (const heat of [false, true]) for (const mesh of meshes) {
    const steps = forward.prepareSceneSteps({ objects: [mesh], strict: true, sliceMs: 2 });
    try {
      for (;;) {
        const material = mesh.material;
        let step: ReturnType<typeof steps.next>;
        try {
          mesh.visible = true;
          if (heat) mesh.material = heatOf(root, mesh);
          step = steps.next();
        } finally { mesh.visible = false; mesh.material = material; }
        if (step.done) {
          // (a program that cannot be asked or read is left to its first draw, as every other's is)
          if (step.value.status === 'incomplete' && step.value.reason !== 'query' && step.value.reason !== 'reflection') return false;
          break;
        }
        yield;
      }
    } finally { steps.return({ status: 'incomplete', pending: null, reason: 'invalidated' }); }
    yield;
  }
  return true;
};

/** Without `programs` a whole draw shows as soon as it is built. */
export function useBattleHullDraws(programs?: HullDrawPrograms): void {
  const link = programs && linkBy(programs);
  giveHullDraws({ buildHullDrawSteps, farHullDrawEnabled, farHullRefusal, wholeNearHullFor, createNearHull: (port) => createNearHull(port, link) });
}
