// Additional first-party Cold-War and modern combat rows. Each variant clones
// the nearest researched donor and applies explicit identity/balance changes;
// visual geometry remains in the demand-loaded procedural family builders.
import { TANK_SPECS, ALL_TANK_IDS, fitArmorToDims } from './specs.ts';
import { tankSeedId } from './tankIdAliases.ts';
import {T72BU_X_SOURCE_DATUMS,createT72BUXArmorZones} from './t72buXArmor.ts';
import { REVOLUTION_PROTO_FRAME } from './profiles/leopardRevolutionPrototypeFrame.ts';
import {
  LEOPARD_IMPROVED_AUTHORED_WIDTH_M,
  LEOPARD_IMPROVED_HULL_WIDTH_SCALE,
  scaleLeopardImprovedHullArmor,
} from './profiles/leopardImprovedHull.ts';
import { DONOR_SPECS, TKX_PROTOTYPE_FRAME, donorSpec } from './donorSpecs.ts';
import {
  apfsdsPenetration as apfsdsPens,
  frontPlate,
  LEOPARD1A5_262_GUN_PITCH_BY_YAW_DEG,
  modernArmor,
  reactivePlate,
  shell,
  type ArmorEnvelope,
  type ArmorPlate,
  type MutableVec3Tuple,
  type Vec3Tuple,
} from './specHelpers.ts';
import { rateChallenger1Armor, type Challenger1HullFront } from './challenger1Armor.ts';
import {
  CHALLENGER1_SUPPLIED_DATUMS, CHALLENGER1_SUPPLIED_MANTLET_FACE,
} from './profiles/challenger1XSuppliedFrame.ts';
import { applySourceXWesternAuxArmor } from './sourceXWesternAuxArmor.ts';
import { stripSilhouetteDimensions } from './fleetSpecRegistry.ts';
import type {
  FleetDimensions,
  FleetGunSpec,
  FleetTankSpec,
  FleetVisualSpec,
} from './specContracts.ts';

type VariantPatch = Omit<Partial<FleetTankSpec>, 'armor' | 'dims' | 'gun' | 'visual'> & {
  armor?: ArmorEnvelope;
  dims?: Partial<FleetDimensions>;
  gun?: Partial<FleetGunSpec>;
  visual?: Partial<FleetVisualSpec>;
};

interface MerkavaGunOptions {
  readonly reloadS: number;
  readonly accuracy: number;
  readonly aimTimeS: number;
  readonly kinetic: readonly [number, number, number, number, number];
  readonly heat: readonly [number, number];
  readonly heDamage: number;
  readonly moduleDmg: number;
  readonly bloom: Partial<FleetGunSpec['bloom']>;
}

interface MerkavaArmorOptions {
  readonly glacis: readonly [number, number];
  readonly lower: readonly [number, number];
  readonly wedge: readonly [number, number];
  readonly notch: readonly [number, number];
  readonly side: readonly [number, number];
}

const copy = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;
const tankSpecs: Record<string, FleetTankSpec> = TANK_SPECS;

// Registered specs first, then the unregistered donor templates (leo2a7,
// t72b3, merkava4, t72b_1987) that were hidden saved records until 2026-09-23.
function requireFleetSpec(id: string): FleetTankSpec {
  return donorSpec(tankSpecs, id);
}

function armorWithoutEra(
  baseId: string,
  reject: (owner: 'hull' | 'turret', name: string) => boolean,
): ArmorEnvelope {
  const armor = copy(requireFleetSpec(baseId).armor);
  armor.hullPlates = armor.hullPlates.filter(
    (plate) => plate.kind !== 'era' || !reject('hull', plate.name),
  );
  armor.turretPlates = armor.turretPlates.filter(
    (plate) => plate.kind !== 'era' || !reject('turret', plate.name),
  );
  return armor;
}

function abramsReactiveArmor(baseId: string, idPrefix: string): ArmorEnvelope {
  // Plate names keep their schema-1 spelling (tankIdAliases.ts), so a rename never renames a hit zone.
  const prefix = tankSeedId(idPrefix);
  const armor = copy(requireFleetSpec(baseId).armor);
  // The donor M1A2 now owns live ERA zones for its visible cassette arrays.
  // Derivative marks replace those zones with their own namespace rather
  // than inheriting overlapping copies of the donor registration.
  armor.hullPlates = armor.hullPlates.filter((plate) => plate.kind !== 'era');
  armor.turretPlates = armor.turretPlates.filter((plate) => plate.kind !== 'era');
  armor.hullPlates.push(
    reactivePlate(`${prefix}_skirt_era_R`, 'right'),
    reactivePlate(`${prefix}_skirt_era_L`, 'left'),
  );
  armor.turretPlates.push(
    reactivePlate(`${prefix}_turret_era_R`, 'right'),
    reactivePlate(`${prefix}_turret_era_L`, 'left'),
  );
  return armor;
}

function make(
  baseId: string,
  id: string,
  name: string,
  nation: string,
  patch: VariantPatch = {},
): FleetTankSpec {
  const donor = requireFleetSpec(baseId);
  const spec = copy(donor);
  if (baseId === 'leo1a5') spec.gunPitchByYawDeg = LEOPARD1A5_262_GUN_PITCH_BY_YAW_DEG;
  spec.id = id;
  spec.name = name;
  spec.nation = nation;
  spec.variantOf = baseId;
  spec.publicVisualFallback = baseId;
  delete spec.community;
  const baseGun = spec.gun;
  const baseDims = spec.dims;
  const baseVisual = spec.visual;
  Object.assign(spec, patch);
  if (patch.gun) spec.gun = { ...baseGun, ...patch.gun };
  if (patch.dims) spec.dims = { ...baseDims, ...patch.dims };
  if (patch.visual) spec.visual = { ...baseVisual, ...patch.visual };
  // MODULE HITBOXES (module_hitbox r1): the visual renders at spec.dims (the
  // geometry gate enforces it) while the copied armor stayed donor-sized —
  // e.g. m60a1 carried Leopard-1-sized armor 1.2 m shorter than its render,
  // so shots at the rendered turret resolved as air. Refit the copy.
  if (patch.dims) fitArmorToDims(spec.armor, baseDims, spec.dims);
  return spec;
}

/** 258 (vehicles-hit-volume-fit-258): the M60A1 copies the Leopard 1A5's armour and with it the Leopard's spaced side
 * skirts; no M48 or M60 draws one (nor had one), and the copied plates stood 20 cm off the hull and 27 cm past its
 * rear: armour where nothing is drawn. The whole Patton line derives from this spec (the M46, M47, M48A5, M60A2 and
 * M60A3). */
