#!/usr/bin/env node
// genDrawings.mjs — the technical drawings (258): each tank's side, top and front plates (2x and 1x WebP, text-free) and
// its drawing data (<id>_drawing.json: per view the frame, the scale, and the armour, module and crew polygons traced
// from the anatomy), rendered by tools/drawing-page.ts in headless Chrome. Copyright © 2026 Kevin B. Liu.
//
//   node tools/genDrawings.mjs --ids=t90m,t90am --out <dir> [--views=side,top,front] [--hold-minutes=18]
//
// Writes into --out (a fresh folder for a review run; public/icons for the fleet). The due ids come from
// tools/drawings-plan.mjs, the regen chain's dependent after the icons step. (tank-photos-281) It holds the capture lock
// itself, as genHeroCards does (tools/capture-hold.mjs runWarmHold): per browser chunk of ids (tools/browser-id-chunks.mjs)
// the Vite server, Chrome and the drawing page warm while the ticket waits, and the drawing runs only inside the render
// hold (tools/picture-dependents.selftest.mjs holds every render of the chain's picture writers inside a hold). Each
// drawing records `in` (its tank-asset row's keys, drawings-plan drawingInputs) and `audit` (the exterior fingerprint the
// page measured on the tank it drew). A hold that reaches its alarm stops with exit 3; the planner runs the rest again.
import { createHash } from 'node:crypto';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import puppeteer from 'puppeteer';
import { eachBrowserChunk } from './browser-id-chunks.mjs';
import { rememberWarm, rewarmPage, runWarmHold, startViteChild, stubViteSocket } from './capture-hold.mjs';
import { drawingInputs } from './drawings-plan.mjs';
import { filterPublishedImage } from './media-r5/master-filter.mjs';
import { uniqueIds } from './id-list.mjs';
import { readTankAssetRow } from './tank-assets-store.mjs';

const args = process.argv.slice(2);
const opt = (name, fallback = '') => {
  const prefix = `--${name}=`;
  const inline = args.find((arg) => arg.startsWith(prefix));
  if (inline) return inline.slice(prefix.length);
  const index = args.indexOf(`--${name}`);
  return index >= 0 && args[index + 1] && !args[index + 1].startsWith('--') ? args[index + 1] : fallback;
};
const ids = uniqueIds(opt('ids').split(',').map((id) => id.trim()).filter(Boolean), 'genDrawings --ids');
const outDir = resolve(opt('out'));
const views = opt('views', 'side,top,front').split(',').filter(Boolean);
if (!ids.length || !opt('out')) {
  console.error('usage: node tools/genDrawings.mjs --ids=<a,b> --out <dir> [--views=side,top,front]');
  process.exit(2);
}
mkdirSync(outDir, { recursive: true });
const holdMinutes = Number(opt('hold-minutes', '18'));
const lockWait = Number(process.env.COT_SHOTS_LOCK_TIMEOUT_MS) || 4 * 3600 * 1000;
const iconsDir = resolve('public/icons');
const viteCacheDir = resolve('/tmp', `cot-drawings-vite-${process.pid}`);

let failed = false, stopped = false;
try {
  await eachBrowserChunk('tools/genDrawings.mjs', ids, async (chunk, { launch }) => {
    await runWarmHold({
      label: 'drawings',
      holdMinutes,
      waitHours: lockWait / 3600 / 1000,
      lockClass: 'render',
      place: opt('place') || null,
      warm: async () => {
        const server = await startViteChild({
          mode: 'dev',
          config: {
            root: process.cwd(), configFile: false, cacheDir: viteCacheDir, logLevel: 'error',
            optimizeDeps: { noDiscovery: true },
            // no HMR socket: a frozen page must not take a Vite reload at the thaw (capture-hold.mjs, 2026-10-23)
            server: { host: '127.0.0.1', hmr: false, ws: false, watch: null },
          },
        });
        let browser = null;
        try {
          browser = await launch(puppeteer, {
            headless: 'new', timeout: 180_000, protocolTimeout: 15 * 60 * 1000,
            args: ['--use-gl=angle', '--enable-webgl', '--no-sandbox', '--disable-dev-shm-usage', '--js-flags=--max-old-space-size=3072'],
          });
          const page = await browser.newPage();
          page.on('pageerror', (error) => { failed = true; console.error(`[drawings] page error: ${String(error).slice(0, 400)}`); });
          await stubViteSocket(page);
          rememberWarm(page, { url: `${server.url}/tools/drawing-page.html`, ready: 'window.__drawingReady === true' });
          await rewarmPage(page);
          const close = async () => {
            try { await browser.close(); } catch { /* closed */ }
            await server.close();
          };
          return { pages: [page], page, close };
        } catch (error) {
          try { if (browser) await browser.close(); } catch { /* closed */ }
          await server.close();
          throw error;
        }
      },
      shoot: async ({ page, signal, heldAt }) => {
        for (const id of chunk) {
          if (signal.aborted) {
            stopped = true;
            console.error(`[drawings] hold alarm: ${holdMinutes} min reached; the planner draws the rest in a new hold`);
            break;
          }
          const started = Date.now();
          // the row read now is the row the drawing is keyed on; the page's audit says whether it drew that geometry
          const row = readTankAssetRow(iconsDir, id);
          const result = await page.evaluate((id, views) => window.__drawTank(id, views), id, views);
          let bytes = 0;
          for (const [name, dataUrl] of Object.entries(result.files)) {
            const raw = Buffer.from(dataUrl.split(',')[1], 'base64');
            const buffer = await filterPublishedImage(raw, `drawing-${name.replace(/\.[^.]+$/, '')}`, { type: 'image/webp', quality: 90 });
            writeFileSync(resolve(outDir, name), buffer);
            bytes += buffer.length;
            // the published bytes' hash beside the extent measured from them (the receipts refuse a plate replaced alone)
            const [, view, density] = name.match(/_drawing_(side|top|front)(_1x)?\.webp$/) ?? [];
            if (view) (result.data.views[view].plate.sha ??= ['', ''])[density ? 1 : 0] = createHash('sha256').update(buffer).digest('hex').slice(0, 16);
          }
          const { schema, id: drawnId, views: drawnViews } = result.data;
          const json = `${JSON.stringify({ schema, id: drawnId, in: drawingInputs(row), audit: [result.audit], views: drawnViews })}\n`;
          writeFileSync(resolve(outDir, `${id}_drawing.json`), json);
          bytes += Buffer.byteLength(json);
          const counts = Object.entries(drawnViews).map(([view, v]) =>
            `${view} ${v.size.join('x')} ${v.pxPerM.toFixed(0)} px/m armour ${v.layers.armor.length} modules ${v.layers.modules.length} crew ${v.layers.crew.length}`).join('; ');
          console.log(`[drawings] ${id}: ${counts}; ${Math.round(bytes / 1024)} KB (${((Date.now() - started) / 1000).toFixed(1)} s, `
            + `${((Date.now() - heldAt) / 1000).toFixed(0)} s into the hold)`);
        }
      },
    });
    if (stopped) throw Object.assign(new Error('hold alarm'), { stopped: true });
  });
} catch (error) {
  if (!error?.stopped) {
    failed = true;
    console.error(`[drawings] ${error?.stack || error}`);
  }
} finally {
  rmSync(viteCacheDir, { recursive: true, force: true });
}
if (stopped) process.exit(3);
process.exitCode = failed ? 1 : 0;
