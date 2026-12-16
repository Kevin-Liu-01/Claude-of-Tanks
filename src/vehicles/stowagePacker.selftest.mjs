// stowagePacker.selftest.mjs — the national stowage kit's packer (lane stowage-kits-286; Kevin 2026-12-14: "make
// national versions for all of these rear basket primitives"). The pass rules Main took before anything was measured:
// 1. The same envelope, style and seed pack the same load (placements byte-identical across two runs).
// 2. Every item stays inside the basket: its footprint (turned by its yaw) inset by the frame's rod, its base on or over
//    the floor, its top under the rails plus STOWAGE_LOAD_HEAD.
// 3. Hard items never stand in each other (overlap on the floor plane at most 1 mm where their heights meet).
// 4. Each nation draws only its own vocabulary: the Soviet kit never an M2A1 can or an MRE case, the US kit never a
//    wooden crate or a veshmeshok, and every style's items have a builder (stowageKit.ts).
// 5. The default fill covers at least 60 % of a basket's floor along its long axis (a load the basket already holds,
//    a keep-out, counts as covered; nothing stands in it). Main 12-14: so does floor under a ceiling lower than the
//    style's lowest floor item plus its reach, the small tier included (no item could stand there); a ceiling a small
//    item fits under still counts as floor to cover (control).
// 6. Every item is drawn on its support inside its issue size plus its hardware's reach (StowageItemDef.reach), the size
//    the packer spaces it by.
// 7. (Kevin 12-14, the Zubr's cargo under its drone dock) No item whose footprint meets a ceiling of the envelope's
//    stands above it.
// 8. What the packer stacks on is there: a hard item is drawn up to its height plus its reach over the top, within
//    1.5 cm near and 3 cm at the coarse level (which leaves out handles) (the spare track links were listed 12 cm tall and drawn 7, and a bag on them floated);
//    a soft one to its packed height within 4 mm at both levels (a rucksack settled 5 cm under its size, and a roll on
//    a bergen floated).
// 9. (Kevin 12-14 on the TTD's basket: "i feel like these kinds are facing the wrong way??") Every item lies as a crew
//    stows it, read from its drawn geometry turned and placed the way the decor commits it (Euler(0, yaw, 0) at x, y, z):
//    its local up is world up; an elongated item's long axis (its footprint's narrowest width turned 90 degrees, on a
//    drawn footprint at least 1.15 times longer than wide) runs along the rail it lies on, the basket's long axis, within
//    10 degrees; and a hard item's face that carries its marks (its stencil, label, hasp, lid seam: the drawn pieces off
//    its centre across the rail; a bag or roll has none, its garnish and straps fall either side) faces out from the turret, away from the frame's origin across the rail. Checked on every
//    published envelope, both flanks of a side basket included.
// Controls: an injected overlap, a foreign item, a load in a held case, a load through a ceiling, a load turned to face
// the turret and an item turned across its rail are each caught.
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {
  STOWAGE_ITEMS, STOWAGE_KITS, STOWAGE_KIT_STYLES, STOWAGE_LOAD_HEAD, itemReach, packStowage, placementHalfExtents,
  placementTop, stowageKitStyleFor, stowageKitVocabulary,
} from './stowagePacker.ts';
import { buildStowageKitItem } from './stowageKit.ts';
import { LIVED_IN_RACKS, RACK_LOAD_HEAD } from './stowageRacks.ts';
import { floorCover as cover } from './stowageCover.test-support.mjs';
const floorCover = (placements, env, style) => cover(placements, env, style, ROD);

