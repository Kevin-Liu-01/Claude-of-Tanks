// The phone controller's layout (docs/PHONE-CONTROLLER.md "Modes"; owner 2026-11-20: "big buttons and surface areas for
// all capabilities ... so you can play all special modes from couch/mobile controller mode"). Every mode has a layout;
// every key sends a real input action, hold or command, wears a real glyph and has its words in both languages; every
// capability a keyboard player has is on the phone in some mode (or named as kept off it, with the reason); the AC-130
// and the binoculars never send the scope's toggle; and the desktop grants each mode's optional keys from the game's own
// facts (a tank's kit, a mode's grants, a couch seat's few, Watch's and death's keys).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ACTION_DEFS } from '../game/input.ts';
import { PAD_ACTS, PAD_DECK_PLACES, PAD_GUN_MARGIN, PAD_GUN_SEAT, PAD_LAYOUTS, PAD_RETICLE_MIN, padActBit, padActGranted, padColumns, padGunSeats, padVisible } from './padLayout.ts';
import { touchHitRect } from '../ui/touchHitAreas.ts';
import { ARC_GAP, shapesMeet } from '../ui/touchThumbZones.ts';
import { PAD_COMMANDS, PAD_HOLD_ACTIONS, PAD_MODES, PAD_STRIKE_PICKS, PAD_TAP_ACTIONS, readPadCtl } from './padProtocol.ts';
import { padActsMask } from './padDesk.ts';
import { padGrants, padStatusOf } from './padReceiver.ts';

const en = JSON.parse(readFileSync(new URL('../ui/i18nCatalog.en-US.json', import.meta.url), 'utf8'));
const zh = JSON.parse(readFileSync(new URL('../ui/i18nCatalog.zh-CN.json', import.meta.url), 'utf8'));
const sprite = new Set([...readFileSync(new URL('../ui/icons/spriteIndex.ts', import.meta.url), 'utf8').matchAll(/\|\s*'([A-Za-z0-9]+)'/g)].map((m) => m[1]));
const said = (key, where) => { assert.ok(key in en, `${where}: ${key} has English words`); assert.ok(key in zh, `${where}: ${key} has Chinese words`); };

assert.deepEqual(Object.keys(PAD_LAYOUTS).sort(), [...PAD_MODES].sort(), 'every mode has a layout');
assert.ok(PAD_ACTS.length <= 31, 'the grant mask fits a status integer');
assert.equal(new Set(PAD_ACTS).size, PAD_ACTS.length);

const reached = new Set();
for (const mode of PAD_MODES) {
  const layout = PAD_LAYOUTS[mode];
  const controls = [...layout.left, ...layout.right, ...layout.stickKeys, ...layout.fireKeys, ...(Array.isArray(layout.deck) ? layout.deck : [])];
  const ids = controls.map((control) => control.id);
  assert.equal(new Set(ids).size, ids.length, `${mode}: every key is there once`);
  for (const control of controls) {
    const where = `${mode}/${control.id}`;
    const send = control.send;
    if ('tap' in send) { assert.ok(PAD_TAP_ACTIONS.includes(send.tap), `${where} taps a pad tap action`); reached.add(send.tap); }
    else if ('hold' in send) { assert.ok(PAD_HOLD_ACTIONS.includes(send.hold), `${where} holds a pad hold action`); reached.add(send.hold); }
    else {
      assert.ok(PAD_COMMANDS.includes(send.cmd), `${where} sends a command`);
      const message = readPadCtl(JSON.stringify(send.n === undefined ? { k: 'cmd', c: send.cmd } : { k: 'cmd', c: send.cmd, n: send.n }));
      assert.ok(message, `${where}'s command reads on the desktop`);
    }
    if (control.optional) assert.ok(PAD_ACTS.includes(control.id), `${where} is optional, so it has a grant bit`);
    assert.ok(sprite.has(control.glyph), `${where} wears a sprite glyph (${control.glyph})`);
    said(control.label, where);
    if (control.short) said(control.short, where);
  }
  for (const [name, key] of Object.entries({ stick: layout.thumbs.stick, aim: layout.thumbs.aim, fire: layout.thumbs.fire?.label })) {
    if (key) said(key, `${mode}/${name}`);
  }
  if (layout.thumbs.fire) { assert.ok(sprite.has(layout.thumbs.fire.glyph)); reached.add(layout.thumbs.fire.hold); }
  if (layout.thumbs.stick) for (const id of ['forward', 'back', 'left', 'right']) reached.add(id);
  if (layout.deck === 'shells') for (const id of ['shell1', 'shell2', 'shell3']) reached.add(id);
  if (layout.note) said(layout.note, `${mode}/note`);
}

