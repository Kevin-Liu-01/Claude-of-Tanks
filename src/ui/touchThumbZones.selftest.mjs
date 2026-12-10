// mobile-controls-283: the phone's thumb zones (touchThumbZones.ts). Each case is a phone screen with its instruments at
// the places battleHudLayout.ts measures; the plan must keep every seat apart, on its thumb's half, inside the safe area
// and in reach of its thumb's rest (the registered rule C6: the right thumb's actions within 170 px of FIRE's centre).
import assert from 'node:assert/strict';
import { ARC_GAP, planThumbZones, shapesMeet, rectShape, roundShape } from './touchThumbZones.ts';
import { TOUCH_HIT_PAD, touchHitRect } from './touchHitAreas.ts';

const box = (left, top, right, bottom) => ({ left, top, right, bottom });
const NO_SAFE = { top: 0, right: 0, bottom: 0, left: 0 };
const SCREENS = [
  { name: 'phone landscape', width: 844, height: 390, fire: box(754, 284, 830, 360), stick: box(12, 258, 120, 366),
    avoid: [box(12, 8, 104, 100), box(347, 342, 497, 382), box(128, 300, 200, 372)] },
  { name: 'phone portrait', width: 390, height: 844, fire: box(288, 708, 370, 790), stick: box(14, 702, 132, 820),
    avoid: [box(12, 108, 104, 200), box(137, 795, 253, 835)] },
  { name: 'small landscape', width: 667, height: 375, tile: 44, fire: box(581, 273, 653, 345), stick: box(12, 255, 112, 355),
    avoid: [box(12, 8, 96, 92), box(270, 330, 400, 368)] },
  { name: 'notched landscape', width: 844, height: 390, safe: { top: 0, right: 47, bottom: 21, left: 47 },
    fire: box(707, 263, 783, 339), stick: box(59, 237, 167, 345), avoid: [box(59, 8, 151, 100)] },
];
const KITS = [
  // (free look on every kit but the drone's: Kevin 2026-12-08, "yes add a free look button for touch"; an aerial view hides it)
  { name: 'standard', ammo: true, autoAim: true, scope: true, freeLook: true, moves: 0, survival: 4 },
  { name: 'Turbo Ball', ammo: true, autoAim: true, scope: true, freeLook: true, moves: 3, survival: 1 },
  { name: 'Sword Tanks', ammo: false, autoAim: true, scope: true, freeLook: true, moves: 3, keepHeavySeat: true, survival: 1 },
  { name: 'drone', ammo: true, autoAim: false, scope: false, freeLook: false, moves: 0, survival: 4 },
];

