#!/usr/bin/env node
// mobile-controls-283: stills of the live touch battle HUD, per mode and screen, and every touch control's drawn box and
// hit box, from the real game (WebGL, the real HUD and touch kit). Kevin approves the layout from these, before and after.
//
//   node tools/touch-layout-stills.browser.mjs [--port=<n>] [--out=<dir>] [--case=phone-portrait,...] [--mode=standard,...]
//     [--safe-area=<top,right,bottom,left>] [--root=<checkout to serve: a base tree for the before stills>]
//     [--url=<a running server's origin, served as it is: warms a play server for Kevin; no server of its own>]
//     [--menu-open: also tap the phone toolbar's menu open and write <case>-<mode>-menu.png (where the fold's keys sit)]
// Writes <out>/<case>-<mode>.png and <out>/controls.json ({ case, mode, controls: [{ name, drawn, hit }] }).
import { createServer } from 'vite';
import puppeteer from 'puppeteer';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { launchGuardedBrowser } from './browser-launch.mjs';
import { waitForBootLoaded } from './game-readiness.mjs';
import { beginSoloBattle } from './map-probe-runtime.mjs';

const arg = (name, fallback) => process.argv.find((v) => v.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback;
const out = resolve(arg('out', '.qa-dev/touch-layout-stills'));
const root = resolve(arg('root', process.cwd()));
const port = Number(arg('port', process.env.COT_CAPTURE_PREVIEW_PORT || 5792));
const url = arg('url', '').replace(/\/$/, '');
const CASES = [
  ['phone-portrait', 390, 844, false], ['phone-landscape', 844, 390, true], ['small-landscape', 667, 375, true],
  ['tablet-landscape', 1180, 820, true], ['tablet-portrait', 820, 1180, false],
];
const MODES = ['standard', 'turbo_ball', 'drone', 'sword_tanks'];
const caseFilter = arg('case', ''), modeFilter = arg('mode', '');
const safe = arg('safe-area', '').split(',').map(Number);
const menuOpen = process.argv.includes('--menu-open');
await mkdir(out, { recursive: true });

const server = url ? null : await createServer({
  root, logLevel: 'error',
  server: { port, strictPort: true, host: '127.0.0.1' },
  optimizeDeps: { entries: ['index.html'], include: ['three'] },
});
await server?.listen();
const origin = url || `http://127.0.0.1:${port}`;
const browser = await launchGuardedBrowser(puppeteer, {
  headless: 'new', protocolTimeout: 600000,
  args: ['--use-gl=angle', '--enable-webgl', '--no-sandbox', '--disable-dev-shm-usage'],
}, { label: 'touch-layout-stills' });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const report = [];
try {
  for (const [name, width, height, landscape] of CASES) {
    if (caseFilter && !caseFilter.split(',').includes(name)) continue;
    const page = await browser.newPage();
    await page.emulate({
      viewport: { width, height, isMobile: true, hasTouch: true, isLandscape: landscape, deviceScaleFactor: 2 },
      userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) AppleWebKit/605.1.15 Version/26.0 Mobile/15E148 Safari/604.1',
    });
    if (safe.length === 4 && safe.every(Number.isFinite)) {
      const cdp = await page.createCDPSession();
      await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: { top: safe[0], right: safe[1], bottom: safe[2], left: safe[3] } })
        .catch((e) => console.log(`safe-area override unavailable: ${e.message}`));
    }
    await page.goto(`${origin}/?nosplash`, { waitUntil: 'domcontentloaded', timeout: 600000 });
    await waitForBootLoaded(page, { timeout: 600000 });
    await page.evaluate(() => window.__DEBUG.battleHold.set(true));
    for (const mode of MODES) {
      if (modeFilter && !modeFilter.split(',').includes(mode)) continue;
      try {
        await beginSoloBattle(page, { specId: 'm1a1_abrams_hc', mapId: 'verdant', gameMode: mode, settleMs: 2500, timeoutMs: 900_000 });
      } catch (e) { console.log(`${name}/${mode}: battle did not start (${e.message})`); continue; }
      await page.evaluate(() => { const g = window.__DEBUG.game; if (g) g.preBattleS = 0; });
      await sleep(1500);
      const controls = await page.evaluate(() => {
        const sel = ['.cot-touch.on .joy', '.cot-touch.on .round', '.cot-touch.on .quick', '.cot-touch.on .flight-climb',
          '.cot-con', '.cot-shell.sel', '.cot-vehicle-controls>button', '.cot-special', '.cot-minimap'];
        const outRows = [];
        for (const s of sel) for (const el of document.querySelectorAll(s)) {
          if (!el.checkVisibility?.({ checkVisibilityCSS: true })) continue;
          const r = el.getBoundingClientRect();
          if (r.width < 1 || r.height < 1) continue;
          const hit = el.dataset.hitRect ? JSON.parse(el.dataset.hitRect) : null;
          outRows.push({ name: `${s} ${el.className || ''} ${el.dataset.control || ''}`.trim(),
            drawn: { x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height) }, hit });
        }
        return outRows;
      });
      report.push({ case: name, mode, width, height, controls });
      await page.screenshot({ path: `${out}/${name}-${mode}.png` });
      console.log(`${name}/${mode}: ${controls.length} controls`);
      const menu = menuOpen ? await page.$('.cot-touch.on .quick.menu') : null;
      if (menu && await menu.isVisible()) {
        await menu.tap();
        await sleep(400);
        await page.screenshot({ path: `${out}/${name}-${mode}-menu.png` });
        console.log(`${name}/${mode}: menu open, keys ${await page.$$eval('.cot-touch .mobile-chrome.open .quick', (els) =>
          els.filter((el) => el.checkVisibility?.({ checkVisibilityCSS: true })).map((el) => el.className.replace('quick ', '')).join(' '))}`);
        await menu.tap();
        await sleep(300);
      }
    }
    await page.close();
  }
} finally {
  await browser.close().catch(() => {});
  await server?.close().catch(() => {});
}
await writeFile(`${out}/controls.json`, JSON.stringify(report, null, 2));
console.log(`stills: ${report.length} frames in ${out}`);
