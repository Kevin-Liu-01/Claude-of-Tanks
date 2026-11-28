// Receipt for worldPositionGlsl (ruinspires-gpu-step-279): the one GLSL chain that carries a point to world space, in
// three's order (batching, instancing, model), and a census of every hand-built world position left in src.
//
// The class: the props grime hook built its world position as modelMatrix * instanceMatrix * p and left batchingMatrix
// out, so a fracture body drawn by a BatchedMesh laid its grime at its geometry's own origin (the drawn A/B: 7.7k px in
// flight, none once settled at identity matrices). A hook on a material a BatchedMesh draws runs worldPositionGlsl; any
// other site that multiplies by modelMatrix or instanceMatrix by hand is a row below with its count and the reason it
// needs no batch step. A new site, one more or fewer in a listed file, a row whose file has none, and a row that says
// "batching-aware" over a file with no USE_BATCHING branch all fail; each failure has a planted control here.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { worldPositionGlsl } from './worldPositionGlsl.ts';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const SNIPPET = 'src/engine/worldPositionGlsl.ts';
// a hand-built step toward world space: a multiply by the object's or the instance's matrix, or the object's matrix
// taken whole into a variable (structureMask's `mat4 sw = modelMatrix;`)
const SITE = /modelMatrix\s*\*|instanceMatrix\s*\*|=\s*modelMatrix\s*;/g;

// kind: 'batching' = the file's hooks carry their own USE_BATCHING branch (checked: the file has one); 'unbatched' = no
// BatchedMesh draws the material (the reason says what does); 'baked' = a BatchedMesh draws it with USE_BATCHING undefined
const UNBATCHED_SKY = 'the sky, cloud and horizon passes: plain meshes of their own';
export const LEDGER = Object.freeze({
  'src/engine/lodShadowFade.ts': { n: 2, kind: 'batching', why: 'the shadow fade carries batchingMatrix itself (vehicle batches)' },
  'src/engine/thermalVehicles.ts': { n: 2, kind: 'batching', why: 'the thermal view carries batchingMatrix itself (vehicle batches)' },
  'src/fx/structureMask.ts': { n: 1, kind: 'batching', why: 'the structure mask composes modelMatrix * batchingMatrix * instanceMatrix itself' },
  'src/game/juggernautVisual.ts': { n: 2, kind: 'batching', why: 'the shield carries batchingMatrix itself' },
  'src/vehicles/materials.ts': { n: 6, kind: 'batching', why: 'the hull hooks carry batchingMatrix themselves (tankFactoryCore batches)' },
  'src/engine/sky.ts': { n: 2, kind: 'unbatched', why: UNBATCHED_SKY },
  'src/engine/volumetricClouds.ts': { n: 1, kind: 'unbatched', why: UNBATCHED_SKY },
  'src/world/horizonFarRange.ts': { n: 1, kind: 'unbatched', why: UNBATCHED_SKY },
  'src/world/horizonPanorama.ts': { n: 1, kind: 'unbatched', why: UNBATCHED_SKY },
  'src/world/horizonVista.ts': { n: 3, kind: 'unbatched', why: 'the vista: plain and instanced meshes' },
  'src/world/frontlineAtmosphere.ts': { n: 1, kind: 'unbatched', why: 'the frontline haze: instanced sprites' },
  'src/world/terrain.ts': { n: 3, kind: 'unbatched', why: 'the terrain: its own chunk meshes' },
  'src/world/shallowWater.ts': { n: 2, kind: 'unbatched', why: 'the water: plain meshes' },
  'src/world/trackMarks.ts': { n: 1, kind: 'unbatched', why: 'the track marks: a ribbon mesh' },
  'src/world/wireMaterial.ts': { n: 1, kind: 'unbatched', why: 'the wires: plain meshes' },
  'src/world/vegetation.ts': { n: 10, kind: 'unbatched', why: 'trees, crowns and grass: instanced meshes' },
  'src/world/crownShadowDapple.ts': { n: 2, kind: 'unbatched', why: 'the crowns\' shadow dapple: instanced crowns (lodShadowFade carries batching)' },
  'src/world/treeImpostors.ts': { n: 2, kind: 'unbatched', why: 'the tree impostors: instanced cards' },
  'src/world/tallGrass.ts': { n: 3, kind: 'unbatched', why: 'the tall grass: instanced tufts' },
  'src/world/groundLitter.ts': { n: 2, kind: 'unbatched', why: 'the ground litter: instanced pieces' },
  'src/world/maps/vehicleFarForm.ts': { n: 2, kind: 'unbatched', why: 'the far vehicle forms: instanced pools' },
  'src/vehicles/farHullDraw.ts': { n: 1, kind: 'unbatched', why: 'the far hulls: one mesh with a part-matrix table' },
  'src/fx/droneModel.ts': { n: 1, kind: 'unbatched', why: 'the drones: instanced rotors' },
  'src/fx/missileBodies.ts': { n: 2, kind: 'unbatched', why: 'the missiles: instanced bodies' },
  'src/game/killcam.ts': { n: 3, kind: 'unbatched', why: 'the killcam: its own plain and instanced draws' },
  'src/ui/garageEnvironmentKit.ts': { n: 1, kind: 'unbatched', why: 'the garage backdrop: plain meshes' },
  'src/ui/garageSea.ts': { n: 1, kind: 'unbatched', why: 'the garage sea: a plain mesh' },
  'src/ui/garageGrimeProgram.ts': { n: 2, kind: 'baked', why: 'the garage dressing batches undefine USE_BATCHING over baked vertices (garageDressingOptimization.ts)' },
});

