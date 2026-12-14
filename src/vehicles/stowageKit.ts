// stowageKit.ts — the national stowage items a basket carries (lane stowage-kits-286; stowagePacker.ts lists them and
// packs them). Each item is drawn at its issue size in the piece frame the decor uses (origin on its support, +Y up),
// its long axis along +X, through an AccessoryPainter, so the decor merges it into its family draws with its own
// authored colour and builds its coarse level from the same call (detail 0: the same envelope, without the small
// hardware). No draws from the piece's stream: every variation comes from the placement's own seed.
//
// Kevin's 2026-12-14 screenshot read as plain green cylinders and flat grey boxes. Each item here carries the few
// silhouette details that name it at play distance: a can's handle comb and spout, a crate's end battens and rope
// grips, a case's lid lip and latches, a bag's straps, a roll's pinches and wound ends.
import {
  ammoCan, bag, bedroll, buildNetRoll, buildTarpRoll, duffel, jerrycan, mreCase, rucksack, seatedPainter,
  type AccessoryPainter, type EquipmentColours, type RGB,
} from './accessoryKits.ts';
import { block, hash01, moldedBox, place, roundBar, sweptTube, type FabricSpec } from './accessoryPrimitives.ts';
import { STOWAGE_ITEMS, type StowageKitStyle } from './stowagePacker.ts';

const near = (P: AccessoryPainter): boolean => P.detail === 1;
const shade = (rgb: RGB, k: number): RGB => [rgb[0] * k, rgb[1] * k, rgb[2] * k];

/** The kit's issue colours by style, over the decor's nation palette (EquipmentColours). */
interface KitColours {
  readonly can: RGB;
  readonly ammo: RGB;
  readonly steelBox: RGB;
  readonly crate: RGB;
  readonly crateBand: RGB;
  readonly board: RGB;
  readonly stencil: RGB;
  readonly fabric: RGB;
  readonly water: RGB;
}

const KIT_COLOURS: Readonly<Record<StowageKitStyle, Partial<KitColours>>> = Object.freeze({
  // US: olive drab cans with yellow stencils, coyote MRE board, tan plastic water cans
  us: { stencil: [0.62, 0.52, 0.14], water: [0.5, 0.43, 0.3] },
  // UK: bronze green steel, buff ration board, white stencils
  uk: { steelBox: [0.2, 0.23, 0.16], board: [0.5, 0.42, 0.29], stencil: [0.72, 0.72, 0.66] },
  // Soviet: green-painted ammunition crates with black stencils, grey-green ZIP boxes, khaki canvas
  soviet: { crate: [0.3, 0.33, 0.2], crateBand: [0.26, 0.28, 0.24], steelBox: [0.27, 0.3, 0.24], stencil: [0.08, 0.08, 0.07],
    fabric: [1.25, 1.18, 0.86] },
  german: { steelBox: [0.24, 0.26, 0.2], board: [0.36, 0.37, 0.24], stencil: [0.7, 0.7, 0.64] },
  french: {},
  israeli: { fabric: [1.4, 1.3, 1.05] },
  // China: pale unpainted pine crates with red stencils, green chests
  chinese: { crate: [0.56, 0.46, 0.3], crateBand: [0.24, 0.24, 0.22], stencil: [0.5, 0.12, 0.08], steelBox: [0.24, 0.29, 0.2] },
  nato: {},
});

function kitColours(style: StowageKitStyle, palette: EquipmentColours): KitColours {
  return {
    can: palette.fuelA, ammo: palette.ammoCase, steelBox: palette.ammoCase, crate: [0.5, 0.4, 0.26], crateBand: [0.22, 0.22, 0.2],
    board: [0.47, 0.37, 0.235], stencil: [0.66, 0.6, 0.3], fabric: [1, 1, 1], water: palette.waterA,
    ...KIT_COLOURS[style],
  };
}

/** A stencil panel on a face at x (local), its plane facing +Z at `z`. */
function stencil(P: AccessoryPainter, x: number, y: number, z: number, w: number, h: number, rgb: RGB): void {
  if (near(P)) P.paint(place(block(w, h, 0.003), x, y, z), rgb, 0.12);
}

