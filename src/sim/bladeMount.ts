/**
 * bladeMount.ts — where Sword Tanks' blade turns on a hull (sword-tanks-281), apart from the blade law (swordBlades.ts)
 * so the drawn blade (fx/swordBladeModel.ts, game/swordBladeVisual.ts) reads the same mount without the strike's
 * closure (the armour trace, the damage) in the boot.
 */
import type { ArmorModel } from './armor.ts';

/**
 * Where a hull's blade turns (hull frame, m): the turret's pivot and, from it, the gun's trunnion, where the barrel was.
 * A turretless hull (a casemate: its gun is built into the hull, its pivot inside it) has a post on its roof instead:
 * the pivot over the armour's turret pivot at the hull's top (its highest hull plate), the trunnion `ROOF_POST_M` above.
 * The drawn blade reads the same mount (fx/swordBladeModel.ts), so what is drawn is what strikes.
 */
export interface BladeMount {
  readonly pivot: readonly [number, number, number];
  readonly trunnion: readonly [number, number, number];
  readonly roofPost: boolean;
}
export const ROOF_POST_M = 0.3;
const _mounts = new WeakMap<ArmorModel, BladeMount>();
const NO_ARMOR_MOUNT: BladeMount = Object.freeze({ pivot: [0, 1.5, 0] as const, trunnion: [0, 0.25, 0.5] as const, roofPost: false });
export function bladeMount(armor: ArmorModel | null | undefined): BladeMount {
  if (!armor) return NO_ARMOR_MOUNT;
  let mount = _mounts.get(armor);
  if (mount) return mount;
  const tp = armor.turretPivot ?? [0, 1.5, 0], gp = armor.gunPivot ?? [0, 0, 0];
  if (armor.turretless) {
    let top = tp[1] ?? 1.5;
    for (const plate of armor.hullPlates ?? []) for (const v of plate.verts) top = Math.max(top, v[1]);
    mount = Object.freeze({ pivot: [tp[0] ?? 0, top, tp[2] ?? 0] as const, trunnion: [0, ROOF_POST_M, 0] as const, roofPost: true });
  } else {
    mount = Object.freeze({ pivot: [tp[0] ?? 0, tp[1] ?? 0, tp[2] ?? 0] as const,
      trunnion: [gp[0] ?? 0, gp[1] ?? 0, gp[2] ?? 0] as const, roofPost: false });
  }
  _mounts.set(armor, mount);
  return mount;
}
