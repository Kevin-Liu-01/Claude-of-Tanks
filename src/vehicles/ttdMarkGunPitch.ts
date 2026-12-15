// The production TTDs' gun depression by yaw (south-africa-modern-285), measured on each mark's build with
// tools/gun-depression-sweep.mjs --no-suit (2026-12-14, after the tow cables moved to the fender ledge, the tarp to the
// raked rear plate and the 140's mantlet to 1.12): [yaw degrees, the lowest pitch degrees] as southAfricaSpecs.ts's other
// rows. No mount conflicts, nothing blocked at +20. Over the bow the longer guns meet the glacis sooner than the TTD's 105
// (-8 and -6 against -10); astern both hold about level over the raised engine deck, as the TTD does.
// First-party data: Kevin B. Liu (NOTICE.md).
type PitchByYaw = ReadonlyArray<readonly [number, number]>;

/** TTD 120: the GT6 at 120 mm, 4.70 m ahead of the trunnion. */
export const TTD_120_GUN_PITCH: PitchByYaw = [[0, -8], [46, -7.4], [47, -6.1], [48, -5.5], [62, -5.5], [68, -6.8],
  [109, -5.5], [110, -4.6], [123, -4.6], [126, -5.3], [143, -4.7], [144, -3.9], [145, -3.4], [147, -3], [151, -2.5],
  [154, -1.7], [159, -0.7], [161, -0.7], [165, -0.8], [168, -1.5], [180, -1.5]];

/** TTD 140: the GT6 at 140 mm, 5.00 m ahead of the trunnion, its larger mantlet and thicker barrel. */
export const TTD_140_GUN_PITCH: PitchByYaw = [[0, -6], [46, -5.4], [47, -4.2], [48, -3.6], [61, -3.5], [70, -4.8],
  [108, -3.8], [110, -2.7], [123, -2.7], [127, -3.4], [143, -2.8], [145, -2.3], [150, -1.8], [153, -0.1], [154, 0.1],
  [164, 0], [169, -1.1], [180, -1]];
