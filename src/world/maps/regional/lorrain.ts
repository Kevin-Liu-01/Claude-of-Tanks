// src/world/maps/regional/lorrain.ts — the Lorraine kit (Amberford: a walled market town on the Moselle between Metz and
// Pont-à-Mousson, autumn 1944). The maison lorraine of the village street: a deep house under one low roof of canal
// tiles whose ridge runs along the street, its long eaves front to the road in two or three bays — the dwelling's door
// and windows, the barn's great segmental-arched cart door (porte charretière) in dressed stone, the stable's door —
// rubble walls rendered in ochre and cream lime (crépi) with the golden Jaumont limestone of Metz at the door and window
// surrounds and the corner quoins, plank shutters in grey-green, brown or blue-grey, iron tie anchors on the front; the
// barns (granges) with their arched doors; the church with its west tower under a slate spire and buttressed nave; the
// mairie-école with its clock and bell-cote; the covered market hall on stone piers; the arcaded houses of the square; a
// round tower of the town wall; the bakehouse and the woodshed; shelled houses with their roofs gone.
import {
  PartSink, faceBox, facePoint, pick, rgb, shade, UV_MEMBER,
  type EmitOptions, type Face, type RegionalBucket, type RegionalParts, type Rgb, type Vec3,
} from './geometry.ts';
import {
  buildHouse, closeGables, emitRoof, holedFace, recordBody, roofGeometry, storeyFaces, wallPolygon, windowRhythm,
  type HouseDialect, type Opening, type RoofGeometry, type RoofPatch, type RoofSpec,
} from './house.ts';
import { archGlazing, archHead, pediment } from './sarajevoParts.ts';
import { orientedPrism } from './millWorks.ts';
import { doorUnit, windowUnit, type WindowStyle } from './openings.ts';
import { bench, wallLantern, woodpile } from './dressing.ts';
import { openShed } from './outbuildings.ts';
import type { ArchitectureStyle, RegionalBuildContext, RegionalBuilder } from './types.ts';
import { hallStalls, timberHalle, type HalleSpec } from './marketHall.ts';
import { drawWorldFlag } from '../../worldFlags.ts';

/** Shutters: the Lorraine grey-green, pale grey, brown, blue-grey, an oxblood, a sage. */
const SHUTTERS: readonly Rgb[] = [0x7a8a78, 0xa4a69e, 0x6a5040, 0x6a7e8e, 0x7a3a30, 0x8a9a7a].map(rgb);
/** House doors and cart doors: oak, a green, a grey-blue, the barn's ochre and red. */
const DOORS: readonly Rgb[] = [0x5e4632, 0x3f5a46, 0x55687a, 0x8a6a3a, 0x7a3a2c].map(rgb);
const FRAME = rgb(0xd6d2c6), IRON = rgb(0x1e1e1e), SLATE = rgb(0x4a5058), PLANK = rgb(0x6e5440), CHAR = rgb(0x2a2622);
const BRONZE = rgb(0x6a5a3a);

const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));
function uvOffset(ctx: RegionalBuildContext): [number, number] {
  return [ctx.rng() * 7.31, ctx.rng() * 5.17];
}

/**
 * The base geometry's measured footprint (ctx.bounds; the plot where it is empty). The coordinator's rule (2026-10-05,
 * Titan's pacing bisect: a kit barn short of its base opened a lane between two buildings): a kit building's main body
 * fills it.
 */
interface Footprint { x0: number; x1: number; z0: number; z1: number; w: number; d: number; cx: number; cz: number }
function footprint(ctx: RegionalBuildContext): Footprint {
  const b = ctx.bounds;
  const ok = Number.isFinite(b.minX) && Number.isFinite(b.maxX) && b.maxX - b.minX > 0.5 && b.maxZ - b.minZ > 0.5;
  const x0 = ok ? b.minX : -ctx.info.w / 2, x1 = ok ? b.maxX : ctx.info.w / 2;
  const z0 = ok ? b.minZ : -ctx.info.d / 2, z1 = ok ? b.maxZ : ctx.info.d / 2;
  return { x0, x1, z0, z1, w: x1 - x0, d: z1 - z0, cx: (x0 + x1) / 2, cz: (z0 + z1) / 2 };
}
/** Emit a body centred on the footprint, its local z along the long side (turned a quarter on a lot longer in x: its
 * local -x then faces the lot's +z); `body` gets the frame's across (W) and along (D) sizes. */
function onLot(sink: PartSink, fp: Footprint, body: (W: number, D: number) => void, turn = fp.w > fp.d + 0.5): void {
  if (turn) sink.placed(Math.PI / 2, fp.cx, 0, fp.cz, () => body(fp.d, fp.w));
  else sink.placed(0, fp.cx, 0, fp.cz, () => body(fp.w, fp.d));
}

interface LorrainState {
  rng: () => number;
  look: () => number;
  shutter: Rgb;
  door: Rgb;
  window: WindowStyle;
  litShare: number;
  /** the render family of the house (the plan's wall pick: ochre, rose or grey crépi) */
  wall: RegionalBucket;
}

function stateFor(ctx: RegionalBuildContext): LorrainState {
  const rng = ctx.rng;
  const shutter = pick(rng, SHUTTERS);
  const wall: RegionalBucket = ctx.wallBucket === 'plaster2' || ctx.wallBucket === 'plaster3' ? ctx.wallBucket : 'plaster';
  return {
    rng, look: ctx.variant, shutter, door: pick(rng, DOORS), wall,
    window: {
      frame: FRAME, frameWidth: 0.06, frameOut: 0.05, bars: 'six',
      // the dressed Jaumont surround: jambs, a deeper lintel, the sill
      surround: { bucket: 'stone', width: 0.17, out: 0.05, lintel: 0.24 }, sill: { bucket: 'stone', out: 0.1 },
      shutters: { colour: shade(shutter, 0.86 + rng() * 0.26), kind: rng() < 0.7 ? 'plank' : 'louvred', closed: 0.22 },
    },
    litShare: 0.4,
  };
}

/**
 * The porte charretière: two plank leaves at the back of the reveal (structural: the barn is closed to a hull), their
 * battens, the iron strap hinges, and in one leaf the wicket (the props census, 2026-10-14: "cartDoor without the
 * painted wicket"): a door of its own framed in the leaf's boards, its stiles and rails standing out of the leaf, its
 * leaf set back inside them, its own hinges and ring; the battens stop at its frame. The dressed stone surround with its
 * segmental arch read by springers and a keystone.
 */
function cartDoor(sink: PartSink, face: Face, u: number, y: number, w: number, h: number, colour: Rgb): void {
  const r = sink.recess, go = r > 0 ? -r + 0.04 : 0.02;
  const fine = { decor: true, fine: true } as const;
  // the wicket: in the left leaf, off its meeting stile, its sill rail a hand above the threshold
  const ww = Math.min(0.78, w / 2 - 0.34), wh = Math.min(1.85, h - 0.6), wu = u - w / 4 + 0.06, wy = y + 0.22;
  const frameT = 0.07, front = go + 0.03;
  for (const side of [-1, 1]) {
    const cu = u + side * w / 4, leafW = w / 2 - 0.02;
    faceBox(sink, 'structureWood', face, cu, y + h / 2, go, leafW, h, 0.06, { colour, uv: UV_MEMBER });
    for (const t of [0.15, 0.5, 0.85]) {
      const by = y + h * t;
      // the battens run across the leaf, and in the wicket's leaf they stop at its frame
      const spans: Array<[number, number]> = side < 0 && by > wy - 0.05 && by < wy + wh + 0.05
        ? [[cu - leafW / 2 + 0.06, wu - ww / 2 - frameT], [wu + ww / 2 + frameT, cu + leafW / 2 - 0.06]] : [[cu - leafW / 2 + 0.06, cu + leafW / 2 - 0.06]];
      for (const [a, b] of spans) {
        if (b - a > 0.08) faceBox(sink, 'structureWood', face, (a + b) / 2, by, go + 0.045, b - a, 0.1, 0.03, { colour: shade(colour, 0.82), ...fine });
      }
      // the strap hinge from the leaf's outer edge, its knuckle at the jamb
      const edge = cu + side * leafW / 2;
      faceBox(sink, 'structureMetal', face, edge - side * 0.36, by + 0.075, go + 0.034, 0.7, 0.05, 0.012, { colour: IRON, ...fine });
      sink.cylinder('structureMetal', facePoint(face, edge - side * 0.02, by + 0.02, go + 0.035), 'y', 0.12, 0.022, 6, { colour: IRON, ...fine });
    }
  }
  // the wicket's frame (stiles, head rail, sill rail) out of the leaf, its own leaf set back inside it
  const wc = { colour: shade(colour, 0.9), decor: true, fineSides: true, uv: UV_MEMBER } as const;
  for (const side of [-1, 1]) faceBox(sink, 'structureWood', face, wu + side * (ww / 2 + frameT / 2), wy + wh / 2, front, frameT, wh + 2 * frameT, 0.03, wc);
  faceBox(sink, 'structureWood', face, wu, wy + wh + frameT / 2, front, ww, frameT, 0.03, wc);
  faceBox(sink, 'structureWood', face, wu, wy - frameT / 2, front + 0.005, ww, frameT, 0.04, wc);
  faceBox(sink, 'structureWood', face, wu, wy + wh / 2, go + 0.036, ww - 0.01, wh - 0.01, 0.012, { colour: shade(colour, 1.06), decor: true, uv: UV_MEMBER });
  // its two hinges and its ring
  for (const t of [0.2, 0.8]) faceBox(sink, 'structureMetal', face, wu - ww / 2 + 0.17, wy + wh * t, go + 0.046, 0.3, 0.04, 0.01, { colour: IRON, ...fine });
  // (the r2 sweep: the ring was a dark disc on the leaf) the drop ring hung from its staple: a loop of wrought iron
  {
    const ru = wu + ww / 2 - 0.12, ry = wy + wh * 0.52, ro = go + 0.05, R = 0.05;
    faceBox(sink, 'structureMetal', face, ru, ry + R + 0.015, ro - 0.002, 0.03, 0.04, 0.025, { colour: IRON, ...fine });
    for (let k = 0; k < 8; k++) {
      const a0 = Math.PI * 2 * k / 8, a1 = Math.PI * 2 * (k + 1) / 8;
      sink.member('structureMetal', facePoint(face, ru + Math.sin(a0) * R, ry + Math.cos(a0) * R, ro), facePoint(face, ru + Math.sin(a1) * R, ry + Math.cos(a1) * R, ro),
        0.012, 0.012, face.out, { colour: IRON, ...fine, exposed: true }, 0);
    }
  }
  const fo = { decor: true, fineSides: true } as const;
  for (const side of [-1, 1]) faceBox(sink, 'stone', face, u + side * (w / 2 + 0.16), y + h / 2, 0.04, 0.32, h, 0.08, fo);
  // the arch: three voussoir blocks either side rising to the keystone, the spandrel stone above
  for (let k = 0; k < 3; k++) {
    for (const side of [-1, 1]) {
      const t = (k + 0.5) / 3, uu = u + side * (w / 2 + 0.12) * (1 - t * 0.85), yy = y + h + 0.12 + Math.sin(t * Math.PI / 2) * 0.32;
      faceBox(sink, 'stone', face, uu, yy, 0.045, w * 0.2, 0.3, 0.09, fo);
    }
  }
  faceBox(sink, 'stone', face, u, y + h + 0.48, 0.05, 0.36, 0.42, 0.1, fo);
}

/**
 * A bell-cote (the props census, 2026-10-14): a wall of dressed stone `2 halfW` wide and `depth` deep from `foot` to
 * `crest`, centred on x = cx in the plane z, pierced by a round-headed opening of half-width `r` from `sill` up — its
 * piers and its arch, open through — and the bell hung in the opening on its oak headstock, the clapper in its mouth.
 * Every face of the stone is structural (the piers and the arch are what a shell brings down); the bell is dressing.
 */
function bellCote(sink: PartSink, cx: number, foot: number, sill: number, z: number, halfW: number, r: number, crest: number, depth: number): void {
  const zf = z + depth / 2, zb = z - depth / 2, spring = Math.max(sill + 0.5, crest - r - 0.3);
  // the base under the opening and the two piers up to the springing
  sink.span('stone', cx - halfW, foot, zb, cx + halfW, sill, zf);
  sink.span('stone', cx - halfW, sill, zb, cx - r, spring, zf);
  sink.span('stone', cx + r, sill, zb, cx + halfW, spring, zf);
  // the arch: the wall over the springing, its front and back faces fanned from their top corners round the intrados,
  // the soffit under it, the outer sides and the top
  const n = 8, arc: Array<[number, number]> = [];
  for (let k = 0; k <= n; k++) { const t = Math.PI * (1 - k / n); arc.push([cx + r * Math.cos(t), spring + r * Math.sin(t)]); }
  const half = (from: number, to: number, corner: [number, number], side: [number, number], lead: Array<[number, number]>): void => {
    const ring: Array<[number, number]> = [side, ...lead, ...arc.slice(from, to + 1), [cx, crest]];
    for (let k = 0; k + 1 < ring.length; k++) {
      const a = ring[k], b = ring[k + 1];
      const left = corner[0] < cx;
      const tri = (zz: number, front: boolean): Vec3[] => {
        const pts: Vec3[] = [[corner[0], corner[1], zz], [a[0], a[1], zz], [b[0], b[1], zz]];
        // the left half's ring runs counter-clockwise seen from the front; the right half's the other way round
        return front === left ? pts : pts.reverse();
      };
      sink.polygon('stone', tri(zf, true));
      sink.polygon('stone', tri(zb, false));
    }
  };
  half(0, n / 2, [cx - halfW, crest], [cx - halfW, spring], []);
  const right = arc.slice(n / 2).reverse();
  {
    // the right half mirrors the left: its ring from the outer side round the arch back to the crown
    const ring: Array<[number, number]> = [[cx + halfW, spring], [cx + r, spring], ...right.slice(1), [cx, crest]];
    for (let k = 0; k + 1 < ring.length; k++) {
      const a = ring[k], b = ring[k + 1], c: [number, number] = [cx + halfW, crest];
      sink.polygon('stone', [[c[0], c[1], zf], [b[0], b[1], zf], [a[0], a[1], zf]]);
      sink.polygon('stone', [[c[0], c[1], zb], [a[0], a[1], zb], [b[0], b[1], zb]]);
    }
  }
  for (let k = 0; k < n; k++) {
    const [ax, ay] = arc[k], [bx, by] = arc[k + 1];
    sink.quad('stone', [ax, ay, zb], [bx, by, zb], [bx, by, zf], [ax, ay, zf], { shade: 0.72 });
  }
  sink.quad('stone', [cx - halfW, spring, zb], [cx - halfW, spring, zf], [cx - halfW, crest, zf], [cx - halfW, crest, zb]);
  sink.quad('stone', [cx + halfW, spring, zf], [cx + halfW, spring, zb], [cx + halfW, crest, zb], [cx + halfW, crest, zf]);
  sink.quad('stone', [cx - halfW, crest, zf], [cx + halfW, crest, zf], [cx + halfW, crest, zb], [cx - halfW, crest, zb]);
  // the headstock across the opening, seated in the piers, the bell hung from it, its lip and its clapper
  const hy = spring + r * 0.35, bellH = Math.min(0.46, hy - sill - 0.12), mouth = Math.min(r - 0.06, bellH * 0.62);
  sink.span('structureWood', cx - r - 0.06, hy, z - 0.07, cx + r + 0.06, hy + 0.13, z + 0.07, { colour: rgb(0x4a3a2c), decor: true });
  sink.cylinder('structureMetal', [cx, hy - 0.06, z], 'y', 0.06, 0.035, 6, { colour: IRON, decor: true });
  sink.cylinder('structureMetal', [cx, hy - 0.06 - bellH, z], 'y', bellH, mouth, 10, { colour: BRONZE, decor: true }, mouth * 0.52);
  sink.cylinder('structureMetal', [cx, hy - 0.06 - bellH - 0.04, z], 'y', 0.05, mouth + 0.025, 10, { colour: shade(BRONZE, 0.85), decor: true }, mouth + 0.01, false);
  sink.cylinder('structureMetal', [cx, hy - 0.06 - bellH - 0.1, z], 'y', 0.09, 0.045, 6, { colour: IRON, decor: true });
}

