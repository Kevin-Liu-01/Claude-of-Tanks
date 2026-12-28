import { hypot2, hypot3 } from './scalarHypot.ts';
import { WeaponDamageVisuals } from './weaponDamageVisuals.ts';
import { casemateGunYaw } from './casemateGunPose.ts';
import { authoringRigSpec } from './combatGunRigSeat.ts';
import { tankSeedId } from './tankIdAliases.ts';
import type { ModuleStateName } from '../sim/damage.ts';
import { DetachedGear } from './detachedGear.ts';
import { vehicleAuthoringSpec, VEHICLE_SIZE_FACTORS } from './vehicleSizePolicy.ts';
import { resizeAuthoredVehicle } from './profiles/vehicleSize.ts';
import { markSmokeTube, alignSmokeBanks, transferSmokeSockets } from './vehicleAuxiliaryGeometry.ts';
import { createGunRotorSpin, findGunRotor } from './gunRotorSpin.ts';
// src/vehicles/tankFactoryCore.ts — cycle-free procedural factory implementation.
// Recognizable replicas composed from BufferGeometries (ARCHITECTURE §3.3.2).
// No top-level side effects; all randomness seeded; time arrives via
// syncFromState(state, dt) — dt defaults to 1/60 s per call so existing
// callers (and the deterministic screenshot composers, which rely on
// N calls == N/60 s of recoil) are unchanged; the live render loop should
// pass its real frame dt so recoil/pop/ember timelines are refresh-rate
// independent (see docs/SYSTEMS.md).

import * as THREE from 'three';
import { installCarvedMuzzleBore, verifyCarvedMuzzleBore } from './carvedMuzzleBore.ts';
import { vehicleProvenance } from '../authorship.ts';
import { isBattleShareableMesh, leaseSharedBattleGeometry, shareBattleGeometry } from './battleGeometrySharing.ts';
import { bakeSuitOcclusionSteps, dropUnshadedSuitStreams } from './suitOcclusion.ts';
import { mergeContiguousStaticRuns, type CoplanarLayerRecord, type FarMergeRun } from './staticDrawMerge.ts';
import { buildHullDrawSteps, farHullDrawEnabled, farHullRefusal, registerFarHullVehicle, type FarHullDraw, type FarHullPiece } from './farHullDraw.ts';
import {
  FAR_LOD_ENTER_M, FAR_LOD_PARKED_LAYER, FAR_LOD_RETURN_M, GEAR_LOD_ENTER_M, GEAR_LOD_RETURN_M, HULL_DRAW_BUILD_MS, buildFarHull, claimFarLodBuild, claimHullDrawBuild, releaseHullDrawBuild,
  drawnUnder, farWheelsGeometry, noteFarLodBuild, parkDraws,
  type FarHull, type FarWheel,
} from './farLod.ts';
import { createNearHull, wholeNearHullFor, type WheelSet } from './nearHullDraw.ts';
import { assignCoplanarDepth, coplanarDepthUnits, markingDepthRecords } from './coplanarDepth.ts';
import { releaseStaticMergeParts } from './staticMergeParts.ts';
import { combatVisibleObjects, retainCombatLods } from './combatVisibility.ts';
import { detachEmptyLodSentinels } from '../engine/lodEmptySentinels.ts';
import { installZoomAwareLods } from '../engine/lodDistanceScale.ts';
import { RUBBER_UV_REPEATS_PER_M } from './rubberSurface.ts';
import {fitLoadedTrackContact,liftUpperRunOverWheels,loadedContactScratch,upperRunScratch} from './loadedTrackContact.ts';
import { seatStaggeredTrackGround } from './staggeredTrackGround.ts';
import {carrierWidthAt,splitCarrierSections,validateCarrierSections,type TrackCarrierWidthStation} from './trackCarrierSections.ts';
import { continuousShoeFloor, shoeConformanceAlpha, assertShoeFloorFrame } from './continuousShoeFloor.ts';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { ConvexGeometry } from 'three/examples/jsm/geometries/ConvexGeometry.js';
import { getSpec, TANK_SPECS } from './specs.ts';
import {
  box, boxUV, cylX, cylY, cylZ, faceBoxUV, frustum, lathe, mergeAll, mulberry32, reprojectMovedFaceBoxUV, thinPartBoxUV,
  polyLoft, polyMultiLoft, polyTurret, setSlabTable, slab, sph, straightRidgeGunMask,
  torus, xform, type CamoUvRemap,
} from './factoryGeometry.ts';
import { CAMO_THIN_PART_PROJECTION_IDS, CAMO_UV_REPEATS_PER_M } from './camoWorldScale.ts';
import {
  createTankMaterials, makeBurnUniforms, applyBurnHook, removeBurnHook, vehicleAmbientFloorHook, stampSchemeFinish,
  setVehicleGroundFromRoot, resetVehicleGround, cloneVehicleMaterial, tagUnlitVehicleMaterials, LIVE_HULL_DENTS,
  LIVE_TURRET_DENTS, ARMOR_PAINT_ZONE_ATTRIBUTE, armorPaintMode,
} from './materials.ts';
import { bendGeometry, cutAtKink, dentSamples, planBend, planDents, wreckBarrelSpan, wreckRandom, type WreckDent } from './wreckDents.ts';
import type { TurretRingSeat, createTurretRingPresentation } from './turretRingWell.ts';
import { loadTurretRingModule, turretRingModule } from './turretRingLoader.ts';
import { normalizeTankAppearance, tagVehicleMaterial } from './appearanceAudit.ts';
import { applyInteriorFills, closedInteriorFillGeometry } from './interiorFills.ts';
import { applyTurretSeatRace, seatTurretOverDeck, staleSeatSpans, turretFootFitFor, turretSeatSplitBuilt, type TurretFootFit } from './turretSeatRace.ts';
import { settleSlabDiagonals, splitSlabQuadTable } from './slabDiagonalSettle.ts';
import { eraCassetteRecorder } from './eraCassetteSeat.ts';
import { ringZonePart, ringZoneViolations, type RingZonePart } from './ringZoneGuard.ts';
import { verifyPhysicalMuzzleBore, type PhysicalMuzzleBore } from './physicalMuzzleBore.ts';
import { measureNearShadowCasterWork } from './shadowCasterWork.ts';
import { materialOnlyPaintSourceBucket } from './profiles/fixedPaintedPanel.ts';
import {
  markVehicleNightLens, prepareVehicleNightLensParts, registerVehicleNightLensMesh,
  transferVehicleNightLenses, finalizeVehicleNightLighting,
} from './vehicleNightLighting.ts';
import { wheelPatternFor } from './wheelPatterns.ts';
import { trackPatternFor } from './trackPatterns.ts';
import { suspensionPatternFor, hydraulicUnitStyleFor, hydraulicStationCarriesUnit } from './suspensionPatterns.ts';
import {
  buildHydraulicUnits, updateHydraulicUnits, hydraulicArmGeometry, bossBoltCircle, turnForSide,
  type HydraulicUnitRig,
} from './hydraulicSuspension.ts';
import { RUNNING_GEAR_PALETTE } from './runningGearFinish.ts';
import { resolveSuspensionShape, sourceArmCenter, endpointAxialScale, endpointAxleOutset, sourceToothTip, type SuspensionDimensions } from './suspensionDimensions.ts';
import { dimensionedSuspensionArm } from './suspensionArmGeometry.ts';
import { replaceMeasuredWheelSolids, measuredWheelBackDepth, type MeasuredTireBand } from './measuredWheelGeometry.ts';
import { radialRibs, wheelGeo, STANDARD_WHEEL_AXIAL_ENVELOPE, TRACK_WIDTH_WHEEL_CAP, type WheelDetail, type WheelGeometrySet } from './roadWheelGeometry.ts';
import { resolveNationWheel, type NationWheelResolution } from './nationWheelSets.ts';
import { buildNationWheel, type NationWheelLayer } from './nationWheelConstructions.ts';
import { isVehicleBatchedMesh, isVehicleInstancedMesh, isVehicleMesh, type VehicleMesh } from './vehicleMesh.ts';
import { collectEraSurfaces, createEraSurfaceFrame, fitEraPointCloud } from './eraSurfaceFrame.ts';
import {
  axisGeometryCapProfile, axisGeometryMouthEdgeProfile, objectRadialRadiusInFrame,
  MUZZLE_COUNTERBORE_MAX_M, type AxisGeometryCapProfile,
} from './muzzleCapProfiles.ts';
import {
  materialWritesColor, measurePresentationFloor, measureRestContact, PRESENTATION_TRACK_TIP_ALLOWANCE_M,
  type RestContactReceipt,
} from './restPoseContact.ts';
import {
  applyVerifiedVehicleMarkingSeats, finalizeVehicleMarkingSeats, isVerifiedMarkingSeat, vehicleMarkingSurfaces,
  type VerifiedMarkingSeat,
} from './vehicleMarkingSeating.ts';
import { markingFilmGeometry } from './markingFilm.ts';
import { deduplicateEraSurfaces } from './eraSurfaceDeduplication.ts';
import { createInvocationEraWholeReuse } from './eraWholeFitReuse.ts';
import { EquipmentDamage, markEquipmentLid, type EquipmentDamageEvent } from './equipmentDamage.ts';
import {
  block, fabricBody, fabricStrap, latheY, moldedBox, place, rolledEndLayers, rolledEndSpiral, roundBar, sweptTube,
  type FabricSpec,
} from './accessoryPrimitives.ts';
import { jerrycanParts } from './accessoryKits.ts';
import {
  addPintleAmmo, addPintleBarrel, addPintleMount, addPintleReceiver, createPintleLayout,
} from './machineGunGeometry.ts';
import { disposeOwnedFittingGeometry } from './ownedFittingGeometry.ts';
import { presentationAnchorFor } from './presentationAnchors.generated.ts';
import {
  vehicleMarkingRecord, vehicleMarkingSeats,
} from './vehicleMarkings.ts';
// DECORATION SYSTEM (2026-07): cosmetic stowage/fittings layer — attaches
// under dedicated rig_decor_hull / rig_decor_turret groups at the end of
// createTank (see the seam near the mesh-swap block). Procedural/metrology
// builds skip it by default so parity boards measure bare silhouettes;
// presentation callers may explicitly opt in with decor:true.
import {
  attachDecorationPlanSteps, attachTankDecorations, attachTankDecorationsSteps, decorationWanted, type DecorationAttachmentArgs,
  type DecorPlan,
} from './decorations.ts';
// effects_combat r5 ANIMATION CLOCK: the self-timed visual timelines (gun
// recuperator, turret-pop arc, wreck char/ember cooldown) now age against
// the shared fx clock — see src/fx/clock.ts. Live play is identical (the
// clock advances by render dt each frame); frozen/stepped screenshot
// captures hold and step these timelines exactly like every particle, so
// the destruction beat is finally capturable frame-by-frame (the r4 critic
// saw a fully-charred, already-settled wreck at "0.1 s" because rAF frames
// between captures aged the old dt-accumulators in wall-clock time).
import { fxNow, emitPopTrail, emitTurretLanding } from '../fx/clock.ts';
import { createWreckTurretDriverIfLoaded, preloadWreckTurretDriver } from './wreckTurretDriverLoader.ts';
import {
  isWreckState, tankWreckMove, tankWreckNext, type TankWreckEvent, type TankWreckMove, type TankWreckState,
} from './wreckLifecycle.ts';
import type { WreckTurretDriver } from './wreckTurretDriver.ts';
import {
  bakeTurretRigScale, isTurretSectionFrame, TURRET_SECTION_SCALE_KEY, turretSectionScaleOf, type TurretSectionScale,
} from './turretRigScale.ts';
import { markShadowOnly } from '../engine/renderLayers.ts';
import {
  markVehicleShadowDetail, NEAR_SHADOW_DETAIL_MAX_MESHES, NEAR_SHADOW_DETAIL_NAMES, vehicleShadowDetailOf,
} from '../engine/nearVehicleShadowDetail.ts';
import { installArticulatedShadowBatch } from '../engine/articulatedShadowBatch.ts';
import { programVariantOrigin, splitProgramVariants } from '../engine/programVariants.ts';
import type { FleetGunSpec, FleetTankSpec, FleetVisualSpec } from './specContracts.ts';
import type { ArmorEnvelope } from './specHelpers.ts';
import type { VehicleMarkingRecord } from './vehicleMarkings.ts';
import type { WheelPattern, WheelPatternId } from './wheelPatterns.ts';
import type { TrackPattern, TrackPatternId } from './trackPatterns.ts';
import {
  appendTrackShoeBox, appendTrackShoePad, appendTrackShoeSurface,
  oneCappedCylinderX, shoeBox, trackPadRecipeWidth, SHOE_BOX_BOTTOM, SHOE_BOX_TOP,
  type DimensionedTrackPattern, type TrackGuideProfile, type TrackOutsoleDimensions, type TrackShoeAssembly,
} from './profiles/abramsSourceXTrackShoe.ts';
export type { TrackGuideProfile, TrackOutsoleDimensions } from './profiles/abramsSourceXTrackShoe.ts';
import type { SuspensionPatternId, SuspensionPattern } from './suspensionPatterns.ts';
import type { RuntimeValue } from '../runtimeTypes.ts';
import { createWeaponFinishMaterials, linkWeaponFinish, mainBarrelIsWeaponSteel, paintAmmoVertexColours, prepareWeaponFinishGeometry } from './weaponFinish.ts';
import { ditherPaintTone, relaxFlatFans } from './surfaceFinish.ts';
import { seatAuthoredSpareTracks } from './spareTrackSeatPass.ts';
import { hangAuthoredMudguards, runningGearTest, type MudguardHangRequest } from './mudguardHangers.ts';
import { faceStowageRacksOutward, snapFittingsSeatedSteps, type SnapGroupRequest, type SnapReceipt } from './fittingSnap.ts';

/** Options for P.snapGroup (fittingSnap.ts). */
export interface SnapGroupOptions {
  /** Farthest the fitting may move, metres (default 0.04). */
  readonly reachM?: number;
  /** 'down' drops the fitting straight onto the stock under its lowest band (a mast on a roof); `direction` moves it
   * along that direction instead (a door plate onto its recessed face). */
  readonly mode?: 'nearest' | 'down';
  readonly direction?: readonly [number, number, number];
  /** Hears the move (for receipts that carry the fitting's positions). */
  readonly onMove?: (move: readonly [number, number, number]) => void;
}
import { spareLinkBlock } from './spareLinkGeometry.ts';
import {
  resetSpareTrackRunSerial, restoreSpareTrackRunSerial, seatRoleForBucket, seatRoleForPart, spareTrackRunSerial, spareTrackRunTag,
  type SeatRole,
} from './spareTrackSeat.ts';

/** A rig group's identity-placed child: its plates are authored in the group's frame (planLiveCrumple). */
const _identity4 = new THREE.Matrix4();

const D2R = Math.PI / 180;
const SIM_STEP = 1 / 60;
let factoryConfigured = false;
type Rng = () => number;
type Side = -1 | 1;
type GeometryScale = number | readonly [number, number, number];
export type VehicleOwner = 'hull' | 'turret';
/**
 * What a vehicle ends with it: a GPU resource it made, or (battle-growth-281) a part that owns resources it replaces after
 * the build (the far hull draw: each rebuild swaps its merged geometry). The part is listed, never a snapshot of what it
 * held at build: a snapshot is disposed by the part's own rebuild and the geometry swapped in had no owner (three keeps a
 * dropped, undisposed geometry's binding state, its VAO and attribute buffers, for the page's life).
 */
export type DisposableVehicleResource = THREE.BufferGeometry | THREE.Material | THREE.Texture | VehiclePartOwner;
/** A vehicle part that ends the resources it holds, whatever they are by then. */
export interface VehiclePartOwner { dispose(): void }
type TankBuilder = (...args: never[]) => void;
type FactoryFitting = (...args: never[]) => RuntimeValue;
type TankBuilderRecord = Record<string, TankBuilder>;
export interface TankMaterials {
  hull: THREE.MeshStandardMaterial;
  wheels: THREE.MeshStandardMaterial;
  wheelsRecessed: THREE.MeshStandardMaterial;
  rubber: THREE.MeshStandardMaterial;
  rubberCavity?: THREE.MeshStandardMaterial;
  detail: THREE.MeshStandardMaterial;
  dark: THREE.MeshStandardMaterial;
  shadow: THREE.MeshStandardMaterial;
  trackLink: THREE.MeshStandardMaterial;
  spareTrack: THREE.MeshStandardMaterial;
  /** VEH-13: the stowed spare links' weathered steel (materials.ts); absent sets fall back to `spareTrack`. */
  spareLink?: THREE.MeshStandardMaterial;
  glass: THREE.MeshStandardMaterial;
  barrel: THREE.MeshStandardMaterial;
  canvasCloth: THREE.MeshStandardMaterial;
  /** FSP-06: pale sand-khaki canvas for desert / IDF soft kit (materials.ts). */
  canvasPale: THREE.MeshStandardMaterial;
  wood: THREE.MeshStandardMaterial;
  /** Round 4 (2026-10-07): vertex-coloured log wood (bark, sawn ends, rings) for unditching logs (materials.ts). */
  bark: THREE.MeshStandardMaterial;
  burnt: THREE.MeshStandardMaterial;
  trackL: THREE.MeshStandardMaterial;
  trackR: THREE.MeshStandardMaterial;
  trackTexL: THREE.Texture;
  trackTexR: THREE.Texture;
  trackLinkM: number;
  /** Fleet-weapons lane 2026-10-09 (weaponFinish.ts): parkerized weapon steel and the national ammunition drab.
   * Rendered builds only; geometry-only and receipt builds fall back to `dark` and `detail`. */
  weaponSteel?: THREE.MeshStandardMaterial;
  ammoDrab?: THREE.MeshStandardMaterial;
  prepareBurnt?: () => void;
  decal(kind: string, text: string | null): THREE.Material;
  dispose(): void;
}

interface FactoryConfiguration {
  canonicalBuilderPacks: Array<readonly [string, TankBuilderRecord]>;
  profiledBuilders?: TankBuilderRecord;
  fittings: Record<string, FactoryFitting>;
}

interface FactoryGunSpec extends FleetGunSpec {
  muzzles?: Array<{ x?: number; y?: number; z?: number }>;
}

/** Missile mouths follow elevation but never cannon recuperation. */
/** A visual ERA cluster named in the gameplay plates' own form (turret_era_L, side_era_R): it must name one of its owner's
 *  plates (278, the bmpt_t90 station). Builders' descriptive cluster names (hyphenated) never take this form. */
const PLATE_NAMED_ERA_CLUSTER = /^[a-z0-9]+(?:_[a-z0-9]+)*_era_[LR]$/;

function createLauncherTips(gun: THREE.Group, turret: THREE.Group, muzzles: FactoryGunSpec['launcherMuzzles']): THREE.Object3D[] {
  return (muzzles ?? []).map((position, index) => {
    const tip = new THREE.Object3D();
    tip.name = `rig_launcher_tip_${index}`;
    tip.position.set(position.x, position.y, position.z);
    tip.rotation.set(-(position.pitch ?? 0), position.yaw ?? 0, 0, 'YXZ');
    const parent = position.frame === 'turret' ? turret : gun;
    if (position.frame === 'turret') {
      // Specs publish final metre datums. A legacy compressed turret (Warrior)
      // still carries a render-parent scale; undo it on this metadata anchor.
      tip.position.divide(parent.scale);
      const axis = new THREE.Vector3(0, 0, 1).applyQuaternion(tip.quaternion).divide(parent.scale).normalize();
      tip.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), axis);
    }
    parent.add(tip);
    return tip;
  });
}

/** Fixed explicit racks have no additional centered cannon mouth. */
function cannonMuzzleDefinitions(
  gun: FactoryGunSpec,
  authored: NonNullable<FactoryGunSpec['muzzles']>,
  launcherCount: number,
): Array<NonNullable<FactoryGunSpec['muzzles']>[number] | null> {
  if (gun.fixedLaunchCanisters && launcherCount > 0) return [];
  return authored.length ? authored : [null];
}

interface FactoryVisualSpec extends FleetVisualSpec {
  bakeDirtDeckEq?: boolean;
}

export interface FactoryTankSpec extends FleetTankSpec {
  armor: ArmorEnvelope;
  gun: FactoryGunSpec;
  visual: FactoryVisualSpec;
  visualBase?: string;
  variantOf?: string;
}

interface GearEndpoint {
  z: number;
  y: number;
  r: number;
  trackR?: number;
  /** Rim radius kept beside a trackR datum once orderedTrackEndpoints has substituted r = trackR. */
  rimR?: number;
  /** 'datum': the band's inner face sits exactly on trackR (an authored sink such as the Type 10's 0.975 r tread bore). */
  trackFace?: 'datum';
  /** An outer road wheel authored above the common seat (per-station wheelYs): how far (m). Its band wraps it at the seated
   * wheels' radius, the foot under its tire, not at the reach down to the ground run (roadWheelWrap). */
  liftM?: number;
  /** A raised outer road wheel's inward neighbour when that one sits at the common seat (axle z, y): the band leaves the
   * raised wheel's foot on the tangent to the neighbour's tire and wraps it down to the ground run (raisedEndLayIn). */
  neighbour?: { readonly z: number; readonly y: number };
  /** Independent axial casting envelopes; rolling radius and track lanes stay fixed. */
  axialScaleLeft?: number;
  axialScaleRight?: number;
  /** Signed outward axle offset; does not translate the track lane. */
  axleOutsetM?: number;
  axleOutsetLeftM?: number;
  axleOutsetRightM?: number;
  /** Actual measured drive-tooth crown radius, independent of body/track radii. */
  toothTipRadiusM?: number;
}

type TrackPoint = [number, number];

interface TrackSupportPoint {
  z: number;
  y: number;
  r?: number;
}

interface TrackContactSpan {
  zF: number;
  zR: number;
}

interface TrackLoopOptions {
  idler: GearEndpoint;
  sprocket: GearEndpoint;
  botY: number;
  topY: number;
  sag?: number;
  supports?: TrackSupportPoint[] | null;
  contact?: TrackContactSpan | null;
  frontArcSteps?: number;
  rearArcSteps?: number;
  tautFrontSpan?: boolean;
  tautRearSpan?: boolean;
  smoothRearTopTangent?: boolean;
  /** Outer road wheels (axle z/y, tire radius). When present the loaded run leaves the ground
   * tangentially around them — see roadWheelWrap — instead of kinking at the authored contact
   * pins (2026-09-14 owner: "cornered" tracks with the end wheel poking through the band). */
  endWheels?: { front: GearEndpoint; rear: GearEndpoint } | null;
  /** Band-centreline clearance around the end wheels — trackWrapClearanceM(trackTh); defaults to the fleet standard band. */
  wrapClearanceM?: number;
  /** A roller-carried upper run (fleet lane 2026-10-08): each span between its supports hangs by its own length
   * (rollerSpanDip) instead of one fixed dip, never below `sagFloor`. */
  rollerSag?: boolean;
  /** The lowest band-centreline height the upper run may take over each road wheel it passes (z, y). */
  sagFloor?: readonly TrackPoint[] | null;
}

interface WheelFaceLayer {
  geometry: THREE.BufferGeometry;
  material: THREE.Material;
  side?: Side;
  outset?: number;
  yOffset?: number;
  zOffset?: number;
  appearanceRole?: string;
  name?: string;
}

interface WheelLayerOptions {
  side?: Side;
  outset?: number;
  yOffset?: number;
  zOffset?: number;
  appearanceRole?: string;
  name?: string;
}

interface WheelEntry {
  x: number;
  y: number;
  z: number;
  r: number;
  road: boolean;
  i: number;
  off: number;
  rec: boolean;
  voff: number;
  thrown: boolean;
  suspensionSource: WheelEntry | null;
}

/**
 * Every wheel entry (road wheel, return roller, and the face-layer and dressing copies spread from them) has this one
 * shape, every field set from the start (gear-alloc-279). The gear's per-frame loops read entries of every kind at one
 * site; built as five shapes (rollers without rec, voff added on the first update, layer copies with
 * suspensionSource), those sites went megamorphic and every double they read was boxed: ~30 KB per frame in update().
 */
function wheelEntry(x: number, y: number, z: number, r: number, road: boolean, i: number, rec: boolean): WheelEntry {
  return { x, y, z, r, road, i, off: 0, rec, voff: 0, thrown: false, suspensionSource: null };
}

interface WheelInstanceLayer {
  im: THREE.InstancedMesh<THREE.BufferGeometry, THREE.Material | THREE.Material[]>;
  list: WheelEntry[];
}

interface SuspensionEntry {
  side: Side;
  wheel: WheelEntry;
  anchorY: number;
  anchorZ: number;
  x: number;
  /** A paired bogie's second arm: its hull pivot is an earlier entry's, which already draws the boss. */
  sharedAnchor?: boolean;
}

interface WheelSpinner {
  mesh: THREE.Mesh<THREE.BufferGeometry, THREE.Material>;
  r: number;
  side: Side;
}

/** A part a profile authored in the hull frame that may sit on a wheel (RunningGearUnit.seatWheelDressing). */
export interface WheelDressingPart {
  geometry: THREE.BufferGeometry;
  material: THREE.Material;
  appearanceRole?: string;
  name: string;
}

/** A profile's suspension arm on a road wheel: it turns on its hull pivot so its hub end stays on the travelling axle. */
interface WheelArmFollower {
  mesh: THREE.Mesh<THREE.BufferGeometry, THREE.Material>;
  wheel: WheelEntry;
  pivotY: number;
  pivotZ: number;
  /** pivot to axle at rest (hull frame) */
  dy0: number;
  dz0: number;
  /** the gear's published scale over its authored frame: the wheel's travel (off) is authored (seatWheelDressing) */
  travelScale?: number;
}

/** An arm's pose for its wheel's travel, as the gear's own links (updateSuspensionLinks): its geometry lies along local
 * +Z from its pivot; it is aimed at the axle and stretched to it. */
function poseWheelArm(arm: WheelArmFollower): void {
  const dy = arm.dy0 + (arm.wheel.thrown ? 0 : (arm.wheel.off || 0) * (arm.travelScale ?? 1));
  arm.mesh.rotation.x = Math.atan2(-dy, arm.dz0);
  arm.mesh.scale.z = hypot2(dy, arm.dz0) / hypot2(arm.dy0, arm.dz0);
}

interface SpinnerBatchItem {
  geo: THREE.BufferGeometry;
  end: GearEndpoint;
  spinR: number;
}

interface SpinnerBatchEntry {
  instanceId: number;
  side: Side;
  r: number;
  x: number;
  y: number;
  z: number;
  scaleX: number;
}

interface SpinnerBatchRecord {
  batch: THREE.BatchedMesh;
  entries: SpinnerBatchEntry[];
}

export interface TrackShoeDimensions {
  readonly padHeight?: number;
  readonly grouserHeight?: number;
  readonly webHeight?: number;
  readonly hornHeight?: number;
  readonly pinRadius?: number;
  /** Shoe-local radial pin centre; positive is outward from the course. */
  readonly pinCentreY?: number;
}

/** A pad narrower than its connected pin envelope. All dimensions are shoe-local. */
export interface TrackLinkCrossSection {
  readonly padWidthM: number;
  readonly pinCapLengthM: number;
  readonly pinHalfSpacingM: number;
  readonly connectorInnerM: number;
  readonly connectorOuterM: number;
  readonly connectorHeightM: number;
  readonly connectorDepthM: number;
  readonly connectorCentreYDeltaM: number;
}

/** One fresh authored shoe for each native near/far stream; no family-wide activation. */
export interface TrackShoeBuildParameters {
  trackW: number;
  pitch: number;
  pattern: DimensionedTrackPattern;
  pinCapOuter: number | null;
  radialScale: number;
  widthScale: number;
  section?: TrackLinkCrossSection;
  guideProfile?: TrackGuideProfile;
  outsole?: TrackOutsoleDimensions;
  far: boolean;
  high: boolean;
}

/** Source-measured native shoe dimensions, without changing family grammar. */
export function trackPatternWithDimensions(
  pattern: TrackPattern,
  dimensions?: TrackShoeDimensions,
): DimensionedTrackPattern {
  if (!dimensions) return pattern;
  const names = new Set(['padHeight', 'grouserHeight', 'webHeight', 'hornHeight', 'pinRadius', 'pinCentreY']);
  for (const [name, value] of Object.entries(dimensions)) {
    if (!names.has(name) || !Number.isFinite(value)) {
      throw new TypeError(`Invalid native track-shoe dimension: ${name}`);
    }
    const valid = name === 'pinCentreY' ? Math.abs(value) <= 0.5 : value > 0 && value <= 0.5;
    if (!valid) throw new RangeError(`Native track-shoe dimension outside physical range: ${name}`);
  }
  return Object.freeze({ ...pattern, ...dimensions });
}

export interface RunningGearConfig {
  style?: string;
  wheelR: number;
  wheelW: number;
  wheelZs: number[];
  /** Measured per-side road stations only; never translates the belt/end drums. */
  wheelZsLeftM?: readonly number[];
  wheelZsRightM?: readonly number[];
  xc: number;
  xcLeft?: number;
  xcRight?: number;
  wheelY?: number;
  /** Absolute authored axle heights, in the same station order as wheelZs. */
  wheelYs?: readonly number[];
  /** Default true: the loaded run wraps the outer road wheels and rises on their external tangent
   * to the end-wheel wraps (2026-09-14). False keeps the authored contact-pin trapezoid. */
  wrapEndRoadWheels?: boolean;
  /** Road-wheel axle offset only, outward from each native track lane. */
  roadWheelOutsetM?: number;
  /** Independently measured side overrides; the belt lanes are not moved. */
  roadWheelOutsetLeftM?: number;
  roadWheelOutsetRightM?: number;
  wheelZScale?: number;
  /** Source-measured axial dish/hub depth only; tires and axle stations stay fixed. */
  wheelFaceDepthScale?: number;
  /** Measured rubber-ring opening for a recessed steel dish. Undefined keeps
   * historical capped tire geometry; the articulated tire radius stays fixed. */
  wheelTireInnerRadiusM?: number;
  wheelTireBands?: readonly MeasuredTireBand[];
  /** First-party physical hub/core replacing generic injected dish geometry. */
  wheelCoreGeometry?: { disc: THREE.BufferGeometry; dark?: THREE.BufferGeometry | null };
  /** Fresh first-party solids adopted by the existing native wheel train. */
  roadWheelGeometry?: WheelGeometrySet;
  layers?: number[][] | null;
  sprocket: GearEndpoint;
  idler: GearEndpoint;
  rollers?: GearEndpoint[];
  /** Source-authored end stock retains native spin, course and resource ownership. */
  idlerGeometry?: { body: THREE.BufferGeometry; dark: THREE.BufferGeometry };
  /** Asymmetric drive stock authored with local +X outboard. */
  sprocketStockGeometry?: { body: THREE.BufferGeometry; dark: THREE.BufferGeometry };
  rollerR?: number;
  /** Complete axial return-roller envelope; absent preserves the native family. */
  returnRollerWidthM?: number;
  /** Complete fitted X-axis rotor with groups [rubber, painted wheel metal].
   * Already sized; core owns/disposes it and applies native roller motion.
   * Omission retains the original separate tire/dish recipe byte-for-byte. */
  returnRollerGeometry?: THREE.BufferGeometry;
  /** Separate fresh tire/dish stock, scaled by the existing optional width rule. */
  returnRollerStockGeometry?: { tire: THREE.BufferGeometry; disc: THREE.BufferGeometry };
  /** Inward offset from the native shoe lane, applied to the animated roller. */
  returnRollerInsetM?: number;
  /** Independently measured outward roller-axis offset; defaults to zero.
   * Does not move road wheels, end wheels, bands or the shoe course. */
  returnRollerOutsetM?: number;
  /** Explicit receiver for the source-authored return-roller spindles only. */
  returnRollerHullHalfWidthM?: number;
  trackW: number;
  trackTh?: number;
  /** 'authored' keeps cfg.wheelY instead of seating the feet on the band's upper face. */
  wheelSeat?: 'authored' | 'band';
  /** 'authored' keeps cfg.botY instead of standing the shoe soles on the y = floorY ground datum. */
  bandSeat?: 'authored' | 'ground';
  /** Ground datum (hull-local y) the shoe soles stand on; default 0. */
  floorY?: number;
  /** Extra sink of the wheel feet below the band face (tire deformation), metres. */
  wheelSinkM?: number;
  /** Physical continuous shoe web, when narrower than its pin/grouser span.
   * Does not resize shoes, wheels, axles or course; defaults to full trackW. */
  trackCarrierWidthM?: number;
  /** Fitted lateral engagement recesses; retain full support width elsewhere. */
  trackCarrierWidthStations?: readonly TrackCarrierWidthStation[];
  /** Fit finite lower spans to the live wheel rims while retaining welded
   * carrier cross-sections. Opt-in; other families remain unchanged. */
  fitLoadedRun?: boolean;
  /** Move flat-course stations with the measured side axles when baking end
   * wraps. Required when a large torsion-bar stagger can reverse a ground cell. */
  fitStaggeredGroundRun?: boolean;
  topY: number;
  botY?: number;
  paintedEnds?: boolean;
  contactZF?: number;
  contactZR?: number;
  containRearRoadWheel?: boolean;
  deadSag?: number;
  loopPoints?: TrackPoint[];
  /** Seat rigid links between two live course samples, not on one tangent.
   * Opt-in for measured rounded contact courses; established rigs unchanged. */
  rigidLinkChords?: boolean;
  /** Asymmetric inner band stock retains the original outer-face carrier.
   * Opt-in only: default symmetric bands keep their existing live midpoint. */
  trackCarrierFromOuterFace?: boolean;
  frontArcSteps?: number;
  rearArcSteps?: number;
  tautFrontSpan?: boolean;
  tautRearSpan?: boolean;
  smoothRearTopTangent?: boolean;
  dedupeLoopPoints?: boolean;
  linkPitchM?: number;
  /** 2026-10-23 (240): 'loadedRunCentred' phases the shoes at rest so the ones the loaded run can carry sit centred on
   * it (loadedRunCentredPhase), whatever length the rest of the loop takes; the default phase starts at the loop's
   * first point. A rolling track keeps the same constant offset. */
  shoeRestPhase?: 'loadedRunCentred';
  wheelPattern?: WheelPatternId;
  trackPattern?: TrackPatternId;
  trackShoeDimensions?: TrackShoeDimensions;
  trackOutsoleDimensions?: TrackOutsoleDimensions;
  trackGuideProfile?: TrackGuideProfile;
  /** Caller supplies both fresh shoe LODs; absence preserves the native recipe. */
  trackShoeBuilder?: (parameters: TrackShoeBuildParameters) => THREE.BufferGeometry;
  /** Complete near/far moving-shoe floor certificate, in authored hull metres. */
  continuousShoeFloorYM?: number;
  trackLinkCrossSection?: TrackLinkCrossSection;
  suspensionPattern?: SuspensionPatternId;
  /** Source-measured native arm and independent fixed/moving boss dimensions. */
  suspensionDimensions?: SuspensionDimensions;
  suspensionDroopM?: number;
  suspensionCompressionM?: number;
  shoeRadialScale?: number;
  shoeWidthScale?: number;
  shoeOutboardOffset?: number;
  coveredTop?: boolean;
  wheelFaceLayers?: WheelFaceLayer[];
  recessDepth?: number;
  /** Disable the legacy opaque bay backdrop while retaining interleaved wheels. */
  bayShadow?: boolean;
  bayShadowTop?: number;
  bayShadowBucket?: string;
  dishR?: number;
  endRingSpan?: number;
  sprocketTeeth?: boolean;
  sprocketDepthScale?: number;
  idlerDepthScale?: number;
  endWheelDepthScale?: number;
  trackBandHex?: number;
  trackBandRoughness?: number;
  trackBandEnvMapIntensity?: number;
  pinCapOuter?: number;
  gearFloor?: boolean;
  arms?: boolean;
}

interface GunBuildConfig {
  len: number;
  r: number;
  brake?: string | boolean | null;
  sleeve?: boolean;
  paintSleeveBands?: boolean;
  evac?: number | boolean | null;
  collar?: boolean;
  baseR?: number;
  evacR?: number;
  /** Metres a plain tube stops short of the muzzle plane, for a gun whose own tip collar caps that plane (default 0).
   * 2026-10-16: the 20-pdr's tube ran to its collar's cap plane after VH.04, the bore carver merged the two coplanar
   * caps into one ring at the tube's radius, and the collar's outer annulus went missing (strv81 open 0 -> 14 px). */
  tubeInset?: number;
  /** The bucket of the painted tube, its sleeve, evacuator and collars (default 'gun'). Release 265: the Leopard 2A7 DK's
   * gun in its Barracuda cover's wrap ('gunCanvasPale'), the tube's shape unchanged. */
  tubeBucket?: string;
}

type StowageSpot = readonly [number, number, number, number, number, number];
type Point3 = readonly number[];

export interface VehicleDecal {
  parent: VehicleOwner;
  kind: string;
  text: string | null;
  size: number;
  pos: number[];
  rotY: number;
  rotX: number;
  rotZ: number;
  quaternion?: THREE.Quaternion;
  surfaceSupported?: boolean;
  supportGapM?: number;
  surfaceMesh?: string;
  anchorProfile?: string;
  visibilitySamples?: number;
  visibilityClearSamples?: number;
  visibilityRatio?: number;
  maximumSurfaceErrorM?: number | null;
  visibilityVerified?: boolean;
}

interface TrackCourseSegment {
  z: number;
  y: number;
  tz: number;
  ty: number;
  l: number;
  c0: number;
}

interface TrackCourse {
  pts: TrackPoint[];
  segments: TrackCourseSegment[];
  loopLengthM: number;
  shoeCount: number;
  shoePitchM: number;
  textureRepeatM: number;
  frontEnd: GearEndpoint;
  rearEnd: GearEndpoint;
}

interface GearContactGeometry {
  halfLenM: number;
  zCenterM: number;
  halfWidM: number;
  bottomYM: number;
  endRise: { dzM: number; frontM: number; rearM: number };
}

interface TankContactGeometry {
  halfLenM: number;
  zCenterM: number;
  halfWidM: number;
  bottomYM: number;
  panYM: number | null;
  endRise: GearContactGeometry['endRise'] | null;
  gearBottomYM: number | null;
  /** The support span where it differs from the ground contact (drawnBandContact: a raised outer road wheel). */
  support?: TrackSupportSpan;
}

/** What the movement solve carries the hull on (sim/trackContact.ts TrackContactReceipt.support). */
interface TrackSupportSpan {
  halfLenM: number;
  zCenterM: number;
  endRise: { dzM: number; frontM: number; rearM: number };
}

interface TrackHitboxReceipt {
  x0: number;
  x1: number;
  poly: Array<[number, number]>;
}

interface VisualSpringState {
  p: number;
  r: number;
  pv: number;
  rv: number;
}

interface TankPoseState {
  pos: { x: number; y: number; z: number };
  yaw: number;
  visualPitch: number;
  visualRoll: number;
  yawRate: number;
  speed: number;
  turretYaw: number;
  gunPitch: number;
  trackScroll: { l: number; r: number };
  _susp?: Pick<VisualSpringState, 'p' | 'r'>;
  _swayEst?: number;
}

/**
 * The drawn ground under a point. `ceiling`, when given, is the highest standable collision top the caller admits there
 * (a bridge deck, a roof, a slab): the integration's sampler returns the higher of the terrain's contact surface and the
 * standable tops at or under it, the structure-support rule the movement solve stands hulls on (sim/structureSupport.ts
 * structureTopAt). Without it the sampler returns the terrain alone. `prepareHull`, when the sampler has one, gathers the
 * standable tops within `reachM` of a hull once before its wheels sample (one candidate query per hull per conform).
 */
export type GroundSampler = ((x: number, z: number, ceiling?: number) => number) & {
  prepareHull?(x: number, z: number, reachM: number): void;
};
/** A wheel stands on a collision top at most this far above its contact plane: the hull step-up the movement solve's
 * standing rule admits (world/collision.ts HULL_STEP_UP_M; tankFactoryContact.selftest pins the two together). */
export const WHEEL_STANDABLE_STEP_M = 0.55;

interface WheelConformFrame {
  cb: number;
  sb: number;
  ca: number;
  sa: number;
  cr: number;
  sr: number;
  px: number;
  py: number;
  pz: number;
  hsx: number;
  hsy: number;
  hsz: number;
  hpx: number;
  hpy: number;
  hpz: number;
  invHsy: number;
  conformPlaneY: number;
  wheelW: number;
}

interface BandWheelWeights {
  a: number;
  b: number;
  wa: number;
  wb: number;
}

function resolveBandWheelWeights(
  wheels: readonly WheelEntry[],
  z: number,
  weights: BandWheelWeights,
): void {
  weights.a = -1;
  weights.b = -1;
  weights.wa = 0;
  weights.wb = 0;
  if (z <= wheels[0].z) {
    const distance = wheels[0].z - z;
    if (distance <= 0.5) {
      weights.a = 0;
      weights.wa = 1 - distance / 0.5;
    }
    return;
  }
  if (z >= wheels[wheels.length - 1].z) {
    const distance = z - wheels[wheels.length - 1].z;
    if (distance <= 0.5) {
      weights.a = wheels.length - 1;
      weights.wa = 1 - distance / 0.5;
    }
    return;
  }
  for (let i = 1; i < wheels.length; i++) {
    if (z > wheels[i].z) continue;
    const t = (z - wheels[i - 1].z)
      / Math.max(wheels[i].z - wheels[i - 1].z, 1e-4);
    weights.a = i - 1;
    weights.b = i;
    weights.wa = 1 - t;
    weights.wb = t;
    return;
  }
}

function sampleWheelGroundDeviation(
  wheel: WheelEntry,
  sampler: GroundSampler,
  frame: WheelConformFrame,
): number {
  const hx = wheel.x * frame.hsx + frame.hpx;
  const hy = frame.conformPlaneY * frame.hsy + frame.hpy;
  const hz = wheel.z * frame.hsz + frame.hpz;
  const x1 = hx * frame.cr - hy * frame.sr;
  const y1 = hx * frame.sr + hy * frame.cr;
  const z1 = hz;
  const y2 = y1 * frame.ca - z1 * frame.sa;
  const z2 = y1 * frame.sa + z1 * frame.ca;
  const wx = frame.px + x1 * frame.cb + z2 * frame.sb;
  const wy = frame.py + y2;
  const wz = frame.pz - x1 * frame.sb + z2 * frame.cb;
  const halfWheelWidth = 0.5 * frame.wheelW * Math.abs(frame.hsx);
  const halfRadius = 0.55 * wheel.r * Math.abs(frame.hsz);
  const gxX = frame.cb * frame.cr + frame.sb * frame.sa * frame.sr;
  const gxY = frame.ca * frame.sr;
  const gxZ = -frame.sb * frame.cr + frame.cb * frame.sa * frame.sr;
  const gzX = frame.sb * frame.ca;
  const gzY = -frame.sa;
  const gzZ = frame.cb * frame.ca;
  // Compare every footprint sample with the height of that same point on
  // the tilted contact plane. Comparing the uphill edge to the centre's Y
  // counted hull tilt twice and lifted an already slope-aligned track.
  // The vehicle-contact lane (2026-10-09, owner: "tracks shouldnt glitch through the bridge or textures, like how they do
  // on the bridge in aegis crossing"): every sample admits the standable collision tops within a step of the contact
  // plane, so a wheel on a bridge deck, a roof or a slab rests on the deck the hull stands on. Sampling the terrain alone
  // read the gorge bed 30 m under Aegis Crossing's viaduct: every wheel fell to its droop and the tracks were drawn
  // 21-32 cm inside the deck.
  const ceiling = wy + WHEEL_STANDABLE_STEP_M;
  let ground = sampler(wx, wz, ceiling);
  let sample = sampler(wx + gxX * halfWheelWidth, wz + gxZ * halfWheelWidth, ceiling) - gxY * halfWheelWidth;
  if (sample > ground) ground = sample;
  sample = sampler(wx - gxX * halfWheelWidth, wz - gxZ * halfWheelWidth, ceiling) + gxY * halfWheelWidth;
  if (sample > ground) ground = sample;
  sample = sampler(wx + gzX * halfRadius, wz + gzZ * halfRadius, ceiling) - gzY * halfRadius - 0.17 * wheel.r;
  if (sample > ground) ground = sample;
  sample = sampler(wx - gzX * halfRadius, wz - gzZ * halfRadius, ceiling) + gzY * halfRadius - 0.17 * wheel.r;
  if (sample > ground) ground = sample;
  return (ground - wy) * frame.invHsy;
}

export interface RunningGearUnit {
  __units?: RunningGearUnit[];
  /** The hull-local id its scene objects carry as userData.runningGearUnitId (one per buildRunningGear call). */
  unitId?: number;
  continuousShoeFloorYM?: number;
  contactGeom: GearContactGeometry;
  trackHitbox: TrackHitboxReceipt[];
  roadWheelLayout?: {
    xc: number;
    wheelY: number;
    wheelR: number;
    wheelZs: number[];
    wheelZsLeftM?: number[];
    wheelZsRightM?: number[];
    wheelYs?: number[];
    roadWheelOutsetM?: number;
    roadWheelOutsetLeftM?: number;
    roadWheelOutsetRightM?: number;
  };
  update(left: number, right: number, dt?: number): void;
  updateSurface?(left: number, right: number): void;
  updateDebris?(dt: number, sampler?: GroundSampler | null): void;
  resetPose?(): void;
  conform(
    state: TankPoseState,
    sampler: GroundSampler,
    pitch?: number,
    roll?: number,
    dt?: number,
    modeScale?: number,
  ): boolean;
  setBroken?(module: 'trackL' | 'trackR', broken: boolean): void;
  addRoadWheelLayer(
    geometry: RuntimeValue,
    material: THREE.Material,
    layer?: Omit<WheelFaceLayer, 'geometry' | 'material'>,
  ): THREE.InstancedMesh | null;
  /** Seats each part that lies on one of this unit's wheels on that wheel, so it turns (and rides the suspension) with
   * it; returns the parts that lie on none. */
  seatWheelDressing(parts: readonly WheelDressingPart[]): WheelDressingPart[];
}

interface TankRig {
  root: THREE.Group;
  hullG: THREE.Group;
  turretG: THREE.Group;
  gunG: THREE.Group;
  recoilG: THREE.Group;
}

type TransformNumbers = [
  x?: number,
  y?: number,
  z?: number,
  rx?: number,
  ry?: number,
  rz?: number,
  scale?: GeometryScale,
];
type EraPlacement = (
  x: number,
  y: number,
  z: number,
  rx?: number,
  ry?: number,
  rz?: number,
  sx?: number,
  sy?: number,
  sz?: number,
) => void;

interface GeometryAddPort {
  readonly q?: boolean;
  add(bucket: string, geometry: THREE.BufferGeometry, ...transform: TransformNumbers): void;
}

interface GunBuilderPort extends GeometryAddPort {
  muzzleZ: number;
}

interface CupolaBuilderPort extends GeometryAddPort {
  addCupola(bucket: string, geometry: THREE.BufferGeometry, ...transform: TransformNumbers): void;
}

interface ModuleVisualBuilderPort extends GeometryAddPort {
  addModuleVisual(
    module: string,
    bucket: string,
    geometry: THREE.BufferGeometry,
    ...transform: TransformNumbers
  ): void;
}

interface EquipmentBuilderPort extends GeometryAddPort {
  addEquipment(bucket: string, geometry: THREE.BufferGeometry, ...transform: TransformNumbers): void;
}

function isGeometryAddPort(value: object): value is GeometryAddPort {
  return 'add' in value && typeof value.add === 'function';
}

function requireGeometryAddPort(value: object): GeometryAddPort {
  if (!isGeometryAddPort(value)) {
    throw new TypeError('Procedural detail requires a geometry add port');
  }
  return value;
}

function isCupolaBuilderPort(value: object): value is CupolaBuilderPort {
  return isGeometryAddPort(value)
    && 'addCupola' in value && typeof value.addCupola === 'function';
}

function requireCupolaBuilderPort(value: object): CupolaBuilderPort {
  if (!isCupolaBuilderPort(value)) {
    throw new TypeError('Cupola detail requires an authored cupola port');
  }
  return value;
}

function isModuleVisualBuilderPort(value: object): value is ModuleVisualBuilderPort {
  return isGeometryAddPort(value)
    && 'addModuleVisual' in value && typeof value.addModuleVisual === 'function';
}

function requireModuleVisualBuilderPort(value: object): ModuleVisualBuilderPort {
  if (!isModuleVisualBuilderPort(value)) {
    throw new TypeError('Module detail requires a module-visual port');
  }
  return value;
}

function isEquipmentBuilderPort(value: object): value is EquipmentBuilderPort {
  return isGeometryAddPort(value)
    && 'addEquipment' in value && typeof value.addEquipment === 'function';
}

function requireEquipmentBuilderPort(value: object): EquipmentBuilderPort {
  if (!isEquipmentBuilderPort(value)) {
    throw new TypeError('Stowage detail requires an equipment port');
  }
  return value;
}

function isRng(value: RuntimeValue): value is Rng {
  return typeof value === 'function';
}

function requireRng(value: RuntimeValue): Rng {
  if (!isRng(value)) throw new TypeError('Procedural detail requires a seeded RNG');
  return value;
}

function isGunBuildConfig(value: object): value is GunBuildConfig {
  return 'len' in value && typeof value.len === 'number'
    && 'r' in value && typeof value.r === 'number';
}

/** Profile-declared radii of the added mouth (owner 2026-09-23, M60A2 bore follow-up): the
 * near-black disc is `innerRadiusM` (the true bore), the gunmetal ring runs to `outerRadiusM`. */
interface DeclaredMuzzleMouth {
  readonly outerRadiusM: number;
  readonly innerRadiusM: number;
}

export interface TankBuilderPort extends GeometryAddPort, GunBuilderPort, CupolaBuilderPort,
  ModuleVisualBuilderPort, EquipmentBuilderPort {
  readonly spec: FactoryTankSpec;
  readonly mats: TankMaterials;
  readonly rng: Rng;
  readonly q: boolean;
  readonly geometryReceipt: boolean;
  readonly batchStatic: boolean;
  readonly hullG: THREE.Group;
  readonly turretG: THREE.Group;
  readonly gunG: THREE.Group;
  readonly recoilG: THREE.Group;
  readonly disposables: DisposableVehicleResource[];
  gear: RunningGearUnit | null;
  /** Opt in only when the profile builds a real annulus, inner wall and recessed backstop. */
  physicalMuzzleBore?: PhysicalMuzzleBore;
  /** Owner 2026-09-23 (M60A2 bore follow-up): the added hole's true radii for a mouth whose
   * terminal face is a thick collar far wider than the bore. The fleet law sizes a mouth from
   * the tip face (0.94 R) or the spec's nominal barrel radius; a 152 mm stub launcher inside a
   * .158 collar read either half its face dark or the donor 105 mm tube's 118 mm hole. The
   * declaration still draws only the added ring + disc (never a carve), is clamped inside the
   * measured face, and cannot be combined with a physical bore. */
  muzzleMouth?: DeclaredMuzzleMouth;
  /** 2026-10-17 (VEHICLES, TANK-OPT W-5): the recoil-frame height of a single centred tube that is authored off the
   * gun's local axis (the T-80 line seats its 125 mm tube 54 mm below it). The fire anchor (rig_muzzle) sits on that
   * axis, so the flash and the round leave the bore, and the measured mouth seats from it. */
  muzzleAxisY?: number;
  /** Measured permanent armor that extends the profile's primary shell. */
  additionalShadowSources?: {
    hull?: readonly ('hullExternalArmor' | 'hullHatch' | 'hullCupola')[];
    turret?: readonly ('turretExternalArmor' | 'turretHatch' | 'turretCupola')[];
  };
  muzzleZ: number;
  topY: number;
  fixedMount: boolean;
  postAssemble: ((rig: TankRig) => void) | null;
  /**
   * Steps that run after postAssemble, in the order they were added (round 5, 2026-10-08): equipment laid against the
   * finished armour (a camouflage suit, ghillieSuit.ts) adds itself here, so no profile's own postAssemble chain is
   * wrapped or replaced, and it always runs after them. 2026-10-16: they run after the core build, in slices of their
   * own (a step may return its work as checkpoints), each against the vehicle as the assembly left it
   * (runDeferredAssembly).
   */
  readonly afterAssemble: Array<(rig: TankRig) => void | Generator<void, void, void>>;
  addMudguard(
    label: string,
    bucket: string,
    geometry: THREE.BufferGeometry,
    ...transform: TransformNumbers
  ): void;
  /** addMudguard, then hung from the first permanent hull stock above its top edge once the profile is done
   * (mudguardHangers.ts): for a flap or skirt whose builder leaves air between it and its fender or overhang. */
  hangMudguard(
    label: string,
    bucket: string,
    geometry: THREE.BufferGeometry,
    ...transform: TransformNumbers
  ): void;
  /** Authors a fitting (every part `build` adds to a bucket, and every object it adds to a rig group) that is seated on
   * its rig group's other stock once the profile is done (fittingSnap.ts): when it floats up to reachM (default
   * 0.04 m) off it, it moves along that shortest gap (mode 'down': straight down onto the stock under it), and onMove
   * hears the move (for receipts that carry the fitting's positions). */
  snapGroup(label: string, build: () => void, options?: SnapGroupOptions): void;
  addHatch(bucket: string, geometry: THREE.BufferGeometry, ...transform: TransformNumbers): void;
  addExternalArmor(bucket: string, geometry: THREE.BufferGeometry, ...transform: TransformNumbers): void;
  clear(...names: Array<string | string[]>): void;
  clearDecals(...parents: Array<string | string[]>): void;
  scaleAllBuckets(x?: number, y?: number, z?: number): void;
  scaleDecals(scale: number): void;
  extendHullLength(factor: number): void;
  scaleBuckets(names: string | string[], x?: number, y?: number, z?: number): void;
  offsetBuckets(names: string | string[], x?: number, y?: number, z?: number): void;
  forEachBucketPart(
    names: string | string[],
    visitor: (geometry: THREE.BufferGeometry, box: THREE.Box3 | null, bucket: string) => void,
  ): void;
  addGunExtra(geometry: THREE.BufferGeometry, x?: number, y?: number, z?: number): void;
  addGunExtraDark(geometry: THREE.BufferGeometry, x?: number, y?: number, z?: number): void;
  decal(
    parent: VehicleOwner,
    kind: string,
    text: string | null,
    size: number,
    position: [number, number, number],
    rotY?: number,
    rotX?: number,
    rotZ?: number,
  ): void;
  eraCluster(plateName: string, fill: (put: EraPlacement) => void, turretLocal?: boolean): void;
  visualEraCluster(name: string, owner: VehicleOwner, fill: () => void): void;
  destructibleCluster(plateName: string, fill: () => void): void;
  /**
   * Release 227, round 7 (the critic's UAPL-R5C-4: with ERA spent and the field suit on, "the nets laid over the new ERA
   * keep their height and float in the air over the empty bays"): the authored ERA cluster a merged mesh's vertex belongs
   * to (null for permanent stock), and a drape bound to a cluster: when its plate is spent the listed vertices of a
   * suit's mesh move to their spent positions (the cloth falls onto what stays), and back when the ERA is reset.
   */
  eraClusterAt(position: THREE.BufferAttribute | THREE.InterleavedBufferAttribute, vertex: number): string | null;
  bindEraDrape(plateName: string, position: THREE.BufferAttribute | THREE.InterleavedBufferAttribute,
    indices: ArrayLike<number>, spent: ArrayLike<number>): void;
}

interface RunningGearBuilderPort {
  readonly mats: TankMaterials;
  readonly hullG: THREE.Group;
  readonly q?: boolean;
  readonly spec?: FactoryTankSpec;
  readonly geometryReceipt?: boolean;
  readonly batchStatic?: boolean;
  readonly disposables?: DisposableVehicleResource[];
  gear?: RunningGearUnit | null;
  add(bucket: string, geometry: THREE.BufferGeometry, ...transform: TransformNumbers): void;
}

function isRunningGearBuilderPort(value: object): value is RunningGearBuilderPort {
  return 'mats' in value && 'hullG' in value && 'add' in value
    && typeof value.add === 'function';
}

function isRunningGearConfig(value: object): value is RunningGearConfig {
  return 'wheelR' in value && 'wheelW' in value && 'wheelZs' in value
    && 'xc' in value && 'sprocket' in value && 'idler' in value
    && 'trackW' in value && 'topY' in value;
}

/** Linear luminance of a material's base colour (0 for unpainted/mapped materials without a colour). */
export /** Fixed-colour gear roles (tire rubber, wheel insets, track steel) are recoloured by the
 * appearance normaliser after the build. A mesh in one of those roles must therefore never share
 * a paint material with a painted part: the 2026-09-14 "grey wheels" regression came from the
 * wheel insets borrowing the shared wheel paint, which the normaliser then set to tire rubber for
 * the whole fleet. Materials already tagged with the role (mats.rubber for wheelInset/wheelTire)
 * pass through; anything else is cloned for that mesh alone. */
const FIXED_GEAR_ROLE_MATERIAL_ROLE: Readonly<Record<string, string>> = Object.freeze({
  wheelInset: 'tireRubber', wheelTire: 'tireRubber', tireRubber: 'tireRubber',
  trackPad: 'trackPad', trackSteel: 'trackSteel', trackHardware: 'trackSteel', gearShadow: 'gearShadow',
});
/**
 * Art fixes 230 (owner 2026-10-21: "rubber all over the place, including for flaps, mudguards, and tyres, need proper
 * textures"): the rubber's detail maps (materials.ts, rubberSurface.ts) read in metres. Every single-material mesh drawn
 * in that rubber, the merged hull rubber (flaps, mudguards, mats, skirts) and the tyres alike, is box-projected on its
 * own geometry at RUBBER_UV_REPEATS_PER_M, so a 2 m bow mat and a 0.2 m flap show the same grain; their parts' UVs ran
 * 0..1 per face. Geometry-local, so a tyre's grain turns with its wheel.
 */
function applyRubberSurfaceUVs(root: THREE.Object3D): void {
  const done = new Set<THREE.BufferGeometry>();
  root.traverse((object) => {
    const mesh = object as THREE.Mesh;
    if (!mesh.isMesh || Array.isArray(mesh.material) || !mesh.material?.userData?.rubberSurface) return;
    const geometry = mesh.geometry;
    if (!geometry?.getAttribute('position') || done.has(geometry)) return;
    done.add(geometry);
    faceBoxUV(geometry, RUBBER_UV_REPEATS_PER_M);
  });
}

/**
 * 262 (Main's ruling, 2026-10-28): the rubber the hull wears — skirts, flaps, mudguards, mats — draws in its own
 * material (role hullRubber), so the scoped armour paint takes it by where it sits (materials.ts armorPaintMode) while
 * the tyres stay bare. One clone per source rubber, after the appearance normaliser set its finish, so it reads as the
 * tyres do; every static rubber draw off the running gear moves together, so the draws that merged still merge.
 */
function separateHullRubber(root: THREE.Object3D, disposables: Array<{ dispose(): void }>): void {
  const clones = new Map<THREE.Material, THREE.Material>();
  root.traverse((object) => {
    if (!isVehicleMesh(object) || Array.isArray(object.material)) return;
    const material = object.material;
    if (material?.userData?.appearanceRole !== 'tireRubber') return;
    for (let owner: THREE.Object3D | null = object; owner; owner = owner.parent) {
      if (owner.userData?.runningGear || /^gear/.test(owner.name || '')) return;
    }
    let clone = clones.get(material);
    if (!clone) {
      clone = cloneVehicleMaterial(material);
      clone.name = 'cot:hull-rubber';
      clone.userData = { ...(material.userData || {}), appearanceRole: 'hullRubber' };
      disposables.push(clone);
      clones.set(material, clone);
    }
    object.material = clone;
  });
}

/**
 * (263) Every painted draw of a battle build carries the armour paint's panel attribute from its birth, zeros (the
 * per-point score), so the draws a far LOD merges keep one vertex layout whenever the overlay bakes the panels into it
 * (game/armorPaintPanels.ts), and byte-identical sharing compares builds that all carry it.
 */
function seedArmorPaintPanels(root: THREE.Object3D): void {
  root.traverse((object) => {
    if (!isVehicleMesh(object) || isVehicleInstancedMesh(object) || isVehicleBatchedMesh(object)) return;
    const material = object.material, geometry = object.geometry, position = geometry?.getAttribute('position');
    if (Array.isArray(material) || !material || !position || geometry.getAttribute(ARMOR_PAINT_ZONE_ATTRIBUTE)) return;
    if (armorPaintMode(material) < 1) return;
    geometry.setAttribute(ARMOR_PAINT_ZONE_ATTRIBUTE, new THREE.BufferAttribute(new Int16Array(position.count), 1, false));
  });
}

/** (pipelines-292) The dark steel's draws share one program and drew through six vertex layouts, a GPU pipeline each: some
 * have no UVs (their roughness map reads its corner), and the running gear's steel, which the armour paint leaves alone,
 * no panel stream. Zeros say the same as a missing stream. (A steel the panels bake gets its own from the bake.) */
function alignGunmetalStreams(root: THREE.Object3D): void {
  root.traverse((object) => {
    if (!isVehicleMesh(object) || isVehicleBatchedMesh(object)) return;
    const material = object.material, geometry = object.geometry, position = geometry?.getAttribute('position');
    if (Array.isArray(material) || material?.name !== 'cot:gunmetal' || !position) return;
    if (!geometry.getAttribute('uv')) geometry.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(position.count * 2), 2));
    if (armorPaintMode(material) < 1 && !geometry.getAttribute(ARMOR_PAINT_ZONE_ATTRIBUTE)) {
      geometry.setAttribute(ARMOR_PAINT_ZONE_ATTRIBUTE, new THREE.BufferAttribute(new Int16Array(position.count), 1, false));
    }
  });
}

function isolatedGearMaterial<M extends THREE.Material>(
  material: M, appearanceRole: string | undefined, disposables: Array<{ dispose(): void }>,
): M {
  const wanted = appearanceRole ? FIXED_GEAR_ROLE_MATERIAL_ROLE[appearanceRole] : undefined;
  if (!wanted) return material;
  const tagged = (material.userData as { appearanceRole?: unknown } | undefined)?.appearanceRole;
  if (tagged === wanted) return material;
  // 2026-10-04: in its source's cascade registration (materials.ts cloneVehicleMaterial) — a plain clone kept the
  // source's cascade hook without the defines that hook needs, and lit with every cascade's sun at once.
  const clone = cloneVehicleMaterial(material);
  clone.userData = { ...(material.userData || {}), appearanceRole: wanted, isolatedFrom: material.name };
  // A fixed rubber/steel role cloned from wheel paint uses the ordinary gear
  // lighting path: cloneVehicleMaterial keeps the source's COT_* switches, so drop the wheel paint's floor.
  if ('defines' in clone && clone.defines) {
    delete (clone.defines as Record<string, unknown>).COT_WHEEL_PAINT_READABILITY;
  }
  disposables.push(clone);
  return clone;
}
/** Wheel insets (hub wells, bolt heads, lightening holes) are always tire-rubber dark: the dish
 * paint carries the wheel-paint floor, so the insets read against it in every scheme. */
function wheelInsetMaterialFor(
  _dishMaterial: THREE.Material,
  mats: { rubber: THREE.Material; rubberCavity?: THREE.Material; wheels: THREE.Material },
): THREE.Material {
  // fleet lane 2026-10-08: the rubber with a cavity's light (materials.ts COT_GEAR_CAVITY) where the set has it
  return mats.rubberCavity ?? mats.rubber;
}

function buildRunningGearPublic(builder: object, options: object): RunningGearUnit {
  if (!isRunningGearBuilderPort(builder) || !isRunningGearConfig(options)) {
    throw new TypeError('Invalid procedural running-gear contract');
  }
  return buildRunningGear(builder, options);
}

/** What a stepped build yields: nothing at a checkpoint, or work it waits on off the main thread (stage 2b), which a
 *  driver that passed a planner awaits before the next step. */
export type TankBuildStep = void | PromiseLike<unknown>;
/** Stage 2b pass 1 (UI-LOCKDOWN E): the decoration's plan made elsewhere (the decor worker: vehiclePassClient.ts),
 *  null when the tank takes no decoration; a throw or a rejection falls back to the in-line pass. */
export type DecorPlanner = (args: DecorationAttachmentArgs) => DecorPlan | null | PromiseLike<DecorPlan | null>;

export interface TankFactoryOptions {
  camoSeed?: number;
  camoPattern?: string | null;
  quality?: 'high' | 'ai' | 'low' | 'preview';
  geometryQuality?: 'high' | 'low';
  materialMode?: 'rendered' | 'geometry-only';
  proceduralOnly?: boolean;
  geometryReceipt?: boolean;
  /** Seat the insignia and designation with the live surface solver (finalizeVehicleMarkingSeats) instead of the
   * generated seats (vehicleMarkingSeats.generated.ts). Only tools/gen-vehicle-marking-seats.mjs passes it (update and
   * --check, the seats' drift guard); every other build, receipt builds included, applies the generated seats as the
   * game does (2026-10-05: leo2a6_ua's receipt builds ran the solver for 167-325 s). A vehicle without generated seats
   * falls back to the solver either way. The solver sees the suit or field net (assemblyInCore). */
  solveMarkingSeats?: boolean;
  /** Default-on anatomy metadata; static wreck baking discards this receipt. */
  eraVisualBindingReceipt?: boolean;
  /** 279: the end-of-build slab settle (slabDiagonalSettle.ts), default on; off only as its receipts' control. */
  slabDiagonalSettle?: boolean;
  /** 279 (era-seat): eraBindingFrame's planted control only: rig_turret squashed by `turretScale` before the ERA binding
   *  fits, and with `rigFrame` the binding's faces left in the rig's unscaled frame (the binding before 279). */
  eraBindingPlant?: { turretScale: readonly [number, number, number]; rigFrame?: boolean };
  /** 279 (era-seat): receipts only: false builds the 278 path, no cassette classified or seated (eraCassetteSeatFleet). */
  eraCassetteSeat?: boolean;
  /** A stepped build's decoration plans here (a driver that awaits the yielded waits passes it); createTank and the
   *  Node tools plan in-line. */
  decorPlanner?: DecorPlanner;
  batchStatic?: boolean;
  deferStaticBatch?: boolean;
  battleDetailLod?: boolean;
  staticPreview?: boolean;
  decor?: boolean;
  /** P21 static draw merges on batchStatic builds (staticDrawMerge.ts): contiguous
   * same-material runs per articulation owner. 'identity' (the default) folds only
   * parts at their owner's frame, so every vertex byte is unchanged; 'translations'
   * also bakes pure translations (more draws saved, but float rounding of the baked
   * positions moved up to 1,615 px in the P21 captures); 'off' keeps the separate
   * draws (A/B receipts and probes). */
  staticDrawMerge?: 'off' | 'identity' | 'translations' | 'dual';
  /** Build the deferred assembly (TankBuilderPort.afterAssemble: a suit or field net) inside the core, where it ran
   * before 2026-10-16, instead of in its own slices after the core checkpoint. Only the parity receipts pass it
   * (tools/deferred-assembly-parity.mjs, tankFactoryDeferredAssembly.selftest.mjs): both builds must be identical.
   * A solveMarkingSeats build always builds it in the core: the marking solver measures the finished vehicle. */
  assemblyInCore?: boolean;
  /** FSP-06 material-role census (tools/material-roles-audit.mjs): observes every authored part with the
   * bucket it merges into, before the merge erases part identity. Diagnostic only; builds are byte-identical
   * when absent. */
  partCensus?: ((bucket: string, part: THREE.BufferGeometry, source: 'add' | 'mudguard' | 'moduleVisual') => void) | null;
  /** Every live part once the build is done (after size scaling and bucket clears, just before merging), in its
   * bucket's frame: offline censuses that must see the vehicle as shipped (tools/hull-contact-census-lib.mjs). */
  finalPartCensus?: ((bucket: string, part: THREE.BufferGeometry) => void) | null;
  /** 279: the turret seat's foot fit for this build instead of the id's own (turretSeatRace.ts TURRET_FOOT_FIT): probes
   *  that measure another fit only. */
  turretFootFit?: TurretFootFit | null;
}

interface TankEngineContext {
  anisotropy?: number;
  setupShadowMaterial?: <T extends THREE.Material>(
    material: T,
    extraHook?: typeof vehicleAmbientFloorHook,
  ) => T;
  releaseShadowMaterial?: (material: THREE.Material) => boolean;
}

export function normalizeTankEngineContext(value: RuntimeValue): TankEngineContext | null | undefined {
  if (value == null) return value;
  if (typeof value !== 'object') throw new TypeError('Tank engine context must be an object');
  const context = value as Partial<TankEngineContext>;
  if (context.anisotropy !== undefined && typeof context.anisotropy !== 'number') {
    throw new TypeError('Tank engine anisotropy must be numeric');
  }
  if (context.setupShadowMaterial !== undefined
      && typeof context.setupShadowMaterial !== 'function') {
    throw new TypeError('Tank shadow setup must be callable');
  }
  if (context.releaseShadowMaterial !== undefined
      && typeof context.releaseShadowMaterial !== 'function') {
    throw new TypeError('Tank shadow release must be callable');
  }
  return value as TankEngineContext;
}

interface PresentationAnchor {
  xM: number;
  zM: number;
}

export interface TankVisual {
  root: THREE.Group;
  specId: string;
  dims: { lengthM: number; widthM: number; heightM: number };
  boundingRadiusM: number;
  /** Stable chassis datum used by live garage/gallery placement. */
  presentationAnchor: Readonly<PresentationAnchor>;
  /** Opaque rendered-mass datum used only to frame exported technical assets. */
  assetPresentationAnchor: Readonly<PresentationAnchor>;
  contactGeom: TankContactGeometry | null;
  presentationFloorYM: number;
  presentationTrackFloorYM: number | null;
  seatOnFloor(floorYM?: number): number;
  seatRunningGearOnFloor(floorYM?: number): number;
  rootPositionForPresentationPoint(
    xM: number,
    zM: number,
    yawRad: number,
    out: THREE.Vector3,
  ): THREE.Vector3;
  centerOnPresentationPoint(xM?: number, zM?: number): THREE.Vector3;
  presentationAnchorWorld(out: THREE.Vector3): THREE.Vector3;
  prepareForSimulation(): TankContactGeometry | null;
  syncFromState(
    state: RuntimeValue,
    dt?: number,
    viewDistM?: number,
    presentationState?: RuntimeValue,
    detailVisible?: boolean,
  ): void;
  gunMuzzleWorld(out: THREE.Vector3, muzzleIndex?: number, guided?: boolean): THREE.Vector3;
  gunDirWorld(out: THREE.Vector3, muzzleIndex?: number, launcher?: boolean): THREE.Vector3;
  /** (276) The running gear's track hitbox as built, for the anatomy generator (tools/combat-rig-measure.mjs): the
   *  calibration carries it and finalizeCombatAnatomy attaches the prisms; the build itself writes no combat data. */
  readonly trackHitbox: readonly TrackHitboxReceipt[] | null;
  /** (276) How many launcher tubes the build draws a mouth for (the generator measures each). */
  readonly launcherTipCount: number;
  gunPivotWorld(out: THREE.Vector3): THREE.Vector3;
  turretTopWorld(out: THREE.Vector3): THREE.Vector3;
  recoilKick(ageS?: number, impulseScale?: number, muzzleIndex?: number, guided?: boolean): number | null;
  setGroundSampler(sampler?: RuntimeValue): void;
  hitFlinch(nx: number, nz: number, magnitude: number, stateYaw?: number): void;
  applyEquipmentDamage(event: EquipmentDamageEvent): boolean;
  setTrackState(module: 'trackL' | 'trackR', broken: boolean): void;
  setWeaponModuleState(module: string, state: ModuleStateName): void;
  stripEra(plateName: string): boolean;
  resetEra(): boolean;
  /** `lateCause` (2026-11-02 audit F10): the kill's cause arriving after this wreck was laid (a network peer's event
   *  after its row's flag): a pop then upgrades a young plain wreck to the cook-off (wreckLifecycle.ts). Any other
   *  repeat on a wreck does nothing. */
  setDestroyed(options?: { pop?: boolean; ageS?: number; lateCause?: boolean }): void;
  /** (2026-11-02 audit F10) The wreck as its one declared state (wreckLifecycle.ts): intact, plain, cook-off, disposed. */
  wreckState(): TankWreckState;
  /** (2026-11-02 audit F10) This visual's life: bumped by every reset and its disposal, so a beat deferred for one life
   *  (an FX timer's wreck, fx/effects.ts) never lands on the next. */
  wreckLife(): number;
  /**
   * The wreck's turret body pose for this frame (physics lane): the turret frame's world pose [x, y, z, qx, qy, qz, qw]
   * the simulation owns (sim/wreckTurrets.ts), interpolated by the caller; null when none is offered this frame.
   */
  setWreckTurretPose(pose: ArrayLike<number> | null): void;
  /** A host will send this wreck's turret pose: hold the turret on its seat until it does, never simulate it here.
   *  Before the kill it holds for the next wreck (resetDestroyed clears it). */
  awaitWreckTurretPose(): void;
  /** (2026-11-02 audit F10) The wreck turret's frame pose [x, y, z, qx, qy, qz, qw] as its authority last had it placed,
   *  into `out`; false when no authority holds the turret (the killcam re-wrecks a restaged victim there). */
  wreckTurretHeldPose(out: Float64Array): boolean;
  /** (round 2 U32) Whether an authority poses this wreck's turret (awaited, placed, or carried on from its last pose):
   *  a fresh kill's awaited host pose counts before any placement (the killcam's receipt declares it again). */
  wreckTurretAuthority(): boolean;
  isDestroyed(): boolean;
  prewarmBurn(): THREE.Object3D[];
  /**
   * The scoped armour paint's handles (262, game/armorAimOverlay.ts): the burn hook's uniforms (materials.ts uAp*: the
   * paint rides the hook prewarmBurn installs) and the hull's and the turret's rig groups (their frames). Null when the
   * visual draws nothing.
   */
  armorPaint(): {
    uniforms: ReturnType<typeof makeBurnUniforms>; hull: THREE.Object3D; turret: THREE.Object3D | null; gun: THREE.Object3D | null;
  } | null;
  /** Take the disarmed burn hooks prewarmBurn put on an intact visual off again (the Garage adopting its battle hero). */
  releaseBurnHooks(): void;
  getWreckFallbackMaterial(): THREE.Material;
  stageBattleDetailsForWarm(): () => void;
  /** The turret ring as built, hull frame (turretRingWell.ts): what a wreck's ring plate and a hulk's well are sized
   *  from. Measured once while the turret is seated; null on a turretless hull. */
  turretRingSeat(): TurretRingSeat | null;
  resetDestroyed(): void;
  resetForGaragePresentation(): void;
  /** (perf-255) Build the far LOD now (a battle visual streamer's budgeted slice) instead of the first frame the vehicle
   * stands that far; false when it has none or has built it. */
  prepareFarLod?(): boolean;
  /** (pipelines-292) Build the whole near hull draw now, on a vehicle that takes one, and show it beside its parts until
   * the next sync, for the loading's program and draw warms (nearHullDraw.ts prepare); false when it takes none. */
  prepareNearHull?(): boolean;
  setVisible(visible: boolean): void;
  dispose(): void;
}

interface MudguardPart {
  label: string;
  bucket: string;
  part: THREE.BufferGeometry;
}

interface HullSupportPart {
  bucket: string;
  part: THREE.BufferGeometry;
  box: THREE.Box3;
}

interface EraPlacementRecord {
  x: number;
  y: number;
  z: number;
  rx: number;
  ry: number;
  rz: number;
  sx?: number;
  sy?: number;
  sz?: number;
  turretLocal: boolean;
  _mesh?: THREE.InstancedMesh<THREE.BufferGeometry, THREE.Material>;
  _index: number;
}

interface EraClusterRange {
  start: number;
  end: number;
}

interface DestructibleGeometryRange {
  position: THREE.BufferAttribute | THREE.InterleavedBufferAttribute;
  start: number;
  count: number;
  original: ReturnType<(THREE.BufferAttribute | THREE.InterleavedBufferAttribute)['array']['slice']>;
}

/** Release 227, round 7: a suit's vertices that fall onto the permanent stock when their cluster is spent. */
interface DestructibleDrape {
  position: THREE.BufferAttribute | THREE.InterleavedBufferAttribute;
  indices: Uint32Array;
  original: Float32Array;
  spent: Float32Array;
}

interface DestructibleCluster {
  ranges: DestructibleGeometryRange[];
  spent: boolean;
  drapes?: DestructibleDrape[];
}

interface VisualEraCluster {
  name: string;
  owner: VehicleOwner;
}

interface VisualEraReceipt {
  owner: VehicleOwner;
  count: number;
}

interface VisualEraPart {
  sector: string;
  owner: VehicleOwner;
  part: THREE.BufferGeometry;
}

interface EraVisualBindingReceipt {
  owner: VehicleOwner;
  visualSectors: Set<string>;
  partCount: number;
  maximumSeatDistanceM: number;
  automaticPartCount: number;
}

interface AuthoredRange {
  plateName: string;
  start: number;
  count: number;
}

type RigGroupKey = 'hullG' | 'turretG' | 'recoilG' | 'gunG' | 'barrel0G' | 'barrel1G';
type TankMaterialKey = 'hull' | 'rubber' | 'detail' | 'dark' | 'wood' | 'bark' | 'canvasCloth' | 'canvasPale'
  | 'glass' | 'barrel' | 'spareTrack' | 'spareLink' | 'shadow' | 'wheels' | 'weaponSteel';
type BucketDefinition = readonly [RigGroupKey, TankMaterialKey];
type OriginalMaterialRecord = [VehicleMesh, THREE.Material | THREE.Material[], boolean];

function requireTankPoseState(value: RuntimeValue): TankPoseState {
  if (!value || typeof value !== 'object') throw new TypeError('Tank visual requires a pose state');
  const state = value as Partial<TankPoseState>;
  if (!state.pos || typeof state.yaw !== 'number' || typeof state.visualPitch !== 'number'
      || typeof state.visualRoll !== 'number' || typeof state.yawRate !== 'number'
      || typeof state.speed !== 'number' || typeof state.turretYaw !== 'number'
      || typeof state.gunPitch !== 'number' || !state.trackScroll) {
    throw new TypeError('Tank visual received an incomplete pose state');
  }
  return state as TankPoseState;
}

export interface StaticDetailRecord {
  object: THREE.Object3D;
  baseVisible: boolean;
}

export interface BattleDetailGroup {
  parent: THREE.Object3D;
  group: THREE.Group;
}

interface LodMidLevel {
  object: THREE.Object3D;
  distance: number;
  hysteresis?: number;
}

function isVehicleGroup(object: THREE.Object3D): object is THREE.Group {
  return 'isGroup' in object && object.isGroup === true;
}

export function isVehicleMaterial(resource: DisposableVehicleResource): resource is THREE.Material {
  return resource instanceof THREE.Material;
}

const PROFILED_BUILDER_IDS = new Set<string>();

// PERF (120 Hz): track-link placement and suspension conformance are close-
// range detail. Keep the player/near combat at render rate, then update from
// elapsed time instead of "every N frames" so a 120 Hz display does not run
// distant gear twice as often as a 60 Hz display. The accumulated dt keeps
// absolute track scroll exact; only the sub-pixel presentation cadence falls.
const GEAR_FULL_RATE_M = 110;
const GEAR_MID_RATE_M = 220;
const GEAR_MID_INTERVAL_S = 1 / 30;
const GEAR_FAR_INTERVAL_S = 1 / 15;

// ---- module-scope scratch (no per-frame allocation) ------------------------
const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _v = new THREE.Vector3();
const _s = new THREE.Vector3();
const _X = new THREE.Vector3(1, 0, 0);
// Gun-stabilizer solve: convert the canonical authority-owned bore direction
// into the final visibility-amplified rendered hull frame. Dedicated scratch
// keeps the per-tank render loop allocation-free.
const _stabilizedDir = new THREE.Vector3();
const _stabilizedQ = new THREE.Quaternion();
const _stabilizedEuler = new THREE.Euler(0, 0, 0, 'YXZ');

// ---------------------------------------------------------------------------
// Geometry helpers
// ---------------------------------------------------------------------------


// Mobile battle bots inherit a number of profile-authored fittings that are
// intentionally separate meshes on hero vehicles (garage inspection and
// close killcams can frame them at arm's length). Those tiny boxes/rings are
// static direct children of an articulation rig, often sharing one material,
// and issuing them separately is substantially more expensive than their
// geometry on phone CPUs. Batch only anonymous, metadata-free leaf meshes:
// named combat/gear parts, animated running gear, ERA, decals, LOD children,
// procedural shadow proxies, and every player mesh remain untouched. Desktop
// battle bots may opt into the same articulation-local batching without using
// the mobile geometry tier.
//
// A few NAMED subassemblies are also authoring-only splits: they never move,
// receive damage, or participate in module state independently. Baking
// same-material siblings under their existing articulation parent is exact.
// Running end wheels, live track bands, ERA, armor and gameplay-query parts
// deliberately stay outside this allowlist.
const BATTLE_STATIC_BATCH_NAME = /^(?:crowsBarrelShadowRun|gearAirShadowBacker|gear_(?:endWheelDress_(?:dark|detail|hull)|wheelBayAO|wrapPads[LR])|muzzleBoreShadowFallback(?:Rim|Annulus|Throat).*|vehicleMarking_.*)$/;

type BatchableStaticMesh = VehicleMesh & { material: THREE.Material };

function isBatchableStaticMesh(object: THREE.Object3D): object is BatchableStaticMesh {
  if (!isVehicleMesh(object) || isVehicleInstancedMesh(object)) return false;
  const exactStaticNamed = BATTLE_STATIC_BATCH_NAME.test(object.name || '');
  if ((!exactStaticNamed && object.name) || object.children.length || !object.visible) return false;
  if (Array.isArray(object.material)) return false;
  if (!exactStaticNamed && Object.keys(object.userData || {}).length) return false;
  if (Object.keys(object.morphTargetDictionary || {}).length) return false;
  if (Object.keys(object.geometry?.morphAttributes || {}).length) return false;
  const geometry = object.geometry;
  return !!geometry && geometry.drawRange.start === 0
    && (!Number.isFinite(geometry.drawRange.count) || geometry.drawRange.count === Infinity);
}

function staticBatchKey(mesh: BatchableStaticMesh): string {
  const geometry = mesh.geometry;
  const attributes = Object.entries(
    geometry.attributes as Record<
      string,
      THREE.BufferAttribute | THREE.InterleavedBufferAttribute
    >,
  )
    .map(([name, attribute]) => (
      `${name}:${attribute.itemSize}:${attribute.normalized ? 1 : 0}`
    ))
    .sort()
    .join(',');
  return [
    mesh.material?.uuid || '',
    attributes,
    geometry.index ? 1 : 0,
    mesh.castShadow ? 1 : 0,
    mesh.receiveShadow ? 1 : 0,
    mesh.renderOrder,
    mesh.layers.mask,
    mesh.frustumCulled ? 1 : 0,
  ].join('|');
}

/** A rig child, or (235) the one part a baked turret squash would shear, alone in its section group (turretRigScale.ts):
 *  it batches with its rig as it did when the rig carried the squash. */
function staticBatchCandidate(child: THREE.Object3D): THREE.Object3D {
  return child.userData.turretSection && child.children.length === 1 ? child.children[0] : child;
}

function collectStaticBatchGroups(parent: THREE.Object3D): Map<string, BatchableStaticMesh[]> {
  const groups = new Map<string, BatchableStaticMesh[]>();
  for (const child of parent.children) {
    const object = staticBatchCandidate(child);
    if (!isBatchableStaticMesh(object)) continue;
    const key = staticBatchKey(object);
    const group = groups.get(key) || [];
    group.push(object);
    groups.set(key, group);
  }
  return groups;
}

function createStaticBatch(
  parent: THREE.Object3D,
  group: BatchableStaticMesh[],
  batchIndex: number,
  disposables: DisposableVehicleResource[],
): VehicleMesh | null {
  // 235: under a baked turret squash (turretRigScale.ts) the batch keeps the squash frame its identity sources sat at
  const section = turretSectionScaleOf(parent);
  const unsquash = section ? new THREE.Matrix4().makeScale(1 / section[0], 1 / section[1], 1 / section[2]) : null;
  const geometries = group.map((mesh) => {
    mesh.updateMatrix();
    // a section group's part keeps the frame it had under the squashed rig (its section is the squash)
    const local = !unsquash || mesh.parent !== parent ? mesh.matrix
      : isTurretSectionFrame(parent, mesh.matrix) ? _identity4 : new THREE.Matrix4().multiplyMatrices(unsquash, mesh.matrix);
    return mesh.geometry.clone().applyMatrix4(local);
  });
  // Preserve indexed geometry instead of expanding every triangle to
  // non-indexed vertices through mergeAll().
  const merged = mergeGeometries(geometries, false);
  for (const geometry of geometries) geometry.dispose();
  if (!merged) return null;
  disposables.push(merged);
  const source = group[0];
  const batch = new THREE.Mesh(merged, source.material);
  batch.name = `mobileStaticBatch_${batchIndex}`;
  if (section) batch.scale.set(section[0], section[1], section[2]);
  batch.userData.mobileStaticBatch = true;
  batch.castShadow = source.castShadow;
  batch.receiveShadow = source.receiveShadow;
  batch.renderOrder = source.renderOrder;
  batch.layers.mask = source.layers.mask;
  batch.frustumCulled = source.frustumCulled;
  return batch;
}

function replaceStaticBatchSources(
  parent: THREE.Object3D,
  group: VehicleMesh[],
  batch: VehicleMesh,
): void {
  for (const mesh of group) parent.remove(mesh.parent === parent ? mesh : mesh.parent!);
  parent.add(batch);
}

function batchMobileStaticChildren(
  parents: readonly THREE.Object3D[],
  disposables: DisposableVehicleResource[],
  onBatch: ((sources: VehicleMesh[], batch: VehicleMesh) => void) | null = null,
) {
  let sourceMeshes = 0;
  let batches = 0;
  for (const parent of parents) {
    const groups = collectStaticBatchGroups(parent);
    let batchIndex = 0;
    for (const group of groups.values()) {
      if (group.length < 2) continue;
      const batch = createStaticBatch(parent, group, batchIndex, disposables);
      if (!batch) continue;
      batchIndex++;
      replaceStaticBatchSources(parent, group, batch);
      if (onBatch) onBatch(group, batch);
      sourceMeshes += group.length;
      batches++;
    }
  }
  return { sourceMeshes, batches, savedDraws: sourceMeshes - batches };
}

function collectMobileDetailObjects(
  root: THREE.Object3D,
  rigParents: readonly THREE.Object3D[],
): StaticDetailRecord[] {
  const records: StaticDetailRecord[] = [];
  const combatObjects = combatVisibleObjects(root);
  const managedGroups = new Set<THREE.Object3D>();
  root.traverse((object) => {
    if (combatObjects.has(object)) return;
    if (!(object instanceof THREE.Group)) return;
    const name = object.name || '';
    // A carved muzzle (carvedMuzzleBore.ts) cut its aperture out of the barrel's own face: its wall and backstop
    // close that hole, so hiding them with distance would let the player see through the gun (sealed lane).
    const carvedMouth = name.startsWith('muzzleBoreShadowFallback')
      && object.children.some((child) => child.userData?.carvedBoreStock);
    if (name.startsWith('rig_decor_') || name.startsWith('fitting_')
        || (name.startsWith('muzzleBoreShadowFallback') && !carvedMouth)) managedGroups.add(object);
  });
  const underManagedGroup = (object: THREE.Object3D): boolean => {
    for (let parent = object.parent; parent; parent = parent.parent) {
      if (managedGroups.has(parent)) return true;
      if (parent === root) break;
    }
    return false;
  };
  for (const group of managedGroups) records.push({ object: group, baseVisible: group.visible });
  const fineGear = /^(gearRoadWheel.*(?:Inset|Ring|Rim|Bowl|Hub|Dish|Recess)|gearReturnRollers|gearEndWheelHardware)$/;
  root.traverse((object) => {
    if (!isVehicleMesh(object) || combatObjects.has(object) || underManagedGroup(object)) return;
    const name = object.name || '';
    const owner = object.parent?.userData.turretSection ? object.parent.parent : object.parent;
    const anonymousStatic = !name && owner !== null && rigParents.includes(owner)
      && Object.keys(object.userData || {}).length === 0
      && !String((Array.isArray(object.material) ? object.material[0] : object.material)?.name || '')
        .includes('armor-paint');
    const cosmeticStaticBatch = object.userData.mobileStaticBatch
      && !String((Array.isArray(object.material) ? object.material[0] : object.material)?.name || '')
        .includes('armor-paint');
    if (anonymousStatic || cosmeticStaticBatch
        || name.startsWith('vehicleMarking_') || fineGear.test(name)) {
      records.push({ object, baseVisible: object.visible });
    }
  });
  return records;
}

/**
 * Collect exact close-range detail into one detachable group per articulation
 * parent for battle-only AI visuals. THREE.LOD hides renderables but Three's
 * matrix traversal still visits every invisible child; detaching a far detail
 * group removes those nodes from color, shadow, culling AND matrix work. The
 * original objects/materials are retained byte-for-byte and can be reattached
 * immediately for close combat, inspection, destruction, or a killcam.
 */
function installBattleDetailGroups(records: readonly StaticDetailRecord[]): {
  groups: BattleDetailGroup[];
  objectCount: number;
} {
  const byParent = new Map<THREE.Object3D, THREE.Object3D[]>();
  let objectCount = 0;
  for (const record of records) {
    const object = record.object;
    const parent = object?.parent;
    if (!parent || !record.baseVisible) continue;
    let objects = byParent.get(parent);
    if (!objects) { objects = []; byParent.set(parent, objects); }
    objects.push(object);
    objectCount++;
  }
  const groups: BattleDetailGroup[] = [];
  let index = 0;
  for (const [parent, objects] of byParent) {
    const group = new THREE.Group();
    group.name = `battleDetailGroup_${index++}`;
    group.userData.battleDetailGroup = true;
    group.matrixAutoUpdate = false; // identity under the same articulation parent
    group.updateMatrix();
    // its members keep a baked turret squash's frame (turretRigScale.ts): the static merge reads it here as on the rig
    const section = turretSectionScaleOf(parent);
    if (section) group.userData[TURRET_SECTION_SCALE_KEY] = section;
    for (const object of objects) {
      parent.remove(object);
      group.add(object);
    }
    parent.add(group);
    groups.push({ parent, group });
  }
  return { groups, objectCount };
}

// Exact cross-mesh contact is common in the procedural fleet: access plates,
// rubber lips, spare track, wheel hardware and armor seams often share a
// mathematically identical carrier plane. The meshes must remain separate
// for materials, articulation and damage ownership, but equal depth leaves
// their visible winner implementation-dependent as the camera moves.
//
// Give every raster-visible mesh a deterministic sub-depth in semantic order.
// `polygonOffsetFactor = 0` avoids slope-dependent crawling; one depth-buffer
// unit between layers is enough to break equality without changing silhouette
// geometry or pulling a fitting visibly away from its support. Each draws with
// an offset bounded by contact (coplanarDepth.ts, 243): a unit per mesh grew to
// centimetres of eye depth at Gallery and battle range. The callback is
// object-local even though materials are shared: Three invokes it immediately
// before applying the material's raster state for that draw. Shadow materials
// are deliberately ignored, so the arbitration cannot introduce shadow acne.
// Owner 2026-10-02 ("shadows on tanks make them look a lil flat"): the vehicle materials' ground occlusion reads one
// shared ground reference (materials.ts); every final mesh of this vehicle points it at the vehicle's root just
// before it draws and releases it after, so the lower hull, running gear and track run of whichever tank is drawing
// fall off toward its own ground contact. Installed after decoration, batching and detail regrouping, beside the
// coplanar layers, so every color-pass mesh carries it; the root closure costs no parent walk per draw.
export function installVehicleGroundReference(root: THREE.Object3D): void {
  root.traverse((object) => {
    if ((object as THREE.Mesh).isMesh) wrapVehicleGround(object, root);
  });
}

/** Whether a local matrix is the identity (to within float noise). */
function isIdentityMatrix(matrix: THREE.Matrix4): boolean {
  const e = matrix.elements;
  for (let i = 0; i < 16; i++) if (Math.abs(e[i] - (i % 5 === 0 ? 1 : 0)) > 1e-6) return false;
  return true;
}

/** (perf-255) A fixed coplanar depth offset on one draw (installCoplanarDepthLayers' hook, for the far LOD's stand-ins). */
function installFixedDepth(object: VehicleMesh, materials: THREE.Material[], depth: number, ties: number): void {
  const previous = object.onBeforeRender;
  object.onBeforeRender = function applyCoplanarDepthLayer(
    renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera, geometry: THREE.BufferGeometry,
    renderedMaterial: THREE.Material, group: THREE.Group,
  ) {
    if (previous) previous.call(this, renderer, scene, camera, geometry, renderedMaterial, group);
    if (!materials.includes(renderedMaterial) || renderedMaterial.depthTest === false) return;
    renderedMaterial.polygonOffset = true;
    renderedMaterial.polygonOffsetFactor = 0;
    renderedMaterial.polygonOffsetUnits = -coplanarDepthUnits(depth, ties, (camera as THREE.PerspectiveCamera | null)?.near ?? 0);
  };
}

/** One draw's ground reference around its render hooks (installVehicleGroundReference; the far LOD's stand-ins). */
function wrapVehicleGround(object: THREE.Object3D, root: THREE.Object3D): void {
  const before = object.onBeforeRender, after = object.onAfterRender;
  object.onBeforeRender = function vehicleGroundBefore(...args: Parameters<THREE.Object3D['onBeforeRender']>) {
    setVehicleGroundFromRoot(root);
    before.apply(this, args);
  };
  object.onAfterRender = function vehicleGroundAfter(...args: Parameters<THREE.Object3D['onAfterRender']>) {
    after.apply(this, args);
    resetVehicleGround();
  };
}

function collectCoplanarDepthLayers(root: THREE.Object3D): CoplanarLayerRecord[] {
  interface DepthRecord {
    object: VehicleMesh;
    materials: THREE.Material[];
    priority: number;
    traversalIndex: number;
  }
  const records: DepthRecord[] = [];
  let traversalIndex = 0;
  const semanticPriority = (object: VehicleMesh): number => {
    const material = Array.isArray(object.material) ? object.material[0] : object.material;
    const role = material?.userData?.vehicleMaterialRole || object.userData?.appearanceRole || '';
    const priorities: Record<string, number> = {
      gearShadow: 0,
      armorPaint: 10,
      wheelPaint: 20,
      tireRubber: 30,
      canvas: 40,
      fittingPaint: 50,
      wood: 55,
      trackSteel: 60,
      gunmetal: 70,
      opticGlass: 80,
    };
    let priority = priorities[role] ?? 45;
    if (object.userData?.combatHitboxRole === 'externalArmor') priority += 2;
    else if (object.userData?.combatHitboxRole === 'equipment') priority += 4;
    return priority;
  };
  root.traverse((object) => {
    if (!isVehicleMesh(object) || object.userData?.vehicleMarking
        || object.userData?.authoredShadowProxy) return;
    const materials = Array.isArray(object.material) ? object.material : [object.material];
    if (!materials.some((material) => material && material.visible !== false
        && material.colorWrite !== false && (material.opacity ?? 1) > 0)) return;
    records.push({ object, materials, priority: semanticPriority(object), traversalIndex: traversalIndex++ });
  });
  records.sort((lhs, rhs) => lhs.priority - rhs.priority
    || lhs.traversalIndex - rhs.traversalIndex);
  return records.map(({ object, materials }, index) => ({ object, materials, layer: index + 1 }));
}

export function installCoplanarDepthLayers(
  root: THREE.Object3D, records: readonly CoplanarLayerRecord[],
  /** (perf-250) the 'dual' merge's far layer order: an object in it draws with its far offset while `mode.far` holds, and
   * a far copy (in it alone) always does; the root's record of the layers is the near order's, the identity build's. */
  dual?: { readonly far: readonly CoplanarLayerRecord[]; readonly mode: { readonly far: boolean } },
): void {
  let top = 0;
  const farOf = new Map<THREE.Object3D, CoplanarLayerRecord>();
  if (dual) for (const record of dual.far) farOf.set(record.object, record);
  const install = (object: VehicleMesh, materials: THREE.Material[], depth: number, ties: number,
    far: CoplanarLayerRecord | null): void => {
    const farDepth = far ? far.depth ?? far.layer : depth, farTies = far ? far.ties ?? 0 : ties;
    const mode = far ? dual!.mode : null;
    // (perf-255) the offset this draw takes in the far order (the far LOD's stand-ins take their sources')
    if (far) { object.userData.coplanarFarDepthOffset = farDepth; object.userData.coplanarFarDepthTies = farTies; }
    const previous = object.onBeforeRender;
    object.onBeforeRender = function applyCoplanarDepthLayer(
      renderer: THREE.WebGLRenderer,
      scene: THREE.Scene,
      camera: THREE.Camera,
      geometry: THREE.BufferGeometry,
      renderedMaterial: THREE.Material,
      group: THREE.Group,
    ) {
      if (previous) previous.call(this, renderer, scene, camera, geometry, renderedMaterial, group);
      if (!materials.includes(renderedMaterial) || renderedMaterial.depthTest === false) return;
      renderedMaterial.polygonOffset = true;
      renderedMaterial.polygonOffsetFactor = 0;
      const useFar = mode !== null && mode.far;
      // exact ties climb more under a deeper near plane (the Gallery's tight one): coplanarDepth.ts coplanarDepthUnits
      renderedMaterial.polygonOffsetUnits = -coplanarDepthUnits(useFar ? farDepth : depth, useFar ? farTies : ties,
        (camera as THREE.PerspectiveCamera | null)?.near ?? 0);
    };
  };
  for (const { object, materials, layer, depth = layer, ties = 0 } of records) {
    object.userData.coplanarDepthLayer = layer;
    object.userData.coplanarDepthOffset = depth;
    object.userData.coplanarDepthTies = ties;
    top = Math.max(top, depth);
    install(object, materials, depth, ties, farOf.get(object) ?? null);
    farOf.delete(object);
  }
  // the far copies (the far order's own records): they draw only in the far mode, with their far offsets
  for (const record of farOf.values()) {
    const depth = record.depth ?? record.layer, ties = record.ties ?? 0;
    record.object.userData.coplanarDepthLayer = record.layer;
    record.object.userData.coplanarDepthOffset = depth;
    record.object.userData.coplanarDepthTies = ties;
    install(record.object, record.materials, depth, ties, null);
  }
  root.userData.coplanarDepthLayerCount = records.length;
  // the deepest offset any record draws with: one unit past it is in front of every layer
  root.userData.coplanarDepthTop = top;
}

/** (perf-250) The 'dual' static merge draws a vehicle's far copies from this screen-equivalent camera distance (m) and its
 * parts again under FAR_MERGE_RETURN_M: past ~25 m the translated merge's float rounding moves no pixel a player can see
 * (the coordinator's ruling on the CPU render pairs), nearer the parts draw exactly as the identity build. */
export const FAR_MERGE_ENTER_M = 30;
export const FAR_MERGE_RETURN_M = 27;

// LOD1: greeble-class objects vanish past this range; the camo hull/turret
// shells, wheels and track band carry the silhouette. The renderer drives
// THREE.LOD automatically, so articulation (turret yaw) is unaffected.
const LOD1_DIST = 150;
/** Wheel dressing (seatWheelDressing): a part may reach this far past a wheel's outer face, start this far inboard of
 * its inner face, and stand at most this far proud of the outer face with its innermost point, and still be the
 * wheel's (the Challenger 2's idler hub rings stand 3 cm proud of the idler; a skirt's bolts stand clear of it). */
const WHEEL_DRESSING_OUTBOARD_M = 0.10;
const WHEEL_DRESSING_INBOARD_M = 0.005;
const WHEEL_DRESSING_FACE_GAP_M = 0.035;
/** ...and may stand this far past the wheel's drawn rim (the M41's profile tyre band rounds a wheel drawn smaller). */
const WHEEL_DRESSING_RIM_M = 0.03;
/** ...and, on a road wheel, be centred on its axle to within this or reach its outer face plane to within that. */
const WHEEL_DRESSING_HUB_M = 0.025;
const WHEEL_DRESSING_FACE_DEPTH_M = 0.005;
/** A part within this of a static part's surface is fixed to the hull, not the wheel's. */
const WHEEL_DRESSING_CONTACT_M = 0.005;
/** A profile's suspension arm (seatWheelDressing): a bar at most this long along the axle, its outer side within this of
 * the wheel's outer face and reaching to within this of its inner face (the Tamoyo 3's arms end 5 cm inboard of the
 * wheel; tub strakes and belly shoulders stop 18 cm or more short of it), one end within this of the axle (or a
 * quarter of the wheel's radius) and the other no further out than this. */
const WHEEL_ARM_SPAN_M = 0.15;
const WHEEL_ARM_FACE_M = 0.02;
const WHEEL_ARM_INBOARD_M = 0.10;
const WHEEL_ARM_HUB_M = 0.06;
const WHEEL_ARM_REACH_M = 1.2;

/** Whether some vertex of `a` lies within `d` of a triangle of `b` (one frame; `near` is a's box grown by d). */
function geometryTouches(a: THREE.BufferGeometry, b: THREE.BufferGeometry, d: number, near: THREE.Box3): boolean {
  const pa = a.getAttribute('position'), pb = b.getAttribute('position'), index = b.index;
  if (!pa || !pb) return false;
  const triangle = new THREE.Triangle(), box = new THREE.Box3(), p = new THREE.Vector3(), q = new THREE.Vector3();
  const count = index ? index.count : pb.count;
  for (let t = 0; t + 2 < count; t += 3) {
    triangle.a.fromBufferAttribute(pb, index ? index.getX(t) : t);
    triangle.b.fromBufferAttribute(pb, index ? index.getX(t + 1) : t + 1);
    triangle.c.fromBufferAttribute(pb, index ? index.getX(t + 2) : t + 2);
    box.setFromPoints([triangle.a, triangle.b, triangle.c]).expandByScalar(d);
    if (!box.intersectsBox(near)) continue;
    for (let i = 0; i < pa.count; i++) {
      p.fromBufferAttribute(pa, i);
      if (box.containsPoint(p) && triangle.closestPointToPoint(p, q).distanceToSquared(p) <= d * d) return true;
    }
  }
  return false;
}
function lodWrap(
  parent: THREE.Object3D,
  obj: THREE.Object3D,
  dist = LOD1_DIST,
  midLevel: LodMidLevel | null = null,
): THREE.Object3D {
  const lod = new THREE.LOD();
  // Preserve mechanical ownership on the wrapper itself. Profile-level hull
  // datum passes inspect direct children; without this receipt they can move
  // the LOD while correctly leaving direct belt/wheel meshes untouched,
  // separating the detailed shoe course by exactly that datum adjustment.
  if (obj.userData?.runningGear) {
    lod.userData.runningGear = true;
    lod.userData.runningGearUnitId = obj.userData.runningGearUnitId;
    lod.userData.appearanceRole = obj.userData.appearanceRole;
  }
  lod.addLevel(obj, 0);
  if (midLevel?.object && Number.isFinite(midLevel.distance)) {
    lod.addLevel(midLevel.object, midLevel.distance, midLevel.hysteresis ?? 0.08);
  }
  lod.addLevel(new THREE.Object3D(), dist, 0.1);
  parent.add(lod);
  return obj;
}

// PERF + FIDELITY: procedural tanks used to submit every bevel, fitting and
// armor plate to each CSM pass. The first proxy pass fixed that cost with a
// generic box hull + octagonal cylinder turret, but those shapes could not
// possibly cast the authored vehicle's silhouette. Build a bounded convex
// support hull from the real merged armor/barrel buckets instead: still at
// most three articulation-aware shadow draws, now derived from the actual
// vehicle, with <= 120 triangles per draw instead of thousands.
const PROC_SHADOW_MAT = new THREE.MeshBasicMaterial({
  name: 'ProceduralShadowProxy', colorWrite: false, depthWrite: false,
});
// The convex caster follows the authored outer silhouette, so an unmodified
// hull can sit on (or bridge a concavity above) the visible armor receiving
// its shadow. That turns normal shadow acne into broad moving bands whenever
// the tank or camera crosses shadow texels. Keep the caster inside the render
// shell and give its shadow-depth pass a small slope bias. This preserves the
// three-draw proxy budget and its world silhouette without letting a hidden
// performance mesh shadow its own tank skin.
const PROC_SHADOW_DEPTH_MAT = new THREE.MeshDepthMaterial({
  name: 'ProceduralShadowProxyDepth',
  depthPacking: THREE.RGBADepthPacking,
  polygonOffset: true,
  polygonOffsetFactor: 1.25,
  polygonOffsetUnits: 2,
});
const PROC_SHADOW_BODY_INSET_M = 0.05;
const PROC_SHADOW_GUN_INSET_M = 0.012;
const PROC_SHADOW_BARREL_OVERLAP_M = 0.05;
const PROC_SHADOW_BARREL_SEAM_M = 0.04;
const PROC_SHADOW_MIN_AXIS_SCALE = 0.8;
const SHADOW_SUPPORT_DIRECTIONS = (() => {
  const directions = [
    new THREE.Vector3(1, 0, 0), new THREE.Vector3(-1, 0, 0),
    new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, -1, 0),
    new THREE.Vector3(0, 0, 1), new THREE.Vector3(0, 0, -1),
  ];
  // 48 spherical supports + the six exact axes bound build cost to ~3 ms per
  // staged vehicle on desktop while preserving every cardinal silhouette.
  const count = 48;
  const golden = Math.PI * (3 - Math.sqrt(5));
  for (let i = 0; i < count; i++) {
    const y = 1 - 2 * (i + 0.5) / count;
    const radius = Math.sqrt(Math.max(0, 1 - y * y));
    const angle = i * golden;
    directions.push(new THREE.Vector3(
      Math.cos(angle) * radius,
      y,
      Math.sin(angle) * radius,
    ));
  }
  return Object.freeze(directions);
})();
// authoredShadowHull evaluates every source vertex against every support
// direction. Keep the Vector3 list as the readable authoring contract, but
// flatten it once for the million-iteration hot loop below. Accessing three
// object properties for every dot product was measurable cold garage/battle
// build work on constrained CPUs; packed numeric lanes preserve the exact
// IEEE-754 operation order and therefore the exact selected support points.
interface ShadowSupportSet {
  readonly x: Float64Array;
  readonly y: Float64Array;
  readonly z: Float64Array;
  readonly count: number;
}

function packShadowSupports(directions: readonly THREE.Vector3[]): ShadowSupportSet {
  const set = {
    x: new Float64Array(directions.length),
    y: new Float64Array(directions.length),
    z: new Float64Array(directions.length),
    count: directions.length,
  };
  directions.forEach((direction, i) => {
    set.x[i] = direction.x;
    set.y[i] = direction.y;
    set.z[i] = direction.z;
  });
  return set;
}

const SHADOW_SUPPORTS = packShadowSupports(SHADOW_SUPPORT_DIRECTIONS);
// 243: the gun proxy is three hulls in one draw, together inside the per-
// caster 120 triangles. The mantlet takes the 26 cube supports (axes, edge
// and corner diagonals: a mantlet is a box; at most 48 triangles); each half
// of the barrel, a tube along +Z of the gun group, eight radial supports at
// its two end rings plus the two axial ones (at most 32).
const MANTLET_SHADOW_SUPPORTS = packShadowSupports((() => {
  const directions: THREE.Vector3[] = [];
  for (const x of [-1, 0, 1]) for (const y of [-1, 0, 1]) for (const z of [-1, 0, 1]) {
    if (x || y || z) directions.push(new THREE.Vector3(x, y, z).normalize());
  }
  return directions;
})());
const BARREL_SHADOW_SUPPORTS = packShadowSupports((() => {
  const directions = [new THREE.Vector3(0, 0, 1), new THREE.Vector3(0, 0, -1)];
  for (const tilt of [-0.45, 0.45]) {
    for (let i = 0; i < 8; i++) {
      const angle = (i / 8) * Math.PI * 2;
      directions.push(new THREE.Vector3(Math.cos(angle), Math.sin(angle), tilt).normalize());
    }
  }
  return directions;
})());

function uniqueShadowSupportPoints(
  bestDots: Float64Array,
  bestPoints: Float64Array,
  supports: ShadowSupportSet,
): Map<string, THREE.Vector3> {
  const unique = new Map<string, THREE.Vector3>();
  for (let index = 0; index < supports.count; index++) {
    if (!Number.isFinite(bestDots[index])) continue;
    const offset = index * 3;
    const x = bestPoints[offset];
    const y = bestPoints[offset + 1];
    const z = bestPoints[offset + 2];
    const key = `${Math.round(x * 10000)},${Math.round(y * 10000)},${Math.round(z * 10000)}`;
    if (!unique.has(key)) unique.set(key, new THREE.Vector3(x, y, z));
  }
  return unique;
}

function shadowAxisScale(axisSize: number, insetM: number): number {
  return Math.max(
    PROC_SHADOW_MIN_AXIS_SCALE,
    axisSize > 1e-4 ? 1 - (2 * insetM) / axisSize : 1,
  );
}

function finalizeAuthoredShadowHull(
  supportPoints: Map<string, THREE.Vector3>,
  sourceTriangles: number,
  insetM: number,
): THREE.BufferGeometry | null {
  if (supportPoints.size < 4) return null;
  const geometry = new ConvexGeometry([...supportPoints.values()]);
  geometry.computeBoundingBox();
  const bounds = geometry.boundingBox;
  if (!bounds) return null;
  const center = bounds.getCenter(new THREE.Vector3());
  const size = bounds.getSize(new THREE.Vector3());
  const scaleX = shadowAxisScale(size.x, insetM);
  const scaleY = shadowAxisScale(size.y, insetM);
  const scaleZ = shadowAxisScale(size.z, insetM);
  geometry.translate(-center.x, -center.y, -center.z);
  geometry.scale(scaleX, scaleY, scaleZ);
  geometry.translate(center.x, center.y, center.z);
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  geometry.userData.authoredShadowHull = true;
  geometry.userData.shadowSourceTriangles = sourceTriangles;
  geometry.userData.shadowSupportPoints = supportPoints.size;
  geometry.userData.shadowInsetM = insetM;
  geometry.userData.shadowAxisScale = [scaleX, scaleY, scaleZ];
  return geometry;
}

function authoredShadowHull(
  owner: THREE.Object3D,
  sourceMeshes: readonly (THREE.Object3D | undefined)[],
  insetM: number,
  supports: ShadowSupportSet = SHADOW_SUPPORTS,
): THREE.BufferGeometry | null {
  const sources = sourceMeshes.filter((mesh): mesh is VehicleMesh =>
    !!mesh && isVehicleMesh(mesh) && !isVehicleInstancedMesh(mesh)
      && !!mesh.geometry?.getAttribute('position'));
  if (!sources.length) return null;
  owner.updateWorldMatrix(true, true);
  const ownerInverse = new THREE.Matrix4().copy(owner.matrixWorld).invert();
  const localMatrix = new THREE.Matrix4();
  const point = new THREE.Vector3();
  const bestDots = new Float64Array(supports.count);
  bestDots.fill(-Infinity);
  const bestPoints = new Float64Array(supports.count * 3);
  const supportX = supports.x, supportY = supports.y, supportZ = supports.z;
  let sourceTriangles = 0;
  for (const mesh of sources) {
    mesh.updateWorldMatrix(true, false);
    localMatrix.multiplyMatrices(ownerInverse, mesh.matrixWorld);
    const position = mesh.geometry.getAttribute('position');
    sourceTriangles += (mesh.geometry.index?.count || position.count) / 3;
    const values = position.array;
    const stride = position.itemSize;
    const matrix = localMatrix.elements;
    for (let vertex = 0; vertex < position.count; vertex++) {
      let px;
      let py;
      let pz;
      if (!(position instanceof THREE.InterleavedBufferAttribute) && values) {
        const offset = vertex * stride;
        const x = values[offset];
        const y = values[offset + 1];
        const z = values[offset + 2];
        px = matrix[0] * x + matrix[4] * y + matrix[8] * z + matrix[12];
        py = matrix[1] * x + matrix[5] * y + matrix[9] * z + matrix[13];
        pz = matrix[2] * x + matrix[6] * y + matrix[10] * z + matrix[14];
      } else {
        point.fromBufferAttribute(position, vertex).applyMatrix4(localMatrix);
        px = point.x;
        py = point.y;
        pz = point.z;
      }
      for (let directionIndex = 0;
        directionIndex < supports.count;
        directionIndex++) {
        const dot = px * supportX[directionIndex]
          + py * supportY[directionIndex]
          + pz * supportZ[directionIndex];
        if (dot <= bestDots[directionIndex]) continue;
        bestDots[directionIndex] = dot;
        const offset = directionIndex * 3;
        bestPoints[offset] = px;
        bestPoints[offset + 1] = py;
        bestPoints[offset + 2] = pz;
      }
    }
  }

  const supportPoints = uniqueShadowSupportPoints(bestDots, bestPoints, supports);
  return finalizeAuthoredShadowHull(supportPoints, sourceTriangles, insetM);
}

/**
 * 243: the hull of the part of a barrel between two owner-frame stations along +Z. The tube is cut, not filtered: a
 * long cylinder has vertices only on its end rings, so its triangles are clipped to the slab and the cut points
 * count as supports too.
 */
function barrelSegmentShadowHull(
  owner: THREE.Object3D,
  sourceMeshes: readonly THREE.Object3D[],
  insetM: number,
  supports: ShadowSupportSet,
  fromZ: number,
  toZ: number,
): THREE.BufferGeometry | null {
  const sources = sourceMeshes.filter((mesh): mesh is VehicleMesh =>
    isVehicleMesh(mesh) && !isVehicleInstancedMesh(mesh) && !!mesh.geometry?.getAttribute('position'));
  if (!sources.length || !(toZ > fromZ)) return null;
  owner.updateWorldMatrix(true, true);
  const ownerInverse = new THREE.Matrix4().copy(owner.matrixWorld).invert();
  const localMatrix = new THREE.Matrix4();
  const bestDots = new Float64Array(supports.count).fill(-Infinity);
  const bestPoints = new Float64Array(supports.count * 3);
  const consider = (px: number, py: number, pz: number): void => {
    for (let direction = 0; direction < supports.count; direction++) {
      const dot = px * supports.x[direction] + py * supports.y[direction] + pz * supports.z[direction];
      if (dot <= bestDots[direction]) continue;
      bestDots[direction] = dot;
      bestPoints[direction * 3] = px;
      bestPoints[direction * 3 + 1] = py;
      bestPoints[direction * 3 + 2] = pz;
    }
  };
  const corners = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  let sourceTriangles = 0;
  for (const mesh of sources) {
    mesh.updateWorldMatrix(true, false);
    localMatrix.multiplyMatrices(ownerInverse, mesh.matrixWorld);
    const position = mesh.geometry.getAttribute('position');
    const index = mesh.geometry.index;
    const count = index ? index.count : position.count;
    sourceTriangles += count / 3;
    for (let triangle = 0; triangle + 2 < count; triangle += 3) {
      for (let k = 0; k < 3; k++) {
        corners[k].fromBufferAttribute(position, index ? index.getX(triangle + k) : triangle + k).applyMatrix4(localMatrix);
      }
      for (let k = 0; k < 3; k++) {
        const a = corners[k], b = corners[(k + 1) % 3];
        if (a.z >= fromZ && a.z <= toZ) consider(a.x, a.y, a.z);
        for (const station of [fromZ, toZ]) {
          if ((a.z - station) * (b.z - station) >= 0) continue;
          const t = (station - a.z) / (b.z - a.z);
          consider(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t, station);
        }
      }
    }
  }
  const supportPoints = uniqueShadowSupportPoints(bestDots, bestPoints, supports);
  return finalizeAuthoredShadowHull(supportPoints, sourceTriangles, insetM);
}

/** The owner-frame z extent of some meshes' geometry bounds. */
function ownerZRange(owner: THREE.Object3D, meshes: readonly THREE.Object3D[]): [number, number] | null {
  owner.updateWorldMatrix(true, true);
  const ownerInverse = new THREE.Matrix4().copy(owner.matrixWorld).invert();
  const bounds = new THREE.Box3(), box = new THREE.Box3(), relative = new THREE.Matrix4();
  for (const mesh of meshes) {
    if (!isVehicleMesh(mesh) || !mesh.geometry) continue;
    mesh.updateWorldMatrix(true, false);
    if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
    if (!mesh.geometry.boundingBox) continue;
    bounds.union(box.copy(mesh.geometry.boundingBox).applyMatrix4(relative.multiplyMatrices(ownerInverse, mesh.matrixWorld)));
  }
  return bounds.isEmpty() ? null : [bounds.min.z, bounds.max.z];
}

/** Several convex shadow hulls as one proxy geometry (one draw), keeping the hull provenance its receipts read. */
function joinShadowHulls(hulls: readonly (THREE.BufferGeometry | null)[]): THREE.BufferGeometry | null {
  const parts = hulls.filter((hull): hull is THREE.BufferGeometry => !!hull);
  if (parts.length < 2) return parts[0] ?? null;
  const geometry = mergeGeometries(parts, false);
  if (!geometry) return parts[0];
  const scales = parts.map((part) => part.userData.shadowAxisScale as number[]);
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  geometry.userData.authoredShadowHull = true;
  geometry.userData.shadowHulls = parts.length;
  geometry.userData.shadowSourceTriangles = parts.reduce((sum, part) => sum + part.userData.shadowSourceTriangles, 0);
  geometry.userData.shadowSupportPoints = parts.reduce((sum, part) => sum + part.userData.shadowSupportPoints, 0);
  geometry.userData.shadowInsetM = parts[0].userData.shadowInsetM;
  geometry.userData.shadowAxisScale = [0, 1, 2].map((axis) => Math.min(...scales.map((scale) => scale[axis])));
  for (const part of parts) part.dispose();
  return geometry;
}

/**
 * Round 28: the real meshes a near hull casts into the cascade that covers it — the authored armour shells, the
 * gun, the track bands and the instanced running gear (one draw each), never the greeble, decals, fills or the
 * 30k-triangle detailed track pads. Ordered by triangle count so the cap keeps the largest silhouettes.
 */
function isSuitShadowCaster(object: THREE.Object3D): boolean {
  return object.userData.fieldSuit === true && /_ghillie_/.test(object.name || '');
}

/** The suit meshes collectNearShadowDetail appends after the armour it picks, in its traversal order. */
function collectSuitShadowDetail(groups: readonly THREE.Object3D[]): THREE.Object3D[] {
  const camouflage = new Set<THREE.Object3D>();
  for (const group of groups) {
    group.traverse((object) => {
      if ((isVehicleMesh(object) || isVehicleInstancedMesh(object)) && isSuitShadowCaster(object)) camouflage.add(object);
    });
  }
  return [...camouflage];
}

/**
 * 2026-10-16 (PERF: the garage's default tank, m1a3, wears a suit; its build was one long task at boot and in the
 * countdown stream). Equipment laid against the finished armour (TankBuilderPort.afterAssemble: a camouflage suit or
 * field net) is built after the core, in its own slices, and must come out exactly as it did inside the core. Each step
 * sees the vehicle as the assembly left it: every child the core added since is lifted out for the step (and any it
 * removed is back in its place), and afterwards the step's own children stand where they stood when it ran there,
 * after the assembly's and before the core's later ones. The tree is private to the build throughout (no checkpoint
 * publishes it), and a cancelled step still puts every child back before the visual is disposed.
 */
function captureAssemblyChildren(root: THREE.Object3D): Map<THREE.Object3D, THREE.Object3D[]> {
  const children = new Map<THREE.Object3D, THREE.Object3D[]>();
  root.traverse((object) => { children.set(object, object.children.slice()); });
  return children;
}

function* runDeferredAssembly(
  steps: ReadonlyArray<(rig: TankRig) => void | Generator<void, void, void>>,
  assembled: Map<THREE.Object3D, THREE.Object3D[]>,
  rig: TankRig,
): Generator<void, THREE.Object3D[], void> {
  const made: THREE.Object3D[] = [];
  for (const step of steps) {
    const stepMade: THREE.Object3D[] = [];
    // the tree as the assembly left it: each parent's children exactly as they were, their parents restored
    const now = new Map<THREE.Object3D, THREE.Object3D[]>();
    const parents = new Map<THREE.Object3D, THREE.Object3D | null>();
    for (const [parent, before] of assembled) {
      const current = parent.children;
      if (current.length === before.length && current.every((child, i) => child === before[i])) continue;
      now.set(parent, current.slice());
      for (const child of before) if (child.parent !== parent) { parents.set(child, child.parent); child.parent = parent; }
      current.splice(0, current.length, ...before);
    }
    try {
      const work = step(rig) as Generator<void, void, void> | undefined;
      if (work) yield* work;
    } finally {
      for (const [parent, before] of assembled) {
        const current = now.get(parent);
        if (!current) continue;
        // the step's own children, after the assembly's (still standing) and before the core's later ones
        const held = new Set(before);
        const added = parent.children.filter((child) => !held.has(child));
        stepMade.push(...added);
        parent.children.splice(0, parent.children.length,
          ...current.filter((child) => held.has(child)), ...added, ...current.filter((child) => !held.has(child)));
      }
      for (const [parent, before] of assembled) {
        if (now.has(parent)) continue;
        const held = new Set(before);
        stepMade.push(...parent.children.filter((child) => !held.has(child)));
      }
      for (const [child, parent] of parents) child.parent = parent;
    }
    // the next step starts from the vehicle with this one's work in place
    for (const object of stepMade) if (object.parent) assembled.get(object.parent)?.push(object);
    made.push(...stepMade);
    yield;
  }
  return made;
}

function collectNearShadowDetail(groups: readonly THREE.Object3D[]): THREE.Object3D[] {
  const picked: { mesh: THREE.Object3D; triangles: number }[] = [];
  // 2026-10-11 (the netting lane's fix round, the coordinator: "solid clumps of cut branches ... casting shadow"): a
  // field camouflage suit's net and garnish (ghillieSuit.ts, userData.fieldSuit) cast with the near hull's armour,
  // cut by their own alpha maps (the shadow pass copies map and alphaTest), past the cap: no armour piece gives up its
  // shadow to them, and far hulls keep the proxies alone
  const camouflage = new Set<THREE.Object3D>();
  for (const group of groups) {
    group.traverse((object) => {
      if (!(isVehicleMesh(object) || isVehicleInstancedMesh(object))) return;
      if (isSuitShadowCaster(object)) {
        camouflage.add(object);
        return;
      }
      if (!NEAR_SHADOW_DETAIL_NAMES.has(object.name)) return;
      if (object.userData.authoredShadowProxy) return;
      const geometry = object.geometry;
      const count = geometry.index ? geometry.index.count : geometry.getAttribute('position')?.count ?? 0;
      picked.push({ mesh: object, triangles: count / 3 });
    });
  }
  picked.sort((a, b) => b.triangles - a.triangles);
  return [...picked.slice(0, NEAR_SHADOW_DETAIL_MAX_MESHES).map((entry) => entry.mesh), ...camouflage];
}

/** The procedural shadow proxies cast for every mesh under the hull, turret and recoil groups. */
function castThroughProxies(object: THREE.Object3D): void {
  if (isVehicleMesh(object) || isVehicleInstancedMesh(object)) object.castShadow = false;
}

function installProceduralShadowProxies(
  spec: FleetTankSpec,
  hullG: THREE.Group,
  turretG: THREE.Group,
  gunG: THREE.Group,
  recoilG: THREE.Group,
  disposables: DisposableVehicleResource[],
  additionalSources?: TankBuilderPort['additionalShadowSources'],
): THREE.Mesh[] {
  const sources: THREE.Mesh[] = [];
  for (const group of [hullG, turretG, recoilG]) group.traverse(castThroughProxies);

  const find = (owner: THREE.Object3D, names: readonly string[]) =>
    names.map((name) => owner.getObjectByName(name)).filter((item): item is THREE.Object3D => !!item);
  // Round 28 (2026-09-20): the proxies stay the byte-exact armour-derived hulls (suppliedShadowCoverage pins them
  // inside the measured side armour); the tracks, wheels and the hull's own concavities shadow through the
  // near-hull detail casters instead (nearVehicleShadowDetail.ts), which a far hull never pays for.
  const hullGeo = authoredShadowHull(hullG, find(hullG,
    ['hull', 'hullTrackGuardL', 'hullTrackGuardR', 'hullRubber',
      'hullFixedPaintedBodywork', ...(additionalSources?.hull ?? [])]), PROC_SHADOW_BODY_INSET_M);
  const turretGeo = authoredShadowHull(turretG, find(turretG,
    ['turret', ...(additionalSources?.turret ?? [])]), PROC_SHADOW_BODY_INSET_M);
  // (264c) a merged part flagged rangeSilhouette (an equipment box that is a major silhouette piece: the Challenger 1's
  // TOGS barbette) casts with its owner's proxy as a hull of its own, joined into that proxy's one draw: a hull over the
  // shell and the box together would bridge from the box's top across the roof. Without one the proxy is unchanged.
  const silhouetteHulls = (owner: THREE.Group): (THREE.BufferGeometry | null)[] => {
    const hulls: (THREE.BufferGeometry | null)[] = [];
    owner.traverse((object) => {
      if (object.userData.rangeSilhouette && isVehicleMesh(object)) {
        hulls.push(authoredShadowHull(owner, [object], PROC_SHADOW_BODY_INSET_M));
      }
    });
    return hulls;
  };
  const hullCaster = joinShadowHulls([hullGeo, ...silhouetteHulls(hullG)]);
  const turretCaster = joinShadowHulls([turretGeo, ...silhouetteHulls(turretG)]);
  // Mantlet + barrel share gun pitch, in gunG coordinates; recoil travel is
  // deliberately omitted from the shadow proxy to preserve the three-draw
  // budget during the short firing kick. 243: each is its own convex hull,
  // joined in the one proxy draw. A single hull over both ran from the wide
  // mantlet to the slim muzzle: the gun's shadow (and the Gallery's glass
  // shell, which drew the proxy) was a wedge several barrels wide.
  const mantletGeo = authoredShadowHull(gunG, [
    ...find(gunG, ['gunMount']),
    // Source-study receivers moved from gunDark to the stationary pitching
    // mount. Preserve exactly that stock's historical shadow participation;
    // unrelated legacy dark detail keeps its existing caster behavior.
    ...find(gunG, ['gunMountDark']).filter(mesh => mesh.userData.preserveRecoilShadowSource),
  ], PROC_SHADOW_GUN_INSET_M, MANTLET_SHADOW_SUPPORTS);
  // The barrel is the tube in front of the mantlet (overlapping it by
  // PROC_SHADOW_BARREL_OVERLAP_M), in two hulls along its length: a breech or
  // receiver behind the mantlet face is inside the turret's and mantlet's
  // shadows, and a hull from a thick collar to a slim muzzle was a wedge
  // again (AMX-40 prototype, Ajax).
  const barrel = find(recoilG, ['gun', 'gunDark']);
  const barrelZ = ownerZRange(gunG, barrel);
  const barrelHulls: (THREE.BufferGeometry | null)[] = [];
  if (barrelZ) {
    const fromZ = Math.max(barrelZ[0], mantletGeo?.boundingBox ? mantletGeo.boundingBox.max.z - PROC_SHADOW_BARREL_OVERLAP_M : -Infinity);
    const midZ = (fromZ + barrelZ[1]) / 2;
    barrelHulls.push(
      barrelSegmentShadowHull(gunG, barrel, PROC_SHADOW_GUN_INSET_M, BARREL_SHADOW_SUPPORTS, fromZ, midZ + PROC_SHADOW_BARREL_SEAM_M),
      barrelSegmentShadowHull(gunG, barrel, PROC_SHADOW_GUN_INSET_M, BARREL_SHADOW_SUPPORTS, midZ, barrelZ[1]),
    );
  }
  const gunGeo = joinShadowHulls([mantletGeo, ...barrelHulls]);

  const add = (parent: THREE.Object3D, geo: THREE.BufferGeometry, name: string): void => {
    disposables.push(geo);
    const mesh = new THREE.Mesh(geo, PROC_SHADOW_MAT);
    mesh.name = `procShadow_${name}`;
    mesh.castShadow = true;
    mesh.receiveShadow = false;
    mesh.customDepthMaterial = PROC_SHADOW_DEPTH_MAT;
    mesh.frustumCulled = true;
    mesh.userData.authoredShadowProxy = true;
    mesh.userData.shadowVehicleId = spec.id;
    mesh.raycast = () => {};
    markShadowOnly(mesh);
    parent.add(mesh);
    sources.push(mesh);
  };
  if (hullCaster) add(hullG, hullCaster, 'hull');
  if (turretCaster) add(turretG, turretCaster, 'turret');
  if (gunGeo) add(gunG, gunGeo, 'gun');
  return sources;
}

// Closed track band swept around a 2D loop in the (z,y) plane.
function trackBandGeo(
  points: readonly TrackPoint[],
  width: number,
  th: number,
  linkM: number,
  widthStations?: readonly TrackCarrierWidthStation[],
): THREE.BufferGeometry {
  const n = points.length;
  const P: number[] = [], UV: number[] = [];
  // cumulative arc length
  const dist = [0];
  for (let i = 1; i <= n; i++) {
    const a = points[i - 1], b = points[i % n];
    dist.push(dist[i - 1] + Math.hypot(b[0] - a[0], b[1] - a[1]));
  }
  const frame = (i: number) => {
    const p = points[i % n];
    const prev = points[(i - 1 + n) % n], next = points[(i + 1) % n];
    let tz = next[0] - prev[0], ty = next[1] - prev[1];
    const l = Math.hypot(tz, ty) || 1;
    tz /= l; ty /= l;
    return { z: p[0], y: p[1], nz: -ty, ny: tz };
  };
  const quad = (
    a: readonly number[],
    b: readonly number[],
    c: readonly number[],
    d: readonly number[],
    ua: number,
    va: number,
    ub: number,
    vb: number,
  ) => {
    P.push(...a, ...b, ...c, ...a, ...c, ...d);
    UV.push(ua, va, ub, va, ub, vb, ua, va, ub, vb, ua, vb);
  };
  for (let i = 0; i < n; i++) {
    const f0 = frame(i), f1 = frame(i + 1);
    const hw0=(widthStations?carrierWidthAt(f0.z,widthStations):width)/2;
    const hw1=(widthStations?carrierWidthAt(f1.z,widthStations):width)/2;
    const v0 = dist[i] / linkM, v1 = dist[i + 1] / linkM;
    const oz0 = f0.z + f0.nz * th / 2, oy0 = f0.y + f0.ny * th / 2;
    const iz0 = f0.z - f0.nz * th / 2, iy0 = f0.y - f0.ny * th / 2;
    const oz1 = f1.z + f1.nz * th / 2, oy1 = f1.y + f1.ny * th / 2;
    const iz1 = f1.z - f1.nz * th / 2, iy1 = f1.y - f1.ny * th / 2;
    // outer face
    quad([-hw1, oy1, oz1], [hw1, oy1, oz1], [hw0, oy0, oz0], [-hw0, oy0, oz0], 0, v1, 1, v0);
    // inner face
    quad([-hw0, iy0, iz0], [hw0, iy0, iz0], [hw1, iy1, iz1], [-hw1, iy1, iz1], 0, v0, 1, v1);
    // sides
    quad([hw0, oy0, oz0], [hw1, oy1, oz1], [hw1, iy1, iz1], [hw0, iy0, iz0], 0, v0, 0.08, v1);
    quad([-hw0, oy0, oz0], [-hw0, iy0, iz0], [-hw1, iy1, iz1], [-hw1, oy1, oz1], 0, v0, 0.08, v1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(UV, 2));
  g.computeVertexNormals();
  return g;
}

// BufferGeometry.computeVertexNormals() is deliberately generic: it moves
// every vertex through temporary Vector3s and BufferAttribute accessors, then
// makes a second pass to normalize the result. Runtime track belts are plain
// float position/normal buffers, so the same calculation can be performed in
// one allocation-free scalar pass (2026-10-19: hypot2/hypot3 instead of Math.hypot on
// the per-frame track paths — V8's hypot allocates its argument array on every call,
// ~0.3 MB a battle frame here; they return Math.hypot's exact bits, scalarHypot.ts).
// This is mathematically identical for the
// non-indexed procedural/extracted belts and preserves averaged normals for
// indexed belts, but removes one of the largest live CPU samples in a
// full battle (28 animated bands at the near-camera gear cadence).
function recomputeTrackNormals(
  geometry: THREE.BufferGeometry,
  triangleStarts: ArrayLike<number> | null = null,
): void {
  const position = geometry.getAttribute('position');
  let normal = geometry.getAttribute('normal');
  if (!position || position.itemSize !== 3 || position instanceof THREE.InterleavedBufferAttribute ||
      (normal && (normal.itemSize !== 3 || normal instanceof THREE.InterleavedBufferAttribute))) {
    geometry.computeVertexNormals();
    return;
  }
  if (!normal || normal.count !== position.count) {
    normal = new THREE.BufferAttribute(new Float32Array(position.count * 3), 3);
    geometry.setAttribute('normal', normal);
  }
  const p = position.array;
  const n = normal.array;
  const index = geometry.getIndex();
  if (index) {
    n.fill(0);
    const ix = index.array;
    for (let k = 0; k + 2 < ix.length; k += 3) {
      const ai = ix[k] * 3, bi = ix[k + 1] * 3, ci = ix[k + 2] * 3;
      const cbx = p[ci] - p[bi], cby = p[ci + 1] - p[bi + 1], cbz = p[ci + 2] - p[bi + 2];
      const abx = p[ai] - p[bi], aby = p[ai + 1] - p[bi + 1], abz = p[ai + 2] - p[bi + 2];
      const nx = cby * abz - cbz * aby;
      const ny = cbz * abx - cbx * abz;
      const nz = cbx * aby - cby * abx;
      n[ai] += nx; n[ai + 1] += ny; n[ai + 2] += nz;
      n[bi] += nx; n[bi + 1] += ny; n[bi + 2] += nz;
      n[ci] += nx; n[ci + 1] += ny; n[ci + 2] += nz;
    }
    for (let i = 0; i < n.length; i += 3) {
      const inv = 1 / (hypot3(n[i], n[i + 1], n[i + 2]) || 1);
      n[i] *= inv; n[i + 1] *= inv; n[i + 2] *= inv;
    }
  } else {
    const triCount = triangleStarts ? triangleStarts.length : Math.floor(p.length / 9);
    for (let tri = 0; tri < triCount; tri++) {
      const i = triangleStarts ? triangleStarts[tri] : tri * 9;
      const cbx = p[i + 6] - p[i + 3];
      const cby = p[i + 7] - p[i + 4];
      const cbz = p[i + 8] - p[i + 5];
      const abx = p[i] - p[i + 3];
      const aby = p[i + 1] - p[i + 4];
      const abz = p[i + 2] - p[i + 5];
      let nx = cby * abz - cbz * aby;
      let ny = cbz * abx - cbx * abz;
      let nz = cbx * aby - cby * abx;
      const inv = 1 / (hypot3(nx, ny, nz) || 1);
      nx *= inv; ny *= inv; nz *= inv;
      n[i] = n[i + 3] = n[i + 6] = nx;
      n[i + 1] = n[i + 4] = n[i + 7] = ny;
      n[i + 2] = n[i + 5] = n[i + 8] = nz;
    }
  }
  normal.needsUpdate = true;
}

/** X-study band thickness — the fleet standard since 2026-09-17 (legacy profiles authored 0.07–0.13 m slabs). */
export const TRACK_BAND_STANDARD_M = 0.028;
/** Gap between the band's inner face and an end-wheel rim / sprocket tooth root (no z-fighting, no void). */
const TRACK_WRAP_RIM_GAP_M = 0.002;
/**
 * Band-centreline clearance around an end wheel. Until 2026-09-17 this was a fixed 0.045 m — half of the
 * 0.09 m legacy slab — so once bands thinned to the X standard every wrap floated 3 cm off its sprocket and
 * idler ("the band wraps empty space"). The wrap now hugs the rim: half the band plus a 2 mm gap.
 */
export function trackWrapClearanceM(trackTh: number): number { return trackTh / 2 + TRACK_WRAP_RIM_GAP_M; }
/**
 * Where the band's INNER face sits at an end wheel (2026-09-17 fleet end-wrap audit, 728 ends):
 *  - plain rim: on the rim plus the 2 mm gap (`trackWrapClearanceM`);
 *  - measured studies author `trackR`, the source band's centreline minus a fixed 0.045 allowance. The thin
 *    band keeps that measured centreline (inner face at trackR + 0.045 − th/2) — which is where the T-14 X
 *    band runs inside its idler flanges — but never floats above the rim: a centreline measured from a thick
 *    source track over an undersized idler left 30–60 mm of daylight over 70 idlers ("the band wraps empty
 *    space"), so the inner face is capped at rim + gap;
 *  - `trackFace: 'datum'` puts the inner face exactly on trackR (the Type 10's authored 0.975 r tread sink);
 *  - the rim cap stops 10 mm above explicit tooth crowns (`toothTipRadiusM`, Abrams X drive); crowns never lift the
 *    band above the measured centreline (the Leclerc S1 X keeps its teeth proud of the pads, as its source shows).
 * `wrap` is added to `endpoint.r`: the datum for buildRunningGear endpoints (orderedTrackEndpoints keeps the
 * rim in `rimR`) and the rim for loops authored directly through KIT.trackLoopPoints with `{r, trackR}`.
 */
const TRACK_WRAP_ALLOWANCE_M = 0.045;
const TRACK_WRAP_CROWN_GAP_M = 0.010; // finite band facets over authored drive crowns (abramsSourceXEndGear: > 8 mm)
const TRACK_WRAP_CLEARANCE_M = TRACK_BAND_STANDARD_M / 2 + TRACK_WRAP_RIM_GAP_M;
function endpointWrap(endpoint: GearEndpoint, wrap: number): number {
  if (endpoint.trackR == null) return wrap;
  const halfTh = wrap - TRACK_WRAP_RIM_GAP_M;
  // a loop authored directly with r = trackR and no rim carries no rim to cap against: it keeps the measured centreline
  const rim = endpoint.rimR ?? (endpoint.r === endpoint.trackR ? Infinity : endpoint.r);
  // the rim cap never pulls the band down onto authored drive crowns (Abrams X); crowns never lift it above the
  // measured centreline either (the Leclerc S1 X source shows its teeth proud of the pads)
  const cap = Math.max(rim + TRACK_WRAP_RIM_GAP_M, endpoint.toothTipRadiusM != null ? endpoint.toothTipRadiusM + TRACK_WRAP_CROWN_GAP_M : -Infinity);
  const innerFace = endpoint.trackFace === 'datum'
    ? endpoint.trackR
    : Math.min(endpoint.trackR + TRACK_WRAP_ALLOWANCE_M - halfTh, cap);
  return innerFace + halfTh - endpoint.r;
}
/** Wrap clearance the loop adds to (trackR ?? r) at an end wheel of a `trackTh` band — for helpers that author their own course. */
export function endpointWrapClearanceM(endpoint: GearEndpoint, trackTh: number | undefined): number {
  const th = Math.min(trackTh ?? TRACK_BAND_STANDARD_M, TRACK_BAND_STANDARD_M);
  return endpointWrap({ ...endpoint, r: endpoint.trackR ?? endpoint.r, rimR: endpoint.rimR ?? endpoint.r }, trackWrapClearanceM(th));
}
const TRACK_TEXTURE_LINKS_PER_REPEAT = 4;
// The detailed shoe center rides this far outside the casting belt's outer
// face. It is the ONLY independent offset between the two layers: terrain
// conformance, steering phase and wrap tangents all come from the belt course.
const TRACK_SHOE_BAND_GAP_M = 0.012;

function appendCircleArc(
  points: TrackPoint[],
  centreZ: number,
  centreY: number,
  radius: number,
  fromDeg: number,
  toDeg: number,
  steps: number,
): void {
  for (let step = 0; step <= steps; step++) {
    const angle = (fromDeg + ((toDeg - fromDeg) * step) / steps) * D2R;
    points.push([
      centreZ + Math.sin(angle) * radius,
      centreY + Math.cos(angle) * radius,
    ]);
  }
}

function appendTrackArc(
  points: TrackPoint[],
  endpoint: GearEndpoint,
  fromDeg: number,
  toDeg: number,
  steps: number,
  wrap: number = TRACK_WRAP_CLEARANCE_M,
): void {
  appendCircleArc(points, endpoint.z, endpoint.y, endpoint.r + endpointWrap(endpoint, wrap), fromDeg, toDeg, steps);
}

/** Outer road wheels for TrackLoopOptions.endWheels, for profiles that author their loop through
 * KIT.trackLoopPoints (2026-09-14): the same tangent wrap the kit course gets from buildTrackCourse. */
export function endRoadWheels(
  wheelZs: readonly number[], wheelY: number, wheelR: number, wheelYs?: readonly number[],
): { front: GearEndpoint; rear: GearEndpoint } | null {
  if (!wheelZs.length) return null;
  const frontIndex = wheelZs.indexOf(Math.max(...wheelZs));
  const rearIndex = wheelZs.indexOf(Math.min(...wheelZs));
  // 278 (trackGlitchSimulation t90am): an outer wheel raised over the common seat (the T-90SM X build's front +59 mm,
  // rear +17 mm) keeps the seated radius; its lift is published so the wrap does not reach under it to the ground run
  // 279 (trackEndRamp t90am): the run from a raised wheel's foot to the ground run is a tangent to the next tire in, not a
  // chord to that tire's foot (which cut it 1 mm, and the loaded-run fit's chord pass pulled the parked band off its
  // authored course on every garage reset)
  const end = (index: number, inward: 1 | -1): GearEndpoint => {
    const y = wheelYs?.[index] ?? wheelY;
    if (!(y - wheelY > 1e-4)) return { z: wheelZs[index], y, r: wheelR };
    const z = wheelZs[index];
    let next = -1;
    wheelZs.forEach((candidate, k) => {
      if (inward * (z - candidate) > 1e-6 && (next < 0 || Math.abs(candidate - z) < Math.abs(wheelZs[next] - z))) next = k;
    });
    const nextY = next >= 0 ? (wheelYs?.[next] ?? wheelY) : NaN;
    return Math.abs(nextY - wheelY) <= 1e-4
      ? { z, y, r: wheelR, liftM: y - wheelY, neighbour: { z: wheelZs[next], y: nextY } }
      : { z, y, r: wheelR, liftM: y - wheelY };
  };
  return { front: end(frontIndex, 1), rear: end(rearIndex, -1) };
}

interface RoadWheelWrap {
  /** Common radial angle (arc() convention: 0 = up, 90 = +z) of the external tangent on both circles. */
  deg: number;
  /** Band-centreline radius around the road wheel: axle height minus the ground run. */
  wheelRadius: number;
}

/**
 * Road-wheel arc with graded chords. A rigid shoe sits centred on its chord, so a 12° first chord
 * off the ground tilted it 6° and drove its pad corner ~8 mm under the floor (Ariete X receipt,
 * 2026-09-14): the chords start at 1° where the arc meets the flat run and double away from it up
 * to a 6° cap (1, 2, 4, 6, 6 …°). Every vertex except the ground vertex sits on the radius
 * circumscribing its larger adjacent chord (R / cos(chord/2)), so each chord touches the seat
 * circle at its midpoint instead of cutting inside it by the sagitta — the band and its shoes never
 * pass through the tire, at rest or when the suspension fits the run to a moving wheel. The
 * ground vertex stays on the circle so the flat run is continuous. `groundAt` says which end of
 * [fromDeg, toDeg] touches the run.
 */
function appendRoadWheelArc(
  points: TrackPoint[],
  wheel: GearEndpoint,
  radius: number,
  fromDeg: number,
  toDeg: number,
  groundAt: 'start' | 'end',
): void {
  const sweep = Math.abs(toDeg - fromDeg);
  const chords: number[] = [];
  let covered = 0;
  for (let step = 1; covered < sweep - 1e-9; step = Math.min(step * 2, 6)) {
    const chord = Math.min(step, sweep - covered);
    chords.push(chord);
    covered += chord;
  }
  const ordered = groundAt === 'start' ? chords : chords.slice().reverse();
  const direction = Math.sign(toDeg - fromDeg) || 1;
  // Only the capped 6° chords are worth circumscribing (sagitta 0.53 mm on a 0.39 m wheel); the
  // 1–4° chords at the ground stay on the circle — lifting their vertices steepens the first
  // chords and a centred rigid shoe dips further, not less (Ariete X photo-draft receipt).
  const circumscribed = (chord: number): number => (chord >= 6 ? radius / Math.cos((chord / 2) * D2R) : radius);
  const push = (deg: number, r: number): void => {
    points.push([wheel.z + Math.sin(deg * D2R) * r, wheel.y + Math.cos(deg * D2R) * r]);
  };
  let angle = fromDeg;
  push(angle, groundAt === 'start' ? radius : circumscribed(ordered[0] ?? 0));
  for (let index = 0; index < ordered.length; index++) {
    angle += direction * ordered[index];
    const groundVertex = groundAt === 'end' && index === ordered.length - 1;
    push(angle, groundVertex ? radius : circumscribed(Math.max(ordered[index], ordered[index + 1] ?? 0)));
  }
}

/**
 * RAISED-END LAY-IN (279): an outer road wheel authored above the common seat (endRoadWheels liftM) stands its foot
 * above the ground run, and the band climbs to it from the seated wheel next in. A taut band leaves that neighbour's tire
 * on the tangent through the raised wheel's foot and wraps the tire down to its own foot on the run: the tangent's angle
 * on the neighbour (arc() convention), from (F − C)·(sin a, cos a) = R. Null (the straight run to the neighbour's
 * station) when the foot does not stand clear of that tire or the tangent leaves its lower quadrant toward the end.
 */
function raisedEndLayIn(end: GearEndpoint, radius: number, side: 'front' | 'rear'): { z: number; y: number; deg: number } | null {
  const next = end.neighbour;
  if (!next || !(end.liftM! > 0)) return null;
  const dz = end.z - next.z, dy = end.y - radius - next.y, d = Math.hypot(dz, dy);
  if (!(d > radius + 1e-6)) return null;
  const phi = Math.atan2(dz, dy) / D2R, spread = Math.acos(radius / d) / D2R;
  const deg = [phi - spread, phi + spread, phi - spread + 360, phi + spread - 360]
    .find((a) => side === 'front' ? a > 90 && a < 180 - 1e-6 : a > 180 + 1e-6 && a < 270);
  return deg == null ? null : { z: next.z, y: next.y, deg };
}

/**
 * ROAD-WHEEL WRAP (owner 2026-09-14: "reseat tracks — cornered track in the bottom right, wheels
 * glitch into tracks"). The loaded run used to end at an authored contact pin and rise from there
 * in a straight line to the end-wheel wrap; that straight chord cut through the outer road wheel
 * whenever the pin sat near its axle and left a visible corner where the flat run met the ramp.
 * A real track leaves the ground tangentially around the last road wheel. This solves the
 * external tangent shared by the end-wheel wrap circle (radius r + clearance) and the road wheel's
 * band circle (radius = axle height − ground run, so the arc is tangent to the flat run exactly
 * under the axle): (B − A)·n = R_A − R_B, n = (sin θ, cos θ). Returns null — legacy behaviour —
 * when the end wheel sits at ground level (its wrap already crosses the run), when the circles
 * nest, or when no tangent lands in the outer quadrant.
 */
function roadWheelWrap(
  end: GearEndpoint,
  wheel: GearEndpoint,
  botY: number,
  side: 'front' | 'rear',
  wrap: number = TRACK_WRAP_CLEARANCE_M,
): RoadWheelWrap | null {
  const endRadius = end.r + endpointWrap(end, wrap);
  // the band's centreline radius about the road wheel is its seat over the ground run; a raised outer wheel keeps the
  // seated wheels' radius, so its foot stands under its own tire and the loaded run climbs to it from the next station
  const wheelRadius = wheel.y - botY - (wheel.liftM ?? 0);
  if (!(wheelRadius > 0.05)) return null;
  if (end.y - endRadius <= botY + 0.005) return null;
  const dz = wheel.z - end.z;
  const dy = wheel.y - end.y;
  const distance = Math.hypot(dz, dy);
  if (distance <= Math.abs(endRadius - wheelRadius) + 1e-3) return null;
  const phi = Math.atan2(dz, dy);
  const spread = Math.acos(Math.max(-1, Math.min(1, (endRadius - wheelRadius) / distance)));
  const lo = side === 'front' ? 90 : 180;
  const hi = lo + 90;
  const normalise = (radians: number): number => (((radians / D2R) % 360) + 360) % 360;
  const candidates = [normalise(phi + spread), normalise(phi - spread)]
    .filter((deg) => deg > lo + 0.5 && deg < hi - 0.5)
    .sort((a, b) => Math.abs(a - (lo + hi) / 2) - Math.abs(b - (lo + hi) / 2));
  if (!candidates.length) return null;
  return { deg: candidates[0], wheelRadius };
}

function trackTangentDeg(
  endpoint: GearEndpoint,
  pointZ: number,
  pointY: number,
  sign: number,
  wrap: number = TRACK_WRAP_CLEARANCE_M,
): number | null {
  const radius = endpoint.r + endpointWrap(endpoint, wrap);
  const deltaZ = pointZ - endpoint.z;
  const deltaY = pointY - endpoint.y;
  const distance = Math.hypot(deltaZ, deltaY);
  if (distance <= radius + 1e-4) return null;
  const pointAngle = Math.atan2(deltaZ, deltaY);
  let angle = (pointAngle - sign * Math.acos(radius / distance)) / D2R;
  if (angle < 0) angle += 360;
  return angle;
}

function orderedTrackSupports(
  supports: readonly TrackSupportPoint[] | null,
  sprocket: GearEndpoint,
  idler: GearEndpoint,
): TrackPoint[] {
  if (!supports?.length) return [];
  const direction = Math.sign(idler.z - sprocket.z) || 1;
  return supports
    .filter((support) => (support.z - sprocket.z) * direction > 0.12
      && (idler.z - support.z) * direction > 0.12)
    .sort((a, b) => (a.z - b.z) * direction)
    .map((support) => [support.z, support.y]);
}

function rearTopExit(
  sprocket: GearEndpoint,
  innerSupports: readonly TrackPoint[],
  smoothTangent: boolean,
  wrap: number = TRACK_WRAP_CLEARANCE_M,
): { angleDeg: number; point: TrackPoint } {
  const sprocketWrap = endpointWrap(sprocket, wrap);
  const defaultExit = {
    angleDeg: 0,
    point: [
      sprocket.z,
      sprocket.y + sprocket.r + sprocketWrap,
    ] as TrackPoint,
  };
  if (!smoothTangent || !innerSupports.length) return defaultExit;
  const candidate = trackTangentDeg(
    sprocket, innerSupports[0][0], innerSupports[0][1], 1, wrap,
  );
  if (candidate == null || candidate <= 0 || candidate >= 90) return defaultExit;
  const angle = candidate * D2R;
  return {
    angleDeg: candidate,
    point: [
      sprocket.z + Math.sin(angle) * (sprocket.r + sprocketWrap),
      sprocket.y + Math.cos(angle) * (sprocket.r + sprocketWrap),
    ],
  };
}

function topTrackSupports(
  sprocket: GearEndpoint,
  idler: GearEndpoint,
  topY: number,
  supports: readonly TrackSupportPoint[] | null,
  innerSupports: readonly TrackPoint[],
  rearExit: TrackPoint,
  wrap: number = TRACK_WRAP_CLEARANCE_M,
): TrackPoint[] {
  const result: TrackPoint[] = [rearExit];
  if (supports?.length) {
    result.push(...innerSupports);
  } else {
    const sprocketTopY = sprocket.y + sprocket.r + endpointWrap(sprocket, wrap);
    const idlerTopY = idler.y + idler.r + endpointWrap(idler, wrap);
    result.push([
      sprocket.z + (idler.z - sprocket.z) * 0.5,
      Math.max(topY, (sprocketTopY + idlerTopY) / 2),
    ]);
  }
  result.push([idler.z, idler.y + idler.r + endpointWrap(idler, wrap)]);
  return result;
}

// Fleet lane 2026-10-08 (the coordinator's track brief: "sag between return rollers"): a roller-carried upper run
// hung one fixed 2.2 cm dip in every span, so a 0.7 m span between close rollers and a 2 m span on an Abrams read the
// same ruler-straight line. A free span of track hangs by the square of its length (a shallow catenary): 2.5 cm a square
// metre, so 1.0 m spans dip 2.5 cm, 1.4 m spans 4.9 cm, and the longest 6.5 cm, never closer to a road wheel's top than
// the band's half thickness and 2 cm (sagFloor).
const ROLLER_SAG_PER_M2 = 0.025;
const ROLLER_SAG_MAX_M = 0.065;
function rollerSpanDip(span: number): number {
  return Math.min(ROLLER_SAG_MAX_M, ROLLER_SAG_PER_M2 * span * span);
}

/** The deepest dip a span from (z0, y0) to (z1, y1) may hang without passing below any floor point under it. */
function floorLimitedDip(dip: number, z0: number, y0: number, z1: number, y1: number,
  floor: readonly TrackPoint[] | null | undefined): number {
  if (!floor?.length || dip <= 0) return dip;
  const lo = Math.min(z0, z1), hi = Math.max(z0, z1);
  for (const [zf, yf] of floor) {
    if (zf <= lo || zf >= hi) continue;
    const t = (zf - z0) / (z1 - z0), bow = Math.sin(t * Math.PI);
    if (bow <= 1e-6) continue;
    dip = Math.min(dip, Math.max(0, (y0 + (y1 - y0) * t - yf) / bow));
  }
  return dip;
}

function appendSaggingTopRun(
  points: TrackPoint[],
  supports: readonly TrackPoint[],
  sag: number,
  tautRearSpan: boolean,
  tautFrontSpan: boolean,
  rollerSag = false,
  sagFloor: readonly TrackPoint[] | null = null,
): void {
  for (let spanIndex = 0; spanIndex < supports.length - 1; spanIndex++) {
    const [z0, y0] = supports[spanIndex];
    const [z1, y1] = supports[spanIndex + 1];
    const span = Math.abs(z1 - z0);
    const taut = (tautRearSpan && spanIndex === 0)
      || (tautFrontSpan && spanIndex === supports.length - 2);
    const dip = taut ? 0 : rollerSag
      ? floorLimitedDip(rollerSpanDip(span), z0, y0, z1, y1, sagFloor)
      : Math.min(sag, sag * span * 1.6);
    const steps = Math.max(2, Math.min(6, Math.round(span * 5)));
    for (let step = spanIndex === 0 ? 0 : 1; step <= steps; step++) {
      const progress = step / steps;
      points.push([
        z0 + (z1 - z0) * progress,
        y0 + (y1 - y0) * progress - dip * Math.sin(progress * Math.PI),
      ]);
    }
  }
}

function trackGroundAngle(endpoint: GearEndpoint, bottomY: number, wrap: number = TRACK_WRAP_CLEARANCE_M): number {
  const cosine = (bottomY - endpoint.y) / (endpoint.r + endpointWrap(endpoint, wrap));
  return cosine <= -1 ? Infinity : Math.acos(Math.min(1, cosine)) / D2R;
}

function appendTrackGroundRun(
  points: TrackPoint[],
  contact: TrackContactSpan | null,
  frontContactZ: number,
  rearContactZ: number,
  frontEntryZ: number,
  rearEntryZ: number,
  idlerZ: number,
  sprocketZ: number,
  bottomY: number,
): void {
  if (contact) {
    const frontZ = Math.min(frontContactZ, frontEntryZ);
    const rearZ = Math.max(rearContactZ, rearEntryZ);
    for (let step = 0; step <= 5; step++) {
      points.push([frontZ + (rearZ - frontZ) * (step / 5), bottomY]);
    }
    return;
  }
  for (let step = 1; step <= 5; step++) {
    points.push([idlerZ + (sprocketZ - idlerZ) * (step / 6), bottomY]);
  }
}

function trackLoopPoints({
  idler, sprocket, botY, topY, sag = 0.03, supports = null, contact = null,
  frontArcSteps = 7, rearArcSteps = 7, tautFrontSpan = false,
  tautRearSpan = false, smoothRearTopTangent = false, endWheels = null,
  wrapClearanceM: wrap = TRACK_WRAP_CLEARANCE_M, rollerSag = false, sagFloor = null,
}: TrackLoopOptions): TrackPoint[] {
  const pts: TrackPoint[] = [];
  // CLEAR: the band rides OUTSIDE the sprocket teeth / idler rim — without
  // this radial clearance the wrap is buried in the wheel geometry and the
  // front/rear rises never read (r5 track-gate critique).
  // r5 TRAPEZOID hard gate: exit angle where the wrap band leaves an end
  // wheel tangentially toward an external ground-contact point (deg, in the
  // arc() convention: 0 = straight up, 90 = +z). Raised end wheels get a
  // real APPROACH/DEPARTURE rise instead of the old flat bottom run poking
  // past both wraps at ground level (the "band wraps empty space" read).
  // top run: sprocket top -> idler top. r7 sag rework: the run RESTS on real
  // support points (return rollers, or the wheel tops on dead-track WWII
  // rigs) and hangs a shallow catenary dip in EVERY unsupported span —
  // the old fixed-frequency ripple averaged out to a ruler line.
  const zs = sprocket.z, zi = idler.z;
  const inner = orderedTrackSupports(supports, sprocket, idler);
  // Raised rear drives need to leave the crown on a real tangent. Closing
  // the wrap at 12 o'clock and immediately descending toward the first
  // return roller creates a visible pointed vertex where the two courses
  // meet. This is opt-in so established fleet loops remain byte-identical.
  const rearExit = rearTopExit(sprocket, inner, smoothRearTopTangent, wrap);
  const topSupports = topTrackSupports(
    sprocket, idler, topY, supports, inner, rearExit.point, wrap,
  );
  appendSaggingTopRun(pts, topSupports, sag, tautRearSpan, tautFrontSpan, rollerSag, sagFloor);
  // ground-contact span: only between the outer ROAD wheels does the run lie
  // flat at botY; outside it the band rises straight to its wrap tangents.
  // The previous clamp forced both ground-contact endpoints *inside* the end
  // wheel centres. In side view that made the return run the long base and
  // the ground run the short base: an unmistakably upside-down trapezoid.
  // Keep the authored tangent endpoints outside the centres instead; the
  // tangent solve below naturally joins them to the raised end-wheel wraps.
  const cF = contact ? contact.zF : zi;
  const cR = contact ? contact.zR : zs;
  // clamped: degenerate rigs (end wheel wrap at/below ground) keep the old
  // near-full wrap instead of an open or crossed loop
  const aIdler = Math.max((contact && trackTangentDeg(idler, cF, botY, 1, wrap)) || 170, 120);
  const aSprk = Math.min((contact && trackTangentDeg(sprocket, cR, botY, -1, wrap)) || 190, 244);
  // GROUND TERMINATION (geo-gate round-2 clamp, reworked): a wrap whose
  // bottom dips below the ground run used to emit sub-ground arc samples
  // that the final clamp FLATTENED IN PLACE — several points collapsed onto
  // y = botY at their original arc z's, z-folding the loop back on itself at
  // ground level (degenerate band normals + link pads walking the fold).
  // Terminate each wrap arc where its circle crosses y = botY instead: the
  // band hugs the wheel down to ground level, then runs flat. Wraps fully
  // above ground (every currently-passing rig — audited: no verification
  // tank emits a sub-ground point) have no crossing, so their loops are
  // bit-identical to the pre-rework output.
  const gF = trackGroundAngle(idler, botY, wrap);     // front wrap ground crossing (deg)
  const gR = trackGroundAngle(sprocket, botY, wrap);  // rear wrap ground crossing (deg)
  const aF = Math.min(aIdler, 176, gF);        // front arc end
  const aGR = 360 - gR;                        // rear crossing in arc() angles
  const aR = Math.max(aSprk, 184, aGR);        // rear arc start
  // ROAD-WHEEL WRAP (2026-09-14): with the outer road wheels known, each end of the loaded run
  // hugs its road wheel and rises along the common external tangent to the end-wheel wrap.
  const frontWrap = endWheels ? roadWheelWrap(idler, endWheels.front, botY, 'front', wrap) : null;
  const rearWrap = endWheels ? roadWheelWrap(sprocket, endWheels.rear, botY, 'rear', wrap) : null;
  if (frontWrap && endWheels) {
    appendTrackArc(pts, idler, 0, frontWrap.deg, frontArcSteps, wrap);
    appendRoadWheelArc(pts, endWheels.front, frontWrap.wheelRadius, frontWrap.deg, 180, 'end');
  } else {
    appendTrackArc(pts, idler, 0, aF, frontArcSteps, wrap); // around the idler (front)
  }
  // bottom run: approach point -> flat contact span -> departure point.
  // A ground-terminated wrap enters the ground at its own crossing point —
  // never emit a flat-run endpoint past it (a contact span reaching beyond a
  // sunken wrap would double the run back under the wheel).
  const zEnterF = aF === gF
    ? idler.z + Math.sin(aF * D2R) * (idler.r + endpointWrap(idler, wrap)) : cF;
  const zEnterR = aR === aGR
    ? sprocket.z + Math.sin(aR * D2R) * (sprocket.r + endpointWrap(sprocket, wrap)) : cR;
  // a raised outer road wheel's foot stands above the run: the band reaches it on the tangent off the next tire in, which
  // it wraps down to the run (raisedEndLayIn); the flat run then spans the seated wheels between
  const frontLayIn = frontWrap && endWheels ? raisedEndLayIn(endWheels.front, frontWrap.wheelRadius, 'front') : null;
  const rearLayIn = rearWrap && endWheels ? raisedEndLayIn(endWheels.rear, rearWrap.wheelRadius, 'rear') : null;
  if (frontLayIn && frontWrap) {
    appendRoadWheelArc(pts, { z: frontLayIn.z, y: frontLayIn.y, r: endWheels!.front.r }, frontWrap.wheelRadius, frontLayIn.deg, 180, 'end');
  }
  if ((frontWrap || rearWrap) && endWheels) {
    // A wrapped end already stands on the ground under its axle (the wheel arc's last / first
    // point), so the flat run only fills the interior stations toward the other end.
    const startZ = frontLayIn ? frontLayIn.z : frontWrap ? endWheels.front.z : Math.min(cF, zEnterF);
    const endZ = rearLayIn ? rearLayIn.z : rearWrap ? endWheels.rear.z : Math.max(cR, zEnterR);
    for (let step = frontWrap ? 1 : 0; step <= (rearWrap ? 4 : 5); step++) {
      pts.push([startZ + (endZ - startZ) * (step / 5), botY]);
    }
  } else {
    appendTrackGroundRun(pts, contact, cF, cR, zEnterF, zEnterR, zi, zs, botY);
  }
  if (rearLayIn && rearWrap) {
    appendRoadWheelArc(pts, { z: rearLayIn.z, y: rearLayIn.y, r: endWheels!.rear.r }, rearWrap.wheelRadius, 180, rearLayIn.deg, 'start');
  }
  if (rearWrap && endWheels) {
    appendRoadWheelArc(pts, endWheels.rear, rearWrap.wheelRadius, 180, rearWrap.deg, 'start');
    appendTrackArc(pts, sprocket, rearWrap.deg, 360 + rearExit.angleDeg, rearArcSteps, wrap);
  } else {
    appendTrackArc(pts, sprocket, aR, 360 + rearExit.angleDeg, rearArcSteps, wrap);
  }
  // drop duplicate closing point
  pts.pop();
  // ground clamp, kept as the last-resort safety net (pathological cfgs
  // only — e.g. an end wheel entirely below its own ground run): the band
  // centerline can never pass below its own ground run — raised end-wheel
  // wraps (y - r - CLEAR < botY) dipped 6cm+ below ground and inflated every
  // heightM reading (geo-gate round-2 finding)
  for (const p of pts) if (p[1] < botY) p[1] = botY;
  return pts;
}

/**
 * TRACK-HITBOX HULL (combat data only — never geometry). Owner order
 * 2026-08-06: killcam track hitboxes read as "a bunch of rectangles". The
 * band centerline loop from trackLoopPoints IS the real track silhouette
 * (\____/ run + raised end-wheel wraps), so the hitbox is derived from it
 * instead of hand-authoring 88 tanks: the loop's convex hull in (z,y),
 * expanded by `r` (half band thickness + shoe depth) via a Minkowski-sum
 * approximation, pruned to <= maxV vertices. Pure array math — no THREE, no
 * side effects; consumed by specs.attachTrackShapes / sim/armor.traceTank.
 *
 * @param {Array<[number,number]>} pts band centerline loop [(z,y), ...]
 * @param {number} r outward expansion in meters (band surface + shoe)
 * @param {number} [maxV] vertex budget for the hit-test polygon
 * @returns {Array<[number,number]>} convex CCW polygon in (z,y), mm-rounded
 */
function trackPointCross(origin: TrackPoint, a: TrackPoint, b: TrackPoint): number {
  return (a[0] - origin[0]) * (b[1] - origin[1])
    - (a[1] - origin[1]) * (b[0] - origin[0]);
}

function expandedTrackHitboxCloud(pts: readonly TrackPoint[], r: number): TrackPoint[] {
  const cloud: TrackPoint[] = [];
  const N = 8; // disc facets: max inward facet sag = r·(1-cos(π/8)) ≈ 0.076·r
  for (const p of pts) {
    for (let k = 0; k < N; k++) {
      const a = (k / N) * Math.PI * 2;
      cloud.push([p[0] + Math.cos(a) * r, p[1] + Math.sin(a) * r]);
    }
  }
  cloud.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  return cloud;
}

function convexTrackHitboxHull(cloud: readonly TrackPoint[]): TrackPoint[] {
  const lo: TrackPoint[] = [];
  for (const p of cloud) {
    while (lo.length >= 2
      && trackPointCross(lo[lo.length - 2], lo[lo.length - 1], p) <= 0) lo.pop();
    lo.push(p);
  }
  const hi: TrackPoint[] = [];
  for (let i = cloud.length - 1; i >= 0; i--) {
    const p = cloud[i];
    while (hi.length >= 2
      && trackPointCross(hi[hi.length - 2], hi[hi.length - 1], p) <= 0) hi.pop();
    hi.push(p);
  }
  return lo.slice(0, -1).concat(hi.slice(0, -1)); // CCW in (z,y)
}

function pruneTrackHitboxHull(hull: TrackPoint[], maxV: number): void {
  // prune to budget OUTWARD-ONLY (containment guarantee): merge the vertex
  // pair whose outer edge lines meet with the least added area — the hull
  // only ever GROWS, so no loop point can leak outside the hit volume (the
  // old drop-a-vertex chord cut measured points up to 3 cm OUTSIDE).
  while (hull.length > maxV) {
    let bi = -1;
    let bp: TrackPoint | null = null;
    let ba = Infinity;
    const n = hull.length;
    for (let i = 0; i < n; i++) {
      // candidate: replace the pair (hull[i], hull[i+1]) with the
      // intersection of line(hull[i-1]→hull[i]) and line(hull[i+1]→hull[i+2])
      const a0 = hull[(i + n - 1) % n];
      const a1 = hull[i];
      const b0 = hull[(i + 1) % n];
      const b1 = hull[(i + 2) % n];
      const d1z = a1[0] - a0[0];
      const d1y = a1[1] - a0[1];
      const d2z = b1[0] - b0[0];
      const d2y = b1[1] - b0[1];
      const den = d1z * d2y - d1y * d2z;
      if (Math.abs(den) < 1e-9) continue; // parallel support lines
      const t = ((b0[0] - a1[0]) * d2y - (b0[1] - a1[1]) * d2z) / den;
      if (t < 0) continue; // intersection behind the edge — reflex-safe guard
      const intersection: TrackPoint = [a1[0] + d1z * t, a1[1] + d1y * t];
      const added = Math.abs(trackPointCross(a1, intersection, b0)) / 2;
      if (added < ba) { ba = added; bi = i; bp = intersection; }
    }
    if (bi < 0 || !bp) break; // nothing safely mergeable — keep the larger hull
    if (bi === n - 1) {
      // wrap pair (last, first): drop both ends, append the merged vertex
      // (it sits between old hull[n-2] and old hull[1] — CCW preserved)
      hull.pop();
      hull.shift();
      hull.push(bp);
    } else {
      hull.splice(bi, 2, bp);
    }
  }
}

/**
 * (gun-collar-281-fix, Main 2026-12-03) The running gear's hitbox in the combat hull frame: rig_hull's frame with its
 * scale baked in and its position as the origin (tools/rigid-hull-frame.mjs, which the anatomy measures in). The gear's
 * meshes are rig_hull's children and its receipts are in their numbers, so a builder that scales rig_hull after the gear
 * (the Sheridan pair 0.928 x 0.965, the Merkava 4 Barak 0.972 wide, the Namer 0.95 x 1.012 x 0.976, the MBT-70 0.94 long)
 * drew its tracks where the prisms were not: the Sheridan's stood 7-11 cm outboard of the drawn track. 258 baked that
 * scale into the hull's cells, plates, modules and crew; this gives it to the track prisms, and replaces the conversions
 * the Challenger 2/3 families, the KF51-U and the Leopard improved hull made by hand. A rig_hull at scale 1 returns the
 * receipts as they are. A rotated rig_hull has no (z, y) prism to give, and fails loudly.
 */
function trackHitboxInHullFrame(hitbox: readonly TrackHitboxReceipt[], hull: THREE.Object3D): TrackHitboxReceipt[] {
  const { x: sx, y: sy, z: sz } = hull.scale, q = hull.quaternion;
  if (Math.abs(q.x) + Math.abs(q.y) + Math.abs(q.z) > 1e-9) throw new Error('trackHitboxInHullFrame: rig_hull is rotated');
  if (sx === 1 && sy === 1 && sz === 1) return hitbox as TrackHitboxReceipt[];
  const r = (v: number): number => Math.round(v * 1e6) / 1e6;
  return hitbox.map((lane) => ({
    x0: r(lane.x0 * sx),
    x1: r(lane.x1 * sx),
    poly: lane.poly.map(([z, y]) => [r(z * sz), r(y * sy)] as [number, number]),
  }));
}

function trackHitboxHull(pts: readonly TrackPoint[], r: number, maxV = 12): TrackPoint[] {
  const cloud = expandedTrackHitboxCloud(pts, r);
  const hull = convexTrackHitboxHull(cloud);
  pruneTrackHitboxHull(hull, maxV);
  return hull.map((p) => [Math.round(p[0] * 1000) / 1000, Math.round(p[1] * 1000) / 1000]);
}


// Idler (r9 rework — judged-shot hard fail): the r8 stack buried its dished
// cones INSIDE the rim band, so both end wheels rendered as featureless flat
// painted discs at closeup — the critic called it the single worst pixel in
// the shot set. The face now actually reads, outside-in: painted rim edge ->
// dark recessed annulus -> PROUD dished steel cone -> raised hub drum + cap
// -> dark bolt heads standing on the dish. Returns { body, dark } geometry
// so the recess/bolts render in dark steel against the worn-steel body
// (steel/dark albedo, not hull camo — r8 critique).
function idlerGeo(
  r: number,
  w: number,
  seg: number,
  pattern: WheelPattern | null = null,
): { body: THREE.BufferGeometry; dark: THREE.BufferGeometry } {
  const body: THREE.BufferGeometry[] = [];
  const dark: THREE.BufferGeometry[] = [];
  const ringSeg = Math.max(12, seg - 8);
  // r5 track-gate rework ("both track wraps are hollow — the track circles a
  // void"): the old face put the RIM BAND *and* a full-radius annulus in the
  // near-black steel material, so from any garage/closeup angle the wrap
  // read as a ring of daylight around a small dished cone. The face is now a
  // SOLID painted dished wheel that fills the wrap out to the band's inner
  // face: full-width painted drum core + near-full-radius dished cones, with
  // dark kept to a slim worn contact rim, round lightening holes and bolts.
  // True open rim rings on both faces. The former full-radius dark cylinder
  // sat proud of the dish and turned every idler into a blank black plate.
  const hD = Math.max(0.05, r * 0.16);                   // dish proudness
  for (const side of [-1, 1]) {
    dark.push(xform(torus(r * 0.91, r * 0.065, ringSeg, 4),
      side * (w * 0.40 + hD * 0.78), 0, 0, 0, 0, Math.PI / 2));
  }
  body.push(cylX(r * 0.97, w * 0.80, seg));              // solid painted drum core
  for (const s of [-1, 1]) {
    body.push(xform(
      cylX(s < 0 ? r * 0.34 : r * 0.94, hD, seg, s < 0 ? r * 0.94 : r * 0.34),
      s * (w * 0.40 + hD / 2), 0, 0));                   // proud dished cone face
  }
  body.push(cylX(r * 0.26, w + hD * 1.6, 14));           // raised hub drum
  body.push(cylX(r * 0.15, w + hD * 2.1, 10));           // hub cap
  if (pattern?.motif === 'rib' || pattern?.motif === 'spoke'
    || pattern?.motif === 'solid-spoke') {
    radialRibs(body, r, w, pattern.pockets || 6, 0.23, 0.79,
      pattern.motif === 'spoke' ? 0.15 : 0.11, 1.20, 0.08);
  }
  // r7b DE-STAR (Sherman "star-toothed wheel at the rear" misread): the six
  // BIG dark holes at 0.56 r left green lobes between them that rendered as
  // a 6-point drive star at garage range — the critic concluded rear drive.
  // Idlers keep ROUND lightening holes but small and tucked toward the hub
  // so the face reads as a plain dished wheel, unmistakably NOT a sprocket.
  const holeCount = pattern?.idlerHoles ?? 8;
  for (let k = 0; k < holeCount; k++) {
    const a = (k / holeCount) * Math.PI * 2 + 0.35;
    dark.push(xform(cylX(r * 0.085, w * 0.9 + hD * 2.5, 8),
      0, Math.sin(a) * r * 0.48, Math.cos(a) * r * 0.48));
  }
  const boltCount = pattern?.endFasteners ?? 8;
  // Keep the heads on the exposed dish, outside the raised hub's 0.26r
  // footprint. A fixed 22 mm head crossed that edge on small idlers and
  // competed with the hub cap in the same plane. Preserve the flush plane.
  const boltRadius = Math.min(0.022, r * 0.035);
  for (let k = 0; k < boltCount; k++) {                  // dark bolt heads on the dish
    const a = (k / boltCount) * Math.PI * 2 + 0.2;
    // Fleet lane round 1 (2026-10-07): the heads stand 6 mm proud of the hub drum's end face. Ending in its plane,
    // each overlapped the drum's cap disc (r 0.26·r vs heads at 0.30·r ± 22 mm): two coplanar filled caps that fought
    // in depth on every idler (the inherited fleetPass circularCapOverlap red, 157 hulls at LOW).
    // and on a small idler (or a many-bolt pattern) the heads keep a gap: neighbours at 0.30·r used to overlap
    // edge to edge in one plane (Leopard 2A6 UA's front idler).
    // (push 7 RC: main's a28e4d8e6 bounds the head by the dish, boltRadius above; the head takes the smaller of the two)
    const headR = Math.min(boltRadius, (Math.PI * 2 * r * 0.30 / boltCount) * 0.42);
    dark.push(xform(cylX(headR, w + hD * 1.6 + 0.012, 6),
      0, Math.sin(a) * r * 0.30, Math.cos(a) * r * 0.30));
  }
  return { body: mergeAll(body), dark: mergeAll(dark) };
}

// One batched ring of tapered square-pyramid engagement teeth: six triangles
// per tooth versus the old stacked root-block + tip-cap's twenty-four. All
// stations are authored into one geometry so pitch accuracy also removes the
// old per-tooth construction/merge overhead.
function sprocketTeethGeo(
  width: number,
  height: number,
  rootDepth: number,
  count: number,
  rootR: number,
  tipR: number,
  offsets: readonly number[],
  phase: number,
): THREE.BufferGeometry {
  const hx = width / 2;
  const hy = height / 2;
  const rootZ = rootDepth / 2;
  const positions: number[] = [];
  const indices: number[] = [];
  const local: Array<[number, number, number]> = [
    [-hx, -hy, -rootZ], [hx, -hy, -rootZ], [hx, -hy, rootZ], [-hx, -hy, rootZ],
    [0, hy, 0],
  ];
  const faces = [
    0, 3, 2, 0, 2, 1,
    0, 1, 4, 1, 2, 4, 2, 3, 4, 3, 0, 4,
  ];
  const mid = (rootR + tipR) / 2;
  for (const offsetX of offsets) {
    for (let tooth = 0; tooth < count; tooth++) {
      const angle = (tooth / count) * Math.PI * 2 + phase;
      const rotationX = Math.PI / 2 - angle;
      const sinX = Math.sin(rotationX);
      const cosX = Math.cos(rotationX);
      const translateY = Math.sin(angle) * mid;
      const translateZ = Math.cos(angle) * mid;
      const vertexBase = positions.length / 3;
      for (const [x, y, z] of local) {
        positions.push(
          x + offsetX,
          y * cosX - z * sinX + translateY,
          y * sinX + z * cosX + translateZ,
        );
      }
      for (const index of faces) indices.push(vertexBase + index);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(
    new Array((positions.length / 3) * 2).fill(0), 2,
  ));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

// Drive sprocket (r9 rework, same hard fail as the idler): the tan-painted
// tooth boxes poking through the band read as stray rods and the rim plates
// as flat discs. Now { body, dark }: worn-steel dished rim plates with a dark
// recessed core, dark teeth (they read as link engagement, not camo spikes),
// dark bolt ring, raised hub. `toothOuter` is the band outer radius
// (r + CLEAR + trackTh/2) supplied by the caller; tips stay a hair proud.
function sprocketGeo(
  r: number,
  w: number,
  seg: number,
  _teeth = 12,
  toothOuter: number | null = null,
  linkM = 0.165,
  ringSpan: number | null = null,
  pattern: WheelPattern | null = null,
  includeTeeth = true,
  engagementRadius: number | null = null,
  stock: RunningGearConfig['sprocketStockGeometry'] = undefined,
): {
  body: THREE.BufferGeometry;
  dark: THREE.BufferGeometry;
  toothCount: number;
  toothPitchRadius: number;
  leftBody?: THREE.BufferGeometry;
  leftDark?: THREE.BufferGeometry;
} {
  // r7b TOOTHED-RING REBUILD (hard critique on both judged WWII closeups AND
  // the Sherman drive-end misread): the r5 "teeth hidden just inside the
  // band" compromise rendered the drive end as a FLAT TOOTHLESS PAINTED DISC
  // from every side view — indistinguishable from the idler, so front-drive
  // vehicles read rear-drive. Real sprockets carry TWO TOOTHED CARRIER RINGS
  // with the track running between them; from the side the outer ring's
  // teeth visibly overlap the link run. Rebuild:
  //  - the two carrier rings move to the BAND EDGES (outer face a hair proud
  //    of the band side, so they read over the links, never inside them);
  //  - teeth are radially TAPERED wedges reaching the band's OUTER face
  //    (toothOuter), spaced at the LINK PITCH so sprocket rotation stays
  //    visually registered with the pad stream (both advance by `scroll`);
  //  - tooth + ring recess render dark steel against the painted drum.
  const tipR = (toothOuter ?? r * 1.12) + 0.006;
  const rootR = Math.max(r * 0.72, tipR - Math.max(0.11, r * 0.30));
  // Count engagement pockets from the exact shoe pitch. Small terminal
  // wheels legitimately engage fewer links; the old cosmetic minimum of ten
  // invented intermediate teeth that could never register with the chain.
  // Angular cadence follows the belt centreline wrapped around the drive,
  // not the midpoint of the cosmetic tooth mesh. Those radii intentionally
  // differ on profiles with proud drive hardware or an authored `trackR`.
  const pitchRadius = engagementRadius ?? (rootR + tipR) / 2;
  const n = Math.max(4, Math.round((Math.PI * 2 * pitchRadius) / linkM));
  const pitchArc = (Math.PI * (rootR + tipR)) / n;       // circumferential pitch at mid
  const toothPhase = Math.PI / 2;                         // link zero is top dead centre
  const body: THREE.BufferGeometry[] = stock ? [stock.body] : [cylX(r * 0.88, w * 0.80, seg)];
  const dark: THREE.BufferGeometry[] = stock ? [stock.dark] : [];
  const leftBody = stock ? mirrorSprocketStock(stock.body) : null;
  const leftDark = stock ? [mirrorSprocketStock(stock.dark)] : null;
  const ringSeg = Math.max(12, seg - 8);
  if (!stock) {
    body.push(cylX(r * 0.30, w * 1.14, 12));             // hub
    body.push(cylX(r * 0.17, w * 1.26, 10));             // hub cap
  }
  const span = ringSpan ?? w;                            // rings ride the BAND edges
  const ringOffsets = [-(span / 2) * 0.99, (span / 2) * 0.99];
  for (const off of stock ? [] : ringOffsets) {
    // Open carrier rings expose the central drum and hub. These used to be
    // full discs at the band edges, which visually erased the entire wheel.
    body.push(xform(torus(r * 0.84, r * 0.10, ringSeg, 4), off, 0, 0, 0, 0, Math.PI / 2));
    dark.push(xform(torus(r * 0.69, r * 0.055, ringSeg, 4), off, 0, 0, 0, 0, Math.PI / 2));
  }
  if (includeTeeth) {
    const engagement = sprocketTeethGeo(w * 0.13, tipR - rootR, pitchArc * 0.46,
      n, rootR, tipR, ringOffsets, toothPhase);
    dark.push(engagement);
    // Symmetric teeth keep their exact generated diagonals and normals.
    leftDark?.push(engagement.clone());
  }
  const boltCount = pattern?.endFasteners ?? 8;
  for (let k = 0; k < (stock ? 0 : boltCount); k++) {     // dark bolt ring on the hub boss
    const a = (k / boltCount) * Math.PI * 2;
    // fleet lane round 1: neighbouring heads never overlap in their shared end plane (see idlerGeo)
    const headR = Math.min(0.02, (Math.PI * 2 * r * 0.44 / boltCount) * 0.42);
    dark.push(xform(cylX(headR, w * 1.06, 6),
      0, Math.sin(a) * r * 0.44, Math.cos(a) * r * 0.44));
  }
  const mergedBody = mergeAll(body), mergedDark = mergeAll(dark);
  // mergeAll disposes nonindexed inputs, but creates temporary flat copies
  // for indexed input. The transferred source originals still belong here.
  if (stock?.body.index) stock.body.dispose();
  if (stock?.dark.index) stock.dark.dispose();
  return {
    body: mergedBody,
    dark: mergedDark,
    toothCount: includeTeeth ? n : 0,
    toothPitchRadius: pitchRadius,
    ...(leftBody && leftDark ? { leftBody, leftDark: mergeAll(leftDark) } : {}),
  };
}

// ---------------------------------------------------------------------------
// Running gear: instanced road wheels + rollers, per-side sprocket/idler meshes,
// and the two scrolling track bands.
// ---------------------------------------------------------------------------
const TRACK_SHOE_SIMPLIFIED_DIST_M = 55;

function simplifiedTrackShoeGeometry(
  trackW: number,
  pitch: number,
  pattern: DimensionedTrackPattern,
  radialScale = 1,
  widthScale = 1,
  section?: TrackLinkCrossSection,
  pinCapOuter: number | null = null,
): THREE.BufferGeometry {
  // At this distance one shoe spans only a handful of pixels. Retain its
  // authored pitch, width, pad depth and grouser peak so the track silhouette
  // and deterministic per-link color cadence remain intact. Guide horns,
  // split-pad gaps, pins and family-specific rib layouts stay on the exact
  // close level, where they are actually resolvable.
  const padW = trackPadRecipeWidth(trackW, section);
  const pad = shoeBox(padW * 0.97, pattern.padHeight, pitch * pattern.padCoverage);
  const grouserPeakScale = pattern.surface === 'heavy-chevron'
    ? 1.08 : pattern.surface === 'open-chevron' ? 1.04 : 1;
  const grouserHeight = pattern.grouserHeight * grouserPeakScale;
  const grouser = xform(
    shoeBox(padW * 0.86, grouserHeight, pitch * 0.14, [SHOE_BOX_BOTTOM]),
    0, pattern.padHeight / 2 + grouserHeight / 2, 0,
  );
  const parts = [pad, grouser];
  // A measured, narrower pad needs its physical connectors at both levels:
  // the empty lateral intervals must not become a continuous wide LOD slab.
  if (section) appendTrackShoePins({parts, trackW, pitch, padH: pattern.padHeight,
    grouserH: pattern.grouserHeight}, pattern, pinCapOuter, section);
  const geometry = mergeAll(parts);
  if (radialScale !== 1) geometry.scale(1, radialScale, 1);
  if (widthScale !== 1) geometry.scale(widthScale, 1, 1);
  return geometry;
}

function appendTrackShoeStructure(assembly: TrackShoeAssembly, pattern: DimensionedTrackPattern): void {
  const { trackW, pitch, padH } = assembly;
  const shoulderLift = pattern.shoulderHeight;
  for (const side of [-1, 1]) {
    appendTrackShoeBox(assembly, trackW * 0.085, shoulderLift, pitch * 0.80,
      side * trackW * 0.442, padH / 2 + shoulderLift / 2, 0, 0,
      [SHOE_BOX_BOTTOM]);
  }
  const webH = pattern.webHeight;
  appendTrackShoeBox(assembly, trackW * 0.78, webH, pitch * pattern.webDepth,
    0, -(padH + webH) / 2 + 0.004, 0, 0, [SHOE_BOX_TOP]);

  const hornH = pattern.hornHeight;
  const hornBaseH = hornH * 0.58;
  const hornTipH = hornH - hornBaseH;
  const hornBaseY = -(padH / 2 + webH + hornBaseH / 2 - 0.006);
  appendTrackShoeBox(assembly, Math.min(trackW * 0.16, 0.082), hornBaseH, pitch * 0.34,
    0, hornBaseY, 0, 0, [SHOE_BOX_TOP]);
  appendTrackShoeBox(assembly, Math.min(trackW * 0.09, 0.046), hornTipH, pitch * 0.21,
    0, hornBaseY - hornBaseH / 2 - hornTipH / 2, 0, 0, [SHOE_BOX_TOP]);
}

function appendTrackShoePins(
  assembly: TrackShoeAssembly,
  pattern: DimensionedTrackPattern,
  pinCapOuter: number | null,
  section?: TrackLinkCrossSection,
): void {
  if (pattern.pinStyle !== 'end-caps') return;
  const { trackW, pitch, padH, parts } = assembly;
  const outer = pinCapOuter ?? trackW * 0.48;
  const capLength = section?.pinCapLengthM ?? Math.min(0.058, trackW * 0.15);
  const capX = Math.max(0, outer - capLength / 2);
  const pinY = pattern.pinCentreY ?? -(padH / 2 + pattern.webHeight * 0.38);
  const halfSpacing = section?.pinHalfSpacingM ?? pitch * .30;
  if (section && (section.connectorDepthM > pitch || halfSpacing >= pitch / 2))
    throw new RangeError('Native track-link connector exceeds its physical pitch');
  for (const side of [-1, 1] as const) {
    if (section) appendTrackShoeBox(assembly,
      section.connectorOuterM - section.connectorInnerM,
      section.connectorHeightM, section.connectorDepthM,
      side * (section.connectorOuterM + section.connectorInnerM) / 2,
      pinY + section.connectorCentreYDeltaM);
    for (const z of [-halfSpacing, halfSpacing]) {
      parts.push(xform(
        // Measured Leclerc connectors expose an inward crescent, so retain
        // both physical caps. Eight sides preserve the cardinal envelope and
        // remove 64 triangles per shoe versus four 12-sided cylinders, at
        // both near and far levels. Legacy uncross-sectioned shoes are exact.
        section ? xform(new THREE.CylinderGeometry(pattern.pinRadius, pattern.pinRadius,
          capLength, 8), 0, 0, 0, 0, 0, Math.PI / 2)
          : oneCappedCylinderX(pattern.pinRadius, capLength, 6, side),
        side * capX, pinY, z,
      ));
    }
  }
}

// Fleet lane round 1 (2026-10-07; media wave m1 and the owner's X-standard track ask: "track runs drawn as smooth grey
// slabs with no links"): one shoe colour per link made the run one tone, so links only separated where a shadow fell.
// Each shoe now carries a worn-steel read in its own vertex colours, multiplied with the per-link palette: the link
// ends that face the next shoe across the gap fall dark, the inner web and guide stay in shadow tone, and the outward
// contact face is road-polished on all-steel shoes (crests a third brighter; round 2: the 1.7x crests read as pale
// planks) or dark rubber on padded ones (steel shoulders brighter). Geometry and the instance palette are unchanged; the shoe material reads the colours (vertexColors).
const RUBBER_PAD_SURFACES = new Set(['paired-pad', 'rubber-block', 'split-chevron', 'fine-rib', 'staggered-rib']);
function bakeTrackShoeWear(geometry: THREE.BufferGeometry, pattern: { surface?: string }): void {
  if (geometry.getAttribute('color')) return;
  if (!geometry.getAttribute('normal')) geometry.computeVertexNormals();
  const position = geometry.getAttribute('position'), normal = geometry.getAttribute('normal');
  if (!position || !normal) return;
  geometry.computeBoundingBox();
  const box = geometry.boundingBox;
  if (!box) return;
  const y0 = box.min.y, span = Math.max(box.max.y - y0, 1e-6);
  const halfW = Math.max(box.max.x, -box.min.x, 1e-6);
  const rubber = RUBBER_PAD_SURFACES.has(String(pattern.surface || ''));
  const colors = new Float32Array(position.count * 3);
  for (let i = 0; i < position.count; i++) {
    const h = (position.getY(i) - y0) / span; // 0 at the guide tips (inward), 1 at the crests (outward)
    const ny = normal.getY(i), nx = Math.abs(normal.getX(i)), nz = Math.abs(normal.getZ(i));
    const outer = Math.abs(position.getX(i)) / halfW;
    let k = 0.62 + 0.38 * h;
    let warm = 0;
    if (ny > 0.55) {
      const crest = Math.min(1, Math.max(0, (h - 0.55) / 0.45));
      if (!rubber) { k *= 1 + 0.32 * crest * crest; warm = crest; }
      else if (outer > 0.82) { k *= 1 + 0.35 * crest; warm = 0.5 * crest; }
      else k *= 1 - 0.18 * crest;
    }
    if (nz > 0.55) k *= 0.58;
    else if (nx > 0.55) k *= rubber && outer > 0.82 ? 1.08 : 0.86;
    colors[i * 3] = k * (1 + 0.05 * warm);
    colors[i * 3 + 1] = k;
    colors[i * 3 + 2] = k * (1 - 0.06 * warm);
  }
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
}

function trackShoeGeometry(
  trackW: number,
  pitch: number,
  pattern: DimensionedTrackPattern,
  pinCapOuter: number | null = null,
  radialScale = 1,
  widthScale = 1,
  section?: TrackLinkCrossSection,
): THREE.BufferGeometry {
  // Every family is authored into ONE geometry and instantiated on ONE
  // closed course. Surface casting, connector web, transverse pins and guide
  // horn remain mechanically distinct within that shoe, but none can become
  // an independently offset or differently animated second track layer.
  const parts: THREE.BufferGeometry[] = [];
  const assembly: TrackShoeAssembly = {
    parts,
    trackW: trackPadRecipeWidth(trackW, section),
    pitch,
    padH: pattern.padHeight,
    grouserH: pattern.grouserHeight,
  };
  appendTrackShoePad(assembly, pattern);
  appendTrackShoeSurface(assembly, pattern);

  // Raised shoulders and a shallow central web keep the shoe legible from
  // oblique angles without recreating the old full-length lower rails.
  // The center guide is a two-stage tooth between paired wheel discs. It is
  // deliberately centered: side connector rails were the visual source of
  // the historical parallel-course bug.
  appendTrackShoeStructure(assembly, pattern);
  appendTrackShoePins(section ? {...assembly, trackW} : assembly, pattern, pinCapOuter, section);

  const geometry = mergeAll(parts);
  if (radialScale !== 1) geometry.scale(1, radialScale, 1);
  if (widthScale !== 1) geometry.scale(widthScale, 1, 1);
  return geometry;
}

function runningGearArmGeometry(
  dimensions: Readonly<SuspensionDimensions> | undefined,
  width: number, height: number, pattern: SuspensionPattern,
): THREE.BufferGeometry {
  if(dimensions?.armHeightM!==undefined) {
    return dimensionedSuspensionArm(width,dimensions.armHeightM,
      dimensions.armAxleHeightM??dimensions.armHeightM,dimensions.armAxialShearM);
  }
  return xform(cylZ(.5*pattern.wheelEndTaper,1,pattern.armSegments,.5),
    0,0,0,0,0,0,[width,height,1]);
}

/**
 * The span trackLoopPoints lays a generated loop's ground run over where an end has no road-wheel wrap (the profiles'
 * contactZF/ZR, else half a road wheel's radius past the outer axles). It shapes the band and publishes nothing: the
 * published contact is read off the drawn band (bandGroundContact).
 */
function runningGearContactPatch(
  wheelZs: readonly number[],
  wheelR: number,
  cfg: Pick<RunningGearConfig, 'contactZF' | 'contactZR' | 'containRearRoadWheel'> = {},
): TrackContactSpan {
  const rearRoadZ = Math.min(...wheelZs);
  const frontRoadZ = Math.max(...wheelZs);
  let zF = cfg.contactZF ?? frontRoadZ + wheelR * 0.5;
  let zR = cfg.contactZR ?? rearRoadZ - wheelR * 0.5;
  // Some source-fitted contact pins predate the larger road-wheel passes.
  // Once a rear wheel grows past that old departure knee, its aft quadrant
  // escapes behind the rising tread run. Opt affected families into a
  // mechanical lower bound: the loaded course must reach at least halfway
  // around the last wheel before it climbs toward the final drive.
  if (cfg.containRearRoadWheel) zR = Math.min(zR, rearRoadZ - wheelR * 0.5);
  return { zF, zR };
}

/** The lowest height (y) of a closed band loop's centreline where it crosses `z`: its lower run, not its return run. */
function trackBandLowestY(pts: readonly TrackPoint[], z: number): number {
  let best = Infinity;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length];
    if ((a[0] - z) * (b[0] - z) > 0) continue; // segment doesn't cross z
    const dz = b[0] - a[0];
    const y = Math.abs(dz) < 1e-6
      ? Math.min(a[1], b[1])
      : a[1] + (b[1] - a[1]) * ((z - a[0]) / dz);
    if (y < best) best = y;
  }
  return best;
}

/**
 * The band's ground contact (physics lane round 8; the coordinator's ruling of 2026-10-04 on the track contact): the
 * published flat run ends where the drawn band leaves the ground, front and rear, read off the band's own loop. The loop
 * is its centreline, the same on every render tier; its lowest line is the ground run, and each end of the contact is
 * where the band past that run has risen BAND_GROUND_CONTACT_TOL_M above it (the loop's lower run, interpolated). The
 * tolerance is the depth a loaded track presses into firm ground, and where the fleet's default span always ended: half
 * an end road wheel's radius past its axle, the band 3.6-4.8 cm up the wheel there. The profiles' pinned contactZF/ZR
 * defined the published run whatever the band became after its rebuilds: the T-90M's ran 0.75 m past its drawn ground
 * contact at the front (the band 0.38 m up there) and 0.45 m at the rear, so the movement solve carried the hull on track
 * that was not drawn; 27 tanks' runs reached more than 15 cm past theirs and 6 fell more than 15 cm short.
 */
const BAND_GROUND_CONTACT_TOL_M = 0.04;
/** The step the band is read out along from its ground run before the crossing is bisected (m). */
const BAND_GROUND_CONTACT_SCAN_M = 0.005;
function bandGroundContact(pts: readonly TrackPoint[]): TrackContactSpan & { groundY: number } {
  let groundY = Infinity, lowZ = Infinity, highZ = -Infinity;
  for (const [z, y] of pts) {
    if (y < groundY) groundY = y;
    if (z < lowZ) lowZ = z;
    if (z > highZ) highZ = z;
  }
  let runF = -Infinity, runR = Infinity;
  for (const [z, y] of pts) {
    if (y > groundY + 1e-6) continue;
    if (z > runF) runF = z;
    if (z < runR) runR = z;
  }
  const leaveHeight = groundY + BAND_GROUND_CONTACT_TOL_M;
  return { zF: bandLeaveZ(pts, runF, highZ, leaveHeight), zR: bandLeaveZ(pts, runR, lowZ, leaveHeight), groundY };
}

/** From `from` out toward the loop's end at `to`: where the band's lower run first rises to `height`, bisected. */
function bandLeaveZ(pts: readonly TrackPoint[], from: number, to: number, height: number): number {
  const dir = to > from ? 1 : -1;
  let inside = from;
  while ((to - inside) * dir > 0) {
    const next = (to - inside) * dir > BAND_GROUND_CONTACT_SCAN_M ? inside + dir * BAND_GROUND_CONTACT_SCAN_M : to;
    if (trackBandLowestY(pts, next) >= height) {
      let outside = next;
      for (let step = 0; step < 24; step++) {
        const mid = 0.5 * (inside + outside);
        if (trackBandLowestY(pts, mid) >= height) outside = mid;
        else inside = mid;
      }
      return 0.5 * (inside + outside);
    }
    inside = next;
  }
  return to;
}

/** The highest end rise the contact publishes, over the end-rise run it is read at (dzM): 0.35 m at the fleet's 0.4. */
const BAND_END_RISE_MAX_PER_M = 0.35 / 0.4;
const BAND_END_RISE_MIN_M = 0.02;
/**
 * The published track contact read off the bands as the finished build draws them (round 8): each running-gear band's
 * ground contact (bandGroundContact on its course), moved with the side-station bake that re-lays that side's band about
 * its own outer road wheels (their offsets from the course's stations, front and rear), then carried into the tank's
 * frame through the band's own transform and every one above it. So a profile that moves, scales or replaces its running
 * gear after building it publishes the contact it draws: the MBT-70 shifts its bands 0.14 m and shortens them 6 % after
 * the build, the Namer scales them 2.4 % shorter, and the T-90M rebuilds its hull and gear with the replaced unit left in
 * the gear's union, the old pinned span with it. The bands of both sides and of several units take their union, as
 * registerGearUnit's contact does. The end rise is read off the bands at the gear's end-rise run past each end (dzM,
 * scaled with the hull where a profile scales it).
 */
function drawnBandContact(
  root: THREE.Object3D, endRiseRunM: number,
): { halfLenM: number; zCenterM: number; endRise: { dzM: number; frontM: number; rearM: number }; support?: TrackSupportSpan } | null {
  root.updateMatrixWorld(true);
  const toRoot = new THREE.Matrix4();
  const rootInverse = new THREE.Matrix4().copy(root.matrixWorld).invert();
  const point = new THREE.Vector3();
  const scale = new THREE.Vector3();
  let front = -Infinity, rear = Infinity, groundY = Infinity;
  let riseFront = Infinity, riseRear = Infinity, bands = 0;
  // 279: the support span (TrackContactReceipt.support). A raised outer road wheel (endRoadWheels liftM) stands its foot
  // above the ground run, so the contact ends short of it; its springs still carry the hull the moment the ground reaches
  // it, so the support run reaches past it as far as past any seated end wheel: where the band rises the contact
  // tolerance over that wheel's own foot.
  let supportFront = -Infinity, supportRear = Infinity, supportRiseFront = Infinity, supportRiseRear = Infinity, raised = false;
  root.traverse((object) => {
    const pts = object.userData?.trackLoopPoints as readonly TrackPoint[] | undefined;
    if (!Array.isArray(pts) || pts.length < 4) return;
    toRoot.multiplyMatrices(rootInverse, object.matrixWorld);
    scale.setFromMatrixScale(toRoot);
    const offsets = object.userData.trackLoopEndOffsetsM as { front?: number; rear?: number } | undefined;
    const contact = bandGroundContact(pts);
    const runLocal = endRiseRunM / (scale.z || 1);
    const riseAt = (z: number): number => (trackBandLowestY(pts, z) - contact.groundY) * scale.y;
    riseFront = Math.min(riseFront, riseAt(contact.zF + runLocal));
    riseRear = Math.min(riseRear, riseAt(contact.zR - runLocal));
    point.set(0, contact.groundY, contact.zF + (offsets?.front ?? 0)).applyMatrix4(toRoot);
    front = Math.max(front, point.z);
    groundY = Math.min(groundY, point.y);
    point.set(0, contact.groundY, contact.zR + (offsets?.rear ?? 0)).applyMatrix4(toRoot);
    rear = Math.min(rear, point.z);
    const raisedEnds = object.userData.trackLoopRaisedEndZs as { front: number | null; rear: number | null } | undefined;
    let zF = contact.zF, zR = contact.zR;
    if (raisedEnds) {
      raised = true;
      let lowZ = Infinity, highZ = -Infinity;
      for (const [z] of pts) { if (z < lowZ) lowZ = z; if (z > highZ) highZ = z; }
      const past = (z: number, to: number): number => bandLeaveZ(pts, z, to, trackBandLowestY(pts, z) + BAND_GROUND_CONTACT_TOL_M);
      if (raisedEnds.front != null) zF = Math.max(zF, past(raisedEnds.front, highZ));
      if (raisedEnds.rear != null) zR = Math.min(zR, past(raisedEnds.rear, lowZ));
    }
    supportRiseFront = Math.min(supportRiseFront, riseAt(zF + runLocal));
    supportRiseRear = Math.min(supportRiseRear, riseAt(zR - runLocal));
    point.set(0, contact.groundY, zF + (offsets?.front ?? 0)).applyMatrix4(toRoot);
    supportFront = Math.max(supportFront, point.z);
    point.set(0, contact.groundY, zR + (offsets?.rear ?? 0)).applyMatrix4(toRoot);
    supportRear = Math.min(supportRear, point.z);
    bands++;
  });
  if (!bands) return null;
  const clampRise = (rise: number): number => (Number.isFinite(rise)
    ? Math.min(BAND_END_RISE_MAX_PER_M * endRiseRunM, Math.max(BAND_END_RISE_MIN_M, rise))
    : BAND_END_RISE_MAX_PER_M * endRiseRunM);
  const drawn = {
    halfLenM: (front - rear) / 2,
    zCenterM: (front + rear) / 2,
    endRise: { dzM: endRiseRunM, frontM: clampRise(riseFront), rearM: clampRise(riseRear) },
  };
  // published only where it differs: every tank whose outer road wheels sit at the common seat keeps one span
  if (!raised || (Math.abs(supportFront - front) < 1e-4 && Math.abs(supportRear - rear) < 1e-4)) return drawn;
  return {
    ...drawn,
    support: {
      halfLenM: (supportFront - supportRear) / 2,
      zCenterM: (supportFront + supportRear) / 2,
      endRise: { dzM: endRiseRunM, frontM: clampRise(supportRiseFront), rearM: clampRise(supportRiseRear) },
    },
  };
}

function trackCourseSupports(
  rollers: GearEndpoint[],
  rollerR: number,
  trackTh: number,
  wheelZs: number[],
  wheelY: number,
  wheelR: number,
  layers: number[][] | null,
  wheelYs?: readonly number[],
): Array<{ z: number; y: number }> {
  if (rollers.length) {
    return rollers.map((roller) => ({
      z: roller.z,
      y: roller.y + (roller.r ?? rollerR) + trackTh / 2,
    }));
  }
  const maxOffset = layers ? Math.max(...layers.flat()) : 0;
  return wheelZs
    .map((z, index) => ({ z, y: (wheelYs?.[index] ?? wheelY) + wheelR + trackTh / 2 - 0.02 }))
    .filter((_point, index) => !layers || layers[index % layers.length].includes(maxOffset));
}

function orderedTrackEndpoints(
  sprocket: GearEndpoint,
  idler: GearEndpoint,
): { frontEnd: GearEndpoint; rearEnd: GearEndpoint } {
  const frontRaw = sprocket.z >= idler.z ? sprocket : idler;
  const rearRaw = sprocket.z >= idler.z ? idler : sprocket;
  return {
    frontEnd: { ...frontRaw, r: frontRaw.trackR ?? frontRaw.r, rimR: frontRaw.rimR ?? frontRaw.r },
    rearEnd: { ...rearRaw, r: rearRaw.trackR ?? rearRaw.r, rimR: rearRaw.rimR ?? rearRaw.r },
  };
}

function dedupeTrackLoopPoints(points: TrackPoint[]): void {
  for (let index = points.length - 1; index > 0; index--) {
    const point = points[index];
    const previous = points[index - 1];
    if (Math.abs(point[0] - previous[0]) < 1e-7
        && Math.abs(point[1] - previous[1]) < 1e-7) {
      points.splice(index, 1);
    }
  }
}

function orientTrackCourseClockwise(points: TrackPoint[]): void {
  let doubledArea = 0;
  for (let index = 0; index < points.length; index++) {
    const point = points[index];
    const next = points[(index + 1) % points.length];
    doubledArea += point[0] * next[1] - next[0] * point[1];
  }
  if (doubledArea > 0) points.reverse();
}

function loadedRunStations(
  wheelZs: number[],
  segmentStartZ: number,
  segmentEndZ: number,
): number[] {
  const lowZ = Math.min(segmentStartZ, segmentEndZ);
  const highZ = Math.max(segmentStartZ, segmentEndZ);
  const wheelMinZ = Math.min(...wheelZs);
  const wheelMaxZ = Math.max(...wheelZs);
  // 2026-09-17: flank stations every 0.05 m out to ±0.2 m around every axle. With one vertex per axle the
  // loaded-run fit could only translate whole spans, so a drooping wheel dragged its neighbours' band down
  // with it (4–6 cm of daylight under the Tiger's 0.3 m-spaced wheels); with 5 cm stations the band and
  // the rigid shoes riding it can follow the tire circle (chord sagitta ≤ 1 mm on a 0.3 m tire).
  const flank = wheelZs.flatMap((z) => [-0.2, -0.15, -0.1, -0.05, 0.05, 0.1, 0.15, 0.2].map((d) => z + d));
  return [...new Set([...wheelZs, ...flank, wheelMinZ - 0.5, wheelMaxZ + 0.5].map((z) => Math.round(z * 1e5) / 1e5))]
    .filter((z) => z > lowZ + 1e-5 && z < highZ - 1e-5)
    .sort((first, second) => segmentEndZ > segmentStartZ
      ? first - second
      : second - first);
}

/**
 * Ramp stations (2026-09-17): a straight ramp from the loaded run (or from a road-wheel wrap arc) up to an
 * end-wheel wrap has no vertices, so when the outer road wheel droops the fixed-to-dropped chord slices
 * through its tire (Challenger 3 at full droop: 11 mm; Type 10 X shoes 5 cm). Subdividing every long lower-half
 * piece into ≤ 0.1 m stations lets the loaded-run fit bend the ramp around the tire. Straight pieces keep the
 * loop length, so shoe counts do not move.
 */
function subdivideLoadedRamps(points: TrackPoint[], _botY: number, ceilingY: number, maxPieceM = 0.1): void {
  for (let index = 0; index < points.length; index++) {
    const point = points[index];
    const next = points[(index + 1) % points.length];
    // every long straight piece of the lower half (below the wheel tops): ramps from the flat run or from a
    // road-wheel wrap arc up to the end-wheel wraps — the tangent ramp leaving a dropped tire must be able to
    // bend further around it
    if (point[1] > ceilingY && next[1] > ceilingY) continue;
    const length = Math.hypot(next[0] - point[0], next[1] - point[1]);
    if (length <= maxPieceM * 1.2) continue;
    const pieces = Math.ceil(length / maxPieceM);
    const inserted: TrackPoint[] = [];
    for (let k = 1; k < pieces; k++) {
      const t = k / pieces;
      inserted.push([point[0] + (next[0] - point[0]) * t, point[1] + (next[1] - point[1]) * t]);
    }
    points.splice(index + 1, 0, ...inserted);
    index += inserted.length;
  }
}

function insertLoadedRunStations(
  points: TrackPoint[],
  wheelZs: number[],
  botY: number,
): void {
  for (let index = 0; index < points.length; index++) {
    const point = points[index];
    const next = points[(index + 1) % points.length];
    if (Math.abs(point[1] - botY) > 1e-6 || Math.abs(next[1] - botY) > 1e-6) {
      continue;
    }
    const stations = loadedRunStations(wheelZs, point[0], next[0]);
    if (!stations.length) continue;
    points.splice(index + 1, 0, ...stations.map((z): TrackPoint => [z, botY]));
    index += stations.length;
  }
}

/**
 * 2026-10-23 (240; type10TrackReseat: the roller-carried sag lengthened the TK-X's upper run by 1.4 cm, the default
 * phase slid one shoe off the end of the loaded run and 29 of its 30 stood on the ground): the rest-pose distance, in
 * [0, pitch), at which the shoes the course's flat loaded run can carry sit centred on it, a half-pitch or more from
 * each end. The loaded run is the longest stretch of segments at the course's lowest height.
 */
function loadedRunCentredPhase(segments: readonly TrackCourseSegment[], pitchM: number): number {
  let lowY = Infinity;
  for (const segment of segments) lowY = Math.min(lowY, segment.y);
  let best: [number, number] | null = null, run: [number, number] | null = null;
  for (let index = 0; index < segments.length; index++) {
    const segment = segments[index], next = segments[(index + 1) % segments.length];
    if (Math.abs(segment.y - lowY) > 1e-9 || Math.abs(next.y - lowY) > 1e-9) { run = null; continue; }
    run = run ? [run[0], segment.c0 + segment.l] : [segment.c0, segment.c0 + segment.l];
    if (!best || run[1] - run[0] > best[1] - best[0]) best = [run[0], run[1]];
  }
  if (!best) return 0;
  const lengthM = best[1] - best[0];
  const fit = Math.max(1, Math.floor(lengthM / pitchM + 1e-9));
  const first = best[0] + (lengthM - (fit - 1) * pitchM) / 2;
  return ((first % pitchM) + pitchM) % pitchM;
}

function trackCourseSegments(points: TrackPoint[]): {
  segments: TrackCourseSegment[];
  loopLengthM: number;
} {
  const segments: TrackCourseSegment[] = [];
  let loopLengthM = 0;
  for (let index = 0; index < points.length; index++) {
    const point = points[index];
    const next = points[(index + 1) % points.length];
    const deltaZ = next[0] - point[0];
    const deltaY = next[1] - point[1];
    const lengthM = Math.hypot(deltaZ, deltaY) || 1e-6;
    segments.push({
      z: point[0],
      y: point[1],
      tz: deltaZ / lengthM,
      ty: deltaY / lengthM,
      l: lengthM,
      c0: loopLengthM,
    });
    loopLengthM += lengthM;
  }
  return { segments, loopLengthM };
}

/**
 * Resolve the one closed course shared by the belt, shoes, sprocket teeth,
 * hit volume and runtime animation. Keeping this in one receipt prevents a
 * profile-specific shoe pitch from silently drifting against the textured
 * belt or drive teeth.
 */
function buildTrackCourse({
  sprocket, idler, rollers, rollerR, trackTh, topY, botY,
  wheelZs, wheelY, wheelR, wheelYs, layers, cfg,
}: {
  sprocket: GearEndpoint;
  idler: GearEndpoint;
  rollers: GearEndpoint[];
  rollerR: number;
  trackTh: number;
  topY: number;
  botY: number;
  wheelZs: number[];
  wheelY: number;
  wheelR: number;
  /** seated per-station heights (already shifted onto the band face) */
  wheelYs?: readonly number[];
  layers: number[][] | null;
  cfg: RunningGearConfig;
}): TrackCourse {
  const sag = rollers.length ? 0.022 : (cfg.deadSag ?? 0.085);
  const supports = trackCourseSupports(
    rollers, rollerR, trackTh, wheelZs, wheelY, wheelR, layers, wheelYs,
  );

  // trackLoopPoints always receives the geometrically front (+Z) end first;
  // drive location is independent of course winding.
  const { frontEnd, rearEnd } = orderedTrackEndpoints(sprocket, idler);
  const contact = runningGearContactPatch(wheelZs, wheelR, cfg);
  // Outer road wheels for the tangent wrap (2026-09-14). Interleaved rigs carry per-station
  // heights; the wrap uses the real axle of each outer wheel. Opt out with wrapEndRoadWheels:false.
  const endWheels = cfg.wrapEndRoadWheels === false ? null : endRoadWheels(wheelZs, wheelY, wheelR, wheelYs);
  const pts = Array.isArray(cfg.loopPoints) && cfg.loopPoints.length >= 4
    ? cfg.loopPoints.map((p): TrackPoint => [p[0], p[1]])
    : trackLoopPoints({
      idler: { ...frontEnd }, sprocket: { ...rearEnd },
      botY, topY, sag, supports, contact, endWheels,
      wrapClearanceM: trackWrapClearanceM(trackTh),
      frontArcSteps: cfg.frontArcSteps ?? 7,
      rearArcSteps: cfg.rearArcSteps ?? 7,
      tautFrontSpan: cfg.tautFrontSpan ?? false,
      tautRearSpan: cfg.tautRearSpan ?? false,
      smoothRearTopTangent: cfg.smoothRearTopTangent ?? false,
      rollerSag: rollers.length > 0,
      sagFloor: rollers.length ? wheelZs.map((z, index): TrackPoint => [
        z, (wheelYs?.[index] ?? wheelY) + wheelR + trackTh / 2 + 0.02]) : null,
    });

  // Some high-resolution profile courses intentionally join a support point
  // and an end-wheel arc at the same crown. Drop only exact consecutive
  // duplicates for opted-in profiles so the belt never emits a zero-length
  // segment or a stacked pair of shoes at that join.
  if (cfg.dedupeLoopPoints) dedupeTrackLoopPoints(pts);

  // Band normals and shoe orientation use a clockwise (z,y) course.
  orientTrackCourseClockwise(pts);

  // Add articulation vertices to the loaded run at every road-wheel station
  // and at the tension-fade shoulders.
  insertLoadedRunStations(pts, wheelZs, botY);
  subdivideLoadedRamps(pts, botY, wheelY + wheelR);
  if(cfg.trackCarrierWidthStations) {
    validateCarrierSections(cfg.trackCarrierWidthStations,cfg.trackW);
    splitCarrierSections(pts,cfg.trackCarrierWidthStations);
  }

  const { segments, loopLengthM } = trackCourseSegments(pts);
  const shoeCount = Math.max(24, Math.round(loopLengthM / (cfg.linkPitchM ?? 0.165)));
  const shoePitchM = loopLengthM / shoeCount;
  return {
    pts, segments, loopLengthM, shoeCount, shoePitchM,
    textureRepeatM: shoePitchM * TRACK_TEXTURE_LINKS_PER_REPEAT,
    frontEnd, rearEnd,
  };
}

function validateReturnRollerDimensions(cfg: RunningGearConfig): void {
  if(cfg.returnRollerGeometry!==undefined
    &&(!(cfg.returnRollerGeometry instanceof THREE.BufferGeometry)||!cfg.rollers?.length))
    throw new RangeError('Native return-roller geometry requires a buffer and explicit roller stations');
  if (cfg.returnRollerWidthM !== undefined && (!Number.isFinite(cfg.returnRollerWidthM)
    || cfg.returnRollerWidthM <= 0 || cfg.returnRollerWidthM > 1)) {
    throw new RangeError('Native return-roller width must be finite and inside (0, 1] metres');
  }
  if (cfg.returnRollerInsetM !== undefined && (!Number.isFinite(cfg.returnRollerInsetM)
    || cfg.returnRollerInsetM < 0 || cfg.returnRollerInsetM > .5)) {
    throw new RangeError('Native return-roller inset must be finite and inside [0, .5] metres');
  }
  if (cfg.returnRollerOutsetM !== undefined && (!Number.isFinite(cfg.returnRollerOutsetM)
    || cfg.returnRollerOutsetM < 0 || cfg.returnRollerOutsetM > .5)) {
    throw new RangeError('Native return-roller outset must be finite and inside [0, .5] metres');
  }
}

function validateRoadWheelStations(cfg: RunningGearConfig): void {
  for(const zs of[cfg.wheelZsLeftM,cfg.wheelZsRightM])if(zs!==undefined
    &&(!Array.isArray(zs)||zs.length!==cfg.wheelZs.length||!Array.from(zs).every(Number.isFinite)))
    throw new RangeError('Native road-wheel side stations must be finite and match wheelZs');
  if (cfg.wheelYs !== undefined && (!Array.isArray(cfg.wheelYs)
    || cfg.wheelYs.length !== cfg.wheelZs.length
    || !Array.from(cfg.wheelYs).every(Number.isFinite))) {
    throw new RangeError('Native road-wheel heights must be finite and match wheelZs');
  }
  for(const value of[cfg.roadWheelOutsetM,cfg.roadWheelOutsetLeftM,cfg.roadWheelOutsetRightM])
    if(value!==undefined&&!Number.isFinite(value))throw new RangeError('Native road-wheel outset must be finite');
}

function weightedRoadWheelRestY(
  wheels: readonly WheelEntry[], weights: BandWheelWeights, fallbackY: number,
): number {
  const sum = weights.wa + weights.wb;
  if (weights.a < 0 || sum < 1e-8) return fallbackY;
  const secondary = weights.b < 0 ? 0 : wheels[weights.b].y * weights.wb;
  return (wheels[weights.a].y * weights.wa + secondary) / sum;
}

function resolveRoadWheelStations(cfg: RunningGearConfig): {
  wheelYs: number[] | undefined; roadWheelOutsetM: number;
} {
  validateRoadWheelStations(cfg);
  return {
    wheelYs: cfg.wheelYs ? [...cfg.wheelYs] : undefined,
    roadWheelOutsetM: cfg.roadWheelOutsetM ?? 0,
  };
}

function sourceRoadPlacement(cfg:RunningGearConfig,roadWheelOutsetM:number) {
  const sideStations={[-1]:cfg.wheelZsLeftM?[...cfg.wheelZsLeftM]:null,
    [1]:cfg.wheelZsRightM?[...cfg.wheelZsRightM]:null};
  const sideStationReceipt={
    ...(cfg.wheelZsLeftM?{wheelZsLeftM:[...cfg.wheelZsLeftM]}:{}),
    ...(cfg.wheelZsRightM?{wheelZsRightM:[...cfg.wheelZsRightM]}:{}),
  };
  const wheelOutsetForSide=(side:Side):number=>
    (side<0?cfg.roadWheelOutsetLeftM:cfg.roadWheelOutsetRightM)??roadWheelOutsetM;
  const sideOutsetReceipt={
    ...(cfg.roadWheelOutsetLeftM!==undefined?{roadWheelOutsetLeftM:cfg.roadWheelOutsetLeftM}:{}),
    ...(cfg.roadWheelOutsetRightM!==undefined?{roadWheelOutsetRightM:cfg.roadWheelOutsetRightM}:{}),
  };
  return {sideStations,sideStationReceipt,wheelOutsetForSide,sideOutsetReceipt};
}

function sourceTrackCarrierWidth(cfg:RunningGearConfig):number {
  const width=cfg.trackCarrierWidthM??cfg.trackW;
  if(!Number.isFinite(width)||width<=0||width>cfg.trackW)
    throw new Error('Track carrier must have a positive width within the complete shoe envelope');
  return width;
}

function sourceWheelSolids(cfg:RunningGearConfig,segments:number,pattern:WheelPattern,detail:WheelDetail) {
  const originals=wheelGeo(cfg.style??'rubber',cfg.wheelR,cfg.wheelW,segments,
    cfg.dishR??.90,pattern,(cfg.wheelFaceLayers||[]).length>0,detail);
  return replaceMeasuredWheelSolids(originals,cfg,cfg.wheelR,cfg.wheelW,segments);
}

function validateNativeGearSolid(geometry: THREE.BufferGeometry, label: string): void {
  if (!(geometry instanceof THREE.BufferGeometry)) throw new TypeError(`${label} requires BufferGeometry stock`);
  const position = geometry.getAttribute('position');
  const count = geometry.index?.count ?? position?.count ?? 0;
  if (!position || position.itemSize !== 3 || position.count < 3 || count < 3 || count % 3)
    throw new RangeError(`${label} requires nonempty triangles`);
  for (const attribute of Object.values(geometry.attributes)) {
    if (!Array.from(attribute.array).every(Number.isFinite)) throw new RangeError(`${label} requires finite attributes`);
  }
  if (geometry.index && Array.from(geometry.index.array).some(i => i < 0 || i >= position.count))
    throw new RangeError(`${label} has an invalid triangle index`);
  geometry.computeBoundingBox();
  const bounds = geometry.boundingBox;
  if (!bounds || bounds.max.x - bounds.min.x <= 1e-7
    || bounds.max.y - bounds.min.y <= 1e-7 || bounds.max.z - bounds.min.z <= 1e-7)
    throw new RangeError(`${label} requires three-dimensional stock`);
}

function validateNativeGearOverrides(cfg: RunningGearConfig): void {
  if (cfg.roadWheelGeometry !== undefined) {
    const g = cfg.roadWheelGeometry;
    if (!g || !g.disc) throw new TypeError('Native road-wheel geometry requires a steel core');
    validateNativeGearSolid(g.disc, 'Native road-wheel geometry');
    if (g.tire !== null) validateNativeGearSolid(g.tire, 'Native road-wheel tire');
    if (g.dark !== null) validateNativeGearSolid(g.dark, 'Native road-wheel hardware');
    const solids = [g.disc, g.tire, g.dark].filter(Boolean);
    if (new Set(solids).size !== solids.length) throw new RangeError('Native road-wheel solids must be distinct');
  }
  for (const g of [cfg.idlerGeometry, cfg.sprocketStockGeometry]) {
    if (g === undefined) continue;
    if (!g || !g.body || !g.dark || g.body === g.dark)
      throw new TypeError('Native end-wheel stock requires two distinct material solids');
    validateNativeGearSolid(g.body, 'Native end-wheel body');
    validateNativeGearSolid(g.dark, 'Native end-wheel hardware');
  }
  if (cfg.returnRollerStockGeometry !== undefined) {
    const g = cfg.returnRollerStockGeometry;
    if (!g || !g.tire || !g.disc || g.tire === g.disc || cfg.returnRollerGeometry || !cfg.rollers?.length)
      throw new TypeError('Native return-roller stock requires distinct tire/dish and explicit stations');
    validateNativeGearSolid(g.tire, 'Native return-roller tire');
    validateNativeGearSolid(g.disc, 'Native return-roller dish');
  }
  if (cfg.trackShoeBuilder !== undefined && typeof cfg.trackShoeBuilder !== 'function')
    throw new TypeError('Native track shoe builder must be a function');
  if ((cfg.trackGuideProfile || cfg.trackOutsoleDimensions) && !cfg.trackShoeBuilder)
    throw new TypeError('Authored guide/outsole dimensions require their actual shoe builder');
}

// BatchedMesh cannot reverse front-face winding per instance. Bake only the
// authored asymmetric drive's left reflection, retaining positive instances.
function mirrorSprocketStock(geometry: THREE.BufferGeometry): THREE.BufferGeometry {
  const mirrored = geometry.clone().scale(-1, 1, 1);
  if (!mirrored.index) {
    for (const attribute of Object.values(mirrored.attributes)) {
      for (let i = 0; i < attribute.count; i += 3) {
        for (let component = 0; component < attribute.itemSize; component++) {
          const b = attribute.getComponent(i + 1, component);
          attribute.setComponent(i + 1, component, attribute.getComponent(i + 2, component));
          attribute.setComponent(i + 2, component, b);
        }
      }
      attribute.needsUpdate = true;
    }
    return mirrored;
  }
  const index = mirrored.index;
  for (let i = 0; i < index.count; i += 3) {
    const b = index.getX(i + 1);
    index.setX(i + 1, index.getX(i + 2)); index.setX(i + 2, b);
  }
  index.needsUpdate = true;
  return unindexedNativeEndStock(mirrored);
}

function unindexedNativeEndStock(geometry: THREE.BufferGeometry): THREE.BufferGeometry {
  if (!geometry.index) return geometry;
  const flat = geometry.toNonIndexed();
  geometry.dispose();
  return flat;
}

function runningGearShoeOuterReach(pattern: DimensionedTrackPattern, cfg: RunningGearConfig,
  grouserPeakScale: number, radialScale: number): number {
  const outsole = cfg.trackOutsoleDimensions;
  if (outsole) {
    for (const key of ['padHeight', 'grouserHeight'] as const) {
      if (!Number.isFinite(outsole[key]) || outsole[key] < pattern[key] || outsole[key] > .15)
        throw new RangeError('Invalid outward-only track outsole');
    }
  }
  const outer = outsole ? { ...pattern, ...outsole } : pattern;
  return ((outer.padHeight - pattern.padHeight) / 2 + Math.max(
    outer.padHeight / 2 + outer.grouserHeight * grouserPeakScale,
    outer.padHeight / 2 + outer.shoulderHeight,
  )) * radialScale;
}

/**
 * Ground-datum band bottom (2026-09-17): the band centreline height at which the shoe soles of this
 * running-gear recipe stand exactly on hull-local y = floorY (0). buildRunningGear applies it itself;
 * profiles that author their whole loop through KIT.trackLoopPoints call this so their flat run,
 * rounded contact and cfg.botY all sit on the same datum as the rest of the fleet.
 */
export function groundSeatBotY(spec: RunningGearBuilderPort['spec'], cfg: Partial<RunningGearConfig>): number {
  const trackTh = Math.min(cfg.trackTh ?? TRACK_BAND_STANDARD_M, TRACK_BAND_STANDARD_M);
  const wheelPattern = wheelPatternFor(spec, cfg.style ?? 'rubber', cfg.wheelPattern ?? null);
  const trackPattern = trackPatternWithDimensions(
    trackPatternFor(spec, wheelPattern, cfg.trackPattern ?? null), cfg.trackShoeDimensions,
  );
  const grouserPeakScale = trackPattern.surface === 'heavy-chevron' ? 1.08 : 1;
  const reach = runningGearShoeOuterReach(trackPattern, cfg as RunningGearConfig, grouserPeakScale, cfg.shoeRadialScale ?? 1);
  return (cfg.floorY ?? 0) + reach + TRACK_SHOE_BAND_GAP_M + trackTh / 2;
}

/** Seated road-wheel axle height for a band whose flat run is at botY: foot on the band's upper face. */
export function seatedWheelY(botY: number, trackTh: number | undefined, wheelR: number): number {
  return botY + Math.min(trackTh ?? TRACK_BAND_STANDARD_M, TRACK_BAND_STANDARD_M) / 2 + wheelR;
}

interface EndRelayPoint { index: number; a: number; rho: number }
interface EndRelay {
  side: 'front' | 'rear';
  /** station index (into wheelZs) of the outer road wheel — the live wheel is found by station, not by z, because
   * measured rigs seat each side's wheel on its own station (wheelZsLeftM / wheelZsRightM) */
  wheelIndex: number;
  wheelZ: number; wheelRestY: number; wheelRadius: number;
  endZ: number; endY: number; endRadius: number; restDeg: number; farDeg: number;
  wheelArc: EndRelayPoint[]; endArc: EndRelayPoint[]; ramp: { index: number; t: number }[];
  vertices: Map<number, number[]>;
  /** every vertex `vertices` lists, flat: the at-rest restore walks it without an iterator (relayEnds) */
  allVertices: Uint32Array;
}
type BandPositions = ArrayLike<number> & { [index: number]: number };

/** Move every duplicate of course point `index` by the centreline's move to (z, y) (the end-wheel re-lay, layRelay). */
function writeRelayPoint(relay: EndRelay, arr: BandPositions, restPos: ArrayLike<number>, index: number, z: number, y: number): void {
  const outer = (index * 24 + 2) * 3, inner = (index * 24 + 6) * 3;
  const dz = z - (restPos[outer + 2] + restPos[inner + 2]) / 2, dy = y - (restPos[outer + 1] + restPos[inner + 1]) / 2;
  const vertices = relay.vertices.get(index)!;
  for (let k = 0; k < vertices.length; k++) {
    const vi = vertices[k];
    arr[vi * 3 + 1] = restPos[vi * 3 + 1] + dy; arr[vi * 3 + 2] = restPos[vi * 3 + 2] + dz;
  }
}

/** A running-gear unit's suspension arms and their pivot and axle bosses (two instanced draws per unit). */
interface SuspensionLinkRig {
  suspensionEntries: SuspensionEntry[];
  wheelR: number;
  suspensionDimensions: Readonly<SuspensionDimensions> | undefined;
  suspensionIM: THREE.InstancedMesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
  suspensionJointIndices: { anchor: number; axle: number }[];
  suspensionJointIM: THREE.InstancedMesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
  /** Hydropneumatic pattern (hydro lane 274): the arm and bosses carry outboard detail, so the left side turns. */
  sideTurned?: boolean;
  hydraulic?: HydraulicUnitRig | null;
}

/** One link's pivot boss (axle false) or axle boss (axle true). It reads the seat off the link itself, so no double
 * crosses the call (gear-alloc-279: V8 does not inline it, and two boxed seat numbers per boss were ~11 KB a frame). */
function placeSuspensionBoss(rig: SuspensionLinkRig, index: number, link: SuspensionEntry, axle: boolean): void {
  const { suspensionDimensions, suspensionJointIM } = rig;
  _q.identity();
  _s.set(1, 1, 1);
  if (axle) _v.set(link.x, link.wheel.y + (link.wheel.off || 0), link.wheel.z);
  else _v.set(link.x, link.anchorY, link.anchorZ);
  if (suspensionDimensions) {
    const width = axle ? suspensionDimensions.axleBossWidthM : suspensionDimensions.anchorBossWidthM;
    const radius = axle ? suspensionDimensions.axleBossRadiusM : suspensionDimensions.anchorBossRadiusM;
    const center = axle ? suspensionDimensions.axleBossCenterAbsXM : suspensionDimensions.anchorBossCenterAbsXM;
    _s.set(width, radius, radius);
    _v.x = link.side * center;
  }
  if (!axle && link.sharedAnchor) _s.set(0, 0, 0);
  if (rig.sideTurned) turnForSide(link.side, _q);
  _m.compose(_v, _q, _s);
  suspensionJointIM.setMatrixAt(index, _m);
}

const sourceArmMirror=new THREE.Quaternion(0,0,1,0);
/** Polished hydraulic rod steel (runningGearFinish.ts polished-steel). */
const HYDRAULIC_ROD_HEX = RUNNING_GEAR_PALETTE.polishedRod;
function updateSuspensionLinks(rig: SuspensionLinkRig): void {
  const { suspensionEntries, wheelR, suspensionDimensions, suspensionIM, suspensionJointIndices, suspensionJointIM } = rig;
  for (let i = 0; i < suspensionEntries.length; i++) {
    const link = suspensionEntries[i];
    const axleY = link.wheel.y + (link.wheel.off || 0);
    const axleZ = link.wheel.z;
    const dy = axleY - link.anchorY;
    const dz = axleZ - link.anchorZ;
    const length = Math.max(hypot2(dy, dz), wheelR * 0.25);
    _v.set(link.x, (link.anchorY + axleY) * 0.5, (link.anchorZ + axleZ) * 0.5);
    _q.setFromAxisAngle(_X, Math.atan2(-dy, dz));
    if(suspensionDimensions?.armAxialShearM!==undefined&&link.side<0)_q.multiply(sourceArmMirror);
    if (rig.sideTurned) turnForSide(link.side, _q);
    _s.set(1, 1, length);
    _m.compose(_v, _q, _s);
    suspensionIM.setMatrixAt(i, _m);

    placeSuspensionBoss(rig, suspensionJointIndices[i].anchor, link, false);
    placeSuspensionBoss(rig, suspensionJointIndices[i].axle, link, true);
  }
  suspensionIM.instanceMatrix.needsUpdate = true;
  suspensionJointIM.instanceMatrix.needsUpdate = true;
  if (rig.hydraulic) updateHydraulicUnits(rig.hydraulic);
}

function buildRunningGear(P: RunningGearBuilderPort, cfg: RunningGearConfig): RunningGearUnit {
  if (!P.spec || !P.disposables) {
    throw new TypeError('Running gear requires a vehicle spec and disposal registry');
  }
  const builderSpec = P.spec;
  const disposables = P.disposables;
  const { mats, hullG, q } = P;
  // Nation road-wheel standard (owner 2026-09-22, "standardize our wheels across NATIONS"): a non-donor
  // hull's authored road-wheel face is replaced by its nation donor's construction at the hull's own radius,
  // never narrower than its authored tire width nor wider than its standard cap envelope; donor, period and
  // placeholder hulls keep their own wheel code.
  const nationWheel: NationWheelResolution = resolveNationWheel(builderSpec);
  const standardizedWheels = nationWheel.kind === 'standard';
  validateReturnRollerDimensions(cfg);
  validateNativeGearOverrides(cfg);
  const { wheelYs: authoredWheelYs, roadWheelOutsetM } = resolveRoadWheelStations(cfg);
  const {sideStations,sideStationReceipt,wheelOutsetForSide,sideOutsetReceipt}=
    sourceRoadPlacement(cfg,roadWheelOutsetM);
  const {
    style = 'rubber', wheelR, wheelW, wheelZs, xc,
    wheelZScale = 1,                    // elliptical road-wheel profile in side elevation
    layers = null,                       // interleaved x offsets pattern, else null
    sprocket, idler, rollers = [], rollerR = 0.09,
    trackW, trackTh: authoredTrackTh = TRACK_BAND_STANDARD_M, topY, botY: authoredBotY = 0.055, pinCapOuter = null,
    paintedEnds = false,                 // r5: sprocket/idler bodies in scheme
                                         // paint (modern MBTs paint the whole
                                         // wheel train; the bare-steel drums
                                         // read as blue die-cast toys)
  } = cfg;
  // Fleet track standard (owner 2026-09-16/17: "same thickness across all tanks (x tanks set the standard) … thinner
  // tracks and reseated wheels for all"): every band is the X-study thickness unless a profile authors a thinner one,
  // and the road wheels are seated so their feet rest on the band's upper face (botY + trackTh/2) — authored wheelY
  // values only survive through cfg.wheelSeat === 'authored' (measured studies that need them) or shift by wheelSinkM.
  const trackTh = Math.min(authoredTrackTh, TRACK_BAND_STANDARD_M);


  // Some source-authored hulls carry a small left/right track-lane offset.
  // Keep one shared `xc` as the fleet default, while allowing a profile to
  // place the complete native running-gear assembly per side.  This moves
  // wheels, end drums, band, links and thrown-track visuals together; it is
  // never permissible to fake an asymmetric lane with static hull tabs in
  // the animated shoe sweep.
  const resolveRunningGearLayout = () => {
    const xcLeft = cfg.xcLeft ?? xc;
    const xcRight = cfg.xcRight ?? xc;
    const wheelPattern = wheelPatternFor(builderSpec, style, cfg.wheelPattern ?? null);
    const trackPattern = trackPatternWithDimensions(
      trackPatternFor(builderSpec, wheelPattern, cfg.trackPattern ?? null), cfg.trackShoeDimensions,
    );
    const shoeRadialScale = cfg.shoeRadialScale ?? 1;
    const grouserPeakScale = trackPattern.surface === 'heavy-chevron' ? 1.08 : 1;
    const shoeOuterReach = runningGearShoeOuterReach(trackPattern, cfg, grouserPeakScale, shoeRadialScale);
    // GROUND DATUM (2026-09-17) — see groundSeatBotY (same law, exported for loop-authoring profiles): hull-local y = 0 is the ground for every tank. The shoe soles stand on it,
    // the band centreline rides one shoe reach + the shoe gap + half a band above it, and every road wheel's
    // foot rests on the band's upper face. Legacy profiles authored botY for the 0.09 m slab (soles buried
    // 6 cm, wheels floating or sunk by as much as 9 cm — T-90MS); measured studies authored it for their own
    // measured bands. Profiles that author the whole loop (cfg.loopPoints) or say bandSeat:'authored' keep
    // their botY, since the loop already fixes where the run lies; floorY moves the datum for a hull that
    // wants its soles above/below y = 0.
    const groundSeat = cfg.bandSeat !== 'authored' && !(Array.isArray(cfg.loopPoints) && cfg.loopPoints.length >= 4);
    const seatedBotY = groundSeatBotY(builderSpec, cfg);
    if (Math.abs(seatedBotY - ((cfg.floorY ?? 0) + shoeOuterReach + TRACK_SHOE_BAND_GAP_M + trackTh / 2)) > 1e-12) {
      throw new Error('groundSeatBotY disagrees with the running-gear layout');
    }
    const botY = groundSeat ? seatedBotY : authoredBotY;
    const seatedWheelY = botY + trackTh / 2 + wheelR + (cfg.wheelSinkM ?? 0);
    const wheelY = cfg.wheelSeat === 'authored' ? (cfg.wheelY ?? seatedWheelY) : seatedWheelY;
    const hydraulicAim = builderSpec.hydropneumaticAim;
    const suspensionDroopM = cfg.suspensionDroopM ?? hydraulicAim?.droopM ?? 0.22;
    const suspensionCompressionM = cfg.suspensionCompressionM ?? hydraulicAim?.compressionM ?? 0.30;
    return {
      seg: q ? 26 : 12,
      xcLeft,
      xcRight,
      botY,
      wheelY,
      shoeOuterReach,
      suspensionDroopM,
      suspensionCompressionM,
      wheelPattern,
      trackPattern,
      suspensionPattern: suspensionPatternFor(
        builderSpec, wheelPattern, cfg.suspensionPattern ?? null),
      runningGearUnitId: hullG.userData.runningGearUnitCount || 0,
      shoeRadialScale,
      shoeWidthScale: cfg.shoeWidthScale ?? 1,
      shoeOutboardOffset: cfg.shoeOutboardOffset ?? 0,
      grouserPeakScale,
    };
  };
  const {
    seg,
    xcLeft,
    xcRight,
    botY,
    wheelY,
    shoeOuterReach,
    suspensionDroopM,
    suspensionCompressionM,
    wheelPattern,
    trackPattern,
    suspensionPattern,
    runningGearUnitId,
    shoeRadialScale,
    shoeWidthScale,
    shoeOutboardOffset,
    grouserPeakScale,
  } = resolveRunningGearLayout();
  // interleaved / per-station heights keep their authored relative offsets around the seated height
  const wheelYs = authoredWheelYs
    ? authoredWheelYs.map((y) => y + (wheelY - (cfg.wheelY ?? (wheelR + 0.10))))
    : undefined;
  const xcForSide = (side: Side): number => side < 0 ? xcLeft : xcRight;
  const buildRunningGearReceiptStage1 = (): void => {
    hullG.userData.runningGearUnitCount = runningGearUnitId + 1;
  };
  const buildRunningGearRunningGearStage3 = (): void => {
    buildRunningGearReceiptStage1();
  };
  buildRunningGearRunningGearStage3();
  const course = buildTrackCourse({
    sprocket, idler, rollers, rollerR, trackTh, topY, botY,
    wheelZs, wheelY, wheelR, wheelYs, layers, cfg,
  });
  const {
    pts, segments: segsT, loopLengthM: loopLen, shoeCount: nLinks,
    shoePitchM: lp, textureRepeatM: trackTextureRepeatM,
    frontEnd, rearEnd,
  } = course;
  if (Math.abs(shoeOuterReach - runningGearShoeOuterReach(trackPattern, cfg, grouserPeakScale, shoeRadialScale)) > 1e-12) {
    throw new Error('Running gear shoe reach drifted between the seat and the shoe build');
  }
  const shoeDetailMode = 'family-integrated';
  // the geometry-receipt record of this unit (stage 2), completed once its suspension bosses are counted (stage 6)
  let runningGearReceipt = null as Record<string, unknown> | null;
  const buildRunningGearReceiptStage2 = (): void => {
    if (P.geometryReceipt) {
      const runningGearReceipts = hullG.userData.runningGearReceipts
        || (hullG.userData.runningGearReceipts = []);
      runningGearReceipts.push(runningGearReceipt = {
        wheelZs: [...wheelZs],
        wheelR,
        wheelY,
        ...(cfg.wheelTireInnerRadiusM!==undefined?{wheelTireInnerRadiusM:cfg.wheelTireInnerRadiusM}:{}),
        ...(cfg.wheelTireBands?{wheelTireBands:cfg.wheelTireBands.map(b=>({...b}))}:{}),
        ...sideStationReceipt,
        ...(wheelYs ? { wheelYs: [...wheelYs] } : {}),
        ...(cfg.roadWheelOutsetM !== undefined ? { roadWheelOutsetM } : {}),
        ...sideOutsetReceipt,
        ...(cfg.returnRollerOutsetM !== undefined ? { returnRollerOutsetM: cfg.returnRollerOutsetM } : {}),
        sprocket: { z: sprocket.z, y: sprocket.y, r: sprocket.r },
        sprocketTeeth: cfg.sprocketTeeth !== false,
        idler: { z: idler.z, y: idler.y, r: idler.r },
        unitId: runningGearUnitId,
        xcLeft,
        xcRight,
        trackW,
        trackTh,
        ...(cfg.trackCarrierWidthM!==undefined?{trackCarrierWidthM:cfg.trackCarrierWidthM}:{}),
        ...(cfg.trackCarrierWidthStations?{trackCarrierWidthStations:cfg.trackCarrierWidthStations.map(row=>({...row}))}:{}),
        ...(cfg.fitLoadedRun!==undefined?{fitLoadedRun:cfg.fitLoadedRun}:{}),
        botY,
        topY,
        loopPoints: pts.map((point) => [...point]),
        loopLengthM: loopLen,
        shoeCountPerSide: nLinks,
        shoePitchM: lp,
        shoePadCoverageRatio: trackPattern.padCoverage,
        shoeDetailMode,
        shoeSimplifiedDetailMode: 'distance-simplified',
        shoeSimplifiedDistanceM: TRACK_SHOE_SIMPLIFIED_DIST_M,
        trackPatternId: trackPattern.id,
        trackPatternLabel: trackPattern.label,
        ...(cfg.trackShoeDimensions ? { trackShoeDimensions: { ...cfg.trackShoeDimensions } } : {}),
        ...(cfg.trackOutsoleDimensions ? { trackOutsoleDimensions: { ...cfg.trackOutsoleDimensions },
          outsoleSourceDeviation: 'outward-only stock; local axles and inner course unchanged; whole-root floor reseated' } : {}),
        ...(cfg.trackGuideProfile ? { trackGuideProfile: { ...cfg.trackGuideProfile,
          stations: cfg.trackGuideProfile.stations.map(row => [...row]) } } : {}),
        ...(cfg.continuousShoeFloorYM !== undefined ? {continuousShoeFloorYM: cfg.continuousShoeFloorYM} : {}),
        ...(cfg.trackLinkCrossSection ? { trackLinkCrossSection: { ...cfg.trackLinkCrossSection } } : {}),
        suspensionPatternId: suspensionPattern.id,
        suspensionPatternLabel: suspensionPattern.label,
        suspensionLinkCount: wheelZs.length * 2,
        suspensionJointCount: wheelZs.length * 4,
        suspensionDynamic: true,
        suspensionArmProfile: 'tapered-forged-arm-v1',
        suspensionPlacement: 'inboard-behind-road-wheel',
        shoeRadialScale,
        shoeWidthScale,
        shoeOutboardOffset,
        textureRepeatM: trackTextureRepeatM,
        coveredTop: cfg.coveredTop ?? false,
      });
    }
    // Machine-readable family receipt. Variant builders still choose their
    // own radius, cadence, terminal geometry and protection; this records only
    // the native mechanical station count for lineage/provenance checks.
    hullG.userData.nativeRoadWheelStations = wheelZs.length;
  };
  const buildRunningGearRunningGearStage4 = (): void => {
    buildRunningGearReceiptStage2();
  };
  buildRunningGearRunningGearStage4();
  const wheelPatternReceipt = {
    id: wheelPattern.id,
    label: wheelPattern.label,
    style,
    stations: wheelZs.length,
    wheelFaceLayers: (cfg.wheelFaceLayers || []).length,
    // Road-wheel construction provenance (wheel audit 2026-09-22): which path drew the tire/dish
    // solids, so tools/wheel-inventory.mjs can list it without re-deriving it from the geometry.
    construction: cfg.roadWheelGeometry ? 'profile-solids'
      : cfg.wheelCoreGeometry ? 'measured-core' : `generic-${style}`,
    tireBands: cfg.wheelTireBands?.length ?? 0,
    openAnnulus: cfg.wheelTireInnerRadiusM !== undefined,
    ...(nationWheel.kind === 'donor' ? { nationDonor: nationWheel.donor } : {}),
  };
  const wheelReceipts = hullG.userData.wheelPatternReceipts
    || (hullG.userData.wheelPatternReceipts = []);
  const buildRunningGearReceiptStage3 = (): void => {
    wheelReceipts.push(wheelPatternReceipt);
    hullG.userData.nativeWheelPatterns = [...new Set(
      wheelReceipts.map((receipt: { id: string }) => receipt.id),
    )];
  };
  const buildRunningGearRunningGearStage5 = (): void => {
    buildRunningGearReceiptStage3();
  };
  buildRunningGearRunningGearStage5();
  const trackPatternReceipt = {
    id: trackPattern.id,
    label: trackPattern.label,
    surface: trackPattern.surface,
    shoeDetailMode,
    padCoverage: trackPattern.padCoverage,
  };
  const trackReceipts = hullG.userData.trackPatternReceipts
    || (hullG.userData.trackPatternReceipts = []);
  const buildRunningGearReceiptStage4 = (): void => {
    trackReceipts.push(trackPatternReceipt);
    hullG.userData.nativeTrackPatterns = [...new Set(
      trackReceipts.map((receipt: { id: string }) => receipt.id),
    )];
  };
  const buildRunningGearRunningGearStage6 = (): void => {
    buildRunningGearReceiptStage4();
  };
  buildRunningGearRunningGearStage6();
  const entries: WheelEntry[] = [];
  const maxOff = layers ? Math.max(...layers.flat()) : 0;
  const buildRunningGearHullStage1 = (): void => {
    wheelZs.forEach((z, i) => {
      const offs = layers ? layers[i % layers.length] : [0];
      for (const side of [-1, 1] as const) {
        const sideXc = xcForSide(side);
        // off: per-wheel suspension travel from terrain conformance (smoothed)
        // rec: recessed interleave row — rendered with the shadowed wheel
        // material so the Schachtellaufwerk layers read as depth (r5 hard gate)
        // tank_models r2 MIRROR FIX (Tiger closeup: "wheel line reads as one
        // sparse row with daylight gaps"): the old `side*(xc + o*side)` =
        // side*xc + o INVERTED the row order on the LEFT side — the shadowed
        // recessed row rendered OUTERMOST on the tank's left flank (the judged
        // view), burying the proud painted row. Offsets are outward-positive
        // on both sides now: x = side * (xc + o).
        for (const o of offs) {
          entries.push(wheelEntry(
            side * (sideXc + o + wheelOutsetForSide(side)),
            wheelYs?.[i] ?? wheelY, sideStations[side]?.[i] ?? z, wheelR, true, i,
            // only rows well behind the proud face bake shadow (middle rows of a
            // triple interleave keep paint). tank_models r4: cfg.recessDepth —
            // TWO-row interleaves (Panther, HVSS pairs) keep BOTH rows painted;
            // the shadow-dark inner row made them read as sparse single-row
            // gear ("5 evenly spaced wheels" / "no paired discs" critiques).
            layers ? o < maxOff - (cfg.recessDepth ?? 0.15) : false,
          ));
        }
      }
    });
    // Schachtellaufwerk depth cue: a near-black AO wall inside the wheel bay so
    // recessed rows separate from the hull side instead of camo-on-camo.
    if (layers && cfg.bayShadow !== false) {
      const z0 = Math.min(...wheelZs) - wheelR, z1 = Math.max(...wheelZs) + wheelR;
      // r4: cfg.bayShadowTop lets a raised-sponson hull (Tiger) extend the AO
      // wall up to its new sponson floor so the taller gear band never opens a
      // see-through slit above the lower hull box.
      const shadowH = cfg.bayShadowTop ?? (topY + 0.1);
      const bayShadowBucket = cfg.bayShadowBucket ?? 'hullShadow';
      for (const side of [-1, 1] as const) {
        const sideXc = xcForSide(side);
        P.add(bayShadowBucket, new THREE.BoxGeometry(0.02, shadowH, z1 - z0),
          side * (sideXc - wheelW * 2.0), shadowH / 2 + 0.03, (z0 + z1) / 2);
      }
    }
  };
  const buildRunningGearRunningGearStage7 = (): void => {
    buildRunningGearHullStage1();
  };
  buildRunningGearRunningGearStage7();
  const rollerEntries: WheelEntry[] = [];
  const buildRunningGearAssemblyStage1 = (): void => {
    for (const rl of rollers) {
      for (const side of [-1, 1] as const) {
        rollerEntries.push(wheelEntry(
          side * (xcForSide(side) - (cfg.returnRollerInsetM ?? 0) + (cfg.returnRollerOutsetM ?? 0)), rl.y, rl.z,
          rl.r ?? rollerR, false, 0, false,
        ));
      }
    }
  };
  const buildRunningGearRunningGearStage8 = (): void => {
    buildRunningGearAssemblyStage1();
  };
  buildRunningGearRunningGearStage8();

  // Face layers this gear unit instances: the profile's own, or the nation construction's.
  let faceLayers: WheelFaceLayer[] = [...(cfg.wheelFaceLayers ?? [])];
  let nationLayers: NationWheelLayer[] = [];
  let tire: THREE.BufferGeometry | null, disc: THREE.BufferGeometry, dark: THREE.BufferGeometry | null;
  if (standardizedWheels && nationWheel.construction && nationWheel.donor) {
    // Authored solids and dressing are not drawn: the hull keeps its radius, tire width and axle stations only.
    for (const geometry of [cfg.roadWheelGeometry?.tire, cfg.roadWheelGeometry?.disc, cfg.roadWheelGeometry?.dark,
      cfg.wheelCoreGeometry?.disc, cfg.wheelCoreGeometry?.dark]) geometry?.dispose();
    for (const layer of faceLayers) layer.geometry.dispose();
    faceLayers = [];
    // The wheel may be as wide as the larger of its legacy disc-stack envelope and 0.90 × its track (round 40,
    // owner 2026-09-22 axial-fit finding: the narrow authored tire bands squashed the Leclerc, Type 90 and
    // Ariete donor faces to 0.57-0.63 of their proportion).
    const stackCapM = wheelW * STANDARD_WHEEL_AXIAL_ENVELOPE, trackCapM = trackW * TRACK_WIDTH_WHEEL_CAP;
    const maxWidthM = Math.max(stackCapM, trackCapM);
    const built = buildNationWheel(nationWheel.construction, {
      radiusM: wheelR, tireWidthM: wheelW, maxWidthM, high: Boolean(q), segments: seg,
    });
    ({ tire, disc, dark } = built);
    nationLayers = built.layers;
    Object.assign(wheelPatternReceipt, {
      construction: `nation:${nationWheel.construction}`, tireBands: 0, openAnnulus: false,
      nationStandard: {
        donor: nationWheel.donor, construction: nationWheel.construction, reason: nationWheel.reason,
        tireWidthM: +wheelW.toFixed(4), maxWidthM: +maxWidthM.toFixed(4), capSource: trackCapM > stackCapM ? 'track' : 'stack',
        radialScale: +built.radialScale.toFixed(4), axialScale: +built.axialScale.toFixed(4),
        axialFitRequested: +built.axialFitRequested.toFixed(4),
        layers: nationLayers.length,
      },
    });
  } else {
    ({ tire, disc, dark } = cfg.roadWheelGeometry ?? sourceWheelSolids(cfg, seg, wheelPattern, q ? 'high' : 'low'));
  }
  // Some modern pressed-steel wheel assemblies are measurably oval in the
  // normalized side reference (vertical tire diameter exceeds the fore/aft
  // diameter).  Scaling the authored wheel geometry, rather than faking the
  // cadence or hiding it behind a skirt, preserves a real tire/dish/hub
  // assembly and keeps the suspension stations mechanically honest.  The
  // option is opt-in so every established family remains byte-for-byte on
  // the historical circular path.
  const buildRunningGearAssemblyStage2 = (): void => {
    if (wheelZScale !== 1) {
      tire?.scale(1, 1, wheelZScale);
      disc?.scale(1, 1, wheelZScale);
      dark?.scale(1, 1, wheelZScale);
      for (const layer of nationLayers) layer.geometry.scale(1, 1, wheelZScale);
    }
    const faceDepth = cfg.wheelFaceDepthScale ?? 1;
    if (!Number.isFinite(faceDepth) || faceDepth <= 0 || faceDepth > 1.5) {
      throw new RangeError('Native wheel-face depth scale must be positive and no greater than 1.5');
    }
    // A measured study's face-depth compression belongs to its own dish; the nation construction carries its own depth.
    if (faceDepth !== 1 && !standardizedWheels) {
      disc.scale(faceDepth, 1, 1);
      dark?.scale(faceDepth, 1, 1);
    }
  };
  const buildRunningGearRunningGearStage9 = (): void => {
    buildRunningGearAssemblyStage2();
  };
  buildRunningGearRunningGearStage9();
  const made: WheelInstanceLayer[] = [];
  const mkInst = <M extends THREE.Material | THREE.Material[]>(
    geo: THREE.BufferGeometry,
    mat: M,
    list: WheelEntry[],
    appearanceRole?: string,
    name?: string,
  ): THREE.InstancedMesh<THREE.BufferGeometry, M> => {
    const isolated = (Array.isArray(mat)
      ? mat.map((entry) => isolatedGearMaterial(entry, appearanceRole, disposables))
      : isolatedGearMaterial(mat, appearanceRole, disposables)) as M;
    const im = new THREE.InstancedMesh(geo, isolated, list.length);
    im.userData.runningGear = true;
    im.userData.runningGearUnitId = runningGearUnitId;
    im.userData.wheelPattern = wheelPattern.id;
    im.userData.wheelPatternLabel = wheelPattern.label;
    if (appearanceRole) im.userData.appearanceRole = appearanceRole;
    if (name) im.name = name;
    // PERF: wheels/rollers sit inside the hull + track-band ground shadow —
    // their own cast contribution is invisible, but costs a draw per cascade
    // per tank. The track band (tl/tr below) still casts the silhouette.
    im.castShadow = false;
    im.receiveShadow = true;
    im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    hullG.add(im);
    made.push({ im, list });
    disposables.push(geo);
    return im;
  };
  const addRoadWheelLayerUnchecked = (
    geometry: RuntimeValue,
    material: THREE.Material,
    layer: WheelLayerOptions = {},
  ): THREE.InstancedMesh<THREE.BufferGeometry, THREE.Material> | null => {
    if (!(geometry instanceof THREE.BufferGeometry) || !material) return null;
    if(layer.side!==undefined&&layer.side!==-1&&layer.side!==1)
      throw new RangeError('Native wheel face side must be -1 or 1');
    const roadEntries: WheelEntry[] = [];
    for (const entry of entries) {
      if (!entry.road || (layer.side!==undefined&&Math.sign(entry.x)!==layer.side)) continue;
      roadEntries.push({
        ...entry,
        x: entry.x + Math.sign(entry.x || 1) * (layer.outset ?? 0),
        y: entry.y + (layer.yOffset ?? 0),
        z: entry.z + (layer.zOffset ?? 0),
        // Decorative dish/rim geometry may sit slightly outboard, but it is
        // still part of this exact physical wheel. Reuse the canonical wheel's
        // suspension and thrown-wheel state instead of sampling terrain again
        // at the decoration's shifted X coordinate.
        suspensionSource: entry,
      });
    }
    const layerMesh = mkInst(geometry, material, roadEntries,
      layer.appearanceRole || 'wheelDish', layer.name || 'gearRoadWheelDetail');
    // Profiles may add layers after the gear's first rest-pose update. Seed
    // their actual seats before construction-time raycasts/culling cache bounds;
    // identity instances would leave a tiny stale sphere at the hull origin.
    for (let i = 0; i < roadEntries.length; i++) {
      const entry = roadEntries[i];
      _m.makeTranslation(entry.x, entry.y + (entry.suspensionSource?.off || 0), entry.z);
      layerMesh.setMatrixAt(i, _m);
    }
    layerMesh.instanceMatrix.needsUpdate = true;
    layerMesh.userData.dynamicWheelFace = true;
    return layerMesh;
  };
  const addRoadWheelLayer = (
    geometry: RuntimeValue,
    material: THREE.Material,
    layer: WheelLayerOptions = {},
  ): THREE.InstancedMesh<THREE.BufferGeometry, THREE.Material> | null => {
    if (standardizedWheels) {
      // owner 2026-09-22: the nation construction owns this hull's road-wheel face; profile dressing is not stacked on it.
      if (geometry instanceof THREE.BufferGeometry) geometry.dispose();
      return null;
    }
    return addRoadWheelLayerUnchecked(geometry, material, layer);
  };
  // RUNNING-GEAR FINISH (owner 2026-09-22, runningGearFinish.ts): tires are the fleet rubber and every painted
  // face is the hull's one scheme wheel paint. The former per-hull `tireHex`/`wheelHex` clones (an arbitrary hex
  // per profile, floored but otherwise free) left; the appearance normaliser re-seats any surviving clone.
  const tireMat = mats.rubber;
  const buildRunningGearAssemblyStage3 = (): void => {
    if (tire) mkInst(tire, tireMat, entries, 'wheelTire', 'gearRoadWheelTires');
  };
  const buildRunningGearRunningGearStage10 = (): void => {
    buildRunningGearAssemblyStage3();
  };
  buildRunningGearRunningGearStage10();
  // Every wheel style, including legacy steel/bogie wheels, uses the same
  // camouflage-aware dusty wheel paint. Routing steel wheels through the
  // generic fitting material was the source of the older fleet's odd green,
  // tan, and glossy wheel rows.
  const dishMat = mats.wheels;
  const proudList = entries.filter((e) => !e.rec);
  const recList = entries.filter((e) => e.rec);
  const buildRunningGearAssemblyStage5 = (): void => {
    if (proudList.length) mkInst(disc, dishMat, proudList, 'wheelDish', 'gearRoadWheelDiscs');
    // recessed interleave rows share the disc geometry but take the shadowed
    // wheel material (own InstancedMesh — one extra draw call on 2 tanks)
    if (recList.length) mkInst(disc, mats.wheelsRecessed || dishMat, recList,
      'wheelDish', 'gearRoadWheelDiscsRecessed');
    // dark inserts (stamped lightening holes, hub wells, bolt heads): tire-rubber dark against a
    // dish that carries the wheel-paint floor (wheelPaintFloor.ts), so the face never reads flat.
    if (dark) mkInst(dark, wheelInsetMaterialFor(dishMat, mats), entries, 'wheelInset', 'gearRoadWheelInsets');
  };
  const buildRunningGearRunningGearStage12 = (): void => {
    buildRunningGearAssemblyStage5();
  };
  buildRunningGearRunningGearStage12();

  // One suspension-bound linkage assembly serves every road-wheel station in
  // the playable fleet. The old shared primitive was a dark rectangular bar:
  // its hull pivot landed inside the wheel silhouette, so it was invisible on
  // most tanks, and its broad X span could sit within the painted wheel stack.
  // These tapered forged arms use real stepped pivot/axle bosses, move with the
  // canonical terrain-conforming wheel, and are parked wholly inboard of the
  // wheel's measured back face. Two instanced draws cover the complete unit;
  // there are still no per-wheel meshes or frame-loop allocations.
  const suspensionEntries: SuspensionEntry[] = [];
  // A standardized hull's authored suspension dimensions were measured against the wheel the nation
  // construction replaced (source-placed arm centres, receiving spindles into the old wheel back), so it
  // takes the fleet arm, which seats itself against the wheel it actually carries (owner 2026-09-22).
  const { dimensions: suspensionDimensions, lift: suspensionLift, armWidth,
    assemblyHalfDepth: suspensionAssemblyHalfDepth, bossRadius, bossWidth,
  } = resolveSuspensionShape(standardizedWheels ? undefined : cfg.suspensionDimensions, wheelR, wheelW, suspensionPattern);
  const suspensionTrail = suspensionDimensions?.anchorTrailM ?? wheelR * suspensionPattern.trailRatio;
  const armHeight = Math.max(0.045, wheelR * suspensionPattern.armHeightRatio);
  let visibleWheelHalfDepth = wheelW * 0.5;
  const buildRunningGearAssemblyStage6 = (): void => {
    for (const geometry of [tire, disc, dark]) {
      if (!geometry) continue;
      geometry.computeBoundingBox();
      const bounds = geometry.boundingBox;
      if (!bounds) throw new Error('Wheel geometry did not produce bounds');
      visibleWheelHalfDepth = Math.max(
        visibleWheelHalfDepth,
        Math.abs(bounds.min.x),
        Math.abs(bounds.max.x),
      );
    }
  };
  const buildRunningGearRunningGearStage13 = (): void => {
    buildRunningGearAssemblyStage6();
  };
  buildRunningGearRunningGearStage13();
  // Source-owned paired wheels may have distinct inboard/outboard dishes.
  // Include their real face solids in the envelope; nominal wheelW alone
  // cannot certify suspension clearance. Legacy assemblies keep their path.
  const sourceWheelBack=measuredWheelBackDepth(!!cfg.wheelCoreGeometry||standardizedWheels,visibleWheelHalfDepth,
    {tire,disc,dark},[...faceLayers,...nationLayers]);
  const suspensionWheelClearance = Math.max(0.012, wheelW * 0.055);
  const suspensionAbsX = (side: Side): number => sourceArmCenter(suspensionDimensions,side) ?? Math.max(
    0.04,
    xcForSide(side) + wheelOutsetForSide(side) - sourceWheelBack[side]
      - suspensionWheelClearance - suspensionAssemblyHalfDepth,
  );
  const roadWheelAt = (index: number, side: Side): WheelEntry => {
    let wheel: WheelEntry | null = null;
    for (const entry of entries) {
      if (!entry.road || entry.i !== index || (entry.x < 0 ? -1 : 1) !== side) continue;
      if (!wheel || Math.abs(entry.x) > Math.abs(wheel.x)) wheel = entry;
    }
    if (!wheel) throw new Error('Road-wheel station is missing its suspension source');
    return wheel;
  };
  const addSuspensionStation = (index: number): void => {
    for (const side of [-1, 1] as const) {
      const zs=sideStations[side]??wheelZs;
      let anchorZ=zs[index]+suspensionTrail;
      if(suspensionPattern.kind==='paired') {
        const first=index-index%2,mate=Math.min(first+1,zs.length-1);
        // A measured paired suspension may have two distinct bearing axes,
        // not a shared pair midpoint. Unmeasured original fleets retain the
        // historical midpoint byte-for-byte.
        anchorZ=suspensionDimensions?.anchorTrailM===undefined
          ?(zs[first]+zs[mate])*.5
          :zs[index]+(index%2?-1:1)*suspensionTrail;
      }
      suspensionEntries.push({
        side,
        wheel: roadWheelAt(index, side),
        anchorY: (wheelYs?.[index] ?? wheelY) + suspensionLift,
        anchorZ,
        x: side * suspensionAbsX(side),
      });
    }
  };
  const buildRunningGearAssemblyStage7 = (): void => {
    const buildRunningGearAssemblyStage22 = (): void => {
      for (let i = 0; i < wheelZs.length; i++) {
        addSuspensionStation(i);
      }
    };
    buildRunningGearAssemblyStage22();
  };
  const buildRunningGearRunningGearStage14 = (): void => {
    buildRunningGearAssemblyStage7();
    // Fleet lane round 1 (2026-10-07): paired bogies (Horstmann, Chieftain) hang two arms from one hull pivot. Each
    // arm used to draw its own pivot boss at the same spot, two coincident forgings whose end caps fought in depth
    // (the circularCapOverlap finding on chieftain3 / chieftain_mk9). The second arm's pivot boss now collapses.
    for (let i = 0; i < suspensionEntries.length; i++) {
      const link = suspensionEntries[i];
      for (let j = 0; j < i; j++) {
        const earlier = suspensionEntries[j];
        if (earlier.side === link.side && !earlier.sharedAnchor && Math.abs(earlier.x - link.x) < 1e-3
          && Math.abs(earlier.anchorY - link.anchorY) < 1e-3 && Math.abs(earlier.anchorZ - link.anchorZ) < 1e-3) {
          link.sharedAnchor = true;
          break;
        }
      }
    }
  };
  buildRunningGearRunningGearStage14();
  // Local +Z points from the hull pivot to the wheel axle. A slightly wider
  // pivot end and an octagonal/dodecagonal cross-section read as a forged arm
  // instead of a prism, while remaining cheap enough for the full fleet.
  // Hydro lane 274: a hydropneumatic hull on the fleet arm (no source-measured arm) draws the cast arm, bolted bosses
  // and its family's hydraulic units (hydraulicSuspension.ts).
  const hydraulicStyle = suspensionDimensions ? null : hydraulicUnitStyleFor(builderSpec, suspensionPattern);
  const suspensionGeo = hydraulicStyle
    ? hydraulicArmGeometry(armWidth, armHeight, suspensionPattern.wheelEndTaper, suspensionPattern.armSegments)
    : runningGearArmGeometry(suspensionDimensions,armWidth,armHeight,suspensionPattern);
  const suspensionIM = new THREE.InstancedMesh(
    suspensionGeo,
    mats.wheelsRecessed || mats.dark || mats.spareTrack,
    suspensionEntries.length,
  );
  const buildRunningGearReceiptStage5 = (): void => {
    suspensionIM.name = 'gearSuspensionLinks';
    suspensionIM.userData.runningGear = true;
    suspensionIM.userData.runningGearUnitId = runningGearUnitId;
    suspensionIM.userData.appearanceRole = 'suspensionLink';
    suspensionIM.userData.suspensionPattern = suspensionPattern.id;
    suspensionIM.userData.suspensionPatternLabel = suspensionPattern.label;
    suspensionIM.userData.suspensionStationCount = wheelZs.length;
    suspensionIM.userData.suspensionGeometryProfile = 'tapered-forged-arm-v1';
    suspensionIM.userData.suspensionPlacement = 'inboard-behind-road-wheel';
    suspensionIM.userData.suspensionLinkTriangles = suspensionGeo.index
      ? suspensionGeo.index.count / 3
      : suspensionGeo.getAttribute('position').count / 3;
    suspensionIM.userData.visibleWheelHalfDepth = visibleWheelHalfDepth;
    suspensionIM.userData.wheelClearanceM = suspensionWheelClearance;
    suspensionIM.userData.wheelInnerAbsX = {
      left: xcLeft + wheelOutsetForSide(-1) - sourceWheelBack[-1],
      right: xcRight + wheelOutsetForSide(1) - sourceWheelBack[1],
    };
    suspensionIM.userData.assemblyOutboardAbsX = {
      left: suspensionAbsX(-1) + suspensionAssemblyHalfDepth,
      right: suspensionAbsX(1) + suspensionAssemblyHalfDepth,
    };
    suspensionIM.castShadow = false;
    suspensionIM.receiveShadow = true;
    suspensionIM.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    lodWrap(hullG, suspensionIM);
    disposables.push(suspensionGeo);
  };
  const buildRunningGearRunningGearStage15 = (): void => {
    buildRunningGearReceiptStage5();
  };
  buildRunningGearRunningGearStage15();

  // A stepped two-diameter forging at each endpoint makes the load path clear
  // in a side or oblique view: the forward/high boss is fixed to the hull,
  // and the lower boss follows the road-wheel axle. Both are one instanced
  // layer so the added shape costs a single draw per running-gear unit.
  const suspensionJointGeo = mergeAll([
    cylX(bossRadius, bossWidth * 0.72, Math.max(8, suspensionPattern.armSegments)),
    cylX(bossRadius * 0.67, bossWidth, Math.max(8, suspensionPattern.armSegments)),
    cylX(bossRadius * 0.30, bossWidth * 1.12, 8),
    // the hydropneumatic hub and pivot housings show their bolt circle on the outboard face (HIGH only)
    ...(hydraulicStyle && q
      ? bossBoltCircle(bossWidth * 0.36, bossRadius * 0.84, bossRadius * 0.085, bossWidth * 0.06, 8) : []),
  ]);
  // Paired arms may share one fixed hull bearing. Emit that physical boss
  // once; each moving axle still owns its independent instance.
  const anchorBosses = new Map<string, number>();
  let jointCount = 0;
  const suspensionJointIndices = suspensionEntries.map(link => {
    const x = suspensionDimensions ? link.side * suspensionDimensions.anchorBossCenterAbsXM : link.x;
    const key = `${x},${link.anchorY},${link.anchorZ}`;
    let anchor = anchorBosses.get(key);
    if (anchor === undefined) {
      anchor = jointCount++;
      anchorBosses.set(key, anchor);
    }
    return { anchor, axle: jointCount++ };
  });
  // 2026-10-10 (the inherited joint reds, chieftain3 18 vs 24): the receipt counts the bosses this unit draws. A shared
  // fixed bearing is one physical boss (a28e4d8e6 stopped drawing it twice), recorded apart so the wheel audit still
  // reconciles two joints per arm.
  if (runningGearReceipt) {
    runningGearReceipt.suspensionJointCount = jointCount;
    runningGearReceipt.suspensionSharedBearings = suspensionEntries.length * 2 - jointCount;
  }
  const suspensionJointIM = new THREE.InstancedMesh(
    suspensionJointGeo,
    mats.dark || mats.spareTrack || mats.wheelsRecessed,
    jointCount,
  );
  const buildRunningGearReceiptStage6 = (): void => {
    suspensionJointIM.name = 'gearSuspensionJointBosses';
    suspensionJointIM.userData.runningGear = true;
    suspensionJointIM.userData.runningGearUnitId = runningGearUnitId;
    suspensionJointIM.userData.appearanceRole = 'suspensionJoint';
    suspensionJointIM.userData.suspensionPattern = suspensionPattern.id;
    suspensionJointIM.userData.suspensionPatternLabel = suspensionPattern.label;
    suspensionJointIM.userData.suspensionGeometryProfile = 'stepped-forged-boss-v1';
    suspensionJointIM.userData.suspensionPlacement = 'inboard-behind-road-wheel';
    suspensionJointIM.userData.suspensionStationCount = wheelZs.length;
    suspensionJointIM.castShadow = false;
    suspensionJointIM.receiveShadow = true;
    suspensionJointIM.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    lodWrap(hullG, suspensionJointIM);
    disposables.push(suspensionJointGeo);
  };
  const buildRunningGearRunningGearStage16 = (): void => {
    buildRunningGearReceiptStage6();
  };
  buildRunningGearRunningGearStage16();

  // Hydro lane 274: each eligible station's unit, seated under the track's top run and the return rollers.
  let hydraulicRig: HydraulicUnitRig | null = null;
  if (hydraulicStyle) {
    const upperRunY = (z: number): number => {
      let best = -Infinity;
      for (let i = 0; i < pts.length; i++) {
        const a = pts[i], b = pts[(i + 1) % pts.length];
        if ((a[0] - z) * (b[0] - z) > 0) continue;
        const dz = b[0] - a[0];
        const y = Math.abs(dz) < 1e-6 ? Math.max(a[1], b[1]) : a[1] + (b[1] - a[1]) * ((z - a[0]) / dz);
        if (y > best) best = y;
      }
      return best;
    };
    const slotOutboardAbsX = (side: Side): number =>
      xcForSide(side) + wheelOutsetForSide(side) - sourceWheelBack[side] - suspensionWheelClearance;
    // the band (and its shoes) only bound the slot where its inner edge reaches inboard of the slot's outboard limit
    const bandOverSlot = (side: Side): boolean =>
      xcForSide(side) - trackW * 0.5 * Math.max(1, shoeWidthScale) - 0.01 < slotOutboardAbsX(side);
    const rollerHalfWidth = Math.max(cfg.returnRollerWidthM ?? 0, trackW * 0.69) * 0.5;
    const ceilingY = (side: Side, z0: number, z1: number): number => {
      let ceiling = Infinity;
      if (bandOverSlot(side)) {
        for (let k = 0; k <= 4; k++) ceiling = Math.min(ceiling, upperRunY(z0 + (z1 - z0) * k / 4) - trackTh * 0.5);
      }
      for (const roller of rollerEntries) {
        if (Math.sign(roller.x) !== side || roller.z + roller.r < z0 || roller.z - roller.r > z1) continue;
        // a roller body over the slot bounds it from its underside; one outboard of it only by its spindle
        const overSlot = Math.abs(roller.x) - rollerHalfWidth < slotOutboardAbsX(side);
        ceiling = Math.min(ceiling, overSlot ? roller.y - roller.r : roller.y - 0.035);
      }
      return ceiling;
    };
    const floorY = (side: Side, z0: number, z1: number): number => {
      if (!bandOverSlot(side)) return -Infinity;
      let floor = -Infinity;
      for (let k = 0; k <= 4; k++) floor = Math.max(floor, trackBandLowestY(pts, z0 + (z1 - z0) * k / 4) + trackTh * 0.5);
      // the ground run rises with the wheels (deformBand): a part fixed to the hull must clear it at full compression
      return floor + suspensionCompressionM;
    };
    const ranked = [...wheelZs.keys()].sort((a, b) => wheelZs[b] - wheelZs[a]);
    const links = suspensionEntries.filter((_, k) => hydraulicStationCarriesUnit(
      hydraulicStyle, ranked.indexOf(Math.floor(k / 2)), wheelZs.length));
    const bodyMaterial = mats.wheelsRecessed || mats.dark || mats.spareTrack;
    // only an external strut shows a rod; its polished steel joins the vehicle set's registration
    const rodMaterial = hydraulicStyle.kind === 'external-strut'
      ? tagVehicleMaterial(cloneVehicleMaterial(mats.dark as THREE.MeshStandardMaterial, (m) => {
        m.color.setHex(HYDRAULIC_ROD_HEX);
        m.roughness = 0.3;
        m.metalness = 0.85;
      }), 'polishedSteel', 'hydraulic-rod')
      : null;
    const built = buildHydraulicUnits({
      kind: hydraulicStyle.kind, links, wheelR, armWidth, armHeight, bossHalfWidth: bossWidth * 0.5,
      compressionM: suspensionCompressionM, high: !!q,
      slot: {
        outboardAbsX: slotOutboardAbsX, ceilingY, floorY,
        clearOfEnds: (y, z, r) => [sprocket, idler].every((end) => !end || Math.hypot(y - end.y, z - end.z)
          > Math.max(end.r, end.trackR ?? 0, end.rimR ?? 0, end.toothTipRadiusM ?? 0) + r + 0.015),
      },
      bodyMaterial,
      rodMaterial: rodMaterial ?? bodyMaterial,
    });
    hydraulicRig = built.rig;
    if (runningGearReceipt) runningGearReceipt.hydraulicUnits = built.receipt;
    if (hydraulicRig) {
      for (const im of [hydraulicRig.bodyIM, hydraulicRig.rodIM]) {
        if (!im) continue;
        im.userData.runningGear = true;
        im.userData.runningGearUnitId = runningGearUnitId;
        im.userData.suspensionPattern = suspensionPattern.id;
        lodWrap(hullG, im);
        disposables.push(im.geometry);
      }
    }
    if (rodMaterial) disposables.push(rodMaterial);
  }
  const suspensionLinks: SuspensionLinkRig = {
    suspensionEntries, wheelR, suspensionDimensions, suspensionIM, suspensionJointIndices, suspensionJointIM,
    sideTurned: !!hydraulicStyle, hydraulic: hydraulicRig,
  };
  const buildRunningGearAssemblyStage8 = (): void => {
    updateSuspensionLinks(suspensionLinks);
    // Profile-specific dish/rim decoration must participate in the exact same
    // suspension matrices as the canonical road wheels. Historically several
    // builders added shallow cylinders/rings to hullG after this call; those
    // faces stayed parked while the real wheels travelled, producing a visible
    // second wheel row. Keep optional face anatomy as additional instanced
    // layers of this one wheel train instead.
    for (const [layerIndex, layer] of faceLayers.entries()) {
      if (!layer?.geometry || !layer?.material) continue;
      addRoadWheelLayerUnchecked(layer.geometry, layer.material, {
        ...layer,
        name: layer.name || `gearRoadWheelDetail${layerIndex + 1}`,
      });
    }
    // Nation construction face layers take this hull's own running-gear paints by role (runningGearFinish.ts).
    for (const layer of nationLayers) {
      const material = layer.paint === 'dish' ? dishMat : layer.paint === 'rubber' ? tireMat : mats.dark;
      addRoadWheelLayerUnchecked(layer.geometry, material,
        { side: layer.side, outset: layer.outset, appearanceRole: layer.role, name: layer.name });
    }
    if (rollerEntries.length) {
      if(cfg.returnRollerGeometry){
        // Per-group material roles must survive normalization: an object-wide
        // wheelTire role would wrongly repaint the entire closed rotor rubber.
        mkInst(cfg.returnRollerGeometry,[mats.rubber,mats.wheels],rollerEntries,
          undefined,'gearReturnRollerRotors');
      }else{
      const rollerSeg = Math.max(8, seg - 6);
      const rollerTire = cfg.returnRollerStockGeometry?.tire ?? mergeAll([
        cylX(rollerR, trackW * 0.50, rollerSeg),
        cylX(rollerR * 0.92, trackW * 0.54, rollerSeg),
      ]);
      const rollerDish = cfg.returnRollerStockGeometry?.disc ?? mergeAll([
        cylX(rollerR * 0.76, trackW * 0.57, rollerSeg),
        cylX(rollerR * wheelPattern.rollerHub, trackW * 0.63, 8),
        cylX(rollerR * 0.18, trackW * 0.69, 8),
      ]);
      if (cfg.returnRollerWidthM !== undefined) {
        const axialScale = cfg.returnRollerWidthM / (trackW * .69);
        rollerTire.scale(axialScale, 1, 1);
        rollerDish.scale(axialScale, 1, 1);
      }
      mkInst(rollerTire, mats.rubber, rollerEntries, 'wheelTire', 'gearReturnRollerTires');
      mkInst(rollerDish, mats.wheels, rollerEntries, 'wheelDish', 'gearReturnRollerDiscs');
      }
      if (cfg.returnRollerHullHalfWidthM !== undefined) {
        const receiver = cfg.returnRollerHullHalfWidthM;
        const width = cfg.returnRollerWidthM ?? trackW * .69;
        const centers = [xcLeft, xcRight].map(center => center
          - (cfg.returnRollerInsetM ?? 0) + (cfg.returnRollerOutsetM ?? 0));
        const lengths = centers.map(center => center - width / 2 - receiver + .003);
        if (!Number.isFinite(receiver) || receiver <= 0 || lengths.some(n => n <= 0 || n > .8))
          throw new RangeError('Invalid native return-roller receiver');
        for (const side of [-1, 1] as const) {
          const length = lengths[side < 0 ? 0 : 1], radius = Math.min(.025, rollerR * .30);
          const stock = cylX(radius, length, q ? 8 : 4);
          const mounting = rollerEntries.filter(e => Math.sign(e.x) === side).map(e => ({
            ...e, x: side * (receiver + length / 2),
          }));
          mkInst(stock, mats.wheels, mounting, 'wheelDish', 'gearReturnRollerSpindles');
        }
      }
    }
  };
  const buildRunningGearRunningGearStage17 = (): void => {
    buildRunningGearAssemblyStage8();
  };
  buildRunningGearRunningGearStage17();

  // sprocket + idler as two-material spinner assemblies (they spin about X).
  // r9: BOTH end wheels now render in worn track steel with dark recess /
  // teeth / bolts (idlerGeo/sprocketGeo return { body, dark }) — the r8
  // scheme-painted single-albedo drums rendered as featureless flat painted
  // discs at closeup, the judged shot's worst failure. Steel end wheels also
  // separate cleanly from the scheme-painted road wheels.
  const spinners: WheelSpinner[] = [];
  const spinnerInstances: SpinnerBatchRecord[] = [];
  const armFollowers: WheelArmFollower[] = [];
  const sprocketWrap = endpointWrap(sprocket, trackWrapClearanceM(trackTh));
  const idlerWrap = endpointWrap(idler, trackWrapClearanceM(trackTh));
  const bandOuterR = sprocketWrap + trackTh / 2;
  // r5 track gate: end drums widened toward the band width — the old 0.7/0.62
  // drums left the outermost interleave row standing PROUD of the sprocket
  // face (the "non-concentric flat camo disc inside the wrap" read) and a
  // see-through slot between rim plates on the modern rigs.
  // r7b: the toothed carrier rings ride the BAND edges (ringSpan = trackW) so
  // the drive end reads toothed from the side; teeth spaced at the link pitch.
  // cfg.endRingSpan opt-in (m48a5_patton r8, §F.2 — default byte-identical): the
  // toothed carrier rings ride ringSpan = trackW (the r7b band-edge law),
  // whose cluster reaches xc + ~0.553·trackW — on the m48a5_patton's wide-track
  // gear that authored past the committed W/2 and silently width-rescaled
  // the whole build ×0.9921 (probe-frame law receipt in the m48a5_patton packet).
  // Radial tooth reach is untouched; the rings pull inboard only.
  const resolveEndWheelGeometry = () => {
    const sprocketEngagementR = (sprocket.trackR ?? sprocket.r) + sprocketWrap;
    const sg = sprocketGeo(sprocket.r, trackW * 0.80, seg, 12, sourceToothTip(sprocket,sprocket.r + bandOuterR),
      lp, cfg.endRingSpan ?? trackW, wheelPattern, cfg.sprocketTeeth !== false,
      sprocketEngagementR, cfg.sprocketStockGeometry);
    const ig = cfg.idlerGeometry ? {
      body: unindexedNativeEndStock(cfg.idlerGeometry.body),
      dark: unindexedNativeEndStock(cfg.idlerGeometry.dark),
    } : idlerGeo(idler.r, trackW * 0.74, seg, wheelPattern);
    return {
      sg,
      ig,
      sprocketDepthScale: cfg.sprocketDepthScale ?? cfg.endWheelDepthScale ?? 1,
      idlerDepthScale: cfg.idlerDepthScale ?? cfg.endWheelDepthScale ?? 1,
      sprocketSpinR: sg.toothCount
        ? (cfg.sprocketStockGeometry ? sg.toothCount * lp / (Math.PI * 2) : sg.toothPitchRadius)
        : (sprocket.trackR ?? sprocket.r) + sprocketWrap,
      idlerSpinR: (idler.trackR ?? idler.r) + idlerWrap,
    };
  };
  const {
    sg,
    ig,
    sprocketDepthScale,
    idlerDepthScale,
    sprocketSpinR,
    idlerSpinR,
  } = resolveEndWheelGeometry();
  // Some armored bays require full-radius terminal wheels but expose only a
  // narrow shoe corridor. Keep their radial anatomy and spin unchanged while
  // seating the complete wheel face behind the tread's outboard plane. This
  // is a geometry-space depth correction, not renderOrder/polygonOffset, so
  // it remains correct from every camera and costs no additional draw call.
  const buildRunningGearAssemblyStage9 = (): void => {
    if (sprocketDepthScale !== 1) {
      sg.body.scale(sprocketDepthScale, 1, 1);
      sg.dark.scale(sprocketDepthScale, 1, 1);
      sg.leftBody?.scale(sprocketDepthScale, 1, 1);
      sg.leftDark?.scale(sprocketDepthScale, 1, 1);
    }
    if (idlerDepthScale !== 1) {
      ig.body.scale(idlerDepthScale, 1, 1);
      ig.dark.scale(idlerDepthScale, 1, 1);
    }
  };
  const buildRunningGearRunningGearStage18 = (): void => {
    buildRunningGearAssemblyStage9();
  };
  buildRunningGearRunningGearStage18();
  const buildRunningGearAssemblyStage10 = (): void => {
    disposables.push(sg.body, sg.dark, ig.body, ig.dark);
  };
  const buildRunningGearRunningGearStage19 = (): void => {
    buildRunningGearAssemblyStage10();
  };
  buildRunningGearRunningGearStage19();
  // End-wheel BODIES always take scheme paint (crews paint sprocket/idler
  // with the vehicle; the bare near-black drums were the r5 "hollow wrap" /
  // "track circles a void" read) — teeth, recess rings and bolts stay dark.
  // (owner 2026-09-22 running-gear finish: the end-wheel bodies are the same scheme wheel paint as the road-wheel
  // dishes beside them; the former `endWheelHex` clone left with the other per-hull wheel hexes.)
  const steelMat = mats.wheels || (paintedEnds ? mats.detail : mats.trackLink);
  const darkMat = mats.spareTrack || mats.dark;
  const stockMirrors = sg.leftBody && sg.leftDark
    ? new Map([[sg.body, sg.leftBody], [sg.dark, sg.leftDark]]) : null;
  if (stockMirrors) disposables.push(...stockMirrors.values());
  const buildRunningGearReceiptStage7 = (): void => {
    if (P.batchStatic) {
      const buildRunningGearAssemblyCourse1 = (): void => {
        const addSpinnerBatch = (
          items: SpinnerBatchItem[],
          material: THREE.Material,
          name: string,
          appearanceRole: string,
        ): void => {
          let vertexCapacity = 0;
          let indexCapacity = 0;
          for (const { geo } of items) {
            vertexCapacity += geo.getAttribute('position').count;
            indexCapacity += geo.index?.count || 0;
            const mirror = stockMirrors?.get(geo);
            if (mirror) { vertexCapacity += mirror.getAttribute('position').count; indexCapacity += mirror.index?.count || 0; }
          }
          const batch = new THREE.BatchedMesh(
            items.length * 2,
            vertexCapacity,
            Math.max(indexCapacity, vertexCapacity * 2),
            material,
          );
          batch.userData.runningGear = true;
          batch.userData.runningGearUnitId = runningGearUnitId;
          batch.userData.trackShoePitchM = lp;
          batch.userData.runningGearEndKind = 'sprocket';
          batch.userData.trackSpinRadiusM = sprocketSpinR;
          batch.userData.sprocketToothCount = sg.toothCount;
          batch.userData.wheelPattern = wheelPattern.id;
          batch.userData.wheelPatternLabel = wheelPattern.label;
          batch.userData.appearanceRole = appearanceRole;
          batch.name = name;
          batch.castShadow = false;
          batch.receiveShadow = true;
          const entries: SpinnerBatchEntry[] = [];
          for (const { geo, end, spinR } of items) {
            const geometryId = batch.addGeometry(geo);
            const mirror = stockMirrors?.get(geo);
            const leftGeometryId = mirror ? batch.addGeometry(mirror) : geometryId;
            for (const side of [-1, 1] as const) {
              entries.push({
                instanceId: batch.addInstance(side < 0 ? leftGeometryId : geometryId),
                side, r: spinR,
                x: side * (xcForSide(side) + endpointAxleOutset(end,side)), y: end.y, z: end.z,
                scaleX: endpointAxialScale(end,side),
              });
            }
          }
          hullG.add(batch);
          spinnerInstances.push({ batch, entries });
        };
        addSpinnerBatch([
          { geo: sg.body, end: sprocket, spinR: sprocketSpinR },
          { geo: ig.body, end: idler, spinR: idlerSpinR },
        ], steelMat, 'gearEndWheelBody', 'wheelDish');
        addSpinnerBatch([
          { geo: sg.dark, end: sprocket, spinR: sprocketSpinR },
          { geo: ig.dark, end: idler, spinR: idlerSpinR },
        ], darkMat, 'gearEndWheelHardware', 'trackHardware');
      };
      buildRunningGearAssemblyCourse1();
    } else {
      const buildRunningGearAssemblyCourse2 = (): void => {
        const endWheels: Array<[typeof sg | typeof ig, GearEndpoint]> = [
          [sg, sprocket], [ig, idler],
        ];
        const addEndWheelLayer = (
          gp: typeof sg | typeof ig,
          end: GearEndpoint,
          geo: THREE.BufferGeometry,
          mat: THREE.Material,
        ): void => {
          const name = geo === gp.body ? 'gearEndWheelBody' : 'gearEndWheelHardware';
          for (const side of [-1, 1] as const) {
            const sideXc = xcForSide(side);
            const mesh = new THREE.Mesh(side < 0 ? stockMirrors?.get(geo) ?? geo : geo, mat);
            mesh.userData.runningGear = true;
            mesh.userData.runningGearUnitId = runningGearUnitId;
            mesh.userData.runningGearEndKind = gp === sg ? 'sprocket' : 'idler';
            mesh.userData.trackShoePitchM = lp;
            mesh.userData.trackSpinRadiusM = gp === sg ? sprocketSpinR : idlerSpinR;
            if (gp === sg) mesh.userData.sprocketToothCount = sg.toothCount;
            mesh.userData.wheelPattern = wheelPattern.id;
            mesh.userData.wheelPatternLabel = wheelPattern.label;
            mesh.userData.appearanceRole = geo === gp.body ? 'wheelDish' : 'trackHardware';
            mesh.name = name;
            mesh.position.set(side * (sideXc + endpointAxleOutset(end,side)), end.y, end.z);
            mesh.scale.x=endpointAxialScale(end,side);
            mesh.castShadow = false;
            mesh.receiveShadow = true;
            hullG.add(mesh);
            spinners.push({
              mesh,
              r: gp === sg ? sprocketSpinR : idlerSpinR,
              side,
            });
          }
        };
        const addEndWheel = (gp: typeof sg | typeof ig, end: GearEndpoint): void => {
          const layers: Array<[THREE.BufferGeometry, THREE.Material]> = [
            [gp.body, steelMat], [gp.dark, darkMat],
          ];
          for (const [geo, mat] of layers) addEndWheelLayer(gp, end, geo, mat);
        };
        const buildRunningGearReceiptStage13 = (): void => {
          for (const [gp, end] of endWheels) {
            // body + dark stay directly under hullG (never a wrapper Group:
            // modelLoader.applySwap hides procedural Mesh/LOD/InstancedMesh children
            // on a mesh swap — a Group would survive and leave orphaned wheels).
            addEndWheel(gp, end);
          }
        };
        buildRunningGearReceiptStage13();
      };
      buildRunningGearAssemblyCourse2();
    }
  };
  const buildRunningGearRunningGearStage21 = (): void => {
    buildRunningGearReceiptStage7();
  };
  buildRunningGearRunningGearStage21();

  // The course above is the sole geometry/animation source. Its texture
  // repeat is exactly four measured shoes, including profile-specific pitch.
  const carrierWidth=sourceTrackCarrierWidth(cfg);
  const tg = trackBandGeo(pts, carrierWidth, trackTh, trackTextureRepeatM,cfg.trackCarrierWidthStations);
  const buildRunningGearAssemblyStage12 = (): void => {
    disposables.push(tg);
  };
  const buildRunningGearRunningGearStage22 = (): void => {
    buildRunningGearAssemblyStage12();
  };
  buildRunningGearRunningGearStage22();
  // r1 per-wheel articulation: each side owns its OWN geometry so the bottom
  // run can deform to follow the road wheels' suspension travel (the shared
  // band was the "road-wheel line stays rigidly parallel to the hull" tell —
  // wheels conformed to the terrain but the rigid band above them hid it).
  const tgL = tg.clone(), tgR = tg.clone();
  const tgLPosition = tgL.getAttribute('position');
  const tgRPosition = tgR.getAttribute('position');
  const buildRunningGearAssemblyStage13 = (): void => {
    if (!(tgLPosition instanceof THREE.BufferAttribute)
      || !(tgRPosition instanceof THREE.BufferAttribute)) {
      throw new TypeError('Track bands require mutable buffer positions');
    }
    tgLPosition.setUsage(THREE.DynamicDrawUsage);
    tgRPosition.setUsage(THREE.DynamicDrawUsage);
  };
  const buildRunningGearRunningGearStage23 = (): void => {
    buildRunningGearAssemblyStage13();
  };
  buildRunningGearRunningGearStage23();
  const bandBasePos = tg.getAttribute('position').array.slice();
  // The rest copy each deformation restores from. Profiles may add an inner lining to a native carrier AFTER the
  // gear is built (Merkava X); the first active deformation captures the lined rest so the lining survives —
  // bandBasePos stays the unlined carrier the fit and the shoe samplers measure from (2026-09-17).
  const bandRestPos: Partial<Record<Side, Float32Array>> = {};
  const buildRunningGearAssemblyStage14 = (): void => {
    disposables.push(tgL, tgR);
  };
  const buildRunningGearRunningGearStage24 = (): void => {
    buildRunningGearAssemblyStage14();
  };
  buildRunningGearRunningGearStage24();
  // Most tanks use the shared neutral track texture at full strength. Some
  // families need a warmer oxidized-steel response to keep the band from
  // inheriting a green/blue environmental cast under their dark camouflage.
  // Clone only for explicit profile overrides so the fleet default and the
  // independently scrolling texture maps remain unchanged.
  const trackBandMaterial = (
    source: THREE.MeshStandardMaterial,
  ): THREE.MeshStandardMaterial => {
    if (cfg.trackBandHex == null
      && cfg.trackBandRoughness == null
      && cfg.trackBandEnvMapIntensity == null) return source;
    const material = cloneVehicleMaterial(source); // 2026-10-04: the band's cascade registration with it (materials.ts)
    if (cfg.trackBandHex != null) material.color.setHex(cfg.trackBandHex);
    if (cfg.trackBandRoughness != null) material.roughness = cfg.trackBandRoughness;
    if (cfg.trackBandEnvMapIntensity != null) {
      material.envMapIntensity = cfg.trackBandEnvMapIntensity;
    }
    material.name = source.name;
    material.userData = {
      ...(source.userData || {}),
      trackBandFinish: {
        colorHex: material.color.getHex(),
        roughness: material.roughness,
        envMapIntensity: material.envMapIntensity,
      },
    };
    disposables.push(material);
    return material;
  };
  const bandLoopPoints: readonly TrackPoint[] = Object.freeze(pts.map((point): TrackPoint => [point[0], point[1]]));
  // the outer road wheels authored above the common seat (endRoadWheels liftM): the support span reaches past them
  // (drawnBandContact); absent on every band whose end wheels sit at the seat
  const liftedEnds = cfg.wrapEndRoadWheels === false ? null : endRoadWheels(wheelZs, wheelY, wheelR, wheelYs);
  const raisedEndZs = liftedEnds && (liftedEnds.front.liftM || liftedEnds.rear.liftM)
    ? Object.freeze({ front: liftedEnds.front.liftM ? liftedEnds.front.z : null, rear: liftedEnds.rear.liftM ? liftedEnds.rear.z : null })
    : null;
  const tl = new THREE.Mesh(tgL, trackBandMaterial(mats.trackL));
  const buildRunningGearReceiptStage8 = (): void => {
    tl.name = 'gearTrackBandL';
    tl.userData.runningGear = true;
    tl.userData.runningGearUnitId = runningGearUnitId;
    tl.userData.runningGearSide = -1;
    tl.userData.trackTextureRepeatM = trackTextureRepeatM;
    tl.userData.appearanceRole = 'trackBand';
    // the band's own course: the published track contact is read off it where the finished build draws it
    tl.userData.trackLoopPoints = bandLoopPoints;
    if (raisedEndZs) tl.userData.trackLoopRaisedEndZs = raisedEndZs;
    tl.position.x = -xcLeft;
  };
  const buildRunningGearRunningGearStage25 = (): void => {
    buildRunningGearReceiptStage8();
  };
  buildRunningGearRunningGearStage25();
  const tr = new THREE.Mesh(tgR, trackBandMaterial(mats.trackR));
  const buildRunningGearReceiptStage9 = (): void => {
    tr.name = 'gearTrackBandR';
    tr.userData.runningGear = true;
    tr.userData.runningGearUnitId = runningGearUnitId;
    tr.userData.runningGearSide = 1;
    tr.userData.trackTextureRepeatM = trackTextureRepeatM;
    tr.userData.appearanceRole = 'trackBand';
    tr.userData.trackLoopPoints = bandLoopPoints;
    if (raisedEndZs) tr.userData.trackLoopRaisedEndZs = raisedEndZs;
    tr.position.x = xcRight;
    tl.castShadow = tl.receiveShadow = tr.castShadow = tr.receiveShadow = true;
    hullG.add(tl, tr);
  };
  const buildRunningGearRunningGearStage26 = (): void => {
    buildRunningGearReceiptStage9();
  };
  buildRunningGearRunningGearStage26();

  // ---- individual link pads instanced along the loop (both sides) ----------
  const nP = pts.length;
  const rOut = trackTh / 2 + TRACK_SHOE_BAND_GAP_M;
  const integratedShoe = cfg.trackShoeBuilder ? cfg.trackShoeBuilder({
    trackW, pitch: lp, pattern: trackPattern, pinCapOuter, radialScale: shoeRadialScale,
    widthScale: shoeWidthScale, section: cfg.trackLinkCrossSection, far: false, high: Boolean(q),
    guideProfile: cfg.trackGuideProfile, outsole: cfg.trackOutsoleDimensions,
  }) : trackShoeGeometry(
    trackW, lp, trackPattern, pinCapOuter,
    shoeRadialScale, shoeWidthScale, cfg.trackLinkCrossSection,
  );
  const simplifiedShoe = cfg.trackShoeBuilder ? cfg.trackShoeBuilder({
    trackW, pitch: lp, pattern: trackPattern, pinCapOuter, radialScale: shoeRadialScale,
    widthScale: shoeWidthScale, section: cfg.trackLinkCrossSection, far: true, high: Boolean(q),
    guideProfile: cfg.trackGuideProfile, outsole: cfg.trackOutsoleDimensions,
  }) : simplifiedTrackShoeGeometry(
    trackW, lp, trackPattern, shoeRadialScale, shoeWidthScale,
    cfg.trackLinkCrossSection, pinCapOuter,
  );
  bakeTrackShoeWear(integratedShoe, trackPattern);
  bakeTrackShoeWear(simplifiedShoe, trackPattern);
  const buildRunningGearAssemblyStage15 = (): void => {
    if (cfg.trackShoeBuilder) {
      validateNativeGearSolid(integratedShoe, 'Native near shoe');
      validateNativeGearSolid(simplifiedShoe, 'Native far shoe');
      if (integratedShoe === simplifiedShoe) throw new TypeError('Native shoe streams require distinct owned geometry');
    }
    disposables.push(integratedShoe, simplifiedShoe);
  };
  const buildRunningGearRunningGearStage27 = (): void => {
    buildRunningGearAssemblyStage15();
  };
  buildRunningGearRunningGearStage27();
  // Family-specific neutral steel palettes keep the shoe constructions
  // readable without creating a pale second track. Per-instance colors are
  // assigned once below; this remains one InstancedMesh / one draw call.
  // 2026-10-04 (the vehicle-look lane): the shoes join the link material's cascade registration, readability hook and
  // program key (materials.ts cloneVehicleMaterial). Material.clone() drops onBeforeCompile and three's copy resets the
  // defines, and the merkava r12 re-attach brought back the readability floor alone: the shoes lit with all four
  // cascade suns at once (about four times the sun on a lit face, unshadowed outside the near cascade) and wrote no sun
  // state or vehicle tag, so the aerial pass took them for ground cards (vehicleGroundOcclusion.ts).
  const padMat = cloneVehicleMaterial(mats.trackLink || mats.dark);
  const buildRunningGearReceiptStage10 = (): void => {
    padMat.color=new THREE.Color(0xffffff);
    // Shoes use instanceColor, which Three enables independently, multiplied by the worn-steel vertex colours both
    // shoe streams carry (bakeTrackShoeWear, fleet lane round 1).
    padMat.vertexColors = true;
    padMat.roughness=0.97;
    padMat.metalness=0.08;
    padMat.userData = { ...(padMat.userData || {}), appearanceRole: 'trackPad',
      appearanceColorSource: 'instance-palette' };
    padMat.name = 'cot:track-pad';
    disposables.push(padMat);
  };
  const buildRunningGearRunningGearStage28 = (): void => {
    buildRunningGearReceiptStage10();
  };
  buildRunningGearRunningGearStage28();
  const padIM = new THREE.InstancedMesh(integratedShoe,padMat,nLinks*2);
  const shadePalette = trackPattern.shadePalette;
  let shadePhase = 0;
  const buildRunningGearAssemblyStage16 = (): void => {
    // The schema-1 spelling (tankIdAliases.ts): an id rename keeps the track shade.
    for (const ch of tankSeedId(builderSpec.id)) shadePhase = (shadePhase * 33 + ch.charCodeAt(0)) >>> 0;
  };
  const buildRunningGearRunningGearStage29 = (): void => {
    buildRunningGearAssemblyStage16();
  };
  buildRunningGearRunningGearStage29();
  const shade = new THREE.Color();
  const buildRunningGearReceiptStage11 = (): void => {
    for (let sideIndex = 0; sideIndex < 2; sideIndex++) {
      for (let linkI = 0; linkI < nLinks; linkI++) {
        // Broad, deterministic cadence: adjacent links differ subtly, while
        // seven-link runs share enough tone to avoid television-static noise.
        const shadeIndex = (shadePhase + linkI + Math.floor(linkI / 7)
          + sideIndex * 2) % shadePalette.length;
        padIM.setColorAt(sideIndex * nLinks + linkI, shade.setHex(shadePalette[shadeIndex]));
      }
    }
    if (!padIM.instanceColor) throw new Error('Track-pad instance colors were not created');
    padIM.instanceColor.setUsage(THREE.StaticDrawUsage);
    padIM.instanceColor.needsUpdate = true;
    padIM.name = 'gearTrackPads';
    padIM.userData.appearanceRole = 'trackPad';
    padIM.userData.runningGearUnitId = runningGearUnitId;
    padIM.userData.trackShoeCountPerSide = nLinks;
    padIM.userData.trackShoePitchM = lp;
    padIM.userData.trackLoopLengthM = loopLen;
    padIM.userData.trackShoePadCoverageRatio = trackPattern.padCoverage;
    padIM.userData.trackShoeDetailMode = shoeDetailMode;
    padIM.userData.trackPatternId = trackPattern.id;
    padIM.userData.trackPatternLabel = trackPattern.label;
    padIM.userData.trackShoeRadialScale = shoeRadialScale;
    padIM.userData.trackShoeWidthScale = shoeWidthScale;
    padIM.userData.trackShoeOutboardOffset = shoeOutboardOffset;
    padIM.userData.trackShoeBandGapM = TRACK_SHOE_BAND_GAP_M;
    padIM.userData.trackShoeCenterOffsetM = rOut;
    if(cfg.rigidLinkChords)padIM.userData.trackRigidLinkChords = true;
    padIM.userData.trackShoeShadePalette = [...shadePalette];
  };
  const buildRunningGearRunningGearStage30 = (): void => {
    buildRunningGearReceiptStage11();
  };
  buildRunningGearRunningGearStage30();
  const linkMeshes=[padIM];
  const simplifiedPadIM = new THREE.InstancedMesh(
    simplifiedShoe, padMat, nLinks * 2,
  );
  // Both levels represent the same articulated chain. Sharing the exact
  // matrix/color attributes avoids a second per-frame instance-buffer upload.
  const buildRunningGearReceiptStage12 = (): void => {
    simplifiedPadIM.instanceMatrix = padIM.instanceMatrix;
    simplifiedPadIM.instanceColor = padIM.instanceColor;
    simplifiedPadIM.name = 'gearTrackPadsSimplified';
    simplifiedPadIM.userData = {
      ...padIM.userData,
      appearanceRole: 'trackPadSimplified',
      trackShoeDetailMode: 'distance-simplified',
      trackShoeSourceDetailMode: shoeDetailMode,
      trackShoeSimplifiedDistanceM: TRACK_SHOE_SIMPLIFIED_DIST_M,
      runningGear: true,
    };
    simplifiedPadIM.castShadow = false;
    simplifiedPadIM.receiveShadow = true;
    // The casting band alone casts the continuous shadow; the one detailed
    // instanced shoe follows its deformation and scroll state.
    for(const mesh of linkMeshes) {
      mesh.userData.runningGear = true;
      mesh.castShadow=false;
      mesh.receiveShadow=true;
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    }
    lodWrap(hullG, padIM, LOD1_DIST, {
      object: simplifiedPadIM,
      distance: TRACK_SHOE_SIMPLIFIED_DIST_M,
      hysteresis: 0.08,
    });
  };
  const buildRunningGearRunningGearStage31 = (): void => {
    buildRunningGearReceiptStage12();
  };
  buildRunningGearRunningGearStage31();

  // Loose shoes and wheels are created only after a break, preserving the
  // undamaged fleet's geometry envelope and sharing its material ownership.
  const ribMat = cloneVehicleMaterial(mats.trackLink || mats.dark); // 2026-10-04: in the cascade registration (materials.ts)
  // r7 (critic: the thrown band "reads as detached tan fence panels, not a
  // dark steel track ribbon"): FIXED dark tread-iron color — never derived
  // from a palette-tinted material, so a desert/tan scheme can never lighten
  // the shed band. Oily rolled steel: near-black warm grey, dead matte.
  const buildRunningGearAssemblyStage17 = (): void => {
    ribMat.color = new THREE.Color(0x232019);
    ribMat.roughness = 0.97;
    ribMat.metalness = 0.10;
    disposables.push(ribMat);
  };
  const buildRunningGearRunningGearStage32 = (): void => {
    buildRunningGearAssemblyStage17();
  };
  buildRunningGearRunningGearStage32();
  const tlY0 = tl.position.y, trY0 = tr.position.y;

  // ---- movement-solve contact metadata (RUNTIME DATA ONLY — no geometry) ----
  // gameplay_feel MOVEMENT r1 (fidelity-rebuild fallout): the movement.ts
  // support solve assumed every procedural visual's contact run spans
  // ±0.45 × hullLengthM at hull-local y = 0. The measured-curve rebuilds moved
  // wheelZs/wheelY/botY per tank (russia botY up to 0.15, patton/leopard
  // wheelY − wheelR down to 0.03, sepv2's whole gear deliberately riding the
  // print's raised floor line), so that assumption is stale fleet-wide:
  // parked tanks rendered up to +3.7 cm of daylight (procedural) and crest
  // driving perched on up to ~1 m of phantom contact per end. Publish the
  // EXACT as-built numbers for the solve (state.ts stamps ent.contactGeom):
  //   halfLenM/zCenterM — the flat ground-contact run (the trapezoid base
  //     trackLoopPoints actually lays down: road-wheel patch ± 0.5 wheelR);
  //   halfWidM          — outer track edge (xc + trackW/2);
  //   bottomYM          — hull-local Y of the lowest RENDERED gear surface at
  //     rest: min of band outer face, the shoe underside derived from that
  //     same face plus the fixed clearance, road-wheel bottoms and end-wheel
  //     wraps. createTank folds in the
  //     whole-visual rest scan (hull keels can undercut the gear on
  //     mask-sovereign rebuilds), so this is the gear-only floor.
  const gearPadBotY = botY - rOut - shoeOuterReach;
  const gearBandBotY = botY - trackTh / 2;
  let gearWheelBotY = Infinity;
  const buildRunningGearAssemblyStage18 = (): void => {
    for (const e of entries) if (e.road) gearWheelBotY = Math.min(gearWheelBotY, e.y - e.r);
    if (!Number.isFinite(gearWheelBotY)) gearWheelBotY = gearBandBotY;
  };
  const buildRunningGearRunningGearStage33 = (): void => {
    buildRunningGearAssemblyStage18();
  };
  buildRunningGearRunningGearStage33();
  // 2026-09-17: the loop already wraps the end wheels at their real engagement radius and never dips below
  // its ground run, so the band's lowest rendered face is the loop minimum minus half the band — the old
  // analytic `y - (r + bandOuterR)` used the visual rim radius plus the wrap allowance and put a phantom
  // contact plane 4 cm below the soles of every measured Abrams (the hull floated by that much).
  const gearEndBotY = pts.reduce((low, point) => Math.min(low, point[1]), Infinity) - trackTh / 2;
  const bandContact = bandGroundContact(pts);
  const gearContactGeom: GearContactGeometry = {
    halfLenM: (bandContact.zF - bandContact.zR) / 2,
    zCenterM: (bandContact.zF + bandContact.zR) / 2,
    halfWidM: Math.max(xcLeft, xcRight) + trackW / 2,
    bottomYM: Math.min(gearBandBotY, gearPadBotY, gearWheelBotY, gearEndBotY),
    endRise: { dzM: 0.4, frontM: 0.35, rearM: 0.35 },
  };
  gearContactGeom.bottomYM = continuousShoeFloor(gearContactGeom.bottomYM, cfg.continuousShoeFloorYM);
  // Wrap approach-rise: lowest band-centerline height in the 0.45 m just
  // BEYOND each end of the flat contact run, relative to the run. The solve
  // samples one guard point past each line end at this height so the rising
  // wrap pads cannot spear a steep bank the (correctly shorter) measured
  // contact span no longer touches — parked nose-to-wall, the pre-rebuild
  // 0.45 L phantom line used to prop the hull there by accident.
  const buildRunningGearAssemblyStage19 = (): void => {
    {
      // Interpolate the band centerline exactly at the guard z (loop points are
      // sparse — a whole approach tangent is two endpoints, and window-min
      // sampling caught upper-arc points on short overhangs). Min over all
      // loop crossings picks the bottom run/ramp, not the return run. The
      // rise is read from the band's own ground run (round 8: past the ends
      // bandGroundContact reads off the band, not the pinned span).
      const yF = trackBandLowestY(pts, bandContact.zF + 0.4);
      const yR = trackBandLowestY(pts, bandContact.zR - 0.4);
      // Clamped to the physical approach-rise band; no crossing (overhang past
      // the whole loop) keeps the guard near-inert at the max rise.
      const clampRise = (y: number): number => Math.min(0.35, Math.max(0.02, y));
      gearContactGeom.endRise = {
        dzM: 0.4,
        frontM: Number.isFinite(yF) ? clampRise(yF - bandContact.groundY) : 0.35,
        rearM: Number.isFinite(yR) ? clampRise(yR - bandContact.groundY) : 0.35,
      };
    }
  };
  const buildRunningGearRunningGearStage34 = (): void => {
    buildRunningGearAssemblyStage19();
  };
  buildRunningGearRunningGearStage34();
  // The conform solve rests each wheel on the ground measured relative to the
  // CONTACT plane (hull-local y = bottomYM — the surface the movement support
  // solve now seats on the terrain), not the y = 0 plane the pre-rebuild gear
  // happened to sit at. Without this, a bottomYM ≠ 0 rig would read a constant
  // ±bottomYM terrain deviation at every wheel and float/sink the whole wheel
  // train by that same deviation at rest.
  const conformPlaneY = gearContactGeom.bottomYM;

  // r1 per-bogie articulation: per-side sorted PROUD road wheels drive a
  // piecewise-linear offset field the deformable band bottom run and the
  // ground-run link pads sample, so wheel travel reads as suspension travel
  // of the whole running gear, not discs sliding behind a rigid band.
  const suspWheels: Record<Side, WheelEntry[]> = { [-1]: [], [1]: [] };
  const buildRunningGearAssemblyStage20 = (): void => {
    for (const e of entries) {
      // 2026-09-17: recessed (inner interleaved) wheels bear on the same band — leaving them out let a
      // drooping inner Tiger wheel cut 5 cm through a band that only followed the proud layers.
      if (!e.road) continue;
      suspWheels[e.x < 0 ? -1 : 1].push(e);
    }
    suspWheels[-1].sort((a, b) => a.z - b.z);
    suspWheels[1].sort((a, b) => a.z - b.z);
  };
  const buildRunningGearRunningGearStage35 = (): void => {
    buildRunningGearAssemblyStage20();
  };
  buildRunningGearRunningGearStage35();

  // Every band vertex has a fixed rest-space z and therefore a fixed pair of
  // suspension-wheel influences. Resolve that topology once instead of doing
  // a linear wheel search for every vertex of both bands on every animation
  // update. Crucially, derive the influence from the CROSS-SECTION CENTER,
  // not each face vertex: weighting outer and inner belt faces independently
  // sheared the band thickness and moved its visible centerline away from the
  // shoe course by several centimetres under suspension travel.
  //
  // trackBandGeo emits 24 non-indexed vertices per segment. This mask records
  // whether each duplicate belongs to segment endpoint f1 (otherwise f0).
  // Every duplicate at an endpoint therefore receives the same translation,
  // preserving the authored belt thickness while the shoes follow that same
  // translated center course plus TRACK_SHOE_BAND_GAP_M.
  const bandVertexUsesF1 = [
    1, 1, 0, 1, 0, 0,  // outer face
    0, 0, 1, 0, 1, 1,  // inner face
    0, 1, 1, 0, 1, 0,  // +X edge
    0, 0, 1, 0, 1, 1,  // -X edge
  ];
  // 2026-09-17: the loaded-run fit is the fleet default (owner: wheels glitching into the band on rough ground) —
  // the influence-weighted deformation alone lets a drooping end wheel's tire pass through its own ramp/wrap.
  const loadedContact = cfg.fitLoadedRun !== false ? loadedContactScratch(nP) : null;
  // the top run's lift over risen tires (liftUpperRunOverWheels), one scratch per band side
  const upperLift = { [-1]: upperRunScratch(nP), [1]: upperRunScratch(nP) } as Record<Side, ReturnType<typeof upperRunScratch>>;
  function buildBandInfluence(ws: WheelEntry[]) {
    const vertices: number[] = [];
    const wheelA: number[] = [];
    const wheelB: number[] = [];
    const weightA: number[] = [];
    const weightB: number[] = [];
    const dirtyVertex = new Uint8Array(bandBasePos.length / 3);
    const weights: BandWheelWeights = { a: -1, b: -1, wa: 0, wb: 0 };
    for (let vi = 0, j = 0; j < bandBasePos.length; vi++, j += 3) {
      const segmentBase = Math.floor(vi / 24) * 24;
      const usesF1 = bandVertexUsesF1[vi % 24] === 1;
      const outerVertex = segmentBase + (usesF1 ? 0 : 2);
      const innerVertex = segmentBase + (usesF1 ? 8 : 6);
      const by = (bandBasePos[outerVertex * 3 + 1]
        + bandBasePos[innerVertex * 3 + 1]) / 2;
      if (!ws.length) continue;
      const z = (bandBasePos[outerVertex * 3 + 2]
        + bandBasePos[innerVertex * 3 + 2]) / 2;
      resolveBandWheelWeights(ws, z, weights);
      const localWheelY = wheelYs ? weightedRoadWheelRestY(ws, weights, wheelY) : wheelY;
      if (by >= localWheelY) continue;
      const span = Math.max(localWheelY - botY, 1e-3);
      const vertical = Math.min((localWheelY - by) / span, 1) ** 2;
      weights.wa *= vertical;
      weights.wb *= vertical;
      if (weights.a < 0 || (Math.abs(weights.wa) + Math.abs(weights.wb) < 1e-8)) continue;
      vertices.push(vi);
      wheelA.push(weights.a);
      wheelB.push(weights.b);
      weightA.push(weights.wa);
      weightB.push(weights.wb);
      dirtyVertex[vi] = 1;
    }
    const triangles: number[] = [];
    for (let vi = 0; vi + 2 < dirtyVertex.length; vi += 3) {
      if (dirtyVertex[vi] || dirtyVertex[vi + 1] || dirtyVertex[vi + 2]) {
        triangles.push(vi * 3); // scalar position/normal-array offset
      }
    }
    return {
      vertices: Uint32Array.from(vertices),
      wheelA: Int16Array.from(wheelA), wheelB: Int16Array.from(wheelB),
      weightA: Float32Array.from(weightA), weightB: Float32Array.from(weightB),
      triangles: Uint32Array.from(triangles),
    };
  }
  const bandInfluence = {
    [-1]: buildBandInfluence(suspWheels[-1]),
    [1]: buildBandInfluence(suspWheels[1]),
  };

  // END-WHEEL RE-LAY (owner 2026-09-18: "the tracks appear sticky to the wheels … morphing to stick onto the wheels").
  // At rest each end of the loaded run leaves its outer road wheel on the common external tangent to the idler /
  // sprocket wrap (roadWheelWrap). The influence field then moved the wrap-arc and ramp vertices by a fading share
  // of the end wheel's travel and the loaded-run fit pushed whatever the moved tire intersected back onto the tire, so
  // a drooping end wheel wore the band like a sock: the arc followed the wheel down and the band climbed almost
  // vertically to rejoin a ramp that never pivoted (Bradley on the 18 m round course: 62 mm off the true tangent).
  // A real track pivots that ramp about the fixed end wheel: every frame the tangent is re-solved from the LIVE end
  // road-wheel seat circle to the fixed end-wheel wrap circle, and the road-wheel arc, the ramp stations and the
  // end-wheel arc below its top exit are re-laid along it by their rest fractions. With the end wheel at rest the
  // rest vertices stay byte for byte (garage reset, receipts).
  /** Common external tangent of the wheel seat circle and the end-wheel wrap circle, as the radial angle (arc()
   * convention: 0 = up, 90 = +z) shared by both tangent points — the same solve roadWheelWrap does for the authored
   * course, on measured radii so authored loops (KIT.trackLoopPoints studies) take part too. */
  // Per frame on every relay (layRelay), so nothing here allocates (gear-alloc-279): the circles come in and the angle
  // goes out through tangentIo, not as arguments or a return V8 would box when it does not inline the call.
  // tangentIo in: [0] endZ, [1] endY, [2] endRadius, [3] wheelZ, [4] wheelY (live), [5] wheelRadius; out: [6] the angle.
  const tangentIo = new Float64Array(7);
  const externalTangentDeg = (side: 'front' | 'rear'): boolean => {
    const endZ = tangentIo[0], endY = tangentIo[1], endRadius = tangentIo[2];
    const wheelZ = tangentIo[3], wheelYLive = tangentIo[4], wheelRadius = tangentIo[5];
    // hypot2 is Math.hypot bit for bit, and the pick is the stable sort's: the minus-spread root wins only when strictly
    // nearer the window's middle
    const dz = wheelZ - endZ, dy = wheelYLive - endY, distance = hypot2(dz, dy);
    if (distance <= Math.abs(endRadius - wheelRadius) + 1e-3) return false;
    const phi = Math.atan2(dz, dy);
    const spread = Math.acos(Math.max(-1, Math.min(1, (endRadius - wheelRadius) / distance)));
    const lo = side === 'front' ? 90 : 180, hi = lo + 90;
    const plus = ((((phi + spread) / D2R) % 360) + 360) % 360;
    const minus = ((((phi - spread) / D2R) % 360) + 360) % 360;
    const plusOk = plus > lo + 0.5 && plus < hi - 0.5, minusOk = minus > lo + 0.5 && minus < hi - 0.5;
    if (plusOk && minusOk) tangentIo[6] = Math.abs(plus - (lo + hi) / 2) - Math.abs(minus - (lo + hi) / 2) > 0 ? minus : plus;
    else if (plusOk) tangentIo[6] = plus;
    else if (minusOk) tangentIo[6] = minus;
    else return false;
    return true;
  };
  const buildEndRelay = (): EndRelay[] => {
    // the geometry is read off the authored course itself (a road-wheel arc down to the foot, a straight ramp, an
    // end-wheel arc), so kit courses and authored loops with the same structure both take part; an end whose course
    // does not carry that structure is left on the legacy law
    const endWheels = cfg.wrapEndRoadWheels === false ? null : endRoadWheels(wheelZs, wheelY, wheelR, wheelYs);
    if (!endWheels) return [];
    const nP = bandBasePos.length / 72;
    const restPoint = (index: number): [number, number] => {
      // course point `index` = f0 of cell `index`: the centreline is the midpoint of its outer (vertex 2) and inner
      // (vertex 6) duplicates — the same sample the loaded-run fit and the shoe sampler use
      const outer = (index * 24 + 2) * 3, inner = (index * 24 + 6) * 3;
      return [(bandBasePos[outer + 2] + bandBasePos[inner + 2]) / 2, (bandBasePos[outer + 1] + bandBasePos[inner + 1]) / 2];
    };
    const verticesOf = (index: number): number[] => {
      const list: number[] = [];
      const prev = (index - 1 + nP) % nP;
      for (let k = 0; k < 24; k++) {
        if (bandVertexUsesF1[k] === 1) list.push(prev * 24 + k); else list.push(index * 24 + k);
      }
      return list;
    };
    const angleAbout = (cz: number, cy: number, z: number, y: number): number => {
      const a = Math.atan2(z - cz, y - cy) / D2R; return a < 0 ? a + 360 : a;
    };
    const points: [number, number][] = [];
    for (let index = 0; index < nP; index++) points.push(restPoint(index));
    const relays: EndRelay[] = [];
    for (const side of ['front', 'rear'] as const) {
      const wheel = endWheels[side];
      const end = side === 'front' ? frontEnd : rearEnd;
      const inQuadrant = (a: number): boolean => side === 'front' ? a >= 90 - 1e-3 && a <= 180 + 1e-3 : a >= 180 - 1e-3 && a <= 270 + 1e-3;
      // the foot: the course point straight under the end road wheel's axle — the seated band centreline radius
      let footIndex = -1, footErr = Infinity;
      for (let index = 0; index < nP; index++) {
        const [z, y] = points[index];
        if (y >= wheel.y) continue;
        const err = Math.abs(z - wheel.z);
        if (err < footErr) { footErr = err; footIndex = index; }
      }
      if (footIndex < 0 || footErr > 1e-3) continue;
      const wheelRadius = wheel.y - points[footIndex][1]; // measured off the course: authored seats keep their own radius
      if (!(wheelRadius > 0.05 && wheelRadius < 1.0)) continue;
      // the road-wheel arc: consecutive course points from the foot outward at the seat radius (graded chords sit
      // on circumscribed radii up to R / cos 3°) inside the end's quadrant
      // the course runs clockwise in (z, y); which index direction leads from the foot to the tangent point depends on
      // the end, so both are tried and the longer run of seat-radius points wins
      const collect = (direction: number): EndRelayPoint[] => {
        const arc: EndRelayPoint[] = [{ index: footIndex, a: 180, rho: wheelRadius }];
        for (let k = 1; k < 64; k++) {
          const index = (footIndex + direction * k + nP * 64) % nP;
          const [z, y] = points[index];
          const rho = Math.hypot(z - wheel.z, y - wheel.y), a = angleAbout(wheel.z, wheel.y, z, y);
          if (rho < wheelRadius - 1e-4 || rho > wheelRadius / Math.cos(3 * D2R) + 1e-4 || !inQuadrant(a)) break;
          arc.push({ index, a, rho });
        }
        return arc;
      };
      const forward = collect(1), backward = collect(-1);
      const wheelArc = forward.length >= backward.length ? forward : backward;
      const direction = forward.length >= backward.length ? 1 : -1;
      if (wheelArc.length < 3) continue;
      const tangentPoint = wheelArc[wheelArc.length - 1];
      const restDeg = tangentPoint.a;
      // the end-wheel arc: the first course points past the ramp at one radius around the end centre, opening with the
      // point at the shared tangent angle; the radius is read off that point
      let cursor = (tangentPoint.index + direction + nP) % nP;
      const ramp: { index: number; t: number }[] = [];
      let endRadius = -1;
      for (let k = 0; k < 64; k++, cursor = (cursor + direction + nP) % nP) {
        const [z, y] = points[cursor];
        const aE = angleAbout(end.z, end.y, z, y), dE = Math.hypot(z - end.z, y - end.y);
        if (Math.abs(((aE - restDeg + 540) % 360) - 180) < 0.05 && dE > 0.05) { endRadius = dE; break; }
        ramp.push({ index: cursor, t: 0 });
      }
      if (endRadius < 0) continue;
      // the rest course must be the external tangent of the two measured circles
      tangentIo[0] = end.z; tangentIo[1] = end.y; tangentIo[2] = endRadius;
      tangentIo[3] = wheel.z; tangentIo[4] = wheel.y; tangentIo[5] = wheelRadius;
      if (!externalTangentDeg(side) || Math.abs(tangentIo[6] - restDeg) > 0.05) continue;
      const pW: [number, number] = [wheel.z + Math.sin(restDeg * D2R) * wheelRadius, wheel.y + Math.cos(restDeg * D2R) * wheelRadius];
      const pE: [number, number] = [end.z + Math.sin(restDeg * D2R) * endRadius, end.y + Math.cos(restDeg * D2R) * endRadius];
      const rampLen = Math.hypot(pE[0] - pW[0], pE[1] - pW[1]);
      let collinear = true;
      for (const station of ramp) {
        const [z, y] = points[station.index];
        station.t = ((z - pW[0]) * (pE[0] - pW[0]) + (y - pW[1]) * (pE[1] - pW[1])) / Math.max(rampLen * rampLen, 1e-9);
        const offLine = Math.abs((z - pW[0]) * (pE[1] - pW[1]) - (y - pW[1]) * (pE[0] - pW[0])) / Math.max(rampLen, 1e-9);
        if (offLine > 1.5e-3 || station.t <= 0 || station.t >= 1) collinear = false;
      }
      if (!collinear) continue;
      // the end-wheel arc from the tangent point up to its far end (the top exit, which stays fixed): consecutive
      // points at the end radius, angles unwrapped so a rear arc running through 360° rescales as one sweep
      const endArc: EndRelayPoint[] = [];
      let farDeg = restDeg, previous = restDeg;
      for (let k = 0; k < 64; k++, cursor = (cursor + direction + nP) % nP) {
        const [z, y] = points[cursor];
        const dE = Math.hypot(z - end.z, y - end.y);
        // subdivideLoadedRamps also splits the first long chord of a large wrap arc, leaving a station on the chord a
        // sagitta (≤ 2 cm) inside the circle — it belongs to the arc and keeps its own radius when re-laid
        if (dE > endRadius + 1.5e-3 || dE < endRadius - 0.02) break;
        let a = angleAbout(end.z, end.y, z, y);
        // unwrap toward the previous angle so the sweep is monotonic
        while (a - previous > 180) a -= 360;
        while (previous - a > 180) a += 360;
        endArc.push({ index: cursor, a, rho: dE });
        previous = a; farDeg = a;
      }
      if (endArc.length < 2) continue;
      const vertices = new Map<number, number[]>();
      for (const { index } of [...wheelArc, ...endArc, ...ramp]) vertices.set(index, verticesOf(index));
      const wheelIndex = wheelZs.indexOf(side === 'front' ? Math.max(...wheelZs) : Math.min(...wheelZs));
      const allVertices = Uint32Array.from([...vertices.values()].flat());
      relays.push({ side, wheelIndex, wheelZ: wheel.z, wheelRestY: wheel.y, wheelRadius, endZ: end.z, endY: end.y, endRadius, restDeg, farDeg, wheelArc, endArc, ramp, vertices, allVertices });
    }
    hullG.userData.runningGearEndRelays = relays.map((relay) => ({
      side: relay.side, restDeg: relay.restDeg, farDeg: relay.farDeg, wheelArc: relay.wheelArc.length, endArc: relay.endArc.length, ramp: relay.ramp.length,
      wheelIndex: relay.wheelIndex,
      wheelZ: relay.wheelZ, wheelRestY: relay.wheelRestY, wheelRadius: relay.wheelRadius, endZ: relay.endZ, endY: relay.endY, endRadius: relay.endRadius,
      // course point indices (cell f0 = point) the re-lay moves — receipts and probes test exactly these stations
      wheelArcIndices: relay.wheelArc.map((point) => point.index), endArcIndices: relay.endArc.map((point) => point.index), rampIndices: relay.ramp.map((station) => station.index),
    }));
    return relays;
  };
  const endRelays = buildEndRelay();
  const relayPinned = (() => {
    if (!endRelays.length) return null;
    const mask = new Uint8Array(bandBasePos.length / 72);
    for (const relay of endRelays) for (const index of relay.vertices.keys()) mask[index] = 1;
    return mask;
  })();
  /** The outer road wheel of one side at a relay's STATION (interleaved layers share the travel; the canonical
   * conformed entry wins over its face layers). Matching by station instead of by z is what lets a side whose wheels
   * sit on their own measured stations (wheelZsLeftM / wheelZsRightM) take part — see the side-station bake below. */
  const relayWheel = (relay: EndRelay, ws: WheelEntry[]): WheelEntry | null => {
    let wheel: WheelEntry | null = null;
    for (let k = 0; k < ws.length; k++) {
      const w = ws[k];
      if (w.i !== relay.wheelIndex) continue;
      if (!wheel || (!w.suspensionSource && !!wheel.suspensionSource)
        || (!w.suspensionSource === !wheel.suspensionSource && Math.abs(w.y - relay.wheelRestY) < Math.abs(wheel.y - relay.wheelRestY))) wheel = w;
    }
    return wheel;
  };
  /** Re-lay one end region about a wheel seat centred at (liveZ, liveY): the road-wheel arc rescales its sweep from
   * the foot to the new common tangent, the end-wheel arc rescales from its fixed top exit, the ramp stations sit on
   * the tangent by their rest fractions. Returns false for a degenerate pose (no external tangent). */
  const layRelay = (relay: EndRelay, arr: BandPositions, restPos: ArrayLike<number>): boolean => {
    // the live seat (z, y) comes in as tangentIo[3], tangentIo[4] (the callers write it: no boxed argument)
    const liveZ = tangentIo[3], liveY = tangentIo[4];
    tangentIo[0] = relay.endZ; tangentIo[1] = relay.endY; tangentIo[2] = relay.endRadius; tangentIo[5] = relay.wheelRadius;
    if (!externalTangentDeg(relay.side)) return false;
    const deg = tangentIo[6];
    // every duplicate of a course point translates by the centreline's move, so the cross-section keeps its stock
    // (the loaded-run fit moves cells the same way; the shoes sample the translated centreline); per frame on every
    // relay, so indexed loops and writeRelayPoint, no closure or tuple (gear-alloc-279)
    // road-wheel arc: rescale the sweep from the foot (180°) to the new tangent angle
    const restSweep = relay.restDeg - 180, liveSweep = deg - 180;
    for (let k = 0; k < relay.wheelArc.length; k++) {
      const point = relay.wheelArc[k];
      const a = Math.abs(restSweep) > 1e-9 ? 180 + (point.a - 180) * (liveSweep / restSweep) : point.a;
      writeRelayPoint(relay, arr, restPos, point.index, liveZ + Math.sin(a * D2R) * point.rho, liveY + Math.cos(a * D2R) * point.rho);
    }
    // end-wheel arc: rescale from its fixed far end (the top exit) to the new tangent angle
    const restEndSweep = relay.restDeg - relay.farDeg, liveEndSweep = deg - relay.farDeg;
    for (let k = 0; k < relay.endArc.length; k++) {
      const point = relay.endArc[k];
      const a = Math.abs(restEndSweep) > 1e-9 ? relay.farDeg + (point.a - relay.farDeg) * (liveEndSweep / restEndSweep) : point.a;
      writeRelayPoint(relay, arr, restPos, point.index, relay.endZ + Math.sin(a * D2R) * point.rho, relay.endY + Math.cos(a * D2R) * point.rho);
    }
    // ramp: the new common tangent between the two circles
    const pW0 = liveZ + Math.sin(deg * D2R) * relay.wheelRadius, pW1 = liveY + Math.cos(deg * D2R) * relay.wheelRadius;
    const pE0 = relay.endZ + Math.sin(deg * D2R) * relay.endRadius, pE1 = relay.endY + Math.cos(deg * D2R) * relay.endRadius;
    for (let k = 0; k < relay.ramp.length; k++) {
      const station = relay.ramp[k];
      writeRelayPoint(relay, arr, restPos, station.index, pW0 + (pE0 - pW0) * station.t, pW1 + (pE1 - pW1) * station.t);
    }
    return true;
  };
  // SIDE-STATION BAKE (owner 2026-09-21: the TOS-1A "tracks have the improper wrapping issue around the front road wheel
  // and back road wheel"). The course is laid once at the pair-midpoint stations (wheelZs) while measured rigs seat each
  // side's wheels on their own stations (wheelZsLeftM / wheelZsRightM — the T-90MS X left axles run 75 mm aft of the
  // right ones, the CV90s and ZTZ-100 X 90–124 mm). The shared course therefore wrapped a wheel that is not there: the
  // band's inner face cut 16–23 mm into one end tire of each side and floated ~20 mm off the other, and the live re-lay
  // never found a wheel at its station (it matched by exact z), so on rough ground the ends fell back to the influence
  // field and wore the band like a sock. Each side's rest band is re-laid here about ITS outer road wheels with the same
  // tangent law the live re-lay uses; a side whose stations equal the course stations is untouched, so the rest of the
  // fleet stays byte-identical. The baked copy is the "authored" rest the contact fit measures its tire gaps from.
  const SIDE_STATION_BAKE_MIN_M = 0.005;
  const bandBase: Record<Side, ArrayLike<number>> = { [-1]: bandBasePos, [1]: bandBasePos };
  const relayReceipts = hullG.userData.runningGearEndRelays as Array<{ sideOffsetM?: Record<'left' | 'right', number> }> | undefined;
  for (const side of [-1, 1] as const) {
    const geo = side < 0 ? tgL : tgR;
    const attr = geo.getAttribute('position');
    if (!(attr instanceof THREE.BufferAttribute)) continue;
    const arr = attr.array as unknown as BandPositions;
    let baked = false;
    endRelays.forEach((relay, k) => {
      const wheel = relayWheel(relay, suspWheels[side]);
      const offset = wheel ? wheel.z - relay.wheelZ : 0;
      const receipt = relayReceipts?.[k];
      if (receipt) (receipt.sideOffsetM ??= { left: 0, right: 0 })[side < 0 ? 'left' : 'right'] = offset;
      // a station within 5 mm of the course station is the same station (authoring noise, e.g. the Leclerc Classic X
      // right side at 0.3–2.3 mm): its rest band stays byte-identical and the end-wrap check reads it within tolerance
      if (!wheel || Math.abs(offset) <= SIDE_STATION_BAKE_MIN_M) return;
      tangentIo[3] = wheel.z; tangentIo[4] = relay.wheelRestY;
      if (layRelay(relay, arr, bandBasePos)) {
        baked = true;
        // the band's ground contact moves with its end wheel (drawnBandContact)
        const band = side < 0 ? tl : tr;
        const offsets = (band.userData.trackLoopEndOffsetsM ??= { front: 0, rear: 0 }) as { front: number; rear: number };
        offsets[relay.side] = offset;
      }
    });
    if (!baked) continue;
    if (cfg.fitStaggeredGroundRun && sideStations[side]) {
      seatStaggeredTrackGround(arr, bandBasePos, pts, wheelZs, sideStations[side], botY);
    }
    bandBase[side] = Float32Array.from(arr);
    attr.needsUpdate = true;
    recomputeTrackNormals(geo);
  }

  // 2026-11-04 (owner: "be careful of decorating wheels, they have to be part of and move with the actual wheels
  // themselves. check all tanks for anything like this"): dressing a profile authored in the hull frame on one of this
  // unit's wheels (a hub cap, a bolt ring, a face disc, a tyre band) rides that wheel. 43 hulls had it standing still in
  // the hull buckets: the Pattons', M41s' and Osorios' road-wheel hub rings, the Challenger 2's, KV-2's, M1s' and
  // AbramsX's sprocket and idler faces, rings and bolts (tools/wheel-dressing-audit.mjs). A part is a wheel's when every
  // vertex lies within WHEEL_DRESSING_RIM_M of the wheel's rim, from its inner face to WHEEL_DRESSING_OUTBOARD_M past its
  // outer face, it reaches that face (its innermost point at most WHEEL_DRESSING_FACE_GAP_M proud of it), on a road wheel
  // or a roller it is also the hub's or on the outer face, and it touches nothing fixed to the hull. A sprocket's or an
  // idler's dressing turns as a spinner of its own; a road wheel's or a return roller's is an instanced layer on its wheel
  // (the same dressing on several wheels shares one), turning and riding the suspension with it. A suspension arm drawn
  // from a road wheel's hub to a hull pivot turns on that pivot to follow the wheel's travel. Returns the rest.
  const seatWheelDressing = (parts: readonly WheelDressingPart[]): WheelDressingPart[] => {
    if (!parts.length) return [];
    interface Seat {
      side: Side; x: number; y: number; z: number; r: number; axIn: number; axOut: number;
      entry?: WheelEntry; end?: { kind: 'sprocket' | 'idler'; spinR: number };
    }
    const seats: Seat[] = [];
    const radialOf = (b: THREE.Box3): number => Math.max(b.max.y, -b.min.y, b.max.z, -b.min.z);
    const span = (seat: Seat, minX: number, maxX: number, radial: number): void => {
      seat.r = Math.max(seat.r, radial);
      seat.axIn = Math.min(seat.axIn, seat.side > 0 ? minX : -maxX);
      seat.axOut = Math.max(seat.axOut, seat.side > 0 ? maxX : -minX);
    };
    // road wheels and return rollers: every layer drawn on a wheel (its hub is the layer's frame; a layer's outset and
    // offsets move it off the hub: addRoadWheelLayerUnchecked)
    const bySource = new Map<WheelEntry, Seat>();
    for (const { im, list } of made) {
      if (/Spindles?$/.test(im.name)) continue;                     // a roller's fixed axle stock, not a wheel
      if (!im.geometry.boundingBox) im.geometry.computeBoundingBox();
      const b = im.geometry.boundingBox!;
      for (const e of list) {
        const source = e.suspensionSource || e;
        let seat = bySource.get(source);
        if (!seat) {
          seat = { side: source.x < 0 ? -1 : 1, x: source.x, y: source.y, z: source.z, r: 0,
            axIn: Infinity, axOut: -Infinity, entry: source };
          bySource.set(source, seat);
          seats.push(seat);
        }
        span(seat, e.x + b.min.x, e.x + b.max.x, radialOf(b) + Math.hypot(e.y - source.y, e.z - source.z));
      }
    }
    // sprockets and idlers, where their spinners are seated
    const ends = [[sg, sprocket, 'sprocket', sprocketSpinR], [ig, idler, 'idler', idlerSpinR]] as const;
    for (const [gp, end, kind, spinR] of ends) {
      for (const side of [-1, 1] as const) {
        const x = side * (xcForSide(side) + endpointAxleOutset(end, side)), scaleX = endpointAxialScale(end, side);
        const seat: Seat = { side, x, y: end.y, z: end.z, r: 0, axIn: Infinity, axOut: -Infinity, end: { kind, spinR } };
        for (const stock of [gp.body, gp.dark]) {
          const geometry = side < 0 ? stockMirrors?.get(stock) ?? stock : stock;
          if (!geometry.boundingBox) geometry.computeBoundingBox();
          const b = geometry.boundingBox!;
          const x0 = x + b.min.x * scaleX, x1 = x + b.max.x * scaleX;
          span(seat, Math.min(x0, x1), Math.max(x0, x1), radialOf(b));
        }
        seats.push(seat);
      }
    }
    // The gear as it stands now (hull = gs * authored + gt). A profile may scale its whole build after the gear is made
    // (applyAdvancedIfvScale: the Raiju, the CV90s and the Puma are authored at real size and published at 90 %), which
    // scales the parts and every gear mesh but not the gear's own numbers the seats read: the seats are moved into the
    // frame the parts and wheels stand in (the parts themselves are not touched), and what is made here is laid out in it.
    const frameOf = made[0]?.im ?? spinnerInstances[0]?.batch ?? null;
    const gs = frameOf ? frameOf.scale.y : 1, gt = frameOf ? frameOf.position : null;
    if (gt && (gs !== 1 || gt.x !== 0 || gt.y !== 0 || gt.z !== 0)) for (const seat of seats) {
      seat.x = gs * seat.x + gt.x; seat.y = gs * seat.y + gt.y; seat.z = gs * seat.z + gt.z; seat.r *= gs;
      seat.axIn = gs * seat.axIn + seat.side * gt.x; seat.axOut = gs * seat.axOut + seat.side * gt.x;
    }
    const rest: WheelDressingPart[] = [];
    const onSeat = new Map<Seat, WheelDressingPart[]>();
    const chosen = new Map<WheelDressingPart, { seat: Seat; snap: boolean }>();
    for (const part of parts) {
      const position = part.geometry.getAttribute('position');
      if (!position?.count) { rest.push(part); continue; }
      if (!part.geometry.boundingBox) part.geometry.computeBoundingBox();
      const pb = part.geometry.boundingBox!;
      let best: Seat | null = null, bestD = Infinity, snap = false;
      for (const seat of seats) {
        const lo = seat.side > 0 ? pb.min.x : -pb.max.x, hi = seat.side > 0 ? pb.max.x : -pb.min.x;
        const reach = seat.r + WHEEL_DRESSING_RIM_M;
        if (lo < seat.axIn - WHEEL_DRESSING_INBOARD_M || hi > seat.axOut + WHEEL_DRESSING_OUTBOARD_M
          || lo > seat.axOut + WHEEL_DRESSING_FACE_GAP_M || pb.min.y < seat.y - reach || pb.max.y > seat.y + reach
          || pb.min.z < seat.z - reach || pb.max.z > seat.z + reach) continue;
        // inside the rim. On a road wheel or a roller it is also the hub's (centred on the axle: a cap, a ring, an axle, a
        // knuckle, a tyre band) or stands on the outer face (a bolt); a hull pivot seen through a deep dish is neither and
        // stays the hull's (the Challenger 2's hydrogas pivots). A sprocket or an idler is open between its toothed rings:
        // whatever lies in it turns with it (the Tamoyo's tooth crown).
        let inside = true;
        for (let i = 0; i < position.count && inside; i++) {
          const dy = position.getY(i) - seat.y, dz = position.getZ(i) - seat.z;
          inside = dy * dy + dz * dz <= reach * reach;
        }
        // its middle's distance off the axle (the box's: a lathe's or a torus's seam vertices bias a vertex mean)
        const d = Math.hypot((pb.min.y + pb.max.y) / 2 - seat.y, (pb.min.z + pb.max.z) / 2 - seat.z);
        // a ring or a cap about the axle authored off it — round (its box square across the axle), with the axle inside
        // it — is the hub's: the Pattons' and M41s' hub rings sit 1.7 cm above the axle the gear seats, and the M48A5's
        // left-side rings 10 cm behind its staggered left wheels; it is put on the axle so it turns true
        const sy = pb.max.y - pb.min.y, sz = pb.max.z - pb.min.z;
        const ring = d > 0 && Math.abs(sy - sz) <= 0.1 * Math.max(sy, sz)
          && seat.y > pb.min.y && seat.y < pb.max.y && seat.z > pb.min.z && seat.z < pb.max.z;
        const onFace = hi >= seat.axOut - WHEEL_DRESSING_FACE_DEPTH_M, onHub = d <= WHEEL_DRESSING_HUB_M || ring;
        if (inside && (seat.end || onFace || onHub) && d < bestD) { best = seat; bestD = d; snap = ring; }
      }
      if (best) chosen.set(part, { seat: best, snap }); else rest.push(part);
    }
    // a suspension arm a profile drew from a road wheel's hub out to a hull pivot (the Challenger 2's hydrogas arms, the
    // Bernardini X1's and Tamoyo 3's trailing bars): a bar at most WHEEL_ARM_SPAN_M along the axle that reaches the
    // wheel, one end within WHEEL_ARM_HUB_M (or a quarter of the radius) of the axle and the other from 0.6 radius to
    // WHEEL_ARM_REACH_M out. It is not fixed to the hull for the contact rule below: it travels with its wheel.
    const armsOf = new Map<Seat, WheelDressingPart[]>();
    for (let i = rest.length - 1; i >= 0; i--) {
      const part = rest[i]!, position = part.geometry.getAttribute('position');
      if (!position?.count) continue;
      const pb = part.geometry.boundingBox!;
      let best: Seat | null = null, bestNear = Infinity;
      for (const seat of seats) {
        if (!seat.entry?.road) continue;
        const lo = seat.side > 0 ? pb.min.x : -pb.max.x, hi = seat.side > 0 ? pb.max.x : -pb.min.x;
        if (hi > seat.axOut + WHEEL_ARM_FACE_M || hi < seat.axIn - WHEEL_ARM_INBOARD_M || hi - lo > WHEEL_ARM_SPAN_M) continue;
        let near = Infinity, far = 0;
        for (let v = 0; v < position.count; v++) {
          const radial = Math.hypot(position.getY(v) - seat.y, position.getZ(v) - seat.z);
          near = Math.min(near, radial); far = Math.max(far, radial);
        }
        if (near > Math.max(WHEEL_ARM_HUB_M, 0.25 * seat.r) || far < 0.6 * seat.r || far > WHEEL_ARM_REACH_M) continue;
        if (near < bestNear) { best = seat; bestNear = near; }
      }
      if (!best) continue;
      rest.splice(i, 1);
      const list = armsOf.get(best);
      if (list) list.push(part); else armsOf.set(best, [part]);
    }
    // what is fixed to the hull stays the hull's: a part touching a static part (a skirt's trim strip in front of the M1's
    // sprocket, the swing arm a Challenger 2 pivot carries) is not a wheel's
    const grown = new THREE.Box3();
    const fixedToHull = (part: WheelDressingPart): boolean => {
      grown.copy(part.geometry.boundingBox!).expandByScalar(WHEEL_DRESSING_CONTACT_M);
      return rest.some((other) => {
        const ob = other.geometry.boundingBox ?? (other.geometry.computeBoundingBox(), other.geometry.boundingBox!);
        return ob.intersectsBox(grown) && geometryTouches(part.geometry, other.geometry, WHEEL_DRESSING_CONTACT_M, grown);
      });
    };
    for (let changed = true; changed;) {                        // a bolt on a fixed strip is fixed too
      changed = false;
      for (const [part] of chosen) {
        if (!fixedToHull(part)) continue;
        chosen.delete(part);
        rest.push(part);
        changed = true;
      }
    }
    for (const [part, { seat, snap }] of chosen) {
      const pb = part.geometry.boundingBox!;
      if (snap) part.geometry.translate(0, seat.y - (pb.min.y + pb.max.y) / 2, seat.z - (pb.min.z + pb.max.z) / 2);
      const list = onSeat.get(seat);
      if (list) list.push(part); else onSeat.set(seat, [part]);
    }
    // one geometry per wheel and finish, in the wheel's frame
    const roadLayers = new Map<string, { geometry: THREE.BufferGeometry; part: WheelDressingPart; seats: Seat[] }>();
    for (const [seat, list] of onSeat) {
      const finishes = new Map<string, WheelDressingPart[]>();
      for (const part of list) {
        const key = `${part.material.uuid}|${part.appearanceRole ?? ''}|${part.name}`;
        const same = finishes.get(key);
        if (same) same.push(part); else finishes.set(key, [part]);
      }
      for (const [key, same] of finishes) {
        const geometry = mergeAll(same.map((part) => part.geometry));
        geometry.translate(-seat.x, -seat.y, -seat.z);
        const { material, appearanceRole, name } = same[0]!;
        if (seat.end) {
          const mesh = new THREE.Mesh(geometry, material);
          mesh.name = name;
          mesh.userData.runningGear = true;
          mesh.userData.runningGearUnitId = runningGearUnitId;
          mesh.userData.wheelDressingOf = seat.end.kind;
          if (appearanceRole) mesh.userData.appearanceRole = appearanceRole;
          mesh.position.set(seat.x, seat.y, seat.z);
          mesh.castShadow = false;
          mesh.receiveShadow = true;
          hullG.add(mesh);
          disposables.push(geometry);
          spinners.push({ mesh, r: seat.end.spinR, side: seat.side });
          continue;
        }
        // the same dressing on several wheels (to the millimetre, in each wheel's frame) is one layer over them all
        const position = geometry.getAttribute('position').array;
        let hash = 2166136261;
        for (let i = 0; i < position.length; i++) hash = Math.imul(hash ^ Math.round(position[i]! * 1000), 16777619);
        const layerKey = `${key}|${seat.entry!.road}|${position.length}|${hash >>> 0}`;
        const layer = roadLayers.get(layerKey);
        if (layer) { layer.seats.push(seat); geometry.dispose(); } else roadLayers.set(layerKey, { geometry, part: same[0]!, seats: [seat] });
      }
    }
    for (const { geometry, part, seats: on } of roadLayers.values()) {
      const list = on.map((seat) => ({ ...seat.entry!, suspensionSource: seat.entry! }));
      // its instances are the wheels' authored stations, so the layer takes the gear's frame (as the wheels' own layers)
      if (gs !== 1) geometry.scale(1 / gs, 1 / gs, 1 / gs);
      const im = mkInst(geometry, part.material, list, part.appearanceRole, part.name);
      if (gt) { im.position.copy(gt); im.scale.setScalar(gs); }
      for (let i = 0; i < list.length; i++) {
        _m.makeTranslation(list[i]!.x, list[i]!.y + (list[i]!.suspensionSource.off || 0), list[i]!.z);
        im.setMatrixAt(i, _m);
      }
      im.instanceMatrix.needsUpdate = true;
      im.userData.wheelDressing = true;
      im.userData.wheelDressingOf = on[0]!.entry!.road ? 'road' : 'roller';
      disposables.push(geometry);
    }
    // each wheel's arms turn on one pivot: the far end of its longest arm part (where its hull mount sits)
    for (const [seat, list] of armsOf) {
      let pivotY = seat.y, pivotZ = seat.z, longest = 0;
      for (const part of list) {
        const position = part.geometry.getAttribute('position');
        const radial = (v: number): number => Math.hypot(position.getY(v) - seat.y, position.getZ(v) - seat.z);
        let far = 0;
        for (let v = 0; v < position.count; v++) far = Math.max(far, radial(v));
        if (far <= longest) continue;
        longest = far;
        let y = 0, z = 0, n = 0;
        for (let v = 0; v < position.count; v++) if (radial(v) >= 0.85 * far) { y += position.getY(v); z += position.getZ(v); n++; }
        pivotY = y / n; pivotZ = z / n;
      }
      const finishes = new Map<string, WheelDressingPart[]>();
      for (const part of list) {
        const key = `${part.material.uuid}|${part.appearanceRole ?? ''}|${part.name}`;
        const same = finishes.get(key);
        if (same) same.push(part); else finishes.set(key, [part]);
      }
      for (const same of finishes.values()) {
        // laid along local +Z from the pivot (the rest arm turned onto it), so a turn and a z stretch pose it
        const geometry = mergeAll(same.map((part) => part.geometry));
        geometry.translate(0, -pivotY, -pivotZ).rotateX(-Math.atan2(-(seat.y - pivotY), seat.z - pivotZ));
        const { material, appearanceRole, name } = same[0]!;
        const mesh = new THREE.Mesh(geometry, material);
        mesh.name = name.replace('gearWheelDressing_', 'gearWheelArm_');
        mesh.position.set(0, pivotY, pivotZ);
        mesh.userData.runningGear = true;
        mesh.userData.runningGearUnitId = runningGearUnitId;
        mesh.userData.wheelArm = true;
        mesh.userData.wheelArmLengthM = Math.hypot(seat.y - pivotY, seat.z - pivotZ);   // its axle end: local (x, 0, length)
        mesh.userData.wheelArmRestDy = seat.y - pivotY;
        mesh.userData.wheelArmRestDz = seat.z - pivotZ;
        if (appearanceRole) mesh.userData.appearanceRole = appearanceRole;
        mesh.castShadow = false;
        mesh.receiveShadow = true;
        const arm: WheelArmFollower = { mesh, wheel: seat.entry!, pivotY, pivotZ, dy0: seat.y - pivotY, dz0: seat.z - pivotZ,
          ...(gs !== 1 ? { travelScale: gs } : {}) };
        poseWheelArm(arm);
        hullG.add(mesh);
        disposables.push(geometry);
        armFollowers.push(arm);
      }
    }
    return rest;
  };
  const gearUnit = createRunningGearRuntime({
    cfg, disposables, hullG, mats, ribMat, entries, made, suspWheels, suspensionLinks, addRoadWheelLayer,
    seatWheelDressing, xcForSide,
    relayWheel, layRelay, tangentIo, xc, wheelY, wheelYs, wheelR, wheelW, wheelZs, roadWheelOutsetM, sideStationReceipt,
    sideOutsetReceipt, runningGearUnitId, trackW, trackTh, sprocket, idler, suspensionDroopM, suspensionCompressionM,
    shoeOutboardOffset, pts, nP, nLinks, loopLen, lp, segsT, rOut, trackTextureRepeatM, tl, tr, tgL, tgR, tlY0, trY0,
    linkMeshes, spinners, spinnerInstances, armFollowers, bandBasePos, bandRestPos, bandBase, bandInfluence, loadedContact, upperLift,
    endRelays, relayPinned, gearContactGeom, conformPlaneY,
  });
  // TRACK-HITBOX metadata (RUNTIME DATA ONLY — no geometry, same channel as
  // contactGeom): the real band silhouette + lateral extent of this unit's
  // tracks, derived from the exact loop the visual band was built from.
  // createTank publishes it (tank.trackHitbox) for the anatomy generator, whose calibration hands it to
  // specs.attachTrackShapes in finalizeCombatAnatomy (276), so hit resolution and the
  // killcam x-ray follow the true \____/ trapezoid run instead of one AABB
  // (owner order 2026-08-06). Expansion = half band thickness + 0.045 m shoe
  // pad/grouser depth (family track shoes reach ~0.05-0.08 outward on
  // the running faces; the old hand-authored boxes included none of it).
  // Seat this unit's InstancedMesh matrices at rest NOW (scroll 0/0). The
  // instanced wheels/link pads otherwise carry identity matrices — an origin
  // blob reaching ~0.4 m below ground — until someone calls update(). The
  // factory does call update(0,0) once after the profile builds, but through
  // P.gear, which a LATER buildRunningGear call used to replace: on
  // multi-unit rigs (t95 four-track) the earlier units never got seated and
  // poisoned every silhouette/height measurement. Seating here is idempotent
  // (the rest pose is exactly what the first syncFromState composes at 0/0),
  // so profile-side warm-up calls and the factory's own remain harmless.
  const buildRunningGearAssemblyStage21 = (): void => {
    gearUnit.update(0, 0);
    registerGearUnit(P, gearUnit);
  };
  const buildRunningGearRunningGearStage36 = (): void => {
    buildRunningGearAssemblyStage21();
  };
  buildRunningGearRunningGearStage36();
  return gearUnit;
}

/**
 * What a built running-gear unit hands its runtime (createRunningGearRuntime: the wheel, band and shoe state and the
 * update/conform/setBroken methods that drive them), under the names the runtime reads them by. A cloned visual
 * (cloneTankVisual) runs the same runtime over its own copies of these.
 */
interface RunningGearRuntimeEnv {
  cfg: RunningGearConfig;
  disposables: DisposableVehicleResource[];
  hullG: THREE.Group;
  mats: TankMaterials;
  ribMat: THREE.MeshStandardMaterial;
  entries: WheelEntry[];
  made: WheelInstanceLayer[];
  suspWheels: Record<Side, WheelEntry[]>;
  suspensionLinks: SuspensionLinkRig;
  addRoadWheelLayer: RunningGearUnit['addRoadWheelLayer'];
  seatWheelDressing: RunningGearUnit['seatWheelDressing'];
  xcForSide: (side: Side) => number;
  relayWheel: (relay: EndRelay, ws: WheelEntry[]) => WheelEntry | null;
  /** re-lay one end about the live seat the caller wrote to the shared tangent scratch first (layRelay) */
  layRelay: (relay: EndRelay, arr: BandPositions, restPos: ArrayLike<number>) => boolean;
  tangentIo: Float64Array;
  xc: number;
  wheelY: number;
  wheelYs: number[] | undefined;
  wheelR: number;
  wheelW: number;
  wheelZs: number[];
  roadWheelOutsetM: number;
  sideStationReceipt: { wheelZsRightM?: number[]; wheelZsLeftM?: number[] };
  sideOutsetReceipt: { roadWheelOutsetRightM?: number; roadWheelOutsetLeftM?: number };
  runningGearUnitId: number;
  trackW: number;
  trackTh: number;
  sprocket: GearEndpoint;
  idler: GearEndpoint;
  suspensionDroopM: number;
  suspensionCompressionM: number;
  shoeOutboardOffset: number;
  pts: TrackPoint[];
  nP: number;
  nLinks: number;
  loopLen: number;
  lp: number;
  segsT: TrackCourseSegment[];
  rOut: number;
  trackTextureRepeatM: number;
  tl: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
  tr: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
  tgL: THREE.BufferGeometry;
  tgR: THREE.BufferGeometry;
  tlY0: number;
  trY0: number;
  linkMeshes: THREE.InstancedMesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>[];
  spinners: WheelSpinner[];
  spinnerInstances: SpinnerBatchRecord[];
  armFollowers: WheelArmFollower[];
  bandBasePos: THREE.TypedArray;
  bandRestPos: Partial<Record<Side, Float32Array>>;
  bandBase: Record<Side, ArrayLike<number>>;
  bandInfluence: Record<Side, BandInfluence>;
  loadedContact: ReturnType<typeof loadedContactScratch> | null;
  upperLift: Record<Side, ReturnType<typeof upperRunScratch>>;
  endRelays: EndRelay[];
  relayPinned: Uint8Array | null;
  gearContactGeom: GearContactGeometry;
  conformPlaneY: number;
}

/** One band side's suspension influence on its bottom-run vertices (buildBandInfluence). */
interface BandInfluence {
  vertices: Uint32Array; wheelA: Int16Array; wheelB: Int16Array; weightA: Float32Array; weightB: Float32Array;
  triangles: Uint32Array;
}

export function createRunningGearRuntime(env: RunningGearRuntimeEnv): RunningGearUnit {
  const {
    cfg, disposables, hullG, mats, ribMat, entries, made, suspWheels, suspensionLinks, addRoadWheelLayer,
    seatWheelDressing, xcForSide,
    relayWheel, layRelay, tangentIo, xc, wheelY, wheelYs, wheelR, wheelW, wheelZs, roadWheelOutsetM, sideStationReceipt,
    sideOutsetReceipt, runningGearUnitId, trackW, trackTh, sprocket, idler, suspensionDroopM, suspensionCompressionM,
    shoeOutboardOffset, pts, nP, nLinks, loopLen, lp, segsT, rOut, trackTextureRepeatM, tl, tr, tgL, tgR, tlY0, trY0,
    linkMeshes, spinners, spinnerInstances, armFollowers, bandBasePos, bandRestPos, bandBase, bandInfluence, loadedContact, upperLift,
    endRelays, relayPinned, gearContactGeom, conformPlaneY,
  } = env;
  // A covered return run is still a complete physical chain. Older builds
  // collapsed its matrices to zero as a visibility workaround, leaving a
  // real gap in the shoe/grouser course whenever a skirt angle exposed it.
  // Bodywork now performs the occlusion; every shoe remains seated on the
  // closed loop. `coveredTop` is retained only in authoring receipts so old
  // profiles do not need a flag migration.
  const findTrackSegment = (distance: number, fromIndex = 0): number => {
    let index = fromIndex;
    while (index < nP - 1 && distance >= segsT[index].c0 + segsT[index].l) index++;
    return index;
  };
  // (gear-alloc-279) Every shoe of every visible gear, every frame: nothing here allocates. The live band is read off its
  // Float32Array (getY / getZ on a non-normalized itemSize-3 BufferAttribute return exactly these elements), and doubles
  // pass between the steps through shoeIo, never as an argument or a return, so a step V8 declines to inline boxes
  // nothing. shoeIo: [0] the distance to sample, [1] the sampled z, [2] the sampled y.
  const shoeIo = new Float64Array(3);
  /** The live carrier point at distance shoeIo[0] around the loop, rOut out along its normal, into shoeIo[1..2]. Its
   * segment is searched from the shoe's own (local-fps-266): the segments' ends (c0 + l, cumulative and strictly
   * increasing) walk back to the first end past the distance, then forward, the segment a search from 0 finds. */
  const sampleLiveShoeCourse = (band: ArrayLike<number>, hint: number, fromOuterFace: boolean): void => {
    const d = ((shoeIo[0] % loopLen) + loopLen) % loopLen;
    let index = hint;
    while (index > 0 && d < segsT[index - 1].c0 + segsT[index - 1].l) index--;
    while (index < nP - 1 && d >= segsT[index].c0 + segsT[index].l) index++;
    const segment = segsT[index];
    const base = index * 24, t = (d - segment.c0) / segment.l;
    const y0 = fromOuterFace ? band[(base + 2) * 3 + 1] + (bandBasePos[(base + 6) * 3 + 1] - bandBasePos[(base + 2) * 3 + 1]) / 2 : (band[(base + 2) * 3 + 1] + band[(base + 6) * 3 + 1]) / 2;
    const z0 = fromOuterFace ? band[(base + 2) * 3 + 2] + (bandBasePos[(base + 6) * 3 + 2] - bandBasePos[(base + 2) * 3 + 2]) / 2 : (band[(base + 2) * 3 + 2] + band[(base + 6) * 3 + 2]) / 2;
    const y1 = fromOuterFace ? band[base * 3 + 1] + (bandBasePos[(base + 8) * 3 + 1] - bandBasePos[base * 3 + 1]) / 2 : (band[base * 3 + 1] + band[(base + 8) * 3 + 1]) / 2;
    const z1 = fromOuterFace ? band[base * 3 + 2] + (bandBasePos[(base + 8) * 3 + 2] - bandBasePos[base * 3 + 2]) / 2 : (band[base * 3 + 2] + band[(base + 8) * 3 + 2]) / 2;
    shoeIo[0] = hypot2(z1 - z0, y1 - y0);
    const length = Math.max(shoeIo[0], 1e-6);
    shoeIo[1] = z0 + (z1 - z0) * t - (y1 - y0) / length * rOut;
    shoeIo[2] = y0 + (y1 - y0) * t + (z1 - z0) / length * rOut;
  };
  const shoeRestPhaseM = cfg.shoeRestPhase === 'loadedRunCentred' ? loadedRunCentredPhase(segsT, lp) : 0;
  const placeTrackSide = (side: -1 | 1, scroll: number): void => {
    const baseIndex = side < 0 ? 0 : nLinks;
    const attribute = (side < 0 ? tgL : tgR).getAttribute('position');
    if (!(attribute instanceof THREE.BufferAttribute) || attribute.itemSize !== 3 || attribute.normalized) {
      throw new TypeError('Track shoes ride a plain xyz position buffer');
    }
    const band = attribute.array;
    const fromOuterFace = !!cfg.trackCarrierFromOuterFace;
    // r1 de-track: the band is REMOVED from a thrown side (bare wheels + ground ribbon carry the read) — collapse that
    // side's pads to zero
    const broken = side < 0 ? brokenL : brokenR;
    _s.set(broken ? 0 : 1, broken ? 0 : 1, broken ? 0 : 1);
    const shoeX = side * (xcForSide(side) + shoeOutboardOffset);
    const startDistance = (((scroll + shoeRestPhaseM) % loopLen) + loopLen) % loopLen;
    let segmentIndex = findTrackSegment(startDistance);
    let previousDistance = startDistance;
    for (let linkIndex = 0; linkIndex < nLinks; linkIndex++) {
      const instanceIndex = baseIndex + linkIndex;
      let distance = startDistance + linkIndex * lp;
      if (distance >= loopLen) distance -= loopLen;
      if (linkIndex && distance < previousDistance) segmentIndex = 0;
      while (segmentIndex < nP - 1 && distance >= segsT[segmentIndex].c0 + segsT[segmentIndex].l) segmentIndex++;
      previousDistance = distance;
      const segment = segsT[segmentIndex];
      const segmentDistance = distance - segment.c0;
      const progress = Math.max(0, Math.min(
        1, segmentDistance / Math.max(segment.l, 1e-6),
      ));
      // 2026-09-17: rigid chords are the fleet default — a shoe tangent at its centre leaves the deformed course at its
      // ends wherever the band bends (a kneeling Type 10 X put 3 cm of shoe into a raised tire); the chord between its
      // two live pin stations never does. Profiles may still opt out with rigidLinkChords: false.
      // A real rigid shoe spans two pins. On a rounded loaded-run transition
      // a tangent at its centre puts its corners below the ground; the chord
      // of those live pin stations does not. Both samples come from this
      // same deformed carrier, without a world-floor clamp or detached layer.
      // (local-fps-266) the chord sets the whole pose, so the centre tangent below is not computed for it.
      if (cfg.rigidLinkChords !== false) {
        const chordDistance = segment.c0 + segment.l * progress;
        shoeIo[0] = chordDistance - lp / 2;
        sampleLiveShoeCourse(band, segmentIndex, fromOuterFace);
        const aZ = shoeIo[1], aY = shoeIo[2];
        shoeIo[0] = chordDistance + lp / 2;
        sampleLiveShoeCourse(band, segmentIndex, fromOuterFace);
        const bZ = shoeIo[1], bY = shoeIo[2];
        _v.set(shoeX, (aY + bY) / 2, (aZ + bZ) / 2);
        _q.setFromAxisAngle(_X, Math.atan2(aY - bY, bZ - aZ));
        _m.compose(_v, _q, _s);
        for (let m = 0; m < linkMeshes.length; m++) linkMeshes[m].setMatrixAt(instanceIndex, _m);
        continue;
      }
      const vertexBase = segmentIndex * 24;
      // Recover this LIVE belt segment's f0/f1 centerline directly from the
      // deformed outer/inner face vertices. The visible casting belt is the
      // shoe's sole position/tangent source, with only rOut along its normal.
      // The opt-in uses the ORIGINAL nominal half-stock vector; native band
      // conformance translates each cross-section without rotating its stock.
      // Additional inner lining therefore cannot move either shoe sampler.
      const y0 = fromOuterFace ? band[(vertexBase + 2) * 3 + 1]
        + (bandBasePos[(vertexBase + 6) * 3 + 1] - bandBasePos[(vertexBase + 2) * 3 + 1]) / 2 : (band[(vertexBase + 2) * 3 + 1]
        + band[(vertexBase + 6) * 3 + 1]) / 2;
      const z0 = fromOuterFace ? band[(vertexBase + 2) * 3 + 2]
        + (bandBasePos[(vertexBase + 6) * 3 + 2] - bandBasePos[(vertexBase + 2) * 3 + 2]) / 2 : (band[(vertexBase + 2) * 3 + 2]
        + band[(vertexBase + 6) * 3 + 2]) / 2;
      const y1 = fromOuterFace ? band[vertexBase * 3 + 1]
        + (bandBasePos[(vertexBase + 8) * 3 + 1] - bandBasePos[vertexBase * 3 + 1]) / 2 : (band[vertexBase * 3 + 1]
        + band[(vertexBase + 8) * 3 + 1]) / 2;
      const z1 = fromOuterFace ? band[vertexBase * 3 + 2]
        + (bandBasePos[(vertexBase + 8) * 3 + 2] - bandBasePos[vertexBase * 3 + 2]) / 2 : (band[vertexBase * 3 + 2]
        + band[(vertexBase + 8) * 3 + 2]) / 2;
      const y = y0 + (y1 - y0) * progress;
      const z = z0 + (z1 - z0) * progress;
      shoeIo[0] = hypot2(z1 - z0, y1 - y0);
      const inverseLength = 1 / Math.max(shoeIo[0], 1e-6);
      const tangentZ = (z1 - z0) * inverseLength;
      const tangentY = (y1 - y0) * inverseLength;
      _q.setFromAxisAngle(_X, Math.atan2(-tangentY, tangentZ));
      // The shoe stays on this exact deformed belt normal. A historical
      // hull-local floor clamp moved only the gray shoe layer upward on
      // slopes / turn roll, creating the visibly detached second course.
      // Ground clearance now comes from the measured shoe underside in
      // contactGeom, so no post-course transform is permitted here.
      _v.set(shoeX, y + tangentZ * rOut, z - tangentY * rOut);
      _m.compose(_v, _q, _s);
      for (let m = 0; m < linkMeshes.length; m++) linkMeshes[m].setMatrixAt(instanceIndex, _m);
    }
  };
  const placeLinks = (leftScroll: number, rightScroll: number): void => {
    // Link distances are monotonic around each side's loop. Walk the segment
    // cursor with them instead of restarting a linear search for every shoe.
    placeTrackSide(-1, leftScroll);
    placeTrackSide(1, rightScroll);
    for(const mesh of linkMeshes) mesh.instanceMatrix.needsUpdate=true;
  };

  const detached: Partial<Record<Side, DetachedGear>> = {};
  let brokenL = 0, brokenR = 0, throwCount = 0;
  const debrisLastPosition = new THREE.Vector3();
  const debrisVelocity = new THREE.Vector3();
  const debrisPosition = new THREE.Vector3();
  let debrisPositionKnown = false;
  function buildDetached(side: Side, pick: WheelEntry): DetachedGear {
    if (detached[side]) return detached[side];
    const geometry = mergeAll([
      box(trackW * .96, .026, .17),
      xform(box(trackW * .88, .022, .05), 0, .024, 0),
      xform(box(.045, .055, .05), 0, .04, .02),
    ]);
    disposables.push(geometry);
    const kit = new DetachedGear(hullG, geometry, ribMat, Math.max(8, Math.min(28, Math.ceil(Math.abs(sprocket.z - idler.z) / .18))));
    for (const { im, list } of made) for (const e of list) {
      if ((e.suspensionSource || e) !== pick) continue;
      kit.addWheelLayer(im.geometry, im.material, e.x - pick.x, e.y - pick.y, e.z - pick.z);
    }
    detached[side] = kit;
    return kit;
  }
  // (local-fps-266) layers over the same wheel entries, in the same order (one set's tires, dishes and insets; the return
  // rollers' tires and dishes), get the same matrices bit for bit from update(): the first such layer computes them and
  // each later one copies its array. Profile dressing may add layers after the build, so a new layer count re-reads them.
  let layerSources: Int16Array = new Int16Array(0), layerSourcesFor = -1;
  const wheelLayerSources = (): Int16Array => {
    if (layerSourcesFor === made.length) return layerSources;
    layerSources = new Int16Array(made.length).fill(-1);
    for (let layer = 1; layer < made.length; layer++) {
      const list = made[layer].list, size = made[layer].im.instanceMatrix.array.length;
      for (let source = 0; source < layer; source++) {
        const other = made[source].list;
        if (layerSources[source] >= 0 || other.length !== list.length
          || made[source].im.instanceMatrix.array.length !== size) continue;
        let same = true;
        for (let i = 0; i < list.length && same; i++) same = list[i] === other[i];
        if (same) { layerSources[layer] = source; break; }
      }
    }
    layerSourcesFor = made.length;
    return layerSources;
  };
  // The canonical road wheels conform() solves and their ground deviations, reused every update (round 8).
  const conformWheels: WheelEntry[] = [];
  const conformDevs: number[] = [];
  /**
   * The travel the track band gives wheel `k` between the nearest wheels fore and aft on its side that reach their
   * ground (their travels, clamped as conform() clamps them, interpolated along the hull), or -Infinity without one on
   * each side.
   */
  const supportedTrackLine = (k: number, count: number): number => {
    const e = conformWheels[k];
    const side = e.x < 0;
    let fore = -1, aft = -1;
    for (let j = 0; j < count; j++) {
      if (j === k) continue;
      const o = conformWheels[j];
      if ((o.x < 0) !== side || !(conformDevs[j] >= -suspensionDroopM)) continue;
      if (o.z > e.z && (fore < 0 || o.z < conformWheels[fore].z)) fore = j;
      else if (o.z < e.z && (aft < 0 || o.z > conformWheels[aft].z)) aft = j;
    }
    if (fore < 0 || aft < 0) return -Infinity;
    // each travel clamped as conform() clamps it (inline: a per-call closure here allocated, gear-alloc-279)
    const devAft = conformDevs[aft], devFore = conformDevs[fore];
    const t = (e.z - conformWheels[aft].z) / Math.max(conformWheels[fore].z - conformWheels[aft].z, 1e-4);
    return (devAft > suspensionCompressionM ? suspensionCompressionM : devAft) * (1 - t)
      + (devFore > suspensionCompressionM ? suspensionCompressionM : devFore) * t;
  };
  // The hull-local radius the canonical road wheels' footprints reach from the hull origin (measured on the first
  // conform: the gear is complete by then): the sampler's standable-top query covers it once per conform.
  let conformReachLocalM = -1;
  const conformReachLocal = (): number => {
    if (conformReachLocalM >= 0) return conformReachLocalM;
    let reach = 0;
    for (const { list } of made) {
      for (let i = 0; i < list.length; i++) {
        const e = list[i];
        if (!e.road) continue;
        const r = Math.hypot(Math.abs(e.x) + 0.5 * wheelW, Math.abs(e.z) + e.r);
        if (r > reach) reach = r;
      }
    }
    conformReachLocalM = reach;
    return reach;
  };
  // Reused on every conformance update. Keeping this frame outside the hot
  // method avoids allocating a transform object per render cadence.
  const wheelConformFrame: WheelConformFrame = {
    cb: 1, sb: 0, ca: 1, sa: 0, cr: 1, sr: 0,
    px: 0, py: 0, pz: 0,
    hsx: 1, hsy: 1, hsz: 1,
    hpx: 0, hpy: 0, hpz: 0,
    invHsy: 1,
    conformPlaneY,
    wheelW,
  };
  const relayEnds = (arr: BandPositions, restPos: Float32Array, ws: WheelEntry[]): boolean => {
    let moved = false;
    for (let r = 0; r < endRelays.length; r++) {
      const relay = endRelays[r];
      // the live outer road wheel of this side at the relay's station (interleaved layers share the travel)
      const wheel = relayWheel(relay, ws);
      // A shared authored course may use the opposite side's station list.
      // Without an actual wheel at this relay's station, preserve that side's
      // existing influence/contact result instead of falsely resetting it.
      if (!wheel) continue;
      const voff = wheel.voff || 0;
      if (Math.abs(voff) <= 1e-6) {
        // at rest the side's rest band (already laid about its own station by the bake below) is restored byte for byte
        const all = relay.allVertices;
        for (let k = 0; k < all.length; k++) { const vi = all[k]; arr[vi * 3 + 1] = restPos[vi * 3 + 1]; arr[vi * 3 + 2] = restPos[vi * 3 + 2]; }
        continue;
      }
      // the live seat: this side's own station (wheel.z) and its travelled height; a degenerate pose keeps the influence result
      tangentIo[3] = wheel.z; tangentIo[4] = relay.wheelRestY + voff;
      if (layRelay(relay, arr, restPos)) moved = true;
    }
    return moved;
  };

  // deform one band's bottom run toward the wheel offset field (weight fades
  // to zero by the axle line so the top run / arcs never move)
  const bandDeformed = { [-1]: false, [1]: false };
  // one box for the band's half stock, not one per deformBand call (gear-alloc-279)
  const halfTrackTh = trackTh / 2;
  function deformBand(side: Side): void {
    const ws = suspWheels[side];
    let any = 0;
    for (let k = 0; k < ws.length; k++) any = Math.max(any, Math.abs(ws[k].voff || 0));
    const active = any > 0.004;
    if (!active && !bandDeformed[side]) return;
    bandDeformed[side] = active;
    const geo = side < 0 ? tgL : tgR;
    const attr = geo.getAttribute('position');
    if (!(attr instanceof THREE.BufferAttribute)) {
      throw new TypeError('Track deformation requires a mutable position buffer');
    }
    const arr = attr.array;
    const restPos = bandRestPos[side] ?? (bandRestPos[side] = Float32Array.from(arr as ArrayLike<number>));
    // every pass below starts from the rest band (the top-run lift adds to what the others leave)
    arr.set(restPos);
    const inf = bandInfluence[side];
    for (let k = 0; k < inf.vertices.length; k++) {
      const vi = inf.vertices[k];
      const a = inf.wheelA[k], b = inf.wheelB[k];
      const off = (ws[a].voff || 0) * inf.weightA[k] +
        (b >= 0 ? (ws[b].voff || 0) * inf.weightB[k] : 0);
      arr[vi * 3 + 1] = restPos[vi * 3 + 1] + off;
    }
    // the wrap arcs and ramps beyond the outer road wheels pivot about the fixed end wheels (2026-09-18); the contact
    // fit then still clears any tire the re-laid ramp meets (an interleaved neighbour that drooped less than the outer wheel)
    const relaid = relayEnds(arr as unknown as BandPositions, restPos, ws);
    // the fit reads its authored tire gaps off this side's baked rest (a course wrapped about the wrong station read as a
    // 16 mm cut it then "corrected" by lifting the parked band into the tire)
    if (loadedContact) fitLoadedTrackContact(arr,bandBase[side],ws,halfTrackTh,loadedContact,cfg.trackCarrierFromOuterFace===true,relaid?relayPinned:null);
    // the top run rides up over any tire that rose into it (hydro-arms-274, 2026-11-21)
    const lifted = liftUpperRunOverWheels(arr, bandBase[side], ws, halfTrackTh, upperLift[side],
      cfg.trackCarrierFromOuterFace === true);
    attr.needsUpdate = true;
    // Terrain flex changes the lower run's face direction. Keeping the rest-
    // pose normals made the bent belt shade like a flat plank even though its
    // silhouette moved. These bands are tiny (tens of vertices), so updating
    // their normals on the existing gear cadence is inexpensive and makes
    // each tensioned span read as actual articulated steel.
    recomputeTrackNormals(geo, loadedContact || relaid || lifted ? undefined : inf.triangles);
  }

  // Cheap phase lane used on frames where distant terrain conformance is
  // cadence-limited. Track UV motion and end-wheel spin stay continuous while
  // the expensive road-wheel/band/link matrix work waits for its next slot.
  function updateGearSurface(l: number, r: number): void {
    for (let k = 0; k < spinners.length; k++) { const sp = spinners[k]; sp.mesh.rotation.x = (sp.side < 0 ? l : r) / sp.r; }
    for (let k = 0; k < spinnerInstances.length; k++) {
      const record = spinnerInstances[k];
      for (let j = 0; j < record.entries.length; j++) {
        const sp = record.entries[j];
        _q.setFromAxisAngle(_X, (sp.side < 0 ? l : r) / sp.r);
        _v.set(sp.x, sp.y, sp.z);
        _s.set(sp.scaleX, 1, 1);
        _m.compose(_v, _q, _s);
        record.batch.setMatrixAt(sp.instanceId, _m);
      }
    }
    mats.trackTexL.offset.y = -(l / trackTextureRepeatM) % 1;
    mats.trackTexR.offset.y = -(r / trackTextureRepeatM) % 1;
  }

  let groundConformanceInitialized = false;
  // Probe/receipt access to the live suspension state of the band's wheel set (hull-local rest y, travel).
  hullG.userData.runningGearRoadWheels = (side: Side) => suspWheels[side].map((w) => ({
    z: w.z, x: w.x, y: w.y, r: w.r, off: w.off || 0, voff: w.voff || 0, layer: w.i,
    source: !!w.suspensionSource, rec: !!w.rec,
  }));
  // 2026-10-08 (the contact-shadow lane): the ground run as it is drawn this frame, without allocating — the side's road
  // wheels in z order as (z, travel) pairs, hull-local metres, the travel the band's bottom run follows (deformBand; on
  // distant gear updated at 15 or 30 Hz it holds between updates, as the drawn band does). The aerial pass's ground
  // occlusion (vehicleGroundOcclusion.ts) reads it each frame so the darkening under a track follows where the run
  // actually meets the ground. Returns the pairs written (out holds at most out.length / 2). Every unit on the hull joins
  // in (the t95 four-track builds two a side on one hullG: each unit appends to the one before and the pairs are put back
  // in z order), and a thrown track's side gives none of this unit's (its band is hidden: no run meets the ground there).
  const priorGroundRun = hullG.userData.runningGearGroundRun as ((side: Side, out: Float32Array) => number) | undefined;
  hullG.userData.runningGearGroundRun = (side: Side, out: Float32Array): number => {
    const before = typeof priorGroundRun === 'function' ? priorGroundRun(side, out) : 0;
    if (side < 0 ? brokenL : brokenR) return before;
    const ws = suspWheels[side];
    const n = Math.min(before + ws.length, out.length >> 1);
    for (let i = before; i < n; i++) {
      const w = ws[i - before], z = w.z, off = w.voff || 0;
      let j = i;
      for (; j > 0 && out[(j - 1) * 2] > z; j--) { out[j * 2] = out[(j - 1) * 2]; out[j * 2 + 1] = out[(j - 1) * 2 + 1]; }
      out[j * 2] = z; out[j * 2 + 1] = off;
    }
    return n;
  };
  const gearUnit: RunningGearUnit = {
    unitId: runningGearUnitId,
    contactGeom: gearContactGeom,
    ...(cfg.continuousShoeFloorYM !== undefined ? {continuousShoeFloorYM: cfg.continuousShoeFloorYM} : {}),
    trackHitbox: [{
      x0: xc - trackW / 2,
      x1: xc + trackW / 2,
      poly: trackHitboxHull(pts, trackTh / 2 + 0.045),
    }],
    addRoadWheelLayer,
    seatWheelDressing,
    roadWheelLayout: {
      xc, wheelY, wheelR, wheelZs: [...wheelZs],
      ...sideStationReceipt,
      ...(wheelYs ? { wheelYs: [...wheelYs] } : {}),
      ...(cfg.roadWheelOutsetM !== undefined ? { roadWheelOutsetM } : {}),
      ...sideOutsetReceipt,
    },
    updateSurface: updateGearSurface,
    /** Restore the authored flat-ground running-gear pose for showroom use. */
    resetPose() {
      groundConformanceInitialized = false;
      this.setBroken?.('trackL', false); this.setBroken?.('trackR', false);
      debrisPositionKnown = false; debrisVelocity.set(0, 0, 0);
      for (const { list } of made) {
        for (const e of list) {
          const source = e.suspensionSource || e;
          source.off = 0;
          if (source.road) source.voff = 0;
        }
      }
      this.update(0, 0, 0);
    },
    update(l, r, _dt = SIM_STEP) {
      const copyFrom = wheelLayerSources();
      for (let layer = 0; layer < made.length; layer++) {
        const { im, list } = made[layer];
        if (copyFrom[layer] >= 0) {
          im.instanceMatrix.array.set(made[copyFrom[layer]].im.instanceMatrix.array);
          im.instanceMatrix.needsUpdate = true;
          continue;
        }
        for (let i = 0; i < list.length; i++) {
          const e = list[i];
          const suspensionEntry = e.suspensionSource || e;
          if (suspensionEntry.thrown) {
            // The original slot is hidden; its real layers now travel as one
            // detached wheel in world coordinates.
            _m.makeScale(0, 0, 0);
            im.setMatrixAt(i, _m);
            continue;
          }
          const scroll = e.x < 0 ? l : r;
          // Wheel travel comes from sampled terrain contact only. The old
          // three-harmonic bob was driven by per-call track-scroll deltas, so
          // it changed amplitude with refresh/cadence and made wheels vibrate
          // independently of both the terrain and belt. Contact-derived
          // travel keeps wheels, lower band, and pads mechanically coherent.
          const groundOff = suspensionEntry.off || 0;
          const voff = groundOff;
          if (suspensionEntry.road) suspensionEntry.voff = groundOff;
          _q.setFromAxisAngle(_X, scroll / e.r);
          _v.set(e.x, e.y + voff, e.z);
          _s.set(1, 1, 1);
          _m.compose(_v, _q, _s);
          im.setMatrixAt(i, _m);
        }
        im.instanceMatrix.needsUpdate = true;
      }
      updateGearSurface(l, r);
      updateSuspensionLinks(suspensionLinks);
      for (let k = 0; k < armFollowers.length; k++) poseWheelArm(armFollowers[k]);
      // band bottom run follows the wheels (skipped on a thrown side — the
      // band is gone there)
      if (!brokenL) deformBand(-1);
      if (!brokenR) deformBand(1);
      placeLinks(l, r);
    },

    /**
     * Per-wheel terrain conformance: sample the heightfield under every road
     * wheel and let it drop into hollows / ride bumps relative to the rigid
     * 4-corner hull plane. Smoothed per wheel — reads as suspension travel.
     * @param {object} state TankState (pos/yaw/visualPitch/visualRoll)
     * @param {(x:number, z:number) => number} sampler world ground height
     * @param {number} [pitchEff] effective RENDERED pitch (see below)
     * @param {number} [rollEff] effective RENDERED roll (see below)
     */
    conform(state, sampler, pitchEff, rollEff, dt = 1 / 60, modeScale = 1) {
      // gameplay_feel r5: conform at the RENDERED attitude. syncFromState
      // draws the hull at -(visualPitch + suspP·VIS) + flinchP (and roll +
      // suspR·VIS + sway); computing the wheel's hull-plane point with the
      // UNAMPLIFIED sim attitude displaced the sampled footprint by the
      // amplified transient × wheel lever (up to ~10 cm at speed on rough
      // ground) — the wheels conformed to the wrong ground line while the
      // hull rendered elsewhere. Callers pass the effective pose; staged
      // states without it fall back to the raw sim attitude.
      const pEff = pitchEff !== undefined ? pitchEff : state.visualPitch;
      const rEff = rollEff !== undefined ? rollEff : state.visualRoll;
      const frame = wheelConformFrame;
      frame.cb = Math.cos(state.yaw);
      frame.sb = Math.sin(state.yaw);
      frame.ca = Math.cos(-pEff);
      frame.sa = Math.sin(-pEff);
      frame.cr = Math.cos(rEff);
      frame.sr = Math.sin(rEff);
      frame.px = state.pos.x;
      frame.py = state.pos.y;
      frame.pz = state.pos.z;
      // Some profile builders reshape/re-seat a certified donor hull after
      // its running gear is built (MBT-70 shortens and shifts the M1A1 donor).
      // Wheel records remain in hullG-local space, so fold that persistent
      // transform into both the sampled station and its physical footprint.
      // The solved offset stays hullG-local and therefore divides by scaleY.
      // Juggernaut is a uniform presentation scale; sample its actual larger
      // footprint and convert world-space displacement back into local travel.
      frame.hsx = hullG.scale.x * modeScale;
      frame.hsy = hullG.scale.y * modeScale;
      frame.hsz = hullG.scale.z * modeScale;
      frame.hpx = hullG.position.x * modeScale;
      frame.hpy = hullG.position.y * modeScale;
      frame.hpz = hullG.position.z * modeScale;
      frame.invHsy = 1 / Math.max(Math.abs(frame.hsy), 1e-6);
      let settling = false;
      const initializeContact = cfg.continuousShoeFloorYM !== undefined && !groundConformanceInitialized;
      const alpha = shoeConformanceAlpha(dt, initializeContact);
      // Every canonical road wheel's ground first (physics lane round 8, ruling 2 of 2026-10-04): a wheel whose ground
      // lies past its droop (a trench, a ditch, an edge under it) is carried by the track band between the wheels on
      // either side of it that reach their ground, not dropped to its full droop. The band runs taut between those
      // supported wheels and the wheel rides on it, so it follows the line between their travels. Without a supported
      // wheel on one side it keeps the droop, as before. Flat ground supports every wheel, so nothing at rest changes.
      // One standable-top query for the whole wheel train (vehicle-contact lane, 2026-10-09): the footprints reach at
      // most conformReachLocal() from the hull origin at the largest presentation scale, plus the hullG seat offset.
      if (sampler.prepareHull) {
        sampler.prepareHull(frame.px, frame.pz, conformReachLocal() * Math.max(Math.abs(frame.hsx), Math.abs(frame.hsz))
          + hypot2(frame.hpx, frame.hpz) + 0.25);
      }
      let conformed = 0;
      for (let layer = 0; layer < made.length; layer++) {
        const list = made[layer].list;
        for (let i = 0; i < list.length; i++) {
          const e = list[i];
          if (!e.road || e.suspensionSource) continue;
          if (conformed >= conformWheels.length) { conformWheels.push(e); conformDevs.push(0); }
          conformWheels[conformed] = e;
          conformDevs[conformed] = sampleWheelGroundDeviation(e, sampler, frame);
          conformed++;
        }
      }
      let wheel = 0;
      for (let layer = 0; layer < made.length; layer++) {
        const list = made[layer].list;
        for (let i = 0; i < list.length; i++) {
          const e = list[i];
          if (!e.road) continue;
          // Face layers reuse the canonical entry's solved travel. Skipping
          // their shifted copies here preserves the established damping
          // cadence while preventing concentric layers from drifting apart.
          if (e.suspensionSource) continue;
          const k = wheel++;
          // world position of the CONTACT-plane point under this wheel (YXZ;
          // hull-local y = conformPlaneY — see the contact-metadata note)
          // gameplay_feel r5 (terrain-contact hard gate): the wheel is a DISC,
          // not a point — resting its center on the center-point ground buried
          // the rim edge by halfWidth × lateral slope on cross slopes (parked
          // worst −7 cm at 24° roll) and the rim arc by ~r²/2R in tight
          // hollows. Rest the wheel on the HIGHEST ground under its footprint:
          // rim edges across the width (±0.5 w along the axle, in hull-local
          // X) and half-radius fore/aft along the roll direction.
          const dev = conformDevs[k];
          // Real suspension travel: wheels visibly drop into ruts
          // and ride crests instead of the r2 near-rigid ±7 cm creep.
          // Hydraulic siege vehicles opt into their larger physical envelope
          // through the same spec record that owns their aiming limits. This
          // lets the wheel course and loaded band stay planted through the
          // pronounced hull angles instead of saturating at the fleet clamp.
          // gameplay_feel r5 (terrain-contact hard gate): ASYMMETRIC clamp —
          // droop opens to −0.22 m and up-travel to +0.30 m so a bump
          // the rigid hull plane straddles lifts the wheel over the crest
          // instead of burying the rim (r5 evidence: settled wheel rim
          // −18.3 cm below the heightfield). The movement.ts lateral-fan
          // support solve now caps how far terrain can rise above the plane,
          // and the wheel rides the residual.
          // The old 1.35 visual gain deliberately overshot the ground: a
          // +10 cm crest moved the wheel/belt +13.5 cm and left daylight;
          // hollows overshot in the other direction. One-to-one displacement
          // is both physically correct and keeps the rendered contact honest.
          let target = dev < -suspensionDroopM
            ? -suspensionDroopM
            : (dev > suspensionCompressionM ? suspensionCompressionM : dev);
          if (dev < -suspensionDroopM) {
            const line = supportedTrackLine(k, conformed);
            if (line > target) target = line;
          }
          // Frame-rate independent damping. Distant gear updates at 15/30 Hz,
          // so the caller accumulates skipped dt and lands the same response
          // as a near tank without doing extra terrain work.
          e.off += (target - e.off) * alpha;
          if (Math.abs(target - e.off) > 0.0005) settling = true;
        }
      }
      groundConformanceInitialized = true;
      return settling;
    },

    /**
     * Hide the broken band and launch independent shoes and a road wheel.
     * Debris retains world-space motion and settles against the surface.
     * Repair restores the original assembly and retires its debris.
     * @param {'trackL'|'trackR'} module @param {boolean} broken
     */
    setBroken(module, broken) {
      const side: Side = module === 'trackL' ? -1 : 1;
      if (!!(side < 0 ? brokenL : brokenR) === broken) return;
      if (side < 0) { brokenL = broken ? 1 : 0; tl.visible = !broken; tl.position.y = tlY0; }
      else { brokenR = broken ? 1 : 0; tr.visible = !broken; tr.position.y = trY0; }
      let pick: WheelEntry | null = null;
      for (const e of entries) {
        if (!e.road || e.rec || (e.x < 0) !== (side < 0)) continue;
        if (!pick || e.z < pick.z) pick = e;
      }
      if (pick) {
        pick.thrown = broken;
        if (broken) buildDetached(side, pick).launch(side * xcForSide(side),
          Math.max(.12, pick.y - pick.r), Math.min(sprocket.z, idler.z),
          new THREE.Vector3(pick.x, pick.y + (pick.off || 0), pick.z), side, ++throwCount, debrisVelocity);
      }
      if (!broken) detached[side]?.reset();
    },
    updateDebris(dt, sampler) {
      hullG.updateWorldMatrix(true, false);
      debrisPosition.setFromMatrixPosition(hullG.matrixWorld);
      if (debrisPositionKnown && dt > 0) {
        debrisVelocity.copy(debrisPosition).sub(debrisLastPosition).divideScalar(dt);
        debrisVelocity.clampLength(0, 25);
      }
      debrisLastPosition.copy(debrisPosition); debrisPositionKnown = true;
      detached[-1]?.update(dt, sampler || undefined);
      detached[1]?.update(dt, sampler || undefined);
    },
  };
  GEAR_RUNTIME_ENVS.set(gearUnit, env);
  GEAR_OWN_METHODS.set(gearUnit, gearMethodsOf(gearUnit));
  return gearUnit;
}

/** Each running-gear unit's runtime record: what cloneTankVisual copies a clone's unit from. */
export const GEAR_RUNTIME_ENVS = new WeakMap<RunningGearUnit, RunningGearRuntimeEnv>();
/** The methods a unit or a registry was made with, to tell a profile's later patch of one (cloneRunningGear). */
export const GEAR_OWN_METHODS = new WeakMap<RunningGearUnit, Map<string, unknown>>();
function gearMethodsOf(gear: RunningGearUnit): Map<string, unknown> {
  return new Map(Object.entries(gear).filter(([, value]) => typeof value === 'function'));
}

/**
 * Register a built running-gear unit as/into P.gear.
 *
 * Single-unit rigs (every stock builder): P.gear IS the unit — the exact
 * legacy object shape and semantics (update/conform/setBroken/contactGeom).
 *
 * Multi-unit rigs (a profile calling buildRunningGear more than once — the
 * t95 four-track builds two units per side): each call used to overwrite
 * P.gear wholesale, so the factory rest-seat, the per-frame update/conform
 * and module setBroken reached only the LAST unit; earlier units kept
 * identity instance matrices and never animated, conformed or de-tracked.
 * P.gear becomes a registry that fans every call out to ALL units and
 * exports the UNION of their movement-solve contact metadata:
 *   halfLenM/zCenterM — union of the units' flat ground-contact spans;
 *   halfWidM          — outermost track edge across units;
 *   bottomYM          — lowest rendered gear surface across units;
 *   endRise           — most restrictive (lowest) approach rise per end
 *                       (guards sample the lowest rising wrap so no unit's
 *                       pads can spear a bank the solve cleared).
 * @param {object} P profile build context
 * @param {object} unit one buildRunningGear result (update/conform/setBroken)
 */
function registerGearUnit(P: RunningGearBuilderPort, unit: RunningGearUnit): void {
  const prev = P.gear;
  if (!prev) { P.gear = unit; return; }
  P.gear = combineGearUnits((prev.__units || [prev]).concat(unit));
}

/** The registry P.gear becomes over two or more units (registerGearUnit; a clone's units, cloneTankVisual). */
export function combineGearUnits(units: RunningGearUnit[]): RunningGearUnit {
  const cgs = units.map((u) => u.contactGeom);
  const zF = Math.max(...cgs.map((c) => c.zCenterM + c.halfLenM));
  const zR = Math.min(...cgs.map((c) => c.zCenterM - c.halfLenM));
  const continuousFloors = units.map(u => u.continuousShoeFloorYM).filter((y): y is number => y !== undefined);
  const registry: RunningGearUnit = {
    __units: units,
    ...(continuousFloors.length ? {continuousShoeFloorYM: Math.min(...continuousFloors, ...cgs.map(c => c.bottomYM))} : {}),
    addRoadWheelLayer(geometry, material, layer) {
      let result: THREE.InstancedMesh | null = null;
      for (const entry of units) {
        result = entry.addRoadWheelLayer(geometry, material, layer) ?? result;
      }
      return result;
    },
    // each unit seats what lies on its own wheels; what none takes stays the hull's
    seatWheelDressing(parts) {
      let rest: WheelDressingPart[] = [...parts];
      for (const unit of units) rest = unit.seatWheelDressing(rest);
      return rest;
    },
    update(l, r, dt) { for (const u of units) u.update(l, r, dt); },
    updateDebris(dt, sampler) { for (const u of units) u.updateDebris?.(dt, sampler); },
    resetPose() { for (const u of units) u.resetPose?.(); },
    conform(state, sampler, pitchEff, rollEff, dt, modeScale) {
      let settling = false;
      for (const u of units) {
        if (u.conform(state, sampler, pitchEff, rollEff, dt, modeScale)) settling = true;
      }
      return settling;
    },
    setBroken(module, broken) { for (const u of units) u.setBroken?.(module, broken); },
    // multi-unit rigs (t95 four-track): one hitbox hull PER UNIT, per side —
    // attachTrackShapes mirrors each entry to trackL/trackR prisms.
    trackHitbox: units.flatMap((u) => u.trackHitbox || []),
    contactGeom: {
      halfLenM: (zF - zR) / 2,
      zCenterM: (zF + zR) / 2,
      halfWidM: Math.max(...cgs.map((c) => c.halfWidM)),
      bottomYM: Math.min(...cgs.map((c) => c.bottomYM)),
      endRise: {
        dzM: cgs[0].endRise.dzM,
        frontM: Math.min(...cgs.map((c) => c.endRise.frontM)),
        rearM: Math.min(...cgs.map((c) => c.endRise.rearM)),
      },
    },
  };
  GEAR_OWN_METHODS.set(registry, gearMethodsOf(registry));
  return registry;
}

/**
 * Unregister every running-gear unit this hull has built, for a profile that rebuilds its chassis and gear.
 *
 * 2026-10-04 (the physics lane, on the T-90M): replaceT90MProryvHull cleared the hull group and built a new course, but
 * the calibration-era unit stayed registered in P.gear's fan-out — its update and conform ran every frame on meshes no
 * longer drawn, its track hitbox prisms stayed in the shared armour (shells could strike the old, longer track), and
 * its span stayed in the contact union the movement solve reads. After this call nothing of the old units remains:
 * P.gear no longer reaches them, their scene objects leave the hull (a caller that cleared the hull has none left),
 * and the receipts they wrote leave its userData, so the next buildRunningGear registers alone.
 */
function discardRunningGear(builder: object): void {
  if (!isRunningGearBuilderPort(builder)) throw new TypeError('Invalid procedural running-gear contract');
  const P = builder;
  const units = P.gear ? (P.gear.__units || [P.gear]) : [];
  const ids = new Set(units.map((unit) => unit.unitId).filter((id): id is number => id !== undefined));
  const owned: THREE.Object3D[] = [];
  P.hullG.traverse((object) => {
    if (object !== P.hullG && object.userData?.runningGear === true && ids.has(object.userData.runningGearUnitId)) {
      owned.push(object);
    }
  });
  for (const object of owned) object.removeFromParent();
  P.gear = null;
  for (const key of [
    'runningGearReceipts', 'wheelPatternReceipts', 'trackPatternReceipts', 'nativeWheelPatterns',
    'nativeTrackPatterns', 'nativeRoadWheelStations', 'runningGearEndRelays', 'runningGearRoadWheels',
    'runningGearGroundRun',
  ]) delete P.hullG.userData[key];
}

// ---------------------------------------------------------------------------
// Gun assembly (into the recoil group). cfg fractions are along barrel length.
// ---------------------------------------------------------------------------
function buildGun(builder: object, config: object): void {
  if (!isGunBuildConfig(config)) throw new TypeError('Invalid procedural gun contract');
  buildGunStrict(builder, config);
}

const THERMAL_SLEEVES = [[0.16, 0.46], [0.52, 0.82]] as const;

/** The bore evacuator's outer radius at gun-frame z, 0 off its span: the drum (radius x radiusScale) over the middle and
 * a taper at each end down to radius x 1.16 (addBoreEvacuator's three parts). */
function evacuatorRadiusAt(z: number, len: number, radius: number, evac: number | boolean, radiusScale: number): number {
  const centre = (typeof evac === 'number' ? evac : 0) * len, half = Math.max(0.62, len * 0.13) * 0.59;
  const d = Math.abs(z - centre), flat = half - Math.max(0.62, len * 0.13) * 0.32;
  if (d > half) return 0;
  if (d <= flat) return radius * radiusScale;
  return radius * (radiusScale + (1.16 - radiusScale) * (d - flat) / (half - flat));
}

/**
 * buildGun's thermal-sleeve bands (gun frame): a band at each sleeve's start (radius x 1.24, 45 mm) and end (x 1.31,
 * 60 mm). gun-collar-fleet-280 (Main 2026-12-01, "judge what's drawn"): a band the gun's own bore evacuator encloses
 * over its whole span (the evacuator wider than the band at both of its ends) can never be seen, so it is not built
 * (kept: false). A band level with or proud of the evacuator stays.
 */
export function thermalSleeveBands(len: number, radius: number, evac: number | boolean | null, evacScale: number)
  : { z: number; length: number; r: number; kept: boolean }[] {
  const at = (z: number): number => (evac === null ? 0 : evacuatorRadiusAt(z, len, radius, evac, evacScale));
  return THERMAL_SLEEVES.flatMap(([start, end]) => [
    { z: start * len + 0.02, length: 0.045, r: radius * 1.24 },
    { z: end * len + 0.03, length: 0.06, r: radius * 1.31 },
  ]).map((b) => ({ ...b, kept: !(at(b.z - b.length / 2) > b.r + 1e-6 && at(b.z + b.length / 2) > b.r + 1e-6) }));
}

function addThermalSleeve(
  painted: THREE.BufferGeometry[],
  dark: THREE.BufferGeometry[],
  len: number,
  radius: number,
  segments: number,
  paintBands: boolean,
  bands: readonly { z: number; length: number; r: number; kept: boolean }[],
): void {
  const bandBucket = paintBands ? painted : dark;
  THERMAL_SLEEVES.forEach(([start, end], i) => {
    const sleeveLength = (end - start) * len;
    painted.push(xform(
      cylZ(radius * 1.22, sleeveLength, segments),
      0, 0, start * len + sleeveLength / 2,
    ));
    for (const band of bands.slice(2 * i, 2 * i + 2)) {
      if (band.kept) bandBucket.push(xform(cylZ(band.r, band.length, segments), 0, 0, band.z));
    }
  });
}

function addBoreEvacuator(
  geometries: THREE.BufferGeometry[],
  len: number,
  radius: number,
  segments: number,
  evac: number | boolean,
  radiusScale: number,
): void {
  const fraction = typeof evac === 'number' ? evac : 0;
  const evacLength = Math.max(0.62, len * 0.13);
  geometries.push(xform(
    cylZ(radius * radiusScale, evacLength * 0.55, segments), 0, 0, fraction * len,
  ));
  geometries.push(xform(
    cylZ(radius * radiusScale, evacLength * 0.32, segments, radius * 1.16),
    0, 0, fraction * len - evacLength * 0.43,
  ));
  geometries.push(xform(
    cylZ(radius * 1.16, evacLength * 0.32, segments, radius * radiusScale),
    0, 0, fraction * len + evacLength * 0.43,
  ));
}

function addDoubleMuzzleBrake(
  painted: THREE.BufferGeometry[], dark: THREE.BufferGeometry[],
  len: number, radius: number, segments: number,
): void {
  const brakeRadius = radius * 1.60;
  dark.push(xform(cylZ(radius * 0.78, 0.30, segments), 0, 0, len - 0.30));
  painted.push(xform(cylZ(radius * 1.02, 0.10, segments), 0, 0, len - 0.60));
  painted.push(xform(cylZ(brakeRadius, 0.17, segments), 0, 0, len - 0.475));
  dark.push(xform(cylZ(brakeRadius * 0.99, 0.012, segments), 0, 0, len - 0.386));
  painted.push(xform(cylZ(brakeRadius * 0.97, 0.15, segments), 0, 0, len - 0.135));
  dark.push(xform(cylZ(brakeRadius * 0.96, 0.012, segments), 0, 0, len - 0.208));
  painted.push(xform(cylZ(radius * 1.06, 0.06, segments), 0, 0, len - 0.03));
}

function addDiscMuzzleBrake(
  geometries: THREE.BufferGeometry[], len: number, radius: number, segments: number,
): void {
  const discRadius = radius * 2.05;
  geometries.push(xform(cylZ(radius * 0.52, 0.66, segments), 0, 0, len - 0.33));
  geometries.push(xform(
    cylZ(discRadius * 0.80, 0.08, segments, radius * 1.02), 0, 0, len - 0.585,
  ));
  geometries.push(xform(cylZ(discRadius, 0.075, segments), 0, 0, len - 0.475));
  geometries.push(xform(cylZ(discRadius * 0.96, 0.075, segments), 0, 0, len - 0.155));
  geometries.push(xform(cylZ(discRadius * 0.50, 0.12, segments), 0, 0, len - 0.055));
  geometries.push(xform(box(discRadius * 1.5, 0.045, 0.36), 0, 0, len - 0.315));
}

function addMuzzleBrake(
  painted: THREE.BufferGeometry[], dark: THREE.BufferGeometry[],
  len: number, radius: number, segments: number, brake: string | boolean,
): void {
  const brakeRadius = radius * 1.35;
  if (brake !== 'double') {
    painted.push(xform(cylZ(radius * 0.72, 0.62, segments), 0, 0, len - 0.31));
    painted.push(xform(
      cylZ(brakeRadius * 0.9, 0.1, segments, radius * 1.08), 0, 0, len - 0.52,
    ));
  }
  if (brake === 'double') addDoubleMuzzleBrake(painted, dark, len, radius, segments);
  else if (brake === 'discs') addDiscMuzzleBrake(painted, len, radius, segments);
  else {
    painted.push(xform(cylZ(brakeRadius, 0.2, segments), 0, 0, len - 0.13));
    painted.push(xform(cylZ(brakeRadius * 0.5, 0.05, segments), 0, 0, len - 0.005));
  }
}

function buildGunStrict(builder: object, cfg: GunBuildConfig): void {
  const P = requireGeometryAddPort(builder);
  const { len, r, brake = null, sleeve = false, evac = null, collar = false,
    baseR = r * 1.9, evacR = 1.62, paintSleeveBands = false, tubeInset = 0, tubeBucket = 'gun' } = cfg;
  const seg = P.q ? 28 : 12;
  const g: THREE.BufferGeometry[] = [];
  const gd: THREE.BufferGeometry[] = [];                                     // dark fittings on the tube
  g.push(xform(cylZ(baseR, 0.55, seg, baseR * 1.15), 0, 0, 0.2));           // mantlet root / breech collar
  // VH.04 (2026-10-14): a plain tube runs to the muzzle face. It stopped 20 mm short for the factory's old seated bore
  // lip; since the carved cannon bores (a28e4d8e6) cut the aperture into the tube's own face and add no lip, every plain
  // buildGun tube ended 20 mm short of its muzzle marker (the fleet census found 92 ids short by 3-25 mm).
  const bLen = brake === 'double' ? len - 0.66 : brake ? len - 0.42 : len - tubeInset;
  g.push(xform(cylZ(r, bLen - 0.4, seg, r * 1.25), 0, 0, 0.4 + (bLen - 0.4) / 2));
  if (sleeve) addThermalSleeve(g, gd, len, r, seg, paintSleeveBands, thermalSleeveBands(len, r, evac, evacR));
  if (evac !== null) addBoreEvacuator(g, len, r, seg, evac, evacR);
  if (collar) g.push(xform(cylZ(r * 1.35, 0.09, seg), 0, 0, len - 0.55));    // MRS collar
  if (brake) addMuzzleBrake(g, gd, len, r, seg, brake);
  for (const geo of g) P.add(tubeBucket, geo);
  for (const geo of gd) P.add('gunDark', geo);
  Object.assign(builder, { muzzleZ: len });
}

// ---------------------------------------------------------------------------
// Small shared detail assemblies
// ---------------------------------------------------------------------------
// Fleet lane round 1 (2026-10-07; media wave m1 and the brief: sights read as "floating blue screen boxes" and
// "desktop monitors"): a broad flat glass pane authored as a plain box sat proud on its housing like a screen. Every
// such pane (window at least 8 x 7 cm, at most 35 mm thick, upright) is cut into an armoured frame and a window: four
// painted bars in the housing's fitting bucket take the outer ring of the pane's own box, flush with both faces, and the
// glass keeps the inner window. The frame is cut from the authored box rather than added round it (2026-10-08, the
// watertight census: a lip standing proud of the glass or a hood over it formed exterior pockets the census reads as
// leaks on 55 hulls, and a hood reaching past a hull side moved the census lattice under every generated interior
// fill), so the vehicle's shell, silhouette and envelopes are exactly the authored box. Source-measured panes (not
// BoxGeometry), horizontal panes and small slits are untouched.
const GLASS_FRAME_W = 0.016;
const GLASS_SURROUND_BUCKET: Readonly<Record<string, string>> = Object.freeze({
  turretGlass: 'turretDetail', hullGlass: 'hullDetail', gunMountGlass: 'gunMount',
});
/** Insets a broad box pane (in place, before its placement transform) and returns the frame bars that take its outer
 * ring in the pane's own box frame, or nothing for a pane that keeps its whole face. */
function armouredGlassSurround(bucket: string, geometry: THREE.BufferGeometry): THREE.BufferGeometry[] {
  const target = GLASS_SURROUND_BUCKET[bucket];
  const params = (geometry as THREE.BufferGeometry & { parameters?: { width: number; height: number; depth: number } }).parameters;
  // an aperture whose authored housing already frames it (a radar panel in its box) keeps its whole face
  if (!target || geometry.type !== 'BoxGeometry' || !params || geometry.userData.apertureFrame === 'housing') return [];
  const dims = [params.width, params.height, params.depth];
  const thin = Math.min(...dims);
  const thinAxis = dims.indexOf(thin);
  if (thinAxis === 1) return [];
  const faceW = dims[thinAxis === 0 ? 2 : 0], faceH = dims[1];
  if (thin > 0.035 || faceW < 0.08 || faceH < 0.07) return [];
  // only a pane still in its own box frame (a caller may have moved or turned the box before adding it)
  geometry.computeBoundingBox();
  const bb = geometry.boundingBox;
  if (!bb || Math.abs(bb.max.x + bb.min.x) > 1e-6 || Math.abs(bb.max.y + bb.min.y) > 1e-6
    || Math.abs(bb.max.z + bb.min.z) > 1e-6 || Math.abs(bb.max.x - bb.min.x - params.width) > 1e-6
    || Math.abs(bb.max.y - bb.min.y - params.height) > 1e-6 || Math.abs(bb.max.z - bb.min.z - params.depth) > 1e-6) return [];
  const fw = Math.min(GLASS_FRAME_W, 0.18 * Math.min(faceW, faceH));
  const innerW = faceW - 2 * fw, innerH = faceH - 2 * fw;
  // (u across the window, v up, n through the pane) in the pane's own box frame
  const part = (du: number, dv: number, su: number, sv: number): THREE.BufferGeometry => (thinAxis === 2
    ? xform(new THREE.BoxGeometry(su, sv, thin), du, dv, 0)
    : xform(new THREE.BoxGeometry(thin, sv, su), 0, dv, du));
  const frames = [
    part(0, faceH / 2 - fw / 2, faceW, fw),
    part(0, -(faceH / 2 - fw / 2), faceW, fw),
    part(faceW / 2 - fw / 2, 0, fw, innerH),
    part(-(faceW / 2 - fw / 2), 0, fw, innerH),
  ];
  // the glass keeps the inner window (its parameters follow, so a rebuild from them stays inside the frame)
  const scale: [number, number, number] = thinAxis === 2 ? [innerW / faceW, innerH / faceH, 1] : [1, innerH / faceH, innerW / faceW];
  geometry.scale(...scale);
  Object.assign(params, { width: params.width * scale[0], height: params.height * scale[1], depth: params.depth * scale[2] });
  geometry.computeBoundingBox();
  return frames;
}

function cupola(
  builder: object,
  bucket: string,
  x: number,
  y: number,
  z: number,
  r: number,
  h: number,
  periscopes = 6,
): void {
  const P = requireCupolaBuilderPort(builder);
  const cs = P.q ? 22 : 10;
  const darkB = bucket === 'turret' ? 'turretDark' : 'hullDark';
  const glassB = bucket === 'turret' ? 'turretGlass' : 'hullGlass';
  P.addCupola(bucket, cylY(r, r * 1.06, h, cs), x, y + h / 2, z);
  P.addCupola(bucket, cylY(r * 0.92, r * 0.92, 0.04, cs), x, y + h + 0.02, z);
  // split-hatch lid seam + hinge blocks
  P.add(darkB, box(r * 1.7, 0.015, 0.03), x, y + h + 0.045, z);
  P.addCupola(bucket, box(0.07, 0.045, 0.1), x + r * 0.85, y + h + 0.02, z);
  P.addCupola(bucket, box(0.07, 0.045, 0.1), x - r * 0.85, y + h + 0.02, z);
  if (P.q) {
    for (let k = 0; k < periscopes; k++) {
      const a = (k / periscopes) * Math.PI * 2;
      P.add(darkB, box(0.07, 0.05, 0.05),
        x + Math.sin(a) * r * 0.8, y + h + 0.03, z + Math.cos(a) * r * 0.8, 0, a, 0);
      P.add(glassB, box(0.05, 0.026, 0.052),
        x + Math.sin(a) * r * 0.8, y + h + 0.035, z + Math.cos(a) * r * 0.8, 0, a, 0);
    }
  }
}

// Headlight: armored drum + glass lens face (lens offset baked pre-rotation).
function headlight(
  builder: object,
  x: number,
  y: number,
  z: number,
  rx = 0,
  r = 0.055,
  nightLight = true,
): void {
  const P = requireGeometryAddPort(builder);
  P.add('hullDetail', cylZ(r, r * 1.35, 12), x, y, z, rx, 0, 0);
  const lens = cylZ(r * 0.8, 0.02, 12);
  if (nightLight) markVehicleNightLens(lens, 'headlight');
  P.add('hullGlass', xform(lens, 0, 0, r * 0.72), x, y, z, rx, 0, 0);
  P.add('hullDark', xform(box(0.02, r * 2.3, 0.02), 0, 0, r * 0.5), x, y, z, rx, 0, 0); // brush guard rib
}

/** A small fitting the builder's port seats on its stock (P.snapGroup, fittingSnap.ts) when it has one. */
function seated(builder: object, label: string, build: () => void): void {
  const port = builder as { snapGroup?: (label: string, build: () => void) => void };
  if (typeof port.snapGroup === 'function') port.snapGroup(label, build);
  else build();
}

// Lifting eye: small torus stood on a foot plate, seated on the plate it is welded to.
function liftEye(
  builder: object,
  bucket: string,
  x: number,
  y: number,
  z: number,
  ry = 0,
): void {
  const P = requireGeometryAddPort(builder);
  seated(builder, 'lift-eye', () => {
    P.add(bucket, xform(torus(0.045, 0.016, 12), 0, 0.04, 0, Math.PI / 2, 0, 0), x, y, z, 0, ry, 0);
    P.add(bucket, box(0.09, 0.03, 0.06), x, y - 0.01, z, 0, ry, 0);
  });
}

// Fixed periscope block with glass slit (driver / roof optics).
function periscope(
  builder: object,
  bucket: string,
  x: number,
  y: number,
  z: number,
  ry = 0,
): void {
  const P = requireModuleVisualBuilderPort(builder);
  seated(builder, 'periscope', () => {
    P.addModuleVisual('optics', bucket, box(0.14, 0.07, 0.1), x, y, z, 0, ry, 0);
    const glassB = bucket.startsWith('turret') ? 'turretGlass' : 'hullGlass';
    P.addModuleVisual('optics', glassB, box(0.11, 0.028, 0.102), x, y + 0.012, z, 0, ry, 0);
  });
}

function pintleMG(builder: object, x: number, y: number, z: number, big = true): void {
  const P = requireGeometryAddPort(builder);
  // The generic profile builder's roof gun (profiles/kit.ts addTurretAccessories,
  // reached only by a profile with no authored builder that sets `mg`; no
  // shipping profile does today) is the fleet's one Browning-family
  // construction (machineGunGeometry.ts, 2026-10-05): bearing -> spindle ->
  // fork -> trunnion, pressed receiver, feed cover, grips, jacket and muzzle
  // device, and (heavy) the can and belt, all in the turret's gunmetal bucket.
  const parts = {
    add(_slot: string, geometry: THREE.BufferGeometry, gx = 0, gy = 0, gz = 0, rx = 0, ry = 0, rz = 0) {
      P.add('turretDark', xform(geometry, gx, gy, gz, rx, ry, rz), x, y, z);
    },
  };
  const layout = createPintleLayout({ cls: big ? 'heavy' : 'mag', scale: big ? 1 : 0.96, ammo: big }, parts);
  addPintleMount(layout);
  addPintleReceiver(layout);
  addPintleBarrel(layout);
  addPintleAmmo(layout);
}

function smokeCluster(
  builder: object,
  x: number,
  y: number,
  z: number,
  n: number,
  yaw: number,
  arc = 0.5,
): void {
  const P = requireGeometryAddPort(builder);
  for (let k = 0; k < n; k++) {
    const f = k - (n - 1) / 2;
    const a = yaw + f * (arc / n);
    const dx = Math.cos(yaw) * f * 0.095, dz = -Math.sin(yaw) * f * 0.095;
    P.add('turretDetail', markSmokeTube(cylZ(0.038, 0.24, 8)), x + dx, y, z + dz, -0.5, a, 0);
  }
}

function towCable(builder: object, pts: readonly Point3[], r = 0.022): void {
  const P = requireGeometryAddPort(builder);
  const curve = new THREE.CatmullRomCurve3(
    pts.map((p) => new THREE.Vector3(p[0] ?? 0, p[1] ?? 0, p[2] ?? 0)),
    false,
    'centripetal',
  );
  P.add('hullDark', new THREE.TubeGeometry(curve, P.q ? 20 : 10, r, 6, false));
}

function fenders(
  builder: object,
  xInner: number,
  xOuter: number,
  y: number,
  z0: number,
  z1: number,
  th = 0.035,
): void {
  const P = requireGeometryAddPort(builder);
  const w = xOuter - xInner, xm = (xInner + xOuter) / 2;
  P.add('hull', box(w, th, z1 - z0), xm, y, (z0 + z1) / 2);
  P.add('hull', box(w, th, z1 - z0), -xm, y, (z0 + z1) / 2);
}

/**
 * Shapeable open rack floor shared by bespoke bustle frames.  Width runs on
 * local X, depth on local Z, and the grid is centered on local Y=0 so an
 * authored basket can replace a former slab without moving its seat.  The
 * merged geometry keeps one material bucket/draw submission while retaining
 * real air between welded members.
 */
function openRackGrid(
  width: number,
  depth: number,
  rod = 0.022,
  crossMembers = Math.max(3, Math.min(8, Math.round(depth / 0.12) + 1)),
  stringers = Math.max(3, Math.min(10, Math.round(width / 0.22) + 1)),
): THREE.BufferGeometry {
  if (![width, depth, rod, crossMembers, stringers].every(Number.isFinite) ||
      width <= 0 || depth <= 0 || rod <= 0 || crossMembers < 2 || stringers < 2) {
    throw new RangeError('openRackGrid expects positive dimensions and at least two members per axis');
  }
  const member = Math.min(rod, width * 0.18, depth * 0.18);
  const parts: THREE.BufferGeometry[] = [];
  for (let index = 0; index < Math.round(crossMembers); index++) {
    const z = -depth / 2 + member / 2 + index * ((depth - member) / (Math.round(crossMembers) - 1));
    parts.push(xform(box(width, member, member), 0, 0, z));
  }
  for (let index = 0; index < Math.round(stringers); index++) {
    const x = -width / 2 + member / 2 + index * ((width - member) / (Math.round(stringers) - 1));
    parts.push(xform(box(member, member, depth), x, 0, 0));
  }
  const geometry = mergeAll(parts);
  geometry.userData.designFamily = 'cot-open-rack-grid-v1';
  geometry.userData.openLattice = true;
  geometry.userData.solidProxyPanels = 0;
  geometry.userData.floorCrossMembers = Math.round(crossMembers);
  geometry.userData.floorStringers = Math.round(stringers);
  geometry.userData.rackEnvelope = { widthM: width, depthM: depth, thicknessM: member };
  return geometry;
}

// 2026-10-05 (tank-accessories lane): the profiles' soft stowage in the sewn grammar of the newest equipment
// (accessoryPrimitives.ts): a folded canvas bundle, a duffel or a field ruck built as a fabric loft inside the
// authored w x h x d envelope, seated on the envelope's base, its webbing straps cinching the fabric. Random draws
// and the authored seats are unchanged.
const STOWAGE_PROFILES = ['folded-canvas', 'duffel', 'field-ruck'] as const;

function stowageFabricSpec(style: number, width: number, height: number, depth: number, seg = 10): FabricSpec {
  const len = Math.max(width, depth), cross = Math.min(width, depth);
  const shape = style === 0
    ? { exponent: 6, endScale: 0.86, endLength: 0.08, flatten: 0.5, wrinkle: 0.03, cinch: [-len * 0.28, len * 0.28], cinchDepth: 0.07 }
    : style === 1
      ? { exponent: 2.6, endScale: 0.6, endLength: 0.14, flatten: 0.3, wrinkle: 0.05, cinch: [-len * 0.28, len * 0.28] }
      : { exponent: 3.6, endScale: 0.72, endLength: 0.14, flatten: 0.38, wrinkle: 0.04, cinch: [-len * 0.18, len * 0.22], cinchDepth: 0.06 };
  // a fabric section stands (2 + wrinkle - 0.82 flatten) half-heights tall on its pressed base; fill the authored height
  const crossFill = style === 2 ? cross - 2 * stowagePocketHalf(cross) * 0.9 : cross;
  return { len, hw: crossFill / 2 / (1 + shape.wrinkle), hh: height / (2 + shape.wrinkle - 0.82 * shape.flatten),
    seg, stations: 5, seed: 11 + style * 7, ...shape };
}

function stowagePocketHalf(cross: number): number { return Math.min(0.05, cross * 0.11); }

/** Orient a +Z fabric part to the envelope's long axis and lift it so the bag's base sits on the envelope's floor. */
function seatStowagePart(geometry: THREE.BufferGeometry, alongX: boolean, lift: number): THREE.BufferGeometry {
  if (alongX) place(geometry, 0, 0, 0, 0, Math.PI / 2, 0);
  geometry.translate(0, lift, 0);
  return geometry;
}

/**
 * Soft goods never take the hull's camouflage projection (2026-10-07, tank-accessories round 4; wave 217 on the
 * T-72B3M: "the bedrolls wear the hull's camo decal"): a pack, bedroll or tarp authored into a camouflaged bucket
 * rides the owner's canvas bucket instead (FSP-06 cloth role); every other bucket is kept as authored.
 */
function softGoodsBucket(bucket: string): string {
  if (!CAMO_BUCKETS.has(bucket)) return bucket;
  return bucket.startsWith('turret') ? 'turretCloth' : bucket.startsWith('gun') ? 'gunMountCloth' : 'hullCloth';
}
function stowage(
  builder: object,
  authoredBucket: string,
  rngSource: RuntimeValue,
  spots: readonly StowageSpot[],
): void {
  const P = requireEquipmentBuilderPort(builder);
  const rng = requireRng(rngSource);
  const bucket = softGoodsBucket(authoredBucket);
  // Shared soft-kit vocabulary. Seeded shape selection keeps fleet-wide
  // variation deterministic while preserving each authored cargo envelope.
  const dark = bucket.startsWith('turret') ? 'turretDark' : 'hullDark';
  for (const [x, y, z, w, h, d] of spots) {
    const yaw = (rng() - 0.5) * 0.12;
    const style = Math.min(2, Math.floor(rng() * 3));
    // 2026-10-07 (round 3): fourteen sides at full geometry quality (ten read as facets up close); the low tier keeps ten
    const spec = stowageFabricSpec(style, w, h, d, P.q === false ? 10 : 14);
    const alongX = w >= d;
    const body = fabricBody(spec);
    body.computeBoundingBox();
    const lift = -h / 2 - body.boundingBox!.min.y;
    const top = lift + body.boundingBox!.max.y;
    seatStowagePart(body, alongX, lift);
    body.userData.designFamily = 'cot-soft-stowage-v3';
    body.userData.fabricProfile = STOWAGE_PROFILES[style];
    P.addEquipment(bucket, body, x, y, z, 0, yaw, 0);
    for (const station of spec.cinch ?? []) {
      const strap = seatStowagePart(fabricStrap(spec, station), alongX, lift);
      strap.userData.designFamily = 'cot-webbing-strap-v3';
      P.addEquipment(dark, strap, x, y, z, 0, yaw, 0);
    }
    if (style === 2) {
      // the ruck's lid: a thin pad over its top end; and two side pockets half sunk into its flanks
      const flap: FabricSpec = { len: spec.hw * 1.8, hw: spec.len * 0.16, hh: h * 0.07, exponent: 3, endScale: 0.8,
        endLength: 0.1, flatten: 0.6, wrinkle: 0.03, seg: 8, stations: 4, seed: spec.seed! + 3 };
      const flapGeometry = place(fabricBody(flap), 0, top - 0.02, spec.len * 0.3, 0, Math.PI / 2, 0);
      P.addEquipment(bucket, seatStowagePart(flapGeometry, alongX, 0), x, y, z, 0, yaw, 0);
      const pocketHalf = stowagePocketHalf(Math.min(w, d));
      for (const side of [-1, 1]) {
        const pocket: FabricSpec = { len: spec.len * 0.36, hw: pocketHalf, hh: h * 0.24, exponent: 3.4,
          endScale: 0.7, endLength: 0.2, flatten: 0.3, wrinkle: 0.03, seg: 6, stations: 3, seed: spec.seed! + 7 + side };
        const pocketGeometry = place(fabricBody(pocket), side * (spec.hw + pocketHalf * 0.25), -h * 0.12, -spec.len * 0.02);
        P.addEquipment(bucket, seatStowagePart(pocketGeometry, alongX, 0), x, y, z, 0, yaw, 0);
      }
    } else if (style === 1) {
      // the duffel's carry handle: a flattened webbing loop on top
      const span = spec.len * 0.3, foot = top - 0.012;
      const handle = sweptTube([[0, foot, -span / 2], [0, foot + 0.022, -span * 0.3],
        [0, foot + 0.022, span * 0.3], [0, foot, span / 2]], 0.006, 4, 6);
      P.addEquipment(dark, seatStowagePart(handle, alongX, 0), x, y, z, 0, yaw, 0);
    }
  }
}

// ---- procedural prop kit (stowage clutter at canonical locations) ----------
function addEquipmentLocal(
  P: EquipmentBuilderPort,
  bucket: string,
  geometry: THREE.BufferGeometry,
  x: number,
  y: number,
  z: number,
  yaw: number,
  localX: number,
  localY: number,
  localZ: number,
  rx = 0,
  ry = 0,
  rz = 0,
): void {
  const cos = Math.cos(yaw);
  const sin = Math.sin(yaw);
  P.addEquipment(bucket, geometry,
    x + localX * cos + localZ * sin,
    y + localY,
    z - localX * sin + localZ * cos,
    rx, yaw + ry, rz);
}

function jerryCan(
  builder: object, bucket: string, x: number, y: number, z: number, yaw = 0,
): void {
  const P = requireEquipmentBuilderPort(builder);
  const dark = bucket.startsWith('turret') ? 'turretDark' : 'hullDark';
  // Fuel cans are issued and restrained as a close pair. Keep that invariant
  // in the lowest-level prop primitive so older hand-authored placements and
  // newer fitting/decor manifests cannot silently reintroduce a lone can.
  // 2026-10-05: the fleet's one pressed 20 L can (accessoryKits.ts jerrycanParts: filleted body, the
  // stamped X on the outer broad face, the three-grip handle comb, the spout) on two cradle rails; the
  // same seats and footprint, inside the old shoulder line.
  // 2026-10-07 (round 3): the low geometry tier takes the shared can's coarse level (body and handle block)
  for (const [pairIndex, localX] of [-0.095, 0.095].entries()) {
    const can = jerrycanParts(1, [localX < 0 ? -1 : 1], P.q !== false);
    can.body.userData.designFamily = 'cot-field-jerry-can-v3';
    can.body.userData.stampedRibs = 4;
    can.body.userData.bridgeHandles = 3;
    can.body.userData.threadedSpout = true;
    can.body.userData.paired = true;
    can.body.userData.pairSize = 2;
    can.body.userData.pairIndex = pairIndex;
    for (const part of [can.body, ...can.stamps, can.spine, ...can.grips]) {
      // 2026-10-10 (fleet-weapons lane, round 3: "ammo cans and jerrycans in olive drab or green-grey, not mint, cream
      // or khaki"): issue stowage takes the army's drab on rendered builds (mergeBucket), never the scheme's tint
      part.userData.issueDrab = true;
      addEquipmentLocal(P, bucket, part, x, y - 0.24, z, yaw, localX, 0, 0);
    }
    if (can.spout) addEquipmentLocal(P, dark, can.spout, x, y - 0.24, z, yaw, localX, 0, 0); // spout and cap
    for (const rail of [-0.105, 0.105]) {
      addEquipmentLocal(P, dark, block(0.19, 0.022, 0.045), x, y - 0.231, z, yaw, localX, 0, rail); // cradle rails
    }
  }
}
function tarpRoll(
  builder: object, authoredBucket: string, x: number, y: number, z: number,
  len: number, r = 0.1, alongX = true, seg = 10,
): void {
  const P = requireEquipmentBuilderPort(builder);
  const bucket = softGoodsBucket(authoredBucket);
  // 2026-10-05: a firm rolled tarp loft (round sections, flat rolled ends) cinched by
  // two webbing straps, the rolled spiral showing at each end; same axis and envelope.
  // 2026-10-07 (tank-accessories round 3: "rolls with eight visible facets"): at full geometry quality a roll draws
  // at least eighteen sides and its rolled ends wind as a spiral; the low tier keeps its authored count and layers.
  const full = P.q !== false;
  const spec: FabricSpec = { len, hw: r, hh: r, exponent: 2.1, endScale: 0.92, endLength: 0.04, flatten: 0,
    wrinkle: 0.03, seg: full ? Math.max(18, seg) : Math.max(8, seg), stations: 4, cinch: [-len * 0.3, len * 0.3],
    cinchDepth: 0.1, seed: 71 };
  const orient = (geometry: THREE.BufferGeometry): THREE.BufferGeometry => (alongX ? place(geometry, 0, 0, 0, 0, Math.PI / 2, 0) : geometry);
  const roll = orient(fabricBody(spec));
  roll.userData.designFamily = 'cot-rolled-fabric-v3';
  roll.userData.endSeams = 2;
  roll.userData.cinchStraps = 2;
  P.addEquipment(bucket, roll, x, y, z);
  const dark = bucket.startsWith('turret') ? 'turretDark' : 'hullDark';
  for (const station of spec.cinch ?? []) P.addEquipment(dark, orient(fabricStrap(spec, station)), x, y, z); // straps
  if (full) {
    for (const end of [-1, 1] as const) P.addEquipment(dark, orient(rolledEndSpiral(r * 0.92, end * len / 2, end, 20)), x, y, z);
  } else {
    for (const layer of rolledEndLayers(r, len)) P.addEquipment(dark, orient(layer), x, y, z);  // rolled layers at the ends
  }
}
function ammoCan(
  builder: object, bucket: string, x: number, y: number, z: number, yaw = 0,
): void {
  const P = requireEquipmentBuilderPort(builder);
  const dark = bucket.startsWith('turret') ? 'turretDark' : 'hullDark';
  // 2026-10-05: a pressed can (filleted corners), gasketed lid, over-centre latches,
  // hinge barrels, folding handle and pressed side ribs; same seat and footprint.
  const body = moldedBox(0.14, 0.20, 0.30, 0.012, 1, 0.007);
  body.userData.designFamily = 'cot-ammo-can-v3';
  body.userData.latches = 2;
  body.userData.hinges = 2;
  body.userData.carryHandle = true;
  body.userData.issueDrab = true;
  P.addEquipment(bucket, body, x, y, z, 0, yaw, 0);
  // The lid stays a plain box: equipment damage folds marked lids by a BoxGeometry's vertex layout (equipmentDamage.ts).
  const lid = markEquipmentLid(box(0.155, 0.028, 0.315));
  lid.userData.issueDrab = true;
  P.addEquipment(bucket, lid, x, y + 0.11, z, 0, yaw, 0); // gasketed lid
  // 2026-10-07 (round 3: the critics read flush latches and hinges as molded-on texture): the over-centre levers stand
  // two centimetres off their base plates with keepers on the lid, and the hinge barrels ride on leaves; the low
  // geometry tier keeps its lighter latch blocks and barrels
  if (P.q === false) {
    for (const side of [-1, 1]) {
      addEquipmentLocal(P, dark, block(0.024, 0.072, 0.02), x, y, z, yaw, side * 0.045, 0.035, 0.158); // latches
      addEquipmentLocal(P, dark, roundBar([-0.02, 0, 0], [0.02, 0, 0], 0.012, 6), x, y, z, yaw,
        side * 0.045, 0.08, -0.158);                                                                  // hinge barrels
      addEquipmentLocal(P, bucket, block(0.01, 0.15, 0.22), x, y, z, yaw, side * 0.072, -0.005, 0); // pressed side ribs
    }
  } else for (const side of [-1, 1]) {
    addEquipmentLocal(P, dark, block(0.034, 0.05, 0.006), x, y, z, yaw, side * 0.045, 0.03, 0.153);    // latch plates
    addEquipmentLocal(P, dark, moldedBox(0.024, 0.07, 0.016, 0.005, 0, 0.004), x, y, z, yaw,
      side * 0.045, 0.04, 0.165);                                                                      // latch levers
    addEquipmentLocal(P, dark, block(0.03, 0.02, 0.014), x, y, z, yaw, side * 0.045, 0.112, 0.163);    // lid keepers
    addEquipmentLocal(P, dark, roundBar([-0.024, 0, 0], [0.024, 0, 0], 0.014, 8), x, y, z, yaw,
      side * 0.045, 0.098, -0.166);                                                                    // hinge barrels
    addEquipmentLocal(P, dark, block(0.042, 0.04, 0.005), x, y, z, yaw, side * 0.045, 0.072, -0.153); // hinge leaves
    addEquipmentLocal(P, bucket, block(0.012, 0.15, 0.22), x, y, z, yaw, side * 0.073, -0.005, 0); // pressed side ribs
  }
  // 2026-10-19 (owner float sweep): the handle's feet stood 24 mm over the lid (offset 0.03); they now sit 3 mm into it
  addEquipmentLocal(P, dark, sweptTube([[0, 0.125, -0.045], [0, 0.15, -0.03], [0, 0.15, 0.03], [0, 0.125, 0.045]], 0.007, 4, 6),
    x, y, z, yaw, 0, 0.003, 0);                                                                      // folding carry handle
}
function shovelTool(builder: object, x: number, y: number, z: number, len = 0.95): void {
  const P = requireGeometryAddPort(builder);
  // 2026-10-05: a round ash shaft ending in its D-grip and a dished, pointed blade; the same run and seat.
  const grip = 0.075, gripEnd = -len / 2 + 0.02;
  P.add('hullWood', roundBar([0, 0, gripEnd + grip], [0, 0, len / 2], 0.016, P.q ? 6 : 4), x, y, z);
  P.add('hullWood', sweptTube([[-0.012, 0, gripEnd + grip], [-0.045, 0, gripEnd + grip * 0.55], [-0.04, 0, gripEnd],
    [0.04, 0, gripEnd], [0.045, 0, gripEnd + grip * 0.55], [0.012, 0, gripEnd + grip]], 0.011, 4, 8), x, y, z);
  const blade = latheY([[0.0005, 0], [0.055, 0.02], [0.058, 0.14], [0.036, 0.2], [0.0005, 0.22]], P.q ? 8 : 5);
  blade.scale(1, 1, 0.14);
  P.add('hullDark', place(blade, 0, 0.004, len * 0.55 - 0.11, Math.PI / 2, 0, 0), x, y, z);
}
function spareTrackStrip(
  builder: object, bucket: string, x: number, y: number, z: number,
  links: number, rx = 0, ry = 0,
): void {
  const P = requireEquipmentBuilderPort(builder);
  // stack of individual link slabs so the strip reads segmented — worn track
  // steel (trackLink material), never flat blockout black (r5). Two continuous
  // rails and four welded feet create a visible load path into the host plate;
  // this prevents legacy strips from reading as independently floating links.
  const steel = bucket.startsWith('turret') ? 'turretTrack' : 'hullTrack';
  const detail = bucket.startsWith('turret') ? 'turretDetail' : 'hullDetail';
  const runDepth = (links - 1) * 0.165 + 0.15;
  // VEH-13 (2026-10-15): the strip is one registered rigid run; the seat pass (spareTrackSeatPass.ts) measures it on
  // the finished armour and re-seats or drops it there.
  const run = spareTrackRunTag({ site: 'strip', source: 'strip', rotation: [rx, ry, 0] });
  const tagged = (geometry: THREE.BufferGeometry): THREE.BufferGeometry => {
    geometry.userData.spareTrackRun = run;
    return geometry;
  };
  for (const localX of [-0.16, 0.16]) {
    P.addEquipment(detail, tagged(xform(box(0.03, 0.018, runDepth), localX, -0.0315, 0)),
      x, y, z, rx, ry, 0);
    for (const localZ of [-runDepth * 0.4, runDepth * 0.4]) {
      P.addEquipment(detail, tagged(xform(box(0.105, 0.019, 0.045), localX, -0.031, localZ)),
        x, y, z, rx, ry, 0);
    }
  }
  // VEH-13 (2026-10-15): each link is the fleet's one spare link (spareLinkGeometry.ts) over the old slab's envelope
  // (y -0.0225..0.05), not a slab and a bar
  for (let k = 0; k < links; k++) {
    const localZ = (k - (links - 1) / 2) * 0.165;
    P.addEquipment(steel, tagged(xform(spareLinkBlock(0.5, 0.0725, 0.156), 0, 0.01375, localZ)),
      x, y, z, rx, ry, 0);
  }
}

// Identity-defining ventilation must survive the low-geometry gameplay path.
// Keep the original grille spacing at full quality and retain an evenly
// distributed relief sample at low quality instead of collapsing to a flat
// dark rectangle. Results are shared because builders never mutate them.
const GRILLE_INDEX_CACHE = new Map<string, readonly number[]>();
function grilleIndices(
  highDetail: boolean | undefined, count: number, lowCount = 3,
): readonly number[] {
  if (!Number.isInteger(count) || count < 1 ||
      !Number.isInteger(lowCount) || lowCount < 1) {
    throw new RangeError('grilleIndices expects positive integer counts');
  }
  const visibleCount = highDetail ? count : Math.min(count, lowCount);
  const key = `${count}:${visibleCount}`;
  const cached = GRILLE_INDEX_CACHE.get(key);
  if (cached) return cached;
  const indices = visibleCount === 1
    ? [0]
    : Array.from({ length: visibleCount }, (_, index) =>
      Math.round(index * (count - 1) / (visibleCount - 1)));
  const frozen = Object.freeze(indices);
  GRILLE_INDEX_CACHE.set(key, frozen);
  return frozen;
}

function buildCanonicalPublic(builder: object, id: string): void {
  Reflect.apply(buildCanonical, undefined, [builder, id]);
}

// ---------------------------------------------------------------------------
// EXTENSION HOOK (HD modern roster): shared geometry/greeble kit for builder
// modules (modern1.ts etc.). Everything here is the same battle-tested code
// the core builders use — extension builders must NOT fork these.
// ---------------------------------------------------------------------------
export const KIT = {
  xform, box, cylX, cylY, cylZ, sph, torus, lathe, slab, frustum, polyTurret, polyLoft, polyMultiLoft,
  straightRidgeGunMask,
  boxUV, mergeAll, trackBandGeo, trackLoopPoints, trackShoeGeometry,
  simplifiedTrackShoeGeometry, trackHitboxHull,
  runningGearContactPatch, endRoadWheels, groundSeatBotY, seatedWheelY, trackWrapClearanceM, endpointWrapClearanceM,
  buildRunningGear: buildRunningGearPublic, discardRunningGear, buildGun,
  cupola, headlight, liftEye, periscope, pintleMG, smokeCluster, towCable,
  fenders, openRackGrid, stowage, jerryCan, tarpRoll, ammoCan, shovelTool, spareTrackStrip,
  grilleIndices,
  // Donor dispatch for profiles that start from a canonical family builder
  // (profiles/kit.ts buildDonorVariant).
  buildCanonical: buildCanonicalPublic,
  D2R,
};

// ===========================================================================
// Per-tank builders
// ===========================================================================

// Round 46 (docs/CLEANUP-2026-09-22.md §4.2) removed the five shadowed core
// builders (m4a3e8, tiger1, t34_85, m1a2_legacy, t90am); their archived hulls
// and the profiles/ww2.ts pack left on 2026-09-25 with is2 and panther_g
// (owner: delete the archived WWII / casemate tanks that are not in
// production). The last one, leo2a7 (a donor row, never playable), left on
// 2026-10-01: every builder now arrives through a canonical pack or a profile.
const BUILDERS: TankBuilderRecord = {};
const CANONICAL_BUILDERS: TankBuilderRecord = { ...BUILDERS };

function collectCanonicalBuilderEntries(
  canonicalBuilderPacks: FactoryConfiguration['canonicalBuilderPacks'],
): Array<[string, TankBuilder]> {
  if (!Array.isArray(canonicalBuilderPacks)) {
    throw new TypeError('canonicalBuilderPacks must be an array');
  }
  const registered = new Set(Object.keys(BUILDERS));
  const canonicalEntries: Array<[string, TankBuilder]> = [];
  for (const entry of canonicalBuilderPacks) {
    if (!Array.isArray(entry) || entry.length !== 2 || !entry[1] || typeof entry[1] !== 'object') {
      throw new TypeError('Each canonical builder pack must be [name, builders]');
    }
    const [packName, builders] = entry;
    for (const [id, builder] of Object.entries(builders)) {
      if (typeof builder !== 'function') {
        throw new TypeError(`Builder ${packName}:${id} must be a function`);
      }
      if (registered.has(id)) throw new Error(`Duplicate canonical builder ${id} in ${packName}`);
      registered.add(id);
      canonicalEntries.push([id, builder]);
    }
  }
  return canonicalEntries;
}

function collectProfileBuilderEntries(
  profiledBuilders: FactoryConfiguration['profiledBuilders'],
): Array<[string, TankBuilder]> {
  if (profiledBuilders !== undefined
      && (profiledBuilders === null || typeof profiledBuilders !== 'object')) {
    throw new TypeError('profiledBuilders must be an object');
  }
  const profileEntries = profiledBuilders ? Object.entries(profiledBuilders) : [];
  for (const [id, builder] of profileEntries) {
    if (typeof builder !== 'function') throw new TypeError(`Profiled builder ${id} must be a function`);
  }
  return profileEntries;
}

function requireFactoryFittings(fittings: FactoryConfiguration['fittings']): void {
  for (const name of ['spareTrackLinks', 'antennaWhip', 'pintleMG'] as const) {
    if (typeof fittings?.[name] !== 'function') throw new TypeError(`Missing tank fitting ${name}`);
  }
}

function registerConfiguredBuilders(
  canonicalEntries: readonly [string, TankBuilder][],
  profileEntries: readonly [string, TankBuilder][],
): void {
  for (const [id, builder] of canonicalEntries) {
    BUILDERS[id] = builder;
    CANONICAL_BUILDERS[id] = builder;
  }
  for (const [id, builder] of profileEntries) {
    BUILDERS[id] = builder;
    PROFILED_BUILDER_IDS.add(id);
  }
}

/**
 * Configure the core once the fleet facade has evaluated every spec and
 * builder pack. Canonical packs must be disjoint; profiled builders are the
 * one explicit override layer because recovered vehicles intentionally
 * replace donor silhouettes while still calling the frozen donor builder.
 */
export function configureTankFactory({
  canonicalBuilderPacks,
  profiledBuilders,
  fittings,
}: FactoryConfiguration): void {
  if (factoryConfigured) throw new Error('Tank factory is already configured');
  const canonicalEntries = collectCanonicalBuilderEntries(canonicalBuilderPacks);
  const profileEntries = collectProfileBuilderEntries(profiledBuilders);
  requireFactoryFittings(fittings);
  registerConfiguredBuilders(canonicalEntries, profileEntries);
  factoryConfigured = true;
}

/**
 * Register one demand-loaded canonical builder pack. Profile builders are the
 * explicit final override layer, so a late canonical dependency may populate
 * CANONICAL_BUILDERS without replacing an already-registered profile. This
 * makes independent family imports deterministic regardless of network order.
 */
export function registerCanonicalBuilders(
  packName: string,
  builders: TankBuilderRecord,
): void {
  if (!factoryConfigured) throw new Error('Tank factory is not configured yet');
  if (!builders || typeof builders !== 'object') {
    throw new TypeError(`Canonical builder pack ${packName} must be an object`);
  }
  for (const [id, builder] of Object.entries(builders)) {
    if (typeof builder !== 'function') {
      throw new TypeError(`Builder ${packName}:${id} must be a function`);
    }
    const existing = CANONICAL_BUILDERS[id];
    if (existing && existing !== builder) {
      throw new Error(`Duplicate canonical builder ${id} in ${packName}`);
    }
    CANONICAL_BUILDERS[id] = builder;
    if (!PROFILED_BUILDER_IDS.has(id)) BUILDERS[id] = builder;
  }
}

/**
 * Register one demand-loaded profile family after the canonical factory has
 * been configured. Re-registering a family is intentionally idempotent: ES
 * module evaluation is cached, while this also makes retrying a resolved
 * loader harmless.
 */
export function registerProfiledBuilders(profiledBuilders: TankBuilderRecord): void {
  if (!factoryConfigured) throw new Error('Tank factory is not configured yet');
  if (!profiledBuilders || typeof profiledBuilders !== 'object') {
    throw new TypeError('profiledBuilders must be an object');
  }
  for (const [id, builder] of Object.entries(profiledBuilders)) {
    if (typeof builder !== 'function') throw new TypeError(`Profiled builder ${id} must be a function`);
    BUILDERS[id] = builder;
    PROFILED_BUILDER_IDS.add(id);
  }
}

function buildCanonical(P: TankBuilderPort, id: string): void {
  const builder = CANONICAL_BUILDERS[id];
  if (!builder) throw new Error(`No canonical procedural builder for ${id}`);
  Reflect.apply(builder, undefined, [P]);
}

// Recovered variants should fall back to the closest articulated family
// model, not the generic box placeholder, when their own build fails the
// quality gate. Follow visualBase/variantOf chains with cycle protection.
function resolveBuilder(specId: string, spec: FactoryTankSpec): TankBuilder | null {
  const seen = new Set<string>();
  let id = specId;
  let row = spec;
  while (id && !seen.has(id)) {
    seen.add(id);
    if (BUILDERS[id]) return BUILDERS[id];
    const next = row && (row.visualBase || row.variantOf);
    if (!next || next === id) break;
    id = next;
    row = TANK_SPECS[id];
  }
  return null;
}

// PLACEHOLDER TANKS: cheap generic stand-in for vehicles with no hand-built
// procedural model. Rough hull slab + turret box + gun tube sized off the
// spec so the silhouette is sane and the vehicle still reads as a tank.
function buildCommunityPlaceholder(P: TankBuilderPort): void {
  const d = P.spec.dims;
  const a = P.spec.armor;
  const hw = d.widthM / 2;
  const hl = d.hullLengthM / 2;
  const roofY = a.turretPivot[1];
  const trkTop = d.heightM * 0.34;
  // hull slab (floor -> roof) + sponsons over the tracks
  P.add('hull', box(hw * 1.3, roofY - 0.3, hl * 2), 0, 0.3 + (roofY - 0.3) / 2, 0);
  P.add('hull', box(hw * 2, roofY - trkTop, hl * 1.9), 0, trkTop + (roofY - trkTop) / 2, 0);
  // track pontoons
  for (const s of [-1, 1]) {
    P.add('hullRubber', box(hw * 0.55, trkTop, hl * 2), s * hw * 0.72, trkTop / 2 + 0.1, 0);
  }
  if (!P.spec.gun) return;
  // turret box + gun tube (in turret/gun frames)
  const tH = Math.max(0.5, d.heightM - roofY - 0.08);
  P.add('turret', box(hw * 1.1, tH, hw * 1.2), 0, tH / 2, 0);
  P.add('gun', cylZ(a.gunBarrel.radiusM, a.gunBarrel.lengthM, 12), 0, 0, a.gunBarrel.lengthM / 2);
  P.topY = tH + 0.1;
}

// Bucket -> [parent group key, material key]
const BUCKET_DEF: Record<string, BucketDefinition> = {
  hull: ['hullG', 'hull'], hullCupola: ['hullG', 'hull'], hullHatch: ['hullG', 'hull'],
  hullExternalArmor: ['hullG', 'hull'], hullEquipment: ['hullG', 'hull'],
  // Fleet paint standard (2026-09-11): bolt-on painted steel (decks, fenders,
  // bins, cases, fuel drums, sights housings) carries the vehicle camouflage
  // like the hull it is welded to. The former flat fitting tone read as bare
  // grey primer beside every camouflaged plate on the X studies. The buckets
  // keep their detail LOD, non-armor hit role and disposal ownership.
  hullDetail: ['hullG', 'hull'], hullDark: ['hullG', 'dark'],
  // VEH-13 (2026-10-15): a main gun fixed in the hull (the Strv 103 family's printed L74) draws into its own buckets,
  // same materials, armour role and LOD as `hull`/`hullDark` had: the spare-link seat solver and its receipt read it as
  // the gun (the Strv 103A's decor run had seated on its barrel's crown facet as if on armour).
  hullGun: ['hullG', 'hull'], hullGunDark: ['hullG', 'dark'],
  // Fixed painted hull fittings retain their detail LOD and non-armor role.
  hullPaintedDetail: ['hullG', 'hull'],
  // Fixed painted fender skins retain silhouette coverage, not detail LOD.
  hullFixedPaintedBodywork: ['hullG', 'hull'],
  // Open slat-armor bars and their stand-off frames are equipment, not
  // continuous body skin. Separate buckets preserve ordinary material,
  // disposal, LOD, attachment and track-clearance ownership while allowing
  // the body-continuity raster to retain their intentional exterior air.
  hullOpenLattice: ['hullG', 'hull'], hullOpenLatticeDark: ['hullG', 'dark'],
  hullRubber: ['hullG', 'rubber'], hullWood: ['hullG', 'wood'], hullCloth: ['hullG', 'canvasCloth'],
  hullGlass: ['hullG', 'glass'],
  // FSP-06 material roles (owner 2026-09-25): pale sand canvas for desert / IDF soft kit, and solid scheme
  // fitting paint for small painted steel accessories (jerry cans) that a projected camouflage tile would
  // splash at hull scale. Greeble-class like the other cloth buckets.
  hullCanvasPale: ['hullG', 'canvasPale'], hullFittingPaint: ['hullG', 'detail'],
  // Round 4 (2026-10-07): unditching logs in their own vertex-coloured wood (bark, sawn ends and rings in one draw).
  hullBark: ['hullG', 'bark'],
  turret: ['turretG', 'hull'], turretCupola: ['turretG', 'hull'], turretHatch: ['turretG', 'hull'],
  turretExternalArmor: ['turretG', 'hull'], turretEquipment: ['turretG', 'hull'],
  turretDetail: ['turretG', 'hull'], turretDark: ['turretG', 'dark'],
  // a gun's static cradle cast into the turret, in the gun mount's own steel (242: the Challenger 1's L11 collar)
  turretWeaponSteel: ['turretG', 'weaponSteel'],
  // Fixed painted turret fittings (stowage cases, carriers, basket floors)
  // keep their detail LOD and non-armor role while carrying camouflage.
  turretPaintedDetail: ['turretG', 'hull'],
  // Explicit fixed equipment surfaces may carry paint without becoming
  // structural armor. Never put detachable ERA or open cage bars here.
  turretPermanentMarkingSurface: ['turretG', 'detail'],
  // Slat cages and basket frames are painted steel on the real vehicles;
  // the flat detail tone read as bare grey primer on every X study.
  turretOpenLattice: ['turretG', 'hull'], turretOpenLatticeDark: ['turretG', 'dark'],
  turretCloth: ['turretG', 'canvasCloth'], turretGlass: ['turretG', 'glass'],
  turretCanvasPale: ['turretG', 'canvasPale'], turretFittingPaint: ['turretG', 'detail'], turretBark: ['turretG', 'bark'],
  // Fleet-weapons lane 2026-10-09: the gun's bare steel (muzzle devices, bore mouths, coax barrels, cradle hardware)
  // is weapon steel (weaponFinish.ts), not the flat hardware gunmetal.
  gun: ['recoilG', 'barrel'], gunDark: ['recoilG', 'weaponSteel'], gunMount: ['gunG', 'hull'],
  // a gun floodlight's drum and bracket in the mount's paint, as their own draw (gunFloodlight.ts seat.bucket): a mount that
  // is a measured source part keeps its own stock (the Type 96B's boot, type96GunOwnership.selftest.mjs)
  gunMountLamp: ['gunG', 'hull'],
  gunMountDark: ['gunG', 'weaponSteel'], gunMountCloth: ['gunG', 'canvasCloth'],
  // a pale canvas mantlet cover that turns with the gun (the M41 DK-1's)
  gunMountCanvasPale: ['gunG', 'canvasPale'],
  // the Leopard 2A7 DK's cover wrap on the recoiling tube (release 265)
  gunCanvasPale: ['recoilG', 'canvasPale'],
  // Continuous mantlet boots are silhouette skin, not distant-LOD stowage.
  gunMountCanvasSkin: ['gunG', 'canvasCloth'],
  gunMountGlass: ['gunG', 'glass'],
  // Opt-in independent twin-gun tubes. Only authored multi-muzzle profiles
  // use these buckets; the rest of the fleet retains the merged recoilG path.
  gunBarrel0: ['barrel0G', 'barrel'], gunBarrel0Dark: ['barrel0G', 'weaponSteel'],
  gunBarrel1: ['barrel1G', 'barrel'], gunBarrel1Dark: ['barrel1G', 'weaponSteel'],
  // spare track links (dark oily track steel, r6) + baked-shadow AO panels
  hullTrack: ['hullG', 'spareTrack'], turretTrack: ['turretG', 'spareTrack'],
  // VEH-13: every built spare-link run's links (the seat pass moves them here from hull/turretTrack), weathered steel
  hullTrackLinks: ['hullG', 'spareLink'], turretTrackLinks: ['turretG', 'spareLink'],
  hullShadow: ['hullG', 'shadow'],
  // Per-SIDE in-lane track trim (russia §B4 t72b3m_2022 round, opt-in — no other
  // caller): gear-fade strips / wrap chord fans / ramp joint fills are
  // running-gear dressing living INSIDE the track x-band. Merged into the
  // center-spanning hullDark bucket they defeat track-clip-audit's designed
  // lane-local skip (reach computed on the merged AABB reads 0); split
  // per side, each merged mesh keeps an honest one-sided AABB and the
  // audit classifies it as the in-lane gear it is. Same material slot and
  // LOD path as hullDark — renders byte-identical. The /track/i name also
  // carries the §B4 trackBucket tag (hand-rolled audit mode + §B5 skip).
  hullTrackTrimL: ['hullG', 'dark'], hullTrackTrimR: ['hullG', 'dark'],
  // Per-SIDE in-lane detail fittings (russia §B4 pt91m/t90m round, opt-in —
  // no other caller): ruGlacisKit's tow-eye tori seat INSIDE the track
  // x-band on some bows (eyeSplit callers); merged into the center-spanning
  // hullDetail bucket they defeat the same lane-local skip as the trim
  // class above. Same material slot + LOD path as hullDetail — renders
  // byte-identical; /track/i name carries the §B4 trackBucket tag.
  hullTrackDetailL: ['hullG', 'hull'], hullTrackDetailR: ['hullG', 'hull'],
  // Wheel-bay recess/backing geometry belongs to the suspension assembly,
  // not the hull skin.  A dedicated bucket lets strict swept-track lint
  // exclude it by authored ownership instead of the old positional
  // "lane-local" heuristic that also hid real guard/mudflap intrusions.
  hullRunningGearDark: ['hullG', 'dark'],
  // Painted wheel faces, rims and hub caps are suspension-owned just like
  // the dark wheel-bay recesses above.  Keep a material-correct detail
  // bucket so strict swept-track lint does not misclassify concentric wheel
  // furniture as armor penetrating its own shoe course.
  // 2026-09-12 fleet wheel standard: the pressed dish is scheme-painted like
  // every authored wheel face layer (real crews paint the wheels with the
  // hull); the flat detail tone read as an all-rubber wheel on every study.
  hullRunningGearDetail: ['hullG', 'wheels'],
  // Track-owned rails/grousers that are part of the native running-gear
  // assembly but need the oily spare-track material.  Keeping this separate
  // from `hullTrack` prevents strict containment lint from mistaking the
  // track's own inboard guide strip for hull armor inside the shoe sweep.
  hullRunningGearTrack: ['hullG', 'spareTrack'],
  // Source-authored skirt/strake/guard solids that enclose a native track
  // lane. They remain camouflaged hull geometry, but the track tag prevents
  // §B4 from reporting the enclosure intersecting the belt it is built over.
  hullTrackGuardL: ['hullG', 'hull'], hullTrackGuardR: ['hullG', 'hull'],
};
const CAMO_BUCKETS = new Set([
  'hullDetail', 'turretDetail', 'hullTrackDetailL', 'hullTrackDetailR',
  'hullPaintedDetail', 'turretPaintedDetail',
  'hullOpenLattice', 'turretOpenLattice',
  'hullFixedPaintedBodywork',
  'hull', 'hullCupola', 'hullHatch', 'hullExternalArmor', 'hullEquipment', 'hullGun',
  'hullTrackGuardL', 'hullTrackGuardR',
  'turret', 'turretCupola', 'turretHatch', 'turretExternalArmor',
  'turretEquipment', 'gun', 'gunMount', 'gunMountLamp',
  // The opt-in independent twin-gun tubes take the same camouflaged barrel paint as `gun`, so they need its projection
  // and its vertex-colour bake (2026-10-10: without them the BMPT's twin 30 mm tubes rendered black).
  'gunBarrel0', 'gunBarrel1',
]);
/** Round 4 (2026-10-07): the matte fitting-paint bucket a smoke discharger tube in a paint-only camo bucket rides. */
const SMOKE_TUBE_PAINT_BUCKET: Readonly<Record<string, string>> = Object.freeze({
  hullDetail: 'hullFittingPaint', hullPaintedDetail: 'hullFittingPaint',
  turretDetail: 'turretFittingPaint', turretPaintedDetail: 'turretFittingPaint',
});
/** FSP-06 (tools/material-roles-audit.mjs): the material key a bucket merges into, or null for an unknown bucket.
 * `hull`/`barrel` carry the camouflage map; `wheels`/`detail`/`canvasCloth` are scheme-tinted solids; the rest are
 * fixed non-camouflage finishes. Read-only view of BUCKET_DEF for diagnostics. */
export function bucketMaterialKey(bucket: string): TankMaterialKey | null {
  return BUCKET_DEF[bucket]?.[1] ?? null;
}
// Buckets that survive past LOD1 — everything else is greeble-class and
// disappears at range behind the silhouette shells.
const LOD0_KEEP = new Set([
  'hull', 'hullCupola', 'hullTrackGuardL', 'hullTrackGuardR', 'hullGun',
  'hullFixedPaintedBodywork',
  'turret', 'turretCupola', 'gun', 'gunDark', 'gunMount', 'gunMountLamp', 'hullRubber',
  'gunMountCanvasSkin',
]);

// Baked per-vertex weathering for camo surfaces: vertical dust gradient (heavy
// at skirt bottoms / running gear height), downward-face AO, and a subtle
// positional tone jitter so large plates don't read as one flat color.
// bakeDirt-lane ref-equalization round (materials-albedo-floor packet §3/§7):
// the recovered references paint the SAME shared camo canvas through
// modelLoader.refineCommunityGeometry — d = min(0.8, t^1.7*1.05), dust tint
// (0.70, 0.62, 0.50), NO up-face term — so every proc-vs-ref census delta is
// carried by the BAKE deltas, not the palette. Two dispositions, measured on
// the official critic pairs (round record in the packet):
//  - HEM/DUST equalization (cap 0.85->0.8, *1.12->*1.05, tint -> ref) ships
//    GLOBAL: held windows m47 A1 66.6/70.5, N1 r/g 1.005, t84 letterbox
//    67.8, leo2a4_v hull-side 71.4 all inside +-1.5L, graduate spot meds
//    inside the 1.5L bar. It carries the t84 2b pale-reach and the leo2a4_v
//    1c BASE-class hem share (G 0.66 -> 0.696 at ground).
//  - UP-FACE deck equalization (drop the *0.84) is OPT-IN per spec
//    (visual.bakeDirtDeckEq): global removal moved graduate TOP-view medians
//    +3.3..+6.8L (m1a1/isu152/merkava3d — the textured-ref graduates
//    OVERSHOOT their refs, which never took the proc deck penalty ONLY
//    shared-canvas refs did). Knob-on closes the m47 B3 top census
//    2189 -> 1561 vs ref 1160 with A1/N1 held exact — consumers (m46 R1
//    re-baseline, m47 top view, leo2a4_v) flip it in their own lanes with
//    re-cert bundled.
// Down-face AO 0.28 (ref 0.26) and jitter 0.09 (ref 0.08) intentionally
// kept — cited by no window.
function bakeDirt(
  geo: THREE.BufferGeometry,
  yOffset: number,
  strength = 1,
  deckEq = false,
): THREE.BufferGeometry {
  const pos = geo.attributes.position, nor = geo.attributes.normal;
  const col = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const wy = pos.getY(i) + yOffset;
    let t = Math.min(1, Math.max(0, (1.45 - wy) / 1.45));
    const d = Math.min(0.8, Math.pow(t, 1.7) * 1.05 * strength);
    // tank_models r4 (T-14 "missing-texture cream band" / T-34/IS-2 "pastel
    // mint" majors): up-facing plates blow out under the overhead garage key
    // + sky IBL, splitting one paint job into two apparent albedos. Matte
    // tank paint + settled dust flatten the top-light response — bake a
    // gentle up-facing multiplier so decks/glacis stay in the same family
    // as the vertical plates under any key. deckEq (opt-in above) drops it
    // to ref-bake parity.
    const nyv = nor.getY(i);
    const ao = (1 - Math.max(0, -nyv) * 0.28) * (deckEq ? 1 : 1 - Math.max(0, nyv) * 0.16);
    const h = Math.sin(pos.getX(i) * 12.9898 + pos.getZ(i) * 78.233 + wy * 37.719) * 43758.5453;
    const n = ((h - Math.floor(h)) - 0.5) * 0.09;
    col[i * 3] = ((1 - d) + d * 0.7 + n) * ao;
    col[i * 3 + 1] = ((1 - d) + d * 0.62 + n) * ao;
    col[i * 3 + 2] = ((1 - d) + d * 0.5 + n) * ao;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return geo;
}

/**
 * Build the articulated visual for one tank.
 * @param {string} specId one of TANK_IDS
 * @param {object} engineCtx EngineCtx (§2.8)
 * @param {{camoSeed?: number, quality?: 'high'|'ai'|'low', staticPreview?: boolean,
 *   batchStatic?: boolean, battleDetailLod?: boolean}} [opts] — PERF r3:
 *   'ai' keeps full geometry detail but bakes the shared texture set at half
 *   resolution (materials.js QUALITY_SIZES); 'high' is hero-grade.
 * @returns {object} TankVisual (ARCHITECTURE §3.3.2)
 */
/**
 * Exact lowest dense rest-contact shell without sorting every sampled vertex.
 *
 * A detailed vehicle can contribute tens of thousands of running-gear
 * samples. The old full-array sort dominated multi-tank roster construction
 * even though the answer virtually always lives in the first few dozen
 * values. Keep the K smallest samples in a max heap, sort only that bounded
 * prefix, and expand K only when the exact 12-sample window is not yet
 * present. Once a window is found, every earlier candidate is already in the
 * prefix, so the result is byte-identical to a complete ascending sort.
 *
 * @param {number[]} ys root-local vertical samples
 * @returns {number|undefined} exact robust floor sample
 */
/**
 * Exact +Z-most intersection of a local-space Z ray with a BufferGeometry.
 * Muzzle seating needs one centerline hit, but THREE.Raycaster pays generic
 * Object3D, bounds, material-group, Vector3 and per-triangle machinery. Some
 * authored gun buckets contain enough detail for that generic path to cost a
 * visible cold-garage frame. This tight typed-array walk performs the same XY
 * barycentric triangle test without allocations or subtree traversal.
 */
/**
 * Open tubes have no triangle across the centerline for the cap test above.
 * Recover their terminal edge from the nearest vertex course outside the
 * physical caliber. The narrow Z window prevents unrelated gun/hull detail
 * from becoming a mouth support, while the caliber floor rejects center pins
 * and triangulation seams.
 */
/**
 * Deepest counterbore a visible muzzle may keep behind its tube edge. Deeper
 * center-spanning caps belong to inner bore tubes or sleeve floors, not to the
 * mouth the player sees.
 */
/**
 * Radial extent of one authored muzzle part in another object's local frame.
 * Legacy profiles already carry carefully sized bore rims; when their merged
 * barrel has no center-spanning end cap, that hidden rim remains the best
 * deterministic evidence for the terminal tube diameter.
 */
/**
 * Material-shape adapter for consumers that need production geometry but
 * never render the temporary tank. It deliberately supplies the same typed
 * palette, cloneable materials, neutral map handles, and semantic tags as
 * the rendered path without touching the shared Canvas2D/PBR texture cache.
 * Geometry receipts and static world-wreck bakes share this adapter; only the
 * former enables P.geometryReceipt and its additional metrology bookkeeping.
 */
function createNonRenderingTankMaterials(camoUvScale = CAMO_UV_REPEATS_PER_M): TankMaterials {
  const owned: Array<THREE.Material | THREE.Texture> = [];
  const make = (
    color: THREE.ColorRepresentation,
    extra: THREE.MeshStandardMaterialParameters = {},
  ): THREE.MeshStandardMaterial => {
    const material = new THREE.MeshStandardMaterial({
      color,
      roughness: 0.9,
      metalness: 0.05,
      vertexColors: true,
      ...extra,
    });
    owned.push(material);
    return material;
  };
  const trackTexL = new THREE.Texture();
  const trackTexR = new THREE.Texture();
  // A few first-party profiles clone the armor map for separately shaded
  // wheel furniture. Non-rendering modes do not need pixels, but they must
  // still provide the same material interface as the live material set.
  const neutralAlbedo = new THREE.Texture();
  trackTexL.offset.set(0, 0);
  trackTexR.offset.set(0, 0);
  owned.push(trackTexL, trackTexR, neutralAlbedo);
  const mats: TankMaterials = {
    hull: make(0x667055, { map: neutralAlbedo }),
    wheels: make(0x545b48),
    wheelsRecessed: make(0x34382f),
    rubber: make(0x1d201c),
    detail: make(0x4a5040),
    dark: make(0x20231f),
    shadow: make(0x181a17),
    trackLink: make(0x2d302b),
    spareTrack: make(0x292c27),
    spareLink: make(0x292c27),
    glass: make(0x243e49, { transparent: true, opacity: 0.7 }),
    barrel: make(0x555d49),
    canvasCloth: make(0x41452f),
    canvasPale: make(0x66604a),
    wood: make(0x5b4732),
    bark: make(0x4a3c2e),
    burnt: make(0x171713),
    trackL: make(0x2d302b),
    trackR: make(0x2d302b),
    trackTexL,
    trackTexR,
    trackLinkM: 0.165 * 4,
    decal: () => mats.detail,
    dispose: () => { for (const resource of owned) resource.dispose(); },
  };
  tagVehicleMaterial(mats.wheels, 'wheelPaint', 'wheel-paint-non-rendering');
  tagVehicleMaterial(mats.wheelsRecessed, 'wheelPaint', 'wheel-paint-recessed-non-rendering');
  // The running-gear finish audit reads the scheme stamp on both wheel paints (runningGearFinish.ts).
  stampSchemeFinish(mats.wheels);
  stampSchemeFinish(mats.wheelsRecessed);
  tagVehicleMaterial(mats.rubber, 'tireRubber', 'tire-rubber-non-rendering');
  tagVehicleMaterial(mats.trackLink, 'trackSteel', 'track-steel-non-rendering');
  tagVehicleMaterial(mats.spareTrack, 'trackSteel', 'spare-track-steel-non-rendering');
  for (const material of [mats.hull, mats.barrel]) {
    material.userData = {
      ...(material.userData || {}),
      camoProjection: 'vehicle-scale-box-uv',
      camoUvScale,
    };
  }
  return mats;
}

interface TankPresentationSetup {
  staticPreview: boolean;
  restScan: RestContactReceipt | null;
  gearCG: GearContactGeometry | null;
  drawnCG: ReturnType<typeof drawnBandContact>;
  assetPresentationAnchor: Readonly<PresentationAnchor>;
  presentationAnchor: Readonly<PresentationAnchor>;
  presentationTrackFloorYM: number | null;
}

function finitePresentationMetric(
  value: number | null | undefined,
  fallback: number | null,
): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function resolveTankPresentationSetup(
  specId: string,
  opts: TankFactoryOptions,
  geometryOnly: boolean,
  root: THREE.Group,
  gear: RunningGearUnit | null,
): TankPresentationSetup {
  const staticPreview = opts.staticPreview === true || geometryOnly;
  const restScan = staticPreview ? null : measureRestContact(root);
  const gearCG = gear?.contactGeom ?? null;
  // the track contact as the bands are drawn (round 8): the movement contact and the load-bearing midpoint the live
  // presentation seats on
  const drawnCG = gearCG ? drawnBandContact(root, gearCG.endRise?.dzM ?? 0.4) : null;
  const renderedAnchor = presentationAnchorFor(specId);
  const renderedAnchorX = finitePresentationMetric(renderedAnchor?.xM, 0) ?? 0;
  const renderedAnchorZ = finitePresentationMetric(renderedAnchor?.zM, null);
  const gearAnchorZ = finitePresentationMetric(drawnCG?.zCenterM ?? gearCG?.zCenterM, null);
  const scanAnchorZ = finitePresentationMetric(restScan?.zCenterM, 0) ?? 0;
  return {
    staticPreview,
    restScan,
    gearCG,
    drawnCG,
    assetPresentationAnchor: Object.freeze({
      xM: renderedAnchorX,
      zM: renderedAnchorZ ?? gearAnchorZ ?? scanAnchorZ,
    }),
    presentationAnchor: Object.freeze({
      xM: 0,
      zM: gearAnchorZ ?? scanAnchorZ,
    }),
    presentationTrackFloorYM: finitePresentationMetric(gearCG?.bottomYM, null),
  };
}

/** (Re)compose every ERA brick at its as-built placement (undoes stripEra). */
function seatEraBricks(
  eraPlacements: readonly EraPlacementRecord[],
  eraLocal: readonly THREE.InstancedMesh<THREE.BufferGeometry, THREE.Material>[],
  armor: FactoryTankSpec['armor'],
): void {
  for (const e of eraPlacements) {
    if (!e._mesh) continue;
    _q.setFromEuler(new THREE.Euler(e.rx, e.ry, e.rz, 'YXZ'));
    _v.set(
      e.x,
      e.turretLocal ? e.y - armor.turretPivot[1] : e.y,
      e.turretLocal ? e.z - armor.turretPivot[2] : e.z,
    );
    _s.set(e.sx ?? 1, e.sy ?? 1, e.sz ?? 1);
    _m.compose(_v, _q, _s);
    e._mesh.setMatrixAt(e._index, _m);
  }
  for (const im of eraLocal) im.instanceMatrix.needsUpdate = true;
}

/** Construction-only checkpoints: the completed visual is returned, never yielded. */
export function createTankSteps(
  specId: string,
  engineContext: RuntimeValue,
  opts: TankFactoryOptions = {},
): Generator<TankBuildStep, TankVisual, void> {
  return createTankOwnedSteps(specId, engineContext, opts, false);
}

export { robustFloorY } from './restPoseContact.ts';

/** Existing synchronous callers keep the historical decoration warning/null fallback. */
export function createTank(
  specId: string,
  engineContext: RuntimeValue,
  opts: TankFactoryOptions = {},
): TankVisual {
  const steps = createTankOwnedSteps(specId, engineContext, opts, true);
  let result = steps.next();
  while (!result.done) result = steps.next();
  return result.value;
}

function* prepareTankDecorationSteps(
  args: DecorationAttachmentArgs,
  legacyDecoration: boolean,
  planner?: DecorPlanner,
): Generator<TankBuildStep, void, void> {
  const root = args.root;
  let workMs = 0, yieldMs = 0, checkpointCount = 0;
  if (legacyDecoration) {
    const startedAt = performance.now();
    attachTankDecorations(args);
    root.userData.decorBuildMs = performance.now() - startedAt;
    root.userData.decorYieldMs = 0;
    root.userData.decorCheckpointCount = 0;
    return;
  }
  // stage 2b pass 1: a planner makes the plan (the decor worker) while the driver waits on it; this thread attaches it
  let given: { plan: DecorPlan | null } | null = null;
  if (planner && decorationWanted(args)) {
    const startedAt = performance.now();
    let waitMs = 0;
    try {
      const planned = planner(args);
      if (planned && typeof (planned as PromiseLike<unknown>).then === 'function') {
        let settled: { plan: DecorPlan | null } | null = null, failed = false;
        const wait = Promise.resolve(planned).then((plan) => { settled = { plan }; }, () => { failed = true; });
        workMs += performance.now() - startedAt;
        const waitedAt = performance.now();
        while (!settled && !failed) yield wait;
        waitMs = performance.now() - waitedAt;
        given = settled;
      } else {
        given = { plan: planned as DecorPlan | null };
        workMs += performance.now() - startedAt;
      }
    } catch {
      workMs += performance.now() - startedAt;
    }
    root.userData.decorPlanWaitMs = waitMs;
    root.userData.decorPlanned = !!given;
    if (given && !given.plan) {
      root.userData.decorBuildMs = workMs;
      root.userData.decorYieldMs = 0;
      root.userData.decorCheckpointCount = 0;
      return;
    }
  }
  const steps = given?.plan ? attachDecorationPlanSteps(args, given.plan) : attachTankDecorationsSteps(args);
  let complete = false;
  try {
    while (!complete) {
      const startedAt = performance.now();
      let result: ReturnType<typeof steps.next>;
      try { result = steps.next(); }
      finally { workMs += performance.now() - startedAt; }
      if (result.done) { complete = true; break; }
      const pausedAt = performance.now();
      try { yield; }
      finally { yieldMs += performance.now() - pausedAt; checkpointCount++; }
    }
  } finally {
    // IteratorClose owns unpublished decoration; the outer visual owns the
    // completed core and any decoration resources already transferred to it.
    if (!complete) steps.return(null);
    root.userData.decorBuildMs = workMs;
    root.userData.decorYieldMs = yieldMs;
    root.userData.decorCheckpointCount = checkpointCount;
  }
}

/** Battle/Garage default for the P21 static draw merge; `?staticmerge=off|translations`
 * selects a probe A/B on one build (the same-build pairs in the perf audit). */
function defaultStaticDrawMerge(): NonNullable<TankFactoryOptions['staticDrawMerge']> {
  const requested = typeof location !== 'undefined'
    ? new URLSearchParams(location.search).get('staticmerge') : null;
  return requested === 'off' || requested === 'translations' || requested === 'dual' ? requested : 'identity';
}

/**
 * What a core build owns until it hands its visual to the runtime (click-perf-244). The core yields at its stage
 * checkpoints, so a caller can abandon it there (the Garage pedestal drops a stale selection) or it can throw; either
 * way the factory's own material clones leave the cascade setup and the material set releases its shared textures. Its
 * geometry was never uploaded, and the collector takes it with the rest of the partial graph.
 */
interface TankCoreOwner {
  mats: TankMaterials | null;
  disposables: DisposableVehicleResource[];
  handedOff: boolean;
}

function* createTankOwnedSteps(
  specId: string,
  engineContext: RuntimeValue,
  opts: TankFactoryOptions,
  legacyDecoration: boolean,
): Generator<TankBuildStep, TankVisual, void> {
  const owner: TankCoreOwner = { mats: null, disposables: [], handedOff: false };
  try {
    return yield* buildTankCoreSteps(specId, engineContext, opts, legacyDecoration, owner);
  } finally {
    if (!owner.handedOff) {
      const engineCtx = normalizeTankEngineContext(engineContext);
      for (const resource of owner.disposables) {
        if (isVehicleMaterial(resource)) engineCtx?.releaseShadowMaterial?.(resource);
        resource.dispose();
      }
      owner.mats?.dispose?.();
    }
  }
}

/** A checkpoint between the core's stages: frame-budgeted callers (the Garage pedestal, the Gallery, the battle
 *  streamer) may yield here, createTank drains straight through. The wait is kept out of the core's stage timings. */
function* coreCheckpoint(yielded: { ms: number }): Generator<void, void, void> {
  const pausedAt = performance.now();
  yield;
  yielded.ms += performance.now() - pausedAt;
}

/** A runtime pass written in slices (the fitting snaps, the spare-track seats), each pause a core checkpoint. */
function* checkpointed<Result>(work: Iterator<void, Result, void>, yielded: { ms: number }): Generator<void, Result, void> {
  for (;;) {
    const result = work.next();
    if (result.done) return result.value;
    yield* coreCheckpoint(yielded);
  }
}

/** A profile's stepped body (tankBuildCooperation.ts withBuildSteps), a stage a slice. Its spare-track run serial is
 *  the build's own (spareTrackRunTag) and another build may number its runs at the checkpoint, so it is held across. */
function* stepProfileBuild(build: Iterator<unknown, void, void>, yielded: { ms: number }): Generator<void, void, void> {
  while (!build.next().done) {
    const serial = spareTrackRunSerial();
    yield* coreCheckpoint(yielded);
    restoreSpareTrackRunSerial(serial);
  }
}

function* buildTankCoreSteps(
  specId: string,
  engineContext: RuntimeValue,
  opts: TankFactoryOptions,
  legacyDecoration: boolean,
  owner: TankCoreOwner,
): Generator<TankBuildStep, TankVisual, void> {
  // The core's stages are stamped on a clock that leaves out its checkpoint waits (coreBuildTiming stays work time).
  const coreYield = { ms: 0 };
  const coreClock = (): number => performance.now() - coreYield.ms;
  const coreStartedAt = performance.now();
  if (!factoryConfigured) {
    throw new Error('Import tankFactory.ts instead of the unconfigured tankFactoryCore.ts');
  }
  const {
    camoSeed = 4000,
    camoPattern = null,
    quality = 'high',
    geometryQuality = quality === 'low' ? 'low' : 'high',
    materialMode = 'rendered',
    proceduralOnly = false,
    geometryReceipt = false,
    solveMarkingSeats = false,
    eraVisualBindingReceipt = true,
    slabDiagonalSettle = true,
    eraBindingPlant,
    eraCassetteSeat = true,
    batchStatic = false,
    deferStaticBatch = false,
    battleDetailLod = false,
    staticDrawMerge = defaultStaticDrawMerge(),
    partCensus = null,
    finalPartCensus = null,
    turretFootFit = null,
  } = opts;
  if (materialMode !== 'rendered' && materialMode !== 'geometry-only') {
    throw new TypeError(`Unsupported tank material mode '${String(materialMode)}'`);
  }
  const geometryOnly = materialMode === 'geometry-only';
  const engineCtx = normalizeTankEngineContext(engineContext);
  const combatSpec = getSpec(specId) as FactoryTankSpec;
  // 230: builders and every visual pass read the profile-authored frame; the combat-rig table moves only combat
  // (combatGunRigSeat.ts). The same object when no row moved this tank's frame.
  const spec = authoringRigSpec(combatSpec);
  const armor = spec.armor;
  const marking: VehicleMarkingRecord = vehicleMarkingRecord(spec);
  const usesSharedMaterialTextures = !geometryReceipt && !geometryOnly;
  const coreMaterialsStartedAt = coreClock();
  const mats: TankMaterials = usesSharedMaterialTextures
    ? createTankMaterials(spec, engineCtx, camoSeed, quality, camoPattern)
    : createNonRenderingTankMaterials();
  owner.mats = mats;
  const coreMaterialsFinishedAt = coreClock();
  const rng = mulberry32((camoSeed | 0) ^ 0x9e37);

  const root = new THREE.Group();
  root.rotation.order = 'YXZ';
  root.name = `tank_${specId}`;
  root.userData.provenance = vehicleProvenance(specId);
  root.userData.textureQuality = quality;
  root.userData.geometryQuality = geometryQuality;
  root.userData.materialMode = usesSharedMaterialTextures ? 'rendered' : 'geometry-only';
  root.userData.usesSharedMaterialTextures = usesSharedMaterialTextures;
  const hullG = new THREE.Group();
  hullG.name = 'rig_hull';
  const turretG = new THREE.Group();
  turretG.name = 'rig_turret';
  turretG.position.set(armor.turretPivot[0], armor.turretPivot[1], armor.turretPivot[2]);
  const gunG = new THREE.Group();
  gunG.name = 'rig_gun';
  gunG.position.set(armor.gunPivot[0], armor.gunPivot[1], armor.gunPivot[2]);
  const recoilG = new THREE.Group();
  recoilG.name = 'rig_recoil';
  const authoredMuzzles = Array.isArray(spec.gun?.muzzles) ? spec.gun.muzzles : [];
  let launcherCursor = 0;
  const barrelGs = authoredMuzzles.length > 1
    ? authoredMuzzles.map((_, index) => {
      const group = new THREE.Group();
      group.name = `rig_barrel_${index}`;
      recoilG.add(group);
      return group;
    })
    : [];
  root.add(hullG, turretG);
  turretG.add(gunG);
  gunG.add(recoilG);

  const buckets: Record<string, THREE.BufferGeometry[]> = {};
  // 274 (ringZoneGuard.ts): the hull parts the kit entry points placed, by the bucket they went to, and the part the last
  // add() placed (whatever bucket an ERA cluster routed it to)
  const ringZoneGuarded = new Map<THREE.BufferGeometry, string>();
  let ringZoneParts: RingZonePart[] = [];
  let lastAddedPart: THREE.BufferGeometry | null = null;
  // Discharger tubes add() sends to the owner's fitting paint once the profile is done (SMOKE_TUBE_PAINT_BUCKET).
  const smokeTubesForFittingPaint = new Set<THREE.BufferGeometry>();
  const mudguardParts: MudguardPart[] = [];
  const mudguardHangRequests: MudguardHangRequest[] = [];
  const snapRequests: Array<{ label: string; parts: Array<readonly [string, THREE.BufferGeometry]>;
    objects: Array<readonly [RigGroupKey, THREE.Object3D]>; reachM: number;
    onMove?: (move: readonly [number, number, number]) => void; mode?: 'nearest' | 'down';
    direction?: readonly [number, number, number] }> = [];
  const rigGroupsForSnap = (): Array<readonly [RigGroupKey, THREE.Object3D]> => {
    const rigs: Array<readonly [RigGroupKey, THREE.Object3D]> = [['hullG', hullG], ['turretG', turretG], ['recoilG', recoilG], ['gunG', gunG]];
    barrelGs.forEach((group, i) => { if (group && i < 2) rigs.push([i === 0 ? 'barrel0G' : 'barrel1G', group]); });
    return rigs;
  };
  const moduleVisualParts = new Map<THREE.BufferGeometry, string>();
  // The frame bars cut from a sight pane (armouredGlassSurround) ride the housing's painted fitting bucket; each
  // remembers the pane's own bucket, and the pane remembers its bars, so the pane's combat receipt still covers the whole
  // authored box (one part, its module's) while the bars stay plain fittings.
  const addGlassFrames = (bucket: string, pane: THREE.BufferGeometry, frames: readonly THREE.BufferGeometry[],
    x: number, y: number, z: number, rx: number, ry: number, rz: number, s: GeometryScale): void => {
    const frameBucket = GLASS_SURROUND_BUCKET[bucket];
    if (!frameBucket || !frames.length) return;
    const placed: THREE.BufferGeometry[] = [];
    for (const surround of frames) {
      const frame = xform(surround, x, y, z, rx, ry, rz, s);
      frame.userData.glassSurround = bucket;
      (buckets[frameBucket] || (buckets[frameBucket] = [])).push(frame);
      partCensus?.(frameBucket, frame, 'add');
      placed.push(frame);
    }
    pane.userData.glassFrames = placed;
  };
  const eraClusters = new Map<string, EraClusterRange>();
  const eraPlacements: EraPlacementRecord[] = [];
  // Most historical ERA uses one shared instanced brick. Native fleet
  // profiles increasingly author irregular cassettes, seams and carrier caps
  // with their exact final geometry instead. Keep those vertices in the same
  // merged material buckets (zero extra draw calls), but retain the small
  // authored ranges needed to collapse and restore one gameplay plate after
  // its one-shot charge fires.
  const destructiblePartCluster = new WeakMap<THREE.BufferGeometry, string>();
  // 279 (era-seat): each P.eraCluster cassette, seated whole on the drawn surface behind it (eraCassetteSeat.ts)
  let visualEraPartSet: Set<THREE.BufferGeometry> | null = null;
  const eraSeat = eraCassetteRecorder(specId, (part) => destructiblePartCluster.has(part)
    || (visualEraPartSet ??= new Set(visualEraParts.map((entry) => entry.part))).has(part), eraCassetteSeat);
  const destructibleClusters = new Map<string, DestructibleCluster>();
  const layeredEraPartsByCluster = new Map<string, number>();
  const layeredEraCassetteCounts = new Map<string, number>();
  const destructibleClusterOwners = new Map<string, VehicleOwner>();
  const destructibleEraParts: Array<{
    name: string;
    owner: VehicleOwner;
    part: THREE.BufferGeometry;
  }> = [];
  let activeDestructibleCluster: string | null = null;
  const visualEraPartsByCluster = new Map<string, VisualEraReceipt>();
  const visualEraParts: VisualEraPart[] = [];
  const eraVisualBindings = new Map<string, EraVisualBindingReceipt>();
  const eraBoundPartsByPlate = new Map<string, THREE.BufferGeometry[]>();
  let activeVisualEraCluster: VisualEraCluster | null = null;
  const decals: VehicleDecal[] = [];
  const disposables: DisposableVehicleResource[] = owner.disposables;
  // Fleet-weapons lane 2026-10-09: the weapon finish (weaponFinish.ts) rides the rendered material set; its clones are
  // owned (and released from the cascade setup) by this visual. Non-rendering builds keep dark/detail.
  if (usesSharedMaterialTextures) {
    const finish = createWeaponFinishMaterials(mats.dark, mats.detail, spec.nation, cloneVehicleMaterial);
    mats.weaponSteel = finish.weaponSteel;
    mats.ammoDrab = finish.ammoDrab;
    // exact (source-measured) weapons re-seat their own gunmetal and fitting paint through this link (kit.ts)
    linkWeaponFinish(mats.dark, finish.weaponSteel);
    linkWeaponFinish(mats.detail, mats.hull);
    disposables.push(finish.weaponSteel, finish.ammoDrab);
  }
  yield* coreCheckpoint(coreYield);
  const equipmentDamage = new EquipmentDamage();
  const weaponDamage = new WeaponDamageVisuals();
  // 274: a hull part a kit entry point placed is handed to the ring-zone guard on geometry-receipt builds. The entry point
  // clears lastAddedPart, calls P.add itself and notes the part after (no wrapper frame: receipts read the builder that
  // placed a part from its stack, which V8 cuts at ten frames; the Sheridan TTS's cheek ERA, 274 fix2)
  const noteRingZone = (bucket: string): void => {
    if (geometryReceipt && lastAddedPart && bucket.startsWith('hull')) ringZoneGuarded.set(lastAddedPart, bucket);
  };

  const P: TankBuilderPort = {
    // PERF r3: `quality` remains the texture tier. Mobile battle bots can
    // independently select the existing authored low-detail geometry path,
    // leaving the player's close camera subject and all garage/kilcam heroes
    // at full fidelity without creating another material-cache variant.
    spec, mats, rng, q: geometryQuality !== 'low', geometryReceipt, batchStatic,
    hullG, turretG, gunG, recoilG,
    disposables, gear: null, muzzleZ: armor.gunBarrel.lengthM, topY: 0.8,
    // Casemate profiles opt into a genuinely fixed combat rig.  Their
    // printed cannon already belongs to the hull buckets; the flag also
    // keeps the universal muzzle mouth and top/FX anchors hull-owned instead
    // of letting those otherwise-invisible articulation helpers orbit when
    // a yaw audit turns the empty virtual turret.
    fixedMount: false,
    // Optional profile-owned final visual composition. This runs after the
    // authored buckets, decals, and ERA instances exist, but before shadow
    // proxies and anchors are installed. It is reserved for native builders
    // that need to regroup their own authored pieces without touching the
    // shared articulation rig (gunG remains independently pitchable).
    postAssemble: null,
    afterAssemble: [],
    add(bucket, geo, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, s = 1) {
      // Destructible clusters are gameplay ERA. Route every authored layer
      // (body, inset lid and small face furniture) through the continuous
      // vehicle-scale camouflage projection instead of allowing a profile to
      // fall back to gray detail/cloth/track materials. The dedicated bucket
      // also keeps bolt-on protection out of the base hull/turret hit shell.
      const eraOwner = activeVisualEraCluster?.owner
        ?? (activeDestructibleCluster
          ? (bucket.startsWith('turret') ? 'turret' : 'hull')
          : null);
      // a sight pane's armoured frame is cut from its own box (never inside an armour cluster)
      const glassSurround = eraOwner ? [] : armouredGlassSurround(bucket, geo);
      const part = xform(geo, x, y, z, rx, ry, rz, s);
      // 2026-10-07 (tank-accessories round 4; wave 217 on the Merkava 4: "the smoke-grenade tubes render as bright
      // polished chrome pipes"): a discharger tube authored into a camouflaged paint-only bucket takes the scheme's
      // solid matte fitting paint (the camo bucket's clearcoat and 1.3 normal scale on a 4 cm tube read as chrome);
      // armour and equipment-role buckets keep their tubes (hit roles and equipment damage are unchanged). The tube
      // stays in its authored bucket until the profile is done (smokeTubesForFittingPaint, moved after the builder):
      // a rebuild that clears, offsets or scales that bucket by name must still find it there.
      // VEH-13: explosive cassettes are no seat for spare links (spareTrackSeat.ts); cages and slat screens are not ERA
      if (eraOwner && !part.userData.seatRole
          && !(activeVisualEraCluster && /cage|slat|screen|net/i.test(activeVisualEraCluster.name))) part.userData.seatRole = 'era';
      const smokeTube = !eraOwner && (part.userData.smokeAperture || part.userData.openSmokeAperture);
      const targetBucket = eraOwner ? `${eraOwner}ExternalArmor` : bucket;
      (buckets[targetBucket] || (buckets[targetBucket] = [])).push(part);
      lastAddedPart = part;
      const paintBucket = smokeTube ? SMOKE_TUBE_PAINT_BUCKET[bucket] : undefined;
      if (paintBucket) smokeTubesForFittingPaint.add(part);
      partCensus?.(paintBucket ?? targetBucket, part, 'add');
      if (activeDestructibleCluster) {
        destructiblePartCluster.set(part, activeDestructibleCluster);
        const destructibleOwner = bucket.startsWith('turret') ? 'turret' : 'hull';
        const previousOwner = destructibleClusterOwners.get(activeDestructibleCluster);
        if (previousOwner && previousOwner !== destructibleOwner) {
          throw new Error(`${specId}: ERA cluster ${activeDestructibleCluster} mixes ${previousOwner} and ${destructibleOwner} geometry`);
        }
        destructibleClusterOwners.set(activeDestructibleCluster, destructibleOwner);
        destructibleEraParts.push({
          name: activeDestructibleCluster,
          owner: destructibleOwner,
          part,
        });
        layeredEraPartsByCluster.set(activeDestructibleCluster,
          (layeredEraPartsByCluster.get(activeDestructibleCluster) || 0) + 1);
      }
      if (activeVisualEraCluster) {
        const name = activeVisualEraCluster.name;
        const current = visualEraPartsByCluster.get(name);
        visualEraPartsByCluster.set(name, {
          owner: activeVisualEraCluster.owner,
          count: (current?.count || 0) + 1,
        });
        visualEraParts.push({
          sector: name,
          owner: activeVisualEraCluster.owner,
          part,
        });
      }
      // Turret glass is reserved for sights, periscopes and electro-optical
      // apertures. Publish those authored surfaces as the canonical optics
      // receipt so diagnostics follow the visible station instead of an
      // affine legacy box. Hull glass also owns headlight lenses, so fixed
      // hull periscopes are tagged explicitly by the shared helper below.
      if (bucket === 'turretGlass') moduleVisualParts.set(part, 'optics');
      addGlassFrames(bucket, part, glassSurround, x, y, z, rx, ry, rz, s);
    },
    // Mudguards and hanging mudflaps are still ordinary hull geometry, but
    // they carry a semantic receipt until bucket merge.  The seating audit
    // below verifies that each registered part, or a connected multi-part
    // guard assembly, physically reaches the fixed hull/fender structure.
    // This prevents a visually plausible terminal plate from silently
    // floating above or beside the fender after later profile adjustments.
    addMudguard(label, bucket, geo, x = 0, y = 0, z = 0,
      rx = 0, ry = 0, rz = 0, s = 1) {
      const part = xform(geo, x, y, z, rx, ry, rz, s);
      (buckets[bucket] || (buckets[bucket] = [])).push(part);
      mudguardParts.push({ label, bucket, part });
      partCensus?.(bucket, part, 'mudguard');
    },
    hangMudguard(label, bucket, geo, x = 0, y = 0, z = 0,
      rx = 0, ry = 0, rz = 0, s = 1) {
      // Inside an ERA or destructible cluster the guard is that cluster's armour (a Relikt side tile): it takes P.add's
      // route (external-armour bucket, cluster span, seat role) and is registered and hung from there.
      const eraOwner = activeVisualEraCluster?.owner
        ?? (activeDestructibleCluster ? (bucket.startsWith('turret') ? 'turret' : 'hull') : null);
      if (eraOwner) {
        const target = `${eraOwner}ExternalArmor`, list = buckets[target] || (buckets[target] = []), at = list.length;
        P.add(bucket, geo, x, y, z, rx, ry, rz, s);
        mudguardParts.push({ label, bucket: target, part: list[at] });
        partCensus?.(target, list[at], 'mudguard');
      } else P.addMudguard(label, bucket, geo, x, y, z, rx, ry, rz, s);
      mudguardHangRequests.push({ label, part: mudguardParts[mudguardParts.length - 1].part, strapBucket: 'hullDetail' });
    },
    snapGroup(label, build, options = {}) {
      const before = new Map(Object.entries(buckets).map(([bucket, list]) => [bucket, list.length]));
      const rigs = rigGroupsForSnap(), childrenBefore = rigs.map(([, rig]) => rig.children.length);
      build();
      const parts: Array<readonly [string, THREE.BufferGeometry]> = [];
      for (const [bucket, list] of Object.entries(buckets)) {
        for (const part of list.slice(before.get(bucket) ?? 0)) parts.push([bucket, part]);
      }
      const objects: Array<readonly [RigGroupKey, THREE.Object3D]> = [];
      rigs.forEach(([key, rig], i) => { for (const child of rig.children.slice(childrenBefore[i])) objects.push([key, child]); });
      if (parts.length || objects.length) {
        snapRequests.push({ label, parts, objects, reachM: options.reachM ?? 0.04, onMove: options.onMove, mode: options.mode,
          direction: options.direction });
      }
    },
    // Painted fittings sometimes share the hull/turret material, but they do
    // not own armor. Keep them in a separate semantic bucket so geometry
    // receipts (and therefore shell hit volumes) can never grow around an MG,
    // sight, antenna, stowage box, or other roof equipment. Cupolas continue
    // to use P.add('hull'/'turret') because they are structural hit surfaces.
    // (264c) A box that is a major silhouette piece opts in with
    // geo.userData.rangeSilhouette = true: it keeps the equipment bucket's
    // hit role, stays past LOD1 and casts with its owner's shadow proxy.
    addEquipment(bucket, geo, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, s = 1) {
      const visualBucket = bucket === 'hull' ? 'hullEquipment'
        : bucket === 'turret' ? 'turretEquipment' : bucket;
      lastAddedPart = null;
      P.add(visualBucket, geo, x, y, z, rx, ry, rz, s);
      noteRingZone(visualBucket);
    },
    addCupola(bucket, geo, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, s = 1) {
      const structuralBucket = bucket === 'hull' ? 'hullCupola'
        : bucket === 'turret' ? 'turretCupola' : bucket;
      P.add(structuralBucket, geo, x, y, z, rx, ry, rz, s);
    },
    // Hatches are structural armor, but they are not part of the broad hull
    // or turret shell. Keeping them separate lets the anatomy generator emit
    // their own close-fitting hit surfaces instead of lifting the entire roof
    // plate to the top of a hatch rim.
    addHatch(bucket, geo, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, s = 1) {
      const structuralBucket = bucket === 'hull' ? 'hullHatch'
        : bucket === 'turret' ? 'turretHatch' : bucket;
      lastAddedPart = null;
      P.add(structuralBucket, geo, x, y, z, rx, ry, rz, s);
      noteRingZone(structuralBucket);
    },
    // ERA, cages and bolt-on applique remain visible and may have authored
    // external/ERA plates in the combat spec, but they must never resize the
    // base hull/turret armor envelope.
    addExternalArmor(bucket, geo, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, s = 1) {
      const externalBucket = bucket === 'hull' ? 'hullExternalArmor'
        : bucket === 'turret' ? 'turretExternalArmor' : bucket;
      lastAddedPart = null;
      P.add(externalBucket, geo, x, y, z, rx, ry, rz, s);
      noteRingZone(externalBucket);
    },
    // Visible damageable systems can publish one or more close-fitting source
    // parts. The generator unions/segments these receipts under the existing
    // module id, so gameplay state still owns one module while the hit shape
    // follows the actual sight, launcher or roof station instead of a generic
    // affine box floating elsewhere on the turret.
    addModuleVisual(module, bucket, geo, x = 0, y = 0, z = 0,
      rx = 0, ry = 0, rz = 0, s = 1) {
      const visualBucket = bucket === 'hull' ? 'hullEquipment'
        : bucket === 'turret' ? 'turretEquipment' : bucket;
      const glassSurround = armouredGlassSurround(bucket, geo);
      const part = xform(geo, x, y, z, rx, ry, rz, s);
      // VEH-13: an optical station is no seat for spare links (spareTrackSeat.ts)
      if (module === 'optics' && !part.userData.seatRole) part.userData.seatRole = 'sight';
      (buckets[visualBucket] || (buckets[visualBucket] = [])).push(part);
      moduleVisualParts.set(part, module);
      partCensus?.(visualBucket, part, 'moduleVisual');
      addGlassFrames(bucket, part, glassSurround, x, y, z, rx, ry, rz, s);
    },
    // Variant builders may replace a canonical family's turret, mantlet or
    // cannon while retaining its detailed hull and suspension. Clearing an
    // authored bucket is explicit and happens before mesh merging, so no
    // hidden duplicate geometry or floating donor gun survives the delta.
    clear(...names) {
      for (const name of names.flat()) {
        buckets[name] = [];
        const clearedOwner = name === 'hullExternalArmor' ? 'hull'
          : name === 'turretExternalArmor' ? 'turret' : null;
        if (clearedOwner) {
          for (const [sector, receipt] of visualEraPartsByCluster) {
            if (receipt.owner === clearedOwner) visualEraPartsByCluster.delete(sector);
          }
        }
      }
    },
    clearDecals(...parents) {
      const remove = new Set(parents.flat());
      for (let i = decals.length - 1; i >= 0; i--) {
        if (remove.has(decals[i].parent)) decals.splice(i, 1);
      }
    },
    // Whole-vehicle proportion changes need every authored material bucket
    // and pending decal in the same frame. Keeping this operation on the
    // still-unmerged source geometry avoids a permanent render-parent scale
    // that simulation and anatomy tools would otherwise have to infer.
    scaleAllBuckets(x = 1, y = x, z = x) {
      for (const list of Object.values(buckets)) {
        for (const geo of list) geo.scale(x, y, z);
      }
    },
    // Chassis stretch is separate from the wheel course: the profile authors
    // new axle/end stations, so round tires and rigid track shoes stay round.
    extendHullLength(factor) {
      for (const [name, list] of Object.entries(buckets)) {
        if (BUCKET_DEF[name]?.[0] !== 'hullG') continue;
        for (const geo of list) geo.scale(1, 1, factor);
      }
      for (const child of hullG.children) {
        let movingGear = child.userData.runningGear === true;
        child.traverse(node => { movingGear ||= node.userData.runningGear === true; });
        if (!movingGear) { child.position.z *= factor; child.scale.z *= factor; }
      }
      for (const decal of decals) if (decal.parent === 'hull') decal.pos[2] *= factor;
    },
    scaleDecals(scale) {
      for (const decal of decals) {
        decal.size *= scale;
        for (let axis = 0; axis < decal.pos.length; axis++) decal.pos[axis] *= scale;
      }
    },
    // Section-correction utility for authored family variants. Bucket
    // geometry is still unmerged here, so scaling these native pieces
    // preserves their topology, materials and articulation ownership. This
    // must never be used on imported payloads (none enter this builder).
    scaleBuckets(names, x = 1, y = 1, z = 1) {
      for (const name of typeof names === 'string' ? [names] : names) {
        for (const geo of buckets[name] || []) geo.scale(x, y, z);
      }
    },
    offsetBuckets(names, x = 0, y = 0, z = 0) {
      for (const name of typeof names === 'string' ? [names] : names) {
        for (const geo of buckets[name] || []) geo.translate(x, y, z);
      }
    },
    forEachBucketPart(names, visitor) {
      for (const name of typeof names === 'string' ? [names] : names) {
        for (const geo of buckets[name] || []) {
          if (!geo.boundingBox) geo.computeBoundingBox();
          visitor(geo, geo.boundingBox, name);
        }
      }
    },
    // Mantlet & cradle parts: pitch with the gun but do NOT recoil.
    addGunExtra(geo, x, y, z) {
      (buckets.gunMount || (buckets.gunMount = [])).push(xform(geo, x, y, z));
    },
    addGunExtraDark(geo, x, y, z) {
      (buckets.gunMountDark || (buckets.gunMountDark = [])).push(xform(geo, x, y, z));
    },
    decal(parent, kind, text, size, pos, rotY = 0, rotX = 0, rotZ = 0) {
      const symbol = kind === 'star' || kind === 'cross' || kind === 'crossgrey' || kind === 'emblem';
      const resolvedKind = symbol ? 'insignia' : kind === 'number' ? 'designation' : kind;
      const resolvedText = resolvedKind === 'designation' ? marking.tacticalNumber : text;
      decals.push({ parent, kind: resolvedKind, text: resolvedText, size, pos, rotY, rotX, rotZ });
    },
    // ERA cluster: brick placements in HULL frame (or turret frame if turretLocal)
    eraCluster(plateName, fill, turretLocal = false) {
      const owner = turretLocal ? 'turret' : 'hull';
      const baseWidthM = 0.28;
      const baseHeightM = 0.13;
      const baseDepthM = 0.07;
      const coverInset = 0.82;
      const coverDepthM = 0.014;
      const coverOverlapM = 0.003;
      let cassettes = 0;
      // Legacy profiles supplied only transforms for one neutral instanced
      // brick. Materialize those transforms as two merged, damageable layers:
      // a full cassette and a shallow inset lid. Both land in the same camo
      // bucket, so boxUV() projects one vehicle-space pattern across the
      // complete field rather than restarting a miniature pattern per brick.
      P.destructibleCluster(plateName, () => {
        fill((x, y, z, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) => {
          const w = baseWidthM * sx;
          const h = baseHeightM * sy;
          const d = baseDepthM * sz;
          const localY = turretLocal ? y - armor.turretPivot[1] : y;
          const localZ = turretLocal ? z - armor.turretPivot[2] : z;
          P.addExternalArmor(owner, new THREE.BoxGeometry(w, h, d),
            x, localY, localZ, rx, ry, rz);
          eraSeat.part(lastAddedPart, plateName, owner, 'body');
          const lidDepth = Math.min(coverDepthM, d * 0.32);
          const lid = new THREE.BoxGeometry(w * coverInset, h * coverInset, lidDepth);
          lid.translate(0, 0, d * 0.5 + lidDepth * 0.5 - coverOverlapM);
          P.addExternalArmor(owner, lid, x, localY, localZ, rx, ry, rz);
          eraSeat.part(lastAddedPart, plateName, owner, 'lid');
          cassettes++;
        });
      });
      layeredEraCassetteCounts.set(plateName,
        (layeredEraCassetteCounts.get(plateName) || 0) + cassettes);
    },
    // Profile-native ERA often uses irregular wedges/cassettes that do not
    // map one-to-one to a gameplay plate. Keep that authored topology, but
    // give every layer the same external-armor semantics and vehicle-space
    // camouflage projection as damageable ERA. Repeated names accumulate so
    // helper-authored courses can publish one fleet-level finish receipt.
    visualEraCluster(name, owner, fill) {
      if (typeof name !== 'string' || name.length === 0) {
        throw new TypeError('visualEraCluster requires a non-empty name');
      }
      if (owner !== 'hull' && owner !== 'turret') {
        throw new TypeError('visualEraCluster owner must be hull or turret');
      }
      if (typeof fill !== 'function') throw new TypeError('visualEraCluster requires a fill callback');
      if (activeVisualEraCluster) {
        throw new Error(`Nested visualEraCluster ${name} inside ${activeVisualEraCluster.name}`);
      }
      activeVisualEraCluster = { name, owner };
      try {
        fill();
      } finally {
        activeVisualEraCluster = null;
      }
    },
    // Exact native ERA cluster: `fill` emits ordinary authored P.add parts.
    // Their geometry and merge order stay byte-for-byte identical before a
    // hit; the merge pass records only their vertex spans for rare activation
    // and round-reset events. Repeating a plate name extends the same cluster,
    // which lets layered profile passes contribute their visible seams/caps.
    destructibleCluster(plateName, fill) {
      if (typeof plateName !== 'string' || plateName.length === 0) {
        throw new TypeError('destructibleCluster requires a gameplay plate name');
      }
      if (typeof fill !== 'function') throw new TypeError('destructibleCluster requires a fill callback');
      if (activeDestructibleCluster) {
        throw new Error(`Nested destructibleCluster ${plateName} inside ${activeDestructibleCluster}`);
      }
      if (!destructibleClusters.has(plateName)) {
        destructibleClusters.set(plateName, { ranges: [], spent: false });
      }
      activeDestructibleCluster = plateName;
      try {
        fill();
      } finally {
        activeDestructibleCluster = null;
      }
    },
    eraClusterAt(position, vertex) {
      for (const [name, cluster] of destructibleClusters) {
        for (const range of cluster.ranges) {
          if (range.position === position && vertex >= range.start && vertex < range.start + range.count) return name;
        }
      }
      return null;
    },
    bindEraDrape(plateName, position, indices, spent) {
      const cluster = destructibleClusters.get(plateName);
      if (!cluster) throw new Error(`${specId}: no destructible ERA cluster ${plateName} for a drape`);
      if (spent.length !== indices.length * 3) throw new Error(`${specId}: drape on ${plateName} has ${spent.length} spent coordinates for ${indices.length} vertices`);
      const list = Uint32Array.from(indices), original = new Float32Array(list.length * 3);
      list.forEach((v, k) => { original[k * 3] = position.getX(v); original[k * 3 + 1] = position.getY(v); original[k * 3 + 2] = position.getZ(v); });
      (cluster.drapes ??= []).push({ position, indices: list, original, spent: Float32Array.from(spent) });
    },
  };

  const builder = resolveBuilder(specId, spec);
  const buildSteps = (builder as { buildSteps?: (port: TankBuilderPort) => Iterator<unknown, void, void> } | null)?.buildSteps;
  resetSpareTrackRunSerial();
  const coreAuthoredStartedAt = coreClock();
  const sizeFactor = VEHICLE_SIZE_FACTORS[specId] ?? 1;
  if (sizeFactor !== 1) {
    const sourceSpec = vehicleAuthoringSpec(combatSpec);
    turretG.position.set(...sourceSpec.armor.turretPivot);
    gunG.position.set(...sourceSpec.armor.gunPivot);
    P.muzzleZ = sourceSpec.armor.gunBarrel.lengthM;
    // A build-only view keeps writes (gear, anchors, callbacks) on P while
    // profile geometry reads the unchanged source authoring frame.
    const sourcePort = new Proxy(P, { get(target, key, receiver) {
      return key === 'spec' ? sourceSpec : Reflect.get(target, key, receiver);
    } });
    if (buildSteps) yield* stepProfileBuild(buildSteps(sourcePort), coreYield);
    else if (builder) Reflect.apply(builder, undefined, [sourcePort]);
    else buildCommunityPlaceholder(sourcePort);
    resizeAuthoredVehicle(P, sizeFactor);
  } else if (buildSteps) yield* stepProfileBuild(buildSteps(P), coreYield);
  else if (builder) Reflect.apply(builder, undefined, [P]);
  else buildCommunityPlaceholder(P);
  // The profile's run serial is spent (spareTrackRunTag): another build may start at this checkpoint.
  yield* coreCheckpoint(coreYield);
  // Round 4 (2026-10-07): the discharger tubes add() marked for the matte fitting paint move now, once the profile
  // is done. Moved at add() time they escaped every later bucket operation: the Chieftain Mk 5 and Mk 10 rebuild
  // clears turretDetail before its upper turret and squashes the turret's height by bucket, so the donor bank
  // survived beside the new one (24 launch sockets, not 12) and the new bank escaped the squash.
  if (smokeTubesForFittingPaint.size) {
    for (const [source, target] of Object.entries(SMOKE_TUBE_PAINT_BUCKET)) {
      const list = buckets[source];
      if (!list?.some((part) => smokeTubesForFittingPaint.has(part))) continue;
      const tubes = list.filter((part) => smokeTubesForFittingPaint.has(part));
      buckets[source] = list.filter((part) => !smokeTubesForFittingPaint.has(part));
      (buckets[target] || (buckets[target] = [])).push(...tubes);
    }
    smokeTubesForFittingPaint.clear();
  }
  // Owner 2026-10-19 ("the flaps often hang off many tanks"): each guard registered with hangMudguard hangs from the
  // first permanent hull stock above its top edge, on the finished, unmerged armour (mudguardHangers.ts).
  if (mudguardHangRequests.length) {
    const live = mudguardHangRequests.filter(({ part }) => Object.values(buckets).some((list) => list.includes(part)));
    const supports: THREE.BufferGeometry[] = [], structural = new Set<THREE.BufferGeometry>();
    for (const [bucket, list] of Object.entries(buckets)) {
      if (BUCKET_DEF[bucket]?.[0] !== 'hullG' || /track|runninggear|shadow|glass/i.test(bucket)) continue;
      supports.push(...list);
      if (bucket === 'hull' || bucket === 'hullExternalArmor') for (const part of list) structural.add(part);
    }
    root.userData.mudguardHangers = hangAuthoredMudguards(live, supports, hullG, (request, strap) => {
      (buckets[request.strapBucket] || (buckets[request.strapBucket] = [])).push(strap);
      mudguardParts.push({ label: `${request.label}-hanger`, bucket: request.strapBucket, part: strap });
      partCensus?.(request.strapBucket, strap, 'mudguard');
    }, structural);
  }
  // Owner 2026-10-19 ("check for any floating tank parts on hull and turret, as well as floating tank decorations and
  // props"): each fitting authored in P.snapGroup is seated on its rig group's other stock (fittingSnap.ts).
  // 286 (Kevin 12-14): every stowage rack fitting faces its cage out from its frame's axis before it is seated
  root.userData.stowageRacksTurned = faceStowageRacksOutward(hullG, turretG);
  // Fittings that ask to stand on their rig (userData.seatOnRig: an antenna whip on its base pot, bolt-on dressing) are
  // seated too when mounted straight on the rig group (a whip only when upright).
  const upright = new THREE.Vector3();
  for (const [key, rig] of rigGroupsForSnap()) for (const child of rig.children) {
    const seat = child.userData.seatOnRig as { mode?: 'nearest' | 'down'; reachM?: number } | undefined;
    if (!seat || (seat.mode === 'down' && upright.set(0, 1, 0).applyQuaternion(child.quaternion).y < 0.94)) continue;
    snapRequests.push({ label: child.name || 'fitting', parts: [], objects: [[key, child]], reachM: seat.reachM ?? 0.04,
      mode: seat.mode });
  }
  if (snapRequests.length) {
    const snapParts = new Set(snapRequests.flatMap(({ parts }) => parts.map(([, part]) => part)));
    const byGroup = new Map<RigGroupKey, SnapGroupRequest[]>();
    const snapReceipts: SnapReceipt[] = [];
    // a part a later stage moved to another bucket (smoke tubes go to the fitting paint) is found where it now lies
    const bucketOf = new Map<THREE.BufferGeometry, string>();
    for (const [bucket, list] of Object.entries(buckets)) for (const part of list) bucketOf.set(part, bucket);
    for (const request of snapRequests) {
      const live = request.parts.flatMap(([, part]) => {
        const bucket = bucketOf.get(part);
        return bucket ? [[bucket, part] as const] : [];
      });
      const objects = request.objects.filter(([, object]) => object.parent);
      const groups = new Set([...live.map(([bucket]) => BUCKET_DEF[bucket]?.[0]), ...objects.map(([key]) => key)]);
      const [group] = groups;
      if ((!live.length && !objects.length) || groups.size !== 1 || !group) continue;
      let list = byGroup.get(group);
      if (!list) byGroup.set(group, list = []);
      list.push({ label: request.label, parts: live.map(([, part]) => part), objects: objects.map(([, object]) => object),
        reachM: request.reachM, onMove: request.onMove, mode: request.mode, direction: request.direction });
    }
    for (const [group, requests] of byGroup) {
      const stock: THREE.BufferGeometry[] = [];
      for (const [bucket, list] of Object.entries(buckets)) {
        if (BUCKET_DEF[bucket]?.[0] !== group || /track|runninggear|shadow|glass/i.test(bucket)) continue;
        for (const part of list) if (!snapParts.has(part)) stock.push(part);
      }
      const rig = rigGroupsForSnap().find(([key]) => key === group)?.[1] ?? null;
      // a fitting whose only neighbour is another seated fitting seats on it (snapFittingsSeated's second pass)
      snapReceipts.push(...yield* checkpointed(
        snapFittingsSeatedSteps(requests, stock, group === 'hullG' ? runningGearTest(hullG) : undefined, rig), coreYield));
    }
    root.userData.fittingSnaps = snapReceipts;
  }
  yield* coreCheckpoint(coreYield);
  // VEH-13 (2026-10-15): every authored spare-link run (fittings, strips, registered hand-drawn courses) is measured on
  // the finished, unmerged armour (spareTrackSeatPass.ts): a passing run stays exactly as built, a failing one is
  // re-seated from outside nearby or removed, and both are recorded.
  const rigByKey: Record<string, THREE.Object3D | undefined> = {
    hullG, turretG, recoilG, gunG, barrel0G: barrelGs[0], barrel1G: barrelGs[1],
  };
  const visualEraSet = new Set(visualEraParts.filter(({ sector }) => !/cage|slat|screen|net/i.test(sector))
    .map(({ part }) => part));
  const isEraPart = (part: THREE.BufferGeometry): boolean => destructiblePartCluster.has(part) || visualEraSet.has(part);
  const spareTrackStartedAt = coreClock();
  try {
    const spareTrackSeats = yield* checkpointed(seatAuthoredSpareTracks({
      spec, buckets, root, hullG, turretG, gunG, fixedMount: P.fixedMount, isEra: isEraPart, markings: decals, disposables,
      bucketParent: (bucket) => rigByKey[BUCKET_DEF[bucket]?.[0] ?? ''] ?? null,
    }), coreYield);
    root.userData.spareTrack = spareTrackSeats.runs;
    root.userData.spareTrackRejected = spareTrackSeats.rejected;
    root.userData.spareTrackMs = coreClock() - spareTrackStartedAt;
  } catch (error) {
    // a solver fault never costs the vehicle its build: the runs stay as authored and the receipt carries the fault
    root.userData.spareTrackError = error instanceof Error ? error.message : String(error);
    console.warn(`[tankFactory] ${specId}: spare-track seat pass failed — ${root.userData.spareTrackError}`);
  }
  const coreAuthoredFinishedAt = coreClock();

  // Native profiles often author visible ERA as irregular wedges, lids and
  // carrier-faced cassettes rather than the legacy shared brick primitive.
  // Bind every such authored part to the nearest gameplay ERA plate in the
  // same articulation frame. This preserves the profile's exact topology and
  // draw-call budget while giving stripEra() a canonical one-shot cluster to
  // collapse after damage.ts consumes that plate. Slat/cage sectors are
  // intentionally excluded: visualEraCluster also carries those passive
  // stand-off finishes, but they are not explosive cassettes.
  const gameplayEraByOwner: Record<VehicleOwner, typeof armor.hullPlates> = {
    hull: armor.hullPlates.filter((plate) => plate.kind === 'era'),
    turret: armor.turretPlates.filter((plate) => plate.kind === 'era'),
  };
  const liveExternalParts: Record<VehicleOwner, Set<THREE.BufferGeometry>> = {
    hull: new Set(buckets.hullExternalArmor || []),
    turret: new Set(buckets.turretExternalArmor || []),
  };
  // Build-local scratch: every fan triangle is reset from current plate data.
  const plateDistanceTriangle = new THREE.Triangle();
  const plateDistanceClosest = new THREE.Vector3();
  const pointToPlateDistance = (point: THREE.Vector3, plate: (typeof armor.hullPlates)[number]): number => {
    const verts = plate.verts;
    if (verts.length < 3) return Infinity;
    let best = Infinity;
    for (let index = 1; index + 1 < verts.length; index++) {
      plateDistanceTriangle.a.fromArray(verts[0]);
      plateDistanceTriangle.b.fromArray(verts[index]);
      plateDistanceTriangle.c.fromArray(verts[index + 1]);
      plateDistanceTriangle.closestPointToPoint(point, plateDistanceClosest);
      best = Math.min(best, plateDistanceClosest.distanceTo(point));
    }
    return best;
  };
  for (const { name, owner, part } of destructibleEraParts) {
    if (!liveExternalParts[owner].has(part)) continue;
    const plate = gameplayEraByOwner[owner].find((candidate) => candidate.name === name);
    if (!plate) continue;
    if (!part.boundingBox) part.computeBoundingBox();
    if (!part.boundingBox || part.boundingBox.isEmpty()) continue;
    const center = part.boundingBox.getCenter(new THREE.Vector3());
    const seatDistanceM = pointToPlateDistance(center, plate);
    const binding = eraVisualBindings.get(name) || {
      owner,
      visualSectors: new Set<string>(),
      partCount: 0,
      maximumSeatDistanceM: 0,
      automaticPartCount: 0,
    };
    binding.partCount++;
    binding.maximumSeatDistanceM = Math.max(binding.maximumSeatDistanceM, seatDistanceM);
    eraVisualBindings.set(name, binding);
    const boundParts = eraBoundPartsByPlate.get(name) || [];
    boundParts.push(part);
    eraBoundPartsByPlate.set(name, boundParts);
  }
  type GameplayEraPlate = (typeof armor.hullPlates)[number];
  interface PreparedVisualEraPart extends VisualEraPart {
    candidates: GameplayEraPlate[];
    center: THREE.Vector3;
  }
  const prepareVisualEraPart = (record: VisualEraPart): PreparedVisualEraPart | null => {
    const { sector, owner, part } = record;
    if (!liveExternalParts[owner].has(part)) return null;
    if (/cage|slat|screen|net/i.test(sector)) return null;
    if (destructiblePartCluster.has(part)) return null;
    // 278: a cluster named in the gameplay plates' own form (<zone>_era_L/R) binds that plate or fails: no fallback to the
    // family rules below, which would hand its parts to whatever plate sits nearest
    if (PLATE_NAMED_ERA_CLUSTER.test(sector) && !gameplayEraByOwner[owner].some((plate) => plate.name === sector)) {
      throw new Error(`${specId}: visual ERA cluster ${sector} names no ${owner} ERA plate`);
    }
    const candidates = gameplayEraByOwner[owner];
    if (!candidates.length) return null;
    if (!part.boundingBox) part.computeBoundingBox();
    if (!part.boundingBox || part.boundingBox.isEmpty()) return null;
    const center = part.boundingBox.getCenter(new THREE.Vector3());
    return { ...record, candidates, center };
  };
  const narrowEraCandidates = (
    candidates: GameplayEraPlate[],
    pattern: RegExp,
  ): GameplayEraPlate[] => {
    const matches = candidates.filter((plate) => pattern.test(plate.name));
    return matches.length ? matches : candidates;
  };
  const protectionFamilyCandidates = (
    record: PreparedVisualEraPart,
  ): GameplayEraPlate[] => {
    const { sector, owner, center } = record;
    let { candidates } = record;
    // 278: a visual cluster named for one of its owner's gameplay plates binds that plate. The BMPT T-90 station's
    // glacis bricks (bmptT90Station.ts turret_era_L/R, x +-0.585, z .40/.56) sat where the cheek rule below reads a flank,
    // so they bound side_era and the turret_era plates fitted nothing (274's plate fits dropped them). Only that station
    // names its clusters after plates; every other builder's cluster names are descriptive and never equal a plate's
    // (prepareVisualEraPart has already refused a plate-named cluster with no plate).
    const named = candidates.find((plate) => plate.name === sector);
    if (named) return [named];
    const narrow = (pattern: RegExp): void => {
      candidates = narrowEraCandidates(candidates, pattern);
    };
    if (/skirt/i.test(sector)) narrow(/skirt/i);
    else if (/glacis|nose/i.test(sector)) narrow(/glacis/i);
    else if (/flank|side/i.test(sector)) narrow(/side/i);
    else if (owner === 'hull') {
      const hasSkirts = candidates.some((plate) => /skirt/i.test(plate.name));
      const hasGlacis = candidates.some((plate) => /glacis/i.test(plate.name));
      if (hasSkirts && hasGlacis) narrow(Math.abs(center.x) > 1.25 ? /skirt/i : /glacis/i);
    }
    // Release 227: a visual chevron front binds to its own chevron sectors where the spec has them (the Qilin's ZTZ-99A2
    // face panels stay turret_chevron_era beside the Qilin's own turret_era brow and flank cassettes); a vehicle without
    // chevron-named plates keeps every candidate (narrowEraCandidates' fallback).
    if (owner === 'turret' && /chevron/i.test(sector)) narrow(/chevron/i);
    if (center.x > 0.04) narrow(/(?:^|_)R$/i);
    else if (center.x < -0.04) narrow(/(?:^|_)L$/i);
    if (owner === 'turret'
        && candidates.some((plate) => /side/i.test(plate.name))
        && candidates.some((plate) => /turret|cheek/i.test(plate.name))) {
      narrow(center.z < 0.65 && Math.abs(center.x) > 0.40 ? /side/i : /turret|cheek/i);
    }
    return candidates;
  };
  const nearestEraPlate = (
    center: THREE.Vector3,
    candidates: GameplayEraPlate[],
  ): { plate: GameplayEraPlate; distanceM: number } => {
    let selected = candidates[0];
    let seatDistanceM = pointToPlateDistance(center, selected);
    for (let index = 1; index < candidates.length; index++) {
      const candidateDistanceM = pointToPlateDistance(center, candidates[index]);
      if (candidateDistanceM < seatDistanceM) {
        selected = candidates[index];
        seatDistanceM = candidateDistanceM;
      }
    }
    return { plate: selected, distanceM: seatDistanceM };
  };
  const registerVisualEraBinding = (
    record: PreparedVisualEraPart,
    selected: GameplayEraPlate,
    seatDistanceM: number,
  ): void => {
    const { sector, owner, part } = record;
    if (!destructibleClusters.has(selected.name)) {
      destructibleClusters.set(selected.name, { ranges: [], spent: false });
    }
    destructiblePartCluster.set(part, selected.name);
    const previousOwner = destructibleClusterOwners.get(selected.name);
    if (previousOwner && previousOwner !== owner) {
      throw new Error(`${specId}: ERA plate ${selected.name} binds both ${previousOwner} and ${owner} visuals`);
    }
    destructibleClusterOwners.set(selected.name, owner);
    layeredEraPartsByCluster.set(selected.name,
      (layeredEraPartsByCluster.get(selected.name) || 0) + 1);
    const binding = eraVisualBindings.get(selected.name) || {
      owner,
      visualSectors: new Set<string>(),
      partCount: 0,
      maximumSeatDistanceM: 0,
      automaticPartCount: 0,
    };
    binding.visualSectors.add(sector);
    binding.partCount++;
    binding.automaticPartCount++;
    binding.maximumSeatDistanceM = Math.max(binding.maximumSeatDistanceM, seatDistanceM);
    eraVisualBindings.set(selected.name, binding);
    const boundParts = eraBoundPartsByPlate.get(selected.name) || [];
    boundParts.push(part);
    eraBoundPartsByPlate.set(selected.name, boundParts);
  };
  const bindVisualEraPart = (record: VisualEraPart): void => {
    const prepared = prepareVisualEraPart(record);
    if (!prepared) return;
    const candidates = protectionFamilyCandidates(prepared);
    const { plate, distanceM } = nearestEraPlate(prepared.center, candidates);
    registerVisualEraBinding(prepared, plate, distanceM);
  };
  for (const visualEraPart of visualEraParts) bindVisualEraPart(visualEraPart);

  // Each ERA-bound part's span in the mesh its bucket merged into (mergeBucket): the turret seat lifts that mesh's own
  // copy of the merged vertices, not the parts, so the receipt below reads each part back from the mesh it is drawn in.
  const eraPartSpans = new Map<THREE.BufferGeometry, { mesh: THREE.Mesh; start: number; built: THREE.BufferAttribute | THREE.InterleavedBufferAttribute }>();
  const eraBoundParts = new Set<THREE.BufferGeometry>(eraVisualBindingReceipt ? [...eraBoundPartsByPlate.values()].flat() : []);
  const drawnEraPartLists = new Map<THREE.BufferGeometry[], THREE.BufferGeometry[]>();
  const drawnEraPart = (part: THREE.BufferGeometry): THREE.BufferGeometry => {
    const span = eraPartSpans.get(part);
    const drawn = span?.mesh.geometry.getAttribute('position');
    if (!span || !drawn || drawn === span.built) return part;
    const position = part.getAttribute('position'), index = part.index;
    const count = index ? index.count : position.count;
    let copy: THREE.BufferGeometry | null = null;
    for (let k = 0; k < count; k++) {
      const v = index ? index.getX(k) : k, d = span.start + k;
      if (drawn.getX(d) === position.getX(v) && drawn.getY(d) === position.getY(v) && drawn.getZ(d) === position.getZ(v)) continue;
      copy ??= part.clone();
      copy.getAttribute('position').setXYZ(v, drawn.getX(d), drawn.getY(d), drawn.getZ(d));
    }
    if (!copy) return part;
    disposables.push(copy);
    return copy;
  };
  const drawnEraParts = (parts: THREE.BufferGeometry[]): THREE.BufferGeometry[] => {
    let drawn = drawnEraPartLists.get(parts);
    if (!drawn) {
      const copies = parts.map(drawnEraPart);
      drawn = copies.every((copy, i) => copy === parts[i]) ? parts : copies;
      drawnEraPartLists.set(parts, drawn);
    }
    return drawn;
  };

  const wholeEraFitReuse = createInvocationEraWholeReuse();
  // 279 (era-seat): the faces leave the binding in metres, the owner rig's scale applied at fit time: bakeTurretRigScale
  // (235) later moves a non-uniform turret squash onto the rig's children, and fitted in the rig's unscaled frame the
  // Challenger 2 pair's turret faces (1.1 x 1.54 x 1.1) stood a median 211 mm off their drawn cassettes
  const fittedEraSurfaces = (plate: (typeof armor.hullPlates)[number], owner: VehicleOwner): number[][][] => {
    if (eraBindingPlant?.rigFrame) return fittedEraSurfacesInRig(plate);
    const { x, y, z } = (owner === 'turret' ? turretG : hullG).scale;
    return fittedEraSurfacesInRig(plate).map((surface) => surface.map(([px, py, pz]) => [px * x, py * y, pz * z]));
  };
  const fittedEraSurfacesInRig = (plate: (typeof armor.hullPlates)[number]): number[][][] => {
    const parts = drawnEraParts(eraBoundPartsByPlate.get(plate.name) || []);
    if (!parts.length || plate.verts.length < 3) return [];
    const frame = createEraSurfaceFrame(plate);
    if (!frame) return [];
    const sideSuffix = /(?:^|_)R$/i.test(plate.name)
      ? 1 : /(?:^|_)L$/i.test(plate.name) ? -1 : 0;

    // A wrapped bank needs one collision face per authored cassette/slab.
    // Collapsing cheek, side and roof-edge parts into a single best-fit plane
    // creates false armor across empty space. All faces still share the same
    // plate name, so one activation atomically spends the correct visual bank.
    return wholeEraFitReuse.fit(parts, sideSuffix, frame, () => {
    const { surfaces, exactSurfaces, allPoints } = collectEraSurfaces(parts, sideSuffix, frame);
    if (!surfaces.length) {
      const fallback = fitEraPointCloud(allPoints, frame);
      if (fallback) surfaces.push(fallback);
    }
    // Many builders author a cassette body and a thinner painted face as two
    // coincident parts. Retain only the outer face so one physical tile does
    // not become two nearly identical collision surfaces.
    // Adjacent authored triangles must not be merged by centroid proximity.
    return [...exactSurfaces, ...deduplicateEraSurfaces(surfaces)];
    });
  };

  // Preserve the builder's unmerged semantic parts only for offline geometry
  // receipts. Runtime meshes stay merged exactly as before. Each AABB is in
  // the eventual bucket mesh's local coordinates; the generator reapplies the
  // final mesh transform, so profile post-assembly regrouping remains valid.
  if (geometryReceipt) {
    root.userData.combatGeometryParts = [];
    root.userData.weaponGeometryParts = [];
    for (const [bucket, list] of Object.entries(buckets)) {
      const def = BUCKET_DEF[bucket];
      if (!def) continue;
      for (const part of list) {
        const weapon = part.userData.weaponStock;
        if (weapon) {
          const position = part.getAttribute('position');
          root.userData.weaponGeometryParts.push({ bucket, parent: def[0], ...weapon,
            positions: Array.from({ length: position.count }, (_, i) =>
              [position.getX(i), position.getY(i), position.getZ(i)]),
            indices: part.index ? Array.from(part.index.array)
              : Array.from({ length: position.count }, (_, i) => i) });
        }
        // a sight pane cut into a window and frame bars reports its whole authored box, its bars nothing of their own
        // (armouredGlassSurround)
        if (part.userData.glassSurround) continue;
        if (!part.boundingBox) part.computeBoundingBox();
        let box = part.boundingBox;
        if (!box || box.isEmpty()) continue;
        const glassFrames = part.userData.glassFrames as THREE.BufferGeometry[] | undefined;
        if (glassFrames?.length) {
          box = box.clone();
          for (const frame of glassFrames) {
            if (!frame.boundingBox) frame.computeBoundingBox();
            if (frame.boundingBox) box.union(frame.boundingBox);
          }
        }
        root.userData.combatGeometryParts.push({
          bucket,
          parent: def[0],
          min: box.min.toArray(),
          max: box.max.toArray(),
          module: moduleVisualParts.get(part) || null,
          // a hatch whose anatomy structure's front face stands on a named main plate (gen-combat-anatomy frontPlate)
          ...(part.userData.structureFrontPlate ? { frontPlate: part.userData.structureFrontPlate as string } : {}),
        });
      }
    }
  }

  // ---- mudguard/fender physical seating receipts -----------------------
  // Work on the still-unmerged primitive AABBs. A guard may comprise a
  // horizontal crown, vertical post and rubber drop, so adjacency propagates
  // through registered guard pieces until one reaches a non-guard hull part.
  // Five centimetres is the fleet construction tolerance: enough for bevels
  // and deliberate panel seams, too small to hide a visibly floating plate.
  const MUDGUARD_SEAT_TOLERANCE_M = 0.05;
  // Variant builders may explicitly clear a donor bucket before authoring a
  // replacement. Do not audit semantic parts that were removed with that
  // bucket; only geometry still present in the final bucket arrays is live.
  const liveMudguardParts = mudguardParts.filter(({ bucket, part }) =>
    buckets[bucket]?.includes(part));
  root.userData.mudguardFenderSeats = [];
  if (geometryReceipt && liveMudguardParts.length) {
    const mudguardSet = new Set(liveMudguardParts.map(({ part }) => part));
    const hullSupportParts: HullSupportPart[] = [];
    for (const [bucket, list] of Object.entries(buckets)) {
      const bucketDef = BUCKET_DEF[bucket];
      if (!bucketDef || bucketDef[0] !== 'hullG') continue;
      if (/track|runninggear|shadow/i.test(bucket)) continue;
      for (const part of list) {
        if (mudguardSet.has(part)) continue;
        if (!part.boundingBox) part.computeBoundingBox();
        if (part.boundingBox) hullSupportParts.push({ bucket, part, box: part.boundingBox });
      }
    }
    const axisGap = (a0: number, a1: number, b0: number, b1: number): number =>
      Math.max(0, a0 - b1, b0 - a1);
    const boxAxisGaps = (a: THREE.Box3, b: THREE.Box3): [number, number, number] => [
      axisGap(a.min.x, a.max.x, b.min.x, b.max.x),
      axisGap(a.min.y, a.max.y, b.min.y, b.max.y),
      axisGap(a.min.z, a.max.z, b.min.z, b.max.z),
    ];
    const boxGap = (a: THREE.Box3, b: THREE.Box3): number => Math.hypot(...boxAxisGaps(a, b));
    const guardNodes = liveMudguardParts.map((entry) => {
      if (!entry.part.boundingBox) entry.part.computeBoundingBox();
      const box = entry.part.boundingBox;
      if (!box) throw new Error(`${specId}: mudguard ${entry.label} has no bounds`);
      let directGapM = Infinity;
      let directAxisGapM: [number, number, number] | null = null;
      let supportBucket: string | null = null;
      for (const support of hullSupportParts) {
        const axisGaps = boxAxisGaps(box, support.box);
        const gap = Math.hypot(...axisGaps);
        if (gap < directGapM) {
          directGapM = gap;
          directAxisGapM = axisGaps;
          supportBucket = support.bucket;
        }
      }
      return { ...entry, box, directGapM, directAxisGapM, supportBucket };
    });
    const supported = new Set<number>();
    for (let index = 0; index < guardNodes.length; index++) {
      if (guardNodes[index].directGapM <= MUDGUARD_SEAT_TOLERANCE_M) {
        supported.add(index);
      }
    }
    let changed = true;
    while (changed) {
      changed = false;
      for (let index = 0; index < guardNodes.length; index++) {
        if (supported.has(index)) continue;
        for (const supportIndex of supported) {
          if (boxGap(guardNodes[index].box, guardNodes[supportIndex].box)
              <= MUDGUARD_SEAT_TOLERANCE_M) {
            supported.add(index);
            changed = true;
            break;
          }
        }
      }
    }
    root.userData.mudguardFenderSeats = guardNodes.map((node, index) => ({
      label: node.label,
      bucket: node.bucket,
      supported: supported.has(index),
      directGapM: Number.isFinite(node.directGapM) ? node.directGapM : null,
      directAxisGapM: node.directAxisGapM,
      supportBucket: node.supportBucket,
      toleranceM: MUDGUARD_SEAT_TOLERANCE_M,
    }));
  }

  // 2026-11-04 (owner: wheel dressing has to "be part of and move with the actual wheels"): what a profile laid on a
  // wheel rides it (RunningGearUnit.seatWheelDressing). A hull bucket's part goes whole and before the census and the
  // merge; a profile's own static running-gear mesh (one face-dressing mesh spans every end wheel) gives up the faces
  // that lie on a wheel. A camouflaged bucket's part takes the scheme's wheel paint (the merge's camo projection is the
  // hull's; a turning part cannot carry it); a running-gear bucket's keeps its finish role. Parts with a job of their own
  // (ERA, module visuals, mudguards, lenses, stowage, launchers, damage spans) stay where they are.
  if (P.gear) {
    const gear = P.gear;
    const kept = new Set<THREE.BufferGeometry>([...moduleVisualParts.keys(), ...mudguardParts.map((m) => m.part)]);
    const parts: WheelDressingPart[] = [];
    const home = new Map<WheelDressingPart, string>();
    for (const [bucket, list] of Object.entries(buckets)) {
      const definition = BUCKET_DEF[bucket];
      if (!definition || definition[0] !== 'hullG' || !list.length) continue;
      const matKey = definition[1], camo = CAMO_BUCKETS.has(bucket);
      const material = camo ? mats.wheels ?? mats.hull
        : matKey === 'spareLink' ? mats.spareLink ?? mats.spareTrack : matKey === 'weaponSteel' ? mats.dark : mats[matKey];
      if (!material) continue;
      const appearanceRole = bucket === 'hullRunningGearDark' ? 'gunmetal' : bucket === 'hullRunningGearTrack' ? 'trackSteel'
        : bucket === 'hullRunningGearDetail' || camo ? 'wheelDish' : undefined;
      for (const geometry of list) {
        if (kept.has(geometry) || destructiblePartCluster.has(geometry) || Object.keys(geometry.userData).length) continue;
        const part: WheelDressingPart = { geometry, material, appearanceRole, name: `gearWheelDressing_${bucket}` };
        parts.push(part);
        home.set(part, bucket);
      }
    }
    const statics: THREE.Mesh[] = [];
    hullG.traverse((object) => {
      const mesh = object as THREE.Mesh;
      if (mesh.isMesh && !(mesh as THREE.InstancedMesh).isInstancedMesh && mesh.userData.runningGear === true
        && mesh.userData.runningGearUnitId === undefined && !Array.isArray(mesh.material)) statics.push(mesh);
    });
    const faces = new Map<WheelDressingPart, THREE.Mesh>();
    for (const mesh of statics) {
      // each connected piece (a disc, a ring, a bolt), in the hull frame; seated pieces leave the mesh, the rest stays
      mesh.updateWorldMatrix(true, false);
      const toHull = new THREE.Matrix4().copy(hullG.matrixWorld).invert().multiply(mesh.matrixWorld);
      const flat = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry.clone();
      flat.applyMatrix4(toHull);
      const position = flat.getAttribute('position'), triangles = Math.floor(position.count / 3);
      const parent = Array.from({ length: triangles }, (_, t) => t);
      const find = (t: number): number => { while (parent[t] !== t) t = parent[t] = parent[parent[t]!]!; return t; };
      const firstAt = new Map<string, number>();
      for (let v = 0; v < triangles * 3; v++) {
        const key = `${Math.round(position.getX(v) * 1e4)},${Math.round(position.getY(v) * 1e4)},${Math.round(position.getZ(v) * 1e4)}`;
        const t = (v / 3) | 0, seen = firstAt.get(key);
        if (seen === undefined) firstAt.set(key, t); else parent[find(t)] = find(seen);
      }
      const pieces = new Map<number, number[]>();
      for (let t = 0; t < triangles; t++) {
        const root = find(t), list = pieces.get(root);
        if (list) list.push(t); else pieces.set(root, [t]);
      }
      for (const list of pieces.values()) {
        const piece = new THREE.BufferGeometry();
        for (const [name, attribute] of Object.entries(flat.attributes)) {
          const size = attribute.itemSize, source = attribute.array as Float32Array;
          const array = new Float32Array(list.length * 3 * size);
          list.forEach((t, k) => array.set(source.subarray(t * 3 * size, (t + 1) * 3 * size), k * 3 * size));
          piece.setAttribute(name, new THREE.BufferAttribute(array, size, attribute.normalized));
        }
        const part: WheelDressingPart = { geometry: piece, material: mesh.material as THREE.Material,
          appearanceRole: mesh.userData.appearanceRole as string | undefined, name: `gearWheelDressing_${mesh.name || 'mesh'}` };
        parts.push(part);
        faces.set(part, mesh);
      }
      flat.dispose();
    }
    const rest = new Set(gear.seatWheelDressing(parts));
    for (const part of parts) {
      const bucket = home.get(part);
      if (bucket && !rest.has(part)) buckets[bucket] = buckets[bucket]!.filter((geometry) => geometry !== part.geometry);
    }
    for (const mesh of statics) {
      const left = parts.filter((part) => faces.get(part) === mesh && rest.has(part));
      const total = parts.filter((part) => faces.get(part) === mesh).length;
      if (left.length === total) { for (const part of left) part.geometry.dispose(); continue; }
      mesh.geometry.dispose();
      if (!left.length) { mesh.removeFromParent(); continue; }
      const remaining = mergeAll(left.map((part) => part.geometry));
      remaining.applyMatrix4(new THREE.Matrix4().copy(hullG.matrixWorld).invert().multiply(mesh.matrixWorld).invert());
      mesh.geometry = remaining;
      disposables.push(remaining);
    }
  }
  if (finalPartCensus) for (const [bucket, list] of Object.entries(buckets)) for (const part of list) finalPartCensus(bucket, part);

  yield* coreCheckpoint(coreYield);
  // ---- merge buckets into meshes ----
  const gunYOff = armor.turretPivot[1] + armor.gunPivot[1];
  // The horizon every non-silhouette bucket culls at (mergeBucket).
  const detailLodDistM = geometryQuality === 'low' ? 64 : LOD1_DIST;
  const DIRT_Y: Record<RigGroupKey, number> = {
    hullG: 0, turretG: armor.turretPivot[1], recoilG: gunYOff, gunG: gunYOff,
    barrel0G: gunYOff, barrel1G: gunYOff,
  };
  const mergedBucketParents: Record<RigGroupKey, THREE.Group | undefined> = {
    hullG, turretG, recoilG, gunG,
    barrel0G: barrelGs[0], barrel1G: barrelGs[1],
  };
  const authoredRangesFor = (list: THREE.BufferGeometry[]): AuthoredRange[] => {
    const ranges: AuthoredRange[] = [];
    let vertexOffset = 0;
    for (const part of list) {
      const vertexCount = part.index
        ? part.index.count
        : (part.getAttribute('position')?.count || 0);
      const plateName = destructiblePartCluster.get(part);
      if (plateName && vertexCount > 0) {
        ranges.push({ plateName, start: vertexOffset, count: vertexCount });
      }
      vertexOffset += vertexCount;
    }
    return ranges;
  };
  const recordAuthoredRanges = (
    merged: THREE.BufferGeometry,
    authoredRanges: AuthoredRange[],
  ): void => {
    if (!authoredRanges.length) return;
    const position = merged.getAttribute('position');
    for (const range of authoredRanges) {
      const cluster = destructibleClusters.get(range.plateName);
      if (!cluster || !position || range.start + range.count > position.count) {
        throw new Error(`${specId}: invalid destructible ERA range ${range.plateName}`);
      }
      const first = range.start * position.itemSize;
      const last = (range.start + range.count) * position.itemSize;
      cluster.ranges.push({
        position,
        start: range.start,
        count: range.count,
        original: position.array.slice(first, last),
      });
    }
  };
  // VEH-13: the merged mesh keeps the vertex spans of parts whose seat role differs from their bucket's (grilles, ERA,
  // launchers, registered spare links), so the decor's spare-link seats read them after the merge (decorations.ts).
  const seatRoleRangesFor = (bucket: string, list: THREE.BufferGeometry[]): Array<{ start: number; count: number; role: SeatRole }> => {
    const ranges: Array<{ start: number; count: number; role: SeatRole }> = [];
    const base = seatRoleForBucket(bucket);
    let vertexOffset = 0;
    for (const part of list) {
      const count = part.index ? part.index.count : (part.getAttribute('position')?.count || 0);
      const role = seatRoleForPart(bucket, part, isEraPart(part));
      if (role !== base && count) ranges.push({ start: vertexOffset, count, role });
      vertexOffset += count;
    }
    return ranges;
  };
  // 2026-10-30 (owner: "for tanks like griffin, dont allow decorations to be on the missile pods"): the merged mesh
  // keeps the vertex spans of its missile-rack stock (weaponAssembly's parts), so the decor keeps its pieces off every
  // launcher (decorations.ts launcherKeepOut). A smoke bank shares the 'launcher' seat role, so the role cannot say it.
  // 267 (Main 2026-10-31): the same for stowage (profiles/stowagePart.ts), which the geometry gate's body leaves out.
  // A test that answers a string records it as the span's kind (stowagePart's kinds).
  const partRangesFor = (list: THREE.BufferGeometry[], test: (part: THREE.BufferGeometry) => unknown): Array<{ start: number; count: number; kind?: string }> => {
    const ranges: Array<{ start: number; count: number; kind?: string }> = [];
    let vertexOffset = 0;
    for (const part of list) {
      const count = part.index ? part.index.count : (part.getAttribute('position')?.count || 0);
      const found = test(part);
      if (found && count) ranges.push({ start: vertexOffset, count, ...(typeof found === 'string' ? { kind: found } : {}) });
      vertexOffset += count;
    }
    return ranges;
  };
  const combatHitboxRoleForBucket = (bucket: string): string => {
    if (bucket === 'hull' || bucket === 'turret' || bucket === 'hullGun'
        || bucket === 'hullCupola' || bucket === 'turretCupola'
        || bucket === 'hullHatch' || bucket === 'turretHatch') return 'armor';
    if (bucket === 'hullExternalArmor' || bucket === 'turretExternalArmor') return 'externalArmor';
    if (bucket === 'hullEquipment' || bucket === 'turretEquipment'
        || bucket === 'turretPermanentMarkingSurface') return 'equipment';
    return 'nonArmor';
  };
  const tagMergedBucket = (bucket: string, mesh: THREE.Mesh): void => {
    mesh.name = bucket;
    mesh.userData.combatHitboxRole = combatHitboxRoleForBucket(bucket);
    if (bucket === 'hullFixedPaintedBodywork') mesh.userData.appearanceRole = 'armorPaint';
    if (bucket === 'hullCupola' || bucket === 'turretCupola'
        || bucket === 'hullHatch' || bucket === 'turretHatch') {
      mesh.userData.combatHitboxPart = bucket.endsWith('Hatch') ? 'hatch' : 'cupola';
    }
    if (bucket === 'hullOpenLattice' || bucket === 'hullOpenLatticeDark'
        || bucket === 'turretOpenLattice' || bucket === 'turretOpenLatticeDark') {
      mesh.userData.continuityRole = 'open-lattice';
    }
    if (bucket === 'hullTrackGuardL' || bucket === 'hullTrackGuardR') {
      mesh.userData.trackGuard = true;
      mesh.userData.appearanceRole = 'armorPaint';
    }
    if (bucket === 'hullRunningGearDark' || bucket === 'hullRunningGearDetail'
        || bucket === 'hullRunningGearTrack') {
      mesh.userData.runningGear = true;
      mesh.userData.appearanceRole = bucket === 'hullRunningGearDetail'
        ? 'wheelDish' : bucket === 'hullRunningGearTrack' ? 'trackSteel' : 'gunmetal';
    }
    if (/track|tread/i.test(bucket)) mesh.userData.trackBucket = bucket;
    mesh.castShadow = mesh.receiveShadow = true;
  };
  // 2026-10-11 (fleet-weapons lane, round 4; waves 386/392's critics on the Sabra Mk 2's cheek covers: "a translucent,
  // glass-like sheet with bolt heads"): a plate laid on the armour projects the same world-scale camouflage as the face
  // beneath it, so only its edges showed and the plate read as glass over the pattern. A part may shift its projection
  // (userData.camoUvOffset, in camouflage-tile units) after the shared box projection; rendered builds only.
  const shiftPartCamouflage = (list: THREE.BufferGeometry[], merged: THREE.BufferGeometry): void => {
    const uv = merged.getAttribute('uv');
    if (!uv) return;
    let offset = 0, shifted = false;
    for (const part of list) {
      const count = part.index ? part.index.count : (part.getAttribute('position')?.count || 0);
      const shift = part.userData.camoUvOffset as readonly [number, number] | undefined;
      if (shift) {
        for (let i = offset; i < offset + count && i < uv.count; i++) uv.setXY(i, uv.getX(i) + shift[0], uv.getY(i) + shift[1]);
        shifted = true;
      }
      offset += count;
    }
    if (shifted) uv.needsUpdate = true;
  };
  const mergeBucket = (bucket: string, list: THREE.BufferGeometry[]): void => {
    if (!list.length) return;
    const [parentKey, matKey] = BUCKET_DEF[bucket];
    const authoredRanges = authoredRangesFor(list);
    prepareVehicleNightLensParts(list);
    const merged = mergeAll(list);
    // Non-rendering consumers retain geometry, not this temporary paint.
    // Static wrecks replace both UVs and vertex colors in their final bake;
    // keep the rendered/inspection path unchanged.
    if (!geometryOnly && CAMO_BUCKETS.has(bucket)) {
      // Round 35 (owner 2026-09-21: "the look of identical camos looks completely different if you switch between
      // tanks"): every hull projects the shared camo tile at ONE density, so a pattern's blotches cover the same
      // world metres on every vehicle; the recipe's camoScale only shapes the paint (camoWorldScale.ts).
      // 2026-10-11 (r4c): the axis per triangle from its face normal (faceBoxUV). Rounded boxes' bevel normals are
      // blended, so a per-vertex axis landed one triangle's corners on different projections and the mips smeared the
      // pattern to one flat darker tone on 165 hulls (the T-90AM's "second hull"); camo now stays crisp to every edge.
      faceBoxUV(merged, CAMO_UV_REPEATS_PER_M);
      // a later edit of this surface's vertices re-projects what it moved (the turret seat: reprojectMovedFaceBoxUV)
      merged.userData.camoFaceProjection = CAMO_UV_REPEATS_PER_M;
      if (CAMO_THIN_PART_PROJECTION_IDS.has(specId)) thinPartBoxUV(list, merged, CAMO_UV_REPEATS_PER_M);
      shiftPartCamouflage(list, merged);
      bakeDirt(merged, DIRT_Y[parentKey], bucket === 'hull' || bucket === 'hullGun' ? 1 : 0.5,
        !!spec.visual.bakeDirtDeckEq);
      if (usesSharedMaterialTextures) ditherPaintTone(merged);
    }
    if (usesSharedMaterialTextures) relaxFlatFans(merged);
    recordAuthoredRanges(merged, authoredRanges);
    const seatRanges = seatRoleRangesFor(bucket, list);
    const rackRanges = partRangesFor(list, (part) => part.userData.weaponStock?.module === 'missileRack');
    const stowageRanges = partRangesFor(list, (part) => part.userData.stowage);
    const namedPartRanges = partRangesFor(list, (part) => part.userData.namedPart);
    weaponDamage.bind(list, merged);
    const station=list[0]?.userData.auxiliaryStation as {name:string;stage:string}|undefined;
    equipmentDamage.bindMerged(list, merged, parentKey === 'hullG' ? 'hull' : parentKey === 'turretG' ? 'turret' : '',
      station ? 'equipment' : combatHitboxRoleForBucket(bucket));
    disposables.push(merged);
    // weapon steel exists on rendered builds only (geometry-only and receipt builds keep the hardware gunmetal)
    // (the M242 family's main barrel is bare steel too: weaponFinish.ts mainBarrelIsWeaponSteel)
    const weaponSteel = matKey === 'weaponSteel' || (station && matKey === 'dark')
      || (bucket === 'gun' && mainBarrelIsWeaponSteel(specId)) ? mats.weaponSteel : undefined;
    if (weaponSteel) prepareWeaponFinishGeometry(merged, boxUV);
    // issue stowage (cans) grouped apart on rendered builds only (the grouping key below): the army's drab, not the tint
    const issueDrab = mats.ammoDrab && list.every((part) => part.userData.issueDrab) ? mats.ammoDrab : undefined;
    if (issueDrab) {
      prepareWeaponFinishGeometry(merged, boxUV);
      paintAmmoVertexColours(merged, issueDrab, false);
    }
    const mesh = new THREE.Mesh(merged, issueDrab ?? weaponSteel ?? (matKey === 'weaponSteel' ? mats.dark
      : matKey === 'spareLink' ? mats.spareLink ?? mats.spareTrack : mats[matKey]));
    tagMergedBucket(bucket, mesh);
    if (seatRanges.length) mesh.userData.seatRoleRanges = seatRanges;
    if (rackRanges.length) mesh.userData.missileRackRanges = rackRanges;
    if (stowageRanges.length) mesh.userData.stowageRanges = stowageRanges;
    if (namedPartRanges.length) mesh.userData.namedPartRanges = namedPartRanges;
    // A merged material bucket can contain live equipment mixed with trim.
    // Retain its exact stock without splitting/rebuilding damage-bound ranges.
    if (authoredRanges.length || /OpenLattice/.test(bucket) || list.some(part =>
      part.userData.weaponStock || part.userData.smokeAperture
      || part.userData.openSmokeAperture || part.userData.vehicleNightLens)) {
      mesh.userData.combatVisibility = true;
    }
    const paintSourceBucket = materialOnlyPaintSourceBucket(list);
    if (paintSourceBucket) {
      mesh.userData.materialOnlyPaintMigration = true;
      mesh.userData.materialOnlyPaintSourceBucket = paintSourceBucket;
    }
    const parent:THREE.Object3D|undefined = mergedBucketParents[parentKey];
    if(station && parent){
      mesh.name=station.name+'_'+station.stage+'_'+bucket;
      mesh.userData.surfaceMarkupSelectable=true;
      mesh.userData.combatHitboxRole='equipment';
      delete mesh.userData.combatHitboxPart;
      const owner=parent, mount=root.getObjectByName(station.name);
      if(!mount)throw new Error('Missing auxiliary station '+station.name);
      const target=station.stage==='yaw'?mount:mount.getObjectByName(station.stage==='recoil'?'auxiliaryWeaponRecoil':'auxiliaryWeaponPitch')!;
      root.updateMatrixWorld(true);
      const toStation=new THREE.Matrix4().copy(target.matrixWorld).invert().multiply(owner.matrixWorld);
      merged.applyMatrix4(toStation);
      // (release 227) a station's own lamp (the Zubr II's illuminator) emits from where its lens now lies: the emitter
      // frame follows the merged stock into the station's stage
      registerVehicleNightLensMesh(mesh, list, toStation);
      target.add(mesh);return;
    }
    registerVehicleNightLensMesh(mesh, list);
    if (!parent) throw new Error(`${specId}: bucket ${bucket} requires authored twin barrels`);
    let spanStart = 0;
    for (const part of list) {
      if (eraBoundParts.has(part)) eraPartSpans.set(part, { mesh, start: spanStart, built: merged.getAttribute('position') });
      const partCount = part.index ? part.index.count : (part.getAttribute('position')?.count || 0);
      eraSeat.merged(mesh, part, spanStart, partCount);
      spanStart += partCount;
    }
    // (264c) a part flagged rangeSilhouette merges apart (the grouping key below) and stays past LOD1 like the shells;
    // installProceduralShadowProxies joins its hull into its owner's proxy
    if (list.every((part) => part.userData.rangeSilhouette)) mesh.userData.rangeSilhouette = true;
    if (LOD0_KEEP.has(bucket) || mesh.userData.rangeSilhouette) parent.add(mesh);
    else lodWrap(parent, mesh, detailLodDistM);
  };
  // 274: the guarded hull parts still in their buckets, boxed before the buckets merge (ringZoneGuard.ts)
  if (geometryReceipt && ringZoneGuarded.size) {
    const live = new Set(Object.values(buckets).flat());
    ringZoneParts = [...ringZoneGuarded].filter(([part]) => live.has(part)).map(([part, bucket]) => ringZonePart(bucket, part));
  }
  const stationKey=(part:THREE.BufferGeometry):string=>{
    const station=part.userData.auxiliaryStation;
    return station?station.name+':'+station.stage:'';
  };
  // rendered builds draw issue stowage in its own drab mesh per bucket; receipt builds keep their grouping exactly
  const issueDrabKey=(part:THREE.BufferGeometry):string=>mats.ammoDrab&&part.userData.issueDrab?':issue-drab':'';
  // (264c) an opt-in silhouette part (userData.rangeSilhouette) merges in a mesh of its own, so the parts beside it in its
  // bucket keep their LOD and their shadow
  const rangeSilhouetteKey=(part:THREE.BufferGeometry):string=>part.userData.rangeSilhouette?':range-silhouette':'';
  // a sight's armoured frame merges into a painted mesh its owner already draws; frames that would open a mesh of their
  // own (a remote station without painted detail) stay glass in the pane's own mesh instead of costing a draw call, so
  // that pane keeps its whole authored face (fleet lane round 1)
  for (const [bucket, list] of Object.entries(buckets)) {
    const painted=new Set(list.filter((part)=>!part.userData.glassSurround).map(stationKey));
    const kept=list.filter((part)=>{
      const paneBucket=part.userData.glassSurround as string|undefined;
      if(!paneBucket||painted.has(stationKey(part)))return true;
      (buckets[paneBucket]||(buckets[paneBucket]=[])).push(part);
      return false;
    });
    if(kept.length!==list.length)buckets[bucket]=kept;
  }
  for (const [bucket, list] of Object.entries(buckets)) {
    const groups=new Map<string,THREE.BufferGeometry[]>();
    for(const part of list){
      const key=stationKey(part)+issueDrabKey(part)+rangeSilhouetteKey(part);
      const group=groups.get(key)??[];group.push(part);groups.set(key,group);
    }
    for(const group of groups.values())mergeBucket(bucket,group);
  }
  const coreBindMergeFinishedAt = coreClock();
  yield* coreCheckpoint(coreYield);

  // ---- ERA bricks (t90am) ----
  let eraMesh: THREE.InstancedMesh<THREE.BufferGeometry, THREE.Material> | null = null;
  const eraLocal: Array<THREE.InstancedMesh<THREE.BufferGeometry, THREE.Material>> = [];
  try {
    if (eraPlacements.length) {
      // crisp flat Relikt tile — the rounded 0.1-deep brick read as rows of
      // pills on the glacis (r7); real tiles are shallow sharp-edged slabs
      const brick = new THREE.BoxGeometry(0.28, 0.13, 0.07);
      // mats.hull uses vertexColors — give the shared brick a neutral color attr
      brick.setAttribute('color', new THREE.BufferAttribute(
        new Float32Array(brick.attributes.position.count * 3).fill(1), 3));
      disposables.push(brick);
      // Split hull-frame vs turret-frame bricks into two instanced meshes.
      for (const turretLocal of [false, true]) {
        const items = eraPlacements.filter((e) => e.turretLocal === turretLocal);
        if (!items.length) continue;
        const im = new THREE.InstancedMesh(brick, mats.hull, items.length);
        im.castShadow = im.receiveShadow = true;
        items.forEach((e, i) => { e._mesh = im; e._index = i; });
        (turretLocal ? turretG : hullG).add(im);
        eraLocal.push(im);
        if (!eraMesh) eraMesh = im;
      }
      seatEraBricks(eraPlacements, eraLocal, armor);
    }
    root.userData.eraClusterNames = Object.freeze([
      ...new Set([...eraClusters.keys(), ...destructibleClusters.keys()]),
    ].sort());
    root.userData.eraClusterOwners = Object.freeze(Object.fromEntries(
      [...destructibleClusterOwners.entries()].sort(([a], [b]) => a.localeCompare(b))),
    );
    if (typeof P.postAssemble === 'function') {
      P.postAssemble({ root, hullG, turretG, gunG, recoilG });
    }
    // The turret seated over the deck round its ring (2026-10-22; the owner: "make sure all tank turrets are clear of hulls
    // ... and have a proper turret ring/attachment area"), from the calibration's ring receipt (turretSeatRace.ts). Here,
    // on the finished armour: the markings' solver, a suit and the decor all lay against the seated turret. A seated mesh
    // draws its own copy of its geometry: an ERA cluster's vertex spans follow the copy and keep its seated corners as the
    // ones a reset restores (else a hit cassette on a seated turret stayed drawn, and a reset laid the built corners back),
    // and so do the equipment lids' and the weapon stock's damage ranges.
    // 253: the seat lifts a camo surface's low corners after faceBoxUV projected them; the camo follows the lifted corner.
    // 279: the spans over a seated geometry follow its copy, whether the seat moved its corners (onSeated) or split its
    // foot faces (onSplit: built vertices kept at their indices, so every span keeps its vertices); the split never cuts a
    // face a span holds (protectedSpans), and a span left on a split's built buffers fails the build
    const followSeat = (built: THREE.BufferGeometry, seated: THREE.BufferGeometry): void => {
      const was = built.getAttribute('position'), now = seated.getAttribute('position');
      for (const cluster of destructibleClusters.values()) {
        for (const range of cluster.ranges) {
          if (range.position !== was) continue;
          range.position = now;
          range.original = now.array.slice(range.start * now.itemSize, (range.start + range.count) * now.itemSize);
        }
      }
      equipmentDamage.follow(built, seated);
      weaponDamage.follow(built, seated);
    };
    // a moved copy's camo is projected again over its moved faces, and every span follows it
    const followMoved = (built: THREE.BufferGeometry, seated: THREE.BufferGeometry): void => {
      const camoScale = built.userData.camoFaceProjection as number | undefined;
      if (camoScale) reprojectMovedFaceBoxUV(built, seated, camoScale, (built.userData.camoUvRemap as CamoUvRemap | undefined) ?? null);
      followSeat(built, seated);
    };
    // 279 (era-seat): contact first, on the build as merged; the turret seat then runs as in 278 over every cassette
    eraSeat.classify(root, { hullG, turretG, gunG });
    const splitBuilt: THREE.BufferGeometry[] = [], splitCopies: THREE.BufferGeometry[] = [];
    seatTurretOverDeck({ specId, hullG, turretG, gunG, disposables, gunPitchDeg: [spec.gunDepressionDeg, spec.gunElevationDeg], onSeated: followMoved,
    footFit: turretFootFitFor(specId, geometryQuality, turretFootFit ?? undefined),
    protectedSpans: (geometry) => {
      const position = geometry.getAttribute('position'), spans: [number, number][] = [];
      for (const cluster of destructibleClusters.values()) for (const range of cluster.ranges) if (range.position === position) spans.push([range.start, range.count]);
      return [...spans, ...equipmentDamage.spansOf(geometry), ...weaponDamage.spansOf(geometry)];
    }, onSplit: (built, split) => {
      followSeat(built, split);
      // 279 (slab-mirror): the split copy draws its own slab table over the quads the split left whole (own userData)
      const slabQuads = splitSlabQuadTable(built, split);
      if (slabQuads) { split.userData = { ...built.userData }; setSlabTable(split, slabQuads); }
      splitBuilt.push(built); splitCopies.push(split);
    } });
    if (splitBuilt.length) {
      const stale = staleSeatSpans(splitBuilt, [...destructibleClusters.values()].flatMap((cluster) => cluster.ranges.map((range) => range.position)),
        (geometry) => equipmentDamage.holds(geometry) || weaponDamage.holds(geometry));
      if (stale) throw new Error(`${specId}: the turret seat's split left ${stale} span(s) on the built buffers it replaced`);
      if (geometryReceipt) {
        turretSeatSplitBuilt.set(turretG, splitBuilt);
        // the spans that followed onto the split copies, per owner, with each lid's centre (the copy's frame) and each
        // weapon module, so a receipt can damage them (tools/turret-foot-fit.selftest.mjs)
        const copies = new Set(splitCopies.map((geometry) => geometry.getAttribute('position')));
        const centre = (geometry: THREE.BufferGeometry, [start, count]: readonly [number, number]): [number, number, number] => {
          const p = geometry.getAttribute('position'), c: [number, number, number] = [0, 0, 0];
          for (let i = start; i < start + count; i++) { c[0] += p.getX(i) / count; c[1] += p.getY(i) / count; c[2] += p.getZ(i) / count; }
          return c;
        };
        turretG.userData.turretSeatSplitSpans = {
          era: [...destructibleClusters.values()].flatMap((cluster) => cluster.ranges).filter((range) => copies.has(range.position)).length,
          equipment: splitCopies.reduce((n, geometry) => n + equipmentDamage.spansOf(geometry).length, 0),
          weapon: splitCopies.reduce((n, geometry) => n + weaponDamage.spansOf(geometry).length, 0),
          equipmentAt: splitCopies.flatMap((geometry) => equipmentDamage.spansOf(geometry).map((span) => centre(geometry, span))),
          weaponModules: [...new Set(splitCopies.flatMap((geometry) => weaponDamage.modulesOf(geometry)))],
        };
      }
    }
    // 279 (slab-mirror; Main's ruling): the last per-vertex warp is done, so each twisted slab quad whose mirror twin is
    // drawn along the other diagonal takes the convex split with it (slabDiagonalSettle.ts), before the ring-zone check
    // and the ERA binding below read the drawn skin (the Challenger 2E's cheek cassettes stood 7-14 mm deeper on the L).
    // A settled mesh draws its own copy, as a seated one does: the camo re-projects what moved (`sourceOf` maps each copied
    // vertex to the built one it came from) and the spans follow the copy. A foot-split copy reads its own table (onSplit
    // above), which skips every quad the split cut.
    // The geometry a settled mesh drew before is released when this build owns it and no mesh draws it any more (the
    // settle runs before the first frame: it never reached the GPU, only the heap).
    if (slabDiagonalSettle) {
      const census = settleSlabDiagonals(root, disposables, (built, settled, sourceOf) => {
        const camoScale = built.userData.camoFaceProjection as number | undefined;
        if (camoScale) reprojectMovedFaceBoxUV(built, settled, camoScale, (built.userData.camoUvRemap as CamoUvRemap | undefined) ?? null, sourceOf);
        followSeat(built, settled);
        const owned = disposables.indexOf(built);
        let drawn = false;
        root.traverse((object) => { if ((object as THREE.Mesh).geometry === built) drawn = true; });
        if (owned >= 0 && !drawn) { disposables.splice(owned, 1); built.dispose(); }
      });
      if (census.pairs.length) root.userData.slabDiagonalSettle = Object.freeze({ pairs: census.pairs.length });
    }
    // 279 (era-seat): after the settle (the last per-vertex warp), each cassette off every drawn surface behind it is seated
    // on it from as built, or drawn exactly as the 278 path draws it (eraCassetteSeat.ts), before the ring-zone check, the
    // ERA binding and the anatomy read the drawn skin
    const eraSeatCensus = eraSeat.seat(root, disposables, followMoved, followSeat);
    if (eraSeatCensus) root.userData.eraSeat = Object.freeze(eraSeatCensus);
    // 274: hull kit standing over the seated turret's foot, named for the turret-deck gate (ringZoneGuard.ts)
    if (ringZoneParts.length) {
      const violations = ringZoneViolations({ specId, hullG, turretG, gunG, parts: ringZoneParts });
      if (violations.length) hullG.userData.ringZoneViolations = violations;
      ringZoneParts = [];
    }
    // Battles consume checked anatomy and the live clusters above; static
    // wrecks retain baked geometry. Both can omit this authoring-only audit.
    // Preserve the default for workshop, Gallery and anatomy/release callers.
    // 251: fitted after the seat, against the skin each part is drawn with (drawnEraParts), so the generated anatomy's ERA
    // faces stand on a seated cassette's lifted edge, not 94 mm under it (the T-90M's turret_era_L/R).
    if (eraVisualBindingReceipt) {
      const receiptPlates = (owner: VehicleOwner) => {
        const exactZones = new Map<string, boolean>();
        return gameplayEraByOwner[owner].filter((plate) => {
          if (exactZones.has(plate.name)) return !exactZones.get(plate.name);
          const parts = eraBoundPartsByPlate.get(plate.name) || [];
          const exact = parts.length > 0 && createEraSurfaceFrame(plate) !== null && parts.every(
            (part) => part.userData.eraHitFaceVertexStarts != null,
          );
          exactZones.set(plate.name, exact);
          return true;
        }).map((plate) => ({ owner, plate }));
      };
      if (eraBindingPlant) turretG.scale.multiply(new THREE.Vector3(...eraBindingPlant.turretScale));
      root.userData.eraVisualBindingReceipt = Object.freeze({
        revision: 'canonical-gameplay-era-binding-r1',
        // Generated anatomy expands a canonical zone into many same-name hit
        // faces. Fully annotated zones already collect every native facet in
        // one pass; emit/cache that complete result once per owner and name.
        // Legacy or mixed zones keep every row and its authored fitting frame:
        // different plate normals can legitimately change their PCA result.
        plates: Object.freeze(([
          ...receiptPlates('hull'),
          ...receiptPlates('turret'),
        ]).map(({ owner, plate }) => {
          const binding = eraVisualBindings.get(plate.name);
          const registeredOwner = destructibleClusterOwners.get(plate.name) || null;
          return Object.freeze({
            name: plate.name,
            owner,
            registered: root.userData.eraClusterNames.includes(plate.name),
            registeredOwner,
            ownerMatches: registeredOwner === owner,
            partCount: layeredEraPartsByCluster.get(plate.name) || 0,
            cassetteCount: layeredEraCassetteCounts.get(plate.name) || 0,
            automaticPartCount: binding?.automaticPartCount || 0,
            visualSectors: Object.freeze([...(binding?.visualSectors || [])].sort()),
            maximumSeatDistanceM: binding ? binding.maximumSeatDistanceM : null,
            fittedSurfaces: fittedEraSurfaces(plate, owner),
          });
        })),
      });
    }
  } finally { wholeEraFitReuse.close(); }
  if (destructibleClusters.size || visualEraPartsByCluster.size) {
    const owners = new Set<VehicleOwner>();
    if ((buckets.hullExternalArmor || []).length) {
      owners.add('hull');
    }
    if ((buckets.turretExternalArmor || []).length) {
      owners.add('turret');
    }
    const visualSectors = [...visualEraPartsByCluster.keys()].sort();
    const finishSectors = [...new Set([...root.userData.eraClusterNames, ...visualSectors])].sort();
    const partsBySector: Array<[string, number]> = [
      ...layeredEraPartsByCluster.entries(),
      ...[...visualEraPartsByCluster.entries()].map(
        ([name, { count }]): [string, number] => [name, count]),
    ];
    // Automatically bound native cassettes remain members of their authored
    // visual sector while also joining a canonical gameplay plate. Count the
    // underlying geometry once in the finish receipt; summing both semantic
    // maps would falsely report every bound body/cover twice.
    const authoredEraParts = new Set<THREE.BufferGeometry>([
      ...destructibleEraParts
        .filter(({ owner, part }) => liveExternalParts[owner].has(part))
        .map(({ part }) => part),
      ...visualEraParts
        .filter(({ owner, part }) => liveExternalParts[owner].has(part))
        .map(({ part }) => part),
    ]);
    root.userData.eraFinishReceipt = Object.freeze({
      revision: 'fleet-layered-vehicle-scale-camo-r1',
      sectors: Object.freeze(finishSectors),
      gameplaySectors: root.userData.eraClusterNames,
      visualSectors: Object.freeze(visualSectors),
      owners: Object.freeze([...owners].sort()),
      camoProjection: 'vehicle-scale-box-uv',
      bodyAndCoverUseVehiclePaint: true,
      semanticBucket: 'externalArmor',
      staticMergedProtection: true,
      maximumDrawBuckets: owners.size,
      perFrameWork: false,
      authoredParts: authoredEraParts.size,
      layeredCassettes: [...layeredEraCassetteCounts.values()].reduce((sum, count) => sum + count, 0),
      partsBySector: Object.freeze(Object.fromEntries(
        partsBySector.sort(([a], [b]) => a.localeCompare(b)))),
    });
  }

  // Equipment laid against the finished armour (a camouflage suit or field net) is built after the core, in slices of its
  // own, against the vehicle exactly as it stands here (runDeferredAssembly).
  // 2026-10-21 (the M1A1 Abrams FEP's marking row, stale since the deferral): the live marking solver below measures
  // the vehicle the game shows, its suit included, so a solver build lays the suit here, where the parity receipts
  // prove it builds exactly what the deferred slices build. Deferred, the solver saw a bare hull: the FEP's insignia,
  // whose recorded clear count includes the ULCANS drape, could not stand, and its re-search took a seat that the
  // vehicleMarkings audit reads 2/9 on the finished build.
  const deferredAssembly = P.afterAssemble.splice(0);
  if (opts.assemblyInCore === true || solveMarkingSeats) {
    for (const step of deferredAssembly.splice(0)) {
      const work = step({ root, hullG, turretG, gunG, recoilG }) as Generator<void, void, void> | undefined;
      if (work) for (let next = work.next(); !next.done; next = work.next()) { /* the whole step, here */ }
    }
  }
  const assembledChildren = deferredAssembly.length ? captureAssemblyChildren(root) : null;
  yield* coreCheckpoint(coreYield);

  // ---- physically seated vehicle markings ----
  // Resolve these after all profile-owned regrouping so the support ray sees
  // the final armor position. A per-ID surface profile supplies any missing
  // national insignia/designation; historical builder decals are retained
  // only when they can be re-seated on their selected articulation owner.
  const verifiedMarkingSeats = solveMarkingSeats ? null : vehicleMarkingSeats(spec.id);
  if (verifiedMarkingSeats) {
    const checkedSeats: VerifiedMarkingSeat[] = [];
    for (const seat of verifiedMarkingSeats) {
      if (!isVerifiedMarkingSeat(seat)) {
        throw new Error(`Invalid vehicle marking seat contract for ${spec.id}`);
      }
      checkedSeats.push(seat);
    }
    applyVerifiedVehicleMarkingSeats(marking, decals, checkedSeats);
    root.userData.markingSeatPath = 'generated';
  } else {
    root.updateMatrixWorld(true);
    // a re-solve (the generator) keeps the seats that still read as recorded (netting-225 seat stability)
    finalizeVehicleMarkingSeats(spec, marking, decals, root, hullG, turretG,
      solveMarkingSeats ? vehicleMarkingSeats(spec.id) : null);
    root.userData.markingSeatPath = 'surface-solver';
  }
  const decalGeo = new THREE.PlaneGeometry(1, 1);
  disposables.push(decalGeo);
  const decalMeshes: VehicleMesh[] = [];
  let proceduralShadowSources: THREE.Mesh[] = [];
  // 243: each seated marking is painted on the armour under it (markingFilm.ts); the flat quad stays only where no
  // armour under the seat faces it (a seat on a suit built after the core)
  root.updateMatrixWorld(true);
  const markingSurfaces = { hull: vehicleMarkingSurfaces(hullG, 'hull', spec.id),
    turret: vehicleMarkingSurfaces(turretG, 'turret', spec.id) };
  for (const d of decals) {
    const owner = d.parent === 'turret' ? turretG : hullG;
    const film = d.surfaceSupported && d.quaternion
      ? markingFilmGeometry(markingSurfaces[d.parent === 'turret' ? 'turret' : 'hull'], owner,
        new THREE.Vector3(d.pos[0], d.pos[1], d.pos[2]), d.quaternion, d.size)
      : null;
    if (film) disposables.push(film);
    const mesh = new THREE.Mesh(film ?? decalGeo, mats.decal(d.kind, d.text));
    mesh.userData.markingFilm = film !== null;
    // the seat's footprint in this draw's frame (the unit quad the film is cut to): receipts read the paint's extent here
    mesh.userData.markingFootprints = [{ center: [0, 0, 0], u: [1, 0, 0], v: [0, 1, 0] }];
    mesh.name = `vehicleMarking_${d.kind}`;
    mesh.userData.vehicleMarking = true;
    mesh.userData.markingCode = marking.markingCode;
    mesh.userData.markingKind = d.kind;
    mesh.userData.surfaceSupported = d.surfaceSupported === true;
    mesh.userData.supportGapM = d.supportGapM ?? null;
    mesh.userData.surfaceMesh = d.surfaceMesh || null;
    mesh.userData.markingAnchorProfile = d.anchorProfile || null;
    mesh.userData.surfaceOwner = d.parent === 'turret' ? 'turret' : 'hull';
    mesh.userData.visibilitySamples = d.visibilitySamples ?? null;
    mesh.userData.visibilityClearSamples = d.visibilityClearSamples ?? null;
    mesh.userData.visibilityRatio = d.visibilityRatio ?? null;
    mesh.userData.maximumSurfaceErrorM = d.maximumSurfaceErrorM ?? null;
    mesh.userData.visibilityVerified = d.visibilityVerified === true;
    mesh.scale.setScalar(d.size);
    mesh.position.set(d.pos[0], d.pos[1], d.pos[2]);
    if (d.quaternion) mesh.quaternion.copy(d.quaternion);
    else mesh.rotation.set(d.rotX, d.rotY, d.rotZ, 'ZYX');
    mesh.castShadow = false;
    (d.parent === 'turret' ? turretG : hullG).add(mesh);
    decalMeshes.push(mesh);
  }

  if (geometryReceipt) {
    root.userData.shadowReplacementReceipt = measureNearShadowCasterWork([hullG, turretG]);
  }
  proceduralShadowSources = installProceduralShadowProxies(
    spec, hullG, turretG, gunG, recoilG, disposables, P.additionalShadowSources);
  // Round 28: the armour and running gear a NEAR hull casts instead of its proxies (nearVehicleShadowDetail.ts)
  markVehicleShadowDetail(root, {
    detail: collectNearShadowDetail([hullG, turretG, gunG, recoilG]),
    proxies: proceduralShadowSources,
  });

  // ---- anchors ----
  const muzzle = new THREE.Object3D();
  muzzle.name = 'rig_muzzle';
  const muzzleAxisY = P.muzzleAxisY ?? 0;
  if (!Number.isFinite(muzzleAxisY) || Math.abs(muzzleAxisY) > 0.25) {
    throw new RangeError('muzzleAxisY must be a finite recoil-frame height within 0.25 m of the gun axis');
  }
  if (muzzleAxisY !== 0 && (P.physicalMuzzleBore || authoredMuzzles.length)) {
    throw new Error('muzzleAxisY seats one centred tube: it cannot be combined with a physical bore or twin muzzles');
  }
  muzzle.position.set(0, muzzleAxisY, P.muzzleZ);
  recoilG.add(muzzle);
  // Fleet physical bores preserve verified authored interiors. Legacy solid
  // tips are opened at their measured terminal face, with an inward wall and
  // recessed backstop. Old rim/disc helpers provide seating datums only:
  // retaining their front masks would cap the aperture or cause z-fighting.
  root.updateMatrixWorld(true);
  const muzzleWorld = recoilG.localToWorld(new THREE.Vector3(0, muzzleAxisY, P.muzzleZ));
  const authoredRims: THREE.Object3D[] = [];
  const authoredDiscs: THREE.Object3D[] = [];
  const legacyTipDots: THREE.Object3D[] = [];
  root.traverse((object) => {
    if (object.name === 'muzzleBoreShadowRim') authoredRims.push(object);
    else if (object.name === 'muzzleBoreShadowDisc') authoredDiscs.push(object);
    else if (object.name === 'muzzleTipShadowDot') legacyTipDots.push(object);
  });
  const nearestMuzzlePart = (parts: THREE.Object3D[]): THREE.Object3D | null => parts
    .map((part) => ({
      part,
      distance: part.getWorldPosition(new THREE.Vector3()).distanceToSquared(muzzleWorld),
    }))
    .sort((a, b) => a.distance - b.distance)[0]?.part || null;
  const authoredRim = nearestMuzzlePart(authoredRims);
  const authoredBore = nearestMuzzlePart(authoredDiscs);
  for (const part of [...authoredRims, ...authoredDiscs]) {
    part.visible = false;
    part.userData.cannonBorePrimaryPart = false;
    part.userData.cannonBoreSuppressed = true;
  }
  // Some transitional profiles put the MG-scale shadow-dot helper directly
  // on the main-gun centerline (notably Type 99A/VT-4A1). Keep true coax/MG
  // dots, but suppress a dot close enough to the main muzzle axis/plane that
  // it would cap and occlude the measured fleet throat.
  for (const dot of legacyTipDots) {
    const local = muzzle.worldToLocal(dot.getWorldPosition(new THREE.Vector3()));
    if (Math.hypot(local.x, local.y) > 0.045 || Math.abs(local.z) > 0.25) continue;
    dot.visible = false;
    dot.userData.cannonBoreSuppressed = true;
  }
  const physicalBore = P.physicalMuzzleBore;
  if (physicalBore && authoredMuzzles.length) {
    throw new Error('Physical muzzle-bore declarations currently require one centered barrel');
  }
  // Owner 2026-09-23 (M60A2 bore follow-up): a declared mouth is a drawn true bore, never a
  // measured recess, so it cannot share a mouth with a physical bore contract.
  const declaredMouth = P.muzzleMouth ?? null;
  if (declaredMouth) {
    if (physicalBore) throw new Error('A declared muzzle mouth cannot be combined with a physical muzzle bore');
    const { outerRadiusM, innerRadiusM } = declaredMouth;
    if (![outerRadiusM, innerRadiusM].every(Number.isFinite)
        || innerRadiusM < 0.003 || outerRadiusM <= innerRadiusM || outerRadiusM > 0.65) {
      throw new RangeError('Declared muzzle mouth needs finite ordered radii (3-650 mm)');
    }
  }
  const physicalBoreEvidence = physicalBore
    ? verifyPhysicalMuzzleBore(recoilG, P.muzzleZ, physicalBore) : null;
  // The verified recess is open air by contract. The interior-fill generator and the watertight
  // measurement read it here (tools/physical-bore-air.mjs): a voxel column inside it is never
  // filled and never counted as a body leak, so no generated solid can cap the bore.
  if (physicalBore) root.userData.physicalMuzzleBore = { ...physicalBore, frame: recoilG.name, muzzleZ: P.muzzleZ };
  const nominalMuzzleOuterR = Math.max(0.014, (armor.gunBarrel.radiusM || 0.04) * 0.92);
  const caliberRadius = Math.max(0.004, (spec.gun.caliberMm || 20) / 2000);
  // TWIN-BORE KNOB (owner order 2026-08-17, "2 shooting holes for both its
  // barrels"): `spec.gun.muzzles = [{x,y}, ...]` (recoil-local lateral
  // offsets at the muzzle plane) installs one physical aperture PER
  // barrel tip, each measured and seated independently at its own axis.
  // ABSENT => one assembly is still created on the authored/center axis, but
  // it now inherits the physical terminal tube/brake radius and lip plane.
  // Install final metre datums after donor cleanup and profile scaling. A
  // builder must never erase these anchors or scale them a second time.
  yield* coreCheckpoint(coreYield);
  const launcherTips = createLauncherTips(gunG, turretG, spec.gun.launcherMuzzles);
  const muzzleDefs = cannonMuzzleDefinitions(spec.gun, authoredMuzzles, launcherTips.length);
  // §5.362 per-barrel fire anchors (twin-plant ids only): one Object3D per
  // authored bore at its own seated tip, parented under its tube group so a
  // mid-stroke sample rides the recoiled tube. gunMuzzleWorld(out, i) reads
  // them; the absent-knob fleet keeps the exact legacy center anchor.
  const muzzleTips: THREE.Object3D[] = [];
  const carvedMuzzleFrames: THREE.Object3D[] = [];
  root.updateMatrixWorld(true);
  const muzzleCourseContext = (index: number) => {
    const def = muzzleDefs[index];
    const suffix = index > 0 ? `_${index}` : '';
    const independentBarrel = def && barrelGs[index] ? barrelGs[index] : null;
    return {
      def,
      suffix,
      independentBarrel,
      boreParent: independentBarrel || muzzle,
      boreBaseZ: independentBarrel ? P.muzzleZ : 0,
    };
  };
  for (let mi = 0; mi < muzzleDefs.length; mi++) {
    const { def, suffix, independentBarrel, boreParent, boreBaseZ } = muzzleCourseContext(mi);
    // Procedural profile tips are not normalized to rig_muzzle: the all-fleet
    // visual gate measured legacy brake caps from behind the nominal anchor to
    // 5.5 cm beyond it. Seat against the real centerline face instead of using
    // a fleet-wide offset (which would float in front of already-correct tubes).
    let boreX = 0, boreY = 0;
    let authoredFaceParentZ: number | null = null;
    if (def) {
      // Spec-driven barrel axis: the assembly seats at its own lateral
      // offset; authored bore furniture stays suppressed exactly as in the
      // single-mouth path (nearest-part refinement is a centerline-only law).
      boreX = def.x || 0;
      boreY = def.y || 0;
    } else {
      const authoredSeat = authoredBore || authoredRim;
      if (authoredSeat) {
        const authoredLocal = muzzle.worldToLocal(authoredSeat.getWorldPosition(new THREE.Vector3()));
        boreX = authoredLocal.x;
        boreY = authoredLocal.y;
        // The hidden disc is intentionally recessed; use the authored RIM
        // plane as the supported face. Seating from the disc plane put the
        // replacement throat behind retained solid caps on Sheridan-family
        // launchers and several bespoke muzzle brakes.
        const authoredFace = authoredRim || authoredSeat;
        authoredFaceParentZ = muzzle.worldToLocal(
          authoredFace.getWorldPosition(new THREE.Vector3())).z;
      }
    }
    // Inspect the complete elevating gun subtree, not only the merged `gun`
    // buckets. Modern profiles also carry discrete muzzle-brake baffles and
    // front plates as direct meshes (AbramsX/KF51); ignoring those left the
    // throat behind a still-visible solid face. Casemate families that bake
    // the long tube into hull-owned buckets get a narrow fallback scan around
    // the authored muzzle plane.
    const capSelection: {
      profile: AxisGeometryCapProfile | null;
      faceParentZ: number | null;
      recoilZ: number | null;
      supportSource: 'terminal-cap' | 'terminal-edge' | null;
    } = {
      profile: null,
      faceParentZ: null,
      recoilZ: null,
      supportSource: null,
    };
    // boreX/boreY are offsets from the fire anchor; an independent barrel's own axis is its group's
    const axisWorld = recoilG.localToWorld(new THREE.Vector3(boreX,
      boreY + (independentBarrel ? 0 : muzzleAxisY), P.muzzleZ));
    const isMouthSurface = (surface: THREE.Object3D): surface is VehicleMesh =>
      isVehicleMesh(surface)
      && surface.visible
      && !surface.userData.shadowOnly
      && !surface.userData.cannonBore
      && !surface.userData.cannonBoreSuppressed
      && materialWritesColor(surface.material);
    const acceptProfile = (
      surface: VehicleMesh,
      axisLocal: THREE.Vector3,
      profile: AxisGeometryCapProfile,
      supportSource: 'terminal-cap' | 'terminal-edge',
    ) => {
      const capWorld = surface.localToWorld(
        new THREE.Vector3(axisLocal.x, axisLocal.y, profile.z));
      const candidateRecoilZ = recoilG.worldToLocal(capWorld.clone()).z;
      if (supportSource === 'terminal-cap'
          && capSelection.recoilZ != null
          && candidateRecoilZ <= capSelection.recoilZ) return;
      capSelection.profile = profile;
      capSelection.recoilZ = candidateRecoilZ;
      capSelection.faceParentZ = boreParent.worldToLocal(capWorld.clone()).z;
      capSelection.supportSource = supportSource;
    };
    const scanCapRoot = (surfaceRoot: THREE.Object3D, behindM: number, aheadM: number) => {
      surfaceRoot.traverse((surface) => {
        if (!isMouthSurface(surface)) return;
        const axisLocal = surface.worldToLocal(axisWorld.clone());
        const profile = axisGeometryCapProfile(surface.geometry, axisLocal.x, axisLocal.y,
          axisLocal.z - behindM, axisLocal.z + aheadM);
        if (profile) acceptProfile(surface, axisLocal, profile, 'terminal-cap');
      });
    };
    const primarySurfaceRoot = independentBarrel || gunG;
    if (!physicalBore) scanCapRoot(primarySurfaceRoot, 2, 1);
    if (!physicalBore && !capSelection.profile) scanCapRoot(hullG, 0.12, 0.12);
    if (!physicalBore) {
      let edgeRadius = Infinity;
      let edge: { surface: VehicleMesh; axisLocal: THREE.Vector3; profile: AxisGeometryCapProfile } | null = null;
      const scanEdgeRoot = (surfaceRoot: THREE.Object3D) => {
        surfaceRoot.traverse((surface) => {
          if (!isMouthSurface(surface)) return;
          const axisLocal = surface.worldToLocal(axisWorld.clone());
          const profile = axisGeometryMouthEdgeProfile(
            surface.geometry, axisLocal.x, axisLocal.y, axisLocal.z, caliberRadius);
          if (!profile || profile.outerRadiusM >= edgeRadius) return;
          edgeRadius = profile.outerRadiusM;
          edge = { surface, axisLocal, profile };
        });
      };
      scanEdgeRoot(primarySurfaceRoot);
      if (!capSelection.profile) scanEdgeRoot(hullG);
      if (edge) {
        const { surface, axisLocal, profile } = edge as { surface: VehicleMesh; axisLocal: THREE.Vector3; profile: AxisGeometryCapProfile };
        // Several source-study barrels model an open sleeve around an inner
        // bore tube whose floor disc sits 25-32 cm behind the mouth. That
        // floor is a center-spanning cap, but the visible mouth is the tube
        // edge: the floor is a depth datum, not the terminal mouth plane.
        // Prefer the edge whenever the cap lies deeper than a real
        // counterbore behind it.
        const edgeWorld = surface.localToWorld(new THREE.Vector3(axisLocal.x, axisLocal.y, profile.z));
        const edgeRecoilZ = recoilG.worldToLocal(edgeWorld).z;
        if (!capSelection.profile || capSelection.recoilZ == null
            || edgeRecoilZ - capSelection.recoilZ > MUZZLE_COUNTERBORE_MAX_M) {
          acceptProfile(surface, axisLocal, profile, 'terminal-edge');
        }
      }
    }
    let capOffset = 0;
    if (capSelection.recoilZ != null) {
      capOffset = Math.max(-0.2, Math.min(0.5, capSelection.recoilZ - P.muzzleZ));
    }

    // Fixed missile canisters still need independent seated firing
    // anchors. Their authored launch covers are not cannon mouths: a
    // generated annulus would put eight invented round bores over them.
    if (spec.gun.fixedLaunchCanisters) {
      if (!def) throw new Error('Fixed launch canisters require explicit launch axes');
      const tip = new THREE.Object3D();
      tip.name = `rig_muzzle_tip_${mi}`;
      tip.position.set(boreX, boreY, boreBaseZ + capOffset);
      boreParent.add(tip);
      muzzleTips.push(tip);
      continue;
    }

    // Size every visible mouth from the actual terminal surface. The former
    // fleet-wide radius inherited the donor's main-gun armor value; that made
    // BMPT's 30 mm mouths 4.3x wider than their 22 mm terminal tubes. A hidden
    // profile-authored rim is the deterministic fallback when an open or
    // unusually tessellated barrel has no center-spanning cap triangle.
    root.updateMatrixWorld(true);
    const authoredOuterR = !def && authoredRim
      ? objectRadialRadiusInFrame(authoredRim, muzzle, boreX, boreY)
      : null;
    const capOuterR = capSelection.profile
      && capSelection.profile.outerRadiusM >= 0.005
      && capSelection.profile.outerRadiusM <= 0.65
      ? capSelection.profile.outerRadiusM
      : null;
    const validAuthoredOuterR = authoredOuterR
      && authoredOuterR >= 0.005
      && authoredOuterR <= 0.65
      ? authoredOuterR
      : null;
    const supportOuterR = physicalBore?.outerRadiusM || capOuterR || validAuthoredOuterR || nominalMuzzleOuterR;
    const supportSource = physicalBore ? 'authored-physical-bore' : capOuterR ? capSelection.supportSource || 'terminal-cap'
      : validAuthoredOuterR ? 'authored-rim'
        : 'nominal-spec';
    const capFitOuterR = capOuterR ? capOuterR * 0.94 : Infinity;

    // Owner 2026-09-23 (M60A2 bore follow-up): a profile-declared mouth draws its true bore
    // instead of the fitted radius. The M60A2's 152 mm launcher inside a .158 collar read the
    // donor 105 mm tube's 118 mm hole (radialRatio .37) under the nominal clamp, and the 0.94
    // face fit would have painted .1485 of the collar dark. The declaration is still clamped
    // inside the measured face, retaining native metal around the aperture.
    const muzzleOuterR = physicalBore?.outerRadiusM ?? Math.max(0.006, Math.min(
      capFitOuterR,
      declaredMouth?.outerRadiusM ?? (validAuthoredOuterR || nominalMuzzleOuterR),
    ));
    const muzzleInnerR = physicalBore?.innerRadiusM ?? (declaredMouth
      ? Math.min(declaredMouth.innerRadiusM, muzzleOuterR * 0.98)
      : Math.max(muzzleOuterR * 0.46, Math.min(muzzleOuterR * 0.72, caliberRadius)));
    if (!physicalBore) {
      // Preserve the actual terminal stock and cut its aperture. The old
      // front-mounted black disc/ring/sleeve is replaced by one recessed wall.
      const faceZ = capSelection.faceParentZ ?? authoredFaceParentZ ?? boreBaseZ;
      const depth = THREE.MathUtils.clamp(muzzleInnerR * 3, .06, .20);
      const bore = new THREE.Group();
      bore.name = `muzzleBoreShadowFallback${suffix}`;
      bore.position.set(boreX, boreY, faceZ);
      bore.userData.cannonBore = true;
      bore.userData.physicalMouth = true;
      boreParent.add(bore);
      root.updateMatrixWorld(true);
      const cost = installCarvedMuzzleBore([primarySurfaceRoot, hullG], bore, muzzleInnerR, depth, mats.dark, disposables, mats.shadow);
      carvedMuzzleFrames.push(bore);
      bore.userData.muzzleSeatReceipt = Object.freeze({
        revision: 'carved-physical-recess-r1', supportSource,
        supportOuterRadiusM: supportOuterR, outerRadiusM: muzzleOuterR,
        innerRadiusM: muzzleInnerR, physicalInnerRadiusM: muzzleInnerR,
        physicalBoreDepthM: depth, radialRatio: muzzleOuterR / supportOuterR,
        physicalRimProjectionM: 0, measuredProjectionM: 0, measuredOuterRadiusM: supportOuterR,
        lipFrontM: 0, lipAdvanceM: 0, annulusForwardM: 0, discForwardM: -depth,
        markerGapM: boreBaseZ - faceZ, ...cost,
      });
      if (def) {
        const tip = new THREE.Object3D(); tip.name = `rig_muzzle_tip_${mi}`;
        tip.position.set(boreX, boreY, boreBaseZ + capOffset);
        boreParent.add(tip); muzzleTips.push(tip);
      }
      continue;
    }
    // An authored physical barrel already owns its rim, wall and floor.
    // Keep only its receipt frame; do not draw a second black floor over it.
    const bore = new THREE.Group();
    bore.name = `muzzleBoreShadowFallback${suffix}`;
    bore.position.set(boreX, boreY, boreBaseZ);
    bore.userData.cannonBore = true;
    bore.userData.physicalMouth = true;
    bore.userData.muzzleSeatReceipt = Object.freeze({
      revision: 'physical-recess-r2', supportSource,
      physicalBoreDepthM: physicalBore.depthM,
      measuredMinimumDepthM: physicalBoreEvidence?.minimumDepthM,
      measuredMaximumRimOffsetM: physicalBoreEvidence?.maximumRimOffsetM,
      measuredOuterRadiusM: physicalBoreEvidence?.measuredOuterRadiusM,
      measuredProjectionM: physicalBoreEvidence?.measuredProjectionM,
      physicalRimProjectionM: physicalBore.rimProjectionM ?? 0,
      physicalInnerRadiusM: physicalBore.innerRadiusM,
      supportOuterRadiusM: supportOuterR, outerRadiusM: muzzleOuterR,
      radialRatio: 1, lipAdvanceM: 0, rimRadiusM: 0, lipFrontM: 0,
      markerGapM: 0, annulusForwardM: 0, discForwardM: -physicalBore.depthM,
    });
    boreParent.add(bore);
  }
  yield* coreCheckpoint(coreYield);

  const turretTop = new THREE.Object3D();
  turretTop.position.set(0, P.topY, 0);
  turretG.add(turretTop);
  if (P.fixedMount) {
    // Preserve the anchors' world seats while moving them out of the virtual
    // yaw rig.  `attach` is intentional: muzzleZ and P.topY were authored in
    // the profile's already-positioned rig coordinates.
    hullG.attach(muzzle);
    hullG.attach(turretTop);
    // §5.362: the recuperator group joins the hull chain too (world seat
    // preserved — hullG is identity, so this is byte-exact on the rest
    // hash). A casemate tube authored into the gun buckets then recoils
    // along the hull bore axis instead of orbiting the empty virtual
    // turret; today's fixedMount ids print their tube into the certified
    // hull buckets, so this group is empty and the stroke is suppressed
    // (see recoilHasTube).
    hullG.attach(recoilG);
  }

  // ---- movement-solve contact metadata (data only — no geometry writes) ----
  // Seat the running-gear instance matrices at their rest pose first (scroll
  // 0/0 — exactly what the first syncFromState composes; instanced wheels and
  // link pads otherwise still carry identity matrices at this point), then
  // scan the whole visual for the lowest rendered surface and the contact
  // footprint. state.ts stamps this onto the entity for movement.ts; the
  // gear's analytic flat-run span wins over the scan's low band (the band
  // includes approach/departure ramps), while the scan owns the bottom (a
  // rebuilt hull keel can undercut the gear floor).
  if (P.gear) P.gear.update(0, 0);
  // The units P.gear fans update/conform/setBroken out to, and whose track hitboxes and contact spans make the unions
  // below (fleetPass receipts: they must be exactly the units drawn — runningGearRegistrationAudit.test-support.mjs).
  root.userData.runningGearUnitIds = P.gear ? (P.gear.__units || [P.gear]).map((unit) => unit.unitId ?? -1) : [];
  // Static showroom previews never enter game state, so their
  // movement contact metadata normally has no consumer. The full-tree vertex
  // scan was measurable cold-switch work, so defer it until a caller elects
  // to reuse this exact visual for simulation (prepareForSimulation below).
  // Keep two horizontal datums with deliberately different jobs. Live 3D
  // presentation is seated on the load-bearing chassis/track midpoint so
  // switching variants cannot make the tank jump when ERA, baskets, RWS, or
  // other asymmetric equipment changes. Exported technical art still uses
  // the generated opaque-body centroid so its finite image canvas remains
  // visually balanced. Conflating those jobs caused family variants sharing
  // a chassis (notably Abrams and M60) to move by 10-15 cm on the garage pad.
  const {
    staticPreview,
    restScan,
    gearCG,
    drawnCG,
    assetPresentationAnchor,
    presentationAnchor,
    presentationTrackFloorYM,
  } = resolveTankPresentationSetup(specId, opts, geometryOnly, root, P.gear);
  owner.handedOff = true;
  return yield* createTankRuntimeSteps({
    specId, opts, legacyDecoration, coreStartedAt, coreMaterialsStartedAt, coreMaterialsFinishedAt,
    coreAuthoredStartedAt, coreAuthoredFinishedAt, coreBindMergeFinishedAt, coreYieldMs: coreYield.ms, proceduralOnly, geometryQuality,
    deferStaticBatch, batchStatic, battleDetailLod, staticDrawMerge, geometryOnly, engineCtx, spec, armor, mats, rng,
    root, hullG, turretG, gunG, recoilG, launcherCursor, barrelGs, eraClusters, eraPlacements, eraLocal,
    destructibleClusters, disposables, equipmentDamage, weaponDamage, P, deferredAssembly, assembledChildren,
    decalMeshes, proceduralShadowSources, muzzle, physicalBore, physicalBoreEvidence, launcherTips, muzzleTips,
    carvedMuzzleFrames, turretTop, staticPreview, restScan, gearCG, drawnCG, assetPresentationAnchor,
    presentationAnchor, presentationTrackFloorYM, ownsTree: true,
  });
}

/**
 * What a finished build hands the visual's runtime (createTankRuntimeSteps: the per-actor state, the methods that
 * drive it and the build's tail), under the names the runtime reads them by. The runtime reads nothing else of the
 * build, so a clone of a finished visual (cloneTankVisual) runs the same runtime over its own copies of these.
 */
export interface TankRuntimeEnv {
  specId: string;
  opts: TankFactoryOptions;
  legacyDecoration: boolean;
  coreStartedAt: number;
  coreMaterialsStartedAt: number;
  coreMaterialsFinishedAt: number;
  coreAuthoredStartedAt: number;
  coreAuthoredFinishedAt: number;
  coreBindMergeFinishedAt: number;
  /** The core's checkpoint waits, left out of its finish stamp as out of its stages (absent: none). */
  coreYieldMs?: number;
  proceduralOnly: boolean;
  geometryQuality: 'high' | 'low';
  deferStaticBatch: boolean;
  batchStatic: boolean;
  battleDetailLod: boolean;
  staticDrawMerge: NonNullable<TankFactoryOptions['staticDrawMerge']>;
  geometryOnly: boolean;
  engineCtx: TankEngineContext | null | undefined;
  spec: FactoryTankSpec;
  armor: FactoryTankSpec['armor'];
  mats: TankMaterials;
  rng: Rng;
  root: THREE.Group;
  hullG: THREE.Group;
  turretG: THREE.Group;
  gunG: THREE.Group;
  recoilG: THREE.Group;
  launcherCursor: number;
  barrelGs: THREE.Group[];
  eraClusters: Map<string, EraClusterRange>;
  eraPlacements: EraPlacementRecord[];
  eraLocal: THREE.InstancedMesh<THREE.BufferGeometry, THREE.Material>[];
  destructibleClusters: Map<string, DestructibleCluster>;
  disposables: DisposableVehicleResource[];
  equipmentDamage: EquipmentDamage;
  weaponDamage: WeaponDamageVisuals;
  P: Pick<TankBuilderPort, 'gear' | 'muzzleZ'>;
  deferredAssembly: TankBuilderPort['afterAssemble'];
  assembledChildren: Map<THREE.Object3D, THREE.Object3D[]> | null;
  decalMeshes: VehicleMesh[];
  proceduralShadowSources: THREE.Mesh[];
  muzzle: THREE.Object3D;
  physicalBore: PhysicalMuzzleBore | undefined;
  physicalBoreEvidence: ReturnType<typeof verifyPhysicalMuzzleBore> | null;
  launcherTips: THREE.Object3D[];
  muzzleTips: THREE.Object3D[];
  carvedMuzzleFrames: THREE.Object3D[];
  turretTop: THREE.Object3D;
  staticPreview: boolean;
  restScan: RestContactReceipt | null;
  gearCG: GearContactGeometry | null;
  drawnCG: ReturnType<typeof drawnBandContact>;
  assetPresentationAnchor: Readonly<PresentationAnchor>;
  presentationAnchor: Readonly<PresentationAnchor>;
  presentationTrackFloorYM: number | null;
  /** False on a clone (cloneTankVisual): the stock it shares with its source is the source's to dispose. */
  ownsTree: boolean;
}

/** A clone's runtime takes its source's finished tail (cloneTankVisual) instead of running it. */
interface TankRuntimeAdoption {
  mobileDetailObjects: StaticDetailRecord[];
  /** (perf-252) a battle build's tail in the clone's terms: its detail groups, the dual merge's far copies, and the depth
   * orders its runtime installs (the far one only with far copies) */
  battleDetailGroups: BattleDetailGroup[];
  farMergeRuns: FarMergeRun[];
  depthLayers: CoplanarLayerRecord[];
  farLayers: CoplanarLayerRecord[] | null;
}

/** A finished visual's runtime record: what cloneTankVisual copies a clone's runtime from. */
interface TankCloneSource {
  env: TankRuntimeEnv;
  mobileDetailObjects: StaticDetailRecord[];
  depthLayers: CoplanarLayerRecord[];
  battleDetailGroups: BattleDetailGroup[];
  farMergeRuns: FarMergeRun[];
  farLayers: CoplanarLayerRecord[] | null;
}
export const TANK_CLONE_SOURCES = new WeakMap<TankVisual, TankCloneSource>();

export function* createTankRuntimeSteps(
  env: TankRuntimeEnv,
  adoption: TankRuntimeAdoption | null = null,
): Generator<TankBuildStep, TankVisual, void> {
  const {
    specId, opts, legacyDecoration, coreStartedAt, coreMaterialsStartedAt, coreMaterialsFinishedAt,
    coreAuthoredStartedAt, coreAuthoredFinishedAt, coreBindMergeFinishedAt, coreYieldMs = 0, proceduralOnly, geometryQuality,
    deferStaticBatch, batchStatic, battleDetailLod, staticDrawMerge, geometryOnly, engineCtx, spec, armor, mats, rng,
    root, hullG, turretG, gunG, recoilG, barrelGs, eraClusters, eraPlacements, eraLocal, destructibleClusters,
    disposables, equipmentDamage, weaponDamage, P, deferredAssembly, assembledChildren, decalMeshes,
    proceduralShadowSources, muzzle, physicalBore, physicalBoreEvidence, launcherTips, muzzleTips, carvedMuzzleFrames,
    turretTop, staticPreview, restScan, gearCG, drawnCG, assetPresentationAnchor, presentationAnchor,
    presentationTrackFloorYM, ownsTree,
  } = env;
  let { launcherCursor } = env;
  const launcherCursorAtBuild = launcherCursor;
  const continuousRootFloor = (): number | undefined => {
    const floor = P.gear?.continuousShoeFloorYM;
    if (floor !== undefined) assertShoeFloorFrame(hullG, root.scale);
    return floor;
  };
  continuousRootFloor();
  const composeContactGeom = (scan: RestContactReceipt | null): TankContactGeometry | null => {
    if (!gearCG && !scan) return null;
    const halfLenM = drawnCG?.halfLenM ?? gearCG?.halfLenM ?? scan?.halfLenM ?? null;
    const halfWidM = gearCG?.halfWidM ?? scan?.halfWidM ?? null;
    const zCenterM = drawnCG?.zCenterM ?? gearCG?.zCenterM ?? scan?.zCenterM ?? null;
    if (halfLenM == null || halfWidM == null || zCenterM == null) return null;
    // Floor selection: the gear's analytic flat-run underside is the
    // load-bearing surface and the anchor. The scan's ABSOLUTE min only
    // overrides when a real surface sits well below the gear line (> 2.5 cm —
    // the m1a1_abrams_aim hull keel renders 4.5 cm under its print-raised tracks;
    // capped at 12 cm so one mis-seated greeble cannot hover the tank).
    // Small sub-gear protrusions (tilted approach-ramp pad corners graze
    // ~1.6 cm under the flat run) stay IGNORED: seating them would float the
    // whole visible contact run to protect one grouser tip. Gearless builds
    // (the generic placeholder) trust the scan outright.
    let bottomYM: number;
    if (gearCG) {
      bottomYM = gearCG.bottomYM;
      if (scan && scan.absMinYM < bottomYM - 0.025) {
        bottomYM = Math.max(scan.absMinYM, bottomYM - 0.12);
      }
    } else if (scan) {
      bottomYM = scan.bottomYM;
    } else {
      return null;
    }
    return {
      halfLenM,
      halfWidM,
      zCenterM,
      bottomYM,
      // measured hull-pan floor (belly-guard line — see measureRestContact)
      panYM: scan ? scan.panYM : null,
      // wrap approach-rise for the line-end guard samples, off the drawn bands (see drawnBandContact)
      endRise: drawnCG?.endRise ?? (gearCG ? gearCG.endRise : null),
      ...(drawnCG?.support ? { support: drawnCG.support } : {}),
      // gear-only floor, for diagnostics: bottomYM < gearBottomYM means a
      // non-gear surface (hull keel/pan) renders below the tracks — a
      // rest-geometry fidelity defect the runtime can only split, not fix.
      gearBottomYM: gearCG ? gearCG.bottomYM : null,
    };
  };
  let contactGeom = staticPreview ? null : composeContactGeom(restScan);
  if (contactGeom) {
    root.userData.contactGeom = contactGeom;
  }
  const presentationFloorFrom = (
    scan: RestContactReceipt | null,
    contact: TankContactGeometry | null,
  ): number | null => {
    const floors: number[] = [];
    if (scan && Number.isFinite(scan.absMinYM)) floors.push(scan.absMinYM);
    if (contact && Number.isFinite(contact.bottomYM)) floors.push(contact.bottomYM);
    if (gearCG && Number.isFinite(gearCG.bottomYM)) {
      floors.push(gearCG.bottomYM - PRESENTATION_TRACK_TIP_ALLOWANCE_M);
    }
    return floors.length ? Math.min(...floors) : null;
  };
  let presentationFloorYM = presentationFloorFrom(restScan, contactGeom) ?? 0;
  let presentationFloorMeasured = false;

  // (276 sim-det-trig) the track hitbox is combat data: the build publishes it (trackHitbox below) for the anatomy
  // generator, and every driver's spec gets the prisms from its calibration (finalizeCombatAnatomy). Attached here, only
  // a page that drew a tank fought with prisms, and every authority with the legacy rectangles.

  // ---- state ----
  // (2026-11-02 audit F10) the wreck: one declared state, moved only by moveWreck below (wreckLifecycle.ts); `destroyed`
  // mirrors "a wreck stands" for the readers that only ask that
  let wreckState: TankWreckState = 'intact';
  let wreckLife = 0;
  let destroyed = false;
  let recoilT = 1e9;
  let recoilPending = false;         // hull-rock impulse queued by recoilKick
  let recoilScale = 1;               // current recuperator stroke strength
  let recoilPendingScale = 1;        // matching one-shot hull-rock strength
  let recoilRapid = false;           // §5.362 autocannon-belt stroke profile
  let recoilYawAmp = 0;              // §5.362 twin-plant kick: yaw toward the firing barrel
  let recoilRollAmp = 0;             // §5.362 twin-plant kick: roll dip onto the firing side
  let recoilBarrelIndex = -1;        // independently animated firing tube, -1 = shared recoilG
  let muzzleAltCursor = 0;           // §5.362 fallback shot alternator (no-index callers)
  // 269: a rotary cannon's barrel cluster (the M163's Vulcan) turns while it fires: kicked with each recoil kick,
  // advanced on the recoil stroke's fx-clock step (gunRotorSpin.ts); null on every gun without a tagged rotor
  const gunRotor = findGunRotor(recoilG);
  const gunRotorSpin = gunRotor ? createGunRotorSpin(gunRotor) : null;
  // effects_combat r5 FX-CLOCK ADVANCEMENT: recoil/pop/wreck timelines no
  // longer trust the caller's dt directly — each syncFromState advances them
  // by the SHARED FX CLOCK's forward motion since the previous call (see
  // clock.ts import note). Live play: the clock moves by render dt, so the
  // timelines play at wall speed exactly as before. Frozen captures ('shot'
  // phase rAF frames, stepped critic pins): the clock holds/steps, so the
  // destruction/firing beats hold/step WITH every particle instead of
  // racing ahead in wall time. Fallback (no fx system registered — unit
  // probes, garage-only boots): the caller's dt, as before.
  let lastFxS: number | null = null;
  // Recuperator profile: sharp ~90 ms slide back in the cradle, then a damped
  // hydraulic return over ~0.65 s. r7: at 28-30 fps captures the
  // 60 ms slide landed BETWEEN frames ("barrel appears static through the
  // shot") — 90 ms back + 0.65 s return guarantees 3+ readable frames of
  // travel at 30 fps.
  // r2: +REC_HOLD — the gun sits AT full recoil for ~80 ms before the
  // hydraulic return. Without the hold the single peak frame landed between
  // captures at 30 fps and "no off-battery gun position was catchable in any
  // live fire frame" (r2 minor); back+hold now spans 4-6 rendered frames.
  const REC_BACK = 0.09, REC_HOLD = 0.08, REC_RETURN = 0.62;
  // §5.362 (owner: "make all cannons have proper recoil"): scale-true throw
  // by caliber class — ~0.13 m for the 120 mm class (the old 0.55 m WoT
  // exaggeration slid a 120 mm tube half a meter; frame readability is
  // carried by the back+hold+long-return TIMING above, not by amplitude).
  // 75 mm ≈ 8 cm, 105 ≈ 11, 120 ≈ 13, 125 ≈ 13.5, 152 ≈ 16.5, floor/cap
  // 6-24 cm (small-bore rails / the 380 mm mortar class).
  const REC_CAL = (spec.gun && spec.gun.caliberMm) || 100;
  const REC_AMP = Math.min(0.24, Math.max(0.06, 0.13 * REC_CAL / 120));
  // Rapid (autocannon-belt) stroke: a sharp, readable shudder that completes
  // inside the Terminators' 0.28-0.30 s cycles. The 0.20 s Rh202 can re-kick
  // during the hydraulic return without snapping to battery. A 5.5-7.7 cm
  // throw is deliberately presentation-forward: the old 2-4 cm travel was
  // invisible from the normal chase orbit even though it was scale-plausible.
  const RAPID_BACK = 0.045, RAPID_HOLD = 0.055, RAPID_RETURN = 0.18;
  const RAPID_AMP = Math.min(0.085, Math.max(0.055, REC_CAL * 0.0022));
  // 2026-11-06 (the owner's air-defence firepower, airDefenseFirepower.ts): a twin whose tubes alternate faster than this
  // stroke (each tube refires every tubes x cycle) takes the stroke in that time, so each tube is back in battery for its
  // own next shot. Every slower mount, and every single tube, keeps the stroke above.
  const RAPID_STROKE_S = RAPID_BACK + RAPID_HOLD + RAPID_RETURN;
  const RAPID_CYCLE_S = Math.min(Number(spec.gun?.autoloader?.intraClipS) || Infinity,
    ...((spec.gun?.shells || []).filter((round) => !round.guided).map((round) => Number(round.reloadS || spec.gun.reloadS) || Infinity)));
  // §5.362 tube census: only a real tube riding rig_recoil may slide.
  // Use the original length heuristic or verified short-tube stock below.
  // Casemates print their cannon into
  // the certified hull buckets (gate silhouette law — see casemate.ts
  // isuCommon: the virtual rig carries only small hidden ball-mount collars),
  // so their recoilG is empty or a stub; sliding a stub walks a loose collar
  // along a static tube. Their recoil budget is re-routed into the hull rock
  // below (the S-tank read: rigid mount, the chassis takes the stroke).
  // Original threshold calibration (§5.362): real tubes measured >= 0.755 m,
  // while ISU hidden collars measured 0.26 m. Source-authored short tubes may
  // be shorter once their stationary shrouds leave the recoil bucket. Accept
  // those only with measured physical bore stock and enough axial stock for
  // its recess, diameter and complete presentation stroke. Unverified legacy
  // collars still use the original half-metre threshold.
  let recoilTubeSpan = 0;
  recoilG.traverse((o) => {
    if (!isVehicleMesh(o) || !o.geometry || o.userData.cannonBoreFallbackPart) return;
    const mm = Array.isArray(o.material) ? o.material[0] : o.material;
    if (mm && mm.colorWrite === false) return; // shadow proxies mirror the tube
    if (!o.geometry.boundingBox) o.geometry.computeBoundingBox();
    const bb = o.geometry.boundingBox;
    if (bb) recoilTubeSpan = Math.max(recoilTubeSpan, bb.max.z - bb.min.z);
  });
  const verifiedShortTube = !!(physicalBore && physicalBoreEvidence
    && recoilTubeSpan >= Math.max(physicalBore.depthM, physicalBore.outerRadiusM * 2,
      REC_AMP, RAPID_AMP));
  const recoilHasTube = recoilTubeSpan >= 0.5 || verifiedShortTube;
  // Capture original materials lazily when destruction starts so decoration
  // added after the base build participates in the continuous burn treatment.
  const originalMats: OriginalMaterialRecord[] = [];
  // Exact meshes that cannot carry this visual's in-place burn hook. The
  // visual streamer may discover them before the later network wreck warm,
  // so retain the identities instead of returning only the current traversal.
  const wreckFallbackWarmSources = new Set<VehicleMesh>();

  // ---- animation-layer state (visual only, self-timed at SIM_STEP) ---------
  let groundSampler: GroundSampler | null = null; // terrain height, set by integration
  let gearAccumDt = 0;               // elapsed time across distance-cadence skips
  let gearForceUpdate = true;
  let visualTrackLBroken = false, visualTrackRBroken = false;
  let gearSettling = true;
  let gearWasVisible = true;
  let gearLastL = NaN, gearLastR = NaN;
  let gearSurfaceLastL = NaN, gearSurfaceLastR = NaN;
  let gearLastX = NaN, gearLastY = NaN, gearLastZ = NaN;
  let gearLastYaw = NaN, gearLastPitch = NaN, gearLastRoll = NaN;
  let sway = 0;                      // turn-lean roll (rad), smoothed
  let flinchP = 0, flinchR = 0;      // hit-reaction damped oscillator
  let flinchPV = 0, flinchRV = 0;
  // Hit/recoil impulses accumulate here until the next syncFromState steps this
  // spring on the fx clock. It is presentation only (audit M9, 2026-11-02): the
  // sim never reads it, so it rocks every state the visual draws (a solo sim
  // state, a multiplayer presented state or mirror, a ghost) and never writes
  // one. It used to be routed into the sim's state._flinch, which only the solo
  // page sim integrated (at render cadence) and no multiplayer state ever did.
  // A 1-2° large-calibre rock over a 3.5 m half-length dips a track end ~10 cm,
  // so the root rises by the rock's own corner drop (flinchContactLift) and the
  // wheels conform at that lifted pose.
  let pendFlinchPV = 0, pendFlinchRV = 0;
  const FLINCH_W = 13, FLINCH_Z = 0.32;
  const FLINCH_MAX_STEP_S = 1 / 60, FLINCH_MAX_ADVANCE_S = 2;
  let flinchLift = 0;                // root rise (m) that keeps the rocked contact rectangle at its seat
  const flinchLiftPose: TankPoseState = {
    pos: new THREE.Vector3(), yaw: 0, visualPitch: 0, visualRoll: 0, yawRate: 0, speed: 0, turretYaw: 0, gunPitch: 0,
    trackScroll: { l: 0, r: 0 },
  };
  /** How far the rock lowers the contact rectangle's lowest-going corner below where the unrocked pose (root pitch
   * `rx`, roll `rz`, as root.rotation.x/z) holds it: the root rises that much, so every corner stays at or above its
   * seat. Euler 'YXZ': a hull-local point's height over the root is (x sin z + y cos z) cos x - z' sin x. */
  function flinchContactLift(rx: number, rz: number): number {
    if (!contactGeom || (flinchP === 0 && flinchR === 0)) return 0;
    const ca0 = Math.cos(rx), sa0 = Math.sin(rx), cc0 = Math.cos(rz), sc0 = Math.sin(rz);
    const ca1 = Math.cos(rx + flinchP), sa1 = Math.sin(rx + flinchP);
    const cc1 = Math.cos(rz + flinchR), sc1 = Math.sin(rz + flinchR);
    const y = contactGeom.bottomYM;
    let lift = 0;
    for (let corner = 0; corner < 4; corner++) {
      const x = corner & 1 ? contactGeom.halfWidM : -contactGeom.halfWidM;
      const z = contactGeom.zCenterM + (corner & 2 ? contactGeom.halfLenM : -contactGeom.halfLenM);
      const drop = ((x * sc0 + y * cc0) * ca0 - z * sa0) - ((x * sc1 + y * cc1) * ca1 - z * sa1);
      if (drop > lift) lift = drop;
    }
    return lift * root.scale.y;
  }
  /** The pose the wheels conform at while the rock lifts the root (scratch, no allocation). */
  function liftedPose(renderState: TankPoseState): TankPoseState {
    flinchLiftPose.pos.x = renderState.pos.x;
    flinchLiftPose.pos.y = renderState.pos.y + flinchLift;
    flinchLiftPose.pos.z = renderState.pos.z;
    flinchLiftPose.yaw = renderState.yaw;
    flinchLiftPose.visualPitch = renderState.visualPitch;
    flinchLiftPose.visualRoll = renderState.visualRoll;
    flinchLiftPose.trackScroll = renderState.trackScroll;
    return flinchLiftPose;
  }
  // Suspension spring: restrained pitch/roll movement layered on the sim's
  // stiff 4-corner attitude — squat on accel, dive on braking, settle over ruts.
  // Works in visualPitch/visualRoll space (nose-up positive / right-down
  // positive) and is ADDED to the sim attitude before the root rotation.
  let suspP = 0, suspR = 0;
  // r6 VISIBLE hull dynamics: the sim spring (movement.ts state._susp) is
  // tuned for terrain-contact correctness, but its rock is sub-pixel at
  // gameplay camera distance — no readable squat/dive/roll (r5 critique).
  // Amplify the TRANSIENT deviation for the RENDERED attitude only (steady
  // state is 0, so parked pose is untouched), and lift the hull by half the
  // worst extra corner deficit so the exaggerated lean neither buries nor
  // levitates the tracks visibly.
  // r1 smoothing: keep turn lean readable without amplifying it into camera
  // shake. MUST stay in lockstep with movement.ts
  // SWAY_VIS (support solve clears terrain at the amplified pose) — pairing
  // ownership contract in docs/SYSTEMS.md.
  const SUSP_VIS_P = 2.2, SUSP_VIS_R = 1.9, SWAY_VIS = 2.4;
  let wreckAge = -1;                 // >= 0 while destroyed (ember pulse timer)
  let mobileDetailObjects: StaticDetailRecord[] = [];
  let mobileDetailsVisible = true;
  let battleDetailGroups: BattleDetailGroup[] = [];
  // (perf-250) the 'dual' static merge's far copies and the mode the depth hooks read (applyFarMerge)
  let farMergeRuns: FarMergeRun[] = [];
  const farMergeMode = { far: false };
  /** Whether the vehicle is at the far copies' distance (a whole near hull draw keeps them out there: farMergeMode). */
  let farMergeDue = false;
  /** Draw each copied run as its far copy or as its parts; a distance-detail run keeps that policy's visibility too. */
  const applyFarMerge = (far: boolean): void => {
    farMergeMode.far = far;
    for (const run of farMergeRuns) {
      const shown = !run.detail || mobileDetailsVisible;
      run.copy.visible = shown && far;
      for (const source of run.sources) source.visible = shown && !far;
    }
  };
  // (perf-255) the far LOD (farLod.ts): a battle build's stand-ins past FAR_LOD_ENTER_M, built from its own tree the
  // first time it goes that far; the detail they stand in for is parked while they draw, and the gear's runtime rests
  const farLodEnabled = batchStatic && staticDrawMerge === 'dual' && !geometryOnly;
  let farLod: { hull: FarHull; gear: THREE.Mesh | null; gearParked: THREE.Object3D[]; meshes: THREE.Mesh[];
    draw: FarHullDraw | null; drawTried: boolean; drawn: THREE.Mesh[]; extra: THREE.Mesh[] } | null = null;
  let farLodActive = false;
  let unparkFarLod: (() => void) | null = null;
  // (local-fps-265) the far LOD's running gear alone, nearer in (GEAR_LOD_ENTER_M): its wheel stations stand in for the
  // wheel layers while the rest keeps its detail
  let gearLodActive = false;
  let unparkGearLod: (() => void) | null = null;
  const buildFarLod = (): NonNullable<typeof farLod> => {
    const pinnedPositions = new Set<THREE.BufferAttribute | THREE.InterleavedBufferAttribute>();
    for (const cluster of destructibleClusters.values()) {
      for (const range of cluster.ranges) pinnedPositions.add(range.position);
      for (const drape of cluster.drapes ?? []) pinnedPositions.add(drape.position);
    }
    root.updateMatrixWorld(true);
    const hull = buildFarHull(root, (mesh) => ({
      depth: (mesh.userData.coplanarFarDepthOffset ?? mesh.userData.coplanarDepthOffset ?? 0) as number,
      ties: (mesh.userData.coplanarFarDepthTies ?? mesh.userData.coplanarDepthTies ?? 0) as number,
    }), (mesh) => {
      const geometry = mesh.geometry;
      if (equipmentDamage.ownsGeometry(geometry) || weaponDamage.ownsGeometry(geometry)) return false;
      if (pinnedPositions.has(geometry.getAttribute('position')) || decalMeshes.includes(mesh as VehicleMesh)) return false;
      if (mesh.userData.vehicleMarking || mesh.userData.authoredShadowProxy) return false;
      // the gear's static draws (a wheel bay's shadow wall, its covers) join it; the bands, which the gear's runtime
      // deforms, and every buffer a runtime writes do not
      if (mesh.name === 'gearTrackBandL' || mesh.name === 'gearTrackBandR') return false;
      for (const attribute of Object.values(geometry.attributes)) {
        if ((attribute as THREE.BufferAttribute).usage !== THREE.StaticDrawUsage) return false;
      }
      return true;
    });
    for (const geometry of hull.geometries) disposables.push(geometry);
    // the gear: each wheel station once, each end wheel, as low cylinders. A station is its tyre layer's (its centre, its
    // radius); its rubber share is the ring its tyre shows past its set's painted layers (discs, rims, faces), measured on
    // the layers' own geometry about the axle. A wheel set with no tyre layer, and every end wheel, is steel (all paint).
    const wheels: FarWheel[] = [];
    let tyre: THREE.Material | null = null, paint: THREE.Material | null = null;
    const replaced = new Set<THREE.Object3D>();
    /** A wheel layer's reach about its axle and its width along it, on its own geometry. */
    const extentOf = (geometry: THREE.BufferGeometry): { radial: number; width: number } => {
      const position = geometry.getAttribute('position');
      let radial = 0, xMin = Infinity, xMax = -Infinity;
      for (let i = 0; i < position.count; i++) {
        radial = Math.max(radial, Math.hypot(position.getY(i), position.getZ(i)));
        xMin = Math.min(xMin, position.getX(i)); xMax = Math.max(xMax, position.getX(i));
      }
      return { radial, width: position.count ? xMax - xMin : 0 };
    };
    const addStation = (wheel: FarWheel): void => {
      const reach = (other: FarWheel): number => Math.max(other.r, wheel.r) * 0.5;
      if (wheels.some((other) => Math.sign(other.x) === Math.sign(wheel.x) && Math.abs(other.z - wheel.z) < reach(other)
        && Math.abs(other.y - wheel.y) < reach(other))) return;
      wheels.push(wheel);
    };
    const units = P.gear ? (P.gear.__units ?? [P.gear]) : [];
    for (const unit of units) {
      const env = GEAR_RUNTIME_ENVS.get(unit);
      if (!env) continue;
      const tyreLayers = env.made.filter(({ im }) => /Tires$/.test(im.name));
      for (const { im } of env.made) {
        replaced.add(im);
        // (a plain mesh draws the original: an instanced layer's material may be its instanced-variant twin)
        const material = programVariantOrigin(Array.isArray(im.material) ? im.material[0] : im.material);
        if (!tyre && /Tires$/.test(im.name)) tyre = material;
        if (!paint && /Discs$/.test(im.name)) paint = material;
      }
      for (const { im, list } of [...tyreLayers, ...env.made.filter((layer) => !tyreLayers.includes(layer))]) {
        // a tyre layer's stations take its set's measures: the rubber ring past the painted layers, the width of the
        // tyre or the disc (a dual wheel is one wide cylinder, as it reads); other stations a generic width, all paint
        let share = 0, width = 0;
        if (tyreLayers.some((layer) => layer.im === im)) {
          const set = im.name.slice(0, -'Tires'.length);
          const tyreExtent = extentOf(im.geometry);
          let painted = 0;
          width = tyreExtent.width;
          for (const layer of env.made) {
            if (layer.im === im || !layer.im.name.startsWith(set) || /(Tires|Insets)$/.test(layer.im.name)) continue;
            const extent = extentOf(layer.im.geometry);
            painted = Math.max(painted, extent.radial);
            if (/Discs$/.test(layer.im.name)) width = Math.max(width, extent.width);
          }
          share = tyreExtent.radial > 0 ? Math.min(0.45, Math.max(0, 1 - painted / tyreExtent.radial)) : 0;
        }
        for (const entry of list) {
          const w = width > 0 ? width : entry.road ? env.wheelW : env.wheelW * 0.6;
          addStation({ x: entry.x, y: entry.y, z: entry.z, r: entry.r, w, tyre: share });
        }
      }
      for (const side of [-1, 1] as const) {
        for (const end of [env.sprocket, env.idler]) {
          wheels.push({ x: side * env.xcForSide(side), y: end.y, z: end.z, r: end.r, w: env.wheelW * 0.8, tyre: 0 });
        }
      }
    }
    tyre ??= mats.dark;
    paint ??= mats.wheels ?? mats.dark;
    let gear: THREE.Mesh | null = null;
    const gearParked: THREE.Object3D[] = [];
    if (wheels.length) {
      const geometry = farWheelsGeometry(wheels);
      disposables.push(geometry);
      gear = new THREE.Mesh(geometry, [tyre, paint]);
      gear.name = 'farLodRunningGear';
      gear.visible = false;
      gear.castShadow = false;
      gear.receiveShadow = true;
      gear.userData.farLod = true;
      hullG.add(gear);
      // the draws the stand-in replaces: the wheel layers, the roller spindles and the end wheels. The bands stay at the
      // pose the gear last left them, the shoes and links too (their own 150 m tiers hide them before this range), and
      // the gear's static draws are the far hull's.
      hullG.traverse((object) => {
        const draw = object as THREE.Object3D & { isInstancedMesh?: boolean; isBatchedMesh?: boolean };
        if (object === gear || !(draw.isInstancedMesh || draw.isBatchedMesh)) return;
        if (replaced.has(object) || /^gear(RoadWheel|ReturnRoller|EndWheel)/.test(object.name)) gearParked.push(object);
      });
    }
    const meshes = [...hull.meshes, ...(gear ? [gear] : [])];
    // each hull stand-in draws at its sources' far depth offset (coplanar parts keep their winners), then the ground
    // reference around it, as every finished draw
    for (const stand of hull.meshes) {
      installFixedDepth(stand as VehicleMesh, [stand.material as THREE.Material], stand.userData.coplanarDepthOffset as number,
        stand.userData.coplanarDepthTies as number);
    }
    for (const mesh of meshes) wrapVehicleGround(mesh, root);
    root.userData.farLod = { hullTrianglesBefore: hull.trianglesBefore, hullTrianglesAfter: hull.trianglesAfter,
      hullDraws: hull.meshes.length, hullSources: hull.sources.length, gearParked: gearParked.length, wheels: wheels.length,
      hullDraw: null };
    return { hull, gear, gearParked, meshes, draw: null, drawTried: false, drawn: meshes, extra: [] };
  };
  /** The plain draws showing now as live pieces of a merged draw. Instanced, batched and skinned draws, the proxies and
   * `sources` stay out; what else stays out is counted by kind in `outside`. `nearOrder` (a whole near hull
   * draw): in the coplanar order they draw in up close, not the far copies', and on every level of detail. */
  const livePiecesOf = (sources: ReadonlySet<THREE.Object3D>, outside: Record<string, number>, nearOrder = false): FarHullPiece[] => {
    const livePieces: FarHullPiece[] = [];
    root.traverse((object) => {
      const draw = object as THREE.Mesh & { isInstancedMesh?: boolean; isBatchedMesh?: boolean; isSkinnedMesh?: boolean };
      if (!draw.isMesh || draw.userData.farLod || sources.has(draw) || !draw.parent) return;
      if (draw.userData.authoredShadowProxy || draw.userData.shadowOnly || !draw.layers.isEnabled(0)) return;
      if (!drawnUnder(draw, root, nearOrder)) return;
      const materials = Array.isArray(draw.material) ? draw.material : [draw.material];
      if (!materials.some((material) => material && material.visible && material.colorWrite !== false)) return;
      if (draw.isInstancedMesh || draw.isBatchedMesh || draw.isSkinnedMesh) {
        const kind = draw.isInstancedMesh ? 'instanced' : draw.isBatchedMesh ? 'batched' : 'skinned';
        outside[kind] = (outside[kind] ?? 0) + 1;
        return;
      }
      const geometry = draw.geometry;
      if (!geometry.getAttribute('position') || Object.keys(geometry.morphAttributes).length
        || Object.values(geometry.attributes).some((attribute) => (attribute as THREE.InterleavedBufferAttribute).isInterleavedBufferAttribute)) {
        outside.layout = (outside.layout ?? 0) + 1;
        return;
      }
      // every part rides its parent; a transform of its own is baked into the parent's frame (and followed like an edit)
      draw.updateMatrix();
      const owner = draw.parent;
      const baked = !isIdentityMatrix(draw.matrix);
      const far = nearOrder ? {} : draw.userData;
      const depth = (far.coplanarFarDepthOffset ?? draw.userData.coplanarDepthOffset ?? 0) as number;
      const ties = (far.coplanarFarDepthTies ?? draw.userData.coplanarDepthTies ?? 0) as number;
      if (Array.isArray(draw.material)) {
        for (const group of geometry.groups) {
          const material = draw.material[group.materialIndex ?? 0];
          if (!material) continue;
          livePieces.push({ object: draw, material, geometry, owner, depth, ties, live: true, baked,
            range: { start: group.start, count: group.count } });
        }
      } else {
        livePieces.push({ object: draw, material: draw.material, geometry, owner, depth, ties, live: true, baked,
          deforming: (geometry.getAttribute('position') as THREE.BufferAttribute).usage !== THREE.StaticDrawUsage });
      }
    });
    return livePieces;
  };
  /**
   * (far-hull-273) The far LOD's draws as one (farHullDraw.ts), built in a frame of its own after the stand-ins (the far
   * LOD's first frame shows them), HULL_DRAW_BUILD_MS a frame and one vehicle at a time (stepFarHullDraw), while the
   * vehicle shows its far LOD (its detail in the far state, its sources parked): the stand-ins, the far gear and every
   * other plain draw still showing. What it carries hides or parks while it shows; what it cannot carry keeps its draw,
   * counted.
   */
  const buildFarHullDrawFor = function* (lod: NonNullable<typeof farLod>): Generator<void, void, void> {
    const { hull, gear, gearParked, meshes } = lod;
    root.updateMatrixWorld(true);
    const pieces: FarHullPiece[] = hull.meshes.map((stand) => ({ object: stand, material: stand.material as THREE.Material,
      geometry: stand.geometry, owner: stand.parent!, depth: stand.userData.coplanarDepthOffset as number,
      ties: stand.userData.coplanarDepthTies as number }));
    const gearPieces: FarHullPiece[] = [];
    if (gear) {
      for (const group of gear.geometry.groups) {
        const range = gear.geometry.clone();
        range.clearGroups();
        const position = range.getAttribute('position') as THREE.BufferAttribute;
        const start = group.start, end = Math.min(group.start + group.count, position.count);
        for (const name of Object.keys(range.attributes)) {
          const attribute = range.getAttribute(name) as THREE.BufferAttribute;
          range.setAttribute(name, new THREE.BufferAttribute(attribute.array.slice(start * attribute.itemSize, end * attribute.itemSize),
            attribute.itemSize, attribute.normalized));
        }
        gearPieces.push({ object: gear, material: (gear.material as THREE.Material[])[group.materialIndex ?? 0], geometry: range,
          owner: hullG, depth: 0, ties: 0 });
      }
    }
    // every other draw the far LOD leaves showing: the live pieces (followed for visibility and edits)
    const outside: Record<string, number> = {};
    const livePieces = livePiecesOf(new Set<THREE.Object3D>([...hull.sources, ...gearParked]), outside);
    let draw: FarHullDraw | null = null;
    let refusal = '';
    try {
      draw = yield* buildHullDrawSteps(root, [...pieces, ...gearPieces, ...livePieces], FAR_LOD_PARKED_LAYER);
      if (!draw) refusal = farHullRefusal();
    } catch (error) {
      refusal = String((error as Error)?.message ?? error).slice(0, 300);
      draw = null;
    }
    if (draw) for (const [kind, n] of Object.entries(outside)) draw.fallbacks[`kind:${kind}`] = n;
    // a gear group the draw cannot carry draws alone (its range of the gear's geometry, its own material), and the gear
    // itself hides with the stand-ins the draw carries
    const leftovers: THREE.Mesh[] = [];
    if (draw && gear) {
      for (const piece of gearPieces) {
        if (draw.pieces.includes(piece)) continue;
        const alone = new THREE.Mesh(piece.geometry, piece.material);
        alone.name = 'farLodRunningGearPart';
        alone.visible = false;
        alone.castShadow = false;
        alone.receiveShadow = gear.receiveShadow;
        alone.userData.farLod = true;
        hullG.add(alone);
        wrapVehicleGround(alone, root);
        disposables.push(piece.geometry);
        leftovers.push(alone);
      }
    }
    for (const piece of gearPieces) if (!leftovers.some((alone) => alone.geometry === piece.geometry)) piece.geometry.dispose();
    const carried = new Set<THREE.Object3D>(draw ? draw.pieces.map((piece) => piece.object) : []);
    if (draw && gear) carried.add(gear);
    const drawn = draw ? [...meshes.filter((mesh) => !carried.has(mesh)), ...leftovers, draw.mesh] : meshes;
    if (draw) {
      wrapVehicleGround(draw.mesh, root);
      // the draw itself: its dispose ends the geometry it holds then (a rebuild swaps it), its live pieces' data, its
      // material and records; the material is listed too for the shadow registry's release before the disposes
      disposables.push(draw, draw.material);
    }
    (root.userData.farLod as Record<string, unknown>).hullDraw = draw ? { carried: draw.pieces.length,
      of: pieces.length + gearPieces.length + livePieces.length, live: draw.pieces.filter((piece) => piece.live).length,
      fallbacks: draw.fallbacks, left: draw.leftNames, vertices: draw.mesh.geometry.getAttribute('position').count } : { refusal };
    lod.draw = draw;
    lod.drawn = drawn;
    lod.extra = draw ? [...leftovers, draw.mesh] : [];
    lod.drawTried = true;
  };
  let farDrawSteps: Generator<void, void, void> | null = null;
  /** A frame's share of the far hull draw's build. */
  const stepFarHullDraw = (lod: NonNullable<typeof farLod>): void => {
    const startedAt = performance.now();
    if (!claimHullDrawBuild(root, startedAt)) return;
    farDrawSteps ??= buildFarHullDrawFor(lod);
    let done = farDrawSteps.next().done;
    while (!done && performance.now() - startedAt < HULL_DRAW_BUILD_MS) done = farDrawSteps.next().done;
    const record = root.userData.farLod as { drawBuildMs?: number };
    record.drawBuildMs = Math.round(((record.drawBuildMs ?? 0) + performance.now() - startedAt) * 10) / 10;
    if (!done) return;
    farDrawSteps = null;
    releaseHullDrawBuild(root);
    showFarLodDraws();
  };
  /** Run `build` under the far detail state (the distance hand-offs' and the far copies'), whatever the vehicle shows now:
   * a battle visual streamer prepares the far LOD before the vehicle has synced at range. */
  const atFarDetail = <T>(build: () => T): T => {
    const mobileWas = mobileDetailsVisible, attachedWas = battleDetailsAttached, farWas = farMergeMode.far;
    if (mobileWas) {
      mobileDetailsVisible = false;
      for (const record of mobileDetailObjects) record.object.visible = false;
    }
    setBattleDetailsAttached(false);
    if (farMergeRuns.length) applyFarMerge(true);
    try {
      return build();
    } finally {
      if (mobileWas) {
        mobileDetailsVisible = true;
        for (const record of mobileDetailObjects) record.object.visible = record.baseVisible;
      }
      if (farMergeRuns.length) applyFarMerge(farWas);
      setBattleDetailsAttached(attachedWas);
    }
  };
  /** (far-hull-273) Show the far LOD's draws: the one far hull draw and what it does not carry, or (`?farHullDraw=0`,
   * the debug switch) the stand-ins as they were. */
  const showFarLodDraws = (): void => {
    if (!farLod) return;
    const merged = farLod.draw !== null && farHullDrawEnabled();
    const shown = new Set<THREE.Object3D>(merged ? farLod.drawn : farLod.meshes);
    for (const mesh of farLod.meshes) mesh.visible = shown.has(mesh);
    for (const mesh of farLod.extra) mesh.visible = shown.has(mesh);
    farLod.draw?.parkLive(merged);
  };
  /** (pipelines-292) The wheels a whole near hull draw carries: each end wheel (an instance of its batch, whose matrix the
   * gear's runtime writes) as a piece of the hull's draw, and the layers that share their places as one instanced draw. */
  const wheelPieces = (): { ends: FarHullPiece[]; sets: WheelSet[] } => {
    const ends: FarHullPiece[] = [], sets: WheelSet[] = [];
    const pieceOf = (object: THREE.Mesh, owner: THREE.Object3D): FarHullPiece => ({ object, material: object.material as THREE.Material,
      geometry: object.geometry, owner, depth: (object.userData.coplanarDepthOffset ?? 0) as number,
      ties: (object.userData.coplanarDepthTies ?? 0) as number, live: true, gear: true });
    const units = P.gear ? (P.gear.__units ?? [P.gear]) : [];
    for (const unit of units) {
      const env = GEAR_RUNTIME_ENVS.get(unit);
      if (!env) continue;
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
  };
  // (draw-batching-287) from 30 m to the far LOD, half the parts as one draw (nearHullDraw.ts)
  const nearHull = createNearHull({
    root,
    whole: () => wholeNearHullFor(spec.id),
    wheels: wheelPieces,
    livePieces() {
      const whole = wholeNearHullFor(spec.id);
      if (whole && farMergeRuns.length) applyFarMerge(false);
      const shown = mobileDetailsVisible, attached = battleDetailsAttached;
      setBattleDetailsAttached(true);
      if (!shown) for (const record of mobileDetailObjects) record.object.visible = record.baseVisible;
      const pieces = livePiecesOf(new Set(), {}, whole);
      if (!shown) for (const record of mobileDetailObjects) record.object.visible = false;
      setBattleDetailsAttached(attached);
      return pieces;
    },
    adopt(draw) { wrapVehicleGround(draw.mesh, root); disposables.push(draw, draw.material); },
  });
  registerFarHullVehicle(root, () => {
    if (farLodActive) showFarLodDraws();
    nearHull.refresh();
    if (farMergeRuns.length) applyFarMerge(farMergeDue && !nearHull.whole());
  });
  /** Show the far stand-ins (building them the first time, one vehicle at a time) or the detail again. */
  const setFarLod = (on: boolean): void => {
    if (on) {
      if (!farLod) {
        const startedAt = performance.now();
        if (!claimFarLodBuild(startedAt)) return;
        farLod = buildFarLod();
        const endedAt = performance.now();
        noteFarLodBuild(startedAt, endedAt);
        (root.userData.farLod as { buildMs?: number }).buildMs = Math.round((endedAt - startedAt) * 10) / 10;
      }
      unparkFarLod = parkDraws([...farLod.hull.sources, ...farLod.gearParked]);
      showFarLodDraws();
    } else {
      farDrawSteps = null; // (a build under way read the parts as they were)
      unparkFarLod?.();
      unparkFarLod = null;
      if (farLod) {
        for (const mesh of farLod.meshes) mesh.visible = false;
        for (const mesh of farLod.extra) mesh.visible = false;
        farLod.draw?.parkLive(false);
      }
      // (the gear stage keeps its wheel stations; the wheel layers go back under its own park, whichever stage parked
      // them first: a vehicle that went far in one step had them parked by the far LOD, whose undo just restored them)
      if (farLod?.gear && gearLodActive) {
        unparkGearLod?.();
        unparkGearLod = parkDraws(farLod.gearParked);
        farLod.gear.visible = true;
      }
      gearForceUpdate = true;
    }
    farLodActive = on;
  };
  /** (local-fps-265) Show the far LOD's wheel stations for the wheel layers (building the far LOD the first time, one
   *  vehicle at a time, as setFarLod) or the wheels again. The full far LOD parks the same layers on top of this. */
  const setGearLod = (on: boolean): void => {
    if (on) {
      if (!farLod) {
        const startedAt = performance.now();
        if (!claimFarLodBuild(startedAt)) return;
        farLod = atFarDetail(buildFarLod);
        const endedAt = performance.now();
        noteFarLodBuild(startedAt, endedAt);
        (root.userData.farLod as { buildMs?: number }).buildMs = Math.round((endedAt - startedAt) * 10) / 10;
      }
      if (!farLod.gear) return;
      unparkGearLod = parkDraws(farLod.gearParked);
      // (far-hull-273) under the full far LOD the one far hull draw may carry the gear
      farLod.gear.visible = true;
      if (farLodActive) showFarLodDraws();
    } else {
      unparkGearLod?.();
      unparkGearLod = null;
      if (farLod?.gear && !farLodActive) farLod.gear.visible = false;
      gearForceUpdate = true;
    }
    gearLodActive = on;
  };
  let battleDetailsAttached = true;
  function setBattleDetailsAttached(attached: boolean): void {
    if (!battleDetailGroups.length || attached === battleDetailsAttached) return;
    battleDetailsAttached = attached;
    for (const record of battleDetailGroups) {
      if (attached) {
        if (record.group.parent !== record.parent) record.parent.add(record.group);
      } else if (record.group.parent) {
        record.group.removeFromParent();
      }
    }
  }
  const emberPhase = rng() * Math.PI * 2;
  // r6 SHADER BURN MASK (replaces the r4/r5 per-mesh charQueue swap — critic:
  // "half coal-black, half pristine camo split on a mesh seam ... a material
  // bug in any still"): every rendered mesh's OWN material is wrapped in
  // place with a world-space burn front (materials.applyBurnHook — chains
  // the CSM/camo/floor hooks, idles free while uBurnT < 0). One shared
  // uniforms object drives the whole tank, so the char sweeps continuously
  // across mesh seams, the front glows while it eats, and ~30% of panels
  // keep desaturated scorched paint.
  const burnU = makeBurnUniforms((Math.abs(Math.sin(emberPhase)) * 1e6) | 0);
  // the wreck's crumple (destruction core, 2026-10-09; the owner: "destroyed vehicles should be crumpled not just turn
  // rusty"): the hull's and the turret's dents ride the burn hook (materials.ts), the gun's bend is a bent copy of each of
  // its meshes' geometry, swapped in at the kill and back at a rematch
  const liveBentGun: [THREE.Mesh, THREE.BufferGeometry][] = [];
  // (tank-opt RING, 2026-10-16; the owner: "give tanks proper turret ring areas because when the turret blows off we
  // should see that") the ring a kill leaves on the hull: the hull's meshes swapped for copies cut inside the ring and a
  // plate made on it at the kill, both undone at a rematch, so an intact tank holds nothing of it (turretRingWell.ts)
  // (235 bundle budget) the ring's module loads lazily (turretRingLoader.ts): asked for as the visual is built, it is in
  // long before a kill; a kill that comes first shows the ring as the module lands, at the wreck's age by then
  const turretRingOptions: Parameters<typeof createTurretRingPresentation>[0] = {
    specId,
    root,
    hull: hullG,
    turret: turretG,
    armor,
    engineCtx,
    high: geometryQuality !== 'low',
    rendered: !geometryOnly,
    dents: () => (burnU.uCrOn.value ? { centres: burnU.uCrHull.value, dirs: burnU.uCrHullDir.value } : null),
  };
  let turretRingImpl: ReturnType<typeof createTurretRingPresentation> | null = null;
  let turretRingShown = false;
  const turretRingNow = (): ReturnType<typeof createTurretRingPresentation> | null =>
    (turretRingImpl ??= turretRingModule()?.createTurretRingPresentation(turretRingOptions) ?? null);
  void loadTurretRingModule().catch(() => {});
  const turretRing = {
    seat: (): TurretRingSeat | null => turretRingNow()?.seat() ?? null,
    show(): void {
      turretRingShown = true;
      const ring = turretRingNow();
      if (ring) { ring.show(); return; }
      void loadTurretRingModule().then(() => {
        if (!turretRingShown) return;
        const late = turretRingNow();
        late?.show();
        if (wreckAge >= 0) late?.ramp(wreckAge);
      }).catch(() => {});
    },
    ramp(ageS: number): void { turretRingImpl?.ramp(ageS); },
    stageWarm: (): (() => void) => turretRingNow()?.stageWarm() ?? (() => {}),
    hide(): void { turretRingShown = false; turretRingImpl?.hide(); },
    dispose(): void { turretRingShown = false; turretRingImpl?.dispose(); },
  };
  // (tank-opt HIDDEN, 2026-10-16) an intact tank draws its interior fills as their boundary surface (interiorFills.ts);
  // a wreck draws the closed boxes it always drew, swapped in at the kill (before the gun's bend copies them) and back
  // at a rematch, so its dents, its x-ray and its hulk are the fills' own
  let interiorFillMeshes: THREE.Mesh[] = [];
  const wreckFills: [mesh: THREE.Mesh, drawn: THREE.BufferGeometry, closed: THREE.BufferGeometry][] = [];
  // ammo-rack turret pop (physics arc + spin, settles askew on the hull)
  let popActive = false;
  let popT = 0;
  let popYaw0 = 0;
  let popTrailAcc = 0;               // trail emission cursor along the arc
  // Pre-wreck turret seat, captured at setDestroyed time. The spec's
  // armor.turretPivot is only where the PROCEDURAL turret sits — a mesh swap
  // re-seats turretG on the model's real ring (t90am: y 1.607 z -1.042 vs
  // spec 1.4/0.15). The pop arc, settle pose and resetDestroyed all key off
  // this captured seat so swapped turrets launch from and restore to their true
  // mount (killcam r3 made the old spec-pivot restage visibly ~1.2 m off).
  const wreckSeat = new THREE.Vector3(
    armor.turretPivot[0], armor.turretPivot[1], armor.turretPivot[2]);
  // the turret group's own fitted scale at the kill (a body-driven turret is placed by matrix; the reset restores it)
  const wreckSeatScale = new THREE.Vector3(1, 1, 1);
  // 235: a builder's non-uniform turret squash, once the tail moves it onto rig_turret's children (turretRigScale.ts)
  let turretSection: TurretSectionScale | null = null;
  // r5: V0 6.2 -> 12.2 tossed the turret ~5.5 m up — r6 critic: "reads as a
  // tiny bird-like speck for its whole flight ... never lands readable".
  // 8.4 m/s peaks ~2.6 m over the ring (inside/just above the fireball crown
  // where the eye already is, ~1.25 s flight) and the arc now drifts a full
  // 1.3 m laterally so the turret lands READABLY BESIDE the ring instead of
  // teleporting back onto its seat.
  const POP_V0 = 8.4, POP_G = 13.5, POP_SPIN = 3.1, POP_SETTLE_Y = -0.34;
  // r2: plain (non-rack) kills play the SAME arc at ~20% energy — a short
  // hop that breaks the turret loose and drops it askew. Every roster kill
  // now shows a readable turret reaction instead of the r1 binary
  // full-toss / welded-in-place split ("destruction spectacle silently
  // depends on which kill you land").
  let popScale = 1;
  // physics lane (2026-10-10; the owner: "it blows up nicely but then the turret snaps into a pre-ordained resting
  // position"): the arc and the settle table below now serve only the static hulks' bake (geometry-only visuals,
  // whose collision the shards hold). Every other wreck's turret follows its rigid body — the simulation's in a battle,
  // a local one of the same engine in a composition — and lies where the physics put it (wreckTurretDriver.ts).
  // The driver is made at the first kill once its physics has loaded (wreckTurretDriverLoader.ts: the battle's warm
  // path and the Studio load it; the gallery and the garage never do). A kill before then keeps the scripted arc and
  // the settle table below for that turret.
  let turretDriver: WreckTurretDriver | null = null;
  function ensureTurretDriver(): void {
    if (turretDriver || geometryOnly) return;
    turretDriver = createWreckTurretDriverIfLoaded({
      spec,
      root,
      turret: turretG,
      gun: gunG,
      ground: () => groundSampler,
      random: rng,
      trail: (x, y, z, heat, birthOffset) => emitPopTrail(x, y, z, heat, birthOffset),
      landing: (x, y, z, speed) => emitTurretLanding(x, y, z, speed),
    });
  }
  let turretFlying = false;
  /** (2026-11-02 audit F10) this wreck asked for the physics once (an authority's pose arrived before it had loaded) */
  let turretDriverRequested = false;
  function requestTurretDriver(): void {
    if (turretDriverRequested || geometryOnly) return;
    turretDriverRequested = true;
    // the loader reports a failure itself, and a later wreck may ask again (wreckTurretDriverLoader.ts)
    void preloadWreckTurretDriver().catch(() => undefined);
  }
  /**
   * (2026-11-02 audit F10) The body driver for an authority's turret: made now if the physics has loaded (asked for if
   * not, on a wreck). A wreck that fell back to the scripted arc (its kill came before the physics) hands its turret to
   * the body once it has: back on its seat at the kill's yaw, the frame the driver measures from, then placed at the
   * authority's pose on the next update, so the turret drawn and the turret shells meet agree.
   */
  function authorityTurretDriver(): WreckTurretDriver | null {
    if (!turretDriver) ensureTurretDriver();
    if (!turretDriver) { if (destroyed) requestTurretDriver(); return null; }
    if (destroyed && turretDriver.drives && !turretDriver.active) {
      popActive = false;
      turretG.position.copy(wreckSeat);
      turretG.rotation.set(0, popYaw0, 0);
      turretG.scale.copy(wreckSeatScale);
      turretDriver.begin(wreckState === 'cookoff', wreckSeat, null);
    }
    return turretDriver;
  }

  /** Settled wreck pose (static hulk bakes only): turret knocked askew, resting half-off the ring. */
  function settleTurret() {
    // r6 (critic: "the signature end-state — turret lying next to/on the
    // hull — is absent"): a full toss now lands the turret clearly BESIDE
    // the ring, dropped low and rolled hard, barrel slewed off-axis and
    // drooping — the WoT wreck read. Plain kills stay "just unseated".
    turretG.rotation.z = 0.42 * popScale + 0.03;
    turretG.rotation.y = popYaw0 + 0.09 + 0.85 * popScale;
    turretG.position.y = wreckSeat.y + POP_SETTLE_Y * popScale - 0.04;
    turretG.position.x = wreckSeat.x + 1.30 * popScale;
    gunG.rotation.x = 0.10 + 0.12 * popScale; // tube dropped, muzzle to dirt
    popActive = false;
  }

  const _popV = new THREE.Vector3(); // pop-trail world-position scratch

  /** Local-space pop-arc offsets at time t (shared by pose + trail). */
  function popArcAt(t: number, v0: number): { h: number; x: number } {
    return {
      h: v0 * t - 0.5 * POP_G * t * t,
      x: Math.min(t * 1.05, 1.30) * popScale,
    };
  }

  /** Evaluate the turret-pop arc at popT (also used frozen by composers). */
  function applyPop() {
    const t = popT;
    const v0 = POP_V0 * popScale;
    const settleY = POP_SETTLE_Y * popScale - 0.04;
    // r6 smoke/ember trail on the tumbling turret (critic: the flying turret
    // has no motion cue "so the eye can't track it"): emit along the exact
    // arc through the shared fx bridge. Backdated births make the composed /
    // stepped captures show the full wake, not just the newest puff.
    if (popScale > 0.5) {
      const step = 0.055;
      while (popTrailAcc + step <= t && popTrailAcc < 2.5) {
        popTrailAcc += step;
        const a = popArcAt(popTrailAcc, v0);
        if (a.h <= settleY) break;
        _popV.set(
          wreckSeat.x + a.x + (rng() - 0.5) * 0.3,
          wreckSeat.y + a.h + 0.2,
          wreckSeat.z + (rng() - 0.5) * 0.3,
        ).applyEuler(root.rotation).add(root.position);
        emitPopTrail(_popV.x, _popV.y, _popV.z,
          Math.max(0, 1 - popTrailAcc * 0.75), -(t - popTrailAcc));
      }
    }
    const h = v0 * t - 0.5 * POP_G * t * t;
    if (h <= settleY && t > 0.12 / Math.max(popScale, 0.2)) { settleTurret(); return; }
    turretG.position.y = wreckSeat.y + Math.max(h, settleY);
    // r6: lateral drift 0.6 -> 1.3 m — the tumbling silhouette separates
    // from the smoke column and the settle pose lands where the arc points
    turretG.position.x = wreckSeat.x + popArcAt(t, v0).x;
    turretG.rotation.y = popYaw0 + POP_SPIN * popScale * t;
    turretG.rotation.z = Math.min(0.16 + t * 0.45, 0.7) * popScale;
    gunG.rotation.x = Math.min(0.12 + t * 0.25, 0.3);
  }

  function captureWreckMaterials(): void {
    // Capture at the intact -> destroyed edge so later-added decoration and
    // swapped meshes participate in the burn and can be restored exactly.
    originalMats.length = 0;
    if (geometryOnly) return;
    root.traverse((object) => {
      if (!isVehicleMesh(object)) return;
      originalMats.push([object, object.material, object.visible]);
    });
  }

  function applyWreckMaterials(): void {
    if (geometryOnly) return;
    for (const [mesh] of originalMats) {
      if (!mesh.visible) continue;
      // Shadow proxies retain their colorWrite:false material so they keep
      // casting the wreck silhouette without rendering an opaque proxy.
      const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      if (!materials[0] || materials[0].colorWrite === false) continue;
      if (materials.length > 1) {
        for (const material of materials) applyBurnHook(material, burnU);
      } else if (!applyBurnHook(materials[0], burnU)) {
        mesh.material = mats.burnt;
      }
    }
  }

  /** The largest identity-placed mesh of a rig group (its plates authored in the group's frame), for the dent plan. */
  function partPlates(group: THREE.Object3D, name: string, frame: THREE.Matrix4 = _identity4): THREE.Mesh | null {
    let best: THREE.Mesh | null = null, most = 0;
    for (const child of group.children) {
      if (!(child instanceof THREE.Mesh) || child instanceof THREE.InstancedMesh || !child.geometry?.attributes?.position) continue;
      if (!child.matrix.equals(frame)) continue;
      const count = child.geometry.attributes.position.count + (child.name === name ? 1e9 : 0);
      if (count > most) { most = count; best = child; }
    }
    return best;
  }

  function writeDents(dents: WreckDent[], centres: THREE.Vector4[], dirs: THREE.Vector4[]): void {
    for (let i = 0; i < centres.length; i++) {
      const d = dents[i];
      if (d) { centres[i].set(d.cx, d.cy, d.cz, d.r2); dirs[i].set(d.dx, d.dy, d.dz, d.depth); }
      else { centres[i].set(0, 0, 0, 0); dirs[i].set(0, 0, 0, 0); }
    }
  }

  /**
   * Plan the kill's crumple (wreckDents.ts) on the burn seed: the hull's and the turret's dents into the burn hook's
   * uniforms, the gun's meshes swapped for bent copies. The bake's hulks take the same dents and bend on the CPU
   * (world/wreckCrumple.ts).
   */
  function planLiveCrumple(pop: boolean): void {
    if (geometryOnly) return;
    const rng = wreckRandom(((burnU.uBurnSeed.value * 1000) | 0) ^ 0x7e3c11);
    const box = new THREE.Box3();
    // a baked turret squash leaves the turret's plates at its frame, not rig_turret's identity (turretRigScale.ts)
    const hullPlates = partPlates(hullG, 'hull'), turretPlates = partPlates(turretG, 'turret', turretSection?.frame);
    const hullDents: WreckDent[] = [], turretDents: WreckDent[] = [];
    if (hullPlates) {
      hullPlates.geometry.computeBoundingBox();
      planDents(dentSamples(hullPlates.geometry, null), LIVE_HULL_DENTS, 0.6, 1.2, 0.13, 0.28, rng, hullDents,
        box.copy(hullPlates.geometry.boundingBox!).getCenter(new THREE.Vector3()));
      // (233) the turret ring's race gives way to no dent: each held to a few cm on its rim (turretRingWell.ts, through
      // its lazy module: before it lands there is no ring to keep round either)
      turretRingModule()?.capTurretRingDents(hullDents, turretRing.seat());
    }
    if (turretPlates) {
      turretPlates.geometry.computeBoundingBox();
      planDents(dentSamples(turretPlates.geometry, null), LIVE_TURRET_DENTS, 0.4, 0.9, 0.1, 0.22, rng, turretDents,
        box.copy(turretPlates.geometry.boundingBox!).getCenter(new THREE.Vector3()));
    }
    writeDents(hullDents, burnU.uCrHull.value, burnU.uCrHullDir.value);
    writeDents(turretDents, burnU.uCrTur.value, burnU.uCrTurDir.value);
    // the frames by reference: the turret's moves with its pop (a baked squash: the plates' own frame, which every part
    // that sat at rig_turret's identity now shares)
    burnU.uCrHullW.value = hullG.matrixWorld;
    burnU.uCrTurW.value = (turretSection && turretPlates ? turretPlates : turretG).matrixWorld;
    burnU.uCrOn.value = hullDents.length || turretDents.length ? 1 : 0;
    // the gun: past a point along it the barrel bends (down, or any way on a turret the blast threw)
    gunG.updateMatrixWorld(true);
    const gunInv = gunG.matrixWorld.clone().invert();
    const gunMeshes: THREE.Mesh[] = [];
    gunG.traverse((object) => { if (object instanceof THREE.Mesh) gunMeshes.push(object); });
    const toGun = new THREE.Matrix4();
    const span = wreckBarrelSpan(gunMeshes, (mesh) => toGun.multiplyMatrices(gunInv, mesh.matrixWorld));
    if (!span) return;
    const bend = planBend(span.zMin, span.zMax, rng, pop);
    if (!bend) return;
    // the plan the gun took, in its frame (wreckGunBend.selftest holds every drawn piece to it)
    gunG.userData.wreckBend = bend;
    gunG.traverse((object) => {
      if (!(object instanceof THREE.Mesh) || object instanceof THREE.InstancedMesh || !object.geometry?.attributes?.position) return;
      // (f17, 218: articulatedShadowBatchIntegration) the authored shadow proxies are never mutated: the articulated
      // shadow batch holds their packed copies, so the bend stays on the drawn gun
      if (object.userData.authoredShadowProxy) return;
      toGun.multiplyMatrices(gunInv, object.matrixWorld);
      // cut along the crease first: a long tube with corners only at its ends bends as a straight chord beside the rest
      const bent = cutAtKink(object.geometry, bend, toGun);
      bendGeometry(bent, bend, toGun, toGun.clone().invert());
      bent.computeBoundingBox();
      bent.computeBoundingSphere();
      liveBentGun.push([object, object.geometry]);
      object.geometry = bent;
    });
  }

  function closeInteriorFills(): void {
    for (const mesh of interiorFillMeshes) {
      const closed = closedInteriorFillGeometry(mesh);
      if (!closed) continue;
      wreckFills.push([mesh, mesh.geometry, closed]);
      mesh.geometry = closed;
    }
  }

  function reopenInteriorFills(): void {
    for (const [mesh, drawn, closed] of wreckFills) {
      mesh.geometry = drawn;
      closed.dispose();
    }
    wreckFills.length = 0;
  }

  function resetLiveCrumple(): void {
    burnU.uCrOn.value = 0;
    for (const [mesh, original] of liveBentGun) {
      const bent = mesh.geometry;
      mesh.geometry = original;
      if (bent !== original) bent.dispose();
    }
    liveBentGun.length = 0;
    delete gunG.userData.wreckBend;
  }

  function startWreckPresentation(ageS: number): void {
    burnU.uBurnLo.value = root.position.y + 0.15;
    burnU.uBurnHi.value = root.position.y + spec.dims.heightM + 0.35;
    for (const decal of decalMeshes) decal.visible = false;
    wreckAge = ageS;
    burnU.uBurnT.value = ageS;
    // the ring plate takes the hull's dents as the burn hook ramps them in (turretRingWell.ts)
    turretRing.ramp(ageS);
    // (fx 8p) the fire: the turret ring at the kill (before a cook-off throws the turret); the char's reach from it, its
    // start and its spread (a plain kill's; launchDestroyedTurret speeds a cook-off's)
    turretG.getWorldPosition(burnU.uBurnO.value);
    burnU.uBurnK.value.set(burnReachM * Math.abs(root.scale.x || 1), BURN_CHAR_DELAY_S, BURN_SPREAD_PLAIN_S, 0);
    // (the combat review 10-13: a thrown turret read as "a red radial pinwheel on a rod": its charred face and gun glowing
    // ember-red in flight) the kill's fire-lit glow starts at the hull's own level; a flying turret takes less of it
    burnU.uBurnGlow.value = Math.exp(-ageS / 0.9);
    burnU.uBurnEmber.value = emberHeat(ageS);
    mats.burnt.emissiveIntensity = 0.035 + 0.55 * Math.exp(-ageS / 8);
    // a body-driven turret eases its gun from its last lay (wreckTurretDriver); the bake's table drops it at once
    if (!turretDriver?.drives) gunG.rotation.x = 0.12;
    wreckSeat.copy(turretG.position);
    wreckSeatScale.copy(turretG.scale);
    popYaw0 = turretG.rotation.y;
  }

  // (declared after startWreckPresentation, which only runs at a kill, long after the visual's build has run these)
  /** (fx 8p, wave 356's critic on a plain kill: the burn read "a material swap, not fire damage") the kill's char waits
   *  for the fire to take hold, then spreads out of the turret ring across the hull, a cook-off's fire faster than a
   *  plain kill's or a burn-out's (materials.ts BURN_DIFFUSE_GLSL reads uBurnO and uBurnK) */
  // (fx 9, wave 405: "char comes late and all at once") the fire takes hold in under half a second; the front then grows
  // steadily (materials.ts: its reach as the root of the time)
  const BURN_CHAR_DELAY_S = 0.4, BURN_SPREAD_COOKOFF_S = 5.4, BURN_SPREAD_PLAIN_S = 8.4;
  /** The hull's reach from the turret ring (m): its footprint's farthest corner. */
  const burnReachM = Math.hypot(0.5 * spec.dims.hullLengthM + Math.abs(armor.turretPivot[2]),
    0.5 * spec.dims.widthM + Math.abs(armor.turretPivot[0]));
  /** The burn's heat (after dcore's wave 350 fix: "embers should glow and fade, not sit as static dots"): none until the
   *  fire takes hold, up as the char comes, then cooling to nothing (no floor: a cold wreck has no glowing specks). */
  function emberHeat(ageS: number): number {
    const t = ageS - BURN_CHAR_DELAY_S;
    if (!(t > 0)) return 0;
    return 0.95 * Math.min(1, t / 0.8) * Math.exp(-t / 7);
  }

  function launchDestroyedTurret(pop: boolean, ageS: number, explicitAge: boolean): void {
    // (fx 8p) a cook-off's fire spreads its char faster than a plain kill's or a burn-out's, whether its turret then
    // flies as a body (the turret driver) or on the table's arc
    burnU.uBurnK.value.z = pop ? BURN_SPREAD_COOKOFF_S : BURN_SPREAD_PLAIN_S;
    if (turretDriver) {
      turretFlying = false;
      turretDriver.begin(pop, wreckSeat, explicitAge ? ageS : null);
      if (turretDriver.active) return;
    }
    popScale = pop ? 1 : 0.22;
    popActive = true;
    popT = ageS;
    popTrailAcc = 0;
    applyPop();
  }

  /** The one writer of wreckState and its `destroyed` mirror (wreckLifecycle.ts): the move this event makes. */
  function moveWreck(event: TankWreckEvent): TankWreckMove {
    const move = tankWreckMove(wreckState, event, wreckAge);
    wreckState = tankWreckNext(wreckState, move, event.kind === 'destroy' && event.pop);
    destroyed = isWreckState(wreckState);
    if (move === 'reset' || move === 'dispose') wreckLife++;
    return move;
  }

  /** setDestroyed's entry (wreckLifecycle.ts): true when a new wreck is to be laid. A young plain wreck's late cook-off
   *  cause (`lateCause`, named only by the network presentation) upgrades it here; every other repeat, and a disposed
   *  visual, does nothing. */
  function enterWreck(opts: { pop?: boolean; lateCause?: boolean } | undefined): boolean {
    const move = moveWreck({ kind: 'destroy', pop: !!(opts && opts.pop), lateCause: !!(opts && opts.lateCause) });
    if (move === 'upgrade') upgradeToCookOff();
    return move === 'wreck';
  }

  /**
   * (2026-11-02 audit F10) A young plain wreck learns it was a cook-off (a network peer: the row's DESTROYED flag
   * landed before the tank_destroyed event that carries the cause): the cook-off's char spread and gun bend, and its
   * turret thrown as a cook-off's. A body the authority owns flies as the authority threw it (only its trail changes);
   * a turret thrown here goes again from its seat (a plain kill's hop is a few centimetres: no visible jump).
   */
  function upgradeToCookOff(): void {
    burnU.uBurnK.value.z = BURN_SPREAD_COOKOFF_S;
    resetLiveCrumple();
    planLiveCrumple(true);
    if (turretDriver?.active) { turretDriver.upgradePop(); return; }
    turretG.position.copy(wreckSeat);
    turretG.rotation.set(0, popYaw0, 0);
    popScale = 1;
    popActive = true;
    popT = 0;
    popTrailAcc = 0;
    applyPop();
  }

  let releaseBattleGeometry: (() => void) | undefined;
  const visual: TankVisual = {
    root,
    specId,
    dims: { lengthM: spec.dims.overallLengthM, widthM: spec.dims.widthM, heightM: spec.dims.heightM },
    boundingRadiusM: armor.boundingRadiusM,
    // Stable chassis anchor used by live neutral-presentation surfaces.
    presentationAnchor,
    // Generated rendered-mass anchor used only by exported asset framing.
    assetPresentationAnchor,
    // as-built rest contact metadata for the movement support solve (see the
    // measureRestContact note; state.ts stamps it onto the battle entity)
    contactGeom,
    // Lowest conservative rest-pose envelope used only to seat a neutral
    // showroom/gallery visual on a rigid surface. Battle movement continues
    // to use contactGeom.bottomYM, the load-bearing flat track run.
    presentationFloorYM,
    // Exact authored running-gear contact line. Garage turntables use this
    // instead of the conservative visible-envelope floor so belly fittings do
    // not leave the tracks visibly hovering above the concrete.
    presentationTrackFloorYM,

    /** Seat the neutral rest-pose envelope on a world-space horizontal plane. */
    seatOnFloor(floorYM = 0) {
      if (!presentationFloorMeasured) {
        const measured = measurePresentationFloor(root);
        presentationFloorYM = typeof measured === 'number' && Number.isFinite(measured)
          ? measured
          : (presentationFloorFrom(null, this.contactGeom) ?? 0);
        this.presentationFloorYM = presentationFloorYM;
        presentationFloorMeasured = true;
      }
      root.position.y = floorYM - continuousShoeFloor(this.presentationFloorYM, continuousRootFloor()) * root.scale.y;
      return root.position.y;
    },

    /** Seat the load-bearing track run on a rigid presentation surface. */
    seatRunningGearOnFloor(floorYM = 0) {
      const trackFloorYM = continuousShoeFloor(this.presentationTrackFloorYM ?? Infinity, continuousRootFloor());
      if (typeof trackFloorYM !== 'number' || !Number.isFinite(trackFloorYM)) {
        return this.seatOnFloor(floorYM);
      }
      root.position.y = floorYM - trackFloorYM * root.scale.y;
      return root.position.y;
    },

    /** Solve the rig origin for a requested world-space chassis center. */
    rootPositionForPresentationPoint(xM, zM, yawRad, out) {
      const ax = presentationAnchor.xM;
      const az = presentationAnchor.zM;
      out.x = xM - (Math.cos(yawRad) * ax + Math.sin(yawRad) * az);
      out.z = zM - (-Math.sin(yawRad) * ax + Math.cos(yawRad) * az);
      return out;
    },

    /**
     * Put the neutral vehicle's structural center on a point in its parent's
     * X/Z plane. Presentation roots use yaw-only rotation, so solving the
     * rotated local anchor here keeps garage/gallery placement independent of
     * the historical rig origin without mutating certified vehicle geometry.
     */
    centerOnPresentationPoint(xM = 0, zM = 0) {
      return this.rootPositionForPresentationPoint(xM, zM, root.rotation.y, root.position);
    },

    /** Resolve the canonical anchor in world space into caller-owned storage. */
    presentationAnchorWorld(out) {
      root.updateMatrixWorld(true);
      return out.set(presentationAnchor.xM, 0, presentationAnchor.zM)
        .applyMatrix4(root.matrixWorld);
    },

    /**
     * Promote a showroom visual into a simulation-ready actor without
     * rebuilding its procedural geometry, textures, or shaders. Static
     * previews deliberately defer the exact rest-contact scan; the first
     * promotion performs that scan once and publishes the same receipt a
     * normal battle build would have produced.
     */
    prepareForSimulation() {
      if (this.contactGeom) return this.contactGeom;
      const prepared = composeContactGeom(measureRestContact(root));
      if (!prepared) return null;
      contactGeom = prepared;
      this.contactGeom = prepared;
      root.userData.contactGeom = prepared;
      presentationFloorYM = presentationFloorFrom(null, prepared) ?? 0;
      this.presentationFloorYM = presentationFloorYM;
      presentationFloorMeasured = false;
      return prepared;
    },

    /**
     * Apply a TankState (§2.4) to the visual hierarchy.
     * @param {object} state TankState
     * @param {number} [dt=SIM_STEP] real frame delta seconds for the
     *   self-timed animation layers (recoil, turret pop, ember cooldown,
     *   flinch fallback). Defaults to 1/60 so per-call composers (which
     *   step the recoil by calling this N times) keep their contract; the
     *   render loop should pass its true dt so a 120 Hz client does not
     *   play the recuperator cycle twice as fast.
     * @param {number} [viewDistM] camera distance for battle-detail LOD
     * @param {object|null} [presentationState] read-only interpolated pose;
     *   authority remains in `state` for queued impulses and gameplay.
     * @param {boolean} [detailVisible] false when the actor is outside the
     *   camera guard band; exact running gear catches up on re-entry.
     */
    syncFromState(stateValue, dt = SIM_STEP, viewDistM, presentationStateValue = null, detailVisible = true) {
      if (P.gear?.continuousShoeFloorYM !== undefined) continuousRootFloor();
      const state = requireTankPoseState(stateValue);
      const presentationState = presentationStateValue == null
        ? null
        : requireTankPoseState(presentationStateValue);
      // Neither state is ever written: queued recoil / flinch impulses drive the
      // visual's own spring (audit M9). A presentation state is a read-only,
      // allocation-free interpolated view used for transforms and running-gear phase.
      const renderState = presentationState || state;
      const syncFromStateAssemblyStage1 = (): void => {
        if (battleDetailGroups.length) {
          // Hysteresis keeps a bot hovering at the handoff from churning scene
          // children. Undefined distance is an inspection/cinematic contract:
          // studio, staged shots and killcam ghosts always restore exact detail.
          const shouldAttach = viewDistM === undefined
            || (battleDetailsAttached ? viewDistM < 122 : viewDistM < 96);
          setBattleDetailsAttached(shouldAttach);
        }
        let detailChanged = false;
        if (mobileDetailObjects.length) {
          // Hysteresis prevents tiny cosmetics from toggling when a vehicle
          // hovers around the handoff. Callers without a battle-camera distance
          // are inspection contexts (garage/studio/killcam) and keep all detail.
          const shouldShow = viewDistM === undefined
            || (mobileDetailsVisible ? viewDistM < 66 : viewDistM < 52);
          if (shouldShow !== mobileDetailsVisible) {
            mobileDetailsVisible = shouldShow;
            detailChanged = true;
            for (const record of mobileDetailObjects) {
              record.object.visible = record.baseVisible && shouldShow;
            }
          }
        }
        if (farMergeRuns.length) {
          // (perf-250) the far copies past FAR_MERGE_ENTER_M of screen-equivalent distance; the parts themselves, the
          // identity build to the byte, nearer, in every inspection context (no distance: the killcam, the Garage, the
          // Studio) and on a wreck
          farMergeDue = viewDistM !== undefined && !destroyed
            && (farMergeDue ? viewDistM >= FAR_MERGE_RETURN_M : viewDistM >= FAR_MERGE_ENTER_M);
          const far = farMergeDue && !nearHull.whole();
          if (far !== farMergeMode.far || detailChanged) applyFarMerge(far);
        }
        if (farLodEnabled) {
          // (perf-255) the far LOD past FAR_LOD_ENTER_M of screen-equivalent distance (back under FAR_LOD_RETURN_M); never
          // with no distance (an inspection view) or on a wreck
          const far = viewDistM !== undefined && !destroyed
            && (farLodActive ? viewDistM >= FAR_LOD_RETURN_M : viewDistM >= FAR_LOD_ENTER_M);
          // (the far LOD, its wheel stations too, is built from the parts on the camera's layer)
          if (far ? !farLodActive : !farLod && viewDistM !== undefined && viewDistM >= GEAR_LOD_ENTER_M) nearHull.stop();
          if (far !== farLodActive) setFarLod(far);
          // (far-hull-273) the one far hull draw: built a slice a frame after the stand-ins (one vehicle at a time), then
          // taking its live pieces' edits in, outside the render
          if (farLodActive && farLod && farHullDrawEnabled()) {
            if (!farLod.drawTried) {
              stepFarHullDraw(farLod);
            } else farLod.draw?.update();
          }
          // (local-fps-265) the wheel stations alone from GEAR_LOD_ENTER_M (back under GEAR_LOD_RETURN_M), under the same
          // terms: never in an inspection view or on a wreck
          const gearFar = viewDistM !== undefined && !destroyed
            && (gearLodActive ? viewDistM >= GEAR_LOD_RETURN_M : viewDistM >= GEAR_LOD_ENTER_M);
          if (gearFar) nearHull.gearFar(true);
          if (gearFar !== gearLodActive) setGearLod(gearFar);
          if (!gearFar) nearHull.gearFar(false);
          nearHull.sync(viewDistM, !destroyed && !farLodActive, detailVisible);
        }
        root.position.copy(renderState.pos);
      };
      syncFromStateAssemblyStage1();
      // r5 fx-clock advancement for the SELF-TIMED timelines (recoil, pop,
      // wreck char/embers): see the lastFxS note above. adv == dt live;
      // adv == 0 while the shared clock is pinned; adv == the pinned step
      // when a stepped capture moves it. Clamped like the fx tickDt so one
      // stepped jump can never replay minutes of cooldown.
      const nowFx = fxNow();
      let adv = dt;
      const syncFromStateAssemblyStage2 = (): void => {
        if (nowFx !== null) {
          adv = lastFxS === null ? 0 : Math.min(Math.max(nowFx - lastFxS, 0), 8);
          lastFxS = nowFx;
        }
      };
      syncFromStateAssemblyStage2();
      // Turn-lean sway: the hull banks INTO speed × yaw-rate (visual layer on
      // top of the sim's 4-corner attitude spring).
      const swayTarget = destroyed ? 0
        : Math.max(-0.10, Math.min(0.10, renderState.yawRate * renderState.speed * 0.035));
      const syncFromStateGunStage1 = (): void => {
        sway += (swayTarget - sway) * (1 - Math.exp(-Math.max(0, dt) / 0.158));
        // Gun-fire hull rock: recoil reaction fed through the flinch spring —
        // firing pitches the hull 2-3 deg away from the gun azimuth then
        // settles (r5: the 1.2 magnitude was imperceptible from third person).
        if (recoilPending) {
          recoilPending = false;
          if (!destroyed) {
            const yawW = renderState.yaw + renderState.turretYaw;
            // r5: 2.6 -> 3.4 — the fire rock-back must survive 2-3 frames at 60
            // fps from a profile camera (r4: no hull reaction visible post-shot)
            // r5: 3.4 -> 4.4 — the shot must visibly compress the rear
            // suspension ~2-3 deg for ~0.4 s from 13 m side-on (r4 minor:
            // "no perceptible rock/pitch between 17 ms and 300 ms")
            const mag = 4.4 * Math.min(1.4, ((spec.gun && spec.gun.caliberMm) || 100) / 100)
              * recoilPendingScale;
            visual.hitFlinch(-Math.sin(yawW), -Math.cos(yawW), mag, state.yaw);
            // §5.362 tubeless mounts (casemate hull-printed cannons): the
            // recuperator stroke is suppressed (recoilHasTube), so the chassis
            // carries its share — a second, smaller impulse stacks past the
            // per-call flinch cap (S-tank rigid-mount read: the whole vehicle
            // recoils).
            if (!recoilHasTube) {
              visual.hitFlinch(-Math.sin(yawW), -Math.cos(yawW), mag * 0.6, state.yaw);
            }
          }
          recoilPendingScale = 1;
        }
      };
      syncFromStateGunStage1();
      // Hit-flinch: caliber-scaled damped rock layered onto pitch/roll, the
      // visual's own spring (audit M9) stepped on the fx clock like the other
      // self-timed timelines, in steps short enough to stay stable.
      const syncFromStateAssemblyStage3 = (): void => {
        if (pendFlinchPV !== 0 || pendFlinchRV !== 0) {
          flinchPV += pendFlinchPV;
          flinchRV += pendFlinchRV;
          pendFlinchPV = pendFlinchRV = 0;
        }
        let left = Math.min(Math.max(0, adv), FLINCH_MAX_ADVANCE_S);
        while (left > 1e-9 && (flinchP !== 0 || flinchR !== 0 || flinchPV !== 0 || flinchRV !== 0)) {
          const h = Math.min(left, FLINCH_MAX_STEP_S);
          left -= h;
          flinchPV += (-FLINCH_W * FLINCH_W * flinchP - 2 * FLINCH_Z * FLINCH_W * flinchPV) * h;
          flinchP += flinchPV * h;
          flinchRV += (-FLINCH_W * FLINCH_W * flinchR - 2 * FLINCH_Z * FLINCH_W * flinchRV) * h;
          flinchR += flinchRV * h;
          if (Math.abs(flinchP) + Math.abs(flinchPV) + Math.abs(flinchR) + Math.abs(flinchRV) < 1e-4) {
            flinchP = flinchR = flinchPV = flinchRV = 0;
          }
        }
      };
      syncFromStateAssemblyStage3();
      // r5 terrain-contact gate: the rock/settle suspension spring is now
      // integrated by the SIM (movement.ts state._susp — the same spring,
      // same constants, stepped once per fixed sim tick) so the terrain
      // SUPPORT SOLVE can raise pos.y against the EXACT rendered attitude.
      // A second self-timed copy here desynced from the sim at any render
      // rate != 60 fps and re-buried the tracks 5-10 cm. Read the sim's
      // values (guards: killcam ghosts / staged poses may pass states
      // without the mirror fields).
      const syncFromStateAssemblyStage4 = (): void => {
        if (!destroyed) {
          // r6: read the sim spring, then amplify the transient for the
          // RENDERED attitude only (SUSP_VIS_* above) so accel squat, brake
          // dive and turn roll are readable at gameplay camera distances.
          suspP = renderState._susp ? renderState._susp.p * SUSP_VIS_P : suspP;
          suspR = renderState._susp ? renderState._susp.r * SUSP_VIS_R : suspR;
          if (renderState._swayEst !== undefined) sway = renderState._swayEst * SWAY_VIS;
          // NO height compensation here: movement.ts support-solves state.pos.y
          // at the SAME amplified pose (SUSP_VIS_*/SWAY_VIS mirrored there) so
          // the terrain-contact guarantee holds exactly at the rendered
          // attitude — the old half-lift hack floated the whole contact patch
          // 12-17 cm during full-speed turns (r1 drive gate evidence).
        }
        root.rotation.set(-(renderState.visualPitch + suspP) + flinchP, renderState.yaw,
          renderState.visualRoll + suspR + sway + flinchR, 'YXZ');
        // the sim seated the tracks at the unrocked pose: the rock pivots the hull on them, not through the ground
        flinchLift = flinchContactLift(-(renderState.visualPitch + suspP), renderState.visualRoll + suspR + sway);
        if (flinchLift > 0) root.position.y = renderState.pos.y + flinchLift;
      };
      syncFromStateAssemblyStage4();
      const syncFromStateAssemblyStage5 = (): void => {
        if (destroyed) {
          // wreck: turret pose owned by the pop/settle animation, gun droops.
          // r5: pop/char/embers advance by the FX CLOCK (adv), so stepped
          // captures catch the arc mid-air and the char mid-spread.
          if (popActive) { popT += adv; applyPop(); }
          else if (turretDriver?.active) turretFlying = turretDriver.update(Math.max(0, wreckAge + adv), adv);
          // r6 burn-front + ember drive: the whole wreck's char/glow rides the
          // shared burn uniforms (see burnU note); (fx 8p) the front spreads out
          // of the turret ring over seconds once the fire has taken hold
          // (uBurnO/uBurnK, set at the kill), its edge glowing only near the
          // fire, and its ember cracks flare as it reaches them and cool while
          // the hull's heat (emberHeat) cools to nothing.
          if (wreckAge >= 0) {
            wreckAge += adv;
            burnU.uBurnT.value = wreckAge;
            turretRing.ramp(wreckAge);
            const decay = Math.exp(-wreckAge / 8);
            // r7: glow tau 1.5 -> 0.9 s — the fire-lit wash must collapse with
            // the fireball; at 1.5 s it held the whole darker char uniform
            // orange into the 2-3 s window (probe destroy_2_5s flood).
            burnU.uBurnGlow.value = Math.exp(-wreckAge / 0.9) * (popActive || turretFlying ? 0.45 : 1.0);
            burnU.uBurnEmber.value = emberHeat(wreckAge) * (0.65 + 0.35 * Math.sin(wreckAge * 2.4 + emberPhase));
            // legacy shared-burnt fallback (non-standard materials only)
            mats.burnt.emissiveIntensity = 0.035 + 0.55 * decay *
              (0.55 + 0.45 * Math.sin(wreckAge * 2.4 + emberPhase));
          }
        } else {
          // TWO-PLANE GUN STABILIZATION. movement.ts solves turretYaw/gunPitch
          // in the canonical authority hull (visualPitch/visualRoll), while the
          // rendered chassis deliberately adds amplified suspension rock, turn
          // lean and hit/recoil flinch for weight. Applying the canonical angles
          // verbatim after those layers made the visible bore bob up to several
          // degrees away from the true shell line. Re-express that canonical
          // WORLD direction in the final rendered root frame so the gun alone
          // counter-rotates the cosmetic chassis motion; simulation angles,
          // traverse limits, snapshots and multiplayer authority stay unchanged.
          const extraPitch = suspP - flinchP;
          const extraRoll = suspR + sway + flinchR;
          if (Math.abs(extraPitch) + Math.abs(extraRoll) > 1e-6) {
            const cosPitch = Math.cos(renderState.gunPitch);
            _stabilizedDir.set(
              Math.sin(renderState.turretYaw) * cosPitch,
              Math.sin(renderState.gunPitch),
              Math.cos(renderState.turretYaw) * cosPitch,
            );
            _stabilizedEuler.set(-renderState.visualPitch, renderState.yaw,
              renderState.visualRoll, 'YXZ');
            _stabilizedQ.setFromEuler(_stabilizedEuler);
            _stabilizedDir.applyQuaternion(_stabilizedQ);
            _stabilizedQ.copy(root.quaternion).invert();
            _stabilizedDir.applyQuaternion(_stabilizedQ).normalize();
            turretG.rotation.y = Math.atan2(_stabilizedDir.x, _stabilizedDir.z);
            gunG.rotation.x = -Math.atan2(
              _stabilizedDir.y,
              Math.hypot(_stabilizedDir.x, _stabilizedDir.z),
            );
          } else {
            turretG.rotation.y = renderState.turretYaw;
            gunG.rotation.x = -renderState.gunPitch;
          }
        }
        // PERF (120 Hz): the track dressing below — per-wheel heightAt conform
        // plus link/band/wheel instance matrices — follows elapsed-time cadence
        // outside close combat. Wheel spin and link scroll place from ABSOLUTE
        // track scroll, so skipped presentation frames cannot accumulate drift.
        // Callers that omit viewDistM (studio, killcam, staged poses, probes)
        // always retain full-rate animation.
        gearAccumDt = Math.min(0.12, gearAccumDt + Math.max(0, dt || 0));
      };
      syncFromStateAssemblyStage5();
      const gearInterval = viewDistM === undefined || viewDistM <= GEAR_FULL_RATE_M
        ? 0
        : (viewDistM <= GEAR_MID_RATE_M ? GEAR_MID_INTERVAL_S : GEAR_FAR_INTERVAL_S);
      const gearNow = gearInterval === 0 || gearAccumDt + 1e-6 >= gearInterval;
      const gearStepDt = gearAccumDt;
      // (perf-255) a far-LOD'd vehicle's gear rests: its stand-in draws (the bands hold their last pose)
      const gearVisible = root.visible !== false && detailVisible !== false && !farLodActive && !gearLodActive;
      const syncFromStateAssemblyStage6 = (): void => {
        if (gearVisible !== gearWasVisible) {
          if (gearVisible) gearForceUpdate = true;
          gearWasVisible = gearVisible;
        }
      };
      syncFromStateAssemblyStage6();
      P.gear?.updateDebris?.(adv, groundSampler);
      const gearPitch = renderState.visualPitch + suspP - flinchP;
      const gearRoll = renderState.visualRoll + suspR + sway + flinchR;
      const gearPoseDirty = gearForceUpdate || gearSettling
        || Math.abs(renderState.trackScroll.l - gearLastL) > 0.001
        || Math.abs(renderState.trackScroll.r - gearLastR) > 0.001
        || Math.abs(renderState.pos.x - gearLastX) > 0.0025
        || Math.abs(renderState.pos.y - gearLastY) > 0.0025
        || Math.abs(renderState.pos.z - gearLastZ) > 0.0025
        || Math.abs(renderState.yaw - gearLastYaw) > 0.0004
        || Math.abs(gearPitch - gearLastPitch) > 0.0004
        || Math.abs(gearRoll - gearLastRoll) > 0.0004;
      // Per-wheel suspension conformance before the gear placement pass.
      // Parked and hidden actors retain their last exact matrices instead of
      // re-uploading every wheel and shoe buffer at the render refresh rate.
      const syncFromStateAssemblyStage7 = (): void => {
        if (P.gear && gearVisible && gearNow && gearPoseDirty) {
          gearSettling = false;
          if (groundSampler && !destroyed) {
          // gameplay_feel r5: conform at the EXACT rendered attitude (see the
          // conform() jsdoc) — root.rotation was just set from these terms.
            gearSettling = !!P.gear.conform(
              flinchLift > 0 ? liftedPose(renderState) : renderState, groundSampler, gearPitch, gearRoll, gearStepDt,
              root.scale.x,
            );
          }
          P.gear.update(renderState.trackScroll.l, renderState.trackScroll.r, gearStepDt);
          gearLastL = renderState.trackScroll.l;
          gearLastR = renderState.trackScroll.r;
          gearSurfaceLastL = renderState.trackScroll.l;
          gearSurfaceLastR = renderState.trackScroll.r;
          gearLastX = renderState.pos.x;
          gearLastY = renderState.pos.y;
          gearLastZ = renderState.pos.z;
          gearLastYaw = renderState.yaw;
          gearLastPitch = gearPitch;
          gearLastRoll = gearRoll;
          gearForceUpdate = false;
        } else if (P.gear && gearVisible && P.gear.updateSurface
            && (!Number.isFinite(gearSurfaceLastL) || !Number.isFinite(gearSurfaceLastR)
              || Math.abs(renderState.trackScroll.l - gearSurfaceLastL) > 1e-6
              || Math.abs(renderState.trackScroll.r - gearSurfaceLastR) > 1e-6)) {
          // Keep the cheap visible phase continuous between 30/15 Hz distant
          // conformance passes. This updates track UVs and end-wheel spin only;
          // terrain sampling, band deformation, and road-wheel matrices remain
          // cadence-limited. Parked tanks now retain the identical phase
          // without rewriting every BatchedMesh matrix texture each frame.
          P.gear.updateSurface(renderState.trackScroll.l, renderState.trackScroll.r);
          gearSurfaceLastL = renderState.trackScroll.l;
          gearSurfaceLastR = renderState.trackScroll.r;
        }
        if (gearNow) gearAccumDt = 0;
      };
      syncFromStateAssemblyStage7();
      // §5.362: per-shot stroke profile — cannon recuperate cycle vs the
      // short autocannon-belt shudder (selected by recoilKick's impulseScale
      // contract; see the RAPID_* constants note).
      const rapidFit = recoilRapid && barrelGs.length > 1 ? Math.min(1, RAPID_CYCLE_S * barrelGs.length / RAPID_STROKE_S) : 1;
      const rBack = recoilRapid ? RAPID_BACK * rapidFit : REC_BACK;
      const rHold = recoilRapid ? RAPID_HOLD * rapidFit : REC_HOLD;
      const rReturn = recoilRapid ? RAPID_RETURN * rapidFit : REC_RETURN;
      const syncFromStateAssemblyStage8 = (): void => {
        if (recoilT < rBack + rHold + rReturn) {
          const syncFromStateAssemblyCourse1 = (): void => {
            recoilT += adv; // r5: recuperator rides the fx clock (see lastFxS)
            const t = recoilT;
            let k;
            if (t < rBack) {
              // r7 (critic: recoil timeline lags the flash — muzzle travel ~0 at
              // 17 ms so the peak-flash frame shows the gun in battery): the
              // sine ease-IN put only 29% of travel inside 20 ms. pow 0.42
              // front-loads the stroke (>=50% of REC_AMP by 20 ms — real guns
              // are near full recoil when the flash peaks) while the hold +
              // stretched hydraulic return keep the 30 fps readability.
              k = Math.pow(t / rBack, 0.42);
            } else if (t < rBack + rHold) {
              k = 1;                                             // r2: out-of-battery hold
            } else {
              const u = Math.min((t - rBack - rHold) / rReturn, 1);
              k = Math.pow(1 - u, 1.7);                          // hydraulic return
            }
            // §5.362: the rapid throw is the FINAL 2-4 cm amplitude (the 0.18
            // belt impulseScale keeps damping the hull/camera response only);
            // the cannon throw keeps legacy impulseScale semantics. Tubeless
            // mounts (casemate hull-printed cannons) never slide — their budget
            // rides the boosted hull rock (see the recoilPending block).
            const amp = recoilRapid ? RAPID_AMP : REC_AMP * recoilScale;
            const independentTube = barrelGs.length > 1 && recoilBarrelIndex >= 0;
            recoilG.position.z = recoilHasTube && !independentTube ? -amp * k : 0;
            if (independentTube) {
              for (let index = 0; index < barrelGs.length; index++) {
                barrelGs[index].position.z = index === recoilBarrelIndex ? -amp * k : 0;
              }
            }
            if (!destroyed) {
              // Cradle rock: autocannons get a presentation minimum independent
              // of their stabilized hull impulse, so the gun motion remains
              // visible while the vehicle and reticle stay controllable.
              if (recoilHasTube) {
                const cradlePitch = recoilRapid ? 0.012 : 0.014 * recoilScale;
                gunG.rotation.x -= cradlePitch * k;
              }
              // §5.362 twin-plant asymmetric kick (spec.gun.muzzles): the
              // station yaws toward the firing barrel and the cradle dips a
              // touch onto that side, decaying with the same stroke curve.
              if (recoilYawAmp !== 0) {
                turretG.rotation.y += recoilYawAmp * k;
                recoilG.rotation.z = recoilRollAmp * k;
              }
            }
          };
          syncFromStateAssemblyCourse1();
        } else if (recoilG.position.z !== 0 || recoilG.rotation.z !== 0
          || (barrelGs.length > 0
            && (barrelGs[0].position.z !== 0 || barrelGs[1].position.z !== 0))) {
          const syncFromStateAssemblyCourse2 = (): void => {
            recoilG.position.z = 0;
            recoilG.rotation.z = 0;
            for (let index = 0; index < barrelGs.length; index++) barrelGs[index].position.z = 0;
          };
          syncFromStateAssemblyCourse2();
        }
      };
      syncFromStateAssemblyStage8();
      // 269: the rotary cluster spins up while the shots come and coasts down after them (gunRotorSpin.ts)
      if (gunRotorSpin) gunRotorSpin.advance(adv);
      // The stabilized sight direction may exceed a fixed casemate's bearing
      // under cosmetic roll/flinch. Keep its actual trunnion inside the same
      // mechanical traverse window used by movement; never change state aim.
      if (!destroyed && spec.armor.turretless) turretG.rotation.y = casemateGunYaw(spec, turretG.rotation.y);
    },

    /**
     * @param {THREE.Vector3} out
     * @param {number} [muzzleIndex] §5.362 twin-plant barrel selector: on
     *   `spec.gun.muzzles` ids returns THAT barrel's seated tip (recoil-local
     *   anchor, so a mid-stroke sample rides the recoiled tube). Omitted or
     *   single-bore: the legacy center anchor, byte-identical behavior.
     * @returns {THREE.Vector3} world-space muzzle tip
     */
    gunMuzzleWorld(out, muzzleIndex, guided = false) {
      if ((guided || spec.gun.fixedLaunchCanisters) && launcherTips.length) {
        const index = muzzleIndex ?? 0;
        return launcherTips[((index % launcherTips.length) + launcherTips.length) % launcherTips.length].getWorldPosition(out);
      }
      if (muzzleIndex != null && muzzleTips.length) {
        const n = muzzleTips.length;
        return muzzleTips[((muzzleIndex % n) + n) % n].getWorldPosition(out);
      }
      return muzzle.getWorldPosition(out);
    },
    /** @param {THREE.Vector3} out @returns {THREE.Vector3} world-space barrel
     *  axis (+Z of the authored recoil group). */
    gunDirWorld(out, muzzleIndex, launcher = false) {
      if ((launcher || spec.gun.fixedLaunchCanisters) && launcherTips.length) {
        const index = muzzleIndex ?? 0;
        return launcherTips[((index % launcherTips.length) + launcherTips.length) % launcherTips.length].getWorldDirection(out);
      }
      return muzzle.getWorldDirection(out);
    },
    /** @param {THREE.Vector3} out @returns {THREE.Vector3} world-space gun trunnion */
    gunPivotWorld(out) { return gunG.getWorldPosition(out); },
    trackHitbox: P.gear?.trackHitbox?.length ? trackHitboxInHullFrame(P.gear.trackHitbox, hullG) : null,
    launcherTipCount: launcherTips.length,
    /** @param {THREE.Vector3} out @returns {THREE.Vector3} world-space turret roof anchor */
    turretTopWorld(out) { return turretTop.getWorldPosition(out); },

    /**
     * Kick the barrel back (visual only; fx-clock timed) + queue the hull
     * rock. @param {number} [ageS=0] backdate the stroke — screenshot
     * composers pass the composed moment's age so a pinned-clock capture
     * still shows the gun out of battery (r5: recoil rides the fx clock, so
     * stepping syncFromState no longer advances it under a pinned clock).
     * @param {number} [impulseScale=1] per-shot strength (rapid IFV belts use
     *   the shared 0.18 scale; studio/legacy callers retain full strength).
     *   §5.362 contract: impulseScale < 1 selects the short autocannon-belt
     *   stroke profile (RAPID_*), full scale plays the cannon recuperate.
     * @param {number} [muzzleIndex] §5.362 twin-plant ids: which barrel
     *   fired (shot N -> muzzles[N % len]); omitted on a multi-muzzle id the
     *   visual alternates its own cursor (studio/bridge callers). Single
     *   bore: ignored.
     * @returns {?number} the barrel index this kick used (multi-muzzle ids
     *   only — flash composers spawn at gunMuzzleWorld(out, index)), else
     *   null.
     */
    recoilKick(ageS = 0, impulseScale = 1, muzzleIndex, guided = false) {
      if ((guided || spec.gun.fixedLaunchCanisters) && launcherTips.length) {
        // Do not cancel a backup cannon stroke that is already in flight.
        const index = muzzleIndex ?? launcherCursor++;
        return ((index % launcherTips.length) + launcherTips.length) % launcherTips.length;
      }
      gunRotorSpin?.kick();
      recoilT = Math.max(0, ageS);
      recoilScale = Math.max(0, Math.min(1, impulseScale));
      recoilRapid = recoilScale < 1;
      // a second shot before the next frame adds its rock to the pending one (hitFlinch caps the sum), never replaces it
      recoilPendingScale = recoilPending ? recoilPendingScale + recoilScale : recoilScale;
      recoilPending = true;
      if (spec.gun.fixedLaunchCanisters) {
        // An indexed missile launch leaves its tube and cradle seated.
        recoilScale = 0;
        recoilRapid = false;
        recoilPending = false;
      }
      recoilYawAmp = 0;
      recoilRollAmp = 0;
      recoilBarrelIndex = -1;
      if (muzzleTips.length < 2) return null;
      const n = muzzleTips.length;
      const idx = muzzleIndex != null
        ? ((muzzleIndex % n) + n) % n
        : (muzzleAltCursor++ % n);
      const def = spec.gun.muzzles?.[idx] || {};
      recoilBarrelIndex = idx;
      if (spec.gun.fixedLaunchCanisters) return idx;
      const side = Math.sign(def.x || 0);
      // asymmetric moment toward the firing barrel: the muzzle line sweeps
      // toward that side (~0.69 deg rapid) and the cradle visibly dips onto
      // it; only the firing tube travels, so the idle tube stays in battery.
      recoilYawAmp = side * 0.012;
      recoilRollAmp = -side * (recoilRapid ? 0.020 : 0.018);
      return idx;
    },

    /**
     * Give the visual a terrain sampler for per-wheel suspension conformance.
     * @param {?(x:number, z:number) => number} fn ground height query (null disables)
     */
    setGroundSampler(fn) {
      if (fn != null && typeof fn !== 'function') {
        throw new TypeError('Ground sampler must be a function or null');
      }
      groundSampler = fn == null ? null : fn as GroundSampler;
      gearForceUpdate = true;
      gearSettling = true;
    },

    /**
     * Receiving-end hull flinch: a caliber-scaled damped rock away from the
     * impact. Visual only.
     * @param {number} nx world impact-normal x @param {number} nz world z
     * @param {number} mag impulse scale (≈ caliberMm / 100)
     */
    hitFlinch(nx, nz, mag, stateYaw) {
      const yaw = stateYaw !== undefined ? stateYaw : root.rotation.y;
      const cy = Math.cos(yaw), sy = Math.sin(yaw);
      const f = nx * sy + nz * cy;   // forward component of the normal
      const r = nx * cy - nz * sy;   // right component
      // 0.18 (was 0.10): the r2 rock was sub-pixel at gameplay framing.
      // r5: clamp 2 -> 3.2 — the cap was silently eating the raised recoil
      // impulse (a 120 mm shot now peaks ~2.4 deg of hull pitch, readable
      // side-on at 13 m; incoming-hit flinches still arrive at mag <= 2).
      const imp = Math.min(mag, 3.2) * 0.18;
      // Accumulate into the visual's own spring, which syncFromState steps on the fx clock (audit M9: presentation only;
      // no sim state is written and the terrain-contact solve never reads the rock).
      pendFlinchPV += f * imp;       // frontal hit rocks the nose up/back
      pendFlinchRV += r * imp * 0.8;
    },

    /**
     * De-track / repair visual per side.
     * @param {'trackL'|'trackR'} module @param {boolean} broken
     */
    setWeaponModuleState(module, state) { weaponDamage.set(module, state); },
    setTrackState(module, broken) {
      if ((module === 'trackL' ? visualTrackLBroken : visualTrackRBroken) === broken) return;
      if (module === 'trackL') visualTrackLBroken = broken; else visualTrackRBroken = broken;
      if (P.gear && P.gear.setBroken) P.gear.setBroken(module, broken);
      gearForceUpdate = true;
    },

    /** Remove one exact authored or instanced ERA cluster. Idempotent. */
    stripEra(plateName) {
      const c = eraClusters.get(plateName);
      const authored = destructibleClusters.get(plateName);
      if (!c && !authored) return false;
      if (c) {
        _s.set(0, 0, 0);
        _q.identity();
        for (let i = c.start; i < c.end; i++) {
          const e = eraPlacements[i];
          if (!e._mesh) continue;
          _v.set(0, -1000, 0);
          _m.compose(_v, _q, _s);
          e._mesh.setMatrixAt(e._index, _m);
          e._mesh.instanceMatrix.needsUpdate = true;
        }
      }
      if (authored && !authored.spent) {
        authored.spent = true;
        for (const range of authored.ranges) {
          const array = range.position.array;
          const first = range.start * range.position.itemSize;
          const last = (range.start + range.count) * range.position.itemSize;
          for (let offset = first; offset < last; offset += range.position.itemSize) {
            // Degenerate every triangle at one out-of-scene point. Keeping the
            // attribute length and original bounding volume stable avoids a
            // scene rebuild, draw-call change or per-frame branch.
            array[offset] = 0;
            array[offset + 1] = -1000;
            array[offset + 2] = 0;
          }
          range.position.needsUpdate = true;
        }
        for (const drape of authored.drapes ?? []) {
          drape.indices.forEach((v, k) => drape.position.setXYZ(v, drape.spent[k * 3], drape.spent[k * 3 + 1], drape.spent[k * 3 + 2]));
          drape.position.needsUpdate = true;
        }
      }
      return true;
    },

    /** Restore all ERA cassettes for a new round/replay reset. */
    resetEra() {
      if (!eraPlacements.length && !destructibleClusters.size) return false;
      if (eraPlacements.length) seatEraBricks(eraPlacements, eraLocal, armor);
      for (const cluster of destructibleClusters.values()) {
        if (!cluster.spent) continue;
        cluster.spent = false;
        for (const range of cluster.ranges) {
          range.position.array.set(
            range.original,
            range.start * range.position.itemSize,
          );
          range.position.needsUpdate = true;
        }
        for (const drape of cluster.drapes ?? []) {
          drape.indices.forEach((v, k) => drape.position.setXYZ(v, drape.original[k * 3], drape.original[k * 3 + 1], drape.original[k * 3 + 2]));
          drape.position.needsUpdate = true;
        }
      }
      return true;
    },

    /**
     * Burnt-out wreck look. Idempotent.
     * @param {{pop?: boolean, ageS?: number}} [opts] pop=true launches the
     *   ammo-rack turret pop (physics arc + spin, self-timed through
     *   syncFromState, settles askew); ageS evaluates the arc at that age
     *   (screenshot composers freeze mid-flight). Default: settled pose.
     */
    setDestroyed(opts) {
      if (!enterWreck(opts)) return;
      // (perf-255) the wreck captures and restores the detail: never the far stand-ins
      if (farLodActive) setFarLod(false);
      if (gearLodActive) setGearLod(false);
      nearHull.stop();
      // Battle warm normally prepares these exact maps behind the loading
      // cover. Keep setDestroyed self-contained for screenshots, Studio, and
      // any recovery path that intentionally bypasses the warm coordinator.
      if (!geometryOnly) mats.prepareBurnt?.();
      // A distant live bot may have its cosmetic hierarchy detached from the
      // scene graph. Restore it before the one-time burn capture so a later
      // close killcam never reveals pristine fittings on a charred wreck.
      // Remember that state: the capture is synchronous, so a far wreck can
      // shed the hierarchy again before presentation instead of submitting
      // 40-60 one-frame cosmetic draws at the exact moment of the blast.
      const restoreDetachedBattleDetails = battleDetailGroups.length > 0
        && !battleDetailsAttached;
      setBattleDetailsAttached(true);
      captureWreckMaterials();
      // r6 SHADER BURN SWEEP (replaces the r4/r5 per-mesh staged swap — that
      // one popped whole meshes from pristine camo to coal black, leaving a
      // "half-and-half wreck split on a mesh seam" at 1.5 s, and could fly a
      // pristine painted BARREL on a charred popped turret). Every rendered
      // MeshStandardMaterial mesh — turret, barrel/recoil group, hull, gear,
      // swapped or procedural — gets its own material wrapped with the burn
      // mask; the char then sweeps top-down over ~2.4 s as one continuous
      // noise front with a glowing ignition edge (uniforms driven in
      // syncFromState), and ~30% of panels keep desaturated scorched paint.
      // Non-wrappable materials (rare) fall back to the shared burnt swap.
      closeInteriorFills();
      applyWreckMaterials();
      planLiveCrumple(!!(opts && opts.pop));
      // the ring: the hull cut inside it and the plate on it, after the sweep captured the live materials (the plate keeps
      // its own ring material), on the planned dents, while the turret is still seated
      turretRing.show();
      const ageS0 = Math.max(0, (opts && opts.ageS) || 0);
      // the turret's body driver, if its physics has loaded by this kill (wreckTurretDriverLoader.ts); before the
      // wreck presentation, which reads whether a body drives the turret
      ensureTurretDriver();
      startWreckPresentation(ageS0);
      // r2: EVERY kill plays the pop arc — full ammo-rack toss (popScale 1)
      // or a low ~20% jolt on plain kills that unseats the turret and drops
      // it askew. Swapped and procedural tanks share the exact same sequence
      // (a swapped turret node is re-parented into turretG at swap time).
      launchDestroyedTurret(!!(opts && opts.pop), ageS0, !!opts && typeof opts.ageS === 'number');
      if (restoreDetachedBattleDetails) setBattleDetailsAttached(false);
    },

    setWreckTurretPose(pose) {
      if (!pose || wreckState === 'disposed') return;
      authorityTurretDriver()?.setExternal(pose);
    },

    awaitWreckTurretPose() {
      if (wreckState === 'disposed') return;
      authorityTurretDriver()?.awaitExternal();
    },

    wreckTurretHeldPose(out) { return destroyed && !!turretDriver && turretDriver.heldPose(out); },

    wreckTurretAuthority() {
      const mode = destroyed && turretDriver ? turretDriver.mode : 'inactive';
      return mode === 'awaiting' || mode === 'external' || mode === 'continuation';
    },

    /** @returns {boolean} the wreck look is currently applied */
    isDestroyed() { return destroyed; },

    wreckState() { return wreckState; },

    wreckLife() { return wreckLife; },

    /**
     * Install the burn-mask shader hook (DISARMED, uBurnT -1) on every
     * material setDestroyed would later sweep, without any wreck side
     * effects. The hook changes each material's program cache key
     * ('|burn-r6'), so first use forces a shader compile — done lazily at
     * kill time that compile stalled the frame right before the destruction
     * played ("a pause that can get long until the destroying actually
     * happens"). Called from warmCombatPipeline for every battle tank (the
     * final scene compile then builds the programs behind the loading
     * screen); the mesh swap pipeline installs the same hook on staged
     * materials pre-compile. Idempotent (applyBurnHook self-guards); a
     * disarmed hook is exact-identity output (mix factors are 0).
     */
    armorPaint() {
      return geometryOnly ? null : { uniforms: burnU, hull: hullG, turret: turretG ?? null, gun: gunG ?? null };
    },

    prewarmBurn() {
      if (destroyed) return [];
      root.traverse((o) => {
        // perf-r2d: NODE-HIDDEN meshes are hooked too — conditional
        // addon parts (TUSK rails/camo variants, addon_keep hardware) are
        // visibility-toggled and used to miss the hook here, so their
        // '|burn-r6' cacheKey variants linked on the kill frame instead of
        // behind the loading screen. A disarmed hook is exact-identity
        // output, so hooking a hidden mesh has no visual effect ever.
        if (!isVehicleMesh(o)) return;
        const mm = Array.isArray(o.material) ? o.material : [o.material];
        if (!mm[0] || mm[0].colorWrite === false) return;
        let patchable = true;
        for (const sm of mm) patchable = applyBurnHook(sm, burnU) && patchable;
        // setDestroyed swaps only single-slot non-patchable meshes to the
        // shared burnt material. Return their exact geometry signatures so
        // the covered network warm can submit only the variants first blood
        // will actually use, including fittings without vertex normals.
        if (mm.length === 1 && !patchable) wreckFallbackWarmSources.add(o);
      });
      return [...wreckFallbackWarmSources];
    },

    // (2026-10-24, transitions-249) a burn hook keys every paint program '|burn-r8': the Garage's own programs were
    // linked without it, so the hero it adopts back from a battle drops the disarmed hooks (the next battle's prewarmBurn
    // puts them back) and its Garage paint compiles as its build did
    releaseBurnHooks() {
      if (destroyed) return;
      root.traverse((o) => {
        if (!isVehicleMesh(o)) return;
        const mm = Array.isArray(o.material) ? o.material : [o.material];
        for (const sm of mm) removeBurnHook(sm, burnU);
      });
    },

    /** Shared fallback used by non-standard fittings during the wreck sweep. */
    getWreckFallbackMaterial() {
      mats.prepareBurnt?.();
      return mats.burnt;
    },

    /**
     * Keep distance-detached cosmetic groups present for an offscreen program
     * warm, then restore their exact prior attachment state. setDestroyed()
     * normally reattaches only for its synchronous material capture and sheds
     * them again immediately; that made a later close-range wreck link the
     * shared burnt fallback during live multiplayer combat.
     */
    stageBattleDetailsForWarm() {
      const wasAttached = battleDetailsAttached;
      setBattleDetailsAttached(true);
      // the ring plate's program compiles behind the same cover (one fleet material: the first wreck warms it)
      const restoreRing = turretRing.stageWarm();
      return () => {
        restoreRing();
        setBattleDetailsAttached(wasAttached);
      };
    },

    turretRingSeat() { return turretRing.seat(); },

    applyEquipmentDamage(event) {
      return !destroyed && equipmentDamage.apply(event);
    },

    /**
     * Restore the live (pre-wreck) visual for a rematch: original materials,
     * decals, neutral turret/gun pose, re-seated ERA bricks and track bands,
     * cleared flinch/recoil/pop animation state. Safe on a never-destroyed
     * tank (ERA/track restore still runs — a survivor may have lost both).
     */
    resetDestroyed() {
      equipmentDamage.reset();
      weaponDamage.reset();
      resetLiveCrumple();
      // (2026-11-02 audit F10) a disposed visual stops here (the three above are idempotent and touch no GPU resource)
      const wasWreck = destroyed;
      if (moveWreck({ kind: 'reset' }) !== 'reset') return;
      turretRing.hide();
      reopenInteriorFills();
      if (wasWreck) {
        // restore the EXACT captured visibility (never a blanket `true` —
        // that resurrected hidden placeholder hulls over swapped models, r4)
        for (const [mesh, mat, wasVisible] of originalMats) {
          mesh.material = mat;
          mesh.visible = wasVisible !== false;
        }
        for (const d of decalMeshes) d.visible = true;
        // (perf-250) the captured visibility may be the far copies' from before the wreck: the mode as it stands now
        if (farMergeRuns.length) applyFarMerge(farMergeMode.far);
        // restore the CAPTURED pre-wreck seat, never spec.armor.turretPivot —
        // the spec pivot is only where the procedural turret sits; a mesh
        // swap seats turretG on the model's real ring (t90am restaged 1.21 m
        // off before this, clearly visible in the killcam r3 intact beat).
        turretG.position.copy(wreckSeat);
        turretG.rotation.set(0, 0, 0);
        turretG.scale.copy(wreckSeatScale);
        gunG.rotation.x = 0;
      }
      turretDriver?.reset();
      turretDriverRequested = false;
      turretFlying = false;
      burnU.uBurnT.value = -1; // disarm the burn mask (clones stay cached)
      burnU.uBurnGlow.value = 0;
      burnU.uBurnEmber.value = 0;
      popActive = false;
      popT = 0;
      popTrailAcc = 0;
      popScale = 1;
      recoilT = 1e9;
      gunRotorSpin?.stop();
      recoilPending = false;
      recoilScale = 1;
      recoilPendingScale = 1;
      recoilRapid = false;
      recoilYawAmp = 0;
      recoilRollAmp = 0;
      recoilBarrelIndex = -1;
      // (2026-11-02 audit F10) the shot cursors and the clocks a rematch must not inherit
      muzzleAltCursor = 0;
      launcherCursor = launcherCursorAtBuild;
      lastFxS = null;
      gearAccumDt = 0;
      recoilG.position.z = 0;
      recoilG.rotation.z = 0;
      for (let index = 0; index < barrelGs.length; index++) barrelGs[index].position.z = 0;
      sway = 0;
      wreckAge = -1;
      mats.burnt.emissiveIntensity = 0.018;
      flinchP = flinchR = flinchPV = flinchRV = 0;
      pendFlinchPV = pendFlinchRV = 0;
      flinchLift = 0;
      suspP = suspR = 0;
      if (P.gear && P.gear.setBroken) {
        P.gear.setBroken('trackL', false);
        P.gear.setBroken('trackR', false);
      }
      visualTrackLBroken = visualTrackRBroken = false;
      gearForceUpdate = true;
      this.resetEra();
    },

    /**
     * Convert a live battle actor back into the canonical static showroom
     * presentation. The garage intentionally reuses the player's resident
     * visual to avoid rebuilding its geometry, so every battle-owned pose
     * layer must be cleared before the garage render loop stops syncing it.
     */
    prepareFarLod() {
      if (!farLodEnabled || farLod || destroyed) return false;
      const primed = nearHull.primed();
      nearHull.stop();
      const startedAt = performance.now();
      farLod = atFarDetail(buildFarLod);
      (root.userData.farLod as { buildMs?: number }).buildMs = Math.round((performance.now() - startedAt) * 10) / 10;
      if (primed) nearHull.prepare();
      return true;
    },
    prepareNearHull() { return farLodEnabled && !farLodActive && !destroyed && nearHull.prepare(); },

    resetForGaragePresentation() {
      this.resetDestroyed();
      groundSampler = null;
      root.rotation.set(0, 0, 0, 'YXZ');
      turretG.rotation.set(0, 0, 0);
      gunG.rotation.set(0, 0, 0);
      P.gear?.resetPose?.();
      setBattleDetailsAttached(true);
      if (!mobileDetailsVisible) {
        mobileDetailsVisible = true;
        for (const record of mobileDetailObjects) {
          record.object.visible = record.baseVisible;
        }
      }
      // (perf-250) the parts, never the far copies, in the Garage
      if (farMergeRuns.length) applyFarMerge(false);
      if (farLodActive) setFarLod(false);
      if (gearLodActive) setGearLod(false);
      nearHull.stop();
    },

    setVisible(v) { root.visible = v; },

    dispose() {
      equipmentDamage.dispose();
      turretRing.dispose();
      // (2026-11-02 audit F10) latched (the two above are idempotent): a second dispose, and any late wreck or reset after
      // it, does nothing more
      if (moveWreck({ kind: 'dispose' }) !== 'dispose') return;
      turretDriver?.reset();
      reopenInteriorFills();
      // (2026-11-08 round 8 s5-02) the dispose move undoes the gun's crumple as reset does: its bent copies die here and
      // the originals are back on their meshes before the battle pool's release compares them (a wreck disposed with no
      // reset, an MP match's end or a Studio removal, leaked every copy; wreckDispose.selftest)
      resetLiveCrumple();
      releaseBattleGeometry?.();
      releaseBattleGeometry=undefined;
      // Detached detail is intentionally outside root traversal while far.
      // Reattach before resource disposal so no retained mesh is skipped.
      setBattleDetailsAttached(true);
      for (const resource of disposables) {
        if (isVehicleMaterial(resource)) engineCtx?.releaseShadowMaterial?.(resource);
      }
      for (const g of disposables) g.dispose();
      root.traverse((o) => {
        if (isVehicleBatchedMesh(o)) o.dispose();
        if (isVehicleInstancedMesh(o)) o.dispose();
        // a clone's stock is its source's (cloneTankVisual): only the buffers it copied, in its disposables, are its own
        if (!ownsTree) return;
        if (isVehicleMesh(o)) disposeOwnedFittingGeometry(o.geometry);
        if (isVehicleMesh(o)) releaseStaticMergeParts(o);
        // PERF (performance_budget r3): kit-merged geometry is baked
        // per instance (modelLoader mergeStaticKit) — unlike the shared
        // cache geometry it must die with the visual or eviction leaks it.
        if (isVehicleMesh(o) && o.userData.__kitMerged && o.geometry) o.geometry.dispose();
        else if (isVehicleMesh(o) && o.userData.__cotTrackRuntimeClone && o.geometry) o.geometry.dispose();
        else if (isVehicleMesh(o) && o.userData.__cotSharedAttributeView && o.geometry) o.geometry.dispose();
      });
      mats.dispose();
      if (root.parent) root.parent.remove(root);
    },
  };

  // Prime articulation groups at neutral pose.
  turretG.rotation.y = 0;
  gunG.rotation.x = 0;
  if (P.gear) P.gear.update(0, 0);
  // A clone's tree is its source's finished one (decorated, filled, normalized and layered): only its state is new.
  if (adoption) {
    mobileDetailObjects = adoption.mobileDetailObjects;
    battleDetailGroups = adoption.battleDetailGroups;
    farMergeRuns = adoption.farMergeRuns;
    // the render hooks every finished mesh carries: its coplanar depth layer (mode-aware where the build has far
    // copies), then the ground reference around it
    if (adoption.farLayers) installCoplanarDepthLayers(root, adoption.depthLayers, { far: adoption.farLayers, mode: farMergeMode });
    else installCoplanarDepthLayers(root, adoption.depthLayers);
    installVehicleGroundReference(root);
    // (perf-252) a battle build's pooled rigid stock: the clone draws its source's and holds its own lease on it
    if (batchStatic && !staticPreview) releaseBattleGeometry = leaseSharedBattleGeometry(root);
    return visual;
  }

  // ---- DECORATION SYSTEM seam (src/vehicles/decorations.ts) ---------------
  // Cosmetic stowage/fittings under rig_decor_hull / rig_decor_turret.
  // Skipped by default for proceduralOnly builds and metrology stub ctxs
  // (geometry gate / shaded-parity boards keep measuring bare silhouettes),
  // while presentation callers may explicitly opt in. Runs AFTER
  // the movement contact scan above so the solve metadata never sees decor.
  // Every shipped tank is authored here, so decoration can attach directly
  // to the final procedural geometry in the same build.
  let visualCompleted = false;
  try {
    const coreFinishedAt = performance.now() - coreYieldMs;
    // Bounded non-await elapsed intervals, not CPU time. Binding/merge ends
    // after authored bucket merge; later ERA instances belong to assembly.
    // Setup before materials and between materials/builder is explicit, so
    // the four named stage intervals are never mistaken for the whole core.
    root.userData.coreBuildTiming = {
      startedAt: coreStartedAt,
      finishedAt: coreFinishedAt,
      materialsStartedAt: coreMaterialsStartedAt,
      materialsFinishedAt: coreMaterialsFinishedAt,
      authoredStartedAt: coreAuthoredStartedAt,
      authoredFinishedAt: coreAuthoredFinishedAt,
      bindMergeFinishedAt: coreBindMergeFinishedAt,
      setupMs: (coreMaterialsStartedAt - coreStartedAt)
        + (coreAuthoredStartedAt - coreMaterialsFinishedAt),
    };
    // No earlier yield: all core resources now belong to visual.dispose().
    // (The core's own stage checkpoints are covered by its owner, createTankOwnedSteps.)
    // The root remains private through decoration and the unchanged finalizers.
    yield;
    // The deferred assembly (a suit or field net), before the decorations that lay loads on it and drape it over them.
    // Its resources join the core's disposables as they are made; the near-shadow casters gain its meshes exactly where
    // the core's own list would have placed them (after the armour it picked).
    if (assembledChildren) {
      const made = yield* runDeferredAssembly(deferredAssembly, assembledChildren, { root, hullG, turretG, gunG, recoilG });
      // the geometry receipt's caster work was measured over the hull and turret with the assembly's meshes casting
      const casterWork = root.userData.shadowReplacementReceipt as ReturnType<typeof measureNearShadowCasterWork> | undefined;
      if (casterWork) {
        const laid = made.filter((object) => {
          let owner: THREE.Object3D | null = object.parent;
          while (owner && owner !== hullG && owner !== turretG) owner = owner.parent;
          return !!owner;
        });
        const added = measureNearShadowCasterWork(laid);
        root.userData.shadowReplacementReceipt = Object.freeze({ ...casterWork,
          draws: casterWork.draws + added.draws, triangles: casterWork.triangles + added.triangles });
      }
      // the core's shadow proxies stand in for what the assembly put under the hull, turret and recoil groups
      for (const object of made) {
        let owner: THREE.Object3D | null = object.parent;
        while (owner && owner !== hullG && owner !== turretG && owner !== recoilG) owner = owner.parent;
        if (owner) object.traverse(castThroughProxies);
      }
      const shadowDetail = vehicleShadowDetailOf(root);
      if (shadowDetail) {
        markVehicleShadowDetail(root, {
          detail: [...shadowDetail.detail, ...collectSuitShadowDetail([hullG, turretG, gunG, recoilG])],
          proxies: shadowDetail.proxies,
        });
      }
    }
    // FSP-01 (2026-09-25): the finisher stages after the core keep their own
    // elapsed-interval receipts (same contract as coreBuildTiming: bounded
    // non-await intervals, never CPU time) so a Garage switch profile can
    // attribute the tail instead of reading one opaque post-core block.
    const tailDecorStartedAt = performance.now();
    yield* prepareTankDecorationSteps({
      root, hullG, turretG, spec, engineCtx, disposables,
      opts: { proceduralOnly, decor: opts.decor, geometryQuality, camoPattern: opts.camoPattern ?? null },
      isDestroyed: () => destroyed,
    }, legacyDecoration, opts.decorPlanner);
    const tailDecorFinishedAt = performance.now();

    // The ring's race in the seam under the seated turret (seatTurretOverDeck, after the core), from the calibration's
    // ring receipt (turretSeatRace.ts), so it shares its axis and seat with the wreck's ring plate.
    // Interior fills 2026-09-13 (owner: every hull and turret must hold water):
    // generated buried solids for this tank, if its fleet group is resident.
    // 2026-10-16 (tank-opt HIDDEN): drawn as their conforming boundary surface (a wreck swaps the closed boxes back in,
    // closeInteriorFills); a geometry-only build (a map hulk's bake, the workshop dressing) keeps the closed boxes, so
    // its baked triangles and budgets are unchanged.
    interiorFillMeshes = applyInteriorFills({ specId, hullG, turretG, gunG, material: mats.dark, disposables, closed: geometryOnly }).meshes;
    applyTurretSeatRace({ specId, hullG, material: mats.dark, high: geometryQuality !== 'low', disposables });
    if (physicalBore) {
      // Final stock includes generated gun fills and fixed pitch-owned parts.
      // Neither may re-cap the recoil-owned aperture that was verified earlier.
      root.userData.physicalMuzzleBoreVerification = verifyPhysicalMuzzleBore(gunG, P.muzzleZ, physicalBore);
    }
    if (opts.geometryReceipt) for (const frame of carvedMuzzleFrames) {
      const evidence = verifyCarvedMuzzleBore(root, frame);
      frame.userData.muzzleSeatReceipt = Object.freeze({...frame.userData.muzzleSeatReceipt, ...evidence});
    }
    // (boot-261) the finishers' checkpoints: the Garage hero's tail ran as one 0.44 s slice on the boot-259 phone census
    // (the fills, the batches, the depth layers' plane walk). The root is still private; a cancelled build disposes it
    // (the finally below). The waits come off the stamps after them, so each stage's interval stays its own.
    const tailWait = { ms: 0, checkpoints: 0 };
    const tailCheckpoint = function* (): Generator<void, void, void> { tailWait.checkpoints++; yield* coreCheckpoint(tailWait); };
    const tailFillsFinishedAt = performance.now();
    yield* tailCheckpoint();

    // Family builders historically retinted shared/clone track materials after
    // construction. Reassert the working-gear finish after every authored
    // addition (runningGearFinish.ts): neutral rubber/steel roles snap to the
    // palette and every painted running-gear face re-seats onto this hull's one
    // scheme wheel paint; camouflage armor, skirts and guards are deliberately
    // outside this normalization.
    normalizeTankAppearance(root, { wheelPaint: mats.wheels, wheelPaintShade: mats.wheelsRecessed ?? null });
    if (root.userData.usesSharedMaterialTextures) separateHullRubber(root, disposables);
    applyRubberSurfaceUVs(root);
    // 2026-10-18 (the wheel-band lane, round 3): the unlit flat parts (the KF51's mud flaps, the bore discs) write the
    // vehicle tag a lit part does, so the ground occlusion never takes them for ground under the hull
    tagUnlitVehicleMaterials(engineCtx, root);
    const tailNormalizeFinishedAt = performance.now() - tailWait.ms;
    yield* tailCheckpoint();

    // Align complete banks before static batching can flatten their socket owners.
    alignSmokeBanks(root);
    retainCombatLods(root);
    // 235 (gun-barrel alignment class 2): a non-uniform turret squash moves off rig_turret onto its children, so rig_gun
    // pitches rigidly about its drawn trunnion and the rig_turret frame is metres (the combat anatomy's turret cells).
    // Last of the passes that place parts in that frame (decorations, fills, the smoke banks' alignment), before the
    // batches, layers and merges that read the final transforms: every world vertex at rest is unchanged.
    turretSection = bakeTurretRigScale(turretG, gunG);

    if ((geometryQuality === 'low' && !deferStaticBatch) || batchStatic) {
      const mobileBatchParents = [hullG, turretG, gunG, recoilG];
      root.traverse((object) => {
        if (!isVehicleGroup(object)) return;
        const name = object.name || '';
        if (name.startsWith('rig_decor_') || name.startsWith('fitting_')
            || name.startsWith('muzzleBoreShadowFallback')
            || object.children.some((child) => BATTLE_STATIC_BATCH_NAME.test(child.name || ''))) {
          mobileBatchParents.push(object);
        }
      });
      const batchStats = batchMobileStaticChildren(mobileBatchParents, disposables,
        (sources, batch) => {
          transferVehicleNightLenses(sources, batch);
          transferSmokeSockets(sources, batch);
          // Markings hide as a unit on destruction. Replace retained source
          // references with the exact merged draw so the existing wreck/reset
          // lifecycle remains byte-for-byte equivalent.
          let markingBatch = false;
          for (const source of sources) {
            const index = decalMeshes.indexOf(source);
            if (index < 0) continue;
            decalMeshes.splice(index, 1);
            markingBatch = true;
          }
          if (markingBatch) {
            batch.userData.vehicleMarking = true;
            // each folded marking's footprint, carried into the batch's frame as createStaticBatch carried its paint
            batch.updateMatrix();
            const toBatch = new THREE.Matrix4().copy(batch.matrix).invert();
            batch.userData.markingFootprints = sources.flatMap((source) => {
              const local = new THREE.Matrix4().multiplyMatrices(toBatch, source.matrix);
              return ((source.userData.markingFootprints ?? []) as { center: number[]; u: number[]; v: number[] }[])
                .map(({ center, u, v }) => {
                  const origin = new THREE.Vector3().fromArray(center).applyMatrix4(local);
                  const at = (axis: number[]) => new THREE.Vector3().fromArray(center)
                    .add(new THREE.Vector3().fromArray(axis)).applyMatrix4(local).sub(origin).toArray();
                  return { center: origin.toArray(), u: at(u), v: at(v) };
                });
            });
            decalMeshes.push(batch);
          }
        });
      root.userData.staticBatchSavedDraws = batchStats.savedDraws;
      const detailObjects = collectMobileDetailObjects(root, [hullG, turretG, gunG, recoilG]);
      if (geometryQuality === 'low') mobileDetailObjects = detailObjects;
      else if (battleDetailLod) {
        const installed = installBattleDetailGroups(detailObjects);
        battleDetailGroups = installed.groups;
        root.userData.battleDetailGroupCount = battleDetailGroups.length;
        root.userData.battleDetailObjectCount = installed.objectCount;
      }
    }

    const tailBatchFinishedAt = performance.now() - tailWait.ms;
    yield* tailCheckpoint();

    // P21 (staticDrawMerge.ts): fold contiguous same-material runs of the final
    // layer order into one draw per articulation owner, then move every
    // per-mesh reference a runtime owner holds onto the merged draw.
    const staticMergeOptions = (bakeTranslations: boolean, dual: boolean,
      onMerge: (sources: readonly VehicleMesh[], merged: VehicleMesh) => void) => {
      const pinnedPositions = new Set<THREE.BufferAttribute | THREE.InterleavedBufferAttribute>();
      for (const cluster of destructibleClusters.values()) {
        for (const range of cluster.ranges) pinnedPositions.add(range.position);
        for (const drape of cluster.drapes ?? []) pinnedPositions.add(drape.position);
      }
      const shadowDetail = vehicleShadowDetailOf(root);
      return {
        bakeTranslations,
        dual,
        isPinned: (mesh: VehicleMesh) => equipmentDamage.ownsGeometry(mesh.geometry)
          || weaponDamage.ownsGeometry(mesh.geometry)
          || pinnedPositions.has(mesh.geometry.getAttribute('position'))
          || decalMeshes.includes(mesh),
        isShareable: isBattleShareableMesh,
        staticGearName: BATTLE_STATIC_BATCH_NAME,
        nearShadow: new Set<THREE.Object3D>(shadowDetail?.detail ?? []),
        detail: new Set<THREE.Object3D>(mobileDetailObjects.map((record) => record.object)),
        onMerge,
      };
    };
    const mergeBattleStaticRuns = (
      records: CoplanarLayerRecord[], bakeTranslations: boolean,
    ): CoplanarLayerRecord[] => {
      const shadowDetail = vehicleShadowDetailOf(root);
      const replaced = new Map<THREE.Object3D, VehicleMesh>();
      const result = mergeContiguousStaticRuns(records, disposables, staticMergeOptions(bakeTranslations, false,
        (sources, merged) => {
          transferVehicleNightLenses(sources, merged);
          transferSmokeSockets(sources, merged);
          for (const source of sources) replaced.set(source, merged);
        }));
      if (result.merges) {
        const swap = <T extends { object: THREE.Object3D }>(entries: readonly T[], make: (entry: T, object: VehicleMesh) => T): T[] => {
          const seen = new Set<THREE.Object3D>();
          const next: T[] = [];
          for (const entry of entries) {
            const merged = replaced.get(entry.object);
            if (!merged) { next.push(entry); continue; }
            if (seen.has(merged)) continue;
            seen.add(merged);
            next.push(make(entry, merged));
          }
          return next;
        };
        if (shadowDetail) {
          markVehicleShadowDetail(root, {
            detail: swap(shadowDetail.detail.map((object) => ({ object })), (_entry, object) => ({ object }))
              .map(({ object }) => object),
            proxies: shadowDetail.proxies,
          });
        }
        mobileDetailObjects = swap(mobileDetailObjects, (entry, object) => ({ object, baseVisible: entry.baseVisible }));
      }
      root.userData.staticMergeSavedDraws = result.savedDraws;
      root.userData.staticMergeCount = result.merges;
      return result.records;
    };

    // 2026-10-19 (the 229 perf pass): one material object per program variant on the battle and Garage-hero builds
    // (engine/programVariants.ts). The running gear's paint, rubber and gunmetal draw as plain meshes, instanced
    // pools and the end-wheel batches: three re-resolved each one's program at every switch (18-36 getProgram
    // calls a battle frame, 0.6-1.1 MB of parameter objects and key strings). Before the layers below, so each
    // layer's material list holds the material its mesh draws.
    if (batchStatic) root.userData.programVariants = splitProgramVariants(root);
    // Run after decoration, static batching and battle-detail regrouping so
    // every final color-pass mesh receives exactly one stable layer.
    let depthLayers = collectCoplanarDepthLayers(root);
    finalizeVehicleNightLighting(root);
    if (batchStatic && staticDrawMerge !== 'off') {
      depthLayers = mergeBattleStaticRuns(depthLayers, staticDrawMerge === 'translations');
    }
    // (perf-250) the 'dual' merge: the identity build exactly, plus each translated run's merged copy beside it, hidden;
    // the far layer order is the identity records with every copied run's parts replaced by its copy
    let farLayers: CoplanarLayerRecord[] | null = null;
    if (batchStatic && staticDrawMerge === 'dual') {
      farMergeRuns = mergeContiguousStaticRuns(depthLayers, disposables, staticMergeOptions(true, true, () => {})).duals;
      if (farMergeRuns.length) {
        const copied = new Set<THREE.Object3D>(farMergeRuns.flatMap((run) => run.sources));
        farLayers = [...depthLayers.filter((record) => !copied.has(record.object)),
          ...farMergeRuns.map((run) => ({ object: run.copy, materials: [run.copy.material as THREE.Material], layer: run.layer }))];
      }
      root.userData.staticMergeFarCopies = farMergeRuns.length;
      root.userData.staticMergeFarSavedDraws = farMergeRuns.reduce((sum, run) => sum + run.sources.length - 1, 0);
    }
    // 243: offsets bounded by contact, then the markings' draws above the armour they are painted on (coplanarDepth.ts)
    yield* tailCheckpoint();
    depthLayers = assignCoplanarDepth(root, depthLayers);
    depthLayers = [...depthLayers, ...markingDepthRecords(root, depthLayers, decalMeshes)];
    if (farLayers) {
      yield* tailCheckpoint();
      farLayers = assignCoplanarDepth(root, farLayers);
      farLayers = [...farLayers, ...markingDepthRecords(root, farLayers, decalMeshes)];
      installCoplanarDepthLayers(root, depthLayers, { far: farLayers, mode: farMergeMode });
    } else {
      installCoplanarDepthLayers(root, depthLayers);
    }
    // after the static merge, so the merged draws carry it too; it wraps the layer hook, as on main
    installVehicleGroundReference(root);
    const tailFinalizeFinishedAt = performance.now() - tailWait.ms;
    yield* tailCheckpoint();
    // Retain each authored hull/turret/gun proxy and its articulation owner.
    // Only battle builds combine their submissions; no silhouette, cascade
    // cadence or Studio/Gallery selection geometry changes here.
    if (batchStatic) installArticulatedShadowBatch(root, proceduralShadowSources);
    if (batchStatic) detachEmptyLodSentinels(root);
    // (264) a suit's shade on the armour under it, on every build that wears one (suitOcclusion.ts): after the shadow
    // batch took its sources and every merge, before byte-identical sharing compares the draws that carry it
    // (264 integrator) the bake's wall-clock time rides apart from its structural stats (suitOcclusionMs, a measured time
    // the identity receipts leave out: battleEraReceipt ROOT_EXCLUSIONS, deferred-assembly-receipt TIMING)
    if (!geometryOnly) {
      const baked = yield* bakeSuitOcclusionSteps(root, [turretG, gunG, recoilG]);
      if (baked) {
        const { bakeMs, ...suitOcclusion } = baked;
        root.userData.suitOcclusion = suitOcclusion;
        root.userData.suitOcclusionMs = bakeMs;
      } else root.userData.suitOcclusion = null;
    }
    const tailShadowBatchFinishedAt = performance.now() - tailWait.ms;
    if (batchStatic && !geometryOnly) {
      if (root.userData.suitOcclusion) dropUnshadedSuitStreams(root, new Set(farMergeRuns.map((run) => run.copy)));
      seedArmorPaintPanels(root);
      alignGunmetalStreams(root);
    }
    if (batchStatic && !staticPreview) releaseBattleGeometry=shareBattleGeometry(root);
    // Screen-size LOD (sealed lane round 2): every LOD of the finished visual picks its level by how large the vehicle
    // looks, so the sniper sight (a narrower field of view, cameraRig fov = 60 / zoom) draws a magnified enemy's near
    // detail instead of its distance-culled state; unscoped views keep the authored horizons exactly.
    installZoomAwareLods(root);
    root.userData.tailBuildTiming = {
      decorStartedAt: tailDecorStartedAt,
      decorFinishedAt: tailDecorFinishedAt,
      fillsFinishedAt: tailFillsFinishedAt,
      normalizeFinishedAt: tailNormalizeFinishedAt,
      batchFinishedAt: tailBatchFinishedAt,
      finalizeFinishedAt: tailFinalizeFinishedAt,
      shadowBatchFinishedAt: tailShadowBatchFinishedAt,
      shareFinishedAt: performance.now() - tailWait.ms,
      // (boot-261) the finishers' own checkpoints and their waits, apart from the decoration's (decorYieldMs)
      checkpoints: tailWait.checkpoints,
      waitMs: tailWait.ms,
    };

    TANK_CLONE_SOURCES.set(visual, {
      env: { ...env, deferredAssembly: [], assembledChildren: null }, mobileDetailObjects, depthLayers,
      battleDetailGroups, farMergeRuns, farLayers,
    });
    visualCompleted = true;
    return visual;
  } finally {
    if (!visualCompleted) visual.dispose();
  }
}
