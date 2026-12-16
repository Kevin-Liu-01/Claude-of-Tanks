// stowageKitDrawn.selftest.mjs — the national stowage kit as drawn (lane stowage-kits-286; Kevin, 2026-12-14, on a rear
// basket of plain green cylinders and flat grey boxes: "should we totally customize and improve and make national
// versions for all of these rear basket primitives?").
//
// Built with its decor, every kit vehicle (stowagePacker.ts STOWAGE_KIT_IDS):
// 1. seats every row of its basket's load (decorations.ts stowageKitRows): nothing turned away;
// 2. draws that load inside its basket: every kit vertex over the basket's footprint (grown 25 cm) lies inside the
//    basket's envelope grown 2 cm, from its floor up to its load line (the rails plus RACK_LOAD_HEAD), and the basket
//    is full (its load's vertices inside it). A kit vertex is one in a stowkit piece's seated box (the decor summary's
//    pieces[].box, 5 mm): Main 12-15, rule 2 keeps the kit inside its basket and judges the kit alone (the M3A2's spare-
//    optics case, 21 cm off its rack, is the fleet cargo's);
// 3. carries none of its builder's old load in the basket: no cloth bucket vertex inside the envelope shrunk 3 cm.
// 4. (Main 12-14, registered before the Russia batch was measured) is not worse than the builder load it replaces
//    (REPLACED): at least as many items, and its first rack's rule-5 cover (stowagePacker.selftest) at least that load's
//    footprint share of the rack's long axis.
// 5. (pass rule 3 on the sheets, perf; Main 12-14, the tris clause an absolute budget from the USA batch on) against the
//    same tank with its builder's old load (its id out of STOWAGE_KIT_IDS): at most +2 near draws (+4 when that tank
//    carried no decor bucket, the cost of bringing kit to an empty tank), at most +3000 near decor triangles (OWNER_ACCEPTED
//    raises either cap for an id, to a measured pin), and the tank's near decor within LIVED_IN_TRIS.
// Control: against the envelope shrunk 10 cm, the same drawn load fails rule 2; a kit piece planted 21 cm outside the
// basket's x1 fails it and a non-kit box planted inside the 25 cm margin passes it; a kit planted one decor triangle over
// each tank's cap (+3001, or its pin + 1) fails rule 5, and one at its cap passes.
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { installCanvasFixture } from './canvasFixture.test-support.mjs';
import { decorManifestFor, LIVED_IN_TRIS } from './decorations.ts';
import './fleetRegistration.ts';
import { createTank } from './tankFactory.ts';
import { getSpec } from './specs.ts';
import { LIVED_IN_RACKS, RACK_LOAD_HEAD } from './stowageRacks.ts';
import { STOWAGE_KIT_IDS, stowageKitStyleFor } from './stowagePacker.ts';
import { floorCover } from './stowageCover.test-support.mjs';
import { betweenBuilds } from '../../tools/build-loop-yield.mjs';

const warn = console.warn;
console.warn = () => {};
const restoreCanvas = installCanvasFixture();
let checks = 0;
const ok = (value, message) => { assert.ok(value, message); checks++; };

/** The vertices of the meshes `pick` keeps, in the rack's frame (the turret's rig or the hull root, unscaled). */
function frameVertices(root, frame, pick) {
  root.updateMatrixWorld(true);
  const owner = frame === 'turret' ? root.getObjectByName('rig_turret') : root;
  const inverse = new THREE.Matrix4().copy(owner.matrixWorld)
    .scale(new THREE.Vector3(1 / owner.scale.x, 1 / owner.scale.y, 1 / owner.scale.z)).invert();
  const out = [], v = new THREE.Vector3(), m = new THREE.Matrix4();
  owner.traverse((o) => {
    if (!o.isMesh || !o.geometry?.attributes?.position || !pick(o)) return;
    m.multiplyMatrices(inverse, o.matrixWorld);
    const pos = o.geometry.attributes.position;
    for (let i = 0; i < pos.count; i++) out.push(v.fromBufferAttribute(pos, i).applyMatrix4(m).toArray());
  });
  return out;
}
const isDecor = (o) => o.userData?.__decor === true;
const inside = ([x, y, z], r, grow) => x >= r.x0 - grow && x <= r.x1 + grow && z >= r.z0 - grow && z <= r.z1 + grow
  && y >= r.floor - grow && y <= r.edge + RACK_LOAD_HEAD + grow;
const overFootprint = ([x, , z], r, grow) => x >= r.x0 - grow && x <= r.x1 + grow && z >= r.z0 - grow && z <= r.z1 + grow;
/** Rule 2: the decor vertices over the footprint that leave the envelope grown 2 cm. */
const strays = (vertices, r) => vertices.filter((p) => overFootprint(p, r, 0.25) && !inside(p, r, 0.02));
/** The seated boxes of a build's kit pieces in a frame (decorations.ts DecorPieceSummary.box). */
const kitBoxesOf = (summary, frame) => summary.pieces.filter((piece) => piece.frame === frame && String(piece.kit).startsWith('stowkit:'))
  .map((piece) => piece.box);
