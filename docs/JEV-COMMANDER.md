# Jev commander — bots ordered by TypeSafe's System One model

Owner 2026-09-25: *"enable playing with tanks controlled by jev, a system one awesome model … basically
we can have an option to play jev controlled models."*

Jev is TypeSafe's System One model. It does not write text: it answers typed questions — a **Choice**
over options, a yes/no **Noul**, a **Score** over ordered levels — about a JSON state, with calibrated
probabilities, in a few hundred milliseconds. That shape fits a tank commander exactly: the game keeps
every rule, every gun lay and every metre of driving in code (the classic controller in `src/game/ai.ts`),
and asks Jev the judgement calls a commander makes — *what posture, which enemy, fire or hold, which objective* — a few times a minute per team. The answers become **standing orders** the
classic controller executes and that expire on their own, so the battle never waits on the network.

| Piece | File | Receipt |
| --- | --- | --- |
| Wire protocol: the team document, its validation, the question builder, the answer parser | `src/game/jevProtocol.ts` | both below |
| Proxy: the Vercel function that holds the key and builds the questions | `api/jev.ts` | `server/jev.selftest.mjs` |
| Commander: document per team, fan-out request, gating, orders, fallback, budget, order log | `src/game/jevCommander.ts` | `src/game/jevCommander.selftest.mjs` |
| Orders in the classic brain: `setOrder()`, every read gated on a live order | `src/game/ai.ts` | `src/game/ai.selftest.mjs` (unchanged, green) |
| Setting, solo wiring, HUD tag, after-action line | `src/game/teamArrangement.ts`, `src/game/state.ts`, `src/ui/playMenu.ts`, `src/ui/hud.ts`, `src/ui/endScreen.ts`, `src/ui/shotInfo.ts` | `src/game/teamArrangement.selftest.mjs` |
| Local dev proxy | `server/jev/main.ts` (`npm run jev:dev`) | — |

`npm run test:jev` runs the two Jev receipts; both are registered in `tools/selftest-suites.mjs`.

## The option

Play menu → below the team arrangement → **Opponent brain: Classic / Jev (System One)**, with **Allies too**
for the allied bots. One solo setting for every mode with bots, the campaign included
(`cot.game.brain.v1`, `game/teamArrangement.ts readBrainSettings / writeBrainSettings`; Classic by default).
Rooms keep the classic brain on the host for now (the section is hidden in a lobby).

