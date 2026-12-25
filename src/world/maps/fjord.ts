// fjord.js — cold-water harbor approaches with a clipped coastal road grid,
// fishing yards, stone settlement, steep conifer shoulders and a deep bay.
//
// Reference: the arms of the Ofotfjord and Bjerkvik at the head of the Herjangsfjord, Nordland, May 1940. Three arms of
// the fjord reach in from the sea between steep peninsulas of ice-ground gneiss; the harbour town stands on the strip
// between the terraces and the quays at their heads, its painted board houses along the harbour road, its red quay
// warehouses (sjøhus), the fish plant and the boathouses (naust) at the water, the stockfish racks (hjell) on the shore,
// the white chapel; spruce and birch on the shoulders above. In May 1940 the Allied landings at Bjerkvik and the
// fighting for Narvik burnt much of the village.
//
// The town and the harbour (map revival lane 2, 2026-10-05; the owner: every map as new as Verdant): the nordland kit
// (maps/regional/nordland.ts) builds every building as Nordland's own — houses of boards painted white lead, falu red
// or ochre on granite footings, white corner boards and window casings, slate roofs, the bislag porches, the
// two-storey Nordland houses with their glassed verandas, the landhandel, the sjøhus with the loading doors stacked up
// the gable under the hoist beam, the fish plant on its deck of piles, the storehouses with their loading platforms,
// the naust of dry stone, the hjell, the chapel with its spire, the houses burnt in 1940; the yards white-fenced round
// their potato beds; the fishermen's shack is a red rorbu. (The harbour faces of the two rock peninsulas and the south
// headland already fall 25-28 m to the water at 60-70 degrees: the arms' bank law grades them over ~15 m, and a
// landform's geology cannot steepen what that blend sets, so their ground stays the PR head's.)

import { gully, talusFan } from './geology.ts';
import { WRECK_CASTS } from './wreckCasts.ts';
import { BUILDING_STYLES } from './buildingStyleTable.ts';

const clamp01 = (x: number) => Math.max(0, Math.min(1, x));

