import assert from 'node:assert/strict';
import '../../src/vehicles/tankFactory.ts';
import { PRODUCTION_TANK_IDS, TANK_SPECS } from '../../src/vehicles/specs.ts';
import { isBuiltInCamoId, signatureCamoPatternId, stockCamoPatternIdFor } from '../../src/vehicles/camoPolicy.ts';
import { CAST } from './cast.mjs';
import { MAP_IDS } from '../../src/world/maps/mapIds.ts';
import { COMBAT, DUELS, FLEET, OWNER_NINE, SHOTS, siteScene } from './site50.mjs';
import { FLEET_SPACE_MAPS, fleetMapCap } from './fleet-cap.mjs';
import { takeBars } from './take-bars.mjs';
import { resolveTankId } from '../../src/vehicles/tankIdAliases.ts';
import { sceneInCurrentTankIds } from '../../src/game/tankIdBoundaries.ts';

// The fleet takes (owner 2026-10-12: "make a special video for all tanks since it shouldnt be too hard on a wider variety
// of maps and use that everywhere"): every production vehicle leads a take, the fleet's after the fifty and the nine,
// numbered on from 60, spread over the battlefields, each in its own tank's paint, each held to every per-take bar the
// site takes are (take-bars.mjs).
// (267) This default-tier receipt stages and judges the roster alike on every machine: like every receipt it reads no
// battlefield survey (paths.mjs: survey reads are opt-in; the media lane's local dumps move the parked foes, the bursts,
// the camera fixes and the survey bars), and the vehicles still waiting for a take, which only a survey-backed plan and
// a filming round answer, are listed, not failed: a tank lane adding a vehicle cannot plan its take. Both are the
// manual media suite's (fleet-coverage.selftest.mjs, npm run test:heavy -- media).
assert.ok(FLEET.length > 0, 'a fleet roster (fleet-plan.mjs writes fleet-roster.json)');
// the roster's plan (s60-s224) numbered on from 60 in order; a vehicle added since (fleet-plan.mjs --append) numbered on
// after it, never on a number another take holds (s225-s252 are the combat round's and the duels')
// A take whose hero retired into another vehicle's leaves the roster with its number, which no take reuses: 274's s123
// (the STC-1, type90_kyumaru, merged into the STC-2, whose own take is s124; its scene and stills stay in the library).
const RETIRED_TAKES = Object.freeze([123]);
const numbers = FLEET.map((s) => s[0]), PLANNED = 165, KEPT = PLANNED - RETIRED_TAKES.length, later = numbers.slice(KEPT);
assert.deepEqual(numbers.slice(0, KEPT), Array.from({ length: PLANNED }, (_, i) => i + 60)
  .filter((n) => !RETIRED_TAKES.includes(n)).slice(0, Math.min(KEPT, FLEET.length)), 'numbered on from 60 in order');
assert.deepEqual(numbers.filter((n) => RETIRED_TAKES.includes(n)), [], 'a retired take number is never reused');
assert.ok(later.every((n, i) => n > (i ? later[i - 1] : 60 + PLANNED - 1)), 'a later take numbered on in order');
const held = new Set([...SHOTS, ...OWNER_NINE, ...COMBAT, ...DUELS].map((s) => s[0]));
assert.deepEqual(later.filter((n) => held.has(n)), [], 'no later take on a number another take holds');
const all = [...SHOTS, ...OWNER_NINE, ...FLEET];
assert.equal(new Set(all.map((s) => s[1])).size, all.length, 'unique ids across every take');
// The media scenes keep the ids they were written in (schema 1, unstamped) and the Studio resolves them at load (SSOT
// 2.19, tankIdBoundaries.ts): read them the same way, so a renamed vehicle still leads its take.
const staged = (shot) => sceneInCurrentTankIds(siteScene(shot));
const scenes = new Map(FLEET.map((shot) => [shot[0], staged(shot)]));
const heroOf = (shot) => scenes.get(shot[0])?.actors[0].id ?? staged(shot).actors[0].id;
const sitesHeroes = new Set([...SHOTS, ...OWNER_NINE].map(heroOf)), fleetHeroes = FLEET.map(heroOf);
assert.equal(new Set(fleetHeroes).size, fleetHeroes.length, 'one fleet take a tank');
assert.deepEqual(fleetHeroes.filter((h) => sitesHeroes.has(h)), [], 'a tank leading one of the site takes keeps that take');
const covered = new Set([...sitesHeroes, ...fleetHeroes]);
const waiting = PRODUCTION_TANK_IDS.filter((id) => !covered.has(id));

