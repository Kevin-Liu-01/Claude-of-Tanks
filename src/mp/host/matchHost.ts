/**
 * The browser host runtime (P2 client lane, 2026-09-28; docs/MULTIPLAYER-V2.md §13), main thread: when the room names
 * this seat as host (`match_start.hostId === me`, or a later `host_changed`), it spawns the actor's thread through a
 * port (a Worker in the browser, the in-process core in the receipts), boots it with the plan, the secret and — on a
 * migration — the retained state, accepts every peer's WebRTC offer through the room (`rtcClientLink`'s acceptor) and
 * bridges each opened channel to the Worker as a numbered link (frames as transferred buffers, the channel's
 * bufferedAmount reported as backpressure), plays its own seat through the loopback pair (its client end is the
 * transport the host's MatchClient uses, the server end feeds link 0), forwards the actor's reports to the room
 * (`match_report`), and samples its uplink and peer count for the status model.
 */
import { isUsableSeatSecret } from '../../../server/match/seatClaims.ts';
import { createLoopbackPair } from '../transport/loopbackTransport.ts';
import type { LoopbackPair } from '../transport/loopbackTransport.ts';
import { Listeners } from '../transport/transport.ts';
import type { Transport, Unsubscribe } from '../transport/transport.ts';
import type { RtcIceConfig, RtcPeerConnectionFactory, Signaler } from '../transport/webRtcTransport.ts';
import { createRtcHostAcceptor } from '../match/rtcClientLink.ts';
import type { RtcClientLink, RtcHostAcceptor, RtcHostAcceptorStats } from '../match/rtcClientLink.ts';
import { CLOSE_REASON, MESSAGE_TYPE } from '../wire/constants.ts';
import { encodeMessage } from '../wire/codec.ts';
import type { CloseReasonId } from '../wire/constants.ts';
import { HOST_LOOPBACK_PEER, bootHoldNoticeMs } from './hostProtocol.ts';
import { ELECTED_HOST_BOOT_MS, RESUME_HOLD_MS } from '../match/recovery.ts';
import { reportSimKernels } from '../../world/simKernelsReport.ts';
import type { HostBootConfig, HostCoreStats, HostMatchReport, HostPort, HostToWorkerMessage, WorkerToHostMessage } from './hostProtocol.ts';

type MatchHostState = 'idle' | 'booting' | 'live' | 'stopped' | 'failed';

/**
 * The runtime's moves (audit M1/M3, 2026-11-02): setState refused only a move to the same state, so a `ready` already in
 * flight across the thread boundary when the session stopped the host (or one landing just after the boot timeout)
 * moved a stopped or failed host to `live`: its drain no longer held back the stopped actor's reports, it overwrote the
 * page's kernels report and boot timings, and a later stop() emitted `stopped` again. Stopped and failed are terminal.
 * A live host still fails (review round 2): the browser port reports a Worker `error` at any point of its life as
 * `boot_failed` (browserHostPort.ts), and that host must be torn down, not left live with a dead thread.
 */
const HOST_MOVES: Readonly<Record<MatchHostState, readonly MatchHostState[]>> = Object.freeze({
  idle: ['booting', 'failed', 'stopped'],
  booting: ['live', 'failed', 'stopped'],
  live: ['stopped', 'failed'],
  stopped: [],
  failed: [],
});

interface MatchHostRoomPort {
  signaler: Signaler;
  /** The host's report to the room (a `room_command`); rejections are logged, never fatal. */
  reportMatch(report: HostMatchReport): Promise<unknown>;
}

interface MatchHostOptions {
  playerId: string;
  /** The room's current host generation (the acceptor refuses offers for any other). */
  generation: () => number;
  room: MatchHostRoomPort;
  /** The actor's thread: a Worker port in the browser (browserHostPort.ts), the in-process core's port in Node. */
  createPort: () => HostPort<HostToWorkerMessage, WorkerToHostMessage>;
  ice?: RtcIceConfig | (() => Promise<RtcIceConfig> | RtcIceConfig);
  createPeerConnection?: RtcPeerConnectionFactory;
  maxPeers?: number;
  clock?: () => number;
  setTimer?: (callback: () => void, delayMs: number) => unknown;
  clearTimer?: (handle: unknown) => void;
  onLog?: (level: 'info' | 'warn' | 'error', message: string, fields?: Record<string, unknown>) => void;
  /** How long the boot may take before it fails (the Worker chunk, the manifest, the world). */
  bootTimeoutMs?: number;
}

