// src/world/sourcedTextures.ts — sourced CC0 PBR texture hookup (ambientCG /
// Poly Haven sets committed under public/textures/, see docs/ATTRIBUTION.md).
//
// Deep-hunt integration 2026-07: the terrain splat layers and the village
// building materials can be fed from downloaded PBR sets instead of the
// procedural canvas painters. Any image that fails to load simply leaves the
// procedural texture in place. Swaps keep the existing THREE.CanvasTexture
// object, so materials/uniform bindings and source-readiness ownership stay
// unchanged. Immutable building data may share a Source, never a UV owner.
//
// Contract notes:
// - terrain splat albedo packs ROUGHNESS IN ALPHA (terrain.js splat shader);
//   composeAlbedo honors that via opts.roughInAlpha.
// - terrain still multiplies AO into albedo because its splat shader owns the
//   material response; building props receive a separate packed AO/roughness
//   surface map (R=AO, G=roughness) for MeshStandardMaterial.

import * as THREE from 'three';
// MOBILE r1: central tier texture scale — the sourced photo-set composites
// below were the largest world textures left on the mobile tier (7-10 live
// 1024² albedo+normal canvases ≈ 40-70 MB). Desktop sizes are unchanged.
import { terrainTextureTier, texSize } from '../engine/quality.ts';
import type { SourcedTextureResult } from './sourcedTextureReceipt.ts';
import { composeAlbedoPixels, composeSurfacePixels, type SourcedComposeOptions } from './sourcedTextureComposer.ts';
import {
  canComposeSourcedTextureInWorker, sourceFileBitmap, tryComposeSourcedTexture,
} from './sourcedTextureCompositionClient.ts';
import { replaceSourcedBuildingDataImage } from './sourcedBuildingDataSource.ts';
import * as detMath from '../sim/detMath.ts';

/**
 * (texture-diet-277; building-tex-diet-277) a photo set: three WebPs per quality tier under its directory, AO and roughness
 * packed in one ORM map.
 */
interface TieredTextureSet {
  tiered: string;
  dir: string;
}

/** The files a set's photos load from: its tier's colour, normal and packed ORM (occlusion R, roughness G). */
interface SetFiles {
  color: string;
  normal: string;
  orm: string;
}

type LayerKey = 'G' | 'D' | 'R' | 'M';
type BuildingBucket = 'plaster' | 'wood';
type Tint = readonly [number, number, number];

type ComposeOptions = SourcedComposeOptions;

interface TerrainPlanOptions extends ComposeOptions {
  set: keyof typeof SETS;
}

type TerrainPlanEntry = keyof typeof SETS | TerrainPlanOptions | null;
type TerrainPlan = Partial<Record<LayerKey, TerrainPlanEntry>>;

interface TextureLayer {
  albedo: THREE.Texture;
  normal: THREE.Texture;
  surface?: THREE.Texture;
}

interface CompositeCacheEntry {
  setKey: keyof typeof SETS;
  roughMul: number;
  size: number;
  canvas: HTMLCanvasElement;
  surface: HTMLCanvasElement | null;
}

interface NormalCacheEntry {
  size: number;
  canvas: HTMLCanvasElement;
}

type BuildingTint = Tint | Pick<ComposeOptions, 'tint' | 'desat' | 'lift'>;

function isTint(value: BuildingTint): value is Tint {
  return Array.isArray(value);
}

const TT = '/textures/terrain';
const TB = '/textures/buildings';

// (texture-diet-277; building-tex-diet-277) every set: tools/terrain-texture-tiers.mjs writes
// <dir>/<tier>/<base>_{Color,NormalGL,ORM}.webp from the CC0 1K JPGs beside them (the generator's sources, dropped from
// dist/); the running preset picks the tier (engine/quality.ts terrainTextureTier), and only that tier is fetched. A
// running battle's terrain re-sources on a tier change (terrain.ts); the buildings and boulders take it on the next battlefield
const tiered = (base: string): TieredTextureSet => ({ tiered: base, dir: TT });
const tieredBuilding = (base: string): TieredTextureSet => ({ tiered: base, dir: TB });

/** A set's files under the running texture tier. */
function setFiles(set: TieredTextureSet): SetFiles {
  const at = `${set.dir}/${terrainTextureTier()}/${set.tiered}`;
  return { color: `${at}_Color.webp`, normal: `${at}_NormalGL.webp`, orm: `${at}_ORM.webp` };
}

const SETS = {
  // (look-288) thin turf with twigs, dead grass and bare patches, and stony earth: graded near the linear means of the
  // lawn and the stubble soil they replaced (about 0.136 / 0.170 / 0.062 and 0.296 / 0.220 / 0.139); the turf's own
  // occlusion is far deeper than the lawn's, which SET_GAIN gives back
  grass: tiered('forrest_ground_01'),
  dryGrass: tiered('withered_grass'),
  dirt: tiered('forest_ground_04'),
  sand: tiered('Ground093C'),
  snow: tiered('Snow010A'),
  // (look-288) a fractured grey rock face and bedded sandstone, both graded (docs/ATTRIBUTION.md): linear means about
  // 0.122 / 0.115 / 0.105 and 0.30 / 0.215 / 0.14
  rock: tiered('rock_face_03'),
  cliff: tiered('cliff_side'),
  cobble: tiered('PavingStones046'),
  // (facades lane, 2026-10-06; wave 174 read the ksar walls' tile as "carved, pharaonic-looking glyphs") Plaster 007's
  // normal map with its rows of blocky losses taken out — a first-party derivative (docs/ATTRIBUTION.md): the trowel
  // undulation and the fine grain kept, the losses' relief replaced by the tile's own quiet grain, their long joint
  // lines and broad bumps flattened; the losses a wall shows are the kits' own (house.ts spallRender)
  // (facades lane: the normal map without the rows of blocky losses, 2026-10-06; the colour map with its broad blotching
  // mostly out and its chroma pulled to the tile's mean, 2026-10-07, wave 199's "uniformly blotchy render": first-party
  // derivatives, docs/ATTRIBUTION.md). The tiers' Plaster007 Color and NormalGL are encoded from those two derivatives.
  plaster: tieredBuilding('Plaster007'),
  wood: tieredBuilding('Planks023A'),
  // (building-tex-diet-278; Kevin 2026-11-25) the roof tiles and brick sets are retired: every battlefield's regional kit
  // paints its own roofs and masonry and opts into the sourced plaster and timber only (props.ts)
} satisfies Record<string, TieredTextureSet>;

