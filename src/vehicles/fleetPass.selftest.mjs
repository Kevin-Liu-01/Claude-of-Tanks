// The fleet pass harness (fleetPass.test-support.mjs) on a scripted factory, no fleet build: one construction per tank
// shared in declared order, synchronous checks before the build's microtasks and async ones after one turn, the
// shared-build guard (pose and mesh bytes), failure isolation with a fresh build for the remaining audits, coverage
// rosters, setup and build failures, and a final error that names every failed audit and tank. fleet-reds-281: an audit
// that fails a tank goes on measuring the rest, and the failing rows are judged against the receipt's named carries
// (tools/fleet-carry.mjs): a new row fails, a carried row that passes now fails, a limited run judges only what it measured.
import assert from 'node:assert/strict';
import { BoxGeometry, Group, Mesh, MeshStandardMaterial, Texture } from 'three';
import { runFleetPass } from './fleetPass.test-support.mjs';

function scriptedFactory() {
  const built = [], disposed = [];
  const createTank = (id, engine, build) => {
    assert.equal(engine, null);
    built.push({ id, build });
    const root = new Group(), turret = new Group(), mesh = new Mesh(new BoxGeometry(1, 1, 1), new MeshStandardMaterial());
    turret.name = 'rig_turret';
    root.add(turret);
    turret.add(mesh);
    mesh.material.map = new Texture();
    mesh.userData.weapon = { owner: 'turret', caliberMm: 12.7 };
    root.userData.receipt = { mesh, cyclic: root.userData };
    // like kf51_evo's builder: a microtask rewrites the merged mesh after createTank returns
    queueMicrotask(() => { mesh.geometry.attributes.uv.array[0] = 0.5; mesh.userData.remapped = true; });
    return { root, mesh, turret, dispose: () => disposed.push(id) };
  };
  return { createTank, built, disposed };
}

const quiet = { log: () => {}, logError: () => {} };
const failureOf = async (pass) => {
  try { await runFleetPass({ ...quiet, ...pass }); } catch (error) { return error; }
  assert.fail(`${pass.name}: expected the pass to fail`);
};

{
  // one build per tank, shared in declared order; sync checks never yield, async checks see the build after one turn
  const factory = scriptedFactory();
  const seen = [];
  const audit = (name, { async = false } = {}) => ({
    name,
    create: () => async
      ? { async check(id, tank) { seen.push([name, id, tank.mesh.userData.remapped === true]); }, finish() { seen.push([name, 'finish']); } }
      : { check(id, tank) { seen.push([name, id, tank.mesh.userData.remapped === true]); }, finish() { seen.push([name, 'finish']); } },
  });
  const result = await runFleetPass({ ...quiet, name: 'order', build: { quality: 'high' }, ids: ['a', 'b'],
    createTank: factory.createTank, audits: [audit('first'), audit('second'), audit('third', { async: true }), audit('fourth')] });
  assert.deepEqual(result, { tanks: 2, builds: 2, carried: 0 });
  assert.deepEqual(factory.built, [{ id: 'a', build: { quality: 'high' } }, { id: 'b', build: { quality: 'high' } }]);
  assert.deepEqual(factory.disposed, ['a', 'b'], 'every build is disposed once');
  assert.deepEqual(seen, [
    ['first', 'a', false], ['second', 'a', false], ['third', 'a', true], ['fourth', 'a', true],
    ['first', 'b', false], ['second', 'b', false], ['third', 'b', true], ['fourth', 'b', true],
    ['first', 'finish'], ['second', 'finish'], ['third', 'finish'], ['fourth', 'finish'],
  ], 'synchronous audits see the build as createTank returned it; the async one and those after it see it after one turn');
}

