// tool-only-public-files.selftest.mjs — the build drops files only repository tools read (FE-P15), and nothing
// that runs in production requests them.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { toolOnlyPublicDirs, toolOnlyPublicFiles } from './tool-only-public-files.mjs';
import { iconUrl } from '../src/ui/icons.ts';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

// 1. The matcher on a fixture build output.
const dist = mkdtempSync(join(tmpdir(), 'cot-tool-only-'));
try {
  for (const file of ['icons/tank-assets/index.json', 'icons/tank-assets/tanks/m1a1.json', 'icons/m1a1_markings.png', 'icons/m1a1_angle.webp',
    'icons/m1a1_armor_side.webp', 'icons/m1a1_technical.json', 'icons/m1a1_side_silhouette.png', 'icons/thumbs/m1a1.webp', 'media/tank-assets.json',
    'textures/terrain/forrest_ground_01_diff_1k.jpg', 'textures/terrain/withered_grass_ao_1k.jpg', 'textures/terrain/1k/forrest_ground_01_Color.webp',
    'textures/terrain/512/forrest_ground_01_ORM.webp', 'textures/buildings/Planks023A_1K-JPG_Color.jpg',
    'textures/buildings/Plaster007_1K-JPG_NormalGL-smooth.jpg', 'textures/buildings/1k/Planks023A_ORM.webp',
    'textures/buildings/512/Plaster007_Color.webp']) {
    mkdirSync(dirname(join(dist, file)), { recursive: true });
    writeFileSync(join(dist, file), 'x'.repeat(file.length));
  }
  assert.deepEqual(toolOnlyPublicFiles(dist), [
    { path: 'icons/m1a1_markings.png', bytes: 'icons/m1a1_markings.png'.length },
    { path: 'icons/tank-assets/index.json', bytes: 'icons/tank-assets/index.json'.length },
    { path: 'icons/tank-assets/tanks/m1a1.json', bytes: 'icons/tank-assets/tanks/m1a1.json'.length },
    { path: 'textures/buildings/Planks023A_1K-JPG_Color.jpg', bytes: 'textures/buildings/Planks023A_1K-JPG_Color.jpg'.length },
    { path: 'textures/buildings/Plaster007_1K-JPG_NormalGL-smooth.jpg', bytes: 'textures/buildings/Plaster007_1K-JPG_NormalGL-smooth.jpg'.length },
    { path: 'textures/terrain/forrest_ground_01_diff_1k.jpg', bytes: 'textures/terrain/forrest_ground_01_diff_1k.jpg'.length },
    { path: 'textures/terrain/withered_grass_ao_1k.jpg', bytes: 'textures/terrain/withered_grass_ao_1k.jpg'.length },
  ], 'only the manifest (every file under icons/tank-assets/), the marking sheets and the terrain and building sets\' JPG sources '
    + 'are tool-only; every runtime icon and the tiers\' WebPs ship');
  assert.deepEqual(toolOnlyPublicDirs(dist), ['icons/tank-assets'], 'the manifest directory goes whole, no empty folder ships');
  assert.deepEqual(toolOnlyPublicFiles(join(dist, 'missing')), [], 'a build without icons/ has nothing to drop');
  assert.deepEqual(toolOnlyPublicDirs(join(dist, 'missing')), [], 'nor a directory to remove');
} finally {
  rmSync(dist, { recursive: true, force: true });
}

// 2. Nothing in production requests them: no runtime source names them, the runtime icon URL builder cannot
//    produce a marking sheet, and the asset-file naming helpers stay tool-side.
const runtimeFiles = execFileSync('git', ['ls-files', 'src', 'site', 'api', 'cloudflare/rooms/src', 'cloudflare/telemetry/src',
  'middleware.ts', 'index.html', '404.html', 'vercel.json', 'public/site.webmanifest'], { cwd: ROOT, encoding: 'utf8' })
  .trim().split('\n')
  .filter((file) => /\.(?:ts|js|mjs|html|json|webmanifest|css)$/.test(file))
  .filter((file) => !/\.(?:selftest|test-support|browser\.selftest)\.mjs$|\.test\.ts$/.test(file))
  // (texture-diet-277) the texture-tier generators' ledgers pin their JPG sources by name: tools/terrain-texture-tiers.mjs
  // and its selftest read them, no runtime module imports them (checked below)
  .filter((file) => !/TextureTiers\.ledger\.json$/.test(file));
const tierLedgerImporters = runtimeFiles.filter((file) => /TextureTiers\.ledger\.json/.test(readFileSync(resolve(ROOT, file), 'utf8')));
assert.deepEqual(tierLedgerImporters, [], 'no runtime module reads a texture-tier ledger, so the census may skip them');
assert.ok(runtimeFiles.length > 500, `runtime source census found only ${runtimeFiles.length} files`);
const naming = [];
for (const file of runtimeFiles) {
  const text = readFileSync(resolve(ROOT, file), 'utf8');
  if (/tank-assets(?:\.json)?\b|_markings\.png|markings\.png/.test(text)
    || /(?:Ground093C|Snow010A|PavingStones046)_1K-JPG_\w+\.jpg|(?:withered_grass|forrest_ground_01|forest_ground_04|rock_face_03|cliff_side)_\w+_1k\.jpg/.test(text)
    || /(?:Plaster007|Planks023A)_1K-JPG_[\w-]+\.jpg/.test(text)) naming.push(file);
}
assert.deepEqual(naming, [], 'runtime code must not name tool-only public files');
assert.match(iconUrl('m1a1', 'markings'), /_markings\.webp$/, 'iconUrl never builds a .png marking sheet URL');
const importers = runtimeFiles.filter((file) => file !== 'src/vehicles/tankAssets.ts' && file.endsWith('.ts')
  && /\b(?:tankAssetFile|requiredTankAssetFiles|TANK_ASSET_VIEWS)\b/.test(readFileSync(resolve(ROOT, file), 'utf8')));
assert.deepEqual(importers, [], 'asset-file naming (which includes the marking sheets) is a tool concern');

// 3. The sources stay where the tools write them; the build step deletes the copies.
assert.ok(existsSync(resolve(ROOT, 'public/icons/tank-assets/index.json')), 'tools read public/icons/tank-assets/');
const strip = readFileSync(resolve(ROOT, 'tools/strip-nc-assets.mjs'), 'utf8');
assert.match(strip, /toolOnlyPublicFiles\(DIST\)/, 'npm run build drops the tool-only files from dist/');
assert.match(strip, /toolOnlyPublicDirs\(DIST\)/, 'and the tool-only directories');
// 2026-10-06: main's provenance receipt (cd0caad68) appends `node tools/asset-provenance.mjs --write=dist/…` after the
// strip, so the provenance it writes describes the stripped dist; the strip only has to run inside the build.
assert.match(readFileSync(resolve(ROOT, 'package.json'), 'utf8'), /"build": "[^"]*node tools\/strip-nc-assets\.mjs(?: && [^"]*)?"/);

console.log(`tool-only-public-files.selftest: ${runtimeFiles.length} runtime files name no tool-only file; the build drops them`);
