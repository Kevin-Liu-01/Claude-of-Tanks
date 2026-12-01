import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { MAP_IDS } from '../src/world/maps/catalog.ts';
import { MAP_HEROES, MAP_THUMBS } from '../src/ui/mapThumbs.ts';
import { requireNative4kPng, requireRequestedViews, requireNativeCapture, requireMinimapCapture } from './map-art-guards.mjs';

// Every battlefield has its art, named by its id: the rows src/ui/mapThumbs.ts keeps by hand, and the files
// npm run media:publish writes (hero, card, picker thumb).
assert.deepEqual(Object.keys(MAP_THUMBS), MAP_IDS, 'MAP_THUMBS has one row per MAP_IDS id, in order');
assert.deepEqual(Object.keys(MAP_HEROES), MAP_IDS, 'MAP_HEROES has one row per MAP_IDS id, in order');
for (const id of MAP_IDS) {
  assert.equal(MAP_THUMBS[id], `/maps/thumbs/${id}.webp`);
  assert.equal(MAP_HEROES[id], `/maps/${id}.webp`);
  for (const path of [`public/maps/${id}.webp`, `public/maps/cards/${id}.webp`, `public/maps/thumbs/${id}.webp`]) {
    assert.ok(existsSync(new URL(`../${path}`, import.meta.url)), `${id}: ${path} is published`);
  }
}
assert.throws(() => requireRequestedViews(['battlefield'], ['typo']), /requested screenshot/);
assert.throws(() => requireRequestedViews(['battlefield'], ['battlefield', 'battlefield']), /requested screenshot/);
assert.deepEqual(requireRequestedViews(['one', 'two'], ['two', 'one']), ['two', 'one']);
const native = { canvas: [3840, 2160], renderScale: '1.000', dynScale: '1.000' };
requireNativeCapture({ canvas: [1600, 900], renderScale: '0.8' }, 1280, 720, 2, 0.8);
requireNativeCapture(native, 3840, 2160, 1, 1);
assert.throws(() => requireNativeCapture({ ...native, renderScale: '0.8' }, 3840, 2160, 1, 1), /native 4K/);
assert.throws(() => requireNativeCapture(native, 3840, 2160, 1, null), /native 4K/);
assert.throws(() => requireNativeCapture({ ...native, canvas: [1920, 1080] }, 3840, 2160, 1, 1), /canvas/);
const result = { mapId: 'polders', capture: { source: 'scene', width: 440, height: 440 }, dataUrl: 'data:image/webp;base64,' + 'A'.repeat(100) };
requireMinimapCapture(result, 'polders');
assert.throws(() => requireMinimapCapture({ ...result, capture: { ...result.capture, source: 'procedural' } }, 'polders'), /verified textured/);
assert.throws(() => requireMinimapCapture(result, 'mangrove'), /verified textured/);

const fixture = mkdtempSync(join(tmpdir(), 'cot-map-art-guards-'));
try {
  const pngHeader = (width, height) => {
    const bytes = Buffer.alloc(24);
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]).copy(bytes);
    bytes.writeUInt32BE(13, 8); bytes.write('IHDR', 12);
    bytes.writeUInt32BE(width, 16); bytes.writeUInt32BE(height, 20);
    return bytes;
  };
  const master = join(fixture, 'battlefield_reservoir.png');
  writeFileSync(master, pngHeader(3840, 2160));
  requireNative4kPng(master);
  writeFileSync(master, pngHeader(1440, 900));
  assert.throws(() => requireNative4kPng(master), /no upscaling/);
  writeFileSync(master, Buffer.from('not a PNG'));
  assert.throws(() => requireNative4kPng(master), /invalid PNG/);
} finally { rmSync(fixture, { recursive: true, force: true }); }
console.log('map-art-guards.selftest: every battlefield\'s art rows and files, native 4K masters, pinned 4K captures and strict minimaps passed');
