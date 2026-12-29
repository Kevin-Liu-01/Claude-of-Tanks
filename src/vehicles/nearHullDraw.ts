// (draw-batching-287) The near hull draw: from NEAR_HULL_ENTER_M to the far LOD a battle vehicle draws the parts its hull's
// own paint can express (its camouflaged plates, its dark and glass parts, its fittings: about half its draws) as one, in
// that paint's program (farHullDraw.ts, `exact`), each texture its own, at full detail. The gear, the weapon steel and the
// stowage keep their draws. The parts it carries leave the camera's layer for the shadow-only one, so they cast as before;
// a part an edit reaches (a spent ERA brick, a broken fitting) goes back to its own draw. Built a slice a frame, one
// vehicle at a time, while the vehicle is on screen.
//
// (pipelines-292) A `whole` one stands from the lens to the far LOD and keeps every corner; the stowage and the rubber join
// it (their small maps read from shared layers, hullTextureLayers.ts), so do the end wheels, and each set of wheels draws
// its painted, dark and rubber layers as one instanced draw in the same program. Its programs are its own, so it links them
// in the battle's frames too (battleHullDraws.ts), a draw at a time, and the parts of each draw until it is ready: no loading
// waits for it, no frame waits for a link, and no frame meets two new GPU pipelines.
import * as THREE from 'three';
import { SHADOW_ONLY_LAYER } from '../engine/renderLayers.ts';
import { buildHullDrawSteps, farHullRefusal, nearHullDrawEnabled, registerFarHullVehicle, wholeNearHullAsked, type FarHullDraw, type FarHullPiece } from './farHullDraw.ts';
import { wholeNearDraws } from './hullDraws.ts';
import { HULL_DRAW_BUILD_MS, NEAR_HULL_CELL_M, NEAR_HULL_ENTER_M, NEAR_HULL_RETURN_M, claimHullDrawBuild, releaseHullDrawBuild } from './farLod.ts';

/** The vehicles whose near hull draw is whole (the prototype's one); `?wholeNearHull=0` none, `?wholeNearHull=all` every one,
 * `__FAR_HULL_DEBUG.setWhole` the same in the page. */
const WHOLE = new Set(['t90m']);
export const wholeNearHullFor = (id: string): boolean => {
  const asked = wholeNearHullAsked();
  return asked === 'all' || (asked !== '0' && WHOLE.has(id));
};

/** One set of wheels: the layers that ride the same places, and the instanced draw that holds them. */
interface WheelSet { readonly instances: THREE.InstancedMesh; readonly pieces: FarHullPiece[] }

interface WheelPlace { readonly x: number; readonly y: number; readonly z: number; readonly r: number }
/** What the wheels' pieces read of a running gear (tankFactoryCore GEAR_RUNTIME_ENVS). */
interface WheelUnit {
  readonly spinnerInstances: readonly { readonly batch: THREE.BatchedMesh; readonly entries: readonly (WheelPlace & { readonly instanceId: number; readonly scaleX?: number })[] }[];
  readonly made: readonly { readonly im: THREE.InstancedMesh; readonly list: readonly (WheelPlace & { readonly suspensionSource?: object | null })[] }[];
}

/** The wheels a whole draw carries: each end wheel (an instance of its batch, whose matrix the gear's runtime writes) as a
 * piece of the hull's draw, and the layers that share their places as one instanced draw. */
