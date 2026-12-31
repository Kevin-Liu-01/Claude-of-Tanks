// The working parts of the fleet's machine-gun roof stations (roof-guns-292; Kevin, 2026-12-29: "a lot more realistic like
// our other realistic detailed machine gun emplacements", then "do the rest"): bolted slew bearings, armoured pedestals,
// cut yoke arms on bored trunnions, cradles, issue ammunition cans and drums, and cased housings with their covers and
// bolts. The parts are drawn round the bore as remoteCannonStation.ts's are, through the same sink; each station keeps its
// own gun, seat, pivot, muzzle and outline.
import type * as THREE from 'three';
import { KIT } from './kit.ts';
import { sweptTube } from '../accessoryPrimitives.ts';
import { bevelled, boltHead, cutPlate, faceBolts, facePlate, turned, turnedX, turnedY, type Facing, type RZ, type XY, type XYZ } from './stationHardware.ts';
import { sectionSolid } from './sectionSolid.ts';
import { feedChute, type StationSink, type StationSlot } from './remoteCannonStation.ts';

const { box, xform } = KIT;
type Side = 1 | -1;

export function bolts(add: StationSink, slot: StationSlot, at: readonly XYZ[], facing: Facing, r = .007, h = .006): void {
  for (const [x, y, z] of at) add(slot, boltHead(facing, r, h), x, y, z);
}
export const ringPoints = (n: number, r: number, phase = 0): XY[] =>
  Array.from({ length: n }, (_, i): XY => { const a = phase + i / n * Math.PI * 2; return [r * Math.cos(a), r * Math.sin(a)]; });
/** A plate through `points` with its corner bolts, away from `from`. */
export function boltedPlate(add: StationSink, points: readonly XYZ[], t: number, c: number, from: XYZ, inset = .018, r = .006, span = Infinity,
  slot: StationSlot = 'paint'): void {
  add(slot, facePlate(points, t, c, from));
  for (const head of faceBolts(points, inset, r, r * .9, from, span)) add('steel', head);
}

export interface CaseShape {
  readonly x: number; readonly y: number; readonly z: number;
  readonly w: number; readonly h: number; readonly d: number;
}
/** An armoured case: a bevelled body with a raised, bolted cover on each named face and a joint strip round its lid. */
export function armouredCase(add: StationSink, slot: StationSlot, { x, y, z, w, h, d }: CaseShape, covers: readonly (Facing)[], bevel = .012, lid = true): void {
  add(slot, bevelled(w, h, d, bevel, bevel * .8), x, y, z);
  if (lid) add(slot, box(w + .006, .010, d + .006), x, y + h * .5 - bevel - .012, z);
  for (const face of covers) {
    const s = face.endsWith('+') ? 1 : -1;
    if (face[0] === 'x') {
      const H = h * .56, D = d * .70, px = x + s * w / 2, py = y - h * .06;
      add(slot, bevelled(.014, H, D, .004, .004), px, py, z);
      bolts(add, 'steel', ([[-1, -1], [1, -1], [-1, 1], [1, 1]] as const).map(([a, b]): XYZ => [px + s * .006, py + a * (H / 2 - .014), z + b * (D / 2 - .014)]), face, .0055, .005);
    } else if (face[0] === 'y') {
      const W = w * .70, D = d * .70, py = y + h / 2;
      add(slot, bevelled(W, .014, D, .004, .004), x, py, z);
      bolts(add, 'steel', ([[-1, -1], [1, -1], [-1, 1], [1, 1]] as const).map(([a, b]): XYZ => [x + a * (W / 2 - .014), py + .006, z + b * (D / 2 - .014)]), 'y+', .0055, .005);
    } else {
      const W = w * .70, H = h * .56, pz = z + s * d / 2, py = y - h * .06;
      add(slot, bevelled(W, H, .014, .004, .004), x, py, pz);
      bolts(add, 'steel', ([[-1, -1], [1, -1], [-1, 1], [1, 1]] as const).map(([a, b]): XYZ => [x + a * (W / 2 - .014), py + b * (H / 2 - .014), pz + s * .006]), face, .0055, .005);
    }
  }
}