function withoutSkirts(spec: FleetTankSpec): FleetTankSpec {
  spec.armor.hullPlates = spec.armor.hullPlates.filter((plate) => !/^skirt_[LR]$/.test(plate.name ?? ''));
  return spec;
}

function makeRevolutionPrototype(): FleetTankSpec {
  const spec = make('leo2a7', 'leo2_revolution_proto', 'Leopard 2 Revolution Proto', 'Germany', {
    hp: 2550, weightTons: 60, topSpeedKmh: 70,
    dims: { hullLengthM: 7.72, overallLengthM: 9.97, widthM: 4.00, heightM: 2.64 },
  });
  // The redesigned turret keeps the authored gun station. Replace the stale
  // donor firing frame so shells and barrel collision follow the visible gun.
  spec.armor.turretPivot = [...REVOLUTION_PROTO_FRAME.turretPivot];
  spec.armor.gunPivot = [...REVOLUTION_PROTO_FRAME.gunPivot];
  spec.armor.gunBarrel.lengthM = REVOLUTION_PROTO_FRAME.barrelLengthM;
  spec.armor.gunBarrel.radiusM = REVOLUTION_PROTO_FRAME.barrelRadiusM;
  return spec;
}

function makeLeopardImproved(): FleetTankSpec {
  const spec = make('leo2a7', 'leo2_improved', 'Leopard 2 Improved', 'Germany', {
    hp: 2650, weightTons: 66.5, topSpeedKmh: 63,
    // Preserve the configured height and broad-body P95 datum. Narrow only
    // the hull after the donor fit so the turret armor does not shrink.
    dims: { hullLengthM: 7.72, overallLengthM: 10.97,
      widthM: LEOPARD_IMPROVED_AUTHORED_WIDTH_M,
      heightM: 2.87, silhouetteHeightM: 2.50 },
  });
  scaleLeopardImprovedHullArmor(spec.armor, LEOPARD_IMPROVED_HULL_WIDTH_SCALE);
  spec.dims.widthM *= LEOPARD_IMPROVED_HULL_WIDTH_SCALE;
  return spec;
}

function merkavaGun({
  reloadS, accuracy, aimTimeS, kinetic, heat, heDamage, moduleDmg, bloom,
}: MerkavaGunOptions): FleetGunSpec {
  const gun = copy(requireFleetSpec('merkava4').gun);
  gun.reloadS = reloadS;
  gun.baseAccuracy = accuracy;
  gun.aimTimeS = aimTimeS;
  gun.bloom = { ...gun.bloom, ...bloom };
  Object.assign(gun.shells[0], {
    pen100Mm: kinetic[0], pen1000Mm: kinetic[1], pen2000Mm: kinetic[2],
    dmg: kinetic[3], velocityMps: kinetic[4], moduleDmg,
  });
  Object.assign(gun.shells[1], {
    pen100Mm: heat[0], pen1000Mm: heat[0], dmg: heat[1], moduleDmg,
  });
  Object.assign(gun.shells[2], { dmg: heDamage, moduleDmg });
  return gun;
}

function merkavaArmor({ glacis, lower, wedge, notch, side }: MerkavaArmorOptions): ArmorEnvelope {
  const armor = copy(requireFleetSpec('merkava4').armor);
  const ratings: Partial<Record<string, readonly [number, number]>> = {
    upper_glacis: glacis,
    lower_front: lower,
    turret_wedge_R: wedge,
    turret_wedge_L: wedge,
    gun_notch: notch,
    turret_side_R: side,
    turret_side_L: side,
  };
  for (const plate of [...armor.hullPlates, ...armor.turretPlates]) {
    const rating = ratings[plate.name];
    if (!rating) continue;
    [plate.keMm, plate.ceMm] = rating;
  }
  return armor;
}

// T-72B obr. 1985 left the saved fleet on 2026-09-23 (hidden-fleet cleanup);
// its make() row stays the combat donor of t72m1_jaguar (poland.ts) and
// t72b_1987 (sourceXSecondWaveSpecs.ts) as an unregistered template.
DONOR_SPECS.t72b_1987 = make('t72b3', 't72b_1987', 'T-72B obr. 1985', 'USSR/Russia',
  { hp: 1950, weightTons: 44.5, topSpeedKmh: 60, reverseSpeedKmh: 12, gun: { reloadS: 7.2 } });

function makePendekar():FleetTankSpec {
const spec=make('t72b3', 'pt91m', 'PT-91M Pendekar', 'Poland',
    { hp: 2150, weightTons: 48.5, topSpeedKmh: 70, reverseSpeedKmh: 20,
      gun: {
        reloadS: 7.0,
        shells: requireFleetSpec('t72b3').gun.shells.map((round, index) => ({
          ...round,
          ...(index === 0 ? { dmg: 520, pen100Mm: 720, pen1000Mm: 665, pen2000Mm: 590 }
            : index === 1 ? { dmg: 480 } : { dmg: 585 }),
        })),
      },
      visual: {
        scheme: 'stripes', base: '#394b3c', weather: '#53604a',
        patches: ['#202820', '#4a3b30', '#70634a'], camoScale: 0.42,
        marking: 'number', number: '312', trackWidthM: .56169,
      },
      dims: { ...T72BU_X_SOURCE_DATUMS.dims, widthM:3.66 } });
  // Owner-selected first-party T-72BU shape; retain Pendekar combat balance.
  spec.variantOf='t72bu';spec.publicVisualFallback=null;
  const {turretPivot,trunnion,muzzleZ}=T72BU_X_SOURCE_DATUMS;
  spec.armor.turretPivot=[...turretPivot];
  spec.armor.gunPivot=[trunnion[0]-turretPivot[0],trunnion[1]-turretPivot[1],trunnion[2]-turretPivot[2]];
  spec.armor.gunBarrel.lengthM=muzzleZ-trunnion[2];spec.armor.gunBarrel.radiusM=.129446;
  // The rendered rectangular arrays use these semantic fields; exact native
  // triangles and the rebuilt permanent shell are regenerated into anatomy.
  spec.armor.hullPlates=spec.armor.hullPlates.filter(p=>!p.era);
  spec.armor.turretPlates=spec.armor.turretPlates.filter(p=>!p.era);
  const zones=createT72BUXArmorZones();
  spec.armor.hullPlates.push(...zones.hullPlates);spec.armor.turretPlates.push(...zones.turretPlates);
  return spec;
}

