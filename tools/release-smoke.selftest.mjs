// release-smoke.selftest (release-smoke-279): the release smoke's judges, without a browser. The boot table is every
// locale with its html lang; each boot defect (status, no Garage, wrong lang, a pageerror) and each docs defect (no
// region, a wrong film count, a source off the Blob host or not answering, a poster not answering, a pageerror) fails on
// its own, and a clean row passes. The line keeps 278's form. The film count is the docs page's own: the cards
// site/docs.html carries are the uploaded feature films (featureVideos.ts). Status checks never fetch a body.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  BOOT_LOCALES, DOCS_VIEWPORTS, bootFailures, bootLine, docsFailures, docsLine, expectedFeatureVideos, headStatus, isBlobUrl, parseArgs,
} from './release-smoke.browser.mjs';

// the boot table: 278's seven pages and their langs
assert.deepEqual(BOOT_LOCALES.map(({ prefix, lang }) => `${prefix || '/'} ${lang}`),
  ['/ en-US', '/cn zh-CN', '/es es', '/ja ja', '/de de', '/pt pt-BR', '/ru ru']);
assert.deepEqual(DOCS_VIEWPORTS.map(({ width, height }) => `${width}x${height}`), ['1440x900', '390x844']);

// the boot judge and 278's line
const clean = { status: 200, ready: true, phase: 'garage', lang: 'zh-CN', pageErrors: 0, first: null };
assert.deepEqual(bootFailures(clean, 'zh-CN', 300), []);
assert.equal(bootLine('/cn', clean), 'STEP boot smoke /cn {"status":200,"phase":"garage","lang":"zh-CN","pageErrors":0,"first":null}');
assert.equal(bootLine('', { ...clean, lang: 'en-US' }).startsWith('STEP boot smoke / {'), true);
const bootCases = [
  [{ status: 404 }, /^status 404$/],
  [{ status: null, ready: false, phase: null, lang: null, first: 'goto: net::ERR_CONNECTION_REFUSED' }, /^status null; html lang null, not zh-CN$/],
  [{ ready: false, phase: 'boot' }, /^no Garage within 300 s \(phase boot\)$/],
  [{ lang: 'en-US' }, /^html lang en-US, not zh-CN$/],
  [{ pageErrors: 1, first: 'TypeError: x is undefined' }, /^1 page error$/],
];
for (const [defect, expected] of bootCases) {
  const why = bootFailures({ ...clean, ...defect }, 'zh-CN', 300);
  assert.match(why.join('; '), expected, `boot defect ${JSON.stringify(defect)}`);
}

// the docs judge
const BLOB = 'https://wzr23ct4byhe8aly.public.blob.vercel-storage.com/media/feature-armour-a9e164641aef9ce1.mp4';
assert.equal(isBlobUrl(BLOB), true);
for (const off of [BLOB.replace('https:', 'http:'), 'https://example.com/media/feature-armour.mp4', 'http://127.0.0.1:4173/media/x.mp4', null]) {
  assert.equal(isBlobUrl(off), false, `${off} is not on the Blob host`);
}
const film = { sources: [BLOB], blob: BLOB, blobStatus: 200, poster: 'http://127.0.0.1:4173/media/feature-videos-r1/feature-armour.webp', posterStatus: 200 };
const docsClean = { status: 200, region: true, videos: Array.from({ length: 5 }, () => ({ ...film })), pageErrors: 0, first: null };
assert.deepEqual(docsFailures(docsClean, 5), []);
assert.deepEqual(docsFailures({ ...docsClean, videos: docsClean.videos.map((v) => ({ ...v, blobStatus: '206 (range)' })) }, 5), [], 'a range answer resolves');
assert.equal(docsLine('390x844', docsClean), 'STEP docs videos 390x844 {"status":200,"region":true,"videos":5,"blob":5,"posters":5,"pageErrors":0,"first":null}');
const one = (change) => ({ ...docsClean, videos: docsClean.videos.map((v, i) => (i === 2 ? { ...v, ...change } : v)) });
const docsCases = [
  [{ ...docsClean, status: 404, region: false, videos: [] }, /^status 404; no section\.docs-videos$/],
  [{ ...docsClean, region: false, videos: [] }, /^no section\.docs-videos$/],
  [{ ...docsClean, videos: docsClean.videos.slice(1) }, /^4 video\[data-feature-video\] in the region, not 5$/],
  [one({ sources: ['http://127.0.0.1:4173/media/feature-fleet.mp4'], blob: null, blobStatus: null }), /^video 3: no source on the Blob host \(http:\/\/127\.0\.0\.1:4173\/media\/feature-fleet\.mp4\)$/],
  [one({ blobStatus: 'HEAD 404, range 404' }), /^video 3: https:\/\/\S+ answered HEAD 404, range 404$/],
  [one({ poster: null, posterStatus: null }), /^video 3: no poster$/],
  [one({ posterStatus: 'HEAD 404, range 404' }), /^video 3: poster \S+ answered HEAD 404, range 404$/],
  [{ ...docsClean, pageErrors: 2, first: 'ReferenceError: y' }, /^2 page errors$/],
];
for (const [sample, expected] of docsCases) assert.match(docsFailures(sample, 5).join('; '), expected);