// ---- the seat -------------------------------------------------------------------------------------------------------

/** A slew bearing: a bolted roof flange, the dark race gap and the turning ring over it. `foot` is the roof's height,
 *  `top` the turning ring's, `r` the flange's radius. */
export function slewBearing(add: StationSink, q: boolean, x: number, z: number, foot: number, top: number, r: number, n = q ? 24 : 14): void {
  const h = top - foot, f = foot + h * .30, gap = foot + h * .56;
  add('paint', turnedY([[0, foot - .010], [r, foot - .010], [r, f - .005], [r - .006, f], [r * .86, f], [r * .84, gap - .008], [0, gap - .008]], n), x, 0, z);
  add('steel', turnedY([[0, gap - .010], [r * .80, gap - .010], [r * .80, gap + .010], [0, gap + .010]], n), x, 0, z);
  add('paint', turnedY([[0, gap + .008], [r * .85, gap + .008], [r * .85, top - .006], [r * .85 - .006, top], [0, top]], n), x, 0, z);
  bolts(add, 'steel', ringPoints(q ? 10 : 6, r * .93, .3).map(([a, b]): XYZ => [x + a, f, z + b]), 'y+', Math.min(.009, r * .04), .008);
}

/** An eight-sided armoured pedestal tapering from [half width, half depth] `low` at y0 to `high` at y1, with a foot
 *  flange, a bolted access cover on its front, a cable gland behind and a conduit up its back. */
export function armouredPedestal(add: StationSink, q: boolean, x: number, z: number, y0: number, y1: number, low: XY, high: XY): void {
  const h = y1 - y0;
  const ring = ([w, d]: XY, k: number): XY[] => [[-w + k, -d], [w - k, -d], [w, -d + k], [w, d - k], [w - k, d], [-w + k, d], [-w, d - k], [-w, -d + k]];
  const at = (u: number): XY => [low[0] + (high[0] - low[0]) * u, low[1] + (high[1] - low[1]) * u];
  // the loft runs along its own z: stood up, its -y is the station's +z
  add('paint', xform(sectionSolid([{ z: 0, ring: ring([low[0] + .012, low[1] + .012], .040) }, { z: .016, ring: ring([low[0] + .012, low[1] + .012], .040) },
    { z: .022, ring: ring(at(.04), .036) }, { z: h, ring: ring(high, Math.min(.024, high[1] * .5)) }]), x, y0, z, -Math.PI / 2));
  if (h < .09) return;
  const face = (u: number, s: Side): number => at(u)[1] * s, w = Math.min(low[0], high[0]) * .62;
  const cover: XYZ[] = [[x - w, y0 + h * .24, z + face(.24, 1) + .006], [x + w, y0 + h * .24, z + face(.24, 1) + .006],
    [x + w, y0 + h * .82, z + face(.82, 1) + .006], [x - w, y0 + h * .82, z + face(.82, 1) + .006]];
  boltedPlate(add, cover, .012, .003, [x, y0 + h / 2, z], .012, .005);
  const back = z + face(.35, -1);
  add('steel', turned([[0, -.020], [.012, -.020], [.012, -.008], [.018, -.008], [.018, .010], [0, .010]], q ? 8 : 6), x + w * .5, y0 + h * .35, back);
  add('steel', sweptTube([[x + w * .5, y0 + h * .35, back - .016], [x + w * .5, y0 + h * .45, back - .030], [x + w * .5, y1 - .010, z + face(.9, -1) - .012], [x + w * .5, y1 + .012, z + face(1, -1) + .010]], .007, 5, q ? 7 : 5));
}

// ---- the yoke -------------------------------------------------------------------------------------------------------

