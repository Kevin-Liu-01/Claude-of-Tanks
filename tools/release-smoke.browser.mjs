#!/usr/bin/env node
// The release gate's boot and docs smoke, against a served dist (release-smoke-279, Main 2026-11-28).
// Copyright © 2026 Kevin B. Liu.
//
// 278's boot smoke lived in an integrator run folder outside the repository (i274-runs/r2/hold/tools/probe274.mjs) and
// went with the folder in an approved cleanup, so checkpoint C had no boot smoke to run. A gate's tool lives here.
//
//   boot  every locale's game page (LOCALE_RECORDS: '' /cn /es /ja /de /pt /ru), each in a fresh browser context (a /ja
//         visit saves cot.locale and later unprefixed pages follow it), reaches the Garage (game-readiness 'garage')
//         within --deadline-s. One line per locale, in 278's form:
//           STEP boot smoke /cn {"status":200,"phase":"garage","lang":"zh-CN","pageErrors":0,"first":null}
//         FAIL on a status other than 200, no Garage by the deadline, an html lang other than the locale's, or any
//         pageerror (`first` is the first one's message). The first-game tutorial is kept: a new visitor's boot.
//   docs  /docs at 1440x900 and 390x844 (fresh contexts): section.docs-videos holds one video[data-feature-video] per
//         uploaded feature film (featureVideos.ts, 5 at 279), each with a source on the Blob host (blobMedia.ts) that
//         answers 200 to a HEAD (or 206 to a one-byte range request: no clip is downloaded) and a poster that answers
//         200. A screenshot of the region at each size goes to --out. FAIL on any miss, a page status other than 200 or
//         any pageerror.
//
//   node tools/with-capture-lock.mjs --lock-class=render --place=<key> -- \
//     node tools/release-smoke.browser.mjs --mode=boot|docs --dist=<built dist> [--deadline-s=300] [--out=.qa-dev/release-smoke]
// --dist serves the built dist itself (vite preview through capture-hold startViteChild, on the hold's
// $COT_CAPTURE_PREVIEW_PORT block) and stops it at the end; --url=<origin> instead runs against a dist already served. The
// mode may also be the first argument (`boot`, `docs`). The tool takes its own render hold, which nests in
// with-capture-lock's. Exit: 0 every check passed, 1 a FAIL line, 2 a usage or tool error, 86 the browser guard
// (tools/browser-launch.mjs).
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { FEATURE_VIDEOS } from '../src/docs/featureVideos.ts';
import { BLOB_MEDIA, blobMediaItem, isBlobMediaUrl } from '../src/presentation/blobMedia.ts';
import { LOCALE_RECORDS } from '../src/ui/localePrefix.ts';

/** Every locale's page prefix ('' for English) and the html lang its page must carry. */
export const BOOT_LOCALES = Object.freeze(LOCALE_RECORDS.map(({ locale, prefix }) => Object.freeze({ prefix: prefix ? `/${prefix}` : '', lang: locale })));
export const DOCS_VIEWPORTS = Object.freeze([
  Object.freeze({ width: 1440, height: 900, deviceScaleFactor: 1 }),
  Object.freeze({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true }),
]);
/** The films the docs index shows: one card per feature video the Blob manifest has a URL for (featureVideos.ts). */
export const expectedFeatureVideos = () => FEATURE_VIDEOS.filter(({ id }) => blobMediaItem(id)).length;
export const isBlobUrl = (url) => typeof url === 'string' && isBlobMediaUrl(url, BLOB_MEDIA.host);

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const USAGE = 'usage: node tools/release-smoke.browser.mjs --mode=boot|docs --dist=<built dist> | --url=<served origin> '
  + '[--deadline-s=300] [--out=.qa-dev/release-smoke]';
/** { mode, url, dist, deadlineS, out }: exactly one of url (an origin already serving) and dist (a built dist this tool
 *  serves); throws a usage error (`usage: true`). */
export function parseArgs(argv) {
  const fail = (why) => { throw Object.assign(new Error(`release-smoke: ${why}\n${USAGE}`), { usage: true }); };
  const options = { mode: null, url: null, dist: null, deadlineS: 300, out: '.qa-dev/release-smoke' };
  const rest = [...argv];
  if (rest[0] && !rest[0].startsWith('--')) options.mode = rest.shift();
  for (const arg of rest) {
    const [flag, ...parts] = arg.split('=');
    const value = parts.join('=');
    if (flag === '--mode' && value && options.mode === null) options.mode = value;
    else if (flag === '--url' && /^https?:\/\/[^/\s]+$/.test(value.replace(/\/+$/, ''))) options.url = value.replace(/\/+$/, '');
    else if (flag === '--dist' && value) options.dist = resolve(value);
    else if (flag === '--deadline-s' && Number(value) > 0) options.deadlineS = Number(value);
    else if (flag === '--out' && value) options.out = value;
    else fail(`unknown or malformed option ${arg}`);
  }
  if (options.mode !== 'boot' && options.mode !== 'docs') fail(`mode must be boot or docs, not ${options.mode ?? 'nothing'}`);
  if (!options.url === !options.dist) fail('give exactly one of --dist=<built dist> and --url=<origin of a served dist>');
  return options;
}

