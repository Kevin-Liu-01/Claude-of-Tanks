// The cupola machine-gun mounts of the measured (X) builds (roof-guns-292; Kevin, 2026-12-30: "do the rest"): the fleet's gun
// lay over its cupola on a plain block, or on nothing. Each now rides a steel cradle between the arms of a turning fork, the
// fork on a bolted socket, its belt from a cased box on the fork. The gun, its trunnion and its muzzle stay where the
// profile has them: the cradle lies inside the gun's own length, which the station's datum is read off (stationFromDrawnGun).
//
// Two draws a station: the gun and its cradle are weapon steel, the fork and its box the vehicle's paint.
import { KIT } from './kit.ts';
import { captureAuxiliaryStock } from './auxiliaryStation.ts';
import { armouredCase, bolts, ringPoints, serviceHatch, sideBracket, sideChute, trunnionArms } from './remoteGunStation.ts';
import type { StationSink } from './remoteCannonStation.ts';
import { sourceMachineGun } from './sourceMachineGun.ts';
import { bevelled, cutPlate, turned, turnedX, turnedY, type XY, type XYZ } from './stationHardware.ts';
import { bucketSink, stationSink } from './stationSlots.ts';
import type { TankBuilderPort } from '../tankFactoryCore.ts';

type Gun = ReturnType<typeof sourceMachineGun>;
type Point = readonly [number, number, number];

/** Parts for the fixed side of a mount or its turning stock, drawn round `at` (the profile's frame) and filed with the
 *  turret's painted detail. */
export const mountSink = (P: TankBuilderPort, pivot: Point, at: Point): StationSink =>
  bucketSink((bucket, g, x, y, z) => P.add(bucket, g, x, y, z), at[0] - pivot[0], at[1] - pivot[1], at[2] - pivot[2], Boolean(P.q), true);
/** Parts that pitch with the gun, all of them weapon steel. */
const cradleSink = (P: TankBuilderPort, gun: Gun, at: Point): StationSink => {
  const add = stationSink(gun, at[0], at[1], at[2], Boolean(P.q));
  return (_slot, ...part) => add('steel', ...part);
};

/** A 7.62 mm gun's cradle: two cut rails and the ribbed tray under the receiver, whose middle stands `gunZ` ahead of the
 *  trunnion, the barrel clamp at the front, and the crossbeam to the trunnion lugs outside the charging handle. */
function gpmgCradle(add: StationSink, q: boolean, gunZ: number): void {
  const rail: XY[] = [[-.205, -.054], [.130, -.054], [.150, -.044], [.150, -.026], [.060, -.026], [.040, -.034], [-.060, -.034], [-.080, -.026], [-.205, -.026]];
  for (const s of [-1, 1]) add('steel', cutPlate(rail.map(([z, y]): XY => [z + gunZ, y]), .010, .002), s * .040, 0, 0);
  add('steel', bevelled(.082, .010, .330, .002, .002), 0, -.052, gunZ - .030);
  for (const z of [-.17, -.09, .08]) add('steel', KIT.box(.070, .026, .016), 0, -.036, gunZ + z);
  add('steel', turned([[.015, -.010], [.026, -.010], [.026, .010], [.015, .010], [.015, -.010]], q ? 14 : 9), 0, 0, gunZ + .118);
  add('steel', bevelled(.016, .032, .018, .002, .002), 0, -.036, gunZ + .118);
  add('steel', bevelled(.206, .020, .052, .004, .004), 0, -.062, 0);
  const lug: XY[] = [[-.026, -.070], [.026, -.070], [.024, -.010]];
  for (let i = 0, n = q ? 7 : 4; i <= n; i++) { const a = Math.PI * i / n; lug.push([.024 * Math.cos(a), .024 * Math.sin(a)]); }
  lug.push([-.024, -.010]);
  for (const s of [-1, 1]) add('steel', cutPlate(lug, .012, .002), s * .100, 0, 0);
}

