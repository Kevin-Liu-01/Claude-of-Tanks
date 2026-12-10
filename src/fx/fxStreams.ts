/**
 * fxStreams.ts — the seeded streams every effect draws from, in both fx layers.
 *
 * The class this module closes (fx-seed-281): a shared random stream couples unrelated effects. The game layer
 * (effects.ts) drew every effect from ONE mulberry32 stream per take, so the draw a muzzle blast got depended on every
 * track-dust puff, column tick and smoulder drawn before it, frame by frame: a refilm at another frame step changed the
 * smoke, and no model could replay an effect's draw. Each effect now owns its stream, keyed (scene seed, effect key,
 * part), as the cinematic layer's emitters always were (cinematicFx.ts ctxFor/rngFor).
 *
 * Game-layer keys (effects.ts opens the scopes):
 * - an effect the Scene Studio fires runs under its effect id (fx.keyed): `${id}:${entry}`, and `#n` for the entry's
 *   n-th call inside that one effect (n >= 1; a barrage's later bursts);
 * - a battle effect has no id: `${entry}#${n}`, its entry's n-th effect since the runtime's seed (presentation only: the
 *   order this seat presented its events in; nothing in the sim or a replay reads it).
 * `entry` is the runtime method or bus event the effect came in through ('destruction', 'muzzleFlash',
 * 'shell:fired', ...). Each key has two parts: the sprites (part 0, every particle, light and decal draw) and the volume
 * media (part 1, blastRecipes' `C.rand`), so a media model replays an effect's smoke from its key alone
 * (fxMediaRng) without modelling its sprites.
 *
 * Per-frame consumers (track dust, exhaust, a thruster's jet, the frame's own work) run on running streams of their
 * own (`ambient:${name}`), and a deferred part of an effect (a timer, a smoke column's ticks, a hull's pending burst)
 * forks its own stream off its effect's sprites when it is scheduled, so how many frames pass before it runs never
 * shifts a draw.
 */

export type Rng = () => number;

/** A stream whose state sits on itself, so an fx scope can save and restore it. */
export type FxStream = Rng & { state: number };

