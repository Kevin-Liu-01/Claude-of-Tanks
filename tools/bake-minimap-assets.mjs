// Bake the exact supersampled in-game tactical-map backgrounds once so the
// production client never traverses/renders/reads back the battlefield merely
// to draw its HUD minimap.
//
// Usage:
//   node tools/bake-minimap-assets.mjs
//   node tools/bake-minimap-assets.mjs --maps verdant,desert --out /tmp/minimaps
//   node tools/bake-minimap-assets.mjs --maps coastal --reference /tmp/minimap-world
//   node tools/bake-minimap-assets.mjs --check   (arch-36) no browser: every plate current with its map's world
//   node tools/bake-minimap-assets.mjs --stale   (arch-36) bake only the stale plates (the regen chain's minimaps dependent)
//
// (arch-36) public/minimaps/plates.json records each plate's bytes and the world key it was baked on (tools/minimap-plates.mjs:
// the collision step's in-key for its map). A bake into public/minimaps writes a plate only when its bytes changed and
// stamps its row; --check lists the plates whose world moved since. Two bakes of one tree agree byte for byte (G1).
// (arch-37) Each plate's URL carries its own bytes' digest (src/ui/minimapAssetUrl.ts), so a re-baked plate reaches browsers
// at once and the others keep their cache; there is no shared revision to bump. The game reads the digests alone
// (src/ui/minimapPlateVersions.generated.json, written with the index), so its chunk moves only when a plate's bytes do.
//
// --reference DIR (2026-10-15, the Kestrel water plan's phase 2): beside each plate, the same capture with the water,
// bog and ice paint left off (DIR/<map>-world.webp) — the world from straight above, to hold the plate's water against.

import { launchGuardedBrowser } from './browser-launch.mjs';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { createServer } from 'vite';
import puppeteer from 'puppeteer';
import { filterPublishedImage } from './media-r5/master-filter.mjs';
import { MAP_IDS } from '../src/world/maps/index.ts';
import { requireMinimapCapture } from './map-art-guards.mjs';
import { openCaptureHold } from './capture-hold.mjs';
let hold; // the capture hold (tools/capture-hold.mjs openCaptureHold: refresh, cap, signals, release at exit)
import { waitForBootLoaded } from './game-readiness.mjs';
import { mapProbeServerOptions } from './map-probe-runtime.mjs';
import { PLATES_DIR, placePlate, readPlates, stalePlates, writePlates } from './minimap-plates.mjs';

const argv = process.argv.slice(2);
function option(name, fallback) {
  const inline = argv.find((arg) => arg.startsWith(`--${name}=`));
  if (inline) return inline.slice(name.length + 3);
  const index = argv.indexOf(`--${name}`);
  return index >= 0 ? argv[index + 1] : fallback;
}

const root = process.cwd();
if (argv.includes('--check')) {
  const stale = stalePlates(root, [...MAP_IDS]);
  if (stale.length) {
    console.error(`[minimap-assets] stale (node tools/bake-minimap-assets.mjs --stale, in a render hold):\n  ${stale.map(({ map, why }) => `${map}: ${why}`).join('\n  ')}`);
    process.exit(1);
  }
  console.log(`[minimap-assets] ${MAP_IDS.length} plates current with their maps' worlds and their recorded bytes`);
  process.exit(0);
}
const requested = option('maps', 'all');
// --stale bakes no map the collision step has not recorded: its row could take no world key, so it would stay stale after
// a whole render (the check names it; run the world steps first)
const maps = argv.includes('--stale')
  ? [...new Set(stalePlates(root, [...MAP_IDS]).filter(({ why }) => !why.startsWith('no recorded world key')).map(({ map }) => map))]
    .filter((id) => MAP_IDS.includes(id))
  : requested === 'all'
    ? [...MAP_IDS]
    : requested.split(',').map((id) => id.trim()).filter(Boolean);
for (const id of maps) {
  if (!MAP_IDS.includes(id)) throw new Error(`Unknown battlefield '${id}'`);
}
const outDir = resolve(option('out', PLATES_DIR));
// a bake into the published folder keeps the plate index; one elsewhere (a scratch comparison) writes plates alone
const index = outDir === resolve(root, PLATES_DIR) ? readPlates(root) : null;
if (!maps.length) {
  if (index) writePlates(root, index, [...MAP_IDS]);
  console.log('[minimap-assets] nothing to bake (--check names any plate still stale)');
  process.exit(0);
}
await mkdir(outDir, { recursive: true });
const referenceOption = option('reference', '');
const referenceDir = referenceOption ? resolve(referenceOption) : null;
if (referenceDir) await mkdir(referenceDir, { recursive: true });
hold = await openCaptureHold({ label: 'bake-minimap-assets', timeoutMs: 30 * 60 * 1000 });




const cacheDir = resolve('/tmp', `cot-minimap-vite-${process.pid}`);
// (arch-36) The page-booting tools' one server config (map-probe-runtime.mjs): the demand-loaded string slices
// (virtual:cot-i18n-*) resolve, and three's addons are pinned in the optimizer. Its own inline config resolved neither: since
// the Filter panel's fleet slice (11-21) the page asked for virtual:cot-i18n-fleet, got a 500 and the bake failed at verdant.
const probe = mapProbeServerOptions(process.cwd(), cacheDir);
const server = await createServer({
  ...probe,
  // OS-assigned (capture-ports.mjs): a pid-spread guess could still collide
  server: { ...probe.server, port: 0, strictPort: true },
});
await server.listen();
const address = server.httpServer.address();
const port = typeof address === 'object' && address ? address.port : server.config.server.port;
const url = `http://127.0.0.1:${port}/?qa=1`;

