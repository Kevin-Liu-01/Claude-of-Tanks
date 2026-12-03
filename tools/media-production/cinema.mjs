#!/usr/bin/env node
// Scene Studio cinema masters (docs/MEDIA-PRODUCTION.md "Cinema masters").
//
// Renders Studio scenes through the deterministic accumulation film renderer
// (src/game/studioFilm.ts: shutter-sampled motion blur, jittered anti-aliasing,
// speed ramps) at native landscape / portrait / square sizes up to 2160p,
// writes the lossless PNG sequence, then a ProRes 422 HQ master and an H.264
// proxy, plus supersampled stills. Receipts, digests, resume and the shared
// capture lock follow produce.mjs. `--jobs=file.json` renders several jobs in
// one browser session and one capture-lock hold (a trailer's shot list).
import { browserGuardOf, launchGuardedBrowser } from '../browser-launch.mjs';
import { createServer } from 'vite';
import puppeteer from 'puppeteer';
import { copyFileSync, mkdirSync, writeFileSync, readFileSync, existsSync, unlinkSync, readdirSync, createReadStream, rmSync, statSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { resolve, join, dirname } from 'node:path';
import { execFileSync } from 'node:child_process';
import { openCaptureHold } from '../capture-hold.mjs';
import { stampBehindWaiting, ticketAt } from '../capture-lock.mjs';
import { browserRecord, digest, requireBrowserPerMap, sourceDigest, contactSheet, leaseClock, cinemaLeaseMs, CINEMA_LEASE_CAP_MIN } from './pipeline.mjs';
import { loopKeys, loopScene, readLens, stillScene, LOOP, STILL_FX_MS, TAKE_MS } from './mapsR1Lenses.mjs';
import { WRAP, blendBytes, clockDrift, composeLoop, wrapPlan, wrapStep } from './loopWrap.mjs';
import { CINEMA_LEASE_OVER_EXIT } from './lease-exit.mjs';
import { normalizeFilm, filmOutputSize, createFilmPlan } from '../../src/game/studioFilmPlan.ts';

const JOB_OPTIONS = ['scene', 'formats', 'resolution', 'fps', 'samples', 'max-samples', 'shutter', 'filter', 'shake', 'start-ms', 'end-ms',
  'frames', 'stills', 'still-samples', 'still-exposure-ms', 'still-max-samples', 'supersample', 'film', 'master', 'proxy',
  'keep-frames', 'out', 'resume', 'lens', 'lens-part'];
const OPTIONS = [...JOB_OPTIONS, 'jobs', 'port', 'cache-dir', 'ticket-stamp', 'lease-min', 'fresh-page', 'batch-receipt'];
const help = `npm run media:cinema -- --scene=scene.json [--formats=landscape,portrait,square] [--resolution=1080|1440|2160]
  [--fps=24|30|60] [--samples=1-64] [--max-samples=<samples>-128] [--shutter=0-360] [--filter=gaussian|box] [--shake=0-2]
  [--start-ms=0] [--end-ms=<storyboard>] [--frames=<limit>] [--stills=<timeline ms,...>] [--still-samples=32]
  [--still-exposure-ms=0-1000] [--still-max-samples=<still-samples>-128]
  [--supersample=1-2] [--film=true|false] [--master=prores|none] [--proxy=true|false] [--keep-frames=false]
  [--out=shots/cinema] [--resume=true] [--port=5381] [--cache-dir=<vite cache>] [--ticket-stamp=<ms>] [--lease-min=<minutes>]
  or --jobs=jobs.json: an array of jobs with the same keys (without "--"); every job needs its own "out".
  or --lens=<MapId> --lens-part=still|loop: the battlefield picker's saved lens (maps-r1-lenses/<MapId>.json): the card
  still (2160p, at ${STILL_FX_MS} ms, no film) or its 6 s hover loop (1080p30, derived from the lens; H.264 proxy, no master).
--batch-receipt=<path> writes the batch's per-job browser records there (requireBrowserPerMap; one browser per job).
--ticket-stamp joins the capture queue at that place (a run split over leases keeps its first ticket's place);
--lease-min ends the capture lease before a film that would carry it past the budget, exit ${CINEMA_LEASE_OVER_EXIT}: resume the rest.
  The budget is the 18-min hold cap unless --lease-min asks for less; a take still running two minutes past it stops at
  its next frame (exit ${CINEMA_LEASE_OVER_EXIT}; the resumed batch renders it again).
--fresh-page=0 keeps one page for the whole batch; by default a film that follows another loads the Studio afresh.
Film settings default to the scene's "film" block, then the Studio defaults (30 fps, 180°, 8 samples
adaptive to 64 on fast motion, gaussian). Speed ramps come from the scene's film.speed keys.`;
if (process.argv.includes('--help')) { console.log(help); process.exit(0); }
const args = Object.fromEntries(process.argv.slice(2).map(arg => {
  const match = /^--([a-z-]+)=(.+)$/.exec(arg);
  if (!match || !OPTIONS.includes(match[1])) throw Error(help);
  return [match[1], match[2]];
}));
const rawJobs = args.jobs
  ? JSON.parse(readFileSync(resolve(args.jobs), 'utf8')).map(job => Object.fromEntries(Object.entries(job).map(([key, value]) => {
    if (!JOB_OPTIONS.includes(key)) throw Error(`Unknown job key ${key}\n${help}`);
    return [key, String(value)];
  })))
  : [Object.fromEntries(Object.entries(args).filter(([key]) => JOB_OPTIONS.includes(key)))];
if (!rawJobs.length || rawJobs.some(job => !job.scene === !job.lens)) throw Error(help);
if (args.jobs && (rawJobs.some(job => !job.out) || new Set(rawJobs.map(job => resolve(job.out))).size !== rawJobs.length)) {
  throw Error('Every job needs its own "out" directory');
}
// 2026-10-07 (the coordinator's alternating finals): a long batch runs as several leases, one process each; every lease
// joins the queue at the batch's first stamp, so it follows whichever lane held the GPU in between, not the line's tail.
// 2026-10-23 (the coordinator: a cinema hold ran 44 min): every lease is held to the house cap (pipeline.mjs cinemaLeaseMs).
const leaseMs = cinemaLeaseMs(args['lease-min']);
const LEASE_GRACE_MS = 2 * 60000;
// (2026-10-14, MED-02: a take filmed after another in the same page drew its sunlit ground under a soft shade for its
// first ~1.4 s, gone by frame 42, where a fresh page drew it in sun: state one take leaves in the page (temporal
// history, wall-clock-gated reseeds, streaming and carpet budgets) reaches the next. A film that follows another on
// the page (a job's next format too), or plays on a map the page was not loaded on, now starts on a freshly loaded
// Studio for its own map; a film a resumed batch preserves loads nothing. --fresh-page=0 keeps the old one-page
// batch, for A/B checks. Since 280 each load is a new browser context too: its own renderer, newStudioPage below)
const freshPage = args['fresh-page'] !== '0';

/** Validate one job into its settings, receipt and output paths (before taking the GPU). */
async function prepareJob(raw) {
  // A lens job (maps-r1): the still or the loop of a map's saved lens, with that part's defaults; the loop's keys take
  // their ground heights on the page (runJob), so its scene here carries the lens's own ground under every key.
  let lens = null;
  if (raw.lens) {
    lens = readLens(raw.lens);
    const part = raw['lens-part'];
    if (part === 'still') raw = { resolution: '2160', stills: String(STILL_FX_MS), film: 'false', ...raw };
    else if (part === 'loop') raw = { resolution: '1080', fps: String(LOOP.fps), master: 'none', proxy: 'true', 'end-ms': String(TAKE_MS), ...raw };
    else throw Error(`--lens needs --lens-part=still|loop\n${help}`);
  }
  const scene = lens
    ? (raw['lens-part'] === 'loop' ? loopScene(lens, loopKeys(lens).map(() => lens.groundY)) : stillScene(lens))
    : JSON.parse(readFileSync(resolve(raw.scene), 'utf8'));
  const sceneFormat = scene.productionFormat ?? 'landscape';
  const formats = raw.formats?.split(',') ?? [sceneFormat];
  if (!formats.length || new Set(formats).size !== formats.length || !formats.every(f => ['landscape', 'portrait', 'square'].includes(f))) {
    throw Error('Invalid formats');
  }
  const resolution = Number(raw.resolution ?? 1080);
  const authored = scene.film ?? {};
  const film = normalizeFilm({
    fps: raw.fps ? Number(raw.fps) : authored.fps,
    samples: raw.samples ? Number(raw.samples) : authored.samples,
    maxSamples: raw['max-samples'] ? Number(raw['max-samples']) : authored.maxSamples,
    shutterDeg: raw.shutter ? Number(raw.shutter) : authored.shutterDeg,
    filter: raw.filter ?? authored.filter,
    shake: raw.shake ? Number(raw.shake) : authored.shake,
    speed: authored.speed,
  });
  const durationMs = scene.storyboard?.durationMs ?? 12000;
  const job = {
    scene, formats, resolution, film,
    startMs: Number(raw['start-ms'] ?? 0),
    endMs: Number(raw['end-ms'] ?? durationMs),
    frameLimit: raw.frames ? Number(raw.frames) : null,
    stills: raw.stills ? raw.stills.split(',').map(Number) : [],
    stillSamples: Number(raw['still-samples'] ?? 32),
    stillExposureMs: Number(raw['still-exposure-ms'] ?? 0),
    stillMaxSamples: raw['still-max-samples'] ? Number(raw['still-max-samples']) : null,
    supersample: Number(raw.supersample ?? 1),
    renderFilms: (raw.film ?? 'true') === 'true',
    master: raw.master ?? 'prores',
    proxy: (raw.proxy ?? 'true') === 'true',
    keepFrames: raw['keep-frames'] === 'true',
    out: resolve(raw.out ?? 'shots/cinema'),
    lens, lensPart: lens ? raw['lens-part'] : null,
  };
  if (![1080, 1440, 2160].includes(resolution) || !(job.endMs > job.startMs) || job.startMs < 0 || job.endMs > durationMs
    || (job.frameLimit !== null && !(Number.isInteger(job.frameLimit) && job.frameLimit > 0))
    || !job.stills.every(ms => Number.isFinite(ms) && ms >= 0 && ms <= durationMs)
    || !(Number.isInteger(job.stillSamples) && job.stillSamples >= 1 && job.stillSamples <= 64)
    || !(job.stillExposureMs >= 0 && job.stillExposureMs <= 1000)
    || (job.stillMaxSamples !== null && !(Number.isInteger(job.stillMaxSamples) && job.stillMaxSamples >= job.stillSamples
      && job.stillMaxSamples <= 128))
    || !(job.supersample >= 1 && job.supersample <= 2) || !['prores', 'none'].includes(job.master)
    || (!job.renderFilms && !job.stills.length)) throw Error(`Invalid cinema settings for ${raw.scene}\n${help}`);
  mkdirSync(job.out, { recursive: true });
  job.receiptFile = join(job.out, 'cinema-receipt.json');
  const config = { scene, formats, resolution, film, startMs: job.startMs, endMs: job.endMs, frameLimit: job.frameLimit,
    stills: job.stills, stillSamples: job.stillSamples, stillExposureMs: job.stillExposureMs, stillMaxSamples: job.stillMaxSamples,
    supersample: job.supersample, renderFilms: job.renderFilms,
    master: job.master, proxy: job.proxy };
  if (raw.resume === 'true' && existsSync(job.receiptFile)) {
    const receipt = JSON.parse(readFileSync(job.receiptFile, 'utf8'));
    if (receipt.sourceDigest !== fingerprint || JSON.stringify(receipt.config) !== JSON.stringify(config)) {
      throw Error(`Sources or cinema settings changed for ${job.out}; use a new output directory`);
    }
    receipt.films = receipt.films.filter(row => row.complete);
    receipt.stills = receipt.stills.filter(row => row.complete);
    for (const row of [...receipt.films, ...receipt.stills]) for (const file of row.files) {
      if (!existsSync(file.path) || await hashFile(file.path) !== file.sha256) throw Error(`Capture changed or missing: ${file.path}`);
    }
    receipt.errors = []; delete receipt.finished;
    job.receipt = receipt;
  } else {
    if (existsSync(job.receiptFile)) throw Error(`Output already exists: ${job.out}; choose a new directory or resume=true`);
    job.receipt = { version: 1, tool: 'cinema', sourceDigest: fingerprint, revision,
      started: new Date().toISOString(), config, films: [], stills: [], errors: [] };
  }
  job.save = () => writeFileSync(job.receiptFile, JSON.stringify(job.receipt, null, 2) + '\n');
  return job;
}

const pngSize = bytes => [bytes.readUInt32BE(16), bytes.readUInt32BE(20)];
// Masters run to gigabytes: hash by stream, never by whole-file reads.
async function hashFile(path) {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(path)) hash.update(chunk);
  return hash.digest('hex');
}
const fileRecord = async (path, extra = {}) => ({ path, bytes: statSync(path).size, sha256: await hashFile(path), ...extra });
const probe = file => JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-count_frames', '-select_streams', 'v:0',
  '-show_entries', 'stream=codec_name,profile,width,height,pix_fmt,nb_read_frames,r_frame_rate,color_space,color_transfer,color_primaries:format=duration',
  '-of', 'json', file], { encoding: 'utf8' }));
