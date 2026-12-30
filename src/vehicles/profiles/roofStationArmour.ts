// Armour round a roof station's gun (roof-guns-292; Kevin, 2026-12-30: "Yes, do the rest"): cut cheek plates on their
// bolted feet, the open tub they make with a louvred back plate and a front lip, a raked shield with its embrasure, and the
// low body under them. They replace plain boxes on the same outlines, so what cleared the gun's swing still does. Drawn in
// the station's own frame through a StationSink, as remoteGunStation.ts's parts are.
import { bevelled, cutPlate, facePlate, turnedY, type XYZ } from './stationHardware.ts';
import { sweptTube } from '../accessoryPrimitives.ts';
import { bolts, ringPoints, serviceHatch, sightWindow, slewHousing, type HousingSection } from './remoteGunStation.ts';
import { placed } from './stationSlots.ts';
import type { StationSink } from './remoteCannonStation.ts';

type Side = 1 | -1;

export interface CheekShape {
  readonly foot: number; readonly top: number; readonly back: number; readonly front: number;
  /** the plate's thickness, and how far its front edge rakes back over its height */
  readonly t?: number; readonly rake?: number;
}
/** An armoured cheek beside a gun, its inner face at |x| `inner`: the cut plate, its bolted foot angle, two ribs and a
 *  doubler with its bolts on the outer face. Nothing stands inside the inner face. */
export function cheekPlate(add: StationSink, q: boolean, s: Side, inner: number, { foot, top, back, front, t = .018, rake = .045 }: CheekShape, hatch = false): void {
  const h = top - foot, d = front - back, x = inner + t / 2, out = inner + t, c = Math.min(.045, h * .3);
  add('paint', cutPlate([[back, foot - .003], [front, foot - .003], [front, foot + h * .42], [front - rake, top - .012], [front - rake - .012, top],
    [back + c, top], [back, top - c]], t, .004), s * x, 0, 0);
  add('paint', bevelled(.030, .012, d - .020, .003, .003), s * (out + .011), foot + .005, (back + front) / 2);
  bolts(add, 'steel', [-.38, 0, .38].map((u): XYZ => [s * (out + .014), foot + .010, (back + front) / 2 + d * u]), 'y+', .007, .007);
  if (h < .09) return;
  const facing = s > 0 ? 'x+' as const : 'x-' as const, z0 = back + d * .20, z1 = front - rake - d * .16;
  for (const z of [z0, z1]) add('paint', bevelled(.012, h * .72, .018, .003, .003), s * (out + .004), foot + h * .46, z);
  if (hatch) { serviceHatch(add, q, s, out + .004, foot + h * .50, (z0 + z1) / 2, h * .46, (z1 - z0) * .56); return; }
  const w = (z1 - z0) * .56, m = (z0 + z1) / 2, y = foot + h * .52;
  add('paint', bevelled(.010, h * .48, w, .003, .003), s * (out + .003), y, m);
  bolts(add, 'steel', ([[-1, -1], [1, -1], [-1, 1], [1, 1]] as const).map(([a, b]): XYZ => [s * (out + .008), y + b * h * .17, m + a * (w / 2 - .014)]), facing, .0055, .005);
}

export interface TubShape extends CheekShape {
  /** the gun's clear width: the cheeks' inner faces across the bore */
  readonly x0: number; readonly x1: number;
  /** the front lip's height (0: none) and whether a back plate closes it */
  readonly lip: number; readonly rear: boolean;
}
/** An open tub round a gun: a cheek each side, the louvred back plate and the lip under the barrel. */
export function gunTub(add: StationSink, q: boolean, tub: TubShape): void {
  const { x0, x1, foot, top, back, front, t = .018, lip, rear } = tub, mid = (x0 + x1) / 2, half = (x1 - x0) / 2, h = top - foot;
  const at = placed(add, mid, 0, 0);
  cheekPlate(at, q, -1, half, tub); cheekPlate(at, q, 1, half, tub, true);
  if (lip > 0) {
    at('paint', bevelled(half * 2 + t * 2, lip, .018, .004, .004), 0, foot + lip / 2, front - .010);
    bolts(at, 'steel', [-.6, 0, .6].map((u): XYZ => [half * u, foot + lip * .55, front - .001]), 'z+', .0065, .006);
  }
  if (!rear) return;
  at('paint', bevelled(half * 2 + t * 1.2, h - .020, t, .004, .004), 0, foot + h / 2 - .012, back - t / 2 + .004);
  bolts(at, 'steel', ([[-1, .16], [1, .16], [-1, .80], [1, .80]] as const).map(([a, u]): XYZ => [a * (half - .012), foot + h * u, back - t + .004]), 'z-', .007, .006);
  for (let i = 0; i < 3; i++) at('steel', bevelled(half * 1.1, .009, .012, .002, .002), 0, foot + h * (.34 + i * .14), back - t + .003);
  at('steel', sweptTube([[-half * .45, foot + h - .026, back - .006], [-half * .42, foot + h + .012, back - .006], [half * .42, foot + h + .012, back - .006], [half * .45, foot + h - .026, back - .006]], .006, 5, q ? 7 : 5));
}