// the AC-130 steps its zoom every frame the scope's toggle reads down (engine/aerialCamera.ts), and in the binoculars the
// toggle drops the view: neither mode may send it
for (const mode of ['gunship', 'strike', 'drone']) {
  const layout = PAD_LAYOUTS[mode];
  const all = [...layout.left, ...layout.right, ...layout.stickKeys, ...layout.fireKeys, ...(Array.isArray(layout.deck) ? layout.deck : [])];
  assert.ok(!all.some((control) => 'tap' in control.send && control.send.tap === 'sniperToggle'), `${mode} never sends sniperToggle`);
}
// Watch reads its climb, descend and boost with isDown: they are holds, never taps
const watchHolds = PAD_LAYOUTS.watch.left.map((control) => control.send.hold);
assert.deepEqual(watchHolds, ['handbrake', 'reloadMagazine', 'sniperToggle'], 'Watch\'s climb, descend and boost are holds');
// the binoculars' six call-ins, by number
assert.deepEqual(PAD_LAYOUTS.strike.deck.map((control) => control.send.n), [...Array(PAD_STRIKE_PICKS).keys()]);
// the drone has no gun: FIRE stands down
assert.equal(PAD_LAYOUTS.drone.thumbs.fire, null);

// Every capability a keyboard player has is on the phone in some mode; the game screen's own panels are on Options; the
// ones kept off it are named with the reason.
const OPTIONS_SCREEN = ['minimapZoom', 'shotLog', 'networkPanel'];
const KEPT_OFF = {
  leaveBattle: 'leaving a battle stays the computer\'s choice (phone-controller-266)',
  scuttle: 'destroying your own tank stays the computer\'s choice, as leaving does (death-flow-275)',
  settingsMenu: 'the top strip\'s pause sends the pause message, Escape\'s toggle',
  perfHud: 'a developer readout',
  photoMode: 'a picture is framed at the computer (its free camera drags and dollies on the stage); Settings\' Photo mode opens it (photo-mode-271b, settings-unify-278)',
  hideBattleUi: 'the minimal HUD is the desktop screen\'s own view (settings-unify-278 made its F10 a binding), not a battle action',
  freeCamera: 'its job (hold or toggle aim, free look) is the scope and Look keys',
};
const page = readFileSync(new URL('./padPage.ts', import.meta.url), 'utf8');
for (const id of OPTIONS_SCREEN) assert.ok(page.includes(`data-screen="${id}"`), `${id} is on Options`);
for (const { id } of ACTION_DEFS) {
  if (reached.has(id) || OPTIONS_SCREEN.includes(id) || id in KEPT_OFF) continue;
  assert.fail(`${id}: a keyboard player's action the phone cannot reach in any mode`);
}

// --- the grants (the desktop's side) -------------------------------------------------------------------------------
const granted = (mode, source) => padVisible([...PAD_LAYOUTS[mode].left, ...PAD_LAYOUTS[mode].right, ...PAD_LAYOUTS[mode].stickKeys,
  ...PAD_LAYOUTS[mode].fireKeys], padActsMask(padGrants(mode, source))).map((control) => control.id);
assert.equal(padActGranted(padActsMask(['smoke', 'drone']), 'drone'), true);
assert.equal(padActGranted(padActsMask(['smoke']), 'drone'), false);
assert.equal(padActBit('nothing'), 0);
const shell = (type, guided) => ({ type, ...(guided ? { guided } : {}) });
const tank = (id, shells = [shell('AP'), shell('HE')], gun = {}) => ({
  id: 'p1', combat: { destroyed: false, shellSlot: 0, ammo: [40, 20], reload: { t: 0, totalS: 6 } },
  spec: { id, gun: { shells, ...gun } }, state: { turretYaw: 0, speed: 0 },
});
const source = (player, extra = {}) => ({ battle: true, paused: false, sniper: false, player, shellCode: (type) => type, lockable: true, ...extra });