function dialect(st: LorrainState): HouseDialect {
  return {
    window: (sink, face, o, y0) => windowUnit(sink, face, o.u, y0 + o.y0, o.w, o.h,
      o.kind === 'loft' ? { ...st.window, shutters: null, bars: 'none', surround: { bucket: 'stone', width: 0.12, out: 0.04 } } : st.window,
      st.rng, o.kind === 'loft' ? 0 : st.litShare),
    door: (sink, face, o, y0, frame) => {
      if (o.kind === 'gate') { cartDoor(sink, face, o.u, y0 + o.y0, o.w, o.h, shade(st.door, 0.92)); return; }
      const shop = o.kind === 'shopfront';
      doorUnit(sink, face, o.u, y0 + o.y0, o.w, o.h, {
        leaf: st.door, frame: { bucket: 'stone', width: 0.2, out: 0.06, arch: !shop && o.w >= 1.05 }, transom: shop || o.w >= 1.05,
        steps: { bucket: 'stone' }, leafKind: shop ? 'glazed' : 'panel',
      }, frame.floors[o.storey] + o.y0);
    },
  };
}

/** The canal-tile roof of the Lorraine plain: low, its eaves barely past the wall, the round ridge of tiles. */
const canal = (pitch: number, eave = 0.32, verge = 0.18): RoofSpec =>
  ({ kind: 'gable', pitchDeg: pitch, eave, verge, thickness: 0.16, bucket: 'roof', ridge: 'round' });

/** The dressed stone quoins at a body's four corners, long and short stones in turn (dressing). */
function quoins(sink: PartSink, b: { x0: number; x1: number; z0: number; z1: number }, y0: number, y1: number, step = 0.42): void {
  for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const) {
    const x = sx > 0 ? b.x1 : b.x0, z = sz > 0 ? b.z1 : b.z0, long = step > 0.5 ? 0.66 : 0.52;
    let k = 0;
    for (let y = y0; y < y1 - 0.2; y += step, k++) {
      const lx = k % 2 ? 0.28 : long, lz = k % 2 ? long : 0.28, top = Math.min(y1, y + step - 0.02);
      sink.quoin('stone', x - sx * lx, y, z - sz * lz, x + sx * 0.04, top, z + sz * 0.04, sx, sz, { decor: true });
    }
  }
}

/** The iron tie anchors (ancres) on a front at a floor's height: an S of flat bar over each joist end (dressing). */
function anchors(sink: PartSink, face: Face, y: number, us: readonly number[]): void {
  for (const u of us) {
    faceBox(sink, 'structureMetal', face, u, y + 0.16, 0.025, 0.05, 0.36, 0.03, { colour: IRON, decor: true, fine: true });
    for (const s of [-1, 1]) faceBox(sink, 'structureMetal', face, u + s * 0.1, y + 0.16 + s * 0.17, 0.025, 0.2, 0.05, 0.03, { colour: IRON, decor: true, fine: true });
  }
}

/** A quad wound to face `want` (any vector with a positive dot on its outward normal; dome-detail-275). */
function quadToward(sink: PartSink, bucket: RegionalBucket, a: Vec3, b: Vec3, c: Vec3, d: Vec3, want: Vec3, opts: EmitOptions): void {
  const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = d[0] - a[0], vy = d[1] - a[1], vz = d[2] - a[2];
  const n = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
  if (n[0] * want[0] + n[1] * want[1] + n[2] * want[2] >= 0) sink.quad(bucket, a, b, c, d, opts);
  else sink.quad(bucket, d, c, b, a, opts);
}

/** A planar polygon wound to face `want` (dome-detail-275). */
function polyToward(sink: PartSink, bucket: RegionalBucket, pts: Vec3[], want: Vec3, opts: EmitOptions): void {
  const [a, b, c] = pts;
  const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
  const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
  sink.polygon(bucket, n[0] * want[0] + n[1] * want[1] + n[2] * want[2] >= 0 ? pts : [...pts].reverse(), opts);
}

/** The canal tiles' course up the slope (m) and the cover rows' pitch across it (dome-detail-275). */
const CANAL_COURSE = 0.42, CANAL_ROW = 0.25;

/**
 * The canal tiles of a gable roof (dome-detail-275; the work list: "a smooth roof"; the roof bar: "roofs in courses, in
 * relief"), laid on its slab in the house's roof frame (house.ts roofGeometry: the ridge along z): on each slope the
 * cover tiles' rows down from the ridge's mortar to the eave, every row laid in two to four runs of courses, each run a
 * half-round flaring to the lap at its foot, where it stands a finger proud of the run below; the rows' mouths open at
 * the eave, dark in their hollow; each run its own tone of the fired clay, the eave's courses darker with the wet, now
 * and then a cover tile slipped and the channel bare under it. Dressing: the slab keeps the collision. Over the war's
 * stripped patch (`patch`, house.ts HouseFrame.roofPatch) the rows crossing it stop at its edge, each broken off a hand
 * further or shorter than its neighbours, so the hole reads open with the battens in it.
 */
function canalTiles(sink: PartSink, rg: RoofGeometry, roof: RoofSpec, look: () => number, row = CANAL_ROW, patch: RoofPatch | null = null): void {
  if (rg.kind !== 'gable') return;
  const cosP = 1 / Math.hypot(1, rg.tanP), sinP = rg.tanP * cosP, xe = rg.s + roof.eave;
  const yEave = rg.ridgeY + roof.thickness / cosP - xe * rg.tanP;
  const D = rg.halfD + roof.verge - 0.06, rows = Math.max(3, Math.floor(2 * D / row)), pitch = 2 * D / rows;
  const r = Math.min(0.085, pitch * 0.34), L = (xe - 0.14) / cosP, segs = 3;
  for (const side of [1, -1] as const) {
    const up: Vec3 = [-side * cosP, sinP, 0], n: Vec3 = [side * sinP, cosP, 0], down: Vec3 = [side * cosP, -sinP, 0];
    const P = (v: number, h: number, z: number): Vec3 => [side * xe + up[0] * v + n[0] * h, yEave + up[1] * v + n[1] * h, z];
    const uv = { kind: 'plane' as const, origin: P(0, 0, 0), u: [0, 0, 1] as Vec3, v: down };
    const ring = (v: number, z: number, rr: number, lift: number): Vec3[] =>
      Array.from({ length: segs + 1 }, (_, i) => P(v, lift + Math.sin(Math.PI * i / segs) * rr * 0.8, z + Math.cos(Math.PI * i / segs) * rr));
    const cap = (v: number, z: number, lo: Vec3[], lift: number, want: Vec3, o: EmitOptions): void => {
      const base = P(v, lift, z);
      for (let i = 1; i < segs; i++) polyToward(sink, 'roof', [base, lo[i], lo[i + 1]], want, o);
    };
    for (let k = 0; k < rows; k++) {
      const z = -D + (k + 0.5) * pitch;
      // the row's runs: breaks at course lines, each run at least four courses
      const courses = Math.max(1, Math.floor(L / CANAL_COURSE)), cuts = [0];
      for (let c = 4 + Math.floor(look() * 3); c < courses - 3; c += 4 + Math.floor(look() * 4)) cuts.push(c * CANAL_COURSE);
      cuts.push(L);
      // (dome-detail-275) the stripped patch across this row: its run up the slope (from the eave's edge) kept open, the
      // tiles broken off a little short of it, ragged row to row
      let hole: [number, number] | null = null;
      if (patch && patch.side === side && z + r > patch.z0 && z - r < patch.z1) {
        hole = [(xe - patch.x1) / cosP - 0.02 - look() * 0.12, (xe - patch.x0) / cosP + 0.02 + look() * 0.14];
      }
      for (let j = 0; j + 1 < cuts.length; j++) {
        const v0 = cuts[j] - (j ? 0.06 : 0), v1 = cuts[j + 1];
        if (j && look() < 0.03) continue;
        const o: EmitOptions = { decor: true, uv, shade: (j === 0 ? 0.74 : 0.84) + look() * 0.24 };
        // the run flares from its lap at v0 to the plain tile at v1; a piece of it is a stretch of that
        const at = (v: number): Vec3[] => { const t = (v - v0) / (v1 - v0); return ring(v, z, r * (1.12 - 0.12 * t), 0.012 * (1 - t)); };
        const lift = (v: number): number => 0.012 * (1 - (v - v0) / (v1 - v0));
        const pieces: Array<[number, number]> = hole ? [[v0, Math.min(v1, hole[0])], [Math.max(v0, hole[1]), v1]] : [[v0, v1]];
        for (const [a0, a1] of pieces) {
          if (a1 - a0 < 0.1) continue;
          const lo = at(a0), hi = at(a1);
          for (let i = 0; i < segs; i++) {
            const a = Math.PI * (i + 0.5) / segs;
            quadToward(sink, 'roof', lo[i], lo[i + 1], hi[i + 1], hi[i], [n[0] * Math.sin(a), n[1] * Math.sin(a), Math.cos(a)], o);
          }
          // the run's foot: at the eave the tile's mouth, dark in its hollow; up the slope its lap over the run below;
          // at the hole's upper edge the tile's broken end
          cap(a0, z, lo, lift(a0), down, { ...o, shade: a0 > v0 ? 0.6 : j === 0 ? 0.5 : 0.72 });
          if (j + 2 === cuts.length || a1 < v1) cap(a1, z, hi, lift(a1), up, a1 < v1 ? { ...o, shade: 0.6 } : o);
        }
      }
    }
  }
}

/**
 * A round-headed light (dome-detail-275): the unit in the rectangle under the head, its glazing in the head, the dressed
 * jambs of Jaumont stone up to the springing and the ring of voussoirs round the head (the house cuts the head through
 * the wall: Opening.arch).
 */
function archedLight(sink: PartSink, face: Face, o: Opening, y0: number, style: WindowStyle, rng: () => number, lit: number, ring = 0.17): void {
  const y = y0 + o.y0, r = o.w / 2, spring = y + o.h;
  windowUnit(sink, face, o.u, y, o.w, o.h, { ...style, surround: null }, rng, lit);
  archGlazing(sink, face, o.u, spring, r, style.frame);
  for (const side of [-1, 1]) faceBox(sink, 'stone', face, o.u + side * (r + ring / 2), (y + spring) / 2, 0.015, ring, spring - y, 0.03, { decor: true, fineSides: true });
  archHead(sink, face, o.u, spring, r, 'stone', ring, 7);
}

/**
 * A stepped buttress (dome-detail-275), built out along +x from a wall at x = 0 in its own frame, `half` either side of
 * z = 0: from `foot` its `stages` of [depth out of the wall, top], each a hand narrower than the one under it, each
 * offset weathered back to the next in a sloped cap of dressed stone, the last back to the wall. The stages solid.
 */
function buttress(sink: PartSink, half: number, stages: ReadonlyArray<readonly [number, number]>, foot = -0.3): void {
  let y = foot;
  stages.forEach(([d, top], i) => {
    const h = half - i * 0.04, next = i + 1 < stages.length ? stages[i + 1][0] : 0;
    sink.span('stone', -0.02, y, -h, d, top, h);
    orientedPrism(sink, 'stone', [[next, top, -h], [d, top, -h], [next, top + (d - next) * 0.85, -h]], [0, 0, 1], 2 * h, { decor: true, shade: 0.9 });
    y = top;
  });
}

/** The Jaumont cornice under an eave (dome-detail-275): a moulded course in two steps along a face, `w` long. */
function cornice(sink: PartSink, face: Face, y: number, w: number, out = 0.16): void {
  faceBox(sink, 'stone', face, 0, y - 0.09, out / 2, w + 2 * out, 0.18, out, { decor: true, shadow: true });
  faceBox(sink, 'stone', face, 0, y - 0.25, out / 4, w + out, 0.14, out / 2, { decor: true });
}

interface HouseOpts {
  /** the street front's bays, left to right: the dwelling, the barn's cart door, the stable */
  bays: ReadonlyArray<'logis' | 'cart' | 'stable' | 'shop'>;
  storeys: number;
  /** a café or shop: the ground floor's front glazed, a painted fascia over it */
  fascia?: Rgb;
}

/**
 * The maison lorraine: one body under a low canal-tile roof whose ridge runs along the street, its eaves front to the
 * street (the plot's +z) in bays; built in a frame turned a quarter, so the front is the house's left face. Quoins,
 * tie anchors, a woodpile and a bench on the front; a stack on the ridge.
 */
