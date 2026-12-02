// ridingPartsWorkerPrefetch.selftest.mjs — the riding-parts worker prefetches every option set the committed manifest names
// (arch-35; arch-34 made the manifest a regen-chain step, and nothing standing drove the worker over it: Main's TESTS-OWED).
// The worker module runs in Node with a stub message port: the page asks for some tanks first and says what it holds.
// Pass rules, written before measuring:
// R1 every option set the manifest holds is built and posted once (a wire, never null: the manifest names only buildable
//    sets), then 'riding-parts-done'.
// R2 the asked-for tanks' sets lead, in their order.
// R3 a set the page holds is never posted. Control: holding all but two, exactly those two are posted.
// First-party: Kevin B. Liu.
import assert from 'node:assert/strict';
import { RIDING_PARTS_BY_SPEC, RIDING_PARTS_KEYS } from './ridingPartsManifest.generated.ts';

const posted = [];
let finish = null;
globalThis.postMessage = (message) => { posted.push(message); if (message.kind === 'riding-parts-done') finish?.(); };
await import('./ridingPartsWorker.ts');
/** One request to the worker: the keys it posted, in order. */
const ask = async (order, have) => {
  posted.length = 0;
  const done = new Promise((resolve) => { finish = resolve; });
  globalThis.onmessage({ data: { order, have } });
  await done;
  assert.equal(posted.at(-1)?.kind, 'riding-parts-done', 'the worker ends its reply with done');
  return posted.filter((message) => message.kind === 'riding-part').map((message) => message.wire.key);
};

const sets = RIDING_PARTS_KEYS.filter((key) => typeof key === 'string');
assert.ok(sets.length > 0, 'setup: the manifest holds option sets');
const order = Object.keys(RIDING_PARTS_BY_SPEC).slice(0, 3);
const first = [...new Set(order.flatMap((id) => RIDING_PARTS_BY_SPEC[id].map((at) => RIDING_PARTS_KEYS[at])))];

// R1, R2
const keys = await ask(order, []);
assert.equal(new Set(keys).size, keys.length, 'R1: each set posted once');
assert.deepEqual([...keys].sort(), [...sets].sort(), `R1: every set the manifest holds is built and posted (${keys.length} of ${sets.length})`);
assert.deepEqual(keys.slice(0, first.length), first, `R2: ${order.join(', ')}'s sets lead, in order`);

// R3 and its control
const wanted = [sets.at(-1), sets[Math.floor(sets.length / 2)]];
const held = await ask([], sets.filter((key) => !wanted.includes(key)));
assert.deepEqual([...held].sort(), [...wanted].sort(), 'R3 control: holding all but two, exactly those two are posted');
assert.deepEqual(await ask(order, sets), [], 'R3: a page that holds every set is sent none');

console.log(`ridingPartsWorkerPrefetch.selftest: PASS (${keys.length} sets built and posted once, ${order.join(', ')}'s ${first.length} first; `
  + 'a held set never posted, control: all but two held posts the two)');
