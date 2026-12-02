#!/usr/bin/env node
// The Claude of Tanks mark set (owner, 2026-10-24: "make new logos for everything and all devices and all marks"; 2026-11-18:
// the tank is the only mark; the bust and the crests are retired): every master and raster of the tank mark, derived
// from its one source, src/ui/brandMark.ts (and the motion from src/ui/brandMarkMotion.ts). Copyright © 2026 Kevin B. Liu.
//   node tools/brand-marks.mjs          write public/brand/* (SVG masters, PNG and ICO rasters, manifest.json)
//   node tools/brand-marks.mjs --svg    the SVG masters only (no browser)
// The wordmark comes from tools/brand/wordmark.py's outputs (src/ui/brandWordmark.ts). The name is one line everywhere
// (owner, 2026-10-26: "for all words of 'claude of tanks', it sshould be horizontaol, not the words stacked"): a tall
// space puts the mark over the one-line wordmark, a narrow one scales the lockup down.
// Rasters draw each master onto a canvas in one headless browser (3 GB heap), so only pure-path SVGs are size-faithful;
// the marks are pure paths by design. Run node tools/sync-brand-marks.mjs after this for the boot card.
import { launchGuardedBrowser } from './browser-launch.mjs';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  BRAND_BOOT_STACK, BRAND_TANK_VIEWBOX, brandTankBody, brandWordmarkStack,
} from '../src/ui/brandMark.ts';
import { BRAND_MOTION_CSS, brandMarkMotionSVG } from '../src/ui/brandMarkMotion.ts';
import { WORDMARK_OF, WORDMARK_VIEWBOX, WORDMARK_WORDS } from '../src/ui/brandWordmark.ts';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(ROOT, 'public/brand');
const NOTICE = 'Copyright (c) 2026 Kevin B. Liu. The commander is the Claude Code mascot (Anthropic), verbatim: docs/ATTRIBUTION.md.';
const PAPER = '#f6f3ec', TUNGSTEN = '#f0a030', GRAPHITE = '#11151a', GROUND = '#0b0e11', TUNGSTEN_600 = '#c97f1c';

const [tx, ty, tw, th] = BRAND_TANK_VIEWBOX.split(' ').map(Number);
const [wx, wy, ww, wh] = WORDMARK_VIEWBOX.split(' ').map(Number);

const svg = (viewBox, body, label = 'Claude of Tanks') => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${viewBox}" role="img" `
  + `aria-label="${label}"><!-- The Claude of Tanks mark (tools/brand-marks.mjs from src/ui/brandMark.ts). ${NOTICE} -->${body}</svg>\n`;
const place = (body, [vx, vy, vw, vh], x, y, w) => {
  const k = w / vw;
  return `<g transform="translate(${(x - vx * k).toFixed(2)} ${(y - vy * k).toFixed(2)}) scale(${k.toFixed(5)})">${body}</g>`;
};
const tank = (ink, accent, keyline = false, id = 'mk') => brandTankBody({ ink, accent, keyline, id });
const TANK = [tx, ty, tw, th];
const words = (ink, accent) => `<path fill="${ink}" d="${WORDMARK_WORDS}"/><path fill="${accent}" d="${WORDMARK_OF}"/>`;

/** The horizontal lockup: the tank 3.8 cap heights tall, a gap of one cap, the wordmark centred on the tank. */
function lockup(ink, accent) {
  const height = wh * 3.8, width = height * tw / th, gap = wh;
  const top = wy + wh / 2 - height / 2;
  const x0 = wx - width - gap;
  return svg(`${x0.toFixed(0)} ${top.toFixed(0)} ${(ww + width + gap).toFixed(0)} ${height.toFixed(0)}`,
    place(tank(ink, accent), TANK, x0, top, width) + words(ink, accent));
}
/** The tall lockup, for a square or tall space: the tank over the one-line wordmark, 42 % of its width, half a cap
 *  between them. `body` replaces the still tank (the title card's living one) in the same box. */
