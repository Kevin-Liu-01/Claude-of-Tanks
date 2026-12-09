/**
 * dust-sheets-283 (D4c): the media tier's track skirt keeps at most `capacity` bodies alive, and chooses who loses at the
 * cap. A first-come cap refused the newest birth, so a hull near the camera lost its trail to hulls that spawned first
 * (a 14v14 desert opening refused 226 births within 60 m). Here a birth at the cap evicts the live body with the lowest
 * screen importance: its opacity over its own peak (the media's fade-in and fade-out erosion), times
 * min(1, 60 m / its camera distance): oldest, most faded and farthest first. A body within 60 m of the camera still
 * above 30 % of its own peak goes last of all (D4d: that weighting alone traded 371 such bodies for brighter mid-range
 * ones); one is evicted only when the cap holds nothing else, and each such instant is logged with the near live
 * count. A birth within 60 m always takes a place; a farther one only from a body that matters less than it would
 * (else it is refused, a far gap).
 *
 * No allocation per birth: one scan of the records, O(capacity).
 */

/** Within this camera distance (m) a birth is never refused; it is also the importance's full-weight reach. */
export const SKIRT_NEAR_M = 60;
/** An eviction within SKIRT_NEAR_M of a body still above this share of its own peak opacity is a visible loss. */
export const SKIRT_NEAR_LIT = 0.3;
/** How many evicted bodies' opacities the receipts keep. */
const EVICT_LOG = 512;
/** How many near-lit eviction instants the receipts keep. */
const NEAR_LIT_LOG = 256;

const smooth01 = (x: number): number => { const c = Math.min(1, Math.max(0, x)); return c * c * (3 - 2 * c); };

/** A camera distance's band: [within 60 m, 60-120 m, beyond]. */
export function skirtBand(camDistM: number): number {
  return camDistM < SKIRT_NEAR_M ? 0 : camDistM < 2 * SKIRT_NEAR_M ? 1 : 2;
}

export interface SkirtBudget {
  readonly capacity: number;
  /** Bodies alive at `now` (fx s); fills liveBy. */
  live(now: number): number;
  /** Live bodies by their band at birth, as of the last live(). */
  readonly liveBy: number[];
  /**
   * Where a birth `camDistM` from the camera at (camX, camZ) goes: a record index to fill(), or -1 when it is refused.
   * When the index held a live body that body is evicted: evictSlot/evictBirth name its media slot (-1 if none) and
   * birth, for the caller to end it.
   */
  admit(now: number, camX: number, camZ: number, camDistM: number): number;
  readonly evictSlot: number;
  readonly evictBirth: number;
  /** Record the body born into `at` (its media slot, -1 if none). */
  fill(at: number, birth: number, life: number, fadeIn: number, fadeOut: number, density: number, x: number, z: number,
    slot: number, band: number): void;
  /** A body's opacity over its own peak at `now`; `young` counts a body still fading in as full (it is about to be). */
  shown(at: number, now: number, young: boolean): number;
  shift(delta: number): void;
  reset(): void;
  stats(): {
    peak: number; refused: number; evicted: number; evictedNearLit: number; bornBy: number[]; refusedBy: number[];
    evictedBy: number[]; evictAlpha: [number, number, number][]; nearLitAt: [number, number][];
  };
}

