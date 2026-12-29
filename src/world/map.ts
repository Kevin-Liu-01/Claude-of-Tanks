import type { WaterDisturbance } from './shallowWater.ts';
import type { RuntimeValue } from '../runtimeTypes.ts';
import { createSourcedTextureState, type SourcedTextureResult, type SourcedTextureState } from './sourcedTextureReceipt.ts';
// src/world/map.ts — composes terrain meshes + vegetation + props into the World.
// Contract: docs/ARCHITECTURE.md §2.7 (World shape), §3.2 (layout rules).
// Which battlefield gets built is driven by a map config (src/world/maps/*):
// createMap(engineCtx, { mapId }) — any id from maps/index.ts MAP_IDS.

import * as THREE from 'three';
import {
  createHeightField,
  createHeightFieldAsync,
  buildTerrainMeshes,
  buildTerrainMeshesAsync,
  finishHorizonRingAsync,
  sampleSplatNoise,
} from './terrain.ts';
// The visual horizon installs the ring the terrain meshes are built with (horizonRingHook.ts).
import './maps/horizon.ts';
// Round 73 (2026-09-25): the tall-grass tier and the pressure field its blades bend to
import { createTallGrass, type TallGrass } from './tallGrass.ts';
// item 45 (2026-10-22): the ruts behind the tanks
import { createTrackMarks, trackMarkSegmentsFor, type TrackMarks, type TrackMarksHull } from './trackMarks.ts';
import type { GroundDisturbance } from './groundPressure.ts';
import type { HeightField, TerrainMapConfig } from './terrain.ts';
import {
  createVegetation,
  createVegetationAsync,
  outlandAdoptable,
  outlandTreesEnabled,
} from './vegetation.ts';
import type { OutlandTreeSpec, TreeObstacle } from './vegetation.ts';
import { bindHorizonForestImpostors } from './horizonForestImpostors.ts';
import type { HorizonPanoramaHandle } from './horizonPanorama.ts';
import {
  createProps,
  createPropsAsync,
  plannedKitRenderPaints,
  plannedSurfacePaints,
  preloadPropModels,
} from './props.ts';
import { createGroundLitter, groundLitterProfile, type GroundLitter, type GroundLitterConfig } from './groundLitter.ts';
import type { CrushableRecord } from './props.ts';
import type { BattlefieldMapConfig } from './maps/index.ts';
import { createGroundCoverClearance } from './groundCoverClearance.ts';
import { withGroundCoverHoles, type GroundCoverHole } from './sceneryPlan.ts';
import { clearShrubsFromSolids } from './shrubClearance.ts';
import { prepareSourcedTerrain, setPhotoLoadGate } from './sourcedTextures.ts';
import { loadPhotoLeaves } from './photoLeaves.ts';
import { loadPhotoGrass } from './photoGrass.ts';
import { classFetch } from '../engine/fetchClasses.ts';
import { getDeviceTier, resolvePresetName } from '../engine/quality.ts';
import { splitProgramVariants } from '../engine/programVariants.ts';
import { disposeObject3DResources } from '../engine/resourceLifetime.ts';
import { loadEarthLand, skyDrawsEarth } from '../engine/earthLandAccess.ts';
import type { StructureGroundOcclusionHandle } from '../engine/structureGroundOcclusion.ts';
import { createStructureGroundOcclusion } from '../engine/structureGroundOcclusionRuntime.ts';
import { colourPass } from '../engine/colourPassGate.ts';
import { createViewGate } from '../engine/viewGate.ts';
import type { SkylineChunk } from '../engine/terrainSkyline.ts';
import { aureoleSunOf } from '../engine/structureAureoleBake.ts';
import { startHorizonRingBuild } from './horizonRingPrefetch.ts';
import { selectHinterland } from './hinterland/select.ts';
import { startHinterlandBuild } from './hinterland/prefetch.ts';
import { bindHinterlandTreeImpostors } from './hinterland/trees.ts';
import { HINTERLAND_DEPTH_MARGIN_M } from './hinterland/project.ts';
import { worldBuildConfig, type BuildMapConfig } from './worldBuildConfig.ts';
import { loadMapKits } from './worldKits.ts';
import { startPlannedWreckBakes, type WreckBakePrefetch } from './wreckBakePrefetch.ts';
import { loadWreckBakeFacts } from './wreckBakeFacts.ts';
import { shareInBackground } from './sharedVertices.ts';
import { bakeDeferredWrecks, type DeferredWreckPlan, type DeferredWreckStats } from './deferredWrecks.ts';
import { startSurfacePaints } from './surfacePaintPrefetch.ts';
import { splitMinimapWater } from './minimapWaterPatches.ts';
import { buildVisibleWaterRaster, type VisibleWaterRaster } from './visibleWater.ts';
import { quantizeWorldCollision } from './collisionRecordPacking.ts';
import {
  createObstacleGrid,
  shellPassesThroughCollisionRecord,
  nearestColliderHitAlongRay,
  type ColliderRayHit,
  type CollisionRecord,
  type ObstacleQuery,
} from './collision.ts';
import {
  createStructureDamageSeam, measureDeferredStructures, patchStructureMaterialEntries, type StructureDamageSeam, type StructureMaterialInfo,
} from './structureDamageSeam.ts';
import { createStructureDamage } from '../sim/structureDamage.ts';

/** The idle measurer's slice a frame (ms): the structures' deferred damage measures (structureDamageSeam.ts). */
const DEFERRED_MEASURE_MS = 2;

// (entry-bytes-278) the client's world gates the sourced photographs with the fetch classes' decor slots; the match core
// reaches sourcedTextures.ts without this module, so it never carries the scheduler (driver-boundaries' pin)
setPhotoLoadGate((start) => classFetch('decor', start));
import { createDeformedHeightField, rubbleHeightFor, type TerrainDeformation } from '../sim/terrainDeformation.ts';
import { TERRAIN_CRATER_LATTICE, installTerrainCraterMesh } from './terrainCraterMesh.ts';
import { mapCraterStamps, type MapCraterStamp } from './mapCraters.ts';
import { createGroundCoverCraters, type GroundCoverStaticLift } from './groundCoverCraters.ts';

/**
 * (roster-growth-279) The height field's track-marks flag, made outside createMap: a closure made inside it shares the
 * build's whole scope (terrain, vegetation, props, every mesh and canvas), so whatever kept the height field (a HUD's
 * line-of-sight field) kept the whole world. This one closes over the track marks alone.
 */
function trackMarksActiveOf(marks: TrackMarks): () => boolean {
  return () => marks.active();
}

type EngineContext = Parameters<typeof buildTerrainMeshes>[1] &
  Parameters<typeof createVegetation>[1] &
  Parameters<typeof createProps>[1] & {
  scene: THREE.Scene;
  /** Releases a lit material from the cascaded-shadow setup (main.ts engine context). */
  releaseShadowMaterial?(material: THREE.Material): void;
  /**
   * (perf-247) A finished subsystem (the terrain, the vegetation, the props), offered for its forward programs while the
   * rest of the world builds: the GPU process links them beside the build instead of under the first frame.
   */
  submitBuiltPrograms?(root: THREE.Object3D): void;
};

interface WorldOptions {
  mapId?: string;
  seed?: number;
  /** Frontline Assault builds carve the trench system into the terrain. */
  terrainVariant?: 'assault-trenches';
}

interface WorldSlicingOptions {
  fineSlices?: boolean;
  /**
   * (2026-11-02 audit R1) The owner of a build that fails or is cancelled part way: it releases the subsystems already
   * built (their roots), with the same keep rules as a released world (worldBuildCoordinator.ts). Absent (receipts), the
   * build disposes them itself, keeping whatever the scene still shows.
   */
  abandon?(roots: THREE.Object3D[]): void;
}

type WorldBuildProgress = (label: string, fraction: number) => Promise<void> | void;
type BuildSliceProgress = (completed: number, total: number, part?: string) => Promise<void>;

interface SpawnLayoutPoint {
  x: number;
  z: number;
  yaw?: number;
}

interface LayoutDisc {
  x: number;
  z: number;
  r: number;
}

type WorldHeightField = HeightField;

/** The ground's place in the opaque list: after the default 0, before the overlays' 1. */
const GROUND_RENDER_ORDER = 0.5;

interface TerrainUserData {
  sourcedTexturesReady?: Promise<SourcedTextureResult[]>;
  cancelSourcedTextures?(): void;
  streamingStats?: RuntimeValue;
  updateLOD(cameraPosition: THREE.Vector3): void;
  updateWater?(deltaSeconds: number, anchorX?: number, anchorZ?: number): void;
  compileWaterPrograms?(): number;
  disposeWater?(): void;
  resetWater?(): void;
  setWaterTime?(timeSeconds: number): void;
  setWaterDisturbances?(sources: readonly WaterDisturbance[]): void;
  warmStreaming?(cameraPosition: THREE.Vector3, maxJobs: number): number;
  /** Ground lane (2026-10-03): the vegetation's woods mask into the terrain material and onto the height field. */
  applyWoodsMask?(mask: Float32Array): void;
  [key: string]: RuntimeValue;
}

type TerrainRoot = ReturnType<typeof buildTerrainMeshes> & { userData: TerrainUserData };

function isTerrainRoot(root: ReturnType<typeof buildTerrainMeshes>): root is TerrainRoot {
  return typeof root.userData.updateLOD === 'function';
}

function requireTerrainRoot(root: ReturnType<typeof buildTerrainMeshes>): TerrainRoot {
  if (!isTerrainRoot(root)) {
    throw new TypeError('terrain root is missing its LOD update contract');
  }
  return root;
}

function isTreeObstacle(record: CollisionRecord): record is TreeObstacle {
  return Number.isInteger(record.treeIdx);
}

export interface ConcealmentDisc {
  x: number;
  z: number;
  r: number;
  add: number;
}

type VegetationRuntime = ReturnType<typeof createVegetation>;

interface MapFeatureRecord {
  x: number;
  z: number;
  [key: string]: RuntimeValue;
}

type PropsRuntime = ReturnType<typeof createProps>;

export interface WorldRayHit {
  point: THREE.Vector3;
  normal: THREE.Vector3;
  dist: number;
  kind: 'terrain' | 'prop';
  record: CollisionRecord | null;
}

