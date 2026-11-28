// reconnectBackoff.selftest.mjs — every reconnecting socket keeps one schedule (src/reconnectBackoff.ts, T-mp-3): the
// multiplayer WebSocket transport and the phone pad's pairing link and lobby, each driven through a drop after drop on
// a fake socket and clock, retry inside the same jitter bands (retries 1-8), stop growing at 8 s and give up 60 s after
// the drop. The multiplayer policy's values are pinned (it must not move), and no hand-rolled backoff is left in the
// pad or src/mp (a planted copy is caught). First-party tooling: Kevin B. Liu.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { DEFAULT_RECONNECT, createReconnectSchedule, reconnectDelayMs } from './reconnectBackoff.ts';
import { WebSocketTransport } from './mp/transport/webSocketTransport.ts';
import { createPadLink } from './pad/padLink.ts';
import { startPadLobby } from './pad/padLobby.ts';
import { parseModule } from '../tools/static-import-closure.mjs';

const root = resolve(import.meta.dirname, '..');

// 1. The multiplayer policy does not move.
assert.deepEqual({ ...DEFAULT_RECONNECT }, { initialDelayMs: 250, maxDelayMs: 8_000, factor: 2, jitterFraction: 0.2, windowMs: 60_000, attemptTimeoutMs: 8_000 });
assert.ok(Object.isFrozen(DEFAULT_RECONNECT));

// 2. The bands: retry n waits nominal(n) = min(8 s, 250 ms * 2^(n-1)), ±20 %.
const RETRIES = 8;
const nominal = (n) => Math.min(8_000, 250 * 2 ** (n - 1));
const band = (n) => [Math.round(nominal(n) * 0.8), Math.round(nominal(n) * 1.2)];
const DRAWS = [0, 0.5, 0.999999];
for (let n = 1; n <= RETRIES; n++) {
  for (const draw of DRAWS) {
    const delay = reconnectDelayMs(DEFAULT_RECONNECT, n, draw);
    assert.ok(delay >= band(n)[0] && delay <= band(n)[1], `retry ${n} at draw ${draw}: ${delay} ms in [${band(n)}]`);
  }
}
assert.equal(reconnectDelayMs(DEFAULT_RECONNECT, 1, 0), 200);
assert.equal(reconnectDelayMs(DEFAULT_RECONNECT, 1, 0.999999), 300, 'the first retry is never later than 300 ms (the pad waited 500 ms before 280)');
assert.equal(reconnectDelayMs(DEFAULT_RECONNECT, 12, 0.5), 8_000, 'the delay stops growing at 8 s');

/** The schedule a loop keeps, read as [delay...] for RETRIES drops, then whether it gives up 60 s after the first. */
function expected(draw) {
  return Array.from({ length: RETRIES }, (_, index) => reconnectDelayMs(DEFAULT_RECONNECT, index + 1, draw));
}
{
  let nowMs = 5_000;
  const schedule = createReconnectSchedule(DEFAULT_RECONNECT, { now: () => nowMs, random: () => 0 });
  assert.deepEqual(Array.from({ length: RETRIES }, () => schedule.next()), expected(0));
  nowMs += 59_999;
  assert.equal(typeof schedule.next(), 'number', 'still inside the window at 59.999 s');
  nowMs += 1;
  assert.equal(schedule.next(), null, 'gives up 60 s after the drop');
  schedule.reset();
  assert.equal(schedule.next(), 200, 'an open starts again from retry 1');
}

// 3. The three loops on fake sockets: same delays, same give-up.
class FakeSocket {
  constructor(url) { this.url = url; this.readyState = 0; this.binaryType = 'blob'; this.bufferedAmount = 0; this.listeners = new Map(); FakeSocket.all.push(this); }
  static all = [];
  addEventListener(type, listener) { if (!this.listeners.has(type)) this.listeners.set(type, new Set()); this.listeners.get(type).add(listener); }
  removeEventListener(type, listener) { this.listeners.get(type)?.delete(listener); }
  send() {}
  close() { this.readyState = 3; }
  drop() { this.readyState = 3; for (const listener of [...(this.listeners.get('close') ?? [])]) listener({ code: 1006, reason: '' }); }
}
const latest = () => FakeSocket.all.at(-1);

