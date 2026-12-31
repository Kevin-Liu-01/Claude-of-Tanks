/**
 * guidancePlan.ts — one place for the battle's guidance: the tutorial's card and the battle's toasts (274).
 * Copyright © 2026 Kevin B. Liu.
 *
 * Kevin, 2026-11-18: "for the tutorial, the armor shader hexagon and the tutorial squares at top overlap. there should
 * be one unified thing for this". Each guidance surface over the battle chose its own spot: the tutorial's card stood
 * in its own upper band (ui/tutorial/tutorialOverlay.ts), the battle's toasts (ui/battleNotices.ts: the armour tip, the
 * pointer lock's prompt, the network's banner, on the HUD's angled notice plate) at a fixed 76 px from the top, the
 * detection and the alert where the notice planners put them (mouseNoticePlan.ts, touchNoticePlan.ts). Nothing kept one
 * off another, and on a phone a toast lay over the right-hand shell and kit buttons.
 *
 * battleHudLayout.ts now plans them together with the centre notices, in one order: on a touch layout, where a phone
 * has no spare row, the card first (placeGuidanceCard), then the detection and the alert round it (touchNoticePlan.ts
 * takes the card as an obstacle), then the toasts, or, where the notice planner still has no place off the card, the
 * notices first and the card round them, or, where neither order keeps them apart (the smallest landscapes), the card
 * giving way while a detection or an alert shows (planTouchGuidance cardYields); on a mouse layout, which has the room, the centre notices keep their
 * places and the card and the toasts go round them (planGuidance). Each takes a place on the window's centre line (noticeCentreLine.ts: a place moves up or down, never
 * sideways), each clear of every HUD instrument and control (`hard`: the score, the panels, the shell and kit buttons,
 * the vehicle actions, the touch buttons, the detection and the alert), of each other, and, where the screen has room,
 * of the map, the rosters, the kill lanes and the sight (`soft`). A place narrows to the free span between the side
 * columns at its height (a phone's shell and kit column among them), and the card's height grows as it narrows (its
 * words reflow). The card's box is never shorter than its words at the box's width (Main, 2026-11-18, after 273.2's phone
 * frame cut the last line of battle.driveTouch's card in half: a box 148 px tall over 241 px of words). It tries, in
 * order, each surface at full height clear of all, then of the hard boxes alone; then, for the card, one type step smaller
 * (`compact`) clear of all, then of the hard alone; then shrunk below its words (`tight`: the card fits its words into the
 * box itself, tutorialOverlay.ts fit, and never scrolls; a toast never shrinks). Where nothing clears (the smallest
 * screens) it may lie on an instrument, never on a shell or kit button or another notice (`never`), marked not cleared, in the same order of fits; a surface no centred
 * band holds at all stands off the line in the first free box (offCentre). (Before 274 a shrunk card clear of the sight
 * came before a full one over it, and the card's own overflow scrolled with nothing to show it.)
 * The toasts take their place after the card's; where none keeps them off the controls, the card and the centre notices
 * they wait (null) and show when one frees, as the medal card waits for its place.
 *
 * (notices-polish-277; Kevin 2026-11-24: "it should be in one place, that bottom spot is saved for kills") The toasts, the
 * condition lane, no longer seek: they stand in conditionLane, one place under the score and the objective reserved in every
 * state, and the centre notices, the card and the caption line plan under or round it (battleHudLayout.ts; the overlap
 * probe holds each lane to one place).
 *
 * DOM-free and deterministic; guidancePlan.selftest.mjs lays out every recorded HUD size (tools/fixtures/
 * hud-sight-furniture.json) at desktop, phone portrait and phone landscape and holds every place clear.
 */

export interface GuidanceBox { readonly x0: number; readonly y0: number; readonly x1: number; readonly y1: number }
export interface GuidanceSize { readonly w: number; readonly h: number }

