import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { pickSet } from './fleet-anchors.mjs';

// One fleet take's set (fleet-anchors.mjs pickSet, 282): an anchor 150 m from every take on its map, on any map with
// room, comes before a 60 m one, and the 60 m fallback is used only when no map has a 150 m set. s256 (christian2,
// off verdant) was placed 68 m from s82 on longleaf while reservoir still had a set 150 m clear.
const HERE = dirname(fileURLToPath(import.meta.url));

// the order this replaced (fleet-plan.mjs anchorFor before 282): each map in turn, 150 m else 60 m, before the next map
const byMapOrder = (maps, freeOf, usedOf) => {
  for (const map of maps) {
    const used = usedOf(map), free = freeOf(map);
    const spot = free.find(([x, z]) => used.every(([ux, uz]) => Math.hypot(ux - x, uz - z) > 150))
      ?? free.find(([x, z]) => used.every(([ux, uz]) => Math.hypot(ux - x, uz - z) > 60));
    if (spot) return [map, spot];
  }
  return null;
};

// the planted case: the first-ranked map has only a set 80 m from its take, the second a set 200 m from its take
const maps = ['crowded', 'roomy'];
const free = { crowded: [[80, 0, 90, 0.9]], roomy: [[200, 0, 90, 0.5]] };
const used = { crowded: [[0, 0]], roomy: [[0, 0]] };
const freeOf = (m) => free[m] ?? [], usedOf = (m) => used[m] ?? [];
const problems = (pick) => {
  const got = pick(maps, freeOf, usedOf), out = [];
  if (got?.[0] !== 'roomy') out.push(`picked ${got?.[0] ?? 'nothing'} at ${got?.[1]?.slice(0, 2)}: a 60 m set before a 150 m one`);
  return out;
};
assert.deepEqual(problems(pickSet), [], 'a 150 m set on the second map beats a 60 m set on the first');
// the control: the old order takes the 60 m set on the first map, so this receipt would have caught it
assert.deepEqual(problems(byMapOrder), ['picked crowded at 80,0: a 60 m set before a 150 m one'], 'the map-by-map order fails the planted case');

// the fallback still holds when no map has a 150 m set: the first map in rank order, at 60 m
{
  const tight = { crowded: [[80, 0, 90, 0.9]], roomy: [[90, 0, 90, 0.9]] };
  assert.deepEqual(pickSet(maps, (m) => tight[m], usedOf), ['crowded', [80, 0, 90, 0.9]], 'no 150 m set anywhere: the first map at 60 m');
  assert.equal(pickSet(maps, () => [[30, 0, 0, 1]], usedOf), null, 'nothing 60 m clear anywhere: no set');
}
// rank order among 150 m sets, and the best anchor first within a map
{
  const both = { crowded: [[10, 0, 0, 0.9], [300, 0, 0, 0.8]], roomy: [[200, 0, 90, 0.5]] };
  assert.deepEqual(pickSet(maps, (m) => both[m], usedOf), ['crowded', [300, 0, 0, 0.8]], 'the first-ranked map with a 150 m set wins');
}
// fleet-plan places through pickSet, with no close fallback of its own
{
  const src = readFileSync(join(HERE, 'fleet-plan.mjs'), 'utf8');
  assert.match(src, /pickSet\(rankedMaps\(id\)/, 'fleet-plan places each take through pickSet');
  assert.doesNotMatch(src, /> 60\)/, 'fleet-plan keeps no per-map 60 m fallback');
}
console.log('fleet-anchors.selftest: OK (a 150 m set on any map before a 60 m one; the map-by-map order fails the planted case)');
