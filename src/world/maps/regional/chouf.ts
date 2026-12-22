// src/world/maps/regional/chouf.ts — the Chouf kit (Orchard Valley: the terraced valley below the Ain Zhalta–Barouk
// cedar forest on Mount Lebanon, with Beiteddine and Deir el Qamar). The mountain village of the 19th century: houses of
// dressed cream sandstone, the central-hall house (dar) of two storeys under a hipped roof of red Marseille tiles with
// its triple-arched window (qanatir) over the door between slender columns, round-headed windows with green or
// blue-grey shutters, iron balconies; the older single-storey houses under flat earth roofs behind a low parapet with
// the stone roller (mahdala) that packs them; the hammam under small domes pierced with glass oculi (qamariyyat); the
// souk's vaulted shops behind their arches; the sabil fountain under its dome; a stone church with its open bell arch;
// the terraces' vaulted stone stores and stables; a shelled house.
import {
  LocalFrame, PartSink, faceBox, facePoint, normalize3, pick, rgb, shade, UV_MEMBER,
  type EmitOptions, type Face, type RegionalBucket, type RegionalParts, type Rgb, type Vec3,
} from './geometry.ts';
import { buildHouse, recordBody, recordShaft, roofCrown, wallPolygon, windowRhythm, type FaceName, type HouseDialect, type HouseFrame, type Opening, type RoofSpec } from './house.ts';
import { archGlazing, archHead, openBelfry } from './sarajevoParts.ts';
import { doorUnit, paneBucket, windowUnit, type WindowStyle } from './openings.ts';
import { pottedPlant, washingLine } from './dressing.ts';
import { recordShed } from './shedFall.ts';
import { bevelSpan, orientedPrism } from './millWorks.ts';
import type { ArchitectureStyle, RegionalBuildContext, RegionalBuilder } from './types.ts';
import { choufSouk } from './souqs.ts'; // props #23: the souk of Deir el-Qamar
import { finialOn, glassBosses, smoothDome } from './domes.ts';

/** Shutters and doors: the Lebanese green, a blue-grey, a turquoise, a brown. */
const SHUTTERS: readonly Rgb[] = [0x3f6a4a, 0x4f7a5a, 0x5a7488, 0x4a8a8a, 0x6a5040].map(rgb);
const FRAME = rgb(0xd8d4c8), IRON = rgb(0x262626), MARBLE = rgb(0xe4e0d6), TIMBER = rgb(0x6a5440), CHAR = rgb(0x2a2622);

function uvOffset(ctx: RegionalBuildContext): [number, number] {
  return [ctx.rng() * 7.31, ctx.rng() * 5.17];
}

/**
 * The base geometry's measured footprint (ctx.bounds; the plot where it is empty). The coordinator's rule (2026-10-05,
 * Titan's pacing bisect: a kit barn 2.4 m short of its base warehouse opened a lane the bots drove through): a kit
 * building's main body fills it.
 */
interface Footprint { w: number; d: number; cx: number; cz: number }
function footprint(ctx: RegionalBuildContext): Footprint {
  const b = ctx.bounds;
  const ok = Number.isFinite(b.minX) && Number.isFinite(b.maxX) && b.maxX - b.minX > 0.5 && b.maxZ - b.minZ > 0.5;
  const x0 = ok ? b.minX : -ctx.info.w / 2, x1 = ok ? b.maxX : ctx.info.w / 2;
  const z0 = ok ? b.minZ : -ctx.info.d / 2, z1 = ok ? b.maxZ : ctx.info.d / 2;
  return { w: x1 - x0, d: z1 - z0, cx: (x0 + x1) / 2, cz: (z0 + z1) / 2 };
}
/**
 * Emit a body centred on the footprint, its local z (a roof's ridge) along the footprint's long side. On a footprint
 * longer in x the body is turned a quarter and `front` names its local x side (-1 or +1) that then faces the lot's +z
 * (the street). `body` gets the frame's across (W) and along (D) sizes and whether it turned.
 */
function onLot(sink: PartSink, fp: Footprint, body: (W: number, D: number, turned: boolean) => void, front: -1 | 1 = -1): void {
  if (fp.w > fp.d + 0.5) sink.placed(front < 0 ? Math.PI / 2 : -Math.PI / 2, fp.cx, 0, fp.cz, () => body(fp.d, fp.w, true));
  else sink.placed(0, fp.cx, 0, fp.cz, () => body(fp.w, fp.d, false));
}

interface ChoufState {
  rng: () => number;
  look: () => number;
  shutter: Rgb;
  window: WindowStyle;
  litShare: number;
}

function stateFor(ctx: RegionalBuildContext): ChoufState {
  const rng = ctx.rng;
  const shutter = pick(rng, SHUTTERS);
  return {
    rng, look: ctx.variant, shutter,
    window: {
      frame: FRAME, frameWidth: 0.06, frameOut: 0.05, bars: 'two',
      surround: { bucket: 'stone', width: 0.14, out: 0.04, lintel: 0.16 }, sill: { bucket: 'stone', out: 0.08 },
      shutters: { colour: shade(shutter, 0.86 + rng() * 0.26), kind: 'louvred', closed: 0.3 },
    },
    litShare: 0.45,
  };
}

/**
 * A round head over an opening on a face: the glazed or dark fanlight (a half disc fanned from its centre) and the
 * dressed stone archivolt round it, a few centimetres proud (dressing).
 */
function roundHead(sink: PartSink, face: Face, u: number, spring: number, w: number, fan: 'glass' | 'curtain' | 'dark', ring = 0.13): void {
  const r = w / 2, n = 8;
  // (props census r2 sweep, Lane C 2026-10-16: the fanlight was a half disc laid on the uncut stone over the light, a
  // painted plate) an opening cut with its arch takes the fanlight at the back of its reveal; elsewhere it stays on the face
  const fo = sink.recess > 0 ? -sink.recess + 0.03 : 0.012;
  const pts: Vec3[] = [facePoint(face, u, spring, fo)];
  for (let k = 0; k <= n; k++) { const a = Math.PI * k / n; pts.push(facePoint(face, u + Math.cos(a) * r, spring + Math.sin(a) * r, fo)); }
  sink.polygon(fan, pts, { decor: true, ...(fan === 'curtain' ? { window: face.out } : {}) });
  for (let k = 0; k < n; k++) {
    const a0 = Math.PI * k / n, a1 = Math.PI * (k + 1) / n, R = r + ring;
    sink.quad('stone', facePoint(face, u + Math.cos(a0) * r, spring + Math.sin(a0) * r, 0.03), facePoint(face, u + Math.cos(a0) * R, spring + Math.sin(a0) * R, 0.03),
      facePoint(face, u + Math.cos(a1) * R, spring + Math.sin(a1) * R, 0.03), facePoint(face, u + Math.cos(a1) * r, spring + Math.sin(a1) * r, 0.03), { decor: true });
  }
}

/**
 * The two haunches of an open round arch on a face between piers whose inner edges stand at u ± a: the stone between
 * the arch's curve (springing at ys, radius r about u) and the lintel's underside at `top`, each a solid fanned from its
 * outer top corner, `depth` deep into the face.
 */
function archHaunches(sink: PartSink, face: Face, u: number, ys: number, r: number, a: number, top: number, depth: number): void {
  const n = 6;
  const left: Array<[number, number]> = [[u - a, top], [u - a, ys]];
  for (let k = 0; k <= n; k++) { const t = Math.PI - (Math.PI / 2) * k / n; left.push([u + Math.cos(t) * r, ys + Math.sin(t) * r]); }
  left.push([u, top]);
  const right: Array<[number, number]> = [[u + a, top], [u, top]];
  for (let k = 0; k <= n; k++) { const t = Math.PI / 2 - (Math.PI / 2) * k / n; right.push([u + Math.cos(t) * r, ys + Math.sin(t) * r]); }
  right.push([u + a, ys]);
  // dressing: the piers and the lintel carry the collision (a haunch in every band ran the shell to its part cap). Each
  // haunch is concave: it is laid as convex wedges fanned from its outer corner (a prism's caps fan from its own ends)
  for (const poly of [left, right]) {
    const c = poly[0];
    for (let i = 1; i + 1 < poly.length; i++) {
      const a2 = poly[i], b2 = poly[i + 1];
      if (Math.abs((a2[0] - c[0]) * (b2[1] - c[1]) - (b2[0] - c[0]) * (a2[1] - c[1])) < 1e-4) continue;
      wallPolygon(sink, 'stone', face, [c, a2, b2], depth, { decor: true });
    }
  }
}

/** Run `body` with the sink's reveal depth set to `recess` (an uncut head reads as on the face). */
function withRecess(sink: PartSink, recess: number, body: () => void): void {
  const prior = sink.recess;
  sink.recess = recess;
  try { body(); } finally { sink.recess = prior; }
}

function dialect(st: ChoufState): HouseDialect {
  return {
    window: (sink, face, o, y0) => {
      if (o.kind === 'loft') { windowUnit(sink, face, o.u, y0 + o.y0, o.w, o.h, { ...st.window, shutters: null, bars: 'none' }, st.rng, 0); return; }
      windowUnit(sink, face, o.u, y0 + o.y0, o.w, o.h, st.window, st.rng, st.litShare);
      // the round head over the rectangular light: the arched window of the mountain house (cut with its arch where the
      // builder gives the opening one, the fanlight then in the reveal)
      const fan = paneBucket(st.rng, 0.3);
      if (o.arch) withRecess(sink, sink.recess, () => roundHead(sink, face, o.u, y0 + o.y0 + (o.arch!.spring ?? o.h), o.w, fan));
      else withRecess(sink, 0, () => roundHead(sink, face, o.u, y0 + o.y0 + o.h + 0.02, o.w, fan));
    },
    door: (sink, face, o, y0, frame) => {
      const big = o.w >= 1.3, floorY = frame.floors[o.storey] + o.y0;
      // (round 4, the sealed lane's census v8: a hand cart seated by collision stood in the stoop, five dressing steps
      // reaching 1.5 m out from the mountain house's 0.85 m base course) a door up a high base course is reached by a
      // solid flight along the façade — its landing before the door, its steps rising to it beside the wall, 0.75 m out
      // (inside the kit's 0.8 m plot slack) — so carts and hulls meet the steps where they are drawn
      // (the flight runs to whichever side of the door the façade has room for; with room on neither, the old stoop)
      const lw = o.w + 0.4, tread = 0.28, n = Math.max(2, Math.ceil(floorY / 0.24));
      const room = (d: number) => face.width / 2 - 0.15 - d * o.u - lw / 2 >= n * tread;
      const dir = room(1) ? 1 : room(-1) ? -1 : 0;
      const flight = o.storey === 0 && floorY > 0.3 && dir !== 0;
      doorUnit(sink, face, o.u, y0 + o.y0, o.w, o.h, {
        leaf: shade(st.shutter, 0.8), frame: { bucket: 'stone', width: 0.2, out: 0.06 }, transom: false, steps: flight ? null : { bucket: 'stone' }, leafKind: 'panel',
      }, floorY);
      if (flight) {
        const out = 0.75;
        const flightTop = (k: number) => floorY * k / (n + 1);
        faceBox(sink, 'stone', face, o.u, (floorY - 0.02 - 0.3) / 2, out / 2, lw, floorY - 0.02 + 0.3, out);
        for (let k = 1; k <= n; k++) {
          const u0 = o.u + dir * (lw / 2 + (n - k) * tread);
          faceBox(sink, 'stone', face, u0 + dir * tread / 2, (flightTop(k) - 0.3) / 2, out / 2, tread + 0.004, flightTop(k) + 0.3, out);
        }
      }
      if (big || o.kind === 'gate') {
        if (o.arch) withRecess(sink, sink.recess, () => roundHead(sink, face, o.u, y0 + o.y0 + (o.arch!.spring ?? o.h), o.w, 'glass', 0.18));
        else withRecess(sink, 0, () => roundHead(sink, face, o.u, y0 + o.y0 + o.h + 0.02, o.w + 0.1, 'glass', 0.18));
      }
    },
  };
}

/** The red Marseille-tile hip of the 19th-century house. */
const tileHip = (pitch: number): RoofSpec => ({ kind: 'hip', pitchDeg: pitch, eave: 0.5, verge: 0.5, thickness: 0.12, bucket: 'roof', ridge: 'saddle' });

// ---- (dome-detail-275) the Marseille tiles in relief ----

const lerp3 = (a: Vec3, ka: number, b: Vec3, kb: number): Vec3 => [a[0] * ka + b[0] * kb, a[1] * ka + b[1] * kb, a[2] * ka + b[2] * kb];
const cross3 = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

/** A convex polygon wound to face `toward` (dome-detail-275). */
function facing(sink: PartSink, bucket: RegionalBucket, pts: Vec3[], toward: Vec3, opts: EmitOptions): void {
  const n = cross3(lerp3(pts[1], 1, pts[0], -1), lerp3(pts[2], 1, pts[0], -1));
  sink.polygon(bucket, n[0] * toward[0] + n[1] * toward[1] + n[2] * toward[2] >= 0 ? pts : [...pts].reverse(), opts);
}

/**
 * A roof slope in its own terms (dome-detail-275, as dalmatian.ts lays its canal tiles): a point `v` up the slope from
 * the eave's edge, `t` along it, `h` off the covering; `lim(v)` how far either way the slope reaches at `v` (a hip
 * closing it: `closes`); `reach` its run to the ridge.
 */
interface TileSlope {
  at: (v: number, t: number, h: number) => Vec3; n: Vec3; up: Vec3; along: Vec3; lim: (v: number) => number;
  reach: number; side: 1 | -1; end: boolean; closes: boolean;
}

function tileSlope(rg: HouseFrame['roof'], roof: RoofSpec, side: 1 | -1, end: boolean): TileSlope {
  const cosP = 1 / Math.hypot(1, rg.tanP), sinP = rg.tanP * cosP, xe = rg.s + roof.eave;
  const D = rg.halfD + (rg.hipVerge ?? roof.verge), hip = rg.kind === 'hip';
  if (end) {
    const ye = rg.topAt(0, side * D) ?? rg.eaveY;
    return {
      at: (v, t, h) => [t, ye + sinP * v + cosP * h, side * (D - cosP * v + sinP * h)], n: [0, cosP, side * sinP], up: [0, sinP, -side * cosP],
      along: [1, 0, 0], lim: (v) => xe - cosP * v, reach: (D - rg.ridgeHalf) / cosP, side, end, closes: true,
    };
  }
  const ye = rg.topAt(side * xe, 0) ?? rg.eaveY;
  const up: Vec3 = [-side * cosP, sinP, 0], n: Vec3 = [side * sinP, cosP, 0];
  return {
    at: (v, t, h) => [side * xe + up[0] * v + n[0] * h, ye + up[1] * v + n[1] * h, t], n, up, along: [0, 0, 1],
    lim: (v) => (hip ? rg.ridgeHalf + xe - cosP * v : D), reach: xe / cosP, side, end, closes: hip,
  };
}

/** The Marseille tile's course up the slope (its visible length) and its width across it (dome-detail-275). */
const MARS_COURSE = 0.36, MARS_ROW = 0.23;

/**
 * One row of Marseille tiles' interlock (dome-detail-275): the raised roll where each tile's edge locks over its
 * neighbour's, run down the slope from `v0` to `v1` at `t`, closed at both ends (near joinery: at range the courses
 * carry the roof).
 */
function tileRib(sink: PartSink, sl: TileSlope, t: number, v0: number, v1: number, tone: number): void {
  const w = 0.045, hh = 0.034, o: EmitOptions = { decor: true, fine: true, shade: tone };
  const A0 = sl.at(v0, t - w, -0.006), B0 = sl.at(v0, t, hh), C0 = sl.at(v0, t + w, -0.006);
  const A1 = sl.at(v1, t - w, -0.006), B1 = sl.at(v1, t, hh), C1 = sl.at(v1, t + w, -0.006);
  facing(sink, 'roof', [A0, B0, B1, A1], lerp3(sl.along, -1, sl.n, 0.7), o);
  facing(sink, 'roof', [B0, C0, C1, B1], lerp3(sl.along, 1, sl.n, 0.7), o);
  facing(sink, 'roof', [A0, B0, C0], lerp3(sl.up, -1, sl.n, 0), { ...o, shade: tone * 0.7 });
  facing(sink, 'roof', [A1, B1, C1], sl.up, o);
}

/**
 * A course's butt across the slope (dome-detail-275): the tiles' noses a finger high at `v`, the course thinning up
 * the slope to the next; `ends` closes its ends (a run's first and last length: the lengths between abut).
 */