/** Space kept between a guidance surface and anything else (px). */
export const GUIDANCE_GAP = 6;
/** The narrowest a card or a toast may be laid out (px), and the least a card may shrink to (its fit takes the rest). */
const GUIDANCE_CARD_MIN_W = 200;
const GUIDANCE_TOAST_MIN_W = 200;
/** The narrowest a caption line may be laid out (px). */
const GUIDANCE_CAPTION_MIN_W = 220;
const GUIDANCE_CARD_MIN_H = 96;
/** The card's least of all, on the smallest phones only (568 x 290): its words wrap and its fit tightens them. */
const GUIDANCE_CARD_LEAST = { w: 150, h: 72 } as const;
/** The search step down the screen (px). */
const STEP = 2;
/** The card's height at its compact type step over its height at the full one, at the same width (ui/tutorial/
 *  tutorial.css: the title from --fs-20 to --fs-16, the body from --fs-14 to --fs-13; the head, the bar and the buttons
 *  keep theirs). An estimate: the card's own fit (tutorialOverlay.ts) takes whatever it leaves over. */
export const GUIDANCE_COMPACT_H = 0.85;

/** How a card's words fit its box: all of them at the full type, all of them a type step smaller, or tight: a box shorter
 *  than they are, which the card fits them into itself (tutorialOverlay.ts fit; it never scrolls). A toast is always
 *  `full`. */
export type GuidanceFit = 'full' | 'compact' | 'tight';

export interface GuidanceInput {
  readonly width: number;
  readonly height: number;
  /** The first row the guidance may use (under the score and the objective). */
  readonly top: number;
  /** Never covered: the instruments and controls, and the centre notices. */
  readonly hard: readonly GuidanceBox[];
  /** Kept clear where the screen has room: the map, the rosters, the kill lanes, the sight. */
  readonly soft: readonly GuidanceBox[];
  /** Never covered, even where nothing clears: the shell and kit buttons, and the centre notices (with the other guidance
   *  surface, which the plan adds). */
  readonly never: readonly GuidanceBox[];
  /** The tutorial card's natural size while one shows (its width the widest it takes). */
  readonly card: GuidanceSize | null;
  /** The toasts' column while one shows. */
  readonly toasts: GuidanceSize | null;
  /** The crew radio's caption line while one shows (ui/captionLine.ts). */
  readonly captions?: GuidanceSize | null;
  /** The sight's keep-out (also among `soft`): the caption line never lies on it (Kevin, 2026-11-21). */
  readonly sight?: readonly GuidanceBox[];
  /** The condition lane's fixed place (conditionLane): the toasts stand there and nowhere else, and the card and the caption
   *  line keep off it whether a toast shows or not (notices-polish-277). None: the toasts seek their place (the receipts'
   *  older layouts). */
  readonly lane?: GuidanceBox | null;
  /** The event lane's fixed seat (eventSeat): the card and the caption line keep off it as off the condition lane. */
  readonly seat?: GuidanceBox | null;
}

interface GuidancePlace extends GuidanceBox {
  /** The tier it cleared: 0 all, 1 the hard boxes alone, 2 only the never-covered boxes (it lies on an instrument). */
  readonly tier: 0 | 1 | 2;
  /** How its words fit the box (a box shorter than its words is `tight`, never anything else). */
  readonly fit: GuidanceFit;
  /** Off the centre line: the last resort where no centred band holds it (the smallest windows). */
  readonly offCentre: boolean;
}

export interface GuidancePlan {
  readonly card: GuidancePlace | null;
  /** The toasts' place, or null while they wait: no place keeps them off the controls and the other notices (behind a
   *  card, or on the smallest phones while a centre notice shows); they show when one frees. */
  readonly toasts: GuidancePlace | null;
  readonly toastsWait: boolean;
  /** The caption line's place (notices-audit-275): on the centre line from the window's middle down, so below the sight
   *  where it can, clear of the card, the toasts, the centre notices (the detection and the event lane, in `never`) and
   *  every control; null while it waits (where nothing clears those, it shows when one frees). */
  readonly captions: GuidancePlace | null;
  readonly captionsWait: boolean;
  /** Every surface placed cleared the hard boxes (toasts that wait are not placed). */
  readonly cleared: boolean;
}

