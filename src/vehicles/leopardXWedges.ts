// The leopardX frontal wedges: one source for the drawn cheek fronts (profiles/leopardX.ts opticPocket and
// a7ForwardCheek draw them from these), the drawn wedge (lofted from those cheeks' front sections to its authored forward
// stations) and its armour (sourceXFleetSpecs.ts fits the spaced turret_wedge plates on the same sections), so neither the
// wedge nor its plates can drift off the cheeks again. Boot-light: numbers and plate arithmetic only, no geometry library.
// (Release 266, Main 2026-10-31: a visual wedge with no wedge plates where it is drawn lets its hits fall through to
// whichever main plate is nearest; the 2A5M had none, and the 2A6M's and 2A7V's donor pairs sat behind their cheeks.)
// (280, the owner 2026-11-28: "i can see turret peeking out behind the cheeks which are not aligned properly": the wedge
// roots were authored inside the cheek fronts, so the cheeks' front faces showed around them, 15 cm under the 2A5's and
// over the 2A7V's ridge. Each wedge now starts on its own drawn cheek fronts, as the 2A6's is the forward run of its
// cheeks; profiles/leopardWedgeFit.selftest.mjs reads the drawn turrets.)
// (leo2a7-cheeks-fenders-280, the owner 2026-11-30: "I can see the turret through this cheek": the cheeks' back sections
// were authored smaller than the body shell's front section they start on, so the body's front face stood 17 cm over the
// 2A7's outward-falling forward cheek. Each cheek now starts on the body's drawn front section, as each wedge starts on
// its cheeks: the body's front station lives here and the builders draw it from here.)
import type { ArmorPlate, Vec3Tuple } from './specHelpers.ts';

/** [z, left x, right x, bottom y, top y], hull-frame metres. */
export type WedgeStation = readonly [z: number, left: number, right: number, bottom: number, top: number];
type Ring = [number, number][];

/** A shell station's octagon in the hull frame (profiles/leopardX.ts shellSection subtracts the turret pivot). */
export function leopardXShellRing([, left, right, bottom, top]: WedgeStation, bevelWidth = .12, upperDepth = .16): Ring {
  const depth = top - bottom;
  const lower = Math.min(.105, depth * .23);
  const upper = Math.min(upperDepth, depth * .32);
  const bevel = Math.min(bevelWidth, (right - left) * .16);
  return [[left + bevel, bottom], [right - bevel, bottom], [right, bottom + lower], [right, top - upper],
    [right - bevel, top], [left + bevel, top], [left, top - upper], [left, bottom + lower]];
}

/** A leopardX turret's cheek front as opticPocket draws it: the narrow left cheek, the sight's open approach between
 *  x0 and x1 over its floor, and the right cheek (on the 2A7V its measured forward cheek, LEOPARD_A7_FORWARD_CHEEK).
 *  `body` is the body shell's front station (the builder's last shell station, drawn from here) and its bevels; the
 *  cheeks and the sight floor start on it at its z. */
export interface LeopardXCheekFront {
  readonly body: WedgeStation; readonly bodyBevel?: readonly [bevel: number, upper: number]; readonly mouth: number; readonly x0: number; readonly x1: number;
  readonly floor: number; readonly roof: number; readonly outerLeft: number; readonly outerRight: number;
  readonly bottom: number; readonly frontRoof?: number; readonly cheekShoulder?: number; readonly mouthInset?: number;
  readonly frontBottomRise?: number; readonly sourceA7Cheek?: boolean;
}