const browser = await launchGuardedBrowser(puppeteer, {
  headless: 'new',
  protocolTimeout: 15 * 60 * 1000,
  args: ['--use-gl=angle', '--enable-webgl', '--no-sandbox', '--disable-dev-shm-usage'],
});

// three.js's compileAsync poll (checkMaterialsReady) can read a material whose program a map switch on the same page
// just disposed: "TypeError: Cannot read properties of undefined (reading 'isReady')" (2026-10-15, desert -> steppe and
// winter -> whiteout). It is an engine race at the switch, not a bad plate, so that map is baked once more on a fresh
// page. Only that error class is retried, once per map; any other browser error, or the race again, fails the bake.
const COMPILE_RACE = /Cannot read properties of undefined \(reading 'isReady'\)/;
const onlyCompileRace = (list) => list.length > 0 && list.every((text) => COMPILE_RACE.test(text));

const errors = [];
let page = null;
async function openPage() {
  if (page) await page.close();
  errors.length = 0;
  const fresh = await browser.newPage();
  page = fresh;
  await fresh.setViewport({ width: 1280, height: 720, deviceScaleFactor: 2 });
  fresh.on('pageerror', (error) => { if (page === fresh) errors.push(String(error)); });
  fresh.on('console', (message) => {
    if (page !== fresh) return;
    if (message.type() === 'error' && !message.text().includes('favicon')) {
      errors.push(message.text());
    }
    if (message.type() === 'warn' && message.text().includes('[sourcedTextures]')) errors.push(message.text());
  });
  await fresh.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await waitForBootLoaded(fresh, { timeout: 120000 });
}
async function bakeMap(mapId) {
  try {
    return await page.evaluate(async (id) => {
      const dataUrl = await window.__DEBUG.bakeMinimapForMap(id);
      return { dataUrl, mapId: window.__DEBUG.world?.mapId,
        capture: window.__HUD_DEBUG.getMinimapState().capture };
    }, mapId);
  } catch (error) {
    if (!COMPILE_RACE.test(String(error))) throw error;
    errors.push(String(error)); // the race rejected the bake itself: same class, same single retry
    return null;
  }
}

/** The map just baked, once more with its water and soft-ground paint left off (the world's own top-down capture). */
async function bakeReference(mapId) {
  return page.evaluate(async (id) => {
    const world = window.__DEBUG.getWorld?.() ?? window.__DEBUG.world;
    if (world?.mapId !== id) throw new Error(`reference for ${id} on ${world?.mapId}`);
    const { getMinimapFeatures, getVisibleWaterRaster } = world;
    const painted = getMinimapFeatures.call(world);
    const strips = painted.liquidPatches.length + painted.softPatches.length + (getVisibleWaterRaster.call(world) ? 1 : 0);
    let read = 0;
    world.getMinimapFeatures = () => { read++; return { ...getMinimapFeatures.call(world), liquidPatches: [], softPatches: [] }; };
    world.getVisibleWaterRaster = () => { read++; return null; };
    try {
      const dataUrl = await window.__DEBUG.bakeMinimapForMap(id);
      if (read < 2) throw new Error(`reference for ${id}: the bake did not read the world it was handed`);
      return { dataUrl, strips, mapId: window.__DEBUG.world?.mapId, capture: window.__HUD_DEBUG.getMinimapState().capture };
    } finally {
      world.getMinimapFeatures = getMinimapFeatures;
      world.getVisibleWaterRaster = getVisibleWaterRaster;
    }
  }, mapId);
}

let failed = false;
try {
  await openPage();
  for (const id of maps) {
    let result = await bakeMap(id);
    if (onlyCompileRace(errors)) {
      console.warn(`[minimap-assets] ${id}: three.js compileAsync race at the map switch; one retry on a fresh page:\n${errors.join('\n')}`);
      await openPage();
      result = await bakeMap(id);
    }
    if (errors.length) throw new Error(`Browser errors before ${id} export:\n${errors.join('\n')}`);
    requireMinimapCapture(result, id);
    const { dataUrl } = result;
    const bytes = await filterPublishedImage(Buffer.from(dataUrl.slice(dataUrl.indexOf(',') + 1), 'base64'),
      `minimap-${id}`, { type: 'image/webp', quality: 92 });
    if (index) {
      const wrote = placePlate(root, index, id, bytes);
      // (arch-37) the row lands with its plate: a bake that fails later leaves no new bytes under an old row (the game's URL
      // for a plate is its row's digest, so a stale row would keep the old plate cached)
      writePlates(root, index, [...MAP_IDS]);
      console.log(`[minimap-assets] ${id}: ${bytes.length} bytes${wrote ? '' : ' (unchanged, not rewritten)'}`);
    } else {
      await writeFile(resolve(outDir, `${id}.webp`), bytes);
      console.log(`[minimap-assets] ${id}: ${bytes.length} bytes`);
    }
    if (referenceDir) {
      const reference = await bakeReference(id);
      if (errors.length) throw new Error(`Browser errors before ${id} reference export:\n${errors.join('\n')}`);
      requireMinimapCapture(reference, id);
      const referenceBytes = Buffer.from(reference.dataUrl.slice(reference.dataUrl.indexOf(',') + 1), 'base64');
      await writeFile(resolve(referenceDir, `${id}-world.webp`), referenceBytes);
      console.log(`[minimap-assets] ${id}: reference ${referenceBytes.length} bytes (${reference.strips} water and ground layers left off)`);
    }
    hold?.refresh();
  }
  if (errors.length) throw new Error(`Browser errors:\n${errors.join('\n')}`);
  if (index) writePlates(root, index, [...MAP_IDS]); // an empty --stale bake still drops a retired map's row
} catch (error) {
  failed = true;
  console.error(error);
} finally {
  await browser.close();
  await server.close();
  await hold?.release();
}

if (failed) process.exitCode = 1;
