/**
 * presentationCadence.ts — how many frames are drawn in the time 60 a second would draw one. Copyright © 2026 Kevin B. Liu.
 *
 * (fps-292; Kevin, 2026-12-28: "we can go above 60 fps yes") Many owners count drawn frames because a frame used to be a
 * sixtieth of a second: the outer shadow cascade every second one, a GPU sample every fourth, a history blend per frame.
 * They read their count here, so they run as often a second at 120 as at 60. The frame loop publishes the ratio for the
 * length of its own tick only (frameLoopScheduler.ts); a film, a capture, a warm and every rate of 60 or less read 1, where
 * each function returns its argument unchanged. A leaf: imports nothing, Node-safe.
 */

let ratio = 1;

/** The frame loop's alone: the drawn rate over 60, never under 1 (a slow machine never does more work a frame). */
export function publishPresentationRatio(next: number): void {
  ratio = Number.isFinite(next) && next > 1 ? next : 1;
}

/** Drawn frames in one sixtieth of a second: 1 at 60 and below, 2 at 120. */
export function presentationRatio(): number { return ratio; }

/** A count of frames written for 60 a second, as the count that spans the same time at the drawn rate. */
export function cadenceFrames(framesAt60: number): number {
  return ratio === 1 ? framesAt60 : Math.max(framesAt60, Math.round(framesAt60 * ratio));
}

/** What is kept of a value each frame (a decay, a history share), written for 60 a second. */
export function cadenceKeep(keepAt60: number): number {
  return ratio === 1 ? keepAt60 : Math.pow(keepAt60, 1 / ratio);
}

/** The share of the way to its target a value moves each frame, written for 60 a second. */
export function cadenceBlend(blendAt60: number): number {
  return ratio === 1 ? blendAt60 : 1 - Math.pow(1 - blendAt60, 1 / ratio);
}