// the film count is what the docs page carries: one card per uploaded feature film
const page = readFileSync(new URL('../site/docs.html', import.meta.url), 'utf8');
const cards = page.match(/<video\b[^>]*\bdata-feature-video\b/g) ?? [];
assert.equal(expectedFeatureVideos(), cards.length, 'site/docs.html carries one card per uploaded feature film');
assert.ok(cards.length > 0, 'the docs page has feature films to check');

// status without a body: HEAD first, a one-byte range where HEAD is refused
const stub = (head, range) => {
  const calls = [];
  const impl = async (url, init) => {
    calls.push(init.method === 'HEAD' ? 'HEAD' : `GET ${init.headers?.range}`);
    const status = init.method === 'HEAD' ? head : range;
    if (status instanceof Error) throw status;
    return { status, body: { cancel: async () => { calls.push('cancel'); } } };
  };
  return { impl, calls };
};
{
  const s = stub(200, 206);
  assert.equal(await headStatus(BLOB, s.impl), 200);
  assert.deepEqual(s.calls, ['HEAD']);
}
{
  const s = stub(405, 206);
  assert.equal(await headStatus(BLOB, s.impl), '206 (range)');
  assert.deepEqual(s.calls, ['HEAD', 'GET bytes=0-0', 'cancel'], 'the range body is cancelled, never read');
}
{
  const s = stub(404, 404);
  assert.equal(await headStatus(BLOB, s.impl), 'HEAD 404, range 404');
}
{
  const s = stub(new Error('getaddrinfo ENOTFOUND'), new Error('getaddrinfo ENOTFOUND'));
  assert.match(String(await headStatus(BLOB, s.impl)), /^HEAD error getaddrinfo ENOTFOUND, range error getaddrinfo ENOTFOUND$/);
}

// the command line
assert.deepEqual(parseArgs(['boot', '--url=http://127.0.0.1:4291/']),
  { mode: 'boot', url: 'http://127.0.0.1:4291', dist: null, deadlineS: 300, out: '.qa-dev/release-smoke' });
assert.equal(parseArgs(['docs', '--url=http://127.0.0.1:4291', '--deadline-s=120', '--out=x']).deadlineS, 120);
{
  const served = parseArgs(['--dist=/srv/w279/dist', '--mode=docs', '--out=x']);
  assert.equal(served.mode, 'docs');
  assert.equal(served.dist, '/srv/w279/dist');
  assert.equal(served.url, null, 'a dist is served by the tool: no origin given');
}
for (const bad of [[], ['smoke', '--url=http://127.0.0.1:1'], ['boot'], ['boot', '--url=127.0.0.1:1'], ['boot', '--url=http://127.0.0.1:1/de'],
  ['docs', '--url=http://127.0.0.1:1', '--deadline-s=0'], ['docs', '--url=http://127.0.0.1:1', '--plant'], ['--dist=dist'],
  ['--mode=boot', '--dist=dist', '--url=http://127.0.0.1:1'], ['boot', '--mode=docs', '--dist=dist'], ['--mode=smoke', '--dist=dist']]) {
  assert.throws(() => parseArgs(bad), (error) => error.usage === true, `usage error for ${bad.join(' ')}`);
}

console.log('release-smoke.selftest: the boot table is every locale with its lang; each boot and docs defect fails on its own and a clean run passes; lines keep 278\'s form; statuses come from HEAD or a one-byte range');