export interface WorldRuntime {
  mapId: string;
  /** Non-null for the assault-trenches build of this map; never reused for standard battles. */
  terrainVariant: 'assault-trenches' | null;
  /**
   * The device tier this world's placements were counted at (props environmentRichness, vegetation treeRichness): the
   * mobile tier places fewer props and trees, so its obstacle list is laid out otherwise than the desktop tier's — the
   * layout the multiplayer collision manifests are captured from (ghost-crunch lane, 2026-10-02).
   */
  layoutTier: 'mobile' | 'desktop';
  /** Release external callbacks at final eviction, not temporary dormancy. */
  dispose(): void;
  /**
   * (wreck-bake-after-reveal-278) Bake the hulks placed from their recorded facts and swap them for their stand-ins
   * (deferredWrecks.ts): called once the battle is shown. Null when this world has none; the same promise again after.
   * (props-291) The same moment starts the props' shared corners in the background (sharedVertices.ts).
   */
  bakeDeferredWrecks(focus?: [number, number] | null): Promise<DeferredWreckStats | null> | null;
  /** Readiness snapshot only; never performs streaming work. (battle-spikes-253: with the tall grass's near ring.) */
  getGrassWorkState(): ReturnType<VegetationRuntime['getGrassWorkState']> & { swardNearPending: number };
  /** (b17) The field walls' stone forms still to build near the camera (0 when every wanted cell has its stones):
   *  a readiness snapshot only, as the grass's. */
  getFieldWallWorkState(): { pending: number };
  config: BattlefieldMapConfig;
  heightField: WorldHeightField;
  minimapTextureState: SourcedTextureState;
  raycast(origin: THREE.Vector3, direction: THREE.Vector3, maxDistance: number): WorldRayHit | null;
  /** 2026-10-09 (the shadows lane): the ground's sky beside the solids (structureGroundOcclusion.ts); null on the phones. */
  groundOcclusion: StructureGroundOcclusionHandle | null;
  getObstacles(): CollisionRecord[];
  getColliders(): CollisionRecord[];
  queryObstacles: ObstacleQuery;
  getConcealment(): ConcealmentDisc[];
  /** DST-04: the map's pre-placed craters (world/mapCraters.ts), laid into every match's ground first. */
  getMapCraters(): readonly MapCraterStamp[];
  crushables: CrushableRecord[];
  crushProp(index: number, dx: number, dz: number, speedMetersPerSecond?: number): boolean;
  destructibles: RuntimeValue[];
  looseProps: RuntimeValue[];
  getLoosePropStats(): { total: number; active: number };
  tankWreckSpots: RuntimeValue[];
  utilityPolePlacements: RuntimeValue[];
  decorationGroundingReceipts: RuntimeValue[];
  crushObstacle(
    record: CollisionRecord | null | undefined,
    dx: number,
    dz: number,
    speedMetersPerSecond?: number,
    cause?: 'ram' | 'shell',
    /** `settled`: lay the prop at its final pose at once, no fall, no debris, no sound (state older than this viewer's view). */
    options?: { settled?: boolean },
  ): boolean;
  resetDestructibles(): void;
  /**
   * A hull this frame (world centre, yaw, its contact half extents): the map vehicles, small buildings, stalls and tents
   * it meets give under it (props.ts pressHull, propCrushPresentation.ts). Presentation only: never a sim input.
   */
  pressHull(x: number, z: number, yaw: number, halfLength: number, halfWidth: number): void;
  /** Whether a crush event the presentation never pressed sweeps a hull across the prop (the battle: on; the Studio,
   *  which presses with every hull on its tracks: off). */
  setCrushSweeps(on: boolean): void;
  /**
   * Step only the destruction's clock — props' falls, tosses and loose dressing, the felled trunks — by `dt` seconds
   * (2026-10-06: the Scene Studio's hulls crush what they overrun on its timeline, its world update held at dt 0).
   */
  advanceDestruction(dt: number): void;
  /** The felled trees' falls alone (the Studio: its props fall on their own clock, updateProps). */
  advanceToppledVegetation(dt: number): void;
  /**
   * (round 2 U28) Who advances the felled trees' falls: the world's own update ('frame', a battle's) or the Studio's
   * timeline ('timeline': advanceDestruction and advanceToppledVegetation), declared by the Studio as it takes the world
   * and gives it back (studioCrush.ts), and as 'frame' by every battle start (round 3 A7/M4: world/battleWorldReset.ts).
   */
  setFallDriver(driver: 'frame' | 'timeline'): void;
  /**
   * Ground lane (2026-10-08, the FX lane's explosive marks): the cover inside `r` of (x, z) cleared for the rest of the
   * battle and the tall grass laid low in the ring out to 1.6 r — presentation only (no overlay stamp, no lift; the
   * crater law's presentation hole, groundCoverCraters.ts addHole). Call it once per mark; the battle's reset clears it.
   */
  clearCoverAt(x: number, z: number, r: number): void;
  /**
   * Destruction (docs/DESTRUCTION.md §16): a structure's damage seam by its group id — its anatomy (the sim's mound
   * filled in), where its parts are in the merged buckets, and its kit chain's stage builders — or null.
   */
  structureDamage(structureIdx: number): StructureDamageSeam | null;
  /** (perf-240) The presentation's structure table and its bodies' record grid made now (the battle's warm, behind its
   *  veil), not at the battle's first destruction event (16 + 5 ms on Steinburg, in that frame). */
  warmDestruction?(): void;
  /**
   * Hand every props-bucket material (each batch's own clone included, and the depth material every bucket that casts
   * a structure's shadow draws its shadow with: info.role 'depth') to `patch` once, with the meshes drawing it; returns
   * how many. For the presentation's structure-state shader: call it before the warm so programs compile once, chain
   * any existing onBeforeCompile and extend customProgramCacheKey. Merged geometries that hold a structure part carry
   * `aDamage` (structureIdx + 1; 0 for anything else). Every bucket mesh and batch is in world space.
   */
  patchStructureMaterials(patch: (material: THREE.Material, info: StructureMaterialInfo) => void): number;
  /**
   * (ruinspires-gpu-step-279) A props-bucket surface material's batching variant (props.ts batchVariantOf: its own copy
   * wearing the plain one's hook and program key, kept with this world; a variant is its own), or null. A variant made
   * after patchStructureMaterials ran is not patched: its caller patches it (fx/fractureBatch.ts).
   */
  batchVariantOf(material: THREE.Material): THREE.Material | null;
  /** The structure's seam `touchShadows()` by id (a no-op for an id the world does not know). */
  touchStructureShadows(structureIdx: number): void;
  /**
   * The static records the presentation's rigid bodies meet (fx/rubbleBodies.ts: a building's falling pieces strike its
   * own and its neighbours' walls, the rocks and the solid props; light cover a body would knock aside is not here), as
   * a broad-phase query built on first ask. A record crushed or dead since is skipped by the bodies' isSolid.
   */
  bodyRecordQuery(): ObstacleQuery;
  /**
   * The battle's ground overlay (sim/terrainDeformation.ts: craters, rubble heaps) this world draws and drapes on —
   * the solo battle's own ground, or a network round's mirror (crater-render-spec §B). Bound per battle, null between;
   * the terrain's userData carries it too (`groundOverlay`) for the drawn ground to follow.
   */
  bindGroundOverlay(overlay: TerrainDeformation | null): void;
  /** The bound overlay, or null: what decals and dressing drape on (base + `offsetAt`). */
  groundOverlay(): TerrainDeformation | null;
  spawnPoints: {
    player: { pos: [number, number, number]; yaw?: number };
    enemies: Array<{ pos: [number, number, number]; yaw?: number }>;
  };
  getMinimapFeatures(): {
    roads: Array<Array<[number, number]>>;
    buildings: MapFeatureRecord[];
    tacticalBeats: MapFeatureRecord[];
    treeClusters: Array<{ x: number; z: number; r: number }>;
    /** Every lake and marsh disc, wet or dry: the placement, media and audit tools' footprint (not what to paint). */
    waterOrSoft: LayoutDisc[];
    /** The discs the world draws liquid water in (minimapWaterPatches.ts): the only ones a map paints as water. */
    liquidPatches: LayoutDisc[];
    /** The rest: bog, salt pan or takyr ground — ice where `iceLake` (the map's wet layer is ice, splat.iceLake). */
    softPatches: LayoutDisc[];
    iceLake: boolean;
  };
  /**
   * The water a player can see (visibleWater.ts: the water sheet's own cells, 2 m), built on the first call and kept;
   * null on a map without a liquid sheet. The tactical map's plate paints its water from this. Kept out of
   * getMinimapFeatures on purpose: the battle's audio reads those mid-fight, and this is tens of milliseconds.
   */
  getVisibleWaterRaster(): VisibleWaterRaster | null;
  update(
    deltaSeconds: number,
    cameraPosition: THREE.Vector3,
    cameraForward?: THREE.Vector3 | null,
    focusPosition?: THREE.Vector3 | null,
  ): void;
  warmTerrainLookahead(cameraPosition: THREE.Vector3, maxJobs?: number): number;
  /**
   * Aim the terrain's live LOD stream at a point the camera is travelling to, or release it to follow the camera
   * (2026-10-24, perf-245; engine/cameraDestinationWarm.ts): a Watch hop, a spectate handover, the killcam.
   */
  setTerrainStreamFocus(position: THREE.Vector3 | null): void;
  /**
   * More places the terrain's chunk detail and the near tree tier are chosen for (couch mode's split screen: the other
   * panes' cameras), besides the camera `update` is given: each takes the detail of its distance to the nearest. Null:
   * the camera alone.
   */
  setTerrainDetailFoci(points: readonly { readonly x: number; readonly z: number }[] | null): void;
  /** Round 77c: bake the vegetation's impostor atlas under cover (the activation / solo loading warm). */
  warmImpostors(): boolean;
  /** (battle-spikes-253) The same, its bake programs linked first between tasks (the network entry's compile). */
  warmImpostorsAsync?(waitLinks: () => Promise<void>): Promise<boolean>;
  /** (battle-spikes-253) The GPU simulations' pass programs (the ocean, the water ripples, the ground pressure) submitted
   *  with no draw under a covered entry: their passes run only on a frame that advances time, the warm's updates do not.
   *  Returns the passes submitted. */
  warmSimulationPrograms?(): number;
  setWindTime(timeSeconds: number): void;
  /**
   * The props' own clock (hinge topples, loose bodies, pole LOD) advanced by `deltaSeconds`, as `update` does it. A frame
   * stepped without an update — the Studio's export steps, and its playback, whose update runs at dt 0 — calls this every
   * fixed step, or a prop felled in a clip never animates its fall (fix/studio-world-step, 2026-10-08).
   */
  updateProps(deltaSeconds: number, cameraPosition: THREE.Vector3): void;
  /**
   * The drawn ground follows what it is bound to now (fix/studio-world-step, 2026-10-08): the terrain's
   * `syncGroundOverlay` hook (a deformed ground's chunks, when a module installs one) and its `followGroundOverlay` hook
   * (the ground cover over them). `update` reaches the same through its LOD walk; a frame rendered without an update (the
   * Studio's export steps and captures) calls this, or a crater dug mid-clip never reaches the picture. O(1) when nothing
   * is new; a no-op on a world with no such hooks.
   */
  syncGround(): void;
  /** Water pass 6/7: the vehicles in the water this frame (footprint, heading, speed -> wake). No-op on maps without water. */
  setWaterDisturbances(sources: readonly WaterDisturbance[]): void;
  resetWater(): void;
  advanceWater(dt: number, anchorX: number, anchorZ: number): void;
  /** Round 73: every hull this frame (footprint, heading, speed) — the tall grass lies down under it. */
  setGroundDisturbances?(sources: readonly GroundDisturbance[]): void;
  /**
   * Item 45 (2026-10-22): the ruts behind the tanks (trackMarks.ts; presentation only, never a simulation input).
   * `advanceTrackMarks` steps their clock by the battle's step; `stampTrackMarks` lays one hull's pose (its key, centre,
   * yaw, half gauge, track width and depth); `layTrackMarkPaths` drives hulls along polylines (the capture tools'
   * staging); `trackMarksActive` is true while hulls are laying them (the FX layer's dry prints stand down then).
   */
  advanceTrackMarks?(dt: number): void;
  stampTrackMarks?(key: object, x: number, z: number, yaw: number, halfGaugeM: number, trackWidthM: number, depth: number): void;
  layTrackMarkPaths?(paths: readonly (readonly number[])[], speedMps?: number, hull?: TrackMarksHull): number;
  trackMarksActive?(): boolean;
  setSniperFade(
    fraction: number,
    immediate?: boolean,
    fovDegrees?: number | null,
    aimDistanceMeters?: number | null,
  ): void;
  /** Item 259: Settings' See-through foliage (vegetation.ts FOLIAGE_LENS_REACH), off by default. */
  setFoliageSeeThrough(on: boolean): void;
  group: THREE.Group;
  _buildDetail?: { vegetation: RuntimeValue; terrain: RuntimeValue; props: RuntimeValue };
  /** Round 73: the tall-grass tier (diagnostics and the round's probes). */
  _tallGrass?: TallGrass;
  /** Item 45: the ruts' ring (diagnostics, the cost probe and the capture tools). */
  _trackMarks?: TrackMarks;
  /** (local-fps-265) The ground litter's ring (diagnostics: its streaming probes). */
  _litter?: GroundLitter;
}

