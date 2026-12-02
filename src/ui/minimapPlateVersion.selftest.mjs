// minimapPlateVersion.selftest.mjs — each tactical-map plate's URL carries its own bytes' digest (arch-37, Main's ruling
// 2026-12-02: one shared revision left a single re-baked plate stale in browsers for up to a day).
// Pass rules, written before measuring (~/cot-lanes/arch-governance/r37/PASS-RULES.md):
// V1 every registry map's URL is /minimaps/<map>.webp?v=<first 12 hex of its row's sha256>, the row is the plate's bytes,
//    and the versions are distinct. The game ships the versions alone (the bake's client file): every registry map's
//    12-hex digest and no other field.
// V2 one plate's bytes changed and its index written (the bake's own placePlate and writePlates, on a temp copy) moves
//    exactly that map's URL from the real URL module; the same bytes placed again move none, and with their world keys
//    moved they leave the client file's bytes as they were (Main 2026-12-02: the boot chunk re-hashes only for new bytes;
//    planted: the writer as it shipped before, whole rows in the client file, moves it). Planted: the URL module with
//    the shared revision restored (the pre-arch-37 line) fails V1, and its bump moves every URL, which the judge rejects.
// V3 an explicit version and the base URL are honoured; a map with no row carries no version.
// V4 no module under src/ writes a plate URL by hand (every one goes through minimapAssetUrl).
// V5 (arch-37's docs follow-up, F1) every plate URL the Field Manual prerenders (site/docs-*.html, the locales'
//    src/docs/topicPrerender.*.json) is minimapAssetUrl's for its map. Control: the pre-follow-up markup fails.
// First-party: Kevin B. Liu.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { cpSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { MAP_IDS } from '../world/maps/index.ts';
import { CLIENT_VERSIONS, PLATES_DIR, placePlate, readPlates, writePlates } from '../../tools/minimap-plates.mjs';
import { minimapAssetUrl, minimapPlateVersion } from './minimapAssetUrl.ts';

const root = resolve(import.meta.dirname, '../..');
const committed = readPlates(root);
const SOURCE = readFileSync(resolve(import.meta.dirname, 'minimapAssetUrl.ts'), 'utf8');
const IMPORT = "'./minimapPlateVersions.generated.json'";
assert.equal(SOURCE.split(IMPORT).length, 2, 'setup: the URL module imports the client versions once, by this path');
assert.equal(`src/ui/${IMPORT.slice(3, -1)}`, CLIENT_VERSIONS, 'setup: the URL module reads the file the bake writes');
const temp = mkdtempSync(join(tmpdir(), 'cot-plate-version-'));
let copies = 0;
/** The real URL module, reading the client versions at `versionsPath` (its source copied, with `edit` applied: the planted variants). */
const urlModule = async (versionsPath, edit = (text) => text) => {
  const file = join(temp, `minimapAssetUrl.${copies++}.ts`);
  // each copy reads the versions afresh (Node keeps a JSON module per URL, so the query names this read)
  writeFileSync(file, edit(SOURCE.replace(IMPORT, `'${pathToFileURL(versionsPath).href}?read=${copies}'`)));
  return import(pathToFileURL(file).href);
};
/** The maps whose URL differs between two URL modules. */
const moved = (before, after) => MAP_IDS.filter((map) => before.minimapAssetUrl(map) !== after.minimapAssetUrl(map));
const exactlyOne = (maps, want) => maps.length === 1 && maps[0] === want;
/** V1's judge over a URL module: the maps whose URL is not its row's digest. */
const offRow = (module) => MAP_IDS.filter((map) => module.minimapAssetUrl(map) !== `/minimaps/${map}.webp?v=${committed.plates[map].sha256.slice(0, 12)}`);
const SHARED = (revision) => (text) => text.replace('const assetVersion = version || minimapPlateVersion(mapId);', `const assetVersion = version || '${revision}';`);