function tileCourse(sink: PartSink, sl: TileSlope, v: number, t0: number, t1: number, tone: number, ends: readonly [boolean, boolean]): void {
  const len = MARS_COURSE * 1.08, b = 0.032;
  const l0 = sl.lim(v), l1 = sl.lim(v + len);
  const a0 = Math.max(t0, -l0), a1 = Math.min(t1, l0), c0 = Math.max(t0, -l1), c1 = Math.min(t1, l1);
  if (a1 - a0 < 0.2 || c1 - c0 < 0.05) return;
  const o: EmitOptions = { decor: true, shade: tone };
  const A0 = sl.at(v, a0, -0.01), A1 = sl.at(v, a1, -0.01), B0 = sl.at(v, a0, b), B1 = sl.at(v, a1, b), C0 = sl.at(v + len, c0, -0.01), C1 = sl.at(v + len, c1, -0.01);
  facing(sink, 'roof', [A0, A1, B1, B0], lerp3(sl.up, -1, sl.n, 0), { ...o, shade: tone * 0.72 });
  facing(sink, 'roof', [B0, B1, C1, C0], sl.n, o);
  if (ends[0] || a0 > t0 || c0 > t0) facing(sink, 'roof', [A0, B0, C0], lerp3(sl.along, -1, sl.n, 0), { ...o, fine: true });
  if (ends[1] || a1 < t1 || c1 < t1) facing(sink, 'roof', [A1, B1, C1], sl.along, { ...o, fine: true });
}

/**
 * The red Marseille tiles of a hip in relief (dome-detail-275; the roof bar: "roofs in courses, in relief"): on each
 * slope the courses' butts across it a tile's length apart, each length of a course its own fired tone, the eave's
 * courses darker with the wet and the lichen, a block of newer tiles relaid brighter; the rows' interlocking rolls down
 * the slope a tile's width apart, cut at the hips (near joinery). Dressing: the slab keeps the collision. Left open (a
 * hand clear all round) over the stripped patch the war wear opened (HouseFrame.roofPatch).
 */
function marseilleTiles(sink: PartSink, frame: HouseFrame, look: () => number): void {
  const rg = frame.roof, roof = frame.spec.roof, hole = frame.roofPatch, pad = 0.06;
  if (rg.kind !== 'gable' && rg.kind !== 'hip') return;
  const cosP = 1 / Math.hypot(1, rg.tanP), xe = rg.s + roof.eave;
  const slopes = [tileSlope(rg, roof, 1, false), tileSlope(rg, roof, -1, false)];
  if (rg.kind === 'hip' && rg.hipTan === undefined && rg.ridgeHalf < rg.halfD + roof.verge - 0.05) slopes.push(tileSlope(rg, roof, 1, true), tileSlope(rg, roof, -1, true));
  for (const sl of slopes) {
    const top = sl.reach - 0.12 / cosP;
    const gap = hole && !sl.end && hole.side === sl.side ? { v0: (xe - hole.x1 - pad) / cosP, v1: (xe - hole.x0 + pad) / cosP, t0: hole.z0 - pad, t1: hole.z1 + pad } : null;
    const L = sl.lim(0), span = 2 * L - 0.16;
    // the relaid block: a few square metres of newer, brighter tiles
    const rw = 1.0 + look() * 1.6, rv = 0.6 + look() * top * 0.4, rt = (look() - 0.5) * Math.max(0, span - rw - 2);
    const relaid = !sl.end && look() < 0.7 ? { t0: rt - rw / 2, t1: rt + rw / 2, v0: rv, v1: rv + 0.8 + look() * 1.2 } : null;
    const inRelaid = (v: number, t: number) => !!relaid && v >= relaid.v0 && v < relaid.v1 && t > relaid.t0 && t < relaid.t1;
    // the courses' butts across the slope, a few metres a length, left out over the patch
    for (let v = 0.02; v < top - 0.25; v += MARS_COURSE) {
      const lv = sl.lim(v), len = MARS_COURSE * 1.08;
      const runs: Array<[number, number]> = gap && v + len > gap.v0 && v < gap.v1 ? [[-lv, gap.t0], [gap.t1, lv]] : [[-lv, lv]];
      const wet = v < 0.8 ? 0.8 : v < 1.6 ? 0.9 : 1;
      for (const [c0, c1] of runs) {
        // the lengths break at the relaid block's edges so it reads as a patch
        const stops = relaid && v >= relaid.v0 && v < relaid.v1 ? [relaid.t0, relaid.t1].filter((s) => s > c0 + 0.25 && s < c1 - 0.25) : [];
        for (let t = c0; t < c1 - 0.2;) {
          const next = stops.find((s) => s > t + 0.2);
          const w = Math.min(c1 - t, 2.0 + look() * 2.4, next !== undefined ? next - t : Infinity);
          // (the roof sweep: the relaid block within +12 % of the covering's tone, not a bright band)
          const tone = inRelaid(v, t + w / 2) ? 1.06 + look() * 0.06 : (0.82 + look() * 0.18) * wet;
          tileCourse(sink, sl, v + (look() - 0.5) * 0.02, t, t + w, tone, [t === c0, t + w >= c1]);
          t += w;
        }
      }
    }
    // the rows' rolls down the slope (near), cut at the hips and round the patch
    const n = Math.max(2, Math.round(span / MARS_ROW));
    for (let k = 0; k < n; k++) {
      const t = -L + 0.08 + (k + 0.5) * span / n;
      const vEnd = sl.closes ? Math.min(top, (L - Math.abs(t) - 0.08) / cosP) : top;
      if (vEnd < 0.3) continue;
      const spans: Array<[number, number]> = gap && t + 0.05 > gap.t0 && t - 0.05 < gap.t1 ? [[0.02, Math.min(vEnd, gap.v0)], [gap.v1, vEnd]] : [[0.02, vEnd]];
      for (const [a, b] of spans) if (b - a > 0.2) tileRib(sink, sl, t, a, b, 0.86 + look() * 0.16);
    }
  }
}
/** The rolled clay-lime of an earth roof: the domes' limewash canvas painted down to the packed earth's grey-brown. */
const CLAY_LIME: Rgb = [0.7, 0.62, 0.52];
/**
 * The older flat earth roof behind a low parapet. (round 5, gauntlet wave 251 and the facades lane's read of it: the
 * roof took the walls' bucket and printed their ashlar): the rolled earth is the limewash bucket the domes already draw
 * (no new material) painted clay, inside a parapet of the walls' stone; its spouts (mizrab) through the parapet.
 */
const earthRoof = (parapet = 0.45): RoofSpec => ({
  kind: 'flat', pitchDeg: 0, eave: 0.12, verge: 0.12, thickness: 0.3, bucket: 'plaster', parapet, parapetBucket: 'stone', tint: CLAY_LIME,
});
/** The share of the village's one-storey houses still under the flat earth roof; the rest have taken the red tile. */
const EARTH_SHARE = 0.3;

/**
 * The spouts (mizrab) that throw the rain off an earth roof: a stone channel through the parapet at the roof's level,
 * standing half a metre proud of the wall, on the given sides (dressing). `along` spaces them on each side.
 */
function spouts(sink: PartSink, frame: HouseFrame, sides: ReadonlyArray<'left' | 'right' | 'back'>, look: () => number): void {
  const roof = frame.spec.roof, rg = frame.roof;
  const e = roof.eave, y = frame.eaveY + roof.thickness, th = 0.22, out = 0.5, half = 0.09;
  for (const side of sides) {
    const len = side === 'back' ? rg.s + e : rg.halfD + e;
    const n = len > 3.2 ? 2 : 1;
    for (let k = 0; k < n; k++) {
      const a = (n === 1 ? 0 : (k === 0 ? -0.45 : 0.45)) * len + (look() - 0.5) * 0.6;
      if (side === 'back') {
        const z0 = -rg.halfD - e - out, z1 = -rg.halfD - e + th;
        sink.span('stone', a - half, y - 0.1, z0, a + half, y + 0.05, z1, { decor: true });
      } else {
        const sx = side === 'left' ? -1 : 1, x0 = sx * (rg.s + e - th), x1 = sx * (rg.s + e + out);
        sink.span('stone', Math.min(x0, x1), y - 0.1, a - half, Math.max(x0, x1), y + 0.05, a + half, { decor: true });
      }
    }
  }
}

/** The stone roller (mahdala) lying on a flat earth roof (dressing). */
function roller(sink: PartSink, frame: HouseFrame, look: () => number): void {
  const y = frame.eaveY + 0.3, x = (look() - 0.5) * frame.roof.s, z = (look() - 0.5) * frame.roof.halfD;
  sink.cylinder('stone', [x - 0.35, y + 0.2, z], 'x', 0.7, 0.2, 8, { decor: true, shade: 0.9 });
}

/**
 * The triple-arched window (qanatir) over the house's door on the upper floor: three tall round-headed lights close
 * together, two slender marble columns between them, a balcony slab and its iron rail under them (dressing; the
 * three openings are the house's own, cut into the wall).
 */
function qanatir(sink: PartSink, face: Face, u: number, floorY: number, rng: () => number, reveal = 0, top = Infinity): void {
  const w = 0.82, h = 2.0, step = 0.98, sill = 0.35;
  // (the r2 sweep: the lights are cut with their arches, `reveal` deep: the fanlights at the back of it)
  for (const k of [-1, 0, 1]) {
    const fan = paneBucket(rng, 0.5);
    withRecess(sink, reveal, () => roundHead(sink, face, u + k * step, floorY + sill + h + (reveal > 0 ? 0 : 0.02), w, fan, 0.1));
  }
  for (const k of [-0.5, 0.5]) {
    sink.cylinder('stone', facePoint(face, u + k * step, floorY + sill, 0.1), 'y', h + 0.05, 0.075, 8, { colour: MARBLE, decor: true });
    faceBox(sink, 'stone', face, u + k * step, floorY + sill + h + 0.08, 0.1, 0.24, 0.14, 0.2, { decor: true });
    // (dome-detail-275) the column's base block on the sill
    faceBox(sink, 'stone', face, u + k * step, floorY + sill - 0.05, 0.1, 0.22, 0.1, 0.2, { decor: true, shade: 1.04 });
  }
  // (dome-detail-275) the arcade framed as the Chouf's houses frame it: a dressed pilaster either side standing proud to
  // the cornice, a keystone in each arch, a marble roundel in each spandrel between the arches
  const crown = floorY + sill + h + w / 2 + 0.1, pu = 1.5 * step + 0.12;
  const pTop = Math.min(top, crown + 0.3);
  for (const e of [-1, 1]) faceBox(sink, 'stone', face, u + e * pu, (floorY + 0.02 + pTop) / 2, 0.04, 0.24, pTop - floorY - 0.02, 0.08, { decor: true, shade: 1.04 }, { back: true });
  for (const k of [-1, 0, 1]) {
    const kTop = Math.min(pTop, crown + 0.16);
    if (kTop - (crown - 0.14) > 0.18) faceBox(sink, 'stone', face, u + k * step, (crown - 0.14 + kTop) / 2, 0.05, 0.16, kTop - crown + 0.14, 0.1, { decor: true, shade: 1.07 }, { back: true });
  }
  for (const k of [-0.5, 0.5]) {
    const cy = floorY + sill + h + w / 2 + 0.08, rr = 0.11, disc: Vec3[] = [];
    for (let i = 0; i < 8; i++) { const a = Math.PI * 2 * i / 8; disc.push(facePoint(face, u + k * step + Math.cos(a) * rr, cy + Math.sin(a) * rr, 0.015)); }
    sink.polygon('stone', disc, { decor: true, fine: 'near', tint: [1.12, 1.1, 1.06] });
  }
  // the balcony: a slab on corbels, the iron rail
  faceBox(sink, 'stone', face, u, floorY - 0.06, 0.45, step * 3 + 0.5, 0.16, 0.9, { decor: true });
  for (const k of [-1.5, 0, 1.5]) faceBox(sink, 'stone', face, u + k * step * 0.95, floorY - 0.3, 0.3, 0.2, 0.36, 0.6, { decor: true });
  faceBox(sink, 'structureMetal', face, u, floorY + 0.95, 0.86, step * 3 + 0.45, 0.04, 0.04, { colour: IRON, decor: true });
  // (the r2 sweep: the balusters stood 3 cm over the slab, floating) on it
  // (259, the far-view census: the rail on balusters all fine joinery stood 0.8 m over the slab at range) the end ones
  // at any range
  for (let k = 0; k <= 12; k++) faceBox(sink, 'structureMetal', face, u - (step * 3 + 0.4) / 2 + (step * 3 + 0.4) * k / 12, floorY + 0.49, 0.86, 0.025, 0.94, 0.025, { colour: IRON, decor: true, fine: k > 0 && k < 12 });
}

interface DarOpts { storeys: 1 | 2; roof: 'tile' | 'earth'; qanatir?: boolean; stair?: boolean }

/**
 * The dar dressed to the hammam's and the church's vocabulary (dome-detail-275; the work list: "a dome on a building
 * that's just so low detailed", the house beside it plain): the base course capped by its chamfered coping; the dressed
 * quoins up the four corners (the stair's corner from its head); the moulded cornice in two steps under the eaves; on
 * the tile hip the Marseille tiles in relief; on the earth roof the parapet's coping; the weather on the sandstone — the
 * rain's grey run down from the cornice between the lights, stones patched in another quarry's shade low on the side and
 * back walls.
 */
function darDress(sink: PartSink, frame: HouseFrame, openings: readonly Opening[],
  o: { W: number; D: number; stairTop: number | null; tile: boolean; street: FaceName }, look: () => number): void {
  const { W, D } = o, y0 = frame.floors[0], eave = frame.eaveY, cb = eave - 0.28, F = frame.faces;
  // the base course's coping, the cornice
  sink.band('stone', -W / 2 - 0.16, y0 - 0.07, -D / 2 - 0.16, W / 2 + 0.16, y0 + 0.03, D / 2 + 0.16, { decor: true, shade: 1.05 });
  sink.band('stone', -W / 2 - 0.05, cb, -D / 2 - 0.05, W / 2 + 0.05, cb + 0.1, D / 2 + 0.05, { decor: true, shade: 0.96 });
  sink.band('stone', -W / 2 - 0.13, cb + 0.1, -D / 2 - 0.13, W / 2 + 0.13, eave, D / 2 + 0.13, { decor: true, shade: 1.05 });
  // the quoins (the right face's back corner from the outside stair's head)
  for (const [f1, f2] of [['front', 'right'], ['right', 'back'], ['back', 'left'], ['left', 'front']] as const) {
    quoinRun(sink, F[f1], 1, f1 === 'right' && o.stairTop !== null ? o.stairTop + 0.1 : y0 + 0.03, cb, 0, look, 0.45);
    quoinRun(sink, F[f2], -1, y0 + 0.03, cb, 1, look, 0.45);
  }
  // the stone bench (mastaba) against the base course on the door's free side, where the front has room for it
  const sf = F[o.street];
  if (sf.width / 2 > 3.4) faceBox(sink, 'stone', sf, -2.45, 0.21, 0.12 + 0.21, 1.3, 0.46, 0.42, { decor: true, shade: 0.94 }, { back: true });
  if (o.tile) marseilleTiles(sink, frame, look);
  else {
    // the parapet's coping, a hand proud of it all round
    const roof = frame.spec.roof, P = eave + roof.thickness + (roof.parapet ?? 0), ox = W / 2 + roof.eave + 0.04, oz = D / 2 + roof.eave + 0.04;
    const ix = W / 2 + roof.eave - 0.26, iz = D / 2 + roof.eave - 0.26, oo: EmitOptions = { decor: true, shade: 1.06 };
    sink.span('stone', -ox, P - 0.02, iz, ox, P + 0.07, oz, oo);
    sink.span('stone', -ox, P - 0.02, -oz, ox, P + 0.07, -iz, oo);
    sink.span('stone', -ox, P - 0.02, -iz, -ix, P + 0.07, iz, oo);
    sink.span('stone', ix, P - 0.02, -iz, ox, P + 0.07, iz, oo);
  }
  // the weather: the rain's grey down from the cornice, clear of the openings; patched stones low on the side and back
  for (const name of ['front', 'right', 'back', 'left'] as const) {
    const f = F[name], clear = openings.filter((p) => p.face === name).map((p) => [p.u - p.w / 2 - 0.45, p.u + p.w / 2 + 0.45] as const);
    for (let k = 0; k < 2; k++) {
      const u = (look() - 0.5) * (f.width - 1.6), w = 0.35 + look() * 0.35, len = 1.0 + look() * 1.4;
      if (look() > 0.7 || clear.some(([a, b]) => u + w / 2 > a && u - w / 2 < b) || (o.stairTop !== null && name === 'right')) continue;
      faceBox(sink, 'stone', f, u, cb - len / 2, 0.004, w, len, 0.008,
        { decor: true, tint: [0.86, 0.85, 0.83], shadeAt: (p: Vec3) => Math.min(1, 0.76 + 0.24 * (cb - p[1]) / len) });
    }
    if (name === o.street) continue;
    for (let k = 0; k < 3; k++) {
      const u = (look() - 0.5) * (f.width - 1.6), y = y0 + 0.18 + look() * 0.55, warm = look() < 0.5;
      faceBox(sink, 'stone', f, u, y, 0.006, 0.42 + look() * 0.4, 0.3, 0.012,
        { decor: true, fineSides: true, tint: warm ? [1.03, 1.0, 0.95] : [0.93, 0.93, 0.91], shade: 0.96 + look() * 0.08 });
    }
  }
}