export const LEOPARD_X_CHEEKS = Object.freeze({
  leo2a7v: { body: [1.65, -1.56, 1.48, 1.748, 2.601], mouth: 2.51, x0: -1.025, x1: -.60, floor: 2.352, roof: 2.61, outerLeft: -1.56, outerRight: 1.48,
    bottom: 1.75, sourceA7Cheek: true },
  leo2a6m: { body: [1.66, -1.27, 1.283, 1.741, 2.459], mouth: 2.43, x0: -1.04, x1: -.56, floor: 2.15, roof: 2.46, frontRoof: 2.302, outerLeft: -1.27,
    outerRight: 1.283, bottom: 1.738 },
  leo2a5m: { body: [1.36, -1.496, 1.374, 1.675, 2.374], mouth: 2.28, x0: -1.10, x1: -.65, floor: 2.12, roof: 2.38, outerLeft: -1.497, outerRight: 1.375,
    bottom: 1.675 },
  leo2a5: { body: [1.64, -1.22, 1.22, 1.679, 2.37], bodyBevel: [.028, .045], mouth: 2.41, x0: -1.02, x1: -.55, floor: 2.10, roof: 2.39, frontRoof: 2.235, outerLeft: -1.39,
    outerRight: 1.39, bottom: 1.704, cheekShoulder: 2.06, mouthInset: .17, frontBottomRise: 0 },
} as const satisfies Record<string, LeopardXCheekFront>);

/** The cheek and sight-floor stations opticPocket lofts forward of their back sections (leopardXCheekBacks), to the
 *  mouth. */
export function leopardXCheekStations(cfg: LeopardXCheekFront): { left: WedgeStation[]; right: WedgeStation[];
  floor: WedgeStation[] } {
  const { mouth, x0, x1, floor, roof, outerLeft, outerRight, bottom } = cfg, back = cfg.body[0];
  const frontRoof = cfg.frontRoof ?? Math.max(floor + .026, roof - .30);
  const inset=cfg.mouthInset??.31, rise=cfg.frontBottomRise??.16;
  const left:WedgeStation[]=[];
  const right:WedgeStation[]=[];
  if(cfg.cheekShoulder!==undefined) {
    const k=(cfg.cheekShoulder-back)/(mouth-back);
    left.push([cfg.cheekShoulder,outerLeft-.03,x0,bottom,roof+(frontRoof-roof)*k]);
    right.push([cfg.cheekShoulder,x1,outerRight+.03,bottom,roof+(frontRoof-roof)*k]);
  }
  left.push([mouth,Math.min(outerLeft+inset,x0-.065),x0,bottom+rise,frontRoof]);
  right.push([mouth,x1,Math.max(outerRight-inset,x1+.065),bottom+rise,frontRoof]);
  return { left, right, floor: [[mouth + .005, x0 - .012, x1 + .012, bottom + .16, floor - .012]] };
}

/** An octagon's corner cuts: how far its bottom and top corners run in, and how far its side corners run down/up. */
interface Chamfer { readonly bevel: number; readonly lower: number; readonly upper: number }

/** The cuts leopardXShellRing makes on a station. */
function shellChamfer([, left, right, bottom, top]: WedgeStation, bevelWidth = .12, upperDepth = .16): Chamfer {
  const depth = top - bottom;
  return { bevel: Math.min(bevelWidth, (right - left) * .16), lower: Math.min(.105, depth * .23),
    upper: Math.min(upperDepth, depth * .32) };
}

/** leopardXShellRing's corner order, with each side's own cuts. */
function octagon(left: number, right: number, bottom: number, top: number, l: Chamfer, r: Chamfer): Ring {
  return [[left + l.bevel, bottom], [right - r.bevel, bottom], [right, bottom + r.lower], [right, top - r.upper],
    [right - r.bevel, top], [left + l.bevel, top], [left, top - l.upper], [left, bottom + l.lower]];
}

/** A cheek's corner where it meets the sight's approach: square to the body face (2 mm, so the loft keeps 8 corners). */
const SQUARE: Chamfer = Object.freeze({ bevel: .002, lower: .002, upper: .002 });

