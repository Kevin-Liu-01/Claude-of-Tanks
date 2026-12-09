#!/usr/bin/env node
// mobile-controls-283: the phone controller's hit boxes, larger than its drawn keys, proved by real touches on a paired
// phone in a live tank battle (Kevin 2026-12-08: "do the thing where hitboxes are larger than the actual buttons so theyre
// easier to hit"; docs/MOBILE-CONTROLS.md, src/ui/touchHitAreas.ts, src/pad/padLayout.ts PAD_CONTROL_SELECTOR).
//
// In landscape and in portrait turned a quarter, every visible key and FIRE:
//   - has a hit box of at least TOUCH_HIT_MIN px and owns its centre (the rule, and the browser's hit test);
//   - hears a real touch in the ring just outside its face (7 px out, each side and corner), skipping points on or within
//     8 px of another control's face: the key shows pressed (is-down) while the finger is on it;
// FIRE's collar (the ring round the button) is FIRE's; and a touch deep in the sight, clear of every hit box, still aims.
// Pause and Options are checked for size and centre, never pressed (they would pause the battle or open a sheet), and so
// is the scope (its press brings the zoom keys, which lays the arc out again).
// --root=<checkout> serves another tree: a base checkout must fail the ring (it has no router).
// (mobile-controls-283 L1) no two controls' hit boxes overlap (every gap past both pads), and the stick's and the sight's
// drawn areas go to report.json's areas; --areas-from=<a report.json> checks each pad is at least as large as there (the
// base's: Kevin's two pads get no smaller). --deck=edge|row lays the deck where that trial puts it (padLayout.ts
// PadDeckPlace), named in every label.
//
//   node tools/pad-hit-areas.browser.mjs [--port=<n>] [--root=<checkout>] [--mode=<game mode>] [--deck=edge|row]
//     [--areas-from=<report.json>] [--out=<dir>]
// Exit 0 when every check passes, 1 otherwise.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { openPairedPad, padPhoneView } from './pad-pair.mjs';
import { PAD_CONTROL_SELECTOR } from '../src/pad/padLayout.ts';
import { TOUCH_HIT_MIN, resolveTouchTarget, touchHitRect } from '../src/ui/touchHitAreas.ts';

