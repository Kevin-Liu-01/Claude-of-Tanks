// The AS21 Redback CT40 (release 285; Kevin 2026-12-14: "make an as21 variants that goes to a uk as well"): Hanwha
// Aerospace and Lockheed Martin UK's NATO-oriented offer, shown at DVD 2026 (Millbrook, 16-17 September 2026; Janes and
// Calibre Defence, 18 September 2026), not in service and with no British designation: the same AS21 hull, running gear
// and side armour under the Lockheed Martin UK turret from the cancelled Warrior CSP (two-man, 5,000 kg, the CTA
// International 40 mm CT40 with 70 ready rounds, the L94A1 coaxial chain gun, the Safran PASEO sight, SkyKeeper and 40 mm
// airburst against drones). A UK vehicle on another nation's build, filed as the Ukrainian CV9040C is
// (ukraineCv90Specs.ts): its own spec pack cloning the registered donor, the donor's builder chunk (fleetManifest
// `australia`, profiles/australia.ts registering profiles/redbackUk40.ts), and its own nation's garage order (fleetOrder
// `suppliedBritish`). Drawn in the UK tree's Warrior and Ajax line (docs/references/tanks/redback_uk_40.md).
//
// Combat data: the Redback's hull armour, mobility and hard-kill fit (the APS is a listed option on the offer); the
// turret envelope fitted to its own datums at the Redback's footing; the Ajax's CT40 written out here
// (suppliedSourceFleetSpecs.ts gives the Ajax its gun after the packs register, so it is not cloned: the Redback's
// registration-order lesson, redbackRegistrationGun.selftest). Its rounds are the British CT40 family: APFSDS-T and
// GPR-PD-T (the rounds the Army bought for Ajax) and GPR-AB-T, the airburst the counter-UAS role rests on. Cannon-only,
// as the Ajax (Main 2026-12-14): the "5.5 km-class" missile is an option, not fitted.
import './australiaSpecs.ts';
import { ALL_TANK_IDS, MODEL_SOURCE, TANK_SPECS } from './specs.ts';
import { bindFleetRegistries, cloneFleetVariant, registerFleetSpecs } from './fleetSpecRegistry.ts';
import { modernArmor } from './specHelpers.ts';
import { driverFrontLeft } from './m113Combat.ts';
import { REDBACK, REDBACK_UK40 } from './redbackDatums.ts';

const registries = bindFleetRegistries(TANK_SPECS, MODEL_SOURCE, ALL_TANK_IDS);

const redback_uk_40 = cloneFleetVariant(registries.tankSpecs, 'redback_uk_40', 'redback',
  { name: 'AS21 Redback CT40', nation: 'UK', era: 'modern', role: 'ifv' });
// (its gun depression is measured on its own build: tools/gun-depression-sweep.mjs)
for (const key of ['balancePeerOf', 'publicVisualFallback', 'label', 'roster', 'variantOf', 'gunPitchByYawDeg'] as const) delete redback_uk_40[key];
// as built: the Redback's 7.9 m hull and 8.37 m over the step frames and lamp guards (the CT40's muzzle at hull z 3.77,
// inside the nose), 3.64 m over the hull's ledges (the turret's armour boxes stay inside them), 3.56 m to the remote
// station's tracker dome (the turret roof 2.86, the PASEO hood 3.00)
Object.assign(redback_uk_40.dims, { hullLengthM: 7.9, overallLengthM: 8.37, widthM: 3.64, heightM: 3.56 });
// the Redback's hull plates at its footing; the turret's on the ex-WCSP turret's datums (2.4 m over the walls, the roof
// 0.86 m over the ring, the bustle to 1.98 m astern of it)
redback_uk_40.armor = driverFrontLeft(modernArmor({
  hl: (REDBACK.noseZ - REDBACK.sternZ) / 2, hw: REDBACK.halfWidthM, inW: REDBACK.tubX, floor: REDBACK.bellyY, trkTop: 1.0,
  roofY: REDBACK.roofY, turretPivot: [...REDBACK.ring], gunPivot: [...REDBACK_UK40.trunnion], barrelLenM: REDBACK_UK40.barrelM,
  barrelRadM: 0.056,
  glacis: [285, 285, 390], lower: [210, 210, 275], side: [145, 145, 205], skirt: null, rear: 40, roof: 48,
  tw: REDBACK_UK40.turret.halfWidthM, tFrontZ: REDBACK_UK40.turret.noseZ, tRearZ: REDBACK_UK40.turret.bustleZ,
  tH: REDBACK_UK40.turret.roofY, cheek: [265, 265, 350], tSide: [165, 165, 245], tRear: 50, tRoof: 44, mantlet: [285, 285, 370],
}));
redback_uk_40.balanceCohort = 'cannon-only';
// the CT40 at the Ajax's cycle, aim and spread (0.44 s, 1.02 s, 0.25)
const ct40 = { caliberMm: 40, velocityMps: 1465, moduleDmg: 40, reloadS: 0.44 } as const;
redback_uk_40.gun = { caliberMm: 40, reloadS: 0.44, baseAccuracy: 0.25, aimTimeS: 1.02, muzzleBoreSegments: 18,
  soundProfile: 'bofors-40', bloom: { move: 0.032, hullRot: 0.0443, turret: 0.0312, afterShot: 1.42 },
  shells: [
    { ...ct40, name: 'CT40 APFSDS-T', type: 'APFSDS', pen100Mm: 210, pen1000Mm: 192, pen2000Mm: 174, dmg: 115, tracer: 'APFSDS', count: 120 },
    { ...ct40, name: 'CT40 GPR-PD-T', type: 'HE', pen100Mm: 24, pen1000Mm: 24, dmg: 132, velocityMps: 1010, tracer: 'HE', count: 120 },
    { ...ct40, name: 'CT40 GPR-AB-T', type: 'HE', pen100Mm: 15, pen1000Mm: 15, dmg: 120, velocityMps: 1000, tracer: 'HE', count: 60 },
  ] };
// the British Army's green and black disruptive, as the UK's Factory coat (camoPolicy.ts service_challenger_3), the
// roundel (the UK's insignia, vehicleMarkings.ts); the Redback's kangaroo does not carry over
const { insignia: _kangaroo, ...visual } = redback_uk_40.visual;
redback_uk_40.visual = { ...visual, scheme: 'stripes', base: '#414c38', weather: '#4a5540', patches: ['#1e201d'],
  marking: 'roundel', number: '40B', camoScale: 0.48 };
delete redback_uk_40.visual.patchK;

registerFleetSpecs(registries, ['redback_uk_40'], { redback_uk_40 });
