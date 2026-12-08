#!/usr/bin/env node
/**
 * Multiplayer v2 headless soak: N Node clients speaking the real binary wire to
 * the match service through injected latency, jitter and loss on both directions.
 * The match service (server/match/service.ts) runs in this process: its loop shares the
 * thread with the clients, so the starvation meter judges both. (T-tools-3, arch-20) A
 * child-process mode spawned `server/match/main.ts`, deleted with the parked match container
 * in the multiplayer cutover (509170998d, 2026-09-29): the full soak failed to start from
 * then on, and the mode left with it (tools/url-targets.selftest.mjs checks the class).
 *
 *   npm run test:net:v2:soak                      28 clients, 14v14, 5 minutes, heaviest map, tick-cost child
 *   node tools/mp-soak.mjs --short                4 clients, 20 s, deterministic seed (the core receipt)
 *   node tools/mp-soak.mjs --short --plant-stall --plant-late-input --plant-late-ack   the receipt: plus the negative controls
 *   node tools/mp-soak.mjs --short --duration=10 --plant-slow-server                   the receipt's slow-server control
 *   node tools/mp-soak.mjs --short --plant-stall=1700                                  a longer planted stall (ms of CPU; 400 by default)
 *   node --expose-gc tools/mp-soak.mjs --pose-dump=<file.jsonl>     every flagged pose step with its rows and buffer (diagnostic)
 *   node --expose-gc tools/mp-soak.mjs --plant-gc10                  the 10 s forced gc the memory gate ran before 282 (control)
 *   node tools/mp-soak.mjs --clients=28 --duration=300 --map=monsoon --latency=60 --jitter=20 --loss=3
 *
 * (267) Starvation: the soak measures host time in a thread it shares with the machine. It measures what the machine
 * withheld from that thread (tools/starvation-meter.mjs: wall time CPU and idling do not cover) and judges each gate
 * net of it: a round trip, an acknowledgement or a pose step without the starvation inside its own span; in-process,
 * the server's dropped ticks only past those its gap's starved ms account for, a second's tick rate on the loop's own
 * timeline (ticks run, dropped and owed are counted, not the wall clock read mid-catch-up), tick cost only for ticks
 * the thread was not preempted in. The negative control (--plant-stall) spends 400 ms of CPU inside one server tick;
 * the ticks it drops must be charged to the server.
 *
 * Gates (exit 1 on any failure; exit 75, the STARVED verdict of tools/selftest-verdict.mjs, when none failed and the
 * machine starved one): every client welcomed and spawned; snapshot cadence per
 * client (the rate its WELCOME names — SNAPSHOT_HZ by default, P3b: 20 — +- jitter); input acknowledgement: in-process,
 * in the server's own ticks (the acknowledging snapshot's tick less the input's, p95 <= the snapshot interval + the
 * jitter buffer's 3, over spans whose ticks ran on schedule and controls that left inside the server's input ring;
 * the clients aim their controls with the real client's clock, src/mp/match/clock.ts; 267);
 * pose continuity of the remote entities the shipping interpolator presents
 * (src/mp/match/interpolation.ts RemoteInterpolator, fed and sampled as matchClient.ts does: no step > 0.5 m beyond the
 * motion the wire carries for that entity between its own row ticks, no backwards step > 0.3 m the wire does not carry;
 * snaps counted and judged alike; --plant-stale-rows, the control, presents held rows as fresh poses and must fail it. Until
 * pose-continuity-280 the soak judged a copy of the sampler that read held rows as fresh and stepped its render clock by
 * whole intervals: the 2.7 m it reported was the copy's); an EVENT delivered to every client; no
 * backpressure close; server tick p95 <= 6 ms; RSS drift < 10 % over the run
 * (full runs); half the clients leave mid-match without a tick stall; the
 * creator's socket is killed and the match runs on. The full run also spawns
 * server/match/tickCost.selftest.mjs (28 bots on the heaviest maps).
 *
 * Loss is applied to replaceable frames only (INPUT, SNAPSHOT): the transport is
 * TCP, so a "lost" frame is one the client or server never gets to see, which is
 * what a dropped UDP datagram would have meant for that lane.
 */
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createReadStream, createWriteStream, rmSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { WebSocket } from 'ws';
import {
  CLOSE_REASON, CONTROL_FLAGS, MESSAGE_TYPE, NO_TICK, PROTOCOL_VERSION, SNAPSHOT_HZ, TEAM, TICK_HZ, TICK_MS,
} from '../src/mp/wire/constants.ts';
import { applySnapshotPacket, decodeMessage, encodeMessage, peekMessageType } from '../src/mp/wire/codec.ts';
import { ServerClock, TickClock, TimeUnwrapper } from '../src/mp/match/clock.ts';
import { RemoteInterpolator } from '../src/mp/match/interpolation.ts';
import { dequantizePosition, quantizeAimDistance, quantizeAngle } from '../src/mp/wire/quantize.ts';
import { createLogger } from '../server/match/log.ts';
import { createMatchService } from '../server/match/service.ts';
import { MAX_LEAD_TICKS } from '../server/match/inputBuffer.ts';
import { createStarvationMeter, threadCpuMs } from './starvation-meter.mjs';
import { SELFTEST_STARVED_EXIT } from './selftest-verdict.mjs';

// ------------------------------------------------------------ arguments
function argValue(name, fallback) {
  const prefix = `--${name}=`;
  const raw = process.argv.find((entry) => entry.startsWith(prefix));
  return raw ? raw.slice(prefix.length) : fallback;
}
function numberArg(name, fallback) {
  const value = Number(argValue(name, fallback));
  if (!Number.isFinite(value) || value < 0) throw new TypeError(`${name} must be a non-negative number`);
  return value;
}
const short = process.argv.includes('--short');
const clientCount = Math.floor(numberArg('clients', short ? 4 : 28));
const teamSize = Math.floor(numberArg('team-size', clientCount / 2));
if (clientCount !== teamSize * 2 || clientCount < 2 || clientCount > 56) throw new RangeError('clients must be two equal teams (2..56)');
const durationS = numberArg('duration', short ? 20 : 300);
const latencyMs = numberArg('latency', short ? 40 : 60);
const jitterMs = numberArg('jitter', short ? 10 : 20);
const lossPercent = numberArg('loss', short ? 2 : 3);
const seed = Math.floor(numberArg('seed', short ? 7 : 1));
const mapArg = argValue('map', short ? 'verdant' : 'heaviest');
if (process.argv.some((entry) => entry.startsWith('--server='))) throw new TypeError('--server is gone: the service always runs in this process (arch-20)');
const runTickCost = !short && !process.argv.includes('--no-tick-cost');
const diag = process.argv.includes('--diag');
const plantStall = process.argv.some((entry) => entry === '--plant-stall' || entry.startsWith('--plant-stall='));
// (267) the acknowledgement controls (--plant-late-input, --plant-late-ack) and the slow server (--plant-slow-server)
const plantLateInput = process.argv.includes('--plant-late-input');
const plantLateAck = process.argv.includes('--plant-late-ack');
const plantSlowServer = process.argv.includes('--plant-slow-server');
const plantStaleRows = process.argv.includes('--plant-stale-rows');
// (282, control) the memory gate's forced gc every 10 s from 30 s, as it ran before: stalls the in-process server
const plantGc10 = process.argv.includes('--plant-gc10');
// (pose-continuity-280, diagnostic) every flagged pose step, as JSON lines: written as it is flagged (holding them grew the
// heap by ~1.7 GB, and its collections stalled the in-process server, 282), annotated with the judge's terms after the run
const poseDumpPath = argValue('pose-dump', null);
const poseDumpDetail = poseDumpPath ? createWriteStream(`${poseDumpPath}.detail`) : null;
const secret = 'mp-soak-seat-secret-0123456789abcdef';
const TICK_BUDGET_MS = 6;
// (267) the planted stall: 400 ms of CPU drops the ticks beyond the loop's catch-up window (server/match/loop.ts
// maxCatchUpTicks, the actor keeps its default 6), 16 at least with rounding; and the least ticks the cost gate judges for a verdict
const PLANT_STALL_CPU_MS = numberArg('plant-stall', 400);
const LOOP_CATCH_UP_TICKS = 6;
// a tick's wall time against its interval's CPU: the clocks' own disagreement, not preemption
const TICK_WALL_TOLERANCE_MS = 1;
const PLANT_MIN_DROPPED = Math.floor(PLANT_STALL_CPU_MS / TICK_MS) - LOOP_CATCH_UP_TICKS - 2;
const MIN_JUDGED_TICKS = 300;
// (267) the acknowledgement in the server's own ticks: the server applies the control for tick S - bufferTicks at tick S
// (server/match/inputBuffer.ts, an adaptive buffer of 1..3 ticks) and the next snapshot acknowledges it, so an input on
// time is acknowledged within the snapshot interval plus the buffer's most. Judged only over spans whose ticks ran on
// schedule (a catch-up after a stall runs its ticks back to back, faster than the network delivers their inputs: host
// time again), and only with enough of them; the server slow on its own thread is the tick-cost gate's (its control:
// --plant-slow-server).
const ACK_BUFFER_MAX_TICKS = 3;
const ACK_MIN_JUDGED = 20;
const PLANT_CONTROL_MIN_JUDGED = 5;
// the late-input control: from 10 % to 20 % of the run every client's controls are held until the in-process server's
// tick has passed theirs by this many (a wall-clock delay arrived early whenever the machine made the server drop ticks
// meanwhile); the late-ack control: from 22 % to 32 % every snapshot's acknowledgement is reported this many ticks old
// (rewritten as it arrives: the actor exposes no seat), both well past the bound and both before the planted stall at
// 35 %; the slow server spends this CPU in every tick (past TICK_BUDGET_MS)
const PLANT_LATE_INPUT_TICKS = 8;
const PLANT_LATE_ACK_TICKS = 8;
const PLANT_SLOW_SERVER_CPU_MS = 9;
/** The planted acknowledgement windows (performance.now() ms), set when the run starts, and the late-input hold. */
const plantWindows = { lateInput: null, lateAck: null, staleRows: null, holdUntilTick: null };
/**
 * (267) The in-process server's tick, read as each control leaves, and the ticks its timeline skipped between two ticks it
 * ran (server/match/loop.ts: a stall's dropped ticks are skipped, so a tick span counts them); set once the room starts.
 */
