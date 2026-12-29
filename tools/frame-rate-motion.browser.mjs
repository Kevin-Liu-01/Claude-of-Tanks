#!/usr/bin/env node
// Frame-rate motion census (fps-292): a live solo battle driven by a SYNTHETIC frame clock, so a headless page draws at 60,
// 120 or any other rate whatever its own compositor ticks at. After the reveal the page's requestAnimationFrame and
// performance.now are the tool's: each step moves the clock by 1000 / hz ms and runs the queued callbacks once. It proves
// what the loop draws for a given clock; it says nothing about a physical 120 Hz screen (nobody looked at one here).
//
// After every drawn frame it reads what the frame drew: every visible object's world matrix, every instance matrix and
// every dynamic vertex attribute. A thing that moves on every other drawn frame only is drawn from the fixed 60 Hz step
// with nothing in between ("doubled"); a thing that moves on every drawn frame is interpolated or on the frame clock.
//
//   node tools/frame-rate-motion.browser.mjs [--hz=120] [--frames=240] [--map=verdant] [--spec=m1a1_abrams_hc]
//     [--mode=<game mode>] [--key=<presses>] [--root=<checkout>] [--rate=match|60] [--raw-shells] [--shots=<seconds>] [--out=<file>] [--census]
// --rate=60 is the control for the frame rate itself: the old 60 grid on the same screen, each picture shown twice.
// --shots follows every round in flight for that many battle seconds: where the frame drew its tracer, against where the
// simulation has the round, its muzzle and where it struck. --raw-shells is its control: rounds drawn from the raw step.
// The gun is laid on ground a few hundred metres off, so the rounds land.
// --key presses the drive key that many times on a standing tank, each at another phase of the screen and the step, and
// reports the time to the first frame drawn with the hull moved.
import { createServer } from 'vite';
import puppeteer from 'puppeteer';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { launchGuardedBrowser } from './browser-launch.mjs';
import { openCaptureHold } from './capture-hold.mjs';
import { nativeBrowserLaunchOptions } from './native-browser-launch.mjs';
import { BOOT_LOADED_EXPRESSION, readinessExpression } from './game-readiness.mjs';

