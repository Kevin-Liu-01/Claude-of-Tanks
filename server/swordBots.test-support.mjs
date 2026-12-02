// swordBots.test-support — one whole Sword Tanks match of ten bots on the authority (sword-tanks-281), run in its own
// process by swordBots.selftest (a bot run after another world build in the same process diverges: one clean process a
// match). Prints one JSON line: how the match ended, the strikes, clashes and kills by cause, and which tanks never
// landed a strike, the longest any live hull stayed stranded and every ring-out's credit. Usage:
// node server/swordBots.test-support.mjs <map> <seed> [control|nostrand]
// `control` hides the blade from the bots' brains (the movement still lays it): the melee layer (game/botSword.ts) off.
// `nostrand` plays the mode without its stranded rule (MatchRuleset.stranded): the stranding it removes.
// The stranding is measured here on the law's own terms, apart from the mode's tracker (sim/strandTracker.ts): once a
// second each live hull's 3D reach of the nearest live enemy; stranded since the last second it was within contactM or
// came gainM nearer its best.
import '../src/vehicles/fleetFactory.ts';
import { createAuthoritativeMatch } from '../src/sim/authoritativeMatch.ts';
import { createDedicatedWorldCollision } from './dedicatedWorldCollision.ts';
import { SIM_DT } from '../src/sim/movement.ts';
import { matchRulesetFor } from '../src/sim/matchRuleset.ts';

const [mapId, seedArg, control] = process.argv.slice(2);
const seed = Number(seedArg);
const SPECS = ['m1a1_abrams_hc', 't90am', 'leo2_improved', 'm551_sheridan', 'strv103b'];
const world = createDedicatedWorldCollision(mapId);
const players = Array.from({ length: 10 }, (_, i) => ({
  id: `bot-${i}`, specId: SPECS[(i + seed) % SPECS.length], team: i < 5 ? 'alpha' : 'bravo', bot: true,
}));
const rules = matchRulesetFor('sword_tanks'), law = rules.stranded;
const ruleset = control === 'nostrand' ? { ...rules, stranded: undefined } : rules;
const match = createAuthoritativeMatch({ mapId, gameMode: 'sword_tanks', seed, countdownS: 0, worldCollision: world, players, ruleset });
match.onMatchReady();
if (control === 'control') {
  for (const bot of match.entities) {
    const update = bot.aiCtl.update.bind(bot.aiCtl);
    bot.aiCtl.update = (...args) => { const sword = bot.modeSword; bot.modeSword = null; try { update(...args); } finally { bot.modeSword = sword; } };
  }
}
const inputs = new Map();
const out = { mapId, seed, control: control ?? null, endedS: 0, result: null, reason: null, strikes: 0, clashes: 0, kills: {}, firstMeetS: null,
  maxStrandS: 0, strandedHull: null, ringouts: 0, ringoutMiscredits: [] };
/** Each live hull's best reach and since when (the law, measured apart); each hull's last blow (blade or ram) and when. */
const reach = new Map(), lastBlow = new Map();
const blow = (victim, by, atS) => { if (victim && by && victim !== by) lastBlow.set(victim, { by, atS }); };
/** Two enemies this close (centre to centre) have met: the sword drive's run-in is under way (game/botSword.ts). */
const MEET_M = 30;
const hitters = new Set();
const limitTicks = 460 * 60; // the 420 s clock and the ending's hold
let tick = 0;
for (; tick < limitTicks && !match.result; tick++) {
  match.step({ dt: SIM_DT, inputs });
  for (const event of match.eventsForViewer('bot-0')) {
    const nowS = tick / 60;
    if (event.type === 'tank_blade') { out.strikes++; hitters.add(event.attackerId); blow(event.targetId, event.attackerId, nowS); }
    else if (event.type === 'tank_clash') out.clashes++;
    else if (event.type === 'tank_ram') {
      if (event.damageB > 0) blow(event.bId, event.aId, nowS);
      if (event.damageA > 0) blow(event.aId, event.bId, nowS);
    } else if (event.type === 'tank_destroyed') {
      out.kills[event.cause] = (out.kills[event.cause] ?? 0) + 1;
      reach.delete(event.id);
      if (event.cause === 'ringout') {
        out.ringouts++;
        const last = lastBlow.get(event.id);
        // the last striker, its blow at most the law's wait, a look and the ring-out window before the scuttle
        if (!last || last.by !== event.killerId || nowS - last.atS > law.afterS + 1 + law.ringoutS) {
          out.ringoutMiscredits.push(`${event.id} by ${event.killerId} (last ${last ? `${last.by} at ${last.atS.toFixed(1)}` : 'none'}, now ${nowS.toFixed(1)})`);
        }
      }
      lastBlow.delete(event.id);
    }
  }
  match.afterEventBroadcast();
  if (tick % 60 === 0) {
    const nowS = tick / 60;
    for (const hull of match.entities) {
      if (hull.combat.destroyed || hull.modeActive === false) { reach.delete(hull.id); continue; }
      let near = Infinity;
      for (const other of match.entities) {
        if (other.team === hull.team || other.combat.destroyed || other.modeActive === false) continue;
        near = Math.min(near, hull.state.pos.distanceTo(other.state.pos));
      }
      if (!Number.isFinite(near)) continue;
      const track = reach.get(hull.id);
      if (!track || near <= law.contactM || near <= track.bestM - law.gainM) { reach.set(hull.id, { bestM: near, sinceS: nowS }); continue; }
      if (nowS - track.sinceS > out.maxStrandS) { out.maxStrandS = nowS - track.sinceS; out.strandedHull = `${hull.id} at ${nowS}s`; }
    }
  }
  if (out.firstMeetS === null && tick % 6 === 0) {
    const live = match.entities.filter((entity) => !entity.combat.destroyed);
    for (const a of live) for (const b of live) if (a.team === 'alpha' && b.team === 'bravo' && a.state.pos.distanceTo(b.state.pos) < MEET_M) out.firstMeetS = +(tick / 60).toFixed(1);
  }
}
out.endedS = +(tick / 60).toFixed(1);
out.result = match.result ?? null;
out.reason = match.resultReason ?? null;
out.missed = match.entities.filter((entity) => !hitters.has(entity.id)).map((entity) => `${entity.id}:${entity.specId}`);
console.log(JSON.stringify(out));
