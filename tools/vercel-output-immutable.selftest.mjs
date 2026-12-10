// The cache families as routes of Vercel's hit phase (hit-routes-283, 2026-12-09): only files that exist in the build output
// ever carry a family's header, because the hit phase runs only after the filesystem found the file; a missing path keeps
// Vercel's default even when its name has a family's shape (deploy 89's trap stays closed). The block goes at the end of
// the filesystem phase in the table `vercel build` writes (rewrites, then the /api 404, then `handle: error`), follows
// Vercel's hit rules, is idempotent, and --check refuses a table without it, with the per-file routes of 281 and earlier,
// or with any file outside its family's header. History: per-file routes ahead of the filesystem handle 2026-09-25 to 281.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import {
  CACHE_HIT_ROUTES, IMMUTABLE_CACHE_CONTROL, MANIFEST_CACHE_CONTROL, RUNTIME_CACHE_CONTROL, applyCacheRoutes, cacheControlFor,
  cacheRouteProblems, cacheRoutePlan, listCollisionManifests, listHashedAssets, listManifestFiles, listRuntimeFiles,
} from './vercel-output-immutable.mjs';

const DEFAULT_CACHE_CONTROL = 'public, max-age=0, must-revalidate';
const root = mkdtempSync(join(tmpdir(), 'cot-vercel-output-'));
const output = join(root, 'output');
const staticDir = join(output, 'static');
const write = (file, bytes = 'bytes') => {
  mkdirSync(dirname(join(staticDir, file)), { recursive: true });
  writeFileSync(join(staticDir, file), bytes);
};
const hashed = ['main-BH4OBsnX.js', 'index-abc12345.css', 'tankThumbs-w0SiTs32.js', 'nested/part-Zz9_-Ab1.js', 'type90X-k2BRO2jE.js'];
for (const file of [...hashed, 'readme.txt', 'plate.png', 'main-short.js', 'index-abcdefghi.css']) write(`assets/${file}`, '/* bytes */');
// The collision manifests (content-addressed beside an unhashed index), the retired v2 set, and the runtime directories.
for (const file of ['index.html', 'home.html', '404.html', 'maps/verdant-a1b2c3d4.png', 'mp-collision/index.json', 'mp-collision/notes.json',
  'mp-collision/nested/deep.0123456789ab.json', 'mp-collision/v2/index.json', 'mp-collision/v2/verdant.0a1b2c3d4e5f.json',
  'mp-collision/v2/verdant@assault-trenches.0a1b2c3d4e5f.json', 'mp-collision/v3/index.json', 'mp-collision/v3/verdant.5e4d3c2b1a0f.json',
  'mp-collision/v3/titan_gorge.5e4d3c2b1a0f.json', 'mp-collision/v3/verdant@assault-trenches.5e4d3c2b1a0f.json',
  'textures/terrain/Grass004_1K-JPG_Color.jpg', 'icons/m1a2_sepv3_angle.webp', 'icons/pt91_side_silhouette.png', 'icons/tank-assets.json',
  'fonts/ABCMonumentGrotesk-Bold.woff2', 'fonts/inter/Inter.woff2', 'fonts/inter/OFL.txt', 'audio/shot.ogg', 'audio/voice/ru/ack_01.WEBM',
  'minimaps/verdant.webp', 'media/hero.mp4', 'brand/og-image.png', 'media/site50-r14/archive.json', 'media/site50-r14/stills/s01.webp',
  'icons/hero/hero-cards.json', 'field-guide/manifest.json', 'brand/notes.txt']) write(file);
const staticPaths = () => readdirSync(staticDir, { recursive: true }).map(String)
  .filter((path) => statSync(join(staticDir, path)).isFile()).map((path) => `/${path.split('\\').join('/')}`).sort();

/** The route table `vercel build` (CLI 58) writes for this project, shortened: the vercel.json redirects and headers, the
 * filesystem phase with its check rewrites and the /api 404, then the error and miss phases. */
