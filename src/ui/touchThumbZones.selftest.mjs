// mobile-controls-283: the phone's thumb zones (touchThumbZones.ts). Each case is a phone screen with its instruments at
// the places battleHudLayout.ts measures; the plan must keep every seat apart, on its thumb's half, inside the safe area
// and in reach of its thumb's rest (the registered rule C6: the right thumb's actions within 170 px of FIRE's centre).
import assert from 'node:assert/strict';
import { allSeated, arcSeats, planThumbZones, rideRow, seatSight, sightStrip, traySeats } from './touchThumbZones.ts';
import { ARC_GAP, rectShape, roundShape, shapesMeet, TOUCH_HIT_PAD, touchHitRect } from './touchHitAreas.ts';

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

// mobile-hpbars-284 (Main's ruling 2026-12-10): no seat stands in the sight's strip, where the target plate and the hull
// bars round the sight draw; where the left kit then does not fit, the speedometer leaves first, then the map yields as far
// as the kit needs, then the tiles after the first fold into a tray. Free look and the first consumable never fold. The
// windows are the battle-hud-layout fixture's markers state as battleHudLayout.ts measures it.
const STANDARD = KITS[0];
const ringR = (w, h) => Math.min(w, h) * 0.15;
const WINDOWS = {
  '375x667': { width: 375, height: 667, tile: 52, fire: box(273, 547, 355, 629), stick: box(14, 543, 114, 643), speedometer: box(14, 423, 92, 501),
    map: { box: box(12, 108, 104, 200), label: null }, avoid: [box(131, 619, 244, 659), box(309, 74, 375, 122), box(80, 0, 295, 36), box(105, 36, 271, 66)],
    expect: { speedometer: false, map: false, tray: true } },
  '390x844': { width: 390, height: 844, tile: 52, fire: box(288, 724, 370, 806), stick: box(14, 702, 132, 820), speedometer: box(14, 600, 92, 678),
    map: { box: box(12, 108, 104, 200), label: null }, avoid: [box(137, 796, 254, 836), box(324, 74, 390, 122), box(88, 0, 302, 36), box(112, 36, 278, 66)],
    expect: { speedometer: true, map: false, tray: false } },
  '568x320': { width: 568, height: 320, tile: 44, fire: box(478, 214, 554, 290), stick: box(12, 188, 120, 296), speedometer: box(126, 229, 199, 302),
    map: { box: box(12, 8, 118, 114), label: box(12, 118, 118, 141) }, avoid: [box(216, 272, 352, 312), box(502, 0, 568, 48), box(177, 0, 391, 48)],
    expect: { speedometer: false, map: true, tray: true } },
  '844x390': { width: 844, height: 390, tile: 44, fire: box(754, 284, 830, 360), stick: box(12, 258, 120, 366), speedometer: box(126, 299, 199, 372),
    map: { box: box(12, 8, 104, 100), label: null }, avoid: [box(347, 342, 497, 382), box(778, 0, 844, 48), box(315, 0, 529, 48), box(339, 48, 505, 78)],
    expect: { speedometer: true, map: false, tray: false } },
};
// (the near ally's hull bar where it slides left of the ring: its one clear seat, the probe's)
const BARS = { '375x667': box(41, 343, 169, 376), '390x844': box(49, 431, 177, 464) };
const planAt = (w, extra = {}) => planThumbZones({ ...STANDARD, ...w, safe: NO_SAFE, sight: sightStrip(w.width, w.height / 2, ringR(w.width, w.height)), ...extra });
// (the plan's boxes hold the tray's tile)
const seatBoxes = (z) => z.boxes;
const meets = (a, b) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
// (every control the kit shows has a seat, and none stands at the screen's corner: a full-width strip once left SCOPE
// and AUTO AIM no seat at 568x320, read as [0,0])
const unseated = (z) => ['ammo', 'autoAim', 'scope', 'freeLook'].filter((k) => !z[k] || (z[k].x <= 0 && z[k].y <= 0));
const keepsKit = (z, w, at) => {
  assert.deepEqual(unseated(z), [], `${at}: every control seated`);
  assert.ok(z.survival.length >= 1, `${at}: the first consumable seated`);
  assert.equal(z.survival.length + z.trayOpen.length, STANDARD.survival, `${at}: every tile seated or in the tray`);
  const strip = sightStrip(w.width, w.height / 2, ringR(w.width, w.height));
  for (const r of seatBoxes(z)) {
    assert.ok(!meets(r, strip), `${at}: no seat in the sight's strip (${JSON.stringify(r)})`);
    assert.ok(r.left >= 0 && r.top >= 0 && r.right <= w.width && r.bottom <= w.height, `${at}: a seat on the screen`);
  }
  // (their inscribed rounds, as above: the boxes lose which seats are round)
  // the open tray stays out of the strip too
  for (const p of z.trayOpen) {
    assert.ok(!meets(box(p.x - w.tile / 2, p.y - w.tile / 2, p.x + w.tile / 2, p.y + w.tile / 2), strip), `${at}: the open tray clear of the strip`);
  }
  const all = [...seatBoxes(z), ...z.trayOpen.map((p) => box(p.x - w.tile / 2, p.y - w.tile / 2, p.x + w.tile / 2, p.y + w.tile / 2))]
    .map((r) => ({ ...rectShape(r), round: true }));
  all.forEach((a, i) => all.slice(i + 1).forEach((b) => assert.ok(!shapesMeet(a, b, ARC_GAP - 0.5), `${at}: seats apart`)));
};
for (const [name, w] of Object.entries(WINDOWS)) {
  const z = planAt(w);
  keepsKit(z, w, name);
  assert.equal(z.speedometer, w.expect.speedometer, `${name}: the speedometer ${w.expect.speedometer ? 'keeps its place' : 'leaves'}`);
  assert.equal(z.mapSide !== null, w.expect.map, `${name}: the map ${w.expect.map ? 'yields' : 'keeps its size'}`);
  if (w.expect.map) assert.ok(z.mapSide < w.map.box.bottom - w.map.box.top, `${name}: the map yields`);
  assert.equal(!!z.tray, w.expect.tray, `${name}: ${w.expect.tray ? 'a tray' : 'no tray'}`);
}
// 844x390 keeps head's plan to the thousandth (10b059981b, its avoid list with the speedometer): the strip and the yields
// change nothing a window had room for
{
  const z = planAt(WINDOWS['844x390']), r = (p) => p && [+p.x.toFixed(3), +p.y.toFixed(3)];
  assert.deepEqual({ ammo: r(z.ammo), autoAim: r(z.autoAim), scope: r(z.scope), freeLook: r(z.freeLook), survival: z.survival.map(r),
    systemsFloor: +z.systemsFloor.toFixed(3) }, { ammo: [807.211, 235.733], autoAim: [740.168, 266.417], scope: [716.289, 328.624],
    freeLook: [46.046, 198.834], survival: [[114.987, 230.473], [114.546, 171.011], [169.582, 204.737], [206.12, 261]], systemsFloor: 197.733 },
  '844x390: head\'s plan');
}
for (const [name, bar] of Object.entries(BARS)) {
  for (const r of seatBoxes(planAt(WINDOWS[name]))) assert.ok(!meets(r, bar), `${name}: the near ally's bar seat clear`);
}

