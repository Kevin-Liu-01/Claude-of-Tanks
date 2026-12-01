import assert from 'node:assert/strict';
import { tmpdir } from 'node:os';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync, readFileSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  APP_VERSION_TOKEN,
  formatAppVersion,
  formatReleaseLabel,
  RELEASE_LABEL_TOKEN,
  replaceAppVersionTokens,
  resolveAppVersion,
} from './appVersion.ts';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const index = readFileSync(resolve(root, 'index.html'), 'utf8');
const packageVersion = JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf8')).version;

// (2026-12-01, Kevin) package.json's version is the release then a patch: "280.0.0" is v280, "280.1.0" its hotfix v280.1
assert.equal(formatAppVersion('280.1.0', 'ABCDEF1234567890'), 'v280.1+gabcdef123');
assert.equal(formatAppVersion('280.0.0', 'abcdef123', true), 'v280+gabcdef123.dirty');
assert.equal(formatAppVersion('280.0.0', '', false), 'v280');
assert.equal(formatReleaseLabel('280.1.0'), 'v280.1');
for (const bad of ['release-1', '280.1.1', '280.0.0-beta.1', '280.0.0+preview', '280', '']) {
  assert.throws(() => formatAppVersion(bad, 'abcdef123'), /is not a release/, `${bad || '(empty)'} is refused`);
}

assert.ok(index.includes(APP_VERSION_TOKEN), 'playable boot page owns the build-version token');
assert.ok(!/Three\.js technology demo/i.test(index), 'obsolete technology-demo footer is removed');
assert.ok(index.includes(RELEASE_LABEL_TOKEN), 'playable boot page owns the release-label token');
const rendered = replaceAppVersionTokens(index, 'v9.8+gabcdef123', 'v9.8');
assert.ok(!rendered.includes(APP_VERSION_TOKEN) && !rendered.includes(RELEASE_LABEL_TOKEN), 'HTML transform replaces every version token');
// (246) the boot card's foot carries the version alone, under the commander mark; (2026-12-01) the release, never the commit
assert.match(rendered, /<div class="cot-boot-foot num"[^>]*>v9\.8<\/div>/);
assert.match(rendered, /name="application-version" content="v9\.8\+gabcdef123"/);

const ciVersion = resolveAppVersion(root, { VERCEL_GIT_COMMIT_SHA: '123456789abcdef' });
assert.equal(ciVersion, formatAppVersion(packageVersion, '123456789'),
  'deployment revision overrides local Git state');
const localVersion = resolveAppVersion(root, {});
assert.ok(localVersion.startsWith(`${formatReleaseLabel(packageVersion)}+`),
  'local build version follows the release package.json names');
assert.match(localVersion, /(?:\+|\.)g[0-9a-f]{9}(?:\.dirty)?$/,
  'local build version follows the checked-out Git revision');

// a rewritten lockfile alone does not make a build dirty; any other tracked change does (2026-09-20)
{
  const dir = mkdtempSync(join(tmpdir(), 'cot-appversion-'));
  const git = (...args) => execFileSync('git', args, { cwd: dir, stdio: 'pipe', encoding: 'utf8' });
  git('init', '-q');
  git('config', 'user.email', 'receipt@example.invalid'); git('config', 'user.name', 'receipt');
  writeFileSync(join(dir, 'package.json'), JSON.stringify({ version: '1.2.0' }));
  writeFileSync(join(dir, 'package-lock.json'), '{"lockfileVersion":3}\n');
  writeFileSync(join(dir, 'index.js'), 'export const a = 1;\n');
  git('add', '-A'); git('commit', '-q', '-m', 'fixture');
  const clean = resolveAppVersion(dir, {});
  assert.ok(!clean.endsWith('.dirty'), `a committed tree is clean (${clean})`);
  writeFileSync(join(dir, 'package-lock.json'), '{"lockfileVersion":3,"rewritten":true}\n');
  assert.equal(resolveAppVersion(dir, {}), clean, 'a rewritten lockfile alone does not dirty the build stamp');
  writeFileSync(join(dir, 'index.js'), 'export const a = 2;\n');
  assert.equal(resolveAppVersion(dir, {}), `${clean}.dirty`, 'a source change still dirties the stamp');
  rmSync(dir, { recursive: true, force: true });
}

console.log('appVersion.selftest: the release from package.json, the boot label and the per-revision build identity passed');
