// The Afghanit active protection system's visible parts (russia-ifv-285), drawn on the T-15 Armata (profiles/t15X.ts).
// References: docs/references/tanks/t15_armata.md "Sources": the 2015 rehearsal and parade photographs.
//
// - radar panel: a flat AESA face in a bevelled armoured box on a short pedestal, one per corner, facing out
// - hard-kill bank: a row of short, fat launcher tubes in a common cradle, aimed out and up
// - soft-kill launcher: a small box of smoke/aerosol tubes on a traversing base
// - dazzler: the IR jammer's square window in a box
//
// All are equipment (P.addEquipment: they never grow the armour shell). Frame: the caller's (hull or turret), +Z
// forward, +X the vehicle's LEFT. `ry` turns a part about +Y from facing +Z.
import { KIT } from './kit.ts';
import { moldedBox } from '../accessoryPrimitives.ts';
import type { TankBuilderPort } from '../tankFactoryCore.ts';

const { box, cylY, cylZ, xform } = KIT;

export type AfghanitFrame = 'hull' | 'turret';
const detail = (f: AfghanitFrame) => `${f}Detail`;
const dark = (f: AfghanitFrame) => `${f}Dark`;
const glass = (f: AfghanitFrame) => `${f}Glass`;

/** A local point (dx, dy, dz) turned by ry and moved to (x, y, z). */
function at(x: number, y: number, z: number, ry: number, dx: number, dy: number, dz: number): [number, number, number] {
  const c = Math.cos(ry), s = Math.sin(ry);
  return [x + dx * c + dz * s, y + dy, z - dx * s + dz * c];
}

/** Geometry-receipt builds only: each part's centre and facing on its owner rig (userData.afghanitReceipt), for
 * profiles/russiaIfv.selftest.mjs, which rays the drawn part there. */
function note(P: TankBuilderPort, f: AfghanitFrame, kind: string, center: [number, number, number], ry: number): void {
  if (!P.geometryReceipt) return;
  const owner = f === 'hull' ? P.hullG : P.turretG;
  (owner.userData.afghanitReceipt ??= []).push(Object.freeze({ kind, center, ry }));
}

/** One radar panel box standing on the deck at (x, y, z), its face turned to ry. */
export function afghanitRadar(P: TankBuilderPort, f: AfghanitFrame, x: number, y: number, z: number, ry: number,
  size: { w?: number; h?: number; d?: number; post?: number } = {}): void {
  const w = size.w ?? 0.34, h = size.h ?? 0.26, d = size.d ?? 0.10, post = size.post ?? 0.08;
  P.addEquipment(detail(f), box(w * 0.5, post, d * 0.8), x, y + post / 2, z, 0, ry, 0);
  P.addEquipment(detail(f), moldedBox(w, h, d, 0.02, 1), ...at(x, y, z, ry, 0, post + h / 2, 0), 0, ry, 0);
  note(P, f, 'radar', at(x, y, z, ry, 0, post + h / 2, 0), ry);
  // the radome face, a flat panel proud of the box's front in the box's own paint (r8, the critic's third round: r5's
  // black face and slats read as a television)
  P.addEquipment(detail(f), box(w - 0.06, h - 0.06, 0.012), ...at(x, y, z, ry, 0, post + h / 2, d / 2 + 0.004), 0, ry, 0);
}

/** A bank of `count` hard-kill launcher tubes along local X, aimed out along ry and pitched up by `elev`; with `rowZ`
 * (r8, the critic's third round off the 2015 photographs) the tubes stand one behind another along the hull's z instead,
 * `rowZ` apart, each turned out to ry on a cradle that runs along the hull edge. */
