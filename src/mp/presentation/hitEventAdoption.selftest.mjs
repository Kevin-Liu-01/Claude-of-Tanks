// (arch-27, T-ui-1) A room's hit and kill events are held to their closed sets at the client's first trusted copy
// (hitEventAdoption.ts), and the shot log escapes the zone it prints. A room's authority runs in the host player's
// browser, so a modified host could write a hit's `zone` as markup: it went through zoneLabel and t() (neither escapes)
// into the shot log row's innerHTML on every other player's page.
//
// Pass rules, written before measuring:
// - Planted: a host-sent zone `"<>&'` with an onerror img is adopted as null, and the shot-log row built from it holds no
//   element; each layer alone (the adopted event through the row, the raw event through the escaped row) is inert.
// - Control: the old row (zoneLabel straight into the markup) carries the img element.
// - No real zone is dropped: every plate, module and barrel the armour trace strikes (rays from all round, drone screens
//   included) is adopted as it came, as are its seam and its ERA plate names: on a sample holding every armour source,
//   and with `--fleet` on every tank (whole-fleet: by hand).
// - The fixed sets match their sources (damage.ts outcomes, armor.ts frames, the authority's kill causes); a planted
//   outcome the set lacks is caught.
// First-party tooling: Kevin B. Liu.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { Vector3 } from 'three';
import { ensureAuthorityFleet } from '../../vehicles/authorityFleet.ts';
import { ALL_TANK_IDS, getSpec } from '../../vehicles/specs.ts';
import { tankPoseFromState, traceTank } from '../../sim/armor.ts';
import { createTankState } from '../../sim/movement.ts';
import { createCombatState } from '../../sim/damage.ts';
import { MODULE_IDS } from '../../sim/moduleCatalog.ts';
import { eraPlateNames } from '../wire/era.ts';
import { HIT_KINDS, IMPACT_FRAMES, KILL_CAUSES, adoptKill, adoptShellHit } from './hitEventAdoption.ts';
import { hitOutcomeFor, shotLogRowMarkup, zoneLabel } from '../../ui/hitEventFormat.ts';

const root = resolve(import.meta.dirname, '../../..');
const source = (file) => readFileSync(resolve(root, file), 'utf8');
// a sample holding every armour source the trace reads (ERA, drone screens, external weapons, a turretless hull; every tank has
// collision cells, track prisms and most a roof gun); `--fleet` sweeps every tank (run by hand: a whole-fleet receipt is manual)
const SAMPLE = ['m1a1_abrams_hc', 'ua_m1a1', 'strv103b', 'udes03', 'cv90_mk4', 'type100', 't64bv1', 'leo2a4', 't90am', 'm1a1'];
const FLEET = process.argv.includes('--fleet');
const ids = FLEET ? ALL_TANK_IDS : SAMPLE;
await ensureAuthorityFleet(ids);
const targetOf = (id) => { const spec = getSpec(id); return { spec, specId: spec.id, combat: createCombatState(spec) }; };

// ---------------------------------------------------------------- planted, both layers, and the control
const HOSTILE = '"<>&\'<img src=x onerror=alert(1)>';
const abrams = targetOf('m1a1_abrams_hc');
const planted = {
  shellId: 1, shooterId: 'host', attackerId: 'host', targetId: 'p2', kind: HOSTILE, zone: HOSTILE, eraPlate: HOSTILE,
  plateKind: HOSTILE, impactFrame: HOSTILE, shellType: HOSTILE, material: HOSTILE, screenMaterial: HOSTILE, munition: HOSTILE,
  attackerSource: HOSTILE, targetName: HOSTILE, targetSpecId: HOSTILE, damage: 120, hpRemoved: 120, flightDistM: 840,
  modulesHit: [{ module: HOSTILE, newState: 'red', dmg: 1 }, { module: 'engine', newState: HOSTILE, dmg: 1 }, { module: 'engine', newState: 'red', dmg: 1 }],
  crewHit: [HOSTILE, 'gunner'], eraActivations: [{ plate: HOSTILE, pos: [0, 0, 0], normal: [0, 1, 0] }],
};
const adopted = adoptShellHit(planted, abrams);
assert.deepEqual(
  [adopted.kind, adopted.zone, adopted.eraPlate, adopted.plateKind, adopted.impactFrame, adopted.shellType],
  ['nonpen', null, null, null, null, null], 'a member the sim always writes reads as none outside its set; the outcome as nonpen');
