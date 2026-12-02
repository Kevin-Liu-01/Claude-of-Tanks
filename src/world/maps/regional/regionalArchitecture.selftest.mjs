// Regional architecture kits (regional-buildings lane, 2026-10-03): every kit's builders build sound geometry, and a
// map that adopts a kit keeps every placement, draw and collision record count of its settlement stage.
//
//   - each builder: deterministic, finite, one attribute set per bucket (vertex colours in the coloured buckets, the
//     night mask on curtain panes), regional tags, dressing flagged noCollision, every part grounded through a chain of
//     contacts (structureAssemblyAudit), a derivable collision profile within the 64-part band cap, a triangle budget,
//     no inverted faces seen from outside (ray casts), and a mobile build whose collision equals the desktop one;
//   - the surfaces: deterministic painters, values in range, the session cache returning the same pixels;
//   - placement: the real road-building stage of props.ts (the frontage receipt's section harness) run with and
//     without each kit-adopting map's architecture places the same buildings, draws the same stream and builds the
//     same number of collision records;
//   - the plot: on those maps every kit building's collision-bearing parts stay inside its plot, at most PLOT_SLACK past
//     a side (or past the base geometry's own reach there): a kit builds the region's version inside the same lot.
import assert from 'node:assert/strict';
import { loadSourceSlice } from '../../../../tools/source-slice.test-support.mjs';
import * as THREE from 'three';
import { ARCHITECTURE_STYLES, ARCHITECTURE_STYLE_IDS, buildRegionalParts, rebuildRegionalStructure, resolveRegionalArchitecture } from './index.ts';
import { paintRatio } from './weather.ts';
import { AppearanceLedger } from './appearance.ts';
import { streamFrom } from './geometry.ts';
import { auditStructureAssembly } from '../structureAssemblyAudit.ts';
import { deriveRuntimeStructureCollisionProfile, appendStructureCollisionBand } from '../../structureCollision.ts';
import { paintRegionalSurfaceBuffers } from '../../regionalSurfaces.ts';
import { NIGHT_EMISSION_ATTRIBUTE } from '../../../engine/nightEmissionMaterial.ts';
import { buildingRoadStationIndices } from '../roadStations.ts';
import { roadSettlementJunction } from '../../roadSettlementJunction.ts';
import { roadBuildingFrontage, roadBuildingDoorAxis, buildingFootprintClearsRoads, roadBuildingClearanceCandidates, roadParcelAddsNoExclusion } from '../../roadBuildingFrontage.ts';
import { VILLAGE_BUILDERS } from '../villageKit.ts';
import { URBAN_BUILDERS } from '../urbanKit.ts';
import { STRUCTURE_BUILDERS, DESTRUCTIBLE_BUILDING_TYPES, REGIONAL_DESTRUCTIBLE_TYPES, makeTimberBathhouse } from '../structureKit.ts';
import { DESTRUCTIBLE_TYPES, WALL_SEG } from '../inhabitKit.ts';
import { addCatalogExterior, attachStructureBuildContext, carryExteriorChimneyTops, exteriorChimneyTops } from '../exteriorDetailKit.ts';
import { jitterUV } from '../../propGeometry.ts';
import { sampleObbGround } from '../../propPlacement.ts';
import { createHeightField } from '../../terrain.ts';
import { MAP_IDS, getMapConfig } from '../index.ts';
import { bindStructureSpans, describeStructure, tagStructureVertices } from '../../structureDamageSeam.ts';
import { createStructureDamage } from '../../../sim/structureDamage.ts';
import { worldBuildKey } from '../../destructibles.ts';
import { settleCatalogCuts } from '../railKit.ts'; // (integ/226: props.ts settles the catalog's cut halls after the catalog pass)
import { registerHooks } from 'node:module';

const STYLES = ARCHITECTURE_STYLES;
assert.deepEqual([...ARCHITECTURE_STYLE_IDS].sort(), STYLES.map((s) => s.id).sort(), 'the registry keys are the kits\' ids');
assert.ok(STYLES.length >= 13, 'a kit for every map rebuilt to the layout brief');
assert.equal(resolveRegionalArchitecture(undefined), null);
assert.throws(() => resolveRegionalArchitecture('atlantean'), /Unknown architecture style/);

