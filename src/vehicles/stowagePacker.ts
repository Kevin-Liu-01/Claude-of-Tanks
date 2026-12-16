// stowagePacker.ts — the national stowage kit's vocabulary and the one packer that loads any published basket (lane
// stowage-kits-286). Kevin, 2026-12-14, on a turret rear basket of plain green cylinders and flat grey boxes: "should we
// totally customize and improve and make national versions for all of these rear basket primitives?" Main: yes, as one
// mechanism, not 185 hand edits: a nation-keyed item library (stowageKit.ts draws the items) and this seeded packer,
// which fills a basket's envelope (stowageRacks.ts StowageRack: footprint, floor, rails) with that nation's load.
//
// A leaf: plain numbers in, placements out (no three, no decor), so the decor layer, the census tool and the receipt
// read one source. Dimensions are the items' issue sizes in metres; `len` runs along the item's long axis, `wide`
// across it, `tall` up as it lies in a basket.

/** The kit a nation's crews load: its issue items, their colours and their packing. */
export type StowageKitStyle = 'us' | 'uk' | 'soviet' | 'german' | 'french' | 'israeli' | 'chinese' | 'south-african'
  | 'australian' | 'brazilian' | 'nato';

export const STOWAGE_KIT_STYLES: readonly StowageKitStyle[] = Object.freeze(
  ['us', 'uk', 'soviet', 'german', 'french', 'israeli', 'chinese', 'south-african', 'australian', 'brazilian', 'nato'] as const);

/** Every roster nation's kit, by its spec's nation field (Main 12-14: the map covers every roster nation, no fallback).
 *  Poland and Ukraine field Soviet-pattern kit on their T-72/T-80/T-84 lines; South Africa, Australia and Brazil load
 *  their own; Japan, Korea, the Nordic armies and Italy take the NATO-pattern kit. */
export const STOWAGE_KIT_NATION_STYLES: Readonly<Record<string, StowageKitStyle>> = Object.freeze({
  USSR: 'soviet', Russia: 'soviet', 'USSR/Russia': 'soviet', Ukraine: 'soviet', Poland: 'soviet',
  USA: 'us', UK: 'uk', Germany: 'german', France: 'french', Israel: 'israeli', China: 'chinese',
  'South Africa': 'south-african', Australia: 'australian', Brazil: 'brazilian',
  Sweden: 'nato', Denmark: 'nato', Italy: 'nato', Japan: 'nato', 'South Korea': 'nato',
});

/** The kit a vehicle of `nation` (its spec's nation field) loads. A nation missing from the map is an error, never a
 *  borrowed kit. */
export function stowageKitStyleFor(nation = ''): StowageKitStyle {
  const style = STOWAGE_KIT_NATION_STYLES[nation];
  if (!style) throw new Error(`stowage kit: nation "${nation}" has no style in STOWAGE_KIT_NATION_STYLES`);
  return style;
}

/** One stowage item at its issue size. `hard` items stand on the floor and carry others; soft ones lie on them. */
export interface StowageItemDef {
  readonly id: string;
  readonly len: number;
  readonly wide: number;
  readonly tall: number;
  readonly hard: boolean;
  /** A soft item may slump to this share of its height to fit under the load line. */
  readonly squash?: number;
  /** A long roll that may lie across the whole load (its `len` is scaled to the basket). */
  readonly roll?: boolean;
  /** How far its drawn hardware reaches past its issue size (handles, battens, latches, straps): along its length, across
   *  it and over its top (m). The packer spaces and stacks by size plus reach; stowagePacker.selftest measures it drawn. */
  readonly reach: readonly [number, number, number];
}

type Reach = readonly [number, number, number];
const NO_REACH: Reach = Object.freeze([0, 0, 0] as const);
const hard = (id: string, len: number, wide: number, tall: number, reach: Reach = NO_REACH): StowageItemDef =>
  Object.freeze({ id, len, wide, tall, hard: true, reach });
const soft = (id: string, len: number, wide: number, tall: number, squash = 0.6, reach: Reach = NO_REACH): StowageItemDef =>
  Object.freeze({ id, len, wide, tall, hard: false, squash, reach });
const roll = (id: string, len: number, radius: number, reach: Reach = NO_REACH, squash = 0.85): StowageItemDef =>
  Object.freeze({ id, len, wide: radius * 2, tall: radius * 2, hard: false, squash, roll: true, reach });