// Per-map terrain layer plan (null = keep procedural layer). M (mud/marsh)
// stays procedural everywhere: its puddle/ice gloss response is authored into
// the procedural roughness field and drives uMarshGloss.
// Entries may be a set key or { set, tint, roughMul, desat, lift }: tint multiplies the
// albedo (the dirt photo is a warm brown — desaturated toward earth brown
// so dirt roads stop glowing against the graded grass), roughMul raises the
// packed roughness floor so sourced sets never reintroduce specular sheen.
// (look-288) no temperate map's soil row tints the dirt photo under 0.88 at its brightest channel, a cinder, ash or snow
// map's under 0.80: Kevin's "ground patterns are too black" (2026-09-23), and dry earth reflects a fifth to a third
const TERRAIN_PLAN = {
  moon: {
    // terrain v3 (2026-10-02, the baseline census: "the regolith reads as snow"): regolith is a dark, faintly warm grey
    // (albedo ~0.12, so mid-grey under the lunar sun), not the cool near-white the sand set carried at .71–.77
    G: { set: 'sand', desat: 1, tint: [.44,.43,.41], roughMul: 1.3 },
    D: { set: 'sand', desat: 1, tint: [.37,.36,.35], roughMul: 1.3 },
    R: { set: 'rock', desat: 1, tint: [.66,.65,.64], roughMul: 1.2 }, M: null, // the slopes are the same regolith, not pale rock
  },
  verdant: {
    // 2026-09-12 visual restoration: the untinted photo grass rendered the
    // Verdant fields ~20 % brighter and yellower than the 1049e4e meadow
    // (field pixels 124 vs 101); a cool, slightly darker tint returns the
    // deeper green the reference carried under the same sky.
    // (tex-289) a step greener than the lawn's 0.86/0.91/0.80: the soil round it is no longer black, so the sward carries the green
    G: { set: 'grass', tint: [0.81, 0.94, 0.72], roughMul: 1.25 },
    // ground lane (wave 79: "the soil is mostly pale and sandy, where these places call for black chernozem
    // (Prokhorovka)"): the dirt photo's orange-tan (linear mean 0.22 / 0.14 / 0.07) half greyed and darkened to the
    // black earth's dark brown (~0.084 / 0.057 / 0.042, luminance ~0.06; the plough's 0.03–0.06 under it; hold 27: at
    // 0.42 / 0.40 / 0.42 it read a cool blue-black, chernozem is a warm one)
    D: { set: 'dirt', desat: 0.68, tint: [0.88, 0.80, 0.71], roughMul: 1.3 },
    R: 'rock', M: null,
  },
  // ground lane (2026-10-07, wave 251's Orchard bird: the lawn "mottled with dark blotches the size of houses"; "the Chouf
  // in summer isn't uniformly green"): Orchard Valley borrowed Verdant's palette, and with it the black earth under every
  // worn patch. Its own row: Verdant's grass; the dirt photo a third greyed and warmed to the Chouf's dry, stony soil
  // (linear ~0.17 / 0.13 / 0.095 — a warm dusty brown, its pebbles the photo's own; the first cut's 0.19 / 0.15 / 0.11
  // turned the village's yards to pale patches from the bird); the rock the plain rock photo (the map's
  // sourcedTint R makes it the cream limestone, as on Verdant's row)
  orchard: {
    G: { set: 'grass', tint: [0.86, 0.91, 0.80], roughMul: 1.25 },
    D: { set: 'dirt', desat: 0.40, tint: [0.86, 0.88, 0.88], roughMul: 1.3 },
    R: 'rock', M: null,
  },
  // ground lane (2026-10-07, wave 248, Tidegate Polders: the plough "jet-black, like cinder or asphalt", the banks "near-black,
  // textureless slabs at the water's edge", the lanes "a uniform near-black tar strip" — all three were Verdant's black
  // earth, which the polders borrowed with Verdant's palette): the Scheldt polders' marine clay. The dirt photo greyed by
  // two thirds and tinted to a cool grey-brown (linear ~0.13 / 0.115 / 0.092, luminance ~0.115: twice the chernozem's),
  // so the turned clay, the banks' mud and the clay lanes read as clay; the grass and the rock are Verdant's
  polders: {
    G: { set: 'grass', tint: [0.86, 0.91, 0.80], roughMul: 1.25 },
    D: { set: 'dirt', desat: 0.65, tint: [0.83, 0.88, 0.84], roughMul: 1.3 },
    R: 'rock', M: null,
  },
  desert: {
    // G was 'dryGrass' (withered_grass photo set): its dense dark straw
    // mottle covered ~80% of the map and read as baked film-grain speckle
    // across every establishing shot. Sand-on-sand instead — the light base
    // is the open desert floor, the darker/warmer D variant shows through on
    // worn patches, and the ripple normals carry the surface character.
    // r7: sand albedo -7% — pairs with the desert.js sun drop (4.9 -> 4.15,
    // lighting r4) to pull the blown-out center valley off the tonemap
    // shoulder without going muddy
    // terrain_environment r3: another -8% — NOTE the desert.js grassTone cap
    // only reaches the procedural fallback; THIS tint is the real albedo of
    // the sourced Ground093C sand that renders. Pairs with the desert.js sun
    // 3.55 -> 3.30 + fog cut so the establishing midfield keeps texture.
    G: { set: 'sand', tint: [0.88, 0.845, 0.78], roughMul: 1.2 },
    // round 47 (2026-09-23): the worn variant sits a step closer to the floor (was [0.74, 0.675, 0.58]) — with the
    // dune faces now clean of it, the floor patches should read as darker sand, not black stains
    D: { set: 'sand', tint: [0.80, 0.745, 0.66], roughMul: 1.25 },
    // r7: R stays PROCEDURAL (terrain.js makeSandstoneLayer). Rock063's wavy
    // metamorphic veining — magnified by the warm tint — was the swirly
    // "wet-sand" smear on every mesa/canyon wall; the procedural layer is
    // authored as true horizontal sedimentary strata instead.
    R: { set: 'cliff', tint: [1.00, 0.96, 0.92], roughMul: 1.2 }, M: null,
  },
  winter: {
    G: { set: 'snow', roughMul: 1.15 },
    D: { set: 'dirt', tint: [0.80, 0.79, 0.78], roughMul: 1.3 },
    // snow-dusted rock: the raw rock photo is near-black here and punched dark
    // holes into the snowfield wherever a lake bank / cut slope got steep
    // (ground lane, wave 62: lifted half again and blued, its veins read as "blue-and-white swirled marble" — the rock
    // is grey rock now, a little lifted and its veins' rust taken out, and the material lays the snow layer on it to
    // ~45° and down the gullies to ~60°, so only the ribs and the sheer faces show it)
    R: { set: 'rock', tint: [1.00, 1.04, 1.12], desat: 0.5, roughMul: 1.1 }, M: null,
  },
  urban: {
    G: { set: 'grass', tint: [0.92, 0.92, 0.88], roughMul: 1.25 },
    D: { set: 'dirt', tint: [0.88, 0.87, 0.85], roughMul: 1.3 },
    // r6: warm the raw PavingStones046 sett (it ships cool grey and read as
    // canal water under the blue sky fill) and raise the roughness floor so
    // no residual sheen survives on the carriageway
    R: { set: 'cobble', tint: [1.0, 0.94, 0.84], roughMul: 1.45 }, M: null,
  },
  // maps r1 (ADDITIVE — new battlefields only; M stays procedural everywhere,
  // it carries the authored water/ice gloss response):
  coastal: {
    // maritime meadow: grass pulled toward wind-cured dune sward.
    // 2026-09-12 visual restoration: the pale straw tint left the whole
    // pasture reading as a bare yellow sheet against the 1049e4e shot; the
    // sward is greener and darker again, still warmer than Verdant.
    G: { set: 'grass', tint: [0.90, 0.92, 0.76], roughMul: 1.25 },
    // D doubles as the BEACH layer (the uSea shore apron + shoals sample it):
    // pale dry strand sand
    D: { set: 'sand', tint: [0.92, 0.87, 0.76], roughMul: 1.25 },
    // ground lane (2026-10-03): the first rock photo (Rock058, until look-288) was blue-grey; the coast's granite and Saltwind's limestone
    // are neutral to warm — the cool cast read as a blue-grey decal under the sky's fill
    R: { set: 'rock', tint: [1.00, 0.98, 0.94], roughMul: 1.15 }, M: null,
  },
  autumn: {
    // fall meadow: green grass multiplied toward olive-gold hay
    G: { set: 'grass', tint: [1.22, 1.04, 0.68], roughMul: 1.25 },
    D: { set: 'dirt', tint: [0.88, 0.82, 0.73], roughMul: 1.3 },
    R: { set: 'rock', tint: [0.96, 0.95, 0.92], roughMul: 1.15 }, M: null,
  },
  steppe: {
    // the golden grassland IS the withered-grass set (its straw mottle reads
    // as cured feather-grass here; on desert sand it read as film grain).
    // r2: tint pulled DOWN toward olive-gold — at 1.06/0.98/0.80 the pale
    // straw set + warm sun rendered as orange desert sand, not grassland
    G: { set: 'dryGrass', tint: [0.80, 0.82, 0.58], roughMul: 1.25 },
    D: { set: 'dirt', tint: [0.88, 0.82, 0.65], roughMul: 1.3 },
    // r3: the rock photo is a plain grey — sun-warm it so fold-crest rock reads as
    // dry earth/stone, not blue slag
    R: { set: 'rock', tint: [1.08, 1.02, 0.90], roughMul: 1.15 }, M: null,
  },
  railyard: {
    // brownfield: trodden grey-green verge grass, ash/cinder dirt, and the
    // R layer doubles as CONCRETE hardstand + road paving (uRoadTex)
    G: { set: 'grass', tint: [0.785, 0.79, 0.65], roughMul: 1.3 }, // r3: duller — read as mowed lawn
    // ground lane (2026-10-03, wave 8: the yard floor between the tracks "a flat uniform brown plane"): cinder — the
    // dirt photo's brown half taken out, a grey a shade darker
    D: { set: 'dirt', tint: [0.80, 0.79, 0.77], desat: 0.5, roughMul: 1.35 },
    R: { set: 'cobble', tint: [0.88, 0.88, 0.86], roughMul: 1.5 }, M: null,
  },
  // Map-quality expansion. Unknown ids intentionally fall back to Verdant,
  // so every new biome must route its sourced layers explicitly; otherwise
  // the async photo-set swap erases the authored procedural palette.
  // Round 47 (2026-09-23): ruinspires, blackglass, titan_gorge and skybridge
  // shipped WITHOUT a row or a splat.sourcedPalette and did exactly that for
  // a year — see their rows at the end of this table.
  frontier: {
    G: { set: 'grass', tint: [0.91, 0.97, 0.72], roughMul: 1.28 },
    // ground lane (wave 79: "… brown loam (Hesse)"): the dirt photo greyed a third and darkened to a mid brown loam
    // (~0.13 / 0.095 / 0.066, luminance ~0.10), not the pale orange sand it read as
    D: { set: 'dirt', desat: 0.45, tint: [0.88, 0.87, 0.84], roughMul: 1.3 },
    R: { set: 'rock', tint: [0.96, 0.95, 0.91], roughMul: 1.15 }, M: null,
  },
  // the map-revival lane (Longleaf round 4, 2026-10-11; the gauntlet's wave 376: "a saturated lawn", "a mown lawn"):
  // the longleaf flatwoods' floor — the wiregrass sward cured toward straw and dulled (the photo grass at two thirds of its
  // saturation under an olive-straw tint, ≈ 0.25/0.26/0.10 against Verdant's 0.27/0.32/0.12), the Gulf coastal plain's
  // grey sand where the ground is worn, a track or a cut (the sand set greyed toward 0.52/0.48/0.40), and the creek
  // banks' red-brown clay on the steep ground
  longleaf: {
    G: { set: 'grass', desat: 0.32, tint: [0.80, 0.82, 0.61], roughMul: 1.28 },
    // (cap11's frames: the pale sand set turned the clearcut into white dunes and the lookout's track into a beach) the
    // worn ground is the flatwoods' own floor — the dirt set's twigs and straw for the pine litter and the cutover's
    // slash, greyed and darkened toward the grey sandy loam (≈ 0.24/0.20/0.15)
    D: { set: 'dirt', desat: 0.45, tint: [0.88, 0.82, 0.74], roughMul: 1.3 },
    R: { set: 'dirt', desat: 0.3, tint: [0.62, 0.50, 0.40], roughMul: 1.3 }, M: null,
  },
  fjord: {
    G: { set: 'grass', tint: [0.76, 0.86, 0.74], roughMul: 1.28 },
    D: { set: 'dirt', tint: [0.88, 0.88, 0.81], roughMul: 1.35 },
    // round 45 (2026-09-23, AAA check 15): the 1.12–1.22 brightening tint made the corner cliffs read as plaster beside
    // turf (display luma 100 at sat 0.21 next to sky 98); fjord gneiss is a dark blue-grey — tint below 1, blue-leaning.
    R: { set: 'rock', tint: [0.60, 0.66, 0.74], roughMul: 1.15 }, M: null,
  },
  delta: {
    G: { set: 'grass', tint: [0.69, 0.95, 0.60], roughMul: 1.22 },
    D: { set: 'dirt', tint: [0.88, 0.77, 0.56], roughMul: 1.28 },
    R: { set: 'rock', tint: [0.80, 0.86, 0.76], roughMul: 1.18 }, M: null,
  },
  badlands: {
    G: { set: 'sand', tint: [0.90, 0.68, 0.52], roughMul: 1.24 },
    D: { set: 'sand', tint: [0.70, 0.46, 0.36], roughMul: 1.28 },
    R: { set: 'cliff', tint: [1.00, 0.72, 0.58], roughMul: 1.2 }, M: null,
  },
  // (2026-10-11, the map-revival lane; gauntlet wave 380 on Olympus Basin: "candy-orange dune sand with almost no dark
  // basalt") Mars's own sets, not Redrock's: the regolith a dusty butterscotch, a third of the sand photo's chroma out, and
  // the second layer the basalt sand of the dark plains — near-neutral, a third of the regolith's value — so the macro
  // noise lays dark drifts and patches through the ochre
  mars: {
    G: { set: 'sand', desat: 0.45, tint: [0.84, 0.66, 0.53], roughMul: 1.28 },
    D: { set: 'sand', desat: 0.9, tint: [0.33, 0.29, 0.27], roughMul: 1.3 },
    R: { set: 'rock', desat: 0.4, tint: [1.10, 0.80, 0.64], roughMul: 1.25 }, M: null,
  },
  monsoon: {
    G: { set: 'grass', tint: [0.58, 0.82, 0.58], roughMul: 1.22 },
    D: { set: 'dirt', tint: [0.88, 0.82, 0.71], roughMul: 1.3 },
    // Exposed washed-out banks need granular earth rather than the rock photo's
    // directional veins, which comb into long streaks on these cut slopes.
    // round 45 (2026-09-23, AAA checks 3/15): the steep-slope layer read as smooth bare mud (display rgb 120/92/58, sat
    // 0.52); a monsoon cut bank is wet laterite under moss and root mats — darker, greener, less desaturated.
    R: { set: 'grass', tint: [0.40, 0.50, 0.30], desat: 0.15, roughMul: 1.3 }, M: null,
  },
  alpine: {
    G: { set: 'snow', roughMul: 1.15 },
    D: { set: 'dirt', tint: [0.79, 0.79, 0.80], roughMul: 1.32 },
    // (ground lane, wave 62, street-b: the marble — as Frosthollow's rock, above)
    R: { set: 'rock', tint: [1.00, 1.04, 1.12], desat: 0.5, roughMul: 1.1 }, M: null,
  },
  caldera: {
    // Charcoal ash still needs a diffuse floor: near-black sourced cavities
    // multiplied by the old tints erased entire shadowed shelves after grade.
    // Ground lane (2026-10-03, Caldera's gauntlet: "dunes on a volcanic basin", "a fine repeating weave tile"): the dirt
    // set is a forest floor of twigs and straw, whose fibres tiled into diagonal streaks the critics read as wind
    // ripple. The ground is now ash and cinder — the fine-grained sand set, desaturated to a warm dark grey (ash
    // ~0.15 albedo; the volcanic zoning pales it on the level, blackens and reddens it on the cones), the worn variant
    // a step darker; the rock a desaturated basalt
    // (the map-revival lane, Caldera round 2: Aso's floor and slopes — the photo grass a muted summer green with a cured
    // gold in it, the dirt the black volcanic Andosol of the fields and tracks, the rock the basalt as before)
    // (Caldera round 4, the map-revival lane, 2026-10-10; gauntlet wave 359: "an oversaturated lawn-green slab ... a golf
    // course rather than Aso's tawny susuki pasture", "the cone ... a bald lime-green mound") the grass a tawny summer
    // green — the susuki's straw through the green, a fifth of the photo's saturation out (was 0.86 / 0.88 / 0.66)
    G: { set: 'grass', tint: [0.86, 0.87, 0.62], roughMul: 1.25 },
    D: { set: 'dirt', desat: 0.5, tint: [0.80, 0.76, 0.71], roughMul: 1.3 },
    // (Caldera round 2, item 5, wave 114: the Black Shelves "need a dark, rough, blocky material, not grey"): the rock
    // set's fractured blocks — the lava flows' whole surface and the steep rock — near-black basalt, a breath warm,
    // lifted just off black (was 0.62 grey)
    // (Caldera round 6, waves 412/414: the rise's faces "near-black featureless soil faces with ragged white speckle") the
    // steep ground a weathered andesite and welded tuff, dark grey-brown under lichen, lifted off near-black (the lava
    // shelves keep their blocks, a step lighter; was 0.36 / 0.35 / 0.34)
    R: { set: 'rock', desat: 0.6, tint: [0.52, 0.50, 0.46], lift: 0.025, roughMul: 1.3 }, M: null,
  },
  foundry: {
    G: { set: 'grass', tint: [0.65, 0.66, 0.55], roughMul: 1.32 },
    D: { set: 'dirt', tint: [0.80, 0.79, 0.75], roughMul: 1.38 },
    R: { set: 'cobble', tint: [0.76, 0.77, 0.76], roughMul: 1.52 }, M: null,
  },
  // Round 47 (2026-09-23, owner: "the ground patterns are too black" on Titan Gorge and Skybridge Chasm). These four
  // maps had neither a row here nor a splat.sourcedPalette, so they fell through to Verdant: photo GRASS and DIRT
  // under a canyon sun and, worse, the RAW rock photo of the day, Rock058 (0.30 sRGB × AO — near-black on screen) as the R layer, which REPLACED
  // the authored procedural sandstone strata (`splat.sandstone`, the case the desert row's comment warns about).
  // R stays null on the two canyon maps so their strata come back; the two ruined cities get sets of their own.
  // Registers are measured against that round's photo sets' mean sRGB × AO (sand 0.79/0.71/0.57, grass 0.31/0.35/0.15,
  // dirt 0.43/0.34/0.25, Rock058 0.28/0.31/0.33).
  titan_gorge: {
    // beige-ochre shelves — the map's tintA/tintC register and its authored grassTone floor (HSL 27°/0.39/0.58):
    // sand × tint ≈ 0.74/0.57/0.38 (luma 0.60), the worn variant ≈ 0.61/0.43/0.30
    G: { set: 'sand', tint: [0.94, 0.80, 0.66], roughMul: 1.24 },
    D: { set: 'sand', tint: [0.78, 0.60, 0.46], roughMul: 1.28 },
    R: { set: 'cliff', tint: [1.00, 0.88, 0.78], roughMul: 1.2 }, M: null,
  },
  skybridge: {
    // red-orange canyon earth (tintA 1.02/0.67/0.49): sand × tint ≈ 0.68/0.47/0.29 (hue 28°, luma 0.51), the worn
    // variant ≈ 0.52/0.34/0.21
    G: { set: 'sand', tint: [0.86, 0.66, 0.50], roughMul: 1.24 },
    D: { set: 'sand', tint: [0.66, 0.48, 0.37], roughMul: 1.28 },
    R: { set: 'cliff', tint: [1.00, 0.75, 0.61], roughMul: 1.2 }, M: null,
  },
  copper_mesa: {
    // (the map-revival lane, 2026-10-05) Queenstown under Mount Lyell: the hills the smelters' fumes stripped to pink
    // and mauve-grey conglomerate gravel. The sand set under a pink tint, sand × tint ≈ 0.63/0.50/0.46 (luma 0.53, the
    // brightness of the old ochre floor; the dirt set's 0.43/0.34/0.25 under the same pink would fall to a luma near
    // 0.27, round 47's "ground too black"); the worn variant ≈ 0.55/0.43/0.39. R stays null: the procedural strata keep
    // the benches' bedding.
    // (Copper Mesa round 2, wave 117: still "orange-tan sand"): the sand set half desaturated under a cooler pink-grey,
    // and the steep ground — the rills' walls, the benches' risers — the grey rock set warmed toward the conglomerate's
    // pink, lifted off black (round 47)
    // (Copper Mesa round 3, wave 132: "a near-white lilac that reads as snow or a salt pan", "wind-ripple striations",
    // no pink, ochre or grey conglomerate): the sand set's photographed ripples were the striations, and its pink-grey
    // under the overcast's blue fill the lilac. The hills' gravel is the dirt set (grit and clods, no ripples) toned to
    // a pale pink-buff, mean ≈ 0.62/0.53/0.48 (luma 0.55, the old floor's brightness); the worn ground, the scree and
    // the rills' sides — the D layer on the 26°–47° slopes, the benches' risers — the iron-stained ochre gravel the rain
    // washes down them, ≈ 0.62/0.44/0.30; the steep faces the rock set warmed to the conglomerate's mauve-grey,
    // ≈ 0.47/0.42/0.43, its orange veins kept
    G: { set: 'dirt', desat: 0.45, tint: [0.98, 0.88, 0.84], lift: 0.02, roughMul: 1.26 },
    D: { set: 'dirt', desat: 0.40, tint: [0.95, 0.86, 0.78], lift: 0.02, roughMul: 1.3 },
    R: { set: 'rock', desat: 0.35, tint: [1.10, 0.99, 0.96], lift: 0.04, roughMul: 1.2 }, M: null,
  },
  ruinspires: {
    // grey ruined capital between the Ironworks and Steinburg registers: ash-muted city turf (≈ 0.32/0.34/0.23),
    // grey-brown rubble dust (≈ 0.35/0.31/0.28) and mid-grey broken stone on the cut slopes and the escarpment
    // ring (the rock photo is dark — lifted to ≈ 0.37/0.39/0.40, cavities floored). A first cut at
    // 1.40/1.30/1.18 rendered the sunlit ring face as cream limestone (display luma 184) under the warm key:
    // keep the stone a touch cool so the sun colour, not the tint, carries the warmth.
    G: { set: 'grass', tint: [1.05, 1.00, 1.15], desat: 0.40, roughMul: 1.32 },
    D: { set: 'dirt', tint: [0.82, 0.86, 0.93], desat: 0.45, roughMul: 1.38 },
    R: { set: 'rock', tint: [1.10, 1.12, 1.14], lift: 0.02, roughMul: 1.2 }, M: null,
  },
  blackglass: {
    // (look-288) Suzhou Creek on the Yangtze delta: humid green turf and grey-brown river silt. The rows were still the
    // volcanic-glass district's this map once was, and its ground read black
    G: { set: 'grass', tint: [0.62, 0.65, 0.70], desat: 0.15, lift: 0.05, roughMul: 1.32 },
    D: { set: 'dirt', tint: [0.94, 0.90, 0.82], desat: 0.30, lift: 0.05, roughMul: 1.38 },
    R: { set: 'rock', tint: [0.86, 0.88, 0.88], desat: 0.2, lift: 0.05, roughMul: 1.2 }, M: null,
  },
} satisfies Record<string, TerrainPlan>;

