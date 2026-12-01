import * as THREE from 'three';

import { type GarageVariant } from '../game/garageVariants.ts';
import { registerRetainedObject3DResources } from '../engine/resourceLifetime.ts';
import type {
  GarageEnvironmentAssetLibrary,
  GarageEnvironmentBuild,
} from './garageEnvironmentKit.ts';
import { createLazyChunk } from '../lazy/lazyChunk.ts';
import { createGarageSlicer, nextGarageFrame } from './garageSlicer.ts';

interface ArchitectureEngineContext {
  anisotropy?: number;
  renderer?: THREE.WebGLRenderer;
  scene?: THREE.Scene;
  camera?: THREE.Camera;
  setupShadowMaterial?(material: THREE.Material): void;
}

export interface GarageArchitectureStats {
  key: GarageVariant['architecture'];
  mapId: string;
  mode: 'verdant-workshop' | 'garage-environment';
  signature: string;
  objects: number;
  drawCalls: number;
  triangles: number;
  cached: number;
  cacheLimit: number;
  residentTextureSets: number;
  referencedTextureSets: number;
  enclosingSurfaces: number;
  ready: boolean;
  presented: boolean;
  source: 'verdant-workshop' | 'authentic-garage-scene-pack';
  sourceBeat: string;
  sourceStructure: string;
  sourceLandmarkLocal: readonly [number, number, number] | null;
  distinctiveElements: readonly string[];
  landmarkHeightM: number;
  serviceFrame: string;
  terrainProfile: string;
  terrainSourceAnchor: readonly [number, number] | null;
  terrainVertices: number;
  textureSets: readonly string[];
  treeSpecies: readonly string[];
  trees: number;
  treeDetailTier: 'battlefield-near' | 'battlefield-far' | 'none';
  backdropLayers: number;
  horizonStyle: 'flat' | 'rolling' | 'urban' | 'coastal' | 'alpine' | 'mesa' | 'dune' | 'none';
  horizonMaxHeightM: number;
  /** The horizon's largest elevation angle from the opening camera (deg). */
  horizonMaxElevationDeg: number;
  /** The map skyline's landmarks (type, name, compass bearing, distance, ring radius), or null for the biome backdrop. */
  skylineLandmarks: ReadonlyArray<{ readonly type: string; readonly name: string | null; readonly azDeg: number; readonly distM: number;
    readonly ringRadiusM: number; readonly elevationDeg: number }> | null;
  builtHorizonMassTopM: number;
  builtHorizonAccentTopM: number;
  /** The named landmarks of the pack's built skyline (garage r9, garageSkylineKit.ts). */
  kitSkylineLandmarks: readonly string[];
  groundCover: number;
  /** (garage-env-276, class 2) The battle sward's clumps on the yard (garageEnvironmentKit.ts). */
  battleSward: number;
  /** (garage-env-276, class 2) The battle's ground tufts on the yard (garageEnvironmentKit.ts). */
  battleTufts: number;
  structures: number;
  /** The structures its map's regional kit rebuilt (garageBattleStructures.ts). */
  regionalKitStructures: number;
  /** Its map's set pieces on the horizon ring (garageHorizonSetPieces.ts). */
  /** What the horizon pieces' audit found (garageHorizonSetPieces.ts). */
  horizonFindings: readonly string[];
  /** The parts that hold the orbiting camera or block its view (garageOrbitClearance.ts). */
  orbitFindings: readonly string[];
  /** The facility stations the orbit rule moved (garageFacilityDetails.ts). */
  orbitMoves: ReadonlyArray<{ readonly at: readonly [number, number]; readonly movedM: number }>;
  horizonSetPieces: ReadonlyArray<Readonly<{ kind: string; bearingDeg: number; distM: number; ringM: number; scale: number; triangles: number }>>;
  wrecks: number;
  facilityProps: number;
  facilityStations: number;
  approachLabel: string;
  approachStyle: string;
  approachSegments: number;
  approachDetails: number;
  approachConnected: boolean;
  approachGroundErrorM: number;
  approachTerrainGraded: boolean;
  approachMaxGrade: number;
  connectedExteriorParts: number;
  /** (garage-env-276) the facade criterion: every kit-rebuilt building's assembly connected. */
  facadeDetailCertified?: boolean;
  battleCertifiedStructures?: number;
  connectedExteriorBuildings: number;
  maxExteriorSupportGapM: number;
  collisionAuditedStructures: number;
  collisionFootprints: number;
  collisionEnvelopeFill: number;
  openCollisionMaxFill: number;
  structurePerimeterSectors: number;
  treeTrunkMinRadialSegments: number;
  treeTrunksRooted: boolean;
  structureUnsupportedParts: number;
  maxStructureConnectionGapM: number;
  looseParts: number;
  railSegments: number;
  serviceVehicles: number;
  placementZones: number;
  openingViewFrames: number;
  structuralConnections: number;
  unsupportedParts: number;
  heavyLiftSystems: number;
  operationalMachines: number;
  factoryProcessZones: number;
  elevatedAccessSystems: number;
  secureStorageSystems: number;
  environmentSpecificAssemblies: number;
  servicePurposeTags: readonly string[];
  facilityMaterialClasses: number;
  openingSightlineIntrusions: number;
  placementOverlaps: number;
  maxGroundContactErrorM: number;
  platformGroundClearanceM: number;
  outdoorWarmReady: boolean;
  lastBuildMs: number;
  /** The garage r9 kit's receipt for the selected pack (pieces, triangles, cranes, displays), or null. */
  kit: GarageKitStats | null;
}

