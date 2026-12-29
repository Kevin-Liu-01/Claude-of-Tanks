// groundDrawOrder.selftest: the terrain's ground draws after every opaque thing of render order 0 and before the overlays'
// 1, though its program has the lowest id; it stays one run with the rock beds; it loses equal-depth ties; nothing else
// under the terrain moves; and the world applies all of it.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { BoxGeometry, Group, LessDepth, LessEqualDepth, Mesh, MeshStandardMaterial } from 'three';
import { programFirstOpaqueSort } from '../engine/opaqueProgramOrder.ts';
import { GROUND_RENDER_ORDER, drawGroundLast } from './groundDrawOrder.ts';

const geometry = new BoxGeometry(), mesh = (material, order = 0) => { const m = new Mesh(geometry, material); m.renderOrder = order; return m; };
const ground = new MeshStandardMaterial(), water = new MeshStandardMaterial(), wall = new MeshStandardMaterial();
ground.userData.groundClock = { value: 0 };
const terrain = new Group(), chunks = new Group(), chunk = [mesh(ground), mesh(ground)], ring = mesh(ground), sheet = mesh(water), cards = mesh([water, wall]);
chunks.add(...chunk); terrain.add(chunks, ring, sheet, cards);
drawGroundLast(terrain);

for (const m of [...chunk, ring]) assert.equal(m.renderOrder, GROUND_RENDER_ORDER, 'the chunks and the ring take the ground\'s place');
assert.equal(ground.depthFunc, LessDepth, 'the ground loses an equal-depth tie');
assert.deepEqual([sheet.renderOrder, cards.renderOrder, water.depthFunc], [0, 0, LessEqualDepth], 'the rest of the terrain keeps its place and its test');

const beds = mesh(ground, GROUND_RENDER_ORDER), walls = [mesh(wall), mesh(wall)], overlay = mesh(water, 1);
const programs = new Map([[ground, 1], [water, 2], [wall, 3]]); // the ground's program links first
const order = [ring, overlay, walls[0], beds, chunk[0], sheet, walls[1], chunk[1]].map((object, id) => ({ id, object, material: object.material,
  materialVariant: 0, groupOrder: 0, renderOrder: object.renderOrder, z: 8 - id })).sort(programFirstOpaqueSort((m) => programs.get(m))).map((item) => item.object);
assert.deepEqual(order.slice(0, 3).map((m) => m.material.uuid), [water.uuid, wall.uuid, wall.uuid], 'what covers the ground draws first');
assert.ok(order.slice(3, 7).every((m) => m.material === ground), 'the ground and the rock beds are one run of one program');
assert.ok(order[7] === overlay, 'an overlay still follows the ground');

const map = readFileSync(new URL('./map.ts', import.meta.url), 'utf8');
assert.match(map, /\n {2}drawGroundLast\(terrain\);\n/, 'the assembled world draws its ground last');
assert.match(map, /mesh\.name = 'rock-beds';\n\s*mesh\.renderOrder = GROUND_RENDER_ORDER;/, 'the rock beds draw with it');
console.log('groundDrawOrder.selftest: the ground and its rock beds draw after render order 0 and before 1 as one run, lose equal-depth ties, and leave the rest of the terrain alone');
