import {addEscortFieldKit} from './escortFieldKit.ts';
import {addPL01FieldTurret} from './pl01FieldTurret.ts';
import { addPL01GunAssembly } from './pl01GunAssembly.ts';
import {ESCORT_FIELD_KITS} from '../escortFieldKitLayout.ts';
import {
  PL01_DECK_LINE, PL01_DRIVER_DECK, PL01_GLACIS_FOLD, PL01_GLACIS_NOSE, PL01_HULL_SIDE_X, pl01DeckY,
} from '../pl01HullLine.ts';
import { buildJaguarModern } from './t72ModernVariants.ts';
import { buildPT64Tur } from './pt64Tur.ts';
import { buildPT91Twardy } from './pt91Twardy.ts';
// Polish armored family — §5.248 GROUND-UP REBUILDS (owner order 2026-08-17:
// "completely new ones built from the ground up doing high quality visual
// AND exact geometric comparison with the 3d models... leclerc_s2 highest
// standards"). The previous module cloned complete donor hulls (buildK2 /
// buildT72B87Native / buildPT91M) and overlaid decoration packages; every
// builder below is a fresh §K measured-loft construction against its own
// §5.248 batch-B print (pl01_501st / t72m1_jaguar_manako / pt91a_manako),
// published dims sovereign (262: the PT-91 Twardy moved to pt91Twardy.ts,
// the T-72B3 study under its ERAWA tiles). Donor GRAMMAR (russia-lane loftHull/dome/tube
// helpers, KIT fittings) is shared per §H family-rig law; donor GEOMETRY is
// not. Measured lines cite the poland-wave vertex workorders (round 1).
//
// The three GLBs remain fixed local visual/metric oracles only; runtime
// playables stay first-party procedural.

import { KIT, FITTINGS, orientedSlab, muzzleBore } from './kit.ts';
import type { TankBuilderPort } from '../tankFactoryCore.ts';
import * as THREE from 'three';
import type { VehicleProfileRecord } from '../profileBuilderAdapter.ts';
import { loftHull } from './russia.ts';
import { mount } from './fittingMount.ts';
import { libraryStationGun } from './libraryRoofMg.ts';
import { ammunitionBox, sightHead } from './remoteCannonStation.ts';
import { armouredCase, bolts, opticEyes, railCradle, roofHatch, serviceHatch, sideBracket, sideChute, sightWindow, slewBearing, slewHousing, trunnionArms } from './remoteGunStation.ts';
import { gunShield } from './roofStationArmour.ts';
import { sectionSolid } from './sectionSolid.ts';
import { sourceMachineGun } from './sourceMachineGun.ts';
import { bevelled, turned, type XY, type XYZ } from './stationHardware.ts';
import { bucketSink, stationSink } from './stationSlots.ts';
import { sweptTube } from '../accessoryPrimitives.ts';

type Vec3Tuple = [number, number, number];
type VehicleAssemblyOwner = 'hull' | 'turret';
type StripRow = number[];

interface DisposableResource {
  dispose(): void;
}

interface PolishBuilderMaterials extends Record<string, THREE.Material> {
  hull: THREE.Material;
  canvasCloth: THREE.MeshStandardMaterial;
  wood: THREE.MeshStandardMaterial;
}

interface PolishBuilderPort {
  postAssemble: TankBuilderPort['postAssemble'];
  readonly snapGroup: TankBuilderPort['snapGroup'];
  readonly hullG: THREE.Group;
  readonly turretG: THREE.Group;
  readonly gunG: THREE.Group;
  readonly mats: PolishBuilderMaterials;
  readonly disposables: DisposableResource[];
  readonly spec: {
    readonly id: string;
    readonly armor: { readonly gunPivot: Vec3Tuple };
    readonly visual: { readonly number?: string };
  };
  muzzleZ?: number;
  topY?: number;
  /** High-detail build (the factory port's quality flag). */
  readonly q?: boolean;
  add(slot: string, geometry: THREE.BufferGeometry, ...transform: number[]): void;
  addExternalArmor(owner: VehicleAssemblyOwner, geometry: THREE.BufferGeometry, ...transform: number[]): void;
  addCupola(slot: string, geometry: THREE.BufferGeometry, ...transform: number[]): void;
  addEquipment(slot: string, geometry: THREE.BufferGeometry, ...transform: number[]): void;
  addGunExtra(geometry: THREE.BufferGeometry, ...transform: number[]): void;
  addGunExtraDark(geometry: THREE.BufferGeometry, ...transform: number[]): void;
  offsetBuckets(names: string | string[], x?: number, y?: number, z?: number): void;
  addMudguard(label: string, slot: string, geometry: THREE.BufferGeometry, ...transform: number[]): void;
  decal(
    owner: VehicleAssemblyOwner,
    kind: string,
    label: string,
    scale: number,
    position: Vec3Tuple,
    ...orientation: number[]
  ): void;
  visualEraCluster(
    key: string,
    owner: VehicleAssemblyOwner,
    build: () => void,
  ): void;
  /** Registered like addMudguard, then hung from the hull stock above its top edge (mudguardHangers.ts). */
  hangMudguard(label: string, slot: string, geometry: THREE.BufferGeometry, ...transform: number[]): void;
}


// ---------------------------------------------------------------------------
// Shared Polish fittings (fresh authorship — the old clone-package helpers
// are retired with the clones)
// ---------------------------------------------------------------------------

// Edge-on prism law (GEOMETRY-GATE station-slice visibility): long slab
// strips are subdivided so every ~0.52 m station slab contains real
// cross-section faces. lerp the two profile rows and emit <=maxLen pieces.
function segmentedStrip(
  _P: PolishBuilderPort,
  _bucket: string,
  row0: StripRow,
  row1: StripRow,
  emit: (row0: StripRow, row1: StripRow) => void,
  maxLen = 0.38,
): void {
  const [z0] = row0, [z1] = row1;
  const n = Math.max(1, Math.ceil(Math.abs(z1 - z0) / maxLen));
  for (let k = 0; k < n; k++) {
    const a = row0.map((v, i) => v + ((row1[i] - v) * k) / n);
    const b = row0.map((v, i) => v + ((row1[i] - v) * (k + 1)) / n);
    emit(a, b);
  }
}


// ===========================================================================
// PL-01 — the faceted stealth demonstrator (OBRUM/BAE concept).
// Print: the 501st PL-01 model (semantic, untextured, hull 6.95 native EXACT;
// authored-look — trusted for identity + facet grammar). Followers row
// completed this round (sight mast / EO heads / RWS shields / gun thermal
// cover were stranded in the hull mask).
// Measured (workorder r1, absolute): hull body -3.505..+3.425 (plan rear
// -3.49, nose V 3.41 center / 3.38 to ±1.635 / 3.29 @ ±1.725 / 3.05 @
// ±1.845), skirt face silhouette: top 2.065 (rear) / 2.04 / 2.01 / 1.98
// falling to the (3.44, 1.44) bow tip, bottom 0.26 with bow chamfer
// (2.30,0.28)->(3.44,1.44) and stern chamfer (-2.35,0.28)->(-3.505,1.44),
// outer-face bevels (front view): top edge 2.10@|x|1.62 -> 1.96@1.87,
// bottom 0.62@1.67 -> 1.27@1.87; belly 0.32 between tracks. Turret diamond:
// roof 2.79 (z -3.16..+0.44), nose tip (0.98, ~2.55), tail wedge to
// (-3.60, 2.37), base plane 2.07; plan nose (±0.405, 0.98) ->
// shoulders (±1.487, -0.88..-1.18) -> tail (±0.405, -3.58); RWS field
// 3.30-3.39 over z -2.44..-0.88 (PRINT-TALL vs published heightM 2.80 —
// only the ref's own -2.44..-2.08 spike window is matched, remainder
// certified-capped), sight-mast head 3.00 @ z 0.08-0.20 (capped to the
// published band), gun cover 2.52->2.43 to z 3.91, bare tube 2.34..2.16 to
// the print's short 4.88 muzzle (published overall wins: muzzle 5.36).
// Published sovereign: hull 6.95, overall 8.96 (tail -3.60 -> muzzle 5.36),
// width 3.80 (skirt outer faces ±1.90), height 2.80 (roof 2.79 p95; the
// RWS window is the <=4-column spike budget).
// 7 roadwheels + raised idler/sprocket behind full skirts (print: road pairs
// r 0.337 @ y 0.38, pitch 0.72 from z 2.166 to -2.154; idler (2.99, 0.956);
// sprocket (-2.80, 0.732); track band x 1.00..1.56, top 1.286).
// ===========================================================================