assert.deepEqual(['material', 'screenMaterial', 'munition', 'attackerSource'].filter((key) => key in adopted), [],
  'a member the sim writes only sometimes is removed outside its set');
assert.deepEqual([adopted.modulesHit, adopted.crewHit, adopted.eraActivations],
  [[{ module: 'engine', newState: 'red', dmg: 1 }], ['gunner'], []], 'a list keeps only its members in the set');
assert.deepEqual([adopted.targetName, adopted.targetSpecId], [abrams.spec.name, 'm1a1_abrams_hc'], 'the struck tank as this client has it');
assert.ok(!JSON.stringify(adopted).includes('<img'), 'nothing of the planted text survives adoption');
assert.equal(planted.zone, HOSTILE, 'adoption copies: the wire payload is not edited');
const rowOf = (ev) => shotLogRowMarkup(ev, hitOutcomeFor(ev));
const hasElement = (markup, tag) => new RegExp(`<${tag}[\\s>]`, 'i').test(markup);
assert.ok(!hasElement(rowOf(adopted), 'img'), 'the shot-log row of the adopted hit holds no element');
assert.ok(!hasElement(rowOf(planted), 'img') && rowOf(planted).includes('&lt;img'), 'defence in depth: the raw hit through the row is escaped too');
// control: the old row put zoneLabel straight into the markup, and it carries the element
const oldZoneCell = (ev) => `<span class="z">${zoneLabel(ev.zone)} · ${Math.round(ev.flightDistM || 0)} m</span>`;
assert.ok(hasElement(oldZoneCell(planted), 'img'), 'control: the old row builds the planted img element');
assert.ok(source('src/ui/shotInfo.ts').includes("innerHTML = shotLogRowMarkup(it.ev, it.cls)"), 'the shot log draws its rows through the escaping markup');
// no target known to this client: every tank-specific member reads as none, the rest stand
const unknown = adoptShellHit({ ...planted, zone: 'hull_front', kind: 'pen', crewHit: ['gunner'] }, null);
assert.deepEqual([unknown.zone, unknown.kind, unknown.crewHit, 'targetName' in unknown], [null, 'pen', [], false],
  'with no struck tank on this client, its zone and crew read as none');

// ---------------------------------------------------------------- no real zone dropped (the whole fleet, rays from all round)
let seed = 0x2701;
const rand = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 2 ** 32; };
const RAYS = 96;
let traced = 0, struck = 0, outsideLists = 0;
const dropped = [];
const sampleOf = new Map();
for (const id of ids) {
  const target = targetOf(id);
  const armor = target.spec.armor;
  const state = createTankState(target.spec, new Vector3(0, 0, 0), 0);
  const pose = tankPoseFromState(state);
  const radius = (armor.boundingRadiusM || 5) + 2;
  const zones = new Set([`seam_${armor._seamPlate?.name || 'hull'}`]);
  const kinds = new Set();
  for (let ray = 0; ray < RAYS; ray++) {
    pose.turretYaw = (rand() - 0.5) * 2 * Math.PI;
    const azimuth = rand() * 2 * Math.PI, elevation = (rand() * 0.55 - 0.1) * Math.PI;
    const from = new Vector3(Math.cos(azimuth) * Math.cos(elevation), Math.sin(elevation), Math.sin(azimuth) * Math.cos(elevation))
      .multiplyScalar(radius).add(new Vector3(0, 1.2, 0));
    const aim = new Vector3((rand() - 0.5) * 3, 0.4 + rand() * 2, (rand() - 0.5) * 6);
    const to = aim.sub(from).multiplyScalar(2).add(from);
    for (const hit of traceTank(from, to, pose, armor, new Set(), ray % 8 === 0 && !!armor.droneScreens)) {
      traced++;
      if (hit.kind === 'plate') { zones.add(hit.plate.name); kinds.add(hit.plate.kind); }
      else if (hit.kind === 'module') zones.add(hit.barrel ? 'gun_barrel' : hit.module);
    }
  }
  struck += zones.size;
  // control: zones a set of the hull and turret plate lists and the module ids alone would drop (cells, tracks, weapons)
  const plain = new Set([...(armor.hullPlates || []), ...(armor.turretPlates || [])].map((plate) => plate.name));
  for (const zone of zones) if (!plain.has(zone) && !zone.startsWith('seam_') && !MODULE_IDS.includes(zone) && zone !== 'gun_barrel') outsideLists++;
  sampleOf.set(id, zones.size);
  for (const zone of zones) {
    if (adoptShellHit({ zone }, target).zone !== zone) dropped.push(`${id}: zone ${zone}`);
  }
  for (const plateKind of kinds) {
    if (adoptShellHit({ plateKind }, target).plateKind !== plateKind) dropped.push(`${id}: plate kind ${plateKind}`);
  }
  for (const eraPlate of eraPlateNames(armor)) {
    if (adoptShellHit({ eraPlate }, target).eraPlate !== eraPlate) dropped.push(`${id}: ERA plate ${eraPlate}`);
  }
}
assert.deepEqual(dropped.slice(0, 12), [], `no zone the trace strikes is dropped (${dropped.length} dropped)`);
assert.ok([...sampleOf.values()].every((count) => count >= 4), 'every tank was struck (the rays reach each hull)');
const sources = ids.map((id) => getSpec(id).armor);
assert.ok(sources.some((armor) => armor.externalWeapons?.length) && sources.some((armor) => armor.droneScreens)
  && sources.some((armor) => armor.turretless) && sources.some((armor) => eraPlateNames(armor).length), 'the tanks swept hold every armour source');