/** The census over a map of repository path -> source text; every list empty is a pass. */
export function census(files, ledger = LEDGER) {
  const unlisted = [], miscounted = [], stale = [], unchecked = [];
  for (const [file, text] of files) {
    if (file === SNIPPET) continue;
    const n = (text.match(SITE) ?? []).length;
    const row = ledger[file];
    if (!row) { if (n) unlisted.push(`${file} (${n})`); continue; }
    if (n === 0) stale.push(file);
    else if (n !== row.n) miscounted.push(`${file}: ${n}, the row says ${row.n}`);
    if (row.kind === 'batching' && !text.includes('USE_BATCHING')) unchecked.push(file);
    if (row.kind === 'baked' && !/#undef USE_BATCHING/.test([...files.values()].join('\n'))) unchecked.push(file);
  }
  for (const file of Object.keys(ledger)) if (!files.has(file)) stale.push(file);
  return { unlisted, miscounted, stale, unchecked };
}
const clean = (r) => !r.unlisted.length && !r.miscounted.length && !r.stale.length && !r.unchecked.length;

// ---- the snippet: three's order, each step under its define
{
  const s = worldPositionGlsl('p');
  const iB = s.indexOf('#ifdef USE_BATCHING'), iI = s.indexOf('#ifdef USE_INSTANCING'), iM = s.indexOf('p = modelMatrix * p;');
  assert.ok(iB >= 0 && iI > iB && iM > iI, 'batching, then instancing, then model');
  assert.match(s, /p = batchingMatrix \* p;/);
  assert.match(s, /p = instanceMatrix \* p;/);
  assert.equal((s.match(/#endif/g) ?? []).length, 2, 'each step closes its define');
  assert.doesNotMatch(s, /mat3/, 'no normal unless asked');
  const n = worldPositionGlsl('w', { normal: 'nn' });
  assert.match(n, /nn = mat3\( batchingMatrix \) \* nn;/);
  assert.match(n, /nn = mat3\( instanceMatrix \) \* nn;/);
  assert.doesNotMatch(n, /mat3\( modelMatrix \)/, 'the normal\'s model step is the caller\'s');
  assert.doesNotMatch(worldPositionGlsl('q', { model: false }), /modelMatrix/, 'model: false stops in the object\'s space');
  const e = worldPositionGlsl('q', { early: true });
  assert.match(e, /q = getBatchingMatrix\( getIndirectIndex\( gl_DrawID \) \) \* q;/, 'early: the pars function');
  assert.doesNotMatch(e, /batchingMatrix \*/, 'early: never main\'s local');
}

// ---- the census on src
function walk(dir, out) {
  for (const ent of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, ent.name);
    if (ent.isDirectory()) walk(p, out);
    else if (ent.name.endsWith('.ts') && !ent.name.includes('.selftest.')) out.set(relative(ROOT, p).split('\\').join('/'), readFileSync(p, 'utf8'));
  }
  return out;
}
const src = walk(join(ROOT, 'src'), new Map());
const real = census(src);
assert.ok(clean(real), `hand-built world positions outside worldPositionGlsl: ${JSON.stringify(real, null, 1)}`);
// the hooks the lane moved onto it run it
const users = ['src/world/props.ts', 'src/world/maps/clutterKit.ts', 'src/world/mudWallShader.ts', 'src/world/stoneWallShader.ts', 'src/world/rockDressing.ts'];
for (const f of users) assert.match(src.get(f) ?? '', /worldPositionGlsl\(/, `${f} runs worldPositionGlsl`);

// ---- planted controls: each failure the census claims, made to happen
const plant = (edit) => { const m = new Map(src); edit(m); return census(m); };
// a new hook that builds its world position by hand
{
  const r = plant((m) => m.set('src/world/plantedHook.ts', 'shader.vertexShader += `vec4 w = modelMatrix * instanceMatrix * vec4(p, 1.0);`;'));
  assert.deepEqual(r.unlisted, ['src/world/plantedHook.ts (2)'], 'a new hand-built site fails');
}
// the reverted grime hook (the bug this lane found) back in props.ts
{
  const r = plant((m) => m.set('src/world/props.ts', m.get('src/world/props.ts') + '\n  gw = instanceMatrix * gw;\n  vGrimeW = (modelMatrix * gw).xyz;\n'));
  assert.deepEqual(r.unlisted, ['src/world/props.ts (2)'], 'the batching-less grime hook fails');
}
// the structure mask's whole-matrix form, unlisted
{
  const r = plant((m) => m.set('src/world/plantedMask.ts', 'mat4 sw = modelMatrix;'));
  assert.deepEqual(r.unlisted, ['src/world/plantedMask.ts (1)'], 'a whole-matrix site fails');
}
// one site more in a listed file
{
  const r = plant((m) => m.set('src/world/vegetation.ts', m.get('src/world/vegetation.ts') + '\nvec4 x = modelMatrix * y;'));
  assert.deepEqual(r.miscounted, ['src/world/vegetation.ts: 11, the row says 10'], 'an extra site in a listed file fails');
}
// a row whose file has none left, and a row whose file is gone
{
  const r = plant((m) => m.set('src/ui/garageSea.ts', '// the sea moved'));
  assert.deepEqual(r.stale, ['src/ui/garageSea.ts'], 'a row over a file with no site fails');
  const g = plant((m) => m.delete('src/engine/sky.ts'));
  assert.deepEqual(g.stale, ['src/engine/sky.ts'], 'a row over a missing file fails');
}
// a "batching-aware" row over a file that lost its batch branch
{
  const r = plant((m) => m.set('src/engine/lodShadowFade.ts', m.get('src/engine/lodShadowFade.ts').split('USE_BATCHING').join('USE_NOTHING')));
  assert.deepEqual(r.unchecked, ['src/engine/lodShadowFade.ts'], 'a batching row without USE_BATCHING fails');
}

const sites = Object.values(LEDGER).reduce((n, r) => n + r.n, 0);
console.log(`worldPositionGlsl: three's order under each define; ${src.size} src files, ${users.length} hooks on it, ${Object.keys(LEDGER).length} ledger files (${sites} sites) with their reasons; 7 planted failures caught`);
