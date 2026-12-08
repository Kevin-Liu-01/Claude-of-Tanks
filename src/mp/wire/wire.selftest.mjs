import {requestAuxiliary} from '../../sim/auxiliarySystems.ts';
import {packSmokeScreen} from '../../sim/smokeReceipt.ts';
import {smokeScreenSummary} from '../../sim/smokeScreen.ts';
import {AUXILIARY_INVENTORY} from '../../vehicles/auxiliaryInventory.generated.ts';
import assert from 'node:assert/strict';
import {
  ACTION_BIT_MASK, CLOSE_REASON, CLOSE_REASON_NAMES, ENTITY_FLAGS, ENTITY_FLAG_BITS, EVENT_KIND_NAMES, MAX_ENTITIES, MAX_MESSAGE_BYTES,
  MESSAGE_TYPE, NO_ENTITY, NO_SEAT, NO_TICK, PHASE, ROW_GROUP, SHELL_TYPE_NAMES, TEAM, VERDICT, VIEWER_EQUIPMENT,
  VIEWER_MODULES, WIRE_VERSION, WireError,
  applySnapshotPacket, buildSnapshotPacket, decodeMessage, encodeMessage, peekMessageType,
  dequantizeAngle, dequantizePosition, dequantizeReloadS, quantizeAngle, quantizePosition, quantizeReloadS,
  quantizeVelocity, dequantizeVelocity, angleUnitsDelta, wrapAngle, eraPlateNames, eraPlateIndices,
  quantizeAimPitch, dequantizeAimPitch, quantizeAimDistance, dequantizeAimDistance, shellTypeIndex, shellTypeName,
} from './index.ts';

// ------------------------------------------------------------ deterministic helpers
function mulberry32(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6D2B79F5) | 0;
    let value = Math.imul(state ^ (state >>> 15), 1 | state);
    value = (value + Math.imul(value ^ (value >>> 7), 61 | value)) ^ value;
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}
const rng = mulberry32(0x5eed);
const int = (lo, hi) => lo + Math.floor(rng() * (hi - lo + 1));
const pick = (list) => list[int(0, list.length - 1)];
const word = (max) => {
  const alphabet = 'abcdefghijklmnopqrstuvwxyz0123456789_-';
  let out = '';
  for (let n = int(1, max); n > 0; n--) out += alphabet[int(0, alphabet.length - 1)];
  return out;
};
const unicodeWord = () => `${word(6)} ${pick(['Éclair', 'Панцирь', '戦車', '🚀', 'Käfer'])}`;

function randomControl() {
  return {
    throttle: int(-127, 127), steer: int(-127, 127), flags: int(0, 7),
    aimYaw: int(0, 65535), aimPitch: int(-32767, 32767), aimDistance: int(0, 65535),
    shellSlot: int(0, 2), fireSeq: int(0, 65535), actionSeq: int(0, 65535), actionBits: int(0, ACTION_BIT_MASK) & ACTION_BIT_MASK, // (the mask has gaps where a bit is reserved: actionBitMask.selftest)
  };
}

function randomRow(entityId, options = {}) {
  const reload = int(0, 3000), reloadTotal = int(reload, 4000), reloadKind = int(0, 3);
  const distinct = options.distinctGunChannel ?? rng() < 0.2;
  // the row's capture tick: the packet's, or (a held row of the interest tiers) up to 12 ticks before it
  const packetTick = options.tick ?? 1000;
  const row = {
    entityId,
    tick: rng() < 0.35 ? Math.max(0, packetTick - int(1, 12)) : packetTick,
    x: int(-500000, 500000), y: int(-20000, 90000), z: int(-500000, 500000),
    speed: int(-2000, 2000), verticalSpeed: int(-800, 800),
    yaw: int(0, 65535), pitch: int(0, 65535), roll: int(0, 65535), turretYaw: int(0, 65535), gunPitch: int(0, 65535),
    hp: int(0, 3000), maxHp: int(1, 3000),
    reload, reloadTotal, reloadKind,
    gunReload: distinct ? int(0, 3000) : reload, gunReloadTotal: distinct ? int(0, 4000) : reloadTotal,
    gunReloadKind: distinct ? int(0, 3) : reloadKind,
    magazineRounds: int(0, 12), magazineCapacity: int(0, 12), shellSlot: int(0, 2),
    ammo0: int(0, 750), ammo1: int(0, 750), ammo2: int(0, 750),
    flags: int(0, (1 << ENTITY_FLAG_BITS) - 1),
    eraSpent: [],
  };
  if (rng() < 0.3) {
    const count = int(1, 40);
    const set = new Set();
    for (let n = 0; n < count; n++) set.add(int(0, 2400));
    row.eraSpent = [...set].sort((a, b) => a - b);
  }
  return row;
}

function randomShell(shooter) {
  return {
    id: int(0, 65535), shooterEntityId: shooter,
    x: int(-500000, 500000), y: int(-2000, 200000), z: int(-500000, 500000),
    vx: int(-18000, 18000), vy: int(-18000, 18000), vz: int(-18000, 18000),
    shellType: rng() < 0.1 ? 255 : int(0, SHELL_TYPE_NAMES.length - 1), flags: int(0, 1),
  };
}

function randomViewer(entityId) {
  const count = int(0, 60);
  return {
    entityId,
    modules: VIEWER_MODULES.map(() => int(0, 2)),
    crewBits: int(0, 3),
    equipment: VIEWER_EQUIPMENT.map(() => int(0, 65535)),
    modeSpeedMultiplier: int(0, 65535), modeGravityScale: int(0, 65535),
    movementVersion: count ? 1 : 0, movementFlags: count ? int(0, 1023) : 0,
    movementValues: Array.from({ length: count }, () => Math.fround((rng() - 0.5) * 2000)),
  };
}

/** Destruction log entries (2026-10-07, wire 4), exactly as the wire quantizes them (mm, cm, mm). */
function randomDestructionEntry() {
  const kind = pick(['stage', 'stage', 'breach', 'crater']);
  if (kind === 'stage') {
    const entry = { kind, structureId: int(0, 400), stage: pick(['damaged', 'breached', 'collapsed']) };
    return rng() < 0.8 ? { ...entry, cx: int(-500000, 500000) / 1000, cz: int(-500000, 500000) / 1000 } : entry;
  }
  if (kind === 'breach') {
    return { kind, structureId: int(0, 400), section: int(0, 40), hole: int(0, 3), x: int(-500000, 500000) / 1000,
      y: int(-20000, 90000) / 1000, z: int(-500000, 500000) / 1000, radiusM: int(5, 300) / 100, sectionDown: rng() < 0.2 };
  }
  return { kind, craterId: int(0, 159), x: int(-500000, 500000) / 1000, z: int(-500000, 500000) / 1000,
    radiusM: int(160, 600) / 100, depthM: int(100, 2100) / 1000, rimM: int(10, 720) / 1000, seed: int(0, 65535) };
}

