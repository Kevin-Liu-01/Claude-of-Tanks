// receipt-child.mjs — a receipt's synchronous child bounded by the CPU its tree spends, in spawnSync's shape (arch-38:
// the census's K3, tools/wall-clock-census.mjs). A receipt that ran a child with spawnSync's `timeout:` failed when the
// machine withheld the CPU for that many wall seconds, not when the child hung. The changed-only chain's runner
// (tools/changed-only/childBudget.mjs, the one budgetedSync starts) bounds the child by its tree's CPU (`budgetS`) and
// names a hang only after `hangS` of wall with no CPU progress; this starts that runner with spawnSync, so the caller
// keeps reading { status, stdout, stderr, error } as it did. GPU children keep their wall limit (it bounds a capture
// hold); this is for CPU children.
// First-party tooling: Kevin B. Liu.
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const RUNNER = fileURLToPath(new URL('./changed-only/childBudget.mjs', import.meta.url));

/**
 * spawnSync(command, args, options) with its wall `timeout` replaced: `budgetS` seconds of the tree's CPU (the old
 * timeout's seconds are the usual choice: in that wall the child could have spent at most that much of one core), and
 * `hangS` of wall with no CPU progress (default the budget's, at least 120 s). Every other option is spawnSync's. A
 * child stopped by its budget or hang exits 1 with the verdict on stderr; one ended by a signal exits 128 + its number.
 */
export function spawnBudgeted(command, args, { budgetS, hangS = Math.max(120, budgetS), pollMs = 1000, graceMs, timeout, ...options } = {}) {
  if (timeout !== undefined) throw new TypeError('spawnBudgeted: pass budgetS (the tree\'s CPU seconds), not a wall timeout');
  if (!(budgetS > 0)) throw new TypeError('spawnBudgeted: budgetS must be a positive number of CPU seconds');
  return spawnSync(process.execPath, [RUNNER, JSON.stringify({ budgetS, hangS, pollMs, graceMs }), command, ...args], options);
}
