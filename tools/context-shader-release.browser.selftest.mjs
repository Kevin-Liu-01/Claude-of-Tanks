#!/usr/bin/env node
// context-shader-release.browser.selftest (roster-growth-279): on a real WebGL2 context, the renderer context's lifetime
// wrapper (src/engine/contextResourceLifetime.ts) deletes a program's attached shaders with it, and that is safe when a
// shader is shared by a second live program. Three never shares one (WebGLProgram makes its own two per program), but
// GL defers a shared shader's delete until it is detached everywhere, and this pins that on the browser's own GL:
//   - a program released undrawn (three's onFirstUse never ran) gives up both shaders; control: the native
//     deleteProgram leaves them alive (the leak the Garage-return probe's shader census counted, +30 per map);
//   - two live programs share a vertex shader; deleting one leaves the other drawing, attached to both shaders and
//     relinking, the shared shader only flagged (DELETE_STATUS); deleting the second then frees it; no GL error anywhere.
import { launchGuardedBrowser } from './browser-launch.mjs';
import assert from 'node:assert/strict';
import puppeteer from 'puppeteer';
import { createServer } from 'vite';
import { openCaptureHold } from './capture-hold.mjs';

const FIXTURE = `<!doctype html><html><head><meta charset="utf-8"><link rel="icon" href="data:,"></head><body>
<script type="module">
  try {
    const { installContextResourceLifetime } = await import('/src/engine/contextResourceLifetime.ts');
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 1;
    const gl = canvas.getContext('webgl2', { preserveDrawingBuffer: true, antialias: false });
    const nativeDeleteProgram = WebGL2RenderingContext.prototype.deleteProgram;
    installContextResourceLifetime(gl, canvas);
    const VS = '#version 300 es\\nvoid main() { gl_Position = vec4(0.0, 0.0, 0.0, 1.0); gl_PointSize = 1.0; }';
    const FS = (rgb) => '#version 300 es\\nprecision mediump float; out vec4 c; void main() { c = vec4(' + rgb + ', 1.0); }';
    const shader = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); return s; };
    const program = (vs, fs) => { const p = gl.createProgram(); gl.attachShader(p, vs); gl.attachShader(p, fs); gl.linkProgram(p); return p; };
    const draw = (p) => {
      gl.useProgram(p); gl.clearColor(0, 0, 0, 1); gl.clear(gl.COLOR_BUFFER_BIT); gl.drawArrays(gl.POINTS, 0, 1);
      const px = new Uint8Array(4); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); gl.useProgram(null); return [...px];
    };
    const alive = (...objects) => objects.map((o) => (o instanceof WebGLShader ? gl.isShader(o) : gl.isProgram(o)));
    const r = {};
    { // three's shape: its own two shaders, released undrawn
      const vs = shader(gl.VERTEX_SHADER, VS), fs = shader(gl.FRAGMENT_SHADER, FS('1.0, 0.0, 0.0'));
      const p = program(vs, fs);
      gl.deleteProgram(p);
      r.own = alive(vs, fs, p);
    }
    { // control: the native deleteProgram alone
      const vs = shader(gl.VERTEX_SHADER, VS), fs = shader(gl.FRAGMENT_SHADER, FS('1.0, 0.0, 0.0'));
      const p = program(vs, fs);
      nativeDeleteProgram.call(gl, p);
      r.control = alive(vs, fs, p);
    }
    { // one vertex shader shared by two live programs
      const vs = shader(gl.VERTEX_SHADER, VS);
      const fa = shader(gl.FRAGMENT_SHADER, FS('1.0, 0.0, 0.0')), fb = shader(gl.FRAGMENT_SHADER, FS('0.0, 1.0, 0.0'));
      const a = program(vs, fa), b = program(vs, fb);
      r.linked = [gl.getProgramParameter(a, gl.LINK_STATUS), gl.getProgramParameter(b, gl.LINK_STATUS)];
      r.before = draw(b);
      gl.deleteProgram(a);
      r.sharedFlagged = gl.getShaderParameter(vs, gl.DELETE_STATUS);
      r.attachedToB = gl.getAttachedShaders(b).length;
      r.drawAfter = draw(b);
      gl.linkProgram(b);
      r.relinked = gl.getProgramParameter(b, gl.LINK_STATUS);
      r.drawRelinked = draw(b);
      r.errorWhileShared = gl.getError();
      gl.deleteProgram(b);
      r.afterBoth = alive(vs, fa, fb, a, b);
      r.errorAfter = gl.getError();
    }
    window.__RESULT = r;
    window.__READY = 'ok';
  } catch (error) { window.__READY = String(error && error.stack || error); }
</script></body></html>`;