/** The Challenger 1 combat row (release 262: the Mk 1, the Mk 2 and the fictional FV4030/5 and FV4030/6 share it; a
 *  fresh object per call), on the Challenger 2's plate layout rated with the Challenger 1's public armour estimates
 *  (challenger1Armor.ts). */
const challenger1Row = (hull: Challenger1HullFront): VariantPatch => ({
      armor: rateChallenger1Armor(copy(requireFleetSpec('challenger2').armor), hull),
      // Tier IX late-Cold-War heavy MBT: strong protection and a dependable
      // rifled-gun cycle, paid for with lower agility than its faster peers.
      hp: 2350,
      enginePowerHp: 1200, weightTons: 62, topSpeedKmh: 56, reverseSpeedKmh: 20,
      hullTraverseDegS: 34,
      terrainResistance: { hard: 0.75, medium: 0.88, soft: 1.60 },
      turretTraverseDegS: 34, gunPitchDegS: 28,
      gun: {
        reloadS: 6.7, baseAccuracy: 0.28, aimTimeS: 1.8,
        bloom: { move: 0.05, hullRot: 0.07, turret: 0.07, afterShot: 2.25 },
        shells: [
          shell('L26A1 CHARM-1', 'APFSDS', 120,
            apfsdsPens(620)[0], apfsdsPens(620)[1], 520, 1650,
            { pen2000Mm: apfsdsPens(620)[2] }),
          shell('L31A7 HESH', 'HE', 120, 150, 150, 620, 670),
          shell('L34 WP Smoke', 'HE', 120, 10, 10, 100, 650),
        ],
      },
      dims: { hullLengthM: 8.32, overallLengthM: 11.5, widthM: 3.52, heightM: 2.95 } });

/** The owner's 266 pick from the Challenger 1 camo sheet (2026-10-31, "mix of 1980s and stone"): the 1980s BAOR NATO
 *  green with large black patches for the Mk 1 and Mk 2 and the FV4030s built on them (the Op Granby Mk 3 goes plain
 *  stone, sourceXSecondWaveSpecs.ts). camoScale 0.8 draws the period scheme's large patches. The shared paint's field
 *  art gives a three-colour palette's first patch 18 % of the hull and its second 36 %: the base repeated as the first
 *  patch leaves the black on about 30 %, the sparse patches of the sheet the owner picked from (a lone black patch
 *  covered half the hull). */
const challenger1BaorCoat = () => ({ scheme: 'nato', base: '#414c38', weather: '#48543e', patches: ['#414c38', '#1e201d'], camoScale: 0.8 });

/** A real Challenger 1 mark on the supplied-file build (release 262; owner 2026-10-28: the Mk 3's turret "is what it is
 *  actually like"): the build's dimensions, turret ring, trunnion and muzzle, and its installed skirts as the spaced
 *  armour, as the Mk 3 takes them (sourceXSecondWaveSpecs.ts), without the Op Granby applique. */
function onChallenger1SuppliedBuild(id: string, name: string): FleetTankSpec {
  const D = CHALLENGER1_SUPPLIED_DATUMS, row = challenger1Row('early');
  const spec = make('challenger2', id, name, 'UK', { ...row, dims: { ...D.dims }, visual: challenger1BaorCoat() });
  stripSilhouetteDimensions(spec.dims);
  spec.armor.turretPivot = [...D.turretPivot];
  spec.armor.gunPivot = [D.trunnion[0] - D.turretPivot[0], D.trunnion[1] - D.turretPivot[1], D.trunnion[2] - D.turretPivot[2]];
  spec.armor.gunBarrel.lengthM = D.muzzleZ - D.trunnion[2];
  applySourceXWesternAuxArmor(spec, id);
  drawChallenger1MantletSlot(spec.armor);
  return spec;
}

/** Release 280 (Main's ruling B, 2026-11-28: "the armour follows the drawing"): the mantlet slot measured on the drawn
 *  build, as the KF51 EVO's mantlet is (kf51Specs.ts). The Challenger 2 layout's plate, calibrated onto the turret's
 *  asymmetric bounds (x -1.424..+1.4765, the earlier courses' authored asymmetry), stood at x -0.204..+0.256: centred 26 mm
 *  right of the turret's axis, so the right cheek's inner 43 mm read the slot and the left cheek's 9 mm did not. This one
 *  stands on the drawn mantlet, symmetric about the axis. Its name, thickness and
 *  ratings are the template's (rateChallenger1Armor and the balance pass's turret front reach it by name); `drawn` keeps
 *  the calibration from moving it, and `template` is what a variant on another build takes back (sourceXFleetSpecs.ts).
 *  Authored before the 1.10 size (vehicleSizePolicy.ts scales every plate).
 *  Release 280 r2 (Main 2026-11-28, from the CR2 mantlet lane): the gun now pitches a mantlet block between the cheeks
 *  (challenger1XSuppliedGun.ts addMantlet), so the plate keeps the template's gunFollow (on main it pitches with the gun;
 *  the first drawn plate dropped it and stood turret-fixed) and lies on the block's face at 0 degrees of pitch
 *  (CHALLENGER1_SUPPLIED_MANTLET_FACE, the block's nose): its window, its plane and its lean (upright), not the opening
 *  round the block nor the template's place 0.25-0.35 m ahead of it ("The template's depth in ruling B was about keeping
 *  its thickness and ratings, not a position that floats"). */
function drawChallenger1MantletSlot(armor: ArmorEnvelope): void {
  const index = armor.turretPlates.findIndex((plate) => plate.name === 'mantlet_slot');
  if (index < 0) throw new Error('Challenger 1: the mantlet slot plate is missing');
  const template = armor.turretPlates[index], o = CHALLENGER1_SUPPLIED_MANTLET_FACE;
  armor.turretPlates[index] = {
    ...frontPlate(template.name, template.physicalMm, o.halfWidth, o.bottomY, o.faceZ, o.topY, o.faceZ,
      { keMm: template.keMm, ceMm: template.ceMm, gunFollow: template.gunFollow }),
    drawn: true, template,
  };
}

