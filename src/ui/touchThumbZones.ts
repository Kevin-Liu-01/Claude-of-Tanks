/**
 * The phone touch HUD's thumb zones (mobile-controls-283; Kevin 2026-12-08: "make they layout a lot cleaner ... and move
 * the buttons for stuff into better places"; docs/MOBILE-CONTROLS.md).
 *
 * Two clusters, one per thumb, each an arc around the control that thumb rests on:
 * - the right thumb rests on FIRE. Its arc, from FIRE's top round sweeping left, holds in order the mode's moves (the
 *   rocket jump, Turbo, the air spin), one seat kept for a mode's heavy move (Sword Tanks), then the ammunition (the
 *   selected round, its tray opening leftward), AUTO AIM and SCOPE.
 * - the left thumb rests on the stick. Its arc, from the stick's top round to its right, holds free look (held by this
 *   thumb while the right one swipes the sight), then survival: the consumables and the smoke.
 * Each thumb owns its half of the screen: no seat of one cluster crosses the midline (less half a gap), so in a portrait
 * phone the two arcs climb instead of meeting in the middle.
 * The systems row (lights, drone, ATGM, the roof gun) keeps the right edge's section, standing on the right cluster's top
 * (`systemsFloor`). Pure: battleHudLayout.ts measures, this places, the CSS reads the seats as custom properties.
 */

import { ARC_GAP, rectShape, roundShape, shapeBox, shapesMeet, TOUCH_HIT_PAD, type TouchRect, type ZoneShape } from './touchHitAreas.ts';

export interface ZonePoint { readonly x: number; readonly y: number }

/** The seats' diameters: the right arc's round buttons and ammunition, and the moves' and survival tiles. */
export const INNER_SEAT = 56;
/** The left thumb's rings 4 px apart where whole rings (a seat and its gap apart) do not hold its kit: it packs round the
 *  stick and the speedometer, where whole rings left the room between them empty and a portrait phone's kit climbed
 *  into the sight's strip (mobile-hpbars-284). A kit whole rings hold keeps their seats (844x390 as before). */
const LEFT_RING_STEP = 4;
export const OUTER_SEAT = 52;

/** The seats' size where nothing larger holds the kit (320x568 in a jump mode): a short landscape's tile, Apple's 44 pt. */
export const COMPACT_SEAT = 44;
/** How far the compact kit's midline stands left of the screen's, px. */
const COMPACT_SHIFT = 16;
/** The ammunition's drawn side, kept in the compact kit (a six-letter code needs its width). */
const AMMO_TILE = 52;
/** The open ammunition's step, and how many shells it opens past the loaded one (hud.ts --touch-ammo-x). */
const RACK_STEP = 56, RACK_SHELLS = 2;
/** How far past the midline the packed kit's open ammunition may reach, px (the left thumb's kit goes round its row). */
const RACK_PAST = 30;
/** The right thumb's reach from FIRE's centre (docs/MOBILE-CONTROLS.md). */
const RIGHT_REACH = 170;

export interface ArcRequest {
  /** The control the arc goes round (FIRE, the stick): a round shape. */
  readonly anchor: ZoneShape;
  /** Each seat's diameter (a round seat) or side (a tile). */
  readonly seat: number;
  readonly round: boolean;
  /** How many seats. */
  readonly count: number;
  /** The angles the seats walk, in degrees (0 = right, 90 = up, screen-up), from the first seat's toward the last's. */
  readonly fromDeg: number;
  readonly toDeg: number;
  /** Shapes a seat may not come within ARC_GAP of (other controls, instruments, seats already placed). */
  readonly avoid?: readonly ZoneShape[];
  /** The box every seat stays inside (the safe area, less a margin). */
  readonly bounds: TouchRect;
  /** How far apart the rings stand (default a seat and a gap: whole rings). A finer step packs the seats nearer the
   *  anchor where whole rings leave room between them (the left thumb's kit, mobile-hpbars-284). */
  readonly ringStep?: number;
}

const within = (a: TouchRect, b: TouchRect): boolean => a.left >= b.left && a.right <= b.right && a.top >= b.top && a.bottom <= b.bottom;

/**
 * Seat `count` controls on rings round an anchor. The first ring's radius is the anchor's radius + the gap + half a seat
 * (a tile's half diagonal); the rings stand `ringStep` apart (a seat and a gap by default) out to six whole rings. Along a ring the walk goes from `fromDeg` toward `toDeg` in small
 * steps, and a seat goes at the first angle where it keeps ARC_GAP from every shape to avoid and every seat already set,
 * inside the bounds; past `toDeg` the walk goes on from `fromDeg` on the next ring out. The order is kept along a ring.
 * Returns the seats' shapes (fewer than `count` only if the rings cannot hold them).
 */
