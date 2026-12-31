// The FLW 200 remote weapon station for the 2A4-era Leopards (leopard2A4Family.ts), carried over from the legacy
// leoFLW200 (profiles/leopard.ts; owner order §5.09-5 put the FLW 200 on these Leopards, the 2026-10-08 ruling made it the
// vehicle's working roof weapon) and seated on the 2A4 turret's roof. Two fits: the full open-yoke station (the Leopard 2
// Improved's: turntable, yoke arms with trunnion bosses and flank shields, the ammunition bin and its feed chute, the IR
// pointer, the sensor pod beside the yoke) and the compact fit (the 2A4 family's, narrower than its gun: the turntable and
// a forward pod under the gun's depression, no yoke).
//
// The working mechanism stays as the legacy built it: the M2 is a remote-controlled fitting on a riding cradle, built
// first; flwReach measures where its moving parts sweep through the weapon's whole pitch range and recoil, and every
// turntable part whose top the breech (or a compact fit's barrel) sweeps below is slotted there (slottedPrisms), the pod
// and the cable drop stop under the sweep; every part drawn between captureAuxiliaryStock and its finish is the station's
// yaw stock, so the whole station traverses with its gun. All of it is equipment (the 'turret' bucket's envelope is the
// turret's own armour): painted parts go to turretEquipment, the rest to the detail, dark and glass buckets.
//
// Frames: turret metres from the ring's centre on the deck; the station's own frame has its gun along +Z at rest, turned
// by `yaw` about its axis at (x, z).
import * as THREE from 'three';
import { KIT, FITTINGS } from './kit.ts';
import { reserveDecorVolume } from './fieldChest.ts';
import { captureAuxiliaryStock } from './auxiliaryStation.ts';
import { armouredCase, boltedPlate, bolts, opticEyes, ringPoints, serviceHatch, sideBracket, sightWindow, trunnionArms } from './remoteGunStation.ts';
import { feedChute } from './remoteCannonStation.ts';
import { bevelled, turned, type XYZ } from './stationHardware.ts';
import { bucketSink, placed } from './stationSlots.ts';
import { auxiliaryWeaponProfile } from '../auxiliaryWeapons.ts';
import type { TankBuilderPort } from '../tankFactoryCore.ts';
import { LEO2A4_TURRET } from '../leopard2A4FamilyArmor.ts';

const T = LEO2A4_TURRET;

/** Where the station stands and what it is called. */
export interface LeopardFlw200Options {
  /** 'full': the open-yoke station (the Leopard 2 Improved); 'compact': the 2A4 family's narrow fit, no yoke. */
  readonly fit: 'full' | 'compact';
  /** The station's axis on the roof (turret metres). */
  readonly x: number;
  readonly z: number;
  /** The station's rest bearing about its axis (radians, + turns the gun toward +X); default 0, the gun forward. */
  readonly yaw?: number;
  readonly seed: number;
  /** The working gun's name (the auxiliary-weapon tables key on it). */
  readonly name: string;
}

/** The legacy fits' proportions: scale, width scale, gun scale and elevation, drum height, the gun's and pod's rise. */
const FITS = Object.freeze({
  // the Leopard 2 Improved's (legacy s 0.90, gunY y + 0.01, drumH 0.07, podY y + 0.19, podH 0.16, shields, elev 0.08)
  full: Object.freeze({ s: 0.90, ws: 0.90, gunScale: 0.90, elev: 0.08, drumH: 0.07, gunRise: 0.01, podRise: 0.19 as number | null,
    podH: 0.16, shields: true }),
  // the 2A4 family's (legacy s 0.54, widthScale 0.12, gunY y + 0.08, the default drum, pod and gun scale 1.05 s)
  compact: Object.freeze({ s: 0.54, ws: 0.12, gunScale: 1.05 * 0.54, elev: 0.03, drumH: 0.10, gunRise: 0.08,
    podRise: null as number | null, podH: 0.185 * 0.54, shields: true }),
});

/** The 2A4 turret's roof height at z (the shell's stations): falling to the front block's seam ahead of z 0.2587, flat
 *  back to the bustle (z -1.8062), falling to the rear plate. */