const baseConfig = {
  version: 3,
  routes: [
    { src: '^/surface-studio$', headers: { Location: '/gallery?layer=markup' }, status: 308 },
    { src: '^(?:/(.*))$', headers: { 'X-Content-Type-Options': 'nosniff' }, continue: true },
    { src: '^/gallery$', headers: { 'Cache-Control': 'private, no-store, max-age=0' }, continue: true },
    { handle: 'filesystem' },
    { src: '^(?:/(home|docs|gallery|brand|pad))$', dest: '/$1.html', check: true },
    { src: '^/api(/.*)?$', status: 404 },
    { handle: 'error' },
    { status: 404, src: '^(?!/api).*$', dest: '/404.html' },
    { handle: 'miss' },
    { src: '^/api/(.+)(?:\\.(?:ts))$', dest: '/api/$1', check: true },
  ],
};
writeFileSync(join(output, 'config.json'), JSON.stringify(baseConfig));

/**
 * The Cache-Control Vercel answers `path` with, for the parts this tool owns: a `continue` route ahead of the filesystem
 * handle adds its headers to every request, the hit phase runs only for a file that exists, and the last header set wins.
 */
function served(config, existing, path) {
  const exists = existing.has(path);
  let phase = null;
  let cacheControl = null;
  for (const route of config.routes) {
    if (typeof route.handle === 'string') { phase = route.handle; continue; }
    const runs = phase === null || (phase === 'hit' && exists);
    if (!runs || route.continue !== true || !new RegExp(route.src, route.caseSensitive ? '' : 'i').test(path)) continue;
    cacheControl = route.headers?.['cache-control'] ?? route.headers?.['Cache-Control'] ?? cacheControl;
  }
  return { status: exists ? 200 : 404, cacheControl: cacheControl ?? DEFAULT_CACHE_CONTROL };
}

