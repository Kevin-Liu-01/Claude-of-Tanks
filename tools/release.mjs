#!/usr/bin/env node
// The versioned production release (2026-10-01; infra audit P14/P17, hygiene H2d). It replaces the
// scratchpad-only deploy driver (`deploy-prod-main.sh`) with one Node tool any teammate can run from a
// clone. Deploys stay manual, once per round, after a green `node tools/gate.mjs`; nothing here runs
// in CI. Every subcommand takes --dry-run, which prints each command and changes nothing (it runs
// only read-only git, never Vercel, wrangler or a network request).
//
//   build <sha>    temporary git worktree of <sha>; npm ci; vercel pull --yes --environment=production;
//                  drop the redacted VITE_*="[SENSITIVE]" lines the pull writes; vercel build --prod;
//                  restore the lockfile the build's install rewrites; carry the deployed releases' hashed
//                  /assets files forward from the local release cache (below); node
//                  tools/vercel-output-immutable.mjs (the cache families as hit-phase routes) and its --check. The pulled .vercel/.env*.local files
//                  are deleted in a finally block. A build records nothing in the cache: it writes its own
//                  file list to .vercel/cot-release.json beside the output (never uploaded).
//   deploy <sha>   refuse a version not past the last docs/DEPLOYS.md row; check the build's own file list, vercel deploy --prebuilt --prod --archive=tgz from that
//                  worktree with the git metadata of <sha>, then record the release in the cache, then verify, then
//                  remove the worktree (--keep keeps it, --no-verify skips verify). (2026-11-02 audit S5) The deploy is
//                  irreversible and live at once, so the release is recorded before verify: a verify that fails (the
//                  alias not moved yet) no longer leaves a live release out of the carry (the open-tabs 404 trap), and
//                  each failure after the deploy names the stage and the command that finishes it.
//   record <sha>   record a release deployed straight with the Vercel CLI: the served stamp must name <sha>
//                  (--no-verify skips the check), then the build's own files go into the cache.
//   verify <sha>   the served application-version stamp names <sha> (retried while the alias moves);
//                  --sweep also requires every chunk the served index names to answer 200, a
//                  missing chunk to stay uncacheable (the 2026-09-25 rule), and one HEAD per cache family to
//                  answer its header: a hashed chunk immutable, an audio file and a media manifest their TTLs,
//                  a made-up hashed name 404 without a long one (hit-routes-283).
//   rollback       promote the production deployment before the one serving the live stamp, or
//                  --to=<deployment url|id>. `vercel promote` also turns production-domain
//                  auto-assignment back on, which a plain `vercel rollback` leaves off.
//   workers <sha>  temporary worktree of <sha>; per Worker (rooms, telemetry; --only=<name>): npm ci,
//                  typecheck, test, wrangler deploy --tag <sha12> --message "<sha12> <subject>". Each deployed
//                  Worker's commit is recorded in the release cache (workers.json), so which web release pairs with
//                  which Workers is on record (2026-11-02 audit S5); a failure part-way names the Workers left on
//                  another commit, and a Worker that deployed but could not be recorded (the cache lock busy) as live at
//                  <sha> but unrecorded (round 2 U39), with --record-only=<name>: record that Worker at <sha> without a
//                  deploy (no worktree, no wrangler), the command that error names.
//   clean <sha>    remove the build worktree of <sha>.
//
// The release (Kevin 2026-12-01): package.json's version at <sha> is the release, then a patch ("280.0.0" is 280,
// "280.1.0" its hotfix 280.1; tools/appVersion.ts). `build` and `deploy` read it from the commit, refuse one that is not
// past the newest release in that commit's docs/DEPLOYS.md (and this checkout's), and `deploy` titles the deployment
// "Release <release> (<sha7>)" itself: there is no --title, so a deploy is never untitled (279.1 went out without one and
// the dashboard showed the last commit's subject, read as 280 being live).
//
// Options: --scope=<team> (env COT_VERCEL_SCOPE; default kl01s-projects), --site=<origin>
// (default https://cot.kevinliu.studio), --dir=<build worktree> (default <tmp>/cot-release-<sha12>).
// The Vercel CLI is `vercel` on PATH (or COT_VERCEL_BIN) and must be major version VERCEL_CLI_MAJOR.
//
// Old tabs after a deploy (2026-10-02): a tab opened before a deploy keeps importing the chunks its
// page named, and a deploy used to remove every hashed file the new build did not emit (deploy 163:
// one tab asked for a removed chunk 33,875 times in a day, 6 % of the week's requests). `build` keeps
// a local release cache outside git (--asset-cache=<dir>, env COT_RELEASE_ASSET_CACHE, default
// ~/.cache/cot-release): every DEPLOYED release records its own hashed /assets files there, and the next
// builds copy the files of the last --carry=<N> releases (default 3, 0 disables) that the new build lacks
// into .vercel/output/static/assets before the immutable routes are written, newest release first, up to
// --carry-max-mb=<MB> (default 200). Hashed names never collide, so nothing the new build emits is
// replaced; the cache keeps the newest N + 1 releases and prunes every file none of them names. Release
// 254's trap (2026-10-26): builds used to record themselves, so a round's measuring builds pushed the live
// release out of the carry and its chunks would have 404'd for open tabs; a release is now recorded only
// when it is deployed (`deploy`, or `record` after a direct CLI deploy).
import { execFileSync, spawn } from 'node:child_process';
import { constants as fsConstants, copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync,
  writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { IMMUTABLE_CACHE_CONTROL, MANIFEST_CACHE_CONTROL, RUNTIME_CACHE_CONTROL, cacheControlFor, listHashedAssets }
  from './vercel-output-immutable.mjs';
import { claimOwnedLock, reapDeadLock, releaseOwnedLock } from './capture-lock.mjs';
import { releaseFromPackageVersion } from './appVersion.ts';

export const RELEASE_DEFAULTS = Object.freeze({
  scope: 'kl01s-projects',
  site: 'https://cot.kevinliu.studio',
  project: 'claude-of-tanks',
  ref: 'main',
  githubLogin: 'Kevin-Liu-01',
  githubOrg: 'Kevin-Liu-01',
  githubRepo: 'Claude-of-Tanks',
  githubRepoId: '1316388080',
});
export const VERCEL_CLI_MAJOR = 58;
/** How many earlier releases' hashed /assets files a build carries forward, and the byte cap on what it copies. */
export const ASSET_CARRY_DEFAULTS = Object.freeze({ releases: 3, maxBytes: 200 * 1024 * 1024 });
const COMMANDS = new Set(['build', 'deploy', 'record', 'verify', 'rollback', 'workers', 'clean']);
const NEEDS_SHA = new Set(['build', 'deploy', 'record', 'verify', 'workers', 'clean']);
const USES_CACHE = new Set(['build', 'deploy', 'record', 'workers']);

/** The local release cache: --asset-cache, else COT_RELEASE_ASSET_CACHE, else ~/.cache/cot-release (never in a checkout). */
export function defaultAssetCacheDir(env = process.env, home = homedir()) {
  return env.COT_RELEASE_ASSET_CACHE ? resolve(env.COT_RELEASE_ASSET_CACHE) : join(home, '.cache', 'cot-release');
}

/** Parse the command line; throws on misuse (exit 2). */
export function parseReleaseArgs(argv, env = process.env) {
  const [command, ...rest] = argv;
  if (!COMMANDS.has(command)) throw new Error(`Usage: node tools/release.mjs <${[...COMMANDS].join('|')}> [<sha>] [options] [--dry-run]`);
  const options = { command, sha: null, dryRun: false, scope: env.COT_VERCEL_SCOPE || RELEASE_DEFAULTS.scope,
    site: RELEASE_DEFAULTS.site, dir: null, ref: RELEASE_DEFAULTS.ref, to: null, only: null,
    attempts: 12, intervalMs: 10_000, sweep: false, keep: false, verify: true, recordOnly: null,
    assetCache: defaultAssetCacheDir(env), carryReleases: ASSET_CARRY_DEFAULTS.releases, carryMaxBytes: ASSET_CARRY_DEFAULTS.maxBytes };
  for (const arg of rest) {
    const [flag, ...parts] = arg.split('=');
    const value = parts.join('=');
    if (!arg.startsWith('--') && !options.sha && NEEDS_SHA.has(command)) options.sha = arg;
    else if (arg === '--dry-run') options.dryRun = true;
    else if (flag === '--asset-cache' && value && USES_CACHE.has(command)) options.assetCache = resolve(value);
    else if (flag === '--carry' && /^\d+$/.test(value) && Number(value) <= 50 && command === 'build') options.carryReleases = Number(value);
    else if (flag === '--carry-max-mb' && /^[1-9]\d*$/.test(value) && command === 'build') options.carryMaxBytes = Number(value) * 1024 * 1024;
    else if (flag === '--scope' && /^[\w.-]+$/.test(value)) options.scope = value;
    else if (flag === '--site' && /^https?:\/\/[^/\s]+$/.test(value)) options.site = value;
    else if (flag === '--dir' && value) options.dir = resolve(value);
    else if (flag === '--title') throw new Error('--title is gone: deploy titles the deployment "Release <release> (<sha7>)" from package.json\'s version at the commit');
    else if (flag === '--ref' && /^[\w./-]+$/.test(value) && command === 'deploy') options.ref = value;
    else if (flag === '--to' && /^[\w.:/-]+$/.test(value) && command === 'rollback') options.to = value;
    else if (flag === '--only' && /^[a-z][\w-]*$/.test(value) && command === 'workers') options.only = value;
    else if (flag === '--record-only' && /^[a-z][\w-]*$/.test(value) && command === 'workers') options.recordOnly = value;
    else if (flag === '--attempts' && /^[1-9]\d*$/.test(value) && command !== 'rollback') options.attempts = Number(value);
    else if (flag === '--interval' && /^\d+$/.test(value) && command !== 'rollback') options.intervalMs = Number(value) * 1000;
    else if (arg === '--sweep' && command === 'verify') options.sweep = true;
    else if (arg === '--keep' && command === 'deploy') options.keep = true;
    else if (arg === '--no-verify' && (command === 'deploy' || command === 'record')) options.verify = false;
    else throw new Error(`Unknown or misplaced option for ${command}: ${arg}`);
  }
  if (options.recordOnly && options.only) throw new Error('--record-only=<name> names its one Worker; drop --only');
  if (NEEDS_SHA.has(command) && !options.sha) throw new Error(`${command} needs the commit to release: node tools/release.mjs ${command} <sha>`);
  if (options.sha && !/^[\w./^~-]+$/.test(options.sha)) throw new Error(`Not a revision: ${options.sha}`);
  return options;
}

/**
 * `vercel pull` writes this project's sensitive variables as the literal [SENSITIVE]; vite build refuses
 * such a VITE_* value (tools/publicBuildEnv.ts), and an unset one resolves the official Workers from
 * src/deploymentPolicy.ts. Only those redacted browser-visible lines are dropped; every other line, secrets
 * included, is left exactly as pulled. Returns the names dropped, never a value.
 */
export function stripRedactedPublicEnv(text) {
  const dropped = [];
  const kept = text.split('\n').filter((line) => {
    const match = /^(VITE_[A-Z0-9_]*)=(["']?)\[SENSITIVE\]\2\s*$/.exec(line);
    if (match) dropped.push(match[1]);
    return !match;
  });
  return { text: kept.join('\n'), dropped };
}

/** The application-version meta of a served page: { version, revision, dirty } or null. */
export function parseVersionStamp(html) {
  const tag = /<meta\b[^>]*\bname=["']application-version["'][^>]*>/i.exec(html)?.[0];
  const version = tag && /\bcontent=["']([^"']+)["']/i.exec(tag)?.[1];
  if (!version) return null;
  const revision = /(?:^|[+.])g([0-9a-f]{7,40})(?=$|\.)/.exec(version)?.[1] ?? null;
  return { version, revision, dirty: /(?:^|[+.])dirty(?=$|\.)/.test(version) };
}

/** A clean stamp whose revision is a prefix of the full commit. */
export function stampNames(stamp, commit) {
  return Boolean(stamp?.revision && !stamp.dirty && String(commit).toLowerCase().startsWith(stamp.revision));
}

/** { org, repo } of a GitHub remote URL (https or ssh), or null. */
export function githubSlug(url) {
  const match = /github\.com[:/]([\w.-]+)\/([\w.-]+?)(?:\.git)?\/?$/.exec(String(url ?? '').trim());
  return match ? { org: match[1], repo: match[2] } : null;
}

/**
 * The `-m key=value` deployment metadata the CLI deploy has always attached (branch link, title). The title is required:
 * the dashboard shows githubCommitMessage, and without a title it showed the commit's subject (the 279.1 deploy read as 280).
 */
export function deployMetadata({ commit, author, title, ref = RELEASE_DEFAULTS.ref, org = RELEASE_DEFAULTS.githubOrg,
  repo = RELEASE_DEFAULTS.githubRepo, repoId = RELEASE_DEFAULTS.githubRepoId, login = RELEASE_DEFAULTS.githubLogin }) {
  if (!title) throw new Error('a deployment needs its title (releaseTitle: "Release <release> (<sha7>)")');
  const name = title;
  return Object.entries({
    githubDeployment: '1', githubCommitRef: ref, githubCommitSha: commit, githubCommitMessage: name,
    githubCommitAuthorName: author, githubCommitAuthorLogin: login, githubOrg: org, githubRepo: repo, githubRepoId: repoId,
    githubCommitOrg: org, githubCommitRepo: repo, githubCommitRepoId: repoId, title: name, gateHead: commit,
  }).flatMap(([key, value]) => ['-m', `${key}=${value}`]);
}

// ---------------------------------------------------------------------------------------------
// The release number (Kevin 2026-12-01): package.json's version, the deploy title and the DEPLOYS guard

/** "Release 280.1 (69a9fdc)": the deployment's title on the Vercel dashboard. */
export function releaseTitle(release, commit) {
  if (!/^\d+(?:\.\d+)?$/.test(String(release))) throw new Error(`Not a release: ${release}`);
  if (!/^[0-9a-f]{7,40}$/.test(String(commit))) throw new Error(`Not a commit: ${commit}`);
  return `Release ${release} (${commit.slice(0, 7)})`;
}

/** A release id's numeric parts ("279.1" -> [279, 1]), or null for a row that names none ("278-live", "227m"). */
export function releaseParts(id) {
  return /^\d+(?:\.\d+)*$/.test(String(id).trim()) ? String(id).trim().split('.').map(Number) : null;
}

/** Orders two releases' parts, missing parts read as 0 (280 = 280.0 < 280.1). */
export function compareReleases(a, b) {
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const d = (a[i] ?? 0) - (b[i] ?? 0);
    if (d) return Math.sign(d);
  }
  return 0;
}

/** The newest release docs/DEPLOYS.md records (its table rows' first cell), or null: "279.1". */
export function lastDeployedRelease(deploysText) {
  let last = null;
  for (const line of String(deploysText ?? '').split('\n')) {
    const id = /^\|\s*([^|]+?)\s*\|/.exec(line)?.[1];
    const parts = id == null ? null : releaseParts(id);
    if (parts && (!last || compareReleases(parts, last.parts) > 0)) last = { id, parts };
  }
  return last?.id ?? null;
}

/**
 * The release `packageVersion` names, checked against the last deployed one: throws, naming the last release, unless
 * the version is past it. Returns { release, lastDeployed }.
 */
export function checkReleaseBumped(packageVersion, deploysTexts) {
  const release = releaseFromPackageVersion(packageVersion);
  const lasts = (Array.isArray(deploysTexts) ? deploysTexts : [deploysTexts]).map(lastDeployedRelease).filter(Boolean);
  const lastDeployed = lasts.sort((a, b) => compareReleases(releaseParts(b), releaseParts(a)))[0] ?? null;
  if (lastDeployed && compareReleases(releaseParts(release), releaseParts(lastDeployed)) <= 0) {
    throw new Error(`package.json's version ${packageVersion} is release ${release}, not past the last deployed release ${lastDeployed} `
      + `(docs/DEPLOYS.md): bump package.json's version first (a release N is "N.0.0", its hotfix N.1 is "N.1.0")`);
  }
  return { release, lastDeployed };
}

/**
 * The release at `commit` in `root`: package.json's version there, checked against the newest DEPLOYS row of that commit
 * and of this checkout (a row committed after the commit still counts). Read-only git; dry runs read it too.
 */
export function releaseAt(root, commit) {
  const show = (path) => { try { return gitText(root, 'show', `${commit}:${path}`); } catch { return ''; } };
  const packageText = show('package.json');
  if (!packageText) throw new Error(`${commit.slice(0, 12)} has no package.json`);
  const version = String(JSON.parse(packageText).version ?? '');
  const local = join(root, 'docs', 'DEPLOYS.md');
  const checked = checkReleaseBumped(version, [show('docs/DEPLOYS.md'), existsSync(local) ? readFileSync(local, 'utf8') : '']);
  return { ...checked, version, title: releaseTitle(checked.release, commit) };
}

/** The first cells of the DEPLOYS row an operator appends for this release. */
export function deploysRowStart({ release, commit, title }) {
  return `| ${release} | <date time zone> | ${commit.slice(0, 9)} | ${title}, `;
}

/**
 * The deployment a rollback promotes: the newest READY production deployment older than the one whose
 * commit the live stamp names (or than the newest, when no listed deployment names it), with a
 * different commit. Accepts `vercel list --format json` output (an array or { deployments }).
 */
export function previousProductionDeployment(listing, servedRevision) {
  const rows = (Array.isArray(listing) ? listing : listing?.deployments ?? [])
    .filter((row) => row && (row.url || row.uid))
    .filter((row) => !row.state && !row.readyState ? true : (row.state ?? row.readyState) === 'READY')
    .filter((row) => !row.target || row.target === 'production')
    .map((row) => ({ ...row, createdMs: Number(row.createdAt ?? row.created ?? 0), commit: String(row.meta?.githubCommitSha ?? '') }))
    .sort((a, b) => b.createdMs - a.createdMs);
  if (!rows.length) return null;
  const live = servedRevision ? rows.findIndex((row) => row.commit.startsWith(servedRevision)) : -1;
  const current = rows[live >= 0 ? live : 0];
  return rows.slice((live >= 0 ? live : 0) + 1).find((row) => !current.commit || row.commit !== current.commit) ?? null;
}

/** Hashed chunks a served index names. */
export function chunkPaths(html) {
  return [...new Set([...String(html).matchAll(/\/assets\/[A-Za-z0-9_.-]+\.(?:js|css)/g)].map((match) => match[0]))];
}

/** A cache policy that would keep a missing chunk's 404 at the edge. */
export function cacheControlIsLong(value) {
  return /immutable|max-age=[1-9]\d{3,}/.test(String(value ?? ''));
}

/** A hashed /assets name no build emits: the immutable family's pattern matches it, so only the hit phase keeps it default. */
export const MISSING_HASHED_CHUNK = '/assets/x-AAAAAAAA.js';

/**
 * The files verify --sweep HEADs for the runtime and manifest families: the first audio file and the first JSON manifest
 * under media/ that public/ holds at `commit` (every one ships; the hashed chunk comes from the served index).
 */
export function sweepSamples(root, commit) {
  const paths = gitText(root, 'ls-tree', '-r', '-z', '--name-only', commit, '--', 'public/audio', 'public/media')
    .split('\0').filter(Boolean).map((path) => path.slice('public'.length)).sort();
  const first = (dir, cacheControl) => paths.find((path) => path.startsWith(`/${dir}/`) && cacheControlFor(path) === cacheControl);
  const samples = { audio: first('audio', RUNTIME_CACHE_CONTROL), manifest: first('media', MANIFEST_CACHE_CONTROL) };
  if (!samples.audio || !samples.manifest) throw new Error(`public/ at ${commit.slice(0, 12)} has no ${samples.audio ? 'JSON manifest under media/' : 'audio file'} to sweep`);
  return samples;
}

/** The wrangler deploy arguments that name the commit on the Worker version. */
export function workerDeployArgs({ commit, subject }) {
  const tag = commit.slice(0, 12);
  return ['wrangler', 'deploy', '--tag', tag, '--message', `${tag} ${subject}`.slice(0, 100)];
}

// ---------------------------------------------------------------------------------------------
// The release asset cache (2026-10-02): old tabs keep the chunks they named

const ASSET_CACHE_INDEX = 'releases.json';
const ASSET_CACHE_VERSION = 1;

function readAssetCacheIndex(cacheDir) {
  const path = join(cacheDir, ASSET_CACHE_INDEX);
  if (!existsSync(path)) return { version: ASSET_CACHE_VERSION, releases: [] };
  const index = JSON.parse(readFileSync(path, 'utf8'));
  if (index?.version !== ASSET_CACHE_VERSION || !Array.isArray(index.releases)) {
    throw new Error(`${path} is not a version-${ASSET_CACHE_VERSION} release cache index; move it aside to start a fresh cache`);
  }
  return index;
}

/** A hashed path relative to assets/: no absolute part, no parent step, no empty segment. */
function safeAssetPath(path) {
  return typeof path === 'string' && path.length > 0 && !path.startsWith('/') && path.split('/').every((part) => part && part !== '.' && part !== '..');
}

/** The build's own hashed files, written beside the output (`.vercel/`, never uploaded) for `deploy`/`record`. */
export const RELEASE_MANIFEST = 'cot-release.json';

const cacheLockLog = (line) => { try { process.stderr.write(`[release] ${line}\n`); } catch { /* closed */ } };

/** Who holds the cache lock (its owner token), or null. */
function cacheLockOwner(lock) {
  try { return JSON.parse(readFileSync(join(lock, 'owner.json'), 'utf8')); } catch { return null; }
}

/**
 * Run `fn` holding the cache's lock directory; throws when another release step holds it. (2026-11-02 audit S5) The lock
 * is an owned lock directory (capture-lock.mjs claimOwnedLock: an owner token with the pid and its start time): a step
 * killed while it held the lock (SIGKILL, a crash) no longer blocks every later release step until someone removes it by
 * hand; its dead owner's lock is reaped, a live owner's never. A bare directory an older copy left is reaped once it is
 * ten minutes old and empty.
 */
function withAssetCacheLock(cacheDir, fn) {
  mkdirSync(join(cacheDir, 'assets'), { recursive: true });
  const lock = join(cacheDir, '.lock');
  let hold = claimOwnedLock(lock);
  if (!hold && reapDeadLock(lock, { log: cacheLockLog, lockStaleMs: 60_000, orphanStaleMs: 10 * 60_000 })) hold = claimOwnedLock(lock);
  if (!hold) {
    const owner = cacheLockOwner(lock);
    throw new Error(`another release build holds ${lock}${owner?.pid ? ` (pid ${owner.pid}, since ${owner.startedAt ?? '?'})`
      : ' (no owner token: an older copy\'s lock, reaped once ten minutes old and empty)'}`);
  }
  try { return fn(); } finally { releaseOwnedLock(hold, { log: cacheLockLog }); }
}

/** The first of a build's own files the output no longer holds at its recorded size, or null. */
function ownFilesProblem(staticDir, files) {
  if (!Array.isArray(files) || !files.length) return 'no own files listed';
  for (const file of files) {
    const source = join(staticDir, 'assets', String(file?.path));
    if (!safeAssetPath(file?.path) || !existsSync(source) || statSync(source).size !== file.bytes) {
      return `${source} is not the ${file?.bytes}-byte file the build emitted`;
    }
  }
  return null;
}

/**
 * Carry the hashed /assets files of the last `releases` recorded (deployed) releases into a fresh build
 * output. Newer releases are carried first; a file the build already has is never replaced, and copying
 * stops adding files once `maxBytes` would be exceeded (the oldest are dropped). The cache is only read:
 * the build's own files (`ownFiles`, listed before anything is carried) are recorded by
 * recordReleaseAssets when the build is deployed. Returns counts and bytes; throws when another release
 * step holds the cache.
 */
export function carryForwardReleaseAssets({ staticDir, cacheDir, commit, releases = ASSET_CARRY_DEFAULTS.releases,
  maxBytes = ASSET_CARRY_DEFAULTS.maxBytes }) {
  const assetsDir = join(staticDir, 'assets');
  if (!existsSync(assetsDir)) throw new Error(`no ${assetsDir}: the build emitted no hashed assets`);
  if (!/^[0-9a-f]{7,40}$/.test(String(commit))) throw new Error(`Not a commit: ${commit}`);
  return withAssetCacheLock(cacheDir, () => {
    const ownFiles = listHashedAssets(staticDir).map((path) => ({ path, bytes: statSync(join(assetsDir, path)).size }));
    const ownPaths = new Set(ownFiles.map(({ path }) => path));
    const index = readAssetCacheIndex(cacheDir);
    const earlier = index.releases.filter((release) => release.commit !== commit);
    const previous = (releases > 0 ? earlier.slice(-releases) : []).reverse();
    const carried = new Set();
    let carriedBytes = 0, overBudget = 0, missing = 0;
    for (const release of previous) {
      for (const file of release.files ?? []) {
        if (!safeAssetPath(file?.path) || ownPaths.has(file.path) || carried.has(file.path)) continue;
        const source = join(cacheDir, 'assets', file.path);
        if (!existsSync(source)) { missing++; continue; }
        const bytes = statSync(source).size;
        if (carriedBytes + bytes > maxBytes) { overBudget++; continue; }
        const target = join(assetsDir, file.path);
        mkdirSync(dirname(target), { recursive: true });
        copyFileSync(source, target, fsConstants.COPYFILE_EXCL | fsConstants.COPYFILE_FICLONE);
        carried.add(file.path);
        carriedBytes += bytes;
      }
    }
    return { own: ownFiles.length, ownFiles, carried: carried.size, carriedBytes, overBudget, missing,
      fromReleases: previous.map((release) => release.commit) };
  });
}

/**
 * Record a deployed release: copy its own hashed files (`files`, as carryForwardReleaseAssets listed them
 * before the carry) from the deployed output into the cache, append it as the newest release (a redeploy of
 * the same commit replaces its entry) and prune the cache to the newest `keep` releases. A listed file the
 * output no longer holds at its recorded size stops the record (the output is not the one that was built).
 */
export function recordReleaseAssets({ staticDir, cacheDir, commit, files, keep = ASSET_CARRY_DEFAULTS.releases + 1,
  now = () => new Date().toISOString() }) {
  const assetsDir = join(staticDir, 'assets');
  if (!/^[0-9a-f]{7,40}$/.test(String(commit))) throw new Error(`Not a commit: ${commit}`);
  if (!Array.isArray(files) || !files.length) throw new Error(`no own files to record for ${commit}`);
  return withAssetCacheLock(cacheDir, () => {
    const own = [];
    for (const file of files) {
      const source = join(assetsDir, String(file?.path));
      if (!safeAssetPath(file?.path) || !existsSync(source) || statSync(source).size !== file.bytes) {
        throw new Error(`${source} is not the ${file?.bytes}-byte file the build emitted; rebuild before recording`);
      }
      own.push({ path: file.path, bytes: file.bytes });
    }
    const index = readAssetCacheIndex(cacheDir);
    // content-addressed by name: an existing copy of the same size is kept
    for (const { path, bytes } of own) {
      const target = join(cacheDir, 'assets', path);
      if (existsSync(target) && statSync(target).size === bytes) continue;
      mkdirSync(dirname(target), { recursive: true });
      copyFileSync(join(assetsDir, path), target, fsConstants.COPYFILE_FICLONE);
    }
    const kept = [...index.releases.filter((release) => release.commit !== commit), { commit, builtAt: now(), files: own }]
      .slice(-Math.max(1, keep));
    const named = new Set(kept.flatMap((release) => (release.files ?? []).map((file) => file.path)));
    let pruned = 0;
    for (const path of listHashedAssets(cacheDir)) {
      if (named.has(path)) continue;
      rmSync(join(cacheDir, 'assets', path), { force: true });
      pruned++;
    }
    const indexPath = join(cacheDir, ASSET_CACHE_INDEX);
    writeFileSync(`${indexPath}.tmp`, `${JSON.stringify({ version: ASSET_CACHE_VERSION, releases: kept }, null, 1)}\n`);
    renameSync(`${indexPath}.tmp`, indexPath);
    return { recorded: own.length, pruned, releases: kept.map((release) => release.commit) };
  });
}

// ---------------------------------------------------------------------------------------------
// The Workers deployed with each release (2026-11-02 audit S5): `workers` deploys rooms and telemetry one by one, and a
// failure part-way left them on different commits with nothing recording which web build pairs with which Worker. Each
// deployed Worker's commit goes into the release cache's workers.json.

const WORKER_INDEX = 'workers.json';
const WORKER_INDEX_VERSION = 1;

/** The Workers recorded in the cache: { <name>: { commit, deployedAt } } ({} for a cache without any). */
export function readWorkerDeploys(cacheDir) {
  const path = join(cacheDir, WORKER_INDEX);
  if (!existsSync(path)) return {};
  const index = JSON.parse(readFileSync(path, 'utf8'));
  if (index?.version !== WORKER_INDEX_VERSION || typeof index.workers !== 'object' || !index.workers) {
    throw new Error(`${path} is not a version-${WORKER_INDEX_VERSION} Worker index; move it aside to start a fresh one`);
  }
  return index.workers;
}

/** Record that Worker `name` now runs `commit` (under the cache lock). Returns every recorded Worker. */
export function recordWorkerDeploy({ cacheDir, name, commit, now = () => new Date().toISOString() }) {
  if (!/^[a-z][\w-]*$/.test(String(name))) throw new Error(`Not a Worker: ${name}`);
  if (!/^[0-9a-f]{7,40}$/.test(String(commit))) throw new Error(`Not a commit: ${commit}`);
  return withAssetCacheLock(cacheDir, () => {
    const workers = { ...readWorkerDeploys(cacheDir), [name]: { commit, deployedAt: now() } };
    const path = join(cacheDir, WORKER_INDEX);
    writeFileSync(`${path}.tmp`, `${JSON.stringify({ version: WORKER_INDEX_VERSION, workers }, null, 1)}\n`);
    renameSync(`${path}.tmp`, path);
    return workers;
  });
}

/** Which web release (the newest recorded) pairs with which Worker commits, from the cache. */
export function releasePairing(cacheDir) {
  const releases = readAssetCacheIndex(cacheDir).releases;
  const workers = Object.fromEntries(Object.entries(readWorkerDeploys(cacheDir)).map(([name, entry]) => [name, entry.commit]));
  return { web: releases.at(-1)?.commit ?? null, workers };
}

/** One line naming the pairing, each commit at 12 characters. */
export function pairingLine({ web, workers }) {
  const short = (sha) => (sha ? sha.slice(0, 12) : 'unrecorded');
  const names = Object.keys(workers).sort();
  return `release pairing: web ${short(web)}; ${names.length ? names.map((name) => `${name} ${short(workers[name])}`).join(', ') : 'no Worker recorded'}`;
}

// ---------------------------------------------------------------------------------------------
// Execution

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
const npx = process.platform === 'win32' ? 'npx.cmd' : 'npx';
const vercelBin = () => process.env.COT_VERCEL_BIN || 'vercel';
const gitText = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();

/** A command as it would be typed: arguments with spaces or shell characters single-quoted. */
export function displayCommand(argv) {
  return argv.map((arg) => /^[\w@%+=:,./-]+$/.test(arg) ? arg : `'${String(arg).replace(/'/g, "'\\''")}'`).join(' ');
}

/** Prints each command; executes it unless dry-run. capture returns stdout and stderr (also echoed). */
export function createRunner({ dryRun, log = console.log }) {
  const prefix = dryRun ? '[dry-run] ' : '';
  return {
    dryRun,
    note: (text) => log(`${prefix}${text}`),
    run(argv, { cwd, env, capture = false } = {}) {
      log(`${prefix}$ ${displayCommand(argv)}${cwd ? `    (in ${cwd})` : ''}`);
      if (dryRun) return Promise.resolve({ status: 0, stdout: '', stderr: '' });
      return new Promise((resolveRun, rejectRun) => {
        const child = spawn(argv[0], argv.slice(1), { cwd, env: env ?? process.env, stdio: ['inherit', capture ? 'pipe' : 'inherit', capture ? 'pipe' : 'inherit'] });
        let stdout = '', stderr = '';
        if (capture) {
          child.stdout.on('data', (chunk) => { stdout += chunk; process.stdout.write(chunk); });
          child.stderr.on('data', (chunk) => { stderr += chunk; process.stderr.write(chunk); });
        }
        child.once('error', rejectRun);
        child.once('close', (status) => status === 0 ? resolveRun({ status, stdout, stderr })
          : rejectRun(new Error(`${argv.slice(0, 3).join(' ')} exited ${status}`)));
      });
    },
  };
}

function resolveCommit(root, revision) {
  try { return gitText(root, 'rev-parse', '--verify', `${revision}^{commit}`); }
  catch { throw new Error(`Unknown commit ${revision}; fetch it first`); }
}
const buildDir = (options, commit) => options.dir ?? join(tmpdir(), `cot-release-${commit.slice(0, 12)}`);

async function checkVercelCli(runner) {
  if (runner.dryRun) { runner.note(`check: ${vercelBin()} --version is major ${VERCEL_CLI_MAJOR}`); return; }
  const text = execFileSync(vercelBin(), ['--version'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  const major = Number(/(\d+)\.\d+\.\d+/.exec(text)?.[1]);
  if (major !== VERCEL_CLI_MAJOR) throw new Error(`Vercel CLI ${text.trim()} is not major ${VERCEL_CLI_MAJOR}; install vercel@${VERCEL_CLI_MAJOR} or update VERCEL_CLI_MAJOR in tools/release.mjs with a verified dry run`);
}

function deletePulledEnvFiles(dir, runner) {
  const vercelDir = join(dir, '.vercel');
  const files = [...(existsSync(vercelDir) ? readdirSync(vercelDir).filter((name) => /^\.env.*\.local$/.test(name)).map((name) => join(vercelDir, name)) : []),
    ...(existsSync(join(dir, '.env.local')) ? [join(dir, '.env.local')] : [])];
  if (runner.dryRun) { runner.note(`finally: delete ${join(vercelDir, '.env*.local')} (pulled environment, never kept)`); return; }
  for (const file of files) rmSync(file, { force: true });
  runner.note(`deleted ${files.length} pulled environment file(s)`);
}

/** The build's carry-forward step: deployed releases' hashed files into .vercel/output/static/assets (see the header),
 * then this build's own file list into .vercel/cot-release.json for `deploy`/`record`. */
function carryReleaseAssets(options, { commit, dir, runner }) {
  const staticDir = join(dir, '.vercel', 'output', 'static');
  const manifest = join(dir, '.vercel', RELEASE_MANIFEST);
  const cap = `${Math.round(options.carryMaxBytes / 1024 / 1024)} MB`;
  if (runner.dryRun) {
    runner.note(options.carryReleases === 0 ? 'carry-forward: off (--carry=0); old tabs lose every chunk this build does not emit'
      : `carry-forward: copy the hashed /assets files of the last ${options.carryReleases} deployed releases cached in ${options.assetCache} `
      + `that this build lacks into ${join(staticDir, 'assets')} (newest first, at most ${cap}); the cache is not written`);
    runner.note(`write this build's own hashed files to ${manifest} (recorded in the cache only when deployed)`);
    return;
  }
  const result = carryForwardReleaseAssets({ staticDir, cacheDir: options.assetCache, commit,
    releases: options.carryReleases, maxBytes: options.carryMaxBytes });
  writeFileSync(manifest, `${JSON.stringify({ version: ASSET_CACHE_VERSION, commit, builtAt: new Date().toISOString(), files: result.ownFiles }, null, 1)}\n`);
  if (options.carryReleases === 0) runner.note('carry-forward: off (--carry=0); old tabs lose every chunk this build does not emit');
  else runner.note(`carry-forward: ${result.carried} hashed files (${(result.carriedBytes / 1024 / 1024).toFixed(1)} MB) from `
    + `${result.fromReleases.length} earlier release(s) ${result.fromReleases.map((sha) => sha.slice(0, 9)).join(' ') || '(none cached yet)'}`
    + `${result.overBudget ? `; ${result.overBudget} left out by the ${cap} cap` : ''}${result.missing ? `; ${result.missing} missing from the cache` : ''}`);
  runner.note(`${result.own} own hashed files listed in ${manifest}; the cache records them when this build is deployed`);
}

/** The build's own file list for `commit` in `dir`, checked (it names the commit, and the output holds its files); throws. */
function releaseManifest(dir, commit) {
  const manifestPath = join(dir, '.vercel', RELEASE_MANIFEST);
  if (!existsSync(manifestPath)) throw new Error(`no ${manifestPath}: build ${commit.slice(0, 12)} with this tools/release.mjs before recording it`);
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
  if (manifest?.commit !== commit) throw new Error(`${manifestPath} lists ${manifest?.commit ?? 'no commit'}, not ${commit}`);
  const problem = ownFilesProblem(join(dir, '.vercel', 'output', 'static'), manifest.files);
  if (problem) throw new Error(`${manifestPath}: ${problem}; rebuild before deploying or recording`);
  return { manifestPath, manifest };
}

/** Record a deployed build's own files in the release cache (deploy and record). */
function recordRelease(options, { commit, dir, runner }) {
  const manifestPath = join(dir, '.vercel', RELEASE_MANIFEST);
  if (runner.dryRun) { runner.note(`record ${commit.slice(0, 12)}'s own hashed files (${manifestPath}) as the newest release in ${options.assetCache}`); return; }
  const { manifest } = releaseManifest(dir, commit);
  const result = recordReleaseAssets({ staticDir: join(dir, '.vercel', 'output', 'static'), cacheDir: options.assetCache, commit, files: manifest.files });
  runner.note(`recorded release ${commit.slice(0, 9)} (${result.recorded} own files); the cache holds ${result.releases.length} release(s) `
    + `${result.releases.map((sha) => sha.slice(0, 9)).join(' ')}; ${result.pruned} file(s) pruned`);
}

async function build(options, { root, runner }) {
  const commit = resolveCommit(root, options.sha);
  const dir = buildDir(options, commit);
  // the release is checked before any work: a version not past the last DEPLOYS row stops here, not at the deploy
  const plan = releaseAt(root, commit);
  runner.note(`release ${plan.release} (package.json ${plan.version}; last deployed ${plan.lastDeployed ?? 'none'})`);
  await checkVercelCli(runner);
  if (existsSync(dir)) {
    if (gitText(dir, 'rev-parse', 'HEAD') !== commit) throw new Error(`${dir} holds another commit; node tools/release.mjs clean <sha> first`);
    runner.note(`reusing the build worktree ${dir}`);
  } else await runner.run(['git', 'worktree', 'add', '--detach', dir, commit], { cwd: root });
  const project = join(dir, '.vercel', 'project.json');
  if (!existsSync(project)) {
    const linked = join(root, '.vercel', 'project.json');
    if (existsSync(linked)) {
      if (runner.dryRun) runner.note(`copy ${linked} -> ${project}`);
      else { mkdirSync(dirname(project), { recursive: true }); copyFileSync(linked, project); }
    } else if (!process.env.VERCEL_ORG_ID || !process.env.VERCEL_PROJECT_ID) {
      const hint = `no .vercel/project.json: run \`vercel link --scope ${options.scope} --project ${RELEASE_DEFAULTS.project}\` once in ${root}`;
      if (runner.dryRun) runner.note(`would stop: ${hint}`); else throw new Error(hint);
    }
  }
  try {
    await runner.run([npm, 'ci'], { cwd: dir, env: { ...process.env, PUPPETEER_SKIP_DOWNLOAD: '1' } });
    await runner.run([vercelBin(), 'pull', '--yes', '--environment=production', '--scope', options.scope], { cwd: dir });
    for (const file of [join(dir, '.vercel', '.env.production.local'), join(dir, '.env.local')]) {
      if (runner.dryRun) { runner.note(`drop redacted VITE_*="[SENSITIVE]" lines from ${file}`); continue; }
      if (!existsSync(file)) continue;
      const { text, dropped } = stripRedactedPublicEnv(readFileSync(file, 'utf8'));
      if (dropped.length) { writeFileSync(file, text); runner.note(`dropped redacted public settings: ${dropped.join(' ')}`); }
    }
    // A reused worktree must not keep an earlier run's output: the carry-forward records exactly the files this build emits.
    if (runner.dryRun) runner.note(`remove ${join(dir, '.vercel', 'output')} (a fresh output for this build)`);
    else rmSync(join(dir, '.vercel', 'output'), { recursive: true, force: true });
    await runner.run([vercelBin(), 'build', '--prod', '--yes', '--scope', options.scope], { cwd: dir });
    // the build's install step rewrites the lockfile; it never changes what ships
    await runner.run(['git', 'checkout', '--', 'package-lock.json'], { cwd: dir });
    if (!runner.dryRun) {
      const dirty = gitText(dir, 'status', '--porcelain', '--untracked-files=no');
      if (dirty) throw new Error(`the build left tracked changes in ${dir}:\n${dirty}`);
    }
    carryReleaseAssets(options, { commit, dir, runner });
    if (runner.dryRun || existsSync(join(dir, 'tools', 'vercel-output-immutable.mjs'))) {
      await runner.run(['node', 'tools/vercel-output-immutable.mjs'], { cwd: dir });
      await runner.run(['node', 'tools/vercel-output-immutable.mjs', '--check'], { cwd: dir });
    } else runner.note(`tools/vercel-output-immutable.mjs is not in ${commit.slice(0, 12)}: no cache routes`);
  } finally {
    deletePulledEnvFiles(dir, runner);
  }
  runner.note(`${runner.dryRun ? 'would build' : 'built'} ${commit.slice(0, 12)} in ${dir}; next: node tools/release.mjs deploy ${commit.slice(0, 12)}${options.dir ? ` --dir=${dir}` : ''}`);
}

async function deploy(options, { root, runner, fetchImpl }) {
  const commit = resolveCommit(root, options.sha);
  const dir = buildDir(options, commit);
  // the release and its title come from package.json at the commit; a version not past the last DEPLOYS row stops here
  const plan = releaseAt(root, commit);
  runner.note(`release ${plan.release} (package.json ${plan.version}; last deployed ${plan.lastDeployed ?? 'none'})`);
  runner.note(`title: ${plan.title}`);
  await checkVercelCli(runner);
  if (!runner.dryRun && !existsSync(join(dir, '.vercel', 'output'))) throw new Error(`no prebuilt output in ${dir}: node tools/release.mjs build ${options.sha}`);
  if (!runner.dryRun && gitText(dir, 'rev-parse', 'HEAD') !== commit) throw new Error(`${dir} holds another commit`);
  let slug = null;
  try { slug = githubSlug(gitText(root, 'remote', 'get-url', 'origin')); } catch { /* defaults */ }
  const metadata = deployMetadata({ commit, author: gitText(root, 'log', '-1', '--format=%an', commit), title: plan.title, ref: options.ref,
    org: slug?.org, repo: slug?.repo && slug.repo.toLowerCase() === RELEASE_DEFAULTS.githubRepo.toLowerCase() ? RELEASE_DEFAULTS.githubRepo : slug?.repo });
  // the build's own file list is checked before the irreversible step, so a wrong or missing one stops a release that is
  // not live yet (it was found only once the release was live)
  if (runner.dryRun) runner.note(`check ${join(dir, '.vercel', RELEASE_MANIFEST)} names ${commit.slice(0, 12)} and the output holds its files`);
  else releaseManifest(dir, commit);
  const sha12 = commit.slice(0, 12), dirFlag = options.dir ? ` --dir=${dir}` : '';
  const result = await runner.run([vercelBin(), 'deploy', '--prebuilt', '--prod', '--yes', '--archive=tgz', '--scope', options.scope, ...metadata], { cwd: dir, capture: true });
  const url = /https:\/\/[\w.-]+\.vercel\.app/.exec(`${result.stdout}\n${result.stderr}`)?.[0];
  runner.note(`deployment ${url ?? '(url printed above)'}`);
  // Live from here, whatever the alias says: record first, so the next build carries this release's chunks for the tabs
  // that open it, then verify. Each failure names the stage and the command that finishes the release.
  try {
    recordRelease(options, { commit, dir, runner });
  } catch (error) {
    throw new Error(`${sha12} is deployed but not recorded (${error.message}); the next build will not carry its chunks until `
      + `node tools/release.mjs record ${sha12} --no-verify${dirFlag}`);
  }
  if (!runner.dryRun) { try { runner.note(pairingLine(releasePairing(options.assetCache))); } catch (error) { runner.note(`release pairing unread: ${error.message}`); } }
  if (options.verify) {
    try {
      await verify({ ...options, attempts: Math.max(options.attempts, 12) }, { root, runner, fetchImpl });
    } catch (error) {
      throw new Error(`${sha12} is deployed and recorded, but verify failed (${error.message}); the build worktree ${dir} is kept: `
        + `node tools/release.mjs verify ${sha12}, then node tools/release.mjs clean ${sha12}${dirFlag}`);
    }
  }
  if (!options.keep) await runner.run(['git', 'worktree', 'remove', '--force', dir], { cwd: root });
  runner.note(`append the docs/DEPLOYS.md row: ${deploysRowStart({ ...plan, commit })}…`);
}

/** A release deployed straight with the Vercel CLI (e.g. --archive=tgz by hand): verify it is live, then record it. */
async function record(options, { root, runner, fetchImpl }) {
  const commit = resolveCommit(root, options.sha);
  const dir = buildDir(options, commit);
  if (!runner.dryRun && !existsSync(join(dir, '.vercel', 'output'))) throw new Error(`no prebuilt output in ${dir}: record reads the deployed build's own files there`);
  if (options.verify) await verify(options, { root, runner, fetchImpl });
  else runner.note('--no-verify: recording without checking the served stamp');
  recordRelease(options, { commit, dir, runner });
}

async function fetchText(fetchImpl, url) {
  const response = await fetchImpl(url, { redirect: 'follow', headers: { 'cache-control': 'no-cache' } });
  if (!response.ok) throw new Error(`${url} answered ${response.status}`);
  return response.text();
}

export async function verify(options, { root, runner, fetchImpl = fetch, sleep = (ms) => new Promise((done) => setTimeout(done, ms)), samples = null }) {
  const commit = /^[0-9a-f]{40}$/.test(options.sha) ? options.sha : resolveCommit(root, options.sha);
  const site = `${options.site}/`;
  if (runner.dryRun) {
    runner.note(`GET ${site} until its application-version stamp names ${commit.slice(0, 9)} (${options.attempts} x ${options.intervalMs / 1000} s)`);
    if (options.sweep) {
      runner.note('GET every /assets chunk the served index names (200 each); HEAD a missing chunk (must stay uncacheable)');
      runner.note(`HEAD one file per cache family: a hashed chunk the index names (${IMMUTABLE_CACHE_CONTROL}), the first audio file and the first media `
        + `manifest in public/ at ${commit.slice(0, 9)} (${RUNTIME_CACHE_CONTROL}; ${MANIFEST_CACHE_CONTROL}), ${MISSING_HASHED_CHUNK} (404, no long Cache-Control)`);
    }
    return true;
  }
  let stamp = null, html = '';
  for (let attempt = 1; attempt <= options.attempts; attempt++) {
    html = await fetchText(fetchImpl, site);
    stamp = parseVersionStamp(html);
    if (stampNames(stamp, commit)) break;
    if (attempt < options.attempts) await sleep(options.intervalMs);
  }
  if (!stampNames(stamp, commit)) throw new Error(`${site} serves ${stamp?.version ?? 'no version stamp'}, not ${commit.slice(0, 9)}`);
  runner.note(`${site} serves ${stamp.version}`);
  if (options.sweep) {
    const failures = [];
    for (const path of chunkPaths(html)) {
      const response = await fetchImpl(`${options.site}${path}`, { method: 'GET' });
      if (response.status !== 200) failures.push(`${path}:${response.status}`);
    }
    if (failures.length) throw new Error(`chunks the served index names do not answer 200: ${failures.join(' ')}`);
    const missing = await fetchImpl(`${options.site}/assets/main-DOESNOTEXIST1.js`, { method: 'HEAD' });
    const cacheControl = missing.headers.get('cache-control');
    if (cacheControlIsLong(cacheControl)) throw new Error(`a missing /assets path is cacheable (${cacheControl}); the edge would keep the 404`);
    runner.note(`chunk sweep: ${chunkPaths(html).length} chunks answer 200; a missing chunk is ${cacheControl ?? 'uncached'}`);
    // (hit-routes-283) the cache families live in Vercel's hit phase: an existing file of each answers its header, and a
    // name of the immutable family's shape that does not exist answers 404 with Vercel's default (it never reaches the phase)
    const chunk = chunkPaths(html).find((path) => cacheControlFor(path) === IMMUTABLE_CACHE_CONTROL);
    if (!chunk) throw new Error('the served index names no hashed /assets chunk to sweep');
    const { audio, manifest } = samples ?? sweepSamples(root, commit);
    const families = [[chunk, 200, IMMUTABLE_CACHE_CONTROL], [audio, 200, RUNTIME_CACHE_CONTROL], [manifest, 200, MANIFEST_CACHE_CONTROL],
      [MISSING_HASHED_CHUNK, 404, null]];
    const wrong = [];
    const answers = [];
    for (const [path, status, expected] of families) {
      const response = await fetchImpl(`${options.site}${path}`, { method: 'HEAD' });
      const answer = response.headers.get('cache-control');
      answers.push(`${path} ${response.status} ${answer ?? 'uncached'}`);
      if (response.status !== status || (expected ? answer !== expected : cacheControlIsLong(answer))) {
        wrong.push(`${path} answered ${response.status} ${answer ?? 'without Cache-Control'}, not ${status} ${expected ?? 'without a long Cache-Control'}`);
      }
    }
    if (wrong.length) throw new Error(`cache families: ${wrong.join('; ')}`);
    runner.note(`cache families: ${answers.join('; ')}`);
  }
  return true;
}

async function rollback(options, { root, runner, fetchImpl = fetch }) {
  let target = options.to;
  await checkVercelCli(runner);
  if (!target) {
    const list = [vercelBin(), 'list', RELEASE_DEFAULTS.project, '--environment', 'production', '--status', 'READY', '--format', 'json', '--limit', '20', '--scope', options.scope];
    if (runner.dryRun) {
      runner.note(`read the live stamp from ${options.site}/`);
      await runner.run(list, { cwd: root });
      runner.note('pick the newest READY production deployment older than the live one, with another commit');
      target = '<previous production deployment>';
    } else {
      const served = parseVersionStamp(await fetchText(fetchImpl, `${options.site}/`));
      const listing = JSON.parse((await runner.run(list, { cwd: root, capture: true })).stdout);
      const previous = previousProductionDeployment(listing, served?.revision);
      if (!previous) throw new Error('no earlier READY production deployment to promote; pass --to=<deployment>');
      target = previous.url ?? previous.uid;
      runner.note(`live ${served?.version ?? '(no stamp)'}; promoting ${target} (${previous.commit.slice(0, 12) || 'unknown commit'})`);
    }
  }
  await runner.run([vercelBin(), 'promote', target, '--yes', '--scope', options.scope], { cwd: root });
  runner.note('promote also re-enables production-domain auto-assignment; confirm with node tools/release.mjs verify <promoted sha>');
}

async function workers(options, { root, runner }) {
  const commit = resolveCommit(root, options.sha);
  const subject = gitText(root, 'log', '-1', '--format=%s', commit);
  const dir = join(tmpdir(), `cot-workers-${commit.slice(0, 12)}`);
  const available = readdirSync(join(root, 'cloudflare'), { withFileTypes: true }).filter((entry) => entry.isDirectory()).map((entry) => entry.name).sort();
  const names = options.only ? [options.only] : available;
  const sha12 = commit.slice(0, 12);
  for (const name of [options.only, options.recordOnly]) {
    if (name && !available.includes(name)) throw new Error(`no Worker cloudflare/${name}; expected ${available.join(' or ')}`);
  }
  if (options.recordOnly) {
    // a Worker a `workers` run deployed but could not record: on record now, with no worktree and no deploy
    if (runner.dryRun) runner.note(`record cloudflare/${options.recordOnly} at ${sha12} in ${join(options.assetCache, WORKER_INDEX)} (no deploy)`);
    else {
      recordWorkerDeploy({ cacheDir: options.assetCache, name: options.recordOnly, commit });
      try { runner.note(pairingLine(releasePairing(options.assetCache))); } catch (error) { runner.note(`release pairing unread: ${error.message}`); }
    }
    return;
  }
  if (existsSync(dir)) throw new Error(`${dir} exists; remove it (git worktree remove --force ${dir})`);
  await runner.run(['git', 'worktree', 'add', '--detach', dir, commit], { cwd: root });
  // live: the Workers wrangler deployed at this commit; unrecorded: those of them whose record then failed (round 2 U39: a
  // live Worker whose record threw, the cache lock busy, was listed as 'not deployed')
  const deployed = [], unrecorded = [];
  try {
    for (const name of names) {
      const workerDir = join(dir, 'cloudflare', name);
      await runner.run([npm, 'ci'], { cwd: workerDir });
      await runner.run([npm, 'run', 'typecheck'], { cwd: workerDir });
      await runner.run([npm, 'test'], { cwd: workerDir });
      await runner.run([npx, ...workerDeployArgs({ commit, subject })], { cwd: workerDir });
      // the Worker runs this commit from here, whatever the record below does
      deployed.push(name);
      // the pairing is on record the moment the Worker runs this commit
      if (runner.dryRun) runner.note(`record cloudflare/${name} at ${sha12} in ${join(options.assetCache, WORKER_INDEX)}`);
      else {
        try { recordWorkerDeploy({ cacheDir: options.assetCache, name, commit }); } catch (error) {
          unrecorded.push(name);
          throw new Error(`cloudflare/${name} is deployed at ${sha12} but not recorded (${error.message}); record it: `
            + `node tools/release.mjs workers ${sha12} --record-only=${name}`);
        }
      }
    }
  } catch (error) {
    const known = runner.dryRun ? {} : (() => { try { return readWorkerDeploys(options.assetCache); } catch { return {}; } })();
    const left = names.filter((name) => !deployed.includes(name))
      .map((name) => `${name} (still ${known[name]?.commit?.slice(0, 12) ?? 'unrecorded'})`);
    const live = deployed.map((name) => (unrecorded.includes(name) ? `${name} (deployed, not recorded)` : name));
    throw new Error(`${error.message}; Workers at ${sha12}: ${live.join(', ') || 'none'}; not deployed: ${left.join(', ') || 'none'}. The Workers `
      + `are on different commits until each is deployed: node tools/release.mjs workers ${sha12} --only=<name>`);
  } finally {
    await runner.run(['git', 'worktree', 'remove', '--force', dir], { cwd: root });
  }
  if (!runner.dryRun) { try { runner.note(pairingLine(releasePairing(options.assetCache))); } catch (error) { runner.note(`release pairing unread: ${error.message}`); } }
  runner.note(`Workers ${names.join(', ')} ${runner.dryRun ? 'would deploy' : 'deployed'} at ${commit.slice(0, 12)}; roll back with \`npx wrangler rollback\` in the Worker's directory (never across a Durable Object migration tag)`);
}

async function clean(options, { root, runner }) {
  const dir = buildDir(options, resolveCommit(root, options.sha));
  if (!runner.dryRun && !existsSync(dir)) { runner.note(`nothing to clean at ${dir}`); return; }
  await runner.run(['git', 'worktree', 'remove', '--force', dir], { cwd: root });
}

export async function runRelease(options, { root = REPO_ROOT, runner = createRunner({ dryRun: options.dryRun }), fetchImpl = fetch } = {}) {
  const commands = { build, deploy, record, verify, rollback, workers, clean };
  await commands[options.command](options, { root, runner, fetchImpl });
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  let options;
  try { options = parseReleaseArgs(process.argv.slice(2)); }
  catch (error) { console.error(error.message); process.exitCode = 2; }
  if (options) {
    try { await runRelease(options); }
    catch (error) { console.error(`[release] ${options.command} failed: ${error.message}`); process.exitCode = 1; }
  }
}
