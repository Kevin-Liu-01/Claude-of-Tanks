// src/world/photoLeaves.ts — the photographed leaves of the grown trees (look-288, Kevin 2026-12-25).
//
// treeSprayAtlas.ts decides where every leaf of a spray sits, how long it is, how it hangs and how the light falls on it;
// this module draws the leaf itself from a scan. One sheet serves every species (tools/foliage-leaf-sheet.mjs, from
// ambientCG's CC0 leaf sets): each scan has its own mean colour divided out, so a stamp takes the species' leaf colour,
// the map's palette and the leaf's own light, and keeps the scan's veins, blemishes and outline.
//
// Their stems' bark is photographed too (tools/foliage-bark-sheet.mjs): five styles in vegetation.ts' own layout. So are
// the spruces' and pines' sprigs, each with the snow it carries (tools/foliage-needle-sheet.mjs).
//
// The sheets load beside the battle's other sources (map.ts) and is optional: without it (a failed download, the Node
// tools) the sprays and the bark are drawn as before.
import * as THREE from 'three';
import ledger from './photoLeaves.ledger.json' with { type: 'json' };
import barkLedger from './photoBark.ledger.json' with { type: 'json' };
import needleLedger from './photoNeedles.ledger.json' with { type: 'json' };
import { css, LEAF_COLOR, pointAt, setPhotoSprays, taperStroke, twigPoints, type LeafShape, type LeafTone, type PhotoLeaf, type Pt, type SprayKind } from './treeSprayAtlas.ts';

type Rng = () => number;
type PhotoLeafRow = keyof typeof ledger.leaves;
interface LeafStamper {
  /** Draw a leaf of `row` from the origin along +x, `length` long and `halfWidth` to either side. */
  stamp(ctx: CanvasRenderingContext2D, row: PhotoLeafRow, rng: Rng, length: number, halfWidth: number, tone: LeafTone): void;
}

const CELL = 128;
/** The scans' mean (sRGB) in the sheet: the generator's MEAN. */
const SHEET_MEAN = 0.72;
const ROWS = Object.keys(ledger.leaves) as PhotoLeafRow[];
/** Light steps an octave and hue steps a turn a stamp's tone is rounded to: each is one tinted strip. */
const LIGHT_STEPS = 5, HUE_STEPS = 90;

let sheet: CanvasImageSource | null = null;
let needleSheet: CanvasImageSource | null = null;
let barkImages: { color: HTMLImageElement; normal: HTMLImageElement } | null = null;
let pending: Promise<void> | null = null;

async function loadImage(file: string): Promise<HTMLImageElement> {
  const image = new Image();
  image.src = `/${file.replace(/^public\//, '')}`;
  await image.decode();
  return image;
}

/** Load the sheets once a page (a failure leaves the drawn leaves, and the next battle asks again). */
export function loadPhotoLeaves(): Promise<void> {
  if (sheet || typeof Image === 'undefined') return Promise.resolve();
  pending ??= (async () => {
    try {
      const [leaves, color, normal, needles] = await Promise.all([ledger.file, barkLedger.files[0].file, barkLedger.files[1].file, needleLedger.file].map(loadImage));
      barkImages = { color, normal };
      needleSheet = needles;
      sheet = leaves;
    } catch (error) {
      console.warn('[world] the photographed foliage did not load; the trees keep their drawn leaves and bark', error);
    } finally { pending = null; }
  })();
  return pending;
}

/** Whether this world's sprays are painted from the sheet. */
export function photoLeavesReady(): boolean { return sheet !== null; }

/** The photographed bark, a world's own textures (it disposes of them); null when the trees paint theirs. */
export function createPhotoBark(): { albedo: THREE.Texture; normal: THREE.Texture; meanReflectance: number } | null {
  if (!barkImages) return null;
  const make = (image: HTMLImageElement, colorSpace: THREE.ColorSpace): THREE.Texture => {
    const texture = new THREE.Texture(image);
    texture.colorSpace = colorSpace;
    texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
    texture.anisotropy = 8;
    texture.needsUpdate = true;
    return texture;
  };
  return { albedo: make(barkImages.color, THREE.SRGBColorSpace), normal: make(barkImages.normal, THREE.NoColorSpace), meanReflectance: barkLedger.meanReflectance };
}