/**
 * The cheeks' and sight floor's back sections, hull frame at the body's front z: each covers the body shell's drawn front
 * section across its band and its own authored back outline (the 2A5's cheeks stand proud of its body), so no body front
 * face shows round a cheek. Outer corners take the smaller of the body's and the cheek's cuts, so the cut stays inside
 * both; the corners on the sight's approach are square, as the body face there is, and so is the sight floor's back (its
 * cut corners left notches of body face beside the approach's walls). The 2A7V's forward cheek starts as
 * the body's own front section right of the approach (its measured rows run forward from there).
 */
export function leopardXCheekBacks(cfg: LeopardXCheekFront): { readonly z: number; readonly left: Ring;
  readonly right: Ring; readonly floor: Ring } {
  const { body, x0, x1, floor, roof, outerLeft, outerRight, bottom } = cfg, [z] = body;
  const [bevel, upper] = cfg.bodyBevel ?? [.12, .16];
  const bodyCut = shellChamfer(body, bevel, upper), low = Math.min(bottom, body[3]), high = Math.max(roof, body[4]);
  const cut = (station: WedgeStation): Chamfer => {
    const own = shellChamfer(station);
    return { bevel: Math.min(own.bevel, bodyCut.bevel), lower: Math.min(own.lower, bodyCut.lower),
      upper: Math.min(own.upper, bodyCut.upper) };
  };
  const leftEdge = Math.min(outerLeft, body[1]), rightEdge = Math.max(outerRight, body[2]);
  const left = octagon(leftEdge, x0, low, high, cut([z, leftEdge, x0, low, high]), SQUARE);
  const right = cfg.sourceA7Cheek
    ? fromLowest(clipBand(leopardXShellRing(body, bevel, upper), x1, Infinity))
    : octagon(x1, rightEdge, low, high, SQUARE, cut([z, x1, rightEdge, low, high]));
  return { z, left, right, floor: octagon(x0 - .012, x1 + .012, low, floor, SQUARE, SQUARE) };
}

/** The 2A7V's measured forward (right) cheek forward of its back section (leopardXCheekBacks: the body's front section),
 *  [z, outer, ridge, bottom, left top, peak, outer top]: its raised ridge runs diagonally in plan and its outer armour
 *  falls about .27 m per lateral metre; its last row is the cheek's mouth. (Its measured first row at the body's z, top
 *  2.40 outboard and its lower corner at 1.99, stood inside the body's front section and left 17 cm of it showing.) */
export const LEOPARD_A7_FORWARD_CHEEK: readonly (readonly number[])[] = Object.freeze([
  [2.10,1.45,.45,1.8306,2.54285,2.56965,2.3017],
  [2.30,1.39,.30,1.8927,2.45903,2.52886,2.2363],
  [2.51,1.17,.10,1.930,2.3709,2.4904,2.2057],
]);

/** One forward-cheek row's section in the hull frame, from the sight's approach wall at x -0.60. */
export function leopardA7ForwardCheekRing([, outer, ridge, bottom, leftTop, peak, outerTop]: readonly number[]): Ring {
  return [[-.60,bottom],[ridge,bottom],[outer,Math.min(outerTop-.045,bottom+.24)],[outer,outerTop],[ridge,peak],[-.60,leftTop]];
}

/** Where the fit can't measure: each wedge's forward stations, to its nose (the source fronts leopardX.selftest pins). */
export const LEOPARD_X_WEDGES: Readonly<Record<keyof typeof LEOPARD_X_CHEEKS, { readonly stations: readonly WedgeStation[] }>> =
  Object.freeze({
    leo2a7v: { stations: [[2.82, -.72, .77, 2.016, 2.286], [3.11, -.22, .29, 2.146, 2.181]] },
    leo2a6m: { stations: [[2.95, -.60, .64, 2.038, 2.219], [3.28, -.20, .29, 2.104, 2.126]] },
    leo2a5m: { stations: [[2.70, -.76, .63, 1.813, 2.139], [3.02, .10, .16, 1.978, 1.997]] },
    leo2a5: { stations: [[2.90, -.70, .72, 2.01, 2.140], [3.23, -.19, .29, 2.104, 2.126]] },
  });