function maison(ctx: RegionalBuildContext, opts: HouseOpts): RegionalParts {
  const sink = new PartSink(uvOffset(ctx));
  const st = stateFor(ctx), rng = st.rng, look = st.look;
  // the front runs along the lot's +z side (its w), the house deep behind it (its d): a Lorraine house is often deeper
  // than its frontage, its low roof spanning the whole depth; walls and plinth fill the base footprint
  const fp = footprint(ctx);
  const F = Math.max(4.4, fp.w - 0.1), Dp = Math.max(4.4, fp.d - 0.1);
  const floorH = [2.85 + rng() * 0.2, 2.6 + rng() * 0.15, 2.5];
  const storeys = Array.from({ length: opts.storeys }, (_, i) => ({ h: floorH[Math.min(i, 2)], wall: st.wall }));
  // bay widths along the front: a dwelling bay 3.6–4.4 m, a cart bay 3.8–4.4, a stable bay 2.6, a shop 4.4; scaled to F
  const want = opts.bays.map((b) => (b === 'logis' ? 4.0 : b === 'cart' ? 4.2 : b === 'shop' ? 4.4 : 2.6));
  const scale = F / want.reduce((a, b) => a + b, 0);
  const openings: Opening[] = [];
  let u = -F / 2;
  const front: 'left' = 'left';
  const anchorsAt: number[] = [];
  opts.bays.forEach((bay, i) => {
    const bw = want[i] * scale, c = u + bw / 2;
    if (bay === 'logis') {
      openings.push({ face: front, storey: 0, kind: 'door', u: c - bw * 0.22, w: 0.98, y0: 0, h: 2.15 });
      openings.push({ face: front, storey: 0, kind: 'window', u: c + bw * 0.2, w: 0.95, y0: 0.85, h: 1.4 });
      for (let s = 1; s < opts.storeys; s++) for (const du of [-bw * 0.22, bw * 0.2]) openings.push({ face: front, storey: s, kind: 'window', u: c + du, w: 0.9, y0: 0.75, h: 1.3 });
      anchorsAt.push(c);
    } else if (bay === 'cart') {
      openings.push({ face: front, storey: 0, kind: 'gate', u: c, w: Math.min(3.2, bw - 0.9), y0: 0, h: 2.95 });
      // the hay loft's hatch above it (the gerbière)
      if (opts.storeys > 1) openings.push({ face: front, storey: opts.storeys - 1, kind: 'loft', u: c, w: 1.0, y0: 0.6, h: 1.0 });
    } else if (bay === 'stable') {
      openings.push({ face: front, storey: 0, kind: 'door', u: c - 0.35, w: 1.0, y0: 0, h: 2.0 });
      openings.push({ face: front, storey: 0, kind: 'loft', u: c + 0.65, w: 0.55, y0: 1.3, h: 0.6 });
    } else {
      openings.push({ face: front, storey: 0, kind: 'shopfront', u: c, w: Math.min(3.4, bw - 0.8), y0: 0, h: 2.6 });
      for (let s = 1; s < opts.storeys; s++) for (const du of [-bw * 0.25, bw * 0.25]) openings.push({ face: front, storey: s, kind: 'window', u: c + du, w: 0.9, y0: 0.75, h: 1.3 });
    }
    u += bw;
  });
  // the back to the garden: a door and a few windows; the gables: one window a storey, the attic vent
  openings.push({ face: 'right', storey: 0, kind: 'door', u: -F * 0.25, w: 0.95, y0: 0, h: 2.0 });
  for (const o of windowRhythm('right', 0, F, { w: 0.8, h: 1.1, sill: 1.0, spacing: 3.2, margin: 1.3, avoid: [[-F * 0.25 - 0.8, -F * 0.25 + 0.8]], max: 3 })) openings.push(o);
  for (let s = 1; s < opts.storeys; s++) for (const o of windowRhythm('right', s, F, { w: 0.8, h: 1.1, sill: 0.8, spacing: 3.2, margin: 1.3, max: 3 })) openings.push(o);
  for (const face of ['front', 'back'] as const) if (rng() < 0.7) openings.push({ face, storey: 0, kind: 'window', u: (rng() - 0.5) * Dp * 0.4, w: 0.75, y0: 1.0, h: 1.05 });
  const pitch = 23 + rng() * 5;
  // (dome-detail-275: the gables were blank planes) the attic's lights in each gable, one or a pair, under the rakes
  const attic: Array<{ u0: number; u1: number; y0: number; y1: number }> = [];
  const atticOf = (poly: Array<[number, number]>) => {
    if (attic.length) return attic;
    const eave = poly[0][1], ridge = Math.max(...poly.map(([, y]) => y)), half = Math.max(...poly.map(([u]) => Math.abs(u))), tan = (ridge - eave) / half;
    for (const u of half > 5 ? [-half * 0.3, half * 0.3] : [0]) {
      const y0 = eave + 0.45;
      if (y0 + 0.8 < ridge - (Math.abs(u) + 0.3) * tan - 0.3) attic.push({ u0: u - 0.3, u1: u + 0.3, y0, y1: y0 + 0.8 });
    }
    return attic;
  };
  {
    // built a quarter turned: the house's ridge (its z) runs along the street, its left face is the front (the lot's +z)
    sink.placed(Math.PI / 2, fp.cx, 0, fp.cz, () => {
      const frame = buildHouse(sink, {
        w: Dp, d: F, plinth: { h: 0.35, out: 0.05, bucket: 'stone' }, storeys, roof: canal(pitch), gableBucket: st.wall, openings,
        chimneys: [{ x: (rng() - 0.5) * 0.8, z: F * (rng() < 0.5 ? -0.22 : 0.22), sx: 0.6, sz: 0.6, above: 0.8, bucket: st.wall, cap: 'slab' }],
        gutters: { colour: rgb(0x6a6e6c) }, verge: null, reveal: 0.26,
      }, { ...dialect(st), gableOpenings: (_face, poly) => atticOf(poly) });
      const b = frame.bodies[0];
      quoins(sink, b, 0.35, frame.eaveY);
      // (dome-detail-275) the canal tiles in their courses; the Jaumont cornice under the eaves front and back; the attic's
      // lights in their dressed frames, set back in the gables' reveals
      canalTiles(sink, frame.roof, frame.spec.roof, look, CANAL_ROW, frame.roofPatch);
      for (const g of [frame.faces.left, frame.faces.right]) cornice(sink, g, frame.eaveY, F, 0.14);
      const loft: WindowStyle = { ...st.window, shutters: null, bars: 'two', surround: { bucket: 'stone', width: 0.13, out: 0.04 }, sill: { bucket: 'stone', out: 0.07 } };
      sink.recess = frame.gableReveal;
      try {
        for (const g of [frame.faces.front, frame.faces.back]) for (const h of attic) windowUnit(sink, g, (h.u0 + h.u1) / 2, h.y0, h.u1 - h.u0, h.y1 - h.y0, loft, look, 0);
      } finally { sink.recess = 0; }
      const f = frame.faces.left;
      if (opts.storeys > 1) anchors(sink, f, frame.floors[1] - 0.1, anchorsAt.flatMap((c) => [c - 1.0, c + 1.0]));
      if (opts.fascia) {
        // the café's or shop's painted fascia board over its front, a lantern by the door
        faceBox(sink, 'structureWood', f, 0, frame.floors[1] - 0.32, 0.06, F * 0.62, 0.42, 0.06, { colour: opts.fascia, decor: true });
        // (building-integrity: the lantern by the door hung over the shop window's opening, 13 cm off any wall: it goes
        // where the front is solid at its height)
        if (look() < 0.8) {
          const solid = (u: number): boolean => !openings.some((o) => o.face === 'left' && o.storey === 0 && Math.abs(u - o.u) < o.w / 2 + 0.35
            && 2.5 > o.y0 - 0.4 && 2.5 < o.y0 + o.h + 0.6);
          const at = [-F * 0.34, F * 0.34, -F * 0.45, F * 0.45, -F * 0.2, F * 0.2].find(solid);
          if (at !== undefined) wallLantern(sink, f, at, 2.5);
        }
        // (dome-detail-275) the hanging sign (enseigne) out over the street on its wrought-iron arm at the shop's corner,
        // the scroll brace under it, the board hung square to the front on two rods
        {
          const u = -F / 2 + 0.62, y = frame.floors[1] + 0.32, P = (o: number, yy: number) => facePoint(f, u, yy, o);
          const iron = { colour: IRON, decor: true, exposed: true } as const;
          sink.member('structureMetal', P(-0.04, y), P(1.0, y), 0.05, 0.04, [0, 1, 0], iron, 0);
          sink.member('structureMetal', P(-0.04, y - 0.55), P(0.6, y - 0.02), 0.035, 0.03, [0, 1, 0], iron, 0);
          for (const o of [0.38, 0.9]) sink.member('structureMetal', P(o, y + 0.01), P(o, y - 0.15), 0.02, 0.02, f.u, { ...iron, fine: true }, 0);
          sink.member('structureWood', P(0.3, y - 0.39), P(0.98, y - 0.39), 0.5, 0.045, f.u, { colour: opts.fascia, decor: true, exposed: true }, 0);
          sink.member('structureWood', P(0.36, y - 0.39), P(0.92, y - 0.39), 0.3, 0.055, f.u, { colour: shade(rgb(0xd8ccaa), 0.85 + look() * 0.1), decor: true, fine: true }, 0);
        }
      }
      // the woodpile against the front by the barn and the bench under the dwelling's window (dressing)
      const cart = opts.bays.indexOf('cart');
      if (cart >= 0 && look() < 0.75) {
        const ws = want.slice(0, cart).reduce((a, w) => a + w * scale, -F / 2) + want[cart] * scale;
        if (ws + 1.9 < F / 2 - 0.3) woodpile(sink, f, ws + 0.2, ws + 1.9, 1.1 + look() * 0.4, look);
      }
      if (opts.bays[0] === 'logis' && look() < 0.6) bench(sink, f, -F / 2 + want[0] * scale * 0.7, 1.3, shade(PLANK, 0.9));
    });
  }
  return sink.finish();
}

/**
 * The grange: a deep barn under the long tile roof, the great arched cart door, a stable door, slit vents.
 * (dome-detail-275) Its canal tiles in their courses; the slits in dressed jambs, lintels and sills; the stone wheel guards
 * (bouteroues) at the cart doors' jambs; the hay door (gerbière) cut through the front gable, its plank leaves at the
 * back of the reveal and its hoist beam out under the verge with the pulley, the owl hole in the back gable; the tie
 * anchors along the street front.
 */
const grange: RegionalBuilder = (ctx) => {
  const sink = new PartSink(uvOffset(ctx));
  const st = stateFor(ctx), rng = st.rng, look = st.look;
  const fp = footprint(ctx);
  const F = Math.max(4.4, fp.w - 0.08), Dp = Math.max(4.4, fp.d - 0.08);
  const wall: RegionalBucket = rng() < 0.5 ? 'stone' : st.wall;
  const openings: Opening[] = [
    { face: 'left', storey: 0, kind: 'gate', u: -F * 0.12, w: Math.min(3.3, F * 0.3), y0: 0, h: 3.1 },
    { face: 'left', storey: 0, kind: 'door', u: F * 0.3, w: 1.0, y0: 0, h: 2.0 },
    { face: 'right', storey: 0, kind: 'gate', u: F * 0.12, w: Math.min(3.0, F * 0.28), y0: 0, h: 2.9 },
  ];
  for (const face of ['left', 'right'] as const) for (const uu of [-F * 0.38, F * 0.38]) openings.push({ face, storey: 0, kind: 'loft', u: uu, w: 0.18, y0: 1.6, h: 0.9 });
  // (dome-detail-275) the gables' openings: the hay door in the front one, the owl hole in the back one
  const holes = new Map<number, { u0: number; u1: number; y0: number; y1: number }>();
  const gableHoles = (face: Face, poly: Array<[number, number]>) => {
    const side = face.out[2] > 0 ? 1 : -1, eave = poly[0][1], rise = Math.max(...poly.map(([, y]) => y)) - eave;
    const tan = rise / Math.max(...poly.map(([u]) => Math.abs(u)));
    const hay = side > 0, hw = hay ? 0.55 : 0.18, y0 = eave + (hay ? 0.25 : 0.5), top = Math.min(y0 + (hay ? 1.3 : 0.42), eave + rise - (hw + 0.1) * tan - 0.3);
    if (top - y0 < (hay ? 0.8 : 0.3)) return [];
    const h = { u0: -hw, u1: hw, y0, y1: top };
    holes.set(side, h);
    return [h];
  };
  {
    sink.placed(Math.PI / 2, fp.cx, 0, fp.cz, () => {
      const frame = buildHouse(sink, {
        w: Dp, d: F, plinth: { h: 0.25, out: 0.04, bucket: 'stone' }, storeys: [{ h: 4.4 + rng() * 0.6, wall }], roof: canal(24 + rng() * 4, 0.35, 0.2),
        gableBucket: wall, openings, chimneys: [], gutters: null, verge: null, reveal: 0.3, spall: wall === 'stone' ? null : undefined,
      }, {
        ...dialect(st), gableOpenings: gableHoles,
        // the slit vents: the dark of the mow behind (dome-detail-275) in dressed jambs, the lintel and the sill
        window: (s, face, o, y0) => {
          const y = y0 + o.y0, ds = { decor: true, fineSides: true, tint: [1.06, 1.04, 1.0] as Rgb };
          faceBox(s, 'dark', face, o.u, y + o.h / 2, -s.recess + 0.01, o.w, o.h, 0.02, { decor: true });
          for (const sd of [-1, 1]) faceBox(s, 'stone', face, o.u + sd * (o.w / 2 + 0.08), y + o.h / 2, 0.02, 0.16, o.h + 0.2, 0.04, ds);
          faceBox(s, 'stone', face, o.u, y + o.h + 0.07, 0.025, o.w + 0.44, 0.14, 0.05, ds);
          faceBox(s, 'stone', face, o.u, y - 0.06, 0.03, o.w + 0.36, 0.12, 0.06, { decor: true });
        },
      });
      quoins(sink, frame.bodies[0], 0.25, frame.eaveY);
      // (dome-detail-275) the canal tiles in their courses
      canalTiles(sink, frame.roof, frame.spec.roof, look, CANAL_ROW, frame.roofPatch);
      const F2 = frame.faces;
      // the wheel guards at the cart doors' jambs, rounded posts of Jaumont stone a hand off the wall
      for (const o of openings) {
        if (o.kind !== 'gate') continue;
        const g = o.face === 'left' ? F2.left : F2.right;
        for (const sd of [-1, 1]) sink.cylinder('stone', facePoint(g, o.u + sd * (o.w / 2 + 0.16), -0.12, 0.2), 'y', 0.74, 0.17, 8, { decor: true }, 0.1);
      }
      // the tie anchors along the front over the slits
      anchors(sink, F2.left, 3.0, [-F * 0.38, F * 0.38]);
      const rg = frame.roof;
      sink.recess = frame.gableReveal;
      try {
        for (const [side, h] of holes) {
          const g = side > 0 ? F2.front : F2.back, uc = (h.u0 + h.u1) / 2, w = h.u1 - h.u0, ht = h.y1 - h.y0, back = -sink.recess + 0.03;
          // the opening's dressed frame on the gable: jambs, lintel, sill
          for (const sd of [-1, 1]) faceBox(sink, 'stone', g, uc + sd * (w / 2 + 0.09), h.y0 + ht / 2, 0.02, 0.18, ht + 0.2, 0.04, { decor: true, fineSides: true });
          faceBox(sink, 'stone', g, uc, h.y1 + 0.09, 0.025, w + 0.5, 0.18, 0.05, { decor: true, fineSides: true });
          faceBox(sink, 'stone', g, uc, h.y0 - 0.06, 0.04, w + 0.4, 0.12, 0.08, { decor: true });
          if (side < 0) { faceBox(sink, 'dark', g, uc, h.y0 + ht / 2, back - 0.02, w, ht, 0.02, { decor: true }); continue; }
          // the hay door's two plank leaves at the back of the reveal, their battens
          for (const sd of [-1, 1]) {
            faceBox(sink, 'structureWood', g, uc + sd * w / 4, h.y0 + ht / 2, back, w / 2 - 0.02, ht - 0.02, 0.05, { colour: shade(st.door, 0.86), decor: true, uv: UV_MEMBER });
            for (const t of [0.2, 0.8]) faceBox(sink, 'structureWood', g, uc + sd * w / 4, h.y0 + ht * t, back + 0.04, w / 2 - 0.1, 0.09, 0.03, { colour: shade(st.door, 0.74), decor: true, fine: true });
          }
          // the hoist beam out of the gable's head under the verge, its pulley hung from it
          const by = Math.min(rg.ridgeY - 0.35, h.y1 + 0.5), P = (o: number, yy: number) => facePoint(g, uc, yy, o);
          sink.member('structureWood', P(-0.25, by - 0.1), P(0.52, by - 0.1), 0.16, 0.16, [0, 1, 0], { colour: rgb(0x4a3a2c), decor: true, exposed: true }, 0);
          sink.member('structureMetal', P(0.42, by - 0.08), P(0.42, by - 0.26), 0.03, 0.03, g.u, { colour: IRON, decor: true, exposed: true }, 0);
          const ax = frameAxis(g.u), pc = P(0.42, by - 0.33), pulley: Vec3 = ax === 'x' ? [pc[0] - 0.025, pc[1], pc[2]] : [pc[0], pc[1], pc[2] - 0.025];
          sink.cylinder('structureMetal', pulley, ax, 0.05, 0.1, 10, { colour: IRON, decor: true });
          if (look() < 0.5) sink.member('structureWood', P(0.42, by - 0.4), P(0.42, h.y0 - 0.3), 0.02, 0.02, g.u, { colour: rgb(0x8a7a5a), decor: true, fine: true }, 0);
        }
      } finally { sink.recess = 0; }
    });
  }
  return sink.finish();
};

