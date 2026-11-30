// src/vehicles/suitDressing.ts — a camouflage suit's dressing: the one rule for "this draw is suit cloth".
//
// ghillieSuit.ts builds a suit's net and garnish as nonArmor open-lattice decor named <id>_ghillie_<owner>_net /
// _leaves. Cloth hangs over the armour and never stands for it: paint is never backed by it (vehicleMarkingSeating.ts,
// 2026-10-21, the M1A1 Abrams FEP's hull insignia read on the ULCANS drape), a shell's scar never lands on it
// (fx/impactDecals.ts, the netting lane 2026-10-11), and a floating plate is never fitted onto it
// (tools/hitbox-fit-census-lib.mjs plateFitReceipts; leo2a7-cheeks-fenders-280: leo2a5's turret_chevron_L_upper_2 fitted
// onto its turret leaves where the leo2a5dk, the same turret without the net, dropped it). The merged open-lattice
// buckets (tankFactoryCore.ts tagMergedBucket: slat and grille lattice, not named _ghillie_) are not dressing.
import type * as THREE from 'three';

/** True for a camouflage suit's net or garnish draw. */
export function isSuitDressing(object: THREE.Object3D): boolean {
  return object.userData?.continuityRole === 'open-lattice' && /_ghillie_/.test(object.name);
}