export type LeopardXWedgeId = keyof typeof LEOPARD_X_WEDGES;

/**
 * The fit: a wedge's root is its turret's drawn cheek front at the mouth, the left cheek's outer half and the right
 * cheek's, joined across the gun throat, so the root covers every cheek front face and meets their outer corners exactly
 * (hull frame, at the cheeks' mouth z). Between the cheeks (x0 to x1) it steps down to the sight floor's front top: it
 * covers that floor's front face and leaves the sight's open approach open, as the real wedges step down before the
 * gunner's sight (a root bridging at cheek height lidded the approach, up to 15 cm over the 2A5's floor, and the 2A7V's
 * roof net laid itself across it). The 2A7V's forward cheek keeps its own inner top corner.
 */
export function leopardXWedgeRoot(id: LeopardXWedgeId): { readonly z: number; readonly outline: Ring } {
  const cheeks: LeopardXCheekFront = LEOPARD_X_CHEEKS[id];
  const { left, right, floor } = leopardXCheekStations(cheeks);
  const l = leopardXShellRing(left.at(-1)!), sill = floor.at(-1)![4];
  const notch = (rightTop: number): Ring => [[cheeks.x1, rightTop], [cheeks.x1, sill], [cheeks.x0, sill], [cheeks.x0, l[5][1]]];
  if (!cheeks.sourceA7Cheek) {
    const r = leopardXShellRing(right.at(-1)!);
    return { z: cheeks.mouth, outline: [l[0], r[1], r[2], r[3], r[4], ...notch(r[4][1]), l[5], l[6], l[7]] };
  }
  const a = leopardA7ForwardCheekRing(LEOPARD_A7_FORWARD_CHEEK.at(-1)!);
  return { z: cheeks.mouth, outline: [l[0], a[1], a[2], a[3], a[4], a[5], ...notch(a[5][1]).slice(1), l[5], l[6], l[7]] };
}

/** The part of a ring (CCW) between x = lo and x = hi, by two half-plane clips; repeated and collinear points dropped (a
 *  corner on a band edge, as the sight step's top corners are, otherwise leaves a spur up that edge and back). */
function clipBand(ring: Ring, lo: number, hi: number): Ring {
  const clip = (points: Ring, keep: (x: number) => boolean, at: number): Ring => {
    const out: Ring = [];
    for (let i = 0; i < points.length; i++) {
      const p = points[i], q = points[(i + 1) % points.length];
      if (keep(p[0])) out.push(p);
      if (keep(p[0]) !== keep(q[0])) out.push([at, p[1] + (q[1] - p[1]) * (at - p[0]) / (q[0] - p[0])]);
    }
    return out;
  };
  const band = clip(clip(ring, (x) => x >= lo - 1e-9, lo), (x) => x <= hi + 1e-9, hi);
  for (let i = 0; band.length > 3 && i < band.length;) {
    const p = band[(i + band.length - 1) % band.length], q = band[i], s = band[(i + 1) % band.length];
    if (Math.abs((q[0] - p[0]) * (s[1] - q[1]) - (q[1] - p[1]) * (s[0] - q[0])) < 1e-12) { band.splice(i, 1); i = 0; } else i++;
  }
  return band;
}

/** A ring turned to start at its lowest point (the leftmost of a flat bottom), so equal-shaped bands correspond. */
function fromLowest(ring: Ring): Ring {
  let k = 0;
  for (let i = 1; i < ring.length; i++) {
    const [x, y] = ring[i], [kx, ky] = ring[k];
    if (y < ky - 1e-9 || (Math.abs(y - ky) <= 1e-9 && x < kx)) k = i;
  }
  return [...ring.slice(k), ...ring.slice(0, k)];
}