/** Why one locale's boot fails ([] when it passes). row: { status, ready, phase, lang, pageErrors, first }. */
export function bootFailures(row, want, deadlineS) {
  const why = [];
  if (row.status !== 200) why.push(`status ${row.status}`);
  if (row.status === 200 && !row.ready) why.push(`no Garage within ${deadlineS} s (phase ${row.phase})`);
  if (row.lang !== want) why.push(`html lang ${row.lang}, not ${want}`);
  if (row.pageErrors > 0) why.push(`${row.pageErrors} page error${row.pageErrors === 1 ? '' : 's'}`);
  return why;
}
export const bootLine = (prefix, row) => `STEP boot smoke ${prefix || '/'} ${JSON.stringify({
  status: row.status, phase: row.phase, lang: row.lang, pageErrors: row.pageErrors, first: row.first })}`;

/** Why one viewport's docs check fails ([] when it passes). sample: { status, region, videos: [{ sources, blob, blobStatus,
 *  poster, posterStatus }], pageErrors, first }. */
export function docsFailures(sample, expected) {
  const why = [];
  if (sample.status !== 200) why.push(`status ${sample.status}`);
  if (!sample.region) why.push('no section.docs-videos');
  else if (sample.videos.length !== expected) why.push(`${sample.videos.length} video[data-feature-video] in the region, not ${expected}`);
  sample.videos.forEach((video, i) => {
    if (!video.blob) why.push(`video ${i + 1}: no source on the Blob host (${video.sources.join(', ') || 'none'})`);
    else if (!resolves(video.blobStatus)) why.push(`video ${i + 1}: ${video.blob} answered ${video.blobStatus}`);
    if (!video.poster) why.push(`video ${i + 1}: no poster`);
    else if (!resolves(video.posterStatus)) why.push(`video ${i + 1}: poster ${video.poster} answered ${video.posterStatus}`);
  });
  if (sample.pageErrors > 0) why.push(`${sample.pageErrors} page error${sample.pageErrors === 1 ? '' : 's'}`);
  return why;
}
const resolves = (status) => status === 200 || status === '206 (range)';
export const docsLine = (size, sample) => `STEP docs videos ${size} ${JSON.stringify({
  status: sample.status, region: sample.region, videos: sample.videos.length, blob: sample.videos.filter((v) => v.blob && resolves(v.blobStatus)).length,
  posters: sample.videos.filter((v) => v.poster && resolves(v.posterStatus)).length, pageErrors: sample.pageErrors, first: sample.first })}`;

/** A URL's status without its body: HEAD, then a one-byte range request where HEAD is refused or not 200. */
export async function headStatus(url, fetchImpl = fetch) {
  let head = null;
  try { head = (await fetchImpl(url, { method: 'HEAD', redirect: 'follow' })).status; } catch (error) { head = `error ${error?.message ?? error}`; }
  if (head === 200) return 200;
  try {
    const ranged = await fetchImpl(url, { headers: { range: 'bytes=0-0' }, redirect: 'follow' });
    await ranged.body?.cancel?.();
    if (ranged.status === 206) return '206 (range)';
    if (ranged.status === 200) return 200;
    return `HEAD ${head}, range ${ranged.status}`;
  } catch (error) { return `HEAD ${head}, range error ${error?.message ?? error}`; }
}

/** One fresh context's page with its pageerrors counted. */
async function freshPage(browser, viewport) {
  const context = await browser.createBrowserContext();
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (error) => errors.push(String(error?.message ?? error).slice(0, 300)));
  await page.setViewport(viewport);
  return { context, page, errors };
}

async function bootLocale(browser, url, { prefix, lang }, deadlineS, readinessExpression) {
  const { context, page, errors } = await freshPage(browser, { width: 1440, height: 900, deviceScaleFactor: 1 });
  const row = { status: null, ready: false, phase: null, lang: null, pageErrors: 0, first: null };
  try {
    const response = await page.goto(`${url}${prefix}/?nosplash=1&telemetry=off`, { waitUntil: 'domcontentloaded', timeout: deadlineS * 1000 })
      .catch((error) => { row.first = `goto: ${String(error?.message ?? error).slice(0, 200)}`; return null; });
    row.status = response?.status() ?? null;
    if (row.status === 200) {
      row.ready = await page.waitForFunction(readinessExpression('garage'), { timeout: deadlineS * 1000, polling: 500 }).then(() => true, () => false);
      if (row.ready) await new Promise((done) => setTimeout(done, 1500)); // a late pageerror right after the Garage settles
    }
    Object.assign(row, await page.evaluate(() => ({ phase: window.__APP_LIFECYCLE?.state ?? null, lang: document.documentElement.lang || null }))
      .catch(() => ({})));
  } finally {
    row.pageErrors = errors.length;
    row.first = errors[0] ?? row.first;
    await context.close().catch(() => {});
  }
  return row;
}