// The hull deck line and side plane (Kevin 2026-11-24 skirt alignment) live in ../pl01HullLine.ts.

interface PL01BuildContext {
  readonly is105: boolean;
  readonly equipmentHeightScale: number;
  readonly previousRoofLocalY: number;
  readonly turretHeightScale: number;
  readonly turretRoofLocalY: number;
  readonly shellY: (y: number) => number;
  readonly roofEquipmentY: (y: number) => number;
  readonly upperGlacisY: (z: number) => number;
  readonly driverDeckY: (z: number) => number;
  readonly glacisPitch: number;
}

function createPL01BuildContext(P: PolishBuilderPort): PL01BuildContext {
  const is105 = P.spec.id === 'pl01_105';
  const equipmentHeightScale = 0.60;
  const previousTurretHeightScale = equipmentHeightScale * 1.20;
  const turretHeightScale = previousTurretHeightScale * 1.20;
  const originalRoofLocalY = 0.72;
  const previousRoofLocalY = originalRoofLocalY * previousTurretHeightScale;
  const turretRoofLocalY = originalRoofLocalY * turretHeightScale;
  const roofLiftLocalY = originalRoofLocalY
    * (turretHeightScale - equipmentHeightScale);
  const shellY = (y: number): number => y * turretHeightScale;
  // Turret fittings keep their approved physical proportions and translate
  // upward with the new roof instead of stretching with the armor shell.
  const roofEquipmentY = (y: number): number => y * equipmentHeightScale + roofLiftLocalY;
  const [foldZ, foldY] = PL01_GLACIS_FOLD, [noseZ, noseY] = PL01_GLACIS_NOSE, [deckZ, deckY] = PL01_DRIVER_DECK;
  const upperGlacisY = (z: number): number => foldY + (z - foldZ) * ((noseY - foldY) / (noseZ - foldZ));
  const driverDeckY = (z: number): number => z <= foldZ
    ? deckY + (z - deckZ) * ((foldY - deckY) / (foldZ - deckZ))
    : upperGlacisY(z);
  const glacisPitch = Math.atan((foldY - noseY) / (noseZ - foldZ));
  P.turretG.userData.pl01TurretHeightScale = turretHeightScale;
  P.turretG.userData.pl01RoofLocalY = turretRoofLocalY;
  return {
    is105,
    equipmentHeightScale,
    previousRoofLocalY,
    turretHeightScale,
    turretRoofLocalY,
    shellY,
    roofEquipmentY,
    upperGlacisY,
    driverDeckY,
    glacisPitch,
  };
}

function addPL01HullBody(P: PolishBuilderPort, context: PL01BuildContext): void {
  const { box } = KIT;
  const { upperGlacisY } = context;
  const slab = orientedSlab;
  // ---- center hull body (x ±1.616): tub + faceted glacis ------------------
  // deck line = the measured falling top run (side_hull tops 2.07 rear ->
  // 1.98 at the z 1.88 fold; the flat 2.10 plateau lives aft of -1.5 only)
  // loft rear face stops at the -3.35 center inset (the print's plan notch:
  // rear -3.49 only at |x| 0.55..1.72, center -3.33) — the rear WINGS below
  // carry the -3.505 plate + boat-tail
  loftHull(P, {
    // the stern wings below carry the deck line's first knot (-3.505)
    deck: PL01_DECK_LINE.slice(1),
    // stern boat-tails (r3/r6 receipts: the print's rear bottoms rise
    // 0.63 @ -3.23 -> 1.21 @ -3.43 -> 1.46 @ -3.53)
    belly: [[-3.35, 0.92], [-3.10, 0.50], [-2.85, 0.34], [-2.60, 0.30],
      [2.35, 0.30], [2.90, 0.76], [3.425, 1.29]],
    // containment (leclerc_s2 glacis-taper precedent + this round's strict
    // sweep 3445): the ascending idler band crosses the glacis plane past
    // z~2.6 — the full-width plate tapers to ±0.94 there; the lower band
    // stays inboard of the 0.955 course wall; the sponson floor rides above
    // the 1.45 return-strand shoe crowns.
    wUp: [[-3.35, PL01_HULL_SIDE_X], [2.55, PL01_HULL_SIDE_X], [2.66, 0.94], [3.425, 0.90]],
    wLo: [[-3.35, 0.94], [3.425, 0.86]],
    sponsonY: 1.47,
  });
  // The bow is one continuous raised wedge. Its center prow meets the skirt
  // shoulders at y=1.46 instead of collapsing beneath them. FULL WIDTH only
  // continues to z 2.60 —
  // past it the plate tapers to ±0.94 (leclerc_s2 containment precedent: the
  // ascending idler band crosses the plane there; the plan bow at |x|
  // 0.96..1.60 is carried by the course itself, exactly like the print).
  segmentedStrip(P, 'hull',
    [2.60, upperGlacisY(2.60) - 0.045, 2.60, upperGlacisY(2.60), PL01_HULL_SIDE_X],
    [1.33, 1.90, 1.30, 1.975, PL01_HULL_SIDE_X],
    ([zb0, yb0, zt0, yt0, w0], [zb1, yb1, zt1, yt1, w1]) => {
      P.add('hull', slab(
        [-w0, yb0, zb0], [w0, yb0, zb0], [w1, yb1, zb1], [-w1, yb1, zb1],
        [-w0, yt0, zt0], [w0, yt0, zt0], [w1, yt1, zt1], [-w1, yt1, zt1]));
    });
  segmentedStrip(P, 'hull',
    [3.30, 1.29, 3.425, 1.46, 0.94],
    [2.60, upperGlacisY(2.60) - 0.045, 2.60, upperGlacisY(2.60), 0.94],
    ([zb0, yb0, zt0, yt0, w0], [zb1, yb1, zt1, yt1, w1]) => {
      P.add('hull', slab(
        [-w0, yb0, zb0], [w0, yb0, zb0], [w1, yb1, zb1], [-w1, yb1, zb1],
        [-w0, yt0, zt0], [w0, yt0, zt0], [w1, yt1, zt1], [-w1, yt1, zt1]));
    });
  for (const s of [-1, 1]) {
    // Raised central nose carrier follows the same front datum as the skirts.
    segmentedStrip(P, 'hull',
      [3.415, 1.435, 3.37, 1.40, 3.10, 3.10],
      [2.30, upperGlacisY(2.30) - 0.035, 2.26, upperGlacisY(2.26) - 0.055, 1.62, 1.62],
      ([zA0, yA0, zB0, yB0, zAr0, zBr0], [zA1, yA1, zB1, yB1, zAr1, zBr1]) => {
        P.add('hull', slab(
          [s * 0.30, yA0, zA0], [s * 0.94, yB0, zB0], [s * 0.94, yB0, zBr0], [s * 0.30, yA0, zAr0],
          [s * 0.30, yA1, zA1], [s * 0.94, yB1, zB1], [s * 0.94, yB1, zBr1], [s * 0.30, yA1, zAr1]));
      });
    // Bridge the tapered center plate to the skirt bow without daylight gaps: its top is the glacis carried out to the
    // hull side line, where the skirt crest bevel starts.
    P.add('hull', slab(
      [s * 0.90, upperGlacisY(2.60) - 0.055, 2.60], [s * PL01_HULL_SIDE_X, pl01DeckY(2.60) - 0.075, 2.60],
      [s * PL01_HULL_SIDE_X, pl01DeckY(3.44) - 0.04, 3.44], [s * 0.86, 1.29, 3.425],
      [s * 0.90, upperGlacisY(2.60), 2.60], [s * PL01_HULL_SIDE_X, pl01DeckY(2.60), 2.60],
      [s * PL01_HULL_SIDE_X, pl01DeckY(3.44), 3.44], [s * 0.90, 1.46, 3.425]));
  }
  // rear: the print's plan reads -3.49 rear ONLY on the |x| 0.55..1.65
  // wings; the center |x|<0.47 is an inset -3.33 panel with the service
  // door (r6 plan receipt: a full-width -3.505 plate read the center cols
  // 0.17 too far aft). Wings carry the boat-tail rake (1.36 @ -3.505 ->
  // 0.64 @ -3.30 measured).
  for (const s of [-1, 1]) {
    P.add('hull', slab(
      [s * 0.42, 1.47, -3.505], [s * PL01_HULL_SIDE_X, 1.47, -3.505],
      [s * PL01_HULL_SIDE_X, 0.70, -3.32], [s * 0.42, 0.70, -3.32],
      [s * 0.42, pl01DeckY(-3.505), -3.505], [s * PL01_HULL_SIDE_X, pl01DeckY(-3.505), -3.505],
      [s * PL01_HULL_SIDE_X, pl01DeckY(-3.32), -3.32], [s * 0.42, pl01DeckY(-3.32), -3.32]));
  }
  // center inset panel (door bay) + its shallow boat-tail
  P.add('hull', slab(
    [-0.47, 1.02, -3.345], [0.47, 1.02, -3.345], [0.47, 0.70, -3.20], [-0.47, 0.70, -3.20],
    [-0.47, 2.09, -3.345], [0.47, 2.09, -3.345], [0.47, 2.09, -3.20], [-0.47, 2.09, -3.20]));
  P.add('hullDark', box(0.60, 0.60, 0.02), 0.10, 1.55, -3.352);  // door seam
  for (const dy of [0, 0.26]) P.add('hullDetail', box(0.05, 0.14, 0.05),
    0.11, 1.42 + dy, -3.342);
  P.add('hullDetail', box(0.24, 0.05, 0.05), -0.55, 1.92, -3.49);
  P.add('hullDark', box(0.92, 0.26, 0.03), -0.98, 1.60, -3.508); // grille (left wing)
  for (let k = 0; k < 3; k++) P.add('hullDetail', box(0.86, 0.028, 0.026),
    -0.98, 1.50 + k * 0.075, -3.515);
}