export type TerrainPaletteId = keyof typeof TERRAIN_PLAN;

export interface SourcedTerrainSettings {
  mudRough?: number;
  sourcedPalette?: TerrainPaletteId;
  /** Round 70 (2026-09-25): a map's per-layer multiplier on the plan entry's albedo tint. The splat tone laws grade the
   * procedural fallback only, so a map inheriting a palette (Whiteout ← winter) grades the photo snow that renders here. */
  sourcedTint?: Partial<Record<LayerKey, Tint>>;
}

/**
 * look-288: how far a set's photo is greyed where its row says nothing. The dirt was shot orange (linear 0.22 / 0.14 /
 * 0.07) and the sand yellow; under the field's contrast every road and plough of a row without its own figure read red.
 */
const SET_DESAT: Partial<Record<keyof typeof SETS, number>> = { dirt: 0.45, sand: 0.22, grass: 0.06, dryGrass: 0.18 };

/**
 * tex-289: the level a set's photo gets back over its rows' tints. The composer multiplies a photo by its occlusion, and
 * the scanned turf's averages 0.48 where the lawn it replaced had 0.81: composed, every sward stood at two fifths of its
 * old level, the soil's brown and grey carried the ground from afar, and the crops, which scale with the sward, darkened
 * with it. With this gain a row's tint draws what it drew over the lawn, its blue a tenth higher.
 */