const COLOURED = new Set(['structureMetal', 'structureWood', 'regionalPlaster', 'regionalPlaster2', 'regionalPlaster3', 'regionalStone', 'regionalRoof']);
/** After the weathering pass the plain wall and roof buckets are empty: every wall and roof is weathered. */
const WEATHERED_SOURCES = ['plaster', 'plaster2', 'plaster3', 'stone', 'roof'];
/** Representative base footprints (info) of the plan ids, measured from the base builders. */
const INFO = {
  alpine: [8.7, 10.5, 6.7], logcabin: [6.2, 7.0, 4.0], onionchurch: [7.5, 10.0, 12.2], yardshed: [3.6, 3.0, 3.2],
  cottage: [6.0, 8.4, 5.0], farmhouse: [13.4, 9.9, 6.0], tavern: [9.7, 14.9, 8.4], schoolhouse: [9.1, 16.1, 11],
  cornershop: [9.0, 9.0, 7.3], barn: [8.4, 12.3, 6.2], granary: [4.2, 6.4, 4.7], woodshed: [4.3, 5.4, 3.1],
  depot: [11, 20, 6], ruin: [6.8, 9.0, 3.0], church: [9.6, 23.1, 20.4], chapel: [5.8, 8.6, 8.0], mill: [6.6, 6.6, 9.9],
  boatshed: [9.0, 12.0, 5.0], tower: [3.8, 3.8, 9.4], foundryoffice: [13.5, 14.4, 9.8], warehouse: [16, 24, 7.5],
  // (the tselina kit's elevator, its own builder since 2026-10-10: built on the warehouse lot it stood on before)
  elevator: [16, 24, 7.5],
  rangerlodge: [12.8, 16.4, 10.7], marketRow: [12, 5.2, 3.2], fishery: [18, 20, 7], rowhouse: [9.6, 10.2, 11],
  netyard: [8.5, 6.5, 2.4],
  adobe: [6.6, 7.6, 4.2], caravanserai: [21.4, 19.4, 7.4], compound: [23, 14.5, 5.6], compoundSouk: [22, 16, 6],
  minaret: [4, 4, 13], bathhouse: [11, 10, 7], factory: [16, 26, 15], watertower: [5.6, 5.6, 14],
  shed: [8, 14, 6], stack: [3.4, 3.4, 26], market: [6.6, 5.2, 3.0], containerRow: [15, 6.4, 3.4], gantry: [21, 5.4, 12],
  firestation: [11.8, 15.4, 14.1],
  // the plan's light (railKit makeLighthouse): the breton phare and the nordland fyr on their keepers' houses
  lighthouse: [5.6, 5.6, 15],
  // the colony terrace's unauthored plot (terraceLayout.ts TERRACE_DEFAULT_PLOT: four houses)
  terrace: [22, 9.6, 9],
  // the megacity landmarks the city kits (Sarajevo, Shanghai) rebuild (structureKit.ts footprints)
  megatower: [23.7, 24.7, 64.8], needletower: [19, 21, 64.9], arcology: [31, 23.2, 49.7], terracetower: [25.4, 22.4, 56.3],
  civichall: [33.2, 22.8, 14.7], parkingdeck: [27.4, 22.4, 13.7], broadcasttower: [24.2, 20.2, 60.1],
};
// triangles per building, the three-storey tavern included (its forty windows cut into the wall with reveals, sills,
// frames, bars and shutters, its window boxes, bench, woodpile, roof ladder and aerial, and a stripped roof patch when
// the wear pass damages it)
const BUDGET = 12000;
const ray = new THREE.Raycaster();

function build(style, id, seed, wallBucket, tier = 'desktop', pose = {}) {
  const [w, d, h] = INFO[id] ?? [7, 9, 6];
  return buildRegionalParts(style, {
    structureId: id, info: { w, d, h }, bounds: { minX: -w / 2, maxX: w / 2, minZ: -d / 2, maxZ: d / 2, maxY: h },
    wallBucket, rng: streamFrom(seed), variant: streamFrom(seed * 7 + 3), mapId: 'selftest', snowCap: false, tier, ...pose,
  }, streamFrom(seed * 3 + 5));
}
/** A build's solid (collision-bearing) envelope in its own frame. */
function solidEnvelope(parts) {
  const b = new THREE.Box3();
  for (const g of Object.values(parts).flat()) {
    if (g.userData.noCollision) continue;
    g.computeBoundingBox();
    if (g.boundingBox && !g.boundingBox.isEmpty()) b.union(g.boundingBox);
  }
  return b;
}
/** World poses a placed rebuild hands a kit (types.ts RegionalBuildContext x, z, yaw): look and form choices only. */
const POSES = [{ x: 140, z: -60, yaw: 0.7 }, { x: -310, z: 255, yaw: -2.2 }, { x: 0, z: 0, yaw: Math.PI }];
/**
 * Footprint coverage (the map-revival lanes, 2026-10-05): a kit's solid envelope reaches every side of the base's
 * measured reach (ctx.bounds) to within COVER_M. A kit body narrower than the building it replaces opens a lane beside
 * it: Titan Gorge's wool barn, 2.4 m shorter than the warehouse it replaced, opened a tank-wide gap to its neighbour,
 * the bots drove through it and the pacing receipt's matches ended a minute early. The kits merged before the rule are
 * allowlisted (their maps passed pacing as they stand); their shortfalls are printed, not failed.
 */
const COVER_M = 0.5;
const COVERAGE_ALLOWLIST = new Set(['hessian', 'dalmatian', 'breton', 'kolkhoz', 'polder', 'eifel', 'mekong', 'bengal', 'franconian', 'ksar',
  'wadirum', 'ruhr', 'kohima', 'hostomel']);
const coverageShort = [];
const all = (parts) => Object.values(parts).flat();
function positions(parts) {
  return Object.entries(parts).map(([bucket, list]) => [bucket, list.map((g) => Array.from(g.getAttribute('position').array))]);
}