const SPECS: FleetTankSpec[] = [
  onChallenger1SuppliedBuild('challenger1_mk2', 'Challenger 1 Mk.3'),
  // Release 262 (owner 2026-10-27, "so we can have annother mk"): the Mk 1, on the Mk 2's build and combat row.
  onChallenger1SuppliedBuild('challenger1_mk1', 'Challenger 1 Mk 1'),
  // Release 262 (owner 2026-10-28: "use the weird turrets we invented to make nnew tanks like ... X variants"): the
  // fictional FV4030/5 (the wide wedge turret and an applique kit after the Op Granby fit) and FV4030/6
  // (the sleek turret) on the hull rebuilt from the Challenger 1's references, on the Challenger 1's combat row.
  make('challenger2', 'challenger_x', 'FV4030/5', 'UK', { ...challenger1Row('late'), visual: challenger1BaorCoat() }),
  make('challenger2', 'challenger_x_sleek', 'FV4030/6', 'UK', { ...challenger1Row('early'), visual: challenger1BaorCoat() }),
  make('chieftain_mk9', 'chieftain3', 'Chieftain Mk.5', 'UK',
    { hp: 1850, topSpeedKmh: 48, gun: { reloadS: 7.8 },
      visual: { trackWidthM: 0.656 },
      dims: { hullLengthM: 7.52, overallLengthM: 10.79, widthM: 3.50, heightM: 2.90 } }),
  // Warrior gun rebuild (AFV support round): the cloned Bradley loadout left
  // 25 mm ammo + a TOW rail on a vehicle that mounts neither — and the old
  // gun-level 0.45 s reload applied to that inherited TOW (900 dmg HEAT at
  // 2 rps). Real 30 mm RARDEN belts, per-shell reloads, no missile.
  // 268: the Warrior keeps the Bradley armour its plates were fitted to (modern3Specs.ts before the M2A2's re-measure
  // to the owner's model); the Milan, the TES(H) and the Ares clone this row.
  make('m2a2_bradley', 'fv510', 'FV510 Warrior', 'UK',
    { hp: 1400, weightTons: 25.4, topSpeedKmh: 75, hullTraverseDegS: 45,
      armor: modernArmor({
        hl: 3.27, hw: 1.635, inW: 0.95, floor: 0.45, trkTop: 0.95, roofY: 1.90,
        turretPivot: [0, 1.895, -0.45], gunPivot: [-0.075, 0.375, 0.60],
        barrelLenM: 2.30, barrelRadM: 0.038,
        glacis: [40, 60, 60], lower: [40, 50, 50], side: [30, 30, 30],
        skirt: [25, 30, 60], rear: 25, roof: 20,
        tw: 0.82, tFrontZ: 0.98, tRearZ: -1.05, tH: 0.87,
        cheek: [35, 60, 60], tSide: [30, 30, 30], tRear: 25, tRoof: 20,
        mantlet: [40, 60, 60], loader: false,
      }),
      gun: {
        caliberMm: 30, reloadS: 0.75, soundProfile: 'rarden-l21a1',
        shells: [
          { name: 'L14A2 APDS-T', type: 'APFSDS', caliberMm: 30, pen100Mm: 96, pen1000Mm: 86,
            dmg: 90, velocityMps: 1175, moduleDmg: 30, tracer: 'APFSDS',
            pen2000Mm: 76, reloadS: 0.75, count: 130 },
          { name: 'L13A1 HE-T', type: 'HE', caliberMm: 30, pen100Mm: 8, pen1000Mm: 8,
            dmg: 82, velocityMps: 1070, moduleDmg: 30, tracer: 'HE',
            pen2000Mm: 8, reloadS: 0.75, count: 120 },
        ],
      },
      dims: { hullLengthM: 6.34, overallLengthM: 6.34, widthM: 3.03, heightM: 2.80 } }),
  // Independent prototype: retained chassis and combat data, owner-directed
  // ancestor turret (2026-09-23), distinct from the current Revolution.
  makeRevolutionPrototype(),
  make('leo2a7', 'leo2_revolution', 'Leopard 2 Revolution', 'Germany',
    { hp: 2550, weightTons: 60, topSpeedKmh: 70,
      // Published basic height excludes the elevated weapon-station hood.
      // Owner source measured hood top is 2.866 m above its track datum.
      dims: { hullLengthM: 7.72, overallLengthM: 9.97, widthM: 4.00,
        heightM: 2.64, silhouetteHeightM: 2.866 } }),
  make('leo2a4', 'leo2a4_v', 'Leopard 2A4 V', 'Germany',
    { hp: 2350, weightTons: 59.5, gun: { reloadS: 6.4 },
      dims: { hullLengthM: 7.72, overallLengthM: 9.97, widthM: 3.75, heightM: 2.64 },
      // bakeDirt deck equalizer (f243966; r10 A/B: deck med -> 56.6 toward
      // ref 59.9, deck sub45 -507, hero-rr -307, gear/rear/glacis identical;
      // caution logged: deck over92 72 -> 154 vs ref 29 — critic adjudicates).
      visual: { bakeDirtDeckEq: true } }),
  makeLeopardImproved(),
  make('m1a1', 'm1a1ha', 'M1A1HA Abrams', 'USA',
    { hp: 2350, weightTons: 62, gun: { reloadS: 6.3 },
      // §5.73-1 P95 datum: the owner-mandatory full-vehicle ghillie now
      // includes the shielded commander's weapon. Its broad, physically
      // seated cover measures a 2.80 m combat envelope; 2.44 m remains the
      // bare turret datum and is no longer honest for this configured mark.
      dims: { heightM: 2.80 } }),
  make('m1a1_abrams_hc', 'm1a1_abrams_aim', 'M1A1 Abrams AIM', 'USA',
    { hp: 2600, weightTons: 66.8, gun: { reloadS: 6.0 },
      armor: abramsReactiveArmor('m1a1_abrams_hc', 'm1a1_abrams_aim'),
      // §5.73-1 P95 datum: elevated armored CROWS plus its seated ghillie
      // cover measures 3.44 m on the authoritative mask.
      dims: { heightM: 3.44 } }),
  // m1a1_abrams_fep (§5.07 owner order 2026-08-07): M1A2 SEPv3 — redesignated
  // M1A2C in Sept 2018; first shown AUSA Oct 2015. PURE PROCEDURAL variant
  // on the m1a1_abrams_hc family rig (ABRAMS_PROFILES m1a1_abrams_fep) — NO recovered GLB
  // ships or registers for this id (the local m1a2_sepv3_dannzjs.glb is a
  // measurement-influence source only: its print is the adjudicated
  // mislabeled-Leopard/odd-dims asset, see docs/references/tanks/m1a2.md;
  // footprint stays 7.93/9.77/3.66; §5.73-1 now derives height from the
  // mandatory-kit P95 envelope (3.18 below). community: null — original
  // build, nothing recovered to credit.
  make('m1a1_abrams_hc', 'm1a1_abrams_fep', 'M1A2 SEPv3', 'USA',
    { hp: 2700, weightTons: 67.5, gun: { reloadS: 5.8 },
      armor: abramsReactiveArmor('m1a1_abrams_hc', 'm1a1_abrams_fep'),
      // FALSE-0 four-box + temporary 1024 datum replica: the wide/low CROWS
      // plus mandatory ghillie cover measures a 3.18 m P95 envelope.
      dims: { heightM: 3.18 }, community: null, visual: { number: '34' } }),
  // DUAL-GATE GRADUATE (2026-07-31, commit 0f5cd55): m60a1's procedural build
  // passed geometry min 90.7 + shaded parity min 9/10 — the procedural model
  // ships EVERYWHERE (local + public), so no
  // publicVisualFallback: its own regenerated icons are legal to distribute.
  withoutSkirts(make('leo1a5', 'm60a1', 'M60A1 Patton', 'USA',
    { hp: 2050, weightTons: 49.7, topSpeedKmh: 50, reverseSpeedKmh: 16,
      gun: {
        reloadS: 6.8, baseAccuracy: 0.30, aimTimeS: 1.8,
        shells: requireFleetSpec('leo1a5').gun.shells.map((round, index) => ({
          ...round,
          ...(index === 0
            ? { pen100Mm: 570, pen1000Mm: 530, pen2000Mm: 480, dmg: 440 }
            : index === 1
              ? { pen100Mm: 540, pen1000Mm: 540, dmg: 440 }
              : { dmg: 520 }),
        })),
      },
      publicVisualFallback: null, community: null,
      dims: { hullLengthM: 6.946, overallLengthM: 9.436, widthM: 3.631, heightM: 3.27 } })),
  makePendekar(),
  make('merkava4', 'merkava1b', 'Merkava Mk.1B', 'Israel',
    { hp: 1900, weightTons: 60, topSpeedKmh: 46, gun: { reloadS: 7.8 },
      dims: { hullLengthM: 7.45, overallLengthM: 8.63, widthM: 3.70, heightM: 2.65 } }),
  make('merkava4', 'merkava2b', 'Merkava Mk.2B', 'Israel',
    { hp: 2200, enginePowerHp: 1000, weightTons: 63,
      topSpeedKmh: 46, reverseSpeedKmh: 18, hullTraverseDegS: 32,
      turretTraverseDegS: 32, gunPitchDegS: 26, gunDepressionDeg: 8,
      terrainResistance: { hard: 0.85, medium: 0.95, soft: 1.75 },
      gun: merkavaGun({
        reloadS: 6.9, accuracy: 0.31, aimTimeS: 1.9,
        kinetic: [794, 722, 650, 525, 1680], heat: [600, 485],
        heDamage: 600, moduleDmg: 120,
        bloom: { move: 0.075, hullRot: 0.095, turret: 0.075, afterShot: 2.35 },
      }),
      armor: merkavaArmor({
        glacis: [500, 750], lower: [250, 350], wedge: [650, 1000],
        notch: [380, 450], side: [350, 500],
      }),
      dims: { hullLengthM: 7.45, overallLengthM: 8.78, widthM: 3.70, heightM: 2.65 } }),
  make('merkava4', 'merkava2d', 'Merkava Mk.2D', 'Israel',
    { hp: 2150, weightTons: 65, topSpeedKmh: 50, gun: { reloadS: 7.2 },
      dims: { hullLengthM: 7.45, overallLengthM: 8.78, widthM: 3.70, heightM: 2.65 } }),
  // merkava3b REMOVED BY OWNER 2026-08-06 ('remove merkava mk 3b') —
  // builder code stays dormant in merkava.js; packet is historical.
  make('merkava4', 'merkava3c', 'Merkava Mk.3C', 'Israel',
    { hp: 2450, enginePowerHp: 1200, weightTons: 65,
      topSpeedKmh: 60, reverseSpeedKmh: 20, hullTraverseDegS: 36,
      turretTraverseDegS: 36, gunPitchDegS: 28, gunDepressionDeg: 8,
      terrainResistance: { hard: 0.78, medium: 0.88, soft: 1.60 },
      gun: merkavaGun({
        reloadS: 6.2, accuracy: 0.29, aimTimeS: 1.7,
        kinetic: [830, 755, 680, 540, 1685], heat: [620, 500],
        heDamage: 610, moduleDmg: 125,
        bloom: { move: 0.06, hullRot: 0.08, turret: 0.055, afterShot: 2.15 },
      }),
      armor: merkavaArmor({
        glacis: [540, 800], lower: [270, 380], wedge: [700, 1080],
        notch: [400, 480], side: [360, 520],
      }),
      dims: { hullLengthM: 7.60, overallLengthM: 9.04, widthM: 3.72, heightM: 2.66 } }),
  make('merkava4', 'merkava3_baz', 'Merkava Mk.3D', 'Israel',
    { hp: 2500, enginePowerHp: 1200, weightTons: 65,
      topSpeedKmh: 60, reverseSpeedKmh: 20, hullTraverseDegS: 38,
      turretTraverseDegS: 38, gunPitchDegS: 30, gunDepressionDeg: 8,
      terrainResistance: { hard: 0.75, medium: 0.85, soft: 1.50 },
      gun: merkavaGun({
        reloadS: 6.2, accuracy: 0.29, aimTimeS: 1.7,
        kinetic: [830, 755, 680, 560, 1710], heat: [620, 500],
        heDamage: 600, moduleDmg: 125,
        bloom: { move: 0.055, hullRot: 0.075, turret: 0.05, afterShot: 2.10 },
      }),
      armor: merkavaArmor({
        glacis: [600, 900], lower: [300, 430], wedge: [780, 1180],
        notch: [440, 530], side: [400, 580],
      }),
      dims: { hullLengthM: 7.60, overallLengthM: 9.04, widthM: 3.72, heightM: 2.66 } }),
  // Restored from the owner's dedicated Mk.4B source archive.  This is the
  // early/non-Trophy 4B fit and uses its own dormant bespoke profile rather
  // than inheriting the Mk.4M/Windbreaker furniture.
  make('merkava4', 'merkava4b', 'Merkava Mk.4B', 'Israel',
    { hp: 2550, enginePowerHp: 1500, weightTons: 65,
      topSpeedKmh: 64, reverseSpeedKmh: 25, hullTraverseDegS: 40,
      turretTraverseDegS: 40, gunPitchDegS: 32, gunDepressionDeg: 8,
      terrainResistance: { hard: 0.68, medium: 0.78, soft: 1.40 },
      gun: merkavaGun({
        reloadS: 6.5, accuracy: 0.31, aimTimeS: 1.9,
        kinetic: [794, 722, 650, 520, 1710], heat: [600, 480],
        heDamage: 590, moduleDmg: 125,
        bloom: { move: 0.05, hullRot: 0.07, turret: 0.045, afterShot: 2.00 },
      }),
      armor: merkavaArmor({
        glacis: [650, 950], lower: [330, 470], wedge: [850, 1280],
        notch: [480, 580], side: [450, 650],
      }),
      publicVisualFallback: null, community: null,
      dims: { hullLengthM: 7.60, overallLengthM: 9.04, widthM: 3.72, heightM: 2.66 } }),
  make('leo1a5', 't62_1975', 'T-62 obr. 1975', 'USSR/Russia',
    { hp: 1750, weightTons: 38, topSpeedKmh: 50, reverseSpeedKmh: 8,
      gun: {
        reloadS: 7.2,
        shells: requireFleetSpec('leo1a5').gun.shells.map((round, index) => ({
          ...round,
          ...(index === 0 ? { dmg: 420, pen100Mm: 520, pen1000Mm: 470, pen2000Mm: 410 }
            : index === 1 ? { dmg: 420, pen100Mm: 440, pen1000Mm: 440 }
              : { dmg: 500 }),
        })),
      },
      dims: {
        // t62-275 (the owner, 2026-11-21: "actually look like their historical counterparts"): the published T-62
        // frame the family build (profiles/t62Family.ts) is authored to: 6.63 m hull, 9.33 m gun forward, 3.30 m over
        // the fenders (the 2026-08-17 widening to 3.63 m is withdrawn with it), 2.40 m to the turret roof.
        hullLengthM: 6.63, overallLengthM: 9.33, widthM: 3.30, heightM: 2.40,
      } }),
  make('t72b3', 't64bv1', 'T-64BV1', 'USSR/Russia',
    { hp: 1850, weightTons: 42.4, topSpeedKmh: 60, reverseSpeedKmh: 12, gun: { reloadS: 7.4 },
      // The authored Kontakt-1 package covers glacis and turret. The donor's
      // skirt pair had no visual cassettes and could never be depleted.
      armor: armorWithoutEra('t72b3', (owner, name) => owner === 'hull' && /skirt/i.test(name)),
      dims: {
        hullLengthM: 6.54, overallLengthM: 9.23, widthM: 3.42, heightM: 2.17,
        // Owner-supplied 42manako T-64BV1 source silhouette after the
        // fleet-standard width normalization. Published dimensions remain
        // gameplay/UI truth; these fields keep the fidelity gate honest to
        // the actual visual reference without importing its geometry.
        silhouetteHullLengthM: 5.98,
        silhouetteOverallLengthM: 8.61,
        silhouetteHeightM: 2.28,
      } }),
  make('t72b3', 't72b3m_2022', 'T-72B3M obr. 2016', 'Russia',
    { hp: 2250, enginePowerHp: 1130, topSpeedKmh: 70, reverseSpeedKmh: 20, gun: { reloadS: 6.5 },
      visual: {
        // Keep the authored factory-green field coherent under the warm
        // garage key. The fleet solid painter otherwise adds broad dusty
        // lifts that read as accidental light-olive replacement panels on
        // this densely segmented ERA/roof layout.
        base: '#293a28',
        weather: '#2e422d',
        solidWeatheringIntensity: 0.03,
      } }),
  make('t90a_2004', 't72bu_1989', 'T-72BU obr. 1989', 'USSR/Russia',
    { hp: 2050, weightTons: 46.5, topSpeedKmh: 65, gun: { reloadS: 7.0 } }),
  make('t90am', 't90sm_2013', 'T-90SM obr. 2013', 'Russia',
    { hp: 2400, weightTons: 48, topSpeedKmh: 72, gun: { reloadS: 6.4 },
      // The procedural T-90SM fit has a Relikt glacis and frontal turret
      // field. It does not carry the donor Proryv skirt or turret-flank kit.
      armor: armorWithoutEra('t90am', (_owner, name) => /skirt|side/i.test(name)),
      dims: { hullLengthM: 6.86, overallLengthM: 9.63, widthM: 3.78, heightM: 2.23 } }),
  make('t90a_2004', 't90a_2006', 'T-90A obr. 2006', 'Russia',
    { hp: 2300, topSpeedKmh: 65, gun: { reloadS: 6.6 } }),
];

