import assert from 'node:assert/strict';
import { Vector3 } from 'three';
import { SIM_DT, createTankState, updateTank } from '../../sim/movement.ts';
import { ENTITY_FLAGS, quantizeAngle, quantizePosition, quantizeVelocity, zeroEntityRow } from '../wire/index.ts';
import { captureMovementCheckpoint } from './movementCheckpoint.ts';
import { DEFAULT_CORRECTION_POLICY, LocalPredictor } from './prediction.ts';
import { SWORD_TANKS_SWORD } from '../../sim/matchRuleset.ts';

const SPEC = {
  enginePowerHp: 1500, weightTons: 60, topSpeedKmh: 65, reverseSpeedKmh: 30, hullTraverseDegS: 42,
  turretTraverseDegS: 40, gunPitchDegS: 25, gunElevationDeg: 20, gunDepressionDeg: 10, pivotStyle: 'neutral',
  terrainResistance: { hard: 0.8, medium: 1, soft: 1.8 },
  dims: { hullLengthM: 7.8, overallLengthM: 9.8, widthM: 3.7, heightM: 2.4 },
  gun: { caliberMm: 120, baseAccuracy: 0.3, aimTimeS: 2, bloom: { move: 0.1, hullRot: 0.1, turret: 0.08, afterShot: 3 } },
  armor: { boundingRadiusM: 4.8, turretPivot: [0, 1.5, 0], gunPivot: [0, 0.3, 0.2], gunBarrel: { lengthM: 5.3 } },
};
const height = (x, z) => 0.25 * Math.sin(z / 2) + 0.15 * Math.sin(x / 2);
const FIELD = { getHeightAt: height, getHeightAtFast: height, getGroundType: () => 'hard' };
const DT = 1 / 60;

/** The authority side: the same shared movement, stepped with the same quantized controls. */
function createReference(x = 0, z = 0, yaw = 0) {
  const state = createTankState(SPEC, new Vector3(x, height(x, z), z), yaw);
  return { spec: SPEC, state, combat: null, input: { throttle: 0, steer: 0, brake: false, aimLocked: true, aimPoint: new Vector3(0, 0, 500) } };
}

function control(tick, { throttle = 0, steer = 0, brake = false, aimYaw = 0, fire = false, aimLocked = true } = {}) {
  return { tick, throttle, steer, brake, fire, aimLocked, aimYaw, aimPitch: 0, aimDistance: 500, shellSlot: 0, fireSeq: 0, actionSeq: 0, actionBits: 0 };
}

function applyControl(entity, c) {
  entity.input.throttle = c.throttle;
  entity.input.steer = c.steer;
  entity.input.brake = c.brake;
  entity.input.aimLocked = c.aimLocked;
  const origin = entity.state.pos;
  entity.input.aimPoint.set(origin.x + Math.sin(c.aimYaw) * c.aimDistance, origin.y, origin.z + Math.cos(c.aimYaw) * c.aimDistance);
}

function rowOf(entity, flags = 0) {
  const s = entity.state;
  return {
    ...zeroEntityRow(1),
    x: quantizePosition(s.pos.x), y: quantizePosition(s.pos.y), z: quantizePosition(s.pos.z),
    speed: quantizeVelocity(s.speed), verticalSpeed: quantizeVelocity(s.verticalSpeed),
    yaw: quantizeAngle(s.yaw), pitch: quantizeAngle(s.visualPitch), roll: quantizeAngle(s.visualRoll),
    turretYaw: quantizeAngle(s.turretYaw), gunPitch: quantizeAngle(s.gunPitch),
    hp: flags & ENTITY_FLAGS.DESTROYED ? 0 : 2000, maxHp: 2000,
    flags: flags | (s.grounded ? 0 : ENTITY_FLAGS.AIRBORNE),
  };
}

function viewerOf(entity) {
  const checkpoint = captureMovementCheckpoint(entity.state);
  return {
    entityId: 1, modules: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], crewBits: 3, equipment: [1000, 1000, 1000, 1000, 1000],
    modeSpeedMultiplier: 1000, modeGravityScale: 1000,
    movementVersion: checkpoint.version, movementFlags: checkpoint.flags, movementValues: checkpoint.values.map(Math.fround),
  };
}

