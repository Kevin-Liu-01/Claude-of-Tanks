/**
 * src/reconnectBackoff.ts — when a dropped connection tries again (T-mp-3, arch-5). One policy and one schedule for every
 * socket that reconnects: the multiplayer transports (src/mp/transport) and the phone pad's pairing and lobby sockets
 * (src/pad/padLink.ts, src/pad/padLobby.ts). The delay starts at `initialDelayMs`, grows by `factor` to `maxDelayMs`,
 * moves ±`jitterFraction` at random so a room's clients do not retry in step, and the connection gives up once
 * `windowMs` has passed since the drop. A leaf: it imports nothing, so the pad (which never reaches src/mp) and the
 * transports share it (tools/module-boundaries.mjs, rule reconnect-backoff-is-a-leaf; src/reconnectBackoff.selftest.mjs
 * pins the schedule on all three loops and the census of hand-rolled backoffs).
 */

/** Reconnect timing: 250 ms doubling to 8 s, ±jitterFraction, inside one window. */
export interface ReconnectPolicy {
  initialDelayMs: number;
  maxDelayMs: number;
  factor: number;
  /** Fraction of the delay randomized either way so a fleet of clients does not stampede. */
  jitterFraction: number;
  /** Give up (`exhausted`) once this much time has passed since the connection was lost. */
  windowMs: number;
  /** Fail one attempt that has not opened within this time. */
  attemptTimeoutMs: number;
}

export const DEFAULT_RECONNECT: Readonly<ReconnectPolicy> = Object.freeze({
  initialDelayMs: 250,
  maxDelayMs: 8_000,
  factor: 2,
  jitterFraction: 0.2,
  // The charter's reconnect grace: a seat survives 60 s of match time.
  windowMs: 60_000,
  attemptTimeoutMs: 8_000,
});

/** Delay before reconnect attempt `attempt` (1-based); `random` in [0, 1). */
export function reconnectDelayMs(policy: ReconnectPolicy, attempt: number, random = 0.5): number {
  const exponent = Math.max(0, attempt - 1);
  const nominal = Math.min(policy.maxDelayMs, policy.initialDelayMs * policy.factor ** exponent);
  const spread = nominal * policy.jitterFraction;
  return Math.max(0, Math.round(nominal + (random * 2 - 1) * spread));
}

/** One connection's retries: the delay before the next attempt, or null once the window since the drop has passed. */
export interface ReconnectSchedule {
  /** Called when the connection drops (again): the delay before trying, or null to give up. */
  next(): number | null;
  /** The connection opened: the next drop starts a new window from attempt 1. */
  reset(): void;
}

export function createReconnectSchedule(
  policy: Readonly<ReconnectPolicy> = DEFAULT_RECONNECT,
  { now = () => Date.now(), random = Math.random }: { now?: () => number; random?: () => number } = {},
): ReconnectSchedule {
  let attempt = 0;
  let lostAtMs: number | null = null;
  return {
    next() {
      const nowMs = now();
      lostAtMs ??= nowMs;
      if (nowMs - lostAtMs >= policy.windowMs) return null;
      attempt++;
      return reconnectDelayMs(policy, attempt, random());
    },
    reset() {
      attempt = 0;
      lostAtMs = null;
    },
  };
}
