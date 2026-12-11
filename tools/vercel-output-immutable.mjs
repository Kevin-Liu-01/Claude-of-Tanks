#!/usr/bin/env node
// Cache-Control for the prebuilt Vercel output (2026-09-25; collision manifests and runtime files 2026-10-01; Vercel's
// `hit` phase 2026-12-09, hit-routes-283).
//
// Vite emits every bundle under /assets/ as `[name]-[hash][ext]`, so those files may be cached
// for a year — but a vercel.json header rule such as `/assets/(.*)` applies to 404s as well, and
// Vercel's edge cached those under deploy 89: one transient miss during a promotion became a
// permanent "A game file failed to download" for every player on that edge. The rule is gone
// (deploy 93, tools/vercel-config.selftest.mjs). This tool runs after `vercel build` and before
// `vercel deploy --prebuilt` and writes the headers into `.vercel/output/config.json` as routes of
// Vercel's `hit` phase, which runs only after the filesystem found a file (Vercel's own Next.js and
// React Router builders put their immutable headers there). A path that is not in the build never
// reaches the phase, so a miss keeps Vercel's default must-revalidate answer and heals on the next
// request. After `handle: hit` a route must `continue` and may set neither `dest` nor `status`.
//
// Until 283 the tool wrote one route per group of 40 existing files ahead of the filesystem handle
// instead. Release 281 shipped 720 of them, about 900 KB of regex for 28,515 files, and every request
// paid for the whole table in routing CPU: 28 ms a request, which Vercel bills above 10 ms (the Vercel
// spend audit, 2026-12-09, about $16 a month). Four family routes now give the same files the same
// headers; the hit block goes at the end of the filesystem phase, before the next handle (`error` in
// this project's table), or at the end of a hit phase the build already has.
//
// The families (INFRA-P10 / FE-P17, 2026-10-01 — 158,928 revalidations a week were 28 % of production requests):
//   - /assets/<name>-<hash>.<ext> (Vite)                       → immutable for a year;
//   - /mp-collision/v3/<map>.<sha256[0..12]>.json (content-addressed collision manifests, this build's; the index stays
//     default; /mp-collision/ held production 224's until 229, and /mp-collision/v2/ production 228's until 272)
//                                                              → immutable for a year;
//   - images, audio and fonts under textures/, icons/, fonts/, audio/, maps/, minimaps/ (same URL across deploys)
//                                                              → max-age=3600, stale-while-revalidate=86400;
//   - the public pages' images and videos under media/, brand/, field-guide/ (2026-10-22, nav-perf-240: a warm visit to
//     /home, /docs or /gallery paid one revalidation round trip per still, poster and loop) → the same hour and day;
//   - the JSON manifests the pages and the Garage fetch at run time under media/, icons/, field-guide/ (the archive,
//     the fleet takes, the hero cards; the same for every visitor, changed only by a deploy)
//                                                              → max-age=60, stale-while-revalidate=3600.
// `cacheRoutePlan` lists the files of each family that exist (tools/vercel-static-preview.mjs serves a local build with
// it); `--check` proves the hit routes give exactly those files their family's header and no other file any.
//
//   node tools/vercel-output-immutable.mjs [--output=.vercel/output]
//   node tools/vercel-output-immutable.mjs --check     # exit 1 unless the hit block is in place and covers every file
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { isDeepStrictEqual } from 'node:util';

export const IMMUTABLE_CACHE_CONTROL = 'public, max-age=31536000, immutable';
/** Not content-hashed, so a deploy may change a file under the same URL: an hour fresh, a day served stale while revalidating. */
export const RUNTIME_CACHE_CONTROL = 'public, max-age=3600, stale-while-revalidate=86400';
/** Vite's `[name]-[hash][extname]` (an eight-character base64url hash). */
export const HASHED_ASSET_RE = /-[A-Za-z0-9_-]{8}\.[a-z0-9]+$/;
/**
 * The collision manifests vite.config.ts emits as `<map>.<sha256[0..12]>.json` (a mode's battlefield variant as
 * `<map>@<variant>.<sha256[0..12]>.json`, 2026-10-08); `index.json` names them and is not hashed.
 */
