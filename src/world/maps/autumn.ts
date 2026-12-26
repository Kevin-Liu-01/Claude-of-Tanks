// src/world/maps/autumn.ts — Amberford: a Norman / English river-ford market
// town in October. Round 48 (owner 2026-09-23: "Frosthollow, Amberford and
// Tarkhan Steppe look good and have unique colour schemes but are straight
// rips of Verdant Field, exact same maps — need redesign"): the battlefield is
// new — the river runs diagonally south-west to north-east through a
// floodplain, crossed by the old coach road on a stone bridge below the town
// and by a shallow gravel FORD (the name) under the manor lane; the walled
// market town with its church square stands on the higher north bank; a weir
// and water mill hold the reach upstream; orchards and hedged fields fill the
// south bank between the river and a sunken lane; a wooded escarpment walls
// the east; the manor park with its lake lies north-east. The autumn palette,
// sky, vegetation species, prop tones, minimap and river material are the
// round-1 identity and are unchanged.
//
// Reference: the Moselle valley of Lorraine between Pont-à-Mousson and Metz in the autumn of 1944, where the Third
// Army forced the river at Dornot and Arnaville under the Metz forts and fought on the plateau at Arracourt: a walled
// market town on the river's rise above its stone bridge, the Côtes de Moselle (a wooded limestone escarpment cut by
// dry combes) along the valley's side, a château park with its pond, mirabelle orchards on the terraces, and the
// village street of the maison lorraine — deep houses under one low roof of canal tiles, their eaves fronts to the
// street with the barn's arched cart door beside the dwelling's, ochre and cream crépi with the golden Jaumont
// limestone of Metz at every door and window.
//
// 2026-10-05 (the map-revival lane; the owner: "make sure all maps look completely new and revitalized like verdant"):
// the town is built in that construction (maps/regional/lorrain.ts) — every building where it stood: the maisons
// lorraines and their farms, the granges, the church with its slate spire, the chapel's bell-cote, the mairie-école,
// the covered market and the arcaded row on the square, the round tower of the wall, the bakehouses and woodsheds,
// the shelled houses — with the gardens walled behind the houses; stone calvaries stand at the bridgehead and the
// cross lanes.

import { TRODDEN_GREEN_PAINT } from '../hardstandSurface.ts';
import { gully } from './geology.ts';
import { createMarshChannel } from './marshChannel.ts';

import * as detMath from '../../sim/detMath.ts';
import { WRECK_CASTS } from './wreckCasts.ts';
import { BUILDING_STYLES } from './buildingStyleTable.ts';
const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);

// The river: SW -> NE. Stations follow the low ground of the seed-1337 field
// (corridor DP over the marsh-less heightfield, $SP/r48a/analyze.mjs route);
// r 25 / dip 1.5 is the open river, the two authored CROSSINGS pinch it:
// the BRIDGE narrows under the coach road and the FORD under the manor lane.
// A road crossing is dry by construction (terrain.ts zeroes the water mask
// within 14 m of a road centreline and grades the causeway), so the river is
// fordable exactly where a lane crosses it and soft water elsewhere — except
// where a station authors `crossing: 'bridge'` (round 61, 2026-09-24): there
// the road crosses on a level stone deck resolved by terrain.ts (the span is
// the river's own wet reach along the road, the deck 2.4 m over the water
// surface, the approaches graded to it), the water keeps its level and its
// wetness under the deck, the bed stays the river bed, and mapKits.ts builds
// the arched span, the abutments and the parapets from that plane.
// 2026-10-03 (maps lane B, gauntlet wave 11: "a constant-width, steep-banked dark green channel with no meanders,
// gravel bars, shallows or bank vegetation… a canal"): the river meanders inside its valley. The stations swing up
// to 26 m either side of the old line in bends of about 200 m. Each bend's apex is a pool, wide (r 28) and deep (dip
// 1.7), against the outer bank, so the inner bank stays dry ground: the point bar. Between bends the channel crosses
// over a riffle, narrow (r 21) and shallow (dip 0.9). The weir reach, the bridge, the ford with the stations beside
// them, and both ends stay where they were, so the crossings, the mill and the roads' corridors keep their ground.
const RIVER_STATIONS = [
  { x: -450, z: -330, dip: 1.4 }, { x: -415, z: -297, r: 21, dip: 0.9 }, { x: -380, z: -264, r: 28, dip: 1.7 },
  { x: -336, z: -253, r: 21, dip: 0.9 }, { x: -285, z: -255, r: 21, dip: 0.9 }, { x: -237, z: -242, r: 28, dip: 1.7 },
  { x: -205, z: -206, r: 23, dip: 1.3 },
  { x: -176, z: -172 }, // the WEIR reach: the mill stands on the north bank here
  { x: -147, z: -140, r: 23, dip: 1.3 }, { x: -115, z: -113, r: 28, dip: 1.7 }, { x: -75, z: -106, r: 21, dip: 0.9 },
  { x: -40, z: -92 },
  { x: -20, z: -68, r: 18, dip: 1.0, crossing: 'bridge' as const }, // the BRIDGE narrows (coach road): a true span
  { x: 14, z: -42 }, { x: 60, z: -36, r: 23, dip: 1.3 }, { x: 103, z: -25, r: 28, dip: 1.7 }, { x: 140, z: 10 },
  { x: 186, z: 24, r: 17, dip: 1.5 }, // the FORD (manor lane): the wade over gravel (dip drops the lane to the water)
  { x: 230, z: 46 }, { x: 281, z: 67, r: 23, dip: 1.3 }, { x: 332, z: 101, r: 28, dip: 1.7 },
  { x: 356, z: 161, r: 21, dip: 0.9 }, { x: 364, z: 227, r: 21, dip: 0.9 }, { x: 378, z: 286, r: 28, dip: 1.7 },
  { x: 413, z: 335, r: 21, dip: 0.9 }, { x: 440, z: 390, dip: 1.3 },
].map((m) => ({ r: 25, dip: 1.5, ...m }));
const CROSSINGS = RIVER_STATIONS.filter(station => station.r < 25);
// 2026-10-03 (maps lane B, gauntlet wave 28: "a jagged, stair-stepped band with a pale cyan rim"): the bank line is
// smooth. The cells are circles (a plain station's shore carries capes, coves and 22 folded corners) at 0.96 of their
// radius, the plain shore's mean reach, laid at half a radius apart so the union of circles is scalloped by a metre at
// most (it was 4-5 m at 1.15 radii); the closer cells are shallower in proportion, so the bed keeps its depth.
const RIVER_BANK = [0.96, 0.96, 0.96, 0.96, 0.96, 0.96, 0.96, 0.96,
  0.96, 0.96, 0.96, 0.96, 0.96, 0.96, 0.96, 0.96] as const;
