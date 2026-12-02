// fleetLoaded(): the mark a rows-keyed step's tool (steps.mjs `keys: 'rows'`) calls once its imports have finished and
// before it measures anything. Under tools/changed-only/rows-trace.mjs (NODE_V8_COVERAGE set, COT_ROWS_TRACE=1) it
// writes the coverage taken while the fleet loaded and resets the counters (v8.takeCoverage), so the coverage files
// written after the mark hold the work alone: every function that runs then must lie in the step's tool closure. It
// prints the mark's time and lets the clock pass it, so no later coverage file shares the load file's millisecond.
// Elsewhere it does nothing. First-party tooling: Kevin B. Liu.
import { takeCoverage } from 'node:v8';

let marked = false;
export function fleetLoaded() {
  if (marked) return;
  marked = true;
  if (process.env.COT_ROWS_TRACE !== '1' || !process.env.NODE_V8_COVERAGE) return;
  takeCoverage();
  const at = Date.now();
  while (Date.now() <= at + 1) { /* the next coverage file is named after a later millisecond */ }
  process.stderr.write(`[rows-trace] fleet loaded pid=${process.pid} at=${at}\n`);
}