// an M1A1 (smoke, lights, one roof gun) in an Air Support battle: its kit, the lock, the binoculars, the armour view
{
  const keys = granted('tank', source(tank('m1a1'), { facts: { airSupport: true } }));
  for (const id of ['consumable1', 'consumable2', 'consumable3', 'smoke', 'lights', 'roofGun', 'autoAim', 'strikeView', 'hitboxOverlay',
    'sniperToggle', 'freeLook', 'handbrake']) assert.ok(keys.includes(id), `an M1A1 has ${id}`);
  for (const id of ['drone', 'atgm', 'reloadMagazine', 'specialAction', 'selfRight', 'zoomIn', 'rangeReset', 'watchSeat']) {
    assert.ok(!keys.includes(id), `an M1A1 here has no ${id}`);
  }
}
// a launcher with an autoloader, in the drone mode, scoped, on the Proving Ground: the ATGM, the reload, the drone, zoom
{
  const keys = granted('tank', source(tank('t90m', [shell('APFSDS'), shell('ATGM', true)], { autoloader: { rounds: 22 } }),
    { sniper: true, facts: { drone: true, range: true, jump: true } }));
  for (const id of ['atgm', 'reloadMagazine', 'drone', 'zoomIn', 'zoomOut', 'rangeReset', 'rangeMoving', 'selfRight']) {
    assert.ok(keys.includes(id), `this one has ${id}`);
  }
}
// a mode without consumables shows none
assert.ok(!granted('tank', source(tank('m1a1'), { facts: { consumables: false } })).includes('consumable1'));
// a couch seat: only what its seat controls honour (couchSeats.ts), never the lock, the drone or the binoculars
{
  const keys = granted('tank', source(tank('t90m', [shell('APFSDS'), shell('ATGM', true)], { autoloader: {} }),
    { lockable: false, facts: { couch: true, airSupport: true, drone: true } }));
  for (const id of ['autoAim', 'strikeView', 'drone', 'atgm', 'lights', 'roofGun', 'hitboxOverlay']) assert.ok(!keys.includes(id), `a couch seat has no ${id}`);
  for (const id of ['consumable1', 'smoke', 'reloadMagazine', 'zoomIn']) assert.ok(keys.includes(id), `a couch seat has ${id}`);
}
// the AC-130's drops; Watch's ride and seat keys; death's skip and steps
assert.deepEqual(granted('gunship', source(tank('m1a1'))).filter((id) => id.startsWith('supply')), ['supplyAmmo', 'supplyHeal']);
assert.ok(granted('watch', source(null, { facts: { watchRiding: true } })).includes('watchDrone'));
assert.ok(!granted('watch', source(null)).includes('watchDrone'), 'on the drone, no key flies off a tank');
assert.ok(granted('watch', source(null, { facts: { watchSeat: true } })).includes('watchSeat'));
assert.deepEqual(granted('dead', source(null, { facts: { killcam: true, spectating: true } })), ['killcamSkip', 'spectatePrev', 'spectateNext']);
assert.deepEqual(granted('dead', source(null, { facts: { killcam: true, couch: true } })), [], 'a couch seat skips nothing on the shared screen');
// the seat Watch hands over plays as a tank, with Leave
assert.ok(granted('tank', source(tank('m1a1'), { facts: { watchSeat: true } })).includes('watchSeat'));

// the status: the mode and the grants ride it; Watch and a destroyed player's killcam need no tank of their own
{
  const status = padStatusOf(source(tank('m1a1'), { mode: 'strike', facts: { airSupport: true } }));
  assert.equal(status.m, 'strike');
  assert.equal(readPadCtl(JSON.stringify({ k: 'status', s: status }))?.s.m, 'strike', 'the status reads on the phone');
  const watching = padStatusOf(source(null, { mode: 'watch', facts: { watchRiding: true } }));
  assert.equal(watching.m, 'watch');
  assert.ok(padActGranted(watching.a, 'watchDrone'));
  assert.equal(padStatusOf(source(null, { mode: 'tank' })), null, 'a tank mode with no tank is idle');
  const dead = padStatusOf(source(tank('m1a1'), {}));
  assert.equal(dead.m, 'tank', 'no mode given: a living tank');
  assert.equal(readPadCtl(JSON.stringify({ k: 'status', s: { ...status, m: 'tilt' } })), null, 'an unknown mode is refused');
  assert.ok(JSON.stringify({ k: 'status', s: status }).length < 480, 'a full status still fits one relay payload');
}