const RIVER = createMarshChannel(RIVER_STATIONS, 0.5).map(station => ({ ...station, radii: RIVER_BANK })).map(station => {
  let r = station.r;
  // New overlaps connect the river, but the crossing section at each authored
  // narrows stays inside its original bank envelope: a neighbour's circle may
  // not widen the wade where the lane crosses. Measured along the river's own
  // tangent at the crossing (the round-1 rule assumed a west-east river).
  for (const ford of CROSSINGS) {
    const index = RIVER_STATIONS.indexOf(ford);
    const previous = RIVER_STATIONS[index - 1], next = RIVER_STATIONS[index + 1];
    const length = detMath.hypot(next.x - previous.x, next.z - previous.z);
    const tx = (next.x - previous.x) / length, tz = (next.z - previous.z) / length;
    const dx = station.x - ford.x, dz = station.z - ford.z;
    const along = Math.abs(dx * tx + dz * tz);
    if (along >= r) continue;
    const across = Math.max(0, ford.r - Math.abs(-dx * tz + dz * tx));
    r = Math.min(r, detMath.hypot(along, across));
  }
  return r === station.r ? station : { ...station, r };
});

// The walled town on the north-bank rise; its market square is the crossroads
// where the coach road meets the mill lane and the manor lane.
const TOWN = { x0: -200, x1: -20, z0: 20, z1: 190 };

// The street village (the map-revival lane, round 5, 2026-10-09; gauntlet wave 319: "a scatter of free-standing cottages
// on an open meadow … no contiguous street frontage, yards or lanes"). A Lorraine village-rue: along the town's four
// street arms from the square, both sides, a continuous frontage of terraced houses and long farmhouses (the dwelling,
// the barn door and the stable under one roof, its long side on the street), eaves to the street, each behind its open
// usoir — the beaten fore-yard between the house fronts and the carriageway where the dung heap, the woodpile and the
// cart stand (the kit's dressing). Lanes break the rows into blocks; the square and the gates stay open. Every plot is a
// terrace site (props.ts plannedSites: its own stream, its author holds the footprints apart), its plot the kit's.
const SQUARE = { x: -110, z: 100, r: 30 };
/** The three arms: the coach road south and north of the square, the mill lane west. (2026-10-11, the coordinator's
 * fairness ruling, try f4: the north lane east kept no frontage — its rows walled the north team's approach to the
 * centre, alpha 30-10 at 40 all-bot games with them, main 22-18 without the village) */
const STREET_ARMS: ReadonlyArray<ReadonlyArray<readonly [number, number]>> = [
  [[-110, 100], [-90, 40], [-53, -33]],
  [[-110, 100], [-130, 170], [-150, 240]],
  [[-110, 100], [-180, 60], [-230, 0]],
];
/** From the road's line to the frontage: the carriageway's half width and the usoir (5-8 m). */
const USOIR_FRONT_M = [9.0, 11.5] as const;
const GATE_CLEAR_M = 10, LANE_EVERY_M = [48, 70] as const, LANE_M = 6;
/** The square's two composed buildings, pinned on its edges facing it (the facades lane's ask): the church on the north
 * edge between the coach road's north arm and the north lane, the inn on the west edge between the coach road and the
 * mill lane; the rows keep their distance (r). */