/** The axis a face's horizontal u runs along ('x' or 'z'; dome-detail-275). */
const frameAxis = (u: Vec3): 'x' | 'z' => (Math.abs(u[0]) > Math.abs(u[2]) ? 'x' : 'z');

/**
 * The village church: the nave of limestone under a steep tile roof with buttresses between tall round-headed windows,
 * the narrower choir at the east end, the west tower rising a storey past the ridge under a slate spire with its cross,
 * the belfry's louvred openings. The tower stands on the plot's +z end (its long axis).
 * (dome-detail-275, the work list: "plain nave walls under a flat roof slab with a faceted spire; no buttresses, cornice
 * or window surrounds") The Moselle village church as it stands: the nave's canal tiles in their courses and the
 * Jaumont cornice under its eaves, its tall lights round-headed in dressed jambs and voussoirs, one to a bay between
 * buttresses stepped in two offsets weathered back; the choir narrower and lower, buttressed at its east corners, its
 * light round-headed; the tower's corners chained in long and short stones, the west door in its classical frame of
 * pilasters, entablature and pediment, the cornice under the spire; the spire's slates in courses, its four lucarnes; a
 * few graves along the nave.
 */
const church: RegionalBuilder = (ctx) => {
  const sink = new PartSink(uvOffset(ctx));
  const st = stateFor(ctx), rng = st.rng, look = st.look;
  const fp = footprint(ctx);
  const wallH = 6.2 + rng() * 0.8;
  const arched: WindowStyle = { frame: rgb(0x5a5e5e), frameWidth: 0.06, frameOut: 0.04, bars: 'six', surround: { bucket: 'stone', width: 0.2, out: 0.06, lintel: 0.34 }, sill: { bucket: 'stone', out: 0.1 }, shutters: null };
  onLot(sink, fp, (Wl, Ll) => {
    // the buttresses (0.6 m) reach the lot's sides, the flat east end (chevet plat) of the choir and the tower its ends
    const W = Math.max(4.6, Wl - 1.3), L = Math.max(10, Ll - 0.1);
    // (dome-detail-275) the choir a bay narrower than the nave, its east end in from the lot's for its buttresses
    const T = clamp(W * 0.62, 3.6, 5.6), choirD = clamp(L * 0.2, 3.0, 6), choirW = Math.max(4.0, W - 1.2), east = 0.5;
    const naveD = L - T - choirD;
    const z0 = -L / 2, zc1 = z0 + choirD, zn1 = zc1 + naveD;
    // the nave
    sink.placed(0, 0, 0, (zc1 + zn1) / 2, () => {
      // (dome-detail-275) one round-headed light to each bay between the buttresses
      const nb = Math.max(2, Math.round(naveD / 3)), openings: Opening[] = [];
      for (const face of ['left', 'right'] as const) {
        for (let k = 0; k < nb; k++) openings.push({ face, storey: 0, kind: 'window', u: -naveD / 2 + naveD * (k + 0.5) / nb, w: 1.0, h: 2.4, y0: 2.4, arch: {} });
      }
      const frame = buildHouse(sink, {
        w: W, d: naveD, plinth: { h: 0.5, out: 0.08, bucket: 'stone' }, storeys: [{ h: wallH, wall: 'stone' }], roof: canal(42, 0.4, 0.15),
        gableBucket: 'stone', openings, chimneys: [], gutters: null, verge: null, reveal: 0.4, spall: null,
      }, { window: (s, face, o, y0) => archedLight(s, face, o, y0, arched, rng, 0.25), door: () => {} });
      // (dome-detail-275) the buttresses between the bays, stepped in two offsets and weathered back
      for (const sx of [-1, 1]) for (let k = 0; k <= nb; k++) {
        sink.placed(sx > 0 ? 0 : Math.PI, sx * W / 2, 0, -naveD / 2 + naveD * k / nb, () => buttress(sink, 0.32, [[0.62, wallH * 0.42], [0.4, wallH * 0.78]]));
      }
      // (dome-detail-275) the cornice under the eaves and the tiles in their courses
      for (const g of [frame.faces.left, frame.faces.right]) cornice(sink, g, frame.eaveY, naveD, 0.18);
      canalTiles(sink, frame.roof, frame.spec.roof, look, 0.3, frame.roofPatch);
      // (dome-detail-275) a few graves along the nave between its buttresses: a headstone, now and then an iron cross
      for (const sx of [-1, 1]) for (let k = 0; k < nb; k++) {
        if (look() < 0.45) continue;
        const z = -naveD / 2 + naveD * (k + 0.3 + look() * 0.4) / nb, x = sx * (W / 2 + 0.95), hgt = 0.6 + look() * 0.35;
        if (look() < 0.65) {
          sink.span('stone', x - 0.07, -0.2, z - 0.28, x + 0.07, hgt, z + 0.28, { decor: true, shade: 0.8 + look() * 0.2 });
          sink.span('stone', x - 0.09, hgt, z - 0.3, x + 0.09, hgt + 0.06, z + 0.3, { decor: true, fineSides: true });
        } else {
          sink.span('structureMetal', x - 0.02, -0.2, z - 0.02, x + 0.02, hgt + 0.3, z + 0.02, { colour: IRON, decor: true });
          sink.span('structureMetal', x - 0.02, hgt, z - 0.2, x + 0.02, hgt + 0.05, z + 0.2, { colour: IRON, decor: true });
        }
      }
      return frame;
    });
    // the choir, narrower and lower, its east window
    const cd = choirD - east;
    sink.placed(0, 0, 0, (z0 + east + zc1) / 2, () => {
      const cf = buildHouse(sink, {
        w: choirW, d: cd, plinth: { h: 0.5, out: 0.08, bucket: 'stone' }, storeys: [{ h: wallH - 0.9, wall: 'stone' }], roof: canal(42, 0.35, 0.12),
        gableBucket: 'stone', openings: [{ face: 'back', storey: 0, kind: 'window', u: 0, w: 1.1, y0: 2.0, h: 2.1, arch: {} }], chimneys: [], gutters: null, verge: null, reveal: 0.4, spall: null,
      }, { window: (s, face, o, y0) => archedLight(s, face, o, y0, arched, rng, 0.2), door: () => {} });
      // (dome-detail-275) its east corners buttressed both ways, its cornice and its tiles
      for (const sx of [-1, 1]) {
        sink.placed(Math.PI / 2, sx * (choirW / 2 - 0.34), 0, -cd / 2, () => buttress(sink, 0.3, [[0.48, (wallH - 0.9) * 0.45], [0.3, (wallH - 0.9) * 0.78]]));
        sink.placed(sx > 0 ? 0 : Math.PI, sx * choirW / 2, 0, -cd / 2 + 0.34, () => buttress(sink, 0.3, [[0.5, (wallH - 0.9) * 0.45], [0.32, (wallH - 0.9) * 0.78]]));
      }
      for (const g of [cf.faces.left, cf.faces.right]) cornice(sink, g, cf.eaveY, cd, 0.16);
      canalTiles(sink, cf.roof, cf.spec.roof, look, 0.3, cf.roofPatch);
    });
    // the west tower (the props census, 2026-10-14: "the church tower in courses with a spire crown"): a house body of
    // its own (its own plan, so the damage can read it apart from the nave) in three stages of dressed limestone parted
    // by string courses — the porch stage with its arched door cut into a deep reveal, the clock stage, the belfry with
    // its twin openings cut through every face, louvre boards in them and the bell behind — its cornice, and over it
    // the octagonal slate spire broached to the square, its cross and cockerel
    const tz = zn1 + T / 2 - 0.025, towerH = wallH + 8 + rng() * 3;
    const plinth = 0.5, belfryH = 3.4, porchH = clamp(wallH * 0.62, 3.6, 4.6);
    const clockH = Math.max(2.4, towerH - plinth - porchH - belfryH);
    const towerOpenings: Opening[] = [{ face: 'front', storey: 0, kind: 'door', u: 0, w: 1.5, y0: 0, h: 2.9 }];
    for (const face of ['front', 'right', 'back', 'left'] as const) {
      for (const du of [-T * 0.2, T * 0.2]) towerOpenings.push({ face, storey: 2, kind: 'loft', u: du, w: 0.62, y0: 0.7, h: 1.9 });
      if (face !== 'front' && face !== 'back') towerOpenings.push({ face, storey: 1, kind: 'window', u: 0, w: 0.22, y0: clockH * 0.4, h: 0.9 });
    }
    sink.placed(0, 0, 0, tz, () => {
      const tower = buildHouse(sink, {
        w: T, d: T + 0.05, plinth: { h: plinth, out: 0.1, bucket: 'stone' },
        storeys: [{ h: porchH, wall: 'stone' }, { h: clockH, wall: 'stone' }, { h: belfryH, wall: 'stone' }],
        roof: { kind: 'flat', pitchDeg: 0, eave: 0.16, verge: 0.16, thickness: 0.28, bucket: 'stone' },
        openings: towerOpenings, chimneys: [], gutters: null, verge: null, reveal: 0.45, spall: null, skirt: null,
      }, {
        // the belfry's openings: louvre boards across the reveal, sloped to shed the rain, the bell hung behind them;
        // the clock stage's slits
        window: (s2, face, o, y0) => {
          if (o.kind === 'loft') {
            louvres(s2, face, o.u, y0 + o.y0, o.w, o.h);
            return;
          }
          windowUnit(s2, face, o.u, y0 + o.y0, o.w, o.h, { ...arched, bars: 'none', surround: { bucket: 'stone', width: 0.12, out: 0.04 } }, rng, 0);
        },
        door: (s2, face, o, y0) => doorUnit(s2, face, o.u, y0 + o.y0, o.w, o.h, {
          leaf: st.door, frame: { bucket: 'stone', width: 0.28, out: 0.1, arch: true }, transom: false, steps: { bucket: 'stone' }, leafKind: 'plank',
        }, y0),
      });
      // the string courses between the stages and under the cornice
      const b = tower.bodies[0];
      // (259, the far-view census: 10 cm proud, the courses stood off the tower on their tops and undersides, fine
      // joinery hidden at range) whole at any range
      for (const y of [tower.floors[1], tower.floors[2]]) sink.span('stone', b.x0 - 0.1, y - 0.12, b.z0 - 0.1, b.x1 + 0.1, y + 0.1, b.z1 + 0.1, { decor: true });
      // (dome-detail-275) the corners chained in long and short stones to the belfry, the cornice under the spire in two
      // steps under the roof's slab
      quoins(sink, b, plinth, tower.floors[2] - 0.12, 0.62);
      sink.band('stone', b.x0 - 0.07, tower.eaveY - 0.26, b.z0 - 0.07, b.x1 + 0.07, tower.eaveY, b.z1 + 0.07, { decor: true, shadow: true });
      // (dome-detail-275) the west door's classical frame: the pilasters either side on their bases, the entablature over
      // them and its pediment, the dressed panel between the door's arch and the frieze
      {
        const f = tower.faces.front, y0 = tower.floors[0], top = y0 + 2.9 + 0.2, pu = 1.32;
        for (const sd of [-1, 1]) {
          faceBox(sink, 'stone', f, sd * pu, y0 - 0.1 + 0.25, 0.09, 0.5, 0.5, 0.18, { decor: true });
          faceBox(sink, 'stone', f, sd * pu, (y0 + 0.4 + top) / 2, 0.06, 0.38, top - y0 - 0.4, 0.12, { decor: true });
        }
        faceBox(sink, 'stone', f, 0, top + 0.16, 0.08, 2 * pu + 0.56, 0.32, 0.16, { decor: true, shadow: true });
        const rise = Math.min(0.75, tower.floors[1] - 0.2 - (top + 0.32));
        if (rise > 0.3) pediment(sink, f, 0, top + 0.32, 2 * pu + 0.7, rise);
      }
      // the round-headed hood over each belfry opening
      for (const o of towerOpenings) {
        if (o.kind !== 'loft') continue;
        const f = storeyFaces(tower, 2)[o.face], top = tower.floors[2] + o.y0 + o.h;
        for (let k = 0; k < 5; k++) {
          const t = Math.PI * (k + 0.5) / 5;
          faceBox(sink, 'stone', f, o.u + Math.cos(t) * (o.w / 2 + 0.1), top + Math.sin(t) * (o.w / 2 + 0.1) - 0.05, 0.05, 0.2, 0.2, 0.1, { decor: true, fineSides: true });
        }
      }
      // the bell in the belfry, behind the louvres
      const by = tower.floors[2] + 1.1;
      sink.span('structureWood', -T / 2 + 0.3, by + 1.25, -0.1, T / 2 - 0.3, by + 1.42, 0.1, { colour: rgb(0x4a3a2c), decor: true });
      sink.cylinder('structureMetal', [0, by + 0.45, 0], 'y', 0.78, 0.5, 10, { colour: BRONZE, decor: true }, 0.26);
      // the clock on the west face, under the belfry
      const cy = tower.floors[1] + clockH * 0.55, cz = T / 2 + 0.025;
      sink.cylinder('structureMetal', [0, cy, cz], 'z', 0.06, 0.62, 16, { colour: rgb(0xe0dccf), decor: true });
      // (the r2 sweep: the hands' boss was a dark disc on the dial) the hands on their arbor: the hour hand and the minute
      // hand in wrought iron standing off the dial, the boss a knob on the arbor, the hours marked round the rim
      const hz = cz + 0.075;
      sink.cylinder('structureMetal', [0, cy, cz + 0.06], 'z', 0.07, 0.035, 8, { colour: IRON, decor: true });
      sink.member('structureMetal', [0, cy, hz], [0.2, cy + 0.24, hz], 0.035, 0.012, [0, 0, 1], { colour: IRON, decor: true, exposed: true }, 0);
      sink.member('structureMetal', [0, cy, hz + 0.014], [-0.05, cy + 0.47, hz + 0.014], 0.025, 0.012, [0, 0, 1], { colour: IRON, decor: true, exposed: true }, 0);
      for (let k = 0; k < 12; k++) {
        const a = Math.PI * 2 * k / 12, r0 = 0.5, r1 = k % 3 ? 0.55 : 0.58;
        sink.member('structureMetal', [Math.sin(a) * r0, cy + Math.cos(a) * r0, cz + 0.061], [Math.sin(a) * r1, cy + Math.cos(a) * r1, cz + 0.061], 0.02, 0.008, [0, 0, 1],
          { colour: IRON, decor: true, fine: true, exposed: true }, 0);
      }
      // the spire: an octagon broached to the square of the cornice, its cross and the cockerel
      spire(sink, T / 2 + 0.08, tower.eaveY + 0.28, T * 2.4, look);
    });
  });
  return sink.finish();
};

