# Product features and technical achievements

This document connects the visible game to the systems that implement it. It is
written for players, contributors, reviewers, and anyone evaluating the project
without requiring them to reconstruct behavior from source files.

Claude of Tanks is a browser-native armored combat game built directly with
Three.js and Vite. It does not embed a commercial game engine, stream a native
application, or use React as a rendering layer. The repository contains the
gameplay simulation, first-party vehicle geometry, generated worlds, multiplayer
stack, authoring tools, test rigs, and public presentation.

## Current product facts

| Area | Current implementation |
| --- | --- |
| Playable fleet | 316 production-visible and 316 local-development first-party procedural vehicles |
| Runtime vehicle provenance | 0 playable vehicles sourced from GLB geometry |
| Battlefields | 33 authored and destructible maps |
| Simulation | Fixed 60 Hz movement and combat rules |
| Presentation | Direct Three.js WebGL rendering with adaptive quality |
| Modes | Regular Battle, Capture the Flag, Zone Control, Turbo Ball, Endless Horde, Frontline Assault (campaign ladder), Gravity Mode, Juggernaut, Infected, Realistic, Gun Game, Drone, AC-130, Air Support and Combined Arms; one ruleset per mode; solo, private and LAN deployment |
| Platforms | Desktop and mobile browsers |
| Authoring | Scene Studio and Tank Gallery surface markup |
| Progression | No currency, experience grind, or tech-tree lock |

The executable provenance check is:

    npm run tank:native:check

At the time of this document update it reports 311 first-party procedural battle
playables in the runtime registry.
The canonical saved-roster report tracks the same 311 playable records.

## Battle rules

Thirteen modes share the armored-combat simulation, each described
by one pure ruleset (`src/sim/matchRuleset.ts`) that the sim, the network
authority, the HUD and the rule cards all read — see `docs/GAME-MODES.md`. Standard
Battle is the unchanged elimination game. Capture the Flag adds flag carry,
drop, return, three-capture scoring, and six-second respawns. Zone Control
scores three capturable sectors until one team reaches 750 points. Turbo Ball
gives both teams super-fast tanks and a physical ball that can be moved by a
hull or a shell; guns, armor, and damage remain active. Endless Horde is
cooperative: escalating bot waves increase in number, durability, and speed,
while deterministic floating repair and ammunition caches become progressively
harder to sustain; every cleared wave repairs the survivors. Frontline Assault is
the campaign sortie: take three trench sectors against escalating counter-attacks
and hold the last one before its clock runs out, across a six-operation ladder
with rising difficulty, per-operation clocks and stars.

Juggernaut lets the host choose to play the boss or hunt it with allies. Infected
converts destroyed survivors into faster infected tanks. Realistic keeps every
tank visible and resolves destruction through crew and ammunition damage rather
than hull HP. Gun Game advances each player through five weapons, with two kills
per stage and progression retained across respawns.

Drone adds a physical quadcopter launched from the player's tank and directly
piloted in first-person with keyboard/mouse or touch controls. The carrier remains
vulnerable while its drone is airborne. AC-130 replaces ground driving with an
automatic orbit and downward scope, using a 30 mm cannon, 152 mm explosive howitzer
and guided missiles. Both flight modes use the shared projectile and damage rules.

The room host selects the rule before ready-up. The choice persists through
the authoritative lobby handoff and rematches. Objective bots pursue live
flags, uncaptured zones, the ball, or the nearest opposing survivor instead of
continuing the Standard Battle opening route. See `docs/GAME-MODES.md`.

## Armored combat

### Center-point gunnery

The center of the screen requests a finite point in the world. The turret and
gun attempt to reach that point while respecting traverse rate, traverse arc,
elevation, depression, damage, and physical aim constraints. The center marker
therefore represents player intent, while the gun marker represents the bore's
current solution.

Shots leave the resolved muzzle transform. They are not cast from the camera.
This preserves the meaningful difference between line of sight and line of
fire, including close-range parallax and a barrel that has not yet completed
its traverse.

Relevant implementation:

- src/sim/ballistics.ts
- src/sim/aimIntent.ts
- src/game/state.ts
- docs/GUNNERY-CAMERA-SPEC.md

