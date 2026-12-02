// minimap-plates.mjs — which minimap plates are current with their maps' worlds (arch-36, the regen chain's minimaps
// dependent). public/minimaps/plates.json records each plate's sha256 and the world key it was baked on: the collision
// world step's in-key for that map (release/fingerprints.tsv), which takes the map's config, the world core and its wreck
// donors. A plate is stale when its row is missing, its world key is not the one the chain last recorded, or its bytes are
// not the ones it records. Not keyed (GPU world keys, TESTS-OWED): the renderer, materials and textures the top-down
// capture draws with. No browser. First-party tooling: Kevin B. Liu.
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { readManifest } from './changed-only/fingerprint.mjs';

export const PLATES_DIR = 'public/minimaps';
const PLATES_INDEX = `${PLATES_DIR}/plates.json`;
const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');

/** Each map's world key: the collision step's recorded in-key ({} when the tree has no manifest). */
export const worldKeys = (root) => Object.fromEntries(Object.entries(readManifest(root)?.keys?.collision ?? {}).map(([map, key]) => [map, key.in]));
export const readPlates = (root) => (existsSync(join(root, PLATES_INDEX)) ? JSON.parse(readFileSync(join(root, PLATES_INDEX), 'utf8')) : { plates: {} });

/** The maps whose plates are stale, each with why: [{ map, why }]. */
export function stalePlates(root, maps, { index = readPlates(root), keys = worldKeys(root) } = {}) {
  const stale = [];
  for (const map of maps) {
    const row = index.plates[map], file = join(root, PLATES_DIR, `${map}.webp`);
    if (!keys[map]) stale.push({ map, why: 'no recorded world key (the collision step has not run on it)' });
    else if (!row) stale.push({ map, why: 'no row in the plate index' });
    else if (row.worldKey !== keys[map]) stale.push({ map, why: `its world moved (baked on ${row.worldKey}, now ${keys[map]})` });
    else if (!existsSync(file)) stale.push({ map, why: 'the plate is absent' });
    else if (sha256(readFileSync(file)) !== row.sha256) stale.push({ map, why: 'the plate is not the bytes its row records' });
  }
  for (const map of Object.keys(index.plates)) if (!maps.includes(map)) stale.push({ map, why: 'a row for a map no longer in the registry' });
  return stale;
}

/**
 * Put a baked plate in place: its file written only when its bytes changed, its row stamped with today's world key.
 * Returns whether the file was written.
 */
export function placePlate(root, index, map, bytes, keys = worldKeys(root)) {
  const file = join(root, PLATES_DIR, `${map}.webp`);
  const changed = !existsSync(file) || sha256(readFileSync(file)) !== sha256(bytes);
  if (changed) writeFileSync(file, bytes);
  index.plates[map] = { sha256: sha256(bytes), worldKey: keys[map] ?? null };
  return changed;
}

/** Write the index, rows sorted and only for `maps` (a retired map's row drops out). */
export function writePlates(root, index, maps) {
  const plates = Object.fromEntries(Object.keys(index.plates).filter((map) => maps.includes(map)).sort().map((map) => [map, index.plates[map]]));
  writeFileSync(join(root, PLATES_INDEX), `${JSON.stringify({ plates }, null, 1)}\n`);
}
