// actorRuleset.selftest.mjs — the match actor plays the ruleset it is given, and nothing it makes up (arch-33, T-matchactor-1).
// Until arch-33 createMatchActor took a `mode` and an optional `ruleset`, and played `matchRulesetFor(mode)` whenever the
// ruleset was absent or its mode was not the `mode` option: a room's arrangement ("First to 100") could be dropped with no
// error (hostRuleset.ts records the 09-30 case; on the old tree a zone ruleset handed over with a mismatched mode played
// Capture the Flag's defaults, and one handed over without a mode played Standard).
// Pass rules, written before measuring (Main approved R1-R5, 2026-12-01):
// R1 createMatchActor throws when the ruleset is absent, when its mode is not a known mode, and when a `mode` option is
//    given (the ruleset is the one owner of the mode); a ruleset it is given is the one it plays, arrangement and all.
// R2 every createMatchActor, service createActor and service-room createRoom call in the repository's JavaScript passes a
//    ruleset (directly, or through a same-file object or spread base that holds one); TypeScript callers are held by the
//    required option; matchActor.ts makes no ruleset of its own. Control: a planted call without one is caught.
// R3 the match service's control and rooms routes refuse an unknown mode (400) and play a known mode's plain rules.
// First-party: Kevin B. Liu.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import ts from 'typescript-compiler-api';
import { createMatchActor } from './matchActor.ts';
import { createMatchService } from './service.ts';
import { matchRulesetFor } from '../../src/sim/matchRuleset.ts';
import { hostRulesetFor } from '../../src/mp/host/hostRuleset.ts';
import { ensureAuthorityFleet } from '../../src/vehicles/authorityFleet.ts';

const root = resolve(import.meta.dirname, '../..');
await ensureAuthorityFleet(['m1a1_abrams_hc']);
const base = { roomId: 'ruleset', mapId: 'verdant', seed: 1, seats: [], bots: [{ playerId: 'b0', name: 'B0', team: 'alpha', specId: 'm1a1_abrams_hc' }],
  world: 'terrain', countdownS: 0, autoStart: false, now: () => 0, schedule: () => () => {} };

// R1
assert.throws(() => createMatchActor({ ...base }), /needs a ruleset for a known mode \(none given\)/, 'R1: no ruleset is refused');
assert.throws(() => createMatchActor({ ...base, ruleset: { ...matchRulesetFor('standard'), mode: 'zone_contrl' } }), /needs a ruleset for a known mode \(mode zone_contrl\)/,
  'R1: a ruleset for no known mode is refused');
assert.throws(() => createMatchActor({ ...base, mode: 'zone_control', ruleset: matchRulesetFor('zone_control') }), /takes no mode/, 'R1: a mode option is refused');
const arranged = hostRulesetFor('zone_control', { scoreTarget: 100 }, null);
assert.equal(arranged.scoreTarget, 100, 'setup: the arrangement sets a target of 100');
const actor = createMatchActor({ ...base, ruleset: arranged });
assert.equal(actor.ruleset, arranged, 'R1: the actor plays the ruleset it was given');
assert.deepEqual([actor.ruleset.mode, actor.ruleset.scoreTarget], ['zone_control', 100], 'R1: its mode and its arrangement (First to 100)');
actor.stop();