const TALL = (() => {
  const width = ww * 0.42, height = width * th / tw, gap = wh * 0.55;
  return { x: wx + (ww - width) / 2, top: wy - height - gap, width, height };
})();
function lockupTall(ink, accent, body = null) {
  return svg(`${wx} ${TALL.top.toFixed(0)} ${ww} ${(wy + wh - TALL.top).toFixed(0)}`,
    (body ?? place(tank(ink, accent), TANK, TALL.x, TALL.top, TALL.width)) + words(ink, accent));
}
/** The boot card's lockup, the one place the words stack (owner, 2026-10-26): the tank on the left and CLAUDE, OF, TANKS to
 *  its right, left-aligned, the stack as tall as the tank's drawing (the helmet's top to the track's foot) and level with
 *  it. The boot card draws the same with the living mark (tools/sync-brand-marks.mjs). */
function lockupBoot(ink, accent) {
  const stack = brandWordmarkStack(ink, accent);
  const [, , sw, sh] = /viewBox="([^"]+)"/.exec(stack)[1].split(' ').map(Number);
  const width = BRAND_BOOT_STACK.height * sw / sh, x = tx + tw + BRAND_BOOT_STACK.gap;
  return svg(`${tx} ${ty} ${(tw + BRAND_BOOT_STACK.gap + width).toFixed(1)} ${th}`, tank(ink, accent)
    + place(stack.replace(/^<svg[^>]*>/, '').replace(/<\/svg>$/, ''), [0, 0, sw, sh], x, BRAND_BOOT_STACK.top, width));
}
/** Brushed metal (the Garage display atlas's metal crest and sign): the ink a steel ramp, the commander tungsten. */
const RAMP = '<defs><linearGradient id="cot-metal" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f4f6f8"/>'
  + '<stop offset=".48" stop-color="#b9c0c8"/><stop offset=".52" stop-color="#9aa3ad"/><stop offset="1" stop-color="#dfe3e8"/></linearGradient></defs>';
const metal = (master) => master.replace(/(<!--[^>]*-->)/, `$1${RAMP}`);
const lockupMetal = () => metal(lockup('url(#cot-metal)', TUNGSTEN_600));
/** A square tile: `ground` behind, the full mark `share` of the side wide, centred on its box. A `crew` above 1 draws the
 *  commander and the helmet that much larger about the cupola's top, as the tab's pixel masters do, where the mark is
 *  too small for the commander's eyes. */
function markTile(size, ground, share, radius = 0, crew = 1) {
  const top = 68.2 - (68.2 - ty) * crew, box = [tx, Math.min(ty, top), tw, ty + th - Math.min(ty, top)];
  const w = size * share, h = w * box[3] / box[2];
  const body = tank(PAPER, TUNGSTEN).replace('<g class="mk-crew">',
    crew === 1 ? '<g class="mk-crew">' : `<g class="mk-crew" transform="translate(106 68.2) scale(${crew}) translate(-106 -68.2)">`);
  const back = `<rect width="${size}" height="${size}"${radius ? ` rx="${radius}"` : ''} fill="${ground}"/>`;
  return svg(`0 0 ${size} ${size}`, back + place(body, box, (size - w) / 2, (size - h) / 2, w));
}

/** The tab's pixel masters (owner, 2026-10-26: "make the favicon the proper claude on tank"): the full mark hand-hinted
 *  on a 16 and a 32 cell grid. The crew is drawn about 1.6 times the tank's scale so the commander keeps its own orange
 *  block (its eyes from 32), the gun keeps its rise, and the running gear is one band at 16 (its wheels from 32). Cells:
 *  p paper, t tungsten, a and h paper at 50 and 70 % over graphite (the thin antenna, the track's round ends). */