export interface YokeArmShape {
  /** the arms' centre line and thickness across the bore */
  readonly arm: number; readonly t: number;
  /** the beam's underside and top, bore frame */
  readonly foot: number; readonly beamTop: number;
  /** half the arm's depth at its foot and head, and the head's height */
  readonly low: number; readonly high: number; readonly top: number;
  /** the side that carries the elevation drive (0: none) */
  readonly drive: Side | 0;
  readonly z?: number; readonly y?: number; readonly beamDepth?: number;
}
/** A yoke's bevelled cross-beam and two cut arms with their doublers, foot bolts and elevation drive. The arms end at
 *  `top`; the bearings on them are the station's own. */
export function cutYoke(add: StationSink, q: boolean, { arm, t, foot, beamTop, low, high, top, drive, z = 0, y = 0, beamDepth = low * 2 - .004 }: YokeArmShape): void {
  const beam = beamTop - foot;
  add('paint', bevelled((arm + t / 2) * 2 - .004, beam, beamDepth, Math.min(.012, beam * .2), .006), 0, y + foot + beam / 2, z);
  const outline: XY[] = [[-low, foot + .004], [low, foot + .004], [low, beamTop + .012], [high, top - .040], [high, top], [-high, top], [-high, top - .040], [-low, beamTop + .012]];
  for (const s of [-1, 1] as const) {
    const facing = s > 0 ? 'x+' as const : 'x-' as const, face = s * (arm + t / 2);
    add('paint', cutPlate(outline.map(([a, b]): XY => [z + a, y + b]), t, .005), s * arm, 0, 0);
    // the doubler the foot bolts go through, and a rib up the arm's outer face
    add('paint', bevelled(.010, beam + .018, low * 1.7, .003, .003), face + s * .003, y + foot + beam / 2 + .010, z);
    bolts(add, 'steel', [-low * .60, 0, low * .60].map((a): XYZ => [face + s * .008, y + foot + beam / 2 + .010, z + a]), facing, .0075, .007);
  }
  bolts(add, 'steel', ([[-1, -1], [1, -1], [-1, 1], [1, 1]] as const)
    .map(([a, b]): XYZ => [a * arm * .52, y + beamTop, z + b * beamDepth * .30]), 'y+', .008, .007);
  if (!drive) return;
  // the elevation drive on one arm: a gearcase, its motor and the cable back to the pedestal
  const dx = drive * (arm + t / 2 + .012), dy = y + (beamTop + top) / 2 - .012;
  add('steel', bevelled(.030, .070, high * 1.5, .006, .006), dx, dy, z);
  add('steel', turned([[0, -.060], [.019, -.060], [.019, .040], [.014, .050], [0, .050]], q ? 10 : 7), dx + drive * .002, dy - .042, z - .030);
  bolts(add, 'steel', ([[-1, -1], [1, 1]] as const).map(([a, b]): XYZ => [dx + drive * .014, dy + a * .024, z + b * high * .5]), drive > 0 ? 'x+' : 'x-', .0045, .004);
  add('steel', sweptTube([[dx, dy - .044, z - .084], [dx - drive * .010, dy - .064, z - .100], [dx - drive * .050, y + beamTop + .006, z - low * .72], [dx - drive * .100, y + beamTop - .004, z - low * .5]], .0065, 5, q ? 8 : 5));
}

/** A bored, capped trunnion housing on one side: the pin's bore `bore`, outer radius `outer`, from |x| `from` to `to`,
 *  with its flange. The pin turns in it without touching. */
export function boredBearing(add: StationSink, s: Side, bore: number, outer: number, from: number, to: number, n: number, y = 0, z = 0): void {
  const ring = turnedX([[bore, from], [outer, from], [outer, to - .006], [outer - .006, to], [0, to], [0, to - .003], [bore, to - .003], [bore, from]], n);
  add('steel', s > 0 ? ring : xform(ring, 0, 0, 0, 0, Math.PI), 0, y, z);
}

