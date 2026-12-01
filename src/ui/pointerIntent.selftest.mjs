// pointerIntent.selftest (battle-retention-280): a Battle control's intent is the player's own act. The events are 279's
// photo gauntlet as Chrome sent them: the Exit click at (1024, 600), then the Garage shown under the parked cursor (a
// pointerenter, no move), which built a random map's world at once. A restore-focus path's focusin is not an act either;
// a pointer moving over the control, a Tab onto it and a touch are.
// Control: COT_POINTER_INTENT_CONTROL=bare binds 279's rule (pointerenter, focusin, touchstart on the controls) and must
// fail the first case.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { bindActIntent } from './pointerIntent.ts';

const CONTROL = process.env.COT_POINTER_INTENT_CONTROL === 'bare';
const realSetTimeout = globalThis.setTimeout;
// 279's binding, as garage.ts had it
const bareBind = (doc, controls, signal) => {
  for (const launch of controls) {
    launch.addEventListener('pointerenter', signal, { passive: true });
    launch.addEventListener('focusin', signal);
    launch.addEventListener('touchstart', signal, { passive: true });
  }
};

// a small DOM: capture listeners on the document, then the target and its ancestors (focusin and touchstart bubble;
// pointerenter is dispatched on the entered element alone)
class El {
  constructor(name, parent = null) { this.name = name; this.parent = parent; this.listeners = new Map(); }
  addEventListener(type, listener) { (this.listeners.get(type) ?? this.listeners.set(type, []).get(type)).push(listener); }
  contains(node) { for (let at = node; at; at = at.parent) if (at === this) return true; return false; }
}
function world() {
  const tasks = [];
  const doc = new El('document');
  const capture = new El('capture');
  doc.addEventListener = (type, listener, options) => {
    if (typeof options === 'object' && options.capture) capture.addEventListener(type, listener);
    else El.prototype.addEventListener.call(doc, type, listener);
  };
  const garage = new El('garage', doc);
  const battle = new El('BUTTON.cot-battle', garage);
  const word = new El('SPAN.battle-word', battle);
  const launch = new El('BUTTON[data-battle-launch]', garage);
  const exit = new El('BUTTON.cot-photo-exit', doc);
  const other = new El('BUTTON.cot-photo', garage);
  const signals = [];
  const dispatch = (event) => {
    for (const listener of capture.listeners.get(event.type) ?? []) listener(event);
    const bubbles = event.type !== 'pointerenter';
    for (let at = event.target; at; at = bubbles ? at.parent : null) for (const listener of at.listeners.get(event.type) ?? []) listener(event);
  };
  const bind = CONTROL ? bareBind : bindActIntent;
  // the rule's own task boundary: a Tab's focus move runs before the next task
  globalThis.setTimeout = (run) => { tasks.push(run); return tasks.length; };
  bind(doc, [battle, launch], (event) => signals.push(`${event.type} ${event.target.name}`));
  const nextTask = () => { while (tasks.length) tasks.shift()(); };
  const at = (x, y, target, move = [0, 0]) => ({ clientX: x, clientY: y, movementX: move[0], movementY: move[1], target });
  const click = (x, y, target) => {
    dispatch({ type: 'pointermove', ...at(x, y, target, [3, 1]) });
    dispatch({ type: 'pointerdown', ...at(x, y, target) });
    dispatch({ type: 'pointerup', ...at(x, y, target) });
  };
  return { battle, word, launch, exit, other, signals, dispatch, nextTask, at, click };
}
const failures = [];
const check = (name, run) => {
  try { run(); } catch (error) {
    failures.push(name);
    if (CONTROL) { console.log(`pointerIntent.selftest [control]: FAIL ${name}: ${error.message.split('\n')[0]}`); return; }
    throw error;
  }
};

check('1 a Garage shown under a parked cursor is not intent', () => {
  const w = world();
  w.click(1024, 600, w.exit); // photo mode's Exit; the photo bar goes, the Garage's Battle comes up under the cursor
  w.dispatch({ type: 'pointerover', ...w.at(1024, 600, w.word) });
  w.dispatch({ type: 'pointerenter', ...w.at(1024, 600, w.battle) });
  // a hover update that also sent a move would send it where the cursor already is
  w.dispatch({ type: 'pointermove', ...w.at(1024, 600, w.word) });
  w.nextTask();
  assert.deepEqual(w.signals, [], 'no act: the cursor never moved onto Battle');
});

check('2 a focus handed back by a closing surface is not intent', () => {
  const w = world();
  w.dispatch({ type: 'focusin', target: w.battle }); // a modal's close restoring its trigger
  w.dispatch({ type: 'keydown', key: 'Escape', target: w.other }); // Escape closes a modal, which restores focus in the same task
  w.dispatch({ type: 'focusin', target: w.launch });
  w.nextTask();
  assert.deepEqual(w.signals, [], 'no Tab moved the focus');
});

check('3 a pointer moving over Battle is intent; a move elsewhere is not', () => {
  const w = world();
  w.click(1024, 600, w.exit);
  w.dispatch({ type: 'pointermove', ...w.at(900, 500, w.other, [-124, -100]) });
  assert.deepEqual(w.signals, []);
  w.dispatch({ type: 'pointermove', ...w.at(1030, 602, w.word, [130, 102]) });
  assert.deepEqual(w.signals, ['pointermove SPAN.battle-word']);
});

check('4 a Tab onto a launch control is intent, in its own task only', () => {
  const w = world();
  w.dispatch({ type: 'keydown', key: 'Tab', target: w.other });
  w.dispatch({ type: 'focusin', target: w.launch });
  assert.deepEqual(w.signals, ['focusin BUTTON[data-battle-launch]']);
  w.nextTask();
  w.dispatch({ type: 'focusin', target: w.battle });
  assert.deepEqual(w.signals, ['focusin BUTTON[data-battle-launch]'], 'a later focusin has no Tab behind it');
});

check('5 a touch on Battle is intent', () => {
  const w = world();
  w.dispatch({ type: 'touchstart', target: w.word });
  assert.deepEqual(w.signals, ['touchstart SPAN.battle-word']);
});

check('6 a page that has seen no pointer yet reads the move itself', () => {
  const w = world();
  w.dispatch({ type: 'pointermove', ...w.at(1024, 600, w.word) });
  assert.deepEqual(w.signals, [], 'a move of zero is not a move');
  w.dispatch({ type: 'pointermove', ...w.at(1026, 600, w.word, [2, 0]) });
  assert.deepEqual(w.signals, ['pointermove SPAN.battle-word']);
});

globalThis.setTimeout = realSetTimeout;

// the Garage binds both launch controls through the rule (loadingIntent.selftest pins the same line)
const garage = readFileSync(new URL('./garage.ts', import.meta.url), 'utf8');
assert.match(garage, /bindActIntent\(document, \[battleBtn, requiredElement<HTMLButtonElement>\(battleMenu, '\[data-battle-launch\]'\)\], signalBattleIntent\);/);

if (CONTROL) {
  assert.equal(failures[0], '1 a Garage shown under a parked cursor is not intent', 'the control fails the parked-cursor case first');
  console.log(`pointerIntent.selftest [control]: 279's bare rule fails ${failures.length} of 6, first: ${failures[0]}`);
  process.exit(1);
}
console.log('pointerIntent.selftest: a Garage shown under a parked cursor and a focus handed back are not intent; a pointer moving over Battle, a Tab onto it and a touch are');