const crosses = (a: GuidanceBox, b: GuidanceBox, gap: number): boolean =>
  a.x0 < b.x1 + gap && a.x1 > b.x0 - gap && a.y0 < b.y1 + gap && a.y1 > b.y0 - gap;

/**
 * The widest centred span free of `boxes` over the band y0..y1 (half its width, from the centre line), or 0 where a box
 * crosses the centre line in that band.
 */
function freeHalf(boxes: readonly GuidanceBox[], cx: number, y0: number, y1: number, edge: number): number {
  let half = Math.min(cx, edge - cx) - GUIDANCE_GAP * 2;
  for (const box of boxes) {
    if (box.y0 >= y1 + GUIDANCE_GAP || box.y1 <= y0 - GUIDANCE_GAP) continue;
    if (box.x0 - GUIDANCE_GAP < cx && box.x1 + GUIDANCE_GAP > cx) return 0;
    half = Math.min(half, box.x1 <= cx ? cx - box.x1 - GUIDANCE_GAP : box.x0 - cx - GUIDANCE_GAP);
  }
  return Math.max(0, half);
}

/** The first place from `from` down for a surface of natural `size` (its height reflowing as it narrows), at `fit`: its
 *  whole height at the full type or the compact one, or (tight) the tallest band at least `minH` the width keeps clear. */
function seek(size: GuidanceSize, minW: number, minH: number, fit: GuidanceFit, input: GuidanceInput, boxes: readonly GuidanceBox[],
  from: number): { box: GuidanceBox; fit: GuidanceFit } | null {
  const cx = input.width / 2;
  const bottom = input.height - GUIDANCE_GAP;
  const wanted = Math.min(size.w, input.width - GUIDANCE_GAP * 4);
  const scale = fit === 'compact' ? GUIDANCE_COMPACT_H : 1;
  const tall = Math.ceil(size.h * scale);
  for (let y = Math.ceil(from); y + (fit === 'tight' ? minH : tall) <= bottom; y += STEP) {
    // the width the band allows at the natural height, and the height the words take at that width
    let w = Math.min(wanted, 2 * freeHalf(boxes, cx, y, y + tall, input.width));
    if (w < minW) {
      if (fit !== 'tight') continue;
      w = Math.min(wanted, 2 * freeHalf(boxes, cx, y, y + minH, input.width));
      if (w < minW) continue;
    }
    const h = Math.ceil(size.h * scale * (size.w / Math.max(1, w)));
    if (fit !== 'tight') {
      if (y + h > bottom || 2 * freeHalf(boxes, cx, y, y + h, input.width) < w) continue;
      return { box: { x0: cx - w / 2, y0: y, x1: cx + w / 2, y1: y + h }, fit };
    }
    // tight: the tallest band from y the width keeps clear, at least minH
    let reach = y + minH;
    while (reach + STEP <= Math.min(bottom, y + h) && 2 * freeHalf(boxes, cx, y, reach + STEP, input.width) >= w) reach += STEP;
    if (2 * freeHalf(boxes, cx, y, reach, input.width) < w) continue;
    return { box: { x0: cx - w / 2, y0: y, x1: cx + w / 2, y1: reach }, fit: reach < y + h ? 'tight' : 'full' };
  }
  return null;
}

/** The card's last resort where no centred band holds it: the first free box anywhere, left to right and top down, at
 *  `fit` as in seek. */
function seekAnywhere(size: GuidanceSize, minW: number, minH: number, fit: GuidanceFit, input: GuidanceInput,
  boxes: readonly GuidanceBox[], from: number): { box: GuidanceBox; fit: GuidanceFit } | null {
  const edge = GUIDANCE_GAP * 2;
  const scale = fit === 'compact' ? GUIDANCE_COMPACT_H : 1;
  const w = Math.max(minW, Math.min(size.w, input.width - edge * 2));
  for (let width = w; width >= minW; width -= 20) {
    const h = Math.ceil(size.h * scale * (size.w / width));
    const least = fit === 'tight' ? minH : h;
    for (let y = Math.ceil(from); y + least <= input.height - edge; y += STEP * 2) {
      for (let x = edge; x + width <= input.width - edge; x += STEP * 4) {
        const at = { x0: x, y0: y, x1: x + width, y1: y + least };
        if (boxes.some((box) => crosses(at, box, GUIDANCE_GAP))) continue;
        if (fit !== 'tight') return { box: at, fit };
        let reach = y + minH;
        while (reach + STEP <= Math.min(input.height - edge, y + h)
          && !boxes.some((box) => crosses({ ...at, y1: reach + STEP }, box, GUIDANCE_GAP))) reach += STEP;
        return { box: { ...at, y1: reach }, fit: reach < y + h ? 'tight' : 'full' };
      }
    }
  }
  return null;
}

