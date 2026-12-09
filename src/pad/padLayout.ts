/**
 * The phone controller's layout (docs/PHONE-CONTROLLER.md "Controls"; owner 2026-11-20: "use joysticks buttons in specific
 * areas, big buttons and surface areas for all capabilities, special sections from left and right for the special
 * abilities, so you can play all special modes from couch/mobile controller mode"). Pure and Node-runnable: the page
 * renders it, padLayout.selftest.mjs checks it.
 *
 * The zones, the same in every mode, mirrored for a left-handed player. (mobile-controls-283; Kevin 2026-12-08: "we
 * dont need this whole top row right? ... make buttons less wide, or not have the ammo in middle") no top strip: Pause
 * and Options stand in the two pads' outer top corners, the link shows only when it is bad; the deck left the middle,
 * so the two pads are wider. Two places for the deck while Kevin picks one (PadDeckPlace):
 *
 *   edge: ┌──────┬──────────────────┬──────────────────┬──────┐   row: ┌──────┬────────────────┬────────────────┬──────┐
 *         │ LEFT │ left thumb:      │ right thumb:     │ DECK │        │ LEFT │ left thumb:    │ right thumb:   │RIGHT │
 *         │ and  │ the stick and    │ the aim area,    │ (the │        │ keys │ the stick and  │ the aim area,  │ keys │
 *         │ RIGHT│ its hold key     │ FIRE             │ edge)│        │      │ its hold key   ├────────────────┤      │
 *         │ keys │                  │                  │      │        │      │                │ DECK (a row)   │      │
 *         └──────┴──────────────────┴──────────────────┴──────┘        └──────┴────────────────┴────────────────┴──────┘
 *
 * The desktop says which mode it is in and which of a mode's controls this player has (the status's `m` and `a`,
 * padProtocol.ts); the page lays out that mode's controls and nothing else, so the thumbs never meet a dead key.
 */
import type { PadCommand, PadHoldAction, PadMode, PadTapAction } from './padProtocol.ts';
import { ARC_GAP, shapeBox, shapesMeet, type ZoneRect, type ZoneShape } from '../ui/touchThumbZones.ts';
import { TOUCH_HIT_PAD } from '../ui/touchHitAreas.ts';

/** What a control sends: a tap (an input action pressed once), a hold (pressed while a finger is on it), or a command
 *  the input actions have no id for (Watch's tank picks, a call-in past the third). */
export type PadSend =
  | { tap: PadTapAction }
  | { hold: PadHoldAction }
  | { cmd: PadCommand; n?: number };

export interface PadControl {
  /** Unique within a mode; also the bit name the desktop's `a` mask grants (padActBit) when `optional`. */
  id: string;
  send: PadSend;
  /** The glyph's sprite id (src/ui/icons/spriteIndex.ts) and its name's i18n key. */
  glyph: string;
  label: string;
  /** The key's own short word where the full name (`label`, its accessible name) would not fit a thumb key. */
  short?: string;
  /** Shown only when the desktop grants it (the status's `a`): a vehicle's own kit, a mode's grants. */
  optional?: boolean;
  /** Lit while the desktop's status says so. */
  lit?: 'sniper' | 'lock';
  /** (mobile-controls-283; Kevin 2026-12-08: "use more colors") the glyph's hue: the item badge's category token
   *  (src/ui/tokens/surface-badge.css), a consumable's its category's, a system's its equipment category's. */
  hue?: PadHue;
}

/** The badge hues a key's glyph may wear (tokens.json component.surface-badge). */
export type PadHue =
  | 'badge-cons-repair' | 'badge-cons-crew' | 'badge-cons-fire'
  | 'badge-equip-firepower' | 'badge-equip-recon' | 'badge-equip-mobility' | 'badge-equip-protection';

/** What the two thumbs and FIRE mean in a mode (their names, for the guide and assistive tech). */
export interface PadThumbs {
  /** The left stick: i18n key of its name; null where it moves nothing. */
  stick: string | null;
  /** The right area: i18n key; null where it aims nothing. */
  aim: string | null;
  /** FIRE: its glyph and name, or null where there is nothing to fire. */
  fire: { glyph: string; label: string; hold: PadHoldAction } | null;
}

