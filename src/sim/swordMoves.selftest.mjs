// swordMoves.selftest.mjs — Sword Tanks' moves (sword-combos-283; owner 2026-12-08: "it should be clicking, aiming, do
// swipe and slash and heavy hit and other move combinations if you know them well enough. switching from 1 2 3 can switch
// move types or varieites with the reloads being stamina"). Copyright (c) 2026 Kevin B. Liu.
//
// Pins, on sim/swordMoves.ts stepSwordMoves with the mode's own rules (matchRuleset.ts SWORD_TANKS_SWORD):
//   - a press starts the stance's opener on its tick and pays its cost; the path leaves rest in the windup and sweeps its
//     authored arc through the active frames at an even rate;
//   - the combo window: a press in the active frames is buffered and plays the chain's next move at the cancel point; a
//     press in the recovery chains at once; a press in the windup is dropped; after the recovery the chain is over;
//   - a finisher chains nothing; a landed strike shortens the next windup; a riposte halves it;
//   - stamina: a move needs its cost (the press is refused, the tick named), regen waits its delay, the engine slows it;
//   - stances: 1/2/3 pick the table; a change waits for the move playing, takes the swap, and resets the chain;
//   - the lean: forward held opens with the stance's thrust, back held with its guard, a side with its side cut;
//   - the branches (owner 2026-12-08: "a larger variety of moves"): every table entry of every stance is reached by its
//     own presses (lean, button, a held beat into the recovery), each stance names at least 10 entries and 8 moves, and an
//     LMB masher (a press every 3 ticks) reaches at most 4 moves a stance;
//   - commitment: from a move's start to its active frames' end (the movement step's slow aim), and through a stagger.
import assert from 'node:assert/strict';
import { SIM_DT } from './movement.ts';
import { SWORD_TANKS_SWORD as RULES } from './matchRuleset.ts';
import {
  createSwordMoveState, currentMove, moveActive, pressSword, stepSwordMoves, SWORD_LEAN, SWORD_PRESS_HEAVY,
  SWORD_PRESS_LIGHT, swordTokens,
} from './swordMoves.ts';

const DT = SIM_DT;
const out = { started: -1, startedStep: 0, refused: null };
const fresh = () => createSwordMoveState(RULES);
const tick = (m, slot = m.stance, regen = 1) => stepSwordMoves(RULES, m, slot, false, regen, DT, out);
const press = (m, p, lean = 0) => { m.press = p; m.pressLean = lean; };
const run = (m, seconds, slot) => { for (let i = 0; i < Math.round(seconds / DT); i++) tick(m, slot); };
const nameOf = (m) => currentMove(RULES, m)?.name ?? null;
const near = (a, b, eps, label) => assert.ok(Math.abs(a - b) <= eps, `${label}: ${a} vs ${b}`);

// ---- a press starts the opener and pays for it; the path ----------------------------------------------------------
{
  const m = fresh();
  press(m, SWORD_PRESS_LIGHT);
  tick(m);
  assert.equal(out.started, 0, 'a light press starts the Sabre\'s opener on its tick');
  assert.equal(nameOf(m), 'swipe');
  assert.equal(m.seq, 'L');
  near(m.stamina, RULES.stamina.max - 14, 1e-9, 'the swipe costs 14');
  assert.ok(m.commit, 'a move in its windup commits the aim');
  const move = currentMove(RULES, m);
  // through the windup to the active frames' start: the blade drawn to the swipe's start (60°)
  let windupTicks = 1;
  while (!moveActive(RULES, m) && windupTicks < 120) { tick(m); windupTicks++; }
  assert.equal(windupTicks, Math.ceil(move.windupS / DT), `the windup (no strike) lasts its ${move.windupS} s`);
  assert.ok(moveActive(RULES, m), 'then the active frames');
  near(m.yaw, 60, 6, 'the windup draws the blade to the swipe\'s start');
  // the snap (owner 2026-12-08: "a lot more fluid and dynamic"): the active frames start slow, peak at 1.5x their
  // mean rate mid-arc and slow into the end; the 120° arc is still covered in the frames
  const mean = 120 / move.activeS * DT, steps = [];
  let last = m.yaw;
  while (moveActive(RULES, m)) { tick(m); steps.push(last - m.yaw); last = m.yaw; }
  assert.ok(steps[0] < 0.35 * mean, `the snap starts slow (${steps[0].toFixed(2)}° a tick vs ${mean.toFixed(2)} mean)`);
  const peak = Math.max(...steps);
  assert.ok(peak > 1.4 * mean && peak < 1.55 * mean, `mid-arc it peaks at 1.5x the mean (${(peak / mean).toFixed(2)}x)`);
  assert.ok(m.yaw < -55, `the arc runs to its end (${m.yaw.toFixed(1)}°)`);
  assert.ok(nameOf(m) === 'swipe', 'past the active frames: the recovery');
  assert.ok(!m.commit, 'the recovery frees the aim');
  // the follow-through: the blade carries on past the arc's end before it settles back to the lay
  let furthest = m.yaw;
  for (let i = 0; i < Math.ceil(move.recoveryS * 0.4 / DT); i++) { tick(m); furthest = Math.min(furthest, m.yaw); }
  assert.ok(furthest < -60 - 120 * 0.1, `the follow-through carries past −60° (${furthest.toFixed(1)}°)`);
  run(m, move.recoveryS);
  assert.equal(nameOf(m), null, 'the recovery ends the move');
  assert.equal(m.yaw, 0, 'the blade back at the lay');
}