const SET_GAIN: Partial<Record<keyof typeof SETS, Tint>> = { grass: [1.52, 1.55, 1.20] };

/** The plan entry's tint under its set's gain and the map's per-layer multiplier (null = the untinted source). */
function plannedLayerTint(entry: Pick<TerrainPlanOptions, 'set' | 'tint'>, multiplier: Tint | undefined): Tint | null {
  const gain = SET_GAIN[entry.set], own = entry.tint || null;
  const base: Tint | null = gain ? (own ? [own[0] * gain[0], own[1] * gain[1], own[2] * gain[2]] : gain) : own;
  if (!multiplier) return base;
  return base ? [base[0] * multiplier[0], base[1] * multiplier[1], base[2] * multiplier[2]] : multiplier;
}

/** Explicit palette inheritance survives the asynchronous photo-texture swap. */
export function resolveSourcedTerrainPalette(
  mapId: string,
  settings: Pick<SourcedTerrainSettings, 'sourcedPalette'> = {},
): TerrainPaletteId {
  if (settings.sourcedPalette) return settings.sourcedPalette;
  return Object.hasOwn(TERRAIN_PLAN, mapId) ? mapId as TerrainPaletteId : 'verdant';
}

/**
 * Round 55 (2026-09-24): whether a map's plan replaces the procedural layer `key` with a sourced set (a `null` row
 * keeps the procedural painter — Titan, the desert, Redrock and Skybridge keep the bedded sandstone R). The terrain
 * material reads it to decide which coarse wall relief its rock walls carry.
 */
export function sourcedTerrainLayerPlanned(
  mapId: string,
  settings: Pick<SourcedTerrainSettings, 'sourcedPalette'> = {},
  key: LayerKey = 'R',
): boolean {
  return TERRAIN_PLAN[resolveSourcedTerrainPalette(mapId, settings)][key] != null;
}

/** The map-borders lane (2026-10-03): the photo set a map's plan routes to layer `key` ('cobble', 'rock', …), or null. */
export function sourcedTerrainLayerSet(
  mapId: string,
  settings: Pick<SourcedTerrainSettings, 'sourcedPalette'> = {},
  key: LayerKey = 'R',
): string | null {
  const row = TERRAIN_PLAN[resolveSourcedTerrainPalette(mapId, settings)][key];
  if (row == null) return null;
  return typeof row === 'string' ? row : row.set;
}