export function afghanitHardKillBank(P: TankBuilderPort, f: AfghanitFrame, x: number, y: number, z: number, ry: number,
  opts: { count?: number; spacing?: number; r?: number; len?: number; elev?: number; rowZ?: number } = {}): void {
  const n = opts.count ?? 5, sp = opts.spacing ?? 0.17, r = opts.r ?? 0.062, len = opts.len ?? 0.30;
  const elev = opts.elev ?? 0.35, span = (n - 1) * sp;
  if (opts.rowZ !== undefined) {
    // (r9, the critic's fourth round: the tubes lie in a low trough on the shelf, no posts; the receipt's ray meets the
    // first tube's axis)
    const rowSpan = (n - 1) * opts.rowZ, cy = y + r + 0.01;
    note(P, f, 'hardKill', [x, cy, z - rowSpan / 2], ry);
    P.addEquipment(detail(f), box(0.18, 0.04, rowSpan + len * 0.8), x, y + 0.02, z);
    for (let i = 0; i < n; i++) {
      const tz = z - rowSpan / 2 + i * opts.rowZ;
      P.addEquipment(detail(f), xform(cylZ(r, len, P.q ? 14 : 8), 0, 0, 0, -elev, 0, 0), x, cy, tz, 0, ry, 0);
      const mouth = at(x, cy, tz, ry, 0, Math.sin(elev) * (len / 2 + 0.004), Math.cos(elev) * (len / 2 + 0.004));
      P.addEquipment(dark(f), xform(cylZ(r - 0.012, 0.012, P.q ? 14 : 8), 0, 0, 0, -elev, 0, 0), ...mouth, 0, ry, 0);
    }
    return;
  }
  const cy = y + 0.06 + r + 0.02;
  note(P, f, 'hardKill', [x, y + 0.06, z], ry); // the cradle's top: a ray at the bank's centre may pass between tubes
  // the common cradle: a low box under the row and its end brackets
  P.addEquipment(detail(f), box(span + 0.18, 0.06, len * 0.7), x, y + 0.03, z, 0, ry, 0);
  for (const s of [-1, 1]) {
    P.addEquipment(detail(f), box(0.03, 0.16, len * 0.6), ...at(x, y, z, ry, s * (span / 2 + 0.08), 0.11, 0), 0, ry, 0);
  }
  for (let i = 0; i < n; i++) {
    const dx = -span / 2 + i * sp;
    // tube along local +Z, pitched up by elev, its mouth cap dark
    // (pitched in the part's own frame first, then turned to ry: the Euler order would pitch about the deck's X)
    P.addEquipment(detail(f), xform(cylZ(r, len, P.q ? 14 : 8), 0, 0, 0, -elev, 0, 0), ...at(x, cy, z, ry, dx, 0, 0), 0, ry, 0);
    const mouth = at(x, cy, z, ry, dx, Math.sin(elev) * (len / 2 + 0.004), Math.cos(elev) * (len / 2 + 0.004));
    P.addEquipment(dark(f), xform(cylZ(r - 0.012, 0.012, P.q ? 14 : 8), 0, 0, 0, -elev, 0, 0), ...mouth, 0, ry, 0);
  }
}

/** A soft-kill launcher: a traversing base and a 2 x 3 box of smoke/aerosol tubes facing ry. */
export function afghanitSoftKill(P: TankBuilderPort, f: AfghanitFrame, x: number, y: number, z: number, ry: number): void {
  P.addEquipment(detail(f), cylY(0.09, 0.10, 0.05, P.q ? 14 : 8), x, y + 0.025, z);
  P.addEquipment(detail(f), moldedBox(0.24, 0.17, 0.22, 0.015, 1), x, y + 0.14, z, 0, ry, 0);
  note(P, f, 'softKill', [x, y + 0.14, z], ry);
  for (const dx of [-0.07, 0, 0.07]) for (const dy of [-0.04, 0.04]) {
    P.addEquipment(dark(f), cylZ(0.026, 0.012, 8), ...at(x, y + 0.14, z, ry, dx, dy, 0.114), 0, ry, 0);
  }
}

/** The IR dazzler: a box with a square glass window facing ry, on a short post. */
export function afghanitDazzler(P: TankBuilderPort, f: AfghanitFrame, x: number, y: number, z: number, ry: number): void {
  P.addEquipment(detail(f), box(0.10, 0.10, 0.10), x, y + 0.05, z, 0, ry, 0);
  P.addEquipment(detail(f), moldedBox(0.26, 0.24, 0.20, 0.02, 1), x, y + 0.22, z, 0, ry, 0);
  note(P, f, 'dazzler', [x, y + 0.22, z], ry);
  P.addEquipment(dark(f), box(0.20, 0.18, 0.012), ...at(x, y + 0.22, z, ry, 0, 0, 0.104), 0, ry, 0);
  P.addEquipment(glass(f), box(0.15, 0.13, 0.008), ...at(x, y + 0.22, z, ry, 0, 0, 0.112), 0, ry, 0);
  if (P.q) P.addEquipment(detail(f), xform(box(0.24, 0.02, 0.06), 0, 0, 0, 0.3, 0, 0), ...at(x, y + 0.36, z, ry, 0, 0, 0.10), 0, ry, 0);
}
