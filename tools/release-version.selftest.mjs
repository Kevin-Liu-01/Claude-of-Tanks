// release-version-280 (Kevin 2026-12-01): one source for the release number, package.json's version ("280.0.0" is 280,
// "280.1.0" its hotfix 280.1). The game shows "v280" / "v280.1"; the commit appears only in the debug overlay (the build
// identity in the application-version meta) and in the deploy title, "Release 280.1 (69a9fdc)". tools/release.mjs takes
// no hand title (279.1 deployed untitled and the dashboard showed the last commit's subject, read as 280 being live) and
// refuses a version that is not past the last docs/DEPLOYS.md row, naming that row.
//
// Planted: a fixture repository at the last deployed version (279.1.0 over a 279.1 row) makes the deploy and build dry
// runs refuse, naming 279.1. Control: the bumped version (280.0.0) passes and the dry run prints "Release 280 (<sha7>)".
// Everything here runs on fixtures in tmpdir and on this checkout's index.html and package.json; no Vercel, no network.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { formatAppVersion, formatReleaseLabel, readPackageVersion, releaseFromPackageVersion, replaceAppVersionTokens } from './appVersion.ts';
import { checkReleaseBumped, createRunner, deployMetadata, deploysRowStart, lastDeployedRelease, parseReleaseArgs, releaseTitle,
  runRelease } from './release.mjs';
import { pageBuildIdentity } from '../src/ui/perfHud.ts';
import { replayRefusal } from '../src/game/replay/replayBuild.ts';
import { REPO_ROOT } from './selftest-cache.mjs';

