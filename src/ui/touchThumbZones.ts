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

import { TOUCH_HIT_PAD } from './touchHitAreas.ts';

export interface ZoneRect { readonly left: number; readonly top: number; readonly right: number; readonly bottom: number }
export interface ZonePoint { readonly x: number; readonly y: number }

/** The gap between two seats of one arc, and between a ring and the next, in CSS px. */
export const ARC_GAP = 10;
/** The seats' diameters: the right arc's round buttons and ammunition, and the moves' and survival tiles. */
export const INNER_SEAT = 56;
export const OUTER_SEAT = 52;

/** A placed shape: a round control (a circle of radius `hw`) or a box (half-extents `hw` by `hh`), centred at x, y. */
export interface ZoneShape { readonly x: number; readonly y: number; readonly hw: number; readonly hh: number; readonly round: boolean }

export const rectShape = (r: ZoneRect): ZoneShape => ({ x: (r.left + r.right) / 2, y: (r.top + r.bottom) / 2,
  hw: (r.right - r.left) / 2, hh: (r.bottom - r.top) / 2, round: false });
export const roundShape = (r: ZoneRect): ZoneShape => ({ ...rectShape(r), round: true });
export const shapeBox = (s: ZoneShape): ZoneRect => ({ left: s.x - s.hw, top: s.y - s.hh, right: s.x + s.hw, bottom: s.y + s.hh });

/** Whether two shapes come closer than `gap`. */
export function shapesMeet(a: ZoneShape, b: ZoneShape, gap: number): boolean {
  const dx = Math.abs(a.x - b.x), dy = Math.abs(a.y - b.y);
  if (a.round && b.round) return Math.hypot(dx, dy) < a.hw + b.hw + gap;
  if (!a.round && !b.round) return dx < a.hw + b.hw + gap && dy < a.hh + b.hh + gap;
  const [c, box] = a.round ? [a, b] : [b, a];
  // the circle's centre against the box grown by the gap
  const ex = Math.max(0, Math.abs(c.x - box.x) - box.hw), ey = Math.max(0, Math.abs(c.y - box.y) - box.hh);
  return Math.hypot(ex, ey) < c.hw + gap;
}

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
  readonly bounds: ZoneRect;
}

const within = (a: ZoneRect, b: ZoneRect): boolean => a.left >= b.left && a.right <= b.right && a.top >= b.top && a.bottom <= b.bottom;

/**
 * Seat `count` controls on rings round an anchor. Ring k's radius is the anchor's radius + the gap + half a seat (a
 * tile's half diagonal), plus k rings of (seat + gap). Along a ring the walk goes from `fromDeg` toward `toDeg` in small
 * steps, and a seat goes at the first angle where it keeps ARC_GAP from every shape to avoid and every seat already set,
 * inside the bounds; past `toDeg` the walk goes on from `fromDeg` on the next ring out. The order is kept along a ring.
 * Returns the seats' shapes (fewer than `count` only if six rings cannot hold them).
 */
