#!/usr/bin/env node
// tools/foliage-needle-sheet.mjs — the photographed sprigs the conifers' boughs are laid from (look-288).
//
// Cuts the spruce sprigs and the pine shoots out of the twig maps of two Poly Haven trees (CC0, docs/ATTRIBUTION.md): each
// stands on its cut end in a 256 px cell, its own mean colour divided out (treeSprayAtlas.ts tints it to the species and the
// map). The second row is the snow each one carries: white over the thick of its needles, broken up, never past them.
//
//   node tools/foliage-needle-sheet.mjs --src=<dir of the models' 2K twig maps>    rebuild the sheet and its ledger
//   node tools/foliage-needle-sheet.mjs --check                                    the sheet matches the ledger's digest
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { decodeRgba, encodeWebp, webpVersion } from './webp-codec.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = 'public/textures/foliage/needles.webp', LEDGER = 'src/world/photoNeedles.ledger.json';
const CELL = 256, MEAN = 0.62, PAD = 4;
/** A cell: its model, the sprig's box in the 2K map (shares), and the turn that stands it on its cut end. */
const CELLS = Object.freeze([
  { row: 'spruce', model: 'fir_tree_01', box: [0.30, 0.38, 0.655, 0.79], turn: 0 },
  { row: 'spruce', model: 'fir_tree_01', box: [0.62, 0.44, 0.97, 0.835], turn: 0 },
  { row: 'spruce', model: 'fir_tree_01', box: [0.65, 0.03, 0.95, 0.375], turn: 0 },
  { row: 'spruce', model: 'fir_tree_01', box: [0.18, 0.03, 0.435, 0.32], turn: 0 },
  { row: 'spruce', model: 'fir_tree_01', box: [0.485, 0.25, 0.64, 0.405], turn: 0 },
  { row: 'spruce', model: 'fir_tree_01', box: [0.53, 0.09, 0.60, 0.235], turn: 0 },
  { row: 'pine', model: 'pine_tree_01', box: [0.03, 0.035, 0.225, 0.445], turn: 0 },
  { row: 'pine', model: 'pine_tree_01', box: [0.64, 0.335, 0.94, 0.52], turn: -80 },
]);
const sha = (b) => createHash('sha256').update(b).digest('hex');
const smooth = (a, b, v) => { const t = Math.max(0, Math.min(1, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
const hash = (x, y) => { let h = Math.imul(x, 0x1f123bb5) ^ Math.imul(y, 0x5f356495); h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d); return ((h ^ (h >>> 13)) >>> 0) / 4294967296; };
const noise = (x, y) => {
  const i = Math.floor(x), j = Math.floor(y), u = smooth(0, 1, x - i), v = smooth(0, 1, y - j);
  return (hash(i, j) * (1 - u) + hash(i + 1, j) * u) * (1 - v) + (hash(i, j + 1) * (1 - u) + hash(i + 1, j + 1) * u) * v;
};

/** The box's largest sprig: its texels, joined across gaps of up to `gap` texels (a needle's shadowed root), nothing else's. */
function sprigMask(op, w, x0, y0, x1, y1, gap = 5) {
  const bw = x1 - x0, bh = y1 - y0, solid = new Uint8Array(bw * bh), label = new Int32Array(bw * bh);
  for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) solid[y * bw + x] = op[((y + y0) * w + x + x0) * 4] > 100 ? 1 : 0;
  let best = 0, bestN = 0, id = 0;
  for (let s = 0; s < solid.length; s++) {
    if (!solid[s] || label[s]) continue;
    const stack = [s]; let n = 0; label[s] = ++id;
    while (stack.length) {
      const k = stack.pop(), x = k % bw, y = (k / bw) | 0; n++;
      for (let j = -gap; j <= gap; j++) for (let i = -gap; i <= gap; i++) {
        const nx = x + i, ny = y + j, q = ny * bw + nx;
        if (nx < 0 || ny < 0 || nx >= bw || ny >= bh || !solid[q] || label[q]) continue;
        label[q] = id; stack.push(q);
      }
    }
    // the padding the map's islands are bled with touches the box's edge: a sprig never does
    if (n > bestN) { best = id; bestN = n; }
  }
  return (x, y) => x >= x0 && y >= y0 && x < x1 && y < y1 && label[(y - y0) * bw + x - x0] === best;
}

function build(src) {
  const W = CELL * CELLS.length, H = CELL * 2, sheet = new Uint8Array(W * H * 4), table = [], sources = {}, maps = {};
  CELLS.forEach(({ row, model, box, turn }, k) => {
    const file = (role) => path.join(src, model, `${model}_twig_${role}_2k.jpg`);
    maps[model] ??= { col: decodeRgba(file('diff')), op: decodeRgba(file('alpha')) };
    sources[model] = { color: sha(readFileSync(file('diff'))), opacity: sha(readFileSync(file('alpha'))) };
    const { col, op } = maps[model], w = col.width, h = col.height, [bx0, by0, bx1, by1] = box.map((v, i) => Math.round(v * (i % 2 ? h : w)));
    const c = Math.cos(turn * Math.PI / 180), s = Math.sin(turn * Math.PI / 180), mx = (bx0 + bx1) / 2, my = (by0 + by1) / 2;
    const mine = sprigMask(op.rgba, w, bx0, by0, bx1, by1);
    // the sprig's own extent once turned, and its mean colour
    let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9, mr = 0, mg = 0, mb = 0, n = 0;
    for (let y = by0; y < by1; y++) for (let x = bx0; x < bx1; x++) {
      const q = (y * w + x) * 4;
      if (op.rgba[q] < 120 || !mine(x, y)) continue;
      const u = (x - mx) * c - (y - my) * s, v = (x - mx) * s + (y - my) * c;
      x0 = Math.min(x0, u); x1 = Math.max(x1, u); y0 = Math.min(y0, v); y1 = Math.max(y1, v);
      if (op.rgba[q] > 230) { mr += col.rgba[q]; mg += col.rgba[q + 1]; mb += col.rgba[q + 2]; n++; }
    }
    mr /= n; mg /= n; mb /= n;
    // where its stem is cut: the mean of its lowest texels
    let fx = 0, fn = 0;
    for (let y = by0; y < by1; y++) for (let x = bx0; x < bx1; x++) if (op.rgba[(y * w + x) * 4] > 160 && mine(x, y)) {
      const v = (x - mx) * s + (y - my) * c;
      if (v > y1 - (y1 - y0) * 0.02) { fx += (x - mx) * c - (y - my) * s; fn++; }
    }
    fx /= fn;
    const scale = Math.max((x1 - x0) / (CELL - PAD * 2), (y1 - y0) / (CELL - PAD * 2)), sub = Math.max(1, Math.ceil(scale));
    const left = (x0 + x1) / 2 - scale * CELL / 2, top = y1 + PAD * scale - CELL * scale;
    const alpha = new Float32Array(CELL * CELL);
    for (let v = 0; v < CELL; v++) for (let u = 0; u < CELL; u++) {
      let a = 0, R = 0, G = 0, B = 0;
      for (let j = 0; j < sub; j++) for (let i = 0; i < sub; i++) {
        const p = left + (u + (i + 0.5) / sub) * scale, q = top + (v + (j + 0.5) / sub) * scale;
        const x = Math.round(mx + p * c + q * s), y = Math.round(my - p * s + q * c);
        if (!mine(x, y)) continue;
        const o = (y * w + x) * 4, al = op.rgba[o] / 255;
        a += al; R += col.rgba[o] * al; G += col.rgba[o + 1] * al; B += col.rgba[o + 2] * al;
      }
      if (a <= 0) continue;
      const o = (v * W + k * CELL + u) * 4, norm = (ch, m) => Math.max(0, Math.min(255, Math.round(255 * MEAN * Math.max(0.12, 1 + (ch / a / m - 1) * 0.9))));
      const nr = norm(R, mr), ng = norm(G, mg), nb = norm(B, mb), grey = 0.3 * nr + 0.6 * ng + 0.1 * nb;
      // the maps' colour is noisy a texel at a time: two thirds of it is let go, the brown needles stay warm
      sheet[o] = Math.round(grey + (nr - grey) * 0.35); sheet[o + 1] = Math.round(grey + (ng - grey) * 0.35); sheet[o + 2] = Math.round(grey + (nb - grey) * 0.3);
      // a needle is about a texel wide here: its edge is firmed so that it lives through the tile's alpha test
      alpha[v * CELL + u] = smooth(0.12, 0.62, a / (sub * sub));
      sheet[o + 3] = Math.round(255 * alpha[v * CELL + u]);
    }
    for (let v = 0; v < CELL; v++) for (let u = 0; u < CELL; u++) {
      let sum = 0, m = 0;
      for (let j = -7; j <= 7; j++) for (let i = -7; i <= 7; i++) {
        const x = u + i, y = v + j; m++;
        if (x >= 0 && y >= 0 && x < CELL && y < CELL) sum += alpha[y * CELL + x];
      }
      const thick = sum / m, broken = 0.6 * noise(u / 17 + k * 31, v / 17) + 0.4 * noise(u / 6 + k * 13, v / 6);
      const o = ((v + CELL) * W + k * CELL + u) * 4, load = smooth(0.50, 0.70, thick * 0.55 + broken * 0.75 - 0.10);
      const tone = Math.round(255 * (0.80 + 0.2 * broken));
      sheet[o] = sheet[o + 1] = sheet[o + 2] = tone;
      sheet[o + 3] = Math.round(255 * load * (0.45 + 0.55 * alpha[v * CELL + u]) * Math.min(1, thick * 2.2));
    }
    table.push({ row, foot: +((fx - left) / scale / CELL).toFixed(3), height: +((y1 - y0) / scale / CELL).toFixed(3) });
  });
  for (let i = 0; i < W * CELL * 4; i += 4) if (!sheet[i + 3]) sheet[i] = sheet[i + 1] = sheet[i + 2] = Math.round(255 * MEAN);
  return { sheet, W, H, table, sources };
}

const arg = (name) => process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);
if (process.argv.includes('--check')) {
  const ledger = JSON.parse(readFileSync(path.join(ROOT, LEDGER), 'utf8')), got = sha(readFileSync(path.join(ROOT, OUT)));
  if (got !== ledger.sha256) { console.error(`foliage needle sheet: ${OUT} is not the ledger's`); process.exit(1); }
  console.log(`foliage needle sheet: ${OUT} matches its ledger`);
} else {
  const src = arg('src');
  if (!src) { console.error('usage: node tools/foliage-needle-sheet.mjs --src=<the models\' 2K twig maps> | --check'); process.exit(2); }
  const { sheet, W, H, table, sources } = build(src);
  const encode = ['-q', '82', '-alpha_q', '85', '-exact', '-sharp_yuv', '-m', '6'], webp = encodeWebp(sheet, W, H, encode);
  writeFileSync(path.join(ROOT, OUT), webp);
  writeFileSync(path.join(ROOT, LEDGER), `${JSON.stringify({ file: OUT, bytes: webp.length, sha256: sha(webp), width: W, height: H, encode, encoder: webpVersion(), sources, sprigs: table }, null, 1)}\n`);
  console.log(OUT, webp.length, 'bytes', JSON.stringify(table));
}