// 1. the release number: package.json's version, the label the player reads, the build identity the overlay reads
{
  assert.equal(releaseFromPackageVersion('280.0.0'), '280');
  assert.equal(releaseFromPackageVersion('280.1.0'), '280.1');
  assert.equal(formatReleaseLabel('280.0.0'), 'v280', 'a .0 release shows as v280');
  assert.equal(formatReleaseLabel('280.1.0'), 'v280.1');
  assert.equal(formatAppVersion('280.1.0', '69a9fdcb55aa'), 'v280.1+g69a9fdcb5', 'the build identity carries the commit as metadata');
  for (const bad of ['280.1.1', '280', '1.0.0-rc.1', '280.0.0+g69a9fdcb5']) assert.throws(() => releaseFromPackageVersion(bad), /is not a release/, bad);
  // this checkout's package.json is the one source and is in the release form
  const version = readPackageVersion(REPO_ROOT);
  const label = formatReleaseLabel(version);
  // the page: the boot card's foot shows the release alone, the meta (telemetry, release verify, the overlay) the identity
  const index = readFileSync(join(REPO_ROOT, 'index.html'), 'utf8');
  const rendered = replaceAppVersionTokens(index, formatAppVersion(version, '69a9fdcb55aa'), label);
  const foot = /<div class="cot-boot-foot num" data-datum="version">([^<]*)<\/div>/.exec(rendered)?.[1];
  assert.equal(foot, label, `the boot foot reads ${label}`);
  assert.doesNotMatch(foot, /g[0-9a-f]{7}|\+/, 'the player-facing version never names the commit');
  assert.match(rendered, new RegExp(`name="application-version" content="${label.replace(/\./g, '\\.')}\\+g69a9fdcb5"`));
  assert.ok(!/\bv\d+(?:\.\d+)+\b/.test(index.replace(/<script[\s\S]*?<\/script>/g, '').match(/<div class="cot-boot-foot[^>]*>[^<]*<\/div>/)?.[0] ?? ''),
    'the boot foot holds a token, not a hard-coded version');
  const vite = readFileSync(join(REPO_ROOT, 'vite.config.ts'), 'utf8');
  assert.match(vite, /formatReleaseLabel\(readPackageVersion\(/, 'vite stamps the label from package.json');
  // the debug overlay names the build identity, from the meta
  const doc = (content) => ({ querySelector: (selector) => (selector === 'meta[name="application-version"]' ? { getAttribute: () => content } : null) });
  assert.equal(pageBuildIdentity(doc('v280+g69a9fdcb5')), 'v280+g69a9fdcb5', 'the overlay shows the commit');
  assert.equal(pageBuildIdentity(doc('{{COT_APP_VERSION}}')), 'dev', 'an unstamped page reads dev');
  assert.equal(pageBuildIdentity({}), 'dev');
  // the replay viewer's refusal is player-facing: the release, not the build line's commit
  assert.deepEqual(replayRefusal('f00dfeedbeef', 'v280.1+g69a9fdcb5 t1 p0 a0', '0123456789ab'), { recordedOn: 'v280.1' });
}

// 2. the deploy title and the DEPLOYS guard, as pure functions
{
  const sha = '69a9fdcb55aa'.padEnd(40, '0');
  assert.equal(releaseTitle('280.1', sha), 'Release 280.1 (69a9fdc)');
  assert.equal(releaseTitle('280', sha), 'Release 280 (69a9fdc)');
  assert.throws(() => deployMetadata({ commit: sha, author: 'a' }), /needs its title/, 'no deployment without a title');
  assert.throws(() => parseReleaseArgs(['deploy', 'HEAD', '--title=280: game and cn entry budgets re-pinned']), /--title is gone/,
    'a hand title (279.1 had none) is refused');
  const rows = '| # | When | Commit | Notes |\n|---|---|---|---|\n| 272.0.1 | x | a | b |\n| 278 | x | a | b |\n| 278-live | x | a | b |\n'
    + '| 279 | x | a | b |\n| 279.1 | x | a | b |\n\n| service | x |\n| cot-rooms | x |\n';
  assert.equal(lastDeployedRelease(rows), '279.1', 'the newest release row (a -live redeploy and the service table are not releases)');
  assert.equal(lastDeployedRelease('| 214 | a |\n| 213 | b |\n'), '214', 'the newest, not the last line');
  assert.throws(() => checkReleaseBumped('279.1.0', rows), /not past the last deployed release 279\.1 /, 'planted: the last version');
  assert.throws(() => checkReleaseBumped('279.0.0', rows), /last deployed release 279\.1 /, 'an older version');
  assert.deepEqual(checkReleaseBumped('280.0.0', rows), { release: '280', lastDeployed: '279.1' }, 'control: bumped');
  assert.deepEqual(checkReleaseBumped('279.2.0', rows), { release: '279.2', lastDeployed: '279.1' }, 'a second hotfix');
  assert.throws(() => checkReleaseBumped('280.0.0', [rows, `${rows}| 280 | x | a | b |\n`]), /last deployed release 280 /,
    'a row in either source counts (the checkout\'s DEPLOYS can be newer than the commit\'s)');
  assert.equal(deploysRowStart({ release: '280', commit: sha, title: 'Release 280 (69a9fdc)' }), '| 280 | <date time zone> | 69a9fdcb5 | Release 280 (69a9fdc), ');
}

// 3. release.mjs build and deploy dry runs on a fixture repository: planted (279.1.0) refuses naming 279.1; control (280.0.0)
//    prints the title. In process, read-only git on the fixture, the Vercel binary a name that must not run.
{
  const fixture = mkdtempSync(join(tmpdir(), 'cot-release-version-'));
  const git = (...args) => execFileSync('git', args, { cwd: fixture, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  const priorBin = process.env.COT_VERCEL_BIN;
  process.env.COT_VERCEL_BIN = 'vercel-must-not-run';
  try {
    git('init', '-q');
    git('config', 'user.email', 'receipt@example.invalid'); git('config', 'user.name', 'receipt');
    mkdirSync(join(fixture, 'docs'));
    const commitAt = (version) => {
      writeFileSync(join(fixture, 'package.json'), `${JSON.stringify({ name: 'fixture', version })}\n`);
      writeFileSync(join(fixture, 'docs', 'DEPLOYS.md'), '| # | When | Commit | Notes |\n|---|---|---|---|\n| 279 | then | 337f7012b | Release 279 |\n'
        + '| 279.1 | then | 69a9fdcb5 | Release 279.1, site only |\n');
      git('add', 'package.json', 'docs/DEPLOYS.md'); git('commit', '-q', '-m', `280: game and cn entry budgets re-pinned (${version})`);
      return git('rev-parse', 'HEAD');
    };
    const dryRun = async (...args) => {
      const lines = [];
      try {
        await runRelease(parseReleaseArgs([...args, '--dry-run', '--site=http://127.0.0.1:9'], {}),
          { root: fixture, runner: createRunner({ dryRun: true, log: (line) => lines.push(line) }), fetchImpl: async () => assert.fail('a dry run fetches nothing') });
        return { ok: true, out: lines.join('\n') };
      } catch (error) { return { ok: false, out: lines.join('\n'), error: error.message }; }
    };

    const planted = commitAt('279.1.0');
    for (const command of ['deploy', 'build']) {
      const refused = await dryRun(command, planted);
      assert.equal(refused.ok, false, `planted: ${command} of the last deployed version is refused`);
      assert.match(refused.error, /package\.json's version 279\.1\.0 is release 279\.1, not past the last deployed release 279\.1 \(docs\/DEPLOYS\.md\)/);
      assert.doesNotMatch(refused.out, /vercel-must-not-run (?:deploy|build)/, `planted: the refusal comes before any ${command} step`);
    }

    const bumped = commitAt('280.0.0');
    const deploy = await dryRun('deploy', bumped);
    assert.ok(deploy.ok, `control: the bumped version deploys (${deploy.error})`);
    const title = `Release 280 (${bumped.slice(0, 7)})`;
    assert.match(deploy.out, new RegExp(`title: Release 280 \\(${bumped.slice(0, 7)}\\)`), 'the dry run prints the title');
    assert.ok(deploy.out.includes(`-m 'githubCommitMessage=${title}'`) && deploy.out.includes(`-m 'title=${title}'`),
      'the dashboard reads the release title, not the commit subject');
    assert.doesNotMatch(deploy.out, /entry budgets re-pinned/, 'the commit subject never titles the deployment');
    assert.match(deploy.out, /release 280 \(package\.json 280\.0\.0; last deployed 279\.1\)/);
    assert.ok(deploy.out.includes(`append the docs/DEPLOYS.md row: | 280 | <date time zone> | ${bumped.slice(0, 9)} | ${title}, `));
    assert.ok((await dryRun('build', bumped)).ok, 'control: the bumped version builds');

    // a row appended in the checkout after the commit (the release just went out) still counts
    writeFileSync(join(fixture, 'docs', 'DEPLOYS.md'), `${readFileSync(join(fixture, 'docs', 'DEPLOYS.md'), 'utf8')}| 280 | now | ${bumped.slice(0, 9)} | ${title} |\n`);
    const again = await dryRun('deploy', bumped);
    assert.equal(again.ok, false);
    assert.match(again.error, /release 280, not past the last deployed release 280 /, 'a second deploy of 280 is refused once its row exists');
  } finally {
    if (priorBin === undefined) delete process.env.COT_VERCEL_BIN; else process.env.COT_VERCEL_BIN = priorBin;
    rmSync(fixture, { recursive: true, force: true });
  }
}

console.log('release-version.selftest: package.json is the release (v280 shown, commit only in the overlay and the deploy title); '
  + 'release.mjs titles every deploy and refuses an unbumped version, naming the last DEPLOYS row');
