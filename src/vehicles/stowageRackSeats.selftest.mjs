// stowageRackSeats.selftest.mjs — no mission seat over a stowage rack (round 270, lane abrams-bradley). Main, 2026-11-06:
// "move the drone-dock seat off the bustle rack and keep the duffel. The rack and its load are the real vehicle's
// stowage; the dock is a mission add-on, so it finds clear deck. Add a decor control that fails if a mission seat
// overlaps a stowage rack." (Release 269's gate: the M2A2's regenerated dock seat stood over its bustle rack, and the
// rack's long duffel was turned away as "drone-dock" at every station.)
//
// 1. The racks the lived-in decor loads (src/vehicles/stowageRacks.ts LIVED_IN_RACKS) are the ones its rows stand on: every
//    turret rack row of an id seats its first station inside one of the id's racks, and an id whose rows load a turret
//    rack has one.
// 2. Fleet-wide, from the records alone: no seat record (src/sim/missionAttachmentSeats.generated.ts, and its boot-side
//    projection missionDockSeats.generated.ts) puts its keep-out boxes (cradle, parked airframe, launch column, 3 cm
//    clear) into the volume of a rack the lived-in decor loads (footprint, floor to rails plus RACK_LOAD_HEAD).
// 3. Built, on every id that has both a seat and a lived-in rack, and on the Sho't Kal: the racks the builders publish
//    (KIT.fittings.stowageRack) as well. Building the whole fleet takes minutes, so it is not a receipt: the round-270
//    sweep built all 279 seated ids (34 publish a rack) and found three docks over a rack besides the M2A2's (the M1A1's
//    and the HC's over their bustle racks, the Sho't Kal's on a receiver over its basket), all moved on Main's ruling
//    (2026-11-06: "Move all three older seats; no exception list"); tools/gen-mission-attachment-seats.mjs reads the
//    same racks whenever it seats a dock.
// 4. Negative control: the seat release 269's regeneration chose for the M2A2 is caught over its bustle rack.
// 5. Kevin 12-14 (lane stowage-kits-286): "it should carry cargo under drone dock". A seat may stand over a rack when the
//    rack's kit packs under that seat's keep-out (the rack's ceiling, stowageRacks.ts zubrDockCeiling): a dock on the
//    Zubr's landing passes over its rack, every kit item there stays out of the dock's certified volume, and the built
//    turret's landing is the one the ceiling is cut from. Controls: the dock lowered 5 cm into the load, the rack without
//    its ceiling, and a kit item lifted 10 cm into the volume each FAIL.
// 6. Kevin 12-14: every built rack's cage wall faces out from its frame's axis (see section 6 below).
// 7. Main 12-14: the nation -> stowage kit map names every roster nation and no other (see section 7 below).
// 8. Main 12-15 (286): a published rack lies on its drawn posts. M1A1_BUSTLE_RACK published its inner faces at x +-1.355,
//    derived from the rail rule, over a basket whose end posts stand at +-1.05 (see section 8 below).
import assert from 'node:assert/strict';
import { installCanvasFixture } from './canvasFixture.test-support.mjs';
import './fleetRegistration.ts';
import { createTank } from './tankFactory.ts';
import { getSpec, TANK_SPECS } from './specs.ts';
import { decorManifestFor, dockKeepOut } from './decorations.ts';
import * as THREE from 'three';
import { LIVED_IN_RACKS, M1A1_BUSTLE_RACK, T90M_DOCK_SEAT, ZUBR_DOCK_LANDING, missionDockKeepOutBoxes, publishedStowageRacks, seatRackOverlaps,
  zubrDockLandingSeat } from './stowageRacks.ts';
import { STOWAGE_KIT_IDS, STOWAGE_KIT_NATION_STYLES, packStowage, placementHalfExtents, placementTop, stowageKitStyleFor } from './stowagePacker.ts';
import { drawnRackReach, fittingRacks, frameVertices, rackFrame, rackWallSide, ringWallReading, roofUReading, shelfReading } from './rackWall.test-support.mjs';
import { DRONE_DOCK_CRADLE } from '../sim/missionAttachment.ts';
import { MISSION_ATTACHMENT_SEATS } from '../sim/missionAttachmentSeats.generated.ts';
import { MISSION_DOCK_SEATS } from '../sim/missionDockSeats.generated.ts';
import { betweenBuilds } from '../../tools/build-loop-yield.mjs';


