import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/** The build identity (`v280+g<sha9>[.dirty]`): the application-version meta, telemetry, the match build line. */
export const APP_VERSION_TOKEN = '{{COT_APP_VERSION}}';
/** The player-facing release label (`v280`, `v280.1`): the boot card's foot. Never carries the commit. */
export const RELEASE_LABEL_TOKEN = '{{COT_RELEASE_LABEL}}';

/**
 * The release number lives in one committed place, package.json's version (Kevin 2026-12-01): the release, then a patch,
 * as semver major.minor with the third field 0. 280 is "280.0.0", its first hotfix 280.1 is "280.1.0". The game shows
 * "v280" / "v280.1"; tools/release.mjs titles the deploy "Release 280.1 (<sha7>)" and refuses a version that is not past
 * the last docs/DEPLOYS.md row. The commit appears only in the build identity below (the debug overlay reads it from the
 * application-version meta) and in deploy titles.
 */
const RELEASE_SEMVER_RE = /^(\d+)\.(\d+)\.0$/;
const REVISION_ENV_KEYS = Object.freeze([
  'COT_BUILD_REVISION',
  'VERCEL_GIT_COMMIT_SHA',
  'GITHUB_SHA',
  'CF_PAGES_COMMIT_SHA',
  'COMMIT_REF',
]);

type BuildEnvironment = Readonly<Record<string, string | undefined>>;

function normalizedRevision(value: string | undefined): string {
  const match = String(value || '').trim().match(/^[0-9a-f]{7,40}$/i);
  return match ? match[0].toLowerCase().slice(0, 9) : '';
}

function gitOutput(root: string, args: readonly string[]): string {
  try {
    return execFileSync('git', args, {
      cwd: root,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
  } catch {
    return '';
  }
}

/** The release a package.json version names: "280.0.0" -> "280", "280.1.0" -> "280.1"; throws on any other form. */
export function releaseFromPackageVersion(packageVersion: string): string {
  const version = String(packageVersion || '').trim();
  const match = RELEASE_SEMVER_RE.exec(version);
  if (!match) {
    throw new Error(`[app-version] package.json version ${version || '(empty)'} is not a release: `
      + 'use "<release>.<patch>.0" (280 is "280.0.0", its hotfix 280.1 is "280.1.0")');
  }
  return match[2] === '0' ? String(Number(match[1])) : `${Number(match[1])}.${Number(match[2])}`;
}

/** The player-facing label: "v280", "v280.1". */
export function formatReleaseLabel(packageVersion: string): string {
  return `v${releaseFromPackageVersion(packageVersion)}`;
}

/** The build identity: the release label, then the commit and a dirty mark as build metadata ("v280+gabcdef123"). */
export function formatAppVersion(
  packageVersion: string,
  revision = '',
  dirty = false,
): string {
  const metadata: string[] = [];
  const shortRevision = normalizedRevision(revision);
  if (shortRevision) metadata.push(`g${shortRevision}`);
  if (dirty) metadata.push('dirty');
  return `${formatReleaseLabel(packageVersion)}${metadata.length ? `+${metadata.join('.')}` : ''}`;
}

/** package.json's version at `root`. */
export function readPackageVersion(root: string): string {
  return String((JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as { version?: string }).version || '');
}

export function resolveAppVersion(root: string, env: BuildEnvironment = process.env): string {
  const envRevision = REVISION_ENV_KEYS
    .map((key) => normalizedRevision(env[key]))
    .find(Boolean) || '';
  const revision = envRevision || normalizedRevision(gitOutput(root, ['rev-parse', 'HEAD']));
  // The lockfile is rewritten by the deploy clone's own install step before the bundle is stamped, so a
  // production build read ".dirty" on a tree whose sources were exact (deploys 42-45); the lockfile does not
  // change what ships and is left out of the dirtiness test (2026-09-20).
  const dirty = !envRevision && Boolean(gitOutput(root, [
    'status', '--porcelain', '--untracked-files=normal', '--', '.', ':(exclude)package-lock.json',
  ]));
  return formatAppVersion(readPackageVersion(root), revision, dirty);
}

/** Stamps the page: the build identity into {{COT_APP_VERSION}}, the release label into {{COT_RELEASE_LABEL}}. */
export function replaceAppVersionTokens(html: string, version: string, releaseLabel: string): string {
  return html.replaceAll(APP_VERSION_TOKEN, version).replaceAll(RELEASE_LABEL_TOKEN, releaseLabel);
}