// (mobile-controls-283, PB4 and PC6) the sight's keys on their arc round FIRE (padGunSeats): every key of every mode's
// FIRE keys seats, each keeps the gap from FIRE, the other keys and the sight's edge, the first stands straight over FIRE,
// the scope, lock and look sit within a thumb's reach of FIRE's centre, the reticle clears them all, and a left-handed
// panel is the mirror. (mobile-controls-283, the redesign) the keys seat by their hit boxes, so no two keys' hit boxes,
// FIRE's or the Options key's in the sight's outer top corner ever meet, and none comes under that corner. The sights, with
// no top strip and no middle column, for each deck place (padLayout.ts PadDeckPlace): an 844 x 390 phone's (the edge's
// 286 x 372, the row's 335 x 308, FIRE 112), a 667 x 375 phone's (202 x 357, 247 x 297 under its 48 px row, FIRE 100, the narrow panel's),
// and a notched phone's (252 x 361, 301 x 297: its 21 px home bar).
{
  const SIGHTS = [['844x390 edge', 286, 372, 112], ['844x390 row', 335, 308, 112], ['667x375 edge', 202, 357, 100],
    ['667x375 row', 247, 297, 100], ['notched edge', 252, 361, 112], ['notched row', 301, 297, 112]];
  const hitOf = (q) => touchHitRect({ left: q.x - q.hw, top: q.y - q.hh, right: q.x + q.hw, bottom: q.y + q.hh });
  const meets = (p, q) => Math.min(p.right, q.right) - Math.max(p.left, q.left) > 0 && Math.min(p.bottom, q.bottom) - Math.max(p.top, q.top) > 0;
  const counts = new Map(PAD_MODES.map((mode) => [mode, PAD_LAYOUTS[mode].fireKeys.length]));
  assert.ok(PAD_LAYOUTS.tank.fireKeys.map((c) => c.id).slice(0, 3).join() === 'sniperToggle,autoAim,freeLook', 'the scope, the lock and the look come first');
  assert.ok(!PAD_LAYOUTS.tank.right.some((c) => c.id === 'autoAim'), 'the lock left the right column for FIRE\'s arc');
  for (const [name, w, h, size] of SIGHTS) {
    for (const hand of ['right', 'left']) {
      const x = hand === 'right' ? w - 8 - size / 2 : 8 + size / 2;
      const trigger = { x, y: h - 8 - size / 2, r: size / 2 };
      const anchor = { x: trigger.x, y: trigger.y, hw: trigger.r, hh: trigger.r, round: true };
      // the Options key (44 px, 8 px in from the sight's outer top corner) as its hit box
      const corner = touchHitRect(hand === 'right' ? { left: w - 52, top: 8, right: w - 8, bottom: 52 } : { left: 8, top: 8, right: 52, bottom: 52 });
      for (const [mode, count] of counts) {
        const where = `${name} ${hand} ${mode}`;
        const plan = padGunSeats({ w, h, trigger, count, hand, corner });
        assert.equal(plan.seats.length, count, `${where}: every FIRE key seats`);
        plan.seats.forEach((seat, i) => {
          assert.equal(seat.hw * 2, PAD_GUN_SEAT);
          assert.ok(seat.x - seat.hw >= PAD_GUN_MARGIN && seat.x + seat.hw <= w - PAD_GUN_MARGIN
            && seat.y - seat.hh >= PAD_GUN_MARGIN && seat.y + seat.hh <= h - PAD_GUN_MARGIN, `${where}: key ${i} inside the sight`);
          assert.ok(!shapesMeet(seat, anchor, ARC_GAP), `${where}: key ${i} keeps the gap from FIRE`);
          plan.seats.slice(i + 1).forEach((other, j) => assert.ok(!shapesMeet(seat, other, ARC_GAP), `${where}: keys ${i} and ${i + j + 1} keep the gap`));
          // the hit boxes: FIRE's (its collar's square holds the fire button's), the other keys', the corner key's
          assert.ok(!meets(hitOf(seat), { left: trigger.x - trigger.r, top: trigger.y - trigger.r, right: trigger.x + trigger.r, bottom: trigger.y + trigger.r }),
            `${where}: key ${i}'s hit box clear of FIRE's`);
          plan.seats.slice(i + 1).forEach((other, j) => assert.ok(!meets(hitOf(seat), hitOf(other)), `${where}: keys ${i} and ${i + j + 1}: hit boxes apart`));
          assert.ok(!meets(hitOf(seat), corner), `${where}: key ${i}'s hit box clear of the Options key's`);
        });
        if (count) assert.ok(Math.abs(plan.seats[0].x - trigger.x) < 1 && plan.seats[0].y < trigger.y, `${where}: the first key stands over FIRE`);
        if (mode === 'tank') {
          plan.seats.slice(0, 3).forEach((seat, i) => {
            const reach = Math.hypot(seat.x - trigger.x, seat.y - trigger.y);
            assert.ok(reach <= 150, `${where}: ${PAD_LAYOUTS.tank.fireKeys[i].id} within 150 px of FIRE (${reach.toFixed(0)})`);
          });
        }
        const r = plan.reticle;
        const box = { x: r.x, y: r.y, hw: r.size / 2, hh: r.size / 2, round: false };
        assert.ok(r.size === 0 || !meets({ left: r.x - r.size / 2, top: r.y - r.size / 2, right: r.x + r.size / 2, bottom: r.y + r.size / 2 }, corner),
          `${where}: the reticle clear of the Options key`);
        assert.ok(r.size === 0 || r.size >= PAD_RETICLE_MIN, `${where}: the reticle keeps ${PAD_RETICLE_MIN} px or shows none (${r.size})`);
        assert.ok(r.x - r.size / 2 >= 0 && r.x + r.size / 2 <= w && r.y - r.size / 2 >= 0 && r.y + r.size / 2 <= h, `${where}: the reticle inside the sight`);
        assert.ok([anchor, ...plan.seats].every((s) => !shapesMeet(box, s, 0)), `${where}: the reticle clears FIRE and its keys`);
        if (mode === 'tank') {
          // a tank without the zoom keys (the scope, the lock, the look): its sight keeps a full reticle
          const three = padGunSeats({ w, h, trigger, count: 3, hand, corner }).reticle;
          // (the deck's row costs a notched phone's sight its height: the reticle comes to 81 px there, named on Kevin's
          // stills; pinned so it cannot shrink further, and gone with the row if Kevin picks the edge)
          const floor = name === 'notched row' ? 81 : 88;
          assert.ok(three.size >= floor, `${where}: three keys leave a reticle of ${floor} px or more (${three.size.toFixed(0)})`);
        }
        if (hand === 'left') {
          const right = padGunSeats({ w, h, trigger: { ...trigger, x: w - trigger.x }, count, hand: 'right',
            corner: { left: w - corner.right, top: corner.top, right: w - corner.left, bottom: corner.bottom } });
          plan.seats.forEach((seat, i) => assert.ok(Math.abs(seat.x - (w - right.seats[i].x)) < 1e-6 && Math.abs(seat.y - right.seats[i].y) < 1e-6,
            `${where}: key ${i} mirrors the right hand's`));
        }
      }
    }
  }
}

