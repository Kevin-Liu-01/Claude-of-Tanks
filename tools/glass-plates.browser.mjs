#!/usr/bin/env node
// glass-plates.browser.mjs — the glass plates read from drawn pixels (translucent-plates-283; owner 2026-12-08: "for all
// the ui background stuff like these instead of gray backgrounds, make them like semitransparent in the backround instead
// of gray. and do it for all applicable ui areas"). Copyright © 2026 Kevin B. Liu.
//
// One live solo battle (a dev server of --root on $COT_CAPTURE_PREVIEW_PORT: run it under
// `node tools/with-capture-lock.mjs --lock-class=render`), the Turbo first-use hint shown, the bots frozen, then:
//  - contrast (--check=contrast, R2): every text run and icon on a census plate (src/ui/glassPlates.ts GLASS_PLATES) against
//    the pixels actually drawn behind it. The frame is taken twice, the second with the census plates' text and icons
//    made transparent (nothing moves: the same layout, the same backdrop), and each run's ink is measured against every
//    pixel of its own box in that second frame: body text 4.5:1, large text (24 px, or 18.66 px bold) and icons 3:1, held
//    by 90 % of the box (its 10th percentile: the plate's other marks that reach into a run's box, a dial's ticks and
//    needle or a key cap's ring, are not its backdrop; p1 and the least are recorded beside it). --explode composes fireballs behind the score plate and the hint first (the busy frame).
//  - alpha (--check=alpha, R4): each plate's drawn opacity, read over a flat black and then a flat white screen laid
//    between the battlefield and the HUD: alpha = 1 - (white - black) / 255 inside the plate, text hidden. The
//    reduced-transparency run (--rt=reduce) must draw every plate at its opaque plate's alpha (--alpha-floor=.915: the
//    .92 plate within rounding); the glass run is that floor's control (its dimmed plates draw lighter).
//  - controls: --control=clear draws the glass at alpha 0 with no backdrop (contrast must FAIL on a bright map);
//    --expect=fail inverts the exit code so a control run passes only when the gate catches it.
//
//   node tools/glass-plates.browser.mjs --root=. --out=<dir> --map=whiteout --time=day --check=contrast [--explode]
//        [--rt=reduce] [--control=clear] [--expect=fail] [--tag=lane] [--w=1920 --h=1080]
import { mkdirSync, readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { decodePng } from './hud-ammo-frame-ink.mjs';
import { waitForBootLoaded } from './game-readiness.mjs';

const REPO = resolve(fileURLToPath(new URL('..', import.meta.url)));
const arg = (n, d) => process.argv.find((v) => v.startsWith(`--${n}=`))?.slice(n.length + 3)
  ?? (process.argv.includes(`--${n}`) ? '1' : d);

/** WCAG relative luminance of an sRGB triple (0-255). */
export function luminance([r, g, b]) {
  const lin = (v) => { const c = v / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}
export const contrastOf = (a, b) => { const x = luminance(a), y = luminance(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };

/** The floor a mark holds: 4.5 for body text, 3 for large text (24 px, or 18.66 px at 700) and icons. */
export function floorOf(mark) {
  if (mark.kind === 'icon') return 3;
  return mark.size >= 24 || (mark.size >= 18.66 && mark.weight >= 700) ? 3 : 4.5;
}

/**
 * One mark's contrast, read from what is drawn: the frame with the mark against the frame without it. The ink is the
 * drawn pixel that stands out most from its own backdrop (a glyph's core: the declared colour can be a gradient, a fill
 * or a fade, and a round plate's square icon box reaches past the plate); the backdrop is every pixel the mark draws
 * on (where the two frames differ), so the scene past a plate's rounded edge or a box's empty corner is not counted.
 * Returned: that ink against those pixels, the 10th and 1st percentiles and the least.
 */
export function markContrast(mark, hidden, frame = hidden) {
  const [x0, y0, w, h] = mark.rect.map(Math.round);
  const at = [];
  let ink = null, most = 0;
  for (let y = Math.max(0, y0); y < Math.min(hidden.height, y0 + h); y++) {
    for (let x = Math.max(0, x0); x < Math.min(hidden.width, x0 + w); x++) {
      const i = (y * hidden.width + x) * 4;
      const bg = [hidden.data[i], hidden.data[i + 1], hidden.data[i + 2]];
      const fg = [frame.data[i], frame.data[i + 1], frame.data[i + 2]];
      const c = contrastOf(fg, bg);
      at.push({ bg, c });
      if (c > most) { most = c; ink = fg; }
    }
  }
  const drawn = at.filter((p) => p.c >= 1.5);
  const under = drawn.length >= 6 ? drawn : at;
  const values = ink ? under.map((p) => contrastOf(ink, p.bg)).sort((p, q) => p - q) : [];
  return { p10: values[Math.floor(values.length * 0.1)] ?? 0, p1: values[Math.floor(values.length * 0.01)] ?? 0, min: values[0] ?? 0,
    pixels: values.length, ink };
}

/**
 * A plate's drawn alpha from its pixels over black and over white (text hidden): each pixel's alpha (1 - the white
 * frame's lift over the black one), the median over its inner box, so a hexagon's cut ends and a dial's corners (no
 * plate there) do not thin it.
 */
export function drawnAlpha(rect, black, white, inset = 4) {
  const [x0, y0, w, h] = rect.map(Math.round);
  const values = [];
  for (let y = y0 + inset; y < y0 + h - inset; y++) {
    for (let x = x0 + inset; x < x0 + w - inset; x++) {
      if (x < 0 || y < 0 || x >= black.width || y >= black.height) continue;
      const i = (y * black.width + x) * 4;
      let lift = 0; for (let k = 0; k < 3; k++) lift += white.data[i + k] - black.data[i + k];
      values.push(1 - lift / 3 / 255);
    }
  }
  values.sort((a, b) => a - b);
  return values.length ? values[Math.floor(values.length / 2)] : NaN;
}

/** In the page: every visible census plate, its text runs and icons, and their inks. */
function readMarks(plates) {
  const parse = (c) => { const m = /rgba?\(([^)]+)\)/.exec(c); if (!m) return null; const p = m[1].split(/[ ,/]+/).filter(Boolean).map(Number); return [p[0], p[1], p[2], p.length > 3 ? p[3] : 1]; };
  const shown = (el) => {
    for (let e = el; e && e !== document.documentElement; e = e.parentElement) {
      const cs = getComputedStyle(e);
      if (cs.display === 'none' || cs.visibility === 'hidden' || Number(cs.opacity) < 0.05) return false;
    }
    const r = el.getBoundingClientRect();
    return r.width > 1 && r.height > 1 && r.right > 0 && r.bottom > 0 && r.left < innerWidth && r.top < innerHeight;
  };
  const out = [];
  for (const plate of plates) {
    for (const host of document.querySelectorAll(plate.scope)) {
      if (!shown(host)) continue;
      const hr = host.getBoundingClientRect();
      const marks = [];
      const walker = document.createTreeWalker(host, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        if (!node.data.trim() || !node.parentElement || !shown(node.parentElement)) continue;
        const range = document.createRange(); range.selectNodeContents(node);
        const r = range.getBoundingClientRect();
        if (r.width < 2 || r.height < 2) continue;
        const cs = getComputedStyle(node.parentElement);
        const ink = parse(cs.color); if (!ink || ink[3] < 0.05) continue;
        marks.push({ kind: 'text', text: node.data.trim().slice(0, 40), rect: [r.x, r.y, r.width, r.height], ink,
          size: parseFloat(cs.fontSize), weight: Number(cs.fontWeight) || 400 });
      }
      for (const svg of host.querySelectorAll('svg')) {
        if (!shown(svg)) continue;
        const r = svg.getBoundingClientRect();
        const ink = parse(getComputedStyle(svg).color); if (!ink) continue;
        marks.push({ kind: 'icon', text: svg.getAttribute('aria-label') ?? 'svg', rect: [r.x, r.y, r.width, r.height], ink, size: r.height, weight: 400 });
      }
      out.push({ id: plate.id, rect: [hr.x, hr.y, hr.width, hr.height], marks });
    }
  }
  return out;
}

/** (in the page) dark plates drawn over the scene that no census scope covers: the census's completeness, by eye. */
function outsideCensus(plates) {
  const hosts = plates.flatMap((p) => [...document.querySelectorAll(p.scope)]);
  const rows = [];
  const rgb = (c) => { const m = /rgba?\(([^)]+)\)/.exec(c); if (!m) return null; const v = m[1].split(/[ ,/]+/).filter(Boolean).map(Number); return { max: Math.max(v[0], v[1], v[2]), a: v.length > 3 ? v[3] : 1 }; };
  for (const el of document.body.querySelectorAll('*')) {
    if (hosts.some((h) => h === el || h.contains(el))) continue;
    const r = el.getBoundingClientRect();
    if (r.width * r.height < 400 || r.width >= innerWidth * 0.9 || r.bottom < 0 || r.top > innerHeight || !el.checkVisibility?.({ opacityProperty: true, visibilityProperty: true })) continue;
    for (const pseudo of [null, '::before', '::after']) {
      const cs = getComputedStyle(el, pseudo);
      if (pseudo && (cs.content === 'none' || cs.content === 'normal')) continue;
      const c = rgb(cs.backgroundColor);
      const dark = (c && c.a >= 0.3 && c.max < 70) || /rgba?\((?:[0-6]?\d), (?:[0-6]?\d), (?:[0-6]?\d)(?:, 0\.[3-9]\d*)?\)/.test(cs.backgroundImage);
      if (!dark) continue;
      const chain = []; for (let e = el, n = 0; e && n < 3 && e !== document.body; e = e.parentElement, n++) chain.unshift(e.tagName.toLowerCase() + (e.classList.length ? '.' + [...e.classList].slice(0, 3).join('.') : ''));
      rows.push({ el: chain.join(' > ') + (pseudo ?? ''), bg: cs.backgroundColor, rect: [r.x, r.y, r.width, r.height].map(Math.round) });
    }
  }
  return rows;
}

const HIDE_ID = 'glass-plates-hide';
const hideCss = (plates) => plates.map((p) => `${p.scope},${p.scope} *`).join(',')
  + '{color:transparent!important;-webkit-text-fill-color:transparent!important;text-shadow:none!important}'
  + plates.map((p) => `${p.scope} :is(svg,img,canvas)`).join(',') + '{visibility:hidden!important}';

async function main() {
  const root = resolve(arg('root', REPO));
  const out = resolve(arg('out', join(root, '.qa-dev/reports/glass-plates'))); mkdirSync(out, { recursive: true });
  const tag = arg('tag', 'lane'), map = arg('map', 'whiteout'), time = arg('time', 'day'), check = arg('check', 'contrast');
  const W = Number(arg('w', 1920)), H = Number(arg('h', 1080));
  const port = Number(process.env.COT_CAPTURE_PREVIEW_PORT ?? arg('port', 0));
  if (!port) throw new Error('no $COT_CAPTURE_PREVIEW_PORT: run under node tools/with-capture-lock.mjs --lock-class=render');
  const imp = (p) => import(pathToFileURL(join(root, p)).href);
  const rt = await imp('tools/map-probe-runtime.mjs');
  const { launchGuardedBrowser } = await imp('tools/browser-launch.mjs');
  const { GLASS_PLATES } = await imp('src/ui/glassPlates.ts');
  const plates = GLASS_PLATES.map(({ id, scope }) => ({ id, scope }));
  const { createServer } = await import(pathToFileURL(join(root, 'node_modules/vite/dist/node/index.js')).href);
  const puppeteer = (await import(pathToFileURL(join(root, 'node_modules/puppeteer/lib/puppeteer/puppeteer.js')).href)).default;
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const name = `${tag}-${map}-${time}-${check}${arg('explode') ? '-explode' : ''}${arg('rt') ? `-rt-${arg('rt')}` : ''}${arg('contrast') ? `-contrast-${arg('contrast')}` : ''}${arg('control') ? `-control-${arg('control')}` : ''}`;

  const cache = mkdtempSync(join(tmpdir(), 'glass-plates-vite-'));
  const options = rt.mapProbeServerOptions(root, cache);
  options.server = { ...options.server, port, strictPort: true };
  const server = await createServer(options);
  await server.listen();
  let browser, failures = [];
  const report = { tool: 'glass-plates.browser.mjs', root, map, time, check, tag, explode: !!arg('explode'), rt: arg('rt') ?? null,
    control: arg('control') ?? null, viewport: [W, H], plates: [] };
  try {
    browser = await launchGuardedBrowser(puppeteer, rt.mapProbeLaunchOptions({ width: W, height: H }));
    const page = await browser.newPage();
    await page.setViewport({ width: W, height: H, deviceScaleFactor: 1 });
    // (puppeteer's emulateMediaFeatures refuses prefers-reduced-transparency; the protocol takes it)
    if (arg('rt')) await (await page.createCDPSession()).send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-transparency', value: arg('rt') }] });
    await page.evaluateOnNewDocument((t) => {
      try { localStorage.setItem('cot.battle.times.v2', JSON.stringify([t])); localStorage.setItem('cot.locale', 'en-US'); } catch {}
    }, time);
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e?.message ?? e)));
    await page.goto(`http://127.0.0.1:${port}/?nosplash=1&tier=desktop&gfxreset=1`, { waitUntil: 'domcontentloaded', timeout: 180000 });
    await waitForBootLoaded(page, { timeout: 300000 });
    await rt.beginSoloBattle(page, { specId: arg('spec', 't90m'), mapId: map, gameMode: 'standard', settleMs: 3000, timeoutMs: 600000 });
    await page.evaluate(() => {
      for (const e of window.__DEBUG.game.tanks) if (!e.isPlayer) e.aiCtl = null;
      return window.__DEBUG.previewHint('turbo');
    });
    // the notice region's own clock takes a toast down by its time (the preview's hold is the hint loop's only); the
    // game's pause holds that clock (battleNotices.pause), so both frames read the same plates
    await page.evaluate(() => window.__DEBUG.bus.emit('ui:pause', { on: true, by: 'menu' }));
    if (arg('control') === 'clear') {
      await page.addStyleTag({ content: ':root{--hud-glass:transparent!important;--hud-glass-strong:transparent!important;--hud-glass-filter:none!important}' });
    }
    await sleep(1200);
    if (arg('rt')) {
      report.reducedTransparency = await page.evaluate((v) => matchMedia(`(prefers-reduced-transparency: ${v})`).matches, arg('rt'));
      if (!report.reducedTransparency) failures.push(`prefers-reduced-transparency: ${arg('rt')} is not in effect`);
    }
    // the game's high-contrast setting (accessibilitySettings.ts sets it on the root)
    if (arg('contrast')) await page.evaluate((c) => { document.documentElement.dataset.contrast = c; }, arg('contrast'));
    await sleep(4000); // the battle's own start cards (the controls legend) are up by now
    const seen = await page.evaluate(readMarks, plates);
    report.outside = await page.evaluate(outsideCensus, plates);
    report.plates = seen.map((p) => ({ id: p.id, rect: p.rect.map(Math.round), marks: p.marks.length }));
    const shot = async (file) => { const path = join(out, `${name}-${file}.png`); await page.screenshot({ path }); return decodePng(readFileSync(path)); };

    if (check === 'contrast') {
      // the frames hold still: no animation frame runs from here (the game's loop, the HUD's and a fireball's), and a
      // second shot of the unchanged page proves it (a moving backdrop would read as drawn ink)
      if (arg('explode')) {
        // fireballs behind the hint and the score plate: points 15 m out along the rays through each plate's left,
        // centre and right (a young fireball, 0.12 s, its brightest)
        await page.evaluate(() => {
          const D = window.__DEBUG, cam = D.camera;
          for (const sel of ['.cot-battle-notices .cot-c-notice', '.cot-hud .cot-top']) {
            const el = document.querySelector(sel); if (!el) continue;
            const r = el.getBoundingClientRect();
            for (const f of [0.2, 0.5, 0.8]) {
              const ndc = cam.position.clone().set(((r.x + r.width * f) / innerWidth) * 2 - 1, -(((r.y + r.height / 2) / innerHeight) * 2 - 1), 0.5);
              const p = ndc.unproject(cam).sub(cam.position).normalize().multiplyScalar(15).add(cam.position);
              D.fx.composeExplosionMoment({ pos: p, ageS: 0.12 });
            }
          }
        });
        await sleep(120);
      }
      await page.evaluate(() => { window.requestAnimationFrame = () => 0; });
      await sleep(300);
      const frame = await shot('frame');
      const still = await shot('frame-again');
      let moved = 0; for (let i = 0; i < frame.data.length; i += 4) if (Math.abs(frame.data[i] - still.data[i]) + Math.abs(frame.data[i + 1] - still.data[i + 1]) > 6) moved++;
      report.movedPixels = moved;
      if (moved > frame.data.length / 4 / 1000) failures.push(`the page moved between two shots (${moved} pixels): the frames are not still`);
      // how bright the battlefield is (the scene the plates sit over): the mean relative luminance of the whole frame
      let sum = 0; for (let i = 0; i < frame.data.length; i += 16) sum += luminance([frame.data[i], frame.data[i + 1], frame.data[i + 2]]);
      report.frameLuminance = +(sum / (frame.data.length / 16)).toFixed(4);
      await page.addStyleTag({ content: hideCss(plates) });
      await sleep(150);
      const again = await page.evaluate(readMarks, plates);
      seen.forEach((p, n) => {
        const q = again[n];
        if (!q || q.id !== p.id || q.rect.some((v, i) => Math.abs(v - p.rect[i]) > 1)) failures.push(`${p.id}: the plate moved or went between the two frames`);
      });
      const hidden = await shot('behind');
      for (const plate of seen) for (const mark of plate.marks) {
        const got = markContrast(mark, hidden, frame), want = floorOf(mark);
        const row = { plate: plate.id, kind: mark.kind, text: mark.text, floor: want, p10: +got.p10.toFixed(2), p1: +got.p1.toFixed(2),
          min: +got.min.toFixed(2), size: mark.size, rect: mark.rect.map(Math.round), ink: got.ink };
        (report.marks ??= []).push(row);
        if (got.p10 < want) failures.push(`${plate.id} "${mark.text}" ${got.p10.toFixed(2)}:1 < ${want}:1`);
      }
      if (!report.marks?.length) failures.push('no marks read on any census plate');
    } else if (check === 'alpha') {
      await page.addStyleTag({ content: hideCss(plates) });
      const flat = async (colour) => {
        await page.evaluate((c) => {
          let el = document.getElementById('glass-plates-flat');
          if (!el) { el = document.createElement('div'); el.id = 'glass-plates-flat'; document.body.prepend(el); }
          el.style.cssText = `position:fixed;inset:0;z-index:calc(var(--z-hud) - 1);pointer-events:none;background:${c}`;
        }, colour);
        await sleep(400);
        return shot(colour === '#000' ? 'black' : 'white');
      };
      const black = await flat('#000'), white = await flat('#fff');
      for (const plate of seen) {
        const alpha = drawnAlpha(plate.rect, black, white);
        (report.alpha ??= []).push({ plate: plate.id, alpha: +alpha.toFixed(3) });
        const floor = Number(arg('alpha-floor', arg('rt') === 'reduce' ? 0.9 : 0));
        if (!(alpha >= floor)) failures.push(`${plate.id}: drawn alpha ${alpha.toFixed(3)} < ${floor}`);
      }
    } else throw new Error(`unknown --check=${check}`);
    report.pageErrors = errors.slice(0, 5);
  } finally {
    try { await browser?.close(); } catch (e) { console.error('browser close', e); }
    try { await server.close(); } catch (e) { console.error('server close', e); }
    rmSync(cache, { recursive: true, force: true });
  }
  report.failures = failures;
  report.verdict = failures.length ? 'FAIL' : 'PASS';
  writeFileSync(join(out, `${name}.json`), JSON.stringify(report, null, 1));
  const expectFail = arg('expect') === 'fail';
  console.log(`glass-plates ${name}: ${report.verdict} (${failures.length} under the floor${expectFail ? '; a control, expected to FAIL' : ''})`);
  for (const f of failures.slice(0, 12)) console.log(`  ${f}`);
  for (const o of report.outside ?? []) console.log(`  outside the census: ${o.el} ${o.bg} @${o.rect.join(',')}`);
  if (report.frameLuminance != null) console.log(`  frame luminance ${report.frameLuminance}`);
  if (report.alpha) console.log(`  alpha: ${report.alpha.map((a) => `${a.plate} ${a.alpha}`).join(', ')}`);
  if (report.marks) {
    const worst = [...report.marks].sort((a, b) => a.p10 / a.floor - b.p10 / b.floor).slice(0, 5);
    console.log(`  tightest: ${worst.map((m) => `${m.plate} "${m.text}" ${m.p10}/${m.floor}`).join(' · ')}`);
  }
  process.exitCode = (failures.length > 0) === expectFail ? 0 : 1;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
