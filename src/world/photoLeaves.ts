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

type Rng = () => number;
export type PhotoLeafRow = keyof typeof ledger.leaves;
interface LeafTone { hue: number; sat: number; light: number }
export interface LeafStamper {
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
export function createLeafStamper(css: (h: number, s: number, l: number) => string): LeafStamper | null {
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

export interface SprigStamper {
  /** Draw a sprig from its cut end at the origin along +x, `length` long; `snow` 0..1 lays its snow over it. */
  stamp(ctx: CanvasRenderingContext2D, cell: number, length: number, tone: LeafTone, snow: number, mirror: boolean): void;
}
/** The sheet's sprigs: the spruce's, larger to smaller, then the pine's. */
export const SPRIGS = Object.freeze({
  spruce: needleLedger.sprigs.flatMap((s, i) => (s.row === 'spruce' ? [i] : [])),
  pine: needleLedger.sprigs.flatMap((s, i) => (s.row === 'pine' ? [i] : [])),
});
const SPRIG_CELL = 256, SPRIG_MEAN = 0.62;

/** The Node receipts hand their own decoded sheet (null: the drawn needles). */
export function setPhotoNeedleSheet(image: CanvasImageSource | null): void { needleSheet = image; }

/** A stamper of the conifers' photographed sprigs for one atlas; null without the sheet. */
export function createSprigStamper(css: (h: number, s: number, l: number) => string): SprigStamper | null {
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