let builders = 0, triangles = 0, worst = 0, fine = 0;
for (const style of STYLES) {
  assert.ok(style.region.length > 20, `${style.id}: the kit names its region`);
  for (const id of Object.keys(style.builders)) {
    for (const [seed, wallBucket] of [[11, 'stone'], [29, 'plaster2']]) {
      const parts = build(style, id, seed, wallBucket);
      const again = build(style, id, seed, wallBucket);
      assert.deepEqual(positions(again), positions(parts), `${style.id}/${id}: deterministic for one seed`);
      let tris = 0, decor = 0, structural = 0, lit = 0;
      for (const [bucket, list] of Object.entries(parts)) {
        const sets = new Set();
        for (const g of list) {
          const names = Object.keys(g.attributes).sort().join(',');
          sets.add(names);
          assert.ok(g.index === null, `${style.id}/${id}/${bucket}: non-indexed`);
          assert.ok(g.userData.regional && g.userData.uvJitter === 'none', `${style.id}/${id}/${bucket}: regional tags`);
          assert.ok(g.hasAttribute('uv') && g.hasAttribute('normal'), `${style.id}/${id}/${bucket}: uv + normal`);
          assert.equal(g.hasAttribute('color'), COLOURED.has(bucket), `${style.id}/${id}/${bucket}: vertex colour exactly in the coloured buckets`);
          assert.equal(g.hasAttribute(NIGHT_EMISSION_ATTRIBUTE), bucket === 'curtain', `${style.id}/${id}/${bucket}: night mask exactly on curtain panes`);
          for (const v of g.getAttribute('position').array) assert.ok(Number.isFinite(v), `${style.id}/${id}: finite`);
          tris += g.getAttribute('position').count / 3;
          if (g.userData.noCollision) decor++; else structural++;
          if (bucket === 'curtain') lit += Array.from(g.getAttribute(NIGHT_EMISSION_ATTRIBUTE).array).filter((m) => m === 1).length;
        }
        assert.ok(sets.size <= 1, `${style.id}/${id}/${bucket}: one attribute set (${[...sets].join(' | ')})`);
        if (WEATHERED_SOURCES.includes(bucket)) assert.equal(list.length, 0, `${style.id}/${id}/${bucket}: weathered into its regional bucket`);
      }
      if (parts.curtain.length) assert.ok(lit >= 6, `${style.id}/${id}: curtain panes carry a lit outward face`);
      assert.ok(structural > 0, `${style.id}/${id}: structural geometry for collision`);
      assert.ok(tris <= BUDGET, `${style.id}/${id}: ${tris} triangles within ${BUDGET}`);
      const audit = auditStructureAssembly(parts);
      assert.equal(audit.unsupportedParts, 0, `${style.id}/${id}: every part reaches the ground through contacts`);
      const profile = deriveRuntimeStructureCollisionProfile(parts);
      assert.ok(profile.contact.parts.length >= 1, `${style.id}/${id}: a ground-contact band`);
      for (const band of profile.shell) assert.ok(band.parts.length <= 64, `${style.id}/${id}: shell band within the 64-part cap`);
      // the phones leave out dressing only: the collision a host certifies is tier-independent
      const mobile = build(style, id, seed, wallBucket, 'mobile');
      assert.deepEqual(JSON.stringify(deriveRuntimeStructureCollisionProfile(mobile)), JSON.stringify(profile),
        `${style.id}/${id}: mobile collision equals desktop`);
      assert.ok(all(mobile).reduce((n, g) => n + g.getAttribute('position').count / 3, 0) <= tris, `${style.id}/${id}: mobile builds no more`);
      // the fine joinery (geometry.ts EmitOptions.fine: frames, bars, rails, panels, the sides of timbers and leaves) is
      // receive-only dressing props.ts draws near the camera only, and a phone never builds it
      let pieces = 0;
      for (const g of all(parts)) if (g.userData.fine) {
        assert.ok(g.userData.noCollision && !g.userData.castsShadow, `${style.id}/${id}: fine joinery is receive-only dressing`);
        pieces++;
      }
      if (pieces) fine++;
      assert.ok(all(mobile).every((g) => !g.userData.fine), `${style.id}/${id}: a phone builds no fine joinery`);
      // inverted faces: rays from outside must first hit a face that looks back at them
      const meshes = [];
      for (const [bucket, list] of Object.entries(parts)) for (const g of list) {
        const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide })); m.userData.bucket = bucket; meshes.push(m);
      }
      const [w, d, h] = INFO[id] ?? [7, 9, 6];
      const rng = streamFrom(seed * 7 + 1);
      let hits = 0, back = 0;
      for (let i = 0; i < 400; i++) {
        const az = rng() * Math.PI * 2, el = (rng() * 0.9 - 0.15) * Math.PI / 2;
        const dir = new THREE.Vector3(Math.cos(el) * Math.cos(az), Math.sin(el), Math.cos(el) * Math.sin(az));
        const target = new THREE.Vector3((rng() - 0.5) * w, rng() * h * 1.3, (rng() - 0.5) * d);
        ray.set(target.clone().addScaledVector(dir, 60), dir.clone().negate());
        const hit = ray.intersectObjects(meshes, false)[0];
        if (!hit) continue;
        hits++;
        if (hit.face.normal.dot(dir) < -0.05) back++;
      }
      assert.ok(back <= Math.max(2, hits * 0.005), `${style.id}/${id}: ${back} of ${hits} first hits see an inverted face`);
      // the world pose (x, z, yaw) is for look and form choices: at every pose the build stays deterministic and its solid
      // envelope never reaches past both the plot and the unposed build's reach (it never changes the footprint); the
      // first seed's builds carry the poses
      const plain = solidEnvelope(parts);
      for (const pose of seed === 11 ? POSES : []) {
        const posed = build(style, id, seed, wallBucket, 'desktop', pose);
        if (pose === POSES[0]) {
          const again2 = build(style, id, seed, wallBucket, 'desktop', pose);
          assert.deepEqual(positions(again2), positions(posed), `${style.id}/${id}: deterministic at a pose`);
          for (const g of all(again2)) g.dispose();
        }
        const env = solidEnvelope(posed);
        for (const [side, a, b, half] of [['+x', env.max.x, plain.max.x, w / 2], ['-x', -env.min.x, -plain.min.x, w / 2],
          ['+z', env.max.z, plain.max.z, d / 2], ['-z', -env.min.z, -plain.min.z, d / 2]]) {
          assert.ok(a <= Math.max(b, half) + 0.05, `${style.id}/${id}: at yaw ${pose.yaw.toFixed(2)} the solid reaches ${a.toFixed(2)} m on ${side}, `
            + `past the plot (${half.toFixed(2)}) and the unposed build (${b.toFixed(2)})`);
        }
        for (const g of all(posed)) g.dispose();
      }
      {
        // the solid envelope against the bounds the builder was handed (the plot's, here)
        const env = solidEnvelope(parts);
        const short = [['+x', w / 2 - env.max.x], ['-x', env.min.x + w / 2], ['+z', d / 2 - env.max.z], ['-z', env.min.z + d / 2]]
          .filter(([, gap]) => gap > COVER_M).map(([side, gap]) => `${side} ${gap.toFixed(2)} m`);
        if (short.length) {
          if (COVERAGE_ALLOWLIST.has(style.id)) { if (seed === 11) coverageShort.push(`${style.id}/${id} (${short.join(', ')})`); }
          else assert.fail(`${style.id}/${id}: the solid envelope stops short of the base's reach by ${short.join(', ')} (COVER_M ${COVER_M} m): a lane opens beside it`);
        }
      }
      triangles += tris; worst = Math.max(worst, tris); builders++;
      for (const g of [...all(parts), ...all(again), ...all(mobile)]) g.dispose();
    }
  }
}
// most builders have windows, doors or timbers (172 of 286 on 2026-10-03; the rest: stalls, sheds, ruins, bare towers)
assert.ok(fine >= builders / 2, `most builds carry fine joinery (${fine} of ${builders})`);
console.log(`regional builders: ${builders} builds sound, ${Math.round(triangles / builders)} triangles mean, ${worst} worst, ${fine} with fine joinery`);
console.log(`regional coverage: every builder of a new kit reaches its bounds to within ${COVER_M} m; allowlisted builders short of theirs `
  + `(${coverageShort.length}): ${coverageShort.join('; ')}`);