const COLLISION_MANIFEST_RE = /^[a-z0-9_-]+(?:@[a-z0-9-]+)?\.[0-9a-f]{12}\.json$/;
/** Same URL across deploys, changed only by a deploy: a minute fresh, an hour served stale while revalidating. */
export const MANIFEST_CACHE_CONTROL = 'public, max-age=60, stale-while-revalidate=3600';
/** Public directories the game and the public pages load at runtime; only their media files take the moderate TTL. */
const RUNTIME_DIRS = Object.freeze(['textures', 'icons', 'fonts', 'audio', 'maps', 'minimaps', 'media', 'brand', 'field-guide']);
const RUNTIME_FILE_RE = /\.(?:png|webp|jpe?g|avif|gif|svg|ktx2|ogg|mp3|wav|m4a|opus|woff2?|ttf|otf|webm|mp4)$/i;
/** Directories whose JSON manifests a page fetches at run time (tool JSON elsewhere keeps the default). */
const MANIFEST_DIRS = Object.freeze(['media', 'icons', 'field-guide']);
const MANIFEST_FILE_RE = /\.json$/i;
const FAMILY_CACHE_CONTROLS = new Set([IMMUTABLE_CACHE_CONTROL, RUNTIME_CACHE_CONTROL, MANIFEST_CACHE_CONTROL]);

const hitRoute = (src, cacheControl, caseSensitive) => Object.freeze({
  src, ...(caseSensitive ? { caseSensitive: true } : {}), headers: Object.freeze({ 'cache-control': cacheControl }), continue: true,
});
/**
 * The hit block's routes, one per family, built from the same patterns `cacheRoutePlan` lists files with. Vercel matches
 * `src` case-insensitively unless a route sets `caseSensitive`; the runtime and manifest patterns are case-insensitive
 * like their file patterns, and the hit phase only ever sees files that exist.
 */
export const CACHE_HIT_ROUTES = Object.freeze([
  hitRoute(`^/assets/.+${HASHED_ASSET_RE.source}`, IMMUTABLE_CACHE_CONTROL, true),
  hitRoute(`^/mp-collision/v3/${COLLISION_MANIFEST_RE.source.slice(1)}`, IMMUTABLE_CACHE_CONTROL, true),
  hitRoute(`^/(?:${RUNTIME_DIRS.join('|')})/.+${RUNTIME_FILE_RE.source}`, RUNTIME_CACHE_CONTROL, false),
  hitRoute(`^/(?:${MANIFEST_DIRS.join('|')})/.+${MANIFEST_FILE_RE.source}`, MANIFEST_CACHE_CONTROL, false),
]);

function walk(root, accept) {
  if (!existsSync(root)) return [];
  const out = [];
  const visit = (dir) => {
    for (const entry of readdirSync(dir)) {
      const full = join(dir, entry);
      if (statSync(full).isDirectory()) visit(full);
      else if (accept(entry)) out.push(relative(root, full).split('\\').join('/'));
    }
  };
  visit(root);
  return out.sort();
}

/** Every hashed file under `<staticDir>/assets`, as posix paths relative to `assets/`, sorted. */
export function listHashedAssets(staticDir) {
  return walk(join(staticDir, 'assets'), (name) => HASHED_ASSET_RE.test(name));
}

/** The content-addressed collision manifests directly under `<staticDir>/<route>` (never `index.json`): `mp-collision/v3`
 * (this build's, the maps lane 2026-10-20) and `mp-collision` (none since 229: production 224's frozen files were retired;
 * production 228's on `mp-collision/v2` were retired in 272, and that route answers like any unknown path). */
export function listCollisionManifests(staticDir, route = 'mp-collision') {
  return walk(join(staticDir, route), (name) => COLLISION_MANIFEST_RE.test(name)).filter((path) => !path.includes('/'));
}

/** `{ dir: [paths relative to dir] }` for the runtime images, video, audio and fonts that exist. */
export function listRuntimeFiles(staticDir) {
  return Object.fromEntries(RUNTIME_DIRS.map((dir) => [dir, walk(join(staticDir, dir), (name) => RUNTIME_FILE_RE.test(name))]));
}