/** End handles: a folding steel bail on each end face (±X). */
function endBails(P: AccessoryPainter, len: number, y: number, span: number): void {
  if (!near(P)) return;
  for (const s of [-1, 1]) {
    const x = s * (len / 2 + 0.012);
    P.steel(sweptTube([[x - s * 0.01, y, -span / 2], [x, y - 0.03, -span * 0.35], [x, y - 0.03, span * 0.35],
      [x - s * 0.01, y, span / 2]], 0.006, 4, 6), 0.5);
  }
}

// ---- fuel and water ----

/** The NATO pressed 20 L can (accessoryKits jerrycan) standing in the basket, its broad faces along the long axis. */
function natoJerrycan(P: AccessoryPainter, c: KitColours): void {
  jerrycan(seatedPainter(P, 0, 0, 0, Math.PI / 2), 0, c.can, 1, 0);
}

/**
 * The Soviet and Warsaw Pact 20 L canister: the same pressed envelope, but its broad faces carry a raised rectangular
 * panel in place of the X, the filler sits at the centre of the top under one wide bridge handle, and a welded seam
 * band runs all round its edge.
 */
function sovietCanister(P: AccessoryPainter, c: KitColours): void {
  const len = 0.34, t = 0.165, h = 0.44;
  P.paint(place(moldedBox(len, h, t, 0.018, near(P) ? 1 : 0, 0.01), 0, h / 2, 0), c.can, 0.28);
  P.paint(place(moldedBox(len + 0.008, h + 0.008, 0.012, 0, 0, 0.003), 0, h / 2, 0), shade(c.can, 0.9), 0.3);   // seam band
  if (near(P)) {
    for (const s of [-1, 1]) P.paint(place(moldedBox(len * 0.62, h * 0.56, 0.012, 0.01, 1, 0.004), 0, h * 0.46, s * (t / 2 + 0.004)),
      shade(c.can, 1.08), 0.25);                                                                                  // raised panels
    P.paint(place(block(0.05, 0.026, 0.05), 0, h + 0.013, 0), shade(c.can, 0.82), 0.3);                             // filler neck
    P.steel(sweptTube([[-0.14, h - 0.004, 0], [-0.12, h + 0.05, 0], [0.12, h + 0.05, 0], [0.14, h - 0.004, 0]], 0.009, 4, 6), 0.45);
  } else {
    P.paint(place(block(0.26, 0.04, 0.03), 0, h + 0.02, 0), shade(c.can, 0.9), 0.3);
  }
}

/** The US 20 L plastic water can: a moulded body in tan, a grip slot through its top, the spout cap and a vent cap. */
function usWaterCan(P: AccessoryPainter, c: KitColours): void {
  const len = 0.36, t = 0.17, h = 0.44;
  P.paint(place(moldedBox(len, h, t, 0.035, near(P) ? 1 : 0, 0.02), 0, h / 2, 0), c.water, 0.26);
  P.paint(place(moldedBox(len * 0.56, 0.05, t * 0.5, 0.02, near(P) ? 1 : 0, 0.01), -len * 0.08, h + 0.02, 0), shade(c.water, 0.96), 0.3);
  if (!near(P)) return;
  for (const x of [len * 0.36, -len * 0.42]) P.paint(place(block(0.05, 0.035, 0.05), x, h + 0.016, 0), shade(c.water, 0.7), 0.25);
  for (const s of [-1, 1]) for (const x of [-0.1, 0, 0.1]) P.paint(place(block(0.014, h * 0.6, 0.006), x, h * 0.45, s * (t / 2 + 0.002)),
    shade(c.water, 1.05), 0.25);                                                                                    // moulded ribs
}

// ---- ammunition ----