const lane = resolve(new URL('..', import.meta.url).pathname);
const arg = (name, fallback) => process.argv.find((v) => v.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback;
const root = resolve(arg('root', lane));
const out = resolve(arg('out', '.qa-dev/pad-hit-areas'));
const port = Number(arg('port', process.env.COT_CAPTURE_PREVIEW_PORT || 5794));
await mkdir(out, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [];
const check = (name, ok, detail = '') => {
  results.push({ name, ok: !!ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? `: ${detail}` : ''}`);
};
const NEAR = 8;
// 7 px out: inside the 8 px pad, past the browser's own touch adjustment (a touch 5 px off a face can land on it)
const OUT = 7;
const CASES = [['landscape', { width: 844, height: 390 }], ['portrait', { width: 390, height: 844 }]];
// --mode=<game mode>: a mode's own panel (Sword Tanks deals a wider shell deck and a narrower sight)
const gameMode = arg('mode', 'standard');
const deck = arg('deck', '');
const areasFrom = arg('areas-from', '');
const baseAreas = areasFrom ? JSON.parse(await readFile(areasFrom, 'utf8')).areas ?? {} : null;
const areas = {};

let pad = null;
try {
  pad = await openPairedPad({ root, port, label: 'pad-hit-areas', phone: CASES[0][1], gameMode,
    cacheDir: root === lane ? undefined : resolve(out, 'vite-cache'), phoneStorage: deck ? { 'cot.pad.deckTrial': deck } : {} });
  const { phone, errors } = pad;
  for (const [view, viewport] of CASES) {
    const label = [deck, gameMode === 'standard' ? '' : gameMode, view].filter(Boolean).join('-');
    await phone.setViewport(padPhoneView(viewport));
    await sleep(900);
    const controls = await phone.evaluate((selector) => {
      window.__PHA ??= 0;
      return [...document.querySelectorAll(selector)].filter((el) => el.checkVisibility({ checkVisibilityCSS: true })
        && getComputedStyle(el).pointerEvents !== 'none').map((el) => {
        el.dataset.phaIdx ??= String(window.__PHA++);
        const r = el.getBoundingClientRect();
        const cx = (r.left + r.right) / 2, cy = (r.top + r.bottom) / 2;
        const hit = document.elementFromPoint(cx, cy);
        return { idx: Number(el.dataset.phaIdx), name: el.dataset.id ?? el.getAttribute('aria-label') ?? el.className,
          skip: el.matches('[data-pause],[data-menu],[data-id="sniperToggle"]'), isFire: el.classList.contains('pad-fire'), drawn: { left: r.left, top: r.top, right: r.right, bottom: r.bottom },
          centreOwn: !!hit && (hit === el || el.contains(hit)) };
      });
    }, PAD_CONTROL_SELECTOR);
    check(`${label}: controls present`, controls.length >= 10, `${controls.length}`);
    const boxes = controls.map((c) => ({ key: c.idx, drawn: c.drawn }));
    // L1: no two hit boxes overlap (a shared edge is no overlap; half a pixel for the layout's rounding)
    const overlaps = [];
    controls.forEach((a, i) => controls.slice(i + 1).forEach((b) => {
      const p = touchHitRect(a.drawn), q = touchHitRect(b.drawn);
      const w = Math.min(p.right, q.right) - Math.max(p.left, q.left), h = Math.min(p.bottom, q.bottom) - Math.max(p.top, q.top);
      if (w > 0.5 && h > 0.5) overlaps.push(`${a.name}/${b.name} ${w.toFixed(1)}x${h.toFixed(1)}`);
    }));
    check(`${label}: no two hit boxes overlap`, overlaps.length === 0, overlaps.slice(0, 4).join('; '));
    // the two pads' drawn areas (their own layout boxes: a turned frame's bounding box would be the same area)
    const padArea = await phone.evaluate(() => Object.fromEntries(['.pad-stick', '.pad-aim'].map((s) => {
      const el = document.querySelector(s);
      return [s.slice(5), el ? el.offsetWidth * el.offsetHeight : 0];
    })));
    areas[label.replace(/^(edge|row)-/, '')] = padArea;
    if (baseAreas) {
      const was = baseAreas[label.replace(/^(edge|row)-/, '')];
      for (const [zone, now] of Object.entries(padArea)) {
        check(`${label}: the ${zone} pad is no smaller than the base's`, !!was && now >= was[zone], `${now} px² (base ${was?.[zone]})`);
      }
    }
    for (const c of controls) {
      const h = touchHitRect(c.drawn);
      check(`${label} ${c.name}: hit box >= ${TOUCH_HIT_MIN}`, h.right - h.left >= TOUCH_HIT_MIN - 0.01 && h.bottom - h.top >= TOUCH_HIT_MIN - 0.01);
      const cx = (c.drawn.left + c.drawn.right) / 2, cy = (c.drawn.top + c.drawn.bottom) / 2;
      check(`${label} ${c.name}: its centre is its own`, c.centreOwn && resolveTouchTarget(cx, cy, boxes) === c.idx);
    }
    // the ring: a real touch just outside each face, clear of every other face, must press that control
    const pressedAt = async (x, y, idx) => {
      await phone.touchscreen.touchStart(x, y);
      await sleep(120);
      const down = await phone.evaluate((i) => document.querySelector(`[data-pha-idx="${i}"]`)?.classList.contains('is-down') ?? false, idx);
      await phone.touchscreen.touchEnd();
      await sleep(160);
      return down;
    };
    let ringTried = 0, ringHeard = 0;
    const misses = [];
    for (const c of controls) {
      if (c.skip) continue;
      const { left, top, right, bottom } = c.drawn;
      const cx = (left + right) / 2, cy = (top + bottom) / 2;
      const points = [[cx, top - OUT], [cx, bottom + OUT], [left - OUT, cy], [right + OUT, cy],
        [left - OUT, top - OUT], [right + OUT, top - OUT], [left - OUT, bottom + OUT], [right + OUT, bottom + OUT]];
      for (const [x, y] of points) {
        if (x < 1 || y < 1 || x > viewport.width - 1 || y > viewport.height - 1) continue;
        const crowded = controls.some((o) => o.idx !== c.idx && x > o.drawn.left - NEAR && x < o.drawn.right + NEAR
          && y > o.drawn.top - NEAR && y < o.drawn.bottom + NEAR);
        if (crowded || resolveTouchTarget(x, y, boxes) !== c.idx) continue;
        ringTried++;
        if (await pressedAt(x, y, c.idx)) ringHeard++; else misses.push(`${c.name} @${Math.round(x)},${Math.round(y)}`);
      }
    }
    check(`${label}: every ring touch presses its control`, ringTried > 20 && ringHeard === ringTried,
      `${ringHeard}/${ringTried}${misses.length ? `; missed ${misses.slice(0, 4).join(', ')}` : ''}`);
    // FIRE's collar
    const fire = controls.find((c) => c.isFire);
    const collar = await phone.evaluate(() => {
      const t = document.querySelector('.pad-trigger').getBoundingClientRect(), f = document.querySelector('.pad-fire').getBoundingClientRect();
      return { x: (f.left + f.right) / 2, y: (t.top + f.top) / 2 };
    });
    check(`${label}: a touch on FIRE's collar fires`, !!fire && await pressedAt(collar.x, collar.y, fire.idx), `at ${Math.round(collar.x)},${Math.round(collar.y)}`);
    // deep in the sight, clear of every hit box: still aims
    const deep = await phone.evaluate(() => { const r = document.querySelector('.pad-aim').getBoundingClientRect(); return [r.left, r.top, r.right, r.bottom]; });
    let spot = null;
    for (let fy = 0.15; fy < 0.9 && !spot; fy += 0.05) for (let fx = 0.15; fx < 0.9 && !spot; fx += 0.05) {
      const x = deep[0] + (deep[2] - deep[0]) * fx, y = deep[1] + (deep[3] - deep[1]) * fy;
      if (controls.every((c) => { const h = touchHitRect(c.drawn); return x < h.left - NEAR || x > h.right + NEAR || y < h.top - NEAR || y > h.bottom + NEAR; })) spot = [x, y];
    }
    if (spot) {
      const before = await phone.evaluate(() => window.__COT_PAD_PHONE.aimX);
      // along the frame's own x (a turned portrait frame draws it down or up the screen): the debug total is the x one
      const [rx, ry] = await phone.evaluate(() => {
        const m = new DOMMatrix(getComputedStyle(document.querySelector('.pad[data-frame]')).transform);
        const len = Math.hypot(m.a, m.b) || 1;
        return [m.a / len, m.b / len];
      });
      await phone.touchscreen.touchStart(spot[0], spot[1]);
      for (let i = 1; i <= 15; i++) { await phone.touchscreen.touchMove(spot[0] + rx * i * 2, spot[1] + ry * i * 2); await sleep(25); }
      await phone.touchscreen.touchEnd();
      await sleep(200);
      const after = await phone.evaluate(() => window.__COT_PAD_PHONE.aimX);
      check(`${label}: a drag deep in the sight still aims`, Math.abs(after - before) > 5, `aim total ${before} -> ${after}`);
    } else check(`${label}: a spot deep in the sight clear of every hit box`, false, 'none found');
    await phone.screenshot({ path: `${out}/phone-${label}.png` });
  }
  if (errors.length) check('no page errors', false, errors.slice(0, 3).join(' | '));
} catch (error) {
  check('the run finished', false, String(error?.stack ?? error).slice(0, 400));
} finally {
  await pad?.close();
}
await writeFile(`${out}/report.json`, JSON.stringify({ root, deck, areas, results }, null, 2));
const failed = results.filter((r) => !r.ok).length;
console.log(`${failed ? 'FAIL' : 'PASS'} pad-hit-areas: ${results.length - failed}/${results.length}`);
process.exit(failed ? 1 : 0);
