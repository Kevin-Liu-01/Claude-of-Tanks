#!/usr/bin/env node
// tools/foliage-grass-sheet.mjs — the tufts the tall grass is made of (look-288, Kevin 2026-12-25: "realistic world of
// tanks / war thunder experience"), composed from ambientCG's CC0 scans of grass leaves, panicles and a fern
// (docs/ATTRIBUTION.md). One webp, eight tufts in a row (a card's foot never bleeds into another's top in the mips).
//
// The sheet carries no colour of its own: red is the leaf's light (the scan's detail and its depth in the tuft), green
// marks a seed head or a flower, blue how far the leaf has cured. tallGrass.ts colours it from the map's own grass, so one
// sheet serves the meadow, the steppe, a reed bed and a wheat field.
//
//   node tools/foliage-grass-sheet.mjs --src=<dir of the unzipped scans>     rebuild the sheet and its ledger
//   node tools/foliage-grass-sheet.mjs --check                               the sheet matches its ledger
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createCanvas, ImageData } from '@napi-rs/canvas';
import { decodeRgba, encodeWebp, webpVersion } from './webp-codec.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = 'public/textures/foliage/grass.webp', LEDGER = 'src/world/photoGrass.ledger.json';
const T = 512, TILES = ['sward', 'swardArching', 'swardLoose', 'swardShort', 'seeding', 'flowering', 'cereal', 'fern'];
const MEAN = 0.62;
const sha = (b) => createHash('sha256').update(b).digest('hex');
const rngOf = (s) => () => { s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };

/** A scan's separate plants, left to right: the box, the light of each pixel about the plant's mean, its alpha. */
function plants(src, set, min) {
  const file = (role) => path.join(src, set, `${set}_2K-JPG_${role}.jpg`);
  const col = decodeRgba(file('Color')), op = decodeRgba(file('Opacity')), w = col.width, h = col.height;
  const lab = new Int32Array(w * h), out = [], stack = [];
  for (let s = 0; s < w * h; s++) {
    if (lab[s] || op.rgba[s * 4] < 90) continue;
    const c = { id: out.length + 1, x0: w, y0: h, x1: 0, y1: 0, area: 0, sum: 0 };
    lab[s] = c.id; stack.push(s);
    while (stack.length) {
      const k = stack.pop(), x = k % w, y = (k / w) | 0;
      c.area++; c.sum += col.rgba[k * 4] * 0.3 + col.rgba[k * 4 + 1] * 0.6 + col.rgba[k * 4 + 2] * 0.1;
      c.x0 = Math.min(c.x0, x); c.x1 = Math.max(c.x1, x); c.y0 = Math.min(c.y0, y); c.y1 = Math.max(c.y1, y);
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const nx = x + dx, ny = y + dy, n = ny * w + nx;
        if (nx < 0 || ny < 0 || nx >= w || ny >= h || lab[n] || op.rgba[n * 4] < 90) continue;
        lab[n] = c.id; stack.push(n);
      }
    }
    out.push(c);
  }
  return {
    hashes: { color: sha(readFileSync(file('Color'))), opacity: sha(readFileSync(file('Opacity'))) },
    list: out.filter((c) => c.area >= min).sort((a, b) => a.x0 - b.x0).map((c) => ({
      ...c, w: c.x1 - c.x0 + 1, h: c.y1 - c.y0 + 1,
      /** [light about 1, alpha 0..1] at a pixel of the scan. */
      at(x, y) {
        const k = Math.round(y) * w + Math.round(x);
        if (lab[k] !== c.id) return [1, 0];
        return [(col.rgba[k * 4] * 0.3 + col.rgba[k * 4 + 1] * 0.6 + col.rgba[k * 4 + 2] * 0.1) / (c.sum / c.area), op.rgba[k * 4] / 255];
      },
    })),
  };
}

const canvasOf = (w, h, put) => {
  const c = createCanvas(w, h), im = new ImageData(w, h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) im.data.set(put(x, y), (y * w + x) * 4);
  c.getContext('2d').putImageData(im, 0, 0);
  return c;
};
const byte = (v) => Math.max(0, Math.min(255, Math.round(v * 255)));