export function turretRoofY(z: number): number {
  if (z > 0.3715) return THREE.MathUtils.lerp(0.7904, 0.739, Math.min(1, (z - 0.3715) / (T.blockZ - 0.3715)));
  if (z > 0.2587) return THREE.MathUtils.lerp(T.roofY, 0.7904, (z - 0.2587) / (0.3715 - 0.2587));
  if (z >= -1.8062) return T.roofY;
  if (z >= T.bustleEndZ) return THREE.MathUtils.lerp(0.775, T.roofY, (z - T.bustleEndZ) / (-1.8062 - T.bustleEndZ));
  return THREE.MathUtils.lerp(T.rearRoofY, 0.775, Math.max(0, (z - T.rearZ) / (T.bustleEndZ - T.rearZ)));
}

interface FlwSlot { readonly x0: number; readonly x1: number; readonly z0: number; readonly z1: number }

/**
 * A turntable part's convex plan (x, z points about its axis) less the slot the gun's breech and barrel sweep through:
 * the convex pieces either side of the slot and ahead of and behind it (each the plan clipped by half planes), each a
 * prism `h` tall standing on y 0. The pieces abut along the slot's lines. (Legacy leopard.ts, release 230.)
 */
function slottedPrisms(plan: readonly (readonly [number, number])[], h: number, slot: FlwSlot): THREE.BufferGeometry[] {
  type Point = readonly [number, number];
  const clip = (poly: readonly Point[], f: (p: Point) => number): Point[] => {
    const out: Point[] = [];
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i]!, b = poly[(i + 1) % poly.length]!, fa = f(a), fb = f(b);
      if (fa >= 0) out.push(a);
      if ((fa >= 0) !== (fb >= 0)) { const t = fa / (fa - fb); out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]); }
    }
    return out;
  };
  const inSlotX = (poly: readonly Point[]): Point[] => clip(clip(poly, (p) => p[0] - slot.x0), (p) => slot.x1 - p[0]);
  const pieces = [
    clip(plan, (p) => slot.x0 - p[0]),
    clip(plan, (p) => p[0] - slot.x1),
    clip(inSlotX(plan), (p) => p[1] - slot.z1),
    clip(inSlotX(plan), (p) => slot.z0 - p[1]),
  ];
  const out: THREE.BufferGeometry[] = [];
  for (const piece of pieces) {
    let area = 0;
    for (let i = 0; i < piece.length; i++) { const a = piece[i]!, b = piece[(i + 1) % piece.length]!; area += a[0] * b[1] - b[0] * a[1]; }
    if (piece.length < 3 || Math.abs(area) < 2e-5) continue;
    const shape = new THREE.Shape(piece.map(([x, z]) => new THREE.Vector2(x, -z)));
    out.push(new THREE.ExtrudeGeometry(shape, { depth: h, bevelEnabled: false }).rotateX(-Math.PI / 2));
  }
  return out;
}

/**
 * Where the station's moving parts reach, in the station's frame before it is placed: their x extent (pitch about the
 * trunnion's x axis and recoil along the bore keep every point's x), and the lowest any of them comes over a footprint
 * (station x and z) through the weapon's pitch range, the gun at rest and recoiled (its triangles sampled a centimetre
 * apart, a degree of pitch apart, kept per centimetre cell). (Legacy leopard.ts, release 230.)
 */