const FAVICON_16 = [
  '................',
  '................',
  '..t.............',
  '.tt..pppp.......',
  '..t.pppppp......',
  '..a..tttt.......',
  '..a.tttttt...pp.',
  '...pppppppppp...',
  '...pppppppp.....',
  '.pppppppppp.....',
  '.ppppppppppppp..',
  '................',
  '..hppppppppph...',
  '..hppppppppph...',
  '................',
  '................',
];
const FAVICON_32 = [
  '................................',
  '................................',
  '................................',
  '................................',
  '....tt..........................',
  '..tttt..........................',
  '..tttt.....pppppp...............',
  '....tt....p.a..a.p..............',
  '.....a....pppppppp..............',
  '.....a...pppppppppp.............',
  '.....a....t.tttt.t..............',
  '......a...t.tttt.t..............',
  '......a.tttttttttttt.......ppp..',
  '......a.tttttttttttt....pppppp..',
  '.......pppppppppppppppppppp.....',
  '......pppppppppppppppppp........',
  '......ppppppppppppppp...........',
  '.......pppppppppppppp...........',
  '...ppppppppppppppppppp..........',
  '..ppppppppppppppppppppppp.......',
  '..ppppppppppppppppppppppppp.....',
  '..ppppppppppppppppppppppppppp...',
  '................................',
  '................................',
  '..appppppppppppppppppppppppa....',
  '..pp..pp..pp..pp..pp..pp..pp....',
  '..pp..pp..pp..pp..pp..pp..pp....',
  '..appppppppppppppppppppppppa....',
  '................................',
  '................................',
  '................................',
  '................................',
];
const over = (share) => `#${[[0x11, 0xf6], [0x15, 0xf3], [0x1a, 0xec]].map(([g, p]) => Math.round(g + (p - g) * share).toString(16).padStart(2, '0')).join('')}`;
const CELL_INK = { p: PAPER, t: TUNGSTEN, a: over(0.5), h: over(0.7) };
/** A pixel master on its graphite tile: one path per ink, a rectangle per run of cells, every edge on the grid. */
function pixelTile(cells, radius) {
  const n = cells.length;
  const runs = {};
  cells.forEach((row, y) => {
    if (row.length !== n || [...row].some((cell) => cell !== '.' && !CELL_INK[cell])) throw new Error(`pixel master row ${y}: ${row}`);
    for (const { 0: run, index } of row.matchAll(/([^.])\1*/g)) (runs[run[0]] ??= []).push(`M${index} ${y}h${run.length}v1h-${run.length}Z`);
  });
  return svg(`0 0 ${n} ${n}`, `<rect width="${n}" height="${n}" rx="${radius}" fill="${GRAPHITE}"/>`
    + Object.entries(runs).map(([cell, d]) => `<path fill="${CELL_INK[cell]}" d="${d.join('')}"/>`).join(''));
}