const SL = 256, SW = 20;
/** A grass leaf straightened along its midrib: SL along, SW across, foot at the left; `shade` its light, `dry` its cure. */
function leafStrip(p, shade, dry) {
  const rows = [];
  let widest = 0;
  for (let i = 0; i < SL; i++) {
    const y = p.y1 - (i + 0.5) / SL * (p.h - 1);
    let a = Infinity, b = -Infinity;
    for (let x = p.x0; x <= p.x1; x++) if (p.at(x, y)[1] > 0.4) { a = Math.min(a, x); b = Math.max(b, x); }
    rows.push([y, a, b]); if (b > a) widest = Math.max(widest, b - a);
  }
  return canvasOf(SL, SW, (i, j) => {
    const [y, a, b] = rows[i], s = i / SL;
    if (!(b > a)) return [0, 0, 0, 0];
    const half = Math.min(1, ((1 - s) / 0.45) ** 0.8) * Math.min(1, 0.55 + s * 3) * Math.max(0.5, (b - a) / widest) / 2;
    const v = (j + 0.5) / SW - 0.5;
    if (Math.abs(v) > half) return [0, 0, 0, 0];
    const [l] = p.at((a + b) / 2 + v / half * (b - a) * 0.42, y);
    const fold = v < 0 ? 0.90 : 1.08; // the two halves of a keeled leaf
    return [byte(MEAN * shade * fold * Math.max(0.4, 1 + (l - 1) * 0.9)), 0, byte(Math.min(1, dry + (1 - dry) * 0.5 * Math.max(0, s - 0.6))), 255];
  });
}
/** A plant as it was scanned, `H` pixels tall; `headFrom`: the share of its height its head starts at (2: none). */
function sprite(p, H, shade, dry, headFrom, tip = 'up') {
  const along = tip === 'up' ? p.h : p.w, across = tip === 'up' ? p.w : p.h, k = along / H, W = Math.ceil(across / k), n = Math.max(1, Math.ceil(k));
  return canvasOf(W, H, (x, y) => {
    let a = 0, l = 0;
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const u = (x + (i + 0.5) / n) * k, v = (y + (j + 0.5) / n) * k;
      const [li, al] = tip === 'up' ? p.at(p.x0 + u, p.y0 + v) : p.at(p.x0 + v, p.y0 + u);
      a += al; l += li * al;
    }
    if (!a) return [0, 0, 0, 0];
    return [byte(MEAN * shade * Math.max(0.35, l / a)), 1 - y / H > headFrom ? 255 : 0, byte(dry), Math.min(255, Math.round(a / (n * n) * 330))];
  });
}

/** A leaf bent along a curve from (x, foot): `len` long, `wide` across, leaning `lean` rad and drooping `droop` more. */
function drawLeaf(g, strip, x, len, wide, lean, droop) {
  const n = 26, d = len / n;
  let px = x, py = T + 3;
  for (let i = 0; i < n; i++) {
    const a = lean + droop * (i / n) ** 1.7;
    g.setTransform(Math.sin(a), -Math.cos(a), Math.cos(a), Math.sin(a), px, py);
    g.drawImage(strip, i * SL / n, 0, SL / n, SW, -0.4, -wide / 2, d + 0.8, wide);
    px += Math.sin(a) * d; py -= Math.cos(a) * d;
  }
  g.setTransform(1, 0, 0, 1, 0, 0);
}
function drawSprite(g, s, x, lean) {
  g.setTransform(Math.cos(lean), Math.sin(lean), -Math.sin(lean), Math.cos(lean), x, T + 2);
  g.drawImage(s, -s.width / 2, -s.height);
  g.setTransform(1, 0, 0, 1, 0, 0);
}

