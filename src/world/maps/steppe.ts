// src/world/maps/steppe.ts — Tarkhan Steppe, round 48 redesign (owner 2026-09-23:
// "Frosthollow, Amberford and Tarkhan Steppe look good and have unique colour
// schemes but are straight rips of Verdant Field, exact same maps — need
// redesign"). The palette, sky, vegetation species, prop tones, name and id are
// the map's identity and stay; the battlefield underneath is new.
//
// Reference: the Kazakh Sary-Arka grain steppe of the Virgin Lands campaign —
// a dry braided riverbed (a wide gravel sor-wadi, shallow, crossable everywhere
// and exposed everywhere) running east–west through the middle; a long gentle
// escarpment north of it, the edge of a low plateau, opened by two natural
// ramps; a line of kurgan burial mounds with stone kerbs along the plateau; a
// Soviet-era rail-spur grain station (elevator head tower, long grain stores,
// platform hall, loading gantry) as the built-up anchor in the south-east; a
// collective-farm compound with stone corrals in the west; a salt pan in the
// north-western lowland; an old caravanserai fort ruin on a rise between the
// wadi and the escarpment; a straight steppe highway crossing the wadi at a
// ford and climbing the western ramp; farm tracks; poplar shelterbelts instead
// of forests. Wide-open sightlines are the point — the wadi banks and the
// escarpment crest are the cover geometry.
//
// 2026-10-05 (the map-revival lane; the owner: "make sure all maps look completely new and revitalized like verdant"):
// the grain station is a Virgin Lands sovkhoz estate in its own construction (maps/regional/tselina.ts) — the
// slip-formed concrete elevator by the siding, the conveyor gallery, the MTS's garages, sheds and repair shop, the grain
// stores, the settlers' saman and silicate-brick houses with their fenced kitchen gardens, the club, the Rozhnovsky
// water tower, the boiler stack, the fuel store and the brigade wagons — every building where it stood. The steppe
// around it is ploughed in Barayev's strips of wheat, stubble and black fallow (landUse.ts PROFILES.steppe), with stone
// idols on the kurgans, a wind pump at the kolkhoz well, straw ricks on the station's fields and the 110 kV line that
// brought the elevator its power.

import { WORN_YARD_PAINT } from '../hardstandSurface.ts';
import { gully } from './geology.ts';

import * as detMath from '../../sim/detMath.ts';
import { WRECK_CASTS } from './wreckCasts.ts';
import { BUILDING_STYLES } from './buildingStyleTable.ts';
const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);

// The wadi centreline (metres): z per x, a gentle meander from the west edge to
// the east edge. The basins below, the gravel bed and the ford all follow it.
const WADI = [[-450, -30], [-300, -8], [-150, 16], [0, 30], [150, 26], [300, 6], [450, -22]] as const;

// The sors: the salt flats the wadi's last floods left in the bottoms of its basins. Each is a closed basin: a pan dug
// `dig` metres into the bed and filled dead flat, with salt-crusted silt, to a level a short sink (0.35 m) under the
// lowest point of its rim, so the rim stands over the floor all round and the shore is the contour where the dug ground
// meets the floor, crisp where the pan's bank is steepest (terrain.ts sorFlat; the crust, its cracks and the damp
// margin in splat.saltCrust). A flat is two to five overlapping stations of unequal size round its basin's lowest
// ground, so its shore is a lobed outline, not a circle. 2026-10-03 (maps lane B, gauntlet waves 11 and 28): an even
// 28 m pan every 48 m read as "a bead-chain of opaque, soft-edged white ovals"; the next pass's irregular dips as "snow
// patches or grey mud".
type SorStation = { x: number; z: number; r: number; dip: number; sorFlat: number };
const sor = (flat: number, dig: number, ...stations: readonly (readonly [number, number, number])[]): SorStation[] =>
  stations.map(([x, z, r]) => ({ x, z, r, dip: dig, sorFlat: flat }));

// A shelterbelt from (x0, z0) to (x1, z1) as runs [t0, t1, species (null: the lone-tree mix), gap, skip, lateral
// offset in metres]: each run is a vegetation.ts belt with its own spacing and losses, the gaps between runs are
// field tracks and dead stretches, and a run may stand a few metres off its neighbour's line.
type BeltRun = readonly [number, number, 'poplar' | 'oak' | 'pine' | null, number, number, number];
function shelterbelt(x0: number, z0: number, x1: number, z1: number, runs: readonly BeltRun[]) {
  // 2026-10-05 (the map-revival lane; gauntlet wave 106: "a savanna of evenly scattered orange trees" — make the belts
  // "long straight poplar and elm lines"): the runs keep their ages, spacings and losses but stand on the belt's one line
  // (no lateral step between runs), a tree a metre either side of it
  // (a run's authored lateral step, the tuple's last member, is no longer laid)
  return runs.map(([t0, t1, species, gap, skip]) => ({
    x0: Math.round(x0 + (x1 - x0) * t0), z0: Math.round(z0 + (z1 - z0) * t0),
    x1: Math.round(x0 + (x1 - x0) * t1), z1: Math.round(z0 + (z1 - z0) * t1),
    gap, jitter: 2.0, skip, ...(species ? { species } : {}),
  }));
}

/**
 * (2026-10-11, the map-revival lane; the coordinator's ruling on the layout brief's lanes band: "make the three middle
 * belts real Barayev shelterbelts") a field-protective belt as the virgin lands planted them: three rows of trees 3 m
 * apart (the middle row staggered half a station), a row of yellow acacia (the map's shrub) along each edge 6 m out —
 * a 12 m screen that splits the open fields into lanes as the single lines could not (the lanes metric read the
 * middle slices as one 880 m lane through them) — the runs' gaps where a field track crosses kept in every row.
 */