function addPL01SkirtsAndRunningGear(P: PolishBuilderPort, context: PL01BuildContext): void {
  const { box, buildRunningGear } = KIT;
  const { glacisPitch, is105, upperGlacisY } = context;
  const slab = orientedSlab;
  // ---- full-height faceted stealth skirts (widthM anchor ±1.90) -----------
  // Measured cross-section (r1/r3 front receipts): inner hanging wall
  // (hem 0.27, x <=1.66), lower out-lean bevel (1.66, 0.60) -> (1.90, 1.30),
  // vertical face band at 1.90 (1.30..top-0.14), top in-lean bevel back to
  // the deck edge (1.62, top). Bow chamfer (2.90, 0.30) -> (3.44, 1.44) and
  // stern chamfer (-2.88, 0.28) -> (-3.505, 1.44) ride the section's own
  // lines (r3: the early -2.35 stern knee read bottoms 0.76 where the print
  // holds 0.27 to -2.9).
  for (const s of [-1, 1]) {
    // [z, faceBotY(knee), hemY(inner wall), faceX(outer)]; topY is the hull deck line at z (PL01_DECK_LINE), so the crest
    // bevel starts at the deck's side edge (PL01_HULL_SIDE_X) and the skirt reads as the glacis and deck folding down.
    // The deck knots are stations too, so the linear strips below hold the line exactly.
    // hem 0.62 across the running-gear span (front cols ±1.67 read the
    // bevel from 0.62 — the 0.26 hem only survives at the chamfer tips);
    // faceX tapers into the bow/stern chamfers (plan receipt: the ±1.85
    // face band spans z -3.33..3.03 only)
    const stations: readonly (readonly [z: number, knee: number, hem: number, faceX: number])[] = [
      [-3.505, 1.455, 1.44, 1.66],
      [-3.30, 1.66, 0.92, 1.82],
      [-2.88, 1.30, 0.62, 1.90],
      [-1.50, 1.30, 0.62, 1.90],
      [-0.45, 1.30, 0.62, 1.90],
      [0.50, 1.30, 0.62, 1.90],
      [1.30, 1.30, 0.62, 1.90],
      [1.88, 1.30, 0.62, 1.90],
      [2.60, 1.30, 0.62, 1.895],
      [3.00, 1.34, 0.66, 1.86],
      [3.20, 1.38, 0.90, 1.80],
      [3.44, 1.45, 1.44, 1.66],
    ];
    const zs = stations.map(([z, knee, hem, faceX]) => [z, pl01DeckY(z), knee, hem, faceX]);
    for (let i = 0; i < zs.length - 1; i++) {
      // segmented per the station-slice visibility law (r3 receipt: station
      // slices i3-i5 topped at the 1.30 sponson — the 1.5 m panels were
      // edge-on invisible)
      segmentedStrip(P, 'hull', zs[i], zs[i + 1], ([z0, t0, k0, b0, f0], [z1, t1, k1, b1, f1]) => {
        // top bevel band: deck edge (hull side line, deck top) out-down to the face crest. Its inboard side leans from
        // that edge down to the face band's inner wall, so no vertical inner wall stands beside the hull side.
        P.add('hull', slab(
          [s * 1.645, t0 - 0.135, z0], [s * f0, t0 - 0.14, z0], [s * f1, t1 - 0.14, z1], [s * 1.645, t1 - 0.135, z1],
          [s * PL01_HULL_SIDE_X, t0, z0], [s * (f0 - 0.025), t0 - 0.125, z0], [s * (f1 - 0.025), t1 - 0.125, z1],
          [s * PL01_HULL_SIDE_X, t1, z1]));
        // face band: vertical outer face from the crest down to the knee
        P.add('hull', slab(
          [s * 1.645, k0, z0], [s * f0, k0, z0], [s * f1, k1, z1], [s * 1.645, k1, z1],
          [s * 1.645, t0 - 0.135, z0], [s * f0, t0 - 0.14, z0], [s * f1, t1 - 0.14, z1], [s * 1.645, t1 - 0.135, z1]));
        // lower bevel: knee leaning back inboard to the hanging hem wall
        P.add('hull', slab(
          [s * 1.64, b0, z0], [s * 1.695, b0, z0], [s * 1.695, b1, z1], [s * 1.64, b1, z1],
          [s * 1.64, k0 + 0.001, z0], [s * f0, k0 + 0.002, z0], [s * f1, k1 + 0.002, z1], [s * 1.64, k1 + 0.001, z1]));
      });
    }
    // panel seams + latch dressing on the face band. Art fixes 230 (2026-10-21, hero-card critics: "a 2-3 px dark
    // speck floats in the air ahead of the nose"): toward the bow the face crest falls (t - 0.14 at the outer face),
    // so the front seam stood 0.23 m and its upper latch 0.26 m above the skirt. Both now stop under the crest.
    // The face also leans inboard toward the bow (faceX 1.90 -> 1.86), so the dressing follows it there too.
    const faceAt = (z: number, column: 1 | 4): number => {
      for (let k = 0; k < zs.length - 1; k++) {
        const za = zs[k][0], zb = zs[k + 1][0];
        if (z >= za && z <= zb) return zs[k][column] + (zs[k + 1][column] - zs[k][column]) * (z - za) / (zb - za);
      }
      return zs[zs.length - 1][column];
    };
    const crestAt = (z: number): number => faceAt(z, 1) - 0.14;
    for (let i = 0; i < 7; i++) {
      const z = 2.56 - i * 0.82;
      const seamTop = Math.min(1.83, crestAt(z) - 0.008);
      P.add('hullDark', box(0.014, seamTop - 1.37, 0.022), s * (faceAt(z, 4) + 0.002), (seamTop + 1.37) / 2, z);
      P.add('hullDetail', box(0.018, 0.05, 0.09), s * (faceAt(z + 0.28, 4) + 0.005),
        Math.min(1.82, crestAt(z + 0.28) - 0.035), z + 0.28);
      P.add('hullDetail', box(0.018, 0.05, 0.09), s * (faceAt(z - 0.26, 4) + 0.005), 1.42, z - 0.26);
    }
    // shoulder shadow seam rides the face crest (top - 0.14) station by station, from where the face reaches its full
    // 1.90 plane (z -2.88) to the 1.88 fold (r3: a full-length strip at 2.0 owned the z 2.4-2.9 tops where the fold
    // reads 1.66-1.81).
    const seamZs = stations.map(([z]) => z).filter((z) => z >= -2.88 && z <= 1.88);
    for (let k = 0; k < seamZs.length - 1; k++) {
      const za = seamZs[k], zb = seamZs[k + 1], ya = crestAt(za), yb = crestAt(zb);
      P.add('hullDark', box(0.016, 0.04, Math.hypot(zb - za, yb - ya)), s * 1.88, (ya + yb) / 2, (za + zb) / 2,
        Math.atan2(ya - yb, zb - za), 0, 0);
    }
  }

  // ---- running gear: 7 hidden road pairs + raised ends (print-exact) ------
  buildRunningGear(P, {
    // print band x 0.949..1.613; r7 receipt: 0.70-wide drums at xc 1.19 ran
    // the disc faces to ±1.72 THROUGH the skirt hem and painted the ±0.88
    // front cols with ground where the print reads its 0.33 belly line —
    // wheels 0.965..1.525, discs held under the 1.60 hem wall
    // r8: band 0.955..1.595 (ref outer 1.606 traced ground at the ±1.60
    // front col; inner edge held off the 0.925 belly col's window)
    style: 'rubber', wheelR: 0.335, wheelW: 0.56, wheelY: 0.38, xc: 1.275,
    dishR: 0.60,
    wheelZs: [2.166, 1.446, 0.726, 0.006, -0.714, -1.434, -2.154],
    // end wheels pulled to the print's own wrap extents (track z
    // -3.168..3.375 — r6/r8 receipts: bigger/further ends swept to 3.46
    // and owned the bow-chamfer bottoms at 3.40)
    idler: { z: 2.84, y: 0.955, r: 0.31 },
    sprocket: { z: -2.72, y: 0.732, r: 0.31 },
    contactZF: 2.10, contactZR: -2.10,
    trackW: 0.64, topY: 1.28, botY: 0.020, paintedEnds: true,
    // FSP-03 2026-09-25: the PL-01 demonstrator sits on the CV90120-T chassis, which carries track return
    // rollers (army-guide CV90120); the count is unpublished, so three evenly stationed rollers are a documented
    // design decision (audit: docs/tank-generation/return-roller-audit-20260925.md).
    rollers: [-1.45, 0.0, 1.45].map((z) => ({ z, y: 1.00, r: 0.10 })),
    coveredTop: true, arms: true,
  });

  // The 105-mm demonstrator carries a field-fit glacis protection pack.
  // It is deliberately mounted ON the existing upper-glacis plane: one
  // centered spare-link strip plus two shallow camouflaged ERA courses.
  // Nothing is added to the running gear, so both PL-01s retain one native
  // linked course per side and the front idler wrap stays unobstructed.
  if (is105) {
    const glacisY = upperGlacisY;
    const links = FITTINGS.spareTrackLinks({
      mats: P.mats, links: 4, width: 0.66, pitch: 0.17, seed: 1057,
      rotation: [glacisPitch, 0, 0],
    });
    links.name = 'pl01_105_glacis_spare_links';
    links.position.set(0, glacisY(2.03) + 0.041, 2.03);
    P.hullG.add(links);
    for (const s of [-1, 1]) {
      for (let i = 0; i < 3; i++) {
        const z = 1.78 + i * 0.30;
        // 2026-10-19 (owner float sweep): the cassettes stood 20 mm off the glacis plane; seated 2 mm into it.
        const y = glacisY(z) + 0.029;
        P.add('hull', box(0.34, 0.060, 0.245), s * 0.72, y, z,
          glacisPitch, 0, 0);
        // A narrow recessed seam keeps the cassettes legible while their
        // broad faces inherit the vehicle camouflage instead of generic
        // gray ERA material.
        P.add('hullDark', box(0.285, 0.012, 0.195), s * 0.72,
          y + 0.034, z - 0.015, glacisPitch, 0, 0);
      }
    }
    P.hullG.userData.pl01FrontGlacisPack = 'seated-spare-links-and-camo-era';
  }
}