const masters = {
  'mark.svg': svg(BRAND_TANK_VIEWBOX, tank(PAPER, TUNGSTEN)),
  'mark-paper.svg': svg(BRAND_TANK_VIEWBOX, tank(GRAPHITE, TUNGSTEN_600)),
  'mark-mono.svg': svg(BRAND_TANK_VIEWBOX, tank(PAPER, PAPER, true)),
  'mark-mono-ink.svg': svg(BRAND_TANK_VIEWBOX, tank(GRAPHITE, GRAPHITE, true)),
  'mark-metal.svg': metal(svg(BRAND_TANK_VIEWBOX, tank('url(#cot-metal)', TUNGSTEN_600))),
  'mark-motion.svg': svg(BRAND_TANK_VIEWBOX, `<style>${BRAND_MOTION_CSS.replace(/\.cot-mark--motion/g, ':root')}</style>`
    + brandMarkMotionSVG(106, PAPER, TUNGSTEN).replace(/^<svg[^>]*>/, '').replace(/<\/svg>$/, '')),
  // the hover roll's drawing (src/ui/brandMarkRoll.ts inlines its body into a still mark): the host's ink and accent, the
  // loop's rules scoped to .cot-mark--motion. A file, not a module, so the roll adds no script to any page's graph.
  'mark-motion-inline.svg': svg(BRAND_TANK_VIEWBOX, `<style>${BRAND_MOTION_CSS.trim()}</style>`
    + brandMarkMotionSVG(106).replace(/^<svg[^>]*>/, '').replace(/<\/svg>$/, '')),
  // a browser tab: the 32 cell master on a graphite tile, so it reads on light and dark tab strips alike (a 2x tab draws
  // it cell for cell; the 16 px rasters take the 16 cell master)
  'favicon.svg': pixelTile(FAVICON_32, 6),
  'favicon-16.svg': pixelTile(FAVICON_16, 3),
  // the tab's tile at 48 and 192 px: the vector mark, its crew drawn half again as large as the pixel masters draw it
  'favicon-mark.svg': markTile(64, GRAPHITE, 0.875, 12, 1.5),
  // the app icon: full bleed (the system rounds it); the maskable keeps the mark inside the 80 % safe circle
  'app-icon.svg': markTile(1024, GRAPHITE, 0.78),
  'maskable.svg': markTile(1024, GRAPHITE, 0.66),
  'social-avatar.svg': markTile(400, GROUND, 0.78),
  'lockup.svg': lockup(PAPER, TUNGSTEN),
  'lockup-paper.svg': lockup(GRAPHITE, TUNGSTEN_600),
  'lockup-mono.svg': lockup(PAPER, PAPER).replace(tank(PAPER, PAPER), tank(PAPER, PAPER, true, 'lm')),
  'lockup-tall.svg': lockupTall(PAPER, TUNGSTEN),
  'lockup-tall-paper.svg': lockupTall(GRAPHITE, TUNGSTEN_600),
  'lockup-boot.svg': lockupBoot(PAPER, TUNGSTEN),
  // the Garage display atlas's sign sources (tools/generate-garage-display-atlas.mjs), the lockup itself since 10-26
  'logo-full.svg': lockup(PAPER, TUNGSTEN),
  'logo-full-metal.svg': lockupMetal(),
};
// the title card: the living tank over the one-line wordmark (the brand motion's loop, tools/brand-motion-export.mjs)
{
  const motion = brandMarkMotionSVG(106, PAPER, TUNGSTEN).replace(/^<svg[^>]*>/, '').replace(/<\/svg>$/, '');
  masters['title-card.svg'] = lockupTall(PAPER, TUNGSTEN, `<g class="cot-mark--motion">${place(motion, TANK, TALL.x, TALL.top, TALL.width)}</g>`);
}
// ---- rasters: [file, master, width, height]
const IOS = [20, 29, 40, 58, 60, 76, 80, 87, 120, 152, 167, 180, 1024];
const MACOS = [16, 32, 64, 128, 256, 512, 1024];
const rasters = [
  ['favicon-16.png', 'favicon-16.svg', 16], ['favicon-32.png', 'favicon.svg', 32], ['favicon-48.png', 'favicon-mark.svg', 48],
  ['favicon-192.png', 'favicon-mark.svg', 192],
  ['apple-touch-icon.png', 'app-icon.svg', 180], ['../apple-touch-icon.png', 'app-icon.svg', 180],
  ['icon-192.png', 'app-icon.svg', 192], ['icon-512.png', 'app-icon.svg', 512],
  ['maskable-192.png', 'maskable.svg', 192], ['maskable-512.png', 'maskable.svg', 512],
  ['mstile-150.png', 'maskable.svg', 150], ['mstile-310.png', 'maskable.svg', 310],
  ...IOS.map((size) => [`app-icons/ios/icon-${size}.png`, 'app-icon.svg', size]),
  ...MACOS.map((size) => [`app-icons/macos/icon-${size}.png`, 'app-icon.svg', size]),
  ['social-avatar-400.png', 'social-avatar.svg', 400],
  ['mark-1024.png', 'mark.svg', 1024], ['mark-paper-1024.png', 'mark-paper.svg', 1024],
  ['lockup-2400.png', 'lockup.svg', 2400], ['lockup-paper-2400.png', 'lockup-paper.svg', 2400],
];
// the OG brand card (1200x630): the tall lockup on graphite, a tungsten glow from the foot; and the lockup alone on a
// clear card (og-logo-transparent.png, which the featured encodes lay over their stills)
const [, , lw, lh] = /viewBox="([^"]+)"/.exec(masters['lockup-tall.svg'])[1].split(' ').map(Number);
const cardW = 820, cardH = Math.round(cardW * lh / lw);
const lockupImage = `<image href="data:image/svg+xml;base64,${Buffer.from(masters['lockup-tall.svg']).toString('base64')}" `
  + `x="${(1200 - cardW) / 2}" y="${Math.round((630 - cardH) / 2)}" width="${cardW}" height="${cardH}"/>`;
const card = svg('0 0 1200 630', '<defs><radialGradient id="g" cx="50%" cy="100%" r="70%"><stop offset="0" stop-color="#f0a030" stop-opacity=".18"/>'
  + `<stop offset="1" stop-color="#f0a030" stop-opacity="0"/></radialGradient></defs><rect width="1200" height="630" fill="${GROUND}"/>`
  + '<rect width="1200" height="630" fill="url(#g)"/>' + lockupImage);
const clear = svg('0 0 1200 630', lockupImage);
// (arch-35) each raster records the digest of the SVG it was drawn from, so the check holds a raster to its master
// without a browser: a master whose bytes moved reads its rasters stale
const sourceDigest = (text) => createHash('sha256').update(text).digest('hex').slice(0, 16);
const sources = { ...masters, 'og-logo.svg': card, 'og-logo-clear.svg': clear };