function barayevBelt(x0: number, z0: number, x1: number, z1: number, runs: readonly BeltRun[]) {
  const len = detMath.hypot(x1 - x0, z1 - z0) || 1, px = -(z1 - z0) / len, pz = (x1 - x0) / len;
  const rows = [];
  for (const [k, off] of [[0, -3], [1, 0], [2, 3]] as const) {
    for (const row of shelterbelt(x0 + px * off, z0 + pz * off, x1 + px * off, z1 + pz * off, runs)) {
      rows.push(k === 1 ? { ...row, x0: row.x0 + Math.round(((x1 - x0) / len) * row.gap * 0.5), z0: row.z0 + Math.round(((z1 - z0) / len) * row.gap * 0.5) } : row);
    }
  }
  for (const off of [-6, 6]) {
    for (const [t0, t1] of runs.map(([a, b]) => [a, b] as const)) {
      rows.push({ x0: Math.round(x0 + (x1 - x0) * t0 + px * off), z0: Math.round(z0 + (z1 - z0) * t0 + pz * off),
        x1: Math.round(x0 + (x1 - x0) * t1 + px * off), z1: Math.round(z0 + (z1 - z0) * t1 + pz * off), gap: 4, jitter: 1.2, skip: 0.08, shrub: true });
    }
  }
  return rows;
}

// Stone kerb (kromlech) around a kurgan: a hexagon of low fieldstone walls with
// one gap on the south side, radius r around (cx, cz).
function kurganKerb(cx: number, cz: number, r: number): readonly [number, number, number, number, number][] {
  const p = (k: number): [number, number] => [cx + r * detMath.cos((k * Math.PI) / 3), cz + r * detMath.sin((k * Math.PI) / 3)];
  const ring: [number, number, number, number, number][] = [];
  for (let k = 0; k < 6; k++) {
    if (k === 4) continue; // the entrance gap faces south
    const [x0, z0] = p(k), [x1, z1] = p(k + 1);
    ring.push([Math.round(x0), Math.round(z0), Math.round(x1), Math.round(z1), (k % 3) + 1]);
  }
  return ring;
}