const SQUARE_SEATS = [
  { structure: 'church', x: -98.4, z: 131.9, yawDeg: -160, r: 17 },
  { structure: 'tavern', x: -137.2, z: 112.7, yawDeg: 115, r: 12 },
] as const;
function villageHash(a: number, b: number): number {
  let k = Math.imul(Math.round(a * 10) | 0, 0x27d4eb2d) ^ Math.imul(Math.round(b * 10) | 0, 0x165667b1) ^ 0x6a17;
  k = Math.imul(k ^ (k >>> 15), 0x85ebca6b); k = Math.imul(k ^ (k >>> 13), 0xc2b2ae35);
  return ((k ^ (k >>> 16)) >>> 0) / 4294967296;
}
function streetVillage(): Array<{ structure: string; x: number; z: number; yawDeg: number; plot?: { w: number; d: number }; terrace: true }> {
  const sites: Array<{ structure: string; x: number; z: number; yawDeg: number; plot?: { w: number; d: number }; terrace: true }> =
    SQUARE_SEATS.map(({ structure, x, z, yawDeg }) => ({ structure, x, z, yawDeg, terrace: true as const }));
  const inTown = (x: number, z: number, m: number) => x > TOWN.x0 + m && x < TOWN.x1 - m && z > TOWN.z0 + m && z < TOWN.z1 - m;
  for (const [ai, arm] of STREET_ARMS.entries()) {
    const cum = [0];
    for (let i = 1; i < arm.length; i++) cum.push(cum[i - 1] + detMath.hypot(arm[i][0] - arm[i - 1][0], arm[i][1] - arm[i - 1][1]));
    const at = (d: number): [number, number, number, number] => {
      let i = 1;
      while (i < cum.length - 1 && cum[i] < d) i++;
      const seg = cum[i] - cum[i - 1], t = (d - cum[i - 1]) / seg;
      const [ax, az] = arm[i - 1], [bx, bz] = arm[i];
      return [ax + (bx - ax) * t, az + (bz - az) * t, (bx - ax) / seg, (bz - az) / seg];
    };
    for (const side of [-1, 1] as const) {
      let d = SQUARE.r + 4, nextLane = d + LANE_EVERY_M[0] + villageHash(ai, side) * (LANE_EVERY_M[1] - LANE_EVERY_M[0]);
      let k = 0;
      while (d < cum[cum.length - 1]) {
        const u = villageHash(ai * 31 + side, k++);
        // a long farmhouse two plots in five, a terraced house otherwise
        const farm = u < 0.4;
        const w = farm ? 13.5 + villageHash(k, ai) * 3.5 : 6.8 + villageHash(k, ai) * 2.4;
        const depth = farm ? 9.0 + villageHash(ai, k) * 1.6 : 8.4 + villageHash(ai, k) * 2.8;
        if (d + w > nextLane) { d = nextLane + LANE_M; nextLane = d + LANE_EVERY_M[0] + u * (LANE_EVERY_M[1] - LANE_EVERY_M[0]); continue; }
        const [rx, rz, tx, tz] = at(d + w / 2);
        const nx = tz * side, nz = -tx * side; // this side's normal, away from the road
        const front = USOIR_FRONT_M[0] + villageHash(rx, rz) * (USOIR_FRONT_M[1] - USOIR_FRONT_M[0]);
        const x = rx + nx * (front + depth / 2), z = rz + nz * (front + depth / 2);
        const reach = detMath.hypot(w, depth) / 2;
        if (!inTown(x, z, GATE_CLEAR_M + reach * 0.6) || detMath.hypot(x - SQUARE.x, z - SQUARE.z) < SQUARE.r + reach
          || SQUARE_SEATS.some((seat) => detMath.hypot(x - seat.x, z - seat.z) < seat.r + reach)) { d += w; continue; }
        // the front (local +z) faces the road: yaw turns +z onto (-nx, -nz)
        const yawDeg = detMath.atan2(-nx, -nz) * 180 / Math.PI;
        sites.push({ structure: farm ? 'farmhouse' : 'rowhouse', x: +x.toFixed(2), z: +z.toFixed(2), yawDeg: +yawDeg.toFixed(1),
          plot: { w: +w.toFixed(2), d: +depth.toFixed(2) }, terrace: true });
        d += w + 0.25;
      }
    }
  }
  return sites;
}