/** The fits a surface tries, best first: a card's whole words, then a type step smaller, then tight; a toast's whole. */
const fitsFor = (card: boolean): readonly GuidanceFit[] => (card ? ['full', 'compact', 'tight'] : ['full']);

function place(size: GuidanceSize, minW: number, minH: number | null, input: GuidanceInput, placed: readonly GuidanceBox[],
  from: number): GuidancePlace | null {
  const never = [...input.never, ...placed];
  const hard = [...input.hard, ...never];
  const all = [...hard, ...input.soft];
  // (notices-276) the soft boxes but the sight's keep-out: the map, the rosters and the kill lanes are things on screen; the
  // sight's keep-out is room kept round the reticle. A surface clear of the instruments but over the map or the feed (the
  // condition lane on the minimap and the kill rows at 390x844) is the overlap Kevin flagged; over the sight's margin it is not
  const sight = new Set(input.sight ?? []);
  const shown = [...hard, ...input.soft.filter((box) => !sight.has(box))];
  const fits = fitsFor(minH != null);
  const least = minH ?? size.h;
  // every fit clear of the instruments before any on one: whole words clear of all, then of all but the sight's keep-out,
  // then of the hard alone, then a type step smaller (the same three), then tight (the same three)
  const tries: Array<[readonly GuidanceBox[], 0 | 1 | 2, GuidanceFit]> = [];
  for (const fit of fits) tries.push([all, 0, fit], [shown, 1, fit], [hard, 1, fit]);
  for (const [boxes, tier, fit] of tries) {
    const found = seek(size, minW, least, fit, input, boxes, from);
    if (found) return { ...found.box, tier, fit: found.fit, offCentre: false };
  }
  // a surface no centred band holds clear of the instruments stands off the line where a box there clears them (the
  // toasts' column there at least its natural height, growing toward the height its reflow would take: the reflow is an
  // upper bound for a column of one-line notices, which never scroll), before it lies on an instrument on the line
  // (notices-276: at 844x390 under the binoculars "Gunship overhead" lay on the damage panel and the speed readout while
  // the band right of the sight stood clear)
  const offLine = (boxes: readonly GuidanceBox[], tier: 1 | 2): GuidancePlace | null => {
    for (const fit of fits) {
      const found = minH == null ? seekAnywhere(size, minW, size.h, 'tight', input, boxes, from)
        : seekAnywhere(size, minW, least, fit, input, boxes, from);
      if (found) return { ...found.box, tier, fit: minH == null ? 'full' : found.fit, offCentre: true };
    }
    return null;
  };
  const clearOff = offLine(shown, 1) ?? offLine(hard, 1);
  if (clearOff) return clearOff;
  // where nothing clears the instruments it may lie on one, never on a shell or kit button or another notice, on the line
  // first, in the same order of fits
  for (const fit of fits) {
    const found = seek(size, minW, least, fit, input, never, from);
    if (found) return { ...found.box, tier: 2, fit: found.fit, offCentre: false };
  }
  const onOff = offLine(never, 2);
  if (onOff) return onOff;
  // the smallest phones (568 x 290): the card at its least, wrapped and tight, still off every control
  if (minH != null) {
    const found = seekAnywhere(size, GUIDANCE_CARD_LEAST.w, GUIDANCE_CARD_LEAST.h, 'tight', input, never, from);
    if (found) return { ...found.box, tier: 2, fit: found.fit, offCentre: true };
  }
  return null;
}

