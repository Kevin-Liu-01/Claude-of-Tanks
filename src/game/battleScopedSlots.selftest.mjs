// battleScopedSlots.selftest.mjs (roster-growth-279, Main 2026-11-28): module slots that hold a battle's objects end with
// the battle's scope (game/battleScope.ts), not with the next battle's write. The class: a slot a battle writes and the
// next battle overwrites, so the Garage between them keeps the last battle's world casters and hulls. Heap snapshots at
// the Garage found the lighting's near-vehicle selection and the static shadow cache's caster lists holding them.
//
// Pins: deferOncePerBattle registers a release on the live scope once per scope (nothing outside a battle), so every exit
// path (Leave, report, room return, rematch, a dev still) runs it; and the list of slots that end this way, each row's
// module routing its release through deferOncePerBattle and calling it where it writes. Every deferOncePerBattle in src
// has a row (a slot added the old way has this list to join). Control: lighting without the call fails its row.
// Not a general static census: the slots are the ones found, listed.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deferOncePerBattle, endBattleScope, openBattleScope } from './battleScope.ts';

const root = fileURLToPath(new URL('../..', import.meta.url));
const read = (rel) => readFileSync(join(root, rel), 'utf8');

// ---- deferOncePerBattle: once per scope, none outside a battle, again in the next ----
{
  let released = 0;
  const atWrite = deferOncePerBattle(() => { released++; });
  endBattleScope('test-reset');
  atWrite(); atWrite();
  assert.equal(released, 0, 'outside a battle: nothing registered, nothing run');
  openBattleScope('test-battle-1');
  atWrite(); atWrite(); atWrite();
  assert.equal(released, 0, 'nothing runs while the battle lives');
  endBattleScope('test-garage');
  assert.equal(released, 1, 'the battle\'s end runs the release once, however often the slot was written');
  atWrite();
  assert.equal(released, 1, 'the Garage registers nothing');
  openBattleScope('test-battle-2');
  atWrite();
  openBattleScope('test-rematch'); // a battle written over a battle: the old scope ends first
  assert.equal(released, 2, 'a rematch ends the old battle\'s scope, so the slot is released');
  atWrite();
  endBattleScope('test-leave');
  assert.equal(released, 3, 'and the rematch\'s own end releases it again');
}

// ---- the slots that end with the battle's scope ----
/** Each row: the module, its slot, the release that runs at the scope's end, and the write path that calls it. */
const SCOPE_OWNED = [
  {
    module: 'src/engine/lighting.ts',
    slot: 'the near-vehicle selection and merged casters (nearVehicleShadowDetail.ts) and the static shadow cache\'s cover '
      + 'and promoted casters (shadowStaticCache.ts)',
    release: /const releaseCastersWithBattle = deferOncePerBattle\(\(\) => \{\s*nearVehiclePolicy\.release\(\);\s*staticShadowCache\?\.releaseCasters\(\);\s*\}\);/,
    write: /staticShadowCache\?\.beginFrame\(\{[\s\S]{0,200}?\}\);\s*releaseCastersWithBattle\(\);\s*\}/,
  },
];
const rowFails = (row, text) => [!row.release.test(text) && 'release', !row.write.test(text) && 'write'].filter(Boolean);
for (const row of SCOPE_OWNED) assert.deepEqual(rowFails(row, read(row.module)), [], `${row.module}: ${row.slot}`);
// every deferOncePerBattle user in src has a row
const sources = readdirSync(join(root, 'src'), { recursive: true }).map(String)
  .filter((file) => file.endsWith('.ts') && !file.endsWith('.d.ts')).map((file) => `src/${file.split('\\').join('/')}`);
const users = sources.filter((path) => path !== 'src/game/battleScope.ts' && read(path).includes('deferOncePerBattle('));
assert.deepEqual(users.sort(), SCOPE_OWNED.map((row) => row.module).sort(), 'every deferOncePerBattle user is a listed slot');
// control: lighting with the write's call removed (the slot back to the next battle's overwrite) fails its row
{
  const row = SCOPE_OWNED[0];
  const reverted = read(row.module).replace(/\n\s*releaseCastersWithBattle\(\);/, '');
  assert.deepEqual(rowFails(row, reverted), ['write'], 'control: without the call the lighting row fails');
}

console.log(`battleScopedSlots.selftest: deferOncePerBattle releases once per battle on every exit (none outside one); ${SCOPE_OWNED.length} `
  + 'module slot(s) listed as scope-owned, each routed and called; every user listed; the reverted lighting call fails');