// The STC-1 (type90_kyumaru until 2026-11-20) left the fleet (owner 2026-11-20: "remove the stc 1"). Its make() row stays
// the combat donor of the STC-2 (type90a, japan.ts) and the Type 90 (type90, sourceXSecondWaveSpecs.ts) as an unregistered
// template (donorSpecs.ts: no id, card, builder, icon or receipt), so both keep the specs they had.
const tkxPrototypeFrame = make('type10_tk_x', TKX_PROTOTYPE_FRAME, 'TK-X prototype frame', 'Japan',
  // heightM DATUM 2.34 -> 2.55 (§5.73-1 P95-ENVELOPE LAW, owner-ratified;
  // object148_proto/type99a precedent): heightM = the P95 envelope including mandatory
  // roof kit, NOT the bare 2.34 turret roof (Wikipedia infobox) and NOT the
  // published 3.05 "over sights+MG" (weaponsystems.net) — 3.05 is a
  // 1-2-column MAX over the swung M2, exactly the spike class the gate's
  // antenna-robust p95 excludes. 2.55 = the corrected 49-v2 oracle's
  // measured bodyHeightM (gate dims-replica: 12% body filter, p95 of column
  // tops — docs/references/vertex/type90.json at fcfeb38a; §5.39 owner
  // verdict re-compressed the print to the REAL lines: roof 2.34 / hatch+
  // ridge band 2.44-2.53 / sight head 2.60 max). Bracket: 2.34 roof < 2.55
  // p95-with-kit < 2.60 print max < 3.05 published max. Unlocks the §5.57
  // crown-band dims-datum cap (turret_side 68.9). Receipts:
  // docs/references/tanks/type90.md DATUM section.
  { hp: 2200, weightTons: 50.2, topSpeedKmh: 70,
    gun: {
      reloadS: 18.5,
      autoloader: { magazineSize: 3, intraClipS: 2.2, fullReloadS: 18.5 },
    },
    dims: { hullLengthM: 7.45, overallLengthM: 9.76, widthM: 3.43, heightM: 2.55 } });
