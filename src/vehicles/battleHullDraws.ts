// (pipelines-292) The battle's side of hullDraws.ts: whoever syncs vehicles with a camera distance calls this first.
import { buildHullDrawSteps, farHullDrawEnabled, farHullRefusal } from './farHullDraw.ts';
import { createNearHull, wholeNearHullFor } from './nearHullDraw.ts';
import { giveHullDraws } from './hullDraws.ts';

export function useBattleHullDraws(): void {
  giveHullDraws({ buildHullDrawSteps, farHullDrawEnabled, farHullRefusal, createNearHull, wholeNearHullFor });
}
