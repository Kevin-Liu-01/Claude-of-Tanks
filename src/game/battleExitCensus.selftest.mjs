// battleExitCensus.selftest.mjs (roster-growth-279, Main 2026-11-28): every field a battle's setup assigns on `game` is
// cleared at the Garage return or carries a named reason it may stay. The class: battle-scoped state stored on the
// long-lived game object and never released. game._obstacleWorld (with the obstacle query, the support field and the
// bots' navigation) kept the desktop-released world reachable through the Garage, so its JS side stood beside the next
// battle's build (a heap snapshot's retainer path, Window > __DEBUG.game > _obstacleWorld).
//
// An AST pass (TypeScript's parser): the assignments `game.<field> = / ??= / += ...` in state.ts setupBattle and every
// function it hands `game` to, followed across relative imports; against the fields the two Garage-return clears
// (garageTankLifecycle.ts clearBattleAfterExit, the return's handoff; stateCore.ts clearMatchSession, the phase change
// to the Garage) and the helpers they hand `game` to assign, empty (`.length = 0`) or clear (`.clear()`, `.splice()`).
// A field neither cleared nor in KEPT fails, as does a KEPT row for a field no setup assigns or one the clears handle.
// Planted control: a new `game._planted = new Map()` in setupBattle with no clear fails the census.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join, normalize } from 'node:path';
import ts from 'typescript';

const ROOT = new URL('../../', import.meta.url).pathname;

/** Fields a battle's setup assigns that stay through the Garage return, each with why holding it is safe. */
const KEPT = {
  allTanks: 'the pooled hull entities, reused across battles; clearBattleAfterExit empties every entity\'s battle state',
  previousBotSpecIds: 'matchmaking diversity memory across battles (rememberBattleBots): spec id strings',
  recentBotSpecIds: 'matchmaking diversity memory across battles (rememberBattleBots): spec id strings',
  matchSeed: 'a number: the last battle\'s seed (soloMatchSeed counts battles, not this)',
  combatRng: 'a closure over one number (mulberry32); the next setup draws a new one',
  tick: 'a number',
  brains: 'the player\'s Jev brain settings, read again at each setup',
  teamNations: 'the two sides\' nation ids (strings)',
  _nationalAllyIds: 'hull id strings',
  _nextModeRouteS: 'two numbers',
};