/**
 * The louvred opening of a belfry (cut into its reveal by the house): four or five boards across it, each sloped down
 * outward to shed the rain, seated in the jambs; the dark of the belfry shows between them.
 */
function louvres(sink: PartSink, face: Face, u: number, y: number, w: number, h: number): void {
  const r = sink.recess, back = r > 0 ? -r * 0.55 : 0.02, n = Math.max(4, Math.round(h / 0.36));
  for (let k = 0; k < n; k++) {
    const yy = y + (k + 0.6) * h / (n + 0.2);
    const a = facePoint(face, u - w / 2 - 0.02, yy + 0.08, back - 0.08), b = facePoint(face, u + w / 2 + 0.02, yy + 0.08, back - 0.08);
    const c = facePoint(face, u + w / 2 + 0.02, yy - 0.08, back + 0.08), d = facePoint(face, u - w / 2 - 0.02, yy - 0.08, back + 0.08);
    // the board's outer face (down and out) and its top (up and in)
    sink.quad('structureWood', d, c, b, a, { colour: rgb(0x4a3e34), decor: true });
    const lift = (p: Vec3): Vec3 => [p[0], p[1] + 0.03, p[2]];
    sink.quad('structureWood', a, b, lift(b), lift(a), { colour: rgb(0x3a3028), decor: true, fine: true });
  }
}

/**
 * A slate spire on a square of half-side `s` at `y0`, `h` tall: eight faces of an octagon rising to the apex, and at the
 * four corners the broaches, the sloped triangles carrying the square up into the octagon's diagonal faces; the iron
 * cross on the apex and the cockerel over it. Structural (the spire is the tower's crown).
 */
function spire(sink: PartSink, s: number, y0: number, h: number, look: () => number): void {
  const a = s * Math.tan(Math.PI / 8);
  const oct: Vec3[] = [[a, y0, s], [s, y0, a], [s, y0, -a], [a, y0, -s], [-a, y0, -s], [-s, y0, -a], [-s, y0, a], [-a, y0, s]];
  const apex: Vec3 = [0, y0 + h, 0];
  const c = { colour: SLATE };
  // the octagon's faces, counter-clockwise seen from outside
  for (let k = 0; k < 8; k++) sink.polygon('structureMetal', [oct[k], oct[(k + 1) % 8], apex], c);
  // the broaches, at the square's corners under the octagon's diagonal faces
  const f = 0.3;
  for (const [sx, sz] of [[1, 1], [1, -1], [-1, -1], [-1, 1]] as const) {
    const corner: Vec3 = [sx * s, y0, sz * s], p: Vec3 = [sx * a, y0, sz * s], q: Vec3 = [sx * s, y0, sz * a];
    const mid: Vec3 = [(p[0] + q[0]) / 2, y0, (p[2] + q[2]) / 2];
    const top: Vec3 = [mid[0] * (1 - f), y0 + h * f, mid[2] * (1 - f)];
    const tri = (x: Vec3, y: Vec3): Vec3[] => {
      // wind each broach face outward (its normal away from the spire's axis)
      const n = [(y[1] - x[1]) * (top[2] - x[2]) - (y[2] - x[2]) * (top[1] - x[1]), 0, (y[0] - x[0]) * (top[1] - x[1]) - (y[1] - x[1]) * (top[0] - x[0])];
      const cxz = (x[0] + y[0] + top[0]) / 3 * n[0] + (x[2] + y[2] + top[2]) / 3 * n[2];
      return cxz >= 0 ? [x, y, top] : [y, x, top];
    };
    sink.polygon('structureMetal', tri(p, corner), { colour: shade(SLATE, 0.92) });
    sink.polygon('structureMetal', tri(corner, q), { colour: shade(SLATE, 0.92) });
  }
  sink.polygon('structureMetal', [[-s, y0, -s], [s, y0, -s], [s, y0, s], [-s, y0, s]], { colour: shade(SLATE, 0.7) });
  // (dome-detail-275: "a faceted spire") the slates in courses up each face, each course's butt a finger proud and
  // closed at the hips, its own tone; up to the last fifth, where the faces close too narrow to read them
  const lerp = (p: Vec3, t: number): Vec3 => [p[0] + (apex[0] - p[0]) * t, p[1] + (apex[1] - p[1]) * t, p[2] + (apex[2] - p[2]) * t];
  const nC = Math.max(6, Math.round(h * 0.82 / 1.1)), dt = 0.82 / nC, B = 0.05;
  for (let k = 0; k < 8; k++) {
    const p = oct[k], q = oct[(k + 1) % 8];
    const e1 = [q[0] - p[0], q[1] - p[1], q[2] - p[2]], e2 = [apex[0] - p[0], apex[1] - p[1], apex[2] - p[2]];
    const nn = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]], nl = Math.hypot(nn[0], nn[1], nn[2]);
    const n: Vec3 = [nn[0] / nl, nn[1] / nl, nn[2] / nl], down: Vec3 = [-e2[0], -e2[1], -e2[2]];
    const off = (v: Vec3, o: number): Vec3 => [v[0] + n[0] * o, v[1] + n[1] * o, v[2] + n[2] * o];
    for (let c = 0; c < nC; c++) {
      const t0 = c * dt + (c ? 0 : 0.01), t1 = (c + 1) * dt, L0 = lerp(p, t0), R0 = lerp(q, t0), L1 = lerp(p, t1), R1 = lerp(q, t1);
      const o: EmitOptions = { colour: shade(SLATE, 0.82 + look() * 0.5), decor: true };
      quadToward(sink, 'structureMetal', off(L0, B), off(R0, B), off(R1, 0.004), off(L1, 0.004), n, o);
      quadToward(sink, 'structureMetal', L0, R0, off(R0, B), off(L0, B), down, o);
      polyToward(sink, 'structureMetal', [L0, off(L0, B), off(L1, 0.004)], [p[0] - q[0], 0, p[2] - q[2]], o);
      polyToward(sink, 'structureMetal', [R0, off(R0, B), off(R1, 0.004)], [q[0] - p[0], 0, q[2] - p[2]], o);
    }
  }
  // (dome-detail-275) the four lucarnes on the cardinal faces: a slated cheek box out of the face, its louvred front and
  // its little gabled roof
  for (const yaw of [0, Math.PI / 2, Math.PI, -Math.PI / 2]) {
    sink.placed(yaw, 0, 0, 0, () => {
      const t = 0.15, yb = y0 + h * t, hb = 1.0, wb = 0.36, zf = s * (1 - t) + 0.38, zb = s * (1 - t - (hb + 0.5) / h) - 0.04, c = { colour: shade(SLATE, 0.95), decor: true };
      sink.span('structureMetal', -wb, yb, zb, wb, yb + hb, zf, c);
      const fr: Face = { origin: [0, 0, zf], u: [1, 0, 0], out: [0, 0, 1], width: 2 * wb };
      faceBox(sink, 'dark', fr, 0, yb + hb * 0.5, 0.004, wb * 1.4, hb * 0.66, 0.008, { decor: true });
      for (let j = 0; j < 3; j++) faceBox(sink, 'structureWood', fr, 0, yb + hb * (0.28 + j * 0.2), 0.03, wb * 1.4, 0.05, 0.05, { colour: rgb(0x4a3e34), decor: true, fine: true });
      orientedPrism(sink, 'structureMetal', [[-wb - 0.08, yb + hb, zb], [wb + 0.08, yb + hb, zb], [0, yb + hb + 0.42, zb]], [0, 0, 1], zf + 0.1 - zb, { colour: SLATE, decor: true });
    });
  }
  // the cross and the cockerel over it
  const yt = y0 + h;
  sink.span('structureMetal', -0.04, yt - 0.1, -0.04, 0.04, yt + 1.4, 0.04, { colour: IRON, decor: true });
  sink.span('structureMetal', -0.34, yt + 0.8, -0.035, 0.34, yt + 0.88, 0.035, { colour: IRON, decor: true });
  sink.span('structureMetal', -0.16, yt + 1.4, -0.015, 0.2, yt + 1.62, 0.015, { colour: rgb(0x6a5a3a), decor: true });
  sink.span('structureMetal', 0.12, yt + 1.55, -0.015, 0.22, yt + 1.78, 0.015, { colour: rgb(0x6a5a3a), decor: true });
}

/**
 * The wayside chapel: a small nave of limestone under a tile roof, its arched door, the bell-cote over the front gable.
 * (dome-detail-275, the work list: "a plain box with a smooth roof and a belfry; few openings") Its canal tiles in their
 * courses, the cornice under the eaves, the corners chained; the side lights round-headed in dressed jambs and
 * voussoirs; the dated panel over the door; the light of the back gable in its frame and the cross on its apex; the
 * back's corners buttressed in two offsets; a bench along the side for the passer-by.
 */
const chapel: RegionalBuilder = (ctx) => {
  const sink = new PartSink(uvOffset(ctx));
  const fp = footprint(ctx);
  const st = stateFor(ctx), rng = st.rng, look = st.look;
  // (dome-detail-275) the nave half a metre shorter and forward on its lot, for the back's buttresses
  const W = Math.max(3.6, fp.w - 0.12), D = Math.max(4.0, fp.d - 0.62);
  sink.placed(0, fp.cx, 0, fp.cz + 0.25, () => {
    const arched: WindowStyle = { frame: rgb(0x5a5e5e), frameWidth: 0.05, frameOut: 0.04, bars: 'two', surround: { bucket: 'stone', width: 0.16, out: 0.05, lintel: 0.28 }, sill: { bucket: 'stone', out: 0.08 }, shutters: null };
    const openings: Opening[] = [
      { face: 'front', storey: 0, kind: 'door', u: 0, w: 1.2, y0: 0, h: 2.4 },
      ...windowRhythm('left', 0, D, { w: 0.7, h: 1.5, sill: 1.5, spacing: 2.6, margin: 1.2, max: 2 }).map((o): Opening => ({ ...o, arch: {} })),
      ...windowRhythm('right', 0, D, { w: 0.7, h: 1.5, sill: 1.5, spacing: 2.6, margin: 1.2, max: 2 }).map((o): Opening => ({ ...o, arch: {} })),
    ];
    let light: { u0: number; u1: number; y0: number; y1: number } | null = null;
    const frame = buildHouse(sink, {
      w: W, d: D, plinth: { h: 0.35, out: 0.06, bucket: 'stone' }, storeys: [{ h: 4.0, wall: rng() < 0.5 ? 'stone' : st.wall }], roof: canal(38, 0.3, 0.15),
      gableBucket: 'stone', openings, chimneys: [], gutters: null, verge: null, reveal: 0.32,
    }, {
      ...dialect(st), window: (s, face, o, y0) => archedLight(s, face, o, y0, arched, rng, 0.2, 0.14),
      // (dome-detail-275) the back gable's light
      gableOpenings: (face, poly) => {
        if (face.out[2] > 0) return [];
        const eave = poly[0][1];
        light = light ?? { u0: -0.24, u1: 0.24, y0: eave + 0.4, y1: eave + 1.05 };
        return eave + 1.05 < Math.max(...poly.map(([, y]) => y)) - 0.6 ? [light] : [];
      },
    });
    // (dome-detail-275) the tiles in their courses, the cornice under the eaves, the corners chained
    canalTiles(sink, frame.roof, frame.spec.roof, look, CANAL_ROW, frame.roofPatch);
    for (const g of [frame.faces.left, frame.faces.right]) cornice(sink, g, frame.eaveY, D, 0.14);
    quoins(sink, frame.bodies[0], 0.35, frame.eaveY - 0.3);
    // the back's corners buttressed, each in two offsets weathered back
    for (const sx of [-1, 1]) sink.placed(Math.PI / 2, sx * (W / 2 - 0.3), 0, -D / 2, () => buttress(sink, 0.28, [[0.46, 1.6], [0.28, 2.9]]));
    // the dated panel over the door; the back gable's light in its frame, the cross on the back gable's apex
    const ff = frame.faces.front, bf = frame.faces.back;
    faceBox(sink, 'stone', ff, 0, 3.55, 0.05, 1.0, 0.42, 0.1, { decor: true });
    faceBox(sink, 'structureMetal', ff, 0, 3.55, 0.102, 0.7, 0.1, 0.01, { colour: rgb(0x3a3630), decor: true, fine: true });
    const gl = light as { u0: number; u1: number; y0: number; y1: number } | null;
    if (gl && frame.roof.ridgeY - gl.y1 > 0.6) {
      sink.recess = frame.gableReveal;
      try {
        windowUnit(sink, bf, 0, gl.y0, gl.u1 - gl.u0, gl.y1 - gl.y0, { ...arched, surround: { bucket: 'stone', width: 0.13, out: 0.05 } }, look, 0.2);
      } finally { sink.recess = 0; }
    }
    const rt = frame.roof.ridgeTopY, zb = -D / 2 - 0.1;
    sink.span('stone', -0.13, rt - 0.12, zb, 0.13, rt + 0.16, zb + 0.32, { decor: true });
    sink.span('stone', -0.03, rt + 0.16, zb + 0.13, 0.03, rt + 0.82, zb + 0.19, { decor: true });
    sink.span('stone', -0.2, rt + 0.52, zb + 0.13, 0.2, rt + 0.58, zb + 0.19, { decor: true });
    // a bench along the side wall under the lights
    if (look() < 0.7) bench(sink, frame.faces.right, (look() - 0.5) * D * 0.3, 1.6, shade(PLANK, 0.9));
    // the bell-cote (the props census, 2026-10-14: "the bell-cote as piers and an arch with the bell hung"): on the front
    // gable's apex two piers and the round arch between them, open through, the bell hung in it from its headstock
    const top = frame.roof.ridgeY, z = D / 2 - 0.25;
    bellCote(sink, 0, top - 0.9, top + 0.1, z, 0.7, 0.32, top + 1.6, 0.5);
    sink.span('stone', -0.82, top + 1.6, z - 0.32, 0.82, top + 1.82, z + 0.32);
    sink.span('structureMetal', -0.03, top + 1.82, z - 0.03, 0.03, top + 2.7, z + 0.03, { colour: IRON, decor: true });
    sink.span('structureMetal', -0.22, top + 2.35, z - 0.025, 0.22, top + 2.42, z + 0.025, { colour: IRON, decor: true });
  });
  return sink.finish();
};