/** The US M2A1 .50 can lying on its base: accessoryKits ammoCan and the yellow stencil on its long face. */
function m2a1Can(P: AccessoryPainter, c: KitColours): void {
  // the folded handle is painted with the can (as issued), not bare steel: a lone steel bucket for one handle would be
  // a draw of its own on a load that carries no other bare steel
  const steel: AccessoryPainter['steel'] = (g, tone) => P.paint(g, shade(c.ammo, 0.8), tone);
  const painted: AccessoryPainter = Object.assign(Object.create(P), { steel });
  ammoCan(painted, 0.305, 0.155, 0.19, c.ammo);
  stencil(P, -0.03, 0.09, 0.08, 0.16, 0.022, c.stencil);
}

/** A NATO-pattern steel ammunition box: as the M2A1, with the latch across the lid and the stencil in pale paint. */
function natoAmmoBox(P: AccessoryPainter, c: KitColours): void {
  ammoCan(P, 0.34, 0.16, 0.2, c.steelBox);
  stencil(P, 0.02, 0.1, 0.082, 0.18, 0.03, c.stencil);
}

/**
 * The UK-pattern H83 steel box: a deep body under a shallow lid whose lip overhangs it, a clamp lever on each end and
 * a carry bail over each lever, its contents stencilled in white on the long face.
 */
function h83Box(P: AccessoryPainter, c: KitColours): void {
  const len = 0.43, d = 0.15, h = 0.23, lid = 0.045;
  P.paint(place(moldedBox(len, h - lid, d, 0.008, near(P) ? 1 : 0, 0.004), 0, (h - lid) / 2, 0), c.steelBox, 0.3);
  P.paint(place(moldedBox(len + 0.012, lid, d + 0.012, 0.006, near(P) ? 1 : 0, 0.004), 0, h - lid / 2, 0), shade(c.steelBox, 1.07), 0.24);
  if (!near(P)) return;
  for (const s of [-1, 1]) P.paint(place(block(0.014, 0.09, 0.05), s * (len / 2 + 0.008), h - lid - 0.02, 0), shade(c.steelBox, 0.82), 0.3);
  endBails(P, len, h - 0.02, 0.09);
  stencil(P, -0.04, (h - lid) * 0.55, d / 2 + 0.002, 0.2, 0.04, c.stencil);
}

/**
 * A wooden ammunition crate (Soviet 7.62 mm pattern, two sealed tins inside): a nailed box of planks with a lid seam,
 * an end batten across each end, a rope grip through each batten, two steel bands round the body and a stencil.
 */
function woodCrate(P: AccessoryPainter, c: KitColours, len = 0.49, d = 0.24, h = 0.18, rope = true): void {
  P.wood(place(moldedBox(len, h, d, 0.006, near(P) ? 1 : 0, 0.004), 0, h / 2, 0), 0.8, c.crate);
  for (const s of [-1, 1]) P.wood(place(moldedBox(0.045, h + 0.012, d + 0.014, 0.004, near(P) ? 1 : 0, 0.003),
    s * (len / 2 - 0.035), h / 2, 0), 0.62, c.crate);
  if (!near(P)) return;
  P.wood(place(block(len - 0.11, 0.004, 0.006), 0, h * 0.72, d / 2 + 0.001), 0.45, c.crate);                     // lid seam
  for (const z of [-0.22, 0.22]) P.steel(place(block(0.018, h + 0.006, d + 0.008), z * len, h / 2, 0), 0.4);        // bands
  if (rope) for (const s of [-1, 1]) {
    const x = s * (len / 2 + 0.008);
    P.burlap(sweptTube([[x, h * 0.66, -0.06], [x + s * 0.03, h * 0.5, -0.035], [x + s * 0.03, h * 0.5, 0.035],
      [x, h * 0.66, 0.06]], 0.008, 4, 6), 0.9);
  }
  stencil(P, -0.06, h * 0.45, d / 2 + 0.003, 0.17, 0.05, c.stencil);
}

/** A crate of tinned rations: a squarer nailed crate, three planks showing on its face, no rope grips. */
function rationCrate(P: AccessoryPainter, c: KitColours): void {
  const len = 0.45, d = 0.3, h = 0.2;
  woodCrate(P, c, len, d, h, false);
  if (near(P)) for (const y of [h / 3, (2 * h) / 3]) P.wood(place(block(len - 0.1, 0.003, 0.004), 0, y, d / 2 + 0.001), 0.5, c.crate);
}

