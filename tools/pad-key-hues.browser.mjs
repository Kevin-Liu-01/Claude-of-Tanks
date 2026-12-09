#!/usr/bin/env node
// mobile-controls-283: the phone controller's colour, read from the pixels it draws (Kevin 2026-12-08: "im wondering if we
// should use more colors"; docs/MOBILE-CONTROLS.md, src/pad/padLayout.ts PadControl.hue, tokens.json surface-pad pad-shellhue-*).
//
// The panel is laid out from a status with no desktop (padPage.ts debug.preview), in landscape and in portrait turned a
// quarter, for each deck place (padLayout.ts PadDeckPlace), three times: a tank's kit as a typical tank carries it (its
// consumables, smoke, the roof gun, lights, the armour view, the lock and the zoom) with its three rounds (APFSDS, HEAT,
// HE); the same kit with the other three families (AP, APCR, ATGM); and every grant at once (every hued key, the panel
// at its most crowded). For every hued key (the badge hues) and every round (its family's hue):
//   - the glyph's drawn colour is its token's, not ink: nearer the token than ink-2 (L2's "the colour is drawn"); a badge
//     hue is worn lifted (pad.css's oklch(from var(--key-hue) ...) rule, read from pad.css and resolved by the page);
//   - the glyph holds 3:1 on its cap's plate beside it, and the key's words 4.5:1 (L2, L2b);
// the plate's colour is the median of a band beside the glyph, the glyph's and the words' the mean of their pixels in the
// top tenth of contrast against it (the stroke's solid core, past the antialiased edge).
// --control=ink paints every glyph ink (the hues stood down): "the colour is drawn" must fail on every key.
// --control=unlift stands pad.css's lift down (the badge hue worn as its token): the crew and fire glyphs must fail 3:1,
// so the receipt reads what is drawn rather than agreeing with whatever the sheet says.
// Every cap word is read too: whole (never clipped), at 80% of its size or more (padPage.ts fitWords). The panel with
// every grant is laid out again in the locale whose longest cap word is longest (read from the catalogs), whose word must
// show.
//
//   node tools/pad-key-hues.browser.mjs [--port=<n>] [--root=<checkout>] [--out=<dir>] [--deck=edge,row] [--control=ink]
// Exit 0 when every check passes, 1 otherwise.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import puppeteer from 'puppeteer';
import { createServer } from 'vite';
import { launchGuardedBrowser } from './browser-launch.mjs';
import { PAD_PHONE_UA, padPhoneView } from './pad-pair.mjs';
import { PAD_ACTS, PAD_LAYOUTS, padActBit } from '../src/pad/padLayout.ts';
import { contrastRatio } from '../src/ui/colorVision.ts';