/**
 * The village house: one or two storeys of dressed sandstone, round-headed windows, the arched door; the dar's upper
 * floor carries the triple arch over its door; a red tile hip or a flat earth roof with its parapet and roller; an
 * outside stair up the side to the upper floor or the roof.
 */
function dar(ctx: RegionalBuildContext, opts: DarOpts): RegionalParts {
  const sink = new PartSink(uvOffset(ctx));
  const st = stateFor(ctx), rng = st.rng, look = st.look;
  const fp = footprint(ctx);
  const stair = !!opts.stair;
  const storeyH = [3.3 + rng() * 0.3, 3.4];
  const storeys = Array.from({ length: opts.storeys }, (_, i) => ({ h: storeyH[i], wall: 'stone' as RegionalBucket }));
  const roof = opts.roof === 'tile' ? tileHip(24 + rng() * 5) : earthRoof();
  // the window dialect cuts the triple arch's three lights as plain openings; the qanatir dressing heads them
  const plain = dialect(st);
  onLot(sink, fp, (Wf, Df, turned) => {
    // the outside stair takes a metre on the body's +x side, the house the rest of the footprint; the street front is
    // the face toward the lot's +z — the end (front) on a deep lot, the long side (left) on a wide one
    const sw = stair ? 1.05 : 0;
    const W = Math.max(4.2, Wf - sw - 0.1), D = Math.max(5.5, Df - 0.1), shift = -sw / 2;
    // (dome-detail-275) the chimney stands a little higher, under its cap on stubs
    const chX = -W * 0.2, chZ = -D * 0.2, chAbove = 0.95;
    const street: FaceName = turned ? 'left' : 'front', rear: FaceName = turned ? 'right' : 'back';
    const sides: FaceName[] = turned ? ['front', 'back'] : ['left', 'right'];
    const streetLen = turned ? D : W, sideLen = turned ? W : D;
    const openings: Opening[] = [];
    const doorU = 0;
    openings.push({ face: street, storey: 0, kind: 'door', u: doorU, w: opts.storeys > 1 ? 1.35 : 1.1, y0: 0, h: 2.3 });
    for (const o of windowRhythm(street, 0, streetLen, { w: 0.85, h: 1.45, sill: 1.0, spacing: 2.3, margin: 0.9, avoid: [[doorU - 0.9, doorU + 0.9]], max: 2 })) openings.push(o);
    if (opts.storeys > 1) {
      if (opts.qanatir) for (const k of [-1, 0, 1]) openings.push({ face: street, storey: 1, kind: 'window', u: doorU + k * 0.98, w: 0.82, y0: 0.35, h: 2.0 });
      for (const o of windowRhythm(street, 1, streetLen, { w: 0.85, h: 1.5, sill: 0.9, spacing: 2.4, margin: 0.9, avoid: opts.qanatir ? [[doorU - 1.6, doorU + 1.6]] : [], max: 2 })) openings.push(o);
    }
    for (let s = 0; s < opts.storeys; s++) {
      for (const face of sides) for (const o of windowRhythm(face, s, sideLen, { w: 0.8, h: 1.35, sill: 1.0, spacing: 2.8, margin: 1.2, max: 3 })) openings.push(o);
      for (const o of windowRhythm(rear, s, streetLen, { w: 0.8, h: 1.35, sill: 1.0, spacing: 2.8, margin: 1.2, max: 2 })) openings.push(o);
    }
    const triple = new Set(opts.qanatir ? [-0.98, 0, 0.98].map((k) => (doorU + k).toFixed(2)) : []);
    // (props census r2 sweep, Lane C 2026-10-16) the arched lights and the big door cut with their arches (the round
    // heads' fanlights were painted on the stone over them); the triple arch's lights keep the qanatir's own heads
    for (let k = 0; k < openings.length; k++) {
      const o = openings[k];
      const tripled = o.storey === 1 && o.face === street && triple.has(o.u.toFixed(2));
      if (o.kind === 'window' || (o.kind === 'door' && o.w >= 1.3)) openings[k] = { ...o, arch: {} };
      void tripled;
    }
    sink.placed(0, shift, 0, 0, () => {
      const frame = buildHouse(sink, {
        // (round 2, wave 123: "no plinths"): the mountain house's high base course, standing proud of the walls
        w: W, d: D, plinth: { h: 0.85, out: 0.12, bucket: 'stone' }, storeys, roof, gableBucket: 'stone', openings,
        chimneys: opts.roof === 'tile' ? [{ x: chX, z: chZ, sx: 0.55, sz: 0.55, above: chAbove, bucket: 'stone', cap: 'none' }] : [],
        gutters: null, verge: null, reveal: 0.3, spall: null,
      }, {
        ...plain,
        window: (s, face, o, y0, frame) => {
          if (o.storey === 1 && o.face === street && triple.has(o.u.toFixed(2))) {
            windowUnit(s, face, o.u, y0 + o.y0, o.w, o.h, { ...st.window, shutters: null, bars: 'two', surround: null }, rng, 0.55);
            return;
          }
          plain.window(s, face, o, y0, frame);
          // (dome-detail-275) the keystone at the round head's crown, where the cornice leaves it room
          if (o.kind === 'window' && o.arch) {
            const crown = y0 + o.y0 + (o.arch.spring ?? o.h) + o.w / 2 + 0.13, kTop = Math.min(crown + 0.08, frame.eaveY - 0.3);
            if (kTop - crown + 0.16 > 0.2) faceBox(s, 'stone', face, o.u, (crown - 0.16 + kTop) / 2, 0.05, 0.17, kTop - crown + 0.16, 0.1, { decor: true, shade: 1.07 }, { back: true });
          }
        },
        door: (s, face, o, y0, frame) => {
          plain.door(s, face, o, y0, frame);
          if (o.storey !== 0 || o.kind !== 'door') return;
          const base = y0 + o.y0;
          // (dome-detail-275) the Levant's ablaq at the door: an arched door's archivolt in voussoirs of the dark stone
          // between the cream, standing proud of its ring; a square-headed door's joggled lintel in the two stones, its
          // middle block keyed up and down into its neighbours
          if (o.arch) {
            const sp = base + (o.arch.spring ?? o.h), r0 = o.w / 2 - 0.01, r1 = o.w / 2 + 0.22, n = 9;
            for (let j = 0; j < n; j++) {
              const a = Math.PI * j / n, b = Math.PI * (j + 1) / n, P = (t: number, rr: number) => facePoint(face, o.u + Math.cos(t) * rr, sp + Math.sin(t) * rr, 0.03);
              orientedPrism(s, 'stone', [P(a, r0), P(a, r1), P(b, r1), P(b, r0)], face.out, 0.035,
                { decor: true, ...(j % 2 ? { tint: [0.62, 0.58, 0.54] as Rgb, shade: 0.92 } : { shade: 1.05 }) });
            }
          } else {
            const lw = o.w + 0.56, yb = base + o.h + 0.2, nb = 5, bw = lw / nb;
            for (let j = 0; j < nb; j++) {
              const key = j === (nb - 1) / 2, ya = yb - (key ? 0.06 : 0), yt = yb + 0.36 + (key ? 0.08 : 0);
              faceBox(s, 'stone', face, o.u - lw / 2 + (j + 0.5) * bw, (ya + yt) / 2, 0.035, bw - 0.012, yt - ya, 0.07,
                { decor: true, ...(j % 2 ? { tint: [0.62, 0.58, 0.54] as Rgb, shade: 0.92 } : { shade: 1.05 }) }, { back: true });
            }
          }
        },
      });
      // a string course between the storeys and the cornice under the eaves
      if (opts.storeys > 1) sink.band('stone', -W / 2 - 0.05, frame.floors[1] - 0.12, -D / 2 - 0.05, W / 2 + 0.05, frame.floors[1] + 0.06, D / 2 + 0.05, { decor: true });
      if (opts.qanatir && opts.storeys > 1) qanatir(sink, frame.faces[street], doorU, frame.floors[1], rng, 0.3, frame.eaveY - 0.28);
      if (opts.roof === 'earth') { roller(sink, frame, look); spouts(sink, frame, ['left', 'back'], look); }
      // the outside stair up the +x side to the upper floor (or the roof), its parapet (structural wedge, dressed treads)
      if (stair) {
        const f = frame.faces.right, top = opts.storeys > 1 ? frame.floors[1] : frame.eaveY;
        const run = Math.min(D - 1.6, top / 0.19 * 0.28), width = 0.95;
        const u0 = D / 2 - 0.4 - run;
        const wedge: Array<[number, number]> = [[u0, -0.3], [D / 2 - 0.4, -0.3], [D / 2 - 0.4, top - 0.12], [u0, 0.1]];
        const pts = wedge.map(([u, y]) => facePoint(f, u, y, width)).reverse();
        sink.prism('stone', pts, [-f.out[0], -f.out[1], -f.out[2]], width);
        const steps = Math.max(5, Math.round(top / 0.19));
        for (let k = 0; k < steps; k++) {
          const a = u0 + run * k / steps, b = u0 + run * (k + 1) / steps;
          faceBox(sink, 'stone', f, (a + b) / 2, top * (k + 1) / steps - 0.08, width / 2, b - a + 0.004, 0.16, width, { decor: true });
        }
        // the stair's foot carries on to the body's end as a low terrace wall (the stair and the house fill the lot)
        if (u0 > -D / 2 + 0.6) faceBox(sink, 'stone', f, (-D / 2 + u0) / 2, 0.3, width / 2, u0 + D / 2, 0.9, width);
      }
      const rf = frame.faces[rear], sf = frame.faces[street];
      if (look() < 0.5 && opts.storeys > 1) washingLine(sink, rf, -rf.width / 2 + 0.6, Math.min(rf.width / 2 - 0.6, -rf.width / 2 + 3.4), frame.floors[1] + 2.1, look);
      // (beside the door on the side its flight leaves free)
      if (look() < 0.6) { const p = facePoint(sf, doorU - 1.0, 0.1, 0.5); pottedPlant(sink, p[0], p[1], p[2], 0.42, look); }
      darDress(sink, frame, openings, { W, D, stairTop: stair ? (opts.storeys > 1 ? frame.floors[1] : frame.eaveY) : null, tile: opts.roof === 'tile', street }, look);
      // (dome-detail-275) the chimney's cap on four stubs over the smoke's gaps, the oversailing course under it
      if (opts.roof === 'tile') {
        const t = (frame.roof.topAt(chX, chZ) ?? frame.roof.ridgeTopY) + chAbove, h = 0.275, c = 0.14;
        sink.span('stone', chX - h - 0.05, t - 0.34, chZ - h - 0.05, chX + h + 0.05, t - 0.22, chZ + h + 0.05, { decor: true, shade: 0.9 });
        for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const) sink.span('stone', chX + sx * h - (sx > 0 ? c : 0), t, chZ + sz * h - (sz > 0 ? c : 0), chX + sx * h + (sx < 0 ? c : 0), t + 0.26, chZ + sz * h + (sz < 0 ? c : 0), { shade: 0.62 });
        sink.span('stone', chX - h - 0.08, t + 0.26, chZ - h - 0.08, chX + h + 0.08, t + 0.36, chZ + h + 0.08, { shade: 0.58 });
      }
    });
  }, -1);
  return sink.finish();
}

/** The gilt brass of a dome's finial (an alem). */
const BRASS = rgb(0xa8843c);

/**
 * A plastered dome of radius `r` springing at height y over (x, z), as the Levant built them over a bath's rooms and a
 * sabil (dome-detail-275; it was six stacked frustums of fourteen flat facets): the shell stilted a little over two
 * stepped haunch rings, turned smooth (domes.ts); limewashed, the rain's grey washed down its lower haunch in streaks;
 * the qamariyyat — glass bell-lights set through the shell in rings, each a glass boss standing proud with its lit face —
 * and the crown: the hot room's lantern (a little open drum and its cupola, the steam's vent) or the brass alem.
 */
function dome(sink: PartSink, x: number, y: number, z: number, r: number, bucket: RegionalBucket, oculi: number, look: () => number,
  crown: 'lantern' | 'finial' = 'finial'): void {
  const lanternR = Math.max(0.42, r * 0.17);
  // the weather: the rain's grey down the lower haunch, darker in streaks
  const phase = look() * 6.28, streak = 3 + Math.floor(look() * 3);
  const tintAt = (p: Vec3): Rgb => {
    const h = Math.min(1, Math.max(0, (p[1] - y) / (r * 1.1)));
    const wash = (0.5 + 0.5 * Math.sin(Math.atan2(p[2] - z, p[0] - x) * streak * 2 + phase)) * (1 - h) * 0.07;
    const k = 0.88 + 0.12 * Math.sqrt(h) - wash;
    return [k, k * 0.99, k * 0.97];
  };
  const shell = smoothDome(sink, bucket, x, y, z, r, { haunch: true, stilt: 0.06, ...(crown === 'lantern' ? { openTop: lanternR * 0.92 } : {}), emit: { tintAt } });
  // the qamariyyat in rings (the hot room's three, a warm room's two; none on a sabil)
  if (oculi > 0) {
    const rings: Array<[number, number]> = [[0.36, oculi], [0.7, Math.max(4, Math.round(oculi * 0.7))]];
    if (crown === 'lantern') rings.push([1.0, Math.max(4, Math.round(oculi * 0.45))]);
    glassBosses(sink, shell, rings, Math.min(0.1, r * 0.035), look);
  }
  if (crown === 'lantern') {
    // the lantern: an octagonal drum of piers open between them, a cornice, its own little dome and the brass alem
    const lh = Math.max(0.6, r * 0.2), lr = lanternR, ly = shell.top - 0.04;
    sink.cylinder(bucket, [x, ly, z], 'y', lh, lr, 8, {}, lr, true, Math.PI / 8);
    for (let k = 0; k < 8; k++) {
      const th = k * Math.PI / 4, f: Face = { origin: [x + Math.cos(th) * lr * Math.cos(Math.PI / 8), 0, z + Math.sin(th) * lr * Math.cos(Math.PI / 8)], u: [Math.sin(th), 0, -Math.cos(th)], out: [Math.cos(th), 0, Math.sin(th)], width: 1 };
      const w = lr * 0.42, y0 = ly + lh * 0.18, y1 = ly + lh * 0.8;
      const slot: Vec3[] = [facePoint(f, -w / 2, y0, 0.01), facePoint(f, w / 2, y0, 0.01)];
      for (let i = 0; i <= 4; i++) { const t = i / 4 * Math.PI; slot.push(facePoint(f, Math.cos(t) * w / 2, y1 - w / 2 + Math.sin(t) * w / 2, 0.01)); }
      sink.polygon('dark', slot, { decor: true });
    }
    sink.cylinder('stone', [x, ly + lh, z], 'y', 0.1, lr + 0.08, 8, { decor: true }, lr + 0.08, true, Math.PI / 8);
    const cupola = smoothDome(sink, bucket, x, ly + lh + 0.1, z, lr * 0.9, { form: 'saucer', segments: 16, emit: { tintAt } });
    finialOn(sink, x, cupola.top, z, Math.min(1, Math.max(0.5, r * 0.25)), BRASS);
  } else finialOn(sink, x, shell.top, z, Math.min(1, Math.max(0.5, r * 0.25)), BRASS);
}

/**
 * The octagonal drum (the transition zone) a dome stands on, from y to y + h, its corners at radius `rc`: the plastered
 * octagon on a stone base course, a dressed pilaster up each corner, a blind arch on each face, and the two-stepped stone
 * cornice under the dome's haunch (structural: the octagon; dressing: the rest). Returns the cornice's top.
 */
function drum8(sink: PartSink, x: number, y: number, z: number, rc: number, h: number, bucket: RegionalBucket, look: () => number): number {
  const ph = Math.PI / 8, ap = rc * Math.cos(ph), side = 2 * rc * Math.sin(ph);
  sink.cylinder(bucket, [x, y, z], 'y', h, rc, 8, {}, rc, true, ph);
  sink.cylinder('stone', [x, y, z], 'y', 0.28, rc + 0.07, 8, { decor: true, shade: 0.94 }, rc + 0.07, true, ph);
  for (let k = 0; k < 8; k++) {
    const th = k * Math.PI / 4, out: Vec3 = [Math.cos(th), 0, Math.sin(th)];
    const f: Face = { origin: [x + out[0] * ap, 0, z + out[2] * ap], u: [out[2], 0, -out[0]], out, width: side };
    // the pilasters at the face's two ends (each corner takes one from each face: a dressed arris)
    for (const e of [-1, 1]) faceBox(sink, 'stone', f, e * (side / 2 - 0.11), y + h / 2, 0.03, 0.2, h - 0.04, 0.06, { decor: true, shade: 1.04 }, { back: true });
    // the blind arch: a shaded panel under a ring of voussoirs
    const bw = Math.min(side * 0.3, 0.8), spring = y + h * 0.45, sill = y + 0.34;
    if (spring + bw / 2 + 0.16 < y + h - 0.05 && spring > sill + 0.1) {
      const panel: Vec3[] = [facePoint(f, -bw / 2, sill, 0.008), facePoint(f, bw / 2, sill, 0.008)];
      for (let i = 0; i <= 6; i++) { const t = i / 6 * Math.PI; panel.push(facePoint(f, Math.cos(t) * bw / 2, spring + Math.sin(t) * bw / 2, 0.008)); }
      sink.polygon(bucket, panel, { decor: true, shade: 0.68 + look() * 0.06 });
      archHead(sink, f, 0, spring, bw / 2, 'stone', 0.12, 6);
    }
  }
  // the cornice: a stepped stone ring, the upper course the wider
  sink.cylinder('stone', [x, y + h, z], 'y', 0.12, rc + 0.1, 8, {}, rc + 0.1, true, ph);
  sink.cylinder('stone', [x, y + h + 0.12, z], 'y', 0.14, rc + 0.2, 8, { decor: true }, rc + 0.2, true, ph);
  return y + h + 0.26;
}