/** A steel spares (ZIP) box: a long box with a ribbed lid, a hasp on the front and a handle on each end. */
function zipBox(P: AccessoryPainter, c: KitColours, len = 0.56, d = 0.3, h = 0.22): void {
  P.paint(place(moldedBox(len, h * 0.82, d, 0.006, near(P) ? 1 : 0, 0.004), 0, h * 0.41, 0), c.steelBox, 0.3);
  P.paint(place(moldedBox(len + 0.01, h * 0.18, d + 0.01, 0.006, near(P) ? 1 : 0, 0.004), 0, h * 0.91, 0), shade(c.steelBox, 1.06), 0.24);
  if (!near(P)) return;
  for (const x of [-0.3, 0, 0.3]) P.paint(place(block(0.025, 0.012, d * 0.9), x * len, h + 0.006, 0), shade(c.steelBox, 1.1), 0.25);
  P.steel(place(block(0.04, 0.06, 0.012), 0, h * 0.76, d / 2 + 0.008), 0.45);                                     // hasp
  endBails(P, len, h * 0.78, 0.12);
}

// ---- rations ----

/** The UK 24-hour ration box: buff board, taped seams and a white label. */
function ukRationBox(P: AccessoryPainter, c: KitColours): void {
  const len = 0.38, d = 0.28, h = 0.2;
  P.paint(place(moldedBox(len, h, d, 0.006, near(P) ? 1 : 0, 0.004), 0, h / 2, 0), c.board, 0.3);
  if (!near(P)) return;
  P.paint(place(block(len + 0.002, 0.003, 0.06), 0, h + 0.0015, 0), shade(c.board, 1.15), 0.2);
  P.paint(place(block(0.14, 0.07, 0.003), 0.05, h * 0.55, d / 2 + 0.0015), [0.78, 0.77, 0.7], 0.12);
}

/** A German EPa carton: a small olive board carton, its flap seam and a pale label. */
function epaCarton(P: AccessoryPainter, c: KitColours): void {
  const len = 0.32, d = 0.22, h = 0.13;
  P.paint(place(moldedBox(len, h, d, 0.005, near(P) ? 1 : 0, 0.003), 0, h / 2, 0), c.board, 0.3);
  if (!near(P)) return;
  P.paint(place(block(len + 0.002, 0.003, 0.012), 0, h + 0.0015, 0), shade(c.board, 0.85), 0.2);
  P.paint(place(block(0.1, 0.05, 0.003), -0.06, h * 0.5, d / 2 + 0.0015), [0.72, 0.7, 0.6], 0.12);
}

// ---- track links ----

/**
 * Two spare track links pinned together and lying flat: each shoe a plate with a raised grouser across it, the pin
 * bosses down both edges and the end connectors, and a webbing tie round the pair.
 */
function trackLinks(P: AccessoryPainter): void {
  const w = 0.62, pitch = 0.15, t = 0.04;
  for (const k of [-0.5, 0.5]) {
    const z = k * pitch;
    P.steel(place(moldedBox(w * 0.84, t, pitch * 0.94, 0.006, near(P) ? 1 : 0, 0.004), 0, t / 2, z), 0.42);
    P.steel(place(block(w * 0.8, 0.026, 0.03), 0, t + 0.013, z), 0.38);                                              // grouser
    if (near(P)) for (const s of [-1, 1]) {
      P.steel(roundBar([s * w * 0.42, t * 0.5, z - pitch * 0.47], [s * w * 0.42, t * 0.5, z + pitch * 0.47], 0.018, 6), 0.34);
      P.steel(place(block(0.05, 0.05, 0.05), s * (w / 2 - 0.025), t * 0.55, z + pitch / 2), 0.3);                    // connector
    }
  }
  if (near(P)) P.strap(place(block(0.03, t + 0.034, pitch * 2 + 0.01), w * 0.18, (t + 0.03) / 2, 0), 0.5);
}

// ---- crew bags ----