try {
  // The listings: the plan tools/vercel-static-preview.mjs serves a local build with.
  assert.deepEqual(listHashedAssets(staticDir), [...hashed].sort(), 'only Vite-hashed files under static/assets are listed (maps and unhashed names are not)');
  assert.deepEqual(listCollisionManifests(staticDir), [], 'no content-addressed manifest at the /mp-collision root since 229');
  assert.deepEqual(listCollisionManifests(staticDir, 'mp-collision/v3'), ['titan_gorge.5e4d3c2b1a0f.json', 'verdant.5e4d3c2b1a0f.json',
    'verdant@assault-trenches.5e4d3c2b1a0f.json'], 'v3: the hashed names only — not the index, not a subdirectory');
  const runtime = listRuntimeFiles(staticDir);
  assert.deepEqual(runtime, {
    textures: ['terrain/Grass004_1K-JPG_Color.jpg'], icons: ['m1a2_sepv3_angle.webp', 'pt91_side_silhouette.png'],
    fonts: ['ABCMonumentGrotesk-Bold.woff2', 'inter/Inter.woff2'], audio: ['shot.ogg', 'voice/ru/ack_01.WEBM'], maps: ['verdant-a1b2c3d4.png'],
    minimaps: ['verdant.webp'], media: ['hero.mp4', 'site50-r14/stills/s01.webp'], brand: ['og-image.png'], 'field-guide': [],
  }, 'images, audio and fonts at any depth of the runtime directories; their JSON and licence text stay out');
  assert.deepEqual(listManifestFiles(staticDir), {
    media: ['site50-r14/archive.json'], icons: ['hero/hero-cards.json', 'tank-assets.json'], 'field-guide': ['manifest.json'],
  }, 'the run-time manifests: JSON under media/, icons/ and field-guide/ (2026-10-22, nav-perf-240)');
  const plan = cacheRoutePlan(staticDir);
  const planned = plan.flatMap(({ prefix, files, cacheControl }) => files.map((file) => [`/${prefix}/${file}`, cacheControl]));

  // The hit block: four routes Vercel accepts after `handle: hit`, at the end of the filesystem phase, before `handle: error`.
  const applied = applyCacheRoutes(baseConfig);
  assert.equal(applied.routes.length, baseConfig.routes.length + 1 + CACHE_HIT_ROUTES.length, 'one handle and four routes, whatever the file count');
  const hitAt = applied.routes.findIndex((route) => route.handle === 'hit');
  assert.deepEqual(applied.routes.slice(0, hitAt), baseConfig.routes.slice(0, 6), 'everything up to the /api 404 keeps its place: the rewrites stay in the filesystem phase');
  assert.deepEqual(applied.routes.slice(hitAt + 1, hitAt + 5), CACHE_HIT_ROUTES, 'the four family routes follow the hit handle');
  assert.deepEqual(applied.routes.slice(hitAt + 5), baseConfig.routes.slice(6), 'the error and miss phases follow unchanged');
  assert.equal(applied.routes.slice(0, applied.routes.findIndex((route) => route.handle === 'filesystem')).some((route) => /max-age=[1-9]/.test(JSON.stringify(route.headers ?? {}))), false,
    'no route ahead of the filesystem handle carries a family header');
  for (const route of CACHE_HIT_ROUTES) {
    assert.equal(route.continue, true, 'after handle: hit a route must continue');
    assert.equal('dest' in route || 'status' in route, false, 'after handle: hit a route may set neither dest nor status');
    assert.ok(route.src.startsWith('^/') && route.src.endsWith('$'));
  }
  assert.ok(CACHE_HIT_ROUTES.reduce((sum, route) => sum + route.src.length, 0) < 400, 'about 300 characters of regex, against 900 KB of per-file routes in 281');
  assert.deepEqual(applyCacheRoutes(applied), applied, 'reapplying changes nothing');
  assert.notEqual(applied.routes[hitAt + 1], CACHE_HIT_ROUTES[0], 'the config gets copies, never the frozen constants');
  const withHit = { routes: [{ handle: 'filesystem' }, { handle: 'hit' }, { src: '^/x$', headers: { 'x-robots-tag': 'none' }, continue: true }, { handle: 'error' }] };
  assert.deepEqual(applyCacheRoutes(withHit).routes.map((route) => route.handle ?? route.src),
    ['filesystem', 'hit', '^/x$', ...CACHE_HIT_ROUTES.map((route) => route.src), 'error'], 'a hit phase the build already has is appended to, never repeated');
  assert.throws(() => applyCacheRoutes({ routes: [{ src: '^/a$', dest: '/b' }] }), /no \{ handle: "filesystem" \}/);

  // Served: every planned file gets its family's header; a miss gets the default even when its name has a family's shape.
  const existing = new Set(staticPaths());
  for (const [path, cacheControl] of planned) {
    assert.deepEqual(served(applied, existing, path), { status: 200, cacheControl }, `${path} gets its family's Cache-Control`);
    assert.equal(cacheControlFor(path), cacheControl);
  }
  assert.equal(cacheControlFor('/audio/voice/ru/ack_01.webm'), RUNTIME_CACHE_CONTROL, 'the runtime family matches any case, like its file pattern');
  for (const path of ['/assets/x-AAAAAAAA.js', '/assets/main-DEADBEEF.js', '/mp-collision/v3/verdant.000000000000.json', '/audio/missing.ogg',
    '/icons/missing_angle.webp', '/media/missing.mp4', '/media/missing.json', '/field-guide/missing.json']) {
    assert.ok(cacheControlFor(path), `${path} has a family's shape`);
    assert.deepEqual(served(applied, existing, path), { status: 404, cacheControl: DEFAULT_CACHE_CONTROL }, `${path} is missing: it never reaches the hit phase`);
  }
  for (const path of ['/assets/readme.txt', '/assets/main-short.js', '/assets/index-abcdefghi.css', '/mp-collision/index.json', '/mp-collision/v3/index.json',
    '/mp-collision/nested/deep.0123456789ab.json', '/mp-collision/v2/verdant.0a1b2c3d4e5f.json', '/fonts/inter/OFL.txt', '/brand/notes.txt',
    '/index.html', '/home.html', '/404.html']) {
    assert.equal(cacheControlFor(path), null, `${path} is in no family`);
    assert.deepEqual(served(applied, existing, path), { status: 200, cacheControl: DEFAULT_CACHE_CONTROL }, `${path} exists and keeps Vercel's default`);
  }
  for (const path of ['/assets/MAIN-BH4OBSNX.js', '/assets/main-BH4OBsnX.js.map', '/maps/verdant.webp', '/mp-collision/v3/VERDANT.5e4d3c2b1a0f.json']) {
    assert.equal(served(applied, existing, path).cacheControl, DEFAULT_CACHE_CONTROL, `${path}: odd case or a near miss never earns a long header`);
  }
  // Deploy 89's trap, for contrast: a prefix rule ahead of the filesystem handle answers the miss too.
  const deploy89 = { routes: [{ src: '^/assets(?:/(.*))$', headers: { 'Cache-Control': IMMUTABLE_CACHE_CONTROL }, continue: true }, ...applied.routes] };
  assert.equal(served(deploy89, existing, '/assets/x-AAAAAAAA.js').cacheControl, IMMUTABLE_CACHE_CONTROL);

  // The check: the applied table passes; each way it can go wrong is named.
  const paths = staticPaths();
  assert.deepEqual(cacheRouteProblems(applied, plan, paths), [], 'the applied table passes');
  const without = cacheRouteProblems(baseConfig, plan, paths);
  assert.match(without[0], /needs one \{ handle: "hit" \}, not 0/);
  assert.equal(without.filter((problem) => /the hit block needs the .* route once, not 0 times/.test(problem)).length, 4);
  assert.match(without.at(-1), new RegExp(`^${planned.length} files do not get exactly their family's Cache-Control: /assets/index-abc12345\\.css \\(no route\\)`));
  const perFile = { src: '^/assets/(?:index\\-abc12345\\.css|main\\-BH4OBsnX\\.js)$', caseSensitive: true, headers: { 'cache-control': IMMUTABLE_CACHE_CONTROL }, continue: true };
  assert.deepEqual(cacheRouteProblems({ routes: [perFile, ...applied.routes] }, plan, paths),
    ['1 routes outside the hit block set a family Cache-Control, which a miss would get too (route 0 ^/assets/(?:index\\-abc12345\\.css|main\\-BH4OBsnX\\.js)$)'],
    'a per-file route of 281 and earlier fails the check');
  assert.match(cacheRouteProblems(deploy89, plan, paths)[0], /^1 routes outside the hit block set a family Cache-Control.*\^\/assets\(\?:\/\(\.\*\)\)\$/, 'so does deploy 89\'s prefix rule');
  const behindError = { routes: applied.routes.map((route) => (route.handle === 'error' ? { handle: 'hit' } : route.handle === 'hit' ? { handle: 'error' } : route)) };
  assert.deepEqual(cacheRouteProblems({ routes: [{ handle: 'hit' }, ...baseConfig.routes] }, plan, paths).slice(0, 1), ['the hit block must follow the filesystem phase']);
  assert.ok(cacheRouteProblems(behindError, plan, paths).some((problem) => /route \d+ after \{ handle: "hit" \} must set continue: true and neither dest nor status/.test(problem)),
    'the error phase\'s 404 route moved behind handle: hit breaks Vercel\'s hit rules');
  const routed = (patch) => ({ routes: applied.routes.map((route) => (route.src === CACHE_HIT_ROUTES[2].src ? { ...route, ...patch } : route)) });
  assert.ok(cacheRouteProblems(routed({ dest: '/x' }), plan, paths).some((problem) => /must set continue: true and neither dest nor status/.test(problem)));
  assert.ok(cacheRouteProblems(routed({ continue: undefined }), plan, paths).some((problem) => /must set continue: true/.test(problem)));
  const shortTtl = cacheRouteProblems(routed({ headers: { 'cache-control': MANIFEST_CACHE_CONTROL } }), plan, paths);
  assert.ok(shortTtl.some((problem) => problem.startsWith(`the hit block needs the ${CACHE_HIT_ROUTES[2].src} route once, not 0 times`)));
  assert.ok(shortTtl.some((problem) => /^12 files do not get exactly their family's Cache-Control: \/textures\/terrain\/Grass004_1K-JPG_Color\.jpg \(public, max-age=60/.test(problem)),
    'a family route with another header fails every file of the family');
  assert.deepEqual(cacheRouteProblems(applied, plan, [...paths, '/audio/stray.ogg']), ['1 files outside the families would get a family header: /audio/stray.ogg'],
    'a file the plan does not list but a family route would answer fails the check');

  // The CLI on an output: --check fails before, the tool writes the block once, --check passes, and catches the old shape.
  const tool = new URL('./vercel-output-immutable.mjs', import.meta.url).pathname;
  const check = () => spawnSync(process.execPath, [tool, `--output=${output}`, '--check'], { encoding: 'utf8' });
  assert.equal(check().status, 1, 'without the hit block --check exits non-zero');
  const first = execFileSync(process.execPath, [tool, `--output=${output}`], { encoding: 'utf8' });
  assert.match(first, /4 hit routes \(\d{3} characters of regex\) at the end of the filesystem phase; misses keep Vercel's default — 8 files public, max-age=31536000, immutable \(assets 5, mp-collision\/v3 3\); 12 files public, max-age=3600, stale-while-revalidate=86400 \(textures 1, icons 2, fonts 2, audio 2, maps 1, minimaps 1, media 2, brand 1\); 4 files public, max-age=60, stale-while-revalidate=3600 \(media 1, icons 2, field-guide 1\)/);
  const once = readFileSync(join(output, 'config.json'), 'utf8');
  assert.deepEqual(JSON.parse(once), applied, 'the CLI writes what applyCacheRoutes returns');
  execFileSync(process.execPath, [tool, `--output=${output}`], { encoding: 'utf8' });
  assert.equal(readFileSync(join(output, 'config.json'), 'utf8'), once, 'running the tool again changes nothing');
  const passed = check();
  assert.equal(passed.status, 0, passed.stderr);
  assert.match(passed.stdout, /the hit block gives every file its family's header and no other file one/);
  writeFileSync(join(output, 'config.json'), JSON.stringify({ ...applied, routes: [perFile, ...applied.routes] }));
  const legacy = check();
  assert.equal(legacy.status, 1, 'a per-file route left ahead of the filesystem handle fails --check');
  assert.match(legacy.stderr, /1 routes outside the hit block set a family Cache-Control/);
  writeFileSync(join(output, 'config.json'), once);
  // /mp-collision/ (root) held production 224's frozen manifests until 229: the hit block does not cover it, so a manifest
  // there again fails --check instead of shipping without its header.
  write('mp-collision/verdant.3700dca0d36b.json');
  assert.deepEqual(listCollisionManifests(staticDir), ['verdant.3700dca0d36b.json']);
  const stray = check();
  assert.equal(stray.status, 1);
  assert.match(stray.stderr, /1 files do not get exactly their family's Cache-Control: \/mp-collision\/verdant\.3700dca0d36b\.json \(no route\)/);
} finally {
  rmSync(root, { recursive: true, force: true });
}
console.log('vercel-output-immutable.selftest: four hit-phase family routes at the end of the filesystem phase (before handle: error, rewrites untouched), Vercel\'s hit rules, idempotent; every planned file gets its family\'s header, a missing family-shaped path keeps the default, deploy 89\'s rule and the per-file routes of 281 fail --check, and so does any file outside its family\'s header');