interface MatchHostStats {
  state: MatchHostState;
  generation: number;
  peersConnected: number;
  relayed: number;
  uplinkBytesPerS: number;
  tick: number;
  phase: string;
  reports: number;
  core: HostCoreStats | null;
  /** The acceptor's counters (offers, answers, refusals, recoveries, timeouts); null once the host stopped (P3b). */
  acceptor: RtcHostAcceptorStats | null;
}

export interface MatchHost {
  readonly state: MatchHostState;
  /** The host's own seat rides this transport (the loopback pair's client end). */
  readonly transport: Transport;
  readonly generation: number;
  readonly peersConnected: number;
  readonly relayed: number;
  readonly uplinkBytesPerS: number;
  /** Snapshots the actor skipped for slow peers, as of the newest core stats (P3b). */
  readonly snapshotSkips: number;
  /** A migrated host's resume hold, as of the newest core stats (the core posts them when the hold ends). */
  readonly resumeHold: HostCoreStats['resumeHold'];
  readonly lastReport: HostMatchReport | null;
  readonly acceptor: RtcHostAcceptor | null;
  /**
   * Boot the actor with `config`; resolves once it runs (rejects when the boot failed or timed out). The port and the
   * acceptor exist from construction, so peers offering before the boot is done are answered, told their HELLOs wait for
   * the boot (wire HOLD), and their frames wait.
   */
  start(config: HostBootConfig): Promise<void>;
  /** One display frame: deliver the loopback frames, sample the uplink, report pressure. */
  pump(nowMs?: number): void;
  requestStats(): void;
  stats(): MatchHostStats;
  /** The room removed `playerId` mid-match (kick or leave): drop its peer link and refuse its seat token. */
  revokeSeat(playerId: string): void;
  stop(reason?: CloseReasonId, detail?: string): void;
  onState(listener: (state: MatchHostState, detail: string) => void): Unsubscribe;
}

const PRESSURE_INTERVAL_MS = 100;
const UPLINK_WINDOW_MS = 1000;
// the elected host's boot bound a held seat's stall clock allows for (recovery.ts MIGRATION_WELCOME_ALLOWANCE_MS)
const DEFAULT_BOOT_TIMEOUT_MS = ELECTED_HOST_BOOT_MS;
const PORT_CLOSE_GRACE_MS = 500;

