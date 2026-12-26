// src/world/photoGrass.ts — the tufts the tall grass is drawn with (look-288, Kevin 2026-12-25).
//
// tools/foliage-grass-sheet.mjs composes eight tufts from CC0 scans, side by side: red the leaf's light about SHEET_MEAN,
// green a seed head or a flower, blue how far the leaf has cured, alpha its outline. tallGrass.ts gives them the map's
// colours. One texture serves every sward of the page.
import * as THREE from 'three';
import ledger from './photoGrass.ledger.json' with { type: 'json' };
import { buildCoverageMipmaps } from '../engine/coverageMips.ts';

export const GRASS_SHEET = Object.freeze({ tiles: ledger.tiles.length, mean: 0.62, alphaTest: 0.36 });
export const grassTile = (name: string): number => {
  const k = ledger.tiles.indexOf(name);
  if (k < 0) throw new Error(`world/photoGrass: no tuft ${name}`);
  return k;
};

let texture: THREE.Texture | null = null;
let sheetLevels: ImageData[] | null = null;
let pending: Promise<THREE.Texture | null> | null = null;

/** The sheet as a texture, once a page; null when it did not load (the sward stays hidden and the next battle asks again). */
export function loadPhotoGrass(): Promise<THREE.Texture | null> {
  if (texture || typeof Image === 'undefined') return Promise.resolve(texture);
  pending ??= (async () => {
    try {
      const image = new Image();
      image.src = `/${ledger.file.replace(/^public\//, '')}`;
      await image.decode();
      const canvas = document.createElement('canvas');
      canvas.width = image.naturalWidth; canvas.height = image.naturalHeight;
      const context = canvas.getContext('2d', { willReadFrequently: true })!;
      context.drawImage(image, 0, 0);
      const levels = tuftMips(context, canvas.width, canvas.height);
      const made = new THREE.Texture(levels[0]);
      made.colorSpace = THREE.NoColorSpace;
      made.wrapS = made.wrapT = THREE.ClampToEdgeWrapping;
      made.minFilter = THREE.LinearMipmapLinearFilter;
      made.anisotropy = 8;
      made.mipmaps = levels;
      made.generateMipmaps = false;
      made.needsUpdate = true;
      sheetLevels = levels;
      texture = made;
    } catch (error) {
      console.warn('[world] the photographed grass did not load; the tall grass stays hidden', error);
    } finally { pending = null; }
    return texture;
  })();
  return pending;
}

type Rgb = readonly [number, number, number];
/** One tuft of the sheet as a card's own pixels, `size` a side, coloured from its foot to its tip (sRGB, 0..1), its cured
 * leaves toward `dry`; null without the sheet. */
export function paintPhotoTuft(name: string, size: number, foot: Rgb, tip: Rgb, dry: Rgb): ImageData | null {
  const level = sheetLevels?.find((l) => l.height === size);
  if (!level) return null;
  const out = new ImageData(size, size), x0 = grassTile(name) * size;
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const i = (y * level.width + x0 + x) * 4, o = (y * size + x) * 4, t = (1 - y / size) ** 0.8;
    const light = level.data[i] / 255 / GRASS_SHEET.mean, cured = level.data[i + 2] / 255 * 0.8;
    for (let c = 0; c < 3; c++) {
      const green = foot[c] + (tip[c] - foot[c]) * t;
      out.data[o + c] = 255 * Math.min(1, (green + (dry[c] * (0.7 + 0.3 * t) - green) * cured) * light);
    }
    out.data[o + 3] = level.data[i + 3];
  }
  return out;
}

/** Each tuft's own mips, its cover held at every size (buildCoverageMipmaps), laid side by side again: the sheet's levels. */
function tuftMips(context: CanvasRenderingContext2D, width: number, tile: number): ImageData[] {
  const chains: ImageData[][] = [];
  for (let k = 0; k < width / tile; k++) {
    const pixels = context.getImageData(k * tile, 0, tile, tile), d = pixels.data;
    // straight alpha: the clear texels take a leaf's own values, so no filtered edge darkens
    for (let i = 0; i < d.length; i += 4) if (d[i + 3] < 8) { d[i] = 150; d[i + 1] = 0; d[i + 2] = 50; d[i + 3] = 0; }
    const one = new THREE.Texture(pixels);
    buildCoverageMipmaps(one, GRASS_SHEET.alphaTest);
    chains.push(one.mipmaps as unknown as ImageData[]);
  }
  const levels = chains[0].map((_, level) => {
    const n = tile >> level, out = new ImageData(n * chains.length, n);
    chains.forEach((chain, k) => {
      for (let y = 0; y < n; y++) out.data.set(chain[level].data.subarray(y * n * 4, (y + 1) * n * 4), (y * out.width + k * n) * 4);
    });
    return out;
  });
  // past one texel a tuft the sheet itself still halves to 1 x 1
  for (let w = chains.length >> 1; w >= 1; w >>= 1) levels.push(new ImageData(levels[levels.length - 1].data.slice(0, w * 4), w, 1));
  return levels;
}