// each yield's threshold, the planner's own fit test on a family of windows (390 px wide portraits, 568 px wide short
// landscapes, their instruments where the layout stands them from the floor): one height each side
const portrait = (H) => ({ width: 390, height: H, tile: 52, fire: box(288, H - 120, 370, H - 38), stick: box(14, H - 142, 132, H - 24),
  speedometer: box(14, H - 244, 92, H - 166), map: { box: box(12, 108, 104, 200), label: null },
  avoid: [box(137, H - 48, 254, H - 8), box(324, 74, 390, 122), box(88, 0, 302, 36), box(112, 36, 278, 66)] });
const landscape = (H) => ({ width: 568, height: H, tile: 44, fire: box(478, H - 106, 554, H - 30), stick: box(12, H - 132, 120, H - 24),
  speedometer: box(126, H - 91, 199, H - 18), map: { box: box(12, 8, 118, 114), label: box(12, 118, 118, 141) },
  avoid: [box(216, H - 48, 352, H - 8), box(502, 0, 568, 48), box(177, 0, 391, 48)] });
const THRESHOLDS = [
  // [what, family, the least height it keeps at, what it reads]
  ['the speedometer keeps its place', portrait, 837, (z) => z.speedometer],
  ['no tray', portrait, 758, (z) => !z.tray],
  ['the map keeps its size', landscape, 426, (z) => z.mapSide === null],
];
for (const [what, family, from, holds] of THRESHOLDS) {
  for (const H of [from - 1, from]) {
    const w = family(H), z = planAt(w);
    keepsKit(z, w, `${w.width}x${H}`);
    assert.equal(!!holds(z), H >= from, `${w.width}x${H}: ${what} ${H >= from ? 'from' : 'only from'} ${from} px`);
  }
}
// (the least short landscape the HUD takes, 568x256: free look keeps its seat where no hit box its size holds)
keepsKit(planAt(landscape(256)), landscape(256), '568x256');

