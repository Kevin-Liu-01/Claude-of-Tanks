// The fixture fleet the rows-mode receipts share (rows-keys.selftest.mjs, rows-trace.selftest.mjs): a tree rows-child.mjs
// reads for real, whose tools Node runs. alpha builds a1 and a2 (a2 a variant of a1), beta builds b1. The anatomy rows
// (hull, turretRing, plateFits, eraPlates) and the crew rows (seats) are module tables; the crew step reads the anatomy
// rows without plateFits and eraPlates. registry.ts is a core module the entry fills at load (hooks), the channel a
// static walk cannot see. First-party tooling: Kevin B. Liu.
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { dynamicSites, h16 } from './graph.mjs';
import { tokenPin } from './world.mjs';

export const anatomyRows = (a1 = {}) => ({
  a1: { hull: 1.1, turretRing: 1.8, plateFits: [1.5], eraPlates: [2.5], ...a1 },
  a2: { hull: 1.1, turretRing: 1.8, plateFits: [1.5], eraPlates: [2.5] },
  b1: { hull: 2.2, turretRing: 2.1, plateFits: [3.5], eraPlates: [] },
});
export const crewRows = (a1 = {}) => ({ a1: { seats: [0.15] , ...a1 }, a2: { seats: [0.25] }, b1: { seats: [0.35] } });
export const table = (name, rows) => `export const ${name} = ${JSON.stringify(rows)};\n`;
export const PROJECTION = Object.freeze({ table: 'anatomy', omit: Object.freeze(['plateFits', 'eraPlates']) });
export const TABLES = Object.freeze({
  anatomy: { kind: 'module', files: ['src/vehicles/anatomy.generated.ts'], exportName: 'ANATOMY' },
  crew: { kind: 'module', files: ['src/vehicles/crew.generated.ts'], exportName: 'CREW', rowReadsOnly: true },
  aux: { kind: 'module', files: ['src/vehicles/aux.generated.ts'], exportName: 'AUX' },
  marks: { kind: 'module', files: ['src/vehicles/marks.generated.ts'], exportName: 'MARKS' },
});

/** The crew tool: reads ALL_TANK_IDS, the anatomy rows and the layout; `head` lines go first, `body` replaces the fit. */
export const crewTool = ({ head = '', body = 'const seat = (id) => Math.round((ANATOMY[id].turretRing * 0.5 + LAYOUT.seatPitch) * 1000) / 1000;',
  mark = 'fleetLoaded();' } = {}) => [
  "import { writeFileSync } from 'node:fs';",
  head,
  "import '../src/vehicles/tankFactory.ts';",
  "import { ALL_TANK_IDS } from '../src/vehicles/specs.ts';",
  "import { LAYOUT } from '../src/vehicles/layout.ts';",
  "import { ANATOMY } from '../src/vehicles/anatomy.generated.ts';",
  "import { CREW } from '../src/vehicles/crew.generated.ts';",
  "import { fleetLoaded } from './changed-only/fleet-loaded.mjs';",
  mark,
  body,
  "const ids = (process.argv.find((arg) => arg.startsWith('--ids='))?.slice(6) ?? ALL_TANK_IDS.join(',')).split(',');",
  'const out = { ...CREW };',
  'for (const id of ids) out[id] = { seats: [seat(id)] };',
  "writeFileSync('src/vehicles/crew.generated.ts', `export const CREW = ${JSON.stringify(out)};\\n`);", ''].join('\n');

/** A builder step's tool: builds each id and writes one of its fields to the marks table. */
export const marksTool = (field = 'hull') => [
  "import { writeFileSync } from 'node:fs';",
  "import { createTank } from '../src/vehicles/tankFactory.ts';",
  "import { ALL_TANK_IDS } from '../src/vehicles/specs.ts';",
  "import { MARKS } from '../src/vehicles/marks.generated.ts';",
  "const ids = (process.argv.find((arg) => arg.startsWith('--ids='))?.slice(6) ?? ALL_TANK_IDS.join(',')).split(',');",
  'const out = { ...MARKS };',
  `for (const id of ids) out[id] = JSON.stringify(createTank(id).${field});`,
  "writeFileSync('src/vehicles/marks.generated.ts', `export const MARKS = ${JSON.stringify(out)};\\n`);", ''].join('\n');

