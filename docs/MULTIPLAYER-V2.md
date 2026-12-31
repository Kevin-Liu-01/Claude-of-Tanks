# Multiplayer v2 — the redesign charter

Owner's brief (2026-09-24): redesign multiplayer from first principles — up to 14v14, rooms that
never close, first-time entry that does not fail, no lag, the cleanest code, built from scratch.

This document is the program's charter: what the current design cannot do, the target
architecture, the numbers it is sized to, the phases with their acceptance gates, and the
decisions that are the owner's. The v1 stack this program replaced left the tree with the cutover
of 2026-09-29 (§13.10); its architecture document survives only in Git history.

## 1. Requirements

| # | Requirement | Acceptance (measured, not claimed) |
|---|---|---|
| R1 | Up to 14v14 (28 commanders) plus spectators in one room, any battle rule | a 28-client headless soak and a rendered 14v14 live-combat certification pass (`test:net:v2:*`) |
| R2 | A room never closes because a player, including its creator, leaves; a match never ends because one client stalls | room admin migrates; the authority is a server; a killed creator tab leaves the match running for everyone else |
| R3 | First-time entry succeeds on an ordinary laptop or phone on a home connection, and when it cannot, the player sees why in one sentence and one action | telemetry-backed entry funnel; a pristine-profile entry soak on the production build; every boot failure surface has a receipt |
| R4 | No perceptible lag: local movement has zero input latency, remote tanks move smoothly, shots land where the reticle was | server tick 60 Hz, snapshots 30 Hz with interest management, client prediction with ≤ 1 frame reconciliation, lag-compensated hit registration, adaptive interpolation buffer; the soak's pose-step, correction and hit-registration gates |
| R5 | Clean code: one strict layered module tree per side, typed wire schema from one source, no browser-host authority, no duplicate paths | `src/mp/` + `server/match/` + `cloudflare/rooms/`; v1 `src/net` retired after cutover; receipts per module |

## 2. Why v1 cannot get there (first-principles reading)

The v1 stack (retired at the cutover, §13.10) runs the match authority in one player's
browser and fans out over WebRTC data channels; a Cloudflare Durable Object relays signaling;
TURN credentials come from `/api/ice`. It was built for 2v2 to 7v7 between friends and is
verified to 14 players. Its limits follow from where the authority lives, not from bugs:

- **The host's laptop is the server.** A 60 Hz simulation of 28 tanks with world collision, plus
  28 outgoing viewer-specific snapshot streams, plus rendering its own game, on a machine with a
  home upload link. 14v14 cannot be served from a browser; a stalled host stalls everyone.
- **The room is the host.** "A v1 browser-hosted room closes if its host leaves" is the documented
  contract, and there is no host migration. R2 is impossible by construction.
- **Every pair of friends must traverse NAT.** WebRTC peer paths need ICE, STUN and a TURN relay;
  a friend behind a strict NAT or a blocked UDP path fails at the last step of entry, after the
  whole game has loaded. A server with a public endpoint removes this class entirely.
- **The start barrier.** The match starts when every peer reports READY; a slow or failing cold
  client holds or breaks the start for all. R3 needs a start that no single client can block.
- **No field telemetry.** Nothing reports why a friend's entry failed; every report is anecdotal.

### 2.1 What the code says (audit of 2026-09-24)

- **Production topology.** Only solo, private and LAN exist (`src/net/playMode.ts`); "ranked" is
  remapped to private. Private rooms: browser host authority, WebRTC (`cot-match-v1` reliable,
  `cot-state-v1` unreliable), TURN from `/api/ice`. Signaling is the Cloudflare Durable Object
  (`cloudflare/signaling/src/privateRoom.ts`, cut over 2026-09-05); `api/signal.ts` now answers
  410 `signaling_moved` and the Redis room store is dead code. The dedicated match server
  (`server/dedicatedMatchServer.ts`: one process, many matches on an 8 ms global interval, ranked
  HTTP only, no rooms/lobby/spectators/rematch/chat) is not deployed for players.
- **Caps.** `MAX_PLAYERS = 14` is hardcoded independently in `src/net/protocol.ts:13`,
  `server/roomStore.ts:330`, `server/distributedRoomStore.ts:615` and
  `cloudflare/signaling/src/privateRoom.ts:308`; team size 7 in `src/net/lobby.ts`;
  `MAX_ENTITIES = 32` in the codec — 14v14 has no headroom for bots.