function addPL01HullFurniture(P: PolishBuilderPort, context: PL01BuildContext): void {
  const { box, cylY, torus } = KIT;
  const { driverDeckY } = context;
  // ---- hull deck furniture -------------------------------------------------
  // Driver's station: the hatch and each vision block use their own local
  // roof sample. Their lower faces now touch the falling deck instead of
  // sharing the former 2.10 m floating datum.
  const driverHatchDeckY = driverDeckY(1.06);
  const driverHatchY = driverHatchDeckY + 0.015;
  const driverPeriscopeSeats = [
    [-0.80, 1.30, -0.3], [-0.58, 1.36, 0], [-0.36, 1.30, 0.3],
  ];
  P.add('hull', cylY(0.26, 0.26, 0.030, 16), -0.58, driverHatchY, 1.06);
  P.add('hullDark', torus(0.265, 0.012, 16), -0.58, driverHatchY + 0.007, 1.06);
  for (const [x, z, yaw] of driverPeriscopeSeats) {
    KIT.periscope(P, 'hullDetail', x, driverDeckY(z) + 0.035, z, yaw);
  }
  P.hullG.userData.pl01DriverRoofSeat = {
    revision: 'flush-r1', hatchDeckY: driverHatchDeckY,
    hatchBottomY: driverHatchY - 0.015,
    periscopeBottomYs: driverPeriscopeSeats.map(([, z]) => driverDeckY(z)),
    attached: true,
  };
  // VisorLid (the print's right-bow sensor lid: x 0.77..1.40, z 1.35..1.97)
  P.add('hull', box(0.60, 0.075, 0.60), 1.08, 1.925, 1.66, -0.485, 0, 0);
  P.add('hullDark', box(0.50, 0.02, 0.50), 1.08, 1.955, 1.67, -0.485, 0, 0);
  // engine deck: inset dark vents at the stern (print Vents z -3.30..-3.52)
  // (release 240: the vent panel 8 mm and its slats 15 mm lower, slat tops 2.115, under the turret's 2.121 floor at its
  // 2.4 m reach)
  P.add('hullDark', box(2.90, 0.018, 0.20), 0, 2.098, -3.32);
  for (let k = 0; k < 6; k++) P.add('hullDetail', box(0.42, 0.024, 0.16),
    -1.25 + k * 0.5, 2.103, -3.32);
  // Release 240 (the owner: "make sure all tank turrets are clear of hulls"): the grille field tops 2.108-2.113, under
  // the turret's flat floor (2.121 to 2.4 m off the ring's axis), and the cable and handles below keep under it too; its
  // slats, the arched cable and the handles stood 1-9 cm in it, already at rest.
  P.add('hullDark', box(1.80, 0.016, 0.55), -0.2, 2.100, -2.55);
  for (let k = 0; k < 4; k++) P.add('hullDetail', box(1.72, 0.022, 0.05),
    -0.2, 2.102, -2.36 - k * 0.13);
  // recessed bow light clusters (stealth housings, inside the glacis line —
  // r8 receipt: shields at 1.52 topped 1.81 over the 1.68 fold cols; r9
  // containment receipt: the ±1.22 seat sat mid-course in the idler sweep)
  for (const s of [-1, 1]) {
    mount(P, 'hull', FITTINGS.lightCluster({ nightKind: 'headlight',
      mats: P.mats, pods: 2, spacing: 0.11, r: 0.040,
      shield: true, seed: 1010 + (s > 0 ? 1 : 0),
    }), s * 0.76, 1.12, 3.02, [-0.44, 0, 0]);
    // Narrow LED position lamps live in the skirt shoulders and rear corner
    // armor; these make the long stealth side planes readable after dark.
    P.add('hullDetail', box(0.024, 0.075, 0.30), s * 1.904, 1.69, 2.32);
    P.add('hullGlass', box(0.010, 0.044, 0.22), s * 1.917, 1.69, 2.32);
    P.add('hullDetail', box(0.024, 0.11, 0.24), s * 1.73, 1.65, -3.34);
    P.add('hullGlass', box(0.014, 0.070, 0.16), s * 1.745, 1.65, -3.485);
  }
  // hinged front access panels (print Hinges x ±0.53, z 2.88..3.30)
  for (const s of [-1, 1]) for (let k = 0; k < 2; k++) {
    P.add('hullDetail', box(0.10, 0.035, 0.16), s * (0.18 + k * 0.34), 1.42, 3.06, -0.485, 0, 0);
  }
  // Recovery equipment remains conformal: a deck-clipped tow cable, paired
  // rear clevises, and service handles break up the broad engine surface.
  // (release 240: a flat 24 mm run on the bare deck ahead of the grille; arched over the grille it rose to 2.20)
  mount(P, 'hull', FITTINGS.towCable({
    mats: P.mats,
    pts: [[-1.22, 0, 0], [-0.62, 0, 0.05], [0, 0, 0.07], [0.62, 0, 0.05], [1.22, 0, 0]],
    r: 0.012, seg: 26, seed: 1015,
  }), 0, 2.088, -2.08);
  for (const s of [-1, 1]) {
    P.add('hullDetail', torus(0.105, 0.022, 14), s * 1.13, 0.86, -3.39,
      Math.PI / 2, 0, 0);
    for (let k = 0; k < 2; k++) P.add('hullDetail', box(0.28, 0.025, 0.035),
      s * 0.72, k === 0 ? 2.0885 : 2.102, -2.18 - k * 0.28);
  }
}

