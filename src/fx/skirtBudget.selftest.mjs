// dust-sheets-283 (D4c): the track skirt's cap chooses who loses. A birth near the camera is never refused; at the cap
// it evicts the live body that matters least on screen (faded, far), never one near the camera that still shows while a
// fainter or farther one is alive. The first-come rule (evict false: the cap refuses the newest birth, as before) is
// this receipt's control: it refuses the near birth.
import assert from 'node:assert/strict';
import { createSkirtBudget, SKIRT_NEAR_LIT, SKIRT_NEAR_M, skirtBand } from './skirtBudget.ts';

const CAP = 8;
// a body like the recipe's: 4 s life, 0.15 s fade-in, fade-out erosion from 40 % of its life, density 0.2
const lay = (B, now, camX, x, z = 0, life = 4) => {
  const at = B.admit(now, camX, 0, Math.abs(x - camX));
  if (at >= 0) B.fill(at, now, life, 0.15, 0.4, 0.2, x, z, 100 + at, skirtBand(Math.abs(x - camX)));
  return at;
};

// bands
assert.equal(skirtBand(10), 0); assert.equal(skirtBand(SKIRT_NEAR_M), 1); assert.equal(skirtBand(130), 2);

function crowd(evict) {
  const B = createSkirtBudget(CAP, evict);
  // a far column fills the cap at t = 0..0.7 (200 m away), all alive at t = 1
  for (let i = 0; i < CAP; i++) assert.ok(lay(B, i * 0.1, 0, 200 + i) >= 0, 'room under the cap');
  assert.equal(B.live(1), CAP);
  return B;
}

{ // a near birth at the cap evicts the farthest/faintest body and is laid
  const B = crowd(true);
  const at = lay(B, 1, 0, 20);
  assert.ok(at >= 0, 'a birth within 60 m is never refused');
  assert.ok(B.evictSlot >= 100, 'the evicted body names its media slot');
  const s = B.stats();
  assert.equal(s.refused, 0); assert.equal(s.evicted, 1); assert.deepEqual(s.evictedBy, [0, 0, 1]);
  assert.equal(s.evictedNearLit, 0);
  assert.equal(B.live(1), CAP, 'the cap holds');
  assert.deepEqual([...B.liveBy], [1, 0, CAP - 1]);
}

{ // control: the first-come rule refuses the same near birth
  const B = crowd(false);
  assert.equal(lay(B, 1, 0, 20), -1, 'first-come refuses the near birth (the control the eviction must beat)');
  assert.deepEqual(B.stats().refusedBy, [1, 0, 0]);
}

{ // importance: of two far bodies at one distance, the older, more faded one goes first
  const B = createSkirtBudget(2);
  lay(B, 0, 0, 200, 0, 4);      // born at 0: at t = 3.5 it is 87 % through its life, eroding
  lay(B, 3, 0, 200, 0, 4);      // born at 3: fully shown at 3.5
  const old = B.shown(0, 3.5, false), young = B.shown(1, 3.5, false);
  assert.ok(old < 0.3 && young > 0.95, `faded ${old.toFixed(2)} vs shown ${young.toFixed(2)}`);
  lay(B, 3.5, 0, 30);
  assert.equal(B.evictBirth, 0, 'the faded body is evicted, not the fresh one');
  assert.ok(B.stats().evictAlpha[0][1] < 0.3);
}

{ // tiers: a near body still showing outlasts a brighter one beyond 60 m (D4d; the weighting alone traded it away)
  const B = createSkirtBudget(2);
  lay(B, 0, 0, 30, 0, 4);       // near: at t = 2.6 about 0.5 of its peak, eroding
  lay(B, 2.5, 0, 80, 0, 4);     // 80 m: fresh, its weight 1 x 60/80 = 0.75 above the near body's
  const near = B.shown(0, 2.6, false);
  assert.ok(near > 0.3 && near < 0.75, `near body ${near.toFixed(2)} of its peak`);
  lay(B, 2.6, 0, 10);
  assert.equal(B.evictBirth, 2.5, 'the 80 m body goes, not the near one still showing');
  assert.equal(B.stats().evictedNearLit, 0);
}

{ // a far birth takes no place from bodies that matter more than it would; a near one still evicts the least of them
  const B = createSkirtBudget(CAP);
  for (let i = 0; i < CAP; i++) lay(B, i * 0.01, 0, 10 + i);   // all near and fresh
  assert.equal(lay(B, 0.5, 0, 150), -1, 'a far birth is refused when every live body is near and showing');
  assert.deepEqual(B.stats().refusedBy, [0, 0, 1]);
  assert.ok(lay(B, 0.5, 0, 5) >= 0, 'a near birth is laid even then');
  // every body near and showing: the loss is visible, and the stats say so (D4c's near clause fails on it)
  assert.equal(B.stats().evictedNearLit, 1, `an eviction above ${SKIRT_NEAR_LIT} of its peak within 60 m is counted`);
  assert.deepEqual(B.stats().nearLitAt, [[0.5, CAP]], 'logged with the near live count that filled the cap');
}

{ // a fresh body still fading in counts as full for importance (it is about to show), and the shift moves its clock
  const B = createSkirtBudget(1);
  lay(B, 0, 0, 100);
  assert.equal(B.shown(0, 0.05, true), 1);
  assert.ok(B.shown(0, 0.05, false) < 0.5);
  B.shift(10);
  assert.equal(B.live(5), 1, 'shifted forward with the fx clock');
  B.reset();
  assert.equal(B.live(5), 0);
}

console.log('skirtBudget.selftest: near births never refused; the cap evicts the faded and the far first; first-come refuses (control)');