/**
 * The mairie-école: two storeys of dressed stone and render, symmetrical, the town hall's door in the middle of the
 * front gable under its panel, the classrooms' tall windows down the long sides, a hipped roof, the clock in the gable
 * and the bell-cote on the ridge, the flagstaff.
 */
const mairie: RegionalBuilder = (ctx) => {
  const sink = new PartSink(uvOffset(ctx));
  const fp = footprint(ctx);
  const st = stateFor(ctx), rng = st.rng, look = st.look;
  const W = Math.max(5.6, fp.w - 0.12), D = Math.max(7.0, fp.d - 0.12);
  sink.placed(0, fp.cx, 0, fp.cz, () => {
    const school: WindowStyle = { ...st.window, shutters: null, surround: { bucket: 'stone', width: 0.18, out: 0.06, lintel: 0.26 } };
    const openings: Opening[] = [
      { face: 'front', storey: 0, kind: 'door', u: 0, w: 1.3, y0: 0, h: 2.5 },
      { face: 'front', storey: 0, kind: 'window', u: -W * 0.3, w: 1.1, y0: 0.9, h: 1.7 },
      { face: 'front', storey: 0, kind: 'window', u: W * 0.3, w: 1.1, y0: 0.9, h: 1.7 },
      ...[-W * 0.3, 0, W * 0.3].map((u): Opening => ({ face: 'front', storey: 1, kind: 'window', u, w: 1.0, y0: 0.7, h: 1.5 })),
    ];
    for (const face of ['left', 'right'] as const) for (const i of [0, 1]) for (const o of windowRhythm(face, i, D, { w: 1.3, h: 2.0, sill: 0.9, spacing: 2.6, margin: 1.4 })) openings.push(o);
    for (const i of [0, 1]) for (const o of windowRhythm('back', i, W, { w: 1.0, h: 1.5, sill: 0.9, spacing: 2.6, margin: 1.2, max: 2 })) openings.push(o);
    const frame = buildHouse(sink, {
      w: W, d: D, plinth: { h: 0.6, out: 0.06, bucket: 'stone' }, storeys: [{ h: 3.6, wall: 'stone' }, { h: 3.3, wall: st.wall }],
      // (dome-detail-275, the roof sweep) its canal tiles in relief round the four slopes (roofRelief.ts: the kit's own
      // canalTiles lays a gable's), at the maisons' rows and courses
      roof: { kind: 'hip', pitchDeg: 30, eave: 0.45, verge: 0.45, thickness: 0.16, bucket: 'roof', ridge: 'round',
        relief: { kind: 'canal', pitch: CANAL_ROW, gauge: CANAL_COURSE, budget: 2000 } }, gableBucket: st.wall, openings,
      chimneys: [-1, 1].map((s) => ({ x: s * W * 0.25, z: -D * 0.3, sx: 0.55, sz: 0.55, above: 0.7, bucket: 'stone' as const, cap: 'slab' as const })),
      gutters: { colour: rgb(0x6a6e6c) }, verge: null, reveal: 0.3,
    }, { ...dialect(st), window: (s, face, o, y0) => windowUnit(s, face, o.u, y0 + o.y0, o.w, o.h, school, rng, 0.5) });
    sink.band('stone', -W / 2 - 0.06, frame.floors[1] - 0.15, -D / 2 - 0.06, W / 2 + 0.06, frame.floors[1] + 0.1, D / 2 + 0.06, { decor: true });
    quoins(sink, frame.bodies[1], frame.floors[1], frame.eaveY);
    const f = frame.faces.front;
    // the panel over the door (its lettering is a dark band) and the clock above the first floor
    faceBox(sink, 'stone', f, 0, frame.floors[1] - 0.45, 0.06, 2.4, 0.5, 0.08, { decor: true });
    faceBox(sink, 'structureMetal', f, 0, frame.floors[1] - 0.45, 0.105, 1.8, 0.14, 0.01, { colour: rgb(0x2e2e2e), decor: true, fine: true });
    sink.cylinder('structureMetal', [0, frame.eaveY - 0.4, D / 2 + 0.02], 'z', 0.06, 0.48, 16, { colour: rgb(0xe0dccf), decor: true });
    // the bell-cote on the ridge: four posts, a pyramid cap, the bell
    const rz = (frame.roof.ridgeHalf > 0.6 ? frame.roof.ridgeHalf - 0.4 : 0), ry = frame.roof.ridgeTopY;
    for (const [px, pz] of [[-0.45, -0.45], [0.45, -0.45], [-0.45, 0.45], [0.45, 0.45]] as const) sink.span('structureWood', px - 0.06, ry - 0.3, rz + pz - 0.06, px + 0.06, ry + 1.4, rz + pz + 0.06, { colour: rgb(0x5a4a3a) });
    const cap: RoofSpec = { kind: 'hip', pitchDeg: 45, eave: 0.12, verge: 0.12, thickness: 0.06, bucket: 'structureMetal', ridge: null };
    sink.placed(0, 0, 0, rz, () => emitRoof(sink, roofGeometry(1.0, 1.0, ry + 1.4, cap), cap, SLATE));
    // the bell hung from its headstock between two of the posts (kitConnectivity: it hung in the air before)
    for (const x of [-0.45, 0.45]) sink.span('structureWood', x - 0.05, ry + 1.12, rz - 0.51, x + 0.05, ry + 1.22, rz + 0.51, { colour: rgb(0x4a3a2c), decor: true });
    sink.span('structureWood', -0.5, ry + 1.0, rz - 0.06, 0.5, ry + 1.12, rz + 0.06, { colour: rgb(0x4a3a2c), decor: true });
    sink.cylinder('structureMetal', [0, ry + 0.96, rz], 'y', 0.05, 0.03, 6, { colour: IRON, decor: true });
    sink.cylinder('structureMetal', [0, ry + 0.52, rz], 'y', 0.45, 0.24, 8, { colour: rgb(0x6a5a3a), decor: true }, 0.12);
    // the flagstaff over the door and the commune's world flag hanging from it (dressing; world-flags-279: it flew a real
    // nation's tricolour, now worldFlags.ts 'commune', the hoist along the staff's foot, the fly out from the wall)
    if (look() < 0.85) {
      // (kitConnectivity: its foot in its bracket on the wall, not 5 cm off it)
      faceBox(sink, 'structureMetal', frame.faces.front, 0, frame.floors[1] + 0.22, 0.04, 0.12, 0.16, 0.08, { colour: IRON, decor: true });
      sink.member('structureMetal', [0, frame.floors[1] + 0.2, D / 2 + 0.02], [0, frame.floors[1] + 1.4, D / 2 + 1.4], 0.04, 0.04, [0, 0, 1], { colour: IRON, decor: true, exposed: true }, 0);
      const fy = frame.floors[1] + 0.55, fl = 0.96, fh = 0.7;
      drawWorldFlag(sink, 'structureWood', 'commune', (u, v, lift) => [-lift, fy + v * fh, D / 2 + 0.75 + u * fl], { aspect: fl / fh, site: 'lorrain mairie flagstaff' });
    }
  });
  return sink.finish();
};

/**
 * The covered market hall (halle; props census #23, the looks lane 2026-10-15: "six plain stone pier boxes ... no
 * trusses, braces, goods or own destruction"): oak posts on chamfered Jaumont dés, knee-braced both ways to the plates
 * and tie beams, king-post trusses with their purlins and common rafters under a low roof of canal tiles, its gables
 * boarded with a louvred vent; a floor of setts inside its kerb; trestle stalls of the autumn's apples, cabbages, leeks
 * and pumpkins, baskets, crates, sacks and a beam scale. Its frame falls as its posts and its roof (marketHall.ts).
 */
const halle: RegionalBuilder = (ctx) => {
  const sink = new PartSink(uvOffset(ctx));
  const rng = ctx.rng, look = ctx.variant;
  const fp = footprint(ctx);
  onLot(sink, fp, (W, L) => {
    const spec: HalleSpec = {
      // (dome-detail-275, the roof sweep) its canal tiles in relief (roofRelief.ts) at the maisons' rows and courses, within
      // a fixed allowance: a hall on a great lot lays its rolls coarser rather than pass the 11,500 cap
      W, D: L, H: 2.9 + rng() * 0.4, roof: { ...canal(27, 0.55, 0.45), relief: { kind: 'canal', pitch: CANAL_ROW, gauge: CANAL_COURSE, budget: 560 } }, timber: rgb(0x5c4634), bays: Math.max(2, Math.round(L / 3.0)),
      mobile: ctx.tier === 'mobile', look, boardedGables: shade(PLANK, 1.1),
      produce: [rgb(0x9a2a22), rgb(0xc8a23a), rgb(0x5d7042), rgb(0xd07a2a), rgb(0xd8d2b4)],
    };
    timberHalle(sink, spec);
    hallStalls(sink, spec, { tables: L > 5.5 ? 2 : 1, scaleZ: 0 });
  });
  return sink.finish();
};

/**
 * The arcaded houses of the square (props census #23, the looks lane 2026-10-15: "plain pier boxes with stepped box
 * corbels instead of arches, the shopfronts one dark slab, the back a blank plane"): two storeys of rendered rubble over
 * an arcade of round arches on stone piers along the front (the lot's +z): each arch cut through the arcade wall, its
 * voussoirs and keystone, the impost moulding at its springing; the walk behind it flagged, its ceiling the upper
 * floor's joists on a beam; the shops at the back of the walk in the ground-floor body, their glazed fronts and doors cut
 * in reveals under painted fascias, the goods set out before them; the back and the ends with their doors and windows.
 * The arcade, the shops and the upper storeys are three bodies of the house plan.
 */