// The faceted diamond turret's measured stations, [zWorld, halfW, roofY, baseY] (pivot [0, 2.07, -0.90]).
const PL01_TURRET_STATIONS = [
  [0.98, 0.34, 2.56, 2.16],
  [0.44, 0.72, 2.79, 2.10],
  [-0.20, 1.10, 2.79, 2.075],
  [-0.88, 1.487, 2.79, 2.07],
  [-1.18, 1.487, 2.79, 2.07],
  [-2.17, 1.245, 2.79, 2.07],
  [-3.16, 0.95, 2.785, 2.09],
  [-3.40, 0.66, 2.60, 2.21],
  [-3.60, 0.09, 2.385, 2.355],
] as const;
const PL01_TURRET_SHOULDER_DEPTH = 0.30;
const PL01_TURRET_ROOF_INSET = 0.34;

/** The turret shell's upper surface at a turret-local plan point: the roof plate, or the in-leaning shoulder band
 * between the roof ring and the shoulder ring, as addPL01TurretShell builds them. Null outside the shoulder ring
 * (beyond it the wall leans back in underneath). Roof and cheek fittings seat on this. */
function pl01ShellTopY(context: PL01BuildContext, x: number, zLocal: number): number | null {
  const ST = PL01_TURRET_STATIONS, ax = Math.abs(x), z = zLocal - 0.90;
  for (let i = 0; i < ST.length - 1; i++) {
    const [zA, wA, rA, bA] = ST[i], [zB, wB, rB, bB] = ST[i + 1];
    if (z > zA || z < zB) continue;
    const t = (zA - z) / (zA - zB), lerp = (a: number, b: number): number => a + (b - a) * t;
    const roof = context.shellY(lerp(rA, rB) - 2.07);
    const shoulderT = PL01_TURRET_SHOULDER_DEPTH * context.turretHeightScale;
    const shoulder = Math.max(roof - shoulderT, context.shellY(lerp(bA, bB) - 2.07));
    const w = lerp(wA, wB), rw = Math.max(0.07, w - PL01_TURRET_ROOF_INSET);
    if (ax <= rw) return roof;
    return ax <= w ? roof + (shoulder - roof) * (ax - rw) / (w - rw) : null;
  }
  return null;
}