const inBox = ([x, y, z], b, g = 0.005) => x >= b[0] - g && y >= b[1] - g && z >= b[2] - g && x <= b[3] + g && y <= b[4] + g && z <= b[5] + g;
/** Rule 2, judged on the kit's vertices alone (those in one of `boxes`). */
const kitStrays = (vertices, r, boxes) => strays(vertices.filter((p) => boxes.some((b) => inBox(p, b))), r);
/** A planted 0.1 x 0.2 x 0.1 m box at x0..x0+0.1 over the rack's floor at its depth's middle: its corners and its box. */
function plantedBox(r, x0) {
  const b = [x0, r.floor, (r.z0 + r.z1) / 2 - 0.05, x0 + 0.1, r.floor + 0.2, (r.z0 + r.z1) / 2 + 0.05];
  const corners = [];
  for (const x of [b[0], b[3]]) for (const y of [b[1], b[4]]) for (const z of [b[2], b[5]]) corners.push([x, y, z]);
  return { corners, box: b };
}
const shrink = (r, d) => ({ ...r, x0: r.x0 + d, x1: r.x1 - d, z0: r.z0 + d, z1: r.z1 - d, edge: r.edge - d });

/** Rule 4: the builder load each kit replaced (its items, and its footprint's share of its rack's long axis); a vehicle
 *  not listed had none in its basket (its generic decor gives way, decorations.ts decorManifestFor). */
const REPLACED = {
  // four 20 L water cans at the right end (0.34 m) and the 1.62 m sun tarp on the rear rail, over a 2.74 m rack
  t90sm_2013: { items: 5, share: 0.72 },
  // the 1.0 m stowage chest on the bustle roof rack, 1.23 m
  t90a_2004: { items: 1, share: 0.81 },
  // the field shelf's four cans (0.29 m) and two packs (0.39 m): 1.90 m of its 2.50 m
  t72b3m_bulat_m: { items: 6, share: 0.76 },
  // the canvas roll laid round the arc (t80ukCommandFit.ts ROLL, 1.18 m at r 2.23: a 1.17 m chord over the 1.06 m rack)
  t80uk: { items: 1, share: 1.0 },
};

/** The ids whose kit Kevin picked over the load it replaced, though it fails rule 4 (sheet 5, 12-14: "B, new kit" for
 *  both): the rule still reads them, and a pick that now passes it is dropped from here. */
const KEVIN_PICKED = new Set(['t72b3m_bulat_m', 't80uk']);

/** A basket whose measured contents leave room for fewer than three items: the T-90M's case leaves its two side pockets
 *  (a canister each) and a 0.126 m strip no item fits (Main 12-14: "canisters in the pockets meet it"). */
const MIN_ROWS = { t90m: 2 };

/** Rule 5's caps: near draws the kit may add (to a tank whose base drew decor, and to one whose base drew none), and the
 *  near decor triangles it may add. */
const KIT_DRAWS = 2, KIT_DRAWS_EMPTY_BASE = 4, KIT_TRIS = 3000;

/** Owner-accepted exceptions to rule 5, by id: the caps they raise (tris: the measured kit, pinned; more fails). */
const OWNER_ACCEPTED = Object.freeze({
  // Kevin 12-14, "Accept +4": the M1A2 keeps its deck and turret cargo (its base carries no decor, so the empty-base cap
  // Main drew from this ruling gives it the same +4). Kevin 12-15, "Cut 3, allow ~3,100": its 17 rows after the kit's
  // girth, handle and steel-bevel cuts, measured 3098
  m1a2_abrams: { draws: 4, tris: 3098 },
});

/** Near-level draws, and near decor draws and triangles, of a built tank (a mesh under a multi-level LOD counts at the
 *  level it belongs to; one under no LOD at both). */
function nearCost(root) {
  const cost = { draws: 0, decorDraws: 0, decorTris: 0 };
  root.traverse((o) => {
    if (!o.isMesh) return;
    let level = 'both';
    for (let c = o, p = o.parent; p; c = p, p = p.parent) {
      if (p.isLOD && p.levels?.length > 1) { level = p.levels[0].object === c ? 'near' : 'coarse'; break; }
    }
    if (o.userData?.decorLevel === 'coarse' || /_coarse$/.test(o.name)) level = 'coarse';
    else if (o.userData?.decorLevel === 'near') level = 'near';
    if (level === 'coarse') return;
    cost.draws++;
    if (o.userData?.__decor !== true) return;
    const g = o.geometry;
    cost.decorDraws++;
    cost.decorTris += (g.index ? g.index.count : g.attributes.position.count) / 3;
  });
  return cost;
}