/** The census over `sources` (path relative to the repo root -> text; read from disk when absent). */
export function battleExitCensus(sources = {}) {
  const text = (path) => sources[path] ?? readFileSync(join(ROOT, path), 'utf8');
  const parsed = new Map();
  const moduleOf = (path) => {
    if (parsed.has(path)) return parsed.get(path);
    const sf = ts.createSourceFile(path, text(path), ts.ScriptTarget.Latest, true);
    const fns = new Map(), imports = new Map();
    for (const st of sf.statements) {
      if (ts.isFunctionDeclaration(st) && st.name && st.body) fns.set(st.name.text, st);
      if (ts.isVariableStatement(st)) for (const d of st.declarationList.declarations) {
        if (ts.isIdentifier(d.name) && d.initializer && (ts.isArrowFunction(d.initializer) || ts.isFunctionExpression(d.initializer))) fns.set(d.name.text, d.initializer);
      }
      if (ts.isImportDeclaration(st) && st.importClause?.namedBindings && ts.isNamedImports(st.importClause.namedBindings)) {
        const spec = st.moduleSpecifier.text;
        if (!spec.startsWith('.') || !spec.endsWith('.ts')) continue;
        for (const el of st.importClause.namedBindings.elements) imports.set(el.name.text, { path: normalize(join(dirname(path), spec)), name: (el.propertyName ?? el.name).text });
      }
    }
    const m = { sf, fns, imports };
    parsed.set(path, m);
    return m;
  };
  const isAssign = (k) => k >= ts.SyntaxKind.FirstAssignment && k <= ts.SyntaxKind.LastAssignment;
  /** Walk `name` in `path` with `game` bound to `gameNames`; `onNode(node, gameNames, where)` sees every node. */
  const walk = (path, name, gameNames, onNode, seen = new Set()) => {
    const key = `${path}#${name}`;
    if (seen.has(key)) return;
    seen.add(key);
    const m = moduleOf(path);
    const fn = m.fns.get(name);
    if (!fn) throw new Error(`${path}: no function ${name}`);
    const visit = (n) => {
      onNode(n, gameNames, `${path}:${m.sf.getLineAndCharacterOfPosition(n.getStart()).line + 1} ${name}`);
      if (ts.isCallExpression(n) && ts.isIdentifier(n.expression)) {
        const at = n.arguments.findIndex((a) => ts.isIdentifier(a) && gameNames.has(a.text));
        const callee = n.expression.text;
        if (at >= 0) {
          const target = m.fns.has(callee) ? { path, name: callee } : m.imports.get(callee);
          const fnNode = target && moduleOf(target.path).fns.get(target.name);
          const param = fnNode?.parameters[at];
          if (param && ts.isIdentifier(param.name)) walk(target.path, target.name, new Set([param.name.text]), onNode, seen);
          // a destructured parameter ({ game }) binds game by its own name
          else if (param && ts.isObjectBindingPattern(param.name)) walk(target.path, target.name, new Set(['game']), onNode, seen);
        }
        // an object argument carrying game ({ game, ... }) hands it on too
        const objAt = n.arguments.findIndex((a) => ts.isObjectLiteralExpression(a) && a.properties.some((p) =>
          (ts.isShorthandPropertyAssignment(p) && gameNames.has(p.name.text))
          || (ts.isPropertyAssignment(p) && ts.isIdentifier(p.name) && p.name.text === 'game' && ts.isIdentifier(p.initializer) && gameNames.has(p.initializer.text))));
        if (objAt >= 0) {
          const target = m.fns.has(callee) ? { path, name: callee } : m.imports.get(callee);
          if (target && moduleOf(target.path).fns.has(target.name)) walk(target.path, target.name, new Set(['game']), onNode, seen);
        }
      }
      ts.forEachChild(n, visit);
    };
    visit(fn.body);
  };
  const gameField = (expr, gameNames) => (ts.isPropertyAccessExpression(expr) && ts.isIdentifier(expr.expression)
    && gameNames.has(expr.expression.text) ? expr.name.text : null);

  const assigned = new Map();
  walk('src/game/state.ts', 'setupBattle', new Set(['game']), (n, names, where) => {
    if (!ts.isBinaryExpression(n) || !isAssign(n.operatorToken.kind)) return;
    const field = gameField(n.left, names);
    if (field) (assigned.get(field) ?? assigned.set(field, []).get(field)).push(where);
  });
  const cleared = new Map();
  const noteClear = (field, where) => { if (field) (cleared.get(field) ?? cleared.set(field, []).get(field)).push(where); };
  const onClear = (n, names, where) => {
    if (ts.isBinaryExpression(n) && isAssign(n.operatorToken.kind)) {
      noteClear(gameField(n.left, names), where);
      // game.<field>.length = 0
      if (ts.isPropertyAccessExpression(n.left) && n.left.name.text === 'length') noteClear(gameField(n.left.expression, names), where);
    }
    // game.<field>.clear() / ?.clear() / .splice(...)
    if (ts.isCallExpression(n) && ts.isPropertyAccessExpression(n.expression) && ['clear', 'splice'].includes(n.expression.name.text)) {
      noteClear(gameField(n.expression.expression, names), where);
    }
  };
  walk('src/game/garageTankLifecycle.ts', 'clearBattleAfterExit', new Set(['game']), onClear);
  walk('src/game/stateCore.ts', 'clearMatchSession', new Set(['game']), onClear);

  const missing = [...assigned.keys()].filter((f) => !cleared.has(f) && !(f in KEPT)).sort();
  const staleKept = Object.keys(KEPT).filter((f) => !assigned.has(f)).sort();
  const keptButCleared = Object.keys(KEPT).filter((f) => cleared.has(f)).sort();
  return { assigned, cleared, missing, staleKept, keptButCleared, modules: [...parsed.keys()].sort() };
}

// ---- the census on the tree ----
const census = battleExitCensus();
const where = (f) => census.assigned.get(f).join(', ');
assert.deepEqual(census.missing, [], `battle fields set up but never cleared at the Garage return (clear them in clearBattleAfterExit, `
  + `or add a KEPT row naming why they may stay): ${census.missing.map((f) => `${f} (${where(f)})`).join('; ')}`);
