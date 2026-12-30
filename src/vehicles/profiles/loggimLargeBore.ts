// The large-bore smoothbores on the Project Loggim turret (south-africa-modern-285): LIW's GT6 at 120 mm (the TTD's
// production gun, the SA Armour Museum) and at 140 mm (its planned modular step), drawn in the Loggim turret's tall
// mantlet. The 105 mm GT3 stays in loggimTurret.ts (buildLoggimMantletAndGun), shared by the TTD and the Olifant Mk 2;
// this is a separate function so the two never touch one another (Main, 2026-12-14). Each gun brings its own fit: a
// thermal sleeve in sections with clamp bands, a bore evacuator, the muzzle reference unit on the last section.
// The turret's datums are loggimTurret.ts's (ring frame); +Z forward, a +Z hull's right is -X.
// First-party procedural geometry: Kevin B. Liu (NOTICE.md).
import { KIT, muzzleBore } from './kit.ts';
import { sectionSolid, type SolidSection } from './sectionSolid.ts';
import type { LoggimTurretDatums } from './loggimTurret.ts';
import type { TankBuilderPort } from '../tankFactoryCore.ts';

/** A large-bore gun's fit along the tube (metres ahead of the trunnion) and its radii. */
export interface LoggimLargeBoreFit {
  readonly caliberMm: number;
  /** The mantlet's growth over the GT3's (its half-height and depth), the collar's radius. */
  readonly mantletScale: number; readonly collarR: number;
  /** The thermal sleeve's radius over the breech section and the fore sections. */
  readonly sleeveRootR: number; readonly sleeveR: number;
  /** The bore evacuator's ends and radius. */
  readonly evacuatorZ: readonly [number, number]; readonly evacuatorR: number;
  /** The sleeve's clamp bands. */
  readonly bandZs: readonly number[];
  /** The muzzle's collar radius (the bore is the caliber's). */
  readonly muzzleR: number;
}

/** The GT6 at 120 mm (assumed L/50): the sleeve 0.126 m over the breech section, three bands, the evacuator a third out. */
export const GT6_120_FIT: LoggimLargeBoreFit = Object.freeze({
  caliberMm: 120, mantletScale: 1.08, collarR: 0.19, sleeveRootR: 0.126, sleeveR: 0.106,
  evacuatorZ: Object.freeze([1.62, 2.38] as const), evacuatorR: 0.150, bandZs: Object.freeze([1.12, 3.05, 3.80]), muzzleR: 0.098,
});
/** The GT6 at 140 mm (assumed L/46): a fat tube, a long evacuator, four bands. */
export const GT6_140_FIT: LoggimLargeBoreFit = Object.freeze({
  caliberMm: 140, mantletScale: 1.12, collarR: 0.23, sleeveRootR: 0.150, sleeveR: 0.128,
  evacuatorZ: Object.freeze([1.55, 2.60] as const), evacuatorR: 0.182, bandZs: Object.freeze([1.15, 3.15, 3.75, 4.35]), muzzleR: 0.118,
});

/** The mantlet in the slot and the large-bore gun on the trunnion; returns the muzzle's distance ahead of it. `chinY`: the
 * mantlet's foot at its face, its underside rising to it from the slot's back (a turret seated low over its hull). */
export function buildLoggimLargeBoreGun(P: TankBuilderPort, T: LoggimTurretDatums, fit: LoggimLargeBoreFit, chinY?: number): number {
  const { box, cylZ } = KIT;
  const seg = P.q ? 26 : 16, fz = T.faceZ, slotHw = T.slotHalfWidthM, k = fit.mantletScale;
  const [, gy, gz] = T.trunnion;
  P.gunG.position.set(0, gy, gz);
  // the mantlet in the slot (taller for the bigger breech), its face 7 cm behind the cheeks'; the collar round the tube;
  // the coaxial's port; the mantlet's bolted lifting lugs
  const mFace = fz - 0.07 - gz, mBack = T.slotBackZ - gz - 0.05, mLo = -0.33 * k, mHi = 0.29 * k;
  if (chinY === undefined) P.addGunExtra(box(2 * slotHw - 0.03, mHi - mLo, mFace - mBack), 0, (mHi + mLo) / 2, (mFace + mBack) / 2);
  else {
    const w = slotHw - 0.015, side = (z: number, lo: number): SolidSection => ({ z, ring: [[-w, lo], [w, lo], [w, mHi], [-w, mHi]] });
    P.addGunExtra(sectionSolid([side(mBack, mLo), side(mFace, chinY)]), 0, 0, 0);
  }
  P.addGunExtraDark(box(2 * slotHw - 0.02, 0.012, 0.012), 0, 0.14 * k, mFace + 0.003);
  P.addGunExtraDark(cylZ(0.022, 0.03, 8), 0.115, 0.18 * k, mFace + 0.008);
  for (const s of [-1, 1] as const) P.addGunExtraDark(box(0.05, 0.05, 0.03), s * (slotHw - 0.06), mHi - 0.05, mFace + 0.012);
  P.addGunExtra(cylZ(fit.collarR - 0.03, 0.20, seg, fit.collarR), 0, 0, mFace + 0.09);
  // the tube: the sleeve's thick breech section to the evacuator, the evacuator, the fore sections with their bands, the
  // muzzle's collar and the reference unit over it
  const len = T.barrelM, [e0, e1] = fit.evacuatorZ, r0 = fit.sleeveRootR, r1 = fit.sleeveR, re = fit.evacuatorR;
  P.add('gun', cylZ(r0, e0 - mBack, seg), 0, 0, (e0 + mBack) / 2);
  P.add('gun', cylZ(re, 0.08, seg, r0), 0, 0, e0 + 0.04);
  P.add('gun', cylZ(re, e1 - e0 - 0.16, seg), 0, 0, (e0 + e1) / 2);
  P.add('gun', cylZ(r1 + 0.004, 0.08, seg, re), 0, 0, e1 - 0.04);
  P.add('gun', cylZ(r1 - 0.004, len - 0.16 - e1, seg, r1), 0, 0, (e1 + len - 0.16) / 2);
  for (const z of fit.bandZs) P.add('gunDark', cylZ((z < e0 ? r0 : r1) + 0.004, 0.024, seg), 0, 0, z);
  // the evacuator's seam rings
  for (const z of [e0 + 0.10, e1 - 0.10]) P.add('gunDark', cylZ(re + 0.003, 0.012, seg), 0, 0, z);
  P.add('gun', cylZ(fit.muzzleR, 0.16, seg), 0, 0, len - 0.08);
  P.add('gun', box(0.07, 0.065, 0.11), 0, r1 + 0.035, len - 0.12);
  P.add('gunDark', cylZ(0.022, 0.012, 8), 0, r1 + 0.035, len - 0.06);
  muzzleBore(P, { z: len + 0.004, r: fit.caliberMm / 2000 });
  P.muzzleZ = len;
  return len;
}
