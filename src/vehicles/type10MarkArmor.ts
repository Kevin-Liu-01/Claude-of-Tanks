// The Type 10 marks' added armour (267; owner 2026-11-01, "different ... armor"; Main's ruling the same day: armour that
// reads as armour is armour, with its own plates). The datums the builders draw (profiles/japan.ts) and the plates the
// specs carry (type10FamilyFrames.ts), from one table, as type90bArmor.ts does for the Type 90 (B)'s roller plate.
// Boot-light: plain data and the plate helper, no geometry. Hull frame (metres); turret plates are returned in the
// turret's frame about the Type 10's pivot.
//
// Values, each a fleet precedent for the same class of package:
// - the TK-X's trial cheek modules: bolt-on composite boxes over the cheeks, the Leopard 2A5's bolt-on cheek chevrons'
//   values (turret_chevron_*: 90 mm spaced, KE 220, CE 750);
// - the TK-X's glacis trial plate: 40 mm of bolted rolled steel, spaced over the glacis (KE and CE its thickness);
// - the 10B's add-on wedges (turned to a level ridge in 292, their values kept): the Leopard 2A5/2A6 add-on wedge module's values (turret_wedge_*: 90 mm spaced, KE 279,
//   CE 953), the same class of upgrade package.
import { plate, type ArmorPlate, type Vec3Tuple } from './specHelpers.ts';

/** The Type 10's turret pivot (profiles/type10X.ts PIVOT): turret plates are kept about it. */
const PIVOT = [-0.00276, 1.50832, 0.20655] as const;

/** The TK-X's trial module over each cheek, |x| xi..xo, y y0..y1, z z0..z1 (its front face at z1). */
export const TKX_TRIAL_MODULE = Object.freeze({ xi: 0.49, xo: 1.40, z0: 1.62, z1: 2.56, y0: 1.57, y1: 2.15 });
/** The TK-X's glacis trial plate: 1.50 x 0.62 m, 40 mm, centred at z 2.93 on the glacis (1.370 -> 1.3065 over z 2.50..3.3137). */
export const TKX_GLACIS_PLATE = Object.freeze({ halfW: 0.75, z0: 2.62, z1: 3.24, t: 0.04 });
/** The glacis' top line under the trial plate. */
export const tkxGlacisY = (z: number): number => 1.339 - (z - 2.898) * ((1.370 - 1.3065) / (3.3137 - 2.50));
/** The 10B's wedge over each cheek (292, Kevin 2026-12-30: "do the orzel chevron fix on the type 10 b as well"): its ridge
 *  runs level across the cheek, an upper and a lower face meeting at it, a "<" from the side as on the Leopard 2A5. |x|
 *  xi..xo; its back on the cheek's face at backZ; level from there to the breaks, `reach` behind the ridge; the ridge at
 *  noseZ inboard, swept back by `sweep` metres a metre. The reach keeps a level shot's mean path through the front plates
 *  the upright edge's (its two raked cheeks and blunt nose, 262-291). */
export const TYPE10B_WEDGE = Object.freeze({ xi: 0.49, xo: 1.42, backZ: 1.62, y0: 1.58, ridgeY: 1.865, y1: 2.15,
  noseZ: 2.86, sweep: 0.45, reach: 0.78 });
/** The wedge's ridge line in plan at |x|. */
export const type10bRidgeZ = (x: number): number => TYPE10B_WEDGE.noseZ - (x - TYPE10B_WEDGE.xi) * TYPE10B_WEDGE.sweep;
/** The wedge's side section at |x|, [z, y] round from the back's foot. */
export function type10bWedgeSection(x: number): readonly (readonly [number, number])[] {
  const W = TYPE10B_WEDGE, ridge = type10bRidgeZ(x), at = ridge - W.reach;
  return [[W.backZ, W.y0], [at, W.y0], [ridge, W.ridgeY], [at, W.y1], [W.backZ, W.y1]];
}
/** The foot under the Type 10's nose (267, the shrink-only roof-pocket ledger): a mark's add-on beside the mantlet walled
 *  the air under the nose's sloped underside, a slot that read as a see-through pocket. The foot fills it flush with the
 *  nose's tip from the mantlet's side (|x| xinL; on the right the coaxial recess's wall, xinR) to the add-on (xo), y y0..y1,
 *  z z0..z1. */
const NOSE_FOOT = { xinL: 0.20, xinR: 0.50, y0: 1.62, y1: 1.80, z0: 2.22, z1: 2.49 } as const;
/** The marks' add-on's foot, the left only: on the right the recess's wall meets the add-on's inner face (0.49). */
export const MARK_ADDON_FOOT = Object.freeze({ ...NOSE_FOOT, xo: 0.52 });

const CHEVRON = { kind: 'spaced', keMm: 220, ceMm: 750 } as const;
const WEDGE = { kind: 'spaced', keMm: 279, ceMm: 953 } as const;

const local = ([x, y, z]: Vec3Tuple): Vec3Tuple => [x - PIVOT[0], y - PIVOT[1], z - PIVOT[2]];