{
  // the guard: an audit that leaves a pose or mesh bytes changed fails and the next audit gets a fresh build;
  // an audit that restores what it poses passes; the last audit may pose
  const factory = scriptedFactory();
  const received = [];
  const error = await failureOf({ name: 'guard', build: {}, ids: ['a', 'b'], createTank: factory.createTank, audits: [
    { name: 'restores', create: () => ({ check(id, tank) {
      const yaw = tank.turret.rotation.y;
      tank.turret.rotation.y = Math.PI / 2;
      tank.turret.rotation.y = yaw;
    } }) },
    { name: 'poses', create: () => ({ check(id, tank) { if (id === 'a') tank.turret.rotation.y = 0.3; } }) },
    { name: 'paints', create: () => ({ check(id, tank) { received.push([id, tank.turret.rotation.y]); if (id === 'b') tank.mesh.geometry.attributes.position.array[0] += 1; } }) },
    { name: 'last', create: () => ({ check(id, tank) { received.push(['last', id, tank.turret.rotation.y]); tank.turret.rotation.y = 1; } }) },
  ] });
  assert.match(error.message, /^guard: 2 of 4 audits failed$/m);
  assert.match(error.message, /\[poses\] a: a: poses left the shared build changed \(Group\/rig_turret quaternion\.y\)/);
  assert.match(error.message, /\[paints\] b: b: paints left the shared build changed \(mesh geometry, instances or materials\/metadata\)/);
  assert.doesNotMatch(error.message, /\[restores\]|\[last\]/, 'restoring audits and the last audit pass');
  assert.deepEqual(received, [['a', 0], ['last', 'a', 0], ['b', 0], ['last', 'b', 0]],
    'the audits after a guard failure read a fresh build');
  assert.deepEqual(factory.built.map((row) => row.id), ['a', 'a', 'b', 'b'], 'one rebuild after each guard failure');
  assert.deepEqual(factory.disposed, ['a', 'a', 'b', 'b'], 'a discarded build is disposed too');
}

{
  // isolation: a failing audit goes on receiving tanks (every failing row is named) and still finishes; the others go
  // on; its message keeps the values
  const factory = scriptedFactory();
  const calls = { steady: [], flaky: [] };
  const finished = [];
  const error = await failureOf({ name: 'isolation', build: {}, ids: ['a', 'b', 'c'], createTank: factory.createTank, audits: [
    { name: 'flaky', create: () => ({ check(id) { calls.flaky.push(id); assert.equal(id, 'a', `${id}: only a passes`); }, finish() { finished.push('flaky'); } }) },
    { name: 'steady', create: () => ({ check(id) { calls.steady.push(id); }, finish() { finished.push('steady'); } }) },
  ] });
  assert.deepEqual(calls, { flaky: ['a', 'b', 'c'], steady: ['a', 'b', 'c'] }, 'a failure never stops an audit');
  assert.deepEqual(finished, ['flaky', 'steady'], 'finish() runs for every audit whose setup ran');
  assert.match(error.message, /^isolation: 1 of 2 audits failed\n {2}\[flaky\] b: b: only a passes\n/);
  assert.match(error.message, /\n {2}\[flaky\] c: c: only a passes\n/, 'the second failing tank is named too');
  assert.match(error.message, /^ {6}'b' !== 'a'$/m, 'the original assertion values are quoted under the audit line');
}

