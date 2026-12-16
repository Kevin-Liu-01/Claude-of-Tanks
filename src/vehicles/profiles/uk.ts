import type { SnapGroupOptions, TankBuilderPort } from '../tankFactoryCore.ts';
import { markVehicleNightLens } from '../vehicleNightLighting.ts';
import { buildVickersMk1Turret, centurionFamilySteps, type CenturionMark } from './centurionFamily.ts';
import { weaponAssembly } from './weaponStock.ts';
// British family procedural profiles — FROM-SCRATCH rebuild (2026-07-31).
// Authored against the measured silhouette curves in
// docs/references/profiles/<id>.json (mask-trace polylines decoded to
// hull-centered world meters; the UK oracles sit z-shifted in the lab frame,
// which the per-view centroid alignment absorbs) plus the packets in
// docs/references/tanks/<id>.md. Hulls are lofted station slabs following
// the measured deck/belly polylines; turrets are authored from the
// whole-minus-hull band. Oracles: recovered chieftain3 / challenger1_mk2 /
// fv510 GLBs and the re-repaired m_bergman centurion / comet / charioteer /
// A30 prints (assembled turrets — the honest curves).
// challenger1_mk2 moved to profiles/challenger.ts (§5.75 family-module split) —
// that module imports this file's shared UK kit (export block at the tail).
import * as THREE from 'three';
import { KIT, FITTINGS, muzzleBore, orientedSlab } from './kit.ts';
import { sectionSolid } from './sectionSolid.ts';
import { reserveDecorVolume } from './fieldChest.ts';
import { cloneRehookedVehicleMaterial, rehookVehicleMaterial } from '../materials.ts';
import type { VehicleProfileRecord } from '../profileBuilderAdapter.ts';
import { drainTankBuild, steppedBuilder, type TankProfileBuild } from '../tankBuildCooperation.ts';

const {
  box, cylX, cylY, cylZ, torus,
  liftEye, periscope, headlight, pintleMG, smokeCluster,
  stowage, tarpRoll,
} = KIT;
// §C.1 winding guard on slab. These direct aliases replace the former dynamic
// Proxy without changing any geometry calls and make the shared UK kit visible
// to TypeScript and bundlers.
const slab = orientedSlab;
const xform = KIT.xform as (
  geometry: THREE.BufferGeometry,
  x?: number,
  y?: number,
  z?: number,
  rotationX?: number,
  rotationY?: number,
  rotationZ?: number,
  scale?: number | readonly number[],
) => THREE.BufferGeometry;

type Vec3Tuple = readonly [number, number, number];
type NumericRow = readonly number[];
type ProfileCurve = readonly NumericRow[];

interface UKGeometryPort {
  readonly hullG: THREE.Group;
  readonly turretG: THREE.Group;
  readonly gunG: THREE.Group;
  readonly q?: boolean;
  readonly spec: {
    readonly id: string;
    readonly visual: {
      readonly number?: string;
      bakeDirtDeckEq?: boolean;
    };
  };
  topY?: number;
  /** Registered like addMudguard, then hung from the hull stock above its top edge (mudguardHangers.ts). */
  hangMudguard(label: string, slot: string, geometry: THREE.BufferGeometry, ...transform: number[]): void;
  add(
    slot: string,
    geometry: THREE.BufferGeometry,
    x?: number,
    y?: number,
    z?: number,
    rotationX?: number,
    rotationY?: number,
    rotationZ?: number,
    scale?: number | readonly number[],
  ): void;
  addEquipment(
    slot: string,
    geometry: THREE.BufferGeometry,
    x?: number,
    y?: number,
    z?: number,
    rotationX?: number,
    rotationY?: number,
    rotationZ?: number,
    scale?: number | readonly number[],
  ): void;
  decal(
    owner: 'hull' | 'turret',
    kind: string,
    label: string | null,
    scale: number,
    position: Vec3Tuple,
    ...orientation: number[]
  ): void;
}

interface UKGunPort extends UKGeometryPort {
  addGunExtra(geometry: THREE.BufferGeometry, ...transform: number[]): void;
  addGunExtraDark(geometry: THREE.BufferGeometry, ...transform: number[]): void;
}

interface UKMaterialSet {
  readonly hull: THREE.MeshStandardMaterial;
  readonly barrel: THREE.MeshStandardMaterial;
  readonly detail: THREE.MeshStandardMaterial;
  readonly glass: THREE.MeshStandardMaterial;
  readonly canvasCloth: THREE.MeshStandardMaterial;
  readonly dark: THREE.MeshStandardMaterial;
  readonly wheels: THREE.MeshStandardMaterial;
  readonly rubber: THREE.MeshStandardMaterial;
  readonly trackL: THREE.MeshStandardMaterial;
  readonly trackR: THREE.MeshStandardMaterial;
  readonly spareTrack: THREE.MeshStandardMaterial;
  readonly shadow: THREE.MeshStandardMaterial;
}

interface UKMaterialPort extends UKGeometryPort {
  readonly mats: UKMaterialSet;
  readonly disposables: Array<{ dispose(): void }>;
}

export interface UKBuilderPort extends UKGunPort, UKMaterialPort {}

export interface UKBuilderPort {
  readonly recoilG: THREE.Group;
  readonly rng: () => number;
  muzzleZ: number;
  readonly gear?: {
    contactGeom?: {
      halfLenM: number;
      zCenterM: number;
      halfWidM: number;
      bottomYM: number;
      endRise?: { dzM: number; frontM: number; rearM: number };
    };
    trackHitbox?: Array<{
      x0: number;
      x1: number;
      poly: Array<[number, number]>;
    }>;
    roadWheelLayout?: {
      xc: number;
      wheelY: number;
      wheelR: number;
      wheelZs: number[];
    };
  } | null;
  addMudguard(label: string, slot: string, geometry: THREE.BufferGeometry, ...transform: number[]): void;
  clear(slots: readonly string[] | string, ...rest: string[]): void;
  clearDecals(owner?: 'hull' | 'turret'): void;
  offsetBuckets(slots: readonly string[], x?: number, y?: number, z?: number): void;
  scaleAllBuckets(x?: number, y?: number, z?: number): void;
  scaleBuckets(slots: readonly string[], x?: number, y?: number, z?: number): void;
  scaleDecals(scale: number): void;
  /** Registered like addMudguard, then hung from the hull stock above its top edge (mudguardHangers.ts). */
  hangMudguard(label: string, slot: string, geometry: THREE.BufferGeometry, ...transform: number[]): void;
  snapGroup(label: string, build: () => void, options?: SnapGroupOptions): void;
}

function applyCompleteVehicleScale(
  P: UKBuilderPort,
  vehicleScale: number,
  designFamily: string,
): void {
  // Bake primitive buckets while they are still unmerged, then transform the
  // already-instantiated fittings and smart running gear in the same frame.
  // Keeping the articulation owners at their authored scales means gameplay,
  // anatomy and metrology all continue to read actual metres rather than
  // having to infer a late render-parent transform.
  P.scaleAllBuckets(vehicleScale);
  P.scaleDecals(vehicleScale);
  const scaleAssembly = (object: THREE.Object3D): void => {
    object.position.multiplyScalar(vehicleScale);
    object.scale.multiplyScalar(vehicleScale);
  };
  for (const child of [...P.hullG.children]) scaleAssembly(child);
  for (const child of [...P.turretG.children]) {
    if (child !== P.gunG) scaleAssembly(child);
  }
  // Muzzle-bore furniture is deliberately a direct gun-rig child rather than
  // bucket geometry. Scale it without scaling recoilG, whose merged cannon
  // geometry has already been baked above.
  for (const child of [...P.gunG.children]) {
    if (child !== P.recoilG) scaleAssembly(child);
  }
  P.turretG.position.multiplyScalar(vehicleScale);
  P.gunG.position.multiplyScalar(vehicleScale);
  // Reserved decor volumes (fieldChest.ts reserveDecorVolume) take the installed size, as in vehicleSize.ts.
  for (const group of [P.hullG, P.turretG]) {
    for (const box of (group.userData.decorReservedBoxes ?? []) as number[][][]) {
      box[0] = box[0].map((v) => v * vehicleScale); box[1] = box[1].map((v) => v * vehicleScale);
    }
  }

  // Contact metadata is consumed outside the render hierarchy, so it must be
  // transformed into the same vehicle frame explicitly.
  if (P.gear?.contactGeom) {
    for (const key of ['halfLenM', 'zCenterM', 'halfWidM', 'bottomYM'] as const) {
      P.gear.contactGeom[key] *= vehicleScale;
    }
    if (P.gear.contactGeom.endRise) {
      for (const key of ['dzM', 'frontM', 'rearM'] as const) {
        P.gear.contactGeom.endRise[key] *= vehicleScale;
      }
    }
  }
  for (const lane of P.gear?.trackHitbox || []) {
    lane.x0 *= vehicleScale;
    lane.x1 *= vehicleScale;
    lane.poly = lane.poly.map(([z, y]) => [z * vehicleScale, y * vehicleScale]);
  }
  if (P.gear?.roadWheelLayout) {
    const layout = P.gear.roadWheelLayout;
    layout.xc *= vehicleScale;
    layout.wheelY *= vehicleScale;
    layout.wheelR *= vehicleScale;
    layout.wheelZs = layout.wheelZs.map((z) => z * vehicleScale);
  }
  P.muzzleZ *= vehicleScale;
  if (Number.isFinite(P.topY)) P.topY = (P.topY || 0) * vehicleScale;

  const receipt = Object.freeze({
    designFamily,
    vehicleScale,
    bakedBucketGeometry: true,
    directAssembliesScaled: true,
    ownerScalesPreserved: true,
    turretPivotScaled: true,
    gunPivotScaled: true,
    muzzleAnchorScaled: true,
    contactGeometryScaled: true,
    trackHitboxesScaled: true,
    roadWheelLayoutScaled: true,
  });
  P.hullG.userData.ukCompleteVehicleScaleReceipt = receipt;
  P.turretG.userData.ukCompleteVehicleScaleReceipt = receipt;
}

interface TrackWheel {
  readonly z: number;
  readonly y: number;
  readonly r: number;
}

interface UKHullOptions {
  readonly bodyHalfW: number;
  readonly noseRake: ProfileCurve;
  readonly tailRake: ProfileCurve;
  readonly deck: ProfileCurve;
  readonly nose: number;
  readonly belly: number;
  readonly beltTop: number;
  readonly trackXc: number;
  readonly trackW: number;
  readonly lowerHalfW?: number;
  readonly trackTop: number;
  readonly wheelR: number;
  readonly wheelZs: readonly number[];
  readonly sprocket: TrackWheel;
  readonly idler: TrackWheel;
  readonly rollers?: readonly TrackWheel[];
  readonly rakeHalfW?: number;
  readonly deckInset?: number;
  readonly deckSplit?: { readonly z: number; readonly inset: number };
  readonly deckCorridor?: { readonly x: number; readonly floor: number; readonly z0: number; readonly z1: number };
  readonly tailShelf?: { readonly z0: number; readonly z1: number; readonly yBot: number };
  readonly fenderY?: number;
  readonly fenderZ0: number;
  readonly fenderZ1: number;
  readonly fenderPlaneZ1?: number;
  readonly fenderHalfW?: number;
  readonly fenderHalfWL?: number;
  readonly fenderSegLen?: number;
  readonly skirt?: { readonly x: number; readonly top: number; readonly bot: number; readonly z0: number; readonly z1: number };
  readonly skirtPanels?: number;
  readonly skirtW?: number;
  readonly skirtHemSplit?: { readonly bot: number; readonly keepPanels: readonly number[] };
  readonly skirtTrimFlush?: boolean;
  /** Hang the skirt panels from the fender above them (P.hangMudguard; the Centurions' panels stop 4-10 cm short). */
  readonly skirtHang?: boolean;
  /** A hanger rail along the fender's outer edge carries panels that stand just outboard of it (Chieftain Mk 10). */
  readonly skirtRail?: boolean;
  readonly wheelW?: number;
  readonly wheelY?: number;
  readonly wheelStyle?: string;
  readonly coveredTop?: boolean;
  readonly arms?: boolean;
  readonly padHex?: number;
  readonly chainHex?: number;
  readonly gearFloor?: boolean;
  readonly contactZF?: number;
  readonly contactZR?: number;
  readonly noFlaps?: boolean;
  readonly flapDrop?: number;
  readonly numberR?: readonly number[];
  readonly numberL?: readonly number[];
  readonly numberSize?: number;
}

interface HullCorridor {
  readonly x: number;
  readonly floor: number;
  readonly z0: number;
  readonly z1: number;
}

interface UKToneOptions {
  readonly glass?: boolean;
  readonly glassHex?: number;
  readonly cloth?: number;
  readonly clothEnv?: number;
  readonly dark?: number;
  readonly padHex?: number;
  readonly padEnv?: number;
  readonly chainHex?: number;
  readonly chainEnv?: number;
  readonly bandMul?: readonly [number, number, number];
  readonly bandEnv?: number;
  readonly spareHex?: number;
  readonly tireEmissive?: number;
}

const buildRunningGear = KIT.buildRunningGear as (
  builder: UKGeometryPort,
  options: object,
) => void;
const buildGun = KIT.buildGun as (
  builder: UKGeometryPort,
  options: object,
) => void;

// ---------------------------------------------------------------------------
// Curve helpers (same discipline as the Abrams module: the deck/belly tables
// are the measured polylines, tilt-compensated ~0.05x(plate half width)).
// ---------------------------------------------------------------------------
function lineAt(pts: ProfileCurve, z: number): number {
  for (let i = 0; i < pts.length - 1; i++) {
    const [z0, y0] = pts[i], [z1, y1] = pts[i + 1];
    if ((z <= z0 && z >= z1) || (z >= z0 && z <= z1)) {
      return y0 + (y1 - y0) * ((z - z0) / ((z1 - z0) || 1));
    }
  }
  return (Math.abs(z - pts[0][0]) < Math.abs(z - pts[pts.length - 1][0]) ? pts[0] : pts[pts.length - 1])[1];
}

function loftBand(
  P: UKGeometryPort,
  bucket: string,
  halfW: number,
  inset: number,
  top: ProfileCurve,
  bottomAt: (z: number) => number,
  zA: number,
  zB: number,
  extraZ: readonly number[] = [],
): void {
  const zs = [...new Set([zA, zB, ...top.map((p) => p[0]), ...extraZ]
    .filter((z) => z >= Math.min(zA, zB) - 1e-6 && z <= Math.max(zA, zB) + 1e-6)
    .map((z) => Number(z.toFixed(4))))].sort((a, b) => b - a);
  for (let i = 0; i < zs.length - 1; i++) {
    const zf = zs[i], zr = zs[i + 1];
    const tf = lineAt(top, zf), tr = lineAt(top, zr);
    const bf = bottomAt(zf), br = bottomAt(zr);
    if (tf - bf < 0.015 && tr - br < 0.015) continue;
    P.add(bucket, slab(
      [-halfW, bf, zf], [halfW, bf, zf], [halfW, br, zr], [-halfW, br, zr],
      [-(halfW - inset), tf, zf], [halfW - inset, tf, zf],
      [halfW - inset, tr, zr], [-(halfW - inset), tr, zr]));
  }
}

// Opt-in closed-sponson variant of loftBand. The full inter-track body and
// exact original roof/outer side surface remain; only the concealed lower
// over-track volume is omitted above the moving native course.
function loftBandCorridor(
  P: UKGeometryPort,
  bucket: string,
  halfW: number,
  inset: number,
  top: ProfileCurve,
  bottomAt: (z: number) => number,
  zA: number,
  zB: number,
  corridor: HullCorridor,
  extraZ: readonly number[] = [],
): void {
  const lo = Math.min(corridor.z0, corridor.z1), hi = Math.max(corridor.z0, corridor.z1);
  const zs = [...new Set([zA, zB, lo, hi, ...top.map((p) => p[0]), ...extraZ]
    .filter((z) => z >= Math.min(zA, zB) - 1e-6 && z <= Math.max(zA, zB) + 1e-6)
    .map((z) => Number(z.toFixed(4))))].sort((a, b) => b - a);
  const topW = halfW - inset;
  for (let i = 0; i < zs.length - 1; i++) {
    const zf = zs[i], zr = zs[i + 1];
    const tf = lineAt(top, zf), tr = lineAt(top, zr);
    const bf = bottomAt(zf), br = bottomAt(zr);
    if (tf - bf < 0.015 && tr - br < 0.015) continue;
    const mid = (zf + zr) * 0.5;
    if (mid < lo - 1e-6 || mid > hi + 1e-6) {
      P.add(bucket, slab(
        [-halfW, bf, zf], [halfW, bf, zf], [halfW, br, zr], [-halfW, br, zr],
        [-topW, tf, zf], [topW, tf, zf], [topW, tr, zr], [-topW, tr, zr]));
      continue;
    }
    const X = corridor.x, F = corridor.floor;
    P.add(bucket, slab(
      [-X, bf, zf], [X, bf, zf], [X, br, zr], [-X, br, zr],
      [-X, tf, zf], [X, tf, zf], [X, tr, zr], [-X, tr, zr]));
    const widthAtFloor = (b: number, t: number): number => {
      const k = Math.min(1, Math.max(0, (F - b) / Math.max(1e-6, t - b)));
      return halfW + (topW - halfW) * k;
    };
    const wf = widthAtFloor(bf, tf), wr = widthAtFloor(br, tr);
    for (const side of [-1, 1]) {
      P.add(bucket, side > 0
        ? slab([X, F, zf], [wf, F, zf], [wr, F, zr], [X, F, zr],
          [X, tf, zf], [topW, tf, zf], [topW, tr, zr], [X, tr, zr])
        : slab([-wf, F, zf], [-X, F, zf], [-X, F, zr], [-wr, F, zr],
          [-topW, tf, zf], [-X, tf, zf], [-X, tr, zr], [-topW, tr, zr]));
    }
  }
}