/**
 * The hammam: a low block of stone under flat roofs, the hot room's great dome pierced with glass oculi, the smaller
 * domes of the warm rooms, the arched entrance, the furnace's stack at the back.
 */
const hammam: RegionalBuilder = (ctx) => {
  const sink = new PartSink(uvOffset(ctx));
  const st = stateFor(ctx), rng = st.rng, look = st.look;
  const fp = footprint(ctx);
  const W = Math.max(6, fp.w - 0.1), D = Math.max(6, fp.d - 0.1), H = 4.4 + rng() * 0.4;
  // (props census #15, Lane C 2026-10-16: "the 12.7 m front has only an arched door and one 0.6 m loft vent, and the
  // other three faces are fully blank"; the door's fanlight a 1.6 x 0.8 glass plate on the stone) the arched door cut
  // to its crown under its voussoirs, the vent and two grilled lights high on the front, the warm rooms' small lights
  // down both sides, the stoke hole cut low in the back under the furnace's stack, its soot and its fuel
  const doorU = -W * 0.18, spring = 2.15;
  const openings: Opening[] = [
    { face: 'front', storey: 0, kind: 'door', u: doorU, w: 1.5, y0: 0, h: spring, arch: { spring } },
    { face: 'front', storey: 0, kind: 'loft', u: W * 0.22, w: 0.6, y0: 2.2, h: 0.8 },
    ...[W * 0.05, W * 0.38].map((u): Opening => ({ face: 'front', storey: 0, kind: 'window', u, w: 0.5, y0: 2.9, h: 0.6 })),
    { face: 'back', storey: 0, kind: 'door', u: W / 2 - 0.85, w: 0.8, y0: 0, h: 0.75, arch: { spring: 0.5 } },
  ];
  for (const face of ['left', 'right'] as const) openings.push(...windowRhythm(face, 0, D, { w: 0.45, h: 0.55, sill: 2.9, spacing: 2.4, margin: 1.2, max: 3 }));
  const grille: WindowStyle = { ...st.window, shutters: null, bars: 'cross' };
  const base = dialect(st);
  sink.placed(0, fp.cx, 0, fp.cz, () => {
    const frame = buildHouse(sink, {
      w: W, d: D, plinth: { h: 0.6, out: 0.1, bucket: 'stone' }, storeys: [{ h: H, wall: 'stone' }], roof: earthRoof(0.4), gableBucket: 'stone', openings,
      chimneys: [], gutters: null, verge: null, reveal: 0.35, spall: null, core: 'stone',
    }, {
      ...base,
      // the vent is left empty; the lights take their grilles and frames, no glass round head over them
      window: (s, face, o, y0) => { if (o.kind !== 'loft') windowUnit(s, face, o.u, y0 + o.y0, o.w, o.h, grille, st.rng, 0.2); },
      // the entrance's leaf under its arch's spring; the stoke hole left open on its dark
      door: (s, face, o, y0) => {
        if (o.w < 1) return;
        doorUnit(s, face, o.u, y0 + o.y0, o.w, o.h, { leaf: shade(st.shutter, 0.8), frame: { bucket: 'stone', width: 0.16, out: 0.05 }, transom: false, steps: { bucket: 'stone' }, leafKind: 'panel' }, y0 + o.y0);
      },
    });
    archHead(sink, frame.faces.front, doorU, frame.floors[0] + spring, 0.75, 'stone', 0.22, 7);
    const back = frame.faces.back;
    // the soot over the stoke hole (the r2 sweep: a near-black patch read as a painted opening): a stain on the stone,
    // darkest at the hole and fading up the wall
    const sootY = frame.floors[0] + 1.45;
    faceBox(sink, 'stone', back, -(W / 2 - 0.85), sootY, 0.004, 1.0, 1.3, 0.008,
      { decor: true, tint: [0.72, 0.69, 0.66], shadeAt: (p: Vec3) => Math.min(1.1, 0.8 + 0.3 * (p[1] - (sootY - 0.65)) / 1.3) });
    for (let k = 0; k < 4; k++) {
      sink.cylinder('structureWood', [W / 2 - 1.9 - k * 0.04, 0.1 + (k % 2) * 0.13, -D / 2 - 0.3 - (k % 3) * 0.06], 'x', 0.9, 0.07, 6, { colour: shade(rgb(0x6a5440), 0.7 + look() * 0.3), decor: true });
    }
    spouts(sink, frame, ['left', 'right'], look);
    const top = frame.eaveY + 0.3;
    // the hot room's great dome over the back half on its octagonal drum, the warm rooms' two smaller domes forward
    // (round 2, wave 123: "perched domes": each on a drum of its own height under a stone cornice; dome-detail-275: the
    // drums dressed — pilasters, blind arches, the stepped cornice — and the domes turned smooth, the hot room's crowned by
    // its lantern)
    const R = Math.min(W, D) * 0.27, dz = -D * 0.18;
    dome(sink, 0, drum8(sink, 0, top - 0.1, dz, R + 0.25, 1.25, 'plaster', look), dz, R, 'plaster', 12, look, 'lantern');
    for (const sx of [-1, 1]) {
      const r = R * 0.55, x = sx * W * 0.26, z = D * 0.24;
      dome(sink, x, drum8(sink, x, top - 0.1, z, r + 0.2, 0.8, 'plaster', look), z, r, 'plaster', 7, look);
    }
    const front = frame.faces.front, y0 = frame.floors[0];
    // the entrance portal (dome-detail-275): its piers and head standing proud of the front to over the parapet, laid in
    // the Levant's ablaq — courses of the dark stone between the cream — the founder's inscription panel over the arch, a
    // drip cornice on top, the stone benches (mastaba) either side, the worn paving before it
    const pTop = frame.eaveY + 1.0, pw = 3.0, pier = 0.5, po = 0.25, headY = y0 + spring + 0.75 + 0.3;
    const course = (u: number, w: number, yA: number, yB: number) => {
      for (let y = yA, k = 0; y < yB - 0.02; y += 0.34, k++) {
        const h = Math.min(0.34, yB - y);
        faceBox(sink, 'stone', front, u, y + h / 2, po / 2, w, h, po, { decor: true, ...(k % 2 ? { tint: [0.62, 0.58, 0.54] as Rgb, shade: 0.92 } : {}) }, { back: true });
      }
    };
    for (const e of [-1, 1]) course(doorU + e * (pw / 2 - pier / 2), pier, 0, pTop);
    course(doorU, pw - 2 * pier, headY, pTop);
    faceBox(sink, 'stone', front, doorU, headY + 0.42, po + 0.03, 1.3, 0.48, 0.06, { decor: true, tint: [1.1, 1.08, 1.02] });
    faceBox(sink, 'stone', front, doorU, pTop + 0.09, (po + 0.12) / 2, pw + 0.24, 0.18, po + 0.12, { decor: true }, { back: true });
    for (const e of [-1, 1]) faceBox(sink, 'stone', front, doorU + e * (pw / 2 + 0.65), 0.22, 0.25, 1.1, 0.44, 0.5, { decor: true, shade: 0.95 }, { back: true });
    faceBox(sink, 'stone', front, doorU, -0.08, 0.55, pw + 0.6, 0.2, 1.1, { decor: true, shade: 0.86, tint: [0.95, 0.93, 0.9] }, { back: true });
    // the cornice under the parapet; the dressed quoins up the four corners
    sink.band('stone', -W / 2 - 0.07, frame.eaveY - 0.34, -D / 2 - 0.07, W / 2 + 0.07, frame.eaveY - 0.1, D / 2 + 0.07, { decor: true });
    for (const fn of ['front', 'back'] as const) for (const s2 of [-1, 1]) for (let y = y0, k = 0; y < frame.eaveY - 0.5; y += 0.4, k++) {
      const long = k % 2 === 0;
      faceBox(sink, 'stone', frame.faces[fn], s2 * (W / 2 - (long ? 0.27 : 0.17)), y + 0.19, 0.025, long ? 0.54 : 0.34, 0.36, 0.05, { decor: true, fineSides: true, shade: 1.06 });
    }
    // the flanks' relieving arcade: a shallow pilaster either side of each high light and the round arch over it
    for (const o of openings) {
      if ((o.face !== 'left' && o.face !== 'right') || o.kind !== 'window') continue;
      const f = frame.faces[o.face], aw = 0.62, sp = y0 + o.y0 + o.h + 0.05;
      for (const e of [-1, 1]) faceBox(sink, 'stone', f, o.u + e * (aw + 0.09), (y0 + 0.2 + sp) / 2, 0.03, 0.18, sp - y0 - 0.2, 0.06, { decor: true, shade: 1.03 }, { back: true });
      archHead(sink, f, o.u, sp, aw, 'stone', 0.18, 7);
      faceBox(sink, 'stone', f, o.u, y0 + 0.22, 0.04, 2 * aw + 0.4, 0.12, 0.08, { decor: true }, { back: true });
    }
    // the hot room's thrust: two stepped buttresses down the back wall
    for (const u of [-W * 0.15, W * 0.15]) {
      faceBox(sink, 'stone', back, u, frame.eaveY * 0.32, 0.36, 0.7, frame.eaveY * 0.64, 0.72, {}, { back: true });
      faceBox(sink, 'stone', back, u, frame.eaveY * 0.78, 0.2, 0.6, frame.eaveY * 0.28, 0.4, {}, { back: true });
      faceBox(sink, 'stone', back, u, frame.eaveY * 0.64 + 0.05, 0.4, 0.8, 0.1, 0.8, { decor: true }, { back: true });
    }
    // the furnace's ash raked out under the stoke hole
    const ash = facePoint(back, -(W / 2 - 0.85), 0, 0.55);
    sink.revolve('stone', [ash[0], -0.1, ash[2]], 'y', [[0, 0.62], [0.14, 0.48], [0.26, 0.2], [0.3, 0]], 10, { decor: true, shade: 0.42, tint: [0.66, 0.64, 0.62] });
    // the furnace stack at the back corner: the shaft, a string course at the roof, the cap on four stubs over the smoke's
    // gaps, the soot darkening it upward; the boiler's cistern (khizana) beside it on the roof with its copper feed
    const k0 = W / 2 - 1.3, k1 = W / 2 - 0.4, z0 = -D / 2 + 0.3, z1 = -D / 2 + 1.2, kh = top + 3.2;
    sink.span('stone', k0, 0, z0, k1, kh - 0.45, z1, { shadeAt: (p: Vec3) => (p[1] > top ? 0.72 : 1) });
    sink.span('stone', k0 - 0.08, top + 0.2, z0 - 0.08, k1 + 0.08, top + 0.42, z1 + 0.08, { decor: true });
    for (const [a, b] of [[k0, z0], [k1 - 0.2, z0], [k0, z1 - 0.2], [k1 - 0.2, z1 - 0.2]] as const) sink.span('stone', a, kh - 0.45, b, a + 0.2, kh - 0.1, b + 0.2, { shade: 0.6 });
    sink.span('stone', k0 - 0.12, kh - 0.1, z0 - 0.12, k1 + 0.12, kh + 0.08, z1 + 0.12, { shade: 0.7 });
    const c0 = k0 - 1.7, c1 = k0 - 0.3;
    sink.span('stone', c0, top - 0.1, z0 + 0.05, c1, top + 0.95, z1 + 0.25);
    sink.span('stone', c0 - 0.05, top + 0.95, z0, c1 + 0.05, top + 1.05, z1 + 0.3, { decor: true });
    sink.pipe('structureMetal', [c0 + 0.4, top + 0.6, z1 + 0.25], [c0 + 0.4, top + 0.6, z1 + 0.6], 0.05, 6, { colour: rgb(0x5f8a6a), decor: true });
    sink.pipe('structureMetal', [c0 + 0.4, top + 0.6, z1 + 0.6], [c0 + 0.4, top - 0.05, z1 + 0.6], 0.05, 6, { colour: rgb(0x5f8a6a), decor: true });
  });
  return sink.finish();
};

/** The sabil: a public fountain under a dome on four arches, its basin and spouts; its piers and lintels fill the footprint. */
const sabil: RegionalBuilder = (ctx) => {
  const sink = new PartSink(uvOffset(ctx));
  const look = ctx.variant;
  const fp = footprint(ctx);
  const Sx = Math.max(3.2, fp.w - 0.6), Sz = Math.max(3.2, fp.d - 0.6), H = 3.4, p = 0.55;
  sink.placed(0, fp.cx, 0, fp.cz, () => {
    // the platform reaches the footprint's edges (0.3 past the piers), the piers at the corners, the lintel ring
    sink.span('stone', -Sx / 2 - 0.3, -0.3, -Sz / 2 - 0.3, Sx / 2 + 0.3, 0.25, Sz / 2 + 0.3);
    for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const) sink.span('stone', sx * Sx / 2 - (sx > 0 ? p : 0), 0.25, sz * Sz / 2 - (sz > 0 ? p : 0), sx * Sx / 2 + (sx < 0 ? p : 0), H, sz * Sz / 2 + (sz < 0 ? p : 0));
    // the lintel ring over the four arches (round 5, gauntlet wave 251: from under the kiosk the solid lintel slab read as
    // a flat ashlar ceiling lit as in sun): four beams round the open middle, and over the middle the drum's floor, a
    // limewashed soffit 0.25 m up in the kiosk's shade
    const lw = 0.75;
    sink.span('stone', -Sx / 2, H, -Sz / 2, Sx / 2, H + 0.55, -Sz / 2 + lw);
    sink.span('stone', -Sx / 2, H, Sz / 2 - lw, Sx / 2, H + 0.55, Sz / 2);
    sink.span('stone', -Sx / 2, H, -Sz / 2 + lw, -Sx / 2 + lw, H + 0.55, Sz / 2 - lw);
    sink.span('stone', Sx / 2 - lw, H, -Sz / 2 + lw, Sx / 2, H + 0.55, Sz / 2 - lw);
    sink.span('plaster', -Sx / 2 + lw, H + 0.25, -Sz / 2 + lw, Sx / 2 - lw, H + 0.55, Sz / 2 - lw, { shade: 0.55 });
    for (const f of [
      { origin: [0, 0, Sz / 2], u: [1, 0, 0], out: [0, 0, 1], width: Sx }, { origin: [Sx / 2, 0, 0], u: [0, 0, -1], out: [1, 0, 0], width: Sz },
      { origin: [0, 0, -Sz / 2], u: [-1, 0, 0], out: [0, 0, -1], width: Sx }, { origin: [-Sx / 2, 0, 0], u: [0, 0, 1], out: [-1, 0, 0], width: Sz },
    ] as Face[]) {
      // a long face's arch keeps a semicircle of the kiosk's height: its piers widen to meet it
      const a = Math.min(f.width / 2 - p, H - 1.2), ext = f.width / 2 - p - a;
      if (ext > 0.02) for (const side of [-1, 1]) {
        // (a free-standing span: a face box seated into the wall leaves its back face out)
        const P = (u: number, o: number): [number, number] => [f.origin[0] + f.u[0] * u + f.out[0] * o, f.origin[2] + f.u[2] * u + f.out[2] * o];
        const [ax, az] = P(side * a, -p), [bx, bz] = P(side * (a + ext), 0);
        sink.span('stone', Math.min(ax, bx), 0.25, Math.min(az, bz), Math.max(ax, bx), H, Math.max(az, bz));
      }
      archHaunches(sink, f, 0, H - a - 0.08, a, a, H, 0.5);
    }
    const S = Math.min(Sx, Sz);
    // (round 2, wave 123: "perched domes"): the dome on a short drum over the lintel ring
    // (dome-detail-275) the drum dressed, the dome turned smooth under its finial
    dome(sink, 0, drum8(sink, 0, H + 0.55, 0, S * 0.42 + 0.12, 0.55, 'plaster', look), 0, S * 0.42, 'plaster', 0, look);
    // the basin under the dome and the spout's water
    sink.cylinder('stone', [0, 0.25, 0], 'y', 0.6, S * 0.28, 12, {}, S * 0.3);
    sink.cylinder('glass', [0, 0.84, 0], 'y', 0.02, S * 0.25, 12, { decor: true });
  });
  return sink.finish();
};