{
  // coverage rosters, a setup failure, a build failure and a finish failure are each named
  const factory = scriptedFactory();
  const createTank = (id, engine, build) => {
    if (id === 'broken') throw new Error('builder exploded');
    return factory.createTank(id, engine, build);
  };
  const covered = [];
  const error = await failureOf({ name: 'named', build: {}, ids: ['a', 'broken', 'c'], createTank, audits: [
    { name: 'partial', ids: ['broken', 'c'], create: () => ({ check(id) { covered.push(id); } }) },
    { name: 'setupFails', create: () => { throw new Error('generator source drifted'); } },
    { name: 'counts', create: () => ({ check() {}, finish() { assert.fail('fleet floor not reached'); } }) },
  ] });
  assert.deepEqual(covered, ['c'], 'the build failure at "broken" fails every audit pending there; "c" is still measured');
  assert.match(error.message, /^named: 3 of 3 audits failed$/m);
  assert.match(error.message, /\[setupFails\] setup: generator source drifted/);
  assert.match(error.message, /\[partial\] broken: builder exploded/);
  assert.match(error.message, /\[counts\] broken: builder exploded/);
  assert.match(error.message, /\[counts\] fleet: fleet floor not reached/, 'an audit that failed a tank still finishes');
  const roster = [];
  await runFleetPass({ ...quiet, name: 'roster', build: {}, ids: ['a', 'b', 'c'], createTank: factory.createTank, audits: [
    { name: 'some', ids: new Set(['b']), create: () => ({ check(id) { roster.push(id); } }) },
  ] });
  assert.deepEqual(roster, ['b'], 'an audit receives only the ids it covers');
  const finishError = await failureOf({ name: 'finish', build: {}, ids: ['a'], createTank: factory.createTank, audits: [
    { name: 'counts', create: () => ({ check() {}, finish() { assert.fail('fleet floor not reached'); } }) },
  ] });
  assert.match(finishError.message, /\[counts\] fleet: fleet floor not reached/);
  // a finish() error that names its tanks is one row per tank
  const rowsError = await failureOf({ name: 'finish-rows', build: {}, ids: ['a', 'b'], createTank: factory.createTank, audits: [
    { name: 'caps', create: () => ({ check() {}, finish() {
      throw Object.assign(new Error('lint failed'), { rows: [{ id: 'a', message: '2 overlapping groups' }, { id: 'b', message: '1' }] });
    } }) },
  ] });
  assert.match(rowsError.message, /\[caps\] a: a: 2 overlapping groups/);
  assert.match(rowsError.message, /\[caps\] b: b: 1/);
  assert.doesNotMatch(rowsError.message, /\[caps\] fleet/);
  await assert.rejects(runFleetPass({ ...quiet, name: 'dupe', build: {}, ids: ['a'], createTank: factory.createTank, audits: [
    { name: 'x', create: () => ({ check() {} }) }, { name: 'x', create: () => ({ check() {} }) },
  ] }), /dupe: name each fleet audit once/);
  await assert.rejects(runFleetPass({ ...quiet, name: 'nofactory', build: {}, ids: ['a'], audits: [
    { name: 'x', create: () => ({ check() {} }) },
  ] }), /nofactory: pass createTank from tankFactory\.ts/);
}

{
  // the named carries (tools/fleet-carry.mjs): carried rows pass and are counted; a new row fails alone; a carried row that
  // passes now fails ("delete it"); a carried row of an audit the pass no longer runs fails; a limited roster judges only
  // what it measured; a carried setup row covers the audit's tanks it never reached
  const factory = scriptedFactory();
  const row = { birth: '0123456789', class: 'a scripted red', note: 'scripted' };
  const reds = (bad) => ({ name: 'reds', create: () => ({ check(id) { assert.ok(!bad.includes(id), `${id}: red`); } }) });
  const run = (bad, carry, ids = ['a', 'b', 'c']) => runFleetPass({ ...quiet, name: 'carry', build: {}, ids, carry,
    createTank: factory.createTank, audits: [reds(bad)] });
  assert.deepEqual(await run(['b'], { 'reds b': row }), { tanks: 3, builds: 3, carried: 1 }, 'a carried row passes');
  const fresh = await run(['b', 'c'], { 'reds b': row }).catch((error) => error);
  assert.match(fresh.message, /^carry: 1 of 1 audits failed\n {2}\[reds\] c: c: red/, 'the new row fails');
  assert.doesNotMatch(fresh.message, /\[reds\] b/, 'the carried row is not reported as a failure');
  const healed = await run([], { 'reds b': row }).catch((error) => error);
  assert.match(healed.message, /^carry: 1 carried row\(s\) pass now; delete them from docs\/geometry-gate\/fleet-carry\.json\n {2}\[reds\] b: carried, passes now$/);
  const orphan = await run(['b'], { 'reds b': row, 'gone a': row }).catch((error) => error);
  assert.match(orphan.message, /\[gone\] a: no such audit/);
  assert.deepEqual(await run([], { 'reds b': row }, ['a', 'c']), { tanks: 2, builds: 2, carried: 0 },
    'a limited roster never calls an unmeasured carried row healed');
  assert.deepEqual(await runFleetPass({ ...quiet, name: 'carry', build: {}, ids: ['a'], createTank: factory.createTank,
    carry: { 'broken setup': row }, audits: [{ name: 'broken', create: () => { throw new Error('drifted'); } }] }),
  { tanks: 1, builds: 0, carried: 1 }, 'a carried setup row');
  const setupHealed = await runFleetPass({ ...quiet, name: 'carry', build: {}, ids: ['a'], createTank: factory.createTank,
    carry: { 'fixed setup': row }, audits: [{ name: 'fixed', create: () => ({ check() {} }) }] }).catch((error) => error);
  assert.match(setupHealed.message, /\[fixed\] setup: carried, passes now/);
}

