// mobile-controls-283: a paired phone controller in a solo tank battle, for the /pad receipts
// (tools/pad-look-direction.browser.mjs, tools/pad-hit-areas.browser.mjs).
//
// A dev server on `root`, an in-process pairing service (server/rooms/localPadService.ts, as tools/pad-e2e.browser.mjs
// pairs), a desktop page that connects a phone from Settings › Controls, an emulated iPhone that opens the QR's link and
// taps Start, then a solo battle through the shared entry (beginSoloBattle) with the first battle's controls guide
// skipped. `beforeBattle(desktop)` runs on the game page before the battle starts (the receipts' settings and controls).
import http from 'node:http';
import puppeteer from 'puppeteer';
import { createServer } from 'vite';
import { launchGuardedBrowser } from './browser-launch.mjs';
import { readinessExpression } from './game-readiness.mjs';
import { beginSoloBattle } from './map-probe-runtime.mjs';
import { PAD_PHONE_STATE } from './pad-states.mjs';
import { createLocalPadService } from '../server/rooms/localPadService.ts';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const PAD_PHONE_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';
export const padPhoneView = ({ width, height }) => ({ width, height, deviceScaleFactor: 3, isMobile: true, hasTouch: true, isLandscape: width > height });

export async function openPairedPad({ root, port, label, phone: firstView = { width: 844, height: 390 }, beforeBattle = async () => {},
  gameMode = 'standard', cacheDir, phoneStorage = {} }) {
  const errors = [];
  const padServer = http.createServer();
  const pads = createLocalPadService();
  padServer.on('upgrade', (request, socket, head) => { if (!pads.handleUpgrade(request, socket, head)) socket.destroy(); });
  await new Promise((done) => padServer.listen(0, '127.0.0.1', done));
  const padService = `ws://127.0.0.1:${padServer.address().port}`;
  let vite = null, browser = null, phoneBrowser = null;
  const close = async () => {
    await phoneBrowser?.close().catch(() => {});
    await browser?.close().catch(() => {});
    await vite?.close().catch(() => {});
    padServer.close();
  };
  let stage = 'vite';
  try {
    // (cacheDir: a tree read-only to the receipt keeps its own cache untouched)
    vite = await createServer({ root, ...(cacheDir ? { cacheDir } : {}), logLevel: 'error', server: { host: '127.0.0.1', port, strictPort: true, hmr: false } });
    await vite.listen();
    const origin = `http://127.0.0.1:${port}`;
    browser = await launchGuardedBrowser(puppeteer, { headless: true, timeout: 120_000, protocolTimeout: 600_000,
      args: ['--no-sandbox', '--disable-background-timer-throttling', '--disable-renderer-backgrounding',
        '--disable-backgrounding-occluded-windows', '--use-angle=metal', '--enable-gpu'] }, { label });
    const desktop = await browser.newPage();
    await desktop.setViewport({ width: 1280, height: 720 });
    desktop.on('pageerror', (e) => errors.push(`desktop: ${String(e).slice(0, 200)}`));
    await desktop.goto(`${origin}/?nosplash=1&tier=desktop&padService=${encodeURIComponent(padService)}`, { waitUntil: 'domcontentloaded', timeout: 300_000 });
    stage = 'the garage';
    await desktop.waitForFunction(readinessExpression('garage'), { timeout: 360_000, polling: 250 });
    const fresh = await desktop.evaluate(() => ({ invertY: window.__DEBUG.input.getSettings().invertY }));

    // Settings › Controls › Connect Phone, as a player pairs
    await desktop.evaluate(() => document.querySelector('.cot-gear')?.click());
    await desktop.waitForSelector('.cot-settings.open .cot-pad-action', { timeout: 60_000 });
    await desktop.evaluate(() => document.querySelector('.cot-settings.open .cot-pad-action')?.click());
    stage = 'the QR code';
    await desktop.waitForFunction(() => document.querySelector('.cot-pad-qr')?.dataset.url, { timeout: 180_000 });
    const code = (await desktop.evaluate(() => document.querySelector('.cot-pad-qr').dataset.url)).slice(-6);

    // the phone draws no WebGL: a browser of its own, without the GPU
    phoneBrowser = await launchGuardedBrowser(puppeteer, { headless: true, timeout: 120_000, protocolTimeout: 300_000,
      args: ['--no-sandbox', '--disable-gpu', '--disable-background-timer-throttling', '--disable-renderer-backgrounding'] }, { label: `${label}-phone` });
    const phone = await phoneBrowser.newPage();
    phone.on('pageerror', (e) => errors.push(`phone: ${String(e).slice(0, 200)}`));
    await phone.emulate({ userAgent: PAD_PHONE_UA, viewport: padPhoneView(firstView) });
    // the phone's own settings before it loads (mobile-controls-283: the deck place on trial, cot.pad.deckTrial)
    if (Object.keys(phoneStorage).length) {
      await phone.evaluateOnNewDocument((items) => { for (const [k, v] of Object.entries(items)) localStorage.setItem(k, v); }, phoneStorage);
    }
    await phone.goto(`${origin}/pad?padService=${encodeURIComponent(padService)}#${code}`, { waitUntil: 'domcontentloaded', timeout: 300_000 });
    await phone.waitForSelector('.pad-form button[type="submit"]', { timeout: 240_000 });
    await phone.tap('.pad-form button[type="submit"]');
    stage = 'the phone going live';
    await phone.waitForFunction((live) => window.__COT_PAD_PHONE?.state === live, { timeout: 180_000 }, PAD_PHONE_STATE.live);

    // a solo battle on the game screen, through the shared entry
    await desktop.keyboard.press('Escape');
    await desktop.waitForFunction(() => !document.querySelector('.cot-settings.open'), { timeout: 10_000 });
    await desktop.evaluate(() => window.__DEBUG.battleHold.set(true));
    await beforeBattle(desktop);
    stage = 'the solo battle';
    await beginSoloBattle(desktop, { specId: 'm1a1_abrams_hc', mapId: 'verdant', gameMode, settleMs: 0, timeoutMs: 360_000 });
    await desktop.evaluate(() => { window.__DEBUG.game.preBattleS = 0; });
    await phone.waitForSelector('.pad-shell[aria-pressed="true"]', { timeout: 30_000 });
    await sleep(1500);
    // the first battle's controls guide: Skip it (a thumb works through it, but the receipts want a clear panel)
    if (await phone.evaluate(() => !document.querySelector('.pad-tour')?.hidden)) await phone.tap('.pad-tour-skip').catch(() => {});
    await sleep(500);
    return { desktop, phone, fresh, errors, close };
  } catch (error) {
    await close();
    // which wait ran out: the stack alone names only puppeteer's frames
    if (error instanceof Error) error.message = `pairing stopped at ${stage}: ${error.message}`;
    throw error;
  }
}

/** Options › Flip on the phone, the player's own switch. */
export async function togglePadFlip(phone) {
  await phone.tap('[data-menu]');
  await phone.waitForSelector('.pad-opts[open] [data-flip]', { timeout: 10_000 });
  await phone.tap('.pad-opts [data-flip]');
  await phone.keyboard.press('Escape');
  await phone.waitForFunction(() => !document.querySelector('.pad-opts[open]'), { timeout: 10_000 });
}