// ---- the combo window ---------------------------------------------------------------------------------------------
{
  // a press in the windup is dropped
  const m = fresh();
  press(m, SWORD_PRESS_LIGHT); tick(m);
  run(m, 0.05);
  press(m, SWORD_PRESS_LIGHT); tick(m);
  assert.equal(m.buffered, 0, 'a press in the windup is dropped');
  // a press in the active frames is buffered and plays at the cancel point
  run(m, currentMove(RULES, m).windupS);
  assert.ok(moveActive(RULES, m));
  press(m, SWORD_PRESS_LIGHT); tick(m);
  assert.equal(m.buffered, SWORD_PRESS_LIGHT, 'a press in the active frames is buffered');
  assert.equal(nameOf(m), 'swipe', '... and the swipe plays on through its active frames');
  let ticks = 0;
  while (nameOf(m) === 'swipe' && ticks++ < 120) tick(m);
  assert.equal(nameOf(m), 'slash', 'at the cancel point the chain\'s next move: LL, the return slash');
  assert.equal(m.step, 1, 'its chain step is 1');
  assert.equal(m.seq, 'LL');
  // a press in the recovery chains at once: LL then L is LLL, the thrust (a finisher)
  run(m, currentMove(RULES, m).windupS + currentMove(RULES, m).activeS + 0.02);
  press(m, SWORD_PRESS_LIGHT); tick(m);
  assert.equal(nameOf(m), 'thrust', 'a press in the recovery chains at once: LLL, the thrust');
  assert.equal(m.step, 2);
  // the thrust is a finisher: a press anywhere in it chains nothing
  run(m, currentMove(RULES, m).windupS + 0.02);
  press(m, SWORD_PRESS_LIGHT); tick(m);
  assert.equal(m.buffered, 0, 'a finisher buffers nothing');
  run(m, 1.2);
  assert.equal(nameOf(m), null, 'the finisher ends the chain');
  // after the recovery the chain is over: the next press is the opener again
  press(m, SWORD_PRESS_LIGHT); tick(m);
  assert.equal(m.seq, 'L', 'after the recovery a press opens a new chain');
}

// ---- L H: a heavy press chained is the rising cut; L L H the whirl --------------------------------------------------
{
  const m = fresh();
  press(m, SWORD_PRESS_LIGHT); tick(m);
  run(m, currentMove(RULES, m).windupS + 0.05);
  press(m, SWORD_PRESS_HEAVY); tick(m);
  let guard = 0;
  while (nameOf(m) === 'swipe' && guard++ < 120) tick(m);
  assert.equal(nameOf(m), 'rising', 'L then H is the rising cut');
  // a heavy press alone opens with the chop
  const h = fresh();
  press(h, SWORD_PRESS_HEAVY); tick(h);
  assert.equal(nameOf(h), 'chop', 'H alone is the overhead chop');
}

// ---- landed strikes and ripostes shorten the windup ----------------------------------------------------------------
{
  const m = fresh();
  press(m, SWORD_PRESS_LIGHT); tick(m);
  run(m, currentMove(RULES, m).windupS + 0.05);
  m.landed = true; // the blade law sets it on a strike
  press(m, SWORD_PRESS_LIGHT); tick(m);
  let guard = 0;
  while (nameOf(m) === 'swipe' && guard++ < 120) tick(m);
  near(m.windupS, currentMove(RULES, m).windupS * RULES.landedWindup, 1e-12, 'a chain after a landed strike winds up faster');
  const r = fresh();
  r.riposte = true; // the blade law sets it on a parry
  press(r, SWORD_PRESS_LIGHT); tick(r);
  near(r.windupS, currentMove(RULES, r).windupS * RULES.riposteWindup, 1e-12, 'a riposte winds up in half the time');
}

