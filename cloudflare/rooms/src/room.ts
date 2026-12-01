/**
 * Room: one Durable Object per six-character room code. It hosts the shared
 * `RoomActor` (src/mp/room/roomActor.ts) behind hibernatable WebSockets, the
 * SQLite-backed state blob, socket attachments and alarms — the patterns the
 * v1 `PrivateRoom` object proves in production — and the peer-to-peer match host
 * (`src/mp/room/p2pMatchHost.ts`: the elected commander's browser).
 *
 * Every room message is one text or binary UTF-8 JSON frame; replies go out
 * as binary so the v2 transport carries them. Resume capabilities are never
 * stored raw (the actor keeps SHA-256 hashes), SDP is relayed between two
 * seats of a p2p match and never parsed (`room_signal`, §13), and the room
 * outlives every departure: only the 24 h idle expiry closes it, after which
 * the object deallocates its storage.
 *
 * Relay credentials (2026-10-02, docs/MULTIPLAYER-V2.md §13.14): the actor admits a seat's `room_relay` and this
 * object mints the TURN credentials from its secrets (`server/relayCredentials.ts`: Cloudflare Realtime TURN, one
 * provider call per admitted request, never cached, never logged; STUN only while the secrets are unset).
 */
import { DurableObject } from 'cloudflare:workers';
import { createHash } from 'node:crypto';
import { signSeatToken } from '../../../server/match/seatToken.ts';
import { isUsableSeatSecret } from '../../../server/match/seatClaims.ts';
import { createRelayIssuer, pickRelayEnv } from '../../../server/relayCredentials.ts';
import type { RelayIssuer } from '../../../server/relayCredentials.ts';
import { RoomActor } from '../../../src/mp/room/roomActor.ts';
import type { RoomActorState, RoomSocketRecord } from '../../../src/mp/room/roomActor.ts';
import { ROOM_KEEPALIVE_REQUEST, ROOM_KEEPALIVE_RESPONSE, parseRoomRoute } from '../../../src/mp/room/protocol.ts';
import type { RoomEnvelope } from '../../../src/mp/room/protocol.ts';
import { createP2pMatchHost } from '../../../src/mp/room/p2pMatchHost.ts';
import { endEvent, mayDeallocate } from './eventEnd.ts';
import { MAX_PENDING_SOCKETS, MAX_SOCKETS, allowedOrigin, frameText, isWebSocketUpgrade, json } from './util.ts';

interface SocketAttachment extends RoomSocketRecord {
  version: 2;
  roomCode: string;
}

function isAttachment(value: unknown): value is SocketAttachment {
  if (!value || typeof value !== 'object') return false;
  const record = value as Record<string, unknown>;
  return record.version === 2 && typeof record.id === 'string' && typeof record.roomCode === 'string' &&
    (record.playerId === null || typeof record.playerId === 'string') &&
    Number.isFinite(record.acceptedAt) && Number.isFinite(record.lastActivity) &&
    Number.isFinite(record.rateStart) && Number.isSafeInteger(record.rateCount);
}


