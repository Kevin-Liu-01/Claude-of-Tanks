// The South African Army line (release 269; Main's ruling 2026-11-02, ~/cot-lanes/sa-aus-trees-269-evidence/PROPOSAL.md):
// the native fixture of the Semel, the Olifant Mk 1, Mk 1A and Mk 1B (the Centurion family's South African marks in
// profiles/centurionFamily.ts) and the TTD (profiles/ttd.ts) at both qualities. Each id is South Africa's, drawn in the
// South Africa tree at Main's tier on its published gun and crew, its muzzle on its station, each mark's own kit as a
// player reads it at range (Main's condition: each Olifant reads as itself), and its as-built envelope inside its photo
// packet (docs/references/photos/olifant-*-20261102.json, 3 %).
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import * as THREE from 'three';
import { createTank } from '../tankFactory.ts';
import { getSpec } from '../specs.ts';
import { ensureInteriorFills } from '../interiorFills.ts';
import { TECH_TREES, nodeForVehicle, rootOf } from '../../techTree/trees.ts';
import { displayTier } from '../../techTree/tiers.ts';
import { TTD_DATUMS } from './ttd.ts';
import { optimum2AddOnBoxes } from './olifantOptimum2Armor.ts';
import { betweenBuilds } from '../../../tools/build-loop-yield.mjs';

const CENT = 'olifant-centurions-20261102.json';
const IDS = {
  semel: { tier: 2, caliber: 84, packet: CENT, receipt: 'olifantMarkReceipt', muzzle: 6.07 },
  olifant_mk1: { tier: 2, caliber: 84, packet: CENT, receipt: 'olifantMarkReceipt', muzzle: 6.07 },
  skokiaan: { tier: 2, caliber: 84, packet: CENT, receipt: 'olifantMarkReceipt', muzzle: 6.07 },
  olifant_mk1a: { tier: 2, caliber: 105, packet: CENT, receipt: 'olifantMarkReceipt', muzzle: 5.84 },
  olifant_mk1a_cast: { tier: 2, caliber: 105, packet: CENT, receipt: 'olifantMarkReceipt', muzzle: 5.84 },
  olifant_mk1b: { tier: 3, caliber: 105, packet: CENT, receipt: 'olifantMarkReceipt', muzzle: 5.84 },
  olifant_mk1b_optimum: { tier: 3, caliber: 105, packet: CENT, receipt: 'olifantMarkReceipt', muzzle: 5.85 },
  ttd: { tier: 3, caliber: 105, packet: 'olifant-ttd-20261102.json', receipt: 'ttdTurretReceipt', muzzle: TTD_DATUMS.muzzleHullZ },
};
await ensureInteriorFills([...Object.keys(IDS), 'olifant_optimum_2']);
const within = (actual, expected, label, fraction = 0.03) =>
  assert.ok(Math.abs(actual - expected) <= expected * fraction, `${label}: ${actual.toFixed(3)} m, expected ${expected} m within ${fraction * 100} %`);

// the TTD on its own construction (Kevin, 2026-11-21: "make the ttd its own tank instead of being based off of the leopard
// 2"): seven dual road wheels a side at the elevation's 0.83 m, its own hull and turret datums
assert.equal(TTD_DATUMS.roadWheelZs.length, 7, 'the TTD: seven road wheels a side');
assert.ok(TTD_DATUMS.roadWheelZs.slice(1).every((z, i) => Math.abs(TTD_DATUMS.roadWheelZs[i] - z - 0.83) < 0.005),
  'the TTD: its road wheels at the elevation\'s 0.83 m pitch');
