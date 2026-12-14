#!/usr/bin/env node
// mobile-controls-283: on a phone, a flick right turns the gun right, read from the drawn gun.
//
// Kevin 2026-12-08: "when i swipe right the tanks turret turns left". A /pad flick (the sight's speed curve, up to 5x)
// swung the view 160° in an eighth of a second; the turret, slewing at its own rate, drew far behind it and so leaned
// LEFT on screen while it crawled after the view. The phone surfaces now hold the view to 30° ahead of the turret
// (src/engine/phoneAimLead.ts, at input's phone share in cameraRig), except while free look is held.
//
// Every frame (requestAnimationFrame in the game page) the receipt reads the drawn camera's yaw and the drawn gun's
// (rig_gun -> rig_muzzle world positions). On a right flick, on /pad (tools/pad-pair.mjs) and on the battle's touch aim
// pad (CDP touches) in a turreted hull and in a casemate (jpz_e100: the gun's arc ends and the hull turns the rest):
//   - the gun never trails the view by more than the cap (plus 3° for the camera's lens and parallax);
//   - the gun's world path goes right (its yaw falls), from its first clear move;
//   - the view still turned right, by most of the cap at least.
// Free look (the /pad key, and the battle kit's button, held by a second finger) lifts the cap: the same flick leaves the
// view far past the gun, the gun holds, and on release the view stays while the gun swings onto it (desktop's release).
// Two controls must fail: --root=<base checkout> (no cap), and --control=uncapped (this tree, with input's phone share
// zeroed in the page, so the phone's look is the mouse's again). --control=legacy-touch replays the harness's first
// toucher (every finger listed in every CDP event, so a flick finger's touchEnd lifted the held one) on the battle-touch
// cases alone: its free-look case must fail. That case's preconditions (the button pressed at every frame of the hold;
// the held finger never lifted by another's events and on the glass in every touch event the page gets; each flick its
// own press and lift on the aim pad) void the run when they fail.
//
//   node tools/pad-turret-follow.browser.mjs [--port=<n>] [--root=<checkout>] [--control=uncapped] [--only=pad|touch] [--out=<dir>]
// Exit 0 when every check passes, 1 otherwise.
import { createServer } from 'vite';
import puppeteer from 'puppeteer';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { launchGuardedBrowser } from './browser-launch.mjs';
import { waitForBootLoaded } from './game-readiness.mjs';
import { beginSoloBattle } from './map-probe-runtime.mjs';
import { openPairedPad } from './pad-pair.mjs';
import { rawLookSettings } from './look-direction-pin.mjs';
import { PHONE_LEAD_CAP_RAD } from '../src/engine/phoneAimLead.ts';

