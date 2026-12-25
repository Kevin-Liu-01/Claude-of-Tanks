#!/usr/bin/env node
// tools/foliage-bark-sheet.mjs — the photographed barks the grown trees' stems wear (look-288).
//
// vegetation.ts keeps five bark styles side by side in one sheet, each round the stem once (240 of 256 columns, then a
// 16-column gutter that repeats its first ones). This tool writes the same layout at twice the size from CC0 scans
// (ambientCG, Poly Haven; docs/ATTRIBUTION.md): bark.webp the colour, bark-normal.webp the relief of the scans' height
// maps (green up, as the painted sheet's own). A strip is a scan's own crop, made to close round the stem
// by crossfading its last columns into the ones before its first.
//
//   node tools/foliage-bark-sheet.mjs --src=<dir of the unzipped scans>     rebuild both files and the ledger
//   node tools/foliage-bark-sheet.mjs --check                               both match the ledger
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { decodeRgba, encodeWebp, webpVersion } from './webp-codec.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = 'public/textures/foliage/bark.webp', OUT_N = 'public/textures/foliage/bark-normal.webp', LEDGER = 'src/world/photoBark.ledger.json';
const S = 512, B = 480, FADE = 60;
/**
 * The styles in vegetation.ts' order. `zoom`: scan pixels a sheet pixel (a scan is 1024 px over 1 to 2 m; a strip is a
 * stem's girth). `mean`: the strip's mean colour (sRGB), the painted style's own, so every species' stem tint still
 * lands where it was set; `chroma`: how much of the scan's own hue it keeps; `contrast`: about its mean; `relief`: the normal map's strength.
 */
const STYLES = Object.freeze([
  { style: 'furrowed', color: 'Bark012/Bark012_1K-JPG_Color.jpg', height: 'Bark012/Bark012_1K-JPG_Displacement.jpg', zoom: 1.5, mean: [178, 172, 165], chroma: 0.5, contrast: 1.5, relief: 5 },
  { style: 'scaly', color: 'ph/pine_bark/Diffuse.jpg', height: 'ph/pine_bark/Displacement.jpg', zoom: 1.6, mean: [150, 138, 126], chroma: 0.6, contrast: 1.1, relief: 6 },
  { style: 'smooth', color: 'ph/bark_bluegum/Diffuse.jpg', height: 'ph/bark_bluegum/Displacement.jpg', zoom: 1.6, mean: [175, 169, 155], chroma: 0.6, contrast: 0.8, relief: 5 },
  { style: 'papery', color: 'ph/sakura_bark/Diffuse.jpg', height: 'ph/sakura_bark/Displacement.jpg', zoom: 1.7, mean: [205, 202, 195], chroma: 0.15, contrast: 0.85, relief: 2.5, birch: true },
  { style: 'meander', color: 'ph/jolcham_oak_bark_01/Diffuse.jpg', height: 'ph/jolcham_oak_bark_01/Displacement.jpg', zoom: 1.7, mean: [177, 173, 167], chroma: 0.45, contrast: 0.7, relief: 6 },
]);
const sha = (b) => createHash('sha256').update(b).digest('hex');

/** A box-filtered sample of an image that repeats, `ch` a channel. */
function sampler({ rgba, width, height }, zoom) {
  const n = Math.max(1, Math.round(zoom * 1.2));
  return (u, v, ch) => {
    let t = 0;
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const x = Math.floor((u + (i + 0.5) / n) * zoom), y = Math.floor((v + (j + 0.5) / n) * zoom);
      t += rgba[((((y % height) + height) % height) * width + (((x % width) + width) % width)) * 4 + ch];
    }
    return t / (n * n);
  };
}
const linear = (v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4);
/** Seeded noise for the birch's dark scars. */
const rngOf = (s) => () => { s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };

function build(src) {
  const W = S * STYLES.length, col = new Uint8Array(W * S * 4), nrm = new Uint8Array(W * S * 4), sources = {};
  let reflectance = 0;
  STYLES.forEach((st, k) => {
    const cf = path.join(src, st.color), hf = path.join(src, st.height);
    sources[st.style] = { color: [st.color, sha(readFileSync(cf))], height: [st.height, sha(readFileSync(hf))] };
    const ci = decodeRgba(cf), hi = decodeRgba(hf);
    // the strip's height in the scan divides the scan's own (1024 px), so it repeats up the stem
    const vz = ci.height / S / Math.max(1, Math.round(ci.height / S / st.zoom));
    const strip = new Float32Array(B * S * 4), c = sampler(ci, st.zoom), h = sampler(hi, st.zoom);
    const at = (f, x, y, ch) => f(x, y * vz / st.zoom, ch);
    for (let y = 0; y < S; y++) for (let x = 0; x < B; x++) {
      const w = x >= B - FADE ? (x - (B - FADE)) / FADE : 0;
      for (let ch = 0; ch < 4; ch++) {
        const f = ch < 3 ? c : h, q = ch < 3 ? ch : 0;
        strip[(y * B + x) * 4 + ch] = at(f, x, y, q) * (1 - w) + (w > 0 ? at(f, x - B, y, q) * w : 0);
      }
    }
    if (st.birch) paintBirch(strip);
    const mean = [0, 0, 0], n = B * S; let lo = 255, up = 0;
    for (let i = 0; i < n; i++) { for (let ch = 0; ch < 3; ch++) mean[ch] += strip[i * 4 + ch] / n; lo = Math.min(lo, strip[i * 4 + 3]); up = Math.max(up, strip[i * 4 + 3]); }
    const lum = (r, g, b) => r * 0.3 + g * 0.55 + b * 0.15, ml = lum(...mean), tl = lum(...st.mean);
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      const i = (y * B + (x % B)) * 4, o = (y * W + k * S + x) * 4, l = lum(strip[i], strip[i + 1], strip[i + 2]);
      for (let ch = 0; ch < 3; ch++) {
        // the texel's light about the mean, and its own hue's share, on the style's colour
        const own = strip[i + ch] - l - (mean[ch] - ml);
        col[o + ch] = Math.max(0, Math.min(255, Math.round(st.mean[ch] * Math.max(0.06, 1 + (l / ml - 1) * st.contrast) + own * st.chroma * tl / ml)));
      }
      const H = (dx, dy) => (strip[(((y + dy + S) % S) * B + (x + dx + B) % B) * 4 + 3] - lo) / Math.max(1, up - lo);
      const gx = -(H(1, -1) + 2 * H(1, 0) + H(1, 1) - H(-1, -1) - 2 * H(-1, 0) - H(-1, 1)) * st.relief, gy = (H(-1, 1) + 2 * H(0, 1) + H(1, 1) - H(-1, -1) - 2 * H(0, -1) - H(1, -1)) * st.relief, len = Math.hypot(gx, gy, 1);
      nrm[o] = Math.round(gx / len * 127.5 + 127.5); nrm[o + 1] = Math.round(gy / len * 127.5 + 127.5); nrm[o + 2] = Math.round(127.5 / len + 127.5);
      col[o + 3] = nrm[o + 3] = 255;
      if (k === 0 && x < B) reflectance += (linear(col[o]) * 0.2126 + linear(col[o + 1]) * 0.7152 + linear(col[o + 2]) * 0.0722) / (B * S);
      // the first strip's gutter is the smooth white the snow's constant UV reads (prepareTreeBarkSurface)
      if (k === 0 && x >= B) { col[o] = col[o + 1] = col[o + 2] = 255; nrm[o] = nrm[o + 1] = 128; nrm[o + 2] = 255; }
    }
  });
  return { W, col, nrm, sources, reflectance };
}

/** A birch on the cherry's banded bark: its lenticel bands kept, the black cracked bands and the branch chevrons added. */
function paintBirch(strip) {
  const rng = rngOf(0xb1c4);
  const dark = (x, y, a) => {
    const i = ((((y % S) + S) % S) * B + (((x % B) + B) % B)) * 4;
    for (let ch = 0; ch < 3; ch++) strip[i + ch] *= 1 - a * (0.86 - ch * 0.01);
    strip[i + 3] *= 1 - a * 0.3;
  };
  for (let k = 0; k < 26; k++) {
    const cx = rng() * B, cy = rng() * S, w = 16 + rng() * rng() * 110, h = 1.5 + rng() * rng() * 9, p = [rng() * 6.3, rng() * 6.3, rng() * 6.3], chevron = rng() < 0.16;
    for (let dx = -w; dx <= w; dx++) {
      const t = dx / w, edge = (1 - t * t) ** 0.6, wob = Math.sin(dx * 0.11 + p[0]) * 1.6 + Math.sin(dx * 0.29 + p[1]) * 1.1 + Math.sin(dx * 0.71 + p[2]) * 0.8;
      const mid = cy + wob + (chevron ? Math.abs(t) * h * 2.2 : 0), half = (chevron ? h * 1.6 : h) * edge * (0.75 + 0.35 * Math.sin(dx * 0.19 + p[1]));
      for (let y = Math.floor(mid - half - 1); y <= mid + half + 1; y++) dark(Math.round(cx + dx), y, Math.max(0, Math.min(1, half + 0.5 - Math.abs(y - mid))) * 0.92);
    }
  }
}

const arg = (name) => process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);
if (process.argv.includes('--check')) {
  const ledger = JSON.parse(readFileSync(path.join(ROOT, LEDGER), 'utf8')), bad = ledger.files.filter((f) => sha(readFileSync(path.join(ROOT, f.file))) !== f.sha256);
  if (bad.length) { console.error(`foliage bark sheet: ${bad.map((f) => f.file).join(', ')} not the ledger's`); process.exit(1); }
  console.log('foliage bark sheet: both files match their ledger');
} else {
  const src = arg('src');
  if (!src) { console.error('usage: node tools/foliage-bark-sheet.mjs --src=<dir> | --check'); process.exit(2); }
  const { W, col, nrm, sources, reflectance } = build(src);
  mkdirSync(path.dirname(path.join(ROOT, OUT)), { recursive: true });
  const files = [[OUT, col, ['-q', '78', '-sharp_yuv', '-m', '6']], [OUT_N, nrm, ['-q', '82', '-m', '6']]].map(([file, px, encode]) => {
    const webp = encodeWebp(px, W, S, encode);
    writeFileSync(path.join(ROOT, file), webp);
    return { file, bytes: webp.length, sha256: sha(webp), encode };
  });
  writeFileSync(path.join(ROOT, LEDGER), `${JSON.stringify({ width: W, height: S, meanReflectance: Number(reflectance.toFixed(4)), encoder: webpVersion(), files, sources }, null, 1)}\n`);
  console.log(files.map((f) => `${f.file} ${f.bytes}`).join('  '));
}
