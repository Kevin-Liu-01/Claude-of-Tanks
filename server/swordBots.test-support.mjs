// swordBots.test-support — one whole Sword Tanks match of ten bots on the authority (sword-tanks-281), run in its own
// process by swordBots.selftest (a bot run after another world build in the same process diverges: one clean process a
// match). Prints one JSON line: how the match ended, the strikes, clashes and kills by cause, and which tanks never
// landed a strike. Usage: node server/swordBots.test-support.mjs <map> <seed> [control]
// `control` hides the blade from the bots' brains (the movement still lays it): the melee layer (game/botSword.ts) off.
import '../src/vehicles/fleetFactory.ts';
import { createAuthoritativeMatch } from '../src/sim/authoritativeMatch.ts';
import { createDedicatedWorldCollision } from './dedicatedWorldCollision.ts';
import { SIM_DT } from '../src/sim/movement.ts';

const [mapId, seedArg, control] = process.argv.slice(2);
const seed = Number(seedArg);
const SPECS = ['m1a1_abrams_hc', 't90am', 'leo2_improved', 'm551_sheridan', 'strv103b'];
const world = createDedicatedWorldCollision(mapId);
const players = Array.from({ length: 10 }, (_, i) => ({
  id: `bot-${i}`, specId: SPECS[(i + seed) % SPECS.length], team: i < 5 ? 'alpha' : 'bravo', bot: true,
}));
const match = createAuthoritativeMatch({ mapId, gameMode: 'sword_tanks', seed, countdownS: 0, worldCollision: world, players });
match.onMatchReady();
if (control === 'control') {
  for (const bot of match.entities) {
    const update = bot.aiCtl.update.bind(bot.aiCtl);
    bot.aiCtl.update = (...args) => { const sword = bot.modeSword; bot.modeSword = null; try { update(...args); } finally { bot.modeSword = sword; } };
  }
}
const inputs = new Map();
const out = { mapId, seed, control: control === 'control', endedS: 0, result: null, reason: null, strikes: 0, clashes: 0, kills: {}, firstMeetS: null };
/** Two enemies this close (centre to centre) have met: the sword drive's run-in is under way (game/botSword.ts). */
const MEET_M = 30;
const hitters = new Set();
const limitTicks = 460 * 60; // the 420 s clock and the ending's hold
let tick = 0;
for (; tick < limitTicks && !match.result; tick++) {
  match.step({ dt: SIM_DT, inputs });
  for (const event of match.eventsForViewer('bot-0')) {
    if (event.type === 'tank_blade') { out.strikes++; hitters.add(event.attackerId); }
    else if (event.type === 'tank_clash') out.clashes++;
    else if (event.type === 'tank_destroyed') out.kills[event.cause] = (out.kills[event.cause] ?? 0) + 1;
  }
  match.afterEventBroadcast();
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
