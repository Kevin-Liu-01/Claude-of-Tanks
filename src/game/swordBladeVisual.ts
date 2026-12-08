/**
 * swordBladeVisual.ts — Sword Tanks' blade on a battle tank (sword-tanks-281): fitted when the mode has blades
 * (MatchRuleset.sword), taken off when it does not (the player's visual goes back to the Garage pedestal).
 *
 * The builders arm it before the far LOD is prepared (battleVisualStreamer, mp/presentation/battlePresentation), so the
 * far stand-ins (vehicles/farLod.ts, built once from what a visual draws) carry the blade and not the hidden barrel; the
 * frame sync arms any visual those paths missed. A turretless hull's blade turns on its roof post with the turret's yaw
 * and the gun's pitch (the blade's lay, sim/movement.ts updateSwordLay); a turret carries its own. The edge takes the
 * viewer's ally or enemy colour (matchModeWorldPresentation's).
 */
import type { Object3D } from 'three';
import { bladeMount } from '../sim/bladeMount.ts';
import type { SwordRules } from '../sim/swordRules.ts';
import type { ArmorModel } from '../sim/armor.ts';
import { fitSwordBlade, type FittedSwordBlade } from '../fx/swordBladeModel.ts';

export const SWORD_EDGE_ALLY = 0x6fe887;
export const SWORD_EDGE_ENEMY = 0xf26a62;

const fitted = new WeakMap<Object3D, FittedSwordBlade>();

/** Fit the mode's blade to a built tank (once), or take it off where the mode has none. */
export function armSwordBlade(root: Object3D, armor: ArmorModel | null | undefined,
  sword: SwordRules | null | undefined): FittedSwordBlade | null {
  const have = fitted.get(root);
  if (!sword) {
    if (have) disarmSwordBlade(root);
    return null;
  }
  if (have) return have;
  const blade = fitSwordBlade(root, { lengthM: sword.lengthM, mount: bladeMount(armor), edgeColor: SWORD_EDGE_ENEMY });
  if (blade) fitted.set(root, blade);
  return blade;
}

/** Take the blade off and show the barrel again (the Garage boundary). */
export function disarmSwordBlade(root: Object3D): void {
  const have = fitted.get(root);
  if (!have) return;
  have.dispose();
  fitted.delete(root);
}

/** A frame: the blade armed, its edge in the viewer's colour, a roof post laid at the turret's yaw and the gun's pitch
 *  (the drawn lay, a move's swing already in it: battlePresentationRuntime swungPose), and the move's slide and roll
 *  (sword-combos-283; game/swordMovePresenter.ts), none where no move plays. */
export function syncSwordBlade(root: Object3D, armor: ArmorModel | null | undefined, sword: SwordRules | null | undefined,
  ally: boolean, turretYaw: number, gunPitch: number,
  move?: { readonly reach: number; readonly roll: number } | null): void {
  const blade = armSwordBlade(root, armor, sword);
  if (!blade) return;
  blade.setEdgeColor(ally ? SWORD_EDGE_ALLY : SWORD_EDGE_ENEMY);
  blade.setLay(turretYaw, gunPitch);
  blade.setMove(move?.reach ?? 0, move?.roll ?? 0);
}