// ---- stamina --------------------------------------------------------------------------------------------------------
{
  const m = fresh();
  m.stamina = 10; // under the swipe's 14
  press(m, SWORD_PRESS_LIGHT); tick(m);
  assert.equal(out.refused, 'stamina', 'a press without the cost is refused, and named');
  assert.equal(nameOf(m), null, 'no move plays');
  // the regen waits its delay after a spend, then refills at its rate; a red engine slows it
  const s = fresh();
  press(s, SWORD_PRESS_LIGHT); tick(s);
  const spent = s.stamina;
  run(s, RULES.stamina.delayS - 2 * DT);
  near(s.stamina, spent, 1e-9, 'no regen inside the delay');
  run(s, 0.5);
  assert.ok(s.stamina > spent + 5, `then the regen (${s.stamina.toFixed(2)})`);
  const e = fresh(), f = fresh();
  e.stamina = f.stamina = 20;
  for (let i = 0; i < 60; i++) { tick(e, 0, 1); tick(f, 0, RULES.stamina.engineRed); }
  near(e.stamina - 20, 25, 0.5, 'a second of regen is 25 points');
  near(f.stamina - 20, 25 * RULES.stamina.engineRed, 0.5, 'a red engine regenerates at its share');
}

// ---- stances --------------------------------------------------------------------------------------------------------
{
  const m = fresh();
  tick(m, 2); // ask for the Greatsword
  assert.equal(m.stance, 2, 'slot 3 is the Greatsword');
  assert.ok(m.swapS > 0, 'the change takes the swap');
  press(m, SWORD_PRESS_LIGHT); tick(m, 2);
  assert.equal(out.refused, 'swap', 'no move starts during the swap');
  run(m, RULES.swapS, 2);
  press(m, SWORD_PRESS_LIGHT); tick(m, 2);
  assert.equal(nameOf(m), 'cleave', 'then the Greatsword\'s opener, the cleave');
  // a change asked for mid-move waits for the move to end
  tick(m, 1);
  assert.equal(m.stance, 2, 'the stance holds while a move plays');
  run(m, 2, 1);
  assert.equal(m.stance, 1, 'then the Rapier');
  // every stance has an opener for each button and a guard, and every sequence names a move
  for (const stance of RULES.stances) {
    for (const seq of ['L', 'H', 'bH', 'fL']) assert.ok(stance.table[seq] !== undefined, `${stance.name} has ${seq}`);
    assert.ok(stance.moves[stance.table.bH].guard, `${stance.name}'s bH is a guard`);
    for (const move of stance.moves) {
      const total = move.windupS + move.activeS + move.recoveryS;
      assert.ok(Math.abs(move.keys.at(-1).t - total) < 1e-9, `${stance.name} ${move.name}: keys span the move`);
      assert.ok(move.cost > 0 && move.cost <= RULES.stamina.max, `${stance.name} ${move.name}: a cost the bar can pay`);
    }
  }
}

// ---- the lean -------------------------------------------------------------------------------------------------------
{
  const m = fresh();
  press(m, SWORD_PRESS_LIGHT, 1); tick(m);
  assert.equal(nameOf(m), 'lunge', 'forward held with a light press: the lunge thrust');
  const g = fresh();
  press(g, SWORD_PRESS_HEAVY, -1); tick(g);
  assert.equal(nameOf(g), 'guard', 'back held with a heavy press: the guard');
  const b = fresh();
  press(b, SWORD_PRESS_LIGHT, -1); tick(b);
  assert.equal(nameOf(b), 'backhand', 'back held with a light press: the backhand');
  const l = fresh();
  press(l, SWORD_PRESS_LIGHT, SWORD_LEAN.LEFT); tick(l);
  assert.equal(nameOf(l), 'draw', 'a side held with a light press: the draw cut');
  assert.equal(l.seq, 'lL');
  const n = fresh();
  press(n, SWORD_PRESS_HEAVY, 1); tick(n);
  assert.equal(nameOf(n), 'chop', 'a lean the table does not name plays the button\'s opener');
  assert.equal(n.seq, 'H');
  // pressSword reads the lean from the throttle at the press
  const hull = { blade: { moves: fresh() }, input: { throttle: 0.9 } };
  pressSword(hull, RULES, SWORD_PRESS_LIGHT);
  assert.equal(hull.blade.moves.pressLean, 1, 'throttle forward is a forward lean');
  hull.input.steer = -0.8;
  hull.input.throttle = 0.9;
  pressSword(hull, RULES, SWORD_PRESS_LIGHT);
  assert.equal(hull.blade.moves.pressLean, 1, 'the throttle reads before the steer');
  hull.input.throttle = 0;
  pressSword(hull, RULES, SWORD_PRESS_LIGHT);
  assert.equal(hull.blade.moves.pressLean, SWORD_LEAN.RIGHT, 'steer right is a right lean');
  hull.input.steer = 0;
  hull.input.throttle = -0.7;
  pressSword(hull, RULES, SWORD_PRESS_HEAVY);
  assert.equal(hull.blade.moves.pressLean, -1, 'throttle back is a back lean');
  assert.equal(hull.blade.moves.press, SWORD_PRESS_HEAVY, 'the last press in a tick is the one played');
}