const lane = resolve(new URL('..', import.meta.url).pathname);
const arg = (name, fallback) => process.argv.find((v) => v.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback;
const root = resolve(arg('root', lane));
const control = arg('control', '');
const only = (control === 'legacy-touch' ? 'touch' : arg('only', 'pad,touch')).split(',');
const port = Number(arg('port', process.env.COT_CAPTURE_PREVIEW_PORT || 5794));
const out = resolve(arg('out', '.qa-dev/pad-turret-follow'));
await mkdir(out, { recursive: true });
const tag = control ? `-${control}` : root !== lane ? '-root' : '';

const CAP_DEG = PHONE_LEAD_CAP_RAD * 180 / Math.PI;
const TRAIL_SLACK_DEG = 3;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const deg = (a) => a * 180 / Math.PI;
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const results = [];
const check = (name, ok, detail) => {
  results.push({ name, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}: ${detail}`);
};

/** The game page: the phone's share of input zeroed, so the phone looks as the mouse does (the uncapped control). */
const uncap = (page) => page.evaluate(() => {
  const input = window.__DEBUG.input;
  const consume = input.consumeMouseDelta.bind(input);
  input.consumeMouseDelta = (o, dt, sniper) => { const r = consume(o, dt, sniper); r.vx = 0; return r; };
});

/** Every drawn frame: [ms, the camera's yaw, the gun's world yaw]. */
const startFrames = (page) => page.evaluate(() => {
  const D = window.__DEBUG;
  window.__TF = [];
  window.__TF_ON = true;
  const tick = () => {
    if (!window.__TF_ON) return;
    const cam = D.camera, p = D.game.player, V = cam.position.constructor;
    const body = p.visual?.root ?? p.mesh ?? p.root;
    const muzzle = body?.getObjectByName?.('rig_muzzle');
    const gun = body?.getObjectByName?.('rig_gun') ?? muzzle?.parent;
    const d = cam.getWorldDirection(new V());
    let gunYaw = null;
    if (muzzle && gun) {
      const m = muzzle.getWorldPosition(new V()), g = gun.getWorldPosition(new V());
      gunYaw = Math.atan2(m.x - g.x, m.z - g.z);
    }
    const fl = document.querySelector('.cot-touch .freelook');
    window.__TF.push([performance.now(), Math.atan2(d.x, d.z), gunYaw, fl?.getAttribute('aria-pressed') === 'true']);
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
});
const stopFrames = (page) => page.evaluate(() => { window.__TF_ON = false; return window.__TF; });

/** The frames' reading: the gun's trail behind the view (+ = the gun is left of it), the view's turn and the gun's path. */
function readFrames(rows) {
  const seen = rows.filter((r) => r[2] !== null);
  if (seen.length < 5) return null;
  const trail0 = deg(wrap(seen[0][2] - seen[0][1]));
  let trailMax = -Infinity, leadMax = -Infinity, path = 0, firstMove = 0;
  for (let i = 0; i < seen.length; i++) {
    const t = deg(wrap(seen[i][2] - seen[i][1])) - trail0;
    trailMax = Math.max(trailMax, t);
    leadMax = Math.max(leadMax, Math.abs(t));
    if (i) {
      const step = deg(wrap(seen[i][2] - seen[i - 1][2]));
      path += step;
      if (!firstMove && Math.abs(step) > 0.3) firstMove = step;
    }
  }
  let viewTurn = 0;
  for (let i = 1; i < seen.length; i++) viewTurn += deg(wrap(seen[i][1] - seen[i - 1][1]));
  return { frames: seen.length, trailMax, leadMax, path, firstMove, viewTurn };
}

/** CDP touches as puppeteer's own multi-touch sends them: each event lists only the finger that changed (CDP reads the
 *  listed points as the ones pressed, moved or lifted). `legacy` is the harness's first toucher, every finger still down
 *  listed in every event: its touchEnd for one flick finger listed the held finger, and so lifted it. */
function toucher(cdp, legacy = false) {
  const down = new Map();
  const log = [];
  const send = (type, points, extra = {}) => {
    log.push({ type, ids: points.map((q) => q.id), ...extra });
    return cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points });
  };
  return {
    log,
    start(id, x, y) { down.set(id, { id, x, y }); return send('touchStart', legacy ? [...down.values()] : [down.get(id)]); },
    move(id, x, y) { down.set(id, { id, x, y }); return send('touchMove', legacy ? [...down.values()] : [down.get(id)]); },
    async end(id) {
      const q = down.get(id);
      down.delete(id);
      await send('touchEnd', legacy ? [...down.values()] : [q], { lifted: id });
    },
  };
}

/** A flick of `px` along (vx, vy) from `from` in `ms`, then the frames for `settleMs` after it. */
async function flick(game, touch, id, from, vx, vy, px, ms, settleMs = 3500) {
  const steps = Math.max(5, Math.round(ms / 16));
  await startFrames(game);
  await sleep(150);
  await touch.start(id, from.x, from.y);
  for (let i = 1; i <= steps; i++) { await touch.move(id, from.x + vx * px * i / steps, from.y + vy * px * i / steps); await sleep(ms / steps); }
  await touch.end(id);
  await sleep(settleMs);
  return readFrames(await stopFrames(game));
}

function followChecks(surface, r, viewMinDeg) {
  if (!r) { check(`${surface}: the gun drawn through the flick`, false, 'no rig_muzzle frames'); return; }
  const at = `${r.frames} frames; view ${r.viewTurn.toFixed(1)}° (− = right), gun path ${r.path.toFixed(1)}°, first move ${r.firstMove.toFixed(2)}°, trail max ${r.trailMax.toFixed(1)}°`;
  check(`${surface}: the gun never trails the view by more than ${CAP_DEG.toFixed(0)}°`, r.trailMax <= CAP_DEG + TRAIL_SLACK_DEG, at);
  check(`${surface}: the gun's world path goes right`, r.path < -10 && r.firstMove < 0, at);
  check(`${surface}: the view turned right`, r.viewTurn < -viewMinDeg, at);
}

let pad = null;
let server = null;
let browser = null;
try {
  if (only.includes('pad')) {
    pad = await openPairedPad({ root, port, label: 'pad-turret-follow', cacheDir: `${out}/vite-cache`,
      beforeBattle: async (d) => { await rawLookSettings(d); if (control === 'uncapped') await uncap(d); } });
    const { desktop, phone } = pad;
    const touch = toucher(await phone.createCDPSession());
    const frame = await phone.evaluate(() => {
      const m = new DOMMatrix(getComputedStyle(document.querySelector('.pad[data-frame]')).transform);
      const len = Math.hypot(m.a, m.b) || 1;
      const ret = document.querySelector('.pad-reticle');
      const r = (ret && !ret.hidden ? ret : document.querySelector('.pad-aim')).getBoundingClientRect();
      const fl = document.querySelector('.pad-ctl:not([hidden]) .pad-key[data-id="freeLook"]')?.getBoundingClientRect();
      return { right: [m.a / len, m.b / len], aim: { x: r.left + r.width / 2, y: r.top + r.height / 2 },
        freeLook: fl ? { x: fl.left + fl.width / 2, y: fl.top + fl.height / 2 } : null };
    });
    const from = { x: frame.aim.x - frame.right[0] * 110, y: frame.aim.y - frame.right[1] * 110 };
    // the sight's flick: 220 px in an eighth of a second (the curve's top gain, ~160° uncapped)
    followChecks('/pad flick', await flick(desktop, touch, 1, from, frame.right[0], frame.right[1], 220, 120), CAP_DEG * 0.8);
    await phone.screenshot({ path: `${out}/pad${tag}.png` });
    // free look held by the other thumb: the cap is off, so the view runs far past the gun
    if (frame.freeLook) {
      await touch.start(2, frame.freeLook.x, frame.freeLook.y);
      await sleep(300);
      const r = await flick(desktop, touch, 1, from, frame.right[0], frame.right[1], 220, 120, 800);
      await touch.end(2);
      await sleep(1500);
      check('/pad free look: the cap lifts (the view runs past the gun)', !!r && r.leadMax > CAP_DEG + 15,
        r ? `lead max ${r.leadMax.toFixed(1)}°, view ${r.viewTurn.toFixed(1)}°` : 'no frames');
    } else check('/pad free look: the key is on the panel', false, 'no freeLook key');
    if (pad.errors.length) check('/pad: no page errors', false, pad.errors.slice(0, 3).join(' | '));
    await pad.close();
    pad = null;
  }

  if (only.includes('touch')) {
    server = await createServer({ root, cacheDir: `${out}/vite-cache-touch`, logLevel: 'error',
      server: { port, strictPort: true, host: '127.0.0.1', hmr: false }, optimizeDeps: { entries: ['index.html'], include: ['three'] } });
    await server.listen();
    browser = await launchGuardedBrowser(puppeteer, { headless: 'new', protocolTimeout: 360000,
      args: ['--use-gl=angle', '--enable-webgl', '--no-sandbox', '--disable-dev-shm-usage'] }, { label: 'pad-turret-follow-touch' });
    // a turreted hull, and a casemate (its gun's travel arc, the hull turns the rest): the view stays within the cap of
    // where the gun points, so on the casemate it waits for the hull too
    const hulls = control === 'legacy-touch' ? [['m1a1_abrams_hc', 'turret']] : [['m1a1_abrams_hc', 'turret'], ['jpz_e100', 'casemate']];
    for (const [specId, hull] of hulls) {
      const page = await browser.newPage();
      await page.emulate({
        viewport: { width: 844, height: 390, isMobile: true, hasTouch: true, isLandscape: true, deviceScaleFactor: 1 },
        userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) AppleWebKit/605.1.15 Version/26.0 Mobile/15E148 Safari/604.1',
      });
      const errors = [];
      page.on('pageerror', (e) => errors.push(e.message));
      await page.goto(`http://127.0.0.1:${port}/?nosplash`, { waitUntil: 'domcontentloaded', timeout: 360000 });
      await waitForBootLoaded(page, { timeout: 360000 });
      await page.evaluate(() => window.__DEBUG.battleHold.set(true));
      await rawLookSettings(page);
      if (control === 'uncapped') await uncap(page);
      await beginSoloBattle(page, { specId, mapId: 'verdant', settleMs: 0, timeoutMs: 360000 });
      await page.evaluate(() => { window.__DEBUG.game.preBattleS = 0; });
      await page.waitForSelector('.cot-touch.on', { timeout: 120000 });
      await sleep(1500);
      const touch = toucher(await page.createCDPSession(), control === 'legacy-touch');
      const box = await page.evaluate(() => {
        const r = document.querySelector('.cot-touch-aim .aimpad').getBoundingClientRect();
        return { x: r.left, y: r.top, w: r.width, h: r.height };
      });
      // the aim pad is 1:1 (no speed curve): two quick flicks across it, back to back, ~80° uncapped
      const px = Math.round(box.w * 0.7);
      const from = { x: box.x + box.w * 0.12, y: box.y + box.h * 0.45 };
      await startFrames(page);
      await sleep(150);
      for (const id of [31, 32]) {
        const steps = 6;
        await touch.start(id, from.x, from.y);
        for (let i = 1; i <= steps; i++) { await touch.move(id, from.x + px * i / steps, from.y); await sleep(16); }
        await touch.end(id);
        await sleep(40);
      }
      await sleep(3500);
      followChecks(`battle touch flick, ${hull}`, readFrames(await stopFrames(page)), CAP_DEG * 0.8);
      await page.screenshot({ path: `${out}/touch-${specId}${tag}.png` });
      // free look's button (Kevin 2026-12-08: "yes add a free look button for touch"), held by the other thumb: the cap is
      // off and the gun holds; on release the view stays and the gun swings onto it, as desktop free look does
      // (playerFrameInput: free look is camera.rmb and the turret's aimLocked; nothing else changes on release)
      if (hull === 'turret') {
        const fl = await page.evaluate(() => {
          const el = document.querySelector('.cot-touch.on .freelook');
          const r = el?.checkVisibility?.() ? el.getBoundingClientRect() : null;
          return r ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : null;
        });
        if (!fl) check('battle touch free look: the button is on the kit', false, 'no .freelook');
        else {
          // every touch event the page gets, with the fingers still on the glass (the held one must stay through the others' lifts)
          await page.evaluate(() => {
            window.__TL = [];
            if (window.__TL_ON) return;
            window.__TL_ON = true;
            for (const type of ['touchstart', 'touchmove', 'touchend', 'touchcancel']) {
              window.addEventListener(type, (e) => window.__TL.push([type, performance.now(), [...e.touches].map((t) => [t.clientX, t.clientY])]), { capture: true });
            }
            // (and the pointers, by target: each flick must reach the aim pad as its own press and lift)
            window.__PL = [];
            for (const type of ['pointerdown', 'pointerup', 'pointercancel']) {
              window.addEventListener(type, (e) => window.__PL.push([type, performance.now(), e.pointerId, String(e.target?.className ?? '')]), { capture: true });
            }
          });
          await startFrames(page);
          await sleep(150);
          const logFrom = touch.log.length;
          await touch.start(41, fl.x, fl.y);
          await sleep(300);
          const holdAt = await page.evaluate(() => performance.now());
          const pressed = await page.evaluate(() => document.querySelector('.cot-touch .freelook')?.getAttribute('aria-pressed'));
          for (const id of [33, 34]) {
            const steps = 6;
            await touch.start(id, from.x, from.y);
            for (let i = 1; i <= steps; i++) { await touch.move(id, from.x + px * i / steps, from.y); await sleep(16); }
            await touch.end(id);
            await sleep(40);
          }
          await sleep(800);
          const liftAt = await page.evaluate(() => performance.now());
          await touch.end(41);
          await sleep(4500);
          const rows = (await stopFrames(page)).filter((r) => r[2] !== null);
          const held = readFrames(rows.filter((r) => r[0] < liftAt));
          const t0 = rows.length ? deg(wrap(rows[0][2] - rows[0][1])) : 0;
          const atLift = rows.filter((r) => r[0] < liftAt).at(-1), soon = rows.filter((r) => r[0] >= liftAt && r[0] < liftAt + 300);
          const viewJump = atLift && soon.length ? Math.max(...soon.map((r) => Math.abs(deg(wrap(r[1] - atLift[1]))))) : NaN;
          const end = rows.at(-1);
          const endTrail = end ? deg(wrap(end[2] - end[1])) - t0 : NaN;
          const after = readFrames(rows.filter((r) => r[0] >= liftAt));
          // the preconditions: without them the case proves nothing, and the run is void
          const holdRows = rows.filter((r) => r[0] >= holdAt && r[0] < liftAt);
          const unpressed = holdRows.filter((r) => !r[3]).length;
          // what the harness sent from the held finger's press to its own lift: every event lists it, and the flick fingers'
          // lifts (a touchMove left holding it alone, or the old touchEnd) are among them
          const lift41 = touch.log.findIndex((e, i) => i >= logFrom && e.lifted === 41);
          const during = touch.log.slice(logFrom, lift41 < 0 ? undefined : lift41);
          const sentLifts = during.filter((e) => e.lifted !== undefined);
          // (a touchEnd that lists the held finger lifts it: none may, before its own)
          const lifting41 = during.filter((e) => e.type === 'touchEnd' && e.ids.includes(41));
          const pageEvents = (await page.evaluate(() => window.__TL)).filter((e) => e[1] >= holdAt && e[1] < liftAt);
          const near = (t) => Math.abs(t[0] - fl.x) < 3 && Math.abs(t[1] - fl.y) < 3;
          const pageWithout41 = pageEvents.filter((e) => !e[2].some(near));
          // each flick its own press and lift on the aim pad (a flick finger left down makes the next one a pinch)
          const pointers = (await page.evaluate(() => window.__PL)).filter((e) => e[1] >= holdAt && e[1] < liftAt);
          const padPresses = pointers.filter((e) => e[0] === 'pointerdown' && e[3].includes('aimpad'));
          const padLifted = padPresses.filter((d) => pointers.some((e) => e[0] !== 'pointerdown' && e[2] === d[2] && e[1] >= d[1]));
          const pre1 = holdRows.length > 10 && unpressed === 0;
          const pre2 = sentLifts.length >= 2 && lifting41.length === 0 && pageEvents.length > 0 && pageWithout41.length === 0;
          const pre3 = padPresses.length === 2 && padLifted.length === 2;
          check('battle touch free look (precondition): the button reads pressed at every frame of the hold', pre1,
            `${holdRows.length - unpressed}/${holdRows.length} frames pressed`);
          check('battle touch free look (precondition): the held finger stays down while the others lift', pre2,
            `${lifting41.length} of ${during.length} events sent before its own lift would lift it (${sentLifts.length} other lifts); the page ${pageEvents.length - pageWithout41.length}/${pageEvents.length} touch events with a touch on the button`);
          check('battle touch free look (precondition): each flick is its own press and lift on the aim pad', pre3,
            `${padLifted.length}/${padPresses.length} presses lifted: ${JSON.stringify(pointers.map((e) => [e[0], e[2], e[3].slice(0, 16)]))}`);
          if (!pre1 || !pre2 || !pre3) check('battle touch free look: VOID (a precondition failed; the checks below prove nothing)', false, control || 'lane');
          check('battle touch free look: the button shows pressed while held', pressed === 'true', `aria-pressed ${pressed}`);
          // both flicks turn the view while it is held (one flick alone is about 54° on this pad; two, about 108°)
          check('battle touch free look: every flick turns the view while it is held', !!held && held.viewTurn < -80,
            `view ${held?.viewTurn.toFixed(1)}° for two flicks`);
          check('battle touch free look: the cap lifts (trail over 30°)', !!held && held.trailMax > CAP_DEG,
            held ? `trail max ${held.trailMax.toFixed(1)}°, view ${held.viewTurn.toFixed(1)}°` : 'no frames');
          check('battle touch free look: the gun holds while held', !!held && Math.abs(held.path) < 3,
            held ? `gun path ${held.path.toFixed(1)}° while held` : 'no frames');
          check('battle touch free look: on release the view stays and the gun swings onto it', viewJump < 2 && Math.abs(endTrail) < 4 && !!after && after.path < -10,
            `view moved ${viewJump.toFixed(1)}° in the 300 ms after release; gun path after ${after?.path.toFixed(1)}°; trail at the end ${endTrail.toFixed(1)}°`);
        }
      }
      if (errors.length) check(`touch, ${hull}: no page errors`, false, errors.slice(0, 3).join(' | '));
      await page.close();
    }
  }
} catch (error) {
  check('the run finished', false, String(error?.stack ?? error).slice(0, 400));
} finally {
  await pad?.close();
  await browser?.close().catch(() => {});
  await server?.close().catch(() => {});
}
await writeFile(`${out}/report${tag}.json`, JSON.stringify({ root, control, results }, null, 2));
const failed = results.filter((r) => !r.ok).length;
console.log(`${failed ? 'FAIL' : 'PASS'} pad-turret-follow${tag ? ` (${tag.slice(1)})` : ''}: ${results.length - failed}/${results.length}`);
process.exit(failed ? 1 : 0);