function wheelPieces(units: readonly WheelUnit[], hullG: THREE.Object3D): { ends: FarHullPiece[]; sets: WheelSet[] } {
  const ends: FarHullPiece[] = [], sets: WheelSet[] = [];
  const pieceOf = (object: THREE.Mesh, owner: THREE.Object3D): FarHullPiece => ({ object, material: object.material as THREE.Material,
    geometry: object.geometry, owner, depth: (object.userData.coplanarDepthOffset ?? 0) as number,
    ties: (object.userData.coplanarDepthTies ?? 0) as number, live: true, gear: true });
  for (const env of units) {
    const seats = new Map<string, THREE.Object3D>(); // (an end wheel's body and hardware turn as one)
    for (const { batch, entries } of env.spinnerInstances) {
      if (batch.parent !== hullG || Array.isArray(batch.material)) continue;
      for (const { instanceId, x, y, z, r, scaleX } of entries) {
        const seat = [x, y, z, r, scaleX].join(), owner = seats.get(seat) ?? new THREE.Object3D();
        seats.set(seat, owner);
        const range = batch.getGeometryRangeAt(batch.getGeometryIdAt(instanceId))!;
        const follow = (): void => { batch.getMatrixAt(instanceId, owner.matrixWorld); owner.matrixWorld.premultiply(batch.matrixWorld); };
        ends.push({ ...pieceOf(batch, owner), range: { start: range.start, count: range.count }, follow });
      }
    }
    const left = env.made.filter(({ im, list }) => im.parent === hullG && !Array.isArray(im.material) && list.length > 0);
    while (left.length) {
      const base = left.shift()!, places = base.list.map((entry) => entry.suspensionSource ?? entry);
      const pieces = [{ ...pieceOf(base.im, hullG), outset: 0 }];
      for (const layer of [...left]) {
        const outset = (Math.abs(layer.list[0].x) - Math.abs(base.list[0].x));
        if (layer.list.length !== base.list.length || layer.list.some((entry, i) => (entry.suspensionSource ?? entry) !== places[i]
          || entry.y !== base.list[i].y || entry.z !== base.list[i].z || entry.r !== base.list[i].r
          || Math.abs(entry.x - base.list[i].x - Math.sign(base.list[i].x) * outset) > 1e-9)) continue;
        left.splice(left.indexOf(layer), 1);
        pieces.push({ ...pieceOf(layer.im, hullG), outset });
      }
      if (pieces.length > 1) sets.push({ instances: base.im, pieces });
    }
  }
  return { ends, sets };
}

export interface NearHullPort {
  readonly root: THREE.Object3D;
  readonly hullG: THREE.Object3D;
  /** The vehicle's spec id. */
  readonly id: string;
  /** (pipelines-292) Its running gear, for a whole draw's wheels. */
  gears(): readonly WheelUnit[];
  /** The vehicle's plain draws at this range, its small battle details among them whether they show now or not. */
  livePieces(whole: boolean): FarHullPiece[];
  /** A draw was built: the vehicle's ground reference round it, and its dispose with the vehicle's. */
  adopt(draw: FarHullDraw): void;
  /** (pipelines-292) Dispose a draw it adopted. */
  drop(draw: FarHullDraw): void;
  /** A switch moved (__FAR_HULL_DEBUG), and whether a whole draw stands in for the parts now. */
  switched(whole: boolean): void;
}

export interface NearHull {
  /** One frame at `viewDistM` (undefined: an inspection view; `allowed` false: a wreck, or the far LOD draws). */
  sync(viewDistM: number | undefined, allowed: boolean, onScreen: boolean): void;
  /** Whether the far running gear stands in for the wheels: told before it parks them and after it gives them back. */
  gearFar(far: boolean): void;
  /** Whether a whole draw stands in for the parts now (their far copies stay out). */
  whole(): boolean;
  /** (entry-292) Build a whole draw a slice a step, for a covered load to draw once: hidden, and its links still the
   * battle's (cached by then). Its end says whether there is one. */
  prepare(): Generator<void, boolean, void>;
  /** Give every part its own draw now, and forget a build under way (it read the live parts). */
  stop(): void;
  /** stop, and dispose what was built (a Garage hero home from battle: its paint may change there). */
  forget(): void;
  /** Run `read` with every part its own draw (the damage panel clones the vehicle for its plan). */
  asParts<T>(read: () => T): T;
}

/** Link the programs `mesh` (hidden, in `root`) will draw with, a step a frame; its end says whether they are ready to
 * draw (false: the vehicle left the scene or the links took too long, ask again). */
export type HullDrawLink = (root: THREE.Object3D, mesh: THREE.Mesh) => Generator<void, boolean, void>;