// Generic UK hull: curve-lofted bow wedge + full band + stern wedge (+ rear
// shelf), fenders, optional skirts, running gear. All values world meters.
function* ukHullSteps(P: UKGeometryPort, g: UKHullOptions): TankProfileBuild {
  const bw = g.bodyHalfW;
  const bowZ = g.noseRake[0][0];
  const sternZ = g.tailRake[0][0];
  const innerW = g.lowerHalfW ?? (g.trackXc - g.trackW / 2 - 0.02);
  const ukHullHullStage1 = (): void => {
    P.add('hull', box(innerW * 2, g.beltTop - g.belly, (bowZ - sternZ) + 0.4),
      0, (g.beltTop + g.belly) / 2, (bowZ + sternZ) / 2);
  };
  const ukHullAssemblyStage1 = (): void => {
    ukHullHullStage1();
  };
  ukHullAssemblyStage1();
  yield 'ukHullAssemblyStage1';
  // TRACK CONTAINMENT (owner law 2026-08-03, GEOMETRY-GATE.md #4): the bow/
  // stern rake lofts must stay OUT of the track channel — g.rakeHalfW pins
  // the below-deck rake width to the inter-track span where the wrap arcs
  // and climbing runs live. Silhouettes are unchanged: the tracks own those
  // side/front columns by construction.
  const rakeW = g.rakeHalfW ?? bw * 0.96;
  const ukHullHullStage2 = (): void => {
    loftBand(P, 'hull', rakeW, 0.04, g.deck, (z) => lineAt(g.noseRake, z),
      g.nose, bowZ, g.noseRake.map((p) => p[0]));
    // g.deckSplit opt-in (uk 90-push, centurion r6): the REAR deck plateau
    // (1.75 line) is NARROW on the ref — its front-view tops at |x| 1.03..1.47
    // read the 1.64-1.66 engine-deck side plates, not the full-width loft top.
    // Split the full band at deckSplit.z: the rear part takes deckSplit.inset
    // so its top face narrows to the ref's raised center deck; side/plan
    // silhouettes are unchanged (any-x paints side; the belt/fenders own plan).
    // Default undefined -> single band, byte-identical.
    if (g.deckSplit) {
      if (g.deckCorridor) {
        loftBandCorridor(P, 'hull', bw, g.deckInset ?? 0.08, g.deck, () => g.beltTop,
          bowZ, g.deckSplit.z, g.deckCorridor);
        loftBandCorridor(P, 'hull', bw, g.deckSplit.inset, g.deck, () => g.beltTop,
          g.deckSplit.z, sternZ, g.deckCorridor);
      } else {
        loftBand(P, 'hull', bw, g.deckInset ?? 0.08, g.deck, () => g.beltTop,
          bowZ, g.deckSplit.z);
        loftBand(P, 'hull', bw, g.deckSplit.inset, g.deck, () => g.beltTop,
          g.deckSplit.z, sternZ);
      }
    } else {
      if (g.deckCorridor) {
        loftBandCorridor(P, 'hull', bw, g.deckInset ?? 0.08, g.deck, () => g.beltTop,
          bowZ, sternZ, g.deckCorridor);
      } else {
        loftBand(P, 'hull', bw, g.deckInset ?? 0.08, g.deck, () => g.beltTop, bowZ, sternZ);
      }
    }
    loftBand(P, 'hull', g.rakeHalfW ?? bw * 0.94, 0.04, g.deck, (z) => lineAt(g.tailRake, z),
      sternZ, g.tailRake[g.tailRake.length - 1][0], g.tailRake.map((p) => p[0]));
  };
  const ukHullAssemblyStage2 = (): void => {
    ukHullHullStage2();
  };
  ukHullAssemblyStage2();
  yield 'ukHullAssemblyStage2';
  const tailShelf = g.tailShelf;
  const ukHullHullStage3 = (): void => {
    if (tailShelf) {
      loftBand(P, 'hull', g.rakeHalfW ?? bw * 0.94, 0.04, g.deck, () => tailShelf.yBot, tailShelf.z0, tailShelf.z1);
    }
  };
  const ukHullAssemblyStage3 = (): void => {
    ukHullHullStage3();
  };
  ukHullAssemblyStage3();
  yield 'ukHullAssemblyStage3';
  // Fender plates over the tracks. Outer edge defaults to the track edge;
  // g.fenderHalfW/g.fenderHalfWL pin it (right/left) so the widest full-length
  // plane reads the published width without breaching the width guard.
  const addFenderSide = (side: number, planeZ1: number, fenderY: number): void => {
    const outer = side < 0
      ? (g.fenderHalfWL ?? g.fenderHalfW ?? (g.trackXc + g.trackW / 2 + 0.02))
      : (g.fenderHalfW ?? (g.trackXc + g.trackW / 2 + 0.02));
    const inner = g.trackXc - g.trackW * 0.55;
    // Segment long plates so every station slice receives a real end face.
    if (g.fenderSegLen) {
      const count = Math.ceil((planeZ1 - g.fenderZ0) / g.fenderSegLen);
      const depth = (planeZ1 - g.fenderZ0) / count;
      for (let index = 0; index < count; index++) {
        P.add('hullDetail', box(outer - inner, 0.035, depth),
          side * (inner + outer) / 2, fenderY,
          g.fenderZ0 + depth * (index + 0.5));
      }
    } else {
      P.add('hullDetail', box(outer - inner, 0.035, planeZ1 - g.fenderZ0),
        side * (inner + outer) / 2, fenderY, (g.fenderZ0 + planeZ1) / 2);
    }
    // Close the otherwise visible wedge between the plate and deck while
    // staying inside the fender's established silhouette.
    const fenderFloorY = fenderY - 0.004;
    const zKnots = [...new Set([g.fenderZ0, planeZ1,
      ...g.deck.map((point) => point[0])
        .filter((z) => z > g.fenderZ0 && z < planeZ1)]
      .map((z) => Number(z.toFixed(4))))].sort((a, b) => b - a);
    for (let index = 0; index < zKnots.length - 1; index++) {
      const frontZ = zKnots[index];
      const rearZ = zKnots[index + 1];
      const frontDeckY = Math.min(lineAt(g.deck, frontZ), fenderFloorY);
      const rearDeckY = Math.min(lineAt(g.deck, rearZ), fenderFloorY);
      if (fenderFloorY - frontDeckY < 0.02 && fenderFloorY - rearDeckY < 0.02) continue;
      const innerX = Math.min(side * inner, side * outer);
      const outerX = Math.max(side * inner, side * outer);
      P.add('hull', slab(
        [innerX, frontDeckY, frontZ], [outerX, frontDeckY, frontZ],
        [outerX, rearDeckY, rearZ], [innerX, rearDeckY, rearZ],
        [innerX, fenderFloorY, frontZ], [outerX, fenderFloorY, frontZ],
        [outerX, fenderFloorY, rearZ], [innerX, fenderFloorY, rearZ]));
    }
  };
  const ukHullHullStage4 = (): void => {
    if (!g.fenderY) return;
    // The flat plate may stop before the mud-flap anchor when a single raked
    // guard course owns the bow transition.
    const planeZ1 = g.fenderPlaneZ1 ?? g.fenderZ1;
    for (const side of [-1, 1]) addFenderSide(side, planeZ1, g.fenderY);
  };
  ukHullHullStage4();
  yield 'ukHullHullStage4';
  // Optional armored skirts (measured plane).
  const ukHullRunningGearStage1 = (): void => {
    if (g.skirt) {
      const sk = g.skirt;
      const panels = g.skirtPanels ?? 6;
      const panelD = (sk.z1 - sk.z0) / panels;
      // g.skirtW opt-in (challenger1_mk2 push-2): thin armour-sheet skirts — the
      // CR1 ref's plane face sits at 1.578, inside the 0.05-plate's §B4
      // clearance to the 1.527/1.535 pad/band envelope. Default 0.05 =
      // byte-identical for chieftain3/centurions/fv510.
      const skW = g.skirtW ?? 0.05;
      // g.skirtHemSplit opt-in (centurion5_2 tone round, r6 O1 "expose the
      // running gear"): per-panel hem split on the chieftain3 LEFT-HEM-PARITY
      // precedent — panels across the wheel span raise their hem to the ref's
      // own exposed-disc line while listed keepPanels retain the low sk.bot
      // course. Front/rear rows read the MIN bottom over all z (interval-mask
      // law, chieftain r5 bank #10), so one kept panel preserves every
      // ±skirt-column read; side bottoms are track-owned under the whole
      // span; station widths ride the skirt TOP band (y max), unchanged.
      // Default undefined -> byte-identical (chieftain3/centurion3/fv510).
      const hemBot = (k: number) => (g.skirtHemSplit && !g.skirtHemSplit.keepPanels.includes(k))
        ? g.skirtHemSplit.bot : sk.bot;
      for (const side of [-1, 1]) {
        for (let k = 0; k < panels; k++) {
          const z = sk.z1 - panelD / 2 - k * panelD;
          const b = hemBot(k);
          // owner 2026-10-19 (flaps sweep): g.skirtHang panels hang from the fender above them (mudguardHangers.ts): the
          // Centurions' and the Strv 81's stopped 4-10 cm short of it.
          const panel = box(skW, sk.top - b, panelD * 0.97);
          if (g.skirtHang) P.hangMudguard('uk-skirt-panel', 'hull', panel, side * (sk.x - skW / 2), (sk.top + b) / 2, z);
          else P.add('hull', panel, side * (sk.x - skW / 2), (sk.top + b) / 2, z);
          if (P.q) {
            // 2026-10-19 (owner float sweep): the 16 mm joint strip stood in the 26 mm gap between panels touching
            // neither (46 mm islands); 30 mm deep now, so it laps both panel edges.
            P.add('hullDark', box(skW, (sk.top - b) * 0.9, 0.030), side * (sk.x - skW * 0.4), (sk.top + b) / 2, z - panelD / 2);
            P.add('hullDetail', box(0.02, 0.05, 0.2), side * (sk.x + 0.005), sk.top - 0.1, z);
          }
        }
        // g.skirtTrimFlush opt-in (challenger1_mk2 push-2): the rubber trim strip
        // rode sk.top+0.02 (top face +0.0375 PROUD of the armour line) — on a
        // course-true 1.624 skirt it re-painted the fifteen mid side_hull
        // columns the top retune had just fixed. Flush mounts tuck it 0.008
        // under the top edge. Default = the original proud seat (byte-
        // identical for chieftain3/centurions/fv510).
        // 2026-10-19 (owner float sweep): the proud seat stood 2.5 mm over the panel tops (48 mm island); its foot
        // now sits 1.5 mm into them.
        P.add('hullDark', box(0.014, 0.035, sk.z1 - sk.z0 - 0.1), side * (sk.x - 0.01),
          sk.top + (g.skirtTrimFlush ? -0.0255 : 0.016), (sk.z0 + sk.z1) / 2);
        if (g.skirtRail && g.fenderY) {
          // 2026-10-19 (owner float sweep): the Mk 10 panels stood 15 mm outboard of (and 2.5 mm under) the 1.75
          // fender edge (16 mm islands); a hanger rail under that edge carries their tops.
          const fenderOuter = side < 0 ? (g.fenderHalfWL ?? g.fenderHalfW ?? 0) : (g.fenderHalfW ?? 0);
          const railX0 = fenderOuter - 0.004, railX1 = sk.x - skW + 0.008;
          P.add('hullDetail', box(railX1 - railX0, 0.04, sk.z1 - sk.z0 - 0.1), side * (railX0 + railX1) / 2,
            sk.top - 0.012, (sk.z0 + sk.z1) / 2);
        }
      }
    }
  };
  const ukHullAssemblyStage4 = (): void => {
    ukHullRunningGearStage1();
  };
  ukHullAssemblyStage4();
  yield 'ukHullAssemblyStage4';
  const ukHullRunningGearStage2 = (): void => {
    buildRunningGear(P, {
      // g.wheelW is an r4 opt-in (default = the original formula, byte
      // identical): chieftain3's pad band narrowed to the ref's measured
      // 1.0765..1.4845 ground columns, and the derived wheel width would have
      // gone skinny with it.
      style: g.wheelStyle ?? 'dished', wheelR: g.wheelR, wheelW: g.wheelW ?? Math.min(0.24, g.trackW * 0.42),
      wheelY: g.wheelY ?? g.wheelR + 0.05, xc: g.trackXc, wheelZs: g.wheelZs,
      sprocket: g.sprocket, idler: g.idler, rollers: g.rollers ?? [],
      trackW: g.trackW, topY: g.trackTop, paintedEnds: true,
      coveredTop: g.coveredTop ?? !!g.skirt, arms: g.arms ?? !g.skirt,
      // uk r5 opt-ins (merkava r12 gear-tone law): per-tank pad/chain/tire
      // tones + the ambient-floor re-attach (Material.clone drops the family
      // hook and the default near-black pads render ambient-dead in wheel-bay
      // shade — the chieftain3 'teeth zipper' read). All undefined for every
      // other caller — buildRunningGear defaults are byte-identical.
      padHex: g.padHex, chainHex: g.chainHex,
      gearFloor: g.gearFloor,
      // uk r6 opt-ins (centurion 90-push): ramp-pad corner floor + pinned
      // contact patch (both undefined for every other caller — byte-identical).
      contactZF: g.contactZF, contactZR: g.contactZR,
    });
    // Mud flaps hang from the FENDER TIPS (hanging them at the hull nose/tail
    // left them floating over the raked plates -> articulation floaters).
    // g.flapDrop is an r4 opt-in (default 0, byte identical): chieftain3's
    // front flap top read over the ref's bare 1.52 glacis-deck columns.
    for (const side of [-1, 1]) {
      if (!g.noFlaps && g.fenderY) {
        const fd = g.flapDrop ?? 0;
        P.add('hullRubber', box(g.trackW * 0.9, 0.26, 0.03), side * (g.trackXc + 0.02), g.fenderY - 0.10 - fd, g.fenderZ1 - 0.025, -0.06, 0, 0);
        P.add('hullRubber', box(g.trackW * 0.9, 0.24, 0.03), side * (g.trackXc + 0.02), g.fenderY - 0.09, g.fenderZ0 + 0.025, 0.06, 0, 0);
      }
    }
  };
  const ukHullAssemblyStage5 = (): void => {
    ukHullRunningGearStage2();
  };
  ukHullAssemblyStage5();
  yield 'ukHullAssemblyStage5';
  // Side number decals. Opt-in overrides (g.numberR/g.numberL/g.numberSize)
  // let a build pin them onto real side planes — the decal quad is mask
  // geometry, so a default position off the body's silhouette band costs
  // gate columns (chieftain3 vertex r3 finding). Defaults byte-identical.
  const numS = g.numberSize ?? 0.38;
  const numR: Vec3Tuple = g.numberR
    ? [g.numberR[0], g.numberR[1], g.numberR[2]]
    : [bw + 0.01, (g.beltTop + (g.fenderY ?? g.beltTop)) / 2, g.nose - 2.0];
  const numL: Vec3Tuple = g.numberL
    ? [g.numberL[0], g.numberL[1], g.numberL[2]]
    : [-(bw + 0.01), (g.beltTop + (g.fenderY ?? g.beltTop)) / 2, g.nose - 2.0];
  const ukHullMarkingsStage1 = (): void => {
    P.decal('hull', 'number', P.spec.visual.number || '', numS, numR, Math.PI / 2);
    P.decal('hull', 'number', P.spec.visual.number || '', numS, numL, -Math.PI / 2);
  };
  const ukHullMarkingsStage2 = (): void => {
    ukHullMarkingsStage1();
  };
  ukHullMarkingsStage2();
}
function ukHull(...args: Parameters<typeof ukHullSteps>): void {
  drainTankBuild(ukHullSteps(...args));
}

// ---------------------------------------------------------------------------
// Station-caps helper (vertex r3 finding): the gate's 14 station slices
// render FRONT-ON — an axis-aligned thin box paints only its END CAPS in a
// z-clipped slice, so a long plane vanishes from every mid slice and the
// measured station width collapses to whatever curved geometry remains.
// Split long planes into <=segLen chunks: same union silhouette, end caps
// land in every slice.
function segBoxZ(
  P: UKGeometryPort,
  bucket: string,
  w: number,
  h: number,
  d: number,
  x: number,
  y: number,
  z: number,
  segLen = 0.48,
): void {
  const n = Math.max(1, Math.ceil(d / segLen));
  const dz = d / n;
  for (let k = 0; k < n; k++) P.add(bucket, box(w, h, dz), x, y, z - d / 2 + dz * (k + 0.5));
}