const colorTags = ['-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709'];
const frameName = index => `frame-${String(index).padStart(5, '0')}.png`;

const fingerprint = sourceDigest();
const revision = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
const jobs = [];
for (const raw of rawJobs) jobs.push(await prepareJob(raw));

// Frames stream to disk through the private dev server: the browser encodes
// PNGs off its main thread (canvas.toBlob) and POSTs raw bytes, avoiding a
// base64 round trip through the DevTools protocol for every 4K frame.
// COT_CINEMA_UPLOADS (default 2): how many frames may be encoding and uploading at once. A 4K PNG takes longer to encode
// than the frame takes to render (launch day: 0.49 s render, 1.41 s wall per frame at two in flight), and Chrome encodes
// blobs in parallel, so a larger window lets the GPU run ahead; the PNG bytes are the same.
const maxUploads = Math.max(1, Math.min(12, Math.floor(Number(process.env.COT_CINEMA_UPLOADS)) || 2));
const token = digest(Buffer.from(`${process.pid}:${Date.now()}`)).slice(0, 16);
let frameDir = null;
const framePlugin = {
  name: 'cot-cinema-frames',
  configureServer(server) {
    server.middlewares.use('/__cinema/frame', (req, res) => {
      const url = new URL(req.url ?? '', 'http://127.0.0.1');
      const index = Number(url.searchParams.get('i'));
      if (req.method !== 'POST' || url.searchParams.get('token') !== token || !frameDir || !Number.isInteger(index) || index < 0) {
        res.statusCode = 403; res.end(); return;
      }
      const chunks = [];
      req.on('data', chunk => chunks.push(chunk));
      req.on('end', () => {
        try {
          writeFileSync(join(frameDir, frameName(index)), Buffer.concat(chunks));
          res.statusCode = 204; res.end();
        } catch (error) { res.statusCode = 500; res.end(String(error)); }
      });
    });
  },
};