/** Run a pad loop with setTimeout captured: drop RETRIES times, firing each retry, then drop 60 s later. */
function padSchedule(start, draw) {
  const realSetTimeout = globalThis.setTimeout;
  const timers = [];
  globalThis.setTimeout = (callback, ms) => { timers.push({ callback, ms }); return timers.length; };
  let nowMs = 1_000;
  const result = { delays: [], gaveUp: false };
  try {
    const loop = start({ createSocket: (url) => new FakeSocket(url), now: () => nowMs, random: () => draw });
    for (let n = 0; n < RETRIES; n++) {
      const before = timers.length;
      latest().drop();
      const scheduled = timers.slice(before);
      assert.equal(scheduled.length, 1, 'one retry per drop');
      result.delays.push(scheduled[0].ms);
      scheduled[0].callback();
    }
    nowMs += 60_000;
    const before = timers.length;
    latest().drop();
    result.gaveUp = timers.length === before && loop.gaveUp();
    loop.stop();
  } finally { globalThis.setTimeout = realSetTimeout; }
  return result;
}
const padLinkLoop = (seams) => {
  let state = null;
  const link = createPadLink({ role: 'desktop', serviceUrl: 'ws://pad.test', resume: { code: 'ABCD', token: 'resume-token' }, onState: (next) => { state = next; }, ...seams });
  return { gaveUp: () => state?.kind === 'ended' && state.reason === 'unreachable', stop: () => link.dispose() };
};
const padLobbyLoop = (seams) => {
  const lobby = startPadLobby('ws://pad.test', { seat: () => ({}) }, { resume: { code: 'ABCD', token: 'resume-token' }, ...seams });
  return { gaveUp: () => lobby.view.state === 'ended' && lobby.view.reason === 'unreachable', stop: () => {} };
};

function transportSchedule(draw) {
  let nowMs = 1_000;
  const timers = new Map();
  let serial = 0;
  const advance = (ms) => {
    const target = nowMs + ms;
    for (;;) {
      const due = [...timers.entries()].filter(([, timer]) => timer.due <= target).sort((a, b) => a[1].due - b[1].due)[0];
      if (!due) break;
      timers.delete(due[0]); nowMs = Math.max(nowMs, due[1].due); due[1].callback();
    }
    nowMs = target;
  };
  const transport = new WebSocketTransport({
    url: 'wss://match.test/room/abc', resumeToken: 'seat-token', createSocket: (url) => new FakeSocket(url),
    clock: () => nowMs, setTimer: (callback, ms) => { timers.set(++serial, { due: nowMs + ms, callback }); return serial; },
    clearTimer: (handle) => timers.delete(handle), random: () => draw,
  });
  const changes = [];
  transport.onState((change) => changes.push(change));
  transport.open();
  latest().readyState = 1;
  for (const listener of [...(latest().listeners.get('open') ?? [])]) listener({});
  const delays = [];
  const lostAt = nowMs;
  for (let n = 0; n < RETRIES; n++) {
    latest().drop();
    const change = changes.at(-1);
    assert.equal(change.state ?? transport.state, 'reconnecting');
    delays.push(change.retryDelayMs);
    advance(change.retryDelayMs);
  }
  advance(lostAt + 60_000 - nowMs);
  // at the window the transport is either connecting (the drop ends it) or waiting on a retry (whose timer ends it)
  latest().drop();
  advance(DEFAULT_RECONNECT.maxDelayMs * 1.2 + 1);
  const last = changes.at(-1);
  return { delays, gaveUp: transport.state === 'closed' && last?.reason === 'exhausted' };
}

for (const draw of DRAWS) {
  const want = expected(draw);
  const link = padSchedule(padLinkLoop, draw);
  const lobby = padSchedule(padLobbyLoop, draw);
  const wire = transportSchedule(draw);
  assert.deepEqual(link.delays, want, `pad link retries at draw ${draw}`);
  assert.deepEqual(lobby.delays, want, `pad lobby retries at draw ${draw}`);
  assert.deepEqual(wire.delays, want, `multiplayer transport retries at draw ${draw}`);
  assert.deepEqual({ link: link.gaveUp, lobby: lobby.gaveUp, wire: wire.gaveUp }, { link: true, lobby: true, wire: true }, 'each gives up 60 s after the drop');
}

