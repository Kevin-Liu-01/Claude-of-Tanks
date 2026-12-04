// A tank's crew fit run to its fixed point (282, seat-fixpoint-282). fitCrewSeats takes the committed seats as its
// incumbent (crew-seat-fit.mjs RISE_COST, the clearance hold), so the seats it writes are next time's incumbent; a pass
// from an incumbent that is not its own output can land elsewhere (the 282 whole-fleet fit, one pass from the pre-fit
// seats: cv9040c's gunner then moved 1.6 mm on the next pass, and only gen-crew-seats --check saw it). The generator
// fits each tank from its own output until a pass reproduces its incumbent byte for byte, so every row it writes is a
// fixed point; a tank that does not converge within FIXPOINT_PASSES throws at the producer with its id and last move.
// First-party tooling: Kevin B. Liu.

export const FIXPOINT_PASSES = 4;

const text = (seats) => JSON.stringify(seats);

/** The largest pelvis move between two passes' seats, as "<crew> <mm> mm" (a seat that appeared or went is named so). */
function largestMove(before, after) {
  let worst = null;
  for (const seat of after) {
    const was = (before ?? []).find((row) => row.crew === seat.crew && row.frame === seat.frame);
    if (!was) return `${seat.crew} new`;
    const mm = 1000 * Math.hypot(...seat.pelvis.map((value, axis) => value - was.pelvis[axis]));
    if (!worst || mm > worst.mm) worst = { crew: seat.crew, mm };
  }
  return worst ? `${worst.crew} ${worst.mm.toFixed(2)} mm` : 'no seats';
}

/** `fit(incumbent)` from `incumbent` until a pass returns its incumbent byte for byte (as the rows are written:
 *  JSON), at most `maxPasses` fits. Returns { seats, passes }; throws with `id` and the last pass's move otherwise. */
export function fitToFixedPoint(fit, incumbent, { id, maxPasses = FIXPOINT_PASSES } = {}) {
  let from = incumbent ?? null;
  for (let pass = 1; pass <= maxPasses; pass += 1) {
    const seats = JSON.parse(text(fit(from)));
    if (from && text(seats) === text(from)) return { seats, passes: pass };
    if (pass === maxPasses) {
      throw new Error(`${id}: the crew fit reached no fixed point in ${maxPasses} pass${maxPasses === 1 ? '' : 'es'} `
        + `(the last moved ${largestMove(from, seats)})`);
    }
    from = seats;
  }
  throw new Error(`${id}: maxPasses must be at least 1`);
}