export function arcSeats(req: ArcRequest): ZoneShape[] {
  const out: ZoneShape[] = [];
  const dir = req.toDeg >= req.fromDeg ? 1 : -1;
  // a tile's corner reaches its half diagonal: a ring of tiles stands that far out, so no corner meets the anchor
  const reach = req.round ? req.seat / 2 : (req.seat / 2) * Math.SQRT2;
  const first = req.anchor.hw + ARC_GAP + reach;
  // (only what a seat inside the bounds could come near)
  const half = req.seat / 2, b = req.bounds, taken: ZoneShape[] = [req.anchor, ...(req.avoid ?? [])].filter((o) => o.x + o.hw + ARC_GAP > b.left && o.x - o.hw - ARC_GAP < b.right
    && o.y + o.hh + ARC_GAP > b.top && o.y - o.hh - ARC_GAP < b.bottom);
  const step = req.ringStep ?? req.seat + ARC_GAP, last = first + 5 * (req.seat + ARC_GAP);
  for (let radius = first; radius <= last + 1e-9 && out.length < req.count; radius += step) {
    for (let deg = req.fromDeg; out.length < req.count && (deg - req.toDeg) * dir <= 1e-9; deg += dir) {
      const rad = (deg * Math.PI) / 180;
      const x = req.anchor.x + radius * Math.cos(rad), y = req.anchor.y - radius * Math.sin(rad);
      if (x - half < b.left || x + half > b.right || y - half < b.top || y + half > b.bottom) continue;
      const seat: ZoneShape = { x, y, hw: half, hh: half, round: req.round };
      if (taken.some((o) => shapesMeet(seat, o, ARC_GAP))) continue;
      out.push(seat);
      taken.push(seat);
    }
  }
  return out;
}

export interface ThumbZoneInput {
  readonly width: number;
  readonly height: number;
  /** The safe area's insets. */
  readonly safe: { readonly top: number; readonly right: number; readonly bottom: number; readonly left: number };
  /** The tiles' side: the right arc's moves and the left arc's survival tiles (the edge tile, 44 in a short landscape). */
  readonly tile?: number;
  /** FIRE's and the stick's drawn boxes (both round). */
  readonly fire: TouchRect;
  readonly stick: TouchRect;
  /** The right thumb's round buttons and the ammunition, those shown (a drone hides SCOPE and AUTO AIM, Sword Tanks the ammunition). */
  readonly ammo: boolean;
  readonly autoAim: boolean;
  readonly scope: boolean;
  /** Free look's button (mobile-controls-283, Kevin 2026-12-08: "yes add a free look button for touch"): the left thumb
   *  holds it while the right one swipes the sight, so it heads the stick's arc; omitted counts as hidden. */
  readonly freeLook?: boolean;
  /** The mode's moves shown (jump, Turbo, air spin, in that order), and whether to keep the heavy move's seat. */
  readonly moves: number;
  readonly keepHeavySeat?: boolean;
  /** The survival tiles shown on the left arc (the consumables, then the smoke). */
  readonly survival: number;
  /** Instruments and plates no seat may cross (the map, the hull plate, the speedometer, the toolbar, the score). */
  readonly avoid: readonly TouchRect[];
  /** The sight's strip (`sightStrip`), which no seat enters; no seat stands higher on the screen either. */
  readonly sight?: TouchRect;
  /** The systems' tiles where the layout last stood them (over the right cluster, from `ThumbZones.systemsFloor`): the
   *  open tray keeps off them. They stand by the right cluster alone, never by the open tray. */
  readonly systems?: readonly TouchRect[];
  /** The speedometer's box at its own place: the left arc keeps clear of it while the kit fits round it, and seats over
   *  it where the kit does not (the speedometer then leaves: `ThumbZones.speedometer`). */
  readonly speedometer?: TouchRect | null;
  /** The map at its own size (before it yields), and the mode's label where it hangs under the map: the map yields to the
   *  left kit after the speedometer, only as far as the kit needs (`ThumbZones.mapSide`), and the label rises with it. */
  readonly map?: { readonly box: TouchRect; readonly label?: TouchRect | null } | null;
  /** The systems' two places: over the right cluster from `ceiling` down (its first row `tile` tall), or, where the
   *  cluster leaves them no row there, in `row`, the band beside the toolbar's menu button. Omitted with no system shown. */
  /** A short landscape's band between the sight's ring and the hull plate, where the alert has its one seat
   *  (guidancePlan.ts eventSeat): no thumb seat stands in it where the kit fits round it. */
  readonly notices?: TouchRect | null;
  readonly systemsRoom?: { readonly ceiling: number; readonly tile: number; readonly row: TouchRect | null } | null;
}