// controls: each rule is what holds the case
{
  // the strip: without it a seat takes the near ally's bar seat at 375x667 (at 390x844 the speedometer, kept at its own
  // place, was what took it: the lifted speedometer's cutover holds that case)
  const w = WINDOWS['375x667'];
  const z = planThumbZones({ ...STANDARD, ...w, safe: NO_SAFE });
  assert.ok(seatBoxes(z).some((r) => meets(r, BARS['375x667'])), 'control: without the strip a seat takes the 375x667 bar seat');
  // (i): a speedometer that never leaves folds a kit its leaving holds whole (390x800: no tray with it gone, a tray
  // with it kept)
  const mid = portrait(800), gone = planAt(mid), kept = planAt({ ...mid, speedometer: null, avoid: [...mid.avoid, mid.speedometer] });
  assert.ok(!gone.speedometer && !gone.tray, '390x800: the speedometer leaves and every tile seats');
  assert.ok(kept.tray, 'control: with the speedometer kept 390x800 folds its tiles into a tray');
  const s = WINDOWS['568x320'];
  // every control seated: a strip a bar past the ring toward FIRE too leaves 568x290's FREE LOOK no seat
  const short = landscape(290), strip290 = sightStrip(short.width, short.height / 2, ringR(short.width, short.height));
  assert.deepEqual(unseated(planAt(short)), [], '568x290: every control seated');
  const wide = { ...strip290, right: short.width / 2 + (short.width / 2 - strip290.left) };
  assert.ok(unseated(planAt(short, { sight: wide })).length, 'control: with the strip as wide toward FIRE 568x290 leaves a control unseated');
  // the open tray: a row beside its tile, clear of the controls but not of the strip, stands in it
  const entered = [];
  for (const [name, tw] of Object.entries({ ...WINDOWS, '568x256': landscape(256) })) {
    const tz = planAt(tw);
    if (!tz.tray) continue;
    const st = sightStrip(tw.width, tw.height / 2, ringR(tw.width, tw.height));
    const half = tw.tile / 2, from = { x: tz.tray.x, y: tz.tray.y, hw: half, hh: half, round: false };
    const others = [roundShape(tw.fire), roundShape(tw.stick), ...tz.boxes.map(rectShape).filter((o) => Math.hypot(o.x - from.x, o.y - from.y) > 1)];
    const open = traySeats(from, tz.trayOpen.length, tw.tile, others, box(8, 8, tw.width - 8, tw.height - 8));
    if (open.some((p) => meets(box(p.x - half, p.y - half, p.x + half, p.y + half), st))) entered.push(name);
  }
  // (568x320's row beside its tile already stands under the strip; 375x667's and 568x256's rise into it)
  assert.deepEqual(entered, ['375x667', '568x256'], 'control: without the strip the open tray enters it at 375x667 and 568x256');
  // (ii): without the tray 375x667's tiles overflow: the arc outside the strip holds fewer than the kit's four
  const p = WINDOWS['375x667'], pz = planAt(p);
  const strip = sightStrip(p.width, p.height / 2, ringR(p.width, p.height));
  const right = pz.boxes.filter((r) => r.left >= p.width / 2).map(rectShape);
  const look = touchHitRect(box(pz.freeLook.x - 28, pz.freeLook.y - 28, pz.freeLook.x + 28, pz.freeLook.y + 28));
  const arc = arcSeats({ anchor: roundShape(p.stick), seat: p.tile, round: false, count: STANDARD.survival, fromDeg: 100, toDeg: -10,
    avoid: [rectShape(strip), roundShape(p.fire), ...p.avoid.map(rectShape), rectShape(p.map.box), ...right, rectShape(look)],
    bounds: box(8, strip.top, p.width / 2 - ARC_GAP / 2, p.height - 8), ringStep: 4 });
  assert.ok(arc.length < STANDARD.survival, `control: without the tray 375x667 seats ${arc.length} of ${STANDARD.survival} tiles`);
}