assert.deepEqual(census.staleKept, [], 'a KEPT row names a field no battle setup assigns');
assert.deepEqual(census.keptButCleared, [], 'a KEPT row names a field the Garage return clears');
assert.ok(census.assigned.size >= 40, `the pass reads setupBattle's helpers too (${census.assigned.size} fields)`);
for (const f of ['_obstacleWorld', '_obstacleQuery', '_supportField', '_botNavigation', '_destruction', '_wreckTurrets', 'matchModeController']) {
  assert.ok(census.assigned.has(f) && census.cleared.has(f), `${f}: set up and cleared`);
}
assert.ok(census.modules.includes('src/game/rosterState.ts'), 'imported helpers handed game are read (rosterState)');

// ---- planted control: a new battle field with no clear fails the census ----
{
  const path = 'src/game/state.ts';
  const source = readFileSync(join(ROOT, path), 'utf8');
  const anchor = '  game._obstacleWorld = world;\n';
  assert.ok(source.includes(anchor), 'the control plants beside _obstacleWorld\'s binding');
  const planted = battleExitCensus({ [path]: source.replace(anchor, `${anchor}  game._planted = new Map();\n`) });
  assert.deepEqual(planted.missing, ['_planted'], 'control: a planted battle field with no clear is named');
  // and the reverted fix: clearBattleAfterExit without its world bindings names them
  const lifecycle = 'src/game/garageTankLifecycle.ts';
  const reverted = readFileSync(join(ROOT, lifecycle), 'utf8').replace(/\n {2}game\._obstacleWorld = null;/, '');
  assert.deepEqual(battleExitCensus({ [lifecycle]: reverted }).missing, ['_obstacleWorld'], 'control: the reverted fix fails');
}

// ---- a closure made in main's setupBattle wrapper shares its scope, which holds the battle's world: handed to a long-lived
// owner's setter (shotInfo.setReplayProbe kept one until the next battle), it kept the released world reachable ----
/** Closures made inside main.ts's `setupBattle:` wrapper and handed to a `set*` method: each names its call. */
function wrapperClosuresStored(mainSource) {
  const sf = ts.createSourceFile('src/main.ts', mainSource, ts.ScriptTarget.Latest, true);
  const wrappers = [];
  const find = (n) => {
    if (ts.isPropertyAssignment(n) && ts.isIdentifier(n.name) && n.name.text === 'setupBattle'
      && (ts.isArrowFunction(n.initializer) || ts.isFunctionExpression(n.initializer))) wrappers.push(n.initializer);
    ts.forEachChild(n, find);
  };
  find(sf);
  const stored = [];
  for (const wrapper of wrappers) {
    const visit = (n) => {
      if (ts.isCallExpression(n) && ts.isPropertyAccessExpression(n.expression) && /^set[A-Z]/.test(n.expression.name.text)
        && n.arguments.some((arg) => ts.isArrowFunction(arg) || ts.isFunctionExpression(arg))) {
        stored.push(`${n.expression.name.text} at line ${sf.getLineAndCharacterOfPosition(n.getStart()).line + 1}`);
      }
      ts.forEachChild(n, visit);
    };
    visit(wrapper.body);
  }
  return { wrappers: wrappers.length, stored };
}
{
  const mainSource = readFileSync(join(ROOT, 'src/main.ts'), 'utf8');
  const tree = wrapperClosuresStored(mainSource);
  assert.ok(tree.wrappers >= 1, 'main.ts has its setupBattle wrapper');
  assert.deepEqual(tree.stored, [], 'no closure made in the setupBattle wrapper is handed to a setter (make it outside)');
  // control: the old probe, an arrow made in the wrapper, is named
  const reverted = mainSource.replace('setReplayProbe(replayRecorderActive)', 'setReplayProbe(() => replayRecorder.active)');
  assert.notEqual(reverted, mainSource);
  assert.equal(wrapperClosuresStored(reverted).stored.length, 1, 'control: the old in-wrapper probe is named');
}

console.log(`battleExitCensus selftest: ${census.assigned.size} battle fields across ${census.modules.length} modules, each cleared at the Garage `
  + `return or kept with a named reason (${Object.keys(KEPT).length}); no closure of main's setupBattle wrapper handed to a setter; `
  + `a planted field, the reverted fix and the old in-wrapper probe fail`);