/** Every item the kit draws (stowageKit.ts has one builder per id). */
export const STOWAGE_ITEMS: Readonly<Record<string, StowageItemDef>> = Object.freeze({
  // fuel and water: the pressed 20 L can stands upright in a basket (345 x 165 x 470 mm)
  'nato-jerrycan': hard('nato-jerrycan', 0.345, 0.165, 0.47, [0.01, 0.025, 0.025]),
  'soviet-canister': hard('soviet-canister', 0.34, 0.165, 0.465, [0.01, 0.025, 0.055]),
  'us-water-can': hard('us-water-can', 0.36, 0.17, 0.46, [0.005, 0.015, 0.03]),
  // ammunition: the US M2A1 .50 can (305 x 155 x 191 mm) lies on its side; the Soviet 7.62 mm crate (two sealed tins)
  // 490 x 240 x 180; a UK-pattern H83 steel box 430 x 150 x 230
  'm2a1-can': hard('m2a1-can', 0.305, 0.155, 0.19, [0.035, 0.015, 0.01]),
  'wood-ammo-crate': hard('wood-ammo-crate', 0.49, 0.24, 0.18, [0.1, 0.02, 0.01]),
  'h83-box': hard('h83-box', 0.43, 0.15, 0.23, [0.045, 0.015, 0.005]),
  'nato-ammo-box': hard('nato-ammo-box', 0.34, 0.16, 0.2, [0.035, 0.015, 0.01]),
  // spares and tools: the Soviet steel ZIP box, a Chinese green-painted tool chest
  'zip-box': hard('zip-box', 0.56, 0.3, 0.22, [0.045, 0.03, 0.015]),
  'tool-chest': hard('tool-chest', 0.5, 0.26, 0.22, [0.045, 0.03, 0.015]),
  // rations: a US MRE case (420 x 260 x 250, two straps), a UK 24-hour ration box, a wooden crate of tins, a German EPa
  'mre-case': hard('mre-case', 0.42, 0.26, 0.25, [0.005, 0.005, 0.005]),
  'ration-box-uk': hard('ration-box-uk', 0.38, 0.28, 0.2, [0.005, 0.01, 0.005]),
  'ration-crate': hard('ration-crate', 0.45, 0.3, 0.2, [0.005, 0.02, 0.01]),
  'epa-carton': hard('epa-carton', 0.32, 0.22, 0.13, [0.005, 0.01, 0.005]),
  // a set of spare track links strapped together, lying flat
  'track-links': hard('track-links', 0.62, 0.3, 0.07, [0.005, 0.055, 0.005]),
  // a tow cable coiled flat (its eyes over the turns), and the pioneer shovel and pick strapped together
  'cable-coil': hard('cable-coil', 0.48, 0.48, 0.05, [0.06, 0.02, 0.01]),
  'pioneer-bundle': hard('pioneer-bundle', 0.95, 0.18, 0.06, [0.01, 0.02, 0.005]),
  // the small tier (Main 12-14: items 0.15-0.30 m long and at most 0.18 m tall, for the slots the big floor items leave:
  // a pocket beside a held case, the strip behind it, a shelf under a low ceiling). A sealed 7.62 mm zinc (the tin a
  // Soviet or Chinese crate carries two of) 260 x 120 x 150; the US M19A1 .30 can, the NATO 7.62 mm belt can, 279 x 95 x
  // 178; a one-day ration carton (an IRP, an MRE carton) 250 x 170 x 100; two 1 L canteens in their covers lying flat
  // side by side; a rolled poncho (the Soviet plash-palatka) tied twice
  'zinc-762': hard('zinc-762', 0.26, 0.12, 0.15, [0.005, 0.01, 0.01]),
  'm19a1-can': hard('m19a1-can', 0.279, 0.095, 0.178, [0.035, 0.012, 0.008]),
  'ration-pack': hard('ration-pack', 0.25, 0.17, 0.1, [0.005, 0.01, 0.005]),
  'canteen-pair': hard('canteen-pair', 0.27, 0.19, 0.08, [0.01, 0.03, 0]),
  'poncho-roll': soft('poncho-roll', 0.28, 0.12, 0.12, 0.8, [0.03, 0.02, 0.005]),
  // a filled sandbag (the crews' extra cover on the deck and in the basket)
  'sandbag': soft('sandbag', 0.46, 0.28, 0.13, 0.8, [0.04, 0.015, 0.015]),
  // crew bags: the US duffel and ALICE ruck, the UK bergen, the Soviet veshmeshok, the German Seesack
  'duffel': soft('duffel', 0.86, 0.32, 0.3, 0.6, [0.105, 0.045, 0.015]),
  'alice-ruck': soft('alice-ruck', 0.5, 0.36, 0.26, 0.6, [0.08, 0.125, 0.005]),
  'bergen': soft('bergen', 0.6, 0.36, 0.26, 0.6, [0.095, 0.125, 0.005]),
  // (its drawstring neck keeps its height as the sack squashes: the reach up covers it at the squash floor)
  'veshmeshok': soft('veshmeshok', 0.48, 0.34, 0.24, 0.6, [0.005, 0.025, 0.025]),
  'seesack': soft('seesack', 0.8, 0.3, 0.28, 0.6, [0.1, 0.035, 0.015]),
  'bedroll': soft('bedroll', 0.62, 0.22, 0.22, 0.8, [0.045, 0.02, 0.005]),
  // the long rolls across a full basket: a canvas tarp, a camouflage net bundle
  'tarp-roll': roll('tarp-roll', 1.2, 0.1, [0.005, 0.025, 0.005]),
  // (a rolled net keeps its girth: it rides only where it fits whole)
  'net-bundle': roll('net-bundle', 1.1, 0.13, [0.01, 0.12, 0.005], 1),
});

