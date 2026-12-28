// (draw-batching-287) The near hull draw: from NEAR_HULL_ENTER_M to the far LOD a battle vehicle draws the parts its hull's
// own paint can express (its camouflaged plates, its dark and glass parts, its fittings: about half its draws) as one, in
// that paint's program (farHullDraw.ts, `exact`), each texture its own, at full detail. The gear, the weapon steel and the
// stowage keep their draws. The parts it carries leave the camera's layer for the shadow-only one, so they cast as before;
// a part an edit reaches (a spent ERA brick, a broken fitting) goes back to its own draw. Built a slice a frame, one
// vehicle at a time, while the vehicle is on screen.
//
// (pipelines-292) A `whole` one stands from the lens to the far LOD and keeps every corner; the stowage and the rubber join
// it (their small maps read from shared layers, hullTextureLayers.ts), so do the end wheels, and each set of wheels draws
// its painted, dark and rubber layers as one instanced draw in the same program.
import type * as THREE from 'three';
import { SHADOW_ONLY_LAYER } from '../engine/renderLayers.ts';
import { buildHullDrawSteps, farHullRefusal, nearHullDrawEnabled, wholeNearHullAsked, type FarHullDraw, type FarHullPiece } from './farHullDraw.ts';
import { HULL_DRAW_BUILD_MS, NEAR_HULL_CELL_M, NEAR_HULL_ENTER_M, NEAR_HULL_RETURN_M, claimHullDrawBuild, releaseHullDrawBuild } from './farLod.ts';

/** The vehicles whose near hull draw is whole (the prototype's one); `?wholeNearHull=0` none, `?wholeNearHull=all` every one,
 * `__FAR_HULL_DEBUG.setWhole` the same in the page. */
const WHOLE = new Set(['t90m']);
export const wholeNearHullFor = (id: string): boolean => {
  const asked = wholeNearHullAsked();
  return asked === 'all' || (asked !== '0' && WHOLE.has(id));
};

/** One set of wheels: the layers that ride the same places, and the instanced draw that holds them. */
export interface WheelSet { readonly instances: THREE.InstancedMesh; readonly pieces: FarHullPiece[] }

export interface NearHullPort {
  readonly root: THREE.Object3D;
  /** The vehicle's plain draws at this range, its small battle details among them whether they show now or not. */
  livePieces(): FarHullPiece[];
  /** A draw was built: the vehicle's ground reference round it, and its dispose with the vehicle's. */
  adopt(draw: FarHullDraw): void;
  /** (pipelines-292) Whether the draw is a whole one now. */
  whole(): boolean;
  /** (pipelines-292) A whole draw's wheels: the end wheels' pieces and the other sets. */
  wheels(): { ends: FarHullPiece[]; sets: WheelSet[] };
}

export interface NearHull {
  /** One frame at `viewDistM` (undefined: an inspection view; `allowed` false: a wreck, or the far LOD draws). */
  sync(viewDistM: number | undefined, allowed: boolean, onScreen: boolean): void;
  /** Whether the far running gear stands in for the wheels: told before it parks them and after it gives them back. */
  gearFar(far: boolean): void;
  /** Whether a whole draw stands in for the parts now (their far copies stay out). */
  whole(): boolean;
  /** Build a whole draw now and show it beside its parts until the next sync, so the loading's program and draw warms
   * meet its programs (they stalled the first battle seconds of a first visit); false where there is none to show. */
  prepare(): boolean;
  /** Whether prepare's draw still shows beside its parts. */
  primed(): boolean;
  /** Give every part its own draw now, and forget a build under way (it read the live parts). */
  stop(): void;
  /** The switch moved (`?nearHullDraw`, __FAR_HULL_DEBUG.setNear). */
  refresh(): void;
}