const arcades: RegionalBuilder = (ctx) => {
  const sink = new PartSink(uvOffset(ctx));
  const st = stateFor(ctx), rng = st.rng, look = st.look, mobile = ctx.tier === 'mobile';
  const fp = footprint(ctx);
  const arcade = 2.0, H0 = 3.6, pier = 0.56, deep = 0.5;
  onLot(sink, fp, (Dp, F) => {
    const nb = Math.max(2, Math.round(F / 3.2)), bay = F / nb, xf = -Dp / 2, bw = bay - pier, r = bw / 2;
    const spring = H0 - 0.38 - r, us = Array.from({ length: nb }, (_, k) => -F / 2 + (k + 0.5) * bay);
    // ---- the arcade wall: its front and back faces cut by the arches, the reveals through it the arches' soffits
    const A: Face = { origin: [xf, 0, 0], u: [0, 0, 1], out: [-1, 0, 0], width: F };
    const Ai: Face = { origin: [xf + deep, 0, 0], u: [0, 0, -1], out: [1, 0, 0], width: F };
    // (bare: the walk and the shops are seen through the arches, no room's dark behind them; the soffits drawn below)
    const holes = us.map((u) => ({ u0: u - r, u1: u + r, y0: 0, y1: spring + r, spring, bare: true }));
    holedFace(sink, 'stone', A, { u0: -F / 2, u1: F / 2, y0: -0.3, y1: H0 }, holes, 0);
    holedFace(sink, 'stone', Ai, { u0: -F / 2, u1: F / 2, y0: -0.3, y1: H0 },
      holes.map((h) => ({ ...h, u0: -h.u1, u1: -h.u0 })), 0);
    // each arch's jambs, its soffit round the head (in the face's own segments) and its sill, through the wall
    const n = r < 0.8 ? 4 : r < 1.3 ? 6 : 8;
    for (const u of us) {
      const P = (uu: number, yy: number, o: number) => facePoint(A, uu, yy, o), at = (t: number): [number, number] => [u + Math.cos(t) * r, spring + Math.sin(t) * r];
      sink.quad('stone', P(u - r, 0, 0), P(u - r, 0, -deep), P(u - r, spring, -deep), P(u - r, spring, 0), { shade: 0.74 });
      sink.quad('stone', P(u + r, 0, 0), P(u + r, spring, 0), P(u + r, spring, -deep), P(u + r, 0, -deep), { shade: 0.74 });
      for (let j = 0; j < n; j++) {
        const [ua, ya] = at(Math.PI * (j / n)), [ub, yb] = at(Math.PI * ((j + 1) / n));
        sink.quad('stone', P(ua, ya, 0), P(ub, yb, 0), P(ub, yb, -deep), P(ua, ya, -deep), { shade: 0.68 });
      }
      sink.quad('stone', P(u - r, 0, 0), P(u + r, 0, 0), P(u + r, 0, -deep), P(u - r, 0, -deep), { shade: 0.9 });
    }
    // the wall's ends
    for (const sz of [-1, 1]) {
      const z = sz * F / 2, q: Vec3[] = sz > 0
        ? [[xf, -0.3, z], [xf + deep, -0.3, z], [xf + deep, H0, z], [xf, H0, z]] : [[xf + deep, -0.3, z], [xf, -0.3, z], [xf, H0, z], [xf + deep, H0, z]];
      sink.quad('stone', q[0], q[1], q[2], q[3]);
    }
    recordBody(sink, xf + arcade / 2, 0, arcade, F, H0, 'stone');
    // the voussoirs and keystones, the impost mouldings at the springing on the piers
    for (const u of us) {
      archHead(sink, A, u, spring, r, 'stone', 0.22, 9);
      faceBox(sink, 'stone', A, u, spring + r + 0.1, 0.06, 0.34, 0.42, 0.12, { decor: true, tint: [1.06, 1.04, 1.0] });
    }
    for (let k = 0; k <= nb; k++) {
      const u = -F / 2 + k * bay, w = k === 0 || k === nb ? pier / 2 + 0.06 : pier + 0.12, uc = k === 0 ? u + w / 2 - 0.06 : k === nb ? u - w / 2 + 0.06 : u;
      faceBox(sink, 'stone', A, uc, spring + 0.06, 0.04, w, 0.14, 0.08, { decor: true, tint: [1.08, 1.05, 1.0] });
      // the pier's plinth course at its foot
      faceBox(sink, 'stone', A, uc, 0.18, 0.03, w, 0.36, 0.06, { decor: true, tint: [0.92, 0.9, 0.88] });
    }
    // ---- the walk: flagged, its ceiling the upper floor's joists on a beam along the arcade wall
    sink.span('stone', xf + deep, -0.3, -F / 2, xf + arcade, 0.1, F / 2, { tint: [0.9, 0.88, 0.85] });
    sink.dressing(mobile, () => {
      sink.span('structureWood', xf + deep - 0.02, H0 - 0.32, -F / 2 + 0.05, xf + deep + 0.24, H0, F / 2 - 0.05, { colour: shade(PLANK, 0.8), decor: true });
      for (let z = -F / 2 + 0.35; z < F / 2 - 0.2; z += 0.55) {
        sink.span('structureWood', xf + deep + 0.24, H0 - 0.2, z - 0.07, xf + arcade, H0, z + 0.07, { colour: shade(PLANK, 0.75 + look() * 0.1), decor: true });
      }
    });
    // ---- the shops at the back of the walk: the ground floor's body, its fronts cut in reveals
    const sw = Dp - arcade, scx = xf + arcade + sw / 2;
    const sOpen: Opening[] = [];
    us.forEach((u, k) => {
      if (k % 3 === 2) sOpen.push({ face: 'left', storey: 0, kind: 'door', u, w: 1.1, y0: 0.1, h: 2.3 });
      else sOpen.push({ face: 'left', storey: 0, kind: 'shopfront', u, w: Math.min(2.3, bw - 0.5), y0: 0.1, h: 2.65 });
    });
    sOpen.push({ face: 'right', storey: 0, kind: 'door', u: -F * 0.2, w: 0.95, y0: 0, h: 2.05 });
    for (const o of windowRhythm('right', 0, F, { w: 0.8, h: 1.1, sill: 1.1, spacing: 2.8, margin: 1.2, avoid: [[-F * 0.2 - 0.9, -F * 0.2 + 0.9]], max: 4 })) sOpen.push(o);
    for (const face of ['front', 'back'] as const) sOpen.push({ face, storey: 0, kind: 'window', u: 0, w: 0.8, y0: 1.1, h: 1.1 });
    const signs = [rgb(0x2e4a3a), rgb(0x6a2a24), rgb(0x2a3a5a), rgb(0x5a4a2a)];
    sink.placed(0, scx, 0, 0, () => {
      const shops = buildHouse(sink, {
        w: sw, d: F, plinth: null, storeys: [{ h: H0, wall: st.wall }], roof: { kind: 'flat', pitchDeg: 0, eave: 0, verge: 0, thickness: 0.1, bucket: 'roof' },
        ownRoof: true, openings: sOpen, chimneys: [], gutters: null, verge: null, reveal: 0.26,
      }, dialect(st));
      const f = shops.faces.left;
      sink.dressing(mobile, () => {
        us.forEach((u, k) => {
          if (k % 3 === 2) return;
          // the painted fascia over the shop's front, its lettering a lighter band; the goods set out on the flags
          const c = signs[(k + Math.floor(look() * 4)) % signs.length], wf = Math.min(2.3, bw - 0.5) + 0.3;
          faceBox(sink, 'structureWood', f, u, 2.98, 0.05, wf, 0.38, 0.05, { colour: c, decor: true });
          faceBox(sink, 'structureWood', f, u, 2.98, 0.08, wf * 0.7, 0.12, 0.012, { colour: shade(rgb(0xd8ccaa), 0.9 + look() * 0.1), decor: true, fine: true });
          for (let j = 0; j < 3; j++) {
            const p = facePoint(f, u - 0.7 + j * 0.7, 0, 0.5 + look() * 0.25);
            if (look() < 0.5) sink.cylinder('structureWood', [p[0], 0.1, p[2]], 'y', 0.32, 0.22, 9, { colour: shade(rgb(0x8a7550), 0.9 + look() * 0.2), decor: true }, 0.26);
            else sink.span('structureWood', p[0] - 0.24, 0.1, p[2] - 0.2, p[0] + 0.24, 0.42, p[2] + 0.2, { colour: shade(rgb(0x9a8466), 0.85 + look() * 0.2), decor: true });
          }
        });
      });
    });
    // ---- the two storeys over it all: the house's own body, its windows to the square and to the back
    sink.placed(0, 0, H0, 0, () => {
      const openings: Opening[] = [];
      for (const s of [0, 1]) for (const o of windowRhythm('left', s, F, { w: 0.95, h: 1.4, sill: 0.8, spacing: 2.2, margin: 0.9 })) openings.push(o);
      for (const s of [0, 1]) for (const o of windowRhythm('right', s, F, { w: 0.9, h: 1.3, sill: 0.8, spacing: 2.6, margin: 1.2 })) openings.push(o);
      const frame = buildHouse(sink, {
        w: Dp, d: F, plinth: null, storeys: [{ h: 2.8, wall: st.wall }, { h: 2.6, wall: st.wall }], roof: canal(25 + rng() * 4, 0.35, 0.15),
        gableBucket: st.wall, openings, chimneys: [{ x: -Dp * 0.15, z: F * 0.2, sx: 0.55, sz: 0.6, above: 0.8, bucket: st.wall, cap: 'slab' }],
        gutters: { colour: rgb(0x6a6e6c) }, verge: null, reveal: 0.24,
      }, dialect(st));
      sink.band('stone', -Dp / 2 - 0.05, -0.12, -F / 2 - 0.05, Dp / 2 + 0.05, 0.14, F / 2 + 0.05, { decor: true });
      anchors(sink, frame.faces.left, frame.floors[1] - 0.1, us);
      // (dome-detail-275, the roof sweep) the canal tiles in their courses, as the maisons lay them
      canalTiles(sink, frame.roof, frame.spec.roof, look, CANAL_ROW, frame.roofPatch);
      return frame;
    });
  });
  return sink.finish();
};

/**
 * A round tower of the town wall (the props census, 2026-10-14: "the tour rebuilt (loops, a conical roof, its own shaft
 * fracture)"): a battered foot, the drum in sixteen faces of limestone rubble to its wall-head course, arrow loops cut
 * through it on three levels (each a narrow slit whose reveals splay inward to the dark embrasure), the low door in its
 * dressed block cut into a reveal with its plank leaf, the conical tile roof bell-cast over the wall-head, its finial and
 * vane. It stands at least 2.25 times as tall as its foot is wide, so the damage reads it as a shaft (shell.ts
 * readShaft): it topples in its own bands, the cone its crown. (dome-detail-275, the work list: "a plain octagonal shaft
 * with slits and a faceted cap") The drum turned in twenty-four faces, the cordon at the batter's head and a string
 * course, the loops in dressed surrounds, the corbel table carrying the wall-head course out, the roof turned round in
 * courses of flat tiles, the threshold before the door and the wall-head's fallen stones at the foot.
 */
const tour: RegionalBuilder = (ctx) => {
  const sink = new PartSink(uvOffset(ctx));
  const fp = footprint(ctx);
  const rng = ctx.rng, look = ctx.variant;
  const R = clamp(Math.min(fp.w, fp.d) / 2 - 0.05, 1.2, 2.6);
  const H = Math.max(9 + rng() * 3, 2.25 * (2 * R + 0.6) - 0.2);
  // (dome-detail-275: "a plain octagonal shaft with slits and a faceted cap") the drum in twenty-four faces
  const N = 24, apo = R * Math.cos(Math.PI / N), chord = 2 * R * Math.sin(Math.PI / N), phase = Math.PI / N, foot = 1.4;
  const corner = (r: number): number => r / Math.cos(Math.PI / N), reach = Math.min(fp.w, fp.d) / 2 + 0.55;
  sink.placed(0, fp.cx, 0, fp.cz, () => {
    // the battered foot, its faces under the drum's
    sink.cylinder('stone', [0, -0.4, 0], 'y', foot + 0.4, R + 0.3, N, {}, R, true, phase);
    // (dome-detail-275) the cordon, a rounded course of dressed stone where the batter meets the drum, and a string course
    // between the loops' levels
    sink.cylinder('stone', [0, foot - 0.12, 0], 'y', 0.22, corner(R + 0.08), N, { decor: true, tint: [1.06, 1.04, 1.0] }, corner(R + 0.08), true, phase);
    if (H > 7.2) sink.cylinder('stone', [0, 5.0, 0], 'y', 0.14, corner(R + 0.04), N, { decor: true, tint: [1.05, 1.03, 1.0] }, corner(R + 0.04), true, phase);
    // the loops: three levels, three to a level, turned a little from level to level; none over the door
    const loops = new Map<number, Array<{ u0: number; u1: number; y0: number; y1: number }>>();
    for (let level = 0, y = 2.8; y + 1.05 < H - 1.2 && level < 3; level++, y += 2.8) {
      for (let j = 0; j < 3; j++) {
        const k = (1 + level * 4 + j * 8) % N;
        if (level === 0 && Math.abs(k - N / 4) <= 1) continue;
        const list = loops.get(k) ?? [];
        list.push({ u0: -0.06, u1: 0.06, y0: y, y1: y + 1.05 });
        loops.set(k, list);
      }
    }
    for (let k = 0; k < N; k++) {
      const a = k * 2 * Math.PI / N;
      const face: Face = { origin: [Math.cos(a) * apo, 0, Math.sin(a) * apo], u: [Math.sin(a), 0, -Math.cos(a)], out: [Math.cos(a), 0, Math.sin(a)], width: chord };
      const holes = loops.get(k) ?? [];
      holedFace(sink, 'stone', face, { u0: -chord / 2, u1: chord / 2, y0: foot, y1: H }, holes, 0);
      for (const h of holes) {
        splayedLoop(sink, face, h, 0.22, 0.12, 0.6);
        // (dome-detail-275) the loop's dressed surround: its jambs, the lintel and the sill, a lighter stone than the rubble
        const st = { decor: true, tint: [1.08, 1.05, 1.0] as Rgb };
        for (const sd of [-1, 1]) faceBox(sink, 'stone', face, sd * 0.12, (h.y0 + h.y1) / 2, 0.025, 0.12, h.y1 - h.y0 + 0.24, 0.05, { ...st, fineSides: true });
        faceBox(sink, 'stone', face, 0, h.y1 + 0.06, 0.025, 0.36, 0.12, 0.05, { ...st, fineSides: true });
        faceBox(sink, 'stone', face, 0, h.y0 - 0.06, 0.03, 0.36, 0.12, 0.06, st);
      }
      // (dome-detail-275) the corbel table under the wall-head: on every face a corbel of two stones stepping out
      faceBox(sink, 'stone', face, 0, H - 0.78, 0.065, 0.22, 0.32, 0.13, { decor: true });
      faceBox(sink, 'stone', face, 0, H - 0.47, 0.12, 0.28, 0.3, 0.24, { decor: true }, 'caps');
    }
    // the wall-head course carried out on the corbels
    sink.cylinder('stone', [0, H - 0.32, 0], 'y', 0.32, corner(R + 0.26), N, { decor: true, shadow: true }, corner(R + 0.26), true, phase);
    // (dome-detail-275: "a faceted cap") the roof turned round: bell-cast over the wall-head, then the cone to its apex
    // laid in courses of flat tiles, each course's butt a finger proud of the one under it, the last fifth to the apex
    // smooth
    const eR = R + 0.45, kR = R + 0.24, coneH = R * 2.3, c0 = 0.4, B = 0.08;
    const courses = Math.max(6, Math.round((coneH - c0) * 0.82 / 0.45)), dy = (coneH - c0) * 0.82 / courses;
    const rAt = (y: number): number => kR * (1 - (y - c0) / (coneH - c0));
    sink.revolve('roof', [0, H, 0], 'y', [[0, R - 0.1], [0, eR], [0.1, eR], [c0, kR]], N);
    // each course turned on its own, its own tone of the weathered tile
    for (let k = 0; k < courses; k++) {
      const ya = c0 + k * dy, yb = ya + dy;
      sink.revolve('roof', [0, H, 0], 'y', [[ya, rAt(ya)], [ya, rAt(ya) + B], [yb, rAt(yb)]], N, { shade: 0.8 + look() * 0.3 });
    }
    sink.revolve('roof', [0, H, 0], 'y', [[c0 + courses * dy, rAt(c0 + courses * dy)], [coneH, 0]], N);
    const apex = H + coneH;
    sink.cylinder('structureMetal', [0, apex - 0.1, 0], 'y', 0.9, 0.03, 5, { colour: IRON, decor: true }, 0.02);
    sink.cylinder('structureMetal', [0, apex + 0.22, 0], 'y', 0.13, 0.065, 6, { colour: IRON, decor: true });
    sink.span('structureMetal', -0.012, apex + 0.5, 0, 0.012, apex + 0.7, 0.34, { colour: IRON, decor: true });
    // the low door in its dressed block standing out of the curve, cut into a reveal, its plank leaf at the back of it
    // (its face clear of the battered foot's toe, R + 0.3 at the ground)
    sink.box('stone', [0, 1.15, R - 0.06], [0.7, 1.45, 0.44], {}, undefined, { pz: true });
    const door: Face = { origin: [0, 0, R + 0.38], u: [1, 0, 0], out: [0, 0, 1], width: 1.4 };
    holedFace(sink, 'stone', door, { u0: -0.7, u1: 0.7, y0: -0.3, y1: 2.6 }, [{ u0: -0.42, u1: 0.42, y0: 0, y1: 1.9 }], 0.3);
    sink.recess = 0.3;
    try {
      doorUnit(sink, door, 0, 0, 0.84, 1.9, { leaf: PLANK, frame: { bucket: 'stone', width: 0.12, out: 0.04, arch: true }, steps: null, leafKind: 'plank' });
    } finally { sink.recess = 0; }
    // (dome-detail-275) the block's coping weathered back to the drum, the worn threshold slab before the door, and the
    // fallen stones of the wall-head lying in the grass at the foot
    sink.span('stone', -0.76, 2.6, R - 0.5, 0.76, 2.72, R + 0.44, { decor: true, shade: 0.9 });
    sink.span('stone', -0.55, -0.25, R + 0.38, 0.55, 0.06, Math.min(R + 0.66, reach), { decor: true, shade: 0.85 });
    for (let k = 0; k < 6; k++) {
      const a = Math.PI / 2 + 0.7 + look() * (Math.PI * 2 - 1.4), rr = R + 0.42 + look() * 0.12, sz = 0.14 + look() * 0.14;
      const x = clamp(Math.cos(a) * rr, -reach + sz, reach - sz), z = clamp(Math.sin(a) * rr, -reach + sz, reach - sz);
      sink.span('stone', x - sz, -0.15, z - sz * 0.8, x + sz, sz * 0.9, z + sz * 0.8, { decor: true, shade: 0.75 + look() * 0.2 });
    }
  });
  return sink.finish();
};

/**
 * An arrow loop cut in a face: its slit (`h`, an opening already cut in the face) and the reveals splaying inward from
 * it, `spread` wider each side and `rise` taller at the `depth` of the embrasure, the dark embrasure behind them.
 */