/** A nation's vocabulary: its floor items (hard), its small items (the slots the floor items leave), its top items
 *  (soft) and its long rolls, each with a weight. */
export interface StowageKitVocabulary {
  readonly floor: ReadonlyArray<readonly [string, number]>;
  readonly small: ReadonlyArray<readonly [string, number]>;
  readonly top: ReadonlyArray<readonly [string, number]>;
  readonly rolls: ReadonlyArray<readonly [string, number]>;
}

export const STOWAGE_KITS: Readonly<Record<StowageKitStyle, StowageKitVocabulary>> = Object.freeze({
  us: { floor: [['m2a1-can', 3], ['mre-case', 2], ['nato-jerrycan', 2], ['us-water-can', 1], ['track-links', 1], ['cable-coil', 1], ['pioneer-bundle', 1]],
    small: [['m19a1-can', 3], ['ration-pack', 2], ['canteen-pair', 2], ['poncho-roll', 1]],
    top: [['duffel', 2], ['alice-ruck', 2], ['bedroll', 1], ['sandbag', 1]], rolls: [['tarp-roll', 1], ['net-bundle', 1]] },
  uk: { floor: [['h83-box', 3], ['ration-box-uk', 2], ['nato-jerrycan', 2], ['track-links', 1], ['cable-coil', 1], ['pioneer-bundle', 1]],
    small: [['m19a1-can', 2], ['ration-pack', 2], ['canteen-pair', 2], ['poncho-roll', 1]],
    top: [['bergen', 3], ['duffel', 1], ['bedroll', 1], ['sandbag', 1]], rolls: [['net-bundle', 2], ['tarp-roll', 1]] },
  soviet: { floor: [['wood-ammo-crate', 3], ['zip-box', 2], ['soviet-canister', 2], ['ration-crate', 1], ['track-links', 1], ['cable-coil', 1], ['pioneer-bundle', 1]],
    small: [['zinc-762', 3], ['ration-pack', 2], ['canteen-pair', 2], ['poncho-roll', 2]],
    top: [['veshmeshok', 3], ['bedroll', 1], ['sandbag', 1]], rolls: [['tarp-roll', 2], ['net-bundle', 1]] },
  german: { floor: [['nato-ammo-box', 3], ['nato-jerrycan', 2], ['epa-carton', 2], ['track-links', 1], ['cable-coil', 1], ['pioneer-bundle', 1]],
    small: [['m19a1-can', 2], ['ration-pack', 2], ['canteen-pair', 2], ['poncho-roll', 1]],
    top: [['seesack', 2], ['bedroll', 1], ['alice-ruck', 1], ['sandbag', 1]], rolls: [['tarp-roll', 1], ['net-bundle', 1]] },
  french: { floor: [['nato-ammo-box', 3], ['nato-jerrycan', 2], ['epa-carton', 1], ['track-links', 1], ['cable-coil', 1], ['pioneer-bundle', 1]],
    small: [['m19a1-can', 2], ['ration-pack', 2], ['canteen-pair', 1], ['poncho-roll', 1]],
    top: [['duffel', 2], ['bedroll', 1], ['sandbag', 1]], rolls: [['tarp-roll', 1], ['net-bundle', 1]] },
  israeli: { floor: [['m2a1-can', 3], ['nato-jerrycan', 2], ['wood-ammo-crate', 1], ['track-links', 1], ['cable-coil', 1], ['pioneer-bundle', 1]],
    small: [['m19a1-can', 3], ['canteen-pair', 2], ['ration-pack', 1], ['poncho-roll', 1]],
    top: [['duffel', 2], ['bedroll', 2], ['sandbag', 1]], rolls: [['tarp-roll', 2]] },
  chinese: { floor: [['wood-ammo-crate', 2], ['tool-chest', 2], ['nato-jerrycan', 2], ['ration-crate', 1], ['track-links', 1], ['cable-coil', 1], ['pioneer-bundle', 1]],
    small: [['zinc-762', 3], ['ration-pack', 2], ['canteen-pair', 2], ['poncho-roll', 1]],
    top: [['duffel', 2], ['bedroll', 1], ['sandbag', 1]], rolls: [['tarp-roll', 2], ['net-bundle', 1]] },
  // South Africa: wooden ammunition crates, 24-hour ration cartons and steel jerrycans; nutria-brown bedrolls and packs
  'south-african': { floor: [['wood-ammo-crate', 2], ['ration-box-uk', 2], ['nato-jerrycan', 2], ['tool-chest', 1], ['track-links', 1], ['cable-coil', 1]],
    small: [['m19a1-can', 2], ['ration-pack', 2], ['canteen-pair', 2], ['poncho-roll', 2]],
    top: [['bergen', 2], ['bedroll', 2], ['sandbag', 1]], rolls: [['tarp-roll', 2]] },
  // Australia: CR1M ration cartons, M2A1 cans and jerrycans; packs and hootchie rolls over them
  australian: { floor: [['ration-box-uk', 3], ['m2a1-can', 2], ['nato-jerrycan', 2], ['us-water-can', 1], ['track-links', 1], ['pioneer-bundle', 1]],
    small: [['ration-pack', 3], ['m19a1-can', 2], ['canteen-pair', 2], ['poncho-roll', 2]],
    top: [['bergen', 2], ['alice-ruck', 1], ['bedroll', 1], ['sandbag', 1]], rolls: [['tarp-roll', 2], ['net-bundle', 1]] },
  // Brazil: NATO ammunition boxes and M2A1 cans from its Leopard and M60 lines; olive kit bags
  brazilian: { floor: [['nato-ammo-box', 2], ['m2a1-can', 2], ['nato-jerrycan', 2], ['mre-case', 1], ['track-links', 1], ['cable-coil', 1]],
    small: [['m19a1-can', 2], ['ration-pack', 2], ['canteen-pair', 2], ['poncho-roll', 1]],
    top: [['duffel', 3], ['alice-ruck', 1], ['sandbag', 1]], rolls: [['tarp-roll', 1], ['net-bundle', 2]] },
  nato: { floor: [['nato-ammo-box', 2], ['m2a1-can', 1], ['nato-jerrycan', 2], ['ration-box-uk', 1], ['track-links', 1], ['cable-coil', 1], ['pioneer-bundle', 1]],
    small: [['m19a1-can', 2], ['ration-pack', 2], ['canteen-pair', 2], ['poncho-roll', 1]],
    top: [['duffel', 2], ['alice-ruck', 1], ['bedroll', 1], ['sandbag', 1]], rolls: [['tarp-roll', 1], ['net-bundle', 1]] },
});

