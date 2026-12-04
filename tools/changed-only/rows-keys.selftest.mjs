// The rows key mode (arch-30, steps.mjs `keys: 'rows'`) on a fixture fleet whose rows come from rows-child.mjs itself:
// a step that builds no tank is keyed on its declared rows (a projection where it names one), the spec rows, the roster
// and its tool's closure through the shared core, never on the builders. First-party tooling: Kevin B. Liu.
//
// Pass rules, written before measuring (~/cot-lanes/arch-governance/r30/PASS-RULES.md R1-R12):
// R1  a plateFits-only or eraPlates-only edit of a1's anatomy row marks the rows step on no id (its projection omits them)
// R2  a turretRing edit of a1 marks it on a1 and a2 (a2's spec chain holds a1), not b1
// R3  a builder-only edit (profiles/alpha.ts) marks it on no id, and the builder steps on a1 and a2
// R4  a crew row edited outside the chain marks crew on that id alone, and no other step (crew is rowReadsOnly)
// R5  an edit of a core file in the rows tool's closure marks it on every id; of a core file outside it, on none
// R6  control: with the rows step's rowTables emptied (the tool alone), R2's edit marks nothing: the judge fails it
// R7  a tool importing a function, a namespace or a default from an entry is refused (keyed with its builders, the reason
//     naming file and name); a side-effect import and a listed data name pass
// R8  refused too: reaching a table its rowReads do not name, reaching a group file, no spec rows
// R9  `keys` joins the step definition (a step without it keeps its old string)
// R10 the projected row keeps the table's convention: a reordered omitted field moves nothing, a reordered kept field does
// R11 a rowReadsOnly table keys only the steps naming it
// R12 rekeyManifest leaves a rows step whose old formula keyed its builders due on every id, carries the rest, never throws
// R16 (follow-up) a file a core module only names (a source model that exists nowhere) is no input of a rows step, as it
//     is none of the core's; control: one the rows tool itself names stays its input (a tool may read what it names)
import assert from 'node:assert/strict';
import { rmSync } from 'node:fs';
import { computeState, emptyManifest, KEYS_279, readRows, recordStep, refreshComponents, rekeyManifest, resolveChanged } from './fingerprint.mjs';
import { SPEC_COMBAT, SPEC_REST, stepDefinition } from './steps.mjs';
import { anatomyRows, crewRows, crewTool as crewToolText, fixtureConfig, rowsFixture, table } from './rows-fixture.test-support.mjs';

// The fixture fleet (rows-fixture.test-support.mjs): alpha builds a1 and a2 (a2 a variant of a1), beta builds b1. The
// anatomy step builds tanks; the crew step reads the anatomy rows (without plateFits and eraPlates), the spec combat
// leaves and the layout, and builds nothing; the marking step builds tanks.
const fixture = rowsFixture({ name: 'cot-rows-keys' });
const { root, cacheDir, put, read, steps, tableModule } = fixture;
const crewTool = (head = '') => crewToolText({ head });
const env = { ...process.env, NODE_OPTIONS: '--max-old-space-size=4096' };
const state = ({ stepList = steps(), cfg = null } = {}) => computeState({ root, steps: stepList, env, cacheDir,
  config: cfg ?? fixtureConfig(root), rows: readRows(root, env, tableModule) });
const config = fixtureConfig(root);
const changed = (result) => Object.fromEntries(Object.entries(result).map(([name, entry]) => [name, `${entry.mode}:${entry.ids.join(',')}`]));
function bootstrap(current) {
  const manifest = emptyManifest();
  for (const name of Object.keys(current.steps)) {
    recordStep(manifest, name, null, Object.fromEntries(current.ids.map((id) => [id, current.inKey(name, id)])), current);
  }
  return refreshComponents(manifest, current);
}

// The fixture decomposes, and the crew step holds the rows mode.
const s0 = state();
assert.deepEqual(s0.globalReasons, [], 'the fixture fleet decomposes');
assert.deepEqual([s0.steps.crew.keys, s0.steps.crew.rowsRefused, s0.steps.anatomy.keys], ['rows', [], 'builder'], 'crew is keyed on its rows');
assert.deepEqual(s0.steps.crew.rowTables, ['anatomy!omit=eraPlates,plateFits', SPEC_COMBAT, SPEC_REST], 'its rows are its rowReads and the spec rest');
assert.ok(s0.steps.crew.toolFiles.includes('src/vehicles/layout.ts') && !s0.steps.crew.toolFiles.includes('src/vehicles/decor.ts'),
  "tool' walks the core the tool imports, no further");
assert.deepEqual(s0.chainOf('a2'), ['a1', 'a2'], 'a2 is built on a1');
const m0 = bootstrap(s0);
assert.deepEqual(changed(resolveChanged(s0, m0)), { anatomy: 'none:', crew: 'none:', marking: 'none:' }, 'nothing moved, nothing is due');

const edit = (rel, text, run) => { const before = read(rel); put(rel, text); try { return run(); } finally { put(rel, before); } };
const after = (rel, text) => edit(rel, text, () => changed(resolveChanged(state(), m0)));