const ROD = 0.024;
// the baskets: every lived-in rack, plus the census's shapes (a deep T-90SM-type cage, a narrow Bradley bustle rack, a
// flank basket longer in Z than X, a shallow sheet tray)
const ENVELOPES = [
  ...Object.entries(LIVED_IN_RACKS).flatMap(([id, racks]) => racks.map((r, i) => ({ name: `${id}#${i}`, env: r }))),
  { name: 'deep-cage', env: { x0: -0.9, x1: 0.9, z0: -2.92, z1: -2.36, floor: 1.94, edge: 2.22 } },
  { name: 'flank-basket', env: { x0: 1.1, x1: 1.5, z0: -2.2, z1: -0.9, floor: 0.4, edge: 0.75 } },
  { name: 'flank-basket-left', env: { x0: -1.5, x1: -1.1, z0: -2.2, z1: -0.9, floor: 0.4, edge: 0.75 } },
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
    for (const c of env.ceiling ?? []) {
      const meets = p.x + hx > Math.min(c.x0, c.x1) && p.x - hx < Math.max(c.x0, c.x1) && p.z + hz > Math.min(c.z0, c.z1) && p.z - hz < Math.max(c.z0, c.z1);
      if (meets && placementTop(p) > c.y + 1e-6) out.push(`${p.item} through a ceiling`);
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
      // rule 8: an item's top is where the packer stacks the next item (a soft one drawn to its packed height)
      assert.ok(b.max.y >= size.tall + rt - (!d.hard ? 0.004 : detail === 1 ? 0.015 : 0.03), `${style} ${id} detail ${detail}: drawn to ${b.max.y.toFixed(3)}, listed ${(size.tall + rt).toFixed(3)}`);
      drawnChecked++;
    }
  }
  assert.ok(STOWAGE_KITS[style].floor.length && STOWAGE_KITS[style].top.length, `${style}: floor and top items`);
  // the small tier (Main 12-14): every style has one, each item 0.15-0.30 m long and at most 0.18 m tall
  assert.ok(STOWAGE_KITS[style].small.length >= 3, `${style}: a small tier`);
  for (const [id] of STOWAGE_KITS[style].small) {
    const d = STOWAGE_ITEMS[id];
    assert.ok(d.len >= 0.15 && d.len <= 0.3 && d.tall <= 0.18, `${style} ${id}: a small item (${d.len} x ${d.tall})`);
  }
}
for (const foreign of ['m2a1-can', 'mre-case', 'us-water-can']) assert.ok(!stowageKitVocabulary('soviet').has(foreign), `soviet never ${foreign}`);
for (const foreign of ['wood-ammo-crate', 'veshmeshok', 'soviet-canister', 'zip-box']) assert.ok(!stowageKitVocabulary('us').has(foreign), `us never ${foreign}`);
assert.equal(stowageKitStyleFor('USSR/Russia'), 'soviet');
assert.equal(stowageKitStyleFor('Ukraine'), 'soviet');
assert.equal(stowageKitStyleFor('USA'), 'us');
assert.equal(stowageKitStyleFor('UK'), 'uk');
assert.equal(stowageKitStyleFor('South Korea'), 'nato');
for (const [nation, style] of [['South Africa', 'south-african'], ['Australia', 'australian'], ['Brazil', 'brazilian']]) {
  assert.equal(stowageKitStyleFor(nation), style, `${nation} loads its own kit`);
}
// every style is its own load: no two styles share a vocabulary
for (const a of STOWAGE_KIT_STYLES) for (const b of STOWAGE_KIT_STYLES) if (a < b) {
  assert.notDeepEqual(STOWAGE_KITS[a], STOWAGE_KITS[b], `${a} and ${b} load the same kit`);
}
// control: a nation the map does not name is an error, never the NATO kit
assert.throws(() => stowageKitStyleFor('Atlantis'), /no style/, 'an unknown nation throws');
assert.throws(() => stowageKitStyleFor(''), /no style/, 'a missing nation throws');

let loads = 0;
for (const { name, env } of ENVELOPES) for (const style of STOWAGE_KIT_STYLES) for (const seed of SEEDS) {
  const a = packStowage(env, style, seed, { rod: ROD });
  const b = packStowage(env, style, seed, { rod: ROD });
  assert.equal(JSON.stringify(a), JSON.stringify(b), `${name} ${style} ${seed}: deterministic`);
  assert.deepEqual(violations(a, env, style), [], `${name} ${style} ${seed}`);
  // rule 5 on every basket deep and tall enough for the kit's floor items
  const cover = floorCover(a, env, style);
  if (cover !== null) assert.ok(cover >= 0.6, `${name} ${style} ${seed}: floor ${(cover * 100).toFixed(0)} % covered`);
  loads++;
}

