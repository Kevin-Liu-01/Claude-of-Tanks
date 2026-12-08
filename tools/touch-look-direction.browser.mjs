#!/usr/bin/env node
// mobile-controls-283: which way a touch look drag turns the view, read from what is drawn.
//
// Kevin 2026-12-08: "make it so that looking around actually follows the direction your finger swipes instead of
// reverse". The convention (docs/MOBILE-CONTROLS.md, src/ui/touchControls.ts touchLookDelta): on the battle's touch layout
// the finger is on the battlefield, so a look drag moves the battlefield with the finger. Drag right and the scene slides
// right under the finger (the view turns left); drag up and it slides up (the view tilts down). Before 283 it was the
// mouse's convention (the scene slid against the finger), measured on 17521871a4 as -99 px for a 140 px rightward drag.
//
// The receipt drives Chrome's real touch path (CDP Input.dispatchTouchEvent) on the aim pad and on the FIRE drag, then
// projects one fixed world point (the sight's point before the drag) through the drawn camera before and after: the point
// must travel with the finger, the way the frame shows it. --flip runs the same drags with Settings' "Swipe turns the
// camera" on (input touchDragCamera, the other convention, the one sign's other value) and must fail: the control.
//
//   node tools/touch-look-direction.browser.mjs [--port=<n>] [--flip] [--out=<dir>]
// Exit 0 when every drag moves the battlefield with the finger, 1 otherwise.
import { createServer } from 'vite';
import puppeteer from 'puppeteer';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { launchGuardedBrowser } from './browser-launch.mjs';
import { waitForBootLoaded } from './game-readiness.mjs';

const arg = (name, fallback) => process.argv.find((v) => v.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback;
const FLIP = process.argv.includes('--flip');
const out = resolve(arg('out', '.qa-dev/touch-look-direction'));
const port = Number(arg('port', process.env.COT_CAPTURE_PREVIEW_PORT || 5791));
await mkdir(out, { recursive: true });

const server = await createServer({
  root: process.cwd(), logLevel: 'error',
  server: { port, strictPort: true, host: '127.0.0.1' },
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
  await page.evaluate(async (flip) => {
    const D = window.__DEBUG;
    D.battleHold.set(true);
    // raw aim (no smoothing tail), invert-Y off: the receipt reads the convention; the control flips the one sign
    Object.assign(D.input.getSettings(), { aimSmoothing: 0, invertY: false, touchDragCamera: flip });
    await D.startBattle('m1a1_abrams_hc');
    D.game.preBattleS = 0;
  }, FLIP);
  await page.waitForFunction(() => window.__DEBUG.game.phase === 'battle' && document.querySelector('.cot-touch.on'),
    { timeout: 120000 });
  await sleep(1500);

  // The sight's world point now, held fixed, and where the drawn camera puts it on screen.
  const pin = () => page.evaluate(() => {
    const D = window.__DEBUG, cam = D.camera;
    const dir = new cam.position.constructor();
    cam.getWorldDirection(dir);
    const p = cam.position.clone().addScaledVector(dir, 80);
    window.__TLD = { x: p.x, y: p.y, z: p.z };
  });
  const read = () => page.evaluate(() => {
    const D = window.__DEBUG, cam = D.camera, w = window.__TLD;
    cam.updateMatrixWorld();
    const v = new cam.position.constructor(w.x, w.y, w.z).project(cam);
    return { sx: (v.x + 1) / 2 * innerWidth, sy: (1 - v.y) / 2 * innerHeight, turretYaw: D.game.player.state.turretYaw };
  });
  const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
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
    await pin(); const a0 = await read();
    const end = await drag(start, 140, 0, surface === 'aim pad' ? 21 : 22);
    await sleep(500);
    const a1 = await read();
    if (lift) await end(); else {
      // a FIRE drag lifted on its own button fires: cancel it by dragging to the cancel target first
      const c = await centre('.cot-touch .fire-cancel');
      if (c) await touch('touchMove', [{ x: c.x, y: c.y, id: 22 }]);
      await sleep(40); await end();
    }
    await sleep(400);
    const dsx = a1.sx - a0.sx, dyaw = wrap(a1.turretYaw - a0.turretYaw);
    check(`${surface}: finger right drags the battlefield right (the pinned point follows the finger)`, dsx > 20,
      `pinned point dx ${dsx.toFixed(1)} px for a 140 px drag`);
    check(`${surface}: the turret follows the view (yaw increases, screen-left)`, dyaw > 0.01, `turret dYaw ${dyaw.toFixed(4)} rad`);
    // vertical (aim pad only: the FIRE thumb's vertical drag is the same path)
    if (surface === 'aim pad') {
      await pin(); const b0 = await read();
      const endV = await drag(start, 0, -70, 23);
      await sleep(500);
      const b1 = await read(); await endV(); await sleep(300);
      const dsy = b1.sy - b0.sy;
      check(`${surface}: finger up drags the battlefield up (the pinned point follows the finger)`, dsy < -4,
        `pinned point dy ${dsy.toFixed(1)} px for a 70 px drag`);
    }
  }
  if (errors.length) check('no page errors', false, errors.slice(0, 3).join(' | '));
  await page.screenshot({ path: `${out}/after${FLIP ? '-flip' : ''}.png` });
} finally {
  await browser.close().catch(() => {});
  await server.close().catch(() => {});
}
await writeFile(`${out}/report${FLIP ? '-flip' : ''}.json`, JSON.stringify({ flip: FLIP, results }, null, 2));
console.log(`${failed ? 'FAIL' : 'PASS'} touch-look-direction${FLIP ? ' (flipped control)' : ''}: ${results.length - failed}/${results.length}`);
process.exit(failed ? 1 : 0);
