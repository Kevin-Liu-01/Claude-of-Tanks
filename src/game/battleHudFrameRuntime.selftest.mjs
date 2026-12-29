import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PerspectiveCamera, Vector3 } from 'three';

import { createBattleHudFrameRuntime } from './battleHudFrameRuntime.ts';

const player = {
  id: 'player', team: 'alpha', state: {},
  combat: { shellSlot: 1 },
  visual: { root: { visible: true } },
  spec: { gun: { shells: ['ap', 'heat'] } },
  // where this fixture's gun-centre ray starts (the stub below reads it, as the real one reads the gun's muzzle)
  muzzleAt: new Vector3(5, 2, 7),
};
const rayCalls = [];
const enemy = {
  id: 'enemy', team: 'bravo', state: {}, combat: { destroyed: false },
  visual: { root: { visible: true } },
};
const hiddenEnemy = {
  id: 'hidden', team: 'bravo', state: {}, combat: { destroyed: false },
  visual: { root: { visible: false } },
};
const ally = {
  id: 'ally', team: 'alpha', state: {}, combat: { destroyed: false },
  visual: { root: { visible: true } },
};
const game = {
  phase: 'battle', timeS: 12, player,
  tanks: [player, enemy, hiddenEnemy, ally], tankById: new Map(), shells: [{ id: 1 }],
  spotting: {
    isSpotted: (id, team, receiver) => id === 'enemy' && team === player.team && receiver === player,
    getConcealment: (entity, timeS) => ({ id: entity.id, timeS }),
  },
};
const camera = new PerspectiveCamera();
camera.userData.scoped = true;
const rig = { mode: 'SNIPER' };
const hudFrames = [];
const damageFrames = [];
const overlayFrames = [];
let overlayHides = 0;
let aimUpdates = 0;
let wallMs = 400;
const killcam = {
  active: false,
  isActive() { return this.active; },
  spectate: { active: false, targetId: null },
};
const runtime = createBattleHudFrameRuntime({
  game,
  camera,
  rig,
  input: {
    getSettings: () => ({ armorAimOverlay: true }),
    getBinding: () => 'KeyF',
    labelFor: () => 'F',
    getPadBinding: () => null,
    padLabelFor: () => 'LB',
    padActive: () => false,
    bindingsRevision: () => 1,
  },
  aimController: {
    update: () => { aimUpdates += 1; },
    raycast: () => null,
    gunCenterRay: (tank, aimPoint, outOrigin) => { rayCalls.push({ tank, aimPoint }); outOrigin.copy(tank.muzzleAt); return 1; },
    muzzlePathBlockDist: () => null,
  },
  armorAimOverlay: {
    update: (frame) => overlayFrames.push(frame),
    hide: () => { overlayHides += 1; },
  },
  killcam,
  pingMs: () => 73,
  getHud: () => ({ update: (frame) => hudFrames.push(frame) }),
  getDamagePanel: () => ({ update: (combat) => damageFrames.push(combat) }),
  now: () => wallMs,
});

const stableFrame = runtime.frameInfo;
runtime.update(true, false);
assert.equal(runtime.frameInfo, stableFrame, 'the HUD frame record is retained');
assert.equal(hudFrames.length, 1);
assert.equal(hudFrames[0].player, player);
assert.equal(hudFrames[0].mode, 'sniper');
assert.equal(hudFrames[0].pingMs, 73);
assert.equal(hudFrames[0].selfRightKeyLabel, 'F');
assert.equal(hudFrames[0].keyCaps?.shell1, 'F', 'the frame carries every key cap (game/battleKeyCaps.ts)');
// (273) the frame's roster is the hulls on the field, in a list of its own (sim/hullField.ts; this fixture parks none)
assert.deepEqual(hudFrames[0].rosterTanks, game.tanks);
assert.deepEqual(hudFrames[0].tanks, game.tanks);
assert.deepEqual(hudFrames[0].spotting.player, { id: 'player', timeS: 12 });
assert.equal(hudFrames[0].spotting.isSpotted('enemy'), true);
assert.equal(aimUpdates, 1);
assert.equal(damageFrames[0], player.combat);
assert.deepEqual(overlayFrames[0].targets, [enemy], 'only visible opponents reach armor inspection');
assert.equal(overlayFrames[0].shellSpec, 'heat');
assert.equal(overlayFrames[0].nowMs, 400);
// (274 fix; Kevin: "the armour shading actually changes depending on how you angle right rn not working") the paint judges
// from the reticle's own muzzle: the gun-centre ray's origin for the local player, laid on the frame's aim point. It was
// handed a scratch nothing wrote, so every line ran from the world origin and the shooter's place never counted
assert.equal(rayCalls.at(-1).tank, player, 'the paint\'s muzzle comes from the local player\'s gun-centre ray');
assert.equal(rayCalls.at(-1).aimPoint, runtime.frameInfo.aim.point, 'laid on the reticle\'s aim point');
assert.deepEqual(overlayFrames[0].muzzle.toArray(), [5, 2, 7], 'the overlay judges from the player\'s muzzle, not the origin');
player.muzzleAt.set(-40, 3, 120);
runtime.update(true, false);
assert.deepEqual(overlayFrames.at(-1).muzzle.toArray(), [-40, 3, 120], 'and follows the player as they move round the target');
camera.userData.scoped = false;
const raysWhenScoped = rayCalls.length;
runtime.update(true, false);
assert.equal(rayCalls.length, raysWhenScoped, 'out of scope the paint traces nothing (it is hidden)');
camera.userData.scoped = true;
player.muzzleAt.set(5, 2, 7);
hudFrames.length = 1;
aimUpdates = 1;