// R1: the omitted fields
const r1 = after('src/vehicles/anatomy.generated.ts', table('ANATOMY', anatomyRows({ plateFits: [9] })));
assert.equal(r1.crew, 'none:', 'R1: a plateFits edit marks the crew step on no id');
assert.equal(r1.anatomy, 'ids:a1,a2', 'R1: the builder-keyed anatomy step: a1 (output edited) and a2 (its chain reads a1\'s row)');
assert.equal(after('src/vehicles/anatomy.generated.ts', table('ANATOMY', anatomyRows({ eraPlates: [] }))).crew, 'none:', 'R1: eraPlates too');
const whole = steps({ crew: { rowReads: ['anatomy', SPEC_COMBAT] } }), mWhole = bootstrap(state({ stepList: whole }));
assert.equal(edit('src/vehicles/anatomy.generated.ts', table('ANATOMY', anatomyRows({ plateFits: [9] })), () => changed(resolveChanged(state({ stepList: whole }), mWhole)).crew),
  'ids:a1,a2', 'R1 control: reading the whole anatomy row, the plateFits edit marks crew on a1 and a2');
// R2: a kept field, through the spec chain
const r2 = after('src/vehicles/anatomy.generated.ts', table('ANATOMY', anatomyRows({ turretRing: 1.9 })));
assert.equal(r2.crew, 'ids:a1,a2', 'R2: a turretRing edit of a1 marks crew on a1 and a2, not b1');
// R3: a builder-only edit
const r3 = after('src/vehicles/profiles/alpha.ts', 'export const ALPHA = { a1: 2, a2: 2 };\n');
assert.deepEqual(r3, { anatomy: 'ids:a1,a2', crew: 'none:', marking: 'ids:a1,a2' }, 'R3: a builder edit marks the builder steps, never crew');
// R4 and R11: crew is rowReadsOnly
assert.ok(!s0.buildReadTables.includes('crew') && s0.buildReadTables.includes('aux'), 'R11: crew is out of the build-read set');
assert.ok(!s0.steps.marking.rowTables.includes('crew') && s0.steps.marking.rowTables.includes('aux'), 'R11: a step that does not name it keys none of its rows');
const r4 = after('src/vehicles/crew.generated.ts', table('CREW', crewRows({ seats: [0.11] })));
assert.deepEqual(r4, { anatomy: 'none:', crew: 'ids:a1', marking: 'none:' }, 'R4: a seat edit marks crew on a1 (output edited) and no other step');
const naming = steps(); naming[2].rowReads = ['crew'];
const s11 = state({ stepList: naming });
assert.ok(s11.steps.marking.rowTables.includes('crew'), 'R11: a step naming it keys its rows');
assert.equal(edit('src/vehicles/crew.generated.ts', table('CREW', crewRows({ seats: [0.11] })),
  () => changed(resolveChanged(state({ stepList: naming }), bootstrap(s11)))).marking, 'ids:a1,a2', 'R11: and is marked by them (a2 through its chain)');
// R5: the core in tool', and the core outside it
assert.equal(after('src/vehicles/layout.ts', 'export const LAYOUT = { seatPitch: 0.95 };\n').crew, 'all:a1,a2,b1', "R5: a core file in tool' marks every id");
const r5 = after('src/vehicles/decor.ts', 'export const DECOR = { stowage: 2 };\n');
assert.deepEqual(r5, { anatomy: 'all:a1,a2,b1', crew: 'none:', marking: 'all:a1,a2,b1' }, "R5: a core file outside tool' marks no crew id");
// R6: control, the key reduced to the tool alone
const blind = () => { const s = state(); s.steps.crew.rowTables = []; return s; };
const mBlind = bootstrap(blind());
assert.equal(edit('src/vehicles/anatomy.generated.ts', table('ANATOMY', anatomyRows({ turretRing: 1.9 })), () => changed(resolveChanged(blind(), mBlind)).crew),
  'none:', 'R6 control: keyed on the tool alone, the turretRing edit marks nothing (R2 bites)');

// R7: what the tool may import from an entry
const refused = (head, body = null) => {
  const text = body ?? crewTool(head);
  return edit('tools/gen-crew.mjs', text, () => { const s = state(); return [s.steps.crew.keys, s.steps.crew.rowsRefused]; });
};
const [k7, why7] = refused("import { specLabel } from '../src/vehicles/specs.ts';");
assert.equal(k7, 'builder', 'R7: a function from an entry refuses the rows mode');
assert.ok(why7.some((line) => line.includes('specLabel') && line.includes('tools/gen-crew.mjs') && line.includes('src/vehicles/specs.ts')), `R7: the reason names it: ${why7}`);
const specLabelTool = crewTool("import { specLabel } from '../src/vehicles/specs.ts';");
assert.equal(edit('tools/gen-crew.mjs', specLabelTool, () => { const m = bootstrap(state());
  return edit('src/vehicles/profiles/alpha.ts', 'export const ALPHA = { a1: 3, a2: 3 };\n', () => changed(resolveChanged(state(), m)).crew); }),
'ids:a1,a2', 'R7: refused, the step is keyed with its builders (a builder edit marks it)');
assert.match(refused("import * as specs from '../src/vehicles/specs.ts';")[1].join(' '), /namespace import/, 'R7: a namespace import is refused');
assert.match(refused("import SPECS from '../src/vehicles/specs.ts';")[1].join(' '), /default import/, 'R7: a default import is refused');
assert.match(refused("const specs = await import('../src/vehicles/specs.ts');")[1].join(' '), /import\(\) used other than/, 'R7: a held import() is refused');
assert.deepEqual(refused("const { TANK_SPECS } = await import('../src/vehicles/specs.ts');\nawait import('../src/vehicles/fleetRegistration.ts');"),
  ['rows', []], 'R7: a destructured listed name and a side-effect import() pass');