/** The kit receipt as the architecture stats publish it (garageKitPlacement.ts builds it). */
interface GarageKitStats {
  readonly kitPieces: number;
  readonly kitTriangles: number;
  readonly displayTriangles: number;
  readonly decalTriangles: number;
  readonly atmosphereTriangles: number;
  readonly cranes: ReadonlyArray<{ readonly kind: string; readonly atWork: boolean; readonly load: string | null }>;
  readonly brandPieces: number;
  readonly tankImages: number;
  readonly stations: number;
  readonly stationMonitors: number;
  readonly nameboards: number;
  readonly displayRects: readonly string[];
  readonly slideshow: { readonly position: readonly number[]; readonly yaw: number; readonly width: number; readonly height: number } | null;
}

const CACHE_LIMIT = 2;

type GarageArchitectureKey = GarageVariant['architecture'];

/**
 * 2026-11-02 audit R5: a scene pack's one phase. building: its kit, prepare and bake run. attached: built, hidden under
 * the group, its textures not warmed. warming: its textures upload a frame at a time. warmed: ready to show (the shown
 * pack is always a warmed one). retired: disposed, and gone from the controller.
 */
export type GaragePackPhase = 'building' | 'attached' | 'warming' | 'warmed' | 'retired';

/** Each phase's allowed next phases (the transition function refuses any other move). */
export const GARAGE_PACK_MOVES: Readonly<Record<GaragePackPhase, readonly GaragePackPhase[]>> = Object.freeze({
  building: ['attached', 'warmed', 'retired'],
  attached: ['warming', 'warmed', 'retired'],
  // back to attached: a cancelled prewarm, or a context lost mid-warm
  warming: ['warmed', 'attached', 'retired'],
  // back to attached: the renderer's warm state was reset (a lost WebGL context)
  warmed: ['attached', 'retired'],
  retired: [],
});

interface GaragePackRecord {
  /** Its variant's id (round 2: a pack is its variant's, whose map gives it its terrain, kit, skyline and structures;
   *  keyed by architecture, a second variant of one architecture got the first one's build back, relabelled). */
  readonly key: string;
  readonly architecture: GarageArchitectureKey;
  phase: GaragePackPhase;
  build: GarageEnvironmentBuild | null;
  /** The step in flight (the build or the warm), shared by every caller asking for this pack. */
  promise: Promise<GarageEnvironmentBuild | null> | null;
  /** Only a prewarm has asked for it: a newer prewarm or a selection elsewhere may cancel it. */
  speculative: boolean;
  cancelled: boolean;
  /** Callers between its build and its reveal (trim never evicts it under them). */
  holds: number;
}
const TEXTURE_READY_TIMEOUT_MS = 600;
const loadEnvironmentKit = () => import('./garageEnvironmentKit.ts');
type GarageEnvironmentKitLoader = typeof loadEnvironmentKit;

function numericStat(value: number | string | null | undefined): number {
  return Number(value) || 0;
}

function textStat(value: string | null | undefined): string {
  return String(value || '');
}

function listStat<T>(value: readonly T[] | null | undefined): readonly T[] {
  return value || [];
}

function nullableStat<T>(value: T | null | undefined): T | null {
  return value ?? null;
}

function drawCallStat(
  drawCalls: number | null | undefined,
  objects: number | null | undefined,
): number {
  return numericStat(drawCalls) || numericStat(objects);
}

function treeDetailTierStat(value: string | null | undefined): GarageArchitectureStats['treeDetailTier'] {
  return value === 'battlefield-near' || value === 'battlefield-far' ? value : 'none';
}

function horizonStyleStat(value: string | null | undefined): GarageArchitectureStats['horizonStyle'] {
  switch (value) {
    case 'flat':
    case 'rolling':
    case 'urban':
    case 'coastal':
    case 'alpine':
    case 'mesa':
    case 'dune':
      return value;
    default:
      return 'none';
  }
}

function selectedBuildIsPresented(
  selected: GarageVariant | null,
  selectedBuild: GarageEnvironmentBuild | null | undefined,
  group: THREE.Group,
  ready: boolean,
): boolean {
  return ready && !!selectedBuild && (
    selected?.architecture === 'field_shed'
    || (group.visible && selectedBuild.root.visible && selectedBuild.root.children.length > 0)
  );
}