/**
 * Drive both sides from one control script. The authority row for tick S reaches
 * the client `lagTicks` later (it has predicted up to S + lagTicks by then).
 */
function simulate({ ticks, script, lagTicks = 6, serverScript = script, predictor = new LocalPredictor(SPEC, { heightField: FIELD }), seedFirst = true, onTick = () => {}, beforeServerStep = null, viewerFor = viewerOf }) {
  const server = createReference();
  const history = new Map();
  const errors = [];
  const presented = [];
  const controls = new Map();
  let displayTick = -1;
  let rowSeeded = false;
  for (let tick = 0; tick < ticks; tick++) {
    const c = control(tick, script(tick));
    controls.set(tick, c);
    const serverControl = control(tick, serverScript(tick));
    applyControl(server, serverControl);
    if (beforeServerStep) beforeServerStep(server, tick);
    updateTank(server, FIELD, SIM_DT, null);
    if (tick % 2 === 0) history.set(tick, { row: rowOf(server), viewer: viewerFor(server) });
    // The authority for tick (tick - lagTicks) arrives now.
    const authorityTick = tick - lagTicks;
    if (seedFirst && !rowSeeded && authorityTick >= 0) {
      const first = history.get(authorityTick - (authorityTick % 2));
      predictor.reconcile({ tick: authorityTick - (authorityTick % 2), ...first }, (t) => controls.get(t) ?? null, tick - 1);
      rowSeeded = true;
    }
    predictor.recordTick(c);
    if (rowSeeded && authorityTick >= 0 && authorityTick % 2 === 0) {
      const authority = history.get(authorityTick);
      predictor.reconcile({ tick: authorityTick, ...authority }, (t) => controls.get(t) ?? null, tick);
      errors.push(predictor.getStats().lastPositionErrorM);
    }
    // Present once per tick (a 60 Hz display): the display tick trails by half a tick.
    displayTick = tick - 0.5;
    predictor.present(DT, displayTick);
    presented.push({ x: predictor.presented.pos.x, y: predictor.presented.pos.y, z: predictor.presented.pos.z, yaw: predictor.presented.yaw, turretYaw: predictor.presented.turretYaw });
    onTick(tick, predictor, server);
  }
  return { predictor, server, errors, presented, controls, history };
}

function maxStep(presented, from = 1) {
  let largest = 0;
  for (let n = from; n < presented.length; n++) {
    const a = presented[n - 1], b = presented[n];
    largest = Math.max(largest, Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z));
  }
  return largest;
}

// ------------------------------------------------------------ deterministic replay: a matching script predicts exactly
{
  const script = (tick) => ({ throttle: tick > 30 ? 1 : 0, steer: tick > 120 && tick < 300 ? 0.6 : 0, aimYaw: tick > 200 ? 0.8 : 0 });
  const { predictor, errors, presented, server, history } = simulate({ ticks: 420, script, lagTicks: 7 });
  const stats = predictor.getStats();
  assert.ok(stats.reconciliations > 190, `reconciles on every authority row: ${stats.reconciliations}`);
  assert.equal(stats.hardSnaps, 0);
  assert.equal(stats.checkpointsApplied, stats.reconciliations + 1, 'every row carried a checkpoint');
  assert.ok(Math.max(...errors) < 0.01, `identical controls replay to within a centimetre: ${Math.max(...errors)}`);
  assert.ok(stats.maxCorrectionStepM < 0.01, 'nothing to correct, nothing released');
  const speed = Math.abs(server.state.speed);
  assert.ok(speed > 10, `the reference drives (${speed} m/s)`);
  assert.ok(maxStep(presented, 40) < speed * DT * 1.15 + 0.02, `presentation steps are v·dt: ${maxStep(presented, 40)}`);
  // The presented tank runs ahead of the delayed authority row by the lag (zero input latency).
  const last = presented.at(-1);
  const lastAuthority = history.get(predictor.authorityTick).row;
  assert.ok(Math.hypot(last.x - lastAuthority.x / 1000, last.z - lastAuthority.z / 1000) > 0.5, 'the local tank is ahead of the delayed authority');
  assert.ok(Math.abs(last.x - server.state.pos.x) < 0.5 && Math.abs(last.z - server.state.pos.z) < 0.5, 'and level with the same-tick reference');
  assert.ok(Math.abs(predictor.presented.turretYaw - server.state.turretYaw) < 0.3, 'turret aim tracks the script');
  assert.equal(predictor.simulationState.pos.x, predictor.simulationState.pos.x, 'the simulation state is exposed');
}

