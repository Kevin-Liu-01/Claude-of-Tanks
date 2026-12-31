/**
 * What a mouse layout's map, in the window's lower right corner, and its neighbours leave each other. The map's large step
 * (M, kept from battle to battle) lay over the scope's vision switch from 800x600 to 1366x768, over the binoculars' call-ins
 * at 900x700, and over the spectate bar's way out to the Garage from 768 to 1366 px wide. DOM-free: battleHudLayout.ts
 * measures the boxes and writes the seats.
 */
interface Box { readonly left: number; readonly top: number; readonly right: number; readonly bottom: number; readonly width: number; readonly height: number }

/** The gap kept between the map and a neighbour. */
const GAP = 8;
/** The scope's vision switch at its widest (aerialHud.css; the Japanese infrared view, 205 px) and its height. The map keeps off
 *  its seat whether the sight is up or not, so it never changes size with the zoom. */
const VISION_W = 206, VISION_H = 48;
/** The least width the spectate bar reads at centred; with less, it takes the gap left of the map instead. */
const SPEC_LEAST = 480;
/** The windows' floor gutter and the spectate bar's height (spectatorSwitcher.ts). */
const EDGE = 16, SPEC_H = 64;

/**
 * The widest a map in the lower right corner may be: beside or under each neighbour, whichever leaves the larger map, and
 * never under the first step (32 % of the height). `visionReach`: from the sight to the vision switch's left edge.
 * `controls`: what a view has up (hudViewControls.ts), given at the large step alone.
 */
export function cornerMapCap(map: Box, width: number, height: number, visionReach: number, controls: readonly Box[]): number {
  if (map.left <= width / 2 || map.bottom <= height / 2) return Infinity;
  // (the cap sizes the plate's width; its grid labels make it taller by their row less their column)
  const rows = Math.max(0, map.height - map.width);
  const beside = (right: number, bottom: number) => Math.max(map.right - GAP - right, map.bottom - GAP - bottom - rows);
  let cap = beside(Math.min(width / 2 + visionReach, width - 180) + VISION_W, (height + VISION_H) / 2);
  for (const box of controls) cap = Math.min(cap, beside(box.right, box.bottom));
  return Math.max(cap, height * 0.32);
}

/** The least width Watch's bar reads at beside a short landscape phone's map, and up to 600 px wide, where the seat drops its
 *  word (watchHud.ts); with less it hangs under the map. */
const RIDE_LEAST = 460, RIDE_LEAST_SMALL = 380;

/**
 * Watch's bar beside a landscape phone's map in the upper left corner: its centre, as near the window's as the map leaves
 * it, and its widest; null where the centred bar clears the map, or the gap right of it is under what the bar reads at.
 * Under the map's large step the bar stood on the sight and the systems row at 740x360. `edge`: the right margin.
 */
export function rideBarSeat(map: Box | null, bar: number, width: number, edge: number): { max: number; x: number } | null {
  if (!map || map.left >= width / 2 || (width - bar) / 2 >= map.right) return null;
  const left = map.right + GAP, max = width - edge - left;
  return max < (width <= 600 ? RIDE_LEAST_SMALL : RIDE_LEAST) ? null : { max, x: left + Math.min(bar, max) / 2 };
}

/**
 * The spectate bar's widest beside a map in its band, and its centre where it leaves the window's (null: no such map).
 * `leftward`: a tablet-width window's bar, which stands on the left edge (responsiveSurfaces.css).
 */
export function spectateBarSeat(map: Box | null, width: number, height: number, leftward: boolean): { max: number; x: number | null } | null {
  if (!map || map.left <= width / 2 || map.bottom <= height - EDGE - SPEC_H) return null;
  const gap = map.left - GAP - EDGE, centred = 2 * (map.left - GAP - width / 2);
  if (leftward) return { max: gap, x: null };
  return centred < SPEC_LEAST ? { max: gap, x: EDGE + gap / 2 } : { max: centred, x: null };
}