- **The bandwidth wall.** `snapshotWireCodec.ts` is JSON text, deltas are whole rows (any changed
  entity ships all 30 columns), entity ids are 32-hex UUIDs, and `destroyedObstacleIndices` is
  re-sent in full every snapshot: ≈ 200 B per row, ≈ 6.6 KB per snapshot late in a match,
  × 20 Hz × 27 peers ≈ 28 Mbit/s upstream from one browser tab for 28 players (4–8 Mbit/s even at
  today's 14). `simulation.snapshot()` is re-captured per viewer every 50 ms and 80 full
  snapshots are retained per peer.
- **Netcode.** Prediction/reconciliation (`localTankPrediction.ts`, 250 ms replay horizon,
  bounded correction envelopes, hard snap above 7 m), an adaptive jitter buffer (85 → 220 ms on
  private rooms), and RTT-driven clock slew exist and are receipted — keep their design. There is
  **no lag compensation**: hits resolve in the host's present tick; a shooter's ping is paid as
  aim lead.
- **Rooms.** A host Leave or lease expiry deletes the room and broadcasts `host_left`; there is
  no migration (`lobby.ts` reassigns a lobby `hostId`, but the authority object lives in the
  departed tab). Seats are durable 24 h in the DO with a 90 s disconnect grace and 180 s idle
  lease; reconnect goes ICE-restart → signaling epoch rotation → new peer connection, 60 s window.
- **Failures on record.** Thirteen normalized room failure codes (`src/net/roomFailure.ts`);
  three scripted guest scenarios (cold entry, host-left, host-stall); one production outage
  (two players could not create a room — the Redis command quota, which drove the Cloudflare
  cutover). TURN failure degrades silently to "direct-only", which cannot traverse symmetric NAT.
  No Safari/iOS-specific handling anywhere in `src/net`.
- **Telemetry.** `@vercel/analytics` page views only, injected 3.8 s after boot; no `onerror`,
  no beacon, no custom events. A friend's failed join is rendered on their screen and transmitted
  nowhere.
- **Tests.** 59 receipts under `src/net`, 21 under `server`; soaks at 2, 4 and 14 pages; the
  "28 participants" figure in the docs is two separate 14-player runs. Nothing has ever exercised
  more than 14 seats in one room.
- **Keep:** `src/sim/authoritativeMatch.ts` (the renderer-free authority), the controls-only
  client contract and `protocol.ts` validation style, the per-viewer visibility filter as a
  security primitive, the prediction and jitter-buffer designs, `lobby.ts` as a pure policy model.
  **Replace:** the authority location, the codec, the per-viewer re-capture and snapshot history,
  the four seat caps, the host-tied room. **Add:** server-side rewind, client error reporting.

## 3. Target architecture

```
browser (src/mp/)                 Cloudflare Worker + Durable Object (cloudflare/rooms/)         Container (server/match/)
┌──────────────────────┐   wss   ┌──────────────────────────────┐   proxied ws   ┌──────────────────────────┐
│ RoomClient  ─────────┼────────►│ Room DO: code, seats, teams, │◄──────────────►│ MatchServer (Node)       │
│ MatchClient ─────────┼────────►│ readiness, chat, admin,      │  start/stop    │ authoritativeMatch.ts    │
│  prediction/interp   │         │ invites, 24 h persistence,   │  results       │ 60 Hz sim, 30 Hz snaps   │
│ EntryRuntime + beacon│  https  │ match handle, telemetry sink │                │ world collision shards   │
└──────────────────────┘         └──────────────────────────────┘                └──────────────────────────┘
        LAN / offline: the same MatchServer + an in-memory Room service run as one local Node helper.
```

**Room = Durable Object.** The room is a durable actor keyed by its code. It owns the lobby state
machine (seats, teams, readiness, settings, chat, invites, spectators, rematch), the admin role
(creator first, then the most senior connected seat — never a player's browser as authority),
reconnect leases, and the handle of the running match. It hibernates between messages, so an
idle room costs nothing and lives for 24 h after its last activity. This is the evolution of the
existing `PrivateRoom` DO (`cloudflare/signaling`), which already proves hibernation, SQLite
seat persistence, alarms and resume capabilities in production.

**Match = Container.** When the admin starts a match, the Room DO starts its container instance
(one per room, `@cloudflare/containers`, WebSocket proxied through the DO) and hands it the
ruleset, map, roster and seeds. The container runs the renderer-free authority the game already
has — `src/sim/authoritativeMatch.ts` with `server/dedicatedWorldCollision.ts` and the generated
per-map collision shards — at 60 Hz, publishes 30 Hz interest-managed snapshots, resolves hits
with lag compensation, fills empty seats with bots, and reports the verdict back to the DO. It
sleeps after the match; a rematch starts it again in the same room. Players, the creator
included, may come and go freely: the match is not theirs to keep alive.

**Client = `src/mp/`.** A new module tree with one contract per layer: `transport/` (WebSocket
frames, backpressure, reconnect), `wire/` (the binary schema and codecs), `room/` (RoomClient
state machine and UI adapter), `match/` (MatchClient: clock sync, input stream, snapshot buffer,
prediction and reconciliation, interpolation, event delivery), `entry/` (EntryRuntime: capability
gate, staged loading with timeouts and retries, version/reload handling, the telemetry beacon),
and `presentation/` (the bridge into the existing battle renderer, HUD and FX). Solo play keeps
its in-page composition; LAN uses the same client against a local helper.

**Server = `server/match/`.** One Node process per container: HTTP health + a WebSocket endpoint,
a `MatchActor` per room (only one per process on Cloudflare; N on a self-hosted VPS), fixed-step
loop with drift correction, the authority, the snapshot publisher, the lag-compensation history,
the bot controller, admission (seat tokens issued by the Room DO), and structured logs. The same
binary runs in Docker on Cloudflare, on a VPS behind Caddy (the existing `compose.multiplayer.yaml`
shape), and as the LAN helper.

## 4. Transport and netcode

**Transport.** WebSocket over TLS (binary frames), the only ingress Cloudflare Containers accept
and the path every browser, network and corporate proxy allows. Head-of-line blocking is
mitigated, not ignored: snapshots are small deltas, input frames are tiny and coalesced, the
server never queues more than one unsent snapshot per client (backpressure drops the stale one),
and the client's interpolation buffer absorbs a lost-then-retransmitted frame. The transport
layer is a contract (`open/send/close/onFrame/onState` with buffered-byte accounting), so a
WebTransport or WebRTC-to-server implementation can be added behind it without touching the
match code when a host that admits UDP is chosen.

**Clock.** The server stamps every snapshot with its tick and time; the client keeps a filtered
offset (median of the last 16 samples, outlier-rejected) and a measured RTT; both drive the
interpolation delay and the prediction horizon. No wall-clock time enters the simulation.

**Input.** The client samples controls every simulation tick (60 Hz), sends them in frames that
carry the last 3 ticks of controls (redundancy against loss), acknowledged by the tick echoed in
the next snapshot. The server applies inputs on their tick, tolerates ≤ 2 ticks of jitter with a
small adaptive input buffer, and treats stale, far-ahead or malformed frames as v1 did: rejected
without poisoning the stream. Fire and action edges repeat until acknowledged.

**Prediction.** The local tank runs the shared movement module ahead of the server; on each
snapshot the client rewinds to the acknowledged tick, re-applies unacknowledged inputs, and
corrects presentation with the bounded smoothing v1's `localTankPrediction.ts` established
(sub-0.25 m release, no hard snaps in the soak's gates). Own shots get immediate feedback under
the same "recent authority says ready" rule.

**Interpolation.** Remote entities render at `now − delay`, where `delay` adapts between 2 and 4
snapshot intervals from measured jitter and loss (67–133 ms at 30 Hz); extrapolation is capped
at one interval. Turret/gun angles interpolate on the shortest arc; velocities from the row give
hermite blending for the hull.

**Lag compensation.** The server keeps 400 ms of pose history per entity; a shot is resolved
against the world as the shooter saw it at `clientTime − interpolationDelay` (bounded to 250 ms of
rewind), so the reticle is truthful for both sides. Shell flight and armor stay authoritative.

**Interest management.** A viewer receives full-rate rows for entities it can see (spotting), its
own team at full rate, and nothing for hidden enemies (as v1: hidden coordinates never leave the
server). Rows are delta-coded against the last acknowledged snapshot; a keyframe goes every 2 s
or on a missing baseline.

**Budget (28 players, 30 Hz).** Full row ≈ 43 B (quantized: position 3×i32 mm, velocity 3×i16
cm/s, five angles u16, hp u16, reload/magazine/ammo u8–u16, flags u8, sparse ERA list); typical
delta row ≈ 12–20 B. Per client: keyframe ≈ 1.3 KB, delta snapshot ≈ 0.4–0.6 KB → 12–18 KB/s down,
< 3 KB/s up. Server egress for a full room ≈ 0.4–0.5 MB/s. Authority CPU: measured in phase 1
with 28 bots on the heaviest maps; the target is ≤ 6 ms per 60 Hz tick on one vCPU (a
`standard-2` instance) with headroom for shells and events.

## 5. Room lifecycle and persistence (R2)

- A room is created by any player; the creator holds **admin** (start, settings, kick, teams).
- Admin migrates automatically to the most senior connected seat when the admin disconnects
  for longer than the reconnect grace (30 s) and immediately on an explicit leave.
- Seats are durable for 24 h: a player who drops keeps the seat for 120 s of match time (the
  tank goes neutral, then is bot-driven until they return or the grace ends), and keeps the lobby
  seat until the room expires. Reconnect resumes with the private capability the v1 stores prove.
- A match runs to its verdict regardless of departures; if every human leaves, the container
  finishes the round against bots only if a spectator is present, else ends the match cleanly and
  records no result.
- Rematch reuses the room; the container restarts with the new seeds. The room expires 24 h
  after its last message. Nothing in the browser holds the room open.

## 6. Entry resilience (R3)

### 6.1 Why first entry fails today (audit of 2026-09-24)

Boot is one top-level-await module (`src/main.ts`, 3279 lines) behind an inline splash and an
inline chunk-recovery watchdog in `index.html`; 2.57 MB of eager JS (0.73 MB brotli) plus 103
module preloads; the world, fleet builders and combat shaders are paid on the first battle.
Ranked causes, with the evidence:

1. **No WebGL2 gate.** `engine/renderer.ts:61` constructs the renderer unguarded; three throws
   out of module evaluation, `index.html:602` spends two silent reloads and ends on "A game file
   did not load" — the same words as a missing chunk or a merely slow device.
2. **Boot watchdogs fire on healthy work.** `index.html:654/:658` show a retry at 30 s and force a
   reload at 60 s, including during the download/parse window where no stage heartbeat can run.
3. **Assets are not immutable.** `index.html` and `/assets/*.js` both ship
   `public, max-age=0, must-revalidate` (verified live); 104 blocking revalidations precede boot.
4. **The reveal budget throws.** `game/battleEntryLifecycle.ts:100-107` (1.5 s + 120 ms per
   vehicle) and `engine/frameScheduler.ts:68-77` (1000 ms paint) are wall-clock assertions about
   the user's GPU; on the network path `networkBattlePresentationRuntime.ts:655` turns them into
   a failed join while the peer keeps waiting.
5. **The ready barrier is all-or-nothing.** `matchRuntime.ts:981-996` needs every peer welcomed
   and ready; the waiting client gives up at 60 s with "Another player did not finish loading".
6. **Solo battle entry fails silently.** `soloBattleEntryRuntime.ts:83-89` logs and returns to
   the garage with no message.
7. **Texture-unit ceiling unverified.** The terrain material sits at 16 samplers and nothing
   reads `MAX_TEXTURE_IMAGE_UNITS`; a link failure on a 16-unit GL is unrecoverable by the
   black-scene watchdog (to be measured with a device-limit probe, not assumed).
8. **WebRTC blocked degrades silently.** `iceConfig.ts:56-64` falls back to an empty server list
   and the join dies 60 s later as a generic timeout.
9. **No production error signal** — `@vercel/analytics` page views only, injected 3.8 s in.
10. **Invite overhead.** The invite link pays a middleware shell fetch, the whole boot and the
    press-any-key gate before `autoJoin` starts; the host is already waiting.

Phase 0 fixes 1, 2, 3, 6, 8 and 9 on the v1 product now and softens 4; v2's entry runtime removes
5 and 10 by design (the server starts the match; a client joins the room while it loads).

The program's rules, independent of the audit's specifics:

1. **Telemetry first.** A tiny same-origin beacon (`/api/telemetry`, then a Worker sink) reports
   boot stages, timings, capability probes and the first error of a session — anonymous, no
   credentials, rate-limited, opt-out honoured. Without it every friend's failure is a rumour.
2. **A capability gate with words.** Before the heavy path: WebGL2, required extensions, texture
   units, memory class, storage availability, worker creation. Each failure maps to one sentence
   and one action ("Your browser blocks WebGL — enable hardware acceleration" / "Open in Chrome
   or Safari 17+"). A reduced tier is chosen up front for weak GPUs rather than measured mid-load.
3. **No client can block a start.** The admin starts the match; each client joins when it is
   ready (a protected spawn state on arrival, the same as a reconnect); a client whose load fails
   sees the reason and a retry while the match continues for everyone else.
4. **Every awaited stage has a timeout and a retry.** Chunk imports, world builds, texture
   sources, ICE/room requests; a hashed-chunk 404 after a redeploy triggers a one-time reload of
   the new build instead of a broken screen.
5. **The first error is the message.** A global error/unhandled-rejection boundary renders the
   entry error surface with the stage that failed; nothing ever stays a spinner.

### 6.2 Phase 0 — what landed (2026-09-25, branch `mp/entry-resilience`, deploy 89)

Documented in `docs/ENTRY-RESILIENCE.md`; the summary:

- **Telemetry.** `api/telemetry.ts` (POST, same-origin allowlist, 4 KB cap, salted-hash token
  bucket, bounded schema, PII field names refused, one JSON log line per event, and an LPUSH /
  LTRIM 5000 / 30-day EXPIRE window on the Upstash REST store when its variables are configured
  — production has them) and `src/entry/telemetry.ts` (no game imports, batched `sendBeacon`,
  per-session caps; off with `?telemetry=off`, the Settings › Graphics › Diagnostics toggle,
  Do-Not-Track / GPC, webdriver and self-hosted builds). Events: 20 boot stages, capability,
  boot ready, boot error, halted, slow reveal, entry result, ICE degraded, room failure.
  `tools/telemetry-report.mjs` prints the funnel and the failure table by stage and build.
- **Capability gate** (`src/engine/capabilityGate.ts`, before the renderer): three stops with a
  sentence and an action (no WebGL2, refused context, too few texture units) that hold the page
  instead of spending the silent reloads; notices for software rendering, disabled storage and
  worker creation. The terrain material's need was measured with a `getActiveUniform` census:
  16 samplers on desktop (10 declared + envMap + DFG LUT + 4 cascades), 15 on mobile.
- **Download-aware watchdogs** (`index.html` r4): Resource Timing and stage heartbeats re-arm
  the 30 / 60 s timers, a connectivity probe precedes any silent-minute reload, terminal messages
  name the class and the file ("A game file failed to download (i18n-….js)", driver, slow,
  offline, stalled). Proven at 200 kbps (ready at 84 s, no reload), with an eager-chunk 404 and
  with the network cut mid-download.
- **Immutable hashed assets**: `/assets/(.*)` → `public, max-age=31536000, immutable`
  (837 of 837 files hashed; plates and other public files keep must-revalidate).
- **Reveal and paint budgets** extend once and then wait or continue, with a `slow_reveal` beacon;
  the black-frame verdict still fails a truly black scene.
- **A failed solo entry shows a modal** (en / zh) and beacons an `entry_result`.
- **ICE degradation is visible**: "Direct connections only — a friend behind a strict network may
  not connect", an `ice_degraded` beacon, and the 60 s RTC timeout names the degraded state.

Bundle: `main-*.js` +1,938 B brotli plus a 1,823 B shared telemetry chunk. Open: the Redis path is
fake-store tested only until the first production events arrive; the inline watchdog strings are
English only.

The program's rules, independent of the audit's specifics:

1. **Telemetry first.** A tiny same-origin beacon (`/api/telemetry`, then a Worker sink) reports
   boot stages, timings, capability probes and the first error of a session — anonymous, no
   credentials, rate-limited, opt-out honoured. Without it every friend's failure is a rumour.
2. **A capability gate with words.** Before the heavy path: WebGL2, required extensions, texture
   units, memory class, storage availability, worker creation. Each failure maps to one sentence
   and one action ("Your browser blocks WebGL — enable hardware acceleration" / "Open in Chrome
   or Safari 17+"). A reduced tier is chosen up front for weak GPUs rather than measured mid-load.
3. **No client can block a start.** The admin starts the match; each client joins when it is
   ready (a protected spawn state on arrival, the same as a reconnect); a client whose load fails
   sees the reason and a retry while the match continues for everyone else.
4. **Every awaited stage has a timeout and a retry.** Chunk imports, world builds, texture
   sources, ICE/room requests; a hashed-chunk 404 after a redeploy triggers a one-time reload of
   the new build instead of a broken screen.
5. **The first error is the message.** A global error/unhandled-rejection boundary renders the
   entry error surface with the stage that failed; nothing ever stays a spinner.

## 7. Hosting and deployment

**Recommended: Cloudflare Containers behind the Room DO,** in the account that already runs the
production room Worker (`cot-private-rooms`, Workers Paid). Per the platform's published terms
(read 2026-09-24): a `standard-2` instance is 1 vCPU / 6 GiB; billing is per active 10 ms with
375 vCPU-minutes and 25 GiB-hours a month included, then $0.000020 per vCPU-second — a 15-minute
14v14 match on one vCPU costs about two cents beyond the included minutes; a sleeping container
costs nothing. WebSockets are forwarded to the container by the `Container` class; raw UDP/TCP
ingress is not offered, which fixes the transport at WebSocket. Regions: the DO and its container
are placed near the room's creator; one location per room.

**Alternatives kept working by design:** the same image on a VPS behind Caddy (the repo's
`compose.multiplayer.yaml` shape; adds UDP for a future WebRTC/WebTransport transport), and
the LAN helper (one local Node process, no cloud).

**Deploy discipline:** the Worker and the image ship only after the v2 receipts and the soak are
green, with a dated row in `docs/DEPLOYS.md` like the site; `net:prod:check` grows a v2 mode that
creates a room, starts a match against bots and reads a snapshot from production. Secrets stay
in Wrangler/Vercel configuration; nothing is committed.

## 8. Migration

1. v2 ships behind `?mp=v2` (and a Play-menu toggle) on the same site; v1 rooms keep working.
2. When the v2 soak, live-combat certification and a week of friend sessions are clean, v2
   becomes the default; v1 stays selectable for one release.
3. Then `src/net`, the browser-host path, the P2P WebRTC transport, `api/signal.ts` and the Redis
   room store are deleted; `cloudflare/signaling` becomes `cloudflare/rooms`; the docs are
   rewritten. The deterministic sim (`src/sim`) and the collision shards are untouched throughout.

## 9. Phases, lanes and gates

| Phase | Lane | Deliverable | Gate |
|---|---|---|---|
| 0 | entry-telemetry | `/api/telemetry` beacon + Worker sink, boot-stage instrumentation, capability gate with messages, chunk-404 reload, global error surface | receipts; production build entry soak with a pristine profile; a telemetry dashboard query that lists failures by stage |
| 1 | match-server | `server/match/`: MatchActor, 60 Hz loop, admission, wire codec v2, snapshots with interest management + deltas + keyframes, lag-compensation history, bots, health; Dockerfile | 28-bot headless tick-cost receipt on the six heaviest maps (≤ 6 ms/tick); codec round-trip receipts; a 28-client Node soak (loss/jitter injected) |
| 1 | client-match | `src/mp/match` + `wire` + `transport`: clock, input stream, prediction/reconciliation, interpolation, events, presentation bridge | loopback receipts against the real server in-process; the soak's pose/correction/hit gates |
| 2 | rooms | `cloudflare/rooms/` Room DO (seats, admin migration, invites, reconnect leases, match start/stop via Container), `src/mp/room` client, Play-menu integration behind `?mp=v2` | Workers vitest suite; `wrangler dev` + Docker local end-to-end: create, invite, 28 join, admin leaves mid-match, match continues, rematch |
| 3 | certify | `test:net:v2:soak` (28 headless), `test:net:v2:live` (rendered 14v14 with real hits, both teams), entry soak, `net:prod:check --v2` | all green on the deployed Worker + image; a week of friend sessions with the telemetry funnel clean |
| 4 | cutover | v2 default; v1 removal; docs | receipts; hygiene; the removal lands as its own deploy |

Every lane commits after each verified step, keeps the sim modules untouched, adds receipts to
`tools/selftest-suites.mjs`, and reports exit codes. No lane deploys; the integrator deploys.

## 11. Server (phase 1, lane `match-server`, 2026-09-25)

What landed on `mp/match-server`, measured rather than claimed.

### Module layout

```
src/mp/wire/            the binary schema both sides share (pure TS; README.md is the client's contract)
  constants.ts          message types, close reasons, teams/phases/verdicts, flags, row groups, limits, scales
  messages.ts           the TypeScript shape of every message, row, patch and frame
  bytes.ts              ByteWriter / ByteReader (LE, varint, bounded strings), WireError
  quantize.ts           mm / cm/s / u16-turn / 2 ms conversions
  rows.ts               entity row groups, delta vs baseline, ERA and destroyed index lists
  codec.ts              encodeMessage / decodeMessage (never throws), buildSnapshotPacket / applySnapshotPacket
  era.ts                ERA cassette index <-> plate name from the spec's plate order
src/sim/poseHistory.ts  400 ms pose ring per entity slot (new); authoritativeMatch.ts: `shellRewind` seam, cap 14 -> 64
server/match/           service.ts (/healthz, /metrics, /match upgrade, admission, registry; the LAN helper's and the
                        receipts' host) · matchActor.ts (one room) · loop.ts · inputBuffer.ts · lagCompensation.ts
                        publisher.ts · entityRows.ts · seatToken.ts · serviceRooms.ts · link.ts · chat.ts · log.ts
                        metrics.ts · README.md (main.ts and the Dockerfile left with the parked container, stage B)
tools/mp-soak.mjs       the headless wire soak against the in-process match service (npm run test:net:v2:soak; --short
                        --plant-stall is the core receipt; arch-20 retired its child mode, which spawned the deleted main.ts)
tools/starvation-meter.mjs  what the machine withheld from the soak's thread (wall time CPU and idling do not cover)
src/mp/transport/       Transport contract · WebSocketTransport (backoff, resume token, backpressure) · LoopbackTransport pair
src/mp/match/           MatchClient · clock · inputStream · snapshotStream · interpolation · prediction (+ movementCheckpoint)
                        events · recovery · headlessDriver · scriptedServer.test-support (README: src/mp/README.md)
src/mp/presentation/    PresentationAdapter + bindMatchPresentation · RecordingPresentation · createBattlePresentation · createPredictionWorld
tools/mp-client-soak.mjs  headless MatchClients against the MatchActor on a virtual clock (the client gates; --server=fixture)
```

### Wire schema summary

One binary WebSocket frame per message: `u8 wireVersion`, `u8 type`, fixed layout, little-endian,
varint lengths, bounded strings, a finite `CLOSE_REASON` enum. Client → server: HELLO (protocol
version, capabilities, seat token), INPUT (the last three ticks of controls: `i8` throttle/steer,
flags, `u16` aim yaw, `i16` aim pitch, `u16` aim distance in 5 cm, shell slot, `u16` fireSeq,
`u16` actionSeq, action bits; plus client tick, snapshot ack, interpolation delay), SNAPSHOT_ACK,
PING, CHAT, LEAVE. Server → client: WELCOME (rates, seat, entity id, team, tick/time, seed,
map, mode, ruleset JSON, roster), SNAPSHOT (tick, time, keyframe flag, base tick, acked input
tick / fireSeq / actionSeq, input margin, phase / countdown / battle time / verdict /
destructible revision, destroyed index list, entity rows, removed ids, shells, the viewer's
prediction section, mode state JSON), EVENT (kind byte + bounded JSON payload), PONG, CLOSE,
ERROR. Rows: `u8` entity id, a varint group mask, then only the present groups — position
`3 × i32` mm (or `3 × i16` relative), speed + vertical speed `i16` cm/s, five angles `u16` turns
(tilt also as `i8` deltas), hp/maxHp `u16`, reload channels `u16` in 2 ms steps, magazine
`u8 × 2`, ammo varints, a status word (reload kinds, slot, gun-reload mirror bit, nine
flags; since wire 10 a varint with eleven, TUMBLING and STACKED added: src/mp/wire/README.md), ERA cassettes as gap-coded spec-order plate indices. Entity ids are 1..64, seats 0..63.

### Lag-compensation rule

Every sweep of a shell fired by a seated player tests every other tank at the pose it had
`R` ticks earlier, `R = round((owd + interp) / tickMs)` clamped to `[0, 15]` (250 ms): `owd`
is the server's own measurement (half the median of the last eight round trips, each from a
snapshot's send time to the first acknowledgement of its tick), `interp` the interpolation delay
the client reports in every INPUT. `R` holds for the shell's whole flight, so the reticle is
truthful at any range and a victim is hit at most 250 ms "in the past". The rewind wraps the
whole sweep (trace, damage localization, exit trace, HE bursts) through one additive seam in
`authoritativeMatch.ts` and restores the live poses before the next shell; bots and spectators
never rewind, nor does a roof station's round (`shell.roofStation`: the authority lays the station
on where the target will be in its own time, and a rewind would undo that lead; 2026-10-19,
`src/sim/roofHoldFire.selftest` case 11). `src/sim/poseHistory.selftest`: a target displaced 6 m
after the shooter looked is missed live and hit rewound.

### Measured

| What | Number |
|---|---|
| Full entity row (keyframe, typical tank) | 43 B mean (wire 11); worst distinct gun channel + 3 ERA cassettes 52 B |
| Typical moving delta row (pos rel, velocity, yaw, tilt rel, turret) | 16 B |
| 28-entity keyframe incl. viewer section | 1458 B; delta snapshot 491 B; snapshot header 43 B |
| Input frame (3 controls) | 66 B since wire 13 (2.0 KB/s at 30 frames/s, 4.0 KB/s at 60); 60 B through wire 12 |
| Tick p95, 28 bots, dedicated shards, headless | winter 1.53 · mars 1.82 · alpine 3.99 · badlands 2.03 · delta 3.11 · steppe 2.79 · monsoon 2.68 ms |
| Tick p95, 28 bots + 28 acknowledging viewers | 3.79 · 2.48 · 3.76 · 3.79 · 3.70 · 2.27 · 4.17 ms (budget 6) |
| Egress per spectator viewer (all 28 rows, deltas) | 26–29 KB/s |
| Short soak (4 clients in-process, 40 ± 10 ms, 2 % loss, 20 s) | ack lag p50 67 / p95 88 ms (RTT p95 96), sampler excess 0.000 m (raw step max 0.56 m from the wire's own motion), tick p95 0.5 ms, 4.9 KB/s down / 1.8 KB/s up per client, lag comp removed 0.45–0.51 m mean reticle mismatch |
| Full soak (28 clients, server in a child process, winter, 60 ± 20 ms, 3 % loss, 300 s; host load 8–13 with two foreign gate suites running) | 28/28 welcomed; cadence gap p95 1 interval, 0 missing baselines; ack lag p50 95 / p95 122 ms (RTT p95 150); events + chat to every client; 0 dropped snapshots, 0 backpressure closes; server tick p95 2.75 ms (p50 1.05, max 14.6); server RSS 549 → 549 MB after forced GC (0.0 %); 14 departures without a stall; killed creator, match on; tick rate p05 59.7 Hz (2 stalls, late wake max 126 ms under the load); egress 14.6 KB/s down / 2.3 KB/s up per client; lag comp: 588 rewound shots, 1.73 m mean / 3.9 m max reticle mismatch removed, rewind 12 ticks median. Pose-continuity gate: FAIL on this host — sampler excess 1.66 m from 403 deep underruns (frames processed in bursts while the 28-client process and the server child were starved), beside the simulation's own wire motion of up to 1.1 m/tick (69 ram-push frames); the gate needs a quiet host to be read |
| Container | three stages (`node:24-alpine` deps, pruned sources, plain Alpine + stripped node binary): 291 MB in `docker image ls` (Docker 29 containerd store counts compressed + unpacked), 216 MB unpacked layers, 75 MB compressed content; `/healthz` ready ≈ 3 s after start |

### Landed after the client lane's loopback soak (2026-09-25)

- A `NO_TICK` acknowledgement (INPUT, PING or `SNAPSHOT_ACK`) drops the viewer's baseline and
  latches a keyframe for the next snapshot when the viewer held one; a viewer that never
  acknowledged is already on keyframes until it does. (2026-10-23: such forced keyframes draw on a burst of eight,
  then one per 500 ms, §13.28.)
- The first control applied after admission or a seat replacement seeds `fireSeq` /
  `actionSeq` without an edge — no stray shot on reconnect.
- A new `actionSeq` skips bits the previous sequence applied within 500 ms, so a union of two
  un-acknowledged presses applies each action once.
- The service's admin API (`POST /rooms`, `GET /rooms/:id`, `DELETE /rooms/:id`, bearer = seat
  secret) is the hook the Room DO will call; the soak uses it to run the server as a child.

### Open

- The client lane's real prediction/interpolation against this server (the soak's sampler is a
  stand-in): the pose-step gate is measured with linear interpolation, an adaptive 2–4 interval
  delay and one interval of extrapolation, not with `localTankPrediction`; on a loaded host the
  28-client soak process itself starves and the gate reads its own catch-ups (see the table).
  (267: the soak now measures that starvation, `tools/starvation-meter.mjs`, and judges every gate net of it: a round
  trip, an acknowledgement or a pose step without the starvation inside its own span; with the server in-process, its
  dropped ticks only past those the starved gap accounts for and each second's rate on the loop's own timeline. An
  acknowledgement's lead is taken over the server tick its acknowledging snapshot measured, so the client clock still
  slewing out dropped ticks is the drops' (judged by the tick gates), not the input path's. The receipt plants 400 ms of
  CPU in one server tick and must charge its drops to the server. The 265 default tier had failed four gates at
  load1 22 under the old load1 skip; under 5.5 s of SIGSTOP the old receipt fails and the new one passes. The child
  server's own thread is not measured.)
- The simulation moves a pushed hull up to 1.1 m in one tick (tank–tank separation); the wire
  carries it faithfully and a client will show it as a jolt — a sim question, not netcode.
- The full soak's tick-cost child (`npm run test:net:v2:soak` without `--no-tick-cost`) and a
  quiet-host run of the five-minute soak are the integrator's certification steps.
- Phase changes reach seated viewers only through snapshot meta (the authority's reveal rule
  hides `match_started` from entities); `roster` / `chat` / `admin` events are server-originated.
- The client lane measured tick p95 0.17 ms with 4 clients + 4 bots on verdant against this
  actor; the 28-bot heavy-map figures are the table above.
- Mode presentation state and events travel as bounded JSON inside the binary frames; a
  fixed-layout mode state can replace it when a mode's HUD contract is final.
- One additive seam and the roster cap (14 → 64) touched `src/sim/authoritativeMatch.ts`; the
  Room Durable Object (phase 2) replaces `LocalRoomService` and drives `createActor` / verdicts.
- The image runs Node 24's native type stripping (no enums, namespaces or parameter properties
  in the closure); the legacy Docker builder ignores `Dockerfile.dockerignore`, so the Dockerfile
  prunes in a `sources` stage instead.

## 12. Network status surface and the exit flow (2026-09-26, lane `mp/v2-status-surface`)

What the player sees of the link in a v2 battle, how a battle is left, and what the record keeps.
Everything below is measured by a receipt named in §12.6.

### 12.1 The status model (`src/mp/session/networkStatus.ts`)

One mutable snapshot, written in place (never copied) at a 4 Hz cadence from three sources through
their existing hooks — the match transport's `onState` (state, close reason, reconnect attempt and
the delay before the next attempt, which both transports now name on every `reconnecting` change),
the match client's clock / snapshot stream / predictor / byte rates (allocation-free getters added
for the purpose), and the room client's phase, snapshot, seat, region and round trip. The room
client measures its round trip on the admission request and on every keepalive pong; the host
names its region in the admission reply (`region`, optional, ≤ 32 chars: the actor fills it from a
host port; the local service says `lan`, the Worker does not name one yet).

| Field | Source | Note |
|---|---|---|
| `transport`, `transportReason`, `reconnectAttempt`, `retryAtMs` / `nextRetryMs`, `reconnects` | transport state changes | the banner's "attempt 2 · next try in 3 s" |
| `link` | the recovery phase (`connecting` → `handshaking` → `live` → `stalled` → `reconnecting` → `failed` / `closed` / `left`) | |
| `rttMs`, `rttMedianMs`, `rttJitterMs` | `ServerClock.minRttMs` / `medianRttMs` / `rttSpreadMs` (the 16-sample window) | **stall-immune**: a busy main thread timestamps a pong late and can only inflate a sample, so the window minimum is the path's floor, the median its typical value, the median absolute deviation its spread; the smoothed EMA and the jitter EMA stay for the netcode and the F3 panel of v1 |
| `snapshotHz` vs `expectedSnapshotHz` (30) | accepted snapshots over a 1 s window | |
| `snapshotAgeMs` | now − the last accepted snapshot | 0 before the first |
| `interpolationDelayMs`, `bufferedFrames` | the interpolator | |
| `lossRate` | sequence gaps over a 4 s window (a lost snapshot in a 1 s window is already 3 %) | 0 before the first window closes |
| `correctionsPerS` | predictor reconciliations that staged more than one frame of release (`maxHorizontalStepM`, 0.2 m) — the corrections a player can see | a new `visibleCorrections` counter |
| `localStallMs` | the largest gap between two of the client's own `update()` calls in the window | a self-stalled window (≥ 250 ms: a shader compile, a GC pause) judges neither cadence nor freshness |
| `closeReason`, `seatDropped` | the wire CLOSE the server sent | `seatDropped` for the reasons that end a seat (replaced, idle timeout, drain, capacity, bad/expired token, rate limit, protocol…), never `match_ended` or `client_leave` |
| `room`, `roomReconnectAttempt`, `roomRttMs`, `roomRegion`, `seat`, `rosterCount` / `rosterCapacity` (28), `roomPhase`, `matchStatus` | the room client | seated commanders exclude spectators |
| `health`, `healthReason` | the table below | |

**The verdict** (`resolveNetworkHealth`, pure, one table): the transport and link states decide
first — `left` / `closed` / `failed` → `offline` (reason `left`, `dropped` or `closed`, `failed`);
`reconnecting` (transport or link) → `bad · reconnecting`; `stalled` → `bad · stalled`; anything
before `live` → `unknown · connecting` (the strip says "Connecting", no banner). Live, the metrics
are tried against the `bad` limits in this order, then against the `degraded` limits: stale, loss,
rtt, jitter, cadence, corrections; a room link reconnecting under a live match reads `degraded`.
Without a match the room decides: joined → `good · room` (a room round trip above the bad limit
reads degraded), reconnecting → `bad`, closed → `offline`.

| Limit | degraded | bad | Why |
|---|---|---|---|
| round trip (window minimum) | ≥ 160 ms | ≥ 300 ms | the HUD's ping colours turn at 80 / 160 ms; 300 ms is beyond the lag-compensation rewind cap (250 ms) |
| spread (MAD) | ≥ 40 ms | ≥ 100 ms | the interpolation buffer adds 2 × arrival jitter; 100 ms of spread is a full buffer of doubt |
| loss (4 s window) | ≥ 6 % | ≥ 15 % | the soak certifies 3 % as playable; degraded starts at twice that |
| snapshot age | ≥ 250 ms | ≥ 1000 ms | the buffer is 67–133 ms and extrapolates one interval: past 250 ms the world is invented; the stall watchdog fires at 5 s |
| cadence | < 80 % of 30 Hz | < 50 % | 24 Hz is where the buffer stops absorbing the gaps |
| visible corrections | ≥ 2 / s | ≥ 6 / s | one correction a second is the wire's own motion; six is a fight with the authority |

The banner fact (`networkBannerFor`, pure): `reconnecting` (scope, attempt, seconds to the next
attempt), `stalled`, `dropped` (the wire reason), `failed`, `degraded` (the reason) or nothing.
Events for telemetry: `reconnect` / `recovered` (match or room), `dropped` (the reason), `health`
(every change). `summary()` is what leaves at exit: health, the worst health seen, reconnects,
room reconnects, drops, the last drop, the milliseconds spent below `good`.

### 12.2 The surface (`src/ui/multiplayerStatus.ts`)

- **The strip** (health glyph · ping · `SEAT n` · seated/28) mounts with every activated v2 round
  as bare HUD text (no box, no border; the HUD's text shadow) in the top-right corner row, level
  with the fps/ping plate and left of it when the plate is on, so the enemies roster keeps its own
  lane, level with the allies roster (owner review, 2026-10-16). It follows the touch lanes
  `.cot-net` uses through the responsive body attributes (no width media queries;
  `body.cot-touch-layout` gives it a 44 px target beside the map; a phone-width mouse window folds
  it into the right lane under the objective). Its ping is the window-minimum round trip; the HUD's
  own ping cell reads the same number through a new HUD-frame port. The strip lives outside the HUD
  root and asks the HUD's measured lanes (`battleHudLayout.ts`) for a relayout when it mounts: they
  set its right edge (`--hud-network-corner-right`) and fold it to its ping (`data-compact`) when
  the row between the score and the plate is too narrow for every cell. Only its open details panel
  reaches the roster's lane, and then the enemies roster takes the lane below the panel
  (`--hud-roster-top-right`) and the side lane under the roster follows — no fixed offset was
  added to either component.
- **The panel** opens on a tap of the strip or the new rebindable `networkPanel` action (F3, v1's
  diagnostics key): link, round trip (floor, median, spread), updates (measured of 30 Hz), last
  update, buffer, loss, corrections, traffic, reconnects, room (phase and round trip), region,
  seat, seated. Its open state is remembered (`cot.mp.netpanel`).
- **The banner** (top-centre, `role=status`, pointer-transparent) names the fact: "Reconnecting ·
  attempt 2 · next try in 3 s", "Room link lost · reconnecting (…)", "Server not responding ·
  waiting for updates", "Removed from the battle · idle too long", "Connection lost · the battle
  continues without you", "Unstable connection · high latency". Once the link is bad or offline
  the banner carries the Leave battle control.
- **The lobby**: the same surface has a `lobby` host (inline, no leave) for the Play menu; the
  room-only model reads the room link, seat, seated count and region while the room waits for its
  match. The menu slot for it is open work (§12.7).
- Every string is a catalog key in both locales (`mpStatus.*`, `action.networkPanel`,
  `action.leaveBattle`, `playMenu.rejoin`); the typed `signal` glyph joined `uiIcons.ts`.

### 12.3 Leave battle

The control lives in the panel, in the banner once the link is bad, in the settings overlay's
LEAVE BATTLE row (Esc), and behind the new rebindable `leaveBattle` action (F4): the first press
arms the banner ("Leave the battle? Press again to confirm"), a second inside 2.5 s leaves;
outside a v2 battle the key opens the settings overlay, whose row is the same exit. Leaving is the
existing lifecycle owner's Garage return (`garageReturn.leave` → the network port's
`disposePresentation`), which is, in order and receipted: the wire `LEAVE` (the actor detaches the
client at once — `onPeerLeave` brakes the hull, the others get a `roster` event), the match socket
closed (`client`, never reconnected), the presentation released, the session back in the lobby, no
timer or listener left behind. **The room seat stays** with its `match_start`, so the player is
back in the Garage with the lobby attached to the Play menu and may:

- **rejoin the running match**: the lobby shows *Rejoin battle* while the room's match runs and
  this seat holds a `match_start`; it hands the composition-held room session back through
  `onNetworkStart`, and `beginRoom` re-enters through `MatchSession.enterMatch` — a fresh socket,
  the same token, the same entity (the actor welcomes the seat again); the room protocol needs no
  new message for this (the seat was never released from the room);
- **leave the room** (the lobby's control, `room_leave`): the seat goes, the admin migrates at
  once, the capability is forgotten. A fresh join by code into a room whose match plays answers
  `room_locked` (the roster is frozen for the round — the existing policy); after the verdict the
  room unlocks and the same player joins again as a new seat and is welcomed by the rematch.

### 12.4 The reverse: the server ends the seat

- A wire `CLOSE` with a seat-drop reason (the actor's `REPLACED` when a second tab takes the seat,
  an idle timeout, a drain, capacity, a bad or expired token…) reaches the session as `lost` with
  the reason readable while the client is still attached; the composition clears input, paints
  the banner with the reason at once ("Removed from the battle · your seat reconnected from
  elsewhere"), keeps it readable for 3 s (`dropNoticeMs`) and then takes the same clean return to
  the Garage with the room kept (the room, not the match, decides the seat).
- A lost link (the transport's 60 s window exhausted) keeps the v1 rule: the round ends once as a
  `network_disconnect` result (the end overlay offers the Garage).
- A room-level kick (`room_closed kicked`) tears the match link down through the same leave, clears
  input, returns to the Garage and opens the menu's room failure panel, as before.

### 12.5 Telemetry (`src/entry/telemetry.ts`)

Three kinds, folded, never per tick: `mp_reconnect` (`reason` `match` | `room`) and `mp_drop`
(`code` the wire reason) only count; `mp_exit` (`code` `left` | `verdict` | `dropped` | `lost` |
`failed`, `reason` the health, `link` the summary) folds a played round into one note —
`mp:<exit>:<health>:r<reconnects>:d<drops>:<lastDrop>:i<impaired s>` (≈ 30 bytes) — and, once the
session record has left, posts one `entry` follow-up (`code` `mp_<exit>`, `failed` for a drop or a
lost link) inside the session's three-request budget. The composition reports each played round
once when its presentation goes; the reveal's `entry_result` now says `network` for a v2 round.

### 12.6 Receipts and proofs

- `src/mp/session/networkStatus.selftest.mjs` — the model over scripted sources (every limit
  crossed both ways, the reconnect countdown, self-stalls, drops, the leave, the summary) and over
  a real `MatchClient` on the 100 ± 30 ms / 3 % loopback against the scripted server: live → good
  (floor 60–130 ms, 26–31 Hz), a frozen server → reconnecting, the recovery → good, `REPLACED` →
  dropped.
- `src/ui/multiplayerStatus.selftest.mjs` — the strip cells, every banner sentence, the panel
  rows, the two-press arming, the style contract (no breakpoints, the touch lanes, 44 px, a
  pointer-transparent root) and the real surface driven on a stub document.
- `src/mp/match/clock.selftest.mjs` — the window minimum, median and spread survive a 900 ms
  stall sample that inflates the EMA.
- `src/mp/session/exitFlow.selftest.mjs` — the dispose order on stub sockets and injected timers,
  re-entry with the retained `match_start` and token, the room leave forgetting the capability,
  the `REPLACED` drop, the kick.
- `src/mp/session/browserComposition.selftest.mjs` — the status port (mount after activation,
  paint per pump, the actions, unmount on the Garage return), the drop's banner-then-return, the
  re-entry through `beginRoom`, no re-entry once the room says the match ended, one link summary
  per played round; `src/ui/playMenu.selftest.mjs` pins the Rejoin control and the v2 handoff
  guard; `src/entry/telemetry.selftest.mjs` the kinds, the note, the follow-up and the budget.
- `tools/mp-exit-e2e.mjs` (+ its core receipt, ~20 s wall): four headless sessions against the
  local rooms server — leave (the actor drops to 3 clients, the hull moved 0 m in 2 s, the seat and
  its `match_start` kept), re-entry (same token, same entity, live), a second tab (the room's `resume_denied`
  to the first tab, which never resumes — §13.11, 2026-09-30),
  `room_locked` for a fresh join mid-match, the kick (room and match together), the verdict, the
  fresh join after it and the rematch welcoming it.
- `tools/mp-browser-e2e.mjs` — the strip on both battles, the F3 panel with its 13 rows
  (screenshot `a-network-panel.png`), and B's *Rejoin battle* from the lobby into the match the
  room still runs (screenshot `b-rejoined.png`). Measured 2026-09-26 (headless Chromium, 2 humans
  + 2 bots, 89 s wall, 0 browser errors): both strips `good` — `1 MS · SEAT 0 · 2/28` and
  `1 MS · SEAT 1 · 2/28`, no banner; A's panel: Live · 1 ms (median 3) ± 2 · 30.3 of 30 Hz · last
  update 11 ms ago · buffer 85 ms / 16 frames · loss 0.0 % · corrections 0.0 per s · 7.3 KB/s
  down / 2.4 KB/s up · 0 reconnects · room Joined · In battle · 7 ms · region `lan` · seat 0 ·
  2 / 28; after A closed its tab and B returned to the Garage, B rejoined the same match
  (`m1-914447ea`, the room's) live and revealed in its second round with the strip back at
  `1 MS · SEAT 1 · 2/28`, then left; the explicit room leave left A's disconnected seat alone in a
  `playing` room.

The first browser run had read B's link as `bad · rtt · 385 ms` right after the reveal: the
smoothed RTT and the 1 s cadence window were inflated by B's own warm-up stalls (pongs are
timestamped when the busy page finally processes them). The stall-immune estimators and the
self-stall rule above are the fix; the run above followed.

### 12.7 Open

- The lobby slot for the room-only strip in the Play menu (the surface's `lobby` host exists and
  is receipted; the menu needs a mount point fed by the connection's `RoomClient`).
- The rooms Worker does not name its region; `request.cf.colo` names the edge, not the object's
  location — the field waits for a truthful source.
- The lost-link ending (a `network_disconnect` result after 60 s) could take the drop's
  banner-then-return path instead; the owner's call.
- F3 in a v1 battle still toggles v1's diagnostics; the two surfaces never coexist.

## 13. Re-scope 2026-09-28 — peer-to-peer over WebRTC (owner decision)

**The decision.** Cloudflare Containers are sold only on the Workers Paid plan; the account is on Free, and the owner's
answer to that was the question the program had left open since section 2: "can't our game just be peer to peer? …
this can be done with WebRTC" — then "completely do this then and make it properly done." So the authority moves back
into a player's browser, where v1 has run it since the beginning, and the Room Durable Object — which deploys on Free —
carries everything peer-to-peer cannot: rooms that outlive their host, one WebSocket for entry, signaling, host
election and host migration. The match container stays in the tree as an optional `MatchHost` backend for anyone who
ever pays for a dedicated server; it leaves `wrangler.jsonc`. The client, prediction, snapshot stream, status model,
exit flow and presentation of v2 carry over unchanged: they speak the same wire over a different transport.

### 13.1 Architecture

| Piece | Where it runs | What it does |
|---|---|---|
| Room Durable Object (`cloudflare/rooms`, Free plan) | Cloudflare | seats, roster, settings, chat, phase, seat tokens, resume leases (as today); **plus** the WebRTC signaling relay, host election and host migration, keyframe bookkeeping |
| Local room service (`server/rooms`) | the LAN helper / tests | the same actor with the same relay — LAN rooms and every headless proof |
| Host authority (`server/match/matchActor.ts`) | the host commander's browser, in a Worker thread | the v2 authority unchanged: 60 Hz sim, viewer-specific snapshots, seat tokens verified with the room's secret handed to the host at `match_start` |
| Host's own client | the host browser | `loopbackTransport` into the actor (the host plays on its own authority, as in v1) |
| Peers | every other browser | `webRtcTransport` (RTCDataChannel) into the host's actor through an `rtcClientLink` |
| ICE | `api/ice.ts` (Vercel) — since 2026-10-02 the room (§13.14) | STUN + TURN credentials as v1 uses them; a strict NAT relays through TURN |
| Match container (`cloudflare/rooms/src/matchContainer.ts`, `server/match/main.ts`) | parked | an optional `MatchHost` implementation for a paid account; not deployed |

The Room DO never carries game traffic: on the Free plan every WebSocket message is billed as a request and 28 clients
at 20 Hz would exhaust a day's allowance in minutes. It relays a few dozen signaling messages per join and nothing else.

### 13.2 The contract (in `src/mp/room/protocol.ts`, landed with this section)

- `RoomSnapshot.host: RoomHostInfo { transport: 'p2p' | 'service'; hostId; generation; since }` — optional in this
  commit, required once the rooms lane lands. `generation` increments on every election.
- `match_start` for a p2p match: `matchUrl = "rtc://<roomId>/<generation>"`, `hostId` = the hosting seat. The host
  receives its own id and boots the authority; peers open a data channel to `hostId`.
- `room_signal` (client → room): `{ to, generation, kind: offer | answer | candidate, sdp?, candidate? }`, ≤ 8 KB
  (`ROOM_SIGNAL_MAX_BYTES`); relayed verbatim as `room_signal` with `from`. The room checks: both seats are in the
  room, one of them is the current host, the match is starting or playing, the generation is current, the rate window
  holds. The room never parses SDP.
- `host_changed` (room → all): `{ hostId, generation, resumeTick, reason: left | timeout | declined | start }`.
- Election: the admin hosts by default; if the admin declines (mobile tier, or the settings' "never host" switch) the
  room picks the lowest `joinedAt` connected commander that has not declined. When the host's room socket is absent
  for `ROOM_HOST_DISCONNECT_GRACE_MS` (8 s) the room elects the next host and broadcasts `host_changed`.
- Keyframes: the authority emits a keyframe at least every `ROOM_MATCH_KEYFRAME_INTERVAL_MS` (2 s); every peer keeps
  the last keyframe and the deltas since it. The elected host boots the actor from that state (`resumeTick`), the
  peers reconnect their channels, the entities hold still for the migration window, the match continues. The old host
  returning joins as a peer. A match that loses every commander ends as `lost`, as today.
- The wire (`src/mp/wire`) is unchanged: HELLO / INPUT / SNAPSHOT_ACK / PING / CHAT / LEAVE up, WELCOME / SNAPSHOT /
  EVENT / PONG / CLOSE / ERROR down, one reliable ordered data channel `match` first; an unreliable unordered channel for
  snapshots is a measured follow-up, never the default until it beats the reliable one on the soak.

#### 13.2.1 Addendum — what the rooms lane implemented (P1, `mp/p2p-rooms`, 2026-09-28)

The exact shapes below are what the room hosts send and accept; the client lane builds against them. Everything is in
`src/mp/room/protocol.ts` (the block `// ---- P1 rooms lane (2026-09-28)`) and enforced by `src/mp/room/roomActor.ts`
with `src/mp/room/p2pMatchHost.ts`, shared by the Durable Object and the local room service.

- **The per-match host secret.** The browser host verifies its peers' seat tokens without ever holding the room's
  `MATCH_SEAT_SECRET`. For each match the room derives `hostSecret = sha256Hex(MATCH_SEAT_SECRET + ':' + matchId)`
  (64 hex characters; the room's `sha256Hex` port), signs **that match's** seat tokens with it
  (`server/match/seatToken.ts`, `signSeatToken(hostSecret, claims)` — a token from an earlier match of the same room does
  not verify), and sends it only on the host's own copies: `RoomMatchStartPayload.hostSecret?: string` in the host's
  `match_start` (again on every resume while it hosts) and `RoomHostChangedPayload.hostSecret?: string` on the host's
  own copy of every `host_changed` (the start included). Never in `room_state`, never to a peer, never stored: the
  actor's persisted state holds no secret (it re-derives). The parked `service` backend keeps signing with the room's
  secret, which the container holds.
- **Match reports** replace the status polls: `room_command { command: { type: 'match_report', matchId, generation,
  phase: 'loading' | 'countdown' | 'playing' | 'ended', tick?, verdict?: { result, reason } } }`, accepted only from the
  host of the current generation (`host_only` otherwise — a stale generation is the old host talking; an unknown or
  finished match is `invalid_command`; a malformed report `invalid_payload`). `playing` moves the room to `playing`;
  `ended` with a verdict records it (`match_status ended`, the room back to `waiting`); `ended` without a verdict records
  the match as lost with reason `host_ended`. `tick` (default 0) is the authority tick the host has reached: the last
  reported one is the `resumeTick` a successor receives. The host reports every `ROOM_MATCH_REPORT_INTERVAL_MS` (30 s)
  and on every phase change; silence for `ROOM_MATCH_REPORT_STALE_AFTER_MS` (3 × the poll interval, 90 s — counted from
  the election until the first report) is a dropped host. The ack is `room_ack { revision }`; a report that changes
  nothing broadcasts nothing.
- **`host_decline`**: `room_command { command: { type: 'host_decline', declined: boolean } }` from any seat in any
  phase sets `RoomPlayer.hostDeclined` (a new required boolean on every player; `room_state` carries it). The election
  (`electHost`): connected commanders only (spectators never host, disconnected seats never host); the admin first
  unless it declined; else the lowest `joinedAt` that has not declined; **declined commanders host only when no other
  connected commander exists** (the last commander hosts, declined or not — §13.3's mobile rule). **A running host's
  decline is its departure from hosting (P1b, 2026-09-28)** — the client declines while hosting only when its actor is
  gone or never came (a Garage return, a re-entry without state, an elected seat that cannot host) — so the room treats
  it as a leave for the election: the next candidate takes over at once, `reason: 'declined'`, by the same ladder
  (willing first, a declined commander as the last resort; P1's first rule moved the match only to a WILLING successor
  and otherwise kept the departed host, which stalled its peers for the 30 s report budget). The one exclusion: a seat
  that already stepped down by declining while it hosted this match is never handed the match back by a decline
  (`RoomActorState.steppedDown`, durable, cleared at every start and end — two seats that cannot host would otherwise
  elect each other without end); a drop or a leave still elects by the full ladder. With no candidate left the host
  keeps hosting (its seat is still in the room, unlike a leave) and its own client boots afresh when no election
  follows.
- **The keepalive frame and the coalesced broadcasts (P1b, 2026-09-28).** The room socket's keepalive is one exact
  TEXT frame each way — `ROOM_KEEPALIVE_REQUEST` = `ping`, `ROOM_KEEPALIVE_RESPONSE` = `pong`, never an envelope. The
  Durable Object sets `setWebSocketAutoResponse(ping → pong)` in its constructor, so the runtime answers on every
  accepted socket without waking the object: the frame is never a handled message, never a billed request, never
  duration. The LAN service and the proofs' double answer the frame outside the actor; the actor's 24 h idle expiry
  reads the host's record of the newest frame per socket (`keepaliveAt` — the Worker's
  `getWebSocketAutoResponseTimestamp`), so a room whose seats only keep alive stays open as before. The `room_ping` /
  `room_pong` envelope stays accepted (and billed) for clients deployed before the frame. `room_state` broadcasts are
  throttled to one per `ROOM_STATE_COALESCE_MS` (300 ms) per room: the first change of a burst goes out at once, the
  rest ride one trailing broadcast carrying the newest revision (the host's own timer — the `defer` port — never the
  alarm); joins, leaves, disconnects, phase changes and elections broadcast at once. `room_ack { revision }` still names
  the state a command produced and every seat converges to the newest revision within the window.
- **The relay (`room_signal`)**, checked in this order, each with its own code: a seated sender (`not_in_room`); a
  well-formed payload — `to` (a seat id), `generation` (an unsigned integer), `kind` in `offer | answer | candidate`, an
  optional `sdp` string, an optional `candidate` record `{ candidate, sdpMid: string | null, sdpMLineIndex: number |
  null }` (`invalid_payload`); a match starting or playing with an elected host (`signal_phase`); the current generation
  (`signal_generation`); a target that is another seat of this room, **connected**, and either the sender or the target
  is the host (`signal_target` — a spectator may signal the host like any peer, two spectators may not, a disconnected
  target is refused rather than dropped); the relayed payload within `ROOM_SIGNAL_MAX_BYTES` (8 KB of UTF-8, measured
  on the relayed JSON — `signal_size`). The target receives `room_signal { to, generation, kind, sdp?, candidate?,
  from }` — the validated fields and `from`, nothing else. A signal with a `requestId` is acknowledged
  `room_ack { relayed: true }`; the existing rate window (120 messages / 10 s per socket) is the only rate rule.
- **`host_changed`** goes to every seated socket: `{ hostId, generation, resumeTick, reason }` — plus `hostSecret` on
  the new host's copy. At start it follows the per-seat `match_start`s (`reason: 'start'`, `resumeTick: 0`, the same
  generation as the URL): a `host_changed` whose generation the seat already runs is a no-op. Migration reasons:
  `timeout` (the host's room socket absent for `ROOM_HOST_DISCONNECT_GRACE_MS` = 8 s, or its reports stale), `left` (the
  host left the room or was kicked — at once), `declined` (above). `resumeTick` is the departing host's last reported
  tick (0 if it never reported). No commander left to elect: the match ends `lost` (`reason: 'match_lost'`, `match_status
  lost`, the room `waiting`). The admin lease (30 s) and the host lease (8 s) are independent: the admin usually hosts,
  and its seat migrates as before while the match has moved on.
- **A returning seat** (`room_join` with its capability) receives its `match_start` again with the **current**
  generation's URL and `hostId` — the old host, back after a migration, is a peer with no secret; back inside the grace,
  it is still the host (the lease clears) and receives the secret again.
- **`RoomSnapshot.host` is required**; `createRoom` writes `{ transport, hostId: null, generation: 0, since }`; `start`
  writes the election; the match's end (verdict, lost) clears `hostId` and keeps `generation` monotonic (the next start
  elects at `generation + 1`, so a URL never repeats within a room). `readRoomSnapshot` normalizes a snapshot from an
  older host (or a fixture written before this lane) to the no-election record with `hostDeclined: false`, so the
  client's types stay required without a wire break.
- **Error codes added**: `signal_target`, `signal_generation`, `signal_size`, `signal_phase`, `host_only`.
- **Shared helpers for the client** (import, do not duplicate): `p2pMatchUrl(roomId, generation)` /
  `parseP2pMatchUrl(url)`, `isRoomHostInfo`, `isRelayedRoomSignal` (a received `room_signal`),
  `isRoomHostChangedPayload`, `readRoomSignalPayload`, `readRoomMatchReport`, `noElection`, `utf8ByteLength`, the
  constants `ROOM_MATCH_REPORT_INTERVAL_MS`, `ROOM_MATCH_REPORT_STALE_AFTER_MS`, `ROOM_MAX_VERDICT_REASON_CHARS`, and the
  types `RoomMatchReportCommand`, `RoomMatchReport`, `RoomHostDeclineCommand`, `RoomMatchReportPhase`.
- **Requests to the client lane (P2)** — nothing on the room side depends on them, they are what the room expects: the
  host sends `match_report` (`loading` as soon as it boots, `countdown`, `playing` with its tick, then every 30 s with the
  current tick, `ended` with the verdict); a `host_only` on a report means the seat is no longer the host and should
  keep the last keyframe as a peer; a `host_changed` with a new generation is the migration (compare the generation,
  never the reason); the mobile tier and the "never host" switch send `host_decline { declined: true }` before the start
  (and may at any time); `src/mp/session/exitFlow.selftest.mjs`'s snapshot fixture may add `host` (not required: the
  validator normalizes).
- **Lifecycle additions (2026-09-30, §13.11)**: `RoomHostDeclineCommand.unable?: boolean` — a running host's decline
  with it and no candidate left ends the match `lost` at once (without it the P1b rule keeps the host); the client sends it
  on every path that cannot host (the mobile tier's decline on join, a named or elected seat without a host thread, a boot
  that failed, a Garage return that stopped its actor) and keeps the re-entry decline a preference. `ROOM_SEAT_DISCONNECT_TTL_MS`
  (5 min): a seat whose socket is gone is reaped while the room waits — its slot, capability and token — and kept for a
  running match, its lease restarting at the match's end (`RoomActorState.seatLeases`, optional on restore). An emptied
  room keeps its code for the idle TTL and the next seat to join owns it (`joinRoom`). The admin lease is an alarm only
  while a connected seat exists to migrate to; a later admission runs a due lease at once.

### 13.3 Host capacity — the honest limit

One browser serves N−1 viewer-specific snapshot streams at 20 Hz. The soak measures bytes per viewer per second
(`tickCost.selftest` already prints egress per viewer); the host's status model shows its uplink. Rules: 7v7 is the
default room size; 14v14 is allowed and the room shows "host uplink: X of Y Mbit/s" from the first minute; the
authority lowers the snapshot rate of far entities by interest tier (20 → 15 → 10 Hz) before it ever drops a peer;
the mobile tier never hosts unless it is the only commander. The host is the authority and is, as in v1, a player:
non-host peers are never authoritative for hits, damage, reloads or the result (the invariant in AGENTS.md).

### 13.4 Phases and lanes

1. **P1 rooms (lane `mp/p2p-rooms`)**: the relay, election, migration and keyframe bookkeeping in `roomActor.ts`
   (shared by the DO and the local service); the `p2p` `MatchHost` implementation (`start()` names the host and the
   `rtc://` URL, `status()` reads the host's presence and its `match_status` reports, `stop()` clears the election);
   `wrangler.jsonc` loses the `containers` block and the `MATCH` namespace; receipts for every rule above; the Worker
   typecheck stays DOM-free; the integrator deploys the Worker on the Free plan and sets `VITE_ROOMS_URL`.
2. **P2 client (lane `mp/p2p-client`)**: `src/mp/transport/webRtcTransport.ts` (the `Transport` interface over an
   RTCDataChannel, ICE from `api/ice.ts`, signaling through the room client, reconnect = a new offer to the current
   host), `src/mp/match/rtcClientLink.ts` (the actor's `ClientLink` over a data channel), the host composition
   (boot the actor in a Worker thread with the host's own world collision, loopback client for the host, `match_start`
   with `hostId === me`), migration on both sides (keyframe retention, resume, reconnect), the status model's p2p
   fields (role, candidate pair type, TURN, uplink), the surface (host badge, "hosting for N", migration banner),
   `?mp=v2` unchanged as the opt-in; proofs: two- and three-browser headless matches over WebRTC through the local room
   service (join, play, host leaves, migration, the old host returns as a peer).
3. **P3 certify (after P1 + P2 merge)**: a 28-client soak over WebRTC (Node peers on `node-datachannel` in `tools/`
   only, or headless peers at nice 19, whichever the machine can carry), host egress at 14v14 with the interest tiers,
   entry soak through TURN, `net:prod:check --v2` against the deployed room Worker.
4. **P4 cutover**: `?mp=v2` becomes the default with v1 behind `?mp=v1` for two green weeks, then `src/net`'s
   browser-host stack and the Vercel signaling functions retire; LAN moves to the local room service.

### 13.5 Receipts that guard the re-scope

`roomActor.selftest` (relay rules, election, migration timing, generations), `roomWorkerProgram.selftest` (the
Worker's program stays DOM-free), a `webRtcTransport.selftest` on a scripted data-channel double, an
`rtcClientLink.selftest`, `matchClient` migration cases (keyframe retention, resume tick), the browser proofs above,
and the tickCost egress table extended with the per-viewer bytes the host-capacity rule reads.

### 13.6 P1 rooms — what landed, what stays open (2026-09-28, branch `mp/p2p-rooms`)

**Landed.** The relay, the election, the reports and the migration in `roomActor.ts`; the `p2p` `MatchHost`
(`src/mp/room/p2pMatchHost.ts`: `start()` elects and writes the room's `host`, `status()` reads the host's presence and
its last report, `migrate()` re-elects with `generation + 1`, `stop()` clears the election — bound by the actor to the
room it serves); the ports now take `seatSecret` and `signSeatToken(secret, claims)`; the persisted state gains the
host lease, the last report, its deadline and — a fix on the way — the match URL, which was never persisted (a seat
resuming after a Durable Object restart received `matchUrl: ''`). The Worker deploys on the Free plan: no `containers`
block, no `MATCH` namespace, `MatchContainer` no longer exported (`matchContainer.ts` and the service `MatchHost` stay in
the tree; `createMatchHost` selects them only when `MATCH_SHIM_URL` or a `MATCH` binding exists), `worker-configuration.d.ts`
regenerated, `wrangler deploy --dry-run` green (96 KiB, bindings ROOMS / ROOM_CONNECT_LIMITER / ALLOWED_ORIGINS /
MATCH_SHIM_URL). The local room service takes `matchTransport: 'service' | 'p2p'` (`COT_ROOMS_MATCH_TRANSPORT` on the
LAN helper; `service` stays its default — a Node process on the LAN is a better authority than a browser, and the
headless service receipts keep running on it). Receipts: `roomActor.selftest` (relay rules, election, decline,
migration timing on a fake clock, generations, secrets never in `room_state` or the state, hibernation with the host
state, legacy state), `p2pMatchHost.selftest`, `roomPolicy.selftest` (the host record, `host_decline`, normalization),
the Workers-runtime suite in two projects (`p2p` = the deployed shape, `service` = the parked backend with the container
stub; `npm run test:net:v2:rooms`), `tools/mp-rooms-p2p-e2e.mjs` with its receipt (five raw room sockets on the
in-process service: election, secret, relay, reports, an 8 s real-time migration, the old host as a peer, the verdict),
`roomWorkerProgram.selftest` still DOM-free.

**Found on the way.** The Workers runtime crashed (`kj/async.c++:2217: Promise callback destroyed itself`) on the
last commander's `room_leave` — bisected to one event that sends to the delivering socket (the ack), awaits storage
(the lost end re-arms the alarm from 30 s to 24 h) and closes that socket; any two of the three are fine. `Room.#close`
now detaches a retired socket at once and closes it from a zero-delay timer after the event (`cloudflare/rooms/README.md`
records it); the actor is unchanged.

**Open.** (1) The integrator deploys the Worker (`wrangler secret put MATCH_SEAT_SECRET`, `wrangler deploy`) and sets
`VITE_ROOMS_URL`; the room's `ALLOWED_ORIGINS` stays the site origin. (2) The client lane's items in §13.2.1's last
bullet. (3) The 28-peer soak and the host-capacity table (P3). (4) `RoomActorState` keeps `v: 1` with the new fields
optional on restore; a later schema bump can make them required once no pre-lane state can exist (the 24 h TTL).
(5) The LAN helper's default transport stays `service`; flipping it to `p2p` is a one-line decision for the owner once
the browser host (P2) lands.

**P1b — the cost pass (lane `mp/p2p-rooms-cost`, 2026-09-28, on the P3 certification tip).** Three changes, each
receipted, the contract in §13.2.1 and the measurements in §13.8 "room cost after P1b": (1) **the keepalive is not
billed** — the client's keepalive is the exact text frame `ping`, answered by the Durable Object's hibernation
auto-response (`setWebSocketAutoResponse` in the `Room` constructor) without waking the object; the actor's 24 h idle
expiry reads the runtime's per-socket timestamp through the new `keepaliveAt` port; the transport contract gained the
optional `sendKeepalive` / `onKeepalive` path (the configured response is the only text a transport ever surfaces) and
`RoomClient` keeps the `room_ping` envelope for a transport without it — the clients deployed on 114 / 115 / 121 keep
pinging envelopes every 15 s and are answered and billed exactly as before; (2) **coalesced `room_state`** — one fan-out
per `ROOM_STATE_COALESCE_MS` (300 ms) per room with a trailing broadcast on the host's own timer (the `defer` port),
joins / leaves / disconnects / phase changes / elections at once; (3) **a running host's decline is a departure** —
the next candidate at once with `reason: 'declined'`, a per-match `steppedDown` set so two seats that cannot host never
elect each other in a loop, the host kept only when nobody is left. Receipts: the Workers-runtime suite (the
auto-response answered in order and recorded by the runtime with the actor untouched, 130 raw pings under the rate
window while envelope pings still close the socket, the coalesced burst, the decline ladder), `roomActor.selftest`
(keepalive-driven expiry, the throttle on a captured timer, the re-arm after an instant broadcast, the stepped-down
round trip), `transport.selftest`, `roomClient.selftest` (the frame against the LAN service, the envelope fallback),
`tools/mp-p2p-decline.selftest` (p2 elected 1 ms after p1's Garage return on the real actor and on the double, against
P1's 30 s), the stepdown / session / headless / e2e receipts, `roomWorkerProgram` (DOM-free). The LAN service and
`tools/mp-p2p-room-double.ts` mirror all three (the double stays equivalent to the Worker). Never deployed by this lane.

### 13.7 The client (P2, lane `mp/p2p-client`, 2026-09-28) — what landed

Built against §13.2 and P1's §13.2.1 shapes (P1's `protocol.ts` and `roomPolicy.ts` adopted verbatim: the client
imports P1's helpers, defines none of its own). Every module is Node-runnable and receipted in the core group.

| Piece | Where | What it does |
|---|---|---|
| `WebRtcTransport` | `src/mp/transport/webRtcTransport.ts` | the Transport contract over one reliable ordered RTCDataChannel `match`: offers to the signaler's current host with its generation through the room relay, trickle ICE both ways, `bufferedAmount` as backpressure under the shared policy, `reconnect()` = a fresh offer with the shared backoff, `retarget()` = an immediate offer to a newly elected host, stale-generation / wrong-sender signals ignored, close reasons on `TRANSPORT_CLOSE`, the selected candidate pair's types (host / srflx / prflx / relay → TURN) from the stats, ICE from v1's `loadIceConfiguration` resolved per connection with a host-candidates fallback |
| `MigratingTransport` | `src/mp/transport/migratingTransport.ts` | swaps a running client's link (peer ↔ host loopback) as `reconnecting` → `open { resumed }`, so the MatchClient re-runs its handshake and keeps its prediction, events and retained state |
| `rtcClientLink` | `src/mp/match/rtcClientLink.ts` | the actor's `ClientLink` over a data channel (the wire CLOSE before the channel closes; `abandon()` drops a channel silently) and the host acceptor: one peer connection per offer of the current generation, answered through the room, the opened channel handed over labelled by ordinal; re-offers replace (REPLACED), stale / over-capacity offers refused, a channel that never opens dropped after 15 s |
| the browser host | `src/mp/host/` | `matchHost` (main thread: the Worker port and the acceptor up from construction, channels bridged as numbered links with transferred frames and pressure, the host's own seat through the loopback pair, reports forwarded, uplink and peers sampled), `matchHostCore` (in the Worker: the unchanged `server/match/matchActor.ts` on a manifest world, a HELLO gate verifying seat tokens with the per-match host secret through Web Crypto, `match_report` at `loading` / every phase / every `ROOM_MATCH_POLL_MS` and one `ended` report carrying the verdict, nothing after it (the room closes the match on that report and refuses anything later as `invalid_command`), a sealed keyframe of every entity every `ROOM_MATCH_KEYFRAME_INTERVAL_MS` and the boot configuration, sealed once at the boot, to each seat right after its WELCOME and to every seat every 10 s from the seal (an elected seat boots from the roster, `planFromRoster`, only when it cannot read that blob), links opened before the boot held), `migrationState` (AES-GCM under SHA-256(hostSecret ':migration'); the keyframe codec + extras; chunking under the event limit; the actor restore), `hostPlan` (the roster as `planStart` froze it, the WELCOME roster as the migration fallback), `seatTokenWeb`, `worldCollision` (below), `browserHostPort` (the Worker chunk), `inProcessHost.test-support` (the receipts' in-process core) |
| the session | `src/mp/session/matchSession.ts` | an `rtc://` `match_start` opens no socket: the named host boots the browser host and plays through its loopback, every other seat opens a `WebRtcTransport`, both behind a `MigratingTransport`; a `host_changed` with a NEWER generation is the migration (the start election and older ones are no-ops, the reason never decides); seats that cannot host (no Worker, the mobile tier, the never-host switch) send `host_decline` on join; a leaving host declines so the room elects the next; `host_only` on a report steps a stale host down to a peer; `ws(s)://` keeps the WebSocket path unchanged |
| status + surface | `networkStatus.ts`, `src/ui/multiplayerStatus.ts` | role, generation, host, candidate type, TURN, host uplink (kbit/s), peers served, migration in progress; the HOST badge, four rows behind the role, the migration banner ("New host: X · resuming…"); 18 keys in both catalogs; telemetry kinds `mp_host` / `mp_migrate` fold into the exit note as `:h<n>:m<n>` |

**Migration, both sides.** Keyframes are viewer-filtered (hidden enemy coordinates never reach a client — the AGENTS
invariant), so the plain snapshot stream cannot seed a new host. The host therefore broadcasts, inside wire EVENT
messages (`mp:keyframe`, `mp:config`, base64url chunks under `MAX_EVENT_JSON_BYTES`), a keyframe of EVERY entity
sealed with AES-GCM under a key derived from the per-match host secret: every peer keeps the newest blob without being
able to read it; only the seat the room elects — which receives `hostSecret` in its `host_changed` — opens it. The
elected seat overlays what it saw itself (its own newest assembled frame: exact for its allies and spotted enemies),
restores the actor (poses, health, ammo, reload, ERA, kills, damage, modules, crew, fires) and boots at
`max(resumeTick, keyframeTick + ticks elapsed since it arrived)`: the tick timeline stays continuous with the old host's,
so every client's server clock and input lead still fit; the actor skips the countdown and its battle clock and clock
limit continue (`MatchActorResume`). Entities hidden from the new host resume from the sealed keyframe, at most
`ROOM_MATCH_KEYFRAME_INTERVAL_MS` old. The old host's own leave drops its peers' channels without a wire CLOSE so their
clients read a lost link and wait for the election; a match that ended still closes with `MATCH_ENDED`.

**The resume hold (2026-10-10).** The world stood still through the outage, but the new actor used to start its loop
the moment it booted, before any seat was back. A hull restored with speed (its newest row, captured while it drove)
rolled on under the empty input — a released throttle coasts at 3.5 m/s², 9–17 m from 8–11 m/s — while the peers were
still re-offering, so a peer's first frame from the new host showed it that far from the last one it saw (the browser
e2e's "B's hull as C saw it moved 10.8 / 12.5 / 17.8 m across the migration" at moderate load, 4–6 m on production).
Now the elected seat names the seats it waits for (`resume.holdForSeats`: the room's connected players with a battle
seat, itself among them, the host that went not — `resumeHoldSeats`), and the core holds the restored world at the
resume tick until every one of them has sent a verified HELLO, or `RESUME_HOLD_MS` (3 s) has passed. The seats are
then welcomed together against the still world — each seat's own-row hint lands before the first tick — and the loop
starts. A seat that never comes back costs everyone at most 3 s more stillness; the hold shows in
`HostCoreStats.resumeHold` → `MatchHost.resumeHold` → `SessionP2pStatus.resumeHold` (the e2e's `bResumeHold`, with
`bSpeedAtCloseMps`). Receipt: `resumeHold.selftest` (bob lets go at 9.9 m/s, carl comes back 2 s later: carl's first
row of bob 6.32 m off his last without the hold, 0.48 m with it; a seat that never returns releases the world at 3 s).

**The first-boot WELCOME (2026-10-11).** The headless proofs' "every seat welcomed" timeouts at load ≥ 60 (on main as on
every branch) were seats lost on three legs, each of which ended the seat for good where a retry was due:
- *The HELLO window.* The browser host's gate closed any link not yet ATTACHED 5 s after it opened — a HELLO still under
  verification included — with HELLO_REQUIRED "hello timeout", and the seat read the CLOSE as the end of its seat. A
  HELLO is merely late when the host's main thread sits in a long task (the frame waits there on its way to the Worker),
  when the seat sends it from a starved thread, or when a loaded machine slows the seat-token check. Now the window is
  `HELLO_TIMEOUT_MS` = 15 s and closes only a link that has not said hello (a HELLO under verification is the host's own
  work).
- *A stale offer.* A seat whose first attempt timed out re-offers; when its abandoned offer reaches the host late, the
  acceptor's second-tab rule retires the link the seat is entering on with REPLACED "peer offered again".
- *The host's own seat.* The host's own client reconnects its loopback after a stall (5 s without authority: a long task
  on the host's tab); the core kept the old link 0, the second HELLO met UNEXPECTED_MESSAGE and the host's seat hung in
  `handshaking` while the match ran on without it. Now a resumed loopback is a fresh link (`link_open`), gated again.
Before its WELCOME, a seat closed with "hello timeout" or "peer offered again" asks its transport for a fresh link and
says hello again, `MAX_HELLO_RETRIES` = 3 times (`MatchClientStats.helloRetries`); after the WELCOME "peer offered
again" still means another tab took over. The dedicated service's own 5 s window gets the same retry. Receipt:
`helloGate.selftest` (virtual time, the real host runtime and core): a HELLO held 8 s is admitted; a silent link is closed
after three fresh links; a seat closed by a 2 s window re-offers once and is welcomed; the host's own seat is welcomed
again after a loopback reconnect; a seat a stale offer of its own replaced re-offers and is welcomed — on main each of
the four ends the seat (HELLO_REQUIRED twice, `handshaking`, REPLACED).

**The early peer link (2026-10-20, item/mp-rejoin-229; MP-228-REJOIN lever 1).** On the 227 rejoins the returning seat's
match transport stayed idle through its 15.5 s world load and then took 7.4 s to open, while the roster stage waited for
the WELCOME. A seat entering a match that is already `playing` on another seat's host now opens its WebRTC link when the
entry begins (`MatchSession.openEarlyPeerLink`), beside the presentation's world load; the match client is built on that
link once the world is ready and says hello then (`MatchClient.connect` on an open link), so the host attaches the seat
no earlier than before and the wire is unchanged. A starting match (its host boots after its own world), a seat the room
names as host and a re-entry that declines keep the late link; an early link that died, or an election onto this seat,
falls back to it; a leave closes a link no client owns yet. The browser host's `HELLO_TIMEOUT_MS` went from 15 s to 60 s
so the early link outlives the load. A client with early links carries a prediction digest no earlier build has
(`matchClient.ts` is in its closure, `wire/matchBuild.ts`), so an older host refuses it at its HELLO and no early link
meets the old window. `WebRtcTransport.linkTimeline` (began / offer / answer / open) rides `SessionP2pStatus.link` into
the e2e's rejoin entry trace (`linkMs`). Receipt: `tools/mp-p2p-early-link.selftest.mjs` (the real rooms service and
in-process hosts): a starting match links after its load; a re-entry's link opens during a 1.5 s load with no frame sent
and the WELCOME follows the load within a round trip on one offer; an abandoned entry closes its early link; a 400 ms
HELLO window closes the early link and the seat is still welcomed.

**The returning tab's battlefield (2026-10-20, item/mp-rejoin-229, lever 3).** The boot never builds a battlefield (boot
r8), so a tab reopened on a room's invite built the running match's world only after its whole Garage boot. The
composition now remembers the round this browser entered (`BrowserLoadPorts.rememberRound`: room code, match, map,
terrain variant; localStorage, two hours) and forgets it on an explicit leave or a room that is gone; a tab whose invite
names that room starts the battlefield on the room-intent background lane after its Garage stage (`prefetchWorld`, the
`#assault-trenches` key for Frontline), and the battle entry promotes the build instead of starting it. Phones skip it.
The e2e records the returning tab's activation trace and prefetch stats (`report.a2WorldLoad`) and its boot stages
(`report.a2BootTimings`). The same item guards a migration on a match link the client already closed (its recovery
gave up): `handleHostChanged` replaced the closed transport and threw "transport closed" in the page
(`matchSessionP2p.selftest`).

**A match that ends while a seat is entering (2026-10-11).** Production 215's second MP run: the returning seat's world
loaded for 150 s while the two defenders, idle, fell to the bots; the match ended in a defeat, and the seat's entry
waited out the whole stall window for a WELCOME the ended match could not send ("The match did not present in time",
two minutes behind the loader). A verdict that reaches a round before its reveal now refuses it at once with "The
match ended while you were joining." — a warning, not an entry error — and the room's lobby opens naming it. Receipt:
`browserComposition.selftest` (a verdict before the WELCOME refuses the entering round within the receipt's 2 s; on main
it is still entering). **Named at once (2026-10-13, MU.03).** The lobby could name it only after the covered Garage
restore, the slowest step of the teardown under load: production 219 showed it 16 s late (a 72 s Garage task), 221 not
within 20 s. The loader still covering the entry now carries it as its title ("Deployment ended" · "Returning to
Garage") before the seat leaves the match and before the restore, and the lobby repeats it once the loader fades
(`browserComposition.selftest`: with the Garage restore held open, the loader already names the refusal; on main it does
not).

**The collision source (decision).** The host fetches the same manifest the match container loads:
`vite.config.ts` emits `server/world-collision-manifests` under `/mp-collision` (`index.json` revalidated; every map
content-addressed as `<map>.<sha256[0..12]>.json`, cacheable; dev serves the source directory), and
`src/mp/host/worldCollision.ts` verifies the index's byte count and SHA-256 with Web Crypto, decodes with the server's
codec and builds `createHeadlessCollisionWorld` over the map's height field — the container's
`createDedicatedWorldCollision` step for step minus the disk. `worldCollision.selftest` proves the fetched world equals
the disk-loaded one (verdant: 6977 obstacles, the same concealers and heights). The alternative — the host's own
`WorldCollision` — was not taken: proving byte-identical simulation across the two collision structures would need a
soak of its own, while the manifest path is the one P3 certifies for the container. Cost: 56 MB of JSON in the build,
one map fetched per hosted match, nothing on the boot path.

**Manifest routes (2026-10-16; 2026-10-20, 229).** Each manifest format is served on its own route, and the production
before it keeps its own files there, frozen byte for byte, so a tab left open across a deploy that hosts (or is elected)
still decodes its own format and builds its own world. Since 229 the host reads `/mp-collision/v3/`: the v5 codec
(`server/collisionManifestCodec.ts`; the same records as v4 bit for bit, the base roster 69.0 → 57.9 MB, all shards
143.4 → 120.3 MB). Production 224's set at `/mp-collision/` and production 228's v4 set at `/mp-collision/v2/` are
retired (272: every deploy since has shipped, and the build-mismatch refusal sends any older tab to Refresh;
`collisionManifestRoutes.selftest`); the build serves `/mp-collision/v3/` alone. A new format adds a route and freezes
the production before it in the same way; retire a frozen set once the deploy after it has shipped.

**Bundle.** `vite build` at the base (a2b660786) and this tip: `main-*.js` 763,135 → 764,155 B raw (+1,020),
228,927 → 229,059 B brotli (+132). The host Worker chunk `matchHostWorker-*.js` is 10.4 MB raw / 2.1 MB brotli
(the actor, the simulation, the fleet builders) and loads only when a seat hosts. (2026-10-01: 1.33 MB raw / 0.29 MB
brotli from 11.55 / 1.78 — the actor reads the spec-only `src/vehicles/authorityFleet.ts` and the host loads its
roster's combat-anatomy chunks at boot: 0.49 MB raw / 77 KB brotli more for a 3-hull roster.)

**Receipts and proofs.** `roomClientSignals`, `webRtcTransport` (on the scripted WebRTC world
`rtcDouble.test-support.ts`), `rtcClientLink`, `matchActorResume`, `seatTokenWeb`, `hostPlan`, `migrationState`
(a real actor restored within 1 mm), `matchHost` (boot, loopback seat, WebRTC peer, bad token, reports, sealed
keyframes with the hidden enemy, migration to a second host at the continued tick, 0.00 m own-hull jump),
`worldCollision`, the extended `networkStatus` / `multiplayerStatus` / `telemetry` / `browserComposition` receipts,
and `tools/mp-p2p-headless.mjs` (core group): three real sessions with in-process hosts on the scripted WebRTC world
against `tools/mp-p2p-room-double.ts` (P1's relay order, election, secrets) — the rtc:// start, channels through
the relay, motion on every seat, sealed keyframes retained, the host's tab closing → the election after the grace →
the elected peer resumes at the continued tick (an ally's hull 0.38 m from where it was last seen, one tick of driving)
and the other peer follows, the old host back as a peer. `tools/mp-p2p-e2e.mjs` (`npm run test:net:v2:p2p`) is the
same flow in three headless Chromes with real WebRTC on localhost; `--rooms=wss://…` points it at the real room
service (no double: the election and the seats' ids come from the sessions' own facts, the host's reports are not
gated). While the old host re-enters, the two tabs still rendering draw at 320×200: two full battle frames starve the
shared headless GPU process during its program compile (four runs at host loads 19–40 lost that step to the
preparation budget before the law below and the shrink; the first entry passes because every tab compiles before any
renders). The existing `mp-exit-e2e` and `mp-browser-e2e` proofs keep the WebSocket path and stay green.
Runs 5–10 (2026-09-28 19:55–20:19, a foreign 700 % GPU load on the host, load 33–60): the start, the channels, the play
and the migration green every time steps A–C ran (B elected 3.4–3.8 s after A's tab closed, generation 2, C +120
snapshots in 4 s on B, B's hull 0.14–4.27 m from where C saw it, two reports from B, none refused); the old host's
return re-entered on its own 5.9 s after its page booted (the recorded timeline: runtime at 0.3 s, session `match` at
5.9 s) and its compile missed both windows — trace `compile` 5010 ms, `compileRetry` 5012 ms — the environment limit
the law is for, in `report.json`; one run lost even the first entry the same way (`compile` 5006 + `compileRetry`
5018 ms). Against the real service (`--rooms=wss://cot-rooms.kk23907751.workers.dev`) the Worker answers 403 to a
`http://127.0.0.1` page: its `ALLOWED_ORIGINS` is the site origin alone (cloudflare/rooms/wrangler.jsonc), so the
live run waits for a dev-origin allowance from P1 or a run from the site itself.

**Entry resilience (2026-09-28).** The strict shader preparation is a wall-clock-bounded operation
(`src/engine/programWarm.ts`, 5 s — unchanged). The v2 entry now treats a preparation that ran out of that budget the
way the reveal and paint budgets are treated (the 2026-09-25 law: extend once, then wait): `warm.compile` runs once
more with a fresh deadline before the entry fails with the same message; any other incomplete reason fails at once;
the extension is a `slow_reveal` beacon (`stage: compile`, `code: compile_extended`, the first attempt's ms, the
programs still pending — `src/main.ts` sends it) and a `compileRetry` stage in the load trace. On a real GPU with one
tab the compile takes 1–2 s; the second window covers a starved GPU process or a cold shader cache.
`browserComposition.selftest` proves budget → complete proceeds (two compiles, one beacon, the loader's "still
preparing"), budget twice fails with the message and no third attempt, invalidated never retries.

**A slow compile never refuses entry (2026-10-10, the MP shader-prep lane).** Production 207–211 still refused the
returning seat at load 54–84 (`compile` 5.0 s + `compileRetry` 5.0 s, "Battle shaders could not finish preparing"), and
the refusal itself stranded it: the Garage restore's own strict program warm missed its 5 s budget inside the covered
return, threw, and left the Garage unready (every scene frame suppressed), the loader on and no Rejoin battle. Now:
- `warm.compile` opens window after window while programs keep linking (a submitted program stays cached, a reflected
  one is not visited again), the loader showing how many are still linking. Four windows in a row with nothing linked,
  or 120 s in all, is the last resort: a `slow_reveal` beacon `compile_deferred`, and the entry goes on, the covered
  reveal linking the rest under the loader as the solo entry does. Only a preparation that cannot succeed refuses: a
  lost or replaced context (`invalidated`: "Battle graphics were lost while the battle prepared its shaders"), a failed
  native query or reflection ("Battle shaders failed to prepare on this device (reason)").
- `entryTimeoutMs` refuses only a round that stopped progressing (no stage, world or roster progress and no program
  linked for 120 s); a round still loading waits on in 30 s windows (one `slow_reveal` beacon `entry_extended`), up to
  10 min.
- The Garage restore (`src/engine/garageGpuWarmRuntime.ts`) treats a readiness proof that only ran out of time like a
  legacy compile failure: the covered settle frame links the rest (receipt `programWarmDeferred`); an invalidated proof
  still fails closed.
- After any refused entry the loader clears even if the Garage restore throws, and the held room's lobby opens again
  (`showActiveRoom`) naming why, with Rejoin battle while the match runs.
Receipts: `browserComposition.selftest` (windows while linking, the last resort reveals, broken preparations refused
with their reason, a throwing Garage restore still clears the loader and offers the room, Rejoin under load enters, the
entry wait extends a progressing round and refuses a stalled one) and `garageGpuWarmRuntime.selftest`.

**Open.** (1) ~~Two of P1's requests are honoured by design but wait for the merge to be proven against the real
service: `host_only` step-down and the report cadence are exercised only against the double.~~ P3 (§13.8): the step-down
is proven on the real actor by `tools/mp-p2p-stepdown.selftest.mjs` — and found the room client reading a stale election
on a re-sent `match_start`, fixed. (2) ~~A host_decline from a
running host is honoured by the double as "elect the next willing seat"; P1 keeps a host without a willing successor,
the client then simply stays.~~ P3: the double now applies P1's rule and `tools/mp-p2p-decline.selftest.mjs` proves the
client under it on the real actor (the match resumes on the last resort after the 30 s report budget). P1b (2026-09-28):
the room now elects at once on the decline (§13.2.1) and the same receipt measures 1 ms. (3) Hidden entities resume up to one keyframe interval old; a cheaper sealed *delta*
stream is the follow-up if the soak shows it matters. (4) The Worker chunk is heavy (10.4 MB raw): the fleet builders
ride along because the actor imports `tankFactory`; a fleet-family split for the host is the P3 optimisation. Done
2026-10-01: the actor reads the spec-only authority fleet (no builders) and the roster's calibration groups load at boot.
(5) The
three-browser proof against the real room service needs the Worker to allow a development origin (`ALLOWED_ORIGINS`)
or a run from the site origin — done from the site origin (`--site`, §13.8). (6) The old host's return in the headless proof is at the mercy of the host's GPU: the
compile budget (5 s, extended once) is a production constant; a green rejoin needs a quiet host.
(5) The e2e's `--grace` is 3 s (the contract's 8 s makes the proof slower, not different). (6) The unreliable snapshot
channel of §13.2 stays a measured follow-up.

**Landing note (deploy 114 → 115, 2026-09-28).** Deploy 114's build inlined Vercel's sensitive placeholder for
`VITE_ROOMS_URL`, so the served client resolved no room host; `src/deploymentPolicy.ts` now names the Workers for the official
site (`resolveRoomsUrl` treats an unusable value as unset), and `tools/mp-p2p-e2e.mjs --site=https://cot.kevinliu.studio`
runs the three-browser proof against the deployed site — the only origin the Worker admits.

### 13.8 Certification of the peer-to-peer match (P3, lane `mp/p2p-cert`, 2026-09-28)

**What was measured, and how.** `tools/mp-p2p-peer/` is one seat of a match with no renderer in a real Chrome tab: the
real `RoomClient` / `MatchSession` / `MatchClient` through `createHeadlessSession`, the browser host runtime with its
Worker chunk and the `/mp-collision` manifest when the room elects the seat, the browser's own `RTCPeerConnection`
(real WebRTC; ICE injected by the runner — host candidates for the LAN case, or production's STUN + TURN from
`https://cot.kevinliu.studio/api/ice` fetched with the site origin, the credential never leaving memory), scripted
driving, prediction against the manifest world; `window.__peer` exposes the facts. A serve-only vite middleware serves it
at `/mp-p2p-peer/` — never in the build (`tools/mp-p2p-peer.selftest.mjs`). `tools/mp-p2p-soak.mjs`
(`npm run test:net:v2:p2p:soak`) opens N+1 such tabs in one headless Chrome on one room of `wrangler dev`
(`cloudflare/rooms` — the Room Durable Object's own code under miniflare, `ALLOWED_ORIGINS` = the dev origin, the seat
secret in the gitignored `.dev.vars`), plays, closes the host's tab every `--migrate-every` minutes, measures the migration
on every seat, re-opens the old host as a peer, and writes `soak-<N>.json` + `soak-<N>.md` with the verdicts below.
Every run: verdant, standard rules, no bots, every hull driving and firing on the scripted controls, one machine (an
18-core Mac under other sessions' load 7–15), Chrome at nice 19 under the probe mutex. Reports: the lane's scratchpad
`p3/soak-*/` (`soak-4.md`, `soak-14.md`, `soak-28.md`).

**Verdicts (host candidates only — the LAN shape; production ICE below).**

| Check (budget) | 2v2 (4 seats, 2 min, 1 migration) | 7v7 (14 seats, 5 min, 2 migrations) | 14v14 (28 seats, 6 min, 1 migration) |
|---|---|---|---|
| Entry: start → WELCOME on every seat | 1.17 s (all four) | 1.19–1.21 s | 2.02–2.07 s |
| Host tick cost, the Worker's actor loop (p95 ≤ 8 ms) | p50 0.2 / p95 0.4 / max 2.1 ms — PASS | p50 0.4 / p95 1.1 / max 50.7 ms (one late wake-up of 39.5 ms) — PASS | p50 1.1 / p95 2.3 (worst sample 3.0) / max 33.4 ms; 0 dropped ticks, 0 stalls — PASS |
| Snapshot rate per peer (≥ 24 Hz of 30) | 30.0 (min 29.5) — PASS | 30.0 (min 29.6) — PASS | 29.9 (min 29.5) — PASS |
| Host uplink, getStats bytes per data channel (report; > 4 Mbit/s names P3b) | 239 kbit/s median (max 273) | 1,712 kbit/s median (p95 2,088, max 2,753) | **4,853 kbit/s median (p95 7,113, max 8,758) — over the line: P3b** |
| Host downlink / peer downlink | 79 / – kbit/s | 342 / – kbit/s | 712 / 181 kbit/s (peer max 303) |
| RTT (wire pings, median) / candidate pair | 0.7 ms / host | 0.5 ms / host | 0.5–0.9 ms / host |
| Lost frames (loss rate, stale, missing baselines, backpressure drops, client stalls) | 0 / 0 / 0 / 0 / 0 | 0 / 0 / 0 / 0 / 0 | 0 / 0 / 0 / 0 / 0 |
| Migration: host loss → first snapshot from the new host on EVERY seat (≤ 12 s) | 9.20 s (host_changed 8.01 s, new host live 9.15 s) — PASS | 9.97 s and 10.18 s (host_changed 8.02 / 8.01 s, new host live 9.93 / 10.14 s) — PASS | **17.29 s on one seat (26 of 27 within 10.71 s; host_changed 8.02 s, new host live 10.66 s) — FAIL** |
| Migration: tick timeline continuous, every seat live, no reset | PASS (resume tick 4120 ≥ old host's 3603) | PASS | PASS (resume tick ≥ 10900) |
| Migration: own-hull jump on the presented pose (0.0 m) — allies of the new host / enemies / the new host itself | 3.5 / 28.4 / 4.9 m — FAIL | 5.8 and 4.8 / 28.0 and 6.4 / 0.8 and 0.3 m — FAIL | 5.5 / 5.0 / 0.5 m — FAIL; on the authority rows alone 1.0 / 6.1 / 0.07 m; the prediction's lead at the loss up to 4.0 m |
| Old host back as a peer of the new one | 709 ms | 763 / 763 ms | 762 ms |
| Peer desync at the end: the own predicted hull against the authority's newest row for it (≤ 0.5 m) | 0.026 m — PASS (run max free 1.0 m, contact 1.6 m) | 0.013 m — PASS (run max free 3.3 m; 9 of 13 predicting: the harness's `getSpec` lacked `leo2_improved`, fixed for the later runs) | 0.088 m — PASS (27 of 27 predicting; run max free 4.0 m, contact 6.2 m, 51 hard snaps over 6 min) |
| Peer tab RSS (≤ 150 MB) | 248 MB — FAIL in this harness (JS heap 31–48 MB) | 238 MB (median 185; heap 30–68 MB) — FAIL | 290 MB (median 228; heap ≤ 70 MB); the host's renderer 939 MB — FAIL |
| Console errors (0) | 1 (the harness page's missing favicon; fixed) | 0 — PASS | 0 — PASS |
| Room messages per match, client→room + room→client | 106 + 166 (start 21 + 37) | 672 + 1,235 (start 81 + 137) | 1,206 + 3,018 (start 165 + 277) |

**Production ICE (STUN + the six Cloudflare TURN transports from `/api/ice`; the pairs still select host candidates on
one machine).** 12–16 candidates gather per connection (median 12, relay 8) in 0.5–1 s. 7v7 start: 260 + 316 messages,
joins 1.15 s, migration 9.71 s, no socket closed. 14v14 start with trickle ICE: **611 + 732 messages in the burst**,
joins 1.67–1.72 s, one room socket closed by the service during the run (`1008 resume_denied`), migration 10.46 s.
The host's own socket answering 27 offers with a dozen trickled candidates each rides the room's rate window
(`ROOM_RATE_MAX_MESSAGES` = 120 per 10 s; past it the socket is closed as `rate_limit`, the host counted absent, the
match migrated at its own start) — 7v7 crossed it only by the window's phase. **Fix landed in this lane, client-only,
inside §13's contract:** both sides wait for ICE gathering to complete (`awaitIceGathering`, capped at
`ICE_GATHER_CAP_MS` = 2.5 s) and send the offer / the answer with every gathered candidate inside its SDP (the room never
parses SDP; a dozen candidates stay far under the 8 KB signal); only a candidate gathered after that trickles. The same
14v14 start on production ICE then costs **57 + 169 messages**, joins 1.88–2.73 s (gathering 0.84 s median, 2.64 s max — the cap
hit thrice), no socket closed, migration 10.73 s, 457 client→room messages for a 2-minute match. Receipts:
`webRtcTransport.selftest` (the wait, the embedded candidates, the late trickle, the cap), `rtcClientLink.selftest`,
`matchHost.selftest`, `matchSessionP2p.selftest`, `mp-p2p-headless.selftest`.

**Room-service cost (the Free plan bills each incoming message as a request; 100,000 a day).** With the batched
candidates a 14v14 match costs ≈ 230 messages to start (57 in, 169 out) and then, per minute of play, 28 seats × 4 keepalive
pings + 6 host reports ≈ 118 client→room messages (plus the same number of pongs out and a `room_state` to every seat on each
join / ready / decline / election — 1,728 of the 3,018 outgoing messages of the 6-minute 14v14). A 30-minute 14v14 therefore
costs ≈ 3,800 incoming messages: **≈ 26 matches a day of headroom counting client→room messages alone, ≈ 9 counting both
directions** — and the keepalive is 85 % of it. What P1 should add: a longer keepalive while a match plays (60 s: the Durable
Object's hibernation keeps the socket; the 15 s ping serves only the RTT readout — this alone quadruples the headroom), and
`room_state` diffs or a coalesced broadcast at the start (28 readies → 28 broadcasts of 28 seats each). Note: if Cloudflare bills
hibernated-socket messages at its documented 20:1 ratio the headroom is 20× the figures above; the certification counts every
message as one request as the brief instructed. **Done in P1b (2026-09-28):** the keepalive stays at 15 s but is the room's
text frame, answered by the Durable Object's auto-response without waking it (not a handled message at all), and `room_state`
is coalesced — the measurements are in "Room cost after P1b" below.

**Room cost after P1b (2026-09-29, lane `mp/p2p-rooms-cost` at `4902f2394` under `wrangler dev`, the same soak arguments
as the rows above — 7v7: 5 min, 2 migrations; 14v14: 6 min, 1 migration — Chrome at nice 19 under the probe mutex, machine
load 11–25 from other sessions; reports in the lane's scratchpad `p1b/soak-7v7/soak-14.md` and `p1b/soak-14v14/soak-28.md`).**
The peer harness now counts the keepalive frames apart (`keepalive:ping` / `keepalive:pong`): they are answered by the
runtime's auto-response and never reach the object, so the billed column excludes them; the "before" rows are the
certification's own runs on the P3 tip (whose 7v7 predates the ICE batching, hence its candidates and refusals).

| Run | client→room, total | of which keepalive frames (unbilled) | handled client→room (billed 1:1) | room→client | `room_state` | Headroom on 100,000 / day: handled 1:1 / both directions / Cloudflare's published rule (outgoing free, incoming 20:1, + 1 per socket) |
|---|---|---|---|---|---|---|
| 7v7 before (P3) | 672 | 0 — 278 `room_ping` envelopes, handled and billed | 672 | 1,235 | 507 | 148 / 52 / – |
| 7v7 after (P1b) | 460 | 278 | **182** | **727** | **211** | **549** / 110 / 3,846 (26 requests per match) |
| 14v14 before (P3, 6 min) | 1,206 | 0 — 670 envelopes | 1,206 | 3,018 | 1,728 | 82 / 23 / – |
| 14v14 before (P3, ICE batched, 2 min) | 457 | 0 — 223 envelopes | 457 | 2,269 | 1,728 | 218 / 36 / – |
| 14v14 after (P1b, 6 min) | 929 | 671 | **258** | **1,556** | **543** | **387** / 55 / 2,380 (42 requests per match) |

By type at 14v14, before (the 6-minute P3 run) → after: `room_ping` 670 handled → 0 (671 `keepalive:ping` frames, unbilled);
`room_signal:candidate` 276 → 0 and its 220 relays and 84 `signal_target` refusals → 0 / 28 (P3's own ICE batching, already
on the tip); offers 83 → 82, answers 55 → 54, `match_report` 38 → 38, `set_ready` 28 → 28, `room_join` 28 → 28,
`host_decline` 25 → 25, create / team / start 1 each; `room_state` 1,728 → 543 (the 28 sequential joins, instant by the rule,
still fan out to every seat already present — 378 of the 543; the readies and declines that used to fan out 28 times each
now ride one broadcast per 300 ms window); `room_ack` 93 → 93, `host_changed` 55 → 55, `match_start` 29 → 29. The steady
state of a running match is now the host's report every 10 s (every 30 s since §13.29: 60 reports, not 180) and nothing else: a 30-minute 14v14 costs ≈ 220 handled
messages at the start and per migration plus 180 reports ≈ 400 requests on the conservative rule — **≈ 250 matches a day of
headroom (the certification's figure was 26), ≈ 2,000 on the published rule** — and a keepalive that is free at any cadence.
Nothing else moved: 7v7 snapshot rate 30 Hz (min 29.5), host tick p50 0.4 / p95 1.1 ms, uplink 1,596 kbit/s median, 0 lost
frames, migrations 9,648 ms worst (P3: 9,970 / 10,180); 14v14 snapshot 29.9 Hz (min 29.5), host tick p50 1.1 / p95 2.4 ms,
uplink 4,937 kbit/s median (P3b's line, as before), 0 lost frames, entry 1.73–1.78 s (P3: 2.02–2.07 s), the migration 11,339 ms
on the worst seat with no seat missing (P3: 17,290 ms on one seat — the WebRTC re-offer timeout P3b names), `host_changed`
8,020 ms, desync 0.095 m, 0 console errors; the hull jump and the peer tab RSS fail as in the certification (P3b / P4).

**Migration timing (where the 12 s go).** The 8.0 s socket grace, 1.1–2.6 s for the elected seat to boot (the Worker chunk,
the manifest, the actor restored from the sealed keyframe: 1.1 s at 4 entities, 1.9 s at 14, 2.6 s at 28), and 30–50 ms
to the first snapshot on every seat. The 17.3 s outlier at 14v14 (seat p3s20, 3 reconnects instead of 2) is one peer whose
first offer to the new host never opened: the transport's attempt timeout (8 s, the WebSocket policy) then a retry that connected
at once. P3b: a shorter attempt timeout for the WebRTC re-offer (3–4 s), or a second offer when the peer connection reports
`failed` before the timeout — the room's election and boot are within budget on every other seat.

**Migration state (why the hull jumps).** The presented own-hull jump decomposes into (a) the authority rows: for the new host
itself 0.07–0.25 m and for its allies ≤ 1.0 m (the new host overlays its own newest frame — exact for what it could see), for
enemies and for allies outside the new host's interest range up to a keyframe interval of motion (6–28 m at the scripted
speeds: the sealed keyframe is up to `ROOM_MATCH_KEYFRAME_INTERVAL_MS` = 2 s old — §13.7's open item (3)); plus (b) the
client's own prediction lead (the RTT/2 + lead ticks it runs ahead of the row: 0.8–4.0 m at the loss), which the resume
resets because the client cannot replay 8–10 s of inputs (its replay window is 400 ms). "0.0 m" therefore holds only for a
hull at rest. P3b options, each a cost: sealed keyframes every 500 ms (4× the sealed traffic: ~1.7 Mbit/s more host uplink at
14v14), sealed deltas (§13.7 (3)), or each peer offering its own last authority row at the re-offer bounded by the keyframe
age × the hull's top speed (a client's row for itself, never for others — the AGENTS invariant holds, the bound closes the
teleport).

**Host capacity (the honest limit, §13.3).** The host's uplink is 180 kbit/s per viewer at 30 Hz (22.5 KB/s: the charter's
12–18 KB/s for 28 rows plus the sealed keyframe every 2 s and SCTP framing) — 4.9 Mbit/s at 27 viewers, over the 4 Mbit/s
line. P3b (not built here): the interest tiers §13.3 promises (20 → 15 → 10 Hz by distance — the publisher sends 30 Hz to
every viewer today), the unreliable channel of §13.2 for snapshots, or per-peer rate adaptation from `bufferedAmount`. The
host's CPU is not the limit: p95 2.3 ms per tick at 28 entities with 27 links.

**Memory.** The harness runs the dev server's unbundled module graph (source maps, the fleet specs, the manifest world for
prediction), so its renderers weigh 185–290 MB against the 150 MB budget while their JS heaps stay at 30–70 MB; the host's
renderer (the actor Worker with the 10 MB chunk and the collision world) 630–950 MB. The budget must be re-measured on the
built site (P4's cutover gate): the JS heap says the session itself is small.

**Decline rule (P1 ↔ the double).** `tools/mp-p2p-room-double.ts` now imports P1's `electHost` (a declined commander hosts
only as the last resort), keeps a running host that declines without a willing successor, times a host's silent reports out
(`reportStaleMs`) and broadcasts the room after a decline. `tools/mp-p2p-decline.selftest.mjs` proves the client under that
rule on the REAL actor (`server/rooms` with `matchTransport: 'p2p'`, its deadlines on a fake clock) and on the double: the hosting
admin's Garage return with every other commander declined keeps it as host (no election), the peers wait on a lost link, the
report budget (`ROOM_MATCH_REPORT_STALE_AFTER_MS`, 30 s then, 90 s since §13.29) migrates with `timeout` to the last resort, which resumes from its sealed
keyframe at the continued tick; the other peer follows; the old host re-enters as a peer. The cost of P1's rule is that stall:
30 s instead of the 8 s grace. What P1 should add: treat a decline from the RUNNING host as `left` (the client only declines
while hosting when it is leaving the match — its actor is already gone), so the last resort is elected at once. **Done in
P1b (2026-09-28, §13.2.1):** the same receipt now measures the election 1 ms after the decline on the real actor and on the
double, the successor live 53 ms after it, with the stepped-down guard keeping two unable seats from electing each other.

**Real-service proofs.** `tools/mp-p2p-e2e.mjs --site=https://cot.kevinliu.studio --grace=8000` on this lane's tools against
the deployed site (stamp `de5322e7d`, 2026-09-28 22:48): PASS in 87 s — A hosting two peers on `rtc://`, C saw B move 17.4 m
over 364 snapshots in 12 s, A closed → B elected after 8,337 ms (generation 2), C live on B with +120 snapshots in 4 s, B's hull
2.12 m from where C saw it, A back as a peer on the auto path in one attempt (compile 2,572 ms), 0 browser errors. The
`host_only` step-down and the report cadence: the deployed run's reports are not observable from outside the Worker; the
cadence is receipted against the real actor's rules (`matchSessionP2p.selftest`: `loading`, every phase, every `ROOM_MATCH_REPORT_INTERVAL_MS`; one
`ended`), and the step-down is proven end to end on the real actor by `tools/mp-p2p-stepdown.selftest.mjs` — which found a
client bug first: a host whose ROOM socket dropped past the grace (its tab and actor alive) came back to a re-sent
`match_start` naming the successor at generation 2, but `RoomClient.generation` / `hostId` answered from the stale start
election it still held, so it offered to itself at generation 1 forever (the soak's `--migrate-mode=stepdown` run: 5
reconnects, never live). Fixed in this lane: a newer generation in a re-sent `match_start` supersedes the held election,
and the session's same-match re-entry steps a replaced host down at once (the `host_only` refusal of its next report stays
the fallback). On the real actor: p2 elected 8,030 ms after the blip, p3 followed, p1 back received `rtc://…/2` with host p2,
stepped down and was live as a peer of p2 within milliseconds of re-joining, p2 serving both. On the real Worker code
(`wrangler dev`, the soak's `--migrate-mode=stepdown` at 2v2): host_changed 8.01 s after the blip, the successor live at 9.19 s,
every seat on it by 9.23 s, and the old host — its actor still running until then — stepped down 7 ms after re-joining
(`match_start re-sent`) and played on as a peer of the new host.

**TURN entry soak.** `--ice=relay` (`iceTransportPolicy: 'relay'` on every peer connection, both ends, the credentials
from `https://cot.kevinliu.studio/api/ice` fetched with the site origin — 1 STUN + 6 TURN urls, TTL 28,800 s) at 2v2 for 3
minutes with two migrations: every candidate pair `relay` (12 relay candidates gathered per connection, 171 ms median; one
connection hit the 2.5 s gathering cap), joins 1.08–1.09 s (2.95 s for the capped one), wire RTT through Cloudflare's TURN
18.8 ms min / 21.2 median / 61 p95 (max 324 during a migration), host uplink 228 kbit/s at 3 peers, no lost frames,
migrations 9.29 s and 10.86 s to the first snapshot on every seat (host_changed 8.01 s, the new host live 9.24 / 9.12 s; one
relayed re-offer took 1.7 s longer than the others), the old host back as a relay peer in 755 / 763 ms, ICE resolved 26
times (once per connection — the renewal path `webRtcTransport.selftest` / `rtcClientLink.selftest` receipt: a renewed
credential reaches the next offer / answer). The credential TTL is 28,800 s on production (`expiresInSeconds`) and the standard ruleset's clock is 900 s
(`src/sim/matchRuleset.ts` — every mode's clock is at most 15 minutes): **no match can outlive a credential**, so the renewal
path matters only for re-offers, where it is receipted. The hold: a second relay-only 2v2 played until its own verdict at
t+453 s (every seat driving and firing; 13,758 snapshots per seat) with every relayed link up the whole way — RTT through
TURN 19.3 min / 21.5 median / 33 p95 ms, host uplink 231 kbit/s median, 0 lost frames, 0 stale snapshots, 0 reconnects, desync
0.007 m at the end. The 65-minute run the brief asked for was started and stopped after 6 minutes once the clock cap made it
moot (a match cannot last 65 minutes); the soak now ends a run on the match's own end and `--fire=0` keeps a hold from
ending on a verdict.

**Realism run (the real game page as host).** `--host=game`: the game page itself (`?mp=v2`, the Play menu's LAN room,
the renderer, the HUD, its own client) hosting three harness seats for 2 minutes with one migration away from it: the game
host entered its battle in 8.07 s and its peers were welcomed 8.5 s after the start (they wait for the host's actor, which
boots after the page's battle load); host uplink 136 kbit/s at 3 peers; host tick p95 0.3 ms; the game host's tab closed →
host_changed 8.04 s → a harness seat live 9.25 s → every remaining seat on it within 9.25 s, tick continuous; jumps allies
1.42 m (rows 0.08 m), enemies 0.45 m, the new host 0.26 m; desync at the end 0.001 m; 0 console errors on the game page;
room messages 52 in + 94 out.

**Open for P3b / P1 / P4 (each named above):** P3b — the host uplink at 14v14 (interest tiers, the unreliable channel, or
per-peer rate adaptation), the WebRTC re-offer timeout / retry on `failed`, the migration seed for unseen hulls (a shorter
sealed keyframe cadence, sealed deltas, or a bounded own-row hint). ~~P1 — the in-match keepalive interval, coalesced
`room_state` broadcasts, a running host's decline treated as `left`.~~ Done in P1b (2026-09-28/29: the unbilled keepalive
frame, the 300 ms broadcast window, the decline as a departure — "Room cost after P1b" above); what remains on the room's
cost is the join fan-out (instant by the rule: 378 of the 543 `room_state` at 14v14) if it ever matters. P4 — the peer tab RSS
on the built site, the credential TTL (28,800 s on production: no match in this certification crossed it; the per-connection
renewal is receipted).

### 13.9 Host bandwidth, re-offers and the migration seed (P3b, lane `mp/p2p-bandwidth`, 2026-09-29)

The certification's line: a 14v14 host uplink ≤ 4 Mbit/s median (aim ≈ 3) and p95 ≤ 5.5 Mbit/s from a home connection,
with §13.8's gates unchanged (desync ≤ 0.5 m, migration ≤ 12 s on every seat, 0 console errors, no reset). P3 measured
4,853 kbit/s median (p95 7,113) at 30 Hz to every viewer: ≈ 180 kbit/s per viewer for 28 rows plus the sealed keyframe.

**13.9.1 Interest tiers (§13.3, built here).** The spotting filter stays upstream and unchanged: the authority's viewer
snapshot decides WHICH entities a viewer receives, and a hidden enemy is never sent at any tier. The publisher
(`server/match/matchActor.ts` `buildFrame`, the rules in `server/match/interestTiers.ts`) then decides HOW OFTEN each
visible entity's row is refreshed for that viewer:

| Tier | Who | Cadence |
|---|---|---|
| near | the viewer's own vehicle; any visible entity within **100 m** of the viewer's hull; any entity **engaged** with the viewer in the last **4 s** (a hit either way, a shell of its landing within 15 m of the viewer, a ram — read from the events the viewer receives) | every snapshot |
| mid | 100–**300 m** | every second snapshot |
| far | beyond 300 m | every third snapshot |

The radii are the fleet's engagement ranges: spotting is unconditional inside 50 m and reaches 445 m at most
(`src/sim/spotting.ts`), the guns engage at 100–400 m, the battlefields span 600–1,000 m. Inside 100 m a hull can ram,
flank or be aimed at within a second; out to 300 m every second sample still places a hull at 15 m/s within 0.5 m of
its true pose at the client's interpolation delay; beyond it every third sample keeps a distant hull to a metre.
Refreshes are phased by entity id ((snapshot index + id) mod cadence), so the far rows never all land on one
snapshot; a row that is not refreshed is the one the viewer already holds, which the delta codec sends as nothing at
all. Spectators have no hull to measure from and receive every entity at full rate. Events (shots, hits, deaths, chat)
are never tiered. A tier change from far to near refreshes on the next snapshot (the near cadence is 1).

**The wire (protocol 2).** Every `EntityRow` carries `tick`, the authority tick it was captured at, and the row codec
gained group 16 `AGE` — a varint `packet tick − row tick`, present only when a row predates its packet: on a keyframe
carrying a held row, or a delta whose row was refreshed before the packet (an ack lagging). A patched row without AGE
was captured at the packet's tick; a row a delta leaves untouched keeps its baseline tick — including a fresh capture
whose fields did not change (a hull at rest), whose older tick is then still an exact pose. The frame layout of
protocol 1 is unchanged (`WIRE_VERSION` stays 1): a mismatch between builds is caught at the handshake as
`PROTOCOL_VERSION`. (2026-10-12: that held only while the layout stayed put. Every wire bump since 09-29 changed the
first byte, and a host refuses a HELLO of another wire as `bad_version` with a CLOSE the other build cannot decode. So
the client reads the first byte of any frame it cannot decode before its WELCOME, ends the join as `PROTOCOL_VERSION`
and tells the player the host is older or newer and to refresh: `matchBuildGate.selftest`.) A held row costs 0 B on a delta and 2 B on a keyframe (`wire.selftest`).

**Same wire, other code (2026-10-13, MP stream plan step 13).** The first byte names the layout, not the code behind it:
deploys 219-222 all speak wire 5 / protocol 6, so a tab left open on one build can host a seat of the next, and after
every deploy the peer-to-peer host is often an old tab. The host's authority and the seat's prediction both run
`src/sim`'s movement; when they differ the seat mispredicts silently. Every build now stamps the HELLO's free-form
`clientBuild` with one line, `<app version> t<commit seconds, base36> p<12 hex> a<12 hex>` (`src/mp/wire/matchBuild.ts`;
`tools/matchBuild.ts` computes it at build time and `vite.config.ts` defines `__COT_MATCH_BUILD__`, which reaches the page
and the host Worker alike). `p` hashes the source closure of the seat's prediction (`prediction.ts`, `predictionWorld.ts`,
`matchClient.ts`, the vehicle specs: about 52 files, no render, FX, audio or UI code), `a` the host's authority
(`matchActor.ts`, `matchHostCore.ts`: about 430 files); type-only imports and packages are not followed. The actor
compares the HELLO with its own line after the token checks and before the seat's live link is replaced: another `p` is
refused with `PROTOCOL_VERSION` and a refusal code as the CLOSE detail (`build_mismatch`, or `build_host_older` /
`build_host_newer` when the commit times order them). The joining client words the code in its own build ("Refresh the
page to join: your game version differs from the host's." plus "The host is running an older version, so ask them to
refresh too." or "A newer version of the game is out."), the entry fails with the code (`MatchRefusedError`), and the
lobby shows it in the player's locale (`playMenu.entryRefusal.*` in both catalogs; the other-wire gate and "the match
ended while you were joining" use the same path). A refused seat only fails its own entry: it is a peer, so its
`leaveMatch` sends no `host_decline`, and the room elects nobody. Another `a` or another version alone is admitted and
logged (the host is authoritative; the seat predicts the same). An unstamped side (a build
before this check sent its vite mode, `production`; Node, dev and headless runs send `dev`) is admitted as before, so the
check takes effect between two builds that both carry it. Of the deploys 214-222, the prediction closure changed in
215 (`matchObjectiveLayouts`), 217 and 218 (`matchClient`), 219 (wire 5, which the first byte already caught) and 222
(`matchModes`, `matchRuleset`, `collision.ts`).
Receipts: `matchBuild.selftest` (the line and its bounds; the verdicts and refusal codes, their words and both catalogs'
keys; the closures on a scratch tree — an authority-only edit moves `a` alone, shared movement both, a type-only
dependency neither; this tree's closures; the actor refusing before it replaces a live link, admitting and logging an
authority-only seat; the client wording the host's code; in a room of the signaling double, a refused seat is never a
`host_decline` and never an election — the host keeps generation 1 and its match), `browserComposition.selftest` (the
entry fails with the code, the lobby gets the code and the English fallback), `playMenu.selftest` (the codes map to
catalog keys).

**The client.** `RemoteInterpolator` presents each entity between its own two nearest distinct samples (rows of the
same tick are one sample however many frames carry them) and continues an entity from its own newest sample when the
render time has passed it — never a held row read as a fresh pose. With the delay at two snapshot intervals behind the
server's now, a mid-tier entity is always bracketed; a far-tier one is continued at most one interval past its sample at
its worst phase (the frame cap), and on a dry buffer at most the frame cap plus its cadence. `interpolation.selftest`
drives a near, a mid and a far entity at 10 m/s and holds every one to v·dt per frame; a held row read as fresh would
step 0, 0, 3·v·dt.

**13.9.2 The snapshot rate is the host's choice.** `MatchActorOptions.snapshotHz` (SNAPSHOT_HZ by default, any
divisor of the tick rate) is named by the WELCOME; the client adopts it — the interpolator's delay bounds (two to four
intervals) and extrapolation cap (one) follow in intervals, the snapshot stream's loss estimate counts gaps in the
named cadence, the status model reads it as the expected rate (20 of 20 is not a degraded cadence). It reaches the host
through `MatchSessionP2pOptions.snapshotHz` → `HostBootConfig.snapshotHz` on both boot paths; the peer harness takes
`?snapshotHz=`, the soak `--snapshot-hz`. `src/mp/match/snapshotRate.selftest.mjs`: the real actor at 20 and at 30 Hz
with a real `MatchClient` over the loopback pair on the dedicated collision world — 80 / 120 snapshots in 4 s, the delay
100 / 68 ms, no false gaps, own misprediction 1.7 mm at both, 25 Hz refused. Which rate the near tier runs at is decided
by the measurements in 13.9.6.

**13.9.3 Per-peer rate adaptation.** `SNAPSHOT_SKIP_BYTES` = 16 KB (≈ 0.7 s of snapshots at 14v14): a viewer whose
channel holds more unsent than that has its snapshot *skipped* — never delayed, never queued behind, so the next one it
receives is the freshest and the other peers are untouched (each link is sent to on its own); above the 64 KB soft bound
for 2 s, or the 512 KB hard bound at once, the link closes as BACKPRESSURE as before. During a peer's covered entry, the
first `ENTRY_BACKPRESSURE_GRACE_MS` = 120 s after its WELCOME, the soft bound closes the link only after
`ENTRY_BACKPRESSURE_SUSTAINED_MS` = 60 s of continuous pressure (2026-10-10: under load ~110 the entry's synchronous steps,
4.3 s and 2.9 s, kept two peers from draining for over 2 s and the new host's actor dropped both 26 s after their
WELCOME); a loading peer drains between its steps, which restarts the clock, and a dead link still closes. The count surfaces as
`HostCoreStats.snapshotSkips` → `MatchHost.snapshotSkips` → `SessionP2pStatus.snapshotSkips` →
`NetworkStatusSnapshot.hostSnapshotSkips` and `window.__peer.status().host.core.snapshotSkips`, which the soak reports.
`matchActor.selftest`: a peer over the bound is skipped and counted, the others keep their cadence, no close, deltas
resume against the acknowledged baseline when it drains.

**13.9.4 Re-offer timing.** `RTC_OFFER_CONNECT_TIMEOUT_MS` = 3.5 s counted from the moment the offer leaves (after the
local ICE gathering, so a slow gather never eats into it): the host's answer takes its own gathering (capped at 2.5 s)
plus two relay hops plus the DTLS and SCTP handshakes — under a second on a LAN, two to three through TURN — so an offer
without a channel after 3.5 s is a lost offer, not a slow one, and it is re-offered **at once** (`retryDelayMs` 0), as
is an attempt whose ICE agent reports `failed` while connecting. The WebSocket policy's 8 s attempt timeout stays as the
outer bound from the attempt's start (a hung credential fetch), with its backoff; a dropped *open* channel keeps the 250 ms
backoff (the host is gone, the room's election is what it waits for). And the other way a first offer is lost: an offer
that reaches the elected seat before its acceptor exists (its `host_changed` and a peer's offer race on separate sockets)
— `RoomClient.recentOffers()` keeps the newest offer per sender for the current generation for 5 s and
`createRtcHostAcceptor` drains it at construction (`recoveredOffers`), so the peer is answered instead of waiting out its
timer. Receipts: `webRtcTransport.selftest` (a mute host: the second offer leaves 3.5 s after the first, at once, and is
answered when the host wakes; a failed agent re-offers at once; an offer that never leaves fails on the 8 s policy with
the backoff; the never-opens window exhausts on 3.5 s attempts), `rtcClientLink.selftest` (an offer relayed before the
acceptor existed is answered at construction, the peer never re-offers), `roomClientSignals.selftest` (one offer per
sender, the running generation only, drained on read, gone past the window).

**13.9.5 The migration seed for unseen hulls.** Three candidates were costed by uplink: sealed keyframes every 500 ms
(4× today's sealed traffic — ≈ 20 → 80 kbit/s per viewer, ≈ 2 Mbit/s more at 27 viewers), sealed deltas every 500 ms
on top of the 2 s keyframes (≈ 16 kbit/s more per viewer, ≈ 0.4 Mbit/s at 27), or **a bounded own-row hint** — nothing
in the steady state: one 32-byte message per seat per migration. The hint is the seat's own newest authority row from
the host it lost (the same authority's row, never the client's prediction), sent as `RESUME_HINT` right after the HELLO
of a resumed link (`MatchClient`: a migrated `MigratingTransport` opens with `resumed`; a plain reconnect sends it too
and the actor ignores it). The elected host's actor (`receiveResumeHint`) applies it to the seat's entity only when it
resumed a migration, the entity was restored from the migration state (`applyResumeState` names each restored row's
tick and position through `MatchActor.noteRestoredRow`), no hint was taken for it yet, the row is newer than the
restored one and older than the resume tick, and it lies within the distance the hull could have driven since the
restored row — (ticks between) × top speed × 1.25 + 3 m, the fleet's fastest hull as the floor — pose fields and the
row's body bits only (protocol 12, round 3 A14: the hint seats its ground contact and body mode as a row does,
`authorityRow.ts applyAuthorityRow`, never from its height over the terrain), never combat state. The bits widen no trust
the pose did not carry: a hint's pitch and roll already decided the rigid phase on the actor's next step (`movement.ts`
settles a grounded tumbling hull whose fit is upright; a forged upright hint over a restored overturned row was supported
after one step before protocol 12), so the bits seat at the hint what the step would have, and both stay bounded by the
tick, distance and once-only checks above. A client never places itself: a claim outside those bounds is refused and counted
(`ResumeHintStats.reasons`). Bots, disconnected seats and hulls nobody re-offers still resume from the sealed keyframe
(≤ 2 s old); the seed covers every hull whose own seat comes back, which is what the certification's own-hull gate
measures. Receipts: `matchActorResume.selftest` (older / future / too far / unrestored / spectator / repeated refused, one
bounded hint applied, none on an actor that did not resume), `matchHost.selftest` (the old host's driving hull, hidden
from bob, restored by bob's actor from the sealed keyframe metres behind its own last row, then the old host back as a
WebRTC peer: its hint applied, bob's own refused as no newer, the hull within a metre of its last row on the authority
rows — the "no reset" contract), the soak's migration table (hints applied / refused per migration).

**13.9.6 Where a 14v14 host's bytes go, and the rate decision.** Attribution on the actor in Node (28 hulls driving and
firing on the soak's scripted controls, dedicated collision, 30 Hz, `$SP/p3b/attribution.mjs`): per viewer ≈ 206 kbit/s
= rows 85 + the own-vehicle viewer section 48 (the 44-float movement checkpoint, 180 B every snapshot) + events 25
(JSON payloads fanned out to every viewer that may observe them) + the sealed migration keyframe 20 + snapshot header
11 + SCTP/DTLS/UDP framing 14 + shells 3. The tiers only reach the rows: in the 14v14 soak the far tier held 47 % of the
entity-viewer pairs (median pairs near / mid / far 53 / 100 / 381) and the rows fell by more than half, yet the median
uplink went from 4,937 to 4,201 kbit/s — the floor under the rows is ≈ 120 kbit/s per viewer. Two cuts beside the tiers:
**20 Hz** for the near tier (§13.3's design; every per-snapshot cost falls by a third) and **the movement checkpoint at
10 Hz** (`VIEWER_CHECKPOINT_HZ`: the viewer section rides every snapshot, the 44 floats every second or third one; the
predictor replays from the row alone between and re-seats the integrator on the next — `snapshotRate.selftest` measures
the own misprediction at 3 cm against 2 mm with a checkpoint every snapshot, inside the 5 cm gate and released by the
110 ms envelope; no wire change, `movementVersion 0` was always a legal section). The 30 Hz / 20 Hz comparison on the same
tree (14v14, P3's arguments, one migration each; the table in 13.9.7) showed 20 Hz costing nothing measurable but the
interpolation delay — two intervals, 107 against 74 ms — with the uplink at 3,114 against 4,201 kbit/s, the desync,
hard snaps, migration and console figures alike; `SNAPSHOT_HZ` is 20 from this lane on, and the WELCOME names it.

**13.9.7 Before / after (the soak: `tools/mp-p2p-soak.mjs` at P3's arguments — 7v7: 5 min, 2 migrations; 14v14: 6 min,
1 migration; the realism run `--host=game --seats=4 --play=2 --migrate-every=1`; every run against `wrangler dev` of the
current Worker, host candidates, verdant, every hull driving and firing on the scripted controls, Chrome at nice 19 under
the probe mutex, one at a time; reports in the lane's scratchpad `p3b/soak-*/`; the "before" rows are P1b's runs of
2026-09-29 on `4902f2394` — the certification's tree with the room-cost pass, 30 Hz to every viewer, no tiers).**

| Run (tree) | Host uplink kbit/s median / p95 / max | Per viewer kbit/s | Refresh Hz per entity, near / mid / far (entity-viewer pairs) | Skips | Migration: first snapshot on every seat, ms (host_changed / new host live) | Desync at the end, worst seat (median; hard snaps) | Own hull at the migration: presented allies / enemies / new host, m — on the authority rows — prediction lead |
|---|---|---|---|---|---|---|---|
| **before** 14v14 (P1b, 30 Hz) | 4,937 / 7,291 / 9,241 | 183 | 29.9 to every entity (–) | – | 11,321 … 11,339 on 27 of 27 (8,020 / 11,288) | 0.095 m (0.001; 34) | 5.75 / 1.75 / 1.25 — rows 1.00 / **3.88** / 0.06 — lead 4.15 |
| **before** 7v7 (P1b, 30 Hz) | 1,596 / 2,073 / 2,567 | 123 | 30.0 (–) | – | 9,634 … 9,648 and 9,532 … 9,546 on 13 of 13 | 0.069 m (0.001; 5) | 3.97 / 5.27 / 4.33 and 4.99 / 2.78 / 0.00 — rows 0.21 / **8.89** / 0.20 and 0.49 / 4.74 / 0.00 — lead 0.99 / 1.09 |
| **before** realism 2v2 (P3, the game page hosting) | 136 at 3 peers | 45 | 30 (–) | – | 9,250 on 3 of 3 (8,040 / 9,250) | 0.001 m | 1.42 / 0.45 / 0.26 — rows 0.08 / – / – |
| after, 14v14 at **30 Hz** with the tiers (`2880b5e25`) | 4,201 / 5,597 / 9,682 | 156 | 29.9 / 14.9 / 9.9 (53 / 100 / 381 of 729) | 0 | 10,513 … 10,527 on 26 seats, **12,074** on one (8,012 / 10,469) | 0.311 m (0.002; 59) | 5.52 / 5.54 / 4.24 — rows 1.00 / **0.49** / 0.39 — lead 3.29; hints 19 applied / 7 refused |
| after, 14v14 at **20 Hz** with the tiers (`2880b5e25 --snapshot-hz=20`) | **3,114 / 4,445 / 5,096** | **115** | 20 / 10 / 6.6 (51 / 111 / 384) | 0 | **10,424 … 10,443 on 27 of 27** (8,009 / 10,369) | 0.150 m (0.001; 60) | 4.20 / 5.41 / 2.62 — rows 1.00 / **0.95** / 2.62 — lead 3.50; hints 18 / 8; interpolation delay 107 ms (74 at 30 Hz) |
| after, 14v14 on the final tree (20 Hz default, the room-socket ceiling; `750a97314`) | 3,178 / 4,438 / 5,303 | 118 | 20 / 9.9 / 6.6 (58 / 97 / 389) | 0 | 10,246 … 10,269 on 26 seats, **12,051** on one (8,010 / 10,214) | 0.957 m on one seat (next 0.155; median 0.001; 59) | 5.98 / 6.59 / 1.47 — rows 1.00 / **0.93** / 0.06 — lead 1.19; hints 19 / 7 |
| after, 7v7 on the final tree | **1,054 / 1,285 / 1,562** | **81** | 20 / 10 / 6.6 (20 / 26 / 76 of 169) | 0 | **9,593 … 9,611 and 9,354 … 9,366 on 13 of 13** (8,006 / 9,537 and 8,006 / 9,312) | 0.771 m on one seat (next 0.073; median 0.000; 36) | 2.20 / 5.31 / 5.16 and 4.54 / 0.21 / 4.22 — rows 0.29 / **0.73** / 0.67 and 0.41 / **0.09** / 0.34 — lead 1.19 / 0.86; hints 9 / 4 |
| after, realism 2v2 on the final tree with the message bucket (`d0f9fba9c`, the game page hosting) | **94** / 107 / 130 at 3 peers | 31 | 20 / – / – | 0 | **9,161 … 9,177 on 3 of 3** (8,117 / 9,121) | 0.001 m (0; 0) | 1.57 / 4.26 / 0.20 — rows 0.21 / **0.60** / 0.13 — lead 3.01; 0 console errors |
| after, 14v14 on the final tree with the message bucket and the signal diagnostics (`d0f9fba9c`) | 3,211 / 4,476 / 6,424 | 119 | 20 / 10 / 6.6 (54 / 92 / 387) | 0 | 10,101 … 10,118 on 25 seats, **12,040 and 12,048** on two (8,010 / 10,069) | 0.095 m (0.001; 69) | 6.01 / 3.87 / 1.92 — rows 1.00 / **0.90** / 0.09 — lead 6.45; hints 18 / 9 |

The deployed site's proof, `tools/mp-p2p-e2e.mjs --site=https://cot.kevinliu.studio --grace=8000` on this lane's tools
(2026-09-29 07:35, the site on deploy 132 — this branch is not deployed): **PASS** in 80 s — A hosting two peers on
`rtc://RUNQA9/1`, C saw B move 35.1 m over 360 snapshots, A closed → B elected after 8,280 ms (generation 2), C live on B,
A back as a peer on the auto path, 0 browser errors. The proof tool runs as before.

**What the table says.** The 14v14 host uplink is 3.1–3.2 Mbit/s median (from 4.9), p95 4.4–4.5 (from 7.3), 115–118
kbit/s per viewer (from 183): under the 4 / 5.5 Mbit/s line, at the ≈ 3 aim; 7v7 1.05 Mbit/s (from 1.6). The per-entity
refresh rates are exactly the tiers' (20 / 10 / 6.6 Hz at 20 Hz; 29.9 / 14.9 / 9.9 at 30) with the far tier holding
about half of the entity-viewer pairs on verdant's scripted drive. Skips for slow peers: 0 on every run (no peer ever
held 16 KB unsent on a LAN; the bound is for a home uplink). The migration seed: the enemies' hulls resume within a
metre on the authority rows (0.49–0.95 m from 3.88 at 14v14, 0.09–0.73 from 8.89 / 4.74 at 7v7) — the own-hull *presented*
jump stays at 4–6 m because it is the prediction lead being reset (§13.8's item (b), untouched here). Every migration
was continuous (tick ≥ the last seen, every seat live, the old host back as a peer in 715–780 ms). Console errors: 0 on
every run of the final tree.

**Two things the table also says, honestly.** (1) At 14v14 one seat of 27 (two in the last run) came in at
12.04–12.07 s in three of the four runs (the other: every seat by 10.44 s); those seats' first offer after the election
got no channel and the 3.5 s offer timer re-offered it — the certification's 17.3 s seat cut to 12.0, and 40–74 ms over
the 12 s gate. What the counters say about that first offer: the new host's acceptor answered every offer it received
(27 / 27 and 28 / 28, 0 answers refused — the room-socket ceiling of 13.9.4 is real but not this), the room relayed every
answer it was given (56 sent, 56 received across the room), the late seats' room clients passed the answer to their
transports (`signalsReceived` 3 against the typical 2) and the transports did not refuse it (`staleSignals` 0) — yet the
peer connection never reported `connecting`, which is what an answer *without ICE candidates* looks like; and the new
host's room client refused exactly one outgoing signal that was not an answer (`refusedAnswers` 0, its `signalsRefused`
1): a trickled candidate. The reading: the host's answer for the slowest of 27 simultaneously gathering peer
connections left at the 2.5 s `ICE_GATHER_CAP_MS` without its candidates, and the candidate that followed was refused on
the way out. Next: count answers sent at the cap and their embedded candidates, count trickle refusals by reason
(`readRoomSignalPayload`, the socket), and — the fix that needs no diagnosis — re-answer a peer whose channel has not
opened within a few seconds of a capped answer. (2) The desync outliers in the table — 0.957 and 0.771 m on one seat
with the next seat at 0.155 / 0.073 and the median at 0.001 — were a bug of this lane's first tree, found by the landing's
core suite (`tools/mp-client-soak.selftest.mjs`: 3.6 m of misprediction against 0.3 on the base tree at the same rate and
seed): the client reconciled its own hull at the row's capture tick, and a hull held still against a hull the client
cannot see has an *unchanged* row — carried through the deltas with its old tick — so every such frame was refused as
"no newer authority" and the prediction drove on through the obstacle until the row changed. The own row is on the near
tier, so a carried row is the authority's exact pose at the frame's tick: the client reconciles there again
(`observeOwnRow`, `snapshotRate.selftest`: a parked hull's carried rows reconcile every snapshot), and the client soak
reads 0.03–0.74 m at 20 Hz on three seeds against 0.03–0.56 at 30. The table's desync column predates the fix; the
tiers, the rate and the migration figures are unaffected by it (the own row was never tiered).

**Open (P3b → the integrator / P4).** The lost first offer at 14v14 (above: the capped answer, diagnostics landed, the
re-answer to build); the hull-jump
presentation gate (the prediction lead, §13.8 (b)); the peer tab RSS on the built site (P4); the next uplink cuts if a
home uplink needs them — events (25 kbit/s per viewer, JSON payloads to every observer) and the sealed keyframe
(20; to host-capable seats only, or a longer cadence now that the hint covers own hulls) — the checkpoint at 10 Hz was
measured and rejected (13.9.6); the actor's message bucket is new behaviour (150/s sustained, 900 burst) and the room's
`ROOM_MATCH_KEYFRAME_INTERVAL_MS` contract is unchanged.

**Receipts.** `server/match/interestTiers.selftest.mjs` (core): the radii, the phased cadences, the fresh-row rules and
engagement on the pure module; then the real actor on the bare height field with hulls placed at 40 / 60 / 200 / 400 /
420 m from the viewer — the own row, the near ally and the near enemy refreshed every snapshot, the middle ally every
second (samples 4 ticks apart), the far ally every third (6 ticks apart) on the viewer's decoded frames; the spotting
invariant on every frame (the entity set equals the authority's visibility set for the viewer, the oracle); a
spectator's moving hulls all fresh and its braking hull's unchanged rows carried forward field for field; a hit from the
near enemy that then leaps 380 m away keeping it on the near tier for 4 s and back on the far cadence after; the
per-viewer and actor counters (`ActorClientStats.interest`, `HostCoreStats.interest`: rows published per tier, rows
held, tier populations). `wire.selftest` (the AGE group, the resume hint), `interpolation.selftest` (mixed cadences),
and every existing multiplayer receipt on the new row tick.

### 13.10 Cutover (2026-09-29, lane `mp/v2-only`)

**The owner's instruction.** After the v1 path failed on production ("Room service unavailable" from the signaling
function behind `wss://cot.kevinliu.studio/api/signal`): "use the new stuff, get rid of all old in codebase. time to
clean up." So the peer-to-peer match over the rooms Worker (§13) is the only multiplayer, with no `?mp=` switch and no
v1 fallback, and the v1 stack leaves the tree. Two landings: this section's (the switch and the v1 entry gone from the
client), then the removal branch `mp/v1-removal` (src/net's browser-host stack, `api/signal.ts`, `cloudflare/signaling`,
the v1 tools and their receipts, the dedicated/container match pieces).

**What changed (stage A).**

- `src/app/multiplayerFlag.ts` is deleted: no `?mp=v2` / `?mp=v1`, no `localStorage["cot.mp.v2"]`. `src/main.ts` no
  longer constructs v1's browser session (`createNetworkBrowserSessionRuntime`), its room-failure runtime or the
  lazy v1 composition (`import('./net/networkBattleComposition.ts')`): the Play menu's `onNetworkStart` always enters
  through `beginMultiplayerV2Battle` and the composition of §13.7, built from `multiplayerAppPorts()` (the loader
  cover, the world, the warm owners, the activation runtime — the ports v2 read from v1's option object, now typed
  by `BrowserCompositionPorts`). `vite build` carries no v1 chunk: `battleModuleAccess` keeps the Play menu's import
  alone; the bridge / network-status / input-runtime / private-handoff / dedicated-client / room-chat dynamic imports are
  gone.
- The Play menu (`src/ui/playMenu.ts`) imports `createRoomConnectionAdapter` and `resolveRoomsUrl` itself. The
  "Connection settings / Signaling server" field, its failure action and the room-level ICE note ("direct-only room",
  `ice_degraded`) are gone; the room host is `VITE_ROOMS_URL`, the official site's Worker or the LAN helper. A
  deployment that names none fails at mode selection as `room_unconfigured`; a room host that does not answer is
  `RoomConnectError` (`room_unreachable`, `src/mp/room/roomClient.ts`) — both classify as the room service being
  unavailable ("Room service unavailable", retryable, no code to edit; the copy no longer mentions a signaling address).
  Invite links always stamp `v=2`; the adapter's contract (`RoomConnectRequest.roomsUrl`, `RoomConnectionOptions`,
  `RoomConnectionRuntime`) is its own, no longer v1's `PrivateRoomConnectionRuntime`.
- The room's Garage presence has its own owner, `src/mp/session/lobbyIntent.ts`, loaded with the menu: the pending
  lobby (menu-owned) and the composition's owned room (`network:roomState`) paint the Garage strip, warm the room's
  battlefield and builders through the lobby preloader, and relay Ready, the vehicle pick and the end screen's Start
  into the menu (`setReady`, `syncGarageSelection`, the new `startRound`). v1's room coordinator did this inside the
  network composition; nothing of it is loaded now.
- i18n: `playMenu.advanced.summary` / `.signal`, `playMenu.failure.settings`, the `playMenu.room.turn*` /
  `.directOnly` / `.action*` and `playMenu.note.relayUnavailable` keys are gone from both catalogs;
  `roomFailure.signalingUnavailable.detail` and `roomFailure.accessDenied.detail` no longer mention a signaling server.
- Receipts: `playMenuAdapter.selftest` (new: create / join / the lobby shape / the start handoff / forget / a
  superseded attempt / validation / an unreachable host over real sockets), `lobbyIntent.selftest` (new),
  `playMenu`, `privateRoomFailurePresentation`, `playSurfaceRuntime`, `battleModuleAccess`, `browserComposition`,
  `loadingIntent`, `fx/lazyRuntime`, `battleAgainAction`, `loadingScreens` and the v1 launch receipt (its main seam
  replaced by the callback it exercised) updated to the v2-only composition; `tools/mp-p2p-e2e.mjs`,
  `mp-browser-e2e.mjs` and `mp-p2p-soak.mjs` boot without `mp=v2`.

**Stage B — the v1 stack leaves the tree (branch `mp/v1-removal`, on stage A's tip).**

- *Moved, not deleted* (the modules the game still needs, at their real homes): the simulation's action bits
  (`src/sim/playerActions.ts`; the wire's `ACTION_BITS` is that table), the aim intent, the prediction authority state
  and the movement checkpoint (`src/sim/aimIntent.ts`, `predictionAuthorityState.ts`, `movementPredictionState.ts`), the
  authority's viewer snapshot capture — the spotting boundary before serialization — as `src/sim/worldSnapshot.ts` with
  its own receipt; the lobby shape the room publishes (`src/mp/room/lobbyShape.ts`, `roomToLobby` returns it); the
  session helpers `src/mp/session/{playMode, playerNames, roomInvite, roomFailure, compositionAccess, roundState,
  intentCover, activationRuntime, lobbyPreloader}.ts` and `src/mp/transport/iceConfig.ts`, the ICE credential endpoint
  beside the room host in `endpoint.ts`; their receipts follow them (`tools/selftest-suites.mjs`). The pacing gate's
  roster — the era-matched seeded bot fill of the first handoff, over which `server/battlePacing.selftest`'s 5–8 minute
  bands were measured — is the gate's own fixture, `server/pacingRoster.test-support.ts` (rooms plan their bots in
  `roomPolicy.ts`).
- *Deleted*: `src/net` (118 files; the browser-host authority, the v1 protocol, lobby, signaling client, WebRTC peer,
  frame pump, bridge, prediction, launch/presentation/room runtimes), `src/ui/networkStatus.ts` and `roomChat.ts` (the
  v1 HUD strip and in-battle chat), `api/signal.ts` (and its `vercel.json` function), `cloudflare/signaling` (the
  `cot-private-rooms` Worker's source — the deployed Worker is not touched by this branch), `server/{signalingServer,
  signalingCutover, signalingMembership, roomStore, distributedRoomStore, roomCode, dedicatedMatchServer,
  dedicatedMatchRegistry, rankedMatchmaker, ratingStore}.ts`, the parked container (`server/match/main.ts`, its
  Dockerfiles, `cloudflare/rooms/src/matchContainer.ts`, the shim/container branches of `matchHost.ts`, the `service`
  vitest project and its stub; `MATCH_SHIM_URL` leaves `wrangler.jsonc` — a var, no migration), the self-host stack
  (`compose.selfhost.yaml`, `compose.multiplayer.yaml`, `deploy/`, `Dockerfile.selfhost`, `Dockerfile.multiplayer`),
  the v1 tools (`multiplayer-browser-soak`, `multiplayer-four-player-soak`, `multiplayer-live-combat`,
  `multiplayer-guest-entry`, `private-room-errors-browser`, `production-private-room-ui`, `production-multiplayer-check`,
  `production-room-webrtc-check`, `production-room-abandonment`, `production-entry-observer`,
  `lobby-prefetch-before-ready`, `multiplayer-loading-build-probe`, `multiplayer-render-perf`, the CDP observers only
  they consumed, the dual-screen marketing capture) and their receipts, the `test:net:*` scripts other than `v2`,
  `server:signal`, `server:match`, `selfhost:config`, `multiplayer:config`, `net:prod:check`, the
  `quality:coverage:prediction` script; the two v1 documents (`MULTIPLAYER-ARCHITECTURE.md`, `MULTIPLAYER-HOSTING.md`)
  became two-line pointers here and were deleted on 2026-10-01.
- *Vocabulary*: the room failure codes are the room's (`src/mp/session/roomFailure.ts`: `expired`, `kicked`,
  `resume_denied`, `room_closed`, `room_full`, `invalid_room_code`, `access_denied`, `room_service_unavailable`,
  `connection_failed`); the i18n keys of the v1-only failures (host left, host runtime failed, the WebRTC timeouts) left
  both catalogs and `signalingUnavailable` became `roomServiceUnavailable`.
- *Kept on purpose*: `tools/multiplayer-frame-trace.mjs` (the Garage battle-actions probe uses it),
  `server/match/service.ts` + `serviceRooms.ts` (the LAN helper's in-process match; `localRoomService.ts` until arch-7), `api/ice.ts` and the TURN variables.
- *Environment names that are now dead for the owner to delete* (never deleted by this lane): `VITE_SIGNAL_URL`,
  `COT_SIGNAL_BACKEND`, `COT_SIGNAL_REDIS_REDIS_URL`, `COT_SIGNAL_REDIS_KV_URL`, `COT_SIGNAL_REDIS_KV_REST_API_URL`,
  `COT_SIGNAL_REDIS_KV_REST_API_TOKEN`, `COT_ALLOWED_ORIGINS` (if only `api/signal` read it — `api/ice.ts` keeps its own
  origin list), `VITE_MATCH_SERVICE`; `VITE_ICE_CONFIG_URL` and every `COT_TURN_*` / `COT_CLOUDFLARE_TURN_*` stay (until §13.14 moved the relay into the room).
- *Worker*: `cloudflare/rooms` needs no migration (the class chain is unchanged: v1 created `Room` and the container
  class, v2 deleted the container class); the `@cloudflare/containers` dependency stays in `package.json` until the
  integrator can run `npm uninstall @cloudflare/containers` in `cloudflare/rooms` (this lane installs nothing).

**Hosting after the cutover (what the v1 hosting runbook said that is still true).**

- Internet rooms: the rooms Worker (`cloudflare/rooms`, Free plan; `cloudflare/rooms/README.md` deploys it), named by
  `VITE_ROOMS_URL` on the site build or, on the official site, by `src/deploymentPolicy.ts`. The room host is resolved by
  `src/roomsAddress.ts`; there is no connection-settings field.
- LAN and offline: `npm run server:mp` (`server/rooms/main.ts`, port 8792: rooms plus the match in-process, or the
  browser-hosted match with `COT_ROOMS_MATCH_TRANSPORT=p2p`); browsers on the network choose LAN in the Play menu.
- ICE (since 2026-10-02, §13.14): the room mints short-lived TURN credentials for its seated players (`room_relay`)
  from the rooms Worker's secrets (`COT_CLOUDFLARE_TURN_*`; the LAN helper reads the same names and `COT_TURN_*`,
  `COT_TURN_ICE_SERVERS_JSON` from its environment); without them a seat gets the Worker's `COT_STUN_URLS` alone. LAN
  rooms use host candidates. A strict NAT relays through TURN; nothing contacts a STUN or TURN server the room did not
  name. `/api/ice` answers the official STUN servers for one release (tabs loaded before the move), then goes.
- Verification: `npm test` (the room actor, the p2p host, the client, the composition, the headless p2p flow),
  `npm run test:net:v2:rooms` (the Worker under the Workers runtime), `npm run test:net:v2:p2p` (three real browsers),
  `npm run test:net:v2:p2p:soak`, and `tools/mp-p2p-e2e.mjs --site=https://cot.kevinliu.studio` against production.

### 13.11 Rooms never hang — the lifecycle proofs (lane `mp/room-lifecycle`, 2026-09-30)

**The owner's request**: "test that rooms dont stay hanging or anything." `tools/mp-room-lifecycle.mjs` drives real room
clients over real WebSockets (`ws`) — and, where a match must run, real sessions hosting on the scripted WebRTC world through
`createHeadlessSession` — through eighteen lifecycle scenarios against any room service (`--local`: the in-process
`server/rooms` with the p2p host, the Durable Object's own state machine; `--rooms=ws://…` wrangler dev with
`--var ALLOWED_ORIGINS:http://127.0.0.1:0` and `--origin=http://127.0.0.1:0`; `--rooms=wss://cot-rooms.kk23907751.workers.dev`
the deployed Worker with the site Origin header, rooms created and left, nothing deployed). Every step has a hard budget
(the contract's constant plus 5 s of slack); a step that never completes is a **HANG** named by what it waited for and every
seat's state at that moment; a wrong outcome is a FAIL; the table prints the time to resolution and the room messages
(client→room / room→client, keepalive frames included) per scenario, and the exit code is non-zero on any hang or failure.
The receipt `tools/mp-room-lifecycle.selftest.mjs` (core group, ≈ 40 s) runs the fast set on the real actor;
`npm run test:net:v2:rooms:lifecycle` adds the slow budgets (b2 the 30 s admin grace, c3 the 90 s report budget, c4 the
60 s link window, d4 the admin lease after every seat dropped).

**The contract, where the brief left a choice.** (a) A room every seat has left keeps its code for the 24 h idle TTL
(README: "rooms never close because a player leaves"; a shared invite link keeps working) with the expiry as its only
deadline, and **the next seat to join owns it** — `joinRoom` makes the first seat of an empty roster the admin. (f) A join
during `starting` / `playing` is refused `room_locked`, spectators included; a seat with a capability resumes and receives
its `match_start` again. (e) An elected last resort that cannot host says so (`unable`) and the match ends `lost` at once
when nobody else can; a preference decline keeps the P1b rule (the host is kept, it may boot afresh).

**Found and fixed** (each receipted in `roomActor` / `roomPolicy` / `roomClient` / `matchSessionP2p` / `playMenuAdapter` /
`playMenu` and, actor-side, in the Workers-runtime suite `cloudflare/rooms/test/p2p.test.ts` — five new tests on the real
Durable Object with its alarms; the proofs' double `tools/mp-p2p-room-double.ts` mirrors every rule):

| # | Where | What hung | Fix |
|---|---|---|---|
| 1 | actor (`roomPolicy.joinRoom`) | an emptied room kept its departed creator as `adminId`; `readRoomSnapshot` requires the admin among the players, so every later joiner's client refused its own `room_joined` snapshot (`invalid_payload: room snapshot identity`) and the code was dead until the 24 h expiry — scenarios a, d1–d3 on the deployed Worker and the base actor | the first seat to join an emptied room is its admin |
| 2 | actor (`leave`) | a non-admin's leave cleared a disconnected admin's lease (`if (room.adminId !== playerId) adminLeaseAt = null` was true for every non-admin leaver): the seats left behind had no admin to start with until the admin returned — b2 hung 35 s on the deployed Worker and the base actor | `settleAdminLease`: cleared only when the admin is connected or gone, armed when the admin seat is disconnected without one |
| 3 | actor (`tick`) | the admin lease re-armed every 30 s while nobody else was connected: an abandoned room (every tab closed, the common exit) fired 2,880 billed alarms a day, each a storage write — 35 such rooms exhaust the Free plan's daily requests | a due lease with no migration target is not an alarm (`nextDeadline` gates it on `adminMigrationTarget`); the next admission's reschedule runs it at once, so a newcomer owns the room without a further wait |
| 4 | actor (`seatLeases`, `reapSeats`) | seats whose sockets closed were never reaped: a 1v1 room whose guest closed the tab refused every newcomer (`room_full`) for 24 h | `ROOM_SEAT_DISCONNECT_TTL_MS` = 5 min while the room waits (housekeeping: the idle clock does not restart); a seat of a running match is kept and its lease restarts at the end; durable, optional on restore (a pre-lane state gives every socketless seat a lease from the restore) |
| 5 | actor (`migrateHost`) + client | the last resort elected after the host's tab died could not host (the mobile tier, a failed boot, a Garage return): the room kept it as a host that never reported and the peers waited out the 30 s report budget — e2 resolved in 38.0 s on the base actor | `host_decline { unable: true }` ends the match `lost` at once when nobody else can (`loseMatch`); the client says `unable` on every cannot-host path; e2 resolves in 8.0 s (the host grace) |
| 6 | client (`RoomClient.transportChanged`) | a resume the room refused (`room_not_found` after the room went away) was swallowed: the client sat in `connecting` while the room retired the silent socket every 15 s and the transport reopened it — without end | the refusal ends the client with the room's code (`onClosed('room_not_found')` → the menu's "room expired") |
| 7 | client (`RoomClient.receive`) | two clients of one seat sharing its capability (two tabs of one browser) flapped the seat between them without end — the room retires the first with `resume_denied`, the first reconnects and resumes, the room retires the second, … every hop a billed message — f3 hung on the local actor with the deployed client's logic | an unsolicited `resume_denied` ends the retired client; it never resumes; f3 resolves in 0.02 s |
| 8 | client (`closeReasonFor`) | the reconnect window running out (`exhausted`) reached the Play menu as a generic connection failure | `room_unreachable` — the code a failed admission carries — so the menu shows "Room service unavailable" with Try again (`playMenuAdapter.selftest` over real sockets: the service closes the socket and stays away → `onClose('room_unreachable')`, `signaling_unavailable`, `canRetry`); Return to Garage stays unconditional (`playMenu.selftest`) |

No wrangler migration tag changes: the `Room` class and its storage shape are unchanged (`RoomActorState` gains an optional
field). This lane deployed nothing; items 1–5 reach production with the next deploy, items 6–8 with the next client build.

**Table 1 — wrangler dev (this branch's Worker code under miniflare, 2026-09-30 17:05, every scenario with `--slow`).**

| Scenario | Outcome | Resolution | Messages →/← | Detail |
|---|---|---|---|---|
| a creator leaves an empty lobby; a new seat joins the same code | PASS | 0.03 s | 6/10 | joined as admin, started |
| b1 creator leaves with seats present | PASS | 0.03 s | 9/23 | admin passed at once; the new admin started |
| b2 creator drops with seats present; a seat leaves during the grace | PASS | 30.03 s | 9/20 | admin passed at the 30 s grace; the dropped seat held for its lease |
| c1 a seat drops at match start (scripted host) | PASS | 0.06 s | 13/37 | `playing` on the host's report; `waiting` with the verdict |
| c2 the host drops at match start | PASS | 8.01 s | 11/39 | `host_changed` (timeout) to the next commander, the secret on its copy alone; playing, then the verdict |
| c3 the host stays connected and never reports | PASS | 30.00 s | 12/30 | replaced at the report budget |
| c4 a peer whose host reports but never accepts its link | PASS | 66.51 s | 47/57 | the session reaches `lost` at the 60 s link window; the room stayed `starting` on the hanging host's reports |
| d1 all seats leave mid-match, host last; a new seat starts a new match | PASS | 0.01 s | 28/56 | lost → waiting; the new seat admin at once, its host live |
| d2 all seats leave mid-match, host first | PASS | 0.17 s | 38/74 | two elections at once (`declined`: the Garage return declines before the leave), then lost; the new seat starts |
| d3 the only seat leaves mid-match | PASS | 0.00 s | 18/30 | lost → waiting; the new seat starts |
| d4 all seats drop mid-match (sockets closed) | PASS | 8.01 s | 26/67 | lost at the host grace; the new seat admin 22.0 s after joining (the 30 s lease from the host's drop), its match live |
| e1 the host's tab dies with a willing successor | PASS | 8.13 s | 29/55 | elected 8,021 ms after the drop; every seat live on the successor, nobody migrating |
| e2 the host's tab dies with no willing successor | PASS | 8.03 s | 16/32 | the last resort elected at the grace, `unable` → lost at once; the peer terminal (`lost`), the room waiting |
| f1 a bogus and a malformed room code | PASS | 0.02 s | 1/1 | `room_not_found`; `invalid_room_code` before any socket |
| f2 a join during playing (commander and spectator) | PASS | 0.04 s | 10/19 | `room_locked` for both; the lobby admits after the verdict |
| f3 a double join of the same seat, and a stranger with its id | PASS | 0.02 s | 4/5 | one seat, one socket; the retired client `resume_denied`, never resuming; the stranger refused |
| g twenty rooms created and left | PASS | 0.61 s | 40/40 | every socket closed |

**Table 2 — the deployed Worker (`wss://cot-rooms.kk23907751.workers.dev`, deploy 155 = the actor before this lane,
this lane's client and tool, the site Origin, read-only rooms; 2026-09-30 17:05).** Scenarios d and e need a match host
and ran against wrangler dev (Table 1) as the brief asked.

| Scenario | Outcome | Resolution | Messages →/← | Detail |
|---|---|---|---|---|
| a | **FAIL** | – | 3/3 | `RoomError: room snapshot identity` — the departed creator is still admin; the joiner's client refuses the snapshot (fix 1, lands with the next deploy) |
| b1 | PASS | 0.08 s | 9/23 | admin passed |
| b2 | **HANG** | – | 6/12 | the admin never passed in 35 s: p3's leave during the grace cleared p1's lease; p2 left with a disconnected admin and no start (fix 2) |
| c1 | PASS | 0.21 s | 13/37 | playing |
| c2 | PASS | 8.04 s | 11/39 | successor elected |
| c3 | PASS | 30.00 s | 12/30 | silent host replaced |
| c4 | PASS | 66.53 s | 47/57 | session lost at the link window |
| f1 | PASS | 0.53 s | 1/1 | clean refusals |
| f2 | PASS | 0.41 s | 10/19 | `room_locked`, spectators too |
| f3 | PASS | 0.50 s | 4/5 | one seat, one socket — with this lane's client; the deployed client flaps (fix 7) |
| g | PASS | 10.37 s | 40/40 | 20 rooms, every socket closed |

**Table 2b — the deployed Worker after this lane's actor (`6635b70d-97fc-4ef5-8690-bf285c7a33ac`, uploaded 2026-09-30 17:50
from `c363e1e67`; the site Origin, read-only rooms, every scenario the tool can run remotely, `--slow` for b2/c3/c4/d4).**
The first full run started within seconds of the upload and failed scenario a (`room snapshot identity`) while the actor
still ran `feec176b`; a alone (0.22 s, 6/10, "joined, admin, started") and a clean full run (13/13 in 59.7 s) passed, so
the row below is that clean run plus the slow set (4/4 in 166 s). Nothing hung.

| Scenario | Outcome | Resolution | Messages →/← | Detail |
|---|---|---|---|---|
| a | PASS | 0.22 s | 6/10 | joined, admin, started — the emptied room belongs to its first new joiner (fix 1) |
| b1 | PASS | 0.08 s | 9/23 | admin passed |
| b2 | PASS | 31.06 s | 9/20 | the admin passed at the disconnect grace; p3's leave no longer clears p1's lease (fix 2) |
| c1 | PASS | 0.16 s | 13/37 | playing |
| c2 | PASS | 8.07 s | 11/38 | successor elected |
| c3 | PASS | 30.88 s | 12/30 | silent host replaced |
| c4 | PASS | 70.57 s | 47/57 | session lost at the link window |
| d1 | PASS | 0.16 s | 29/57 | everyone gone, the new seat admin at once (`adminAfterMs` 0) |
| d2 | PASS | 0.35 s | 38/74 | everyone gone, host first; the new seat admin at once |
| d3 | PASS | 0.05 s | 18/30 | the only seat left; the new seat admin at once |
| d4 | PASS | 33.77 s | 27/68 | sockets closed mid-match; the new seat admin after the grace, match started |
| e1 | PASS | 8.21 s | 29/55 | elected in 8.05 s, every seat live |
| e2 | PASS | 8.14 s | 16/32 | terminal (`lost`) within the grace — the unable last-resort host ends the match at once (fix 5) |
| f1 | PASS | 0.29 s | 1/1 | clean refusals |
| f2 | PASS | 1.53 s | 10/19 | `room_locked`, spectators too |
| f3 | PASS | 0.91 s | 4/5 | one seat, one socket |
| g | PASS | 10.0 s | 40/40 | 20 rooms, every socket closed |

**Table 3 — the base actor (`a80a8b8c3`'s `server/rooms` LAN helper with `COT_ROOMS_MATCH_TRANSPORT=p2p`, this lane's
client and tool, every scenario with `--slow`): what the proofs find before the fixes.** a FAIL (identity), b1 PASS,
b2 HANG (35.0 s), c1 PASS, c2 PASS 8.14 s, c3 PASS 30.07 s, c4 PASS 69.6 s, **d1 / d2 / d3 FAIL** (identity: the new seat
cannot join the emptied room), **d4 HANG** (the new seat never admin in 35 s: the watcher's leave cleared the lease), e1 PASS
9.16 s, **e2 FAIL** (terminal after **38.0 s** — the grace plus the report budget — not within the grace), f1–f3 PASS, g PASS.
The local receipt's fast set on this branch: 14 scenarios PASS in 38.8 s (local run 2; f3 hung 5 s in run 1 before fix 7).

**What the tables say.** On the Worker's own code with this lane every scenario resolves inside the contract's constant:
the admin at once on a leave and at the 30 s grace on a drop, the host at the 8 s grace (c2, d4, e1, e2), a silent host at
the 30 s report budget (c3), a peer whose host never links at the client's 60 s window (c4 — the one bound that is the
client's, surfaced as `lost` → the entry failure / the disconnect overlay), every refusal clean (f), twenty rooms churned
with every socket closed and each actor holding only its idle expiry (g, asserted on the local actor). On production today
(deploy 155) two of the eleven room-only scenarios are stuck states — a (dead code after the creator leaves) and b2 (no admin
after a leave during the grace) — and the client-side hangs 6–7 are in the deployed client; none of them needs a Worker
class change.

**Receipts.** `tools/mp-room-lifecycle.selftest.mjs` (core), `roomActor.selftest` (six new sections: the emptied room,
the un-re-armed lease and the admission that runs it, the lease kept across a leave, the reap with its match exception
and restart, `unable` at once against the P1b keep, the leases' hibernation round trip and the legacy state),
`roomPolicy.selftest`, `roomClient.selftest` (the refused resume, the two-tab flap, `room_unreachable`),
`matchSessionP2p.selftest` (`unable` on the cannot-host and Garage-return declines, the re-entry decline a preference),
`playMenuAdapter.selftest` (the service closing the socket → "Room service unavailable" with Try again), `playMenu.selftest`
(Try again and Return to Garage pinned), `cloudflare/rooms/test/p2p.test.ts` (ROOM19–ROOM23: the emptied room's alarm and
owner, the un-re-armed lease and the admission migration, the lease across a leave, the reap and its match exception,
`unable` at once), `roomWorkerProgram.selftest` (DOM-free). The new receipts fail on the base commit (a scratch worktree at
`a80a8b8c3`: `roomPolicy` "the first seat to join an emptied room owns it", `roomClient` "timeout: the refused resume ends
the client").

**Why the room elected whom (2026-10-13, the MP stream; MP-SINCE-0930 plan step 7b — a rooms Worker change, deployed
only through `node tools/release.mjs workers <sha> --only=rooms` on the coordinator's word).** Production's slow entries
re-elected at match start and, when the creator left, handed the match to C instead of B; the room logged the reason
(left / declined / timeout) only to a 10 %-sampled Worker log, and `timeout` covered two different deadlines. Every
`host_changed` now carries, beside the unchanged `reason`, `detail` on a timeout — `socket_lease` (the host's room socket
stayed away past its grace) or `report_deadline` (a connected host sent no report inside the budget: a host still deep in
its own entry) — and `passedOver`, the commanders the ladder did not choose and why (`declined`: a `host_decline`, sticky
for the match, so a seat that declined while its own entry loaded stays passed over; `stepped_down`; `disconnected`;
`ranked_lower`). The actor's log line carries both; the signaling double mirrors them. Compatibility: `reason` keeps its
four values and both fields are optional, so an older client reads the message unchanged and a newer client of an older
room reads neither. Receipts: `roomActor.selftest` (a guest that declined during its entry is passed over when the host's
socket drops, the third seat hosts — `socket_lease`; the new host's silence is `report_deadline`; the validation of both
fields and an older room's message), `cloudflare/rooms` `test/p2p.test.ts` under the Workers runtime (24/24), the
lifecycle proofs, `mp-p2p-headless`, `mp-world-events-audit`.

### 13.12 UI states and syncing walked (lane `mp/ui-sync-check`, 2026-09-30)

**The owner's request**: "double check UI states and syncing." Three headless Chromes (puppeteer, `nice -n 19`, one probe
at a time) on a vite dev server of this tree against the in-process LAN room helper with the peer-to-peer host
(`createRoomsServer({ matchTransport: 'p2p' })`, the Durable Object's own state machine), plus the shipped proofs. Every
state below was screenshot and read back from the DOM (localized copy, no raw i18n keys, no leftover v1 field: the
dialog carries `name`, `code` and the size select only); every sync figure was sampled from all tabs at one wall time.

**UI states — what the player sees.** Garage → *Multiplayer* opens the play dialog with Private selected and Join
disabled until six characters; LAN selects; Create gives the lobby with the six-character code, the invite URL stamped
`v=2`, START disabled, the HOST badge on the creator, Ready enabled, Rejoin hidden; the Garage behind it shows the room
strip ("LAN lobby CODE · not ready · 0/1 ready") and, with a room held, hides the multiplayer entry (the strip reopens the
lobby). A second seat opening the invite sees "Join Alpha Lead's Game / LAN invitation / You are in room CODE…" with the
HOST badge on the creator and no START; its row reaches the creator's list 1–11 ms after its own (joins and leaves are
never coalesced); the arrangement of three seats across two teams reads identically on all three tabs; a leave drops the
row on the others within 2–11 ms and leaves the leaver in a clean Garage with no room socket. START enables only when
every active seat is READY (a spectator reads WATCHING and does not block it) and disables again when one un-readies; the
Garage strip's Ready relays into the room ("· ready · 3/3 ready"). Start covers every tab with the loader, reveals the
battle on all three (13.9 / 19.4 / 14.0 s), the strip reads "9 MS · HOST · SEAT 0 · 3/28" on the host and "1 MS · SEAT 1 ·
3/28" on a peer, F3 expands the panel (17 rows: Link Live, Round trip, Updates 19.7 of 20 Hz, Role Hosting for 2 / Peer,
Path this browser / direct, Host uplink, Generation 1, Room Joined · In battle, Seat, Seated 3 / 28). Dialogs: a wrong
code → "Room not found or expired" with *Join another room* and *Return to garage*; a full 1v1 room → "This room is full";
a join while the room plays → "Room access unavailable" (`room_locked`); a second tab of one seat → the first tab's
"This connection was replaced" while the second holds the seat; the room service down → every lobby shows "Connection
interrupted. Trying to reconnect for a limited time…", a fresh Create shows "Room service unavailable" with *Try again*
after 10.1 s (65 s before this lane: the first admission waited out the transport's 60 s window — fixed in
`roomClient.ts`), the service back → the lobbies' refused resume reads "Room not found or expired" and *Try again* creates a
room; every dialog's *Return to garage* leaves a clean Garage. Host loss with a successor: the peer's banner "New host:
Commander FJG4 · resuming…", the elected seat's "You are the new host · resuming the match…", elected 8.3 s after the
close, the first snapshot from the new host on the peer 10.7 s after it, the HOST badge moved, generation 2 on both,
scores and hulls continuous (0 m), the banner cleared. Host loss with no successor (two mobile-tier peers): terminal in
8.3 s, "The match connection was interrupted. No result was recorded." on both end screens, *Return to garage* → clean
Garage, the room waiting with no Rejoin. The end screen after a verdict shows the same result by team (victory / defeat /
defeat), the same scores (25 : 100) and clock (70.9 s) on every tab, the rematch panel ("READY FOR NEXT BATTLE", the admin's
"WAITING FOR TEAM" until everyone is ready) and *Return to garage*; after it each tab holds the Garage with one room
socket, no peers, no loader, no banner, no battle strip, the lobby back to waiting. Mobile 390×844: the dialog and the
lobby fit the viewport (panel 370 px wide, no horizontal overflow, no overlapping controls, no clipped labels).

**Syncing — the numbers.** `tools/mp-p2p-headless.mjs`: discontinuity across the migration 0.04 m (gate 1.0 m; raw 0.70 m
over 0.07 s of driving), elected 1.5 s after the grace, the rejoined seat welcomed by the new host. The three-tab battle
(zone control, 150 s, 233 samples at 500 ms, wall skew ≤ 103 ms): hull divergence between tabs 0.26 m median / 1.28 m p95 /
2.59 m max while a hull moves (the ~230–300 ms interpolation delay at up to 10 m/s) and 0 / 0.01 / 0.12 m at rest; both
allies saw each other drive 47–65 m; 116 hits and 4 destructions over the window, every hit on a hull a tab could see
present on that tab (183 of 183), damage values identical where two tabs saw one hit, every destruction on all three
tabs, the kill feed naming the same pairs; scores never differed beyond a tab reading one sample behind a 25-point kill;
the clock within 0.08 s p95 across tabs; 20 Hz snapshots on every peer (soak: 20 Hz median, min 19.9; host uplink 103
kbit/s median at 3 seats; peer desync 0.17 m; tick p95 0.3 ms). Scores and clock agreed at the verdict on every tab. A
seat back in the Garage with the room kept is offered *Rejoin battle*; a fresh join by code while the room plays is
`room_locked` (the contract of §13.11, not a late join). No human was destroyed in the sampled windows, so the respawn
flow was not observed in a browser (the bots' destructions and the mode's respawn table were).

**Found and fixed (receipted).** (1) The room's arrangement never reached the match: the lobby's rule card promised
"respawn in 6 s · First to 100" and every tab played to 750 — `HostBootConfig` carried neither `arrangement` nor
`campaignOperationId`, the host core and the LAN helper's in-process match booted `matchRulesetFor(mode)`;
`src/mp/host/hostRuleset.ts` now derives the ruleset the lobby promises, the session passes the room's settings (and the
sealed configuration's across an election), the WELCOME's `rulesetJson` reaches `game.ruleset` for the HUD; after the fix
the three tabs played to 100 and ended by score (`hostRuleset.selftest`, `battlePresentation.selftest`). (2) A first
admission against a dead room host took 65 s to fail; bounded by the request timeout (`roomClient.selftest`). (3) Host
warn-level logs ("match report refused host_only" after an election, an elected mobile seat declining) were console errors,
which the browser proofs count as failures; they are warnings now (`browserComposition.selftest`). (4) The shipped
`npm run test:net:v2:browser` read the removed connection-settings field and clicked the hidden multiplayer entry; fixed
and green (73 s). (5) Two stale banners on end screens: after a verdict the actor closes its links at the end of the ending
hold and the status banner read "Connection lost · the battle continues without you" (with Leave battle) over VICTORY; on a
lost match the elected-but-unable peer's "New host: … · resuming…" stayed over the after-action report. The status snapshot
now carries the round's verdict (the client's `lastVerdict`) and `roundOver` (a verdict, or the room's match ended / lost):
once the round is over the banner says nothing about the match link (the room link alone may still reconnect), and a
session ends an open migration when its round ends (`networkStatus.selftest`, `matchSessionP2p.selftest`). (6) A
`world_prop_destroyed` for a prop this viewer's world does not have (the mobile tier's lighter world; a world without the
manifest) became a `prop:crushed` bus event with `pos: null`, and the combat feedback listener threw inside the frame pump —
six page errors per lost-host run on the mobile-tier peers; the presentation emits nothing for a prop it cannot place and the
listener never throws (`battlePresentation.selftest`, `combatFeedbackRuntime.selftest`). Open: a malformed invite link (`?room=AB`) is dropped silently by `parseRoomInvite` — the "Check the room
code" dialog exists but no product path reaches it.

### 13.13 World state audited (lane `mp/world-state-audit`, 2026-10-01)

**The owner's report**: "I can randomly see trees falling at the wrong time, randomly, like ghost impacts and stuff" — and
every aspect of game state to be checked. Every channel between the host and its peers was audited with a harness that
measures instead of watching, the fixed-step simulation was checked for determinism, and the defects found were fixed with
receipts.

**The harness** (`tools/mp-world-events-audit.mjs`; its receipt `tools/mp-world-events-audit.selftest.mjs`, core group, ≈ 45 s).
Three headless seats and a bot fill (4v4) on verdant's collision shard (6,977 obstacles, 6,707 crushable), the REAL battle
presentation on every seat with the renderer stubbed (visuals, textures, the FX bus) — the code path a browser peer runs
minus three's draw calls — the room signaling double and the scripted WebRTC world. The host authority's `eventsForViewer`
is hooked, so every reliable event is logged exactly as it was sent to each viewer (tick, kind, key, the authority's
position); every seat's presentation logs every crush it applies (through the per-frame destroyed list or the
`world_prop_destroyed` event; direction, speed, settled or animated) and every FX bus event it emits, with the presented tick.
The diff per seat, view and kind: missing, duplicate, late (presented tick − host tick beyond two snapshot intervals),
early (negative: applied before the presented world reached the event), wrong place (> 0.5 m from the authority's position),
replays on a rejoin, re-destruction on a migration. Scenarios in one run: 30 s of live play; p3 leaves to the Garage and
rejoins (a fresh presentation on the running match); p2's link reconnects (a fresh offer, the actor replaces the seat); p1 —
the host — closes its tab, p2 is elected and resumes from the sealed keyframe; p1 returns as a peer. A send is judged once
the link it went to (one per welcome: the first, a reconnect's, a migration's) presented a frame the event queue's deadline
(4 ticks) past its tick; a view that ended, lost its host or reset its link (a reset clears the queue by design) before
that could not present it, and the matrix counts it unreached. (267: the old rule, a 400 ms wall-clock guard before a view's
end, its host's stop or its link's reset, was stamped when the teardown ran; under machine load the harness was
descheduled between a view's last frame and that stamp and judged sends the view never reached — "2 of 48 never presented",
p3#1 and p1'#0. A planted drop on p2's view rides every run as the judge's negative control.) Limit: one Node process cannot configure the fleet factory
twice (the actor's eager `tankFactory` and the presentation's lazy `fleetFactory`), so the presentations have no actors —
own-shot feedback, wreck poses and ERA are receipted in `battlePresentation.selftest`, not measured here. (2026-10-01: the
actor no longer loads `tankFactory` — it reads the spec-only authority fleet — so the actor no longer stands in the way;
the audit itself still stubs the visuals.)

**The state-channel matrix.** How each thing the peer presents is produced, travels and is applied; the verdict per scenario
after this lane (the audit's rows are in the scratchpad's `world-events-matrix-after.md`).

| Channel | Produced | Travels | Applied | Live | Late join / rejoin | Migration | Reconnect |
|---|---|---|---|---|---|---|---|
| Hull poses, turret, speed | the authority's entities | entity rows, keyframe / delta, interest tiers | `RemoteInterpolator` → `applySamplePose`; own hull: the predictor | PASS (§13.9) | PASS (keyframe) | PASS (§13.8: continuous) | PASS (keyframe) |
| hp / maxHp, reload channels, magazine, ammo, flags (destroyed, burning, firing, airborne, overturned) | the authority's combat state | entity rows | `updateCombat`, `updateDestruction` (wreck from the DESTROYED flag) | PASS | PASS (row state) | PASS (rows + `MigrationEntityExtras`) | PASS |
| Modules, crew, equipment (own) | `capturePredictionAuthorityState` | the viewer section | `updateOwn` | PASS | PASS | PASS (extras) | PASS |
| ERA cassettes | `combat.eraSpent` | row ERA groups | `updateEra` (strip / reset) | PASS | PASS | PASS | PASS |
| Shells in flight | the authority's shells (observable shooter) | shell rows | `applyShells` (hermite between samples; a vanished shell retires, no FX) | PASS | PASS | PASS | PASS |
| Destroyed props — the persistent list | `destroyedObstacleIndices` + `destructibleRevision` in meta | every snapshot (keyframe whole, delta additions) | `applyDestroyed` | **FIXED**: settled state only for props whose event is not owed (0 of 419 live falls through the list, from 115/115) | **FIXED**: 78/78 and 142/142 laid down settled, 0 animated, 0 crunches (from 73/73 and 26/26 animated) | **FIXED**: the keyframe's list restored on the new host, 120/120 at revision 120 (from 0/115 at revision 0) | PASS: lost events settle from the keyframe (1 in the runs) |
| Destroyed props — the fall | `destroyObstacle` → `world_prop_destroyed` | EVENT (never tiered, never skipped) | `applyEvent` → `crushObstacle(dir, speed)` + `prop:crushed` | **FIXED**: 419/419 through the event, Δ p50 2 ticks, max 6, 0 early, the authority's direction (before: 0) | PASS | **FIXED**: 0 re-destroyed, 0 ghost crunches (from 5 and 5) | PASS |
| Shell impacts (terrain, props) | `emitWorldShellImpact` (x, y, z, normal) | EVENT, observable-shooter rule | `shell:expired` with the payload position | PASS: 83/83, pos err 0.000 m; **FIXED** lateness: Δ max 7 ticks (one slow frame) from 11–18 | PASS | PASS | PASS |
| Shell hits | `emitShellHitEvent` (`...hit` with pos / normal) | EVENT, observable pair | `shell:hit` + killcam feed | PASS: 235/235, 0 duplicate; **FIXED** lateness: Δ max 6 from 13–16 | PASS | PASS | PASS |
| Destruction, ram, crash | the authority | EVENT | `tank:destroyed` (pos: the presented actor; the hull's death position since §13.15), `tank:ram`, `tank:impact` (payload pos) | PASS: 71/71, Δ max 6 | PASS (wreck from the row; the explosion is not replayed) | PASS | PASS |
| Module state, fire (events) | `module_state`, `tank_fire` | EVENT | `module:state`, `tank:fire` | PASS | open: an FX column for a tank already burning needs a `lastKnownPos` the joiner lacks | PASS | PASS |
| Spotted / visibility | the spotting system filters the viewer snapshot | presence in the frame | `setVisible` / `networkVisible` | PASS (§13.9 invariant) | PASS | PASS | PASS |
| Clock, phase, countdown, verdict | meta | every snapshot (+ `match_ended`) | `applyFrame`, `applyVerdict` (grace) | PASS (§13.12) | PASS | PASS | PASS |
| Scores, zones, waves | the mode controller | `modeStateJson` | `game.matchModeState` | PASS (§13.12) | PASS | PASS | PASS |
| Smoke screens | `auxiliarySmokeScreens` | meta `smokeJson` | `auxiliary:smokeScreens` | PASS | PASS | PASS | PASS |
| Own-shot feedback | `OwnShotPredictor` (fresh authority says ready) + `shell_fired` carrying `fireIntentSeq` | own shots bypass the budget | `weapon:predicted`, then `shell:fired` with `feedbackPredicted` (no second flash) | PASS (receipt) | – | – | – |

**Found and fixed** (each receipted; the audit's numbers before → after, verdant 4v4, 30 s live, 12 s per scenario):

| # | Where | What the audit measured | Fix |
|---|---|---|---|
| 1 | `battlePresentation.applyDestroyed` | the persistent destroyed list reaches the presentation with the NEWEST snapshot — one interpolation delay ahead of the presented world — and felled every listed prop on arrival with the canned call `crushObstacle(ob, 0, 1, 0)`: toward +Z, at speed 0, 3–8 ticks before the presented tick (p50 −4 on the peers, −1 on the host's own seat); the `world_prop_destroyed` released at the right tick found the prop already down and only played the crunch. 115 of 115 live falls on p1, 72/72 on p3 went this way; 0 through their events | the list is settled state: a listed prop this seat has not seen fall is laid at its final pose (`{ settled: true }`), no fall, no sound; a prop whose event the client still owes the presentation — `MatchFrame.destroyedPending(index)` over `ReliableEventQueue.isObstaclePending` (queued, staged, or in the frame's events until `release`) — is left to that event, which fells it live with the authority's direction and speed. After: 419/419 live falls through their events, Δ p50 2 ticks, max 6, 0 early, 0 via the list |
| 2 | the same, on a fresh presentation | a seat whose view begins on a running match (Rejoin battle; the old host back as a peer) animated every earlier fall at once — 73/73 and 26/26 trees falling toward +Z in the first frame | settled application (above) through the world's seam: `map.ts crushObstacle(…, options.settled)` → `vegetation.crushTree(…, settled)` (the animation starts at its end: one final pose on the next update) and `props.crushDestructible(…, settled)` → `breakRecord` (topple and toss at their final pose, no debris burst, no explosive chain, no audio report). After: 78/78 and 142/142 settled, 0 animated, 0 crunches at join |
| 3 | `migrationState.applyResumeState` | the keyframe carried the old host's destroyed list and revision, and the elected host applied neither: it booted with 0 of 115 destroyed props and revision 0 — every felled trunk stood again in its collision world (hulls pushed by trees every seat saw lying), the next drive through one re-destroyed it (5 in 12 s, a second crunch on every peer: the "ghost impacts"), and the peers' persistent-state check (`revision <= applied`) stalled until the new revision climbed past the old | `AuthoritativeMatch.restoreDestroyedObstacles(indices, revision)`: crushed through the world's seam without an event, the revision continued (`max(keyframe revision, count)`); `applyResumeState` applies the frame's list; the presentation compares the list by content (revision and length), not by a monotonic revision alone. After: 120/120 restored at revision 120, 0 re-destroyed, 0 ghost crunches |
| 4 | `battlePresentation.applyEvent('world_prop_destroyed')` | a prop already down on this seat still played the crunch on a second send | a prop falls once: no crush, no FX when `obstacle.crushed` |
| 5 | `ReliableEventQueue.flush` | the presentation budget (≤ 3 per frame, a heavy beat ends the flush) serialized a volley or a tree line one heavy beat per display frame: hits and impacts presented 13–20 ticks (220–330 ms) behind their tick in bursts on the 30 Hz presenter (9–10 late hits per view) | a deadline: a beat held 4 ticks past its tick (one snapshot interval) is released with everything else due. After: 0 late hits, ≤ 1 impact at 7 ticks per view (a slow frame of the single-process harness) |

**Measured, no defect**: every shell impact, hit, destruction, ram and crash a seat received was presented once, at the
authority's position (0 missing, 0 duplicate, 0 wrong place over 981 judged deliveries in the final run); the own hull and
the allies' hulls continuous across the migration (§13.8's gates in `tools/mp-p2p-headless.mjs`: discontinuity 0.01 m);
the interest tiers never touch events; the migration keyframe's entities, extras and now its destroyed list restore within
1 mm (`migrationState.selftest`).

**Solo and shared simulation determinism** (`tools/sim-determinism-audit.mjs`, its receipt in the core group): the shared
authority (`src/sim/authoritativeMatch.ts`, the step the solo integration and the host both run at `SIM_DT`) run twice from
one seed with the same scripted inputs on the collision shard — two humans, four bots, driving, firing, crushing trees —
hashes identically every 60 ticks: verdant 3,600 ticks (96 crushes, 165 hits, 354 events) and alpine 1,800 ticks. Every RNG
in the authoritative step is seeded (`mulberry32(seed + …)` for combat, spotting, each bot and its route search); the only
`Math.random` defaults in `src/sim` (`spotting.ts`, `botRoutePlanner.ts`) are fallbacks the authority never takes, and no
`Date.now` / `performance.now` is read in `src/sim` or `src/game/state.ts`.

**Open.** (1) The own hull's prediction passes through crushable cover at speed (by design, so the local hull never stops at
a fence the next snapshot destroys); the fall arrives with the authority's event, RTT + lead after the predicted hull met
the trunk — authority-driven, bounded, not random. (2) FX state that lives outside the snapshot (a burning tank's smoke
column, impact decals on a vehicle) is not reconstructed for a late joiner. (3) Effects whose events were in flight during
a link reset (the last ~150 ms before a reconnect or a migration) are not replayed — the persistent state converges, the
one-shot effect is gone (1 impact and 1 hit in the final run's reconnect and host-close windows). (4) The harness's
presentations carry no actors (the fleet factory configures once per process), so own-shot feedback is receipted, not
measured, here.

**Hidden enemies and world events (2026-10-13, MP stream; MP-SINCE-0930 §5b C).** `world_prop_destroyed`,
`structure_stage`, `structure_breach` and `terrain_crater` went to every viewer with the cause, the heading and speed of
the hull that rammed (a prop's `directionX/Z`, `speedMps`; a stage's `dirX/Z` and its blow point, the hull's contact),
the shot's bearing and the munition: a hidden tank crushing a tree or ramming a wall told every seat where it was and
which way it went, against the rule that a hidden enemy's coordinates are never sent. The authority now keeps each world
event's source (the rammer, the shooter, the dead hull; threaded through `destructionMatch` / `structureDamage` as
`StructureBlow.sourceId`, never in the log or on the wire) and `eventsForViewer` hands a viewer whose team does not see
that source one shared copy without those fields (docs/DESTRUCTION.md §8.1 lists them). The fall, the stage, the hole
and the crater still reach every seat when they happen, and the persistent state (the destroyed list, the destruction
log) is one for every viewer, so rejoins and migrations are unchanged; the presentation lays a withheld event with
neutral values. Delaying the events until observable was not done: the list and the log name the same state at the next
snapshot anyway, so a delay would hide nothing and only make the fall arrive late. Receipts:
`hiddenWorldEvents.selftest` (structures, a rammed fence, a shot tree: hidden, spotted, teammate, spectator; one log;
fails on main), `mp-world-events-audit` (36 of 155 world-event deliveries withheld in its 4v4 run, all presented, no
missing or late), `sim-determinism-audit`, the destruction receipts (`destructionShard` and `destructionCraters` now
read the hidden viewer's events as withheld).

**Wire 6: the destroyed set never caps a match (2026-10-13, the MP stream; MP-SINCE-0930 §5b D).** Every keyframe — the
interval keyframe, a late joiner's, a rejoin's, a reconnect's and the sealed migration keyframe — carries the whole
destroyed-prop list, and wire 5 capped it at 4,096 indices with an encoder that threw past it: the actor's loop logged
`tick failed`, the viewers behind the throwing one got nothing that tick, and every keyframe failed from then on. The
densest battlefields hold more crushable props than that (Monsoon 9,119, Verdant 6,645; `tools/mp-wire-capacity.mjs`
bounds every battlefield; a 28-bot Monsoon match with its score target lifted felled 1,260 by minute 5). The set now
travels as the smaller of a gap list and a bitset over the obstacle index (`src/mp/wire/destroyedSet.ts`; README
"destroyed set"): Monsoon with every crushable prop down is a 2.6 KB keyframe with 28 hulls. A layout change, so
`WIRE_VERSION` 6 (the build gate names an other-wire host with "refresh"). Receipt: `destroyedSet.selftest` (round
trips and form choice, every legal set up to 65,536 indices in 8,195 B, typed refusals of malformed frames, the worst
battlefield's every crushable prop through a real 14v14 keyframe and the migration keyframe; fails on wire 5).

### 13.14 Relay credentials from the room (lane `mp/room-relay-credentials`, 2026-10-02)

**Why.** `/api/ice` (a Vercel function) minted one-hour Cloudflare TURN credentials for any request that passed its origin
check (INFRA-P7: a same-origin page or an allow-listed `Origin`) — a header any script can send, so anyone could mint relay
time billed to the account. Since this lane the room mints them, for its own seated players only.

**The contract** (`src/mp/room/protocol.ts`, the block `// ---- Relay credentials from the room`):

- `room_relay` (client → room, with a requestId, no payload) asks for the ICE servers of ONE peer connection — a peer's
  connect attempt (each reconnect and migration) or an offer its host accepts. The room answers `room_relay
  { iceServers, relay, expiresInSeconds? }` to the requesting socket alone (`readRoomRelayPayload` validates it; `relay`
  is recomputed from the servers).
- Admission, each refusal with its code: a requestId (`invalid_payload`); a seated socket (`not_in_room`); a seat token of
  the running peer-to-peer match (`relay_phase`, a new code — a waiting room, a match that ended, a service-hosted match,
  a seat without a token); the windows (`rate_limit`): `ROOM_RELAY_SEAT_LIMIT` = 6 grants per seat and
  `ROOM_RELAY_ROOM_LIMIT` = 96 per room in each `ROOM_RELAY_WINDOW_MS` (60 s), fixed windows counted at admission and
  kept in memory (a room object that hibernated starts fresh ones: no storage write per request).
- Minting: once per admitted request through the host's `relayCredentials` port (`RoomActorPorts`), never cached across
  seats or requests, never persisted, never logged; a seat that leaves or is kicked while its grant is minted receives
  nothing. A room without the port, an unset secret or a failed provider answers the STUN servers alone (`relay: false`,
  possibly no server) — never an error: a joiner's link degrades to direct paths and joining never depends on a relay.

**The issuer** (`server/relayCredentials.ts`, runtime-neutral: fetch, `AbortSignal.timeout`, WebCrypto HMAC-SHA1) keeps the
retired function's three sources under its names — `COT_TURN_ICE_SERVERS_JSON` (fixed servers), `COT_TURN_URLS` +
`COT_TURN_SHARED_SECRET` (+ `COT_TURN_USERNAME`; self-hosted coturn, credentials made locally) and
`COT_CLOUDFLARE_TURN_KEY_ID` + `COT_CLOUDFLARE_TURN_API_TOKEN` (production: the same `generate-ice-servers` call, one per
grant) — and its lease: one hour, `COT_TURN_TTL_SECONDS` may shorten it to twenty minutes and never lengthen it. The
provider call is bounded at 4 s (inside the client's 6 s `ROOM_RELAY_REQUEST_TIMEOUT_MS`); each failure leaves one
`cot-relay` line (status, cause, latency), never a token, key id or credential. `COT_STUN_URLS` names the STUN fallback:
`OFFICIAL_STUN_URLS` of `src/deploymentPolicy.ts` in `cloudflare/rooms/wrangler.jsonc` (pinned by
`tools/deployment-policy.selftest.mjs`), unset on the LAN helper (a LAN needs host candidates only).

**Where it runs.** The rooms Worker (`cloudflare/rooms/src/room.ts`: the issuer from the object's secrets on the first
admitted request) and the LAN helper (`server/rooms/main.ts`, the same names from its environment, all unset by default).

**The client.** `RoomClient.requestRelay()` is one request; `createRoomIceResolver({ mode, room })`
(`src/mp/transport/iceConfig.ts`) is one per room session (`BrowserP2pPorts.createIceResolver(mode, room)`, built over the
room client the seat holds; `src/main.ts` wires it). A LAN room asks nothing; a private room's resolutions in flight share
one request and a grant younger than `RELAY_GRANT_REUSE_MS` (30 s) is reused — a host answering a 14v14 election's 27
offers asks once, which is what the seat window assumes; a refusal, a timeout or a room that predates the request falls
back to the newest grant with at least a minute left, else (since 2026-10-13) to the official STUN servers; it never rejects. The transports still
resolve per connection (`WebRtcTransport.connect`, `createRtcHostAcceptor`), from the room now. `resolveIceConfigUrl` and
`VITE_ICE_CONFIG_URL` are gone.

**A timed-out first request is asked again (2026-10-11).** Under load the first `room_relay` of a seat could run out its
6 s budget (`internal`: the seat's own thread starved inside its battle entry, or a busy room) with no grant held yet, and
the first connection was built on host candidates alone — no STUN, no TURN — which links on a LAN but cannot cross a
NAT, so the attempt died and the seat re-offered seconds later (mp-p2p-headless: the first attempts linked with no
servers, reason `internal`). Such a request is now asked once more (`RELAY_REQUEST_RETRIES` = 1) before the host
candidates; the transport's next attempt shares the retry while it is in flight. A refusal (`rate_limit`, `relay_phase`,
…) is not retried, and a held grant still answers a timeout at once. What this does not change: until the owner sets
the TURN secrets on cot-rooms (`COT_CLOUDFLARE_TURN_KEY_ID`, `COT_CLOUDFLARE_TURN_API_TOKEN`), every grant is the
Worker's `COT_STUN_URLS` alone, so a symmetric NAT still cannot connect. Receipt: `iceConfig.selftest` (a timed-out
first request asked again and its grant used; a silent room costs one retry, then host candidates; a refusal answered
once; a held grant answers a timeout; on main the timed-out first request goes straight to host candidates).

**No grant falls back to STUN, and every degradation is counted (2026-10-13, MP stream step 6).** A seat with no grant
to use (a refusal, a timeout after its retry, a room that predates the request) used to link on host candidates alone,
which never crosses a NAT; it now links with `OFFICIAL_STUN_URLS` (`source: 'stun-fallback'`), the servers every room
grant names anyway, so a strict-NAT seat keeps its server-reflexive paths. TURN still comes only from the room. The
resolver reports each degradation once per reason through `onDegraded` (`src/main.ts` sends it as the `ice_degraded`
telemetry note, folded into the session record): the fallback's reason, or `no_relay` when the room's grant carries no
TURN server — every private-room seat while the rooms Worker's TURN secrets are unset — so real-world relay loss is
countable in cot-telemetry. Receipts: `iceConfig.selftest` (the STUN fallback, never an empty list; once per reason;
LAN and relayed grants silent; a throwing reporter never breaks a connection), `telemetry.selftest` (the note).

**`/api/ice`: retired, kept one release as a credential-free STUN answer.** Deleting it outright would leave every tab
loaded before the site deploy with host candidates only — its `loadIceConfiguration` falls back to an empty server list
on any error, a 404 included — so old tabs would lose STUN, not just TURN. For one release the route answers
`OFFICIAL_STUN_URLS` with no TURN server, no credential, no environment read and no provider call; the new client never
calls it. Delete `api/ice.ts` and `server/ice.selftest.mjs` with the next release; the Vercel TURN variables
(`COT_CLOUDFLARE_TURN_KEY_ID`, `COT_CLOUDFLARE_TURN_API_TOKEN`, `COT_TURN_*`) are read by nothing on Vercel once the site
of this lane is live, and the owner deletes them then.

**Rollout** (the Worker before the site: an old room answers `room_relay` with `unknown_message`, which a new client turns
into host candidates): `wrangler secret put COT_CLOUDFLARE_TURN_KEY_ID` and `wrangler secret put
COT_CLOUDFLARE_TURN_API_TOKEN` in `cloudflare/rooms` (the values the Vercel project holds today), then the Worker
(`node tools/release.mjs workers <sha> --only=rooms`), then a seated probe (a grant with TURN URLs), then the site
deploy, then the Vercel TURN variables removed. Old tabs never send `room_relay`, so the Worker deploy changes nothing
for them; a Worker without the secrets answers STUN alone.

**Receipts.** `server/relayCredentials.selftest.mjs` (the sources, the lease table, one call per grant, the failures and
their lines), `src/mp/room/roomActor.selftest.mjs` (admission, both windows — the room's needs a room of 17 seats — a
seat kicked or leaving mid-mint, a failing port), `src/mp/room/roomClientSignals.selftest.mjs` (the request, the
validation, the codes, the budget), `src/mp/transport/iceConfig.selftest.mjs` (the resolver), `browserComposition`
(one resolver per room session over its client), `tools/mp-rooms-p2p-e2e.mjs` (the LAN helper's coturn grants over real
sockets), `tools/mp-p2p-headless.mjs` (every peer connection of the run built with the room's grant: 10 of 10 from 4
requests), `server/ice.selftest.mjs` (the deprecated answer), and the Workers-runtime suites: `cloudflare/rooms`
`test/relay.test.ts` (a fake TURN key under `wrangler.relay.test.jsonc`: seated grants per request, the refusals with no
provider call, the seat window, the eight-hour ask clamped to the hour, a failing provider) and `test/p2p.test.ts` (no
secret: STUN alone, no provider call, no error).

**Cost.** One `room_relay` is one handled room message (billed at the conservative one-request rule) and one provider
subrequest: about one per seat at a start and one per migration window, ≈ 30–40 per 14v14 match.

### 13.15 Ghost crunches traced (lane `fix/mp-ghost-crunch`, 2026-10-02)

**The finding.** A world-events audit run on the PR branch (d0a4d470f, machine load ≈ 49) failed with a `prop:crushed`
"for a prop the host never sent" on three views at once (p1 back as a peer, p2, p3's rejoin) and a fall death presented
0.806 m from the authority's hull. The hypothesis to prove or disprove: a client-side crush beside a dying tank.

**Traced on the real harness** (bots driven into verdant's hedgehogs and dropped beside trees at the start of live play,
stacks on every presentation crush and effect, the host world's crushed flags and list read at the end):

1. **Not a ghost — an attribution artifact.** Each "ghost" was the authority's own `world_prop_destroyed`, presented once,
   at the right tick, through `battlePresentation.applyEvent` on the event's record. A hedgehog is three beam records;
   two share one box centre (all 8 verdant hedgehogs: 808/809 … 829/830). One crush fells the whole prop — the collision
   world (`headlessCollisionWorld.crushObstacle`, the browser's `CrushableClutter.setCrushed`) crushes the siblings, so
   the authority sends exactly one event and lists one index — but the effect carried only a position, and the audit
   read it back as the sibling (the last record with that centre): an effect for a record "never sent", and the sent
   record "crushed without an effect" (the run's one `crush w/o FX` per view). No presentation path crushes on a death
   (the prediction world never crushes; the wreck presentation never touches the world); the deaths were not near a
   hedgehog. **Fix:** `prop:crushed` names its obstacle (`obstacleIndex`, and the prop's height `h` as the solo crush
   does); the audit attributes an effect by that index, a centre two records share attributes nothing.
2. **A real misplacement.** The death was presented at the pose the frame showed. A fall death lands between two
   snapshots; the event released at the landing tick read the interpolated (or predicted) pose one step earlier —
   mid-air, 0.3–0.8 m above and beside the hull — and the explosion, the wreck smoke column (`effects.ts lastKnownPos`)
   and the killcam sat there. **Fix:** `tank_destroyed` carries the hull's position at its death (`authoritativeMatch`
   `emit`, as `tank_ram` and `tank_impact` carry theirs), and the presentation places the death there (an older host's
   event falls back to the presented pose).
3. **The real ghost falls the trace turned up: worlds laid out otherwise.** The host plays on the map's collision
   manifest, captured from the desktop tier's build of the base map; the authority's obstacle index is that list's.
   A peer's presentation crushed `getObstacles()[index]` of its own rendered world — but the mobile tier counts fewer
   props and trees (`environmentRichness`, `treeRichness`: verdant 6,641 records against 6,977, 57 at the same index,
   2,838 of the desktop trees elsewhere or absent) and Frontline Assault's trench works add 144 records ahead of the
   trees (every tree shifted). Measured with the real Node-built worlds against 274 authority falls (four hull trios
   ploughing four stands): an index-only presentation felled **237 other props** on the mobile tier and **215** on the
   trench build — a tree nobody touched, with its crunch, while the one the hull crossed stood on. **Fix:** the event
   carries its record's identity (box centre `x, y, z`; `kind` was there); the presentation
   (`src/mp/presentation/authorityObstacles.ts`) fells the record at the index when it is that prop, else its own record
   of that prop found by identity (`queryObstacles` around the centre, 1 cm, same kind), else nothing — never another prop (identity: 212 felled, 0 wrong on the mobile tier; 270, 0 wrong
   on the trench build). A world announces its layout (`map.ts layoutTier`, `terrainVariant`); one laid out otherwise
   does not read the persistent destroyed list by index (it would lay random props down settled) — the round loads the
   manifest's obstacle identities beside the roster (`worldCollision.ts loadObstacleIdentities`, the same verified
   content-addressed file the host fetches; `browserComposition` → `setAuthorityObstacles`) and the list is read through
   them. An event whose record at its index is another prop also proves a layout the world did not announce.

**Receipts.** `tools/mp-world-events-scenarios.selftest.mjs` (new, core, ≈ 4 s, deterministic; fails on d0a4d470f at
all three): the real authority on verdant's shard into the real presentation — every hedgehog driven through, each felled
by one event and crunched once under its own index (4 through a record whose centre another shares), a re-send crunching
nothing; a fall death beside a tree presented at the hull's death position though the frame shows it 0.40 m away
mid-air, nothing crushed or crunched but announced falls; three hulls ploughing verdant's densest stand into a lighter
(mobile-shaped), a variant (trench-shaped), an unannounced and the base world — every fall fells the authority's prop or
nothing, every fall whose prop the world has fells it, the list lays nothing down by index on a world laid out otherwise
and exactly the destroyed props through the identities. `tools/mp-world-events-audit.selftest.mjs` scripts both cases
into every run (a bot into the hedgehog whose first-met beam shares its centre; a bot dropped 40 m on one hit point
beside a tree, presented within 1 cm on every view), labels the returning p1 `p1'` (it overwrote `p1#0` in the per-view
table) and judges deaths against the hull, not against their own payload. `src/mp/host/worldCollision.selftest.mjs` (the
identities), `browserComposition.selftest` (loaded for a mobile-tier world only; an unreachable manifest is a warning).

**Solo.** The solo step crushes on its own authority (`state.ts resolveCrushContacts`): a hedgehog's siblings are
crushed by the clutter before the loop reaches them (`if (obstacle.crushed) continue`), so it plays one crunch per prop,
as the authority sends one event; solo's `tank:destroyed` already carries the death-tick position. The cosmetic
crushables loop (`battlePresentationRuntime.crushNearbyProps`: telegraph poles and the 'loop' clutter — barrels, cones,
pallets — that have no obstacle record) runs on each presented hull in both modes; the authority does not model those
props, so in a network match each peer topples them from the hulls it sees, unsynchronized and not persistent (a rejoin
sees them standing). Open, with the rest of the mobile-tier divergence: a mobile or Frontline Assault peer still predicts
against its own layout (props the authority lacks, props it cannot see) and sees cover the authority does not have; the
assault host plays the base terrain under the clients' carved trenches. The fix there is one layout for every peer of a
match (or a manifest per layout), not a translation.

### 13.16 A migration keeps every fall the seat knew (lane `fix/mp-migration-props`, 2026-10-02)

**The finding.** On the PR head with main's six modes (47ff227c2) the world-events audit failed 3 runs in 10 (4 of 4
passed before the merge; nothing in main touches destroyed-prop migration — the merge only made a race visible): the old
host had 55 destroyed props, the elected seat's newest frame 54, the new host booted with 54; that prop stood again, a bot
crushed it a second time and p2 and p3 both crunched it. A second failure was the audit's own: it compared the boot with
the seat's newest frame alone while the boot had rightly used a newer sealed keyframe.

**Traced** (the audit with the old host's tab closed the moment a scripted fall's event went out): tree 1307 fell at host
tick 1150; its `world_prop_destroyed` reached p2 and p3 — still queued, the presented tick never reached it — while the
frame listing it (the next snapshot, up to two ticks later) was never published; both seats' newest frame was tick 1149
(41 props, without 1307), the keyframe tick 1131. The elected p2 booted from that frame (41: lost 1), and the migration's
link reset cleared both queues: nobody presented the fall, the new host stood the tree, and the next hull through it
felled it again with a crunch on every seat.

**Fix.** The match client retains the obstacle index of every `world_prop_destroyed` it receives in the round, presented or
queued (`RetainedMigrationState.fallen`; a link reset clears the queue, never this). The elected seat's boot state
(`migrationState.resumeStateFromRetained`, called by `MatchSession.becomeHost`) is the newer of the sealed keyframe and its
newest frame, plus those falls, at the base's revision plus one per fall it adds (the old host counted each when it
destroyed it), never below the list's length. The peers' queued fall events are still cleared at the reset; the new host's
first frame lists the prop and their presentations lay it down settled — no fall replayed, no crunch.

**What the revision means to the clients' reading.** It counts falls (one per destroyed record; a restore continues it).
The host actor republishes its sorted list only when the revision moves (`destroyedList`), so a restored list must come
with a revision at least its length — a resumed actor starts at −1 and lists everything in its first frame. The wire
carries the list whole in a keyframe and as additions in a delta, by content; a client's assembled list is their union,
replaced by a new socket's keyframe. The presentation re-reads the list whenever the pair (revision, length) changes and
judges each listed prop by itself (`authorityObstacles`), so nothing reads the revision as monotonic: a booted host whose
revision and list match what the seat knew converges every peer, and a peer that saw the fall already keeps it down.

**Receipts.** `tools/mp-world-events-scenarios.selftest.mjs` part D (fails on 47ff227c2: the seat kept no record of the
fall; its boot logic listed `[0]` of the two fences): the real host core and a peer client on virtual time, the peer's
snapshots cut from a fence's fall while its event still arrives, the host closed — once with the peer's newest frame newer
than the keyframe, once with the keyframe newer (cut since before an earlier fence the keyframe lists) — the seat retains the
fall, the boot names both fences at the old host's revision, the second host stands neither again, and the seat's first
frame from it lists the fall. `migrationState.selftest` (the base choice, the overlay, the merge, the revision; an actor
booted from it), `matchClient.selftest` (retained across a reset). The audit judges what the seat knew independently of
the boot — the newer of the keyframe (opened with the room's host secret) and the newest frame, plus every fall the old
host sent it — everything known is restored, nothing beyond the old host's list is invented, and the revision counts the
restored falls within the old host's.

### 13.17 A loading host keeps the match (MP stream, plan step 8, 2026-10-13)

**Why.** The room replaces a p2p host whose reports stop for `ROOM_MATCH_REPORT_STALE_AFTER_MS` (30 s then, 90 s since §13.29), counted from its
election, and an elected host's actor boots only after its presentation has built the world (`MatchSession.enterMatch`:
`createPresentation`, then `openPeerToPeer`). A slow entry (a cold program compile, a busy machine) cost the match its
host before it began, and the peers a migration onto a seat that was loading too (MP-SINCE-0930 MP-S03; the rooms Worker
now says why: `host_changed.detail` `report_deadline`).

**What.** From the match_start until its actor's first report, the elected host's tab reports `loading` (tick 0) every
`ROOM_MATCH_REPORT_INTERVAL_MS`, for at most `ENTRY_REPORT_CEILING_MS` (150 s: the slowest measured entries fit). A tab
whose main thread is wedged sends nothing and is replaced as before; the reports stop at the actor's own report, on
`host_only`, and when the room elects another seat. Only a fresh match's host: a running match's re-entry still declines
so a peer with the keyframe resumes, and that seat withdraws the decline (`host_decline { declined: false }`) once it is
welcomed, so a later election may name it again. Client-only: the room already accepts `loading` reports.

**Also.** `matchHostCore.boot` honours a stop that arrived during the world load (the same branch carries
`fix/mp-host-stop-race`): a seat leaving mid-load no longer leaves a running actor in a Node host.

Receipts: `matchSessionEntryReports.selftest` (the real session against a scripted room socket: reports through a slow
entry and their stop at the actor's report; the ceiling, `host_only` and a new election; none from a peer or a running
match; the re-entry decline withdrawn at the welcome; no actor after a mid-load leave; bounded memory),
`matchSessionP2p.selftest` (accepts the loading reports ahead of the actor's phase).

### 13.18 Host choice by headroom (MP stream, plan step 10, 2026-10-13)

**Why.** Every packet of a p2p match crosses the host tab's main thread, and every seat skips control ticks below
15 fps; the room elects the admin (else the senior willing commander) without knowing how each tab runs.

**What.** While it waits in the room, a tab reads its own foreground display frames (`browserComposition`'s pump →
`MatchSession.observeFrame` → `hostHeadroom.ts`): p50 frame time over about four seconds past 33 ms (under 30 fps) makes
it decline to host as a preference (`host_decline { declined: true }`, not `unable`: the room names a willing seat and
keeps this one as the last resort); under 25 ms (over 40 fps) it offers again (`declined: false`). Never during a match
(a hosting seat's decline hands the match on mid-battle), never from a seat that cannot host, and off with
`p2p.hostHeadroom: false`. Client-only: the room's ladder already honours a preference decline. Not done: capping the
host tab's render quality while it hosts (perf's quality tiers).

Receipt: `hostHeadroom.selftest` (the monitor's verdicts, window and hysteresis; the real session against a scripted room
socket: the decline and its withdrawal, none in a match, none from the mobile tier, none with the option off).

### 13.19 A host that goes hands its match on at once (MP stream, plan step 11, 2026-10-13)

**Why.** A hosting tab that closed, reloaded or navigated away left its peers to the room's socket lease: on the e2e of
2026-10-13 the room heard `host_absent` 10 s after the close and the new host reported 13.75 s after it (MU.07, MP-S08).

**What.** `main.ts` listens for `pagehide`; the composition's `handOffHosting` asks the session. A seat hosting a running
match, with another commander connected (any seat the room's ladder can elect), sends `host_decline { declined: true }`
on the room socket inside the event (synchronous, nothing awaited), once, and steps down at once: its actor stops and the
seat is a peer. The room elects the next seat at once (its declined path: willing first, a declined commander as the last
resort); a preference decline that finds no candidate after all leaves this seat hosting, and its lease runs as before
(roomActor.selftest: "every commander has stepped down … it keeps hosting"). With no other connected commander (a solo
room with bots, the others gone or spectating) nothing is sent: the lease and the resume hold run as on main, so the same
player can come back. *(2026-10-14)* A commander that declined hosting is a successor too: the first cut waited for a
willing one, but the lease elects the same declined seat 8 s later, and under load every seat declines in the lobby for
headroom (§13.18), so the hand-off never ran where it mattered most (the §7 side-by-side). A page entering
the back-forward cache (`pagehide` with `persisted`) is handled the same way; restored, it is a peer of whoever the room
elected and never hosts on its own. Leaving the match afterwards does not decline twice; the hand-off is per round.

Receipt: `matchSessionHandOff.selftest` (the real session hosting through the in-process host against a scripted room
socket; cases "hands on and steps down" (the decline leaves before anything is awaited, once; the back-forward-cache
restore follows the new host), "a declined commander is a successor" (hands on and steps down), "sole host keeps the
lease" (the other seat gone or spectating, or a solo room: nothing sent, still hosting), per round, none from a peer or the
lobby, no actor outlives its core).

### 13.20 A stalled seat wakes where the authority left it (MP stream, plan step 9, 2026-10-13)

**Why.** A seat whose main thread stalls (a long frame, a busy phone, a backgrounded tab) skips the ticks it missed:
`InputStream.dueTicks` samples only the newest four once it is more than eight behind. The authority gets no control for
those ticks: it holds the last one for `HELD_INPUT_LEASE_TICKS` (30 ticks, 500 ms; now a shared wire constant) and then
releases drive and fire, keeping aim (`server/match/inputBuffer.ts`). The prediction did neither: the live predictor
jumped over the gap (the hull resumed from where the stall began), and a replay through the gap held the last control
for its whole length. The next authority row corrected the hull by the gap: 2.1 m after a 0.3 s stall at speed; with
the gap stepped but held throughout, 1.5 m after 1 s.

**What.** `MatchClient.sampleInputs` hands the skipped ticks to `LocalPredictor.skipTicks`, which steps them (up to 3 s)
with the held control until the lease ends and the released control after it; `replay` applies the same rule to any gap
in the seat's own controls (`controlAt` answers the newest earlier control). The authority is unchanged.

Receipt: `predictionStall.selftest` (the real sampler, the real authority input buffer and the real predictor on one
movement model; a seat driving and turning stalls 0.3 / 0.6 / 1 / 2 s: the largest correction after it wakes is 0.2-5 cm,
against 2.1 m and 1.5 m for the two old behaviours).

### 13.26 The scene's programs link while the roster is painted (MP stream, 2026-10-15)

**Why.** The perf lane's link census (urban solo entry): 187 programs on main against 149 on Sept 30. Props programs
grew to 40 from 22 (4.4 MB of fragment source), the terrain splat fragment to 374 K characters from 205 K, and nine
thermal programs now compile at entry. A link batch drains about four times slower. Every program reached the driver in
one late submission (the strict compile after the roster), and the first covered draw waited in `getUniforms` for the
whole queue; the black watchdog linked the rest. In the MP entry that was compile 0.9 → 1.3 s and the black watchdog
0.1 → 0.8 s.

**What.** With a `warm.submitPrograms` port, the first WELCOME sets the battle's lights up: garage lights off, the
authority's weather (the WELCOME's seed) and the night pool. That makes the light signature final, so the scene's
programs are submitted to the driver's parallel compile on the strict compile's own passes (matching keys). They link
while the roster is painted. Activation skips the lights it already set up and keeps its `atmosphere` stage; the strict
compile answers the linked programs from three's cache. The solo deployment's twin is `item/perf-entry-early-programs`.

Receipt: `browserComposition.selftest`. The WELCOME runs garage lights off, weather, night pool and submission in that
order, activation does not repeat them, and a submission that never settles holds nothing.

### 13.25 The returning tab's entry overlaps what it can (MP stream, 2026-10-15)

**Why.** In the §7 side-by-side (Verdant, built sites, n=3), the rejoin took 24.1 s on Sept 30 and 32.2 s on main
(tab opened to back in battle). By stage:

- Garage: +2.2 s (+0.9 s with mp-garage-freeze);
- world and modules: +2.9 s;
- shader stages: +1.0 s;
- Garage-to-entry gap: +1.2 s;
- roster and panel: about equal (main's roster painting, 6-7 s after the WELCOME, replaced Sept 30's 5.4 s panel mask
  link).

The world and shader growth went to their lanes. Two things are the MP path's own.

**What.**
- `prewarmRosterVisuals` (battlePresentation) warms the builders and texture bakes of the seats the room names while
  the world loads. The bakes run in a worker where the browser has one. Previously this all queued behind the
  WELCOME, after the world. It is never awaited by the entry: `prepareRoster` joins what is still in flight (the bakes
  coalesce). The bots arrive with the WELCOME and are painted then. The trace records `rosterPrewarmed`.
- A tab opened on a room invite holds the Garage's idle work (the neighbouring heroes, the dressing set pieces) while it
  joins and enters, instead of sharing the main thread with the room's join and the entry. A return to the Garage
  schedules the dressing itself (garageReturnRuntime). A tab the invite leaves in the Garage gets both after 12 s,
  unless a battle entry holds the lifecycle then.

Receipts:
- `battlePresentation.selftest`: one warm per vehicle, paint and quality; the viewer's vehicle at its own quality; a
  failing bake does not escape; an aborted round stops.
- `browserComposition.selftest`: the warm starts with the world load and a warm that never settles holds nothing.
- `garageDressingLifecycle.selftest`: the invite boot defers the work and a plain boot runs it at ready.
- The timing is measured in the final pass (the rejoin trace).

### 13.24 A busy seat is not a dead host (MP stream, 2026-10-15)

**Why.** Every main rejoin in the §7 side-by-side opened a second peer link about 7 s after the first. The first link
was answered in 0.2 s and the seat was welcomed, so the entry trace marked `roster` twice (`item/mp-rejoin-trace`). The
returning tab paints its roster for 6-7 s after the WELCOME. Its loading yielders use `scheduler.yield`, whose
continuations run ahead of ordinary tasks, so the data channel's message tasks waited while the tab kept rendering
frames. After 5 s without an accepted snapshot, `ConnectionRecovery` read the silence as a dead host and asked for a
fresh socket. On Sept 30 the roster took 1.2 s, under the 5 s window.

**What.** `MatchClient` keeps one ordinary task in flight (`taskProbe`; the browser composition posts it with
`setTimeout 0`). A task still waiting past 250 ms means this tab could not have read the channel either. The
recovery's stall clock restarts at the last frame the tab was seen starved (`RecoveryInput.starvedAtMs`). A host that
stays silent for 5 s after the tab runs again still stalls the link as before. `stats().taskStarvations` counts the
episodes. Without a probe (Node, the receipts' virtual clocks) nothing changes.

Receipts:
- `recovery.selftest`: a seat starved for 6.5 s requests no socket and stalls 5 s after it wakes. The control stalls at
  5 s.
- `matchClient.selftest`: a seat whose probe tasks and host frames are held together for 6.5 s keeps its link. A host
  that stays silent while the tab runs still requests a fresh socket.
- Ablating the stall-clock restart fails both.

### 13.23 The seat's movement checkpoint as a changed-value mask (MP stream, wire 7, 2026-10-15)

**Why.** The §7 side-by-side (Sept 30 against main, built sites, Verdant, two peers) read the host's uplink at 112 against
135 kbit/s. A peer's downlink by message (the in-process P2P set-up, `$SP/mp/uplink-probe.mjs`) shows where: snapshot
deltas averaged 329 bytes on Sept 30 and 380 on main, events and keyframes alike. The viewer section carries the
seat's movement checkpoint whole on every snapshot. Physics versions 3-8 grew it from 45 to 63 `f32` values, which is
+72 bytes a snapshot to every seat.

**What.** On a delta whose baseline holds a viewer on the same checkpoint version and length, the checkpoint is a mask
of the values that changed since the baseline's (compared as `f32`) and those values (`src/mp/wire/README.md`). A
driving hull changes ~36 of the 63 between 20 Hz snapshots, a stopped one ~20. Keyframes and every baseline the mask
cannot follow write the full form. WIRE_VERSION 6 -> 7: a seat and a host on different layouts meet the same-wire build
check's "refresh" refusal (`matchBuildGate`). The PROTOCOL_VERSION bump is the coordinator's: it rides 225's ids-bulk
bump to 8, or takes the next one.

Receipts: `viewerMask.selftest` checks exact `f32` round trips (the sign of zero kept), the full form wherever the
baseline cannot follow, a typed `missing_baseline`, and on the real movement model the viewer at 174 bytes a snapshot
driving and 114 stopped, against 274 whole. The probe's snapshot downlink for two peers reads Sept 30 108, main 125,
masked 95 kbit/s (deltas 329 / 380 / 282 bytes).

**The browser's wake order (2026-10-15, the §7 side-by-side).** The receipt's seat read the authority only after its
waking frame, and dropped what reached it while stalled. A browser queues those rows as message tasks, and they run
before the waking frame or after it. On the e2e's seat-pause probe (built site, B's main thread blocked while it drives)
the hull was still corrected by 2.8 m after a 0.3 s stall and by 7.8 m, with a hard snap, after 0.7 s. That matches the
side-by-side's own-prediction outliers on main (6.6-8.2 m), which came with 300-700 ms page stalls. There were two
causes:

- **Rows first.** The newest queued row is newer than anything the stalled seat sampled, so its reconcile is a tick jump
  that seats the hull on the authority's pose at that tick. `skipTicks` then stepped the whole skipped range again from
  there, and the hull ran ahead by the overlap.
- **Frame first.** Every queued row is older than the replay window (`maxReplayTicks`, 24). Each one rewound the hull and
  replayed only the window's newest ticks, leaving the hull behind by the rest.

`skipTicks` now steps only the ticks after the hull's current one. `MatchClient` holds the newest own row and reconciles
it once, at the next frame before its sampler (`reconcilePending`); the rows it supersedes carry nothing the newest does
not. The receipt now queues the stalled seat's rows and runs both wake orders: the largest correction after a
0.3-2 s stall is 0.2-5 cm. Its control, every row reconciled as it arrives after the waking frame, corrects 2.86 m after
0.6 s. Ablating either half fails the receipt: rows first reads 1.71 m after 0.3 s; frame first, with per-row reconcile,
reads 2.86 m after 0.6 s.

### 13.21 The elected seat's host thread is ready before the election (MP stream, 2026-10-14)

**Why.** An election's freeze is the room's detection (the pagehide hand-off of §13.19, else the socket lease), then the
elected seat's boot: it spawned its host Worker, loaded the module graph, fetched and built the battlefield's collision
world and loaded the roster's combat anatomy (ed655f9de) while every seat waited for it — about 2 s on the honest e2e of
2026-10-13 at load ~50 (`host_changed` → the host's role event), on top of the peers' re-offers.

**What.** A seat that may host (a host thread, not the mobile tier, not "never host") prepares a standby host thread
`STANDBY_HOST_DELAY_MS` (20 s) after it is welcomed as a peer of a p2p match — past its own covered entry: the session
spawns the port and posts `prepare { mapId, mode, manifestBase, specIds }`; the core builds the world (`buildWorld`) and
loads the fleet (`ensureAuthorityFleet`) and, when the match fields bots, the authority's ground and bot navigation grid
on that world (`prepareAuthorityGround`: the grid was 1.2 s of a 1.8 s authority creation on Verdant, 39 ms on 09-30 —
the edge steepness and hull edge passes), answers `prepared { ok, ms }`, and starts no actor. When the room elects this
seat, `createHost` takes that port, and the core's `boot` takes the prepared world when it is the same battlefield,
variant and manifests (one in flight is awaited, not rebuilt); the first authority on that world takes the prepared
ground once (only its own world object, with the same obstacles and query); a failed preparation or another battlefield
builds afresh, as before. Measured in Node on Verdant with 3 seats and 3 bots (cold, load ~100): the boot from 'boot' to
'ready' 3.4-4.3 s on main, 0.46 s prepared (09-30: 1.25-1.97 s). Once per match; leaving the match (or the session) closes it; a seat that hosted and stepped down prepares a new
one after its next welcome. `p2p.standbyHost: false` turns it off; `{ delayMs }` sets the delay. The cost is one idle
Worker holding the battlefield's collision world on each host-capable peer for the match's length.

Receipts: `preparedAuthorityGround.selftest` (two Verdant worlds, one prepared: six bots play 30 s digest for digest the
same; taken once, by its own world only; a world whose obstacles changed builds its own), `hostStandby.selftest` (the
core through its port: one world build when the boot follows a preparation,
a preparation in flight awaited, a different battlefield or a failed preparation built afresh, nothing prepared after a
boot or a stop), `mp-p2p-headless.selftest` (the elected peer hosts on the one thread it prepared: `p2Cores` 1,
`bootedPrepared`).

### 13.22 A crashed host's peers vouch for its loss (MP stream, 2026-10-14)

**Why.** The pagehide hand-off (§13.19) covers a host that closes, reloads or navigates; a host whose tab crashes, whose
browser is killed or whose machine sleeps sends nothing, and the room waited out the 8 s socket lease
(`ROOM_HOST_DISCONNECT_GRACE_MS`) before electing — 223's production window measured 8.4 s, the headless crash 8.0 s.
The lease exists for a room-socket blip: a host whose page lives keeps feeding its peers over WebRTC while its room
socket reconnects, and electing then would move a healthy match.

**What.** The peers tell the two cases apart. A peer welcomed by the current host that has accepted no snapshot for
`ROOM_HOST_UNREACHABLE_AFTER_MS` (1.5 s) sends `host_unreachable { generation, silentMs }`, again every
`ROOM_HOST_UNREACHABLE_REPEAT_MS` while the silence lasts (a page that itself stalled, a frame gap over 500 ms, restarts
its count). The room keeps each claim for `ROOM_HOST_UNREACHABLE_TTL_MS` (3 s), and when the running host's room socket is
gone (the lease armed) and a commander other than the host claims within that window — before or after the drop — it
elects at once: `host_changed { reason: 'timeout', detail: 'socket_lease' }`, the election the lease would have held,
logged as `host lost` with its witnesses. A claim with the host's socket alive (a busy host page) and a socket gone
with no claim (a blip) change nothing; the host's own claim, another generation, a spectator, a silence under 1.5 s are
acknowledged and ignored. Additive: a room that predates the command refuses it (the client ignores the refusal), and the
`host_changed` it sends is one every tab already reads. The room double (`tools/mp-p2p-room-double.ts`) mirrors the rule.

Receipts: `roomActor.selftest` (the rule's cases on the real actor), `mp-p2p-headless-crash.selftest` (the headless flow
with the production lease: the host's socket and links drop at once, both peers claim, elected 2.1 s after the crash
against 8.0 s), `mp-p2p-headless.selftest`, `mp-room-lifecycle.selftest`, `roomWorkerProgram.selftest` (the Worker
program typechecks). Ships with the rooms Worker (a planned Worker release) and the client; either alone is inert.

**Corroboration (security audit 2026-10-22).** One commander's claim alone no longer skips the lease: a seat could
claim falsely and move a healthy match on any blip of the host's room socket (and win the host role if it ranked first).
The room now elects at once only when a strict majority of the match's connected commanders (seat-token holders) claim,
counting only claims made after the host's latest accepted report; in a two-commander match the lone peer is a majority.
A crashed host is silent to every peer, so the fast election holds. `tools/mp-p2p-room-double.ts` mirrors the rule.

### 13.29 The rooms Worker on Workers Free: fewer invocations, one limit state (round 243, 2026-10-23)

The owner ruled on 2026-10-23 that the account stays on Cloudflare Workers Free: 100,000 Worker requests and 100,000
Durable Object requests a day, shared by cot-rooms and cot-telemetry. The security audit's NV-5 and NV-9 are mitigated
in code.

**Fewer invocations per player.**
- The room keepalive was already the Durable Object's hibernation auto-response, never a billed request.
- The p2p host's periodic `match_report` goes every 30 s instead of 10 (`ROOM_MATCH_POLL_MS`; phase changes and the
  verdict still go at once). That is about 120 billed requests an hour per running match instead of 360. A host
  that stays connected and stops reporting is now declared stale after 90 s. A host that leaves or crashes is found
  as before: its socket's grace and the peers' corroborated `host_unreachable`. **Release order:** the rooms Worker
  goes first. The old Worker declares a host stale after 3 × 10 s, exactly the new report interval, so a new site on
  the old Worker could trigger false host migrations. A new Worker with old hosts (10 s reports) is fine.
- Telemetry sends one beacon per session phase (docs/ENTRY-RESILIENCE.md).

**Junk is dropped before the limiter and the Durable Object.** The rooms Worker answers 405 to anything but GET
before it parses a route. A query string, a fragment, `/match` and a foreign Origin are all answered without the
limiter. Only an allowed, well-formed upgrade reaches it and then a room. The telemetry Worker refuses a declared
oversize body before its limiter.

**One limit state.** Past the daily cap Cloudflare refuses every request with error 1027 until 00:00 UTC, and a
browser cannot see why its WebSocket upgrade failed.
- After a failed admission, or a room interrupted mid-lobby, the Play menu asks `/api/rooms-status` once. That Vercel
  function reads the rooms Worker's `/healthz` from the server and is cached at the edge.
- `limited` shows one state: "Multiplayer is at today's limit", with practice, bots and LAN unaffected. The client
  stops the interrupted room instead of reconnecting into the refusal, and remembers the limit until 00:00 UTC. While
  it lasts, an attempt asks the status again and opens no socket.
- LAN helpers never ask. A room lost mid-battle keeps its bounded reconnect window: the battle runs between the
  browsers.
- `roomServiceLimit.selftest` covers this over real sockets.


### 13.27 The room's bots: seated by one planner, TEAM NATIONS (gameplay-modes-228, 2026-10-18)

**Why.** Every room bot cloned a human's pick (an empty side cloned the host's tank), and the co-op rooms seated no
hostiles at all, so a room's Endless Horde and Frontline Assault waves came up empty forever. The owner, 2026-10-18:
"make the allied/enemy tank country enforcement work properly", "be able to select wehtehr we want team enemies to be
mononation or just random".

**What.** `src/mp/room/roomBots.ts` `planRoomBots(settings, seats, bots, seed)` seats a room's bots from the room's
settings and the match seed. The room's `planStart` (the rooms Worker and the LAN service) and the hosting seat's own
derivation (`hostPlan.planFromRoom`, with `match_start.seed`) both call it, so they name the same bots; the host boots
from its derivation and hands the roster to every seat in WELCOME, as before. Symmetric modes fill each side to the
team size when the room fills with bots; Juggernaut, Infected and the AC-130 seal their roles; the co-op modes seat
their hostiles always (Frontline's twelve defenders, the Horde's twenty-strong pool) and their allied bots (three, four)
when the room fills with bots, and the authority refuses to start a wave on an empty pool. TEAM NATIONS is the host's
room setting (`room.settings.arrangement.teamNations`, `'mono'` by default or `'random'`): MONO-NATION seats each side
from its humans' majority country and the enemy side from one other country (the campaign operation's, the arranged
country, or AUTO's), filling from the closest allied countries with every fill noted in the plan
(`RoomStartPlan.teamNations`); RANDOM seats any contemporary vehicle. At most six distinct bot vehicles a side
(`TEAM_NATIONS_RULES.mpDistinctBotSpecsPerSide`), each a vehicle profile every seat loads. Bot ids stay
`bot-<team>-<n>` / `mode-<team>-<n>`. A guest's `set_arrangement` is refused; `set_game_mode` keeps TEAM NATIONS; a
migrated host re-reads it from the room's settings. The rooms Worker reads countries from
`src/sim/nationIndex.generated.ts` (it may not import `src/vehicles`; `tools/nation-index.mjs --check`).

No wire change: the setting rides the arrangement JSON. The client carries the planner; RANDOM in a room needs the rooms
Worker release that whitelists `teamNations` in `readArrangement` (an older Worker drops the field, so its rooms play
MONO-NATION, the default), and that release also moves the Worker's own `planStart` onto the planner.

Receipts: `roomBots.selftest` (every mode's seating, MONO and RANDOM, co-op hostiles, the six-vehicle budget, the host's
decision and the mode change), `hostPlan.selftest` (planStart and planFromRoom name the same bots for a seed; co-op 20 + 4
and 12 + 3), `roomPolicy.selftest`, `roomWorkerProgram.selftest` (the Worker program typechecks), `nationIndex.selftest`;
the census rows `mp1`, `mp2` and `coop` of `tools/mode-aggression-harness.mjs roster` (docs/GAME-MODES.md "Team nations").

**Round 2 (2026-10-19, the critic's E10-E12).** A host migration in Endless Horde or Frontline Assault now resumes the
match where it stood: the sealed mode checkpoint (`captureModeCheckpoint`, host to host only, never a seat) carries the
wave modes' state as well — the wave, its queue and kind, which pool identities rest and since when, the caches, and
Frontline's live line, its zones' control, the counter-attack, the trickle and the allied revives
(`ModeCheckpoint.waves`); before, the new host rebuilt the controller from scratch (wave 1, a fresh draw, every hostile
revived on the ring). The lobby's arrangement reset keeps the room's TEAMS choice (it sent a null arrangement, which put a
RANDOM room back to MONO without a word); a new room already takes the host's remembered choice
(`playMenu.connectRoom` sends `readTeamArrangement`, which folds `cot.game.teamNations.v1` in; `roomPolicy.createRoom`
keeps it — pinned by `roomBots.selftest`). The Worker's own copy of the protocol is unchanged by this round; RANDOM in a
room still needs the Worker release named above (no protocol version moves: an older Worker drops the field and its rooms
play MONO, the default). The loading screen's TEAMS flags in a room read off the seated vehicles: each side's most common
country and, by count, the countries that filled it (`sim/countries.ts` `sideFlags`, called by
`mp/session/browserComposition.ts` `showRoundLoad` under MONO-NATION; RANDOM shows none) — under MONO-NATION those are
exactly the side's country and its noted fills, so no plan record leaves the host and no protocol field is added.
Receipts: `hordeWaveLaw.selftest` (a migrated host fields the same wave, total, queue, kind and resting identities),
`teamNations.selftest` (`sideFlags`).

**Round 3 (2026-10-20, the critic's E-R2-5, E-R2-6 and E-R2-8).** AUTO never draws a country an allied human drives,
the majority's or not (a room of 2 American humans and 1 Russian drew an all-Russian enemy in 74 of 400 seeds; now 0, and
an arranged minority clash is noted), pinned by `teamNations.selftest`. The WELCOME's ruleset string grew with the
doctrine tables (the widest table 885 → 2,100 bytes of `MAX_RULESET_JSON_BYTES` = 4,096, the codec throws past it):
`hostRuleset.selftest` now holds every mode × arrangement (sides presets, the extremes, TEAMS, an enemy country, the
juggernaut roles, Mars settings) × campaign operation under the cap and prints the widest. The checkpoint's Horde state
adds the straggler count (`waves.horde.stranded`, optional, read as 0 from an older host). **Release dependency:** the
rooms Worker bundle imports `roomPolicy` → `roomBots` → `teamNations` / `nationIndex`, so a room run by the deployed
Worker (cot-rooms, 2026-10-13 at 5797d9750) keeps the old `planStart` bots and drops `teamNations` (MONO) until a
`node tools/release.mjs workers <sha> --only=rooms` release after this lands (docs/DEPLOYS.md); the Vercel deploy does
not ship the Worker. No protocol or room version moves.

**Gaps 274 (2026-11-18, the last M1 gaps of the 2026-11-02 state-machine audit).** The mode checkpoint also carries the
mode's two seeded streams (`ModeCheckpoint.rng`: the draws and the arrival points; a migrated host drew from its own
seed, so the next Horde or Frontline wave and Mars's next cache differed) and, for each living Horde or Frontline hostile
whose life began in an earlier wave, that wave (`waves.paces`: a Frontline defender alive through an advance keeps its
slower pace; every other living hostile takes the keyframe's wave's pace on the restore, where it took the base speed).

The resume reads the window between the keyframe and the elected seat's newest frame (never in a captured checkpoint)
and takes up as made what the wave directors did there: a Horde wave the frame shows begun (`waves.horde.begunWave`) or
cleared (`waves.horde.cleared`: the lull from the clear, its cache from the same draws, no second repair); a Frontline
advance (`waves.line.begun`: the frame's line and zones, the advance's mode time from the respawns the seat was told,
the defenders told risen then); a Horde trickle arrival or a Frontline reinforce-trickle arrival whose revive the resume
replays (`waves.horde.trickled`, `waves.line.reinforced`: the clock runs from it); a counter-attack whose moment the
frame is past (`waves.line.counter.launched`: its squad is picked on the first step); and a cache the frame no longer
lists, which stays taken. None of these is announced or made a second time, and the new actor's own construction
events are dropped before its first tick. A replayed arrival's draws from the arrival-point stream are taken as the old
host took them: a line slot's exactly, and in slot order for a begun advance's hidden arrivals; a ring arrival's (275)
by the same search the old host ran, through any candidate, from the hulls where the seat's rows have them.

The extras carry a live hull's spool and turn rate (`motion`), a live bot's way (`way`: `game/ai.ts` BotDrive, its
route, mission and progress watchdog and its brain's stream positions) and a down bot's brain streams alone (`streams`).
A bot revived since the keyframe takes its brain's streams alone: its way, watchdog and mission are the life it left.
Cost: the way is 0.3-0.5 KB of JSON a live bot, kept exact. At 19 bots the extras grow from 3.4-6.5 KB to 7.2-14.9 KB a
keyframe (+3.5 to +10 KB; the lane's `g3.size` probe). That is 4.7-13.5 KB more once sealed and base64url-chunked, so
at the 2 s cadence 19-54 kbit/s more to each seat beside 13.9.6's measured 20, and each mode event's keyframe (at most
every 500 ms) carries it too. It stays far under the `MIGRATION_MAX_CHUNKS` cap. A down bot adds two integers. Whether
to trim the way (millimetre rounding, or no way a fresh brain would plan alike) is open.

Not taken up at 274 and still open after 275 (where a resume can replay, 276 below plays every window move listed here; 275 took up the rest: the brain, the integrator, the authority's
own state, the mode clock, the director's tracker and deals, the lead seed, the window's ring arrivals and their draws, a
resume hold's due arrivals, and the Frontline attackers' drift). Each still needs an owner; the figures are from Node
probes of the receipts' staging:
- The window's other moves: a Horde hostile benched as stranded there (read as a death; its slot is not queued again), a
  Mars cache dropped there (dropped and announced again), and an AC-130 supply drop there (lost).
- Window moves taken up inexactly: an ally whose revive the seat holds no row of stays down until the next wave start
  (Horde) or its allied revive (Frontline); a defender that fell before a begun advance counts as living in the replayed
  draw; the advance's time is the newest told defender respawn, else the frame's (up to the window late); attack plans
  and the reinforce clock the old host set after a begun advance are set again at the new host's first asks; a trickle or
  reinforce clock taken from a told tick can sit a tick off; a clear's repair for a hull whose row is from before the
  clear is lost; and a begun advance's hidden arrival rises where the line guard finds the attack on the first step,
  9.1-22.0 m from the old host's spot when the attack drove on (0.00 m with it held). A replayed ring arrival finds its
  point from the hulls where the seat's rows have them, a few ticks on from where they stood (the stall rule reads the
  field the frame shows, its later arrivals counted).
- A clear taken up as made: its cache's kind reads the constructed actor's wave-1 heal chance (latent: every shipped
  Horde has unlimited rounds); a cache it made that the window took is made active again; and the keyframe's queue,
  which the frame shows emptied, trickles in the lull.
- A hidden hull's tail: a hull the seat holds no newer row of stands where the keyframe had it.

Kevin's ruling on G4 (2026-11-18): a CTF raider's stage goes with its life, solo too. G5, the same for a Frontline
attacker's plan, awaits his ruling. Receipts: `modeStreamMigration`, `waveStartMigration`, `botDriveMigration`,
`fallenStages`, `huntSearchMigration` [6].

**Migration drift 275 (2026-11-18, the drift Kevin left for the next round at 274).** A host-migrated match plays on as
the old host would have, to the precision of the wire's rows where the window between the keyframe and the seat's newest
frame holds nothing a seat could not know. What parted the two hosts, isolated by copying the old host's state into the
new one part by part (the lane's bisect), and what carries it now:

- The brain (`game/ai.ts` BotBrain; `MigrationEntityExtras.brain`). A new host's brains began at their construction's.
  Frontline attackers that had settled who passes whom (the ally deadlock and escape, a committed passing path), their
  detour sides and their settle and press windows sorted it out again and parted 112.5 m in 14 s; those nine fields alone
  held them within 9 m. The record carries every field the brain decides on from tick to tick, where it differs from the
  construction both hosts build alike from the same seed; `ai.brainRecord.selftest`'s census names each `createAI` field
  carried or not, with the reason (the way rides beside it; the world's lists, a tick's own scratch, the news queue, a
  Watch park and a commander's order do not ride). A down bot carries it too, and a bot revived in the window takes it and
  then the revive's hand-back, as the old host's revive did. The record is versioned (`BRAIN_LAYOUT`): one of another
  layout is refused whole.
- The clocks. The authority's own clock restarts at 0 on a migrated host, and the brain read it: a migrated match went back
  to its opening push's full throttle (60 s), its deployment range (120-165 s) and its 25 s search gate. The authority now
  keeps a battle clock (`battleS`): `timeS` itself on a fresh match, and on a resumed one the old host's float sum gone on.
  The keyframe carries it exact (`MigrationKeyframe.battleS`); a newer frame's is the keyframe's plus one step's dt a step,
  summed as the old host summed it; an older host's keyframe falls back to the frame's milliseconds. The mode, the clock
  limit, the brains, the route push and the spotting run on it; the hull's own timers (consumables, the smoke kit) stay on
  the authority's (`update`'s `hullTimeS`). A resumed mode had read `timeS + offset`, the offset the frame's milliseconds,
  so a trickle on a tick's edge fell a tick early (every 90 ticks against 91); a route push on the new host's own clock
  fell a tick late at every push, the delay adding up (a staged attacker went in a push early).
- The hull's integrator no row carries (`MigrationEntityExtras.integrator`): the gun's dispersion bloom above all (a fresh
  gun read as settled, and its bot laid and fired otherwise: 5.1 m of the Frontline gap), the turret's slew, the last
  step's speed, the rollover's clock, the held posture, the suspension rock and the attitude spring. From a row newer than
  the keyframe (the usual resume) only the bloom and the slew: the rest belongs with the pose, which the newer row seats.
  On the receipts' flat ground only the bloom moves play; the other parts are held by a round trip. A hull revived in the
  window drives from its revive on, and its engine's spool is the ramp's since the told revive (`movement.ts`
  `spoolFromRest`); one built at rest pulled away 0.3 s behind (a Horde wave's arrivals 65 m apart, 0.07 m now).
- The authority's own state (`NewModeCheckpoint.host`): the spotting (it began empty; without this block a Horde wave the
  new host fields from a keyframe in the lull parts 61 m, 0.002 m with it), the combat stream, the fire tick, the route push's clocks and each bot's last pushed target,
  and the wreck grid's phase. It is restored before the mode, whose restore reads the spotting.
- The director's clocks and deals (`waves.horde.strand`, `objectives.deals`, `waves.line.hold`): the Horde's stranded
  tracker (a cut-off hostile was benched 30 s late), CTF's roles and the flags they were dealt for, Zone Control's
  assignments, Turbo Ball's roles and each striker's commit, Frontline's hold ranks, each on the old host's second (with
  the hold ranks left behind, Frontline defenders re-ranked after a fall parted 17 m in 4 s).
- The window's arrivals. A replayed arrival (a trickle's, a begun wave's, and those `ModeCheckpoint.ringRisen` names with
  their told times: a refused Horde arrival due again, an Infected ring arrival) finds its point by the old host's search,
  the arrival points' stream taken through any candidate, and from it its hunter's search and lead, the lead seed taken in
  turn (it stood at the keyframe's: 6 against 7 after a trickle, 12 against 18 after a wave). A begun wave's arrival hidden
  from the seat rises on the point and seed set aside for it in the old host's draw order (`waves.horde.due`); a point the
  search no longer finds waited in the queue on the old host too, and each outcome is taken on the stall's clock in draw
  order, a refusal starting it and an arrival stopping it, as the old host's arrivals did; and the wave is taken up on the
  step the old host began it on (the first battle-clock step at or past the lull's end, not the lull's end itself, which
  put the trickle's and the stall's clocks a tick off). The plans the old host made for its risen hunters are
  made on the arrival's clock, unless an arrival rises on the first step. The hunt is restored before the waves (it put the
  keyframe's searches and seed back over the replay), and every hull stands where its row has it before the mode is
  restored (the replays read the construction's spawns). A keyframe sealed in the resume hold carries the due arrivals of
  a begun advance or wave (`waves.line.due`, `waves.horde.due`).

Twins (`migrationTwins.selftest`: the old host run on against the migrated one, the same inputs, 14 s; gaps 274's head on
the same staging in brackets): Frontline attackers after an advance, the keyframe alone, 0.36 m (112.5 m), equal to a
quantized twin's, an unmigrated host snapped to the rows' precision at the same moment; a Horde wave the new host begins
from a keyframe in the lull, 0.002 m (27 m); a wave begun in the window, with its arrivals in the seat's frame 5.5 m, 5.9 m
and 0.07 m 2, 12 and 30 ticks in (62.3, 63.0 and 51.0 m), and with them hidden 1.0 m 2 ticks in (6.2 m) but 4.2 m and 10.0
m 12 and 30 ticks in, as at 274 (a hidden
arrival rises on the new host's first step, the window late); a Frontline advance in the window, defenders 0.95 m (86.4
m) and attackers 28.7 m (114.0 m; their traffic with each other went on in the window, which the staging stacks on one
spot). CTF raiders (`botDriveMigration`): 0.01 m, 0.02 m with a newer frame, 0.04 m revived in the window (4 m; the
revived spool); a raider down at the keyframe takes up the brain the old host's revives it with, field for field.
`modeWindowMigration.selftest` holds the clock (every trickle on the old host's tick, from the keyframe or a newer
frame), the lead seed, the ring arrivals' draws (Infected and a refused Horde arrival), a begun wave's arrivals that find
no point, the tracker, the deals (each bot's errand step for step), the hold ranks, the resume hold's dues, the
authority's state and the integrator's round trip.

Cost (the lane's size probes, 19 bots): a keyframe's extras grow by 6.8-19 KB (the brains 0.3-1.1 KB a bot, the
integrators 0.1-0.2 KB a live hull) and its checkpoint by the authority's block (2.3-4.8 KB, the spotting most of it) and
CTF's deals (0.4 KB): 9-24 KB raw, 12-32 KB sealed and base64url-chunked, at the 2 s cadence 48-128 kbit/s more to each
seat, and each mode event's keyframe carries it too. The brains' and integrators' numbers travel packed, exact (base64url
Float64s, 10.7 characters a number against JSON's 18-20). A full field (42 hulls, CTF, a minute in) seals at 112 KB, 47 of
the `MIGRATION_MAX_CHUNKS` 64 (gaps 274's head: 55 KB, 23); past the cap a keyframe would be none at all, so
`encodeMigrationKeyframeWithin` sheds the brains, then the integrators, then the spotting, and logs it (matchHostCore.ts).

Not taken up by 275 (beside the 274 list above; 276, below, replays the window and carries each hull exact: it takes up the first and third where a resume can replay and the second everywhere, and pins the last one's first two reads):
- A bot's play inside the window: every bot's brain ticks and stream draws between the keyframe and the seat's frame,
  which no keyframe records. Fighting bots part by tens of metres in 10 s after a 30-tick window (a 4v4 CTF fight: 26-43
  m, against 0.1-0.24 m with no window; the brain record still helps there: 21-66 m without it, the round 1 correctness
  review's probe), as do bots after a revive or an advance there (the window bounds above). A revived hull's turn rate.
  A bot revived in the window takes the record its dead life left and then the revive's hand-back: the hand-back is
  pinned (no first-tick spike), the record's part in its new life is not (no staging shows it).
- The rows' millimetre quantization of a hull's pose: the floor above. An exact pose rides no keyframe, and a newer row,
  the usual case, is quantized anyway; Turbo Ball's ball carries it on through each contact (0.6-0.8 m in 8 s).
- The arrival stall rule and a replayed arrival's placement read the field as the seat's frame has it (later arrivals
  counted, the hulls a few ticks on).
- Unpinned by a receipt (by reading): a revived bot's last pushed target dropped from the carried ones, and the smoke
  kit read on the hull's own clock now that the brain runs on the battle clock. A begun wave's stall clock taken in draw
  order is pinned only by the round 2 correctness review's probe, through a copy that refuses chosen arrivals (natural
  ground gave no mixed refusal in a sweep of sight ranges): 9 of 12 runs apart without it, none with it.

Receipts: `migrationTwins`, `modeWindowMigration`, `ai.brainRecord`; `huntSearchMigration` [5a] (a returning hunter holds
the search and lead the old host's revive started), `botDriveMigration` [7a] (a down bot's brain) and [7b] (0.5 m),
`ai.reviveResume` [2] (the hand-back on the battle clock), `migrationExtrasSize` (the shedding). Twenty-seven mutants, each
one fix reverted, fail them (the lane's record). The match build's prediction digest moves (`movement.ts`), so a tab open on an
older build is asked to refresh.

**Two driver gaps a real Mars fight found (275, 2026-11-22).** `driverStepParity`'s Mars sections for the bot's death and
respawn were red from 268 for want of a fight. The scripted M1A1 drove the errands' full-throttle steering at the bot, swung a
70 m circle away from it, fired every 40 ticks at whatever its gun crossed, and the run stopped 240 ticks after a first kill,
before Mars's 6 s respawn. It now turns on the spot to face the bot, closes to 60 m, fires with its bore on it and runs to a
second kill. That fight parted the drivers twice:
- The roof stations. The solo step fires every hull's main gun (`stepReloadAndFire`), then steps every roof station
  (`stepAuxiliarySystems`). The authority stepped both hull by hull, so a station laid on a hull that fired that tick read it
  before its recoil online and after it in a local battle, and the rounds could take their ids in another order: the M1A1's M2
  parted after the M41's shot. The authority now runs the same two passes.
- A yellow gun's doubled dispersion (`docs/MODULES.md`). The solo step applied it and the authority did not, so a damaged gun
  kept its accuracy online. Both fire paths now scale σ by `damage.ts` `gunDispersionScale`; the solo step's arithmetic is
  unchanged bit for bit.

`driverStepParity` holds both: Mars is byte-identical for 10,128 ticks, and a new section fires a yellow gun on both drivers.
Each fix reverted fails it, as does the old staging.

**One contact footprint (275, 2026-11-22).** The replay design (`docs/REPLAY.md`, item/replay-system-275) found the solo step reading the drawn
model's track contact, which neither the authority nor a headless re-simulation has. The movement solve had read the spec's
published receipt on every driver since physics round 8 (`trackContact.ts`; all 325 tanks publish one), so the hulls already
rode one footprint. One read was left: the belly line a hull hands the structure support field, from which a roof, a deck or
a stone is judged floor or wall. The authority and the client's prediction passed the root. The support field measures the
hull's underside from that line with the spec's footprint (`structureSupport.ts` `hullSupportPose`), as every driver's
obstacle solver does from the root. The solo step instead passed the root plus the drawn model's lowest surface, a line under the
root its own obstacle solver reads. For 317 of the 325 tanks the published surface is 0 (the drawn value is float noise: −7e-18 on
the four measured). The eight whose tracks reach under their root (the Type 10s 4.25 cm, the Challenger 1s 1.59 cm, the Leopard 2 Revolution 1.4 cm) met steps in a
band of that depth that their solo support field read as no floor and their obstacle solver as no wall, so they drove
through steps the authority climbed. Every driver and the Studio now pass the root (the authority and prediction did not
change). The solo step's drawn-contact stamp (`refreshContactGeometry`), the movement's stamped-contact fallback and the dead
`gearBottomYM` undercut rule are gone; the water mask reads the published receipt's lowest surface.
`driverStepParity`'s stub visuals now carry the contact the built model measures, as the game's do. A new section drives a
Type 10 into a step 0.529 m over its settled root, inside that band, and requires it to climb onto the step alike on both.
The old solo step parts from the authority at tick 137 (`pos.y`), and a belly line plus the lowest surface on both drivers
lets the hull through the step. A second section skews the stub's drawn footprint 3 cm off the receipt and requires the
same run. Left as it is: measured from the root, those eight hulls step up 1.4-4.3 cm higher over their track bottoms than
the rest; a uniform reach would move the support field and the obstacle solver's root rule together on every driver.

**The window replayed 276 (2026-11-21, the window 275 left).** A migrated host plays the window between the keyframe and
the seat's newest frame as the old host played it, and from a keyframe alone it is the old host to the bit. 275 left two
floors, both measured on the round 1 review's CTF fight (4v4 bots and the seat, 45 s in, a 30-tick window, 10 s on):

- The keyframe's own. Its rows round a hull's pose to the millimetre and carry none of what the last step left for the
  next, and a fight parted on that by tens of metres (23 m in 10 s from a keyframe sealed at the frame itself). The gun's
  limit flag was most of it: the bot's gun-limit nudge reads the last step's (23 m to 0.008 m alone), the rows' rounding
  the rest. The keyframe now carries every live hull exact (`MigrationEntityExtras.hull`, migrationState.ts packHull):
  its pose, its hp (a row's is whole: a brain read 0.156 hp as damage), the movement prediction checkpoint whole
  (movementPredictionState.ts, the owner of the integrator state a pose cannot rebuild, which the client's predictor
  already restores: the spool, the turn rate, the gun's bloom and limit flags, the spring, the ride, the support, the
  rock), what the last step left that neither holds (the rollover's countdown, the slope block, the contact and the damage
  reading a bot's brain reads before its next step's movement reads them again, the fall ledger and a landing's bounces),
  the roof guns' slew (every station), the shell slot the special action hands back, and the held input (a bot's last
  command: the gun-limit nudge reads its aim point before the brain writes a new one). The special action's toggle is the
  row's (SPECIAL_ACTIVE), and a hydropneumatic hull's lay is bound to it (a Strv 103B came back toggled with its lay
  apart: its gun 0.06 rad off in 5 s; the review round 1). It replaces
  gaps 274's spool and turn rate (`motion`) and 275's hand-picked integrator parts (`integrator`). From a row newer
  than the keyframe (the 275 reading of a window) only the drive (the turn rate, the slew, the bloom, the spool), the
  input and the roof guns; the rest belongs with the pose the row seats. A down bot's brain waits for
  its revive's hand-back: 275's restore gave it at once, so until its revive a down bot's brain was not the old host's (the
  revive's own hand-back then reset what the first had; `botDriveMigration` [7a] holds it field for field before the
  revive).
- The bots' ways in matches with no mission to send them on. A sweep of 13 of the 15 modes (the CTF probe's staging, 30 s in)
  found eight that parted from a keyframe alone by 40-230 m (standard 185 m, Gun Game 229 m, Juggernaut 172 m, Mars
  148 m, Zone Control 114 m, Drone 113 m, Air Support 91 m, realistic 40 m; CTF, Horde, Frontline, Infected and Turbo
  Ball held): their bots drive search, sector and level legs, which gaps 274's way (`game/ai.ts` BotDrive) left to be
  planned afresh, and a mission's record rode only with a destination's list (a bot searching between Zone Control's
  pushes held its last). The way now carries every owner's list, the mission's record with any, and a brain that held no
  list holds none (takeDrive). All 13 swept modes are then to the bit on that staging (seed 5, 4v4 and the seat, 10 s on)
  from a keyframe alone, and 12 through a 30-tick window: Turbo Ball's bots part 0.002 m there. Two shells were in flight
  at the keyframe and still at the frame; they hit nothing in the window and every hp is equal at the frame, yet a bot
  stood 0.043 m off the old host's at the frame with the rows set aside, and the rows set its pose right, not what its
  brain read of the shells (the play never flies them).
- The window's: every bot's play between the keyframe and the frame (its brain ticks and stream draws, a hidden hull's
  moves, a wave's arrivals as they drove), which no keyframe records. Carrying the brains, ways, integrators and the
  authority's block from the frame itself did worse (50 m): per-bot state without the world's at the same moment. The
  resume now replays the window (replayWindow): the new host is built on the keyframe's clocks (`resumeClocksOf`; an
  actor on the frame's is refused), restored at the keyframe, and stepped the old host's steps to the frame (the two
  battle clocks' count: a tick the old host's loop dropped took no step), every seat's hull on the command it held at the
  keyframe with its trigger off (the play never heard a seat; braked instead, a seat's hull pulled away 3.5 m behind its
  row). After each step each row the seat holds of that step (a far tier's held row is older than the frame) corrects the
  play where the play reads otherwise (rowOverReplay: the pose rounded as captureEntityRow rounds it and the body bits;
  the life, hp, ammunition, shell, both reload channels, the magazine indicator and fire; the auxiliary kit; the special
  action's toggle; spent reactive plates; a wreck's thrown turret): a seat's own moves and shots, a hull a seat's shell
  turned. The mode's death watch takes a life a row changed on the next step (a hull the play killed that the row shows
  alive is adopted, no respawn due). Last, the mode as the seat's frame shows it, onto the live controller by its own
  writer (matchModes.ts takeView, from checkpointAtNewestFrame's reading of the frame over the play's own checkpoint;
  restoreCheckpoint, a fresh controller's, rewrote every life over the rows' and re-armed every Gun Game gun: the review
  round 1's two majors). First the lives the last step's rows changed, through the death watch on that step (the frame's),
  and a benched hull a row stood up (a draw the old host made: a benched hull's combat stands destroyed on every host, so
  a live one is a row's revive). Then the score (the play's own, exact, with the whole points it missed), the Infected
  factions both ways (a survivor the frame shows infected; one the play alone infected, a survivor again), the caches both ways (one the seat took; one the play's held hull took
  that the seat never reached lies there again), the flags with their carriers' pace, the zones (Frontline's with its
  line: before, its meter stayed the play's), the ball, and a director move the frame shows that the play did not make,
  taken up as made through the writers a keyframe's restore uses (restoreWaves' takeHordeMove and takeLineAdvance: a Horde
  wave cleared or begun, a Frontline advance, on the advance's moment from the revives the seat was told of), and before
  them an arrival the old host made that the play did not (a seat's kill let the Horde's trickle or ring, Frontline's
  reinforce trickle or Infected's ring bring one on: the hulls revived in the window, as the 275 reading finds them, less
  those the play's own mode stood up (its mode_respawn), named as checkpointAfterRevives names the keyframe's, through
  takeHordeArrivals, takeReinforced and takeInfectedArrivals; a hull the old host revived that the seat killed again inside
  the window lives that life through the arrivals and the moves, a begun wave or advance keeping it, and the death watch
  takes its death after them; before, a Horde queue held the arrival twice and its trickle stood due, the review round 3's
  major, and a begun wave or advance stood its own arrival up again). Before, a
  wave cleared by a death the play never saw was cleared again on the first step: every survivor repaired a second time
  (1960, 3430, then 4900 hp), a second cache, mode_wave_cleared and mode_pickup_spawned to every seat again, the lull
  0.5 s late (the review round 2's major). Then the props and destruction the seat was told of that the play did not
  make, matched deed for deed where each is (one of the play's answers one of the frame's: two craters on one spot are
  two) and laid down under this host's own numbers, a crater the next id and a hole its section's next slot
  (destructionMatch.ts restore's `renumber`): the frame's numbers beside the play's gave two craters one id and the next
  crater an id the seats already held (a client that lived through the migration never stamped it), and a hole whose
  slot the play had filled was refused. Last the smoke it did not raise, each once. A verdict the play reaches is reported
  (WindowReplayed.verdict, a warn log). A
  shadow actor was ruled out: the authority crushes obstacles on the world object both would share. The replay runs in
  the boot, before any seat is welcomed against the still world; the host reports 'playing' through its resume hold and
  seals no keyframe before its world moves (one sealed in the hold reached no seat and put the released seats' first a
  2 s cadence late). A thrown turret is seeded on the battle clock's step (authoritativeMatch.ts), which a migrated host
  goes on from: on the authority's own, which restarts at 0, a turret thrown in the play, or after any migration, flew
  0.2-0.36 m from the one the seats saw. A replay is admitted only where the actor takes the keyframe's float clock.
  `MAX_REPLAY_STEPS` 600 (10 s): a longer window, a keyframe that names no battle clock or holds no mode checkpoint, a
  phase other than playing at either end or a frame that shows a verdict take 275's reading, which stays as it was.

Twins (`migrationTwins.selftest`: the old host run on beside the migrated one, the same inputs; the 275 head on the same
staging in brackets, its files served through a load hook; the receipt prints the window read as 275 read it beside each
replay): from a keyframe alone, Frontline attackers and defenders to the bit over 14 s (0.36 and 1.1 m, the rows' floor),
a Horde wave begun from the lull to the bit (0.002 m); a wave begun in the window, its arrivals seen or hidden, 2, 12 and 30 ticks in, to the bit (5.5, 5.9 and 0.07 m
seen; 1.0, 4.2 and 10.0 m hidden); a Frontline advance in the window to the bit (21.2 m; 275 staged it with the attack
stood on the sector each tick of the window, a hand no seat could know); the CTF fight to the bit on seeds 9 and 5 and
on hills (25.8, 14.0 and 1.8 m); with the seat driving and firing through it, every bot within 0.011 m (36.9, 28.3 and
11.5 m) and the seat's own hull 0.26 m (0.35 m); Turbo Ball through a window, the ball and every bot to the bit (bots
98.9 m, the ball 13.9 m); from a keyframe alone Turbo Ball's bots to the bit too (0.6-0.8 m: `modeWindowMigration` [5]);
standard, Zone Control and realistic matches, to the bit from a keyframe alone (184.4, 107.1 and 39.3 m) and through a
window (189.3, 114.4 and 39.5 m).
`windowReplay.selftest` holds the parts (which resumes replay and on what clocks, dropped ticks, rows at their own ticks,
a held trigger, the fight and a life from the rows, the mode view: a flag at a carrier's pace and the pace given back
when the old host's carrier scored, a zone meter on Zone Control and on Frontline's line, the factions both ways at their
pace, the ball; props, destruction matched deed for deed under this host's numbers, craters and holes, and smoke),
`waveStartMigration.selftest` the director's moves and arrivals on a replayed window (a Horde clear by a death the play
never saw, and the next wave's arrival killed again; a trickle arrival a seat's kill set off, one killed again in the
window, one the play made itself and lost; Frontline's reinforce trickle, its arrival killed again; an advance the play
makes and one a hand it never saw made, on the old host's moment to the bit, its arrival killed again; a cache the seat
took and one the play's held hull took), `migrationHull.selftest` the hull's census (every number and flag of a hull's
state, kit, special action and input rides exact, or is named: a mirror or a construction's constant; the damage
reading's multipliers below 0.5 too, which packed less 1 came back an ulp off), a newer row's drive and the packing. 275's two unpinned reads are
pinned: a revived bot's last pushed target dropped (`botDriveMigration` [7b]) and the smoke kit on the hull's clock
(`botAbilities`). `migrationTwins` [9] holds a turret thrown by a kill in the window, to the bit; `resumeHold` no keyframe
in the hold. Eighty-five mutants, each one fix reverted and served through a load hook (the lane's record): 83 fail a
receipt; a stage deed matched by its structure alone parts nothing, and the 275 reading's drop of a revived ally's down
clock is pinned by reading alone (both below).

Cost (the lane's size probe at the final head, the 275 head on the same staging in brackets): a hull packs to 251
characters at rest (its damage reading rides with it) and about 500 in motion (CTF at 30 s: 10.1 KB for 20 hulls); a
hull with a multiplier below 0.5 packs its six raw, about 60 characters more. At 19 bots (20 tanks, seed 9, 5-60 s) the hulls are 4.0-10.1 KB of a
keyframe's extras against 275's integrator and motion's 1.3-3.6 KB, and the way's search legs add up to 0.7 KB: the
sealed keyframe grows 2.5-6.4 KB (CTF at 60 s 56.3 KB against 50.8, 24 of the 64 chunks), at the 2 s cadence 10-26
kbit/s more to each seat (its whole keyframe stream 206-225 kbit/s at CTF's), and each mode event's keyframe carries it
too. A full field (42 tanks, CTF) seals at 123.3 KB at 60 s (112.0 KB), 52 of the 64 chunks, and levels at 130.6 KB, 55
chunks, at 120-180 s; nothing sheds (`encodeMigrationKeyframeWithin` sheds the brains, then the hulls, then the spotting
past the cap). The replay costs the boot its steps: at a full field in Node, on a quiet machine, 70-77 ms for a 30-step
window (its first steps warm the code), 139-151 ms for 120 steps (a 2 s keyframe interval) and 624-766 ms at
`MAX_REPLAY_STEPS` (the round 1 and 2 reviews' runs); under a load average of 45 (other lanes' receipts and a VM), 177-224,
368-444 and 1349-2139 ms, the round 1 head's sources alike beside it (round 2 adds nothing per step); a resume read as
275 read it, 2-5 ms.

Not taken up by 276 (275's and 274's lists above hold where a resume cannot replay; where it replays, the play makes
every move they list as the old host made it):
- A seat's shot fired in the window and still in flight at the frame is lost: the keyframe is older than the shot, and the
  play never hears a seat's trigger (the CTF probe, seed 6: the bots 32 m apart in 10 s; with the shot off the window,
  none). A round in flight at the keyframe itself rides it since 292 (13.27's last entry); a resume that cannot replay
  leaves that one out too, since a newer frame's rows may already show it landed.
- A seat's moves in the window beyond what its rows show: the play holds each seat's keyframe command, its rows correct
  it at their own ticks; a seat hidden from the elected seat drives its held command to the frame. What no row carries
  of a seat's window stays the keyframe's on the new host, as at 275: a consumable it used (the charge comes back), a
  repair or extinguisher it ran, its modules and crew (the elected seat's own frame names its own, unread).
- A play that reaches a verdict the frame does not show (only by a seat's move it never heard) ends the match; it is
  reported and logged, not refused, and no receipt stages one.
- A seat's actions in the window, which the play holds off (its held command carries no action bits) and no row shows: an
  Air Support strike call or supply request, a drone launch, and a drone's flight (it flies the held aim). A seat's kill
  there: the rows put the victim down at their tick (the frame's, where no earlier row shows it) and the death watch takes
  it then, its respawn clock from that step (Infected: 0.42 s after the old host's for a death 5 ticks into a 30-tick
  window), and the kill credits nobody (the tallies, the Gun Game ladder, Air Support's points stay the play's); a Horde
  hostile's rest clock (its recycle after the kill) starts there too: in `waveStartMigration` [6r]'s staging the victim
  came back a trickle beat (1.5 s) late, each arrival after it a beat late, and the wave cleared 1 s late (the review round
  5's 15 s run). A survivor another seat killed out of the elected seat's sight (no row) turns infected where the play left
  it, alive with the survivor's hp and no respawn due; the old host's lies down and rises on the ring 4.6 s on. A director move it made is taken up as made (above); one the play made later than the old host, its rows telling
  it late, keeps the play's moment (a lull that ends a few ticks late). A survivor risen again among the infected inside
  the window takes its faction from the frame and its hp from the row, its life's reload stamp staying the survivor's; a
  survivor the play alone infected that no row stands up (hidden from the elected seat) stays infected and rises as one.
- After a seat's kill in a replayed window, the director's books are the old host's where each hull was revived once in
  the window (the queue, the clocks, the draws' count) but the hulls part, where the same stagings without the kill stay to the bit: the Horde's ([6r]) a hostile 26 m
  and the arrival 5.3 m apart in 5 s; Frontline's ([9r]) the arrival 2.1 m at 5 s and 47 m at 44 s, the next reinforcement
  16 m from the old host's slot; an Infected ring arrival, taken at the play's end, draws after the play's own later draws
  (the victim's search and the bots 45-157 m apart in 10 s, against 11 m without the take). A victim the play never saw
  die, risen again in a long window, keeps the play's hunt search (12.9 m apart in CTF, 27 m in Zone Control). The cause is
  not established: an arrival taken after the play rather than at its tick is one; the brain's hand-back and the dropped
  target given to the arrival do not close it (the review round 4's probes). A window that holds a Horde clear the play
  did not make and the next wave's start begins that wave on the frame's clock (the play holds no lull to date it from):
  its trickle ran 59 ticks late (the review round 5's 540-tick window; a mode event's keyframe follows the clear, which
  makes such a window rare). A hull the old host revived twice in the window has its first arrival lost: the seat keeps
  each hull's newest revive alone (migrationStore.ts), so the arrival points' stream ends a draw behind and its lives one
  short (the review round 6's staging: the field held). A Frontline defender alive at an advance the play did not make,
  that a seat killed after it in the window, reads dead to the advance's draw (the death watch takes its death first: the
  frame carries no death tick): one arrival more, risen on the first step, the stream a draw on; the 275 reading takes it
  after, and gets wrong the kill before the advance that the replay gets right. A taken advance's arrivals hidden from the
  elected seat rise on the first step, as on the 275 reading, so the field's count served at the resume leaves them out
  until then.
- What the play's held hull does to the world that the seat's did not: a prop it crushes or a structure it rams stays
  down on the new host and is served to every seat (the world's crush is not undone, and the frame's fallen list and the
  destruction it shows only add), and a director move the play makes that the old host did not (its held hull's ram
  killing a hostile) stands. A cache it takes is set back (above); the hull keeps the repair or rounds where no newer row
  of it sets them back (a seat hidden from the elected seat, or whose held row is older than the take: the cache lies
  there again and the gift is had twice).
- Unpinned by a receipt (by reading): the body bits in the row compare, a drone pilot's held aim decoded from its drone,
  each hull's restored reading for the resume hints after the play, and the gate that keeps a hull revived in the window,
  on the 275 reading, from the hull of the life it left (its newer row would take the drive alone, so no staging parts).
  A stage deed's stage term (sameDestructionDeed) parts nothing under the one-for-one match: a structure's stages are
  logged once each, in order, so its play's stages pair with the frame's alike without it. After a replay, a Horde ring
  arrival (a refused arrival due again) the play did not make is taken through the 275 reading's own writer
  (takeHordeArrivals' ring), pinned on that reading alone: no staging reaches it on a replay. (Infected's ring take is
  pinned by its count of arrivals, `windowReplay` [8], though the hulls part after it, above.) On the 275 reading, a
  revived ally's down clock is dropped with its dead life (checkpointAfterRevives, as a replay's adoption drops it,
  `waveStartMigration` [4a]); no receipt stages an ally killed again in a window read as 275.
- A row that moves a bot's hull far (a seat's ram in the window) leaves its brain's way: its watchdog re-plans.
- A seat's kill in the window inside a Zone Control zone moves the zone's trickle (279, measured on `windowReplay` [7]'s
  staging once the 277 bots drove the victim into zone-3): the play holds the victim alive until the frame's row, so
  the zone stays contested (or uncontested) as the old host's did not, and the running score the play keeps exact parts
  by the trickle that contest moved, up to the window's length at `ZONE_POINTS_PER_SECOND` per zone (0.8 points over 25
  ticks there; about 1 point for a 30-tick window). The whole points the frame shows the play missed are added
  (playScoreAtFrame); the fraction is the play's. `windowReplay` [7] now stages the kill off every zone, so it judges the
  score rule alone; this floor has no receipt (TESTS-OWED).
- A resumed host numbers its shells from 1 again (nextShellId rides no keyframe): seen while reading, its effect on a
  client's shell rows not checked.
- The 13 swept modes are to the bit on one staging each (the CTF probe's, 30 s in); the receipts hold CTF, Horde, Frontline,
  Turbo Ball, standard, Zone Control and realistic, and the other six rest on the lane's sweep (logs/modes-sweep.2.txt).
  A seat's own hull, driving through the window, stands 0.26 m off the old host's 10 s on (its held command against its
  real one, its row correcting it at the frame).

**The authority's own state, and the keyframe's layout (279, 2026-11-26).** The 275 and 276 work shipped in 279
(mp-migration-drift-279). Two more parts ride:
- The kill credits (death-flow-275 R7, R8; `sim/fireCredit.ts`): who set each burning hull alight and each hull's last
  damaging enemy with when, in `NewModeCheckpoint.host` (`fireStarters`, `recentDamage`). Before them a hull that burned
  out after a migration was its own kill, and a crew that scuttled credited nobody. The last-damage ledger moved onto the
  battle clock (a fresh match's equals the authority's own, bit for bit; a migrated host's goes on from the old host's).
  A revive forgets both on each driver, as the ledger's doc said and neither driver did. `killCreditMigration` holds it,
  with the keyframe sealed without them as its control.
- The keyframe names its layout (`migrationState.ts` `MIGRATION_KEYFRAME_LAYOUT`, 1), and a keyframe of another layout or
  none is refused at decode: the elected seat takes the fallback (a battle in progress declined, never restarted). The
  HELLO's build check refuses a seat only for its prediction code, so a peer whose authority code alone differs, or an
  unstamped build, could be elected and read a keyframe written to another shape. `PROTOCOL_VERSION` 18 keeps a 278 tab
  and a 279 tab apart at the HELLO; the layout stamp covers a later release that changes only the authority.
`authorityStateMigration` censuses `createAuthoritativeMatch`: every `let` and every Map, Set or `create*()` it keeps is
carried (with the receipt that proves it) or named with its reason. It found two more parts lost to a migration, both on
the authority's own clock, and both ride now on the battle clock (`pressAndRamMigration`): a crush press under way
(`host.crushPresses`, by the record's index in the world's static obstacles, the destroyed list's index; a press began
on the old host fells the record on its tick on the new) and the ram pairs still cooling (`host.ramPairs`). Only the
live entries ride: a press past `CRUSH_PRESS_GAP_S` starts over and a pair past `RAM_PAIR_COOLDOWN_S` rams, as with no
entry, and neither ledger is pruned.

**The rounds in flight, the Infected ring's sector and Turbo's clock (292, 2026-12-30).** `modeWindowMigration` ran on Verdant
alone, and three losses showed only on other maps' deployments. All ride the keyframe now, its layout 4; the wire is
unchanged (13).
- The rounds in flight (`NewModeCheckpoint.host.shells`, `sim/shellCheckpoint.ts`) and the next one's id
  (`host.nextShellId`). A new host began with none, so a round fired before the keyframe never landed. A miss counted too:
  its burst draws from the combat stream, and every later roll was another one (Turbo Ball on Airfield, seed 9: one round
  in flight, its burst 57 steps on, the stream apart there, the first hull at step 359, 0.006 m by 8 s; the round given to
  the new host, 0). They go back only where the play goes on from the keyframe itself, alone or replayed. A keyframe past
  its size sheds them before the brains.
- The Infected ring's sector due next (`ModeCheckpoint.ringSector`; the Horde's rode its own state already). A new host's
  was its opening's, so the next infected rose on another bearing, and the draws and the hunter's lead after it were
  others. Verdant's opening leaves it at 0, where the old host's stood too.
- Turbo's cooldown and the boost gap (`turboReadyS`, `airSpinReadyS`) are deadlines on the battle clock, carried exact. They
  cooled on the authority's own clock (`timeS`), which a new host starts at 0, and crossed as seconds left to the
  millisecond. A sum of steps begun at 0 rounds another way, so a cooldown could end a tick late, one begun after the
  resume too (Turbo Ball on the 1,536 m Verdant, seed 9: a bot's leap at step 444 a tick late, 2.2 m by 8 s). The bots' air
  dash read the deadline on the battle clock already, so on a new host it never saw Turbo cool.
`authorityStateMigration` passed over the authority's lists, `shells` among them; it reads them now.

Not taken up by 292: the hull's other timers (consumables, the smoke kit and roof guns) still cool on `timeS` and cross as
seconds left to the millisecond, so one can end a tick off on a new host.

**What a match leaves behind (293, 2026-12-31).** 20 s in, seed 9, over the next 8 s, four of 48 mode and map pairs still
parted on Verdant, Orchard and Airfield, for three reasons. Three parts ride the keyframe now, still layout 4 (no release has
carried it), the wire unchanged:
- The wrecks. A destroyed hull came back from its row (a pose to the millimetre, its springs at rest), and a bot that met it
  took another way: Sword Tanks on Verdant 0.14 m, Infected on Airfield 0.0006 m. The hull rides exact
  (`MigrationEntityExtras.wreck`), packed as a live one is (`packHull`), and so does its thrown turret
  (`MigrationEntityExtras.turret`; `sim/wreckTurrets.ts` `capture`, `sim/rigidBody.ts` `captureBody`): the body's slot (the
  solver's order), pose, velocities, sleep clocks and last contacts. The row has its pose alone, so a turret in the air lost
  its velocity on the new host and fell straight down. Each goes back where the row still shows it lying there; a wreck
  shoved since the keyframe is its row's.
- The ground each respawn took (`NewModeCheckpoint.host.respawns`; `sim/matchPlacement.ts` `captureRespawns`). A respawn is
  searched clear of the ground the others hold, and a new host knew the slots the match began on alone: on Orchard an
  Infected tank rose 8 m from where the old host stood it up, and the hulls parted by up to 20 m.
- When Frontline's attack was last planned (`waves.line.attackAtS`; `sim/matchModes.ts` `planAttack`). The plan crossed, its
  once-a-second clock did not: a new host planned at once and then on that beat, an attacker on Verdant was told to push at
  another moment, and the hulls parted by up to 78 m.

Every mode on the three maps, seeds 9 and 4, from the keyframe alone and through a replayed window (192 runs): every hull to
the bit for 8 s. The bots fight on flat ground without props there. A wreck adds 230 to 520 bytes and a turret 580 to 1160: a
21v21 Frontline keyframe with 17 tanks down is 97 KB against 88 KB, of the 153 KB cap. A keyframe past the cap sheds the
wrecks first, before the rounds in flight: their rows place them to the millimetre. `wreckMigration` holds all three, each
with a control that leaves the part out and parts.

Not taken up by 293: a hull destroyed inside the window by a hand the play never dealt (a seat's own shot) is its row's, and
its turret's, as before.

### 13.28 Security audit findings in the match protocol (round 243, 2026-10-23)

**Forced keyframes draw on a bucket (NV-11).** The publisher sent a keyframe whenever the viewer had no usable
acknowledged baseline or asked for one with `NO_TICK`, with no limit. So a seat or spectator that never acknowledged,
or that retracted every acknowledgement, drew a full keyframe on every 20 Hz snapshot. The audit measured 100 of 100
snapshots as keyframes, about 8x an honest stream, all on the host player's home uplink.

Now keyframes the viewer forces draw on a bucket (`server/match/publisher.ts`):
- the bucket holds `FORCED_KEYFRAME_BURST` = 8;
- one token returns every `FORCED_KEYFRAME_REFILL_TICKS` = 30 ticks (500 ms);
- with the bucket empty the viewer gets nothing, since without a baseline it has nothing to apply a delta to.

The burst covers an honest viewer's first round trip after a join or a recovery, up to about 400 ms at 20 Hz. The 2 s
cadence never draws on it.

- `forcedKeyframes.selftest` covers four viewers:
  - a silent viewer and a retracting viewer each get 1 + 8 keyframes, then 2/s (about 18 in 5 s, down from 100);
  - a viewer that acknowledges 300 ms late loses no snapshot while it joins;
  - two honest recoveries in a row are each answered with the next snapshot.
- `matchActor.selftest` first exposed a plain 500 ms floor: its viewers acknowledge 100 ms late and lost their first
  round trip of snapshots. The bucket replaced the floor before landing. Its spectator and its replacement link now
  acknowledge as the shipped client does (`matchClient` `maintainAcks`, a seat's INPUT). A silent viewer is the case
  `forcedKeyframes.selftest` owns.
- No wire or protocol version moved.

**A demoted host keeps the per-match secret (C7): accepted for now.** `hostSecret` is derived per match, not per
host generation. A former host therefore still holds the key that seals the migration keyframes, and could open a
successor's sealed keyframe, which carries every entity, hidden enemies included. The coordinator accepted this on
2026-10-23 under the trade-off in §13.3: the host is a player, and the same principal already held host authority
over that match. The seat-takeover half of the finding is closed: the host's HELLO gate binds the seat to the
room-authenticated signaling peer (round 242).

The remedy waits for the next migration-format change. It is a per-generation key,
`sha256(MATCH_SEAT_SECRET:matchId:generation)`, plus a successor that opens the previous generation's blob with a
key the room hands only to the newly elected host. Log the change here when it lands.

### 13.30 Scaling with the player count (mp-scale-251, 2026-10-24)

**The ask.** The owner's "being able to support various amounts of multiplayers", through the coordinator: measure how
the cost grows with the players and make it scale, with the sim deterministic, the client never authoritative, every
mode rule in `matchRuleset.ts`, the rooms Worker on Workers Free and `MATCH_SEAT_SECRET` untouched.

**How it is measured.** `tools/mp-scale-bench.mjs` runs the real match actor in Node on a map's dedicated collision, on
a virtual clock, for rooms written `<team size>v<team size>:<humans>` (bots fill each side). Each seated player drives,
turns, fires and acknowledges its snapshots in its INPUT as the shipped client does. Per room it reports:
- the host per tick: the authority's step and, within it, the spotting update; the event fan-out; and per viewer frame
  the authority's view, the build, the encode and the send (`MatchActorOptions.profile`, read only by the bench; the
  authority's spotting time comes through an injected clock, so `src/sim` still reads no clock);
- every viewer's downlink, split into keyframes, deltas and events, beside the same frames encoded whole;
- one viewer's client decode, assembly and interpolation;
- the host's uplink per tick and the interest tiers' populations;
- `--views` A/Bs the frame view in one process, and `--uplink` sets the budget's target.

**Baseline** (Verdant, 20 Hz, 2026-10-24 on 5010f76522):
- The host's CPU is the authority's step (bots and physics): 1.9 ms a tick at 14v14, 4.6 at a 32v32 test room.
  Spotting is 0.02 ms. A viewer frame's build and encode took 40-80 µs, about 60% of it the authority's full viewer
  snapshot.
- The scaling limit is the uplink: 3.6 Mbit/s at 14v14 with 28 viewers, 129 kbit/s each, a 37 kbit/s share of it
  events. Every viewer's 2 s keyframe landed on one tick (a 122 KB tick every cycle).
- A client applied a snapshot in 44-135 µs.

**What changed.**
- **Keyframe slots** (`publisher.ts keyframeSlotFor`): each viewer's periodic keyframe lands on its own slot of the
  cycle, the seats spread by the golden ratio. A snapshot skipped on the slot puts it on the next one; a forced
  keyframe off the slot costs at most one more.
- **The viewer keyframe every 6 s** (was 2): a delta against the acknowledged frame is exact, and a viewer without its
  baseline asks for a keyframe at once (`NO_TICK`). The room's 2 s keyframe contract is the host's sealed migration
  keyframe (`matchHostCore`), which is unchanged.
- **The per-viewer snapshot budget** (`interestTiers.ts snapshotRowBudgetBytes`): the host's uplink target
  (`HOST_UPLINK_TARGET_BPS`, 4 Mbit/s: §13.9's line) shared by its viewers.
  - Always fresh: the own hull, entities engaged with the viewer, and an entity that has just come into view.
  - Every other due row is refreshed most stale first, the nearer tier first among equals, while the share lasts.
  - A row the share cannot carry is held a snapshot and is due again on the next. It is refreshed whatever the budget
    once it has waited twice its cadence (`MAX_DEFERRED_STALENESS`), so at worst a near row runs at 10 Hz, a mid row at
    5 and a far row at 3.3.
  - Rows are weighed by `rows.ts writeEntityRowDelta` without a writer (exact).
  - With the share unspent the frames are what they were: every room of 28 viewers or fewer in the bench.
- **Binary event payloads** (wire 8, `eventPayload.ts`): a tagged value with keys from a fixed table and numbers as
  varints at four decimals. It decodes to exactly what `JSON.parse` gives for the payload serialized at that scale, and
  is encoded once per event for every viewer that receives it. Before, each viewer's copy was `JSON.stringify`'d anew,
  doubles and all.
- **Viewer frames from the authority's view** (`observeForViewer`, `snapshotMeta`):
  - the same spotting filter before anything is serialized, without the per-entity capture of `snapshot()`, which the
    actor never used;
  - the meta's shared part is built once a tick, and the frame meta is captured once a tick for every viewer.
  - A world snapshot stopped at 32 entities (v1's bound), so a viewer of a room past 32 hulls saw the first 32 it may
    observe, its own only if it came early. Now the wire's 64.
- **The snapshot encoded straight from the frames** (`codec.ts encodeSnapshotFrame`): the same bytes as the packet
  path, with sorted rows walked against the baseline's. No map, no patch objects, and no set of the whole destroyed
  list per viewer per snapshot (an unchanged list is the same array). 13.3 → 5.5 µs a frame on recorded 14v14 frames.
- **The client's apply** (`applySnapshotPacket`, `readSnapshot`):
  - patches, removals and baseline rows merged in one walk in every host's order;
  - the baseline row found by a cursor;
  - the destroyed list and the destruction log are the baseline's own arrays when a packet adds nothing (was a
    set-and-sort of the whole list and a log copy every snapshot).
  - The same frames.
- **Room size as each mode's ruleset** (`matchRuleset.ts roomSizeRulesFor`): the sides, the team sizes a room may set,
  the default, and the co-op modes' seven commanders. The room policy reads it where it held literals; behaviour is
  unchanged and bots fill each side to the team size. The LAN service's dev override `COT_ROOM_DEV_MAX_TEAM_SIZE`
  (`RoomPolicyGuards.maxTeamSize`, at most `ROOM_DEV_MAX_TEAM_SIZE` = 32 a side) seats bot-filled versus test rooms up
  to 64 hulls over the real room path. The rooms Worker never sets it.

**After** (the same bench and seed; host uplink / per viewer = snapshots + events / the worst tick):

| Room | Before | After |
|---|---|---|
| 1v1, 2 viewers | 88 kbit/s, 41.0 + 3.2 | 83 kbit/s, 40.4 + 1.1, 0.8 KB |
| 7v7, 14 viewers | 1,147 kbit/s, 63.2 + 18.7 | 928 kbit/s, 59.6 + 6.6, 9.1 KB |
| 14v14, 14 viewers | 1,618 kbit/s, 86.0 + 29.6 | 1,258 kbit/s, 79.2 + 10.6, 11.7 KB |
| 14v14, 28 viewers | 3,609 kbit/s, 92.3 + 36.6, 122.5 KB | 2,739 kbit/s, 85.0 + 12.8, 33.5 KB |
| 32v32 (dev), 28 viewers | 5,344 kbit/s, 144.2 + 46.6 | 4,066 kbit/s, 128.7 + 16.5, 39.6 KB |
| 32v32 (dev), 63 viewers | 13,730 kbit/s with the first two cuts alone, 162.1 + 55.8 | 8,160 kbit/s, 105.7 + 23.8, 76.3 KB |

- The host's build and encode per tick: 0.45 → 0.12 ms at 14v14 with 28 viewers, 0.76 → 0.21 at 32v32 with 28.
- The client's apply: 12-27 µs a snapshot (was 44-135).
- Spotting stays at 0.01-0.02 ms.
- The authority's own step (the bots, the physics) is now the host's whole cost: 0.9 ms at 14v14 and 2.2 at 32v32 on
  this machine. In a browser host thread, a heavy map and a slower machine multiply it.

**The rooms Worker's requests** (Workers Free: 100,000 Worker and 100,000 Durable Object requests a day, shared with
telemetry). The room double now keeps the accounting (`billing()`): socket upgrades, handled messages by type, and
keepalive frames, which are the hibernation auto-response and never billed. `mp-p2p-headless`'s three-seat flow,
through a migration and a rejoin, cost 4 upgrades and 33 handled messages. A peer link signals with an offer and an
answer, its candidates in the SDP. While a match plays, only the host's reports reach the room: a report a phase and one
every 30 s. Nothing is billed per seat per minute. A room's cost is therefore linear in its seats, at about 6N + 26
requests for a 10-minute match:
- N upgrades;
- about 2N + 4 lobby commands;
- N relay grants;
- 2(N − 1) signals;
- about 24 reports.

That is about 38 for 1v1, 110 for 14 seats and 194 for 28: some 500 full 28-seat matches a day. A migration costs two
signals a peer. No Worker code was needed for scale; the Worker bundle changes only because `roomPolicy` and `protocol`
now read the room size rules (same behaviour).

**Invariants kept.**
- Spotting still decides a viewer's entities before anything is serialized: the view is the same filter as
  `snapshot()`. `frameView.selftest` shows the frames are byte-identical either way.
- The sim reads no clock: the profile's clock is injected and only a bench passes it, and the determinism audit is
  unchanged.
- The client stays a viewer: the budget and the codec only change how often and how compactly the authority's rows
  travel.
- Room sizes live in the ruleset.
- `MATCH_SEAT_SECRET` and the sealed migration keyframe are untouched.
- `WIRE_VERSION` moves 7 → 8, so seats and hosts of the other layout meet the build check's "refresh" refusal. The
  `PROTOCOL_VERSION` bump is the coordinator's.

**Receipts.**
- `eventPayload.selftest` (new): edge cases and a battle's events decode to their JSON, at 40% of its bytes.
- `snapshotBudget.selftest` (new):
  - the weigher equals the codec's patch;
  - thirty viewers under a tight target: the own row is always fresh, waits stay within the bounds and the
    visibility set is exact;
  - with the budget off, the cadences are exact;
  - at most two periodic keyframes on one snapshot.
- `frameView.selftest` (new): both views give the same bytes, and a viewer past 32 hulls gets all of them.
- `roomSizeRules.selftest` (new): the table against the protocol, the policy as before, and the dev override in
  versus LAN rooms only.
- `wire.selftest`: the direct encoder and the merged apply against the general paths, on random chains.
- `mp-p2p-headless.selftest`: the room's billed requests stay linear (two signals a peer link, only reports while
  playing).
- Updated: `matchActor` and `forcedKeyframes` read the viewer's slot (the bucket's bound is a silent viewer under 1.25×
  an honest one, whose own keyframes thinned); the client soak counts a keyframe a cycle; `hostFleet`'s bound moves to
  8 MB (main already read 7.23).

**Owed.**
- Live multi-browser rooms on the built site: 2, 4, 8 and 14 seats, and a 14v14 soak (`tools/mp-p2p-soak.mjs`) with
  wire 8 and the 6 s viewer keyframe. Check the host's uplink, desync and migration figures against §13.9.7.
- A browser host's tick at 14v14 on a mid-tier laptop.
- The rooms Worker's `npm run typecheck:rooms` with its node_modules installed.
- The coordinator's `PROTOCOL_VERSION` bump.

### 13.31 A solo battle on a local host (2026-10-25): retired 2026-10-29

Step 5 of the kernel decision (docs/RUST-KERNELS.md "The decision") put a free sortie on this stack: the solo local host (255, `?soloAuthority=host`) and then
the solo sim Worker (261-264). Both played the player's seat through the match client, with its prediction,
interpolation and stall clock. The owner's 2026-10-29 ruling retires both (§13.32). Removed in item/core-two-drivers-265,
and git keeps them:
- `mp/session/soloHostEntry.ts`, `mp/room/inPageRoom.ts`, `mp/room/syncCrypto.ts`;
- the solo room's hooks: `roomInfo.solo`, `ROOM_SOLO_MAX_TEAM_SIZE`, the deferred roster (`deferRoster`, `streamRoster`,
  `RosterPrebuild.whenBuilt`, `warm.streamedVehicles`), the held countdown (`holdCountdown`, `releaseCountdown`), the
  pause (`MatchSession.setPaused` and its `PausableClock`, `MatchHost.setPaused`, the host protocol's
  `pause`/`countdown`/`paused`, `MatchActor.pause`/`resume`), and the opening warm's covered pacing;
- `game/soloSim*.ts` and the `cot-solo-sim` chunk; `?soloAuthority`; the telemetry kind `solo_authority`;
  `tools/solo-host-probe.mjs`.

### 13.32 One core, two drivers (the owner, 2026-10-29)

The game is one shared core with two thin drivers (docs/ARCHITECTURE.md §1.6). This stack is the **online driver**: a
room with people (the Rooms Worker, LAN). The authority, `server/match/matchActor.ts` in the room host's Worker
(`host/matchHostCore.ts`) or in Node, runs the core's step (`src/sim/authoritativeMatch.ts`). The client predicts,
interpolates and reconciles because the network is real.

- **A local battle never touches it.** Solo, the campaign, the Proving Ground, Watch, replays, bot battles and the Jev
  opponent run the core on the page (`game/state.ts` `simStep`). They use no match client, prediction, interpolation,
  input-delay buffer, loopback, room or wire message. `tools/driver-boundaries.selftest.mjs` fails on any edge from the
  local driver's owners into `src/mp` or the room host. It also fails when `main.ts` names this stack outside its online
  declarations (`onlineMatch`, `onlineMatchActive`, `onlinePump`, `loadMultiplayerV2Composition`, the Play menu), or
  when its local entries name any of it.
- **A private room with bots is an online room.** It does not pause when Settings opens, as no room does; pausing belongs
  to a local battle.
- **The same step.** `src/sim/driverStepParity.selftest.mjs` drives the local step and the authority's step from the
  same seed, world, hulls and inputs. It requires a byte-identical world every tick (player-driven hulls: drive, turn,
  gun lay, a crash, shots, hits, knock, bloom, reload). The bots' controllers and the mode controllers still run in each
  loop on its own; folding the two loops into one core step is the named follow-up.
- **The ram yield stays covered online.** `presentation/predictionStructureYield.selftest.mjs` part 4 (item/ram-yield-
  prediction-264) rams Verdant's house #2 through a room's match actor and a seat's `MatchClient` over the loopback
  pair. A building the own ram brings down yields to the drawn hull as to the authority's: 0 hard snaps, the largest
  drawn-vs-authority gap 0.95 m, thrown back 0.31 m.

### 13.33 One battlefield drawn, from its owner (mp-fixes-277, 2026-11-25)

Kevin, 2026-11-24, after 276 shipped: "multiplayer is broken, it doesnt work super well p2p and still merges 2 maps".

**Seen in two browsers.** `tools/mp-two-peer-e2e.mjs` (`npm run test:net:v2:two-peer`) runs two separate headless Chromes
on a built site (vite preview) and the in-process room service with the browser-hosted match (`server/rooms`, the
roomActor and p2pMatchHost the rooms Durable Object runs) on the LAN port. Before each battle the joiner plans its own
battlefield as a player does (its Garage's map, the pointer over BATTLE prefetches it), so a hidden world is resident
before the room's is built. The host creates a LAN room on its Garage's map, the joiner joins by code, and both play
120 s, leave and leave the room, three battles in a row. On 276's build (main 1c611b1ca6) the joiner drew two
battlefields in every second of all three battles (359 of 359: Desert's dunes over Verdant, Verdant's trees and pylons
through the sand, Verdant's minimap), and its Garage still drew Desert after each one; the host, whose planned world was
the room's, drew one. On the fix every second of every battle on both pages drew one world, the round's (0 of 365).

**The cause.** A network round armed the black-world guard (`engine/blackWorldGuard.ts`) with no world port, and the
install fell back to the first scene child named `world-*`. Every built battlefield stays in the scene hidden
(`world/worldActivationRuntime.ts`), so on a page whose Garage had planned another map first, the guard tracked that
hidden world. It read the presented battlefield as missing every frame (CPU.ROOTS, decisive), opened a `roots-hidden`
incident and healed it with H1, which set the hidden world visible; nothing hides it again, so it followed the player into
the Garage and the next battles. A solo battle passed its own world port, which is why only rooms showed it. A second
path of the same class: the guard kept the world and the roots it noted at the first reveal for as long as the phase
stayed `battle`, so a round written over a round could have the last round's world re-added and re-shown by H1.
mp-one-map-274 (`worldActivationOneWorld.selftest.mjs`) fixed a different path, the warm's lift.

**The fix (the class).** `src/world/activeWorld.ts` is the one reference to the battlefield on screen, bound by its owner,
the activation runtime: the presented world (dormant under the Garage) and whether a root is a battlefield. The guard's
install reads it for every entry, and no entry passes a world of its own; the ROOTS check and H1 read the live world;
a battlefield is never a reveal root; every battle scope (`src/battleScope.ts`, battle→battle included) notes its own
reveal. No module of src finds a battlefield by name (`src/world/activeWorld.selftest.mjs` scans for it). No protocol
change. Receipts: `blackWorldGuard.selftest.mjs` (a hidden planned world first in the scene, the old fallback as the
negative control that draws both; a round swap and an H1 incident in round two, red on 276's guard),
`worldActivationOneWorld.selftest.mjs` section 6, `activeWorld.selftest.mjs`, and the two-browser run above.

**The link, measured (one machine, so every pair is host↔host: no NAT, STUN or TURN is exercised).** Over the six
2-minute battles on each build, per page: snapshots at 20 Hz every second, 0 stalls, 0 reconnects, 0 seconds without a
snapshot, 0 hard snaps; the ICE pair's own round trip 1 ms. The wire's ping round trip (PING to PONG through both pages'
main threads and the host's Worker) p95 44–76 ms, and input acknowledgement lag p95 6–12 ticks (one host spike to 39–50
ticks in the first battle under machine load); 0–14 visible corrections per page per battle, the largest 1.73 m. The gap
between 1 ms on the wire and ~50 ms in the game is the two rendering pages' frames: the host relays every peer's frames
to its Worker on its main thread (§13.24), so its frame time is in every peer's round trip. The joiner of a merged page
drove on one map's ground and collision under another's terrain and trees, which reads as broken sync: the merge
accounts for part of "doesn't work super well p2p". What a real home network adds (NAT traversal, relayed links) is not
measured here; `tools/mp-p2p-e2e.mjs --site=… --mode=private` and `mp-p2p-soak --ice=relay` (with relay secrets) are
those checks.

**The real network, how to check it.** One machine selects host candidates whatever the ICE servers, so two checks remain.
(1) Relay-only through real TURN on one machine: `node tools/with-capture-lock.mjs --lock-class=render -- node
tools/mp-two-peer-e2e.mjs --dist=dist --mode=private --ice=relay` in a terminal whose environment holds the rooms Worker's
relay variables (`COT_CLOUDFLARE_TURN_KEY_ID` and `COT_CLOUDFLARE_TURN_API_TOKEN`, or a coturn's `COT_TURN_URLS` and
`COT_TURN_SHARED_SECRET`), set by hand there and never written to a file. `--mode=private` makes each room an internet
room, whose connections ask the room for a grant (a LAN room uses no ICE servers, `src/mp/transport/iceConfig.ts`);
`--ice=relay` builds every peer connection relay-only and gates every selected pair relay/relay and the status model's
`viaTurn`. Without a relay configured the run refuses (exit 2) naming the variables; the tool never reads their values,
the issuer (`server/relayCredentials.ts`) says whether they configure one. (2) Two devices on two networks against the
live site: the host on a laptop on home Wi-Fi (Play, Private, Create), the joiner on a phone on cellular data with Wi-Fi off
(the invite link), two minutes of play; the F3 panel's **Path** row on the phone names the link (`direct`, `direct (NAT)`,
`relayed`, `via TURN`; the host's reads `this browser`, with `via TURN` when any peer is relayed).

**The opening: a clock seeded from a boot (fixed, f2c8e1ef5d).** On 276 a seat's first battle on a page could start
with its controls answered late: in the slot runs under the capture lock, one cold run's joiner was 51 ticks behind at
the reveal (51, 48, 44, 41, 37, 33 … over 16 s, 20 visible corrections), another's host 24 (24, 20, 17, 14, 11, 7).
The client clock's offset was 784 ms and 343 ms ahead of the authority and drained at exactly its 50 ms/s slew, the
input lag with it. The clock's first sample is the HELLO → WELCOME exchange; a seat that links while the host's Worker
boots the match (the host itself, or an early joiner) waits through that boot, and the round trip's midpoint seeds the
offset half the boot ahead. The WELCOME's 8-ping burst puts the filtered target right within ~1.6 s, but the active offset
could only slew to it, so every input sampled meanwhile was stamped that far in the future. Now `ServerClock` calibrates
(`calibrationSamples`, 9: the HELLO sample and the burst): until then the active offset is the filtered target, after it
the slew hides a converged estimate's corrections as before. Two cold runs on the fix: both seats 5–8 ticks from the
first second, 0 offset error at the reveal, PASS. `tools/mp-two-peer-e2e.mjs` gates it (`--ack-by`, 3: from that second
each page's acknowledgement lag is within `--ack-p95`), and `clock.selftest.mjs` holds the boot-delayed HELLO with the old
clock as its control.

**Parked: the host's data channel off the main thread (measured proposal, 2026-11-25).** The host relays every peer's
frames to its Worker on its main thread (§13.24), so its frames sit in every peer's path twice. Measured over the six
two-minute battles above, second by second: the host's own seat (loopback, no data channel) has wire rtt p50 38–46 ms,
p95 44–64; the peer (through the host's main thread twice, ICE pair 1 ms) p50 40–50, p95 49–76; the peer less the host,
median −4 to +5 ms, p95 +5 to +22 ms: the most moving the channel into the Worker could save at p95. The shared ~40 ms
is the receiving pages' own frame time, which it does not touch, and the link's intrinsic input cost is 2–3 ticks of
6–8 (the rest is the prediction's lead), so at most one tick. Its value is the tail: in 276's first battle a host-side
stall took the peer's acknowledgement to 50 ticks (the host's own seat to 39), and with the channel in the Worker a host
main-thread stall no longer holds the peers' input. Feasibility is unchecked (a transferable `RTCDataChannel`, or a peer
connection in a Worker, in every supported browser). Built only if the real-network runs show host stalls reaching
peers: step 0, a browser probe of data-channel transfer to a Worker; step 1, the host's relay hop (data channel
`onmessage` to the Worker's receipt) instrumented p50/p95/max on a real-network run.

**The joiner stuck at 56 % (Kevin, 2026-11-25: a friend on the live site "got stuck at 56%").** The network entry maps
its world build to 8–56 %, and at exactly 56 % the stage is "Opening match channel": the joiner's own work is done and it
waits for its data channel to the host and the host's WELCOME; only then do the tanks move the bar to 83–85 %. A cold
joiner whose ICE can never connect (`tools/mp-two-peer-e2e.mjs --joiner-cold --joiner-ice=blocked`: relay-only with no
relay server, two NATs with no usable TURN) held a still 56 % for 66 s while the transport re-offered every 3.5 s, then
failed with "no connection for 62156 ms". With a working link a slow joiner does not stall there (4 Mbps down, 100 ms,
4× CPU: 62 s from the start press to the battle, 28.6 s of it the world build and 21 s at 88 % "Preparing effects";
10 Mbps: 34 s). Fixed for 276.1: a link that never opened gives up 30 s after open (`RTC_FIRST_OPEN_WINDOW_MS`; one that
opened keeps the reconnect window), the loader says each second what the link is doing ("Connecting to the host ·
attempt 3 · 12 s", "Waiting for the host to load", "Joining the battle"), and a link that never carried a frame fails as
`host_unreachable`, worded in the lobby with Rejoin battle.

**Production TURN.** The rooms Worker mints relays only from its secrets `COT_CLOUDFLARE_TURN_KEY_ID` and
`COT_CLOUDFLARE_TURN_API_TOKEN` (§13.14); unset, every grant is `COT_STUN_URLS` alone. The cot-rooms deploys of 2026-10-09
and 2026-10-13 record them unset ("relay probe: 1 STUN server, relay false"), and nothing since records them set, so a
seat behind a symmetric or carrier-grade NAT has no path to its host: the likely cause of the friend's 56 %. Setting them
(`npx wrangler secret put` in `cloudflare/rooms`, no redeploy) gives every seat Cloudflare's TURN, TCP/TLS on 443
included. The client counts each STUN-only grant as the `ice_degraded` telemetry note `no_relay`.

**Battle loading on a thin link (277).** A cold joiner on 4 Mbps fetched ~20 MB during its entry: images 12.4 MB (the
map's terrain photograph sets most of it), battle sounds 5.3 MB, the effects' volume media 2.3 MB, scripts 2.8 MB
(`tools/mp-two-peer-e2e.mjs` records the entry's fetches by kind and the heaviest files). The sounds were fetched at
`fetch()`'s default High priority beside the script chunks the entry awaits; they now ask for Low (audio/assetLibrary.ts),
behind the scripts and with the terrain photographs (detached `Image()` loads Chrome already fetches at Low). The entry
never awaits those photographs: the terrain builds on its procedural layers and the photograph sets replace them in place
when they land (world/sourcedTextures.ts), which can pop on screen. The texture-diet lane cuts the sets (a 1K set ~56 %
smaller, a 512 tier for phones and the low presets). **Pass rule for a crossfade of that swap** (Main, 2026-11-25): once
texture-diet has landed, if a terrain photograph set lands after the reveal in more than 20 % of cold entries at 10 Mbps
(the tool's `joinerTerrainPhotos` / `solo.terrainPhotos`, seconds against the reveal), the crossfade is built (the
Garage's handover, 870673a410: a ghost on the old surface fading over 400 ms; the battle terrain's transparent variant
compiled under the cover, the regen marking accepted); otherwise it stays parked.

**Parked: a relay through the Room Durable Object (measured proposal, 2026-11-25).** If TURN-relayed links still fail,
the guaranteed fallback is to carry the match over the room's WebSocket: a `RoomRelayTransport` on the peer (binary
envelopes `{ to, frame }`) and the host's acceptor bridging them to its core like a data channel, a room protocol
addition (a `ROOM_PROTOCOL_VERSION` bump, the Worker first). §13.1's rule is why it is parked: on Workers Free every
WebSocket message to the Durable Object is billed against 100,000 requests a day shared with telemetry (§13.29). A
relayed peer brings ~40–50 incoming messages a second (20 Hz snapshots from the host, 20–30 input frames); billed 1:1
that is ~160k requests an hour, one relayed player spending the day's allowance in ~40 minutes and taking multiplayer
down for everyone until 00:00 UTC; billed at the 20:1 ratio Cloudflare documents for Durable Object WebSockets (to be
confirmed against the current pricing and the Free cap), ~8k an hour, about 12 relayed player-hours a day. The relayed
peer gains two hops through the Durable Object's location (+20–80 ms). Built only if relayed failures persist, and then
capped (two relayed seats a room, a daily relay budget in the room's limiter) so it can never take multiplayer down.

## 10. Decisions for the owner

1. **Hosting account.** ~~Run the match containers in the existing Cloudflare account (Workers
   Paid)?~~ Decided 2026-09-28: no paid plan — the match runs peer-to-peer in the host's browser (section 13); the
   container is parked.
2. **Retire browser-host P2P.** ~~v2 has no browser authority.~~ Reversed 2026-09-28: v2's authority runs in the host's
   browser over WebRTC, with the Room DO for rooms, signaling and host migration; v1's stack retires after the cutover.
3. **One location per room** near its creator (friends across continents accept one RTT).
4. **Telemetry.** Anonymous boot/error beacons on by default with an opt-out in settings.