// ------------------------------------------------------------ a divergence corrects within the envelopes
{
  // The server brakes hard at tick 240 for 30 ticks (a contact the client never saw); the client keeps its script.
  const script = (tick) => ({ throttle: tick > 30 ? 1 : 0 });
  const serverScript = (tick) => (tick >= 240 && tick < 270 ? { throttle: 0, brake: true } : script(tick));
  const trace = [];
  const { predictor, presented } = simulate({
    ticks: 420, script, serverScript, lagTicks: 6,
    onTick: (tick, p) => trace.push({ tick, correction: p.getStats().correctionM, step: p.getStats().maxCorrectionStepM }),
  });
  const stats = predictor.getStats();
  assert.equal(stats.hardSnaps, 0, 'a braking divergence is far below the 7 m snap');
  // (physics lane, 2026-10-03: a hard stop no longer tips the whole hull up off its tracks — the dive is the suspension's —
  // so the six-tick lag's divergence is the travel's alone, 4.6 cm where the lifted root made it 8)
  assert.ok(stats.maxPositionErrorM > 0.03, `the divergence was seen: ${stats.maxPositionErrorM}`);
  assert.ok(stats.maxCorrectionStepM <= DEFAULT_CORRECTION_POLICY.maxHorizontalStepM + DEFAULT_CORRECTION_POLICY.maxVerticalStepM + 1e-9,
    `release per frame is bounded: ${stats.maxCorrectionStepM}`);
  assert.ok(stats.maxCorrectionStepM <= 0.25, 'correction release ≤ 0.25 m');
  const peak = trace.reduce((best, entry) => (entry.correction > best.correction ? entry : best), trace[0]);
  assert.ok(peak.correction > 0.05);
  const later = trace.find((entry) => entry.tick === peak.tick + 7);
  assert.ok(later.correction < peak.correction, 'the correction decays on the display clock');
  // The presented pose never steps more than motion + the release cap.
  assert.ok(maxStep(presented, 40) <= 18 * DT + 0.25, `presented step ${maxStep(presented, 40)}`);
  // Decay rate: hull tau 110 ms → about e^-1 after 110 ms when nothing else is staged.
  const p = new LocalPredictor(SPEC, { heightField: FIELD });
  const settle = (entity) => { for (let n = 0; n < 180; n++) { applyControl(entity, control(n)); updateTank(entity, FIELD, SIM_DT, null); } return entity; };
  const idle = settle(createReference(10, 10));
  p.reconcile({ tick: 0, row: rowOf(idle), viewer: viewerOf(idle) }, () => null, 0);
  const displaced = settle(createReference(11, 10)); // authority 1 m off the client's prediction
  p.recordTick(control(1));
  p.recordTick(control(2));
  p.reconcile({ tick: 2, row: rowOf(displaced), viewer: viewerOf(displaced) }, () => control(0), 2);
  const staged = p.getStats().correctionM;
  assert.ok(Math.abs(staged - 1) < 0.02, `a 1 m authority shift stages a 1 m correction: ${staged}`);
  let released = 0;
  for (let n = 0; n < 7; n++) { p.present(DT, 2); released = Math.max(released, p.getStats().maxCorrectionStepM); }
  const afterMs = p.getStats().correctionM;
  assert.ok(afterMs > Math.exp(-7 * DT / 0.11) * 0.8 && afterMs < Math.exp(-7 * DT / 0.11) * 1.2 + 0.05, `110 ms hull envelope: ${afterMs}`);
  assert.ok(released <= 0.2 + 1e-9, 'never more than 0.2 m horizontal per frame');
  for (let n = 0; n < 120; n++) p.present(DT, 2);
  assert.ok(p.getStats().correctionM < 0.01, 'the correction converges');
  assert.ok(Math.abs(p.presented.pos.x - displaced.state.pos.x) < 0.02, 'the presented tank ends on the authority');
}