/** A plate through v0, v1 and v3 whose normal looks along `out`. */
function facing(name: string, mm: number, v0: Vec3Tuple, v1: Vec3Tuple, v3: Vec3Tuple, out: Vec3Tuple,
  o: Parameters<typeof plate>[5]): ArmorPlate {
  const a = [v1[0] - v0[0], v1[1] - v0[1], v1[2] - v0[2]], b = [v3[0] - v0[0], v3[1] - v0[1], v3[2] - v0[2]];
  const n = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  return n[0] * out[0] + n[1] * out[1] + n[2] * out[2] >= 0 ? plate(name, mm, v0, v1, v3, o) : plate(name, mm, v0, v3, v1, o);
}

/** The TK-X's trial cheek modules (turret frame: front, top, outer and inner faces a side, the left one's foot) and its
 *  glacis plate (hull). */
export function tkxTrialPlates(): { turret: ArmorPlate[]; hull: ArmorPlate[] } {
  const { xi, xo, z0, z1, y0, y1 } = TKX_TRIAL_MODULE, turret: ArmorPlate[] = [];
  for (const s of [-1, 1]) {
    const tag = s > 0 ? 'R' : 'L', p = (x: number, y: number, z: number): Vec3Tuple => local([s * x, y, z]);
    turret.push(
      facing(`tkx_trial_module_${tag}`, 90, p(xi, y0, z1), p(xo, y0, z1), p(xi, y1, z1), [0, 0, 1], CHEVRON),
      facing(`tkx_trial_module_${tag}`, 90, p(xi, y1, z0), p(xo, y1, z0), p(xi, y1, z1), [0, 1, 0], CHEVRON),
      facing(`tkx_trial_module_${tag}`, 90, p(xo, y0, z0), p(xo, y0, z1), p(xo, y1, z0), [s, 0, 0], CHEVRON),
      facing(`tkx_trial_module_${tag}`, 90, p(xi, y0, z0), p(xi, y0, z1), p(xi, y1, z0), [-s, 0, 0], CHEVRON));
  }
  const F = MARK_ADDON_FOOT, foot = (x: number, y: number, z: number): Vec3Tuple => local([-x, y, z]);
  turret.push(facing('tkx_trial_module_L', 90, foot(F.xinL, F.y0, F.z1), foot(F.xo, F.y0, F.z1), foot(F.xinL, F.y1, F.z1), [0, 0, 1], CHEVRON));
  const { halfW, z0: g0, z1: g1, t } = TKX_GLACIS_PLATE;
  const hull = [facing('tkx_glacis_trial_plate', 40, [-halfW, tkxGlacisY(g0) + t, g0], [halfW, tkxGlacisY(g0) + t, g0],
    [-halfW, tkxGlacisY(g1) + t, g1], [0, 1, 0], { kind: 'spaced' })];
  return { turret, hull };
}

/** A flat convex plate through `points` in order round its edge, whose normal looks along `out`. */
function polygon(name: string, mm: number, points: readonly Vec3Tuple[], out: Vec3Tuple, o: Parameters<typeof plate>[5]): ArmorPlate {
  const quad = facing(name, mm, points[0], points[1], points[points.length - 1], out, o);
  const forward = quad.verts[1] === points[1];
  return { ...quad, verts: forward ? [...points] : [points[0], ...points.slice(1).reverse()], convexPolygon: true };
}

/** The 10B's add-on wedges (turret frame): the level top, the chevron's upper and lower faces, both ends, and the left
 *  one's foot. */
export function type10bWedgePlates(): ArmorPlate[] {
  const out: ArmorPlate[] = [], { xi, xo } = TYPE10B_WEDGE, inner = type10bWedgeSection(xi), outer = type10bWedgeSection(xo);
  for (const s of [-1, 1]) {
    const name = `type10b_wedge_${s > 0 ? 'R' : 'L'}`;
    const p = (x: number, [z, y]: readonly [number, number]): Vec3Tuple => local([s * x, y, z]);
    const [, footI, ridgeI, topI, backI] = inner, [, footO, ridgeO, topO, backO] = outer;
    out.push(
      polygon(name, 90, [p(xi, backI), p(xo, backO), p(xo, topO), p(xi, topI)], [0, 1, 0], WEDGE),
      facing(name, 90, p(xi, topI), p(xo, topO), p(xi, ridgeI), [0, 1, 1], WEDGE),
      facing(name, 90, p(xi, footI), p(xo, footO), p(xi, ridgeI), [0, -1, 1], WEDGE),
      polygon(name, 90, outer.map((q) => p(xo, q)), [s, 0, 0], WEDGE),
      polygon(name, 90, inner.map((q) => p(xi, q)), [-s, 0, 0], WEDGE));
  }
  const F = MARK_ADDON_FOOT, foot = (x: number, y: number): Vec3Tuple => local([-x, y, F.z1]);
  out.push(facing('type10b_wedge_L', 90, foot(F.xinL, F.y0), foot(F.xo, F.y0), foot(F.xinL, F.y1), [0, 0, 1], WEDGE));
  return out;
}
