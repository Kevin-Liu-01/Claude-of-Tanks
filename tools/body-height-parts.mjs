// tools/body-height-parts.mjs — a built tank's body: hull and turret without its radio whips, antennas, pintle and roof
// weapons and their mounts, or other thin roof fittings (Main's ruling 2026-10-30). Whips never set a card's frame (the
// icons page draws a whip-free twin) and the whip-rod census checks every rod on the roof is tagged as one.
//
// The parts are named by tags the builders already set, never by shape:
//   - fitting roots (profiles/kit.ts FITTINGS): antennaWhip, and the roof-gun set ghillieSuit.ts's ROOF_GUN_FITTINGS names;
//   - working auxiliary stations (remoteControlled + auxiliaryPivot, as tools/vehicle-controls-inventory.mjs reads them);
//   - the 'antenna' seat role on parts drawn into ordinary buckets (spareTrackSeat.ts withSeatRole, profiles/antennaPart.ts;
//     the bucket merge keeps their spans as seatRoleRanges), cut from the merged mesh rather than hiding it, and on the
//     own geometry of a mesh drawn outside the buckets (the Barak's instanced whips).
// The main gun's rig stays body, and so does a roof station that is the vehicle's primary weapon (ares_apc's RWS).
// Imported by tools/icons-page.html, tools/whip-rods.mjs and the profiles' body-height receipts.

/** Fitting types that are roof fittings; the antenna ones never count toward any height. A commander's sight tower over
 * the cupola (kit.ts roofSight, 267) is one: a published height is taken to the cupola or the roof gun, so the body leaves
 * the tower out and the roof-fittings top keeps it. */
export const ROOF_FITTING_TYPES = Object.freeze(['antennaWhip', 'pintleMG', 'americanM2', 'americanRws', 'openYokeRws',
  'weaponStationMount', 'auxiliaryWeapon', 'roofSight']);
export const ANTENNA_FITTING_TYPES = Object.freeze(['antennaWhip']);
/** Seat roles cut from merged buckets (all antennas). */
export const BODY_EXCLUDED_SEAT_ROLES = Object.freeze(['antenna']);

const roofTypes = new Set(ROOF_FITTING_TYPES);
const antennaTypes = new Set(ANTENNA_FITTING_TYPES);
const cutRoles = new Set(BODY_EXCLUDED_SEAT_ROLES);

/** Whether a roof-fitting tag (roofFittingParts) names an antenna, which leaves every height, or a roof weapon, which only
 * the body leaves. */
export function isAntennaTag(tag) {
  const kind = tag.split(':')[0];
  return antennaTypes.has(kind) || cutRoles.has(kind);
}

/** The tag that makes `object` (under `root`) a roof fitting, or null. Anything on the main gun's rig is body. */
export function roofFittingTag(object, root) {
  let tag = null;
  for (let p = object; p && p !== root; p = p.parent) {
    const data = p.userData || {};
    if (p.name === 'rig_gun' || p.name === 'rig_recoil' || data.primaryWeapon) return null;
    if (tag) continue;
    if (typeof data.fitting === 'string' && roofTypes.has(data.fitting)) tag = `${data.fitting}:${p.name}`;
    else if (data.remoteControlled && data.auxiliaryPivot) tag = `station:${p.name}`;
  }
  return tag;
}

/** `geometry` without the triangles in `ranges` (corner slots: index entries, or vertex numbers when non-indexed),
 * sharing its attributes. Its bounding box covers the kept triangles only (three's computeBoundingBox reads every vertex
 * of the shared buffer, the cut whip's included). */
export function bodyGeometryWithout(geometry, ranges) {
  const index = geometry.index;
  const n = index ? index.count : geometry.getAttribute('position').count;
  const cut = new Uint8Array(n);
  for (const r of ranges) cut.fill(1, Math.max(0, r.start), Math.min(n, r.start + r.count));
  const kept = [];
  for (let t = 0; t + 2 < n; t += 3) {
    if (cut[t]) continue;
    kept.push(index ? index.getX(t) : t, index ? index.getX(t + 1) : t + 1, index ? index.getX(t + 2) : t + 2);
  }
  const body = new geometry.constructor();
  for (const [name, attribute] of Object.entries(geometry.attributes)) body.setAttribute(name, attribute);
  body.setIndex(kept);
  if (!geometry.boundingBox) geometry.computeBoundingBox();
  const position = geometry.getAttribute('position'), lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (const i of kept) for (let a = 0; a < 3; a++) {
    const v = position.getComponent(i, a);
    if (v < lo[a]) lo[a] = v;
    if (v > hi[a]) hi[a] = v;
  }
  body.boundingBox = geometry.boundingBox.clone();
  if (kept.length) { body.boundingBox.min.set(...lo); body.boundingBox.max.set(...hi); } else body.boundingBox.makeEmpty();
  return body;
}

/**
 * The roof fittings of one build: `nodes` (render node -> tag) leave the body whole; `trimmed` (render node -> body
 * geometry) lose their tagged antenna spans. isAntennaTag sorts the nodes.
 */
export function roofFittingParts(root, { isRenderNode }) {
  const nodes = new Map(), trimmed = new Map();
  root.traverse((o) => {
    if (!isRenderNode(o)) return;
    const tag = roofFittingTag(o, root) ?? (cutRoles.has(o.geometry.userData?.seatRole) ? `${o.geometry.userData.seatRole}:${o.name}` : null);
    if (tag) { nodes.set(o, tag); return; }
    if (o.isInstancedMesh) return;
    const ranges = (o.userData?.seatRoleRanges ?? []).filter((r) => cutRoles.has(r.role));
    if (ranges.length) trimmed.set(o, bodyGeometryWithout(o.geometry, ranges));
  });
  return { nodes, trimmed };
}