// ------------------------------------------------------------ aim envelope (75 ms) is faster than the hull
{
  const p = new LocalPredictor(SPEC, { heightField: FIELD });
  const base = createReference(0, 0);
  p.reconcile({ tick: 0, row: rowOf(base), viewer: viewerOf(base) }, () => null, 0);
  p.recordTick(control(1));
  const turned = createReference(0, 0);
  turned.state.turretYaw = 0.5;
  turned.state.pos.x = 0.5;
  p.reconcile({ tick: 1, row: rowOf(turned), viewer: viewerOf(turned) }, () => control(0), 1);
  const before = { turret: Math.abs(p.presented.turretYaw - 0.5), hull: Math.abs(p.presented.pos.x - 0.5) };
  for (let n = 0; n < 5; n++) p.present(DT, 1);
  const after = { turret: Math.abs(p.presented.turretYaw - 0.5), hull: Math.abs(p.presented.pos.x - 0.5) };
  assert.ok(after.turret / before.turret < after.hull / before.hull, 'aim settles faster than the hull');
}

// ------------------------------------------------------------ hard snap, death, respawn
{
  const p = new LocalPredictor(SPEC, { heightField: FIELD });
  const here = createReference(0, 0);
  p.reconcile({ tick: 0, row: rowOf(here), viewer: viewerOf(here) }, () => null, 0);
  assert.equal(p.isInitialized, true);
  p.recordTick(control(1));
  const far = createReference(50, 0);
  p.reconcile({ tick: 1, row: rowOf(far), viewer: viewerOf(far) }, () => control(0), 1);
  assert.equal(p.getStats().hardSnaps, 1, 'a 50 m error snaps');
  p.present(DT, 1);
  assert.ok(Math.abs(p.presented.pos.x - 50) < 1e-6, 'the snap shows the authority pose at once');
  assert.equal(p.getStats().correctionM, 0);
  // Death: the simulation stops taking input; the wreck settles on the authority through the bounded path.
  const wreck = createReference(50.6, 0);
  p.recordTick(control(2, { throttle: 1 }));
  p.reconcile({ tick: 2, row: rowOf(wreck, ENTITY_FLAGS.DESTROYED), viewer: viewerOf(wreck) }, () => control(0), 2);
  assert.equal(p.isDestroyed, true);
  assert.equal(p.getStats().terminalSyncs, 1);
  const frozen = p.simulationState.pos.x;
  for (let n = 3; n < 20; n++) p.recordTick(control(n, { throttle: 1 }));
  assert.equal(p.simulationState.pos.x, frozen, 'a destroyed tank ignores controls');
  for (let n = 0; n < 90; n++) p.present(DT, 2);
  assert.ok(Math.abs(p.presented.pos.x - 50.6) < 0.02, 'the wreck settles onto the terminal pose');
  // Respawn: a live row far away re-seeds without a snap or a correction.
  const spawn = createReference(-120, 40, 1.2);
  p.reconcile({ tick: 40, row: rowOf(spawn), viewer: viewerOf(spawn) }, () => control(0), 40);
  assert.equal(p.isDestroyed, false);
  assert.equal(p.getStats().respawns, 1);
  assert.equal(p.getStats().hardSnaps, 1, 'a respawn is not a snap');
  p.present(DT, 40);
  assert.ok(Math.abs(p.presented.pos.x + 120) < 1e-6 && Math.abs(p.presented.yaw - 1.2) < 1e-3, 'the spawn pose (yaw at turn-unit resolution)');
}