// 7. Main 12-14: the nation -> kit map covers every roster nation (no vehicle borrows a kit by fallback)
{
  const roster = new Set(Object.values(TANK_SPECS).map((spec) => spec.nation));
  const unmapped = [...roster].filter((nation) => !STOWAGE_KIT_NATION_STYLES[nation]);
  assert.deepEqual(unmapped, [], `roster nations with no stowage kit style: ${unmapped.join(', ')}`);
  for (const nation of roster) stowageKitStyleFor(nation);
  const stale = Object.keys(STOWAGE_KIT_NATION_STYLES).filter((nation) => !roster.has(nation));
  assert.deepEqual(stale, [], `stowage kit styles for nations not on the roster: ${stale.join(', ')}`);
  console.log(`stowageRackSeats: ${roster.size} roster nations each load a mapped kit`);
}

const warn = console.warn;
console.warn = () => {};
const restoreCanvas = installCanvasFixture();
let checks = 0;
const ok = (value, message) => { assert.ok(value, message); checks++; };
const near = (a, b) => Math.abs(a - b) < 1e-9;

// The ids whose dock the round-270 sweep found over a rack only a built tank publishes (the Sho't Kal's basket).
const PUBLISHED_RACK_IDS = Object.freeze(['shot_kal']);
const describe = (overlaps) => overlaps.map(({ rack, overlap: o }) =>
  `rack x ${rack.x0.toFixed(2)}..${rack.x1.toFixed(2)} z ${rack.z0.toFixed(2)}..${rack.z1.toFixed(2)}: ` +
  `x ${o.min.x.toFixed(3)}..${o.max.x.toFixed(3)} y ${o.min.y.toFixed(3)}..${o.max.y.toFixed(3)} z ${o.min.z.toFixed(3)}..${o.max.z.toFixed(3)}`).join('; ');

// 1. the lived-in racks are the ones the rows stand on
let rackRows = 0;
for (const id of Object.keys(MISSION_ATTACHMENT_SEATS).concat(Object.keys(LIVED_IN_RACKS))) {
  const spec = getSpec(id);
  if (!spec) continue;
  const rows = decorManifestFor(spec, () => 0.5).filter((row) => row.livedIn && row.slot[0] === 'stowAt' && row.slot[1].turret);
  if (!rows.length) continue;
  const racks = LIVED_IN_RACKS[id] ?? [];
  ok(racks.length > 0, `${id}: its lived-in rows load a turret rack, so the rack is in LIVED_IN_RACKS`);
  for (const row of rows) {
    const [x, z] = row.slot[1].at[0];
    ok(racks.some((r) => x >= r.x0 && x <= r.x1 && z >= r.z0 && z <= r.z1), `${id}: its ${row.v.v} stands on its rack (${x}, ${z})`);
    rackRows++;
  }
}
for (const id of Object.keys(LIVED_IN_RACKS)) {
  // (each frame its racks are in: the Bulat-M's is its hull's stern shelf, 286)
  const rows = decorManifestFor(getSpec(id), () => 0.5).filter((row) => row.livedIn);
  for (const frame of new Set(LIVED_IN_RACKS[id].map((r) => r.frame))) {
    ok(rows.some((row) => !!row.slot[1].turret === (frame === 'turret')), `${id}: its ${frame} rack carries lived-in rows`);
  }
}

// 2. fleet-wide, the records against the lived-in racks (the T-90M's kit packs under the dock seat its rack's ceiling is
// cut from, 286: that seat is the generated one)
for (const k of ['frame', 'x', 'y', 'z', 'width', 'depth', 'footX', 'footZ']) {
  const want = MISSION_DOCK_SEATS.t90m?.[k], have = T90M_DOCK_SEAT[k];
  ok(typeof want === 'string' ? want === have : Math.abs(want - have) < 5e-4, `t90m: T90M_DOCK_SEAT.${k} ${have} is the generated seat's ${want}`);
}
ok(JSON.stringify(T90M_DOCK_SEAT.supportY) === JSON.stringify(MISSION_DOCK_SEATS.t90m?.supportY), 't90m: T90M_DOCK_SEAT stands on the generated seat\'s feet');
const flagged = [];
for (const [table, seats] of [['missionAttachmentSeats', MISSION_ATTACHMENT_SEATS], ['missionDockSeats', MISSION_DOCK_SEATS]]) {
  for (const [id, seat] of Object.entries(seats)) {
    const overlaps = seatRackOverlaps(seat, LIVED_IN_RACKS[id] ?? []);
    if (!overlaps.length) { checks++; continue; }
    flagged.push(`${table} ${id}: ${describe(overlaps)}`);
  }
}
assert.deepEqual(flagged, [], `mission seats over a stowage rack the lived-in decor loads:\n  ${flagged.join('\n  ')}`);

