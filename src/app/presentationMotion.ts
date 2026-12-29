import { Vector3 } from 'three';

import type { AerialView } from '../sim/aerialCombat.ts';
import type { MatchModePresentationState } from '../sim/matchModes.ts';

/**
 * presentationMotion.ts — what flies, rolls and falls, drawn between two simulation steps. Copyright © 2026 Kevin B. Liu.
 *
 * (fps-292) The hulls are drawn between the last two steps (game/presentationPose.ts); rounds and the mode's moving
 * objects were drawn where the last step left them, so over 60 frames a second every second picture repeated the one before
 * (a round in flight at 120: 27.8 m, 0 m, 27.8 m). This owner hands the drawing layer a copy at the hulls' own moment. The
 * simulation's objects are read and never written, and nothing here is read back by it. A network round and a watched
 * replay pose their own moments (alpha 1): their rounds pass through untouched.
 */

/** The control of tools/frame-rate-motion.browser.mjs --raw-shells: rounds drawn from the raw step. */
const RAW_ROUNDS = false;
/** A move longer than this in one step is a placement (a flag sent home, a ball on its spot), never drawn across. */
const PLACED_M = 6;
const STEP_S = 1 / 60;
/** A network mode state's moves are drawn over the time since the one before it, within these bounds (s). */
const NETWORK_SPAN_MIN_S = 1 / 60;
const NETWORK_SPAN_MAX_S = 0.15;

interface Round {
  id?: unknown;
  pos: Vector3;
  prevPos?: Vector3;
  ageS?: number;
  distM?: number;
  dead?: boolean;
}
interface Point { x: number; y: number; z: number }
interface Track { from: Point; to: Point; drawn: Point; seen: number; of: Point | null; copy: Point }

export interface PresentationMotion {
  /** After each solo step: the mode's state, and the player's own aircraft (its lens rides it). */
  step(mode: MatchModePresentationState | null | undefined, aerial?: AerialView | null): void;
  /** The rounds to draw at `alpha` of the way from the last step to this one; the live list itself at 1. */
  rounds<T>(live: readonly T[], alpha: number): T[];
  /** The mode state to draw; `network` when a server's snapshots write it. */
  mode(state: MatchModePresentationState | null, alpha: number, dtSeconds: number, network: boolean): MatchModePresentationState | null;
  /** The player's aircraft at the drawn moment, for its lens alone; the live view itself at 1 or on the ground. */
  aerial(live: AerialView | null | undefined, alpha: number): AerialView | null;
  /** The battle clock at the drawn moment. */
  timeS(timeS: number, alpha: number): number;
  /** The last drawn clock `timeS` gave. */
  readonly drawnTimeS: number;
  reset(): void;
}

const FLAG_NAMES: string[] = [];
const share = (alpha: number): number => (alpha > 0 ? Math.min(1, alpha) : 0);
const copyPoint = (out: Point, at: Point): void => { out.x = at.x; out.y = at.y; out.z = at.z; };

