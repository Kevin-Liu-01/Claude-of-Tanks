#!/usr/bin/env node
// A light root lends the battle-entry warms its lights, never its drawables (fx-light-root-281). Copyright (c) 2026
// Kevin B. Liu. First-party tool; see NOTICE.md.
//
// deploymentWarm.ts keeps every scene child that holds a light (a "light root") visible in each private cohort render,
// so the cohort's programs key on the production light set. The fx root holds the pooled muzzle and explosion lights
// beside fx-replay-veil, under which every effect lives: before 281 every cohort of another root drew the whole veil
// (ruinspires-gpu-step-281: a warm's stale fracture batches, 1,186-1,830 draws a frame and a multi-GB GPU step at entry).
//
// A solo battle on a pinned map (the dev server, desktop tier, the battle hold armed). From the moment the fx root is in
// the scene, a heavy mesh (a 256 x 256-segment plane) and a small sentinel sit under the veil through the whole entry.
// Every forward draw of the heavy mesh is read at renderBufferDirect (what the GPU is asked to draw): one whose stack
// passes through deploymentWarm.ts is a warm draw, and it is collateral (drawn by another root's cohort) when the
// sentinel's layers are not 0 (fx's own warm draws one fx renderable a cohort and masks the rest, the sentinel too).
// The receipt holds that the entry ran >= 20 warm renders with the plant in place, drew it as collateral 0 times, and
// that every warm render had both fx lights on its drawn path. Then, after the reveal (plant removed), the fx lights'
// light on the player's hull: through an isolated warm of the hull, the tree's module against the module before 281
// (the same frame; ON minus OFF), and through a plain render of the battle frame (--frames writes it for a cross-load A/B).
//   node tools/fx-light-root-warm.browser.selftest.mjs [--map=ruinspires] [--spec=t72b3m_bulat_m] [--json=<out>]
//     [--control] (the page loads the pre-281 deploymentWarm.ts in place of the tree's: the run must go red)
//     [--frames=<dir>] (the battle frame's OFF and ON pixels, raw RGBA 640 x 360)
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import puppeteer from 'puppeteer';
import { createServer } from 'vite';
import { launchGuardedBrowser } from './browser-launch.mjs';
import { openCaptureHold } from './capture-hold.mjs';
import { nativeBrowserLaunchOptions, verifyNativeBrowserLaunch } from './native-browser-launch.mjs';
import { BOOT_LOADED_EXPRESSION, readinessExpression } from './game-readiness.mjs';

const arg = (name, fallback) => process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback;
const MAP = arg('map', 'ruinspires');
const SPEC = arg('spec', 't72b3m_bulat_m');
const JSON_OUT = arg('json', null);
const FRAMES = arg('frames', null);
const CONTROL = process.argv.includes('--control');
const VIEW = { width: 1280, height: 720 };
// the warm before fx-light-root-281 (light roots never hidden, nothing under them hidden either)
const BEFORE_REV = '9a95336245';
const TARGET = resolve('src/engine/deploymentWarm.ts');
const BEFORE_ID = resolve('src/engine/deploymentWarm.before-281.ts');
const BEFORE_URL = '/src/engine/deploymentWarm.before-281.ts';
const before = execFileSync('git', ['show', `${BEFORE_REV}:src/engine/deploymentWarm.ts`], { encoding: 'utf8' });