/** Canonical PRNG (mulberry32, ARCHITECTURE §1.4, held to it by tools/prng-census.mjs); the fx runtime's only copy. */
export function streamRng(seed: number): FxStream {
  function next(): number {
    next.state = (next.state + 0x6D2B79F5) | 0;
    const a = next.state;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  next.state = seed | 0;
  return next;
}

/** Stable 32-bit seed from the scene seed, an effect id and a salt. */
export function streamSeed(sceneSeed: number, id: string, salt = 0): number {
  let h = (0x811c9dc5 ^ (sceneSeed | 0) ^ Math.imul(salt | 0, 0x9e3779b1)) >>> 0;
  for (let i = 0; i < id.length; i++) {
    h ^= id.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  h ^= h >>> 16; h = Math.imul(h, 0x85ebca6b) >>> 0;
  h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35) >>> 0;
  return (h ^ (h >>> 16)) | 0;
}

/** The salt of a game-layer effect's sprites (part 0) and of its volume media (part 1). */
export const FX_PART_SALT = Object.freeze([0x5f1e, 0x3ed1] as const);

/**
 * A game-layer effect's key: `name` (the Studio effect id) or none (a battle effect), the entry it came in through,
 * and its ordinal (the entry's n-th call inside the named effect, or since the seed for a battle's).
 */
export function fxEffectKey(name: string | null, entry: string, ordinal: number): string {
  if (name == null) return `${entry}#${ordinal}`;
  return ordinal > 0 ? `${name}:${entry}#${ordinal}` : `${name}:${entry}`;
}

/** The seed of part `part` (0 sprites, 1 volume media) of the effect `key` under `sceneSeed`. */
export function fxStreamSeed(sceneSeed: number, key: string, part: 0 | 1): number {
  return streamSeed(sceneSeed, key, FX_PART_SALT[part]);
}

/**
 * The volume media stream of one game-layer effect: what blastRecipes' `C.rand` returned to it in effects.ts. A media
 * model calls the same recipes, in the same order, with `rand: fxMediaRng(seed, key)` and lays the effect's own bodies.
 * A Studio effect `id` fired through `entry` (its first call there): `fxMediaRng(seed, fxEffectKey(id, entry, 0))`.
 */
export function fxMediaRng(sceneSeed: number, key: string): Rng {
  return streamRng(fxStreamSeed(sceneSeed, key, 1));
}

/** Part `part` of a forked child's stream, from the 32-bit draw its parent's sprite stream gave it. */
export function fxForkSeed(draw: number, part: 0 | 1): number {
  return streamSeed(draw, 'fork', FX_PART_SALT[part]);
}

// ---------------------------------------------------------------------------
// The game layer's scopes (effects.ts)
// ---------------------------------------------------------------------------

/** A deferred part of an effect (a timer, a smoke column, a hull's pending burst): the states it forked when scheduled. */
export interface FxForked {
  rs: number;
  ms: number;
}

/**
 * The per-frame consumers' running streams (`ambient:${name}`): the frame's own work (update: anything a frame draws
 * that no effect owns), the hulls' track dust and wake, exhaust, a thruster's jet and a popped turret's trail. Each runs
 * on its own, so none of them shifts another's draws or an effect's.
 */
export const FX_AMBIENT_STREAMS = Object.freeze(['frame', 'dust', 'exhaust', 'thrusterJet', 'popTrail'] as const);
export type FxAmbientStream = (typeof FX_AMBIENT_STREAMS)[number];

/**
 * How each fx runtime method draws. `effects` open an effect's stream (keyed by the Studio effect id under fx.keyed,
 * else by the entry's ordinal); `ambient` run on their running stream; `quiet` draw nothing. Every method is in exactly
 * one list (fxStreams.selftest), and every bus listener opens an effect named by its event.
 */
export const FX_STREAM_ENTRIES = Object.freeze({
  effects: Object.freeze(['warmOpeningEffects', 'warmProjectilePresentation', 'muzzleFlash', 'vehicleCollision', 'impact',
    'armorScar', 'destruction', 'airframeBurst', 'loosePropHit', 'warmStructures', 'propCrush', 'propBreak',
    'composeFiringMoment', 'composeExplosionMoment', 'bladeSparks'] as const),
  ambient: Object.freeze({ update: 'frame', dust: 'dust', exhaust: 'exhaust', thrusterJet: 'thrusterJet' } as const),
  quiet: Object.freeze(['group', 'setReplaySuppressed', 'timeShiftNames', 'getReplaySuppressionDebug', 'getGuidedMissileDebug',
    'getGuidedRecordDebug', 'getAttachmentDebug', 'getStreamDebug', 'warmTextures', 'preloadTextures', 'warmTexturesChunked',
    'bindBus', 'impactDecalStats', 'trackSkirtStats', 'setLocalLights', 'clearVehicleDecals', 'prepareWorldMaterials', 'releaseWorld',
    'warmFractureCasters', 'clearFractureCasters', 'setFrozen', 'resetSeed', 'resetClock', 'resetAll', 'setAuxiliaryClock',
    'cinematicPort', 'keyed'] as const),
});

export interface FxStreamDebug { sceneSeed: number; strays: number; depth: number; ordinals: Record<string, number> }

/**
 * One fx runtime's scopes. `rng` and `mediaRand` read the open scope's sprite and volume media states (mulberry32, as
 * streamRng); an entry opens its scope and closes it on the way out, an effect's nested entries draw on in it, and a
 * deferred part carries the states it forked (one sprite draw) when it was scheduled, so it draws the same whenever it
 * runs. A draw with no scope open is a stray (an entry that opened none): the debug count, held at 0 by the receipt.
 */
export function createFxScopes(seed: number) {
  let sceneSeed = seed | 0;
  const sprites = streamRng(0);
  const media = streamRng(0);
  /** >0 inside an effect's scope: an entry it reaches (fx.destruction from a bus listener) is part of it */
  let effectDepth = 0;
  /** the Studio effect the entries run under (keyed), else null: a battle effect, keyed by its entry's ordinal */
  let effectName: string | null = null;
  const nameOrdinals = new Map<string, number>();
  const ordinals = new Map<string, number>();
  let strays = 0;
  const stack = new Int32Array(32 * 3);
  let sp = 0;
  const ambientStates = new Int32Array(FX_AMBIENT_STREAMS.length * 2);
  function reseed(newSeed: number): void {
    sceneSeed = newSeed | 0;
    ordinals.clear();
    for (let i = 0; i < FX_AMBIENT_STREAMS.length; i++) {
      ambientStates[i * 2] = fxStreamSeed(sceneSeed, `ambient:${FX_AMBIENT_STREAMS[i]}`, 0);
      ambientStates[i * 2 + 1] = fxStreamSeed(sceneSeed, `ambient:${FX_AMBIENT_STREAMS[i]}`, 1);
    }
    sprites.state = fxStreamSeed(sceneSeed, 'stray', 0);
    media.state = fxStreamSeed(sceneSeed, 'stray', 1);
  }
  reseed(seed);
  function rng(): number {
    if (sp === 0) strays++;
    return sprites();
  }
  function mediaRand(): number {
    if (sp === 0) strays++;
    return media();
  }
  function push(): void {
    if (sp >= stack.length) throw new Error('fx/fxStreams: stream scopes nest past 32');
    stack[sp++] = sprites.state; stack[sp++] = media.state; stack[sp++] = effectDepth;
  }
  function pop(): void {
    effectDepth = stack[--sp]; media.state = stack[--sp]; sprites.state = stack[--sp];
  }
  /** Opens `entry`'s effect scope, or (inside an effect) counts it in; true when it opened one. */
  function openEffect(entry: string): boolean {
    if (effectDepth > 0) { effectDepth++; return false; }
    const counts = effectName === null ? ordinals : nameOrdinals;
    const n = counts.get(entry) ?? 0;
    counts.set(entry, n + 1);
    const key = fxEffectKey(effectName, entry, n);
    push();
    sprites.state = fxStreamSeed(sceneSeed, key, 0);
    media.state = fxStreamSeed(sceneSeed, key, 1);
    effectDepth = 1;
    return true;
  }
  function closeEffect(opened: boolean): void {
    if (opened) pop(); else effectDepth--;
  }
  function forkInto(into: FxForked): void {
    const draw = (rng() * 4294967296) | 0;
    into.rs = fxForkSeed(draw, 0);
    into.ms = fxForkSeed(draw, 1);
  }
  function openForked(f: FxForked): void {
    push();
    sprites.state = f.rs; media.state = f.ms;
    effectDepth = 1;
  }
  function closeForked(f: FxForked): void {
    f.rs = sprites.state; f.ms = media.state;
    pop();
  }
  return {
    rng,
    mediaRand,
    reseed,
    openEffect,
    closeEffect,
    inEffect(entry: string, fn: () => void): void {
      const opened = openEffect(entry);
      try { fn(); } finally { closeEffect(opened); }
    },
    /** A per-frame consumer's running stream: effects it raises open their own scopes. */
    inAmbient<R>(stream: FxAmbientStream, fn: () => R): R {
      const i = FX_AMBIENT_STREAMS.indexOf(stream);
      push();
      sprites.state = ambientStates[i * 2]; media.state = ambientStates[i * 2 + 1];
      effectDepth = 0;
      try { return fn(); } finally { ambientStates[i * 2] = sprites.state; ambientStates[i * 2 + 1] = media.state; pop(); }
    },
    forkInto,
    forked(): FxForked {
      const f = { rs: 0, ms: 0 };
      forkInto(f);
      return f;
    },
    /** Run a deferred part in its own streams (they advance with it: a column's next tick goes on from here). */
    inForked<R>(f: FxForked, fn: () => R): R {
      openForked(f);
      try { return fn(); } finally { closeForked(f); }
    },
    keyed<T>(name: string, fn: () => T): T {
      const outer = effectName;
      effectName = name;
      nameOrdinals.clear();
      try { return fn(); } finally { effectName = outer; nameOrdinals.clear(); }
    },
    debug(): FxStreamDebug {
      return { sceneSeed, strays, depth: sp / 3, ordinals: Object.fromEntries(ordinals) };
    },
  };
}
export type FxScopes = ReturnType<typeof createFxScopes>;
