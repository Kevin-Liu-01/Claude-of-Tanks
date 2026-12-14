// stowagePacker.selftest.mjs — the national stowage kit's packer (lane stowage-kits-286; Kevin 2026-12-14: "make
// national versions for all of these rear basket primitives"). The pass rules Main took before anything was measured:
// 1. The same envelope, style and seed pack the same load (placements byte-identical across two runs).
// 2. Every item stays inside the basket: its footprint (turned by its yaw) inset by the frame's rod, its base on or over
//    the floor, its top under the rails plus STOWAGE_LOAD_HEAD.
// 3. Hard items never stand in each other (overlap on the floor plane at most 1 mm where their heights meet).
// 4. Each nation draws only its own vocabulary: the Soviet kit never an M2A1 can or an MRE case, the US kit never a
//    wooden crate or a veshmeshok, and every style's items have a builder (stowageKit.ts).
// 5. The default fill covers at least 60 % of a basket's floor along its long axis (a load the basket already holds,
//    a keep-out, counts as covered; nothing stands in it).
// 6. Every item is drawn on its support inside its issue size plus its hardware's reach (StowageItemDef.reach), the size
//    the packer spaces it by.
// Controls: an injected overlap and a foreign item are each caught by the checks above.
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {
  STOWAGE_ITEMS, STOWAGE_KITS, STOWAGE_KIT_STYLES, STOWAGE_LOAD_HEAD, itemReach, packStowage, placementHalfExtents,
  placementTop, stowageKitStyleFor, stowageKitVocabulary,
} from './stowagePacker.ts';
import { buildStowageKitItem } from './stowageKit.ts';
import { LIVED_IN_RACKS, RACK_LOAD_HEAD } from './stowageRacks.ts';

const ROD = 0.024;
// the baskets: every lived-in rack, plus the census's shapes (a deep T-90SM-type cage, a narrow Bradley bustle rack, a
// flank basket longer in Z than X, a shallow sheet tray)
const ENVELOPES = [
  ...Object.entries(LIVED_IN_RACKS).flatMap(([id, racks]) => racks.map((r, i) => ({ name: `${id}#${i}`, env: r }))),
  { name: 'deep-cage', env: { x0: -0.9, x1: 0.9, z0: -2.92, z1: -2.36, floor: 1.94, edge: 2.22 } },
  { name: 'flank-basket', env: { x0: 1.1, x1: 1.5, z0: -2.2, z1: -0.9, floor: 0.4, edge: 0.75 } },
  { name: 'shallow-tray', env: { x0: -0.7, x1: 0.7, z0: -0.25, z1: 0.25, floor: 0, edge: 0.12 } },
  // a basket that already holds a case (an M1A2-type U basket and its aft case) and a can row across one bay
  { name: 'held-case', env: { x0: -1.53, x1: 1.4, z0: -3.18, z1: -2.66, floor: 0.41, edge: 0.78,
    keepOut: [{ x0: 0.15, x1: 0.95, z0: -3.15, z1: -2.68, top: 1.02 }, { x0: -1.5, x1: -1.0, z0: -3.15, z1: -2.95, top: 0.6 }] } },
];
const SEEDS = [1, 4242, 8191, 31337];