// R2: the census
const CALLS = new Set(['createMatchActor', 'createActor', 'createRoom']);
/** Each call in `text` (a JavaScript module) that builds an actor without a ruleset, as 'line: reason'. */
export function rulesetCensus(text, file) {
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
  const declared = new Map();
  const collect = (node) => {
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer && ts.isObjectLiteralExpression(node.initializer)) declared.set(node.name.text, node.initializer);
    ts.forEachChild(node, collect);
  };
  collect(source);
  const holds = (object, seen = new Set()) => object.properties.some((property) => {
    if ((ts.isPropertyAssignment(property) || ts.isShorthandPropertyAssignment(property)) && property.name.getText(source) === 'ruleset') return true;
    if (ts.isSpreadAssignment(property) && ts.isIdentifier(property.expression) && !seen.has(property.expression.text)) {
      const target = declared.get(property.expression.text);
      return Boolean(target) && holds(target, new Set([...seen, property.expression.text]));
    }
    return false;
  });
  const found = [];
  const visit = (node) => {
    if (ts.isCallExpression(node)) {
      const callee = ts.isIdentifier(node.expression) ? node.expression.text : ts.isPropertyAccessExpression(node.expression) ? node.expression.name.text : null;
      const isActor = callee === 'createMatchActor' || ((callee === 'createActor' || callee === 'createRoom') && ts.isPropertyAccessExpression(node.expression)
        && /service|rooms/i.test(node.expression.expression.getText(source)));
      if (callee && CALLS.has(callee) && isActor) {
        const line = source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1;
        const arg = node.arguments[0];
        const object = arg && ts.isObjectLiteralExpression(arg) ? arg : arg && ts.isIdentifier(arg) ? declared.get(arg.text) : null;
        if (!object) found.push(`${line}: ${callee}(${arg ? arg.getText(source).slice(0, 40) : ''}) is not an object the census can read`);
        else if (!holds(object)) found.push(`${line}: ${callee} without a ruleset`);
        if (object?.properties.some((property) => (ts.isPropertyAssignment(property) || ts.isShorthandPropertyAssignment(property)) && property.name.getText(source) === 'mode')
          && callee === 'createMatchActor') found.push(`${line}: createMatchActor with a mode option`);
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}
const files = execFileSync('git', ['grep', '-l', '-F', '-e', 'createMatchActor(', '-e', '.createActor(', '-e', '.createRoom(', '--', '*.mjs', '*.js'],
  { cwd: root, encoding: 'utf8' }).trim().split('\n').filter((file) => file && file !== 'server/match/actorRuleset.selftest.mjs');
const violations = files.flatMap((file) => rulesetCensus(readFileSync(resolve(root, file), 'utf8'), file).map((line) => `${file}:${line}`));
assert.deepEqual(violations, [], 'R2: every actor built in the repository\'s JavaScript is handed its ruleset');
assert.deepEqual(rulesetCensus("const a = createMatchActor({ roomId: 'x', mapId: 'v', seed: 1 });\n", 'planted.mjs'), ['1: createMatchActor without a ruleset'],
  'R2 control: a planted call without a ruleset is caught');
assert.deepEqual(rulesetCensus("const base = { ruleset: r };\nconst a = createMatchActor({ ...base, mode: 'x' });\nservice.createActor({ roomId: 'y' });\n", 'planted.mjs'),
  ['2: createMatchActor with a mode option', '3: createActor without a ruleset'], 'R2 control: a mode option and a service call without one are caught');
assert.deepEqual(rulesetCensus("const base = { ruleset: r };\nconst a = createMatchActor({ ...base });\nconst o = { ruleset: r };\ncreateMatchActor(o);\n", 'planted.mjs'), [],
  'R2: a spread base or an options object holding the ruleset passes');
const actorSource = readFileSync(resolve(root, 'server/match/matchActor.ts'), 'utf8');
const madeHere = [];
(function calls(node) {
  if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && /RulesetFor$/.test(node.expression.text)) madeHere.push(node.expression.text);
  ts.forEachChild(node, calls);
})(ts.createSourceFile('matchActor.ts', actorSource, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS));
assert.deepEqual(madeHere, [], 'R2: matchActor.ts makes no ruleset of its own (no call to a ruleset maker)');
assert.match(actorSource, /^\s{2}ruleset: MatchRuleset;$/m, 'R2: TypeScript callers are held by a required ruleset option');

// R3: the service's routes
const secret = 'actor-ruleset-seat-secret-0123456789';
const service = await createMatchService({ seatSecret: secret, worldKernels: null, log: { child() { return this; }, info() {}, warn() {}, error() {}, debug() {} } });
try {
  const { port } = service.address;
  const post = (path, body) => fetch(`http://127.0.0.1:${port}${path}`, { method: 'POST', headers: { authorization: `Bearer ${secret}`, 'content-type': 'application/json' },
    body: JSON.stringify(body) });
  const start = { roomId: 'RULES1', matchId: 'm1', mapId: 'verdant', seed: 3, seats: [], bots: [{ playerId: 'b0', name: 'B0', team: 'alpha', specId: 'm1a1_abrams_hc' }] };
  let response = await post('/control/matches', { ...start, mode: 'zone_contrl' });
  assert.equal(response.status, 400, 'R3: the control port refuses an unknown mode');
  assert.equal((await response.json()).error, 'invalid_start');
  response = await post('/control/matches', { ...start, mode: 'zone_control' });
  assert.equal(response.status, 201, `R3: a known mode starts (${response.status})`);
  assert.deepEqual(service.actors.get('RULES1').ruleset, matchRulesetFor('zone_control'), 'R3: the control port plays the mode\'s plain rules');
  response = await post('/rooms', { mapId: 'verdant', mode: 'not_a_mode', world: 'terrain', seats: [], bots: start.bots });
  assert.equal(response.status, 400, 'R3: the rooms route refuses an unknown mode');
  response = await post('/rooms', { roomId: 'RULES2', mapId: 'verdant', mode: 'capture_the_flag', world: 'terrain', seats: [], bots: start.bots });
  assert.equal(response.status, 201, `R3: the rooms route starts a known mode (${response.status})`);
  assert.equal(service.actors.get('RULES2').ruleset.mode, 'capture_the_flag', 'R3: the rooms route plays the mode it was asked for');
} finally {
  await service.close?.();
}

console.log(`actorRuleset.selftest: PASS (R1 absent, unknown and mode-option refused, an arrangement played as given; R2 ${files.length} files, every actor `
  + 'handed its ruleset, planted calls caught, no ruleset made in the actor; R3 control and rooms routes refuse an unknown mode, play a known one\'s rules)');