/** The input with its condition lane among the boxes never covered: the card and the caption line keep off it whether a
 *  toast shows or not. */
function laneKept(input: GuidanceInput): GuidanceInput {
  const kept = [input.lane, input.seat].filter((box): box is GuidanceBox => !!box);
  return kept.length ? { ...input, never: [...input.never, ...kept] } : input;
}

/** The card's place: the first phase on a touch layout, where the centre notices are then planned round it. */
function placeGuidanceCard(input: GuidanceInput): GuidancePlace | null {
  return input.card ? place(input.card, GUIDANCE_CARD_MIN_W, GUIDANCE_CARD_MIN_H, input, [], input.top) : null;
}

/** The toasts' place once the card (and the centre notices, in `never`) have theirs; null while they wait for the card. On a
 *  fixed lane (input.lane) the lane itself, as tall as the toasts: never another place, never waiting. */
function placeGuidanceToasts(input: GuidanceInput, card: GuidanceBox | null): GuidancePlace | null {
  if (!input.toasts) return null;
  if (input.lane) {
    const lane = input.lane;
    const box = { ...lane, y1: Math.max(lane.y1, lane.y0 + input.toasts.h) };
    return { ...box, tier: input.hard.some((hard) => crosses(box, hard, 0)) ? 2 : 0, fit: 'full', offCentre: false };
  }
  return place(input.toasts, GUIDANCE_TOAST_MIN_W, null, input, card ? [card] : [], input.top);
}

/** The height a condition lane reserves (px): one plate of the condition lane, a phone's (touch) or a mouse layout's. */
export const CONDITION_LANE_H = Object.freeze({ mouse: 64, touch: 60 });
/** The lane's widest (px): the kit's toast column (battleNotices.ts's region); and its least, where a warning's words and
 *  its picture stand on one row (narrower, INCOMING wrapped to 102 px at 390x844 and met the map). */
const CONDITION_LANE_W = 420, CONDITION_LANE_LEAST = 300;

/**
 * The condition lane's one place (notices-polish-277; Kevin 2026-11-24: "this notification type ... needs to not bounce from
 * top or bottom of screen, it should be in one place, that bottom spot is saved for kills"): on the window's centre line
 * under the score and the objective (`top`), `h` tall, as wide as the kit's column and the boxes beside it at that height
 * allow (a phone's map and its right column), never narrower than a toast's least. The same place in every state of a
 * layout: every other seat (the detection, the event lane, the tutorial's card, the caption line) plans under or round it.
 */
export function conditionLane(width: number, height: number, top: number, h: number, beside: readonly GuidanceBox[]): GuidanceBox {
  const cx = width / 2, first = Math.ceil(top + GUIDANCE_GAP);
  const least = Math.min(CONDITION_LANE_LEAST, width - GUIDANCE_GAP * 4);
  const at = (y0: number) => {
    const w = Math.min(CONDITION_LANE_W, width - GUIDANCE_GAP * 4, Math.floor(2 * freeHalf(beside, cx, y0, y0 + h, width)));
    return { x0: cx - w / 2, y0, x1: cx + w / 2, y1: y0 + h };
  };
  // the first band from the score's foot as wide as a warning's row, beside the fixed instruments alone (a portrait phone's
  // map and touch chrome stand beside the score: there it is the band under them), never under the window's middle; where
  // none is, the first as wide as a toast's least (a portrait phone with its systems column down the right edge), which the
  // lane's narrow form fits (battleHudLayout.css data-lane-narrow)
  for (const wide of [least, Math.min(GUIDANCE_TOAST_MIN_W, least)]) {
    for (let y0 = first; y0 + h <= height / 2; y0 += STEP) {
      const lane = at(y0);
      if (lane.x1 - lane.x0 >= wide) return lane;
    }
  }
  const w = least;
  return { x0: cx - w / 2, y0: first, x1: cx + w / 2, y1: first + h };
}

/** The caption line's place once the card and the toasts have theirs: from the window's middle down, never on an
 *  instrument (a caption is the least of the three; it waits rather than lie on one). */