export interface PadModeLayout {
  thumbs: PadThumbs;
  /** The special columns along the left and right edges, top to bottom. */
  left: PadControl[];
  right: PadControl[];
  /** Under the left thumb, beside the stick (brake, climb). */
  stickKeys: PadControl[];
  /** Over FIRE, under the right thumb (scope, look, zoom). */
  fireKeys: PadControl[];
  /** The centre deck: the rounds (filled from the status's shells) or the call-ins. */
  deck: 'shells' | PadControl[] | null;
  /** The line the deck shows when the mode has nothing to drive (an i18n key). */
  note?: string;
}

const tap = (id: PadTapAction, glyph: string, label: string, extra: Partial<PadControl> = {}): PadControl =>
  ({ id, send: { tap: id }, glyph, label, ...extra });
const hold = (id: PadHoldAction, glyph: string, label: string, extra: Partial<PadControl> = {}): PadControl =>
  ({ id, send: { hold: id }, glyph, label, ...extra });
const cmd = (id: string, c: PadCommand, glyph: string, label: string, n?: number, extra: Partial<PadControl> = {}): PadControl =>
  ({ id, send: n === undefined ? { cmd: c } : { cmd: c, n }, glyph, label, ...extra });

const FIRE = { glyph: 'fireGun', label: 'pad.fire', hold: 'fire' } as const;

// the tank's controls, shared by the tank and the seat Watch hands over
const SURVIVAL: PadControl[] = [
  tap('consumable1', 'repair', 'action.consumable1', { optional: true, short: 'pad.key.repair', hue: 'badge-cons-repair' }),
  tap('consumable2', 'medkit', 'action.consumable2', { optional: true, short: 'pad.key.medkit', hue: 'badge-cons-crew' }),
  tap('consumable3', 'extinguisher', 'action.consumable3', { optional: true, short: 'pad.key.extinguisher', hue: 'badge-cons-fire' }),
  tap('smoke', 'smoke', 'systems.smoke', { optional: true, hue: 'badge-equip-protection' }),
  tap('selfRight', 'rocket', 'hud.jump', { optional: true, hue: 'badge-equip-mobility' }),
  // turbo-spin-275 (Turbo Ball and Gravity): Turbo, and the air spin, greyed while the desktop says they are unavailable
  tap('turbo', 'turbo', 'hud.turbo', { optional: true, hue: 'badge-equip-mobility' }),
  tap('airSpin', 'airSpin', 'hud.airSpin', { optional: true, hue: 'badge-equip-mobility' }),
];
const SYSTEMS: PadControl[] = [
  tap('strikeView', 'modeAirSupport', 'airSupport.view', { optional: true, short: 'pad.key.support', hue: 'badge-equip-firepower' }),
  tap('drone', 'modeDrone', 'systems.drone', { optional: true, hue: 'badge-equip-recon' }),
  tap('atgm', 'missileRack', 'systems.atgm', { optional: true, hue: 'badge-equip-firepower' }),
  tap('roofGun', 'roofGun', 'systems.roofGun', { optional: true, hue: 'badge-equip-firepower' }),
  tap('specialAction', 'track', 'vehicleActions.suspension', { optional: true, hue: 'badge-equip-mobility' }),
  tap('reloadMagazine', 'autoloader', 'vehicleActions.reload', { optional: true, hue: 'badge-equip-firepower' }),
  tap('lights', 'lightbulb', 'systems.lights', { optional: true, hue: 'badge-equip-recon' }),
  tap('hitboxOverlay', 'toolHitbox', 'action.hitboxOverlay', { optional: true, short: 'pad.key.armor', hue: 'badge-equip-protection' }),
  tap('rangeReset', 'undo', 'action.rangeReset', { optional: true, short: 'pad.key.reset' }),
  tap('rangeMoving', 'shuffle', 'action.rangeMoving', { optional: true, short: 'pad.key.moving' }),
  cmd('watchSeat', 'watchSeat', 'player', 'pad.watch.leave', undefined, { optional: true }),
];
// (mobile-controls-283) the sight's keys sit on an arc round FIRE (padGunSeats), nearest first: the scope, the lock (it
// was the right column's top key, the longest reach from FIRE), the free look, then the zoom
const SCOPE_KEYS: PadControl[] = [
  tap('sniperToggle', 'scope', 'pad.scope', { lit: 'sniper' }),
  tap('autoAim', 'autoAim', 'pad.lock', { optional: true, lit: 'lock' }),
  hold('freeLook', 'freeLook', 'pad.look'),
  tap('zoomIn', 'zoomIn', 'pad.zoomIn', { optional: true }),
  tap('zoomOut', 'zoomOut', 'pad.zoomOut', { optional: true }),
];