// Shared UK tow cable on the glacis with clamp cleats; a caller may pass its own path and cleat height.
function towCableUK(
  P: UKGeometryPort,
  pts: readonly (readonly number[])[] = [[-1.0, 1.52, 2.2], [0, 1.62, 1.7], [1.0, 1.52, 2.2]],
  cleatY = 1.45,
): void {
  KIT.towCable(P, pts);
  P.add('hullDetail', box(0.1, 0.24, 0.14), -1.0, cleatY, 2.2);
  P.add('hullDetail', box(0.1, 0.24, 0.14), 1.0, cleatY, 2.2);
}

// ---------------------------------------------------------------------------
// UK TONE KIT (combined tone round 2026-08-05, challenger1_mk2 r7 O1a/O2/O4 +
// centurion5_2 r6 O2/O4 + centurion3 r6 Groups 1-2). Family recipe = the
// m47/m46 gearTone lineage (patton.ts r4-r7) in the UK olive family:
// per-instance material work only — createTankMaterials is per-build and the
// gate renders self-lit masks, so nothing here moves a curve or a mask.
// OPT-IN per build fn (§F.2).
// ---------------------------------------------------------------------------
function ukToneKit(P: UKMaterialPort, o: UKToneOptions = {}): void {
  // Material.clone() drops onBeforeCompile — re-attach the family ambient
  // floor (merkava r12 gearFloor law / leo r13b gearDarkLift pattern); a
  // registered material keeps its registration (2026-10-17, the wheel-band lane).
  const rehook = rehookVehicleMaterial;
  if (o.glass !== false) {
    // Blue-glass calm (patton C1 / m60 r4 lineage): the shared 'glass' lens
    // is a blue-grey MIRROR (0x2a3540, metalness 0.85) — under the PMREM sky
    // it fires saturated-blue chips (ch1 r7 O4c: 8 clusters b-r +12..+22;
    // c5 r6 O4b ×3; c3 r6 2b: 177 blue-signature px). Smoked dark-olive
    // glass instead: b-r <= 0, soft sheen at closeup.
    P.mats.glass.color.setHex(o.glassHex ?? 0x3d443c);
    P.mats.glass.roughness = 0.48;
    P.mats.glass.metalness = 0.38;
    P.mats.glass.envMapIntensity = 0.3;
  }
  if (o.cloth) {
    // Canvas family retone (ch1 O4a/b sand covers + plank; c5 O4a tan hood
    // rgb (64,65,47)/p95 89.7 -> ref (56,62,47)/p95 <= 73): darker g-dominant
    // olive canvas, env highlights capped. canvasCloth is per-instance and
    // not pattern-repainted — safe to mutate in place.
    P.mats.canvasCloth.color.setHex(o.cloth);
    P.mats.canvasCloth.envMapIntensity = o.clothEnv ?? 0.10;
  }
  if (o.dark) {
    // Dark-fittings hue (ch1 O4b): the shared 'dark' gunmetal is warm
    // (0x36342f, r > g by design) — the CR1 gun-root/collar masses read as
    // a flat warm-grey box family at 61-63L vs the ref's dark-olive 47
    // class. Olive-dark swap at the same darkness (MG PHYSICS polarity
    // unaffected). Per-instance.
    P.mats.dark.color.setHex(o.dark);
  }
  // Running-gear tones (the floor-setter class): buildRunningGear's pad/chain
  // clones default 0x171614/0x27251f with NO ambient hook (clone dropped it)
  // — they render ambient-dead in skirt shade (c3 1a: rear cols med 13.1
  // sub-30 10.4k; c5 O2 horn/pad p5 6.8; ch1 O2 wrap chevrons luma p5 4-7).
  // Retone by hex on this build's own subtree + rehook (abrams/leopard/m47
  // proven idiom); road-wheel discs + end-drum bodies swap onto olive clones
  // (ch1 O1a pale dished disc read; c5 O2b / c3 1c pale-disc-in-wrap kill).
  // (owner 2026-09-22 running-gear finish, runningGearFinish.ts: road-wheel discs, end-wheel bodies and tire rings
  // keep the hull's one scheme wheel paint and the fleet rubber; the former wheelTone/drumTone/ringMat clones left.)
  P.hullG.traverse((ob: THREE.Object3D) => {
    if (!(ob instanceof THREE.Mesh) && !(ob instanceof THREE.InstancedMesh)) return;
    const isInstanced = ob instanceof THREE.InstancedMesh;
    const m = ob.material;
    if (!m || !m.color || !m.color.getHex) return;
    if (isInstanced && m.color.getHex() === 0x171614) {
      rehook(m).color.setHex(o.padHex ?? 0x353928);      // shoe pads
      m.envMapIntensity = o.padEnv ?? 0.30;
    } else if (isInstanced && m.color.getHex() === 0x27251f) {
      rehook(m).color.setHex(o.chainHex ?? 0x3b402f);    // inner chain/horns
      m.envMapIntensity = o.chainEnv ?? 0.32;
    }
  });
  // Band material: linear multiplier over the shared band map (m60/m47
  // recipe, olive weights) — the serrated near-black run joins the ref's
  // muted-earth class.
  const bm = o.bandMul ?? [1.10, 1.15, 0.97];
  for (const tm of [P.mats.trackL, P.mats.trackR]) {
    tm.color.setRGB(bm[0], bm[1], bm[2]);
    tm.envMapIntensity = o.bandEnv ?? 0.12;
  }
  // Sprocket/idler teeth + recess rings + spare links: dark olive-iron (the
  // pale drawn bolt-ring bullseye class, c3 1c — ref's are occluded-dark).
  P.mats.spareTrack.color.setHex(o.spareHex ?? 0x2c2f24);
  // Shared rubber (mud-flap class only, r8 — the wheel-ring IMs moved onto
  // ringMat above): small emissive floor (merkava r12 tire law) so flap
  // panels in wrap shade never feed the sub-30 census.
  if (P.mats.rubber.emissive) P.mats.rubber.emissive.setHex(o.tireEmissive ?? 0x191d12);
}

// Render-only gear-air backers (c3 r6 order 1d "dark backer INSIDE the
// existing wrap silhouette, AABB unchanged" — shared with ch1 O1a's
// ambient-fill and c5 O2's black-window kill). Front/rear-view rays that
// slip the comb gaps around the end-wheel wraps and the return-run sag
// corridor exit the far side as background = counted air (c3: 9.3/9.7% vs
// ref 5.5/7.6). Thin dark-olive catch plates ⊥z inside the gear bay block
// those rays and read as shadowed gear interior. The meshes are NAMED
// /shadow/i so the gate mask pass, the evaluator analysis masks and the
// critic framing box all EXCLUDE them (§C shadow-proxy law, verified
// per-harness in the patton r6 round) — the gate line holds bit-identical.
// Placement stays clear of band/shoe/wheel voxels (track-clip-audit does
// NOT skip them): callers pass per-tank [w, h, d, x, y, z] boxes threaded
// between the ground ramp and the return-run sag envelope.
function ukGearAirBackers(
  P: UKMaterialPort,
  plates: readonly (readonly [number, number, number, number, number, number])[],
  hex = 0x20261c,
): void {
  const m = cloneRehookedVehicleMaterial(P.mats.shadow);
  m.color.setHex(hex);
  m.roughness = 0.97;
  m.metalness = 0.0;
  m.envMapIntensity = 0.14;
  P.disposables.push(m);
  for (const [w, h, d, x, y, z] of plates) {
    for (const side of [-1, 1]) {
      const geo = new THREE.BoxGeometry(w, h, d);
      const mesh = new THREE.Mesh(geo, m);
      mesh.name = 'gearAirShadowBacker';
      // This is an occlusion member of the native running-gear assembly,
      // not hull armour. Keep it auditable without pretending a track-bay
      // shadow plate is exterior structure.
      mesh.userData.runningGear = true;
      mesh.position.set(side * x, y, z);
      mesh.castShadow = false;
      mesh.receiveShadow = true;
      P.hullG.add(mesh);
      P.disposables.push(geo);
    }
  }
}

// ---------------------------------------------------------------------------
// Centurion Mk 3 and Mk 5/2 (release 262): rebuilt from the historical references in profiles/centurionFamily.ts
// (docs/references/tanks/centurion3.md, centurion5_2.md). The Strv 81 (profiles/sweden.ts) builds through the same
// family; each takes the UK running-gear and cloth tones.
function* centurionUkSteps(P: TankBuilderPort, mark: CenturionMark): TankProfileBuild {
  yield* centurionFamilySteps(P, mark);
  const mk5 = mark !== 'mk3';
  ukToneKit(P, {
    cloth: mk5 ? 0x353c2b : 0x3e4532,
    glassHex: mk5 ? 0x353c35 : undefined,
    dark: mk5 ? 0x32352c : undefined,
    padHex: 0x272b20, padEnv: 0.18, chainHex: 0x2f3427, chainEnv: 0.22,
    bandMul: [0.92, 0.98, 0.82], bandEnv: 0.08,
  });
}
export function centurionBuild(P: TankBuilderPort, mark: CenturionMark): void {
  drainTankBuild(centurionUkSteps(P, mark));
}

// ---------------------------------------------------------------------------
// FV510 Warrior — recovered oracle (repaired: turret purified, mirrors keep
// the width bound). Tall ribbed troop hull (flank top ~2.06 rendered), long
// shallow glacis (1.83 -> 1.77 to the nose), compact square two-man turret
// at +0.5, thin RARDEN that never clears the nose.
// ---------------------------------------------------------------------------
// ---------------------------------------------------------------------------
// FV510 Warrior — PHOTO-CLASS full build (owner order 2026-08-06: "i really
// want the fv510 to be made actual"). Authored to the real vehicle's
// configuration at published dims (6.34 x 3.03 x 2.80, hull = overall; the
// RARDEN never clears the nose so gun-overhang masks stay empty by
// construction). The recovered print is certified -10.9% short (curve rows
// carry the cap until the parked §E warp lands) — dims/floaters/§B battery
// are the live measured targets; layout truth cross-checked against the
// print's shaded critic renders (driver front-LEFT, powerpack louvres
// front-RIGHT, exhaust cowl LEFT flank, turret forward of center, twin
// sight heads, ribbed flank strakes, bow slat, big rear power door).
// Width anchor (§D probe-frame law): the strake faces ARE the committed
// ±1.515 plane — nothing else reaches it. Length anchors: glacis/lower-bow
// crease plane at +3.17, rear door panel face at -3.17 (razor-solid faces).
// Height: sight-head top 2.795 is the p95 anchor; only the whips exceed
// 2.80 (<=4-column budget, aligned with the print's own mast spikes).
// ---------------------------------------------------------------------------
// s-mirrored slab: mirroring x on a slab() reverses the ring winding and
// FrontSide shaded renders cull it inside-out (§C missing-side class; masks
// are DoubleSide and hide the defect). Mirror + swap corner pairs restores
// outward winding on both sides.
function sslab(
  s: number,
  b0: Vec3Tuple,
  b1: Vec3Tuple,
  b2: Vec3Tuple,
  b3: Vec3Tuple,
  t0: Vec3Tuple,
  t1: Vec3Tuple,
  t2: Vec3Tuple,
  t3: Vec3Tuple,
): THREE.BufferGeometry {
  const m = ([x, y, z]: Vec3Tuple): Vec3Tuple => [s * x, y, z];
  return s >= 0
    ? slab(b0, b1, b2, b3, t0, t1, t2, t3)
    : slab(m(b1), m(b0), m(b3), m(b2), m(t1), m(t0), m(t3), m(t2));
}

// Hull top polyline from the first-party photo build. fv510PhotoBuild applies
// one final authored vertical section correction to this entire upper-hull
// bucket set; retaining the original section here keeps every glacis/roof
// transition colinear while matching the lower owner-source silhouette.
const FV_DECK = [
  // Owner closeout 2026-08-13: carry the roof break into one long Warrior
  // upper-glacis rake.  The former 2.82/2.00 knee left almost the complete
  // rise in the last 20 cm and read as a vertical nose below a flat shelf.
  // These four points retain the published bow/deck anchors while spreading
  // the same rise continuously rearward; no lower hull or running gear moves.
  [3.17, 1.32], [3.02, 1.50], [2.62, 1.76], [2.30, 2.01], [1.98, 1.95], [1.55, 2.05],
  [0.85, 1.93], [0.70, 2.05], [-2.95, 2.05], [-3.155, 2.03],
];
const fvBowY = (z: number): number => (z > 2.46 ? 0.55 + (z - 2.45) * 1.06 : 0.55);
const fvSternY = (z: number): number => (z < -2.46 ? 0.45 + (-z - 2.45) * 0.496454 : 0.45);
const fvSeg = (a: number, b: number, step = 0.45): number[] => {
  const out = [];
  for (let z = Math.max(a, b) - step; z > Math.min(a, b); z -= step) out.push(Number(z.toFixed(3)));
  return out;
};