function placeGuidanceCaptions(input: GuidanceInput, placed: readonly GuidanceBox[]): GuidancePlace | null {
  if (!input.captions) return null;
  const keepOut = { ...input, hard: [...input.hard, ...(input.sight ?? [])] };
  const at = place(input.captions, GUIDANCE_CAPTION_MIN_W, null, keepOut, placed, Math.max(input.top, input.height / 2));
  return at && at.tier < 2 && !at.offCentre ? at : null;
}

/** Where the tutorial's card, the battle's toasts and the caption line stand, the centre notices already placed (see the
 *  module comment). */
export function planGuidance(input: GuidanceInput, card: GuidancePlace | null = placeGuidanceCard(laneKept(input))): GuidancePlan {
  const toasts = placeGuidanceToasts(input, card);
  const captions = placeGuidanceCaptions(laneKept(input), [card, toasts].filter((box): box is GuidancePlace => !!box));
  return {
    card, toasts, toastsWait: !!input.toasts && !toasts, captions, captionsWait: !!input.captions && !captions,
    cleared: (!input.card || (!!card && card.tier < 2)) && (!toasts || toasts.tier < 2),
  };
}

/**
 * A touch layout's order (see the module comment): the card first and the centre notices round it; where the notice
 * planner's fallback still lands a notice on the card (the smallest landscapes), the notices first and the card round
 * them. `planNotices` is the touch planner's boxes for the detection and the alert, given the card's place as an obstacle.
 */
export function planTouchGuidance(input: GuidanceInput, planNotices: (card: GuidanceBox | null) => GuidanceBox[]):
  { readonly plan: GuidancePlan; readonly notices: GuidanceBox[]; readonly cardFirst: boolean; readonly cardYields: boolean } {
  const card = placeGuidanceCard(laneKept(input));
  const notices = planNotices(card);
  const onCard = (place: GuidanceBox | null, boxes: readonly GuidanceBox[]) => !!place && boxes.some((notice) => crosses(place, notice, 0));
  if (!onCard(card, notices)) {
    return { plan: planGuidance({ ...input, never: [...input.never, ...notices] }, card), notices, cardFirst: true, cardYields: false };
  }
  const plain = planNotices(null);
  const withNotices = { ...input, never: [...input.never, ...plain] };
  const around = placeGuidanceCard(laneKept(withNotices));
  if (around) return { plan: planGuidance(withNotices, around), notices: plain, cardFirst: false, cardYields: false };
  // neither order keeps the card off the centre notices (the smallest landscapes): the card keeps its place and gives way
  // while a detection or an alert shows (battleHudLayout hides it under them), the toasts kept off both
  return { plan: planGuidance({ ...input, never: [...input.never, ...notices] }, card), notices, cardFirst: true, cardYields: true };
}

/**
 * The card's natural size for this pass: as measured while it shows; the last measured while its overlay is open but
 * the card measures nothing (a step's swap, a pause's hide and show); none once the overlay has closed. A pass that took
 * the card as gone while it was open planned the toasts into the card's row, and the next pass put the card back on them
 * (the browser check at 1440 x 900, 36bb485fd0).
 */
export function heldCardSize(last: GuidanceSize | null, open: boolean, measured: GuidanceSize | null): GuidanceSize | null {
  if (!open) return null;
  return measured && measured.w > 0 && measured.h > 0 ? measured : last;
}

/** The card's natural size as one pass reads it: its step, the width it shows at, and its content's height there at the
 *  full type (274: the card writes it before its fit takes a step, tutorialOverlay.ts data-natural-h). */
export interface CardReading { readonly step: string; readonly width: number; readonly scrollHeight: number }

/**
 * The card's natural size, held for its step (the plan's input must not follow the plan's output): read at the card's
 * natural width it is exact; read at a narrower place the plan gave it, the words wrapped there, an estimate from it once
 * per step, then held. Re-estimated every pass, a phone's card flipped between two places (the estimate at one width put
 * it at the other), the browser check at 390x844.
 */