try {
  // V1
  for (const map of MAP_IDS) {
    assert.ok(Object.hasOwn(committed.plates, map), `V1: ${map} has a row in the plate index`);
    const bytes = readFileSync(join(root, PLATES_DIR, `${map}.webp`));
    assert.equal(createHash('sha256').update(bytes).digest('hex'), committed.plates[map].sha256, `V1: ${map}'s row is its plate's bytes`);
  }
  assert.deepEqual(offRow({ minimapAssetUrl }), [], 'V1: every URL carries its own plate\'s digest');
  assert.equal(new Set(MAP_IDS.map((map) => minimapPlateVersion(map))).size, MAP_IDS.length, 'V1: every plate has its own version');
  const client = JSON.parse(readFileSync(join(root, CLIENT_VERSIONS), 'utf8'));
  assert.deepEqual(Object.keys(client).sort(), [...MAP_IDS].sort(), 'V1: the client file names every registry map and no other');
  assert.ok(Object.values(client).every((value) => /^[0-9a-f]{12}$/.test(value)), 'V1: the client file holds each plate\'s 12-hex digest alone');

  // V2, on a temp copy of the plates and their index
  const tree = join(temp, 'tree');
  cpSync(join(root, PLATES_DIR), join(tree, PLATES_DIR), { recursive: true });
  cpSync(join(root, CLIENT_VERSIONS), join(tree, CLIENT_VERSIONS));
  const versionsPath = join(tree, CLIENT_VERSIONS);
  const keys = Object.fromEntries(MAP_IDS.map((map) => [map, committed.plates[map].worldKey]));
  const before = await urlModule(versionsPath);
  assert.deepEqual(moved({ minimapAssetUrl }, before), [], 'V2 setup: the copied index gives the committed URLs');
  const index = readPlates(tree);
  for (const map of MAP_IDS) placePlate(tree, index, map, readFileSync(join(root, PLATES_DIR, `${map}.webp`)), keys);
  writePlates(tree, index, [...MAP_IDS]);
  assert.deepEqual(moved(before, await urlModule(versionsPath)), [], 'V2: every plate placed again with its own bytes moves no URL');
  const committedClient = readFileSync(join(root, CLIENT_VERSIONS));
  for (const map of MAP_IDS) placePlate(tree, index, map, readFileSync(join(root, PLATES_DIR, `${map}.webp`)), { [map]: `${keys[map]}-moved` });
  writePlates(tree, index, [...MAP_IDS]);
  assert.ok(readPlates(tree).plates[MAP_IDS[0]].worldKey.endsWith('-moved'), 'V2 setup: the rows carry the moved world keys');
  assert.ok(readFileSync(versionsPath).equals(committedClient), 'V2: world keys moved over the same bytes leave the client file as it was');
  // planted: the writer as it shipped before 3/n (the client carries whole rows, world keys too) moves the client file
  const TOOL = resolve(root, 'tools/minimap-plates.mjs'), toolSource = readFileSync(TOOL, 'utf8');
  const SHIP = '[map, clientVersion(row.sha256)]';
  assert.equal(toolSource.split(SHIP).length, 2, 'planted setup: the writer derives each client version once, by this line');
  const plantedTool = join(temp, 'minimap-plates.planted.mjs');
  writeFileSync(plantedTool, toolSource.replace(SHIP, '[map, row]')
    .replace("'./changed-only/fingerprint.mjs'", `'${pathToFileURL(resolve(root, 'tools/changed-only/fingerprint.mjs')).href}'`));
  const oldWriter = await import(pathToFileURL(plantedTool).href);
  const plantedIndex = readPlates(tree);
  for (const map of MAP_IDS) oldWriter.placePlate(tree, plantedIndex, map, readFileSync(join(root, PLATES_DIR, `${map}.webp`)), { [map]: `${keys[map]}-again` });
  oldWriter.writePlates(tree, plantedIndex, [...MAP_IDS]);
  assert.ok(!readFileSync(versionsPath).equals(committedClient), 'planted: a client file with whole rows moves when only the world keys do');
  writePlates(tree, plantedIndex, [...MAP_IDS]);
  assert.ok(readFileSync(versionsPath).equals(committedClient), 'V2: the shipped writer puts the digests-only file back');
  const planted = MAP_IDS[Math.floor(MAP_IDS.length / 2)];
  const bytes = Buffer.from(readFileSync(join(root, PLATES_DIR, `${planted}.webp`)));
  bytes[bytes.length - 1] ^= 1;
  assert.equal(placePlate(tree, index, planted, bytes, keys), true, 'V2 setup: the planted plate is written');
  writePlates(tree, index, [...MAP_IDS]);
  const one = moved(before, await urlModule(versionsPath));
  assert.ok(exactlyOne(one, planted), `V2: one plate's changed byte moves exactly its URL (moved: ${one.join(', ') || 'none'})`);

  // planted: the shared revision restored in the real module
  const shared = await urlModule(versionsPath, SHARED('north-up-v25-world281'));
  assert.equal(offRow(shared).length, MAP_IDS.length, 'planted: the shared revision fails V1 on every map');
  const bumped = moved(shared, await urlModule(versionsPath, SHARED('north-up-v26')));
  assert.ok(!exactlyOne(bumped, planted) && bumped.length === MAP_IDS.length, 'planted: a shared bump moves every URL; the judge rejects it');

  // V3
  const map = MAP_IDS[0], version = minimapPlateVersion(map);
  assert.equal(minimapAssetUrl(map, '/game/'), `/game/minimaps/${map}.webp?v=${version}`, 'V3: the base URL is honoured');
  assert.equal(minimapAssetUrl(map, '/game/', 'capture-fixture'), `/game/minimaps/${map}.webp?v=capture-fixture`, 'V3: an explicit version wins');
  assert.equal(minimapAssetUrl('test/map name', ''), '/minimaps/test%2Fmap%20name.webp', 'V3: a map with no row carries no version');
  assert.equal(minimapPlateVersion('constructor'), '', 'V3: an inherited key is no row');
} finally {
  rmSync(temp, { recursive: true, force: true });
}