/** The church's bronze bell and its oak headstock. */
const BELL = rgb(0x6a5a3a), HEADSTOCK = rgb(0x4a3a2a);

/**
 * Dressed quoins up one edge of a face (dome-detail-275): long and short blocks in turn, 3 cm proud, the corner's other
 * face taking the opposite phase so the arris reads toothed; each block a shade apart (the look stream).
 */
function quoinRun(sink: PartSink, f: Face, edge: -1 | 1, yA: number, yB: number, phase: number, look: () => number, course = 0.4): void {
  const h = course - 0.04;
  for (let y = yA, k = phase; y + h <= yB; y += course, k++) {
    const w = (k % 2 === 0 ? 0.56 : 0.34) * course / 0.4;
    faceBox(sink, 'stone', f, edge * (f.width / 2 - w / 2), y + h / 2, 0.025, w, h, 0.05, { decor: true, fineSides: true, shade: 1.0 + look() * 0.08 });
  }
}

/** A string course along a face (dome-detail-275), `h` high and `out` proud, broken where `gaps` (u ranges) stand. */
function courseRun(sink: PartSink, f: Face, y: number, h: number, out: number, gaps: ReadonlyArray<readonly [number, number]>): void {
  const stops: Array<readonly [number, number]> = [...gaps].sort((p, q) => p[0] - q[0]);
  stops.push([f.width / 2 + out, Infinity]);
  let u = -f.width / 2 - out;
  for (const [g0, g1] of stops) {
    if (g0 - u > 0.1) faceBox(sink, 'stone', f, (u + g0) / 2, y + h / 2, out / 2, g0 - u, h, out, { decor: true });
    u = Math.max(u, g1);
  }
}

/**
 * A light set deep in the stone (dome-detail-275): its embrasure in shadow (the stone shaded deep, as the drums' blind
 * arches are) between dressed jambs standing proud, the sill under it, a lintel or a round head of voussoirs and its
 * keystone. (u, y) the sill's middle, `w` wide, `h` to the springing.
 */
function blindLight(sink: PartSink, f: Face, u: number, y: number, w: number, h: number, round: boolean): void {
  const pts: Vec3[] = [facePoint(f, u - w / 2, y, 0.008), facePoint(f, u + w / 2, y, 0.008)];
  if (round) for (let i = 0; i <= 6; i++) { const t = Math.PI * i / 6; pts.push(facePoint(f, u + Math.cos(t) * w / 2, y + h + Math.sin(t) * w / 2, 0.008)); }
  else pts.push(facePoint(f, u + w / 2, y + h, 0.008), facePoint(f, u - w / 2, y + h, 0.008));
  sink.polygon('stone', pts, { decor: true, shade: 0.4, tint: [0.8, 0.8, 0.82] });
  for (const e of [-1, 1]) faceBox(sink, 'stone', f, u + e * (w / 2 + 0.07), y + h / 2, 0.03, 0.14, h, 0.06, { decor: true, shade: 1.04 }, { back: true });
  faceBox(sink, 'stone', f, u, y - 0.06, 0.06, w + 0.4, 0.12, 0.12, { decor: true }, { back: true });
  if (round) {
    archHead(sink, f, u, y + h, w / 2, 'stone', 0.14, 6);
    faceBox(sink, 'stone', f, u, y + h + w / 2 + 0.1, 0.05, 0.18, 0.26, 0.1, { decor: true, shade: 1.06 }, { back: true });
  } else faceBox(sink, 'stone', f, u, y + h + 0.1, 0.05, w + 0.36, 0.2, 0.1, { decor: true, shade: 1.03 }, { back: true });
}

/**
 * The campanile (round 5, gauntlet wave 252: "the church silhouette and its campanile"; dome-detail-275: its stages) on
 * the nave's front corner, standing proud of the front and the flank: a square shaft of dressed sandstone on its base
 * course, toothed with quoins up its corners and girt with string courses at the nave's cornice and under the belfry —
 * the stair's slit lights in the first stage, a round-headed light in the second; the belfry open on its four faces
 * under round arches on imposts, voussoirs and keystones, a parapet low in each, the bell on its headstock; the cornice in
 * two steps with a pinnacle on each corner; the stone pyramid flared at its foot, its hips ribbed, and the iron cross.
 * (x0, x1, z0, z1) its box; `roofAt` the nave roof's height at x (where the tower's inner corner comes out of it).
 */
function campanile(sink: PartSink, x0: number, x1: number, z0: number, z1: number, naveTop: number, roofAt: (x: number) => number, look: () => number): void {
  const T = x1 - x0, cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
  const shaftTop = naveTop + 5.6 + look() * 1.2;
  // (props census #5, lane B 2026-10-15) the belfry open through the shaft (its openings were dark plates on a solid
  // span): the shaft to the openings' sill, the four corner piers and the head over them, the bell on its beam; the
  // shaft recorded as a tower body (it topples in its courses)
  const ow = T * 0.46, pw = (T - ow) / 2, head = shaftTop - 0.7, spring = head - ow / 2, oy = spring - 1.75;
  sink.span('stone', x0, 0, z0, x1, oy, z1);
  openBelfry(sink, 'stone', cx, cz, T, oy, head, shaftTop, ow, BELL, HEADSTOCK);
  const capTop = shaftTop + 0.4, apexY = capTop + 0.3 + T * 0.9;
  recordShaft(sink, cx, cz, T, apexY, 'stone');
  const faces: Face[] = [
    { origin: [cx, 0, z1], u: [1, 0, 0], out: [0, 0, 1], width: T }, { origin: [x1, 0, cz], u: [0, 0, -1], out: [1, 0, 0], width: T },
    { origin: [cx, 0, z0], u: [-1, 0, 0], out: [0, 0, -1], width: T }, { origin: [x0, 0, cz], u: [0, 0, 1], out: [-1, 0, 0], width: T },
  ];
  // (dome-detail-275) the base course; the string courses at the nave's cornice and under the belfry (259, the far-view
  // census: whole at any range)
  sink.span('stone', x0 - 0.1, -0.2, z0 - 0.1, x1 + 0.1, 0.75, z1 + 0.1, { decor: true, shade: 0.94 });
  sink.band('stone', x0 - 0.1, naveTop - 0.5, z0 - 0.1, x1 + 0.1, naveTop - 0.26, z1 + 0.1, { decor: true });
  // (the integrity census: the course under the belfry keeps its top at any range, the belfry's floor it rides on)
  sink.span('stone', x0 - 0.14, oy - 0.16, z0 - 0.14, x1 + 0.14, oy + 0.08, z1 + 0.14, { decor: true, shade: 1.04 }, { px: true, nx: true, pz: true, nz: true, py: true });
  // (dome-detail-275) the quoins up the corners to the belfry (the inner corner's from where it leaves the nave roof)
  const starts = [0.75, 0.75, roofAt(x0), 0.75];
  for (let k = 0; k < 4; k++) {
    quoinRun(sink, faces[k], 1, starts[k], oy - 0.16, 0, look, 0.5);
    quoinRun(sink, faces[(k + 1) % 4], -1, starts[k], oy - 0.16, 1, look, 0.5);
  }
  // (dome-detail-275) the stair's slits in the first stage and a round-headed light in the second, on the open faces
  const s2 = naveTop - 0.26, room = oy - 0.16 - s2;
  for (const f of [faces[0], faces[1]]) {
    for (const y of [2.3, 4.3]) if (y + 1.3 < naveTop - 0.5) blindLight(sink, f, 0, y, 0.2, 1.0, false);
    if (room > 1.6) blindLight(sink, f, 0, s2 + 0.4, 0.46, Math.min(1.3, room - 1.15), true);
  }
  // (dome-detail-275) the belfry's arches: the haunches round to the head, voussoirs and keystone, the imposts on the
  // piers at the springing, a parapet low in each opening under its coping
  for (const f of faces) {
    archHaunches(sink, f, 0, spring, ow / 2, ow / 2, head, pw);
    archHead(sink, f, 0, spring, ow / 2, 'stone', 0.16, 7);
    faceBox(sink, 'stone', f, 0, spring + ow / 2 + 0.12, 0.05, 0.22, 0.32, 0.1, { decor: true, shade: 1.06 }, { back: true });
    for (const e of [-1, 1]) faceBox(sink, 'stone', f, e * (ow / 2 + pw / 2 + 0.04), spring - 0.08, 0.04, pw + 0.08, 0.16, 0.08, { decor: true }, { back: true });
    // (the integrity census: the parapet and its coping stand in the opening, their backs seen across the belfry from the
    // opening opposite: each a whole block, not a face box seated on the wall)
    const fr = new LocalFrame(f.u, [0, 1, 0], f.out, [0, 0, 0]);
    sink.box('stone', facePoint(f, 0, oy + 0.38, -pw * 0.5), [(ow + 0.02) / 2, 0.38, pw * 0.3], { decor: true, shade: 0.96 }, fr);
    sink.box('stone', facePoint(f, 0, oy + 0.81, -pw * 0.5 + 0.04), [(ow + 0.02) / 2, 0.05, pw * 0.3 + 0.04], { decor: true }, fr);
  }
  // (dome-detail-275) the cornice over the belfry in two steps and the attic course the cap stands on; a pinnacle on
  // each corner of the ledge
  sink.band('stone', x0 - 0.08, shaftTop - 0.24, z0 - 0.08, x1 + 0.08, shaftTop - 0.04, z1 + 0.08, { decor: true });
  sink.span('stone', x0 - 0.2, shaftTop - 0.04, z0 - 0.2, x1 + 0.2, shaftTop + 0.16, z1 + 0.2, { decor: true, shade: 1.04 });
  sink.span('stone', x0 - 0.04, shaftTop + 0.16, z0 - 0.04, x1 + 0.04, capTop, z1 + 0.04, { decor: true, shade: 0.97 });
  for (const [px, pz] of [[x0 - 0.06, z0 - 0.06], [x1 + 0.06, z0 - 0.06], [x1 + 0.06, z1 + 0.06], [x0 - 0.06, z1 + 0.06]] as const) {
    sink.span('stone', px - 0.14, shaftTop + 0.16, pz - 0.14, px + 0.14, shaftTop + 0.5, pz + 0.14, { decor: true });
    const b = shaftTop + 0.5, tip: Vec3 = [px, b + 0.55, pz];
    const c4: Array<[number, number]> = [[px - 0.12, pz - 0.12], [px + 0.12, pz - 0.12], [px + 0.12, pz + 0.12], [px - 0.12, pz + 0.12]];
    for (let k = 0; k < 4; k++) { const [ax, az] = c4[k], [bx, bz] = c4[(k + 1) % 4]; sink.polygon('stone', [[ax, b, az], tip, [bx, b, bz]], { decor: true }); }
  }
  // the stone pyramid (dome-detail-275: flared at its foot over the attic, weathered grey toward the eaves, a rib up
  // each hip) and the iron cross on its block
  const ring = (o: number): Array<[number, number]> => [[x0 - o, z0 - o], [x1 + o, z0 - o], [x1 + o, z1 + o], [x0 - o, z1 + o]];
  const B = ring(0.1), M = ring(-0.12), my = capTop + 0.3, apex: Vec3 = [cx, apexY, cz];
  const capShade = (p: Vec3) => 0.82 + 0.16 * Math.min(1, Math.max(0, (p[1] - capTop) / (apexY - capTop)));
  for (let k = 0; k < 4; k++) {
    const [ax, az] = B[k], [bx, bz] = B[(k + 1) % 4], [mx, mz] = M[k], [nx, nz] = M[(k + 1) % 4];
    sink.polygon('stone', [[ax, capTop - 0.02, az], [mx, my, mz], [nx, my, nz], [bx, capTop - 0.02, bz]], { decor: true, shadeAt: capShade });
    sink.polygon('stone', [[mx, my, mz], apex, [nx, my, nz]], { decor: true, shadeAt: capShade });
    sink.pipe('stone', [mx, my, mz], [cx, apexY - 0.05, cz], 0.045, 5, { decor: true, shade: 1.05 });
  }
  sink.span('stone', cx - 0.1, apexY - 0.25, cz - 0.1, cx + 0.1, apexY + 0.12, cz + 0.1, { decor: true });
  sink.span('structureMetal', cx - 0.04, apexY + 0.1, cz - 0.04, cx + 0.04, apexY + 1.3, cz + 0.04, { colour: IRON, decor: true });
  sink.span('structureMetal', cx - 0.32, apexY + 0.85, cz - 0.035, cx + 0.32, apexY + 0.93, cz + 0.035, { colour: IRON, decor: true });
}

/**
 * The village church: a stone nave under a red tile roof, its arched door and windows, the open bell arch on the west
 * gable — or, on the summit church, the campanile on the nave's front corner. The nave runs along the footprint's long
 * side; on a wide lot its door opens in the long side to the street. (dome-detail-275, "the hammam now outclasses it":
 * the Maronite village church of the Chouf, as Saydet et-Tallé in Deir el Qamar: the nave of dressed cream sandstone
 * between stepped buttresses, quoined, a sill course and a moulded cornice under the eaves and up the gables; the round-
 * headed lights under voussoirs and keystones; the west portal — pilasters, entablature and pediment, the door's lintel,
 * the tympanum and its cross under a relieving arch — with the rose window in the gable over it; the polygonal apse on
 * the east end under its tiled half-cone; the parvis before the door, its flags, steps and bench; the weather on the
 * stone.)
 */
