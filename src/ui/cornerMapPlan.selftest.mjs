// cornerMapPlan.selftest.mjs — the large map and its neighbours on a mouse layout (Kevin 2026-12-29, "Fix them": the map's
// large step lay over the scope's vision switch, the binoculars' call-ins and the spectate bar). The boxes are those the
// overlap probe recorded on 291.1 (tools/battle-hud-overlap.browser.mjs --map=large, the live half). Copyright © 2026 Kevin B. Liu.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { cornerMapCap, rideBarSeat, spectateBarSeat } from './cornerMapPlan.ts';

const box = (left, top, right, bottom) => ({ left, top, right, bottom, width: right - left, height: bottom - top });
const reach = (w, h) => Math.max(Math.min(w, h) * 0.15 + 8, 80);
/** The map as `cap` leaves it, in its corner. */
const capped = (map, cap) => { const w = Math.min(map.width, Math.floor(cap)); return box(map.right - w, map.bottom - w - (map.height - map.width), map.right, map.bottom); };
const apart = (a, b) => Math.max(a.left - b.right, b.left - a.right, a.top - b.bottom, b.top - a.bottom);

// ---- the vision switch, at its widest, whatever the window; the sight need not be up
for (const [w, h, map] of [[1366, 768, box(990, 368, 1350, 752)], [1280, 720, box(904, 320, 1264, 704)], [900, 700, box(563, 363, 884, 684)],
  [800, 600, box(526, 306, 784, 584)]]) {
  const left = Math.min(w / 2 + reach(w, h), w - 180);
  const vision = box(left, h / 2 - 24, left + 205, h / 2 + 24);
  assert.ok(apart(map, vision) < 0, `${w}x${h}: the recorded large map lies on the switch`);
  const now = capped(map, cornerMapCap(map, w, h, reach(w, h), []));
  assert.ok(apart(now, vision) >= 8 - 1e-9, `${w}x${h}: clear of it (${apart(now, vision)} px)`);
  assert.ok(now.width >= h * 0.32 && now.width >= map.width * 0.78, `${w}x${h}: and still large (${now.width} of ${map.width} px)`);
}
// the map at rest, and a window with room for both, keep their size
assert.ok(cornerMapCap(box(1014, 430, 1264, 704), 1280, 720, reach(1280, 720), []) >= 250, '1280x720: the map at rest');
assert.ok(cornerMapCap(box(1544, 680, 1904, 1064), 1920, 1080, reach(1920, 1080), []) >= 360, '1920x1080: the large map');

// ---- the binoculars' call-ins at 900x700: the map steps back to them, never under its first step
{
  const map = box(563, 363, 884, 684), rack = box(310, 479, 654, 543), hint = box(310, 431, 598, 467), readout = box(334, 116, 566, 156);
  assert.ok(apart(map, rack) < 0 && apart(map, hint) < 0, 'the recorded large map lies on the row and its hint');
  const now = capped(map, cornerMapCap(map, 900, 700, reach(900, 700), [readout, hint, rack]));
  assert.ok(apart(now, rack) > 1 && apart(now, hint) > 1, `clear of both (${apart(now, rack)}, ${apart(now, hint)} px)`);
  // (a control far over the map costs it nothing)
  assert.equal(cornerMapCap(map, 900, 700, reach(900, 700), [readout]), cornerMapCap(map, 900, 700, reach(900, 700), []));
  assert.equal(cornerMapCap(map, 900, 700, reach(900, 700), [box(310, 479, 800, 660)]), 700 * 0.32, 'a row wider than its gap leaves the first step');
}
// a map in another corner (a phone-width window's, under the score) is not held by these
assert.equal(cornerMapCap(box(8, 74, 164, 230), 700, 900, reach(700, 900), []), Infinity);

