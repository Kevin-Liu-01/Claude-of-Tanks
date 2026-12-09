// swordBots.test-support — one whole Sword Tanks match of ten bots on the authority (sword-tanks-281), run in its own
// process by swordBots.selftest (a bot run after another world build in the same process diverges: one clean process a
// match). Prints one JSON line: how the match ended, the moves, strikes, clashes, parries and kills by cause, and which tanks never
// landed a strike, the longest any live hull stayed stranded and every ring-out's credit. Usage:
// node server/swordBots.test-support.mjs <map> <seed> [control|nostrand|nostreak]
// `control` hides the blade from the bots' brains (the movement still lays it): the melee layer (game/botSword.ts) off.
// `nostrand` plays the mode without its stranded rule (MatchRuleset.stranded): the stranding it removes.
// `nostreak` plays the hit streak at no damage (SwordRules.streak.step 0): its control for the time to kill (rule 18).
// (sword-combos-283 rule 18) Each blade kill's time to kill (the victim's first blade strike taken, since it was last at
// full health, to its end) and the killer's streak at the killing blow (the event's raw count); and every move by name.
// The stranding is measured here on the law's own terms, apart from the mode's tracker (sim/strandTracker.ts): once a
// second whether some live enemy stands within the law's dropM above (or anywhere below) the hull; stranded since the last
// second one did. The law's wedge clause (a bot that has not moved wedgeM from where its spell began) reads positions at
// its own looks, so it is read from the mode's record (its checkpoint's strand tracks, once a second): no track older than
// the wait and a look.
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
const ruleset = control === 'nostrand' ? { ...rules, stranded: undefined }
  : control === 'nostreak' ? { ...rules, sword: { ...rules.sword, streak: { ...rules.sword.streak, step: 0 } } } : rules;
const match = createAuthoritativeMatch({ mapId, gameMode: 'sword_tanks', seed, countdownS: 0, worldCollision: world, players, ruleset });
match.onMatchReady();
if (control === 'control') {
  for (const bot of match.entities) {
    const update = bot.aiCtl.update.bind(bot.aiCtl);
    bot.aiCtl.update = (...args) => { const sword = bot.modeSword; bot.modeSword = null; try { update(...args); } finally { bot.modeSword = sword; } };
  }
}
const inputs = new Map();
const out = { mapId, seed, control: control ?? null, endedS: 0, result: null, reason: null, strikes: 0, clashes: 0, parries: 0, moves: 0, kills: {}, firstMeetS: null,
  maxStrandS: 0, strandedHull: null, maxWedgeS: 0, wedgedHull: null, ringouts: 0, ringoutMiscredits: [],
  bladeKills: [], moveNames: {}, winner: null };
/** Each hull's first blade strike taken since it was last at full health (s), and the last blade strike on it. */
const firstCut = new Map(), lastCut = new Map();
/** Each live hull's wedge spell measured here (no enemy within the law's wedgeClearM, not wedgeM from where it began):
 *  sampled on whole seconds, so it reads a spell longer than the mode's own looks may (the control's measure). */
const wedge = new Map();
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
    if (event.type === 'tank_blade') {
      out.strikes++; hitters.add(event.attackerId); blow(event.targetId, event.attackerId, nowS);
      if (!firstCut.has(event.targetId)) firstCut.set(event.targetId, nowS);
      lastCut.set(event.targetId, { by: event.attackerId, streak: event.streak ?? 0, move: event.move ?? null });
    }
    else if (event.type === 'tank_clash') out.clashes++;
    else if (event.type === 'tank_parry') out.parries++;
    else if (event.type === 'tank_move') { out.moves++; const name = `${event.stance}/${event.move}`; out.moveNames[name] = (out.moveNames[name] ?? 0) + 1; }
    else if (event.type === 'tank_ram') {
      if (event.damageB > 0) blow(event.bId, event.aId, nowS);
      if (event.damageA > 0) blow(event.aId, event.bId, nowS);
    } else if (event.type === 'tank_destroyed') {
      out.kills[event.cause] = (out.kills[event.cause] ?? 0) + 1;
      const cut = lastCut.get(event.id);
      if (event.cause === 'blade' && cut && firstCut.has(event.id)) {
        out.bladeKills.push({ ttkS: +(nowS - firstCut.get(event.id)).toFixed(2), streak: cut.streak, move: cut.move });
      }
      firstCut.delete(event.id); lastCut.delete(event.id);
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
      if (hull.combat.destroyed || hull.modeActive === false) { reach.delete(hull.id); wedge.delete(hull.id); continue; }
      if (hull.combat.hp >= hull.combat.maxHp) firstCut.delete(hull.id);
      let enemies = 0, level = false, pressed = false;
      for (const other of match.entities) {
        if (other.team === hull.team || other.combat.destroyed || other.modeActive === false) continue;
        enemies++;
        if (other.state.pos.y - hull.state.pos.y <= law.dropM) level = true;
        if (hull.state.pos.distanceTo(other.state.pos) <= law.wedgeClearM) pressed = true;
      }
      if (!enemies) continue;
      const w = wedge.get(hull.id), p = hull.state.pos;
      if (!w || pressed || Math.hypot(p.x - w.x, p.z - w.z) >= law.wedgeM) wedge.set(hull.id, { sinceS: nowS, x: p.x, z: p.z });
      else if (nowS - w.sinceS > out.maxWedgeS) { out.maxWedgeS = nowS - w.sinceS; out.wedgedHull = `${hull.id} at ${nowS}s`; }
      const track = reach.get(hull.id);
      if (!track || level) { reach.set(hull.id, { sinceS: nowS }); continue; }
      if (nowS - track.sinceS > out.maxStrandS) { out.maxStrandS = nowS - track.sinceS; out.strandedHull = `${hull.id} at ${nowS}s`; }
    }
  }
  if (tick % 60 === 0 && law && ruleset.stranded) {
    // the mode's own record: a hull it tracks whose spell began longer ago than the wait and a look
    const nowS = tick / 60;
    for (const [id, , sinceS] of match.modeController.captureCheckpoint(nowS).strand?.track ?? []) {
      const hull = match.entityById.get(id);
      if (!hull || hull.combat.destroyed) continue;
      if (nowS - sinceS > out.maxStrandS) { out.maxStrandS = +(nowS - sinceS).toFixed(1); out.strandedHull = `${id} at ${nowS}s (the mode's record)`; }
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
out.winner = typeof out.result === 'object' && out.result ? (out.result.winner ?? out.result.team ?? null) : out.result;
out.missed = match.entities.filter((entity) => !hitters.has(entity.id)).map((entity) => `${entity.id}:${entity.specId}`);
console.log(JSON.stringify(out));