export function cardNaturalSize(held: { readonly step: string; readonly size: GuidanceSize; readonly exact: boolean } | null,
  reading: CardReading | null, naturalWidth: number): { readonly step: string; readonly size: GuidanceSize; readonly exact: boolean } | null {
  if (!reading || reading.width <= 0 || reading.scrollHeight <= 0) return held;
  const exact = Math.abs(reading.width - naturalWidth) <= 1;
  if (held && held.step === reading.step && (held.exact || !exact)) return held;
  const h = Math.ceil(exact ? reading.scrollHeight : reading.scrollHeight * Math.min(1, reading.width / naturalWidth));
  return { step: reading.step, size: { w: naturalWidth, h }, exact };
}

/** True when two guidance places (or a place and any box) overlap (receipts). */
export function guidanceOverlaps(a: GuidanceBox, b: GuidanceBox): boolean {
  return crosses(a, b, 0);
}

/** The event lane's seat (px): a mouse layout's alert, a touch layout's (its planner's slot width, 214). */
export const EVENT_SEAT = Object.freeze({ mouse: { w: 320, h: 44 }, touch: { w: 214, h: 40 } });
/** A mouse layout's alert on one line, its detail beside its words (battleHudLayout.css data-event-line). */
export const EVENT_LINE_H = 28;

/**
 * The detection's place where the plan's own (mouseNoticePlan.ts) lies on a control or on the event lane's seat, which that
 * plan does not know: on the centre line, the first band clear of `blocked` from under the seat, off the sight's ring, its
 * width stepped down as the plan steps it. Null where the plan's place is clear, or no band is.
 */
export function clearDetection(at: { readonly x: number; readonly y: number; readonly w: number; readonly h: number }, width: number, height: number,
  from: number, blocked: readonly GuidanceBox[], sight: readonly GuidanceBox[]): { x: number; y: number; w: number; h: number } | null {
  const boxAt = (w: number, y0: number) => ({ x0: width / 2 - w / 2, y0, x1: width / 2 + w / 2, y1: y0 + at.h });
  // (a column too narrow for its words, 540x720's 32 px between the kill lanes, keeps the plan's own place)
  if (at.w < DETECTION_LEAST_W) return null;
  // (as wide as its words show at least: a slot's spare width on a control covers nothing)
  if (!blocked.some((b) => crosses(boxAt(DETECTION_LEAST_W, at.y), b, 0))) return null;
  for (const w of [at.w, 230, DETECTION_LEAST_W]) {
    if (w > at.w) continue;
    for (let y0 = Math.ceil(from + GUIDANCE_GAP); y0 + at.h <= height - GUIDANCE_GAP; y0 += STEP) {
      const box = boxAt(w, y0);
      if (![...blocked, ...sight].some((b) => crosses(box, b, GUIDANCE_GAP))) return { x: box.x0, y: y0, w, h: at.h };
    }
  }
  return null;
}
const DETECTION_LEAST_W = 164;

/**
 * The event lane's one seat (notices-polish-277; Main 2026-11-25, Kevin's rule "one place": the alert moved 162 to 210 px on
 * a desktop and across five heights on a portrait phone, under the sight among them): on the window's centre line, the first
 * band from under the condition lane (`laneBottom`) clear of `blocked`, the battle sight's ring (raised or not) and the HUD's
 * fixed instruments, never a view's own furniture (the scope's circle and readouts, a flight's console: those plan round the
 * seat). Where the condition lane leaves no band over the sight (a short landscape) it is the first band under the ring.
 * Where neither takes it (`small`, a phone's), the band over the lane, from the objective's foot (`top`) to the lane's top
 * (`bottom`): a small portrait phone's objective sends the lane under the map, and the column beside the map stood empty
 * while the alert lay on the stick at 360x640; then the alert's one-line form (`rows`) over the lane or under it, clear of
 * every control if not of its margin: the 40 px seat lay 14 px on the map at 320x568 (layout receipt 2026-12-29).
 * The same seat in every state of a layout.
 * A mouse layout's alert has a one-line form too (`line`): where its two lines find no band between the condition lane and
 * the ring, the line does, 3 px off the ring, before the seat goes under the sight (a flight's three-line objective at
 * 1024x600 sent it there, where the kill card stands, and the other modes' stayed over it).
 */
