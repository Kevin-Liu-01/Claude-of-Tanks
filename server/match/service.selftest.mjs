import assert from 'node:assert/strict';
import { WebSocket } from 'ws';
import { CLOSE_REASON, MESSAGE_TYPE, NO_TICK, PROTOCOL_VERSION, SNAPSHOT_HZ, TICK_HZ } from '../../src/mp/wire/constants.ts';
import { applySnapshotPacket, decodeMessage, encodeMessage } from '../../src/mp/wire/codec.ts';
import { createServiceRooms } from './serviceRooms.ts';
import { silentLogger } from './log.ts';
import { createMatchService } from './service.ts';
import { signSeatToken } from './seatToken.ts';
import { holdsWithin, watchdog } from '../../tools/receipt-wait.mjs';
import { matchRulesetFor } from '../../src/sim/matchRuleset.ts';

const secret = 'service-selftest-secret-0123456789';
const service = await createMatchService({ host: '127.0.0.1', port: 0, allowedOrigins: ['https://tanks.example'], seatSecret: secret, log: silentLogger, maxActors: 4 });
const rooms = createServiceRooms({ service, seatSecret: secret });
const room = rooms.createRoom({
  ruleset: matchRulesetFor('standard'), roomId: 'svc-room', mapId: 'verdant', seed: 11, countdownS: 0, world: 'terrain',
  seats: [
    { playerId: 'alice', name: 'Alice', team: 'alpha', specId: 'm1a1_abrams_hc' },
    { playerId: 'bob', name: 'Bob', team: 'bravo', specId: 't90am' },
    { playerId: 'eve', name: 'Eve', team: 'spectator', specId: '' },
  ],
  bots: [{ playerId: 'bot-1', name: 'Bot', team: 'alpha', specId: 'leo2_improved' }],
});
assert.equal(service.actors.size, 1);

/** Open a real socket, send one HELLO, collect decoded frames until closed or timeout. */
function connect({ origin = 'https://tanks.example', token, firstFrame = null, text = null } = {}) {
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(service.url, { origin, headers: origin ? { origin } : {} });
    socket.binaryType = 'nodebuffer';
    const result = { socket, messages: [], closeCode: null, closeReason: null, error: null, frames: [], history: new Map(), missing: 0, welcome: null };
    socket.on('error', (error) => { result.error = error; resolve(result); });
    socket.on('open', () => {
      if (text != null) socket.send(text);
      else if (firstFrame) socket.send(firstFrame);
      else socket.send(encodeMessage({ type: MESSAGE_TYPE.HELLO, protocolVersion: PROTOCOL_VERSION, capabilities: 1, token, clientBuild: 'service-selftest' }));
      resolve(result);
    });
    socket.on('message', (raw, isBinary) => {
      if (!isBinary) return;
      const decoded = decodeMessage(new Uint8Array(raw), { resolveBaseline: (tick) => result.history.get(tick) ?? null });
      assert.ok(decoded.ok, `client decodes server frames (${decoded.ok ? '' : decoded.error.code})`);
      result.messages.push(decoded.message);
      if (decoded.message.type === MESSAGE_TYPE.WELCOME) result.welcome = decoded.message;
      if (decoded.message.type === MESSAGE_TYPE.SNAPSHOT) {
        try {
          const frame = applySnapshotPacket(decoded.message, decoded.message.keyframe ? null : result.history.get(decoded.message.baseTick) ?? null);
          result.frames.push(frame);
          result.history.set(frame.tick, frame);
          socket.send(encodeMessage({ type: MESSAGE_TYPE.SNAPSHOT_ACK, tick: frame.tick }));
        } catch (error) {
          if (error?.code === 'missing_baseline') result.missing++; else throw error;
        }
      }
    });
    socket.on('close', (code, reason) => { result.closeCode = code; result.closeReason = String(reason); });
    // (arch-38) the connect's limit counts the time this receipt had (tools/receipt-wait.mjs; STARVED past its wall cap)
    const guard = watchdog(5000, () => reject(new Error('connect timeout')), { checkMs: 50, onStarved: reject });
    socket.once('open', () => guard.stop());
    socket.once('error', () => guard.stop());
  });
}
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const closeOf = (result) => result.messages.find((message) => message.type === MESSAGE_TYPE.CLOSE) ?? null;
// (266, main's reds: under a loaded suite the server's fixed-step loop dropped ticks and this process read its sockets
// late, so fixed sleeps ended before the stream, the pong, the drive or a CLOSE had arrived) every check waits for the
// event it reads, capped at 15 s, and the snapshot cadence is judged in the server's own ticks.
// (arch-38) bounded by the time this receipt had, not by wall time (tools/receipt-wait.mjs)
const until = (done, capMs = 15_000) => holdsWithin(done, capMs, { pollMs: 10 });
const deltasOf = (result) => result.messages.filter((m) => m.type === MESSAGE_TYPE.SNAPSHOT && !m.keyframe).length;