/** Rule 5's decor-triangle cap for an id (KIT_TRIS, or its owner-accepted measure). */
const trisCapFor = (accepted) => Math.max(KIT_TRIS, accepted?.tris ?? 0);

/** Rule 5: what a kit costs over its base, as the list of caps it breaks (empty: it passes). */
function perfFailures(base, tip, accepted) {
  const drawCap = Math.max(base.decorDraws === 0 ? KIT_DRAWS_EMPTY_BASE : KIT_DRAWS, accepted?.draws ?? 0);
  const trisCap = trisCapFor(accepted);
  const out = [];
  if (tip.draws - base.draws > drawCap) out.push(`near draws +${tip.draws - base.draws} > +${drawCap}`);
  if (tip.decorTris - base.decorTris > trisCap) out.push(`decor tris +${tip.decorTris - base.decorTris} > +${trisCap}`);
  if (tip.decorTris > LIVED_IN_TRIS) out.push(`decor tris ${tip.decorTris} > ${LIVED_IN_TRIS}`);
  return out;
}

/** The tank with its builder's old load (its id taken out of the kit set for one build, the set's order kept): its rule-5
 *  cost. */
async function baseBuild(id) {
  const order = [...STOWAGE_KIT_IDS];
  STOWAGE_KIT_IDS.delete(id);
  try {
    await betweenBuilds();
    const tank = createTank(id, null, { camoSeed: 4242, quality: 'high', decor: true, staticPreview: true });
    try { return { cost: nearCost(tank.root) }; } finally { tank.dispose(); }
  } finally {
    STOWAGE_KIT_IDS.clear();
    for (const k of order) STOWAGE_KIT_IDS.add(k);
  }
}