export interface CupolaGunMount {
  /** the station's name (the yaw stock files under it), the profile's turret pivot, and the gun's trunnion in its frame */
  readonly name: string; readonly pivot: Point; readonly trunnion: Point;
  /** the receiver's middle ahead of the trunnion, and the fixed socket's seat below it */
  readonly gunZ: number; readonly seat: number;
  /** the belt box's width (a gun close by its cupola carries a slim one) */
  readonly box?: number;
}
/** The fork, its belt box and the gun's cradle on a bolted socket standing `seat` below the trunnion. Call it before the
 *  gun is finished: `gun` is still open to its cradle. */
export function cupolaGunFork(P: TankBuilderPort, gun: Gun, { name, pivot, trunnion, gunZ, seat, box = .078 }: CupolaGunMount): void {
  const q = Boolean(P.q), n = q ? 20 : 12, deck = -.120;
  const fixed = mountSink(P, pivot, trunnion);
  // the socket: its flange, the bolt circle and the collar the fork's stem turns in
  fixed('paint', turnedY([[0, seat - .006], [.074, seat - .006], [.074, seat + .010], [.068, seat + .014], [.048, seat + .016], [.042, deck - .018], [0, deck - .018]], n));
  bolts(fixed, 'steel', ringPoints(q ? 6 : 4, .060, .3).map(([a, b]): XYZ => [a, seat + .013, b]), 'y+', .007, .007);
  const finish = captureAuxiliaryStock(P, name), add = mountSink(P, pivot, trunnion);
  add('steel', turnedY([[0, deck - .020], [.036, deck - .020], [.036, deck - .010], [0, deck - .010]], n));
  add('paint', bevelled(.262, .014, .082, .004, .004), 0, deck - .005, .009);
  trunnionArms(add, q, { arm: .121, t: .016, foot: deck, low: [-.032, .050], boss: .030, cradle: .108, drive: 0 });
  // the belt box on its bracket outside the arm, its lid level with the feed
  const x = -(.139 + box / 2);
  sideBracket(add, -.128, -.139, -.060, [-.028, .036], .070);
  armouredCase(add, 'paint', { x, y: -.038, z: .004, w: box, h: .140, d: .176 }, ['z+'], .007);
  serviceHatch(add, q, -1, -x + box / 2, -.044, .004, .074, .112);
  finish();
  const cradle = cradleSink(P, gun, trunnion);
  gpmgCradle(cradle, q, gunZ);
  sideChute(cradle, q, -1, -x, .030, .036, .121, gunZ - .040, .056, [.030, .040]);
}

/** A mount close beside its cupola, with no room for a fork: a steel elevation quadrant under the gun, centred on the
 *  trunnion, rides in the cup of a fixed post whose foot stands `foot` below it. */
export function cupolaGunQuadrant(P: TankBuilderPort, gun: Gun, { pivot, trunnion, foot }: { pivot: Point; trunnion: Point; foot: number }): void {
  const q = Boolean(P.q), n = q ? 18 : 11, R = .118, k = q ? 12 : 7;
  const arc: XY[] = Array.from({ length: k + 1 }, (_, i): XY => { const a = -1.06 + 1.56 * i / k; return [R * Math.sin(a), -R * Math.cos(a)]; });
  mountSink(P, pivot, trunnion)('paint', turnedY([[0, foot], [.034, foot], [.034, foot + .012], [.026, foot + .018], [.026, -.142], [.040, -.128], [.040, -.112],
    [.034, -.112], [.028, -R - .001], [0, -R - .001]], n));
  const cradle = cradleSink(P, gun, trunnion);
  for (const s of [-1, 1]) cradle('steel', cutPlate([...arc, [.060, -.020], [-.096, -.020]], .008, .002), .014 + s * .010, 0, 0);
  for (const a of [-.85, -.2, .35]) cradle('steel', turnedX([[0, -.016], [.007, -.016], [.007, .016], [0, .016]], q ? 8 : 6), .014, -.098 * Math.cos(a), .098 * Math.sin(a));
  cradle('steel', bevelled(.056, .010, .200, .002, .002), .012, -.024, -.010);
}
