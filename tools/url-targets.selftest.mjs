// (T-tools-3, arch-20) Every `new URL('<relative literal>', import.meta.url)` in the tree's code names something in the
// tree (tools/url-targets.mjs). tools/mp-soak.mjs spawned `server/match/main.ts` for two months after the multiplayer
// cutover deleted it: the full soak could not start and nothing said so. The census reads the code (not comments), strips
// `?query`/`#hash`, judges targets against the tracked tree, and leaves receipts out (their fixtures name missing files
// on purpose). A site that may stay missing is pinned below with its reason; the pin only shrinks.
// First-party tooling: Kevin B. Liu.
import assert from 'node:assert/strict';
import { census, censusFiles, siteKey, targetOf, urlSites } from './url-targets.mjs';

/** Sites allowed to name what the tree does not hold, each with why. Lower PIN_CEILING with every removal; never raise it. */
const PIN = {
  'tools/aimflow-probe.mjs ../shots/gunnery-r1/': 'the probe\'s output directory: it makes it (mkdirSync) before writing; shots/ is gitignored',
};
const PIN_CEILING = 1;

// ---- the reader: code, not comments or strings
const fixture = [
  "// new URL('./comment.ts', import.meta.url)",
  "/* new URL('./block.ts', import.meta.url) */",
  "const text = \"new URL('./string.ts', import.meta.url)\";",
  "const a = new URL('./a.ts', import.meta.url);",
  'const b = new URL(`../b/w.ts?worker`, import.meta.url);',
  "const c = new URL('./c.ts', base);",
  "const d = new URL(name, import.meta.url);",
  "const e = new URL('https://example.com/x', import.meta.url);",
  "const f = new URL('..', import.meta.url);",
  "const g = new URL('./g.json#frag', import.meta.url);",
].join('\n');
assert.deepEqual(urlSites(fixture, 'tools/x.mjs').map((site) => site.spec), ['./a.ts', '../b/w.ts?worker', 'https://example.com/x', '..', './g.json#frag'],
  'only literal new URL(…, import.meta.url) sites in code; comments, strings, other bases and computed specifiers are not sites');
assert.deepEqual(urlSites(fixture, 'tools/x.mjs').map((site) => site.line), [4, 5, 8, 9, 10], 'each site keeps its line');
assert.deepEqual(urlSites('const x = 1;', 'a.ts'), [], 'a file without import.meta.url is skipped');

// ---- resolving: query and hash stripped, absolute URLs and paths left alone
const root = '/r';
assert.equal(targetOf('tools/x.mjs', '../b/w.ts?worker', root), '/r/b/w.ts', '?query stripped');
assert.equal(targetOf('tools/x.mjs', './g.json#frag', root), '/r/tools/g.json', '#hash stripped');
assert.equal(targetOf('tools/x.mjs', '..', root), '/r', '.. is the parent directory');
assert.equal(targetOf('tools/x.mjs', 'w.ts', root), '/r/tools/w.ts', 'a bare literal resolves as ./ does');
assert.equal(targetOf('tools/x.mjs', '?v=2', root), '/r/tools/x.mjs', 'a bare query is the file itself');
assert.equal(targetOf('tools/x.mjs', 'https://example.com/x', root), null, 'an absolute URL is not the census\'s');
assert.equal(targetOf('tools/x.mjs', '/abs/x.ts', root), null, 'an absolute path is not the census\'s');

// ---- a fixture tree: present, missing, directory, out of the tree
const tree = { 'tools/x.mjs': fixture, 'tools/a.ts': '', 'b/w.ts': '' };
const inTree = (path) => path === '' || path === 'tools' || path === 'b' || Object.hasOwn(tree, path);
const fixtureSites = census({ root, files: ['tools/x.mjs'], read: (file) => tree[file], inTree });
assert.deepEqual(fixtureSites.map(({ spec, target, exists }) => [spec, target, exists]),
  [['./a.ts', 'tools/a.ts', true], ['../b/w.ts?worker', 'b/w.ts', true], ['..', '', true], ['./g.json#frag', 'tools/g.json', false]],
  'present files and directories pass; a missing target is reported');

// ---- the tree
const files = censusFiles();
assert.ok(files.length > 1000 && files.some((file) => file === 'tools/mp-soak.mjs'), `the census reads the tree's code (${files.length} files)`);
assert.ok(!files.some((file) => /\.selftest\.|\.test-support\.|TestOracle|\.gencheck\./.test(file)), 'receipts are left out');
const sites = census({ files });
assert.ok(sites.length > 100, `the tree has new URL sites (${sites.length})`);
const missing = sites.filter((site) => !site.exists);
const unpinned = missing.filter((site) => !Object.hasOwn(PIN, siteKey(site)));
assert.deepEqual(unpinned.map((site) => `${site.file}:${site.line} ${site.spec}`), [],
  'every new URL(…, import.meta.url) in code names something in the tree (or is pinned with its reason)');
const stale = Object.keys(PIN).filter((key) => !missing.some((site) => siteKey(site) === key));
assert.deepEqual(stale, [], 'a pinned site that is gone or now resolves leaves the pin (and PIN_CEILING drops)');
assert.ok(Object.keys(PIN).length <= PIN_CEILING, `the pin only shrinks: ${Object.keys(PIN).length} > ${PIN_CEILING}`);
for (const [key, reason] of Object.entries(PIN)) assert.ok(reason.length > 20, `${key}: a pinned site says why`);

// ---- the control: the site mp-soak carried from 09-29 to arch-20, planted back, fails naming it
const planted = census({ files: ['tools/mp-soak.mjs'],
  read: () => "const script = fileURLToPath(new URL('../server/match/main.ts', import.meta.url));\n" });
assert.deepEqual(planted.filter((site) => !site.exists && !Object.hasOwn(PIN, siteKey(site))).map((site) => site.target), ['server/match/main.ts'],
  'control: the deleted match service planted back in mp-soak is reported');

console.log(`url-targets.selftest: PASS (${sites.length} sites in ${files.length} files; ${missing.length} missing, all pinned; control caught)`);