const makeChurch = (withCampanile: boolean): RegionalBuilder => (ctx) => {
  const sink = new PartSink(uvOffset(ctx));
  const st = stateFor(ctx), rng = st.rng, look = st.look;
  const fp = footprint(ctx);
  onLot(sink, fp, (Wf, Df, turned) => {
    // (dome-detail-275) the nave stands between its buttresses (bt proud each side, inside the lot); its apse on the
    // east end and the parvis before its west door fill the lot's ends. The nave's own frame is centred on it (zc)
    const bt = 0.5, W = Math.max(5, Wf - 0.1 - 2 * bt), D = Math.max(8, Df - 0.1);
    const a = Math.min(W * 0.36, 3.2, D * 0.17), pv = turned ? 0 : Math.min(2.0, D * 0.12);
    const L = D - a - pv, zc = (a - pv) / 2;
    const doorFace: FaceName = turned ? 'left' : 'front';
    // the campanile's box in the nave's frame: on its front right corner, 0.45 m proud of the front and the flank
    const T = Math.min(3.0, W * 0.36), tx1 = W / 2 + 0.45, tx0 = tx1 - T, tz1 = L / 2 + Math.min(0.45, pv), tz0 = tz1 - T;
    // the bays between the buttresses (an odd count on a side door's flank, the door in the middle one)
    const nb0 = Math.max(2, Math.round(L / 3.5)), nb = turned && nb0 % 2 === 0 ? nb0 + 1 : nb0, bay = L / nb;
    const hidden = (z: number, half: number) => withCampanile && z + half > tz0 - 0.15;
    const pw = 2.7, winY = 2.3, winH = 2.0, winW = 0.85;
    // (props census #5) the round heads cut through the wall with the rest of the opening (they were glass fans laid on
    // it over the cut light): the glazing in the head at the back of the reveal, the stone ring round it
    const openings: Opening[] = [{ face: doorFace, storey: 0, kind: 'door', u: 0, w: 1.5, y0: 0, h: 2.45 }];
    for (let k = 0; k < nb; k++) {
      const z = -L / 2 + (k + 0.5) * bay;
      if (!(turned && Math.abs(z) < pw / 2 + 0.5)) openings.push({ face: 'left', storey: 0, kind: 'window', u: z, w: winW, y0: winY, h: winH, arch: {} });
      if (!hidden(z, winW / 2 + 0.3)) openings.push({ face: 'right', storey: 0, kind: 'window', u: -z, w: winW, y0: winY, h: winH, arch: {} });
    }
    sink.placed(0, 0, 0, zc, () => {
      const frame = buildHouse(sink, {
        w: W, d: L, plinth: { h: 0.7, out: 0.1, bucket: 'stone' }, storeys: [{ h: 6.0, wall: 'stone' }],
        roof: { kind: 'gable', pitchDeg: 28, eave: 0.35, verge: 0.25, thickness: 0.12, bucket: 'roof', ridge: 'saddle' }, gableBucket: 'stone', openings,
        chimneys: [], gutters: null, verge: null, reveal: 0.4, spall: null,
      }, {
        ...dialect(st),
        window: (s, face, o, y0) => {
          windowUnit(s, face, o.u, y0 + o.y0, o.w, o.h, { ...st.window, shutters: null, bars: 'six' }, rng, 0.3);
          const sp = y0 + o.y0 + o.h, r = o.w / 2;
          archGlazing(s, face, o.u, sp, r, st.window.frame);
          archHead(s, face, o.u, sp, r, 'stone', 0.16, 7);
          // (dome-detail-275) the keystone at the crown, the imposts at the springing
          faceBox(s, 'stone', face, o.u, sp + r + 0.12, 0.05, 0.22, 0.32, 0.1, { decor: true, shade: 1.06 }, { back: true });
          for (const e of [-1, 1]) faceBox(s, 'stone', face, o.u + e * (r + 0.12), sp - 0.05, 0.04, 0.26, 0.1, 0.08, { decor: true }, { back: true });
        },
        // (dome-detail-275) the portal's square-headed door under its lintel; on the parvis no steps of its own
        door: (s, face, o, y0, fr) => {
          doorUnit(s, face, o.u, y0 + o.y0, o.w, o.h, {
            leaf: shade(st.shutter, 0.8), frame: { bucket: 'stone', width: 0.2, out: 0.06 }, transom: false, steps: turned ? { bucket: 'stone' } : null, leafKind: 'panel',
          }, fr.floors[o.storey] + o.y0);
        },
      });
      const y0 = frame.floors[0], eave = frame.eaveY, F = frame.faces, tanP = frame.roof.tanP, pf = F[doorFace];
      const gableTop = (x: number) => eave + (W / 2 - Math.abs(x)) * tanP;

      // (dome-detail-275) the moulded cornice under the eaves in three steps out to the tiles, run across the gables'
      // feet; the raking cornice up each gable under the verge
      for (const [ya, yb, o, sh] of [[eave - 0.52, eave - 0.4, 0.05, 0.95], [eave - 0.4, eave - 0.2, 0.11, 1], [eave - 0.2, eave, 0.19, 1.05]] as const) {
        sink.band('stone', -W / 2 - o, ya, -L / 2 - o, W / 2 + o, yb, L / 2 + o, { decor: true, shade: sh });
      }
      for (const oz of [1, -1]) for (const sx of [-1, 1]) {
        const xa = sx * (W / 2 + 0.12);
        sink.member('stone', [xa, gableTop(xa) - 0.12, oz * L / 2], [0, gableTop(0) - 0.12, oz * L / 2], 0.24, 0.16, [0, 0, oz], { decor: true, ends: true });
      }
      // (dome-detail-275) a stone cross on the east gable's apex, and on the west's where no bell arch stands on it
      for (const oz of withCampanile ? [-1, 1] : [-1]) {
        const y = frame.roof.ridgeTopY, z = oz * (L / 2 - 0.1);
        sink.span('stone', -0.2, y - 0.25, z - 0.2, 0.2, y + 0.3, z + 0.2, { decor: true });
        sink.span('stone', -0.07, y + 0.3, z - 0.07, 0.07, y + 1.25, z + 0.07, { decor: true });
        sink.span('stone', -0.3, y + 0.85, z - 0.07, 0.3, y + 0.99, z + 0.07, { decor: true });
      }
      // (dome-detail-275) the quoins up the nave's corners (the campanile takes the front right one)
      for (const [f1, f2] of [['front', 'right'], ['right', 'back'], ['back', 'left'], ['left', 'front']] as const) {
        if (withCampanile && f1 === 'front') continue;
        quoinRun(sink, F[f1], 1, y0, eave - 0.52, 0, look);
        quoinRun(sink, F[f2], -1, y0, eave - 0.52, 1, look);
      }
      // (dome-detail-275) the sill course round the nave under the lights, broken by the portal and the tower
      const gaps = (name: FaceName): Array<[number, number]> => [
        ...(name === doorFace ? [[-pw / 2 - 0.12, pw / 2 + 0.12] as [number, number]] : []),
        ...(withCampanile && name === 'front' ? [[tx0, W] as [number, number]] : []),
        ...(withCampanile && name === 'right' ? [[-L, -tz0] as [number, number]] : []),
      ];
      for (const name of ['front', 'right', 'back', 'left'] as const) courseRun(sink, F[name], y0 + winY - 0.24, 0.14, 0.07, gaps(name));

      // (dome-detail-275) the west portal: pilasters on their bases under moulded capitals, the architrave, the cornice
      // and a low pediment over them; the door's lintel and over it the tympanum, its cross in relief, under a relieving
      // arch of voussoirs and its keystone
      const pil = 0.36, po = 0.16, entY = y0 + 3.95, ly = y0 + 2.45;
      for (const e of [-1, 1]) {
        const u = e * (pw / 2 - pil / 2);
        faceBox(sink, 'stone', pf, u, (y0 + 0.38 - 0.2) / 2, (po + 0.08) / 2, pil + 0.14, y0 + 0.58, po + 0.08, { decor: true, shade: 0.97 }, { back: true });
        faceBox(sink, 'stone', pf, u, (y0 + 0.38 + entY - 0.24) / 2, po / 2, pil, entY - 0.62 - y0, po, { decor: true }, { back: true });
        faceBox(sink, 'stone', pf, u, entY - 0.12, (po + 0.06) / 2, pil + 0.14, 0.24, po + 0.06, { decor: true, shade: 1.05 }, { back: true });
      }
      faceBox(sink, 'stone', pf, 0, entY + 0.12, (po + 0.04) / 2, pw + 0.1, 0.24, po + 0.04, { decor: true }, { back: true });
      faceBox(sink, 'stone', pf, 0, entY + 0.33, (po + 0.16) / 2, pw + 0.4, 0.18, po + 0.16, { decor: true, shade: 1.05 }, { back: true });
      orientedPrism(sink, 'stone', [facePoint(pf, -pw / 2 - 0.08, entY + 0.42, 0), facePoint(pf, pw / 2 + 0.08, entY + 0.42, 0), facePoint(pf, 0, entY + 0.97, 0)],
        pf.out, po + 0.06, { decor: true, shade: 0.9 });
      for (const e of [-1, 1]) sink.member('stone', facePoint(pf, e * (pw / 2 + 0.2), entY + 0.44, 0), facePoint(pf, 0, entY + 1.04, 0), 0.13, po + 0.16, pf.out, { decor: true, ends: true });
      faceBox(sink, 'stone', pf, 0, ly + 0.17, 0.05, 2.06, 0.34, 0.1, { decor: true, shade: 1.03 }, { back: true });
      const sy = ly + 0.34, rt = pw / 2 - pil - 0.2;
      const tym: Vec3[] = [facePoint(pf, 0, sy, 0.012)];
      for (let i = 0; i <= 10; i++) { const t = Math.PI * i / 10; tym.push(facePoint(pf, Math.cos(t) * rt, sy + Math.sin(t) * rt, 0.012)); }
      sink.polygon('stone', tym, { decor: true, shade: 0.8, tint: [0.98, 0.94, 0.86] });
      faceBox(sink, 'stone', pf, 0, sy + 0.36, 0.03, 0.09, 0.56, 0.05, { decor: true, fineSides: true, shade: 1.08 });
      faceBox(sink, 'stone', pf, 0, sy + 0.46, 0.03, 0.36, 0.09, 0.05, { decor: true, fineSides: true, shade: 1.08 });
      archHead(sink, pf, 0, sy, rt, 'stone', 0.18, 9);
      faceBox(sink, 'stone', pf, 0, sy + rt + 0.12, 0.05, 0.24, 0.34, 0.1, { decor: true, shade: 1.07 }, { back: true });

      // (dome-detail-275) the rose window in the west gable: a moulded ring of stone turned deep round its glass, six
      // stone spokes to a boss
      const ro = Math.min(0.72, ((W / 2) * tanP - 0.35) / (2 + tanP)), ri = ro - 0.2, oc = eave + 0.15 + ro;
      if (ri > 0.2) {
        const zf = L / 2;
        sink.revolve('stone', [0, oc, zf], 'z', [[0, ro + 0.03], [0.08, ro], [0.17, ro - 0.05], [0.17, ri + 0.04], [0.11, ri], [0, ri]], 24, { decor: true, shade: 1.04 });
        const disc: Vec3[] = [];
        for (let i = 0; i < 16; i++) { const t = Math.PI * 2 * i / 16; disc.push([Math.cos(t) * ri, oc + Math.sin(t) * ri, zf + 0.012]); }
        sink.polygon('glass', disc, { decor: true });
        for (let i = 0; i < 6; i++) {
          const t = Math.PI * i / 3 + Math.PI / 2;
          sink.member('stone', [0, oc, zf + 0.04], [Math.cos(t) * ri, oc + Math.sin(t) * ri, zf + 0.04], 0.06, 0.05, [0, 0, 1], { decor: true, fine: 'near' });
        }
        sink.cylinder('stone', [0, oc, zf], 'z', 0.08, 0.09, 8, { decor: true });
      }

      // (dome-detail-275) the stepped buttresses between the bays down both flanks (the vault's thrust), their offsets
      // weathered back on slopes
      const bw = 0.7, bt2 = 0.3, h1 = y0 + 2.4, s1 = (bt - bt2) * 1.2, h2 = eave - 1.0;
      const butts: Array<[FaceName, number]> = [];
      for (let k = 1; k < nb; k++) {
        const z = -L / 2 + k * bay;
        for (const side of ['left', 'right'] as const) {
          if (side === 'right' && hidden(z, bw / 2 + 0.2)) continue;
          if (side === doorFace && Math.abs(z) < pw / 2 + bw / 2 + 0.2) continue;
          const f = F[side], u = side === 'left' ? z : -z, dir: Vec3 = [-f.u[0], -f.u[1], -f.u[2]];
          const P = (du: number, o: number, y: number) => facePoint(f, u + du, y, o);
          orientedPrism(sink, 'stone', [P(bw / 2, 0, -0.2), P(bw / 2, bt, -0.2), P(bw / 2, bt, h1), P(bw / 2, bt2, h1 + s1), P(bw / 2, 0, h1 + s1)], dir, bw, {});
          orientedPrism(sink, 'stone', [P(bw / 2 - 0.05, 0, h1 + s1), P(bw / 2 - 0.05, bt2, h1 + s1), P(bw / 2 - 0.05, bt2, h2), P(bw / 2 - 0.05, 0, h2 + bt2 * 1.3)], dir, bw - 0.1, { shade: 0.97 });
          butts.push([side, u]);
        }
      }

      // (dome-detail-275) the apse: a half decagon of dressed stone on the east end on its plinth, a pilaster up each
      // angle, the two-step cornice, three round-headed lights deep in its walls; its tiled half-cone of five facets with
      // ridge tiles up the hips (a body of its own for the damage reading)
      const n = 5, zE = -L / 2, ha = eave - 1.3;
      const at = (k: number, r: number): [number, number] => [Math.cos(Math.PI * k / n) * r, zE - Math.sin(Math.PI * k / n) * r];
      const plan: Vec3[] = [[a, -0.2, zE + 0.15]];
      for (let k = 0; k <= n; k++) { const [x, z] = at(k, a); plan.push([x, -0.2, z]); }
      plan.push([-a, -0.2, zE + 0.15]);
      orientedPrism(sink, 'stone', plan, [0, 1, 0], ha + 0.2, {});
      // (286, the stray-slab census: the half decagon's box stood its ruin's stub 2.4 m over open ground past the polygon's
      // far facet) recorded as the box inside it, its corners on the first angles: every face of it within the drawn walls
      const [bx, bz] = at(1, a);
      recordBody(sink, 0, (zE + bz) / 2, 2 * bx, zE - bz, ha, 'stone');
      for (let k = 0; k < n; k++) {
        const [px, pz] = at(k, a), [qx, qz] = at(k + 1, a), mid = Math.PI * (k + 0.5) / n;
        const out: Vec3 = [Math.cos(mid), 0, -Math.sin(mid)];
        const f: Face = { origin: [(px + qx) / 2, 0, (pz + qz) / 2], u: [out[2], 0, -out[0]], out, width: Math.hypot(qx - px, qz - pz) };
        faceBox(sink, 'stone', f, 0, (y0 - 0.2) / 2, 0.06, f.width + 0.1, y0 + 0.2, 0.12, { decor: true, shade: 0.94 }, { back: true });
        faceBox(sink, 'stone', f, 0, ha - 0.32, 0.05, f.width + 0.06, 0.16, 0.1, { decor: true, shade: 0.96 }, { back: true });
        faceBox(sink, 'stone', f, 0, ha - 0.12, 0.1, f.width + 0.16, 0.24, 0.2, { decor: true, shade: 1.04 }, { back: true });
        for (const e of [-1, 1]) faceBox(sink, 'stone', f, e * (f.width / 2 - 0.13), (y0 + ha - 0.4) / 2, 0.025, 0.26, ha - 0.4 - y0, 0.05, { decor: true, fineSides: true, shade: 1.05 });
        if (k >= 1 && k <= n - 2) blindLight(sink, f, 0, y0 + 1.7, 0.5, Math.min(ha - 1.0, y0 + 3.3) - y0 - 1.7, true);
      }
      const R = a + 0.32 / Math.cos(Math.PI / (2 * n)), apexY = ha + (a + 0.32) * 0.58, apex: Vec3 = [0, apexY, zE];
      for (let k = 0; k < n; k++) {
        const [px, pz] = at(k, R), [qx, qz] = at(k + 1, R);
        orientedPrism(sink, 'roof', [[px, ha - 0.04, pz], [qx, ha - 0.04, qz], apex], [0, 1, 0], 0.14, { decor: true });
        if (k > 0) sink.pipe('roof', [px, ha + 0.12, pz], [0, apexY + 0.12, zE], 0.07, 6, { decor: true });
      }

      // (dome-detail-275) the parvis before the west door: its platform a step under the threshold, paved in flags, two
      // steps down to the square, the threshold block, a stone bench along the front
      if (!turned) {
        const zf = L / 2, py = y0 - 0.18, nst = 2, tread = 0.32, pd = pv - nst * tread, px0 = -W / 2 - 0.3, px1 = W / 2 + 0.3;
        sink.span('stone', px0, -0.3, zf - 0.05, px1, py, zf + pd, { shade: 0.92 });
        for (let k = 1; k <= nst; k++) {
          const top = py * (nst + 1 - k) / (nst + 1), sw = Math.min(W, 4.4) / 2 + k * 0.2;
          sink.span('stone', -sw, -0.3, zf + pd - 0.02, sw, top - 0.01 * look(), zf + pd + k * tread - 0.01 * look(), { shade: 0.9 + look() * 0.06 });
        }
        const cols = Math.max(3, Math.round((px1 - px0) / 1.2)), cw = (px1 - px0) / cols, rd = (pd - 0.05) / 2;
        for (let i = 0; i < cols; i++) for (let j = 0; j < 2; j++) {
          const xa = px0 + i * cw + 0.03, xb = px0 + (i + 1) * cw - 0.03, za = zf + j * rd + 0.03, zb = zf + (j + 1) * rd - 0.03;
          if (withCampanile && xb > tx0 && za < tz1) continue;
          sink.span('stone', xa, py, za, xb, py + 0.02 + look() * 0.015, zb, { decor: true, fine: 'near', shade: 0.84 + look() * 0.16 });
        }
        faceBox(sink, 'stone', pf, 0, (py + y0) / 2, 0.3, 2.1, y0 - py, 0.6, { shade: 0.96 });
        for (const e of withCampanile ? [-1] : [-1, 1]) faceBox(sink, 'stone', pf, e * (pw / 2 + 1.0), py + 0.22, 0.25, 1.3, 0.44, 0.5, { decor: true, shade: 0.95 }, { back: true });
      }

      // (dome-detail-275) the weather on the sandstone: the rain's grey run down from the cornice beside the buttresses,
      // darkest under it; stones patched in another quarry's shade low on the flanks
      for (const [side, u] of butts) {
        if (look() > 0.65) continue;
        const f = F[side], len = 1.2 + look() * 1.6, yt = eave - 0.52, su = u + (look() < 0.5 ? -1 : 1) * (bw / 2 + 0.35), w = 0.4 + look() * 0.4;
        faceBox(sink, 'stone', f, su, yt - len / 2, 0.004, w, len, 0.008,
          { decor: true, tint: [0.86, 0.85, 0.83], shadeAt: (p: Vec3) => Math.min(1, 0.74 + 0.26 * (yt - p[1]) / len) });
      }
      for (const side of ['left', 'right'] as const) for (let k = 0; k < 5; k++) {
        const f = F[side], u = (look() - 0.5) * (L - 1.4), y = y0 + 0.25 + look() * 1.5;
        if (side === 'right' && hidden(-u, 0.5)) continue;
        const warm = look() < 0.5;
        faceBox(sink, 'stone', f, u, y, 0.006, 0.45 + look() * 0.45, 0.32, 0.012,
          { decor: true, fineSides: true, tint: warm ? [1.03, 1.0, 0.95] : [0.94, 0.94, 0.92], shade: 0.96 + look() * 0.08 });
      }

      if (withCampanile) {
        campanile(sink, tx0, tx1, tz0, tz1, eave, (x) => gableTop(x) + 0.15, look);
        // (dome-detail-275, the roof sweep) the nave's Marseille tiles in relief, as the dar lays them
        marseilleTiles(sink, frame, look);
        return;
      }
      // the bell arch over the front gable: two piers and their arch, the bell, the cross
      const top = frame.roof.ridgeY, z = L / 2 - 0.3;
      // (props census #5: the bell arch a crown of the roof in the house's plan: it falls with its roof section)
      roofCrown(sink, frame, { kind: 'bellcote', x0: -1.32, x1: 1.32, z0: z - 0.44, z1: z + 0.44, y0: top - 1.0, y1: top + 4.1, bucket: 'stone' }, () => {
        sink.span('stone', -1.1, top - 1.0, z - 0.3, -0.55, top + 2.0, z + 0.3);
        sink.span('stone', 0.55, top - 1.0, z - 0.3, 1.1, top + 2.0, z + 0.3);
        sink.span('stone', -1.2, top + 2.0, z - 0.34, 1.2, top + 2.5, z + 0.34);
        archHaunches(sink, { origin: [0, 0, z + 0.3], u: [1, 0, 0], out: [0, 0, 1], width: 2.2 }, 0, top + 1.4, 0.55, 0.55, top + 2.0, 0.6);
        // (dome-detail-275) the voussoirs and keystone on both faces, the imposts at the springing; the cornice over the
        // head and its little gable under the cross
        for (const oz of [1, -1]) {
          const f: Face = { origin: [0, 0, z + oz * 0.3], u: [oz, 0, 0], out: [0, 0, oz], width: 2.2 };
          archHead(sink, f, 0, top + 1.4, 0.55, 'stone', 0.14, 6);
          faceBox(sink, 'stone', f, 0, top + 2.07, 0.04, 0.2, 0.26, 0.08, { decor: true, shade: 1.06 }, { back: true });
          for (const e of [-1, 1]) faceBox(sink, 'stone', f, e * 0.83, top + 1.34, 0.03, 0.62, 0.12, 0.06, { decor: true }, { back: true });
        }
        sink.span('stone', -1.32, top + 2.5, z - 0.44, 1.32, top + 2.64, z + 0.44, { decor: true });
        orientedPrism(sink, 'stone', [[-1.18, top + 2.64, z + 0.3], [1.18, top + 2.64, z + 0.3], [0, top + 3.08, z + 0.3]], [0, 0, -1], 0.6, { decor: true });
        sink.cylinder('structureMetal', [0, top + 0.75, z], 'y', 0.6, 0.3, 10, { colour: BELL, decor: true }, 0.15);
        sink.cylinder('structureMetal', [0, top + 0.69, z], 'y', 0.06, 0.33, 10, { colour: BELL, decor: true }, 0.3);
        // (the buildings stream, 2026-10-12, the integrity check: the bell hung between the piers on nothing) its yoke
        sink.span('structureMetal', -0.6, top + 1.35, z - 0.04, 0.6, top + 1.43, z + 0.04, { colour: IRON, decor: true });
        sink.span('structureMetal', -0.035, top + 3.0, z - 0.035, 0.035, top + 4.05, z + 0.035, { colour: IRON, decor: true });
        sink.span('structureMetal', -0.25, top + 3.6, z - 0.03, 0.25, top + 3.68, z + 0.03, { colour: IRON, decor: true });
      });
      // (dome-detail-275, the roof sweep) the nave's Marseille tiles in relief, as the dar lays them
      marseilleTiles(sink, frame, look);
    });
  }, -1);
  return sink.finish();
};