// ---- the spectate bar: the way out to the Garage never under the map
for (const [w, h, map, want, leftward] of [[1366, 768, box(1015, 393, 1350, 752), 620, false], [1280, 720, box(964, 380, 1264, 704), 620, false],
  [1180, 820, box(826, 442, 1164, 804), 620, false], [1100, 700, box(782, 382, 1084, 684), 596, false], [900, 700, box(563, 363, 884, 684), 620, true],
  [768, 1024, box(508, 764, 752, 1008), 500, true]]) {
  const seat = spectateBarSeat(map, w, h, leftward), size = Math.min(want, seat.max);
  const left = leftward ? 16 : (seat.x ?? w / 2) - size / 2;
  assert.ok(left >= 16 && left + size <= map.left - 8 + 1e-9, `${w}x${h}: the bar ${left}-${left + size}, the map from ${map.left}`);
  assert.ok(size >= 476, `${w}x${h}: wide enough to read (${size} px)`);
}
assert.equal(spectateBarSeat(box(1064, 500, 1424, 884), 1440, 900, false).x, null, '1440x900: room enough, the bar stays centred');
assert.equal(spectateBarSeat(null, 1440, 900, false), null);
assert.equal(spectateBarSeat(box(8, 74, 164, 230), 700, 900, false), null, 'a map in another corner');

// ---- Watch's bar on a landscape phone: beside the large map in the upper left corner, never under it on the sight
const upper = box(12, 8, 150, 146);
for (const [w, bar] of [[740, 508], [667, 508], [640, 508]]) {
  const seat = rideBarSeat(upper, bar, w, 12), size = Math.min(bar, seat.max);
  assert.ok(seat.x - size / 2 >= upper.right + 8 && seat.x + size / 2 <= w - 12 + 1e-9, `${w}: the bar ${seat.x - size / 2}-${seat.x + size / 2}`);
  // (measured again at the width it was given, the seat stands: the layout reads its own bar back)
  assert.deepEqual(rideBarSeat(upper, size, w, 12), seat, `${w}: settles`);
}
assert.equal(rideBarSeat(upper, 508, 844, 12), null, '844: the centred bar clears the map');
assert.equal(rideBarSeat(box(12, 8, 104, 100), 508, 740, 12), null, '740 with the map at rest: centred');
assert.equal(rideBarSeat(upper, 508, 610, 12), null, '610: too little room beside it, under the map');
assert.equal(rideBarSeat(null, 508, 740, 12), null);
{
  // (up to 600 px wide the seat drops its word, and the bar reads at 380 px: at 568x320 it wrapped to two rows over the sight)
  const small = box(12, 8, 119, 115), seat = rideBarSeat(small, 456, 568, 12);
  assert.deepEqual(seat, { max: 429, x: 341.5 }, '568: beside the map, to the right margin');
  assert.deepEqual(rideBarSeat(small, 429, 568, 12), seat, '568: settles');
  assert.equal(rideBarSeat(box(12, 8, 180, 176), 456, 568, 12), null, '568: under the least, under the map');
}

// ---- the layout uses them, and both width classes that size the bar by hand keep the cap
const layout = readFileSync('src/ui/battleHudLayout.ts', 'utf8'), surfaces = readFileSync('src/ui/responsiveSurfaces.css', 'utf8');
assert.match(layout, /besideCap, thumbMapCap\(width, height\)\)/, 'the map\'s cap takes it');
for (const band of ['laptop', 'tablet']) {
  const rule = surfaces.split(`body[data-cot-width='${band}'] .cot-spec{`)[1].split('}')[0];
  assert.ok(rule.includes('var(--hud-spec-max,100vw)'), `${band}: the spectate bar keeps off the map`);
}
// Watch's bar hangs under a map in the upper half alone: the large map in the lower corner starts over the middle too, and
// sent the bar, DRIVE with it, off the floor at 1280x720 and 1366x768
assert.match(layout, /crosses\(fixedMap\) && \(fixedMap\.top \+ fixedMap\.bottom\) \/ 2 < height \/ 2 \? fixedMap\.bottom : 0/, 'the Watch bar\'s seat');

console.log('cornerMapPlan: PASS');