console.log(`padLayout: PASS — ${PAD_MODES.length} modes laid out, every key a real action, command, glyph and word; every keyboard action reachable; grants by kit, mode, couch, Watch and death`);

// (mobile-controls-283) the deck's two places while Kevin picks one: on the edge the deck takes the right column's place,
// so a mode with a deck moves its right keys to the left; a mode without one, and the row, keep both columns
{
  assert.deepEqual([...PAD_DECK_PLACES], ['edge', 'row']);
  for (const mode of PAD_MODES) {
    const layout = PAD_LAYOUTS[mode];
    const deck = layout.deck === 'shells' || (Array.isArray(layout.deck) && layout.deck.length > 0);
    const row = padColumns(layout, 'row');
    assert.deepEqual([row.left, row.right], [layout.left, layout.right], `${mode}: the row keeps both columns`);
    const edge = padColumns(layout, 'edge');
    if (deck) assert.deepEqual([edge.left.map((c) => c.id), edge.right], [[...layout.left, ...layout.right].map((c) => c.id), []], `${mode}: on the edge the right keys join the left`);
    else assert.deepEqual([edge.left, edge.right], [layout.left, layout.right], `${mode}: no deck, both columns stay`);
  }
  // every hued key's hue is a badge token
  for (const mode of PAD_MODES) for (const c of [...PAD_LAYOUTS[mode].left, ...PAD_LAYOUTS[mode].right]) {
    if (c.hue) assert.match(c.hue, /^badge-(cons|equip)-[a-z]+$/, `${mode} ${c.id}: its hue is a badge token`);
  }
}