/** The Node receipts hand their own decoded sheet (null: the drawn leaves). */
export function setPhotoLeafSheet(image: CanvasImageSource | null): void { sheet = image; }

/** A stamper for one atlas: the strips it tints are the atlas' own and go with it. Null without the sheet. */
function createLeafStamper(): LeafStamper | null {
  const source = sheet;
  if (!source) return null;
  const strips = new Map<string, HTMLCanvasElement>();
  const strip = (row: PhotoLeafRow, cell: number, tone: LeafTone): HTMLCanvasElement => {
    const l = Math.round(Math.log2(Math.max(0.004, tone.light)) * LIGHT_STEPS), h = Math.round(tone.hue * HUE_STEPS);
    const key = `${row}:${cell}:${l}:${h}`;
    let c = strips.get(key);
    if (c) return c;
    c = document.createElement('canvas');
    c.width = cell * (sheetColumns(row)); c.height = cell;
    const ctx = c.getContext('2d') as CanvasRenderingContext2D;
    const draw = (): void => ctx.drawImage(source, 0, ROWS.indexOf(row) * CELL, sheetColumns(row) * CELL, CELL, 0, 0, c!.width, cell);
    ctx.imageSmoothingQuality = 'high';
    draw();
    ctx.globalCompositeOperation = 'multiply';
    ctx.fillStyle = brighten(css(h / HUE_STEPS, tone.sat, 2 ** (l / LIGHT_STEPS)), 1 / SHEET_MEAN);
    ctx.fillRect(0, 0, c.width, cell);
    ctx.globalCompositeOperation = 'destination-in';
    draw();
    strips.set(key, c);
    return c;
  };
  return {
    stamp(ctx, row, rng, length, halfWidth, tone) {
      const leaves = ledger.leaves[row], k = Math.min(leaves.length - 1, (rng() * leaves.length) | 0), [along, across] = leaves[k];
      // the strip's cell a power of two at or over the leaf's drawn length: no scan is minified past 2:1 in a stamp
      const cell = length > 64 ? 128 : length > 32 ? 64 : 32, span = spanOf(row), q = cell / CELL;
      const w = span * cell, sx = length / (along * q), sy = (halfWidth * 2) / (across * q) * (rng() < 0.5 ? -1 : 1);
      ctx.save();
      ctx.scale(sx, sy);
      ctx.drawImage(strip(row, cell, tone), k * w, 0, w, cell, -3 * q, -cell / 2, w, cell);
      ctx.restore();
    },
  };
}

interface SprigStamper {
  /** Draw a sprig from its cut end at the origin along +x, `length` long; `snow` 0..1 lays its snow over it. */
  stamp(ctx: CanvasRenderingContext2D, cell: number, length: number, tone: LeafTone, snow: number, mirror: boolean): void;
}
/** The sheet's sprigs: the spruce's, larger to smaller, then the pine's. */
const SPRIGS = Object.freeze({
  spruce: needleLedger.sprigs.flatMap((s, i) => (s.row === 'spruce' ? [i] : [])),
  pine: needleLedger.sprigs.flatMap((s, i) => (s.row === 'pine' ? [i] : [])),
});
const SPRIG_CELL = 256, SPRIG_MEAN = 0.62;

/** The Node receipts hand their own decoded sheet (null: the drawn needles). */
export function setPhotoNeedleSheet(image: CanvasImageSource | null): void { needleSheet = image; }