const rows = [];
try {
  ok(STOWAGE_KIT_IDS.size > 0, 'the pilot names its vehicles');
  // the control's caps, read off two planted bases: one that drew decor and one that drew none
  const drew = { draws: 50, decorDraws: 6, decorTris: 4000 }, bare = { draws: 50, decorDraws: 0, decorTris: 0 };
  ok(perfFailures(drew, { draws: 53, decorDraws: 9, decorTris: 4000 }).length === 1, 'control: +3 draws over a base with decor fail rule 5');
  ok(!perfFailures(bare, { draws: 54, decorDraws: 4, decorTris: 900 }).length, 'control: +4 draws over a base with none pass rule 5');
  ok(perfFailures(bare, { draws: 55, decorDraws: 5, decorTris: 900 }).length === 1, 'control: +5 draws over a base with none fail rule 5');
  ok(perfFailures(drew, { ...drew, decorTris: 14000 }).length === 1, 'control: +10000 decor tris fail rule 5');
  ok(perfFailures({ ...drew, decorTris: 13500 }, { ...drew, decorTris: 16001 }).length === 1, 'control: 16001 decor tris fail rule 5');
  for (const id of [...STOWAGE_KIT_IDS]) {
    await betweenBuilds(); // the last build is free to go (tools/build-loop-yield.mjs)
    const racks = LIVED_IN_RACKS[id] ?? [];
    ok(racks.length > 0, `${id}: its basket's envelope is in LIVED_IN_RACKS`);
    const kitRows = decorManifestFor(getSpec(id), () => 0.5).filter((row) => row.kit === 'stowkit');
    ok(kitRows.length >= (MIN_ROWS[id] ?? 3), `${id}: its basket is packed (${kitRows.length} kit rows)`);
    // rule 4, read off the rows drawn on the first rack (a row standing on the floor is its floor layer)
    const was = REPLACED[id] ?? { items: 0, share: 0 };
    const first = racks[0];
    const onFirst = kitRows.filter((row) => row.slot[1].turret === (first.frame === 'turret')
      && overFootprint([row.slot[1].at[0][0], 0, row.slot[1].at[0][1]], first, 0));
    const cover = floorCover(onFirst.map((row) => ({ item: row.v.v, x: row.slot[1].at[0][0], z: row.slot[1].at[0][1], yaw: row.slot[1].yaw,
      len: row.v.len, wide: row.v.wide, layer: row.slot[1].stack ? 1 : 0 })), first, stowageKitStyleFor(getSpec(id).nation)) ?? 1;
    const rule4 = kitRows.length >= was.items && cover >= was.share - 1e-9;
    if (KEVIN_PICKED.has(id)) ok(!rule4, `${id}: Kevin's pick still fails rule 4 (${kitRows.length}/${was.items} items, ${(cover * 100).toFixed(0)}/${(was.share * 100).toFixed(0)} %): drop it from KEVIN_PICKED`);
    else {
      ok(kitRows.length >= was.items, `${id}: no fewer items than the load it replaced (${kitRows.length} >= ${was.items})`);
      ok(cover >= was.share - 1e-9, `${id}: covers its rack no less than the load it replaced (${(cover * 100).toFixed(0)} % >= ${(was.share * 100).toFixed(0)} %)`);
    }
    const tank = createTank(id, null, { camoSeed: 4242, quality: 'high', decor: true, staticPreview: true });
    try {
      const summary = tank.root.userData.__decorSummary;
      rows.push(`${id}: decor ${summary.tris} tris ${summary.drawCalls} draws`);
      // rule 5, the kit's cost over the tank with its old load
      const { cost: base } = await baseBuild(id), tip = nearCost(tank.root);
      const broke = perfFailures(base, tip, OWNER_ACCEPTED[id]);
      ok(!broke.length, `${id}: the kit holds the perf budget (${broke.join('; ')})`);
      const cap = trisCapFor(OWNER_ACCEPTED[id]);
      ok(perfFailures(base, { ...tip, decorTris: base.decorTris + cap + 1 }, OWNER_ACCEPTED[id]).length > 0
        && !perfFailures(base, { ...tip, draws: base.draws, decorTris: base.decorTris + cap }, OWNER_ACCEPTED[id]).length,
      `${id}: control: a kit planted at +${cap + 1} decor tris fails rule 5, one at +${cap} passes`);
      rows.push(`${id} perf: near draws ${base.draws} -> ${tip.draws}, decor tris ${base.decorTris} -> ${tip.decorTris} (${tip.decorTris >= base.decorTris ? '+' : ''}${tip.decorTris - base.decorTris})`);
      const seated = summary.pieces.filter((piece) => String(piece.kit).startsWith('stowkit:')).length;
      const turned = summary.skipped.filter(([kit]) => String(kit).startsWith('stowkit'));
      ok(seated === kitRows.length && !turned.length, `${id}: every kit row seated (${seated}/${kitRows.length}; turned away ${JSON.stringify(turned)})`);
      for (const r of racks) {
        const decor = frameVertices(tank.root, r.frame, isDecor), kitBoxes = kitBoxesOf(summary, r.frame);
        // (a vertex inside the vehicle's other basket in this frame is that basket's load: the BMPT-72's wrap-round three)
        const out = kitStrays(decor, r, kitBoxes).filter((p) => !racks.some((q) => q !== r && q.frame === r.frame && inside(p, q, 0.02)));
        ok(!out.length, `${id}: the kit load is drawn inside its basket (${out.length} vertices out, first ${JSON.stringify(out[0])})`);
        const held = decor.filter((p) => inside(p, r, 0)).length;
        const own = kitRows.filter((row) => row.slot[1].turret === (r.frame === 'turret') && overFootprint([row.slot[1].at[0][0], 0, row.slot[1].at[0][1]], r, 0)).length;
        ok(own > 0 && held >= 200 * own / 2, `${id}: the ${r.place ?? 'basket'}'s load is drawn (${own} rows, ${held} vertices inside)`);
        const cloth = frameVertices(tank.root, r.frame, (o) => !isDecor(o) && /cloth/i.test(o.name))
          .filter((p) => inside(p, shrink({ ...r, floor: r.floor + 0.03 }, 0.03), 0));
        ok(!cloth.length, `${id}: none of the builder's old load in the basket (${cloth.length} cloth vertices)`);
        // controls: a basket 10 cm smaller does not hold the same drawn load; a kit piece 21 cm outside its x1 fails, a
        // non-kit box inside the 25 cm margin passes
        ok(kitStrays(decor, shrink(r, 0.1), kitBoxes).length > 0, `${id}: control: the load leaves a basket 10 cm smaller`);
        const kitOut = plantedBox(r, r.x1 + 0.21), cargoIn = plantedBox(r, r.x1 + 0.05);
        ok(kitStrays([...decor, ...kitOut.corners], r, [...kitBoxes, kitOut.box]).length > out.length,
          `${id}: control: a kit piece planted 21 cm outside the basket's x1 fails rule 2`);
        ok(kitStrays([...decor, ...cargoIn.corners], r, kitBoxes).length === kitStrays(decor, r, kitBoxes).length,
          `${id}: control: a non-kit box planted inside the 25 cm margin passes rule 2`);
        rows.push(`${id} ${r.frame} ${r.place ?? 'basket'} x ${r.x0}..${r.x1}: ${own} items, ${held} vertices inside`);
      }
    } finally {
      tank.dispose();
    }
  }
} finally {
  restoreCanvas?.();
  console.warn = warn;
}
console.log(`stowageKitDrawn.selftest: ${checks} checks\n  ${rows.join('\n  ')}`);
