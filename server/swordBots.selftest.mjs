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
// Measured when written (2026-12-02): strikes 48-74, clashes 58-153, blade kills 9-14 to ram kills 2-4, every tank a
// striker on all four; the control 1 strike to 48. Before the layer (the gun's engagement) the bots stood 100-200 m off.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const run = promisify(execFile);
const RUNNER = fileURLToPath(new URL('./swordBots.test-support.mjs', import.meta.url));
const SEEDS = [['verdant', 1], ['steppe', 2], ['alpine', 3], ['cliffbridge', 4]];
const MEET_BY_S = 15;
const match = async (mapId, seed, control = '') => {
  const { stdout } = await run(process.execPath, [RUNNER, mapId, String(seed), ...(control ? [control] : [])],
    { maxBuffer: 1 << 20 });
  return JSON.parse(stdout.trim().split('\n').at(-1));
};
const results = await Promise.all([...SEEDS.map(([mapId, seed]) => match(mapId, seed)), match('alpine', 3, 'control')]);
const control = results.pop();
for (const r of results) {
  const tag = `${r.mapId}/${r.seed}`;
  assert.ok(r.result && r.reason && r.endedS <= 440, `${tag}: the match ends with a verdict by the clock or the score (${r.result}, ${r.reason}, ${r.endedS} s)`);
  assert.ok(r.strikes > 0, `${tag}: blades strike (${r.strikes})`);
  assert.deepEqual(r.missed, [], `${tag}: every tank lands a strike`);
  // (Main's ruling 2: deployments ~200 m apart, sim/swordDeployment.selftest.mjs) the sides meet within about 15 s
  assert.ok(r.firstMeetS !== null && r.firstMeetS <= MEET_BY_S, `${tag}: the sides meet within ${MEET_BY_S} s (${r.firstMeetS} s)`);
  const blade = r.kills.blade ?? 0, ram = r.kills.ram ?? 0;
  assert.ok(blade > ram, `${tag}: the blade wins the fight, not the ram (${blade} blade kills, ${ram} ram kills)`);
  console.log(`swordBots: ${tag} ${r.result} by ${r.reason} at ${r.endedS} s; met at ${r.firstMeetS} s; ${r.strikes} strikes, ${r.clashes} clashes, kills ${JSON.stringify(r.kills)}`);
}
const alpine = results.find((r) => r.mapId === 'alpine');
assert.ok(control.strikes * 10 < alpine.strikes,
  `control: with the melee layer off the same match lands under a tenth of the strikes (${control.strikes} of ${alpine.strikes})`);
console.log('swordBots.selftest: four seeds play Sword Tanks to a verdict, every tank strikes, blades outkill rams; control: no layer, a tenth of the strikes');