export interface ThumbZones {
  readonly ammo: ZonePoint | null;
  readonly autoAim: ZonePoint | null;
  readonly scope: ZonePoint | null;
  readonly freeLook: ZonePoint | null;
  /** The mode's moves' seats, in order; the heavy seat follows them when kept. */
  readonly moves: readonly ZonePoint[];
  readonly heavySeat: ZonePoint | null;
  /** The survival tiles seated on the arc, in order: all of them, or, with a tray, the first ones (never none). */
  readonly survival: readonly ZonePoint[];
  /** Whether the speedometer keeps its place: false where the left kit fits only over it (the first to yield). */
  readonly speedometer: boolean;
  /** The map's side where it yields to the left kit (a short landscape's 568x320), else null: it keeps its size. */
  readonly mapSide: number | null;
  /** The tray's tile, where the kit still does not fit: the arc's last seat, opening the survival tiles after `survival`
   *  at `trayOpen` (the toolbar fold's interaction, touchControls.ts). Null when every tile has its seat. */
  readonly tray: ZonePoint | null;
  readonly trayOpen: readonly ZonePoint[];
  /** The right cluster's top edge: the systems section stands on it. */
  readonly systemsFloor: number;
  /** The cluster leaves the systems no row under the toolbar: they stand beside its menu button (`systemsRoom.row`). */
  readonly systemsBeside: boolean;
  /** The round buttons', the moves' and the survival tiles' size where the kit takes its compact seats, else null. */
  readonly compact: number | null;
  /** Every seat's box, for the receipts. */
  readonly boxes: readonly TouchRect[];
}

/** The sight's strip on a phone (`ThumbZoneInput.sight`), where no thumb seat stands: from SIGHT_STRIP_ABOVE over the
 *  sight (the target plate) to SIGHT_STRIP_BELOW under it (a hull bar's row under the plate). Toward the stick it reaches
 *  one bar past the sight's ring (`ringR`, battleHudLayout.ts SIGHT_RING_SHARE at full bloom; a 128 px bar and its 4 + 2
 *  px of gaps, hud.ts hpBarClear); toward FIRE it holds the target plate's column (its 233 px at a phone's sizes), where
 *  the right arc never took a bar's seat: a bar past the ring that way too left SCOPE and FREE LOOK no seat at 568x290 and
 *  568x256. A seat there took the one place a bar had, and a bar with no clear seat waits hidden: the near ally's at
 *  375x667 and 568x320 on the markers state (mobile-hpbars-284, Main's ruling 2026-12-10, Kevin's "at least one hull bar
 *  on every window"). Its edges hold the bar's gaps, so a seat may touch it (planThumbZones). */
const SIGHT_STRIP_ABOVE = 100;
const SIGHT_STRIP_BELOW = 50;
const SIGHT_STRIP_BAR_REACH = 134;
const SIGHT_STRIP_PLATE_HALF = 117;

/** The sight's strip for a window `width` wide, the sight at `sightY` and its ring's radius `ringR` at full bloom. */
export function sightStrip(width: number, sightY: number, ringR: number): TouchRect {
  return { left: width / 2 - ringR - SIGHT_STRIP_BAR_REACH, right: width / 2 + SIGHT_STRIP_PLATE_HALF,
    top: sightY - SIGHT_STRIP_ABOVE, bottom: sightY + SIGHT_STRIP_BELOW };
}

/** The sight the seats keep clear of, remembered over a window and kit (`key`). */
export interface SeatSight { key: string; y: number; rose: boolean; low: boolean }

/** The sight's y the seats plan for (291.1). The chase raises its sight to clear the seats and the seats keep clear of the
 *  sight, so each could move the other for ever: at 390x844 the whole HUD stood in two places by turns, 15 to 20 times a
 *  second. A seat clear of a lower sight is clear of every higher one (it stands under the strip or beside it), so once
 *  the sight has risen and fallen back at one window and kit, the seats stay with the lowest it has had there. */
export function seatSight(last: SeatSight | null, key: string, sightY: number): SeatSight {
  if (!last || last.key !== key) return { key, y: sightY, rose: false, low: false };
  if (sightY < last.y) return last.low ? last : { ...last, y: sightY, rose: true };
  return sightY > last.y ? { ...last, y: sightY, low: last.low || last.rose } : last;
}

type RightKey = 'move' | 'heavy' | 'ammo' | 'autoAim' | 'scope';
interface RightSeat { readonly key: RightKey; readonly seat: ZoneShape }

/** The plan's tries, each only where the one before leaves a control out or a seat in the alert's band (`wholeKit`):
 *  the arcs, the arcs round the band, the right thumb's kit packed, the compact kit. */
const SEAT_TRIES = ['arc', 'round', 'packed', 'compact'] as const;
type SeatTry = typeof SEAT_TRIES[number];

/** Whether every control shown has a seat at all, wherever it is. */
export function allSeated(input: ThumbZoneInput, z: ThumbZones): boolean {
  const shown = input.moves + [input.keepHeavySeat, input.ammo, input.autoAim, input.scope].filter(Boolean).length;
  return z.moves.length + [z.heavySeat, z.ammo, z.autoAim, z.scope].filter(Boolean).length === shown
    && (!input.freeLook || !!z.freeLook) && z.survival.length + z.trayOpen.length === input.survival;
}
/** Whether every control shown has its seat: the right thumb's in its reach, free look, every survival tile on the arc or
 *  in a tray that opens, and the systems a row clear of the seats. */
function wholeKit(input: ThumbZoneInput, z: ThumbZones): boolean {
  const fire = roundShape(input.fire);
  const right = [...z.moves, ...[z.heavySeat, z.ammo, z.autoAim, z.scope].filter((c): c is ZonePoint => !!c)];
  const row = z.systemsBeside ? input.systemsRoom?.row : null;
  const inBand = !!input.notices && z.boxes.some((r) => shapesMeet(rectShape(r), rectShape(input.notices!), 0));
  return !inBand && allSeated(input, z) && right.every((c) => Math.hypot(c.x - fire.x, c.y - fire.y) <= RIGHT_REACH)
    && (!z.systemsBeside || (!!row && !z.boxes.some((r) => shapesMeet(rectShape(r), rectShape(row), 0))));
}