function randomFrame(tick, entityCount, options = {}) {
  const ids = new Set();
  while (ids.size < entityCount) ids.add(int(1, MAX_ENTITIES));
  const entities = [...ids].sort((a, b) => a - b).map((id) => randomRow(id, { ...options, tick }));
  const verdict = rng() < 0.15 ? int(1, 3) : 0;
  const destroyed = new Set();
  for (let n = int(0, 30); n > 0; n--) destroyed.add(int(0, 5000));
  return {
    tick, serverTimeMs: tick * 1000 / 60 | 0,
    ackedInputTick: rng() < 0.1 ? NO_TICK : int(0, tick), ackedFireSeq: int(0, 65535), ackedActionSeq: int(0, 65535),
    inputMarginTicks: int(-128, 127),
    meta: {
      phase: int(0, 3), countdownMs: int(0, 65535), battleTimeMs: int(0, 900000), verdict,
      verdictReason: verdict ? pick(['elimination', 'time_limit', 'score']) : '', destructibleRevision: int(0, 100000),
    },
    destroyed: [...destroyed].sort((a, b) => a - b),
    destruction: Array.from({ length: rng() < 0.4 ? 0 : int(1, 20) }, randomDestructionEntry),
    entities,
    shells: Array.from({ length: int(0, 12) }, () => randomShell(entities.length ? pick(entities).entityId : 0)),
    viewer: rng() < 0.7 && entities.length ? randomViewer(pick(entities).entityId) : null,
    modeStateJson: rng() < 0.3 ? JSON.stringify({ id: 'turbo_ball', score: { alpha: int(0, 9), bravo: int(0, 9) } }) : null,
  };
}

/** Advance a frame the way a battle would: some rows move, some flip state, some vanish, some appear. */
function evolveFrame(frame, tick) {
  const entities = [];
  for (const row of frame.entities) {
    if (rng() < 0.08) continue; // hidden now
    const next = { ...row, eraSpent: row.eraSpent.slice() };
    if (rng() < 0.7) {
      next.x += int(-2500, 2500); next.y += int(-200, 200); next.z += int(-2500, 2500);
      next.speed = int(-2000, 2000); next.yaw = (next.yaw + int(-300, 300) + 65536) & 0xffff;
      next.pitch = (next.pitch + int(-100, 100) + 65536) & 0xffff; next.roll = (next.roll + int(-100, 100) + 65536) & 0xffff;
      next.turretYaw = int(0, 65535);
      // a refreshed row is captured at the new tick, or (held by a tier, refreshed a few ticks ago) just before it
      next.tick = rng() < 0.7 ? tick : Math.max(row.tick, tick - int(1, 4));
    }
    if (rng() < 0.1) { next.x += 40000; }
    if (rng() < 0.2) { next.hp = int(0, next.maxHp); next.flags ^= 1 << int(0, ENTITY_FLAG_BITS - 1); }
    if (rng() < 0.2) { next.reload = int(0, 3000); if (next.gunReload === row.reload) next.gunReload = next.reload; }
    if (rng() < 0.1) { next.gunReload = int(0, 3000); next.gunReloadKind = int(0, 3); }
    if (rng() < 0.15) { next.eraSpent = [...new Set([...next.eraSpent, int(0, 2400)])].sort((a, b) => a - b); }
    if (rng() < 0.05) next.eraSpent = [];
    if (rng() < 0.1) next.ammo0 = int(0, 750);
    entities.push(next);
  }
  if (rng() < 0.3) {
    let id = int(1, MAX_ENTITIES);
    while (entities.some((row) => row.entityId === id)) id = int(1, MAX_ENTITIES);
    entities.push(randomRow(id, { tick }));
  }
  entities.sort((a, b) => a.entityId - b.entityId);
  const destroyed = new Set(frame.destroyed);
  for (let n = int(0, 3); n > 0; n--) destroyed.add(int(0, 5000));
  // the destruction log only grows: a few more entries now and then
  const destruction = [...(frame.destruction ?? []), ...Array.from({ length: rng() < 0.5 ? 0 : int(1, 4) }, randomDestructionEntry)];
  return {
    ...frame, tick, serverTimeMs: tick * 1000 / 60 | 0, ackedInputTick: int(0, tick),
    destroyed: [...destroyed].sort((a, b) => a - b), destruction, entities,
    shells: Array.from({ length: int(0, 8) }, () => randomShell(entities.length ? pick(entities).entityId : 0)),
    viewer: frame.viewer ? randomViewer(frame.viewer.entityId) : null,
  };
}

function roundTrip(message, baseline = null, resolveBaseline = null) {
  const bytes = encodeMessage(message, baseline);
  const result = decodeMessage(bytes, resolveBaseline ? { resolveBaseline } : {});
  assert.ok(result.ok, `decode failed: ${result.ok ? '' : result.error.code}: ${result.ok ? '' : result.error.message}`);
  assert.equal(result.bytes, bytes.byteLength);
  return { bytes, message: result.message };
}

// ------------------------------------------------------------ 1. property round trips
let frames = 0;
for (let iteration = 0; iteration < 600; iteration++) {
  const hello = {
    type: MESSAGE_TYPE.HELLO, protocolVersion: int(0, 65535), capabilities: int(0, 0xffffffff),
    token: word(200), clientBuild: unicodeWord(),
  };
  assert.deepEqual(roundTrip(hello).message, hello);
  const clientTick = int(2, 1e6);
  const input = {
    type: MESSAGE_TYPE.INPUT, clientTick, snapshotAckTick: rng() < 0.2 ? NO_TICK : int(0, clientTick),
    interpDelayMs: int(0, 255), controls: Array.from({ length: int(1, 3) }, randomControl),
  };
  assert.deepEqual(roundTrip(input).message, input);
  const ack = { type: MESSAGE_TYPE.SNAPSHOT_ACK, tick: rng() < 0.2 ? NO_TICK : int(0, 1e9) };
  assert.deepEqual(roundTrip(ack).message, ack);
  const ping = { type: MESSAGE_TYPE.PING, clientTimeMs: int(0, 0xffffffff), snapshotAckTick: int(0, 1e6) };
  assert.deepEqual(roundTrip(ping).message, ping);
  const chat = { type: MESSAGE_TYPE.CHAT, text: unicodeWord() };
  assert.deepEqual(roundTrip(chat).message, chat);
  const leave = { type: MESSAGE_TYPE.LEAVE, reason: pick(Object.values(CLOSE_REASON)) };
  assert.deepEqual(roundTrip(leave).message, leave);
  const roster = [];
  const usedIds = new Set();
  for (let n = int(0, 28); n > 0; n--) {
    let entityId = int(1, MAX_ENTITIES);
    while (usedIds.has(entityId)) entityId = int(1, MAX_ENTITIES);
    usedIds.add(entityId);
    const bot = rng() < 0.4;
    roster.push({
      entityId, seat: bot ? NO_SEAT : int(0, 63), team: int(0, 2), bot, connected: rng() < 0.5,
      playerId: word(16), name: unicodeWord(), specId: word(24),
      // (268, item 6) a bot's paint, the authority's roll: flags bit 2 when AUTO; a seat's paint is the room's
      ...(bot ? { camo: pick(['auto', 'factory']) } : {}),
    });
  }
  const welcome = {
    type: MESSAGE_TYPE.WELCOME, protocolVersion: 1, tickHz: 60, snapshotHz: pick([30, 20, 60]), seat: pick([NO_SEAT, int(0, 63)]),
    entityId: pick([NO_ENTITY, int(1, MAX_ENTITIES)]), team: int(0, 2), serverTick: int(0, 1e6), serverTimeMs: int(0, 1e8),
    seed: int(0, 0xffffffff), capabilities: int(0, 1), roomId: word(12), mapId: word(12), mode: pick(['standard', 'turbo_ball']),
    rulesetJson: JSON.stringify({ mode: 'standard', gravityScale: 1, hpScale: 1 }), roster,
    // round 3 A3: the battle's identity
    battleId: pick([0, int(1, 0xffffffff)]),
  };
  assert.deepEqual(roundTrip(welcome).message, welcome);
  const events = {
    type: MESSAGE_TYPE.EVENT, tick: int(0, 1e6),
    events: Array.from({ length: int(0, 8) }, () => ({
      kind: rng() < 0.8 ? pick(EVENT_KIND_NAMES) : word(20),
      payload: { id: word(8), value: int(-1000, 1000), nested: { list: [1, 2, 3], text: unicodeWord() }, flag: rng() < 0.5 },
    })),
  };
  assert.deepEqual(roundTrip(events).message, events);
  const pong = { type: MESSAGE_TYPE.PONG, clientTimeMs: int(0, 0xffffffff), serverTimeMs: int(0, 0xffffffff), serverTick: int(0, 1e6) };
  assert.deepEqual(roundTrip(pong).message, pong);
  const close = { type: pick([MESSAGE_TYPE.CLOSE, MESSAGE_TYPE.ERROR]), reason: pick(Object.values(CLOSE_REASON)), detail: unicodeWord() };
  assert.deepEqual(roundTrip(close).message, close);

  // snapshots: keyframe then a chain of deltas, each resolved against the acked baseline
  let frame = randomFrame(int(1, 1000), int(0, 28));
  const keyPacket = buildSnapshotPacket(frame, null);
  const key = roundTrip(keyPacket);
  assert.equal(key.message.keyframe, true);
  assert.deepEqual(applySnapshotPacket(key.message, null), frame);
  let baseline = frame;
  for (let step = 0; step < 4; step++) {
    const next = evolveFrame(baseline, baseline.tick + int(1, 6));
    const packet = buildSnapshotPacket(next, baseline);
    const acked = baseline;
    const decoded = roundTrip(packet, baseline, (tick) => (tick === acked.tick ? acked : null));
    assert.equal(decoded.message.keyframe, false);
    assert.equal(decoded.message.baseTick, baseline.tick);
    const resolved = applySnapshotPacket(decoded.message, baseline);
    assert.deepEqual(resolved, next, 'delta snapshot resolves bit-exactly to the source frame');
    frames++;
    baseline = rng() < 0.5 ? next : baseline; // sometimes the viewer acks, sometimes it stays on an older baseline
  }
}
console.log(`wire.selftest: 600 rounds of every message type and ${frames} delta snapshots round-tripped bit-exactly`);

