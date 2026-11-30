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

// ---- the slots keyed by a world end with that world (the coordinator's onReleased, main.ts): not the battle's scope,
// since a rematch on a kept world keeps them; every world release (the Garage's, a budget eviction, a retired build) ----
const WORLD_OWNED = [
  { slot: 'the fx runtime\'s world-keyed caches (effects.ts releaseWorld)', call: 'fxRuntimeAccess.current?.releaseWorld(world);' },
  { slot: 'the drawn ground\'s dug overlay (liveHeightFieldProxy.ts releaseDugGround)', call: 'releaseDugGround(hfDug);' },
  { slot: 'the wheels\' standable records and query (vehicleGroundSampler.ts releaseWorld)', call: 'groundSampler.releaseWorld();' },
  { slot: 'every HUD\'s line-of-sight height field (hud.ts heightFieldRef, hudWorldRelease.ts)', call: 'releaseWorldHeightField(world.heightField);' },
];
// and the world runtime's own: the minimap install keyed by the world (minimapAssetRuntime.ts), forgotten on release
assert.match(read('src/world/worldActivationRuntime.ts'), /onReleased: \(world\) => \{\s*minimapAssets\.forget\(world\);/,
  'the minimap\'s installed world is forgotten on the world runtime\'s onReleased');
const onReleased = (text) => /onReleased: \(world\) => \{([\s\S]*?)\n {4}\},/.exec(text)?.[1] ?? '';
const worldMissing = (text) => WORLD_OWNED.filter((row) => !onReleased(text).includes(row.call)).map((row) => row.call);
assert.deepEqual(worldMissing(read('src/main.ts')), [], 'every world-owned slot is released on the coordinator\'s onReleased');
// control: the ground sampler's release removed fails its row
assert.deepEqual(worldMissing(read('src/main.ts').replace('groundSampler.releaseWorld();', '')), ['groundSampler.releaseWorld();'],
  'control: a world-owned release removed is named');

// ---- the slots a module's own reset() ends: fx.resetAll runs on every path a battle ends by (the Garage return's
// resetBattleTank, a solo or room battle's start, a dev still's set-up, the Studio's scene load), so the reset owns them ----
const RESET_OWNED = [
  // (roster-growth-280) reset() ends an open stage through endStage(): its placement, material resolver and depth materials
  // (structureDebris.selftest.mjs proves each ref unreachable after it, with a control per ref)
  { module: 'src/fx/structureDebris.ts', slot: 'the last stage\'s material resolver and depth materials (endStage)',
    call: 'ends here too (endStage)\n      endStage();' }, // reset's own call: commit() calls endStage() first in the file
  { module: 'src/fx/structureHanging.ts', slot: 'the floors\' memo of the last structure swept (floorSeam, floorLines)',
    call: 'floorSeam = null;' },
  { module: 'src/fx/fractureStages.ts', slot: 'its hanging sweep\'s state (builds by seam, the floors\' memo)', call: 'hangingSweep.reset();' },
];
const resetBody = (text) => /\n {4}reset\(\) \{([\s\S]*?)\n {4}\},/.exec(text)?.[1] ?? '';
const resetMissing = (row, text) => !resetBody(text).includes(row.call);
for (const row of RESET_OWNED) assert.equal(resetMissing(row, read(row.module)), false, `${row.module}: reset() releases ${row.slot}`);
// control: each release removed from its reset fails its row
for (const row of RESET_OWNED) {
  assert.equal(resetMissing(row, read(row.module).replace(row.call, '')), true, `control: ${row.module} without its release fails`);
}
// and the owner: every battle end runs fx.resetAll (the Garage return resets the battle's fx before its phase write)
assert.match(read('src/game/garageReturnRuntime.ts'), /presentation\.resetBattleTank\(\);[\s\S]*?transitionAppPhase\(game, 'garage'/,
  'the Garage return resets the battle\'s fx before it writes the Garage phase');
assert.match(read('src/game/garageTankLifecycle.ts'), /export function resetBattleTankForGarage\([\s\S]*?fx\.resetAll\(\);/,
  'the battle tank\'s reset is the fx runtime\'s resetAll');

console.log(`battleScopedSlots.selftest: deferOncePerBattle releases once per battle on every exit (none outside one); ${SCOPE_OWNED.length} `
  + `module slot(s) scope-owned, each routed and called, every user listed; ${WORLD_OWNED.length} world-owned slot(s) released on `
  + `onReleased; ${RESET_OWNED.length} reset-owned fx slot(s); the reverted lighting call and every removed release fail`);
