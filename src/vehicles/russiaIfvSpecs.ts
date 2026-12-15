// The T-15 Armata heavy IFV (russia-ifv-285; Kevin 2026-12-14: "redesign the kurganets 25 and add the t15 armata").
// Its drawn vehicle is profiles/t15X.ts on the Kinzhal 57 mm module (profiles/kinzhal.ts, kinzhalDatums.ts; Kevin 12-14:
// "give t15 a better gun and turret"): its gun pivot, barrel and two Ataka exits are the module's datums, its 57 mm gun
// its own, its Ataka-T the BMPT Terminator's settled row; traverse and pitch are the Kurganets-25's, copied after the
// supplied-source pass settles them (synchronizeT15ModuleFrame, fleetRegistration.ts). Its hull is its own: the Armata's front-engined heavy IFV hull at
// 9.55 m, a plain glacis (no ERA) with the front engine behind it, thick skirt boxes over the front half.
// References: docs/references/tanks/t15_armata.md (ru-wiki T-15 (BMP), ArmyRecognition, the Army-2018 photographs).
// Mobility and protection are game figures at the published footing: 1,500 hp, about 49 t; held against the tier X
// IFVs on the balance range (docs/balance/deterministic-matchups.json, scenarios t15-*).
import './suppliedSourceFleetSpecs.ts';
import { ALL_TANK_IDS, MODEL_SOURCE, TANK_SPECS } from './specs.ts';
import { bindFleetRegistries, cloneFleetVariant, registerFleetSpecs, stripSilhouetteDimensions } from './fleetSpecRegistry.ts';
import { crewBox, modernArmor, moduleBox, shell } from './specHelpers.ts';
import { KINZHAL } from './kinzhalDatums.ts';
import { applyFleetLauncherMuzzles } from './fleetLauncherMuzzles.ts';
import type { FleetTankSpec } from './specContracts.ts';
import type { ShellSpec } from './specHelpers.ts';

const registries = bindFleetRegistries(TANK_SPECS, MODEL_SOURCE, ALL_TANK_IDS);

export const RUSSIA_IFV_IDS = Object.freeze(['t15_armata'] as const);

/** The T-15's hull datums (profiles/t15X.ts T15_HULL, kept here without three.js for the spec registry). */
export const T15_FRAME = Object.freeze({
  sternZ: -4.80, noseZ: 4.80, ringY: 2.46, ringZ: -2.38, roofY: 2.27, deckY: 2.17, floor: 0.45, trkTop: 1.22,
  // r5: the skirt's plates on the side panels' faces (1.86 m: modernArmor hangs them at hw + 0.02), the 3.80 m width over
  // the front flaps
  hullHalfW: 1.84, skirtHalfW: 1.90, tubHalfW: 1.00,
});
const F = T15_FRAME;

const t15 = cloneFleetVariant(registries.tankSpecs, 't15_armata', 'kurganets25', {
  name: 'T-15 Armata', nation: 'Russia', era: 'next-generation', role: 'ifv',
});
for (const key of ['balancePeerOf', 'publicVisualFallback', 'label', 'roster', 'variantOf', 'gunPitchByYawDeg'] as const) delete t15[key];

