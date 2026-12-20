// protocolRefusal.selftest.mjs — a handshake refused for its PROTOCOL_VERSION reads as a version refusal on every build (279). Copyright (c) 2026 Kevin B. Liu.
//
// 279 bumped PROTOCOL_VERSION 17 -> 18. A 278 tab joining a 279 host was closed with the free-form detail `server 18`:
// 278's client maps a PROTOCOL_VERSION close's detail only through matchRefusalCodeOf (the codes build_mismatch,
// build_host_older, build_host_newer and their English words, exact), so the lobby showed "server 18" raw, the round failed
// as entry_failed with a telemetry error row, and Rejoin was offered (refused again), with no Refresh banner. A protocol
// refusal worded for the refusing build only: the same class the other way round (a client's own WELCOME check,
// `server protocol N`), and a 279 tab refused by a still-live 278 host (`server 17`).
//   [1] the authority: a HELLO at PROTOCOL_VERSION - 1 or + 1 is closed as PROTOCOL_VERSION with the code itself,
//       build_host_newer for the older joiner and build_host_older for the newer: the exact strings 278's
//       matchRefusalCodeOf matches, and the VERSION_REFUSAL_CODES its lobby turns into the banner;
//   [2] the client: matchRefusalCodeOf maps the legacy details `server <N>` and `server protocol <N>` by N against its
//       own PROTOCOL_VERSION, and anything else still falls through as null;
//   [3] end to end on a MatchClient: a host's legacy `server <N>` CLOSE and a WELCOME of another protocol both end the
//       join with the refusal's words (the lobby reads them back as the code), never the raw text.
// Controls (reverted halves): the actor's old `server ${PROTOCOL_VERSION}` detail fails [1]; the parser without the
// legacy branch fails [2] and [3].
import assert from 'node:assert/strict';
import { Vector3 } from 'three';
import { createMatchActor } from '../../../server/match/matchActor.ts';
import { createLoopbackLink } from '../../../server/match/link.ts';
import { createLoopbackPair } from '../transport/index.ts';
import { CLOSE_REASON, MESSAGE_TYPE, NO_ENTITY, NO_SEAT, PROTOCOL_VERSION, TEAM, TICK_HZ, WIRE_VERSION } from '../wire/index.ts';
import { decodeMessage, encodeMessage } from '../wire/codec.ts';
import { matchRefusalCodeOf, matchRefusalMessage } from '../wire/matchBuild.ts';
import { MatchClient } from './index.ts';
import { ensureAuthorityFleet } from '../../vehicles/authorityFleet.ts';
import { matchRulesetFor } from '../../sim/matchRuleset.ts';

/** The three codes 278 (b6c100411f) parses: src/mp/wire/matchBuild.ts matchRefusalCodeOf compares the detail to them exactly. */
const CODES_278 = ['build_mismatch', 'build_host_older', 'build_host_newer'];

console.log('[1] the authority refuses another protocol with a version refusal code');
{
  await ensureAuthorityFleet(['m1a1_abrams_hc']);
  const world = { mapId: 'verdant', heightField: { getHeightAt: () => 0, getGroundType: () => 'hard', getNormalAt: () => new Vector3(0, 1, 0) }, getObstacles: () => [] };
  const actor = createMatchActor({ ruleset: matchRulesetFor('standard'), roomId: 'protocol-refusal', mapId: 'verdant', seed: 5, world, countdownS: 0, autoStart: false, now: () => 0,
    schedule: () => () => {}, seats: [{ seat: 0, playerId: 'p1', name: 'One', team: 'alpha', specId: 'm1a1_abrams_hc' }], bots: [] });
  const claims = { v: 1, roomId: 'protocol-refusal', seat: 0, playerId: 'p1', name: 'p1', team: 'alpha', specId: 'm1a1_abrams_hc', iat: 0, exp: 1 };
  for (const [joiner, code] of [[PROTOCOL_VERSION - 1, 'build_host_newer'], [PROTOCOL_VERSION + 1, 'build_host_older']]) {
    const link = createLoopbackLink(`joiner-${joiner}`);
    let closed = null;
    link.client.onMessage((bytes) => { const decoded = decodeMessage(bytes); if (decoded.ok && decoded.message.type === MESSAGE_TYPE.CLOSE) closed ??= decoded.message; });
    link.client.onClose((reason, detail) => { closed ??= { reason, detail }; });
    const hello = { type: MESSAGE_TYPE.HELLO, protocolVersion: joiner, capabilities: 1, token: 't', clientBuild: 'selftest' };
    assert.equal(actor.attach(link.server, hello, claims), false, `a HELLO at protocol ${joiner} is not attached`);
    await new Promise((resolve) => setImmediate(resolve));
    assert.ok(closed, `protocol ${joiner}: the link is closed`);
    assert.equal(closed.reason, CLOSE_REASON.PROTOCOL_VERSION, `protocol ${joiner}: as the protocol-version close`);
    assert.equal(closed.detail, code, `protocol ${joiner} against this host's ${PROTOCOL_VERSION}: the detail is ${code} (was "${closed.detail}")`);
    assert.ok(CODES_278.includes(closed.detail), `protocol ${joiner}: a code 278's matchRefusalCodeOf reads`);
    assert.equal(matchRefusalCodeOf(closed.detail), code, 'and this build reads it back');
  }
  actor.stop();
  console.log(`  ok  protocol ${PROTOCOL_VERSION - 1} -> build_host_newer, ${PROTOCOL_VERSION + 1} -> build_host_older`);
}