function* fv510PhotoBuildSteps(P: UKBuilderPort, kit: { readonly granby?: boolean } = {}): TankProfileBuild {
  const num = P.spec.visual.number || '';
  const upperHullScaleY = 0.765;
  // ---- lower body (inter-track ±0.93 — clear of the 0.945 track channel,
  // §B4; station-segmented) ----
  // Raised inner tub leaves real mechanical negative space behind the open
  // outer slats.  The former 0.45 m belly filled the entire wheel corridor
  // in orthographic side views and made the IFV read as a solid casemate.
  const fv510PhotoBuildHullStage1 = (): void => {
    segBoxZ(P, 'hull', 1.72, 0.66, 5.30, 0, 1.00, 0.10);
    // Twin lower longitudinal rails carry the floor at the real front/rear
    // hard points.  They preserve the two open service/suspension bays either
    // side of the narrow tub instead of recreating a full-width belly plate.
    // ---- full-width sponson band: sides rise to the deck line; the glacis
    // rake OWNS the band top from the break forward (§B1 slope-motivates —
    // flanks and roof meet the raked face on its own line) ----
    loftBand(P, 'hull', 1.15, 0.06, FV_DECK, () => 1.335, 2.30, -2.85,
      fvSeg(2.30, -2.85));
    // ---- center glacis + lower bow: one raked plate diving to the 1.04
    // crease at +3.17 (the length anchor), lower plate raking under to the
    // belly. ±0.93 keeps the diving plate clear of the sprocket wrap (§B4).
    loftBand(P, 'hull', 0.90, 0.02, FV_DECK, fvBowY, 3.02, 2.30, [2.82, 2.68, 2.46]);
    // glacis corner facets: the raked plane continues into the fender
    // shoulders (no box corner pokes past the rake — §B1)
    for (const s of [-1, 1]) {
      P.add('hull', sslab(s,
        [0.90, 1.27, 2.68], [1.44, 1.27, 2.68], [1.46, 1.27, 2.28], [0.90, 1.27, 2.28],
        [0.90, 1.3092, 2.68], [1.44, 1.335, 2.68], [1.46, 1.518, 2.28], [0.90, 1.518, 2.28]));
    }
    // ---- fender shelves over the sprockets (level 1.335 crowns; the wrap
    // arc crests 1.04 — containment). r2: rear widths meet the front-guard
    // plane (1.47 overlaps its 1.461 inner face) — the mirror arm + guard
    // otherwise enclose a 1-cell §B2 sky pocket at the shelf/guard slot ----
    for (const s of [-1, 1]) {
      for (const [zf, zr, xf, xr] of [[3.16, 2.92, 1.37, 1.47], [2.92, 2.66, 1.47, 1.47]]) {
        P.add('hull', sslab(s,
          [0.90, 1.285, zf], [xf, 1.285, zf], [xr, 1.285, zr], [0.90, 1.285, zr],
          [0.90, 1.335, zf], [xf, 1.335, zf], [xr, 1.335, zr], [0.90, 1.335, zr]));
      }
    }
    // ---- stern: lower plate rakes up to the 0.80 door sill ----
    loftBand(P, 'hull', 0.90, 0.02, [[-2.30, 1.335], [-2.90, 1.335]], fvSternY,
      -2.30, -2.90, [-2.7]);
    // ---- side armour package (warrior-redesign-284, Kevin 12-14: "the warriors have really cool sideskirts and
    // texture layers that our warrior tesh has ... we should redesign too"). The hull wall stands at ±1.34 (a 15 mm
    // tumblehome to the roof edge); on it hangs one continuous corrugated armour band, the TES(H) construction
    // (fv510MilanX.ts corrugatedSideArmor) drawn to this hull: two saw teeth, each a raking face that leans in 8 cm and
    // a shadowed ledge under it, flat top and bottom lands, its outer face on ±1.50. It runs from the stern to the
    // glacis break and tapers down the deck line to the bow (its top stays under the deck everywhere). Its underside
    // is 1.10 m after the 0.765 section correction, 4 cm over the track's top run (1.06). Under it the basic vehicle
    // carries an open slat cage on the committed ±1.515 width plane (below); the MILAN carries Granby panels there. The
    // former WRAP chevron modules, lower drops, shelf closure and four strake rows are gone. ----
    loftBand(P, 'hull', 1.34, 0.015, FV_DECK, (z) => (z > 2.30 ? 1.335 : 1.44), 3.02, -2.90,
      fvSeg(3.02, -2.90, 0.41));
    const bandRing = [[1.32, 1.44], [1.50, 1.44], [1.50, 1.51], [1.42, 1.60], [1.50, 1.60],
      [1.50, 1.67], [1.42, 1.76], [1.50, 1.76], [1.50, 1.91], [1.32, 1.91]] as const;
    const bandZ: number[] = [];
    for (let k = 0; k <= 13; k++) bandZ.push(-2.88 + k * (2.30 + 2.88) / 13);
    for (const s of [-1, 1]) {
      const ring = (yScale: number): [number, number][] => {
        const r = bandRing.map(([x, y]) => [s * x, 1.44 + (y - 1.44) * yScale] as [number, number]);
        return s < 0 ? r.reverse() : r;
      };
      P.add('hull', sectionSolid([...bandZ.map(z => ({ z, ring: ring(1) })), { z: 2.62, ring: ring(0.6) }]));
      // Retaining straps over the band's top land and clamps on its outer face, as on the TES(H); the side number
      // sits between them on the top land (z -0.25).
      for (const zs of [2.10, 0.55, -0.95, -2.40]) {
        P.add('hullDetail', box(0.18, 0.03, 0.07), s * 1.42, 1.925, zs);
        P.add('hullDetail', box(0.022, 0.15, 0.16), s * 1.504, 1.84, zs);
      }
      if (!kit.granby) {
        // Open slat cage under the band, as on the TES(H) (sideAndBowCage): eight rails at 75 mm pitch from 0.56 m,
        // its top rail under the band, posts every 0.42 m running up into the band's underside.  It covers the top
        // run, the return rollers and the road wheels' upper rims, and stays outboard of the 1.39 track face.
        const z0 = 2.28, z1 = -2.75, n = 12, d = (z0 - z1) / n;
        for (let row = 0; row < 8; row++) {
          const y = (0.56 + row * 0.075) / upperHullScaleY;
          for (let k = 0; k < n; k++) P.add('hullDetail', box(0.035, 0.024 / upperHullScaleY, d + 0.027), s * 1.4975, y, z0 - d * (k + 0.5));
        }
        for (let k = 0; k <= n; k++) {
          P.add('hullDetail', box(0.035, 0.59 / upperHullScaleY, 0.027), s * 1.4975, 0.825 / upperHullScaleY, z0 - d * k);
        }
      }
      // front mudguard steps over the sprocket wrap (crest ~1.04)
      P.add('hull', box(0.048, 0.46, 0.36), s * 1.485, 1.11, 2.49);
      P.add('hull', box(0.048, 0.36, 0.32), s * 1.485, 1.16, 2.82);
      // rear guard stub over the raised idler wrap
      P.add('hull', box(0.048, 0.40, 0.34), s * 1.28, 1.14, -2.80);
      // The shortened native course leaves the real rear fender shoulder
      // visible. Bridge that shoulder back into the sponson at the hull roof
      // line: this is fixed hull structure, not a track-covering skirt, and it
      // stays a centimetre above the exact instanced-shoe envelope.
      P.add('hull', sslab(s,
        [0.90, 1.335, -2.52], [1.30, 1.335, -2.52], [1.30, 1.335, -2.93], [0.90, 1.335, -2.93],
        [0.90, 1.400, -2.52], [1.30, 1.400, -2.52], [1.30, 1.400, -2.93], [0.90, 1.400, -2.93]));
    }
  };
  fv510PhotoBuildHullStage1();
  yield 'fv510PhotoBuildHullStage1';
  // ---- (warrior-redesign-284) the four WRAP strake rows and their station ties are gone: the corrugated band and
  // the slat cage above replace them. ----
  const fv510PhotoBuildHullStage2 = (): void => {
    // ---- bow furniture (photo-parity r2 gap #5/#8: the owner's exercise
    // Warrior carries NO bow slat cage — cage deleted, §B7 photo governs;
    // the LOW bow now reads: convoy plate on the lower bow rake, guarded
    // light clusters seated low on the corner shelves, wing mirrors on
    // stalks INSIDE the ±1.515 strake anchor (the r2 width-breach class
    // stays dead: heads reach |x| 1.47 max) ----
    // convoy plate: pale square + dark frame lying ON the lower bow rake
    // 2026-10-19 (owner float sweep): the plate stood 16 mm proud of the rake; it is seated on it
    P.snapGroup('fv510-convoy-plate', () => {
      P.add('hullDark', box(0.34, 0.30, 0.018), 0, 0.79, 2.905, -0.688, 0, 0);
      P.add('hullDetail', box(0.30, 0.26, 0.020), 0, 0.79, 2.907, -0.688, 0, 0);
    }, { reachM: 0.04 });
    // wing mirrors: fender-shelf post -> cross arm -> angled head (contiguous;
    // heads ride at ~driver-plate height so they read against sky in 3/4
    // views like the photo — tops 1.99 stay far under the 2.80 height anchor)
    for (const s of [-1, 1]) {
      P.add('hullDark', box(0.024, 0.58, 0.024), s * 1.26, 1.62, 3.02);
      P.add('hullDark', box(0.026, 0.026, 0.30), s * 1.26, 1.90, 2.92, 0, 0, 0);
      P.add('hullDark', box(0.20, 0.024, 0.024), s * 1.335, 1.90, 3.02);
      P.add('hullDetail', box(0.17, 0.24, 0.022), s * 1.40, 1.83, 3.045, 0, s * 0.30, 0.06);
      P.add('hullDark', box(0.13, 0.19, 0.012), s * 1.40, 1.83, 3.057, 0, s * 0.30, 0.06);
    }
    // ---- driver station front-LEFT: flush hatch + periscope hood on the
    // plate break, twin scopes (real Warrior layout — print-confirmed) ----
    P.add('hullDetail', cylY(0.245, 0.245, 0.012, 16), -0.60, 1.938, 1.22);
    P.add('hull', cylY(0.215, 0.225, 0.045, 16), -0.60, 1.955, 1.22);
    P.add('hull', box(0.42, 0.075, 0.20), -0.60, 1.955, 1.56);
    P.add('hullDark', box(0.34, 0.032, 0.02), -0.60, 1.968, 1.665);
    periscope(P, 'hullDetail', -0.74, 1.985, 1.50);
    periscope(P, 'hullDetail', -0.47, 1.985, 1.50);
    // ---- powerpack bay front-RIGHT: recessed intake louvre bank in a raised
    // frame + outboard radiator strip + filler caps (§B3 grammar: blades in a
    // frame, not a floating shelf) ----
    P.add('hull', box(1.16, 0.05, 1.26), 0.66, 1.943, 1.00);
    for (let k = 0; k < 6; k++) {
      const z = 0.50 + k * 0.20;
      P.add('hullDark', box(1.02, 0.018, 0.115), 0.66, 1.962, z);
      P.add('hullDetail', box(1.06, 0.022, 0.06), 0.66, 1.978, z + 0.032, 0.42, 0, 0);
    }
    // 2026-10-19 (owner float sweep): outboard of the louvre frame the strip and its slats stood 38 mm over the
    // deck edge; they are seated on it
    P.snapGroup('fv510-radiator-strip', () => {
      P.add('hullDark', box(0.13, 0.02, 0.98), 1.355, 1.958, 0.98);
      for (let k = 0; k < 4; k++) P.add('hullDetail', box(0.15, 0.024, 0.05), 1.355, 1.968, 0.62 + k * 0.24);
    }, { reachM: 0.06 });
    P.add('hullDetail', cylY(0.055, 0.055, 0.022, 10), 0.28, 1.945, 1.78);
    P.add('hullDetail', cylY(0.055, 0.055, 0.022, 10), 1.08, 1.945, 1.78);
    // splash rail V across the glacis mid + glacis panel seams (surface lines)
    P.add('hullDetail', box(0.82, 0.025, 0.035), -0.38, 1.845, 1.74, 0, -0.22, 0);
    P.add('hullDetail', box(0.82, 0.025, 0.035), 0.38, 1.845, 1.74, 0, 0.22, 0);
    P.add('hullDark', box(0.012, 0.012, 1.30), 0, 1.52, 2.30, -0.503, 0, 0);
    for (const s of [-1, 1]) {
      P.add('hullDark', box(0.012, 0.012, 1.05), s * 0.62, 1.60, 2.16, -0.503, 0, 0);
    }
    // ---- exhaust cowl LEFT flank (Warrior signature): louvred box proud of
    // the wall, top flush-crests the roofline; dark outlet ribs ----
    P.add('hull', box(0.26, 0.32, 0.94), -1.375, 1.90, 0.80);
    P.add('hullDark', box(0.22, 0.016, 0.86), -1.375, 2.062, 0.80);
    for (let k = 0; k < 4; k++) P.add('hullDark', box(0.02, 0.20, 0.15), -1.508, 1.90, 0.48 + k * 0.22);
    P.add('hullDetail', box(0.015, 0.26, 0.90), -1.502, 1.88, 0.80);
    // ---- troop-bay roof: the big rectangular hatch + periscope domes + GPS
    // pot; rear-right hull whip ----
    P.add('hullDark', box(1.26, 0.014, 1.02), 0, 2.052, -1.62);
    P.add('hull', box(1.18, 0.032, 0.94), 0, 2.062, -1.62);
    P.add('hullDetail', box(0.09, 0.05, 0.16), -0.50, 2.06, -1.15);
    P.add('hullDetail', box(0.09, 0.05, 0.16), 0.50, 2.06, -1.15);
    // 2026-10-21 (the turret's lower seat): the troop-bay periscope domes stand 25 mm lower; the turret's rear corners
    // sweep over them
    for (const s of [-1, 1]) P.add('hullDetail', cylY(0.07, 0.09, 0.035, 10), s * 1.05, 2.0675, -1.02);
    P.add('hullDetail', cylY(0.05, 0.06, 0.10, 8), 1.12, 2.10, -2.55);
    // ---- rear: power door (panel face at -3.17 = the length razor), vision
    // block, hinge stacks, corner bins with lid seams + latches, lower slat
    // rows on the stern rake, tow eyes, light clusters ----
    P.add('hull', box(0.86, 0.96, 0.028), -0.03, 1.32, -2.860);
    // Rear marker/camera shoe at the published hull datum.  It is carried by
    // a short transom bracket; the former high isolated rectangle preserved
    // length in masks but visibly floated above the vehicle in yaw evidence.
    P.add('hullDetail', box(0.05, 0.05, 0.28), 0.12, 1.72, -3.025);
  };
  fv510PhotoBuildHullStage2();
  yield 'fv510PhotoBuildHullStage2';
  const fv510PhotoBuildHullStage3 = (): void => {
    P.add('hullDark', box(0.20, 0.08, 0.012), 0.12, 1.72, -3.164);
    P.add('hullDark', box(0.05, 0.16, 0.014), -0.50, 1.30, -2.891);
    // 2026-10-19 (owner float sweep): the upper hinge block stood 16 mm off the raked rear plate; both run 20 mm deeper
    // forward into it (rear faces kept)
    for (const hy of [1.05, 1.68]) P.add('hullDetail', box(0.07, 0.12, 0.07), 0.60, hy, -2.88);
    for (const s of [-1, 1]) {
      // photo-parity r2 gap #6: BIG loaded rear corner bins — lid seam,
      // latches, cinch straps (a loaded vehicle, not parade-clean)
      P.add('hull', box(0.42, 0.46, 0.10), s * 1.10, 1.72, -2.89);
      P.add('hullDark', box(0.43, 0.014, 0.11), s * 1.10, 1.885, -2.89);
      P.add('hullDetail', box(0.06, 0.10, 0.02), s * 1.02, 1.66, -2.94);
      P.add('hullDark', box(0.05, 0.47, 0.115), s * (1.10 - 0.12), 1.725, -2.89);
      P.add('hullDark', box(0.05, 0.47, 0.115), s * (1.10 + 0.12), 1.725, -2.89);
      P.add('hullDetail', box(0.07, 0.12, 0.025), s * 1.10, 1.58, -2.92);
    }
    // door stencil plate + extra hinge blocks (rear face busy-ness)
    P.add('hullDetail', box(0.26, 0.16, 0.012), -0.30, 1.52, -2.892);
    P.add('hullDetail', box(0.07, 0.10, 0.05), 0.60, 1.38, -2.89);
    for (let k = 0; k < 3; k++) {
      P.add('hullDetail', box(1.72, 0.045, 0.05), 0, 0.55 + k * 0.13, -2.60 - k * 0.11);
    }
    P.add('hullDetail', box(0.05, 0.05, 0.34), -0.72, 0.66, -2.75, 0.50, 0, 0);
    P.add('hullDetail', box(0.05, 0.05, 0.34), 0.72, 0.66, -2.75, 0.50, 0, 0);
    liftEye(P, 'hullDetail', -0.58, 0.78, -2.82, 2.8);
    liftEye(P, 'hullDetail', 0.58, 0.78, -2.82, -2.8);
    // bow tow shackles on the lower plate
    for (const s of [-1, 1]) {
      // 2026-10-19 (owner float sweep): the shackle block stood 44 mm off the lower plate; it is seated on it
      P.snapGroup('fv510-bow-shackle', () => {
        P.add('hullDetail', box(0.12, 0.10, 0.14), s * 0.55, 0.80, 2.86);
        P.add('hullDark', torus(0.055, 0.016, 10), s * 0.55, 0.78, 2.945, Math.PI / 2, 0, 0);
      }, { reachM: 0.06 });
    }
    // mud flaps at the fender shelf tips
    for (const s of [-1, 1]) {
      P.hangMudguard('fv510-front-flap', 'hullRubber', box(0.36, 0.27, 0.028), s * 1.155, 1.145, 3.148, -0.05, 0, 0);
      P.add('hullRubber', box(0.36, 0.25, 0.028), s * 1.155, 1.10, -2.78, 0.05, 0, 0);
    }
    // ---- KIT fittings (§I census): headlight clusters in guards, rear
    // lights, tow cable, jerry cans, left-flank CES basket, hull whip ----
    for (const s of [-1, 1]) {
      // photo-parity r2 gap #5: lights sit LOW on the bow corners in a
      // chunky wrap-over brush-guard frame (not bare pods on the shelf top)
      P.add('hullDetail', box(0.30, 0.045, 0.16), s * 1.14, 1.36, 3.02);
      const hl = FITTINGS.lightCluster({ nightKind: 'headlight', mats: P.mats, pods: 2, spacing: 0.15, r: 0.05, rake: -0.55, seed: 3 + s });
      hl.position.set(s * 1.14, 1.425, 3.03);
      P.hullG.add(hl);
      P.add('hullDark', box(0.022, 0.115, 0.17), s * 1.14 - 0.155, 1.44, 3.03);
      P.add('hullDark', box(0.022, 0.115, 0.17), s * 1.14 + 0.155, 1.44, 3.03);
      P.add('hullDark', box(0.335, 0.022, 0.17), s * 1.14, 1.505, 3.03);
      const rl = FITTINGS.lightCluster({ mats: P.mats, pods: 2, spacing: 0.12, r: 0.04, rake: 0, lens: 'dark', seed: 5 + s, rotation: [0, Math.PI, 0] });
      rl.position.set(s * 1.22, 1.10, -2.89);
      rl.scale.setScalar(0.65);
      P.hullG.add(rl);
    }
  };
  fv510PhotoBuildHullStage3();
  yield 'fv510PhotoBuildHullStage3';
  // tow cable (warrior-redesign-284): stowed on the right armour band's top land against the hull wall, between
  // the band's two forward straps (z 2.10 and 0.55), 0.11 m under the roof edge: laid on the deck it stood in the
  // RARDEN's sweep at full depression.
  const tc = FITTINGS.towCable({
    mats: P.mats, seed: 9,
    pts: [[1.372, 1.936, 1.98], [1.380, 1.934, 1.58], [1.372, 1.936, 1.18], [1.380, 1.934, 0.72]],
  });
  const fv510PhotoBuildAssemblyStage1 = (): void => {
    P.hullG.add(tc);
  };
  fv510PhotoBuildAssemblyStage1();
  yield 'fv510PhotoBuildAssemblyStage1';
  // Keep the troop-roof and rear flanks mechanically clean. Earlier rounds
  // filled this entire zone with exercise-day jerry cans, bergens and two
  // opaque CES baskets. That optional load visually merged with the WRAP
  // armour and made the authored Warrior read as a much taller, solid-sided
  // conversion. The reference vehicle's defining silhouette is the hull,
  // open rib course and rear door; small field loads belong in a cosmetic
  // preset, not in the base playable geometry.
  // (warrior-redesign-284) no hull whip: the period vehicle's two antennas stand on the turret rear (below).
  const stl = FITTINGS.spareTrackLinks({ mats: P.mats, seed: 6, rotation: [0.539, 0, 0] });
  // Authored before the final 0.765 vertical / 1.10 presentation scaling;
  // this pre-transform seat becomes a 41 mm carrier embed on the glacis.
  const fv510PhotoBuildAssemblyStage3 = (): void => {
    stl.position.set(-0.52, 2.058, 2.319);
    P.hullG.add(stl);
  };
  fv510PhotoBuildAssemblyStage3();
  yield 'fv510PhotoBuildAssemblyStage3';
  // Snapshot authored fitting groups before the native running gear is
  // appended. They receive the same section correction as the bucket-built
  // armor, while the animated wheel/link course keeps its measured diameter
  // and ground contact.
  const upperHullFittings = [...P.hullG.children];
  // ---- running gear: 6 roadwheels, FRONT drive sprocket, raised rear
  // idler — §B6 trapezoid by construction; band inboard so the committed
  // skirt/strake plane clears the dilated shoe surface (§B4) ----
  const fv510PhotoBuildRunningGearStage1 = (): void => {
    // owner 2026-09-22 ("fv510 warrior, warrior milan … wheels too big that go top from bottom but
    // overlap each other when road wheels should be used"): r 0.42 on the 0.76 pitch overlapped by
    // 8 cm and the 0.37/0.35 end drums sat 21 cm inside the outer road wheels. The Warrior rides
    // six ~620 mm wheels (the warrior_tes_h source measures r 0.2991; 2R/pitch 0.82, a 14 cm gap)
    // under a return run carried by three return rollers, as the measured X course records — the
    // wheels no longer span the belt from the loaded run to the upper run.
    buildRunningGear(P, {
      style: 'rubber', wheelR: 0.31, wheelW: 0.30, wheelY: 0.37, xc: 1.16,
      // One six-station smart course, spread evenly between full-size end
      // drums.  The previous 0.25/0.28 m terminals were tucked beside the
      // first/last road wheels, so the links read as a flat under-hull belt
      // with neither an approach nor a departure wrap.  These stations retain
      // every road wheel and every protected skirt above them while restoring
      // the Warrior's long, visibly trapezoidal course.
      wheelZs: [1.92, 1.16, 0.40, -0.40, -1.16, -1.92],
      sprocket: { z: 2.50, y: 0.64, r: 0.30 },
      idler: { z: -2.50, y: 0.62, r: 0.28 },
      rollers: [{ z: -1.45, y: 0.90, r: 0.10 }, { z: 0, y: 0.85, r: 0.15 }, { z: 1.45, y: 0.90, r: 0.10 }],
      trackW: 0.46, trackTh: 0.055, shoeRadialScale: 0.72,
      topY: 1.06, botY: 0.055, deadSag: 0.055,
      contactZF: 2.12, contactZR: -2.12,
      coveredTop: true, arms: false, paintedEnds: true,
      // warm-olive pads + ambient floor (merkava r12 gear-tone law; the
      // default near-black band read ambient-dead behind the skirts)
      padHex: 0x333429, chainHex: 0x2b2c24, gearFloor: true,
    });
    // side numbers (warrior-redesign-284) on the armour band's top land (outer face ±1.50, 1.346..1.461 after the
    // section correction; decal seats are not bucket-scaled), between the straps at z 0.55 and -0.95
    P.decal('hull', 'number', num, 0.24, [1.502, 1.403, -0.20], Math.PI / 2);
    P.decal('hull', 'number', num, 0.24, [-1.502, 1.403, -0.20], -Math.PI / 2);

    // ================= TURRET: two-man welded steel box, forward of center.
    // uk round 2026-08-07 ("look more like its actual tank"): the community
    // FV510 Warrior model (local vertex probe — the id stays UNREGISTERED,
    // FALSE-0 law) reads its above-deck mass centered x ≈ -0.10 with the
    // turret band at z +0.3..+0.9 — ring re-seated -0.20 -> -0.10 (the r2
    // owner-photo LEFT-of-center read stands, milder), z +0.55 confirmed.
    // Raked face plate with symmetric cheek returns (§B1.1); everything
    // below lives in turret buckets (§B5 — it all yaws) =========
    P.turretG.position.set(0.125, 2.02, 0.55);
    P.gunG.position.set(0.05, 0.285, 0.55);
    // ring race + hull splash collar
    // 2026-10-21 (the turret's lower seat, below): the race sits 5 mm shallower. The turret buckets move 0.25 m aft of
    // the yaw axis (offsetBuckets below), so the race swings out to 1.13 m (vehicle scale) as the turret turns, over
    // the deck's side edge: it clears it by 8 mm.
    P.add('turret', cylY(0.74, 0.78, 0.155, 20), 0, -0.0575, 0);
    P.add('hull', cylY(0.80, 0.82, 0.055, 20), 0.125, 1.958, 0.55);
    // Main welded crew cell, raked face and tapered rear shoulder. These coarse
    // authored sections deliberately remain independent of the oracle mesh.
    P.add('turret', slab(
      [-0.78, -0.14, 0.42], [0.78, -0.14, 0.42], [0.88, -0.14, -0.10], [-0.88, -0.14, -0.10],
      [-0.74, 0.42, 0.38], [0.74, 0.42, 0.38], [0.84, 0.50, -0.10], [-0.84, 0.50, -0.10]));
    P.add('turret', slab(
      [-0.88, -0.14, -0.10], [0.88, -0.14, -0.10], [0.78, -0.14, -0.62], [-0.78, -0.14, -0.62],
      [-0.84, 0.50, -0.10], [0.84, 0.50, -0.10], [0.74, 0.56, -0.60], [-0.74, 0.56, -0.60]));
    P.add('turret', slab(
      [-0.66, -0.06, 0.78], [0.66, -0.06, 0.78], [0.78, -0.14, 0.44], [-0.78, -0.14, 0.44],
      [-0.52, 0.30, 0.52], [0.52, 0.30, 0.52], [0.74, 0.42, 0.36], [-0.74, 0.42, 0.36]));
    P.add('turret', slab(
      [-0.80, 0.44, 0.37], [0.80, 0.44, 0.37], [0.75, 0.44, -0.61], [-0.75, 0.44, -0.61],
      [-0.76, 0.462, 0.33], [0.76, 0.462, 0.33], [0.71, 0.462, -0.57], [-0.71, 0.462, -0.57]));
    P.add('turret', slab(
      [-0.82, -0.14, -0.60], [0.82, -0.14, -0.60], [0.72, -0.10, -1.42], [-0.72, -0.10, -1.42],
      [-0.81, 0.55, -0.60], [0.81, 0.55, -0.60], [0.71, 0.36, -1.40], [-0.71, 0.36, -1.40]));
    P.add('turret', slab(
      [-0.76, 0.34, -0.62], [0.76, 0.34, -0.62], [0.61, 0.30, -1.36], [-0.61, 0.30, -1.36],
      [-0.75, 0.62, -0.62], [0.75, 0.62, -0.62], [0.60, 0.54, -1.36], [-0.60, 0.54, -1.36]));
    // ---- gun mount: dark vertical slot recess ON the raked face, cast
    // collar — §B3.1: cylinders and cast shapes only, no prisms on the run.
    // 227 gun-gaps r4: the slot, its cheeks, lintel and lower cradle block (and
    // the coax port beside them, below) are centred on the RARDEN (gunG x 0.05).
    // The 2026-08-12 restore moved the gun 0.15 m right of the -0.10 slot it had
    // shared, so the gun's root sleeve ran into the right cheek casting instead
    // of entering the slot between them.
    const slotX = P.gunG.position.x;
    // (warrior-redesign-284) the slot plate stands flush with the lintel (65 mm, was 25): the lintel's 40 mm overhang
    // between the cheeks was a 72 cm2 roof pocket once the narrower hull wall left it outside the turret's swept clearance
    P.add('turretDark', box(0.40, 0.34, 0.065), slotX, 0.30, 0.505, -0.651, 0, 0);
    // uk round 2026-08-07 (owner identity list): the RARDEN's DISTINCTIVE
    // MANTLET CHEEKS — the paired angular castings flanking the mount slot
    // on the real Warrior face, riding ON the raked plane (§B1.1: detail on
    // the plane, never replacing it) + the lintel over the slot.
    P.add('turret', box(0.15, 0.30, 0.075), slotX - 0.235, 0.295, 0.515, -0.651, 0, 0); // left cheek casting
    P.add('turret', box(0.15, 0.30, 0.075), slotX + 0.235, 0.295, 0.515, -0.651, 0, 0); // right cheek casting
    P.add('turret', box(0.44, 0.09, 0.065), slotX, 0.475, 0.425, -0.651, 0, 0);  // mantlet lintel
    P.add('turretDark', box(0.13, 0.02, 0.078), slotX - 0.235, 0.30, 0.517, -0.651, 0, 0); // cheek bolt seams
    P.add('turretDark', box(0.13, 0.02, 0.078), slotX + 0.235, 0.30, 0.517, -0.651, 0, 0);
    P.add('turret', box(0.44, 0.22, 0.65), slotX, 0.10, 0.75, -0.18, 0, 0);
    // ---- twin sight heads: BGTI hood (the 2.795 height anchor) + commander
    // day sight; hooded visors + glass slits (§B3 tells) ----
    P.add('turret', box(0.44, 0.36, 0.18), -0.26, 0.64, -1.40);
    P.add('turretDark', box(0.38, 0.10, 0.024), -0.26, 0.72, -1.304);
    P.add('turretGlass', box(0.30, 0.05, 0.012), -0.26, 0.685, -1.298);
    P.add('turretDark', box(0.02, 0.10, 0.02), -0.44, 0.72, -1.34, 0, 0, 0.3);
    // RAVEN commander acquisition head: keep the original station, but give
    // it the readable protected day/thermal + laser channels visible on the
    // service vehicle instead of a single tiny slit.  The broad tapered pot
    // overlaps the cupola roof; every optic face remains turret-owned.
    P.add('turret', cylY(0.13, 0.155, 0.16, 12), 0.30, 0.54, -0.345);
    P.add('turret', box(0.28, 0.15, 0.20), 0.30, 0.675, -0.345);
    P.add('turretDark', box(0.24, 0.075, 0.022), 0.30, 0.690, -0.238);
    P.add('turretGlass', box(0.075, 0.040, 0.012), 0.245, 0.682, -0.225);
    P.add('turretGlass', box(0.075, 0.040, 0.012), 0.355, 0.682, -0.225);
    P.add('turretDetail', box(0.32, 0.025, 0.22), 0.30, 0.758, -0.345);
    // Protected IR searchlight beside the RARDEN root.  A broad cheek shoe,
    // two guard returns and the rear housing keep the lens mechanically
    // seated; the cylinder points forward along the gun axis.
    P.add('turretDetail', box(0.26, 0.035, 0.18), -0.52, 0.42, 0.34, -0.24, 0, 0);
    P.add('turretDark', cylZ(0.075, 0.13, 16, 0.083), -0.52, 0.45, 0.455, -0.12, 0, 0);
  };
  fv510PhotoBuildRunningGearStage1();
  yield 'fv510PhotoBuildRunningGearStage1';
  const fv510PhotoBuildTurretStage1 = (): void => {
    P.add('turretGlass', markVehicleNightLens(cylZ(0.052, 0.012, 16), 'headlight', { searchlight: true }), -0.52, 0.46, 0.528, -0.12, 0, 0);
    P.add('turretDetail', box(0.20, 0.020, 0.16), -0.52, 0.545, 0.455, -0.12, 0, 0);
    P.add('turretDetail', box(0.020, 0.18, 0.16), -0.63, 0.455, 0.455, -0.12, 0, 0);
    P.add('turretDetail', box(0.020, 0.18, 0.16), -0.41, 0.455, 0.455, -0.12, 0, 0);
    // hatches: gunner left, commander right (+ periscope ring + grab rails)
    P.add('turret', cylY(0.20, 0.22, 0.035, 16), -0.30, 0.478, -0.22);
    P.add('turret', cylY(0.185, 0.185, 0.026, 16), -0.30, 0.508, -0.22);
    P.add('turret', cylY(0.22, 0.24, 0.04, 16), 0.32, 0.480, -0.26);
    P.add('turret', cylY(0.205, 0.205, 0.028, 16), 0.32, 0.512, -0.26);
    P.add('turretDark', box(0.26, 0.016, 0.03), 0.32, 0.532, -0.26);
    periscope(P, 'turretDetail', 0.12, 0.468, -0.06);
    periscope(P, 'turretDetail', 0.52, 0.468, -0.10);
    periscope(P, 'turretDetail', -0.55, 0.468, -0.06);
    // ---- L8 smoke dischargers (photo-parity r2 gap #2: PROMINENT banks on
    // both front corners — TWO chunky 4-tube clusters per corner, angled
    // outward, on real bracket plates tied to the cheek returns) ----
    for (const s of [-1, 1]) {
      P.add('turretDetail', box(0.06, 0.13, 0.34), s * 0.74, 0.17, 0.40, 0, s * 0.42, 0);
      P.add('turretDark', box(0.30, 0.05, 0.06), s * 0.72, 0.115, 0.47, 0, s * 0.42, 0);
      const sbIn = FITTINGS.smokeBank({
        mats: P.mats, count: 4, r: 0.046, len: 0.30, spacing: 0.102,
        splay: s * 0.92, pitch: -0.42, seed: s > 0 ? 7 : 8, rotation: [0, s * 0.42, 0],
      });
      sbIn.position.set(s * 0.48, 0.30, 0.56);
      P.turretG.add(sbIn);
      const sbOut = FITTINGS.smokeBank({
        mats: P.mats, count: 4, r: 0.046, len: 0.30, spacing: 0.102,
        splay: s * 1.22, pitch: -0.42, seed: s > 0 ? 17 : 18, rotation: [0, s * 0.42, 0],
      });
      sbOut.position.set(s * 0.58, 0.26, 0.44);
      P.turretG.add(sbOut);
    }
    // ---- bustle stowage basket wrapping the rear (rails + mesh + rolls) ----
    P.add('turretDetail', box(0.96, 0.035, 0.035), 0, 0.32, -1.75);
    P.add('turretDetail', box(0.96, 0.035, 0.035), 0, 0.06, -1.75);
    for (const s of [-1, 1]) {
      // Root rails begin at the bustle shoulder and converge toward the narrow
      // aft cross-member.  This preserves the open basket and its real load
      // path without projecting the old full-width rectangular cage in plan.
      P.add('turretDetail', box(0.035, 0.035, 1.18), s * 0.59, 0.32, -1.17, 0, s * 0.17, 0);
      P.add('turretDetail', box(0.035, 0.035, 1.18), s * 0.59, 0.06, -1.17, 0, s * 0.17, 0);
      P.add('turretDetail', box(0.03, 0.30, 0.03), s * 0.47, 0.19, -1.74);
    }
    for (let k = 0; k < 4; k++) P.add('turretDetail', box(0.028, 0.30, 0.028), -0.36 + k * 0.24, 0.19, -1.75);
    // The rear basket stays genuinely open: rails, uprights and returns carry
    // the load path, without an opaque floor sheet or permanent tarp bundle.
    // Shallow side baskets remain as the vehicle-specific wall structure.
    for (const s of [-1, 1]) {
      P.add('turretDetail', box(0.03, 0.03, 0.52), s * 0.84, 0.30, -0.26);
      P.add('turretDetail', box(0.03, 0.03, 0.52), s * 0.84, 0.10, -0.26);
      P.add('turretDark', box(0.016, 0.18, 0.50), s * 0.825, 0.20, -0.26);
      P.add('turretDetail', box(0.03, 0.20, 0.03), s * 0.83, 0.20, -0.04);
      P.add('turretDetail', box(0.03, 0.20, 0.03), s * 0.83, 0.20, -0.48);
    }
  };
  fv510PhotoBuildTurretStage1();
  yield 'fv510PhotoBuildTurretStage1';
  // ---- whip antennas: (warrior-redesign-284) two, on pots at the turret's rear corners, as photographed; the
  // forward pair and the hull whip are gone ----
  const waRear = FITTINGS.antennaWhip({ mats: P.mats, h: 0.65, r: 0.009, rake: 0.02, seed: 12 });
  const fv510PhotoBuildAssemblyStage6 = (): void => {
    waRear.position.set(-0.51, 0.462, -1.737);   // 2026-10-19 (owner float sweep): its pot stood 85 mm outboard of the narrowing bustle
    P.turretG.add(waRear);
  };
  fv510PhotoBuildAssemblyStage6();
  yield 'fv510PhotoBuildAssemblyStage6';
  const waShoulder = FITTINGS.antennaWhip({ mats: P.mats, h: 0.65, r: 0.009, rake: -0.02, seed: 13 });
  const fv510PhotoBuildAssemblyStage7 = (): void => {
    waShoulder.position.set(0.56, 0.462, -1.166);
    P.turretG.add(waShoulder);
  };
  fv510PhotoBuildAssemblyStage7();
  yield 'fv510PhotoBuildAssemblyStage7';
  // VH.14 (coordinator ruling 2026-10-14): the Warrior carries its 30 mm RARDEN and a coaxial L94A1 chain gun and no
  // roof machine gun (roofWeaponPolicy.ts), so the commander's pintle GPMG of the old decoration minimum is gone.
  const fv510PhotoBuildMarkingsStage1 = (): void => {
    liftEye(P, 'turretDetail', -0.72, 0.44, 0.30, 0.5);
    liftEye(P, 'turretDetail', 0.72, 0.44, 0.30, -0.5);
    P.decal('turret', 'number', num, 0.22, [0.82, 0.24, -0.10], Math.PI / 2);
    P.decal('turret', 'number', num, 0.22, [-0.82, 0.24, -0.10], -Math.PI / 2);

    // ================= 30mm L21A1 RARDEN (§B3.1: the gun run is cylinders
    // only — cast root sleeve, stepped bare tube, PERFORATED flash hider with
    // dark ring vents, slotted tip; NO evacuator, NO thermal sleeve; the
    // muzzle never clears the +3.17 nose, so overhang masks stay empty) =====
    // (warrior-redesign-284, Kevin 12-14: "make actual gun assemblies", then "make the other warrior gun assemblies much
    // better too just like the tesh") the mounted gun ahead of the slot, built as the TES(H)'s (fv510MilanX.ts rardenGun)
    // at this gun's scale: a bolted shield plate, the cradle housing with its lid, hinge and lifting eyes, trunnion bosses
    // and caps, a bolted front bearing with its seal ring, then the recoiling sleeve with two bands and a taper collar down
    // to the tube; the coaxial chain gun rides the mantlet on its left (receiver, bracket, jacket, barrel, flash hider,
    // ejection chute) and elevates with the gun. Everything stays above the turret's lower cradle block (top 6 cm under
    // the bore), and the shield plate stands 0.13 m ahead of the trunnion, so it clears the raked face and its cheek
    // castings at full depression and elevation. (It replaces the single 0.30 m cast collar and the face's coax stub.)
    {
      const casting = (hw: number, lo: number, hi: number, c: number): [number, number][] => [
        [-hw + c, lo], [hw - c, lo], [hw, lo + c], [hw, hi - c], [hw - c, hi], [-hw + c, hi], [-hw, hi - c], [-hw, lo + c]];
      const mount = (g: THREE.BufferGeometry, x: number, y: number, z: number): void => P.addGunExtra(KIT.xform(g, x, y, z));
      const bolt = (x: number, y: number, z: number): void => mount(cylZ(0.011, 0.012, 6), x, y, z);
      // shield plate, a bolt ring round its edge
      P.addGunExtra(sectionSolid([
        { z: -0.13, ring: casting(0.20, -0.06, 0.20, 0.04) }, { z: -0.09, ring: casting(0.20, -0.06, 0.20, 0.04) }]));
      for (const x of [-0.165, -0.055, 0.055, 0.165]) bolt(x, 0.175, -0.084);
      for (const x of [-0.165, 0.165]) for (const y of [-0.035, 0.07]) bolt(x, y, -0.084);
      // cradle housing, its top raked down to the nose; lid, hinge, lifting eyes
      P.addGunExtra(sectionSolid([
        { z: -0.09, ring: casting(0.15, -0.06, 0.15, 0.035) },
        { z: 0.10, ring: casting(0.15, -0.06, 0.15, 0.035) },
        { z: 0.14, ring: casting(0.13, -0.05, 0.11, 0.03) },
      ]));
      mount(box(0.21, 0.018, 0.15), 0, 0.159, 0.0);
      P.add('gunMountDark', box(0.21, 0.010, 0.018), 0, 0.163, -0.075);
      for (const x of [-0.075, 0.075]) mount(box(0.018, 0.035, 0.04), x, 0.185, 0.035);
      // trunnion bosses and caps
      for (const s of [-1, 1]) {
        mount(cylX(0.055, 0.05, 14), s * 0.175, 0.03, 0);
        mount(cylX(0.04, 0.016, 14), s * 0.208, 0.03, 0);
        P.add('gunMountDark', cylX(0.017, 0.005, 10), s * 0.217, 0.03, 0);
        for (const [dy, dz] of [[0.026, 0], [-0.026, 0], [0, 0.026], [0, -0.026]]) mount(cylX(0.007, 0.007, 6), s * 0.217, 0.03 + dy, dz);
      }
      // front bearing, bolted, with its seal ring round the sleeve
      P.addGunExtra(sectionSolid([
        { z: 0.14, ring: casting(0.10, -0.08, 0.10, 0.025) }, { z: 0.22, ring: casting(0.10, -0.08, 0.10, 0.025) }]));
      for (const x of [-0.07, 0.07]) for (const y of [-0.055, 0.07]) bolt(x, y, 0.226);
      P.add('gunMountDark', cylZ(0.074, 0.012, 14), 0, 0, 0.227);
      // coaxial chain gun on the mantlet's left
      mount(box(0.08, 0.10, 0.24), -0.215, 0.0, -0.01);
      mount(box(0.05, 0.05, 0.12), -0.165, 0.0, -0.01);
      P.add('gunMountDark', cylZ(0.020, 0.12, 10), -0.215, 0.0, 0.17);
      P.add('gunMountDark', cylZ(0.010, 0.26, 8), -0.215, 0.0, 0.36);
      P.add('gunMountDark', cylZ(0.015, 0.04, 8), -0.215, 0.0, 0.51);
      P.add('gunMountDark', box(0.025, 0.04, 0.05), -0.262, -0.01, -0.03);
      // the recoiling sleeve with two bands, and the taper collar down to the tube
      P.add('gun', cylZ(0.068, 0.20, 14), 0, 0, 0.32);
      for (const z of [0.27, 0.38]) P.add('gunDark', cylZ(0.071, 0.012, 14), 0, 0, z);
      P.add('gun', cylZ(0.048, 0.08, 14, 0.068), 0, 0, 0.46);
    }
    // 227 gun-gaps (owner 2026-10-17, "fix any of these" with the C2 gun gap): the turret buckets are offset 0.25 m
    // aft below (the measured turret station) while the gun group stays at z 0.55, so the raked face sits 0.27 m behind
    // the trunnion and the recoiling base ended 0.075 m behind it: from 12-14 of 24 directions the background showed
    // along the gun line between the RARDEN and the face (83-305 mm behind the pivot, 80-350 mm at -9 deg). The cradle
    // now continues aft as a 0.070 m sleeve (just over the 0.067 m recoiling base it receives) from 0.03 m behind the
    // trunnion into the face, keeping its rear behind the raked face at rest, +30 and -9 deg. r3 (critic): at full
    // depression the r2 sleeve's full-radius rear (0.49 m aft) broke 14 mm up through the seam groove between the roof
    // plate and the add-on block ahead of it. The full section now ends 0.36 m aft (the face's rake reaches 0.32 m at
    // -9 deg) and its last 0.09 m tapers to a 0.036 m rim 0.45 m aft, so at full depression the sleeve passes 18 mm
    // under that groove's floor.
    P.addGunExtra(cylZ(0.070, 0.33, 12), 0, 0, -0.195);
    P.addGunExtra(cylZ(0.070, 0.09, 12, 0.036), 0, 0, -0.405);
    buildGun(P, { len: 1.84, r: 0.030, sleeve: false, evac: null, collar: false, baseR: 0.058 });
    // Fleet visual standard (2026-09-12): the mouth sits ON the tip face at
    // 1.872 (the former seat at 1.84 was buried inside the dark hider nose
    // and hidden behind a solid dark cap, so the Warrior showed a black blob
    // instead of a gun hole; muzzle-bore-probe: rim occluded by gunDark).
    muzzleBore(P, { z: 1.872, r: 0.030 });                      // §B3.1 (shadow-named, 3fca39b)
    // RARDEN 30 mm: autocannon-scale disc (law: smaller disc)
    // These pieces are tube furniture and therefore belong to the recoil
    // bucket. The former gunMount ownership left a stationary solid cap in
    // front of the fleet bore furniture and blocked the visible gun hole.
    P.add('gun', cylZ(0.041, 0.60, 10, 0.046), 0, 0, 0.82);
    P.add('gun', cylZ(0.0335, 0.55, 10), 0, 0, 1.42);
    // perforated flash hider (photo-parity r2 gap #4: the vent read — four
    // deep dark rings, a steel nose and a slotted steel tip collar carrying
    // the bore; muzzle tip 3.152 < the +3.17 nose)
    P.add('gun', cylZ(0.048, 0.30, 12), 0, 0, 1.68);
    for (const zr of [1.575, 1.655, 1.735, 1.815]) P.add('gunDark', cylZ(0.0495, 0.018, 12), 0, 0, zr);
    P.add('gun', cylZ(0.037, 0.05, 12), 0, 0, 1.84);            // hider nose 1.815..1.865
    P.add('gunDark', cylZ(0.0375, 0.006, 12), 0, 0, 1.858);     // slot read behind the tip
    P.add('gun', cylZ(0.030, 0.012, 12), 0, 0, 1.866);          // tip collar 1.860..1.872 (bore face)
    // (warrior-redesign-284) the coaxial chain gun rides the mantlet now (above); its port stub on the face is gone
    // Match the measured 1.68 m Warrior roof without individually nudging a
    // hundred authored plates. This affine correction touches our primitives
    // only; no source vertices enter the runtime builder.
    // 2026-10-19 (owner float sweep): the hull glass rides the same correction (the driver's periscope glasses stood
    // 456 mm over their lowered housings)
    P.scaleBuckets(
      ['hull', 'hullDetail', 'hullDark', 'hullRubber', 'hullCloth', 'hullGlass'],
      1, upperHullScaleY, 1,
    );
    P.offsetBuckets(
      ['turret', 'turretDetail', 'turretDark', 'turretGlass', 'turretCloth'],
      0, 0, -0.25,
    );
    for (const fitting of upperHullFittings) {
      fitting.position.y *= upperHullScaleY;
      fitting.scale.y *= upperHullScaleY;
    }
    // The component oracle places the turret at y 1.61..2.83. Compress the
    // complete seated package as one articulation-owned assembly, including
    // its sights, basket, smoke banks and gun cradle.
    // 2026-10-21 (owner: "the fv510 warriors and its MILAN variant turret is kind of floating above the hull"): its flat
    // underside stood 60 mm over the deck all round the ring (vehicle scale, the 1.10 below included). It sits 52 mm
    // lower (1.74 -> 1.6927 here): 8 mm of running clearance over the deck and the deck's side edge, and over the
    // troop-bay periscope domes its rear corners sweep (lowered 25 mm for it).
    P.turretG.position.y = 1.6927;
    P.turretG.scale.y = 0.84;
    // Fleet visual standard (2026-09-12): the RARDEN rides inside that
    // squashed assembly, so counter-scale the elevating gun group (the
    // challenger.ts convention) and the tube, flash hider and mouth stay
    // round instead of reading as a 16 % flattened ellipse.
    P.gunG.scale.y = 1 / 0.84;
    P.topY = 0.79;
  };
  fv510PhotoBuildMarkingsStage1();
}
function fv510PhotoBuild(...args: Parameters<typeof fv510PhotoBuildSteps>): void {
  drainTankBuild(fv510PhotoBuildSteps(...args));
}