export function createMatchHost({
  playerId,
  generation,
  room,
  createPort,
  ice,
  createPeerConnection,
  maxPeers,
  clock = () => (typeof performance === 'object' ? performance.now() : Date.now()),
  setTimer = (callback, delayMs) => setTimeout(callback, delayMs),
  clearTimer = (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
  onLog = () => {},
  bootTimeoutMs = DEFAULT_BOOT_TIMEOUT_MS,
}: MatchHostOptions): MatchHost {
  if (typeof playerId !== 'string' || !playerId) throw new TypeError('the host player id is required');
  if (typeof generation !== 'function') throw new TypeError('the generation reader is required');
  const stateListeners = new Listeners<{ state: MatchHostState; detail: string }>();
  let state: MatchHostState = 'idle';
  let port: HostPort<HostToWorkerMessage, WorkerToHostMessage> | null = null;
  let unsubscribePort: Unsubscribe | null = null;
  let acceptor: RtcHostAcceptor | null = null;
  let config: HostBootConfig | null = null;
  let pair: LoopbackPair | null = null;
  let ready = false;
  let lastReport: HostMatchReport | null = null;
  let coreStats: HostCoreStats | null = null;
  let reports = 0;
  let peerSeq = HOST_LOOPBACK_PEER;
  // heard: the link's first frame came (the boot's HOLD notice answers that one, bootHoldNotice)
  const bridges = new Map<number, { link: RtcClientLink; playerId: string; lastPressure: number; heard: boolean }>();
  const queuedLoopback: Uint8Array<ArrayBuffer>[] = [];
  let bootTimer: unknown = null;
  /** When start() began the boot (clock()); null before it. */
  let bootStartedAtMs: number | null = null;
  let lastPressureMs = -Infinity;
  let uplinkWindowStartMs: number | null = null;
  let uplinkWindowBytes = 0;
  let uplinkBytesPerS = 0;
  let startPromise: Promise<void> | null = null;

  const canMove = (next: MatchHostState): boolean => HOST_MOVES[state].includes(next);
  /** The one writer of `state`: a move the table does not allow is ignored (false). */
  const setState = (next: MatchHostState, detail = ''): boolean => {
    if (!canMove(next)) return false;
    state = next;
    stateListeners.emit({ state: next, detail });
    return true;
  };

  const post = (message: HostToWorkerMessage, transfer?: ArrayBuffer[]): void => { port?.post(message, transfer); };

  /**
   * The boot's HOLD notice (wire HOLD; round 3 B1/X6, round 4 F0): what a seat hears when its first frame, its HELLO,
   * reaches this host before the actor runs (`ready`): its HELLO waits at most what is left of the boot's bound, then a
   * resume's hold (bootHoldNoticeMs; a boot not yet asked for may hold). This runtime is its one teller, to every link
   * alike, its own loopback seat and each bridged peer: it owns the bound (its timer fails the boot) and it runs on the
   * main thread, whatever the Worker is doing. The core tells only its resume hold, once its actor runs (matchHostCore.ts
   * noticeHeld). Before, a peer's boot notice was the core's: this thread only posted the peer's frames to the Worker, so
   * a Worker still evaluating its chunk (a slow device, a cold cache) told the seat nothing, and on a kept host's link,
   * which allows nothing past the stall clock before a word (MatchClient: the room's same generation), the seat asked for
   * a fresh link 5 s into the boot.
   */
  const bootHoldNotice = (): Uint8Array => {
    const bootLeftMs = bootStartedAtMs === null ? bootTimeoutMs : bootTimeoutMs - (clock() - bootStartedAtMs);
    return encodeMessage({ type: MESSAGE_TYPE.HOLD, holdMs: bootHoldNoticeMs(bootLeftMs, RESUME_HOLD_MS, config) });
  };
  /** A seat's first frame now waits for the boot: the host is not live yet, nor gone (its links are dropped then). */
  const holdsForBoot = (): boolean => !ready && (state === 'idle' || state === 'booting');

  // ------------------------------------------------------------ the host's own seat over the loopback pair

  const loopback = createLoopbackPair({ clock, connectDelayMs: 0 });
  pair = loopback;
  loopback.server.open();
  loopback.server.onFrame((bytes) => {
    if (!ready) {
      // the host's own seat waits here for the boot, its frames queued until the core runs the actor; its first word hears
      // how long at most (bootHoldNotice), as a peer's does
      if (!queuedLoopback.length && holdsForBoot()) loopback.server.send(bootHoldNotice());
      queuedLoopback.push(bytes.slice());
      return;
    }
    const copy = bytes.slice();
    post({ type: 'link_frame', peer: HOST_LOOPBACK_PEER, bytes: copy.buffer }, [copy.buffer]);
  });
  loopback.server.onState((change) => {
    if (change.state === 'closed' && ready) post({ type: 'link_close', peer: HOST_LOOPBACK_PEER });
    // The host's own client reconnected (its stall recovery after a long task on this tab, 2026-10-11): a fresh connection
    // is a fresh link — the core retires the old one and gates the new HELLO. Before, link 0 stayed attached, the second
    // HELLO met UNEXPECTED_MESSAGE and the host's own seat hung in 'handshaking' while the match ran on without it.
    else if (change.state === 'open' && change.resumed && ready) post({ type: 'link_open', peer: HOST_LOOPBACK_PEER, label: 'host', playerId });
  });

  // ------------------------------------------------------------ peers

  const bridge = (link: RtcClientLink, peerId: string): void => {
    const peer = ++peerSeq;
    const entry = { link, playerId: peerId, lastPressure: 0, heard: false };
    bridges.set(peer, entry);
    post({ type: 'link_open', peer, label: link.label, playerId: peerId });
    link.onMessage((bytes) => {
      // a peer's first word before the actor runs: told here, at once, that the boot holds it (bootHoldNotice), then passed
      // on to the core, which keeps it until its actor runs
      if (!entry.heard) {
        entry.heard = true;
        if (holdsForBoot()) {
          try { link.send(bootHoldNotice()); } catch { /* the channel closed under the send; its close follows */ }
        }
      }
      const copy = bytes.slice();
      post({ type: 'link_frame', peer, bytes: copy.buffer }, [copy.buffer]);
    });
    link.onClose(() => {
      if (bridges.delete(peer)) post({ type: 'link_close', peer });
    });
  };

  const receive = (message: WorkerToHostMessage): void => {
    switch (message.type) {
      case 'ready':
        // only a booting host goes live: a ready from a thread this host already stopped or failed is its last word
        if (ready || !canMove('live')) return;
        ready = true;
        if (bootTimer !== null) { clearTimer(bootTimer); bootTimer = null; }
        post({ type: 'link_open', peer: HOST_LOOPBACK_PEER, label: 'host', playerId });
        for (const bytes of queuedLoopback.splice(0)) post({ type: 'link_frame', peer: HOST_LOOPBACK_PEER, bytes: bytes.buffer }, [bytes.buffer]);
        setState('live', message.resumed ? 'resumed' : 'started');
        onLog('info', 'host live', { tick: message.tick, entities: message.entities, resumed: message.resumed });
        // what the host's authority steps on; a failed load of the kernels is reported, never silent
        if (message.kernels) reportSimKernels('host', message.kernels);
        // the boot's timings beside the entry's own trace (window.__NETWORK_LOAD), for the probes
        if (message.timings) (globalThis as { __HOST_BOOT?: unknown }).__HOST_BOOT = message.timings;
        return;
      case 'boot_failed':
        if (bootTimer !== null) { clearTimer(bootTimer); bootTimer = null; }
        onLog('error', 'host boot failed', { error: message.error });
        fail(message.error);
        return;
      case 'link_send': {
        const bytes = new Uint8Array(message.bytes);
        if (message.peer === HOST_LOOPBACK_PEER) {
          pair?.server.send(bytes);
          pair?.pump(clock());
          return;
        }
        const entry = bridges.get(message.peer);
        if (!entry || entry.link.closed) return;
        try { entry.link.send(bytes); } catch { /* the channel closed under the send; its close follows */ }
        return;
      }
      case 'link_close': {
        if (message.peer === HOST_LOOPBACK_PEER) { pair?.server.close('server', message.detail); return; }
        const entry = bridges.get(message.peer);
        if (!entry) return;
        bridges.delete(message.peer);
        entry.link.close(message.reason, message.detail);
        return;
      }
      case 'report': {
        lastReport = message.report;
        reports++;
        // (battle-spikes-253) Once this seat stopped hosting (a leave, a migration away, a Garage return), the core's
        // drain still posts the stopped actor's last heartbeat. It reaches the room after the departure the session sent
        // on the same stop (declineHost, or the host_changed that stopped it), so the room refuses it: host_only where
        // another seat took the match, invalid_command where it ended. Two warnings on every room leave (nav-perf's
        // census). Only a report that carries the end is still the room's business after a stop.
        const draining = state === 'stopped' || state === 'failed';
        if (draining && message.report.phase !== 'ended') return;
        void Promise.resolve(room.reportMatch(message.report)).catch((error: unknown) => {
          onLog(draining ? 'info' : 'warn', 'match report refused', { error: error instanceof Error ? error.message : String(error) });
        });
        return;
      }
      case 'stats':
        coreStats = message.stats;
        return;
      case 'log':
        onLog(message.level, message.message, message.fields);
        return;
      default:
        return;
    }
  };

  const fail = (detail: string): void => {
    if (!setState('failed', detail)) return;
    teardown();
  };

  /**
   * The runtime goes away (its owner leaves the battle, migrates onto another host, or disposes): the peers' channels
   * are dropped WITHOUT a wire CLOSE, so their clients read a lost link and wait for the room's election — the match
   * continues on the next host. A match that ended closes its links through the actor's own stop, with MATCH_ENDED.
   */
  const teardown = (): void => {
    acceptor?.close(null, 'host stopped');
    acceptor = null;
    for (const [peer, entry] of bridges) { bridges.delete(peer); entry.link.abandon(); }
    if (pair && pair.server.state !== 'closed') pair.server.close('server', 'host stopped');
    if (bootTimer !== null) { clearTimer(bootTimer); bootTimer = null; }
    const closing = port;
    const off = unsubscribePort;
    port = null;
    unsubscribePort = null;
    if (closing) {
      // Let the actor's stop and its final report drain before the thread goes.
      setTimer(() => { off?.(); closing.close(); }, PORT_CLOSE_GRACE_MS);
    }
  };

  // The thread and the acceptor come up at once: a peer that offers before the boot is done (the room's election reaches
  // every seat together) is answered now, its link bridged, its HELLO told the boot holds it (bootHoldNotice, from this
  // thread, whatever the Worker is doing), its frames held by the core until the actor runs.
  let spawnError: Error | null = null;
  try {
    port = createPort();
    unsubscribePort = port.onMessage(receive);
    acceptor = createRtcHostAcceptor({
      signaler: room.signaler, hostId: playerId, generation, ice, createPeerConnection,
      ...(maxPeers !== undefined ? { maxPeers } : {}),
      onLink: (link, peer) => bridge(link, peer.playerId),
      clock, setTimer, clearTimer,
    });
  } catch (error) {
    spawnError = error instanceof Error ? error : new Error(String(error));
  }

  function start(next: HostBootConfig): Promise<void> {
    if (startPromise) return startPromise;
    startPromise = new Promise<void>((resolve, reject) => {
      if (spawnError) { fail(spawnError.message); reject(spawnError); return; }
      if (state !== 'idle') { reject(new Error(`host is ${state}`)); return; }
      if (!next || !isUsableSeatSecret(next.hostSecret)) { const error = new TypeError('a boot config with the host secret is required'); fail(error.message); reject(error); return; }
      config = next;
      bootStartedAtMs = clock();
      setState('booting', 'boot');
      const off = stateListeners.add(({ state: current, detail }) => {
        if (current === 'live') { off(); resolve(); }
        else if (current === 'failed' || current === 'stopped') { off(); reject(new Error(detail || current)); }
      });
      // the bound the seats are told their HELLOs wait for (bootHoldNotice): past it the boot fails, the links are dropped
      // (teardown) and the room elects another seat
      bootTimer = setTimer(() => { bootTimer = null; if (!ready) fail('host boot timed out'); }, bootTimeoutMs);
      post({ type: 'boot', config: next });
    });
    return startPromise;
  }

  function pump(nowMs: number = clock()): void {
    pair?.pump(nowMs);
    if (!ready || !acceptor) return;
    if (nowMs - lastPressureMs >= PRESSURE_INTERVAL_MS) {
      lastPressureMs = nowMs;
      for (const [peer, entry] of bridges) {
        const pressure = entry.link.bufferedAmount;
        if (pressure !== entry.lastPressure) { entry.lastPressure = pressure; post({ type: 'link_pressure', peer, bufferedAmount: pressure }); }
      }
    }
    if (uplinkWindowStartMs === null) { uplinkWindowStartMs = nowMs; uplinkWindowBytes = acceptor.bytesSent; return; }
    const elapsedMs = nowMs - uplinkWindowStartMs;
    if (elapsedMs >= UPLINK_WINDOW_MS) {
      uplinkBytesPerS = (acceptor.bytesSent - uplinkWindowBytes) * 1000 / elapsedMs;
      uplinkWindowStartMs = nowMs;
      uplinkWindowBytes = acceptor.bytesSent;
    }
  }

  function stop(reason: CloseReasonId = CLOSE_REASON.ROOM_CLOSED, detail = ''): void {
    if (!canMove('stopped')) return;
    post({ type: 'stop', reason, detail });
    setState('stopped', detail || 'stopped');
    teardown();
  }

  return {
    get state() { return state; },
    transport: loopback.client,
    get generation() { return config?.generation ?? generation(); },
    get peersConnected() { return acceptor?.connected ?? 0; },
    get relayed() { return acceptor?.relayed ?? 0; },
    get uplinkBytesPerS() { return uplinkBytesPerS; },
    get snapshotSkips() { return coreStats?.snapshotSkips ?? 0; },
    get resumeHold() { return coreStats?.resumeHold ?? null; },
    get lastReport() { return lastReport; },
    get acceptor() { return acceptor; },
    start,
    pump,
    requestStats: () => post({ type: 'stats' }),
    revokeSeat(playerId) {
      post({ type: 'seat_revoke', playerId });
      acceptor?.drop(playerId, CLOSE_REASON.ROOM_CLOSED, 'removed from the room');
    },
    stats: () => ({
      state, generation: config?.generation ?? generation(), peersConnected: acceptor?.connected ?? 0, relayed: acceptor?.relayed ?? 0, uplinkBytesPerS,
      tick: lastReport?.tick ?? 0, phase: lastReport?.phase ?? 'loading', reports, core: coreStats, acceptor: acceptor?.stats() ?? null,
    }),
    stop,
    onState: (listener) => stateListeners.add(({ state: next, detail }) => listener(next, detail)),
  };
}

/**
 * (2026-11-02 audit S3) The host runtime's states as a runtime list: the multiplayer harnesses import it
 * (tools/mp-states.mjs) instead of spelling the words; tools/mp-states.selftest.mjs pins it to MatchHostState.
 */
export const MATCH_HOST_STATES = Object.freeze(
  ['idle', 'booting', 'live', 'stopped', 'failed'] as const satisfies readonly MatchHostState[]);