export function arcSeats(req: ArcRequest): ZoneShape[] {
  const out: ZoneShape[] = [];
  const dir = req.toDeg >= req.fromDeg ? 1 : -1;
  // a tile's corner reaches its half diagonal: a ring of tiles stands that far out, so no corner meets the anchor
  const reach = req.round ? req.seat / 2 : (req.seat / 2) * Math.SQRT2;
  const first = req.anchor.hw + ARC_GAP + reach;
  for (let ring = 0; ring < 6 && out.length < req.count; ring++) {
    const radius = first + ring * (req.seat + ARC_GAP);
    for (let deg = req.fromDeg; out.length < req.count && (deg - req.toDeg) * dir <= 1e-9; deg += dir) {
      const rad = (deg * Math.PI) / 180;
      const seat: ZoneShape = { x: req.anchor.x + radius * Math.cos(rad), y: req.anchor.y - radius * Math.sin(rad),
        hw: req.seat / 2, hh: req.seat / 2, round: req.round };
      if (!within(shapeBox(seat), req.bounds)) continue;
      if ([req.anchor, ...(req.avoid ?? []), ...out].some((o) => shapesMeet(seat, o, ARC_GAP))) continue;
      out.push(seat);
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
  readonly fire: ZoneRect;
  readonly stick: ZoneRect;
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
  readonly avoid: readonly ZoneRect[];
}

export interface ThumbZones {
  readonly ammo: ZonePoint | null;
  readonly autoAim: ZonePoint | null;
  readonly scope: ZonePoint | null;
  readonly freeLook: ZonePoint | null;
  /** The mode's moves' seats, in order; the heavy seat follows them when kept. */
  readonly moves: readonly ZonePoint[];
  readonly heavySeat: ZonePoint | null;
  readonly survival: readonly ZonePoint[];
  /** The right cluster's top edge: the systems section stands on it. */
  readonly systemsFloor: number;
  /** Every seat's box, for the receipts. */
  readonly boxes: readonly ZoneRect[];
}

/** Where the phone's thumb controls stand. */
export function planThumbZones(input: ThumbZoneInput): ThumbZones {
  const margin = 8;
  const bounds: ZoneRect = { left: input.safe.left + margin, top: input.safe.top + margin,
    right: input.width - input.safe.right - margin, bottom: input.height - input.safe.bottom - margin };
  // each thumb's half: the right cluster's seats stay right of the midline, the left arc's left of it
  const mid = input.width / 2;
  const rightBounds: ZoneRect = { ...bounds, left: Math.max(bounds.left, mid + ARC_GAP / 2) };
  const leftBounds: ZoneRect = { ...bounds, right: Math.min(bounds.right, mid - ARC_GAP / 2) };
  const fire = roundShape(input.fire), stick = roundShape(input.stick);
  const tile = input.tile ?? OUTER_SEAT;
  const avoid: ZoneShape[] = [...input.avoid.map(rectShape), fire, stick];
  // the right thumb's seats, one arc round FIRE in the order the thumb wants them nearest: the mode's moves (pressed
  // mid-fight in Turbo Ball and Sword Tanks), the heavy move's kept seat, then the ammunition, AUTO AIM, SCOPE. A part a
  // mode hides keeps no seat and the ones after it close up. Each walk goes on from the seat before it, so the arc sweeps
  // from FIRE's top round leftward, ring after ring; a seat no ring holds that way (a portrait phone's half ends before
  // the sweep can) walks again from the top round and stacks above, as does one the sweep would put a ring further out.
  type RightKey = 'move' | 'heavy' | 'ammo' | 'autoAim' | 'scope';
  const rightKeys: RightKey[] = [...Array<RightKey>(input.moves).fill('move'), ...(input.keepHeavySeat ? ['heavy' as const] : []),
    ...(['ammo', 'autoAim', 'scope'] as const).filter((k) => input[k])];
  const right: { key: RightKey; seat: ZoneShape }[] = [];
  // (a ring starts a little right of FIRE's top, as far as the screen's edge lets it: a portrait phone's half holds a third
  // seat on the second ring that way, in reach)
  const START = 60;
  let from = START;
  for (const key of rightKeys) {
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
  const seatOf = (key: RightKey) => right.find((q) => q.key === key)?.seat ?? null;
  // the left arc: the stick's top round toward its right, free look first (the left thumb holds it while the right one
  // swipes the sight, as a left hand holds Alt), then survival (tiles) in its order
  // (seated as its whole hit box, a square a pad wider each side, so no other control's hit box meets it: Kevin's ask
  // for hit areas larger than the buttons, kept apart where a thumb rests on one)
  const freeLookHit = input.freeLook ? arcSeats({ anchor: stick, seat: INNER_SEAT + 2 * TOUCH_HIT_PAD, round: false, count: 1,
    fromDeg: 100, toDeg: -10, avoid: [...avoid, ...rightSeats], bounds: leftBounds })[0] ?? null : null;
  const freeLookSeat: ZoneShape | null = freeLookHit
    ? { x: freeLookHit.x, y: freeLookHit.y, hw: INNER_SEAT / 2, hh: INNER_SEAT / 2, round: true } : null;
  const leftTaken = freeLookSeat ? [freeLookSeat] : [];
  const left = arcSeats({ anchor: stick, seat: tile, round: false, count: input.survival, fromDeg: 100, toDeg: -10,
    avoid: [...avoid, ...rightSeats, ...(freeLookHit ? [freeLookHit] : [])], bounds: leftBounds });
  const pt = (s: ZoneShape | null | undefined): ZonePoint | null => (s ? { x: s.x, y: s.y } : null);
  const rightBoxes = [input.fire, ...rightSeats.map(shapeBox)];
  // the systems stand on the right cluster where it meets the right edge's column (its last 120 px)
  const edgeLeft = bounds.right - 120;
  const edgeTops = rightBoxes.filter((r) => r.right > edgeLeft).map((r) => r.top);
  return {
    ammo: pt(seatOf('ammo')), autoAim: pt(seatOf('autoAim')), scope: pt(seatOf('scope')), freeLook: pt(freeLookSeat),
    moves: right.filter((q) => q.key === 'move').map((q) => pt(q.seat)!), heavySeat: pt(seatOf('heavy')),
    survival: left.map((s) => pt(s)!),
    systemsFloor: Math.min(...edgeTops) - ARC_GAP,
    boxes: [...rightSeats, ...leftTaken, ...left].map(shapeBox),
  };
}
