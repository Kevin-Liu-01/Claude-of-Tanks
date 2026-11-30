// The capture lock's backfill policy (arch-22, T-tools-7; the rule Main approved 2026-11-30), pure: tools/capture-lock.mjs
// reads the queue and the holders and asks it. First-party tooling: Kevin B. Liu.
//
// A timing (or older-copy exclusive) ticket at the head waits for every holder to leave, and FIFO between the classes kept
// every render behind it waiting too, with a render slot free: renders sat idle for hours behind a timing head blocked by
// one long render hold. EASY backfill: a render R behind a blocked head H may take a free slot when
//   1. R's ticket is `bounded` (its hold ends by its cap: withCaptureHold stops a backfilled work at its cap, and its lock
//      goes at most BACKFILL_END_GRACE_MS later; the chain's chunk holds, and with-capture-lock --backfill);
//   2. every ready ticket between H and R is a render (a second timing ticket blocks), and fewer eligible renders queued
//      before R than there are free slots (renders keep FIFO among themselves);
//   3. now + R's cap + BACKFILL_END_GRACE_MS <= T_H, the holders' reservation: the latest `startedAt + cap` among them (a
//      raised cap counts as the base cap while a release ticket waits, as the holder itself applies it).
// A release-priority head is never passed (it waits behind the holds running when it came, never behind the queue), and a
// backfill only joins a render group that holds now: once the holders have left, the head goes next.
// So H starts no later than T_H + the largest cap among the backfilled holds then running (+ the grace), on any trace,
// holders that end early included. A holder whose start or cap is unknown (an older copy's) allows no backfill; older
// copies never write `bounded`, so they keep FIFO, and a backfilled render is only a holder to them. Every grant appends a
// `backfill` line to the hold log (who passed whom, its cap, its end, the head's reservation, the holders' ends) and
// every stop at the cap a `backfill-stop` line, so the bound is checked from the log alone (tools/capture-backfill.selftest.mjs).

/** How long past its cap a backfilled hold can keep the lock: withCaptureHold's grace (60 s) and teardown wait (120 s),
 *  and a minute of slack for late timers and the lock's own short synchronous stalls (process probes, the members mutex). */
export const BACKFILL_END_GRACE_MS = 4 * 60_000;

/**
 * Whether a render ticket may pass a blocked head now: { pass, why, reservation }. `head` and `between` are the ready
 * tickets ahead ({ lockClass, bounded, capMs }), `self` this ticket's terms, `holderEnds` the holders' expected ends (ms;
 * null when one is unknown, [] when nothing holds), `freeSlots` the render slots free now.
 */
export function backfillDecision({ now, head, between = [], self, holderEnds, freeSlots, graceMs = BACKFILL_END_GRACE_MS }) {
  const no = (why) => ({ pass: false, why, reservation: null });
  if (!self?.bounded) return no('not bounded');
  if (!head || head.lockClass === 'render') return no('no blocked head');
  if (head.priority === 'release') return no('a release ticket heads the queue: it is never passed');
  if (holderEnds === null) return no('a holder\'s start or cap is unknown');
  if (!holderEnds.length) return no('nothing holds: the head goes next');
  const reservation = Math.max(...holderEnds);
  const fits = (ticket) => Boolean(ticket?.bounded) && ticket.lockClass === 'render' && ticket.capMs > 0 && now + ticket.capMs + graceMs <= reservation;
  if (between.some((ticket) => ticket.lockClass !== 'render')) return no('a ticket that is no render waits between the head and this one');
  if (!fits({ ...self, lockClass: 'render' })) return { pass: false, why: 'its cap ends after the head\'s reservation', reservation };
  if (between.filter(fits).length >= freeSlots) return { pass: false, why: 'eligible renders queued before it take the free slots', reservation };
  return { pass: true, why: 'fits before the head\'s reservation', reservation };
}
