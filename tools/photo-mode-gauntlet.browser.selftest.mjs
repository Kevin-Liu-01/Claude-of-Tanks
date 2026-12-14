#!/usr/bin/env node
// photo-mode-gauntlet.browser.selftest (photo-gauntlet-284): the gauntlet's two 283 defects, each with its control.
//
// 1. --url was documented and never read: every release "live smoke" (282 on 12-10, 283 on 12-11) ran a dev server of the
//    checkout and tested source, not production. Here: the command line takes --url as an origin (a path, an unknown
//    option or --url with --root is a usage error); servePages starts no server for --url; and servedProblems, read off
//    real pages' origins, passes a page on --url's origin and FAILs the planted unused --url (the pages on a dev server's
//    origin, as 282 and 283 ran) and a run that started a server.
// 2. The page drew no animation frame for 900 s after the capture hold's thaw. Every frame wait is bounded now: a thawed
//    page gives its frames; a planted never-thawed page (frozen, as the queue leaves it) is caught within the bound, named
//    as not answering; a page thawed without being shown again (lifecycle active only: timers run, nothing draws) is
//    caught by the stall bound (no frame for 3 s, well inside its 60 s overall bound) with its frame production read:
//    0 frames, hidden, its timers running.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import puppeteer from 'puppeteer';
import { launchGuardedBrowser } from './browser-launch.mjs';
import { freezePage, openCaptureHold, thawPage } from './capture-hold.mjs';
import { FrameWaitError, frames, LIFECYCLE_LOG_SCRIPT, originOf, parseGauntletArgs, servePages, servedProblems } from './photo-mode-gauntlet.browser.mjs';

// ---- the command line (no browser) ----
const usage = (argv) => assert.throws(() => parseGauntletArgs(argv), (error) => error.usage === true, `usage error: ${argv.join(' ')}`);
assert.equal(parseGauntletArgs(['--url=https://cot.kevinliu.studio']).url, 'https://cot.kevinliu.studio');
assert.equal(parseGauntletArgs(['--url=http://127.0.0.1:4173/']).url, 'http://127.0.0.1:4173', 'a trailing slash is the origin');
assert.equal(parseGauntletArgs([]).url, null);
assert.deepEqual(parseGauntletArgs(['--only=desktop-en,touch-zh']).only, ['desktop-en', 'touch-zh']);
usage(['--url=https://cot.kevinliu.studio/cn']); // a path is not an origin
usage(['--url=ftp://example.test']);
usage(['--url=']);
usage(['--url=https://cot.kevinliu.studio', '--root=/tmp/x']);
usage(['--urll=https://cot.kevinliu.studio']); // a misspelt flag is refused, never ignored
usage(['--only=desktop-fr']);

// ---- servePages: --url starts nothing; no --url starts the dev server of --root ----
const starts = [];
const stub = async (options) => { starts.push(options); return { url: 'http://127.0.0.1:5999', close: async () => {} }; };
assert.deepEqual(await servePages({ url: 'https://cot.kevinliu.studio', root: null }, { start: stub }), { origin: 'https://cot.kevinliu.studio', server: null });
assert.equal(starts.length, 0, '--url starts no server');
const dev = await servePages({ url: null, root: '/checkout' }, { start: stub });
assert.equal(dev.origin, 'http://127.0.0.1:5999');
assert.deepEqual(starts, [{ root: '/checkout', mode: 'dev' }]);

// ---- the browser half: two local origins, a fixture page that draws on every frame ----
const FIXTURE = `<!doctype html><html><head><meta charset="utf-8"><link rel="icon" href="data:,"></head><body>
<canvas id="c" width="320" height="200"></canvas><script>
const gl = document.getElementById('c').getContext('webgl2');
const draw = () => { if (gl) { gl.clearColor(Math.random(), 0.2, 0.3, 1); gl.clear(gl.COLOR_BUFFER_BIT); } requestAnimationFrame(draw); };
requestAnimationFrame(draw);
</script></body></html>`;
const serve = () => new Promise((done) => {
  const server = createServer((request, response) => { response.setHeader('Content-Type', 'text/html'); response.end(FIXTURE); });
  server.listen(0, '127.0.0.1', () => done({ server, origin: `http://127.0.0.1:${server.address().port}` }));
});