/** How far inside a station's bevels its band splits stay, so every station band keeps the root band's corners. */
const SPLIT_INSET_M = 0.002;

/**
 * The drawn wedge as convex lofts (hull frame): the root, then each forward station's octagon. The root's sight step
 * (x0 to x1) is held by no convex section, so the wedge is drawn in three bands split at x0 and x1 (six, four and six
 * corners at the root). Each forward station splits at the same fractions of its span, held on its flat top and bottom
 * runs so its bands have the same corners in the same order (sectionSolid's correspondence); neighbouring bands share
 * their split faces.
 */
export function leopardXWedgePieces(id: LeopardXWedgeId): { readonly z: number; readonly ring: Ring }[][] {
  const root = leopardXWedgeRoot(id), stations = LEOPARD_X_WEDGES[id].stations, { x0, x1 } = LEOPARD_X_CHEEKS[id];
  const xs = root.outline.map((p) => p[0]), minX = Math.min(...xs), maxX = Math.max(...xs);
  const fractions = [(x0 - minX) / (maxX - minX), (x1 - minX) / (maxX - minX)];
  const bands = (ring: Ring, s0: number, s1: number): Ring[] =>
    [clipBand(ring, -Infinity, s0), clipBand(ring, s0, s1), clipBand(ring, s1, Infinity)].map(fromLowest);
  const stationBands = (station: WedgeStation): Ring[] => {
    const ring = leopardXShellRing(station), lo = ring[0][0] + SPLIT_INSET_M, hi = ring[1][0] - SPLIT_INSET_M;
    const [s0, s1] = fractions.map((f) => station[1] + (station[2] - station[1]) * f);
    const a = Math.min(Math.max(s0, lo), hi - SPLIT_INSET_M);
    return bands(ring, a, Math.min(Math.max(s1, a + SPLIT_INSET_M), hi));
  };
  const sections = [{ z: root.z, bands: bands(root.outline, x0, x1) },
    ...stations.map((station) => ({ z: station[0], bands: stationBands(station) }))];
  return [0, 1, 2].map((band) => sections.map(({ z, bands: rings }) => ({ z, ring: rings[band] })));
}

/** One section's outer edges [x, y low, y high] per side and its centre line [y low, y high] at x 0. */
interface Course { readonly z: number; readonly L: readonly [number, number, number];
  readonly R: readonly [number, number, number]; readonly centre: readonly [number, number] }

function stationCourse([z, left, right, bottom, top]: WedgeStation): Course {
  return { z, L: [left, bottom, top], R: [right, bottom, top], centre: [bottom, top] };
}

function rootCourse({ z, outline }: { readonly z: number; readonly outline: Ring }): Course {
  const edge = (x: number): [number, number, number] => {
    const ys = outline.filter((p) => p[0] === x).map((p) => p[1]);
    return [x, Math.min(...ys), Math.max(...ys)];
  };
  const xs = outline.map((p) => p[0]);
  // the outline's crossings of the centre line
  const ys: number[] = [];
  for (let i = 0; i < outline.length; i++) {
    const [ax, ay] = outline[i], [bx, by] = outline[(i + 1) % outline.length];
    if ((ax - 0) * (bx - 0) <= 0 && ax !== bx) ys.push(ay + (by - ay) * (0 - ax) / (bx - ax));
  }
  return { z, L: edge(Math.min(...xs)), R: edge(Math.max(...xs)), centre: [Math.min(...ys), Math.max(...ys)] };
}

/** How far the upper plate runs back from the root to the roof line, as the 2A5's chevron upper plates do. */
const UPPER_RUN_M = 0.6;

/**
 * The spaced turret_wedge_L/R plates on a drawn wedge, in the turret frame: per side and per course, the outer face and
 * the top and bottom faces to the centre line; and the chevron's upper plate from the root's top edge back and up to the
 * roof line across the cheek width (the 2A5's chevrons cover the upper front the same way). A frontal ray that meets
 * the drawn wedge meets one of these first.
 */