/** Every failure of rules 2, 3 and 4 for one packed load (empty when it passes). */
function violations(placements, env, style) {
  const out = [];
  const xs = [Math.min(env.x0, env.x1) + ROD + 0.01 - 1e-6, Math.max(env.x0, env.x1) - ROD - 0.01 + 1e-6];
  const zs = [Math.min(env.z0, env.z1) + ROD + 0.01 - 1e-6, Math.max(env.z0, env.z1) - ROD - 0.01 + 1e-6];
  const vocab = stowageKitVocabulary(style);
  for (const p of placements) {
    const [hx, hz] = placementHalfExtents(p);
    if (p.x - hx < xs[0] || p.x + hx > xs[1] || p.z - hz < zs[0] || p.z + hz > zs[1]) out.push(`${p.item} leaves the footprint`);
    if (p.y < env.floor - 1e-6) out.push(`${p.item} under the floor`);
    if (placementTop(p) > env.edge + STOWAGE_LOAD_HEAD + 1e-6) out.push(`${p.item} over the load line`);
    if (!vocab.has(p.item)) out.push(`${p.item} is not ${style} kit`);
    for (const k of env.keepOut ?? []) {
      const ox = Math.min(p.x + hx, k.x1) - Math.max(p.x - hx, k.x0), oz = Math.min(p.z + hz, k.z1) - Math.max(p.z - hz, k.z0);
      if (ox > 0.001 && oz > 0.001 && p.y < k.top - 0.005) out.push(`${p.item} stands in a held load`);
    }
  }
  const hard = placements.filter((p) => p.hard);
  for (let i = 0; i < hard.length; i++) for (let j = i + 1; j < hard.length; j++) {
    const a = hard[i], b = hard[j];
    const [ax, az] = placementHalfExtents(a), [bx, bz] = placementHalfExtents(b);
    const ox = ax + bx - Math.abs(a.x - b.x), oz = az + bz - Math.abs(a.z - b.z);
    const oy = Math.min(placementTop(a), placementTop(b)) - Math.max(a.y, b.y);
    if (ox > 0.001 && oz > 0.001 && oy > 0.001) out.push(`${a.item} and ${b.item} overlap ${(Math.min(ox, oz) * 1000).toFixed(0)} mm`);
  }
  return out;
}

assert.equal(STOWAGE_LOAD_HEAD, RACK_LOAD_HEAD, 'the packer and the dock keep-out read one load line');

// vocabulary: every listed item exists and has a builder; the national separations hold
const painter = (box = new THREE.Box3()) => {
  const take = (geo) => { geo.computeBoundingBox(); box.union(geo.boundingBox); };
  return { box, detail: 1, rng: () => 0.5, paint: take, cloth: take, strap: take, cinch: take, burlap: take, steel: take,
    wood: take, trim: take, rubber: take, kit: take, lens: take, net: take, leaves: take };
};
const palette = { fuelA: [0.3, 0.33, 0.2], fuelB: [0.3, 0.33, 0.2], waterA: [0.4, 0.4, 0.3], waterB: [0.4, 0.4, 0.3],
  extinguisher: [0.6, 0.1, 0.1], toolCan: [0.3, 0.3, 0.2], ammoCase: [0.28, 0.3, 0.2], accent: [0.5, 0.5, 0.5] };
let drawnChecked = 0;
for (const style of STOWAGE_KIT_STYLES) {
  for (const id of stowageKitVocabulary(style)) {
    assert.ok(STOWAGE_ITEMS[id], `${style}: ${id} is a kit item`);
    const d = STOWAGE_ITEMS[id], [rl, rw, rt] = itemReach(id);
    // at its issue size, and a soft one also pressed to its squash floor and narrowed as a shallow basket packs it
    const sizes = [{ len: d.len, wide: d.wide, tall: d.tall }];
    if (!d.hard) sizes.push({ len: d.len, wide: d.wide, tall: d.tall * (d.squash ?? 1) },
      { len: d.len * 0.8, wide: d.wide * 0.75, tall: d.tall * (d.squash ?? 1) });
    for (const size of sizes) for (const detail of [0, 1]) for (const seed of [3, 11]) {
      // drawn on its support and inside its size plus its hardware's reach (the packer spaces by it)
      const P = { ...painter(), detail };
      buildStowageKitItem(P, id, style, palette, { ...size, seed });
      const b = P.box;
      const within = b.min.x >= -(size.len + rl) / 2 - 0.004 && b.max.x <= (size.len + rl) / 2 + 0.004
        && b.min.z >= -(size.wide + rw) / 2 - 0.004 && b.max.z <= (size.wide + rw) / 2 + 0.004
        && b.min.y >= -0.02 && b.max.y <= size.tall + rt + 0.004;
      assert.ok(within, `${style} ${id} ${JSON.stringify(size)} detail ${detail}: drawn ${b.min.toArray().map((v) => v.toFixed(3))}..${b.max.toArray().map((v) => v.toFixed(3))} past +${rl} x +${rt} x +${rw}`);
      drawnChecked++;
    }
  }
  assert.ok(STOWAGE_KITS[style].floor.length && STOWAGE_KITS[style].top.length, `${style}: floor and top items`);
}
for (const foreign of ['m2a1-can', 'mre-case', 'us-water-can']) assert.ok(!stowageKitVocabulary('soviet').has(foreign), `soviet never ${foreign}`);
for (const foreign of ['wood-ammo-crate', 'veshmeshok', 'soviet-canister', 'zip-box']) assert.ok(!stowageKitVocabulary('us').has(foreign), `us never ${foreign}`);
assert.equal(stowageKitStyleFor('USSR/Russia'), 'soviet');
assert.equal(stowageKitStyleFor('Ukraine'), 'soviet');
assert.equal(stowageKitStyleFor('USA'), 'us');
assert.equal(stowageKitStyleFor('UK'), 'uk');
assert.equal(stowageKitStyleFor('South Korea'), 'nato');