function buildVerdantWorkshopOwner(): GarageEnvironmentBuild {
  const root = new THREE.Group();
  root.name = 'garage_environment_field_shed';
  root.userData.perfOwner = 'garage/verdant-workshop-stage';
  const stats = Object.freeze({
    distinctiveElements: Object.freeze([
      'restored enclosed workshop shell',
      'connected high-bay maintenance volume',
      'wall tools, service signage and floor equipment',
      'authored industrial lighting fixtures',
    ]),
    drawCalls: 0,
    enclosingSurfaces: 4,
    landmarkHeightM: 10,
    objects: 0,
    serviceFrame: 'original enclosed Verdant motor-pool workshop',
    signature: 'field_shed:restored-original-workshop',
    sourceBeat: 'authored-field-workshop',
    sourceLandmarkLocal: Object.freeze([0, 10, -21] as const),
    sourceStructure: 'original Verdant indoor motor pool',
    terrainProfile: 'sealed concrete maintenance floor',
    terrainSourceAnchor: Object.freeze([0, 0] as const),
    terrainVertices: 0,
    textureSets: Object.freeze(['original-wall', 'original-floor', 'original-podium']),
    treeSpecies: Object.freeze([]),
    trees: 0,
    treeDetailTier: 'none',
    backdropLayers: 0,
    horizonStyle: 'none',
    horizonMaxHeightM: 0,
    horizonMaxElevationDeg: 0,
    skylineLandmarks: null,
    builtHorizonMassTopM: 0,
    builtHorizonAccentTopM: 0,
    kitSkylineLandmarks: [],
    groundCover: 0,
    battleSward: 0,
    battleTufts: 0,
    structures: 1,
    regionalKitStructures: 0,
    facadeDetailCertified: true,
    battleCertifiedStructures: 0,
    horizonSetPieces: [],
    horizonFindings: [],
    orbitFindings: [],
    orbitMoves: [],
    orbitAuditMs: 0,
    facilityProps: 0,
    facilityStations: 4,
    approachLabel: 'original enclosed workshop floor',
    approachStyle: 'farm-lane',
    approachSegments: 0,
    approachDetails: 0,
    approachConnected: true,
    approachGroundErrorM: 0,
    approachTerrainGraded: true,
    approachMaxGrade: 0,
    connectedExteriorParts: 0,
    connectedExteriorBuildings: 0,
    maxExteriorSupportGapM: 0,
    collisionAuditedStructures: 1,
    collisionFootprints: 12,
    collisionEnvelopeFill: 0.68,
    openCollisionMaxFill: 0.68,
    structurePerimeterSectors: 4,
    treeTrunkMinRadialSegments: 0,
    treeTrunksRooted: false,
    structureUnsupportedParts: 0,
    maxStructureConnectionGapM: 0,
    looseParts: 0,
    railSegments: 0,
    placementZones: 4,
    openingViewFrames: 0,
    structuralConnections: 80,
    unsupportedParts: 0,
    heavyLiftSystems: 3,
    operationalMachines: 7,
    factoryProcessZones: 5,
    elevatedAccessSystems: 4,
    secureStorageSystems: 2,
    environmentSpecificAssemblies: 10,
    servicePurposeTags: Object.freeze([
      'heavy-lift', 'welding', 'component-rebuild', 'rollover-teardown',
      'enclosed-workshop', 'plate-preparation', 'elevated-inspection',
      'secured-parts-storage',
    ]),
    facilityMaterialClasses: 8,
    openingSightlineIntrusions: 0,
    placementOverlaps: 0,
    maxGroundContactErrorM: 0,
    platformGroundClearanceM: 0.025,
    triangles: 0,
    kit: null,
  });
  Object.assign(root.userData, stats, {
    mode: 'verdant-workshop',
    ready: true,
    source: 'verdant-workshop',
  });
  return {
    root,
    stats,
    dispose() {
      root.removeFromParent();
      root.clear();
    },
  };
}

/**
 * Own the bounded Garage scene-pack cache. Loading the real world-asset
 * builders is intentionally outside the boot-critical Garage chunk; packs
 * stream behind the existing cover and stale rapid-switch completions never
 * become visible.
 */