/**
 * The terrace store (qabu): a vaulted stone room half into the slope, a flat roof, a low arched door. (Props census #22,
 * Lane C 2026-10-16: "three blank walls, no plinth, no lintel".) The front carries the dressed quoins, the arched door cut
 * through it under its ring of voussoirs and keystone, and two vents cut high either side. (dome-detail-275, the work
 * list: the store as plain as a box beside the hammam) The vault's own arch shows on the front as the masons left it: a
 * relieving arch of dressed voussoirs on its imposts over the door, the walling under it on a footing course; the
 * terrace's earth and rubble banked against the back and sides (within the plot's slack), held at the front corners by
 * dry-stone wing walls under their coping, stones fallen out of it and the weeds in it; the earth roof's parapet under its
 * coping with grass in the rolled earth; the quoins up all four corners over the bank; before the door the worn flags,
 * the stone mortar (jurn) and the firewood stacked against the wall.
 */
const store: RegionalBuilder = (ctx) => {
  const sink = new PartSink(uvOffset(ctx));
  const st = stateFor(ctx), look = st.look;
  const fp = footprint(ctx);
  const W = Math.max(2.0, fp.w - 0.1), D = Math.max(2.0, fp.d - 0.1);
  const small = Math.min(W, D) < 3.2, h = small ? 2.3 : 2.8;
  const spring = Math.min(1.45, h - 0.85), dw = 0.9;
  const openings: Opening[] = [{ face: 'front', storey: 0, kind: 'door', u: 0, w: dw, y0: 0, h: spring, arch: { spring } }];
  if (W >= 2.6) for (const s2 of [-1, 1]) openings.push({ face: 'front', storey: 0, kind: 'loft', u: s2 * (W / 2 - 0.6), w: 0.16, h: 0.42, y0: h - 0.95 });
  const base = dialect({ ...st, litShare: 0 });
  sink.placed(0, fp.cx, 0, fp.cz, () => {
    const frame = buildHouse(sink, {
      w: W, d: D, plinth: null, storeys: [{ h, wall: 'stone' }], roof: earthRoof(0.3), gableBucket: 'stone',
      openings, chimneys: [], gutters: null, verge: null, reveal: 0.35, spall: null, core: 'rubble',
    }, {
      ...base,
      // a vent is left empty (its reveal and the store's dark); the door's leaf fills the rectangle under the arch
      window: (s, face, o, y0, fr) => { if (o.kind !== 'loft') base.window(s, face, o, y0, fr); },
      door: (s, face, o, y0) => doorUnit(s, face, o.u, y0 + o.y0, o.w, o.h, {
        leaf: shade(st.shutter, 0.8), frame: { bucket: 'stone', width: 0.12, out: 0.04 }, transom: false, steps: { bucket: 'stone' }, leafKind: 'plank',
      }, 0),
    });
    const F = frame.faces, f = F.front, top = frame.eaveY;
    // the ring of voussoirs over the door's arch and its keystone
    archHead(sink, f, 0, spring, dw / 2, 'stone', 0.2, 7);
    faceBox(sink, 'stone', f, 0, spring + dw / 2 + 0.12, 0.05, 0.24, 0.3, 0.1, { decor: true, fineSides: true });
    // (dome-detail-275) the vault's relieving arch over the door: dressed voussoirs a hand proud, each its own shade, the
    // keystone at its crown, the imposts it springs from; the footing course along the front's foot
    const c = W / 2 - 0.75, ring = 0.22, ys = spring + 0.08, crownY = top - 0.08 - ring;
    if (c > dw / 2 + 0.4 && crownY - ys > 0.5) {
      const rise = crownY - ys, R = (c * c + rise * rise) / (2 * rise), yc = crownY - R, a0 = Math.atan2(ys - yc, c);
      const n = 9, P = (t: number, rr: number) => facePoint(f, Math.cos(t) * rr, yc + Math.sin(t) * rr, 0);
      for (let j = 0; j < n; j++) {
        // (each voussoir a joint's width short of its neighbours, alternate ones a shade apart)
        const jt = 0.012 / R, a = a0 + (Math.PI - 2 * a0) * j / n + jt, b = a0 + (Math.PI - 2 * a0) * (j + 1) / n - jt, key = j === (n - 1) / 2;
        orientedPrism(sink, 'stone', [P(a, R), P(a, R + ring + (key ? 0.08 : 0)), P(b, R + ring + (key ? 0.08 : 0)), P(b, R)], f.out, key ? 0.1 : 0.06,
          { decor: true, shade: key ? 1.08 : (j % 2 ? 0.86 : 1.0) + look() * 0.06 });
      }
      for (const e of [-1, 1]) faceBox(sink, 'stone', f, e * (c + 0.1), ys - 0.06, 0.045, 0.36, 0.12, 0.09, { decor: true, shade: 1.05 }, { back: true });
    }
    courseRun(sink, f, -0.1, 0.42, 0.07, [[-dw / 2 - 0.2, dw / 2 + 0.2]]);
    // (dome-detail-275) the drip course under the parapet and the parapet's coping
    sink.band('stone', -W / 2 - 0.07, top - 0.16, -D / 2 - 0.07, W / 2 + 0.07, top - 0.02, D / 2 + 0.07, { decor: true, shade: 1.04 });
    {
      const roof = frame.spec.roof, Py = top + roof.thickness + (roof.parapet ?? 0), ox = W / 2 + roof.eave + 0.04, oz = D / 2 + roof.eave + 0.04;
      const ix = W / 2 + roof.eave - 0.26, iz = D / 2 + roof.eave - 0.26, oo: EmitOptions = { decor: true, shade: 1.06 };
      sink.span('stone', -ox, Py - 0.02, iz, ox, Py + 0.07, oz, oo);
      sink.span('stone', -ox, Py - 0.02, -oz, ox, Py + 0.07, -iz, oo);
      sink.span('stone', -ox, Py - 0.02, -iz, -ix, Py + 0.07, iz, oo);
      sink.span('stone', ix, Py - 0.02, -iz, ox, Py + 0.07, iz, oo);
      // the grass come up in the rolled earth along the parapet's foot
      const ry = top + roof.thickness;
      for (let k = 0; k < 6; k++) {
        const side = k % 2 ? 1 : -1, x = side * (ix - 0.12 - look() * 0.15), z = (look() - 0.5) * (2 * iz - 0.6);
        tuft(sink, [x, ry - 0.01, z], 0.18 + look() * 0.12, 0.12 + look() * 0.12, look);
      }
    }
    // (dome-detail-275) the terrace's bank against the back and sides, from the wall to its toe within the plot's slack,
    // the dry-stone wing walls holding it at the front corners under their coping
    const hb = Math.min(top - 0.5, 1.05 + look() * 0.35), o = 0.55, g = -0.25, zf = D / 2 - 0.35;
    const earth: EmitOptions = { decor: true, tint: [0.66, 0.58, 0.47], shade: 0.9 };
    const T = (x: number, z: number): Vec3 => [x, hb, z], B = (x: number, z: number): Vec3 => [x, g, z];
    facing(sink, 'plaster', [T(-W / 2, -D / 2), T(W / 2, -D / 2), B(W / 2, -D / 2 - o), B(-W / 2, -D / 2 - o)], [0, o, -(hb - g)], earth);
    for (const s2 of [-1, 1]) {
      facing(sink, 'plaster', [T(s2 * W / 2, -D / 2), T(s2 * W / 2, zf), B(s2 * (W / 2 + o), zf), B(s2 * (W / 2 + o), -D / 2)], [s2 * (hb - g), o, 0], earth);
      facing(sink, 'plaster', [T(s2 * W / 2, -D / 2), B(s2 * (W / 2 + o), -D / 2), B(s2 * W / 2, -D / 2 - o)], [s2, 1, -1], earth);
      const wx0 = s2 > 0 ? W / 2 : -W / 2 - o, wx1 = s2 > 0 ? W / 2 + o : -W / 2;
      sink.span('stone', wx0, -0.3, zf - 0.02, wx1, hb + 0.2, zf + 0.38, { decor: true, shade: 0.9, tint: [0.94, 0.92, 0.88] });
      sink.span('stone', wx0 - 0.03, hb + 0.2, zf - 0.05, wx1 + 0.03, hb + 0.32, zf + 0.41, { decor: true, shade: 1.04 });
      // the bank's end over the wing wall's back
      facing(sink, 'plaster', [T(s2 * W / 2, zf), B(s2 * (W / 2 + o), zf), B(s2 * W / 2, zf)], [0, 0, 1], earth);
    }
    // stones worked out of the bank and the weeds in it
    for (let k = 0; k < 12; k++) {
      const side = k % 3 - 1, along = look(), up = 0.3 + look() * 0.6, sz = 0.12 + look() * 0.09;
      const on = side === 0 ? { x: (along - 0.5) * (W - 0.4), z: -D / 2 - o * (1 - up) } : { x: side * (W / 2 + o * (1 - up)), z: -D / 2 + along * (zf + D / 2 - 0.3) };
      const y = g + (hb - g) * up;
      rubble(sink, [on.x, y, on.z], sz, look);
      if (look() < 0.45) tuft(sink, [on.x + (look() - 0.5) * 0.3, y - 0.02, on.z + (look() - 0.5) * 0.3], 0.16 + look() * 0.1, 0.18 + look() * 0.12, look);
    }
    // (dome-detail-275) the quoins: up the front corners, and up the back corners over the bank
    quoinRun(sink, f, 1, 0, top - 0.18, 0, look, 0.38);
    quoinRun(sink, f, -1, 0, top - 0.18, 1, look, 0.38);
    quoinRun(sink, F.right, -1, hb + 0.34, top - 0.18, 1, look, 0.38);
    quoinRun(sink, F.left, 1, hb + 0.34, top - 0.18, 1, look, 0.38);
    for (const [f1, f2] of [['right', 'back'], ['back', 'left']] as const) {
      quoinRun(sink, F[f1], 1, hb + 0.04, top - 0.18, 0, look, 0.38);
      quoinRun(sink, F[f2], -1, hb + 0.04, top - 0.18, 1, look, 0.38);
    }
    // (dome-detail-275) before the door: the worn flags, the stone mortar (jurn) with its pestle, the firewood stacked
    // against the wall
    for (let i = 0; i < 3; i++) {
      const u = (i - 1) * 0.62 + (look() - 0.5) * 0.06, w = 0.56 + look() * 0.06;
      const a = facePoint(f, u - w / 2, 0, 0.06), b = facePoint(f, u + w / 2, 0, 0.5);
      sink.span('stone', a[0], -0.06, a[2], b[0], 0.015 + look() * 0.012, b[2], { decor: true, fine: 'near', shade: 0.8 + look() * 0.16 });
    }
    if (W >= 2.6) {
      const ju = -(W / 2 - 0.75), m = facePoint(f, ju, 0, 0.3);
      sink.span('stone', m[0] - 0.24, -0.05, m[2] - 0.22, m[0] + 0.24, 0.42, m[2] + 0.22, { decor: true, shade: 0.92 });
      sink.polygon('dark', [[m[0] - 0.14, 0.422, m[2] + 0.13], [m[0] + 0.14, 0.422, m[2] + 0.13], [m[0] + 0.14, 0.422, m[2] - 0.13], [m[0] - 0.14, 0.422, m[2] - 0.13]], { decor: true });
      sink.member('structureWood', [m[0] + 0.02, 0.4, m[2]], [m[0] + 0.16, 1.05, m[2] - 0.1], 0.045, 0.045, [0, 0, 1], { colour: TIMBER, decor: true, exposed: true }, 0);
      const wu = W / 2 - 0.72;
      for (let k = 0; k < 6; k++) {
        const row = k < 3 ? 0 : k < 5 ? 1 : 2, i = row === 0 ? k : row === 1 ? k - 3 : 0;
        const y = 0.07 + row * 0.122, o2 = 0.09 + i * 0.14 + row * 0.07;
        const p = facePoint(f, wu - 0.35 + (look() - 0.5) * 0.06, y, o2);
        sink.cylinder('structureWood', [p[0], p[1], p[2]], 'x', 0.7, 0.07, 6, { colour: shade(TIMBER, 0.7 + look() * 0.35), decor: true });
      }
    }
    if (!small) roller(sink, frame, look);
    spouts(sink, frame, ['back'], look);
  });
  return sink.finish();
};

/** A stone fallen out of a dry-stone bank or wall (dome-detail-275), bedded a third into what it lies on. */
function rubble(sink: PartSink, at: Vec3, size: number, look: () => number): void {
  const a = look() * Math.PI, ax: Vec3 = [Math.cos(a), 0, Math.sin(a)], az: Vec3 = [-Math.sin(a), 0, Math.cos(a)];
  const hy = size * (0.3 + look() * 0.15);
  sink.box('stone', [at[0], at[1] + hy * 0.4, at[2]], [size * (0.7 + look() * 0.4), hy, size * (0.5 + look() * 0.3)], { decor: true, shade: 0.8 + look() * 0.22 },
    new LocalFrame(ax, [0, 1, 0], az, [0, 0, 0]), { ny: true });
}

/** A tuft of grass or weed (dome-detail-275): a low four-sided spire of blades from `at`, `r` across and `h` high. */
function tuft(sink: PartSink, at: Vec3, r: number, h: number, look: () => number): void {
  const colour = shade(GRASS[Math.floor(look() * GRASS.length) % GRASS.length], 0.85 + look() * 0.3), a = look() * Math.PI;
  const apex: Vec3 = [at[0] + (look() - 0.5) * r * 0.4, at[1] + h, at[2] + (look() - 0.5) * r * 0.4];
  const ring: Vec3[] = Array.from({ length: 4 }, (_, k) => [at[0] + Math.cos(a + k * Math.PI / 2) * r, at[1], at[2] + Math.sin(a + k * Math.PI / 2) * r]);
  for (let k = 0; k < 4; k++) {
    const p = ring[k], q = ring[(k + 1) % 4], m: Vec3 = [(p[0] + q[0]) / 2 - at[0], 0.3, (p[2] + q[2]) / 2 - at[2]];
    facing(sink, 'structureWood', [p, q, apex], m, { decor: true, colour: shade(colour, k % 2 ? 0.9 : 1.05) });
  }
}
/** The dry grass and the green weeds of the terraces in summer (dome-detail-275). */
const GRASS: readonly Rgb[] = [0x8a9448, 0x9a9452, 0x7a8a42, 0xa89c5c].map(rgb);