/** The basket the packer fills: stowageRacks.ts StowageRack's footprint, floor and rails, in its frame. */
/** Something the basket already holds (a case, a can row that stops shells): no floor item stands in its footprint, and a
 *  bag may rest on its top. Frame-local, like the envelope. */
export interface StowageKeepOut {
  readonly x0: number; readonly x1: number;
  readonly z0: number; readonly z1: number;
  readonly top: number;
  /** Nothing rests on it: a case lid under the basket's own top bars (the T-90SM/AM pattern, 286), whose top is bars a
   *  bag would sag through and a lid it would float over. */
  readonly bare?: boolean;
}
/** Something over the basket the load stays under (Kevin 12-14: the Zubr's drone dock stands on its rack's rails and the
 *  rack carries cargo under it): no item whose footprint meets it stands above `y`. Frame-local. */
export interface StowageCeiling {
  readonly x0: number; readonly x1: number;
  readonly z0: number; readonly z1: number;
  readonly y: number;
}
export interface StowageEnvelope {
  readonly x0: number; readonly x1: number;
  readonly z0: number; readonly z1: number;
  readonly floor: number; readonly edge: number;
  readonly keepOut?: readonly StowageKeepOut[];
  readonly ceiling?: readonly StowageCeiling[];
}

/** How high a full basket's load stands over its rails (m); stowageRacks.ts RACK_LOAD_HEAD re-exports it. */
export const STOWAGE_LOAD_HEAD = 0.35;