const STRIKE_GLYPHS = ['strikeRecon', 'strikeArtillery', 'strikeStrafe', 'strikeBomb', 'rocket', 'modeAc130'] as const;
// (each name a whole key: the page's catalog carries the keys its modules spell out, tools/i18n-page-catalogs.mjs)
const STRIKE_NAMES = ['airSupport.short.recon', 'airSupport.short.artillery', 'airSupport.short.strafe', 'airSupport.short.bomb',
  'airSupport.short.missile', 'airSupport.short.gunship'] as const;

export const PAD_LAYOUTS: Readonly<Record<PadMode, PadModeLayout>> = Object.freeze({
  // nothing to drive: the menus, the Garage, a battle's report, a pause
  idle: { thumbs: { stick: null, aim: null, fire: null }, left: [], right: [], stickKeys: [], fireKeys: [], deck: null, note: 'pad.waitingBattle' },
  // a tank in battle (also the seat Watch hands over, with Leave on the right)
  tank: {
    thumbs: { stick: 'pad.tour.stick', aim: 'pad.aimPad', fire: FIRE },
    left: SURVIVAL,
    right: SYSTEMS,
    stickKeys: [hold('handbrake', 'handbrake', 'pad.brake')],
    fireKeys: SCOPE_KEYS,
    deck: 'shells',
  },
  // Air Support's binoculars: the right thumb lays the reticle on the ground, FIRE calls the strike, the deck picks the
  // call-in; the left thumb keeps driving (the crew drives on under the binoculars)
  strike: {
    thumbs: { stick: 'pad.tour.stick', aim: 'pad.strike.aim', fire: { glyph: 'modeAirSupport', label: 'airSupport.call', hold: 'fire' } },
    left: [],
    right: [cmd('strikeClose', 'strikeClose', 'close', 'airSupport.lower', undefined, { short: 'pad.key.lower' })],
    stickKeys: [hold('handbrake', 'handbrake', 'pad.brake')],
    fireKeys: [tap('zoomIn', 'zoomIn', 'pad.zoomIn'), tap('zoomOut', 'zoomOut', 'pad.zoomOut')],
    deck: STRIKE_NAMES.map((name, n) => cmd(`strike${n + 1}`, 'strikePick', STRIKE_GLYPHS[n]!, name, n)),
  },
  // the drone (sim/aerialCombat.ts): the left stick flies it (back is slower, sideways strafes), the right thumb looks and
  // the drone flies where it looks (look down to descend), climb under the left thumb; it has no gun (it is the warhead),
  // so FIRE stands down; its view and the key that brings it home down the right
  drone: {
    thumbs: { stick: 'pad.fly', aim: 'pad.look', fire: null },
    left: [],
    right: [tap('aerialVision', 'visionInfrared', 'flight.view.action', { short: 'pad.key.view' }), tap('drone', 'modeDrone', 'pad.drone.home', { short: 'systems.drone.return' })],
    stickKeys: [hold('handbrake', 'moveForward', 'flight.climb')],
    fireKeys: [],
    deck: null,
  },
  // the AC-130: it flies its own orbit (no stick); the right thumb lays the guns, FIRE fires (held, full-auto), the deck
  // picks the gun (the shell keys), the zoom keys step the optics (never sniperToggle, which steps every frame it reads
  // down: aerialCamera.ts); the drops and the view down the right
  gunship: {
    thumbs: { stick: null, aim: 'pad.aimPad', fire: FIRE },
    left: [],
    right: [
      tap('aerialVision', 'visionInfrared', 'flight.view.action', { short: 'pad.key.view' }),
      tap('supplyAmmo', 'ammoRack', 'flight.supply.ammo', { optional: true, short: 'pad.key.ammoDrop' }),
      tap('supplyHeal', 'medkit', 'flight.supply.heal', { optional: true, short: 'pad.key.healDrop' }),
    ],
    stickKeys: [],
    fireKeys: [tap('zoomIn', 'zoomIn', 'pad.zoomIn'), tap('zoomOut', 'zoomOut', 'pad.zoomOut')],
    deck: 'shells',
  },
  // Watch (game/watchController.ts): the left stick moves the spectator drone, the right thumb looks; climb, descend and
  // boost are holds (the input layer's handbrake, reloadMagazine and sniperToggle, read with isDown), the zoom keys step
  // its speed; the tank picks down the right (the controller's own calls, as the touch bar's)
  watch: {
    thumbs: { stick: 'pad.watch.move', aim: 'pad.look', fire: null },
    left: [
      hold('handbrake', 'moveForward', 'flight.climb'),
      hold('reloadMagazine', 'moveBack', 'pad.watch.descend'),
      hold('sniperToggle', 'speed', 'pad.watch.boost'),
    ],
    right: [
      cmd('watchPrev', 'watchPrev', 'stepBack', 'pad.watch.prev'),
      cmd('watchNext', 'watchNext', 'stepForward', 'pad.watch.next'),
      cmd('watchRide', 'watchRide', 'vehicle', 'pad.watch.ride'),
      cmd('watchDrone', 'watchDrone', 'modeDrone', 'pad.watch.drone', undefined, { optional: true }),
      tap('autoAim', 'autoAim', 'pad.lock', { lit: 'lock' }),
      cmd('watchSeat', 'watchSeat', 'player', 'pad.watch.take', undefined, { optional: true }),
    ],
    stickKeys: [],
    fireKeys: [tap('zoomIn', 'zoomIn', 'pad.watch.faster'), tap('zoomOut', 'zoomOut', 'pad.watch.slower')],
    deck: null,
  },
  // destroyed: nothing drives; the killcam's replay can be skipped, and a spectator's camera steps from tank to tank
  dead: {
    thumbs: { stick: null, aim: null, fire: null },
    left: [],
    right: [
      cmd('killcamSkip', 'killcamSkip', 'chevronRight', 'killcam.skipReplay', undefined, { optional: true }),
      cmd('spectatePrev', 'spectatePrev', 'stepBack', 'pad.watch.prev', undefined, { optional: true }),
      cmd('spectateNext', 'spectateNext', 'stepForward', 'pad.watch.next', undefined, { optional: true }),
    ],
    stickKeys: [],
    fireKeys: [],
    deck: null,
    note: 'pad.destroyed',
  },
});