DONOR_SPECS[TKX_PROTOTYPE_FRAME] = tkxPrototypeFrame;

interface LeopardChevronStation {
  readonly x: number;
  readonly upperX: number;
  readonly upperY: number;
  readonly upperZ: number;
  readonly ridgeY: number;
  readonly ridgeZ: number;
  readonly lowerX: number;
  readonly lowerY: number;
  readonly lowerZ: number;
}

// The playable A5 shell is a closed side-view chevron, not the donor era's
// single sloping cheek quad. These three structural stations are the same
// center/mid/terminal control courses authored by wedgeTurretV3's current
// leopard-2a5 profile. Spaced appliques deliberately bypass base-shell anatomy
// scaling, so these points are authored directly in the procedural turret
// frame and land exactly on its upper face + lower return.
const LEO2A5_CHEVRON_STATIONS: readonly LeopardChevronStation[] = Object.freeze([
  Object.freeze({
    x: 0.30, upperX: 0.30, upperY: 0.74, upperZ: 1.5187360644672352,
    ridgeY: 0.25, ridgeZ: 2.865,
    lowerX: 0.30, lowerY: -0.07, lowerZ: 1.87,
  }),
  Object.freeze({
    x: 1.29, upperX: 0.96, upperY: 0.74, upperZ: 0.7287360644672352,
    ridgeY: 0.25, ridgeZ: 2.075,
    lowerX: 1.2378947368421052, lowerY: -0.07, lowerZ: 1.50,
  }),
  Object.freeze({
    x: 1.44, upperX: 1.06, upperY: 0.76, upperZ: 0.32378651607814257,
    ridgeY: 0.25, ridgeZ: 1.725,
    lowerX: 1.38, lowerY: 0.02, lowerZ: 1.41,
  }),
]);

