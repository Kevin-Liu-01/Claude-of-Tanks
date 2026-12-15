// stowageFrame.ts — the basket frame ("shell") a stowage kit rides in (lane stowage-kits-286, Kevin 2026-12-14: "make the
// actual shells of the basket better particularly like the ttd and stuff"). Pure geometry: one builder draws a real
// basket from its envelope (a bent top rail with radiused corners, a mid rail, corner and intermediate posts, panels on
// the three outer faces, a floor on cross members, mounting arms with gussets and bolt pads into the plate it hangs
// from, tie-down loops on the top rail) and hands each part to the caller under a part name, so every builder keeps its
// frame in the bucket class it had (a frame is not cargo).
//
// National variants only where real baskets differ:
//   tube  (us, nato): bent round tube, welded square wire mesh, a mesh floor (the M1-pattern bustle rack)
//   slat  (german):   angle-section frame, flat-bar slats across the faces, a slatted floor
//   box   (uk):       square hollow section, wire mesh panels, a mesh floor
//   rod   (soviet):   angle frame, welded round-rod verticals, a rod floor
import * as THREE from 'three';
import { block, place, roundBar, sweptTube } from './accessoryPrimitives.ts';

export type BasketFrameStyle = 'tube' | 'slat' | 'box' | 'rod';
/** frame: rails, posts, arms; panel: mesh, slats or rods on the faces; floor: the deck and its cross members; mount:
 *  bolt pads and gussets at the plate; tie: tie-down loops. */
export type BasketFramePart = 'frame' | 'panel' | 'floor' | 'mount' | 'tie';

export interface BasketFrameSpec {
  /** Outer faces across the basket (frame x). */
  readonly x0: number; readonly x1: number;
  /** The plate the basket hangs from (z of its face) and the basket's outer face. */
  readonly face: number; readonly back: number;
  /** The floor's top (the load stands on it) and the top rail's centre. */
  readonly floor: number; readonly top: number;
  readonly style: BasketFrameStyle;
  /** How far under the floor the mounting arms' diagonal braces reach the plate (0: no braces). Default 0.14. */
  readonly armDrop?: number;
  /** Mid rails between the floor and the top rail (default 1). */
  readonly midRails?: number;
  /** Near (1) or coarse (0): the coarse level keeps the rails, posts, floor frame and arms, without wires or loops. */
  readonly detail?: 0 | 1;
}

export interface BasketFrameReceipt {
  /** The floor's top and the inner faces the load packs inside (an envelope for stowagePacker). */
  readonly inner: { readonly x0: number; readonly x1: number; readonly z0: number; readonly z1: number; readonly floor: number };
  readonly posts: number;
}

const MEMBER: Record<BasketFrameStyle, { r: number; wire: number; bend: number }> = Object.freeze({
  tube: { r: 0.016, wire: 0.0035, bend: 0.07 },
  slat: { r: 0.02, wire: 0.0035, bend: 0 },
  box: { r: 0.018, wire: 0.0035, bend: 0 },
  rod: { r: 0.018, wire: 0.007, bend: 0 },
});

/**
 * Draw a basket frame from its envelope; `emit(part, geometry)` receives every piece in frame coordinates. Returns the
 * inner volume the frame leaves for a load.
 */