/** (mobile-controls-283) where the deck stands: a column down the fire hand's edge, the right keys joining the left
 *  ones ('edge'), or a row under the aim area, the side columns as they were ('row'). Kevin picks one from the stills;
 *  the other goes. */
export type PadDeckPlace = 'edge' | 'row';
export const PAD_DECK_PLACES: readonly PadDeckPlace[] = ['edge', 'row'];

/** The side columns for a deck place: on the edge the deck takes the right column's place, so its keys join the left. */
export function padColumns(layout: PadModeLayout, place: PadDeckPlace): { left: readonly PadControl[]; right: readonly PadControl[] } {
  const deck = layout.deck === 'shells' || (Array.isArray(layout.deck) && layout.deck.length > 0);
  return place === 'edge' && deck ? { left: [...layout.left, ...layout.right], right: [] } : { left: layout.left, right: layout.right };
}

/** Every optional control's grant bit, in one fixed order (the desktop's `a` mask; padLayout.selftest pins it fits). */
export const PAD_ACTS = [
  'consumable1', 'consumable2', 'consumable3', 'smoke', 'selfRight', 'autoAim', 'strikeView', 'drone', 'atgm', 'roofGun',
  'specialAction', 'reloadMagazine', 'lights', 'hitboxOverlay', 'rangeReset', 'rangeMoving', 'watchSeat', 'zoomOut',
  'zoomIn', 'supplyAmmo', 'supplyHeal', 'watchDrone', 'killcamSkip', 'spectatePrev', 'spectateNext', 'turbo', 'airSpin',
] as const;