// ARCH-P8: decoded source photos only feed the bounded composite caches below
// (8 albedo + 4 normal canvases). Keep the most recently used photos up to one
// battlefield's working set — its terrain sets plus the two building sets,
// three photos each (a tier's colour, normal and packed ORM: texture-diet-277,
// building-tex-diet-277), and the boulders' stone (the terrain's rock set: the scenery
// lane, wave 66) where the terrain does not already wear it — so a map's own
// loads never evict each other, while earlier battlefields' photos are released
// (the cache used to keep all 48 forever).
// src/world/sourcedImageCache.selftest.mjs proves the bound covers every map
// (building-tex-diet-278: 24, the largest battlefield's 18 photos and room for a tier change's next set; 27 in all).
const IMAGE_CACHE_MAX = 24;
const _imgCache = new Map<string, Promise<HTMLImageElement>>();
/** How a photograph's load starts (entry-bytes-278): see setPhotoLoadGate. */
type PhotoLoadGate = <T>(start: () => Promise<T>) => Promise<T>;
let photoLoadGate: PhotoLoadGate = (start) => start();

/**
 * (entry-bytes-278) A photograph is drawn when it lands and never awaited by a battle entry, so the client's world
 * (world/map.ts) gates its loads with the fetch classes' 'decor' slots (engine/fetchClasses.ts): held to a few at a time
 * while the loading card is up, so the script chunks and atlases the entry waits for keep the link. Injected, not
 * imported: the match core reaches this module through terrain.ts and carries no scheduler (driver-boundaries' pin), and
 * without a gate every load starts at once.
 */
export function setPhotoLoadGate(gate: PhotoLoadGate): void {
  photoLoadGate = gate;
}

function loadImage(url: string): Promise<HTMLImageElement> {
  const cached = _imgCache.get(url);
  if (cached) return touchLru(_imgCache, url, cached, IMAGE_CACHE_MAX);
  const request = photoLoadGate(() => new Promise<HTMLImageElement>((resolve, reject) => {
    const im = new Image();
    im.onload = () => resolve(im);
    im.onerror = () => reject(new Error(`sourced texture missing: ${url}`));
    im.src = url;
  }));
  return touchLru(_imgCache, url, request, IMAGE_CACHE_MAX);
}

// Readback-heavy AO and roughness decoding shares one opted-in scratch
// surface. Creating two fresh default contexts for every layer triggered the
// browser's Canvas2D readback slow-path and repeated allocations during map
// switches.
let _readbackCanvas: HTMLCanvasElement | null = null;
let _readbackCtx: CanvasRenderingContext2D | null = null;
let _readbackSize = 0;
function canvasContext(
  canvas: HTMLCanvasElement,
  options?: CanvasRenderingContext2DSettings,
): CanvasRenderingContext2D {
  const context = canvas.getContext('2d', options);
  if (!context) throw new Error('Canvas2D is unavailable for sourced texture composition');
  return context;
}

function readScaledPixels(
  image: CanvasImageSource | null | undefined,
  size: number,
): Uint8ClampedArray | null {
  if (!image) return null;
  if (!_readbackCanvas) {
    _readbackCanvas = document.createElement('canvas');
    _readbackCtx = canvasContext(_readbackCanvas, { willReadFrequently: true });
  }
  if (_readbackSize !== size) {
    _readbackCanvas.width = size;
    _readbackCanvas.height = size;
    _readbackSize = size;
  }
  if (!_readbackCtx) throw new Error('Canvas2D readback context was not initialized');
  _readbackCtx.drawImage(image, 0, 0, size, size);
  return _readbackCtx.getImageData(0, 0, size, size).data;
}

function touchLru<K, V>(cache: Map<K, V>, key: K, value: V, limit: number): V {
  cache.delete(key);
  cache.set(key, value);
  while (cache.size > limit) {
    const oldest = cache.keys().next().value;
    if (oldest === undefined) break;
    cache.delete(oldest);
  }
  return value;
}

// A recent battlefield's expensive color/AO/roughness composites survive a
// rematch without retaining the fork's 16 full-size canvases. Normals are
// cheaper but still reused for the four most recent source sets.
const _compositeCache = new Map<string, CompositeCacheEntry>();
const _normalCache = new Map<string, NormalCacheEntry>();
const COMPOSITE_CACHE_MAX = 8;
const NORMAL_CACHE_MAX = 4;

function compositeKey(setKey: string, opts: ComposeOptions = {}): string {
  const {
    roughInAlpha = false,
    separateSurface = false,
    roughMul = 1,
    tint = null,
    desat = 0,
    lift = 0,
  } = opts;
  return `${setKey}|${roughInAlpha ? 1 : 0}|${separateSurface ? 1 : 0}|${roughMul}|${tint ? tint.join(',') : '-'}|${desat}|${lift}`;
}

/**
 * Compose color * AO with roughness packed into alpha (terrain contract) or
 * alpha=255 (props). Returns a canvas sized to the color map (max 1024).
 */
export function composeAlbedo(
  color: SourcePhoto,
  ao: SourcePhoto | null,
  rough: SourcePhoto | null,
  opts: ComposeOptions = {},
): HTMLCanvasElement {
  const s = Math.min(color.width, texSize(1024)); // MOBILE r1: tier-scaled compose
  const c = document.createElement('canvas');
  c.width = c.height = s;
  const ctx = canvasContext(c, { willReadFrequently: true });
  ctx.drawImage(color, 0, 0, s, s);
  const px = ctx.getImageData(0, 0, s, s);
  const aod = readScaledPixels(ao, s);
  // Only the terrain splat shader consumes roughness through albedo alpha.
  // Building materials receive it through composeSurface(), so decoding it
  // here as well would repeat a full 1K readback for no output change.
  const rgd = !opts.roughInAlpha ? null : aod && rough === ao ? aod : readScaledPixels(rough, s); // one ORM readback
  composeAlbedoPixels(px.data, aod, rgd, opts);
  ctx.putImageData(px, 0, 0);
  return c;
}

/** Pack AO (red) and roughness (green) into one linear building surface map. */
export function composeSurface(
  ao: SourcePhoto | null,
  rough: SourcePhoto | null,
  size: number,
  roughMul = 1,
  roughChannel: 0 | 1 = 0,
): HTMLCanvasElement {
  const aod = readScaledPixels(ao, size);
  const rgd = aod && rough === ao ? aod : readScaledPixels(rough, size);
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = canvasContext(c);
  const px = ctx.createImageData(size, size);
  composeSurfacePixels(px.data, aod, rgd, roughMul, roughChannel);
  ctx.putImageData(px, 0, 0);
  return c;
}

// Pigment variants share immutable AO/roughness pixels. Reuse only surfaces
// still owned by the bounded composite LRU; there is no second retention cache.
function findCachedSurface(
  setKey: keyof typeof SETS,
  size: number,
  roughMul: number,
): HTMLCanvasElement | null {
  for (const entry of _compositeCache.values()) {
    if (entry.surface && entry.setKey === setKey && entry.size === size
        && entry.roughMul === roughMul) return entry.surface;
  }
  return null;
}

function cachedSurface(
  setKey: keyof typeof SETS,
  ao: SourcePhoto | null,
  rough: SourcePhoto | null,
  size: number,
  roughMul: number,
): HTMLCanvasElement {
  return findCachedSurface(setKey, size, roughMul)
    ?? composeSurface(ao, rough, size, roughMul, ORM_ROUGH_CHANNEL);
}

function normalCanvas(img: SourcePhoto): HTMLCanvasElement {
  const s = Math.min(img.width, texSize(1024)); // MOBILE r1: tier-scaled compose
  const c = document.createElement('canvas');
  c.width = c.height = s;
  canvasContext(c).drawImage(img, 0, 0, s, s);
  return c;
}

/** Swap a CanvasTexture's backing image in place (bindings stay valid). */
function swapTexture(tex: THREE.Texture, canvas: HTMLCanvasElement): void {
  // dispose FIRST (r3): once the texture has rendered a frame, the GL side
  // holds immutable storage at the procedural canvas size (512) — assigning
  // the 1024 sourced compose without disposing makes the sub-image upload
  // overflow (GL_INVALID_VALUE: glCopySubTextureCHROMIUM) and the swap
  // silently no-ops. This is why every map entered AFTER first render kept
  // procedural layers (desert's maroon rockTone walls) while the startup map
  // won the race and showed the sourced sets. dispose() re-allocates at the
  // new size on next use; material uniform bindings keep the same object.
  tex.dispose();
  tex.image = canvas;
  tex.needsUpdate = true;
}

/** A set's photo as the composer draws it: the loaded element, or its bitmap decoded off the main thread. */
type SourcePhoto = HTMLImageElement | ImageBitmap;

interface SetPhotos<Photo extends SourcePhoto = SourcePhoto> {
  color: Photo | null;
  normal: Photo | null;
  rough: Photo | null;
  ao: Photo | null;
}