// ------------------------------------------------------------ resting hull hold: quantization chatter never reaches the screen
{
  const p = new LocalPredictor(SPEC, { heightField: FIELD });
  const parked = createReference(4, 4);
  for (let n = 0; n < 240; n++) { applyControl(parked, control(n)); updateTank(parked, FIELD, SIM_DT, null); }
  p.reconcile({ tick: 0, row: rowOf(parked), viewer: viewerOf(parked) }, () => null, 0);
  const poses = [];
  let tick = 0;
  for (let n = 1; n <= 120; n++) {
    tick = n;
    p.recordTick(control(tick));
    if (n % 2 === 0) {
      const row = rowOf(parked);
      // ±1 mm of height and ±1 turn unit of yaw jitter, as a quantized authority at rest produces.
      row.y += n % 4 === 0 ? 1 : -1;
      row.yaw = (row.yaw + (n % 4 === 0 ? 1 : 65535)) & 0xffff;
      p.reconcile({ tick: n, row, viewer: viewerOf(parked) }, (t) => control(t), tick);
    }
    p.present(DT, tick - 0.5);
    poses.push([p.presented.pos.x, p.presented.pos.y, p.presented.pos.z, p.presented.yaw]);
  }
  assert.ok(p.getStats().restingHolds > 0, 'the hull is held at rest');
  const first = poses[10];
  for (const pose of poses.slice(10)) {
    assert.ok(Math.abs(pose[1] - first[1]) < 1e-9 && Math.abs(pose[3] - first[3]) < 1e-9, 'no chatter while parked');
  }
  assert.equal(p.holdsRestingHull, true);
  p.recordTick(control(121, { throttle: 1 }));
  assert.equal(p.holdsRestingHull, false, 'drive intent releases the hold at once');
}