async function docsAt(browser, url, viewport, out) {
  const { context, page, errors } = await freshPage(browser, viewport);
  const size = `${viewport.width}x${viewport.height}`;
  const sample = { status: null, region: false, videos: [], pageErrors: 0, first: null, shot: null };
  try {
    const response = await page.goto(`${url}/docs`, { waitUntil: 'load', timeout: 120_000 })
      .catch((error) => { sample.first = `goto: ${String(error?.message ?? error).slice(0, 200)}`; return null; });
    sample.status = response?.status() ?? null;
    const region = sample.status === 200 ? await page.$('section.docs-videos') : null;
    sample.region = !!region;
    if (region) {
      const found = await region.$$eval('video[data-feature-video]', (videos) => videos.map((video) => ({
        sources: [video.getAttribute('src'), ...[...video.querySelectorAll('source')].map((s) => s.getAttribute('src'))]
          .filter(Boolean).map((src) => new URL(src, location.href).href),
        poster: ((p) => (p ? new URL(p, location.href).href : null))(video.getAttribute('poster') || video.dataset.poster),
      })));
      for (const video of found) {
        const blob = video.sources.find((src) => isBlobUrl(src)) ?? null;
        sample.videos.push({ ...video, blob, blobStatus: blob ? await headStatus(blob) : null,
          posterStatus: video.poster ? await headStatus(video.poster) : null });
      }
      sample.shot = resolve(out, `docs-videos-${size}.png`);
      await region.screenshot({ path: sample.shot });
    }
  } finally {
    sample.pageErrors = errors.length;
    sample.first = errors[0] ?? sample.first;
    await context.close().catch(() => {});
  }
  return { size, sample };
}

async function main(argv) {
  const options = parseArgs(argv);
  if (options.dist && !existsSync(join(options.dist, 'index.html'))) {
    throw Object.assign(new Error(`release-smoke: ${options.dist} holds no index.html (not a built dist)\n${USAGE}`), { usage: true });
  }
  const out = resolve(options.out);
  mkdirSync(out, { recursive: true });
  const { default: puppeteer } = await import('puppeteer');
  const { launchGuardedBrowser } = await import('./browser-launch.mjs');
  const { nativeBrowserLaunchOptions } = await import('./native-browser-launch.mjs');
  const { openCaptureHold, startViteChild } = await import('./capture-hold.mjs');
  const { readinessExpression } = await import('./game-readiness.mjs');
  const report = { mode: options.mode, url: options.url, dist: options.dist, rows: [], failed: [] };
  let hold, server, browser;
  try {
    hold = await openCaptureHold({ label: 'release-smoke', command: 'release-smoke', lockClass: 'render', timeoutMs: 45 * 60 * 1000 });
    if (options.dist) {
      // inside the hold: the slot's preview port block is this hold's
      server = await startViteChild({ root: REPO_ROOT, mode: 'preview', outDir: options.dist, timeoutMs: 300_000 });
      options.url = report.url = server.url.replace(/\/+$/, '');
      console.log(`release-smoke: serving ${options.dist} at ${options.url} (vite preview, pid ${server.child.pid})`);
    }
    browser = await launchGuardedBrowser(puppeteer, nativeBrowserLaunchOptions({ headless: true,
      args: ['--use-gl=angle', '--enable-webgl', '--no-sandbox'], protocolTimeout: 600_000 }), { label: 'release-smoke', tutorial: 'keep' });
    if (options.mode === 'boot') {
      for (const locale of BOOT_LOCALES) {
        const row = await bootLocale(browser, options.url, locale, options.deadlineS, readinessExpression);
        const why = bootFailures(row, locale.lang, options.deadlineS);
        const where = locale.prefix || '/';
        report.rows.push({ prefix: where, want: locale.lang, ...row, why });
        console.log(bootLine(locale.prefix, row));
        if (why.length) { report.failed.push(where); console.log(`FAIL boot smoke ${where}: ${why.join('; ')}`); }
      }
    } else {
      const expected = expectedFeatureVideos();
      for (const viewport of DOCS_VIEWPORTS) {
        const { size, sample } = await docsAt(browser, options.url, viewport, out);
        const why = docsFailures(sample, expected);
        report.rows.push({ size, expected, ...sample, why });
        console.log(docsLine(size, sample));
        if (why.length) { report.failed.push(size); console.log(`FAIL docs videos ${size}: ${why.join('; ')}`); }
      }
    }
  } finally {
    writeFileSync(resolve(out, `report-${options.mode}.json`), `${JSON.stringify(report, null, 2)}\n`);
    await browser?.close().catch(() => {});
    await server?.close().catch(() => {});
    await hold?.release();
  }
  const total = report.rows.length;
  console.log(report.failed.length
    ? `FAIL release-smoke ${options.mode}: ${report.failed.length} of ${total} failed (${report.failed.join(', ')}); report ${resolve(out, `report-${options.mode}.json`)}`
    : `release-smoke ${options.mode}: ${total} of ${total} passed against ${options.url}`);
  return report.failed.length ? 1 : 0;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).then((code) => { process.exitCode = code; }, (error) => {
    console.error(error?.usage ? error.message : `release-smoke: error: ${error?.stack ?? error}`);
    process.exitCode = 2;
  });
}
