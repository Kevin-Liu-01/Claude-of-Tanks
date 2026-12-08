#!/usr/bin/env node
// mobile-controls-283: the touch controls' hit boxes, larger than their drawings, proved by real touches in a live battle.
//
// For every visible control on the battle's touch layout (src/ui/touchHitAreas.ts TOUCH_CONTROL_SELECTOR), at each screen:
//   1. its hit box (touchHitRect of its drawn box) is at least TOUCH_HIT_MIN each way;
//   2. its centre is its own: the browser's hit test at the centre lands on it, and resolveTouchTarget gives it back (no
//      other control's pad or drawing takes it);
//   3. a real touch (CDP Input.dispatchTouchEvent) in the ring between its drawing and its hit box, at a point that is its
//      own by the nearest-centre rule, reaches it: the control hears a pointerdown at that point. SCOPE's ring touch also
//      has to scope the view in (html[data-cot-scoped]), the frame's own change.
// --root=<dir> serves another checkout (the control: on the base commit the ring touches land on the battlefield and 3
// fails). Exit 0 when every check passes.
//   node tools/touch-hit-areas.browser.mjs [--port=<n>] [--root=<dir>] [--case=phone-landscape,...] [--out=<dir>]
import { createServer } from 'vite';
import puppeteer from 'puppeteer';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { launchGuardedBrowser } from './browser-launch.mjs';
import { waitForBootLoaded } from './game-readiness.mjs';
import { beginSoloBattle } from './map-probe-runtime.mjs';
import { resolveTouchTarget, touchHitRect, TOUCH_CONTROL_SELECTOR, TOUCH_HIT_MIN } from '../src/ui/touchHitAreas.ts';

