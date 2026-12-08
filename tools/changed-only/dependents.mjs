// (arch-26) How the regen chain writes a dependent (steps.mjs DEPENDENTS: a page built from a step's output, rewritten
// once its check says it is stale). A dependent whose write renders declares `hold` (a capture-lock class): its write
// runs inside a capture hold of that class, its child limited to what is left of the hold's cap (runInCaptureHold
// `bounded`), as the GPU steps' children are. The garage display atlas launches Chrome to raster the brand marks, so it
// is `hold: 'render'`. Every other dependent writes as a niced CPU child, as before, except one that declares `renders`
// (tank-photos-281: the hero cards and the technical drawings): its write takes its own render holds, one per browser
// chunk, warm while queued (a whole-fleet write outlasts one hold's cap), so it runs un-niced on a wall-clock limit
// (`timeoutS`), the branch a GPU child takes: the CPU watchdog would stop it while it waits frozen in the queue or
// renders. The check stays a CPU child: it renders nothing. First-party tooling: Kevin B. Liu.

/** Run `dependent`'s write; resolves with the child's { code, out }. The runners are the chain's (injected for the receipt). */
export function runDependentWrite(dependent, { runChild, runInCaptureHold, childEnv, log }) {
  const argv = [dependent.tool, ...dependent.write];
  if (!dependent.hold) return runChild(argv, { niced: !dependent.renders, timeoutS: dependent.timeoutS ?? 900, label: dependent.name });
  return runInCaptureHold((env, { secondsLeft }) => runChild(argv, { niced: false, timeoutS: secondsLeft(), label: dependent.name, env }),
    { label: `regen ${dependent.name}`, baseEnv: childEnv, log, lockClass: dependent.hold, bounded: true });
}
