// (draw-batching-287) The near hull draw: from NEAR_HULL_ENTER_M to the far LOD a battle vehicle draws the parts its hull's
// own paint can express (its camouflaged plates, its dark and glass parts, its fittings: about half its draws) as one, in
// that paint's program (farHullDraw.ts, `exact`), each texture its own, at full detail. The gear, the weapon steel and the
// stowage keep their draws. The parts it carries leave the camera's layer for the shadow-only one, so they cast as before;
// a part an edit reaches (a spent ERA brick, a broken fitting) goes back to its own draw. Built a slice a frame, one
// vehicle at a time, while the vehicle is on screen.
import type * as THREE from 'three';
import { SHADOW_ONLY_LAYER } from '../engine/renderLayers.ts';
import { buildHullDrawSteps, farHullRefusal, nearHullDrawEnabled, type FarHullDraw, type FarHullPiece } from './farHullDraw.ts';
import { HULL_DRAW_BUILD_MS, NEAR_HULL_CELL_M, NEAR_HULL_ENTER_M, NEAR_HULL_RETURN_M, claimHullDrawBuild, releaseHullDrawBuild } from './farLod.ts';

export interface NearHullPort {
  readonly root: THREE.Object3D;
  /** The vehicle's plain draws at this range, its small battle details among them whether they show now or not. */
  livePieces(): FarHullPiece[];
  /** A draw was built: the vehicle's ground reference round it, and its dispose with the vehicle's. */
  adopt(draw: FarHullDraw): void;
}

export interface NearHull {
  /** One frame at `viewDistM` (undefined: an inspection view; `allowed` false: a wreck, or the far LOD draws). */
  sync(viewDistM: number | undefined, allowed: boolean, onScreen: boolean): void;
  /** Give every part its own draw now, and forget a build under way (it read the live parts). */
  stop(): void;
  /** The switch moved (`?nearHullDraw`, __FAR_HULL_DEBUG.setNear). */
  refresh(): void;
}

export function createNearHull(port: NearHullPort): NearHull {
  const { root } = port;
  let draw: FarHullDraw | null = null;
  let steps: Generator<void, FarHullDraw | null, void> | null = null;
  let tried = false, active = false;
  const show = (on: boolean): void => {
    active = on;
    if (!draw) return;
    draw.mesh.visible = on && nearHullDrawEnabled();
    draw.parkLive(draw.mesh.visible);
  };
  const build = (): void => {
    const startedAt = performance.now();
    if (!claimHullDrawBuild(root, startedAt)) return;
    steps ??= buildHullDrawSteps(root, port.livePieces().filter((piece) => !piece.deforming), SHADOW_ONLY_LAYER,
      { cell: NEAR_HULL_CELL_M, exact: true, name: 'nearHullDraw' });
    let step = steps.next();
    while (!step.done && performance.now() - startedAt < HULL_DRAW_BUILD_MS) step = steps.next();
    if (!step.done) return;
    steps = null;
    tried = true;
    releaseHullDrawBuild(root);
    draw = step.value;
    if (draw) port.adopt(draw);
    root.userData.nearHullDraw = draw ? { carried: draw.pieces.length, fallbacks: draw.fallbacks,
      vertices: draw.mesh.geometry.getAttribute('position').count } : { refusal: farHullRefusal() };
    show(active);
  };
  return {
    sync(viewDistM, allowed, onScreen) {
      const near = viewDistM !== undefined && allowed && viewDistM >= (active ? NEAR_HULL_RETURN_M : NEAR_HULL_ENTER_M);
      if (near !== active) show(near);
      if (!near || !onScreen) return;
      if (!tried && nearHullDrawEnabled()) build();
      draw?.update();
    },
    stop() {
      if (active) show(false);
      steps = null;
      releaseHullDrawBuild(root);
    },
    refresh() { if (active) show(true); },
  };
}