// ------------------------------------------------------------ disclosed hulls met where the authority had them (pose-continuity-280)
// Remote hulls are presented one interpolation delay old and stood still through a replay. The world meets each at the
// pose its authority rows give for the stepped tick instead: the rows of the frame a reconciliation rewinds to, carried
// along each hull's own track and yaw rate. The control is the presented hull (the world given no rows meets every hull
// as presented, as it did before 280). The cases:
//  - a hull presented in the lane the authority drives, whose rows put it clear (client soak, 2026-10-01: 2.2 m of
//    misprediction beside an ally bot backing out of a human's way; an anchor seated it until 280), parallel and angled;
//  - a hull ramming the parked viewer at 15 m/s across a 12-tick replay (client soak, 280: 1.2 m);
//  - the same hull turning into the viewer at the fleet's hull traverse (42 deg/s): straight-line motion's weak spot.
{
  const { createPredictionWorld } = await import('../presentation/predictionWorld.ts');
  const REMOTE = 9;
  const remoteRow = (pose, tick) => ({
    ...zeroEntityRow(REMOTE), tick, x: quantizePosition(pose.x), y: quantizePosition(height(pose.x, pose.z)), z: quantizePosition(pose.z),
    speed: quantizeVelocity(pose.speed), yaw: quantizeAngle(pose.yaw), hp: 2000, maxHp: 2000,
  });
  /**
   * The authority drives the viewer's hull by `script` against the remote at `path(tick)`; the client's rows arrive
   * `lagTicks` late at 20 Hz (the remote's row beside its own when `withRows`), its remote presented at `shown(tick)`.
   */
  const hullRun = ({ path, shown = (tick) => path(Math.max(0, tick - 6)), script, withRows, ticks = 150, lagTicks = 12 }) => {
    const server = createReference();
    const truth = { pos: new Vector3(), yaw: 0 };
    const authorityWorld = createPredictionWorld({
      worldCollision: { heightField: FIELD, getObstacles: () => [] }, ownSpec: SPEC, ownState: () => server.state,
      others: () => [{ entityId: REMOTE, spec: SPEC, state: truth, collidable: true }],
    });
    const presented = { pos: new Vector3(), yaw: 0 };
    let predictor = null;
    const clientWorld = createPredictionWorld({
      worldCollision: { heightField: FIELD, getObstacles: () => [] }, ownSpec: SPEC, ownState: () => predictor?.simulationState ?? null,
      others: () => [{ entityId: REMOTE, spec: SPEC, state: presented, collidable: true }],
    });
    predictor = new LocalPredictor(SPEC, clientWorld);
    const history = new Map();
    const controls = new Map();
    let seeded = false;
    for (let tick = 0; tick < ticks; tick++) {
      const pose = path(tick);
      truth.pos.set(pose.x, height(pose.x, pose.z), pose.z);
      truth.yaw = pose.yaw;
      const c = control(tick, script(tick));
      controls.set(tick, c);
      applyControl(server, c);
      updateTank(server, FIELD, SIM_DT, authorityWorld.collide);
      if (tick % 3 === 0) history.set(tick, { row: rowOf(server), viewer: viewerOf(server), others: withRows ? [remoteRow(pose, tick)] : null });
      const view = shown(tick);
      presented.pos.set(view.x, height(view.x, view.z), view.z);
      presented.yaw = view.yaw;
      const authorityTick = tick - lagTicks;
      const authority = authorityTick >= 0 && authorityTick % 3 === 0 ? history.get(authorityTick) : null;
      if (authority && !seeded) {
        predictor.reconcile({ tick: authorityTick, ...authority }, (t) => controls.get(t) ?? null, tick - 1);
        seeded = true;
      }
      predictor.recordTick(c);
      if (authority) predictor.reconcile({ tick: authorityTick, ...authority }, (t) => controls.get(t) ?? null, tick);
    }
    return { stats: predictor.getStats(), lateralM: Math.abs(predictor.simulationState.pos.x - server.state.pos.x), pushedM: Math.hypot(server.state.pos.x, server.state.pos.z) };
  };
  const fmt = (run) => `${run.stats.maxPositionErrorM.toFixed(3)} m`;

  // the lane: the authority drives up x = 0 alone; the hull is presented 0.3 m into the lane, its rows 2 m clear of it
  const drive = (tick) => ({ throttle: tick > 10 ? 1 : 0 });
  // (the parallel hull shoves every replay sideways; the angled one's corner grinds the replay's speed away once it is reached)
  for (const [name, clear, inLane, contacts, floor] of [
    ['parallel', { x: 5.7, z: 0, yaw: 0, speed: 0 }, { x: 3.4, z: 0, yaw: 0, speed: 0 }, 50, 0.05],
    ['angled', { x: 6.0, z: 8, yaw: 0.12, speed: 0 }, { x: 3.3, z: 8, yaw: 0.12, speed: 0 }, 20, 1.2],
  ]) {
    const shownRun = hullRun({ path: () => clear, shown: () => inLane, script: drive, withRows: false, ticks: 240, lagTicks: 6 });
    const metRun = hullRun({ path: () => clear, shown: () => inLane, script: drive, withRows: true, ticks: 240, lagTicks: 6 });
    assert.ok(shownRun.stats.contactReconciliations > contacts && shownRun.stats.maxPositionErrorM > floor,
      `control (${name}): the presented hull stands in the lane (${shownRun.stats.contactReconciliations} contact reconciliations, ${fmt(shownRun)})`);
    assert.equal(metRun.stats.contactReconciliations, 0, `${name}: the hull met where its rows put it never touches the lane`);
    assert.ok(metRun.stats.maxPositionErrorM < 0.01 && metRun.lateralM < 0.01, `${name}: met at its rows, ${fmt(metRun)}, ${metRun.lateralM.toFixed(4)} m off the lane`);
  }

  // the rams: a hull at 15 m/s crossing the parked hull's nose (level with it at tick 90), straight or turning into it at
  // the fleet's hull traverse (42 deg/s), at every offset from a bulldozing 4.4 m ahead of the hull's centre to a graze at
  // 5.2 m. Presented, the ramming hull stands still through the replay and the replay stops short of the shove; met where
  // its rows put it, the replay is shoved as the authority's hull is. At the one offset of each path where the shove turns
  // from a bulldoze into a glance, a few millimetres of the rows' quantization can send the replay down the other branch:
  // the receipt bounds those (one of 17) and judges the rest.
  const park = () => ({});
  const SPEED = 15;
  const RATE = 42 * Math.PI / 180;
  const straightAt = (z) => (tick) => ({ x: (tick - 90) * SPEED / 60, z, yaw: Math.PI / 2, speed: SPEED });
  const arcAt = (z) => (tick) => {
    const yaw = Math.PI / 2 + RATE * (tick - 90) / 60;
    return { x: -SPEED / RATE * Math.cos(yaw), z: z + SPEED / RATE * (Math.sin(yaw) - 1), yaw, speed: SPEED };
  };
  const report = [];
  for (const [name, pathAt] of [['straight', straightAt], ['turning', arcAt]]) {
    const runs = [];
    for (let step = 0; step <= 16; step++) {
      const path = pathAt(4.4 + step * 0.05);
      const shown = (tick) => path(Math.max(0, tick - 9));
      const presentedRun = hullRun({ path, shown, script: park, withRows: false });
      const metRun = hullRun({ path, shown, script: park, withRows: true });
      runs.push({ shown: presentedRun.stats.maxPositionErrorM, met: metRun.stats.maxPositionErrorM, pushed: presentedRun.pushedM });
    }
    const mean = (key) => runs.reduce((sum, run) => sum + run[key], 0) / runs.length;
    const worse = runs.filter((run) => run.met > run.shown).length;
    const line = `${name}: met better at ${runs.length - worse}/${runs.length} offsets, mean ${mean('met').toFixed(3)} m against the presented hull's ${mean('shown').toFixed(3)} m, worst ${Math.max(...runs.map((run) => run.met)).toFixed(3)} against ${Math.max(...runs.map((run) => run.shown)).toFixed(3)}`;
    report.push(line);
    assert.ok(runs.every((run) => run.pushed > 0.25), `${name}: every ram shoves the authority's hull`);
    assert.ok(mean('shown') >= 1, `control (${name}): the presented hull leaves the replay short of the shove, ${line}`);
    assert.ok(worse <= 1 && mean('met') < 0.3, `${name}: ${line}`);
  }
  console.log(`  disclosed hulls: ${report.join('; ')}`);
}