/** `evict` false is the first-come rule (a birth at the cap is refused), D4c's control. */
export function createSkirtBudget(capacity: number, evict = true): SkirtBudget {
  const death = new Float64Array(capacity), birthT = new Float64Array(capacity);
  const life = new Float32Array(capacity), fadeIn = new Float32Array(capacity), fadeOut = new Float32Array(capacity);
  const dens = new Float32Array(capacity), bx = new Float32Array(capacity), bz = new Float32Array(capacity);
  const slot = new Int32Array(capacity).fill(-1), band = new Uint8Array(capacity);
  const liveBy = [0, 0, 0], bornBy = [0, 0, 0], refusedBy = [0, 0, 0], evictedBy = [0, 0, 0];
  const evictAlpha: [number, number, number][] = [];
  // each eviction of a near body still showing: [fx s, near live bodies then] (it happens only when they fill the cap)
  const nearLitAt: [number, number][] = [];
  let liveAt = NaN, liveN = 0, peak = 0, refused = 0, evicted = 0, evictedNearLit = 0;
  const out = { evictSlot: -1, evictBirth: 0 };

  function shown(i: number, now: number, young: boolean): number {
    const age = now - birthT[i], t = age / Math.max(1e-3, life[i]);
    const fin = young && age < fadeIn[i] ? 1 : smooth01(age / Math.max(1e-3, fadeIn[i]));
    return fin * (1 - smooth01((t - fadeOut[i]) / Math.max(1e-3, 1 - fadeOut[i])));
  }
  function live(now: number): number {
    if (now === liveAt) return liveN;
    let n = 0;
    liveBy.fill(0);
    for (let i = 0; i < capacity; i++) if (death[i] > now) { n++; liveBy[band[i]]++; }
    liveAt = now; liveN = n;
    return n;
  }
  const reach = (d: number): number => Math.min(1, SKIRT_NEAR_M / Math.max(1, d));
  function admit(now: number, camX: number, camZ: number, camDistM: number): number {
    live(now);
    out.evictSlot = -1;
    const b = skirtBand(camDistM);
    // the least important live body: near ones still showing (tier 1) after every other (tier 0)
    let at = -1, low = Infinity, lowTier = 2, nearLive = 0;
    for (let i = 0; i < capacity; i++) {
      if (!(death[i] > now)) { at = i; low = -1; lowTier = -1; break; }
      if (!evict) continue;
      const d = Math.hypot(camX - bx[i], camZ - bz[i]), s = shown(i, now, true);
      if (d < SKIRT_NEAR_M) nearLive++;
      const tier = d < SKIRT_NEAR_M && s > SKIRT_NEAR_LIT ? 1 : 0;
      const w = s * reach(d);
      if (tier < lowTier || (tier === lowTier && w < low)) { lowTier = tier; low = w; at = i; }
    }
    if (low >= 0 && (!evict || at < 0 || (b > 0 && (lowTier > 0 || low >= reach(camDistM))))) {
      refused++; refusedBy[b]++; return -1;
    }
    bornBy[b]++;
    if (low < 0) { liveN++; liveBy[b]++; return at; }
    // the evicted body: its band and opacity now (over its own peak, absolute)
    const eb = skirtBand(Math.hypot(camX - bx[at], camZ - bz[at]));
    const rel = shown(at, now, false);
    evicted++; evictedBy[eb]++;
    if (eb === 0 && rel > SKIRT_NEAR_LIT) {
      evictedNearLit++;
      if (nearLitAt.length >= NEAR_LIT_LOG) nearLitAt.shift();
      nearLitAt.push([now, nearLive]);
    }
    if (evictAlpha.length >= EVICT_LOG) evictAlpha.shift();
    evictAlpha.push([eb, rel, rel * dens[at]]);
    out.evictSlot = slot[at]; out.evictBirth = birthT[at];
    liveBy[band[at]]--; liveBy[b]++;
    return at;
  }
  function fill(at: number, birth: number, l: number, fi: number, fo: number, d: number, x: number, z: number, s: number,
    b: number): void {
    birthT[at] = birth; death[at] = birth + l; life[at] = l; fadeIn[at] = fi; fadeOut[at] = fo; dens[at] = d;
    bx[at] = x; bz[at] = z; slot[at] = s; band[at] = b;
    if (liveN > peak) peak = liveN;
  }
  return {
    capacity,
    live,
    liveBy,
    admit,
    get evictSlot() { return out.evictSlot; },
    get evictBirth() { return out.evictBirth; },
    fill,
    shown,
    shift(delta: number) {
      for (let i = 0; i < capacity; i++) { death[i] += delta; birthT[i] += delta; }
      liveAt = NaN;
    },
    reset() {
      death.fill(0); slot.fill(-1); liveAt = NaN; liveN = 0; peak = 0; refused = 0; evicted = 0; evictedNearLit = 0;
      liveBy.fill(0); bornBy.fill(0); refusedBy.fill(0); evictedBy.fill(0); evictAlpha.length = 0;
      nearLitAt.length = 0;
    },
    stats: () => ({
      peak, refused, evicted, evictedNearLit, bornBy: [...bornBy], refusedBy: [...refusedBy], evictedBy: [...evictedBy],
      evictAlpha: evictAlpha.map((e) => [e[0], +e[1].toFixed(3), +e[2].toFixed(3)] as [number, number, number]),
      nearLitAt: nearLitAt.map((e) => [+e[0].toFixed(2), e[1]] as [number, number]),
    }),
  };
}
