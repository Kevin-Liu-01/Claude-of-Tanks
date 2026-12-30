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
/** A half-space: every point with nx x + ny y + nz z <= d. */
type HalfSpace = readonly [nx: number, ny: number, nz: number, d: number];
/** A flat face of a convex solid: its corners in order, counter-clockwise seen from outside, and the outward normal. */
export interface SolidFace { readonly name: string; readonly points: readonly Vec3Tuple[]; readonly normal: Vec3Tuple }

/** The faces of the convex solid every named half-space holds. */
export function convexFaces(sides: Readonly<Record<string, HalfSpace>>): SolidFace[] {
  const faces: SolidFace[] = [], all = Object.entries(sides);
  for (const [name, [nx, ny, nz, d]] of all) {
    const l = Math.hypot(nx, ny, nz), n: Vec3Tuple = [nx / l, ny / l, nz / l], o = n.map((v) => v * d / l);
    const u: Vec3Tuple = Math.abs(n[1]) < 0.9 ? [n[2], 0, -n[0]] : [0, -n[2], n[1]], ul = Math.hypot(...u);
    const v: Vec3Tuple = [n[1] * u[2] - n[2] * u[1], n[2] * u[0] - n[0] * u[2], n[0] * u[1] - n[1] * u[0]];
    let ring = ([[-9, -9], [9, -9], [9, 9], [-9, 9]] as const).map(([a, b]): Vec3Tuple => [o[0] + (u[0] * a + v[0] * b) / ul,
      o[1] + (u[1] * a + v[1] * b) / ul, o[2] + (u[2] * a + v[2] * b) / ul]);
    for (const [other, [ax, ay, az, ad]] of all) {
      if (other === name) continue;
      const over = ring.map((p) => ax * p[0] + ay * p[1] + az * p[2] - ad), kept: Vec3Tuple[] = [];
      ring.forEach((p, i) => {
        const j = (i + 1) % ring.length, q = ring[j], t = over[i] / (over[i] - over[j]);
        if (over[i] <= 1e-9) kept.push(p);
        if ((over[i] < -1e-9 && over[j] > 1e-9) || (over[i] > 1e-9 && over[j] < -1e-9)) kept.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t, p[2] + (q[2] - p[2]) * t]);
      });
      ring = kept;
    }
    const points = ring.filter((p, i) => Math.hypot(...p.map((c, k) => c - ring[(i + 1) % ring.length][k])) > 1e-6);
    if (points.length > 2) faces.push({ name, points, normal: n });
  }
  return faces;
}

/** The 10B's wedge over each cheek (292, Kevin 2026-12-30: "do the orzel chevron fix on the type 10 b as well", then "its
 *  chevrons should meet and meld with turret much better"): a level ridge, an upper and a lower face meeting at it, a "<"
 *  from the side as on the Leopard 2A5, every face laid on the turret's own planes. The ridge runs `sweep` metres back a
 *  metre out, the cheeks' own plan angle. The raised roof (`roofY` at z 1.90, falling `roofFall` a metre) and the lower
 *  shelf (`shelfY`) run on forward until the upper face, climbing `rise` a metre back, meets them, so it covers the nose's
 *  own facets; a bevel closes the roof's step and dies into the step's wall. The lower face falls `fall` a metre back and
 *  meets the foot of the cheek's front wall at the floor line, which rises inboard of `keelX` as the nose's own floor does (the
 *  corner clears the engine deck through a full turn); the outer end leaves the side wall flush at endZ and draws
 *  in with it, under the wall's own chamfer; the inner end opens away from the gun. Hull frame, |x| outward. */
export const TYPE10B_WEDGE = Object.freeze({ xi: 0.49, ridgeY: 1.81, noseZ: 3.04, sweep: 0.80, rise: 0.43, fall: 0.42, y0: 1.593, keelX: 0.95, keelRise: 0.22,
  endX: 1.464, endZ: 1.40, endDraw: 0.085, innerZ: 2.30, innerOpen: 0.20, stepX: 0.997, roofY: 2.1066, roofFall: 0.109, shelfY: 1.909 });
/** The wedge's ridge line in plan at |x|. */
export const type10bRidgeZ = (x: number): number => TYPE10B_WEDGE.noseZ - (x - TYPE10B_WEDGE.xi) * TYPE10B_WEDGE.sweep;
const wedgeSides = (() => {
  const W = TYPE10B_WEDGE, foot = W.noseZ + W.xi * W.sweep;   // the ridge: z + sweep x = foot
  return {
    upper: [W.rise * W.sweep, 1, W.rise, W.ridgeY + W.rise * foot],
    lower: [W.fall * W.sweep, -1, W.fall, W.fall * foot - W.ridgeY],
    floor: [0, -1, 0, -W.y0],
    keel: [-W.keelRise, -1, 0, -W.y0 - W.keelRise * W.keelX],
    end: [1, 0, W.endDraw, W.endX + W.endDraw * W.endZ],
    // the side wall's 45-degree chamfer (1.93 up at |x| 1.35, z 1.50), carried on forward
    chamfer: [0.93, 1, 0.12, 1.93 + 0.93 * 1.35 + 0.12 * 1.50],
    inner: [-1, 0, 0, -W.xi],
    innerOpen: [-1, 0, W.innerOpen, -W.xi + W.innerOpen * W.innerZ],
  } satisfies Record<string, HalfSpace>;
})();
/** The turret's upper surfaces carried forward (3-4 mm under its own, which cover them): the raised roof, the lower shelf,
 *  the bevel on the roof's step ahead of z 2.03 and the plane that takes it back into the step's wall at z 1.60. Both
 *  lie nearer level than upright, so they take the roof's paint, not the side's. */