let hold, browser;
const servers = [];
try {
  hold = await openCaptureHold({ label: 'photo-mode-gauntlet.browser.selftest', lockClass: 'render', timeoutMs: 45 * 60_000 });
  const built = await serve(), devServer = await serve();
  servers.push(built.server, devServer.server);
  browser = await launchGuardedBrowser(puppeteer, { headless: 'new', timeout: 60_000, protocolTimeout: 120_000,
    args: ['--use-gl=angle', '--enable-webgl', '--ignore-gpu-blocklist', '--no-sandbox', '--disable-dev-shm-usage',
      '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows'] },
  { label: 'photo-mode-gauntlet.browser.selftest' });
  const open = async (origin) => {
    const context = await browser.createBrowserContext();
    const page = await context.newPage();
    await page.evaluateOnNewDocument(LIFECYCLE_LOG_SCRIPT);
    await page.setViewport({ width: 800, height: 600 });
    await page.goto(`${origin}/`, { waitUntil: 'domcontentloaded' });
    await frames(page, 4, { label: 'fixture up' });
    return page;
  };

  // 1. --url used: the page is on the built origin, no server started -> no problem
  const onBuilt = await open(built.origin);
  assert.deepEqual(servedProblems({ url: built.origin, serverStarted: false, at: 'the warm', origins: { 'desktop-en': originOf(onBuilt) } }), []);
  // control: the planted unused --url (the pages on a dev server's origin, as 282's and 283's live smokes ran) FAILs
  const onDev = await open(devServer.origin);
  const unused = servedProblems({ url: built.origin, serverStarted: false, at: 'the warm', origins: { 'desktop-en': originOf(onDev) } });
  assert.equal(unused.length, 1);
  assert.match(unused[0], /--url given but unused: desktop-en loaded http:\/\/127\.0\.0\.1:\d+, not http:\/\/127\.0\.0\.1:\d+/);
  // control: a server started under --url FAILs, and so does a run with no page at all
  assert.match(servedProblems({ url: built.origin, serverStarted: true, at: 'the warm', origins: { 'desktop-en': originOf(onBuilt) } })[0], /a dev server was started/);
  assert.match(servedProblems({ url: built.origin, serverStarted: false, at: 'the end', origins: {} })[0], /no page loaded/);
  // without --url the check has nothing to hold
  assert.deepEqual(servedProblems({ url: null, serverStarted: true, at: 'the warm', origins: { 'desktop-en': originOf(onDev) } }), []);
  console.log('ok --url: used passes; planted unused (dev origin), a started server and no page FAIL');

  // 2a. frozen and thawed as runWarmHold does: the frames come
  const thawed = onBuilt;
  const session = await freezePage(thawed);
  await new Promise((done) => setTimeout(done, 500));
  await thawPage(thawed, session);
  await frames(thawed, 10, { timeoutMs: 10_000, label: 'thawed' });
  console.log('ok a thawed page gives its frames');

  // 2b. control: a planted never-thawed page is caught within its bound, as not answering
  const BOUND_MS = 3_000;
  await freezePage(onDev);
  let started = Date.now();
  let error = await frames(onDev, 10, { timeoutMs: BOUND_MS, stallMs: BOUND_MS, label: 'never thawed' }).then(() => null, (caught) => caught);
  let tookMs = Date.now() - started;
  assert.ok(error instanceof FrameWaitError, `a never-thawed page fails the wait (${error})`);
  assert.match(error.message, /never thawed: the page did not answer/);
  assert.match(error.message, /"answered":false/);
  // which bound fired is the verdict (its time is printed, not judged: tools/wall-clock-census.mjs): the wait's own
  // answer bound, not the 900 s protocol timeout the 283 diagnosis hit (a hang here is the runner's red)
  assert.match(error.message, /\(stall bound 3000 ms, 3000 ms in all\)/);
  console.log(`ok a never-thawed page is caught in ${tookMs} ms (bound ${BOUND_MS} ms): ${error.message.slice(0, 160)}`);

  // 2c. control: thawed but never shown again (lifecycle active only): the timers run, nothing draws; caught and read
  const hiddenPage = await open(built.origin);
  const hiddenSession = await freezePage(hiddenPage);
  await hiddenSession.send('Page.setWebLifecycleState', { state: 'active' });
  started = Date.now();
  error = await frames(hiddenPage, 10, { timeoutMs: 60_000, stallMs: BOUND_MS, label: 'active, hidden' }).then(() => null, (caught) => caught);
  tookMs = Date.now() - started;
  assert.ok(error instanceof FrameWaitError, `a hidden page fails the wait (${error})`);
  assert.match(error.message, /active, hidden: 0 of 10 animation frames, no frame for \d+ ms/, 'caught by the stall bound, not the overall one');
  const report = JSON.parse(error.message.slice(error.message.indexOf('{')));
  assert.equal(report.answered, true);
  assert.equal(report.rafCallbacks, 0);
  assert.equal(report.visibilityState, 'hidden');
  assert.ok(report.timerTicks > 0, 'its timers ran: thawed, not frozen');
  assert.ok(report.lifecycle.some((edge) => edge.startsWith('resume@')), 'the resume is in its lifecycle log');
  console.log(`ok a thawed-but-hidden page is caught in ${tookMs} ms with its production: ${JSON.stringify(report)}`);
  console.log('photo-mode-gauntlet.browser.selftest: ok');
} finally {
  await browser?.close().catch(() => {});
  for (const server of servers) server.close();
  await hold?.release();
}