let loads = 0;
for (const { name, env } of ENVELOPES) for (const style of STOWAGE_KIT_STYLES) for (const seed of SEEDS) {
  const a = packStowage(env, style, seed, { rod: ROD });
  const b = packStowage(env, style, seed, { rod: ROD });
  assert.equal(JSON.stringify(a), JSON.stringify(b), `${name} ${style} ${seed}: deterministic`);
  assert.deepEqual(violations(a, env, style), [], `${name} ${style} ${seed}`);
  // rule 5 on every basket deep and tall enough for the kit's floor items
  const span = Math.max(Math.abs(env.x1 - env.x0), Math.abs(env.z1 - env.z0)) - 2 * (ROD + 0.01);
  if (env.edge + STOWAGE_LOAD_HEAD - env.floor >= 0.5 && Math.min(Math.abs(env.x1 - env.x0), Math.abs(env.z1 - env.z0)) >= 0.28) {
    const alongX = Math.abs(env.x1 - env.x0) >= Math.abs(env.z1 - env.z0);
    // the floor items' union along the long axis (two rows over the same stretch count once)
    const spans = a.filter((p) => p.layer === 0).map((p) => {
      const h = placementHalfExtents(p)[alongX ? 0 : 1], c = alongX ? p.x : p.z;
      return [c - h, c + h];
    }).concat((env.keepOut ?? []).map((k) => (alongX ? [k.x0, k.x1] : [k.z0, k.z1]))).sort((p, q) => p[0] - q[0]);
    let covered = 0, end = -Infinity;
    for (const [s0, s1] of spans) { if (s1 > end) { covered += s1 - Math.max(s0, end); end = s1; } }
    assert.ok(covered >= 0.6 * span, `${name} ${style} ${seed}: floor ${(covered / span * 100).toFixed(0)} % covered`);
  }
  loads++;
}

// controls: the checks catch an injected overlap and a foreign item
{
  const env = ENVELOPES.find((e) => e.name === 'deep-cage').env;
  const load = packStowage(env, 'soviet', 4242, { rod: ROD });
  const floor = load.filter((p) => p.hard);
  assert.ok(floor.length >= 2, 'control: two floor items');
  const shoved = load.map((p) => (p === floor[1] ? { ...p, x: floor[0].x + 0.05, z: floor[0].z } : p));
  assert.ok(violations(shoved, env, 'soviet').some((v) => v.includes('overlap')), 'control: an overlap is caught');
  const foreign = load.map((p) => (p === floor[0] ? { ...p, item: 'm2a1-can' } : p));
  assert.ok(violations(foreign, env, 'soviet').some((v) => v.includes('not soviet')), 'control: a foreign item is caught');
  const held = ENVELOPES.find((e) => e.name === 'held-case').env, k = held.keepOut[0];
  const packed = packStowage(held, 'us', 1, { rod: ROD }), first = packed.find((p) => p.layer === 0);
  const intoCase = packed.map((p) => (p === first ? { ...p, x: (k.x0 + k.x1) / 2, z: (k.z0 + k.z1) / 2 } : p));
  assert.ok(violations(intoCase, held, 'us').some((v) => v.includes('held load')), 'control: a load in a held case is caught');
}

console.log(`stowagePacker.selftest: ${drawnChecked} item builds inside their reach; ${loads} loads over ${ENVELOPES.length} baskets x ${STOWAGE_KIT_STYLES.length} kits x ${SEEDS.length} seeds; controls caught`);
