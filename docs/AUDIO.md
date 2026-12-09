# Audio: the sound engine and how its sounds were made

Claude of Tanks' sound is a sample-driven engine (`src/audio/`) playing
first-party sound effects and crew radio packs that were generated
offline with ElevenLabs and then measured, selected and mastered by the tools
in `tools/audio/`. Nothing calls ElevenLabs at runtime: only the mastered
WebM/Opus files and two generated manifests ship.

This document covers the runtime design, the generation pipeline end to end,
the feedback rounds that shaped it, and how to change or extend it. Module
contracts are summarised in [ARCHITECTURE.md §3.9](ARCHITECTURE.md); provenance
and the voice cast are in [ATTRIBUTION.md](ATTRIBUTION.md#audio-publicaudio--generated-for-this-project-with-elevenlabs-no-sampled-third-party-recordings).

## What ships

| Payload | Where | Size | Loaded |
|---|---|---|---|
| 566 sound-effect assets, 1065 variant files | `public/audio/sfx/<group>/<id>_<n>.webm` | 28.1 MB | per battle: the battle set at the battle phase edge, the aircraft set on first sight of an aircraft, everything else on first use |
| 38 crew radio packs (17 national, 21 for languages with no country in the game) × 198 lines × 1–4 takes | `public/audio/voice/<lang>/<line>_<n>.webm` | 2.69–3.66 MB per language (122.53 MB in all) | only the crew's pack, one at a time: switching crews releases the pack left (every pack carries every line; nothing stands in for a missing take) |
| SFX manifest | `src/audio/sfxManifest.generated.ts` | | bundled in the lazy audio chunk |
| Voice manifest | `src/audio/voiceManifest.generated.ts` | | bundled in the lazy audio chunk |

Every sound is one of these recordings (2026-10-03). Nothing is synthesized:
no oscillator, rendered buffer or noise burst is ever heard, and a cue whose
asset is still decoding, or that the browser cannot decode (Safari before 17.4
has no WebM/Opus), is silent rather than replaced by a stand-in.
`soundAssets.selftest.mjs` fails on any `createOscillator` in `src/audio/` or
the HUD. The only generated signal left is the reverb's impulse response,
which is never heard on its own.

## Runtime

### Boot and loading

`src/audio/lazyAudio.ts` keeps the engine out of the boot bundle. The
AudioContext is created in the first user gesture; until then every call is a
no-op, so headless captures never touch audio hardware. The first click or key
press anywhere also loads the engine, so the garage's hangar and its controls
are heard before any battle (until 2026-10-02 the engine waited for the Battle
button, and the garage was silent on a first visit). The engine
(`audioEngine.ts`, a 160 kB / 52 kB gzipped lazy chunk including the manifests)
arrives after the first paint.

`assetLibrary.ts` reads the manifest, probes WebM/Opus decode with a 650-byte
embedded file, and decodes each asset on an `OfflineAudioContext` at the rate
the build chose (24 kHz for assets with almost no energy above 12 kHz, else
48 kHz; mobile caps everything at 24 kHz and keeps one variant per asset).
Crew packs decode on their own lane so the first radio call never waits behind
a battle's worth of sound effects, at 16 kHz on every tier: every take plays
through the radio's 3.4 kHz band and a speaker rolling off from 4.6 kHz, so
nothing above 8 kHz is ever heard (a 371-take pack is about 40 MB decoded, 60 at
24 kHz). iOS Safari keeps the rate (QA iPhone 16 simulator, iOS 26.5, 2026-11-04):
the Russian pack decodes to 41.9 MB and the largest, Ukrainian, to 45.8 MB, apart
from the 96 MB mobile cap on sound effects; at the context's 48 kHz it would be
137. Sound effects share six decode slots in two
lanes: the front lane is served first, and an asset joins it when it is loaded
`{ front: true }` or the first time something asks to play it before it has
decoded (a rig's loop, an ambience bed, a report), so a sound wanted now never
waits behind banks queued for later.

At every battle phase edge, and when it is adopted after that edge has passed, the engine warms and **pins** its battle set: every
weapon report bank, the combat, occupied-hull, interface and mode sets, the
map's scene, running gear, and the roster's powertrains (the solo loader also
awaits this, bounded to 3.5 s, before the reveal; a network round passes its
lobby roster as it starts loading, and every later warm of the battle keeps the
roster it was given). Its **presence set** decodes first, in the front lane:
each powertrain's start-up and idle, then the one-shots due at a moment of the
count (its tick, the mode's opener, the hatch and the horn; 2026-11-03: behind
every loop an AC-130 battle decoded its opener 56th and its tick 79th of 85
files), then the map's beds, the running gear, the other engine bands, every
loop a rig can start and the aircraft modes' set, so the countdown is heard from its first
frame (on Verdant with six tanks: 44 assets, 45 files, 2.1 MB of the about 670
files a cold entry queues; our idle used to decode 638th, now 7th). Each roster
hull's powertrain is resolved from its whole spec (`getVehicleSpec`, the
fleet's `getSpec`), as its rig will be: a family turns on role and weight too,
and by id alone every IFV warmed another family's bank
(`presenceFamilies.selftest.mjs` checks all 220 vehicles). Pinned
assets and live loops
are never evicted; the decoded budget (200 MB desktop, 96 MB mobile) only caps
the unpinned extras. One battle's working set is about 120–140 MB decoded on
desktop and 65–80 MB on mobile.

### Placing a sound: the voice pool

Every sample plays through `voicePool.ts`, which applies the asset's cue
profile from `soundCues.ts` (per manifest group, with per-asset overrides):

- **Space**: `world` (positioned), `hull` (attached to the occupied tank) or
  `flat` (interface, radio, beds).
- **Distance law**: `distanceAttenuationDb(distance, refM, rolloff)` plus 6 dB/km
  of excess loss. Gunfire, impacts and explosions use a compressed game-mix
  curve (weapons: reference 35 m, rolloff 0.55, so a cannon at 100 m is 5 dB
  down instead of 19, and at 400 m 12 dB instead of 33). Small clutter is
  short-ranged: props 260 m, other hulls' brakes, gears and suspension
  140–150 m, bullet impacts 120–180 m.
- **Air and terrain**: an ISO 9613 air-absorption lowpass, terrain occlusion
  from seven height samples on the line of sight (up to 9 dB and a strong
  lowpass), speed-of-sound delay beyond 18 m (Earth 343 m/s, Mars 240 m/s and
  14 dB thinner; vacuum on the Moon).
- **Own hits**: a round fired by the listener's tank (the occupied one, or the
  one being watched) is heard landing under `OWN_HIT_FOCUS`: three times the
  cue's reference distance, rolloff at most 0.55, at least 2.6 km of range and
  no HDR culling. It still arrives at the speed of sound, darkened by the air,
  from the target's bearing.
- **HDR window**: the loudest recent event sets the window top (instant attack,
  12 dB/s release). A new voice more than 18 dB below it is trimmed by half the
  excess (at most 12 dB); one more than 50 dB below is not started. The loudest
  sound always plays in full.
- **Budgets**: 32 voices on desktop, 16 on mobile, with per-asset instance caps
  and re-trigger cooldowns. When the budget is full the lowest-priority
  one-shot is stolen; loops (beds, fires) are never stolen.

### The mix

`mixer.ts` builds this graph (levels in `mixPolicy.ts`):

```
weapons, impacts, environment, vehicles ─→ world sum → snapshot lowpass/level → voice duck ─┐
own (hull engine, mechanisms), ownCombat (hull gun, interior hits) → snapshot lowpass/level ─┤
interior, cinematic, ambience (ducked under radio) ───────────────────────────────────────────┼→ body → concussion → ┐
ui, music, voice, alarm ──────────────────────────────────────────────────────────────────────────────────────────────┴→ glue → limiter → soft clip → master
```

- Gunfire and our own tank lead. Weapons (1.5) and the occupied hull's gun
  (1.6) carry a +3 dB low shelf at 110 Hz and impacts (1.3) +4 dB; our own
  engine and running gear (0.36) and the loading and turret machinery inside
  it (0.95) sit above other tanks' engines (0.31); ambience (0.18, beds
  mastered at −21 LUFS and high-passed at 90 Hz on the bus) and the interface
  (0.6, with a high-shelf cut) sit underneath. The crew radio (0.24) is heard
  over the battle: while a line plays the beds drop 10 dB and the world 4. A
  gun's echo tail sits 12 dB under its report (14 under our own), its distant
  bank 3 dB under in the crossfade, and its punch 6 dB under a cannon's
  report, 16 under an autocannon's and 19 under a machine gun's.
- The levels are measured on the master by `tools/audio-mix-balance.mjs`. Its
  first run, on deploy 169's louder engine and ambience (0.8 and 0.65), put
  the idle battle bed at −22 dBFS with a cannon at 15 m only 11.6 dB above it.
  The bed was 79 % below 200 Hz: loudness-normalised (K-weighted) beds carry
  far more rumble than they sound like, and the near cannon cannot get louder
  (the glue compressor and soft clip hold its short-term level near −10
  dBFS). Four runs later — the ambience bus high-pass, idling engines quieter
  than loaded ones, cannons keeping their close report to about 150 m, and
  the trims of the time — the bed was −27.7 dBFS, a cannon stood 17.9, 11.1
  and 7.9 dB above it at 15, 150 and 400 m, and the radio 8.4 dB under a near
  cannon.
- Then the guns became cracks (2026-10-02/03), and six more measurements
  rebuilt the mix around them. A crack is judged on its loudest 100 ms (a
  400 ms window rewards a long boom), its peak and its decay, from its arrival
  over the bed. A near crack is bounded by the master's ceiling, and its
  100 ms sits its crest (about 11 dB) under that peak, so more gun level only
  squashes it: each louder step took a near cannon's decay (its loudest 50 ms
  in the first 100 ms against 250–700 ms) from 7.1 dB to 1.5 dB, because the
  limiter flattened the crack while the echo tail, unchanged while the reports
  became peak-mastered and about 8 dB lower in loudness, passed under its
  threshold at nearly the shot's level: half a second within 2–9 dB of the
  peak is a blast. The tails came down 10 dB, the blast 4, the gun shelves 3,
  the limiter learned to release slowly, the cannon reports were re-shaped to
  decay a third faster, and the guns came back down until the limiter only
  trims the top of a near crack (the probe reads its gain reduction), with
  the bed about 4 dB lower to keep them dominant. Gates: a near
  cannon 12 dB over the bed on its loudest 100 ms with its crack peaking at
  least 22 dB over it and decaying at least 8 dB (until the booms of
  2026-11-04); 10 and 4 dB at 150 and
  400 m; our own gun 14 dB with a 22 dB crack; at most 40 samples at the soft
  clip's knee; the radio 6 dB under a near cannon. The final measurement (d52e45620): the bed −32.0 dBFS; a near cannon 13.6 dB over it on its loudest 100 ms, its crack peaking 24.1 dB over it and decaying 10.6 dB, held down 2.3 dB by the limiter with nothing at the clip's knee; 10.7 and 6.2 dB at 150 and 400 m; our own gun 17.2 dB with a 28.0 dB crack (3.3 dB of limiting); the radio 7.4 dB under a near cannon; the garage −31.3 dBFS.
- The glue compressor has a 12 ms attack and 2.5:1 ratio so cannon transients
  reach the limiter after it (−2.6 dBFS, 20:1, 2 ms attack, 250 ms release):
  the compressor's built-in look-ahead lets it take a crack's peak down
  smoothly, and the tanh soft clip behind it is only the last resort. A Web
  Audio compressor adds its own makeup gain ((1 / curve(0 dBFS))^0.6, +1.5 dB
  here) that cannot be switched off; a trim after the limiter takes it back
  out, or the limiter would raise everything, the bed included. Before the
  limiter the cracking guns rode the clip (a near cannon put 111 samples at
  its knee, our own gun 254), which squares a crack off into old-film grit.
- Settings channels from the Sound tab (`cot.settings.v1`, live via
  `ui:volumes`) scale the buses: master, engine, gunfire (combat), ambience,
  interface, voice. The occupied gun answers to the gunfire slider.
- Snapshots: battle, scoped (the occupied gun and engine move to an
  interior/headset spectrum, the world dulls), paused, kill-cam (live world
  ducked, cinematic bus up), spectating, garage. Pause and kill-cam end with the
  battle.
- Concussion: a heavy round through the occupied hull, or an HE burst or
  vehicle explosion within a bore-scaled radius (9 m per 100 mm, at most 16 m),
  muffles the mix and recovers over 4.5 s, with tinnitus on the strongest. The
  crew's own gun never triggers it, and a settings toggle turns it off.

### Vehicles

`vehicleAudioProfiles.ts` resolves each spec to a powertrain family —
`turbine_agt` (Abrams), `turbine_gtd` (T-80), `diesel_v12_soviet`,
`diesel_two_stroke` (Chieftain/T-64/Type 74/Type 90 lineage), `diesel_v12_modern`
(the MTU 873/883 class: Leopard 2, Merkava 4, Challenger 2/3, K2),
`diesel_v12_coldwar` (Leopard 1, AMX-30, Challenger 1: the cold-war Western
diesels, 2026-11-03), `diesel_aircooled` (M48/M60/Magach/Merkava 1–3),
`diesel_ifv`, `gasoline_v12` (Centurion, Strv 81, E-100) — plus modifiers
(turbo whistle, turbine auxiliaries, hybrid-electric drive, turret drive type,
loader kind, mass class).

`vehicleAudioModel.ts` turns speed, throttle, slope and module health into RPM,
load and gear. Manual and automatic gearboxes shift near the governor and hold
0.6–1.1 s between shifts, with a downshift band well below the lower gear's top
so a tank crawling at a shift point never hunts; turbines spool instead of
shifting. It also derives track speed (with yaw scrub), braking, skids,
landings, bumps, stalls and restarts.

