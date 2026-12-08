// Fixed authoring ruler approved before the supplied-file rebuild. These are
// scalar measurements, not a runtime source transform or imported geometry.
type ChallengerPoint = readonly [number, number, number];
const SCALE = .022766597878026665;
const OFFSET: ChallengerPoint = [.000448134021952124, .002688968328105816, 1.225273105020766];
export const c1Length = (raw: number): number => raw * SCALE;
export function c1Point(x: number, y: number, z: number): [number, number, number] {
  return [x * SCALE + OFFSET[0], y * SCALE + OFFSET[1], z * SCALE + OFFSET[2]];
}
export const CHALLENGER1_SUPPLIED_DATUMS = Object.freeze({
  dims: { hullLengthM: 6.42125612, overallLengthM: 9.84520918, widthM: 3.51, heightM: 2.19061285 },
  structuralRoofY: 2.19061285, highestFittingM: 3.70270926,
  turretPivot: c1Point(-.059055, 61.2204705, -26.7519695) as ChallengerPoint,
  trunnion: c1Point(-.669291, 73.464565, 20.748032) as ChallengerPoint,
  muzzleZ: c1Point(-.669291, 73.464565, 216.220474)[2],
  // Actual octagonal source throat; cardinal bounds, circumcircle and
  // nominal120 mm donor gameplay caliber are distinct quantities.
  visualBoreAcrossCardinalBoundsM: c1Length(4.409449),
  visualBoreCircumdiameterM: c1Length(2 * 2.383416),
});
/** The three marks' installed size (vehicleSizePolicy.ts; challenger1SuppliedFront.selftest.mjs holds them equal). */
export const CHALLENGER1_SUPPLIED_SIZE = 1.10;
/** Release 280: the turret front's measurements in source units (challenger1XSuppliedTurret.ts body and cheeks): the turret's
 *  own axis (the raw x of its pivot, the front's mirror line), the front station, the gun opening's half-width (the cheeks'
 *  inner walls), its foot and its top (the cheeks' inner top at the front station). */
export const CHALLENGER1_SUPPLIED_FRONT = Object.freeze({ axis: -.059055, z: 14, slot: 8.5, foot: 64.65, innerTop: 88.0 });
/** The gun opening in the turret frame (vehicle-frame metres before the 1.10 size): its plane, half-width, foot and top.
 *  The turret draws it (gunOpening) and the armour's drawn mantlet plate stands on it (additionalFleetSpecs.ts). */
export const CHALLENGER1_SUPPLIED_GUN_OPENING = Object.freeze({
  faceZ: c1Point(0, 0, CHALLENGER1_SUPPLIED_FRONT.z)[2] - CHALLENGER1_SUPPLIED_DATUMS.turretPivot[2],
  halfWidth: c1Length(CHALLENGER1_SUPPLIED_FRONT.slot),
  footY: c1Point(0, CHALLENGER1_SUPPLIED_FRONT.foot, 0)[1] - CHALLENGER1_SUPPLIED_DATUMS.turretPivot[1],
  topY: c1Point(0, CHALLENGER1_SUPPLIED_FRONT.innerTop, 0)[1] - CHALLENGER1_SUPPLIED_DATUMS.turretPivot[1],
});
/** The L11A5's mantlet block (challenger1XSuppliedGun.ts addMantlet draws it): stations in source units from the trunnion,
 *  [along, underside radius, top, half-width], centred on the turret's axis. */
export const CHALLENGER1_SUPPLIED_MANTLET: readonly (readonly [number, number, number, number])[] = Object.freeze([
  [-5.2, 1.6, 1.4, 7.8], [-4.6, 5.0, 3.1, 7.8], [-3.8, 6.0, 5.3, 7.8], [-3.0, 6.3, 7.5, 7.8], [-2.2, 6.6, 9.5, 7.8],
  [4.6, 6.85, 8.15, 7.8], [11.4, 6.0, 6.8, 7.8], [12.0, 5.9, 6.2, 7.2]]);
const C1_MANTLET_NOSE = CHALLENGER1_SUPPLIED_MANTLET[CHALLENGER1_SUPPLIED_MANTLET.length - 1];
/** Release 280 r2 (Main 2026-11-28: "put the plate ON the block face"): the block's face, its nose (the last station's
 *  section, the vertical plane its end cap closes), in the turret frame at 0 degrees of pitch (vehicle-frame metres
 *  before the 1.10 size; armor.ts pitches gunFollow plates about the trunnion from there): its plane, half-width,
 *  underside and top. The drawn mantlet plate stands on it (additionalFleetSpecs.ts). */
export const CHALLENGER1_SUPPLIED_MANTLET_FACE = Object.freeze({
  faceZ: CHALLENGER1_SUPPLIED_DATUMS.trunnion[2] - CHALLENGER1_SUPPLIED_DATUMS.turretPivot[2] + c1Length(C1_MANTLET_NOSE[0]),
  halfWidth: c1Length(C1_MANTLET_NOSE[3]),
  bottomY: CHALLENGER1_SUPPLIED_DATUMS.trunnion[1] - CHALLENGER1_SUPPLIED_DATUMS.turretPivot[1] - c1Length(C1_MANTLET_NOSE[1]),
  topY: CHALLENGER1_SUPPLIED_DATUMS.trunnion[1] - CHALLENGER1_SUPPLIED_DATUMS.turretPivot[1] + c1Length(C1_MANTLET_NOSE[2]),
});