let hold;
const report = { map: MAP, spec: SPEC, control: CONTROL, errors: [] };
let server, browser;
try {
  // counts draws and reads pixels, times nothing: a render hold
  hold = await openCaptureHold({ label: 'fx-light-root-warm.browser.selftest', timeoutMs: 45 * 60_000, place: 'fx-light-root-warm', lockClass: 'render' });
  server = await createServer({ root: process.cwd(), logLevel: 'error', server: { host: '127.0.0.1', port: 0, hmr: false },
    plugins: [{
      name: 'fx-light-root-before', enforce: 'pre',
      resolveId(source) { return source === BEFORE_URL ? BEFORE_ID : null; },
      load(id) {
        const file = id.split('?')[0];
        if (file === BEFORE_ID || (CONTROL && file === TARGET)) return before;
        return null;
      },
    }] });
  await server.listen();
  browser = await launchGuardedBrowser(puppeteer, nativeBrowserLaunchOptions({ headless: 'new', timeout: 60_000, protocolTimeout: 300_000,
    defaultViewport: null, args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--no-sandbox',
      '--disable-dev-shm-usage', `--window-size=${VIEW.width},${VIEW.height + 120}`] }), { label: 'fx-light-root-warm' });
  report.launch = verifyNativeBrowserLaunch(browser);
  const page = await browser.newPage();
  await page.setViewport({ ...VIEW, deviceScaleFactor: 1 });
  page.on('pageerror', (error) => report.errors.push(`pageerror: ${String(error?.message ?? error).slice(0, 300)}`));
  await page.evaluateOnNewDocument(() => {
    Document.prototype.hasFocus = () => true; // the frame scheduler presents only to a focused document
    try {
      localStorage.setItem('cot.telemetry', 'off');
      localStorage.setItem('cot.battle.times.v2', JSON.stringify(['day']));
    } catch { /* none */ }
  });
  const port = server.httpServer.address().port;
  await page.goto(`http://127.0.0.1:${port}/?nosplash=1&debug=1&telemetry=off&tier=desktop`, { waitUntil: 'domcontentloaded', timeout: 240_000 });
  await page.waitForFunction(`${BOOT_LOADED_EXPRESSION} && !!window.__DEBUG`, { timeout: 300_000, polling: 250 });

  // the plant and the draw reads, before the entry
  report.installed = await page.evaluate(async () => {
    // the page's own three (the module instance the app draws with): the exact URL main.ts imports it by (the dev server's
    // prebundle and its version query; a different query would be a second three)
    const served = await (await fetch('/src/main.ts')).text();
    const url = /["'](\/(?:[^"']*\/)?\.vite\/deps\/three\.js(?:\?[^"']*)?)["']/.exec(served)?.[1];
    if (!url) return { error: 'main.ts as served imports no prebundled three' };
    const THREE = window.__flrThree = await import(url);
    Error.stackTraceLimit = 80;
    const R = window.__DEBUG.renderer, S = window.__DEBUG.scene;
    const heavy = new THREE.Mesh(new THREE.PlaneGeometry(4, 4, 256, 256), new THREE.MeshStandardMaterial({ color: 0x808080 }));
    heavy.name = 'flr-planted-heavy'; heavy.frustumCulled = false; heavy.position.set(0, -400, 0);
    const sentinel = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.1, 0.1), new THREE.MeshBasicMaterial());
    sentinel.name = 'flr-sentinel'; sentinel.frustumCulled = false; sentinel.position.set(0, -400, 0);
    const log = window.__flr = { planted: false, plantedAt: null, warmRenders: 0, warmRendersPlanted: 0, heavyWarmDraws: 0,
      ownWarmDraws: 0, collateral: 0, collateralBy: {}, heavyOtherDraws: 0, lightsChecked: 0, lightsMissing: 0, kind: null };
    const fxRoot = () => S.children.find((child) => child.name === 'fx') ?? null;
    const onPath = (object, camera) => {
      for (let node = object; node; node = node.parent) {
        if (node.visible === false) return false;
        if (node === S) break;
      }
      return object.layers.test(camera.layers);
    };
    const plant = () => {
      if (log.planted) return;
      const veil = fxRoot()?.children.find((child) => child.name === 'fx-replay-veil');
      if (!veil) return;
      veil.add(heavy, sentinel);
      log.planted = true; log.plantedAt = Math.round(performance.now());
    };
    window.__flrUnplant = () => { heavy.removeFromParent(); sentinel.removeFromParent(); log.planted = false; };
    const render = R.render;
    R.render = function (scene, camera) {
      const outer = log.kind;
      if (scene === S) {
        plant();
        const stack = new Error().stack ?? '';
        const warm = stack.includes('/src/engine/deploymentWarm');
        log.kind = warm ? (stack.includes('renderCohort') ? 'deployment' : 'isolated') : null;
        if (warm && !log.afterReveal) {
          log.warmRenders++;
          if (log.planted) log.warmRendersPlanted++;
          const lights = [];
          fxRoot()?.traverse((object) => { if (object.isLight) lights.push(object); });
          log.lightsChecked++;
          if (lights.length < 2 || !lights.every((light) => onPath(light, camera))) log.lightsMissing++;
        }
      }
      try { return render.apply(this, arguments); } finally { log.kind = outer; }
    };
    const direct = R.renderBufferDirect;
    R.renderBufferDirect = function (camera, scene, geometry, material, object, group) {
      if (object === heavy && scene) {
        if (!log.kind) log.heavyOtherDraws++;
        else {
          log.heavyWarmDraws++;
          if (sentinel.layers.mask !== 0) { log.collateral++; log.collateralBy[log.kind] = (log.collateralBy[log.kind] ?? 0) + 1; }
          else log.ownWarmDraws++;
        }
      }
      return direct.call(this, camera, scene, geometry, material, object, group);
    };
    window.__DEBUG.battleHold.set(true);
    return { three: url, fxInScene: !!fxRoot() };
  });
  assert.ok(!report.installed?.error, report.installed?.error);

  await page.evaluate((specId, mapId) => {
    setTimeout(() => { window.__DEBUG.beginSoloBattle({ specId, mapId, randomRoster: false }); }, 0);
  }, SPEC, MAP);
  await page.waitForFunction(readinessExpression('battleRevealed'), { timeout: 420_000, polling: 100 });
  report.entry = await page.evaluate(() => { window.__flr.afterReveal = true; const { kind, ...rest } = window.__flr; window.__flrUnplant(); return rest; });
  // settle under the hold so the frame below is a still one
  await page.evaluate(() => new Promise((done) => setTimeout(done, 2500)));

  // the fx lights' light on the hull: ON minus OFF, through an isolated warm (the tree's module and the pre-281 one) and
  // through a plain render of the battle frame
  report.lighting = await page.evaluate(async (beforeUrl, wantFrames) => {
    const THREE = window.__flrThree, R = window.__DEBUG.renderer, S = window.__DEBUG.scene;
    const hull = window.__DEBUG.game?.player?.visual?.root;
    const fx = S.children.find((child) => child.name === 'fx');
    if (!hull || !fx) return { error: `no ${hull ? 'fx root' : 'player hull'}` };
    // a fixed frame: the hull from a three-quarter view in its own frame (the battle camera's framing varies run to run:
    // a control load framed a different view, 17% of the OFF frame changed), with the battle camera's layers
    const camera = new THREE.PerspectiveCamera(40, 16 / 9, 0.1, 600);
    camera.layers.mask = window.__DEBUG.camera.layers.mask;
    hull.updateWorldMatrix(true, false);
    camera.position.copy(hull.localToWorld(new THREE.Vector3(6, 4, 7)));
    const aim = new THREE.Vector3(); hull.getWorldPosition(aim); aim.y += 1;
    camera.lookAt(aim);
    camera.updateMatrixWorld(true);
    const lights = [];
    fx.traverse((object) => { if (object.isLight) lights.push(object); });
    const tree = await import('/src/engine/deploymentWarm.ts');
    const prior = await import(beforeUrl);
    const W = 640, H = 360;
    const target = new THREE.WebGLRenderTarget(W, H);
    const saved = lights.map((light) => ({ light, intensity: light.intensity, position: light.position.clone() }));
    const at = new THREE.Vector3(); hull.getWorldPosition(at);
    const place = (on) => {
      lights.forEach((light, i) => {
        light.position.set(at.x + (i ? -3 : 2.5), at.y + (i ? 2 : 3), at.z + (i ? 3 : -1));
        light.intensity = on ? (i ? 160 : 90) : 0;
        light.updateMatrixWorld(true);
      });
    };
    const frame = (draw) => {
      const previous = R.getRenderTarget();
      R.setRenderTarget(target);
      try { R.clear(); draw(); } finally { R.setRenderTarget(previous); }
      const pixels = new Uint8Array(W * H * 4);
      R.readRenderTargetPixels(target, 0, 0, W, H, pixels);
      return pixels;
    };
    const warmFrame = (module) => frame(() => {
      for (const _ of module.createIsolatedForwardWarmBatches({ scene: S, root: hull, cohortSize: Infinity,
        warmRender: () => R.render(S, camera) })) { /* one cohort */ }
    });
    const lit = (off, on) => {
      const out = new Int16Array(off.length);
      for (let i = 0; i < off.length; i++) out[i] = on[i] - off[i];
      return out;
    };
    const share = (a, test) => {
      let n = 0;
      for (let p = 0; p < a.length; p += 4) if (test(p)) n++;
      return n / (a.length / 4);
    };
    const litShare = (l) => share(l, (p) => Math.max(Math.abs(l[p]), Math.abs(l[p + 1]), Math.abs(l[p + 2])) >= 8);
    const diffShare = (a, b) => share(a, (p) => Math.max(Math.abs(a[p] - b[p]), Math.abs(a[p + 1] - b[p + 1]), Math.abs(a[p + 2] - b[p + 2])) > 2);
    const result = { lights: lights.map((light) => light.name || light.type) };
    try {
      const pair = (draw) => { place(false); const off = draw(); place(true); const on = draw(); return { off, on, lit: lit(off, on) }; };
      const tree1 = pair(() => warmFrame(tree)), tree2 = pair(() => warmFrame(tree)), was = pair(() => warmFrame(prior));
      result.warm = { litTree: litShare(tree1.lit), litBefore: litShare(was.lit),
        noise: diffShare(tree1.lit, tree2.lit), ab: diffShare(tree1.lit, was.lit) };
      const battle = pair(() => frame(() => R.render(S, camera)));
      result.battle = { lit: litShare(battle.lit) };
      if (wantFrames) result.frames = { off: Array.from(battle.off), on: Array.from(battle.on), width: W, height: H };
    } finally {
      for (const state of saved) { state.light.intensity = state.intensity; state.light.position.copy(state.position); state.light.updateMatrixWorld(true); }
      target.dispose();
    }
    return result;
  }, BEFORE_URL, !!FRAMES);
  assert.ok(!report.lighting?.error, report.lighting?.error);
  if (FRAMES) {
    mkdirSync(FRAMES, { recursive: true });
    const { off, on, width, height } = report.lighting.frames;
    writeFileSync(join(FRAMES, 'off.rgba'), Uint8Array.from(off));
    writeFileSync(join(FRAMES, 'on.rgba'), Uint8Array.from(on));
    writeFileSync(join(FRAMES, 'size.json'), JSON.stringify({ width, height }));
    delete report.lighting.frames;
  }

  const e = report.entry, w = report.lighting.warm;
  console.log(`fx-light-root-warm: ${CONTROL ? 'CONTROL (pre-281 warm) ' : ''}${MAP}; planted at ${e.plantedAt} ms; ${e.warmRendersPlanted} of ${e.warmRenders} `
    + `warm renders with the plant; heavy drawn ${e.heavyWarmDraws} in warms (${e.ownWarmDraws} by fx's own warm, ${e.collateral} collateral `
    + `${JSON.stringify(e.collateralBy)}), ${e.heavyOtherDraws} outside; fx lights missing in ${e.lightsMissing} of ${e.lightsChecked}; `
    + `warm lighting lit ${(w.litTree * 100).toFixed(2)}% / before ${(w.litBefore * 100).toFixed(2)}%, A/B ${(w.ab * 100).toFixed(3)}% `
    + `(noise ${(w.noise * 100).toFixed(3)}%); battle lit ${(report.lighting.battle.lit * 100).toFixed(2)}%`);
  // every check is read (a control's red names its collateral draws whatever else it misses)
  const failed = [];
  const check = (ok, what) => { if (!ok) failed.push(what); };
  check(report.errors.length === 0, `no page errors (${report.errors.length})`);
  check(e.warmRendersPlanted >= 20, `the entry ran >= 20 warm renders with the plant in place (${e.warmRendersPlanted})`);
  check(e.lightsMissing === 0, `every warm render had both fx lights on its drawn path (${e.lightsMissing} missed)`);
  check(w.litTree >= 0.01 && w.litBefore >= 0.01, 'the fx lights light the hull in the warm');
  check(report.lighting.battle.lit >= 0.01, 'the fx lights light the battle frame');
  check(w.ab <= w.noise + 0.001, `the warm's lighting is the pre-281 warm's (A/B ${w.ab}, noise ${w.noise})`);
  check(e.collateral === 0, `no other root's cohort drew the planted mesh under the fx veil (${e.collateral} draws)`);
  assert.deepEqual(failed, [], failed.join('; '));
  report.pass = true;
} catch (error) {
  report.pass = false;
  report.failure = String(error?.message ?? error);
  console.error(`fx-light-root-warm: FAIL ${report.failure}`);
  process.exitCode = 1;
} finally {
  if (JSON_OUT) writeFileSync(JSON_OUT, `${JSON.stringify(report, null, 2)}\n`);
  await browser?.close().catch(() => {});
  await server?.close().catch(() => {});
  try { await hold?.release(); } catch { /* the hold is reaped once this process exits */ }
}