// FV510 Warrior MILAN — the Op Granby (1991) fit (warrior-redesign-284, Kevin 12-13: "redesign the ... old warrior
// ifvs"; 12-14, the layered side armour). The base Warrior's corrugated side band with the Gulf War kit: passive
// applique panels bolted to a frame under it (seven a side, plus one following the glacis line), the bolted front-deck
// package, slim turret
// cheek and side plates, and a MILAN firing post pintle-mounted on the right of the turret roof (Army Recognition: the
// MILAN conversion was developed for Desert Storm, "pintle mounted on the right side of the turret roof", spare rounds
// racked inside). The former build's lamp pods, IR lamp, deck pads, tool rods and roof sight head were a fictional
// conversion and are gone. The spec's added glacis, hull side, skirt, cheek and turret side armour stays drawn here.
// Coordinates below are in the base build's frame after its 0.765 upper-hull section correction (hull y) and its turret
// offset, before the 1.10 vehicle scale.
const FV_GRANBY_Y = 0.765;
function fv510MilanBuild(P: UKBuilderPort): void {
  fv510PhotoBuild(P, { granby: true });
  const num = P.spec.visual.number || 'M9';

  // ---- layered upper-glacis package.  Every closed tile overlaps the long
  // Warrior rake below it; the two rows step upward with that parent plane.
  for (const [x, y, z, w, d, pitch] of [
    [-0.62, 1.235, 2.71, 0.55, 0.42, -0.56],
    [0.00, 1.235, 2.71, 0.55, 0.42, -0.56],
    [0.62, 1.235, 2.71, 0.55, 0.42, -0.56],
    [-0.58, 1.430, 2.35, 0.62, 0.48, -0.46],
    [0.10, 1.430, 2.35, 0.62, 0.48, -0.46],
    [0.78, 1.430, 2.35, 0.56, 0.48, -0.46],
  ]) {
    P.add('hull', box(w, 0.085, d), x, y, z, pitch, 0, 0);
    P.add('hullDark', box(w * 0.88, 0.018, 0.026), x, y + 0.050, z - d * 0.34,
      pitch, 0, 0);
  }
  // Broad bow shoulders bridge the applique into the existing fenders while
  // remaining above the end-wheel sweeps and inside the original skirt face.
  for (const s of [-1, 1]) {
    P.add('hull', sslab(s,
      [0.88, 1.20, 2.83], [1.43, 1.20, 2.83], [1.45, 1.35, 2.30], [0.88, 1.35, 2.30],
      [0.88, 1.29, 2.78], [1.40, 1.29, 2.78], [1.42, 1.45, 2.30], [0.88, 1.45, 2.30]));
  }

  // ---- Granby side applique, the MILAN's second layer: under the base build's corrugated band (underside 1.10)
  // hangs a row of seven flat bolted panels a side on a frame, where the basic vehicle has its slat cage. Outer face
  // 1.505 under the band's 1.50 face, bolt heads and joint battens to the committed 1.515 width plane. They cover the
  // track's top run and return rollers down to 0.80 m; the road wheels' lower halves stay open. A dark joint between
  // neighbours, a lip along the foot.
  const sideTop = 1.11, sideBot = 0.80;
  const bolt = (s: number, y: number, z: number): void => P.add('hullDetail', cylX(0.015, 0.012, 6), s * 1.509, y, z);
  for (const s of [-1, 1]) {
    const z0 = 2.30, z1 = -2.86, n = 7, pitch = (z0 - z1) / n;
    for (let k = 0; k < n; k++) {
      const zc = z0 - pitch * (k + 0.5), len = pitch - 0.016, h = sideTop - sideBot, yc = (sideTop + sideBot) / 2;
      P.add('hull', box(0.035, h, len), s * 1.4875, yc, zc);
      P.add('hullDark', box(0.012, h - 0.01, 0.014), s * 1.478, yc, zc - pitch / 2);
      // a raised joint batten over each seam: the photographed kit reads as a row of framed panels
      P.add('hullDetail', box(0.010, h, 0.05), s * 1.510, yc, zc - pitch / 2);
      P.add('hullDetail', box(0.010, 0.04, len), s * 1.510, sideBot + 0.02, zc);
      for (let j = 0; j < 5; j++) {
        const zb = zc - len / 2 + 0.06 + j * (len - 0.12) / 4;
        bolt(s, sideTop - 0.04, zb);
        bolt(s, sideBot + 0.035, zb);
      }
      for (const ze of [zc - len / 2 + 0.035, zc + len / 2 - 0.035]) bolt(s, yc, ze);
    }
    P.add('hullDetail', box(0.010, sideTop - sideBot, 0.05), s * 1.510, (sideTop + sideBot) / 2, z0);
    // The front panel follows the glacis line down to the bow, its foot over the sprocket mudguards.
    const yAt = (z: number): number => lineAt(FV_DECK, z) * FV_GRANBY_Y - 0.02;
    const fz0 = 2.92, fz1 = 2.31, fBot = 1.04;
    P.add('hull', sslab(s,
      [1.47, fBot, fz0], [1.505, fBot, fz0], [1.505, fBot, fz1], [1.47, fBot, fz1],
      [1.47, yAt(fz0), fz0], [1.505, yAt(fz0), fz0], [1.505, yAt(fz1), fz1], [1.47, yAt(fz1), fz1]));
    for (let j = 0; j < 4; j++) bolt(s, fBot + 0.035, fz0 - 0.06 - j * (fz0 - fz1 - 0.12) / 3);
    for (const ze of [fz0 - 0.035, fz1 + 0.035]) bolt(s, (fBot + yAt(ze)) / 2, ze);
  }

  // ---- turret cheek/bustle applique.  The armor overlaps the welded crew
  // cell at both the front and side returns, so it remains a single supported
  // mass under yaw rather than a stand-off collection of boxes.
  for (const s of [-1, 1]) {
    P.add('turret', sslab(s,
      [0.35, 0.00, 0.50], [0.82, -0.02, 0.32], [0.88, 0.00, -0.02], [0.50, 0.00, 0.08],
      [0.32, 0.48, 0.46], [0.76, 0.48, 0.28], [0.83, 0.48, -0.04], [0.47, 0.48, 0.04]));
    P.add('turret', box(0.16, 0.42, 0.52), s * 0.82, 0.26, -0.45, 0, s * 0.12, 0);
    P.add('turret', box(0.19, 0.34, 0.62), s * 0.69, 0.25, -1.43, 0, s * 0.10, 0);
    P.add('turretDark', box(0.025, 0.045, 0.43), s * 0.91, 0.37, -0.45);
    P.add('turretDetail', box(0.22, 0.06, 0.14), s * 0.69, 0.46, -1.42);
  }
  P.add('turret', box(1.20, 0.34, 0.30), 0, 0.24, -1.58);
  P.add('turretDetail', box(1.08, 0.035, 0.34), 0, 0.43, -1.57);

  // ---- MILAN firing post: the plinth on the roof's right, a pintle, the post head, the sight unit beside the
  // canister (its window forward, its eyepiece aft for the commander) and the capped canister. The plinth is the
  // group's foot, so the seat (and the tube's drawn mouth, fleetLauncherMuzzles.ts) is the one the former cradle had.
  weaponAssembly(P, () => {
    // 2026-10-19 (owner float sweep): the launcher's roof shoe stood 29 mm over the roof; the assembly is seated on it
    P.snapGroup('fv510-milan-launcher', () => {
      P.addEquipment('turret', box(0.36, 0.16, 0.48), 0.56, 0.63, -0.08, 0, -0.06, 0);
      P.addEquipment('turretDetail', cylY(0.05, 0.06, 0.16, 12), 0.56, 0.78, -0.03);
      P.addEquipment('turret', box(0.20, 0.08, 0.28), 0.56, 0.84, -0.03);
      P.addEquipment('turret', box(0.15, 0.20, 0.32), 0.37, 0.90, -0.07);
      P.addEquipment('turretDark', box(0.11, 0.08, 0.012), 0.37, 0.93, 0.091);
      P.addEquipment('turretGlass', box(0.09, 0.06, 0.012), 0.37, 0.93, 0.096);
      P.addEquipment('turretDark', cylZ(0.035, 0.10, 10), 0.37, 0.92, -0.28);
      P.addEquipment('turretDark', cylZ(0.112, 1.12, 18, 0.124), 0.56, 0.92, 0.36, -0.04, 0, 0);
      P.addEquipment('turretDetail', cylZ(0.126, 0.17, 18), 0.56, 0.92, -0.13, -0.04, 0, 0);
      P.addEquipment('turretDark', cylZ(0.086, 0.025, 18), 0.56, 0.92, 0.927, -0.04, 0, 0);
    }, { reachM: 0.06 });
    // Two spare missile tubes remain tied to the bustle by broad saddles.
    for (const [x, y] of [[-0.33, 0.55], [0.02, 0.59]]) {
      P.addEquipment('turret', box(0.20, 0.08, 0.68), x, y - 0.08, -1.20);
      P.addEquipment('turretDark', cylZ(0.074, 0.72, 14, 0.082), x, y, -1.20);
      P.addEquipment('turretDetail', cylZ(0.083, 0.035, 14), x, y, -0.83);
    }
  });
  // VH.14 (coordinator ruling 2026-10-14): no roof machine gun on the real Warrior (roofWeaponPolicy.ts).
  // The removed roof stock (hatch slab, panoramic head, periscope hoods, radio box) keeps its volume reserved
  // (fieldChest.ts reserveDecorVolume), so the decor stands where it stood. Freed, the hatch's corner drew a lashed
  // case against the spare rounds' front caps, its coarse lashing inside their launcher keep-out (launcherDecorKeepOut).
  reserveDecorVolume(P.turretG, [-0.54, 0.42, -0.72], [-0.04, 0.66, -0.26]);
  reserveDecorVolume(P.turretG, [-0.69, 0.42, -0.24], [-0.41, 0.92, 0.04]);
  reserveDecorVolume(P.turretG, [-0.30, 0.42, -0.02], [0.18, 0.68, 0.15]);
  reserveDecorVolume(P.turretG, [0.39, 0.42, -0.94], [0.69, 0.75, -0.66]);

  P.decal('turret', 'number', num, 0.20, [0.92, 0.30, -0.48], Math.PI / 2);
  P.decal('turret', 'number', num, 0.20, [-0.92, 0.30, -0.48], -Math.PI / 2);
}

