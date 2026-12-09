// swordBots.selftest — the bots play Sword Tanks to a finish (sword-tanks-281, the design's registered pass rule 3: "bots
// play to a finish (score or clock) on 4 or more seeds, with every tank landing a hit and no round decided by no contact").
//
// Four whole matches of ten bots (five a side: an MBT, a T-90, a Leopard 2, a Sheridan and the Strv 103B casemate,
// rotated by seed) on four maps' real terrain, each in its own process (server/swordBots.test-support.mjs). Each must end
// with a verdict (the score or the 420 s clock), the sides must meet (two enemies within 30 m) within 15 s of the start
// (Main's ruling 2: deployments ~200 m apart), every tank must land a strike, and the blade, not the ram, must be how
// the fight is won (more blade kills than ram kills: rams score too). The control hides the blade from the bots' brains
// (the melee layer, game/botSword.ts, off; the movement still lays the blade): the same match lands no strike, so the
// layer is what fights (under a tenth of the strikes: a hunter that runs into a blade's sweep still meets it).
//
// The stranded rule (Main's rulings 1-3, registered before measuring): no hull stays stranded past MatchRuleset.stranded's
// wait and a look (measured here on the law's terms, apart from the mode's tracker), every ring-out credits the hull's last
// striker (blade or ram), and its control (the same Cliffbridge match without the rule) strands a hull past the wait.
// That a ring-out's credit is read at all is forced, not hoped for, by src/sim/swordRingoutCredit.selftest.mjs (a scripted
// blow and stranding, with its window control). Until 283 this receipt asserted a ring-out on its four seeds: a lottery
// (12 seeds each: 4 ring-outs at 3d8cc0b34b, 8 at dbff40ac3e, all on Cliffbridge, 0 on these four at dbff40ac3e), retired
// by Main's ruling on 2026-12-08.
// Measured when written (2026-12-02): strikes 48-74, clashes 58-153, blade kills 9-14 to ram kills 2-4, every tank a
// striker on all four; the control 1 strike to 48. Before the layer (the gun's engagement) the bots stood 100-200 m off.
// sword-combos-283: the bots press moves (game/botSword.ts swordFight) and every seed must show a parry, which a viewer
// receives (the control strips the layer: no press, so no strike at all).
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { matchRulesetFor } from '../src/sim/matchRuleset.ts';

const run = promisify(execFile);
const RUNNER = fileURLToPath(new URL('./swordBots.test-support.mjs', import.meta.url));
const SEEDS = [['verdant', 1], ['steppe', 2], ['alpine', 3], ['cliffbridge', 4]];
const MEET_BY_S = 15;
const match = async (mapId, seed, control = '') => {
  const { stdout } = await run(process.execPath, [RUNNER, mapId, String(seed), ...(control ? [control] : [])],
    { maxBuffer: 1 << 20 });
  return JSON.parse(stdout.trim().split('\n').at(-1));
};
const law = matchRulesetFor('sword_tanks').stranded;
const results = await Promise.all([...SEEDS.map(([mapId, seed]) => match(mapId, seed)), match('alpine', 3, 'control'),
  match('cliffbridge', 4, 'nostrand')]);
const unstranded = results.pop();
const control = results.pop();
for (const r of results) {
  const tag = `${r.mapId}/${r.seed}`;
  assert.ok(r.result && r.reason && r.endedS <= 440, `${tag}: the match ends with a verdict by the clock or the score (${r.result}, ${r.reason}, ${r.endedS} s)`);
  assert.ok(r.strikes > 0, `${tag}: blades strike (${r.strikes})`);
  assert.deepEqual(r.missed, [], `${tag}: every tank lands a strike`);
  // (Main's ruling 2: deployments ~200 m apart, sim/swordDeployment.selftest.mjs) the sides meet within about 15 s
  assert.ok(r.firstMeetS !== null && r.firstMeetS <= MEET_BY_S, `${tag}: the sides meet within ${MEET_BY_S} s (${r.firstMeetS} s)`);
  // (Main's ruling 1-3, registered before measuring) no hull stays stranded past the rule's wait and a look; every
  // ring-out is the last striker's
  assert.ok(r.maxStrandS <= law.afterS + 1, `${tag}: no hull stays stranded past ${law.afterS + 1} s (${r.maxStrandS} s, ${r.strandedHull})`);
  assert.deepEqual(r.ringoutMiscredits, [], `${tag}: every ring-out credits the last striker`);
  // (sword-combos-283) the bots play moves, and a guard parries: seen by a viewer (the viewer filter once dropped every
  // tank_parry: it names its hulls attackerId and defenderId)
  assert.ok(r.moves > r.strikes, `${tag}: the strikes are moves' (${r.moves} moves, ${r.strikes} strikes)`);
  assert.ok(r.parries > 0, `${tag}: a guard parries, and a viewer sees it (${r.parries})`);
  const blade = r.kills.blade ?? 0, ram = r.kills.ram ?? 0;
  assert.ok(blade > ram, `${tag}: the blade wins the fight, not the ram (${blade} blade kills, ${ram} ram kills)`);
  console.log(`swordBots: ${tag} ${r.result} by ${r.reason} at ${r.endedS} s; met at ${r.firstMeetS} s; stranded at most ${r.maxStrandS} s; ${r.ringouts} ring-outs; ${r.moves} moves, ${r.strikes} strikes, ${r.clashes} clashes, ${r.parries} parries, kills ${JSON.stringify(r.kills)}`);
}
// the stranded rule's control: without it the same Cliffbridge match strands a hull past the rule's wait
// (a drop the runner's own law reads; a wedge its own whole-second sampling reads, longer than the mode's looks may)
const controlS = Math.max(unstranded.maxStrandS, unstranded.maxWedgeS);
assert.ok(controlS > law.afterS + 1, `control: without the stranded rule Cliffbridge strands a hull past ${law.afterS + 1} s `
  + `(dropped ${unstranded.maxStrandS} s, ${unstranded.strandedHull}; wedged ${unstranded.maxWedgeS} s, ${unstranded.wedgedHull})`);
const alpine = results.find((r) => r.mapId === 'alpine');
assert.ok(control.strikes * 10 < alpine.strikes,
  `control: with the melee layer off the same match lands under a tenth of the strikes (${control.strikes} of ${alpine.strikes})`);
console.log('swordBots.selftest: four seeds play Sword Tanks to a verdict, every tank strikes, blades outkill rams; control: no layer, a tenth of the strikes');