// ------------------------------------------------------------ 2. mirror-bit regressions
{
  const base = randomRow(5, { distinctGunChannel: true, tick: 10 });
  base.reloadKind = 0; base.gunReloadKind = 0; base.reload = 100; base.gunReload = 900; base.reloadTotal = 1000; base.gunReloadTotal = 2000;
  const flagsOnly = { ...base, eraSpent: [], flags: base.flags ^ ENTITY_FLAGS.BURNING };
  base.eraSpent = [];
  const frameA = { ...randomFrame(10, 0), entities: [base], viewer: null, shells: [] };
  const frameB = { ...frameA, tick: 12, entities: [flagsOnly] };
  const packet = buildSnapshotPacket(frameB, frameA);
  assert.equal(packet.entities.length, 1);
  assert.ok(packet.entities[0].mask & ROW_GROUP.STATUS, 'a flag flip writes the status group');
  assert.ok(!(packet.entities[0].mask & ROW_GROUP.GUN_RELOAD), 'an unchanged distinct gun channel is not re-sent');
  const decoded = decodeMessage(encodeMessage(packet, frameA), { resolveBaseline: () => frameA });
  assert.ok(decoded.ok);
  const resolved = applySnapshotPacket(decoded.message, frameA);
  assert.equal(resolved.entities[0].gunReload, 900, 'a status-only delta keeps the distinct gun channel');
  // and the mirror transition: channels become equal -> status bit flips, channel copied
  const merged = { ...flagsOnly, gunReload: flagsOnly.reload, gunReloadTotal: flagsOnly.reloadTotal, gunReloadKind: flagsOnly.reloadKind };
  const frameC = { ...frameB, tick: 14, entities: [merged] };
  const packetC = buildSnapshotPacket(frameC, frameB);
  assert.ok(packetC.entities[0].mask & ROW_GROUP.STATUS);
  assert.ok(!(packetC.entities[0].mask & ROW_GROUP.GUN_RELOAD));
  const resolvedC = applySnapshotPacket(decodeMessage(encodeMessage(packetC, frameB), { resolveBaseline: () => frameB }).message, frameB);
  assert.deepEqual(resolvedC.entities[0], merged);
  // the reverse transition: equal channels diverge -> GUN_RELOAD group appears with the status bit cleared
  const diverged = { ...merged, gunReload: 50, gunReloadTotal: 60 };
  const frameD = { ...frameC, tick: 16, entities: [diverged] };
  const packetD = buildSnapshotPacket(frameD, frameC);
  assert.ok(packetD.entities[0].mask & ROW_GROUP.GUN_RELOAD);
  assert.ok(packetD.entities[0].mask & ROW_GROUP.STATUS);
  const resolvedD = applySnapshotPacket(decodeMessage(encodeMessage(packetD, frameC), { resolveBaseline: () => frameC }).message, frameC);
  assert.deepEqual(resolvedD.entities[0], diverged);
  console.log('wire.selftest: gun-reload mirror transitions decode exactly');
}

// ------------------------------------------------------------ 3. the section 4 size budget
{
  // A realistic 14v14 keyframe: tanks at 5..15 m/s, reloads in progress, ammo in the tens, no ERA yet.
  const battle = (tick) => {
    const entities = [];
    for (let id = 1; id <= 28; id++) {
      const speed = 500 + ((id * 37) % 1000);
      const reload = 300 + ((id * 131) % 2500), reloadTotal = 3000 + ((id * 17) % 2000);
      entities.push({
        entityId: id, tick, x: (id - 14) * 30000 + tick * (speed / 60 * 10 | 0), y: 12000 + (id % 5) * 300, z: (id % 2 ? 1 : -1) * 150000 + tick * 100,
        speed, verticalSpeed: 0, yaw: (id * 2000 + tick * 20) & 0xffff, pitch: (65536 - 200 + (tick * 7 + id) % 400) & 0xffff,
        roll: (200 + (tick * 5 + id * 3) % 300) & 0xffff, turretYaw: (id * 3000 + tick * 60) & 0xffff, gunPitch: (400 + tick) & 0xffff,
        hp: 1800 - id * 20, maxHp: 2000, reload, reloadTotal, reloadKind: 1, gunReload: reload, gunReloadTotal: reloadTotal, gunReloadKind: 1,
        magazineRounds: 0, magazineCapacity: 0, shellSlot: id % 3, ammo0: 30 - (id % 7), ammo1: 12, ammo2: 8, flags: id % 4 === 0 ? ENTITY_FLAGS.FIRING : 0,
        eraSpent: [],
      });
    }
    return {
      tick, serverTimeMs: tick * 1000 / 60 | 0, ackedInputTick: tick - 3, ackedFireSeq: 4, ackedActionSeq: 2, inputMarginTicks: 2,
      meta: { phase: PHASE.PLAYING, countdownMs: 0, battleTimeMs: tick * 1000 / 60 | 0, verdict: VERDICT.NONE, verdictReason: '', destructibleRevision: 3 },
      destroyed: [12, 77, 401], entities,
      shells: [],
      viewer: {
        entityId: 7, modules: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], crewBits: 3, equipment: [1000, 1000, 1000, 1000, 1000], modeSpeedMultiplier: 1000, modeGravityScale: 1000,
        movementVersion: 1, movementFlags: 3, movementValues: Array.from({ length: 44 }, (_, i) => Math.fround(i * 0.37)),
      },
      modeStateJson: null,
    };
  };
  const key = battle(600);
  const keyBytes = encodeMessage(buildSnapshotPacket(key, null));
  const rowsOnly = encodeMessage(buildSnapshotPacket({ ...key, viewer: null, destroyed: [], shells: [] }, null)).byteLength;
  const headerBytes = encodeMessage(buildSnapshotPacket({ ...key, viewer: null, destroyed: [], shells: [], entities: [] }, null)).byteLength;
  const fullRowMean = (rowsOnly - headerBytes) / 28;
  const delta = battle(606); // two intervals later: every tank moved, tilted and slewed its turret
  const deltaBytes = encodeMessage(buildSnapshotPacket({ ...delta, viewer: null }, key), key);
  const deltaHeader = encodeMessage(buildSnapshotPacket({ ...delta, viewer: null, entities: key.entities, destroyed: key.destroyed }, key), key).byteLength;
  const deltaRowMean = (deltaBytes.byteLength - deltaHeader) / 28;
  const worstRow = { ...key.entities[0], gunReload: 11, gunReloadTotal: 22, gunReloadKind: 2, eraSpent: [3, 9, 14] };
  const worstBytes = encodeMessage(buildSnapshotPacket({ ...key, viewer: null, destroyed: [], entities: [worstRow] }, null)).byteLength - headerBytes;
  console.log(`wire.selftest: keyframe 28 entities + viewer = ${keyBytes.byteLength} B; full row mean ${fullRowMean.toFixed(1)} B (worst distinct-channel + 3 ERA row ${worstBytes} B); typical moving delta row ${deltaRowMean.toFixed(1)} B; delta snapshot ${deltaBytes.byteLength} B; snapshot header ${headerBytes} B`);
  assert.ok(fullRowMean <= 48, `full row mean ${fullRowMean} exceeds 48 B`);
  assert.ok(worstBytes <= 56, `worst full row ${worstBytes} exceeds 56 B`);
  assert.ok(deltaRowMean <= 20, `typical delta row ${deltaRowMean} exceeds 20 B`);
  assert.ok(keyBytes.byteLength <= 1536, `28-entity keyframe ${keyBytes.byteLength} exceeds 1.5 KB`);
  const input = encodeMessage({
    type: MESSAGE_TYPE.INPUT, clientTick: 600, snapshotAckTick: 597, interpDelayMs: 100,
    controls: [randomControl(), randomControl(), randomControl()],
  });
  // (wire 13, air-support-275) a control's action bits are a u32: 18 B a control
  assert.equal(input.byteLength, 12 + 3 * 18, 'u32 actions make a full input frame 66 bytes');
}