const wedgeTops = (() => {
  const W = TYPE10B_WEDGE;
  return {
    roof: [0, 1, W.roofFall, W.roofY + W.roofFall * 1.90],
    shelf: [0.05, 1, 0.05, W.shelfY + 0.05 * 1.15 + 0.05 * 1.90],
    bevel: [1, 1.15, 0, W.stepX + 1.15 * 2.09],
    fade: [1, 1.15, -0.43, W.stepX + 1.15 * 2.09 - 0.43 * 2.03],
  } satisfies Record<string, HalfSpace>;
})();
/** The wedge's three convex parts: under the raised roof carried forward, under the lower shelf outboard of the roof's step
 *  (|x| stepX), and the bevel over that shelf. `roofFrom` and `shelfFrom` cut the tops where the turret's own begin. */
export const type10bWedgeParts = (roofFrom = 1.60, shelfFrom: number = TYPE10B_WEDGE.endZ): SolidFace[][] => {
  const W = TYPE10B_WEDGE, { roof, shelf, bevel, fade } = wedgeTops;
  return [
    convexFaces({ ...wedgeSides, roof, step: [1, 0, 0, W.stepX], back: [0, 0, -1, -roofFrom] }),
    convexFaces({ ...wedgeSides, shelf, step: [-1, 0, 0, -W.stepX], back: [0, 0, -1, -shelfFrom] }),
    convexFaces({ upper: wedgeSides.upper, chamfer: wedgeSides.chamfer, roof, bevel, fade, step: [-1, 0, 0, -W.stepX], base: shelf.map((v) => -v) as unknown as HalfSpace }),
  ];
};
/** The dark strip along the ridge, 8 mm proud of it. */
export const type10bRidgeStrip = (): SolidFace[] => {
  const W = TYPE10B_WEDGE, foot = W.noseZ + W.xi * W.sweep, { end, chamfer, inner, innerOpen } = wedgeSides;
  return convexFaces({ end, chamfer: [...chamfer.slice(0, 3), chamfer[3] + 0.012] as unknown as HalfSpace, inner, innerOpen, top: [0, 1, 0, W.ridgeY + 0.012], under: [0, -1, 0, 0.012 - W.ridgeY],
    front: [W.sweep, 0, 1, foot + 0.010], rear: [-W.sweep, 0, -1, 0.05 - foot] });
};
/** The faces a shot meets; the others lie inside the turret or against each other. */
const WEDGE_OUTSIDE = new Set(['upper', 'lower', 'end', 'chamfer', 'inner', 'innerOpen', 'keel', 'bevel', 'fade']);
/** Where the turret's own roof and shelf begin: ahead of these the wedge's tops are the surface a shot meets. */
const ROOF_FRONT = 2.00, SHELF_FRONT = 1.92;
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

/** The 10B's add-on wedges (turret frame): the drawn wedge's outer faces, and the left one's foot. */
export function type10bWedgePlates(): ArmorPlate[] {
  const out: ArmorPlate[] = [];
  const [, , bevelled] = type10bWedgeParts(), [roofed, shelved] = type10bWedgeParts(ROOF_FRONT, SHELF_FRONT);
  const faces = [...type10bWedgeParts().flat().filter(({ name }) => WEDGE_OUTSIDE.has(name)),
    ...roofed.filter(({ name }) => name === 'roof'), ...shelved.filter(({ name }) => name === 'shelf'), ...bevelled.filter(({ name }) => name === 'roof')];
  for (const s of [-1, 1]) for (const { points, normal } of faces) {
    out.push(polygon(`type10b_wedge_${s > 0 ? 'R' : 'L'}`, 90, points.map(([x, y, z]) => local([s * x, y, z])),
      [s * normal[0], normal[1], normal[2]], WEDGE));
  }
  const F = MARK_ADDON_FOOT, foot = (x: number, y: number): Vec3Tuple => local([-x, y, F.z1]);
  out.push(facing('type10b_wedge_L', 90, foot(F.xinL, F.y0), foot(F.xo, F.y0), foot(F.xinL, F.y1), [0, 0, 1], WEDGE));
  return out;
}