function addPL01TurretShell(P: PolishBuilderPort, context: PL01BuildContext): void {
  const { box, cylX, cylY, cylZ, torus } = KIT;
  const { is105, shellY, turretHeightScale, turretRoofLocalY } = context;
  const slab = orientedSlab;
  // ---- turret: the faceted diamond (joined two-band loft) -----------------
  // pivot [0, 2.07, -0.90]; stations from the measured plan/side polylines.
  // Turret-local: y0 = world - 2.07, z0 = world + 0.90. The redesigned
  // low-profile shell is 86.4% of the source height: a second 20% increase
  // over the approved 72% r4 shell, still measured about the unchanged ring.
  {
    const ST = PL01_TURRET_STATIONS;
    const shoulderT = PL01_TURRET_SHOULDER_DEPTH * turretHeightScale;  // upper in-lean band depth
    const baseIn = 0.26;     // lower wall inboard set-back at the base plane
    for (let i = 0; i < ST.length - 1; i++) {
      const [zA, wA, rA, bA] = ST[i], [zB, wB, rB, bB] = ST[i + 1];
      const zLA = zA + 0.90, zLB = zB + 0.90;
      const roofA = shellY(rA - 2.07), roofB = shellY(rB - 2.07);
      const baseA = shellY(bA - 2.07), baseB = shellY(bB - 2.07);
      const shA = Math.max(roofA - shoulderT, baseA);
      const shB = Math.max(roofB - shoulderT, baseB);
      const bwA = Math.max(0.08, wA - baseIn), bwB = Math.max(0.08, wB - baseIn);
      // lower out-leaning band: base ring -> widest shoulder ring
      P.add('turret', slab(
        [-bwA, baseA, zLA], [bwA, baseA, zLA], [bwB, baseB, zLB], [-bwB, baseB, zLB],
        [-wA, shA, zLA], [wA, shA, zLA], [wB, shB, zLB], [-wB, shB, zLB]));
      // upper in-leaning band: shoulder ring -> roof ring
      const rwA = Math.max(0.07, wA - PL01_TURRET_ROOF_INSET), rwB = Math.max(0.07, wB - PL01_TURRET_ROOF_INSET);
      P.add('turret', slab(
        [-wA, shA, zLA], [wA, shA, zLA], [wB, shB, zLB], [-wB, shB, zLB],
        [-rwA, roofA, zLA], [rwA, roofA, zLA], [rwB, roofB, zLB], [-rwB, roofB, zLB]));
    }
    // (2026-10-27: the nose cap that closed the front ring round the old housing's overlap is retired; the gun-face
    // housing, pl01GunAssembly.ts, owns the turret front round the gun)
    // tail cap
    P.add('turret', box(0.18, 0.03 * turretHeightScale, 0.06), 0, shellY(0.30), -2.705);
  }
  // roof plate seams (facet grammar, sub-pixel proud)
  P.add('turretDark', box(1.60, 0.014, 0.02), 0, shellY(0.722), -0.60);
  P.add('turretDark', box(0.02, 0.014, 2.10), -0.52, shellY(0.722), -1.35);
  P.add('turretDark', box(0.02, 0.014, 2.10), 0.52, shellY(0.722), -1.35);
  // Stealth-compatible applique: shallow faceted side panels, recessed
  // sensor faces and roof strakes.  They add styling/armor subdivision while
  // preserving the PL-01's intentionally clean, low-observable silhouette.
  for (const s of [-1, 1]) {
    for (let i = 0; i < 4; i++) {
      const z = 0.42 - i * 0.52;
      const x = 1.18 + Math.min(i, 2) * 0.055;
      P.add('turret', box(0.055, 0.24 * turretHeightScale, 0.42), s * x, shellY(0.40), z,
        -0.08, s * (0.10 + i * 0.035), 0);
      P.add('turretDark', box(0.018, 0.16 * turretHeightScale, 0.30), s * (x + 0.032), shellY(0.405), z,
        -0.08, s * (0.10 + i * 0.035), 0);
    }
    // (§5.290 dims-recovery: strake seats 0.755 -> 0.7225 / rib 0.790 ->
    // 0.7505 — the rib tops read 2.8629 across ten side columns and owned
    // heightM's p95 over the 2.828 grace edge; re-seated the runners stay
    // 3 cm proud of the roof plane with the dark rib line intact)
    P.add('turret', box(0.22, 0.055 * turretHeightScale, 1.28), s * 0.72, shellY(0.7225), -0.76,
      0, s * 0.06, 0);
    P.add('turretDark', box(0.15, 0.012, 1.14), s * 0.72, shellY(0.7505), -0.76,
      0, s * 0.06, 0);
    P.add('turret', box(0.24, 0.10, 0.26), s * 1.02, shellY(0.61), -1.86,
      -0.10, s * 0.14, 0);
    P.add('turretGlass', box(0.14, 0.055, 0.020), s * 1.02, shellY(0.62), -1.715,
      -0.10, s * 0.14, 0);
    // Two-stage cheek armor: a faceted carrier, recessed service seam, and
    // fasteners make each side read as layered armor rather than a flat slab.
    P.add('turret', box(0.075, 0.31 * turretHeightScale, 0.62), s * 1.30, shellY(0.35), 0.18,
      -0.08, s * 0.18, 0);
    P.add('turret', box(0.060, 0.27 * turretHeightScale, 0.48), s * 1.36, shellY(0.33), -0.42,
      -0.06, s * 0.13, 0);
    P.add('turretDark', box(0.012, 0.20 * turretHeightScale, 0.47), s * 1.342, shellY(0.36), 0.18,
      -0.08, s * 0.18, 0);
    for (const dz of [-0.22, 0.22]) for (const dy of [-0.09, 0.09]) {
      P.add('turretDetail', cylX(0.018, 0.020, 8), s * 1.39, shellY(0.36 + dy), 0.18 + dz,
        0, 0, Math.PI / 2);
    }
    // Four-corner laser-warning receivers with paired glass apertures.
    P.add('turretDetail', box(0.115, 0.105, 0.12), s * 1.18, shellY(0.58), 0.62,
      -0.05, s * 0.32, 0);
    P.add('turretGlass', box(0.045, 0.045, 0.016), s * 1.225, shellY(0.595), 0.67,
      -0.05, s * 0.32, 0);
  }
  // (§5.290 dims-recovery: seats 0.755 -> 0.705 — the blocks topped 2.86 on
  // three side columns; at 0.705 they ride 2.5 cm proud, the conformal
  // stealth-roof read, and the glass slits stay above the roof plane)
  for (const [x, z, yaw] of [[-0.34, 0.42, -0.12], [0, 0.34, 0], [0.34, 0.42, 0.12]]) {
    KIT.periscope(P, 'turretDetail', x, shellY(0.705), z, yaw);
  }

  // paired EO/hatch domes on the shoulders (print Cylinder.002/.004 —
  // crowns held at the published band 2.805, certified vs the print's 2.87)
  for (const s of [-1, 1]) {
    P.add('turret', cylY(0.275, 0.29, 0.075, 18), s * 1.02, shellY(0.6225), -0.11);
    P.add('turret', KIT.lathe([[0.275, 0], [0.24, 0.045], [0.13, 0.065], [0.02, 0.075]], 18),
      s * 1.02, shellY(0.66), -0.11);
    P.add('turretDark', torus(0.205, 0.012, 18), s * 1.02, shellY(0.685), -0.11);
  }
  // left EO head (print Cameras.001: x -0.9..-0.58, top 2.43, z 0.03..0.24)
  P.add('turret', box(0.30, 0.20, 0.20), -0.72, shellY(0.26), 1.02, -0.08, 0, 0);
  P.add('turretDark', box(0.22, 0.12, 0.03), -0.72, shellY(0.28), 1.125, -0.08, 0, 0);
  for (const dx of [-0.06, 0.06]) P.add('turretGlass', cylZ(0.042, 0.024, 12),
    -0.72 + dx, shellY(0.28), 1.148, Math.PI / 2, 0, 0);
  // central sight mast head (print Cameras @ z 0.09..0.29 — held at the
  // published band 2.80, print's 3.00 certified-capped)
  P.add('turret', cylY(0.115, 0.13, 0.30, 14), 0, shellY(0.55), 1.09);
  P.add('turret', box(0.26, 0.185, 0.24), 0, shellY(0.635), 1.09);
  P.add('turretDark', box(0.20, 0.10, 0.028), 0, shellY(0.645), 1.222);
  P.add('turretGlass', box(0.13, 0.06, 0.02), 0, shellY(0.645), 1.242);
  // Roof service panels, lifting eyes, and the modular mission-bay rack.
  for (const x of [-0.38, 0.38]) {
    P.add('turretDetail', box(0.50, 0.026 * turretHeightScale, 0.34), x, shellY(0.735), -0.58);
    P.add('turretDark', box(0.42, 0.012, 0.025), x, shellY(0.750), -0.58);
  }
  const roofStowage = FITTINGS.stowageRack({
    mats: P.mats, w: 1.10, d: 0.34, h: 0.17, rails: 2, fill: 0.42,
    seed: is105 ? 1052 : 1051,
  });
  roofStowage.name = 'pl01_roof_stowage';
  mount(P, 'turret', roofStowage, 0, turretRoofLocalY + 0.01, -2.12);
}