// ------------------------------------------------------------ 4. malformed, oversized, truncated
{
  const samples = [];
  samples.push(encodeMessage({ type: MESSAGE_TYPE.HELLO, protocolVersion: 1, capabilities: 1, token: word(40), clientBuild: 'x' }));
  samples.push(encodeMessage({ type: MESSAGE_TYPE.INPUT, clientTick: 9, snapshotAckTick: NO_TICK, interpDelayMs: 90, controls: [randomControl(), randomControl()] }));
  samples.push(encodeMessage({ type: MESSAGE_TYPE.WELCOME, protocolVersion: 1, tickHz: 60, snapshotHz: 30, seat: 3, entityId: 4, team: TEAM.BRAVO, serverTick: 1, serverTimeMs: 16, seed: 9, capabilities: 0, roomId: 'r', mapId: 'verdant', mode: 'standard', rulesetJson: '{}', roster: [{ entityId: 4, seat: 3, team: 1, bot: false, connected: true, playerId: 'p', name: 'n', specId: 's' }] }));
  const frame = randomFrame(50, 6);
  samples.push(encodeMessage(buildSnapshotPacket(frame, null)));
  samples.push(encodeMessage({ type: MESSAGE_TYPE.EVENT, tick: 3, events: [{ kind: 'shell_fired', payload: { a: 1 } }, { kind: 'custom_thing', payload: { b: [1] } }] }));
  samples.push(encodeMessage({ type: MESSAGE_TYPE.CLOSE, reason: CLOSE_REASON.SERVER_DRAIN, detail: 'bye' }));
  // (sword-tanks-281, protocol 19) a blade's strike and a clash travel as named kinds: one byte, the size of shell_fired's,
  // where kind 255 would add the name inline; control: an unnamed kind is longer by its name
  {
    const sized = (kind) => encodeMessage({ type: MESSAGE_TYPE.EVENT, tick: 3, events: [{ kind, payload: { a: 1 } }] }).byteLength;
    for (const kind of ['tank_blade', 'tank_clash']) {
      assert.equal(sized(kind), sized('shell_fired'), `${kind} is a named event kind (no inline name)`);
      const decoded = decodeMessage(encodeMessage({ type: MESSAGE_TYPE.EVENT, tick: 3, events: [{ kind, payload: { a: 1 } }] }));
      assert.ok(decoded.ok && decoded.message.events[0].kind === kind, `${kind} crosses intact`);
    }
    assert.ok(sized('tank_bladx') > sized('shell_fired'), 'control: an unnamed kind carries its name');
  }
  let rejected = 0;
  for (const sample of samples) {
    for (let length = 0; length < sample.byteLength; length++) {
      const result = decodeMessage(sample.subarray(0, length));
      assert.equal(result.ok, false, `prefix ${length} of a ${sample.byteLength}-byte frame must be rejected`);
      assert.ok(result.error instanceof WireError);
      rejected++;
    }
    const trailing = new Uint8Array(sample.byteLength + 1); trailing.set(sample);
    const extra = decodeMessage(trailing);
    assert.equal(extra.ok, false); assert.equal(extra.error.code, 'trailing_bytes');
    const wrongVersion = sample.slice(); wrongVersion[0] = WIRE_VERSION + 1;
    assert.equal(decodeMessage(wrongVersion).error.code, 'bad_version');
  }
  const unknown = new Uint8Array([WIRE_VERSION, 99, 0, 0]);
  assert.equal(decodeMessage(unknown).error.code, 'unknown_type');
  assert.equal(decodeMessage(new Uint8Array(0)).error.code, 'truncated');
  assert.equal(decodeMessage('not bytes').error.code, 'invalid_message');
  assert.equal(decodeMessage(null).error.code, 'invalid_message');
  assert.equal(decodeMessage(new Uint8Array(MAX_MESSAGE_BYTES + 1)).error.code, 'bad_length');
  assert.equal(decodeMessage(samples[1], { maxBytes: 8 }).error.code, 'bad_length');
  // out-of-range fields inside otherwise valid frames
  const badSlot = samples[1].slice(); badSlot[12 + 9] = 3; // first control's shellSlot (header 12 B, then i8 i8 u8 u16 i16 u16)
  assert.equal(decodeMessage(badSlot).error.code, 'range');
  const badFlags = samples[1].slice(); badFlags[12 + 2] = 8;
  assert.equal(decodeMessage(badFlags).error.code, 'range');
  const badTeam = samples[2].slice(); badTeam[8] = 5; // welcome team byte (version, type, u16 protocol, tickHz, snapshotHz, seat, entityId, team)
  assert.equal(decodeMessage(badTeam).error.code, 'range');
  // (268, item 6) a roster entry's flags: bit 2 (AUTO paint) only on a bot, nothing above it
  {
    const entry = { entityId: 41, seat: NO_SEAT, team: 1, bot: true, connected: true, playerId: 'b', name: 'n', specId: 's', camo: 'auto' };
    const bytes = encodeMessage({ type: MESSAGE_TYPE.WELCOME, protocolVersion: 1, tickHz: 60, snapshotHz: 30, seat: NO_SEAT, entityId: NO_ENTITY, team: TEAM.BRAVO, serverTick: 1, serverTimeMs: 16, seed: 9, capabilities: 0, roomId: 'r', mapId: 'verdant', mode: 'standard', rulesetJson: '{}', roster: [entry] });
    assert.deepEqual(decodeMessage(bytes).message.roster, [entry], 'a bot rolled AUTO decodes AUTO');
    const at = bytes.findIndex((byte, i) => byte === 41 && bytes[i + 1] === NO_SEAT && bytes[i + 2] === 1 && bytes[i + 3] === 7);
    assert.ok(at > 0, 'the entry is found by its bytes');
    const seatAuto = bytes.slice(); seatAuto[at + 3] = 6; // connected, AUTO, not a bot
    assert.equal(decodeMessage(seatAuto).error.code, 'range', 'AUTO paint on a seat is refused');
    const highFlag = bytes.slice(); highFlag[at + 3] = 8 | 1;
    assert.equal(decodeMessage(highFlag).error.code, 'range', 'a flag above bit 2 is refused');
    const factory = bytes.slice(); factory[at + 3] = 3;
    assert.equal(decodeMessage(factory).message.roster[0].camo, 'factory', 'a bot without the bit wears its stock scheme');
  }
  const badUtf8 = encodeMessage({ type: MESSAGE_TYPE.CHAT, text: 'ab' }).slice(); badUtf8[badUtf8.length - 1] = 0xff;
  assert.equal(decodeMessage(badUtf8).error.code, 'bad_utf8');
  // wire 8: an event's payload is a tagged binary object (eventPayload.ts); a payload that is not an object is bad_json
  const badJson = encodeMessage({ type: MESSAGE_TYPE.EVENT, tick: 1, events: [{ kind: 'chat', payload: { x: 1 } }] }).slice();
  badJson[9] = 6; // the payload's object tag (version, type, u32 tick, count, kind, length) -> a string's
  assert.equal(decodeMessage(badJson).error.code, 'bad_json');
  const arrayJson = new Uint8Array([...encodeMessage({ type: MESSAGE_TYPE.EVENT, tick: 1, events: [] })]);
  arrayJson[arrayJson.length - 1] = 1; // count 1 with no body -> truncated, never a throw
  assert.equal(decodeMessage(arrayJson).error.code, 'truncated');
  // a delta without its baseline: typed, never thrown
  const next = evolveFrame(frame, 53);
  const deltaBytes = encodeMessage(buildSnapshotPacket(next, frame), frame);
  const noBase = decodeMessage(deltaBytes);
  if (!noBase.ok) assert.equal(noBase.error.code, 'missing_baseline');
  else assert.throws(() => applySnapshotPacket(noBase.message, null), (error) => error instanceof WireError && error.code === 'missing_baseline');
  assert.throws(() => encodeMessage(buildSnapshotPacket(next, frame), null), (error) => error instanceof WireError && error.code === 'missing_baseline');
  // encoder input validation is typed too
  assert.throws(() => encodeMessage({ type: MESSAGE_TYPE.CHAT, text: 'x'.repeat(2000) }), (error) => error instanceof WireError && error.code === 'bad_length');
  assert.throws(() => encodeMessage({ type: MESSAGE_TYPE.INPUT, clientTick: 1, snapshotAckTick: 0, interpDelayMs: 0, controls: [] }), (error) => error.code === 'too_many');
  assert.throws(() => encodeMessage({ type: 200 }), (error) => error.code === 'unknown_type');
  assert.equal(peekMessageType(samples[0]), MESSAGE_TYPE.HELLO);
  assert.equal(peekMessageType(new Uint8Array([WIRE_VERSION + 1, 1])), null);
  console.log(`wire.selftest: ${rejected} truncated prefixes and every malformed class rejected with typed WireError codes`);
}