// ---- favicon.ico (16, 32, 48) and the Windows tile's ico: ICONDIR, one ICONDIRENTRY per image, then the PNG payloads
const ico = (files, pngOf) => {
  const images = files.map(pngOf);
  const header = Buffer.alloc(6 + 16 * images.length);
  header.writeUInt16LE(0, 0); header.writeUInt16LE(1, 2); header.writeUInt16LE(images.length, 4);
  let offset = header.length;
  files.forEach((file, index) => {
    const size = Number(/-(\d+)\.png$/.exec(file)[1]);
    const entry = 6 + 16 * index;
    header.writeUInt8(size % 256, entry); header.writeUInt8(size % 256, entry + 1);
    header.writeUInt16LE(1, entry + 4); header.writeUInt16LE(32, entry + 6);
    header.writeUInt32LE(images[index].length, entry + 8); header.writeUInt32LE(offset, entry + 12);
    offset += images[index].length;
  });
  return Buffer.concat([header, ...images]);
};
const ICO_FILES = ['favicon-16.png', 'favicon-32.png', 'favicon-48.png'];
const browserconfig = `<?xml version="1.0" encoding="utf-8"?>\n<!-- ${NOTICE} -->\n<browserconfig><msapplication><tile>`
  + '<square150x150logo src="/brand/mstile-150.png"/><square310x310logo src="/brand/mstile-310.png"/>'
  + `<TileColor>${GRAPHITE}</TileColor></tile></msapplication></browserconfig>\n`;