// every button seated on the small phones, with and without the jump modes' three moves (291's layout receipt: at these
// windows a control the arcs did not hold stood at the screen's corner, and the systems row ran under the menu button).
// The numbers are the fixture's, as battleHudLayout.ts measures them in mode-standard and mode-mars.
{
  const TOP = (w) => box(w / 2 - 107, 0, w / 2 + 107, 36), LAND_TOP = (w) => box(w / 2 - 107, 0, w / 2 + 107, 48);
  const row = (left, right) => ({ ceiling: 56, tile: 44, row: { left, right, top: 4, bottom: 48 } });
  const SMALL = {
    '320x568': { width: 320, height: 568, tile: 52, fire: box(218, 448, 300, 530), stick: box(14, 456, 102, 544), speedometer: box(12, 340, 90, 418),
      map: { box: box(12, 108, 104, 200), label: null }, avoid: [box(108, 520, 212, 560), box(254, 74, 320, 122), TOP(320)], sight: box(-22, 184, 277, 334),
      systemsRoom: { ceiling: 130, tile: 52, row: null }, compact: [44, 44], beside: [false, false] },
    '360x640': { width: 360, height: 640, tile: 52, fire: box(258, 520, 340, 602), stick: box(14, 516, 114, 616), speedometer: box(12, 412, 90, 490),
      map: { box: box(12, 108, 104, 200), label: null }, avoid: [box(126, 592, 234, 632), box(294, 74, 360, 122), TOP(360)], sight: box(-8, 220, 297, 370),
      systemsRoom: { ceiling: 130, tile: 52, row: null }, compact: [null, null], beside: [false, false] },
    '375x667': { width: 375, height: 667, tile: 52, fire: box(273, 547, 355, 629), stick: box(14, 543, 114, 643), speedometer: box(12, 439, 90, 517),
      map: { box: box(12, 108, 104, 200), label: null }, avoid: [box(131, 619, 244, 659), box(309, 74, 375, 122), TOP(375)], sight: box(-3, 234, 305, 384),
      systemsRoom: { ceiling: 130, tile: 52, row: null }, compact: [null, null], beside: [false, false] },
    '568x256': { width: 568, height: 256, tile: 44, fire: box(496, 168, 554, 226), stick: box(12, 124, 120, 232), speedometer: box(126, 165, 199, 238),
      map: { box: box(12, 8, 96, 92), label: box(12, 96, 118, 119) }, avoid: [box(216, 208, 352, 248), box(502, 0, 568, 48), LAND_TOP(568)],
      sight: box(112, 28, 401, 178), notices: box(216, 177, 352, 208), systemsRoom: row(401, 494), compact: [null, 44], beside: [true, true] },
    '568x320': { width: 568, height: 320, tile: 44, fire: box(478, 214, 554, 290), stick: box(12, 188, 120, 296), speedometer: box(126, 229, 199, 302),
      map: { box: box(12, 8, 118, 114), label: box(12, 118, 118, 141) }, avoid: [box(216, 272, 352, 312), box(502, 0, 568, 48), LAND_TOP(568)],
      sight: box(102, 60, 401, 210), notices: box(216, 219, 352, 272), systemsRoom: row(401, 494), compact: [null, null], beside: [true, true] },
    '667x375': { width: 667, height: 375, tile: 44, fire: box(577, 269, 653, 345), stick: box(12, 243, 120, 351), speedometer: box(126, 284, 199, 357),
      map: { box: box(12, 8, 104, 100), label: null }, avoid: [box(259, 327, 409, 367), box(601, 0, 667, 48), LAND_TOP(667)],
      sight: box(143, 88, 451, 238), notices: box(266, 255, 402, 327), systemsRoom: row(451, 593), compact: [null, null], beside: [false, false] },
    '844x300': { width: 844, height: 300, tile: 44, fire: box(754, 194, 830, 270), stick: box(12, 168, 120, 276), speedometer: box(126, 209, 199, 282),
      map: { box: box(12, 8, 118, 114), label: box(12, 118, 118, 141) }, avoid: [box(347, 252, 497, 292), box(778, 0, 844, 48), LAND_TOP(844)],
      sight: box(243, 50, 539, 200), notices: box(354, 206, 490, 252), systemsRoom: row(628, 770), compact: [null, null], beside: [false, true] },
  };
  // the open ammunition: two shells more, 56 px apart, leftward from the 52 px tile (touchControls.ts)
  const rack = (p) => box(p.x - 26 - 2 * 56, p.y - 26, p.x + 26, p.y + 26);
  for (const [name, { compact, beside, ...w }] of Object.entries(SMALL)) {
    [0, 3].forEach((moves, k) => {
      const at = `${name}, ${moves} moves`, z = planThumbZones({ ...STANDARD, ...w, moves, safe: NO_SAFE });
      assert.deepEqual(unseated(z), [], `${at}: every control seated`);
      assert.equal(z.moves.length, moves, `${at}: every move seated`);
      assert.equal(z.survival.length + z.trayOpen.length, STANDARD.survival, `${at}: every tile seated or in the tray`);
      assert.equal(z.compact, compact[k], `${at}: ${compact[k] ? 'the 44 px seats' : 'full seats'}`);
      assert.equal(z.systemsBeside, beside[k], `${at}: the systems ${beside[k] ? 'beside the menu button' : 'on the right cluster'}`);
      for (const r of z.boxes) {
        assert.ok(r.left >= 0 && r.top >= 0 && r.right <= w.width && r.bottom <= w.height, `${at}: a seat on the screen`);
        assert.ok(Math.min(r.right - r.left, r.bottom - r.top) >= 44 - 1e-6, `${at}: no seat under 44 px`);
        for (const o of w.avoid) assert.ok(!meets(r, o), `${at}: a seat clear of the instruments (${JSON.stringify([r, o])})`);
        if (w.notices) assert.ok(!meets(r, w.notices), `${at}: a seat clear of the alert's band (${JSON.stringify(r)})`);
      }
      const rounds = [roundShape(w.fire), roundShape(w.stick), ...z.boxes.map((r) => ({ ...rectShape(r), round: true }))];
      rounds.forEach((a, i) => rounds.slice(i + 1).forEach((b) => assert.ok(!shapesMeet(a, b, ARC_GAP - 0.5), `${at}: seats apart`)));
      for (const p of [z.ammo, z.autoAim, z.scope, ...z.moves]) {
        assert.ok(Math.hypot(p.x - (w.fire.left + w.fire.right) / 2, p.y - (w.fire.top + w.fire.bottom) / 2) <= 170, `${at}: a right seat in reach of FIRE`);
      }
      // (an open rack hides AUTO AIM and SCOPE, never a move)
      const half = (z.compact ?? 52) / 2, open = rack(z.ammo);
      for (const p of z.moves) assert.ok(!meets(open, box(p.x - half, p.y - half, p.x + half, p.y + half)), `${at}: the open rack clear of the moves`);
      if (z.systemsBeside) assert.ok(w.systemsRoom.row, `${at}: the systems beside the menu only where the row has room`);
    });
  }
  // control: a row with no room leaves the systems on the cluster
  const { compact: _c, beside: _b, ...short } = SMALL['568x320'];
  assert.equal(planThumbZones({ ...STANDARD, ...short, moves: 3, safe: NO_SAFE, systemsRoom: { ...short.systemsRoom, row: null } }).systemsBeside, false,
    'control: with no row beside the menu the systems stay on the cluster');
}