// ---- the cradle -----------------------------------------------------------------------------------------------------

/** An open cradle's two cut side rails over a ribbed tray: half width `half` (outer faces), from `back` to `front`; `head`
 *  is how far the rails' bolt heads stand proud. */
export function railCradle(add: StationSink, half: number, floor: number, top: number, back: number, front: number, slot: StationSlot = 'paint', head = .005): void {
  const d = front - back, mid = (front + back) / 2, rail: XY[] = [[back, floor], [front - .03, floor], [front, floor + .022], [front, top - .024],
    [front - .034, top], [mid + .055, top], [mid + .020, top - .034], [back + .070, top - .034], [back + .045, top - .006], [back, top - .006]];
  for (const s of [-1, 1] as const) {
    add(slot, cutPlate(rail, .012, .003), s * (half - .006), 0, 0);
    bolts(add, 'steel', [back + .030, mid - .04, front - .040].map((z): XYZ => [s * half, floor + .018, z]), s > 0 ? 'x+' : 'x-', .006, head);
  }
  add(slot, bevelled(half * 2 - .006, .012, d - .016, .003, .003), 0, floor + .006, mid);
  for (const u of [.2, .5, .8]) add(slot, box(half * 2 - .030, .008, .018), 0, floor - .002, back + d * u);
}

/** A bracket carrying a side box off the cradle: two bevelled arms and the plate the box is bolted to. */
export function sideBracket(add: StationSink, from: number, to: number, y: number, zs: readonly number[], plateH = .11): void {
  const s = Math.sign(to - from) as Side, z0 = Math.min(...zs), z1 = Math.max(...zs);
  for (const z of zs) add('paint', bevelled(Math.abs(to - from) + .008, .026, .034, .006, .004), (from + to) / 2, y, z);
  add('paint', bevelled(.010, plateH, z1 - z0 + .070, .003, .004), to - s * .003, y + plateH * .22, (z0 + z1) / 2);
}

// ---- ammunition -----------------------------------------------------------------------------------------------------

/** An ammunition drum on the trunnion's line: a pressed barrel with rolled bands, a bolted end cap with its winding key,
 *  a carrying handle and a retaining strap. `inner`/`outer` are its faces along `side`. */
export function ammunitionDrum(add: StationSink, q: boolean, side: Side, inner: number, outer: number, r: number, y: number, z: number): void {
  const n = q ? 22 : 12, w = outer - inner, at = (g: THREE.BufferGeometry): THREE.BufferGeometry => side > 0 ? g : xform(g, 0, 0, 0, 0, Math.PI);
  const band = (u: number): RZ[] => [[r - .004, inner + w * u - .009], [r, inner + w * u - .005], [r, inner + w * u + .005], [r - .004, inner + w * u + .009]];
  add('drab', at(turnedX([[0, inner], [r - .012, inner], [r - .004, inner + .008], ...band(.22), ...band(.5), ...band(.78),
    [r - .004, outer - .008], [r - .012, outer], [0, outer]], n)), 0, y, z);
  add('steel', at(turnedX([[0, outer - .004], [r * .70, outer - .004], [r * .70, outer + .003], [r * .62, outer + .008], [0, outer + .008]], n)), 0, y, z);
  const facing = side > 0 ? 'x+' as const : 'x-' as const;
  bolts(add, 'steel', ringPoints(q ? 6 : 4, r * .54, .3).map(([a, b]): XYZ => [side * (outer + .008), y + b, z + a]), facing, .006, .004);
  add('steel', box(.010, .014, r * .52), side * (outer + .011), y, z, .5);
  const mid = side * (inner + w * .36);
  add('steel', sweptTube([[mid, y + r - .008, z - .045], [mid, y + r + .020, z - .038], [mid, y + r + .024, z], [mid, y + r + .020, z + .038], [mid, y + r - .008, z + .045]], .006, 5, q ? 8 : 5));
}