assert.match(refused("export { specLabel } from '../src/vehicles/specs.ts';")[1].join(' '), /re-export/, 'R7: a re-export is refused');
// R8: tables, groups, spec rows
assert.match(refused("import { AUX } from '../src/vehicles/aux.generated.ts';")[1].join(' '), /table aux/, 'R8: an unnamed table is refused');
assert.match(refused("import { ALPHA } from '../src/vehicles/profiles/alpha.ts';")[1].join(' '), /builder group files \(src\/vehicles\/profiles\/alpha\.ts\)/,
  'R8: a group file is refused');
const unbalanced = state({ cfg: { ...config, balance: null } });
assert.deepEqual([unbalanced.steps.crew.keys, unbalanced.steps.crew.rowsRefused.some((line) => line.startsWith('no spec rows'))], ['builder', true],
  'R8: with the balance pass in the core the spec rows are absent: refused');
assert.match(state({ stepList: steps({ crew: { keys: 'row' } }) }).steps.crew.reasons.join(' '), /not a key mode/, 'an unknown mode fails closed');

// R16: what the core only names
const MISSING = 'public/models/community-candidates/missing_source.glb';
assert.ok(s0.partition.core.includes('src/vehicles/layout.ts') && !s0.partition.core.includes(MISSING), 'setup: the core names the model and keys it not');
assert.ok(!s0.steps.crew.toolFiles.includes(MISSING), `R16: a model the core only names is no input of the rows step (${s0.steps.crew.toolFiles.filter((file) => file.endsWith('.glb'))})`);
assert.ok(edit('tools/gen-crew.mjs', crewTool(`const SOURCE = '${MISSING}';`), () => state().steps.crew.toolFiles.includes(MISSING)),
  'R16 control: a model the rows tool itself names is its input');

// R9: the step definition
const plain = { ...steps()[1], keys: undefined };
delete plain.keys;
assert.ok(!stepDefinition(plain).includes('"keys"'), 'R9: a step without keys keeps its definition string');
assert.notEqual(stepDefinition({ ...plain, keys: 'rows' }), stepDefinition(plain), 'R9: keys joins the definition');

// R10: the projection's convention (insertion order: a reordered kept field moves the row, an omitted one never)
const reorder = (rows) => ({ ...rows, a1: { eraPlates: rows.a1.eraPlates, hull: rows.a1.hull, turretRing: rows.a1.turretRing, plateFits: rows.a1.plateFits } });
const projectedA1 = () => readRows(root, env, tableModule).rows['anatomy!omit=eraPlates,plateFits'].a1;
const p0 = projectedA1();
assert.equal(edit('src/vehicles/anatomy.generated.ts', table('ANATOMY', reorder(anatomyRows())), projectedA1), p0, 'R10: moving omitted fields moves nothing');
assert.notEqual(edit('src/vehicles/anatomy.generated.ts', table('ANATOMY', { ...anatomyRows(), a1: { turretRing: 1.8, hull: 1, plateFits: [1], eraPlates: [2] } }), projectedA1),
  p0, 'R10: a reordered kept field moves the row, as the plain row does (insertion order)');

// R12: rekey under the 279 formula, which keys every step with its builders
const old = state({ cfg: { ...config, pathBlind: KEYS_279.pathBlind, rowsKeys: KEYS_279.rowsKeys } });
assert.equal(old.steps.crew.keys, 'builder', 'the 279 formula keys every step with its builders');
const report = rekeyManifest(bootstrap(old), old, s0);
assert.deepEqual(report.crew, { carried: 0, left: 3, absent: true }, 'R12: the rows step is left due on every id (its bootstrap)');
assert.equal(report.anatomy.left, 0, 'R12: a builder step carries');

rmSync(root, { recursive: true, force: true });
rmSync(cacheDir, { recursive: true, force: true });
console.log('changed-only rows-keys.selftest: PASS (R1 plateFits/eraPlates mark no crew id; R2 turretRing marks a1,a2; R3 a builder edit marks no crew id; '
  + "R4/R11 crew rowReadsOnly; R5 core in tool' marks all, outside none; R6 control bites; R7/R8 refusals fall back to builder keys; R9 definition; "
  + 'R10 projection convention; R12 rekey bootstraps the rows step; R16 a model the core only names is no rows input)');