// ------------------------------------------------------------ a hull resting on another hull's roof (checkpoint v3)
// The authority's contact pass seats a hull that settled on a wreck's roof every tick (`_body.restSupportY`); the
// client's replay has no contact pass. Carried by the checkpoint the roof holds the replay up; without it (the version-2
// layout) every replay sank toward the terrain under the roof and every snapshot pulled the hull back up.
{
  const ROOF_M = 1.6;
  const onRoof = (server) => { server.state._body.restSupportY = height(server.state.pos.x, server.state.pos.z) + ROOF_M; };
  const withoutRoof = (server) => {
    const viewer = viewerOf(server);
    const roofless = captureMovementCheckpoint({ ...server.state, _body: { ...server.state._body, restSupportY: NaN } });
    return { ...viewer, movementFlags: roofless.flags, movementValues: roofless.values.map(Math.fround) };
  };
  const rest = (viewerFor) => {
    const { predictor, server } = simulate({ ticks: 360, script: () => ({}), lagTicks: 6, beforeServerStep: onRoof, viewerFor });
    return { stats: predictor.getStats(), server, predicted: predictor.simulationState };
  };
  const carried = rest(viewerOf);
  const dropped = rest(withoutRoof);
  assert.ok(carried.server.state.pos.y > height(0, 0) + ROOF_M - 0.2, `fixture: the authority hull rests on the roof (y ${carried.server.state.pos.y.toFixed(2)})`);
  assert.ok(dropped.stats.maxPositionErrorM > 0.02 && dropped.stats.reconciliations > 100,
    `control: without the roof every replay sinks (${dropped.stats.maxPositionErrorM.toFixed(3)} m)`);
  assert.ok(carried.stats.maxPositionErrorM < 0.005, `with the roof the replay stays on it (${carried.stats.maxPositionErrorM.toFixed(4)} m)`);
  assert.ok(Math.abs(carried.predicted.pos.y - carried.server.state.pos.y) < 0.01, 'the predicted hull sits where the authority\'s does');
  assert.equal(carried.stats.hardSnaps, 0);
}

// ------------------------------------------------------------ missing checkpoint, contact smoothing hook, reset
{
  let contacts = 0;
  const collide = (position, radius, outPush) => {
    outPush.set(0, 0, 0);
    if (position.z + radius <= 20) return false;
    outPush.z = 20 - radius - position.z;
    contacts++;
    return true;
  };
  const p = new LocalPredictor(SPEC, { heightField: FIELD, collide });
  const start = createReference(0, 0);
  p.reconcile({ tick: 0, row: rowOf(start), viewer: null }, () => null, 0);
  assert.equal(p.getStats().checkpointsMissing, 1, 'a row without the viewer section still seeds');
  for (let n = 1; n <= 300; n++) p.recordTick(control(n, { throttle: 1 }));
  assert.ok(contacts > 0, 'the collision adapter is consulted during prediction');
  assert.ok(p.simulationState.pos.z < 21, 'the wall holds the predicted hull');
  p.reset();
  assert.equal(p.isInitialized, false);
  assert.throws(() => new LocalPredictor(SPEC, { heightField: null }));
}