export function createNearHull(port: NearHullPort, link?: HullDrawLink): NearHull {
  const { root } = port;
  let whole = wholeNearHullFor(port.id), draws: FarHullDraw[] = [], tried = false;
  let steps: Generator<void, FarHullDraw[], void> | null = null;
  let active = false, farGear = false;
  let links: ReturnType<HullDrawLink> | null = null;
  const linked = new WeakSet<FarHullDraw>();
  const ready = (draw: FarHullDraw): boolean => !whole || !link || linked.has(draw);
  /** The other kind's draws, kept once built (only the debug switch ever builds both). */
  let other: { draws: FarHullDraw[]; tried: boolean } = { draws: [], tried: false };
  let at: number | undefined, may = false;
  const stands = (): boolean => at !== undefined && may
    && (whole || at >= (active ? NEAR_HULL_RETURN_M : NEAR_HULL_ENTER_M));
  const show = (on: boolean): void => {
    active = on;
    draws.forEach((draw, i) => {
      const shown = on && nearHullDrawEnabled() && ready(draw);
      draw.showGear(!farGear);
      draw.mesh.visible = shown && !(i > 0 && farGear); // (every draw after the hull's is a set of wheels)
      draw.parkLive(shown);
    });
  };
  const buildSteps = function* (): Generator<void, FarHullDraw[], void> {
    const pieces = port.livePieces(whole).filter((piece) => !piece.deforming);
    if (!whole) {
      const draw = yield* buildHullDrawSteps(root, pieces, SHADOW_ONLY_LAYER, { cell: NEAR_HULL_CELL_M, exact: true, name: 'nearHullDraw' });
      return draw ? [draw] : [];
    }
    const { ends, sets } = wheelPieces(port.gears(), port.hullG), terms = { cell: 0, exact: true, whole: true };
    const hull = yield* buildHullDrawSteps(root, [...pieces, ...ends], SHADOW_ONLY_LAYER, { ...terms, name: 'nearHullDraw' });
    if (!hull) return [];
    const built = [hull];
    for (const { instances, pieces: layers } of sets) {
      const draw = yield* buildHullDrawSteps(root, layers, SHADOW_ONLY_LAYER, { ...terms, instances, carrier: hull.carrier, name: 'nearHullWheels' });
      if (draw) built.push(draw);
    }
    return built;
  };
  /** Build a slice; the parts give way once it is done (a whole draw: once it is linked too). */
  const build = (startedAt = performance.now()): void => {
    steps ??= buildSteps();
    let step = steps.next();
    while (!step.done && performance.now() - startedAt < HULL_DRAW_BUILD_MS) step = steps.next();
    if (!step.done) return;
    steps = null;
    tried = true;
    releaseHullDrawBuild(root);
    draws = step.value;
    for (const draw of draws) port.adopt(draw);
    if (whole) wholeNearDraws.set(root, draws.map((draw) => draw.mesh));
    const [hull] = draws;
    root.userData.nearHullDraw = hull ? { carried: hull.pieces.length, fallbacks: hull.fallbacks,
      vertices: hull.mesh.geometry.getAttribute('position').count, wheelDraws: draws.length - 1 } : { refusal: farHullRefusal() };
    show(active);
  };
  /** One step of `draw`'s links; its parts give way once they are ready. */
  const stepLinks = (draw: FarHullDraw): void => {
    links ??= link!(root, draw.mesh);
    const step = links.next();
    if (!step.done) return;
    links = null;
    if (!step.value) return;
    linked.add(draw);
    show(active);
  };
  const stopBuild = (): void => { steps?.return([]); links?.return(false); steps = links = null; };
  const stop = (): void => {
    if (active) show(false);
    stopBuild();
    releaseHullDrawBuild(root);
  };
  const forget = (): void => {
    stop();
    for (const draw of [...draws, ...other.draws]) port.drop(draw);
    wholeNearDraws.delete(root);
    draws = [];
    tried = false;
    other = { draws, tried };
  };
  const stoodIn = (): boolean => whole && active && draws.length > 0 && nearHullDrawEnabled() && ready(draws[0]);
  // a switch moved (`?nearHullDraw`, __FAR_HULL_DEBUG.setNear)
  registerFarHullVehicle(root, () => {
    if (wholeNearHullFor(port.id) !== whole) {
      show(false);
      stopBuild();
      [{ draws, tried }, other, whole] = [other, { draws, tried }, !whole];
      active = stands();
    }
    if (active) show(true);
    port.switched(stoodIn());
  });
  return {
    sync(viewDistM, allowed, onScreen) {
      at = viewDistM;
      may = allowed;
      if (draws.some((draw) => draw.stale())) forget();
      const near = stands();
      if (near !== active) show(near);
      if (!near || !onScreen) return;
      const startedAt = performance.now();
      if (!tried && nearHullDrawEnabled() && claimHullDrawBuild(root, startedAt)) build(startedAt);
      const next = draws.find((draw) => !ready(draw));
      if (next) stepLinks(next);
      for (const draw of draws) draw.update();
    },
    gearFar(far) {
      if (far === farGear) return;
      farGear = far;
      if (active) show(true);
    },
    whole: stoodIn,
    *prepare() {
      while (whole && !tried && nearHullDrawEnabled()) { build(); yield; }
      return whole && draws.length > 0;
    },
    stop,
    forget,
    asParts(read) {
      const was = active;
      if (was) show(false);
      try { return read(); }
      finally { if (was) show(true); }
    },
  };
}