interface LoadedTextureSet extends SetPhotos<HTMLImageElement> {
  failures: string[];
}

async function loadSetImages(setKey: keyof typeof SETS): Promise<LoadedTextureSet> {
  const set = setFiles(SETS[setKey]);
  const failures: string[] = [];
  const source = (url: string): Promise<HTMLImageElement | null> => loadImage(url).catch((error) => {
    failures.push(error instanceof Error ? error.message : String(error));
    return null;
  });
  // one packed map is both the occlusion (R) and the roughness (G): composeOptions reads roughness from its green
  const [color, normal, orm] = await Promise.all([source(set.color), source(set.normal), source(set.orm)]);
  return { color, normal, rough: orm, ao: orm, failures };
}

/** Every set's roughness is the packed ORM map's green (building-tex-diet-277: the buildings joined the terrain's tiers). */
const ORM_ROUGH_CHANNEL = 1;

/** A set's compose options with its roughness channel. */
function composeOptions(opts: ComposeOptions): ComposeOptions {
  return { ...opts, roughChannel: ORM_ROUGH_CHANNEL };
}

function composeSet(
  setKey: keyof typeof SETS,
  images: SetPhotos,
  setOpts: ComposeOptions,
): { albedo: HTMLCanvasElement; normal: HTMLCanvasElement; surface: HTMLCanvasElement | null } | null {
  const opts = composeOptions(setOpts);
  const { color, normal, rough, ao } = images;
  if (!color || !normal) return null;
  const size = Math.min(color.width, texSize(1024));
  const separateSurface = !!opts.separateSurface;
  const cacheOpts = { ...opts, separateSurface };
  const key = compositeKey(setKey, cacheOpts);
  let composite = _compositeCache.get(key);
  if (!composite || composite.size !== size) {
    const roughMul = opts.roughMul ?? 1;
    composite = {
      setKey, roughMul, size,
      canvas: composeAlbedo(color, separateSurface ? null : ao, rough, opts),
      surface: separateSurface ? cachedSurface(setKey, ao, rough, size, roughMul) : null,
    };
  }
  touchLru(_compositeCache, key, composite, COMPOSITE_CACHE_MAX);
  let normalEntry = _normalCache.get(setKey);
  if (!normalEntry || normalEntry.size !== size) {
    normalEntry = { size, canvas: normalCanvas(normal) };
  }
  touchLru(_normalCache, setKey, normalEntry, NORMAL_CACHE_MAX);
  return { albedo: composite.canvas, normal: normalEntry.canvas, surface: composite.surface };
}

/** Async production builds opt in. Authoring and cache-hit composition retain
 * their synchronous path; cancellation is explicit, never inferred from a
 * Texture.dispose() event (which also represents temporary GPU suspension). */
export interface SourcedTextureApplicationOptions {
  worker?: boolean;
  signal?: AbortSignal;
}

export function adoptPixels(pixels: Uint8ClampedArray<ArrayBuffer>, size: number, albedo: boolean): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvasContext(canvas, albedo ? { willReadFrequently: true } : undefined);
  ctx.putImageData(new ImageData(pixels, size, size), 0, 0);
  return canvas;
}

/**
 * composeSet with its draws read from bitmaps decoded off the main thread (260, the rooms census: a composition's first
 * drawImage of a loaded photo decoded it on the main thread, 337 ms of a 597 ms room-entry task; img.decode() leaves
 * the canvas's draw to decode it again). Only the draws the caches still miss, and only those at the photo's own size,
 * are decoded, each from its file like the worker's own bitmaps (sourceFileBitmap): the same pixels there
 * (tools/sourced-decode-digest.mjs), whereas a scaled draw (a phone's 512) reads other pixels from a bitmap (the
 * element decodes to the smaller size) and keeps the element. A photo whose bitmap fails is drawn from its element as
 * before, and the bitmaps are closed once composed.
 */
async function composeDecoded(
  setKey: keyof typeof SETS,
  images: LoadedTextureSet,
  opts: ComposeOptions,
  signal?: AbortSignal,
): Promise<ReturnType<typeof composeSet>> {
  const { color, normal, ao, rough } = images;
  if (!color || !normal || typeof createImageBitmap !== 'function') return composeSet(setKey, images, opts);
  const size = Math.min(color.width, texSize(1024));
  const separateSurface = !!opts.separateSurface;
  const composite = _compositeCache.get(compositeKey(setKey, { ...opts, separateSurface }))?.size !== size;
  const surface = composite && separateSurface && !findCachedSurface(setKey, size, opts.roughMul ?? 1);
  const bitmaps: ImageBitmap[] = [];
  const decoded = async (image: HTMLImageElement | null, drawn: boolean, at = size): Promise<SourcePhoto | null> => {
    if (!image || !drawn || image.width !== at || image.height !== at) return image;
    try {
      const bitmap = await sourceFileBitmap(image);
      bitmaps.push(bitmap);
      return bitmap;
    } catch { return image; }
  };
  const aoDrawn = separateSurface ? surface : composite, roughDrawn = (!!opts.roughInAlpha && composite) || surface;
  const aoDecode = decoded(ao, rough === ao ? aoDrawn || roughDrawn : aoDrawn); // a packed ORM map decodes once
  const [colorPhoto, normalPhoto, aoPhoto, roughPhoto] = await Promise.all([
    decoded(color, composite), decoded(normal, _normalCache.get(setKey)?.size !== size, Math.min(normal.width, texSize(1024))),
    aoDecode, rough === ao ? aoDecode : decoded(rough, roughDrawn),
  ]);
  try {
    if (signal?.aborted) return null;
    return composeSet(setKey, { color: colorPhoto, normal: normalPhoto, ao: aoPhoto, rough: roughPhoto }, opts);
  } finally {
    for (const bitmap of bitmaps) bitmap.close();
  }
}

async function composeSetAsync(
  setKey: keyof typeof SETS,
  images: LoadedTextureSet,
  opts: ComposeOptions,
  signal?: AbortSignal,
): Promise<ReturnType<typeof composeSet>> {
  const { color, normal, ao, rough } = images;
  if (signal?.aborted || !color || !normal) return null;
  const size = Math.min(color.width, texSize(1024));
  const tint: Tint | null = opts.tint ? [opts.tint[0], opts.tint[1], opts.tint[2]] : null;
  const snapshot = composeOptions({ ...opts, tint });
  const key = compositeKey(setKey, snapshot);
  if (_compositeCache.get(key)?.size === size || !canComposeSourcedTextureInWorker()) {
    return composeDecoded(setKey, images, snapshot, signal);
  }
  const roughMul = snapshot.roughMul ?? 1;
  const surface = snapshot.separateSurface ? findCachedSurface(setKey, size, roughMul) : null;
  try {
    const result = await tryComposeSourcedTexture({
      key: setKey, size, options: snapshot, includeSurface: !!snapshot.separateSurface && !surface,
      images: { color, ao, rough },
    }, signal);
    if (signal?.aborted) return null;
    // A synchronous consumer or a joined async consumer may have filled this
    // cache during the await. Never allocate a second canvas for that result.
    // Tier changes also must not publish an obsolete-size composition.
    if (_compositeCache.get(key)?.size === size || size !== Math.min(color.width, texSize(1024))) {
      return composeDecoded(setKey, images, snapshot, signal);
    }
    if (result) {
      const canvas = adoptPixels(result.albedo, size, true);
      const surfaceCanvas = surface ?? (result.surface ? adoptPixels(result.surface, size, false) : null);
      touchLru(_compositeCache, key, {
        setKey, roughMul, size, canvas, surface: surfaceCanvas,
      }, COMPOSITE_CACHE_MAX);
    }
  } catch {
    // Unsupported/denied workers, bitmap conversion, protocol failures, and
    // adoption failures preserve the original composer, not a reduced asset.
  }
  if (signal?.aborted) return null;
  return composeDecoded(setKey, images, snapshot, signal);
}

async function applySet(
  setKey: keyof typeof SETS,
  layer: TextureLayer,
  opts: ComposeOptions,
  application: SourcedTextureApplicationOptions = {},
  replaceData: typeof swapTexture = swapTexture,
): Promise<Pick<SourcedTextureResult, 'applied' | 'failures'>> {
  if (application.signal?.aborted) return { applied: false, failures: ['Source composition canceled'] };
  const images = await loadSetImages(setKey);
  if (application.signal?.aborted) return { applied: false, failures: [...images.failures, 'Source composition canceled'] };
  const options = { ...opts, separateSurface: !!layer.surface };
  const composed = application.worker
    ? await composeSetAsync(setKey, images, options, application.signal)
    : composeSet(setKey, images, options);
  if (application.signal?.aborted) return { applied: false, failures: [...images.failures, 'Source composition canceled'] };
  if (!composed) return { applied: false, failures: images.failures };
  swapTexture(layer.albedo, composed.albedo);
  if (layer.surface && composed.surface) replaceData(layer.surface, composed.surface);
  replaceData(layer.normal, composed.normal);
  return { applied: true, failures: images.failures };
}

