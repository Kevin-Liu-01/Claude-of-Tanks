#!/usr/bin/env node
// tools/foliage-leaf-sheet.mjs — the photographed leaves the spray atlases are painted with (look-288).
//
// Kevin 2026-12-25 ("realistic world of tanks / war thunder experience"; scanned CC0 assets from ambientCG and Poly Haven
// approved): the grown trees' sprays kept their twigs and lost their painted leaf outlines. This tool cuts the single leaves
// out of ambientCG's scanned leaf sets (CC0, docs/ATTRIBUTION.md), turns each so its stalk is at the cell's left edge and
// its tip at the right, divides its own mean colour out (the sprays tint it to each species' leaf colour, so one leaf
// serves every map's palette) and packs them in one sheet: a row per leaf shape, eight 128 px cells a row
// (src/world/photoLeaves.ts reads the same layout).
//
//   node tools/foliage-leaf-sheet.mjs --src=<dir of unzipped 2K-JPG sets>    rebuild the sheet and its ledger
//   node tools/foliage-leaf-sheet.mjs --check                                the sheet matches the ledger's digest
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { decodeRgba, encodeWebp, webpVersion } from './webp-codec.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = 'public/textures/foliage/leaves.webp', LEDGER = 'src/world/photoLeaves.ledger.json';
const CELL = 128, COLS = 8;
/** A row: its ambientCG set, the way its leaves' tips point in the photo, the cells each takes, the leaves left out
 * (by their order down the page), and how much of its own contrast a leaf keeps. */
const ROWS = Object.freeze([
  { row: 'lobed', set: 'LeafSet016', tip: 'up', span: 1, skip: [1], contrast: 1.35 },
  { row: 'deltoid', set: 'LeafSet023', tip: 'right', span: 1, skip: [], contrast: 1.2 },
  { row: 'lance', set: 'LeafSet013', tip: 'up', span: 1, skip: [2, 4], contrast: 0.8 },
  { row: 'leathery', set: 'LeafSet022', tip: 'up', span: 1, skip: [0, 4], contrast: 0.9 },
  { row: 'oval', set: 'LeafSet024', tip: 'up', span: 1, skip: [], contrast: 1.3 },
  { row: 'serrate', set: 'LeafSet014', tip: 'up', span: 1, skip: [], contrast: 1.35 },
  { row: 'sprig', set: 'LeafSet002', tip: 'up', span: 1, skip: [5], contrast: 1.0 },
  { row: 'frond', set: 'LeafSet019', tip: 'left', span: 2, skip: [], contrast: 1.0 },
]);
const MEAN = 0.72; // a leaf's mean lands here (sRGB), leaving room for its light veins
const sha = (b) => createHash('sha256').update(b).digest('hex');

/** The separate leaves of an opacity map: [{ x0, y0, x1, y1, area, id }], and the label image. */
function components(op, w, h, min) {
  const lab = new Int32Array(w * h), out = [], stack = [];
  for (let s = 0; s < w * h; s++) {
    if (lab[s] || op[s * 4] < 100) continue;
    const id = out.length + 1, c = { x0: w, y0: h, x1: 0, y1: 0, area: 0, id };
    lab[s] = id; stack.push(s);
    while (stack.length) {
      const k = stack.pop(), x = k % w, y = (k / w) | 0;
      c.area++; c.x0 = Math.min(c.x0, x); c.x1 = Math.max(c.x1, x); c.y0 = Math.min(c.y0, y); c.y1 = Math.max(c.y1, y);
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const nx = x + dx, ny = y + dy, n = ny * w + nx;
        if (nx < 0 || ny < 0 || nx >= w || ny >= h || lab[n] || op[n * 4] < 100) continue;
        lab[n] = id; stack.push(n);
      }
    }
    out.push(c);
  }
  return { lab, leaves: out.filter((c) => c.area >= min).sort((a, b) => a.y0 + a.y1 - b.y0 - b.y1 || a.x0 - b.x0) };
}

