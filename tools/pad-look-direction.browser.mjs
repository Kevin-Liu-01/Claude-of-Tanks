#!/usr/bin/env node
// mobile-controls-283: which way a drag on the phone controller's sight (/pad) turns the game screen's view, read from
// the game screen's drawn frame.
//
// Kevin 2026-12-08: a swipe right turns the view right, on the phone controller and on the battle's touch layout alike
// (a trackpad's convention; docs/MOBILE-CONTROLS.md "Looking"). A desktop page and an emulated phone pair through an
// in-process pairing service (server/rooms/localPadService.ts, as tools/pad-e2e.browser.mjs does), a solo battle starts,
// and real touches drag the phone's sight. Each drag runs in the frame's own axes as the phone draws it, read from the
// frame's CSS transform, so a phone held sideways drags the way its player sees "right" and "up". It runs three ways:
// a landscape page (no turn), a portrait page turned a quarter (rotation lock, the default way), and the same with
// Options › Flip (the other quarter). The game screen's view is read through tools/look-direction-pin.mjs. It also reads
// invert-Y's default on a fresh game, which the pad's vertical drag goes through.
// --control negates input.addVirtualAim in the game page, the seam the pad and the touch kit share, and must fail every
// direction check.
//
//   node tools/pad-look-direction.browser.mjs [--port=<n>] [--control] [--out=<dir>]
// Exit 0 when every drag turns the view the finger's way, 1 otherwise.
import http from 'node:http';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import puppeteer from 'puppeteer';
import { createServer } from 'vite';
import { launchGuardedBrowser } from './browser-launch.mjs';
import { readinessExpression } from './game-readiness.mjs';
import { beginSoloBattle } from './map-probe-runtime.mjs';
import { PAD_PHONE_STATE } from './pad-states.mjs';
import { negateAimSeam, pinLook, rawLookSettings, readLook, rightTurnChecks, upLookCheck } from './look-direction-pin.mjs';
import { createLocalPadService } from '../server/rooms/localPadService.ts';