async function bounded(promise, ms, label) {
  let timer;
  try {
    return await Promise.race([promise, new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(`${label} timed out`)), ms); })]);
  } finally { clearTimeout(timer); }
}

let hold, server, browser;
const report = { errors: [] };
try {
  hold = await openCaptureHold({ label: 'context-shader-release.browser.selftest', lockClass: 'render', timeoutMs: 45 * 60_000 });
  server = await createServer({ root: process.cwd(), logLevel: 'error',
    server: { host: '127.0.0.1', port: 0, hmr: false, watch: null },
    plugins: [{ name: 'context-shader-release-fixture', enforce: 'pre', configureServer(instance) {
      instance.middlewares.use((request, response, next) => {
        if (!request.url?.startsWith('/__context_shader_release')) return next();
        response.setHeader('Content-Type', 'text/html');
        response.end(FIXTURE);
      });
    } }],
  });
  await server.listen();
  browser = await launchGuardedBrowser(puppeteer, { headless: 'new', timeout: 30_000, protocolTimeout: 120_000,
    args: ['--use-gl=angle', '--enable-webgl', '--no-sandbox', '--disable-dev-shm-usage'] }, { label: 'context-shader-release.browser.selftest' });
  const page = await browser.newPage();
  page.on('pageerror', (error) => report.errors.push(String(error)));
  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/__context_shader_release`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.__READY, { timeout: 120_000 });
  assert.equal(await page.evaluate(() => window.__READY), 'ok', 'the fixture ran');
  const r = report.result = await page.evaluate(() => window.__RESULT);
  assert.deepEqual(r.own, [false, false, false], 'a program released undrawn takes both its shaders with it');
  assert.deepEqual(r.control, [true, true, false], 'control: the native deleteProgram leaves both shaders alive');
  assert.deepEqual(r.linked, [true, true]);
  assert.deepEqual(r.before, [0, 255, 0, 255], 'the second program draws green');
  assert.equal(r.sharedFlagged, true, 'deleting the first program only flags the shared shader');
  assert.equal(r.attachedToB, 2, 'which stays attached to the second');
  assert.deepEqual(r.drawAfter, [0, 255, 0, 255], 'the second program still draws');
  assert.equal(r.relinked, true, 'and relinks with the flagged shader');
  assert.deepEqual(r.drawRelinked, [0, 255, 0, 255]);
  assert.equal(r.errorWhileShared, 0, 'no GL error while the shader was shared');
  assert.deepEqual(r.afterBoth, [false, false, false, false, false], 'deleting the second frees the shared shader');
  assert.equal(r.errorAfter, 0);
} catch (error) {
  report.errors.push(String(error?.stack || error));
} finally {
  if (browser) {
    try { await bounded(browser.close(), 15_000, 'browser close'); } catch (error) { browser.process()?.kill('SIGKILL'); report.errors.push(String(error)); }
  }
  if (server) {
    try { await bounded(server.close(), 10_000, 'server close'); } catch (error) { report.errors.push(String(error)); }
  }
  await hold?.release();
}
report.ok = report.errors.length === 0;
console.log(report.ok
  ? 'context-shader-release.browser.selftest: a deleted program frees its shaders (native control leaks them); a shader shared by a live program stays usable until its last program goes PASS'
  : JSON.stringify(report, null, 2));
if (!report.ok) process.exitCode = 1;