export function leopardXWedgePlates(
  id: LeopardXWedgeId,
  turretPivot: Vec3Tuple,
  ratings: Pick<ArmorPlate, 'physicalMm' | 'keMm' | 'ceMm'>,
  frame: { readonly roofY: number; readonly cheekHalfWidth: number },
): ArmorPlate[] {
  const courses = [rootCourse(leopardXWedgeRoot(id)), ...LEOPARD_X_WEDGES[id].stations.map(stationCourse)];
  const local = ([x, y, z]: Vec3Tuple): [number, number, number] => [x - turretPivot[0], y - turretPivot[1], z - turretPivot[2]];
  const plates: ArmorPlate[] = [];
  const plate = (side: 'L' | 'R', verts: Vec3Tuple[]): void => {
    plates.push({ name: `turret_wedge_${side}`, verts: verts.map(local), physicalMm: ratings.physicalMm,
      keMm: ratings.keMm, ceMm: ratings.ceMm, kind: 'spaced', era: null, moduleLink: null, gunFollow: false });
  };
  for (const side of ['L', 'R'] as const) {
    for (let i = 0; i < courses.length - 1; i++) {
      const a = courses[i], b = courses[i + 1], [ax, ay0, ay1] = a[side], [bx, by0, by1] = b[side];
      plate(side, [[ax, ay0, a.z], [bx, by0, b.z], [bx, by1, b.z], [ax, ay1, a.z]]);
      plate(side, [[ax, ay1, a.z], [bx, by1, b.z], [0, b.centre[1], b.z], [0, a.centre[1], a.z]]);
      plate(side, [[ax, ay0, a.z], [0, a.centre[0], a.z], [0, b.centre[0], b.z], [bx, by0, b.z]]);
    }
    const root = courses[0], [, , top] = root[side];
    const outer = (side === 'L' ? -1 : 1) * frame.cheekHalfWidth + turretPivot[0];
    const roofY = frame.roofY + turretPivot[1], back = root.z - UPPER_RUN_M;
    plate(side, [[outer, top, root.z], [0, root.centre[1], root.z], [0, roofY, back], [outer, roofY, back]]);
  }
  return plates;
}

// ------------------------------------------------------------------------------------------------- the source 2A6 --
// The source-measured 2A6's leading cheeks (profiles/leopardA6X.ts lofts them from these): each falls outward as well as
// forward and sweeps in from its shoulder at z 2.413 to a tip short of the gun throat, so its wedge is the cheek's
// forward part, not a separate solid. leo2a6 and leo2a6_ua draw it; their plates fit on it here.

export interface LeopardA6Cheek {
  readonly side: 1 | -1;
  /** |x| of its inner edge: neither half crosses the real gun throat */
  readonly inner: number;
  readonly broad: number;
  readonly shoulder: number;
  /** the station where the broad face starts turning in */
  readonly turn: number;
}

export const LEOPARD_A6_CHEEKS: readonly LeopardA6Cheek[] = Object.freeze([
  { side: 1, inner: .259, broad: 1.393745, shoulder: 1.176925, turn: 1.904985 },
  { side: -1, inner: .196995, broad: 1.491045, shoulder: 1.274225, turn: 1.833575 },
]);

/** THREE.MathUtils.lerp, bit for bit (the cheeks are drawn with it). */
const lerp = (x: number, y: number, t: number): number => (1 - t) * x + t * y;

/** The cheek's lofted stations, hull-frame z. */
export function leopardA6CheekStations(c: LeopardA6Cheek): number[] {
  return [1.095, 1.5634, c.turn, 2.24, 2.413, 2.616, 3.1427];
}