function authoredLeopardChevronPoint(point: Vec3Tuple): MutableVec3Tuple {
  return point.slice() as MutableVec3Tuple;
}

function leopardChevronPlate(name: string, finalVerts: readonly Vec3Tuple[]): ArmorPlate {
  return {
    name,
    verts: finalVerts.map(authoredLeopardChevronPoint) as ArmorPlate['verts'],
    physicalMm: 90,
    keMm: 220,
    ceMm: 750,
    kind: 'spaced',
    era: null,
    moduleLink: null,
    gunFollow: false,
  };
}

function leopard2A5ChevronSpacedArmor(): ArmorPlate[] {
  const plates: ArmorPlate[] = [];
  for (const side of [-1, 1] as const) {
    const sideName = side < 0 ? 'L' : 'R';
    const point = (
      station: LeopardChevronStation,
      surface: 'upper' | 'ridge' | 'lower',
    ): Vec3Tuple => surface === 'upper'
      ? [side * station.upperX, station.upperY, station.upperZ]
      : surface === 'ridge'
        ? [side * station.x, station.ridgeY, station.ridgeZ]
        : [side * station.lowerX, station.lowerY, station.lowerZ];
    for (let index = 0; index < LEO2A5_CHEVRON_STATIONS.length - 1; index++) {
      const a = LEO2A5_CHEVRON_STATIONS[index];
      const b = LEO2A5_CHEVRON_STATIONS[index + 1];
      const au = point(a, 'upper'), ar = point(a, 'ridge'), al = point(a, 'lower');
      const bu = point(b, 'upper'), br = point(b, 'ridge'), bl = point(b, 'lower');
      plates.push(leopardChevronPlate(
        `turret_chevron_${sideName}_upper_${index + 1}`,
        side > 0 ? [au, ar, br, bu] : [au, bu, br, ar],
      ));
      plates.push(leopardChevronPlate(
        `turret_chevron_${sideName}_lower_${index + 1}`,
        side > 0 ? [ar, al, bl, br] : [ar, br, bl, al],
      ));
    }
  }
  return plates;
}

{
  const leopard2A5 = SPECS.find((spec) => spec.id === 'leo2a4_v');
  if (!leopard2A5) throw new Error('Additional fleet spec missing: leo2a4_v');
  leopard2A5.armor.turretPlates = leopard2A5.armor.turretPlates
    .filter((plate) => !/^turret_wedge_[LR]$/.test(plate.name))
    .concat(leopard2A5ChevronSpacedArmor());
}

// SEPv3 ammo identity (coordinator wiki reference 2026-08-07): the AMP round
// ships under its developmental XM designation on this mark (the base m1a1_abrams_hc
// row carries the fielded 'M1147 AMP' name — the copy is renamed, not the
// base). Ammunition Data Link handling is the row's reloadS edge.
{
  const sepv3 = SPECS.find((s) => s.id === 'm1a1_abrams_fep');
  if (!sepv3) throw new Error('Additional fleet spec missing: m1a1_abrams_fep');
  const amp = sepv3.gun.shells.find((sh) => /AMP/.test(sh.name));
  if (amp) amp.name = 'XM1147 AMP';
}

// §5.364 the TK-X frame's gun-trunnion true-up (then type90_kyumaru's) (owner order: "properly attached ...
// arc up and down porperly"). The visual rig now pitches about the turret-
// face trunnion (profiles/misc.ts buildType90 — world y 1.686, z 1.30). The
// inherited type10-scaled armor row kept its donor pivot at world (1.722,
// 1.634) with a 4.978 m barrel: sim/armor.ts pitches the mantlet plates
// about THAT point, sim/movement.ts solves the lay from it, and the
// authoritative muzzle estimate overshot the rendered tip by 0.65 m — the
// hit-model arc diverged from the rendered gun. Re-anchor the armor
// trunnion on the rendered line (armor frame: turretPivot [0, 1.4463,
// 0.2287] + gunPivot = the world trunnion) and true the barrel run to the
// rendered muzzle (5.9594 − 1.30 = 4.66 m). type90a and type90 structuredClone
// this row (japan.ts, sourceXSecondWaveSpecs.ts) and stay in lockstep. §5.361 rig-anchor
// law: pivots are authored data — this is the authored correction, never a
// calibration remap.
{
  tkxPrototypeFrame.armor.gunPivot = [0, 0.2397, 1.0713];
  tkxPrototypeFrame.armor.gunBarrel.lengthM = 4.66;
}

// These early/non-Trophy Merkava profiles render removable flank packages.
// Register the exact semantic clusters as single-use reactive armor so the
// first intersecting hit depletes and removes the package in gameplay.
for (const id of ['merkava1b', 'merkava2b', 'merkava2d', 'merkava3c', 'merkava3_baz', 'merkava4b']) {
  const spec = SPECS.find((candidate) => candidate.id === id);
  if (!spec) throw new Error(`Additional fleet spec missing: ${id}`);
  spec.armor.turretPlates.push(
    // Schema-1 names (tankIdAliases.ts): the X rebuilds' visual clusters name these plates literally.
    reactivePlate(`merkava_${tankSeedId(id)}_turret_era_R`, 'right'),
    reactivePlate(`merkava_${tankSeedId(id)}_turret_era_L`, 'left'),
  );
}