assert.ok(Math.abs(TTD_DATUMS.hull.noseZ - TTD_DATUMS.hull.sternTopZ - 7.78) < 0.02, 'the TTD: TE\'s 7.78 m hull');
{
  // no Leopard 2 builder, part or envelope under it (the cutover)
  const sources = ['profiles/ttd.ts', 'ttdArmor.ts', 'southAfricaSpecs.ts'].map((f) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8'));
  for (const text of sources) {
    assert.ok(!/from '\.{1,2}\/(?:profiles\/)?leopard2|leopard2A4FamilyArmor|leopard2a3B4Armor/.test(text), 'the TTD imports nothing of the Leopard 2');
  }
}

for (const [id, row] of Object.entries(IDS)) {
  const spec = getSpec(id);
  assert.equal(spec.nation, 'South Africa', `${id}: South Africa's`);
  assert.equal(spec.role, 'mbt', `${id}: a main battle tank`);
  assert.equal(spec.gun.caliberMm, row.caliber, `${id}: the ${row.caliber} mm gun`);
  assert.equal(nodeForVehicle(id)?.tree.id, 'south_africa', `${id}: drawn in the South Africa tree`);
  assert.equal(displayTier(id), row.tier, `${id}: Main's tier`);
  const packetPath = new URL(`../../../docs/references/photos/${row.packet}`, import.meta.url);
  assert.ok(existsSync(packetPath), `${id}: its photo packet`);
  const target = JSON.parse(readFileSync(packetPath, 'utf8')).targets[id];
  assert.equal(target.caliberMm, row.caliber, `${id}: the packet's calibre`);
  assert.equal(target.crew, spec.armor.crew.length, `${id}: the packet's crew is the spec's`);
  for (const quality of ['high', 'low']) {
    await betweenBuilds(); // the last build is free to go (tools/build-loop-yield.mjs)
    const tank = createTank(id, null, { proceduralOnly: true, geometryReceipt: true, quality, camoSeed: 4242 });
    try {
      tank.root.updateMatrixWorld(true);
      const turret = tank.root.getObjectByName('rig_turret');
      assert.ok(turret?.userData[row.receipt], `${id} ${quality}: its turret receipt`);
      const box = new THREE.Box3().setFromObject(tank.root);
      // the gun at rest: the build's front is its muzzle
      within(box.max.z, row.muzzle, `${id} ${quality}: the muzzle station`, 0.01);
      within(box.max.x - box.min.x, target.widthM, `${id} ${quality}: the packet's width`);
      within(box.max.z - box.min.z, target.overallLengthM, `${id} ${quality}: the packet's length`);
      within(box.max.y, target.tallestM, `${id} ${quality}: the packet's tallest`);
    } finally {
      tank.dispose?.();
    }
  }
}

// each mark's own kit (Main's condition: the four Olifants read apart at Garage range)
const receipt = (id, key) => {
  const tank = createTank(id, null, { proceduralOnly: true, geometryReceipt: true, quality: 'low', camoSeed: 4242 });
  try { return { ...tank.root.getObjectByName('rig_turret').userData[key] }; } finally { tank.dispose?.(); }
};
const marks = [];
for (const id of ['semel', 'olifant_mk1', 'olifant_mk1a', 'olifant_mk1b']) {
  await betweenBuilds(); // the last build is free to go (tools/build-loop-yield.mjs)
  marks.push(receipt(id, 'olifantMarkReceipt'));
}
const [semel, mk1, mk1a, mk1b] = marks;
const optimum = receipt('olifant_mk1b_optimum', 'olifantMarkReceipt');
assert.deepEqual([semel.gun, mk1.gun, mk1a.gun, mk1b.gun, optimum.gun], ['20pdrB', '20pdrB', 'l7', 'l7', 'gt8'],
  'the 20-pdr Semel and Mk 1, the 105 mm Mk 1A and Mk 1B, the Optimum\'s GT-8');
assert.deepEqual([optimum.suspension, optimum.skirts, optimum.dischargers, optimum.bustle, optimum.searchlight],
  ['torsion', 'armoured', 8, 'basket', false], 'the Optimum on the Mk 1B\'s hull: its side dischargers, its bustle basket');
assert.deepEqual([semel, mk1, mk1a, mk1b, optimum].map((r) => r.turretPackage), ['cast', 'faceted', 'faceted', 'faceted', 'wedge'],
  'the Semel\'s cast turret, the faceted Mk 1, Mk 1A and Mk 1B, the Optimum\'s wedge');
// (release 285, Kevin 2026-12-14: "make the old mk1 and 1a into other tanks to keep the models") the Skokiaan and the
// Mk 1A (cast turret) keep the cast builds on the faceted marks' hulls, guns and kit
const skokiaan = receipt('skokiaan', 'olifantMarkReceipt'), mk1aCast = receipt('olifant_mk1a_cast', 'olifantMarkReceipt');
for (const [twin, of, name] of [[skokiaan, mk1, 'the Skokiaan'], [mk1aCast, mk1a, 'the Mk 1A (cast turret)']]) {
  assert.equal(twin.turretPackage, 'cast', `${name}: the cast turret`);
  for (const key of ['gun', 'suspension', 'skirts', 'deck', 'dischargers', 'bustle', 'bushBar', 'wheelZs']) {
    assert.deepEqual(twin[key], of[key], `${name}: the ${key} of the mark it was`);
  }
}
assert.deepEqual([semel.skirts, mk1.skirts, mk1a.skirts, mk1b.skirts], ['plates', 'off', 'off', 'armoured'],
  'the Semel on the Mk 5\'s side plates, the Mk 1 and Mk 1A skirtless in the bush, the Mk 1B\'s armoured skirts');
assert.deepEqual([semel.dischargers, mk1.dischargers, mk1a.dischargers, mk1b.dischargers], [12, 8, 8, 8],
  'two by six on the Semel, two by four on the Olifants');
assert.deepEqual([semel.bustle, mk1.bustle, mk1a.bustle, mk1b.bustle], ['bin', 'net-rack', 'box', 'can-rack'], 'each mark\'s bustle');
assert.deepEqual([mk1a.bushBar, mk1b.searchlight, mk1b.sightPost, mk1b.suspension, mk1.suspension],
  [true, true, false, 'torsion', 'horstmann'], 'the Mk 1A\'s bush bar; the Mk 1B\'s searchlight over the gun, no sight post, its torsion bars');
assert.deepEqual([semel, mk1, mk1a, mk1b].map((r) => r.raisedRearBanks), [false, false, false, true],
  'the Mk 1B\'s rear banks raised on brackets at the roof edge (DSCF4691; the Mk 2 keeps its 262 banks)');
assert.equal(receipt('olifant_mk2', 'olifantMarkReceipt').mark, undefined, 'the Mk 2 keeps its own 262 build (its sight post)');

// (release 285, Kevin 2026-12-14: "proper wheel positioning and proper turret shapes which are actually more angular ...
// the optimum has leopard 2a5 like front ... a lot more equipment and tank decorations and camo netting") read from
// what is drawn: the road-wheel tyres' stations, the turret armour's front in the ring's frame, the stowage drawn
const drawn = (id) => {
  const tank = createTank(id, null, { proceduralOnly: true, geometryReceipt: true, quality: 'high', camoSeed: 4242 });
  try {
    tank.root.updateMatrixWorld(true);
    const tires = tank.root.getObjectByName('gearRoadWheelTires');
    const m = new THREE.Matrix4(), p = new THREE.Vector3(), zs = [];
    for (let i = 0; i < tires.count; i++) {
      tires.getMatrixAt(i, m); m.premultiply(tires.matrixWorld); p.setFromMatrixPosition(m);
      if (p.x > 0) zs.push(p.z);
    }
    zs.sort((a, b) => b - a);
    const turret = tank.root.getObjectByName('rig_turret');
    const inv = new THREE.Matrix4().copy(turret.matrixWorld).invert(), v = new THREE.Vector3(), points = [];
    turret.traverse((o) => {
      if (!o.isMesh || o.name !== 'turret') return;
      const pos = o.geometry.attributes.position, mw = new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld);
      for (let i = 0; i < pos.count; i++) points.push(v.fromBufferAttribute(pos, i).applyMatrix4(mw).toArray());
    });
    const reach = Math.max(...points.map((q) => q[2]));
    // the nose's own top: the last 0.10 m (the slot's infill keeps stations under the chamfer line further back)
    const noseTop = Math.max(...points.filter((q) => q[2] > reach - 0.10).map((q) => q[1]));
    let stowage = 0;
    tank.root.traverse((o) => {
      if (!o.isMesh || !(o.name.includes('Equipment') || o.name.includes('Cloth') || o.name.startsWith('fitting_'))) return;
      const g = o.geometry;
      stowage += ((g.index ? g.index.count : g.attributes.position.count) / 3) * (o.isInstancedMesh ? o.count : 1);
    });
    return { zs, pitches: zs.slice(1).map((z, i) => zs[i] - z), reach, noseTop, stowage };
  } finally {
    tank.dispose?.();
  }
};
const look = {};
for (const id of ['olifant_mk1', 'olifant_mk1a', 'skokiaan', 'olifant_mk1a_cast', 'olifant_mk1b', 'olifant_mk2', 'olifant_mk1b_optimum']) {
  await betweenBuilds(); // the last build is free to go (tools/build-loop-yield.mjs)
  look[id] = drawn(id);
}
for (const id of ['olifant_mk1', 'olifant_mk1a', 'skokiaan', 'olifant_mk1a_cast']) {
  // Horstmann bogies: each pair 0.81 m apart, 0.99 m between bogies (the base drew 0.84 and 0.92: three evenly spaced pairs)
  const pt = look[id].pitches;
  assert.ok(pt.every((d, i) => Math.abs(d - (i % 2 ? 0.99 : 0.81)) < 0.01), `${id}: the Horstmann pairs 0.81 m, bogies 0.99 m (${pt.map((d) => d.toFixed(2))})`);
}
for (const id of ['olifant_mk1b', 'olifant_mk2', 'olifant_mk1b_optimum']) {
  const { zs, pitches } = look[id];
  assert.ok(pitches.every((d) => Math.abs(d - 0.90) < 0.005), `${id}: six torsion-bar stations 0.90 m apart`);
  assert.ok(Math.abs(zs[0] - 2.21) < 0.01 && Math.abs(zs[5] + 2.29) < 0.01,
    `${id}: the stations from 2.21 to -2.29 m, under the skirts' joints (the base drew 2.30 to -2.20)`);
}
assert.deepEqual(optimum.wheelZs, [2.21, 1.31, 0.41, -0.49, -1.39, -2.29], 'the Optimum\'s receipt names the drawn stations');
// the turret fronts: the Mk 1B's faceted front chamfered down from the roof, the Mk 2's chamfer, the Optimum's wedge
// reaching 0.78 m ahead of its flat front and falling to its nose (the base's fronts rose square to the roof's 0.93 m)
assert.ok(Math.abs(look.olifant_mk1b.reach - 1.42) < 0.01 && look.olifant_mk1b.noseTop < 0.72,
  `the Mk 1B's front chamfered down from the roof (its top ${look.olifant_mk1b.noseTop.toFixed(2)} m)`);
// the faceted Mk 1 and Mk 1A: the angular front to 1.30 m, chamfered under the 0.965 m roof (the cast twins' round nose at 1.10 m)
for (const id of ['olifant_mk1', 'olifant_mk1a']) {
  assert.ok(Math.abs(look[id].reach - 1.30) < 0.01 && look[id].noseTop < 0.80, `${id}: the faceted front (reach ${look[id].reach.toFixed(2)} m, top ${look[id].noseTop.toFixed(2)} m)`);
}
for (const id of ['skokiaan', 'olifant_mk1a_cast']) assert.ok(Math.abs(look[id].reach - 1.10) < 0.01, `${id}: the cast nose`);
assert.ok(look.olifant_mk2.noseTop < 0.80, `the Mk 2's front chamfered (its top ${look.olifant_mk2.noseTop.toFixed(2)} m)`);
assert.ok(Math.abs(look.olifant_mk1b_optimum.reach - optimum.wedgeNoseZ) < 0.01 && optimum.wedgeNoseZ > 2.0,
  `the Optimum's wedge reaches its nose (${look.olifant_mk1b_optimum.reach.toFixed(2)} m in the ring's frame)`);
assert.ok(look.olifant_mk1b_optimum.noseTop < 0.70, 'the Optimum\'s wedge falls to its nose');
// the stowage drawn, in triangles of equipment, cloth and fittings (the base: 3572, 2984, 6200, 1328)
for (const [id, floor] of [['olifant_mk1', 6000], ['olifant_mk1a', 5000], ['skokiaan', 6000], ['olifant_mk1a_cast', 5000], ['olifant_mk1b', 9000], ['olifant_mk2', 7000], ['olifant_mk1b_optimum', 9000]]) {
  assert.ok(look[id].stowage >= floor, `${id}: its stowage drawn (${look[id].stowage} triangles, floor ${floor})`);
}
// (south-africa-gt9-285; Kevin's pick 2026-12-14, "Mk 2 GT-9") the Mk 2 with LIW's 120 mm GT-9 (L/52), read from what is
// drawn at both qualities: the GT-9's receipt on the gun, its muzzle 0.66 m past the Mk 2's, the Mk 2 without one
{
  const gt9 = getSpec('olifant_mk2_gt9');
  assert.deepEqual([gt9.nation, gt9.role, gt9.gun.caliberMm, displayTier('olifant_mk2_gt9')], ['South Africa', 'mbt', 120, 4],
    'the GT-9: South Africa\'s 120 mm MBT at IV');
  assert.deepEqual(nodeForVehicle('olifant_mk2_gt9').node.parents, ['olifant_mk2'], 'the GT-9 follows the Mk 2');
  for (const quality of ['high', 'low']) {
    const front = {}, gunReceipt = {};
    for (const id of ['olifant_mk2', 'olifant_mk2_gt9']) {
      await betweenBuilds(); // the last build is free to go (tools/build-loop-yield.mjs)
      const tank = createTank(id, null, { proceduralOnly: true, geometryReceipt: true, quality, camoSeed: 4242 });
      try {
        tank.root.updateMatrixWorld(true);
        front[id] = new THREE.Box3().setFromObject(tank.root).max.z;
        tank.root.traverse((o) => { if (!gunReceipt[id] && o.userData?.olifantGt9Receipt) gunReceipt[id] = o.userData.olifantGt9Receipt; });
      } finally {
        tank.dispose?.();
      }
    }
    assert.equal(gunReceipt.olifant_mk2, undefined, `the Mk 2 ${quality}: its own GT-3B`);
    const r = gunReceipt.olifant_mk2_gt9;
    assert.deepEqual([r?.caliberMm, r?.calibres, r?.muzzleZ, r?.boreEvacuator, r?.sleeve], [120, 52, 5.40, true, true],
      `the GT-9 ${quality}: 120 mm, 52 calibres, the muzzle 5.40 m ahead of the trunnion, evacuator and sleeve`);
    assert.ok(Math.abs(front.olifant_mk2_gt9 - front.olifant_mk2 - 0.66) < 0.01,
      `the GT-9 ${quality}: its muzzle drawn 0.66 m past the Mk 2's (${(front.olifant_mk2_gt9 - front.olifant_mk2).toFixed(3)} m)`);
  }
}
// (284, Kevin 2026-12-15: "make a tier X version of the optimum wiht a proper wedge that meets at a > instead of a flat with
// a ton more modern equipment and cages and armors around it"; on the shape, "IT SHOULD BE LIKE THE OPTIMUMS FRONT WEDGE
// JUST MEETING AT A LINE INSTEAD OF A RECTANGLE") the Olifant Optimum 2, an owner concept (docs/references/concepts/
// olifant-optimum-2-20261215.json; tools/first-party-concept-check.mjs holds its envelope), read from what is drawn
{
  const id = 'olifant_optimum_2', spec = getSpec(id);
  assert.deepEqual([spec.nation, spec.role, spec.gun.caliberMm, displayTier(id)], ['South Africa', 'mbt', 120, 10],
    'the Optimum 2: South Africa\'s 120 mm main battle tank at tier X');
  assert.deepEqual(nodeForVehicle(id)?.node.parents, ['olifant_mk1b_optimum'], 'the Optimum 2 follows the Optimum in the tree');
  const two = receipt(id, 'olifantMarkReceipt');
  assert.deepEqual([two.gun, two.dischargers, two.bustle, two.turretPackage, two.wheelZs], ['120', 12, 'caged-basket', 'edge', optimum.wheelZs],
    'the Optimum 2 on the Optimum\'s hull and stations: the 120 mm gun, two banks of six, the caged bustle, the knife-edge wedges');
  await betweenBuilds(); // the last build is free to go (tools/build-loop-yield.mjs)
  const tank = createTank(id, null, { proceduralOnly: true, geometryReceipt: true, quality: 'high', camoSeed: 4242 });
  try {
    tank.root.updateMatrixWorld(true);
    within(new THREE.Box3().setFromObject(tank.root).max.z, 6.361, 'the Optimum 2: the 120 mm muzzle station', 0.01);
    const turret = tank.root.getObjectByName('rig_turret');
    const inv = new THREE.Matrix4().copy(turret.matrixWorld).invert(), v = new THREE.Vector3(), points = [];
    turret.traverse((o) => {
      if (!o.isMesh || o.name !== 'turret') return;
      const pos = o.geometry.attributes.position, mw = new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld);
      for (let i = 0; i < pos.count; i++) points.push(v.fromBufferAttribute(pos, i).applyMatrix4(mw).toArray());
    });
    const reach = Math.max(...points.map((q) => q[2])), ys = points.filter((q) => q[2] > reach - 0.005).map((q) => q[1]);
    // the wedges' top and underside meet in a line at the nose, level with the bore (the Optimum's nose: a 0.28 m flat)
    assert.ok(Math.abs(reach - two.wedgeNoseZ) < 0.01 && reach > look.olifant_mk1b_optimum.reach + 0.15, `the Optimum 2's wedges reach their nose (${reach.toFixed(2)} m)`);
    assert.ok(Math.max(...ys) - Math.min(...ys) <= 0.015 && Math.abs(Math.min(...ys) - spec.armor.gunPivot[1]) < 0.02,
      `the Optimum 2's wedges meet in a line at the bore's height (${(Math.max(...ys) - Math.min(...ys)).toFixed(3)} m tall at ${Math.min(...ys).toFixed(2)} m)`);
    // the fleet's open-lattice convention (profiles/oplotBM.ts): the slats and their frames are equipment, never armour; the
    // bolted modules and glacis tiles are structural add-on armour the hit model traces
    const roles = {}, stowed = { tris: 0 };
    tank.root.traverse((o) => {
      if (!o.isMesh) return;
      roles[o.name] = o.userData.combatHitboxRole;
      if (o.name.includes('Equipment') || o.name.includes('Cloth') || o.name.startsWith('fitting_')) {
        const g = o.geometry;
        stowed.tris += ((g.index ? g.index.count : g.attributes.position.count) / 3) * (o.isInstancedMesh ? o.count : 1);
      }
    });
    assert.deepEqual(['hullOpenLatticeDark', 'turretOpenLatticeDark', 'hullDetail', 'turretDetail'].map((n) => roles[n]),
      ['nonArmor', 'nonArmor', 'nonArmor', 'nonArmor'], 'the Optimum 2\'s slat cages: equipment, not armour');
    assert.deepEqual([roles.hullExternalArmor, roles.turretExternalArmor], ['externalArmor', 'externalArmor'],
      'the Optimum 2\'s side modules and glacis tiles: structural add-on armour');
    assert.ok(stowed.tris >= 12000 && stowed.tris <= 16000, `the Optimum 2's kit drawn under the lived-in budget (${stowed.tris} triangles)`);
    // the spaced layers a round meets lie on the modules drawn (olifantOptimum2Armor.ts: one list of boxes for both): every
    // corner of every layer within a bevel (2.5 cm) of a vertex of its own frame's drawn add-on; moved 0.10 m out, they fail
    const frameVerts = (meshName, frame) => {
      const inv = new THREE.Matrix4().copy(frame.matrixWorld).invert(), q = new THREE.Vector3(), out = [];
      tank.root.traverse((o) => {
        if (!o.isMesh || o.name !== meshName) return;
        const pos = o.geometry.attributes.position, mw = new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld);
        for (let i = 0; i < pos.count; i++) out.push(q.fromBufferAttribute(pos, i).applyMatrix4(mw).toArray());
      });
      return out;
    };
    const drawnAddOn = { hull: frameVerts('hullExternalArmor', tank.root.getObjectByName('rig_hull')), turret: frameVerts('turretExternalArmor', turret) };
    const layers = [['hull', spec.armor.hullPlates], ['turret', spec.armor.turretPlates]]
      .flatMap(([frame, plates]) => plates.filter((p) => p.kind === 'spaced').map((p) => ({ frame, p })));
    const worstGap = (shift) => Math.max(...layers.flatMap(({ frame, p }) => p.verts.map((c) => Math.min(...drawnAddOn[frame]
      .map((w) => Math.hypot(w[0] - c[0] - Math.sign(c[0]) * shift, w[1] - c[1], w[2] - c[2]))))));
    assert.equal(new Set(layers.map(({ p }) => p.surfaceGroup)).size, optimum2AddOnBoxes().length, 'the Optimum 2: one spaced layer per add-on box');
    assert.ok(worstGap(0) <= 0.025, `the Optimum 2's spaced layers on its drawn modules (worst corner ${worstGap(0).toFixed(3)} m)`);
    assert.ok(worstGap(0.10) > 0.05, 'the control: the layers moved 0.10 m out stand off the drawn modules');
  } finally {
    tank.dispose?.();
  }
}
const ttd = receipt('ttd', 'ttdTurretReceipt');
assert.deepEqual([ttd.base, ttd.frontBlocks, ttd.dischargers, ttd.sheetedDischargers, ttd.sunkenCupola], ['ttd', 5, 8, true, true],
  'the TTD on its own slab turret: the five-block front, its two banks of four behind their sheets, the sunken cupola');

