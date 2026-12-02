// riding-parts-manifest.mjs — every riding cradle and riding station option set each tank's build asks for (UI-LOCKDOWN E,
// 2026-10-25). Copyright (c) 2026 Kevin B. Liu. First-party tool; see NOTICE.md.
//
// Builds the roster at HIGH and LOW, watching the two stores in src/vehicles/ridingPartsCache.ts, and writes the keys each
// tank reads to src/vehicles/ridingPartsManifest.generated.ts, which only the riding-parts worker imports: the prebuild
// (vehicles/ridingPartsPrebuild.ts) asks the worker for a tank's keys before that tank is built. A stale manifest costs only
// a prefetch, never a build: a key the worker has not seeded is built in-line, as before.
// (arch-34) The regen chain's ridingParts step owns it (tools/changed-only/steps.mjs): a scoped run builds only the tanks it
// names and keeps every other row in place (tools/riding-parts-rows.mjs: the list kept, new sets appended, dropped ones
// left as holes), so a tank's row moves only with its own build.
//
//   node tools/riding-parts-manifest.mjs                     write the manifest (the whole roster)
//   node tools/riding-parts-manifest.mjs --ids=a,b           re-measure those tanks; every other row is kept
//   node tools/riding-parts-manifest.mjs --check [--ids=a,b] exit 1 when the manifest differs from the fleet as it builds now
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { betweenBuilds } from './build-loop-yield.mjs';
import { uniqueIds } from './id-list.mjs';
import { manifestRows, manifestText, mergeRows } from './riding-parts-rows.mjs';

const OUT = fileURLToPath(new URL('../src/vehicles/ridingPartsManifest.generated.ts', import.meta.url));
await import('../src/vehicles/tankFactory.ts');
const { createTank } = await import('../src/vehicles/tankFactoryCore.ts');
const { RIDING_CRADLE_PARTS, RIDING_STATION_PARTS } = await import('../src/vehicles/ridingPartsCache.ts');
const { fleetRoster, ledgerBuildOptions } = await import('./fleet-geometry-digest.mjs');
const { RIDING_PARTS_BY_SPEC, RIDING_PARTS_KEYS } = await import('../src/vehicles/ridingPartsManifest.generated.ts');

const roster = fleetRoster();
const idsArg = process.argv.find((arg) => arg.startsWith('--ids='))?.slice(6) ?? '';
const scoped = idsArg && idsArg !== 'all' ? uniqueIds(idsArg.split(',').filter(Boolean), 'riding-parts-manifest --ids') : null;
for (const id of scoped ?? []) if (!roster.includes(id)) throw new Error(`riding-parts-manifest: unknown id ${id}`);

let reads = new Set();
for (const store of [RIDING_CRADLE_PARTS, RIDING_STATION_PARTS]) {
  const get = store.get.bind(store);
  store.get = (key) => { reads.add(key); return get(key); };
}
const measured = {};
for (const id of scoped ?? roster) {
  reads = new Set();
  for (const quality of ['high', 'low']) { await betweenBuilds(); createTank(id, null, ledgerBuildOptions(quality)).dispose(); }
  measured[id] = [...reads].filter((key) => RIDING_CRADLE_PARTS.has(key) || RIDING_STATION_PARTS.has(key)).sort();
}
// a scoped run keeps the other rows as committed
const previous = manifestRows(RIDING_PARTS_BY_SPEC, RIDING_PARTS_KEYS);
const rows = scoped ? mergeRows(previous, measured, roster) : measured;
const text = manifestText(rows, roster, scoped ? RIDING_PARTS_KEYS : null);
const tanks = Object.keys(rows).filter((id) => rows[id].length).length;
const sets = new Set(Object.values(rows).flat()).size;
if (process.argv.includes('--check')) {
  let current = '';
  try { current = readFileSync(OUT, 'utf8'); } catch { /* none yet */ }
  if (current !== text) { console.error(`riding-parts-manifest: stale (node tools/riding-parts-manifest.mjs${scoped ? ` --ids=${scoped.join(',')}` : ''})`); process.exit(1); }
  console.log(`riding-parts-manifest: ${sets} option sets for ${tanks} tanks, current${scoped ? ` (${scoped.length} measured)` : ''}`);
} else {
  writeFileSync(OUT, text);
  console.log(`riding-parts-manifest: ${sets} option sets for ${tanks} tanks${scoped ? ` (${scoped.length} measured)` : ''} -> ${OUT}`);
}
