#!/usr/bin/env node
// mobile-controls-283: which way a touch look drag turns the view on the battle's touch layout, read from what is drawn.
//
// Kevin 2026-12-08: a swipe right turns the view right, on the battle's touch layout and on the phone controller alike
// (a trackpad's convention; docs/MOBILE-CONTROLS.md "Looking"). The receipt drives Chrome's real touch path (CDP
// Input.dispatchTouchEvent) on the aim pad and on the FIRE drag, and reads the turn from the drawn camera
// (tools/look-direction-pin.mjs): a right drag leaves the pinned world point to the left, an up drag leaves it lower.
// --control negates input.addVirtualAim in the page, the seam both surfaces end in, and must fail every check.
//
//   node tools/touch-look-direction.browser.mjs [--port=<n>] [--control] [--out=<dir>]
// Exit 0 when every drag turns the view the finger's way, 1 otherwise.
import { createServer } from 'vite';
import puppeteer from 'puppeteer';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { launchGuardedBrowser } from './browser-launch.mjs';
import { waitForBootLoaded } from './game-readiness.mjs';
import { beginSoloBattle } from './map-probe-runtime.mjs';
import { negateAimSeam, pinLook, rawLookSettings, readLook, rightTurnChecks, upLookCheck } from './look-direction-pin.mjs';

const arg = (name, fallback) => process.argv.find((v) => v.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback;
const CONTROL = process.argv.includes('--control');
const out = resolve(arg('out', '.qa-dev/touch-look-direction'));
const port = Number(arg('port', process.env.COT_CAPTURE_PREVIEW_PORT || 5791));
await mkdir(out, { recursive: true });

const server = await createServer({
  root: process.cwd(), logLevel: 'error',
  server: { port, strictPort: true, host: '127.0.0.1', hmr: false },
  optimizeDeps: { entries: ['index.html'], include: ['three'] },
});
await server.listen();
const browser = await launchGuardedBrowser(puppeteer, {
  headless: 'new', protocolTimeout: 360000,
  args: ['--use-gl=angle', '--enable-webgl', '--no-sandbox', '--disable-dev-shm-usage'],
}, { label: 'touch-look-direction' });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [];
let failed = 0;
const check = (name, ok, detail) => {
  results.push({ name, ok, detail });
  if (!ok) failed++;
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}: ${detail}`);
};

try {
  const page = await browser.newPage();
  await page.emulate({
    viewport: { width: 844, height: 390, isMobile: true, hasTouch: true, isLandscape: true, deviceScaleFactor: 1 },
    userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) AppleWebKit/605.1.15 Version/26.0 Mobile/15E148 Safari/604.1',
  });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const cdp = await page.createCDPSession();
  const touch = (type, points) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points });

  await page.goto(`http://127.0.0.1:${port}/?nosplash`, { waitUntil: 'domcontentloaded', timeout: 360000 });
  await waitForBootLoaded(page, { timeout: 360000 });
  await page.evaluate(() => window.__DEBUG.battleHold.set(true));
  await rawLookSettings(page);
  if (CONTROL) await negateAimSeam(page);
  await beginSoloBattle(page, { specId: 'm1a1_abrams_hc', mapId: 'verdant', settleMs: 0, timeoutMs: 360000 });
  await page.evaluate(() => { window.__DEBUG.game.preBattleS = 0; });
  await page.waitForSelector('.cot-touch.on', { timeout: 120000 });
  await sleep(1500);

  async function drag(from, dx, dy, id) {
    await touch('touchStart', [{ x: from.x, y: from.y, id }]);
    const steps = 12;
    for (let i = 1; i <= steps; i++) {
      await touch('touchMove', [{ x: from.x + dx * i / steps, y: from.y + dy * i / steps, id }]);
      await sleep(16);
    }
    await sleep(60);
    return async () => { await touch('touchEnd', []); };
  }
  async function centre(selector) {
    return page.evaluate((s) => {
      const r = document.querySelector(s)?.getBoundingClientRect();
      return r ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : null;
    }, selector);
  }

  const pad = await page.evaluate(() => {
    const r = document.querySelector('.cot-touch-aim .aimpad').getBoundingClientRect();
    return { x: r.left + r.width * 0.45, y: r.top + r.height * 0.45 };
  });
  for (const [surface, from, lift] of [['aim pad', pad, true], ['FIRE drag', null, false]]) {
    const start = from ?? await centre('.cot-touch .fire:not(.alt)');
    if (!start) { check(`${surface} present`, false, 'missing'); continue; }
    // horizontal
    await pinLook(page); const a0 = await readLook(page);
    const end = await drag(start, 140, 0, surface === 'aim pad' ? 21 : 22);
    await sleep(500);
    const a1 = await readLook(page);
    if (lift) await end(); else {
      // a FIRE drag lifted on its own button fires: cancel it by dragging to the cancel target first
      const c = await centre('.cot-touch .fire-cancel');
      if (c) await touch('touchMove', [{ x: c.x, y: c.y, id: 22 }]);
      await sleep(40); await end();
    }
    await sleep(400);
    rightTurnChecks(check, surface, a0, a1, 140);
    // vertical (aim pad only: the FIRE thumb's vertical drag is the same path)
    if (surface === 'aim pad') {
      await pinLook(page); const b0 = await readLook(page);
      const endV = await drag(start, 0, -70, 23);
      await sleep(500);
      const b1 = await readLook(page); await endV(); await sleep(300);
      upLookCheck(check, surface, b0, b1, 70);
    }
  }
  if (errors.length) check('no page errors', false, errors.slice(0, 3).join(' | '));
  await page.screenshot({ path: `${out}/after${CONTROL ? '-control' : ''}.png` });
} finally {
  await browser.close().catch(() => {});
  await server.close().catch(() => {});
}
await writeFile(`${out}/report${CONTROL ? '-control' : ''}.json`, JSON.stringify({ control: CONTROL, results }, null, 2));
console.log(`${failed ? 'FAIL' : 'PASS'} touch-look-direction${CONTROL ? ' (sign-flipped control)' : ''}: ${results.length - failed}/${results.length}`);
process.exit(failed ? 1 : 0);