When Jev is on, every bot it commands carries a small **JEV** tag beside its vehicle name in the HUD
roster ears (`entity.brain === 'jev'`), and the after-action report's meta strip says *Enemy brain: Jev
(System One)* (and *Allied brain* when the allies were Jev's too). The `battle:ended` payload carries
`brains` and the commander's tallies (`jev`).

## Flow

```
game/state.ts simStep                       api/jev.ts (Vercel)              api.typesafe.ai
  every step: jev.step(view) ───────┐
    due? build team document ───────┼──> POST /api/jev {v, sid, kind, state}
                                    │       validate (bounds, references, no PII)
                                    │       questions = buildJevQuestions(state)   ← server-side
                                    │       POST /v1/systemone {state, model: jev-latest, questions}
                                    │         Authorization: Bearer TYPESAFE_API_KEY (never leaves the function)
                                    │     <─ {answers, usage}
    arrived? gate + apply orders <──┘     {v, model, answers, usage, latencyMs}
    controllers update (orders or classic)
```

One request per **team** every `cadenceS` = 2 s while the team has contact, every 8 s while it sees no
enemy and nothing on the objectives changed (`quietCadenceS`). All of a team's bots ride one request
(speculative fan-out): the commander consumes only the answers the battle still needs.

## The team document (`JevBattleState`, v1)

Text only, from the team's own point of view, never a coordinate, an entity id, a nickname or a room code
(the proxy refuses any field named like one). Bots are labelled `b1…` in id order, enemies `e1…`; only
enemies the team has **spotted** are in it (`spotting.isSpotted(id, team)`), so the commander never learns
what the spotting sim hides.

```json
{
  "v": 1,
  "battle": {
    "mode": "zone_control", "goal": "capture and hold the three zones; first team to 750 points wins",
    "elapsed_s": 245, "remaining_s": 655, "score": { "ours": 120, "theirs": 90, "target": 750 },
    "alive": { "ours": 4, "theirs": 3 },
    "human_ally": { "vehicle": "M1A1 Abrams HC", "hp": 1, "distance_m": 20, "bearing": "N" }
  },
  "our_tanks": {
    "b1": { "vehicle": "Leopard 2A4", "class": "main battle tank", "role": "flanker", "hp": 0.62, "ammo": 0.4,
            "gun": "ready", "moving": true, "under_fire": true, "modules_damaged": ["engine"],
            "sees": [{ "id": "e2", "m": 300 }, { "id": "e1", "m": 330 }], "nearest_ally_m": 30,
            "objective": { "bearing": "N", "distance_m": 150 }, "current_target": "e2", "current_stance": "engage" }
  },
  "enemies": {
    "e1": { "vehicle": "KV-2", "class": "heavy tank", "human_player": false, "hp": 0.8, "distance_m": 330,
            "bearing": "N", "facing": "side-on", "moving": false, "on_objective": false,
            "seen_by": ["b1", "b2", "b3"], "engaged_by": ["b1"] }
  },
  "objectives": {
    "zone_a": { "kind": "zone", "owner": "theirs", "contested": true, "distance_m": 160, "bearing": "N" }
  }
}
```

`gun` is `ready`, `reloading N s` or `empty`; `under_fire` is a hull that lost hit points since the previous
document; `sees` is the four nearest spotted enemies within 650 m of that bot; distances are rounded to
10 m, bearings are compass words from the bot (its own rows) or from the team centroid (enemies,
objectives, the human ally). The allied view names the human player as `human_ally` (it takes no orders);
the enemy view lists it under `enemies` with `human_player: true`. Objectives: `zone_a…` / `sector_1…`
(zones and Frontline sectors with their holder and contest), `flag_ours` / `flag_theirs`, `ball`,
`goal_theirs`. Bounds (`JEV_LIMITS`): 20 bots, 24 enemies, 8 objectives, 32 KB body.
Larger teams rotate through fair batches (41 bots: 20, 20, 1) while every bot keeps
running its local controller. Health history survives batch rotation; quiet suppression
never skips the remaining batches. If more than 24 enemies are spotted, contacts
nearest the current batch take precedence.

Optional `tactics` describes nearby friendly/known enemy counts, the mission
(carrier, recovery, escort, raid, defense, striker, screen, capture or assault),
available smoke/gun/missile/magazine/suspension/jump systems, airborne/fire/edge
warnings, and the subset of spotted targets with a locally verified firing lane.
The old v1 shape remains valid for clients already open during deployment.

## The questions (built by the proxy, `buildJevQuestions`)

Per bot `bN`:

- `posture_bN` — **Choice** over `hold | push | flank_left | flank_right | retreat | capture | support`, each
  with a one-line rubric ("Close on its target or the nearest enemy at full throttle: the enemy is weak,
  isolated, reloading, or outnumbered there").
- `threat_bN` — legacy clients only. Modern clients compute local danger from damage, health and known support immediately.
- `target_bN` — **Choice** over exactly the enemies that bot `sees` plus `none` (only when it sees one).
- `fire_bN` — **Noul**: fire as soon as the gun is laid, or hold the round (only when the gun is ready and a local firing lane is clear).

Per team, when the mode has objectives: `focus` — **Choice** over the objective ids plus
`fight_where_we_stand`.

Questions reference state rows by backticked path (`` `our_tanks.b1` ``, `` `enemies.e1` ``) as the
TypeSafe guide asks; ids are for code and are never sent to the model in a meaningful form.

## Orders and gating (`jevCommander.ts` → `ai.ts setOrder`)

An answer set is applied when it arrives (the next sim step), per bot, only if:

- it is not **stale** (issued more than `staleAfterS` = 6 s of sim time ago → the whole set is discarded);
- the bot is still **alive** and commanded;
- the hull did not lose more than 35 % of its hit points since the request (**changed**);
- the posture is a known one with **confidence ≥ 0.3** (a seven-way choice spreads probability: a live 7 v 7
  read 0.18–0.48 on most bots); below the bar the posture stays classic, but a confident target still rides a
  **target-only** order (posture `null`: the target claim and the fire discipline, no band, cover or driving
  change); a `capture` with no objective anywhere or a `support` with no living teammate is **unmapped**
  and keeps the classic decision.

The order is `{ posture, targetId, fire, threat, point, untilS }`:

| Order part | From | Effect in the classic brain (all gated on a live order; nothing changes without one) |
| --- | --- | --- |
| `targetId` | `target_bN` choice ≥ 0.4, not `none`, the enemy alive and still spotted | claimed before the classic ranking; no line of sight → the vantage search moves the hull |
| `hold` | posture | hold band × 1.35, cover discipline × 1.25 |
| `push` | posture | hold band × 0.55, `pressUntilS` (the stalemate-push machinery: no reload cover, the outnumbered guard remains active), closes at full throttle beyond the band |
| `flank_left` / `flank_right` | posture | `startFlank` on the named side (left = the bot's left while facing the target) |
| `retreat` | posture | the low-health fallback's own machinery toward the nearest support (or away from the target) |
| `capture` | posture + the `focus` objective (or the bot's own mode objective) | routes to the point; it keeps moving and fights en route; carrier, recovery and ball jobs preserve their live mission destination |
| `support` | posture | balances health, distance and existing support assignments; stops 24 m short of the teammate |
| `fire` | `fire_bN` ≥ 0.7 → `press`, ≤ 0.3 → `hold` | `press` takes every ready lay; `hold` wants an expected hit chance of at least 0.7 |
| `threat` | local danger (legacy: `threat_bN`) | ≥ 2.5 raises the cover discipline × 1.3 |

Modern question sets ask for complementary roles: an armoured anchor holds contact while
one mobile partner changes angle; flag carriers and strikers retain their assignments.
Zone focus is a reinforcement request capped at one third of the commanded batch.
Smoke, roof guns, fall avoidance and jumps remain local reflexes, with the same player
inventory, spotting and physics rules. See [Bot tactics](BOT-TACTICS.md).

A five-second deadline in sim seconds (`requestDeadlineS`) gives up on a stalled request so it cannot strand a
team (a pause or a killcam freeze stops it with the battle; the transport's own 3.5 s wall timeout ends the fetch);
late callbacks are ignored. Nothing in the step reads the wall clock: the latency the stats show is the transport's own
round trip (`elapsedMs`), timed after the step that asked has returned (2026-11-04, round 2 U11: the commander's
stopwatch read `Date.now` inside the step).

**Determinism (2026-11-02).** The answers are the battle's external input, like a second player's keys: when one
arrives is the network's. Every answer's orders are applied at a step boundary and recorded with the sim second they
were applied on (`commander.inputLog`, `JevOrderBatch`); `createJevReplayCommander` applies the same batches on the same
sim seconds with no network, so a Jev battle is reproducible from its seed, its player inputs and that log (the classic
brain needs no log). The log lives for the battle and is dropped with the commander: no product replay re-simulates a
battle (the killcam replays captured poses, `killcamCapture.ts` / `replayPose.ts`) and the player's inputs are not
logged, so a log carried into the battle result would reproduce nothing; the result keeps `jev.stats()`. If a
re-simulating replay is ever built, it carries the seed, the player input log and this log together. The commander's
life is one forward-only phase (active, stopped at the verdict, disposed at the next battle's setup or the Garage
return, whichever comes first), and the page's halt has one owner, `createJevSession` (state `idle` -> `live` ->
`halted`, forward only, the first session-ending reason kept). Every battle edge reads it, and a halt is final for the
page session: that is the out-of-credit rule below, and a lift would also mint a new session id, which resets the
proxy's per-session budget (round 2 U11 / Q5 removed the unused `reset()`; a new page load is a new session). Every order expires at `untilS` = issue + `orderTtlS` (5 s); the classic brain resumes by itself. That is
the fallback for everything: a slow proxy, a failed request (the commander backs off, doubling from one
cadence to 30 s, or what the proxy's `retryAfterMs` asks), an exhausted budget (`requestsPerTeam` = 450 per
battle), a low-confidence answer. The commander keeps a bounded **order log** (64 entries: bot, posture,
target, fire, threat, confidence, applied / reason) and per-team **stats** (requests, answered, failed,
orders applied, discards by reason, tokens, latency, back-off) — `window.__DEBUG.game.jev` in a QA boot.

## The proxy (`api/jev.ts`)

- `POST /api/jev` only; a present, allow-listed `Origin` (the official origins from `src/deploymentPolicy.ts` +
  `COT_ALLOWED_ORIGINS`; the dev wrapper also accepts `http://localhost:*`) — browsers send `Origin` on every
  POST, so a request without one is refused (2026-10-01); CORS headers only for an allowed origin.
- `TYPESAFE_API_KEY` from the environment (production: the server-only Vercel variable; never `VITE_`);
  missing → `503 not_configured` and the commander falls back.
- Body ≤ 32 KB, strict validation (`validateJevRequest`: bounds, resolved references, `pii_field:*`
  refusals for names, addresses, room codes, `x`/`z`/`pos`); unknown fields are dropped.
- Guards, in process memory like the telemetry sink: a per-address token bucket (120 burst, 3/s), a
  per-session bucket (40 burst, 1.5/s), a per-session budget of 12,000 requests (one page load's battle
  series), a global ceiling of 900 requests per minute (TypeSafe publishes 1,200 per key).
- Upstream call with a 2.5 s timeout. Mapping: 401 → `502 upstream_auth`, 422 → `502 upstream_invalid`,
  429 → `429 upstream_rate_limited`, 529 → `503 upstream_overloaded`, timeout → `504 upstream_timeout`,
  network → `502 upstream_unreachable`. A 429/529 starts a **cool-down** (1 s doubling to 30 s) during which
  the proxy answers `503 cooling_down` without calling upstream; a success resets it.
- Reply: `{ v, model, answers, usage: { input_tokens, output_tokens }, latencyMs }`; malformed upstream
  answers are dropped, never forwarded.
- One structured log line per call (`tag: cot-jev`: counts, status, upstream status, latency, tokens,
  the session's request ordinal) — never the key, the session id, an address or the document.

**Out of credit (2026-10-23).** The TypeSafe org's monthly credit is hard-capped: no card and no auto-recharge. It
shares one credit pool and one rate limit with the owner's other keys.
- A 402, or a 401/403/429 whose body names the credit, the balance or the quota, answers
  `503 upstream_out_of_credit`. It then holds every request on that instance for 15 minutes without an upstream call.
- The game ends Jev for the page session on `upstream_out_of_credit`, a TypeSafe `upstream_rate_limited` or
  `session_budget_spent`. The transport halts, the commander issues nothing more, and the next battle of the session
  starts on the classic brain.
- No error is shown. The proxy's own throttles stay a back-off.
- Receipts: `jev.selftest` [4b] and `jevCommander.selftest` [12].

## Cost and latency (measured 2026-09-25, `jev-1.13.0`, `.qa-dev/jev-measure.mjs`)

| Team document | Questions | Input tokens | Output tokens | Latency |
| --- | --- | --- | --- | --- |
| 7 bots, 6 spotted enemies, 3 zones (7 v 7) | 27 | 8,004 | 1,075 | 143–585 ms (typ. ~200) |
| 14 bots, 13 spotted enemies, 3 zones (14 v 14) | 57 | 16,817 | 2,334 | 170–225 ms |

TypeSafe prices Jev at $0.042 per million **input** tokens; output tokens are free. Per request that is
$0.00034 (7 v 7) and $0.00071 (14 v 14). A 15-minute battle at the full cadence (one request per team per
2 s, both teams Jev's, contact the whole time — the worst case; the quiet cadence and the end of the battle
cut it) is 900 requests: **≈ $0.30 for 7 v 7, ≈ $0.64 for 14 v 14**; enemy-only halves it. The
per-battle budget caps a team at 450 requests. The end-to-end production path (real `api/jev.ts` handler
against the live upstream) answered in 126–200 ms with the key nowhere in the reply or the log.

## Played battles (2026-09-25, Verdant Fields, Standard, same seeded roster, idle human in an M1A1 Abrams HC)

Headless real-time battles on the dev proxy (`.qa-dev/jev-battle-probe.mjs`, logs under the lane's
scratchpad `jev/`), 240 s of sim each unless the battle ended first. The human never moved or fired, so
"the player's team" is six bots and a stationary Abrams.

| Battle | Result | Shots ally / enemy | Damage ally / enemy | Kills ally / enemy | Distance driven ally / enemy | Proxy |
| --- | --- | --- | --- | --- | --- | --- |
| Classic vs classic | defeat at 229 s (elimination) | 111 / 128 | 10.1k / 19.8k | 3 / 6 | 4.2 km / 6.7 km | none |
| Jev enemies vs classic allies | running at 240 s, 2 v 6 alive | 84 / 153 | 5.8k / 17.0k | 1 / 5 | 3.7 km / 8.8 km | 116 requests, 116 answered, 0 failed |
| Jev on both sides | victory at 173 s, 7 – 1 | 191 / 58 | 18.8k / 8.7k | 7 / 1 | — | 158 / 158 / 0 |

Jev's enemy team over 240 s: 755 orders applied (187 of them target-only), 196 postures below the bar,
0 stale / dead / changed discards, mean proxy latency 217 ms (max 492), 792k input tokens ≈ $0.033. Every
bot kept acting through all of it (no stall; the classic brain filled every gap) and the classic-only
battle made no proxy call at all. Qualitatively the Jev side reads as a team: it concentrates its target
choice (at the end all seven bots were ordered onto the last BMPT with `press`), sends the damaged Bradley
back (`retreat` at threat 1.8) while the healthy Leopards `push`, drives twice as far as the classic
enemy on the same roster, and loses fewer hulls for the same kills (1 loss for 5 kills by 240 s against
the classic team's 3 losses for 6). `hold` shows up mid-fight on flankers reloading; `flank_*` and
`capture`/`support` were rare on this map and mode (no objectives, open fields) — the objective modes and
the tuning items below are where the next look belongs.

## Dev path

The Vite dev server has no function runtime. `npm run jev:dev` starts `server/jev/main.ts` on
`http://127.0.0.1:8794/api/jev` with the key from the environment (`set -a; source …/typesafe.env; set +a`
in that shell — never a file in the repository); `vite.config.ts` forwards the same-origin `/api/jev` route
to it (`COT_JEV_DEV_URL` to point elsewhere), and `VITE_JEV_URL` overrides the route entirely. With the
proxy down a battle simply plays on the classic brain. `.qa-dev/jev-battle-probe.mjs` (untracked) plays a
real-time headless battle with Jev on or off and records the commander's tallies.

## Privacy

The document never carries a player name, a room code, an address, an entity id or a raw coordinate; the
human player is "the human player"; the session id is an opaque per-page token used only for the proxy's
budget. The proxy logs counts, never content. Nothing about the battle is retained server-side.

## What is left

- **Multiplayer v2**: the commander is transport-independent and `JevBattleView` is an interface — the
  authoritative match (`src/sim/authoritativeMatch.ts`, `server/match`) can step one per team with a
  server-side transport that calls TypeSafe directly; rooms keep the classic brain until then.
- **Tuning**: cadence, thresholds (`minPostureConfidence` 0.3, `minTargetConfidence` 0.4, fire 0.7 / 0.3,
  threat 2.5), the hold-band factors and the question rubrics are all first drafts; evaluate them on
  played battles (the order log tells which postures Jev picks and how often they are refused).
- **Tokens**: the state is now most of the request; a per-bot `sees` of four enemies and 20-bot teams
  are the bounds; a further trim would drop the repeated posture rubric into the state.