export function eventSeat(width: number, height: number, laneBottom: number, size: GuidanceSize, fixed: readonly GuidanceBox[],
  sight: readonly GuidanceBox[], compact: GuidanceSize | null = null, small: { readonly top: number; readonly bottom: number; readonly row: GuidanceSize } | null = null, line: GuidanceSize | null = null): GuidanceBox {
  const cx = width / 2;
  const first = Math.ceil(laneBottom + GUIDANCE_GAP);
  // (a small phone tries the widths between the two as well: 136 px cut a long alert's line where 180 were free, 568x320)
  const widths = (from: GuidanceSize, to: number) => Array.from({ length: Math.ceil((from.w - to) / 10) }, (_, i) => ({ w: from.w - i * 10, h: from.h }));
  const sizes = !compact ? [size] : small ? [...widths(size, compact.w), compact] : [size, compact];
  const boxAt = (seat: GuidanceSize, y0: number) => {
    const w = Math.min(seat.w, width - GUIDANCE_GAP * 4);
    return { x0: cx - w / 2, y0, x1: cx + w / 2, y1: y0 + seat.h };
  };
  if (line) {
    const ring = Math.min(...sight.map((b) => b.y0));
    for (const [seat, gap] of [[size, GUIDANCE_GAP], [line, 3]] as const) {
      for (let y0 = first; y0 + seat.h <= ring - gap; y0 += STEP) {
        const box = boxAt(seat, y0);
        if (!fixed.some((b) => crosses(box, b, GUIDANCE_GAP))) return box;
      }
    }
  }
  // the seat at its width, then (where no band takes it: Combined Arms' second systems column at 390x844 left none) at the
  // alert's compact width, which the layout then shows compact (battleHudLayout.ts)
  for (const seat of sizes) {
    for (let y0 = first; y0 + seat.h <= height - GUIDANCE_GAP; y0 += STEP) {
      const box = boxAt(seat, y0);
      if (![...fixed, ...sight].some((b) => crosses(box, b, GUIDANCE_GAP))) return box;
    }
  }
  if (small) {
    const free = (seat: GuidanceSize, from: number, to: number, gap: number) => {
      for (let y0 = Math.ceil(from + GUIDANCE_GAP); y0 + seat.h <= to - GUIDANCE_GAP; y0 += STEP) {
        const box = boxAt(seat, y0);
        if (!fixed.some((b) => crosses(box, b, gap)) && !sight.some((b) => crosses(box, b, 0))) return box;
      }
      return null;
    };
    for (const seat of sizes) { const box = free(seat, small.top, small.bottom, GUIDANCE_GAP); if (box) return box; }
    const rows = [...widths(small.row, sizes[sizes.length - 1].w), { w: sizes[sizes.length - 1].w, h: small.row.h }];
    // (3 px off the controls, tools/hud-touch-notices.browser.mjs's gap, touching them only where no width keeps it)
    for (const gap of [3, 0]) for (const row of rows) {
      const box = free(row, small.top, small.bottom, gap) ?? free(row, laneBottom, height, gap);
      if (box) return box;
    }
  }
  // where no band keeps the margin from everything, the band that covers the least of the fixed controls (their boxes, no
  // margin), never the sight's ring: the first band under the condition lane covered the crosshair at 844x390, where a
  // touch button stood 2 px inside the margin of the band under the ring
  let best: GuidanceBox | null = null, least = Infinity;
  for (const seat of sizes) {
    for (let y0 = first; y0 + seat.h <= height - GUIDANCE_GAP; y0 += STEP) {
      const box = boxAt(seat, y0);
      if (sight.some((b) => crosses(box, b, GUIDANCE_GAP))) continue;
      let covered = 0;
      for (const b of fixed) covered += Math.max(0, Math.min(box.x1, b.x1) - Math.max(box.x0, b.x0)) * Math.max(0, Math.min(box.y1, b.y1) - Math.max(box.y0, b.y0));
      if (covered < least) { least = covered; best = box; }
    }
  }
  return best ?? boxAt(size, first);
}
