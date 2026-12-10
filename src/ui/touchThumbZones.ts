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
/** The left thumb's rings, 4 px apart: its kit packs round the stick and the speedometer, where whole rings left the
 *  room between them empty and a portrait phone's kit climbed into the sight's strip (mobile-hpbars-284). */
const LEFT_RING_STEP = 4;
export const OUTER_SEAT = 52;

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
  const step = req.ringStep ?? req.seat + ARC_GAP, last = first + 5 * (req.seat + ARC_GAP);
  for (let radius = first; radius <= last + 1e-9 && out.length < req.count; radius += step) {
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
  /** The speedometer's box at its own place: the left arc keeps clear of it while the kit fits round it, and seats over
   *  it where the kit does not (the speedometer then leaves: `ThumbZones.speedometer`). */
  readonly speedometer?: TouchRect | null;
  /** The map at its own size (before it yields), and the mode's label where it hangs under the map: the map yields to the
   *  left kit after the speedometer, only as far as the kit needs (`ThumbZones.mapSide`), and the label rises with it. */
  readonly map?: { readonly box: TouchRect; readonly label?: TouchRect | null } | null;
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
  /** Every seat's box, for the receipts. */
  readonly boxes: readonly TouchRect[];
}

/** The sight's strip on a phone (`ThumbZoneInput.sight`), where no thumb seat stands: from SIGHT_STRIP_ABOVE over the
 *  sight (the target plate) to SIGHT_STRIP_BELOW under it (a hull bar's row under the plate). Toward the stick it reaches
 *  one bar past the sight's ring (`ringR`, battleHudLayout.ts SIGHT_RING_SHARE at full bloom, a 128 px bar and its 4 + 2 px of gaps, hud.ts
 *  hpBarClear): the near ally's bar at 390x844 slid left of the ring to x 49, and the left arc's tiles there took its one
 *  seat. Toward FIRE it holds the plate's column (its 233 px at a phone's sizes): the right arc never took a bar's seat,
 *  and at 568x320 a strip one bar past the ring that way left SCOPE no seat. A seat in the strip took the one place a bar
 *  had (a bar with no clear seat waits hidden), markers at 390x844 and 568x320 (mobile-hpbars-284, Main's ruling
 *  2026-12-10, Kevin's "at least one hull bar on every window"). */
const SIGHT_STRIP_ABOVE = 100;
const SIGHT_STRIP_BELOW = 50;
const SIGHT_STRIP_BAR_REACH = 134;
const SIGHT_STRIP_PLATE_HALF = 117;

/** The sight's strip for a window `width` wide, the sight at `sightY` and its ring's radius `ringR` at full bloom. */
export function sightStrip(width: number, sightY: number, ringR: number): TouchRect {
  return { left: width / 2 - ringR - SIGHT_STRIP_BAR_REACH, right: width / 2 + SIGHT_STRIP_PLATE_HALF,
    top: sightY - SIGHT_STRIP_ABOVE, bottom: sightY + SIGHT_STRIP_BELOW };
}