let server, browser, interrupted = false;
// a place-keeping lease lets a waiting perf cost hold in first (the coordinator, 2026-10-13): it rejoins one past the
// last perf band ticket waiting, read as it joins
const ticket = args['ticket-stamp'] === undefined ? null : ticketAt(stampBehindWaiting(Number(args['ticket-stamp'])));
// a deterministic film render (frozen clock, no timing measured): it shares the lock with other renders (audit S4)
// the hold is tools/capture-hold.mjs openCaptureHold's (round 2 U38: refresh, the cap as a backstop to the lease below, the
// release at exit); the cinema keeps its own signal handler (the take stops at its next frame)
const hold = await openCaptureHold({ label: 'cinema', timeoutMs: 6 * 60 * 60 * 1000, ticket, lockClass: 'render', signals: [] });
const heldSince = Date.now(), leaseTime = leaseClock(leaseMs, heldSince);
let leaseOver = false, leaseStopped = false;
// endBefore() ends the lease before a film its longest take would carry past the budget; a take that runs past the budget
// and the grace anyway (the first take has no estimate) stops at its next frame.
const leaseLimit = setTimeout(() => {
  leaseStopped = true;
  console.log(`[cinema] hold limit: ${leaseMs / 60000} min + ${LEASE_GRACE_MS / 60000} min grace; the take stops at its next frame`);
}, leaseMs + LEASE_GRACE_MS);
leaseLimit.unref();
if (leaseMs < CINEMA_LEASE_CAP_MIN * 60000) console.log(`[cinema] lease budget ${leaseMs / 60000} min`);
// A call that times out leaves the browser wedged (2026-10-07: a still spun the GPU process for 30 minutes under memory
// pressure): the batch ends there, its error recorded, and the caller starts the rest in a fresh browser.
let wedged = false;
const timedOut = (error) => /timed out/i.test(String(error?.message ?? error));
const stop = () => { interrupted = true; void browser?.close().catch(() => {}); };
process.once('SIGINT', stop); process.once('SIGTERM', stop);
try {
  const port = Number(args.port ?? 5381);
  server = await createServer({ root: process.cwd(), logLevel: 'error', plugins: [framePlugin],
    ...(args['cache-dir'] ? { cacheDir: resolve(args['cache-dir']) } : {}),
    server: { host: '127.0.0.1', port, strictPort: false, hmr: false, watch: { ignored: ['**/*'] } } });
  await server.listen();
  // Vite's own SIGTERM handler exits the process (code 143) before the finally below can release the capture lock: the
  // stop above owns SIGTERM, so a stopped batch always ends its lease.
  for (const listener of process.listeners('SIGTERM')) if (listener !== stop) process.off('SIGTERM', listener);
  const origin = server.resolvedUrls?.local?.[0]?.replace(/\/$/, '') ?? `http://127.0.0.1:${port}`;
  // the page's ready budget (2026-10-15: a loaded machine took past the fixed 300 s); COT_CINEMA_READY_MS raises it
  const READY_MS = Number(process.env.COT_CINEMA_READY_MS) || 300000;
  // A browser per job (map-landmarks-280, 2026-11-30, after map-pictures-280's 98701694fc for produce.mjs): one browser
  // for a 33-map batch kept the renderers of closed pages alive until the guard stopped the tree. Each job launches and
  // closes its own guarded browser; its receipt keeps that browser's record (pipeline.mjs browserRecord), and the batch
  // is checked with requireBrowserPerMap.
  // Inside it, each Studio load gets its own browser context, the last one closed first (280, media-takes-280): a context
  // is its own renderer process. A fresh page used to be a goto on the same page, so the next take's map built in the
  // renderer still holding the last one's, and three chunks' second takes passed the guard's 6 GB renderer cap
  // (blackglass 6.26, ruinspires 6.08, saltwind 6.24 GB) where each of those takes rendered first-in, in a fresh
  // browser, under it. The browser bounds the batch; the context bounds each take within it (integ 280.2: both kept).
  let page = null, context = null, errors = [], rendererInfo = null;
  const newStudioPage = async () => {
    if (context) await context.close().catch(() => {});
    context = await browser.createBrowserContext();
    page = await context.newPage();
    page.on('pageerror', error => errors.push(String(error)));
    page.on('console', message => { if (message.type() === 'error' && !message.text().includes('favicon')) errors.push(message.text()); });
    await page.setViewport({ width: 1280, height: 720, deviceScaleFactor: 1 });
  };
  let pageMap = null, pageFilmed = false;
  const openStudio = async (mapId) => {
    const map = mapId ?? 'verdant';
    await newStudioPage();
    await page.goto(`${origin}/?studio=1&nosplash=1&tier=desktop&map=${map}&diag`, { waitUntil: 'domcontentloaded', timeout: READY_MS });
    await page.waitForFunction(() => window.__STUDIO?.active && window.__GAME_READY, { timeout: READY_MS, polling: 500 });
    await page.evaluate(async () => {
      const { awaitMapCaptureReadiness } = await import('/src/dev/mapCaptureReadiness.ts');
      await awaitMapCaptureReadiness(window.__DEBUG.world, () => window.__DEBUG.world);
      window.__STUDIO.pause(); window.__DEBUG.post.pinDynScale(1);
      window.__DEBUG.post.resetPerfTrims(); window.__DEBUG.post.setAdaptiveSuspended(true);
    });
    pageMap = map; pageFilmed = false;
  };
  const launchForJob = async (mapId) => {
    browser = await launchGuardedBrowser(puppeteer, { headless: true, handleSIGINT: false, handleSIGTERM: false, handleSIGHUP: false,
      protocolTimeout: 600000, args: ['--use-gl=angle', '--enable-webgl', '--no-sandbox', '--disable-dev-shm-usage', '--js-flags=--expose-gc'] });
    context = null; errors = []; // a new browser has no context yet: openStudio's newStudioPage makes it, its page and listeners
    await openStudio(mapId);
    rendererInfo = await page.evaluate(() => {
      const r = window.__DEBUG.renderer, gl = r.getContext(), e = gl.getExtension('WEBGL_debug_renderer_info');
      return { gpu: e ? gl.getParameter(e.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER), maxTextureSize: r.capabilities.maxTextureSize,
        floatBlend: !!gl.getExtension('EXT_float_blend') };
    });
  };
  const closeForJob = async (job, launchedAt) => {
    if (!browser) return;
    const guard = browserGuardOf(browser);
    await browser.close().catch(() => {}); browser = null; context = null; page = null;
    job.receipt.browser = browserRecord(guard, launchedAt, Date.now());
    job.save();
    console.log(`[cinema] ${job.lens?.map ?? job.scene.map}: browser ${job.receipt.browser.id}, tree peak ${job.receipt.browser.peakTreeMb} MB`);
  };
  const prepareView = () => page.evaluate(async () => {
    const D = window.__DEBUG;
    for (let steps = 0; steps < 192; steps++) {
      if (!D.world.warmTerrainLookahead(D.camera.position, 1)) break;
      await new Promise(resolve => requestAnimationFrame(resolve));
    }
    D.world.update(0, D.camera.position);
  });
  // The scene reframed for a format by the Studio's own reviewed reframing.
  const sceneFor = (scene, format) => page.evaluate(async ({ scene, format }) => {
    await window.__STUDIO.load({ ...scene, fxTime: 0, timeScale: 0 });
    if (format !== (scene.productionFormat ?? 'landscape')) window.__STUDIO.setProductionFormat(format);
    return window.__STUDIO.state();
  }, { scene, format });
  const throwPageErrors = async () => {
    errors.push(...await page.evaluate(() => window.__GL_DIAG?.errors ?? []));
    if (errors.length) throw Error(errors.splice(0).slice(0, 4).join('\n'));
  };

  jobLoop: for (const job of jobs) {
    if (interrupted || wedged || leaseStopped) break;
    const { receipt, save, film } = job;
    let { scene } = job;
    if (receipt.films.every(row => row.complete) && receipt.stills.every(row => row.complete)
      && (!job.renderFilms || receipt.films.length === job.formats.length) && receipt.stills.length === job.formats.length * job.stills.length
      && receipt.browser) { console.log(`[cinema] preserved ${job.out}`); continue; }
    const launchedAt = Date.now();
    try {
      await launchForJob(scene.map);
      receipt.renderer = rendererInfo;
      save();
      if (job.lensPart === 'loop') {
        // the loop keeps the lens's height above the ground: each key's ground from the Studio's own groundRel
        const keys = loopKeys(job.lens);
        const groundYs = await page.evaluate(keys => keys.map(key => {
          window.__STUDIO.setCamera({ pos: [key.pos[0], 0, key.pos[2]], groundRel: true });
          return window.__DEBUG.camera.position.y;
        }), keys);
        scene = loopScene(job.lens, groundYs);
        receipt.loopGround = groundYs.map(y => +y.toFixed(4)); save();
      }
      for (const format of job.renderFilms ? job.formats : []) {
        if (interrupted || wedged) break;
        const { width, height } = filmOutputSize(format, job.resolution);
        // Named by the short side, so a portrait 1080x1920 film reads 1080p like its landscape sibling.
        const stem = `${scene.map ?? 'scene'}-${format}-${job.resolution}p${film.fps}-n${film.samples}`;
        if (receipt.films.some(row => row.stem === stem && row.complete)) { console.log(`[cinema] preserved ${stem}`); continue; }
        if (leaseStopped || leaseTime.endBefore()) {
          leaseOver = true;
          console.log(`[cinema] lease over at ${((Date.now() - heldSince) / 60000).toFixed(1)} min (longest take ${(leaseTime.longestTake / 60000).toFixed(1)} min): ${stem} and the rest wait for the next lease`);
          break jobLoop;
        }
        if (freshPage && (pageFilmed || pageMap !== (scene.map ?? 'verdant'))) {
          await openStudio(scene.map);
          console.log(`[cinema] fresh page for ${stem}`);
        }
        pageFilmed = true;
        const dir = join(job.out, 'films', stem);
        mkdirSync(dir, { recursive: true });
        for (const name of readdirSync(dir)) if (/^frame-\d+\.png$/.test(name)) unlinkSync(join(dir, name));
        const row = { stem, format, width, height, fps: film.fps, samples: film.samples, maxSamples: film.maxSamples,
          shutterDeg: film.shutterDeg, filter: film.filter, speed: film.speed, files: [], frames: [] };
        receipt.films.push(row); save();
        try {
          const framed = await sceneFor(scene, format);
          row.scene = framed;
          writeFileSync(join(dir, 'scene.json'), JSON.stringify(framed, null, 2) + '\n');
          await page.evaluate(value => window.__STUDIO.load(value), framed); await prepareView();
          const plan = createFilmPlan(film, Math.round(job.startMs), Math.min(job.endMs, framed.storyboard.durationMs));
          const session = await page.evaluate(options => window.__STUDIO.beginFilm(options),
            { width, height, fps: film.fps, samples: film.samples, maxSamples: film.maxSamples, shutterDeg: film.shutterDeg,
              filter: film.filter, shake: film.shake, speed: film.speed, startMs: job.startMs, endMs: job.endMs });
          if (session.frames !== plan.frames) throw Error(`Studio planned ${session.frames} frames, the exporter ${plan.frames}`);
          const frames = Math.min(session.frames, job.frameLimit ?? Infinity);
          row.filmDurationMs = session.filmDurationMs;
          frameDir = dir;
          const started = Date.now();
          for (let index = 0; index < frames; index++) {
            if (interrupted) throw Error('Capture interrupted');
            if (leaseStopped) throw Object.assign(Error(`hold limit: the take stopped at frame ${index}`), { leaseStop: true });
            const info = await page.evaluate(async ({ index, token, maxUploads }) => {
              const S = window.__STUDIO, canvas = window.__DEBUG.renderer.domElement;
              const t0 = performance.now();
              const frame = S.renderFilmFrame();
              const renderMs = performance.now() - t0;
              const pending = window.__cinemaUploads ??= new Set();
              const upload = new Promise((resolve, reject) => canvas.toBlob(blob => {
                if (!blob) { reject(Error('PNG encode failed')); return; }
                fetch(`/__cinema/frame?token=${token}&i=${index}`, { method: 'POST', body: blob })
                  .then(response => response.ok ? resolve() : reject(Error(`frame upload ${response.status}`)), reject);
              }, 'image/png'));
              pending.add(upload);
              upload.finally(() => pending.delete(upload));
              while (pending.size > maxUploads) await Promise.race(pending);
              // Grained, smoky 1080p frames encode to ~5-8 MB PNGs and Chrome keeps each uploaded blob until a collection:
              // 198 of them overran its blob store (net::ERR_BLOB_OUT_OF_MEMORY, 2026-10-02). Every tenth frame, let the
              // uploads land and collect.
              if (index % 10 === 9) { await Promise.all([...pending]); globalThis.gc?.(); }
              return { ...frame, renderMs };
            }, { index, token, maxUploads });
            if (Math.abs(info.timelineMs - plan.frameTimelineMs(index)) > 1e-6) throw Error('The frame clock drifted from the film plan');
            row.frames.push({ frame: index, filmMs: +info.filmTimeMs.toFixed(4), timelineMs: +info.timelineMs.toFixed(4),
              openMs: +info.openMs.toFixed(4), closeMs: +info.closeMs.toFixed(4), samples: info.samples,
              motionPx: +info.motionPx.toFixed(1), renderMs: Math.round(info.renderMs) });
            if (index % 30 === 0 || index === frames - 1) {
              console.log(`[cinema] ${stem}: ${index + 1}/${frames} · ${info.samples} samples · ${Math.round(info.renderMs)} ms render`);
            }
          }
          await page.evaluate(() => Promise.all([...(window.__cinemaUploads ?? [])]));
          row.wallSecondsPerFrame = (Date.now() - started) / 1000 / frames;
          row.renderSecondsPerFrame = row.frames.reduce((sum, f) => sum + f.renderMs, 0) / 1000 / frames;
          await page.evaluate(() => window.__STUDIO.endFilm());
          frameDir = null;
          await throwPageErrors();
          // Verify the lossless sequence before encoding anything from it.
          const sequence = [];
          for (let index = 0; index < frames; index++) {
            const bytes = readFileSync(join(dir, frameName(index)));
            const [w, h] = pngSize(bytes);
            if (w !== width || h !== height) throw Error(`Frame ${index} is ${w}×${h}, expected ${width}×${height}`);
            sequence.push(digest(bytes));
          }
          row.frameDigests = sequence.map(hash => hash.slice(0, 16));
          row.sequenceSha256 = digest(Buffer.from(sequence.join('\n')));
          let input = ['-hide_banner', '-loglevel', 'error', '-y', '-framerate', String(film.fps), '-i', join(dir, 'frame-%05d.png'), '-frames:v', String(frames)];
          let loopDir = null;
          let encodedFrames = frames;
          if (job.lensPart === 'loop') {
            // the seamless wrap (loopWrap.mjs): the loop's frames from the take, its last WRAP.dissolveMs dissolved into the
            // run-in one period earlier; frame 0 is a rendered frame byte for byte
            hold.refresh();
            const plan = wrapPlan({ frames: LOOP.durationMs * film.fps / 1000, fps: film.fps });
            if (plan.at(-1).src !== frames - 1) throw Error(`The loop take has ${frames} frames; its wrap plan needs ${plan.at(-1).src + 1}`);
            loopDir = join(dir, 'loop'); mkdirSync(loopDir, { recursive: true });
            const rgb = (index) => execFileSync('ffmpeg', ['-v', 'error', '-i', join(dir, frameName(index)), '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'],
              { maxBuffer: width * height * 4 });
            for (const step of plan) {
              const to = join(loopDir, frameName(step.out));
              if (step.blend === undefined) { copyFileSync(join(dir, frameName(step.src)), to); continue; }
              execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', `${width}x${height}`, '-i', '-', to],
                { input: blendBytes(rgb(step.src), rgb(step.blend), step.weight) });
            }
            hold.refresh();
            const frame0 = digest(readFileSync(join(loopDir, frameName(0))));
            if (frame0 !== sequence[plan[0].src]) throw Error('The loop\'s frame 0 is not the rendered frame');
            // the wrap bar, the old (raw) take's and each dissolve's, and the emitter census, over gray 960x540 frames
            const gray = (from, count, folder = dir) => {
              const bytes = execFileSync('ffmpeg', ['-v', 'error', '-framerate', String(film.fps), '-start_number', String(from), '-i',
                join(folder, 'frame-%05d.png'), '-frames:v', String(count), '-vf', 'scale=960:540,format=gray', '-f', 'rawvideo', '-'],
              { maxBuffer: count * 960 * 540 + 1024 });
              return Array.from({ length: count }, (_, i) => bytes.subarray(i * 960 * 540, (i + 1) * 960 * 540));
            };
            const take = gray(0, frames);
            const measured = (step) => { const r = wrapStep(step); return { ratio: +r.ratio.toFixed(3), wrap: +r.wrap.toFixed(3), median: +r.median.toFixed(3),
              maxStep: +r.maxStep.toFixed(3), pass: r.pass }; };
            row.wrap = { runInMs: WRAP.runInMs, dissolveMs: WRAP.dissolveMs, frame0Sha256: frame0, frame0IsRendered: plan[0].src,
              raw: measured(take.slice(plan[0].src, plan[0].src + plan.length)), clockDrift: +clockDrift(take, plan).toFixed(3), dissolves: {} };
            for (const dissolveMs of [500, 1000]) {
              const alt = wrapPlan({ frames: plan.length, fps: film.fps, dissolveMs });
              row.wrap.dissolves[dissolveMs] = measured(composeLoop(take, alt));
            }
            row.wrap.composed = measured(gray(0, plan.length, loopDir));
            if (!row.wrap.composed.pass) throw Error(`The loop fails the wrap bar: ${JSON.stringify(row.wrap.composed)}`);
            save();
            // the take's raw loop for review beside the dissolve (the sheet's raw vs crossfaded)
            const rawPath = join(job.out, 'films', `${stem}-raw-loop.mp4`);
            execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-framerate', String(film.fps), '-start_number', String(plan[0].src),
              '-i', join(dir, 'frame-%05d.png'), '-frames:v', String(plan.length), '-vf', 'scale=960:540,format=yuv420p', '-c:v', 'libx264',
              '-crf', '16', '-preset', 'slow', '-movflags', '+faststart', rawPath]);
            row.files.push(await fileRecord(rawPath, { kind: 'review-raw-loop' }));
            input = ['-hide_banner', '-loglevel', 'error', '-y', '-framerate', String(film.fps), '-i', join(loopDir, 'frame-%05d.png'), '-frames:v', String(plan.length)];
            encodedFrames = plan.length;
          }
          // Encoders tag what the frames carry: setparams marks BT.709 limited range on every frame.
          const toVideo = 'scale=out_color_matrix=bt709:out_range=tv';
          const tagged = 'setparams=range=tv:color_primaries=bt709:color_trc=bt709:colorspace=bt709';
          // The encodes and probes run synchronously and hold off the 30 s lease timer: renew the lock before each one.
          if (job.master === 'prores') {
            const path = join(job.out, 'films', `${stem}-master.mov`);
            hold.refresh();
            execFileSync('ffmpeg', [...input, '-vf', `${toVideo},format=yuv422p10le,${tagged}`, '-c:v', 'prores_ks', '-profile:v', '3', '-vendor', 'apl0',
              '-pix_fmt', 'yuv422p10le', ...colorTags, path]);
            hold.refresh();
            const meta = probe(path);
            const stream = meta.streams[0];
            if (Number(stream.nb_read_frames) !== encodedFrames || stream.width !== width || stream.height !== height || stream.codec_name !== 'prores') {
              throw Error(`ProRes master verification failed: ${JSON.stringify(stream)}`);
            }
            row.files.push(await fileRecord(path, { kind: 'master', codec: 'prores_ks 422 HQ', probe: meta }));
          }
          if (job.proxy) {
            const path = join(job.out, 'films', `${stem}-proxy.mp4`);
            hold.refresh();
            execFileSync('ffmpeg', [...input, '-vf', `${toVideo},format=yuv420p,${tagged}`, '-c:v', 'libx264', '-preset', 'slow', '-crf', '14',
              '-profile:v', 'high', '-pix_fmt', 'yuv420p', ...colorTags, '-movflags', '+faststart', path]);
            hold.refresh();
            const meta = probe(path);
            const stream = meta.streams[0];
            if (Number(stream.nb_read_frames) !== encodedFrames || stream.width !== width || stream.height !== height) {
              throw Error(`H.264 proxy verification failed: ${JSON.stringify(stream)}`);
            }
            row.files.push(await fileRecord(path, { kind: 'proxy', codec: 'libx264 high crf14', probe: meta }));
          }
          // Review sheet from one frame per second, then bound the disk use.
          const picks = [];
          for (let index = 0; index < frames; index += film.fps) picks.push(index);
          if (picks[picks.length - 1] !== frames - 1) picks.push(frames - 1);
          const sheetFrames = picks.map(index => ({ path: join(dir, frameName(index)),
            label: `${format} · frame ${index} · ${(row.frames[index].timelineMs / 1000).toFixed(2)} s · ${row.frames[index].samples} samples` }));
          const sampling = film.samples === 1 ? '1 SAMPLE' : film.maxSamples > film.samples ? `${film.samples}–${film.maxSamples} SAMPLES` : `${film.samples} SAMPLES`;
          await contactSheet(sheetFrames, join(dir, 'motion-sheet.jpg'), `${stem.toUpperCase()} / ${film.shutterDeg}° / ${sampling}`);
          row.files.push(await fileRecord(join(dir, 'motion-sheet.jpg'), { kind: 'review-sheet' }));
          row.reviewFrames = [];
          for (const file of sheetFrames) row.reviewFrames.push(await fileRecord(file.path, { kind: 'review-frame', label: file.label }));
          if (loopDir && !job.keepFrames) rmSync(loopDir, { recursive: true, force: true });
          if (!job.keepFrames) {
            const retained = new Set(sheetFrames.map(file => file.path));
            for (let index = 0; index < frames; index++) {
              const path = join(dir, frameName(index));
              if (!retained.has(path)) unlinkSync(path);
            }
          }
          row.complete = true; save();
          console.log(`[cinema] ${stem}: ${frames} frames · ${row.renderSecondsPerFrame.toFixed(2)} s/frame render · ${row.wallSecondsPerFrame.toFixed(2)} s/frame wall`);
        } catch (error) {
          frameDir = null;
          await page.evaluate(() => window.__STUDIO.endFilm()).catch(() => {});
          if (error?.leaseStop) {
            // not a failure: the take is incomplete, so the resumed batch renders it again
            row.stopped = error.message; save(); leaseOver = true;
            console.log(`[cinema] lease over at ${((Date.now() - heldSince) / 60000).toFixed(1)} min: ${stem} ${error.message}`);
            break jobLoop;
          }
          row.error = String(error.stack ?? error); receipt.errors.push({ film: stem, error: row.error }); save();
          if (timedOut(error)) wedged = true;
          console.error(`[cinema] ${stem} FAILED: ${error.message}`);
        }
      }

      for (const format of job.formats) for (const ms of job.stills) {
        if (interrupted || wedged) break;
        if (leaseStopped) { leaseOver = true; break jobLoop; }
        const { width, height } = filmOutputSize(format, job.resolution);
        const exposed = job.stillExposureMs > 0 ? `-e${job.stillExposureMs}ms` : '';
        const stem = `${scene.map ?? 'scene'}-${format}-${job.resolution}p-still-${Math.round(ms)}ms${exposed}`;
        if (receipt.stills.some(row => row.stem === stem && row.complete)) continue;
        const row = { stem, format, width, height, timelineMs: ms, samples: job.stillSamples, exposureMs: job.stillExposureMs,
          supersample: job.supersample, files: [] };
        receipt.stills.push(row);
        try {
          const framed = await sceneFor(scene, format);
          await page.evaluate(({ value, ms }) => window.__STUDIO.load({ ...value, fxTime: ms, timeScale: 0 }), { value: framed, ms });
          await prepareView();
          const capture = await page.evaluate(options => window.__STUDIO.capture(options),
            { width, height, samples: job.stillSamples, supersample: job.supersample, filter: film.filter,
              exposureMs: job.stillExposureMs, maxSamples: job.stillMaxSamples ?? undefined, shake: film.shake });
          row.samplesUsed = capture.samples;
          const bytes = Buffer.from(capture.dataURL.split(',')[1], 'base64');
          const [w, h] = pngSize(bytes);
          if (w !== width || h !== height) throw Error('Still dimensions mismatch');
          const path = join(job.out, 'stills', `${stem}.png`);
          mkdirSync(dirname(path), { recursive: true }); writeFileSync(path, bytes);
          await throwPageErrors();
          row.files.push(await fileRecord(path, { kind: 'still' }));
          row.complete = true; save();
          console.log(`[cinema] still ${stem}`);
        } catch (error) {
          row.error = String(error.stack ?? error); receipt.errors.push({ still: stem, error: row.error }); save();
          if (timedOut(error)) wedged = true;
          console.error(`[cinema] ${stem} FAILED: ${error.message}`);
        }
      }
    } finally { await closeForJob(job, launchedAt); }
  }
  if (args['batch-receipt']) {
    const batch = { maps: jobs.map(job => ({ map: job.lens ? `${job.lens.map}:${job.lensPart}` : job.out, out: job.out, browser: job.receipt.browser ?? null })),
      finished: new Date().toISOString() };
    try { requireBrowserPerMap(batch); batch.browserPerMap = true; } catch (error) { batch.browserPerMap = String(error.message); process.exitCode = 1; }
    writeFileSync(resolve(args['batch-receipt']), JSON.stringify(batch, null, 2) + '\n');
    console.log(`[cinema] batch receipt ${args['batch-receipt']}: browser per map ${batch.browserPerMap}`);
  }
} finally {
  clearTimeout(leaseLimit);
  // the batch's renderer and tree peaks, so a batch near the guard's caps shows it before one trips them
  const guardPeaks = browser ? browserGuardOf(browser) : null;
  if (guardPeaks?.peakRendererMb) console.log(`[cinema] browser peaks: renderer ${(guardPeaks.peakRendererMb / 1024).toFixed(2)} GB, tree ${(guardPeaks.peakTreeMb / 1024).toFixed(2)} GB`);
  await browser?.close().catch(() => {}); await server?.close().catch(() => {}); await hold.release();
  process.removeListener('SIGINT', stop); process.removeListener('SIGTERM', stop);
  const changed = sourceDigest() !== fingerprint;
  for (const job of jobs) {
    if (interrupted) job.receipt.errors.push({ error: 'Capture interrupted; this batch is incomplete' });
    if (wedged) console.error(`[cinema] the browser stopped answering; ended the batch so the rest renders in a fresh one`);
    if (changed) job.receipt.errors.push({ error: 'Rendering inputs changed during capture; discard this batch' });
    job.receipt.finished = new Date().toISOString(); job.save();
  }
}
if (jobs.some(job => job.receipt.errors.length)) process.exitCode = 1;
else if (leaseOver) process.exitCode = CINEMA_LEASE_OVER_EXIT; // lease over: not the selftests' STARVED 75
for (const job of jobs) console.log(`[cinema] receipt ${job.receiptFile}`);