// ------------------------------------------------------------ 5. held rows: the AGE group (P3b interest tiers, 2026-09-29)
{
  const plain = (entityId, tick, x) => ({ ...randomRow(entityId, { tick }), tick, x, eraSpent: [] });
  const meta = { phase: PHASE.PLAYING, countdownMs: 0, battleTimeMs: 1000, verdict: VERDICT.NONE, verdictReason: '', destructibleRevision: 0 };
  const held = plain(3, 100, 5000);      // captured at tick 100 and carried by the viewer since
  const fresh = plain(4, 106, 9000);     // captured in this packet
  const key = { tick: 106, serverTimeMs: 1767, ackedInputTick: 105, ackedFireSeq: 0, ackedActionSeq: 0, inputMarginTicks: 2, meta, destroyed: [], entities: [held, fresh], shells: [], viewer: null, modeStateJson: null };
  const keyPacket = buildSnapshotPacket(key, null);
  assert.ok(keyPacket.entities.find((patch) => patch.entityId === 3).mask & ROW_GROUP.AGE, 'a keyframe row captured before the packet carries its age');
  assert.ok(!(keyPacket.entities.find((patch) => patch.entityId === 4).mask & ROW_GROUP.AGE), 'a row captured at the packet tick carries none');
  const keyBytes = encodeMessage(keyPacket);
  const decodedKey = decodeMessage(keyBytes);
  assert.ok(decodedKey.ok, decodedKey.ok ? '' : decodedKey.error.message);
  const resolvedKey = applySnapshotPacket(decodedKey.message, null);
  assert.deepEqual(resolvedKey.entities, [held, fresh], 'the held row keeps its capture tick across the wire, the fresh one the packet tick');
  // the age costs the mask's third varint byte plus one byte of age
  const freshBytes = encodeMessage(buildSnapshotPacket({ ...key, entities: [fresh] }, null)).byteLength;
  const heldBytes = encodeMessage(buildSnapshotPacket({ ...key, entities: [{ ...fresh, tick: 100 }] }, null)).byteLength;
  assert.equal(heldBytes - freshBytes, 2, `a held keyframe row costs two bytes more (${heldBytes - freshBytes})`);
  // a delta: the untouched held row is no patch at all and the viewer keeps its tick; the fresh row moved
  const next = { ...key, tick: 108, serverTimeMs: 1800, entities: [held, { ...fresh, tick: 108, x: fresh.x + 500 }] };
  const delta = buildSnapshotPacket(next, key);
  assert.equal(delta.entities.length, 1);
  assert.equal(delta.entities[0].entityId, 4);
  assert.ok(!(delta.entities[0].mask & ROW_GROUP.AGE), 'a row captured at the packet tick carries no age on a delta either');
  const resolved = applySnapshotPacket(decodeMessage(encodeMessage(delta, key), { resolveBaseline: () => key }).message, key);
  assert.deepEqual(resolved.entities, next.entities, 'the untouched row keeps the baseline tick, the moved row takes the packet tick');
  assert.equal(encodeMessage(delta, key).byteLength, encodeMessage(buildSnapshotPacket({ ...next, entities: [next.entities[1]] }, { ...key, entities: [fresh] }), { ...key, entities: [fresh] }).byteLength, 'a held row costs nothing on a delta');
  // the held row was refreshed at tick 104 and rides a packet at 110: its age is 6
  const refreshed = { ...held, tick: 104, z: held.z + 700 };
  const later = { ...next, tick: 110, serverTimeMs: 1833, entities: [refreshed, next.entities[1]] };
  const delta2 = buildSnapshotPacket(later, next);
  const patch = delta2.entities.find((entry) => entry.entityId === 3);
  assert.ok(patch && (patch.mask & ROW_GROUP.AGE), 'a refreshed held row carries its age against a later packet');
  const resolved2 = applySnapshotPacket(decodeMessage(encodeMessage(delta2, next), { resolveBaseline: () => next }).message, next);
  assert.deepEqual(resolved2.entities, later.entities);
  assert.equal(resolved2.entities[0].tick, 104);
  // a row from the future is a producer error; a mask past 18 bits is rejected on decode
  assert.throws(() => buildSnapshotPacket({ ...key, entities: [{ ...fresh, tick: 107 }] }, null), (error) => error instanceof WireError && error.code === 'range');
  const oneRow = encodeMessage(buildSnapshotPacket({ ...key, entities: [fresh] }, null));
  // header 2 + snapshot fields 22 + meta 13 + destroyed set 2 (wire 6: form byte, count) + entity count 1 + entity id 1 = 41:
  // the mask varint starts here
  assert.equal(oneRow[39], 1, 'one entity');
  assert.equal(oneRow[40], 4, 'entity 4');
  const wideMask = new Uint8Array([...oneRow.slice(0, 41), 0x80, 0x80, 0x10, ...oneRow.slice(43)]);
  const rejected = decodeMessage(wideMask);
  assert.ok(!rejected.ok && rejected.error.code === 'range', `a 19-bit row mask is rejected (${rejected.ok ? 'accepted' : rejected.error.code})`);
  // the resume hint round-trips, its row's body bits with it (round 3 A14: absent is 0, a hull on the ground)
  const hint = { type: MESSAGE_TYPE.RESUME_HINT, tick: 12345, x: -120000, y: 3400, z: 98765, speed: -450, verticalSpeed: 12, yaw: 65000, pitch: 5, roll: 65530, turretYaw: 30000, gunPitch: 200,
    flags: ENTITY_FLAGS.AIRBORNE | ENTITY_FLAGS.TUMBLING | ENTITY_FLAGS.STACKED };
  assert.deepEqual(roundTrip(hint).message, hint);
  const { flags: _flags, ...flagless } = hint;
  assert.deepEqual(roundTrip(flagless).message, { ...flagless, flags: 0 }, 'a hint built without its body bits travels as 0');
  assert.throws(() => encodeMessage({ ...hint, tick: NO_TICK + 1 }), (error) => error instanceof WireError);
  assert.throws(() => encodeMessage({ ...hint, flags: 1 << 11 }), (error) => error instanceof WireError && error.code === 'range', 'a flag word past ENTITY_FLAG_BITS');
  // the held seat's notice (round 3 B1/X6)
  const hold = { type: MESSAGE_TYPE.HOLD, holdMs: 33_000 };
  assert.deepEqual(roundTrip(hold).message, hold);
  console.log('wire.selftest: held rows carry their capture tick (AGE), cost nothing on a delta and two bytes on a keyframe; the resume hint round-trips with its body bits; HOLD round-trips');
}