// 3. built: the published racks as well, on every id with a seat and a lived-in rack, and the Sho't Kal
const built = [];
try {
  for (const id of new Set([...Object.keys(LIVED_IN_RACKS), ...PUBLISHED_RACK_IDS])) {
    await betweenBuilds(); // the last build is free to go (tools/build-loop-yield.mjs)
    const seat = MISSION_ATTACHMENT_SEATS[id];
    if (!seat) continue;
    // (the decor's keep-out is the same boxes)
    const keepOut = dockKeepOut(id, seat.frame), boxes = missionDockKeepOutBoxes(seat);
    ok(keepOut.length === boxes.length && keepOut.every((box, i) => box.equals(boxes[i])), `${id}: the decor keeps off the boxes the seat is judged by`);
    const tank = createTank(id, null, { proceduralOnly: true, geometryReceipt: true, quality: 'high', camoSeed: 4000 });
    try {
      const published = publishedStowageRacks(tank.root), lived = LIVED_IN_RACKS[id] ?? [];
      const overlaps = seatRackOverlaps(seat, [...lived, ...published]);
      ok(!overlaps.length, `${id}: its ${seat.frame} seat keeps off ${published.length} published and ${lived.length} lived-in racks${overlaps.length ? ': ' + describe(overlaps) : ''}`);
      if (id === 't72b3_zubr') {
        let landing = null;
        tank.root.traverse((o) => { if (o.userData.polishDockLanding) landing = o.userData.polishDockLanding; });
        ok(landing && landing.every((v, i) => near(v, ZUBR_DOCK_LANDING[i])), `t72b3_zubr: the built landing ${landing} is ZUBR_DOCK_LANDING`);
      }
      built.push(`${id} (${published.length} published)`);
    } finally {
      tank.dispose();
    }
  }
} finally {
  restoreCanvas?.();
  console.warn = warn;
}

// 4. negative control: release 269's regenerated M2A2 seat stood over the bustle rack (the duffel turned away)
{
  const regen269 = { frame: 'turret', x: -0.025339999999999918, y: 0.7050000262260437, z: -0.6605334928229665, width: 0.34,
    depth: 0.32, footX: 0.108, footZ: 0.09, supportY: [0.6600000262260437, 0.6600000262260437, 0.6600000262260437, 0.6600000262260437] };
  const overlaps = seatRackOverlaps(regen269, LIVED_IN_RACKS.m2a2_bradley);
  // (its rack is the fitting's envelope since 286's USA batch, its turret-side face at z1)
  const z1 = LIVED_IN_RACKS.m2a2_bradley[0].z1;
  ok(overlaps.length === 1 && overlaps[0].overlap.min.z < z1 && near(overlaps[0].overlap.max.z, z1),
    `negative control: the 269 regeneration's M2A2 seat is over its bustle rack (${describe(overlaps)})`);
}