async function sourceJob(
  target: string, set: keyof typeof SETS, layer: TextureLayer, opts: ComposeOptions,
  application: SourcedTextureApplicationOptions = {},
  replaceData: typeof swapTexture = swapTexture,
): Promise<SourcedTextureResult> {
  try {
    const result = await applySet(set, layer, opts, application, replaceData);
    if (result.failures.length) console.warn(`[sourcedTextures] ${target}: ${result.failures.join('; ')}`);
    return { target, ...result };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.warn(`[sourcedTextures] ${target}: ${message}`);
    return { target, applied: false, failures: [message] };
  }
}

/**
 * Terrain hookup — called by createSplatMaterial after the procedural layers
 * exist. Swaps each layer's textures in place when loaded and exposes one
 * settlement promise so presentation snapshots cannot race the async swap.
 * @param {string} mapId map id ('verdant'|'desert'|'winter'|'urban')
 * @param {object} layers { G, D, R, M } of { albedo, normal } CanvasTextures
 * @param {object} S splat cfg (explicit sourced palette and M roughness multiplier)
 * Resolves with success/failure receipts after every requested layer settles.
 */
export function applySourcedTerrain(
  mapId: string,
  layers: Partial<Record<LayerKey, TextureLayer>>,
  S: SourcedTerrainSettings = {},
  application: SourcedTextureApplicationOptions = {},
): Promise<SourcedTextureResult[]> {
  const plan: TerrainPlan = TERRAIN_PLAN[resolveSourcedTerrainPalette(mapId, S)];
  const jobs: Array<Promise<SourcedTextureResult>> = [];
  for (const key of ['G', 'D', 'R', 'M'] as const) {
    const planEntry = plan[key];
    const layer = layers[key];
    if (!planEntry || !layer) continue;
    const entry: TerrainPlanOptions = typeof planEntry === 'string'
      ? { set: planEntry }
      : planEntry;
    const roughMul = (key === 'M' ? (S.mudRough ?? 1) : 1) * (entry.roughMul ?? 1);
    jobs.push(sourceJob(`terrain ${mapId}/${key}`, entry.set, layer, {
      roughInAlpha: true, roughMul, tint: plannedLayerTint(entry, S.sourcedTint?.[key]),
      desat: entry.desat ?? SET_DESAT[entry.set] ?? 0, lift: entry.lift ?? 0,
    }, application));
  }
  return Promise.all(jobs);
}

export interface TerrainSourcePreparation {
  /** Image IO only: callers never need to await this to start building. */
  ready: Promise<void>;
  /** Async terrain alone requests an already-loaded layer at its checkpoint. */
  prepareLayer?(key: LayerKey): Promise<void>;
  tryCreateLayer(key: LayerKey, anisotropy: number): TextureLayer | null;
  apply(layers: Partial<Record<LayerKey, TextureLayer>>): Promise<SourcedTextureResult[]>;
  /** Final build/world cancellation, never temporary GPU suspension. */
  cancel(): void;
}

interface PreparedTerrainEntry {
  set: keyof typeof SETS;
  opts: ComposeOptions;
  images: LoadedTextureSet | null;
  composed: ReturnType<typeof composeSet>;
  created: WeakSet<TextureLayer>;
}

