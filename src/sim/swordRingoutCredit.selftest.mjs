// swordRingoutCredit.selftest — Sword Tanks' ring-out credit, forced (sword-combos-283; Main's ruling, 2026-12-08: the
// credit is a code path, so a fixture scripts it instead of a chaotic match hoping for one; it replaces swordBots'
// "a ring-out happens on the four seeds"). On the authority (server/match/matchActor.ts, Sword Tanks' own ruleset), a flat
// field with one pit 40 m deep (deeper than the stranded law's dropM below every enemy), two seats:
//   - the striker's blow on the victim stands in the kill-credit ledger as a strike leaves it (authoritativeMatch's
//     recentDamage, on the battle clock), then the victim drops into the pit: the mode's own law (sim/matchModes.ts
//     stepStrandedHulls) strands it, and after the law's wait the driver's `strand` hook scuttles it;
//   - a blow 1 s before the stranding began: the scuttle is a ring-out, the striker's kill;
//   - control (the window): the same blow 6 s before, past the law's 5 s ring-out window: a scuttle that credits nobody;
//   - either way the scuttle comes the law's wait (15 s, and a look) after the drop, so the stranding is the law's.
// Stub the credit (authoritativeMatch.ts strand: `credited` forced to null) and the first case fails (shown at the lane's
// READY, 283).
import assert from 'node:assert/strict';
import { Vector3 } from 'three';
import { createMatchActor } from '../../server/match/matchActor.ts';
import { matchRulesetFor } from './matchRuleset.ts';
import { ensureAuthorityFleet } from '../vehicles/authorityFleet.ts';

const seats = [
  { seat: 0, playerId: 'striker', name: 'Striker', team: 'bravo', specId: 'm1a1_abrams_hc' },
  { seat: 1, playerId: 'victim', name: 'Victim', team: 'alpha', specId: 'm1a1_abrams_hc' },
];
await ensureAuthorityFleet(seats.map((seat) => seat.specId));
const LAW = matchRulesetFor('sword_tanks').stranded;
assert.ok(LAW && LAW.ringoutS === 5 && LAW.afterS === 15 && LAW.dropM < 40, 'the law this fixture is built on: a 5 s ring-out window, a 15 s wait, a drop under 40 m');
const DT = 1 / 60;

/** One match: the blow `blowAgoS` before the victim, fallen into the pit, is cut off; the victim's death as [id, killerId, cause], when it came
 *  after the drop (s), and the striker's kills it added. */
function play(blowAgoS) {
  // the pit stands from the start (the authority reads its ground as built), 70 m behind the victim's deployment
  const pit = { x: -38, z: -152 };
  const groundAt = (x, z) => (Math.hypot(x - pit.x, z - pit.z) < 25 ? -40 : 0);
  const world = { mapId: 'verdant', heightField: { getHeightAt: groundAt, getGroundType: () => 'hard', getNormalAt: () => new Vector3(0, 1, 0) }, getObstacles: () => [] };
  const actor = createMatchActor({ roomId: 'ringout-credit', mapId: 'verdant', ruleset: matchRulesetFor('sword_tanks'), seed: 7, seats, bots: [], world,
    countdownS: 0, autoStart: false, now: () => 0, schedule: () => () => {} });
  const sim = actor.authority;
  sim.onMatchReady();
  const deaths = [];
  const step = () => {
    sim.step({ dt: DT, inputs: new Map() });
    for (const event of sim.eventsForViewer('striker')) if (event.type === 'tank_destroyed') deaths.push([event.id, event.killerId, event.cause, sim.battleS]);
    sim.afterEventBroadcast();
  };
  for (let n = 0; n < 120; n++) step();
  const victim = sim.entityById.get('victim'), striker = sim.entityById.get('striker');
  assert.ok(!victim.combat.destroyed && !striker.combat.destroyed, 'setup: both hulls stand');
  assert.ok(Math.hypot(victim.state.pos.x - pit.x, victim.state.pos.z - pit.z) > 40, 'setup: the victim deploys clear of the pit');
  const kills0 = striker.kills;
  // the drop: the victim set over the pit; it falls in (the step's gravity) and is cut off once it lies the law's dropM
  // under the striker
  victim.state.pos.set(pit.x, 0, pit.z);
  let n = 0;
  for (; n < 600 && !(victim.state.pos.y < striker.state.pos.y - LAW.dropM - 1); n++) step();
  assert.ok(victim.state.pos.y < striker.state.pos.y - LAW.dropM, `setup: the victim falls into the pit (y ${victim.state.pos.y.toFixed(1)})`);
  // the blow, as a strike leaves the ledger (authoritativeMatch.ts: recentDamage.record(target, attacker, battleS)),
  // `blowAgoS` before this moment; the stranding begins at the mode's next look (within 1 s)
  const checkpoint = sim.captureModeCheckpoint();
  sim.restoreModeCheckpoint({ ...checkpoint, host: { ...checkpoint.host, recentDamage: [['victim', 'striker', sim.battleS - blowAgoS]] } });
  const cutOffAtS = sim.battleS;
  for (n = 0; n < 60 * (LAW.afterS + 4) && !victim.combat.destroyed; n++) step();
  actor.stop();
  const death = deaths.find(([id]) => id === 'victim');
  assert.ok(death, `the stranded victim is scuttled within the law's wait (${blowAgoS} s case)`);
  return { death: death.slice(0, 3), afterS: +(death[3] - cutOffAtS).toFixed(2), kills: striker.kills - kills0, victimY: +victim.state.pos.y.toFixed(1) };
}

const near = play(1);
console.log(`swordRingoutCredit: blow 1 s before: ${JSON.stringify(near)}`);
// (the mode's look that begins the spell can come as the hull passes dropM, a fraction of a second before the fixture's
// dropM + 1 marker: so within a second either side of the wait, and a look)
const WAIT = (r) => r.afterS >= LAW.afterS - 1 && r.afterS <= LAW.afterS + 2;
assert.ok(WAIT(near), `the scuttle is the law's: ${near.afterS} s after the victim was cut off (wait ${LAW.afterS} s and a look)`);
assert.deepEqual(near.death, ['victim', 'striker', 'ringout'], `a blow 1 s before the stranding: a ring-out, the striker's (${JSON.stringify(near.death)})`);
assert.equal(near.kills, 1, 'and the striker\'s kill count takes it');

const far = play(6);
console.log(`swordRingoutCredit: blow 6 s before: ${JSON.stringify(far)}`);
assert.ok(WAIT(far), `control: the same law's wait (${far.afterS} s)`);
assert.deepEqual(far.death, ['victim', 'victim', 'scuttle'], `control: a blow 6 s before, past the 5 s window, credits nobody (${JSON.stringify(far.death)})`);
assert.equal(far.kills, 0, 'control: the striker scores nothing');

console.log(`swordRingoutCredit.selftest: a stranded hull's scuttle ${near.afterS} s after it is cut off is the striker's ring-out when the blow came 1 s before; 6 s before, a scuttle nobody is credited for`);