// rule 5's ceiling amendment (Main 12-14): floor under a ceiling no item fits under counts as covered; a ceiling the
// small tier fits under does not, and the packer puts small items there
{
  const slot = { x0: -0.6, x1: 0.6, z0: -0.15, z1: 0.15, floor: 0, edge: 0.3 };
  for (const style of STOWAGE_KIT_STYLES) {
    const low = { ...slot, ceiling: [{ x0: -0.6, x1: 0.6, z0: -0.15, z1: 0.15, y: 0.05 }] };
    assert.ok(floorCover([], low, style) >= 1, `${style}: floor under a 5 cm ceiling counts as covered`);
    const fits = { ...slot, ceiling: [{ x0: -0.6, x1: 0.6, z0: -0.15, z1: 0.15, y: 0.2 }] };
    assert.equal(floorCover([], fits, style), 0, `${style}: floor under a 20 cm ceiling a small item fits under is floor to cover`);
    const load = packStowage(fits, style, 1, { rod: ROD });
    assert.deepEqual(violations(load, fits, style), [], `${style}: the 20 cm slot`);
    assert.ok(floorCover(load, fits, style) >= 0.6, `${style}: the load covers it (${(floorCover(load, fits, style) * 100).toFixed(0)} %)`);
    // a pocket shorter than every big floor item under that ceiling: only the small tier fills it
    const pocket = { x0: -0.19, x1: 0.19, z0: -0.15, z1: 0.15, floor: 0, edge: 0.3, ceiling: fits.ceiling };
    const inPocket = packStowage(pocket, style, 1, { rod: ROD });
    assert.deepEqual(violations(inPocket, pocket, style), [], `${style}: the pocket`);
    const smallIds = new Set(STOWAGE_KITS[style].small.map(([id]) => id));
    assert.ok(inPocket.some((p) => smallIds.has(p.item)), `${style}: small items stand in a 0.38 m pocket under a 20 cm ceiling`);
  }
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
  // the Zubr's rack under its dock: the same seeds packed without the ceiling put a load through it
  const dock = LIVED_IN_RACKS.t72b3_zubr[0];
  assert.ok(dock.ceiling?.length, 'the Zubr rack carries its dock ceiling');
  const through = SEEDS.flatMap((seed) => violations(packStowage({ ...dock, ceiling: undefined }, 'soviet', seed, { rod: ROD }), dock, 'soviet'));
  assert.ok(through.some((v) => v.includes('through a ceiling')), 'control: a load packed past the ceiling is caught');
}

// ---- rule 9: every item lies as a crew stows it, read from what is drawn ----
/** One item as drawn: each painted piece's vertices, turned and placed as the decor commits it. */
function drawnItem(p, style) {
  const pieces = [];
  const take = (geo) => {
    const pos = geo.getAttribute('position');
    const pts = [];
    for (let i = 0; i < pos.count; i++) pts.push(new THREE.Vector3().fromBufferAttribute(pos, i));
    pieces.push(pts);
  };
  const P = { detail: 1, rng: () => 0.5, paint: take, cloth: take, strap: take, cinch: take, burlap: take, steel: take,
    wood: take, trim: take, rubber: take, kit: take, lens: take, net: take, leaves: take };
  buildStowageKitItem(P, p.item, style, palette, { len: p.len, wide: p.wide, tall: p.tall, seed: p.seed });
  const m = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(0, p.yaw, 0)).setPosition(p.x, p.y, p.z);
  for (const pts of pieces) for (const v of pts) v.applyMatrix4(m);
  return { pieces, m };
}
/** The way out from the turret across the rail: the basket's centre's side of the frame's origin, across its long axis. */
function outward(env) {
  const alongX = Math.abs(env.x1 - env.x0) >= Math.abs(env.z1 - env.z0);
  const c = alongX ? (env.z0 + env.z1) / 2 : (env.x0 + env.x1) / 2;
  const s = c === 0 ? -1 : Math.sign(c);
  return { alongX, out: alongX ? [0, s] : [s, 0], rail: alongX ? [1, 0] : [0, 1] };
}
/** Every rule-9 failure of one packed load, and how many items carry a marked face (the rule's reach). */
function orientationFaults(placements, env, style) {
  const faults = [];
  let marked = 0;
  const { out, rail } = outward(env);
  for (const p of placements) {
    const { pieces, m } = drawnItem(p, style);
    const up = new THREE.Vector3(0, 1, 0).transformDirection(m);
    if (up.y < Math.cos(THREE.MathUtils.degToRad(1))) faults.push(`${p.item} is not upright (${up.toArray().map((v) => v.toFixed(2))})`);
    const all = pieces.flat();
    if (!all.length) continue;
    // the footprint's width across each heading: its narrowest is the item's short axis, its long axis 90 degrees on
    const width = (phi) => {
      const ux = Math.cos(phi), uz = Math.sin(phi);
      let lo = Infinity, hi = -Infinity;
      for (const v of all) { const d = v.x * ux + v.z * uz; if (d < lo) lo = d; if (d > hi) hi = d; }
      return hi - lo;
    };
    let shortPhi = 0, narrow = Infinity;
    for (let k = 0; k < 360; k++) { const phi = (k * Math.PI) / 360, w = width(phi); if (w < narrow) { narrow = w; shortPhi = phi; } }
    const longPhi = shortPhi + Math.PI / 2;
    if (width(longPhi) >= 1.15 * narrow) {
      const cosA = Math.abs(Math.cos(longPhi) * rail[0] + Math.sin(longPhi) * rail[1]);
      const off = THREE.MathUtils.radToDeg(Math.acos(Math.min(1, cosA)));
      if (off > 10) faults.push(`${p.item} lies ${off.toFixed(0)} deg across its rail`);
    }
    // the marked face: pieces whose centre stands off the item's centre across the rail, counted on each side
    const across = (v) => (v.x - p.x) * out[0] + (v.z - p.z) * out[1];
    const reach = Math.max(...all.map((v) => Math.abs(across(v))));
    let outSide = 0, inSide = 0;
    for (const pts of pieces) {
      const c = pts.reduce((sum, v) => sum + across(v), 0) / pts.length;
      if (c >= 0.35 * reach) outSide++;
      else if (c <= -0.35 * reach) inSide++;
    }
    if (p.hard && outSide !== inSide) {
      marked++;
      if (outSide < inSide) faults.push(`${p.item} faces the turret (${outSide} marks out, ${inSide} in)`);
    }
  }
  return { faults, marked };
}
let oriented = 0, markedItems = 0;
const pilotRacks = new Set(Object.entries(LIVED_IN_RACKS).flatMap(([id, racks]) => racks.map((_, i) => `${id}#${i}`)));
const misoriented = new Map();
for (const { name, env } of ENVELOPES) for (const style of STOWAGE_KIT_STYLES) for (const seed of SEEDS.slice(0, 2)) {
  const { faults, marked } = orientationFaults(packStowage(env, style, seed, { rod: ROD }), env, style);
  if (faults.length) misoriented.set(name, [...(misoriented.get(name) ?? []), ...faults.map((f) => `${style}/${seed} ${f}`)]);
  oriented++;
  markedItems += marked;
}
assert.equal(misoriented.size, 0, `rule 9: ${misoriented.size} of ${ENVELOPES.length} baskets pack items the wrong way:\n  ${
  [...misoriented].map(([name, f]) => `${name}: ${f.length} (${f.slice(0, 3).join('; ')})`).join('\n  ')}`);