export default {
  id: 'steppe',
  name: 'Tarkhan Steppe',
  blurb: 'Golden grassland — a dry gravel riverbed, a plateau edge and a grain station',

  terrain: {
    hillScale: 0.36,   // a flat steppe: the authored wadi, scarp and kurgans carry the relief (was 0.85)
    microScale: 1.2,   // still hull-down folds on the open plain, softer than r2's 1.35
    rimH: 18,
    // The sors (see `sor` above): four salt flats in the bottoms of the wadi's basins and two in the north-western
    // lowland between the wadi's north bank and the escarpment's foot. Each pan is dug 0.8-1.0 m (`dip`) and filled
    // dead flat to its level, so a flat is a shallow closed basin, not a bog; its crust is soft ground that slows a
    // crossing hull, and the gravel round it is firm.
    marshes: [
      // the wadi's flats, west to east, in the bottoms of its basins and clear of the three fords (the sor track at
      // x ≈ -303, the highway at x ≈ -78, the east track at x ≈ 263) and of the aprons by 15 m or more
      ...sor(1, 1.0, [-430, -16, 18], [-410, -12, 22], [-392, -18, 14], [-418, 2, 10]),
      ...sor(3, 1.0, [-190, 30, 18], [-168, 33, 22], [-146, 30, 16], [-176, 50, 10]),
      ...sor(5, 1.0, [130, 12, 16], [148, 10, 20], [166, 14, 16], [146, 28, 12], [150, -6, 10]),
      ...sor(6, 1.0, [300, 24, 14], [318, 26, 20], [336, 22, 16], [316, 8, 10], [322, 42, 10]),
      // the north-western lowland, below the escarpment's foot: one flat each side of the sor track's last leg
      // (2026-10-03, gauntlet waves 11 and 28: two round pans read as decals; the first flat stood up the rise)
      ...sor(900, 0.8, [-350, 66, 18], [-332, 76, 16], [-318, 68, 10], [-344, 50, 10]),
      ...sor(902, 0.8, [-256, 58, 14], [-242, 64, 10]),
    ],
    clearMarshVeg: true, // a dry crust grows no tufts
    // The grain station: one graded rect around the station road / east track
    // junction in the south-east.
    village: { x0: 150, x1: 410, z0: -330, z1: -120, cx: 284, cz: -222, feather: 44, flatten: 0.86, relief: 0.12 },
    roads: { paths: [
      // 0 — the steppe highway: one straight bearing from the south edge across
      // the wadi ford, through the western escarpment ramp and over the plateau.
      // Road 0 also carries the utility-pole line (mapQuality).
      [[-131, -448], [-118, -330], [-98, -160], [-80, -14], [-62, 130], [-40, 356], [-29, 448]],
      // 1 — the station road: west edge → kolkhoz → highway crossing → grain
      // station → east edge, along the south bank of the wadi.
      [[-448, -148], [-386, -146], [-300, -142], [-190, -158], [-92, -172], [40, -196], [160, -212], [284, -222],
        [410, -226], [448, -246]],
      // 2 — the east track: south edge → station → wadi crossing → the eastern
      // escarpment ramp → plateau → north edge.
      [[326, -448], [318, -400], [296, -290], [284, -222], [272, -120], [262, 20], [256, 150], [248, 344], [244, 400],
        [242, 448]],
      // 3 — the plateau road: across the plateau behind the kurgan line.
      [[-448, 366], [-380, 364], [-230, 360], [-40, 356], [110, 350], [248, 344], [400, 338], [448, 336]],
      // 4 — the sor track: from the kolkhoz across the wadi to the salt pan's shore (a dead end).
      [[-300, -142], [-306, -60], [-302, 20], [-282, 96], [-270, 112]],
    ] },
    // Graded aprons (hardstandSurface.ts), redrawn 2026-10-03 (maps lane B) — three the zone-control discs seat on,
    // sited for equal drives (objective symmetry 1.62 -> 1.12, see the hints): the kolkhoz machine yard south of the
    // corrals near the southern deployment, the station's grain yard by the east track's ford on the line of equal
    // drives and the post-road halt on the plateau near the northern arc; the two a road crosses take its height and
    // grade. The fourth is the caravanserai's beaten forecourt at the foot of its rise, tilted down its fall line. Each
    // stands on its ground with a bank wide enough to make no wall (maps lane A's apron bank law: 115 wall points
    // before, none now).
    hardstands: [
      { x: -330, z: -240, width: 64, length: 68, yawDeg: 0, level: 1.5, grade: 0, paint: WORN_YARD_PAINT },
      { x: 271, z: -64, width: 56, length: 56, yawDeg: 0, grade: 'road', bankM: 18, paint: WORN_YARD_PAINT },
      { x: 206, z: 360, width: 58, length: 58, yawDeg: 0, grade: 'road', bankM: 18, paint: WORN_YARD_PAINT },
      { x: 52, z: 82, width: 50, length: 50, yawDeg: -23, level: 1.9, grade: 0.054, bankM: 24, paint: WORN_YARD_PAINT },
    ],
    // Round 57 (2026-09-24): the grain station's rail spur (railSpurs.ts; maps/mapKits.ts lays the track). One
    // siding along the elevator row's loading face — 7 m north of the long store's back wall, past the head
    // tower and the granaries, a level crossing over the east track — from a buffer stop west of the store.
    // Round 63 (2026-09-24): the line leaves the square through a railway cutting in the eastern rim band — the
    // bed graded at 2.4 % from the portal at x 440 (the ground twists up from x ≈ 446; since 2026-10-03 the station
    // road leaves through its own graded cut 99 m south of it) to the map edge, an 8 m floor between faces battered
    // 0.7:1, ~18 m deep at the edge, opening past it into a valley along the radial (the horizon ring seats its near
    // rows on it, terrain.ts).
    // The height field keeps vegetation and scattered props 3.6 m off the centreline and off the cutting's floor
    // and faces.
    railSpurs: [{ path: [[144, -181], [512, -181]], bufferStop: 'start', cutting: { from: [440, -181] } }],
    // Gravel: the wadi bed is bare worked ground (the D layer's pale dusty dirt)
    // between the banks; the station forecourt and the kolkhoz yard are trodden.
    workedGround: [
      { feather: 24, strength: 0.9, boundary: [
        [-512, 6], [-450, 6], [-300, 30], [-150, 56], [0, 72], [150, 66], [300, 44], [450, 14], [512, 6],
        [512, -46], [450, -58], [300, -32], [150, -14], [0, -12], [-150, -24], [-300, -46], [-450, -66], [-512, -66],
      ] },
      { feather: 16, strength: 0.7, boundary: [[226, -292], [372, -292], [372, -150], [226, -150]] },
      { feather: 14, strength: 0.6, boundary: [[-372, -206], [-246, -206], [-246, -96], [-372, -96]] },
    ],
    landforms: [
      // The wadi: a chain of shallow basins along WADI, 150 m apart with rx 130 so
      // the bed stays within 8 % of one level between centres; the outer two
      // reach past the red line, so the riverbed continues into the outland.
      ...WADI.map(([x, z], i) => ({
        kind: 'basin', x, z, rx: 130,
        rz: [58, 62, 66, 68, 66, 62, 58][i],
        height: [-4.6, -5.1, -5.6, -5.8, -5.6, -5.1, -4.6][i],
        yawDeg: [8, 9, 7, 2, -5, -9, -10][i],
        wetScale: 1, // the takyr crusts lie IN the bed: the marsh must not lift the basin back up
      })),
      // The escarpment (the plateau edge): three ridge segments with the crest
      // near z ≈ 220, with two gaps — the highway ramp (x ≈ −120..0) and the
      // east-track ramp (x ≈ 230..310). The segments end with the ridge's own
      // 28 % taper, so the gaps read as saddles, not cuts.
      { kind: 'ridge', x: -330, z: 232, length: 420, width: 170, height: 12.0, yawDeg: -3 },
      { kind: 'ridge', x: 112, z: 222, length: 230, width: 170, height: 11.4, yawDeg: -3 },
      { kind: 'ridge', x: 440, z: 206, length: 260, width: 170, height: 11.8, yawDeg: -4 },
      // The plateau behind the crest: one broad low ridge whose southern
      // shoulder lengthens the back slope and which has tapered out before the
      // enemy deployment ground (pads sit on base terrain: the spawn-clear
      // fade would otherwise dimple every pad into a landform). The plateau
      // road runs across it behind the kurgans.
      { kind: 'ridge', x: 0, z: 270, length: 1400, width: 170, height: 4.5, yawDeg: -3 },
      // The kurgan line: five burial mounds on the crest of the plateau edge —
      // the valley-edge placement of the real steppe, seen on the skyline from
      // the southern approach and hull-down ground for the plateau side. The
      // highway ramp breaks the line between the third and fourth mounds.
      { kind: 'knoll', x: -400, z: 236, r: 32, height: 7.2 },
      { kind: 'knoll', x: -270, z: 231, r: 28, height: 6.2 },
      { kind: 'knoll', x: -150, z: 227, r: 36, height: 8.4 },  // the great kurgan
      { kind: 'knoll', x: 60, z: 224, r: 30, height: 6.6 },
      { kind: 'knoll', x: 170, z: 220, r: 32, height: 7.0 },
      // 2026-10-03 (maps lane B): balkas (geology.ts gullies) — the escarpment face is cut by dry ravines between
      // the kurgans, from the crest's shoulder down to the terrace above the wadi (one drains into the salt pan), and
      // two short side ravines break the wadi's south bank. Each is a covered lane up the face and keeps the face
      // from reading as a smooth swell.
      ...gully(-206, 118, -214, 214, 4.2, 15, 8),
      ...gully(136, 118, 124, 208, 3.8, 14, -7),
      ...gully(362, 96, 374, 196, 4.0, 15, 9),
      ...gully(-432, 128, -446, 222, 3.6, 13, -6),
      ...gully(-372, -62, -380, -116, 2.6, 11, 4),
      ...gully(124, -42, 114, -100, 2.4, 10, -4),
      // The caravanserai rise between the wadi's north bank and the escarpment foot.
      // (its forecourt apron levels the toe below it)
      { kind: 'knoll', x: 70, z: 142, rx: 56, rz: 46, height: 6.5, yawDeg: 12 },
    ],
  },

  spawns: {
    // The player team deploys on the low southern steppe west of the highway
    // (round 48 pacing, 2026-09-24: the corner pad at (-210, -424) put the arc
    // 869 m away and its last bots — a Strv 103 on the border rim among them —
    // ran out of clock; the 10 m grid scan's flattest cell 120 m up the approach,
    // minNy 0.981, relief 1.5 m, 44 m off the highway); the enemy arc stands on
    // the plateau ~180 m behind the kurgan crest (the spawn-clear fade ends at
    // 90 m, so the mounds keep their height), with the highway and the east
    // track passing between pads, short of the rim lift (past z ≈ 470).
    // (2026-10-10, the map-revival lane; the coordinator's fairness ruling: the pad at z -310 stood ~105 m nearer the middle
    // than the enemy arc (z 402-426) and alpha won 56-58 % of all-bot games, first blood 53 of 80 north of the middle) the
    // pad 30 m down the approach, as far as the zones' drives stay even (objective symmetry 1.12 -> 1.20, the brief's line
    // 1.25; 40 m costs a lane)
    player: { x: -160, z: -340 },
    enemies: [
      { x: -262, z: 416 }, { x: -172, z: 424 }, { x: -84, z: 410 }, { x: 10, z: 422 },
      { x: 100, z: 414 }, { x: 186, z: 426 }, { x: 300, z: 402 },
    ],
  },

  splat: {
    // cured feather-grass gold (fallback; sourced withered_grass set is the
    // real albedo — sourcedTextures TERRAIN_PLAN.steppe)
    grassTone: (h: number, s: number, l: number) => [0.118, clamp01(s * 0.8), clamp01(l * 1.04 + 0.05)],
    dirtTone: (h: number, s: number, l: number) => [0.085, clamp01(s * 0.8), clamp01(l * 1.0 + 0.04)],
    // r2: warm sun-bleached outcrop stone — the neutral grey read as cold
    // blue slag wherever a fold crest picked up partial rock
    rockTone: (h: number, s: number, l: number) => [0.082, clamp01(s * 0.30 + 0.10), clamp01(l * 1.05 + 0.05)],
    // round 48: the marsh layer is the salt pan. 2026-10-03 (maps lane B, gauntlet wave 11): a pale buff silt
    // crust, not near-white (l * 1.45 + 0.22 clipped to flat white: "flat white decals with no shoreline")
    mudTone: (h: number, s: number, l: number) => [0.105, 0.16, clamp01(l * 1.18 + 0.1)],
    // 2026-10-03 (maps lane B, gauntlet wave 28): the floors of the sors are salt crust with faint desiccation polygons
    // (1.8 m across) and their margins damp silt (terrain.ts uSaltCrust); the M layer above shows only in that margin
    saltCrust: { crackM: 1.8, damp: 1 },
    mudRough: 1.2,
    // straw lift / olive-brown DARKENER / pale hay — the macro range that
    // keeps 300-800 m readable on an open plain (the desert r3 lesson)
    // r3: darkener pulled off red toward olive — the brown fields read as
    // ploughed dirt smears on the first render
    tintA: [1.12, 1.04, 0.76], tintB: [0.78, 0.76, 0.56], tintC: [1.08, 1.02, 0.80],
    roadTint: [0.95, 0.88, 0.74], // dusty tracks
    fieldPatch: 1,       // worked-field patchwork
    midRelief: 0.85,
    midReliefFar: 760,   // the dapple must carry the long sightlines
    microAmp: 0.85,
  },

  vegetation: {
    // Narrow poplars carry the planted shelterbelt silhouette; broad oaks and
    // sparse pines keep the open plain from reading as a repeated tree stamp.
    species: ['poplar', 'oak', 'pine'],
    clusterMix: [['poplar', 0.50], ['oak', 0.35], ['pine', 0.15]],
    loneMix: [['poplar', 0.54], ['oak', 0.34], ['pine', 0.12]],
    rimMix: [['poplar', 0.40], ['oak', 0.35], ['pine', 0.25]],
    // (2026-10-05, the map-revival lane: thinning the loose trees to 10 and the groves to 3 for wave 106's "savanna of
    // evenly scattered orange trees" took the cover the bots fight from — the pacing median fell to 172 s, under the
    // band; the field-interior rule for loose trees is the trees lane's, the counts stay)
    clusterCount: 5,   // the plain is the point — groves are rare landmarks
    // (2026-10-07, gauntlet wave 204: "scattered lone trees make the steppe read as savanna") the loose trees into
    // shelterbelts: eight left by the yards and the balkas, the rest planted as three field-protective belts below
    loneCount: 8,
    rimCount: 34,
    grassDensity: 1.1,
    bushCount: 0.72,
    bushSpecies: 'oak',
    // Shelterbelts (vegetation.ts belts): poplar rows along the highway and the
    // station road, oak windbreaks on the kolkhoz and the plateau — the
    // steppe's man-made tree geometry and its concealment corridors.
    // 2026-10-03 (maps lane B, gauntlet wave 11: "unnaturally straight, evenly spaced rows… copy-pasted windbreak
    // instancing"): a sixty-year-old belt stands in runs of different ages. Replanted runs are mixed, and a run lies a
    // few metres off its neighbour's line, with gaps where trees died or a field track crosses. Each run has its own
    // spacing, lateral jitter and losses. Dead snags come with the map's craters (vegetation.ts battleSnagShare).
    belts: [
      ...shelterbelt(-150, -470, -102, -60, [[0, 0.3, 'poplar', 9, 0.18, 0], [0.36, 0.62, null, 11, 0.3, 3],
        [0.68, 1, 'poplar', 8, 0.22, -2]]),                                      // highway, west verge (south)
      ...shelterbelt(-118, -470, -70, -60, [[0, 0.18, 'oak', 10, 0.25, 0], [0.24, 0.55, 'poplar', 9, 0.2, -3],
        [0.6, 0.78, null, 12, 0.35, 2], [0.84, 1, 'poplar', 9, 0.2, 0]]),        // highway, east verge (south)
      ...shelterbelt(-82, 90, -58, 330, [[0, 0.45, 'poplar', 9, 0.2, 0], [0.52, 1, null, 11, 0.3, -3]]),     // highway, west verge (north)
      ...shelterbelt(-50, 90, -27, 330, [[0, 0.3, null, 12, 0.3, 2], [0.38, 0.86, 'poplar', 9, 0.22, 0]]),  // highway, east verge (north)
      ...shelterbelt(-380, -130, -190, -142, [[0, 0.4, 'poplar', 8, 0.2, 0], [0.48, 1, null, 10, 0.3, 3]]),  // station road, kolkhoz reach
      ...shelterbelt(-190, -142, 150, -196, [[0, 0.22, 'poplar', 8, 0.2, 0], [0.28, 0.5, null, 11, 0.32, -3],
        [0.56, 0.8, 'poplar', 9, 0.22, 2], [0.88, 1, 'oak', 10, 0.3, 0]]),       // station road, to the station
      ...shelterbelt(300, -470, 266, -240, [[0, 0.55, 'poplar', 9, 0.2, 0], [0.62, 1, null, 12, 0.3, -3]]),  // east track approach
      ...shelterbelt(-370, -86, -250, -80, [[0, 0.45, 'oak', 8, 0.25, 0], [0.55, 1, null, 10, 0.3, 2]]),     // kolkhoz windbreak
      ...shelterbelt(-440, 386, -300, 382, [[0, 0.6, 'oak', 10, 0.28, 0], [0.7, 1, null, 12, 0.35, -2]]),    // plateau field boundary
      // 2026-10-05 (the map-revival lane): Barayev's field-protective belts across the strips' long lines, poplar runs
      // with oak (the elm's stand-in) and a gap where a field track crosses
      ...shelterbelt(140, 20, 172, 300, [[0, 0.46, 'poplar', 8, 0.12, 0], [0.52, 1, 'oak', 9, 0.15, 0]]),   // station fields, south
      ...shelterbelt(-330, 60, -298, 300, [[0, 0.5, 'oak', 9, 0.15, 0], [0.56, 1, 'poplar', 8, 0.12, 0]]),  // kolkhoz fields, south
      ...shelterbelt(380, 30, 412, 300, [[0, 0.44, 'poplar', 8, 0.12, 0], [0.5, 1, 'poplar', 9, 0.14, 0]]), // east fields
      // (2026-10-07, wave 204) the loose trees' cover as three more field-protective belts across the open middle, on the
      // strips' long lines like Barayev's, with a gap where a field track crosses
      // (2026-10-11) the three as real Barayev belts: three rows and the acacia edges (barayevBelt)
      ...barayevBelt(18, -80, 42, 130, [[0, 0.48, 'poplar', 9, 0.14, 0], [0.55, 1, 'oak', 10, 0.18, 0]]),    // the middle fields
      ...barayevBelt(-262, -60, -244, 140, [[0, 0.5, 'oak', 9, 0.16, 0], [0.57, 1, 'poplar', 9, 0.14, 0]]),  // west of the farm track
      ...barayevBelt(318, -10, 340, 190, [[0, 0.45, 'poplar', 9, 0.14, 0], [0.52, 1, 'poplar', 8, 0.14, 0]]), // east of the station road
    ],
    grassTexTone: (h: number, s: number, l: number) => [0.118, clamp01(s * 0.75 + 0.05), clamp01(l * 1.05 + 0.07)],
    tuftTone: (h: number, s: number, l: number) => [0.122, 0.30, clamp01(l * 0.85 + 0.14)],
    palettes: {
      oak: { // late-summer shelterbelt green-gold: full crowns, dusty olive
        texTone: (h: number, s: number, l: number) => [clamp01(0.10 + (h - 0.22) * 0.35), clamp01(s * 0.72 + 0.06), clamp01(l * 1.0 + 0.04)],
        cardHue: 0.165, cardSat: 0.34,
        canopy: { hue: 0.165, sat: 0.34, l0: 0.29, l1: 0.44 },
        jitterHue: 0.6,
      },
      pine: { // r3: dust the rare pines — full verdant green read terrarium
        texTone: (h: number, s: number, l: number) => [clamp01(h * 0.96), clamp01(s * 0.55), clamp01(l * 1.0 + 0.05)],
        canopy: { hue: 0.28, sat: 0.16, l0: 0.18, l1: 0.32 },
      },
    },
  },

  props: {
    // the map-revival lane (2026-10-05): the Virgin Lands kit (maps/regional/tselina.ts) builds the station's plan as the
    // sovkhoz's own: the widest warehouse lot is the grain elevator, the gantry the conveyor gallery to the wagon bin, the
    // depot the MTS garage, the sheds its implement sheds, the corner shop the club, the farmhouse a two-family house, the
    // cottages settlers' houses, the container rows the fuel store or the brigade wagons, the barn a sheep barn
    architecture: BUILDING_STYLES.steppe.kit,
    // The landmarks lane (2026-10-06; src/world/landmarks/): the grain station's concrete elevator — the Virgin Lands'
    // standard battery of silos with its work tower — north of the siding across the track from the long grain store,
    // the buffer stop at its west end; and the collective farm's entrance arch over the station road where it reaches
    // the kolkhoz from the highway.
    //
    // Round 2 (2026-10-06; gauntlet waves 154-158: "the landmarks exist but sit in no setting", the kolkhoz arch's banner
    // "garbled, mirror-reversed"): the elevator's gravel yard along its front with two lorries waiting in it, its silos
    // streaked from their domes; the arch's banner lettered КОЛХОЗ «ЗАРЯ ЦЕЛИНЫ» on both faces and a picket fence run
    // 6 m off each pillar.
    landmarks: [
      { kind: 'path', x: 186, z: -153.7, yawDeg: 0, name: "the elevator's yard", params: { length: 8, width: 34, surface: 'gravel' } },
      { kind: 'grainElevator', x: 186, z: -166, yawDeg: 0, name: 'the grain elevator on the siding', params: { trucks: 2 } },
      // (its piers 14 m apart, off the carriageway and its verge, inside the shelterbelts' setback: mr4's check)
      { kind: 'kolkhozArch', x: -258, z: -148.2, yawDeg: 98.3, name: 'the kolkhoz arch on the station road',
        params: { span: 13.2, height: 6.6, sign: 'КОЛХОЗ «ЗАРЯ ЦЕЛИНЫ»', wings: 6 } },
    ],
    // The grain station (round 48): the elevator's head tower, long grain
    // stores, the platform hall, the loading gantry, freight ranks and the
    // railway workers' houses along the station road and the east track.
    // (2026-10-07, gauntlet wave 204: "shipping containers" in a 1950s sovkhoz; the 225 gate, 2026-10-15) the two
    // container rows hold the period's freight (maps/periodFreight.ts FREIGHT_MIX.steppe: tarpaulined stacks, sawn
    // lumber, crates), as on every battlefield before the ISO box (periodFreight.selftest)
    plan: ['watertower', 'warehouse', 'depot', 'granary', 'gantry', 'warehouse', 'cornershop',
      'shed', 'containerRow', 'farmhouse', 'stack', 'granary', 'cottage', 'warehouse', 'shed',
      'cottage', 'ruin', 'barn', 'containerRow', 'cottage'],
    // (wave 204: "a patio awning") no desert tents or Quonset huts: the field brigades' huts and lean-tos
    destructibleBuildings: ['longhouse', 'motorpool', 'fieldhut', 'leanto'],
    // rail-kit stores are wide: the same lateral step and ground-fit tolerance
    // as Cinder Junction
    sideSkip: 0.15, spacingPad: 7, buildingLat: [12, 5], maxSpread: 2.4,
    tacticalBeats: [
      // the kolkhoz: a long cattle barn inside the stone corrals, west lane
      { id: 'kolkhoz-cattle-barn', role: 'brawl', x: -318, z: -118, yawDeg: 90,
        structure: 'longhouse', redoubt: true, outcrop: false, wreck: true, wreckOffsetX: -18 },
      // the caravanserai ruin on its rise: broken fort walls, tumbled stone, a herders' camp
      { id: 'tarkhan-caravanserai-ruin', role: 'scout', x: 70, z: 142, yawDeg: 12,
        structure: 'leanto', outcrop: { count: 7, radius: 12, scaleMax: 3.0 } },
      // the station's machine yard under the elevator, east lane
      { id: 'elevator-machine-yard', role: 'support', x: 330, z: -160, yawDeg: 0,
        structure: 'motorpool', redoubt: true, outcrop: false, wreck: true, wreckOffsetZ: 16 },
    ],
    tones: {
      plaster: (h: number, s: number, l: number) => [0.12, clamp01(s * 0.1 + 0.2), clamp01(l * 0.55 + 0.57)], // sun-baked lime wash (the kit's lime-wash canvas: #e0dbcf; buildings-270)
      // (2026-10-07, wave 204: "terracotta roofs") corrugated asbestos-cement, a pale cool grey (the kit's own sheet)
      roof: (h: number, s: number, l: number) => [0.1, clamp01(s * 0.1), clamp01(l * 0.9 + 0.1)],
      stone: (h: number, s: number, l: number) => [0.09, clamp01(s * 0.45), clamp01(l * 1.0)],
      wood: (h: number, s: number, l: number) => [0.08, clamp01(s * 0.85), clamp01(l * 1.0)],
      straw: (h: number, s: number, l: number) => [0.11, clamp01(s * 0.9), clamp01(l * 1.05 + 0.05)],
    },
    rockTone: (h: number, s: number, l: number) => [0.085, 0.09, clamp01(l * 0.95)], // granite spur boulders
    wallStoneChance: 0.3,
    wallRuns: [
      // kolkhoz stone corrals south of the station road, and the yard wall north of it
      [-360, -200, -290, -200, 2], [-360, -200, -360, -166, 1], [-290, -200, -290, -166, 3], [-330, -166, -330, -200, 2],
      [-350, -104, -286, -104, 3], [-350, -104, -350, -134, 1], [-260, -92, -260, -128, 2],
      // the caravanserai fort: three breached walls on the rise
      [48, 122, 80, 122, 2], [96, 130, 96, 164, 3], [48, 164, 74, 164, 1], [48, 130, 48, 152, 2],
      // stone kerbs around the great kurgan and the western kurgan
      ...kurganKerb(-150, 227, 46),
      ...kurganKerb(-400, 236, 42),
      // station yard walls
      [230, -300, 300, -300, 3], [366, -296, 366, -250, 2],
      // plateau field boundaries
      [-440, 396, -350, 400, 2], [330, 372, 420, 366, 1],
    ],
    well: true, hayCrates: true, fences: true, telegraph: true, carts: true, logs: true,
    // the steppe's dressing IS hay + stone: bale silhouettes on every fold
    // (2026-10-05, the map-revival lane; gauntlet wave 106: "a bare, textureless dark cone … reads as a leftover debug
    // marker"): no field cones — the Virgin Lands stack the combine's straw in long ricks (scenery below)
    haystacks: 0, rocks: 230, outcrops: 34, craters: 42, rubblePiles: 0,
    // Legacy-map quality backport: modern hulks scattered on the open
    // plain (baked roster tanks, paired duel beats), tank-trap lines
    // the map-vehicles lane (2026-10-06, the period ruling): the Virgin Lands in the 1950s: the T-54 (its Type 59
    // copy)
    tankWrecks: WRECK_CASTS.steppe,
    sandbagLines: 10,
    // (2026-10-17, the maps lane; the fleet dressing rules 227, props.ts dressingRules, as Polders has them) the fence
    // runs stop short of the buildings' plots (the audit counted 13 fence or gate records reaching into a structure)
    dressingRules: { fencesClearBuildings: true, fenceStubsOut: true },
    hedgehogs: 6,
    cropFields: 5,
    // world-dressing r1: open-plain hay economy — heavy bale/stook scatter,
    // stone-post rail fences, troughs at the farmsteads
    // (2026-10-07, wave 204: "dry-stone walls") the corrals, the yard walls and the field boundaries in saman (adobe), as
    // the Virgin Lands built them
    wallStyle: 'adobe',
    // (2026-10-07, the cost trim; the coordinator's ruling) the mud walls' apron at the mobile tier's density on every
    // tier (fieldWallDressing.ts adobeApronCoarse): Tarkhan runs some 785 m of them, and their dressing was one map-wide
    // shadow caster of 125.7k triangles
    adobeApronCoarse: true,
    inhabit: {
      // (wave 204: "a patio awning") no market stalls
      stalls: 0, benches: 1, coreClutter: 6,
      // (no stooks: sheaves stood in shocks before the combines; the sovkhoz's straw is ricked)
      bales: 16, stooks: 0,
      troughs: 1, churns: 1, handcarts: 1, carts: 2,
      roadFence: 'fencerail', yardFence: 'fencewattle',
      // DESTRUCTIBLES r1: steppe columns — trucks + field cars on the road
      // net, fuel dumps, bivouac clusters in the balkas
      // (2026-10-07, wave 204: "present-day Western dressing in a 1950s sovkhoz") no tarp camps; the authored period mix
      // of Glacier Pass and Nordhavn (mr2's c0c8ef573): the electrification's cable reels and the direction signs, no
      // traffic cones, Jersey barriers or pad transformers (the "bright green dumpster")
      trucks: 3, jeeps: 2, drumClusters: 3, camps: 0,
      modernClutter: { roadsign: 8, cablespool: 10 },
    },
  },

  // the map-revival lane (2026-10-05; the scenery lane's generators, world/scenery.ts): the steppe's marks — a stone idol
  // (balbal) on the great kurgan and the western one, the wind pump that waters the kolkhoz herds at its well, the straw
  // ricks (skirdy) on the fields (maps/sceneryKit.ts strawrick, where the field cones stood), and the 110 kV line up from
  // the south that brought the elevator its power
  scenery: {
    landmarks: [
      { kind: 'menhir', x: -150, z: 227, scale: 0.7, height: 2.4, name: 'the stone idol on the great kurgan' },
      { kind: 'menhir', x: -400, z: 236, scale: 0.6, height: 2.1, name: 'the stone idol on the western kurgan' },
      { kind: 'windpump', x: -276, z: -170, yawDeg: 20, name: 'the wind pump at the kolkhoz well' },
      // the straw ricks (skirdy) on the strips, their long axes down the fields (the strips run ~7° off north)
      { kind: 'strawrick', x: 58, z: -300, yawDeg: 7, name: 'a straw rick on the fields' },
      { kind: 'strawrick', x: 82, z: -314, yawDeg: 4, name: 'a straw rick on the fields' },
      { kind: 'strawrick', x: 104, z: -298, yawDeg: 9, name: 'a straw rick on the fields' },
      { kind: 'strawrick', x: -298.3, z: -161.8, yawDeg: 6, name: 'a straw rick on the fields' },
      { kind: 'strawrick', x: -336.1, z: -107.5, yawDeg: 8, name: 'a straw rick on the fields' },
      { kind: 'strawrick', x: -88.7, z: -272.9, yawDeg: 5, name: 'a straw rick on the fields' },
      { kind: 'strawrick', x: 186.4, z: -78.3, yawDeg: 7, name: 'a straw rick on the fields' },
      { kind: 'strawrick', x: 302.8, z: 38.6, yawDeg: 3, name: 'a straw rick on the fields' },
      { kind: 'strawrick', x: -229.2, z: 72.6, yawDeg: 9, name: 'a straw rick on the fields' },
      { kind: 'strawrick', x: 169.6, z: 93.4, yawDeg: 6, name: 'a straw rick on the fields' },
      { kind: 'strawrick', x: -156.1, z: 88.2, yawDeg: 4, name: 'a straw rick on the fields' },
      { kind: 'strawrick', x: 158.9, z: 251.2, yawDeg: 8, name: 'a straw rick on the fields' },
      { kind: 'strawrick', x: -286.3, z: 289.3, yawDeg: 5, name: 'a straw rick on the fields' },
      { kind: 'strawrick', x: -27.8, z: 287.2, yawDeg: 7, name: 'a straw rick on the fields' },
      { kind: 'strawrick', x: 219.8, z: 205.3, yawDeg: 6, name: 'a straw rick on the fields' },
      { kind: 'strawrick', x: -159.1, z: -376.2, yawDeg: 9, name: 'a straw rick on the fields' },
      { kind: 'strawrick', x: 13.8, z: 47.9, yawDeg: 6, name: 'a straw rick on the fields' },
      { kind: 'strawrick', x: 11.2, z: 232.3, yawDeg: 8, name: 'a straw rick on the fields' },
      { kind: 'strawrick', x: -288.7, z: 178.4, yawDeg: 4, name: 'a straw rick on the fields' },
      { kind: 'strawrick', x: 411.6, z: 223.2, yawDeg: 7, name: 'a straw rick on the fields' },
      { kind: 'strawrick', x: -201.9, z: -8.3, yawDeg: 9, name: 'a straw rick on the fields' },
      { kind: 'strawrick', x: 280.5, z: 20.2, yawDeg: 5, name: 'a straw rick on the fields' },
      { kind: 'strawrick', x: -40.8, z: 81.9, yawDeg: 6, name: 'a straw rick on the fields' },
      { kind: 'strawrick', x: -153.5, z: -69.1, yawDeg: 8, name: 'a straw rick on the fields' },
      { kind: 'strawrick', x: -84.9, z: 128.2, yawDeg: 3, name: 'a straw rick on the fields' },
      { kind: 'strawrick', x: -59.7, z: -163.3, yawDeg: 7, name: 'a straw rick on the fields' },
      { kind: 'strawrick', x: 76.3, z: -388.5, yawDeg: 5, name: 'a straw rick on the fields' },
      { kind: 'strawrick', x: 201.7, z: 287.7, yawDeg: 9, name: 'a straw rick on the fields' },
      { kind: 'strawrick', x: -208.9, z: -59.2, yawDeg: 6, name: 'a straw rick on the fields' },
      { kind: 'strawrick', x: -406.1, z: -92.8, yawDeg: 4, name: 'a straw rick on the fields' },
    ],
    // (up from the south edge to the station's substation, over open fields: a line over a belt's or a lone tree's
    // crown stands its towers at 39-42 m)
    powerLines: [{ towers: [[90, -430], [140, -362], [196, -296]], heightM: 30, name: 'the 110 kV line to the grain station' }],
  },

  horizon: {
    // low, endless: the ring must whisper, not wall — smallest amp in the
    // roster + heavy dust haze so the plain reads as if it continues forever
    // the mountains lane (2026-10-03, gauntlet wave 15: "mountain ranges behind places that have none"): the Sary-Arka grain steppe: long low
    // swells and a few shelterbelts
    baseHex: 0x77704a, amp: 0.3, style: 'rolling', treeline: 0.82, panorama: { regional: 'plain', trees: 9 },
    forestHex: 0x565232, rockHex: 0x7d7663, haze: 1.08, grain: 0.6,
  },

  // round 71 (2026-09-25): the volumetric layer's cloudscape (engine/cloudscapes.ts; opt-in, ?clouds=volumetric)
  clouds: { regime: 'cloud-streets', coverage: 0.34, streets: 0.9, cirrus: 0.2, rain: 0.2 },
  sky: {
    // high dry-season sun through light dust: warm-white light, hazy skirt.
    // r2: rayleigh up / turbidity + warm casts down — the first render came
    // out sand-desert orange under a saturated navy zenith
    sunElevationDeg: 40, sunAzimuthDeg: 115,
    turbidity: 4.2, rayleigh: 1.15, mieCoefficient: 0.007, mieDirectionalG: 0.78,
    fogDensity: 0.00052, fogTintHex: 0xb3ab94, fogMix: 0.62, envIntensity: 0.18,
    cloudOpacity: 0.55, cloudOpacity2: 0.32, cloudTintHex: 0xfdf6ea,
    sunIntensity: 4.25, sunColorHex: 0xfff0d6, hemiIntensity: 0.30,
    // 2026-10-01: the grounded light model's map levers (lightModel.ts LightingConfig)
    lighting: { groundAlbedoHex: 0x898165 },
    // 2026-10-14 (the SKY lane, SKY-02: a sky grade per place; atmosphere.ts sky grade, faded at a low sun and at night): the continental steppe's big dry sky — a straw dust band under a deep blue dome
    atmosphere: { horizonTintHex: 0xe0d4b8, horizonTintAmount: 0.4, horizonBandDeg: 7, zenithTintHex: 0x3e72c0, zenithTintAmount: 0.3 },
  },

  minimap: {
    base: [140, 124, 74], hard: [126, 116, 96], soft: [110, 102, 64],
    forest: 'rgba(74,88,40,0.85)', forestStroke: 'rgba(44,54,24,0.9)',
    // round 48: the only "water" is the salt pan — a pale crust on the plate (2026-10-14: painted as ground, no waterline)
    bog: 'rgba(216,210,190,0.78)', bogStroke: 'rgba(150,142,118,0.7)',
    roadCasing: 'rgba(70,58,38,0.9)', roadFill: 'rgba(212,192,148,0.95)',
    buildingFill: '#e8e2d0',
  },

  // behind the player deployment looking north-east: ally tanks near-field,
  // the kolkhoz road and the wadi running away to the caravanserai rise and
  // the escarpment in the dust haze
  shot: { pos: [-330, 36, -470], look: [60, 6, 60] },
} satisfies import('./contracts.ts').MapCompositionConfig;