export interface ShieldShape {
  readonly x: number; readonly w: number; readonly low: number; readonly top: number;
  /** the front face's station at mid height and its rake (z per metre of height, negative leaning back) */
  readonly z: number; readonly rake: number;
  /** the embrasure: half its width and its floor */
  readonly notch: readonly [half: number, floor: number];
  /** the body's front face the two stays run back to, and their height on it */
  readonly stay: readonly [y: number, z: number];
}
/** A raked gun shield with an embrasure for the barrel: one cut plate with broken corners, its lower doubler, bolts, the
 *  hem round the embrasure and two stays back to the station's body. */
export function gunShield(add: StationSink, q: boolean, { x, w, low, top, z, rake, notch: [n, floor], stay: [sy, sz] }: ShieldShape): void {
  const m = (low + top) / 2, a = w / 2, f = (u: number, y: number): XYZ => [x + u, y, z + (y - m) * rake];
  add('paint', facePlate([f(-a + .045, low), f(a - .045, low), f(a, low + .055), f(a, top - .045), f(a - .055, top), f(n + .010, top), f(n, top - .010), f(n, floor),
    f(-n, floor), f(-n, top - .010), f(-n - .010, top), f(-a + .055, top), f(-a, top - .045), f(-a, low + .055)], .020, .004, [x, m, z - 1]));
  const strip = (y: number, h: number, width: number, u = 0): void => { const [px, py, pz] = f(u, y); add('paint', bevelled(width, h, .012, .003, .003), px, py, pz + .003, Math.atan(rake)); };
  strip(low + .040, .034, w - .11); strip(floor - .013, .020, n * 2 + .050);
  for (const s of [-1, 1]) {
    bolts(add, 'steel', [f(s * (a - .024), low + .080), f(s * (a - .024), top - .066), f(s * (a - .072), top - .022), f(s * (n + .024), top - .026), f(s * (n + .016), floor - .013)], 'z+', .007, .007);
    bolts(add, 'steel', [f(s * a * .30, low + .040), f(s * a * .66, low + .040)].map(([px, py, pz]): XYZ => [px, py, pz + .008]), 'z+', .006, .006);
    // the stay: a cut bracket from the plate's back to the body
    const bx = s * a * .52, [, , pz] = f(0, sy + .05);
    add('paint', cutPlate([[sz - .012, sy - .030], [sz - .012, sy + .020], [pz - .014, sy + .070], [pz - .014, sy + .010]], .014, .002), x + bx, 0, 0);
  }
}

export interface StationBody {
  /** the roof, the body's foot and its top */
  readonly roof: number; readonly foot: number; readonly top: number;
  /** the race's centre and radius */
  readonly z: number; readonly r: number;
  readonly sections: readonly HousingSection[];
  /** the sight's window in the front face, and the side hatches' station, height and depth */
  readonly window: readonly [y: number, z: number, w: number, h: number];
  readonly hatch: readonly [x: number, z: number, d: number];
}
/** A low station's fixed foot, race and armoured body, with its framed window, side hatches, eyes and rear louvres. */
export function lowStationBody(add: StationSink, q: boolean, { roof, foot, top, z, r, sections, window: [wy, wz, ww, wh], hatch: [hx, hz, hd] }: StationBody): void {
  const n = q ? 24 : 14, h = foot - roof;
  add('paint', turnedY([[0, roof - .004], [r, roof - .004], [r, roof + h * .42], [r - .006, roof + h * .50], [r * .90, roof + h * .50], [r * .90, foot - .008], [r * .88, foot + .004], [0, foot + .004]], n), 0, 0, z);
  bolts(add, 'steel', ringPoints(q ? 12 : 7, r * .95, .2).map(([a, b]): XYZ => [a, roof + h * .50, z + b]), 'y+', .008, .007);
  slewHousing(add, foot, sections, .014);
  sightWindow(add, 0, wy, wz, ww, wh);
  add('paint', bevelled(ww + .050, .012, .040, .003, .003), 0, wy + wh / 2 + .020, wz + .016);
  for (const s of [-1, 1] as const) {
    serviceHatch(add, q, s, hx, (foot + top) / 2 - .008, hz, (top - foot) * .56, hd);
    bolts(add, 'steel', [-.62, .62].map((u): XYZ => [s * hx, (foot + top) / 2 - .008, hz + hd * u]), s > 0 ? 'x+' : 'x-', .007, .006);
  }
  const back = sections[0]!;
  bolts(add, 'steel', ([[-1, .25], [1, .25], [-1, .70], [1, .70]] as const).map(([a, u]): XYZ => [a * back.half * .72, foot + (back.top - foot) * u, back.z]), 'z-', .008, .007);
  for (let i = 0; i < 3; i++) add('steel', bevelled(back.half * .84, .010, .012, .002, .002), 0, foot + (back.top - foot) * (.30 + i * .20), back.z - .001);
}