// (291.1) the seats and the sight settle: the chase raises its sight for seats that stand high and lowers it for seats
// that stand low, which on 291 moved the whole phone HUD between two places for ever
{
  const settle = (raise, passes = 12) => {
    let held = null, sightY = 422;
    const planned = [];
    for (let i = 0; i < passes; i++) { held = seatSight(held, 'k', sightY); planned.push(held.y); sightY = raise(held.y); }
    return planned;
  };
  // the 390x844 case: planned for the low sight the seats raise it, planned for the high one they lower it
  assert.deepEqual(settle((y) => (y > 350 ? 304 : 405)).slice(2), Array(10).fill(405), 'a rise that falls back leaves the seats planned for the low sight');
  assert.deepEqual(settle(() => 304).slice(1), Array(11).fill(304), 'a sight that stays risen has the seats follow it');
  const drift = settle((y) => (y > 350 ? 304 : y + 101 + 3));
  assert.ok(drift.slice(2).every((y, i, all) => i === 0 || y >= all[i - 1]), 'after a fall the seats never follow a rise again');
  const held = seatSight(seatSight(seatSight(null, 'k', 422), 'k', 304), 'k', 405);
  assert.equal(seatSight(held, 'k', 304), held, 'the low sight holds');
  assert.equal(seatSight(held, 'other', 304).y, 304, 'another window or kit starts again');
}