/** The T-15's own hull, mobility and the Kinzhal's armour; the gun is set once the fleet settles (synchronizeT15ModuleFrame). */
function applyT15Hull(spec: FleetTankSpec): void {
  Object.assign(spec, {
    hp: 3150, enginePowerHp: 1500, weightTons: 49, topSpeedKmh: 65, reverseSpeedKmh: 25, hullTraverseDegS: 44,
  });
  const hl = (F.noseZ - F.sternZ) / 2;
  spec.dims = {
    hullLengthM: F.noseZ - F.sternZ, overallLengthM: F.noseZ - F.sternZ, widthM: 2 * F.skirtHalfW,
    heightM: F.ringY + KINZHAL.sightTopY,
  };
  const gunPivot = [KINZHAL.gun.x, KINZHAL.gun.y, KINZHAL.gun.z] as const;
  const gunBarrel = { lengthM: KINZHAL.muzzleZ, radiusM: KINZHAL.barrelR };
  // the hull: the plain glacis over the front engine, thick sides and the skirt boxes, a thin roof and rear
  const hull = modernArmor({
    hl, hw: F.hullHalfW, inW: F.tubHalfW, floor: F.floor, trkTop: F.trkTop, roofY: F.roofY,
    turretPivot: [0, F.ringY, F.ringZ], gunPivot: [gunPivot[0], gunPivot[1], gunPivot[2]],
    barrelLenM: gunBarrel.lengthM, barrelRadM: gunBarrel.radiusM,
    glacis: [500, 520, 700], lower: [220, 240, 320], side: [120, 120, 180], skirt: [200, 200, 420], rear: 45, roof: 40,
    // the Kinzhal's armour box over its neck (kinzhalDatums.ts): an unmanned module, splinter- and 30 mm-proof
    tw: KINZHAL.box.halfW, tFrontZ: KINZHAL.collar.frontZ, tRearZ: KINZHAL.box.rearZ, tH: KINZHAL.box.roofY,
    cheek: [60, 60, 60], tSide: [40, 40, 40], tRear: 20, tRoof: 20, mantlet: [50, 50, 50],
  });
  spec.armor = {
    ...hull,
    turretPivot: [0, F.ringY, F.ringZ],
    gunPivot: [gunPivot[0], gunPivot[1], gunPivot[2]],
    gunBarrel: { ...gunBarrel },
    // the engine and transmission at the front, the fuel in the sponsons' front, the troops' ammunition under the floor
    // of the crew compartment; the hull z runs stern -hl to nose +hl, the hull frame's z offset is (sternZ + noseZ) / 2
    modules: [
      moduleBox('engine', [-F.tubHalfW * 0.95, F.floor, 1.40], [F.tubHalfW * 0.95, 1.75, 3.90]),
      moduleBox('fuelTank', [-F.tubHalfW * 0.95, F.floor, 0.95], [F.tubHalfW * 0.95, 1.60, 1.35]),
      moduleBox('ammoRack', [-F.tubHalfW * 0.85, F.floor, -1.90], [F.tubHalfW * 0.85, 1.10, -0.90]),
      moduleBox('turretRing', [-0.72, F.ringY - 0.18, F.ringZ - 0.80], [0.72, F.ringY + 0.02, F.ringZ + 0.80]),
      ...structuredClone(spec.armor.modules.filter((m) => m.turretLocal)),
      moduleBox('trackL', [-F.hullHalfW, 0, F.sternZ], [-F.tubHalfW, F.trkTop, F.noseZ]),
      moduleBox('trackR', [F.tubHalfW, 0, F.sternZ], [F.hullHalfW, F.trkTop, F.noseZ]),
    ],
    // the three crew side by side behind the engine, under the hatches ahead of the module; nobody in the module
    crew: [
      crewBox('driver', [0.36, 0.55, 0.15], [1.00, 2.20, 0.85]),
      crewBox('gunner', [-0.30, 0.55, 0.15], [0.30, 2.20, 0.85]),
      crewBox('commander', [-1.00, 0.55, 0.15], [-0.36, 2.20, 0.85]),
    ],
  };
  spec.visual = {
    // the parade and trials vehicles' plain dark olive (2015 rehearsal and Alabino photographs)
    ...spec.visual, scheme: 'solid', base: '#3d4434', weather: '#454c3b',
    patches: [], marking: 'russian', number: '15', trackWidthM: 0.55,
  };
}

/** The Kinzhal's 57 mm gun (2A91 class): game figures a step above the fleet's 50 mm (the CV90 Mk IV's XM913) for the
 * bigger round, a slower cycle and a heavier mount. Fire control at the Type 100's (0.24 x 0.94 s once the IFV role's aim
 * tuning applies, tacticalRoleBalance.ts): the tier X next-generation IFVs' median holds, so no peer becomes a
 * fire-control outlier (fleetBalance.selftest). */
function t15Gun(ataka: ShellSpec): FleetTankSpec['gun'] {
  return {
    caliberMm: 57, reloadS: 0.75, baseAccuracy: 0.24, aimTimeS: 1.00, muzzleBoreSegments: 20, soundProfile: 'xm913-50',
    bloom: { move: 0.0300, hullRot: 0.0410, turret: 0.0280, afterShot: 1.25 },
    shells: [
      shell('57 mm APFSDS-T', 'APFSDS', 57, 300, 276, 165, 1450, { pen2000Mm: 252, reloadS: 0.75, count: 160 }),
      // the twin launcher's two tubes, four missiles carried (the load is at least one round per tube)
      { ...structuredClone(ataka), count: 4, launcherTubes: 2 },
      shell('57 mm HE-FRAG-T', 'HE', 57, 34, 34, 185, 1000, { pen2000Mm: 34, reloadS: 0.75, count: 160 }),
    ],
  };
}

/** The module's frame after the supplied-source pass settles the fleet: the T-15's own gun with the BMPT Terminator's
 * Ataka-T, the Kurganets-25's traverse and pitch, the launcher exits and the module's turret-local boxes. */
export function synchronizeT15ModuleFrame(): void {
  const spec = registries.tankSpecs.t15_armata, module = registries.tankSpecs.kurganets25;
  for (const field of ['turretTraverseDegS', 'gunPitchDegS', 'gunElevationDeg', 'gunDepressionDeg'] as const) {
    Object.assign(spec, { [field]: structuredClone(module[field]) });
  }
  const ataka = registries.tankSpecs.bmpt_terminator.gun.shells.find((round) => round.name === '9M120-1 Ataka-T');
  if (!ataka) throw new Error('t15_armata: the BMPT Terminator\'s 9M120-1 Ataka-T row is missing');
  spec.gun = t15Gun(ataka);
  spec.armor.turretPivot = [0, F.ringY, F.ringZ];
  applyFleetLauncherMuzzles(spec);
  // the module's own turret-local modules (gun, optics, radio); the hull's stay the T-15's
  spec.armor.modules = [...spec.armor.modules.filter((m) => !m.turretLocal),
    ...structuredClone(module.armor.modules.filter((m) => m.turretLocal))];
}

stripSilhouetteDimensions(t15.dims);
applyT15Hull(t15);
registerFleetSpecs(registries, RUSSIA_IFV_IDS, { t15_armata: t15 });