const root = resolve(new URL('..', import.meta.url).pathname);
const arg = (name, fallback) => process.argv.find((v) => v.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback;
const CONTROL = process.argv.includes('--control');
const out = resolve(arg('out', '.qa-dev/pad-look-direction'));
const port = Number(arg('port', process.env.COT_CAPTURE_PREVIEW_PORT || 5792));
await mkdir(out, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [];
const check = (name, ok, detail = '', direction = true) => {
  results.push({ name, ok: !!ok, detail, direction });
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? `: ${detail}` : ''}`);
};

// The three ways a phone shows the controller: [label, viewport, flip].
const CASES = [
  ['landscape', { width: 844, height: 390 }, false, 0],
  ['portrait, turned a quarter', { width: 390, height: 844 }, false, 90],
  ['portrait, Flip', { width: 390, height: 844 }, true, 270],
];

const padServer = http.createServer();
const pads = createLocalPadService();
padServer.on('upgrade', (request, socket, head) => { if (!pads.handleUpgrade(request, socket, head)) socket.destroy(); });
await new Promise((done) => padServer.listen(0, '127.0.0.1', done));
const padService = `ws://127.0.0.1:${padServer.address().port}`;

let vite = null, browser = null, phoneBrowser = null;
try {
  vite = await createServer({ root, logLevel: 'error', server: { host: '127.0.0.1', port, strictPort: true, hmr: false } });
  await vite.listen();
  const origin = `http://127.0.0.1:${port}`;
  browser = await launchGuardedBrowser(puppeteer, { headless: true, timeout: 120_000, protocolTimeout: 600_000,
    args: ['--no-sandbox', '--disable-background-timer-throttling', '--disable-renderer-backgrounding',
      '--disable-backgrounding-occluded-windows', '--use-angle=metal', '--enable-gpu'] }, { label: 'pad-look-direction' });
  const desktop = await browser.newPage();
  await desktop.setViewport({ width: 1280, height: 720 });
  const errors = [];
  desktop.on('pageerror', (e) => errors.push(`desktop: ${String(e).slice(0, 200)}`));
  await desktop.goto(`${origin}/?nosplash=1&tier=desktop&padService=${encodeURIComponent(padService)}`, { waitUntil: 'domcontentloaded', timeout: 300_000 });
  await desktop.waitForFunction(readinessExpression('garage'), { timeout: 360_000, polling: 250 });
  const invertDefault = await desktop.evaluate(() => window.__DEBUG.input.getSettings().invertY);
  check('a fresh game has invert-Y off (the pad\'s vertical drag goes through it)', invertDefault === false, `invertY ${invertDefault}`, false);

  // Settings › Controls › Connect Phone, as a player pairs
  await desktop.evaluate(() => document.querySelector('.cot-gear')?.click());
  await desktop.waitForSelector('.cot-settings.open .cot-pad-action', { timeout: 60_000 });
  await desktop.evaluate(() => document.querySelector('.cot-settings.open .cot-pad-action')?.click());
  await desktop.waitForFunction(() => document.querySelector('.cot-pad-qr')?.dataset.url, { timeout: 60_000 });
  const code = (await desktop.evaluate(() => document.querySelector('.cot-pad-qr').dataset.url)).slice(-6);

  // the phone draws no WebGL: a browser of its own, without the GPU
  phoneBrowser = await launchGuardedBrowser(puppeteer, { headless: true, timeout: 120_000, protocolTimeout: 300_000,
    args: ['--no-sandbox', '--disable-gpu', '--disable-background-timer-throttling', '--disable-renderer-backgrounding'] }, { label: 'pad-look-direction-phone' });
  const phone = await phoneBrowser.newPage();
  phone.on('pageerror', (e) => errors.push(`phone: ${String(e).slice(0, 200)}`));
  const phoneView = ({ width, height }) => ({ width, height, deviceScaleFactor: 3, isMobile: true, hasTouch: true, isLandscape: width > height });
  await phone.emulate({
    userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1',
    viewport: phoneView(CASES[0][1]),
  });
  await phone.goto(`${origin}/pad?padService=${encodeURIComponent(padService)}#${code}`, { waitUntil: 'domcontentloaded', timeout: 300_000 });
  await phone.waitForSelector('.pad-form button[type="submit"]', { timeout: 240_000 });
  await phone.tap('.pad-form button[type="submit"]');
  await phone.waitForFunction((live) => window.__COT_PAD_PHONE?.state === live, { timeout: 60_000 }, PAD_PHONE_STATE.live);

  // a solo battle on the game screen, through the shared entry
  await desktop.keyboard.press('Escape');
  await desktop.waitForFunction(() => !document.querySelector('.cot-settings.open'), { timeout: 10_000 });
  await desktop.evaluate(() => window.__DEBUG.battleHold.set(true));
  await rawLookSettings(desktop);
  if (CONTROL) await negateAimSeam(desktop);
  await beginSoloBattle(desktop, { specId: 'm1a1_abrams_hc', mapId: 'verdant', settleMs: 0, timeoutMs: 360_000 });
  await desktop.evaluate(() => { window.__DEBUG.game.preBattleS = 0; });
  await phone.waitForSelector('.pad-shell[aria-pressed="true"]', { timeout: 30_000 });
  await sleep(1500);
  // the first battle's controls guide: Skip it (a thumb works through it, but the receipt wants a clear sight)
  if (await phone.evaluate(() => !document.querySelector('.pad-tour')?.hidden)) await phone.tap('.pad-tour-skip').catch(() => {});
  await sleep(500);

  let flipped = false;
  for (const [label, viewport, flip, turnWant] of CASES) {
    await phone.setViewport(phoneView(viewport));
    if (flip !== flipped) {
      // Options › Flip, the player's own switch
      await phone.tap('[data-menu]');
      await phone.waitForSelector('.pad-opts[open] [data-flip]', { timeout: 10_000 });
      await phone.tap('.pad-opts [data-flip]');
      await phone.keyboard.press('Escape');
      await phone.waitForFunction(() => !document.querySelector('.pad-opts[open]'), { timeout: 10_000 });
      flipped = flip;
    }
    await sleep(800);
    // the frame's own axes on the viewport, from the transform the page draws it with
    const frame = await phone.evaluate(() => {
      const el = document.querySelector('.pad[data-frame]');
      const m = new DOMMatrix(getComputedStyle(el).transform);
      const len = Math.hypot(m.a, m.b) || 1;
      const r = document.querySelector('.pad-aim').getBoundingClientRect();
      return { right: [m.a / len, m.b / len], down: [m.c / len, m.d / len], aim: { x: r.left + r.width / 2, y: r.top + r.height / 2 },
        turn: Math.round(((Math.atan2(m.b, m.a) * 180 / Math.PI) + 360) % 360) };
    });
    check(`${label}: the frame is turned ${turnWant}°`, frame.turn === turnWant, `drawn at ${frame.turn}°`, false);
    const drag = async (vx, vy, px) => {
      // slow (2 px a move, under the sight's speed curve) and centred on the sight
      const sx = frame.aim.x - vx * px / 2, sy = frame.aim.y - vy * px / 2;
      await phone.touchscreen.touchStart(sx, sy);
      const steps = Math.round(px / 2);
      for (let i = 1; i <= steps; i++) { await phone.touchscreen.touchMove(sx + vx * px * i / steps, sy + vy * px * i / steps); await sleep(25); }
      await sleep(600);
      return async () => { await phone.touchscreen.touchEnd(); await sleep(400); };
    };
    await pinLook(desktop); const a0 = await readLook(desktop);
    let lift = await drag(frame.right[0], frame.right[1], 100);
    const a1 = await readLook(desktop); await lift();
    rightTurnChecks(check, `/pad ${label}`, a0, a1, 100);
    await pinLook(desktop); const b0 = await readLook(desktop);
    lift = await drag(-frame.down[0], -frame.down[1], 60);
    const b1 = await readLook(desktop); await lift();
    upLookCheck(check, `/pad ${label}`, b0, b1, 60);
    const tag = label.replace(/[^a-z]+/g, '-');
    await phone.screenshot({ path: `${out}/phone-${tag}${CONTROL ? '-control' : ''}.png` });
    await desktop.screenshot({ path: `${out}/screen-${tag}${CONTROL ? '-control' : ''}.png` });
  }
  if (errors.length) check('no page errors', false, errors.slice(0, 3).join(' | '), false);
} catch (error) {
  check('the run finished', false, String(error?.stack ?? error).slice(0, 400), false);
} finally {
  await phoneBrowser?.close().catch(() => {});
  await browser?.close().catch(() => {});
  await vite?.close().catch(() => {});
  padServer.close();
}
await writeFile(`${out}/report${CONTROL ? '-control' : ''}.json`, JSON.stringify({ control: CONTROL, results }, null, 2));
const dir = results.filter((r) => r.direction);
const failed = results.filter((r) => !r.ok).length;
console.log(`direction checks: ${dir.filter((r) => r.ok).length}/${dir.length}`);
console.log(`${failed ? 'FAIL' : 'PASS'} pad-look-direction${CONTROL ? ' (sign-flipped control)' : ''}: ${results.length - failed}/${results.length}`);
process.exit(failed ? 1 : 0);