// ------------------------------------------------------------ 6. quantization and helpers
{
  for (let n = 0; n < 2000; n++) {
    const meters = (rng() - 0.5) * 2000;
    assert.ok(Math.abs(dequantizePosition(quantizePosition(meters)) - meters) <= 0.0005 + 1e-9);
    const mps = (rng() - 0.5) * 60;
    assert.ok(Math.abs(dequantizeVelocity(quantizeVelocity(mps)) - mps) <= 0.005 + 1e-9);
    const angle = (rng() - 0.5) * 40;
    const back = dequantizeAngle(quantizeAngle(angle));
    assert.ok(Math.abs(wrapAngle(back - angle)) <= Math.PI / 65536 + 1e-9, `angle ${angle} -> ${back}`);
    assert.ok(back > -Math.PI && back <= Math.PI);
    const pitch = (rng() - 0.5) * Math.PI;
    assert.ok(Math.abs(dequantizeAimPitch(quantizeAimPitch(pitch)) - pitch) <= (Math.PI / 2) / 32767 + 1e-9);
    const distance = rng() * 2000;
    assert.ok(Math.abs(dequantizeAimDistance(quantizeAimDistance(distance)) - distance) <= 0.025 + 1e-9);
    const seconds = rng() * 60;
    const reload = dequantizeReloadS(quantizeReloadS(seconds));
    assert.ok(reload >= seconds - 1e-9 && reload - seconds <= 0.002 + 1e-9, 'reload rounds up within 2 ms');
  }
  assert.equal(quantizeReloadS(0), 0);
  assert.equal(quantizeReloadS(0.0001), 1, 'any positive reload remainder stays positive');
  assert.equal(angleUnitsDelta(65500, 30), 66);
  assert.equal(angleUnitsDelta(30, 65500), -66);
  assert.equal(quantizeAngle(Math.PI * 2), 0);
  assert.equal(quantizeAngle(-Math.PI / 2), 49152);
  assert.equal(shellTypeName(shellTypeIndex('HEAT')), 'HEAT');
  assert.equal(shellTypeName(shellTypeIndex('PLASMA')), 'OTHER');
  const armor = {
    hullPlates: [{ kind: 'main', name: 'glacis' }, { kind: 'era', name: 'k5_a' }, { kind: 'era', name: 'k5_b' }],
    turretPlates: [{ kind: 'era', name: 'k5_a' }, { kind: 'main', name: 'front' }, { kind: 'era', name: 'k5_c' }],
  };
  assert.deepEqual(eraPlateNames(armor), ['k5_a', 'k5_b', 'k5_a', 'k5_c']);
  assert.deepEqual([...eraPlateIndices(armor)], [['k5_a', 0], ['k5_b', 1], ['k5_c', 3]]);
  assert.equal(CLOSE_REASON_NAMES[CLOSE_REASON.BACKPRESSURE], 'backpressure');
  console.log('wire.selftest: quantization resolutions, wraps and ERA index helpers hold');
}

// Auxiliary controls survive a motionless delta and reset; the complete smoke
// capacity fits the bounded packet alongside a full battle roster.
{
  const frame=randomFrame(300,28);
  frame.meta.smokeJson=JSON.stringify(Array.from({length:84},(_,i)=>({x:1234.56789012345+i,y:98.765432109,z:-987.65432109876,yaw:1.234567890123,born:1234.123456789})));
  const specId=Object.keys(AUXILIARY_INVENTORY).sort((a,b)=>AUXILIARY_INVENTORY[b].smoke.length-AUXILIARY_INVENTORY[a].smoke.length)[0];
  const screens=Array.from({length:84},(_,i)=>{
    const entity={id:String(i),team:'alpha',spec:{id:specId,armor:{turretPivot:[0,1.45678,.34567]}},
      state:{pos:{x:1234.56789+i,y:78.34567,z:-876.45678},yaw:1.234567,turretYaw:.234567,visualPitch:.123456,visualRoll:.12345},combat:{}};
    requestAuxiliary(entity,'smoke',1234.12345,()=>78);
    return packSmokeScreen(entity.combat.auxiliary.smoke);
  });
  frame.meta.smokeJson=JSON.stringify(screens);
  assert.ok(new TextEncoder().encode(frame.meta.smokeJson).length<=32768,'84 full launcher salvos fit bounded smoke metadata');
  frame.entities[0].auxiliaryJson=JSON.stringify({lights:1,gunOn:true,gunYaw:1.23456789,gunPitch:.123456789,shots:4,nextShot:1235.12345,smokeCharges:2,smokeReadyAt:1262.12345,smoke:smokeScreenSummary(screens[0])});
  assert.ok(new TextEncoder().encode(frame.entities[0].auxiliaryJson).length<=512,'vehicle row does not duplicate launch paths');
  const key=buildSnapshotPacket(frame,null),bytes=encodeMessage(key);
  assert.ok(bytes.length<MAX_MESSAGE_BYTES);
  const decoded=roundTrip(key).message;
  assert.equal(decoded.meta.smokeJson,frame.meta.smokeJson);
  const changed={...frame,tick:301,entities:frame.entities.map((r,i)=>i? r : {...r,auxiliaryJson:'{"lights":0,"gunOn":false}'})};
  const packet=buildSnapshotPacket(changed,frame);
  const result=applySnapshotPacket(roundTrip(packet,frame,()=>frame).message,frame);
  assert.equal(result.entities[0].auxiliaryJson,changed.entities[0].auxiliaryJson);
  const reset={...changed,tick:302,entities:changed.entities.map((r,i)=>i?r:{...r,auxiliaryJson:''})};
  const restored=applySnapshotPacket(roundTrip(buildSnapshotPacket(reset,changed),changed,()=>changed).message,changed);
  assert.equal(restored.entities[0].auxiliaryJson,'','respawn clears auxiliary state');
}