// A seated player and a spectator over real sockets: welcome, 30 Hz snapshots, acks, deltas, pong, healthz/metrics.
const alice = await connect({ token: room.tokens.get('alice') });
const eve = await connect({ token: room.tokens.get('eve') });
await until(() => alice.frames.length >= 22 && deltasOf(alice) >= 20 && eve.frames.length >= 22);
assert.ok(alice.welcome && alice.welcome.entityId === 1 && alice.welcome.roomId === 'svc-room', 'alice is welcomed into her seat');
assert.ok(eve.welcome && eve.welcome.entityId === 0, 'eve spectates');
// (2026-10-16, the MP stream: integ/226 triage; 266) the cadence is judged in the server's ticks, which a loaded machine
// drops in stalls but never re-times: alice's snapshots ride the published ticks (every TICK_HZ / SNAPSHOT_HZ), in order,
// and hold v1's 0.85 floor of the snapshots published from her first to her last.
{
  const every = TICK_HZ / SNAPSHOT_HZ, ticks = alice.frames.map((frame) => frame.tick);
  const published = (ticks.at(-1) - ticks[0]) / every + 1;
  assert.ok(ticks.every((tick, index) => tick % every === 0 && (index === 0 || tick > ticks[index - 1])),
    `alice's snapshots ride every ${every}th tick, in order`);
  assert.ok(ticks.length >= Math.floor(published * 0.85) && ticks.length <= published,
    `alice received ${ticks.length} of the ${published} snapshots published over ticks ${ticks[0]}-${ticks.at(-1)} at ${SNAPSHOT_HZ} Hz`);
}
assert.equal(alice.missing, 0);
assert.ok(deltasOf(alice) >= 20, 'acknowledged baselines turn snapshots into deltas');
alice.socket.send(encodeMessage({ type: MESSAGE_TYPE.PING, clientTimeMs: 4321, snapshotAckTick: NO_TICK }));
// a real client streams controls every tick; a single frame would be released by the 500 ms lease
const drive = setInterval(() => {
  if (alice.socket.readyState !== alice.socket.OPEN) return;
  const controls = [];
  for (let n = 0; n < 3; n++) controls.push({ throttle: 127, steer: 0, flags: 0, aimYaw: 0, aimPitch: 0, aimDistance: 4000, shellSlot: 0, fireSeq: 0, actionSeq: 0, actionBits: 0 });
  alice.socket.send(encodeMessage({ type: MESSAGE_TYPE.INPUT, clientTick: room.actor.tick + 2, snapshotAckTick: NO_TICK, interpDelayMs: 80, controls }));
}, 1000 / 60);
await until(() => alice.messages.some((m) => m.type === MESSAGE_TYPE.PONG && m.clientTimeMs === 4321)
  && room.actor.authority.entityById.get('alice').state.speed > 0.5);
clearInterval(drive);
assert.ok(alice.messages.some((m) => m.type === MESSAGE_TYPE.PONG && m.clientTimeMs === 4321), 'ping answered');
assert.ok(room.actor.authority.entityById.get('alice').state.speed > 0.5, 'input over the socket drives the tank');
const health = await (await fetch(`http://127.0.0.1:${service.address.port}/healthz`)).json();
assert.equal(health.ok, true);
assert.equal(health.actors, 1);
assert.equal(health.clients, 2);
const publicMetrics = await (await fetch(`http://127.0.0.1:${service.address.port}/metrics`)).json();
assert.ok(publicMetrics.service && !('actors' in publicMetrics), 'bearer-less /metrics carries no per-room stats (room codes are join gates)');
const metrics = await (await fetch(`http://127.0.0.1:${service.address.port}/metrics`, { headers: { authorization: `Bearer ${secret}` } })).json();
assert.equal(metrics.actors.length, 1);
assert.ok(metrics.actors[0].tickMs.p95 >= 0 && metrics.service.rssMb > 0 && metrics.actors[0].snapshots > 40);
assert.equal((await fetch(`http://127.0.0.1:${service.address.port}/nope`)).status, 404);
console.log(`service.selftest: real sockets welcomed, ${alice.frames.length} snapshots in ~2 s, deltas after acks, pong, healthz/metrics ok`);

