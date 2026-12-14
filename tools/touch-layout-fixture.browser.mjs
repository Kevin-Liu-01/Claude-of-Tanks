#!/usr/bin/env node
// mobile-controls-283: the touch HUD on the no-WebGL battle fixture (tools/fixtures/battle-hud-layout.html, the real HUD,
// touch kit and layout planner with deterministic state), per screen, with every touch control's drawn box and its hit
// box (src/ui/touchHitAreas.ts) outlined: drawn boxes in cyan, hit boxes dashed in amber. A fast frame for the layout work
// and the hit-area stills; the live-battle frames are tools/touch-layout-stills.browser.mjs.
//   node tools/touch-layout-fixture.browser.mjs [--port=<n>] [--root=<dir>] [--out=<dir>] [--case=...] [--state=idle]
//     [--overlay=0]
import { createServer } from 'vite';
import puppeteer from 'puppeteer';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { launchGuardedBrowser } from './browser-launch.mjs';
import { touchHitRect, TOUCH_CONTROL_SELECTOR } from '../src/ui/touchHitAreas.ts';

const arg = (name, fallback) => process.argv.find((v) => v.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback;
const out = resolve(arg('out', '.qa-dev/touch-layout-fixture'));
const root = resolve(arg('root', process.cwd()));
const port = Number(arg('port', process.env.COT_CAPTURE_PREVIEW_PORT || 5794));
const states = arg('state', 'idle').split(',');
const overlay = arg('overlay', '1') !== '0';
const CASES = [['phone-landscape', 844, 390], ['phone-portrait', 390, 844], ['small-landscape', 667, 375], ['short-landscape', 568, 320],
  ['small-phone', 360, 640], ['tablet-landscape', 1180, 820], ['tablet-portrait', 820, 1180]];
const caseFilter = arg('case', '');
await mkdir(out, { recursive: true });
const server = await createServer({ root, logLevel: 'error', server: { port, strictPort: true, host: '127.0.0.1' } });
await server.listen();
const browser = await launchGuardedBrowser(puppeteer, { headless: 'new', protocolTimeout: 300000, args: ['--disable-gpu', '--no-sandbox'] }, { label: 'touch-layout-fixture' });
const report = [];
try {
  for (const [name, width, height] of CASES) {
    if (caseFilter && !caseFilter.split(',').includes(name)) continue;
    const page = await browser.newPage();
    await page.emulate({ viewport: { width, height, isMobile: true, hasTouch: true, isLandscape: width > height, deviceScaleFactor: 2 },
      userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) AppleWebKit/605.1.15 Version/26.0 Mobile/15E148 Safari/604.1' });
    await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }]);
    for (const state of states) {
      await page.goto(`http://127.0.0.1:${port}/tools/fixtures/battle-hud-layout.html?state=${state}`, { waitUntil: 'networkidle0', timeout: 300000 });
      await new Promise((r) => setTimeout(r, 900));
      const controls = await page.evaluate((selector) => [...document.querySelectorAll(selector)].filter((el) =>
        el.checkVisibility({ checkVisibilityCSS: true }) && getComputedStyle(el).pointerEvents !== 'none').map((el) => {
        const r = el.getBoundingClientRect();
        return { name: `${el.className}`.trim().replace(/\s+/g, '.') + (el.dataset.control ? `[${el.dataset.control}]` : ''),
          drawn: { left: r.left, top: r.top, right: r.right, bottom: r.bottom } };
      }).filter((c) => c.drawn.right - c.drawn.left >= 1), TOUCH_CONTROL_SELECTOR);
      for (const c of controls) c.hit = touchHitRect(c.drawn);
      if (overlay) {
        await page.evaluate((rows) => {
          const layer = document.createElement('div');
          layer.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:2147483647';
          for (const c of rows) {
            for (const [r, css] of [[c.hit, '1.5px dashed rgba(255,190,40,.95)'], [c.drawn, '1px solid rgba(60,220,255,.9)']]) {
              const d = document.createElement('div');
              d.style.cssText = `position:absolute;left:${r.left}px;top:${r.top}px;width:${r.right - r.left}px;height:${r.bottom - r.top}px;border:${css};box-sizing:border-box`;
              layer.append(d);
            }
          }
          document.body.append(layer);
        }, controls);
      }
      await page.screenshot({ path: `${out}/${name}-${state}.png` });
      report.push({ case: name, state, width, height, count: controls.length, controls });
      console.log(`${name}/${state}: ${controls.length} controls`);
    }
    await page.close();
  }
} finally {
  await browser.close().catch(() => {});
  await server.close().catch(() => {});
}
await writeFile(`${out}/controls.json`, JSON.stringify(report, null, 2));