`vehicleRig.ts` plays the result: idle/low/mid/high engine bands crossfaded and
pitched by RPM (an idling engine at about a third of its full-load level),
start and wind-down, light/heavy track sets per surface (earth,
hard, mud, sand, snow; water runs the mud set under a wading loop) at slow/fast
speed, squeal, skid and damaged-engine knock loops, and shift, brake,
suspension and stall one-shots. Its tables choose by what the hull is and what
it is on (2026-11-03): `RUNNING_SURFACE` (a pivot screeches as steel only on
hard ground and ploughs `track_scrub_soft_loop` on soft ground), `SHIFT_SOUND`
(a manual box's clunk, an automatic's hydraulic shift, no shift for a
turbine), `SUSPENSION_SOUND` (a light hull's bump and landing), and
`TURRET_DRIVE_SOUND` (an electric and a hydraulic drive start and stop as
themselves). Every hull splashes into water (a ford's splash, a plunge when fast
or deep) and drains as it climbs out (`WATER_SOUND`, with waterline hysteresis).
A carriageway is hard ground only where it is paved (`surfaceAt` reads the
terrain's `getRoadPaveAt`, as the street grit does): the dirt roads of most
maps are earth. The occupied hull adds turret drive, elevation
servo, cabin hum and rattle. Remote rigs use levels of detail: own, near
(within 140–165 m, five on desktop) and far (to 900–1000 m, eight). A rig's
range hysteresis never makes a nearby tank read as our own: until 2026-10-02 an
existing rig within 25 m was promoted to the own perspective (full level,
centred, with the cabin extras).

### Weapons

`weaponAudio.ts` keys every weapon by its bore class and ammunition
construction (gun-reports-269, 2026-11-03): one table, `WEAPON_ROWS`, of 27
rows from the rifle and heavy machine guns through the 20–50 mm autocannons,
the 76, 84, 90, 100 and 105 mm unitary-brass guns, the BMP-3's low-pressure
2A70, the combustible-case 120 and 130 mm smoothbores, the L11/L30 rifled
120 mm with its bagged charges, the two-piece 125 mm, the KV-2's 152 mm
howitzer and the M81-family 152 mm gun-launchers, the L9 demolition gun and the
E-100's 17 cm, the TOS-1A's rockets, every guided round, and the AC-130's three
guns. A weapon's key comes from its vehicle's own spec (`weaponMounts`): the
gun's bore, and the construction its rounds imply (a guided or rocket round, a
belt below 61 mm, British L-series ammunition on a BL gun, a 152 mm that also
fires a gun-launched missile, the Soviet-pattern 125 mm, a combustible case
from 115 mm, a separate cased charge from 146 mm, a unitary brass case below).
The gun decides the report, never the round's damage calibre: a Centurion 3's
20-pounder fires rounds the damage model sizes at 120 mm and is heard as an
84 mm gun. Each mount of a gun is its own (the BMP-3's 30 mm, its 2A70 and the
Arkan fired through it; a Bradley's 25 mm and its TOW), and a shot picks its
mount by the round it names.

`tools/audio/weapon-census.mjs` walks the fleet, the Gun Game ladder and the
AC-130 and writes `weaponCensus.generated.ts` (the key union `FLEET_ROWS` must
cover, so a new weapon fails typecheck until it has a row; each autoloaded main
gun's loader make and the ready-rack doors, from
`vehicles/internalLayoutRegistry.ts`) and the census by key and by vehicle in
[`audio-generation/weapon-census.md`](audio-generation/weapon-census.md);
`weaponCensus.selftest.mjs` fails when either no longer matches the fleet.

Each row names four reports: the close report 30 m beside the gun, the crew's
own from the open hatch, the closed turret's close-miked at the loader's
station (heard in the sight), and the distant boom, crossfaded by range (a
cannon keeps its close report to about 150 m). A row also carries its muzzle:
with nothing on it the blast is loudest ahead of the gun (+1.5 dB in front,
−1 behind, the punch under the report turning with it), a muzzle brake throws it sideways and back (a double-baffle
brake +2.5 dB beside the gun), which our own report hears only as the brake's
blast thrown back at the hatch. A gun tail matched to the map (open, forest,
urban, mountain) follows every report, once per 0.22 s beat for a machine-gun
burst. Our own roof gun or autocannon in the sight is heard only through its
closed turret; our own cannon keeps its hatch report under the closed turret's,
with the breech's recoil and run-out (`gun_recoil_mech`) under it. The battle
warm decodes the close and distant reports of the roster's mounts (and of the
roof stations' machine guns and 30 mm cannons; every row when the roster is
unknown or in the Gun Game); our own reports and our loader's machinery load
and are pinned once our hull is known.

A gun is heard by its fire-rate regime (release 276; `fireRegime` in `src/game/shotCadence.ts`), keyed on its real
cadence (the spec's intra-clip cycle or round reload, else the gap between its rounds) and on `autoloader.rotary`:
- under 8 rounds a second: each round its own report, variants round-robin and pitch jittered, as before;
- 8 to 20 a second (machine guns, fast autocannons): a short crack each round over a held body (the map's echo bank in
  grains, swelling in over the burst's first rounds), then one echo from the release;
- 20 a second and up (every air-defence cannon at the floor) or any rotary gun (the M163's Vulcan, the M6's GAU-12): no
  round is heard on its own. The burst is a roar of the GAU-8 recordings' steady section in overlapping grains
  (`ROAR` in `weaponAudio.ts`), pitched to the gun's rate; near it the tearing close bank plus a rotary gun's drive
  whine (spun up at the first round, down after the release), far a darkened low rumble; one echo from the release.
`burstRound` in `audioEngine.ts` holds each burst and releases it once no round has come for 2.5 cycles; remote layers
arrive by distance at the speed of sound, so tracers lead the sound. The muzzle flash, the camera kick and the phone keep
the shared cadence (`SHOT_CADENCE_WINDOW_S`), and a burst's hull strikes on one target still come once each 0.1 s. A round
with no simulation clock (a replay's, the Studio's) plays round by round (`shotCadence.selftest`).

State toggles settle on their final state (`src/audio/toggleSettle.ts`): the scope, the tank sight's zoom steps (a soft
`zoom_step`), auto-aim, the lights and the roof gun sound once their state has held 120 ms, and not at all if it ends
where it started (`toggleSettle.selftest`). Continuous one-shots keep their cooldowns.
The same audit (the lane's evidence `AUDIT.md`) bounded the other bursts the engine heard: a fast gun's rounds on the
world strike once each 0.1 s per shooter (an airstrike's strafe in full); a held empty trigger clicks once a press; a
fast gun's hit calls keep their queued moment instead of waiting for the burst to pause (crewRadio `burst`); a hull
going straight back to the ground it just left within 0.4 s keeps its track loops; one prop break reported twice in a
frame plays once; and a hull's landings come at most every 0.3 s.
A damaged turret ring grinds as one held loop while the turret slews on it (release 273): faded in at the slew's edge,
held through a servo's flicker, faded out 0.12 s after the slew stops, the ring is repaired or our hull is destroyed
(`turretRingGrind.selftest`); a 0.6 s cut of the loop used to restart every 0.2 s, each start a click.

A gun report is a crack: the close reports were regenerated on 2026-10-02 and
measure 13–22 dB of crest, their loudest millisecond 4–41 ms after the onset
and at most 22 % of their body below 100 Hz (see Sound effects below). Under
each one, within the close range, plays the punch of the muzzle blast: a
recorded slam of air with the air rushing back behind it (`blast_punch_light`
under machine guns, `blast_punch_medium` under autocannons,
`blast_punch_heavy` under guns), pitched lower as the bore grows and cut after
0.22, 0.32 and 0.5 s so it weights the attack without blurring the decay. It
sits 6 dB under a cannon's report, 16 under an autocannon's and 19 under a
machine gun's (2 dB higher for our own gun); air absorption leaves only a
thud at range. Until 2026-10-03 the punch was rendered (a Friedlander pressure
pulse per bore); before that a synthesized sine sweep from about 78 to 26 Hz
sat under every cannon within 700 m, and 0.5–0.8 s of falling sine is a
trailer boom that made gunfire read as explosions. HE bursts, vehicle
explosions and penetrations of the occupied hull carry their weight in
recorded, low-passed layers (`blast_sub`, `hull_thud_sub`). Shell flybys and
near-miss cracks are timed from the shell's closest approach and muzzle
velocity.

### Your own tank: loading and machinery

Reloads play the loader's choreography (`resolveReloadCuePlan`) at the matching
reload progress, close-miked in the turret on the interior bus. What the breech
gives up comes from the round's construction, the new round going in from the
loader's make; every cue is anchored in seconds to the cycle's start or end,
stretched by the round's heft (a 90 mm round ×0.8, a 50 kg 152 mm projectile
×1.45), so the breech always closes just before the gun is ready however long
the authoritative reload, and a heavier round's work takes longer.

| Construction | What the breech gives up |
|---|---|
| Unitary brass (76–105 mm) | the case is thrown out and clangs on the floor, weighed by its bore (a 90 mm's light ring, a 100 mm's lacquered steel, a 105 mm's) |
| Combustible case (120, 130 mm) | only the stub drops out |
| Two-piece (125 mm) | the steel stub: out through the turret's rear hatch on the AZ carousel, back into its tray on the MZ basket |
| Separate, bagged (L11/L30 120 mm, L9 165 mm) | the vent tube flicks out; projectile, then the bag charge (the L9's rides in its base), the breech, a fresh vent tube |
| Separate, cased (152 mm howitzer, 17 cm) | the huge case is pulled out; the projectile is hefted and rammed with a staff, then the cased charge, the heavy breech swung shut |
| Caseless (152 mm gun-launchers) | the closed-breech scavenger blows the bore clear |

| Loader | The new round |
|---|---|
| Manual | the breech drops open, the ready-rack door opens (the bustle and protected racks only), a round comes out, the door shuts, the round is rammed home, the breech closes |
| AZ carousel (T-72, T-90, Type 96/99) | the carousel turns, the cassette lifts, the chain rammer drives the projectile and then the charge, the breech closes |
| MZ basket (T-64, T-80, T-84) | the conveyor basket turns, the cassette lifts, two rams, the breech closes |
| T-14 carousel | the AZ cycle under the unmanned turret |
| Bustle (Leclerc, Type 90/10, K2, KF51, M1A3) | the next round indexes, the rammer, the breech closes; a magazine refill hands each round in and pushes it into its cell |
| Strv 103 | the case is thrown out of the hull's rear, the next round drops from the hull magazine, the ram, the breech closes |
| BMP-3 2A70 | the autoloader turns and rams; a 9M117 is loaded by hand |
| Roof launcher | the hatch, the canister out of stowage, into the tube, the launcher up, the latch |
| TOS-1A | the reloading crane lowers rockets into the tubes |
| AC-130 | the howitzer's breech drops open, a round is hefted and rammed, the breech closes; a pylon missile arms with its relay |

The round going home is a stroke (reload-sfx-275): the round slides along the
tray into the chamber, the loader's fist or the rammer pushes under it, and a
semi-automatic block slams up on the seat (shhk, clank) in the 60–120 ms after
it. Nothing in a stroke is looked up per tank: `roundHandling` estimates the
round's length and mass from its bore and construction (a 76 mm round 0.68 m
and 7 kg, a 105 mm 0.95 m and 18 kg, a 125 mm projectile 0.68 m with its
charge apart, a 152 mm projectile 44 kg), and `slideOf` turns them into the
slide: its pitch by the bore, its cutoff by the bore and the skin (brass
brightest, lacquered steel, the bare projectile's band, a combustible case's
felt and card darkest), its length the round's travel at the loader's speed (an
arm slows with the mass, a chain rammer snaps a round home at 3 m/s, a bustle
rammer pushes at 2.5), its weight by the mass. Every slide is cut from one long
recording of a case scraping along a tray (`charge_case_load`), so no new
asset ships. A two-piece round is two strokes, the projectile then its charge,
the block rising on the charge; a screw breech (the bagged and cased heavy
guns) is swung shut by hand after the charge, and a cased charge's push is its
own scrape, played whole to its seat. Only our own crew's reloads sound (the
owner, 2026-11-22).

An autocannon's or machine gun's per-shot cycle is its own action, heard with
the shot (`ac_feed`); selecting another round on a dual-feed autocannon
switches belts with a solenoid clack, on an autoloader turns the carousel or
basket, on a bustle loader indexes it. A box run dry (a magazine reload over
1.2 s) is a new box latched into the feed and the first round charged, pitched
by the bore. The simulation never reloads a belt, a roof gun or a smoke
discharger, so none of those has a reload sound.

Every cycle ends in the lock that says the gun is ready. The turret drive has
a start when a real slew begins (never on a servo flicker), its electric or
hydraulic loop, and a braking clunk; the elevation servo hums. At the end of
its elevation travel the gun gives a soft strain through the mount, never more
than once in 2.5 s and with no crew call (the old "Can't depress further" was
dropped as corny).

### Hits and misses

There is no interface hit marker. A hit is confirmed the way a crew
experiences it:

- **The impact at the target, by what it struck.** One resolver
  (`src/audio/impactMaterials.ts`, 269) plays every impact from the material
  the round struck, what it did there (through, stopped, glanced off) and its
  calibre band (bullet, autocannon, cannon). The materials are a closed set,
  each table a `Record` over it, so a new one fails typecheck until it has its
  sounds: a vehicle's parts as the damage law names them (armour plate, thin
  steel, rubber skirt, track links, road wheel, ERA, cage, stowage rack, a
  burnt-out wreck; `sim/plateMaterial.ts`, stamped on `shell:hit` as
  `material`, and the outer screen the round passed as `screenMaterial`), the
  ground under a landing (earth, sand, mud, snow, paved, water) and what a prop
  is made of (steel, timber, earthwork, rock, concrete). Only steel rings or
  whines: a ricochet off a rubber skirt slaps it, one off the running gear
  clanks the links and the round whines away, a wreck knocks hollow, and a
  round that went through a skirt or the wheels first is heard striking them,
  with the plate behind 5 dB under. A solid round that meets the ground 72° or
  more off its normal (`impactAngleDeg` on `shell:expired` and the authority's
  `shell_impact`) skips: a surface-true graze, never a ring. Banks that swap
  (armour, steel) crossfade by range from the close detail into a distant
  crack, knock or clang between about 140 and 620 m, for every shooter; the
  ground's distant thump adds under a gun round's landing past 200 m. HE and
  HEAT add their blasts, ERA its cassettes. Our own rounds carry under the
  own-hit law above, so a penetration at 700 m is a distant crack two seconds
  after the shell lands.
- **Inside our hull.** A penetration's spall bursts into the compartment it
  struck (the turret and fighting compartment, the driver's station, the engine
  bay) from that side; a blow that does not get through bongs the hull by the
  part struck (armour fully, a track or a cage barely, a rubber skirt or a rack
  not at all). A close burst rains back the ground it dug onto the ground and
  our hull: dirt, sand, mud, snow, a road's grit, or a lake's spray.
- **Near misses.** A round passing within a few metres goes by its calibre and
  speed: a bullet's snap, an autocannon round's crack, a sabot's tearing
  crack, a supersonic full-bore round's crack and rush, a subsonic shell's
  whoosh, a missile's roar.
- **The target going up.** A kill is the destruction itself (blast, sub-bass,
  debris, turret, cook-off), carried like our hits, with the far explosion
  layer beyond 600 m.
- **The gunner's call.** Every main-gun result is called about half a second
  after it lands, the time it takes to see it: "Penetration", "Ricochet", "No
  penetration", module and crew effects, "Target destroyed". Autocannon and
  machine-gun hits are called now and then. A main-gun miss is called too:
  "Short. Adjusting." when the round came down before the enemy it was laid on
  (the live enemy nearest the line of fire), a plain "Miss." otherwise; the
  radio can ask for a line's take by index for that.

### Aircraft and mode sounds

`aerialRig.ts` plays the aircraft of the Drone and AC-130 modes: one moving
loop placed in the listener frame (distance law, air absorption, pan, Doppler),
or an own perspective for the pilot or crew.

- **Drone.** FPV drones fly as shells, so the live shell list reaches the audio
  update. An enemy drone buzzes where it flies (loud close, gone within about
  500 m) and pitches up as it closes in. Our own spins up as it lifts off, and
  while it flies the listener rides it (`player-drone` in
  `listenerPoseRuntime.ts`): the battle is heard from the drone, our tank is
  one more vehicle heard from outside, the hull's machinery is not heard, and a
  hit on the hull is felt 10 dB down and muffled under the feed. The drone's
  motors lead (−1 dB on the own bus): a hover hum crossfades into the
  full-throttle buzz as the motors work harder (speed, climbing, correcting),
  pitched by that load, spooling up over the 2.4 s launch and sagging over the
  battery's last ten seconds; wind rises with the square of speed (high-passed
  at 150 Hz), and the link's hiss rises toward the 850 m range limit and the
  last ten seconds of battery. It cuts out in a burst of static when it
  strikes, is recalled or dies; a strike is heard up close, then the listener
  is back in the tank. Until 2026-10-02 the listener stayed in the tank, so a
  flying drone sounded like the tank's own engine with a quiet, muffled buzz
  under it.
- **AC-130.** A gunship is a roster tank pinned to its orbit; it never gets a
  tank rig. The ground hears four turboprops circling overhead, the 30 mm
  thumping (`gunship_30mm_far`) and the howitzer booming (`gunship_howitzer_far`)
  from the sky. Its crew hears the cabin: the turboprops with the airframe
  rattling and wind at the gun ports under them (`gunship_cabin_rattle_loop`),
  the 30 mm, the howitzer and the missile leaving the wing pylon inside the
  fuselage (`gunship_30mm_own`, `gunship_howitzer_own`, `gunship_missile_own`),
  the howitzer's hot case clanging onto the deck 0.45 s after each shot, the
  crew loading the howitzer by hand (breech open, `gunship_round_load`, breech
  closed; missiles arm on the pylon) and the selector arming each gun
  (`gunship_weapon_select`). The gunship's shells carry `gunship-*` sound
  profiles in `matchRuleset.ts`; until 2026-10-02 they had none, so the crew
  heard tank reports from a commander's hatch, the 180 mm guided missile played
  as a 152 mm cannon and howitzer reloads ran the hull's autoloader.
- **Mode openers.** Each mode opens on its own field sound at roll-out
  (`modeSounds.ts` `MODE_OPENER`, exhaustive over the mode ids, read through the
  `getGameMode` getter): an air-raid siren for the Endless Horde, a distant
  preparatory barrage for the Frontline Assault, a vault door slamming for the
  Juggernaut, broken radio for Infected, a foghorn for Turbo Ball, an armory
  for Gun Game, the gunship passing overhead for the AC-130, a flag snapping
  out on its steel pole for capture the flag, crews digging in for zone
  control, an airlock cycling for the gravity mode, drones spinning up and
  lifting off for the Drone mode and a range siren for the proving ground;
  Realistic opens on silence and the standard battle on the horn. Every event
  the mode controller emits is named in `MODE_EVENT_SOUND` with its recordings
  or why it is heard as nothing (`worldSounds.selftest.mjs` scans
  `matchModes.ts`): the Horde's special waves come on an attack warning's
  warble, a Frontline counter-attack on a flare over the sector it drives at,
  Turbo Ball's steel buoy is heard where anyone strikes it (`ball_strike`; it
  was a flat sound for the striker alone) and an idle reset on the kick-off
  horn, a flag by whose flag it is (`FLAG_CUE`), an ally turned in Infected on
  the net breaking up. The
  Horde's waves come on the siren with the all-clear after them, the
  Frontline's counter-attacks and advances under the barrage, and a cache lands
  with a thud where it arrives (`cache_drop`). The Juggernaut itself (found by
  its hull, at least three times anyone else's) runs its engine bank 14 %
  deeper, lands and rams with a superheavy's mass, and its gun reports carry
  2.5 dB further, a little deeper. Gravity mode's Olympus Basin has Mars
  acoustics (sound at 240 m/s, 14 dB thinner, nothing above 3.2 kHz).
- **Air Support** (air-support-270). Each call-in is heard from its strike's
  public record as the mode's events announce it (`modeSounds.ts`
  `AIR_STRIKE_SOUND`, exhaustive over the kinds; `AIR_EVENT_SOUND` names every
  event `sim/airSupport.ts` and the authorities emit). At the call the targeted
  side's hull sounds its laser-warning alarm (`air_strike_warning`, full when
  the footprint covers our hull, 9 dB down when it does not; full again if we
  drive into it), our commander calls the crew out (`air_incoming`,
  `artillery_incoming`), and a crew that made the call reads it back
  (`air_call_*`; the AC-130 checks in with `gunship_cleared_hot`). The
  aircraft are engine loops flown along `aircraftPose` from the call to their
  exit in `aerialRig.ts` (`air_jet_recon_loop` high and fast,
  `air_jet_attack_loop` for the A-10, `air_jet_fast_loop` for the bomber, the
  AC-130's own `gunship_orbit_loop`): the distance law, air, pan and Doppler
  make the pass. The A-10 fires one GAU-8 burst a run (`air_gau8_close`
  fading into `air_gau8_far` by range), from where the jet is halfway down the
  lane, so its rounds strike before the report arrives; its per-round
  `shell:fired` plays no report (`STRIKE_OWNED_REPORTS`). Each 155 mm round and
  the GBU-12 whistle down to their landings (`air_shell_incoming`,
  `air_bomb_fall`, the variant's end placed on the solved landing time); the
  barrage lands on the HE bank's `expl_he_large`, the bomb on its own
  `air_bomb_blast` with the ground shock, the far rumble and the earth it
  throws. A downed aircraft falls as the world draws it and crashes where it
  meets the ground (`air_crash`); our gunner calls it when our guns did
  (`aircraft_downed`). The strikes run on their own clock (the frames the
  battle advances from the call; a pause stops it) and their own random
  stream, so they never move the shared one. The family is in the Air Support
  battle's warm, with the AC-130's report rows. The mode opens on
  `jet_flyover` and its crews with `start_air_support`.
- **Gun Game.** Advancing a stage plays the weapon changeover (breech, ram or
  missile tube, latch) and the loader's call for the new round. **Infected.**
  Being turned plays a grave sting and radio interference. The drone switch
  clicks.

The aircraft set decodes on first sight of an aircraft; the Infected sting
rides every battle set.

### Environment

`environmentScenes.ts` gives each of the 33 maps a scene: a stereo bed, an
optional water or machinery layer, weighted spot sounds placed 40–380 m away at
random bearings (birds higher; mostly crows, hawks, gulls, wind, rubble and
machinery, with songbirds, bees and a distant siren among them where they
belong, and no breaking glass or car alarms; bells ring only from a map's own
towers, below), a distant-war bed in
battle, the gun tail and a procedural reverb. The beds were regenerated on
2026-10-02 without songbirds, bees, sirens or radio tones (those come as
spots), selected for an
even level across the loop seam and for body under the hiss. Each spot names
the hours it is heard (`SPOT_HOURS`, 2026-11-03): after dark (one battle in ten
falls at night) a scene's day birds, insects and farmyard give way to its own
night life (`scene.night`: crickets, owls, nightjars, foxes, tropical night
insects by habitat), read from the battle's time of day (`getTimeOfDay`).
`MAP_SCENES` is keyed by the map ids, so a new map needs its scene. The garage is a
working hangar: an audible room tone (+7 dB) with tools, impact wrenches, a
hammer on a track pin, the crane chain, an air compressor, a diesel being run
up and the big door 3–14 m away.

Every control in the garage and the menus sounds (`interfaceSounds.ts`): one
delegated click listener classifies the pressed element — a tab, a tank card
(which lifts its tank into place), another list option, a toggle, a back or
close button, the primary action, any other button — and a range input sounds
on change. An element can name its sound or opt out with `data-ui-sound`. In
battle only menus and dialogs sound, and a control's own `ui:click` never
doubles the delegated sound.
Atmosphere events (artillery, flak, AA, flyovers) and destructible props
have their own assets. A flyover sounds of its era (`scene.flyovers`): the
Second World War maps fly piston fighters and twin-engine bombers
(`flyover_piston`, `flyover_bomber`: Prokhorovka's Il-2s, Shanghai's G3Ms, the
Saar's Thunderbolts and Marauders), the later ones jets; an event that names its
`aircraft` type plays that type's sound (`FLYOVER_BY_AIRCRAFT`).

**Props.** `propSounds.ts` names every kind the world builds (the inhabiting
and scenery kits, the light buildings, the sandbag stacks, the telegraph poles,
the front's AA guns, the trees) with the layers it plays at the prop, and
`propSounds.selftest.mjs` fails on a world kind it does not name. A toppled
telegraph pole cracks at the foot (`pole_snap`), its wires whip as it goes over
(`pole_wires`, 0.3 s) and it lands (`pole_fall`) 0.8 s after the crush, when the
props' hinge topple reaches the ground; lamp posts, road signs, wayside crosses
and the wind pump land on the same beat. Carts splinter (`cart_break`), straw
crunches (`straw_crush`), tents and stalls tear down (`tent_collapse`), clay jars
shatter (`pottery_smash`), the red fuel drum explodes (`fuel_drum_blast`) and a
loose drum, churn, bin, bucket, jerrycan or gas bottle a hull shoves clangs and
rolls (`can_knock`, at most once per 0.3 s). Only a plastic traffic cone is
silent, by name. The world reports these through the destructibles seam
(`prop:destroyed`): the poles' topples as `utility_pole` and the loose dressing's
knocks with `loose: true` (`props.ts` `crushProp`, `kickLooseRecord`). Until
2026-10-06 a regex chose: a haycart crushed as a car ("cart" matched /car/),
sedans, bales and tents broke as wooden crates, a steel guard post as a wooden
fence, a wooden barrel as a steel drum, and the poles and the loose dressing made
no sound at all.

**Bells.** On the six maps whose towers ring (`scene.bells`: Verdant's Orthodox
village church, Frontier's and Steinburg's churches, Glacier Pass's hospice and
chapel, the Podhale's wooden churches and belfry, Saltwind's campanile) the
ambience director tolls the nearest tower within 1.6 km every 110–240 s (the
first after 25–75 s), only after the battle has rolled out (the countdown, and
every probe that holds a battle in its pre-battle, never tolls) and only once
the HDR window has stayed under 118 dB for 25 s: a cannon within a kilometre or
two, an explosion or our own gun holds the bells. The towers come from the world's feature list (a planned building's plan
id, `church`, `onionchurch`, `chapel`, or a set piece's `landmark`, `church`,
`belfry`, `campanile`) through the `getLandmarks` option, read once per scene
when the first toll falls due. A Western toll is one to three strokes of
`bell_toll` 3.4–4.2 s apart; an Orthodox tower rings `bell_orthodox` once (the
great bell's stroke, and in one take the small bells' rhythm over its hum). The
size of the tower's bell sets its pitch (`BELL_TOWERS`): the campanile's great
bell lowest (0.78), a church 0.93, a chapel or belfry higher. Bells ride the
ambience bus, under the radio and the ambience slider.

### Crew radio

`voiceLines.ts` defines 198 lines with priority (0–4), per-line and per-group
cooldowns and staleness; `crewRadio.ts` schedules them with radio discipline:
one transmission at a time, a 0.8 s gap, a two-line queue, stale calls dropped
rather than played late. Survival calls cut anything below them, decisive
events cut situational calls, and reports (what our round did, what our
equipment just did) cut the loader's flavour, so "Penetration" never goes stale
behind "Firing". Every main-gun result is called; only flavour (firing, reload
done, allies' kills, near misses, autocannon and machine-gun results) is
probability-gated, and spot calls are throttled to one per five seconds unless
several contacts appear at once. The team's count (last tank, last enemy,
outnumbered) waits out the kill call that usually comes with it. It counts the
whole field, never what a seat can see: a solo battle's list is the field; a
network seat is sent only the hulls its team spots, so it counts the lobby
roster with the authority's deaths (`getTeamRoster`, the roster the HUD's team
tally reads; every seat is sent every destroyed hull), and only where a death is
final (`deathsAreFinal` in `src/sim/matchRuleset.ts`: no respawn, no waves). In
a respawn or wave mode, or with no roster wired, a network battle (its hulls
carry `networkVisible`) calls no side counts at all.

What the crew says for the tank's own systems and the modes (2026-10-04):

| Moment | Heard | Crew |
|---|---|---|
| Smoke volley (`auxiliary:smokeScreens`, ours within 4 m) | launcher, burst | "Smoke out" |
| Roof gun on / off (the sim's auxiliary state) | weapon-station servo / switch | "Roof gun active" (on) |
| Lights on / off | headlight relay / switch | — |
| Hydropneumatic aim engaged | suspension | "Suspension set" |
| Our drone lifts off / its battery or link gives out | spin-up / feed cut | "Drone up" / "Lost the drone" (not on a recall, a hit or our death) |
| Drone pressed while recharging | refusal | — |
| Magazine reload accepted / refused | magazine swap / refusal | "Reloading" (only when it happens) |
| Special action or an empty round refused | refusal | "Out of that type" (empty round) |
| Sensor view changed (tank sight, drone, gunship) | sight ratchet | — |
| Our gunship's weapon selected | selector | "Thirty mike-mike" / "Howitzer" / "Missile selected" |
| Our gunship's supply drop (`mode_pickup_spawned` with `by`) | cache | "Ammo crate away" / "Repair crate away" |
| Enemy on a point we hold (`mode_zone_contested`) | — | "They're contesting the point" |
| Respawn | respawn | "Back in the fight" (and the one-per-life calls re-armed) |
| Countdown (3, 2, 1, never while PREPARING holds it) | a tick each second | — |
| Rollout (once a battle; a network battle joined after its count rolls out with no cues) | mode opener, hatch, horn | "All crews, advance", or the mode's own opening (below) |
| A reasoning medal (`service:medal` Chain of Thought or Let Me Think Step by Step), or 3 % of first shots | — | "Let me think step by step." then the gunner: "Step one: aim. Step two: fire." |

#### The crew's procedure and each mode's own calls (2026-11-03, crew-lines-269)

The owner: "more and better voice lines of more military terms and of things
happening, more special terms for AC-130, all the special modes, in all the
languages". 69 lines and 20 more takes on thin ones, in all 17 packs, each in
its army's register. Two parts:

- **A line asks for a moment in a tank crew's words; `resolveCrewLine`
  (`voiceLines.ts`) turns it into what this crew says there.** `MODE_CREW` is
  one exhaustive `Record<GameModeId, …>`, so a new mode fails typecheck until
  it names its calls: its opening (the rollout's `battle_start` becomes "Get
  their flag. Guard ours.", "Defensive positions. Hold this ground.", "We're the
  Juggernaut…" or, for a hunter, "Find the Juggernaut…", "Range is hot."), its
  results by the ending's reason (`mode_completed`, `battle:ended`: "Last line's
  ours." for `line_held`, "We're overrun." for `horde_overrun` and
  `assault_overrun`, "Time. We held out." for `survivors_extracted`, "Juggernaut's
  down." for the hunters), and the team counts it has no use for. The counts
  follow the network seat's rule in a solo battle too: said only where a death
  is final (`deathsAreFinal`), so no "We're the last tank" for a Juggernaut
  alone by design, no "One enemy left" in a respawning mode, and Infected's one
  count is its own, "We're the last survivor". `GUNSHIP_CREW` is the AC-130
  crew's own call for a tank crew's ("Cleared hot" for the opening, "Splash" for
  a miss or a round with no effect, "Good hits" for a hit, "Friendly armor down"
  for any escort lost, wherever it was) and silence where an aircraft has no
  such moment (no "Moving", no driver, no last tank, never outnumbered by what
  it hunts). A Turbo Ball kick-off revives every tank; it is not "Back in the
  fight", and neither is the Proving Ground's reset. `voiceLines.selftest.mjs`
  holds the tables to the script and the counts to `deathsAreFinal`.
- **`crewProcedure.ts` voices the moments the sound handlers leave unvoiced**,
  from the same bus events and frames, through the engine's `say`:

| Moment | Crew |
|---|---|
| Our sight settles (0.35 s) on an enemy the player sees, gun loaded | the commander's fire command for the round in the breech ("Gunner, sabot, tank."), the gunner's "Identified." on a quiet net, "On the way." on the shot it called for |
| Our round left the target standing (no penetration, a ricochet, ERA, their APS, a miss), gun loaded again | "Re-engage." |
| Our kill left no enemy the player sees within 1.5 km | "Target. Cease fire." |
| A miss that came down beyond the hull it was laid on | "Over." (the miss's third take; "Short." the second) |
| Our APS stopped their round / theirs stopped ours (no miss is called for it) | "A-P-S fired. Round defeated." / "Their A-P-S took it." |
| ERA stopped their round / ours | "Reactive armor took it." / "Hit his reactive armor." |
| Our drone: under 10 s of battery, 85 % of its link, recalled and parked on its dock, shot down; our roof gun downs theirs; our drone's kill | "Drone battery low.", "Drone link's weak.", "Drone recovered.", "Drone's shot down.", "Drone down.", "Drone strike. Target destroyed." |
| An enemy hull's smoke launcher fires (matched by the launcher's position) | "Enemy's popping smoke." |
| Reversing within 6 s of a hit or of being seen | "Backing up." |
| Our tank drives through a wall, fence or tree (half the time, flavour) | "Going through." |
| Airborne 0.45 s (a Mars or Turbo Ball jump, a crest) | "Hold on." / "Brace for landing." |
| The countdown, four seconds or more | "Crew, report." and the gunner's "Gunner ready. Loader up. Driver ready." (flavour the rollout's call cuts) |
| Capture the Flag: a flag dropped either way, theirs recovered, ours captured | "They dropped our flag. Recover it.", "We dropped their flag.", "They've recovered their flag.", "They captured our flag." |
| Zone Control: our side on their point | "We're contesting their point." |
| Turbo Ball: a goal against us, the ball's idle reset | "They scored.", "Ball's reset." |
| Horde: a runner or a swarm wave (after the wave's own call) | "Fast movers this wave.", "Big wave. Lots of them." |
| Frontline: a counter-attack, the final line live | "Counter-attack!", "Last line. Take it." |
| Infected: a teammate turned, our own crew turned | "They got one of ours. He's turned.", "We've turned. Hunt the survivors." |
| Gun Game: our last weapon, an enemy's | "Last weapon. Finish it.", "Enemy's on the last weapon." |
| Juggernaut: the boss sighted by our side (hunters) | "Juggernaut spotted!" |
| AC-130: the sight on an enemy / on a new one far from the last kill | "Tally. Armor moving." / "Shifting fire." |
| AC-130: a missile away, a heavy round by a friendly tank, three heavy rounds then 7 s quiet, a friendly extracted | "Rifle.", "Danger close.", "Rounds complete.", "Friendly extracted." |

Every one of them has its moment in `voiceTriggers.selftest.mjs`, which drives
the engine through each mode's opening and endings too. A network seat hears
the same calls: the presentation now relays the authority's `drone_down` as
`drone:down` (it had no case and was dropped), and the jump call reads the
frame's airborne state rather than `tank:jump`, which a network seat never
raises. "Friendly extracted" alone is the solo seat's call: the authority stops
sending a hull that leaves the field, so a network seat never sees an escort's
rescued life. "An enemy the player sees" is the game's one visibility
rule (`src/game/playerVisibility.ts`, as the HUD draws it), not the team's
spot. The crew is silent behind the pause menu, a network battle's included:
its opening cuts the line on the air and the queue, each of its edges cancels
the calls the crew had armed (a kill heard behind it arms no cease fire for
the resume; a recalled drone that docks behind it is not called recovered,
nor an enemy's smoke popped behind it called, at the resume), and the radio
takes no line while it is open
(`crewProcedure.selftest.mjs`). The crew's own calls are our tank's only while
the player drives it: a watched battle's seat its brain drives makes none of
the per-life or sighting calls (the fire command, cease fire, re-engage, the
drone, APS, crushes, the Juggernaut sighted), while the mode's calls in the
table above are the side's news and still play there, as the engine's own
mode calls do. Each seat the watcher takes starts a new life, as a respawn
does, with that hull's own radio set (a set broken while its brain drove it
sounds broken) and its own fire alarm (the last seat's stops). The drone's
calls follow the authority's flight view: "Drone recovered." when a recalled
airframe is parked on its dock (`returnS` run out), never at the loss of one
(`recallS` is only the recall's gate at launch).

The reasoning exchange (2026-10-05, the Claude of Tanks / chain-of-thought
joke) is once a battle and never costs a real call. Both lines are priority-0
flavour that `yields`: any call of priority 1 or more cuts them. A request
waits up to 8 s for a quiet net (the radio's `quiet`: nothing queued, the last
line and its gap over), so the kill call that earned the medal goes first; the
gunner's answer is never queued — the engine speaks it only when the net is
quiet again and the commander's line was the last thing said, so an
interruption drops the punchline instead of leaving it to follow a damage
call. Both lines also keep a ten-minute cooldown on the net, and the 3 %
first-shot chance draws from its own seeded stream.

A network battle reaches the same handlers: the presentation maps the
authority's `tank_spotted` and `tank_autoflip` to solo's `tank:spotted` (the
spotting side as the viewer sees it), `player:spotted` and `tank:autoflip`, and
emits `player:reload` from the viewer's row, so spot calls, the sixth sense,
the self-right and the loading machinery work there too.

A hull's crew speaks its operator's language by default (en-US, en-GB, de,
ru, uk, zh, fr, sv, ja, ko, it, pl, he, da, pt-BR, en-AU, af): the country
`countryOfVehicle` (`src/sim/countries.ts`) seats the vehicle under, read
through one exhaustive `Record<CountryId, CrewLanguage>` in
`vehicleAudioProfiles.ts`, so a new country fails typecheck until it names a
crew. The Leopard 2A4M CAN's spec names its German design, but its crew is
Canada's (American English until Canada has a pack of its own); a hull with
no country (dev, community) keeps American English. **Settings → Sound →
Crew voices** offers **National crews** or one language's crew for every tank:
the 17 national packs and 21 crews in languages with no country in the game (es-ES, es-419,
pt-PT, nl, no, fi, el, cs, hu, ro, tr, ar, fa, hi, ur, bn, id-ID, ms, vi, th,
fil: `WORLD_CREW_LANGUAGES`, crew-languages-270). No hull speaks one of those by
default: `COUNTRY_CREW` maps only to `NationalCrewLanguage`, so adding a
language can never change a nation's crew. Each speaks as one real army's
armoured crews (Spain's Leopardo 2E crews, the Turkish Land Forces, the Indian
Army's Armoured Corps, the Royal Thai Army's cavalry, …; the script's
`$comment` and the round below name them). The dropdown lists languages, never
nations or flags (owner, 2026-11-06: "also that selection should be in
languages"): National crews first, then every pack named in the interface's
language with its own name beside it ("German · Deutsch", "English (Australia)",
"Arabic · العربية"), sorted by that name, with search (`settings.ts`
`crewVoiceItems`). `crewVoice.ts` `crewLanguageLabel` takes both names from
`Intl.DisplayNames`, keeping a region only where two packs share a language, so a
new pack needs no catalog string. Indonesian's id is `id-ID` because `id` is the
crew script's line-id key. Choosing a crew applies immediately and persists in the `crewVoice`
field of `cot.settings.v1` as `national` or a pack ID; resetting Sound restores
`national`. `crewVoice.ts` owns validation, resolution and legacy migration:
`english` becomes `en-US`, and `interface` becomes the currently resolved
interface-language pack once (English if unsupported). Later UI locale changes
do not change that fixed crew choice.

The engine resolves the choice at first audio initialization, on live
`ui:volumes` changes, and when the player's entity, spec id or nation changes
(including vehicle replacement on the same entity). Switching language stops
the old transmission and clears queued calls. While a chosen pack decodes,
the radio waits. No crew stands in for another: a take a pack lacked would be
silent, and the radio selftest fails unless every pack carries every line.
Every line runs through a live intercom chain — a 24 dB/oct 320 Hz–3.4 kHz
band, a 1.9 kHz presence peak, compression, a tanh drive, a 4.6 kHz headset
speaker roll-off, and the recorded net static (`radio_static_loop`) gated
with the line between the recorded key-up and release (`radio_key_in`,
`radio_key_out`) — measured on the live output at 77–93 % of the energy inside
300–3400 Hz and under 0.1 % above 6 kHz in every language. The release does
not chirp: the synthesized squelch it replaced let a tone fall from 1250 to
900 Hz after every line, a little boing. A damaged radio module narrows the
band, adds drive and drops syllables.

### Settings and debugging

The Sound tab (`src/ui/settings.ts`) has the six volume sliders, the crew
voices (National crews / any of the 38 packs), the concussion toggle and the
critical-damage heartbeat. After resume, `window.__COT_AUDIO` exposes the
context, a master PCM tap (`startTap` / `stopTap` / `readTapB64`), the sound-route
log, the sfx log (asset, start, gain, rate, distance, bus), the voice log,
the crew request log (`sayLog`: every line asked for and whether the net took
it, beside `voiceLog`, the lines actually spoken), library stats, listener, rig
and aircraft state, effective bus levels, and test hooks (`play`, `preload`,
`sayVoice`, `setEngineProbeSolo`, `forceCrewLanguage`).

## How generation worked

The hands-on guide (prompt cookbook, take scoring and failure modes, costs,
recipes) is the [audio-generation handbook](audio-generation/README.md); this
section is the record of how the shipped set was made.

Everything was generated on the owner's paid ElevenLabs Creator plan on
2026-10-02 (paid plans license generated output for commercial use under
ElevenLabs' terms). The API key is read from `ELEVENLABS_API_KEY` or a file named
by `ELEVENLABS_API_KEY_FILE` and is never written to the repository.

`tools/audio/elevenlabs.mjs` is a small client for the sound-generation,
text-to-speech, speech-to-text and Voice Library endpoints. Every response is
cached content-addressed under `~/.cache/cot-elevenlabs/{sfx,tts,stt}` (keyed by
the full request), every billed call is appended to
`~/.cache/cot-elevenlabs/ledger.jsonl` with the API's own `character-cost`, and
re-running any step with unchanged inputs spends nothing.

### Sound effects

```
sfx-catalog.mjs ──→ generate-sfx.mjs ──→ sfx-qa.mjs (measure) ──→ build-sfx.mjs (score, pick, master) ──→ public/audio/sfx + manifest
   398 entries        ~1,100 raw takes      onsets, decay, seams,     master.mjs presets, picks override
   prompt, dur,       eleven_text_to_       spectral bands,
   takes, variants    sound_v2, pcm_48000   clipping
```

1. **Catalog** (`tools/audio/sfx-catalog.mjs`). One entry per asset: id, group
   (the output directory and the runtime cue group), an original prompt, a
   duration, prompt influence, loop flag, how many raw takes to generate, how
   many variants to ship, and a mastering preset.
2. **Generation** (`generate-sfx.mjs`). Each take is a separate call to
   `eleven_text_to_sound_v2` at `pcm_48000` (stereo, 16-bit). The model has no
   seed, so the take number is part of the cache key; a run replaces an asset's
   take list in `~/.cache/cot-elevenlabs/sfx-index.json`. `--ids`, `--groups`,
   `--budget` and `--dry` control a run.
3. **Measurement** (`sfx-qa.mjs`). Per take: peak and RMS, onset count and first
   onset, decay time, spectral band shares (20–150 Hz, 150–800 Hz, 0.8–4 kHz,
   4–20 kHz), loop-seam level step and spectral match, and clipped runs. It also
   renders spectrogram contact sheets for review (`--sheets`).
4. **Selection** (`build-sfx.mjs`). Takes are scored: level, clipping, a hard
   first onset for punchy presets, exactly one onset for single-shot assets (MG
   and autocannon close reports, bullets, the radio key), loop seams for loops,
   dead-air rejection, transient anatomy for gun reports (below), low-end
   weight for distant reports and blasts (reward 20–150 Hz, penalise harsh
   highs), darkness for the interface and stingers, weight
   plus a clean steel transient for the loading machinery (and one event per
   clunk, not a rattle of them), body under the hiss for ambience beds, and
   for the punch and low layers an instant slam over within 200 ms and no
   pitched tone in the low band: a take whose 25–250 Hz content holds a
   regular pitch for 60 ms while it glides 12 % (or for 150 ms at all) is a
   falling sine, a cartoon boing, and loses (`lowToneGlide` in `pcm.mjs`). The best `variants` takes ship; an optional
   `tools/audio/sfx-picks.json` (`{ "<id>": [take, …] }`) pins specific takes. Single-shot assets are truncated after the first
   shot.
5. **Mastering** (`master.mjs`). Per preset: mono fold without phase
   cancellation, high-pass, trim, fades, a loudness target, a true-peak ceiling
   and the Opus bitrate. Loops are repaired at the seam and wrap-padded
   (`[last 4096 samples | body | first 4096]`) so `loopStart`/`loopEnd` from the
   manifest never click. Gun reports (the `gunshot` preset) are normalised on
   their true peak (−1.5 dBTP, the limiter left above it) and shaped by the
   transient designer below, and so are the punches under them (`punch`); the
   low layers under blasts (`sub`) keep only what passes a two-stage 190 Hz
   low-pass and are normalised on their peak; other close weapon sounds land at −9 LUFS
   momentary max, impacts −10, foley −14, the interface −16, ambience beds −21
   LUFS integrated.
   Assets with almost no energy above 12 kHz are stored at 24 kHz.
6. **Manifest**. `build-sfx.mjs` writes `src/audio/sfxManifest.generated.ts`
   (group, variant count, durations, channels, rate, loop points, size) and the
   incremental state `tools/audio/.sfx-manifest.json`.
7. **Commit** (`sfxBank.mjs`, 2026-11-08). Each asset's rebuild is one
   transaction: its candidates master and are judged in a new folder of the
   ignored `.qa-dev/sfx-stage/`, and only when at least one ships does the bank
   move in (the old take files aside, the new ones in, stale indices gone) and
   its manifest entry and verdict of record change. A rebuild that ships
   nothing (every candidate refused by the ear proxy or under the loudness
   floor, a pin that names no take, a step that throws, a swap that fails and
   is rolled back) is refused: the shipped files and both records stay as they
   were and the run exits 1. A bank that ships fewer than its `variants` is a
   warning. The three records are written after every committed asset, so a run
   that crashes between assets leaves them true to the disk. A swap that does
   not finish (a kill inside it, or its undo or the records' write failing)
   leaves the old take files in its stage's `prev/`: the run throws naming it,
   and every later run keeps that stage and names it at start until it is
   deleted (restore the bank from `prev/` or git first if `sfxVerdicts`
   disagrees), whatever its pid: a rebuild never removes a stage folder it did
   not make.

**Gun reports** (2026-10-02). The owner heard firing as old film or gamey
blasts, and the files agreed: the cannon reports swelled to their loudest
60–320 ms after the shot with 25–96 % of their body below 100 Hz, several
machine-gun takes were clipped, selection rewarded exactly that low end, and
mastering normalised each crack to −9 LUFS momentary and limited it back,
squaring the peak. Now:
- range-recording prompts with a crack per calibre (below), 6–8 takes each;
- `transientAnatomy` (`pcm.mjs`) on every take: the rise to its loudest
  millisecond, the energy in its first 10 ms, its crest, its body below 100 Hz;
  `build-sfx.mjs` scores an instant rise, early energy and crest up and a late
  swell, low boom and any clipping down;
- a single-shot take that was really a burst is cut at its second report only
  when that report is within 8 dB of the first (a quieter onset is its own
  echo), and a cut that leaves under 0.25 s is skipped (fewer variants ship
  rather than a click);
- the `gunshot` preset normalises on the true peak, and a transient designer
  (`shapeTransient`, the entry's `shape: [holdMs, tauMs, floorDb]`) follows the
  take's envelope and pulls a sustained blast body down onto a decaying target
  (25–35 ms for machine guns, 30–55 ms for autocannons, 90–150 ms for tank guns,
  floors 15–26 dB under the peak) while the crack and the echo pass untouched.

**Prompt lessons.**
- Short machine-gun and autocannon prompts produced bursts. "Gunshot sound
  effect: one single…" framing, longer durations, single-shot scoring and
  first-shot truncation fixed them.
- Every prompt ends with "no music, no voices"; impacts add "very loud, with an
  immediate hard attack".
- Asked for a "deep concussive low-frequency punch … rolling outdoor echo",
  the model returns cinematic explosions that swell to their peak a tenth of a
  second or more after the shot. Range-recording prompts return cracks: "at a
  military range, recorded 30 metres beside it: instantaneous, … muzzle-blast
  crack, a hard concussive punch as the pressure wave slaps off the ground,
  then a dry echo rolling off distant hills. Realistic documentary field
  recording, not cinematic, no explosion, no rumble swell, no debris". A prompt
  may be at most 450 characters.
- Words like "ding", "chime", "beep", "bright" or "triumphant" produce exactly
  the light, jingly sounds a serious war game should not have. The interface is
  described as heavy hardware ("a heavy armoured-vehicle console push button…
  a short dull mechanical clunk with no ring") and the stingers as grave
  war-film brass and timpani with "no fanfare".

### Crew radio voices

```
crew-lines.json ─┐                    crew-voices.json
 198 lines,      ├──→ build-voices.mjs ──→ eleven_v4 TTS ──→ scribe_v2 STT check ──→ master 'voice' ──→ public/audio/voice + manifest
 38 languages,   │    (per language,       [delivery] text,     best of up to 3        −18 LUFS, 24 kHz
 deliveries ─────┘     per line, per take) stability 0.6        attempts               mono Opus
```

1. **Script** (`tools/audio/crew-lines.json`). Each line has a speaking role
   (the commander's voice, or the shared gunner/loader/driver voice), an English
   delivery direction, the American English master and one rendering per
   language. Renderings follow what each army's armoured crews actually say over
   the intercom, not literal translation: German "Brand!" for a vehicle fire
   because "Feuer" is the firing order, British "Contact, wait out", Russian
   nominative ammunition calls ("Бронебойный"), IDF clock-position contact calls,
   spelled-out numbers and no Latin acronyms where a speech engine would misread
   them. Take n is the same call in every language, because the captions show
   the en-US or zh-CN text of take n whichever crew speaks. The 21 languages
   with no country (crew-languages-270) were written the same way, each for
   one army: es-ES the Ejército de Tierra ("flecha", "rompedora"), es-419 the
   Argentine, Chilean and Mexican armour in neutral Latin American Spanish,
   pt-PT the Exército Português ("apontador", "perfurante"), nl the Koninklijke
   Landmacht ("pijl", "brisant"), no the Hæren ("Stans ild"), fi the
   Maavoimat ("nuoli", "Tulitauko"), el the Hellenic Army, cs the Czech Army
   ("Střelče, podkaliberním"), hu the Honvédség ("nyíl", "Tüzet szüntess"), ro
   the Forțele Terestre ("Ochitor, subcalibru"), tr the Kara Kuvvetleri
   ("Nişancı, okçuk"), ar the Modern Standard Arabic of the Egyptian, Jordanian
   and Saudi armour, fa the Artesh ground force ("زره‌شکاف"), hi, ur and bn the
   Indian, Pakistani and Bangladeshi armoured corps with the English procedure
   words those armies really use, written in their own scripts, id-ID the TNI
   AD cavalry ("Siap"), ms the Kor Armor DiRaja, vi the Vietnam People's
   Army ("Pháo thủ, đạn xuyên"), th the Royal Thai Army cavalry, and fil the
   Philippine Army's Tagalog with its English procedure words. A homophone a
   transcriber would mishear went (Norwegian "mil" is ten kilometres, the
   Hungarian "a cél" is heard as "acél", steel).
2. **Casting** (`voice-casting.mjs`, `voice-audition.mjs`). The Voice Library is
   searched per language for native male voices without live moderation or a
   credit multiplier, and candidates are ranked toward serious, mature profiles
   (deep, calm, authoritative, narration) and away from upbeat, energetic,
   social-media or young ones. Each candidate then reads two working-register
   calls; takes are round-tripped through speech-to-text and measured for pitch
   and spectral centroid. The cast (`tools/audio/crew-voices.json`) takes the
   deepest, most authoritative clean voice as commander and a distinct, equally
   serious voice as crew. For the 21 languages with no country, a candidate's
   own library language had to be the crew's (a multilingual English voice
   reads Finnish with an accent), and the audition forced the language code
   on the transcriber: auto-detection reads spoken Urdu as Hindi.
3. **Synthesis** (`build-voices.mjs`). Every take is `eleven_v4` speech in the
   crew language with the line's delivery as a bracketed audio tag (e.g.
   `[calm, clipped] Contact front.`), stability 0.6, similarity 0.8.
4. **Verification**. Each take is transcribed with `scribe_v2` and compared to
   the script (normalised Levenshtein similarity). A transcript that repeats
   the call back to back ("HE. HE.", a stuttered restart) is held under the
   bar, since by edit distance alone a doubled short call scores 0.5; so
   is a phrase said twice inside a longer call ("开球，开球，去抢球", 0.7 by
   edit distance), and a second transcript of the take behind a 20 ms lead-in
   is read for that repeat alone, because one pass often smooths it out
   (crew-lines-269: 19 of 2,652 takes). Below
   0.62 (0.34 for calls of four characters or fewer) a take is regenerated —
   three attempts by default, and because earlier attempts come from the
   cache, `--attempts 10` on the flagged lines pays only for the new ones — and
   the best is kept, a clean attempt before a repeated one. The model says a
   one- or two-word call twice on nearly every attempt, so when none passes,
   each attempt is cut at its pauses and a cut is kept when its own transcript
   reads as the script (0.75, stricter than the take bar, so a fragment of a
   longer call never passes). Takes still under 0.34 are reported for review; most
   are exact homophones the transcriber spells differently (Japanese
   装填 / 争点, 徹甲弾 / 鉄鋼弾, 奪取 / ダッシュ), which no text comparison can
   separate. Hindi, Urdu, Bengali, Persian and Arabic takes are also compared
   by their consonants, both texts reduced to one Latin skeleton: their crews'
   English procedure words are written in the script ("फ़ायर", "لوڈڈ") and the
   transcriber writes them in Latin as often as not ("Fire", "Load"), which
   by characters alone scores a correct take near 0.
5. **Mastering**. The `voice` preset: trim, fades, −18 LUFS integrated, 24 kHz
   mono Opus at 32 kbps. The radio character is not baked in: it is the live
   intercom chain, so it can degrade with the radio module.

`--dry` counts the takes whose first attempt is not cached and their
characters (speech bills a credit per character) without calling the API,
planned exactly as the build plans them (`voicePlan.mjs` planLine).
`--append` keeps every line's shipped takes and builds only the takes the
script added after them: a rebuild re-picks among a take's cached attempts and
re-encodes it, so a line that gains a take would otherwise churn the ones
already approved (the Afrikaans "Laai nou." came back a different attempt).
File `<line>_<n>` is always the script's take n, the take its caption shows
(2026-11-08): a take whose request or master fails, that comes back empty, or
that a budget or quota stop cut short under the bar (its attempts ended before
all of them ran, or its cut pass never started) ends its line there, so the
pack stays an aligned prefix (the soundAssets and captions receipts fail on the
short pack) and an `--append` rerun resumes at that take. A take whose attempts
and cuts all ran ships its best attempt, under the bar or not (flagged below
0.34), even when another line's stop lands while it is being cut
(`voicePlan.mjs` pickTake).
`--append` keeps by count, not by words: a take whose words change is rebuilt
without it (`--lines <id>`).

### Rounds

- **2026-10-02, first round.** The synthesized engine and its 111 baked files
  were replaced: 347 assets, 13 crew packs, the new engine, the Sound tab
  settings. Deployed as deploy 166.
- **2026-10-02, feedback round.** The owner reported gamey voices, too much
  sound at once, guns that were hard to hear and not bassy, inaudible garage
  ambience, and light, jingly sounds. Causes and fixes:
  - Gunfire followed a realistic inverse-distance law against constant engine,
    radio and ambience layers, and a global HDR duck lowered the whole world
    (including the cannon that triggered it) by up to 11 dB. Now a compressed
    distance curve, a per-voice HDR trim, the crew's own gun on the gunfire
    channel at full level, lower constant layers, a low shelf and a sub-bass
    layer.
  - Entry paths that skipped the solo loader left the battle set cold, so first
    shots fell back to synthesized reports; the engine now warms and pins its
    own battle set at the phase edge.
  - Density: a 32/16 voice budget, short ranges for clutter, a 0.8 s radio gap,
    probability gates on chatter, a spot-call throttle, no hover ticks, sparser
    ambient spots, and fixes for gear hunting and turret-stop / gun-limit
    clunks firing on every servo flicker.
  - The script was rewritten into a terse procedure register in all 13
    languages and recast with serious voices; the interface, stingers and light
    foley were regenerated as heavy, low, mechanical sounds, the cannon and
    blast takes re-picked for low end, and the light ambient spots (cowbells,
    buoy bells, songbirds, skylarks, tropical birds, breaking glass, car alarms)
    replaced by darker ones.
  - The garage scene got an audible room tone and indoor spot placement.
  - The speech model often doubled very short calls ("Loading. Loading",
    発射、発射) on every attempt; the voice build now detects repeats, prefers
    clean attempts and cuts takes at their pauses (36 flagged takes became 2).
- **2026-10-02, the crew's own tank.** The owner asked for a beautiful firing
  sound, the machinery inside the tank, reload, shell insertion, autoloader,
  missile, rotation and clanging sounds on the model of World of Tanks, louder
  own-tank sound and firing, better and louder ambience, garage ambience and
  interface sounds, and an end to the corny limit sounds. Generated: dedicated
  own-gun reports, the recoil and run-out, a re-prompted loading set (breech,
  case, rack, ram, charge, ammunition doors, carousel, cassette, chain rammer,
  bustle, drum rotation and drum loading, autocannon feed, missile tube,
  launcher arm, ready lock), the turret drive's start, loops and stop, the
  elevation servo, a quieter limit strain, all 24 battlefield beds and the
  garage bed, and six hangar sounds; the seven light spots no scene played
  were removed. Two bugs found by the production check of deploy 168 were
  fixed: an engine adopted after the battle phase edge never warmed its battle
  set, and an existing rig within 25 m was promoted to our own perspective.
- **2026-10-02, hit realism and the new modes.** The owner asked for hits to
  sound far more realistic, and six modes had landed on main. The interface
  hit markers were removed in favour of the impact at the target (new distant
  armour-hit banks, the own-hit law), the target's destruction and the gunner's
  calls including misses; the drone, gunship, Gun Game and Infected sounds
  were generated and wired as above.
- **2026-10-02, the drone's own sound.** The owner heard the tank's engine while
  flying the drone: the listener stayed in the hull, so the tank played as our
  own vehicle at full level with the drone's buzz 12 dB under it behind a feed
  filter. The listener now rides the drone, the tank is heard from outside, and
  the drone's motors lead with a new hover loop and wind.
- **2026-10-02, guns that crack.** The owner heard firing as old film or gamey
  blasts. Measured, the reports were explosions (above); all 16 close reports
  were regenerated and picked by transient anatomy, mastered on the true peak
  and shaped, a procedural muzzle blast went under every gun, the firing sub
  sweep was removed and a look-ahead limiter went in ahead of the soft clip.
- **2026-10-03, the AC-130 and every mode.** The owner asked for many AC-130
  sounds and custom sounds for every mode: the gunship's crew cabin, its guns
  inside and from the sky, its hand-loaded howitzer and selector, and an opener
  per mode with the Horde's siren, the Frontline's barrage and the caches.
- **2026-10-03, nothing synthesized.** The owner heard a little boing all
  through battles and found it on a listening page: the impact fallback, a
  triangle wave sweeping from about 1.2 to 2.8 kHz that played at a fixed level,
  unplaced, on every hit whose recorded impact had been culled for distance or
  by the HDR window. Every synthesized sound went with it. The fallbacks
  (shots, explosions, impacts, clicks, the engine, the loading rumble) are
  gone, and the radio's key-up, release and static, the punch under the guns,
  the low end under blasts and hull hits, the cabin alarms, the heartbeat, the
  drivetrain whines, the loading bed and the sixth-sense lamp are recordings:
  13 new assets and a release regenerated without its chirp (1,806 credits). The
  same round put the crew over the battle, added the incoming-drone call,
  silenced calls that were wrong while standing still and opened up the sight.
- **2026-10-04, the crew on top of the tank, and no stand-ins.** The owner asked
  for lines when launching smoke, drones and the rest, every line playing when
  it should, and then: "I still hear audio fallbacks." Nine lines in 13
  languages (1,202 credits): the drone's launch and loss, the roof gun, the
  suspension, the gunship's three weapons and its two supply drops. Wired with
  them: the contested point (a new `mode_zone_contested`), the gunship drop's
  requester (`by`), the lights, the sensor switch, the hatch at rollout, and the
  network battle's spots, autoflips and reloads. Fixed on the way: smoke went
  silent after the first battle (its clock outlived the battle), the low-hull
  and last-enemy calls went stale behind the call before them, the respawn call
  was swallowed as "dead", our results queued behind "Firing", feature calls
  were coin-flipped, and the reload key said "Reloading" with a magazine swap
  even when the reload was refused (refusals now sound as refusals). The stand-ins went: the external report covering our
  own gun, the generic stall covering a tank's own engine stop (each roster
  powertrain's stop is now pinned), the battle horn covering a mode's opener
  (now pinned), a switch click standing in for the drone launch, a tank
  loader's lines in the gunship, the US crew covering a missing national
  take, and a coin toss between wood and concrete for every round into a prop
  (it now sounds of what it struck: steel, timber, earthworks, stone or
  masonry, with the steel clang that had shipped unused).
  `voiceTriggers.selftest.mjs` drives all 109 lines from their game moments and
  fails on any sound chained in for another. The pop the owner still heard on
  the AC-130's missile was a take, not a fallback: take 0 of
  `gunship_missile_own` was an ignition pop, 1.5 s of nothing, then the motor,
  and with two takes that never repeat it played on every other launch.
  `build-sfx` now measures a take split by silence (`splitGap` in `pcm.mjs`:
  sound, more than 400 ms over 25 dB under the peak, then sound within 10 dB
  of it) and scores it out for single-event sounds (calls, beds and stings may
  pause); rebuilt from the cached takes at no cost, the missile ships two
  clean launches and the repair kit lost a take whose clank came 1.65 s late.
- **2026-10-06, the 2.0 revival.** PR #9 rebuilt many maps as real places and
  added landmarks and props; the sound had not kept up. Twenty assets
  (5,280 credits, including a first-take preview of every prompt and two prompt
  revisions): the telegraph pole's snap, wires and landing, carts, straw, tents,
  steel topples, clay jars, a loose drum's knock and the fuel drum's blast (props
  above); calm-water beds for Nordhavn's fjord (`amb_fjord`) and Saltwind's
  sheltered Dalmatian bay (`amb_adriatic`), which had played amb_coastal's
  breaking surf; Suzhou Creek's water (`layer_creek`) and DYE-M's station drone
  (`layer_station`); oystercatchers and moored boats (`spot_oystercatcher`,
  `spot_boat_creak`); the bells (`bell_toll`, `bell_orthodox`); and the period
  flyovers. Monument Valley lost the river layer it never had, and it and Wadi
  Rum moved from amb_canyon (a steady distant river under the wind) to the
  desert bed. Prompt lessons: cicadas asked for in a bed came back as one steady
  6–8 kHz shrill holding 99 % of the take's energy over 4 kHz, twice, so they
  stay spots; "one strike only" works for a bell, while the Orthodox rhythm of
  small bells comes back as a separate burst after the great bell in half the
  takes (the picks keep the one that rings over its hum). Five assets are pinned
  in `sfx-picks.json`: the weight scoring preferred rumble over the wires' twang
  and over a pole's audible thud, a straw take that thumped like footsteps, a
  pole crack that rattled, and the Orthodox takes without the small bells.
  Every new file is measured as it ships (`tools/audio/loudness-receipt.mjs`,
  `tools/audio/sfx-loudness.json`) and held to its preset by
  `sfxLoudness.selftest.mjs`. The battle set now pins every prop sound (17 more
  assets, about 8 MB decoded on desktop and 3 MB on mobile), so no first crush
  of a battle is silent while it decodes.
- **2026-10-13, destruction round 1 (AU.03).** The owner (10-12): "a lot of
  stuff like destructions and impacts ... so its not quiet all the time". The
  gap list (every bus event against the engine's subscriptions) found buildings
  breaking as brick whatever they were, section falls (`structure:breach`) silent,
  set pieces breaking as wooden crates, a hull's crash and landing a coin toss
  between rock and wall, and every missile family on one launch bank. 38 new
  assets and `turret_land` re-rolled to four variants (6,288 credits): a wall
  giving way and a building coming down in each of six materials (brick, stone,
  timber, concrete, plaster or adobe, sheet steel), read from the structure's
  damage anatomy (`world.structureDamage(id).anatomy.rubble`, the same shares
  the fx dust uses; main.ts hands the mixer the world through `getWorld`); a roof
  caving in and a storey dropping; a round through brick or mud-brick, an HE
  burst on masonry, big windows going, heavy pieces landing on the heap; distant
  collapses, breaches, building strikes and ground strikes crossfaded in by range
  (`STRUCTURE_FAR`: 180–560 m in, 320–820 m out); heavy plant, an aircraft
  fuselage, a lorry, the village well, the monument's crack and fall and the coal
  heaps; a hull landing and a hull ramming steel (`tank:impact` now carries the
  struck record's kind from the solo step); a far ammunition blast; and four
  launches (tube, soft eject, rail, gun barrel) chosen by the round's name, then
  its launch profile (`weaponAudio.missileLaunchFor`, the fx lane's families).
  The long debris sounds use a new `debris` preset (56 kbps mono). The report
  banks moved to `weaponAudio.ts`, and `weaponCoverage.selftest.mjs` walks every
  playable vehicle's rounds and roof stations (220 vehicles, 643 rounds, 75
  stations, the M551A1 TTS's 30 mm among them) to a shipped report. The
  payload cap rose from 20 to 28 MB for this and the next rounds.
- **2026-10-13, crew lines for the silent stretches (AU.04, AU.05).** Ten lines
  in all 13 languages (23 takes per pack, 11,226 credits): between fights the
  commander keeps the crew watching (`quiet_scan`, `quiet_hold`, `quiet_move`,
  the gunner's `quiet_crew`, `objective_push` in the objective modes, and
  `hull_status` after damage), a building coming down within 160 m
  (`building_down`), the front's aircraft passing within 900 m
  (`aircraft_overhead`, half the time), the far guns (`artillery_far`, a quarter
  of the time) and pulling up in cover within 8 s of a hit (`in_cover`). The
  quiet calls come from `QUIET_RADIO` in the engine: only once nothing over
  118 dB has sounded for 25 s and the net has been silent as long, at most one
  every 50–85 s, in turn rather than at random (their own seeded stream), each
  flavour that yields to any real call, so the radio never becomes "way too much
  audio". The first take of a new library voice in each language hit a 409
  (`already_running`, the voice added twice at once); re-running the line fills
  it from the cache.
- **2026-10-13, ambience variety and the known limits (AU.06, AU.07).** 19 new
  spots and three beds regenerated (6,155 credits). The far war
  (`environmentScenes.ts` `WAR_SPOTS`: a tank column, a brew-up, a machine-gun
  duel, mortars, a town coming down, an engine behind a hill, each recorded a
  kilometre or more away) joins every scene whose distant-war bed plays, at half
  the place's own spot weight, so about a third of the spots are the war's; each
  place adds its own life (cattle, sheep, horses, a rooster, goats, camels, loose
  shutters and roofing, falling branches, ravens, howler monkeys, a hornbill, a
  cold wind). The jungle and mangrove beds were 99 % 6–12 kHz insect hiss; asked
  for water, leaves and animals with insects only faint and low, they come back
  at 71 % and 75 % there with the rest from 3–6 kHz drips and under 3 kHz water
  and frogs. The oasis bed's loop seam stepped 2.8 dB; the new take steps
  0.15 dB. The first press anywhere loads the engine, so its own click was
  silent. The facade now transfers the mixer module and decodes the
  interface's press sounds at boot idle after the first frame, with no audio
  device (`prepareInterfaceSounds` → `assetLibrary.predecodeAssets`, an
  OfflineAudioContext); the engine built at the first press starts with them
  (the library's `seed`), so that press plays at once. A press that beats the
  decode waits for it at most 120 ms and is dropped after that: a late click
  reads as input lag, worse than silence (`interfacePress.selftest.mjs`).
- **2026-10-13, variety round.** 31 of the most frequent impacts, breaks,
  fires and collisions shipped one or two variants (the ground strikes, glass,
  crates, containers, sandbags, fences, cars, falling trees, debris, the HE and
  tank blasts, the wreck's creak, hull knocks). Each now ships two or three: the
  shipped takes kept by pin (`sfx-picks.json`) and the best new take added
  (2,073 credits); snow strikes stay at two (every new take sat 9-21 LU under
  the impact preset). The loudness receipt now covers 26 of them; five keep
  older variants outside their preset (two ground strikes, the snow, the wire
  snag's and the metal debris's true peaks) and stay unrecorded as before.
  With the roof stations armed on 75 vehicles, machine-gun rounds strike walls,
  wrecks, cars and timber all battle, and every one landed as a puff of dirt:
  `bullet_masonry`, `bullet_metal` and `bullet_wood` (180 credits) now sound by
  what was struck (a building by its walls, a prop by its kind, hard ground as
  stone), with no ricochet whine. A hull shoving a burnt-out wreck strikes dead
  steel (`hit_metal`), not a live tank's ram.
  The field nets and garnish on 75 hulls (`ghillieSuit.ts`, which marks their
  meshes `userData.fieldSuit`) rustle as the hull moves: the engine walks a
  hull's visual once to find a suit, and the vehicle rig plays
  `net_rustle_loop` (200 credits) under the running gear by speed, on every
  suited hull in the near LOD, a touch nearer on our own.
  A collapse's rubble is rigid bodies (`fx/rubbleBodies.ts`, deploy 223): the
  debris pool reports each hard landing through `fx/clock.ts`
  `emitDebrisLanding`, and a piece of 20 kg or more landing at 2.5 m/s or more
  thuds where it lands (`rubble_chunk_land`, louder for heavier and faster
  pieces, one per 0.15 s at most). The one-line report sits on
  `item/audio-rubble-hook` (from `item/destruct-all`).
  A burst's near miss on a parked vehicle (`props.ts` `blastNear`: dented, its
  glass blown, shoved) is heard: past a strength of 0.3 the world reports it on
  the destroyed-prop seam with `nearMiss`, and the engine plays the glass and a
  steel dent by its strength, one per 0.1 s (a car park's worth from one shell
  is one sound), never the car crushed.
  Measured on `tools/audio-mix-balance.mjs` (2026-10-13, this branch at
  06f2c6e96, `report.json`): bed −35.3 dBFS; a brick house collapsing at 40 m
  19.9 dB over it and 0.7 dB over a near cannon's loudest 100 ms (the guns still
  lead within 2 dB), at 450 m 5.9 dB over it on its distant recording; a wall
  giving way at 40 m 19.9 dB; a tube launch at 30 m 24.6 dB (its sustained roar;
  the new launch banks are 2 dB quieter than the old `atgm_launch`). The existing
  checks: cannon 19.1 / 9.5 / 6.3 dB at 15 / 150 / 400 m, our gun 19.3, radio
  17.2 over the bed and 1.9 under a near cannon, 4.5 starts/s, garage −31.4 dBFS.
  The 150 m cannon sat 0.5 dB under its 10 dB gate, inherited from main (a CPU
  A/B of the engine on both trees gave identical bed loops, spot rate and shot
  voices). A6 then gave the 125 mm its distant thunder from 20 m (`farFadeM`
  [20, 450], was [100, 450]) and its crack a longer reach (`gun_125_close`
  refM 56, was 35): the next probe (6d7a1ebd4) read the 150 m shot 2.3 dB
  louder (the CPU estimate was 2.29), 10.9 dB over a bed that ran 0.9 dB louder
  than the run before, 15 m −0.5 dB and 400 m +0.5 dB, GREEN.
- **2026-10-14, the countdown.** The owner: the tanks and the world were not
  heard until after the countdown. Nothing gated them: every countdown sound
  ran, but on a cold entry its recordings sat at the back of one first-in,
  first-out decode queue behind the whole combat set (our idle 638th of 673
  files on Verdant, the bed 603rd, the horn 500th), so the first sounds of a
  battle were the horn and the crew's start call. The battle warm now queues its presence set
  first in a front lane, a sound asked for before it decodes jumps the bulk,
  network rounds warm their lobby roster, and the start-up waits up to a second
  for its recording (the bank held down) instead of being lost. With it: the
  count ticks its last three seconds, a network battle rolls out when its count
  reaches 0 (it never did, so its horn, start call, bells, team counts and
  quiet-stretch radio were all off), a battle rolls out once, and the loader
  keeps its bed from the battle phase edge to the reveal. Two verifier
  counterexamples followed: the network rollout turned the side counts on over
  a seat's spotted list (the first enemy spotted read as "last enemy" with four
  alive and hidden), so they now count the roster where a death is final and
  nothing otherwise; and the warm resolved engine families by id alone, so 40
  of 220 vehicles (every IFV) warmed a heavy's diesel instead of their own.
- **2026-11-03, crews for the new countries (lane crew-voices-269).** The
  owner: "we need to have new voicelines for our new countries". Denmark and
  Brazil had no row in the nation table and spoke American English, South
  Africa and Australia spoke British English, and the Leopard 2A4M CAN spoke
  German because the crew followed the spec's design nation. The class fix: a
  crew speaks its operator's language, one exhaustive
  `Record<CountryId, CrewLanguage>` read through `countries.ts`
  `countryOfVehicle`, so a new country fails typecheck until it names a crew
  (Canada en-US for now; a hull with no country keeps en-US). Four new packs
  carry all 121 lines: Danish (`da`, Danish Army register: "Ild" is the order
  to fire, so a vehicle fire is "Brand"), Brazilian Portuguese (`pt-BR`,
  Exército Brasileiro: "guarnição", "flecha" for the dart, "Incêndio" for a
  vehicle fire because "Fogo" is the order), Australian English (`en-AU`,
  Commonwealth voice procedure with the ADF's Abrams-era "Up" and "On the
  way", "bogged" for stuck) and Afrikaans (`af`, the SADF armour register:
  "Vuur" fires, "Brand" burns, "rusperband" for the track). Afrikaans stayed
  Afrikaans: the Voice Library has native speakers (Frederik, verified in
  Afrikaans, and Charles Onselen), and `scribe_v2` with the code forced
  transcribes their takes exactly. Cast by audition (33 candidates, all clean):
  Claus Christensen / Peter, Eliel / Cassio Cruz, Steve Hogan / CS New,
  Charles Onselen / Frederik. The build flagged two takes: the Australian
  "Thirty mil." heard as "30 mil" (a digit, kept), and the Afrikaans "Laai."
  heard as "Lie" on all ten attempts, rewritten "Laai nou.". A second,
  independent transcript of all 860 shipped takes then caught what edit
  distance lets through: four Afrikaans takes read the same wrong way every
  time ("Ons sit vas." as the question "Is dit vas?", "Hom verloor." as "Ons
  wil hoor"), rewritten in fuller forms ("Ons het vasgeval.", "Ek het hom
  verloor.", "Enjin is beskadig.", "Bevelvoerder is getref.") and rebuilt
  clean. The other takes under the bar are digits ("30 mil") and homophones
  (Danish "Pil" as "Peel", Brazilian "Ricochete" as "Rico 7", Afrikaans
  "Laai nou" as "Lie now", "enjin" as "engine"). Each pack is 215 takes,
  1.4–1.6 MB, the size of the existing ones. 38,521 credits (speech 36,649,
  transcription 1,872), auditions and the second transcript included.
- **2026-11-03, the crew's procedure and every mode in every language (lane
  crew-lines-269).** The owner: "more and better voice lines of more military
  terms and of things happeninng. more special terrms for ac 130, all the
  special moodes, in all the languages." A census of every bus event, frame
  edge and mode found the moments with no line or a wrong one (the crew radio
  section's table names the trigger of each): the fire
  command and its answers, APS and ERA either way, the drone's battery, link,
  recall and the counter-drone fight, enemy smoke, backing out, obstacles,
  jumps, the countdown, every mode's opening, its own moments and its results,
  and the AC-130's fire control. 69 new lines and 20 more takes on lines that
  had one, so a pack is 190 lines and 371 takes. Each language was written by
  a writer briefed on its army's register who first read that pack's shipped
  column (Bundeswehr Feuerkommando "Richtschütze, Wuchtgeschoss, Panzer" /
  "Erkannt", Russian «Наводчик, бронебойным, по танку» / «Цель вижу», British
  "Target stop", Japanese 目標よし, Hebrew מעיל רוח for the Trophy APS; NATO
  aircrews keep "Cleared hot", "Rifle" and "Danger close" inside their own
  sentences, the others use their own: «Работу разрешили», «Пуск», 着弾).
  Two class fixes came with it: the tank crew's lines in the AC-130 and in
  modes where they made no sense (the gunship's "Moving." and "We're
  outnumbered." at its start, the lone Juggernaut's "We're the last tank.",
  "Back in the fight." after every Turbo Ball goal, solo side counts in
  respawning modes) now resolve through `MODE_CREW` and `GUNSHIP_CREW`; and a
  round an APS stopped is no longer called a miss, nor an enemy's ERA "No
  penetration". `build-voices.mjs --append` built only the added takes (a full
  rebuild of a line re-picks among its cached attempts: the Afrikaans "Laai
  nou." came back a different take). A second, independent transcript of all
  2,652 new takes found 19 where the model said a phrase twice inside the call
  ("开球，开球，去抢球", "Rifle, rifle", "밀고 밀고 나간다") and edit distance
  had passed them, so the build now holds that repeat under the bar and reads a
  second transcript for it; the 69 new lines were rebuilt from the cache with
  it (4,211 credits: 22 takes re-rolled, those 19 and three more the second
  transcript caught, and three rewrites voiced; the Japanese "over" 遠弾 was
  read とおだん, now 目標を越えた、修正。). After it no take repeats
  and 6 sit under the bar, each heard as the script's sounds by three fresh
  transcripts: the transcriber spelling a homophone (後退 / 交代, 奪取 /
  ダッシュ, 帰投 / 祈祷) or hearing it right on the next pass ("Coups au but",
  표적 식별, 저거너트).
  Packs grew from 26.96 MB (1.41–1.77 MB each) to 52.45 MB (2.69–3.45 MB
  each), still loaded only for the crew's language, and the crew's pack now
  decodes at 16 kHz (the radio passes nothing above 4.6 kHz), about 40 MB
  where 24 kHz would have been 60. The lane cost 128,897 credits (119,731
  speech, 9,166 transcription) against its 3M cap.
- **2026-11-09, Air Support's lines in the world packs (crew-languages-270,
  for release 270).** Air Support added eight crew lines (`start_air_support`,
  the four `air_call_*`, `air_incoming`, `artillery_incoming`,
  `aircraft_downed`) to the 17 national packs; the 21 world packs, built
  beside it, had none, and a pack with no take of a line plays nothing. The
  owner approved the takes before the 270 preview: 336 (8 lines × 2 takes ×
  21 packs), so every pack is 198 lines and 387 takes. The packs are now
  2.69–3.66 MB (122.53 MB in all; Persian the largest), so soundAssets'
  per-pack cap is 4 MiB, the measure rounded up to the next MiB.
- **2026-11-04, crews in languages with no country in the game (lane
  crew-languages-270).** The owner: "add a bunch more crew radio lines for
  languages that might not have a country in the game but still can be applied
  as crew voices for international gamers! itd be a great feature and def one
  wed want to "flex" about." Twenty-one packs, each all 190 lines and 371
  takes, which no hull speaks by default and any player can choose
  (`WORLD_CREW_LANGUAGES`; the runtime section above). One writer per language
  worked from the en-US master, each line's moment and two or three shipped
  packs of nearby armies, take n the same call as en-US take n; a validator
  held the ids, take counts, script, digits and doubled phrases. Indonesian is
  `id-ID`: `id` is the script's line-id key and overwrote every line's id.
  Casting kept Voice Library voices whose own language is the crew's (a
  multilingual English voice lists Finnish or Greek as verified) and forced
  the language on the transcriber (auto-detection reads spoken Urdu as Hindi).
  One build process was ffmpeg-bound (`masterTake` runs five synchronous
  ffmpeg a take; about 14 takes a minute at a load of 700), so six builds ran
  side by side, each with its own state file (`COT_VOICE_STATE`), and their
  rows were merged. An independent transcript of all 7,791 takes flagged 59;
  three fresh transcripts each then sorted them. 21 takes were reworded and
  rebuilt, and each now reads as written: a Spanish "Motor dañado" said twice,
  a laugh before the Persian "نزدیک بود" and a groan before "Paso a través",
  the Greek "Έβαλαν γκολ" heard as a name, the Hungarian "Töltök" as
  "Csütörtök" (Thursday), the Czech "Za cílem" as "Za týden" (in a week) and
  seven Vietnamese calls ("Xe bị lật" came back as the English "Save me
  luck"). The rest stand: numbers the transcriber writes as digits, the exhale
  the armour-held lines direct ("steady, exhale"), and sound-alikes a fresh
  pass hears right. The 21 packs are 2.92–3.64 MB (69.6 MB; all 38 are
  122.04 MB) and decode at 16 kHz to 38.6–49.0 MB, Urdu (802 s) the longest of
  the 38. The radio now releases the pack it leaves (`assetLibrary.dropVoice`),
  so a phone holds one pack however many crews a player tries. The tree's
  `git ls-files` passed execFileSync's 1 MB default, so the five whole-tree
  listings (attribution audit, native-playables audit, public-repo hygiene,
  QA evidence manifest, asset provenance) read up to 64 MB. The lane cost
  372,951 credits (345,823 speech, 27,128 transcription; 10,368 of it the
  audition) against its 500k cap.
- **2026-11-03, the world, the vehicles and the modes (world-sfx-269).** The
  owner: "make a lot better sounds for everything ... all the special
  moodes". The audit (kept outside the repository)
  ranked 30 findings by how often a player hears them; the fixes go through
  exhaustive tables, so a new ground, gearbox, drive, hull class, mode, mode
  event, map or spot fails typecheck or `worldSounds.selftest.mjs` until it is
  named. Every track loop and engine band had shipped from its one take: the
  track loops' seams stepped up to 11 dB (now 0.01–1.8 dB, six to twelve takes
  each, the light set's sand and mud asked for body under the hiss), and the
  five engine bands that stepped 1.5–3.2 dB now step 0.03–1.1. Dirt roads (28
  of 33 maps) were asphalt under the tracks and under a round; they are earth.
  101 of 220-odd hulls shared one engine bank and two ran the wrong engine
  (/e100/ matched "type100"; the Strv 81 is a Centurion): a cold-war diesel bank
  for Leopard 1, AMX-30 and Challenger 1, the Magachs on the AVDS-1790. A pivot
  screeches as steel only on hard ground; a gearbox, a turret drive and a hull
  class are heard as themselves; every hull splashes into water and drains out
  of it; a crash sounds of what it struck (a barn's timber, a berm's earth, a
  building by its walls); a light vehicle explodes as one; roofs fall as their
  buildings (a slab, an earth roof, shingles); a pillbox, a concrete barrier and
  adobe walls break as their material. An APS intercept and a drone shot down
  played nothing; they are heard. The night has its own life. Five modes got
  their openers; the Horde's special waves, the Frontline's counter-attack,
  Turbo Ball's buoy for everyone and its reset, the flag by whose it is and an
  Infected ally turned got their sounds. 36 new assets, 19 families topped up
  to 3–5 variants, `scrape_loop` (no moment) and the flat `ui_ball_hit`
  removed; the cook-off loop (seams 4–8 dB) and the wreck fire (1.6–2.1 dB) re-picked from six takes (0.03 and
  1.0 dB): 513 assets and 949 files, 25.3 MB (from 23.5). 18,384 credits.
  Every explosion is judged by gun-reports-269's local ear proxy (YAMNet, the
  cannon rule: Explosion or Boom at least 0.1 and twice Gunshot): the light
  vehicle's explosion (heard as tools, steam, an engine; its prompt named the
  fuel going up), the burnout (rumble) and two of the APS intercept's takes
  failed it. Re-prompted and pinned, every shipped explosion passes (2.6–16.6×)
  and the Frontline barrage 6.6×. The cook-off loop read as rain before fire;
  it now reads fire, crackle, then explosion (its seam steps 1.15 dB).
  Pins (`sfx-picks.json`) keep `rubble_crunch`, `tree_fall`, `wire_snag` and
  the light snow track in the loudness receipt's range (`wire_snag`'s old takes
  1 and 2 crossed the true-peak ceiling once measured). The soft-ground scrub
  starts the first time it is heard: the rigs share the engine's seeded stream
  with the crew radio's take picks, and a loop starting on every hull moved
  which take the radio spoke. Every battle phase is a new battle to the engine:
  a room's rematch starts from the result screen with no Garage between, and
  kept the last battle's engines, alarms and rollout (no count, no opener, no
  horn). The reverb sends follow the settings channels (crew-lines' finding
  11): the voice pool, the vehicle rigs and the aircraft rigs each sent into
  the reverb past their bus gain, so Engine 0 or Combat 0 still played their
  reverb. The mixer now hands out one send per channel (`reverbSend(bus)`,
  scaled as the channel scales its buses) and keeps the reverb's input to
  itself; `reverbSends.selftest.mjs` walks the graph from every started source.
  Leaving the garage ends its scene on the battle phase edge: the battle's
  scene waits for the reveal or the rollout, and until then the hangar's bed
  and workshop spots ran on under the loading screen
  (`ambienceTeardown.selftest.mjs` drives a solo start, an online
  activation, a rematch and a cold boot's online battle down the app
  lifecycle's one phase writer; round 8 Y3 folded 269's
  `battleEntryAmbience.selftest.mjs` into it). The explosions carry the ear proxy's `explosion` class and sit on the
  verdict of record; `tools/audio-mix-balance.mjs` holds every asset on its
  loudest take (the loudness receipt's momentary maximum), so a gate no longer
  rides on the take the seeded stream drew. The first `sfx-smoke` on the boom
  banks found the calibre ladder inverted: every 17 cm take carried less of its
  energy under 150 Hz than every 76 mm take (0.51–0.70 against 0.70–0.77; its
  "huge sideways blast from the brake" came back a bright blast, and the
  engine turns a brake's blast by the row's brake anyway; "earth-shaking"
  still rumbled broadband). Re-prompted for plain depth, all 8 takes pass the
  ear proxy and the bank ships at a mean 0.82 against the 76 mm's 0.74
  (1,540 credits over two prompts). The ladder's pairs live in
  `tools/audio/gun-ladder.mjs`; the loudness receipt records each ladder
  bank's shipped low share (`low150`) and `sfxLoudness.selftest.mjs` holds
  the pairs on those means, so a bank generated or picked out of order fails
  in Node. In the browser `sfx-smoke` captures each ladder bank on every
  variant, held in turn, and compares the means (one held take compared two
  takes: the 17 cm's loudest is its brightest); every other scene holds the
  mix receipt's loudest takes (`tools/audio/held-takes.mjs`). It lands a
  popped turret through the fx clock's landing: since 2026-10-10 the turret's
  rigid body reports where it hits, and the smoke had still expected the
  landing from the destruction event.

- **2026-11-03, every calibre and its reload (gun-reports-269).** The owner:
  "better cannonn sounds for all calibers, interior sounds for shell reloads
  for different claibers". A census of every weapon the fleet fires
  ([audio-generation/weapon-census.md](audio-generation/weapon-census.md)) found
  the report chosen by the round's damage calibre rather than the gun (a
  Centurion 3's 20-pounder sounded as a 120 mm, an M46's 90 mm as a 105), a
  reload choreography chosen per vehicle rather than per weapon (a Bradley's TOW
  reload played an autocannon's box swap), loaders guessed from id patterns, and
  no bank of their own for the 35, 76, 84 and 100 mm, the 2A70, the rifled
  120 mm, the 152 mm howitzer and gun-launchers, the 165 and the 170 mm. The
  mechanism became one table keyed by bore and ammunition construction
  (Weapons, above), its keys from each vehicle's own spec and a generated census
  that fails typecheck for a weapon without a row, its loaders from the
  internal-layout registry. 107 assets were generated (676 takes, then 8 more
  for a roof gun's own report and 12 for two banks short of reports): every
  cannon bore's close, own-hatch, closed-turret and distant reports (the 90, 105,
  120 and 130 mm closes regenerated with words for their own gun; the 125 mm kept
  its 10-02 takes, the mix tuned on them, when none of its eight new takes
  measured as a report), each autocannon's and roof
  machine gun's own, closed-turret and distant report, the 35 mm close, and 26
  pieces of reload machinery weighed by calibre and construction. The scorer
  learnt three failure modes (quality.md): the distant echo cut as a second
  shot, a late-peaking blast outranking cracks, and a click shipped when fewer
  than two takes survived the cut. The Studio's films play the new banks by a
  calibre ladder (`CALIBRE_LADDER`); the grouped distant banks, the 152 mm
  close, the three own and three interior banks, the drum refill and the old
  charge ram retired. 18,874 credits.

- **2026-11-04, the cannons boom (gun-reports-269, reopened).** The owner: "for
  the gun sounds it still sounds like guns instead of tank cannons. reprompt it
  to get the booming cannon sound effects right, rocket effects right, and also
  all calibers and machine guns accordingly". Every gun, autocannon, machine-gun
  and rocket bank was regenerated by its bore class
  ([audio-generation/prompts.md](audio-generation/prompts.md#guns-what-each-class-is-the-boom-round-gun-reports-269-2026-11-04)):
  a cannon a concussive boom with its energy low and a long rolling echo, an
  autocannon a heavy thumping pop, the 12.7 and 7.62 mm one isolated round each
  that the engine fires at the gun's rate (the chug and the rattle), a rocket its
  motor, howitzers and gun-launchers a softer front, and each one's own-hatch
  and closed-turret version; the 125 mm's 10-02 takes were replaced with the
  rest. A local ear proxy, YAMNet
  ([audio-generation/quality.md](audio-generation/quality.md#the-ear-proxy-run-criticmjs-sfx-criticpy)),
  judges every file the build ships, as it ships (the mastered WebM of the
  take's cut), by a rule written before the trial: it fails all 19 sounds the
  owner rejected and passed the six pilot booms. The build ships a file only on
  a pass and records its verdict, take, cut and hash in
  `tools/audio/sfx-verdicts.json` (`sfxVerdicts.selftest.mjs` binds it to the
  bytes; the listening page reads it); the raw takes' verdicts only order the
  candidates. 102 banks, 281 files, every bank at its full slots: the machine
  guns as dry single rounds the engine fires at the gun's rate, the distant ones
  judged as that burst too. The cannon and autocannon presets are
  loudness-mastered with no transient shaping; `audio-mix-balance.mjs` no longer
  caps a near cannon's energy below 100 Hz at half or wants it 8 dB down after
  a quarter second (a rolling boom measures within 3 dB); the TOS-1A's rockets are heard one
  by one (`rocket_launch`, `rocket_launch_far`; sfx-coverage-283 retired the salvo banks);
  `tools/audio/layered-render.mjs` renders each row as the engine layers it.
  46,330 credits, the prompt pilots on the ship path included.

- **2026-11-03, impact materials (lane impact-materials-269).** The owner:
  "ricochets off ground shouldnt sound like metal". The engine chose an impact
  by its result and calibre alone, so every ricochet rang like sloped steel:
  off rubber skirts, tracks, wrecks, and off the running gear at ground level,
  where all 134 grazing 120 mm rods of a sample along three hulls' sides
  passed the track first and landed at a median 0.54 m. A round through a
  track, a skirt or a rack (`screen_pierce`) played nothing, a ground graze
  played the plunge, open earth rolled a rock 18 % of the time, and dirt
  rained onto water. Fixed in the mechanism above (the struck material picks
  every layer), with 32 new families: grazes per ground, the track, wheel,
  rubber, cage, stowage and wreck strikes, the ricochet's whine alone (under a
  steel strike only), driver and engine-bay spall (the fighting compartment
  keeps `pen_interior`), autocannon and supersonic near misses, bullets into
  sand, snow, mud, a road, a rubber skirt and a rack, and debris and hull
  patter per ground. 4,052 credits of sound generation (the first pass 3,668;
  a whine and a flyby crack re-prompted after every take came back as noise or
  a rush, 224; two bullet prompts re-written after their grit read as a second
  report, 160). The payload grew 1.15 MB (23.5 to 24.6 MB). Every one of its
  32 families ships pinned takes (`sfx-picks.json`), so the ranking that
  gun-reports-269 owns can change without changing what a strike sounds like
  (docs/audio-generation/quality.md). Each new strike, debris, hull-patter and
  spall asset keeps the playback policy of the one it replaced
  (`soundCues.ts`): without it a bullet into sand had carried like a shell's
  strike, 10 dB hot, uncapped and loud enough in the HDR window to duck the
  battle, which the in-game render of the listening page showed.
  Every shipped strike, spall and graze then went through gun-reports-269's
  YAMNet ear proxy, judged on the file that ships: 23 of 40 passed. 11 banks
  were re-pinned to takes that pass. Four were re-prompted: the wreck heard as
  a drum, the snow and sand grazes heard as a zipper, a fart and spray, and
  the driver's spall heard as a drum. That cost 580 more credits, 4,632 for
  the round; 64 of them were four more sand takes, after only two of the
  first eight passed once mastered. All 40 shipped files now pass
  (docs/audio-generation/quality.md).

- **2026-11-05, Air Support (lane air-support-270).** The owner: "call in 3
  differennt kinnds of airstrikes with their own special effects annd sounnt",
  then "keep and add artillery annd recon with the 3 airstrikes". Ten new banks
  (see Aircraft and mode sounds): three jet loops, the GAU-8 burst close and
  far, the shell and bomb whistles, the 500 lb blast, the crash and the
  targeted crew's alarm; reused the opener `jet_flyover`, the AC-130's orbit
  and reports, the HE bank for each 155 mm landing. Every new bank names an
  ear-proxy class written before its first take (`jet`, `gau8`, `incoming`,
  `alarm`; the blast and crash `explosion`) and ships only files that pass as
  shipped. Three prompts were rewritten after the proxy refused them (the
  whistles came back with their landings or as a siren, the bomber's loop as
  wind: docs/audio-generation/prompts.md). Eight crew lines in all 17 packs,
  two takes each (the mode's opening, four read-backs, the two calls out of a
  footprint, an aircraft down); an independent second transcript of all 272
  shipped takes caught two that read wrong every time (French "passe canon",
  Hebrew "בלייזר"), rewritten and rebuilt. Credits: 3,840 of sound generation
  (60 takes, then 30 more for the re-prompts), 16,723 of speech with the
  build's transcripts, about 320 for the second transcripts; 20,883 in all.
  The sound-effect payload grew 0.66 MB (33.7 to 34.3 MB; the selftest cap
  rose to 35 MB pending Main's ruling), decoded only in an Air Support battle;
  the voice packs grew about 3.2 MB across 17 languages.

- **2026-11-22, the round slides home (reload-sfx-275).** The owner: "can we add a
  sound effect to our reloading seqeucnes, that sounds different for all
  calibers, of a shell being slid in? its rly satifsying". The ram had been
  three recordings shared by weight class (the 76 and the 105 mm the same) at
  a rate between 0.88 and 1.15, the breech closing 0.6 s after it. Each ram
  is now a stroke derived from the round (Your own tank: loading and
  machinery, above): the slide, the push and the block slamming on the seat,
  on every loader make, two strokes for a two-piece round, and an autocannon's
  dry box refilled. Layered from shipped takes, no generation, no new asset;
  own crew only. The owner chose it from a nine-clip listening set rendered
  offline from the plans.

### Cost

Credits from the local ledger (`ledgerSpend()` in `elevenlabs.mjs`), both
rounds:

| Kind | First round | Feedback rounds | Total |
|---|---|---|---|
| Sound generation | 26,625 | 35,309 | 61,934 |
| Text-to-speech (casts, auditions, builds, re-rolls) | 9,029 | 11,688 | 20,717 |
| Speech-to-text verification | 1,718 | 2,115 | 3,833 |
| **All** | **37,372** | **49,112** | **86,484** |

The 2.0 revival (2026-10-06) added 5,280 credits of sound generation on the
owner's key (read from a file through `ELEVENLABS_API_KEY_FILE`): 1,639 of them
previewed the first take of every prompt and of the revised ones, the rest
bought the remaining takes.

The feedback rounds' sound generation is the regenerated interface, stingers
and foley, the distant armour hits (400), the aircraft and Infected sounds
(1,350), and the own-tank round (22,819: the own-gun reports and machinery,
the turret drive, every battlefield bed twice and ten of them again with four
takes, the hangar), the drone's hover and wind (528), the regenerated gun
reports (3,044), the AC-130 and mode packs (2,996) and the recordings that
replaced every synthesized sound (1,806); nearly all of their speech is the
serious recast and rebuild of all 13 packs (10,873), the re-rolls of doubled
calls (634), the incoming-drone call (172) and the nine lines for the tank's own
systems, the gunship and its drops (1,202).

Speech has billed one credit per character since 2026-10-14 (about eight times
the first rounds' rate), so the four packs of 2026-11-03 cost 38,521 credits:
a whole new pack (121 lines, 215 takes, its audition share,
re-rolls and a second transcript) is about 9,600.

crew-lines-269 (69 lines and 20 takes in all 17 packs, 2,652 takes) cost
128,897 credits: 119,731 of speech, 9,166 of transcription (the build's check,
its second transcript for repeats and the independent sweep); about 7,600 a
pack.

crew-languages-270 (21 whole packs, 7,791 takes) cost 372,951 credits: 345,823
of speech, 27,128 of transcription (the audition 10,368, the six builds, three
rounds of rewritten takes and the independent sweep); about 17,300 a whole
pack.

## Changing or extending it

Start from the [audio-generation skill](audio-generation/SKILL.md); the table
below is the short form.

| Task | Steps |
|---|---|
| Add a sound | Add a catalog entry → `npm run audio:sfx:generate -- --ids <id>` → `npm run audio:sfx:build -- --ids <id>` → play it from the engine (and add a cue override if its group default does not fit) → `node src/audio/soundAssets.selftest.mjs` (it checks every engine reference exists in the manifest) |
| Replace a weak take | Re-run `build-sfx --ids <id>` after adjusting the prompt or `takes`, or pin takes in `tools/audio/sfx-picks.json` (a rebuild that ships nothing keeps the old bank and exits 1) |
| Add or change a voice line | Edit `crew-lines.json` (all 38 languages, same number of variants) and its `VOICE_LINES` entry in `voiceLines.ts` → `npm run audio:voices:build -- --lines <id>` |
| Rebuild one language | `npm run audio:voices:build -- --langs de` |
| Re-roll flagged takes | `npm run audio:voices:build -- --langs ja --lines firing --attempts 10` (earlier attempts come from the cache; the shipped packs used this on their flagged lines, so rebuild those lines with the same flag to reproduce them) |
| Remove a sound | Delete its catalog entry and run `build-sfx`: assets dropped from the catalog leave the manifest and the disk |
| Remove a voice line | Delete it from `crew-lines.json` and `VOICE_LINES`, then run `build-voices` (even with a `--lines` filter that matches nothing): lines dropped from the script leave every pack and the manifest |
| Give a control its sound | Add `data-ui-sound="click|tab|select|toggle|slider|back|confirm|vehicle"` (or `none`) to the element |
| Recast a language | `voice-casting.mjs --search`, audition with `voice-audition.mjs --candidates <file> --langs <lang>`, update `crew-voices.json`, rebuild the language |
| Retune the mix | `mixPolicy.ts` (levels, HDR, snapshots, budgets), `soundCues.ts` (per-asset distance laws and caps), then the mix-balance probe |

All generation commands need `ELEVENLABS_API_KEY` or `ELEVENLABS_API_KEY_FILE`.
Partial rebuilds only touch the named assets or lines (take files are matched
exactly, so a rebuild of `fire` never deletes `fire_out`).

## Verification

Headless selftests (all in `npm test`):

| Test | Covers |
|---|---|
| `src/audio/audioMath.selftest.mjs` | distance law, air absorption, atmospheres, delay, Doppler, crossfades, listener frame and pan side |
| `src/audio/vehicleAudioProfiles.selftest.mjs` | powertrain mapping, families, crews, loaders, drives |
| `src/audio/weaponAudio.selftest.mjs` | bore classes, ordering, report trims, reload choreography |
| `src/audio/vehicleAudioModel.selftest.mjs` | idle, gearboxes, no gear hunting, turbine spool, braking, scrub, landings, stalls |
| `src/audio/soundAssets.selftest.mjs` | manifests against files, every engine reference, families, tracks, scenes, packs, payload budgets, and no oscillator anywhere in the sound engine or the HUD |
| `src/audio/assetLibrary.selftest.mjs` | pinning, eviction and reload, voice bytes, the mobile variant cap |
| `src/audio/crewVoice.selftest.mjs` | all 38 selectable packs (21 with no country: never a nation's default, each overriding every nation), national/fixed resolution, flags, own-language names and localized labels, legacy migration, invalid stored values |
| `src/audio/crewRadio.selftest.mjs` | radio discipline, interrupts (a report cuts flavour), stale drops, every pack carrying every line and a missing take staying silent, damage, live switching and cold-pack behavior, the recorded key-up, release and net static (and silence, never a tone, while they decode) |
| `src/audio/voiceTriggers.selftest.mjs` | all 109 crew lines from their game moments through the real engine (shot results back to back, the reasoning exchange after a Chain of Thought, our systems, the drone, the gunship, supply drops, objectives, hits, mobility, the count, results), a second battle's smoke, and no sound or crew chained in for another |
| `src/audio/audioEngine.selftest.mjs` | the engine against the shipped manifests: rigs, crews, scenes, weapon layering and delay, HDR trim, the punch and low layers, reloads, hits, edge cases, destruction, concussion, our hits (distant bank, own-hit law, no marker), the gunner's calls and misses, our own report and recoil, the drum refill, the turret start, kill-cam, panning, scope, aircraft (gunship, enemy and own drones), mode events, interface sounds and their dedupe, the cabin alarms, the sixth-sense lamp and the loading bed, no oscillator in a whole session, rig ownership near our hull, late adoption, pause, garage |
| `src/audio/lazyAudio.selftest.mjs` | deferred engine; the facade makes no sound of its own |
| `src/audio/countdownAudio.selftest.mjs` | the countdown through the real frame owner, rollout runtime and engine: our hull (its start-up once), the other tanks and the world sound from the count, master and channel volume and mute apply during it, nothing of a weapon before the rollout, 3-2-1 ticks and one horn solo and network, a late join rolling out silently, the presence set decoding before the combat banks, the front lane, the start-up waiting for its recording, the loader's bed kept to the reveal |
| `src/audio/propSounds.selftest.mjs` | every world kind (the kits, the light buildings, the sandbags, the poles, the AA guns, the trees) has its own prop sound and every asset ships; the old regex's slips stay fixed; topples land with the hinge; `props.ts` reports the poles and the loose knocks through the seam |
| `src/audio/audioRevival.selftest.mjs` | the engine on the shipped manifests: a pole's snap, wires and landing in time, a haycart, a knocked drum (and its rate), the fuel drum, a silent cone; the rebuilt maps' beds and layers; flyovers by era and by named type; bells from the nearest tower in earshot, rare, held by the fighting until 25 s of quiet, Orthodox and campanile bells, none where none ring or in the garage |
| `src/audio/sfxLoudness.selftest.mjs` | each measured asset's files against `tools/audio/sfx-loudness.json` by SHA-256: duration, channels, WebM/Opus container, loudness and true peak on the mastering preset |
| `src/audio/interfaceSounds.selftest.mjs` | the control classifier (tabs, tank cards, options, toggles, back, primary, sliders, opt-outs, menus) and the delegated listeners |
| `src/audio/soundCensus.selftest.mjs` | the sound census (`soundCensus.ts`): every event a player can hear in every mode, derived from the code (the engine's and the crew's subscriptions, every bus emit, the mode and Air Support event types, the battle facts, the round motors, the aerial rigs), has a row with recordings the manifest ships, a crew line, or the event that carries its sound; the ability rows' modes match each mode's rules; it prints the rows another lane still wires (`--strict` counts them as silent); its controls (one row dropped, one recording unknown) must fail |

Browser probes use the machine-wide GPU capture lock; set
`COT_SHOTS_LOCK_TIMEOUT_MS=10800000` on a busy machine.
`crew-voice-picker.browser.selftest.mjs` takes the capture lease and starts its
own Vite server.

| Probe | Checks |
|---|---|
| `node tools/audio-mix-balance.mjs` | garage audibility; gunfire at 15/150/400 m and our own gun over the idle battle bed on their loudest 100 ms (14/10/4 and 16 dB), and a near crack's peak (22 dB); each shot's anatomy from its arrival (a near cannon must crack: rise ≤ 15 ms, ≤ 50 % low body) and soft-clip hits; the radio at least 12 dB over the bed and at most 4 dB over a near cannon; sound starts and radio lines per second in live combat; the drone in flight (the listener rides it, its motors lead, the feed brightens); an AC-130 battle (the opener, the cabin, the howitzer and its case) |
| `node tools/sfx-smoke.mjs` | every scene's assets, the calibre ladder, the distance crossfade and propagation delay, routing, jitter, volley headroom (battle held frozen) |
| `node tools/voice-smoke.mjs` | the national crew, live language switching through the bus and the Sound tab, every pack through the radio chain |
| `node tools/crew-voice-picker.browser.selftest.mjs` | the crew voice picker on the real Settings, on a touch phone and a desktop: National crews first, every pack a language row with no flag, the phone sheet inside the viewport, and a real touch drag (the wheel on desktop) reaching, choosing and storing the last row and an RTL row |
| `node tools/audio-probe.mjs` | the full event, voice and bus matrix with recordings |
| `node tools/audio-spatial-killcam-probe.mjs` | arcade/sniper perspective, cannon and engine distance falloff, rams, the kill-cam replay |
| `node tools/pause-probe.mjs` | the pause duck and resume |
| `node tools/audio/sound-census-receipt.mjs [--families=…] [--mute=<id>]` | the census played, not declared: per mode family (equipment, drum, missile, rocket, boost, drone, gunship, range) a fixed-seed battle on the airfield, the real keys, and the recordings the engine started (`__COT_AUDIO.sfxLog`, and `rigLog` for the rigs' loops); one hold a family; `--mute` refuses one recording's files and must fail its family |

## Known limits

- Browsers without WebM/Opus decode (Safari before 17.4) are silent: there are
  no synthesized fallbacks.
- `/audio/` files are revalidated by ETag (only hashed `/assets/` are
  immutable), so a regenerated file with the same name is picked up on the next
  load at the cost of a revalidation per file.
- The sound-generation model has no seed: rebuilding with an unchanged prompt
  reuses the cache, but regenerating without it produces different takes.
- The renderings were written for each army's register and checked by
  speech-to-text, not by native speakers or veterans; corrections go in
  `crew-lines.json`. The two takes flagged until 2026-10-13 are re-rolled: the
  near-miss call's delivery no longer asks for an exhale (the Chinese pack
  rebuilt with it), and the Hebrew goal call is two words in both takes ("גול
  נכבש", "שער לטובתנו"). Homophones the transcriber spells differently remain
  flagged and are harmless (the Chinese "近失弹" heard as "进食蛋").
- A press before the boot-idle warm has run (the first frame plus an idle
  slot) stays silent; one that finds its sound still decoding waits at most
  120 ms.
- The jungle and mangrove beds still carry most of their energy above 6 kHz
  (drips, leaves and faint insects; 71 % and 75 %, down from 99 %).
- Bells ring only from towers the world has placed: Verdant's church, Saltwind's
  campanile and the Podhale belfry arrive with the landmarks lane, and a map
  without a tower in earshot stays silent. The front's flyover event does not
  name its aircraft yet, so a map with fighters and bombers picks between their
  sounds at random until it does.
- **2026-10-19, the AC-130's kill calls (lane ac130-fx-228).** The gunship crew
  confirms its own kills: `gunship_kill` ("Good hit. Target destroyed." /
  "Splash. Target down.") and `gunship_double` ("Second target destroyed." /
  "Another one down. Good effect."), the gunner's voice in all 13 languages, two
  takes each (1,754 credits, 0 flagged takes). The engine picks them by the
  kill's source, which the authority stamps on `tank:destroyed`
  (`sim/aerialCombat.ts` `killSourceOf`): an `ac130` kill is the gunship crew's
  call, never the tank crew's `target_destroyed` / `double_kill`
  ("Tank knocked out.", "Target stop.").