// ------------------------------------------------------------ the direct encoder (mp-scale-251)
// encodeSnapshotFrame writes the same bytes as encodeMessage(buildSnapshotPacket(...)) on keyframes and on chains of
// deltas (rows moving, vanishing, appearing, ERA spent and reset, auxiliary state and wreck bodies coming and going,
// the destroyed list growing or held as the same array, the destruction log growing); writeEntityRowDelta writes the
// codec's patch bytes for one row and, without a writer, counts them exactly.
{
  const { encodeSnapshotFrame } = await import('./codec.ts');
  const { ByteWriter } = await import('./bytes.ts');
  const { diffEntityRow, writeEntityRowDelta, writeEntityRowPatch } = await import('./rows.ts');
  const dress = (frame, tick) => {
    for (const row of frame.entities) {
      if (rng() < 0.15) row.auxiliaryJson = rng() < 0.5 ? '' : JSON.stringify({ lights: int(0, 1), shots: int(0, 9), name: unicodeWord() });
      if (rng() < 0.1) row.wreckBody = rng() < 0.3 ? null : { x: int(-5e5, 5e5), y: int(0, 9e4), z: int(-5e5, 5e5), qx: int(-32767, 32767), qy: int(-32767, 32767), qz: int(-32767, 32767), qw: int(-32767, 32767), asleep: rng() < 0.5 };
      if (row.tick > tick) row.tick = tick;
    }
    return frame;
  };
  const writer = new ByteWriter(256);
  let frames = 0, rows = 0;
  for (let chain = 0; chain < 120; chain++) {
    let frame = dress(randomFrame(2000 + chain * 100, int(0, 40)), 2000 + chain * 100);
    assert.deepEqual(encodeSnapshotFrame(frame, null), encodeMessage(buildSnapshotPacket(frame, null), null), 'a keyframe, the same bytes');
    frames++;
    for (let step = 1; step <= 25; step++) {
      const tick = frame.tick + 3;
      const next = dress(evolveFrame(frame, tick), tick);
      if (rng() < 0.4) next.destroyed = frame.destroyed; // an unchanged destroyed list is the same array, as the actor keeps it
      assert.deepEqual(encodeSnapshotFrame(next, frame), encodeMessage(buildSnapshotPacket(next, frame), frame), `a delta (chain ${chain}, step ${step}), the same bytes`);
      frames++;
      for (const row of next.entities) {
        const base = frame.entities.find((entry) => entry.entityId === row.entityId) ?? null;
        const patch = diffEntityRow(row, base, tick);
        writer.reset();
        if (!base || patch.mask !== 0) writeEntityRowPatch(writer, patch, base, tick);
        const expected = writer.toBytes();
        writer.reset();
        const written = writeEntityRowDelta(writer, row, base, tick);
        assert.deepEqual(writer.toBytes(), expected, 'one row, the patch\'s bytes');
        assert.equal(writeEntityRowDelta(null, row, base, tick), written, 'counted exactly without a writer');
        rows++;
      }
      frame = next;
    }
  }
  // unsorted rows take the packet path (the same bytes still)
  const unsorted = randomFrame(9000, 6);
  unsorted.entities.reverse();
  assert.deepEqual(encodeSnapshotFrame(unsorted, null), encodeMessage(buildSnapshotPacket(unsorted, null), null), 'unsorted rows, the packet path');
  console.log(`wire.selftest: the direct encoder writes the packet path's bytes on ${frames} frames and ${rows} rows`);
}

// ------------------------------------------------------------ the merge-walk apply (mp-scale-251)
// applySnapshotPacket merges sorted patches, removals and baseline rows without maps or sets and keeps the baseline's
// persistent lists when a packet adds nothing: every frame equals the general algorithm's (copied here as the oracle), in
// host order, with the patches shuffled, over an unsorted baseline; a duplicate row out of order is still refused.
{
  const { applyEntityRowPatch } = await import('./rows.ts');
  const reference = (packet, baseline) => {
    const base = packet.keyframe ? null : baseline;
    const rows = new Map((base?.entities ?? []).map((row) => [row.entityId, row]));
    const removed = new Set(packet.removed);
    const entities = [];
    const patched = new Set();
    for (const patch of packet.entities) { patched.add(patch.entityId); entities.push(applyEntityRowPatch(patch, rows.get(patch.entityId) ?? null)); }
    if (base) for (const row of base.entities) if (!patched.has(row.entityId) && !removed.has(row.entityId)) entities.push(row);
    entities.sort((a, b) => a.entityId - b.entityId);
    const destroyed = base ? [...new Set([...base.destroyed, ...packet.destroyed])].sort((a, b) => a - b) : packet.destroyed.slice();
    const baseLog = base ? base.destruction ?? [] : [];
    const additions = packet.destruction ?? [];
    return { ...applySnapshotPacket(packet, baseline), entities, destroyed, destruction: additions.length ? [...baseLog, ...additions] : baseLog.slice() };
  };
  let checked = 0;
  for (let chain = 0; chain < 80; chain++) {
    let frame = randomFrame(5000 + chain * 50, int(1, 40));
    let held = applySnapshotPacket(buildSnapshotPacket(frame, null), null);
    for (let step = 0; step < 20; step++) {
      const next = evolveFrame(frame, frame.tick + 3);
      const packet = buildSnapshotPacket(next, frame);
      const decoded = decodeMessage(encodeMessage(packet, frame), { resolveBaseline: () => held });
      assert.ok(decoded.ok, decoded.ok ? '' : decoded.error.message);
      const applied = applySnapshotPacket(decoded.message, held);
      assert.deepEqual(applied, reference(decoded.message, held), `chain ${chain} step ${step}: the general algorithm's frame`);
      const shuffled = { ...decoded.message, entities: [...decoded.message.entities].reverse(), removed: [...decoded.message.removed].reverse() };
      assert.deepEqual(applySnapshotPacket(shuffled, held), applied, 'shuffled patches, the same frame');
      const unsortedBase = { ...held, entities: [...held.entities].reverse() };
      assert.deepEqual(applySnapshotPacket(decoded.message, unsortedBase), applied, 'an unsorted baseline, the same frame');
      if (!decoded.message.destroyed.length) assert.equal(applied.destroyed, held.destroyed, 'nothing destroyed: the baseline\'s own list');
      checked++;
      held = applied;
      frame = next;
    }
  }
  // a duplicate row out of order is refused (the in-order check hands over to a set)
  const twoRows = randomFrame(7000, 3);
  const bytes = encodeMessage(buildSnapshotPacket(twoRows, null), null);
  const packet = decodeMessage(bytes).message;
  const duplicated = { ...packet, entities: [packet.entities[1], packet.entities[0], packet.entities[1]] };
  const dupBytes = encodeMessage(duplicated, null);
  assert.equal(decodeMessage(dupBytes).error?.code, 'invalid_message', 'a duplicate row out of order is refused');
  console.log(`wire.selftest: the merge-walk apply equals the general algorithm on ${checked} deltas, shuffled and over unsorted baselines`);
}