function build(src) {
  const blades = plants(src, 'Foliage001', 3000), heads = plants(src, 'Foliage002', 9000), herbs = plants(src, 'Foliage003', 9000), ferns = plants(src, 'LeafSet019', 9000);
  const strips = new Map();
  const strip = (k, shade, dry) => {
    const q = Math.round(shade * 8), r = Math.round(dry * 5), key = `${k}:${q}:${r}`;
    if (!strips.has(key)) strips.set(key, leafStrip(blades.list[k], q / 8, r / 5));
    return strips.get(key);
  };
  const sheet = createCanvas(T * TILES.length, T);
  /** `n` leaves from the back of the tuft to its front, `tall` the longest's height, `spread` how far they fan. */
  const sward = (g, rng, { n, tall, short = 0.45, spread, droop, wide, foot = 0.36, dry = 0.2 }) => {
    for (let i = 0; i < n; i++) {
      const back = 1 - i / n, side = (rng() + rng() - 1), len = T * tall * (short + (1 - short) * rng()) * (0.78 + 0.22 * back);
      const lean = side * spread + (rng() + rng() - 1) * 0.34, cured = rng() < dry;
      const s = strip(Math.floor(rng() * blades.list.length), 0.62 + 0.5 * (1 - back) + (rng() - 0.5) * 0.26, cured ? 0.55 + 0.45 * rng() : 0.22 * rng());
      drawLeaf(g, s, T * (0.5 + side * foot), len, wide * (0.7 + 0.6 * rng()), lean, Math.sign(lean) * droop * (0.3 + rng()));
    }
  };
  TILES.forEach((name, k) => {
    const c = createCanvas(T, T), g = c.getContext('2d'), rng = rngOf(0x6a55 + k * 977);
    g.imageSmoothingQuality = 'high';
    if (name === 'sward') sward(g, rng, { n: 150, tall: 0.97, spread: 0.36, droop: 0.7, wide: 6.2 });
    if (name === 'swardArching') sward(g, rng, { n: 135, tall: 1.02, spread: 0.5, droop: 1.2, wide: 6.2, foot: 0.3 });
    if (name === 'swardLoose') {
      sward(g, rng, { n: 70, tall: 0.98, spread: 0.4, droop: 0.9, wide: 5.8, dry: 0.3 });
      for (let i = 0; i < 5; i++) drawSprite(g, sprite(herbs.list[i % herbs.list.length], Math.round(T * (0.5 + 0.3 * rng())), 0.8 + 0.3 * rng(), 0.3 * rng(), 2), T * (0.18 + 0.16 * i), (rng() - 0.5) * 0.4);
      sward(g, rng, { n: 50, tall: 0.6, spread: 0.5, droop: 0.9, wide: 5.8, dry: 0.25 });
    }
    if (name === 'swardShort') sward(g, rng, { n: 160, tall: 0.78, short: 0.35, spread: 0.55, droop: 0.9, wide: 6.2, dry: 0.32 });
    if (name === 'seeding' || name === 'flowering') sward(g, rng, { n: 85, tall: 0.66, spread: 0.4, droop: 0.9, wide: 6 });
    if (name === 'seeding') for (let i = 0; i < 9; i++) drawSprite(g, sprite(heads.list[i % heads.list.length], Math.round(T * (0.72 + 0.24 * rng())), 0.85 + 0.35 * rng(), 0.7, 0.42), T * (0.14 + 0.09 * i), (i - 4) * 0.04 + (rng() - 0.5) * 0.12);
    if (name === 'flowering') for (let i = 0; i < 9; i++) {
      const H = T * (0.6 + 0.32 * rng()), x = T * (0.14 + 0.09 * i), lean = (i - 4) * 0.04 + (rng() - 0.5) * 0.14;
      drawLeaf(g, strip(i % 5, 0.9, 0.2), x, H, 4.5, lean, 0.1);
      const fx = x + Math.sin(lean) * H, fy = T - Math.cos(lean) * H;
      for (let f = 0; f < 5; f++) { // an umbel or a daisy's cluster of heads, each its own light
        const ox = fx + (rng() - 0.5) * 38, oy = fy + (rng() - 0.5) * 20, r = 4 + rng() * 4;
        for (let q = 0; q < 9; q++) { const a = q / 9 * 6.283 + rng(); g.fillStyle = `rgb(${byte(MEAN * (0.95 + 0.5 * rng()))},255,0)`; g.beginPath(); g.ellipse(ox + Math.cos(a) * r * 0.6, oy + Math.sin(a) * r * 0.35, r * 0.5, r * 0.28, a, 0, 6.283); g.fill(); }
      }
    }
    if (name === 'cereal') {
      sward(g, rng, { n: 34, tall: 0.72, spread: 0.24, droop: 0.9, wide: 7, foot: 0.46, dry: 0.5 });
      for (let i = 0; i < 34; i++) {
        const H = T * (0.74 + 0.2 * rng()), x = T * (0.04 + 0.92 * ((i * 0.618) % 1)), lean = (rng() - 0.5) * 0.2, light = 0.75 + 0.4 * i / 34 + (rng() - 0.5) * 0.15;
        drawLeaf(g, strip(i % 5, light, 0.6), x, H, 4.5, lean, lean);
        const ear = sprite(heads.list[i % 2 ? 3 : 1], 230, light * 1.12, 0.6, 2);
        g.setTransform(Math.cos(lean * 1.8), Math.sin(lean * 1.8), -Math.sin(lean * 1.8), Math.cos(lean * 1.8), x + Math.sin(lean * 1.4) * H, T - Math.cos(lean) * H + 60);
        g.drawImage(ear, 0, 0, ear.width, 135, -ear.width * 0.4, -92, ear.width * 0.8, 92); // the scan's head without its stem
        g.setTransform(1, 0, 0, 1, 0, 0);
      }
    }
    if (name === 'fern') for (let i = 0; i < 11; i++) {
      const f = sprite(ferns.list[i % ferns.list.length], Math.round(T * (0.62 + 0.34 * rng())), 0.6 + 0.05 * i + 0.1 * rng(), rng() < 0.2 ? 0.8 : 0.15, 2, 'left');
      drawSprite(g, f, T * (0.5 + (rng() - 0.5) * 0.16), ((i * 0.618) % 1 - 0.5) * 1.9);
    }
    sheet.getContext('2d').drawImage(c, k * T, 0);
  });
  const px = sheet.getContext('2d').getImageData(0, 0, sheet.width, T).data;
  // each tuft fades at its sides and top, so no card ends in a ruled edge
  let share = new Array(TILES.length).fill(0);
  for (let y = 0; y < T; y++) for (let x = 0; x < sheet.width; x++) {
    const i = (y * sheet.width + x) * 4 + 3, u = x % T, e = Math.min(u, T - 1 - u, y * 2) / 6;
    if (e < 1) px[i] = Math.round(px[i] * Math.max(0, e));
    if (px[i] > 110) share[Math.floor(x / T)] += 1 / (T * T);
  }
  return { px, W: sheet.width, share, sources: { Foliage001: blades.hashes, Foliage002: heads.hashes, Foliage003: herbs.hashes, LeafSet019: ferns.hashes } };
}