/** Slotted louvres in a flat face looking along +y, `n` of them from z0 to z1. */
export function louvres(add: StationSink, x: number, y: number, z0: number, z1: number, w: number, n: number): void {
  for (let i = 0; i < n; i++) add('steel', box(w, .008, .016), x, y, z0 + (z1 - z0) * i / Math.max(1, n - 1), .55);
}
/** A lifting eye standing on a roof plate. */
export function liftingEye(add: StationSink, q: boolean, x: number, y: number, z: number, r = .016): void {
  add('steel', sweptTube([[x - r, y - .004, z], [x - r * .8, y + r * 1.5, z], [x + r * .8, y + r * 1.5, z], [x + r, y - .004, z]], .005, 4, q ? 6 : 4));
}

// ---- the older fleets' stations (round 2: "Yes, do the rest", 2026-12-30) ----------------------------------------------

export interface HousingSection { readonly z: number; readonly half: number; readonly roof: number; readonly top: number }
/** A low armoured slewing housing lofted along the station from the same foot: `half` wide at the foot, `roof` at the top,
 *  the roof's edges broken by `c`. */
export function slewHousing(add: StationSink, foot: number, sections: readonly HousingSection[], c = .012, x = 0): void {
  add('paint', sectionSolid(sections.map(({ z, half, roof, top }) => {
    const k = Math.min(c, (top - foot) * .4), low = foot + Math.min(.014, (top - foot) * .4);
    return { z, ring: [[-half, foot], [half, foot], [half, low], [roof, top - k], [roof - k, top], [-roof + k, top], [-roof, top - k], [-half, low]] as XY[] };
  })), x, 0, 0);
}

export interface TrunnionArms {
  /** the arms' centre lines and thickness, and which sides stand (default both) */
  readonly arm: number; readonly t: number; readonly sides?: readonly Side[];
  /** the deck they are bolted to, their depth on it, and the boss round the bore */
  readonly foot: number; readonly low: readonly [back: number, front: number]; readonly boss: number;
  /** the cradle's outer half width the shafts run into, and the arm that carries the elevation drive (0: none) */
  readonly cradle: number; readonly drive: Side | 0;
  /** the trunnion's own height and station off the bore's datum */
  readonly y?: number; readonly z?: number;
}
/** Cut trunnion arms standing on a deck: each a bevelled plate rising to a round boss, its foot doubler and bolts, the
 *  bearing cap with its bolt circle, the shaft into the cradle, and on one of them the elevation drive with its cable. */