// the battlefields: a wide spread, none crowded
const perMap = {};
for (const sc of scenes.values()) perMap[sc.map] = (perMap[sc.map] ?? 0) + 1;
assert.ok(Object.keys(perMap).length >= 25, `the fleet spreads over 25 battlefields at least (${Object.keys(perMap).length})`);
// none crowded: the bound fleet-plan places under, derived from the roster (fleet-cap.mjs fleetMapCap; 7 until 280)
const CAP = fleetMapCap(PRODUCTION_TANK_IDS.filter((id) => !sitesHeroes.has(id)).length, MAP_IDS.filter((m) => !FLEET_SPACE_MAPS.includes(m)).length);
for (const [map, count] of Object.entries(perMap)) assert.ok(count <= CAP, `${map} holds ${count} fleet takes, ${CAP} at most`);
// the planner keeps takes 60 m apart at the least; two lanes appending at once each miss the other's takes and can pick
// one set (265: the Centurion Mk 5/1 Aust on the Qinglong's copper_mesa anchor at 0 m), so the merge fails here
const crowded = FLEET.flatMap(([n, , , , a], i) => FLEET.slice(i + 1).filter(([, , , , b]) => b.map === a.map
  && Math.hypot(b.anchor[0] - a.anchor[0], b.anchor[1] - a.anchor[1]) < 60).map(([m]) => `s${n}/s${m} on ${a.map}`));
assert.deepEqual(crowded, [], 'no two fleet takes within 60 m on one battlefield');

// paint: the hero's side in the hero's own scheme (its signature, else its nation's stock coat), the foes in another,
// one scheme a model (the Studio paints per model), catalog paint only
const cast = new Set([...Object.values(CAST).map((id) => resolveTankId(id)), ...PRODUCTION_TANK_IDS]); // CAST is schema 1
// 274.0 (Main's ruling, 2026-11-22): the two Oplot takes were filmed in their 262 coats before oplot-275 (5cf4ed21ee)
// made sig_bm_oplot_m / sig_bm_oplot_t stock. Each is held to exactly the coat it was filmed in, and only while its stock
// is that signature; the refilm is owed (TESTS-OWED, media lane, 275), and a refilmed take fails here until its row goes.
const FILMED_BEFORE_STOCK = Object.freeze({
  's263-bm-oplot-m-caldera': { filmed: 'paint_bm_oplot_m', stock: 'sig_bm_oplot_m' },
  's264-bm-oplot-t-titan-gorge': { filmed: 'paint_bm_oplot_t', stock: 'sig_bm_oplot_t' },
});
const filmedBeforeStockSeen = new Set();
for (const shot of FLEET) {
  const sc = scenes.get(shot[0]), hero = sc.actors[0].id, spec = TANK_SPECS[hero];
  const own = signatureCamoPatternId(hero) ?? stockCamoPatternIdFor(hero, spec.nation, spec.era);
  const owed = FILMED_BEFORE_STOCK[sc.meta.id];
  if (owed) {
    filmedBeforeStockSeen.add(sc.meta.id);
    assert.equal(own, owed.stock, `${sc.meta.id}: its stock is still ${owed.stock} (else drop its FILMED_BEFORE_STOCK row)`);
    assert.equal(sc.meta.paint.unit, owed.filmed, `${sc.meta.id}: filmed before oplot-275 made sig_bm_oplot_* stock; refilm owed`);
  } else assert.equal(sc.meta.paint.unit, own, `${sc.meta.id}: the hero's own scheme (${own})`);
  assert.ok(isBuiltInCamoId(sc.meta.paint.unit), `${sc.meta.id}: catalog paint`);
  if (sc.meta.paint.enemy) assert.ok(isBuiltInCamoId(sc.meta.paint.enemy) && sc.meta.paint.enemy !== sc.meta.paint.unit, `${sc.meta.id}: the enemy in another scheme`);
  const bySpec = new Map();
  for (const a of sc.actors) {
    assert.ok(!bySpec.has(a.id) || bySpec.get(a.id) === a.camo, `${sc.meta.id}: ${a.id} carries two schemes`);
    bySpec.set(a.id, a.camo);
  }
}
assert.deepEqual([...filmedBeforeStockSeen].sort(), Object.keys(FILMED_BEFORE_STOCK).sort(), 'every FILMED_BEFORE_STOCK row names a fleet take');

// every per-take bar a take holds without a battlefield survey
const problems = FLEET.flatMap((shot) => takeBars(shot, { cast, scene: scenes.get(shot[0]) }));
assert.deepEqual(problems, [], `the fleet takes clear every bar (${problems.length} problems)`);
console.log(`fleet.selftest: ${FLEET.length} fleet takes, ${covered.size} of ${PRODUCTION_TANK_IDS.length} production vehicles leading a take, on ${Object.keys(perMap).length} battlefields`
  + (waiting.length ? `; ${waiting.length} waiting for a take (the media suite's): ${waiting.join(', ')}` : ''));