const inProcessServer = { tick: null, skipped: null };
const skippedBetween = (fromTick, toTick) => inProcessServer.skipped?.(fromTick, toTick) ?? 0;
const inWindow = (window, ms) => Boolean(window) && ms >= window.fromMs && ms < window.toMs;
// The snapshot interval is the server's choice and rides the WELCOME (P3b, 2026-09-29): every client reads its own
// (`client.intervalTicks`, this default until it is welcomed) for its sampler, its gap counting and the gates.
const DEFAULT_SNAPSHOT_INTERVAL_TICKS = TICK_HZ / SNAPSHOT_HZ;
// (pose-continuity-280) the planted stale rows: from 40 % to 50 % of the run every client stamps the rows the interest tiers
// held with their frame's tick before presenting them, the defect of the copied sampler this soak judged until 280
const PLANT_STALE_ROWS_FROM = 0.4;
const PLANT_STALE_ROWS_TO = 0.5;

function mulberry32(value) {
  let state = value >>> 0;
  return () => {
    state = (state + 0x6D2B79F5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  };
}
const rng = mulberry32(seed);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
/** Bounded sample reservoir: the soak's own metrics must not become the memory it measures. */
function createReservoir(capacity = 20_000) {
  const values = [];
  let seen = 0;
  return {
    values,
    push(value) {
      seen++;
      if (values.length < capacity) values.push(value);
      else {
        const slot = Math.floor(rng() * seen);
        if (slot < capacity) values[slot] = value;
      }
    },
    get length() { return seen; },
  };
}
const quantile = (values, q) => {
  if (!values.length) return 0;
  const sorted = values.slice().sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.max(0, Math.ceil(q * sorted.length) - 1))];
};
/** The largest of `values` (or `floor` when empty), without a spread: a full run's sample arrays (28 clients x 300 s of
 *  acknowledgements, about 500,000) overflow the call stack as arguments (arch-20, its first full in-process run). */
const maxOf = (values, floor = -Infinity) => {
  let max = floor;
  for (const value of values) if (value > max) max = value;
  return max;
};

async function heaviestMap() {
  const { readFileSync } = await import('node:fs');
  const table = JSON.parse(readFileSync(new URL('../docs/references/perf/round59-map-perf-audit.json', import.meta.url), 'utf8'));
  return Object.entries(table.maps).sort((a, b) => b[1].main.cpuP95Max - a[1].main.cpuP95Max)[0][0];
}

// ------------------------------------------------------------ impaired socket
/** Order-preserving delay + jitter both ways; loss on replaceable frames only. */
function createImpairedSocket(url, { onFrame, onClose, onOpen }) {
  const socket = new WebSocket(url, { origin: 'http://127.0.0.1' });
  socket.binaryType = 'nodebuffer';
  let lastInDelivery = 0;
  let lastOutDelivery = 0;
  const stats = { sent: 0, droppedOut: 0, received: 0, droppedIn: 0 };
  const delay = () => latencyMs + (rng() * 2 - 1) * jitterMs;
  const replaceable = (type) => type === MESSAGE_TYPE.INPUT || type === MESSAGE_TYPE.SNAPSHOT;
  socket.on('open', () => onOpen());
  socket.on('message', (raw, isBinary) => {
    if (!isBinary) return;
    const bytes = new Uint8Array(raw);
    if (replaceable(peekMessageType(bytes)) && rng() * 100 < lossPercent) { stats.droppedIn++; return; }
    const at = Math.max(lastInDelivery, performance.now() + delay());
    lastInDelivery = at;
    setTimeout(() => { if (!closed) { stats.received++; onFrame(bytes); } }, Math.max(0, at - performance.now()));
  });
  let closed = false;
  socket.on('close', (code, reason) => { closed = true; onClose(code, String(reason)); });
  socket.on('error', () => {});
  return {
    stats,
    get readyState() { return socket.readyState; },
    send(bytes) {
      if (replaceable(peekMessageType(bytes)) && rng() * 100 < lossPercent) { stats.droppedOut++; return; }
      const at = Math.max(lastOutDelivery, performance.now() + delay());
      lastOutDelivery = at;
      setTimeout(() => { if (socket.readyState === WebSocket.OPEN) { stats.sent++; socket.send(bytes, { binary: true }); } }, Math.max(0, at - performance.now()));
    },
    close() { socket.close(1000, 'soak'); },
    terminate() { socket.terminate(); },
  };
}

// ------------------------------------------------------------ the wire's own motion per entity (pose-continuity-280)
// A row carries the authority tick it was captured at: the interest tiers hold a far entity's row over several snapshots,
// so an entity's motion on the wire is the displacement between two of its own distinct row ticks over their span, never
// between two frames. Each entity keeps its recent segments in server time (the interpolator's rowTimeMs).
const ROW_SEGMENTS_KEPT = 16;
const rowTimeMs = (frame, serverTimeMs, row) => (row.tick < frame.tick
  ? serverTimeMs - (Math.round(frame.tick * TICK_MS) - Math.round(row.tick * TICK_MS)) : serverTimeMs);
/** The wire's speed of a row (cm/s on the wire) in metres per tick. */
const rowSpeedPerTick = (row) => Math.hypot(row.speed, row.verticalSpeed) / 100 * TICK_MS / 1000;
function observeRowMotion(client, frame, serverTimeMs) {
  for (const row of frame.entities) {
    const at = rowTimeMs(frame, serverTimeMs, row);
    const motion = client.rowMotion.get(row.entityId);
    if (!motion) { client.rowMotion.set(row.entityId, { row, at, segments: [] }); continue; }
    if (row.tick <= motion.row.tick) continue;
    const span = row.tick - motion.row.tick;
    const dx = (row.x - motion.row.x) / 1000, dy = (row.y - motion.row.y) / 1000, dz = (row.z - motion.row.z) / 1000;
    const secant = Math.hypot(dx, dy, dz) / span;
    if (secant > client.frameStepMax) client.frameStepMax = secant;
    if (secant > 0.5) client.frameStepsOver++;
    motion.segments.push({ fromMs: motion.at, toMs: at, span, dx, dz, perTick: Math.max(secant, rowSpeedPerTick(motion.row), rowSpeedPerTick(row)) });
    if (motion.segments.length > ROW_SEGMENTS_KEPT) motion.segments.shift();
    motion.row = row;
    motion.at = at;
  }
  // an entity the viewer no longer receives starts over when it returns (the interpolator snaps it in)
  for (const [entityId] of client.rowMotion) if (!frame.byId.has(entityId)) client.rowMotion.delete(entityId);
}
/**
 * The motion the wire carries for an entity over the render span [fromMs, toMs]: the fastest of its own segments the
 * span touches (a tick of slack either side), else past its newest row its newest segment (the interpolator continues a
 * row from its own time); the presented velocity is the wire's velocities blended. `minAlong` is the wire's least
 * motion per tick along the previous sample's velocity over those segments: below zero the wire itself moves back.
 */
function wireMotion(client, entityId, fromMs, toMs, last) {
  const segments = client.rowMotion.get(entityId)?.segments ?? [];
  const speed = Math.hypot(last.vx, last.vz);
  let perTick = speed * TICK_MS / 1000;
  let minAlong = Infinity;
  let touched = 0;
  for (const segment of segments) {
    if (segment.toMs < fromMs - TICK_MS || segment.fromMs > toMs + TICK_MS) continue;
    touched++;
    perTick = Math.max(perTick, segment.perTick);
    if (speed > 0) minAlong = Math.min(minAlong, (segment.dx * last.vx + segment.dz * last.vz) / speed / segment.span);
  }
  const newest = segments.at(-1);
  if (!touched && newest) {
    perTick = Math.max(perTick, newest.perTick);
    if (speed > 0) minAlong = (newest.dx * last.vx + newest.dz * last.vz) / speed / newest.span;
  }
  return { perTick, minAlong: Number.isFinite(minAlong) ? minAlong : 0 };
}
/** The planted defect (--plant-stale-rows): every held row stamped with its frame's tick, as if a fresh pose. */
function staleRowsFrame(frame) {
  return { ...frame, entities: frame.entities.map((row) => (row.tick < frame.tick ? { ...row, tick: frame.tick } : row)) };
}