// ---------------------------------------------------------------------------
// Vickers MBT Mk.1 (the Vijayanta's parent) — photo-class redesign, lane vickers-mk1-274 (2026-11-21).
// Owner: "redesign the vickers mbt 1". The 2026-08 build chased a stylised print (a low curved casting with wide sloped
// flank bins and a nose cone); the photos govern now (gap table: docs/references/tanks/vickers_mk1.md, round 274).
// Welded rolled plate throughout: a two-tier slab turret with 45-degree cheeks and the Mk 1's FLAT mantlet, a hull whose
// sides read as one wall of lidded stowage bins on the track guards, box mudguard hoods over the idlers, a long glacis
// and a plain L7A1. Authored at the published dims (hull 7.92, width 3.17, roof 2.44, 2.71 over the roof gun); the
// owner's compact scale (0.95) is applied after the build. Frame: +Z forward, +X the vehicle's right (program canon).
const VICKERS_DECK_Y = 1.58;          // hull roof and engine deck
const VICKERS_GUARD_Y = 1.12;         // track-guard plate (the top track run and rollers show below it)
const VICKERS_BIN_TOP = 1.66;        // the bins stand a little proud of the deck (photo P1)
const VICKERS_GLACIS = { z0: 2.45, z1: 3.70, y1: 1.12 } as const;
const vickersGlacisY = (z: number): number =>
  VICKERS_DECK_Y - (z - VICKERS_GLACIS.z0) * ((VICKERS_DECK_Y - VICKERS_GLACIS.y1) / (VICKERS_GLACIS.z1 - VICKERS_GLACIS.z0));