export function rowsFixture({ name = 'cot-rows-fixture' } = {}) {
  const root = mkdtempSync(join(tmpdir(), `${name}-`));
  const cacheDir = mkdtempSync(join(tmpdir(), `${name}-cache-`));
  const put = (rel, text) => { mkdirSync(dirname(join(root, rel)), { recursive: true }); writeFileSync(join(root, rel), text); };
  const read = (rel) => readFileSync(join(root, rel), 'utf8');
  put('package-lock.json', '{"lockfileVersion":3}\n');
  put('node_modules/.package-lock.json', '{}\n');
  put('src/vehicles/specs.ts', [
    "export const ALL_TANK_IDS = ['a1', 'a2', 'b1'];",
    'export const SAVED_TANK_IDS = ALL_TANK_IDS;',
    'export const DEVELOPMENT_TANK_IDS = [];',
    "export const TANK_SPECS = { a1: { id: 'a1', hp: 100, dims: 1 }, a2: { id: 'a2', variantOf: 'a1', hp: 90, dims: 1 }, b1: { id: 'b1', hp: 80, dims: 2 } };",
    'export const specLabel = (id) => TANK_SPECS[id].id;',
    'export default TANK_SPECS;', ''].join('\n'));
  put('src/vehicles/balance.ts', 'export const applyBalance = (specs) => Object.keys(specs).length;\n');
  put('src/vehicles/fleetRegistration.ts', "import { TANK_SPECS } from './specs.ts';\nimport { applyBalance } from './balance.ts';\napplyBalance(TANK_SPECS);\n");
  put('src/vehicles/fleetManifest.ts', "export const FLEET_GROUP_BY_ID = { a1: 'alpha', a2: 'alpha', b1: 'beta' };\n");
  put('src/vehicles/tankIdAliases.ts', 'export const TANK_ID_RENAMES = [];\nexport const TANK_ID_SCHEMA = 2;\n');
  put('src/vehicles/kit.ts', 'export const KIT = { wheel: 0.4 };\n');
  put('src/vehicles/decor.ts', 'export const DECOR = { stowage: 1 };\n');
  // (arch-30 follow-up) a core module naming a source model that exists nowhere, as the seat branch's reference record did
  put('src/vehicles/layout.ts', "export const LAYOUT = { seatPitch: 0.9 };\nexport const SOURCE_MODEL = 'public/models/community-candidates/missing_source.glb';\n");
  put('src/vehicles/registry.ts', 'export const hooks = [];\nexport const lookup = (id) => hooks[0]?.(id);\n');
  put('src/vehicles/anatomy.generated.ts', table('ANATOMY', anatomyRows()));
  put('src/vehicles/crew.generated.ts', table('CREW', crewRows()));
  put('src/vehicles/aux.generated.ts', table('AUX', { a1: 1.5, a2: 2.5, b1: 3.5 }));
  put('src/vehicles/marks.generated.ts', table('MARKS', { a1: 'm1', a2: 'm2', b1: 'm3' }));
  put('src/vehicles/tankFactoryCore.ts', [
    "import { KIT } from './kit.ts';", "import { DECOR } from './decor.ts';", "import { LAYOUT } from './layout.ts';",
    "import { ANATOMY } from './anatomy.generated.ts';", "import { CREW } from './crew.generated.ts';", "import { AUX } from './aux.generated.ts';",
    'export const createTank = (id) => ({ id, KIT, DECOR, LAYOUT, hull: ANATOMY[id].hull, crew: CREW[id], aux: AUX[id] });', ''].join('\n'));
  put('src/vehicles/profiles/alpha.ts', 'export const ALPHA = { a1: 1, a2: 1 };\nexport const alphaHook = (id) => id.length;\n');
  put('src/vehicles/profiles/beta.ts', 'export const BETA = { b1: 2 };\n');
  put('src/vehicles/profiledProcedurals.ts', "import { ALPHA, alphaHook } from './profiles/alpha.ts';\nimport { BETA } from './profiles/beta.ts';\nimport { hooks } from './registry.ts';\nhooks.push(alphaHook);\nexport const P = { ...ALPHA, ...BETA };\n");
  put('src/vehicles/tankFactory.ts', "import './fleetRegistration.ts';\nimport { P } from './profiledProcedurals.ts';\nexport { createTank } from './tankFactoryCore.ts';\nexport const BUILT = P;\n");
  put('src/vehicles/fleetFactory.ts', "import './fleetRegistration.ts';\nconst GROUP_LOADERS = Object.freeze({\n  alpha: () => import('./profiles/alpha.ts'),\n  beta: () => import('./profiles/beta.ts'),\n});\nexport { GROUP_LOADERS };\n");
  mkdirSync(join(root, 'tools/changed-only'), { recursive: true });
  copyFileSync(join(import.meta.dirname, 'fleet-loaded.mjs'), join(root, 'tools/changed-only/fleet-loaded.mjs'));
  put('tools/gen-anatomy.mjs', "import { createTank } from '../src/vehicles/tankFactory.ts';\nexport default createTank;\n");
  put('tools/gen-marks.mjs', marksTool());
  put('tools/gen-crew.mjs', crewTool());
  put('tools/gen-page.mjs', ["import { execFileSync } from 'node:child_process';",
    "const ids = (process.argv.find((arg) => arg.startsWith('--ids='))?.slice(6) ?? 'a1,a2,b1');",
    "execFileSync(process.execPath, ['tools/page-draw.mjs', ids], { env: { ...process.env, NODE_OPTIONS: '' }, stdio: 'inherit' });", ''].join('\n'));
  put('tools/page-draw.mjs', ["import { mkdirSync, writeFileSync } from 'node:fs';",
    "import { createTank } from '../src/vehicles/tankFactory.ts';",
    "mkdirSync('public/icons', { recursive: true });",
    "for (const id of process.argv[2].split(',')) writeFileSync(`public/icons/${id}.json`, JSON.stringify(createTank(id).crew));", ''].join('\n'));
  put('public/icons/a1.json', '{}');

  const step = (stepName, tool, outputs, extra = {}) => ({ name: stepName, device: 'cpu', tool, flags: [], full: [],
    scoped: (ids) => [`--ids=${ids}`], outputs, files: [], ...extra });
  const steps = ({ crew = {}, marking = {} } = {}) => [
    step('anatomy', 'tools/gen-anatomy.mjs', ['anatomy']),
    step('crew', 'tools/gen-crew.mjs', ['crew'], { keys: 'rows', rowReads: [PROJECTION, 'specCombat'], ...crew }),
    step('marking', 'tools/gen-marks.mjs', ['marks'], marking),
  ];
  // rows-child (and rows-trace) read the fixture's tables, balance, projections and steps from this module
  const stepsUrl = pathToFileURL(join(import.meta.dirname, 'steps.mjs')).href;
  const supportUrl = pathToFileURL(join(import.meta.dirname, 'rows-fixture.test-support.mjs')).href;
  put('table.mjs', [
    `import { rowProjections, SPEC_COMBAT, SPEC_REST } from ${JSON.stringify(stepsUrl)};`,
    `import { TABLES, fixtureSteps, fixtureConfig } from ${JSON.stringify(supportUrl)};`,
    'export const STEPS = fixtureSteps();',
    `export const CONFIG = fixtureConfig(${JSON.stringify(root)});`,
    "export const BALANCE = { entries: ['src/vehicles/balance.ts'], combat: ['hp'] };",
    'export { rowProjections, SPEC_COMBAT, SPEC_REST, TABLES };', ''].join('\n'));
  return { root, cacheDir, put, read, steps, tableModule: join(root, 'table.mjs'), config: fixtureConfig(root) };
}