/** The stable: a long stone barn under a flat roof (or a tile one), its arched doors and slit windows. */
const stable: RegionalBuilder = (ctx) => {
  const sink = new PartSink(uvOffset(ctx));
  const st = stateFor(ctx), rng = st.rng, look = st.look;
  const fp = footprint(ctx);
  const tile = rng() < 0.4;
  onLot(sink, fp, (Wf, Df) => {
    const W = Math.max(4, Wf - 0.1), L = Math.max(6, Df - 0.1);
    const openings: Opening[] = [
      { face: 'front', storey: 0, kind: 'door', u: 0, w: 1.6, y0: 0, h: 2.4 },
      ...windowRhythm('left', 0, L, { w: 0.25, h: 0.9, sill: 1.6, spacing: 2.2, margin: 1.0 }).map((o): Opening => ({ ...o, kind: 'loft' })),
      ...windowRhythm('right', 0, L, { w: 0.25, h: 0.9, sill: 1.6, spacing: 2.2, margin: 1.0 }).map((o): Opening => ({ ...o, kind: 'loft' })),
    ];
    const frame = buildHouse(sink, {
      w: W, d: L, plinth: { h: 0.5, out: 0.08, bucket: 'stone' }, storeys: [{ h: 3.4, wall: 'stone' }], roof: tile ? tileHip(22) : earthRoof(0.35),
      gableBucket: 'stone', openings, chimneys: [], gutters: null, verge: null, reveal: 0.35, spall: null,
    }, dialect({ ...st, litShare: 0 }));
    if (!tile) { roller(sink, frame, look); spouts(sink, frame, ['left', 'right'], look); }
    // (dome-detail-275, the roof sweep) the tile hip's Marseille tiles in relief, as the dar lays them (the earth roof
    // stays its rolled clay: no courses to lay)
    else marseilleTiles(sink, frame, look);
  }, -1);
  return sink.finish();
};

/**
 * The grape arbour (arisha; the props census #17, 2026-10-15, the judges: "hewn or round posts on stone bases with
 * notched beams and a lattice of rails; a vine with trunks climbing the posts and leaf clusters following the lattice;
 * a dressed stone terrace edge; destroyed: the frame racks over into its own posts and beams, and the leaves scatter"):
 * the terrace slab with its dressed edge, round posts on stone bases, the two beams laid in notches over their heads and
 * run out past them, the rails across the beams and the battens along the rails (the lattice), the old vine's trunk
 * twisting up a post and out along a beam, its leaves in clusters over the lattice and the grapes hanging under it.
 * It falls as a shed does (shedFall.ts): the posts snapped, the lattice down in lengths, the leaves thrown.
 */
const arisha: RegionalBuilder = (ctx) => {
  const sink = new PartSink(uvOffset(ctx));
  const look = ctx.variant, mobile = ctx.tier === 'mobile';
  const fp = footprint(ctx);
  const W = Math.max(2.4, fp.w - 0.05), D = Math.max(2.4, fp.d - 0.05), H = 2.5;
  const LEAVES: readonly Rgb[] = [0x4f6a2e, 0x5f7a34, 0x3f5a26, 0x6a7a3a].map(rgb), GRAPE = rgb(0x3a2a40), BARK = rgb(0x4a3a2c);
  // (props census r2 sweep, Lane C 2026-10-16: the arbour's box-only share 65 %) the terrace's corners and the post bases'
  // arrises dressed, the beams and rails eased
  const chamfered = (x0: number, z0: number, x1: number, z1: number, y: number, c: number): Vec3[] => [
    [x1, y, z0 + c], [x1, y, z1 - c], [x1 - c, y, z1], [x0 + c, y, z1], [x0, y, z1 - c], [x0, y, z0 + c], [x0 + c, y, z0], [x1 - c, y, z0]];
  sink.placed(0, fp.cx, 0, fp.cz, () => {
    orientedPrism(sink, 'stone', chamfered(-W / 2, -D / 2, W / 2, D / 2, -0.3, 0.12), [0, 1, 0], 0.5, {});
    // the terrace's dressed edge: a coping course a hand proud all round its top
    sink.band('stone', -W / 2 - 0.04, 0.08, -D / 2 - 0.04, W / 2 + 0.04, 0.22, D / 2 + 0.04, { decor: true, shade: 0.92 });
    // the posts on their stone bases (the corners, and a middle one on a long side)
    const xs = W > 3.4 ? [-1, 0, 1] : [-1, 1], legs: Array<{ foot: Vec3; head: Vec3 }> = [], posts: Array<[number, number, number, number]> = [];
    for (const sz of [-1, 1]) for (const k of xs) {
      const x = k * (W / 2 - 0.15), z = sz * (D / 2 - 0.15);
      orientedPrism(sink, 'stone', chamfered(x - 0.15, z - 0.15, x + 0.15, z + 0.15, 0.2, 0.04), [0, 1, 0], 0.22, { shade: 0.88 });
      sink.cylinder('structureWood', [x, 0.42, z], 'y', H - 0.42, 0.08, 8, { colour: TIMBER }, 0.075);
      legs.push({ foot: [x, 0.42, z], head: [x, H, z] }); posts.push([x, z, 0.42, H]);
    }
    // the two beams in their notches over the post heads, run out past them; the rails across; the battens along
    for (const sz of [-1, 1]) bevelSpan(sink, 'structureWood', -W / 2 - 0.15, H - 0.14, sz * (D / 2 - 0.15) - 0.07, W / 2 + 0.15, H + 0.02, sz * (D / 2 - 0.15) + 0.07, 0.025, { colour: TIMBER, uv: UV_MEMBER });
    for (let x = -W / 2 + 0.3; x < W / 2 - 0.15; x += 0.55) bevelSpan(sink, 'structureWood', x - 0.035, H + 0.02, -D / 2 - 0.1, x + 0.035, H + 0.09, D / 2 + 0.1, 0.012, { colour: shade(TIMBER, 1.08), decor: true, uv: UV_MEMBER });
    sink.dressing(mobile, () => {
      for (let z = -D / 2 + 0.3; z < D / 2 - 0.15; z += 0.6) sink.span('structureWood', -W / 2, H + 0.09, z - 0.02, W / 2, H + 0.13, z + 0.02, { colour: shade(TIMBER, 1.12), decor: true, fine: true });
      // the vine: its trunk twisting up the corner post, out along the beam and over the rails
      const px = -(W / 2 - 0.15), pz = -(D / 2 - 0.15), pts: Vec3[] = [];
      for (let k = 0; k <= 5; k++) {
        const t = k / 5, a = t * Math.PI * 1.6;
        pts.push([px + Math.cos(a) * 0.13, 0.22 + t * (H - 0.3), pz + Math.sin(a) * 0.13]);
      }
      pts.push([px + W * 0.35, H + 0.16, pz + 0.1], [px + W * 0.7, H + 0.18, pz + D * 0.3], [px + W * 0.45, H + 0.17, pz + D * 0.75]);
      for (let k = 0; k + 1 < pts.length; k++) {
        const r = k < 6 ? 0.07 - k * 0.006 : 0.035;
        sink.member('structureWood', pts[k], pts[k + 1], r, r, [0, 0, 1], { colour: shade(BARK, 0.9 + look() * 0.2), decor: true, exposed: true }, 0);
      }
      // the leaves in clusters over the lattice, each lying on a rail (kitConnectivity, the integrity check: clusters
      // laid at random stood 6-8 cm over the battens on nothing): a few leaves at their own tilts through the rail's top,
      // seen from above and below (the under side a few millimetres beneath the upper); the grapes hang from the rail
      // a leaf: a five-lobed card and its underside, the same outline a few millimetres beneath it, wound the other way
      const leaf = (c: Vec3, nrm: Vec3, r: number, twist: number, top: Rgb, under: Rgb): void => {
        const up: Vec3 = Math.abs(nrm[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0];
        const a = normalize3([up[1] * nrm[2] - up[2] * nrm[1], up[2] * nrm[0] - up[0] * nrm[2], up[0] * nrm[1] - up[1] * nrm[0]]);
        const b: Vec3 = [nrm[1] * a[2] - nrm[2] * a[1], nrm[2] * a[0] - nrm[0] * a[2], nrm[0] * a[1] - nrm[1] * a[0]];
        const pts = (o: number): Vec3[] => Array.from({ length: 5 }, (_, k) => {
          const t = twist + k * 2 * Math.PI / 5, rr = r * (k % 2 ? 0.86 : 1);
          return [c[0] + (a[0] * Math.cos(t) + b[0] * Math.sin(t)) * rr - nrm[0] * o, c[1] + (a[1] * Math.cos(t) + b[1] * Math.sin(t)) * rr - nrm[1] * o,
            c[2] + (a[2] * Math.cos(t) + b[2] * Math.sin(t)) * rr - nrm[2] * o];
        });
        sink.polygon('structureWood', pts(0), { decor: true, colour: top });
        sink.polygon('structureWood', pts(0.004).reverse(), { decor: true, colour: under });
      };
      const rails: number[] = [];
      for (let x = -W / 2 + 0.3; x < W / 2 - 0.15; x += 0.55) rails.push(x);
      const n = Math.round(W * D * 2.6);
      for (let k = 0; k < n; k++) {
        const rx = rails[Math.floor(look() * rails.length) % rails.length], cz = (look() - 0.5) * (D - 0.3), colour = LEAVES[Math.floor(look() * LEAVES.length) % LEAVES.length];
        for (let j = 0; j < 3; j++) {
          const tilt = (look() - 0.5) * 0.5, yaw = look() * Math.PI * 2, r = 0.2 + look() * 0.12;
          const nrm = normalize3([Math.sin(tilt) * Math.cos(yaw), Math.cos(tilt), Math.sin(tilt) * Math.sin(yaw)]);
          const c: Vec3 = [rx, H + 0.095 + look() * 0.01, cz + (look() - 0.5) * 0.35];
          leaf(c, nrm, r, yaw, shade(colour, 0.85 + look() * 0.3), shade(colour, 0.7));
        }
        if (look() < 0.25) sink.cylinder('structureWood', [rx, H + 0.02 - 0.22, cz], 'y', 0.22, 0.05, 6, { colour: GRAPE, decor: true, fine: true }, 0.08);
      }
    });
    recordShed(sink, legs, {
      W: W + 0.3, D: D + 0.2, pitchDeg: 4, eaveY: H + 0.1, eave: 0.1, verge: 0.1, deck: 0.08, post: 0.16, posts,
      pad: { size: 0.3, top: 0.42, bucket: 'stone', colour: null }, timber: TIMBER, boards: null, boardW: 0.2, back: false, ends: false,
      roof: { bucket: 'structureWood', colour: LEAVES[0], shape: 'splinter', lattice: true }, stone: null, pile: 0,
    });
  });
  return sink.finish();
};

/** A house shelled in the fighting: the stone walls broken, the roof's vault fallen in, its beams. */
const shelled: RegionalBuilder = (ctx) => {
  const sink = new PartSink(uvOffset(ctx));
  const rng = ctx.rng;
  const fp = footprint(ctx);
  const W = Math.max(4, fp.w - 0.2), D = Math.max(4.5, fp.d - 0.2), t = 0.55;
  sink.placed(0, fp.cx, 0, fp.cz, () => {
    sink.span('stone', -W / 2 - 0.05, -0.4, -D / 2 - 0.05, W / 2 + 0.05, 0.35, D / 2 + 0.05);
    for (const [x0, z0, x1, z1] of [[-W / 2, -D / 2, W / 2, -D / 2 + t], [-W / 2, D / 2 - t, W / 2, D / 2], [-W / 2, -D / 2 + t, -W / 2 + t, D / 2 - t], [W / 2 - t, -D / 2 + t, W / 2, D / 2 - t]] as const) {
      const along = Math.abs(x1 - x0) > Math.abs(z1 - z0);
      for (let k = 0; k < 4; k++) {
        if (rng() < 0.25) continue;
        const a = k / 4, b = (k + 1) / 4, top = 0.9 + rng() * 3.6;
        if (along) sink.span('stone', x0 + (x1 - x0) * a, 0.35, z0, x0 + (x1 - x0) * b, top, z1);
        else sink.span('stone', x0, 0.35, z0 + (z1 - z0) * a, x1, top, z0 + (z1 - z0) * b);
      }
    }
    sink.span('stone', -W * 0.3, 0.35, -D * 0.3, W * 0.28, 1.1, D * 0.25, { decor: true });
    for (let k = 0; k < 4; k++) {
      const a: Vec3 = [(rng() - 0.5) * W * 0.7, 0.5, (rng() - 0.5) * D * 0.7];
      const b: Vec3 = [a[0] + (rng() - 0.5) * 3.0, 0.5 + rng() * 2.0, a[2] + (rng() - 0.5) * 3.0];
      sink.member('structureWood', a, b, 0.18, 0.16, [0, 1, 0], { colour: k % 2 ? CHAR : TIMBER, decor: true, exposed: true });
    }
  });
  return sink.finish();
};

const CHOUF_BUILDERS: Readonly<Record<string, RegionalBuilder>> = Object.freeze({
  // the dar: two storeys under red tiles, the triple arch over the door
  farmhouse: (ctx) => dar(ctx, { storeys: 2, roof: 'tile', qanatir: true }),
  rangerlodge: (ctx) => dar(ctx, { storeys: 2, roof: 'tile', qanatir: true, stair: true }),
  // the one-storey house: under the red tile as the village's 19th-century houses are (round 5, wave 251), a share
  // still under the older flat earth roof with the stair up to it
  cottage: (ctx) => {
    const earth = ctx.rng() < EARTH_SHARE;
    return dar(ctx, { storeys: 1, roof: earth ? 'earth' : 'tile', stair: earth && Math.min(footprint(ctx).w, footprint(ctx).d) >= 6.2 });
  },
  // (round 5, wave 252: "a dense village stacked on a terraced slope") the packed house of the terrace rows: one storey
  // under the flat earth roof, its back to the terrace wall, sharing its walls with its neighbours (no stair)
  adobe: (ctx) => dar(ctx, { storeys: 1, roof: 'earth' }),
  bathhouse: hammam,
  marketRow: (ctx) => choufSouk(ctx, { st: stateFor(ctx), dialect, roof: earthRoof(0.35), spouts }),
  market: sabil,
  tavern: makeChurch(false),
  // (round 2, gauntlet wave 123: the border villages' generic tower and spire read as a Western church): their church
  // is the Chouf's own, the open bell arch on its gable; (round 5, wave 252) the village's church on the summit with its
  // campanile
  church: makeChurch(true),
  granary: store,
  barn: stable,
  woodshed: arisha,
  ruin: shelled,
});

export const CHOUF_STYLE: ArchitectureStyle = Object.freeze<ArchitectureStyle>({
  id: 'chouf',
  region: 'The Chouf on Mount Lebanon (Beiteddine, Deir el Qamar, Ain Zhalta): sandstone houses under red Marseille tiles, the triple arch, the hammam',
  surfaces: {
    // (round 2, gauntlet wave 123: the pantile's S-wave read as "corrugated-looking roofs"; the Marseille tile lies flat in
    // ribbed courses, its red brighter and more orange)
    roof: { kind: 'beavertail', tint: [0.8, 0.4, 0.25] },
    stone: { kind: 'limestone', tint: [0.84, 0.76, 0.6] },
    sourced: { plaster: false, wood: true },
    tones: {
      // the domes' limewash: a warm white
      plaster: (_h, s, l) => [0.11, Math.min(1, s * 0.25), Math.min(1, l * 1.24 + 0.1)],
    },
  },
  builders: CHOUF_BUILDERS,
  weather: {
    plaster: [[1, 1, 1], [1.0, 0.97, 0.92], [0.96, 0.95, 0.92]],
    stone: [[1, 1, 1], [0.96, 0.93, 0.88], [1.02, 0.98, 0.92], [0.92, 0.9, 0.86]],
    roof: [[1, 1, 1], [0.92, 0.88, 0.84], [1.04, 0.98, 0.94], [0.86, 0.82, 0.78]],
  },
  // the terraces' gardens: a dry stone wall round the vegetable plot, a gate, the vine arbor in a corner (yards.ts)
  yard: { kinds: ['cottage', 'farmhouse'], fence: 'wallstone', gate: 'gatestone', shed: 'woodshed', shedSize: [3.4, 3.0], garden: true },
});