function addPL01RemoteWeaponStation(P: PolishBuilderPort, context: PL01BuildContext): void {
  const { is105, turretRoofLocalY } = context, q = Boolean(P.q);
  // ---- RWS / CROWS -------------------------------------------------------
  // Base PL-01 keeps the print's laterally parked low-observable RWS. The
  // 105-mm demonstrator receives a forward-aimed CROWS-style powered station
  // with a real roof plate -> slew ring -> pedestal -> cradle load path.
  if (!is105) {
    // RWS (the hump), inside the print's own spike window z -2.44..-2.08: heightM prices the side columns, so everything
    // over the shell stays within 0.27 m of depth and 1.02 m of the turret's frame (the station's old crown).
    // roof-guns-292 (Kevin, 2026-12-30: "do the rest"): it was a plain 0.52 m box standing round its own gun, whose
    // barrel, can and shield came out through its walls. It is a low-observable station now, parked across the turret as
    // before with the gun's axes and muzzle where they were: a bolted bearing, a low faceted base with its sight, two
    // cut arms, and the gun in a faceted cowl that lays with it.
    const x = -0.05, z = -1.33, yawY = turretRoofLocalY + 0.14, pivot = [x, yawY + 0.173, z + 0.036] as const;
    const roof = turretRoofLocalY - pivot[1], ringTop = roof + 0.060;
    const fixed = bucketSink((bucket, g, px, py, pz) => P.addEquipment(bucket, g, px, py, pz), pivot[0], pivot[1], z, q, true);
    fixed('paint', bevelled(0.46, 0.030, 0.34, 0.006, 0.006), 0, roof + 0.007, 0);
    bolts(fixed, 'steel', [-0.20, 0, 0.20].flatMap((a) => [-0.145, 0.145].map((c): XYZ => [a, roof + 0.022, c])), 'y+', 0.009, 0.007);
    const gun = sourceMachineGun(P as unknown as TankBuilderPort, [0, 0, 0], { name: 'pl01_rws_weapon', caliberMm: 7.62,
      yaw: [x, yawY, z], pivot, muzzle: [x, yawY + 0.177, z + 0.521] }, { merged: true });
    const put = stationSink(gun, ...pivot, q), zc = -0.036;
    const body: typeof put = (slot, ...rest) => put(slot === 'steel' ? 'paint' : slot, ...rest);
    gun.stage('yaw');
    slewBearing(body, q, 0, zc, roof + 0.018, ringTop, 0.158);
    slewHousing(body, ringTop - 0.004, [{ z: -0.185, half: 0.105, roof: 0.085, top: -0.236 }, { z: -0.115, half: 0.150, roof: 0.128, top: -0.206 },
      { z: 0.130, half: 0.150, roof: 0.128, top: -0.186 }, { z: 0.185, half: 0.120, roof: 0.095, top: -0.220 }], 0.010);
    trunnionArms(body, q, { arm: 0.112, t: 0.016, foot: -0.190, low: [-0.050, 0.075], boss: 0.036, cradle: 0.094, drive: 0 });
    // the sight on the base's nose under the barrel, and the belt's flexible run up beside the trunnion
    armouredCase(body, 'paint', { x: 0, y: -0.206, z: 0.215, w: 0.150, h: 0.090, d: 0.120 }, ['x+', 'x-'], 0.010);
    sightWindow(put, -0.022, -0.202, 0.276, 0.070, 0.044);
    opticEyes(put, q, 0.276, [[0.044, -0.190, 0.012], [0.044, -0.224, 0.008]]);
    put('steel', sweptTube([[0.060, -0.216, -0.150], [0.066, -0.190, -0.196], [0.060, -0.120, -0.200], [0.050, -0.070, -0.150]], 0.010, 6, q ? 9 : 6));
    gun.stage('pitch');
    libraryStationGun(gun, { cls: 'mag', x, boreY: pivot[1] + 0.004, pivotZ: pivot[2], muzzleZ: z + 0.521 });
    // the cowl: eight-sided armour round the receiver, falling away behind so its tail clears the base at full elevation
    const ring = (w: number, t: number, b: number, c: number, k: number): XY[] => [[-w + k, b], [w - k, b], [w, b + k], [w, t - c], [w - c, t], [-w + c, t], [-w, t - c], [-w, b + k]];
    put('paint', sectionSolid([{ z: -0.262, ring: ring(0.060, 0.050, -0.040, 0.020, 0.012) }, { z: -0.225, ring: ring(0.090, 0.078, -0.055, 0.032, 0.018) },
      { z: 0.055, ring: ring(0.094, 0.080, -0.082, 0.034, 0.020) }, { z: 0.150, ring: ring(0.064, 0.056, -0.062, 0.026, 0.018) }]));
    put('steel', turned([[0.018, 0.142], [0.040, 0.142], [0.040, 0.172], [0.034, 0.178], [0.026, 0.178], [0.026, 0.250], [0.018, 0.254]], q ? 16 : 10));
    put('paint', sectionSolid([{ z: -0.062, ring: ring(0.0965, 0.0825, -0.080, 0.035, 0.021) }, { z: -0.044, ring: ring(0.0965, 0.0825, -0.081, 0.035, 0.021) }]));
    for (const s of [-1, 1] as const) {
      serviceHatch(body, q, s, 0.093, -0.008, -0.140, 0.070, 0.110);
      bolts(put, 'steel', [0.036, -0.054].map((v): XYZ => [s * 0.0965, v, -0.053]), s > 0 ? 'x+' : 'x-', 0.006, 0.005);
    }
    roofHatch(body, q, 0, 0.076, -0.140, 0.104, 0.100);
    // parked across the turret, its barrel to the left
    gun.finish().rotation.y = Math.PI / 2;
  } else {
    // roof-guns-292: the CROWS was a stack of blocks fixed to the roof with the gun turning through them; the station
    // turns as one on its bearing now, on the same axes and muzzle: a bolted seat, a low faceted housing, two cut arms, a
    // railed cradle, the issue box, a hooded sight head and a raked shield with its embrasure.
    const x = -0.05, z = -1.20, yawY = turretRoofLocalY + 0.16, pivot = [x, yawY + 0.23825, z + 0.0468] as const;
    const roof = turretRoofLocalY - pivot[1], deck = -0.236, zc = -0.0468;
    const fixed = bucketSink((bucket, g, px, py, pz) => P.addEquipment(bucket, g, px, py, pz), pivot[0], pivot[1], z, q, true);
    fixed('paint', bevelled(0.62, 0.032, 0.50, 0.007, 0.007), 0, roof + 0.008, 0);
    bolts(fixed, 'steel', [-0.27, 0, 0.27].flatMap((a) => [-0.215, 0.215].map((c): XYZ => [a, roof + 0.024, c])), 'y+', 0.010, 0.008);
    const gun = sourceMachineGun(P as unknown as TankBuilderPort, [0, 0, 0], { name: 'pl01_105_crows_weapon', caliberMm: 12.7,
      yaw: [x, yawY, z], pivot, muzzle: [x, yawY + 0.24225, z + 0.7754] }, { merged: true });
    const put = stationSink(gun, ...pivot, q);
    const body: typeof put = (slot, ...rest) => put(slot === 'steel' ? 'paint' : slot, ...rest);
    gun.stage('yaw');
    slewBearing(body, q, 0, zc, roof + 0.018, roof + 0.078, 0.215);
    slewHousing(body, roof + 0.074, [{ z: -0.270, half: 0.150, roof: 0.120, top: -0.290 }, { z: -0.205, half: 0.215, roof: 0.190, top: -0.262 },
      { z: -0.110, half: 0.220, roof: 0.200, top: deck }, { z: 0.150, half: 0.220, roof: 0.200, top: deck }, { z: 0.225, half: 0.180, roof: 0.150, top: deck - 0.040 }], 0.012);
    trunnionArms(body, q, { arm: 0.168, t: 0.026, foot: deck, low: [-0.085, 0.085], boss: 0.050, cradle: 0.090, drive: 1 });
    gunShield(put, q, { x: 0, w: 0.440, low: -0.175, top: 0.128, z: 0.262, rake: -0.22, notch: [0.048, -0.100], stay: [deck - 0.012, 0.160] });
    gun.stage('pitch');
    libraryStationGun(gun, { cls: 'm2', x, boreY: pivot[1] + 0.004, pivotZ: pivot[2], muzzleZ: z + 0.7754, receiverBehind: 0.14 });
    railCradle(put, 0.092, -0.098, 0.010, -0.340, 0.170);
    ammunitionBox(put, q, { x: -0.264, y: -0.010, z: 0.060, w: 0.120, h: 0.190, d: 0.280, out: -1 });
    sideBracket(put, -0.088, -0.206, -0.066, [0.098, 0.150], 0.09);
    sideChute(put, q, -1, 0.258, 0.105, 0.055, 0.168, 0.010, 0.080, [0.078, 0.052]);
    sightHead(put, q, { x: 0.262, y: 0.010, z: 0.130, w: 0.130, h: 0.165, d: 0.200, inner: -1, cradleX: 0.086, hood: 0.040 });
    Object.assign(gun.finish().userData, { hasConnectedFeed: true, shieldVariant: 'armored' });
    P.turretG.userData.pl01RemoteStation = 'forward-crows';
  }
}