// 4. No hand-rolled backoff in the pad or src/mp outside the leaf: a delay grown by a factor or a power.
const GROWN_NAME = /(?:delay|backoff|wait)/i;
function handRolledBackoffs(source, file) {
  const found = [];
  const visit = (node) => {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) { for (const child of node) visit(child); return; }
    const target = node.type === 'AssignmentExpression' ? node.left : node.type === 'VariableDeclarator' ? node.id : null;
    const value = node.type === 'AssignmentExpression' ? node.right : node.type === 'VariableDeclarator' ? node.init : null;
    const name = target?.type === 'Identifier' ? target.name : target?.type === 'MemberExpression' ? target.property?.name : null;
    if (name && GROWN_NAME.test(name) && value) {
      let grows = node.type === 'AssignmentExpression' && (node.operator === '*=' || node.operator === '**=');
      const scan = (inner) => {
        if (!inner || typeof inner !== 'object' || grows) return;
        if (Array.isArray(inner)) { for (const child of inner) scan(child); return; }
        // a power, or the delay itself times a factor (x = x * 2, x = Math.min(cap, x * 2)): a jitter or interval that is
        // merely scaled (target = min + 2 * jitter) does not grow from attempt to attempt
        const factorOf = (a, b) => b?.type === 'Literal' && b.value >= 1.5 && b.value <= 4
          && (a?.type === 'Identifier' ? a.name : a?.type === 'MemberExpression' ? a.property?.name : null) === name;
        if (inner.type === 'BinaryExpression' && (inner.operator === '**'
          || (inner.operator === '*' && (factorOf(inner.left, inner.right) || factorOf(inner.right, inner.left))))) grows = true;
        for (const key of Object.keys(inner)) if (key !== 'parent' && inner[key] && typeof inner[key] === 'object') scan(inner[key]);
      };
      scan(value);
      if (grows) found.push(`${file}:${source.slice(0, node.start).split('\n').length} ${name}`);
    }
    for (const key of Object.keys(node)) if (key !== 'parent' && node[key] && typeof node[key] === 'object') visit(node[key]);
  };
  visit(parseModule(source, file));
  return found;
}
const scanned = execFileSync('git', ['ls-files', 'src/pad', 'src/mp'], { cwd: root, encoding: 'utf8' }).split('\n')
  .filter((file) => /\.(?:[cm]?[jt]s)$/.test(file) && !/\.(?:selftest|test-support)\./.test(file));
const backoffs = scanned.flatMap((file) => handRolledBackoffs(readFileSync(resolve(root, file), 'utf8'), file));
assert.deepEqual(backoffs, [], 'reconnect delays come from src/reconnectBackoff.ts, not a hand-rolled doubling');
const planted = "let reconnectDelay = 500;\nfunction onClose() { reconnectDelay = Math.min(8_000, reconnectDelay * 2); }\n";
assert.deepEqual(handRolledBackoffs(planted, 'src/pad/planted.ts'), ['src/pad/planted.ts:2 reconnectDelay'], 'the census catches the old pad doubling');
assert.deepEqual(handRolledBackoffs('let waitMs = 250;\nwaitMs *= 2;\n', 'src/mp/planted.ts'), ['src/mp/planted.ts:2 waitMs']);
assert.deepEqual(handRolledBackoffs('this.targetDelayMs = Math.min(this.maxDelayMs, this.minDelayMs + 2 * this.jitterMs);\n', 'src/mp/planted.ts'), [], 'a scaled jitter is not a backoff');
assert.deepEqual(handRolledBackoffs('const retryDelay = 250 * 2 ** attempt;\n', 'src/pad/planted.ts'), ['src/pad/planted.ts:1 retryDelay']);

console.log(`reconnectBackoff.selftest: the multiplayer transport, the pad link and the pad lobby retry on one schedule `
  + `(${RETRIES} retries x ${DRAWS.length} draws inside ±20 % bands, 8 s cap, give-up at 60 s); policy pinned; `
  + `${scanned.length} pad and multiplayer modules hold no hand-rolled backoff; planted doublings caught`);