// the tree: the Mk 1 its root with the Semel its twin, the Mk 2 moved in from the UK tree, the TTD its special
const sa = TECH_TREES.find((entry) => entry.id === 'south_africa');
assert.equal(rootOf(sa).id, 'olifant_mk1', 'the South Africa tree opens on the Olifant Mk 1');
assert.equal(nodeForVehicle('semel').node.id, 'olifant_mk1', 'the Semel is the Mk 1\'s twin build');
assert.equal(nodeForVehicle('skokiaan').node.id, 'olifant_mk1', 'the Skokiaan is the Mk 1\'s twin build');
assert.equal(nodeForVehicle('olifant_mk1a_cast').node.id, 'olifant_mk1a', 'the Mk 1A (cast turret) is the Mk 1A\'s twin build');
assert.equal(nodeForVehicle('olifant_mk2').tree.id, 'south_africa', 'the Olifant Mk 2 moved to the South Africa tree');
assert.equal(nodeForVehicle('ttd').node.slot, 'special', 'the TTD is the South African special');
assert.ok(!TECH_TREES.find((entry) => entry.id === 'uk').nations.includes('South Africa'), 'the UK tree no longer draws South Africa');
console.log(`southAfrica.selftest: ${Object.keys(IDS).length} South African ids at both qualities in their packets, tree and tiers`);
