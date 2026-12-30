// (waste-292) Whatever looks for HUD parts again and again in battle asks through hudQuery.ts, never the whole document:
// the Garage stays in the document, hidden, and each search over it took 2 to 11 ms (the pointers' no-cover list twice a
// second while anything was warned of, the guidance's three classes each layout pass, the hints' combat check each 400 ms).
// Counted on a small tree with a Garage in it: a fight's pointers and a waiting hint's steps visit none of its elements.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PerspectiveCamera } from 'three';

let garageVisits = 0, searches = 0;
class El {
  constructor(cls = '') {
    this.classes = new Set(cls.split(' ').filter(Boolean)); this.children = []; this.attrs = {}; this.dataset = {}; this.hidden = false;
    this.style = { setProperty() {}, removeProperty() {}, getPropertyValue: () => '' };
    this.classList = { contains: (c) => this.classes.has(c), add: (c) => this.classes.add(c), remove: (c) => this.classes.delete(c),
      toggle: (c, on) => { if (on ?? !this.classes.has(c)) this.classes.add(c); else this.classes.delete(c); } };
  }
  set className(value) { this.classes = new Set(value.split(' ')); }
  append(...kids) { for (const k of kids) { k.parent = this; this.children.push(k); } }
  remove() { this.parent?.children.splice(this.parent.children.indexOf(this), 1); }
  setAttribute(k, v) { this.attrs[k] = v; }
  removeAttribute(k) { delete this.attrs[k]; }
  hasAttribute(k) { return k in this.attrs; }
  toggleAttribute() {}
  getBoundingClientRect() { return this.rect ?? { left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0 }; }
  checkVisibility() { return true; }
  // (one simple class a selector's end: enough to tell the parts here apart)
  matches(selector) {
    return selector.split(',').some((s) => { const last = s.trim().split(/[\s>]+/).pop().replace(/:not\([^)]*\)/g, ''); const cls = [...last.matchAll(/\.([\w-]+)/g)].map((m) => m[1]);
      return cls.length > 0 && !last.includes('[') && cls.every((c) => this.classes.has(c)); });
  }
  *walk() { for (const c of this.children) { if (c.inGarage) garageVisits++; yield c; yield* c.walk(); } }
  querySelectorAll(selector) { searches++; return [...this.walk()].filter((n) => n.matches(selector)); }
  querySelector(selector) { return this.querySelectorAll(selector)[0] ?? null; }
}
const body = new El(), html = new El(), garage = new El('cot-garage'), hud = new El('cot-hud');
html.append(body); body.append(garage, hud);
for (let i = 0; i < 500; i++) { const card = new El('garage-card'); card.inGarage = true; garage.append(card); }
const map = new El('cot-minimap'), alert = new El('cot-alert show');
map.rect = { left: 1000, top: 500, right: 1200, bottom: 700, width: 200, height: 200 };
hud.append(map, alert);
const listeners = new Map();
globalThis.window = { innerWidth: 1280, innerHeight: 720, addEventListener: (type, fn) => listeners.set(type, fn), removeEventListener() {} };
globalThis.document = { body, documentElement: html, createElement: () => new El(), createElementNS: () => new El(),
  querySelectorAll: (s) => html.querySelectorAll(s), querySelector: (s) => html.querySelector(s) };
globalThis.localStorage = { getItem: () => null, setItem() {} };

{
  const { createBattlePointers } = await import('./pointers/battlePointers.ts');
  const pointers = createBattlePointers(() => null);
  const camera = new PerspectiveCamera(55, 16 / 9, 0.1, 1000); camera.position.set(0, 4, -8); camera.lookAt(0, 2, 20); camera.updateMatrixWorld();
  const tank = (id, team, x, z, more) => ({ id, team, state: { pos: { x, y: 0, z }, yaw: 0, turretYaw: 0 }, combat: { destroyed: false }, ...more });
  const me = tank('me', 'a', 0, 0, { isPlayer: true });
  const frame = { timeS: 1, mode: 'third', camera, player: me, tanks: [me, tank('foe', 'b', 0, -25)], spotting: null, shells: [] };
  pointers.update(frame); searches = 0; garageVisits = 0; // (the page's first words look up their catalog once)
  for (let i = 0; i < 3; i++) { listeners.get('cot-hud-relayout')(); pointers.update(frame); }
  assert.ok(pointers.snapshot().bubbles.length > 0, 'the enemy behind is warned of, so the pointers looked for what they may not cover');
  assert.ok(searches >= 3, `each relayout is measured again (${searches} searches)`);
  assert.equal(garageVisits, 0, 'the pointers\' search walks no Garage element');
  pointers.destroy();
}
{
  const { createFirstUseHints } = await import('./firstUseHints.ts');
  const { MAX_PER_BATTLE, START_DELAY_MS, HINT_GAP_MS, createHintPolicy } = await import('./firstUseHintPolicy.ts');
  const ticks = []; let cleared = 0;
  const real = { setInterval, clearInterval, setTimeout, clearTimeout };
  Object.assign(globalThis, { setInterval: (fn) => { ticks.push(fn); return ticks.length; }, clearInterval: () => { cleared++; }, setTimeout: () => 1, clearTimeout() {} });
  let now = 0;
  const hints = createFirstUseHints({ bus: { on() {} }, input: { getSettings: () => ({ showHints: true }) }, playerId: () => 'me', watched: () => false,
    airSupportMode: () => false, now: () => now });
  hints.battleStart(); hints.offer('airSupport');
  assert.equal(ticks.length, 1, 'a waiting hint steps');
  searches = 0; garageVisits = 0;
  for (let i = 0; i < 5; i++) { now += 400; ticks[0](); }
  assert.ok(searches > 0, 'a step looks for a combat notice');
  assert.equal(garageVisits, 0, 'a waiting hint\'s steps walk no Garage element');
  assert.equal(cleared, 0, 'and go on while it may show');
  hints.end();
  Object.assign(globalThis, real);
  // once a battle has shown its last hint nothing waiting can show: the runtime's step stops
  const policy = createHintPolicy({ seen: new Set() });
  policy.battleStart(0);
  for (let i = 0; i <= MAX_PER_BATTLE; i++) policy.offer(`h${i}`, i, 0);
  let at = START_DELAY_MS;
  for (let i = 0; i < MAX_PER_BATTLE; i++) {
    assert.ok(policy.busy());
    const shown = policy.step({ now: at, blocked: false, combat: false }).show;
    assert.equal(shown, `h${i}`);
    policy.closed(shown, at); at += HINT_GAP_MS;
  }
  assert.equal(policy.step({ now: at, blocked: false, combat: false }).show, null, 'the battle\'s count is spent');
  assert.equal(policy.busy(), false, 'and the step has nothing left to do');
  policy.battleStart(at); policy.offer(`h${MAX_PER_BATTLE}`, 1, at);
  assert.ok(policy.busy(), 'the next battle starts over');
}
for (const file of ['battleHudLayout.ts', 'pointers/battlePointers.ts', 'hudCustomization.ts']) {
  const source = readFileSync(new URL(`./${file}`, import.meta.url), 'utf8');
  assert.doesNotMatch(source, /document\.querySelector/, `${file} runs again and again in battle: it asks through hudQuery.ts`);
}
console.log('hudSearchCost selftest passed: the battle\'s repeated searches walk no Garage element, and a spent hint count stops the step');
process.exit(0);