export function createPresentationMotion(): PresentationMotion {
  const drawnRounds: Round[] = [];
  // one copy per live round, so a slot never carries another round's fields; gone with the round
  const copies = new WeakMap<Round, Round>();
  // the mode's moving points by name: 'ball', a flag's index, a cache's id
  const tracks = new Map<string, Track>();
  let turn = 0;
  let nowS = 0;
  let lastNowS = 0;
  let drawnState: MatchModePresentationState | null = null;
  let drawnOf: MatchModePresentationState | null = null;
  let drawnAir: NonNullable<MatchModePresentationState['air']> | null = null;
  const drawnFlags: MatchModePresentationState['flags'][number][] = [];
  const drawnPickups: MatchModePresentationState['pickups'][number][] = [];
  let networkState: MatchModePresentationState | null = null;
  let networkAgeS = 0;
  let networkSpanS = NETWORK_SPAN_MAX_S;
  let wasNetwork = false;
  let clockS = 0;
  let flight: { live: AerialView; from: AerialView; to: AerialView; drawn: AerialView } | null = null;

  const follow = (name: string, at: Point, fromDrawn: boolean): void => {
    let track = tracks.get(name);
    if (!track) {
      track = { from: { x: 0, y: 0, z: 0 }, to: { x: 0, y: 0, z: 0 }, drawn: { x: 0, y: 0, z: 0 }, seen: 0, of: null, copy: { x: 0, y: 0, z: 0 } };
      tracks.set(name, track);
    } else if (track.seen === turn - 1 && Math.hypot(at.x - track.to.x, at.y - track.to.y, at.z - track.to.z) <= PLACED_M) {
      copyPoint(track.from, fromDrawn ? track.drawn : track.to);
      copyPoint(track.to, at);
      track.seen = turn;
      return;
    }
    copyPoint(track.from, at);
    copyPoint(track.to, at);
    copyPoint(track.drawn, at);
    track.seen = turn;
  };

  const followAll = (mode: MatchModePresentationState, fromDrawn: boolean): void => {
    turn++;
    if (mode.ball) follow('ball', mode.ball, fromDrawn);
    for (let i = 0; i < mode.flags.length; i++) follow(FLAG_NAMES[i] ??= `flag:${i}`, mode.flags[i]!, fromDrawn);
    for (const pickup of mode.pickups) if (pickup.airDrop) follow(pickup.id, pickup, fromDrawn);
    for (const [name, track] of tracks) if (track.seen !== turn) tracks.delete(name);
  };

  // hot-path: every battle frame of a mode with moving objects
  const at = <T extends Point>(name: string, value: T, t: number): T => {
    const track = tracks.get(name);
    if (!track) return value;
    const { from, to, drawn } = track;
    if (track.of !== value) { track.of = value; track.copy = { x: 0, y: 0, z: 0 }; } // alloc-ok: once for each object the state names
    drawn.x = from.x + (to.x - from.x) * t;
    drawn.y = from.y + (to.y - from.y) * t;
    drawn.z = from.z + (to.z - from.z) * t;
    Object.assign(track.copy, value); // alloc-ok: writes the kept copy's own fields
    copyPoint(track.copy, drawn);
    return track.copy as T;
  };

  // hot-path: every battle frame of a mode with moving objects
  const draw = (state: MatchModePresentationState, t: number): MatchModePresentationState => {
    if (!tracks.size && !state.air) return state;
    // a new state starts a new copy, so a field it no longer carries is gone; between two steps the copy is kept
    if (!drawnState || drawnOf !== state) { drawnOf = state; drawnState = {} as MatchModePresentationState; drawnAir = null; } // alloc-ok: once a published state
    const out = Object.assign(drawnState, state); // alloc-ok: writes the kept copy's own fields
    if (state.ball) out.ball = at('ball', state.ball, t);
    if (state.flags.length) {
      for (let i = 0; i < state.flags.length; i++) drawnFlags[i] = at(FLAG_NAMES[i] ??= `flag:${i}`, state.flags[i]!, t); // alloc-ok: a name once
      drawnFlags.length = state.flags.length;
      out.flags = drawnFlags;
    }
    if (state.pickups.length) {
      for (let i = 0; i < state.pickups.length; i++) {
        const pickup = state.pickups[i]!;
        drawnPickups[i] = pickup.airDrop ? at(pickup.id, pickup, t) : pickup;
      }
      drawnPickups.length = state.pickups.length;
      out.pickups = drawnPickups;
    }
    return out;
  };

  const reset = (): void => {
    tracks.clear();
    drawnRounds.length = 0;
    drawnState = drawnOf = null;
    flight = null;
    networkState = null;
    wasNetwork = false;
    nowS = lastNowS = clockS = 0;
  };

  return {
    step(mode, aerial) {
      if (wasNetwork) reset();
      if (!aerial?.active) flight = null;
      else if (flight?.live !== aerial) flight = { live: aerial, from: { ...aerial }, to: { ...aerial }, drawn: { ...aerial } };
      else { Object.assign(flight.from, flight.to); Object.assign(flight.to, aerial); }
      if (!mode) { if (tracks.size) tracks.clear(); return; }
      followAll(mode, false);
      lastNowS = nowS;
      nowS = mode.air?.nowS ?? 0;
    },
    // hot-path: every battle frame
    rounds<T>(live: readonly T[], alpha: number): T[] {
      if (alpha >= 1 || RAW_ROUNDS || !live.length) return live as T[];
      const back = 1 - share(alpha);
      const list = live as unknown as readonly Round[];
      for (let i = 0; i < list.length; i++) {
        const round = list[i]!;
        let drawn = copies.get(round);
        if (!drawn) copies.set(round, drawn = { pos: new Vector3(), prevPos: new Vector3() }); // alloc-ok: once a round
        const { pos, prevPos } = drawn;
        // the round's own fields (its velocity, spec and marks are shared, read only), then its drawn place and flight so far
        Object.assign(drawn, round); // alloc-ok: writes the kept copy's own fields
        drawn.pos = pos;
        drawn.prevPos = prevPos;
        pos.copy(round.pos);
        if (round.prevPos) {
          pos.lerp(round.prevPos, back);
          prevPos!.copy(round.prevPos);
          if (typeof round.distM === 'number') drawn.distM = Math.max(0, round.distM - round.pos.distanceTo(pos));
        } else prevPos!.copy(pos);
        if (typeof round.ageS === 'number') drawn.ageS = Math.max(0, round.ageS - back * STEP_S);
        drawnRounds[i] = drawn;
      }
      drawnRounds.length = list.length;
      return drawnRounds as unknown as T[];
    },
    // hot-path: every battle frame
    mode(state, alpha, dtSeconds, network) {
      if (!state) { if (network) reset(); return null; }
      if (!network) {
        if (wasNetwork) reset();
        if (alpha >= 1) return state;
        const t = share(alpha);
        const drawn = draw(state, t);
        if (state.air && drawn !== state) {
          const from = nowS - lastNowS;
          drawnAir ??= {} as NonNullable<MatchModePresentationState['air']>; // alloc-ok: once a published state
          Object.assign(drawnAir, state.air); // alloc-ok: writes the kept copy's own fields
          drawnAir.nowS = from > 0 && from < 0.1 ? state.air.nowS - from * (1 - t) : state.air.nowS;
          drawn.air = drawnAir;
        }
        return drawn;
      }
      if (!wasNetwork) { reset(); wasNetwork = true; }
      networkAgeS += dtSeconds;
      if (state !== networkState) {
        // the next snapshot's places, reached over the time the last one stood: from where each thing is drawn now
        followAll(state, true);
        networkSpanS = Math.min(NETWORK_SPAN_MAX_S, Math.max(NETWORK_SPAN_MIN_S, networkState ? networkAgeS : 0));
        networkState = state;
        networkAgeS = 0;
      }
      return draw(state, share((networkAgeS + dtSeconds) / networkSpanS));
    },
    // hot-path: every battle frame of a flight
    aerial(live, alpha) {
      if (!live) return null;
      if (alpha >= 1 || !live.active || flight?.live !== live) return live;
      const { from, to, drawn } = flight;
      // a launch from another dock is a placement too
      const t = Math.hypot(to.x - from.x, to.y - from.y, to.z - from.z) > PLACED_M ? 1 : share(alpha);
      Object.assign(drawn, live); // alloc-ok: writes the kept copy's own fields
      drawn.x = from.x + (to.x - from.x) * t;
      drawn.y = from.y + (to.y - from.y) * t;
      drawn.z = from.z + (to.z - from.z) * t;
      drawn.yaw = to.yaw - Math.atan2(Math.sin(to.yaw - from.yaw), Math.cos(to.yaw - from.yaw)) * (1 - t);
      drawn.batteryS = to.batteryS + (from.batteryS - to.batteryS) * (1 - t);
      return drawn;
    },
    timeS(timeS, alpha) { return clockS = alpha >= 1 ? timeS : Math.max(0, timeS - (1 - share(alpha)) * STEP_S); },
    get drawnTimeS() { return clockS; },
    reset,
  };
}

/** The hulls' own two-step poses (game/battlePresentationRuntime.ts). */
interface HullPoses { captureSoloPoses(): void; resetSoloPoses(): void }
interface SoloBattle { readonly matchModeState?: unknown; readonly player?: { readonly aerial?: AerialView | null } | null }

/** A solo step's drawn state taken as one, and restarted as one from a battle's first step: hulls, rounds, mode objects. */
export function createSoloPoses(motion: PresentationMotion, hulls: HullPoses, battle: () => SoloBattle): { capture(): void; reset(): void } {
  return {
    capture() {
      hulls.captureSoloPoses();
      const { matchModeState, player } = battle();
      motion.step(matchModeState as MatchModePresentationState | null | undefined, player?.aerial);
    },
    reset() { hulls.resetSoloPoses(); motion.reset(); },
  };
}