{
  // sized rows ratchet (Main 2026-12-02, watertight's leakL rule): a check error's `size` and a finish row's `size` reach
  // the judge; a carried row passes only at its recorded size: grown is a regression, fallen must be lowered, and a size
  // the row does not record (or a recorded size the failure does not measure) fails
  const factory = scriptedFactory();
  const row = (size) => ({ birth: '0123456789', class: 'a scripted sized red', note: 'scripted', ...(size ? { size } : {}) });
  const sized = (sizes) => ({ name: 'sized', create: () => ({ check(id) {
    if (sizes[id] !== undefined) throw Object.assign(new assert.AssertionError({ message: `${id}: ${sizes[id]} groups` }), { size: sizes[id] });
  } }) });
  const run = (sizes, carry) => runFleetPass({ ...quiet, name: 'ratchet', build: {}, ids: ['a', 'b'], carry,
    createTank: factory.createTank, audits: [sized(sizes)] }).catch((error) => error);
  assert.deepEqual(await run({ a: 2 }, { 'sized a': row(2) }), { tanks: 2, builds: 2, carried: 1 }, 'the same size is carried');
  assert.match((await run({ a: 3 }, { 'sized a': row(2) })).message,
    /^ratchet: 1 carried row\(s\) changed size .*\n {2}\[sized\] a: 3 grew past its carried size 2$/m, 'a grown size fails');
  assert.match((await run({ a: 1 }, { 'sized a': row(2) })).message,
    /\[sized\] a: 1 is below its carried size 2: lower its row to 1$/m, 'a fallen size fails until the row is lowered');
  assert.match((await run({ a: 2 }, { 'sized a': row() })).message, /\[sized\] a: its failure measures 2; record "size": 2/);
  const unsized = { name: 'sized', create: () => ({ check(id) { assert.ok(id !== 'a', 'a: red'); } }) };
  assert.match((await runFleetPass({ ...quiet, name: 'ratchet', build: {}, ids: ['a'], carry: { 'sized a': row(2) },
    createTank: factory.createTank, audits: [unsized] }).catch((error) => error)).message,
  /\[sized\] a: its row records size 2, its failure measures none/);
  const finishSized = (size) => ({ name: 'caps', create: () => ({ check() {}, finish() {
    throw Object.assign(new Error('lint failed'), { rows: [{ id: 'b', message: `${size} overlapping groups`, size }] });
  } }) });
  const finishRun = (size, carried) => runFleetPass({ ...quiet, name: 'ratchet', build: {}, ids: ['a', 'b'],
    carry: { 'caps b': row(carried) }, createTank: factory.createTank, audits: [finishSized(size)] }).catch((error) => error);
  assert.equal((await finishRun(2, 2)).carried, 1, "a finish row's size is carried");
  assert.match((await finishRun(3, 2)).message, /\[caps\] b: 3 grew past its carried size 2/, "a finish row's grown size fails");
}