// Admission failures answer with typed CLOSE frames, never a hang.
const badToken = await connect({ token: 'not.a.token' });
await until(() => closeOf(badToken) && badToken.closeCode !== null);
assert.equal(closeOf(badToken)?.reason, CLOSE_REASON.BAD_TOKEN);
assert.ok(badToken.closeCode === 1000, 'the socket is closed cleanly after CLOSE');
const expiredToken = signSeatToken(secret, { ...room.claims.get('bob'), iat: Date.now() - 20_000, exp: Date.now() - 10_000 });
const expired = await connect({ token: expiredToken });
await until(() => closeOf(expired));
assert.equal(closeOf(expired)?.reason, CLOSE_REASON.TOKEN_EXPIRED);
const otherRoom = signSeatToken(secret, { ...room.claims.get('bob'), roomId: 'no-such-room' });
const unknown = await connect({ token: otherRoom });
await until(() => closeOf(unknown));
assert.equal(closeOf(unknown)?.reason, CLOSE_REASON.ROOM_UNKNOWN);
const notHello = await connect({ firstFrame: encodeMessage({ type: MESSAGE_TYPE.PING, clientTimeMs: 1, snapshotAckTick: NO_TICK }) });
await until(() => closeOf(notHello));
assert.equal(closeOf(notHello)?.reason, CLOSE_REASON.HELLO_REQUIRED);
const textFrame = await connect({ text: 'hello?' });
await until(() => closeOf(textFrame));
assert.equal(closeOf(textFrame)?.reason, CLOSE_REASON.MALFORMED);
const wrongOrigin = await connect({ origin: 'https://evil.example', token: room.tokens.get('bob') });
await until(() => wrongOrigin.error || wrongOrigin.closeCode);
assert.ok(wrongOrigin.error || wrongOrigin.closeCode, 'a foreign origin never completes the upgrade');
assert.equal(wrongOrigin.welcome, null);
const noOrigin = await connect({ origin: null, token: room.tokens.get('bob') });
await until(() => noOrigin.error || noOrigin.closeCode !== null);
assert.equal(noOrigin.welcome, null, 'a missing origin is refused while an allowlist is configured');
assert.ok(service.stats().rejectedHellos >= 4 && service.stats().rejectedUpgrades >= 2, JSON.stringify(service.stats()));
console.log('service.selftest: bad, expired and foreign-room tokens, non-hello and text first frames, foreign origins all rejected with typed reasons');

// A reconnecting seat replaces the earlier socket; a departed seat leaves the match running.
const bob = await connect({ token: room.tokens.get('bob') });
await until(() => bob.welcome);
assert.ok(bob.welcome && bob.welcome.entityId === 2);
const bobAgain = await connect({ token: rooms.issueToken(room, 'bob') });
await until(() => closeOf(bob) && bobAgain.welcome);
assert.equal(closeOf(bob)?.reason, CLOSE_REASON.REPLACED);
assert.ok(bobAgain.welcome, 'the replacement is welcomed');
bobAgain.socket.send(encodeMessage({ type: MESSAGE_TYPE.LEAVE, reason: CLOSE_REASON.CLIENT_LEAVE }));
await until(() => closeOf(bobAgain));
assert.equal(closeOf(bobAgain)?.reason, CLOSE_REASON.CLIENT_LEAVE);
const tickBefore = room.actor.tick;
await until(() => room.actor.tick > tickBefore + 10 && alice.frames.at(-1).tick > tickBefore);
assert.ok(room.actor.tick > tickBefore + 10, 'the match keeps ticking after departures');
assert.ok(alice.frames.at(-1).tick > tickBefore, 'alice still receives snapshots');
console.log('service.selftest: seat replacement and leave over sockets; the match runs on');