/** A plate prism through two plan quads (x,z) at heights yb and yt, same corner order. */
function vickersPrism(
  P: UKGeometryPort, bucket: string, yb: number, yt: number,
  bot: readonly (readonly [number, number])[], top: readonly (readonly [number, number])[],
): void {
  P.add(bucket, slab(
    [bot[0][0], yb, bot[0][1]], [bot[1][0], yb, bot[1][1]], [bot[2][0], yb, bot[2][1]], [bot[3][0], yb, bot[3][1]],
    [top[0][0], yt, top[0][1]], [top[1][0], yt, top[1][1]], [top[2][0], yt, top[2][1]], [top[3][0], yt, top[3][1]]));
}

/** Box mudguard hood over one idler: flat top, quarter-round nose, deep outer apron (mudguard parts, not armour). */
function vickersFrontMudguard(P: UKBuilderPort, s: number): void {
  const xi = s * 1.11, xo = s * 1.585, xa = s * 1.552;
  const top = 1.46, th = 0.035, zTop0 = 2.40, zArc = 3.55, r = 0.45, yAxis = top - r, apronBot = 0.86;
  const label = 'vickers-mk1-front-hood';
  P.addMudguard(label, 'hull', slab(
    [xi, top - th, zTop0], [xo, top - th, zTop0], [xo, top - th, zArc], [xi, top - th, zArc],
    [xi, top, zTop0], [xo, top, zTop0], [xo, top, zArc], [xi, top, zArc]));
  const n = 6;
  const arc = (a: number, rr: number): [number, number] => [zArc + Math.sin(a) * rr, yAxis + Math.cos(a) * rr];
  for (let k = 0; k < n; k++) {
    const a0 = (k / n) * (Math.PI / 2), a1 = ((k + 1) / n) * (Math.PI / 2);
    const [zi0, yi0] = arc(a0, r - th), [zi1, yi1] = arc(a1, r - th), [zo0, yo0] = arc(a0, r), [zo1, yo1] = arc(a1, r);
    P.addMudguard(label, 'hull', slab(
      [xi, yi0, zi0], [xo, yi0, zi0], [xo, yi1, zi1], [xi, yi1, zi1],
      [xi, yo0, zo0], [xo, yo0, zo0], [xo, yo1, zo1], [xi, yo1, zo1]));
    // outer apron under this arc segment
    P.addMudguard(label, 'hull', slab(
      [xa, apronBot, zo0], [xo, apronBot, zo0], [xo, apronBot, zo1], [xa, apronBot, zo1],
      [xa, yo0, zo0], [xo, yo0, zo0], [xo, yo1, zo1], [xa, yo1, zo1]));
  }
  P.addMudguard(label, 'hull', box(Math.abs(xo - xa), top - th - apronBot, zArc - zTop0),
    (xo + xa) / 2, (top - th + apronBot) / 2, (zArc + zTop0) / 2);
  // rolled bead along the apron hem
  P.add('hullDetail', box(0.04, 0.03, zArc + r - 0.05 - zTop0), s * 1.575, apronBot + 0.012, (zArc + r - 0.05 + zTop0) / 2);
}

function addVickersMk1Hull(P: UKBuilderPort): void {
  const D = VICKERS_DECK_Y, G = VICKERS_GUARD_Y;
  // Stations measured off photo P1 (hull 7.92 = 875 px): hood tip 4.00, idler 3.23, six wheels at a 0.85 m pitch from
  // 1.87, raised sprocket -3.27, rear plate -3.88. The 2026-08 build was 0.65 m short and its gun 0.65 m long.
  const ZR = -3.88;
  // ---- structure: belly tub between the tracks, upper hull to the deck, glacis, nose and tail ----
  P.add('hull', box(1.76, 0.62, 6.65), 0, 0.79, -0.075);                      // belly tub z -3.40..3.25
  P.add('hull', box(1.84, D - 1.06, VICKERS_GLACIS.z0 - ZR), 0, (D + 1.06) / 2, (VICKERS_GLACIS.z0 + ZR) / 2);
  for (const s of [-1, 1]) {
    // side strips over the track's inner half; aft of -2.10 they lift clear of the run climbing to the high sprocket
    // at full wheel travel (tank-standard strict sweep)
    vickersPrism(P, 'hull', 1.08, D, [[s * 0.92, 2.45], [s * 1.11, 2.45], [s * 1.11, -2.10], [s * 0.92, -2.10]],
      [[s * 0.92, 2.45], [s * 1.11, 2.45], [s * 1.11, -2.10], [s * 0.92, -2.10]]);
    vickersPrism(P, 'hull', 1.40, D, [[s * 0.92, -2.10], [s * 1.11, -2.10], [s * 1.11, ZR], [s * 0.92, ZR]],
      [[s * 0.92, -2.10], [s * 1.11, -2.10], [s * 1.11, ZR], [s * 0.92, ZR]]);
  }
  // upper glacis: one long plate 1.58 -> 1.12 over z 2.45..3.70; the wings over the tracks are plate-thin so the
  // idler wrap (crown 1.19 at z 3.23) stays clear underneath
  const gz0 = VICKERS_GLACIS.z0, gz1 = VICKERS_GLACIS.z1, gy1 = VICKERS_GLACIS.y1;
  P.add('hull', slab(
    [-0.92, 1.06, gz0], [0.92, 1.06, gz0], [0.92, 1.06, gz1 - 0.06], [-0.92, 1.06, gz1 - 0.06],
    [-0.92, D, gz0], [0.92, D, gz0], [0.92, gy1, gz1], [-0.92, gy1, gz1]));
  for (const s of [-1, 1]) {
    const t = 0.075;
    P.add('hull', slab(
      [s * 0.92, D - t, gz0], [s * 1.11, D - t, gz0], [s * 1.11, gy1 - t, gz1], [s * 0.92, gy1 - t, gz1],
      [s * 0.92, D, gz0], [s * 1.11, D, gz0], [s * 1.11, gy1, gz1], [s * 0.92, gy1, gz1]));
  }
  // nose plate: steep lower plate from the glacis lip down to the belly
  P.add('hull', slab(
    [-0.90, 0.48, 2.95], [0.90, 0.48, 2.95], [0.90, 0.48, 3.25], [-0.90, 0.48, 3.25],
    [-0.90, 1.07, 2.95], [0.90, 1.07, 2.95], [0.90, 1.07, 3.66], [-0.90, 1.07, 3.66]));
  P.add('hull', box(1.80, 0.05, 0.10), 0, 1.09, 3.64);                        // glacis lip weld bead
  // tail: tall rear plate (the upper hull's face) and a lower plate raked under to the belly
  P.add('hull', slab(
    [-0.88, 0.48, -3.60], [0.88, 0.48, -3.60], [0.88, 0.48, -3.30], [-0.88, 0.48, -3.30],
    [-0.88, 1.08, ZR], [0.88, 1.08, ZR], [0.88, 1.08, -3.30], [-0.88, 1.08, -3.30]));
  P.add('hullDetail', box(2.24, 0.04, 0.05), 0, D - 0.02, ZR - 0.01);           // rear plate top edge
  // ---- track guards and the stowage-bin wall (photo P1/P5/P6: the sides read as one tall flat wall) ----
  for (const s of [-1, 1]) {
    const gx0 = s * 1.11, gx1 = s * 1.595;
    vickersPrism(P, 'hull', G - 0.03, G, [[gx0, 2.40], [gx1, 2.40], [gx1, -2.10], [gx0, -2.10]],
      [[gx0, 2.40], [gx1, 2.40], [gx1, -2.10], [gx0, -2.10]]);
    // rear guards rise from over the last road wheel to clear the high sprocket (photo P1's rising bin line), then run
    // level to the stern
    P.add('hull', slab(
      [gx0, G - 0.03, -2.10], [gx1, G - 0.03, -2.10], [gx1, 1.39, -2.80], [gx0, 1.39, -2.80],
      [gx0, G, -2.10], [gx1, G, -2.10], [gx1, 1.42, -2.80], [gx0, 1.42, -2.80]));
    vickersPrism(P, 'hull', 1.39, 1.42, [[gx0, -2.80], [gx1, -2.80], [gx1, -3.95], [gx0, -3.95]],
      [[gx0, -2.80], [gx1, -2.80], [gx1, -3.95], [gx0, -3.95]]);
    // skirt plate hung from the guard's outer edge down to the road wheels' tops, its hem rising over the sprocket:
    // with the bins it makes the photos' 0.8 m side wall (P1, P4) and hides the top run and return rollers
    vickersPrism(P, 'hull', 0.84, G, [[s * 1.565, 2.40], [s * 1.595, 2.40], [s * 1.595, -2.10], [s * 1.565, -2.10]],
      [[s * 1.565, 2.40], [s * 1.595, 2.40], [s * 1.595, -2.10], [s * 1.565, -2.10]]);
    P.add('hull', slab(
      [s * 1.565, 0.84, -2.10], [s * 1.595, 0.84, -2.10], [s * 1.595, 1.30, -2.95], [s * 1.565, 1.30, -2.95],
      [s * 1.565, G, -2.10], [s * 1.595, G, -2.10], [s * 1.595, 1.40, -2.95], [s * 1.565, 1.40, -2.95]));
    P.add('hullDetail', box(0.035, 0.03, 4.46), s * 1.582, 0.855, 0.15);
    // four lidded bins a side standing on the guard; the rearmost runs on over the rising guard (photo P1)
    for (const [za, zb] of [[2.40, 1.48], [1.42, 0.24], [0.18, -1.00], [-1.06, -2.08]] as const) {
      const len = za - zb, zc = (za + zb) / 2;
      P.add('hull', box(0.46, VICKERS_BIN_TOP - G, len), s * 1.345, (VICKERS_BIN_TOP + G) / 2, zc);
      P.add('hullDark', box(0.47, 0.012, len + 0.005), s * 1.345, VICKERS_BIN_TOP - 0.035, zc);   // lid seam
      P.add('hullDetail', box(0.47, 0.02, len - 0.04), s * 1.345, VICKERS_BIN_TOP + 0.01, zc);    // lid
      for (const f of [-0.3, 0.3]) {                                                              // hasps
        P.add('hullDetail', box(0.025, 0.09, 0.06), s * 1.581, VICKERS_BIN_TOP - 0.10, zc + f * len);
        P.add('hullDark', box(0.02, 0.025, 0.04), s * 1.592, VICKERS_BIN_TOP - 0.13, zc + f * len);
      }
      P.add('hullDetail', box(0.02, 0.02, len * 0.5), s * 1.584, VICKERS_BIN_TOP - 0.24, zc);     // stiffener
    }
    P.add('hull', slab(
      [s * 1.115, G, -2.10], [s * 1.575, G, -2.10], [s * 1.575, 1.42, -2.80], [s * 1.115, 1.42, -2.80],
      [s * 1.115, VICKERS_BIN_TOP, -2.10], [s * 1.575, VICKERS_BIN_TOP, -2.10],
      [s * 1.575, VICKERS_BIN_TOP, -3.12], [s * 1.115, VICKERS_BIN_TOP, -3.12]));
    P.add('hullDetail', box(0.47, 0.02, 0.98), s * 1.345, VICKERS_BIN_TOP + 0.01, -2.61);
    // rear corner boxes on the high guards: tail-light housing (and the exhaust stub on the left)
    P.add('hull', box(0.46, 0.20, 0.82), s * 1.345, 1.52, -3.54);
    P.add('hullDetail', box(0.47, 0.02, 0.76), s * 1.345, 1.63, -3.54);
    P.add('hullDetail', box(0.16, 0.10, 0.04), s * 1.20, 1.50, -3.945);
    P.add('hullGlass', box(0.07, 0.05, 0.012), s * 1.17, 1.505, -3.967);
    P.add('hullGlass', box(0.05, 0.05, 0.012), s * 1.25, 1.505, -3.967);
    vickersFrontMudguard(P, s);
    P.hangMudguard('vickers-mk1-rear-flap', 'hullRubber', box(0.44, 0.30, 0.02), s * 1.345, 1.24, -3.95);
  }
  // exhaust box on the right rear corner with its outlet facing aft (photo P4), and the rear deck's lip over the plate
  P.add('hull', box(0.46, 0.24, 0.56), -1.345, 1.74, -3.62);
  P.add('hullDetail', box(0.47, 0.02, 0.50), -1.345, 1.87, -3.62);
  P.add('hullDark', cylZ(0.10, 0.12, 14), -1.40, 1.74, -3.94);
  P.add('hullDetail', cylZ(0.115, 0.05, 14), -1.40, 1.74, -3.90);
  P.add('hull', box(2.20, 0.05, 0.18), 0, D - 0.025, ZR - 0.09);
  // ---- glacis furniture ----
  for (const s of [-1, 1]) {
    // headlights in their guards at the glacis' outer corners (photo P3/P4)
    const hz = 3.40, hy = vickersGlacisY(hz);
    P.add('hullDetail', box(0.20, 0.05, 0.18), s * 0.98, hy + 0.01, hz);
    headlight(P, s * 0.98, hy + 0.10, hz + 0.05, 0, 0.075);
    for (const dx of [-0.11, 0.11]) P.add('hullDetail', box(0.022, 0.20, 0.022), s * 0.98 + dx, hy + 0.10, hz + 0.13);
    P.add('hullDetail', box(0.24, 0.022, 0.022), s * 0.98, hy + 0.20, hz + 0.13);
    // tow shackles on the nose plate
    const ny = 0.90, nz = 3.25 + ((ny - 0.48) / (1.07 - 0.48)) * (3.66 - 3.25);
    P.add('hullDetail', box(0.16, 0.12, 0.08), s * 0.62, ny, nz + 0.02);
    P.add('hullDark', torus(0.06, 0.018, 10), s * 0.62, ny - 0.05, nz + 0.07, Math.PI / 2, 0, 0);
  }
  // splash board across the glacis root, and the stowage rail of photo P4
  const glacisPitch = Math.atan((D - gy1) / (gz1 - gz0));
  P.add('hullDetail', box(1.70, 0.07, 0.04), 0, vickersGlacisY(2.62) + 0.03, 2.62, -glacisPitch, 0, 0);
  for (const x of [-0.6, -0.2, 0.2, 0.6]) {
    P.add('hullDetail', box(0.03, 0.06, 0.32), x, vickersGlacisY(2.82) + 0.025, 2.82, glacisPitch, 0, 0);
  }
  P.add('hullDetail', box(1.30, 0.025, 0.025), 0, vickersGlacisY(2.98) + 0.055, 2.98);
  // ---- folded gun crutch (travel lock) lying on the glacis, hull equipment, not armour ----
  const lockZ = 3.24, lockY = vickersGlacisY(lockZ);
  for (const x of [-0.07, 0.07]) {
    P.addEquipment('hull', box(0.04, 0.05, 0.40), x, lockY + 0.015, lockZ, glacisPitch, 0, 0);
  }
  P.addEquipment('hull', box(0.22, 0.06, 0.11), 0, vickersGlacisY(lockZ + 0.15) + 0.03, lockZ + 0.15, glacisPitch, 0, 0);
  for (const x of [-0.08, 0.08]) {
    P.addEquipment('hull', box(0.045, 0.14, 0.055), x, vickersGlacisY(lockZ + 0.15) + 0.10, lockZ + 0.15, glacisPitch, 0, 0);
    P.add('hullDark', box(0.032, 0.035, 0.018), x, vickersGlacisY(lockZ + 0.15) + 0.175, lockZ + 0.16, glacisPitch, 0, 0);
  }
  P.hullG.userData.vickersBowLockReceipt = Object.freeze({
    owner: 'hull',
    carrier: 'upper-glacis',
    stowed: true,
    pitchRad: Number(glacisPitch.toFixed(4)),
    footCenters: Object.freeze([Object.freeze([-0.07, Number((lockY + 0.015).toFixed(4)), lockZ]),
      Object.freeze([0.07, Number((lockY + 0.015).toFixed(4)), lockZ])]),
    contactEmbedM: 0.010,
    maxSupportGapM: 0,
    armorEnvelopeExcluded: true,
  });
  // ---- deck: driver's hatch front-right with periscopes, engine deck ----
  P.add('hullDetail', cylY(0.27, 0.28, 0.04), 0.52, D + 0.02, 2.14);
  P.add('hullDetail', box(0.40, 0.03, 0.40), 0.52, D + 0.05, 2.14);
  P.add('hullDark', box(0.30, 0.015, 0.03), 0.52, D + 0.07, 2.14);
  periscope(P, 'hullDetail', 0.52, D + 0.04, 2.40);
  periscope(P, 'hullDetail', 0.30, D + 0.035, 2.37, 0.35);
  periscope(P, 'hullDetail', 0.74, D + 0.035, 2.37, -0.35);
  // engine deck: louvre field, access plates, filler caps, air outlet over the stern
  P.add('hullDetail', box(1.70, 0.025, 1.20), 0, D + 0.012, -1.95);
  for (const i of KIT.grilleIndices(P.q, 10, 5)) P.add('hullDark', box(1.56, 0.02, 0.05), 0, D + 0.03, -1.45 - i * 0.11);
  for (const s of [-1, 1]) {
    P.add('hullDetail', box(0.62, 0.02, 0.80), s * 0.55, D + 0.01, -3.00);
    P.add('hullDetail', cylY(0.08, 0.08, 0.04), s * 0.78, D + 0.02, -1.15);
    P.add('hullDark', box(0.05, 0.02, 0.10), s * 0.28, D + 0.02, -3.00);
  }
  P.add('hull', box(1.70, 0.10, 0.36), 0, D + 0.05, -3.62);
  for (const i of KIT.grilleIndices(P.q, 6, 3)) P.add('hullDark', box(1.6, 0.012, 0.035), 0, D + 0.105, -3.48 - i * 0.055);
  // tail fittings: tow pintle, infantry telephone box, tow cables along the deck edges
  P.add('hullDetail', box(0.22, 0.16, 0.10), 0, 0.98, -3.73);
  P.add('hullDark', cylY(0.035, 0.035, 0.14), 0, 0.98, -3.80);
  P.add('hullDetail', box(0.22, 0.24, 0.10), 0.55, 1.30, ZR - 0.05);
  P.add('hullDark', box(0.14, 0.12, 0.012), 0.55, 1.32, ZR - 0.106);
  for (const s of [-1, 1]) {
    KIT.towCable(P, [[s * 0.98, D + 0.03, -0.90], [s * 1.00, D + 0.03, -2.20], [s * 0.98, D + 0.03, -3.40]]);
    P.add('hullDetail', box(0.10, 0.05, 0.12), s * 0.98, D + 0.02, -0.86);
    P.add('hullDetail', box(0.10, 0.05, 0.12), s * 0.98, D + 0.02, -3.44);
  }
  tarpRoll(P, 'hullCloth', -0.35, D + 0.13, -2.62, 0.9, 0.11, false);
  // ---- running gear: six road wheels at the photo's 0.85 m pitch, front idler with its long climb, raised rear
  // sprocket, three return rollers under the guard ----
  buildRunningGear(P, {
    style: 'dished', wheelR: 0.38, wheelW: 0.33, wheelY: 0.43, xc: 1.185,
    wheelZs: [1.87, 1.02, 0.17, -0.68, -1.53, -2.38],
    sprocket: { z: -3.27, y: 0.92, r: 0.27 }, idler: { z: 3.23, y: 0.80, r: 0.26 },
    rollers: [{ z: 1.45, y: 0.84, r: 0.085 }, { z: 0.17, y: 0.84, r: 0.085 }, { z: -1.10, y: 0.84, r: 0.085 }],
    trackW: 0.49, trackTh: 0.09, topY: 0.96, paintedEnds: true, arms: true,
  });
  P.decal('hull', 'number', P.spec.visual.number || '', 0.30, [1.573, 1.36, -0.41], Math.PI / 2);
  P.decal('hull', 'number', P.spec.visual.number || '', 0.30, [-1.573, 1.36, -0.41], -Math.PI / 2);
}

