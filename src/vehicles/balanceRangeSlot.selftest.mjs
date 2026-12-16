// ifv-balance-286 (Kevin 12-14, "Yes, fire like bots"): the balance range fires the slot a bot's probe would
// (balanceSimulation.ts rangeShellSlot, built on the bots' own probe rules in sim/botProbeRules.ts; aiProbeSlot.selftest.mjs
// holds those to the bots' inline code). Until 286 it fired slot 0 whatever it was, so an IFV met an MBT with its 35 mm cannon and never its
// missile. On fixed pairs and seeds: the Raiju fires its missile at the PL-01's front, where its cannon cannot get
// through, and mostly its cannon at a thin M113 FSV. The control fixes the Raiju's slot at 0 (the range
// before 286, which stays reachable through aShellSlot): it must never fire the missile.
import assert from 'node:assert/strict';
import { rangeShellSlot, runBalanceDuel } from './balanceSimulation.ts';
import { TANK_SPECS } from './specs.ts';

const SEEDS = [101, 211, 307];
const IFV = 'raiju_ifv';
const MBT = 'pl01';
const THIN = 'm113a1_fsv';
const shellSlot = (id, name) => TANK_SPECS[id].gun.shells.findIndex((shell) => shell.name === name);
const MISSILE = TANK_SPECS[IFV].gun.shells.findIndex((shell) => shell.guided);
assert.ok(MISSILE > 0, `${IFV} carries a missile past slot 0`);

/** The Raiju's struck rounds by slot over the seeds and both range ends. */
function raijuHitsBySlot(bId, options = {}) {
  const bySlot = TANK_SPECS[IFV].gun.shells.map(() => 0);
  const results = [];
  for (const seed of SEEDS) {
    for (const swapSides of [false, true]) {
      results.push(runBalanceDuel({ aId: IFV, bId, seed, swapSides, ...options, onShellHit: (hit, shooter) => {
        if (shooter?.specId !== IFV) return;
        const slot = shellSlot(IFV, hit.shellName);
        if (slot >= 0) bySlot[slot]++;
      } }));
    }
  }
  return { bySlot, results };
}

const onMbt = raijuHitsBySlot(MBT);
assert.ok(onMbt.bySlot[MISSILE] >= 3, `the range fires the Raiju's missile at the PL-01's front: ${JSON.stringify(onMbt.bySlot)}`);

const onThin = raijuHitsBySlot(THIN);
// a bot fires a ready missile while its cannon reloads, and its cannon while the missile reloads (sim/botProbeRules.ts probeReadsSlot),
// so both targets draw both rounds in a duel; the cannon carries the duel on the thin one
assert.ok(onThin.bySlot[0] >= 2 * onThin.bySlot[MISSILE],
  `the range fires the Raiju's cannon first at a thin M113: ${JSON.stringify(onThin.bySlot)}`);

/** The slot the range's probe picks with every slot loaded and ready, read on the duel's first struck round. */
function readyChoice(bId) {
  let choice = null;
  runBalanceDuel({ aId: IFV, bId, seed: SEEDS[0], onShellHit: (_hit, shooter, target) => {
    if (choice != null || !shooter || !target || shooter === target) return;
    const raiju = shooter.specId === IFV ? shooter : target;
    const other = raiju === shooter ? target : shooter;
    const channels = raiju.spec.gun.shells.map((_, slot) => raiju.combat.reloadChannels?.[slot] ?? raiju.combat.reload);
    const held = channels.map((channel) => channel?.t);
    for (const channel of channels) if (channel) channel.t = 0;
    choice = rangeShellSlot(raiju, other);
    channels.forEach((channel, i) => { if (channel) channel.t = held[i]; });
  } });
  return choice;
}
const readyOnMbt = readyChoice(MBT);
const readyOnThin = readyChoice(THIN);
assert.equal(readyOnMbt, MISSILE, `all slots ready, the probe picks the missile for the PL-01's front (got ${readyOnMbt})`);
assert.equal(readyOnThin, 0, `all slots ready, the probe picks the cannon for the M113 (got ${readyOnThin})`);

const fixedOnMbt = raijuHitsBySlot(MBT, { aShellSlot: 0, bShellSlot: 0 });
assert.equal(fixedOnMbt.bySlot[MISSILE], 0, `control: slot 0 fixed never fires the missile: ${JSON.stringify(fixedOnMbt.bySlot)}`);
assert.ok(fixedOnMbt.bySlot[0] > 0, `control: slot 0 fixed fires the cannon: ${JSON.stringify(fixedOnMbt.bySlot)}`);

const first = runBalanceDuel({ aId: IFV, bId: MBT, seed: 101 });
assert.deepEqual(runBalanceDuel({ aId: IFV, bId: MBT, seed: 101 }), first, 'a probing duel reproduces exactly');

const wins = (r) => r.results.filter((x) => x.winnerId === IFV).length;
console.log(`balanceRangeSlot.selftest: ${IFV} hits by slot v ${MBT} ${JSON.stringify(onMbt.bySlot)} (wins ${wins(onMbt)}/6), `
  + `v ${THIN} ${JSON.stringify(onThin.bySlot)}; all ready, the probe picks slot ${readyOnMbt} v ${MBT}, ${readyOnThin} v ${THIN}; slot-0 control v ${MBT} ${JSON.stringify(fixedOnMbt.bySlot)} (wins ${wins(fixedOnMbt)}/6)`);
