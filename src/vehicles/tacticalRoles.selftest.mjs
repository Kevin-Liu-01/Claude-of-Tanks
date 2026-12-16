import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import './fleetFactory.ts';
import { ALL_TANK_IDS, TANK_SPECS } from './specs.ts';
import { VEHICLE_ROLE_PROFILES } from './roleProfiles.ts';
import { viewRangeOf, baseCamoOf, spotRangeM, MAX_SPOT_RANGE_M, createSpottingSystem } from '../sim/spotting.ts';
import { movementDispersionFactor } from '../sim/movementDispersion.ts';
import { auditFleetBalance } from './balanceAudit.ts';

assert.deepEqual(Object.keys(VEHICLE_ROLE_PROFILES).sort(), [...ALL_TANK_IDS].sort(), 'every vehicle has an explicit role profile');
// 266: the Ukrainian CV9040C joins.
// 266: Denmark C joins: the M41A3, the Bundeswehr and JGSDF M41s, the M41 DK-1, the T49 and the CV9035 DK.
// 266: the Brazil line joins: the X1 Pioneiro, the X1A2 Carcará, the MB-3 Tamoyo 1 and 3, the EE-T1 Osório P.1 and P.2,
// and the fictional EE-T3 and EE-T4 Osório (owner 2026-10-30).
// 266: the Danish line joins: the Leopard 1A3 DK, 1A5 DK, 1A5 DK-1 and 2A5 DK (the 2A7 DK held).
// 265: the Leopard 1A2A1 joins (leopard1-263).
// release 262 (centurion family): + the Sho't Kal, the Centurion Mk 13, the Strv 105, the Olifant Mk 2, the Mk 5 AVRE and the Australian Mk 5/1
// 266: the M60 batch's Magach 6B and 7C join.
// 267: the Danish Leopard 2A7 DK joins (held from 265), and the Centurion Mk 5/2 DK on the Centurion family's Mk 5/2;
// the Type 90 (B) joins (the Japan line); the original BMPT Terminator (Ob'yekt 199) joins.
// 268: the twin-cannon air defence joins (280 + 5): the 2K22M Tunguska-M, the Pantsir-S1 (tracked), the Flakpanzer
// Gepard 1A2, the PGZ-95 and the PGZ-09.
// 268: + the M3A2 Bradley (285 + 1).
// 269: the South Africa line joins (286 + 5): the Semel, the Olifant Mk 1, Mk 1A and Mk 1B, and the TTD.
// 269: the Australia line joins (291 + 7): the M113A1 FSV and MRV, the M113AS4, the Leopard AS1, the AS21 Redback, the
// M1A1 AIM SA and the M1A2 SEPv3 (Australia).
// 269: + the US M113A3 (298 + 1).
// 270: + the T95 (299 + 1).
// 270: the second air-defence round joins (299 + 6): the Type 87 SPAAG, the Marksman (T-55), the ItPsv Leopard 2, the Lvkv
// 9040, the K30 Biho and the PZA Loara; the M163 VADS joins on the M113's M741 (305 + 1).
// the 152 mm line joins (299 + 4): the Object 292, the Object 477 Molot, the Object 195 and the T-14 152 (russia152Specs.ts).
// 271 (integration): all three together, 299 + 1 + 7 + 4.
// 274: the STC-1 (type90_kyumaru) retires into the STC-2 (311 - 1).
assert.equal(ALL_TANK_IDS.length, 325); // optimum2-tierx (284): + the Olifant Optimum 2. south-africa-gt9-285: + the Olifant Mk 2 GT-9. russia-ifv-285: + the T-15 Armata. olifant-redesign-285: + the Olifant Mk 1B Optimum, the Skokiaan and the Olifant Mk 1A (cast turret). redback-uk-285: + the AS21 Redback CT40. south-africa-modern-285: 316 + the TTD 120 and TTD 140. polish-trio-281: 313 + the T-80U Irbis, T-72B3M Szabla and T-72B3 Baszta. 274.0: 310 (japan retires type90_kyumaru) + strv103-x's strv103e, strv152 and strv103b_net, matching the tech tree's 313. 263: the T-55A, the Christian II, the ZTZ-20 pair, the four true T-64s, the two Oplots, the two Challenger 3 TDs, the Challenger 1 Mk 1 and the FV4030/5 and FV4030/6 join (221 + 15); 265: the Longwei family's four (236 + 4) 265 (integration): 240 + the M48A3, the Magach 3, the M48A2GA2 and the M48 Super (pattons-m48-266). 265 (integration): 244 + the Centurion family's six new marks (centurion-family-262). 265 (integration): 250 + the Leopard 1A2A1, the fourth-batch Leopard 2A3 and the PT-84 Orzeł, Sokół and Żbik (the union re-sum at 255).
const ranges = ALL_TANK_IDS.map(id => viewRangeOf(TANK_SPECS[id]));
assert.equal(viewRangeOf(TANK_SPECS.m551a1_tts), Math.max(...ranges));
assert.equal(viewRangeOf(TANK_SPECS.m551_sheridan), 480);
assert.ok(ranges.filter(v => v > 480).length === 1, 'only the upgraded Sheridan scouts farther');
assert.ok(new Set(ranges).size >= 20, 'fleet scouting is differentiated');
assert.ok(viewRangeOf(TANK_SPECS.m3a3_bradley) > viewRangeOf(TANK_SPECS.m1a3));
for (const id of ALL_TANK_IDS) {
  const s = TANK_SPECS[id], p = VEHICLE_ROLE_PROFILES[id];
  assert.ok(p.viewM >= 300 && p.viewM <= 500, id);
  assert.ok(p.moving > 0 && p.moving <= p.still && p.still < .5, id);
  assert.equal(baseCamoOf(s, true), p.moving);
  assert.equal(baseCamoOf(s, false), p.still);
  assert.ok(s.hullTraverseDegS > 0 && s.turretTraverseDegS >= 0);
}
const scout = TANK_SPECS.m551_sheridan, assault = TANK_SPECS.t90am;
assert.equal(baseCamoOf(scout, true), baseCamoOf(scout, false), 'scout retains concealment while relocating');
assert.ok(baseCamoOf(assault, true) < baseCamoOf(assault, false));
assert.ok(spotRangeM(viewRangeOf(scout), .3) > spotRangeM(viewRangeOf(assault), .3), 'same concealed target is detected earlier by a scout');
assert.equal(spotRangeM(900, 0), MAX_SPOT_RANGE_M, 'equipment and scouting do not bypass the hard sight cap');
assert.equal(movementDispersionFactor(.05,.05,.05,0,0,0,.8), 1);
const stock = movementDispersionFactor(.05,.05,.05,30,20,20);
const equipped = movementDispersionFactor(.05,.05,.05,30,20,20,.8);
assert.ok(equipped > 1 && equipped < stock);
assert.ok(Math.abs((equipped - 1) / (stock - 1) - .8) < 1e-10, 'stabilizer reduces excess dispersion, not stationary accuracy');