// ---- stagger and the hit-stop ---------------------------------------------------------------------------------------
{
  const m = fresh();
  m.staggerS = RULES.staggerS;
  tick(m);
  assert.ok(m.commit, 'a stagger holds the aim');
  press(m, SWORD_PRESS_LIGHT); tick(m);
  assert.equal(out.refused, 'stagger', 'no move starts while staggered');
  const s = fresh();
  press(s, SWORD_PRESS_LIGHT); tick(s);
  const t = s.moveT;
  stepSwordMoves(RULES, s, 0, true, 1, DT, out);
  assert.equal(s.moveT, t, 'a hit-stop holds the move\'s clock');
}

console.log('swordMoves selftest: ok');

// ---- the branches: every entry reached by its presses; the masher's few ---------------------------------------------
{
  const LEAN = { f: SWORD_LEAN.FORWARD, b: SWORD_LEAN.BACK, l: SWORD_LEAN.LEFT, r: SWORD_LEAN.RIGHT };
  /** Play a table key's presses: the opener from rest; each chained press buffered in the active frames, or for a held
   *  beat (`~`) pressed in the recovery past the late share. Returns the moves it started, by name and key. */
  const playKey = (stanceIndex, key) => {
    const m = fresh();
    m.stance = stanceIndex;
    const started = [];
    swordTokens(key).forEach((token, i) => {
      const lean = LEAN[token.length > 1 && token[0] !== '~' ? token[0] : ''] ?? 0;
      const button = token.endsWith('H') ? SWORD_PRESS_HEAVY : SWORD_PRESS_LIGHT;
      if (i > 0) {
        const move = currentMove(RULES, m);
        assert.ok(move, `${key}: a move plays before press ${i + 1}`);
        const cancel = m.windupS + move.activeS;
        const at = token.includes('~') ? cancel + move.recoveryS * (RULES.latePressShare + 0.25) : m.windupS + move.activeS * 0.5;
        let guard = 0;
        while (m.moveT < at && guard++ < 600) tick(m);
      }
      press(m, button, lean);
      tick(m);
      // a buffered press plays at the cancel point
      let guard = 0;
      while (m.buffered && guard++ < 120) tick(m);
      started.push(m.seq);
    });
    return { m, started };
  };
  RULES.stances.forEach((stance, s) => {
    const keys = Object.keys(stance.table);
    assert.ok(keys.length >= 10, `${stance.name}: at least 10 entries (${keys.length})`);
    assert.ok(stance.moves.length >= 8, `${stance.name}: at least 8 moves (${stance.moves.length})`);
    for (const key of keys) {
      const { m } = playKey(s, key);
      assert.equal(m.seq, key, `${stance.name} ${key}: its presses reach it (at ${m.seq})`);
      assert.equal(m.move, stance.table[key], `${stance.name} ${key}: the move it names plays`);
    }
    // the masher: a light press every 3 ticks for 12 s, no lean, stamina never short
    const m = fresh();
    m.stance = s;
    const seen = new Set();
    for (let t = 0; t < Math.round(12 / DT); t++) {
      m.stamina = RULES.stamina.max;
      if (t % 3 === 0) press(m, SWORD_PRESS_LIGHT);
      tick(m);
      if (m.move >= 0) seen.add(m.move);
    }
    assert.ok(seen.size <= 4, `${stance.name}: an LMB masher reaches at most 4 moves (${seen.size})`);
    assert.ok(seen.size >= 2, `${stance.name}: and chains (${seen.size})`);
  });
  // control: a held beat taken early (in the active frames) plays the plain chain, not the branch
  const m = fresh();
  press(m, SWORD_PRESS_LIGHT); tick(m);
  while (!moveActive(RULES, m)) tick(m);
  press(m, SWORD_PRESS_LIGHT); tick(m);
  while (m.buffered) tick(m);
  assert.equal(nameOf(m), 'slash', 'an early second press is the slash, not the overhead');
  const late = fresh();
  press(late, SWORD_PRESS_LIGHT); tick(late);
  const swipe = currentMove(RULES, late);
  while (late.moveT < late.windupS + swipe.activeS + swipe.recoveryS * 0.1) tick(late);
  press(late, SWORD_PRESS_LIGHT); tick(late);
  assert.equal(nameOf(late), 'slash', 'a press early in the recovery is the slash');
  const beat = fresh();
  press(beat, SWORD_PRESS_LIGHT); tick(beat);
  while (beat.moveT < beat.windupS + swipe.activeS + swipe.recoveryS * 0.6) tick(beat);
  press(beat, SWORD_PRESS_LIGHT); tick(beat);
  assert.equal(nameOf(beat), 'overhead', 'a held beat into the recovery is the overhead');
  assert.equal(beat.step, 1, 'and it is the chain\'s second step');
}
