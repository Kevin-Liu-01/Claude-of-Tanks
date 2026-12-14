// mobile-controls-283: the touch hit areas' one rule (touchHitAreas.ts). Every hit box is at least TOUCH_HIT_MIN each way
// and its drawn box plus TOUCH_HIT_PAD each side; a face touch is its control's; a padded touch goes to the nearest centre;
// no pad takes another control's centre; a touch in no pad is the battlefield's. The router hands a padded touch to its
// control as the control's own press and moves the capture to it; it never reroutes a mouse, a face touch or its own press.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { installTouchHitAreas, resolveTouchTarget, touchHitRect, TOUCH_HIT_MIN, TOUCH_HIT_PAD } from './touchHitAreas.ts';

const box = (left, top, w, h) => ({ left, top, right: left + w, bottom: top + h });
const size = (r) => [r.right - r.left, r.bottom - r.top];

assert.ok(TOUCH_HIT_MIN >= 48 && TOUCH_HIT_MIN <= 56, 'the floor is 48-56 CSS px');
// small controls grow to the floor, large ones by the pad, both about their own centre
assert.deepEqual(size(touchHitRect(box(0, 0, 36, 36))), [TOUCH_HIT_MIN, TOUCH_HIT_MIN]);
assert.deepEqual(size(touchHitRect(box(0, 0, 44, 44))), [44 + 2 * TOUCH_HIT_PAD, 44 + 2 * TOUCH_HIT_PAD]);
assert.deepEqual(size(touchHitRect(box(0, 0, 96, 96))), [96 + 2 * TOUCH_HIT_PAD, 96 + 2 * TOUCH_HIT_PAD]);
assert.deepEqual(size(touchHitRect(box(0, 0, 20, 80))), [TOUCH_HIT_MIN, 80 + 2 * TOUCH_HIT_PAD]);
{
  const r = touchHitRect(box(100, 100, 40, 40));
  assert.equal((r.left + r.right) / 2, 120); assert.equal((r.top + r.bottom) / 2, 120);
}

// two 44 px buttons 8 px apart: each face is its own, the shared gap splits at the midline, and a touch off both is none
const a = { key: 'a', drawn: box(100, 100, 44, 44) }, b = { key: 'b', drawn: box(152, 100, 44, 44) };
const kit = [a, b];
assert.equal(resolveTouchTarget(122, 122, kit), 'a', 'a face touch is its control');
assert.equal(resolveTouchTarget(147, 122, kit), 'a', 'left of the gap\'s midline is a');
assert.equal(resolveTouchTarget(149, 122, kit), 'b', 'right of it is b');
assert.equal(resolveTouchTarget(122, 95, kit), 'a', 'the pad above a face is its control');
assert.equal(resolveTouchTarget(122, 60, kit), null, 'a touch in no pad is the battlefield\'s');
// no pad steals a centre: a small button beside a large one keeps its centre, and the large one keeps its own
const big = { key: 'big', drawn: box(0, 0, 138, 138) }, small = { key: 'small', drawn: box(144, 60, 44, 44) };
for (const c of [big, small]) {
  const cx = (c.drawn.left + c.drawn.right) / 2, cy = (c.drawn.top + c.drawn.bottom) / 2;
  assert.equal(resolveTouchTarget(cx, cy, [big, small]), c.key, `${c.key} keeps its centre`);
}
// an overlapping drawing: the first in paint order (top first) owns the face
assert.equal(resolveTouchTarget(10, 10, [{ key: 'top', drawn: box(0, 0, 40, 40) }, { key: 'under', drawn: box(0, 0, 80, 80) }]), 'top');

// the router, with a fake document: one capture-phase pointerdown listener
{
  const listeners = [];
  const doc = { addEventListener: (type, fn, opts) => listeners.push({ type, fn, opts }), removeEventListener() {},
    querySelectorAll: () => [control] };
  const pressed = [];
  let captured = null;
  const control = {
    getBoundingClientRect: () => ({ left: 100, top: 100, right: 144, bottom: 144, width: 44, height: 44 }),
    dispatchEvent: (event) => { pressed.push(event); return true; },
    hasPointerCapture: () => captured !== null, setPointerCapture: (id) => { captured = id; },
  };
  globalThis.PointerEvent = class { constructor(type, init) { Object.assign(this, init, { type }); } };
  let live = true;
  installTouchHitAreas({ active: () => live, doc });
  assert.equal(listeners.length, 1); assert.equal(listeners[0].type, 'pointerdown'); assert.equal(listeners[0].opts.capture, true);
  const down = (init) => {
    const e = { isTrusted: true, pointerType: 'touch', pointerId: 7, target: { closest: () => null }, stopped: false, prevented: false,
      stopImmediatePropagation() { this.stopped = true; }, preventDefault() { this.prevented = true; }, ...init };
    listeners[0].fn(e); return e;
  };
  let e = down({ clientX: 148, clientY: 122 });
  assert.ok(e.stopped && e.prevented, 'a padded touch is taken from the battlefield');
  assert.equal(pressed.length, 1); assert.equal(pressed[0].type, 'pointerdown');
  assert.equal(pressed[0].clientX, 148, 'at its real point'); assert.equal(pressed[0].pointerId, 7);
  assert.equal(captured, 7, 'and the control holds its pointer');
  e = down({ clientX: 300, clientY: 300 }); assert.ok(!e.stopped, 'a touch in no pad stays the battlefield\'s');
  e = down({ clientX: 148, clientY: 122, pointerType: 'mouse' }); assert.ok(!e.stopped, 'a mouse is never rerouted');
  e = down({ clientX: 148, clientY: 122, isTrusted: false }); assert.ok(!e.stopped, 'nor the router\'s own press');
  e = down({ clientX: 148, clientY: 122, target: { closest: () => ({}) } }); assert.ok(!e.stopped, 'nor a touch on a control\'s face');
  live = false; e = down({ clientX: 148, clientY: 122 }); assert.ok(!e.stopped, 'it stands down off the battle touch layout');
  delete globalThis.PointerEvent;
}

// the touch kit installs the router once, live only on the battle's touch layout
{
  const source = readFileSync(new URL('./touchControls.ts', import.meta.url), 'utf8');
  assert.match(source, /installTouchHitAreas\(\{ active: \(\) => layout && battle \}\)/, 'touchControls installs the router for the live touch battle');
  assert.doesNotMatch(source, /hit-?slop|::after\{content:"";position:absolute;inset:-/i, 'no per-button pad: one mechanism');
}
console.log('touchHitAreas.selftest: the floor, the pad, the nearest centre, the kept centres and the router passed');
