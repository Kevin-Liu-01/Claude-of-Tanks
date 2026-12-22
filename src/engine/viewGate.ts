/**
 * viewGate.ts (2026-12-21, occlusion-cull-287): what a live battle frame's colour pass need not work on, because it cannot
 * reach the screen. The one owner of that decision; colourPassGate.ts holds the slot it is asked through.
 *
 * Two tests, both certain when they say no (a doubt draws):
 *  - Off the view: an instanced world pool of the kinds `poolPadM` names, none of whose instances meets the camera's
 *    frustum. Three asks one sphere round the whole pool, and the pools whose instances move opt out of even that, so a
 *    map-wide pool runs every vertex wherever the camera looks. Such a pool is still submitted, one triangle an instance
 *    long: without its calls the GPU's frame got longer at some views (docs/PERFORMANCE.md "View gate"), and submitted it
 *    keeps its uploads and its programs' first use where they always were.
 *  - Behind the ground: a vehicle, or a static hulk (userData.wreckHulk), whose padded cylinder terrainSkyline.ts finds
 *    under the drawn ground's skyline. It leaves the pass whole. The player's own vehicle, a wreck in play, a vehicle with
 *    something moving hung on it (userData.viewKeep: a mission mount, thruster flames) and anything unbounded always draw.
 *
 * Three gathers the colour pass's render list at the start of `renderer.render`, then draws the shadow maps, then the
 * list. The gate makes a vehicle invisible just before that call, and the shadow maps' render, held for that one call,
 * makes it visible again before any map walks the scene; the pools are shortened only once the maps are drawn. So every
 * shadow, the static shadow cache's hash, and every other camera (the minimap's capture, the warms, the Studio, the
 * tools) see the world as it is.
 *
 * Decided afresh for each scene pass from the camera about to draw it, so a cut, a fast turn, a split screen's second pane
 * or a crater never shows a frame of the last answer. `?viewGate=0` or `__VIEW_GATE.off` draws everything; `pools` and
 * `ground` switch the halves for an A/B.
 */
import { Box3, Frustum, Matrix4, Sphere, Vector3, type Camera, type WebGLRenderer, type InstancedMesh, type Mesh, type Object3D } from 'three';
import type { ColourPassGate, GatedVehicle } from './colourPassGate.ts';
import { createTerrainSkyline, type SkylineChunk, type SkylineCylinder, type TerrainSkyline } from './terrainSkyline.ts';

/** The pools the gate may ask instance by instance, and how far a vertex may stand outside its instance's own bounds,
 * metres. Each draws every instance from its matrix alone (a break, a topple or a new place writes the matrix): the props'
 * destructibles, baked models and boulders, where a metre covers the walls' settling and the far forms' folds, and the
 * near trees, whose crowns sway. Any other pool (billboards turned in the shader, wires, particles) always draws. */
function poolPadM(mesh: Object3D): number | null {
  if (mesh.userData.treeLod === 'near') return 3;
  return /^(destructible|baked|rock-variant)-/.test(mesh.name) ? 1 : null;
}

interface PoolRecord {
  readonly mesh: InstancedMesh;
  readonly padM: number;
  /** Per instance x y z r in the world (the pools stand in the frozen world root); r < 0 an instance scaled away. */
  spheres: Float32Array;
  count: number;
  version: number;
  geometry: Mesh['geometry'] | null;
  /** The instance that met the view last: asked first, so a pool in view costs one test. */
  seen: number;
  /** The geometry's own draw range, held while the pool is shortened. */
  start: number;
  length: number;
}

/** What a vehicle's tree reaches, in its root's frame: a cylinder of `radius` round the root's axis from `low` to `top`,
 * measured with its rigs (the hull on its springs, the turret, the gun) turned as `turns` holds them. */
interface VehicleBound { radius: number; top: number; low: number; age: number; rigs: Object3D[]; turns: number[] }

/** Round a vehicle's measured reach: what its rigs move within the turns below, its springs' travel, an antenna's sway. */
const VEHICLE_PAD_M = 1;
/** A rig that has turned further than this since the measure (a quaternion's component: ~1.7 degrees, a turret's bearing
 * ~11) has the vehicle measured again at once: a gun climbs metres in the frames between two measures. */