runtime.redrawFrozen();
assert.equal(hudFrames.length, 2, 'capture mode can redraw the retained frame');

const observer = { id: 'observer', team: 'alpha', state: {}, combat: { destroyed: false } };
game.player = null;
game.tankById.set('observer', observer);
killcam.spectate = { active: true, targetId: 'observer' };
runtime.update(true, false);
assert.equal(runtime.frameInfo.player, observer, 'a spectator follows the killcam target from the presentation registry');
assert.equal(aimUpdates, 1, 'spectators do not run local gun aim');
assert.equal(overlayHides, 1, 'spectators cannot reveal plate inspection');
assert.equal(damageFrames.at(-1), observer.combat);

killcam.active = true;
runtime.update(true, false);
assert.equal(hudFrames.length, 3, 'live replay activation suppresses the HUD transaction');
assert.equal(overlayHides, 2);

game.tanks = [enemy];
game.shells = [];
runtime.reset();
assert.equal(runtime.frameInfo.player, null);
assert.deepEqual(runtime.frameInfo.tanks, game.tanks);
assert.equal(runtime.frameInfo.shells, game.shells);

// Names/counts use the full announcement; targeting and world UI remain spotted-only.
killcam.active = false;
killcam.spectate.active = false;
game.player = player;
game.rosterTanks = [player, enemy, hiddenEnemy, ally];
game.tanks = [player, enemy, ally];
runtime.update(true, false);
assert.deepEqual(runtime.frameInfo.rosterTanks, game.rosterTanks);
assert.deepEqual(runtime.frameInfo.tanks, game.tanks);
assert.equal(runtime.frameInfo.spotting.isSpotted('hidden'), false);
assert.deepEqual(overlayFrames.at(-1).targets, [enemy]);
game.rosterTanks = undefined;
runtime.reset();
assert.deepEqual(runtime.frameInfo.rosterTanks, game.tanks, 'solo restores the ordinary complete roster');
// (273) a hull off the field (modeActive false: a training scene's parked hull) is in neither list, nor the armour paint's
// targets, and back in all of them once its cue brings it on (sim/hullField.ts)
enemy.modeActive = false;
runtime.update(true, false);
assert.ok(!runtime.frameInfo.tanks.includes(enemy) && !runtime.frameInfo.rosterTanks.includes(enemy), 'a parked hull is in neither list');
assert.ok(!overlayFrames.at(-1).targets.includes(enemy), 'nor the armour paint\'s targets');
enemy.modeActive = true;
runtime.update(true, false);
assert.ok(runtime.frameInfo.tanks.includes(enemy) && runtime.frameInfo.rosterTanks.includes(enemy), 'back in both after its cue');
delete enemy.modeActive;

// A converted local player must use infected intel, not the original faction.
player.team='bravo';
game.spotting.isSpotted=(id,team,receiver)=>id==='ally' && team==='bravo' && receiver===player;
runtime.update(true,false);
assert.equal(runtime.frameInfo.spotting.isSpotted('ally'),true);
assert.equal(runtime.frameInfo.spotting.isSpotted('hidden'),false,'conversion never exposes unspotted enemies');
player.team='alpha';

assert.throws(() => createBattleHudFrameRuntime({}), /requires every presentation port/);

const mainSource = await readFile(new URL('../main.ts', import.meta.url), 'utf8');
const mainFrameSource = await readFile(new URL('../app/mainFrameRuntime.ts', import.meta.url), 'utf8');
assert.doesNotMatch(mainSource, /const frameInfo\s*=\s*\{/,
  'main must not rebuild the mutable HUD frame');
assert.doesNotMatch(mainSource, /const armorScopeTargets\s*=\s*\[/,
  'main must not own scoped opponent filtering');
assert.match(mainSource, /createMainFrameRuntime\(/,
  'the composition root delegates through the typed frame owner');
assert.match(mainFrameSource, /battleHudFrame\.update\(frame\.inBattle, frame\.killcamActive, rounds, /,
  'the frame owner delegates one HUD transaction');

console.log('battleHudFrameRuntime.selftest: all assertions passed');