/** Where the phone's thumb controls stand: on their arcs, and where an arc leaves a control out (it then had no place and
 *  stood in the screen's top-left corner: SCOPE at 320x568, and in a jump mode at 360x640, layout receipt 2026-12-29),
 *  packed anywhere in the thumb's reach, at last at the compact size. */
export function planThumbZones(input: ThumbZoneInput): ThumbZones {
  // (a try whose right kit already falls short is left there: its left kit is the plan's dear half)
  const tried: (ThumbZones | null)[] = [];
  for (const how of SEAT_TRIES) {
    const plan = planSeats(input, how, true);
    if (plan && wholeKit(input, plan)) return plan;
    tried.push(plan);
  }
  // (nothing holds the whole kit: the try that seats the most, the least changed first)
  const seated = (z: ThumbZones) => [z.ammo, z.autoAim, z.scope, z.freeLook, z.heavySeat].filter(Boolean).length + z.moves.length
    + z.survival.length + z.trayOpen.length;
  return tried.map((z, i) => z ?? planSeats(input, SEAT_TRIES[i])!).reduce((best, z) => (seated(z) > seated(best) ? z : best));
}

/** The packing's lattice step, px, and the ways it stacks the seats (a direction each). */
const PACK_STEP = 3;
const PACK_WAYS = 24;

/** The open ammunition's row: the shells past the loaded one, leftward from its tile. */
const rackRow = (ammo: ZoneShape): ZoneShape => rectShape({ left: ammo.x - AMMO_TILE / 2 - RACK_SHELLS * RACK_STEP, right: ammo.x + AMMO_TILE / 2,
  top: ammo.y - AMMO_TILE / 2, bottom: ammo.y + AMMO_TILE / 2 });

/**
 * Seat the right thumb's kit anywhere in its reach. The seats go down one by one, each at the free place furthest along
 * one direction, the ammunition first; every direction is tried, and the one that seats the most, the moves nearest FIRE,
 * wins. The open ammunition walks left along its row (touchControls.ts), so no move stands there: AUTO AIM and SCOPE leave
 * while it is open, a move does not. Nor does it open over the stick or
 * an instrument (`rackClear`).
 */
function packRight(keys: readonly RightKey[], sizeOf: (key: RightKey) => number, fire: ZoneShape, rackClear: readonly ZoneShape[],
  avoid: readonly ZoneShape[], bounds: TouchRect): RightSeat[] {
  const order: RightKey[] = [...keys.filter((k) => k === 'ammo'), ...keys.filter((k) => k !== 'ammo')];
  const places = new Map<string, ZoneShape[]>();
  const placesOf = (key: RightKey): ZoneShape[] => {
    const size = sizeOf(key), round = key !== 'ammo', id = `${size}${round}`;
    let out = places.get(id);
    if (out) return out;
    places.set(id, out = []);
    for (let y = bounds.top + size / 2; y <= bounds.bottom - size / 2; y += PACK_STEP) {
      for (let x = bounds.left + size / 2; x <= bounds.right - size / 2; x += PACK_STEP) {
        if (Math.hypot(x - fire.x, y - fire.y) > RIGHT_REACH) continue;
        const seat: ZoneShape = { x, y, hw: size / 2, hh: size / 2, round };
        if (key === 'ammo' && (rackClear.some((o) => shapesMeet(rackRow(seat), o, 0)) || shapeBox(rackRow(seat)).left < bounds.left - RACK_PAST)) continue;
        if (!shapesMeet(seat, fire, ARC_GAP) && !avoid.some((o) => shapesMeet(seat, o, ARC_GAP))) out.push(seat);
      }
    }
    return out;
  };
  let best: RightSeat[] = [], bestReach = Infinity;
  for (let way = 0; way < PACK_WAYS; way++) {
    const ux = Math.cos((way * 2 * Math.PI) / PACK_WAYS), uy = Math.sin((way * 2 * Math.PI) / PACK_WAYS);
    const seats: RightSeat[] = [];
    let rack: ZoneShape | null = null, reach = 0;
    for (const key of order) {
      let pick: ZoneShape | null = null, along = -Infinity;
      const move = key === 'move' || key === 'heavy';
      for (const place of placesOf(key)) {
        const at = place.x * ux + place.y * uy;
        if (at <= along || seats.some((q) => shapesMeet(place, q.seat, ARC_GAP)) || (move && rack && shapesMeet(place, rack, 0))) continue;
        pick = place; along = at;
      }
      if (!pick) continue;
      seats.push({ key, seat: pick });
      if (key === 'ammo') rack = rackRow(pick);
      reach += Math.hypot(pick.x - fire.x, pick.y - fire.y) * (move ? 2 : 1);
    }
    if (seats.length > best.length || (seats.length === best.length && reach < bestReach)) { best = seats; bestReach = reach; }
  }
  return best;
}