### Plate-level armor

Armor is explicit gameplay data rather than a single vehicle-wide defense
number. A hit resolves the actual struck plate and considers:

- plate thickness and slope;
- horizontal and vertical impact angle;
- shell normalization and ricochet rules;
- caliber overmatch;
- kinetic and chemical protection;
- spaced layers and external modules;
- explosive reactive armor;
- distance-dependent penetration where applicable.

The result feeds the shot panel and X-ray killcam. Those interfaces display the
authority's completed calculation; they do not run a second approximation.

Relevant implementation:

- src/sim/armor.ts
- src/sim/ballistics.ts
- src/ui/shotInfo.ts
- src/game/killcam.ts

### Ballistics and ammunition

AP, APCR, APFSDS, HEAT, and HE ammunition have distinct muzzle velocities,
gravity behavior, penetration curves, ricochet rules, and damage behavior.
Reload state, ammunition count, dispersion, movement bloom, and damaged gun or
loader state remain authority-owned.

Every shell slot carries its own finite authored count and can be selected and
fired while rounds remain. Guided missiles are ammunition, not a hidden weapon
mode: on a mixed-weapon vehicle, E selects and visibly latches the ATGM slot
exactly like its numbered slot until another type is chosen. Missile-primary
vehicles fire normally without a redundant E selector and use a standard main-
gun reload. External missile launchers retain independent 2–3 second channels,
so their cooldown neither empties nor blocks an autoloader magazine. Partial
autoloader clips can refill while an auxiliary launcher is selected, and
changing the desired cannon round does not restart a refill already underway.
A guided rack that fires a salvo (the ZTZ-100 prototype's twin HJ-P9 rack, the
Object 695's quad rack) shows the same reticle indicator as an autoloader: the
missiles left in the group, the short intra-salvo cycle, then the rack's reload
filling the shells — a held trigger releases the next missile as soon as the
short cycle ends, and the indicator always says how many remain.
Endless Horde uses these same counts and restores them through battlefield ammo
caches. Bots consume and switch the same authoritative inventories as players.

### Internal damage

Penetration can damage crew and modules inside the target. The simulation
tracks the engine, fuel tanks, ammunition rack, gun, turret ring, optics,
radio, tracks, and crew positions. Module state affects movement, reload,
aiming, spotting, fire, repair, and catastrophic destruction.

The visual damage panel, hit messages, killcam, and final report read the same
module registry and combat state.

See docs/MODULES.md for the detailed state machine.

## Movement and terrain

Claude of Tanks uses a fixed-step tank-specific movement solver rather than a
generic rigid-body vehicle preset. The solver handles engine force, gearing,
steering, braking, handbrake behavior, reverse speed, slope response, terrain
resistance, map bounds, vehicle collision, ramming, and crushable cover.

Terrain support is sampled beneath the running gear. Suspension damping turns
those samples into stable hull height, pitch, and roll instead of snapping the
vehicle to a single terrain normal. The presentation layer then conforms road
wheels and track paths to the solved support. Track links follow the actual
running-gear loop and scroll from measured hull travel.

This separation is important:

- the simulation owns traction, support, collision, and motion;
- the visual owns wheel travel, flexible link placement, dust, and track scroll;
- neither render frame rate nor cosmetic animation changes vehicle authority.

Relevant implementation:

- src/sim/movement.ts
- src/world/terrain.ts
- src/world/collision.ts
- src/vehicles/tankFactory.ts
- tools/track-geometry.selftest.mjs

## Visibility, bots, and battlefield knowledge

Spotting combines view range, concealment, movement and firing penalties,
foliage, line of sight, radio sharing, and the 15 metre bush rule. Multiplayer
snapshots are filtered for the receiving viewer. Hidden enemy coordinates are
not sent to a normal player and then hidden only in the interface.

Bots use the same movement, spotting, ammunition, armor, and damage rules as a
human player. Seeded openings create repeatable test cases without forcing
every public match down one deterministic path. Route planning reads map
traversability, while local avoidance and stall recovery handle traffic,
obstacles, and failed climbs.

Relevant implementation:

- src/sim/spotting.ts
- src/sim/botRoutePlanner.ts
- src/game/ai.ts
- server/authoritativeBots.selftest.mjs

## Thirty-three generated battlefields

The game includes:

1. Verdant Fields
2. Sirocco Wadi
3. Frosthollow
4. Steinburg
5. Saltmere Bay
6. Amberford
7. Tarkhan Steppe
8. Cinder Junction
9. Frontier Basin
10. Nordhavn Fjord
11. Jade River Delta
12. Redrock Divide
13. Monsoon Ridge
14. Glacier Pass
15. Obsidian Caldera
16. Ironworks
17. Ruinspires
18. Suzhou Creek
19. Titan Gorge
20. Skybridge Chasm
21. Tidegate Polders
22. Copper Mesa Mine
23. Kestrel Airfield
24. Sunscar Oasis
25. Whiteout Station
26. Orchard Valley
27. Longleaf Crossing
28. Mangrove Reach
29. Saltwind Narrows
30. Highland Reservoir
31. Olympus Basin — Gravity mode's rust-red impact basin under a galaxy sky, its research station scattered across the floor (2026-09-18)
32. Earthrise Basin — airless lunar craters, research habitats and a huge Earth above the horizon
33. Aegis Crossing — a lush green gorge, huge driveable bridge, surrounding buildings and flanking approaches

Each battlefield combines a generated height field, material program, authored
landmarks, roads, structures, foliage, concealment volumes, collision,
destructibles, sky, lighting, fog, and minimap. Solo and browser-hosted matches use matching collision descriptions.

All 33 maps use the same modern world-quality vocabulary: 28 procedural
structure families, independently destructible huts and camps, persistent
debris, vehicle wreck families and detached remnants, topple interactions,
connected utility networks, loose physical props, terrain attachment, and
narrow collision shapes. The original eight received a deliberate backport
rather than remaining a lower-detail compatibility tier.

Landmarks and ordinary buildings share connected exterior-detail rules:
foundations, courses, corner piers, gutters, drainpipes, awnings, service
conduits, AC/louver clusters, facade bay piers, recessed windows, crossed
mullions, ledges, doors, chimneys, dormers, and roof equipment must touch a
wall, the ground, or a declared supported
fixture. Large structures merge those details into their existing material
batches. Repeated destructible buildings retain one instanced intact pool and
one instanced wreck pool, including collapsed panels and surviving frames.
Stable per-instance tinting breaks up repeated prefab rows and follows the same
building into its packed wreck slot without another material or draw call.
Packed AO/roughness maps and normal maps deepen surfaces without multiplying
geometry, while restrained clearcoat and emissive panes reuse the renderer's
environment and post-processing stack.

Destruction is durable state. A destroyed prop changes collision and is
represented by a revision plus destroyed identifiers so a packet loss,
keyframe, or reconnect cannot restore the obstacle on only one client.

## First-party vehicle fleet

Every selectable vehicle is assembled by the repository's own geometry
pipeline. A vehicle specification provides:

- dimensions, mass, engine output, speed, and gun limits;
- ammunition and reload behavior;
- armor plates, crew, and module volumes;
- concealment and spotting values;
- hull, turret, gun, fittings, running gear, and material metadata;
- nation, tier, labels, markings, and generated interface assets.

The same specification serves the garage, battle authority, bot roster, icon
generator, armor diagrams, module diagrams, loading screen, and renderer.
Public builds ship no 3D model file.

The generated package for each vehicle includes shaded portraits, top and side
silhouettes, armor diagrams, separate module and crew diagrams, and markings. The manifest
stores fingerprints and hashes so stale presentation assets fail verification.

See docs/TANK-ASSET-PIPELINE.md and docs/BUILD-STANDARD.md.

## Ten Garage environments

The vehicle-selection Garage has ten persistent locations rather than one
background swap. Verdant Motor Pool retains its enclosed authored workshop;
Sirocco, Frosthollow, Steinburg, Saltmere, Cinder, Monsoon, Glacier, Redrock,
and Ironworks use bounded Garage-only scene packs derived from the terrain,
structures, materials, trees, skies, and atmosphere of their named
battlefields.

[![Ten current in-engine Garage locations with a varied non-Abrams fleet](../public/media/showcase-r2/process/review-01.webp)](../public/media/showcase-r2/process/review-01.webp)

Every destination keeps the same tank heading and camera composition. The
environment changes around that fixed presentation frame with a custom-colored
platform, connected map structures, a terrain-following approach, biome
horizon, detailed vegetation, two maintenance stations, heavy-lift equipment,
and four real fleet service exhibits. No environment uses tank-shaped proxy
geometry or imports the battlefield update and collision runtime.

Environment switches retain the previous complete scene until the requested
pack is ready, cache no more than two packs, and release Garage-only GPU
resources before battle. Four-angle browser captures, responsive layouts,
structure support and collision audits, transition timing, and repeated-cycle
memory checks enforce the release contract. See the
[Garage environments guide](GARAGE-ENVIRONMENTS.md).

## Camouflage catalog

Every hull's own authored paint is a selectable camouflage (2026-09-20, owner:
"make our tank specific camos into their own camos ... add national color
schemes that are just the monocolor ones"; 2026-09-21: "i want the default camos
of our tanks to be what they were before, but just organized a lot better
especially preventing duplicate camos being stored and them sounding less
generic"). `tools/gen-authored-paint-catalog.mjs` reads each fleet vehicle's
paint recipe and writes `src/vehicles/authoredPaintCatalog.ts` plus the
`camoPattern.paint_*` labels in both i18n catalogs: one `paint_<lead vehicle>`
entry per distinct visible paint — the scheme and its colours, where coats
within one shade (14/255 per channel) are one paint and the scale / patch /
cell knobs never split a paint — skipping recipes that already exist as a named
Signature, Service or national preset (18 entries over 70 hulls). Entries are
named for their nation and pattern, never a vehicle ("US Army Three-Tone
Woodland", "Wehrmacht Bands Desert", "Soviet Plain Olive"; a second paint with
the same words takes a numeral), with a Simplified-Chinese label built from the
same parts. Factory restores each tank's stock appearance, including named
fleet defaults, temperate American exceptions, and era-aware Soviet finishes.
Default collects generic field/design patterns and service colors; country flags
collect named tank liveries, all selectable on any hull. The thirteen national colour schemes (`national_usa` … `national_ua`) are
plain single-colour coats selectable on any hull and what the Garage workshop
exhibits wear. Any hull can wear any other hull's paint identically: the paint
noise stream is keyed by the recipe and pattern id (`camoPatternStreamSeed`),
not by the hull, so switching tanks never reseeds a shared pattern. Carousel and
dossier portraits face left (`tools/portrait-camera.ts`, regenerated through the
unchanged framing gate). Each portrait's azimuth comes from its own card: the
standard view unless the card leaves the fleet envelope there, then the first
azimuth of a fixed ladder whose card fits, turning side-on before head-on (268),
so no tank carries a hand row. A card that cuts its tank at the edge never fits.
The OpenAI, X and Gemini brand camos (2026-09-21, owner: "make the openai x
and gemini camos more sporadic and random then predictably placed") share the
Claude and Claude Spark composition: one hero mark, four mediums on a loosely
jittered 2×2 with alternating weight and a sprinkle of small marks at any angle,
every mark the complete official glyph wrapped across the tile seam
(`src/vehicles/brandCamoPainter.ts`), laid out from the pattern-keyed camo
stream so one seed reads the same on every hull.
One pattern is one tile at one world size (round 35, 2026-09-21, owner: "fix
our camos completely: the look of identical camos looks completely different if
you switch between tanks"). Every hull, turret, gun and painted fitting projects
the camouflage tile at the same box-UV density, `CAMO_UV_REPEATS_PER_M` = 0.5
(`src/vehicles/camoWorldScale.ts`), so one repeat always spans 2 m of armour;
before, each hull used its own authored `visual.camoScale` as the UV density and
the same pattern's blotches differed up to 2.6x between vehicles (2.94 m tiles on
the default hulls, 1.14 m on the densest). `camoScale` is now a property of the
pattern recipe: above the reference it paints proportionally smaller patches, so
the hand-tuned dense fleet paints keep their look, and built-in patterns reset
every morphology knob the way shared presets already did (only Factory,
Signature and nation-relative recipes such as summer/digital differ per
vehicle). The first bake of a pattern paints from the same hull-independent
stream as every repaint (`camoStreamSeed` on the paint request), and the Garage
picker swatch is a crop of the REAL tile — the production painter at 256 px,
the tile's middle 2 m x 0.69 m band at 2:1 — cached per recipe for the session
and drained under a per-frame budget when cold (`src/ui/camoSwatchPainter.ts`;
receipt `src/vehicles/camoWorldScale.selftest.mjs`).

## Multiplayer and persistent rooms

### Three authority arrangements

| Mode | Authority | Delivery |
| --- | --- | --- |
| Solo bots | Local browser, direct composition | No network layer |
| LAN | The elected commander's browser (the match actor in a Worker) | One reliable WebRTC data channel per seat; rooms and signaling from the LAN helper |
| Private room | The elected commander's browser (the match actor in a Worker) | One reliable WebRTC data channel per seat; rooms, signaling and host migration from the Room Durable Object, TURN when needed |

Network clients send control intent, not trusted outcomes. Position, spotting,
hits, damage, reload completion, destructibles, and victory are resolved by
authority.

LAN and private rooms carry each seat's match traffic on one reliable, ordered
WebRTC data channel to the elected host (`match`,
`src/mp/transport/webRtcTransport.ts`): the handshake, live input, viewer-filtered
20 Hz snapshots, combat events and errors. The channel's buffered amount is its
backpressure; snapshots carry acknowledgements, edge redundancy, deltas and
periodic keyframes (docs/MULTIPLAYER-V2.md §13.7).

Remote vehicles use buffered interpolation and bounded extrapolation. The local
vehicle predicts the shared movement code and replays unacknowledged input
after reconciliation.

### Room continuity

A battle result ends the round, not the room. Connected peers remain in the
room, readiness resets, and the next round replaces the match runtime without
recreating the WebRTC relationship. The result screen and lobby show live
play-again readiness.

Closing the result screen returns to the garage while keeping a compact room
status below Battle. A ready player cannot change vehicle, equipment, or team
until they unready. Invite links contain the room code and join through the
normal loading gate.

A copied invitation carries both the room code and the host callsign, producing
a human entry such as “Join Kevin’s Game” from the first loading frame. The
callsign in the URL is presentation metadata only: after joining, signaling
returns the authoritative host identity and the lobby replaces the label. Old
room-code-only links remain valid.

A non-host can reload while the host's room is waiting and reattach with the
stable browser player identity. If the host's browser leaves or reloads, the room
elects another seat, which opens the newest sealed keyframe of every entity,
restores the match from it and hosts on while the peers reconnect
(docs/MULTIPLAYER-V2.md §13.7 "Migration, both sides"; `src/mp/host/migrationState.ts`).

See docs/MULTIPLAYER-V2.md.

A phone can be the controller: the Settings panel shows a QR code, the phone opens `/pad`, and its sticks and
buttons reach the game over WebRTC, with a capped relay as the fallback (docs/PHONE-CONTROLLER.md, `src/pad/`).

Couch play seats up to eight phones on one big screen: the host opens a lobby, each phone scans in to a numbered seat
and drives its own tank. Split (the default, marked Experimental) gives each seat its own pane and HUD
(`src/game/couchPanes.ts`); Shared frames every living seat in one camera. Only the phones drive in a couch battle
(docs/COUCH-MODE.md; `src/app/couchRuntime.ts`, `src/game/couchSeats.ts`, `src/ui/couchLobby.ts`).

## Air support

In Air Support and Combined Arms every crew earns support points (damage, kills, captures, first spots, aircraft
downed and a trickle) and spends them from the strike view (X, then 1-6, then fire) on a recon pass, an artillery
barrage, a strafing run, a precision bomb, a Maverick missile run or an AC-130 orbit, marked up to 700 m away. The
targeted side sees the footprint and a countdown before anything lands. Every aircraft flies its run from the strike's
public record, and any round whose path meets its airframe hits it, as do roof guns and FPV drones flown into it; a
downed aircraft crashes as a large HE burst and leaves a crater and a solid wreck. Every number is
`AIR_SUPPORT_RULES` and `AIR_CRASH_RULES` (`src/sim/matchRuleset.ts`); the ledger and strikes are `src/sim/airSupport.ts`,
the call is `src/game/strikeOrder.ts`, the HUD is `src/ui/airSupportHud.ts`.

## Replays

Every solo battle records its setup and the player's inputs on each step (`src/game/replay/replayRecorder.ts`), not
video; the viewer re-simulates it. The last 20 stay in IndexedDB (`replayStore.ts`), opened from the end screen or the
Garage's Record › Replays tab, or as a downloaded `.cotreplay` file. The viewer uses Watch mode's cameras with a
timeline of marks, five speeds, frame steps and 5 s jumps (`replayPlayback.ts`), and Export video renders an MP4 at
720p or 1080p, 30 or 60 fps, without sound (`replayFilm.ts`). Online, Watch and couch battles are not recorded
(docs/REPLAY.md).

## Results and combat presentation

The after-action report is organized around combat rather than an artificial
economy. It reports outcome, survival, damage, kills, assists, blocked damage,
spotting contribution, shot efficiency, team results, and rematch readiness.

One-shot combat and destruction events use reliable delivery independently
from replaceable snapshots. Critical state is applied immediately. Expensive
cosmetic work such as smoke, sparks, debris, and multi-vehicle destruction
bursts is admitted through a bounded presentation queue so one network frame
cannot monopolize rendering.

The X-ray killcam reconstructs the resolved shot path, struck armor, effective
protection, penetration result, damaged internals, and destruction cause.

## Graphics, drivers, and high-refresh presentation

The renderer identifies device, browser, WebGL, GPU, and driver capabilities
before selecting a quality contract. That contract governs pixel density,
render scale, texture and shadow budgets, vegetation, particles, transparent
depth work, anti-aliasing, post-processing, and shader prewarm. Black-frame and
context-loss recovery can rebuild presentation state without changing combat
authority.

Four quality-scaled cascaded shadow maps use stable texel anchoring and
articulation-aware tank shadow hulls. Output grading and anti-aliasing share a
fused presentation path, while repeated world objects, particles, and temporary
vectors use batched, pooled, or reused storage to limit draw calls and garbage
collection. The game can render above the 60 Hz simulation rate with interpolated
presentation; the current certified desktop path reaches 120 FPS. This is a
measured path, not a promise for every browser, resolution, thermal state, GPU,
or driver.

The diagnostics surface exposes FPS, ping, frame timing, draw calls, triangles,
memory, quality state, render scale, post path, GPU/driver identity, and network
telemetry. The compact FPS/ping readout remains available during normal play.

See docs/PERFORMANCE.md and src/engine/SKILL.md.

## Desktop, mobile, and accessibility

Desktop controls are remappable. Hold `Caps Lock` (or secondary `Left Alt`,
controller `RB`) to preserve the current turret rotation and gun elevation
while freely moving the live sight; release lets the gun catch up. `Shift`
toggles sniper mode; configurable `RMB` behavior provides
hold-to-aim, toggle-aim, or a second free-look binding, and wheel-in can enter
the scope. Mobile receives a dedicated touch layout with movement
joystick, swipe aim, pinch-to-scope, dynamic fire controls, safe-area handling,
and mobile aim assistance.

**Settings → Gameplay → Isometric view** switches to an angled overhead battle
camera. It follows the tank at the center of the screen, keeps a stable compass
orientation while aiming, widens its framing at speed, and raises the viewing
angle to clear terrain and buildings. Mouse movement, touch swipes and the
controller's right stick move the aiming reticle. The mouse wheel adjusts the
overhead distance within safe limits; Shift, the configured aim button, or the
mobile Scope button/pinch still enters sniper view. Leaving the scope returns
to the overhead camera. The preference is saved, applies immediately to the
player camera in solo and multiplayer, and leaves spectator/replay cameras
under their existing controls. Turning it off restores the chase camera.
This is a perspective overhead presentation; spotting, weapon reach, gun
limits, cover and server-authoritative combat remain unchanged.

ERA, external armor, missile launchers, working roof guns and smoke launchers
remain rendered at combat distances on desktop and mobile. Cosmetic distance
detail still reduces decorative fittings and running-gear trim; it cannot hide
combat equipment or restore spent ERA. Equipment articulation and damage keep
their original owners.

The quality system changes rendering cost rather than combat rules. Resolution,
shadows, post effects, vegetation, texture sizes, particle budgets, and
background work adapt independently. Smaller layouts reduce nonessential
labels and penetration diagrams while preserving core controls and state.

See docs/PERFORMANCE.md.

## Built-in production tools

### Scene Studio

Scene Studio is a production mode inside the game. It can place current roster
vehicles on any map, settle them through the terrain support solve, pose hulls,
turrets, and guns within physical limits, apply camouflage and damage, trigger
real effects, freeze a deterministic timeline, and capture through the
production renderer.

The current public field archive combines 50 new checked-in Studio scenes with
11 deterministic game/interface states. Its manifest records titles, maps,
features, actors, effects, and capture provenance. The landing page, field
manual, Gallery, and Studio all render the same filterable archive component.
No generative or substituted vehicle imagery is used.

See docs/STUDIO.md.

### Tank Gallery markup

The Tank Gallery includes authoring and review tools beside every vehicle
dossier. Its Markup layer loads only first-party procedural vehicles, provides
repeatable camera and articulation views, and records exact mesh triangles,
transforms, bounds, centroids, and requested changes in portable JSON with a
matching PNG.

See docs/GALLERY.md.

## Public visual archive

`public/media/site50-r14/archive.json` is the contract for the current archive
(since 2026-10-12): the fifty frames, then the key moment and close portrait of
each of the site fifty's takes, all rendered at 4K in the game engine. Its
`manifest.json` records every published file with its source delivery, bytes
and sha256, and five 2400×540 contact sheets of the fifty frames preserve the
review pass. Each take's scene is checked-in code
(`tools/media-r5/site50-shots/`), so the archive stays reproducible and cannot
drift away from the game. The previous 88-frame showcase-r1 archive is retired
(docs/SHOWCASE-LIBRARY.md).

## Verification as a product feature

The repository includes executable checks for the claims above:

| Claim | Primary verification |
| --- | --- |
| Movement, combat, bots, rooms, UI, services | npm test |
| Three real browsers over WebRTC through the room service | npm run test:net:v2:p2p |
| First-party playable provenance | npm run tank:native:check |
| Vehicle assets and fingerprints | npm run tank:assets:check |
| Fleet geometry ledger | npm run tank:geometry:check |
| Public artifact and model-file strip | npm run build |
| Private tooling artifact | npm run build:private |
| Cold-load behavior | npm run perf:cold |
| Development performance trace | npm run perf:dev |

The detailed verification map is in docs/DEVELOPMENT.md. The dated
conversation-to-practice synthesis, with fresh renderer captures and commit
evidence, is summarized in docs/TECHNICAL-OVERVIEW.md and the architecture
decision records.

## Vehicle lighting and current manual references

Every playable vehicle registers actual driving-light apertures.
The auxiliary inventory is generated from the complete model, including inherited
variants, so the Lights control follows working fittings rather than a name list.
Blackout/service markers do not claim a driving-beam slot, and shared optics and
armor stay dark. The Namer IFV and Revolution Prototype have paired bow fixtures;
other restored families use their existing authored lenses.

Driving beams use intensity 1,200 and a 75 m falloff cutoff, up from 80 and 42 m.
This is the renderer's light input and cutoff, not a guaranteed visibility range.
Desktop retains four spotlights and two world lights; mobile retains two and one.
Lenses can glow outside the pooled beam budget. Off, destruction, visibility and
Garage return continue to remove the appropriate contribution.

The public manual has searchable source-derived vehicle statistics, a 33-map
atlas using the approved pictures, and seven mode-default cards. Generated data
lives in `src/docs/reference.generated.json`; refresh it with
`node tools/generate-manual-reference.mjs` after changing specs, capabilities,
maps or rules. Public HTML now lives in `site/`, with unchanged deployed URLs.