/** A stamper of the conifers' photographed sprigs for one atlas; null without the sheet. */
function createSprigStamper(): SprigStamper | null {
  const source = needleSheet;
  if (!source) return null;
  const cells = new Map<string, HTMLCanvasElement>();
  const tinted = (cell: number, size: number, tone: LeafTone): HTMLCanvasElement => {
    const l = Math.round(Math.log2(Math.max(0.004, tone.light)) * LIGHT_STEPS), h = Math.round(tone.hue * HUE_STEPS);
    const key = `${cell}:${size}:${l}:${h}`;
    let c = cells.get(key);
    if (c) return c;
    c = document.createElement('canvas');
    c.width = c.height = size;
    const ctx = c.getContext('2d') as CanvasRenderingContext2D;
    const draw = (): void => ctx.drawImage(source, cell * SPRIG_CELL, 0, SPRIG_CELL, SPRIG_CELL, 0, 0, size, size);
    ctx.imageSmoothingQuality = 'high';
    draw();
    ctx.globalCompositeOperation = 'multiply';
    ctx.fillStyle = brighten(css(h / HUE_STEPS, tone.sat, 2 ** (l / LIGHT_STEPS)), 1 / SPRIG_MEAN);
    ctx.fillRect(0, 0, size, size);
    ctx.globalCompositeOperation = 'destination-in';
    draw();
    cells.set(key, c);
    return c;
  };
  return {
    stamp(ctx, cell, length, tone, snow, mirror) {
      const { foot, height } = needleLedger.sprigs[cell], side = length / height;
      const size = side > 128 ? 256 : side > 64 ? 128 : 64;
      ctx.save();
      ctx.rotate(Math.PI / 2);
      if (mirror) ctx.scale(-1, 1);
      ctx.imageSmoothingQuality = 'high';
      const x = -foot * side, y = -(1 - 4 / SPRIG_CELL) * side;
      ctx.drawImage(tinted(cell, size, tone), x, y, side, side);
      if (snow > 0) {
        ctx.globalAlpha = Math.min(1, snow);
        ctx.drawImage(source, cell * SPRIG_CELL, SPRIG_CELL, SPRIG_CELL, SPRIG_CELL, x, y, side, side);
      }
      ctx.restore();
    },
  };
}

const spanOf = (row: PhotoLeafRow): number => (row === 'frond' ? 2 : 1);
const sheetColumns = (row: PhotoLeafRow): number => ledger.leaves[row].length * spanOf(row);

/** An rgb() colour times `k`, held at white. */
function brighten(rgb: string, k: number): string {
  const [r, g, b] = (rgb.match(/[\d.]+/g) ?? ['0', '0', '0']).map((v) => Math.min(255, Math.round(Number(v) * k)));
  return `rgb(${r},${g},${b})`;
}

/**
 * look-288 (Kevin 2026-12-25, "realistic world of tanks / war thunder"): the photographed leaves' law. The drawn sprays
 * packed their leaves edge to edge along every twig, so a card's middle was one solid mass and a crown a stack of pads.
 * Real foliage is gaps and contrast: fewer leaves on more, longer twigs that fill the tile, a leaf in the light beside
 * one in the shade.
 */
const PHOTO_LEAF_LAW = Object.freeze({ leafScale: 0.62, spacingScale: 1.1, extraTwigs: 11, backLayer: 0.42, vein: 0.8, stemFrom: 0.3, wood: 0.8 });
const PHOTO_SHRUB_LAW = Object.freeze({ leafScale: 0.5, spacingScale: 0.85, extraTwigs: 11, backLayer: 0.42, vein: 0.85, stemFrom: 0.08, wood: 1.2 });
/** look-288: the photographed leaf each drawn outline takes; the pinnate leaflets stay drawn. */
const PHOTO_LEAF: Readonly<Partial<Record<LeafShape, PhotoLeafRow>>> = Object.freeze({
  lobed: 'lobed', deltoid: 'deltoid', lance: 'lance', falcate: 'lance', oval: 'oval', round: 'oval', serrate: 'serrate',
});
/** The kinds whose leaf is another photograph than their outline's: thick glossy evergreens, the birch's toothed one. */
const PHOTO_LEAF_KIND: Readonly<Partial<Record<SprayKind, PhotoLeafRow>>> = Object.freeze({
  mangrove: 'leathery', holmOak: 'leathery', olive: 'leathery', birch: 'serrate',
});
/** The conifers whose boughs are laid from the photographed sprigs. */
const PHOTO_BOUGH: Partial<Record<SprayKind, 'spruce' | 'pine'>> = Object.freeze({ spruce: 'spruce', fir: 'spruce', pine: 'pine', aleppoPine: 'pine', pinyon: 'pine', redPine: 'pine' });

