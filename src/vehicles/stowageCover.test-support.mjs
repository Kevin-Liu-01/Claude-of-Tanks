// stowageCover.test-support.mjs — stowagePacker.selftest rule 5, shared with stowageKitDrawn.selftest's per-id rule
// (lane stowage-kits-286, Main 12-14).
import { STOWAGE_ITEMS, STOWAGE_KITS, STOWAGE_LOAD_HEAD, placementHalfExtents } from './stowagePacker.ts';

/**
 * The share of a basket's long axis its floor load covers (rule 5), or null where the rule does not apply (a basket too
 * shallow or too narrow for the kit's floor items). A keep-out counts as covered, and so does floor under a ceiling lower
 * than the style's lowest floor or small item plus its reach (Main 12-14: no item could stand there). `placements` are
 * the packer's (layer 0 is the floor).
 */
export function floorCover(placements, env, style, rod = 0.024) {
  const span = Math.max(Math.abs(env.x1 - env.x0), Math.abs(env.z1 - env.z0)) - 2 * (rod + 0.01);
  if (!(env.edge + STOWAGE_LOAD_HEAD - env.floor >= 0.5 && Math.min(Math.abs(env.x1 - env.x0), Math.abs(env.z1 - env.z0)) >= 0.28)) return null;
  const alongX = Math.abs(env.x1 - env.x0) >= Math.abs(env.z1 - env.z0);
  const lowest = Math.min(...[...STOWAGE_KITS[style].floor, ...STOWAGE_KITS[style].small]
    .map(([id]) => STOWAGE_ITEMS[id].tall + STOWAGE_ITEMS[id].reach[2]));
  // the floor items' union along the long axis (two rows over the same stretch count once)
  const spans = placements.filter((p) => p.layer === 0).map((p) => {
    const h = placementHalfExtents(p)[alongX ? 0 : 1], c = alongX ? p.x : p.z;
    return [c - h, c + h];
  }).concat((env.keepOut ?? []).map((k) => (alongX ? [k.x0, k.x1] : [k.z0, k.z1])))
    .concat((env.ceiling ?? []).filter((c) => c.y - env.floor < lowest).map((c) => (alongX ? [c.x0, c.x1] : [c.z0, c.z1])))
    .sort((p, q) => p[0] - q[0]);
  let covered = 0, end = -Infinity;
  for (const [s0, s1] of spans) { if (s1 > end) { covered += s1 - Math.max(s0, end); end = s1; } }
  return covered / span;
}