export const padActBit = (id: string): number => {
  const at = (PAD_ACTS as readonly string[]).indexOf(id);
  return at < 0 ? 0 : 1 << at;
};

export const padActGranted = (mask: number, id: string): boolean => (mask & padActBit(id)) !== 0;

/** A mode's controls as this player has them: the optional ones the mask grants, the rest always. */
export function padVisible(controls: readonly PadControl[], mask: number): PadControl[] {
  return controls.filter((control) => !control.optional || padActGranted(mask, control.id));
}

// ---- the sight's keys round FIRE (mobile-controls-283) ------------------------------------------------------------
// Kevin 2026-12-08: "move the buttons for stuff into better places". The keys over FIRE stood in a two-up stack on the
// reticle; they now sit on an arc round FIRE with the battle's own planner (src/ui/touchThumbZones.ts arcSeats): the
// first seat straight over FIRE, then sweeping toward the sight's middle and on round below it, a ring further out when
// one is full. The reticle moves to the sight's largest free part, sized to fit it, or shows none where none fits. Mirrored for a left-handed player.

/** A FIRE key's diameter (pad.css .pad-fire-keys .pad-thumb-key) and the margin every seat keeps inside the sight. */
export const PAD_GUN_SEAT = 52;
export const PAD_GUN_MARGIN = 6;
/** The reticle's drawn size at most and at least (pad.css .pad-reticle): a sight with less room than the least (a small
 *  phone's, with the zoom keys too) shows none rather than one under the keys; the game screen shows the aim itself. */
export const PAD_RETICLE_MAX = 120;
export const PAD_RETICLE_MIN = 48;

export interface PadGunInput {
  /** The sight's box (the gun zone), in its own px. */
  readonly w: number;
  readonly h: number;
  /** FIRE's collar: its centre and radius in the same px. */
  readonly trigger: { readonly x: number; readonly y: number; readonly r: number };
  /** How many keys to seat. */
  readonly count: number;
  readonly hand: 'right' | 'left';
  /** (mobile-controls-283) the Options key's hit box in the sight's outer top corner: no seat and no reticle under it. */
  readonly corner?: ZoneRect;
}

export interface PadGunSeats {
  /** Each key's circle, in order. */
  readonly seats: ZoneShape[];
  /** The reticle's centre and size (0: no room for one, so none shows). */
  readonly reticle: { readonly x: number; readonly y: number; readonly size: number };
}