export function trunnionArms(add: StationSink, q: boolean, { arm, t, sides = [-1, 1], foot, low: [z0, z1], boss, cradle, drive, y = 0, z = 0 }: TrunnionArms): void {
  const arc = q ? 8 : 5, n = q ? 14 : 9, step = foot + Math.min(.030, (y - foot) * .25);
  const outline: XY[] = [[z0, foot - .004], [z1, foot - .004], [z1, step], [z + boss * .96, y - boss * .30]];
  for (let i = 0; i <= arc; i++) { const a = -.10 + (Math.PI + .20) * i / arc; outline.push([z + boss * Math.cos(a), y + boss * Math.sin(a)]); }
  outline.push([z - boss * .96, y - boss * .30], [z0, step]);
  for (const s of sides) {
    const facing = s > 0 ? 'x+' as const : 'x-' as const, face = arm + t / 2;
    add('paint', cutPlate(outline, t, Math.min(.005, t * .25)), s * arm, 0, 0);
    // the foot flange, bolted down outside the arm, and the rib up its outer face
    const mid = (z0 + z1) / 2, d = z1 - z0;
    add('paint', bevelled(.034, .012, d - .010, .003, .003), s * (face + .012), foot + .005, mid);
    bolts(add, 'steel', [-.36, 0, .36].map((u): XYZ => [s * (face + .015), foot + .010, mid + d * u]), 'y+', .007, .007);
    if (y - foot > .16) add('paint', cutPlate([[z - .010, foot + .010], [z + .010, foot + .010], [z + .007, y - boss * .8], [z - .007, y - boss * .8]], .016), s * (face + .006), 0, 0);
    const put = (g: THREE.BufferGeometry): THREE.BufferGeometry => s > 0 ? g : xform(g, 0, 0, 0, 0, Math.PI);
    const R = boss * .80;
    add('steel', put(turnedX([[R, face - .003], [R, face + .009], [R * .70, face + .013], [R * .66, face + .007], [0, face + .007]], n)), 0, y, z);
    bolts(add, 'steel', ringPoints(q ? 5 : 4, R * .84, .4).map(([a, b]): XYZ => [s * (face + .010), y + b, z + a]), facing, .005, .004);
    const pin = boss * .56;
    add('steel', put(turnedX([[0, cradle - .006], [pin, cradle - .006], [pin, arm - t / 2 - .006], [pin * 1.35, arm - t / 2 - .006], [pin * 1.35, arm]], n)), 0, y, z);
  }
  if (!drive) return;
  const dx = drive * (arm + t / 2 + .016), dy = Math.max(foot + .055, y - boss - .040);
  add('steel', bevelled(.034, .060, .070, .006, .006), dx, dy, z + .004);
  add('steel', turned([[0, -.055], [.019, -.055], [.019, .040], [.014, .048], [0, .048]], q ? 10 : 7), dx + drive * .002, dy - .020, z - .060);
  add('steel', sweptTube([[dx, dy - .022, z - .112], [dx - drive * .004, dy - .034, z - .126], [dx - drive * .024, foot + .014, z - .110], [dx - drive * .060, foot + .004, z - .080]], .0065, 5, q ? 8 : 5));
}

/** A window's raised bezel on a face looking forward. */
export function windowFrame(add: StationSink, x: number, y: number, z: number, w: number, h: number): void {
  const b = .012;
  for (const s of [-1, 1]) {
    add('steel', bevelled(w + b * 2, b, .020, .003, .003), x, y + s * (h + b) / 2, z + .004);
    add('steel', bevelled(b, h + .004, .020, .003, .003), x + s * (w + b) / 2, y, z + .004);
  }
}
/** A framed window in an armoured face looking forward: a raised bezel, the glass set back in it and a wiper. */
export function sightWindow(add: StationSink, x: number, y: number, z: number, w: number, h: number): void {
  windowFrame(add, x, y, z, w, h);
  add('glass', box(w + .004, h + .004, .008), x, y, z + .003);
  add('steel', box(.005, h * .80, .004), x - w * .18, y - h * .06, z + .010, 0, 0, .30);
}
/** Optic eyes in a flat face looking forward: a machined bezel and its domed glass each. */
export function opticEyes(add: StationSink, q: boolean, z: number, eyes: readonly (readonly [x: number, y: number, r: number])[]): void {
  for (const [x, y, r] of eyes) {
    const n = Math.round((r > .02 ? 18 : 12) * (q ? 1 : .7));
    add('steel', turned([[r + .008, -.002], [r + .007, .014], [r, .014], [r, .002]], n), x, y, z);
    add('glass', turned([[r + .001, 0], [r * .7, .005], [0, .006]], n), x, y, z + .004);
  }
}