// ------------------------------------------------------------ a row's body bits with no checkpoint (round 2, Q7)
// applyAuthorityRow restores ground contact and the body mode from the row (wire 10, hullBodyRow.ts); a viewer section
// without a movement checkpoint leaves them as the row set them, so the rewind's state is the row's. The old projection
// (tumbling = overturned || autoRighting) made a plain tumble a supported hull here.
{
  const p = new LocalPredictor(SPEC, { heightField: FIELD });
  const here = createReference(0, 0);
  p.reconcile({ tick: 0, row: rowOf(here), viewer: null }, () => null, 0);
  const noCheckpoint = { ...viewerOf(here), movementVersion: 0, movementFlags: 0, movementValues: [] };
  p.reconcile({ tick: 2, row: rowOf(here, ENTITY_FLAGS.TUMBLING), viewer: noCheckpoint }, () => null, 2);
  const sim = p.simulationState;
  assert.equal(sim._body.tumbling, true, 'a plain tumble (TUMBLING alone) rewinds into the rigid phase');
  assert.equal(sim.overturned, false, 'neither overturned');
  assert.equal(sim._body.autoRighting, false, 'nor righting');
  assert.equal(p.holdsRestingHull, false, 'a tumbling authority hull is never held at rest');
  p.reconcile({ tick: 4, row: rowOf(here, ENTITY_FLAGS.TUMBLING | ENTITY_FLAGS.AUTO_RIGHTING | ENTITY_FLAGS.OVERTURNED), viewer: noCheckpoint }, () => null, 4);
  assert.equal(p.simulationState._body.autoRighting, true, 'the righting sub-state');
  assert.equal(p.simulationState.overturned, true);
  p.reconcile({ tick: 6, row: rowOf(here), viewer: noCheckpoint }, () => null, 6);
  assert.equal(p.simulationState._body.tumbling, false, 'a row without a rigid bit is a supported hull');
  assert.equal(p.simulationState.overturned, false);
}

// ------------------------------------------------------------ Sword Tanks: the own blade is predicted at the mode's lay
// (sword-tanks-281) the turret is the blade: the authority lays it at 180°/s whatever the hull's own traverse (40°/s
// here), and a room's prediction world carries the lay, so the own blade swings where the authority's does. Control:
// a predictor without the lay turns the turret at the hull's own rate and lags the authority's blade.
{
  const script = (tick) => ({ throttle: tick > 20 ? 0.6 : 0, aimLocked: false, aimYaw: Math.floor(tick / 45) % 2 ? 1.4 : -1.4 });
  const armed = (server) => { server.modeSword = SWORD_TANKS_SWORD; };
  const run = (world) => {
    const predictor = new LocalPredictor(SPEC, world);
    let worst = 0;
    // every tick once the first row seeded the predictor: the predicted turret against the authority's at the same tick
    const onTick = (tick, p, server) => {
      if (tick > 10) worst = Math.max(worst, Math.abs(p.simulationState.turretYaw - server.state.turretYaw));
    };
    const { server } = simulate({ ticks: 240, script, lagTicks: 7, predictor, beforeServerStep: armed, onTick });
    return { predictor, server, worst };
  };
  const sword = run({ heightField: FIELD, sword: SWORD_TANKS_SWORD });
  // within the row's angle quantum: each rewind starts from the rounded turret
  assert.ok(sword.worst < 2 * Math.PI / 65536, `the predicted blade is the authority's, within the row's angle quantum (${sword.worst})`);
  const stats = sword.predictor.getStats();
  assert.equal(stats.hardSnaps, 0, 'no snap');
  const plain = run({ heightField: FIELD });
  assert.ok(plain.worst > 0.2, `control: without the lay the predicted turret lags the authority's blade (${plain.worst.toFixed(3)} rad)`);
}

console.log('mp prediction: exact replay with matching controls, divergence corrected inside the 110/160/75 ms envelopes with ≤ 0.2 m releases, hard snap at 7 m, death/respawn, resting hold, disclosed hulls met where the authority had them (a stale lane, a straight and a turning ram), a hull resting on a roof replayed on it, collision adapter pass');