// Surfaces: deterministic, in range, cached.
for (const [target, kind] of [['roof', 'beavertail'], ['roof', 'canal'], ['roof', 'slate'], ['stone', 'sandstone'], ['stone', 'limestone'], ['stone', 'granite'],
  ['concrete', 'boardFormed'], ['concrete', 'poured']]) {
  const paint = () => { const g = paintRegionalSurfaceBuffers(target, kind, [0.5, 0.4, 0.3], 7); let s = g.next(); while (!s.done) s = g.next(); return s.value; };
  const a = paint(), b = paint();
  assert.deepEqual(Buffer.from(a.px.buffer), Buffer.from(b.px.buffer), `${kind}: deterministic pixels`);
  for (let i = 0; i < a.hgt.length; i += 97) {
    assert.ok(a.hgt[i] >= 0 && a.hgt[i] <= 1 && a.rough[i] >= 0 && a.rough[i] <= 1.05, `${kind}: height and roughness in range`);
  }
  // seamless: the wrap from the last column (row) into the first is no harsher than the harshest interior neighbour
  // pair — tile joints included — so the repeat shows no seam line
  const s = a.size, lum = (x, y) => { const j = (y * s + x) * 4; return a.px[j] + a.px[j + 1] + a.px[j + 2]; };
  const colDiff = (x0, x1) => { let d = 0; for (let y = 0; y < s; y++) d += Math.abs(lum(x0, y) - lum(x1, y)); return d; };
  const rowDiff = (y0, y1) => { let d = 0; for (let x = 0; x < s; x++) d += Math.abs(lum(x, y0) - lum(x, y1)); return d; };
  let colMax = 0, rowMax = 0;
  for (let k = 0; k + 1 < s; k++) { colMax = Math.max(colMax, colDiff(k, k + 1)); rowMax = Math.max(rowMax, rowDiff(k, k + 1)); }
  // (a joint falling exactly on the wrap splits its darkness differently from one at a fractional pixel: 15 % slack)
  assert.ok(colDiff(s - 1, 0) <= colMax * 1.15, `${kind}: the tile wraps across u without a seam`);
  assert.ok(rowDiff(s - 1, 0) <= rowMax * 1.15, `${kind}: the tile wraps across v without a seam`);
}
console.log('regional surfaces: deterministic, in range, seamless');