const arg = (name, fallback) => process.argv.find((v) => v.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback;
const root = resolve(arg('root', process.cwd()));
const hz = Number(arg('hz', '120'));
const frames = Number(arg('frames', '240'));
const map = arg('map', 'verdant');
const spec = arg('spec', 'm1a1_abrams_hc');
const rawShells = process.argv.includes('--raw-shells');
const shotSeconds = Number(arg('shots', '0'));
const rate = arg('rate', 'match');
const mode = arg('mode', '');
const keyPresses = Number(arg('key', '0'));
const out = resolve(arg('out', '.qa-dev/frame-rate-motion/report.json'));
const port = Number(process.env.COT_CAPTURE_PREVIEW_PORT || 0);

/** In the page before any script: the frame clock, native until hold(). */
function installClock() {
  const nativeRaf = window.requestAnimationFrame.bind(window), nativeCancel = window.cancelAnimationFrame.bind(window);
  const nativeNow = performance.now.bind(performance);
  let held = false, virtual = 0, offset = 0, id = 1e6;
  let queue = new Map();
  performance.now = () => (held ? virtual : nativeNow() + offset);
  window.requestAnimationFrame = (callback) => {
    const key = ++id;
    if (held) { queue.set(key, callback); return key; }
    const native = nativeRaf((t) => { if (queue.delete(key)) callback(held ? virtual : t + offset); });
    queue.set(key, callback);
    callback.__native = native;
    return key;
  };
  window.cancelAnimationFrame = (key) => { if (!queue.delete(key)) nativeCancel(key); };
  window.__CLOCK = {
    hold() { virtual = nativeNow() + offset; held = true; },
    step(ms) {
      virtual += ms;
      const due = queue; queue = new Map();
      for (const callback of due.values()) callback(virtual);
    },
    get now() { return virtual; },
  };
}

/** In the page: step the clock `frames` times and read each drawn frame. */
function census({ hz, frames, wide }) {
  const D = window.__DEBUG, post = D.post, original = post.render;
  const channels = new Map();
  let drawn = 0, frameIndex = -1;
  const drawnAt = [], hull = [], stepsAt = [], cam = [], aim = [], shells = [];
  const hash = (array, count = array.length) => {
    let h = 0;
    const stride = Math.max(1, Math.floor(count / 4096));
    for (let i = 0; i < count; i += stride) h = (Math.imul(h, 31) + Math.fround(array[i]) * 65536) | 0;
    return h;
  };
  const note = (key, value) => {
    let c = channels.get(key);
    if (!c) { c = { last: value, since: drawn, bits: [] }; channels.set(key, c); return; }
    c.bits.push(c.last === value ? 0 : 1);
    c.last = value;
  };
  const nameOf = (o) => {
    const parts = [];
    for (let n = o; n && n !== D.scene; n = n.parent) parts.push(n.name || n.type);
    return `${parts.reverse().join('/')}#${o.id}`;
  };
  const names = new Map();
  const read = () => {
    const walk = (o) => {
      if (!o.visible) return;
      let name = names.get(o.id);
      if (!name) { name = nameOf(o); names.set(o.id, name); }
      if (wide || o.children.length === 0 || o.isMesh || o.name) note(`M ${name}`, hash(o.matrixWorld.elements));
      if (o.isInstancedMesh && o.count > 0 && o.count < 3000 && o.instanceMatrix.version > 0) note(`I ${name}`, hash(o.instanceMatrix.array, o.count * 16));
      const g = o.geometry;
      if (g?.attributes) for (const key in g.attributes) {
        const a = g.attributes[key], data = a.data ?? a;
        if (data.version > 0 && data.array.length < 400000) note(`A ${name} ${key}`, `${data.version}`);
      }
      for (const child of o.children) walk(child);
    };
    walk(D.scene);
    const player = D.game.player;
    hull.push([...player.visual.root.position.toArray(), player.visual.root.rotation.y]);
    cam.push(D.camera.position.toArray());
    aim.push(D.frameInfo.aim?.gunMarker?.toArray?.() ?? null);
    stepsAt.push(D.game.timeS);
    for (const el of document.querySelectorAll('[style*="transform"],[style*="left"]')) {
      if (!el.isConnected) continue;
      const s = el.style;
      note(`D ${el.tagName}.${String(el.className?.baseVal ?? el.className).slice(0, 60)}`, `${s.transform}|${s.left}|${s.top}`);
    }
  };
  post.render = function render(...args) {
    const result = original.apply(this, args);
    drawn++;
    drawnAt.push(frameIndex);
    read();
    return result;
  };
  try {
    for (frameIndex = 0; frameIndex < frames; frameIndex++) window.__CLOCK.step(1000 / hz);
  } finally { post.render = original; }
  const rows = [];
  for (const [key, c] of channels) {
    const changed = c.bits.reduce((a, b) => a + b, 0);
    if (changed < 6) continue;
    // over the span it moved in: how often a move is followed by a still frame and then a move
    let pairs = 0, alternate = 0;
    for (let i = 0; i + 2 < c.bits.length; i++) if (c.bits[i]) { pairs++; if (!c.bits[i + 1] && c.bits[i + 2]) alternate++; }
    rows.push({ key, frames: c.bits.length, changed, alternate: +(alternate / Math.max(1, pairs)).toFixed(3) });
  }
  return { hz, frames, drawn, drawnAt, hull, cam, aim, stepsAt, shells, rows };
}

/** In the page: lay the gun on ground 250 to 700 m off (the chase camera's own aim), then load it whenever it is empty. */
function layOnGround({ hz }) {
  const D = window.__DEBUG, player = D.game.player;
  D.flags.forceFire = false;
  let best = null;
  for (let turn = 0; turn < 16 && !best; turn++) {
    for (const pitch of [-0.02, -0.035, -0.05, -0.07]) {
      const yaw = player.state.yaw + turn * Math.PI / 8;
      D.rig.snapArcade(2, yaw, pitch);
      window.__CLOCK.step(1000 / hz); window.__CLOCK.step(1000 / hz);
      if (D.rig.aimDist > 250 && D.rig.aimDist < 700) { best = { yaw, pitch, distM: D.rig.aimDist }; break; }
    }
  }
  for (let i = 0; i < hz * 6; i++) window.__CLOCK.step(1000 / hz);
  D.flags.forceFire = true;
  return best;
}

/** In the page: press the drive key on a standing tank and time the first frame drawn with the hull moved. */
function keyDelay({ hz, presses }) {
  const D = window.__DEBUG, root = D.game.player.visual.root, original = D.post.render;
  const key = (type) => window.dispatchEvent(new KeyboardEvent(type, { code: 'KeyW', key: 'w', bubbles: true }));
  let drew = false;
  D.post.render = function render(...args) { drew = true; return original.apply(this, args); };
  const ms = 1000 / hz, delays = [];
  try {
    for (let press = 0; press < presses; press++) {
      for (let i = 0; i < hz * 4; i++) window.__CLOCK.step(ms);
      // every phase of the 60 Hz step against the screen
      window.__CLOCK.step(ms + (press / presses) * 1000 / 60);
      const at = window.__CLOCK.now, from = root.position.clone();
      key('keydown');
      let first = null, tenth = null;
      for (let i = 0; i < hz && tenth === null; i++) {
        drew = false;
        window.__CLOCK.step(ms);
        if (!drew) continue;
        const moved = Math.hypot(root.position.x - from.x, root.position.z - from.z);
        if (first === null && moved > 1e-5) first = window.__CLOCK.now - at;
        if (moved > 0.01) tenth = window.__CLOCK.now - at;
      }
      key('keyup');
      delays.push([first, tenth]);
    }
  } finally { D.post.render = original; }
  // a press falls anywhere between two callbacks: half a callback less than these on average
  const mean = (k) => +(delays.reduce((a, d) => a + (d[k] ?? NaN), 0) / delays.length - ms / 2).toFixed(2);
  return { hz, delays, meanFirstMs: mean(0), meanCentimetreMs: mean(1), worstFirstMs: +Math.max(...delays.map((d) => d[0] ?? Infinity)).toFixed(2) };
}

/** In the page: step the clock and, on every callback, read the rounds in flight and the tracers the frame drew. */
function shotCensus({ hz, seconds }) {
  const D = window.__DEBUG, game = D.game;
  let mesh = null;
  D.scene.traverse((o) => { if (o.name === 'Projectile tracers') mesh = o; });
  const rounds = new Map(), strikes = [];
  const vec = (v) => (Array.isArray(v) ? v.slice(0, 3) : [v.x, v.y, v.z]);
  const strike = (kind) => (e) => { const at = e.pos ?? e.point ?? e.hitPoint; if (e.shellId != null) strikes.push({ id: e.shellId, kind, frame, at: at ? vec(at) : null }); };
  const fired = (e) => rounds.set(e.shellId, { id: e.shellId, shooter: e.shooterId, frame, muzzle: vec(e.muzzlePos), rows: [] });
  let frame = 0;
  D.bus.on('shell:fired', fired);
  D.bus.on('shell:hit', strike('hit'));
  D.bus.on('shell:expired', strike('expired'));
  const drawn = [];
  const original = D.post.render;
  let drew = false;
  D.post.render = function render(...args) { drew = true; return original.apply(this, args); };
  const steps = [];
  try {
    for (frame = 0; frame < hz * seconds; frame++) {
      drew = false;
      if (frame % (hz * 2) === 0 && game.player.combat?.reload) game.player.combat.reload.t = 0;
      window.__CLOCK.step(1000 / hz);
      steps.push(game.timeS);
      for (const shell of game.shells) {
        const round = rounds.get(shell.id);
        if (round) round.rows.push([frame, ...vec(shell.pos), ...vec(shell.prevPos), shell.distM]);
      }
      const heads = [];
      if (mesh?.visible) {
        const head = mesh.geometry.attributes.aHead, tail = mesh.geometry.attributes.aTail;
        for (let i = 0; i < mesh.geometry.instanceCount; i++) heads.push([head.getX(i), head.getY(i), head.getZ(i), tail.getX(i), tail.getY(i), tail.getZ(i)]);
      }
      drawn.push([drew ? 1 : 0, heads]);
    }
  } finally { D.post.render = original; }
  return { hz, rounds: [...rounds.values()], strikes, drawn, steps, tracerMesh: !!mesh };
}

const hold = await openCaptureHold({ label: 'frame-rate-motion', lockClass: 'render', timeoutMs: 60000 });
let server, browser;
const errors = [];
try {
  server = await createServer({
    root, logLevel: 'error', cacheDir: resolve(dirname(out), 'vite-cache'),
    server: { host: '127.0.0.1', port, strictPort: port > 0, hmr: false, watch: { ignored: ['**/*'] } },
    plugins: rawShells ? [{ name: 'control-raw-shells', enforce: 'pre', transform(code, id) {
      if (!id.includes('/src/app/presentationMotion.ts')) return null;
      const next = code.replace('const RAW_ROUNDS = false;', 'const RAW_ROUNDS = true;');
      if (next === code) throw new Error('the control found no switch to rewrite');
      return next;
    } }] : [],
  });
  await server.listen();
  const base = `http://127.0.0.1:${server.httpServer.address().port}`;
  browser = await launchGuardedBrowser(puppeteer, nativeBrowserLaunchOptions({ headless: true,
    args: ['--use-gl=angle', '--enable-webgl', '--no-sandbox'], protocolTimeout: 300000 }), { label: 'frame-rate-motion' });
  const page = await browser.newPage();
  page.on('pageerror', (error) => errors.push(error.message));
  await page.evaluateOnNewDocument(installClock);
  await page.evaluateOnNewDocument((value) => { try { localStorage.setItem('cot.graphics.frameRate.v1', value); } catch { /* blocked */ } }, rate);
  await page.setViewport({ width: 1280, height: 800 });
  await page.goto(`${base}/?nosplash=1&tier=desktop&debug=1`, { waitUntil: 'domcontentloaded', timeout: 180000 });
  await page.waitForFunction(`${BOOT_LOADED_EXPRESSION} && !!window.__DEBUG`, { timeout: 240000 });
  console.log('garage ready');
  await page.evaluate((s, m, gameMode) => { void window.__DEBUG.startBattle(s, m, gameMode ? { gameMode } : undefined); }, spec, map, mode);
  await page.waitForFunction(`${readinessExpression('battleRevealed')} && !window.__DEBUG.rig.cinematicActive && window.__DEBUG.game.timeS > 2`, { timeout: 240000 });
  console.log('battle live');
  const driving = !shotSeconds && !keyPresses;
  if (driving) {
    await page.keyboard.down('KeyW');
    await new Promise((done) => setTimeout(done, 1500));
    await page.keyboard.down('KeyD');
    await page.evaluate(() => { window.__DEBUG.flags.forceFire = true; });
  }
  await page.evaluate(() => window.__CLOCK.hold());
  // eight seconds on the synthetic clock: the loop learns the screen's rate and climbs to it, one rate at a time (a 144 or a
  // 165 Hz screen takes two climbs), so the frames read are all at the rate it settles on
  await page.evaluate((rateHz) => { for (let i = 0; i < rateHz * 8; i++) window.__CLOCK.step(1000 / rateHz); }, hz);
  const settled = await page.evaluate(() => window.__DEBUG.frameLoopScheduler.presentation);
  const laid = shotSeconds > 0 ? await page.evaluate(layOnGround, { hz }) : null;
  const report = keyPresses > 0 ? await page.evaluate(keyDelay, { hz, presses: keyPresses }) : shotSeconds > 0 ? await page.evaluate(shotCensus, { hz, seconds: shotSeconds })
    : await page.evaluate(census, { hz, frames, wide: process.argv.includes('--census') });
  report.errors = errors; report.map = map; report.root = root; report.rawShells = rawShells; report.rate = rate; report.laid = laid; report.mode = mode; report.settled = settled;
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, JSON.stringify(report));
  report.loop = await page.evaluate(() => window.__DEBUG.frameLoopScheduler);
  writeFileSync(out, JSON.stringify(report));
  console.log('loop', JSON.stringify(report.loop));
  if (report.loop.presentation.climbs !== settled.climbs || report.loop.presentation.falls !== settled.falls) console.log('the rate changed while the frames were read: no steady reading');
  if (keyPresses > 0) console.log(`hz ${hz} rate ${rate}: key to drawn hull, mean ${report.meanFirstMs} ms to its first move, ${report.meanCentimetreMs} ms to a centimetre, worst first ${report.worstFirstMs} ms`);
  if (shotSeconds > 0) console.log(`laid ${JSON.stringify(laid)}; ${report.rounds.length} rounds, ${report.strikes.length} strikes, errors ${errors.length}`);
  const doubled = (report.rows ?? []).filter((row) => row.alternate > 0.6);
  if (report.rows) console.log(`hz ${hz}: ${report.drawn} drawn of ${frames} callbacks; ${report.rows.length} moving channels, ${doubled.length} doubled; errors ${errors.length}`);
} finally {
  await browser?.close().catch(() => {});
  await server?.close().catch(() => {});
  await hold?.release();
}