function vickersMk1Build(P: UKBuilderPort): void {
  addVickersMk1Hull(P);
  // ---- turret: the fleet's Centurion turret, modified for the Mk 1 (owner 2026-11-21: "it should still be based off
  // and look like a modified centurion turret which we have"; centurionFamily.ts buildVickersMk1Turret). Ring frame as
  // the Centurion's: -X is the vehicle's right (the cupola), +X its left (the loader). ----
  P.turretG.position.set(0, VICKERS_DECK_Y, 0.45);
  P.gunG.position.set(0, 0.33, 0.98);
  const { roofY: R } = buildVickersMk1Turret(P as unknown as TankBuilderPort);
  // ---- the Mk 1's FLAT mantlet on the elevating mass (photo P4; the Mk 3 got the cast one): a face-wide plate with
  // rolled side edges, the gun collar, the coaxial and ranging guns' ports on the left, the sight window on the right ----
  P.add('gun', slab(
    [-0.56, -0.30, -0.22], [0.56, -0.30, -0.22], [0.56, -0.30, 0.15], [-0.56, -0.30, 0.15],
    [-0.56, 0.25, -0.22], [0.56, 0.25, -0.22], [0.56, 0.25, 0.11], [-0.56, 0.25, 0.11]));
  for (const s of [-1, 1]) P.add('gun', cylY(0.075, 0.075, 0.55, 10), s * 0.56, -0.025, -0.04);
  P.add('gunDark', box(1.10, 0.02, 0.34), 0, -0.31, -0.04);
  for (const x of [0.27, 0.37]) {
    P.add('gunDark', cylZ(0.034, 0.05, 10), x, 0.02, 0.15);
    P.add('gun', cylZ(0.05, 0.03, 10), x, 0.02, 0.135);
  }
  P.add('gunDark', box(0.15, 0.09, 0.03), -0.30, 0.12, 0.135);
  P.add('gun', box(0.21, 0.035, 0.07), -0.30, 0.185, 0.115);
  // ---- L7A1: thick chase at the collar, fume extractor ~1/3 out, tapering tube, plain muzzle ----
  buildGun(P, { len: 4.40, r: 0.088, sleeve: false, evac: null, collar: false, baseR: 0.22 });
  P.add('gun', cylZ(0.118, 0.85, 16, 0.124), 0, 0, 0.85);
  P.add('gun', cylZ(0.150, 0.50, 16), 0, 0, 1.85);                               // extractor
  P.add('gun', cylZ(0.102, 0.08, 16, 0.150), 0, 0, 2.14);
  P.add('gun', cylZ(0.150, 0.08, 16, 0.110), 0, 0, 1.56);
  P.add('gunDark', cylZ(0.152, 0.012, 16), 0, 0, 1.98);
  muzzleBore(P, { z: 4.40, r: 0.088 });
  // ---- roof: commander's cupola on the right, gunner's sight ahead of it, loader's hatch and roof gun on the left ----
  const cx = -0.48, cz = -0.50;
  P.add('turret', cylY(0.37, 0.39, 0.08, 32), cx, R + 0.03, cz);
  KIT.cupola(P, 'turret', cx, R + 0.07, cz, 0.31, 0.13, 8);
  P.add('turret', box(0.24, 0.12, 0.30), -0.38, R + 0.05, 0.20);
  P.add('turretGlass', box(0.17, 0.05, 0.02), -0.38, R + 0.07, 0.355);
  for (const [vx, vz, ry] of [[0.40, 0.46, 0.12], [-0.10, 0.50, -0.05]] as const) {
    P.add('turret', box(0.20, 0.07, 0.16), vx, R + 0.02, vz - 0.02);
    periscope(P, 'turretDetail', vx, R + 0.065, vz, ry);
  }
  const lx = 0.46, lz = -0.40;
  P.add('turretDetail', cylY(0.27, 0.28, 0.045, 24), lx, R + 0.015, lz);
  P.add('turretDark', box(0.12, 0.05, 0.09), lx, R + 0.04, lz - 0.32);
  P.addEquipment('turretDark', cylY(0.16, 0.18, 0.038, 18), lx, R + 0.055, lz);
  P.addEquipment('turretDetail', torus(0.155, 0.012, 20), lx, R + 0.073, lz);
  {
    const mg = FITTINGS.pintleMG({
      mats: P.mats,
      cls: 'mag58',
      tone: 'two-tone',
      elev: 0.08,
      scale: 1.0,
      seed: 23,
      ammo: true,
      shield: 'low',
      barrelBridge: true,
      working: true, ridingCradle: true, // VH.14 (coordinator ruling 2026-10-14: every drawn gun works): a working station
    });
    mg.name = 'vickers_mk1_loader_roof_machine_gun';
    mg.position.set(lx, R + 0.073, lz);
    mg.rotation.y = 0.06;
    mg.userData.stationVariant = 'vickers-mk1-loader-mag58-r2';
    mg.userData.forwardFacing = true;
    P.turretG.add(mg);
    P.turretG.userData.vickersRoofMachineGunReceipt = Object.freeze({
      revision: 'vickers-mk1-visible-loader-mag-r2',
      weaponClass: 'mag58',
      supportBucket: 'turretEquipment',
      supportOverlapM: 0.0035,
      forwardFacing: true,
      armorEnvelopeExcluded: true,
    });
  }
  P.add('turret', cylY(0.10, 0.13, 0.06, 16), 0.0, R + 0.02, -1.10);           // ventilator dome
  for (const [ex, ez] of [[0.64, 0.38], [-0.64, 0.38], [0.40, -1.10], [-0.40, -1.10]] as const) {
    liftEye(P, 'turretDetail', ex, R - 0.02, ez, 0);
  }
  for (const ax of [0.54, -0.54]) P.add('turretDetail', cylY(0.04, 0.05, 0.07, 10), ax, R - 0.02, -1.26);
  P.decal('turret', 'number', P.spec.visual.number || '', 0.22, [-1.33, 0.42, -0.30], -Math.PI / 2);
  P.topY = R + 0.22;
}

export const UK_PROFILES = {
  vickers_mk1: {
    build: (P: UKBuilderPort) => {
      vickersMk1Build(P);
      applyCompleteVehicleScale(P, 0.95, 'cot-vickers-mk1-compact-r1');
    },
  },
  centurion3: { build: steppedBuilder((P: TankBuilderPort) => centurionUkSteps(P, 'mk3')) },
  centurion5_2: { build: steppedBuilder((P: TankBuilderPort) => centurionUkSteps(P, 'mk5_2')) },
  // release 262: the IDF's Sho't Kal of 1973 on the rebuilt Centurion family
  shot_kal: { build: steppedBuilder((P: TankBuilderPort) => centurionUkSteps(P, 'shot_kal')) },
  // release 262: the Mk 13 and its L2 searchlight on the rebuilt family
  centurion13: { build: steppedBuilder((P: TankBuilderPort) => centurionUkSteps(P, 'mk13')) },
  // release 262: the South African Olifant Mk 2 and the Royal Engineers' Mk 5 AVRE on the rebuilt family
  olifant_mk2: { build: steppedBuilder((P: TankBuilderPort) => centurionUkSteps(P, 'olifant_mk2')) },
  // south-africa-gt9-285: the Mk 2 with LIW's 120 mm GT-9
  olifant_mk2_gt9: { build: steppedBuilder((P: TankBuilderPort) => centurionUkSteps(P, 'olifant_mk2_gt9')) },
  centurion5_avre: { build: steppedBuilder((P: TankBuilderPort) => centurionUkSteps(P, 'avre')) },
  // the Australian Mk 5/1 of Vietnam (2026-10-28)
  centurion5_1_aus: { build: steppedBuilder((P: TankBuilderPort) => centurionUkSteps(P, 'mk5_1_aus')) },
  // release 269: the South African line's Centurions beside the Olifant Mk 2 (southAfricaSpecs.ts)
  semel: { build: steppedBuilder((P: TankBuilderPort) => centurionUkSteps(P, 'semel')) },
  olifant_mk1: { build: steppedBuilder((P: TankBuilderPort) => centurionUkSteps(P, 'olifant_mk1')) },
  olifant_mk1a: { build: steppedBuilder((P: TankBuilderPort) => centurionUkSteps(P, 'olifant_mk1a')) },
  olifant_mk1b: { build: steppedBuilder((P: TankBuilderPort) => centurionUkSteps(P, 'olifant_mk1b')) },
  // release 285: LIW's Mk 1B Optimum prototype, its wedge package on the Mk 1B's hull
  olifant_mk1b_optimum: { build: steppedBuilder((P: TankBuilderPort) => centurionUkSteps(P, 'olifant_mk1b_optimum')) },
  olifant_optimum_2: { build: steppedBuilder((P: TankBuilderPort) => centurionUkSteps(P, 'olifant_optimum_2')) },
  // release 285 (Kevin, 2026-12-14: "make the old mk1 and 1a into other tanks to keep the models"): the Mk 1's and
  // Mk 1A's round cast builds as the Skokiaan and the Mk 1A (cast turret)
  skokiaan: { build: steppedBuilder((P: TankBuilderPort) => centurionUkSteps(P, 'skokiaan')) },
  olifant_mk1a_cast: { build: steppedBuilder((P: TankBuilderPort) => centurionUkSteps(P, 'olifant_mk1a_cast')) },
  // FV510 Warrior — photo-class full build (owner order 2026-08-06 "made
  // actual"): published dims 6.34 x 3.03 x 2.80 authored as world coords in
  // fv510Build; the recovered oracle is certified -10.9% short (curve rows
  // carry the cap until the parked §E warp lands — packet round section).
  fv510: {
    build: steppedBuilder(function* (P: UKBuilderPort): TankProfileBuild {
      yield* fv510PhotoBuildSteps(P);
      applyCompleteVehicleScale(P, 1.10, 'cot-warrior-enlarged-r1');
    }),
  },
  fv510_milan: {
    build: (P: UKBuilderPort) => {
      fv510MilanBuild(P);
      applyCompleteVehicleScale(P, 1.10, 'cot-warrior-milan-enlarged-r1');
    },
  },
} satisfies VehicleProfileRecord;

// §5.75 family-module split: profiles/challenger.ts (challenger1Build moved
// there) imports the UK family kit from this module. The helpers stay OWNED
// here (the chieftain/centurion/vickers/comet residents use them) and are
// exported for that one consumer — imported, never duplicated. The kit-proxy
// names below carry the §C.1 slab winding guard exactly as local builders
// see it (slab = orientedSlab).
export {
  ukHull, segBoxZ, towCableUK, ukToneKit, ukGearAirBackers,
  box, cylY, cylZ, torus, slab, xform, buildRunningGear, buildGun,
  liftEye, periscope, headlight, pintleMG, smokeCluster, stowage,
};