// (waste-292) riding along in Watch: the left kit in one row under the feed, the feed's rows kept, nothing met. Each window
// is the layout fixture's watch-ride as battleHudLayout.ts measures it: where the feed starts, the speedometer, the hull
// plate and the controls on the right.
{
  const RIDE = [
    { name: '844x390', feedTop: 132, gauge: box(126, 299, 199, 372), hull: box(347, 342, 497, 382), right: box(688, 145, 834, 254), rows: 3 },
    { name: '932x430', feedTop: 132, gauge: box(126, 339, 199, 412), hull: box(391, 382, 541, 422), right: box(825, 149, 921, 302), rows: 3 },
    { name: '740x360', feedTop: 132, gauge: box(126, 269, 199, 342), hull: box(295, 312, 445, 352), right: box(584, 128, 729, 232), rows: 3 },
    { name: '667x375', feedTop: 154, gauge: box(126, 284, 199, 357), hull: box(259, 327, 409, 367), right: box(511, 143, 656, 247), rows: 3 },
    // (the feed starts under the objective's label, which hangs under the map there)
    { name: '568x320', feedTop: 150, gauge: box(126, 229, 199, 302), hull: box(216, 272, 352, 312), right: box(412, 102, 557, 206), rows: 1 },
  ];
  for (const { name, feedTop, gauge, hull, right, rows } of RIDE) {
    const [width, height] = name.split('x').map(Number), ring = Math.min(width, height) * 0.15;
    const avoid = [rectShape(gauge), rectShape(hull), rectShape(right), { x: width / 2, y: height / 2, hw: ring, hh: ring, round: true }];
    const row = rideRow({ width, height, safe: NO_SAFE, feedTop, feedPitch: 29, floor: gauge.top, tile: 44, count: 4, freeLook: true, avoid });
    assert.ok(row && row.freeLook && row.survival.length === 4, `${name}: free look and the four tiles have their seats`);
    const seats = [{ ...row.freeLook, hw: 28, hh: 28, round: true }, ...row.survival.map((c) => ({ ...c, hw: 22, hh: 22, round: false }))];
    assert.ok(seats.every((seat) => seat.y === seats[0].y) && seats.every((seat, i) => i === 0 || seat.x > seats[i - 1].x), `${name}: in one row, in order`);
    seats.forEach((seat, i) => { for (const other of [...avoid, ...seats.slice(i + 1)]) assert.ok(!shapesMeet(seat, other, 6), `${name}: seat ${i} stands clear`); });
    assert.ok(seats.every((seat) => seat.x - seat.hw >= 12 && seat.y + seat.hh <= height - 8), `${name}: on the screen`);
    assert.ok(row.top >= feedTop + (rows ? rows * 29 - 3 + 8 : 0), `${name}: ${rows} feed rows stand over the row (it starts at ${row.top})`);
  }
  assert.equal(rideRow({ width: 844, height: 390, safe: NO_SAFE, feedTop: 132, feedPitch: 29, floor: 299, tile: 44, count: 12, freeLook: true, avoid: [] }), null, 'a kit no row holds goes back to the arc');
}

// (driving from Watch, 2026-12-31: the kit keeps off the bar's row only where every control still has a seat)
{
  const at = { x: 1, y: 1 }, input = { moves: 1, keepHeavySeat: false, ammo: true, autoAim: true, scope: true, freeLook: true, survival: 3 };
  const zones = { moves: [at], heavySeat: null, ammo: at, autoAim: at, scope: at, freeLook: at, survival: [at], trayOpen: [at, at] };
  assert.ok(allSeated(input, zones), 'every control seated, two in the tray');
  for (const lost of [{ scope: null }, { freeLook: null }, { moves: [] }, { trayOpen: [at] }]) assert.ok(!allSeated(input, { ...zones, ...lost }), `${Object.keys(lost)[0]} lost`);
}

console.log('touchThumbZones.selftest: seats apart, on their halves, in the safe area and in reach (4 screens x 4 kits); the sight\'s strip and the open tray clear, every control seated and the yields in order at 4 windows, 568x290, 568x256 and 3 thresholds, 844x390 as head, with 6 controls passed');