// ------------------------------------------------------------ headless client
function createSoakClient(index, url, token, { creator = false } = {}) {
  const client = {
    index, creator, welcome: null, entityId: 0, team: null, closed: null, closeReason: null,
    frames: [], history: new Map(), missingBaselines: 0,
    snapshotGaps: createReservoir(), firstSnapshotTick: null, lastSnapshotTick: null, snapshotsReceived: 0, snapshotHz: SNAPSHOT_HZ, intervalTicks: DEFAULT_SNAPSHOT_INTERVAL_TICKS,
    sentTicks: new Map(), ackLags: createReservoir(), intrinsicAckLags: createReservoir(), acked: -1, minMargin: Infinity, leadAdjustedAt: 0,
    // (267) the judge's records: [sentAt, ackedAt, lag net of the lead over the measured server tick] and [sentAt, at, rtt]
    ackSamples: createReservoir(), rttSpans: createReservoir(),
    rttSamples: [], serverOffsetMs: 0, serverTickAt: null, clockOffsetTicks: null, clockTargetTicks: null,
    // (267) the real client's input clock (src/mp/match/clock.ts, as matchClient.ts runs it): server time from round
    // trips, and the tick re-anchored on every snapshot's (tick, server time)
    serverClock: new ServerClock(), tickClock: new TickClock(TICK_HZ), timeUnwrap: new TimeUnwrapper(), helloSentAt: null,
    events: 0, eventMessages: 0, chatSeen: false, errors: [],
    lead: 3, margin: null,
    // (pose-continuity-280) the presentation is the shipping interpolator (src/mp/match/interpolation.ts), fed and sampled
    // as matchClient.ts feeds and samples it; `rowMotion` is each entity's motion on the wire between its own row ticks
    interpolator: new RemoteInterpolator({ snapshotIntervalMs: 1000 / SNAPSHOT_HZ }), rowMotion: new Map(),
    poseSteps: createReservoir(), backwardSteps: 0, maxStep: 0, maxExcess: 0, snappedSamples: 0, snappedMoves: 0, lastSample: new Map(), lastSampleAt: 0, lastRenderTimeMs: null,
    // (267) steps with any sampler excess or a backwards step: [dependsFromMs, atMs, excess m, backwards m, wire m/tick]
    poseFlags: [],
    frameStepMax: 0, frameStepsOver: 0,
    fireSeq: 0, actionSeq: 0, controls: [], clientTick: 0,
    left: false, killed: false, socket: null, timers: [],
  };
  const socket = createImpairedSocket(url, {
    onOpen() {
      client.helloSentAt = performance.now();
      socket.send(encodeMessage({ type: MESSAGE_TYPE.HELLO, protocolVersion: PROTOCOL_VERSION, capabilities: 1, token, clientBuild: 'mp-soak' }));
    },
    onFrame(bytes) { receive(client, bytes); },
    onClose(code, reason) { client.closed = { code, reason }; stopTimers(); },
  });
  client.socket = socket;
  function stopTimers() { for (const timer of client.timers) clearInterval(timer); client.timers.length = 0; }
  client.stop = stopTimers;

  const localTicks = () => performance.now() / TICK_MS;
  /** Estimated server tick: local ticks + an offset that slews at most 0.05 tick per sample toward the measured target. */
  function serverTickNow() {
    if (client.clockOffsetTicks == null) return 0;
    return localTicks() + client.clockOffsetTicks;
  }
  client.serverTickNow = serverTickNow;
  function observeServerTick(tick) {
    const owdTicks = (quantile(client.rttSamples, 0.5) / 2) / TICK_MS;
    client.clockTargetTicks = tick + owdTicks - localTicks();
    if (client.clockOffsetTicks == null) client.clockOffsetTicks = client.clockTargetTicks;
  }
  function slewClock() {
    if (client.clockOffsetTicks == null || client.clockTargetTicks == null) return;
    const error = client.clockTargetTicks - client.clockOffsetTicks;
    client.clockOffsetTicks += Math.max(-0.05, Math.min(0.05, error));
  }
  /**
   * (267) The server tick the controls aim from, found as the real client finds it (matchClient.ts sampleInputs): the
   * tick anchored on the newest snapshot, advanced by the server time since. A server that drops ticks re-anchors it at
   * its next snapshot; the sampler's slewed clock above carried such a drop as a lead for seconds, and past 63 ticks of
   * lead every control lands in a slot of the server's 64-tick input ring still pending (server/match/inputBuffer.ts):
   * nothing was applied or acknowledged until the slew brought it back.
   */
  function inputTickNow(now) {
    if (!client.tickClock.isAnchored || !client.serverClock.isSeeded) return serverTickNow();
    client.serverClock.advance(now);
    return client.tickClock.tickAt(client.serverClock.serverNow(now));
  }

  function receive(target, bytes) {
    const decoded = decodeMessage(bytes, { resolveBaseline: (tick) => target.history.get(tick) ?? null });
    if (!decoded.ok) { target.errors.push(`decode:${decoded.error.code}`); return; }
    const message = decoded.message;
    switch (message.type) {
      case MESSAGE_TYPE.WELCOME:
        target.welcome = message;
        target.entityId = message.entityId;
        target.team = message.team;
        // the server's rate (P3b): the sampler, the gap counting and the gates follow it
        target.snapshotHz = message.snapshotHz;
        target.intervalTicks = Math.max(1, Math.round(TICK_HZ / message.snapshotHz));
        target.interpolator.setSnapshotInterval(1000 / message.snapshotHz);
        observeServerTick(message.serverTick);
        {
          // (267) the input clock, seeded as matchClient.ts seeds it: HELLO -> WELCOME is the first round trip
          const now = performance.now(), serverTimeMs = target.timeUnwrap.unwrap(message.serverTimeMs);
          target.tickClock.observe(message.serverTick, serverTimeMs);
          if (target.helloSentAt !== null) target.serverClock.observePong(target.helloSentAt, now, serverTimeMs);
          if (!target.serverClock.isSeeded) target.serverClock.seed(serverTimeMs, now);
        }
        startTimers();
        break;
      case MESSAGE_TYPE.SNAPSHOT: {
        let frame;
        try {
          frame = applySnapshotPacket(message, message.keyframe ? null : target.history.get(message.baseTick) ?? null);
        } catch (error) {
          if (error?.code === 'missing_baseline') { target.missingBaselines++; return; }
          throw error;
        }
        target.snapshotsReceived++;
        target.firstSnapshotTick ??= frame.tick;
        frame.byId = new Map(frame.entities.map((row) => [row.entityId, row]));
        if (target.lastSnapshotTick != null && frame.tick > target.lastSnapshotTick) {
          target.snapshotGaps.push((frame.tick - target.lastSnapshotTick - skippedBetween(target.lastSnapshotTick, frame.tick)) / target.intervalTicks);
        }
        if (target.lastSnapshotTick == null || frame.tick > target.lastSnapshotTick) {
          // (pose-continuity-280) a gap past the next snapshot is loss (src/mp/match/snapshotStream.ts lastGapTick)
          const lossObserved = target.lastSnapshotTick != null && frame.tick > target.lastSnapshotTick + target.intervalTicks;
          const serverTimeMs = target.timeUnwrap.unwrap(frame.serverTimeMs);
          observeRowMotion(target, frame, serverTimeMs);
          target.lastSnapshotTick = frame.tick;
          target.frames.push(frame);
          if (target.frames.length > 8) target.frames.shift();
          // the server clock: the snapshot's tick was current one way-delay ago
          observeServerTick(frame.tick);
          target.tickClock.observe(frame.tick, serverTimeMs);
          target.interpolator.push(inWindow(plantWindows.staleRows, performance.now()) ? staleRowsFrame(frame) : frame, serverTimeMs, performance.now(), lossObserved);
        }
        target.history.set(frame.tick, frame);
        if (target.history.size > 64) target.history.delete(target.history.keys().next().value);
        const margin = frame.inputMarginTicks === 127 ? null : frame.inputMarginTicks;
        // (267) the late-ack control: inside its window the acknowledgement is reported PLANT_LATE_ACK_TICKS old
        if (frame.ackedInputTick !== NO_TICK && inWindow(plantWindows.lateAck, performance.now())) frame.ackedInputTick -= PLANT_LATE_ACK_TICKS;
        if (frame.ackedInputTick !== NO_TICK && frame.ackedInputTick > target.acked) {
          target.acked = frame.ackedInputTick;
          for (const [tick, sent] of target.sentTicks) {
            if (tick <= frame.ackedInputTick) {
              const lag = performance.now() - sent.at;
              target.ackLags.push(lag);
              // the part of the lag the client chose (sending the control ahead of the server's tick) is not latency
              target.intrinsicAckLags.push(lag - Math.max(0, sent.leadTicks) * TICK_MS);
              // (267) and the input's tick with the snapshot tick that acknowledged it: the gate's terms in-process
              target.ackSamples.push([sent.at, sent.at + lag, lag - Math.max(0, sent.leadTicks) * TICK_MS, { tick, ackTick: frame.tick, aheadTicks: sent.serverTickAtSend === null ? null : tick - sent.serverTickAtSend }]);
              target.sentTicks.delete(tick);
            }
          }
        }
        if (margin != null) {
          target.margin = margin;
          target.minMargin = Math.min(target.minMargin, margin);
          // adapt the lead once per second from the window's minimum margin, aiming for 1..3 ticks
          const now = performance.now();
          if (now - target.leadAdjustedAt >= 1000) {
            if (target.minMargin < 1) target.lead = Math.min(12, target.lead + 1);
            else if (target.minMargin > 3) target.lead = Math.max(1, target.lead - 1);
            target.minMargin = Infinity;
            target.leadAdjustedAt = now;
          }
        }
        break;
      }
      case MESSAGE_TYPE.EVENT:
        target.eventMessages++;
        target.events += message.events.length;
        if (message.events.some((event) => event.kind === 'chat')) target.chatSeen = true;
        break;
      case MESSAGE_TYPE.PONG: {
        const receivedAt = performance.now();
        const rtt = receivedAt - message.clientTimeMs;
        target.serverClock.observePong(message.clientTimeMs, receivedAt, target.timeUnwrap.unwrap(message.serverTimeMs));
        target.rttSamples.push(rtt);
        target.rttSpans.push([receivedAt - rtt, receivedAt, rtt]);
        if (target.rttSamples.length > 32) target.rttSamples.shift();
        // the first round trip seeds the lead: one way delay plus a two-tick margin
        if (target.rttSamples.length === 1) target.lead = Math.max(1, Math.min(12, Math.ceil(rtt / 2 / TICK_MS) + 2));
        break;
      }
      case MESSAGE_TYPE.ERROR: target.errors.push(`error:${message.reason}`); break;
      case MESSAGE_TYPE.CLOSE: target.closeReason = message.reason; break;
      default: break;
    }
  }

  function control(now) {
    const phase = (now / 1000 + index * 0.7) % 20;
    const steer = phase < 6 ? 0 : phase < 9 ? 0.35 : phase < 14 ? 0 : -0.35;
    // aim at the nearest visible enemy from the newest frame, else straight ahead
    const frame = client.frames.at(-1);
    let aimYaw = client.team === TEAM.BRAVO ? Math.PI : 0;
    let aimDistance = 500;
    const own = frame?.entities.find((row) => row.entityId === client.entityId);
    if (frame && own) {
      let best = null;
      for (const row of frame.entities) {
        const entry = client.welcome.roster.find((r) => r.entityId === row.entityId);
        if (!entry || entry.team === client.team) continue;
        const dx = dequantizePosition(row.x - own.x), dz = dequantizePosition(row.z - own.z);
        const distance = Math.hypot(dx, dz);
        if (!best || distance < best.distance) best = { distance, yaw: Math.atan2(dx, dz) };
      }
      if (best) { aimYaw = best.yaw; aimDistance = best.distance; }
    }
    const fire = Math.floor(now / 4000) !== Math.floor((now - TICK_MS) / 4000);
    if (fire) client.fireSeq = (client.fireSeq + 1) & 0xffff;
    return {
      throttle: 110, steer: Math.round(steer * 127), flags: 0,
      aimYaw: quantizeAngle(aimYaw), aimPitch: 0, aimDistance: quantizeAimDistance(aimDistance),
      shellSlot: 0, fireSeq: client.fireSeq, actionSeq: client.actionSeq, actionBits: 0,
    };
  }

  function startTimers() {
    let lastInputAt = performance.now();
    client.timers.push(setInterval(() => {
      if (client.left || client.killed) return;
      const now = performance.now();
      // one control per elapsed tick, the last three ride every frame
      const due = Math.min(3, Math.max(1, Math.round((now - lastInputAt) / TICK_MS)));
      lastInputAt = now;
      for (let n = 0; n < due; n++) client.controls.push(control(now));
      while (client.controls.length > 3) client.controls.shift();
      // the intended server tick: never behind what was already sent, never ratcheting ahead of the estimate
      const serverTick = inputTickNow(now);
      const clientTick = Math.max(client.clientTick, Math.floor(serverTick) + client.lead);
      if (clientTick === client.clientTick && client.clientTick > 0) return;
      client.clientTick = clientTick;
      // remember when the control left and how far ahead of the estimated server tick it was sent
      client.sentTicks.set(clientTick, { at: now, leadTicks: clientTick - serverTick, serverTickAtSend: inProcessServer.tick?.() ?? null });
      if (client.sentTicks.size > 120) client.sentTicks.delete(client.sentTicks.keys().next().value);
      const input = encodeMessage({
        type: MESSAGE_TYPE.INPUT, clientTick, snapshotAckTick: client.lastSnapshotTick ?? NO_TICK,
        interpDelayMs: Math.max(0, Math.min(255, Math.round(client.interpolator.delay))), controls: client.controls.slice(),
      });
      // (267) the late-input control: inside its window the control leaves once the in-process server's tick has passed
      // its own by PLANT_LATE_INPUT_TICKS
      if (inWindow(plantWindows.lateInput, now) && plantWindows.holdUntilTick) {
        plantWindows.holdUntilTick(clientTick + PLANT_LATE_INPUT_TICKS, () => { if (!client.left && !client.killed) socket.send(input); });
      } else socket.send(input);
    }, TICK_MS));
    client.timers.push(setInterval(() => {
      socket.send(encodeMessage({ type: MESSAGE_TYPE.PING, clientTimeMs: Math.round(performance.now()) & 0xffffffff, snapshotAckTick: client.lastSnapshotTick ?? NO_TICK }));
    }, 1000));
    // the presentation: the shipping interpolator sampled every display tick at the server time the real client reads
    // (matchClient.ts update), and every remote entity's step between two samples judged against the motion the wire
    // carries for that entity between its own row ticks
    client.timers.push(setInterval(() => {
      slewClock();
      const sampleNow = performance.now();
      const sampleScale = client.lastSampleAt ? TICK_MS / Math.max(TICK_MS, sampleNow - client.lastSampleAt) : 1;
      // (267) what a step depends on: the frames for the render time, in flight from a delay plus one way before the
      // previous sample until now; a starved or planted interval there can move it
      const dependsFromMs = (client.lastSampleAt || sampleNow) - client.interpolator.delay - (latencyMs + jitterMs);
      client.lastSampleAt = sampleNow;
      if (!client.serverClock.isSeeded) return;
      client.serverClock.advance(sampleNow);
      const sample = client.interpolator.sample(client.serverClock.serverNow(sampleNow));
      if (!sample) return;
      const fromMs = client.lastRenderTimeMs ?? sample.renderTimeMs;
      const renderAdvance = Math.max(0, sample.renderTimeMs - fromMs) / TICK_MS;
      client.lastRenderTimeMs = sample.renderTimeMs;
      const seen = new Set();
      for (const entity of sample.entities) {
        if (entity.entityId === client.entityId) continue;
        seen.add(entity.entityId);
        const last = client.lastSample.get(entity.entityId);
        client.lastSample.set(entity.entityId, { x: entity.x, y: entity.y, z: entity.z, vx: entity.vx, vz: entity.vz, snapped: Boolean(entity.snapped), renderTimeMs: sample.renderTimeMs, flags: entity.flags });
        // a snap (a teleport the wire marks as discontinuous, a resync, a row with no earlier sample in the buffer) is judged
        // like any step: the wire's own segment carries a teleport and the render clock's advance a resync; an entity that
        // appeared has no previous sample
        if (entity.snapped) { client.snappedSamples++; if (last && Math.hypot(entity.x - last.x, entity.y - last.y, entity.z - last.z) > 0.05) client.snappedMoves++; }
        if (!last) continue;
        const dx = entity.x - last.x, dy = entity.y - last.y, dz = entity.z - last.z;
        // a late sampler tick spans several simulation ticks; judge the step a 60 Hz frame would have seen
        const step = Math.hypot(dx, dy, dz) * sampleScale;
        const wire = wireMotion(client, entity.entityId, fromMs, sample.renderTimeMs, last);
        const expected = wire.perTick * Math.max(1, renderAdvance) * sampleScale;
        const excess = Math.max(0, step - expected);
        client.poseSteps.push(step);
        if (step > client.maxStep) client.maxStep = step;
        if (excess > client.maxExcess) client.maxExcess = excess;
        const speed = Math.hypot(last.vx, last.vz);
        let back = 0;
        if (speed > 0.5) {
          const along = (dx * last.vx + dz * last.vz) / speed * sampleScale;
          if (along < -0.3 && wire.minAlong >= -0.05) { client.backwardSteps++; back = -along; }
        }
        if (excess > 0 || back > 0) {
          client.poseFlags.push([dependsFromMs, sampleNow, excess, back, wire.perTick * sampleScale]);
          // the step, the clocks, the entity's wire segments and the interpolator's buffer (its rows in full past 0.3 m excess or 0.2 m back)
          if (poseDumpDetail) poseDumpDetail.write(`${JSON.stringify({ seq: client.poseFlags.length - 1, client: client.index, entityId: entity.entityId, renderTimeMs: Math.round(sample.renderTimeMs),
            renderAdvance: +renderAdvance.toFixed(2), extrapolatedMs: Math.round(sample.extrapolatedMs), step: +step.toFixed(3), expected: +expected.toFixed(3),
            wirePerTick: +wire.perTick.toFixed(3), wireMinAlong: +wire.minAlong.toFixed(3), speed: +speed.toFixed(2), sampleScale: +sampleScale.toFixed(3),
            snapped: Boolean(entity.snapped), resynced: Boolean(sample.resynced), delayMs: Math.round(client.interpolator.delay), fromRenderMs: Math.round(fromMs),
            serverNowMs: Math.round(client.serverClock.serverNow(sampleNow)), d: [+dx.toFixed(3), +dz.toFixed(3)], v0: [+last.vx.toFixed(2), +last.vz.toFixed(2)], v1: [+entity.vx.toFixed(2), +entity.vz.toFixed(2)],
            newestRowTick: client.rowMotion.get(entity.entityId)?.row.tick ?? null, newestRowAt: Math.round(client.rowMotion.get(entity.entityId)?.at ?? -1),
            segs: (client.rowMotion.get(entity.entityId)?.segments ?? []).slice(-5).map((s) => [Math.round(s.fromMs), Math.round(s.toMs), s.span, +s.perTick.toFixed(3), +s.dx.toFixed(3), +s.dz.toFixed(3)]), lastSnapped: Boolean(last.snapped), lastRenderMs: Math.round(last.renderTimeMs ?? -1),
            buf: client.interpolator.frames.map((f) => [Math.round(f.serverTimeMs), f.frame.tick, f.rows.get(entity.entityId)?.tick ?? null, f.frame.entities.length]),
            flags: entity.flags, lastFlags: last.flags ?? null,
            rowsFull: (entity.snapped && !sample.resynced) || excess > 0.3 || back > 0.2 ? client.interpolator.frames.map((f) => { const w = f.rows.get(entity.entityId); return w ? [w.tick, w.x, w.y, w.z, w.speed, w.verticalSpeed, w.flags, f.frame.serverTimeMs, f.frame.tick] : null; }) : undefined })}\n`);
        }
      }
      // an entity that left the viewer's interest set (hidden by spotting) reappears as a new sample, not a step
      for (const entityId of client.lastSample.keys()) if (!seen.has(entityId)) client.lastSample.delete(entityId);
    }, TICK_MS));
  }
  return client;
}

