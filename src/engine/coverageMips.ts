// src/engine/coverageMips.ts — the coverage-held mip chain of an alpha-cut texture, moved out of lighting.ts (look-288):
// the grass sheet (world/photoGrass.ts) builds its own levels with it, and through lighting.ts that import carried the
// renderer and its telemetry into every build tool that reads the world modules (tools/changed-only's partition).
import type * as THREE from 'three';

type DrawableImage = CanvasImageSource & { width: number; height: number };

function isDrawableImage(value: object | null | undefined): value is DrawableImage {
  if (!value || typeof value !== 'object' ||
      !('width' in value) || typeof value.width !== 'number' ||
      !('height' in value) || typeof value.height !== 'number') return false;
  return (typeof HTMLCanvasElement !== 'undefined' && value instanceof HTMLCanvasElement) ||
    (typeof OffscreenCanvas !== 'undefined' && value instanceof OffscreenCanvas) ||
    (typeof HTMLImageElement !== 'undefined' && value instanceof HTMLImageElement) ||
    (typeof ImageBitmap !== 'undefined' && value instanceof ImageBitmap) ||
    (typeof HTMLVideoElement !== 'undefined' && value instanceof HTMLVideoElement) ||
    (typeof SVGImageElement !== 'undefined' && value instanceof SVGImageElement) ||
    (typeof VideoFrame !== 'undefined' && value instanceof VideoFrame);
}

function alphaCoverage(data: Uint8ClampedArray, cutoff: number): number {
  let passing = 0;
  for (let index = 3; index < data.length; index += 4) {
    if (data[index] >= cutoff) passing++;
  }
  return passing / (data.length / 4);
}

function downsampleCoverageMip(previous: ImageData, size: number): ImageData {
  const current = new ImageData(size, size);
  const source = previous.data;
  const target = current.data;
  const sourceWidth = size * 2;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const topLeft = ((y * 2) * sourceWidth + x * 2) * 4;
      const topRight = topLeft + 4;
      const bottomLeft = topLeft + sourceWidth * 4;
      const bottomRight = bottomLeft + 4;
      const output = (y * size + x) * 4;
      for (let channel = 0; channel < 4; channel++) {
        target[output + channel] = (source[topLeft + channel] + source[topRight + channel] +
          source[bottomLeft + channel] + source[bottomRight + channel] + 2) >> 2;
      }
    }
  }
  return current;
}

const COVERAGE_HISTOGRAM = new Uint32Array(256);

function correctMipCoverage(
  image: ImageData,
  targetCoverage: number,
  cutoff: number,
): void {
  if (targetCoverage <= 0 || image.width < 2) return;
  const data = image.data;
  const currentCoverage = alphaCoverage(data, cutoff);
  if (currentCoverage >= targetCoverage * 0.92 && currentCoverage <= targetCoverage * 1.08) return;
  // (2026-10-24, lockdown-251) the alphas' quantile from a 256-bin histogram, the value a descending sort puts at
  // quantileIndex: the sort of every texel's alpha (a million numbers at 1024²) was a tank switch's longest task
  const histogram = COVERAGE_HISTOGRAM.fill(0);
  for (let index = 3; index < data.length; index += 4) histogram[data[index]]++;
  const count = data.length / 4;
  const quantileIndex = Math.min(count - 1, Math.max(0, Math.round(targetCoverage * count) - 1));
  let quantileValue = 0;
  for (let value = 255, seen = 0; value >= 0; value--) {
    seen += histogram[value];
    if (seen > quantileIndex) { quantileValue = value; break; }
  }
  const quantile = Math.max(1, quantileValue);
  for (let index = 3; index < data.length; index += 4) {
    const alpha = cutoff + (data[index] - quantile) * 3;
    data[index] = Math.max(0, Math.min(255, alpha));
  }
}

/**
 * Build a coverage-preserving mip chain for an alpha-tested foliage texture.
 *
 * Default GPU box-filtered mips flatten a cutout card's alpha toward its mean:
 * past a few levels the whole quad's alpha sits on one side of `alphaTest`, so
 * distant grass/leaf cards pop into SOLID RECTANGLES of the flood color (the
 * sniper-view "boxes around every grass billboard" shipping blocker) or vanish
 * entirely. Classic fix (NVIDIA alpha-mipmap technique): per level, remap
 * alpha so the fraction of texels passing the cutoff matches level 0's
 * coverage, keeping the blade/leaf silhouette readable at every distance.
 *
 * @param {THREE.Texture} tex - CanvasTexture with an alpha cutout (square, POT)
 * @param {number} cutoff - the material's alphaTest reference (0..1)
 * @returns {void}
 */
export function buildCoverageMipmaps(tex: THREE.Texture, cutoff: number): void {
  const img = tex.image as object | null | undefined;
  // look-288: an atlas handed over as pixels (the trees' sprays, the grass: an ImageData image, for its padded edges) is
  // its own level 0. It was turned away here as undrawable, so every leaf card kept the driver's averaged mips, whose
  // gaps close as they shrink: the crowns' solid pads.
  const pixels = typeof ImageData !== 'undefined' && img instanceof ImageData ? img : null;
  if (!pixels && !isDrawableImage(img)) return;
  const source = pixels ?? (img as CanvasImageSource & { width: number; height: number });
  if (!source.width || (tex.mipmaps && tex.mipmaps.length > 0)) return;
  const size = source.width;
  if (size !== source.height || (size & (size - 1)) !== 0) return; // square POT only

  let level0 = pixels;
  if (!level0) {
    const cnv = document.createElement('canvas');
    cnv.width = size;
    cnv.height = size;
    const ctx = cnv.getContext('2d', { willReadFrequently: true });
    if (!ctx) return;
    ctx.drawImage(source as CanvasImageSource, 0, 0);
    level0 = ctx.getImageData(0, 0, size, size);
  }

  const cutByte = Math.round(cutoff * 255);
  const d0 = level0.data;
  const targetCov = alphaCoverage(d0, cutByte);

  const chain = [level0];
  let prev = level0;
  let s = size;
  while (s > 1) {
    s >>= 1;
    const cur = downsampleCoverageMip(prev, s);
    correctMipCoverage(cur, targetCov, cutByte);
    chain.push(cur);
    prev = cur;
  }

  tex.mipmaps = chain;
  tex.generateMipmaps = false;
  tex.anisotropy = Math.max(tex.anisotropy, 8); // sharpen grazing-angle minification
  tex.needsUpdate = true;
}