// 5. the Zubr's dock over its rack, its kit under the dock (Kevin 12-14)
let underDock = 0;
{
  const seat = zubrDockLandingSeat(), rack = LIVED_IN_RACKS.t72b3_zubr[0];
  ok(['width', 'depth', 'footX', 'footZ'].every((k) => seat[k] === DRONE_DOCK_CRADLE[k]), 'the landing seat carries the fleet cradle');
  ok(rack.ceiling?.length > 0, 't72b3_zubr: its rack has the dock ceiling');
  const over = seatRackOverlaps(seat, [rack]);
  ok(!over.length, `t72b3_zubr: a dock on its landing stands over the rack its kit packs under${over.length ? ': ' + describe(over) : ''}`);
  ok(seatRackOverlaps({ ...seat, y: seat.y - 0.05 }, [rack]).length === 1, 'control: the dock lowered 5 cm into the load is caught');
  ok(seatRackOverlaps(seat, [{ ...rack, ceiling: undefined }]).length === 1, 'control: without its ceiling the rack is under the dock (the 270 rule)');
  const boxes = missionDockKeepOutBoxes(seat);
  const rows = decorManifestFor(getSpec('t72b3_zubr'), () => 0.5).filter((row) => row.kit === 'stowkit');
  const items = rows.map((row) => {
    const { at, packedY, yaw } = row.slot[1], [x, z] = at[0];
    const [hx, hz] = placementHalfExtents({ item: row.v.v, len: row.v.len, wide: row.v.wide, yaw });
    return { item: row.v.v, box: new THREE.Box3(new THREE.Vector3(x - hx, packedY, z - hz),
      new THREE.Vector3(x + hx, placementTop({ item: row.v.v, y: packedY, tall: row.v.tall }), z + hz)) };
  });
  const enters = (box) => boxes.some((b) => {
    const meet = b.clone().intersect(box);
    return !meet.isEmpty() && Math.min(meet.max.x - meet.min.x, meet.max.y - meet.min.y, meet.max.z - meet.min.z) > 0.001;
  });
  const placedBox = (p) => {
    const [hx, hz] = placementHalfExtents(p);
    return new THREE.Box3(new THREE.Vector3(p.x - hx, p.y, p.z - hz), new THREE.Vector3(p.x + hx, placementTop(p), p.z + hz));
  };
  const underBoxes = (box) => boxes.filter((b) => b.min.x < box.max.x && b.max.x > box.min.x && b.min.z < box.max.z && b.max.z > box.min.z);
  ok(items.length >= 3, `t72b3_zubr: its rack carries a kit (${items.length} items)`);
  for (const { item, box } of items) ok(!enters(box), `t72b3_zubr: its ${item} stays out of the dock's volume`);
  const under = items.filter(({ box }) => underBoxes(box).length);
  underDock = under.length;
  ok(under.length > 0, 't72b3_zubr: cargo stands under the dock');
  // over eight seeds: with the ceiling no packed item enters the dock's volume; without it the check catches one
  const style = stowageKitStyleFor(getSpec('t72b3_zubr').nation || '');
  let freeEntries = 0;
  for (let seed = 1; seed <= 8; seed++) {
    for (const p of packStowage(rack, style, seed)) ok(!enters(placedBox(p)), `t72b3_zubr seed ${seed}: its ${p.item} stays under the dock`);
    freeEntries += packStowage({ ...rack, ceiling: undefined }, style, seed).filter((p) => enters(placedBox(p))).length;
  }
  ok(freeEntries > 0, `control: packed without its ceiling, the rack puts ${freeEntries} items into the dock's volume over 8 seeds`);
  // and an item under the dock raised 1 cm into the lowest box over it is caught
  ok(under.every(({ box }) => {
    const lowest = Math.min(...underBoxes(box).map((b) => b.min.y));
    return enters(box.clone().translate(new THREE.Vector3(0, lowest - box.max.y + 0.01, 0)));
  }), 'control: a kit item under the dock raised 1 cm into its volume is caught');
}