const _pt = new THREE.Vector3();
const _bisA = new THREE.Vector3();

/**
 * Build the full battlefield world for a map config and add it to the scene.
 * @param {object} engineCtx EngineCtx (ARCHITECTURE §2.8)
 * @param {{mapId?:string, seed?:number}} [opts] world options
 * @returns {object} World (ARCHITECTURE §2.7) + {mapId, config}
 */
export function createMap(
  engineContext: RuntimeValue,
  { mapId = 'verdant', seed = 1337, terrainVariant }: WorldOptions = {},
): WorldRuntime {
  const engineCtx = engineContext as EngineContext;
  const config: BuildMapConfig = worldBuildConfig(mapId, terrainVariant);
  // (the 228 entry diet) a sky that draws the Earth starts its land mask's module (earthLandAccess.ts); this synchronous
  // build cannot await it, so the sky binds the placeholder until it arrives (createMapAsync awaits it)
  if (skyDrawsEarth((config as { sky?: { earth?: number } }).sky)) void loadEarthLand().catch(() => undefined);
  const heightField = createHeightField(seed, config);
  const terrain = requireTerrainRoot(buildTerrainMeshes(heightField, engineCtx, config));
  const vegetation = createVegetation(heightField, engineCtx, 2001, config);
  const props = createProps(heightField, engineCtx, 2002, config, vegetation);
  return assembleWorld(engineCtx, config, heightField, terrain, vegetation, props);
}

/**
 * BOOT DEFERRAL: same world, built one subsystem per animation frame so a
 * loading bar can report real progress and keep animating instead of freezing
 * for the whole build. main.ts uses this for the pre-battle load; the
 * synchronous {@link createMap} stays the path for screenshot-contract map
 * switches (which must not span frames).
 *
 * @param {object} engineCtx EngineCtx (ARCHITECTURE §2.8)
 * @param {{mapId?:string, seed?:number}} [opts] world options
 * @param {?function(string, number): (Promise<void>|void)} [onStep] called
 *   BEFORE each subsystem with (label, fractionComplete); await it to yield
 * @returns {Promise<object>} World (ARCHITECTURE §2.7) + {mapId, config}
 */
export async function createMapAsync(
  engineContext: RuntimeValue,
  { mapId = 'verdant', seed = 1337, terrainVariant }: WorldOptions = {},
  onStep: WorldBuildProgress | null = null,
  { fineSlices = false, abandon }: WorldSlicingOptions = {},
): Promise<WorldRuntime> {
  const engineCtx = engineContext as EngineContext;
  const config: BuildMapConfig = worldBuildConfig(mapId, terrainVariant);
  // Transfer/decompress the exact authored sandbag and utility-pole streams
  // while terrain and vegetation occupy the main thread. Previously their
  // 1.2 MB numeric JSON lived inside the map JavaScript chunk and had to be
  // parsed before even the height field could start.
  const propModelsReady = preloadPropModels();
  // (the 228 entry diet) the land mask of a sky that draws the Earth (the Moon's) loads with its world, beside the
  // terrain, instead of with the game's entry chunk; awaited before the world exists (earthLandAccess.ts)
  // (229) a failed fetch of the mask's chunk no longer fails the world: the sky binds its one-texel placeholder and asks
  // for the module again on its first draw (sky.ts earthLandTexture), so the Moon builds with its Earth a sea until then
  const earthLandReady = skyDrawsEarth((config as { sky?: { earth?: number } }).sky)
    ? loadEarthLand().then(() => undefined, (error: unknown) => {
      console.warn('[world] the Earth\'s land mask did not load; the sky keeps its placeholder', error);
    })
    : null;
  // (2026-10-15, the perf lane) and the map's own kits — its architecture styles and set-piece builders — beside the
  // terrain and the vegetation, which read none of them (loadMapKits; awaited before the props build)
  const kitsReady = loadMapKits(config);
  kitsReady.catch(() => { /* awaited before the props build, which reports it */ });
  const terrainConfig: TerrainMapConfig = config;
  const terrainSources = prepareSourcedTerrain(config.id, terrainConfig.splat || {}, { worker: true });
  // (look-288) the photographed leaves, bark and grass beside them, awaited before the vegetation paints its cards
  const foliageReady = Promise.all([loadPhotoLeaves(), loadPhotoGrass()]);
  // (the time-to-battle lane, 2026-10-07) the map's planned wreck bakes start in their own worker now, beside the
  // terrain and the vegetation, instead of one by one inside the props build (wreckBakePrefetch.ts)
  // (wreck-bake-after-reveal-278) unless the map's wreck facts are recorded: its hulks then place from them and bake after
  // the reveal (wreckBakeFacts.ts, deferredWrecks.ts), so nothing bakes during the load. A worker is the condition: without
  // one the props build bakes in line (the Node tools, whose collision the facts were recorded from).
  const wreckFactsReady = typeof Worker === 'undefined' ? Promise.resolve(null) : loadWreckBakeFacts(mapId);
  let wreckPrefetch: WreckBakePrefetch | null = null;
  let buildEnded = false;
  const wreckPrefetchReady: Promise<WreckBakePrefetch | null> = seed === 1337
    ? wreckFactsReady.then((facts) => (facts || buildEnded ? null : startPlannedWreckBakes(mapId, terrainVariant)))
    : Promise.resolve(null);
  // (and the props build's fixed-input prints — the straw's, the dry-stone walls' — in the surface paint worker)
  const surfacePrefetch = typeof Worker === 'undefined' ? null : startSurfacePaints(plannedSurfacePaints(config));
  // (battle-spikes-253) and its architecture kit's render prints once the kits have loaded (the style resolves only then)
  if (surfacePrefetch) void kitsReady.then(() => surfacePrefetch.add(plannedKitRenderPaints(config))).catch(() => {});
  // (and the horizon ring's geometry pipeline in its own worker, supplied to the terrain build through the ring's hook and
  // taken after its chunks; a rematch on the same map takes the kept ring instead — horizonRingPrefetch.ts)
  // (the horizons stream, 2026-10-13, HL-3) a migrated map builds the Hinterland in its worker instead of the ring: its
  // file's `hinterland` block, or a lab draft under ?hinterland=1; ?hinterland=0 keeps the ring (hinterland/select.ts)
  const pageSearch = typeof location !== 'undefined' ? location.search ?? '' : '';
  const hinterlandSource = selectHinterland(config, pageSearch) ? startHinterlandBuild({
    mapId, terrainVariant: terrainVariant ?? null, fieldSeed: seed, search: pageSearch, tier: getDeviceTier() === 'mobile' ? 'mobile' : 'desktop',
  }) : null;
  const ringSource = hinterlandSource ? null : startHorizonRingBuild({
    mapId, terrainVariant: terrainVariant ?? null, fieldSeed: seed, ringSeed: 1337, vista: getDeviceTier() !== 'mobile',
    debugColors: !!(globalThis as typeof globalThis & { __HORIZON_DEBUG?: boolean }).__HORIZON_DEBUG,
  });
  // (2026-11-02 audit R1) both go to this build's own terrain build (its stream options), never through a process-wide slot
  let completed = false;
  // (2026-11-02 audit R1) the subsystems built so far: a build that ends before its world exists releases them (they were
  // dropped, and with them the terrain material's live preset subscriptions and the vegetation's runtime)
  let builtTerrain: TerrainRoot | null = null;
  let builtVegetation: VegetationRuntime | null = null;
  let builtProps: PropsRuntime | null = null;
  try {
    const step = async (label: string, fraction: number): Promise<void> => {
      if (onStep) await onStep(label, fraction);
    };
    const submitPrograms = (root: THREE.Object3D): void => {
      try { engineCtx.submitBuiltPrograms?.(root); } catch { /* the activation's compile and the first frame remain */ }
    };
    // perf-r3 (play-session probe): the old five-yield build left each
    // subsystem ATOMIC — 1.5-2.4 s tasks that pinned the loading bar (and
    // fused into a single ~29 s task on a loaded machine). Each subsystem now
    // drains its chunked twin, yielding through `step` after every slice so
    // the bar creeps THROUGH a subsystem instead of jumping between them.
    // (mp-fixes-277) a subsystem may name the part of its build under way (the props build: propsPhaseOf)
    const sub = (label: string, f0: number, f1: number): BuildSliceProgress => (
      completed: number,
      total: number,
      part?: string,
    ) => step(part ?? label, f0 + (f1 - f0) * Math.min(1, completed / Math.max(1, total)));
    await step('Surveying terrain', 0.0);
    const heightField = fineSlices
      ? await createHeightFieldAsync(seed, config, fraction => step('Surveying terrain', fraction * 0.34))
      : createHeightField(seed, config);
    await step('Building terrain meshes', 0.34);
    const terrain = requireTerrainRoot(await buildTerrainMeshesAsync(heightField, engineCtx, config,
      sub('Building terrain meshes', 0.34, 0.58), fineSlices, {
        // The deployment view gets exact near/mid detail and every other chunk
        // gets its exact visible coarse level. Missing levels grow one geometry
        // at a time as the camera approaches.
        // Heightfield/collision/spotting data remains complete and deterministic.
        streamFarLods: true,
        focus: heightField._layout.spawns.player,
        horizonRingSupply: ringSource,
        hinterlandSupply: hinterlandSource,
      }, terrainSources));
    builtTerrain = terrain;
    submitPrograms(terrain);
    await step('Planting vegetation', 0.58);
    await foliageReady;
    const vegetation = await createVegetationAsync(heightField, engineCtx, 2001, config,
      sub('Planting vegetation', 0.58, 0.82), fineSlices);
    builtVegetation = vegetation;
    submitPrograms(vegetation.group);
    await step('Placing structures', 0.82);
    const kitsAwaitStart = performance.now();
    await kitsReady;
    const propModelsAwaitStart = performance.now();
    await propModelsReady;
    const propModelsAwaitEnd = performance.now();
    const wreckFacts = await wreckFactsReady;
    wreckPrefetch = await wreckPrefetchReady;
    const props = await createPropsAsync(heightField, engineCtx, 2002, config,
      sub('Placing structures', 0.82, 0.96), fineSlices, vegetation, wreckPrefetch, surfacePrefetch, wreckFacts);
    builtProps = props;
    if (props._buildDetail) {
      const elapsedMs = propModelsAwaitEnd - propModelsAwaitStart;
      // Time at the consumer's await, not the overlapped archive transfer's
      // duration or CPU cost. All timestamps use the page performance clock.
      props._buildDetail.propModelsAwait = { count: 1, totalMs: elapsedMs, maxMs: elapsedMs,
        startMs: propModelsAwaitStart, endMs: propModelsAwaitEnd };
      // (and the map's kits, loaded beside the terrain: the time left to wait for them at the same consumer)
      const kitsMs = propModelsAwaitStart - kitsAwaitStart;
      (props._buildDetail as typeof props._buildDetail & { kitsAwait?: typeof props._buildDetail.propModelsAwait }).kitsAwait = {
        count: 1, totalMs: kitsMs, maxMs: kitsMs, startMs: kitsAwaitStart, endMs: propModelsAwaitStart };
    }
    submitPrograms(props.group);
    await step('Sealing the battlefield', 0.96);
    // (the time-to-battle lane, 2026-10-08) the horizon ring last: the worker started with this build has had the whole
    // build to answer (terrain.ts finishHorizonRingAsync: built here meanwhile if it has not); its source and timing for
    // the load probes, beside the terrain's streaming record
    await finishHorizonRingAsync(terrain, sub('Sealing the battlefield', 0.96, 0.99), fineSlices);
    if (ringSource) terrain.userData.horizonRingLoad = ringSource.stats;
    if (hinterlandSource) {
      terrain.userData.hinterlandLoad = hinterlandSource.stats;
      // (audit R1) the world owns the Hinterland its worker may still be answering for: its dispose stops it
      terrain.userData.disposeHinterland = () => hinterlandSource.dispose();
    }
    if (earthLandReady) await earthLandReady;
    const world = await assembleWorldPaced(engineCtx, config, heightField, terrain, vegetation, props,
      fineSlices ? () => step('Sealing the battlefield', 0.99) : null);
    world._buildDetail = {
      vegetation: vegetation._buildDetail || null,
      terrain: terrain.userData.streamingStats || null,
      props: props._buildDetail || null,
    };
    completed = true;
    return world;
  } finally {
    // the planned wreck bakes nobody took (a cancelled build, a request the plan did not hold) and their worker go
    buildEnded = true;
    wreckPrefetch?.dispose();
    // (a build that ended before it took its prefetch releases it when it resolves)
    void wreckPrefetchReady.then((prefetch) => { if (prefetch && prefetch !== wreckPrefetch) prefetch.dispose(); });
    surfacePrefetch?.dispose();
    ringSource?.dispose();
    // (the Hinterland's worker may still be answering when the build ends: its land attaches when it does; a build that
    // failed or was cancelled stops it now, a completed world when it is released — its dispose)
    if (hinterlandSource && !completed) hinterlandSource.dispose();
    if (!completed) {
      try { terrainSources.cancel?.(); } catch { /* preserve the original build failure */ }
      // (audit R1) the partial build's rollback: the vegetation's own teardown, then the built roots released
      try { builtVegetation?.dispose(); } catch { /* preserve the original build failure */ }
      const roots: THREE.Object3D[] = [];
      for (const root of [builtTerrain, builtVegetation?.group, builtProps?.group]) if (root) roots.push(root);
      if (roots.length) {
        try {
          for (const root of roots) root.removeFromParent();
          if (abandon) abandon(roots);
          else for (const root of roots) disposeObject3DResources(root, { preserveRoots: engineCtx.scene.children.filter((child) => !roots.includes(child)) });
        } catch { /* preserve the original build failure */ }
      }
    }
  }
}

