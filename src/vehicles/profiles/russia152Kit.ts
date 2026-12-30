// Shared construction for the Russian 152 mm line's own hulls (release 269: the Object 195, profiles/object195X.ts, and
// the Object 477 Molot, profiles/object477Molot.ts): the closed hull tub, its skirt panels, and the 30 mm cannon both
// carry beside the 152 mm gun (the 195's 2A42, the Molot's GSh-30). First-party procedural geometry: Kevin B. Liu
// (NOTICE.md).
import { KIT } from './kit.ts';
import { sectionSolid, type SectionPoint, type SolidSection } from './sectionSolid.ts';
import { beginAuxiliaryStation } from './auxiliaryStation.ts';
import { bolts, ringPoints, serviceHatch } from './remoteGunStation.ts';
import { bevelled, cutPlate, turned, turnedX, turnedY, type RZ, type XY, type XYZ } from './stationHardware.ts';
import { bucketSink } from './stationSlots.ts';
import type { TankBuilderPort } from '../tankFactoryCore.ts';

const { box, cylX, cylY, cylZ } = KIT;

/**
 * One hull station: [z, roof, bottom, outer half-width, inner half-width, sponson floor]. The tub between the tracks runs
 * from the belly to the sponson floor, the sponsons over the tracks from there to the roof (the inner wall stands
 * vertical, clear of the return run). The sponson's top stays at least 4 cm thick under a falling glacis.
 */
export type HullStation = readonly [number, number, number, number, number, number];

function tubSection([z, roof, bottom, outer, inner, step]: HullStation): SolidSection {
  const s = Math.min(step, roof - .04);
  return { z, ring: [[-inner, bottom], [inner, bottom], [inner, s], [outer, s], [outer, roof - .035], [outer - .08, roof],
    [-outer + .08, roof], [-outer, roof - .035], [-outer, s], [-inner, s]] };
}

/** The closed hull tub through its stations (strictly increasing z). */
export function addHullTub(P: TankBuilderPort, stations: readonly HullStation[]): void {
  P.add('hull', sectionSolid(stations.map(tubSection)));
}

/** A solid through its stations on the left (s > 0), or mirrored onto the right (s < 0) with its rings kept counter-clockwise. */
export function sideSolid(sections: readonly SolidSection[], s: number): ReturnType<typeof sectionSolid> {
  return sectionSolid(s > 0 ? sections : sections.map((section) => ({ ...section,
    ring: section.ring.map(([x, y]): SectionPoint => [-x, y]).reverse() })));
}

/** A run of skirt panels at |x| = `x` from `z0` to `z1` (n panels, each with a recessed grab handle and a bolt row). */
export function addSkirtPanels(P: TankBuilderPort, o: { x: number; z0: number; z1: number; y0: number; y1: number;
  n: number; th: number; bucket?: string }): void {
  const len = (o.z1 - o.z0) / o.n;
  for (const side of [-1, 1]) for (let i = 0; i < o.n; i++) {
    const z = o.z0 + len * (i + .5);
    P.add(o.bucket ?? 'hull', box(o.th, o.y1 - o.y0, len - .02), side * o.x, (o.y0 + o.y1) / 2, z);
    P.addEquipment('hullDark', box(.012, .05, .16), side * (o.x + o.th / 2 + .004), o.y0 + .18, z);
    P.addEquipment('hullDetail', box(.016, .022, len - .10), side * (o.x + o.th / 2 + .006), o.y1 - .05, z);
  }
}

/**
 * A 30 mm cannon on its own trunnions beside the main gun (turret frame): a bearing on the deck, the yoke, the receiver
 * with its ammunition box, the barrel and its flash hider. A working auxiliary station (auxiliaryWeapons.ts gives the
 * line's ids the 3UBR6 round).
 */