// Placement: the production road-building stage with and without each adopting map's kit.
const propsUrl = new URL('../../props.ts', import.meta.url).href;
const hooks = registerHooks({ load(url, context, next) {
  const result = next(url, context);
  if (url !== propsUrl) return result;
  return { ...result, source: result.source.toString() + '\nexport { makeCottage, makeBarn, makeTower, makeRuin, makeAdobe, makeRowhouse };' };
} });
const originals = await import('../../props.ts');
hooks.deregister();
// (inherited-reds-276) props.ts as a slice (tools/source-slice.test-support.mjs): the sections close over the module's
// imports and the build's inert locals they read (withContacts, 00fb16fc78, was missing), and name any other it gains
const props = await loadSourceSlice(new URL('../../props.ts', import.meta.url));
const names = ['plaster', 'plaster2', 'plaster3', 'stone', 'roof', 'wood', 'dark', 'glass', 'curtain', 'straw', 'baked', 'steel', 'structureMetal', 'structureWood',
  'regionalPlaster', 'regionalPlaster2', 'regionalPlaster3', 'regionalStone', 'regionalRoof'];
const section = (start, end) => props.section(start, end);
// the plot audit: each kit rebuild's solid envelope against its plot and the base geometry it replaced
const PLOT_SLACK = 0.8;
const envelopes = [];
function boundsOf(buckets, keep) {
  const b = { minX: Infinity, maxX: -Infinity, minZ: Infinity, maxZ: -Infinity };
  for (const list of Object.values(buckets)) {
    if (!Array.isArray(list)) continue;
    for (const g of list) {
      if (!keep(g)) continue;
      g.computeBoundingBox();
      const box = g.boundingBox;
      if (!box || box.isEmpty()) continue;
      b.minX = Math.min(b.minX, box.min.x); b.maxX = Math.max(b.maxX, box.max.x);
      b.minZ = Math.min(b.minZ, box.min.z); b.maxZ = Math.max(b.maxZ, box.max.z);
    }
  }
  return b;
}
function recordingRebuild(style, structureId, base, info, wallBucket, context, x, z, yaw) {
  const before = boundsOf(base, () => true);
  const out = rebuildRegionalStructure(style, structureId, base, info, wallBucket, context, x, z, yaw);
  if (out) envelopes.push({ structureId, x, z, info, base: before, kit: boundsOf(out, (g) => !g.userData.noCollision) });
  return out;
}
const dependencies = { roadSettlementJunction, buildingRoadStationIndices, THREE, VILLAGE_BUILDERS, URBAN_BUILDERS, STRUCTURE_BUILDERS, DESTRUCTIBLE_BUILDING_TYPES,
  // Plan W (2026-10-13): the structure shell pool belongs to the browser's async build; this Node build derives every
  // structure's shells inline, as the manifests and hosts do (no pool, no sourced-texture worker)
  structureShellPoolFor: () => null, sourceApplication: {},
  // (perf-248) and no broken-vehicle pool: every broken body builds inline (props.ts brokenVehiclePoolFor)
  brokenVehiclePoolFor: () => null,
  makeTimberBathhouse, addCatalogExterior, attachStructureBuildContext, carryExteriorChimneyTops, exteriorChimneyTops, jitterUV,
  sampleObbGround, deriveRuntimeStructureCollisionProfile, appendStructureCollisionBand,
  rebuildRegionalStructure: recordingRebuild, resolveRegionalArchitecture,
  // (buildings-270) the build's appearance ledger, as props.ts makes one per world build: no two neighbours alike
  lookLedger: new AppearanceLedger(),
  // (260) the props build's paced rebuild: the same recording, drained at once
  // oxlint-disable-next-line require-yield -- the recording rebuild returns at once
  rebuildRegionalStructureSteps: function* (...args) { return recordingRebuild(...args); },
  // destruction (2026-10-07): a placed structure is described and tagged where it is built (props.ts describeStructureAt)
  bindStructureSpans, describeStructure, tagStructureVertices, createStructureDamage, settleCatalogCuts,
  // (2026-11-02 audit R2) a structure's measures queue under its world's build key (props.ts worldKey = worldBuildKey(cfg))
  worldBuildKey,
  buildingFootprintClearsRoads, roadBuildingFrontage, roadBuildingDoorAxis, roadBuildingClearanceCandidates, roadParcelAddsNoExclusion,
  ...Object.fromEntries(['mulberry32', 'makeCottage', 'makeBarn', 'makeTower', 'makeRuin', 'makeAdobe', 'makeRowhouse'].map((key) => [key, originals[key]])),
};
const stage = props.compile(dependencies, `return function* place(config, heightField) {
  const P = { sideSkip: 0.25, spacingPad: 9, buildingLat: [10, 4], maxSpread: 1.7, wallStoneChance: 0.25, ...config.props };
  const L = heightField._layout, v = L.village, mapId = config.id, noVeg = heightField._noVeg;
  const worldKey = worldBuildKey(config);
  const town = P.town ? { ...v, ...P.town } : v; // the settlement the props dress (props.ts)
  const seed = 2002, rng = mulberry32(seed), detailUvRng = () => 0.5;
  const buckets = Object.fromEntries(${JSON.stringify(names)}.map(name => [name, []]));
  const group = new THREE.Group(), obstacles = [], colliders = [], buildingFeatures = [];
  const foundryDonors = null; let wharfFishery = null;
  const _mat4 = new THREE.Matrix4(), _quat = new THREE.Quaternion(), _posv = new THREE.Vector3();
  const _upAxis = new THREE.Vector3(0,1,0), _one = new THREE.Vector3(1,1,1);
  const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));
  const ensureSteelAtlas = () => {};
  const ensureSteelAtlasSteps = function* () {};
  const regionalSun = config.sky?.sunAzimuthDeg !== undefined ? { sunAzimuthDeg: config.sky.sunAzimuthDeg } : {}; // props.ts: the sun the kit's roofs weather by
  const regionalArchitecture = resolveRegionalArchitecture(P.architecture);
  // the build's locals the sections read, as props.ts declares them per build (the slice names any they gain): the
  // desktop's ground contacts, the surface materials it keeps
  const mobileProps = false, retainedSurfaceMaterials = [];
  // (ruinspires-gpu-step-279) a props surface's batching variant: none in this Node build (its meshes draw as they are)
  const batchVariantOf = () => null;
  ${props.LOCALS}
  ${section('function mergeInto(', 'type GroundDecalKind')}
  ${section('  function groundFit(', "  yield { stage: 'yard-clutter' };\n")}
  ${section('  const roads = L.roads;', '  // heaped masonry chunks')}
  const triangles = Object.fromEntries(Object.entries(buckets).map(([k, list]) => [k, list.reduce((n, g) => n + (g.index ? g.index.count : g.getAttribute('position').count) / 3, 0)]));
  for (const list of Object.values(buckets)) for (const g of list) g.dispose();
  return { buildings: buildingFeatures, rngTail: rng(), obstacles: obstacles.length, colliders: colliders.length, triangles };
}`);
function run(config) {
  const iterator = stage(config, createHeightField(1337, config));
  let step = iterator.next(); while (!step.done) step = iterator.next();
  // (buildings-271) a kit building's ground-contact reader (props.ts withContacts) is a closure per build; this law
  // compares pose, footprint and kind
  for (const feature of step.value.buildings) delete feature.contacts;
  return step.value;
}
const adopting = MAP_IDS.filter((id) => getMapConfig(id).props?.architecture);
assert.ok(adopting.length >= 3, 'the kits are in use');
for (const id of adopting) {
  const config = getMapConfig(id);
  assert.ok(resolveRegionalArchitecture(config.props.architecture), `${id}: names a known kit`);
  const without = { ...config, props: { ...config.props, architecture: undefined } };
  const before = run(without);
  envelopes.length = 0;
  const after = run(config);
  assert.deepEqual(after.buildings, before.buildings, `${id}: every building keeps its pose, footprint and kind`);
  assert.equal(after.rngTail, before.rngTail, `${id}: the placement stream draws exactly as before`);
  assert.equal(after.obstacles, before.obstacles, `${id}: one ground-contact record per building, as before`);
  let worstPast = 0;
  for (const e of envelopes) {
    const hw = e.info.w / 2, hd = e.info.d / 2;
    for (const [side, kitPast, basePast] of [
      ['+x', e.kit.maxX - hw, e.base.maxX - hw], ['-x', -e.kit.minX - hw, -e.base.minX - hw],
      ['+z', e.kit.maxZ - hd, e.base.maxZ - hd], ['-z', -e.kit.minZ - hd, -e.base.minZ - hd],
    ]) {
      if (!Number.isFinite(kitPast)) continue;
      worstPast = Math.max(worstPast, kitPast - Math.max(0, basePast));
      assert.ok(kitPast <= Math.max(0, basePast) + PLOT_SLACK, `${id}: the ${config.props.architecture} ${e.structureId} at (${e.x.toFixed(1)}, ${e.z.toFixed(1)}) `
        + `reaches ${kitPast.toFixed(2)} m past its ${e.info.w.toFixed(1)} x ${e.info.d.toFixed(1)} m plot on ${side} (the base geometry ${basePast.toFixed(2)} m)`);
    }
  }
  assert.ok(envelopes.length > 0, `${id}: the kit rebuilt no building`);
  const tb = Object.values(before.triangles).reduce((a, b) => a + b, 0), ta = Object.values(after.triangles).reduce((a, b) => a + b, 0);
  console.log(`${id} (${config.props.architecture}): ${after.buildings.length} buildings in place, stream exact; settlement triangles ${tb} → ${ta}, shell records ${before.colliders} → ${after.colliders}; `
    + `${envelopes.length} kit buildings inside their plots (worst ${worstPast.toFixed(2)} m past the plot or the base)`);
}
// the kits' light-family variants (structureKit REGIONAL_DESTRUCTIBLE_TYPES, swapped in through props.ts LOCAL_TYPES):
// a known kit, an existing family, the family's footprint, class, hit points and crush threshold, a grounded build
// (mergeConnectedStructure certifies it) inside the family's box, and a broken state
for (const [kit, table] of Object.entries(REGIONAL_DESTRUCTIBLE_TYPES)) {
  assert.ok(ARCHITECTURE_STYLE_IDS.includes(kit), `${kit}: light variants for an unknown kit`);
  for (const [key, meta] of Object.entries(table)) {
    const base = DESTRUCTIBLE_BUILDING_TYPES[key];
    assert.ok(base, `${kit}/${key}: no such light family`);
    for (const field of ['hw', 'hl', 'h', 'cls', 'contact', 'keep', 'crushMin', 'collider']) {
      assert.equal(meta[field], base[field], `${kit}/${key}: ${field} must stay the family's`);
    }
    const g = meta.build(streamFrom(7));
    g.computeBoundingBox();
    const bb = g.boundingBox;
    assert.ok(Math.max(-bb.min.x, bb.max.x) <= base.hw + 0.4 && Math.max(-bb.min.z, bb.max.z) <= base.hl + 0.4, `${kit}/${key}: the build leaves the family's footprint`);
    assert.ok(bb.max.y <= base.h + 0.05 && bb.min.y >= -0.05, `${kit}/${key}: the build leaves the family's height band`);
    assert.ok(meta.broken(streamFrom(9)).getAttribute('position').count > 0, `${kit}/${key}: no broken state`);
    console.log(`${kit} ${key}: a ${base.family} variant, ${(g.index ? g.index.count : g.getAttribute('position').count) / 3} triangles`);
  }
}
// (the map-revival lane, 2026-10-07, Amberford's cost trim) a kit that folds its third plaster paint into its second's
// bucket (ArchitectureStyle.foldThirdPlaster; weather.ts plaster3Fold, the ratio paintRatio takes from the kit's own two
// paints): its plaster3 walls draw from regionalPlaster2, each vertex the unfolded colour times the ratio, and
// regionalPlaster3 stays empty; the same kit unfolded builds as before. Lorraine is the only kit that folds.
{
  assert.deepEqual(STYLES.filter((s) => s.foldThirdPlaster).map((s) => s.id), ['lorrain'], 'Lorraine is the only kit that folds');
  const lorrain = resolveRegionalArchitecture('lorrain');
  const unfoldedKit = { ...lorrain, foldThirdPlaster: false };
  const ctx = () => ({ structureId: 'cottage', info: { w: 7, d: 9, h: 6 }, bounds: { minX: -3.5, maxX: 3.5, minZ: -4.5, maxZ: 4.5, maxY: 6 },
    wallBucket: 'plaster3', rng: streamFrom(29), variant: streamFrom(29 * 7 + 3), mapId: 'selftest', snowCap: false, tier: 'desktop' });
  const ratio = paintRatio(lorrain.surfaces.tones.plaster2, lorrain.surfaces.tones.plaster3);
  // (buildings-270: the tones from the place's photos, Main 11-06: the lime greyer and bluer, its blue 2.12x the rose-beige's;
  // the fold's colour is the vertex's times the ratio, unclamped, and the folded-against-plain checks below hold it)
  assert.ok(ratio.every((v) => v > 0.5 && v < 2.5) && Math.abs(ratio[2] - ratio[0]) > 0.2, `the grey lime over the rose-beige: ${ratio.map((v) => v.toFixed(3))}`);
  const plain = buildRegionalParts(unfoldedKit, ctx(), streamFrom(29 * 3 + 5));
  const folded = buildRegionalParts(lorrain, ctx(), streamFrom(29 * 3 + 5));
  const flat = (parts, bucket, attr) => parts[bucket].flatMap((g) => Array.from(g.getAttribute(attr).array));
  assert.ok(plain.regionalPlaster3.length > 0, 'a plaster3 house unfolded draws from regionalPlaster3');
  assert.equal(folded.regionalPlaster3.length, 0, 'folded, regionalPlaster3 stays empty');
  const before = flat(plain, 'regionalPlaster3', 'position'), moved = flat(folded, 'regionalPlaster2', 'position').slice(-before.length);
  assert.deepEqual(moved, before, 'the plaster3 walls are the last of regionalPlaster2, as built');
  const c0 = flat(plain, 'regionalPlaster3', 'color'), c1 = flat(folded, 'regionalPlaster2', 'color').slice(-c0.length);
  for (let i = 0; i < c0.length; i++) assert.ok(Math.abs(c1[i] - Math.fround(c0[i] * ratio[i % 3])) < 1e-6, 'each colour times the ratio');
  for (const bucket of ['regionalPlaster', 'regionalStone', 'regionalRoof']) {
    assert.deepEqual(flat(folded, bucket, 'color'), flat(plain, bucket, 'color'), `${bucket}: untouched by the fold`);
  }
}
// the kits' own destructible kinds (ArchitectureStyle.destructibles; the map-revival lane, 2026-10-06: the Hessian
// court's wall and Hoftor), added to a kit map's local kinds by props.ts: never a shared kind's name (the local table
// is read first), on a material the props own under a kit (vertex-coloured), every vertex finite and coloured, the
// build deterministic and inside the kind's declared box (a gateway's roof may overhang its posts; a wall module is one
// WALL_SEG with a little overlap), a broken state lower than the intact one, and a court's wall and gate resolving to a
// kind the kit map owns. Only the kits that declare kinds have any.
const KIT_MATS = new Set(['regionalStone', 'regionalRoof', 'regionalPlaster', 'regionalPlaster2', 'regionalPlaster3',
  'structureWood', 'structureMetal', 'structureCanvas']);
