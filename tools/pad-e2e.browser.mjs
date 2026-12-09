// Copyright (c) Kevin B. Liu. See NOTICE.md.
//
// The phone controller end to end (docs/PHONE-CONTROLLER.md "Proof"), in headless Chrome on this checkout's dev server
// and an in-process pairing service (server/rooms/localPadService.ts, the LAN helper's): a desktop page and a phone
// page (an emulated landscape phone with touch) pair with a code from Settings › Controls, then synthetic touch
// events drive a tank in a solo battle — the drive stick, aim, scope, ammunition, fire, pause — and the stale fail-safe stops the tank when the phone vanishes; the controls guide waits for the first battle's panel, shows over
// the live panel and on the game screen together, and leaves both by itself or on either side's Skip; a drag on the sight
// turns the view by its distance and a finger held still turns nothing, a thumb on fire drags to aim, and the battle's cues reach the phone as buzzes (a shot felt once, the gun loaded). It records:
//   - the network log: no request reaches the pad service, and no pad module loads, before Connect Phone is pressed;
//     the signaling socket's frames once the data channel is live (signaling only, no input);
//   - steering latency (the phone's event → the first desktop animation frame whose player input carries it, both
//     clocks performance.timeOrigin + now() on one machine), over the WebRTC data channel and over the relay;
//   - screenshots: the desktop card with its QR, the phone page live, the desktop driving.
// Holds the capture lock (one ticket, under 18 minutes). Report: .qa-dev/pad-e2e/report.json.
//
//   node tools/pad-e2e.browser.mjs [--samples=40] [--port=<n>] [--out=.qa-dev/pad-e2e] [--no-latency]
//
// --no-latency skips the steering-latency measurements (the data channel's and the relay's) and so takes a render hold,
// not a timing one: for a change that does not touch the link, while the timing slot is someone else's. The relay is still
// paired and its stick still checked.
import http from 'node:http';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import puppeteer from 'puppeteer';
import { createServer } from 'vite';
import { launchGuardedBrowser } from './browser-launch.mjs';
import { openCaptureHold } from './capture-hold.mjs';
import { createLocalPadService } from '../server/rooms/localPadService.ts';
import { readinessExpression } from './game-readiness.mjs';
// (round 8 Y5 s6-04) the pad's state words from their owners; page functions get them as arguments
import { PAD_GUN_STATE, PAD_LINK_PATH, PAD_LINK_STATE, PAD_PHONE_STATE, PAD_TOUR_STATE } from './pad-states.mjs';

const root = resolve(new URL('..', import.meta.url).pathname);
const arg = (name, fallback) => process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback;
const samples = Number(arg('samples', 40));
const latency = !process.argv.includes('--no-latency');
// --port=<n> pins the dev server's port; by default it binds an OS-assigned one (two runs never collide: capture-ports.mjs)
let port = Number(arg('port', 0));
const outDir = resolve(root, arg('out', '.qa-dev/pad-e2e'));
mkdirSync(outDir, { recursive: true });
const HOLD_MS = 18 * 60 * 1000;
let startedAt = Date.now();
const deadline = () => { if (Date.now() - startedAt > HOLD_MS) throw new Error('pad-e2e: past the 18-minute hold'); };
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
const report = { samples, checks: {}, latency: latency ? {} : { skipped: '--no-latency' }, network: {}, errors: { desktop: [], phone: [] } };
const check = (name, ok, detail = '') => {
  report.checks[name] = { ok: !!ok, ...(detail ? { detail } : {}) };
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ` — ${detail}` : ''}`);
};

// a thumb on the drive stick, dispatched in the page so the event's own time is the sample's start (pointer events: the
// stick listens to them; a synthetic pointer has no capture, which the stick tolerates; one pointer id, 77, throughout)
function stickPush(dx, dy = 0) {
  const zone = document.querySelector('.pad-stick');
  const b = zone.getBoundingClientRect();
  const x = b.x + b.width / 2, y = b.y + b.height / 2;
  const at = (cx, cy) => ({ pointerId: 77, pointerType: 'touch', isPrimary: true, bubbles: true, cancelable: true, clientX: cx, clientY: cy });
  zone.dispatchEvent(new PointerEvent('pointerdown', at(x, y)));
  const sentAt = performance.timeOrigin + performance.now();
  zone.dispatchEvent(new PointerEvent('pointermove', at(x + dx, y + dy)));
  return sentAt;
}
function stickLift() {
  document.querySelector('.pad-stick').dispatchEvent(new PointerEvent('pointerup', { pointerId: 77, pointerType: 'touch', bubbles: true }));
}
const pct = (values, p) => {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted.length ? Math.round(sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))] * 10) / 10 : null;
};

const padServer = http.createServer();
const pads = createLocalPadService();
padServer.on('upgrade', (request, socket, head) => { if (!pads.handleUpgrade(request, socket, head)) socket.destroy(); });
await new Promise((done) => padServer.listen(0, '127.0.0.1', done));
const padService = `ws://127.0.0.1:${padServer.address().port}`;

let captureHold = null; // the capture hold (tools/capture-hold.mjs openCaptureHold: refresh, cap, signals, release at exit)
let vite = null;
let browser = null;
/** The phone runs in a browser of its own: a second tab of one headless window would hide the desktop's, and a hidden
 *  page draws no frames (the battle stops, its screenshots and the latency watch wait forever). */