const arg = (name, fallback) => process.argv.find((v) => v.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback;
const out = resolve(arg('out', '.qa-dev/touch-hit-areas'));
const root = resolve(arg('root', process.cwd()));
const port = Number(arg('port', process.env.COT_CAPTURE_PREVIEW_PORT || 5793));
const CASES = [['phone-landscape', 844, 390, true], ['phone-portrait', 390, 844, false], ['small-landscape', 667, 375, true],
  ['tablet-landscape', 1180, 820, true]];
const MODES = { 'phone-landscape': ['standard', 'turbo_ball'], 'phone-portrait': ['standard', 'turbo_ball'], 'small-landscape': ['standard'],
  'tablet-landscape': ['standard'] };
const caseFilter = arg('case', '');
await mkdir(out, { recursive: true });

const server = await createServer({ root, logLevel: 'error', server: { port, strictPort: true, host: '127.0.0.1' },
  optimizeDeps: { entries: ['index.html'], include: ['three'] } });
await server.listen();
const browser = await launchGuardedBrowser(puppeteer, { headless: 'new', protocolTimeout: 600000,
  args: ['--use-gl=angle', '--enable-webgl', '--no-sandbox', '--disable-dev-shm-usage'] }, { label: 'touch-hit-areas' });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [];
let failed = 0;
const check = (name, ok, detail = '') => { results.push({ name, ok, detail }); if (!ok) { failed++; console.log(`FAIL ${name} ${detail}`); } };

// the page's controls: drawn box, paint-order index, a stable name, and whether the browser hits it at its centre
const readControls = (page) => page.evaluate((selector) => {
  const rows = [];
  window.__THA ??= new WeakMap();
  let i = 0;
  for (const el of document.querySelectorAll(selector)) {
    const idx = i++;
    if (!el.checkVisibility({ checkVisibilityCSS: true }) || getComputedStyle(el).pointerEvents === 'none') continue;
    const r = el.getBoundingClientRect();
    if (r.width < 1 || r.height < 1 || r.right < 0 || r.bottom < 0 || r.left > innerWidth || r.top > innerHeight) continue;
    el.dataset.thaIdx = String(idx);
    if (!window.__THA.has(el)) {
      const log = [];
      window.__THA.set(el, log);
      el.addEventListener('pointerdown', (e) => log.push([e.clientX, e.clientY]), { capture: true });
    }
    const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
    const hit = document.elementFromPoint(cx, cy);
    rows.push({ idx, name: `${el.className}`.replace(/\s+/g, '.') + (el.dataset.control ? `[${el.dataset.control}]` : ''),
      drawn: { left: r.left, top: r.top, right: r.right, bottom: r.bottom }, centreOwn: !!hit && (hit === el || el.contains(hit)) });
  }
  return rows;
}, TOUCH_CONTROL_SELECTOR);
const heard = (page, idx) => page.evaluate((i) => {
  const el = document.querySelector(`[data-tha-idx="${i}"]`);
  return el ? (window.__THA.get(el) ?? []).length : -1;
}, idx);

try {
  for (const [name, width, height, landscape] of CASES) {
    if (caseFilter && !caseFilter.split(',').includes(name)) continue;
    const page = await browser.newPage();
    await page.emulate({ viewport: { width, height, isMobile: true, hasTouch: true, isLandscape: landscape, deviceScaleFactor: 1 },
      userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) AppleWebKit/605.1.15 Version/26.0 Mobile/15E148 Safari/604.1' });
    const cdp = await page.createCDPSession();
    const tap = async (x, y, id) => {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y, id }] });
      await sleep(40);
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await sleep(120);
    };
    await page.goto(`http://127.0.0.1:${port}/?nosplash`, { waitUntil: 'domcontentloaded', timeout: 600000 });
    await waitForBootLoaded(page, { timeout: 600000 });
    await page.evaluate(() => window.__DEBUG.battleHold.set(true));
    for (const mode of MODES[name]) {
      await beginSoloBattle(page, { specId: 'm1a1_abrams_hc', mapId: 'verdant', gameMode: mode, settleMs: 2500, timeoutMs: 900_000 });
      await page.evaluate(() => { const g = window.__DEBUG.game; g.preBattleS = 0; });
      await sleep(1200);
      const tag = `${name}/${mode}`;
      const controls = await readControls(page);
      check(`${tag}: controls present`, controls.length >= 4, `${controls.length}`);
      const boxes = controls.map((c) => ({ key: c.idx, drawn: c.drawn }));
      for (const c of controls) {
        const h = touchHitRect(c.drawn);
        check(`${tag} ${c.name}: hit box >= ${TOUCH_HIT_MIN}`, h.right - h.left >= TOUCH_HIT_MIN - 0.01 && h.bottom - h.top >= TOUCH_HIT_MIN - 0.01);
        const cx = (c.drawn.left + c.drawn.right) / 2, cy = (c.drawn.top + c.drawn.bottom) / 2;
        check(`${tag} ${c.name}: its centre is its own`, c.centreOwn && resolveTouchTarget(cx, cy, boxes) === c.idx,
          `browser ${c.centreOwn}, rule ${resolveTouchTarget(cx, cy, boxes)} (want ${c.idx})`);
      }
      // ring touches: skip the toolbar (its settings opens a sheet) and FIRE (a lift fires a shell into the held battle,
      // harmless, but a gesture of its own: its pad is checked by the rule above and the drag receipt)
      let ringTapped = 0, ringHeard = 0;
      let touchId = 31;
      for (const c0 of controls) {
        if (/quick|mobile-chrome/.test(c0.name)) continue;
        const now = (await readControls(page)).find((c) => c.idx === c0.idx);
        if (!now) continue;
        const nowBoxes = (await readControls(page)).map((c) => ({ key: c.idx, drawn: c.drawn }));
        const d = now.drawn, h = touchHitRect(d);
        const cx = (d.left + d.right) / 2, cy = (d.top + d.bottom) / 2;
        const cand = [];
        for (const [ux, uy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [0.7, 0.7], [-0.7, 0.7], [0.7, -0.7], [-0.7, -0.7]]) {
          // halfway between the drawing's edge and the pad's edge along this direction
          const ex = ux ? ((ux > 0 ? d.right : d.left) + (ux > 0 ? h.right : h.left)) / 2 : cx;
          const ey = uy ? ((uy > 0 ? d.bottom : d.top) + (uy > 0 ? h.bottom : h.top)) / 2 : cy;
          if (ex < 2 || ey < 2 || ex > width - 2 || ey > height - 2) continue;
          if (nowBoxes.some((b) => ex >= b.drawn.left && ex <= b.drawn.right && ey >= b.drawn.top && ey <= b.drawn.bottom)) continue;
          if (resolveTouchTarget(ex, ey, nowBoxes) !== now.idx) continue;
          cand.push([ex, ey]);
        }
        if (!cand.length) continue;
        const [x, y] = cand[0];
        const before = await heard(page, now.idx);
        const scopedBefore = await page.evaluate(() => document.documentElement.hasAttribute('data-cot-scoped'));
        await tap(x, y, touchId++);
        ringTapped++;
        const got = (await heard(page, now.idx)) > before;
        if (got) ringHeard++;
        check(`${tag} ${now.name}: a touch ${Math.round(x - cx)},${Math.round(y - cy)} px off its centre, outside its drawing, reaches it`, got);
        if (/scope/.test(now.name)) {
          await sleep(400);
          const scopedAfter = await page.evaluate(() => document.documentElement.hasAttribute('data-cot-scoped'));
          check(`${tag} SCOPE: its ring touch scopes the view`, scopedAfter !== scopedBefore, `${scopedBefore} -> ${scopedAfter}`);
          if (scopedAfter) { await page.evaluate(() => window.__DEBUG.input.tapVirtual('sniperToggle')); await sleep(500); }
        }
      }
      check(`${tag}: ring touches made`, ringTapped >= 3, `${ringHeard}/${ringTapped} heard`);
      console.log(`${tag}: ${controls.length} controls, ring ${ringHeard}/${ringTapped}`);
      await page.screenshot({ path: `${out}/${name}-${mode}.png` });
    }
    await page.close();
  }
} finally {
  await browser.close().catch(() => {});
  await server.close().catch(() => {});
}
await writeFile(`${out}/report.json`, JSON.stringify({ root, results }, null, 2));
console.log(`${failed ? 'FAIL' : 'PASS'} touch-hit-areas: ${results.length - failed}/${results.length}`);
process.exit(failed ? 1 : 0);
