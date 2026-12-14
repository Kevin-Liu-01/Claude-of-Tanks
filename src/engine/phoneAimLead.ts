/**
 * The phone surfaces' turret lead cap (mobile-controls-283; Kevin 2026-12-08 on the phone controller: "when i swipe right
 * the tanks turret turns left"; docs/MOBILE-CONTROLS.md "The view waits for the turret").
 *
 * A swipe on the phone controller's sight (a flick turns up to five times as far, src/pad/padInput.ts AIM_CURVE) or on
 * the battle's touch layout could swing the view 160 degrees in a tenth of a second, far past any turret's traverse: on
 * the drawn frame the gun then pointed far to the LEFT of a view the player had turned right, and crawled back. The view
 * a phone turns may lead the turret by LEAD_CAP_RAD at most: a faster swipe saturates and the view waits for the turret,
 * so the gun stays by the reticle and visibly turns the swipe's way. The cap is the phone's share of the yaw only (the
 * mouse and the gamepad turn the view freely), and it lifts while free look is held (a glance behind). A view already
 * further ahead than the cap (free look just let go, an auto-aim swing) may come back, never go further.
 */

/** How far, in radians, the view a phone turns may lead the turret (30 degrees). */
export const PHONE_LEAD_CAP_RAD = Math.PI / 6;

const wrapPi = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));

/** The yaw step a phone's `step` may take, given the view's yaw and the turret's world yaw (both in radians, the
 *  project's yaw convention): `step` as asked while the lead stays within the cap, else only as far as the cap (or as the
 *  lead already stood, when it was further). */
export function phoneYawStep(viewYaw: number, turretWorldYaw: number, step: number, cap = PHONE_LEAD_CAP_RAD): number {
  if (step === 0) return 0;
  const lead = wrapPi(viewYaw - turretWorldYaw);
  const limit = Math.max(cap, Math.abs(lead));
  const next = Math.max(-limit, Math.min(limit, lead + step));
  return next - lead;
}