export default {
  id: 'autumn',
  // (look-288) the far land drawn from the real place (hinterland/drafts/autumn.ts), judged over the old ring side by side
  hinterland: true,
  name: 'Amberford',
  blurb: 'Fall-gold broadleaf valley, a fording river and hillside farms',
  // Round 48: bots cross the river at the bridge and the ford only (the open
  // river is soft water). Reservoir uses the same policy around its basin.
  navigationWaterPolicy: 'avoid-liquid',

  terrain: {
    // round 48: a lowland river valley (was 1.05) — the water surface is one graded plane
    hillScale: 0.8,
    microScale: 1.0,
    rimH: 26,
    marshes: RIVER, // the river IS the marsh chain (soft, wadeable)
    // 2026-10-03 (maps lane B): three greens the zone-control discs seat on, sited for equal drives — the sunken lane's
    // green in the south-bank orchards near the southern deployment, the ford green on the north bank on the line of
    // equal drives and the fair green outside the walled town's east side near the northern arc. The two a lane
    // crosses take its height and grade (the brief's road-graded apron: a fixed level kinked the lane past 18 % at
    // seeds 2025 and 7719); the fair green stands at its ground's level. Each bank is wide enough to make no wall (maps
    // lane A's apron bank law).
    hardstands: [
      { x: 22, z: -192, width: 56, length: 56, yawDeg: 76, grade: 'road', bankM: 24, paint: TRODDEN_GREEN_PAINT },
      // (2026-10-17, the maps lane; 227 backlog) the ford green stays where it was: zone 2 is played on its north half at
      // (144, 60), and the steep cells Lane C found within 4 m of that seat (2026-10-16) were the f3 hedge-bank's faces
      // (retired below), not the green's edge. Re-centring the green on the seat (60 m at 144, 60) was tried and backed
      // out: its south bank no longer held Pine Hollow's bog above the water (12.4 % wet, minimapLiquidWater) or eased
      // the ford approach (road grade 0.180 at 185, 27). The f3 seat on the north meadow (128, 96-106) is no seat for
      // zone 2 — graded level there, the drives read 534 m from alpha against 371 m from bravo (objective symmetry 1.44)
      { x: 154, z: 54, width: 56, length: 56, yawDeg: -22, grade: 'road', bankM: 18, paint: TRODDEN_GREEN_PAINT },
      { x: 0, z: 102, width: 56, length: 56, yawDeg: 0, level: 4.5, grade: 0, bankM: 18, paint: TRODDEN_GREEN_PAINT },
    ],
    clearMarshVeg: true, // keep the channel clear of tufts; reeds stay on the banks
    // the manor lake is liquid water like the river (bogged 'soft'), not an ice pan
    softLakes: true,
    lakes: [
      { x: 140, z: 268, r: 50, depth: 1.2 }, // the manor park lake
    ],
    village: { ...TOWN, cx: -110, cz: 100, feather: 40, flatten: 0.80, relief: 0.18 },
    roads: { paths: [
      // 0 the old coach road: south edge -> the cross lanes -> the stone bridge -> the market square -> north edge
      [[300, -470], [262, -380], [200, -280], [120, -170], [13, -103], [-20, -68], [-53, -33], [-90, 40],
        [-110, 100], [-130, 170], [-150, 240], [-180, 330], [-210, 420], [-240, 470]],
      // 1 the manor lane: from the cross lanes north over the FORD, past the park to the north-east edge
      [[120, -170], [204, -20], [186, 24], [168, 68], [165, 110], [215, 190], [270, 270], [320, 360], [350, 470]],
      // 2 the mill lane: from the market square west along the north bank above the mill reach to the west edge.
      // Its border portal leaves at (-512,-188): the corridor the road completion stamps past radius 434 (68 m
      // either side of the added tail) must stay clear of the river's south-west end, whose bank-band samples
      // (1.8 R) would otherwise read a different rim in the completed and uncompleted builds (roadContinuity).
      [[-110, 100], [-180, 60], [-230, 0], [-260, -60], [-300, -120], [-360, -150], [-440, -170]],
      // 3 the sunken lane: along the south bank between the orchards, from the south-west corner to the cross lanes.
      // Its portal leaves at (-512,-477), far enough south that the river's end stations sit > 32 m inward of the
      // added tail (the stamped corridor never reaches their bank-band samples — roadContinuity).
      [[-470, -440], [-390, -370], [-300, -330], [-210, -290], [-130, -250], [-50, -215], [30, -200], [120, -170]],
      // 4 the north lane: from the market square east between the hedged fields to the manor gates
      [[-110, 100], [-30, 140], [60, 165], [140, 180], [215, 190]],
    ] },
    landforms: [
      // the wooded escarpment along the east (the manor park lies beyond its northern end)
      { kind: 'ridge', x: 420, z: -80, length: 480, width: 92, height: 11.5, yawDeg: 88 },
      // 2026-10-03 (maps lane B): coombes (geology.ts gullies) — dry chalk valleys cut the escarpment's west face
      // from the crown down to its foot, each a sheltered lane up the scarp
      ...gully(346, -232, 404, -226, 3.4, 14, 6),
      ...gully(344, -128, 404, -122, 3.8, 15, -7),
      ...gully(344, -22, 406, -16, 3.6, 14, 5),
      // the town rise on the north bank: the settlement keeps the whole knoll
      { kind: 'knoll', x: -110, z: 120, rx: 190, rz: 150, height: 4.2, settlementScale: 1 },
      // the west spur above the mill reach
      { kind: 'ridge', x: -320, z: -40, length: 320, width: 84, height: 7.0, yawDeg: 38 },
      // the south upland the coach road climbs out of toward the player's deployment
      { kind: 'ridge', x: 180, z: -330, length: 300, width: 96, height: 5.0, yawDeg: 15 },
      // The river VALLEY: the water is one graded plane (liquidMarshSurface fits a
      // 0.5 % fall SW -> NE), so the valley floor is sculpted to it — hills the river
      // cuts through become shallow gorges, hollows are filled to a terrace, and the
      // banks never stand as levees above the fields. wetScale 1 keeps every form
      // acting under the channel. Measured on the marsh-less field ($SP/r48a/design.mjs valley).
      { kind: 'knoll', x: -370, z: -284, rx: 55, rz: 45, height: 2.6, yawDeg: 30, wetScale: 1 },
      { kind: 'basin', x: -215, z: -200, rx: 130, rz: 75, height: -6.0, yawDeg: 33, wetScale: 1 },
      { kind: 'knoll', x: -95, z: -140, rx: 95, rz: 60, height: 4.8, yawDeg: 33, wetScale: 1 },
      { kind: 'knoll', x: -395, z: -335, rx: 90, rz: 60, height: 5.5, yawDeg: 30, wetScale: 1 },
      { kind: 'knoll', x: -48, z: -98, rx: 55, rz: 45, height: 3.2, yawDeg: 33, wetScale: 1 },
      { kind: 'knoll', x: -280, z: -180, rx: 50, rz: 40, height: 2.5, yawDeg: 33, wetScale: 1 },
      { kind: 'knoll', x: 300, z: 50, rx: 60, rz: 45, height: 2.5, yawDeg: 30, wetScale: 1 },
      { kind: 'basin', x: 55, z: -22, rx: 75, rz: 65, height: -4.5, yawDeg: 20, wetScale: 1 },
      // (f3: 4.0 -> 2.0 m, so the river knoll no longer commands the meadow north of it)
      { kind: 'knoll', x: 140, z: 10, rx: 50, rz: 45, height: 2.0, wetScale: 1 },
      { kind: 'basin', x: 312, z: 118, rx: 60, rz: 60, height: -6.0, wetScale: 1 },
      { kind: 'basin', x: 410, z: 300, rx: 110, rz: 70, height: -4.5, yawDeg: 68, wetScale: 1 },
      { kind: 'basin', x: 436, z: 384, rx: 62, rz: 52, height: -4.0, wetScale: 1 },
      { kind: 'basin', x: -290, z: -246, rx: 55, rz: 50, height: -3.0, yawDeg: 30, wetScale: 1 },
      // the FORD: the wade's bed sits at the water plane so the lane dips to a wheel-deep crossing
      { kind: 'basin', x: 186, z: 30, rx: 60, rz: 45, height: -2.4, yawDeg: 68, wetScale: 1 },
      // (2026-10-11, the map-revival lane; the coordinator's fairness ruling, try f3) zone 2's hedge-bank along its south
      // edge facing the river knoll. (2026-10-17, the maps lane; 227 backlog) retired: it stood on the lane at z 59 with
      // no wetScale, so the river's wet band and the lane left it no height; given its height it would raise a 1.6 m bank
      // across the lane inside zone 2's disc, its faces steeper than the disc allows (normal 0.93 < 0.94). The hedgerow
      // along the lane stays (vegetation belts).
    ],
  },

  spawns: {
    // player on the south-east upland's lower shelf (round 48 pacing, 2026-09-24:
    // the first pad at (330, -380) put the arc 870 m away — the far end of the
    // fleet — and the last bots ran out of clock; 60 m down the approach, minNy
    // 0.924, relief 2.8 m over 22 m, all four battlePacing seeds resolve): the
    // opening drive drops to the cross lanes and chooses the bridge or the ford.
    // The upland is uneven beyond the pad, so the allies deploy in Reservoir's
    // compact columns instead of the wide lateral arc.
    // (2026-10-10, the fairness ruling: 25 m farther up the shelf, as far as the zones' drives stay even)
    player: { x: 318, z: -352, formation: { columnSpacingM: 8, rowSpacingM: 13 } },
    // one enemy arc north of the town, clear of the coach road and the park
    // Flat-scanned on the marsh-less field ($SP/r48a/design.mjs pads): minNy >= 0.90
    // and relief <= 4 m over the 22 m pad, >= 30 m off a lane, >= 45 m apart, >= 800 m
    // from the player pad, clear of the town rise, the lake apron and the river.
    enemies: [
      { x: -280, z: 370 }, { x: -180, z: 440 }, { x: -120, z: 410 }, { x: -70, z: 360 },
      { x: -10, z: 370 }, { x: 50, z: 400 }, { x: 150, z: 410 },
    ],
  },

  splat: {
    // hay-gold meadow (procedural fallback; the sourced grass set carries an
    // olive-gold multiply tint — sourcedTextures TERRAIN_PLAN.autumn)
    grassTone: (h: number, s: number, l: number) => [0.135, clamp01(s * 0.9), clamp01(l * 1.02 + 0.02)],
    dirtTone: (h: number, s: number, l: number) => [0.082, clamp01(s * 0.9), clamp01(l * 0.98 + 0.02)],
    rockTone: (h: number, s: number, l: number) => [0.09, clamp01(s * 0.5), clamp01(l * 1.02 + 0.02)],
    // r3: dark olive-teal river water (raw layer + sky sheen read pale-grey)
    mudTone: (h: number, s: number, l: number) => [0.52, clamp01(s * 0.95), clamp01(l * 0.78)],
    // 2026-10-03 (maps lane B, gauntlet wave 28): an earthy bank — 3 m of trodden mud and gravel along the waterline,
    // fading over 10 m into the meadow (shoreDirtMask.ts); the damp margin and the reeds are the ground profile's
    // (groundRedux.ts), the muddy shallows the water's (waterContact.ts)
    shoreDirt: true,
    // open-water mode tuned RIVER: gentler foam (bank riffles), mud shoals
    seaLake: true,
    seaFoam: 0.12, // r4: bank riffles only — even 0.22 read as rapids sparkle at range
    // r2: river links are 25 m circles with soft feathered masks — the sea's
    // 0.40/0.78 ramp left only dotted puddle cores and painted the whole
    // channel as pale bare-mud apron. The tight ramp merges the chain into a
    // continuous waterway with narrow banks.
    seaRamp: [0.10, 0.45],
    iceDrift: 0.06,
    marshGloss: 0.85,
    iceSky: [0.26, 0.34, 0.42], // muted reflection; the river stays dark beneath it
    // the fall macro range: hay-gold lift, RUSSET-BROWN darkener, pale straw
    tintA: [1.18, 1.05, 0.72], tintB: [0.78, 0.70, 0.52], tintC: [1.10, 1.02, 0.78],
    roadTint: [1.0, 0.94, 0.82],
    fieldPatch: 1, // harvest-field patchwork on the open slopes
  },

  vegetation: {
    species: ['oak', 'aspen', 'birch', 'poplar'],
    clusterMix: [['oak', 0.45], ['aspen', 0.30], ['birch', 0.15], ['poplar', 0.10]],
    loneMix: [['oak', 0.38], ['aspen', 0.32], ['birch', 0.18], ['poplar', 0.12]],
    rimMix: [['oak', 0.38], ['aspen', 0.28], ['birch', 0.18], ['poplar', 0.16]],
    // round 48: the escarpment woods, the hedgerows and the orchard rows are
    // authored below; the random clusters and lone trees give way to them
    clusterCount: 50,
    loneCount: 130,
    rimCount: 95,
    grassDensity: 0.95,
    bushCount: 1.0,
    bushSpecies: 'oak',
    grassTexTone: (h: number, s: number, l: number) => [clamp01(h * 0.72), clamp01(s * 0.85), clamp01(l * 1.0 + 0.03)],
    tuftTone: (h: number, s: number, l: number) => [0.125, 0.30, clamp01(l * 0.95 + 0.05)],
    palettes: {
      // Autumn families use the existing species atlases. Muted card tints
      // avoid multiplying orange saturation twice; the atlas keeps its
      // clump-to-clump hue spread. cardL0 is wind flex, not color lightness.
      oak: {
        texTone: (h: number, s: number, l: number) => [clamp01(0.098 + (h - 0.22) * 0.75), clamp01(s * 0.72 + 0.02), clamp01(l * 1.16 + 0.03)],
        cardHue: 0.112, cardSat: 0.42, cardL0: 0.30,
        canopy: { hue: 0.112, sat: 0.44, l0: 0.33, l1: 0.50 },
        jitterHue: 0.85,
      },
      // Birch keeps gold; aspen is paler straw, not a second identical gold.
      birch: {
        birchLeaves: true,
        texTone: (h: number, s: number, l: number) => [clamp01(0.115 + (h - 0.10) * 0.12), clamp01(s * 0.55 + 0.12), clamp01(l * 0.92 + 0.10)],
        cardHue: 0.115, cardSat: 0.28, cardL0: 0.42,
        canopy: { hue: 0.115, sat: 0.34, l0: 0.36, l1: 0.52 },
        jitterHue: 0.6,
      },
      aspen: {
        birchLeaves: true,
        texTone: (h: number, s: number, l: number) => [clamp01(0.135 + (h - 0.10) * 0.10), clamp01(s * 0.40 + 0.08), clamp01(l * 0.92 + 0.10)],
        cardHue: 0.135, cardSat: 0.16, cardL0: 0.42,
        canopy: { hue: 0.135, sat: 0.24, l0: 0.36, l1: 0.52 },
        jitterHue: 0.6,
      },
      // Existing poplars supply ochre/olive variation without adding conifers.
      poplar: {
        texTone: (h: number, s: number, l: number) => [clamp01(0.145 + (h - 0.22) * 0.60), clamp01(s * 0.80 + 0.02), clamp01(l * 1.02)],
        cardHue: 0.150, cardSat: 0.26, cardL0: 0.30,
        canopy: { hue: 0.150, sat: 0.32, l0: 0.27, l1: 0.39 },
        jitterHue: 0.85,
      },
    },
    // Authored tree lines: the escarpment woods (four staggered ranks along
    // the east ridge), hedgerows on the field walls of both banks, the poplar
    // avenue up the manor drive. Belts are real cover (full site rules).
    belts: [
      // the wooded escarpment: four staggered ranks along the east ridge
      { x0: 372, z0: -300, x1: 372, z1: 120, gap: 10, jitter: 5, species: 'oak' },
      { x0: 390, z0: -310, x1: 390, z1: 130, gap: 9, jitter: 5, species: 'birch' },
      { x0: 408, z0: -300, x1: 408, z1: 140, gap: 9, jitter: 5, species: 'oak' },
      { x0: 426, z0: -290, x1: 426, z1: 130, gap: 10, jitter: 5, species: 'aspen' },
      // (f3) the hedgerow on zone 2's bank, its crest along the zone's south edge facing the river knoll
      { x0: 102, z0: 59, x1: 154, z1: 59, gap: 8, jitter: 1.5, species: 'oak' },
      // the sunken lane: hedgerows 14 m either side of the lane (south side first)
      { x0: -384, z0: -383, x1: -294, z1: -343, gap: 13, jitter: 2, species: 'oak' },
      { x0: -396, z0: -357, x1: -306, z1: -317, gap: 13, jitter: 2, species: 'oak' },
      { x0: -294, z0: -343, x1: -204, z1: -303, gap: 13, jitter: 2, species: 'oak' },
      { x0: -306, z0: -317, x1: -216, z1: -277, gap: 13, jitter: 2, species: 'oak' },
      { x0: -204, z0: -303, x1: -124, z1: -263, gap: 13, jitter: 2, species: 'oak' },
      { x0: -216, z0: -277, x1: -136, z1: -237, gap: 13, jitter: 2, species: 'oak' },
      { x0: -124, z0: -263, x1: -44, z1: -228, gap: 13, jitter: 2, species: 'oak' },
      { x0: -136, z0: -237, x1: -56, z1: -202, gap: 13, jitter: 2, species: 'oak' },
      { x0: -47, z0: -229, x1: 33, z1: -214, gap: 13, jitter: 2, species: 'oak' },
      { x0: -53, z0: -201, x1: 27, z1: -186, gap: 13, jitter: 2, species: 'oak' },
      { x0: 34, z0: -213, x1: 124, z1: -183, gap: 13, jitter: 2, species: 'oak' },
      { x0: 26, z0: -187, x1: 116, z1: -157, gap: 13, jitter: 2, species: 'oak' },
      // the north lane: hedgerows 14 m either side, east of the town wall
      { x0: -26, z0: 127, x1: 64, z1: 152, gap: 13, jitter: 2, species: 'oak' },
      { x0: -34, z0: 153, x1: 56, z1: 178, gap: 13, jitter: 2, species: 'oak' },
      { x0: 63, z0: 151, x1: 143, z1: 166, gap: 13, jitter: 2, species: 'oak' },
      { x0: 57, z0: 179, x1: 137, z1: 194, gap: 13, jitter: 2, species: 'oak' },
      { x0: 142, z0: 166, x1: 217, z1: 176, gap: 13, jitter: 2, species: 'oak' },
      { x0: 138, z0: 194, x1: 213, z1: 204, gap: 13, jitter: 2, species: 'oak' },
      // the manor drive: a poplar avenue 13 m either side of the lane up to the park
      { x0: 176, z0: 103, x1: 226, z1: 183, gap: 14, jitter: 1, species: 'poplar' },
      { x0: 154, z0: 117, x1: 204, z1: 197, gap: 14, jitter: 1, species: 'poplar' },
      { x0: 226, z0: 183, x1: 281, z1: 263, gap: 14, jitter: 1, species: 'poplar' },
      { x0: 204, z0: 197, x1: 259, z1: 277, gap: 14, jitter: 1, species: 'poplar' },
      { x0: 281, z0: 264, x1: 331, z1: 354, gap: 14, jitter: 1, species: 'poplar' },
      { x0: 259, z0: 276, x1: 309, z1: 366, gap: 14, jitter: 1, species: 'poplar' },
    ],
    authoredTrees: [
      // orchards on the south-bank terrace between the sunken lane and the river
      // (rows parallel to the river; rehoused lone oaks)
      { id: 'west-orchard-lower', species: 'oak', path: [[-300, -307], [-230, -269]], count: 10, width: 0.15 },
      { id: 'west-orchard-upper', species: 'oak', path: [[-306, -293], [-236, -254]], count: 10, width: 0.15 },
      { id: 'mid-orchard-lower', species: 'oak', path: [[-125, -212], [-54, -174]], count: 10, width: 0.15 },
      { id: 'mid-orchard-upper', species: 'oak', path: [[-131, -197], [-61, -159]], count: 10, width: 0.15 },
      { id: 'east-orchard-lower', species: 'oak', path: [[40, -134], [106, -90]], count: 10, width: 0.15 },
      { id: 'east-orchard-upper', species: 'oak', path: [[35, -119], [101, -75]], count: 10, width: 0.15 },
    ],
  },

  props: {
    // (landmarks-271, 2026-11-06; the owner: "new special buildings like the way our airport map has hangars and our
    // seaside map has a harbor area with a lighthouse ... integrated with the whole identity of the map") the Metz
    // forts the Third Army fought for in 1944 (src/world/landmarks/forts.ts casemateFort, style 'lorraine'): a casemate
    // group of the Fort Driant type cut into the côtes on each side of the valley, its concrete barracks front under the
    // turf with the turret battery's steel cupolas, the counterscarp and wire before it; one in each team's half, each as
    // far from its deployment (off the town's street arms, agreed with buildings-271).
    landmarks: [
      { kind: 'casemateFort', x: 350, z: -200, yawDeg: -90, params: { length: 55, cupolas: 3 }, name: 'the Metz fort on the east côte' },
      { kind: 'casemateFort', x: -360, z: 250, yawDeg: 90, params: { length: 55, cupolas: 3 }, name: 'the Metz fort on the west côte' },
      // (amberford-lavoir-272, 2026-11-10; the owner: "new special buildings ... integrated with the whole identity of the
      // map") the village lavoir (src/world/landmarks/village.ts lavoir): the covered wash-house of a Moselle village, cut
      // into the rise on the place's south-west quarter (civic/plans/autumn.ts la-place: the market's corner) between the
      // bots' line down the inn's front and the coach road's south arm, its arcade to the coach road, the well before its low
      // end. The spring rises at its uphill (south) end into the fontaine and the beasts' trough, the rill runs out of its
      // low end; its floor is terraced over the rise, a flight up to the middle arch. Set into the finished place (veto):
      // nothing else on the map moves. Seated clear of the place's corridors by 1.4 m (evidence probe-seat3).
      { kind: 'lavoir', x: -114.25, z: 74.5, yawDeg: 90, ground: 'veto', name: 'the lavoir on the place',
        params: { length: 10, depth: 6, bays: 3, spring: 'right', steps: 2.2 } },
    ],
    // (2026-10-17, the maps lane; the fleet dressing rules 227, the coordinator's ruling) a fence run's module or gate that
    // meets a building's plot is left out (props.ts dressingRules.fencesClearBuildings; no stub rule)
    dressingRules: { fencesClearBuildings: true },
    // the map-revival lane (2026-10-05): the Lorraine kit (maps/regional/lorrain.ts) builds the plan in the Moselle
    // valley's construction, every building where it stood
    architecture: BUILDING_STYLES.autumn.kit,
    // buildings-271 R4: the doorsteps (world/doorstepDressing.ts): pots, a bench, casks, logs and a cart by Amberford's 113 doors
    doorsteps: 150,
    // round 48: a market town's plan — the church and the inn on the square,
    // a Norman tower keep, the market hall and rows, shops, granaries and
    // cottages; consumed along the town's three streets, the remainder fills
    // the blocks between them
    // (the map-revival lane, round 5: the church and the inn stand pinned on the square, SQUARE_SEATS)
    plan: ['cottage', 'cornershop', 'market', 'marketRow', 'cottage', 'tower',
      'granary', 'cottage', 'schoolhouse', 'farmhouse', 'cottage', 'chapel', 'barn', 'cottage',
      'cornershop', 'cottage', 'ruin', 'cottage', 'granary', 'cottage', 'farmhouse', 'woodshed',
      'cottage', 'barn'],
    blockFill: true,
    // the map-revival lane (round 5): the street village's frontage (streetVillage above) stands first; the plan's other
    // buildings then take the blocks behind it
    plannedSites: streetVillage(),
    // the rise the town stands on: a long farmhouse steps its plinth over up to 2.1 m of fall (the default 1.7 refused two)
    maxSpread: 2.1,
    monument: true, // the market cross on the square
    destructibleBuildings: ['fieldhut', 'leanto', 'longhouse', 'commandtent'],
    tacticalBeats: [
      // the inn and yard at the south end of the bridge: the brawl for the crossing
      { id: 'bridgehead-inn', role: 'brawl', x: -10, z: -135, yawDeg: -50,
        structure: 'longhouse', redoubt: true, outcrop: { count: 5, radius: 9 }, wreck: true, wreckOffsetX: 16 },
      // the ford watch on the south bank east of the wade
      { id: 'ford-watch', role: 'scout', x: 240, z: -50, yawDeg: 10,
        structure: 'fieldhut', outcrop: { count: 4, radius: 8, scaleMax: 2.6 } },
      // the manor park: the headquarters camp on the lawn above the lake
      { id: 'manor-park-camp', role: 'support', x: 235, z: 320, yawDeg: -110,
        structure: 'commandtent', redoubt: true, outcrop: { count: 5, radius: 9 }, wreck: true, wreckOffsetZ: -16 },
    ],
    tones: {
      plaster: (h: number, s: number, l: number) => [0.11, clamp01(s * 0.4 + 0.3), clamp01(l + 0.24)], // the crépi's grey-beige on the kit's lime render (buildings-270)
      roof: (h: number, s: number, l: number) => [0.045, clamp01(s * 0.85), clamp01(l * 0.92)], // weathered red-brown tile
      stone: (h: number, s: number, l: number) => [0.09, clamp01(s * 0.6), clamp01(l * 0.98)],
      wood: (h: number, s: number, l: number) => [0.075, clamp01(s * 0.85), clamp01(l * 0.92)],
      straw: (h: number, s: number, l: number) => [0.105, clamp01(s * 0.9 + 0.05), clamp01(l * 1.05 + 0.05)], // bright hay
    },
    rockTone: (h: number, s: number, l: number) => [0.10, 0.10, clamp01(l * 0.95 + 0.02)], // mossy grey field stones
    wallStoneChance: 0.4,
    wallRuns: [
      // the town wall (gates open where the three streets pass)
      [TOWN.x0 + 4, TOWN.z0 + 4, TOWN.x0 + 4, TOWN.z1 - 4], [TOWN.x0 + 4, TOWN.z1 - 4, TOWN.x1 - 4, TOWN.z1 - 4],
      [TOWN.x1 - 4, TOWN.z1 - 4, TOWN.x1 - 4, TOWN.z0 + 4], [TOWN.x1 - 4, TOWN.z0 + 4, TOWN.x0 + 4, TOWN.z0 + 4],
      // (the bridge parapets stood here as two field-wall runs until round 61; they are the bridge kit's own solid
      // records on the deck now — a wall run seats on the terrain, which is the river bed under the span)
      // south-bank field walls: from the sunken lane's hedge toward the river bank
      [-173, -251, -185, -228, 1], [-82, -209, -97, -176, 1], [12, -185, -2, -112, 2], [89, -161, 56, -63, 3],
      // north-bank field walls: from the north lane down to the river bank
      [20, 112, 28, 32, 2], [110, 160, 112, 67, 3],
      // the manor park wall around the lake's south-west
      [40, 220, 40, 310, 2], [40, 310, 110, 330, 3],
      // the mill yard: behind the mill house on the reach above the bridge (mapKits derives the mill six links upstream)
      [-149, -104, -111, -80, 1],
    ],
    well: true, hayCrates: true, fences: true, telegraph: true, carts: true, logs: true,
    haystacks: 30, rocks: 180, outcrops: 18, craters: 44, rubblePiles: 0,
    // Legacy-map quality backport: modern hulks along the valley lanes (baked roster
    // tanks) + harvest-season logistics dressing
    // the map-vehicles lane (2026-10-06, the period ruling): no tank hulks — the public fleet has no tank of this
    // front's war; the war shows through the burnt period trucks and carts
    tankWrecks: WRECK_CASTS.autumn,
    sandbagLines: 10,
    hedgehogs: 5,
    cropFields: 8, // the harvest is in — stubble plots + standing rows on both banks
    cropForm: 'harvest',
    // world-dressing r1: harvest dressing — stook-heavy fields, wattle yard
    // hurdles, churns + laundry in the farmyards, carts on the lanes
    wallStyle: 'fieldstone',
    inhabit: {
      stalls: 4, benches: 2, coreClutter: 10,
      bales: 12, stooks: 14,
      troughs: 1, churns: 1, laundry: 1, handcarts: 2, carts: 3,
      roadFence: 'fenceplank', yardFence: 'fencewattle',
      // DESTRUCTIBLES r1: requisitioned farm lorries + roadside camps
      trucks: 3, jeeps: 1, drumClusters: 3, camps: 2,
      modernClutter: { barrier: 4, roadsign: 4, cone: 6, transformer: 3, cablespool: 3 },
    },
  },

  // the map-revival lane (2026-10-05; the scenery lane's generators, world/scenery.ts): the Lorraine crossroads'
  // calvaries in the golden Jaumont limestone — at the bridgehead on the town side and at the cross lanes south of the
  // river — and an iron field cross on the sunken lane
  scenery: {
    landmarks: [
      { kind: 'calvary', x: -44, z: -20, yawDeg: 30, geology: 'limestone', tone: [0.11, 0.32, 0.62], name: 'the calvary at the bridgehead' },
      { kind: 'calvary', x: 142, z: -158, yawDeg: -60, geology: 'limestone', tone: [0.11, 0.32, 0.62], name: 'the calvary at the cross lanes' },
      { kind: 'waysidecross', x: -255, z: -318, yawDeg: 24, name: 'the field cross on the sunken lane' },
    ],
  },

  horizon: {
    // fall uplands: rust-brown forest to near the crests, hazed warm
    // the mountains lane (2026-10-03, gauntlet wave 15: "mountain ranges behind places that have none"): a Norman / English river town's
    // downland and bocage: low rounded hills, no range
    baseHex: 0x6d6440, amp: 0.6, style: 'rolling', treeline: 0.94, treelineLayers: 2, panorama: { regional: 'upland', ampM: 150, trees: 16 },
    forestHex: 0x6a4d28, rockHex: 0x7a7260, haze: 0.95, grain: 0.7,
  },

  // round 71 (2026-09-25): the volumetric layer's cloudscape (engine/cloudscapes.ts; opt-in, ?clouds=volumetric)
  clouds: { regime: 'fair-weather-cumulus', coverage: 0.26, streets: 0.3, windDirDeg: 100, contrails: 0.3 },
  sky: {
    // low golden-afternoon sun — the light that sells the season
    sunElevationDeg: 24, sunAzimuthDeg: 115,
    turbidity: 3.4, rayleigh: 1.35, mieCoefficient: 0.006, mieDirectionalG: 0.82,
    fogDensity: 0.00070, fogTintHex: 0x9aa3b5, fogMix: 0.55, envIntensity: 0.2,
    cloudOpacity: 0.75, cloudOpacity2: 0.5, cloudTintHex: 0xfff4e4,
    sunIntensity: 4.3, sunColorHex: 0xffe6bd, hemiIntensity: 0.30,
    // 2026-10-01: the grounded light model's map levers (lightModel.ts LightingConfig)
    lighting: { groundAlbedoHex: 0x817359 },
    // 2026-10-14 (the SKY lane, SKY-02: a sky grade per place; atmosphere.ts sky grade, faded at a low sun and at night): a Lorraine autumn — a warm, mellow haze band over the fields
    atmosphere: { horizonTintHex: 0xe2dac8, horizonTintAmount: 0.35, horizonBandDeg: 9, zenithTintHex: 0x6c92c2, zenithTintAmount: 0.15 },
  },

  minimap: {
    base: [112, 96, 54], hard: [110, 100, 82], soft: [82, 88, 60],
    forest: 'rgba(96,58,22,0.82)', forestStroke: 'rgba(58,34,12,0.9)',
    water: 'rgba(58,86,96,0.85)', waterStroke: 'rgba(34,52,60,0.9)',
    roadCasing: 'rgba(48,40,26,0.9)', roadFill: 'rgba(200,180,138,0.95)',
    buildingFill: '#d9cfc0',
  },

  // behind the player's deployment on the south-east upland looking down the
  // coach road over the floodplain: ally tanks near-field, the bridge and the
  // river mid-frame, the walled town and its church on the rise beyond
  shot: { pos: [388, 34, -478], look: [-60, 6, 60] },
  // round 66 (2026-09-24, the FFT ocean): the river's ripple under a light air off the meadows
  ocean: { windSpeed: 2.6, windDirDeg: 100, fetchKm: 2, amplitude: 0.6, foam: 0, breakers: 0.05, caustics: 0.35 },
} satisfies import('./contracts.ts').MapCompositionConfig;