function build(src) {
  const W = CELL * COLS, H = CELL * ROWS.length, sheet = new Uint8Array(W * H * 4), table = {}, sources = {};
  ROWS.forEach(({ row, set, tip, span, skip, contrast }, r) => {
    const file = (role) => path.join(src, set, `${set}_2K-JPG_${role}.jpg`);
    const col = decodeRgba(file('Color')), op = decodeRgba(file('Opacity')), w = col.width, h = col.height;
    sources[set] = { color: sha(readFileSync(file('Color'))), opacity: sha(readFileSync(file('Opacity'))) };
    const { lab, leaves } = components(op.rgba, w, h, 4000);
    const kept = leaves.filter((_, i) => !skip.includes(i)).slice(0, Math.floor(COLS / span));
    table[row] = [];
    kept.forEach((leaf, k) => {
      const along = tip === 'up' ? leaf.y1 - leaf.y0 + 1 : leaf.x1 - leaf.x0 + 1, across = tip === 'up' ? leaf.x1 - leaf.x0 + 1 : leaf.y1 - leaf.y0 + 1;
      const cw = CELL * span, scale = Math.max(along / (cw - 6), across / (CELL - 6)); // photo pixels a sheet pixel
      let mr = 0, mg = 0, mb = 0, n = 0;
      for (let y = leaf.y0; y <= leaf.y1; y++) for (let x = leaf.x0; x <= leaf.x1; x++) if (lab[y * w + x] === leaf.id && op.rgba[(y * w + x) * 4] > 230) {
        const i = (y * w + x) * 4; mr += col.rgba[i]; mg += col.rgba[i + 1]; mb += col.rgba[i + 2]; n++;
      }
      mr /= n; mg /= n; mb /= n;
      const cx = (leaf.x0 + leaf.x1) / 2, cy = (leaf.y0 + leaf.y1) / 2, sub = Math.max(1, Math.ceil(scale));
      for (let v = 0; v < CELL; v++) for (let u = 0; u < cw; u++) {
        let a = 0, R = 0, G = 0, B = 0;
        for (let j = 0; j < sub; j++) for (let i = 0; i < sub; i++) {
          const s = (u + (i + 0.5) / sub - 3) * scale, t = (v + (j + 0.5) / sub - CELL / 2) * scale; // along the leaf, across it
          const x = Math.round(tip === 'up' ? cx + t : tip === 'right' ? leaf.x0 + s : leaf.x1 - s);
          const y = Math.round(tip === 'up' ? leaf.y1 - s : cy + t);
          if (x < 0 || y < 0 || x >= w || y >= h || (lab[y * w + x] !== leaf.id)) continue;
          const q = (y * w + x) * 4, al = op.rgba[q] / 255;
          a += al; R += col.rgba[q] * al; G += col.rgba[q + 1] * al; B += col.rgba[q + 2] * al;
        }
        if (a <= 0) continue;
        const o = ((r * CELL + v) * W + k * cw + u) * 4;
        const norm = (c, m) => Math.max(0, Math.min(255, Math.round(255 * MEAN * Math.max(0.15, 1 + (c / a / m - 1) * contrast))));
        // blue is the noisiest channel of a green leaf and carries no veins: it follows the green
        sheet[o] = norm(R, mr); sheet[o + 1] = norm(G, mg); sheet[o + 2] = Math.round((norm(B, mb) + norm(G, mg) * 2) / 3);
        sheet[o + 3] = Math.round(255 * a / (sub * sub));
      }
      // its length and breadth in the cell, in sheet pixels
      table[row].push([Math.round(along / scale), Math.round(across / scale)]);
    });
  });
  // the clear texels take the mean leaf tone, so a filtered edge never darkens
  for (let i = 0; i < sheet.length; i += 4) if (!sheet[i + 3]) sheet[i] = sheet[i + 1] = sheet[i + 2] = Math.round(255 * MEAN);
  return { sheet, W, H, table, sources };
}

const arg = (name) => process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);
if (process.argv.includes('--check')) {
  const ledger = JSON.parse(readFileSync(path.join(ROOT, LEDGER), 'utf8')), got = sha(readFileSync(path.join(ROOT, OUT)));
  if (got !== ledger.sha256) { console.error(`foliage leaf sheet: ${OUT} is not the ledger's`); process.exit(1); }
  console.log(`foliage leaf sheet: ${OUT} matches its ledger`);
} else {
  const src = arg('src');
  if (!src) { console.error('usage: node tools/foliage-leaf-sheet.mjs --src=<unzipped ambientCG 2K-JPG sets> | --check'); process.exit(2); }
  const { sheet, W, H, table, sources } = build(src);
  const encode = ['-q', '86', '-alpha_q', '90', '-exact', '-sharp_yuv', '-m', '6'], webp = encodeWebp(sheet, W, H, encode);
  mkdirSync(path.dirname(path.join(ROOT, OUT)), { recursive: true });
  writeFileSync(path.join(ROOT, OUT), webp);
  writeFileSync(path.join(ROOT, LEDGER), `${JSON.stringify({ file: OUT, bytes: webp.length, sha256: sha(webp), width: W, height: H, encode, encoder: webpVersion(), sources, leaves: table }, null, 1)}\n`);
  console.log(OUT, webp.length, 'bytes', Object.entries(table).map(([k, v]) => `${k}:${v.length}`).join(' '));
}