/** The steps the fixture's table module declares (rows-trace reads them there). */
export function fixtureSteps() {
  const step = (stepName, tool, outputs, extra = {}) => ({ name: stepName, device: 'cpu', tool, flags: [], full: [],
    scoped: (ids) => [`--ids=${ids}`], outputs, files: [], ...extra });
  const extra = process.env.COT_ROWS_FIXTURE_STEPS ? JSON.parse(process.env.COT_ROWS_FIXTURE_STEPS) : {};
  return [
    step('anatomy', 'tools/gen-anatomy.mjs', ['anatomy']),
    step('crew', 'tools/gen-crew.mjs', ['crew'], { keys: 'rows', rowReads: [PROJECTION, 'specCombat'], ...extra.crew }),
    step('marking', 'tools/gen-marks.mjs', ['marks'], extra.marking ?? {}),
    step('page', 'tools/gen-page.mjs', [], { writes: ['public/icons/**'], ...extra.page }),
  ];
}

/** The fixture's computeState config: its entries, loaders, tables, balance (spec rows) and the tools' fs writes declared. */
export function fixtureConfig(root) {
  const read = (rel) => readFileSync(join(root, rel), 'utf8');
  const tokens = ['balance.ts', 'applyBalance'];
  const declared = Object.fromEntries(['tools/gen-crew.mjs', 'tools/gen-marks.mjs', 'tools/gen-page.mjs', 'tools/page-draw.mjs'].map((file) => [file,
    { pin: h16(dynamicSites(read(file), file).join('\n')), reads: [], note: 'writes its own table' }]));
  return {
    tables: TABLES, aggregates: [],
    fleetEntries: ['src/vehicles/tankFactory.ts', 'src/vehicles/fleetFactory.ts', 'src/vehicles/specs.ts', 'src/vehicles/fleetRegistration.ts'],
    loaderFiles: ['src/vehicles/tankFactory.ts', 'src/vehicles/fleetFactory.ts', 'src/vehicles/profiledProcedurals.ts'],
    groupLoadersFile: 'src/vehicles/fleetFactory.ts', declared, accessors: {},
    balance: { entries: ['src/vehicles/balance.ts'], tokens, combat: ['hp'],
      importers: { 'src/vehicles/fleetRegistration.ts': { pin: tokenPin(read('src/vehicles/fleetRegistration.ts'), tokens) } } },
    entryExports: { 'src/vehicles/specs.ts': ['ALL_TANK_IDS', 'SAVED_TANK_IDS', 'TANK_SPECS'] },
  };
}