/** The pilot (Main, 2026-12-14: a few nations first, Kevin's look OK before the fleet): the vehicles whose basket loads
 *  are their national kit. Their builders leave the basket empty for it; every other vehicle is unchanged. */
export const STOWAGE_KIT_IDS: ReadonlySet<string> = new Set(['m1a2_abrams', 'chieftain_mk9', 'leo2a4', 't72b3_zubr',
  // the Russia/USSR batch (Main 12-14)
  't90sm_2013', 't90m', 't90m_proryv', 't90a_2004', 'bmpt_terminator2', 't14_armata', 't90ms_tagil',
  // Kevin's sheet-5 picks (12-14): the new kit over the old load
  't80uk', 't72b3m_bulat_m',
  // the USA batch (Main 12-15, the Bradleys' ruling (i)): the turret's stowageRack fitting carries the US kit
  'm2a2_bradley', 'm3a2_bradley', 'm3a3_bradley']);

export interface StowagePackOptions {
  /** Share of the long axis the floor layer fills (0..1). */
  readonly fill?: number;
  /** The frame's bar stock (m): loads keep this plus 1 cm off the footprint's edges. */
  readonly rod?: number;
  /** Whether a long roll may lie across the load. */
  readonly rolls?: boolean;
}

/** One item placed: its centre on the floor plane (x, z), its base (y), its yaw (about +Y; 0 = `len` along +X) and its
 *  drawn size (`tall` after any slump). `layer` 0 is the floor, 1 the bags on it, 2 the long roll. */
export interface StowagePlacement {
  readonly item: string;
  readonly x: number; readonly y: number; readonly z: number;
  readonly yaw: number;
  readonly len: number; readonly wide: number; readonly tall: number;
  readonly layer: 0 | 1 | 2;
  readonly hard: boolean;
  /** A per-item seed for the item's own detail draws (stowageKit.ts). */
  readonly seed: number;
}