export function createGarageArchitectureController(
  engineCtx: ArchitectureEngineContext,
  parent: THREE.Object3D,
  requestRender: () => void = () => {},
  loadKit: GarageEnvironmentKitLoader = loadEnvironmentKit,
) {
  const group = new THREE.Group();
  group.name = 'garage_variant_architecture';
  group.userData.perfOwner = 'garage/architecture';
  parent.add(group);

  // 2026-11-02 audit R5: one record per scene pack (its phase, its build, its step in flight) and one transition
  // function, instead of four promise maps, two sets, a WeakSet and a seven-way readiness inference. The map's order is
  // the LRU (touch moves a record to its end).
  // one record per variant (its id), oldest first
  const packs = new Map<string, GaragePackRecord>();
  let assets: GarageEnvironmentAssetLibrary | null = null;
  // the shown pack: always a warmed record
  let active: GaragePackRecord | null = null;
  let selected: GarageVariant | null = null;
  let lastBuildMs = 0;
  let selectionGeneration = 0;
  // Renderer-lifetime upload latch, replaced (not cleared) when the WebGL context is lost: a restored context holds
  // none of these uploads. `rendererEpoch` lets a warm in flight across a loss land renewable instead of warmed.
  let initializedTextures = new WeakSet<THREE.Texture>();
  let rendererEpoch = 0;
  let disposed = false;

  // The one writer of a record's phase. A move the table does not allow is refused; retiring disposes the build and
  // drops the record, so "cached but retired" cannot exist.
  const advance = (record: GaragePackRecord, next: GaragePackPhase): boolean => {
    if (!GARAGE_PACK_MOVES[record.phase].includes(next)) return false;
    record.phase = next;
    if (next === 'retired') {
      if (packs.get(record.key) === record) packs.delete(record.key);
      if (active === record) active = null;
      record.promise = null;
      record.build?.dispose();
    }
    return true;
  };
  const current = (record: GaragePackRecord): boolean => !disposed && packs.get(record.key) === record;
  const isCurrentSelection = (generation: number, variant: GarageVariant): boolean => !disposed
    && generation === selectionGeneration && selected?.id === variant.id;
  const settleStep = (record: GaragePackRecord, task: Promise<GarageEnvironmentBuild | null>): void => {
    const clear = (): void => { if (record.promise === task) record.promise = null; };
    task.then(clear, clear);
  };
  // A hover prewarm is the only caller that may be cancelled: a newer prewarm or a selection elsewhere stops it at its
  // next checkpoint (before the bake, between texture uploads), so N hovered cards no longer cost N bakes.
  const cancelPrewarms = (keep: string): void => {
    for (const record of packs.values()) {
      if (record.speculative && record.key !== keep && record.key !== selected?.id
        && (record.phase === 'building' || record.phase === 'warming')) record.cancelled = true;
    }
  };

  // A transient chunk/network failure must not poison every subsequent Garage selection for the lifetime of the page:
  // (2026-11-02 audit R6, round 2 U35) the kit is one lazy/lazyChunk.ts chunk, asked again under the one policy (at once
  // after one failure, then past its backoff; a removed chunk shows the reload action), not at once by every selection
  const environmentKit = createLazyChunk(loadKit);
  const getEnvironmentKit = (): ReturnType<GarageEnvironmentKitLoader> => environmentKit.load();

  const ensureAssets = (
    kit: Awaited<ReturnType<typeof loadEnvironmentKit>>,
  ): GarageEnvironmentAssetLibrary => {
    if (!assets) {
      assets = kit.createGarageEnvironmentAssetLibrary(engineCtx);
      registerRetainedObject3DResources(group, { textures: assets.retainedTextures() });
      // The complete Garage texture library is only ~1 MB compressed and is
      // requested only after explicit environment intent. Start all nine
      // surface pairs together so later destinations never pay a serial
      // network/decode round trip while the selector is already closed.
      assets.warmAll(requestRender);
    }
    return assets;
  };

  const touch = (record: GaragePackRecord): void => {
    packs.delete(record.key);
    packs.set(record.key, record);
  };

  const trim = (): void => {
    while (packs.size > CACHE_LIMIT) {
      const oldest = [...packs.values()].find((record) => (
        record !== active
        // A selected build can finish its preparation promise one microtask
        // before the caller presents it. Never let a concurrent selector
        // prewarm evict that handoff target in the gap.
        && record.key !== selected?.id
        && record.phase !== 'building'
        && record.phase !== 'warming'
        && record.holds === 0
      ));
      if (!oldest) return;
      advance(oldest, 'retired');
    }
  };

  const builtPacks = (): number => {
    let count = 0;
    for (const record of packs.values()) if (record.build) count += 1;
    return count;
  };


  const collectStats = (): GarageArchitectureStats => {
    const textureStats = assets?.diagnostics() || { residentSets: 0, referencedSets: 0 };
    const record = selected ? packs.get(selected.id) ?? null : null;
    const selectedBuild = record?.build ?? null;
    // ready is the selected record's own phase: warmed, shown, and the build's own completion flag
    const selectedReady = !!record && !!selectedBuild && active === record && record.phase === 'warmed'
      && selectedBuild.root.userData.ready === true;
    const selectedPresented = selectedBuildIsPresented(
      selected, selectedBuild, group, selectedReady,
    );
    const data = selectedReady && selectedBuild ? selectedBuild.root.userData : {};
    return {
      key: selected?.architecture || 'field_shed',
      mapId: selected?.mapId || 'verdant',
      mode: data.mode === 'verdant-workshop'
        ? 'verdant-workshop' : 'garage-environment',
      signature: textStat(data.signature),
      objects: numericStat(data.objects),
      drawCalls: drawCallStat(data.drawCalls, data.objects),
      triangles: numericStat(data.triangles),
      cached: builtPacks(),
      cacheLimit: CACHE_LIMIT,
      residentTextureSets: textureStats.residentSets,
      referencedTextureSets: textureStats.referencedSets,
      enclosingSurfaces: numericStat(data.enclosingSurfaces),
      ready: selectedReady,
      presented: selectedPresented,
      source: data.source === 'verdant-workshop'
        ? 'verdant-workshop' : 'authentic-garage-scene-pack',
      sourceBeat: textStat(data.sourceBeat),
      sourceStructure: textStat(data.sourceStructure),
      sourceLandmarkLocal: nullableStat(data.sourceLandmarkLocal),
      distinctiveElements: listStat<string>(data.distinctiveElements),
      landmarkHeightM: numericStat(data.landmarkHeightM),
      serviceFrame: textStat(data.serviceFrame),
      terrainProfile: textStat(data.terrainProfile),
      terrainSourceAnchor: nullableStat(data.terrainSourceAnchor),
      terrainVertices: numericStat(data.terrainVertices),
      textureSets: listStat<string>(data.textureSets),
      treeSpecies: listStat<string>(data.treeSpecies),
      trees: numericStat(data.trees),
      treeDetailTier: treeDetailTierStat(data.treeDetailTier),
      backdropLayers: numericStat(data.backdropLayers),
      horizonStyle: horizonStyleStat(data.horizonStyle),
      horizonMaxHeightM: numericStat(data.horizonMaxHeightM),
      horizonMaxElevationDeg: numericStat(data.horizonMaxElevationDeg),
      skylineLandmarks: Array.isArray(data.skylineLandmarks) ? data.skylineLandmarks as GarageArchitectureStats['skylineLandmarks'] : null,
      builtHorizonMassTopM: numericStat(data.builtHorizonMassTopM),
      builtHorizonAccentTopM: numericStat(data.builtHorizonAccentTopM),
      kitSkylineLandmarks: Array.isArray(data.kitSkylineLandmarks) ? data.kitSkylineLandmarks as string[] : [],
      groundCover: numericStat(data.groundCover),
      battleSward: numericStat(data.battleSward),
      battleTufts: numericStat(data.battleTufts),
      structures: numericStat(data.structures),
      regionalKitStructures: numericStat(data.regionalKitStructures),
      horizonFindings: Array.isArray(data.horizonFindings) ? data.horizonFindings as string[] : [],
      orbitFindings: Array.isArray(data.orbitFindings) ? data.orbitFindings as string[] : [],
      orbitMoves: Array.isArray(data.orbitMoves) ? data.orbitMoves as GarageArchitectureStats['orbitMoves'] : [],
      horizonSetPieces: Array.isArray(data.horizonSetPieces) ? data.horizonSetPieces as GarageArchitectureStats['horizonSetPieces'] : [],
      wrecks: numericStat(data.wrecks),
      facilityProps: numericStat(data.facilityProps),
      facilityStations: numericStat(data.facilityStations),
      approachLabel: textStat(data.approachLabel),
      approachStyle: textStat(data.approachStyle),
      approachSegments: numericStat(data.approachSegments),
      approachDetails: numericStat(data.approachDetails),
      approachConnected: data.approachConnected === true,
      approachGroundErrorM: numericStat(data.approachGroundErrorM),
      approachTerrainGraded: data.approachTerrainGraded === true,
      approachMaxGrade: numericStat(data.approachMaxGrade),
      connectedExteriorParts: numericStat(data.connectedExteriorParts),
      facadeDetailCertified: typeof data.facadeDetailCertified === 'boolean' ? data.facadeDetailCertified : undefined,
      battleCertifiedStructures: numericStat(data.battleCertifiedStructures),
      connectedExteriorBuildings: numericStat(data.connectedExteriorBuildings),
      maxExteriorSupportGapM: numericStat(data.maxExteriorSupportGapM),
      collisionAuditedStructures: numericStat(data.collisionAuditedStructures),
      collisionFootprints: numericStat(data.collisionFootprints),
      collisionEnvelopeFill: numericStat(data.collisionEnvelopeFill),
      openCollisionMaxFill: numericStat(data.openCollisionMaxFill),
      structurePerimeterSectors: numericStat(data.structurePerimeterSectors),
      treeTrunkMinRadialSegments: numericStat(data.treeTrunkMinRadialSegments),
      treeTrunksRooted: data.treeTrunksRooted === true,
      structureUnsupportedParts: numericStat(data.structureUnsupportedParts),
      maxStructureConnectionGapM: numericStat(data.maxStructureConnectionGapM),
      looseParts: numericStat(data.looseParts),
      railSegments: numericStat(data.railSegments),
      serviceVehicles: numericStat(data.serviceVehicles),
      placementZones: numericStat(data.placementZones),
      openingViewFrames: numericStat(data.openingViewFrames),
      structuralConnections: numericStat(data.structuralConnections),
      unsupportedParts: numericStat(data.unsupportedParts),
      heavyLiftSystems: numericStat(data.heavyLiftSystems),
      operationalMachines: numericStat(data.operationalMachines),
      factoryProcessZones: numericStat(data.factoryProcessZones),
      elevatedAccessSystems: numericStat(data.elevatedAccessSystems),
      secureStorageSystems: numericStat(data.secureStorageSystems),
      environmentSpecificAssemblies: numericStat(data.environmentSpecificAssemblies),
      servicePurposeTags: listStat<string>(data.servicePurposeTags),
      facilityMaterialClasses: numericStat(data.facilityMaterialClasses),
      openingSightlineIntrusions: numericStat(data.openingSightlineIntrusions),
      placementOverlaps: numericStat(data.placementOverlaps),
      maxGroundContactErrorM: numericStat(data.maxGroundContactErrorM),
      platformGroundClearanceM: numericStat(data.platformGroundClearanceM),
      outdoorWarmReady: selected?.architecture === 'field_shed' || record?.phase === 'warmed',
      lastBuildMs,
      kit: (data.kit as GarageKitStats | null | undefined) ?? null,
    };
  };

  const publish = (): GarageArchitectureStats => {
    const stats = collectStats();
    Object.assign(group.userData, stats);
    return stats;
  };

  const show = (_variant: GarageVariant, record: GaragePackRecord): boolean => {
    const build = record.build;
    if (!build || !current(record) || record.phase !== 'warmed') return false;
    if (active && active !== record && active.build) active.build.root.visible = false;
    active = record;
    build.root.visible = true;
    // (its labels are its own variant's, written at attach: show() relabels nothing)
    touch(record);
    trim();
    publish();
    requestRender();
    if (record.architecture === 'field_shed') resumeExteriorLate?.();
    if (record.architecture !== 'field_shed') {
      const wanted = (): boolean => current(record) && record.build === build;
      // its map's buildings first (a page's pack presents without them), then its far ring; the buildings only while it is
      // the selection (a cached pack's stop at their next slice, so the next switch has the thread, and resume when shown)
      void standLateStructures(build, () => wanted() && selected?.id === record.key)
        .finally(() => standFarRing(_variant.mapId, build.root, wanted));
    }
    return true;
  };

  /**
   * (garage-env-276, the cold first visit; Kevin 2026-11-24, "fade them in") A shown pack's late layer: its map's
   * buildings, set pieces and battle prints, built once it is on screen, in slices, their textures uploaded as a warm
   * uploads them, then faded in (garageEnvironmentKit.ts GarageEnvironmentBuild.standLateStructures). Never on a
   * switch's path.
   */
  /** (the motor pool's exterior) its late layer, stopped when another Garage was selected: run again on its next show. */
  let resumeExteriorLate: (() => void) | null = null;
  const standLateStructures = (build: GarageEnvironmentBuild, wanted: () => boolean): Promise<void> => {
    if (typeof document === 'undefined' || !build.standLateStructures) return Promise.resolve();
    return new Promise<void>((resolve) => {
      const run = (): void => {
        if (disposed || !wanted()) { resolve(); return; }
        const live = (): boolean => !disposed && wanted();
        build.standLateStructures!(live, (group) => uploadTextures(group, live)).catch(() => false).then(() => resolve());
      };
      const idle = (globalThis as { requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number }).requestIdleCallback;
      if (typeof idle === 'function') idle(run, { timeout: 300 });
      else setTimeout(run, 100);
    });
  };

  /**
   * Uploads each texture an object draws, once (the latch is the session's), a slice a frame (garageSlicer.ts). False
   * when `live` turns false between uploads.
   */
  const uploadTextures = async (object: THREE.Object3D, live: () => boolean): Promise<boolean> => {
    const { renderer } = engineCtx;
    if (!renderer) return true;
    const textures = new Set<THREE.Texture>();
    object.traverse((child) => {
      if (!(child instanceof THREE.Mesh)) return;
      const materials = Array.isArray(child.material) ? child.material : [child.material];
      for (const material of materials) {
        const candidate = material as THREE.MeshStandardMaterial;
        if (candidate.map) textures.add(candidate.map);
        if (candidate.normalMap) textures.add(candidate.normalMap);
      }
    });
    // (garage-env-276, the cold first visit) the uploads fill a slice, then yield to the next frame (garageSlicer.ts)
    const slicer = createGarageSlicer(nextGarageFrame);
    for (const texture of textures) {
      if (!live()) return false;
      if (initializedTextures.has(texture)) continue;
      // (2026-11-02 audit R5) only an upload is latched: a loader image that missed the 600 ms race has nothing to
      // upload yet (three uploads only a texture whose version moved), and latching it skipped its warm for good
      if (texture.version === 0) continue;
      renderer.initTexture(texture);
      initializedTextures.add(texture);
      if (!slicer.due()) continue;
      await slicer.yield();
    }
    return live();
  };

  /**
   * (garage round 2, 277) A shown pack's far backdrop: its map's own battle horizon ring (garageBattleStructures.ts
   * prepareGarageFarRing), prepared once the pack is on screen, in idle slices, and stood in the pack's frame. Never on
   * a switch's path: the switch presents with its near bands alone, the ring arrives after.
   */
  const standFarRing = (mapId: string, root: THREE.Object3D, wanted: () => boolean): void => {
    // (a page only, as the warm: the receipts under Node measure the packs, not the ring)
    if (typeof document === 'undefined' || root.getObjectByName('garage_battle_far_ring')) return;
    const run = (): void => {
      if (disposed || !wanted()) return;
      void getEnvironmentKit()
        .then((kit) => kit.prepareGarageFarRing(mapId, engineCtx, () => !disposed && wanted()))
        .then((ring) => {
          if (!ring || disposed || !wanted()) return;
          root.add(ring);
          requestRender();
        })
        .catch(() => {});
    };
    const idle = (globalThis as { requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number }).requestIdleCallback;
    if (typeof idle === 'function') idle(run, { timeout: 1500 });
    else setTimeout(run, 300);
  };

  const attach = (
    variant: GarageVariant,
    record: GaragePackRecord,
    build: GarageEnvironmentBuild,
  ): GarageEnvironmentBuild | null => {
    if (!current(record) || record.phase !== 'building') {
      build.dispose();
      return null;
    }
    build.root.userData.architectureKey = variant.architecture;
    build.root.userData.mapId = variant.mapId;
    build.root.visible = false;
    group.add(build.root);
    record.build = build;
    // field_shed has nothing to warm: it attaches ready to show
    const attached: GaragePackPhase = variant.architecture === 'field_shed' ? 'warmed' : 'attached';
    advance(record, attached);
    touch(record);
    trim();
    if (selected?.id === variant.id && attached === 'warmed') show(variant, record);
    return current(record) ? build : null;
  };

  const ensure = (variant: GarageVariant, speculative: boolean): Promise<GarageEnvironmentBuild | null> => {
    const existing = packs.get(variant.id);
    if (existing) {
      // a fresh request revives a cancelled pack; a selection takes over a prewarm of it (no longer cancellable)
      existing.cancelled = false;
      if (!speculative) existing.speculative = false;
      if (existing.phase === 'building' && existing.promise) return existing.promise;
      return Promise.resolve(existing.build);
    }
    const record: GaragePackRecord = {
      key: variant.id, architecture: variant.architecture, phase: 'building', build: null, promise: null, speculative,
      cancelled: false, holds: 0,
    };
    packs.set(record.key, record);
    const stillWanted = (): boolean => current(record) && !record.cancelled;
    const task = (variant.architecture === 'field_shed'
      ? Promise.resolve(buildVerdantWorkshopOwner())
      : getEnvironmentKit().then(async (kit) => {
      if (!stillWanted()) return null;
      const library = ensureAssets(kit);
      // its prepared pieces and skyline stay cached until its bake, however many Garages prepare at once
      const release = kit.pinGarageEnvironmentCaches(variant);
      try {
        // (round 2) the prepare asks stillWanted between its slices: a cancelled prewarm (or a disposed controller) stops
        // at its next slice. One that stopped and was revived since (its card selected) prepares the rest: the caches
        // keep what the stopped pass made
        while ((await kit.prepareGarageEnvironmentAssets(library, variant, stillWanted)) === false) {
          if (!stillWanted()) return null;
        }
        // a cancelled prewarm (or a disposed controller) skips the synchronous bake, the switch's long task
        if (!stillWanted()) return null;
        const startedAt = performance.now();
        const build = kit.buildGarageEnvironment(engineCtx, library, variant, requestRender);
        lastBuildMs = performance.now() - startedAt;
        return build;
      } finally {
        release();
      }
    })).then((build) => {
      if (build) return attach(variant, record, build);
      if (current(record)) advance(record, 'retired');
      return null;
    }, (error) => {
      // a failed load or build leaves no record behind: the next request starts over
      if (current(record)) advance(record, 'retired');
      throw error;
    });
    record.promise = task;
    settleStep(record, task);
    return task;
  };

  const warmForReveal = (record: GaragePackRecord): Promise<GarageEnvironmentBuild | null> => {
    if (!current(record) || !record.build) return Promise.resolve(null);
    if (record.phase === 'warmed') return Promise.resolve(record.build);
    if (record.phase === 'warming' && record.promise) return record.promise;
    if (!advance(record, 'warming')) return Promise.resolve(null);
    const build = record.build;
    const epoch = rendererEpoch;
    const live = (): boolean => current(record) && record.phase === 'warming';
    const task = (async () => {
      const { renderer } = engineCtx;
      if (!renderer || typeof document === 'undefined') {
        advance(record, 'warmed');
        return build;
      }
      await Promise.race([
        build.texturesReady || Promise.resolve(),
        new Promise((resolve) => setTimeout(resolve, TEXTURE_READY_TIMEOUT_MS)),
      ]);
      if (!live()) return null;
      // Upload each shared texture exactly once. Rebuilt LRU packs reference
      // the same library objects, so reinitializing all twelve images on every
      // switch only stretched a cheap 8-15 ms geometry build across hundreds
      // of milliseconds of redundant presentation frames.
      // (a cancelled prewarm stops between uploads; it stays built, and a later request warms it)
      if (!(await uploadTextures(build.root, () => live() && !record.cancelled))) {
        if (live() && record.cancelled) advance(record, 'attached');
        return null;
      }
      // garageStage submits exact opaque, transparent, instanced, alpha-test,
      // vertex-color, and CSM program seeds during the covered Verdant boot.
      // compileAsync on every destination never resolved promptly on ANGLE,
      // so the old race timeout added a guaranteed ~900 ms to every switch
      // without compiling a program shape that had not already been seeded.
      if (!live()) return null;
      // a context lost during the warm took its uploads with it: the pack stays renewable
      if (epoch !== rendererEpoch) { advance(record, 'attached'); return null; }
      advance(record, 'warmed');
      publish();
      return build;
    })();
    record.promise = task;
    settleStep(record, task);
    return task;
  };

  const prepare = async (variant: GarageVariant, speculative = false): Promise<GarageEnvironmentBuild | null> => {
    if (speculative) cancelPrewarms(variant.id);
    const building = ensure(variant, speculative);
    // held from the request to the reveal: the cache trim never evicts a pack its caller is about to warm or show
    const held = packs.get(variant.id);
    if (held) held.holds += 1;
    try {
      const build = await building;
      const record = packs.get(variant.id);
      if (!build || !record || record.build !== build) return null;
      return await warmForReveal(record);
    } finally {
      if (held) held.holds -= 1;
      trim();
    }
  };

  /**
   * The WebGL context was lost: every upload the latches record is gone. Every cached pack but the shown one (the
   * covered GPU restore re-uploads the visible Garage) warms again before its next reveal.
   */
  const resetRendererWarmState = (): void => {
    rendererEpoch += 1;
    initializedTextures = new WeakSet<THREE.Texture>();
    for (const record of packs.values()) {
      if (record !== active && record.phase === 'warmed' && record.architecture !== 'field_shed') advance(record, 'attached');
    }
    publish();
  };
  const canvas = engineCtx.renderer?.domElement;
  const onContextLost = (): void => { if (!disposed) resetRendererWarmState(); };
  if (typeof canvas?.addEventListener === 'function') canvas.addEventListener('webglcontextlost', onContextLost);

  function setVariant(variant: GarageVariant): GarageArchitectureStats {
    selected = variant;
    const generation = ++selectionGeneration;
    // (2026-11-02 audit 05-ui-2 #4) a surface set that failed while a cached pack held it is asked for again on every
    // selection, so switching between two cached packs (no bake, no acquire) still heals it
    assets?.retryFailed();
    cancelPrewarms(variant.id);
    const record = packs.get(variant.id);
    const shown = !!record && record.phase === 'warmed' && show(variant, record);
    if (shown) {
      lastBuildMs = 0;
    } else {
      publish();
      // UI selection can change several times in one task (keyboard repeat,
      // rapid cards, automated convergence). Start only the final requested
      // pack instead of synchronously constructing every stale intermediate.
      queueMicrotask(() => {
        if (!isCurrentSelection(generation, variant)) return;
        void prepare(variant).then((build) => {
          const ready = packs.get(variant.id);
          if (build && ready && isCurrentSelection(generation, variant)) show(variant, ready);
        }).catch(() => {
          // The stage owns bounded retry/fallback presentation. Keep this
          // background convenience path from turning the same recoverable
          // load failure into an unhandled rejection.
          if (!disposed && generation === selectionGeneration) publish();
        });
      });
    }
    return collectStats();
  }

  // (garage-env-276) the spring arm: the shown pack answers in its own frame (garageOrbitClearance.ts garageCameraClearance)
  const toPack = new THREE.Matrix4(), packLook = new THREE.Vector3(), packEye = new THREE.Vector3();
  /**
   * The share (0..1) of the segment from `look` to `eye` free of the shown pack's parts (cameraRig.ts ShowroomOrbitDeps
   * clearance): 1 with no outdoor pack shown.
   */
  function cameraClearance(look: THREE.Vector3, eye: THREE.Vector3, marginM?: number): number {
    const build = active?.build;
    if (!build?.cameraClearance) return 1;
    toPack.copy(build.root.matrixWorld).invert();
    return build.cameraClearance(packLook.copy(look).applyMatrix4(toPack), packEye.copy(eye).applyMatrix4(toPack), marginM);
  }

  return {
    group,
    setVariant,
    resetRendererWarmState,
    cameraClearance,
    async prepareSelector(): Promise<void> {
      await getEnvironmentKit();
    },
    prepareVariant(variant: GarageVariant): Promise<GarageArchitectureStats> {
      return prepare(variant, true).then(() => collectStats());
    },
    stats: collectStats,
    /**
     * (garage round 2, 277: Kevin, "the world through its doors") The world outside an enclosure: its map's scene pack,
     * built whole with no yard kit, then clipped to the outside of its recipe's enclosure (its plan footprint)
     * (garageEnvironmentKit.ts clipGarageEnvironmentToExterior). The stage asks for it after the Garage presents and owns
     * what it returns; null once the controller is disposed.
     */
    async buildEnclosureExterior(variant: GarageVariant): Promise<{
      readonly root: THREE.Object3D;
      readonly texturesReady?: Promise<void>;
      readonly stats: Readonly<{ removedTriangles: number; removedInstances: number; drawCalls: number; triangles: number }>;
      dispose(): void;
    } | null> {
      const kit = await getEnvironmentKit();
      const footprint = kit.garageEnclosureFootprint(variant);
      if (disposed || !footprint) return null;
      const library = ensureAssets(kit);
      const release = kit.pinGarageEnvironmentCaches(variant);
      try {
        const wanted = (): boolean => !disposed;
        // (garage-env-276: a page's exterior presents on its structures' footprints, as a switch's pack does, its bake no
        // long task on the Garage the player just booted into; its buildings land after, in slices, and are clipped too)
        while ((await kit.prepareGarageEnvironmentAssets(library, variant, wanted)) === false) if (disposed) return null;
        const build = kit.buildGarageEnvironment(engineCtx, library, variant, requestRender, { kitPlacement: null });
        // (half a metre past the walls: the upstand's thickness)
        const halfX = footprint.halfXM + 0.5, halfZ = footprint.halfZM + 0.5;
        const clip = kit.clipGarageEnvironmentToExterior(build.root, halfX, halfZ);
        const clones = [...clip.clones];
        build.root.name = `garage_enclosure_exterior_${variant.architecture}`;
        // (no far ring: through a hall's openings the sky and its clouds carry the distance; Kevin 2026-11-24)
        let drawCalls = 0, triangles = 0;
        build.root.traverse((object) => {
          const mesh = object as THREE.Mesh;
          if (!mesh.isMesh || !mesh.visible) return;
          drawCalls += 1;
          const geometry = mesh.geometry;
          const count = geometry.index ? geometry.index.count / 3 : (geometry.getAttribute('position')?.count ?? 0) / 3;
          triangles += count * ((object as THREE.InstancedMesh).isInstancedMesh ? (object as THREE.InstancedMesh).count : 1);
        });
        // its buildings, once the exterior stands (the stage adds it on this resolving), clipped as they land: the clip
        // runs before the next frame draws them
        // only while the motor pool is the selection (another Garage's switch has the thread); resumed on its next show
        if (build.standLateStructures) {
          const landLate = build.standLateStructures.bind(build);
          const shown = (): boolean => !disposed && selected?.id === variant.id;
          const attempt = (): void => {
            resumeExteriorLate = null;
            void landLate(shown, (group) => uploadTextures(group, shown)).then((landed) => {
              if (disposed) return;
              if (!landed) { resumeExteriorLate = attempt; return; }
              clones.push(...kit.clipGarageEnvironmentToExterior(build.root, halfX, halfZ).clones);
              requestRender();
            }).catch(() => {});
          };
          void Promise.resolve().then(attempt);
        }
        return {
          root: build.root,
          texturesReady: build.texturesReady,
          stats: Object.freeze({ removedTriangles: clip.removedTriangles, removedInstances: clip.removedInstances, drawCalls, triangles: Math.round(triangles) }),
          dispose: () => { for (const geometry of clones) geometry.dispose(); build.dispose(); },
        };
      } finally {
        release();
      }
    },
    /** The pack records' phases, oldest first (diagnostics and receipts): each its architecture and its variant. */
    packPhases: (): Array<{ key: GarageArchitectureKey; variantId: string; phase: GaragePackPhase }> => (
      [...packs.values()].map((record) => ({ key: record.architecture, variantId: record.key, phase: record.phase }))),
    async whenReady(): Promise<GarageArchitectureStats> {
      // the same staleness rule as setVariant's reveal: the selection this call started under must still stand
      const target = selected;
      const generation = selectionGeneration;
      if (target) {
        const build = await prepare(target);
        const record = packs.get(target.id);
        if (build && record && isCurrentSelection(generation, target)) show(target, record);
      }
      return collectStats();
    },
    dispose() {
      disposed = true;
      if (typeof canvas?.removeEventListener === 'function') canvas.removeEventListener('webglcontextlost', onContextLost);
      group.removeFromParent();
      for (const record of [...packs.values()]) advance(record, 'retired');
      packs.clear();
      active = null;
      assets?.dispose();
      assets = null;
      group.clear();
    },
  };
}