function addPL01RoofSuite(P: PolishBuilderPort, context: PL01BuildContext): void {
  const { box, cylY, cylZ, torus } = KIT;
  const { shellY, turretHeightScale, turretRoofLocalY } = context;
  // smoke banks: recessed multi-tube blocks on the tail deck (print
  // ExplosionTubes — held under the roof band)
  for (const s of [-1, 1]) {
    const smokeBank = FITTINGS.smokeBank({
      mats: P.mats, count: 6, r: 0.035, len: 0.24, splay: s * 0.92,
      pitch: -0.35, arc: 0.48, spacing: 0.078, slot: 'detail',
      rotation: [0, s * 0.12, -s * 0.06], seed: 1030 + (s > 0 ? 1 : 0),
    });
    smokeBank.name = `pl01_smoke_bank_${s < 0 ? 'left' : 'right'}`;
    mount(P, 'turret', smokeBank, s * 0.42, turretRoofLocalY + 0.01, -1.78);
  }

  // The low-profile redesign carries a complete roof suite on the compressed
  // shell rather than retaining the old single tower as the only landmark.
  const roofY = turretRoofLocalY;
  for (const [x, z, r] of [[-0.63, -0.38, 0.245], [0.61, -0.48, 0.225]]) {
    P.addCupola('turret', cylY(r, r + 0.018, 0.075, 18), x, roofY + 0.0375, z);
    P.addCupola('turret', cylY(r * 0.92, r * 0.96, 0.038, 18), x, roofY + 0.094, z);
    P.addEquipment('turretDark', torus(r * 0.82, 0.012, 18), x, roofY + 0.116, z);
    for (let i = 0; i < 5; i++) {
      const a = -1.10 + i * 0.55;
      P.addEquipment('turretDark', box(0.080, 0.045, 0.065),
        x + Math.sin(a) * (r + 0.035), roofY + 0.070,
        z + Math.cos(a) * (r + 0.035), 0, a, 0);
      P.addEquipment('turretGlass', box(0.052, 0.025, 0.012),
        x + Math.sin(a) * (r + 0.071), roofY + 0.074,
        z + Math.cos(a) * (r + 0.071), 0, a, 0);
    }
  }

  // Commander panoramic and gunner primary sights sit directly on the roof.
  P.addEquipment('turret', cylY(0.135, 0.15, 0.17, 16), -0.20, roofY + 0.085, 0.43);
  P.addEquipment('turret', box(0.29, 0.18, 0.25), -0.20, roofY + 0.22, 0.43);
  P.addEquipment('turretDark', box(0.23, 0.12, 0.025), -0.20, roofY + 0.22, 0.568);
  P.addEquipment('turretGlass', box(0.145, 0.070, 0.014), -0.20, roofY + 0.23, 0.584);
  P.addEquipment('turret', box(0.31, 0.16, 0.28), 0.52, roofY + 0.10, 0.36, -0.05, 0, 0);
  for (const dx of [-0.065, 0.065]) {
    P.addEquipment('turretGlass', cylZ(0.043, 0.020, 12),
      0.52 + dx, roofY + 0.11, 0.512, Math.PI / 2, 0, 0);
  }

  // Four recessed white/IR light pods are seated in painted cheek carriers.
  for (const s of [-1, 1]) for (const z of [0.62, 0.27]) {
    P.addEquipment('turret', box(0.19, 0.12, 0.15), s * 1.03, shellY(0.4083333333), z,
      -0.05, s * 0.16, 0);
    P.addEquipment('turretGlass', box(0.11, 0.065, 0.018), s * 1.075, shellY(0.425), z + 0.085,
      -0.05, s * 0.16, 0);
  }

  // 2026-10-08 (the owner's field standard in main 6763d7cc0, the coordinator's ruling on the lane's audit): no loader
  // weapon. The PL-01's secondary armament was its one remote module (a 7.62 or 12.7 mm gun or a 40 mm launcher) for a
  // crew of three with no loader, so the compact pintle MAG that stood beside the station is gone from both marks.

  // Short antenna whips, lifting eyes, and service boxes complete the roof.
  for (const [x, z, h, rake] of [[-0.88, -1.72, 0.42, -0.05], [0.86, -1.88, 0.36, 0.05]]) {
    // 2026-10-19 (owner float sweep): the right pot stood 50 mm over the falling roof edge; each pot drops onto the roof
    P.snapGroup('pl01-antenna-pot', () => P.addEquipment('turretDetail', cylY(0.035, 0.045, 0.065, 10), x, roofY + 0.0325, z),
      { mode: 'down', reachM: 0.08 });
    const whip = FITTINGS.antennaWhip({
      mats: P.mats, h, r: 0.010, rake, seed: 1070 + (x > 0 ? 1 : 0),
    });
    whip.name = x > 0 ? 'pl01_antenna_right' : 'pl01_antenna_left';
    mount(P, 'turret', whip, x, roofY + 0.065, z);
  }
  for (const s of [-1, 1]) {
    P.addEquipment('turretDetail', torus(0.075, 0.015, 12),
      s * 0.84, roofY + 0.06, -1.22, Math.PI / 2, 0, 0);
    P.addEquipment('turret', box(0.32, 0.11, 0.28), s * 0.80, roofY + 0.055, -1.58);
    P.addEquipment('turretDark', box(0.25, 0.018, 0.21), s * 0.80, roofY + 0.119, -1.58);
  }

  P.turretG.userData.pl01RoofSuiteReceipt = {
    revision: 'low-profile-r5', turretHeightScale, roofY,
    cupolas: 2, periscopes: 10, lights: 4, machineGuns: 2,
    allEquipmentSeated: true,
  };
  P.hullG.userData.pl01GlacisReceipt = {
    revision: 'raised-wedge-r2', upperProwY: 1.46, lowerProwY: 1.29,
    skirtProwY: 1.46, shoulderBridges: 2, aligned: true,
  };
}

function addPL01Gun(P: PolishBuilderPort, context: PL01BuildContext): void {
  const { is105, previousRoofLocalY, turretRoofLocalY } = context;
  // ---- gun: the fit's own shroud or shield in the turret-face housing ---------
  // axis world 2.38104 (pivot 2.07 + 0.31104); gun pivot world z 0.55. Owner 2026-10-27 ("make the pl-01's gun and
  // gun assembly properly match with turret and gun housing on it ... two varieties for the 105 and normal versions"):
  // the 120 is the MSPO 2013 mock-up's long shroud and slotted brake, the 105 a compact shield and a sleeved tube with
  // its evacuator (pl01GunAssembly.ts). Until then both carried one six-facet housing that overlapped a fixed nose cap,
  // so at full elevation the housing lifted clear of the nose and the cap stood out beneath it.
  P.gunG.userData.pl01GunHousingReceipt = addPL01GunAssembly(P, is105, turretRoofLocalY);
  muzzleBore(P, is105 ? { r: 0.09, boreR: 0.0525 } : { r: 0.10, boreR: 0.06 });
  const hullMark = P.spec.visual.number || (is105 ? 'PL-105' : 'PL-01');
  P.decal('hull', 'number', hullMark, 0.26, [-1.906, 1.62, -0.60], -Math.PI / 2);
  P.decal('hull', 'number', hullMark, 0.26, [1.906, 1.62, -0.60], Math.PI / 2);
  P.topY = Math.max(P.topY || 0, 1.48 + (turretRoofLocalY - previousRoofLocalY));
}

function buildPL01(P: PolishBuilderPort): void {
  const context = createPL01BuildContext(P);
  addPL01HullBody(P, context);
  addPL01SkirtsAndRunningGear(P, context);
  addPL01HullFurniture(P, context);
  addPL01TurretShell(P, context);
  addPL01RemoteWeaponStation(P, context);
  addPL01RoofSuite(P, context);
  addPL01Gun(P, context);
  if (context.is105) {
    addEscortFieldKit(P,ESCORT_FIELD_KITS.pl01_105);
    addPL01FieldTurret(P,context.turretRoofLocalY,(x,z)=>pl01ShellTopY(context,x,z));
  }
}

export const POLAND_PROFILES = {
  t72m1_jaguar: { build: buildJaguarModern },
  pt91a_twardy: { build: buildPT91Twardy },
  pl01: { build: buildPL01 },
  pl01_105: { build: buildPL01 },
  pt64_tur: { build: (P: TankBuilderPort) => buildPT64Tur(P) },
} satisfies VehicleProfileRecord;
