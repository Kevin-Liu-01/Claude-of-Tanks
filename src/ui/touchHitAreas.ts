/**
 * Touch hit areas larger than the drawn controls (mobile-controls-283; Kevin 2026-12-08: "do the thing where hitboxes are
 * larger than the actual buttons so theyre easier to hit"; docs/MOBILE-CONTROLS.md).
 *
 * One mechanism for every control on the battle's touch layout and the phone controller (/pad), never a size per button: a control's hit box is its drawn
 * box grown by TOUCH_HIT_PAD on every side and to at least TOUCH_HIT_MIN each way, about its own centre. A touch inside a
 * drawn box is that control's (the browser's own hit test). A touch outside every drawn box but inside one or more hit
 * boxes goes to the control whose centre is nearest, so where two pads overlap each takes the half nearer its own button
 * and no pad can take another control's centre (a centre is inside its own drawn box). A touch in no hit box is the
 * battlefield's (the look pad, the canvas).
 *
 * The router (installTouchHitAreas) is one capture-phase pointerdown listener on the document. It hands a padded touch to
 * its control as the control's own pointerdown, at the touch's real point, and moves the pointer's capture to the control,
 * so the control's lift, drag and cancel handlers run as for a touch on its face: the round kit, the stick and FIRE act on
 * the press, the HUD's tiles on the lift (hud.ts bindControl), the toolbar on its own captured lift.
 */

export interface TouchRect { readonly left: number; readonly top: number; readonly right: number; readonly bottom: number }

/** The least a hit box measures each way, in CSS px: past Apple's 44 pt and Material's 48 dp, a thumb's contact patch. */
export const TOUCH_HIT_MIN = 56;
/** What every hit box adds around its drawing, on each side, in CSS px (a 96 px FIRE reaches 112 px). */
export const TOUCH_HIT_PAD = 8;

/** The gap between two seats of one arc, and between a ring and the next, in CSS px: the battle's thumb zones
 *  (touchThumbZones.ts) and the phone controller's gun keys (padLayout.ts padGunSeats). The shapes below are theirs too,
 *  here so the controller's page loads them without the thumb-zone planner (mobile-hpbars-284: one request and its bytes). */
export const ARC_GAP = 10;
/** A placed shape: a round control (a circle of radius `hw`) or a box (half-extents `hw` by `hh`), centred at x, y. */
export interface ZoneShape { readonly x: number; readonly y: number; readonly hw: number; readonly hh: number; readonly round: boolean }

export const rectShape = (r: TouchRect): ZoneShape => ({ x: (r.left + r.right) / 2, y: (r.top + r.bottom) / 2,
  hw: (r.right - r.left) / 2, hh: (r.bottom - r.top) / 2, round: false });
export const roundShape = (r: TouchRect): ZoneShape => ({ ...rectShape(r), round: true });
export const shapeBox = (s: ZoneShape): TouchRect => ({ left: s.x - s.hw, top: s.y - s.hh, right: s.x + s.hw, bottom: s.y + s.hh });

/** Whether two shapes come closer than `gap`. */
export function shapesMeet(a: ZoneShape, b: ZoneShape, gap: number): boolean {
  const dx = Math.abs(a.x - b.x), dy = Math.abs(a.y - b.y);
  // (apart along one axis, apart: the seat planner asks this some hundred thousand times a plan)
  if (dx >= a.hw + b.hw + gap || dy >= a.hh + b.hh + gap) return false;
  if (a.round && b.round) return Math.hypot(dx, dy) < a.hw + b.hw + gap;
  if (!a.round && !b.round) return true;
  const [c, box] = a.round ? [a, b] : [b, a];
  // the circle's centre against the box grown by the gap
  const ex = Math.max(0, Math.abs(c.x - box.x) - box.hw), ey = Math.max(0, Math.abs(c.y - box.y) - box.hh);
  return Math.hypot(ex, ey) < c.hw + gap;
}

/** A drawn box's hit box: grown by `pad` each side and to at least `min` each way, about the drawn box's centre. */
export function touchHitRect(drawn: TouchRect, min = TOUCH_HIT_MIN, pad = TOUCH_HIT_PAD): TouchRect {
  const cx = (drawn.left + drawn.right) / 2, cy = (drawn.top + drawn.bottom) / 2;
  const hw = Math.max(min, drawn.right - drawn.left + 2 * pad) / 2;
  const hh = Math.max(min, drawn.bottom - drawn.top + 2 * pad) / 2;
  return { left: cx - hw, top: cy - hh, right: cx + hw, bottom: cy + hh };
}

const inside = (r: TouchRect, x: number, y: number): boolean => x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;