assert.ok(markedItems >= oriented, `rule 9 reaches marked faces (${markedItems} marked items over ${oriented} loads)`);
assert.ok(pilotRacks.has('t72b3_zubr#0') && ENVELOPES.some((e) => e.name === 'flank-basket-left'), 'rule 9 covers the Zubr and both flanks');
// controls: the Zubr's load turned to face the turret, and one item turned across its rail, are caught
{
  const dock = LIVED_IN_RACKS.t72b3_zubr[0];
  const load = packStowage(dock, 'soviet', 1, { rod: ROD });
  const facingIn = load.map((p) => ({ ...p, yaw: p.yaw + Math.PI }));
  assert.ok(orientationFaults(facingIn, dock, 'soviet').faults.some((f) => f.includes('faces the turret')),
    'control: the Zubr load facing the turret is caught');
  const longOne = load.find((p) => p.len >= 1.3 * p.wide);
  assert.ok(longOne, 'control: the Zubr load has an elongated item');
  const across = load.map((p) => (p === longOne ? { ...p, yaw: p.yaw + Math.PI / 2 } : p));
  assert.ok(orientationFaults(across, dock, 'soviet').faults.some((f) => f.includes('across its rail')),
    'control: an item turned across its rail is caught');
  const flank = ENVELOPES.find((e) => e.name === 'flank-basket-left').env;
  const flankIn = packStowage(flank, 'us', 1, { rod: ROD }).map((p) => ({ ...p, yaw: p.yaw + Math.PI }));
  assert.ok(orientationFaults(flankIn, flank, 'us').faults.some((f) => f.includes('faces the turret')),
    'control: a flank load facing the turret is caught');
}

console.log(`stowagePacker.selftest: ${oriented} loads oriented (${markedItems} marked faces out); ${drawnChecked} item builds inside their reach; ${loads} loads over ${ENVELOPES.length} baskets x ${STOWAGE_KIT_STYLES.length} kits x ${SEEDS.length} seeds; controls caught`);