export class Room extends DurableObject<Env> {
  #actor: RoomActor | null = null;
  #roomCode = '';
  #sockets = new Map<string, WebSocket>();
  #ids = new Map<WebSocket, string>();
  #nextAlarm: number | null = null;
  #schemaReady = false;
  #storageUsed = false;
  #alarmWanted: number | null | undefined = undefined;
  /** Sockets the actor retired during the current event, closed once the event's storage work is done (see #close). */
  #pendingCloses: Array<{ ws: WebSocket; reason: string }> = [];
  /** The relay credential issuer, made from this object's secrets on the first admitted `room_relay`. */
  #relay: RelayIssuer | null = null;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    // P1b (2026-09-28): the client's keepalive is the exact text frame `ping`; the runtime answers `pong` on every
    // accepted socket without waking this object (no handled message, no billed request, no duration), and records
    // the moment per socket (`getWebSocketAutoResponseTimestamp`) — the actor's idle expiry reads it through the
    // `keepaliveAt` port. Set on every construction: the pair is runtime state, not storage.
    this.ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair(ROOM_KEEPALIVE_REQUEST, ROOM_KEEPALIVE_RESPONSE));
    this.#ensureSchema();
    const row = this.ctx.storage.sql.exec<{ data: string }>('SELECT data FROM room_state WHERE id=1').toArray()[0];
    const sockets = this.ctx.getWebSockets();
    let state: RoomActorState | null = null;
    if (row) {
      try { state = JSON.parse(row.data) as RoomActorState; } catch { state = null; }
    }
    const code = state?.roomCode ?? (sockets.length ? (sockets[0]!.deserializeAttachment() as SocketAttachment | null)?.roomCode : '') ?? '';
    if (code) this.#activate(code);
    if (state && this.#actor) this.#actor.restore(state);
    for (const ws of sockets) {
      const attachment: unknown = ws.deserializeAttachment();
      if (!isAttachment(attachment) || !this.#actor || attachment.roomCode !== this.#roomCode) {
        ws.close(1008, 'invalid_attachment');
        continue;
      }
      this.#sockets.set(attachment.id, ws);
      this.#ids.set(ws, attachment.id);
      this.#actor.attachSocket(attachment);
    }
    this.ctx.blockConcurrencyWhile(async () => {
      this.#nextAlarm = await this.ctx.storage.getAlarm();
      // Deadlines come from saved state, never from the time this object woke.
      this.#actor?.settleAfterRestore();
      await this.#applyAlarm();
    });
  }

  #ensureSchema(): void {
    if (this.#schemaReady) return;
    this.ctx.storage.sql.exec('CREATE TABLE IF NOT EXISTS room_state (id INTEGER PRIMARY KEY CHECK(id=1), data TEXT NOT NULL)');
    this.#schemaReady = true;
    this.#storageUsed = true;
  }

  #activate(code: string): RoomActor {
    if (this.#actor && this.#roomCode === code) return this.#actor;
    this.#roomCode = code;
    this.#actor = new RoomActor(code, {
      now: () => Date.now(),
      // match ids feed the per-match host secret: drawn from the platform CSPRNG, not Math.random
      random: () => crypto.getRandomValues(new Uint32Array(1))[0]! / 2 ** 32,
      sha256Hex: (text) => createHash('sha256').update(text).digest('hex'),
      seatSecret: this.env.MATCH_SEAT_SECRET,
      signSeatToken,
      // where a room's match runs: in the host commander's browser (docs/MULTIPLAYER-V2.md §13); the Worker carries no game traffic
      matchHost: createP2pMatchHost(),
      send: (socketId, message) => this.#send(socketId, message),
      closeSocket: (socketId, reason) => this.#close(socketId, reason),
      schedule: (atMs) => { this.#alarmWanted = atMs; },
      persist: () => this.#persist(),
      // P1b: the runtime's record of the socket's newest auto-answered keepalive (never a handled message).
      keepaliveAt: (socketId) => {
        const ws = this.#sockets.get(socketId);
        return ws ? this.ctx.getWebSocketAutoResponseTimestamp(ws)?.getTime() ?? null : null;
      },
      // P1b: the trailing edge of a coalesced room_state on this object's own timer — a pending timer keeps the
      // object awake (docs: scheduled callbacks prevent hibernation), and it is not an alarm, so not a request.
      defer: (callback, delayMs) => { setTimeout(callback, delayMs); },
      // §13.14: one grant per admitted request, minted from the Worker's secrets (STUN only while they are unset).
      relayCredentials: () => (this.#relay ??= createRelayIssuer({ env: pickRelayEnv(this.env) })).issue(),
      log: (level, message, fields) => console[level === 'error' ? 'error' : level === 'warn' ? 'warn' : 'log'](message, fields),
    });
    return this.#actor;
  }

  #send(socketId: string, message: RoomEnvelope): void {
    const ws = this.#sockets.get(socketId);
    if (!ws || ws.readyState !== WebSocket.OPEN) return;
    try { ws.send(new TextEncoder().encode(JSON.stringify(message))); } catch { /* its close handler detaches */ }
  }

  /**
   * Retire a socket: detached at once, closed from a zero-delay timer once the current event is over. Inside one
   * event, sending to the socket that delivered the message, awaiting storage (`setAlarm`) and then closing that
   * socket crashed the Workers runtime (kj "Promise callback destroyed itself"; bisected 2026-09-28 on the last
   * commander's `room_leave`: its ack, the lost end re-arming the alarm from 30 s to 24 h, its close — any two of
   * the three are fine). Closing from a timer keeps the ack ahead of the close and the close out of the event.
   */
  #close(socketId: string, reason: string): void {
    const ws = this.#sockets.get(socketId);
    this.#sockets.delete(socketId);
    if (ws) {
      this.#ids.delete(ws);
      this.#pendingCloses.push({ ws, reason });
    }
  }

  #flushCloses(): void {
    if (this.#pendingCloses.length === 0) return;
    const pending = this.#pendingCloses.splice(0);
    setTimeout(() => {
      for (const { ws, reason } of pending) {
        try { ws.close(1000, reason); } catch { /* already closed */ }
      }
    }, 0);
  }

  /** The actor's whole durable state as one row; an empty room with no sockets deallocates. */
  #persist(): void {
    this.#ensureSchema();
    const actor = this.#actor;
    if (!actor || (actor.snapshot === null)) {
      this.ctx.storage.sql.exec('DELETE FROM room_state WHERE id=1');
      return;
    }
    this.ctx.storage.sql.exec(
      'INSERT INTO room_state (id,data) VALUES (1,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data',
      JSON.stringify(actor.exportState()),
    );
  }

  #attach(ws: WebSocket, socketId: string): void {
    const record = this.#actor?.socketRecord(socketId);
    if (!record) return;
    const attachment: SocketAttachment = { version: 2, roomCode: this.#roomCode, ...record };
    ws.serializeAttachment(attachment);
  }

  /** Every event ends here (eventEnd.ts): the alarm applied after the work, the retired sockets closed whatever happened. */
  #endEvent<T>(work: () => T | Promise<T>): Promise<T> {
    return endEvent(work, { applyAlarm: () => this.#applyAlarm(), flushCloses: () => this.#flushCloses() });
  }

  async #applyAlarm(): Promise<void> {
    const wanted = this.#alarmWanted === undefined ? (this.#actor?.nextDeadline() ?? null) : this.#alarmWanted;
    this.#alarmWanted = undefined;
    if (wanted === null) {
      if (this.#nextAlarm !== null) await this.ctx.storage.deleteAlarm();
      this.#nextAlarm = null;
      // Only an empty room with no live socket may deallocate (eventEnd.ts mayDeallocate, PadPair's rule too); storage
      // input gates serialize this with admissions.
      const actor = this.#actor;
      if (mayDeallocate({ holdsState: !actor || !actor.empty, actorSockets: actor?.socketCount ?? 0, alarmWanted: false, storageUsed: this.#storageUsed })) {
        await this.ctx.storage.deleteAll();
        this.#schemaReady = false;
        this.#storageUsed = false;
      }
      return;
    }
    if (this.#nextAlarm === null || Math.abs(wanted - this.#nextAlarm) > 500) {
      this.#storageUsed = true;
      await this.ctx.storage.setAlarm(wanted);
      this.#nextAlarm = wanted;
    }
  }

  async fetch(request: Request): Promise<Response> {
    const route = parseRoomRoute(new URL(request.url).pathname);
    if (!route || route.match || (this.#roomCode && this.#roomCode !== route.code)) return json({ error: 'invalid_room_route' }, 404);
    if (!allowedOrigin(request, this.env.ALLOWED_ORIGINS)) return json({ error: 'origin_forbidden' }, 403);
    if (!isWebSocketUpgrade(request)) return json({ error: 'websocket_required' }, 426);
    // fail closed (security audit 2026-10-22): every match's host secret is sha256(MATCH_SEAT_SECRET:matchId), so an
    // absent or short root would let any seat derive it from its own match_start; the Node room services refuse the same
    if (!isUsableSeatSecret(this.env.MATCH_SEAT_SECRET)) {
      console.error('room refused: MATCH_SEAT_SECRET is unset or shorter than 16 characters (wrangler secret put MATCH_SEAT_SECRET)');
      return json({ error: 'room_unconfigured' }, 503);
    }
    const actor = this.#activate(route.code);
    let pending = 0;
    for (const socketId of this.#sockets.keys()) if (!actor.socketRecord(socketId)?.playerId) pending++;
    if (this.ctx.getWebSockets().length >= MAX_SOCKETS || pending >= MAX_PENDING_SOCKETS) return json({ error: 'room_connections_full' }, 429);
    return this.#endEvent(() => {
      const pair = new WebSocketPair();
      const ws = pair[1];
      const socketId = crypto.randomUUID();
      this.ctx.acceptWebSocket(ws);
      this.#sockets.set(socketId, ws);
      this.#ids.set(ws, socketId);
      actor.handleOpen(socketId);
      this.#attach(ws, socketId);
      return new Response(null, { status: 101, webSocket: pair[0] });
    });
  }

  async webSocketMessage(ws: WebSocket, data: string | ArrayBuffer): Promise<void> {
    const socketId = this.#ids.get(ws);
    const actor = this.#actor;
    if (!socketId || !actor) {
      // a socket already retired in this event closes with its own reason
      if (!this.#pendingCloses.some((pending) => pending.ws === ws)) ws.close(1008, 'resume_denied');
      return;
    }
    const text = frameText(data);
    await this.#endEvent(async () => {
      if (text === null) {
        this.#close(socketId, 'invalid_payload');
        actor.handleClose(socketId);
        return;
      }
      await actor.handleMessage(socketId, text);
      if (this.#sockets.has(socketId)) this.#attach(ws, socketId);
    });
  }

  async webSocketClose(ws: WebSocket, code = 1000, reason = ''): Promise<void> {
    await this.#endEvent(() => {
      const socketId = this.#ids.get(ws);
      if (!socketId) return;
      this.#sockets.delete(socketId);
      this.#ids.delete(ws);
      this.#actor?.handleClose(socketId);
      // Complete the client's close handshake (the hibernation API leaves it to the object): without the
      // echo a `ws` client waited 10 s for an abnormal 1006 on every room leave (measured 2026-09-25). A socket
      // the object closed itself (#close) needs no echo; a close without a status (1005) cannot be echoed and is
      // left to the runtime (echoing it as 1000 crashed the runtime under vitest, 2026-09-28).
      try { ws.close(code, reason); } catch { /* already closed, or a code the runtime refuses to echo */ }
    });
  }

  async webSocketError(ws: WebSocket): Promise<void> {
    await this.webSocketClose(ws);
  }

  async alarm(): Promise<void> {
    this.#nextAlarm = null;
    await this.#endEvent(async () => { if (this.#actor) await this.#actor.tick(); });
  }
}