/** `{ dir: [paths relative to dir] }` for the JSON manifests that exist. */
export function listManifestFiles(staticDir) {
  return Object.fromEntries(MANIFEST_DIRS.map((dir) => [dir, walk(join(staticDir, dir), (name) => MANIFEST_FILE_RE.test(name))]));
}

/** The families of an output directory: a URL prefix, its files that exist and their Cache-Control. */
export function cacheRoutePlan(staticDir) {
  const runtime = listRuntimeFiles(staticDir);
  const manifests = listManifestFiles(staticDir);
  return [
    { prefix: 'assets', files: listHashedAssets(staticDir), cacheControl: IMMUTABLE_CACHE_CONTROL },
    { prefix: 'mp-collision', files: listCollisionManifests(staticDir), cacheControl: IMMUTABLE_CACHE_CONTROL },
    { prefix: 'mp-collision/v3', files: listCollisionManifests(staticDir, 'mp-collision/v3'), cacheControl: IMMUTABLE_CACHE_CONTROL },
    ...RUNTIME_DIRS.map((dir) => ({ prefix: dir, files: runtime[dir], cacheControl: RUNTIME_CACHE_CONTROL })),
    ...MANIFEST_DIRS.map((dir) => ({ prefix: dir, files: manifests[dir], cacheControl: MANIFEST_CACHE_CONTROL })),
  ];
}

function routeCacheControl(route) {
  const headers = route?.headers || {};
  return String(headers['cache-control'] ?? headers['Cache-Control'] ?? '');
}

const isHandle = (route) => Boolean(route) && typeof route.handle === 'string';
const matcher = (route) => new RegExp(route.src, route.caseSensitive === true ? '' : 'i');
const familyMatchers = CACHE_HIT_ROUTES.map((route) => ({ re: matcher(route), cacheControl: routeCacheControl(route) }));

/** The Cache-Control the hit block gives `path` when it is a file that exists (null: Vercel's default). */
export function cacheControlFor(path) {
  return familyMatchers.find(({ re }) => re.test(path))?.cacheControl ?? null;
}

/** The index of the next handle after `start`: the end of the phase that `start` opens. */
function phaseEnd(routes, start) {
  const next = routes.findIndex((route, index) => index > start && isHandle(route));
  return next === -1 ? routes.length : next;
}

/** The config with the hit block in place: appended to the build's hit phase, or a new one at the end of the filesystem phase. */
export function applyCacheRoutes(config) {
  const own = new Set(CACHE_HIT_ROUTES.map((route) => route.src));
  const routes = (Array.isArray(config.routes) ? config.routes : []).filter((route) => isHandle(route) || !own.has(route?.src));
  const fresh = CACHE_HIT_ROUTES.map((route) => structuredClone(route));
  const hit = routes.findIndex((route) => route?.handle === 'hit');
  if (hit !== -1) routes.splice(phaseEnd(routes, hit), 0, ...fresh);
  else {
    const filesystem = routes.findIndex((route) => route?.handle === 'filesystem');
    if (filesystem === -1) throw new Error('config.json has no { handle: "filesystem" }: the hit phase follows it');
    routes.splice(phaseEnd(routes, filesystem), 0, { handle: 'hit' }, ...fresh);
  }
  return { ...config, routes };
}

/**
 * What keeps `config` from serving each family's header on exactly its files (empty when nothing does): one hit block after
 * the filesystem phase holding the four family routes as Vercel accepts them, no family or immutable Cache-Control on a route
 * outside it (the per-file routes before 283, or a prefix rule like deploy 89's, which answers misses too), every planned
 * file matched by exactly one family route of its own Cache-Control, and no other file of `staticPaths` matched at all.
 */