// ------------------------------------------------------------ wire 12: a mode state or smoke text kept from the baseline (improve-271 plan 020)
// A delta whose mode-state JSON or smoke text equals its acknowledged baseline's sends a length 0 in its place and the
// decoder copies the baseline's; a changed string is sent; a keyframe carries both; a client whose baseline is older than
// the previous frame (it missed one) still ends with the right strings, because the delta is against that baseline.
{
  const { encodeSnapshotFrame } = await import('./codec.ts');
  const stateA = JSON.stringify({ id: 'capture_the_flag', score: { alpha: 1, bravo: 0 }, flags: [{ team: 'alpha', x: 12.5, z: -40 }], playerAmmo: 40 });
  const stateB = JSON.stringify({ id: 'capture_the_flag', score: { alpha: 2, bravo: 0 }, flags: [{ team: 'alpha', x: 12.5, z: -40 }], playerAmmo: 39 });
  const smokeA = JSON.stringify([{ x: 100.5, y: 3, z: -20.25, yaw: 1.5, born: 812.5 }]);
  const smokeB = JSON.stringify([{ x: 100.5, y: 3, z: -20.25, yaw: 1.5, born: 812.5 }, { x: 140, y: 3, z: -22, yaw: 1.4, born: 830 }]);
  const withStrings = (frame, modeStateJson, smokeJson) => {
    const meta = { ...frame.meta };
    if (smokeJson) meta.smokeJson = smokeJson; else delete meta.smokeJson;
    return { ...frame, modeStateJson, meta };
  };
  const decodeAgainst = (bytes, baseline) => decodeMessage(bytes, { resolveBaseline: (tick) => (baseline && baseline.tick === tick ? baseline : null) });
  // which strings a delta kept: decoded against a baseline whose strings are decoys, a kept string comes back as the decoy
  const DECOY_STATE = '{"decoy":1}', DECOY_SMOKE = '[{"decoy":1}]';
  const keptOf = (bytes, baseline) => {
    if (!baseline) return { state: false, smoke: false };
    const decoyed = decodeAgainst(bytes, { ...withStrings(baseline, baseline.modeStateJson == null ? null : DECOY_STATE, baseline.meta.smokeJson ? DECOY_SMOKE : '') });
    assert.ok(decoyed.ok, decoyed.ok ? '' : decoyed.error.message);
    return { state: decoyed.message.modeStateJson === DECOY_STATE, smoke: decoyed.message.meta.smokeJson === DECOY_SMOKE };
  };
  const check = (frame, baseline, label) => {
    const bytes = encodeSnapshotFrame(frame, baseline);
    assert.deepEqual(bytes, encodeMessage(buildSnapshotPacket(frame, baseline), baseline), `${label}: the packet path writes the same bytes`);
    const decoded = decodeAgainst(bytes, baseline);
    assert.ok(decoded.ok, `${label}: ${decoded.ok ? '' : decoded.error.message}`);
    const result = applySnapshotPacket(decoded.message, baseline);
    assert.equal(result.modeStateJson, frame.modeStateJson, `${label}: the mode state`);
    assert.equal(result.meta.smokeJson ?? '', frame.meta.smokeJson ?? '', `${label}: the smoke text`);
    return { bytes, result, kept: keptOf(bytes, baseline) };
  };
  let cases = 0;
  for (let n = 0; n < 40; n++) {
    const key = withStrings(randomFrame(6000 + n * 100, int(0, 20)), stateA, smokeA);
    const keyframe = check(key, null, 'keyframe');
    // kept: both restored, the delta shorter by both strings (each costs its one-byte marker)
    const same = withStrings(evolveFrame(key, key.tick + 3), stateA, smokeA);
    const unchanged = check(same, keyframe.result, 'unchanged');
    assert.deepEqual(unchanged.kept, { state: true, smoke: true }, 'both unchanged strings kept');
    const sent = encodeMessage(buildSnapshotPacket(withStrings(same, `${stateA} `, `${smokeA} `), keyframe.result), keyframe.result);
    assert.equal(unchanged.bytes.byteLength + stateA.length + smokeA.length + 2, sent.byteLength, 'a kept string costs its marker alone');
    // changed: sent whole
    const changed = withStrings(evolveFrame(same, same.tick + 3), stateB, smokeB);
    const moved = check(changed, unchanged.result, 'changed');
    assert.deepEqual(moved.kept, { state: false, smoke: false }, 'changed strings are sent');
    // one changed, one not: the two are independent
    const half = withStrings(evolveFrame(changed, changed.tick + 3), stateB, smokeA);
    assert.deepEqual(check(half, moved.result, 'half').kept, { state: true, smoke: false }, 'only the unchanged one kept');
    const otherHalf = withStrings(evolveFrame(changed, changed.tick + 3), stateA, smokeB);
    assert.deepEqual(check(otherHalf, moved.result, 'other half').kept, { state: false, smoke: true });
    // a client that missed `half`: its acknowledged baseline is `changed` (stateB, smokeB); the next frame against it
    const next = withStrings(evolveFrame(half, half.tick + 3), stateB, smokeA);
    assert.deepEqual(check(next, moved.result, 'against an older baseline').kept, { state: true, smoke: false },
      'compared with the acknowledged baseline, never the previous frame');
    // no mode state, no smoke: nothing to keep; a mode state appearing over a baseline without one is sent
    const none = check(withStrings(evolveFrame(next, next.tick + 3), null, ''), moved.result, 'none');
    assert.deepEqual(none.kept, { state: false, smoke: false });
    const appears = check(withStrings(evolveFrame(none.result, none.result.tick + 3), stateA, ''), none.result, 'appears');
    assert.deepEqual(appears.kept, { state: false, smoke: false });
    // a kept string without its baseline is a missing baseline, never an empty string
    const orphan = decodeMessage(unchanged.bytes, { resolveBaseline: () => null });
    assert.equal(orphan.ok, false);
    assert.equal(orphan.error.code, 'missing_baseline');
    // a kept mode state over a baseline that has none is forged
    const forged = decodeAgainst(unchanged.bytes, withStrings(keyframe.result, null, smokeA));
    assert.equal(forged.ok ? 'ok' : forged.error.code, 'invalid_message', 'a kept mode state its baseline lacks');
    cases += 8;
  }
  // a keyframe never keeps: the marker where its smoke length is refused (the smoke length is the meta's last field)
  const bare = withStrings(randomFrame(9500, 0), null, '');
  bare.meta = { ...bare.meta, verdict: 0, verdictReason: '' };
  bare.destroyed = []; bare.destruction = []; bare.shells = []; bare.viewer = null;
  const keyBytes = encodeSnapshotFrame(bare, null);
  // header 2, tick 4, time 4, flags 1, baseTick 4, acked 4+2+2, margin 1, phase 1, countdown 2, time 4, verdict 1, revision 4
  const smokeAt = 2 + 4 + 4 + 1 + 4 + 4 + 2 + 2 + 1 + 1 + 2 + 4 + 1 + 4;
  assert.equal(keyBytes[smokeAt], 1, 'no smoke is length 0 plus one');
  const forgedKey = keyBytes.slice(); forgedKey[smokeAt] = 0;
  assert.equal(decodeMessage(forgedKey).error?.code, 'invalid_message', 'a keyframe never keeps its smoke text');
  // an empty mode state cannot be written: its length 0 is the marker
  assert.throws(() => encodeSnapshotFrame({ ...bare, modeStateJson: '' }, null), (error) => error instanceof WireError && error.code === 'range');
  assert.equal(WIRE_VERSION, 13, 'the layout moved: wire 13 (air-support-275: u32 action bits)');
  console.log(`wire.selftest: wire 12 keeps an unchanged mode state and smoke text and restores them from the acknowledged baseline (${cases} cases)`);
}