// 6. Kevin 12-14 on the TTD's basket: "the actual basket is facing the wrong way, like the caged part is facing the tank
//    so all the stuff in there could theoretically esily fall out". Built, every rack's cage wall (its drawn upper cage,
//    rackWall.test-support.mjs) is the face farther from its frame's vertical axis: the kit vehicles' baskets
//    (LIVED_IN_RACKS, drawn by their own builders) and every KIT.fittings.stowageRack on ids hung at a turret's rear, a
//    turret's flanks and a hull's rear (the fitting's builders hung 27 racks fence-in; tankFactoryCore turns them,
//    fittingSnap.ts faceStowageRacksOutward). Controls: each fitting rack turned back half round, and the Zubr's basket
//    read mirrored across its depth, FAIL.
// A roof-U rack (StowageRack.kind, Main 12-14) stands on its turret's roof and hangs from no plate, so it has no mount
// face: the T-14's U of rails (t14X.ts addRoofEquipment), along its rear and sides and open forward. Its side rails run
// along the depth axis, so their end rings fill the open face's band and a vertex count reads its wall forward (9:36).
// Read instead by down-rays (rackWall.test-support.mjs roofUReading): its floor is the turret shell's roof, a rail runs
// along its outer face and none along its inner one. Control: the Zubr's hung basket read as a roof-U fails.
// A ring rack (286) is walled on both depth faces, an arc round its turret's rear (the T-80UK's, posts and straps along
// its inner arc as well as its outer): no face is open, so nothing faces the turret to fall out of. Its envelope is the
// rectangle inside the arc, whose front band takes the inner arc whole and its rear band the outer arc's corners (36:66
// toward the turret); read instead by radius (rackWall.test-support.mjs ringWallReading), its thinner face holding at
// least half its thicker's. Control: the Zubr's hung basket, open to the turret, read as a ring fails.
// A shelf rack (286) is a plate hung off the hull's stern on hanger rods, railed along its outer edge by one long beam (the
// Bulat-M's, rearFieldStowage.ts): the beam's vertices stand only at its ends, beyond the rack's width, so a count reads
// its outer face bare (0:42); read instead by the roof-U's down-rays (rackWall.test-support.mjs shelfReading). Control:
// the same shelf read turned round fails.
const WALL_FITTING_IDS = Object.freeze(['centurion5_2', 'centurion5_1_aus', 'strv103b', 'vt4a1', 'shot_kal']);
const walls = [];
{
  const restore = installCanvasFixture();
  const frameMesh = (o) => o.userData?.__decor !== true && !/^(turret|hull)$|cloth|shadow|net|leaves|ghillie/i.test(o.name || '');
  const read = (id, kind, points, rack) => {
    const w = rackWallSide(points, rack);
    walls.push(`${id} ${kind} ${w.axis} wall ${w.counts[w.wall] ?? 0}:${w.counts[1 - w.wall] ?? 0}`);
    return w;
  };
  try {
    for (const id of [...STOWAGE_KIT_IDS, ...WALL_FITTING_IDS]) {
      await betweenBuilds();
      const tank = createTank(id, null, { proceduralOnly: true, quality: 'high', camoSeed: 4000 });
      try {
        let fittings = 0;
        for (const [i, r] of (LIVED_IN_RACKS[id] ?? []).entries()) {
          if (!STOWAGE_KIT_IDS.has(id) || (r.place ?? 'basket') !== 'basket') continue;
          const { owner, inverse } = rackFrame(tank.root, r.frame);
          if (r.kind === 'roof-U') {
            const u = roofUReading(owner, inverse, r, (o) => o.userData?.__decor !== true, (o) => o.name === r.frame);
            walls.push(`${id} basket#${i} roof-U on roof ${(u.onRoof * 100).toFixed(0)}% rail out ${(u.outerRail * 100).toFixed(0)}% in ${(u.innerRail * 100).toFixed(0)}%`);
            ok(u.ok, `${id}: its roof-U stands on the turret roof, railed along its outer face and open along its inner (${JSON.stringify(u)})`);
            continue;
          }
          if (r.kind === 'shelf') {
            const pick = (o) => o.userData?.__decor !== true;
            const h = shelfReading(owner, inverse, r, pick);
            walls.push(`${id} basket#${i} shelf rail out ${(h.outerRail * 100).toFixed(0)}% in ${(h.innerRail * 100).toFixed(0)}%`);
            ok(h.ok, `${id}: its stern shelf is railed along its outer edge and open only to its hanger rods (${JSON.stringify(h)})`);
            ok(!shelfReading(owner, inverse, r, pick, true).ok, `control: ${id}'s shelf read turned round, its rail toward the hull, fails`);
            continue;
          }
          if (r.kind === 'ring') {
            const g = ringWallReading(frameVertices(owner, inverse, frameMesh), r);
            walls.push(`${id} basket#${i} ring inner ${g.counts[0]} outer ${g.counts[1]}`);
            ok(g.ok, `${id}: its ring basket is walled on both faces (${JSON.stringify(g)})`);
            continue;
          }
          // the basket's contents (its keep-outs: a held case, a whip foot) are not its wall
          const held = (r.keepOut ?? []).map((k) => [Math.min(k.x0, k.x1) - 0.005, Math.max(k.x0, k.x1) + 0.005, Math.min(k.z0, k.z1) - 0.005, Math.max(k.z0, k.z1) + 0.005]);
          const points = frameVertices(owner, inverse, frameMesh).filter(([x, , z]) => !held.some(([x0, x1, z0, z1]) => x > x0 && x < x1 && z > z0 && z < z1));
          const w = read(id, `basket#${i}`, points, r);
          ok(w.ok, `${id}: its basket's cage wall faces out (${JSON.stringify(w)})`);
          if (id === 't72b3_zubr') {
            // control: the same basket read mirrored across its depth
            const mid = (r.z0 + r.z1) / 2;
            ok(!rackWallSide(points.map(([x, y, z]) => [x, y, 2 * mid - z]), r).ok, 'control: the Zubr basket mirrored, its wall toward the turret, is caught');
            ok(!roofUReading(owner, inverse, r, (o) => o.userData?.__decor !== true, (o) => o.name === r.frame).ok,
              'control: the Zubr\'s hung basket read as a roof-U fails');
            ok(!ringWallReading(points, r).ok, 'control: the Zubr\'s hung basket, open to the turret, read as a ring fails');
          }
        }
        for (const { frame, points, rack } of fittingRacks(tank.root)) {
          const w = read(id, `fitting ${frame}`, points, rack);
          ok(w.ok, `${id}: its ${frame} rack fitting's cage wall faces out (${JSON.stringify(w)})`);
          fittings++;
        }
        if (WALL_FITTING_IDS.includes(id)) {
          ok(fittings > 0, `${id}: carries a rack fitting`);
          // control: each fitting turned back half round (as its builder hung it) reads fence-in
          tank.root.traverse((f) => {
            if (f.userData?.fitting !== 'stowageRack' || !f.userData.rackEnvelope) return;
            f.rotateY(Math.PI);
            if (f.matrixAutoUpdate) f.updateMatrix();
            else f.matrix.multiply(new THREE.Matrix4().makeRotationY(Math.PI));
          });
          ok(fittingRacks(tank.root).every(({ points, rack }) => !rackWallSide(points, rack).ok), `control: ${id}'s racks turned back fence-in are caught`);
        }
      } finally {
        tank.dispose();
      }
    }
    ok(walls.some((w) => / x wall/.test(w)) && walls.some((w) => /fitting hull/.test(w)), 'the wall rule reads a flank rack and a hull rack');
  } finally {
    restore?.();
  }
}