const lane = resolve(new URL('..', import.meta.url).pathname);
const arg = (name, fallback) => process.argv.find((v) => v.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback;
const root = resolve(arg('root', lane));
const out = resolve(arg('out', '.qa-dev/pad-key-hues'));
// the lift a badge hue is worn with on a cap, as pad.css writes it (the receipt resolves it, never restates it)
const lift = /oklch\(from var\(--key-hue\) ([^;]+?)\);/.exec(await readFile(resolve(lane, 'src/pad/pad.css'), 'utf8'))?.[1];
if (!lift) throw new Error('pad.css: no oklch(from var(--key-hue) ...) lift found');
const port = Number(arg('port', process.env.COT_CAPTURE_PREVIEW_PORT || 5795));
const decks = arg('deck', 'edge,row').split(',');
const control = arg('control', '');
// the locale with the longest cap word (a tank's column keys as a cap names them: short, else label), from the catalogs
const capKeys = new Set();
const walk = (v) => { if (Array.isArray(v)) v.forEach(walk); else if (v && typeof v === 'object') {
  if (typeof v.label === 'string' && v.send) capKeys.add(v.short ?? v.label); else Object.values(v).forEach(walk); } };
walk([PAD_LAYOUTS.tank.left, PAD_LAYOUTS.tank.right, PAD_LAYOUTS.tank.deck]); // the capped keys (the thumbs' keys wear no cap)
const LOCALES = ['en-US', 'zh-CN', 'es', 'ja', 'de', 'pt-BR', 'ru'];
const longestWord = async (locale) => {
  const catalog = JSON.parse(await readFile(resolve(lane, `src/ui/i18nCatalog.${locale}.json`), 'utf8'));
  return [...capKeys].flatMap((key) => String(catalog[key] ?? '').split(/\s+/)).reduce((a, b) => (b.length > a.length ? b : a), '');
};
const words = await Promise.all(LOCALES.map(async (locale) => [locale, await longestWord(locale)]));
const [longLocale, longWord] = words.reduce((a, b) => (b[1].length > a[1].length ? b : a));
console.log(`the longest cap word: ${longLocale} "${longWord}" (${words.map(([l, w]) => `${l} ${w.length}`).join(', ')})`);
await mkdir(out, { recursive: true });

const results = [];
const check = (name, ok, detail = '') => {
  results.push({ name, ok: !!ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? `: ${detail}` : ''}`);
};
const runs = [['en-US', null]];
if (longLocale !== 'en-US') runs.push([longLocale, 'every-grant']);
const VIEWS = [['landscape', { width: 844, height: 390 }], ['portrait', { width: 390, height: 844 }]];
// a typical tank's grants, and every grant a tank can carry (every hued key shows)
const KIT = ['consumable1', 'consumable2', 'consumable3', 'smoke', 'roofGun', 'lights', 'hitboxOverlay', 'autoAim', 'zoomIn', 'zoomOut']
  .reduce((mask, id) => mask | padActBit(id), 0);
const ALL = PAD_ACTS.reduce((mask, id) => mask | padActBit(id), 0);
const shell = (type, icon, count) => ({ type, icon, count, name: type });
const TANK = [shell('APFSDS', 'shellApfsds', 24), shell('HEAT', 'shellHeat', 16), shell('HE', 'shellHe', 10)];
const SETS = [
  ['tank', TANK, KIT],
  ['others', [shell('AP', 'shellAp', 30), shell('APCR', 'shellApcr', 12), shell('ATGM', 'shellAtgm', 4)], KIT],
  ['every-grant', TANK, ALL],
];
const status = (shells, a) => ({ battle: true, alive: true, paused: false, sniper: false, slot: 0, shells, reloadS: 0, reloadTotalS: 0,
  kmh: 0, m: 'tank', a, u: 0 });

const server = await createServer({ root, logLevel: 'error', cacheDir: resolve(out, 'vite-cache'),
  server: { port, strictPort: true, host: '127.0.0.1' } });
await server.listen();
const browser = await launchGuardedBrowser(puppeteer, { headless: true, timeout: 120_000, protocolTimeout: 300_000,
  args: ['--no-sandbox', '--disable-gpu'] }, { label: 'pad-key-hues' });
try {
  for (const [locale, only] of runs) for (const deck of decks) {
    for (const [view, viewport] of VIEWS) {
      const page = await browser.newPage();
      const errors = [];
      page.on('pageerror', (e) => errors.push(String(e).slice(0, 200)));
      await page.emulate({ userAgent: PAD_PHONE_UA, viewport: padPhoneView(viewport) });
      await page.evaluateOnNewDocument((place, lang) => { localStorage.setItem('cot.pad.deckTrial', place); localStorage.setItem('cot.locale', lang); },
        deck, locale);
      await page.goto(`http://127.0.0.1:${port}/pad?padDebug=1`, { waitUntil: 'domcontentloaded', timeout: 300_000 });
      await page.waitForFunction(() => typeof window.__COT_PAD_PHONE?.preview === 'function', { timeout: 240_000 });
      if (control === 'ink') await page.addStyleTag({ content: '.pad .pad-key .cot-i{color:var(--ink-2)!important}' });
      if (control === 'unlift') await page.addStyleTag({ content: '.pad .pad-key[data-hue] .cot-i{color:var(--key-hue)!important}' });
      const tag = locale === 'en-US' ? '' : `-${locale}`;
      for (const [set, shells, mask] of SETS.filter(([name]) => !only || name === only)) {
        const label = `${deck} ${view} ${set}${tag}`;
        await page.evaluate((s) => window.__COT_PAD_PHONE.preview(s), status(shells, mask));
        await new Promise((r) => setTimeout(r, 500));
        const shot = await page.screenshot({ encoding: 'base64' });
        await writeFile(`${out}/pad-${deck}-${view}-${set}${tag}.png`, Buffer.from(shot, 'base64'));
        const keys = await page.evaluate(async (b64, liftRule) => {
          const img = new Image();
          img.src = `data:image/png;base64,${b64}`;
          await img.decode();
          const canvas = new OffscreenCanvas(img.width, img.height);
          const g = canvas.getContext('2d', { willReadFrequently: true });
          g.drawImage(img, 0, 0);
          const k = img.width / innerWidth;
          const px = (r) => {
            const x0 = Math.max(0, Math.round(r.left * k)), y0 = Math.max(0, Math.round(r.top * k));
            const w = Math.max(1, Math.round((r.right - r.left) * k)), h = Math.max(1, Math.round((r.bottom - r.top) * k));
            const d = g.getImageData(x0, y0, w, h).data;
            const outPx = [];
            for (let i = 0; i < d.length; i += 4) outPx.push([d[i], d[i + 1], d[i + 2]]);
            return outPx;
          };
          const lum = ([r, gg, b]) => {
            const f = (c) => { c /= 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
            return 0.2126 * f(r) + 0.7152 * f(gg) + 0.0722 * f(b);
          };
          const ratio = (a, b) => { const la = lum(a), lb = lum(b); return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05); };
          const median = (list) => {
            const byLum = [...list].sort((a, b) => lum(a) - lum(b));
            return byLum[Math.floor(byLum.length / 2)];
          };
          const core = (list, plate) => {
            const ranked = [...list].sort((a, b) => ratio(b, plate) - ratio(a, plate));
            const top = ranked.slice(0, Math.max(1, Math.ceil(ranked.length / 10)));
            return top.reduce((s, p) => [s[0] + p[0] / top.length, s[1] + p[1] / top.length, s[2] + p[2] / top.length], [0, 0, 0]).map(Math.round);
          };
          const hex = (p) => `#${p.map((c) => c.toString(16).padStart(2, '0')).join('')}`;
          const rows = [];
          for (const key of document.querySelectorAll('.pad-ctl .pad-key[data-hue], .pad-ctl .pad-shell[data-family]')) {
            if (!key.checkVisibility({ checkVisibilityCSS: true })) continue;
            const glyph = key.querySelector('.cot-i');
            const words = key.querySelector('.pad-word, .pad-type');
            const cap = key.querySelector('.pad-cap') ?? key;
            if (!glyph || !glyph.checkVisibility({ checkVisibilityCSS: true })) continue;
            const gr = glyph.getBoundingClientRect(), cr = cap.getBoundingClientRect();
            // the plate: a 3 px band each side of the glyph, inside the cap; a guarded key's bands keep 11 px off every edge,
            // clear of its red cover (the cap's ::before, 9 px along one edge, which edge depending on the frame's turn)
            const bandsIn = (edge) => {
              const left = { left: Math.max(cr.left + edge, gr.left - 5), top: gr.top, right: gr.left - 2, bottom: gr.bottom };
              const right = { left: gr.right + 2, top: gr.top, right: Math.min(cr.right - edge, gr.right + 5), bottom: gr.bottom };
              return [left, right].filter((r) => r.right - r.left >= 1).flatMap(px);
            };
            const guarded = bandsIn(11);
            const plate = median(key.matches('[data-guard]') && guarded.length ? guarded : bandsIn(2));
            const ink = core(px(gr), plate);
            const token = key.style.getPropertyValue('--key-hue').trim();
            const family = key.dataset.family ?? '';
            let wordInk = null, wordPlate = null;
            if (words && words.checkVisibility({ checkVisibilityCSS: true })) {
              const wr = words.getBoundingClientRect();
              wordPlate = median([...px({ left: Math.max(cr.left + 2, wr.left - 5), top: wr.top, right: wr.left - 1, bottom: wr.bottom }),
                ...px({ left: wr.right + 1, top: wr.top, right: Math.min(cr.right - 2, wr.right + 5), bottom: wr.bottom })]);
              wordInk = core(px(wr), wordPlate);
            }
            rows.push({ id: key.dataset.id ?? `shell ${family}`, token, family, plate: hex(plate), glyph: hex(ink), words: wordInk && hex(wordInk),
              wordPlate: wordPlate && hex(wordPlate), glyphRatio: ratio(ink, plate), wordRatio: wordInk ? ratio(wordInk, wordPlate) : null });
          }
          // the tokens each key should wear, read from the page's own sheet
          const css = getComputedStyle(document.documentElement);
          const tokenHex = {};
          for (const name of ['badge-cons-repair', 'badge-cons-crew', 'badge-cons-fire', 'badge-equip-firepower', 'badge-equip-recon',
            'badge-equip-mobility', 'badge-equip-protection', 'pad-shellhue-ap', 'pad-shellhue-apcr', 'pad-shellhue-apfsds', 'pad-shellhue-heat',
            'pad-shellhue-he', 'pad-shellhue-atgm', 'ink-2']) tokenHex[name] = css.getPropertyValue(`--${name}`).trim();
          // a badge hue as a cap wears it: pad.css's lift resolved by the page's own colour engine, read back from a canvas
          const swatch = new OffscreenCanvas(1, 1).getContext('2d', { willReadFrequently: true });
          const worn = {};
          for (const name of Object.keys(tokenHex).filter((n) => n.startsWith('badge-'))) {
            const probe = document.createElement('i');
            probe.style.color = `oklch(from var(--${name}) ${liftRule})`;
            document.body.append(probe);
            swatch.clearRect(0, 0, 1, 1);
            swatch.fillStyle = getComputedStyle(probe).color;
            swatch.fillRect(0, 0, 1, 1);
            probe.remove();
            worn[name] = '#' + [...swatch.getImageData(0, 0, 1, 1).data.slice(0, 3)].map((v) => v.toString(16).padStart(2, '0')).join('');
          }
          // every cap word as drawn: whole, and its size against its own unfitted size
          const capWords = [];
          for (const word of document.querySelectorAll('.pad-cap .pad-word')) {
            if (!word.checkVisibility({ checkVisibilityCSS: true })) continue;
            const size = parseFloat(getComputedStyle(word).fontSize);
            const inline = word.style.fontSize;
            word.style.removeProperty('font-size');
            const base = parseFloat(getComputedStyle(word).fontSize);
            word.style.fontSize = inline;
            const wr = word.getBoundingClientRect(), cr = word.closest('.pad-cap').getBoundingClientRect();
            capWords.push({ id: word.closest('[data-id]')?.dataset.id ?? '?', text: word.textContent, oneLine: word.dataset.fit === 'line',
              size, base, whole: word.scrollWidth <= word.clientWidth + 1 && word.scrollHeight <= word.clientHeight + 1
                && wr.left >= cr.left - 0.5 && wr.right <= cr.right + 0.5 && wr.bottom <= cr.bottom + 0.5 });
          }
          return { rows, tokenHex, worn, capWords };
        }, shot, lift);
        const parse = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
        const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
        check(`${label}: hued keys and rounds drawn`, keys.rows.length >= 8, String(keys.rows.length));
        for (const row of keys.rows) {
          const name = row.token ? /var\(--([^)]+)\)/.exec(row.token)?.[1] : `pad-shellhue-${row.family}`;
          const want = keys.worn[name] ?? keys.tokenHex[name];
          const drawn = parse(row.glyph);
          const nearer = want && /^#/.test(want) && dist(drawn, parse(want)) < dist(drawn, parse(keys.tokenHex['ink-2'] || '#e0dcd2'));
          check(`${label} ${row.id}: the glyph is drawn in ${name}`, nearer, `drawn ${row.glyph}, token ${want}`);
          check(`${label} ${row.id}: the glyph holds 3:1 on its plate`, row.glyphRatio >= 3, `${row.glyphRatio.toFixed(2)} (${row.glyph} on ${row.plate})`);
          if (row.wordRatio !== null) check(`${label} ${row.id}: its words hold 4.5:1`, row.wordRatio >= 4.5, `${row.wordRatio.toFixed(2)} (${row.words} on ${row.wordPlate})`);
        }
        for (const word of keys.capWords) {
          check(`${label} ${word.id}: its word "${word.text}" is whole, at 80% of its size or more`, word.whole && word.size >= 0.8 * word.base - 0.05,
            `${word.size.toFixed(1)}/${word.base.toFixed(1)} px, ${word.oneLine ? 'one line' : 'broken'}${word.whole ? '' : ', CLIPPED'}`);
        }
        if (locale !== 'en-US') check(`${label}: the longest word shows`, keys.capWords.some((w) => w.text.includes(longWord)), longWord);
        await writeFile(`${out}/pad-${deck}-${view}-${set}${tag}.json`, JSON.stringify(keys, null, 2));
      }
      if (errors.length) check(`${deck} ${view}: no page errors`, false, errors.slice(0, 3).join(' | '));
      await page.close();
    }
  }
} catch (error) {
  check('the run finished', false, String(error?.stack ?? error).slice(0, 400));
} finally {
  await browser.close().catch(() => {});
  await server.close().catch(() => {});
}
await writeFile(`${out}/report.json`, JSON.stringify({ root, control, results }, null, 2));
const failed = results.filter((r) => !r.ok).length;
// a control's verdict: what it stood down must fail wherever it is drawn
const verdict = (what, pick) => {
  const hits = results.filter((r) => pick(r.name));
  const ok = hits.length > 0 && hits.every((r) => !r.ok);
  console.log(`${ok ? 'PASS' : 'FAIL'} control ${control}: ${what} fails on every key (${hits.filter((r) => !r.ok).length}/${hits.length})`);
};
if (control === 'ink') verdict('the colour is drawn', (n) => n.includes(': the glyph is drawn in '));
if (control === 'unlift') verdict('crew and fire 3:1', (n) => /consumable[23]: the glyph holds 3:1/.test(n));
console.log(`${failed ? 'FAIL' : 'PASS'} pad-key-hues${control ? ` (control ${control})` : ''}: ${results.length - failed}/${results.length}`);
process.exit(failed ? 1 : 0);