const arg = (name) => process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);
if (process.argv.includes('--check')) {
  const ledger = JSON.parse(readFileSync(path.join(ROOT, LEDGER), 'utf8'));
  if (sha(readFileSync(path.join(ROOT, ledger.file))) !== ledger.sha256) { console.error(`foliage grass sheet: ${ledger.file} is not the ledger's`); process.exit(1); }
  console.log('foliage grass sheet: matches its ledger');
} else {
  const src = arg('src');
  if (!src) { console.error('usage: node tools/foliage-grass-sheet.mjs --src=<dir> | --check'); process.exit(2); }
  const { px, W, share, sources } = build(src);
  mkdirSync(path.dirname(path.join(ROOT, OUT)), { recursive: true });
  const encode = ['-q', '72', '-alpha_q', '80', '-m', '6'], webp = encodeWebp(px, W, T, encode);
  writeFileSync(path.join(ROOT, OUT), webp);
  writeFileSync(path.join(ROOT, LEDGER), `${JSON.stringify({ file: OUT, sha256: sha(webp), bytes: webp.length, tile: T, tiles: TILES, encoder: webpVersion(), encode, sources }, null, 1)}\n`);
  console.log(`${OUT} ${webp.length} bytes; covered ${TILES.map((t, i) => `${t} ${share[i].toFixed(2)}`).join(', ')}`);
}