export function padGunSeats(input: PadGunInput): PadGunSeats {
  const { w, h, trigger, count, hand, corner } = input;
  const avoid: ZoneShape[] = corner ? [{ x: (corner.left + corner.right) / 2, y: (corner.top + corner.bottom) / 2,
    hw: (corner.right - corner.left) / 2, hh: (corner.bottom - corner.top) / 2, round: false }] : [];
  // (mobile-controls-283) seated by their hit boxes (touchHitAreas.ts: square, the drawing plus TOUCH_HIT_PAD) on square
  // rings round FIRE's collar's square, so no two keys' hit boxes, FIRE's included, ever meet: ARC_GAP lies between every
  // two. A square ring keeps the third key in a thumb's reach where a round ring of squares would push it a ring out.
  const anchor: ZoneShape = { x: trigger.x, y: trigger.y, hw: trigger.r, hh: trigger.r, round: false };
  const bounds: ZoneRect = { left: PAD_GUN_MARGIN, top: PAD_GUN_MARGIN, right: w - PAD_GUN_MARGIN, bottom: h - PAD_GUN_MARGIN };
  // up from FIRE, then toward the sight's middle and round under it (0 = right, 90 = up)
  const hits = squareRingSeats(anchor, PAD_GUN_SEAT + 2 * TOUCH_HIT_PAD, count, 90, hand === 'right' ? 225 : -45, avoid, bounds);
  const seats = hits.map((q) => ({ x: q.x, y: q.y, hw: PAD_GUN_SEAT / 2, hh: PAD_GUN_SEAT / 2, round: true }));
  // the reticle: the bigger free part of the sight, above the cluster or beside it, toward the sight's middle
  const cluster = [anchor, ...hits].map(shapeBox).reduce((a, b) => ({
    left: Math.min(a.left, b.left), top: Math.min(a.top, b.top), right: Math.max(a.right, b.right), bottom: Math.max(a.bottom, b.bottom) }));
  const top = Math.max(0, cluster.top - ARC_GAP);
  // above the cluster: under the Options key's corner across the sight, or beside that corner from the top
  const rooms: ZoneRect[] = [{ left: 0, top: corner ? corner.bottom + ARC_GAP : 0, right: w, bottom: top }];
  if (corner) rooms.push(hand === 'right' ? { left: 0, top: 0, right: Math.max(0, corner.left - ARC_GAP), bottom: top }
    : { left: Math.min(w, corner.right + ARC_GAP), top: 0, right: w, bottom: top });
  rooms.push(hand === 'right'
    ? { left: 0, top: 0, right: Math.max(0, cluster.left - ARC_GAP), bottom: h }
    : { left: Math.min(w, cluster.right + ARC_GAP), top: 0, right: w, bottom: h });
  const fit = (r: ZoneRect): number => Math.min(r.right - r.left, r.bottom - r.top);
  const room = rooms.reduce((best, r) => (fit(r) > fit(best) ? r : best));
  const room_ = Math.min(PAD_RETICLE_MAX, fit(room) - 2 * PAD_GUN_MARGIN);
  const size = room_ >= PAD_RETICLE_MIN ? room_ : 0;
  return { seats, reticle: { x: (room.left + room.right) / 2, y: (room.top + room.bottom) / 2, size } };
}

/** Seat `count` square seats of side `side` on square rings round a square anchor: ring k's centres stand on the square
 *  of half side anchor + ARC_GAP + side / 2 + k (side + ARC_GAP); along a ring the walk goes by the angle from `fromDeg`
 *  toward `toDeg` (the ray's meeting with the ring), and a seat goes at the first angle where it keeps ARC_GAP from the
 *  anchor, every shape to avoid and every seat already set, inside the bounds. */
function squareRingSeats(anchor: ZoneShape, side: number, count: number, fromDeg: number, toDeg: number,
  avoid: readonly ZoneShape[], bounds: ZoneRect): ZoneShape[] {
  const out: ZoneShape[] = [];
  const dir = toDeg >= fromDeg ? 1 : -1;
  const within = (q: ZoneShape): boolean => q.x - q.hw >= bounds.left && q.x + q.hw <= bounds.right && q.y - q.hh >= bounds.top && q.y + q.hh <= bounds.bottom;
  for (let ring = 0; ring < 6 && out.length < count; ring++) {
    const half = anchor.hw + ARC_GAP + side / 2 + ring * (side + ARC_GAP);
    for (let deg = fromDeg; out.length < count && (deg - toDeg) * dir <= 1e-9; deg += dir) {
      const rad = (deg * Math.PI) / 180;
      const cos = Math.cos(rad), sin = Math.sin(rad);
      const d = half / Math.max(Math.abs(cos), Math.abs(sin));
      const seat: ZoneShape = { x: anchor.x + d * cos, y: anchor.y - d * sin, hw: side / 2, hh: side / 2, round: false };
      if (!within(seat)) continue;
      if ([anchor, ...avoid, ...out].some((o) => shapesMeet(seat, o, ARC_GAP))) continue;
      out.push(seat);
    }
  }
  return out;
}

/** The phone controller's controls for the hit-area router (src/ui/touchHitAreas.ts): every key and FIRE on the panel. */
export const PAD_CONTROL_SELECTOR = '.pad-ctl:not([hidden]) .pad-key, .pad-ctl:not([hidden]) .pad-fire';
/** Where a touch is never rerouted: the options (a modal), couch mode's briefing over the panel. */
export const PAD_ROUTER_STAND_DOWN = 'dialog, .pad-brief';