/** Where the phone's thumb controls stand. */
export function planThumbZones(input: ThumbZoneInput): ThumbZones {
  const margin = 8;
  // (no seat climbs past the sight's strip from its thumb: 375x667's tray tile stood up by the map, 400 px off the stick)
  const bounds: TouchRect = { left: input.safe.left + margin, top: Math.max(input.safe.top + margin, input.sight?.top ?? -Infinity),
    right: input.width - input.safe.right - margin, bottom: input.height - input.safe.bottom - margin };
  // each thumb's half: the right cluster's seats stay right of the midline, the left arc's left of it
  const mid = input.width / 2;
  const rightBounds: TouchRect = { ...bounds, left: Math.max(bounds.left, mid + ARC_GAP / 2) };
  const leftBounds: TouchRect = { ...bounds, right: Math.min(bounds.right, mid - ARC_GAP / 2) };
  const fire = roundShape(input.fire), stick = roundShape(input.stick);
  const tile = input.tile ?? OUTER_SEAT;
  // (the map at a side, its label risen with its foot)
  const mapFull = input.map ? input.map.box.bottom - input.map.box.top : 0;
  const mapAt = (side: number): ZoneShape[] => {
    if (!input.map) return [];
    const m = input.map.box, l = input.map.label, rise = mapFull - side;
    return [rectShape({ ...m, right: m.left + Math.min(m.right - m.left, side), bottom: m.top + side }),
      ...(l ? [rectShape({ ...l, top: l.top - rise, bottom: l.bottom - rise })] : [])];
  };
  const fixed: ZoneShape[] = [...input.avoid.map(rectShape), ...(input.sight ? [rectShape(input.sight)] : []), fire, stick];
  const avoid: ZoneShape[] = [...fixed, ...mapAt(mapFull)];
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
  // (the left thumb's kit with free look's square `look` px across: its hit box, or its seat alone as the last resort)
  const layLeft = (look: number, toDeg = -10) => {
    const leftKit = (extra: readonly ZoneShape[], tiles: number, mapSide = mapFull) => {
      const base = [...fixed, ...mapAt(mapSide), ...rightSeats, ...extra];
      const lookHit = (fromDeg: number, to: number) => (input.freeLook ? arcSeats({ anchor: stick, seat: look, round: false,
        count: 1, fromDeg, toDeg: to, avoid: base, bounds: leftBounds, ringStep: LEFT_RING_STEP })[0] ?? null : null);
      const tileSeats = (hit: ZoneShape | null) => arcSeats({ anchor: stick, seat: tile, round: false, count: tiles, fromDeg: 100,
        toDeg, avoid: hit ? [...base, hit] : base, bounds: leftBounds, ringStep: LEFT_RING_STEP });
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
  const padded = layLeft(INNER_SEAT + 2 * TOUCH_HIT_PAD);
  const bare = padded.done || !input.freeLook ? null : layLeft(INNER_SEAT, -30);
  const { kit, speedometer, mapSide, seated, trayShape, trayRight } = bare?.done ? bare : padded;
  const freeLookHit = kit.hit;
  const freeLookSeat: ZoneShape | null = freeLookHit
    ? { x: freeLookHit.x, y: freeLookHit.y, hw: INNER_SEAT / 2, hh: INNER_SEAT / 2, round: true } : null;
  const leftTaken = freeLookSeat ? [freeLookSeat] : [];
  const left = trayShape ? [...seated, trayShape] : seated;
  // (clear of the instruments too where a way holds it, else of the controls alone: at 568x256 every way met the score)
  const controls = [fire, stick, ...rightSeats, ...(freeLookHit ? [freeLookHit] : []), ...left];
  const folded = input.survival - seated.length;
  const trayOpen = !trayShape ? []
    : [[...input.avoid.map(rectShape), ...mapAt(mapSide ?? mapFull), ...controls], controls]
      .map((clear) => traySeats(trayShape, folded, tile, clear, bounds)).find((row) => row.length) ?? [];
  const pt = (s: ZoneShape | null | undefined): ZonePoint | null => (s ? { x: s.x, y: s.y } : null);
  const rightBoxes = [input.fire, ...rightSeats.map(shapeBox), ...(trayRight && trayShape ? [shapeBox(trayShape)] : [])];
  // the systems stand on the right cluster where it meets the right edge's column (its last 120 px)
  const edgeLeft = bounds.right - 120;
  const edgeTops = rightBoxes.filter((r) => r.right > edgeLeft).map((r) => r.top);
  return {
    ammo: pt(seatOf('ammo')), autoAim: pt(seatOf('autoAim')), scope: pt(seatOf('scope')), freeLook: pt(freeLookSeat),
    moves: right.filter((q) => q.key === 'move').map((q) => pt(q.seat)!), heavySeat: pt(seatOf('heavy')),
    survival: seated.map((s) => pt(s)!), speedometer, mapSide, tray: pt(trayShape), trayOpen: trayOpen.map((s) => pt(s)!),
    systemsFloor: Math.min(...edgeTops) - ARC_GAP,
    boxes: [...rightSeats, ...leftTaken, ...left].map(shapeBox),
  };
}

/**
 * The open tray's seats: a row of `count` tiles out from the tray's tile, the first way that holds them all whole on the
 * screen and clear of `avoid` (toward the screen's middle, then up, then down): the toolbar's fold, which opens beside its
 * button. While open the row may stand in the sight's strip, as the toolbar's fold stands over the world.
 */
function traySeats(from: ZoneShape, count: number, tile: number, avoid: readonly ZoneShape[], bounds: TouchRect): ZoneShape[] {
  const step = tile + ARC_GAP, inward = from.x < (bounds.left + bounds.right) / 2 ? 1 : -1;
  for (const [dx, dy] of [[inward, 0], [0, -1], [0, 1]] as const) {
    const row = Array.from({ length: count }, (_, i): ZoneShape => ({ ...from, x: from.x + dx * step * (i + 1), y: from.y + dy * step * (i + 1) }));
    if (row.every((seat) => within(shapeBox(seat), bounds) && !avoid.some((o) => o !== from && shapesMeet(seat, o, ARC_GAP)))) return row;
  }
  return [];
}