export function cacheRouteProblems(config, plan, staticPaths = []) {
  const routes = Array.isArray(config.routes) ? config.routes : [];
  const problems = [];
  const hits = routes.filter((route) => route?.handle === 'hit').length;
  const hitAt = routes.findIndex((route) => route?.handle === 'hit');
  const filesystemAt = routes.findIndex((route) => route?.handle === 'filesystem');
  if (hits !== 1) problems.push(`config.json needs one { handle: "hit" }, not ${hits}`);
  else if (filesystemAt === -1 || hitAt < filesystemAt) problems.push('the hit block must follow the filesystem phase');
  const hitRoutes = [];
  const stray = [];
  let phase = null;
  routes.forEach((route, index) => {
    if (isHandle(route)) { phase = route.handle; return; }
    const cacheControl = routeCacheControl(route);
    if (phase === 'hit') {
      hitRoutes.push(route);
      if (route?.continue !== true || 'dest' in route || 'status' in route) {
        problems.push(`route ${index} after { handle: "hit" } must set continue: true and neither dest nor status`);
      }
    } else if (FAMILY_CACHE_CONTROLS.has(cacheControl) || /immutable/i.test(cacheControl)) stray.push(`${index} ${String(route?.src).slice(0, 60)}`);
  });
  if (stray.length) problems.push(`${stray.length} routes outside the hit block set a family Cache-Control, which a miss would get too (route ${stray.slice(0, 3).join(', route ')})`);
  for (const family of CACHE_HIT_ROUTES) {
    const count = hitRoutes.filter((route) => isDeepStrictEqual(route, family)).length;
    if (count !== 1) problems.push(`the hit block needs the ${family.src} route once, not ${count} times`);
  }
  const matchers = hitRoutes.filter((route) => typeof route.src === 'string' && routeCacheControl(route))
    .map((route) => ({ re: matcher(route), cacheControl: routeCacheControl(route) }));
  const planned = new Set();
  const wrong = [];
  for (const { prefix, files, cacheControl } of plan) {
    for (const file of files) {
      const path = `/${prefix}/${file}`;
      planned.add(path);
      const found = matchers.filter(({ re }) => re.test(path));
      if (found.length !== 1 || found[0].cacheControl !== cacheControl) {
        wrong.push(`${path} (${found.length ? found.map((entry) => entry.cacheControl).join(' + ') : 'no route'})`);
      }
    }
  }
  if (wrong.length) problems.push(`${wrong.length} files do not get exactly their family's Cache-Control: ${wrong.slice(0, 3).join(', ')}`);
  const extra = staticPaths.filter((path) => !planned.has(path) && matchers.some(({ re }) => re.test(path)));
  if (extra.length) problems.push(`${extra.length} files outside the families would get a family header: ${extra.slice(0, 3).join(', ')}`);
  return problems;
}

function arg(name, fallback) {
  const hit = process.argv.find((value) => value.startsWith(`--${name}=`));
  return hit ? hit.slice(name.length + 3) : fallback;
}

function summary(plan) {
  return [...FAMILY_CACHE_CONTROLS].map((cacheControl) => {
    const families = plan.filter((entry) => entry.cacheControl === cacheControl && entry.files.length);
    const total = families.reduce((sum, { files }) => sum + files.length, 0);
    return `${total} files ${cacheControl} (${families.map(({ prefix, files }) => `${prefix} ${files.length}`).join(', ') || 'none'})`;
  }).join('; ');
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const output = arg('output', '.vercel/output');
  const configPath = join(output, 'config.json');
  if (!existsSync(configPath)) { console.error(`vercel-output-immutable: no ${configPath} — run \`vercel build\` first`); process.exit(1); }
  const staticDir = join(output, 'static');
  const plan = cacheRoutePlan(staticDir);
  if (plan[0].files.length === 0) { console.error(`vercel-output-immutable: no hashed files under ${join(staticDir, 'assets')}`); process.exit(1); }
  const config = JSON.parse(readFileSync(configPath, 'utf8'));
  if (process.argv.includes('--check')) {
    const problems = cacheRouteProblems(config, plan, walk(staticDir, () => true).map((path) => `/${path}`));
    for (const problem of problems) console.error(`vercel-output-immutable: ${problem}`);
    if (problems.length) process.exit(1);
    console.log(`vercel-output-immutable: the hit block gives every file its family's header and no other file one — ${summary(plan)}`);
    process.exit(0);
  }
  const next = applyCacheRoutes(config);
  writeFileSync(configPath, `${JSON.stringify(next, null, 2)}\n`);
  const regex = CACHE_HIT_ROUTES.reduce((sum, route) => sum + route.src.length, 0);
  console.log(`vercel-output-immutable: ${CACHE_HIT_ROUTES.length} hit routes (${regex} characters of regex) at the end of the filesystem phase; misses keep Vercel's default — ${summary(plan)}`);
}