/** A service hatch on a side face: a raised plate on two hinges with a turn-latch. */
export function serviceHatch(add: StationSink, q: boolean, s: Side, x: number, y: number, z: number, h: number, d: number): void {
  add('paint', bevelled(.012, h, d, .004, .004), s * x, y, z);
  for (const u of [-.30, .30]) add('steel', turnedY([[0, -.013], [.0065, -.013], [.0065, .013], [0, .013]], q ? 8 : 6), s * (x + .008), y + h / 2, z + d * u);
  add('steel', turnedX([[0, -.005], [.012, -.005], [.012, .005], [0, .005]], q ? 10 : 6), s * (x + .008), y - h * .30, z);
  add('steel', box(.009, .008, .028), s * (x + .014), y - h * .30, z);
}
/** A hatch on a flat roof: its plate, two hinges at the back, a grab handle and the lock. */
export function roofHatch(add: StationSink, q: boolean, x: number, y: number, z: number, w: number, d: number): void {
  add('paint', bevelled(w, .016, d, .005, .005), x, y + .006, z);
  for (const s of [-1, 1]) add('steel', turnedX([[0, -.018], [.009, -.018], [.009, .018], [0, .018]], q ? 8 : 6), x + s * w * .32, y + .012, z - d / 2);
  add('steel', sweptTube([[x - w * .18, y + .012, z + d * .20], [x - w * .17, y + .034, z + d * .20], [x + w * .17, y + .034, z + d * .20], [x + w * .18, y + .012, z + d * .20]], .0055, 5, q ? 7 : 5));
  add('steel', turnedY([[0, 0], [.014, 0], [.014, .008], [0, .010]], q ? 10 : 6), x + w * .30, y + .013, z + d * .32);
}

/** The flexible chute from a side box's lid (its middle at |x| `box`, its top at `lid`) over the arm at height `over` into
 *  the receiver's feedway. */
export function sideChute(add: StationSink, q: boolean, side: Side, box: number, lid: number, over: number, arm: number, z: number, wide = .090, mouth: XY = [.045, .060]): void {
  const top = Math.max(lid + .045, over + .020), at = (u: number, v: number): XY => [side * u, v];
  feedChute(add, q, arm ? [at(box - .012, lid), at(box - .030, top - .006), at(arm + .012, top), at(arm - .045, top - .022), at(...mouth)]
    : [at(box, lid), at(box - .016, top), at((box + mouth[0]) / 2, top + .004), at(...mouth)], z, wide, .030);
}

/** A sealed searchlight looking forward: a ribbed drum, its bezel ring and clamps, a domed back and the cable gland. The
 *  glass is the vehicle's own lens. `front` is the bezel's face. */
export function searchlightDrum(add: StationSink, q: boolean, x: number, y: number, front: number, back: number, r: number): void {
  const d = front - back, rib = (u: number): RZ[] => [[r - .004, back + d * u - .006], [r + .003, back + d * u - .006], [r + .003, back + d * u + .006], [r - .004, back + d * u + .006]];
  add('steel', turned([[0, back - .018], [r * .45, back - .016], [r * .82, back], [r - .004, back + .020], ...rib(.28), ...rib(.42), ...rib(.56),
    [r - .004, front - .030], [r + .008, front - .028], [r + .008, front], [r - .010, front], [r - .010, front - .016]], q ? 22 : 13), x, y, 0);
  for (const a of [.6, 2.54, 4.71]) add('steel', box(.018, .014, .030), x + (r + .008) * Math.cos(a), y + (r + .008) * Math.sin(a), front - .018, 0, 0, a);
  add('steel', turned([[0, back - .036], [.010, back - .036], [.010, back - .006]], q ? 8 : 6), x, y - r * .30, 0);
}

/** A gunner's collimator sight: a turned tube with its hooded front lens, on the bracket off the receiver at `inner`. */
export function collimator(add: StationSink, q: boolean, x: number, y: number, z: number, inner: number): void {
  const n = q ? 14 : 9;
  add('steel', turned([[0, -.060], [.018, -.060], [.018, .010], [.028, .024], [.028, .070], [.024, .070], [.024, .062]], n), x, y, z);
  add('glass', turned([[.025, 0], [.016, .004], [0, .005]], n), x, y, z + .061);
  add('steel', bevelled(Math.abs(x - inner) + .020, .014, .060, .003, .003), (x + inner) / 2, y - .024, z);
}