function splayedLoop(sink: PartSink, face: Face, h: { u0: number; u1: number; y0: number; y1: number }, spread: number, rise: number, depth: number): void {
  const P = (u: number, y: number, o = 0): Vec3 => facePoint(face, u, y, o), r = -depth;
  const a0 = h.u0 - spread, a1 = h.u1 + spread, b0 = h.y0 - rise, b1 = h.y1 + rise;
  sink.quad('stone', P(h.u0, h.y0), P(a0, b0, r), P(a0, b1, r), P(h.u0, h.y1), { shade: 0.62 });
  sink.quad('stone', P(h.u1, h.y0), P(h.u1, h.y1), P(a1, b1, r), P(a1, b0, r), { shade: 0.62 });
  sink.quad('stone', P(h.u0, h.y1), P(a0, b1, r), P(a1, b1, r), P(h.u1, h.y1), { shade: 0.55 });
  sink.quad('stone', P(h.u0, h.y0), P(h.u1, h.y0), P(a1, b0, r), P(a0, b0, r), { shade: 0.8 });
  sink.quad('dark', P(a0, b0, r - 0.004), P(a1, b0, r - 0.004), P(a1, b1, r - 0.004), P(a0, b1, r - 0.004), { decor: true });
}

/**
 * The village's small outbuilding: the bakehouse (fournil) with its oven's hump and stack, or the cart shed open under
 * its arch; a garden's shed builds to its yard plot.
 */
const fournil: RegionalBuilder = (ctx) => {
  const sink = new PartSink(uvOffset(ctx));
  const fp = footprint(ctx);
  const st = stateFor(ctx), rng = st.rng;
  const small = Math.min(fp.w, fp.d) < 3.6;
  // the oven's hump stands 0.9 m out of the back gable: the house fills the rest of the footprint
  const W = Math.max(1.8, fp.w - 0.08), D = Math.max(1.8, fp.d - (small ? 0.08 : 0.98));
  sink.placed(0, fp.cx, 0, fp.cz + (small ? 0 : 0.45), () => {
    const wall: RegionalBucket = rng() < 0.5 ? 'stone' : st.wall;
    const openings: Opening[] = [{ face: 'front', storey: 0, kind: 'door', u: small ? 0 : -W * 0.18, w: 0.9, y0: 0, h: 1.9 }];
    if (!small) openings.push({ face: 'left', storey: 0, kind: 'loft', u: 0, w: 0.5, y0: 1.3, h: 0.5 });
    const frame = buildHouse(sink, {
      w: W, d: D, plinth: { h: 0.2, out: 0.04, bucket: 'stone' }, storeys: [{ h: small ? 2.2 : 2.6, wall }], roof: canal(24, 0.25, 0.15),
      gableBucket: wall, openings,
      chimneys: small ? [] : [{ x: W * 0.2, z: -D * 0.3, sx: 0.5, sz: 0.5, above: 0.7, bucket: 'stone', cap: 'tile' }],
      gutters: null, verge: null, reveal: 0.22, spall: wall === 'stone' ? null : undefined,
    }, dialect({ ...st, litShare: 0 }));
    // (dome-detail-275, the work list: "a plain box under a smooth roof") its canal tiles in their courses, the corners
    // chained
    canalTiles(sink, frame.roof, frame.spec.roof, st.look, CANAL_ROW, frame.roofPatch);
    quoins(sink, frame.bodies[0], 0.2, frame.eaveY);
    if (!small) {
      // the oven's hump against the back gable: (dome-detail-275) its walls carried up to the eaves of its own little
      // gabled roof of canal tiles, the ridge running out from the gable, its end closed; the oven's iron door in its
      // dressed frame under the roof (fed from the bakehouse, cleaned out from here)
      const back: Face = { origin: [0, 0, -D / 2], u: [-1, 0, 0], out: [0, 0, -1], width: W };
      faceBox(sink, 'stone', back, 0, 0.6, 0.45, 1.7, 1.4, 0.9);
      const ov: RoofSpec = { kind: 'gable', pitchDeg: 34, eave: 0.14, verge: 0.1, thickness: 0.1, bucket: 'roof', ridge: 'round', decor: true };
      sink.placed(0, 0, 0, -D / 2 - 0.45, () => {
        const og = roofGeometry(1.7, 0.9, 1.3, ov);
        emitRoof(sink, og, ov);
        closeGables(sink, og, 'stone');
        canalTiles(sink, og, ov, st.look);
      });
      const end: Face = { origin: [0, 0, -D / 2 - 0.9], u: [-1, 0, 0], out: [0, 0, -1], width: 1.7 };
      faceBox(sink, 'stone', end, 0, 0.62, 0.02, 0.74, 0.62, 0.04, { decor: true, tint: [1.06, 1.04, 1.0] });
      faceBox(sink, 'structureMetal', end, 0, 0.62, 0.045, 0.46, 0.36, 0.02, { colour: IRON, decor: true });
      faceBox(sink, 'structureMetal', end, 0.14, 0.62, 0.062, 0.05, 0.05, 0.02, { colour: rgb(0x3a3a3a), decor: true, fine: true });
      // (dome-detail-275) the faggots for the oven stacked along the side wall, a bench by the door
      const side: Face = { origin: [W / 2, 0, 0], u: [0, 0, -1], out: [1, 0, 0], width: D };
      woodpile(sink, side, -D / 2 + 0.3, Math.min(D / 2 - 0.3, -D / 2 + 2.0), 1.05, st.look);
    }
    if (st.look() < 0.6) bench(sink, frame.faces.front, small ? W * 0.3 : W * 0.18, 1.2, shade(PLANK, 0.9));
  });
  return sink.finish();
};

/**
 * The woodshed (bûcher; the props census #17, 2026-10-15, the judges: "a bucher with a coursed rubble back wall and
 * coping, oak posts on stone bases with knee braces, a beam and rafters under canal or mechanical tile courses"): the
 * lean-to built member by member (outbuildings.ts openShed) against its rubble wall at the back of the plot (-z), the
 * rafters resting in the wall's top under a coping, oak posts on stone bases carrying the beam at the open front (+z),
 * the ends boarded in gapped oak, the canal tiles in rows with their mouths at the eave, the logs stacked to the beam.
 */
const bucher: RegionalBuilder = (ctx) => {
  const sink = new PartSink(uvOffset(ctx));
  const fp = footprint(ctx);
  const look = ctx.variant;
  const W = Math.max(2.0, fp.w), D = Math.max(2.0, fp.d);
  const pile = 1.5 + look() * 0.4;
  // the shed's frame: its back (-x) on the plot's -z, its open front to +z, its length along the plot's x
  sink.placed(-Math.PI / 2, fp.cx, 0, fp.cz, () => {
    openShed(sink, { W: Math.max(2.0, D - 0.2), D: Math.max(2.0, W - 0.1), hLo: 2.05, pitchDeg: 17, back: true, ends: true, pile, block: false,
      stoneBack: { bucket: 'stone', t: 0.42, coping: 'stone' }, mobile: ctx.tier === 'mobile' }, {
      timber: PLANK, post: 0.18, pad: { bucket: 'stone', size: 0.36, top: 0.24 },
      cladding: 'gapped', boards: [PLANK, shade(PLANK, 1.15), shade(PLANK, 0.85)], boardW: 0.22, gap: 0.025, trim: shade(PLANK, 0.75),
      covering: 'canal', roofBucket: 'roof', eave: 0.3, verge: 0.2,
    }, look);
  });
  return sink.finish();
};

/** A house shelled in the autumn's fighting: the front and gables standing roofless, a gable's peak, the beams fallen. */
const ruine: RegionalBuilder = (ctx) => {
  const sink = new PartSink(uvOffset(ctx));
  const fp = footprint(ctx);
  const st = stateFor(ctx), rng = st.rng;
  const W = Math.max(3.0, fp.w - 0.1), D = Math.max(3.0, fp.d - 0.1), t = 0.5;
  sink.placed(0, fp.cx, 0, fp.cz, () => {
    sink.span('stone', -W / 2 - 0.05, -0.4, -D / 2 - 0.05, W / 2 + 0.05, 0.35, D / 2 + 0.05);
    for (const [x0, z0, x1, z1] of [[-W / 2, -D / 2, W / 2, -D / 2 + t], [-W / 2, D / 2 - t, W / 2, D / 2], [-W / 2, -D / 2 + t, -W / 2 + t, D / 2 - t], [W / 2 - t, -D / 2 + t, W / 2, D / 2 - t]] as const) {
      const along = Math.abs(x1 - x0) > Math.abs(z1 - z0);
      for (let k = 0; k < 4; k++) {
        if (rng() < 0.22) continue;
        const a = k / 4, b = (k + 1) / 4, top = 1.0 + rng() * 4.2;
        if (along) sink.span(rng() < 0.6 ? st.wall : 'stone', x0 + (x1 - x0) * a, 0.35, z0, x0 + (x1 - x0) * b, top, z1);
        else sink.span(rng() < 0.6 ? st.wall : 'stone', x0, 0.35, z0 + (z1 - z0) * a, x1, top, z0 + (z1 - z0) * b);
      }
    }
    // one gable still standing to its peak
    const gz = rng() < 0.5 ? D / 2 : -D / 2;
    const gf: Face = gz > 0 ? { origin: [0, 0, D / 2], u: [1, 0, 0], out: [0, 0, 1], width: W } : { origin: [0, 0, -D / 2], u: [-1, 0, 0], out: [0, 0, -1], width: W };
    const peak = 5.2 + rng() * 1.2;
    wallPolygon(sink, 'stone', gf, [[-W / 2, 0.35], [W / 2, 0.35], [W / 2, 3.6], [0.4, peak], [-0.6, peak - 0.3], [-W / 2, 3.4]], t);
    // the fallen joists lying across the floor's rubble (kitConnectivity: each on the floor along its length, its foot
    // a little in it; the old ones reared 2 m into the air on nothing)
    for (let k = 0; k < 5; k++) {
      const a: Vec3 = [(rng() - 0.5) * W * 0.8, 0.33, (rng() - 0.5) * D * 0.8];
      const b: Vec3 = [a[0] + (rng() - 0.5) * 3.4, 0.33 + rng() * 0.08, a[2] + (rng() - 0.5) * 3.4];
      sink.member('structureWood', a, b, 0.2, 0.18, [0, 1, 0], { colour: k % 2 ? CHAR : PLANK, decor: true, exposed: true });
    }
  });
  return sink.finish();
};

const LORRAIN_BUILDERS: Readonly<Record<string, RegionalBuilder>> = Object.freeze({
  cottage: (ctx) => maison(ctx, { bays: ctx.info.w * ctx.info.d > 52 ? ['logis', 'stable'] : ['logis'], storeys: 2 }),
  farmhouse: (ctx) => maison(ctx, { bays: ['logis', 'cart', 'stable'], storeys: 2 }),
  tavern: (ctx) => maison(ctx, { bays: ['shop', 'logis'], storeys: 3, fascia: rgb(0x3f5a46) }),
  cornershop: (ctx) => maison(ctx, { bays: ['shop', 'logis'], storeys: 2, fascia: rgb(0x7a3a2c) }),
  // (the r2 sweep, 2026-10-16: the town's sixteen row houses stood in the generic props.ts row house, its windows dark
  // plates on the render) the town house of the street rows: two or three storeys of the maison's dwelling bays, now and
  // then a shop under them (the look stream's choice), its height the plot's
  // (buildings-270, the census: the rows read Provençal — tall, narrow, three storeys; the Moselle village's photos (Dornot,
  // September 1944) show the maison lorraine low and wide, two storeys under the long canal-tile roof, the arched cart door
  // of its barn beside the dwelling on the usoir) every row house two storeys, half of them a farm with its cart door
  rowhouse: (ctx) => {
    const shop = ctx.variant() < 0.35, farm = !shop && ctx.variant() < 0.5;
    return maison(ctx, { bays: shop ? ['shop', 'logis'] : farm ? ['logis', 'cart'] : ['logis', 'logis'], storeys: 2, ...(shop ? { fascia: rgb(0x5a4a3a) } : {}) });
  },
  barn: grange,
  church,
  chapel,
  schoolhouse: mairie,
  market: halle,
  marketRow: arcades,
  tower: tour,
  granary: fournil,
  woodshed: bucher,
  ruin: ruine,
});

export const LORRAIN_STYLE: ArchitectureStyle = Object.freeze<ArchitectureStyle>({
  id: 'lorrain',
  region: 'The Moselle valley of Lorraine (Pont-à-Mousson to Metz, autumn 1944): maisons lorraines under low canal tiles, ochre crépi and Jaumont limestone',
  surfaces: {
    roof: { kind: 'canal', tint: [0.6, 0.38, 0.28] },
    stone: { kind: 'limestone', tint: [0.8, 0.69, 0.5] },
    // (buildings-270, the sourced-plaster class: under the photo set none of the map's render tones showed) the walls the
    // procedural limeRender canvas, the primary family's tone measured on it against the reference photos (the crépi's grey-beige: the map's tone, #ccba98 against #c9b48a)
    sourced: { plaster: false, wood: true },
    render: { kind: 'limeRender', seed: 0x3e55 },
    tones: {
      // the crépi: ochre (the map's own tone wins), a rose-beige and a grey lime
      // (buildings-270, on the lime render: the grey lime read lilac under the sky and the rose went muddy) a weathered
      // ochre-rose (#b79375 against #a8794e-#b09a72) and a warm grey lime (#c1b8ab against #d8cfc0)
      plaster2: (_h, s, l) => [0.075, Math.min(1, s * 0.5 + 0.26), Math.min(1, l + 0.13)],
      plaster3: (_h, s, l) => [0.1, Math.min(1, s * 0.3 + 0.12), Math.min(1, l * 0.9 + 0.3)],
    },
  },
  builders: LORRAIN_BUILDERS,
  weather: {
    plaster: [[1, 1, 1], [1.0, 0.95, 0.88], [0.96, 0.94, 0.9], [1.02, 0.97, 0.9], [0.92, 0.9, 0.86]],
    stone: [[1, 1, 1], [0.94, 0.92, 0.88], [1.02, 0.98, 0.92], [0.9, 0.88, 0.85]],
    roof: [[1, 1, 1], [0.9, 0.86, 0.8], [0.84, 0.8, 0.76], [1.04, 0.98, 0.92], [0.94, 0.9, 0.86]],
  },
  // (2026-10-07, the cost trim; the coordinator's ruling) the grey lime drawn from the rose-beige's bucket under its
  // colour ratio: the two procedural renders share one relief, so one draw and one shadow caster fewer
  foldThirdPlaster: true,
  // the gardens behind the houses: a low stone wall, a gate, the woodshed in a corner, the kitchen garden (yards.ts)
  // (the 225 gate, 2026-10-15: gateKit — each fence family hangs its own gate) the dry-stone yard's stone gate posts
  yard: { kinds: ['cottage', 'farmhouse'], fence: 'wallstone', gate: 'gatestone', shed: 'woodshed', shedSize: [3.4, 2.8], garden: true },
});