export function createNearHull(port: NearHullPort): NearHull {
  const { root } = port;
  let whole = port.whole(), draws: FarHullDraw[] = [], tried = false;
  let steps: Generator<void, FarHullDraw[], void> | null = null;
  let active = false, farGear = false, primed = false;
  /** The other kind's draws, kept once built (only the debug switch ever builds both). */
  let other: { draws: FarHullDraw[]; tried: boolean } = { draws: [], tried: false };
  let at: number | undefined, may = false;
  const stands = (): boolean => at !== undefined && may
    && (whole || at >= (active ? NEAR_HULL_RETURN_M : NEAR_HULL_ENTER_M));
  const show = (on: boolean): void => {
    active = on;
    primed = false;
    draws.forEach((draw, i) => {
      const shown = on && nearHullDrawEnabled();
      draw.showGear(!farGear);
      draw.mesh.visible = shown && !(i > 0 && farGear); // (every draw after the hull's is a set of wheels)
      draw.parkLive(shown);
    });
  };
  const buildSteps = function* (): Generator<void, FarHullDraw[], void> {
    const pieces = port.livePieces().filter((piece) => !piece.deforming);
    if (!whole) {
      const draw = yield* buildHullDrawSteps(root, pieces, SHADOW_ONLY_LAYER, { cell: NEAR_HULL_CELL_M, exact: true, name: 'nearHullDraw' });
      return draw ? [draw] : [];
    }
    const { ends, sets } = port.wheels(), terms = { cell: 0, exact: true, whole: true };
    const hull = yield* buildHullDrawSteps(root, [...pieces, ...ends], SHADOW_ONLY_LAYER, { ...terms, name: 'nearHullDraw' });
    if (!hull) return [];
    const built = [hull];
    for (const { instances, pieces: layers } of sets) {
      const draw = yield* buildHullDrawSteps(root, layers, SHADOW_ONLY_LAYER, { ...terms, instances, carrier: hull.carrier, name: 'nearHullWheels' });
      if (draw) built.push(draw);
    }
    return built;
  };
  /** Build for `budgetMs`; the parts give way once it is done. */
  const build = (budgetMs = HULL_DRAW_BUILD_MS): void => {
    const startedAt = performance.now();
    if (!claimHullDrawBuild(root, startedAt) && Number.isFinite(budgetMs)) return;
    steps ??= buildSteps();
    let step = steps.next();
    while (!step.done && performance.now() - startedAt < budgetMs) step = steps.next();
    if (!step.done) return;
    steps = null;
    tried = true;
    releaseHullDrawBuild(root);
    draws = step.value;
    for (const draw of draws) port.adopt(draw);
    const [hull] = draws;
    root.userData.nearHullDraw = hull ? { carried: hull.pieces.length, fallbacks: hull.fallbacks,
      vertices: hull.mesh.geometry.getAttribute('position').count, wheelDraws: draws.length - 1 } : { refusal: farHullRefusal() };
    show(active);
  };
  const stopBuild = (): void => { steps?.return([]); steps = null; };
  return {
    sync(viewDistM, allowed, onScreen) {
      at = viewDistM;
      may = allowed;
      const near = stands();
      if (near !== active || primed) show(near);
      if (!near || !onScreen) return;
      if (!tried && nearHullDrawEnabled()) build();
      for (const draw of draws) draw.update();
    },
    gearFar(far) {
      if (far === farGear) return;
      farGear = far;
      if (active) show(true);
    },
    whole() { return whole && active && draws.length > 0 && nearHullDrawEnabled(); },
    primed() { return primed; },
    prepare() {
      if (!whole || active || !nearHullDrawEnabled()) return false;
      if (!tried) build(Infinity);
      for (const draw of draws) { draw.update(); draw.mesh.visible = true; }
      primed = draws.length > 0;
      return primed;
    },
    stop() {
      if (active || primed) show(false);
      stopBuild();
      releaseHullDrawBuild(root);
    },
    refresh() {
      if (port.whole() !== whole) {
        show(false);
        stopBuild();
        [{ draws, tried }, other, whole] = [other, { draws, tried }, !whole];
        active = stands();
      }
      if (active) show(true);
    },
  };
}