// 8. Main 12-15 (286, "a published rack derived from a rule, never checked against what's drawn"): each M1A1 bustle rack's
//    side faces lie on the basket's drawn end posts, within 3 cm (rackWall.test-support.mjs drawnRackReach: down-rays
//    through the turret's own frame meshes, not its load or shell). Its rear face is read and reported, not held: the AIM
//    hangs a frame 0.74 m wide on its basket's back (x 0..0.74, to z -3.08), which the reading takes for the basket.
//    Control: the side faces as published before, x +-1.355, fail.
const reaches = [];
{
  const restore = installCanvasFixture();
  const frameMesh = (o) => o.userData?.__decor !== true && !/^(turret|hull)$|cloth|shadow|net|leaves|ghillie/i.test(o.name || '');
  const fmt = (faces) => Object.entries(faces).map(([k, v]) => `${k} ${v.face.toFixed(3)}/${v.reach?.toFixed(3)}`).join(' ');
  try {
    const ids = Object.keys(LIVED_IN_RACKS).filter((id) => LIVED_IN_RACKS[id].includes(M1A1_BUSTLE_RACK));
    ok(ids.length === 4, `the M1A1 bustle rack is published on 4 ids (${ids.join(', ')})`);
    for (const id of ids) {
      await betweenBuilds();
      const tank = createTank(id, null, { proceduralOnly: true, quality: 'high', camoSeed: 4000 });
      try {
        const { owner, inverse } = rackFrame(tank.root, M1A1_BUSTLE_RACK.frame);
        const others = LIVED_IN_RACKS[id].filter((r) => r !== M1A1_BUSTLE_RACK && r.frame === M1A1_BUSTLE_RACK.frame);
        const reach = drawnRackReach(owner, inverse, M1A1_BUSTLE_RACK, frameMesh, others);
        reaches.push(`${id} ${fmt(reach.faces)}`);
        ok(reach.faces.x0.ok && reach.faces.x1.ok, `${id}: its bustle rack's side faces lie on the drawn posts (${fmt(reach.faces)})`);
        const old = drawnRackReach(owner, inverse, { ...M1A1_BUSTLE_RACK, x0: -1.355, x1: 1.355 }, frameMesh, others);
        ok(!old.faces.x0.ok && !old.faces.x1.ok, `control: ${id}'s bustle rack as published before (x +-1.355) is off its posts (${fmt(old.faces)})`);
      } finally {
        tank.dispose();
      }
    }
  } finally {
    restore?.();
  }
}

console.log(`stowageRackSeats: bustle racks on their posts (face/reach): ${reaches.join('; ')}`);
console.log(`stowageRackSeats: cage walls out: ${walls.join('; ')}`);
console.log(`stowageRackSeats: ${underDock} Zubr kit items under its dock; `);
console.log(`stowageRackSeats: ${Object.keys(MISSION_ATTACHMENT_SEATS).length} seats keep off the lived-in racks (${rackRows} rack rows on them); ` +
  `built ${built.join(', ')} (${checks} checks)`);