const kitKinds = [];
for (const style of STYLES) {
  const own = style.destructibles ?? {};
  for (const [key, meta] of Object.entries(own)) {
    kitKinds.push(`${style.id}/${key}`);
    assert.ok(!(key in DESTRUCTIBLE_TYPES) && !(key in DESTRUCTIBLE_BUILDING_TYPES), `${style.id}/${key}: shadows a shared kind`);
    assert.ok(KIT_MATS.has(meta.mat), `${style.id}/${key}: ${meta.mat} is not a material the props own under a kit`);
    assert.ok(meta.cls === 'break' && meta.contact === 'ob' && meta.collider === true && meta.keep > 0 && meta.keep < 1 && meta.crushMin > 0,
      `${style.id}/${key}: a breakable collider`);
    const g = meta.build(streamFrom(7)), again = meta.build(streamFrom(7));
    const pos = g.getAttribute('position'), col = g.getAttribute('color');
    assert.ok(col && col.count === pos.count, `${style.id}/${key}: vertex colours on every vertex`);
    assert.deepEqual([...pos.array], [...again.getAttribute('position').array], `${style.id}/${key}: deterministic`);
    for (const a of [pos, col, g.getAttribute('normal'), g.getAttribute('uv')]) assert.ok(a && a.array.every(Number.isFinite), `${style.id}/${key}: finite`);
    g.computeBoundingBox();
    const bb = g.boundingBox, tris = (g.index ? g.index.count : pos.count) / 3;
    const overX = meta.wall ? 0.01 : 0.8, overZ = meta.wall ? 0.01 : 0.5;
    assert.ok(Math.max(-bb.min.x, bb.max.x) <= meta.hw + overX && Math.max(-bb.min.z, bb.max.z) <= meta.hl + overZ,
      `${style.id}/${key}: the build leaves its box (${bb.min.x.toFixed(2)}..${bb.max.x.toFixed(2)} x ${bb.min.z.toFixed(2)}..${bb.max.z.toFixed(2)})`);
    assert.ok(bb.max.y <= meta.h + 0.01 && bb.min.y >= -0.01, `${style.id}/${key}: the build leaves its height (${bb.min.y.toFixed(2)}..${bb.max.y.toFixed(2)})`);
    if (meta.wall) assert.ok(bb.max.z - bb.min.z >= WALL_SEG && bb.max.z - bb.min.z <= WALL_SEG + 0.2, `${style.id}/${key}: a wall module is one WALL_SEG`);
    // (2026-10-22, the r2 rebuild: chamfered oak members, the gable trusses and the roof's verges) at most 800
    assert.ok(tris <= 800, `${style.id}/${key}: ${tris} triangles`);
    const broken = meta.broken(streamFrom(9));
    broken.computeBoundingBox();
    assert.ok(broken.getAttribute('position').count > 0 && broken.getAttribute('color')?.count === broken.getAttribute('position').count
      && broken.boundingBox.max.y < bb.max.y * 0.8, `${style.id}/${key}: a lower, coloured broken state`);
    console.log(`${style.id} ${key}: ${meta.mat}, ${tris} triangles, ${(bb.max.x - bb.min.x).toFixed(2)} x ${(bb.max.y - bb.min.y).toFixed(2)} x ${(bb.max.z - bb.min.z).toFixed(2)} m`);
  }
  const court = style.yard?.court;
  if (court) for (const kind of [court.wall, court.gate].filter(Boolean)) {
    assert.ok(kind in own || kind in DESTRUCTIBLE_TYPES, `${style.id}: the court's ${kind} is no kind its maps own`);
  }
}
assert.deepEqual(kitKinds, ['hessian/hessiancourtwall', 'hessian/hoftor'], 'only the Hessian kit brings kinds of its own');
// (2026-10-22, the port onto main; the owner: "bunkers r2 is the bar for every prop kind") the Hessian court's wall and
// Hoftor at the bunker r2 standard (tools/r2-standard.mjs): dressed courses and chamfered members, grounded, a breach
// that stands and covers its plan, under their caps
{
  const { r2Check } = await import('../../../../tools/r2-standard.mjs');
  const { HESSIAN_COURT_FORMS: F } = await import('./hessianCourt.ts');
  for (const [kind, bucket, build, broken, near] of [
    ['hessiancourtwall', 'regionalStone', F.courtWall, F.courtWallBroken, 130],
    ['hoftor', 'structureWood', F.hoftor, F.hoftorBroken, 800],
  ]) {
    const res = r2Check({ kind: `destructible:${kind}`, maps: ['frontier'], bucket, caps: { near },
      resolve: () => ({ form: `hessian ${kind}`, build: () => build(streamFrom(7)), broken: () => broken(streamFrom(9)) }) });
    assert.ok(res.ok, `${kind}: the r2 standard:\n  ${res.problems.join('\n  ')}`);
  }
}
console.log('regional architecture: kits sound, placements preserved');