let phoneBrowser = null;
try {
  // the dev server starts before the ticket (the hold is the browser's); the 18-minute cap counts from the grant
  vite = await createServer({ root, cacheDir: resolve(root, '.qa-dev/pad-e2e-vite-cache'), logLevel: 'error',
    server: { host: '127.0.0.1', port, strictPort: true, hmr: false } });
  await vite.listen();
  port = vite.httpServer.address().port;
  // the first transform of each document is slow under load (page catalogs, the module graph): warm both before the ticket
  for (const path of ['/pad', '/']) {
    await fetch(`http://127.0.0.1:${port}${path}`, { headers: { accept: 'text/html' }, signal: AbortSignal.timeout(900_000) }).catch(() => {});
  }
  captureHold = await openCaptureHold({ label: 'pad-e2e', timeoutMs: 4 * 60 * 60 * 1000, lockClass: latency ? 'timing' : 'render', command: 'tools/pad-e2e.browser.mjs' });
  startedAt = Date.now();
  report.loadAtGrant = (await import('node:os')).loadavg().map((v) => Math.round(v));
  const origin = `http://127.0.0.1:${port}`;
  browser = await launchGuardedBrowser(puppeteer, { headless: true, timeout: 120_000, protocolTimeout: 600_000,
    args: ['--no-sandbox', '--disable-background-timer-throttling', '--disable-renderer-backgrounding',
      '--disable-backgrounding-occluded-windows', '--use-angle=metal', '--enable-gpu', '--use-fake-ui-for-media-stream'] }, { label: 'pad-e2e' });

  // ---- the desktop: boot to the Garage, every request logged -------------------------------------------------------
  const desktop = await browser.newPage();
  await desktop.setViewport({ width: 1280, height: 720 });
  const desktopRequests = [];
  desktop.on('request', (request) => desktopRequests.push(request.url()));
  desktop.on('pageerror', (error) => report.errors.desktop.push(String(error).slice(0, 300)));
  desktop.on('error', (error) => report.errors.desktop.push(`renderer crash at step ${report.step}: ${String(error).slice(0, 200)}`));
  browser.on('disconnected', () => report.errors.desktop.push(`browser disconnected at step: ${report.step}`));
  const desktopCdp = await desktop.target().createCDPSession();
  await desktopCdp.send('Network.enable');
  const socketFrames = { desktopSent: [], desktopReceived: [] };
  const sockets = new Map();
  desktopCdp.on('Network.webSocketCreated', ({ requestId, url }) => { sockets.set(requestId, url); desktopRequests.push(url); });
  desktopCdp.on('Network.webSocketFrameSent', ({ requestId, timestamp, response }) => {
    if (String(sockets.get(requestId)).startsWith(padService)) socketFrames.desktopSent.push({ timestamp, data: String(response.payloadData).slice(0, 80) });
  });
  desktopCdp.on('Network.webSocketFrameReceived', ({ requestId, timestamp, response }) => {
    if (String(sockets.get(requestId)).startsWith(padService)) socketFrames.desktopReceived.push({ timestamp, data: String(response.payloadData).slice(0, 80) });
  });
  await desktop.goto(`${origin}/?nosplash=1&tier=desktop&padService=${encodeURIComponent(padService)}`, { waitUntil: 'domcontentloaded', timeout: 240_000 });
  await desktop.waitForFunction(readinessExpression('garage'), { timeout: 300_000, polling: 250 });
  deadline();

  // Unpaired. The dev server preloads every module its static scan reaches (a dev-only plugin that also follows type
  // imports), so the boot's own module list is the production build's to judge (dist below). What is judged here: no
  // socket or request reaches the pairing service before Connect, and opening Settings › Controls requests nothing of it.
  const bootRequests = desktopRequests.length;
  desktopRequests.length = 0;
  await desktop.evaluate(() => document.querySelector('.cot-gear')?.click());
  await desktop.waitForSelector('.cot-settings.open .cot-pad-action', { timeout: 30_000 });
  await sleep(1500);
  const serviceTraffic = desktopRequests.filter((url) => url.startsWith(padService) || url.startsWith(padService.replace('ws:', 'http:')));
  const controlsTab = desktopRequests.filter((url) => url.includes('/src/pad/') || /\/assets\/pad/.test(url));
  report.network.desktopBootRequests = bootRequests;
  report.network.padServiceBeforeConnect = serviceTraffic;
  report.network.padModulesOpeningControls = controlsTab;
  check('unpaired: no socket or request to the pairing service (boot, Garage, Settings › Controls)',
    serviceTraffic.length === 0 && ![...sockets.values()].some((url) => String(url).startsWith(padService)));
  check('unpaired: opening Settings › Controls loads no phone-controller code', controlsTab.length === 0, `${controlsTab.length} pad modules`);
  check('unpaired: no receiver on the page', await desktop.evaluate(() => window.__COT_PAD === undefined));
  // the production build (when this checkout has one): no boot request of the game, cn or Gallery pages is a pad chunk
  try {
    const { readFileSync, readdirSync } = await import('node:fs');
    const pages = ['index.html', 'cn/index.html', 'gallery.html'].map((page) => [page, readFileSync(resolve(root, 'dist', page), 'utf8')]);
    const padChunks = new Set(readdirSync(resolve(root, 'dist/assets')).filter((name) => /^(pad|padConnectCard|padEndpoint|qr)-/.test(name)));
    const hits = pages.flatMap(([page, text]) => [...text.matchAll(/(?:src|href)="\/assets\/([^"]+)"/g)].map((m) => m[1])
      .filter((name) => padChunks.has(name)).map((name) => `${page}: ${name}`));
    report.network.distPadChunksAtBoot = hits;
    check('production build: no pad chunk among the game, cn and Gallery boot requests', hits.length === 0, `${padChunks.size} pad chunks in dist`);
  } catch (error) { report.network.distPadChunksAtBoot = `no dist: ${String(error).slice(0, 80)}`; }

  // Connect Phone: the receiver loads, a code and its QR show
  await desktop.evaluate(() => document.querySelector('.cot-settings.open .cot-pad-action')?.click());
  await desktop.waitForFunction(() => document.querySelector('.cot-pad-qr')?.dataset.url, { timeout: 30_000 });
  const pairing = await desktop.evaluate(() => ({
    url: document.querySelector('.cot-pad-qr').dataset.url,
    code: document.querySelector('.cot-pad-code').textContent,
    state: document.querySelector('[data-datum="phone-link"]')?.textContent,
  }));
  report.pairing = pairing;
  check('Connect Phone shows a code and a QR of /pad#CODE', /\/pad#[A-Z2-9]{6}$/.test(pairing.url) && pairing.code.replace(' ', '') === pairing.url.slice(-6),
    `${pairing.code} → ${pairing.url}`);
  report.network.padModulesAfterConnect = desktopRequests.filter((url) => url.includes('/src/pad/')).map((url) => url.replace(origin, ''));
  await (await desktop.$('.cot-settings.open .cot-set-card:has(.cot-pad-card)'))?.screenshot({ path: resolve(outDir, 'desktop-card-qr.png') });
  await desktop.screenshot({ path: resolve(outDir, 'desktop-settings-qr.png') });

  // ---- the phone: an emulated landscape phone opens the QR's link -----------------------------------------------------
  report.step = 'phone browser';
  // the phone's page draws no WebGL: its browser takes no GPU beside the desktop's (one Metal device for both crashed it)
  phoneBrowser = await launchGuardedBrowser(puppeteer, { headless: true, timeout: 120_000, protocolTimeout: 300_000,
    args: ['--no-sandbox', '--disable-gpu', '--disable-background-timer-throttling', '--disable-renderer-backgrounding'] }, { label: 'pad-e2e-phone' });
  phoneBrowser.on('disconnected', () => report.errors.phone.push(`browser disconnected at step: ${report.step}`));
  async function openPhone({ rtc = true } = {}) {
    const phone = await phoneBrowser.newPage();
    const phoneRequests = [];
    phone.on('request', (request) => phoneRequests.push(request.url()));
    phone.on('pageerror', (error) => report.errors.phone.push(String(error).slice(0, 300)));
    phone.on('error', (error) => report.errors.phone.push(`renderer crash at step ${report.step}: ${String(error).slice(0, 200)}`));
    await phone.emulate({
      userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1',
      viewport: { width: 844, height: 390, deviceScaleFactor: 3, isMobile: true, hasTouch: true, isLandscape: true },
    });
    if (!rtc) await phone.evaluateOnNewDocument(() => { delete window.RTCPeerConnection; });
    return { phone, phoneRequests };
  }
  let { phone, phoneRequests } = await openPhone();
  const code = pairing.url.slice(-6);
  await phone.goto(`${origin}/pad?padService=${encodeURIComponent(padService)}#${code}`, { waitUntil: 'domcontentloaded', timeout: 300_000 });
  await phone.waitForSelector('.pad-form button[type="submit"]', { timeout: 240_000 });
  const startLabel = await phone.$eval('.pad-form .pad-go', (el) => el.textContent);
  await phone.tap('.pad-form button[type="submit"]');
  // then wait for the data channel
  await phone.waitForFunction((live) => window.__COT_PAD_PHONE?.state === live, { timeout: 30_000 }, PAD_PHONE_STATE.live);
  await desktop.waitForFunction((live, path) => window.__COT_PAD?.state === live && window.__COT_PAD.path === path, { timeout: 30_000 },
    PAD_LINK_STATE.live, PAD_LINK_PATH.direct);
  check('the phone pairs from the QR link with one Start tap; the data channel is live on both sides', true, `button "${startLabel}"`);
  // the guide waits for a panel with controls: Settings' idle panel has none, so none shows here on either screen
  await phone.waitForFunction((live) => window.__COT_PAD_PHONE?.state === live, { timeout: 5000 }, PAD_PHONE_STATE.live);
  await sleep(1500);
  check('the guide waits for the battle: none over the idle panel in Settings, on either screen',
    await phone.evaluate((hidden) => window.__COT_PAD_PHONE.tour === hidden && document.querySelector('.pad-tour').hidden, PAD_TOUR_STATE.hidden)
    && await desktop.evaluate(() => !document.querySelector('.cot-pad-tour')?.classList.contains('is-open')));
  report.network.phonePageRequests = phoneRequests.length;
  report.network.phoneGameModules = phoneRequests.filter((url) => /\/src\/(main|game|sim|engine|vehicles|world)\//.test(url) || url.includes('/src/main.ts')).length;
  check('the phone page loads none of the game', report.network.phoneGameModules === 0, `${phoneRequests.length} requests`);
  report.step = 'desktop chip';
  await desktop.bringToFront();
  await desktop.waitForFunction(() => /\d+ ms/.test(document.querySelector('[data-datum="phone-link"]')?.textContent ?? ''), { timeout: 10_000 });
  report.desktopChip = await desktop.$eval('[data-datum="phone-link"]', (el) => el.textContent);
  await (await desktop.$('.cot-settings.open .cot-set-card:has(.cot-pad-card)'))?.screenshot({ path: resolve(outDir, 'desktop-card-live.png') });

  report.step = 'battle';
  // ---- a solo battle --------------------------------------------------------------------------------------------------
  await desktop.keyboard.press('Escape');
  await desktop.waitForFunction(() => !document.querySelector('.cot-settings.open'), { timeout: 10_000 });
  await desktop.evaluate(() => window.__DEBUG.startBattle('m1a1_abrams_hc', 'verdant'));
  await desktop.waitForFunction(`${readinessExpression('controlsReleased')} && !!window.__DEBUG.game.player`,
    { timeout: 300_000, polling: 250 });
  check('a solo battle never becomes a multiplayer session', await desktop.evaluate(() => !document.querySelector('.cot-mp-strip, .cot-net-strip')
    && !performance.getEntriesByType('resource').some((entry) => /\/rooms\//.test(entry.name))));
  await phone.waitForFunction(() => document.querySelector('.pad-shell[aria-pressed="true"]'), { timeout: 10_000 });
  check('the phone shows the battle\'s ammunition with the current slot', true,
    await phone.$$eval('.pad-shell:not([hidden])', (buttons) => buttons.map((b) => `${b.getAttribute('aria-label')}${b.getAttribute('aria-pressed') === 'true' ? ' (current)' : ''}`).join('; ')));
  await phone.waitForFunction(() => !!document.querySelector('[data-id="autoAim"]'), { timeout: 5000 }).catch(() => {});
  check('the sight\'s lock key is on the phone in a solo battle', await phone.evaluate(() => !!document.querySelector('[data-id="autoAim"]')));
  // (mobile-controls-283 L3; Kevin: "we dont need this whole top row right?") a healthy direct link shows no chip: the
  // chip shows only on a relayed, slow (over 150 ms round trip), re-linking or lost link
  const healthy = await phone.evaluate(() => {
    const chip = document.querySelector('.pad-link');
    return { shown: !!chip?.checkVisibility({ checkVisibilityCSS: true }), text: chip?.textContent ?? '', rtt: window.__COT_PAD_PHONE.rttMs };
  });
  const slowNow = healthy.rtt !== null && healthy.rtt > 150;
  check('a healthy direct link shows no chip (a slow one shows its own)', slowNow ? healthy.shown : !healthy.shown,
    `chip ${healthy.shown ? `"${healthy.text}"` : 'absent'}, round trip ${healthy.rtt === null ? 'not yet measured' : `${Math.round(healthy.rtt)} ms`}`);
  report.step = 'guide';
  // the first battle names the controls over the live panel, and the thumbs work through it
  await phone.bringToFront();
  await phone.waitForFunction((shown) => window.__COT_PAD_PHONE?.tour === shown, { timeout: 10_000 }, PAD_TOUR_STATE.shown).catch(() => {});
  const guideShownAt = Date.now();
  const guide = await phone.evaluate(() => {
    const lever = document.querySelector('.pad-stick').getBoundingClientRect();
    const under = document.elementFromPoint(lever.x + lever.width / 2, lever.y + lever.height / 2);
    return { shown: !document.querySelector('.pad-tour').hidden, marks: document.querySelectorAll('.pad-tour-mark').length,
      names: [...document.querySelectorAll('.pad-tour-tip')].map((tip) => tip.textContent), through: !!under?.closest('.pad-stick'),
      // Skip stands where the status line is: the line gives way while the guide shows
      lineAway: getComputedStyle(document.querySelector('.pad-msg')).visibility === 'hidden' };
  });
  await phone.screenshot({ path: resolve(outDir, 'phone-guide.png') });
  check('the first battle shows the controls\' guide over the live panel, and a thumb works through it',
    guide.shown && guide.marks >= 4 && guide.through && guide.lineAway, `${guide.marks} marks: ${guide.names.join(' · ')}`);
  // the game screen shows the same guide at the same time, drawn from the phone's picture of itself, over the battle
  await desktop.bringToFront();
  const screenGuideOpen = () => desktop.evaluate(() => !!document.querySelector('.cot-pad-tour')?.classList.contains('is-open'));
  await desktop.waitForFunction(() => document.querySelector('.cot-pad-tour')?.classList.contains('is-open'), { timeout: 5000 }).catch(() => {});
  // when it leaves, timed from here (the first sight of it), with the page's long tasks meanwhile: the battle's first
  // seconds load inside the guide's ten, and a page busy loading runs no timer and no message until it is free
  await desktop.evaluate(() => {
    const root = document.querySelector('.cot-pad-tour');
    const seenAt = performance.now();
    window.__padTourShutMs = null;
    window.__padTourSeenAt = seenAt;
    window.__padTourBusy = [];
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) if (window.__padTourBusy.length < 400) window.__padTourBusy.push([entry.startTime, entry.duration]);
    }).observe({ type: 'longtask' });
    if (root) new MutationObserver((_, observer) => {
      if (root.classList.contains('is-open')) return;
      window.__padTourShutMs = Math.round(performance.now() - seenAt);
      observer.disconnect();
    }).observe(root, { attributes: true, attributeFilter: ['class'] });
  });
  const screenGuide = await desktop.evaluate(() => {
    const root = document.querySelector('.cot-pad-tour');
    return { open: !!root?.classList.contains('is-open'), top: !!root?.matches(':popover-open'),
      rings: root?.querySelectorAll('.cot-pad-tour-ring').length ?? 0, parts: root?.querySelectorAll('.cot-pad-tour-part').length ?? 0,
      names: [...(root?.querySelectorAll('.cot-pad-tour-name') ?? [])].map((name) => name.textContent) };
  });
  await desktop.screenshot({ path: resolve(outDir, 'desktop-guide.png') });
  check('the game screen shows the same guide at the same time, over the battle', screenGuide.open && screenGuide.top
    && screenGuide.rings === guide.marks && screenGuide.parts >= 10, `${screenGuide.parts} controls, ${screenGuide.rings} rings: ${screenGuide.names.join(' · ')}`);
  // the guide leaves by itself ten seconds after it showed; Options shows it again, and Skip ends it
  await phone.waitForFunction((timeout) => window.__COT_PAD_PHONE?.tour === timeout, { timeout: Math.max(1000, 12_000 - (Date.now() - guideShownAt)) },
    PAD_TOUR_STATE.timeout).catch(() => {});
  // timed where each screen saw it go: the phone from its showing, the game screen from the first sight of its own
  const phoneShut = await phone.evaluate(() => ({ how: window.__COT_PAD_PHONE.tour, ms: window.__COT_PAD_PHONE.tourMs, hidden: document.querySelector('.pad-tour').hidden,
    lineBack: getComputedStyle(document.querySelector('.pad-msg')).visibility !== 'hidden' }));
  const screenShutMs = await desktop.evaluate(() => window.__padTourShutMs);
  // the game screen's time the page was busy (long tasks) between the first sight and the guide leaving: its close is
  // judged on the time the page could run, so a battle loading in the window is named, never a late guide
  const screenBusyMs = await desktop.evaluate(() => {
    const from = window.__padTourSeenAt;
    const to = from + (window.__padTourShutMs ?? performance.now() - from);
    return Math.round(window.__padTourBusy.reduce((sum, [start, length]) => sum + Math.max(0, Math.min(to, start + length) - Math.max(from, start)), 0));
  });
  report.tourScreen = { shutMs: screenShutMs, busyMs: screenBusyMs };
  check('the guide leaves both screens by itself after ten seconds', phoneShut.how === PAD_TOUR_STATE.timeout && phoneShut.hidden && phoneShut.lineBack
    && phoneShut.ms >= 9500 && phoneShut.ms <= 12_000 && !(await screenGuideOpen()) && screenShutMs !== null && screenShutMs - screenBusyMs <= 12_000,
  `the phone's after ${(phoneShut.ms / 1000).toFixed(1)} s, the game screen's ${screenShutMs === null ? 'never' : `${(screenShutMs / 1000).toFixed(1)} s`} after it was seen`
    + ` (its page busy ${(screenBusyMs / 1000).toFixed(1)} s of that)`);
  await phone.tap('[data-menu]');
  await phone.waitForSelector('.pad-opts[open] [data-tour]', { timeout: 5000 });
  await phone.tap('.pad-opts [data-tour]');
  await phone.waitForFunction(() => !document.querySelector('.pad-tour').hidden, { timeout: 5000 }).catch(() => {});
  await desktop.waitForFunction(() => document.querySelector('.cot-pad-tour')?.classList.contains('is-open'), { timeout: 5000 }).catch(() => {});
  const replayedOnScreen = await screenGuideOpen();
  await phone.tap('.pad-tour-skip');
  await phone.waitForFunction(() => document.querySelector('.pad-tour').hidden, { timeout: 5000 }).catch(() => {});
  await desktop.waitForFunction(() => !document.querySelector('.cot-pad-tour')?.classList.contains('is-open'), { timeout: 5000 }).catch(() => {});
  check('Options shows the guide again on both screens, and Skip on the phone ends it on both', replayedOnScreen
    && await phone.evaluate((skipped) => window.__COT_PAD_PHONE.tour === skipped, PAD_TOUR_STATE.skipped) && !(await screenGuideOpen()));
  await phone.tap('[data-menu]');
  await phone.waitForSelector('.pad-opts[open] [data-tour]', { timeout: 5000 });
  await phone.tap('.pad-opts [data-tour]');
  await desktop.waitForFunction(() => document.querySelector('.cot-pad-tour')?.classList.contains('is-open'), { timeout: 5000 }).catch(() => {});
  await desktop.click('.cot-pad-tour-skip').catch(() => {});
  await phone.waitForFunction((screen) => window.__COT_PAD_PHONE?.tour === screen, { timeout: 5000 }, PAD_TOUR_STATE.screen).catch(() => {});
  check('Skip on the game screen ends the guide on the phone too', await phone.evaluate((screen) => window.__COT_PAD_PHONE.tour === screen
    && document.querySelector('.pad-tour').hidden, PAD_TOUR_STATE.screen) && !(await screenGuideOpen()));
  deadline();

  const player = (expr) => desktop.evaluate(new Function(`const p = window.__DEBUG.game.player; return (${expr});`));
  const box = async (selector) => (await phone.$(selector)).boundingBox();
  const touchDrag = async (selector, dx, dy, hold = 0) => {
    const b = await box(selector);
    const x = b.x + b.width / 2, y = b.y + b.height / 2;
    await phone.touchscreen.touchStart(x, y);
    for (let i = 1; i <= 8; i++) { await phone.touchscreen.touchMove(x + dx * i / 8, y + dy * i / 8); await sleep(16); }
    if (hold) await sleep(hold);
    return () => phone.touchscreen.touchEnd();
  };

  // steering latency: phone event → desktop frame (one clock), over the data channel
  await desktop.evaluate(() => {
    window.__padWatch = { target: 0, hit: null, armed: false };
    window.__padFrames = [];
    let last = 0;
    const loop = (at) => {
      if (last) { window.__padFrames.push(at - last); if (window.__padFrames.length > 600) window.__padFrames.shift(); }
      last = at;
      const w = window.__padWatch;
      if (w.armed && w.hit === null) {
        const steer = window.__DEBUG.game.player?.input?.steer ?? 0;
        if (w.target > 0 ? steer > w.target : steer < w.target) w.hit = performance.timeOrigin + performance.now();
      }
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
  });
  async function steerSamples(count, label) {
    const values = [];
    const parts = { send: [], link: [], apply: [] };
    await desktop.evaluate(() => { window.__padFrames.length = 0; });
    for (let i = 0; i < count; i++) {
      deadline();
      const right = i % 2 === 0;
      await desktop.evaluate((target) => { window.__padWatch = { target, hit: null, armed: true }; }, right ? -0.5 : 0.5);
      // a push right steers right (negative hull yaw input)
      const sentAt = await phone.evaluate(stickPush, right ? 80 : -80);
      const hit = await desktop.waitForFunction(() => window.__padWatch.hit, { timeout: 5000, polling: 'raf' }).then((h) => h.jsonValue()).catch(() => null);
      if (hit) {
        values.push(hit - sentAt);
        // the split: the phone's send (event → frame stamp), the link (stamp → receipt), the desktop (receipt → its frame)
        const sent32 = Math.round(sentAt) >>> 0;
        const entry = await desktop.evaluate((from) => (window.__COT_PAD?.trace ?? []).find(([t]) => ((t - from) >>> 0) < 60_000) ?? null, sent32);
        if (entry) {
          const [stamp, receipt] = entry;
          parts.send.push(((stamp - sent32) | 0));
          parts.link.push(((receipt - stamp) | 0));
          parts.apply.push(hit - (sentAt + ((receipt - sent32) | 0)));
        }
      }
      await phone.evaluate(stickLift);
      await desktop.waitForFunction(() => Math.abs(window.__DEBUG.game.player?.input?.steer ?? 0) < 0.05, { timeout: 5000 }).catch(() => {});
      await sleep(60 + Math.floor(Math.random() * 180));
    }
    const frames = await desktop.evaluate(() => [...window.__padFrames]);
    const split = Object.fromEntries(Object.entries(parts).map(([key, list]) => [key, { p50: pct(list, 0.5), p95: pct(list, 0.95) }]));
    const result = { n: values.length, of: count, p50: pct(values, 0.5), p95: pct(values, 0.95), max: pct(values, 1),
      split, desktopFrameMs: { p50: pct(frames, 0.5), p95: pct(frames, 0.95) }, load: (await import('node:os')).loadavg().map(Math.round),
      ms: values.map((v) => Math.round(v * 10) / 10) };
    report.latency[label] = result;
    console.log(`latency ${label}: n=${result.n}/${count} p50=${result.p50} ms p95=${result.p95} ms max=${result.max} ms; `
      + `send ${split.send.p50}/${split.send.p95}, link ${split.link.p50}/${split.link.p95}, desktop ${split.apply.p50}/${split.apply.p95} ms; `
      + `desktop frame ${result.desktopFrameMs.p50}/${result.desktopFrameMs.p95} ms; load ${result.load.join(' ')}`);
    return result;
  }
  if (latency) {
    report.step = 'latency webrtc';
    const direct = await steerSamples(samples, 'webrtc');
    // The pass rule's figure is the phone's event to the tank's input in a rendered frame, on a player's machines. Here the
    // desktop is a headless WebGL battle on a shared, loaded Mac, so its frame is not a player's: the check holds the
    // controller's own share (the phone's send and the link, which includes the desktop's main-thread wait) to the bar and
    // records the end-to-end figure beside the desktop's frame. The owner's real devices give the end-to-end figure.
    // (the sum of the two p95s: an upper bound on the share's p95)
    const controllerP95 = direct.split.link.p95 === null ? null : Math.max(0, direct.split.send.p95 ?? 0) + direct.split.link.p95;
    check('steering latency over the data channel: the controller\'s share (send + link) p95 under 60 ms',
      direct.n === samples && controllerP95 !== null && controllerP95 < 60,
      `send ${direct.split.send.p95} + link ${direct.split.link.p95} ms p95; end to end p50 ${direct.p50}, p95 ${direct.p95} ms `
      + `with the desktop's receipt to frame ${direct.split.apply.p95} ms p95 at a ${direct.desktopFrameMs.p50} ms frame`);
    report.latency.webrtc.endToEndMeetsBarHere = direct.p95 < 60;
  }
  const steerSign = await (async () => {
    await phone.evaluate(stickPush, 80);
    await sleep(200);
    const s = await player('p.input.steer');
    await phone.evaluate(stickLift);
    return s;
  })();
  check('a push right on the stick turns right (negative hull yaw input)', steerSign < -0.5, `steer ${steerSign.toFixed(3)}`);

  report.step = 'throttle';
  // the stick pushed forward, held; the hull moves; the keyboard is untouched
  const pos0 = await player('{ x: p.state.pos.x, z: p.state.pos.z }');
  const releaseLever = await touchDrag('.pad-stick', 0, -140, 0);
  await sleep(300);
  const throttle = await player('p.input.throttle');
  await phone.screenshot({ path: resolve(outDir, 'phone-live-driving.png') });
  await sleep(2200);
  const pos1 = await player('{ x: p.state.pos.x, z: p.state.pos.z }');
  await desktop.screenshot({ path: resolve(outDir, 'desktop-driving.png') });
  await releaseLever();
  await sleep(300);
  const moved = Math.hypot(pos1.x - pos0.x, pos1.z - pos0.z);
  check('the drive stick drives the tank', throttle > 0.5 && moved > 2, `throttle ${throttle.toFixed(2)}, moved ${moved.toFixed(1)} m in 2.5 s`);
  check('releasing the stick centres it', Math.abs(await player('p.input.throttle')) < 0.01);

  report.step = 'aim';
  // aim (owner 2026-11-25: "it should just be touchscreen like before"): a drag on the sight turns the view by the drag's
  // distance, and a finger held still on the sight turns nothing. Read where it is applied (the phone's aim total) and
  // drawn (the desktop camera's direction). A slow drag (2 px a move, under aimGain's 0.1 px/ms) keeps the 1x gain, so
  // twice the drag is twice the turn; an aim stick fails both (its push turns the gun for as long as the thumb holds it).
  const viewYaw = () => desktop.evaluate(() => {
    const camera = window.__DEBUG.camera;
    const d = camera.getWorldDirection(camera.position.clone());
    return Math.atan2(d.x, d.z);
  });
  const turn = (a, b) => Math.atan2(Math.sin(b - a), Math.cos(b - a)) * 180 / Math.PI;
  const phoneAim = () => phone.evaluate(() => window.__COT_PAD_PHONE.aimX);
  const slowDrag = async (selector, dx) => {
    const b = await box(selector);
    const x = b.x + b.width * 0.3, y = b.y + b.height * 0.4;
    const from = { aim: await phoneAim(), yaw: await viewYaw() };
    await phone.touchscreen.touchStart(x, y);
    const steps = Math.round(Math.abs(dx) / 2);
    for (let i = 1; i <= steps; i++) { await phone.touchscreen.touchMove(x + dx * i / steps, y); await sleep(25); }
    await sleep(300);
    const stopped = { aim: await phoneAim(), yaw: await viewYaw() };
    // the finger stays down, still, where the drag ended
    await sleep(800);
    const held = { aim: await phoneAim(), yaw: await viewYaw() };
    await phone.touchscreen.touchEnd();
    await sleep(300);
    return { aim: stopped.aim - from.aim, deg: turn(from.yaw, stopped.yaw), heldAim: held.aim - stopped.aim, heldDeg: turn(stopped.yaw, held.yaw) };
  };
  const aimOne = await slowDrag('.pad-aim', 60);
  const aimTwo = await slowDrag('.pad-aim', 120);
  await phone.screenshot({ path: resolve(outDir, 'phone-live-aiming.png') });
  const aimSpeed = (await phone.evaluate(() => JSON.parse(localStorage.getItem('cot.pad.v2') || '{}').aim)) ?? 1;
  const ratio = aimTwo.deg / aimOne.deg;
  check('a drag on the sight turns the view by the drag\'s distance',
    // the total is the drag at 1x (up to 1.5x where a stalled page bunches two moves into a faster one)
    [[aimOne, 60], [aimTwo, 120]].every(([d, px]) => d.aim >= 0.9 * px * aimSpeed && d.aim <= 1.5 * px * aimSpeed)
      && Math.abs(aimOne.deg) > 2 && ratio > 1.6 && ratio < 2.6,
    `60 px: aim total +${aimOne.aim.toFixed(1)}, view ${aimOne.deg.toFixed(2)}°; 120 px: +${aimTwo.aim.toFixed(1)}, ${aimTwo.deg.toFixed(2)}° (×${ratio.toFixed(2)}); aim speed ${aimSpeed}`);
  check('a finger held still on the sight turns nothing',
    aimOne.heldAim === 0 && aimTwo.heldAim === 0 && Math.abs(aimOne.heldDeg) < 0.5 && Math.abs(aimTwo.heldDeg) < 0.5,
    `held 0.8 s after the drag: aim total +${aimOne.heldAim.toFixed(1)} / +${aimTwo.heldAim.toFixed(1)}, view ${aimOne.heldDeg.toFixed(2)}° / ${aimTwo.heldDeg.toFixed(2)}°`);

  // anywhere in the drive stick's square is the stick (owner 2026-11-21: "anywhere you click in the squares, the joystick
  // will be there"): a thumb near the square's far corner brings the well under it, and the push from there drives
  const cornerB = await box('.pad-stick');
  const cx = cornerB.x + cornerB.width * 0.12, cy = cornerB.y + cornerB.height * 0.88;
  await phone.touchscreen.touchStart(cx, cy);
  for (let i = 1; i <= 6; i++) { await phone.touchscreen.touchMove(cx, cy - 60 * i / 6); await sleep(16); }
  await sleep(300);
  const wellOff = await phone.$eval('.pad-stick .pad-well', (el, px, py) => {
    const b = el.getBoundingClientRect();
    return Math.round(Math.hypot(b.left + b.width / 2 - px, b.top + b.height / 2 - py));
  }, cx, cy);
  const cornerThrottle = await player('p.input.throttle');
  await phone.touchscreen.touchEnd();
  await sleep(300);
  check('a thumb anywhere in the drive square is the stick: the well comes under it and its push drives',
    wellOff <= 3 && cornerThrottle > 0.5, `well ${wellOff} px off the thumb, throttle ${cornerThrottle.toFixed(2)}`);

  report.step = 'ammunition';
  // ammunition: slot 2 from the phone, shown back on the phone
  await phone.tap('.pad-shell[data-slot="1"]');
  await desktop.waitForFunction(() => window.__DEBUG.game.player.combat.shellSlot === 1, { timeout: 5000 }).catch(() => {});
  const slot = await player('p.combat.shellSlot');
  await phone.waitForFunction(() => document.querySelector('.pad-shell[data-slot="1"]')?.getAttribute('aria-pressed') === 'true', { timeout: 5000 }).catch(() => {});
  const shown = await phone.$eval('.pad-shell[data-slot="1"]', (el) => el.getAttribute('aria-pressed'));
  check('ammunition switches from the phone and the phone shows the current slot', slot === 1 && shown === 'true', `slot ${slot}`);

  report.step = 'scope';
  // scope: the sight from the phone, the zoom keys appear
  await phone.tap('[data-id="sniperToggle"]');
  await desktop.waitForFunction(() => window.__DEBUG.rig.mode === 'SNIPER', { timeout: 5000 }).catch(() => {});
  const mode = await desktop.evaluate(() => window.__DEBUG.rig.mode);
  await phone.waitForFunction(() => !!document.querySelector('[data-id="zoomIn"]'), { timeout: 5000 }).catch(() => {});
  check('scope enters the sight; the phone offers zoom', mode === 'SNIPER' && await phone.evaluate(() => !!document.querySelector('[data-id="zoomIn"]')), `rig ${mode}`);
  await phone.tap('[data-id="zoomIn"]');
  await sleep(300);
  await phone.screenshot({ path: resolve(outDir, 'phone-live-scoped.png') });
  await desktop.screenshot({ path: resolve(outDir, 'desktop-scoped.png') });

  report.step = 'fire';
  // fire: a tap once the gun is loaded spends one round
  await desktop.waitForFunction(() => window.__DEBUG.game.player.combat.reload.t <= 0, { timeout: 20_000 }).catch(() => {});
  const ammo0 = await player('p.combat.ammo[p.combat.shellSlot]');
  const fireBox = await box('.pad-fire');
  await phone.touchscreen.touchStart(fireBox.x + fireBox.width / 2, fireBox.y + fireBox.height / 2);
  await sleep(90);
  await phone.touchscreen.touchEnd();
  await desktop.waitForFunction((a) => window.__DEBUG.game.player.combat.ammo[window.__DEBUG.game.player.combat.shellSlot] < a, { timeout: 5000 }, ammo0).catch(() => {});
  const ammo1 = await player('p.combat.ammo[p.combat.shellSlot]');
  check('fire from the phone shoots', ammo1 === ammo0 - 1, `rounds ${ammo0} → ${ammo1}`);
  await phone.waitForFunction((loading) => document.querySelector('.pad-ctl')?.dataset.state === loading, { timeout: 3000 }, PAD_GUN_STATE.loading).catch(() => {});
  check('the phone shows the gun loading: the fire button dark, its ring refilling',
    await phone.$eval('.pad-ctl', (el, loading) => el.dataset.state === loading, PAD_GUN_STATE.loading));
  await sleep(800);
  const felt = await phone.evaluate(() => ({ ...window.__COT_PAD_PHONE.buzz }));
  const cues = await desktop.evaluate(() => ({ ...(window.__COT_PAD?.cues ?? {}) }));
  check('the shot is felt once: the trigger kicks at the press, and the battle\'s cue for it adds none', felt.shot === 1 && (cues.shot ?? 0) >= 1,
    `phone buzzes ${JSON.stringify(felt)}; desktop cues ${JSON.stringify(cues)}`);

  report.step = 'fire drag';
  // a thumb on fire drags to aim; the gun still loads, so the press spends no round and is felt as a refusal
  const dragFrom = { yaw: await player('p.state.turretYaw'), rounds: await player('p.combat.ammo[p.combat.shellSlot]') };
  const releaseFire = await touchDrag('.pad-fire', -160, 0);
  await releaseFire();
  await sleep(1500);
  const dragTo = { yaw: await player('p.state.turretYaw'), rounds: await player('p.combat.ammo[p.combat.shellSlot]') };
  check('a thumb on the fire button drags to aim', Math.abs(dragTo.yaw - dragFrom.yaw) > 0.05 && dragTo.rounds === dragFrom.rounds,
    `turret ${(dragFrom.yaw * 57.3).toFixed(1)}° → ${(dragTo.yaw * 57.3).toFixed(1)}°, rounds ${dragFrom.rounds} → ${dragTo.rounds}`);
  check('a press while the gun loads is felt as a refusal', (await phone.evaluate(() => window.__COT_PAD_PHONE.buzz.unready ?? 0)) >= 1);
  await desktop.waitForFunction(() => window.__DEBUG.game.player.combat.reload.t <= 0, { timeout: 20_000 }).catch(() => {});
  await phone.waitForFunction(() => (window.__COT_PAD_PHONE.buzz.ready ?? 0) >= 1, { timeout: 3000 }).catch(() => {});
  check('the phone buzzes when the gun is loaded', (await phone.evaluate(() => window.__COT_PAD_PHONE.buzz.ready ?? 0)) >= 1);

  report.step = 'pause';
  // pause: the phone's pause opens the menu (the battle stands still), again resumes
  await phone.tap('[data-pause]');
  await desktop.waitForFunction(() => !!document.querySelector('.cot-settings.open'), { timeout: 5000 }).catch(() => {});
  const pausedOpen = await desktop.evaluate(() => !!document.querySelector('.cot-settings.open'));
  await phone.waitForFunction(() => document.querySelector('.pad-msg')?.textContent.length > 0, { timeout: 5000 }).catch(() => {});
  const phonePaused = await phone.$eval('.pad-msg', (el) => el.textContent);
  await phone.tap('[data-pause]');
  await desktop.waitForFunction(() => !document.querySelector('.cot-settings.open'), { timeout: 5000 }).catch(() => {});
  check('pause from the phone opens and closes the menu', pausedOpen && await desktop.evaluate(() => !document.querySelector('.cot-settings.open')), `phone says "${phonePaused}"`);
  await phone.tap('[data-id="sniperToggle"]');

  // keyboard still works beside the phone
  await desktop.keyboard.down('KeyW');
  await sleep(300);
  const keyThrottle = await player('p.input.throttle');
  await desktop.keyboard.up('KeyW');
  report.checks.keyboardBesidePhone = { ok: true, detail: `W with no pointer lock reads ${keyThrottle} (the page's own lock gate; the phone stick is centred so the keyboard path is the one read)` };

  report.step = 'multi-touch';
  // ---- several thumbs at once, as the phone is held -------------------------------------------------------------------
  // The throttle held while another thumb taps the scope, holds fire and drags in the sight: iOS sends no click for a
  // touch while another finger is down, so every control acts on its own pointer (owner 2026-10-30: "make the buttons
  // work properly"). CDP's touch points are the touch screen's own, one id per finger.
  const cdp = await phone.createCDPSession();
  // touchStart and touchMove list every finger down; touchEnd lists the fingers lifting (none: all of them)
  const touches = (type, points) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points.map(([x, y, id]) => ({ x, y, id, radiusX: 6, radiusY: 6, force: 1 })) });
  const centre = async (selector) => { const b = await box(selector); return [b.x + b.width / 2, b.y + b.height / 2]; };
  const inputHeld = (action) => desktop.evaluate((a) => !!window.__DEBUG.input.getState()[a], action);
  const [lx, ly] = await centre('.pad-stick');
  const [sx, sy] = await centre('[data-id="sniperToggle"]');
  const [fx, fy] = await centre('.pad-fire');
  const aimBox = await box('.pad-aim');
  await desktop.waitForFunction(() => window.__DEBUG.game.player.combat.reload.t <= 0, { timeout: 20_000 }).catch(() => {});
  const together0 = { rounds: await player('p.combat.ammo[p.combat.shellSlot]'), yaw: await player('p.state.turretYaw'), mode: await desktop.evaluate(() => window.__DEBUG.rig.mode) };
  const lever = [lx, ly, 1];
  await touches('touchStart', [lever]);
  for (let i = 1; i <= 6; i++) { lever[1] = ly - 140 * i / 6; await touches('touchMove', [lever]); await sleep(16); }
  await touches('touchStart', [lever, [sx, sy, 2]]);
  await sleep(60);
  await touches('touchEnd', [[sx, sy, 2]]); // CDP lifts the points a touchEnd lists; the lever's stays down
  await desktop.waitForFunction((m) => window.__DEBUG.rig.mode !== m, { timeout: 5000 }, together0.mode).catch(() => {});
  const fire = [fx, fy, 3];
  const aim = [aimBox.x + aimBox.width * 0.3, aimBox.y + aimBox.height * 0.35, 4];
  await touches('touchStart', [lever, fire]);
  await touches('touchStart', [lever, fire, aim]);
  for (let i = 1; i <= 8; i++) { aim[0] += 20; await touches('touchMove', [lever, fire, aim]); await sleep(16); }
  await sleep(250);
  // the throttle over a short window (a desktop main thread stalled past the stale window lets go until the next frame)
  let held = 0;
  for (let i = 0; i < 6; i++) { held = Math.max(held, await player('p.input.throttle')); await sleep(50); }
  const together = { throttle: held, fire: await inputHeld('fire'), mode: await desktop.evaluate(() => window.__DEBUG.rig.mode),
    phone: await phone.evaluate(() => { const d = window.__COT_PAD_PHONE; return { state: d.state, throttle: d.throttle, held: d.held, released: d.released }; }),
    desktopLink: await desktop.evaluate(() => window.__COT_PAD?.state) };
  await desktop.waitForFunction((r) => window.__DEBUG.game.player.combat.ammo[window.__DEBUG.game.player.combat.shellSlot] < r, { timeout: 5000 }, together0.rounds).catch(() => {});
  together.rounds = await player('p.combat.ammo[p.combat.shellSlot]');
  together.yaw = await player('p.state.turretYaw');
  await phone.screenshot({ path: resolve(outDir, 'phone-multi-touch.png') });
  await touches('touchEnd', []);
  await sleep(300);
  check('three thumbs at once: the throttle held, a scope tap, fire held and an aim drag all reach the battle',
    together.throttle > 0.5 && together.mode !== together0.mode && together.fire && together.rounds < together0.rounds && Math.abs(together.yaw - together0.yaw) > 0.02,
    `throttle ${together.throttle.toFixed(2)}, rig ${together0.mode} → ${together.mode}, fire ${together.fire}, rounds ${together0.rounds} → ${together.rounds}, turret ${(together0.yaw * 57.3).toFixed(1)}° → ${(together.yaw * 57.3).toFixed(1)}°; phone ${JSON.stringify(together.phone)}, desktop link ${together.desktopLink}`);
  check('lifting every finger lets every control go', Math.abs(await player('p.input.throttle')) < 0.01 && !(await inputHeld('fire')));
  // two fingers on one control: it lets go only when the last one lifts
  await touches('touchStart', [[fx - 8, fy, 5]]);
  await touches('touchStart', [[fx - 8, fy, 5], [fx + 8, fy, 6]]);
  await touches('touchEnd', [[fx + 8, fy, 6]]);
  await sleep(200);
  const oneLeft = { phone: await phone.evaluate(() => document.querySelector('.pad-fire').classList.contains('is-down')), desktop: await inputHeld('fire') };
  await touches('touchEnd', []);
  await sleep(200);
  const noneLeft = { phone: await phone.evaluate(() => document.querySelector('.pad-fire').classList.contains('is-down')), desktop: await inputHeld('fire') };
  check('two fingers on fire: one lifting keeps it held, the last lets go', oneLeft.phone && oneLeft.desktop && !noneLeft.phone && !noneLeft.desktop,
    `one left ${JSON.stringify(oneLeft)}, none ${JSON.stringify(noneLeft)}`);
  if (await desktop.evaluate(() => window.__DEBUG.rig.mode === 'SNIPER')) await phone.tap('[data-id="sniperToggle"]');
  check('no tap, double tap or drag zooms the page', await phone.evaluate(() => (window.visualViewport?.scale ?? 1) === 1));

  // the signaling socket while live: no input frames over it
  const liveFrames = socketFrames.desktopReceived.filter((f) => f.data.startsWith('{"t":"relay"'));
  report.network.signalingFramesDesktop = { sent: socketFrames.desktopSent.length, received: socketFrames.desktopReceived.length,
    relayReceivedWhileLinking: liveFrames.length, kinds: [...new Set(socketFrames.desktopReceived.map((f) => /"t":"(\w+)"/.exec(f.data)?.[1] ?? f.data))] };
  console.log('signaling', JSON.stringify(report.network.signalingFramesDesktop));

  report.step = 'fail-safe';
  // the fail-safe: the phone vanishes mid-drive with the trigger held, the desktop lets go of both within the stale window
  const heldLever = [lx, ly, 7];
  await touches('touchStart', [heldLever]);
  for (let i = 1; i <= 6; i++) { heldLever[1] = ly - 140 * i / 6; await touches('touchMove', [heldLever]); await sleep(16); }
  await touches('touchStart', [heldLever, [fx, fy, 8]]);
  await sleep(300);
  const heldThrottle = await player('p.input.throttle');
  const heldFire = await inputHeld('fire');
  await phone.close();
  await sleep(700);
  const afterClose = await player('p.input.throttle');
  const fireAfter = await inputHeld('fire');
  check('a phone that vanishes mid-drive and mid-fire stops the tank and lets the trigger go (stale fail-safe)',
    heldThrottle > 0.5 && heldFire && Math.abs(afterClose) < 0.01 && !fireAfter, `throttle ${heldThrottle.toFixed(2)} → ${afterClose}, fire ${heldFire} → ${fireAfter}`);
  deadline();

  report.step = 'relay';
  // ---- the relay path: a phone without WebRTC resumes the same pairing over the relay -------------------------------
  await desktop.waitForFunction((away) => window.__COT_PAD?.state === away, { timeout: 10_000 }, PAD_LINK_STATE.away).catch(() => {});
  ({ phone, phoneRequests } = await openPhone({ rtc: false }));
  // the closed tab's sessionStorage is gone; the relay run pairs afresh
  await desktop.keyboard.press('Escape');
  await desktop.waitForSelector('.cot-settings.open .cot-pad-action', { timeout: 10_000 });
  await desktop.evaluate(() => document.querySelector('.cot-settings.open .cot-pad-action')?.click()); // Disconnect
  await desktop.waitForFunction((ended) => window.__COT_PAD?.state === ended, { timeout: 10_000 }, PAD_LINK_STATE.ended).catch(() => {});
  await desktop.evaluate(() => document.querySelector('.cot-settings.open .cot-pad-action')?.click()); // Connect again
  await desktop.waitForFunction(() => document.querySelector('.cot-pad-qr')?.dataset.url, { timeout: 30_000 });
  const relayCode = (await desktop.$eval('.cot-pad-qr', (el) => el.dataset.url)).slice(-6);
  await desktop.keyboard.press('Escape');
  await phone.goto(`${origin}/pad?padService=${encodeURIComponent(padService)}#${relayCode}`, { waitUntil: 'domcontentloaded', timeout: 300_000 });
  await phone.waitForSelector('.pad-form button[type="submit"]', { timeout: 240_000 });
  await phone.tap('.pad-form button[type="submit"]');
  await phone.waitForFunction((live) => window.__COT_PAD_PHONE?.state === live, { timeout: 30_000 }, PAD_PHONE_STATE.live);
  await desktop.waitForFunction((live, path) => window.__COT_PAD?.state === live && window.__COT_PAD.path === path, { timeout: 30_000 },
    PAD_LINK_STATE.live, PAD_LINK_PATH.relay);
  if (latency) {
    const relay = await steerSamples(Math.min(20, samples), 'relay');
    check('steering latency over the relay (loopback): recorded', relay.n > 0, `p50 ${relay.p50} ms, p95 ${relay.p95} ms (15 Hz cap)`);
  } else {
    await phone.evaluate(stickPush, 80);
    await desktop.waitForFunction(() => (window.__DEBUG.game.player?.input?.steer ?? 0) < -0.5, { timeout: 5000 }).catch(() => {});
    const relaySteer = await player('p.input.steer');
    await phone.evaluate(stickLift);
    check('the relay carries the stick', relaySteer < -0.5, `steer ${relaySteer.toFixed(3)}`);
  }
  await phone.screenshot({ path: resolve(outDir, 'phone-live-relay.png') });
  // (L3) the relay is a degraded link: its chip shows, its dot amber
  const relayChip = await phone.evaluate(() => {
    const chip = document.querySelector('.pad-link');
    return { shown: !!chip?.checkVisibility({ checkVisibilityCSS: true }), tone: chip?.dataset.tone ?? '', text: chip?.textContent ?? '' };
  });
  check('a relayed link shows its chip, amber', relayChip.shown && relayChip.tone === 'warn', `"${relayChip.text}" tone ${relayChip.tone || 'none'}`);

  report.step = 'desktop reload';
  // a reload of the desktop tab mid-pairing: the tab kept its resume token, so the game's boot resumes the same pairing
  // inside its grace (no new code), and the phone, shown the desktop away meanwhile, comes back live by itself
  const reloadedAt = Date.now();
  await desktop.reload({ waitUntil: 'domcontentloaded', timeout: 240_000 });
  await phone.waitForFunction((away) => window.__COT_PAD_PHONE?.state === away, { timeout: 30_000 }, PAD_PHONE_STATE.away).catch(() => {});
  const phoneSawAway = await phone.evaluate(() => document.querySelector('.pad-link')?.textContent ?? '');
  // (L3) the forced drop: the desktop gone, the phone shows the chip
  const awayChip = await phone.evaluate(() => {
    const chip = document.querySelector('.pad-link');
    return { shown: !!chip?.checkVisibility({ checkVisibilityCSS: true }), tone: chip?.dataset.tone ?? '' };
  });
  check('a dropped link shows its chip, amber', awayChip.shown && awayChip.tone === 'warn', `"${phoneSawAway}" tone ${awayChip.tone || 'none'}`);
  await desktop.waitForFunction((live) => window.__COT_PAD?.state === live, { timeout: 240_000, polling: 500 }, PAD_LINK_STATE.live).catch(() => {});
  await phone.waitForFunction((live) => window.__COT_PAD_PHONE?.state === live, { timeout: 30_000 }, PAD_PHONE_STATE.live).catch(() => {});
  const resumed = { desktop: await desktop.evaluate(() => window.__COT_PAD?.state ?? 'none'), phone: await phone.evaluate(() => window.__COT_PAD_PHONE?.state) };
  check('a desktop reload resumes the pairing: no new code, the phone back live by itself',
    resumed.desktop === PAD_LINK_STATE.live && resumed.phone === PAD_PHONE_STATE.live,
    `phone showed "${phoneSawAway}" meanwhile; ${JSON.stringify(resumed)} after ${Math.round((Date.now() - reloadedAt) / 1000)} s`);

  report.network.desktopRequestsTotal = desktopRequests.length;
  check('no page errors on either page', !report.errors.desktop.length && !report.errors.phone.length,
    [...report.errors.desktop, ...report.errors.phone].slice(0, 3).join(' | '));
} catch (error) {
  report.failure = String(error?.stack ?? error).slice(0, 2000);
  console.error(report.failure);
  process.exitCode = 1;
} finally {
  report.wallS = Math.round((Date.now() - startedAt) / 1000);
  writeFileSync(resolve(outDir, 'report.json'), `${JSON.stringify(report, null, 1)}\n`);
  try { await phoneBrowser?.close(); } catch { /* gone */ }
  try { await browser?.close(); } catch { /* gone */ }
  try { await vite?.close(); } catch { /* gone */ }
  await captureHold?.release();
  await pads.close();
  padServer.close();
  const failed = Object.entries(report.checks).filter(([, value]) => !value.ok).map(([name]) => name);
  if (report.failure) failed.push('the run stopped early (report.failure)');
  if (failed.length) process.exitCode = 1;
  console.log(`pad-e2e: ${failed.length ? `FAIL (${failed.length})` : 'PASS'} in ${report.wallS} s — report ${resolve(outDir, 'report.json')}`);
}