/**
 * Wire built subsystems into the World facade and add it to the scene. Shared
 * by {@link createMap} and {@link createMapAsync} so both produce an identical
 * world object.
 * @returns {object} World (ARCHITECTURE §2.7)
 */
/**
 * The scenery lane (b14): the boulders' beds (props.ts buildRockBeds — the ground built up against each stone's foot)
 * draw with the battlefield's own terrain material, so their colour, grain and light are the ground's at that place.
 * The material is the one every terrain chunk draws (its layer means mark it); a world without it draws no beds. The
 * beds cast nothing and their geometry is world space.
 */
function bindRockBeds(terrain: TerrainRoot, propsGroup: THREE.Group): void {
  const beds = propsGroup.userData.rockBeds as THREE.BufferGeometry[] | undefined;
  if (!beds?.length) return;
  let ground: THREE.Material | null = null;
  terrain.traverse((object) => {
    const material = (object as THREE.Mesh).isMesh ? (object as THREE.Mesh).material : null;
    if (!ground && material && !Array.isArray(material) && material.userData.layerMeans && material.userData.groundClock) ground = material;
  });
  if (!ground) return;
  for (const geometry of beds) {
    const mesh = new THREE.Mesh(geometry, ground);
    mesh.name = 'rock-beds';
    mesh.castShadow = false;
    mesh.receiveShadow = true;
    propsGroup.add(mesh);
  }
}

function assembleWorld(
  engineCtx: EngineContext,
  config: BuildMapConfig,
  heightField: WorldHeightField,
  terrain: TerrainRoot,
  vegetation: VegetationRuntime,
  props: PropsRuntime,
): WorldRuntime {
  const steps = assembleWorldSteps(engineCtx, config, heightField, terrain, vegetation, props, false);
  for (;;) {
    const next = steps.next();
    if (next.done) return next.value;
  }
}

/**
 * The assembly paced between its steps by `pace` (createMapAsync's fine slices; none: in one go). Pacing that throws (a
 * cancelled build) ends the pacing and the assembly finishes at once, so a real world owns every resource it wired: the
 * coordinator releases a cancelled build's world.
 */
async function assembleWorldPaced(
  engineCtx: EngineContext,
  config: BuildMapConfig,
  heightField: WorldHeightField,
  terrain: TerrainRoot,
  vegetation: VegetationRuntime,
  props: PropsRuntime,
  pace: (() => Promise<void>) | null,
): Promise<WorldRuntime> {
  const steps = assembleWorldSteps(engineCtx, config, heightField, terrain, vegetation, props, !!pace);
  let paced = pace;
  for (;;) {
    const next = steps.next();
    if (next.done) return next.value;
    if (paced) {
      try { await paced(); } catch { paced = null; }
    }
  }
}

/** A step generator's work time, summed into `into` (the waits between its steps left out). */
function* timedSteps(steps: Iterator<void, void, void>, into: { ms: number }): Generator<void, void, void> {
  for (;;) {
    const startedAt = performance.now();
    const next = steps.next();
    into.ms += performance.now() - startedAt;
    if (next.done) return;
    yield;
  }
}

/**
 * The assembly in steps (battle-spikes-253: one 164 ms task on a desktop entry, the ground cover's seal 94 of it, about
 * four times that on a phone's Garage background build). createMap drains them in one go; createMapAsync paces a
 * sliced build between them. A sliced assembly keeps its group hidden until its last step, as the coordinator keeps a
 * built world, so no frame draws it half assembled.
 */