/** One try's plan; with `wholeOnly`, null as soon as the right thumb's kit alone fails `wholeKit`. */
function planSeats(input: ThumbZoneInput, how: SeatTry, wholeOnly = false): ThumbZones | null {
  const margin = 8;
  // (no seat climbs past the sight's strip from its thumb: 375x667's tray tile stood up by the map, 400 px off the stick)
  const bounds: TouchRect = { left: input.safe.left + margin, top: Math.max(input.safe.top + margin, input.sight?.top ?? -Infinity),
    right: input.width - input.safe.right - margin, bottom: input.height - input.safe.bottom - margin };
  // each thumb's half: the right cluster's seats stay right of the midline, the left arc's left of it
  // (the compact kit's line stands COMPACT_SHIFT to the left: at 320x568 the open ammunition's row, AUTO AIM and SCOPE want
  // 160 px of a half's 147, and the left kit's 44 px tiles leave theirs 30 spare)
  const mid = input.width / 2 - (how === 'compact' ? COMPACT_SHIFT : 0);
  const rightBounds: TouchRect = { ...bounds, left: Math.max(bounds.left, mid + ARC_GAP / 2) };
  const leftBounds: TouchRect = { ...bounds, right: Math.min(bounds.right, mid - ARC_GAP / 2) };
  const fire = roundShape(input.fire), stick = roundShape(input.stick);
  const inner = how === 'compact' ? COMPACT_SEAT : INNER_SEAT;
  const tile = how === 'compact' ? Math.min(COMPACT_SEAT, input.tile ?? OUTER_SEAT) : input.tile ?? OUTER_SEAT;
  // (the map at a side, its label risen with its foot)
  const mapFull = input.map ? input.map.box.bottom - input.map.box.top : 0;
  const mapAt = (side: number): ZoneShape[] => {
    if (!input.map) return [];
    const m = input.map.box, l = input.map.label, rise = mapFull - side;
    return [rectShape({ ...m, right: m.left + Math.min(m.right - m.left, side), bottom: m.top + side }),
      ...(l ? [rectShape({ ...l, top: l.top - rise, bottom: l.bottom - rise })] : [])];
  };
  // (the strip as seats may touch it: its edges already hold a hull bar's gaps, so the seats' gap is taken off it; a
  // seat kept 10 px off it moved 844x390's fourth tile, 1.4 px from its edge)
  const strip: ZoneShape[] = input.sight ? [rectShape({ left: input.sight.left + ARC_GAP, top: input.sight.top + ARC_GAP,
    right: input.sight.right - ARC_GAP, bottom: input.sight.bottom - ARC_GAP })] : [];
  // (the alert's band drawn in so the seats' gap from it is 6 px, the notices' own)
  const band = how !== 'arc' && input.notices ? [rectShape({ left: input.notices.left + 4, top: input.notices.top + 4,
    right: input.notices.right - 4, bottom: input.notices.bottom - 4 })] : [];
  const fixed: ZoneShape[] = [...input.avoid.map(rectShape), ...strip, ...band, fire, stick];
  const avoid: ZoneShape[] = [...fixed, ...mapAt(mapFull)];
  // the right thumb's seats, one arc round FIRE in the order the thumb wants them nearest: the mode's moves (pressed
  // mid-fight in Turbo Ball and Sword Tanks), the heavy move's kept seat, then the ammunition, AUTO AIM, SCOPE. A part a
  // mode hides keeps no seat and the ones after it close up. Each walk goes on from the seat before it, so the arc sweeps
  // from FIRE's top round leftward, ring after ring; a seat no ring holds that way (a portrait phone's half ends before
  // the sweep can) walks again from the top round and stacks above, as does one the sweep would put a ring further out.
  const rightKeys: RightKey[] = [...Array<RightKey>(input.moves).fill('move'), ...(input.keepHeavySeat ? ['heavy' as const] : []),
    ...(['ammo', 'autoAim', 'scope'] as const).filter((k) => input[k])];
  const right: RightSeat[] = [];
  // (a ring starts a little right of FIRE's top, as far as the screen's edge lets it: a portrait phone's half holds a third
  // seat on the second ring that way, in reach)
  const START = 60;
  let from = START;
  const packs = how === 'packed' || how === 'compact';
  if (packs) {
    const row = input.systemsRoom?.row;
    right.push(...packRight(rightKeys, (key) => (key === 'ammo' ? AMMO_TILE : key === 'move' || key === 'heavy' ? tile : inner), fire,
      [stick, ...input.avoid.map(rectShape)],
      row ? [...avoid, rectShape(row)] : avoid, rightBounds));
  } else for (const key of rightKeys) {
    const size = key === 'move' || key === 'heavy' ? tile : INNER_SEAT;
    const walk = (fromDeg: number) => arcSeats({ anchor: fire, seat: size, round: key !== 'ammo', count: 1, fromDeg,
      toDeg: 200, avoid: [...avoid, ...right.map((q) => q.seat)], bounds: rightBounds })[0];
    // (the sweep's seat unless the walk from the start finds one on a nearer ring: the thumb's reach before the order)
    const reach = (q: ZoneShape | undefined) => (q ? Math.hypot(q.x - fire.x, q.y - fire.y) : Infinity);
    const swept = walk(from), restarted = walk(START);
    const got = reach(restarted) < reach(swept) - 1 ? restarted : swept;
    if (!got) continue;
    right.push({ key, seat: got });
    from = (Math.atan2(fire.y - got.y, got.x - fire.x) * 180) / Math.PI + 1;
  }
  const rightSeats = right.map((q) => q.seat);
  if (wholeOnly && (right.length < rightKeys.length || rightSeats.some((q) => Math.hypot(q.x - fire.x, q.y - fire.y) > RIGHT_REACH
    || (!!input.notices && shapesMeet(rectShape(shapeBox(q)), rectShape(input.notices), 0))))) return null;
  const seatOf = (key: RightKey) => right.find((q) => q.key === key)?.seat ?? null;
  // (a packed ammunition's open row reaches past the midline on a narrow phone: the left kit goes round it)
  const ammoSeat = seatOf('ammo');
  const leftAvoid = packs && ammoSeat ? [...rightSeats, rackRow(ammoSeat)] : rightSeats;
  // the left arc: the stick's top round toward its right, free look first (the left thumb holds it while the right one
  // swipes the sight, as a left hand holds Alt), then survival (tiles) in its order
  // (seated as its whole hit box, a square a pad wider each side, so no other control's hit box meets it: Kevin's ask
  // for hit areas larger than the buttons, kept apart where a thumb rests on one)
  // (the left thumb's kit with free look's square `look` px across: its hit box, or its seat alone as the last resort)
  const layLeft = (look: number, toDeg = -10) => {
    const leftKit = (extra: readonly ZoneShape[], tiles: number, mapSide = mapFull) => {
      const whole = ringKit(extra, tiles, mapSide);
      return whole.fits ? whole : ringKit(extra, tiles, mapSide, LEFT_RING_STEP);
    };
    const ringKit = (extra: readonly ZoneShape[], tiles: number, mapSide: number, ringStep?: number) => {
      const base = [...fixed, ...mapAt(mapSide), ...leftAvoid, ...extra];
      const lookHit = (fromDeg: number, to: number) => (input.freeLook ? arcSeats({ anchor: stick, seat: look, round: false,
        count: 1, fromDeg, toDeg: to, avoid: base, bounds: leftBounds, ringStep })[0] ?? null : null);
      const tileSeats = (hit: ZoneShape | null) => arcSeats({ anchor: stick, seat: tile, round: false, count: tiles, fromDeg: 100,
        toDeg, avoid: hit ? [...base, hit] : base, bounds: leftBounds, ringStep });
      const fits = (hit: ZoneShape | null, seats: readonly ZoneShape[]) => (!input.freeLook || !!hit) && seats.length === tiles;
      // free look heads the arc over the stick; where the tiles then find no room it seats from the arc's other end, beside
      // the stick (568x320: over the stick it took the one column the map leaves)
      const top = lookHit(100, toDeg), topSeats = tileSeats(top);
      if (fits(top, topSeats) || !input.freeLook) return { hit: top, seats: topSeats, fits: fits(top, topSeats) };
      const side = lookHit(toDeg, 100), sideSeats = tileSeats(side);
      return fits(side, sideSeats) ? { hit: side, seats: sideSeats, fits: true } : { hit: top, seats: topSeats, fits: false };
    };
    // (what yields where the kit does not fit outside the strip, Main's ruling 2026-12-10: the speedometer leaves first, by
    // this fit test; then the map, only as far as the kit needs; then the tiles after the first fold into a tray, its tile
    // the arc's last seat, or the right arc's next where the left holds none. Free look and the first consumable never fold)
    const gauge = input.speedometer ? [rectShape(input.speedometer)] : [];
    let kit = leftKit(gauge, input.survival);
    const speedometer = !!input.speedometer && kit.fits;
    if (!kit.fits && gauge.length) kit = leftKit([], input.survival);
    // (the map's largest side at which `fits` holds, by halving: a smaller map never leaves the kit less room; null where
    // none does)
    const mapYield = (fits: (side: number) => boolean): number | null => {
      if (!input.map || !fits(0)) return null;
      let lo = 0, hi = mapFull;
      while (hi - lo > 1) { const mid = Math.floor((lo + hi) / 2); if (fits(mid)) lo = mid; else hi = mid; }
      return lo;
    };
    let mapSide: number | null = null;
    if (!kit.fits) {
      mapSide = mapYield((side) => leftKit([], input.survival, side).fits);
      if (mapSide !== null) kit = leftKit([], input.survival, mapSide);
    }
    let seated = kit.seats, trayShape: ZoneShape | null = null, trayRight = false;
    // (a kit of free look and `tiles`, at the full map or the largest side that holds it)
    const yielded = (tiles: number) => {
      const full = leftKit([], tiles);
      if (full.fits) return { kit: full, side: null };
      const side = mapYield((at) => leftKit([], tiles, at).fits);
      return side === null ? null : { kit: leftKit([], tiles, side), side };
    };
    // (the tray's tile where the left arc holds none: the right arc's next seat past the right kit)
    const rightTray = (taken: readonly ZoneShape[]) => arcSeats({ anchor: fire, seat: tile, round: false, count: 1, fromDeg: START,
      toDeg: 200, avoid: [...avoid, ...rightSeats, ...taken], bounds: rightBounds })[0] ?? null;
    if (!kit.fits && input.survival > 1) {
      for (let direct = input.survival - 2; direct >= 1 && !trayShape; direct--) {
        const got = yielded(direct + 1);
        if (!got) continue;
        kit = got.kit; seated = got.kit.seats.slice(0, direct); trayShape = got.kit.seats[direct]; mapSide = got.side;
      }
      for (let direct = input.survival - 1; direct >= 1 && !trayShape; direct--) {
        const got = yielded(direct);
        const tray = got && rightTray([...(got.kit.hit ? [got.kit.hit] : []), ...got.kit.seats]);
        if (!got || !tray) continue;
        kit = got.kit; seated = got.kit.seats; trayShape = tray; trayRight = true; mapSide = got.side;
      }
    }
    return { kit, speedometer, mapSide, seated, trayShape, trayRight, done: kit.fits || !!trayShape };
  };
  // (568x256: no hit box free look's size holds outside the strip, 3 px short over the stick: its seat does, and the arc
  // runs on under the stick's right, where the one tile the strip leaves stands)
  const padded = layLeft(inner + 2 * TOUCH_HIT_PAD);
  const bare = padded.done || !input.freeLook ? null : layLeft(inner, -30);
  const { kit, speedometer, mapSide, seated, trayShape, trayRight } = bare?.done ? bare : padded;
  const freeLookHit = kit.hit;
  const freeLookSeat: ZoneShape | null = freeLookHit
    ? { x: freeLookHit.x, y: freeLookHit.y, hw: inner / 2, hh: inner / 2, round: true } : null;
  const leftTaken = freeLookSeat ? [freeLookSeat] : [];
  const left = trayShape ? [...seated, trayShape] : seated;
  // (clear of the instruments too where a row holds it, else of the controls alone: at 568x256 every row met the score)
  const controls = [fire, stick, ...rightSeats, ...(freeLookHit ? [freeLookHit] : []), ...left, ...(input.systems ?? []).map(rectShape)];
  const folded = input.survival - seated.length;
  // (and never in the sight's strip: the open row is over the plate and the bars as long as it is open)
  // (past the arcs' tries it may open over the strip too, as high as the safe area: at 320x568 the strip runs across the
  // screen, and the tiles folded under it had no row to open in, so the smoke was out of reach)
  const trayTries: [readonly ZoneShape[], TouchRect][] = [[[...strip, ...input.avoid.map(rectShape), ...mapAt(mapSide ?? mapFull), ...controls], bounds],
    [[...strip, ...controls], bounds]];
  if (packs) trayTries.push([[...strip, ...controls], { ...bounds, top: input.safe.top + margin }]);
  let trayOpen: ZoneShape[] = [];
  for (const [clear, box] of trayTries) if (trayShape && !trayOpen.length) trayOpen = traySeats(trayShape, folded, tile, clear, box);
  const pt = (s: ZoneShape | null | undefined): ZonePoint | null => (s ? { x: s.x, y: s.y } : null);
  const rightBoxes = [input.fire, ...rightSeats.map(shapeBox), ...(trayRight && trayShape ? [shapeBox(trayShape)] : [])];
  // the systems stand on the right cluster where it meets the right edge's column (its last 120 px)
  const edgeLeft = bounds.right - 120;
  const edgeTops = rightBoxes.filter((r) => r.right > edgeLeft).map((r) => r.top);
  const systemsFloor = Math.min(...edgeTops) - ARC_GAP, room = input.systemsRoom;
  return {
    ammo: pt(seatOf('ammo')), autoAim: pt(seatOf('autoAim')), scope: pt(seatOf('scope')), freeLook: pt(freeLookSeat),
    moves: right.filter((q) => q.key === 'move').map((q) => pt(q.seat)!), heavySeat: pt(seatOf('heavy')),
    survival: seated.map((s) => pt(s)!), speedometer, mapSide, tray: pt(trayShape), trayOpen: trayOpen.map((s) => pt(s)!),
    systemsFloor, systemsBeside: !!room && systemsFloor - room.tile < room.ceiling, compact: how === 'compact' ? COMPACT_SEAT : null,
    boxes: [...rightSeats, ...leftTaken, ...left].map(shapeBox),
  };
}