assert.ok(outsideLists > 0, `control: ${outsideLists} struck zones lie outside the plate lists and module ids, which a set of those alone drops`);

// ---------------------------------------------------------------- the fixed sets match their sources
const damage = source('src/sim/damage.ts');
/** The outcomes damage.ts writes: `event.kind = '...'` and baseEvent's `kind: '...'`. */
const outcomesIn = (text) => new Set([...text.matchAll(/event\.kind = '([a-z_]+)'/g)].map((match) => match[1])
  .concat(/function baseEvent[\s\S]*?kind: '([a-z_]+)'/.exec(text)?.[1] ?? []));
assert.deepEqual([...outcomesIn(damage)].sort(), [...HIT_KINDS].sort(), 'HIT_KINDS is exactly the outcomes damage.ts writes');
const plantedOutcome = outcomesIn(`${damage}\n  event.kind = 'arch_planted';\n`);
assert.ok(plantedOutcome.has('arch_planted') && !HIT_KINDS.has('arch_planted'), 'control: an outcome the set lacks is seen');
const frames = /const FRAME_NAME = \[([^\]]+)\]/.exec(source('src/sim/armor.ts'))?.[1].match(/'([a-zA-Z]+)'/g)?.map((name) => name.slice(1, -1));
assert.deepEqual(frames, [...IMPACT_FRAMES], 'IMPACT_FRAMES is armor.ts FRAME_NAME');
const authority = source('src/sim/authoritativeMatch.ts');
const kills = [...authority.matchAll(/emit\('tank_destroyed', \{[\s\S]*?\}\)/g)].map((match) => match[0]);
const causes = new Set(kills.flatMap((call) => [...call.matchAll(/'([a-z_]+)'/g)].map((match) => match[1])).filter((word) => word !== 'tank_destroyed'));
const impactKinds = /export type HullImpactKind = ([^;]+);/.exec(source('src/sim/impact.ts'))?.[1].match(/'([a-z_]+)'/g)?.map((kind) => kind.slice(1, -1)) ?? [];
assert.ok(kills.length >= 6 && impactKinds.length >= 2, `the authority's kill events and impact kinds are read (${kills.length}, ${impactKinds.length})`);
assert.deepEqual([...causes, ...impactKinds].filter((cause) => !KILL_CAUSES.has(cause)), [], 'every cause the authority writes is in KILL_CAUSES');
assert.deepEqual([...KILL_CAUSES].filter((cause) => !causes.has(cause) && !impactKinds.includes(cause)), [], 'and KILL_CAUSES holds no cause it never writes');
for (const cause of KILL_CAUSES) assert.equal(adoptKill({ cause }).cause, cause, `the ${cause} cause stands`);
assert.deepEqual(adoptKill({ cause: HOSTILE, source: HOSTILE }), { cause: undefined, source: undefined }, 'a planted cause and source read as none');
assert.deepEqual(adoptKill({ cause: 'shot', source: 'drone' }), { cause: 'shot', source: 'drone' });

console.log(`hitEventAdoption.selftest: PASS (the planted zone adopted as none and the row inert; control: the old row builds the img; `
  + `${ids.length} tanks${FLEET ? ' (the fleet)' : ''}, ${traced} trace hits, ${struck} zones struck (${outsideLists} outside the plate lists), none dropped; the sets match their sources)`);