function flwReach(mg: THREE.Object3D, depression: number, elevation: number) {
  mg.updateMatrixWorld(true);
  const pitch = mg.getObjectByName('auxiliaryWeaponPitch')!, recoil = mg.getObjectByName('auxiliaryWeaponRecoil');
  const stroke = Number(mg.userData.auxiliaryRecoilM) || 0, cell = 0.01;
  const toPitch = new THREE.Matrix4().copy(pitch.matrixWorld).invert(), toPitchFrame = new THREE.Matrix4();
  const points: number[] = [], recoils: boolean[] = [];
  let minX = Infinity, maxX = -Infinity;
  pitch.traverse((node) => {
    const mesh = node as THREE.Mesh;
    if (!mesh.isMesh) return;
    let inRecoil = false;
    for (let up: THREE.Object3D | null = mesh; up && !inRecoil; up = up.parent) inRecoil = up === recoil;
    toPitchFrame.multiplyMatrices(toPitch, mesh.matrixWorld);
    const position = mesh.geometry.getAttribute('position'), index = mesh.geometry.index;
    const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), p = new THREE.Vector3();
    const n = index ? index.count : position.count;
    for (let t = 0; t + 2 < n; t += 3) {
      const at = (k: number, out: THREE.Vector3): THREE.Vector3 =>
        out.fromBufferAttribute(position, index ? index.getX(t + k) : t + k).applyMatrix4(toPitchFrame);
      at(0, a); at(1, b); at(2, c);
      const rows = Math.max(1, Math.ceil(Math.max(a.distanceTo(b), b.distanceTo(c), c.distanceTo(a)) / cell));
      for (let i = 0; i <= rows; i++) for (let j = 0; j <= rows - i; j++) {
        p.copy(a).multiplyScalar(1 - (i + j) / rows).addScaledVector(b, i / rows).addScaledVector(c, j / rows);
        points.push(p.x, p.y, p.z); recoils.push(inRecoil);
        minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x);
      }
    }
  });
  const floor = new Map<number, number>();
  const key = (x: number, z: number): number => Math.floor(x / cell) * 100000 + Math.floor(z / cell);
  const pivot = pitch.position, pitches: number[] = [];
  for (let e = -depression; e < elevation; e += Math.PI / 180) pitches.push(e);
  pitches.push(elevation);
  for (const e of pitches) {
    const c = Math.cos(e), sn = Math.sin(e);
    for (const r of stroke ? [0, stroke] : [0]) for (let i = 0; i < points.length; i += 3) {
      if (r && !recoils[i / 3]) continue;
      const x = points[i]!, y = points[i + 1]!, z = points[i + 2]! - r;
      const sy = pivot.y + y * c + z * sn, sz = pivot.z - y * sn + z * c, k = key(pivot.x + x, sz);
      if (sy < (floor.get(k) ?? Infinity)) floor.set(k, sy);
    }
  }
  return {
    minX: pivot.x + minX,
    maxX: pivot.x + maxX,
    /** How far the moving parts reach to a side (as |x|) within r of the trunnion's axis, at rest and recoiled. */
    atTrunnion(side: number, r: number): number {
      let out = 0;
      for (let i = 0; i < points.length; i += 3) {
        const z = points[i + 2]!;
        if (Math.abs(points[i + 1]!) < r && z > -r && z < r + stroke) out = Math.max(out, side * (pivot.x + points[i]!));
      }
      return out;
    },
    /** The cells over [x0, x1] x [z0, z1] the moving parts come lower than y in (heights from the gun's origin). */
    slot(y: number, x0: number, x1: number, z0: number, z1: number): FlwSlot | null {
      let sx0 = Infinity, sx1 = -Infinity, sz0 = Infinity, sz1 = -Infinity;
      for (let i = Math.floor(x0 / cell); i <= Math.floor(x1 / cell); i++) {
        for (let j = Math.floor(z0 / cell); j <= Math.floor(z1 / cell); j++) {
          if ((floor.get(i * 100000 + j) ?? Infinity) >= y) continue;
          sx0 = Math.min(sx0, i * cell); sx1 = Math.max(sx1, (i + 1) * cell);
          sz0 = Math.min(sz0, j * cell); sz1 = Math.max(sz1, (j + 1) * cell);
        }
      }
      return sx0 <= sx1 ? { x0: sx0, x1: sx1, z0: sz0, z1: sz1 } : null;
    },
    /** The lowest the moving parts come over the footprint (from the gun's origin; Infinity where they never reach). */
    lowest(x0: number, x1: number, z0: number, z1: number): number {
      let low = Infinity;
      for (let i = Math.floor(x0 / cell) - 1; i <= Math.floor(x1 / cell) + 1; i++) {
        for (let j = Math.floor(z0 / cell) - 1; j <= Math.floor(z1 / cell) + 1; j++) low = Math.min(low, floor.get(i * 100000 + j) ?? Infinity);
      }
      return low;
    },
  };
}

/**
 * The FLW 200 on the 2A4 turret's roof at (x, z): its base plate welded 2 mm into the roof, the working M2 on its riding
 * cradle at the fit's height. Its parts are the station's yaw stock (they traverse with the gun).
 */