/** The Soviet veshmeshok: a drawstring sack lying down, its neck gathered at one end, its shoulder strap looped over it. */
function veshmeshok(P: AccessoryPainter, len: number, wide: number, tall: number, seed: number, c: KitColours): void {
  const n = (k: number): number => hash01(seed, 0x7e5, k);
  const spec: FabricSpec = { len, hw: wide / 2, hh: tall / 2, exponent: 2.4, endScale: 0.3 + 0.1 * n(0), endLength: 0.22,
    flatten: 0.34 + 0.1 * n(1), wrinkle: 0.07, seg: 10, stations: 5, cinch: [len * 0.36], cinchDepth: 0.4, seed };
  const { top } = bag(P, spec, [0, 0, 0], 0, 0.7 + 0.1 * n(2), c.fabric, 0.5, (n(3) - 0.5) * 0.3);
  if (!near(P)) return;
  // the shoulder strap from the neck back over the sack to its base
  P.strap(sweptTube([[len * 0.36, top * 0.7, 0], [len * 0.1, top + 0.012, wide * 0.18], [-len * 0.3, top * 0.92, wide * 0.22],
    [-len * 0.46, top * 0.35, wide * 0.1]], 0.008, 4, 8), 0.5);
}

/** The UK bergen lying on its back: a rucksack with its two big side pouches, in olive. */
function bergen(P: AccessoryPainter, len: number, wide: number, tall: number, seed: number, c: KitColours): void {
  rucksack(P, wide, len, tall, [0, 0, 0], 0, 0.62, seed, shade(c.fabric, 0.92));
}

/**
 * Draw one stowage item (STOWAGE_ITEMS id) in the piece frame, at the size its placement gives (a roll's length and a
 * slumped bag's height follow the basket). `seed` varies the item; `style` picks its colours.
 */
export function buildStowageKitItem(P: AccessoryPainter, item: string, style: StowageKitStyle, palette: EquipmentColours,
  size: { len?: number; wide?: number; tall?: number; seed?: number } = {}): void {
  const def = STOWAGE_ITEMS[item];
  if (!def) throw new Error(`stowageKit: unknown item ${item}`);
  const c = kitColours(style, palette);
  const len = size.len ?? def.len, wide = size.wide ?? def.wide, tall = size.tall ?? def.tall, seed = size.seed ?? 1;
  switch (item) {
  case 'nato-jerrycan': return natoJerrycan(P, c);
  case 'soviet-canister': return sovietCanister(P, c);
  case 'us-water-can': return usWaterCan(P, c);
  case 'm2a1-can': return m2a1Can(P, c);
  case 'nato-ammo-box': return natoAmmoBox(P, c);
  case 'h83-box': return h83Box(P, c);
  case 'wood-ammo-crate': return woodCrate(P, c);
  case 'ration-crate': return rationCrate(P, c);
  case 'zip-box': return zipBox(P, c);
  case 'tool-chest': return zipBox(P, c, 0.5, 0.26, 0.22);
  case 'mre-case': return mreCase(P, 0.94 + hash01(seed, 3) * 0.12);
  case 'ration-box-uk': return ukRationBox(P, c);
  case 'epa-carton': return epaCarton(P, c);
  case 'track-links': return trackLinks(P);
  case 'duffel': case 'seesack':
    return duffel(P, len, Math.min(wide, tall) / 2, [0, 0, 0], 0, 0.66, seed, item === 'seesack' ? shade(c.fabric, 0.9) : undefined);
  case 'alice-ruck': return rucksack(P, wide, len, tall, [0, 0, 0], 0, 0.62, seed);
  case 'bergen': return bergen(P, len, wide, tall, seed, c);
  case 'veshmeshok': return veshmeshok(P, len, wide, tall, seed, c);
  case 'bedroll': return bedroll(P, len, tall / 2, [0, 0, 0], 0, 0.66, seed);
  case 'tarp-roll': return buildTarpRoll(P, len, tall / 2, 0.7, seed);
  case 'net-bundle': return buildNetRoll(P, len, 0.75, seed);
  default: throw new Error(`stowageKit: no builder for ${item}`);
  }
}