/** |x| of the cheek's outer face at z: broad, easing in to the shoulder by 2.413, then swept in to the tip. */
export function leopardA6CheekOuter(c: LeopardA6Cheek, z: number): number {
  let outer = c.broad;
  if (z > 1.5634 && z <= c.turn) outer = lerp(c.broad, c.broad - .018, (z - 1.5634) / (c.turn - 1.5634));
  if (z > c.turn && z <= 2.413) outer = lerp(c.broad - .018, c.shoulder, (z - c.turn) / (2.413 - c.turn));
  if (z > 2.413) outer = lerp(c.shoulder, c.inner + .002, (z - 2.413) / (3.1452 - 2.413));
  return outer;
}

/** The cheek's floor at z, rising forward of the ring. */
export function leopardA6CheekFloor(z: number): number {
  return 1.69774 + Math.max(0, z - 1.905) * .229;
}

/** The cheek's roof at hull-frame (x, z): the lowest of its three measured planes. */
export function leopardA6CheekRoof(side: number, x: number, z: number): number {
  if (side > 0) return Math.min(
    (2.41496517 - .02096949 * x - .02873983 * z) / .99936695,
    (3.11507045 - .26781475 * x - .40417141 * z) / .87459747,
    (2.23276603 - .86978401 * x - .03448941 * z) / .49222582);
  return Math.min(
    (2.43833975 + .02484870 * x - .03993549 * z) / .99889324,
    (3.12201470 + .27490637 * x - .41942070 * z) / .86516632,
    (2.31739595 + .86978401 * x - .03448941 * z) / .49222582);
}

/**
 * The spaced turret_wedge_L/R plates on the 2A6's swept cheeks, in the turret frame: per side and per course from the
 * shoulder to the tip, the outer face, the top and the floor to its inner edge; and an upper plate on the cheek's top
 * from the shoulder back over the cheek's width, as the leopardX wedges and the 2A5's chevrons have.
 */
export function leopardA6WedgePlates(turretPivot: Vec3Tuple, ratings: Pick<ArmorPlate, 'physicalMm' | 'keMm' | 'ceMm'>): ArmorPlate[] {
  const local = ([x, y, z]: Vec3Tuple): [number, number, number] => [x - turretPivot[0], y - turretPivot[1], z - turretPivot[2]];
  const plates: ArmorPlate[] = [];
  for (const c of LEOPARD_A6_CHEEKS) {
    const name = `turret_wedge_${c.side < 0 ? 'L' : 'R'}`;
    const plate = (verts: Vec3Tuple[]): void => {
      plates.push({ name, verts: verts.map(local), physicalMm: ratings.physicalMm, keMm: ratings.keMm, ceMm: ratings.ceMm,
        kind: 'spaced', era: null, moduleLink: null, gunFollow: false });
    };
    const edge = (x: number, z: number): { lo: Vec3Tuple; hi: Vec3Tuple } => {
      const floor = leopardA6CheekFloor(z), sx = c.side * x;
      return { lo: [sx, floor, z], hi: [sx, Math.max(floor + .001, leopardA6CheekRoof(c.side, sx, z)), z] };
    };
    const courses = [2.413, 2.616, 3.1427];
    for (let i = 0; i < courses.length - 1; i++) {
      const za = courses[i], zb = courses[i + 1];
      const oa = edge(leopardA6CheekOuter(c, za), za), ob = edge(leopardA6CheekOuter(c, zb), zb);
      const ia = edge(c.inner, za), ib = edge(c.inner, zb);
      plate([oa.lo, ob.lo, ob.hi, oa.hi]);
      plate([oa.hi, ob.hi, ib.hi, ia.hi]);
      plate([oa.lo, ia.lo, ib.lo, ob.lo]);
    }
    const front = 2.413, back = front - UPPER_RUN_M;
    const of = edge(leopardA6CheekOuter(c, front), front), inf = edge(c.inner, front);
    const ob = edge(leopardA6CheekOuter(c, back), back), ib = edge(c.inner, back);
    plate([of.hi, inf.hi, ib.hi, ob.hi]);
  }
  return plates;
}