export default {
  id: 'fjord',
  name: 'Nordhavn Fjord',
  blurb: 'A cold fjord harbor where cliff roads descend into a battered fishing town',
  terrain: {
    hillScale: 1.22, microScale: 0.92, rimH: 42, softLakes: true,
    coastRimFadeM: 90, // round 47 follow-up: the peninsulas between the arms climb to the rim over 90 m, not in one block
    // round 47 follow-up (2026-09-23, owner: "evident right angle with shore and water at the border"): three fjord ARMS
    // instead of three round bays — each disc is a westward lobe (stations start east and wind toward +z: 8 is the head,
    // 4 and 12 the narrow flanks at 0.44–0.50), the arms share one mouth past the red line, and two rock peninsulas
    // (the ridges below) run between them; the harbour terraces meet the heads at x ≈ 250–290 as before. The banks
    // grade over 0.14 of the local radius (15 m on a flank, 35 m at a head) — the fitted third of the radius pulled the
    // peninsulas down to the water level and buried their ridges.
    // No beached boats: a clinker hull on a 0.14 R rock bank buries its tips (beachedBoat.selftest); the three jetties,
    // buoys and driftwood keep the harbour dressing.
    lakes: [
      { x: 438, z: -142, r: 188, depth: 2.4, level: -8.2, shelfM: 10, bankBand: 1.14, boats: 0,
        radii: [1.00, 0.96, 0.82, 0.60, 0.46, 0.50, 0.68, 0.93, 1.00, 0.94, 0.70, 0.52, 0.46, 0.58, 0.80, 0.96] },
      { x: 466, z: 70, r: 176, depth: 2.4, level: -8.2, shelfM: 10, bankBand: 1.14, boats: 0,
        radii: [1.00, 0.96, 0.80, 0.58, 0.44, 0.50, 0.70, 0.95, 1.00, 0.95, 0.70, 0.50, 0.44, 0.56, 0.78, 0.96] },
      { x: 442, z: 262, r: 152, depth: 2.4, level: -8.2, shelfM: 10, bankBand: 1.14, boats: 0,
        radii: [1.00, 0.96, 0.82, 0.60, 0.50, 0.56, 0.72, 0.94, 1.00, 0.95, 0.74, 0.54, 0.46, 0.56, 0.80, 0.96] },
    ],
    marshes: [{ x: 286, z: -218, r: 36, dip: 1.0 }],
    // 2026-10-03 (maps lane B): the north end of the two central roads crosses the terrace scarp under the northern
    // deployment (8-9 m in 30 m) on a diagonal instead of straight up it — 21-26 % at terrain seed 1337 — and then runs
    // north in parallel, 12 m apart, to the shared border cut roadBorderCorridor.ts grades
    // (alignFjordNorthernRoadGrades); the northern cross road meets the east road on the flat below the scarp, where
    // the two stand at one height.
    roads: { paths: [
      [[-398, -454], [-346, -278], [-318, -82], [-338, 116], [-286, 302], [-220, 474]],
      [[-126, -464], [-74, -286], [-32, -114], [18, 44], [62, 226], [36, 330], [106, 394], [106, 440]],
      [[214, -432], [228, -274], [202, -104], [222, 62], [190, 220], [172, 330], [118, 394], [118, 440]],
      [[-330, -204], [-192, -154], [-48, -96], [88, -52], [212, -94]],
      [[-312, 224], [-164, 198], [-28, 224], [102, 284], [180, 300]],
    ] },
    village: { x0: -210, x1: 254, z0: -286, z1: 278, cx: 18, cz: -8, feather: 48, flatten: 0.72, relief: 0.22 },
    landforms: [
      { kind: 'ridge', x: -272, z: 24, length: 420, width: 92, height: 11.5, yawDeg: 8, corridorScale: 0.78 },
      { kind: 'ridge', x: 118, z: 286, length: 230, width: 74, height: 7.4, yawDeg: 72 },
      { kind: 'ridge', x: 62, z: -292, length: 210, width: 68, height: 6.8, yawDeg: 76 },
      { kind: 'ridge', x: -42, z: 34, length: 250, width: 62, height: 7.6, yawDeg: 42, corridorScale: 0.76, settlementScale: 0.62 },
      { kind: 'ridge', x: 176, z: -108, length: 190, width: 54, height: 6.2, yawDeg: -38, corridorScale: 0.74, settlementScale: 0.64 },
      { kind: 'knoll', x: -112, z: 188, rx: 78, rz: 62, height: 6.4, yawDeg: -24 },
      { kind: 'basin', x: 252, z: 32, rx: 98, rz: 150, height: -3.2, yawDeg: 3, wetScale: 0.8 },
      // round 47 follow-up: the rock peninsulas between the fjord arms and the walls outside them — the arms' water
      // flattening wins inside the lobes, so each ridge's flanks drop straight into the fjord
      { kind: 'ridge', x: 395, z: -32, length: 210, width: 50, height: 13.0, yawDeg: 0 },
      { kind: 'ridge', x: 395, z: 170, length: 210, width: 46, height: 12.0, yawDeg: 0 },
      { kind: 'ridge', x: 430, z: -268, length: 170, width: 56, height: 12.0, yawDeg: -4 },
      { kind: 'ridge', x: 430, z: 378, length: 160, width: 56, height: 11.0, yawDeg: 4 },
      // 2026-10-03 (maps lane B): glacial geology (geology.ts). Roches moutonnées on the heights outside the town — the
      // ice that dug the fjord flowed east, so each knob rises gently from the west and breaks off steep to the east (a
      // long low dome with a short steep one at its lee end); two gullies cut the western heights' south face; and
      // scree cones lie at the feet of the two rock peninsulas on the harbour side.
      { kind: 'knoll', x: -400, z: -140, rx: 30, rz: 18, height: 3.0, yawDeg: 4 },
      { kind: 'knoll', x: -384, z: -139, rx: 10, rz: 14, height: 2.0, yawDeg: 4 },
      { kind: 'knoll', x: -432, z: -30, rx: 28, rz: 17, height: 2.8, yawDeg: -6 },
      { kind: 'knoll', x: -417, z: -32, rx: 10, rz: 13, height: 1.8, yawDeg: -6 },
      { kind: 'knoll', x: -384, z: 182, rx: 30, rz: 18, height: 3.2, yawDeg: 10 },
      { kind: 'knoll', x: -368, z: 185, rx: 10, rz: 14, height: 2.0, yawDeg: 10 },
      { kind: 'knoll', x: 300, z: -300, rx: 26, rz: 16, height: 2.6, yawDeg: -8 },
      { kind: 'knoll', x: 314, z: -302, rx: 9, rz: 12, height: 1.8, yawDeg: -8 },
      ...gully(-400, -70, -404, -10, 3.2, 11, 5),
      ...gully(-296, -66, -300, -8, 3.0, 10, -5),
      ...talusFan(350, -20, 310, -22, 36, 1.8),
      ...talusFan(352, 150, 312, 152, 34, 1.7),
    ],
  },
  spawns: {
    player: { x: -310, z: -350 },
    // 2026-10-03 (maps lane B, after the bots lane's deployment finding): bravo deploys in a 4 x 2 block, the rotation
    // of alpha's (8 m columns, 10 m rows; pad k is the rotation of alpha's slot k), 17 m west of its old line's centroid
    // (-7, 384), on the flattest ground near it. Its seven pads had spread about 430 m along the north edge while
    // alpha's seven start in a block, and the bots lane's swap test on Titan Gorge showed that such a lean follows the
    // deployment, not the team. The anchors the objectives derive from barely move.
    enemies: [
      { x: -9, z: 375 }, { x: -17, z: 375 }, { x: -25, z: 375 }, { x: -33, z: 375 },
      { x: -9, z: 385 }, { x: -17, z: 385 }, { x: -25, z: 385 },
    ],
  },
  splat: {
    grassTone: (h: number, s: number, l: number) => [0.39, clamp01(s * 0.34), clamp01(l * 0.82 + 0.03)],
    dirtTone: (h: number, s: number, l: number) => [0.09, clamp01(s * 0.28), clamp01(l * 0.88)],
    rockTone: (h: number, s: number, l: number) => [0.58, clamp01(s * 0.18), clamp01(l * 0.92 + 0.04)],
    mudTone: (h: number, s: number, l: number) => [0.54, clamp01(s * 0.85), clamp01(l * 0.68)],
    seaLake: true, seaFoam: 0.54, seaRamp: [0.22, 0.58], iceDrift: 0.08,
    marshGloss: 0.94, iceSky: [0.24, 0.39, 0.50],
    // map revival lane 2, round 2 (gauntlet wave 111b: "uniform green felt ... a brown spring ground palette"): May 1940 in
    // Ofoten, a fortnight after the snow: last year's grass straw-brown over the new shoots, the moss dark under it
    tintA: [0.98, 0.97, 0.80], tintB: [0.76, 0.84, 0.64], tintC: [1.05, 1.02, 0.84],
    // round 5 (wave 243: "a chocolate-mud road with glossy blue-black rut stripes"): the gravel road a dry grey-brown, a
    // quarter of the rain standing in its ruts (roadPuddles; the default 1 lays a sheet of sky down each)
    roadTint: [0.8, 0.81, 0.83], roadPuddles: 0.25, midRelief: 0.94,
    // round 3 (wave 129: "one smooth lime-green grass carpet") took the steppe's withered grass under an olive cast;
    // round 4 (wave 189: "a dead-flat, near-black bare-earth plane dotted with white pebbles ... scorched or unfinished
    // ground"): a Nordland meadow in early summer — the fjord row's own grass, a shade brighter and toward green-yellow
    // (under round 2's warm macro tints the sward's albedo ~0.096/0.141/0.018 linear; the PR head's ~0.075/0.119/0.022).
    // (pair15: a blue lift, 1.0/0.92/1.5, read grey-blue in the street's light — the sky's fill already carries the blue)
    // (look-288) the scanned turf carries its own dead grass: greener under it
    sourcedTint: { G: [1.12, 1.42, 0.95] },
    // the dirt on the tracks and the yards only: the noise-worn field patches grazed turf (was the default 0.84)
    wornDirtStrength: 0.35,
    // the gneiss breaks the sod in places: the outcrop patches take rock from ~15 degrees (the knolls' and roches
    // moutonnées' flanks), the level fields stay turf
    slopeGrassHold: -0.05,
    // round 3 (wave 129: the peninsulas' cliffs "one smooth, uniformly grey vertical wall ... no ledges, joints or
    // glacial rounding"): the gneiss's sheeting and joints drawn on the steep rock only (the material's beds, partings,
    // joint blocks and varnish streaks, as Aegis's walls); a geology on the peninsula ridges themselves moved the
    // props' stream (any height change re-seats every later rock and tree) onto zone 1's apron. At 0.1 (pair10) the wall
    // still read smooth; at 0.18 the joint blocks and the varnish streaks are drawn in full (the material's law: from 0.16)
    strata: 0.18,
  },
  vegetation: {
    // round 2 (wave 111b: "a monoculture of repeated conifers with no birch anywhere"): Ofoten's woods are downy birch on
    // the lower slopes, a few Scots pine on the rock, spruce only in the planted stands; in May the birches are bare twigs
    // just breaking into a pale green haze
    // (round 3, wave 129: "palm- or umbrella-crowned trees on the ridges": the Scots pine's high crown on its bare red
    // trunk read as a parasol pine on the headlands) the mix stays round 2's: with the pines cut to a few, the woods'
    // concealment fell with them and the default bot match ran 168 s (median of four, under the 3-minute floor; with this
    // mix and the rest of round 3, 184 s). The pine's crown is the trees lane's to reshape.
    species: ['birch', 'pine', 'spruce'], clusterMix: [['birch', 0.62], ['pine', 0.24], ['spruce', 0.14]],
    loneMix: [['birch', 0.66], ['pine', 0.26], ['spruce', 0.08]], rimMix: [['birch', 0.50], ['pine', 0.30], ['spruce', 0.20]],
    palettes: {
      birch: { birchLeaves: true, cardHue: 0.2, cardSat: 0.16, cardL0: 0.44,
        texTone: (h: number, s: number, l: number): [number, number, number] => [clamp01(0.2 + (h - 0.25) * 0.2), clamp01(s * 0.42 + 0.06), clamp01(l * 0.96 + 0.1)],
        canopy: { hue: 0.2, sat: 0.2, l0: 0.38, l1: 0.54 }, jitterHue: 0.5 },
    },
    // map pass 2026-09-12: the harbour terraces read as smooth lawn; dwarf
    // spruce scrub and more coastal rock give the slopes a fjord texture.
    // (wave 111b: "evenly spaced identical lime-green grass billboards") the sward short and thin after the snow, last year's
    // straw over the new blades; round 4 (wave 189: "a few yellow tufts" on bare ground): the early summer's sward, most
    // of the ground covered (0.8, the PR head's 0.78), the blades green-yellow and each card keeping its own shades (the hue follows the
    // texture's, a little yellower where it is pale)
    clusterCount: 86, loneCount: 146, rimCount: 132, grassDensity: 0.8,
    grassTexTone: (h: number, s: number, l: number): [number, number, number] => [clamp01(0.21 + (h - 0.25) * 0.35 - (l - 0.5) * 0.05), clamp01(s * 0.42 + 0.08), clamp01(l * 0.84 + 0.08)],
    // (wave 189: "dotted with white pebbles") fewer field stones, and a lichened gneiss grey at the turf's value
    litter: { density: 0.45, stones: 0.6, clods: 0.35, splinters: 0.45, stoneTint: [0.105, 0.11, 0.1] },
    bushCount: 1.15, bushSpecies: 'spruce',
  },
  props: {
    // map revival lane 2 (2026-10-05): the nordland kit (maps/regional/nordland.ts)
    architecture: BUILDING_STYLES.fjord.kit,
    plan: ['fishery', 'netyard', 'depot', 'logcabin', 'alpine',
      'warehouse', 'boatshed', 'chapel', 'cornershop', 'ruin', 'netyard', 'depot', 'logcabin',
      'warehouse', 'boatshed', 'netyard', 'logcabin', 'alpine', 'depot', 'woodshed', 'chapel',
      'boatshed', 'warehouse', 'logcabin', 'ruin', 'netyard', 'depot'],
    destructibleBuildings: ['fishershack', 'saunahut', 'alpinerefuge', 'fieldhut'],
    tacticalBeats: [
      // 2026-10-03 (maps lane B): the gate moves from (-286, 62), 33 m from Verdant's western post, down the cliff road
      // to its southern bend (the layout brief's skeleton rule: no strongpoint within 60 m of one of Verdant's)
      { id: 'western-cliff-gate', role: 'brawl', x: -312, z: 20, yawDeg: 6,
        structure: 'alpinerefuge', redoubt: true, outcrop: { count: 7, radius: 11 }, wreck: true, wreckOffsetZ: -16 },
      { id: 'harbor-watch', role: 'scout', x: 206, z: -184, yawDeg: -12,
        structure: 'fishershack', outcrop: { count: 4, radius: 8, scaleMax: 2.7 } },
      { id: 'northern-service-yard', role: 'support', x: -252, z: 286, yawDeg: 28,
        structure: 'fieldhut', redoubt: true, outcrop: { count: 5, radius: 9 }, wreck: true, wreckOffsetX: 15 },
    ],
    // 2026-10-03 (maps lane B, gauntlet wave 28: "the town and an inland lighthouse sit on a wide, flat meadow … an
    // Atlantic coastal plain rather than a fjord harbour"): the town is the harbour's — its buildings, plaza and street
    // dressing stand on the strip between the terraces' lower slopes and the quay at the heads of the south and middle
    // arms, along the harbour road (the east road), not across the middle of the map, and clear of the harbour zone's
    // disc (150, -110); the terrain keeps its graded village ground and the scatter keeps off all of it, so the lanes,
    // sight lines and objectives keep their bands. The lighthouse stands on the south
    // headland's crest, 21 m over the water 20 m below it, where the roadside plan had put it 300 m inland.
    town: { x0: 170, x1: 254, z0: -236, z1: 166, cx: 214, cz: -40 },
    // (the map-content lane, 2026-10-10; the owner: Nordhavn "very bare") the farms of the valley floor round Bjerkvik in
    // May 1940: the graded meadow the town left when it moved onto the quay (e13c91de9) stood empty, the props' scatter and
    // the trees keeping off all of it. Each farm's tun: the farmhouse with its front to the road, the barn behind it, the
    // (the blind critics, 2026-10-15: the base kit's farmhouse stood as "a windowless whitewashed box, not Norwegian") each
    // farmhouse plot is the nordland kit's two-storey house (its 'alpine' plot: the boarded våningshus with its windows and
    // glassed veranda up the gable; the kit has no farmhouse of its own)
    // stabbur beside the yard and a hay rack out in the infield (landmarks below), up to seven farms a side of the middle,
    // every footprint clear of the roads' cores, the zone discs, the trees' trunks and the town. The sites stand after the
    // roadside plan (the town places exactly as before) and each draws from its own stream (terrace), the lighthouse too.
    plannedSitesAfterPlan: true,
    plannedSites: [{ structure: 'lighthouse', x: 392, z: -32, yawDeg: 270, terrace: true },
      { structure: 'alpine', x: -17.0, z: -29.0, yawDeg: 108, terrace: true },
      { structure: 'barn', x: -42.2, z: -35.5, yawDeg: 108, terrace: true },
      { structure: 'alpine', x: -83.0, z: -277.0, yawDeg: 104, terrace: true },
      { structure: 'barn', x: -104.3, z: -271.7, yawDeg: 104, terrace: true },
      { structure: 'alpine', x: 165.0, z: -159.0, yawDeg: 81, terrace: true },
      { structure: 'barn', x: 145.5, z: -176.3, yawDeg: 81, terrace: true },
      { structure: 'alpine', x: 133.0, z: -55.0, yawDeg: -161, terrace: true },
      { structure: 'barn', x: 126.9, z: -29.6, yawDeg: -161, terrace: true },
      { structure: 'alpine', x: -45.0, z: -213.0, yawDeg: -76, terrace: true },
      { structure: 'barn', x: -23.7, z: -218.3, yawDeg: -76, terrace: true },
      { structure: 'alpine', x: 17.0, z: 287.0, yawDeg: 76, terrace: true },
      { structure: 'barn', x: -4.3, z: 281.7, yawDeg: 76, terrace: true },
      { structure: 'alpine', x: 29.0, z: 25.0, yawDeg: -72, terrace: true },
      { structure: 'barn', x: 49.9, z: 18.2, yawDeg: -72, terrace: true },
      { structure: 'alpine', x: -217.0, z: 235.0, yawDeg: -170, terrace: true },
      { structure: 'barn', x: -213.2, z: 256.7, yawDeg: -170, terrace: true },
      { structure: 'alpine', x: 165.0, z: 145.0, yawDeg: 79, terrace: true },
      { structure: 'barn', x: 143.4, z: 140.8, yawDeg: 79, terrace: true },
      { structure: 'alpine', x: 163.0, z: 285.0, yawDeg: -12, terrace: true },
      { structure: 'barn', x: 167.6, z: 263.5, yawDeg: -12, terrace: true },
      { structure: 'alpine', x: -95.0, z: 223.0, yawDeg: 169, terrace: true },
      { structure: 'barn', x: -99.2, z: 244.6, yawDeg: 169, terrace: true },
      { structure: 'alpine', x: 57.0, z: 159.0, yawDeg: -76, terrace: true },
      { structure: 'barn', x: 78.3, z: 153.7, yawDeg: -76, terrace: true },
    ],
    landmarks: [
      { kind: 'stabbur', x: -28.6, z: -38.9, yawDeg: 108, ground: 'veto', name: 'a farm stabbur on its stilts' },
      { kind: 'hayRack', x: -58.8, z: -15.4, yawDeg: 108, ground: 'veto', name: 'a hay rack in the infield' },
      { kind: 'stabbur', x: -93.9, z: -287.7, yawDeg: 104, ground: 'veto', name: 'a farm stabbur on its stilts' },
      { kind: 'hayRack', x: -125.7, z: -266.4, yawDeg: 104, ground: 'veto', name: 'a hay rack in the infield' },
      { kind: 'stabbur', x: 159.1, z: -173.1, yawDeg: 81, ground: 'veto', name: 'a farm stabbur on its stilts' },
      { kind: 'stabbur', x: 123.3, z: -43.2, yawDeg: -161, ground: 'veto', name: 'a farm stabbur on its stilts' },
      { kind: 'hayRack', x: 147.3, z: -13.4, yawDeg: -161, ground: 'veto', name: 'a hay rack in the infield' },
      { kind: 'stabbur', x: -34.1, z: -202.3, yawDeg: -76, ground: 'veto', name: 'a farm stabbur on its stilts' },
      { kind: 'hayRack', x: -2.3, z: -223.6, yawDeg: -76, ground: 'veto', name: 'a hay rack in the infield' },
      { kind: 'stabbur', x: 12.4, z: 272.5, yawDeg: 76, ground: 'veto', name: 'a farm stabbur on its stilts' },
      { kind: 'hayRack', x: -25.7, z: 276.4, yawDeg: 76, ground: 'veto', name: 'a hay rack in the infield' },
      { kind: 'stabbur', x: 40.6, z: 34.9, yawDeg: -72, ground: 'veto', name: 'a farm stabbur on its stilts' },
      { kind: 'hayRack', x: 70.8, z: 11.4, yawDeg: -72, ground: 'veto', name: 'a hay rack in the infield' },
      { kind: 'stabbur', x: -228.4, z: 245.1, yawDeg: -170, ground: 'veto', name: 'a farm stabbur on its stilts' },
      { kind: 'hayRack', x: -209.4, z: 278.3, yawDeg: -170, ground: 'veto', name: 'a hay rack in the infield' },
      { kind: 'stabbur', x: 159.6, z: 130.7, yawDeg: 79, ground: 'veto', name: 'a farm stabbur on its stilts' },
      { kind: 'hayRack', x: 121.8, z: 136.6, yawDeg: 79, ground: 'veto', name: 'a hay rack in the infield' },
      { kind: 'stabbur', x: 151.9, z: 274.5, yawDeg: -12, ground: 'veto', name: 'a farm stabbur on its stilts' },
      { kind: 'stabbur', x: -109.3, z: 228.4, yawDeg: 169, ground: 'veto', name: 'a farm stabbur on its stilts' },
      { kind: 'hayRack', x: -103.4, z: 266.2, yawDeg: 169, ground: 'veto', name: 'a hay rack in the infield' },
      { kind: 'stabbur', x: 67.9, z: 169.7, yawDeg: -76, ground: 'veto', name: 'a farm stabbur on its stilts' },
      { kind: 'hayRack', x: 99.7, z: 148.4, yawDeg: -76, ground: 'veto', name: 'a hay rack in the infield' },
      // the stockfish racks on the harbour's slopes, the cod hung in pairs to dry (a sixth at (231, -43) stood inside the
      // harbour store's footprint, so the composer never built it: dropped, the shard unchanged; 2026-10-25, a seventh at
      // (235, -181) the same — its south end in the building below it, refused as a solid structure on every build since
      // the shard's capture: dropped, the shard unchanged, landmarks.selftest's shard-record check green again)
      { kind: 'fishRack', x: 235, z: 77, yawDeg: -101, ground: 'veto', name: 'a stockfish rack by the harbour' },
      { kind: 'fishRack', x: 233, z: 139, yawDeg: -101, ground: 'veto', name: 'a stockfish rack by the harbour' },
      { kind: 'fishRack', x: 269, z: 65, yawDeg: -94, ground: 'veto', name: 'a stockfish rack by the harbour' },
      { kind: 'fishRack', x: 231, z: 241, yawDeg: -99, ground: 'veto', name: 'a stockfish rack by the harbour' },
    ],
    blockFill: true,
    extraKits: ['coastal'], wallStyle: 'fieldstone', wallStoneChance: 0.72,
    wallRuns: [
      [-296, -156, -210, -120, 2], [-282, 142, -188, 170, 3],
      [-128, -218, -48, -194, 2], [-106, 204, -18, 232, 3],
      [82, -174, 166, -146, 2], [76, 168, 158, 202, 3],
    ],
    // 2026-10-03 (maps lane B): one metre farther back from the carriageway (was [11, 7]) and none in the acute corner
    // of the town crossroads — a warehouse on the town road's bend and a house in that corner reached into the
    // carriageway (the brief's solidPropsInRoad)
    buildingLat: [12, 7], sideSkip: 0.12, maxSpread: 3.0, spacingPad: 8,
    roadBuildingKeepouts: [{ x: 3, z: -67, r: 12 }],
    well: false, hayCrates: false, fences: true, telegraph: true, carts: true, logs: true,
    // (round 3, wave 129: "a heap of white cube-shaped rubble"): the heaps stay (they are the burnt town's cover: at a
    // third of them the default bot match fell to a 168 s median, under the 3-minute floor); their stone is the kit's,
    // now a weathered gneiss grey, not a pale granite (nordland.ts)
    rocks: 330, outcrops: 60, craters: 54, rubblePiles: 18, hedgehogs: 14,
    // the map-vehicles lane (2026-10-06, the period ruling): no tank hulks — the public fleet has no tank of this
    // front's war; the war shows through the burnt period trucks and carts
    sandbagLines: 16, tankWrecks: WRECK_CASTS.fjord,
    // (2026-10-17, the maps lane; the fleet dressing rules 227, props.ts dressingRules) a fence run's module or gate that
    // meets a building's plot is left out; the field works as they were (fieldWorksLevel is off for 227, the coordinator's ruling: its first cuts dropped local cover; 228 seats each module on its own ground)
    dressingRules: { fencesClearBuildings: true },
    inhabit: {
      // (wave 111b: "a fairground-style market stall") no market stall: the quay's own fish trade has the fish plant
      // (round 3, gauntlet wave 129: "a park bench (1940!)") no park benches either
      // (map-content, the valley fill 2026-10-10) the farms' carts and the valley road's traffic of 1940 (the norway1940 fleet)
      stalls: 0, benches: 0, coreClutter: 22, trucks: 8, jeeps: 5, carts: 4, handcarts: 2,
      // map revival lane 2, round 2: Bjerkvik in 1940 had no traffic cones or concrete jersey barriers — the roadside
      // vocabulary is the wharf's cable reels and the road signs
      // (round 3, wave 129: "a flat-shaded green box with three green cylinders") nor a pad transformer's cabinet
      // (round 5, wave 243: "an oversized cable drum" in the chase's foreground) four cable reels, not ten, and the rest of
      // the period budget (mapQuality: 18 pieces) in the roads' direction signs
      drumClusters: 6, camps: 2, modernClutter: { cablespool: 4, roadsign: 14 },
      // round 4 (the coordinator, waves 182-184: no white picket fences off the American maps): the gardens' runs split
      // rails, the nearest to a Norwegian skigard (no colliders, as the pickets)
      roadFence: 'fencerail', yardFence: 'fencerail',
    },
  },
  horizon: {
    // round 5 (gauntlet wave 243, both critics: "smooth, rounded blue-green humps with no exposed rock, cliff bands, gullies
    // or snow", "grassed green to every summit"): the Ofotfjord's walls bare, ice-ground gneiss above the birch line and
    // May snow on their upper half — the treeline at four tenths of the peaks' height (was 0.74), the snowline at a half
    // (was 0.78; the skies lane's panorama shell takes its snow and forest lines from these two), the gneiss a cooler,
    // darker grey (was 0x657077)
    baseHex: 0x42535a, amp: 1.34, style: 'alpine', treeline: 0.42, snowline: 0.52,
    forestHex: 0x213b38, rockHex: 0x585f63, haze: 0.9, grain: 0.58,
    // round 49 (owner audit 2026-09-23, "smooth green cone hill on the rim with a darker cap"): the softened alpine domes
    // never reached the vista's slope-keyed rock, so a hill was one green tint with the altitude-banded summit rock as
    // its cap; above the treeline the turf now greys to heath with gneiss ribs, scree fans and a broken summit
    // (horizon.ts bareRock) — the palette above is unchanged
    bareRock: 1,
    // round 55 (2026-09-24, the round-49 follow-up: the cone hills sit at hT 0.3–0.5, below the treeline that gates the
    // ribs): gneiss knobs and slabs through the turf on the steeper faces below the treeline, inside a halo of scree
    // (horizonVista.ts outcrops) — the palette is still unchanged
    outcrops: 1,
    // the mountains lane (2026-10-02): Fjord keeps its aiguilles — its crest was serrated, not coned (the skyline cone
    // measure, horizonMassif.selftest.mjs: 3 over three seeds), and the carved landform smoothed it into a wall (11)
    massif: false,
  },
  // round 71 (2026-09-25): the volumetric layer's cloudscape (engine/cloudscapes.ts; opt-in, ?clouds=volumetric)
  // 2026-10-13 (the owner on the map wall: "no more of the cloud type depicted in fjord"): Verdant's fair-weather cumulus
  // in place of the broken stratocumulus deck — a Norwegian coast's cumulus over the water, the base lower in the sea air
  // (1100 m), drifting in on the sea wind from the fjord's mouth (250°, 7 m/s aloft as before: the trees' sway and the
  // scene wind keep their strength); the sea fog bank and the town's glow stay; the deck's scud, drizzle and virga go
  clouds: { regime: 'fair-weather-cumulus', windDirDeg: 250, windSpeed: 7, coverage: 0.38, baseM: 1100, thicknessM: 760, streets: 0.4, cirrus: 0.15, farBand: 0.35, fogBank: 0.4, fogBankTopM: 90, nightGlow: 0.2, nightGlowHex: 0xffd2a0 },
  sky: {
    sunElevationDeg: 20, sunAzimuthDeg: 146, turbidity: 5.4, rayleigh: 1.55,
    mieCoefficient: 0.0072, mieDirectionalG: 0.84, fogDensity: 0.00072,
    fogTintHex: 0x8299a4, fogMix: 0.62, envIntensity: 0.26,
    // (2026-10-13: the baked decks the phones show match the cumulus — the cirrus veil 0.9 -> 0.6 and the deck 1.15 -> 1.05,
    // Verdant's; the deck tint a near-white 0xf2f5f6 (was the grey 0xd9e1e2), which the layer's albedo reads by day too)
    cloudOpacity: 1.05, cloudOpacity2: 0.6, cloudTintHex: 0xf2f5f6,
    sunIntensity: 4.2, sunColorHex: 0xf7ecd9, hemiIntensity: 0.36, // lighting 2026-09-13: key/fill back toward the 1049e4e ratio (was 3.35 / 0xffdfbe / 0.52); the dimmer, warmer key with a high hemisphere fill read flat next to the reference at identical poses,
    // 2026-10-14 (the SKY lane, SKY-02: a sky grade per place; atmosphere.ts sky grade, faded at a low sun and at night): a Norwegian fjord's crisp sea air — a cool silver band, a clean northern blue
    atmosphere: { horizonTintHex: 0xd6e0e6, horizonTintAmount: 0.35, horizonBandDeg: 8, zenithTintHex: 0x5a86c4, zenithTintAmount: 0.2 },
  },
  minimap: {
    base: [68, 82, 76], hard: [92, 96, 94], soft: [42, 66, 68],
    forest: 'rgba(25,53,47,.86)', forestStroke: 'rgba(14,34,31,.94)',
    water: 'rgba(43,81,99,.88)', waterStroke: 'rgba(21,46,61,.95)',
    roadCasing: 'rgba(37,41,43,.95)', roadFill: 'rgba(143,151,150,.96)', buildingFill: '#c2c8ca',
  },
  // (the map-content lane, 2026-10-10; the research lane's request, the coordinator's approval: the old pose looked across
  // the middle of the map at the old village site, an empty moor since the town moved onto the quays on 10-03) the
  // establishing pose from the valley floor south-west of the harbour town, looking north-east along the harbour road over
  // the farms, the town and the quays to the lighthouse on the south headland, the bay's arms and the massifs behind
  shot: { pos: [96, 38, -300], look: [330, -6, 20] },
  // round 66 (2026-09-24, the FFT ocean): a sheltered fjord — a light air down the arms, a faint swell from the mouth;
  // the owner's approved look is kept (amplitude 0.45: centimetres, read as the same water from the chase camera)
  ocean: { windSpeed: 3.2, windDirDeg: 250, fetchKm: 6, swell: 0.1, amplitude: 0.45, choppiness: 0.7, foam: 0.15, breakers: 0.3, caustics: 0.4 },
  // the horizons stream (horizons-240, 2026-10-23): the Hinterland past the red line (hinterland/drafts/fjord.ts) —
  // Herjangsfjord and the Narvik peaks over Bjerkvik, May 1940; its blind pair against the old ring won 8/1 (mean 4.7 -> 5.8,
  // driver, gunner and chase under day, sunset and night); the battlefield's ground carried past the edge (groundDetail.ts);
  // `?hinterland=0` draws the old ring
  hinterland: true,
} satisfies import('./contracts.ts').MapCompositionConfig;