// ------------------------------------------------------------ server access (in-process)
const roomBody = (mapId, seats) => ({ roomId: 'soak', mapId, seed, countdownS: 1, seats, world: 'dedicated', endedLingerTicks: 600 });

async function startInProcessServer() {
  const log = createLogger({ level: 'warn' });
  const service = await createMatchService({ host: '127.0.0.1', port: 0, allowedOrigins: null, seatSecret: secret, log, maxActors: 2 });
  let actor = null;
  // (267) the loop's tick costs as they are pushed (its histogram keeps a summary only), and the end of each batch of
  // ticks it runs: read there, the counts owe it nothing (a read between a starved gap and its catch-up came up short)
  const tickCostListeners = [];
  let batchWaiters = [];
  return {
    mode: 'inprocess',
    url: service.url,
    /** (267) the room's actor: its loop shares this thread with the clients, so the starvation meter judges it too. */
    get actor() { return actor; },
    onTickCost(listener) { tickCostListeners.push(listener); },
    async createRoom(mapId, seats) {
      const room = service.rooms.createRoom(roomBody(mapId, seats));
      actor = room.actor;
      const histogram = actor.loop.tickCost;
      const push = histogram.push;
      histogram.push = (cost) => {
        push.call(histogram, cost);
        for (const listener of tickCostListeners) listener(cost);
        if (batchWaiters.length) {
          const waiters = batchWaiters;
          batchWaiters = [];
          // a loop wake runs its whole batch synchronously: the microtask runs after it
          queueMicrotask(() => { for (const resolve of waiters) resolve(); });
        }
      };
      return { tokens: room.tokens };
    },
    async inspect() {
      if (actor.loop.running) await new Promise((resolve) => batchWaiters.push(resolve));
      return { stats: actor.stats(), clients: actor.clientStats() };
    },
    async memory({ collect = true } = {}) { if (collect && typeof globalThis.gc === 'function') globalThis.gc(); return process.memoryUsage().rss; },
    async close() { await service.close(); },
  };
}