/**
 * look-288: a conifer's bough of photographed sprigs. A spruce's is a flat fan: a stem with sprigs in pairs up both sides,
 * long at the seat and short at the end, a shaded set under them that fills the fan; a pine's is a few shoots swept up to
 * their brushes. Each sprig carries its own snow, so the next one up lies over it.
 */
function paintPhotoBough(ctx: CanvasRenderingContext2D, S: number, rng: Rng, kind: SprayKind, sprigs: SprigStamper, snow: number): Pt[][] {
  const base = LEAF_COLOR[kind], pine = PHOTO_BOUGH[kind] === 'pine', cells = SPRIGS[pine ? 'pine' : 'spruce'];
  const stem = twigPoints({ x: S * 0.5, y: S * 0.96 }, -Math.PI / 2 + (rng() - 0.5) * 0.2, S * (pine ? 0.52 : 0.60), (rng() - 0.5) * 0.3, 10);
  const lay = (p: Pt, a: number, length: number, light: number, load: number): void => {
    // the fan's wide sprigs near the seat, the plain ones toward the end
    const cell = cells[Math.min(cells.length - 1, (rng() * (pine ? cells.length : length > S * 0.3 ? 3 : 5)) | 0)];
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.rotate(a);
    sprigs.stamp(ctx, cell, length, { hue: base.hue + (rng() - 0.5) * 0.02, sat: base.sat, light: base.light * light }, load * (0.65 + rng() * 0.35), rng() < 0.5);
    ctx.restore();
  };
  const pairs = pine ? 3 : 5, spread = pine ? 0.62 : 0.88;
  for (let layer = 0; layer < 2; layer++) {
    const under = layer === 0;
    for (let k = 0; k < pairs; k++) for (const side of [-1, 1]) {
      const t = 0.08 + (k + (side > 0 ? 0.45 : 0) + rng() * 0.25 + (under ? 0.3 : 0)) / pairs * 0.84, at = pointAt(stem, Math.min(0.97, t));
      const length = S * (pine ? 0.36 : 0.44) * (1.12 - t * 0.5) * (0.88 + rng() * 0.24);
      lay(at.p, at.a + side * (spread + (under ? 0.16 : 0) + (rng() - 0.5) * 0.22), length, (under ? 0.62 : 0.98) + rng() * 0.22, under ? 0 : snow);
    }
    if (under) taperStroke(ctx, stem, S * 0.014, S * 0.006, css(0.06, 0.25, 0.09));
  }
  const end = pointAt(stem, 1);
  lay(end.p, end.a, S * (pine ? 0.36 : 0.34), 1.2, snow);
  return [stem];
}

setPhotoSprays((kind) => {
  const leaves = createLeafStamper(), sprigs = PHOTO_BOUGH[kind] ? createSprigStamper() : null;
  return {
    leaf: leaves && ((shape: LeafShape, shrub: boolean): PhotoLeaf | null => {
      const row = PHOTO_LEAF_KIND[kind] ?? PHOTO_LEAF[shape];
      return row ? {
        law: shrub ? PHOTO_SHRUB_LAW : PHOTO_LEAF_LAW,
        outside: (p, angle, reach, S) => Math.hypot((p.x + Math.cos(angle) * reach) / S * 2 - 1, (p.y + Math.sin(angle) * reach) / S * 2 - 1) > 0.86,
        facing: (rng) => 0.62 + 0.86 * rng() * rng() + 0.3 * rng(),
        stamp: (ctx, rng, length, halfWidth, tone) => leaves.stamp(ctx, row, rng, length, halfWidth * (0.72 + rng() * 0.42), tone),
      } : null;
    }),
    bough: sprigs && ((ctx, S, rng, snow) => paintPhotoBough(ctx, S, rng, kind, sprigs, snow)),
  };
});