for (const screen of SCREENS) {
  for (const kit of KITS) {
    const at = `${screen.name}, ${kit.name}`;
    const safe = screen.safe ?? NO_SAFE;
    const tile = screen.tile ?? 52;
    const zones = planThumbZones({ ...kit, width: screen.width, height: screen.height, safe, tile, fire: screen.fire,
      stick: screen.stick, avoid: screen.avoid });
    const fire = roundShape(screen.fire), stick = roundShape(screen.stick);
    const right = [...zones.moves, zones.heavySeat, zones.ammo, zones.autoAim, zones.scope].filter(Boolean);
    // every part shown has its seat
    assert.equal(zones.moves.length, kit.moves, `${at}: every move seated`);
    assert.equal(!!zones.heavySeat, !!kit.keepHeavySeat, `${at}: the heavy seat kept only when asked`);
    for (const k of ['ammo', 'autoAim', 'scope', 'freeLook']) assert.equal(!!zones[k], kit[k], `${at}: ${k} seated only when shown`);
    assert.equal(zones.survival.length, kit.survival, `${at}: every survival tile seated`);
    // the seats keep apart from each other, from both thumbs' rests and from every instrument: their inscribed rounds keep
    // the gap (the plan's boxes lose which seats are round: a lower bound), and no seat's box overlaps an instrument's
    const seats = zones.boxes.map(rectShape);
    const rests = [stick, fire, ...screen.avoid.map(rectShape)];
    seats.forEach((a, i) => {
      for (const b of [...seats.slice(i + 1), ...rests]) {
        const seat = !rests.includes(b);
        assert.ok(!shapesMeet({ ...a, round: true }, { ...b, round: seat || b === fire || b === stick }, ARC_GAP - 0.5), `${at}: seat ${i} keeps its gap`);
        if (!seat && b !== fire && b !== stick) assert.ok(!shapesMeet(a, b, 0), `${at}: seat ${i} overlaps no instrument`);
      }
    });
    // inside the safe area
    for (const r of zones.boxes) {
      assert.ok(r.left >= safe.left && r.top >= safe.top && r.right <= screen.width - safe.right && r.bottom <= screen.height - safe.bottom,
        `${at}: a seat inside the safe area (${JSON.stringify(r)})`);
    }
    // each thumb's half, and the right thumb's reach
    const mid = screen.width / 2;
    for (const p of right) {
      assert.ok(p.x - tile / 2 >= mid, `${at}: a right-thumb seat right of the midline (${p.x})`);
      const reach = Math.hypot(p.x - fire.x, p.y - fire.y);
      assert.ok(reach <= 170, `${at}: a right-thumb seat within 170 px of FIRE (${reach.toFixed(0)})`);
    }
    for (const p of zones.survival) assert.ok(p.x + tile / 2 <= mid, `${at}: a survival seat left of the midline (${p.x})`);
    // free look heads the stick's arc: the left thumb's, on the stick's first ring, over it
    if (zones.freeLook) {
      const p = zones.freeLook, reach = Math.hypot(p.x - stick.x, p.y - stick.y);
      assert.ok(p.x + 28 <= mid, `${at}: free look left of the midline (${p.x})`);
      // (its ring is its hit box's: a square 8 px wider each side, standing its half diagonal out)
      assert.ok(reach <= stick.hw + ARC_GAP + (28 + TOUCH_HIT_PAD) * Math.SQRT2 + 1, `${at}: free look on the stick's first ring (${reach.toFixed(0)})`);
      assert.ok(p.y < stick.y - stick.hw, `${at}: free look over the stick, the thumb's first reach up (${p.y.toFixed(0)})`);
      // its hit box meets no other control's: every seat's, FIRE's and the stick's (touchHitAreas.ts touchHitRect)
      const hit = touchHitRect({ left: p.x - 28, top: p.y - 28, right: p.x + 28, bottom: p.y + 28 });
      const others = [screen.fire, screen.stick, ...zones.boxes.filter((r) => Math.abs((r.left + r.right) / 2 - p.x) > 0.5 || Math.abs((r.top + r.bottom) / 2 - p.y) > 0.5)];
      for (const o of others.map((r) => touchHitRect(r))) {
        assert.ok(hit.right <= o.left || hit.left >= o.right || hit.bottom <= o.top || hit.top >= o.bottom,
          `${at}: free look's hit box meets no other (${JSON.stringify(o)})`);
      }
    }
    // the first right seat stands over FIRE: the thumb's first reach is straight up
    if (right.length) assert.ok(right[0].y < fire.y - fire.hw && Math.abs(right[0].x - fire.x) < fire.hw, `${at}: the first seat over FIRE`);
    // the systems stand on the right cluster
    assert.ok(zones.systemsFloor < Math.min(...[screen.fire, ...zones.boxes.filter((r) => r.right > screen.width - safe.right - 128)].map((r) => r.top)),
      `${at}: the systems floor above the right cluster`);
  }
}

// the midline is the rule: without it (one wide half) a portrait phone's survival arc walks under the right thumb's seats
{
  const portrait = SCREENS[1];
  const wide = planThumbZones({ ...KITS[0], width: portrait.width * 2, height: portrait.height, safe: NO_SAFE, fire: portrait.fire,
    stick: portrait.stick, avoid: portrait.avoid });
  assert.ok(wide.survival.some((p) => p.x + 26 > portrait.width / 2), 'control: with the midline moved away a survival seat crosses the portrait midline');
}

console.log('touchThumbZones.selftest: seats apart, on their halves, in the safe area and in reach (4 screens x 4 kits) passed');