/**
 * The open tray's seats: a row of `count` tiles out from the tray's tile, the first way that holds them all whole on the
 * screen and clear of `avoid` (toward the screen's middle, then up, then down, then outward): the toolbar's fold, which
 * opens beside its button. Where no way beside it holds the row, the nearest row that fits anywhere, across or down (at
 * 568x320 the right arc's tray had the sight's strip on one side and the systems and the arc on the others).
 */
export function traySeats(from: ZoneShape, count: number, tile: number, avoid: readonly ZoneShape[], bounds: TouchRect): ZoneShape[] {
  const step = tile + ARC_GAP, inward = from.x < (bounds.left + bounds.right) / 2 ? 1 : -1;
  const row = (x: number, y: number, dx: number, dy: number, first: number) => Array.from({ length: count },
    (_, i): ZoneShape => ({ ...from, x: x + dx * step * (i + first), y: y + dy * step * (i + first) }));
  // (a tile exactly a step from another keeps the gap: shapesMeet is strict)
  const clear = (seats: readonly ZoneShape[]) => seats.every((seat) => within(shapeBox(seat), bounds)
    && !avoid.some((o) => shapesMeet(seat, o, ARC_GAP)));
  for (const [dx, dy] of [[inward, 0], [0, -1], [0, 1], [-inward, 0]] as const) {
    const beside = row(from.x, from.y, dx, dy, 1);
    if (clear(beside)) return beside;
  }
  let best: ZoneShape[] = [], reach = Infinity;
  for (let y = bounds.top + tile / 2; y <= bounds.bottom - tile / 2; y += TRAY_SCAN) {
    for (let x = bounds.left + tile / 2; x <= bounds.right - tile / 2; x += TRAY_SCAN) {
      for (const [dx, dy] of [[1, 0], [0, 1]] as const) {
        let near = Infinity;
        for (let i = 0; i < count; i++) near = Math.min(near, Math.hypot(x + dx * step * i - from.x, y + dy * step * i - from.y));
        if (near >= reach || x + dx * step * (count - 1) + tile / 2 > bounds.right || y + dy * step * (count - 1) + tile / 2 > bounds.bottom) continue;
        const seats = row(x, y, dx, dy, 0);
        if (clear(seats)) { best = seats; reach = near; }
      }
    }
  }
  return best;
}
/** The left feed over a ride row, px: the gap under it, what a last row's pitch leaves out (the gap to the next), and the
 *  rows it keeps where the screen has room for them. */