// The same donor penetration must not gain another median vote simply because
// its clone has a different aim time. Include a known outlier as a negative control.
const rows = {};
for (const [id,pen] of [['a',100],['b',200],['c',300],['d',400],['bad',2000]]) {
  const s=structuredClone(TANK_SPECS.m1a1_abrams_hc); s.id=id; s.gun.shells[0].pen100Mm=pen; rows[id]=s;
}
rows.copy=structuredClone(rows.a); rows.copy.id='copy'; rows.copy.balancePeerOf='a';
const penetration = () => auditFleetBalance(Object.keys(rows),rows,()=>10).filter(x=>x.metric==='penetration');
const baseline=penetration(); assert.ok(baseline.some(x=>x.id==='bad'&&x.direction==='high'));
rows.copy.gun.aimTimeS *= 1.5;
assert.deepEqual(penetration(),baseline,'unrelated clone tuning cannot move penetration median');

// Production browser/dedicated facades can load in either order. Re-running a
// donor synchronization after final assembly must never reset approved values.
// (reds-sweep2-276) A launcher tube's aim is read as the sim reads it (sim/gunPose.ts: `tip.pitch ?? 0`, `tip.yaw ?? 0`).
// The measured combat rig (81d4d9c898, combatAnatomy.ts applyCombatGunRig, in with sim-det-trig-b) seats each tube with
// its measured pitch and yaw, 0 where the authored tube left them out; the browser facade seats a rig per id as a battle
// asks for it, the tank factory all at load, so an explicit 0 in place of an absent one is the same aim, not a balance move
for(const order of [['fleetFactory','tankFactory'],['tankFactory','fleetFactory']]) {
  execFileSync(process.execPath,['--input-type=module','-e',`
    import assert from 'node:assert/strict';
    await import('./src/vehicles/${order[0]}.ts');
    const {TANK_SPECS,ALL_TANK_IDS}=await import('./src/vehicles/specs.ts');
    const stats=()=>JSON.stringify(ALL_TANK_IDS.map(id=>{const s=TANK_SPECS[id];const gun=s.gun.launcherMuzzles?{...s.gun,launcherMuzzles:s.gun.launcherMuzzles.map(t=>({...t,pitch:t.pitch??0,yaw:t.yaw??0}))}:s.gun;return [id,s.hp,s.hullTraverseDegS,s.turretTraverseDegS,gun]}));
    const before=stats(); await import('./src/vehicles/${order[1]}.ts');
    for(const [file,fn] of [['sourceXFleetSpecs','synchronizeSourceXCombatMetadata'],['sourceXSecondWaveSpecs','synchronizeSecondWaveXCombatMetadata'],['suppliedSourceFleetSpecs','synchronizeSuppliedSourceCombatMetadata'],['ifvReplicaSpecs','synchronizeIfvReplicaCombatMetadata'],['xk2Specs','synchronizeXk2CombatMetadata']]) (await import('./src/vehicles/'+file+'.ts'))[fn]();
    assert.equal(stats(),before,'facade order and synchronization preserve fleet balance');
  `],{cwd:process.cwd(),stdio:'pipe',timeout:120000});
}
console.log('tacticalRoles: 220 profiles, scouting/handling tradeoffs, equipment law, independent audit medians and facade parity passed');

// Same battlefield witness, rather than only a range formula comparison.
const entity=(id,spec,z)=>({id,team:id==='target'?'enemy':'player',spec,state:{pos:{x:0,y:0,z},speed:0},combat:{destroyed:false}});
const scoutEntity=entity('scout',TANK_SPECS.m551_sheridan,0);
const assaultEntity=entity('assault',TANK_SPECS.t90am,0);
const targetEntity=entity('target',TANK_SPECS.m1a1_abrams_hc,360);
const spotting=createSpottingSystem({getTanks:()=>[scoutEntity,assaultEntity,targetEntity],rng:()=>.5});
assert.equal(spotting.testSpot(scoutEntity,targetEntity,1),true,'scout detects concealed vehicle at 360m');
assert.equal(spotting.testSpot(assaultEntity,targetEntity,1),false,'assault optics cannot resolve same target');
scoutEntity.combat.modules={optics:{state:'yellow'}};
assert.equal(spotting.testSpot(scoutEntity,targetEntity,1),false,'damaged optics removes scouting advantage');