// Formerly invisible mutations must fail the offending audit and rebuild before
// the next reader. Exercise nested/cyclic metadata and actual texture bindings,
// not just a material's UUID or the selected geometry bytes.
for (const [name, mutate, read] of [
  ['color', t => t.mesh.material.color.setHex(0xff0000), t => t.mesh.material.color.getHex()],
  ['roughness', t => { t.mesh.material.roughness = 0.1; }, t => t.mesh.material.roughness],
  ['metalness', t => { t.mesh.material.metalness = 0.9; }, t => t.mesh.material.metalness],
  ['emissive', t => t.mesh.material.emissive.setHex(0x00ff00), t => t.mesh.material.emissive.getHex()],
  ['depth', t => { t.mesh.material.depthWrite = false; }, t => t.mesh.material.depthWrite],
  ['side', t => { t.mesh.material.side = 2; }, t => t.mesh.material.side],
  ['texture', t => { t.mesh.material.map = new Texture(); t.mesh.material.map.name = 'changed'; }, t => t.mesh.material.map.name],
  ['texture-transform', t => { t.mesh.material.map.repeat.x = 2; }, t => t.mesh.material.map.repeat.x],
  ['shader', t => { t.mesh.material.onBeforeCompile = () => 'changed'; }, t => String(t.mesh.material.onBeforeCompile)],
  ['uniform', t => { t.mesh.material.userData.uniform = { value: 4 }; }, t => t.mesh.material.userData.uniform?.value],
  ['weapon-owner', t => { t.mesh.userData.weapon.owner = 'hull'; }, t => t.mesh.userData.weapon.owner],
  ['root-metadata', t => { t.root.userData.receipt.cyclic.damageOwner = 'hull'; }, t => t.root.userData.damageOwner],
  ['geometry-metadata', t => { t.mesh.geometry.userData.shadowSourceTriangles = 1; }, t => t.mesh.geometry.userData.shadowSourceTriangles],
  ['name', t => { t.turret.name = 'rig_hull'; }, t => t.turret.name],
]) {
  const factory = scriptedFactory(), observed = [];
  let expected;
  const error = await failureOf({ name, build: {}, ids: ['a'], createTank: factory.createTank, audits: [
    { name: 'mutates', create: () => ({ check(id, tank) { expected = read(tank); mutate(tank); } }) },
    { name: 'reads', create: () => ({ check(id, tank) { observed.push(read(tank)); } }) },
  ] });
  assert.match(error.message, /\[mutates\].*left the shared build changed/);
  assert.deepEqual(observed, [expected], `${name}: the next audit receives pristine state`);
  assert.equal(factory.built.length, 2, `${name}: the contaminated build is discarded`);
  assert.equal(factory.disposed.length, 2, `${name}: both builds are released`);
}

{
  const factory = scriptedFactory();
  const result = await runFleetPass({ ...quiet, name: 'restored-material', build: {}, ids: ['a'], createTank: factory.createTank,
    audits: [
      { name: 'restores', create: () => ({ check(id, tank) {
        const color = tank.mesh.material.color.clone(), map = tank.mesh.material.map;
        tank.mesh.material.color.setHex(0xff0000); tank.mesh.material.map = new Texture();
        tank.mesh.material.color.copy(color); tank.mesh.material.map = map;
        tank.mesh.userData.weapon.owner = 'hull'; tank.mesh.userData.weapon.owner = 'turret';
      } }) },
      { name: 'reads', create: () => ({ check(id, tank) { assert.equal(tank.mesh.userData.weapon.owner, 'turret'); } }) },
    ] });
  assert.equal(result.builds, 1, 'restoring paint, texture and metadata safely reuses the build');
}

console.log('fleetPass.selftest: shared builds in declared order, the microtask turn, the shared-build guard, isolation, every failing row named, and named carries pass');