const RIDE_FEED = Object.freeze({ gap: 8, last: 3, keep: 3 });
export interface RideRowInput {
  readonly width: number;
  readonly height: number;
  readonly safe: ThumbZoneInput['safe'];
  readonly feedTop: number;
  readonly feedPitch: number;
  /** The y the row stands on where the feed keeps its rows over it (the speedometer's top, the hull plate's). */
  readonly floor: number;
  readonly tile: number;
  readonly count: number;
  readonly freeLook: boolean;
  /** What no seat meets: the speedometer, the hull plate, the sight's ring, the right side's controls. */
  readonly avoid: readonly ZoneShape[];
}
export interface RideRow { readonly top: number; readonly freeLook: ZonePoint | null; readonly survival: readonly ZonePoint[] }

/**
 * The left kit of a short landscape with no stick drawn (riding along in Watch, waste-292): one row under the left feed,
 * free look first, then the survival tiles, so the feed keeps its width. The row stands on `floor` while the feed has its
 * rows over it, else under the last of them, going round what stands in its way; where no height holds it the feed gives
 * up a row at a time. Null where the row fits nowhere.
 */
export function rideRow(input: RideRowInput): RideRow | null {
  const kinds = [...(input.freeLook ? [{ size: INNER_SEAT, round: true }] : []), ...Array.from({ length: input.count }, () => ({ size: input.tile, round: false }))];
  if (!kinds.length) return null;
  const half = Math.max(...kinds.map((kind) => kind.size)) / 2, from = Math.max(12, input.safe.left), to = input.width * 2 / 3;
  const seatsAt = (y: number, gap: number): ZoneShape[] | null => {
    const out: ZoneShape[] = [];
    let x = from;
    for (const { size, round } of kinds) {
      const at = (): ZoneShape => ({ x: x + size / 2, y, hw: size / 2, hh: size / 2, round });
      for (let met = input.avoid.find((o) => shapesMeet(at(), o, gap)); met; met = input.avoid.find((o) => shapesMeet(at(), o, gap))) x = Math.max(x + 1, shapeBox(met).right + gap);
      if (x + size > to) return null;
      out.push(at());
      x += size + gap;
    }
    return out;
  };
  const last = input.height - Math.max(8, input.safe.bottom) - half, stand = input.floor - RIDE_FEED.gap - half;
  for (let rows = RIDE_FEED.keep; rows >= 0; rows--) {
    const least = input.feedTop + (rows ? rows * input.feedPitch - RIDE_FEED.last + RIDE_FEED.gap : 0) + half;
    for (let y = Math.max(least, Math.min(stand, last)); y <= last; y += 2) {
      for (const gap of [ARC_GAP, 6]) {
        const seats = seatsAt(y, gap);
        if (!seats) continue;
        const points = seats.map((seat) => ({ x: seat.x, y: seat.y }));
        return { top: y - half, freeLook: input.freeLook ? points[0] : null, survival: input.freeLook ? points.slice(1) : points };
      }
    }
  }
  return null;
}
/** The open tray's search step where no row beside its tile holds it, px. */
const TRAY_SCAN = 4;