// V4: plate URLs written by hand under src/ (a template or a literal naming /minimaps/<something>.webp)
const HAND_URL = /minimaps\/(?:\$\{[^}]+\}|[\w-]+)\.webp/;
const handWritten = (text) => text.split('\n').some((line) => HAND_URL.test(line) && !/^\s*(?:\/\/|\*)/.test(line));
assert.ok(handWritten("  hud.buildMinimapFromAsset(layout, '/minimaps/verdant.webp');") && handWritten('src="/minimaps/${mapId}.webp"'),
  'V4 control: a literal and a template plate URL read as hand-written');
assert.ok(!handWritten('  // the baked plate is /minimaps/<map id>.webp'), 'V4 control: a comment is not a URL');
const found = readdirSync(resolve(root, 'src'), { recursive: true })
  .filter((file) => /\.ts$/.test(file) && !file.endsWith('.d.ts'))
  .map((file) => `src/${file.split('\\').join('/')}`)
  .filter((file) => file !== 'src/ui/minimapAssetUrl.ts' && handWritten(readFileSync(resolve(root, file), 'utf8')));
assert.deepEqual(found, [], 'V4: plate URLs go through minimapAssetUrl');

// V5
const PRERENDERED = /\/minimaps\/([\w-]+)\.webp(?:\?v=[\w-]*)?/g;
/** The prerendered plate URLs in `text` that are not minimapAssetUrl's for their map. */
const offOwner = (text) => [...text.matchAll(PRERENDERED)].map(([url, map]) => [url, map]).filter(([url, map]) => url !== minimapAssetUrl(map)).map(([url]) => url);
assert.deepEqual(offOwner('<img src="/minimaps/mars.webp" width="440">'), ['/minimaps/mars.webp'], 'V5 control: an unversioned plate URL is off its owner');
assert.deepEqual(offOwner(`<img src="${minimapAssetUrl('mars')}">`), [], 'V5 control: the owner\'s URL reads current');
const pages = [
  ...readdirSync(resolve(root, 'site')).filter((file) => /^docs-.*\.html$/.test(file)).map((file) => `site/${file}`),
  ...readdirSync(resolve(root, 'src/docs')).filter((file) => /^topicPrerender\..+\.json$/.test(file)).map((file) => `src/docs/${file}`),
];
let prerendered = 0;
for (const file of pages) {
  const text = readFileSync(resolve(root, file), 'utf8');
  prerendered += [...text.matchAll(PRERENDERED)].length;
  assert.deepEqual(offOwner(text), [], `V5: ${file}'s plate URLs are minimapAssetUrl's (run node tools/docs-prerender.mjs --write)`);
}
assert.ok(prerendered > 0, 'V5 setup: the Field Manual prerenders plate URLs');

console.log(`minimapPlateVersion.selftest: PASS (${MAP_IDS.length} plates each on its own bytes' digest; one changed byte moves exactly its URL `
  + 'through the real module, the same bytes move none; planted: the shared revision fails and its bump moves all; overrides hold; '
  + `no hand-written plate URL under src/; the Field Manual's ${prerendered} prerendered plate URLs are the owner's)`);