export function add30mmCannon(P: TankBuilderPort, o: { name: string; x: number; deck: number; z: number; axisY: number;
  pivotZ: number; muzzleZ: number; yawArc?: readonly [number, number]; depressionByYaw?: readonly (readonly [number, number])[] }): void {
  const { x, deck, z, axisY, pivotZ, muzzleZ } = o;
  // roof-guns-292 (Kevin, 2026-12-30: "do the rest"): dressed inside the outline Kevin approved (2026-11-06), so its measured
  // arcs hold: a bolted race, cut yoke arms with bearing caps, a bevelled receiver cover with its hatch, seam and louvres, a
  // latched ammunition box, a sleeve with a recoil spring, a stepped barrel and an open brake
  const q = Boolean(P.q), n = q ? 18 : 11;
  const fixed = bucketSink((bucket, g, px, py, pz) => P.addEquipment(bucket, g, px, py, pz), x, axisY, pivotZ, q, true);
  const foot = deck - axisY, zc = z - pivotZ;
  fixed('paint', turnedY([[0, foot - .012], [.230, foot - .012], [.230, foot + .018], [.224, foot + .024], [.202, foot + .024], [.198, foot + .045], [0, foot + .045]], q ? 24 : 14), 0, 0, zc);
  bolts(fixed, 'steel', ringPoints(q ? 10 : 6, .213, .3).map(([a, b]): XYZ => [a, foot + .024, zc + b]), 'y+', .009, .007);
  const station = beginAuxiliaryStation(P, { name: o.name, caliberMm: 30,
    yaw: [x, deck + .045, z], pivot: [x, axisY, pivotZ], muzzle: [x, axisY, muzzleZ] });
  // a measured traverse and depression keep the barrel out of the vehicle's own stock (tools/roof-station-arcs.mjs)
  if (o.yawArc) station.root.userData.yawArc = [...o.yawArc];
  if (o.depressionByYaw) station.root.userData.depressionByYaw = o.depressionByYaw.map(([y, d]) => [y, d]);
  fixed('paint', turnedY([[0, foot + .047], [.180, foot + .047], [.180, foot + .066], [.172, foot + .072], [.160, foot + .115], [0, foot + .115]], q ? 24 : 14), 0, 0, zc);
  for (const s of [-1, 1] as const) {
    const arm: XY[] = [[-.098, foot + .080], [.098, foot + .080], [.098, foot + .100], [.056, .012], [.040, .040], [.020, .052], [-.020, .052], [-.040, .040], [-.056, .012], [-.098, foot + .100]];
    fixed('paint', cutPlate(arm, .044, .005), s * .170, 0, 0);
    const cap = turnedX([[.036, .190], [.036, .197], [.026, .200], [0, .200]], q ? 14 : 9);
    fixed('steel', s > 0 ? cap : cap.rotateY(Math.PI));
  }
  station.mark('yaw');
  const add = bucketSink((bucket, g, px, py, pz) => P.addEquipment(bucket, g, px, py, pz), x, axisY, pivotZ, q);
  add('steel', cylX(.024, .372, q ? 14 : 9));
  // the receiver's cover: bevelled armour inside the old block, its joint, hatch, louvres and bolted front plate
  const ring = (w: number, t: number, b: number, c: number): XY[] => [[-w + .014, b], [w - .014, b], [w, b + .014], [w, t - c], [w - c, t], [-w + c, t], [-w, t - c], [-w, b + .014]];
  add('paint', sectionSolid([{ z: -.410, ring: ring(.074, .074, -.080, .024) }, { z: -.380, ring: ring(.096, .096, -.098, .034) },
    { z: .150, ring: ring(.096, .096, -.098, .034) }, { z: .210, ring: ring(.076, .076, -.082, .026) }]));
  add('paint', sectionSolid([{ z: -.130, ring: ring(.099, .099, -.099, .035) }, { z: -.108, ring: ring(.099, .099, -.099, .035) }]));
  serviceHatch(add, q, 1, .094, .000, .040, .090, .150);
  for (let i = 0; i < 4; i++) add('steel', box(.090, .006, .016), 0, .097, -.330 + i * .040, .5);
  // the ammunition box: its lid on two hinges, latches, and the belt's cover into the feedway
  add('paint', bevelled(.156, .170, .250, .010, .008), -.190, -.022, -.180);
  add('steel', bevelled(.164, .024, .254, .006, .005), -.190, .086, -.180);
  for (const dz of [-.085, .085]) add('steel', box(.010, .034, .022), -.267, .066, -.180 + dz);
  for (const dy of [-.050, .014]) add('paint', bevelled(.006, .014, .200, .002, .002), -.268, dy, -.180);
  // the sleeve with its recoil spring showing at the front, the stepped barrel and the open brake
  const tip = muzzleZ - pivotZ, coils: RZ[] = [];
  for (let i = 0, k = q ? 5 : 3; i < k; i++) { const c = .300 + i * .100 / k; coils.push([.046, c], [.054, c + .05 / k], [.054, c + .06 / k], [.046, c + .10 / k]); }
  add('steel', turned([[0, .200], [.060, .200], [.060, .286], [.056, .292], ...coils, [.058, .404], [.058, .428], [.040, .432], [.036, .520], [.036, tip * .55], [.032, tip * .55 + .012],
    [.032, tip - .100], [.044, tip - .100], [.044, tip - .088], [.026, tip - .086], [.026, tip - .014], [0, tip - .014]], n));
  for (const c of [.066, .040]) add('steel', turned([[.022, tip - c - .007], [.050, tip - c - .007], [.050, tip - c + .007], [.022, tip - c + .007]], n));
  add('steel', turned([[.022, tip - .020], [.050, tip - .018], [.050, tip - .006], [.044, tip], [.015, tip], [.015, tip - .070], [0, tip - .070]], n));
  for (const s of [-1, 1]) add('steel', box(.018, .010, .084), 0, s * .042, tip - .052);
  station.mark('pitch');
}