export function addLeopardFlw200(P: TankBuilderPort, o: LeopardFlw200Options): void {
  const { box, cylX, cylY } = KIT;
  const F = FITS[o.fit], s = F.s, ws = F.ws, full = o.fit === 'full';
  const Y = turretRoofY(o.z) - 0.002, gunY = Y + F.gunRise, seg = P.q ? 18 : 12;
  const yaw = o.yaw ?? 0, cos = Math.cos(yaw), sin = Math.sin(yaw), turn = new THREE.Matrix4();
  /** Lay a part in the station's frame (x, z about its axis; y in turret metres), turned by the station's yaw. */
  const put = (bucket: string, g: THREE.BufferGeometry, lx: number, y: number, lz: number, rx = 0, ry = 0, rz = 0): void => {
    if (rx || ry || rz) g.applyMatrix4(turn.makeRotationFromEuler(new THREE.Euler(rx, ry, rz)));
    if (yaw) g.rotateY(yaw);
    P.addEquipment(bucket, g, o.x + lx * cos + lz * sin, y, o.z - lx * sin + lz * cos);
  };
  // THE GUN: the M2 on its riding cradle, sunk into its own station at the fit's height, forward at rest, slightly
  // elevated; its own can off (the station's bin is the feed). Built first: the station stands clear of everything it
  // sweeps through.
  const mg = FITTINGS.pintleMG({ mats: P.mats, cls: 'm2', tone: 'two-tone', scale: F.gunScale, elev: F.elev, ammo: false,
    seed: o.seed, remoteControlled: true, ridingCradle: true });
  const weapon = auxiliaryWeaponProfile(12.7, P.spec.id);
  const reach = flwReach(mg, weapon.depressionRad, weapon.elevationRad);
  const clear = 0.008;                                                         // the clearance audit's 1.5 mm and room
  /** The highest a part over the station-frame footprint may crown (Infinity where the gun never reaches). */
  const crown = (x0: number, x1: number, z0: number, z1: number): number => gunY + reach.lowest(x0, x1, z0, z1) - clear;
  const finishStation = captureAuxiliaryStock(P, o.name);
  /** A turntable part h tall from y0 over its convex plan (about cx, cz): round where the gun never sweeps under its top,
   *  slotted where it does. */
  const turntablePart = (bucket: string, round: () => THREE.BufferGeometry, plan: readonly (readonly [number, number])[],
    y0: number, h: number, cx = 0, cz = 0): void => {
    const xs = plan.map((q) => q[0] + cx), zs = plan.map((q) => q[1] + cz);
    const slot = reach.slot(y0 + h - gunY + clear, Math.min(...xs) - clear, Math.max(...xs) + clear, Math.min(...zs) - clear,
      Math.max(...zs) + clear);
    if (!slot) { put(bucket, round(), cx, y0 + h / 2, cz); return; }
    const cut = { x0: slot.x0 - clear - cx, x1: slot.x1 + clear - cx, z0: slot.z0 - clear - cz, z1: slot.z1 + clear - cz };
    for (const piece of slottedPrisms(plan, h, cut)) put(bucket, piece, cx, y0, cz);
  };
  const rect = (hx: number, hz: number): [number, number][] => [[-hx, -hz], [hx, -hz], [hx, hz], [-hx, hz]];
  const disc = (r: number, n: number): [number, number][] =>
    Array.from({ length: n }, (_, i) => [r * Math.sin(2 * Math.PI * i / n), r * Math.cos(2 * Math.PI * i / n)] as [number, number]);
  const dh = F.drumH;
  // the base plate and its corner gussets tie the station into the roof; the powered slew ring and drum (the automated
  // tell: a ringed turntable, not a pintle post) and the drum's neck
  turntablePart('turretDetail', () => box(0.50 * ws, 0.030, 0.50 * s), rect(0.25 * ws, 0.25 * s), Y, 0.030);
  for (const side of [-1, 1]) {
    turntablePart('turretDark', () => box(0.42 * ws, 0.026, 0.05), rect(0.21 * ws, 0.025), Y + 0.029, 0.026, 0, side * 0.21 * s);
  }
  turntablePart('turretDark', () => cylY(0.21 * s, 0.21 * s, 0.024, seg + 4), disc(0.21 * s, seg + 4), Y + 0.030, 0.024);
  turntablePart('turretDetail', () => cylY(0.16 * s, 0.185 * s, dh, seg + 4), disc(0.1725 * s, seg + 4), Y + 0.05, dh);
  turntablePart('turretDark', () => cylY(0.135 * s, 0.135 * s, 0.05, seg), disc(0.135 * s, seg), Y + 0.02 + dh, 0.05);
  const deckTop = Y + 0.05 + dh, pedTop = gunY + 0.10;
  // roof-guns-292 (Kevin, 2026-12-30: "do the rest"): cut trunnion arms on the gun's own trunnion with their bearings and
  // drive (the plain yoke plates stood 8 cm under and behind it), bolted flank plates, an issue ammunition case with its
  // chute, and the sensor pod as a cased head with framed windows. All of it on the old parts' outlines.
  const q = !!P.q, trunnion = mg.getObjectByName('auxiliaryWeaponPitch')!.position, pinY = gunY + trunnion.y;
  const add = bucketSink((bucket, g, lx, y, lz) => put(bucket, g, lx, y, lz), 0, 0, 0, q);
  // the arms stand outboard of everything that moves (the fitting's cradle and the gun), on the deck
  const armT = full ? 0.028 : 0.020;
  const armX = (side: number): number => side * ((side < 0 ? -reach.minX : reach.maxX) + clear + armT / 2);
  const podH = F.podH, foot = full ? deckTop - 0.004 : Y + 0.054;
  for (const side of [-1, 1] as const) {
    trunnionArms(add, q, { arm: Math.abs(armX(side)), t: armT, sides: [side], foot, low: full ? [trunnion.z - 0.085, trunnion.z + 0.062] : [-0.046, 0.062],
      boss: full ? 0.040 : 0.030, cradle: Math.min(reach.atTrunnion(side, 0.055) + 0.0025, Math.abs(armX(side)) - armT / 2 - 0.006) + 0.006, drive: full ? (side > 0 ? 1 : 0) : 0, y: pinY, z: trunnion.z });
  }
  // (none where the slew ring is slotted for the gun's sweep: one stood on air there)
  const ringSlot = reach.slot(Y + 0.054 - gunY + clear, -0.21 * s - clear, 0.21 * s + clear, -0.21 * s - clear, 0.21 * s + clear), edge = clear + 0.007;
  bolts(add, 'steel', ringPoints(q ? 10 : 6, 0.196 * s, 0.31)
    .filter(([a, b]) => !ringSlot || a < ringSlot.x0 - edge || a > ringSlot.x1 + edge || b < ringSlot.z0 - edge || b > ringSlot.z1 + edge)
    .map(([a, b]): XYZ => [a, Y + 0.054, b]), 'y+', 0.007, 0.006);
  let podX = 0, podZ = 0.42 * s, podY = F.podRise === null ? pedTop - 0.045 * s : Y + F.podRise;
  if (full) {
    const plate = (side: number): number => armX(side) + side * (armT / 2 + 0.034);
    for (const side of [-1, 1] as const) {
      // the tie across the deck to the arm's foot, and the flank armour on its two stand-offs
      add('paint', bevelled(0.036, 0.026, 0.150, 0.004, 0.004), armX(side) - side * 0.013, deckTop - 0.012, trunnion.z - 0.012);
      const px = plate(side), y0 = deckTop + 0.030, y1 = pinY - 0.046;
      // (one front corner: at this height its two met within half a millimetre, and each brought its own bolt, 293)
      boltedPlate(add, [[px, y0, -0.165], [px, y0, 0.190], [px, (y0 + y1) / 2 + 0.010, 0.225], [px, y1, 0.180], [px, y1, -0.150], [px, y1 - 0.035, -0.185], [px, y0 + 0.035, -0.185]],
        0.014, 0.003, [0, y0, 0], 0.016, 0.006);
      for (const lz of [trunnion.z - 0.060, trunnion.z + 0.036]) add('steel', cylX(0.010, 0.040, 8), armX(side) + side * (armT / 2 + 0.012), y0 + 0.030, lz);
    }
    // the ammunition case outboard of the -X flank on its bracket, and its chute over the arm into the feedway
    const w = 0.135 * ws, binX = plate(-1) - w / 2 - 0.006, binY = pinY - 0.095, binH = 0.150;
    armouredCase(add, 'paint', { x: binX, y: binY, z: -0.02, w, h: binH, d: 0.27 }, ['z+'], 0.010);
    serviceHatch(add, q, -1, -(binX - w / 2), binY - 0.012, -0.02, 0.085, 0.150);
    // its mouth stops beside the cradle: the belt's last links turn with the gun
    const chuteTop = Math.max(binY + binH / 2 - pinY + 0.045, 0.072), lid = -binX;
    feedChute(placed(add, 0, pinY, trunnion.z), q, [[-(lid - 0.012), binY + binH / 2 - pinY], [-(lid - 0.030), chuteTop - 0.006], [armX(-1) - 0.012, chuteTop],
      [reach.minX - 0.018, chuteTop]], -0.034, 0.080, 0.030);
    // the IR pointer on the +X flank plate
    const irX = plate(1) + 0.026, irY = deckTop + 0.075;
    add('paint', bevelled(0.030, 0.024, 0.060, 0.004, 0.004), plate(1) + 0.012, irY, 0.110);
    add('steel', turned([[0, -0.055], [0.017, -0.055], [0.020, -0.046], [0.020, 0.036], [0.016, 0.040], [0.016, 0.034]], q ? 14 : 9), irX, irY, 0.120);
    add('glass', turned([[0.017, 0], [0.010, 0.004], [0, 0.005]], q ? 14 : 9), irX, irY, 0.153);
    // the sensor pod beside the flank on its +X arm
    podZ = -0.02 * s;
    podX = plate(1) + 0.123 * ws + 0.004;                                      // clear of the bustle's canvas as it turns
    podY = Math.max(podY, Y + podH / 2 + 0.002) + 0.030;
    sideBracket(add, plate(1), podX - 0.123 * ws, podY - podH * 0.30, [podZ - 0.045, podZ + 0.045], podH * 0.5);
  } else {
    // the compact fit's pod stays forward under the gun's depression
    podY = Math.min(podY, crown(-0.1375 * ws, 0.1375 * ws, podZ - 0.0875 * s, podZ + 0.0875 * s) - podH / 2 - 0.016);
  }
  // the sensor pod: its case and hood, the framed day window and the thermal and rangefinder eyes on its aim face
  const podW = full ? 0.246 * ws : 0.052, podD = 0.17 * s, face = podZ + podD / 2;
  add('paint', bevelled(podW, podH, podD, full ? 0.010 : 0.004, full ? 0.008 : 0.004), podX, podY, podZ);
  add('paint', bevelled(podW + 0.014, 0.012, podD + 0.030, 0.003, 0.003), podX, podY + podH / 2 + 0.004, podZ + 0.012);
  if (full) {
    sightWindow(add, podX - podW * 0.22, podY + podH * 0.06, face, podW * 0.36, podH * 0.44);
    opticEyes(add, q, face, [[podX + podW * 0.26, podY + podH * 0.14, 0.024], [podX + podW * 0.26, podY - podH * 0.27, 0.013]]);
    serviceHatch(add, q, 1, podX + podW / 2, podY - 0.004, podZ, podH * 0.52, podD * 0.60);
    bolts(add, 'steel', ([[-1, -1], [1, -1], [-1, 1], [1, 1]] as const).map(([a, b]): XYZ => [podX + a * podW * 0.38, podY + podH / 2 + 0.010, podZ + b * podD * 0.36]), 'y+', 0.006, 0.006);
  } else {
    opticEyes(add, q, face, [[podX, podY + podH * 0.20, 0.015], [podX, podY - podH * 0.22, 0.011]]);
    // the compact pod hangs on a bracket from the drum, under the gun's depression
    put('turretDark', box(0.03, 0.022, 0.225 * s), 0, podY - podH * 0.38, 0.2225 * s);
  }
  // the cable drop under the gun's sweep and the conduit laid on the roof behind the station (seated on the roof's
  // lowest point under it where the bustle's roof falls away)
  const cableBottom = Y + 0.01;
  const cableTop = Math.min(Y + Math.max(0.05, pedTop - Y - 0.06) + 0.01,
    crown(0.10 * s - 0.016, 0.10 * s + 0.016, -0.10 * s - 0.025, -0.10 * s + 0.025));
  if (cableTop - cableBottom >= 0.01) put('turretDark', box(0.032, cableTop - cableBottom, 0.05), 0.10 * s, (cableBottom + cableTop) / 2, -0.10 * s);
  const conduit0 = -0.36 * s - 0.15, conduit1 = -0.36 * s + 0.15;
  const [r0, r1] = [conduit0, conduit1].map((lz) => turretRoofY(o.z - 0.06 * sin + lz * cos));
  put('turretDark', box(0.028, 0.006, conduit1 - conduit0), 0.06, (r0 + r1) / 2 + 0.002, (conduit0 + conduit1) / 2,
    -Math.atan2(r1 - r0, conduit1 - conduit0));
  mg.name = o.name;
  mg.position.set(o.x, gunY, o.z);
  mg.rotation.y = yaw;
  P.turretG.add(mg);
  // no decor stands on the gun: a radio whip had taken the receiver's flat top cover for roof
  if (full) reserveDecorVolume(P.turretG, [o.x - 0.10, gunY + 0.02, o.z - 0.45], [o.x + 0.10, gunY + 0.60, o.z + 0.55]);
  finishStation();
}