const RIG_TURN = 0.015, TURRET_TURN = 0.1;
/** Live frames between two measures of a vehicle at rest: a fitting shown or lost. */
const VEHICLE_MEASURE_FRAMES = 45;
/** Past this reach a tree is no vehicle's (an effect with open bounds hangs in it): it always draws. */
const VEHICLE_MAX_REACH_M = 30;

export interface ViewGateStats { pools: number; poolsOff: number; vehicles: number; vehiclesOff: number; solids: number; solidsOff: number; ground: number; ms: number }

/** `hidden` (an array the page supplies) lists what the last scene pass left out or shortened, and `restore` puts it all
 * back at once, for tools/occlusion-census.mjs --gate;
 * `liftM` and `shrinkM` break the two tests on purpose (the ground read that much higher, the pools' bounds that much
 * smaller), so that check can show it catches a wrong answer. */
interface ViewGateDebug { off?: boolean; pools?: boolean; ground?: boolean; stats?: ViewGateStats; hidden?: Object3D[]; restore?: () => void; liftM?: number; shrinkM?: number }

/** @param groups the world's groups whose direct children hold the pools and the hulks (their lists may grow). */
export function createViewGate(groups: readonly Object3D[], terrain: { chunks: readonly SkylineChunk[]; chunkSize: number } | null): ColourPassGate & { readonly stats: ViewGateStats } {
  const queryOff = typeof location !== 'undefined' && /[?&]viewGate=0(&|$)/.test(location.search ?? '');
  const skyline: TerrainSkyline | null = terrain ? createTerrainSkyline(terrain.chunks, terrain.chunkSize) : null;
  const pools: PoolRecord[] = [];
  const solids: { mesh: Mesh; geometry: Mesh['geometry'] | null; cylinder: SkylineCylinder }[] = [];
  const childCounts = groups.map(() => -1);
  const vehicleBounds = new WeakMap<Object3D, VehicleBound>();
  const stats: ViewGateStats = { pools: 0, poolsOff: 0, vehicles: 0, vehiclesOff: 0, solids: 0, solidsOff: 0, ground: 0, ms: 0 };
  const projection = new Matrix4(), instance = new Matrix4(), toRoot = new Matrix4();
  const frustum = new Frustum(), sphere = new Sphere(), box = new Box3(), eye = new Vector3();
  const cylinder: SkylineCylinder = { x: 0, z: 0, radius: 0, top: 0 };
  let frame = 0, firstMeasureAt = -1, liftM = 0, shrinkM = 0;
  let listed: Object3D[] | null = null;

  const hidden: Object3D[] = [];
  function hide(object: Object3D): void {
    object.visible = false;
    hidden.push(object);
    listed?.push(object);
  }
  /** The pools off this pass's view, and whether they stand shortened now. */
  const off: PoolRecord[] = [];
  let shortened = false;
  function shorten(): void {
    for (let i = 0; i < off.length; i++) {
      const { drawRange } = off[i].mesh.geometry;
      off[i].start = drawRange.start; off[i].length = drawRange.count;
      if (drawRange.count > 3) drawRange.count = 3;
    }
    shortened = true;
  }
  function restore(): void {
    if (shortened) for (let i = 0; i < off.length; i++) off[i].mesh.geometry.setDrawRange(off[i].start, off[i].length);
    shortened = false;
    off.length = 0;
  }

  type ShadowMap = WebGLRenderer['shadowMap'];
  let shadowMap: ShadowMap | null = null, shadowRender: ShadowMap['render'] | null = null;
  function release(): void {
    for (let i = 0; i < hidden.length; i++) hidden[i].visible = true;
    hidden.length = 0;
    if (shadowMap?.render === releaseThenRender) shadowMap.render = shadowRender!;
  }
  /** Stands in for the shadow maps' render for one call: everything back first, then the render as it was, then the
   * pools shortened for the colour pass that follows. (A probe that wraps the same render may put this back later: it
   * then only passes the call on.) */
  const releaseThenRender: ShadowMap['render'] = (lights, scene, camera) => {
    release();
    shadowRender!.call(shadowMap, lights, scene, camera);
    if (off.length && !shortened) shorten();
  };
  function after(): void {
    release();
    restore();
  }

  function gather(): void {
    let same = true;
    for (let i = 0; i < groups.length; i++) if (childCounts[i] !== groups[i].children.length) same = false;
    if (same) return;
    const known = new Map(pools.map((pool) => [pool.mesh as Object3D, pool]));
    pools.length = 0;
    solids.length = 0;
    for (let i = 0; i < groups.length; i++) {
      childCounts[i] = groups[i].children.length;
      for (const child of groups[i].children) {
        const mesh = child as InstancedMesh;
        const padM = mesh.isInstancedMesh ? poolPadM(mesh) : null;
        if (padM !== null) {
          pools.push(known.get(child) ?? { mesh, padM, spheres: new Float32Array(0), count: 0, version: -1, geometry: null, seen: 0, start: 0, length: 0 });
        } else if (child.userData.wreckHulk && mesh.isMesh) {
          solids.push({ mesh, geometry: null, cylinder: { x: 0, z: 0, radius: Infinity, top: Infinity } });
        }
      }
    }
    // (a geometry another mesh draws too cannot be shortened for one of them)
    const users = new Map<Mesh['geometry'], number>();
    for (const group of groups) for (const child of group.children) {
      const { geometry } = child as Mesh;
      if (geometry && child.layers.isEnabled(0)) users.set(geometry, (users.get(geometry) ?? 0) + 1);
    }
    for (let i = pools.length - 1; i >= 0; i--) if ((users.get(pools[i].mesh.geometry) ?? 0) > 1) pools.splice(i, 1);
    stats.pools = pools.length;
    stats.solids = solids.length;
  }

  /** The pool's instance spheres, read again when its matrices, count or geometry changed. */
  function readPool(pool: PoolRecord): void {
    const { mesh } = pool, matrices = mesh.instanceMatrix, geometry = mesh.geometry;
    if (pool.version === matrices.version && pool.geometry === geometry && pool.count >= mesh.count) return;
    if (!geometry.boundingSphere) geometry.computeBoundingSphere();
    const bound = geometry.boundingSphere;
    // (room for the whole pool, so a pool that grows allocates once)
    if (pool.spheres.length < matrices.count * 4) pool.spheres = new Float32Array(matrices.count * 4);
    pool.version = matrices.version;
    pool.geometry = geometry;
    pool.count = mesh.count;
    const out = pool.spheres;
    for (let i = 0; i < mesh.count; i++) {
      instance.fromArray(matrices.array, i * 16).premultiply(mesh.matrixWorld);
      const scale = instance.getMaxScaleOnAxis();
      if (bound && Number.isFinite(bound.radius)) sphere.center.copy(bound.center).applyMatrix4(instance);
      out[i * 4] = sphere.center.x; out[i * 4 + 1] = sphere.center.y; out[i * 4 + 2] = sphere.center.z;
      out[i * 4 + 3] = !bound || !Number.isFinite(bound.radius) ? Infinity : scale > 1e-6 ? bound.radius * scale + pool.padM : -1;
    }
  }

  function poolInView(pool: PoolRecord): boolean {
    const s = pool.spheres, count = pool.mesh.count, planes = frustum.planes;
    if (pool.seen >= count) pool.seen = 0;
    for (let k = 0; k < count; k++) {
      const i = k === 0 ? pool.seen : k <= pool.seen ? k - 1 : k;
      const r = s[i * 4 + 3];
      if (r < 0) continue;
      const x = s[i * 4], y = s[i * 4 + 1], z = s[i * 4 + 2];
      let inside = true;
      for (let p = 0; p < 6 && inside; p++) {
        const { normal, constant } = planes[p];
        inside = normal.x * x + normal.y * y + normal.z * z + constant >= shrinkM - r;
      }
      if (inside) { pool.seen = i; return true; }
    }
    return false;
  }

  let reach = 0, over = 0, under = 0;
  let rigs: Object3D[] = [];
  const measureNode = (node: Object3D): void => {
    if (node.name.startsWith('rig_')) rigs.push(node);
    const mesh = node as InstancedMesh;
    if (!mesh.geometry) return;
    // (an instanced or batched layer keeps a box of its own; the rest have their geometry's)
    const own = mesh as unknown as { boundingBox?: Box3 | null; computeBoundingBox?(): void };
    if (own.boundingBox === null) own.computeBoundingBox?.();
    if (!own.boundingBox && !mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
    const bound = own.boundingBox ?? mesh.geometry.boundingBox;
    if (!bound || bound.isEmpty()) return; // nothing in it
    box.copy(bound).applyMatrix4(instance.multiplyMatrices(toRoot, node.matrixWorld));
    const x = Math.max(-box.min.x, box.max.x), z = Math.max(-box.min.z, box.max.z);
    reach = Math.max(reach, Math.sqrt(x * x + z * z));
    over = Math.max(over, box.max.y);
    under = Math.min(under, box.min.y);
  };
  /** The reach of everything hung in a vehicle's tree, shown or not, in its root's frame: both as the last render left
   * them (so before the root takes this frame's pose). */
  function measureVehicle(root: Object3D, bound: VehicleBound): void {
    reach = over = under = 0;
    rigs = bound.rigs;
    rigs.length = 0;
    toRoot.copy(root.matrixWorld).invert();
    root.traverse(measureNode);
    bound.radius = reach + VEHICLE_PAD_M;
    bound.top = over + VEHICLE_PAD_M;
    bound.low = under - VEHICLE_PAD_M;
    bound.age = frame;
    for (let i = 0; i < rigs.length; i++) {
      const q = rigs[i].quaternion;
      bound.turns[i * 4] = q.x; bound.turns[i * 4 + 1] = q.y; bound.turns[i * 4 + 2] = q.z; bound.turns[i * 4 + 3] = q.w;
    }
  }
  /** Whether a rig has turned past what the pad covers since the vehicle was measured. */
  function rigsTurned(bound: VehicleBound): boolean {
    for (let i = 0; i < bound.rigs.length; i++) {
      const q = bound.rigs[i].quaternion, turns = bound.turns, turret = bound.rigs[i].name.startsWith('rig_turret');
      if (Math.abs(q.x - turns[i * 4]) > RIG_TURN || Math.abs(q.z - turns[i * 4 + 2]) > RIG_TURN
        || Math.abs(q.y - turns[i * 4 + 1]) > (turret ? TURRET_TURN : RIG_TURN)
        || Math.abs(q.w - turns[i * 4 + 3]) > (turret ? TURRET_TURN : RIG_TURN)) return true;
    }
    return false;
  }

  function vehicleBehindGround(root: Object3D, index: number): boolean {
    let bound = vehicleBounds.get(root);
    if (!bound) {
      // (a first measure reads every vertex of a vehicle new to the page: one a frame)
      if (firstMeasureAt === frame) return false;
      firstMeasureAt = frame;
      bound = { radius: Infinity, top: Infinity, low: 0, age: 0, rigs: [], turns: [] };
      vehicleBounds.set(root, bound);
      measureVehicle(root, bound);
    } else if (frame - bound.age >= VEHICLE_MEASURE_FRAMES + index % 8) measureVehicle(root, bound);
    if (!(bound.radius < VEHICLE_MAX_REACH_M) || !(bound.top < VEHICLE_MAX_REACH_M)) return false;
    if (!underSkyline(root, bound)) return false;
    // the rigs as this frame turns them: a turned one shows for the frame that measures it again
    if (!rigsTurned(bound)) return true;
    bound.age = -Infinity;
    return false;
  }
  function underSkyline(root: Object3D, bound: VehicleBound): boolean {
    root.updateWorldMatrix(true, false); // this frame's pose: the render writes it only after the gate
    // the upright cylinder round the tilted one
    const e = root.matrixWorld.elements, up = Math.min(1, Math.abs(e[5])), lean = Math.sqrt(1 - up * up);
    if (e[5] <= 0) return false;
    cylinder.x = e[12];
    cylinder.z = e[14];
    cylinder.radius = bound.radius + lean * Math.max(bound.top, -bound.low);
    cylinder.top = e[13] + bound.top * up + bound.radius * lean;
    return skyline!.hides(eye.x, eye.y, eye.z, cylinder, liftM);
  }

  function solidCylinder(solid: (typeof solids)[number]): SkylineCylinder {
    const { geometry } = solid.mesh;
    if (solid.geometry !== geometry) {
      solid.geometry = geometry;
      if (!geometry.boundingBox) geometry.computeBoundingBox();
      const c = solid.cylinder;
      if (geometry.boundingBox && !geometry.boundingBox.isEmpty()) {
        box.copy(geometry.boundingBox).applyMatrix4(solid.mesh.matrixWorld);
        c.x = (box.min.x + box.max.x) / 2; c.z = (box.min.z + box.max.z) / 2; c.top = box.max.y;
        c.radius = Math.hypot(box.max.x - box.min.x, box.max.z - box.min.z) / 2;
      } else c.radius = Infinity;
    }
    return solid.cylinder;
  }

  // hot-path: every scene pass of a live battle frame
  function gate(camera: Camera, vehicles: readonly GatedVehicle[] | null, debug: ViewGateDebug | undefined): void {
    listed = debug?.hidden ?? null;
    if (listed) listed.length = 0;
    if (debug) debug.stats = stats;
    liftM = debug?.liftM ?? 0;
    shrinkM = debug?.shrinkM ?? 0;
    stats.poolsOff = stats.vehicles = stats.vehiclesOff = stats.solidsOff = 0;
    if (debug?.off ?? queryOff) return;
    frame++;
    gather();
    camera.updateMatrixWorld();
    eye.setFromMatrixPosition(camera.matrixWorld);
    if (debug?.pools !== false) {
      projection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
      frustum.setFromProjectionMatrix(projection, camera.coordinateSystem, (camera as { reversedDepth?: boolean }).reversedDepth);
      for (let i = 0; i < pools.length; i++) {
        const { mesh } = pools[i];
        if (!mesh.visible || mesh.count === 0 || !mesh.layers.test(camera.layers)) continue;
        readPool(pools[i]);
        if (poolInView(pools[i])) continue;
        off.push(pools[i]);
        listed?.push(mesh);
        stats.poolsOff++;
      }
    }
    if (!skyline || debug?.ground === false) return;
    skyline.sync();
    stats.ground = skyline.current;
    if (!skyline.current) return;
    if (vehicles) {
      for (let i = 0; i < vehicles.length; i++) {
        const vehicle = vehicles[i], root = vehicle.visual?.root;
        if (!root?.visible || vehicle.isPlayer || vehicle.combat?.destroyed || root.userData.viewKeep) continue;
        stats.vehicles++;
        if (!vehicleBehindGround(root, i)) continue;
        hide(root);
        stats.vehiclesOff++;
      }
    }
    for (let i = 0; i < solids.length; i++) {
      const { mesh } = solids[i];
      if (!mesh.visible) continue;
      const c = solidCylinder(solids[i]);
      if (!(c.radius < VEHICLE_MAX_REACH_M) || !skyline.hides(eye.x, eye.y, eye.z, c, liftM)) continue;
      hide(mesh);
      stats.solidsOff++;
    }
  }

  return {
    stats,
    before(renderer, camera, vehicles) {
      if (hidden.length || off.length) return; // (a render inside the gated one)
      const debug = (globalThis as { __VIEW_GATE?: ViewGateDebug }).__VIEW_GATE;
      const startedAt = debug ? performance.now() : 0;
      gate(camera, vehicles, debug);
      if (hidden.length || off.length) {
        shadowMap = renderer.shadowMap;
        if (shadowMap.render !== releaseThenRender) shadowRender = shadowMap.render;
        shadowMap.render = releaseThenRender;
      }
      if (debug) { debug.restore = after; stats.ms = performance.now() - startedAt; }
    },
    after,
  };
}