// The admin room API: bearer-guarded create / inspect / delete, the hook the room service will call.
{
  const base = `http://127.0.0.1:${service.address.port}`;
  const auth = { authorization: `Bearer ${secret}`, 'content-type': 'application/json' };
  const body = JSON.stringify({ mapId: 'verdant', seed: 5, countdownS: 0, world: 'terrain', seats: [
    { playerId: 'carol', name: 'Carol', team: 'alpha', specId: 'm1a1_abrams_hc' }, { playerId: 'dan', name: 'Dan', team: 'bravo', specId: 't90am' },
  ], bots: [{ playerId: 'bot-x', name: 'X', team: 'bravo', specId: 'leo2_improved' }] });
  assert.equal((await fetch(`${base}/rooms`, { method: 'POST', body, headers: { 'content-type': 'application/json' } })).status, 401, 'no bearer, no room');
  assert.equal((await fetch(`${base}/rooms`, { method: 'POST', body, headers: { ...auth, authorization: 'Bearer wrong-secret-0123456789' } })).status, 401);
  const bad = await fetch(`${base}/rooms`, { method: 'POST', body: JSON.stringify({ mapId: 'verdant', seats: [{ team: 'red' }] }), headers: auth });
  assert.equal(bad.status, 400);
  const created = await fetch(`${base}/rooms`, { method: 'POST', body, headers: auth });
  assert.equal(created.status, 201);
  const room2 = await created.json();
  assert.ok(room2.roomId && room2.tokens.carol && room2.tokens.dan && room2.url === service.url);
  assert.equal(room2.stats.bots, 1);
  const carol = await connect({ token: room2.tokens.carol });
  await until(() => carol.welcome);
  assert.ok(carol.welcome && carol.welcome.roomId === room2.roomId, 'a token from the admin API admits its seat');
  const inspected = await (await fetch(`${base}/rooms/${room2.roomId}`, { headers: auth })).json();
  assert.equal(inspected.stats.clients, 1);
  assert.equal(inspected.clients[0].playerId, 'carol');
  assert.equal((await fetch(`${base}/rooms/${room2.roomId}`)).status, 401);
  assert.equal((await fetch(`${base}/rooms/nope`, { headers: auth })).status, 404);
  const gcMetrics = await (await fetch(`${base}/metrics?gc=1`, { headers: auth })).json();
  assert.equal(gcMetrics.actors.length, 2);
  assert.equal((await fetch(`${base}/rooms/${room2.roomId}`, { method: 'DELETE', headers: auth })).status, 200);
  await until(() => closeOf(carol));
  assert.equal(closeOf(carol)?.reason, CLOSE_REASON.ROOM_CLOSED, 'deleting the room closes its clients');
  assert.equal((await fetch(`${base}/rooms/${room2.roomId}`, { method: 'DELETE', headers: auth })).status, 404);
  console.log('service.selftest: admin room API creates, inspects and deletes rooms behind the bearer secret');
}

// Capacity and duplicate rooms are refused; drain closes every client with SERVER_DRAIN and stops the listeners.
assert.throws(() => rooms.createRoom({ ruleset: matchRulesetFor('standard'), roomId: 'svc-room', mapId: 'verdant', seats: [{ playerId: 'x', name: 'x', team: 'alpha', specId: 'm1a1_abrams_hc' }], world: 'terrain' }), /already has a match/);
for (let index = 0; index < 3; index++) {
  rooms.createRoom({ ruleset: matchRulesetFor('standard'), roomId: `filler-${index}`, mapId: 'verdant', seats: [{ playerId: 'f', name: 'f', team: 'alpha', specId: 'm1a1_abrams_hc' }], world: 'terrain' });
}
assert.throws(() => rooms.createRoom({ ruleset: matchRulesetFor('standard'), roomId: 'one-too-many', mapId: 'verdant', seats: [{ playerId: 'f', name: 'f', team: 'alpha', specId: 'm1a1_abrams_hc' }], world: 'terrain' }), /full/);
await service.close();
await until(() => closeOf(alice) && closeOf(eve) && alice.closeCode != null && eve.closeCode != null);
assert.equal(closeOf(alice)?.reason, CLOSE_REASON.SERVER_DRAIN);
assert.equal(closeOf(eve)?.reason, CLOSE_REASON.SERVER_DRAIN);
assert.ok(alice.closeCode != null && eve.closeCode != null, 'sockets are closed after the drain');
assert.equal(service.draining, true);
assert.equal(room.actor.stopped, true);
await assert.rejects(fetch(`http://127.0.0.1:${service.address.port}/healthz`), 'the listener is gone');
console.log('service.selftest: capacity enforced, drain closed every client with SERVER_DRAIN and released the port');