// ---- the set's manifest: every file, its size, what it is for, and each raster's source digest
const purpose = {
  'mark.svg': 'the mark on dark', 'mark-paper.svg': 'the mark on paper', 'mark-mono.svg': 'one colour, paper', 'mark-mono-ink.svg': 'one colour, ink',
  'mark-metal.svg': 'the mark in brushed metal (Garage signs)',
  'mark-motion.svg': 'the living mark (CSS loop)', 'favicon.svg': 'browser tab (32 cell master)', 'favicon-16.svg': 'browser tab at 16 px (16 cell master)',
  'favicon-mark.svg': 'the mark on the tab tile (48 and 192 px)',
  'app-icon.svg': 'app icon master (full bleed)', 'maskable.svg': 'maskable and tile master (80 % safe zone)',
  'social-avatar.svg': 'X / GitHub avatar', 'lockup.svg': 'horizontal lockup on dark', 'lockup-paper.svg': 'horizontal lockup on paper',
  'lockup-mono.svg': 'horizontal lockup, one colour', 'lockup-tall.svg': 'the mark over the one-line wordmark, on dark',
  'lockup-tall-paper.svg': 'the mark over the one-line wordmark, on paper', 'logo-full.svg': 'Garage sign source (the horizontal lockup)', 'lockup-boot.svg': 'the boot card: the tank beside the stacked words',
  'logo-full-metal.svg': 'Garage sign source in brushed metal', 'title-card.svg': 'the living mark over the one-line wordmark (brand motion)',
  'og-logo.svg': 'OG brand card',
};
const items = [...Object.keys(masters), 'og-logo.svg'].map((file) => ({ file, use: purpose[file] ?? '' }))
  .concat(rasters.map(([file, master, width, height]) => ({ file: file.replace(/^\.\.\//, '../'), from: master, size: `${width}x${height ?? width}`,
    fromSha256: sourceDigest(sources[master]) })))
  .concat([{ file: 'og-logo.png', from: 'og-logo.svg', size: '1200x630', fromSha256: sourceDigest(card) },
    { file: 'og-logo-transparent.png', from: 'lockup-tall.svg', size: '1200x630', fromSha256: sourceDigest(clear) },
    { file: 'favicon.ico', sizes: '16,32,48' },
    { file: '../favicon.ico', sizes: '16,32,48' }, { file: '../browserconfig.xml', use: 'Windows tile' }]);
const manifest = `${JSON.stringify({
  libraryId: 'claude-of-tanks-brand-245', author: 'Kevin B. Liu', copyright: 'Copyright © 2026 Kevin B. Liu',
  license: 'LicenseRef-Claude-of-Tanks-Proprietary-Content-1.0',
  thirdParty: 'The commander figure is the Claude Code mascot glyph (Anthropic), verbatim; see docs/ATTRIBUTION.md.',
  generatedBy: 'node tools/brand-marks.mjs (src/ui/brandMark.ts, src/ui/brandMarkMotion.ts)', count: items.length, items,
}, null, 1)}\n`;

// (arch-26, arch-35) --check: nothing written, no browser (tools/generated-freshness.selftest.mjs). The SVG masters and
// the OG card against public/brand; the manifest, whose rasters record the digest of the SVG each was drawn from (a master
// that moved reads its rasters stale); every raster present; both favicon.ico rebuilt from the committed PNGs; the tile's
// browserconfig.xml.
if (process.argv.includes('--check')) {
  const read = (path) => { try { return readFileSync(path); } catch { return null; } };
  const stale = [
    ...Object.entries({ ...masters, 'og-logo.svg': card }).filter(([name, text]) => read(join(OUT, name))?.toString('utf8') !== text).map(([name]) => name),
    ...(read(join(OUT, 'manifest.json'))?.toString('utf8') === manifest ? [] : ['manifest.json (a raster\'s master moved, or the set changed)']),
    ...[...rasters.map(([file]) => file), 'og-logo.png', 'og-logo-transparent.png'].filter((file) => !read(join(OUT, file))).map((file) => `${file} (absent)`),
  ];
  const pngs = ICO_FILES.map((file) => read(join(OUT, file)));
  if (pngs.every(Boolean)) {
    const expected = ico(ICO_FILES, (file) => pngs[ICO_FILES.indexOf(file)]);
    for (const path of [join(ROOT, 'public/favicon.ico'), join(OUT, 'favicon.ico')]) if (!read(path)?.equals(expected)) stale.push(`${path.slice(ROOT.length + 1)} (not its PNGs)`);
  }
  if (read(join(ROOT, 'public/browserconfig.xml'))?.toString('utf8') !== browserconfig) stale.push('public/browserconfig.xml');
  if (stale.length) {
    console.error(`brand-marks: ${stale.length} stale: ${stale.join(', ')}; run node tools/brand-marks.mjs (the rasters in a render hold)`);
    process.exit(1);
  }
  console.log('brand-marks:', Object.keys(masters).length, 'SVG masters,', rasters.length + 2, 'rasters held to their masters, the manifest and the icos current');
  process.exit(0);
}
mkdirSync(OUT, { recursive: true });
for (const [name, text] of Object.entries(masters)) writeFileSync(join(OUT, name), text);
console.log('brand-marks:', Object.keys(masters).length, 'SVG masters');
if (process.argv.includes('--svg')) process.exit(0);

const { default: puppeteer } = await import('puppeteer');
const browser = await launchGuardedBrowser(puppeteer, { headless: 'shell', args: ['--js-flags=--max-old-space-size=3072'] });
const png = new Map();
try {
  const page = await browser.newPage();
  await page.setContent('<!doctype html><body></body>');
  const draw = (uri, width, height) => page.evaluate(async (src, w, h) => {
    const img = new Image();
    img.src = src;
    await img.decode();
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h || Math.round(w * img.naturalHeight / img.naturalWidth);
    const g = canvas.getContext('2d');
    g.imageSmoothingQuality = 'high';
    g.drawImage(img, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/png').split(',')[1];
  }, uri, width, height ?? 0);
  const uriOf = (text) => `data:image/svg+xml;base64,${Buffer.from(text).toString('base64')}`;
  for (const [file, master, width, height] of rasters) {
    const bytes = Buffer.from(await draw(uriOf(masters[master]), width, height), 'base64');
    mkdirSync(dirname(join(OUT, file)), { recursive: true });
    writeFileSync(join(OUT, file), bytes);
    png.set(file, bytes);
  }
  writeFileSync(join(OUT, 'og-logo.svg'), card);
  writeFileSync(join(OUT, 'og-logo.png'), Buffer.from(await draw(uriOf(card), 1200, 630), 'base64'));
  writeFileSync(join(OUT, 'og-logo-transparent.png'), Buffer.from(await draw(uriOf(clear), 1200, 630), 'base64'));
} finally {
  await browser.close();
}
writeFileSync(join(ROOT, 'public/favicon.ico'), ico(ICO_FILES, (file) => png.get(file)));
writeFileSync(join(OUT, 'favicon.ico'), ico(ICO_FILES, (file) => png.get(file)));
writeFileSync(join(ROOT, 'public/browserconfig.xml'), browserconfig);
writeFileSync(join(OUT, 'manifest.json'), manifest);
console.log('brand-marks:', rasters.length + 1, 'rasters, 2 ico, browserconfig.xml, manifest.json');