function* assembleWorldSteps(
  engineCtx: EngineContext,
  config: BuildMapConfig,
  heightField: WorldHeightField,
  terrain: TerrainRoot,
  vegetation: VegetationRuntime,
  props: PropsRuntime,
  sliced: boolean,
): Generator<void, WorldRuntime, void> {
  const layout = heightField._layout;
  // The tactical map's water split (minimapWaterPatches.ts), sampled on the first getMinimapFeatures and kept: the
  // authored discs and the liquid mask are fixed for the world's life.
  let minimapWater: { readonly liquid: readonly LayoutDisc[]; readonly soft: readonly LayoutDisc[] } | null = null;
  const minimapSplat: TerrainMapConfig['splat'] = config.splat;
  const minimapIceLake = !!minimapSplat?.iceLake; // the world's wet layer is ice (terrain.ts createWetSplatLayer)
  // The tactical map's water raster (visibleWater.ts), built on the first getVisibleWaterRaster and kept: the water sheet
  // exists on the terrain's liquidWater maps only (a seaLake map without frozen marshes).
  let visibleWater: VisibleWaterRaster | null | undefined;
  const visibleWaterSheet = !!minimapSplat?.seaLake && !layout.terrain?.frozenMarshes;
  // ground lane (2026-10-03): the trees are placed — the terrain draws its forest floor under them and no field there,
  // and the ground tiers built below (the litter, the tall grass) read the same cover
  if (vegetation._woodsMask) terrain.userData.applyWoodsMask?.(vegetation._woodsMask);
  // ground-store-292: the ground draws after everything else opaque. The opaque sort goes by program (opaqueProgramOrder.ts)
  // and the ground's program links first, so its costly pixels were shaded behind every building, tank and tree that then
  // covered them. A half step: the few things of render order 1 and up still follow it.
  terrain.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh && !Array.isArray(m.material) && m.material.userData.groundClock) m.renderOrder = GROUND_RENDER_ORDER; });

  const group = new THREE.Group();
  group.name = 'world-' + config.id;
  group.add(terrain, vegetation.group, props.group);
  bindRockBeds(terrain, props.group);
  engineCtx.scene.add(group);
  if (sliced) group.visible = false;
  // Round 77c: where the world baked an impostor atlas (desktop, a renderer) the horizon ring's forest over the red
  // line draws from it — the same trees under the same law at the rim's stature (horizonForestImpostors.ts); the
  // mobile tier and the receipts keep the ring's lobes.
  const ringForest = terrain.getObjectByName('horizon-forest');
  // GND (2026-10-14; the owner's Kestrel border trees breaking into blobs): near the square the battlefield's own tree
  // tiers draw the ring's trees (vegetation.ts adoptOutlandTrees: near, far, cross-fade, scope promotion), the rest
  // keep their quads. Only this client assembly adopts (an atlas means a renderer): Node, server and receipt worlds keep
  // their records; `?outlandTrees=0` keeps every quad (the A/B).
  const adoptOutland = !!vegetation._treeImpostors && outlandTreesEnabled();
  if (ringForest && vegetation._treeImpostors) {
    bindHorizonForestImpostors(ringForest, {
      // GND (2026-10-15): the forest over the line takes its own mix (VegetationConfig `ringMix`, else the rim's)
      library: vegetation._treeImpostors, rimMix: vegetation._ringMix, rimTreeHeightM: vegetation._rimTreeHeightM,
      // GND (2026-10-15): a map whose ring stands each species at its own stature (VegetationConfig `ringStature`)
      speciesHeightM: vegetation._ringSpeciesHeightM,
      understory: vegetation._ringUnderstory, // (GND 2026-10-16: the young trees under the stands, VegetationConfig `ringUnderstory`)
      rimTreeTint: vegetation._rimTreeTint,
      setupMaterial: (material, hook) => engineCtx.setupShadowMaterial?.(material, hook),
      releaseMaterial: (material) => engineCtx.releaseShadowMaterial?.(material),
      ...(adoptOutland ? {
        formVariant: vegetation._treeFormVariant,
        adoptWithin: (tree: { x: number; z: number }) => outlandAdoptable(tree.x, tree.z),
        adopt: (trees: readonly OutlandTreeSpec[]) => vegetation.adoptOutlandTrees(trees),
      } : {}),
    });
  }
  // the horizons stream (2026-10-13): the Hinterland's near trees draw from the same atlas (hinterland/trees.ts), now
  // or when its worker answers
  const hinterlandRoot = terrain.getObjectByName('hinterland-root');
  if (hinterlandRoot && vegetation._treeImpostors) {
    bindHinterlandTreeImpostors(hinterlandRoot, {
      library: vegetation._treeImpostors, rimMix: vegetation._ringMix, rimTreeTint: vegetation._rimTreeTint,
      setupMaterial: (material, hook) => engineCtx.setupShadowMaterial?.(material, hook),
      ...(adoptOutland ? {
        formVariant: vegetation._treeFormVariant,
        // (HORIZONS review, integ/225: Glacier's depth remap draws the land past the square's exit + 60 m nearer, and
        // adopted trees in the battlefield's pools don't take it, so remapped land hid them) adopt only within 40 m
        adoptWithin: (tree: { x: number; z: number }) => outlandAdoptable(tree.x, tree.z, HINTERLAND_DEPTH_MARGIN_M - 20),
        adopt: (trees: readonly OutlandTreeSpec[]) => vegetation.adoptOutlandTrees(trees),
      } : {}),
    });
  }
  // the mountains lane (2026-10-03): the far horizon panorama bakes where the renderer is — under the loading cover with
  // the impostors (warmImpostors), else on the first update — and again after a GPU suspension (horizonPanorama.ts)
  const horizonPanorama = (terrain.getObjectByName('horizon-ring')?.userData.horizonPanorama ?? null) as HorizonPanoramaHandle | null;
  const panoramaRenderer = (engineCtx as { renderer?: THREE.WebGLRenderer }).renderer ?? null;
  let panoramaFailed = false;
  const bakePanorama = (): void => {
    if (!horizonPanorama || panoramaFailed || horizonPanorama.baked || !panoramaRenderer) return;
    try { horizonPanorama.ensureBaked(panoramaRenderer); } catch { panoramaFailed = true; }
  };
  // the perf stream (2026-10-13): the bake's programs go to the driver's parallel compile now, while the rest of the
  // world builds, so the covered bake no longer links them at its first draw (horizonPanorama.ts prepareBake)
  if (horizonPanorama && panoramaRenderer && !horizonPanorama.baked) {
    try { horizonPanorama.prepareBake(panoramaRenderer); } catch { /* the bake compiles them itself */ }
  }
  yield;
  // perf-governor r1 (discoverthreejs "matrixAutoUpdate = false for static
  // objects"): every world dynamic goes through instanceMatrix writes or
  // shader uniforms — no object-level transform under this group ever changes
  // after build (breaks/crushes zero-scale INSTANCES; the grass carpet
  // re-parks instances; wind is vertex-shader). Freeze the whole subtree so
  // the per-frame updateMatrixWorld walk stops recomposing hundreds of
  // static matrices.
  group.updateMatrixWorld(true);
  group.traverse((o) => { o.matrixAutoUpdate = false; });
  const viewGate = createViewGate([props.group, vegetation.group], terrain.userData.terrainChunks
    ? { chunks: terrain.userData.terrainChunks as SkylineChunk[], chunkSize: TERRAIN_CRATER_LATTICE.chunkSize } : null);
  // Object3D.updateMatrixWorld still recursively visits every descendant even
  // when matrixAutoUpdate is false. This world owns thousands of immutable
  // nodes; all legitimate motion is expressed through instance buffers,
  // uniforms, geometry LOD swaps, and visibility flags. Its world matrices
  // were just finalized, so make the subtree an explicit traversal leaf.
  // getWorldPosition/updateWorldMatrix remains available for diagnostics and
  // no visual/simulation detail is removed.
  group.userData.matrixTraversalFrozen = true;
  group.updateMatrixWorld = () => {};
  // (260, the rooms census: the freeze, the craters' stamps and the ground occlusion's start were one 55-117 ms step)
  yield;

  const obstacles = [...props.obstacles, ...vegetation.treeObstacles];
  const colliders = [...props.colliders, ...vegetation.treeObstacles];
  // DST-04 (2026-10-15): the map's pre-placed craters as bowls, decided once on this build's own records
  // (world/mapCraters.ts); every match on this world lays them first, and the shards carry them for the authority
  const mapCraters = mapCraterStamps(props.mapCraterSites, obstacles, heightField);
  // (276, sim-world-packed) the records rounded as the shards round them (world/collisionRecordPacking.ts), before any
  // grid or step reads them: a solo battle collides on what the server and a Node replay do (the craters, as the capture
  // decides them, from the full-precision build)
  quantizeWorldCollision(obstacles, colliders, vegetation.concealers || []);
  yield;
  // 2026-10-09 (the shadows lane): the ground's sky beside the world's standing solids (structureGroundOcclusion.ts) —
  // baked in a worker from the movement obstacles (the ground-bearing solids; trees stay out) while the battle entry
  // warms, read by the aerial pass on the desktop tiers; a map's sky.lighting.groundOcclusion scales it (0: off)
  const groundOcclusionScale = (config.sky as { lighting?: { groundOcclusion?: number } } | undefined)?.lighting?.groundOcclusion ?? 1;
  // (227, SKY-03) a thin deck's map (clouds.deckBeam) starts the aureole's soft shadow with it, for the map's own sun (the
  // aerial pass re-bakes it when the light model gives the deck an aureole under another sun)
  const mapSky = config.sky as { sunElevationDeg?: number; sunAzimuthDeg?: number } | undefined;
  const aureoleSun = ((config as { clouds?: { deckBeam?: number } }).clouds?.deckBeam ?? 0) > 0
    && typeof mapSky?.sunElevationDeg === 'number' && typeof mapSky.sunAzimuthDeg === 'number'
    ? aureoleSunOf(mapSky.sunElevationDeg, mapSky.sunAzimuthDeg) : null;
  const groundOcclusion: StructureGroundOcclusionHandle | null = getDeviceTier() !== 'mobile' && groundOcclusionScale > 0
    && (engineCtx as { renderer?: THREE.WebGLRenderer }).renderer
    // (229) and its shadows received on the ground itself (a 2 m grid, sampled in idle slices only for a thin deck's map)
    ? createStructureGroundOcclusion(props.obstacles, { group, scale: groundOcclusionScale, aureoleSun,
      aureoleGroundAt: aureoleSun ? (x, z) => heightField.getHeightAt(x, z) : null }) : null;
  if (groundOcclusion) engineCtx.scene.userData.structureGroundOcclusion = groundOcclusion;
  yield;
  // 2026-10-07 (the map-vehicles lane): the moored hulls stand in the water as a standing tank does, and lap it
  // through the same disturbance sources the vehicles feed (props.ts waterContacts); they follow the frame's own sources
  // (the vehicles keep the first slots), into one reused list, and stand from the first frame and after a reset
  const waterContacts = props.waterContacts ?? [];
  const waterSources: WaterDisturbance[] = [];
  const setWater = (sources: readonly WaterDisturbance[]): void => {
    if (!waterContacts.length) { terrain.userData.setWaterDisturbances?.(sources); return; }
    waterSources.length = 0;
    for (const source of sources) waterSources.push(source);
    for (const contact of waterContacts) waterSources.push(contact);
    terrain.userData.setWaterDisturbances?.(waterSources);
  };
  setWater([]);
  // Static spatial broad phases: movement queries only the handful of props
  // around a hull, and a shell/LOS ray only the cells spanned by its segment.
  // The narrow phase still uses the authored OBB/circle/convex footprint.
  const queryObstacles = createObstacleGrid(obstacles);
  yield;
  const queryColliders = createObstacleGrid(colliders);
  yield;
  // the scenery lane (2026-10-03): no grass, litter or tall grass grows up through a pavement's clints or a scree fan
  const groundCoverHoles = [
    ...((props.group.userData.scenery as { groundCoverHoles?: GroundCoverHole[] } | undefined)?.groundCoverHoles ?? []),
    // the regional-buildings lane (2026-10-03): nor through a kit house's yard (props.ts placeRegionalYards)
    ...((props.group.userData.regionalYardHoles as GroundCoverHole[] | undefined) ?? []),
    // the map-vehicles lane (2026-10-08): nor through the mud a landing's hauled-out boat lies in (props.ts)
    ...((props.group.userData.boatMudHoles as GroundCoverHole[] | undefined) ?? []),
    // the landmarks lane (2026-10-07): nor through a set piece's paving (landmarks/compose.ts GROUND_HOLE_KINDS)
    ...((props.group.userData.landmarkGroundHoles as GroundCoverHole[] | undefined) ?? []),
  ];
  // the hitbox lane (2026-10-07): the stones' colliders are their own now (props.ts refitRockColliders); the ground cover
  // keeps the footprints it was sealed against through their cosmetic twins, so no tuft, stone or shrub moves with them
  const rockGroundCover = (props.group.userData.rockGroundCover as CollisionRecord[] | undefined) ?? [];
  // (the destructible-buildings lane, 2026-10-11) a pillbox's earth bank keeps its cover: the grass is lifted onto it by
  // the ground cover law (below), not cleared by the bank's footprint
  const coverSolids = obstacles.filter((ob) => (ob as { kind?: string }).kind !== 'earthwork');
  const queryGroundCover = rockGroundCover.length || coverSolids.length !== obstacles.length
    ? createObstacleGrid([...coverSolids, ...rockGroundCover]) : queryObstacles;
  const groundCoverClearance = () => withGroundCoverHoles(createGroundCoverClearance(queryGroundCover), groundCoverHoles);
  // Keep the seal's work visible in load diagnostics: it runs after the
  // sliced vegetation builder, so its work is not in that builder's timings.
  const groundCoverSeal = { ms: 0 };
  yield* timedSteps(vegetation.groundCoverSealSteps(groundCoverClearance()), groundCoverSeal);
  const shrubClearanceStarted = performance.now();
  // the scenery lane (b12; Fjord, wave 74: foliage cards through a boulder): and no shrub stands inside a boulder or a
  // structure the props placed after it — cosmetic, its cover disc stays (shrubClearance.ts)
  group.userData.shrubsCleared = clearShrubsFromSolids(vegetation.group, groundCoverClearance());
  // (sealed lane 2026-10-10, the owner's map vehicles) and no shrub's crown stands inside a parked vehicle or cart: the
  // core rule above kept a bush whose centre stood beside a truck, its cards through the cab (props.ts
  // parkedVehicleObstacles). Cosmetic, as the seal is.
  const parkedVehicles = (props.group.userData.parkedVehicleObstacles as CollisionRecord[] | undefined) ?? [];
  if (parkedVehicles.length) {
    group.userData.shrubsClearedFromVehicles = clearShrubsFromSolids(vegetation.group,
      createGroundCoverClearance(createObstacleGrid(parkedVehicles)), 1);
  }
  group.userData.groundCoverSealMs = groundCoverSeal.ms + performance.now() - shrubClearanceStarted;
  yield;
  // environment density pass (2026-09-12): the ground litter tier streams
  // stones, clods and splinters under the camera, kept out of the same sealed
  // footprints as the grass carpet.
  const litter = createGroundLitter(heightField, {
    seed: 2005,
    // the per-map profile table lives with the tier; a map's optional
    // `vegetation.litter` (typed per module) overrides it
    config: (config.vegetation as { litter?: GroundLitterConfig | null } | undefined)?.litter
      ?? groundLitterProfile(config.id),
    blocked: groundCoverClearance(),
    // every lit world material joins the cascaded-shadow setup (see terrain/vegetation);
    // receipts stub the engine context without the hook, production always has it
    setupMaterial: (material, hook) => engineCtx.setupShadowMaterial?.(material, hook),
    releaseMaterial: (material) => engineCtx.releaseShadowMaterial?.(material),
    // (rock round 2, the map-revival lane) the chips each boulder sheds round its foot
    rockFeet: (props.group.userData.rockFeet as Array<{ x: number; z: number; r: number }> | undefined) ?? null,
    rockChipTint: (props.group.userData.rockChipTint as [number, number, number] | null | undefined) ?? null,
  });
  group.add(litter.group);
  yield;
  // Round 73 (2026-09-25, the ground redux): the tall-grass tier — blades in a camera-centred ring, bent by the
  // world-anchored pressure field every hull stamps (groundPressure.ts), kept out of the same sealed footprints;
  // null field on the mobile tier and without a renderer (receipts), where the sward is absent or stands still
  const tallGrass = createTallGrass(heightField, {
    seed: 2006,
    mapId: config.id,
    blocked: groundCoverClearance(),
    renderer: (engineCtx as { renderer?: THREE.WebGLRenderer }).renderer ?? null,
    splatNoise: sampleSplatNoise,
    rockFeet: (props.group.userData.rockFeet as Array<{ x: number; z: number; r: number }> | undefined) ?? null, // (rock round 2)
    setupMaterial: (material, hook) => engineCtx.setupShadowMaterial?.(material, hook),
    releaseMaterial: (material) => engineCtx.releaseShadowMaterial?.(material),
  });
  group.add(tallGrass.group);
  // item 259: Settings' See-through foliage (vegetation.ts FOLIAGE_LENS_REACH), off by default, and the rig's scope share
  // the tall grass's corridor follows only with it on
  let foliageSeeThrough = false;
  let sniperShare = 0;
  yield;
  // item 45 (2026-10-22; the ground lane's track marks of 2026-10-08 re-cut): the ruts behind the tanks — a ring of strips
  // that modulate the drawn ground, laid from the simulation's tank poses (stampTrackMarks), sized by the quality preset
  // and cleared with the destructibles at every battle's start
  let trackMarkPreset: string | null = null;
  try { trackMarkPreset = resolvePresetName(); } catch { /* a receipt's world: the medium ring */ }
  const trackMarks = createTrackMarks(heightField, { segments: trackMarkSegmentsFor(trackMarkPreset) });
  group.add(trackMarks.mesh);
  // while hulls lay them the FX layer's own short-lived dry prints stand down (fx/effects.ts dust)
  (heightField as HeightField & { trackMarksActive?: () => boolean }).trackMarksActive = trackMarksActiveOf(trackMarks);
  const rayCandidates: CollisionRecord[] = [];

  const sp = layout.spawns;
  const spawnPoints: WorldRuntime['spawnPoints'] = {
    player: {
      pos: [sp.player.x, heightField.getHeightAt(sp.player.x, sp.player.z), sp.player.z],
      yaw: sp.player.yaw,
    },
    enemies: sp.enemies.map((e: SpawnLayoutPoint) => ({
      pos: [e.x, heightField.getHeightAt(e.x, e.z), e.z],
      yaw: e.yaw,
    })),
  };

  // Sourced terrain/building textures arrive asynchronously. Expose one
  // stable readiness seam so presentation snapshots cannot permanently bake
  // the procedural fallback on a cold hostname while a warm cache captures
  // the final materials.
  const minimapTextureState = createSourcedTextureState(
    terrain.userData.sourcedTexturesReady, props.sourcedTexturesReady,
  );

  const _bestNrm = new THREE.Vector3();
  const _nearestHit: ColliderRayHit = { distance: Infinity, record: null };

  /**
   * Cheap world raycast: heightfield ray-march + tight prop-shape tests.
   * @param {THREE.Vector3} origin ray origin (world)
   * @param {THREE.Vector3} dir unit direction
   * @param {number} maxDist maximum distance, meters
   * @returns {null|{point:THREE.Vector3,normal:THREE.Vector3,dist:number,kind:('terrain'|'prop')}}
   */
  // perf-r3b: the march samples terrain height dozens of times per ray and
  // LOS/spotting fires many rays per frame — the baked 1 m grid (≤ ~1 cm from
  // analytic, tighter than the rendered mesh itself) serves it. Spawn seating
  // above keeps the exact analytic query.
  const hAtF = heightField.getHeightAtFast || heightField.getHeightAt;
  // destruction (docs/DESTRUCTION.md §6, §7; 2026-10-15): the march reads the battle's ground overlay as it is drawn
  // (the contact lattice's offsets: a crater's bowl, a heap), so a round, a sight line and the aim meet the ground the
  // eye sees and the hulls drive on; one bucket read where no stamp reaches. Bound with the overlay (bindGroundOverlay).
  let rayOverlay: TerrainDeformation | null = null;
  let rayNormalField: typeof heightField = heightField;
  const rayHeightAt = (x: number, z: number): number => (
    rayOverlay ? hAtF(x, z) + rayOverlay.contactOffsetAt(x, z) : hAtF(x, z)
  );

  function nearestPropHit(
    origin: THREE.Vector3,
    dir: THREE.Vector3,
    maxDist: number,
  ): { distance: number; record: CollisionRecord | null } {
    // destroyed records stay in the broad phase for O(1) rematch restore; a structure with openings (destruction P2)
    // answers as a whole; the broad phase marches along the ray (collision.ts nearestColliderHitAlongRay: the same hit)
    nearestColliderHitAlongRay(queryColliders, origin, dir, maxDist, _bestNrm, _nearestHit, rayCandidates);
    return { distance: _nearestHit.distance, record: _nearestHit.record };
  }

  function terrainHitDistance(
    origin: THREE.Vector3,
    dir: THREE.Vector3,
    maxDist: number,
  ): number {
    const refineHit = (lowDistance: number, highDistance: number): number => {
      let low = lowDistance;
      let high = highDistance;
      for (let index = 0; index < 6; index++) {
        const mid = (low + high) * 0.5;
        _bisA.copy(dir).multiplyScalar(mid).add(origin);
        if (_bisA.y - rayHeightAt(_bisA.x, _bisA.z) <= 0) high = mid;
        else low = mid;
      }
      return (low + high) * 0.5;
    };
    let distance = 0;
    let clearance = origin.y - rayHeightAt(origin.x, origin.z);
    if (clearance <= 0) return 0;
    while (distance < maxDist) {
      const step = Math.min(Math.max(clearance * 0.5, 0.5), 2.0);
      const priorDistance = distance;
      distance = Math.min(distance + step, maxDist);
      _pt.copy(dir).multiplyScalar(distance).add(origin);
      if (dir.y > 0 && _pt.y > heightField.maxY + (rayOverlay ? rayOverlay.maxRaiseM : 0) + 2) return -1;
      clearance = _pt.y - rayHeightAt(_pt.x, _pt.z);
      if (clearance <= 0) return refineHit(priorDistance, distance);
      if (distance >= maxDist) return -1;
    }
    return -1;
  }

  function raycast(
    origin: THREE.Vector3,
    dir: THREE.Vector3,
    maxDist: number,
  ): WorldRayHit | null {
    const propHit = nearestPropHit(origin, dir, maxDist);
    const terrainT = terrainHitDistance(origin, dir, Math.min(maxDist, propHit.distance));
    let hitT: number;
    let kind: WorldRayHit['kind'];
    if (terrainT >= 0 && terrainT < propHit.distance) { hitT = terrainT; kind = 'terrain'; }
    else if (propHit.record && propHit.distance <= maxDist) { hitT = propHit.distance; kind = 'prop'; }
    else return null;
    const point = new THREE.Vector3().copy(dir).multiplyScalar(hitT).add(origin);
    const normal = kind === 'terrain'
      ? rayNormalField.getNormalAt(point.x, point.z).clone()
      : _bestNrm.clone();
    return { point, normal, dist: hitT, kind, record: kind === 'prop' ? propHit.record : null };
  }

  // destruction (§7): the battle's ground overlay, bound per battle (crater-render-spec §B)
  let boundGroundOverlay: TerrainDeformation | null = null;
  // ground lane (crater-render-spec §B): the drawn terrain follows that overlay, polled from its own updateLOD pass
  installTerrainCraterMesh(terrain);
  // ground lane (crater-render-spec §C): the ground cover follows it too — one law, synced after the terrain each frame
  const groundCoverCraters = createGroundCoverCraters();
  // the pillboxes' banks: the field's grass and litter stand on them for the life of the map (props.ts fortBankLifts)
  for (const lift of (props.group.userData.fortBankLifts as GroundCoverStaticLift[] | undefined) ?? []) groundCoverCraters.addStaticLift(lift);
  /** The cover in the bound overlay's reach takes its new stamps after the terrain took them (`update`'s steps after its
   * LOD walk): the terrain's `followGroundOverlay` hook, which `world.syncGround` runs after its `syncGroundOverlay` for a
   * frame rendered without an update (the Studio's export steps and captures). O(1) when nothing is new. */
  function followGroundCover(): void {
    groundCoverCraters.sync(boundGroundOverlay);
    vegetation.followCraters?.(groundCoverCraters);
    tallGrass.followCraters?.(groundCoverCraters);
    litter.followCraters?.(groundCoverCraters);
  }
  terrain.userData.followGroundOverlay = followGroundCover;
  // destruction (§16): each structure's seam on first ask, its mound from the world's own structure table
  const structureSeams = new Map<number, StructureDamageSeam>();
  /** Whether the build left structures' damage measures to the idle measurer (the world's update, DEFERRED_MEASURE_MS a
   *  frame: round 4's load-time budget). */
  let deferredMeasures = true;
  let nonFiniteCameraWarned = false; // (rel259) the world update's non-finite camera, said once
  let structureTable: ReturnType<typeof createStructureDamage> | null = null;
  const getStructureDamage = (structureIdx: number): StructureDamageSeam | null => {
    const cached = structureSeams.get(structureIdx);
    if (cached) return cached;
    const described = props.structureDamage.get(structureIdx);
    if (!described) return null;
    structureTable ??= createStructureDamage(obstacles, colliders);
    const state = structureTable.byId(structureIdx);
    if (state && !described.anatomy.mound) {
      described.anatomy.mound = { cx: state.cx, cz: state.cz, hw: state.hw, hd: state.hd, yaw: state.yaw,
        heightM: rubbleHeightFor(state.topY - state.baseY) };
    }
    const seam = createStructureDamageSeam(structureIdx, described.builder, described.style, described.anatomy,
      props.structureSpans.get(structureIdx) ?? []);
    structureSeams.set(structureIdx, seam);
    return seam;
  };
  // the rigid bodies' records (sim/wreckTurrets createWreckEnvironment's set, built here so the world chunk takes no sim
  // body module): the structures' shell bands and every solid record a round does not pass through
  let bodyQuery: ObstacleQuery | null = null;
  const getBodyRecordQuery = (): ObstacleQuery => {
    if (bodyQuery) return bodyQuery;
    const solids: CollisionRecord[] = [];
    for (const record of colliders) if (record.structureIdx !== undefined) solids.push(record);
    for (const record of obstacles) {
      if (record.structureIdx !== undefined || shellPassesThroughCollisionRecord(record)) continue;
      solids.push(record);
    }
    bodyQuery = createObstacleGrid(solids, 16);
    return bodyQuery;
  };
  const unregisterDestructibles = props.registerDestructibles();
  yield;
  // (2026-10-16, the perf lane) every further program variant of a shared props material its own live twin, so a merged
  // bucket and an instanced pool of one material stop re-resolving its program twice a frame (engine/programVariants.ts;
  // the props only: the terrain's and the water's hooks keep their compile's uniform map on the material)
  let deferredWrecksRun: Promise<DeferredWreckStats | null> | null = null, stopSharing: (() => void) | null = null;
  const programVariants = splitProgramVariants(props.group);
  group.userData.programVariants = programVariants;
  if (sliced) group.visible = true;
  return {
    mapId: config.id,
    terrainVariant: config.assaultTrenches ? 'assault-trenches' : null,
    bakeDeferredWrecks(focus) {
      stopSharing ??= shareInBackground(props.group, getDeviceTier() === 'mobile');
      const plan = props.group.userData.deferredWrecks as DeferredWreckPlan | undefined;
      if (!plan) return null;
      // (the bakes start nearest `focus`, the player's view; else the player's spawn)
      if (focus && plan.state === 'pending') plan.focus = focus;
      // one run per plan: a call while it bakes (or after) returns that run; a plan still pending starts it
      if (!deferredWrecksRun || plan.state === 'pending') deferredWrecksRun = bakeDeferredWrecks(plan);
      return deferredWrecksRun;
    },
    dispose() {
      (props.group.userData.deferredWrecks as DeferredWreckPlan | undefined)?.cancel?.();
      terrain.userData.cancelSourcedTextures?.();
      delete terrain.userData.cancelSourcedTextures;
      unregisterDestructibles();
      vegetation.dispose();
      terrain.userData.disposeHinterland?.(); // (2026-11-02 audit R1) a Hinterland still answering attaches nothing now
      // (2026-10-09, the shadows lane) the ground occlusion's worker and texture (structureGroundOcclusion.ts)
      if (groundOcclusion) {
        if (engineCtx.scene.userData.structureGroundOcclusion === groundOcclusion) delete engineCtx.scene.userData.structureGroundOcclusion;
        groundOcclusion.dispose();
      }
      if (colourPass.gate === viewGate) colourPass.gate = null;
      litter.dispose();
      tallGrass.dispose(); // round 73: the sward, its materials and the pressure field's targets
      trackMarks.dispose(); // item 45: the ruts' ring and material
      terrain.userData.disposeWater?.(); // water pass 8: the reactive field's render targets
      horizonPanorama?.dispose(); // the mountains lane: the far panorama's atlas
      stopSharing?.(); // (props-291) a search still under way
    },
    config,
    heightField,
    layoutTier: getDeviceTier(),
    minimapTextureState,
    // Checkpoint-only diagnostics; never force streaming or alter readiness.
    getGrassWorkState: () => ({ ...vegetation.getGrassWorkState(), swardNearPending: tallGrass.nearPending() }),
    getFieldWallWorkState: () => ({ pending: (props.group.userData.fieldWallLod as { pending?: number } | undefined)?.pending ?? 0 }),
    /** Round 73: the tall-grass tier (diagnostics and the round's probes: state, meshes, the press field). */
    _tallGrass: tallGrass,
    _trackMarks: trackMarks,
    _litter: litter,
    raycast,
    groundOcclusion,
    /** @returns {Array<{min:number[],max:number[]}>} static obstacle AABBs */
    getObstacles: () => obstacles,
    /** Shell/LOS cover records; exposed for deterministic server manifests. */
    getColliders: () => colliders,
    /** Allocation-free local obstacle broad phase; caller owns `out`. */
    queryObstacles,
    /**
     * SPOTTING WIRING: vegetation concealment discs for src/sim/spotting.ts.
     * @returns {Array<{x:number,z:number,r:number,add:number}>}
     */
    getConcealment: () => vegetation.concealers || [],
    getMapCraters: () => mapCraters,
    // effects_combat r1: crushable props (telegraph poles + world-dressing r1
    // 'loop'-class small clutter) — hull overlap in main.ts triggers
    // crushProp (hinge-topple / debris swap) + fx.propCrush splinters.
    structureDamage: getStructureDamage,
    warmDestruction: () => { structureTable ??= createStructureDamage(obstacles, colliders); getBodyRecordQuery(); },
    patchStructureMaterials: (patch) => patchStructureMaterialEntries(props.structureMaterials, patch),
    batchVariantOf: (material) => props.batchVariantOf(material),
    touchStructureShadows: (structureIdx) => { getStructureDamage(structureIdx)?.touchShadows(); },
    bodyRecordQuery: getBodyRecordQuery,
    bindGroundOverlay: (overlay) => {
      boundGroundOverlay = overlay; terrain.userData.groundOverlay = overlay;
      rayOverlay = overlay;
      rayNormalField = overlay ? createDeformedHeightField(heightField, overlay) : heightField;
    },
    groundOverlay: () => boundGroundOverlay,
    crushables: props.crushables || [],
    crushProp: (i: number, dx: number, dz: number, speedMps = 0) => (
      props.crushProp(i, dx, dz, speedMps)
    ),
    // world-dressing r1: destructible small-prop records (probes/debug —
    // gameplay paths run through crushObstacle/crushProp/the fx seam)
    destructibles: props.destructibles || [],
    // Lightweight sleeping map clutter (galvanized churns, bins, cans,
    // bottles, wheels...). Exposed for debug telemetry and deterministic
    // probes; gameplay still enters through crushProp/shell seams.
    looseProps: props.looseRecords || [],
    getLoosePropStats: () => props.getLoosePropStats
      ? props.getLoosePropStats() : { total: 0, active: 0 },
    // DESTRUCTIBLES r1: baked real-tank wreck placements (probes/debug)
    tankWreckSpots: props.tankWreckSpots || [],
    // Authored utility stations with exact terrain-support receipts. Visual
    // audits use these to distinguish intentional flat-ground pairs from the
    // single posts required on shelves and gorge shoulders.
    utilityPolePlacements: props.utilityPolePlacements || [],
    decorationGroundingReceipts: props.decorationGroundingReceipts || [],
    // gameplay_feel r6: crushable OBSTACLE records. state.ts's collider
    // queues the hull overrun and calls this for the world-side fall/break on
    // a record still standing, then marks it `crushed` (round 2 U28: the
    // world's crush first, as the authority's; round 3 B13). Tree trunks (treeIdx, vegetation.ts)
    // hinge-topple; world-dressing r1 destructible props (propIdx, props.ts
    // — fences, carts, stalls, bales, lamps...) topple or swap to debris via
    // the same seam.
    // `options.settled` (multiplayer world state, 2026-10-01): destruction that happened before this viewer looked —
    // a late joiner's or a reconnected seat's persistent destroyed list — lands at its final pose with no fall, no
    // debris and no sound; only an event the seat witnesses live animates.
    crushObstacle: (
      ob: CollisionRecord | null | undefined,
      dx: number,
      dz: number,
      speedMps = 0,
      cause: 'ram' | 'shell' = 'ram',
      options?: { settled?: boolean },
    ) => {
      if (!ob) return false;
      const settled = options?.settled === true;
      // (round 2 U28) the felled-tree owner (felledTrees.ts fell) writes the trunk's flags and fells its canopy: no second
      // writer here
      if (isTreeObstacle(ob)) return vegetation.crushTree(ob, dx, dz, settled);
      // DESTRUCTIBLES r1: the overrun speed rides through so debris inherits
      // the hull's velocity (props.ts breakRecord scales the throw).
      if (ob.propIdx != null && props.crushDestructible) {
        return props.crushDestructible(ob.propIdx, dx, dz, speedMps, cause, settled);
      }
      return false;
    },
    // DESTRUCTIBLES r1: rematch hook — startBattle restores every broken/
    // toppled destructible of the (cached, reused) world to its intact state.
    clearCoverAt: (x, z, r) => { groundCoverCraters.addHole(x, z, r); },
    resetDestructibles: () => {
      groundCoverCraters.resetHoles(); // ground lane: the battle's presentation holes go with it
      if (props.resetDestructibles) props.resetDestructibles();
      if (vegetation.resetToppled) vegetation.resetToppled();
      trackMarks.reset(); // item 45: every battle starts on unmarked ground
      // (2026-11-02 audit R2) and on still water and an unpressed sward: the last battle's ripples and the hulls' flattened
      // grass (the press fields) went on into the next battle on a cached world
      // (round 2 U27, decided) The Studio's reset of its battlefield runs this too (studioCrush.ts: a scene's start, a new
      // plan, a backward seek past a crush it applied, its exit), as it ran the track marks and the cover holes above before
      // the audit. Kept on purpose: ripples and the press are transient traces (the sward springs back within seconds), so
      // a backward seek that kept them would draw the take's later trail where its hulls have not been yet; a cleared field
      // presses again as the take plays on (the props' presses are replayed, studio.ts pressBetween; the grass's need not be)
      terrain.userData.resetWater?.(); setWater([]);
      tallGrass.pressure?.clear(); tallGrass.pressureFine?.clear();
    },
    pressHull: (x: number, z: number, yaw: number, halfLength: number, halfWidth: number) => {
      props.pressHull?.(x, z, yaw, halfLength, halfWidth);
    },
    setCrushSweeps: (on: boolean) => { props.setCrushSweeps?.(on); },
    advanceDestruction: (dt: number) => {
      props.advanceDestructibles?.(dt);
      vegetation.advanceToppled?.(dt);
    },
    advanceToppledVegetation: (dt: number) => { vegetation.advanceToppled?.(dt); },
    setFallDriver: (driver: 'frame' | 'timeline') => { vegetation.setFallDriver?.(driver); },
    spawnPoints,
    /** @returns minimap features; the water split is sampled once per world (the battle's audio reads them mid-fight) */
    getMinimapFeatures: () => {
      minimapWater ??= splitMinimapWater([...layout.marshes, ...layout.lakes], heightField.getWaterMaskAt);
      return {
        roads: layout.roads.map((nodes: Array<readonly [number, number]>) => (
          nodes.map(([x, z]: readonly [number, number]) => [x, z] as [number, number])
        )),
        buildings: props.features.buildings.map((building) => ({ ...building })),
        tacticalBeats: props.features.tacticalBeats.map((beat) => ({ ...beat })),
        treeClusters: vegetation._clusters.map((cluster: { x: number; z: number; r: number }) => ({
          x: cluster.x, z: cluster.z, r: cluster.r,
        })),
        waterOrSoft: [...layout.marshes, ...layout.lakes].map((disc: LayoutDisc) => ({
          ...disc,
        })),
        liquidPatches: minimapWater.liquid.map((disc: LayoutDisc) => ({ ...disc })),
        softPatches: minimapWater.soft.map((disc: LayoutDisc) => ({ ...disc })),
        iceLake: minimapIceLake,
      };
    },
    getVisibleWaterRaster: () => {
      if (visibleWater === undefined) visibleWater = visibleWaterSheet ? buildVisibleWaterRaster(heightField) : null;
      return visibleWater;
    },
    /**
     * Per-frame world update: terrain LOD swap + vegetation wind/density.
     * @param {number} dt seconds
     * @param {THREE.Vector3} cameraPos world camera position
     * @param {THREE.Vector3|null} [cameraFwd] unit camera forward — drives the
     *   scoped grass center-cone clear-out
     * @param {THREE.Vector3|null} [focusPos] chase-camera focus — non-null
     *   enables the tree occlusion fade along focus→camera
     */
    update(
      dt: number,
      cameraPos: THREE.Vector3,
      cameraFwd: THREE.Vector3 | null = null,
      focusPos: THREE.Vector3 | null = null,
    ) {
      // (rel259, the integrator on Blackglass: a capture that set the shot camera to a non-finite position made the grass
      // carpet's cell request throw "Invalid grass carpet cell" every frame, so no shot frame rendered) a camera that is not
      // finite leaves the world's camera-driven streaming where it stands, and says so once
      if (!Number.isFinite(cameraPos.x) || !Number.isFinite(cameraPos.y) || !Number.isFinite(cameraPos.z)) {
        if (!nonFiniteCameraWarned) {
          nonFiniteCameraWarned = true;
          console.warn(`[world] the camera's position is not finite (${cameraPos.x}, ${cameraPos.y}, ${cameraPos.z}): the world holds until it is`);
        }
        return;
      }
      terrain.userData.updateLOD(cameraPos);
      colourPass.gate = viewGate; // the world being updated is the one on screen
      // ground lane (crater-render-spec §C): the cover in a crater's reach, after the terrain took the same stamps
      groundCoverCraters.sync(boundGroundOverlay);
      vegetation.followCraters?.(groundCoverCraters);
      tallGrass.followCraters?.(groundCoverCraters);
      litter.followCraters?.(groundCoverCraters);
      trackMarks.followCraters(groundCoverCraters); // item 45: a crater takes the ruts in its bowl, re-seats its flank's
      // water pass 8: the reactive field's window follows the chase focus (the camera when there is none)
      const waterAnchor = focusPos ?? cameraPos;
      terrain.userData.updateWater?.(dt, waterAnchor.x, waterAnchor.z);
      // (260, the rooms census: the trees' first partition and the sward's cold fill were one 205 ms update of the opening
      // warm) the sward takes no candidates in the update that built the trees' whole partition; its cells resume the next
      const partitioned = vegetation.update(dt, cameraPos, cameraFwd, focusPos);
      bakePanorama(); // a no-op once baked
      litter.update(cameraPos);
      tallGrass.update(dt, cameraPos, focusPos, cameraFwd, !partitioned); // round 73: the sward's ring, wind and press
      trackMarks.update(cameraPos); // item 45: the ruts' distance fade and the ring's wrap
      if (props.updateProps) props.updateProps(dt, cameraPos); // pole LOD + hinge-topple anims
      // (destruction-slabs 227 round 4) the structures' damage measures the build deferred (structureDamageSeam.ts), a
      // slice a frame till none is left
      if (deferredMeasures) deferredMeasures = measureDeferredStructures(DEFERRED_MEASURE_MS) > 0;
      if (groundOcclusion) {
        // (2026-10-09) the world being updated is the one on screen: its ground occlusion is the pass's
        engineCtx.scene.userData.structureGroundOcclusion = groundOcclusion;
        groundOcclusion.update(dt);
      }
    },
    /**
     * Build exact terrain lookahead meshes in an explicitly bounded batch.
     * Used only during the frozen deployment countdown; live streaming keeps
     * its conservative, incrementally sliced live-streaming fallback.
     */
    warmTerrainLookahead(cameraPos: THREE.Vector3, maxJobs = 1) {
      return terrain.userData.warmStreaming?.(cameraPos, maxJobs) || 0;
    },
    setTerrainStreamFocus(position: THREE.Vector3 | null) {
      (terrain.userData.setStreamFocus as ((p: THREE.Vector3 | null) => void) | undefined)?.(position);
    },
    setTerrainDetailFoci(points: readonly { readonly x: number; readonly z: number }[] | null) {
      (terrain.userData.setDetailFoci as ((p: readonly { readonly x: number; readonly z: number }[] | null) => void) | undefined)?.(points);
      // (couch-panes-272) and the near tree tier: a tree near any pane's camera is a near tree
      vegetation.setDetailFoci?.(points);
    },
    warmImpostors: () => { bakePanorama(); return vegetation.warmImpostors(); },
    warmImpostorsAsync: (waitLinks) => { bakePanorama(); return vegetation.warmImpostorsAsync(waitLinks); },
    warmSimulationPrograms: () => (terrain.userData.compileWaterPrograms?.() ?? 0) + tallGrass.compilePrograms(),
    /** Freeze hook for screenshots. @param {number} t wind time, seconds */
    setWindTime(t: number) { vegetation.setWindTime(t); terrain.userData.setWaterTime?.(t); tallGrass.setWindTime(t); },
    updateProps(dt: number, cameraPos: THREE.Vector3) { if (props.updateProps) props.updateProps(dt, cameraPos); },
    syncGround() {
      (terrain.userData.syncGroundOverlay as (() => void) | undefined)?.();
      (terrain.userData.followGroundOverlay as (() => void) | undefined)?.();
    },
    setWaterDisturbances(sources) { setWater(sources); },
    resetWater() { terrain.userData.resetWater?.(); setWater([]); },
    advanceWater(dt, x, z) { terrain.userData.updateWater?.(dt, x, z); },
    /** Round 73: the hulls' footprints this frame press the tall grass (main.ts publishes every vehicle). */
    setGroundDisturbances(sources) { tallGrass.setDisturbances(sources); },
    /** Item 45: the ruts behind the tanks (battlePresentationRuntime.ts lays them from the simulation's poses). */
    advanceTrackMarks(dt) { trackMarks.advance(dt); },
    stampTrackMarks(key, x, z, yaw, halfGaugeM, trackWidthM, depth) { trackMarks.stamp(key, x, z, yaw, halfGaugeM, trackWidthM, depth); },
    layTrackMarkPaths: (paths, speedMps, hull) => trackMarks.layPaths(paths, speedMps, hull),
    trackMarksActive: () => trackMarks.active(),
    /**
     * Sniper near-grass suppression passthrough (see vegetation.setSniperFade).
     * @param {number} f target fade 0..1
     * @param {boolean} [immediate=false] snap instead of easing
     * @param {number} [fovDeg] live camera FOV — high zoom (≤15°) switches the
     *   scope-corridor foliage fade from screen-door dither to a binary cut
     * @param {number} [aimDistM] live server-aim distance (rig.aimDist) — the
     *   scope-ray foliage corridor is culled out to this distance (r5)
     */
    setSniperFade(
      f: number,
      immediate = false,
      fovDeg: number | null = null,
      aimDistM: number | null = null,
    ) {
      sniperShare = f;
      vegetation.setSniperFade(f, immediate, fovDeg, aimDistM);
      // round 73: the blades clear the scope corridor with the tufts (item 259: with See-through foliage on)
      tallGrass.setSniperFade(foliageSeeThrough ? f : 0, immediate);
    },
    /** Item 259: Settings' See-through foliage: the camera's foliage fades (the chase camera's occlusion fade, the scope
     *  corridor, the near dissolve past the lens), off by default. */
    setFoliageSeeThrough(on: boolean) {
      if (on === foliageSeeThrough) return;
      foliageSeeThrough = on;
      vegetation.setSeeThrough(on);
      tallGrass.setSniperFade(on ? sniperShare : 0);
    },
    group,
  };
}