// Warrior MILAN remains a first-party procedural derivative of the authored
// FV510 rather than a Bradley fallback.  Clone the already-constructed local
// Warrior row here (it is not registered in TANK_SPECS until the loop below),
// retain the RARDEN belts and add the roof-mounted MILAN 2 as its own guided
// ammunition plant.
{
  const base = SPECS.find((s) => s.id === 'fv510');
  if (!base) throw new Error('Additional fleet spec missing: fv510');
  const milan = copy(base);
  milan.id = 'fv510_milan';
  milan.name = 'FV510 Warrior MILAN';
  milan.variantOf = 'fv510';
  milan.publicVisualFallback = null;
  milan.hp = 1525;
  milan.weightTons = 28.4;
  milan.topSpeedKmh = 68;
  milan.hullTraverseDegS = 43;
  milan.visual = { ...base.visual, number: 'M9' };
  // The Warrior's native rig is offset from the inherited Bradley frame.
  // These are the final photo-build pivots after its 1.10 enlargement and
  // 0.84 turret-height correction; the roof launcher must orbit this seat.
  milan.armor.turretPivot = [0.1375, 1.914, 0.605];
  milan.armor.gunPivot = [0.055, 0.26334, 0.605];
  milan.gun = {
    ...base.gun,
    reloadS: 0.78,
    shells: [
      ...base.gun.shells.map((shell, index) => ({
        ...copy(shell),
        dmg: index === 0 ? 84 : 76,
        reloadS: 0.78,
      })),
      shell('MILAN 2', 'HEAT', 115, 800, 800, 480, 130, {
        pen2000Mm: 800, reloadS: 2.4, count: 6, guided: true, launcherTubes: 1,
        soundProfile: 'milan-launch',
      }),
    ],
  };
  // The visible glacis tiles, side packs and turret applique are real armor,
  // not cosmetic boxes. Add their protection directly to this canonical
  // variant. Tracks remain external and untouched.
  for (const plate of milan.armor.hullPlates) {
    if (/upper_glacis/.test(plate.name)) {
      plate.keMm += 30; plate.ceMm += 70;
    } else if (/hull_side_upper|skirt/.test(plate.name)) {
      plate.keMm += 20; plate.ceMm += 50;
    }
  }
  for (const plate of milan.armor.turretPlates) {
    if (/cheek|mantlet/.test(plate.name)) {
      plate.keMm += 25; plate.ceMm += 60;
    } else if (/side/.test(plate.name)) {
      plate.keMm += 15; plate.ceMm += 40;
    }
  }
  SPECS.push(milan);
}

// Register only first-party procedural gameplay rows; nothing else has a
// runtime registration path.
for (const spec of SPECS) {
  tankSpecs[spec.id] ||= spec;
  if (!ALL_TANK_IDS.includes(spec.id)) ALL_TANK_IDS.push(spec.id);
}

/** The Warrior's belly in the authored armour frame: 0.574 m in the combat frame, 1 cm over its 0.564 m plate. */
const WARRIOR_BELLY_AUTHORED_Y = 0.585;

/**
 * The MILAN's 30 mm boxes forward under the turret and its MILAN rounds aft with the dismounts, both on the belly
 * (authored frame). Under the hull's lateral cuts every hull module part is also fitted into the cut bands over the
 * tracks, so a missile rack derived inside the ammunition box (combatAnatomy.ts) shared its z cells and their band
 * shapes always met: the crew-seat fit left the ammunition UNPLACED, standing through the gunner and the engine
 * (internalPlacement.selftest.mjs). The explicit rack skips that derivation. Sized to today's seated volumes, Kevin's
 * ruling "Match today's volume" (2026-12-15): at 9e7328e6df the fit seated 226.4 L of ammunition and 237.6 L of
 * missiles; these seat 244.7 L and 239.5 L.
 */
const MILAN_AMMO_MIN: Vec3Tuple = [-0.82, WARRIOR_BELLY_AUTHORED_Y, 0.2];
const MILAN_AMMO_MAX: Vec3Tuple = [0.82, 1.123, 0.85];
const MILAN_MISSILE_MIN: Vec3Tuple = [-0.535, WARRIOR_BELLY_AUTHORED_Y, -0.474];
const MILAN_MISSILE_MAX: Vec3Tuple = [0.535, 1.0, 0];

/**
 * warrior-fix-284 (the 284 integ's moduleOutsideShare red): the fuel tank and the ammunition rack the FV510 and its
 * MILAN inherit from the Bradley row stand on its 0.45 authored floor, under the Warrior's belly (level across the tub
 * under the hull's lateral cuts, tools/gen-combat-anatomy.mjs HULL_LATERAL_CUTS). The FV510's are lifted whole onto
 * the belly, volume and station kept; the MILAN's fuel tank likewise, and its ammunition and missiles are split
 * (MILAN_AMMO_MIN). New arrays and boxes throughout: a derived box may share the old ones. It runs after every
 * registration-time copy of these rows (fleetRegistration.ts), so the TES(H) and the Ares keep their fitted stations.
 */
export function applyWarriorBellyModules(specs: Record<string, FleetTankSpec>): void {
  const lift = (box: { min: Vec3Tuple; max: Vec3Tuple }): { min: Vec3Tuple; max: Vec3Tuple } => {
    const by = WARRIOR_BELLY_AUTHORED_Y - box.min[1];
    return { min: [box.min[0], box.min[1] + by, box.min[2]], max: [box.max[0], box.max[1] + by, box.max[2]] };
  };
  const fv510 = specs.fv510?.armor;
  if (fv510) {
    fv510.modules = fv510.modules.map((box) => (box.turretLocal || (box.module !== 'fuelTank' && box.module !== 'ammoRack')
      ? box : { ...box, ...lift(box) }));
  }
  const milan = specs.fv510_milan?.armor;
  if (milan) {
    milan.modules = [
      ...milan.modules.map((box) => (box.turretLocal ? box
        : box.module === 'fuelTank' ? { ...box, ...lift(box) }
          : box.module === 'ammoRack' ? { ...box, min: MILAN_AMMO_MIN, max: MILAN_AMMO_MAX } : box)),
      { module: 'missileRack', min: MILAN_MISSILE_MIN, max: MILAN_MISSILE_MAX, turretLocal: false },
    ];
  }
}