/** Which control a touch at (x, y) belongs to: the one whose drawn box holds it (the first, as the caller orders them by
 *  paint, top first), else the one with the nearest centre among those whose hit box holds it, else none. */
export function resolveTouchTarget<T>(x: number, y: number, controls: readonly { readonly key: T; readonly drawn: TouchRect }[],
  min = TOUCH_HIT_MIN, pad = TOUCH_HIT_PAD): T | null {
  for (const c of controls) if (inside(c.drawn, x, y)) return c.key;
  let best: T | null = null, bestD = Infinity;
  for (const c of controls) {
    if (!inside(touchHitRect(c.drawn, min, pad), x, y)) continue;
    const d = Math.hypot(x - (c.drawn.left + c.drawn.right) / 2, y - (c.drawn.top + c.drawn.bottom) / 2);
    if (d < bestD) { bestD = d; best = c.key; }
  }
  return best;
}

/** The battle touch layout's controls, the router's and the receipts' one list: the touch kit's, then the HUD's tiles. */
export const TOUCH_CONTROL_SELECTOR = [
  '.cot-touch.on .joy', '.cot-touch.on .round', '.cot-touch.on .quick', '.cot-touch.on .flight-climb',
  '.cot-con', '.cot-shell', '.cot-vehicle-controls>button', '.cot-special',
].join(',');

/** Where a touch on the battle's touch layout is never rerouted: a dialog, Settings, the toolbar's fold. */
export const TOUCH_ROUTER_STAND_DOWN = '[role=dialog],.cot-settings,.cot-touch .mobile-chrome';

interface RouterOptions {
  /** Whether the controls are live (the router stands down otherwise). */
  active(): boolean;
  /** The document to listen on (tests pass a fake). */
  doc?: Document;
  /** The controls (default: the battle's touch layout; the phone controller passes its own, src/pad/padLayout.ts). */
  selector?: string;
  /** Where a touch is never rerouted (default: the battle's dialogs and menus). */
  standDown?: string;
}

/** A visible, hit-testable control's drawn box, or null. */
function drawnBox(el: Element): TouchRect | null {
  const node = el as HTMLElement;
  if (typeof node.checkVisibility === 'function' && !node.checkVisibility({ checkVisibilityCSS: true } as CheckVisibilityOptions)) return null;
  if (typeof getComputedStyle === 'function' && getComputedStyle(node).pointerEvents === 'none') return null;
  const r = node.getBoundingClientRect();
  return r.width >= 1 && r.height >= 1 ? r : null;
}

/** The live controls, each with its drawn box. */
export function touchControlBoxes(doc: Document = document, selector = TOUCH_CONTROL_SELECTOR): { key: HTMLElement; drawn: TouchRect }[] {
  const out: { key: HTMLElement; drawn: TouchRect }[] = [];
  for (const el of doc.querySelectorAll<HTMLElement>(selector)) {
    const drawn = drawnBox(el);
    if (drawn) out.push({ key: el, drawn });
  }
  return out;
}

/** Install the router; returns its removal. */
export function installTouchHitAreas({ active, doc = document, selector = TOUCH_CONTROL_SELECTOR,
  standDown = TOUCH_ROUTER_STAND_DOWN }: RouterOptions): () => void {
  const onDown = (e: PointerEvent): void => {
    if (!e.isTrusted || e.pointerType === 'mouse' || !active()) return;
    const target = e.target as Element | null;
    // a touch on a control's face is the control's own (the browser hit it); one on a dialog or menu is never rerouted
    if (target?.closest?.(selector)) return;
    if (target?.closest?.(standDown)) return;
    const control = resolveTouchTarget(e.clientX, e.clientY, touchControlBoxes(doc, selector));
    if (!control) return;
    e.stopImmediatePropagation();
    e.preventDefault();
    const forwarded = new PointerEvent('pointerdown', {
      bubbles: true, cancelable: true, composed: true, pointerId: e.pointerId, pointerType: e.pointerType,
      isPrimary: e.isPrimary, clientX: e.clientX, clientY: e.clientY, screenX: e.screenX, screenY: e.screenY,
      width: e.width, height: e.height, pressure: e.pressure, button: e.button, buttons: e.buttons,
    });
    control.dispatchEvent(forwarded);
    // the control's lift, drag and cancel follow its press (a control that captured the pointer already has it)
    try { if (!control.hasPointerCapture(e.pointerId)) control.setPointerCapture(e.pointerId); } catch { /* pointer gone */ }
  };
  doc.addEventListener('pointerdown', onDown, { capture: true });
  return () => doc.removeEventListener('pointerdown', onDown, { capture: true });
}