console.log('[2] the client reads the legacy details of a protocol refusal');
{
  const cases = [
    [`server ${PROTOCOL_VERSION - 1}`, 'build_host_older'],
    [`server ${PROTOCOL_VERSION + 1}`, 'build_host_newer'],
    [`server protocol ${PROTOCOL_VERSION - 1}`, 'build_host_older'],
    [`server protocol ${PROTOCOL_VERSION + 1}`, 'build_host_newer'],
    [` server 6 `, 'build_host_older'],
  ];
  for (const [detail, code] of cases) assert.equal(matchRefusalCodeOf(detail), code, `"${detail}" against this build's ${PROTOCOL_VERSION}: ${code}`);
  for (const other of [`server ${PROTOCOL_VERSION}`, `server protocol ${PROTOCOL_VERSION}`, 'server', 'server x', 'servers 17', 'server 17 rooms',
    'server protocol', 'bad token', 'first frame must be hello', '', null, 'build_other']) {
    assert.equal(matchRefusalCodeOf(other), null, `"${other}" falls through unchanged`);
  }
  for (const code of CODES_278) assert.equal(matchRefusalCodeOf(code), code, `${code} still reads as itself`);
  console.log(`  ok  ${cases.length} legacy details mapped; this build's own number and unknown text fall through`);
}

console.log('[3] a MatchClient ends a protocol refusal with the refusal\'s words');
{
  const NEUTRAL = () => ({ throttle: 0, steer: 0, brake: false, fire: false, aimLocked: false, aimYaw: 0, aimPitch: 0, aimDistance: 300, shellSlot: 0, actionPresses: 0 });
  /** A host that answers the client's HELLO with `reply` (a message, encoded on this build's wire). */
  const join = (reply) => {
    let nowMs = 10_000;
    const clock = () => nowMs;
    const pair = createLoopbackPair({ clock, clientToServer: { latencyMs: 20 }, serverToClient: { latencyMs: 20 } });
    pair.server.onFrame((frame) => {
      const decoded = decodeMessage(frame);
      if (decoded.ok && decoded.message.type === MESSAGE_TYPE.HELLO) pair.server.send(encodeMessage(reply));
    });
    pair.server.open();
    const client = new MatchClient({ transport: pair.client, token: 'tok-1', clock, controls: NEUTRAL, prediction: null });
    const phases = [];
    client.onPhase((phase, detail) => phases.push({ phase, detail }));
    client.connect();
    for (let t = 0; t < 3000 && !phases.some((p) => p.phase === 'closed'); t += 5) { nowMs += 5; pair.pump(nowMs); client.update?.(nowMs); }
    const closed = phases.find((p) => p.phase === 'closed');
    client.dispose?.();
    return { closed, reason: client.lastCloseReason };
  };
  const welcome = (protocolVersion) => ({ type: MESSAGE_TYPE.WELCOME, protocolVersion, tickHz: TICK_HZ, snapshotHz: 20, seat: NO_SEAT, entityId: NO_ENTITY,
    team: TEAM.SPECTATOR, serverTick: 0, serverTimeMs: 0, seed: 1, capabilities: 0, roomId: 'fixture', mapId: 'flatland', mode: 'standard',
    rulesetJson: '{"mode":"standard"}', roster: [], battleId: 1 });
  const runs = [
    ['a 278 host\'s CLOSE "server <N>"', { type: MESSAGE_TYPE.CLOSE, reason: CLOSE_REASON.PROTOCOL_VERSION, detail: `server ${PROTOCOL_VERSION - 1}` }, 'build_host_older'],
    ['a newer host\'s CLOSE "server <N>"', { type: MESSAGE_TYPE.CLOSE, reason: CLOSE_REASON.PROTOCOL_VERSION, detail: `server ${PROTOCOL_VERSION + 1}` }, 'build_host_newer'],
    ['a WELCOME of an older protocol', welcome(PROTOCOL_VERSION - 1), 'build_host_older'],
    ['a WELCOME of a newer protocol', welcome(PROTOCOL_VERSION + 1), 'build_host_newer'],
  ];
  for (const [label, reply, code] of runs) {
    const { closed, reason } = join(reply);
    assert.ok(closed, `${label}: the join ends`);
    assert.equal(reason, CLOSE_REASON.PROTOCOL_VERSION, `${label}: as the protocol-version close`);
    assert.equal(closed.detail, matchRefusalMessage(code), `${label}: the ${code} words (was "${closed.detail}")`);
    assert.equal(matchRefusalCodeOf(closed.detail), code, `${label}: which the lobby reads back as ${code}`);
  }
  console.log(`  ok  ${runs.length} joins end with the refusal's words on wire ${WIRE_VERSION}`);
}

console.log(`protocolRefusal.selftest: a handshake refused for its protocol is a version refusal on every build: the host sends build_host_newer / build_host_older (what 278 reads), and this build reads the legacy "server <N>" and "server protocol <N>" details against its PROTOCOL_VERSION ${PROTOCOL_VERSION}`);
