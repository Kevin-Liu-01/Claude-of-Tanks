import assert from 'node:assert/strict';
import { killPresentation } from './killPresentation.ts';
import { battleMapArt, shotAccuracy } from './battleReportMedia.ts';
const base={victimId:'e',killerId:'me',playerId:'me',killerTeam:'allies',victimTeam:'enemy'};
assert.equal(killPresentation(base).relation,'you');
assert.equal(killPresentation({victimId:'enemy'}).relation,null,'no player identity must not imply your kill');
assert.equal(killPresentation({...base,cause:'ammorack',drone:true}).icon,'ammoRack');
assert.equal(killPresentation({...base,drone:true}).icon,'modeDrone');
assert.equal(killPresentation({...base,cause:'ram'}).icon,'killRam');
// (sword-tanks-281) a blade's kill reads as the blade's, never as a shot
{const blade=killPresentation({...base,cause:'blade'});assert.equal(blade.cause,'blade');assert.notEqual(blade.label,killPresentation(base).label,'the blade is named');}
assert.equal(killPresentation({...base,victimTeam:'allies'}).relation,'friendly');
assert.equal(killPresentation({...base,victimId:'me'}).relation,'self');
assert.equal(killPresentation({...base,killerId:'e',victimId:'me'}).relation,'victim');
assert.equal(battleMapArt('winter'),'/maps/winter.webp');
assert.equal(battleMapArt('winter',true),'/maps/thumbs/winter.webp');
for(const id of ['missing','__proto__','constructor','\" onclick=bad','Glacier Pass',null])assert.equal(battleMapArt(id),null);
assert.equal(shotAccuracy(5,10),50);assert.equal(shotAccuracy(203,100),100);
assert.equal(shotAccuracy(1,0),0);assert.equal(shotAccuracy(NaN,2),0);
console.log('killPresentation: causes, relationships, safe map art, legacy accuracy bounds PASS');