/** mulberry32: the packer's own stream, so the same envelope, style and seed always pack the same load. */
function stream(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function pick(rng: () => number, list: ReadonlyArray<readonly [string, number]>): string {
  const total = list.reduce((sum, [, w]) => sum + w, 0);
  let roll = rng() * total;
  for (const [id, w] of list) if ((roll -= w) < 0) return id;
  return list[list.length - 1]![0];
}

/** How far an item's drawn hardware reaches past its size (none for a held load). */
export function itemReach(item: string): Reach {
  return STOWAGE_ITEMS[item]?.reach ?? NO_REACH;
}

/** An item's half extents on the floor plane at `yaw` (x, z), its hardware's reach included. */
export function placementHalfExtents(p: Pick<StowagePlacement, 'len' | 'wide' | 'yaw'> & { item?: string }): [number, number] {
  const [rl, rw] = p.item ? itemReach(p.item) : NO_REACH;
  const len = p.len + rl, wide = p.wide + rw;
  const c = Math.abs(Math.cos(p.yaw)), s = Math.abs(Math.sin(p.yaw));
  return [(len * c + wide * s) / 2, (len * s + wide * c) / 2];
}

/** The top of a placed item, its hardware's reach included. */
export function placementTop(p: Pick<StowagePlacement, 'item' | 'y' | 'tall'>): number {
  return p.y + p.tall + itemReach(p.item)[2];
}

/**
 * Pack a basket: the floor layer first (hard items in one or two rows along the basket's long axis, each turned so it
 * fits the depth, a seeded 1.5-4 cm gap between them), then the nation's bags laid on what stands under them, then one
 * long roll across a basket wider than 0.8 m. Everything keeps `rod` + 1 cm inside the footprint and stands under the
 * rails plus STOWAGE_LOAD_HEAD and under any ceiling it meets. Deterministic in (envelope, style, seed, options).
 */
export function packStowage(env: StowageEnvelope, style: StowageKitStyle, seed: number,
  options: StowagePackOptions = {}): StowagePlacement[] {
  const kit = STOWAGE_KITS[style];
  const rng = stream(seed);
  const rod = options.rod ?? 0.024, fill = Math.max(0, Math.min(1, options.fill ?? 0.85));
  const inset = rod + 0.01;
  const ux0 = Math.min(env.x0, env.x1) + inset, ux1 = Math.max(env.x0, env.x1) - inset;
  const uz0 = Math.min(env.z0, env.z1) + inset, uz1 = Math.max(env.z0, env.z1) - inset;
  const capY = env.edge + STOWAGE_LOAD_HEAD;
  /** The highest an item's top may stand over the footprint (x, z) +- (hx, hz): the load line, or a ceiling it meets. */
  const capAt = (x: number, z: number, hx: number, hz: number): number => (env.ceiling ?? []).reduce((cap, c) =>
    x + hx > Math.min(c.x0, c.x1) && x - hx < Math.max(c.x0, c.x1) && z + hz > Math.min(c.z0, c.z1) && z - hz < Math.max(c.z0, c.z1)
      ? Math.min(cap, c.y) : cap, capY);
  const out: StowagePlacement[] = [];
  // the basket's own contents, as rigid floor loads the packer stands nothing in and may lay bags on
  const held: StowagePlacement[] = (env.keepOut ?? []).map((k) => ({ item: 'keep-out', x: (k.x0 + k.x1) / 2, y: env.floor,
    z: (k.z0 + k.z1) / 2, yaw: 0, len: Math.abs(k.x1 - k.x0), wide: Math.abs(k.z1 - k.z0), tall: Math.max(0, k.top - env.floor),
    layer: 0, hard: true, seed: 0 }));
  /** Whether a footprint meets a keep-out nothing rests on. */
  const onBare = (x: number, z: number, hx: number, hz: number): boolean => (env.keepOut ?? []).some((k) => k.bare
    && x + hx > Math.min(k.x0, k.x1) && x - hx < Math.max(k.x0, k.x1) && z + hz > Math.min(k.z0, k.z1) && z - hz < Math.max(k.z0, k.z1));
  if (ux1 - ux0 < 0.12 || uz1 - uz0 < 0.1 || capY - env.floor < 0.1 || fill <= 0) return out;
  // the basket's long axis (a) and its depth (b): along X for a bustle basket, along Z for a flank one
  const alongX = ux1 - ux0 >= uz1 - uz0;
  const a0 = alongX ? ux0 : uz0, a1 = alongX ? ux1 : uz1, b0 = alongX ? uz0 : ux0, b1 = alongX ? uz1 : ux1;
  const depth = b1 - b0, span = a1 - a0;
  // every item lies as a crew stows it (Kevin 12-14 on the TTD's basket: "i feel like these kinds are facing the wrong
  // way??"): its long axis (+X, stowageKit.ts) along the rail, and its marked face (+Z: the stencil, label, hasp, lid
  // seam) out from the turret, on the side of the frame's origin the basket's centre stands, across its rail. Euler
  // (0, yaw, 0) turns +Z to (sin yaw, cos yaw); a basket on the frame's centre line faces aft.
  const outSide = alongX ? Math.sign((uz0 + uz1) / 2) || -1 : Math.sign((ux0 + ux1) / 2) || 1;
  const yawAlong = alongX ? (outSide > 0 ? 0 : Math.PI) : outSide * (Math.PI / 2);
  const toXZ = (a: number, b: number): [number, number] => (alongX ? [a, b] : [b, a]);
  const itemSeed = (): number => Math.floor(rng() * 0x7fffffff);

  // ---- layer 0: the floor in columns along the basket: one item across its depth, or a narrow pair front and back ----
  const floorItems: StowagePlacement[] = [];
  const standable = kit.floor.filter(([id]) => {
    const d = STOWAGE_ITEMS[id]!;
    return d.tall + d.reach[2] <= capY - env.floor;
  });
  /** How an item lies inside `bw` of depth and `room` along the basket: along it, its marks out (a tight fit drops the
   *  jitter); one that does not fit so is not stowed turned across. */
  const orient = (def: StowageItemDef, bw: number, room: number, jitter: number) => {
    for (const yaw of [yawAlong + jitter, yawAlong]) {
      const [hx, hz] = placementHalfExtents({ len: def.len, wide: def.wide, yaw, item: def.id });
      const ha = alongX ? hx : hz, hb = alongX ? hz : hx;
      if (2 * hb <= bw && 2 * ha <= room) return { def, yaw, ha, hb };
    }
    return null;
  };
  // (a held load's stretch counts toward the fill: the floor fills the free floor round it)
  let target = a0 + span * fill;
  let cursor = a0 + rng() * 0.03;
  for (let guard = 0; guard < 32 && cursor < target && standable.length; guard++) {
    const first = orient(STOWAGE_ITEMS[pick(rng, standable)]!, depth, a1 - cursor, (rng() - 0.5) * 0.06);
    if (!first) continue;
    const column = [first];
    // a narrow item leaves the back of the basket free: a second one stands behind it
    const rest = depth - 2 * first.hb - 0.02;
    for (let tries = 0; tries < 3 && rest > 0.12; tries++) {
      const second = orient(STOWAGE_ITEMS[pick(rng, standable)]!, rest, a1 - cursor, (rng() - 0.5) * 0.06);
      if (second) { column.push(second); break; }
    }
    const placed = column.map((c, k) => {
      const b = column.length === 1 ? (b0 + b1) / 2 + (rng() - 0.5) * Math.max(0, depth - 2 * c.hb) * 0.4
        : k === 0 ? b0 + c.hb : b1 - c.hb;
      const [x, z] = toXZ(cursor + c.ha, b);
      return { c, x, z };
    });
    // a held load in the way: the floor resumes past it
    const blocker = held.find((k) => placed.some(({ c, x, z }) => {
      const [hx, hz] = alongX ? [c.ha, c.hb] : [c.hb, c.ha];
      return Math.abs(k.x - x) < k.len / 2 + hx + 0.01 && Math.abs(k.z - z) < k.wide / 2 + hz + 0.01;
    }));
    if (blocker) {
      const past = (alongX ? blocker.x + blocker.len / 2 : blocker.z + blocker.wide / 2) + 0.015;
      if (past > cursor) target += past - cursor;
      cursor = Math.max(cursor + 0.02, past);
      continue;
    }
    // a column that would stand into a ceiling: the floor walks on past it
    if (placed.some(({ c, x, z }) => env.floor + c.def.tall + c.def.reach[2] > capAt(x, z, ...(alongX ? [c.ha, c.hb] : [c.hb, c.ha]) as [number, number]))) {
      cursor += 0.04;
      continue;
    }
    for (const { c, x, z } of placed) {
      floorItems.push({ item: c.def.id, x, y: env.floor, z, yaw: c.yaw, len: c.def.len, wide: c.def.wide, tall: c.def.tall,
        layer: 0, hard: true, seed: itemSeed() });
    }
    cursor += 2 * Math.max(...column.map((c) => c.ha)) + 0.015 + rng() * 0.025;
  }
  // ---- layer 0, the small tier (Main 12-14): the slots the big items leave (a pocket beside a held case, the strip behind
  // it, a shelf under a low ceiling) take the kit's small items, each along its rail, packed in from the low side of
  // each free stretch of depth. Its own stream, so the big items, the bags and the roll draw what they drew before. ----
  const small = kit.small.filter(([id]) => STOWAGE_ITEMS[id]!.tall + STOWAGE_ITEMS[id]!.reach[2] <= capY - env.floor);
  if (small.length) {
    const srng = stream((seed ^ 0x5a11c0de) >>> 0);
    const taken = [...held, ...floorItems].map((p) => {
      const [hx, hz] = placementHalfExtents(p);
      return { x0: p.x - hx, x1: p.x + hx, z0: p.z - hz, z1: p.z + hz };
    });
    const end = Math.min(a1, target);
    let at = a0 + srng() * 0.02;
    for (let guard = 0; guard < 800 && at < end - 0.1; guard++) {
      const chosen = pick(srng, small);
      const first = small.findIndex(([id]) => id === chosen);
      let placed = false;
      for (let k = 0; k < small.length && !placed; k++) {
        const def = STOWAGE_ITEMS[small[(first + k) % small.length]![0]]!;
        const [hx, hz] = placementHalfExtents({ len: def.len, wide: def.wide, yaw: yawAlong, item: def.id });
        const ha = alongX ? hx : hz, hb = alongX ? hz : hx;
        if (at + 2 * ha > a1) continue;
        // the depth free over this stretch: what stands in it, kept 1 cm off
        const blocks = taken.filter((t) => (alongX ? t.x1 > at - 0.01 && t.x0 < at + 2 * ha + 0.01 : t.z1 > at - 0.01 && t.z0 < at + 2 * ha + 0.01))
          .map((t) => (alongX ? [t.z0 - 0.01, t.z1 + 0.01] : [t.x0 - 0.01, t.x1 + 0.01]) as [number, number]).sort((p, q) => p[0] - q[0]);
        const gaps: Array<[number, number]> = [];
        let from = b0;
        for (const [s0, s1] of blocks) { if (s0 > from) gaps.push([from, s0]); from = Math.max(from, s1); }
        if (b1 > from) gaps.push([from, b1]);
        for (const [g0, g1] of gaps) {
          if (g1 - g0 < 2 * hb) continue;
          const [x, z] = toXZ(at + ha, g0 + hb);
          if (env.floor + def.tall + def.reach[2] > capAt(x, z, hx, hz)) continue;
          floorItems.push({ item: def.id, x, y: env.floor, z, yaw: yawAlong, len: def.len, wide: def.wide, tall: def.tall,
            layer: 0, hard: def.hard, seed: Math.floor(srng() * 0x7fffffff) });
          taken.push({ x0: x - hx, x1: x + hx, z0: z - hz, z1: z + hz });
          placed = true;
          break;
        }
      }
      if (!placed) at += 0.01;
    }
  }
  out.push(...floorItems);

  // ---- layer 1: the crew's bags along the load, each on what stands under it, strapped down under the load line ----
  const supportTop = (x: number, z: number, hx: number, hz: number, below: readonly StowagePlacement[]): number => {
    let top = env.floor;
    for (const p of below) {
      const [px, pz] = placementHalfExtents(p);
      if (Math.abs(p.x - x) < px + hx - 0.001 && Math.abs(p.z - z) < pz + hz - 0.001) top = Math.max(top, placementTop(p));
    }
    return top;
  };
  cursor = a0 + rng() * 0.05;
  for (let guard = 0; guard < 32 && cursor < a1 - 0.2; guard++) {
    const def = STOWAGE_ITEMS[pick(rng, kit.top)]!;
    const len = Math.min(def.len, span - def.reach[0]);
    let wide = Math.min(def.wide, depth - def.reach[1]);
    const bJitter = rng() - 0.5;
    let yaw = yawAlong + (rng() - 0.5) * 0.12;
    let [hx, hz] = placementHalfExtents({ len, wide, yaw, item: def.id });
    // a bag as deep as the basket lies square along it, pressed in to the depth there is
    if (2 * (alongX ? hz : hx) > depth) {
      yaw = yawAlong;
      wide = Math.min(wide, depth - def.reach[1] - 0.002);
      [hx, hz] = placementHalfExtents({ len, wide, yaw, item: def.id });
    }
    const ha = alongX ? hx : hz, hb = alongX ? hz : hx;
    if (2 * hb > depth || cursor + 2 * ha > a1) { cursor += 0.08; continue; }
    const a = cursor + ha;
    const b = Math.min(b1 - hb, Math.max(b0 + hb, (b0 + b1) / 2 + bJitter * Math.max(0, depth - 2 * hb) * 0.6));
    const [x, z] = toXZ(a, b);
    const base = supportTop(x, z, hx, hz, [...held, ...floorItems]);
    const tall = Math.min(def.tall, capAt(x, z, hx, hz) - base - def.reach[2]);
    // no room over what stands here (a tall case), or nothing to rest on (a bare lid): the bags go on past it
    if (tall < def.tall * (def.squash ?? 1) || onBare(x, z, hx, hz)) { cursor += 0.1; continue; }
    out.push({ item: def.id, x, y: base, z, yaw, len, wide, tall, layer: 1, hard: false, seed: itemSeed() });
    cursor = a + ha + 0.02 + rng() * 0.08;
  }

  // ---- layer 2: one long roll across a wide basket, on the highest load under it ----
  if (options.rolls !== false && span > 0.8 && kit.rolls.length) {
    const def = STOWAGE_ITEMS[pick(rng, kit.rolls)]!;
    const len = Math.min(def.len, span * (0.6 + rng() * 0.2)), wide = Math.min(def.wide, depth - def.reach[1]);
    const a = (a0 + a1) / 2 + (rng() - 0.5) * (span - len) * 0.5;
    const b = b0 + depth * (0.35 + rng() * 0.3);
    const yaw = yawAlong;
    const [hx, hz] = placementHalfExtents({ len, wide, yaw, item: def.id });
    const ha = alongX ? hx : hz, hb = alongX ? hz : hx;
    const [x, z] = toXZ(Math.min(a1 - ha, Math.max(a0 + ha, a)), Math.min(b1 - hb, Math.max(b0 + hb, b)));
    const base = supportTop(x, z, hx, hz, [...held, ...out]);
    const tall = Math.min(def.tall, capAt(x, z, hx, hz) - base - def.reach[2]);
    if (tall >= def.tall * (def.squash ?? 1) && !onBare(x, z, hx, hz)) {
      out.push({ item: def.id, x, y: base, z, yaw, len, wide, tall, layer: 2, hard: false, seed: itemSeed() });
    }
  }
  return out;
}

/** Every item id a style may draw. */
export function stowageKitVocabulary(style: StowageKitStyle): Set<string> {
  const kit = STOWAGE_KITS[style];
  return new Set([...kit.floor, ...kit.small, ...kit.top, ...kit.rolls].map(([id]) => id));
}