function sourcedCanvasTexture(
  canvas: HTMLCanvasElement, anisotropy: number, srgb: boolean,
): THREE.CanvasTexture {
  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.anisotropy = anisotropy;
  if (srgb) texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

/**
 * Async map builds overlap source downloads with height/horizon preparation.
 * Source IO alone never composes. Async consumers opt into per-layer worker
 * checkpoints, only for already-settled images; pending IO retains the original
 * procedural painter and source-readiness swap. Prepared output is CPU canvas
 * data, not a speculative Texture owner. Authoring remains synchronous.
 */
export function prepareSourcedTerrain(
  mapId: string, settings: SourcedTerrainSettings = {},
  { worker = false }: Pick<SourcedTextureApplicationOptions, 'worker'> = {},
): TerrainSourcePreparation {
  const plan: TerrainPlan = TERRAIN_PLAN[resolveSourcedTerrainPalette(mapId, settings)];
  const entries = new Map<LayerKey, PreparedTerrainEntry>();
  const jobs: Promise<void>[] = [];
  const abort = new AbortController();
  const application = { worker, signal: abort.signal };
  for (const key of ['G', 'D', 'R', 'M'] as const) {
    const value = plan[key];
    if (!value) continue;
    const entry = typeof value === 'string' ? { set: value } : value;
    const prepared: PreparedTerrainEntry = {
      set: entry.set,
      opts: {
        roughInAlpha: true,
        roughMul: (entry.roughMul ?? 1) * (key === 'M' ? settings.mudRough ?? 1 : 1),
        tint: plannedLayerTint(entry, settings.sourcedTint?.[key]), desat: entry.desat ?? SET_DESAT[entry.set] ?? 0, lift: entry.lift ?? 0,
      },
      images: null, composed: null, created: new WeakSet(),
    };
    entries.set(key, prepared);
    jobs.push(loadSetImages(entry.set).then((images) => { prepared.images = images; }, () => {
      // The legacy source job reports construction/Canvas failures if used.
      // Merely prefetching must neither reject nor replace the fallback.
    }));
  }
  return {
    ready: Promise.all(jobs).then(() => {}),
    ...(worker ? { async prepareLayer(key: LayerKey): Promise<void> {
      const entry = entries.get(key);
      if (!entry?.images || abort.signal.aborted) return;
      try {
        const composed = await composeSetAsync(entry.set, entry.images, entry.opts, abort.signal);
        if (!abort.signal.aborted) entry.composed = composed;
      } catch {
        // The same source job below owns reporting and the exact fallback.
      }
    } } : {}),
    tryCreateLayer(key, anisotropy) {
      const entry = entries.get(key);
      if (!entry?.images || abort.signal.aborted) return null;
      // A failed source composition must retain the same fallback policy as
      // sourceJob, not turn an optional image into a map-loading failure.
      let composed: ReturnType<typeof composeSet>;
      try { composed = worker ? entry.composed : composeSet(entry.set, entry.images, entry.opts); }
      catch { return null; }
      if (!composed) return null;
      // A tier switch after the awaited checkpoint cannot publish old-size
      // output or reintroduce a synchronous cache miss in this constructor.
      if (worker && composed.albedo.width !== Math.min(entry.images.color!.width, texSize(1024))) return null;
      const layer = {
        albedo: sourcedCanvasTexture(composed.albedo, anisotropy, true),
        normal: sourcedCanvasTexture(composed.normal, anisotropy, false),
      };
      entry.created.add(layer);
      return layer;
    },
    apply(layers) {
      const pending: Partial<Record<LayerKey, TextureLayer>> = {};
      const direct: SourcedTextureResult[] = [];
      for (const key of ['G', 'D', 'R', 'M'] as const) {
        const layer = layers[key];
        const entry = entries.get(key);
        if (!abort.signal.aborted && layer && entry?.images && entry.created.has(layer)) {
          const target = `terrain ${mapId}/${key}`;
          const failures = entry.images.failures;
          if (failures.length) console.warn(`[sourcedTextures] ${target}: ${failures.join('; ')}`);
          direct.push({ target, applied: true, failures });
        } else if (layer) pending[key] = layer;
      }
      return applySourcedTerrain(mapId, pending, settings, application).then((late) =>
        [...direct, ...late].sort((a, b) =>
          'GDRM'.indexOf(a.target.slice(-1)) - 'GDRM'.indexOf(b.target.slice(-1))));
    },
    cancel() {
      // (battle-spikes-253) a plain reason: abort() with none makes a DOMException whose captured stack holds the frames'
      // receivers — the disposing world among them — for as long as the signal lives (the memory probe's retainer path)
      abort.abort('cancelled');
      for (const entry of entries.values()) entry.composed = null;
    },
  };
}

/**
 * The boulders' photographed stone (the scenery lane, gauntlet wave 66: "the same orange-peel bump texture on every
 * facet" — the procedural tile was the constant, whatever the form). The boulders wear the map's own terrain rock
 * layer: its photo set and its treatment (tint, desaturation, lift) as the terrain plan routes them — so a map whose
 * rock layer changes (a pale bedded limestone, say) dresses its boulders in it too — with its occlusion multiplied into
 * the albedo. A rock layer that is not stone (a cobbled street, a vegetated bank) or a procedural one leaves the
 * boulders the terrain's rock photograph. Same in-place swap contract as the building sets: the procedural
 * tile stays the fallback of record. When the stone lands, `onStone` receives the composite's linear mean per channel:
 * the boulder material divides the stone's structure out about it (rockDressing.ts applyRockShaderHook), so the
 * lithology keeps its colour whatever the layer's tint. The photos are the terrain's (one decode, the shared image
 * cache); the composite is the boulders' own (its occlusion in the albedo, no roughness in alpha).
 */
const NOT_STONE: ReadonlySet<string> = new Set(['grass', 'dryGrass', 'dirt', 'sand', 'snow', 'cobble']);

/** The linear mean per channel of a composed albedo canvas (a strided sample), or null where it cannot be read. */
function linearMeanOf(canvas: unknown): [number, number, number] | null {
  try {
    const c = canvas as HTMLCanvasElement;
    const ctx = c.getContext('2d', { willReadFrequently: true });
    if (!ctx || !c.width || !c.height) return null;
    const data = ctx.getImageData(0, 0, c.width, c.height).data;
    const lin = (v: number): number => { const x = v / 255; return x <= 0.04045 ? x / 12.92 : detMath.pow((x + 0.055) / 1.055, 2.4); };
    let r = 0, g = 0, b = 0, n = 0;
    for (let i = 0; i < data.length; i += 4 * 7) { r += lin(data[i]); g += lin(data[i + 1]); b += lin(data[i + 2]); n++; }
    return n > 0 && r > 0 && g > 0 && b > 0 ? [r / n, g / n, b / n] : null;
  } catch {
    return null;
  }
}

export function applySourcedRock(
  layer: TextureLayer,
  mapId: string,
  settings: SourcedTerrainSettings = {},
  application: SourcedTextureApplicationOptions = {},
  onStone: ((linearMean: [number, number, number]) => void) | null = null,
): Promise<SourcedTextureResult[]> {
  const row = TERRAIN_PLAN[resolveSourcedTerrainPalette(mapId, settings)].R;
  const entry: TerrainPlanOptions | null = row == null ? null : typeof row === 'string' ? { set: row } : row;
  const stone: TerrainPlanOptions = entry && !NOT_STONE.has(entry.set) ? entry : { set: 'rock' };
  const tint = stone === entry ? plannedLayerTint(stone, settings.sourcedTint?.R) : null;
  return sourceJob(`boulders ${mapId}/stone`, stone.set, { albedo: layer.albedo, normal: layer.normal },
    { roughInAlpha: false, tint, desat: stone.desat ?? 0, lift: stone.lift ?? 0 }, application).then((result) => {
    if (result.applied && onStone) {
      const mean = linearMeanOf(layer.albedo.image);
      if (mean) onStone(mean);
    }
    return [result];
  });
}

// Per-map albedo tints for the sourced building sets (multiplies RGB after
// AO) — the raw CC0 sets ignore cfg.props.tones, so desert adobe stayed white
// without these. (building-tex-diet-278: the roof and stone rows went with the
// retired roof tiles and brick sets.)
const BUILDING_TINTS = {
  urban:  { plaster: { tint: [0.94, 0.86, 0.74], desat: 0.16 } }, // Steinburg lime render
  ruinspires: {
    plaster: { tint: [0.72, 0.62, 0.52], desat: 0.22 },
    wood: { tint: [0.62, 0.54, 0.44], desat: 0.24 },
  },
  blackglass: {
    plaster: { tint: [0.67, 0.59, 0.50], desat: 0.24 },
    wood: { tint: [0.57, 0.50, 0.42], desat: 0.24 },
  },
  skybridge: {
    plaster: { tint: [0.91, 0.75, 0.59], desat: 0.12 },
    wood: [0.73, 0.61, 0.46],
  },
  desert: { plaster: [1.08, 0.92, 0.70], wood: [1.05, 0.95, 0.80] }, // sand-plaster adobe
  // maps r1 (ADDITIVE):
  coastal: { plaster: [1.04, 1.02, 0.96], wood: { tint: [0.82, 0.83, 0.84], desat: 0.30 } }, // whitewash + salt-silvered timber
  autumn:  { plaster: [1.02, 0.97, 0.88], wood: [0.94, 0.86, 0.74] },   // warm farm render + aged oak
  orchard: { plaster: [1.02, 0.97, 0.88], wood: [0.94, 0.86, 0.74] },
  steppe:  { plaster: [1.06, 1.0, 0.86], wood: [1.0, 0.92, 0.78] },     // sun-baked khutor lime wash
  railyard: {
    plaster: { tint: [0.84, 0.83, 0.80], desat: 0.25 },                 // soot-dulled render
    wood: { tint: [0.78, 0.76, 0.72], desat: 0.20 },
  },
  frontier: { plaster: [1.0, 0.96, 0.86], wood: [0.92, 0.84, 0.70] },
  fjord: {
    plaster: [1.03, 1.04, 1.02],
    wood: { tint: [0.72, 0.76, 0.78], desat: 0.38 },
  },
  delta: { plaster: [1.04, 0.96, 0.78], wood: [0.80, 0.70, 0.53] },
  badlands: { plaster: [1.08, 0.79, 0.58], wood: [0.83, 0.69, 0.52] },
  monsoon: { plaster: [0.78, 0.81, 0.72], wood: [0.67, 0.66, 0.54] },
  caldera: {
    plaster: { tint: [0.65, 0.53, 0.42], desat: 0.26 },
    wood: [0.57, 0.47, 0.36],
  },
  foundry: {
    plaster: { tint: [0.82, 0.71, 0.59], desat: 0.20 },
    wood: { tint: [0.64, 0.54, 0.43], desat: 0.18 },
  },
} satisfies Record<string, Partial<Record<BuildingBucket, BuildingTint>>>;

export type BuildingPaletteId = keyof typeof BUILDING_TINTS;

interface SourcedBuildingSettings {
  sourcedPalette?: BuildingPaletteId;
}

export function resolveSourcedBuildingPalette(
  mapId: string,
  settings: SourcedBuildingSettings = {},
): string {
  return settings.sourcedPalette ?? mapId;
}

export function sourcedBuildingTintPolicy(
  mapId: string,
  bucket: BuildingBucket,
): BuildingTint | null {
  if (!Object.hasOwn(BUILDING_TINTS, mapId)) return null;
  const palette: Partial<Record<BuildingBucket, BuildingTint>> = BUILDING_TINTS[mapId as BuildingPaletteId];
  return palette[bucket] ?? null;
}

/**
 * The maps whose stone is brick (their field walls keep the coursed module and breach as brick, props.ts). Named for the
 * sourced brick print they once wore (retired, building-tex-diet-278); the list is the maps' masonry, not a texture.
 */
export function sourcedStoneIsBrick(mapId: string): boolean {
  // maps r1: the rail yard's industrial halls are brick like the town's
  return mapId === 'urban' || mapId === 'railyard' || mapId === 'foundry' || mapId === 'caldera'
    || mapId === 'ruinspires' || mapId === 'blackglass' || mapId === 'skybridge';
}

/**
 * Village building hookup — called by props.ts after the procedural building textures exist: the plaster and timber
 * buckets a map's regional kit opts into take the sourced photo sets in place. Same in-place swap contract as the terrain.
 */
export function applySourcedBuildings(
  sets: Partial<Record<BuildingBucket, TextureLayer>>,
  mapId: string,
  settings: SourcedBuildingSettings = {},
  application: SourcedTextureApplicationOptions = {},
): Promise<SourcedTextureResult[]> {
  // Inherit color policy only. The actual map keeps its existing sourced
  // buckets and texture dimensions.
  const paletteId = resolveSourcedBuildingPalette(mapId, settings);
  const plan: Record<BuildingBucket, keyof typeof SETS> = { plaster: 'plaster', wood: 'wood' };
  const jobs: Array<Promise<SourcedTextureResult>> = [];
  for (const [bucket, setKey] of Object.entries(plan)) {
    const bucketKey = bucket as BuildingBucket;
    const layer = sets[bucketKey];
    if (!layer || !setKey) continue;
    const tint = sourcedBuildingTintPolicy(paletteId, bucketKey);
    const opts: ComposeOptions = tint === null
      ? { tint: null }
      : isTint(tint) ? { tint } : tint;
    jobs.push(sourceJob(`building ${mapId}/${bucket}`, setKey, layer,
      { roughInAlpha: false, ...opts }, application, replaceSourcedBuildingDataImage));
  }
  return Promise.all(jobs);
}