// ------------------------------------------------------------ the run
async function main() {
  const mapId = mapArg === 'heaviest' ? await heaviestMap() : mapArg;
  const server = await startInProcessServer();
  const seats = [];
  for (let index = 0; index < clientCount; index++) {
    seats.push({ playerId: `c${index}`, name: `Soak ${index}`, team: index < teamSize ? 'alpha' : 'bravo', specId: index % 2 ? 't90am' : 'm1a1_abrams_hc' });
  }
  const room = await server.createRoom(mapId, seats);
  const url = server.url;
  const { loadavg } = await import('node:os');
  console.log(`[mp-soak] map=${mapId} clients=${clientCount} (${teamSize}v${teamSize}) duration=${durationS}s latency=${latencyMs}ms jitter=${jitterMs}ms loss=${lossPercent}% seed=${seed} server=${server.mode} url=${url} load1=${loadavg()[0].toFixed(1)}`);

  const clients = seats.map((seat, index) => createSoakClient(index, url, room.tokens.get(seat.playerId), { creator: index === 0 }));
  const started = performance.now();

  // (267, main's load class: 265's default tier failed tick rate, tick p95, half leave and ack lag beside 8 workers
  // and passed alone) the clients and the in-process server share this thread, so the time the machine withheld from it
  // is measured (starvation-meter.mjs) and every host-time gate is judged net of it.
  const actor = server.actor;
  const loop = actor.loop;
  // the tick the server admits a control against (the tick due on its timeline, server/match/matchActor.ts receiveInput)
  inProcessServer.tick = () => loop.dueTick;
  const judged = { tickCosts: [], ticksUnjudged: 0, stalls: [] };
  const ticksSince = [];
  let stallsSeen = loop.stats.stalls;
  let droppedSeen = loop.stats.droppedTicks;
  let previousInterval = null;
  const meter = createStarvationMeter({
    onInterval(interval) {
      // a tick's cost is judged when the CPU this thread had over the interval covers the wall time of its ticks
      let wall = 0;
      for (const cost of ticksSince) wall += cost;
      if (wall <= interval.cpuMs + TICK_WALL_TOLERANCE_MS) judged.tickCosts.push(...ticksSince);
      else judged.ticksUnjudged += ticksSince.length;
      ticksSince.length = 0;
      // a stall drops the ticks its gap held beyond the catch-up window. The server's share is what the thread's own time
      // in that gap (the longer of this interval and the last: the loop and the meter wake in either order after it) would
      // have dropped on its own, its CPU and idling past the window; the rest is the machine's. (267, load1 248: crediting
      // the machine a tick per starved TICK_MS took the catch-up of a second, starved gap in the same interval out of the
      // planted stall's share: 15 ticks of its 18.)
      if (loop.stats.stalls > stallsSeen) {
        const gap = previousInterval && previousInterval.wallMs > interval.wallMs ? previousInterval : interval;
        const dropped = loop.stats.droppedTicks - droppedSeen;
        const serverTicks = Math.min(dropped, Math.max(0, Math.floor((gap.cpuMs + meter.periodMs) / TICK_MS) - LOOP_CATCH_UP_TICKS));
        judged.stalls.push({ startMs: gap.startMs, atMs: interval.endMs, dropped, droppedAfter: loop.stats.droppedTicks, machineTicks: dropped - serverTicks });
      }
      stallsSeen = loop.stats.stalls;
      droppedSeen = loop.stats.droppedTicks;
      previousInterval = interval;
    },
  });
  // (267) when each server tick ran: a tick run within half a tick of the one before was a catch-up after a stall
  const tickRunAt = new Map();
  // the dropped ticks as each tick ran: the ticks the timeline skipped between two ticks run
  const droppedAtTick = new Map();
  server.onTickCost((cost) => { ticksSince.push(cost); tickRunAt.set(loop.tick, performance.now()); droppedAtTick.set(loop.tick, loop.stats.droppedTicks); });
  inProcessServer.skipped = (fromTick, toTick) => (droppedAtTick.get(toTick) ?? loop.stats.droppedTicks) - (droppedAtTick.get(fromTick) ?? 0);
  meter.start();
  // the negative control (--plant-stall, the receipt): at 35 % of the run one server tick spends PLANT_STALL_CPU_MS of
  // CPU inside the authority's step; its stall and its tick-rate window must be judged the server's, never starvation
  let plant = null;
  const windowAt = (from, to) => ({ fromMs: started + durationS * 1000 * from, toMs: started + durationS * 1000 * to });
  if (plantLateInput) {
    plantWindows.lateInput = windowAt(0.10, 0.20);
    // each held control leaves after the server tick that passes its release tick: the server's own count, which a
    // machine drop does not advance
    let held = [];
    plantWindows.holdUntilTick = (tick, send) => held.push({ tick, send });
    server.onTickCost(() => {
      if (!held.some((entry) => entry.tick <= actor.tick)) return;
      const due = held.filter((entry) => entry.tick <= actor.tick);
      held = held.filter((entry) => entry.tick > actor.tick);
      for (const entry of due) entry.send();
    });
  }
  if (plantLateAck) plantWindows.lateAck = windowAt(0.22, 0.32);
  if (plantStaleRows) plantWindows.staleRows = windowAt(PLANT_STALE_ROWS_FROM, PLANT_STALE_ROWS_TO);
  if (plantSlowServer) {
    const authority = actor.authority;
    const slowStep = authority.step;
    authority.step = function slowServerStep(...args) {
      const cpuFrom = threadCpuMs();
      while (threadCpuMs() - cpuFrom < PLANT_SLOW_SERVER_CPU_MS) { /* the server slow on its own thread: CPU, not wall */ }
      return slowStep.apply(this, args);
    };
  }
  if (plantStall) {
    const authority = actor.authority;
    const step = authority.step;
    authority.step = function plantedStep(...args) {
      if (!plant && performance.now() - started >= durationS * 1000 * 0.35) {
        const startMs = performance.now();
        const cpuFrom = threadCpuMs();
        while (threadCpuMs() - cpuFrom < PLANT_STALL_CPU_MS) { /* CPU, not wall: a preempted plant still spends it */ }
        plant = { startMs, endMs: performance.now(), tick: actor.tick };
      }
      return step.apply(this, args);
    };
  }

  const rssSamples = [];
  const rateWindows = [];
  let last = await server.inspect();
  let lastTickSample = { tick: last.stats.tick, dropped: last.stats.loop.droppedTicks, at: performance.now() };
  let departure = null;
  let departed = false;
  let killed = false;
  let chatSent = false;
  const gates = [];
  const fail = (name, detail) => gates.push({ name, ok: false, detail });
  const pass = (name, detail) => gates.push({ name, ok: true, detail });

  while (performance.now() - started < durationS * 1000) {
    await sleep(1000);
    const elapsed = (performance.now() - started) / 1000;
    last = await server.inspect();
    const now = performance.now();
    // ticks run: the tick moves on the wall's grid, a stall's dropped ticks skipped (server/match/loop.ts, 267)
    rateWindows.push({ fromMs: lastTickSample.at, toMs: now, ticks: last.stats.tick - lastTickSample.tick - (last.stats.loop.droppedTicks - lastTickSample.dropped),
      droppedFrom: lastTickSample.dropped, droppedTo: last.stats.loop.droppedTicks });
    lastTickSample = { tick: last.stats.tick, dropped: last.stats.loop.droppedTicks, at: now };
    if (elapsed >= 30 && Math.round(elapsed) % 10 === 0) {
      // retained memory of the server: a forced collection first (the npm script runs with --expose-gc), only for the
      // first sample: the gate reads the first and the last (taken after the run), and a forced gc on this thread stalls
      // the in-process server (282: every 10 s it dropped ticks and stamped rows past what they simulated); the samples
      // between are read without one
      const rss = await server.memory({ collect: plantGc10 || rssSamples.length === 0 });
      rssSamples.push(rss);
      if (diag) {
        const live = clients.filter((c) => c.welcome && !c.left && !c.killed);
        console.log(`[mp-soak:diag] t=${elapsed.toFixed(0)}s rss=${(rss / 1048576).toFixed(0)}MB tick=${last.stats.tick} lead p50=${quantile(live.map((c) => c.lead), 0.5)} margin p50=${quantile(live.map((c) => c.margin ?? 0), 0.5)} clockErr p50=${quantile(live.map((c) => (c.clockTargetTicks ?? 0) - (c.clockOffsetTicks ?? 0)), 0.5).toFixed(2)} rtt p50=${quantile(live.flatMap((c) => c.rttSamples), 0.5).toFixed(0)} serverTick-est p50=${quantile(live.map((c) => c.serverTickNow() - last.stats.tick), 0.5).toFixed(1)} delay p50=${quantile(live.map((c) => c.interpolator.delay), 0.5).toFixed(0)}ms`);
      }
    }
    if (!chatSent && elapsed > 3 && clients[1].welcome) {
      clients[1].socket.send(encodeMessage({ type: MESSAGE_TYPE.CHAT, text: 'soak chat' }));
      chatSent = true;
    }
    if (!killed && elapsed >= durationS * 0.25) {
      killed = true;
      clients[0].killed = true;
      clients[0].stop();
      clients[0].socket.terminate();
    }
    if (!departed && elapsed >= durationS * 0.5) {
      departed = true;
      const before = await server.inspect();
      const fromMs = performance.now();
      for (let index = 1; index < clientCount; index += 2) {
        clients[index].left = true;
        clients[index].stop();
        clients[index].socket.send(encodeMessage({ type: MESSAGE_TYPE.LEAVE, reason: CLOSE_REASON.CLIENT_LEAVE }));
      }
      await sleep(2000);
      const after = await server.inspect();
      departure = {
        fromMs, toMs: performance.now(), ticks: after.stats.tick - before.stats.tick - (after.stats.loop.droppedTicks - before.stats.loop.droppedTicks),
        droppedFrom: before.stats.loop.droppedTicks, droppedTo: after.stats.loop.droppedTicks,
      };
    }
  }
  for (const client of clients) client.stop();
  meter.stop();
  const final = await server.inspect();
  const stats = final.stats;
  // the memory gate's last sample, collected after the measured window and the server's final stats
  if (rssSamples.length) rssSamples.push(await server.memory());

  // ------------------------------------------------------------ gates
  const welcomed = clients.filter((client) => client.welcome);
  if (welcomed.length === clientCount && welcomed.every((client) => client.entityId > 0)) pass('welcomed+spawned', `${welcomed.length}/${clientCount}`);
  else fail('welcomed+spawned', `${welcomed.length}/${clientCount}`);
  const survivors = clients.filter((client) => !client.left && !client.killed);
  // (267) the judge: each measurement is taken net of the starvation inside its own span (the time this thread was owed
  // and did not get), and what the planted stall touched is the negative control's; the gates' bounds are unchanged
  const planted = (fromMs, toMs) => plant !== null && toMs > plant.startMs && fromMs < plant.endMs;
  const starvedIn = (fromMs, toMs) => meter.starvedIn(fromMs, toMs);
  const starved = (name, detail) => gates.push({ name, ok: true, starved: true, detail });
  // a stall's drops the starvation does not account for are the server's
  const serverDropped = (stall) => stall.dropped - stall.machineTicks;
  const cadenceBad = survivors.filter((client) => {
    // (267) the frames the server's ticks called for, first to last: a starved server ticks less, and the ticks it drops
    // are the tick-rate gate's
    const expected = client.firstSnapshotTick === null ? Infinity
      : (client.lastSnapshotTick - client.firstSnapshotTick - skippedBetween(client.firstSnapshotTick, client.lastSnapshotTick)) / client.intervalTicks + 1;
    return client.snapshotsReceived < expected * (1 - lossPercent / 100) * 0.85 || quantile(client.snapshotGaps.values, 0.95) > 3;
  });
  const cadenceDetail = `min ${Math.min(...survivors.map((c) => c.snapshotsReceived))} snapshots at ${Math.max(...survivors.map((c) => c.snapshotHz))} Hz, gap p95 ${Math.max(...survivors.map((c) => quantile(c.snapshotGaps.values, 0.95)))} intervals, missing baselines ${survivors.reduce((sum, c) => sum + c.missingBaselines, 0)}`;
  if (!cadenceBad.length) pass('snapshot cadence', cadenceDetail); else fail('snapshot cadence', `${cadenceBad.length} clients: ${cadenceDetail}`);
  // a round trip and an acknowledgement, each net of the starvation inside its span (at most that much later for it)
  const unplanted = (spans) => spans.filter(([from, to]) => !planted(from, to));
  const net = (spans) => spans.map(([from, to, ms]) => ms - starvedIn(from, to));
  const rttJudged = net(unplanted(survivors.flatMap((client) => client.rttSpans.values)));
  // (267) the acknowledgement controls' samples are kept out of the gate: a late input by its send time, a late ack by
  // any overlap of its span with the window; the late-ack control judges those acknowledged inside it (the rewrite's)
  const lateInputSample = (sample) => inWindow(plantWindows.lateInput, sample[0]);
  const lateAckSample = (sample) => plantWindows.lateAck !== null && sample[1] > plantWindows.lateAck.fromMs && sample[0] < plantWindows.lateAck.toMs;
  const lateAckedSample = (sample) => inWindow(plantWindows.lateAck, sample[1]);
  const plantedAckSamples = unplanted(survivors.flatMap((client) => client.ackSamples.values));
  const ackSamples = plantedAckSamples.filter((sample) => !lateInputSample(sample) && !lateAckSample(sample));
  const ackJudged = net(ackSamples);
  const rttP95 = quantile(rttJudged, 0.95);
  const ackP95 = quantile(survivors.flatMap((client) => client.ackLags.values), 0.95);
  const intrinsicP95 = quantile(ackJudged, 0.95);
  // the wall-clock form, a diagnostic beside the tick gate: RTT + one tick + one snapshot interval (applied on the next tick,
  // acknowledged by the next snapshot at the rate the WELCOME named) plus the jitter buffer beyond one tick
  const bufferTicks = Math.max(1, ...final.clients.map((entry) => entry.bufferTicks));
  const intervalTicks = Math.max(...survivors.map((client) => client.intervalTicks));
  const rttP50 = quantile(rttJudged, 0.5);
  const intrinsicP50 = quantile(ackJudged, 0.5);
  const ackJudgedDetail = `p95 ${quantile(ackSamples.map((sample) => sample[2]), 0.95).toFixed(0)} ms before taking out the starvation inside each span`;
  const wallDetail = `p50 ${intrinsicP50.toFixed(0)} / p95 ${intrinsicP95.toFixed(0)} ms (raw p95 ${ackP95.toFixed(0)} incl. lead) vs rtt p95 ${rttP95.toFixed(0)} `
    + `(p50 ${rttP50.toFixed(0)}) + ${1 + intervalTicks + bufferTicks - 1} ticks (one tick + one snapshot at ${Math.max(...survivors.map((c) => c.snapshotHz))} Hz `
    + `+ the buffer beyond one); ${ackJudgedDetail}`;
  // (267, main's load class: lanes at load 50-70 failed the wall-clock form by 300-450 ms after netting, and a correction
  // for the client's lead read through a starved snapshot both under- and over-shot) in-process the acknowledgement is
  // judged in the server's own ticks: the snapshot tick that acknowledged an input less the input's tick, over spans
  // whose ticks ran on schedule (each at least half a tick after the one before: not a catch-up burst)
  const ackBoundTicks = intervalTicks + ACK_BUFFER_MAX_TICKS;
  const onSchedule = (tick) => tickRunAt.has(tick) && tickRunAt.has(tick - 1) && tickRunAt.get(tick) - tickRunAt.get(tick - 1) >= TICK_MS / 2;
  // nor a control that left past the input ring's horizon (server/match/inputBuffer.ts MAX_LEAD_TICKS), refused by the
  // server; the count is printed, and the input ring gate below reads the server's own refusals (267: a server drop no
  // longer leaves the clients' clocks ahead, server/match/loop.ts)
  const pastRing = (terms) => terms.aheadTicks !== null && terms.aheadTicks > MAX_LEAD_TICKS;
  const ticksOf = (samples, { scheduled = true } = {}) => samples.map((sample) => sample[3])
    .filter((terms) => terms && Number.isFinite(terms.ackTick) && (!scheduled || !pastRing(terms)
      && Array.from({ length: Math.max(0, terms.ackTick - terms.tick) }, (_, k) => terms.tick + 1 + k).every(onSchedule)))
    .map((terms) => terms.ackTick - terms.tick);
  const judgedTicks = ticksOf(ackSamples);
  const allTicks = ticksOf(ackSamples, { scheduled: false });
  const pastRingCount = ackSamples.filter((sample) => sample[3] && pastRing(sample[3])).length;
  const ackDetail = `p50 ${quantile(judgedTicks, 0.5)} / p95 ${quantile(judgedTicks, 0.95)} / max ${judgedTicks.length ? maxOf(judgedTicks) : '-'} `
    + `ticks over ${judgedTicks.length} of ${allTicks.length} acknowledgements whose ticks ran on schedule (bound ${ackBoundTicks}: a snapshot `
    + `interval of ${intervalTicks} + the buffer's ${ACK_BUFFER_MAX_TICKS}; all: p95 ${quantile(allTicks, 0.95)}; ${pastRingCount} left `
    + `past the input ring's ${MAX_LEAD_TICKS}-tick horizon); wall clock (diagnostic): ${wallDetail}`;
  if (judgedTicks.length < ACK_MIN_JUDGED) starved('input ack lag', `${ACK_MIN_JUDGED} needed on schedule; ${ackDetail}`);
  else if (quantile(judgedTicks, 0.95) <= ackBoundTicks) pass('input ack lag', ackDetail);
  else fail('input ack lag', ackDetail);
  // the controls: the planted samples, judged the same way, must sit past the bound
  const control = (name, samples, what) => {
    const ticks = ticksOf(samples);
    const detail = `${what}: p50 ${quantile(ticks, 0.5)} ticks over ${ticks.length} of ${samples.length} on schedule (must exceed ${ackBoundTicks})`;
    if (ticks.length < PLANT_CONTROL_MIN_JUDGED) starved(name, `${PLANT_CONTROL_MIN_JUDGED} needed; ${detail}`);
    else if (quantile(ticks, 0.5) > ackBoundTicks) pass(name, detail);
    else fail(name, detail);
  };
  if (plantLateInput) control('late input control', plantedAckSamples.filter(lateInputSample), `controls held until the server's tick passed theirs by ${PLANT_LATE_INPUT_TICKS}`);
  if (plantLateAck) control('late ack control', plantedAckSamples.filter(lateAckedSample), `acknowledgements reported ${PLANT_LATE_ACK_TICKS} ticks old`);
  // (267) the server's input ring: no seat's frame refused past its horizon, and no seat braking (its held lease run out)
  // longer than a snapshot interval between two controls. A server drop used to leave the clients' clocks seconds ahead,
  // every control past the ring and the tanks braking for 10-30 s; the timeline now keeps the wall's grid
  // (server/match/loop.ts). The longer stalls: --plant-stall=1000..3200.
  const seatInputs = final.clients.filter((client) => !client.spectator && client.input).map((client) => client.input);
  const refused = seatInputs.reduce((sum, input) => sum + input.refused, 0);
  const longestDry = Math.max(0, ...seatInputs.map((input) => input.longestDry));
  const ringDetail = `${refused} frames refused past the ${MAX_LEAD_TICKS}-tick horizon, longest brake ${longestDry} ticks over ${seatInputs.length} seats `
    + `(one snapshot interval is ${intervalTicks})${plant ? `; the planted stall dropped ${stats.loop.droppedTicks} ticks in all` : ''}`;
  if (refused === 0 && longestDry <= intervalTicks) pass('input ring', ringDetail);
  else fail('input ring', ringDetail);
  const maxStep = Math.max(...survivors.map((client) => client.maxStep));
  // a step net of the motion the starvation in its frames' flight could hold back (a tick of wire motion per starved
  // TICK_MS)
  const held = ([from, to, , , perTick]) => perTick * (starvedIn(from, to) / TICK_MS);
  // (pose-continuity-280) the planted stale rows are presented until the interpolator's delay and the far tier's cadence
  // have passed the window: judged apart, as a control that must fail
  const staleRowsFlag = ([, to]) => Boolean(plantWindows.staleRows) && to >= plantWindows.staleRows.fromMs && to < plantWindows.staleRows.toMs + 1000;
  const unplantedFlags = survivors.flatMap((client) => client.poseFlags).filter(([from, to]) => !planted(from, to));
  const poseFlags = unplantedFlags.filter((flag) => !staleRowsFlag(flag));
  const poseFails = (flag) => flag[2] - held(flag) > 0.5 || flag[3] - held(flag) > 0.3;
  if (poseDumpDetail) {
    // the survivors' flagged steps, line by line, each annotated with its flag's judge terms
    await new Promise((resolve) => poseDumpDetail.end(resolve));
    const survivorIndexes = new Set(survivors.map((client) => client.index));
    const out = createWriteStream(poseDumpPath);
    let count = 0;
    for await (const line of createInterface({ input: createReadStream(`${poseDumpPath}.detail`), crlfDelay: Infinity })) {
      const { seq, ...detail } = JSON.parse(line);
      if (!survivorIndexes.has(detail.client)) continue;
      const flag = clients[detail.client].poseFlags[seq];
      const annotated = JSON.stringify({ ...detail, atMs: Math.round(flag[1]), planted: planted(flag[0], flag[1]), staleRows: staleRowsFlag(flag), held: +held(flag).toFixed(3), fails: poseFails(flag) });
      if (!out.write(`${annotated}\n`)) await once(out, 'drain');
      count++;
    }
    await new Promise((resolve) => out.end(resolve));
    rmSync(`${poseDumpPath}.detail`);
    console.log(`[mp-soak] pose dump: ${count} flagged steps -> ${poseDumpPath}`);
  }
  const maxExcess = maxOf(poseFlags.map((flag) => flag[2] - held(flag)), 0);
  const backward = poseFlags.filter((flag) => flag[3] - held(flag) > 0.3).length;
  const poseUnjudged = poseFlags.filter((flag) => (flag[2] > 0.5 && flag[2] - held(flag) <= 0.5) || (flag[3] > 0.3 && flag[3] - held(flag) <= 0.3)).length;
  const steps = survivors.reduce((sum, client) => sum + client.poseSteps.length, 0);
  const frameStepMax = Math.max(...survivors.map((client) => client.frameStepMax));
  const frameStepsOver = survivors.reduce((sum, client) => sum + client.frameStepsOver, 0);
  // the gate judges what the sampler adds beyond the motion the wire carries: an underrun catch-up or a clock
  // jump fails it; the simulation's own per-tick motion (ram pushes, structure steps) is reported beside it
  const interp = survivors.map((client) => client.interpolator.stats());
  const total = (key) => interp.reduce((sum, stats) => sum + stats[key], 0);
  const snapped = survivors.reduce((sum, client) => sum + client.snappedSamples, 0);
  const snappedMoves = survivors.reduce((sum, client) => sum + client.snappedMoves, 0);
  const delayDetail = `delay ${(quantile(interp.map((stats) => stats.delayMs), 0.5) / (intervalTicks * TICK_MS)).toFixed(1)} intervals median, `
    + `${total('extrapolatedSamples')} extrapolated and ${total('stalledSamples')} stalled samples, ${total('resyncs')} resyncs, ${snapped} entity samples snapped (${snappedMoves} of them moved over 5 cm; judged like any step); `
    + `sim motion on the wire max ${frameStepMax.toFixed(3)} m/tick between an entity's own row ticks (${frameStepsOver} over 0.5); ${poseUnjudged} steps over the bounds the machine's`;
  if (maxExcess <= 0.5 && backward === 0 && steps > 0) pass('pose continuity', `sampler excess max ${maxExcess.toFixed(3)} m (raw step max ${maxStep.toFixed(3)} m) over ${steps} samples, backwards 0; ${delayDetail}`);
  else fail('pose continuity', `sampler excess max ${maxExcess.toFixed(3)} m (raw step max ${maxStep.toFixed(3)} m), backwards ${backward}, samples ${steps}; ${delayDetail}`);
  if (plantStaleRows) {
    const plantedFlags = unplantedFlags.filter(staleRowsFlag);
    const failing = plantedFlags.filter(poseFails);
    const detail = `held rows stamped with their frame's tick from ${PLANT_STALE_ROWS_FROM * 100} % to ${PLANT_STALE_ROWS_TO * 100} % of the run: ${failing.length} steps past the bounds `
      + `(excess max ${maxOf(plantedFlags.map((flag) => flag[2] - held(flag)), 0).toFixed(3)} m, backwards ${plantedFlags.filter((flag) => flag[3] - held(flag) > 0.3).length})`;
    if (failing.length) pass('stale rows control', detail);
    else fail('stale rows control', detail);
  }
  const eventless = welcomed.filter((client) => client.events === 0);
  const chatMissing = survivors.filter((client) => !client.chatSeen);
  if (!eventless.length && !chatMissing.length) pass('event delivery', `${welcomed.reduce((s, c) => s + c.events, 0)} events, chat to every survivor`);
  else fail('event delivery', `${eventless.length} clients without events, ${chatMissing.length} without the chat`);
  if (stats.backpressureCloses === 0 && survivors.every((client) => !client.closed)) pass('no backpressure closes', `dropped snapshots ${stats.droppedSnapshots}`);
  else fail('no backpressure closes', `closes ${stats.backpressureCloses}, survivors closed ${survivors.filter((c) => c.closed).length}`);
  // in-process, the ticks a starved interval preempted are not judged (their wall cost is the machine's)
  const tickCosts = { p95: quantile(judged.tickCosts, 0.95), p50: quantile(judged.tickCosts, 0.5), max: maxOf(judged.tickCosts, 0) };
  const tickDetail = `; ${judged.tickCosts.length} ticks judged, ${judged.ticksUnjudged} preempted (all ticks p95 ${stats.tickMs.p95.toFixed(2)} ms)`;
  if (judged.tickCosts.length < MIN_JUDGED_TICKS) starved('server tick p95', `${judged.tickCosts.length} ticks judged, ${judged.ticksUnjudged} preempted`);
  else if (tickCosts.p95 <= TICK_BUDGET_MS) pass('server tick p95', `${tickCosts.p95.toFixed(2)} ms (p50 ${tickCosts.p50.toFixed(2)}, max ${tickCosts.max.toFixed(2)})${tickDetail}`);
  else fail('server tick p95', `${tickCosts.p95.toFixed(2)} ms > ${TICK_BUDGET_MS}${tickDetail}`);
  if (durationS >= 60 && rssSamples.length >= 2) {
    const first = rssSamples[0], lastRss = rssSamples.at(-1);
    const drift = (lastRss - first) / first;
    if (Math.abs(drift) < 0.1) pass('memory stable', `server rss ${(first / 1048576).toFixed(0)} -> ${(lastRss / 1048576).toFixed(0)} MB (${(drift * 100).toFixed(1)} % from 30 s, after forced gc)`);
    else fail('memory stable', `server rss drift ${(drift * 100).toFixed(1)} % (${(first / 1048576).toFixed(0)} -> ${(lastRss / 1048576).toFixed(0)} MB)`);
  } else pass('memory stable', `skipped (run < 60 s), server rss ${((await server.memory()) / 1048576).toFixed(0)} MB`);
  // in-process, a window is judged on the loop's own timeline: every tick it was due is run or dropped, and a drop is the
  // server's only past the ticks its gap's starved ms account for (matched by the loop's drop counter). A wall-clock
  // count came up short under load: starvation inside the loop's last batch left it owing ticks at the window's end.
  const machineTicksIn = (window) => judged.stalls
    .filter((stall) => stall.droppedAfter > window.droppedFrom && stall.droppedAfter <= window.droppedTo)
    .reduce((sum, stall) => sum + stall.machineTicks, 0);
  const timelineShare = (window) => (window.ticks + machineTicksIn(window)) / Math.max(1, window.ticks + window.droppedTo - window.droppedFrom);
  if (!departure) fail('half leave, no stall', 'the departures never ran');
  else {
    const machineTicks = machineTicksIn(departure);
    const due = departure.ticks + departure.droppedTo - departure.droppedFrom;
    // 110 of the 120 ticks of 2 s: in-process, that share of the ticks due
    const ran = Math.round(timelineShare(departure) * 120);
    const leaveStalls = judged.stalls.filter((stall) => stall.atMs >= departure.fromMs && !planted(stall.startMs, stall.atMs));
    const stallsAfter = leaveStalls.filter((stall) => serverDropped(stall) > 0).length;
    const leaveDetail = `${departure.ticks} ticks run and ${machineTicks} taken by the machine of ${due} due in the 2 s after ${Math.floor(clientCount / 2)} departures (${ran} of 120), stalls ${stallsAfter} (${leaveStalls.length - stallsAfter} more the machine's)`;
    if (ran >= 110 && stallsAfter === 0) pass('half leave, no stall', leaveDetail);
    else fail('half leave, no stall', leaveDetail);
  }
  const creatorGone = clients[0].killed && final.clients.every((entry) => entry.playerId !== 'c0');
  if (creatorGone && stats.phase === 'playing' && !stats.verdict) pass('creator killed, match runs', `tick ${stats.tick}, phase ${stats.phase}`);
  else fail('creator killed, match runs', `phase ${stats.phase}, verdict ${stats.verdict}, creator present ${!creatorGone}`);
  // in-process, a second's rate is its timeline share at 60 Hz, and the timeline itself must keep up with the wall clock
  // (ticks run and dropped over the measured run: a loop that ticked slow without dropping fails here)
  const windowRate = (window) => timelineShare(window) * TICK_HZ;
  const rateJudged = rateWindows.filter((window) => !planted(window.fromMs, window.toMs));
  const rate = quantile(rateJudged.map(windowRate), 0.05);
  const wallRate = quantile(rateWindows.map((window) => window.ticks / ((window.toMs - window.fromMs) / 1000)), 0.05);
  const runMs = rateWindows.length ? rateWindows.at(-1).toMs - rateWindows[0].fromMs : 0;
  const runDue = rateWindows.reduce((sum, window) => sum + window.ticks + window.droppedTo - window.droppedFrom, 0);
  const timelineKept = runDue / (runMs / TICK_MS);
  const machineStalls = judged.stalls.filter((stall) => serverDropped(stall) === 0).length;
  const rateDetail = `dropped ${stats.loop.droppedTicks}, stalls ${stats.loop.stalls} (${machineStalls} wholly the machine's, ${judged.stalls.reduce((sum, stall) => sum + stall.machineTicks, 0)} of the dropped ticks the machine's); wall p05 ${wallRate.toFixed(1)} Hz, timeline ${(timelineKept * 100).toFixed(1)} % of the wall clock, late wake max ${stats.loop.lateWakeupMaxMs.toFixed(0)} ms`;
  if (rate >= 57 && timelineKept >= 0.98) pass('tick rate', `p05 ${rate.toFixed(1)} Hz, ${rateDetail}`);
  else fail('tick rate', `p05 ${rate.toFixed(1)} Hz, ${rateDetail}`);
  // the negative control: the planted stall spent its CPU, so the ticks it dropped are the server's
  if (plantStall) {
    const plantStalls = judged.stalls.filter((stall) => planted(stall.startMs, stall.atMs));
    const plantDropped = plantStalls.reduce((sum, stall) => sum + serverDropped(stall), 0);
    const plantWindow = rateWindows.find((window) => planted(window.fromMs, window.toMs));
    const plantDetail = plant
      ? `${PLANT_STALL_CPU_MS} ms of CPU in tick ${plant.tick} (${(plant.endMs - plant.startMs).toFixed(0)} ms wall): ${plantDropped} ticks dropped by the server (${PLANT_MIN_DROPPED} at least), ${plantStalls.reduce((sum, stall) => sum + stall.machineTicks, 0)} by the machine; its second ${plantWindow ? `${windowRate(plantWindow).toFixed(1)} Hz` : 'missing'}`
      : 'never planted';
    if (plant && plantDropped >= PLANT_MIN_DROPPED) pass('negative control', plantDetail);
    else fail('negative control', plantDetail);
  }
  const meterSummary = meter.summary();
  console.log(`[mp-soak] starvation: this thread lost ${meterSummary.starvedMs.toFixed(0)} ms in ${meterSummary.starvedIntervals} of ${meterSummary.intervals} intervals (longest ${meterSummary.longestMs.toFixed(0)} ms)`);

  // ------------------------------------------------------------ table
  const egress = stats.bytesOut / clientCount / durationS / 1024;
  console.log('\n[mp-soak] gate                          result  detail');
  for (const gate of gates) console.log(`[mp-soak] ${gate.name.padEnd(30)} ${gate.starved ? 'STARVED' : gate.ok ? 'PASS   ' : 'FAIL   '}  ${gate.detail}`);
  console.log(`[mp-soak] snapshots ${stats.snapshots} (keyframes ${stats.keyframes}), events ${stats.events}, egress ${egress.toFixed(1)} KB/s per client, ingress ${(stats.bytesIn / clientCount / durationS / 1024).toFixed(1)} KB/s per client`);
  console.log(`[mp-soak] lag compensation: ${stats.lagComp.rewoundShots} rewound shots, reticle mismatch removed mean ${stats.lagComp.mismatchMeanM.toFixed(2)} m max ${stats.lagComp.mismatchMaxM.toFixed(2)} m; rewind ${quantile(final.clients.map((c) => c.rewindTicks), 0.5)} ticks median, buffer ${quantile(final.clients.map((c) => c.bufferTicks), 0.5)} ticks median, margin ${quantile(final.clients.map((c) => c.inputMargin ?? 0), 0.5)}`);
  const errorSummary = new Map();
  for (const client of clients) for (const error of client.errors) errorSummary.set(error, (errorSummary.get(error) || 0) + 1);
  if (errorSummary.size) console.log(`[mp-soak] client errors: ${[...errorSummary].map(([k, v]) => `${k}x${v}`).join(' ')}`);

  let tickCostOk = true;
  if (runTickCost) {
    console.log('\n[mp-soak] tick cost with 28 bots on the heaviest maps (server/match/tickCost.selftest.mjs):');
    const child = spawn(process.execPath, [fileURLToPath(new URL('../server/match/tickCost.selftest.mjs', import.meta.url))], { stdio: 'inherit' });
    const code = await new Promise((resolve) => child.on('close', resolve));
    tickCostOk = code === 0;
    console.log(`[mp-soak] tick cost receipt exit=${code}`);
  }

  for (const client of clients) { try { client.socket.close(); } catch { /* closing */ } }
  await server.close();
  const failed = gates.filter((gate) => !gate.ok);
  if (failed.length || !tickCostOk) {
    console.log(`[mp-soak] FAILED: ${failed.map((gate) => gate.name).join(', ')}${tickCostOk ? '' : ', tick cost'}`);
    process.exit(1);
  }
  // (267) a gate the machine starved is neither a pass nor a failure: the STARVED verdict (tools/selftest-verdict.mjs)
  const starvedGates = gates.filter((gate) => gate.starved);
  if (starvedGates.length) {
    console.log(`[mp-soak] STARVED: ${starvedGates.map((gate) => gate.name).join(', ')} (the machine withheld what they judge; no gate failed)`);
    process.exit(SELFTEST_STARVED_EXIT);
  }
  console.log('[mp-soak] all gates passed');
  process.exit(0);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
