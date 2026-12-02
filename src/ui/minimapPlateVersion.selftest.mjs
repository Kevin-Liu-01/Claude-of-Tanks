// minimapPlateVersion.selftest.mjs — each tactical-map plate's URL carries its own bytes' digest (arch-37, Main's ruling
// 2026-12-02: one shared revision left a single re-baked plate stale in browsers for up to a day).
// Pass rules, written before measuring (~/cot-lanes/arch-governance/r37/PASS-RULES.md):
// V1 every registry map's URL is /minimaps/<map>.webp?v=<first 12 hex of its row's sha256>; every map has a row; the
//    versions are distinct.
// V2 one plate's bytes changed moves exactly that map's URL; the same bytes placed again move none. Control: a shared
//    revision bumped (the old scheme) moves every URL, and the judge rejects it.
// V3 an explicit version and the base URL are honoured; a map with no row carries no version.
// First-party: Kevin B. Liu.
import assert from 'node:assert/strict';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { MAP_IDS } from '../world/maps/index.ts';
import { PLATES_DIR, placePlate, readPlates } from '../../tools/minimap-plates.mjs';
import { minimapAssetUrl, minimapPlateVersion } from './minimapAssetUrl.ts';

const root = resolve(import.meta.dirname, '../..');
const committed = readPlates(root);

// V1
for (const map of MAP_IDS) {
  assert.ok(Object.hasOwn(committed.plates, map), `V1: ${map} has a row in the plate index`);
  assert.equal(minimapAssetUrl(map), `/minimaps/${map}.webp?v=${committed.plates[map].sha256.slice(0, 12)}`,
    `V1: ${map}'s URL carries its own plate's digest`);
}
const versions = MAP_IDS.map((map) => minimapPlateVersion(map));
assert.equal(new Set(versions).size, MAP_IDS.length, 'V1: every plate has its own version');

// V2: a judge over two indexes' URLs, the planted change on a temp copy of the plates
/** The maps whose URL differs between two derivations. */
const moved = (before, after) => MAP_IDS.filter((map) => before(map) !== after(map));
const urlsOf = (index) => (map) => `/minimaps/${map}.webp?v=${minimapPlateVersion(map, index)}`;
const exactlyOne = (maps, want) => maps.length === 1 && maps[0] === want;
const temp = mkdtempSync(join(tmpdir(), 'cot-plate-version-'));
try {
  mkdirSync(join(temp, PLATES_DIR), { recursive: true });
  cpSync(join(root, PLATES_DIR), join(temp, PLATES_DIR), { recursive: true });
  const planted = MAP_IDS[Math.floor(MAP_IDS.length / 2)];
  const keys = Object.fromEntries(MAP_IDS.map((map) => [map, committed.plates[map].worldKey]));
  const same = structuredClone(committed);
  for (const map of MAP_IDS) placePlate(temp, same, map, readFileSync(join(root, PLATES_DIR, `${map}.webp`)), keys);
  assert.deepEqual(moved(urlsOf(committed), urlsOf(same)), [], 'V2: every plate placed again with its own bytes moves no URL');
  const changed = structuredClone(committed);
  const bytes = Buffer.from(readFileSync(join(root, PLATES_DIR, `${planted}.webp`)));
  bytes[bytes.length - 1] ^= 1;
  assert.equal(placePlate(temp, changed, planted, bytes, keys), true, 'V2 setup: the planted plate is written');
  const one = moved(urlsOf(committed), urlsOf(changed));
  assert.ok(exactlyOne(one, planted), `V2: one plate's changed byte moves exactly its URL (moved: ${one.join(', ')})`);
  const shared = (revision) => (map) => `/minimaps/${map}.webp?v=${revision}`;
  const all = moved(shared('north-up-v25-world281'), shared('north-up-v26'));
  assert.ok(!exactlyOne(all, planted) && all.length === MAP_IDS.length, 'V2 control: a shared revision bumped moves every URL; the judge rejects it');
} finally {
  rmSync(temp, { recursive: true, force: true });
}

// V3
const map = MAP_IDS[0], version = minimapPlateVersion(map);
assert.equal(minimapAssetUrl(map, '/game/'), `/game/minimaps/${map}.webp?v=${version}`, 'V3: the base URL is honoured');
assert.equal(minimapAssetUrl(map, '/game/', 'capture-fixture'), `/game/minimaps/${map}.webp?v=capture-fixture`, 'V3: an explicit version wins');
assert.equal(minimapAssetUrl('test/map name', ''), '/minimaps/test%2Fmap%20name.webp', 'V3: a map with no row carries no version');
assert.equal(minimapPlateVersion('constructor'), '', 'V3: an inherited key is no row');

console.log(`minimapPlateVersion.selftest: PASS (${MAP_IDS.length} plates each on its own digest; one changed byte moves exactly its URL, the same `
  + 'bytes move none, control: a shared revision moves all; overrides, base URL and an unindexed map hold)');