export function basketFrame(spec: BasketFrameSpec, emit: (part: BasketFramePart, geometry: THREE.BufferGeometry) => void): BasketFrameReceipt {
  const { x0, x1, face, back, floor, top, style } = spec;
  const near = (spec.detail ?? 1) === 1;
  const m = MEMBER[style];
  const dir = Math.sign(back - face) || -1;
  const r = m.r, deckY = floor - r;              // the floor frame's centre line, its members' tops at the floor
  const xi0 = x0 + r, xi1 = x1 - r, zb = back - dir * r; // member centre lines on the outer faces
  const seg = near ? 8 : 5;

  // A rail at one height round the three outer faces: bent round tube with radiused corners, or straight members
  // (square section, angle) butted at the corners
  const rail = (y: number, radius = r): void => {
    if (m.bend > 0) {
      const b = m.bend;
      emit('frame', sweptTube([[xi0, y, face], [xi0, y, zb - dir * b], [xi0 + b * 0.29, y, zb - dir * b * 0.29], [xi0 + b, y, zb],
        [xi1 - b, y, zb], [xi1 - b * 0.29, y, zb - dir * b * 0.29], [xi1, y, zb - dir * b], [xi1, y, face]], radius, seg, near ? 24 : 12));
      return;
    }
    member([xi0, y, face], [xi0, y, zb]); member([xi1, y, face], [xi1, y, zb]); member([xi0 - r, y, zb], [xi1 + r, y, zb]);
  };
  // a straight member: round (tube, rod), square (box) or angle (slat, rod frames: two flanges)
  const member = (a: readonly number[], b: readonly number[], part: BasketFramePart = 'frame'): void => {
    if (style === 'tube') { emit(part, roundBar(a, b, r, seg)); return; }
    const d = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]), len = d.length();
    if (len < 1e-4) return;
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(1, 0, 0), d.clone().normalize());
    const e = new THREE.Euler().setFromQuaternion(q);
    const mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2];
    if (style === 'box') { emit(part, place(block(len, 2 * r, 2 * r), mid[0], mid[1], mid[2], e.x, e.y, e.z)); return; }
    // angle: a flange each way, 2*r wide, r/4 thick, meeting along the member's outer edge
    const t = Math.max(0.004, r * 0.25);
    const g1 = block(len, t, 2 * r).translate(0, r - t / 2, 0), g2 = block(len, 2 * r, t).translate(0, 0, r - t / 2);
    emit(part, place(g1, mid[0], mid[1], mid[2], e.x, e.y, e.z)); emit(part, place(g2, mid[0], mid[1], mid[2], e.x, e.y, e.z));
  };

  // ---- rails: the floor frame, the mid rail(s), the top rail ----
  rail(deckY);
  const mids = spec.midRails ?? 1;
  for (let k = 1; k <= mids; k++) rail(floor + (top - floor) * k / (mids + 1), r * 0.85);
  rail(top);
  // the floor frame's member along the plate
  member([xi0, deckY, face + dir * r], [xi1, deckY, face + dir * r]);

  // ---- posts: the corners, then about every 40 cm along the back and the ends ----
  let posts = 0;
  const post = (x: number, z: number): void => { member([x, deckY, z], [x, top, z]); posts++; };
  const along = Math.max(1, Math.round((xi1 - xi0) / 0.4));
  for (let i = 0; i <= along; i++) post(xi0 + (xi1 - xi0) * i / along, zb);
  const ends = Math.max(1, Math.round(Math.abs(zb - face) / 0.4));
  for (let i = 1; i < ends; i++) for (const x of [xi0, xi1]) post(x, face + (zb - face) * i / ends);
  for (const x of [xi0, xi1]) post(x, face + dir * r * 1.5);

  // ---- panels on the three outer faces ----
  const lo = floor + 0.02, hi = top - r * 1.5;
  const panelInset = r * 0.6;
  const faces: Array<{ a: [number, number]; b: [number, number] }> = [
    { a: [xi0, zb - dir * panelInset], b: [xi1, zb - dir * panelInset] },                                 // the back
    { a: [xi0 + panelInset, face + dir * r * 2], b: [xi0 + panelInset, zb] },                                // each end
    { a: [xi1 - panelInset, face + dir * r * 2], b: [xi1 - panelInset, zb] },
  ];
  if (near) for (const f of faces) {
    const span = Math.hypot(f.b[0] - f.a[0], f.b[1] - f.a[1]);
    const at = (s: number): [number, number] => [f.a[0] + (f.b[0] - f.a[0]) * s, f.a[1] + (f.b[1] - f.a[1]) * s];
    if (style === 'slat') {
      // flat-bar slats across the face: 5 cm deep, 6 mm thick, four courses
      for (let k = 0; k < 4; k++) {
        const y = lo + (hi - lo) * (k + 0.5) / 4;
        const [ax, az] = at(0), [bx, bz] = at(1), len = span;
        const yaw = Math.atan2(-(bz - az), bx - ax);
        emit('panel', place(block(len, 0.05, 0.006), (ax + bx) / 2, y, (az + bz) / 2, 0, yaw, 0));
      }
    } else if (style === 'rod') {
      // welded round-rod verticals every 12 cm
      const n = Math.max(2, Math.round(span / 0.12));
      for (let i = 1; i < n; i++) { const [x, z] = at(i / n); emit('panel', roundBar([x, lo, z], [x, hi, z], m.wire, 5)); }
    } else {
      // welded square wire mesh, 10 cm
      const n = Math.max(2, Math.round(span / 0.1)), rows = Math.max(2, Math.round((hi - lo) / 0.1));
      for (let i = 1; i < n; i++) { const [x, z] = at(i / n); emit('panel', roundBar([x, lo, z], [x, hi, z], m.wire, 4)); }
      for (let k = 1; k < rows; k++) {
        const y = lo + (hi - lo) * k / rows, [ax, az] = at(0), [bx, bz] = at(1);
        emit('panel', roundBar([ax, y, az], [bx, y, bz], m.wire, 4));
      }
    }
  }

  // ---- the floor: cross members from the plate to the back, then the deck (mesh, slats or rods) on them ----
  const zf0 = face + dir * r * 2, zf1 = zb - dir * r;
  const cross = Math.max(2, Math.round((xi1 - xi0) / 0.35));
  for (let i = 1; i < cross; i++) {
    const x = xi0 + (xi1 - xi0) * i / cross;
    emit('floor', place(block(0.03, 0.03, Math.abs(zf1 - zf0)), x, deckY, (zf0 + zf1) / 2));
  }
  if (near) {
    const deckTop = floor - 0.004;
    if (style === 'slat') {
      const n = Math.max(3, Math.round(Math.abs(zf1 - zf0) / 0.07));
      for (let k = 0; k < n; k++) {
        const z = zf0 + (zf1 - zf0) * (k + 0.5) / n;
        emit('floor', place(block(xi1 - xi0, 0.008, 0.045), (xi0 + xi1) / 2, deckTop, z));
      }
    } else {
      const wire = style === 'rod' ? m.wire : m.wire * 1.2, pitch = style === 'rod' ? 0.06 : 0.08;
      const nz = Math.max(2, Math.round(Math.abs(zf1 - zf0) / pitch));
      for (let k = 1; k < nz; k++) {
        const z = zf0 + (zf1 - zf0) * k / nz;
        emit('floor', roundBar([xi0, deckTop, z], [xi1, deckTop, z], wire, 4));
      }
      if (style !== 'rod') {
        const nx = Math.max(2, Math.round((xi1 - xi0) / pitch));
        for (let i = 1; i < nx; i++) {
          const x = xi0 + (xi1 - xi0) * i / nx;
          emit('floor', roundBar([x, deckTop - wire * 2, zf0], [x, deckTop - wire * 2, zf1], wire, 4));
        }
      }
    }
  }

  // ---- mounting arms: one under each end and the middle, a diagonal brace to the plate, gussets and bolt pads ----
  const drop = spec.armDrop ?? 0.14;
  const armXs = [xi0 + 0.12, xi1 - 0.12, ...(xi1 - xi0 > 1.4 ? [(xi0 + xi1) / 2] : [])];
  for (const x of armXs) {
    member([x, deckY - r * 1.5, face], [x, deckY - r * 1.5, zb]);
    if (drop > 0) member([x, deckY - drop, face], [x, deckY - r * 1.5, face + (zb - face) * 0.6]);
    // the bolt pad on the plate and the gusset in the arm's corner
    emit('mount', place(block(0.09, drop > 0 ? drop + 0.06 : 0.08, 0.012), x, deckY - (drop > 0 ? drop / 2 : 0.01), face + dir * 0.006));
    if (near) emit('mount', place(block(0.006, 0.06, 0.06), x, deckY - r * 1.5 - 0.03, face + dir * 0.03));
  }
  // and the top rail's ends into the plate: a bracket each side
  for (const x of [xi0, xi1]) emit('mount', place(block(0.05, 0.07, 0.012), x, top, face + dir * 0.006));

  // ---- tie-down loops on the top rail (the crew's lashing points) ----
  if (near && style !== 'rod') {
    const n = Math.max(2, Math.round((xi1 - xi0) / 0.55));
    for (let i = 1; i < n; i++) {
      const x = xi0 + (xi1 - xi0) * i / n;
      emit('tie', place(new THREE.TorusGeometry(0.022, 0.0045, 4, 8).toNonIndexed(), x, top - 0.026, zb - dir * r * 1.2));
    }
  }

  const inset = r * 2 + 0.004;
  return {
    inner: { x0: x0 + inset, x1: x1 - inset, z0: Math.min(face, back) + (dir < 0 ? inset : 0.004),
      z1: Math.max(face, back) - (dir > 0 ? inset : 0.004), floor },
    posts,
  };
}
