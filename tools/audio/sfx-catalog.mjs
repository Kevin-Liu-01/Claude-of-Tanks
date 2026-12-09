// tools/audio/sfx-catalog.mjs — the sound-effect design catalog: every
// generated asset, the ElevenLabs prompt it is generated from, how many
// playable variants ship, how many takes are generated to choose them from,
// and the mastering preset it is processed with.
//
// Prompt rules (ElevenLabs guidance + what survived the pilots):
//   - one concrete event per prompt; layering happens in the engine, not here;
//   - name the perspective (close exterior / interior / far away) and the
//     material, and end with the exclusions that keep layers separable;
//   - loops say "seamless loop" AND set loop:true; one-shots say "one-shot".
//
// Fields: id, group, prompt, dur (s), inf (prompt_influence), loop, variants
// (shipped), takes (generated; ≥ variants), proc (mastering preset in
// process-audio.mjs), ch ('mono' for every 3D emitter, 'stereo' for beds/UI),
// shape ([holdMs, tauMs, floorDb] for master.mjs's transient designer: gun
// reports decay from their crack instead of holding a blast body).

const NO_MUSIC = 'no music, no voices';
const FIELD = 'High-quality professional field recording';

/**
 * Impacts need the same framing the gunshot pilots proved: an explicit "sound
 * effect" with a loud, hard attack. Applied to every punchy one-shot unless an
 * entry opts out (debris rain, collapses and other slow-onset events).
 */
function punchy(prompt) {
  return `Sound effect: ${prompt.replace(/^One-shot of /, '')} Very loud, with an immediate hard attack.`;
}

/** Shorthand for an entry. */
function sfx(id, group, prompt, dur, { inf = 0.45, loop = false, variants = 1, takes = variants, proc = 'oneshot', ch = 'mono', punch = proc === 'impact', shape = null, critic = null, burst = null } = {}) {
  const text = punch ? punchy(prompt) : prompt;
  return Object.freeze({ id, group, prompt: text, dur, inf: punch ? Math.max(inf, 0.6) : inf, loop, variants, takes, proc, ch, ...(shape ? { shape } : {}),
    // the ear proxy's class (tools/audio/sfx-critic.py) and, for a weapon heard in bursts, its render: [rounds, gap s]
    ...(critic ? { critic } : {}), ...(burst ? { burst } : {}) });
}

// ------------------------------------------------------------ main guns ---
// A tank cannon booms (gun-reports-269, owner 2026-11-04: "it still sounds like guns instead of tank cannons. reprompt it
// to get the booming cannon sound effects right"). Until then every report here was asked for as "Gunshot sound effect …
// an instantaneous crack" and judged on its crack, so every step chose a rifle's signature. A cannon is a concussive
// muzzle blast: a deep boom with most of its energy low, a pressure thump felt in the body and a long rolling echo; the
// crack is only the front edge of it, and the bigger the bore, the lower and longer the boom. The ear proxy
// (tools/audio/sfx-critic.py, `critic`) holds every take to it.
const REAL = `Realistic documentary field recording, not cinematic, no explosion, no rumble swell, no debris, ${NO_MUSIC}. One isolated shot.`;
// The prompt pilots (2026-11-04, the critic's verdicts): "like heavy artillery fire … a long rolling echo" drew cinematic
// trailer hits the classifier heard as Music; "much deeper and louder than a rifle" drew real gunshots (a word in a
// prompt is followed, negated or not); a field recording "like a big artillery piece going off nearby … deep thunder
// rolling away … real documentary sound, not a movie effect" passed six takes of six.
const DOCUMENTARY = `Real documentary sound, not a movie effect, ${NO_MUSIC}.`;

/** The API rejects a prompt over 450 characters: fail here, before any credit is spent. */
function short(entry) {
  if (entry.prompt.length >= 450) throw new Error(`${entry.id}: prompt is ${entry.prompt.length} characters (under 450)`);
  return entry;
}

// Every cannon class the fleet fires (src/audio/weaponAudio.ts WEAPON_ROWS, keyed bore/construction): the close report
// 30 m away, the crew's own from the open hatch, the closed turret's, and the distant boom.
// [asset prefix, the gun, its boom (bigger bore: lower and longer), size]
const GUN_REPORTS = [
  ['gun_76', '76 mm light-tank gun with a muzzle brake', 'a hard, punchy boom, lighter than a big tank gun, with a harsh side blast from the brake', 'light'],
  ['gun_84', '84 mm long-barrelled tank gun', 'a hard, full boom with a sharp front edge', 'light'],
  ['gun_90', '90 mm tank gun with a muzzle brake', 'a heavy boom with a harsh side blast from the brake', 'light'],
  ['gun_100', '100 mm tank gun', 'a heavy, deep boom', 'medium'],
  ['gun_100lp', 'short low-pressure 100 mm gun on an infantry vehicle', 'a hollow, blunt boom with a soft front, lighter than a tank gun', 'medium'],
  ['gun_105', '105 mm tank gun', 'a heavy, deep boom with a hard front', 'medium'],
  ['gun_120', '120 mm smoothbore tank cannon', 'a huge, deep boom', 'heavy'],
  ['gun_120r', '120 mm rifled tank gun', 'a huge, deep, rounder boom', 'heavy'],
  ['gun_125', '125 mm smoothbore tank cannon', 'a huge, deep, hard-hitting boom', 'heavy'],
  ['gun_130', '130 mm smoothbore tank cannon', 'an enormous, very deep boom', 'heavy'],
  ['gun_152h', '152 mm short tank howitzer', 'an enormous, dull, thunderous howitzer boom with a soft front and a long low roll', 'superheavy'],
  // 270: the T95's fictional 152 mm, a long naval gun in a tank's ball mount
  ['gun_152n', '152 mm long naval gun with a muzzle brake in a heavy tank', 'a colossal, deep, hard-hitting boom', 'superheavy'],
  ['gun_152gl', '152 mm short wide-bore gun-launcher', 'a deep, hollow boom from the short wide barrel, a soft front', 'superheavy'],
  // (two comparisons in a row, "a soft, blunt front, like heavy artillery", passed 2 of 16 as shipped; plain, 8 of 8)
  ['gun_165', '165 mm short demolition gun', 'a colossal, deep, thudding boom', 'superheavy'],
  // (world-sfx-269: "a huge sideways blast from the brake" came back a bright blast, every take under the 76 mm below
  // 150 Hz and the calibre ladder inverted; "earth-shaking" still rumbled broadband (0.75–0.83 under 150 Hz, level with
  // the 76 mm in the game's capture). The engine turns a brake's blast by the row's brake, so the boom is all depth.)
  ['gun_170', '170 mm long heavy gun with a muzzle brake', 'a colossal, very deep boom', 'superheavy'],
  // release 269 (owner 2026-11-04, the Russian 152 mm line): the three long 152 mm smoothbores, each its own row
  ['gun_152lp83', '152 mm long smoothbore tank cannon', 'an enormous, very deep, hard-hitting boom', 'superheavy'],
  ['gun_152_2a73', '152 mm smoothbore tank cannon in an armoured casing', 'an enormous, deep, thudding boom', 'superheavy'],
  ['gun_152_2a83', '152 mm long high-velocity smoothbore tank cannon', 'a colossal, very deep boom with a hard front', 'superheavy'],
];
// The recoil past the loader: lighter guns clack, the big ones slam; the distant boom by size.
const RECOIL = { light: 'a hard steel clack', medium: 'a heavy steel slam', heavy: 'a violent heavy steel slam', superheavy: 'a violent, massive steel slam' };
const FAR_BOOM = { light: 'a deep, muffled boom', medium: 'a heavy, deep boom', heavy: 'a huge, low boom', superheavy: 'an enormous, low boom' };
const LONG = { light: 4.5, medium: 5, heavy: 5, superheavy: 5.5 };
// Banks where fewer takes than variants passed the critic in the first full run get more (their prompts pass, at a lower rate).
const MORE_TAKES = {
  gun_76_close: 14, gun_76_own: 12, gun_105_own: 12, gun_165_own: 12, gun_152h_own: 12, gun_152gl_own: 12, gun_152gl_interior: 10,
  // release 269: the 152 mm line's hatch reports, at the other 152 mm banks' rate
  gun_152lp83_own: 12, gun_152_2a73_own: 12, gun_152_2a83_own: 12,
  ac_30_close: 16, ac_20_own: 12, ac_25_own: 12, ac_30_own: 24,
  // banks whose takes the ear proxy passed fewer than their variants, topped up
  ac_20_close: 16, ac_25_close: 16, ac_35_close: 16, ac_40_close: 20, ac_50_close: 16, ac_40_own: 40, ac_50_own: 14,
  ac_20_interior: 20, ac_25_interior: 20, ac_40_interior: 20, ac_25_far: 16, ac_30_far: 16, ac_35_far: 16,
  // a dry machine-gun round passes as a burst at the gun's rate in a quarter to a third of its takes, as shipped
  mg_heavy_close: 32, mg_rifle_close: 32, mg_heavy_own: 24, mg_rifle_own: 32,
};

const gunReports = GUN_REPORTS.flatMap(([id, gun, boom, size]) => [
  short(sfx(`${id}_close`, 'weapons',
    `Field recording of a ${gun} firing one round, like a big artillery piece going off nearby: ${boom}, a concussive blast wave, deep thunder rolling away across open country. ${DOCUMENTARY}`,
    LONG[size], { inf: 0.6, variants: 3, takes: MORE_TAKES[`${id}_close`] ?? 8, proc: 'cannon', critic: 'cannon' })),
  short(sfx(`${id}_own`, 'weapons',
    `Field recording of a ${gun} firing one round, heard from its own open turret hatch, like a big artillery piece going off beside you: ${boom}, a blast wave slamming the chest, the breech recoiling with a heavy steel clank, deep thunder rolling away. ${DOCUMENTARY}`,
    LONG[size], { inf: 0.6, variants: 3, takes: MORE_TAKES[`${id}_own`] ?? 6, proc: 'cannon', critic: 'cannon' })),
  short(sfx(`${id}_interior`, 'weapons',
    `Field recording inside the closed steel turret of a tank as its own ${gun.replace(/ (on an? [a-z -]+|with a muzzle brake)$/, '')} fires: a massive muffled boom through the armour, a pressure thump in the ears, the breech recoiling past with ${RECOIL[size]}, the hull ringing, a low rumble after. No outside echo. ${DOCUMENTARY}`,
    3, { inf: 0.55, variants: 2, takes: MORE_TAKES[`${id}_interior`] ?? 5, proc: 'weapon-close', critic: 'interior' })),
  short(sfx(`${id}_far`, 'weapons',
    `Field recording of a ${gun} firing about one kilometre away, like distant artillery: ${FAR_BOOM[size]}, deep thunder rolling across the hills. ${DOCUMENTARY}`,
    5.5, { variants: 2, takes: 4, proc: 'weapon-far', critic: 'cannon-far' })),
]);

const weapons = [
  ...gunReports,
  // The punch under a close report (2026-10-03, replacing the rendered pressure pulse): the air slam a crack
  // alone lacks, felt as much as heard, and the suck of air behind it. Layered under the report by bore.
  ...[
    ['blast_punch_light', 'a heavy machine gun firing a single round', 'one instant, tight, dry punch of air, a short thump with a quick suck-back', 0.6, [4, 32, -26]],
    ['blast_punch_medium', 'a 30 mm autocannon firing a single round', 'one instant, hard, punchy thump of air, a tight low whump with a quick suck-back', 0.8, [5, 48, -25]],
    ['blast_punch_heavy', 'a large tank cannon firing', 'one enormous, instant, chest-thumping punch of air, a deep low whump with the air sucked back after it', 1.2, [8, 75, -24]],
  ].map(([id, gun, punch, dur, shape]) => sfx(id, 'weapons',
    `Sound effect: the concussive pressure wave of ${gun}, felt from right beside it: ${punch}, over in a fraction of a second. Only the pressure punch: no crack, no echo, no explosion, no debris, no ringing, no metallic clank. Very loud, with an immediate hard attack. ${NO_MUSIC}.`,
    dur, { inf: 0.7, variants: 3, takes: 12, proc: 'punch', shape })),
  sfx('tail_open', 'weapons', `One-shot echo tail only of a distant gunshot over open fields: no initial blast, a soft diffuse rolling reverberation decaying over four seconds. ${NO_MUSIC}.`, 4, { variants: 2, takes: 2, proc: 'tail' }),
  sfx('tail_urban', 'weapons', `One-shot echo tail only of a gunshot between concrete buildings in a ruined town: no initial blast, sharp slap-back echoes then a long low reverberant tail. ${NO_MUSIC}.`, 4, { variants: 2, takes: 2, proc: 'tail' }),
  sfx('tail_mountain', 'weapons', `One-shot echo tail only of a gunshot in a mountain valley: no initial blast, distinct delayed echoes bouncing off cliffs, long decay. ${NO_MUSIC}.`, 4.5, { variants: 2, takes: 2, proc: 'tail' }),
  sfx('tail_forest', 'weapons', `One-shot echo tail only of a gunshot in a dense forest: no initial blast, a short dense diffuse reverberation dying in the trees. ${NO_MUSIC}.`, 3.5, { variants: 2, takes: 2, proc: 'tail' }),
];

// ----------------------------------------------------------- autocannons ---
// Heavy thumping pops (owner 2026-11-04): one round each (the engine fires the burst at the gun's own rate, and the
// critic judges the burst render too). [prefix, bore, its thump, cyclic interval in the simulation (s)]
const AUTOCANNONS = [
  ['ac_20', '20 mm', 'a hard, punchy bang', 0.21],
  ['ac_25', '25 mm chain gun', 'a hard, punchy thump', 0.36],
  ['ac_30', '30 mm', 'a heavy, thumping pop', 0.38],
  ['ac_35', '35 mm', 'a heavy, booming thump with a blast from its muzzle brake', 0.5],
  ['ac_40', '40 mm', 'a deep, booming thump', 0.44],
  ['ac_50', '50 mm', 'a deep, heavy boom', 0.56],
];
const acReports = AUTOCANNONS.flatMap(([id, bore, thump, gap]) => [
  short(sfx(`${id}_close`, 'weapons',
    `Field recording of a ${bore} autocannon on an armoured vehicle firing one round, like a small artillery piece going off nearby: ${thump}, a deep punch and a short low boom, the mechanism clanking. ${DOCUMENTARY} One round.`,
    2.2, { inf: 0.7, variants: 4, takes: MORE_TAKES[`${id}_close`] ?? 8, proc: 'autocannon', critic: 'autocannon', burst: [5, gap] })),
  short(sfx(`${id}_own`, 'weapons',
    `Field recording of the ${bore} autocannon of an infantry fighting vehicle firing one round, heard from the open hatch beside it, like a small artillery piece: ${thump}, a pressure punch in the chest and a short low boom, the bolt cycling with a steel clatter. ${DOCUMENTARY} One round.`,
    2.2, { inf: 0.7, variants: 3, takes: MORE_TAKES[`${id}_own`] ?? 6, proc: 'autocannon', critic: 'autocannon', burst: [5, gap] })),
  short(sfx(`${id}_interior`, 'weapons',
    `Field recording inside the closed turret of an infantry fighting vehicle as its own ${bore} autocannon fires one round: a hard, heavy bang muffled by the armour, the gun recoiling and the bolt clanking, a spent case clinking on the floor. No outside echo. ${DOCUMENTARY} One round.`,
    1.8, { inf: 0.7, variants: 3, takes: MORE_TAKES[`${id}_interior`] ?? 12, proc: 'autocannon', critic: 'interior' })),
  short(sfx(`${id}_far`, 'weapons',
    `Field recording, about 700 metres away: a ${bore} autocannon on an armoured vehicle fires one round, like a small distant artillery piece: a low, muffled bang and an echo rolling back off the hills. ${DOCUMENTARY} One round.`,
    2.4, { inf: 0.7, variants: 3, takes: MORE_TAKES[`${id}_far`] ?? 8, proc: 'weapon-far', critic: 'cannon-far' })),
]);
const autocannons = [...acReports];

// -------------------------------------------------------- machine guns ---
// The 12.7 mm is a slow, deep chug and the 7.62 mm a fast mechanical rattle (owner 2026-11-04): one round each, the
// engine firing them at the gun's rate (roof stations: 0.12 s and 0.09 s), the critic judging the burst. A prompt that
// names a burst gets one (rounds 0.08 s apart, cut to a click), so the close and hatch rounds are one isolated shot,
// dry: a round with "a short outdoor echo" passed as a burst about once in 36 takes as shipped, "very short, tight and
// dry, no echo" 2-6 in 8 (the map's own tail closes the burst in game).
const DRY_ROUND = 'very short, tight and dry, no echo. No music, no voices. One single round.';
const machineGuns = [
  ...[
    ['mg_heavy', '.50 calibre heavy machine gun', 'a deep, heavy report and the heavy metallic clack of the bolt', 'a heavy, muffled thud through the roof armour and the dull clack of its bolt', 'a distant, muffled, deep report and a faint heavy clack', 600, 1.4, 0.12],
    ['mg_rifle', '7.62 mm machine gun', 'a short, sharp report and the fast mechanical clack of the action', 'a dull, muffled knock through the roof armour and a quick click of its action', 'a distant, muffled, sharp report and a faint mechanical clack', 400, 1.1, 0.09],
  ].flatMap(([id, gun, close, inside, far, metres, dur, gap]) => [
    short(sfx(`${id}_close`, 'weapons', `Sound effect: one isolated single round fired from a ${gun}, heard beside it: ${close}, ${DRY_ROUND}`, 1, { inf: 0.75, variants: 4, takes: MORE_TAKES[`${id}_close`] ?? 8, proc: 'gunshot', critic: 'mg', burst: [8, gap] })),
    short(sfx(`${id}_own`, 'weapons', `Sound effect: one isolated single round fired from a ${gun} on a tank's roof mount, heard from the open hatch right beside it: ${close}, ${DRY_ROUND}`, 1, { inf: 0.75, variants: 3, takes: MORE_TAKES[`${id}_own`] ?? 6, proc: 'gunshot', critic: 'mg', burst: [8, gap] })),
    short(sfx(`${id}_interior`, 'weapons', `Sound effect: heard inside a closed tank turret as the ${gun} on the roof above fires one round of a burst: ${inside}. No outside echo. ${NO_MUSIC}. One round.`, dur, { inf: 0.75, variants: 3, takes: 6, proc: 'gunshot', critic: 'interior' })),
    // far off it is still heard as a burst: a round with its own echo smeared at the gun's rate (0 of 6 shipped passed)
    short(sfx(`${id}_far`, 'weapons', `Sound effect: one isolated single round fired from a ${gun}, heard about ${metres} metres away: ${far}, short and dry, no echo. No music, no voices. One single round.`, 1, { inf: 0.7, variants: 3, takes: MORE_TAKES[`${id}_far`] ?? 16, proc: 'weapon-far', critic: 'mg', burst: [8, gap] })),
  ]),
];

// ------------------------------------------------------------ launchers ---
// Rockets and missiles (owner 2026-11-04: "rocket effects right"): the ignition, the motor's roar or hiss and the flight
// whoosh, continuous; an ATGM pops, then its motor lights; the TOS-1A ripples a salvo.
const MOTOR = `Continuous, no silence, no gunshot, ${NO_MUSIC}.`;
// A missile's flight, named without its launch: every failing launch take was heard as an explosion with a gunshot
// next, and naming a gunshot, even to forbid it, pulls a take toward one.
const FLIGHT = `Continuous, no silence, ${NO_MUSIC}.`;
const launchers = [
  short(sfx('missile_launch_own', 'weapons', `Sound effect: a guided missile's rocket motor roaring to life on the launcher right above you and streaking away: a fierce rushing roar and a long tearing hiss, like a jet blasting past, the whoosh fading into the distance. ${FLIGHT}`, 3.5, { inf: 0.6, variants: 2, takes: 8, proc: 'weapon-close', critic: 'rocket' })),
  short(sfx('atgm_launch', 'weapons', `Field recording of an anti-tank guided missile launched 30 metres away: the rocket motor igniting with a loud roaring rush and a long tearing hiss, the missile whooshing away and its roar fading into the distance over several seconds. ${DOCUMENTARY}`, 4, { inf: 0.6, variants: 3, takes: 12, proc: 'weapon-close', critic: 'rocket' })),
  sfx('missile_flight_loop', 'weapons', `Seamless loop of a guided missile rocket motor in flight: steady roaring hiss with a thin whistle, constant intensity. ${NO_MUSIC}.`, 4, { loop: true, variants: 1, takes: 2, proc: 'loop' }),
  short(sfx('rocket_salvo', 'weapons', `Sound effect: a heavy multiple rocket launcher firing a salvo, heard 50 metres away: a rapid rippling sequence of rocket launches, each a deep thump of ignition and the tearing roar of its motor, overlapping whooshes screaming away overhead, then a rumbling fade. ${MOTOR}`, 6, { inf: 0.55, variants: 2, takes: 6, proc: 'weapon-close', critic: 'rocket-salvo' })),
  short(sfx('rocket_salvo_far', 'weapons', `Sound effect: far off, about two kilometres away, a heavy multiple rocket launcher firing a salvo: a long rolling roar of rocket motors rushing across the sky one after another, rumbling and fading. ${FLIGHT}`, 6, { inf: 0.6, variants: 2, takes: 8, proc: 'weapon-far', critic: 'rocket-salvo' })),
  sfx('smoke_launcher', 'weapons', `One-shot of tank smoke grenade dischargers firing: a rapid volley of four hollow pops. ${FIELD}, ${NO_MUSIC}.`, 2, { variants: 2, takes: 3, proc: 'oneshot' }),
  sfx('smoke_burst', 'weapons', `One-shot of a smoke grenade bursting in the air: soft dull pop and a billowing hiss of smoke. ${FIELD}, ${NO_MUSIC}.`, 2.5, { variants: 2, takes: 2, proc: 'oneshot' }),
];

// ------------------------------------------------- loading and mechanisms ---
const TURRET = 'close-miked inside a tank turret, weighty steel with crisp mechanical detail';
const mechanisms = [
  sfx('gun_recoil_mech', 'mechanism', `One-shot inside a tank turret right after its main gun fires: the breech recoils and runs back into battery with a heavy steel slam, a hydraulic buffer hiss and loose equipment rattling, ${TURRET}. ${NO_MUSIC}.`, 2, { variants: 3, takes: 4, proc: 'foley' }),
  sfx('breech_open', 'mechanism', `One-shot of a tank gun's semi-automatic breech block dropping open after firing: a heavy steel slide and a weighty metallic clack, ${TURRET}. ${NO_MUSIC}.`, 1, { variants: 2, takes: 4, proc: 'foley' }),
  sfx('breech_close', 'mechanism', `One-shot of a tank gun's breech block slamming shut on a fresh round: a crisp, weighty, satisfying steel clack, ${TURRET}. ${NO_MUSIC}.`, 1, { variants: 3, takes: 5, proc: 'foley' }),
  sfx('latch_ready', 'mechanism', `One-shot of a tank gun locked and ready to fire: the loader snaps the safety lever over with a firm double clack of heavy steel, ${TURRET}. ${NO_MUSIC}.`, 1, { variants: 2, takes: 4, proc: 'foley' }),
  sfx('case_eject_brass', 'mechanism', `One-shot of a huge spent brass tank gun case thrown out of the breech onto the steel turret floor: a heavy clang and a hollow rolling rumble as it settles, ${TURRET}. ${NO_MUSIC}.`, 1.8, { variants: 2, takes: 4, proc: 'foley' }),
  sfx('case_eject_stub', 'mechanism', `One-shot of the spent metal stub base of a tank round kicked out of the breech: a dull metallic clunk and a short skittering rattle across steel, ${TURRET}. ${NO_MUSIC}.`, 1.2, { variants: 2, takes: 3, proc: 'foley' }),
  sfx('shell_grab', 'mechanism', `One-shot of a tank loader pulling a heavy 120 mm round out of a steel ready rack: a long metallic scrape, the round knocking against the rack and a solid clunk as it comes free, ${TURRET}. ${NO_MUSIC}.`, 1.6, { variants: 2, takes: 4, proc: 'foley' }),
  sfx('shell_ram', 'mechanism', `One-shot of a tank loader ramming a heavy round into the gun breech with his fist: a fast metallic slide along the tray ending in a solid seating thunk, ${TURRET}. ${NO_MUSIC}.`, 1.2, { variants: 3, takes: 4, proc: 'foley' }),
  sfx('ammo_door_open', 'mechanism', `One-shot of the armoured ammunition door of a tank's turret bustle sliding open at the touch of a knee switch: a heavy steel door rumbling along its rail with a hydraulic hiss, ${TURRET}. ${NO_MUSIC}.`, 1.4, { variants: 2, takes: 3, proc: 'foley' }),
  sfx('ammo_door_close', 'mechanism', `One-shot of the armoured ammunition door of a tank's turret bustle sliding shut: a short rumble along its rail and a heavy armoured thud, ${TURRET}. ${NO_MUSIC}.`, 1.2, { variants: 2, takes: 3, proc: 'foley' }),
  sfx('autoloader_carousel', 'mechanism', `One-shot of a tank's carousel autoloader turning under the turret floor to bring up the next round: an electric motor whirring with heavy chain and ratchet clatter, stopping with a solid clunk, ${TURRET}. ${NO_MUSIC}.`, 2, { variants: 2, takes: 4, proc: 'foley' }),
  sfx('autoloader_lift', 'mechanism', `One-shot of a tank autoloader lifting an ammunition cassette up to the breech: a short electric-hydraulic whine and a heavy steel clunk as it locks, ${TURRET}. ${NO_MUSIC}.`, 1.3, { variants: 2, takes: 3, proc: 'foley' }),
  sfx('autoloader_chain_ram', 'mechanism', `One-shot of a tank autoloader's chain rammer driving a round into the breech: a fast steel chain rattle ending in a hard seating thud, ${TURRET}. ${NO_MUSIC}.`, 1, { variants: 2, takes: 4, proc: 'foley' }),
  sfx('bustle_index', 'mechanism', `One-shot of a turret bustle autoloader indexing the next round into line: a quick servo whir and a precise heavy mechanical clack, ${TURRET}. ${NO_MUSIC}.`, 1.3, { variants: 2, takes: 3, proc: 'foley' }),
  sfx('ac_feed', 'mechanism', `One-shot of an autocannon's ammunition feed and bolt cycling inside a turret: a crisp heavy clatter of belt links and steel, ${TURRET}. ${NO_MUSIC}.`, 1, { variants: 2, takes: 3, proc: 'foley' }),
  sfx('magazine_swap', 'mechanism', `One-shot of a heavy ammunition box latched into an autocannon feed: metallic clatter, belt links sliding and a firm latch, ${TURRET}. ${NO_MUSIC}.`, 1.6, { variants: 2, takes: 3, proc: 'foley' }),
  sfx('missile_tube_load', 'mechanism', `One-shot of a missile canister slid into a vehicle launcher tube: a long hollow metal scrape and a heavy locking latch, ${TURRET}. ${NO_MUSIC}.`, 1.6, { variants: 2, takes: 3, proc: 'foley' }),
  sfx('launcher_raise', 'mechanism', `One-shot of a vehicle's missile launcher arm swinging up into firing position: a hydraulic whine and a heavy locking clunk. ${NO_MUSIC}.`, 2, { variants: 1, takes: 3, proc: 'foley' }),
  // gun-reports-269 (owner 2026-11-03: "interior sounds for shell reloads for different claibers"): the loader's work
  // by the round's construction and weight (weaponAudio.ts RELOAD_BY_BUILD): a unitary round's brass case thrown out
  // and clanging on the floor, weighed by its bore; only the stub of a combustible case; a two-piece round's stub out
  // through the hatch or back into its tray; a rifled gun's vent tube and bagged charge; a separate-loading heavy
  // gun's projectile and then its case; the autoloaders by make; missile tubes and rocket racks; the dual feed.
  ...[
    ['case_eject_brass_light', `a spent 90 mm brass tank gun case thrown out of the breech onto the steel turret floor: a bright ringing brass clang, a bounce and a short rolling rattle`, 1.6],
    ['case_eject_steel', `a spent 100 mm lacquered steel tank gun case thrown out of the breech onto the steel turret floor: a hard, dull steel clank, a bounce and a short scraping roll`, 1.6],
    ['case_eject_brass_heavy', `an enormous spent brass cartridge case of a 152 mm gun pulled out of the breech and dropped on the steel floor: a deep heavy brass clang, a hollow boom of the long case and a slow rolling rumble`, 2.2],
    // release 269: the 152 mm two-piece round's autoloaders (weaponAudio.ts heavyLoad): the same mechanisms, a heavier round
    ['autoloader_carousel_152', `a tank's big carousel autoloader turning under an unmanned turret to bring up the next 152 mm round: a heavy electric motor drone with deep chain and ratchet clatter, stopping with a massive clunk`, 2.2],
    ['autoloader_lift_152', `a tank autoloader lifting a heavy 152 mm ammunition cassette up to the breech: a laboured electric-hydraulic whine and a deep, heavy steel clunk as it locks`, 1.5],
    ['autoloader_chain_ram_152', `a tank autoloader's chain rammer driving a heavy 152 mm round into the breech: a long steel chain rattle ending in a deep, hard seating thud`, 1.2],
    ['bustle_index_152', `a turret bustle autoloader indexing a heavy 152 mm round into line: a strained servo whir and a deep, heavy mechanical clack`, 1.4],
    ['bustle_ram_152', `a turret bustle autoloader's electric rammer pushing a heavy 152 mm round into the breech: a slow servo whine and a deep, solid seating clunk`, 1.3],
    ['stub_port_eject_152', `the large spent steel stub of a 152 mm charge thrown out through the ejection hatch in the turret rear: the spring-loaded hatch flap banging open, a heavy steel clank as the stub flies out, the flap slamming shut`, 1.5],
    ['stub_port_eject', `the spent steel stub of a 125 mm charge thrown out through the small ejection hatch in the turret rear: the spring-loaded hatch flap banging open, a steel clank as the stub flies out, the flap slamming shut`, 1.4],
    ['stub_catch', `the spent steel stub of a 125 mm charge caught by a tank's autoloader and dropped back into its empty cassette tray: a hard steel clunk into a metal tray and a short rattle`, 1.1],
    ['vent_tube_eject', `the tiny spent brass vent tube primer flicked out of the breech of a rifled tank gun: a small, light metallic tink and a brief skitter on steel`, 0.8],
    ['vent_tube_load', `the vent tube magazine on the breech of a rifled tank gun indexing a fresh primer: a small sharp mechanical click-clack`, 0.8],
    ['bag_charge_load', `a tank loader pushing a cloth-bagged propellant charge into the breech behind the shell: a soft heavy thud, the rustle of the bag and a dull push home`, 1.3],
    ['charge_case_load', `a heavy brass propellant case slid into the breech of a 152 mm gun behind the shell: a long brass-on-steel scrape ending in a solid seating clank`, 1.4],
    ['shell_grab_light', `a tank loader pulling a 90 mm round out of a steel ready rack: a quick metallic scrape, a light knock against the rack and a firm clunk as it comes free`, 1.2],
    ['shell_grab_medium', `a tank loader pulling a 105 mm round out of a steel ready rack: a metallic scrape, the round knocking against the rack and a solid clunk as it comes free`, 1.4],
    ['shell_grab_superheavy', `two hands heaving a 50 kg 152 mm projectile out of its steel rack: a slow heavy scrape, a dull knock of the heavy shell and a strained clunk as it comes free`, 1.8],
    ['shell_ram_light', `a tank loader thumbing a 90 mm round into the gun breech with his fist: a short quick slide and a crisp seating clack`, 0.9],
    ['shell_ram_staff', `a rammer staff driving a heavy 152 mm projectile into a big gun's breech: a rasping slide along the tray and a hard metallic seating clank`, 1.3],
    ['breech_open_heavy', `the heavy breech of a 152 mm gun swung open: a massive steel latch released with a clank, the block swinging out with a grinding rumble`, 1.4],
    ['breech_close_heavy', `the heavy breech of a 152 mm gun swung shut and locked: a massive steel swing, a grinding quarter-turn and a deep locking clank`, 1.4],
    ['scavenger_blast', `the closed-breech scavenger of a short tank gun blowing compressed air through the barrel after the shot: a hard pneumatic hiss and a rush of air through the bore`, 1.2],
    ['basket_turn', `a tank's conveyor autoloader rotating its ring of vertical ammunition cassettes around the turret basket: a long electric motor whine with heavy chain clatter, stopping with a hard clunk`, 2],
    ['bustle_ram', `a turret bustle autoloader's electric rammer pushing a round from the magazine into the breech: a fast servo whine and a firm seating clunk`, 1.1],
    ['magazine_drop', `the next round dropping from a turretless tank's hull magazine onto the gun's loading tray: a heavy metal drop and a solid clank`, 1],
    ['case_eject_outside', `a spent brass case thrown out of the rear hatch of a turretless tank: a hatch flap banging, a muffled clang outside the hull`, 1.2],
    ['ifv_autoloader', `the autoloader of an infantry fighting vehicle's 100 mm gun turning its conveyor round the turret ring and ramming the next round: a compact electric whir, a chain rattle and a firm seating thud`, 1.8],
    ['missile_canister_lift', `a crewman lifting a long missile canister out of its stowage and onto a vehicle launcher through an open roof hatch: a hollow knock of the canister on steel and a heavy shuffle`, 1.6],
    ['missile_round_load', `a long guided missile round slid by hand into a tank gun's breech: a smooth hollow slide and a soft seating clunk`, 1.2],
    ['rocket_crane_load', `a heavy unguided rocket lowered by a reloading crane and pushed into a launcher tube: a hydraulic crane whine, a long hollow scrape and a hard steel clank`, 2.4],
    ['dual_feed_switch', `an autocannon's dual-feed selector switching ammunition belts inside a turret: a firm solenoid clack and a short rattle of belt links`, 0.9],
  ].map(([id, action, dur]) => short(sfx(id, 'mechanism', `One-shot of ${action}, ${TURRET}. ${NO_MUSIC}.`, dur, { variants: 2, takes: 5, proc: 'foley' }))),
];

// --------------------------------------------------------------- flybys ---
const flybys = [
  sfx('shell_flyby_sabot', 'flyby', `One-shot of a supersonic tank shell passing very close overhead: sharp crack and a violent tearing whoosh. ${NO_MUSIC}.`, 1.5, { variants: 3, takes: 4, proc: 'oneshot' }),
  sfx('shell_flyby_he', 'flyby', `One-shot of a large shell passing overhead: deep rushing whoosh with a doppler pitch drop. ${NO_MUSIC}.`, 2, { variants: 2, takes: 3, proc: 'oneshot' }),
  sfx('bullet_crack', 'flyby', `Sound effect: a single supersonic bullet snapping past very close to the listener, one sharp loud crack with a tiny whizz. One isolated sound. ${NO_MUSIC}.`, 1, { inf: 0.7, variants: 4, takes: 5, proc: 'oneshot' }),
  sfx('missile_flyby', 'flyby', `One-shot of a rocket missile roaring past at close range with a doppler effect. ${NO_MUSIC}.`, 2.5, { variants: 1, takes: 2, proc: 'oneshot' }),
  sfx('shell_incoming', 'flyby', `One-shot of an artillery shell whistling down overhead before impact, descending pitch, no explosion. ${NO_MUSIC}.`, 2.5, { variants: 2, takes: 2, proc: 'oneshot' }),
];

// -------------------------------------------------------------- impacts ---
const impacts = [
  sfx('pen_heavy', 'impacts', `One-shot of a large armour-piercing tank round penetrating thick steel armour: massive metallic slam, tearing metal, spall debris rattling. ${NO_MUSIC}.`, 2.5, { variants: 3, takes: 4, proc: 'impact' }),
  sfx('pen_light', 'impacts', `One-shot of an autocannon round punching through vehicle armour: sharp metallic crack and tearing. ${NO_MUSIC}.`, 1.5, { variants: 3, takes: 4, proc: 'impact' }),
  sfx('pen_interior', 'impacts', `One-shot heard inside a tank as an enemy shell penetrates the hull: deafening bang, ringing steel, metal fragments ricocheting around the crew compartment. ${NO_MUSIC}.`, 2.5, { variants: 2, takes: 3, proc: 'impact' }),
  sfx('ricochet_heavy', 'impacts', `One-shot of a tank shell ricocheting off sloped armour: loud metallic clang and a high whining ricochet flying away. ${NO_MUSIC}.`, 2, { variants: 4, takes: 5, proc: 'impact' }),
  sfx('ricochet_light', 'impacts', `Sound effect: a machine-gun round glancing off thick tank armour: a short hard dull whack and a brief low whir. ${NO_MUSIC}. Very loud, with an immediate hard attack.`, 1, { variants: 4, takes: 5, proc: 'impact' }),
  sfx('nonpen_heavy', 'impacts', `One-shot of a tank shell striking thick armour without penetrating: deep heavy metallic thud, dampened bell-like clang. ${NO_MUSIC}.`, 1.8, { variants: 3, takes: 4, proc: 'impact' }),
  sfx('nonpen_interior', 'impacts', `One-shot heard from inside a tank as a heavy shell slams into the armour outside without penetrating: loud dull bong, hull rattling. ${NO_MUSIC}.`, 2, { variants: 2, takes: 3, proc: 'impact' }),
  sfx('heat_impact', 'impacts', `One-shot of a shaped-charge warhead detonating on tank armour: sharp explosive crack and a hissing jet of molten metal. ${NO_MUSIC}.`, 2, { variants: 2, takes: 3, proc: 'impact' }),
  sfx('he_armor', 'impacts', `One-shot of a high-explosive shell exploding against a tank hull: loud blast with shrapnel peppering steel. ${NO_MUSIC}.`, 2.5, { variants: 2, takes: 3, proc: 'impact' }),
  // Distant armour hits, crossfaded in by range: what a crew hears of a round striking a tank hundreds of
  // metres away (the close banks above carry the detail up close).
  sfx('impact_far_pen', 'impacts', `Sound effect: a single tank shell punching through armour about 600 metres away, heard across an open battlefield: a sharp distant metallic crack over a heavy low thud, then a short outdoor echo. ${FIELD}, ${NO_MUSIC}.`, 2.5, { inf: 0.6, variants: 3, takes: 5, proc: 'weapon-far' }),
  sfx('impact_far_nonpen', 'impacts', `Sound effect: a single tank shell slamming into thick armour without getting through, about 600 metres away across open ground: a dull heavy distant metallic knock, then a short outdoor echo. ${FIELD}, ${NO_MUSIC}.`, 2.2, { inf: 0.6, variants: 3, takes: 5, proc: 'weapon-far' }),
  sfx('impact_far_ricochet', 'impacts', `Sound effect: a single tank shell glancing off armour about 600 metres away: a hard distant metallic clang and the faint fading whine of the deflected round, then a short outdoor echo. ${FIELD}, ${NO_MUSIC}.`, 2.5, { inf: 0.6, variants: 3, takes: 5, proc: 'weapon-far' }),
  sfx('era_det', 'impacts', `One-shot of an explosive reactive armour tile detonating: very sharp powerful bang and a metal plate flung away. ${NO_MUSIC}.`, 1.5, { variants: 2, takes: 3, proc: 'impact' }),
  sfx('bullet_armor', 'impacts', `Sound effect: one single heavy machine-gun bullet hitting thick tank armour: a short hard dull thwack with a brief spark, not a high ping. ${NO_MUSIC}. Very loud, with an immediate hard attack.`, 1, { inf: 0.7, variants: 4, takes: 5, proc: 'impact' }),
  sfx('bullet_dirt', 'impacts', `One-shot of one single bullet impact in dirt: short dull thud and puff. ${NO_MUSIC}.`, 1, { inf: 0.7, variants: 3, takes: 4, proc: 'impact' }),
  sfx('bullet_water', 'impacts', `One-shot of one single bullet hitting water: small sharp splash. ${NO_MUSIC}.`, 1, { variants: 2, takes: 3, proc: 'impact' }),
  sfx('ground_dirt', 'impacts', `One-shot of a solid tank shell slamming into earth: heavy thump, clods of dirt raining down. ${NO_MUSIC}.`, 2, { variants: 3, takes: 4, proc: 'impact' }),
  sfx('ground_rock', 'impacts', `One-shot of a shell striking rock: sharp crack and stone fragments scattering. ${NO_MUSIC}.`, 1.8, { variants: 3, takes: 6, proc: 'impact' }),
  sfx('ground_sand', 'impacts', `One-shot of a shell hitting deep sand: soft heavy whump and a hiss of falling sand. ${NO_MUSIC}.`, 1.8, { variants: 3, takes: 6, proc: 'impact' }),
  sfx('ground_snow', 'impacts', `One-shot of a shell hitting deep snow: muffled crunchy thud and snow spray. ${NO_MUSIC}.`, 1.8, { variants: 2, takes: 6, proc: 'impact' }),
  sfx('ground_mud', 'impacts', `One-shot of a shell plunging into thick mud: wet heavy splat. ${NO_MUSIC}.`, 1.8, { variants: 3, takes: 6, proc: 'impact' }),
  sfx('ground_concrete', 'impacts', `One-shot of a shell hitting a concrete wall: sharp crack and chunks of debris. ${NO_MUSIC}.`, 1.8, { variants: 3, takes: 6, proc: 'impact' }),
  sfx('ground_wood', 'impacts', `One-shot of a shell smashing through timber: loud splintering crack. ${NO_MUSIC}.`, 1.6, { variants: 3, takes: 6, proc: 'impact' }),
  sfx('ground_metal', 'impacts', `One-shot of a shell hitting a steel shipping container: loud hollow clang and crumpling metal. ${NO_MUSIC}.`, 1.8, { variants: 3, takes: 6, proc: 'impact' }),
  sfx('water_big', 'impacts', `One-shot of a tank shell plunging into a lake: big heavy splash, the water column falling back. ${NO_MUSIC}.`, 2.5, { variants: 3, takes: 5, proc: 'impact' }),
  sfx('water_small', 'impacts', `One-shot of a small projectile splashing into water. ${NO_MUSIC}.`, 1, { variants: 3, takes: 5, proc: 'impact' }),
  sfx('expl_he_small', 'impacts', `One-shot of an autocannon high-explosive round exploding on the ground: sharp bang and a small spray of debris. ${NO_MUSIC}.`, 2, { variants: 3, takes: 4, proc: 'impact' }),
  sfx('expl_he_medium', 'impacts', `One-shot of a tank high-explosive shell exploding on the ground nearby: powerful blast, dirt and debris raining down. ${FIELD}, ${NO_MUSIC}.`, 3.5, { variants: 3, takes: 4, proc: 'impact' }),
  sfx('expl_he_large', 'impacts', `One-shot of a heavy artillery-size explosion: enormous blast, deep rumble, heavy debris falling. ${FIELD}, ${NO_MUSIC}.`, 5, { variants: 3, takes: 6, proc: 'impact' }),
  sfx('expl_far', 'impacts', `One-shot of an explosion far in the distance, about a kilometre: deep muffled boom with a rolling echo. ${FIELD}, ${NO_MUSIC}.`, 4, { variants: 3, takes: 5, proc: 'weapon-far' }),
  // Generated recordings are thin below ~80 Hz: these low-passed layers (the 'sub' preset) carry the weight
  // under a blast or a hit on our own hull (2026-10-03, replacing a synthesized falling sine).
  sfx('blast_sub', 'impacts', `Sound effect: the deep sub-bass shock of a large explosion felt through the ground from a hundred metres away: one massive low thump and a short deep rumble rolling away. Only deep bass: no crack, no debris, no crackle, no high frequencies, no echo. ${NO_MUSIC}.`, 2.5, { inf: 0.6, variants: 3, takes: 5, proc: 'sub' }),
  sfx('hull_thud_sub', 'impacts', `Sound effect: a heavy shell slamming into a tank's thick steel armour, heard and felt from inside the crew compartment: one deep, dull, heavy thud through the hull, felt in the chest. Only the low thud: no ringing, no clang, no debris, no high frequencies. ${NO_MUSIC}.`, 1.2, { inf: 0.6, variants: 3, takes: 5, proc: 'sub' }),
  sfx('debris_dirt', 'impacts', `One-shot of dirt, gravel and small stones raining down onto the ground after an explosion. ${NO_MUSIC}.`, 3, { variants: 3, takes: 5, proc: 'impact', punch: false }),
];

// ----------------------------------------------------------- destruction ---
const destruction = [
  sfx('tank_explode', 'destruction', `One-shot of an armoured vehicle destroyed by an internal explosion: violent blast, metal tearing, a secondary explosion, debris falling. ${FIELD}, ${NO_MUSIC}.`, 5, { variants: 3, takes: 6, proc: 'impact', critic: 'explosion' }),
  sfx('tank_explode_ammo', 'destruction', `One-shot of a tank's ammunition detonating: massive catastrophic explosion, roaring fireball, heavy steel debris crashing down. ${FIELD}, ${NO_MUSIC}.`, 6, { variants: 3, takes: 6, proc: 'impact', critic: 'explosion' }),
  sfx('turret_land', 'destruction', `One-shot of a heavy steel tank turret crashing onto the ground: enormous metallic crunch and thud. ${NO_MUSIC}.`, 2, { variants: 4, takes: 8, proc: 'impact' }),
  sfx('debris_metal', 'destruction', `One-shot of metal debris and shrapnel raining down onto hard ground after an explosion: clanks and rattles. ${NO_MUSIC}.`, 3, { variants: 3, takes: 5, proc: 'impact', punch: false }),
  // world-sfx-269 (2026-11-03): the two takes' seams stepped 4 and 8 dB, every 8 s through a 20-40 s cook-off: six takes
  // and the beds' even-level wording
  sfx('cookoff_loop', 'destruction', `Seamless loop of a tank burning fiercely with its ammunition cooking off: roaring flames and loud crackling, irregular sharp popping bangs and small detonations. Continuous at an even level from start to end. ${NO_MUSIC}.`, 8, { loop: true, variants: 1, takes: 8, proc: 'loop' }),
  sfx('wreck_fire_loop', 'destruction', `Seamless loop of a large vehicle fire: roaring flames, steady crackling and popping. Continuous at an even level from start to end. ${NO_MUSIC}.`, 8, { loop: true, variants: 1, takes: 6, proc: 'loop' }),
  sfx('fire_small_loop', 'destruction', `Seamless loop of an engine compartment fire: hissing flames and crackling. ${NO_MUSIC}.`, 6, { loop: true, variants: 1, takes: 2, proc: 'loop' }),
  sfx('fire_ignite', 'destruction', `One-shot of fuel suddenly igniting: a whoosh into roaring flames. ${NO_MUSIC}.`, 2, { variants: 3, takes: 5, proc: 'impact', punch: false }),
  sfx('metal_creak', 'destruction', `One-shot of hot steel of a burnt-out tank creaking and ticking as it cools. ${NO_MUSIC}.`, 3, { variants: 3, takes: 5, proc: 'foley' }),
  sfx('burnout_blast', 'destruction', `One-shot of a burning tank's fuel and ammunition exploding inside its hull: a deep, heavy explosion muffled by the steel, a boom, a roaring fireball bursting out of the hatches. ${FIELD}, ${NO_MUSIC}.`, 3.5, { variants: 2, takes: 8, proc: 'impact', critic: 'explosion' }),
];

// ---------------------------------------------------------------- props ---
const props = [
  sfx('tree_snap', 'props', `One-shot of a tree trunk snapping as a tank pushes it over: loud wood crack and splintering. ${NO_MUSIC}.`, 1.5, { variants: 5, takes: 10, proc: 'impact' }),
  sfx('tree_fall', 'props', `One-shot of a tree falling and crashing through branches onto the ground. ${NO_MUSIC}.`, 3, { variants: 4, takes: 8, proc: 'impact', punch: false }),
  sfx('fence_wood', 'props', `One-shot of a wooden fence smashed by a heavy vehicle: planks breaking and splintering. ${NO_MUSIC}.`, 1.5, { variants: 3, takes: 6, proc: 'impact' }),
  sfx('fence_metal', 'props', `One-shot of a metal fence crushed by a heavy vehicle: rattling, scraping and bending steel. ${NO_MUSIC}.`, 1.5, { variants: 3, takes: 6, proc: 'impact' }),
  sfx('wall_brick', 'props', `One-shot of a brick wall collapsing: crumbling bricks and dust. ${NO_MUSIC}.`, 3, { variants: 3, takes: 6, proc: 'impact', punch: false }),
  sfx('building_collapse', 'props', `One-shot of a small building collapsing: heavy crumbling masonry, cracking timber, rubble pouring down. ${NO_MUSIC}.`, 5, { variants: 2, takes: 2, proc: 'impact', punch: false }),
  sfx('car_crush', 'props', `One-shot of a tank crushing a car: metal crunching and glass shattering. ${NO_MUSIC}.`, 2.5, { variants: 3, takes: 6, proc: 'impact' }),
  sfx('glass_shatter', 'props', `One-shot of window glass shattering. ${NO_MUSIC}.`, 1.5, { variants: 3, takes: 6, proc: 'impact' }),
  sfx('container_crush', 'props', `One-shot of a steel shipping container being rammed and dented: hollow booming metal. ${NO_MUSIC}.`, 2, { variants: 3, takes: 6, proc: 'impact' }),
  sfx('crate_break', 'props', `One-shot of a wooden crate smashed to pieces. ${NO_MUSIC}.`, 1.2, { variants: 3, takes: 6, proc: 'impact' }),
  sfx('rubble_crunch', 'props', `One-shot of rubble and stones crunching under heavy steel tracks. ${NO_MUSIC}.`, 1.5, { variants: 4, takes: 8, proc: 'impact', punch: false }),
  sfx('hedgehog_clang', 'props', `One-shot of a steel anti-tank obstacle knocked over: heavy clanging steel beams. ${NO_MUSIC}.`, 1.5, { variants: 3, takes: 6, proc: 'impact' }),
  sfx('sandbag_thump', 'props', `One-shot of a stack of sandbags pushed over: heavy soft thumps. ${NO_MUSIC}.`, 1.5, { variants: 3, takes: 6, proc: 'impact' }),
  sfx('wire_snag', 'props', `One-shot of barbed wire dragged and snapping under a vehicle: metallic twangs and scrapes. ${NO_MUSIC}.`, 1.5, { variants: 3, takes: 6, proc: 'impact' }),
  // The 2.0 revival (2026-10-06): the crushables that were silent or wrong. A telegraph pole snaps, its wires
  // whip, and it lands (the hinge topple lands 0.8 s after the crush); carts, straw, tents, steel posts, clay
  // pots and loose drums each sound of what they are (src/audio/propSounds.ts maps every world kind).
  sfx('pole_snap', 'props', `One-shot of a tall wooden telegraph pole snapping at its base as a tank shoves it over: a loud dry crack of splitting timber and the groan of the leaning pole. ${NO_MUSIC}.`, 1.5, { variants: 2, takes: 6, proc: 'impact' }),
  sfx('pole_wires', 'props', `One-shot of overhead telegraph wires pulled taut and breaking as their pole falls: sharp metallic twangs, the whip and hiss of slack wire, a porcelain insulator cracking. ${NO_MUSIC}.`, 2, { inf: 0.55, variants: 2, takes: 4, proc: 'impact', punch: false }),
  sfx('pole_fall', 'props', `One-shot of a heavy wooden pole slamming flat onto hard ground: a deep hollow wooden thud with a short bounce and rattle. ${NO_MUSIC}.`, 1.5, { variants: 2, takes: 4, proc: 'impact' }),
  sfx('cart_break', 'props', `One-shot of a tank crushing a wooden farm cart: big spoked wooden wheels splintering, the axle cracking and the planks of the bed breaking. ${NO_MUSIC}.`, 1.5, { variants: 2, takes: 4, proc: 'impact' }),
  sfx('straw_crush', 'props', `One-shot of a tank rolling over a big bale of hay: dry straw crunching and rustling under a heavy soft thump. ${NO_MUSIC}.`, 1.5, { variants: 2, takes: 4, proc: 'impact', punch: false }),
  sfx('tent_collapse', 'props', `One-shot of a canvas army tent crushed by a heavy vehicle: tent poles snapping, heavy canvas tearing and flapping down, guy ropes twanging. ${NO_MUSIC}.`, 2, { variants: 2, takes: 4, proc: 'impact', punch: false }),
  sfx('metal_topple', 'props', `One-shot of a steel street lamp post crashing flat onto a paved road: a loud hollow metallic clang, a rattle as it bounces, the lamp's glass shattering. ${NO_MUSIC}.`, 2, { variants: 2, takes: 4, proc: 'impact' }),
  sfx('pottery_smash', 'props', `One-shot of a large clay pot crushed under a heavy vehicle: thick terracotta cracking and shards scattering on the ground. ${NO_MUSIC}.`, 1.2, { variants: 2, takes: 4, proc: 'impact' }),
  sfx('can_knock', 'props', `One-shot of an empty steel drum knocked over by a heavy vehicle: one hollow metallic clang, then a short rattling roll across the ground. ${NO_MUSIC}.`, 1.2, { variants: 4, takes: 8, proc: 'impact' }),
  // The red fuel drum's own explosion (it broke with a dent and no blast); an explosion, so on the impacts' range law.
  sfx('fuel_drum_blast', 'impacts', `One-shot of a steel fuel drum exploding: a deep whoomp of igniting fuel, the metallic bang of the drum bursting open and the rush of a fireball. ${FIELD}, ${NO_MUSIC}.`, 2.5, { variants: 2, takes: 4, proc: 'impact' }),
];

// ----------------------------------------------------------- collisions ---
const collisions = [
  sfx('ram_heavy', 'collisions', `One-shot of two heavy tanks colliding: massive steel impact and grinding metal. ${NO_MUSIC}.`, 2, { variants: 3, takes: 4, proc: 'impact' }),
  sfx('ram_light', 'collisions', `One-shot of an armoured vehicle bumping into another: heavy metal thud. ${NO_MUSIC}.`, 1.2, { variants: 3, takes: 5, proc: 'impact' }),
  sfx('hit_rock', 'collisions', `One-shot of a tank hull hitting a large boulder: heavy dull thud and a scrape. ${NO_MUSIC}.`, 1.2, { variants: 3, takes: 5, proc: 'impact' }),
  sfx('hit_wall', 'collisions', `One-shot of a tank hitting a concrete wall: heavy impact and crumbling. ${NO_MUSIC}.`, 1.5, { variants: 3, takes: 5, proc: 'impact' }),
];

// ------------------------------------------------------ vehicle foley ---
const foley = [
  sfx('susp_bump', 'vehicle', `One-shot of a heavy tank's suspension hitting a bump: thud with torsion bar and road wheel rattle. ${NO_MUSIC}.`, 0.8, { variants: 3, takes: 4, proc: 'foley' }),
  sfx('susp_land', 'vehicle', `One-shot of a heavy tank landing hard after leaving the ground: massive thud, suspension slam, track rattle. ${NO_MUSIC}.`, 1.5, { variants: 3, takes: 4, proc: 'impact' }),
  sfx('susp_creak', 'vehicle', `One-shot of a heavy tracked vehicle's suspension creaking under load. ${NO_MUSIC}.`, 1.2, { variants: 3, takes: 6, proc: 'foley' }),
  sfx('water_enter', 'vehicle', `One-shot of a heavy armoured vehicle driving into deep water: big splash and wash. ${NO_MUSIC}.`, 2.5, { variants: 3, takes: 6, proc: 'impact', punch: false }),
  sfx('water_wade_loop', 'vehicle', `Seamless loop of a tank fording through a river: sloshing, churning water around the hull. ${NO_MUSIC}.`, 6, { loop: true, variants: 1, takes: 2, proc: 'loop' }),
  sfx('mud_suck', 'vehicle', `One-shot of steel tracks pulling out of deep mud: wet sucking squelch. ${NO_MUSIC}.`, 1.5, { variants: 3, takes: 6, proc: 'foley' }),
  sfx('gear_shift', 'vehicle', `One-shot of a heavy military vehicle transmission changing gear: solid mechanical clunk. ${NO_MUSIC}.`, 1, { variants: 3, takes: 4, proc: 'foley' }),
  sfx('brake_squeal', 'vehicle', `One-shot of a heavy tracked vehicle braking hard: metallic brake squeal and tracks skidding. ${NO_MUSIC}.`, 1.8, { variants: 3, takes: 4, proc: 'foley' }),
  sfx('brake_hiss', 'vehicle', `One-shot of a short hydraulic brake release hiss. ${NO_MUSIC}.`, 0.8, { variants: 3, takes: 6, proc: 'foley' }),
  sfx('track_skid_loop', 'vehicle', `Seamless loop of locked steel tracks skidding and sliding across concrete: harsh scraping grind. ${NO_MUSIC}.`, 4, { loop: true, variants: 1, takes: 2, proc: 'loop' }),
  sfx('track_squeal_loop', 'vehicle', `Seamless loop of tank tracks squealing and grinding during a sharp pivot turn: screeching steel links and scrubbing. ${NO_MUSIC}.`, 4, { loop: true, variants: 1, takes: 2, proc: 'loop' }),
  sfx('track_break', 'vehicle', `One-shot of a tank track snapping: loud metallic snap and heavy track links clattering off the wheels. ${NO_MUSIC}.`, 2, { variants: 3, takes: 6, proc: 'impact' }),
  sfx('hydro_susp', 'vehicle', `One-shot of a hydropneumatic tank suspension adjusting: hydraulic pump whine and a pressurised hiss. ${NO_MUSIC}.`, 2, { variants: 2, takes: 2, proc: 'foley' }),
  sfx('engine_knock_loop', 'vehicle', `Seamless loop of a damaged diesel engine knocking and misfiring: irregular clanks and sputtering. ${NO_MUSIC}.`, 4, { loop: true, variants: 1, takes: 2, proc: 'loop' }),
  sfx('engine_stall', 'vehicle', `One-shot of a big diesel engine sputtering, coughing and dying. ${NO_MUSIC}.`, 2.5, { variants: 1, takes: 2, proc: 'foley' }),
  sfx('jump_launch', 'vehicle', `One-shot of a powerful hydraulic boost: pressurised hiss and a heavy mechanical clunk. ${NO_MUSIC}.`, 1.5, { variants: 2, takes: 4, proc: 'foley' }),
  sfx('self_right', 'vehicle', `One-shot of a heavy tank rolling back onto its tracks: metal crash, suspension bounce and rattling. ${NO_MUSIC}.`, 2.5, { variants: 3, takes: 6, proc: 'impact', punch: false }),
  sfx('turret_start', 'vehicle', `One-shot of a heavy tank turret starting to traverse: the drive motor spinning up and the gears taking up the load with a deep clunk. ${NO_MUSIC}.`, 1.2, { variants: 4, takes: 8, proc: 'foley' }),
  sfx('turret_electric_loop', 'vehicle', `Seamless loop of a heavy tank turret traversing on its electric drive: a smooth motor whine over a deep gear rumble and the turret ring rolling under load. ${NO_MUSIC}.`, 5, { loop: true, variants: 1, takes: 3, proc: 'loop' }),
  sfx('turret_hydraulic_loop', 'vehicle', `Seamless loop of a heavy tank turret traversing on a hydraulic drive: a strained hydraulic pump whine over a deep grinding gear rumble. ${NO_MUSIC}.`, 5, { loop: true, variants: 1, takes: 3, proc: 'loop' }),
  sfx('turret_stop', 'vehicle', `One-shot of a heavy tank turret braking to a stop: the drive winding down and a solid, weighty gear clunk. ${NO_MUSIC}.`, 1.2, { variants: 4, takes: 8, proc: 'foley' }),
  sfx('elevation_servo_loop', 'vehicle', `Seamless loop of a tank's gun elevation drive moving the heavy gun: a low electric servo hum with a faint gear whine. ${NO_MUSIC}.`, 3, { loop: true, variants: 1, takes: 3, proc: 'loop' }),
  // Drivetrain whines, pitched by the rig with speed or rpm (2026-10-03, replacing oscillator whines).
  // "A whine over a hum" came back as all hum (2026-10-03): the whine alone, and the rumble left to the tracks.
  sfx('gear_whine_loop', 'vehicle', `Seamless loop of the high mechanical whine of a heavy military vehicle's transmission gears at a steady speed, recorded beside the gearbox: a clear, steady, high-pitched gear whine like a straight-cut gearbox, constant pitch. No engine, no rumble, no road noise. ${NO_MUSIC}.`, 4, { loop: true, variants: 1, takes: 4, proc: 'loop' }),
  sfx('electric_drive_loop', 'vehicle', `Seamless loop of a large electric traction motor driving a heavy vehicle at a steady speed: a smooth, constant electric motor whine with a faint inverter hum, constant pitch. No engine, no tracks. ${NO_MUSIC}.`, 4, { loop: true, variants: 1, takes: 3, proc: 'loop' }),
  sfx('turbo_whistle_loop', 'vehicle', `Seamless loop of a big diesel engine's turbocharger spinning at high speed, recorded close to the intake: a steady high-pitched turbo whistle over an airy rush, constant pitch. No engine knock. ${NO_MUSIC}.`, 4, { loop: true, variants: 1, takes: 3, proc: 'loop' }),
  sfx('hatch', 'vehicle', `One-shot of a heavy steel tank hatch closing: hinge creak and a solid clank. ${NO_MUSIC}.`, 1.2, { variants: 4, takes: 8, proc: 'foley' }),
  sfx('switch_toggle', 'vehicle', `One-shot of a heavy military toggle switch flipped, with a relay click. ${NO_MUSIC}.`, 0.8, { variants: 2, takes: 3, proc: 'foley' }),
];

// --------------------------------------------------------------- engines ---
// Four RPM bands per family, crossfaded and pitched by the engine model,
// plus start-up and shut-down. "no tracks" keeps the running gear separate.
const ENGINE_FAMILIES = {
  turbine_agt: {
    name: 'an M1 Abrams gas turbine tank engine',
    idle: 'idling: high-pitched jet-like whine, airy hiss, faint low hum, no diesel knock',
    low: 'at low power: rising jet turbine whine with a smooth rushing hiss',
    mid: 'at medium power: strong turbine whine and loud rushing exhaust',
    high: 'at full power: screaming jet turbine whine with an intense exhaust roar',
    start: 'starting up: electric starter whir, turbine spooling up into a high whine',
    stop: 'shutting down: turbine whine winding down to silence',
  },
  turbine_gtd: {
    name: 'a Soviet T-80 tank gas turbine engine',
    idle: 'idling: loud whistling turbine whine, rough airy roar, low rumble',
    low: 'at low power: harsh whistling turbine rising, rushing air',
    mid: 'at medium power: powerful howling turbine and exhaust roar',
    high: 'at full power: deafening howling turbine roar with a jet-like scream',
    start: 'starting up: starter whine and a turbine spooling into a loud howl',
    stop: 'shutting down: turbine howl spinning down to silence',
  },
  diesel_v12_soviet: {
    name: 'a Soviet T-72 tank V12 diesel engine',
    idle: 'idling: rough uneven rumbling, clattering exhaust, deep throbbing',
    low: 'at low revs under load: heavy chugging diesel rumble, loud clatter',
    mid: 'at medium revs: aggressive roaring diesel, rattling exhaust',
    high: 'at high revs under full load: loud raw roaring diesel with a hard rattle',
    start: 'starting up: starter grinding, the diesel coughing and catching into a rough idle with black smoke',
    stop: 'shutting down: the diesel shuddering and stopping',
  },
  diesel_two_stroke: {
    name: 'a two-stroke opposed-piston tank diesel engine',
    idle: 'idling: busy buzzing two-stroke diesel, high clattering hum',
    low: 'at low revs under load: hard buzzing howl, rattly exhaust',
    mid: 'at medium revs: screaming two-stroke diesel howl',
    high: 'at full power: piercing screaming two-stroke howl with a raspy exhaust',
    start: 'starting up: starter and a two-stroke diesel catching with a buzzing howl',
    stop: 'shutting down: the buzzing diesel winding down and stopping',
  },
  diesel_v12_modern: {
    name: 'a modern Leopard 2 tank V12 turbo-diesel engine',
    idle: 'idling: deep smooth powerful rumble, gentle turbo whistle, cooling fans',
    low: 'at low revs under load: deep growling turbo-diesel with rising turbo whine',
    mid: 'at medium revs: strong roaring turbo-diesel, turbo whistle, fans',
    high: 'at full power: thunderous roaring V12 turbo-diesel with a loud turbo whine',
    start: 'starting up: starter whine, the V12 firing into a deep smooth idle',
    stop: 'shutting down: the V12 rumbling down and stopping, turbo spinning down',
  },
  diesel_aircooled: {
    name: 'an air-cooled V12 tank diesel engine of an M60 Patton',
    idle: 'idling: loud rumbling diesel with a whooshing cooling fan roar',
    low: 'at low revs under load: chugging diesel and loud cooling fan whine',
    mid: 'at medium revs: roaring diesel with a howling cooling fan',
    high: 'at full power: loud roaring diesel with a screaming cooling fan',
    start: 'starting up: starter grinding and the diesel catching, cooling fan spinning up',
    stop: 'shutting down: diesel stopping and the cooling fan winding down',
  },
  diesel_ifv: {
    name: 'an infantry fighting vehicle V8 diesel engine',
    idle: 'idling: busy mid-pitched diesel rumble, light clatter',
    low: 'at low revs under load: punchy diesel growl rising',
    mid: 'at medium revs: energetic revving diesel roar',
    high: 'at high revs: high-revving loud diesel scream with turbo whine',
    start: 'starting up: starter and a diesel firing into a busy idle',
    stop: 'shutting down: the diesel stopping',
  },
  // world-sfx-269: the cold-war Western liquid-cooled diesels (Leopard 1's MB 838 V10, AMX-30's HS-110, Challenger 1's
  // CV12): rougher and more mechanical than the MTU 873/883 bank they shared with 101 hulls, no turbo whistle.
  diesel_v12_coldwar: {
    name: 'a 1970s Western main battle tank\'s big multi-fuel V10 diesel engine, like a Leopard 1',
    idle: 'idling: a lumpy, loping deep diesel rumble with a busy mechanical clatter, no turbo whistle',
    low: 'at low revs under load: a heavy labouring diesel growl with a hard mechanical clatter',
    mid: 'at medium revs: a loud, rough roaring diesel with a rattling exhaust, no turbo whistle',
    high: 'at full power: a raw roaring flat-out diesel with a harsh mechanical rattle',
    start: 'starting up: the starter grinding, the diesel coughing into life and settling into a rough clattering idle',
    stop: 'shutting down: the diesel shuddering, coughing once and stopping',
  },
  gasoline_v12: {
    name: 'a World War Two era V12 petrol tank engine',
    idle: 'idling: deep loping burbling V12 petrol rumble',
    low: 'at low revs under load: heavy throaty petrol V12 growl',
    mid: 'at medium revs: powerful throaty roaring V12',
    high: 'at full power: screaming roaring petrol V12, aero-engine like',
    start: 'starting up: starter cranking, the V12 petrol engine catching and burbling',
    stop: 'shutting down: the V12 coughing and stopping',
  },
};

// world-sfx-269 (2026-11-03): every band shipped from its one take, so nothing chose it. The bands whose loop seam
// stepped 1.5 dB or more (sfx-qa) get five more takes of the same prompt, the shipped take still among them; a new
// family is generated with six from the start.
const ENGINE_RETAKES = new Set(['diesel_v12_soviet_idle', 'gasoline_v12_idle', 'gasoline_v12_low', 'diesel_v12_modern_low', 'diesel_ifv_mid']);
const ENGINE_NEW = new Set(['diesel_v12_coldwar']);
const engineTakes = (family, band) => (ENGINE_NEW.has(family) || ENGINE_RETAKES.has(`${family}_${band}`) ? 6 : 1);

const engines = Object.entries(ENGINE_FAMILIES).flatMap(([family, d]) => [
  ...['idle', 'low', 'mid', 'high'].map((band) => sfx(`engine_${family}_${band}`, 'engines',
    `Seamless loop of ${d.name} ${d[band]}. Constant engine speed, recorded close to the engine deck outside, no track noise, ${NO_MUSIC}.`,
    6, { inf: 0.5, loop: true, variants: 1, takes: engineTakes(family, band), proc: 'loop' })),
  sfx(`engine_${family}_start`, 'engines', `One-shot of ${d.name} ${d.start}, recorded outside, no track noise, ${NO_MUSIC}.`, 5, { variants: 1, takes: ENGINE_NEW.has(family) ? 4 : 2, proc: 'foley' }),
  sfx(`engine_${family}_stop`, 'engines', `One-shot of ${d.name} ${d.stop}, recorded outside, no track noise, ${NO_MUSIC}.`, 4, { variants: 1, takes: ENGINE_NEW.has(family) ? 4 : 1, proc: 'foley' }),
]);

// ---------------------------------------------------------------- tracks ---
// world-sfx-269 (2026-11-03): each loop shipped from its one take. Their seams stepped up to 11 dB (light hard slow;
// light sand slow 8.3, heavy earth slow 7.1), so every few seconds of driving jumped in level, and the light set's sand
// and mud were 98–99 % hiss over 800 Hz. Six takes each, the beds' "even level" wording, and the soft surfaces asked
// for the rumble of the road wheels under them.
const TRACK_SURFACES = {
  earth: 'over packed dirt and grass: dull earthy thuds of the links meeting the ground',
  hard: 'over asphalt and concrete: a hard metallic clatter of the links on the pavement and squeaking road wheels',
  sand: 'through soft deep sand: a muffled churning crunch as the links sink in, sand pouring off the track, a deep low rumble of the road wheels',
  snow: 'through deep crunchy snow: a squeaky compacting crunch under the links and a muffled low rumble of the road wheels',
  mud: 'through thick wet mud: heavy squelching and sucking of the links, mud slapping off the track, a deep low rumble of the road wheels',
};

// The two slow loops whose six takes all clanked too hard (crest over 21 dB) for the loop preset's -18 LUFS under its
// -1.5 dBTP ceiling: six more takes to choose from.
const TRACK_MORE_TAKES = new Set(['tracks_light_mud_slow', 'tracks_light_snow_slow']);

const tracks = ['light', 'heavy'].flatMap((cls) => Object.entries(TRACK_SURFACES).flatMap(([surface, desc]) => {
  const vehicle = cls === 'light' ? 'a light armoured vehicle\'s steel tracks' : 'a heavy main battle tank\'s steel tracks';
  const even = 'Continuous at an even level from start to end';
  const slow = `tracks_${cls}_${surface}_slow`;
  return [
    sfx(slow, 'tracks', `Seamless loop of ${vehicle} rolling slowly ${desc}, a rhythmic clank of the individual track links. ${even}, no engine sound, ${NO_MUSIC}.`, 5, { inf: 0.5, loop: true, variants: 1, takes: TRACK_MORE_TAKES.has(slow) ? 12 : 6, proc: 'loop' }),
    sfx(`tracks_${cls}_${surface}_fast`, 'tracks', `Seamless loop of ${vehicle} running fast ${desc}, rapid rattling track links and a rumbling roll. ${even}, no engine sound, ${NO_MUSIC}.`, 5, { inf: 0.5, loop: true, variants: 1, takes: 6, proc: 'loop' }),
  ];
}));

// -------------------------------------------------------------- equipment ---
const equipment = [
  sfx('repair_kit', 'equipment', `One-shot of a tank crew doing a quick field repair: ratchet wrench, hammer strikes on steel, a tool dropped. ${NO_MUSIC}.`, 3, { variants: 2, takes: 3, proc: 'foley' }),
  sfx('first_aid', 'equipment', `One-shot of a medical kit opened in a hurry: zipper, plastic wrapper torn, bandage ripped. ${NO_MUSIC}.`, 2.5, { variants: 1, takes: 2, proc: 'foley' }),
  sfx('extinguisher', 'equipment', `One-shot of an automatic fire suppression system discharging in an engine compartment: sudden powerful pressurised gas blast and hiss. ${NO_MUSIC}.`, 2.5, { variants: 2, takes: 3, proc: 'foley' }),
  sfx('ammo_select', 'equipment', `One-shot of a loader sliding a tank shell back into a steel rack and grabbing another: clunks and a scrape. ${NO_MUSIC}.`, 1.5, { variants: 1, takes: 2, proc: 'foley' }),
  sfx('missile_mode', 'equipment', `One-shot of a tank fire-control system switched to missile mode: a heavy relay clack and a low servo whir. ${NO_MUSIC}.`, 1.2, { variants: 1, takes: 2, proc: 'ui' }),
];

// ------------------------------------------------------------- ambience ---
// Beds: one continuous stereo layer per environment family; maps combine a
// bed with an optional water/machinery layer and a set of positional spot
// sounds (src/audio/environmentScenes.ts owns the per-map recipe).
const AMBIENCE = {
  orchard: 'an abandoned orchard in farmland: a gentle wind in the fruit trees, rustling leaves, a distant crow, quiet fields',
  coastal: 'a windy coast: heavy waves breaking on rocks, sea wind, distant gulls',
  wetland: 'a marsh: frogs croaking, reeds swaying in the wind, still water lapping, a distant heron',
  alpine: 'high mountains: strong cold wind gusts across the peaks, distant snow sliding',
  polar: 'an arctic blizzard: howling icy wind and blowing snow',
  highwind: 'a high exposed chasm: strong buffeting wind, a long steel bridge creaking and humming in the gusts',
  volcanic: 'a volcanic caldera: a deep geothermal rumble, hissing steam vents, crackling cooling rock',
  industrial: 'a ruined industrial town: wind through broken buildings, distant metal creaks and clanks, flapping sheeting',
  urban: 'a war-torn city: distant fires crackling, rubble settling, wind through broken windows, a far-off low rumble',
  railyard: 'a rail yard: distant freight wagons clanking, wind over steel rails, buzzing overhead wires',
  foundry: 'an ironworks: a deep machinery hum, distant rhythmic hammering, steam venting, metal clanging',
  mine: 'an open-pit mine: dry wind, distant conveyor clatter, heavy machinery rumbling far away',
  mars: 'a thin cold alien atmosphere on Mars: faint eerie low wind, desolate hollow silence',
  moon: 'the inside of a sealed armoured vehicle on the Moon: a soft electrical hum, a faint air recycler hiss, utter silence outside',
};

/** Beds regenerated for an even level start to end and less hiss (four takes each). */
const AMBIENCE_EVEN = {
  field: 'open farmland: a steady wind across tall grass and crops, the grass hissing softly, a distant crow',
  steppe: 'a vast windswept steppe: a deep steady wind rumbling across the open plain and hissing softly through dry grass',
  forest: 'a dense temperate forest: a low wind moving through the canopy, deep creaking trunks and branches, leaves rustling softly, a distant crow',
  pine: 'a pine forest: a low wind sighing through the pines, deep creaking trunks, a distant woodpecker',
  desert: 'a hot desert: a low dry wind gusting, sand hissing softly, desolate silence',
  canyon: 'a deep rocky canyon: a low wind moaning between the cliffs, a distant river, falling pebbles',
  airfield: 'a military airfield: open wind across the runway, a distant jet engine idling steadily, flags snapping',
  // The 2.0 revival (2026-10-06): the sheltered waters that amb_coastal's breaking surf misdescribed — the Ofotfjord's
  // arms at Bjerkvik in May (Nordhavn) and a hooked Dalmatian bay on the Adriatic channels (Saltwind). The cicadas
  // stay spots: asked for in the bed, every take came back as one steady 6–8 kHz shrill (99 % of its energy over 4 kHz).
  fjord: 'a sheltered northern fjord shore in spring: calm cold water lapping gently against a stony beach and wooden pilings, a light breeze off the water, deep quiet',
  adriatic: 'a sheltered Mediterranean bay in summer: small waves lapping and washing over a pebble shore close by, a warm dry breeze moving through scrub and pine branches, no insects',
};

/**
 * AU.07 (2026-10-13): the three beds every earlier take got wrong — the jungle and the mangrove were mostly insect hiss,
 * the oasis stepped 2.8 dB at its loop seam. Water, leaves and animals lead; insects only faint and low under them; the
 * oasis asks for one steady wind and spring from start to end. Six takes each, so the seam and spectrum scoring can pick.
 */
const AMBIENCE_REDONE = {
  jungle: 'a dense tropical jungle by day: water dripping steadily from broad leaves, a slow stream, leaves rustling in a warm breeze, distant bird calls and frogs; insects only faint and low in the background, no high-pitched whine',
  mangrove: 'a mangrove swamp at high tide: water lapping and gurgling between the roots, frogs croaking, a heron far off, a soft breeze in the leaves; insects only faint and low, no high-pitched whine',
  oasis: 'a desert oasis at midday: one steady warm wind through date palm fronds, a small spring trickling into a stone pool, doves cooing far off, the same from start to end',
};

/** Water and machinery layers placed under a bed on the maps that have them. */
const LAYERS = {
  river: 'a fast river: rushing water over rocks, steady and broad',
  waterfall: 'a distant waterfall: deep constant roar of falling water',
  spillway: 'a dam spillway: powerful rushing torrent of water',
  surf: 'heavy surf: big waves rolling in and crashing on a beach',
  machinery: 'a large factory: steady low drone of machinery and ventilation',
};

/** The 2.0 revival's layers (2026-10-06, three takes each): Suzhou Creek's water and the DYE-M radar station. */
const LAYERS_REVIVAL = {
  creek: 'slow city canal water lapping against stone embankment walls, moored wooden boats knocking softly together',
  station: 'the steady drone of a remote Arctic radar station heard from outside: diesel generators humming behind steel walls, ventilation fans, a faint electrical buzz',
};

const ambience = [
  ...Object.entries(AMBIENCE).map(([biome, desc]) => sfx(`amb_${biome}`, 'ambience',
    `Seamless loop of the ambience of ${desc}. Continuous and natural, rich and detailed, wide stereo, no engines, no gunfire, ${NO_MUSIC}.`,
    20, { inf: 0.4, loop: true, variants: 1, takes: 2, proc: 'ambience', ch: 'stereo' })),
  ...Object.entries(AMBIENCE_EVEN).map(([biome, desc]) => sfx(`amb_${biome}`, 'ambience',
    `Seamless loop of the ambience of ${desc}. Continuous at an even level from start to end, rich and detailed, wide stereo, no engines, no gunfire, ${NO_MUSIC}.`,
    20, { inf: 0.4, loop: true, variants: 1, takes: 4, proc: 'ambience', ch: 'stereo' })),
  ...Object.entries(AMBIENCE_REDONE).map(([biome, desc]) => sfx(`amb_${biome}`, 'ambience',
    `Seamless loop of the ambience of ${desc}. Continuous at an even level, rich and detailed, wide stereo, no engines, no gunfire, ${NO_MUSIC}.`,
    20, { inf: 0.4, loop: true, variants: 1, takes: 6, proc: 'ambience', ch: 'stereo' })),
  sfx('amb_distant_battle', 'ambience', `Seamless loop of a distant battle far beyond the horizon: occasional muffled artillery booms, faint machine gun bursts, low rumble. ${NO_MUSIC}.`, 20, { loop: true, variants: 1, takes: 1, proc: 'ambience', ch: 'stereo' }),
  sfx('amb_garage', 'ambience', `Seamless loop of the inside of a huge military vehicle hangar: a deep reverberant room tone, ventilation, distant mechanics at work with tools, a far-off generator hum, occasional echoing clanks. ${NO_MUSIC}.`, 16, { loop: true, variants: 1, takes: 2, proc: 'ambience', ch: 'stereo' }),
  sfx('distant_artillery', 'ambience', `One-shot of a distant artillery shell exploding many kilometres away: deep rolling rumble. ${NO_MUSIC}.`, 4, { variants: 3, takes: 3, proc: 'weapon-far' }),
  sfx('distant_flak', 'ambience', `One-shot of distant anti-aircraft flak bursts high in the sky: sharp muffled cracks. ${NO_MUSIC}.`, 2, { variants: 2, takes: 2, proc: 'weapon-far' }),
  sfx('distant_mg', 'ambience', `One-shot of a distant machine gun burst far away: rapid faint popping. ${NO_MUSIC}.`, 2.5, { variants: 3, takes: 3, proc: 'weapon-far' }),
  sfx('jet_flyover', 'ambience', `One-shot of a military jet flying over at low altitude: rising roar, passing overhead with a doppler shift, fading away. ${NO_MUSIC}.`, 7, { variants: 2, takes: 2, proc: 'oneshot', ch: 'stereo' }),
  sfx('heli_loop', 'ambience', `Seamless loop of a military helicopter hovering at a distance: steady thumping rotor blades and turbine whine. ${NO_MUSIC}.`, 6, { loop: true, variants: 1, takes: 1, proc: 'loop' }),
  sfx('garage_clank', 'ambience', `One-shot of a tool dropped on a concrete hangar floor with an echo. ${NO_MUSIC}.`, 1.5, { variants: 3, takes: 3, proc: 'foley' }),
  ...Object.entries(LAYERS).map(([layer, desc]) => sfx(`layer_${layer}`, 'ambience',
    `Seamless loop of ${desc}. Continuous, even intensity, no other sounds, ${NO_MUSIC}.`,
    12, { inf: 0.45, loop: true, variants: 1, takes: 1, proc: 'ambience', ch: 'stereo' })),
  ...Object.entries(LAYERS_REVIVAL).map(([layer, desc]) => sfx(`layer_${layer}`, 'ambience',
    `Seamless loop of ${desc}. Continuous, even intensity, no other sounds, ${NO_MUSIC}.`,
    12, { inf: 0.45, loop: true, variants: 1, takes: 3, proc: 'ambience', ch: 'stereo' })),
  // The front's aircraft by era (2026-10-06): the Second World War maps fly piston fighters and twin-engine bombers,
  // not jets (src/audio/environmentScenes.ts picks per map; the flyover event may name its type).
  sfx('flyover_piston', 'ambience', `One-shot of a Second World War single-engine fighter plane flying low overhead: the rising roar of its piston engine and propeller, passing over with a doppler drop and fading away. Realistic documentary field recording, ${NO_MUSIC}.`, 7, { variants: 2, takes: 4, proc: 'oneshot', ch: 'stereo' }),
  sfx('flyover_bomber', 'ambience', `One-shot of two Second World War twin-engine bombers flying low over the listener: the deep throbbing drone of their piston engines growing louder as they approach, roaring overhead, then fading away into the distance. Realistic documentary field recording, ${NO_MUSIC}.`, 8, { variants: 1, takes: 4, proc: 'oneshot', ch: 'stereo' }),
];

// ---------------------------------------------------------- spot sounds ---
// Short positional one-shots the environment director scatters around the
// listener (random bearing, 40–400 m) so a map never sounds like a loop.
const SPOTS = [
  ['songbird', 'a songbird singing a short phrase', 3, 3],
  ['crow', 'a crow cawing twice', 2, 2],
  ['lark', 'a skylark trilling high above', 3, 2],
  ['hawk', 'a hawk screeching in the sky', 2, 2],
  ['eagle', 'an eagle crying out over a valley', 2.5, 1],
  ['woodpecker', 'a woodpecker drumming on a tree trunk', 2, 2],
  ['gulls', 'seagulls crying overhead', 3, 2],
  ['geese', 'a flock of geese honking as they fly past', 3.5, 1],
  ['heron', 'a heron croaking harshly', 1.5, 1],
  ['tropical_bird', 'an exotic tropical bird calling', 2.5, 3],
  ['cicadas', 'a burst of cicadas buzzing then fading', 4, 2],
  ['frog', 'a large frog croaking', 1.5, 2],
  ['bees', 'bees buzzing past', 2.5, 1],
  ['dog', 'a dog barking in the distance', 2, 2],
  ['foghorn', 'a ship foghorn sounding far away', 4, 1],
  ['wave_crash', 'a big wave crashing on rocks', 3, 2],
  ['train_horn', 'a freight train horn sounding far away', 3.5, 2],
  ['wagon_clank', 'freight wagons bumping and clanking together', 2.5, 2],
  ['steam_hiss', 'a burst of steam hissing from a valve', 2, 2],
  ['crane_chain', 'a heavy crane chain rattling', 2.5, 1],
  ['forge_hammer', 'a distant heavy forge hammer striking metal twice', 2.5, 2],
  ['metal_groan', 'a large steel structure groaning in the wind', 3, 2],
  ['conveyor', 'a mine conveyor belt clattering', 3, 1],
  ['siren_far', 'a distant air-raid siren rising and falling', 5, 1],
  ['debris_settle', 'loose rubble and bricks settling in a ruined building', 2, 2],
  ['rockfall', 'small rocks tumbling down a cliff', 2.5, 2],
  ['ice_crack', 'lake ice cracking with a deep twang', 2, 2],
  ['snow_slide', 'snow sliding off a branch and thumping down', 1.5, 1],
  ['wind_gust', 'a strong gust of wind whooshing past', 3, 3],
  ['windmill', 'an old windmill creaking as it turns', 3, 1],
  ['flag_flap', 'a flag snapping and flapping in strong wind', 3, 1],
  ['cable_hum', 'steel bridge cables humming and creaking in the wind', 3.5, 1],
  ['vent_hiss', 'a volcanic steam vent hissing loudly', 3, 2],
  ['geo_rumble', 'a deep geothermal rumble from underground', 3.5, 1],
  ['dust_devil', 'a dust devil whirling past', 3.5, 1],
  ['jet_taxi', 'a jet engine spooling up on a distant runway', 4, 1],
  ['fire_crackle', 'a building fire crackling and popping', 3, 2],
  ['radio_far', 'a distant military radio squawking with static', 2, 2],
];

/** The 2.0 revival's spots (2026-10-06): the Nordland shore's waders and the moored boats of the harbour maps. */
const SPOTS_REVIVAL = [
  ['oystercatcher', 'a few loud piping calls of an oystercatcher flying past low along a stony shore', 2.5, 2],
  ['boat_creak', 'a moored wooden fishing boat creaking against a quay, its ropes straining and water slapping its hull', 3, 2],
];

/**
 * AU.06 (2026-10-13; the owner: "so its not quiet all the time"): the battle's distant life. The far war plays on every
 * inhabited battlefield (environmentScenes WAR_SPOTS) — a tank column, a brew-up, a machine-gun duel, mortars, a town
 * collapsing, an engine behind a hill, all a kilometre or more away; each place adds its own life (livestock, loose
 * shutters and roofing, branches, ravens, monkeys, a cold wind). Spots at the spot level and rate (48 kbps mono).
 */
const SPOTS_LIFE = [
  ['far_tank_column', 'a column of heavy tanks moving far away, about a kilometre off: tracks clanking and squealing, engines droning, slowly fading', 6, 2],
  ['far_brewup', 'a tank blowing up far away across a valley, about two kilometres off: one deep muffled boom, then a few smaller popping secondary explosions', 5, 2],
  ['far_mg_duel', 'two machine guns trading short bursts far away, about a kilometre off, the bursts echoing back and forth across fields', 5, 2],
  ['far_mortar', 'three mortar rounds landing far away, about a kilometre off: dull thumps one after another with a short echo', 5, 2],
  ['far_collapse', 'a building collapsing far away in a town, about a kilometre off: a long muffled rumble of falling masonry', 5, 1],
  ['far_engine', 'a tank engine revving and its gears grinding far away behind a hill, then fading', 5, 2],
  ['cattle', 'a cow lowing in a field', 3, 2],
  ['sheep', 'a few sheep bleating in a field', 3, 1],
  ['horse', 'a nervous horse neighing and snorting', 2.5, 1],
  ['rooster', 'a rooster crowing far away in a village', 3, 1],
  ['goats', 'goats bleating on a rocky slope', 3, 1],
  ['camel', 'a camel groaning and grumbling', 3, 1],
  ['shutter_bang', 'a loose wooden window shutter banging against a stone wall in the wind', 3, 2],
  ['tin_roof', 'loose corrugated iron sheets on a roof rattling and banging in a gust of wind', 3, 2],
  ['branch_fall', 'a dead branch cracking and falling through a tree onto the forest floor', 3, 2],
  ['raven', 'a raven croaking deeply', 2, 2],
  ['monkeys', 'howler monkeys roaring far away in a jungle canopy', 4, 1],
  ['hornbill', 'the heavy wingbeats and honking call of a hornbill flying past', 3, 1],
  ['wind_howl', 'a long cold wind howling across a snowy ridge', 4, 2],
];

// The garage hangar's workshop, placed a few metres away by the indoor garage scene.
const GARAGE_SPOTS = [
  ['garage_compressor', 'an air compressor starting up, running briefly and shutting off with a hiss', 4, 1],
  ['garage_wrench', 'a pneumatic impact wrench rattling a heavy bolt loose', 2, 2],
  ['garage_hammer', 'a heavy hammer striking a steel track pin, three blows', 2.5, 2],
  ['garage_engine', 'a big tank diesel engine started and briefly revved, then settling to idle', 5, 1],
  ['garage_door', 'a huge hangar door rolling along its track with a deep rumble', 4, 1],
  ['garage_tools', 'a heavy toolbox set down and tools rattling on a concrete floor', 1.5, 2],
];

const spots = [
  ...SPOTS.map(([id, desc, dur, variants]) => sfx(`spot_${id}`, 'spots',
    `One-shot of ${desc}, outdoors at a distance, natural. ${NO_MUSIC}.`, dur, { variants, takes: variants, proc: 'spot' })),
  ...GARAGE_SPOTS.map(([id, desc, dur, variants]) => sfx(`spot_${id}`, 'spots',
    `One-shot of ${desc}, inside a large concrete military hangar with a long echo. ${NO_MUSIC}.`, dur, { variants, takes: variants + 1, proc: 'spot' })),
  ...SPOTS_REVIVAL.map(([id, desc, dur, variants]) => sfx(`spot_${id}`, 'spots',
    `One-shot of ${desc}, outdoors at a distance, natural. ${NO_MUSIC}.`, dur, { variants, takes: variants + 1, proc: 'spot' })),
  ...SPOTS_LIFE.map(([id, desc, dur, variants]) => sfx(`spot_${id}`, 'spots',
    `One-shot of ${desc}, outdoors at a distance, natural. ${NO_MUSIC}.`, dur, { variants, takes: variants + 2, proc: 'spot' })),
  // A landmark's bell (2026-10-06): one strike, tolled by the ambience director from the map's church, belfry or
  // campanile in a quiet stretch; the engine pitches it by the tower and repeats it one to three times.
  sfx('bell_toll', 'spots', `One-shot of a single large bronze church bell tolled once, recorded outdoors in the churchyard below the tower: the dull strike of the clapper, then a deep solemn tone ringing on and fading away slowly over five seconds. One strike only, no other bells. ${NO_MUSIC}.`, 6, { variants: 2, takes: 8, proc: 'spot' }),
  // An Orthodox tower is struck, not swung: the great bell's stroke with the smaller bells' rhythm over its hum (the
  // Kursk village church), so it never sounds like the Western towers' single toll.
  sfx('bell_orthodox', 'spots', `One-shot of the bells of a Russian Orthodox church tower, recorded outdoors below it: one deep, heavy stroke of the great bell, then a quick rhythmic clanging of three smaller bells over its long humming resonance. ${NO_MUSIC}.`, 7, { variants: 2, takes: 6, proc: 'spot' }),
];

// ------------------------------------------------------------ edge cases ---
const edgeCases = [
  sfx('dry_fire', 'edge', `One-shot of a tank gun firing circuit clicking on an empty breech: a dry metallic click with a dull electrical clunk, nothing fires. ${NO_MUSIC}.`, 1, { variants: 2, takes: 3, proc: 'foley' }),
  sfx('gun_limit', 'edge', `One-shot of a tank gun reaching the end of its elevation travel: the elevation drive straining briefly against the stop, a low motor groan and a soft heavy bump through the mount. ${NO_MUSIC}.`, 0.9, { variants: 2, takes: 4, proc: 'foley' }),
  sfx('traverse_grind_loop', 'edge', `Seamless loop of a damaged tank turret ring grinding while turning: straining motor and scraping steel bearings. ${NO_MUSIC}.`, 3, { loop: true, variants: 1, takes: 2, proc: 'loop' }),
  sfx('rollover', 'edge', `One-shot of a heavy tank rolling over onto its side: tumbling crashing steel, loose equipment clattering. ${NO_MUSIC}.`, 3, { variants: 2, takes: 2, proc: 'impact', punch: false }),
  sfx('overturned_groan', 'edge', `One-shot of an overturned tank lying on its side: steel groaning under its own weight, road wheels spinning freely. ${NO_MUSIC}.`, 3, { variants: 2, takes: 4, proc: 'foley' }),
  sfx('engine_flood', 'edge', `One-shot of a diesel engine choking as water floods the intake: gurgling bubbles, sputtering, dying. ${NO_MUSIC}.`, 3, { variants: 1, takes: 2, proc: 'foley' }),
  sfx('bubbles_loop', 'edge', `Seamless loop of heavy bubbling as a vehicle sits submerged in deep water. ${NO_MUSIC}.`, 4, { loop: true, variants: 1, takes: 1, proc: 'loop' }),
  sfx('hull_debris_patter', 'edge', `One-shot of dirt clods and small stones raining down onto a steel tank hull after a near miss. ${NO_MUSIC}.`, 2, { variants: 2, takes: 3, proc: 'foley' }),
  sfx('scope_in', 'edge', `One-shot of a tank gunner pressing his face into the sight's rubber brow pad: soft leather contact and a low mechanical shutter clunk. ${NO_MUSIC}.`, 1, { variants: 1, takes: 2, proc: 'foley' }),
  sfx('scope_out', 'edge', `One-shot of a tank gunner pulling back from the sight: a soft leather creak and a low mechanical clunk. ${NO_MUSIC}.`, 0.8, { variants: 1, takes: 2, proc: 'foley' }),
  sfx('zoom_step', 'edge', `One-shot of a gun sight zoom lens changing magnification: quick mechanical ratchet click with a tiny motor. ${NO_MUSIC}.`, 0.8, { variants: 2, takes: 3, proc: 'foley' }),
  sfx('lock_on', 'edge', `One-shot of a tank fire-control system locking a target, heard through a crew headset: one short low muffled tone. ${NO_MUSIC}.`, 1, { variants: 1, takes: 2, proc: 'ui' }),
  sfx('lock_off', 'edge', `One-shot of a tank fire-control lock released, heard through a crew headset: one short low muffled falling tone. ${NO_MUSIC}.`, 0.8, { variants: 1, takes: 2, proc: 'ui' }),
  sfx('missile_warning', 'edge', `One-shot of a vehicle missile approach warning: rapid urgent electronic beeping. ${NO_MUSIC}.`, 2, { variants: 1, takes: 2, proc: 'ui' }),
  sfx('roof_gun_servo', 'edge', `One-shot of a remote weapon station powering up: servo whir and a bolt charging clack. ${NO_MUSIC}.`, 1.4, { variants: 1, takes: 2, proc: 'foley' }),
  sfx('lights_on', 'edge', `One-shot of armoured vehicle headlights switched on: heavy switch click and a relay clunk with a faint electrical hum. ${NO_MUSIC}.`, 1, { variants: 1, takes: 2, proc: 'foley' }),
  sfx('killcam_in', 'edge', `One-shot cinematic slow-motion transition: deep reversed whoosh dropping in pitch into a heavy low thud. ${NO_MUSIC}.`, 2, { variants: 1, takes: 2, proc: 'ui', ch: 'stereo' }),
  sfx('killcam_out', 'edge', `One-shot cinematic time-speed-up transition: rising whoosh snapping back to normal speed. ${NO_MUSIC}.`, 1.5, { variants: 1, takes: 2, proc: 'ui', ch: 'stereo' }),
  sfx('spectate_switch', 'edge', `One-shot of a military camera feed switching: a short low static thump. ${NO_MUSIC}.`, 1, { variants: 1, takes: 2, proc: 'ui' }),
  sfx('interior_hum_loop', 'edge', `Seamless loop of the inside of a running tank: electrical hum, ventilation fans, muffled engine throb through the hull. ${NO_MUSIC}.`, 6, { loop: true, variants: 1, takes: 2, proc: 'loop' }),
  sfx('interior_rattle_loop', 'edge', `Seamless loop inside a moving tank: equipment rattling, steel creaking and vibrating as it drives over rough ground. ${NO_MUSIC}.`, 5, { loop: true, variants: 1, takes: 2, proc: 'loop' }),
  // Cabin alarms and the critical-damage heartbeat (2026-10-03, replacing a square-wave klaxon, square beeps
  // and sine pulses).
  sfx('alarm_fire_loop', 'edge', `Seamless loop of a tank's interior fire alarm sounding inside the steel crew compartment: a harsh, urgent electric horn pulsing on and off about twice a second, muffled by the hull, steady and constant. ${NO_MUSIC}.`, 4, { loop: true, variants: 1, takes: 3, proc: 'loop' }),
  sfx('alarm_ammo', 'edge', `One-shot of a tank's ammunition compartment warning inside the steel crew compartment: three short, harsh electric buzzer pulses, urgent and muffled by the hull. ${NO_MUSIC}.`, 1.2, { variants: 1, takes: 4, proc: 'ui' }),
  sfx('heartbeat_loop', 'edge', `Seamless loop of a slow, heavy human heartbeat heard from inside the body: deep muffled thumps in a steady lub-dub rhythm, nothing else. ${NO_MUSIC}.`, 6, { loop: true, variants: 1, takes: 3, proc: 'loop' }),
  sfx('tinnitus', 'edge', `One-shot of ears ringing after a close explosion: a thin high-pitched ringing tone fading slowly, everything else muffled. ${NO_MUSIC}.`, 6, { variants: 1, takes: 2, proc: 'foley' }),
];

// ----------------------------------------------------------- radio net ---
// The intercom chain itself is real-time DSP (band-limit, compression, drive);
// these are the keyed elements and the static bed that make it read as a radio.
const radio = [
  sfx('radio_key_in', 'radio', `One-shot of a military radio push-to-talk key: a short click followed by a brief burst of static. ${NO_MUSIC}.`, 0.6, { inf: 0.6, variants: 3, takes: 4, proc: 'radio' }),
  // No chirp (2026-10-03): a tone falling away after every crew line reads as a little boing.
  sfx('radio_key_out', 'radio', `One-shot of a military radio transmission ending: the push-to-talk key released with a soft click and a short burst of squelch static that cuts off abruptly. No beep, no chirp, no tone. ${NO_MUSIC}.`, 0.6, { inf: 0.6, variants: 3, takes: 5, proc: 'radio' }),
  sfx('radio_static_loop', 'radio', `Seamless loop of low military radio static and faint crackle under an open channel. ${NO_MUSIC}.`, 4, { loop: true, variants: 1, takes: 2, proc: 'loop' }),
  sfx('radio_interference', 'radio', `One-shot of a damaged radio: harsh crackling interference bursts and dropouts. ${NO_MUSIC}.`, 1.2, { variants: 2, takes: 3, proc: 'radio' }),
];

// ------------------------------------------------------------ interface ---
// A serious war game's interface is heavy hardware, not a jingle: steel
// latches, console switches, low brass. Nothing bright, chiming or beeping.
const UI = 'heavy military hardware sound for a serious war game interface, low and dull, short, no beeps, no chimes, no electronic tones';
const UI_BRASS = 'short grave military brass and drum accent for a serious war game, low register, no fanfare, no vocals';
const ui = [
  sfx('ui_click', 'ui', `One-shot ${UI}: a heavy armoured-vehicle console push button pressed, a short dull mechanical clunk with no ring.`, 0.5, { inf: 0.6, variants: 2, takes: 4, proc: 'ui' }),
  sfx('ui_hover', 'ui', `One-shot ${UI}: a very quiet soft cloth-muffled tap on steel.`, 0.5, { inf: 0.6, variants: 1, takes: 2, proc: 'ui' }),
  sfx('ui_toggle', 'ui', `One-shot ${UI}: a heavy military toggle switch thrown, a solid low mechanical clack.`, 0.5, { variants: 1, takes: 3, proc: 'ui' }),
  sfx('ui_back', 'ui', `One-shot ${UI}: a heavy steel latch released, a short low clunk.`, 0.5, { variants: 1, takes: 3, proc: 'ui' }),
  sfx('ui_confirm', 'ui', `One-shot ${UI}: a heavy steel bolt sliding home and locking, a firm low clunk.`, 0.8, { variants: 1, takes: 3, proc: 'ui' }),
  sfx('ui_error', 'ui', `One-shot ${UI}: a heavy lever hitting its mechanical stop, a short dull knock with a slight rattle.`, 0.7, { variants: 1, takes: 3, proc: 'ui' }),
  sfx('ui_tab', 'ui', `One-shot ${UI}: a heavy steel map drawer sliding shut, a short low scrape and thud.`, 0.5, { variants: 1, takes: 3, proc: 'ui' }),
  sfx('ui_tank_select', 'ui', `One-shot ${UI}: a heavy mechanical clunk with a low hydraulic hiss, a tank lifted into place.`, 1.5, { variants: 1, takes: 3, proc: 'ui' }),
  sfx('ui_deploy', 'ui', `One-shot ${UI}: a heavy steel tank hatch slammed shut, a deep booming clang in a large space.`, 2, { variants: 1, takes: 3, proc: 'ui', ch: 'stereo' }),
  sfx('ui_countdown_tick', 'ui', `One-shot ${UI}: a single heavy mechanical clock escapement tick, low and dull.`, 0.6, { variants: 1, takes: 3, proc: 'ui' }),
  sfx('ui_countdown_go', 'ui', `One-shot ${UI_BRASS}: battle begins, a deep distant artillery thud and one short low horn blast.`, 1.6, { variants: 1, takes: 3, proc: 'ui', ch: 'stereo' }),
  sfx('ui_capture_tick', 'ui', `One-shot ${UI}: a single low muffled relay click of an old field telephone.`, 0.5, { variants: 1, takes: 3, proc: 'ui' }),
  sfx('ui_objective_gain', 'ui', `One-shot ${UI_BRASS}: objective secured, one low solemn brass note over a deep timpani hit.`, 1.6, { variants: 1, takes: 3, proc: 'ui', ch: 'stereo' }),
  sfx('ui_objective_loss', 'ui', `One-shot ${UI_BRASS}: objective lost, a low ominous brass swell with a muffled drum.`, 1.6, { variants: 1, takes: 3, proc: 'ui', ch: 'stereo' }),
  sfx('ui_alert', 'ui', `One-shot ${UI}: two short heavy klaxon blasts inside a tank, low and muffled.`, 0.9, { variants: 1, takes: 3, proc: 'ui' }),
  sfx('ui_pickup', 'ui', `One-shot ${UI}: a heavy steel ammunition crate set down and latched, a dull clunk and a latch.`, 1, { variants: 1, takes: 3, proc: 'ui' }),
  sfx('ui_goal', 'ui', `One-shot ${UI_BRASS}: goal scored, a deep low horn blast with a heavy impact.`, 2, { variants: 1, takes: 3, proc: 'ui', ch: 'stereo' }),
  sfx('ui_respawn', 'ui', `One-shot ${UI}: a heavy steel bolt locking and a diesel engine catching, low and solid.`, 1.5, { variants: 1, takes: 3, proc: 'ui' }),
  sfx('ui_flag_taken', 'ui', `One-shot ${UI_BRASS}: flag taken, a tense low two-note brass stab.`, 1.2, { variants: 1, takes: 3, proc: 'ui' }),
  sfx('ui_flag_captured', 'ui', `One-shot ${UI_BRASS}: flag captured, a bold low brass hit with a deep drum.`, 1.8, { variants: 1, takes: 3, proc: 'ui', ch: 'stereo' }),
  sfx('ui_flag_returned', 'ui', `One-shot ${UI_BRASS}: flag returned, one warm low brass note.`, 1.2, { variants: 1, takes: 3, proc: 'ui' }),
  sfx('ui_flag_dropped', 'ui', `One-shot ${UI_BRASS}: flag dropped, a short falling low brass note.`, 1, { variants: 1, takes: 3, proc: 'ui' }),
  sfx('ui_wave_clear', 'ui', `One-shot ${UI_BRASS}: wave cleared, a quiet low resolving brass chord.`, 1.6, { variants: 1, takes: 3, proc: 'ui', ch: 'stereo' }),
  sfx('ui_line_advance', 'ui', `One-shot ${UI_BRASS}: front line advanced, a deep marching snare roll into a heavy low drum hit.`, 1.5, { variants: 1, takes: 3, proc: 'ui' }),
  sfx('ui_score', 'ui', `One-shot ${UI}: a heavy mechanical tally counter clunking over once, low.`, 1, { variants: 1, takes: 3, proc: 'ui' }),
  sfx('ui_ready', 'ui', `One-shot ${UI}: a heavy breech lever locking, a firm low double clunk.`, 0.8, { variants: 1, takes: 3, proc: 'ui' }),
  sfx('ui_slider', 'ui', `One-shot ${UI}: one small heavy detent click of a steel dial, low and dull.`, 0.5, { variants: 1, takes: 3, proc: 'ui' }),
];

// ---------------------------------------------------------------- aerial ---
// Drone and AC-130 modes: the FPV quadcopter (heard from the ground, and through
// its pilot's feed) and the four-engine gunship circling overhead.
const aerial = [
  sfx('drone_fpv_loop', 'aerial', `Seamless loop of a small FPV combat drone flying close by: four small electric motors at high rpm, an aggressive buzzing propeller whine, steady and constant. ${FIELD}, ${NO_MUSIC}.`, 6, { loop: true, variants: 1, takes: 4, proc: 'loop' }),
  // The pilot's drone crossfades from this hover hum into the full-throttle buzz above as its motors work.
  sfx('drone_fpv_hover_loop', 'aerial', `Seamless loop of a small quadcopter drone hovering steadily in place close by: four small electric motors at moderate rpm, a smooth even propeller hum with a soft whine, calm and constant. ${FIELD}, ${NO_MUSIC}.`, 6, { loop: true, variants: 1, takes: 4, proc: 'loop' }),
  sfx('drone_wind_loop', 'aerial', `Seamless loop of wind rushing past a small drone flying fast: steady airflow and soft buffeting on a tiny microphone, no motor or propeller sound. Continuous at an even level from start to end. ${NO_MUSIC}.`, 6, { loop: true, variants: 1, takes: 4, proc: 'loop' }),
  sfx('drone_spinup', 'aerial', `Sound effect: a small quadcopter drone's four electric motors spinning up from rest and lifting off, a rising buzzing whine. ${NO_MUSIC}.`, 2, { variants: 1, takes: 4, proc: 'foley' }),
  sfx('drone_feed_static_loop', 'aerial', `Seamless loop of a weak analog video link: a low soft steady hiss with faint crackle and brief dropouts. ${NO_MUSIC}.`, 6, { loop: true, variants: 1, takes: 3, proc: 'loop' }),
  sfx('drone_link_lost', 'aerial', `Sound effect: a video feed dropping out, a short harsh burst of static that cuts off into silence. ${NO_MUSIC}.`, 1.2, { variants: 1, takes: 4, proc: 'foley' }),
  sfx('gunship_orbit_loop', 'aerial', `Seamless loop of a large four-engine turboprop military aircraft circling slowly overhead at low altitude: a deep droning propeller hum with a slow pulsing beat between the engines, heard from the ground. ${FIELD}, ${NO_MUSIC}.`, 8, { loop: true, variants: 1, takes: 4, proc: 'loop' }),
  sfx('gunship_cabin_loop', 'aerial', `Seamless loop inside the cargo hold of a four-engine turboprop military aircraft in flight: a deep constant engine drone, airframe vibration and rushing air. ${NO_MUSIC}.`, 8, { loop: true, variants: 1, takes: 3, proc: 'loop' }),
  // AC-130 (2026-10-02): the crew hears its guns inside the cabin, the ground hears them from the sky.
  sfx('gunship_cabin_rattle_loop', 'aerial', `Seamless loop inside the cargo cabin of a military aircraft in flight: loose equipment rattling, straps tapping, fuselage creaks and wind whistling through open gun ports, no engine sound. Continuous at an even level from start to end. ${NO_MUSIC}.`, 6, { loop: true, variants: 1, takes: 4, proc: 'loop' }),
  sfx('gunship_flyover', 'aerial', `Sound effect: a four-engine turboprop military gunship roaring past low overhead, then banking away into a distant orbit, its engines fading. ${FIELD}, ${NO_MUSIC}.`, 6, { variants: 1, takes: 4, proc: 'oneshot', ch: 'stereo' }),
  short(sfx('gunship_30mm_own', 'weapons', `Field recording of a 30 mm cannon firing one round from the side door of a military gunship aircraft, heard inside the cabin: a hard, heavy bang and a short low boom filling the fuselage, the feed clattering and a spent link dropping. No engine noise. ${DOCUMENTARY} One round.`, 2.2, { inf: 0.7, variants: 4, takes: 12, proc: 'autocannon', critic: 'autocannon', burst: [5, 0.14] })),
  short(sfx('gunship_howitzer_own', 'weapons', `Field recording of a 105 mm howitzer firing one round inside the cargo cabin of a military gunship aircraft, like a big artillery piece going off beside you: a deafening boom in the enclosed fuselage, a blast wave slamming the chest, the gun slamming back on its mount. No engine noise. ${DOCUMENTARY}`, 4, { inf: 0.6, variants: 3, takes: 6, proc: 'cannon', critic: 'cannon' })),
  short(sfx('gunship_missile_own', 'weapons', `Sound effect: a guided missile's rocket motor roaring to life on an aircraft wing pylon, heard from inside the fuselage, and streaking away ahead: a fierce rushing roar and a long tearing hiss, like a jet blasting past, the whoosh fading into the distance. No aircraft engine noise. ${FLIGHT}`, 3, { inf: 0.55, variants: 2, takes: 8, proc: 'weapon-close', critic: 'rocket' })),
  short(sfx('gunship_30mm_far', 'weapons', `Field recording of a 30 mm cannon firing one round from an aircraft circling a few hundred metres overhead, heard on the ground, like distant artillery: a deep, hollow thump from the sky with a short rolling echo. ${DOCUMENTARY} One round.`, 2.2, { inf: 0.7, variants: 3, takes: 5, proc: 'weapon-far', critic: 'cannon-far' })),
  short(sfx('gunship_howitzer_far', 'weapons', `Field recording of a howitzer fired from an aircraft circling high overhead, heard on the ground, like distant artillery: a deep, heavy boom from the sky, thunder rolling away across the land. ${DOCUMENTARY}`, 5, { inf: 0.6, variants: 2, takes: 5, proc: 'weapon-far', critic: 'cannon-far' })),
  sfx('gunship_casing_drop', 'mechanism', `One-shot of a large hot brass howitzer shell casing ejected onto the steel floor of an aircraft cabin: a heavy metallic clang, a bounce and a rolling ring. ${NO_MUSIC}.`, 1.8, { variants: 2, takes: 4, proc: 'foley' }),
  sfx('gunship_round_load', 'mechanism', `One-shot of a heavy howitzer round being lifted and rammed by hand into an open breech: a metallic slide and a solid, weighty clunk as it seats. ${NO_MUSIC}.`, 1.6, { variants: 2, takes: 4, proc: 'foley' }),
  sfx('gunship_weapon_select', 'equipment', `One-shot of a heavy military fire-control selector switch on an aircraft gunnery panel: a firm click, then a short low servo whirr as the selected gun arms. ${NO_MUSIC}.`, 1, { variants: 1, takes: 4, proc: 'foley' }),
];

// -------------------------------------------------------------- stingers ---
// Grave war-film stings: low brass, timpani, restraint. No fanfares.
const STING = 'short grave cinematic war film sting, low brass and timpani, dark and serious, no fanfare, no vocals';
const stingers = [
  sfx('sting_garage', 'stingers', `One-shot ${STING}: a single low brass chord over a deep timpani hit, then silence.`, 5, { variants: 1, takes: 3, proc: 'sting', ch: 'stereo' }),
  sfx('sting_battle', 'stingers', `One-shot ${STING}: battle begins, a distant low war horn over one thunderous timpani hit.`, 4, { variants: 1, takes: 3, proc: 'sting', ch: 'stereo' }),
  sfx('sting_victory', 'stingers', `One-shot ${STING}: victory, a solemn low brass chord resolving over a soft timpani roll.`, 6, { variants: 1, takes: 3, proc: 'sting', ch: 'stereo' }),
  sfx('sting_defeat', 'stingers', `One-shot ${STING}: defeat, very low falling brass and a muffled drum, mournful.`, 6, { variants: 1, takes: 3, proc: 'sting', ch: 'stereo' }),
  sfx('sting_draw', 'stingers', `One-shot ${STING}: an unresolved ending, two flat low horn calls.`, 4, { variants: 1, takes: 3, proc: 'sting', ch: 'stereo' }),
  sfx('sting_wave', 'stingers', `One-shot ${STING}: an enemy wave approaching, low war drums building, no melody.`, 3, { variants: 1, takes: 3, proc: 'sting', ch: 'stereo' }),
  sfx('sting_infected', 'stingers', `One-shot ${STING}: turned to the other side, a low dissonant brass cluster swelling into one dull timpani hit, unsettling.`, 4, { variants: 1, takes: 3, proc: 'sting', ch: 'stereo' }),
  // Mode openers and events (2026-10-02): field sounds, not music, so each mode is recognisable by ear.
  sfx('mode_horde_siren', 'stingers', `Sound effect: an air-raid siren winding up and wailing over a ruined town, heard from far away. ${FIELD}, ${NO_MUSIC}.`, 6, { variants: 1, takes: 4, proc: 'sting', ch: 'stereo' }),
  sfx('mode_horde_all_clear', 'stingers', `Sound effect: a distant air-raid siren holding one long steady all-clear tone, then winding down to silence. ${FIELD}, ${NO_MUSIC}.`, 5, { variants: 1, takes: 4, proc: 'sting', ch: 'stereo' }),
  sfx('mode_frontline_barrage', 'stingers', `Sound effect: a distant preparatory artillery barrage, many heavy guns firing far away in rolling succession like continuous thunder. ${FIELD}, ${NO_MUSIC}.`, 6, { variants: 1, takes: 4, proc: 'sting', ch: 'stereo', critic: 'cannon-far' }),
  sfx('mode_juggernaut', 'stingers', `Sound effect: a massive steel vault door slamming shut with a deep metallic boom, then a long low ominous rumble. ${NO_MUSIC}.`, 4, { variants: 1, takes: 4, proc: 'sting', ch: 'stereo' }),
  sfx('mode_infected_outbreak', 'stingers', `Sound effect: a burst of harsh radio interference and garbled static breaking up over a low unsettling electrical drone. ${NO_MUSIC}.`, 4, { variants: 1, takes: 4, proc: 'sting', ch: 'stereo' }),
  sfx('mode_turbo_horn', 'stingers', `Sound effect: one long blast of a deep ship's foghorn echoing across open ground. ${NO_MUSIC}.`, 3.5, { variants: 1, takes: 4, proc: 'sting', ch: 'stereo' }),
  sfx('mode_gungame_armory', 'stingers', `Sound effect: heavy steel weapon racks rattling and a large gun breech being worked open and slammed shut in an armory. ${NO_MUSIC}.`, 3, { variants: 1, takes: 4, proc: 'sting', ch: 'stereo' }),
  // The bed under the battle-loading screen (2026-10-03, replacing an oscillator rumble).
  sfx('loading_bed_loop', 'stingers', `Seamless loop of the low, tense rumble of a tank depot at night before a battle: distant diesel engines idling, a deep machinery hum and a slow throb, dark and steady, no melody. ${NO_MUSIC}.`, 8, { loop: true, variants: 1, takes: 3, proc: 'ambience', ch: 'stereo' }),
  sfx('cache_drop', 'props', `One-shot of a heavy supply crate dropped by parachute landing hard on the ground: a deep thud, a crunch and the canopy rustling down. ${FIELD}, ${NO_MUSIC}.`, 2.5, { variants: 2, takes: 4, proc: 'impact', punch: false }),
];


// ---------------------------------------------- destruction round 1 (AU.03) ---
// The audio stream, 2026-10-13 (the owner, 10-12: "a lot of stuff like destructions and impacts ... so its not quiet
// all the time"). Buildings break by what they are built of (the structure anatomy's rubble materials), sections fall,
// set pieces and small props break as what they are, hulls land and hit by what they meet, missiles leave by how they
// launch, and the big events carry far with their own distant recordings. The long debris sounds use the compact
// 'debris' preset (56 kbps mono): a collapse is noise, and Opus keeps it at that rate.
const BLD = `recorded about 40 metres away outdoors. Realistic documentary field recording, not cinematic, no explosion, no gunfire, ${NO_MUSIC}`;
const FAR = `${FIELD}, no crack, ${NO_MUSIC}`;
const NEAR30 = `recorded 30 metres beside it. Realistic documentary field recording, not cinematic, no explosion, ${NO_MUSIC}`;
const structures = [
  // a wall giving way (the damaged and breached stages; a ram or a burst)
  sfx('wall_break_brick', 'buildings', `One-shot of a section of an old brick house wall bursting apart as it is hit: bricks cracking and breaking loose, a short heavy cascade of bricks and mortar tumbling onto the ground, grit settling. ${BLD}.`, 2.6, { variants: 3, takes: 6, proc: 'impact' }),
  sfx('wall_break_stone', 'buildings', `One-shot of a thick fieldstone farmhouse wall breaking apart as it is hit: heavy stone blocks cracking and grinding loose, deep heavy thuds of big stones falling onto the ground, gravel trickling. ${BLD}.`, 2.8, { variants: 3, takes: 6, proc: 'impact' }),
  sfx('wall_break_timber', 'buildings', `One-shot of the wooden wall of a timber barn smashed in: thick planks and beams cracking and splintering, boards clattering down, a hollow wooden boom. ${BLD}.`, 2.4, { variants: 3, takes: 6, proc: 'impact' }),
  sfx('wall_break_concrete', 'buildings', `One-shot of a reinforced concrete wall cracking open as it is hit: a hard dry crack, heavy concrete chunks breaking off and thudding down, steel rebar twanging, grit pattering. ${BLD}.`, 2.6, { variants: 3, takes: 6, proc: 'impact' }),
  sfx('wall_break_plaster', 'buildings', `One-shot of a thick mud-brick wall with lime render crumbling apart as it is hit: a dull earthy crack, heavy clods and sun-dried bricks crumbling down, a hiss of dry dust and sand pouring. ${BLD}.`, 2.6, { variants: 3, takes: 6, proc: 'impact' }),
  sfx('wall_break_steel', 'buildings', `One-shot of the corrugated sheet-steel wall of a shed torn open as it is hit: steel sheets buckling and tearing with a hollow metallic boom, rivets popping, panels clattering down. ${BLD}.`, 2.4, { variants: 3, takes: 6, proc: 'impact' }),
  // the building coming down (the collapsed stage)
  sfx('collapse_brick', 'buildings', `One-shot of a two-storey brick house collapsing: a deep groaning crack, floors and walls caving in with a long heavy roar of bricks, beams and roof tiles crashing down into a heap, rubble trickling at the end. ${BLD}.`, 6, { variants: 2, takes: 5, proc: 'debris', punch: false }),
  sfx('collapse_stone', 'buildings', `One-shot of an old stone farmhouse collapsing: massive stone blocks breaking away and crashing down in a deep thundering roar, heavy impacts shaking the ground, stones rolling and settling at the end. ${BLD}.`, 6, { variants: 2, takes: 5, proc: 'debris', punch: false }),
  sfx('collapse_timber', 'buildings', `One-shot of a large wooden barn collapsing: timber beams cracking and snapping one after another, the roof caving in with a long crash of planks and shingles, boards clattering and settling at the end. ${BLD}.`, 5, { variants: 2, takes: 5, proc: 'debris', punch: false }),
  sfx('collapse_concrete', 'buildings', `One-shot of a concrete apartment block collapsing: deep cracks of breaking reinforced concrete, floor slabs pancaking down in a heavy thunderous roar, rebar screeching, a long rumble of debris settling. ${BLD}.`, 6, { variants: 2, takes: 5, proc: 'debris', punch: false }),
  sfx('collapse_plaster', 'buildings', `One-shot of a mud-brick desert house collapsing: dull heavy crumbling of sun-dried walls, the flat earth roof falling in with a deep soft thump, a long pouring hiss of sand, dust and clods settling. ${BLD}.`, 5, { variants: 2, takes: 5, proc: 'debris', punch: false }),
  sfx('collapse_steel', 'buildings', `One-shot of a steel-framed industrial shed collapsing: girders groaning and buckling, corrugated steel roof sheets folding and crashing down in a long hollow metallic roar, metal debris rattling and settling. ${BLD}.`, 5, { variants: 2, takes: 5, proc: 'debris', punch: false }),
  // a section falling inside a standing building (structure:breach sectionDown)
  sfx('roof_fall', 'buildings', `One-shot of the tiled roof of a house caving in: rafters cracking, hundreds of clay roof tiles sliding off and smashing on the ground in a long clattering cascade. ${BLD}.`, 3.5, { variants: 2, takes: 5, proc: 'debris', punch: false }),
  sfx('floor_fall', 'buildings', `One-shot of an upper floor crashing down inside a ruined building: one deep heavy thud of a falling floor and its beams, a burst of rubble and dust, the walls shuddering. ${BLD}.`, 3, { variants: 2, takes: 5, proc: 'impact' }),
  // a round through a wall; a burst against one; the windows going
  sfx('shell_hit_masonry', 'buildings', `One-shot of an armour-piercing tank shell punching through a brick wall: a sharp hard crack, bricks bursting out of the far side, a spray of brick fragments and dust. ${NO_MUSIC}.`, 1.8, { variants: 3, takes: 6, proc: 'impact' }),
  sfx('shell_hit_adobe', 'buildings', `One-shot of a tank shell punching through a thick mud-brick wall: a dull hard thump, earth and clods bursting out, a hiss of dust. ${NO_MUSIC}.`, 1.8, { variants: 2, takes: 5, proc: 'impact' }),
  sfx('blast_masonry', 'buildings', `One-shot of a high-explosive shell exploding against the wall of a stone house: a sharp powerful blast, then bricks, stones and splinters spraying out and raining down onto the street. ${FIELD}, ${NO_MUSIC}.`, 3, { variants: 2, takes: 5, proc: 'impact' }),
  sfx('glass_cascade', 'buildings', `One-shot of the large windows of a building blown in: big panes of glass bursting and shattering, a cascade of glass shards raining down onto pavement. ${NO_MUSIC}.`, 2.2, { variants: 2, takes: 5, proc: 'impact' }),
  sfx('rubble_chunk_land', 'buildings', `One-shot of a big chunk of masonry falling from a height and slamming onto rubble-strewn ground: one heavy dull stone thud with a short crunch of brick fragments. ${NO_MUSIC}.`, 1.2, { variants: 2, takes: 6, proc: 'impact' }),
  // heard from far away (crossfaded in by range, as the distant armour hits are)
  sfx('collapse_far', 'buildings', `One-shot of a large building collapsing far away, about a kilometre across a battlefield: a long deep muffled rumble of masonry coming down and a low rolling echo. ${FAR}.`, 6, { variants: 2, takes: 4, proc: 'weapon-far' }),
  sfx('wall_break_far', 'buildings', `One-shot of a house wall blown apart by a shell about 600 metres away: a dull distant thump and a short muffled rumble of falling masonry, outdoor echo. ${FAR}.`, 3, { variants: 2, takes: 4, proc: 'weapon-far' }),
  sfx('impact_far_building', 'impacts', `One-shot of a tank shell striking a building about 600 metres away: a hard distant knock and a short muffled crumble of masonry, outdoor echo. ${FIELD}, ${NO_MUSIC}.`, 2.5, { inf: 0.6, variants: 2, takes: 4, proc: 'weapon-far' }),
  sfx('impact_far_ground', 'impacts', `One-shot of a tank shell slamming into the ground about 600 metres away: a dull distant thump of earth with a short outdoor echo. ${FAR}.`, 2.2, { inf: 0.6, variants: 2, takes: 4, proc: 'weapon-far' }),
];
const breakables = [
  // set pieces (PR.01): mining trucks, dozers, tractors, over-snow carriers, the tram; the transport aircraft
  sfx('machine_wreck', 'props', `One-shot of a huge mining dump truck wrecked by a tank shell: a massive steel frame buckling with a deep metallic crunch, a hydraulic line bursting with a hiss, cab glass shattering, heavy steel parts clanging down. ${NO_MUSIC}.`, 3.5, { variants: 3, takes: 6, proc: 'impact' }),
  sfx('aircraft_crush', 'props', `One-shot of a parked transport aircraft's aluminium fuselage crushed by a tank: thin aluminium skin crumpling and tearing with a hollow booming rattle, ribs snapping, windows popping. ${NO_MUSIC}.`, 3, { variants: 2, takes: 5, proc: 'impact' }),
  sfx('truck_crush', 'props', `One-shot of a tank rolling over a military truck: the steel cab roof folding under it with a deep metallic crunch, the frame groaning, windscreen glass bursting, a tyre popping. ${NO_MUSIC}.`, 3, { variants: 3, takes: 6, proc: 'impact' }),
  // the village well and the square's monument (223, s7), the rail yard's coal heaps
  sfx('well_break', 'props', `One-shot of a village stone well smashed by a tank: the stone curb cracking and stones tumbling, the small wooden roof splintering, the iron chain and bucket clattering down the shaft. ${NO_MUSIC}.`, 2.5, { variants: 2, takes: 5, proc: 'impact' }),
  sfx('stone_crack', 'props', `One-shot of a tall stone monument cracking at its base as a tank pushes it: a loud deep grinding crack of breaking stone and the groan of the leaning column. ${NO_MUSIC}.`, 1.5, { variants: 2, takes: 5, proc: 'impact' }),
  sfx('stone_fall', 'props', `One-shot of a tall stone obelisk slamming flat onto a paved square: one enormous heavy stone impact that shakes the ground, the shaft breaking in two, fragments skittering. ${NO_MUSIC}.`, 2, { variants: 2, takes: 5, proc: 'impact' }),
  sfx('coal_crunch', 'props', `One-shot of a heavy tank driving into a heap of coal: lumps of coal crunching and cracking under steel tracks, a sliding rush of coal pouring down the heap. ${NO_MUSIC}.`, 2, { variants: 2, takes: 5, proc: 'impact', punch: false }),
];
const hullEvents = [
  // a hull landing after a drop, and one striking a steel obstacle (tank:impact by cause and by what it struck)
  sfx('hull_land', 'collisions', `One-shot of a 60-ton tank landing hard after driving off a drop: the suspension bottoming out with a massive steel slam, road wheels and tracks clattering, a deep ground thud. ${NO_MUSIC}.`, 1.6, { variants: 3, takes: 6, proc: 'impact' }),
  sfx('hit_metal', 'collisions', `One-shot of a tank ramming into a burnt-out steel vehicle hulk: a heavy dull steel clang and crunch of bending armour plate, grinding metal. ${NO_MUSIC}.`, 1.5, { variants: 4, takes: 8, proc: 'impact' }),
  sfx('ammo_explode_far', 'destruction', `One-shot of a tank's ammunition exploding far away, about a kilometre: a deep heavy boom followed by a rolling series of muffled secondary blasts and a long low echo. ${FAR}.`, 6, { variants: 2, takes: 4, proc: 'weapon-far' }),
];
// V7 (2026-10-13): the field nets and garnish on 75 hulls (ghillieSuit.ts) rustle as the hull moves: a layer of the
// vehicle rig, by speed, on every suited hull within the near LOD.
const netting = [
  sfx('net_rustle_loop', 'vehicle', `Seamless loop of camouflage netting and cut branches lashed over a moving armoured vehicle: the coarse net rustling and flapping in the wind of its motion, leaves shivering, twigs scraping on steel. Steady and continuous. No engine sound, no track noise, ${NO_MUSIC}.`, 5, { loop: true, variants: 1, takes: 4, proc: 'loop' }),
];
// Machine-gun rounds into what they strike (2026-10-13): with the roof stations armed on 75 vehicles, bullets hit
// walls, wrecks, cars and timber all battle, and every one of them landed as a puff of dirt. No ricochet whine (the
// 2026-10-03 "boing" lesson): the strike itself.
const bulletStrikes = [
  sfx('bullet_masonry', 'impacts', `Sound effect: one single heavy machine-gun bullet striking a brick and stone wall: a sharp hard crack and a short spray of brick chips and grit, no ricochet whine. ${NO_MUSIC}. Very loud, with an immediate hard attack.`, 1, { inf: 0.7, variants: 4, takes: 6, proc: 'impact' }),
  sfx('bullet_metal', 'impacts', `Sound effect: one single heavy machine-gun bullet striking the thin steel body of a parked truck: a sharp metallic punch through sheet steel with a short tinny rattle, no ricochet whine. ${NO_MUSIC}. Very loud, with an immediate hard attack.`, 1, { inf: 0.7, variants: 4, takes: 6, proc: 'impact' }),
  sfx('bullet_wood', 'impacts', `Sound effect: one single heavy machine-gun bullet striking a thick wooden beam: a hard dry thock and a few splinters cracking off, no ricochet whine. ${NO_MUSIC}. Very loud, with an immediate hard attack.`, 1, { inf: 0.7, variants: 4, takes: 6, proc: 'impact' }),
];
const missileLaunches = [
  // how each missile family leaves its launcher (the fx lane's EF.04 launch types): a tube's charge and backblast, a
  // soft eject whose motor lights clear of the tube, a rail, a gun barrel; and a launch heard far away
  short(sfx('launch_tube', 'weapons', `Sound effect: an anti-tank guided missile fired from a launch tube on an armoured vehicle, heard 30 metres away: a sharp pop of the launch charge and a blast of backblast, at once the rocket motor igniting into a fierce roaring hiss, the missile whooshing away and fading. ${MOTOR}`, 3.5, { inf: 0.6, variants: 3, takes: 12, proc: 'weapon-close', critic: 'rocket' })),
  short(sfx('launch_soft', 'weapons', `Sound effect: a fire-and-forget missile soft-launched from its tube, heard 30 metres away: a muffled thump of the eject charge, a moment later the flight motor igniting with a tearing roar and hiss, the missile whooshing away and fading. ${MOTOR}`, 3.5, { inf: 0.6, variants: 3, takes: 6, proc: 'weapon-close', critic: 'rocket' })),
  short(sfx('launch_rail', 'weapons', `Sound effect: a missile fired off a launch rail, heard 30 metres away: the rocket motor igniting with a harsh tearing roar and a long hiss as the missile rips off the rail and whooshes away, fading into the distance. ${MOTOR}`, 3.5, { inf: 0.6, variants: 3, takes: 12, proc: 'weapon-close', critic: 'rocket' })),
  short(sfx('launch_gun', 'weapons', `Sound effect: a guided missile fired out of a tank's gun barrel, heard 30 metres away: a deep, low-pressure cannon boom, softer than a full charge, at once the missile's motor igniting with a rushing hiss and whooshing away, fading. ${MOTOR}`, 3.5, { inf: 0.6, variants: 3, takes: 6, proc: 'weapon-close', critic: 'rocket-gun' })),
  short(sfx('launch_far', 'weapons', `Sound effect: far off across open country, a guided missile streaking low across the sky: the distant rushing roar of its rocket motor and a long fading hiss, like a jet passing far away. ${FLIGHT}`, 3.5, { inf: 0.6, variants: 2, takes: 16, proc: 'weapon-far', critic: 'rocket' })),
];

// ------------------------------------------------- world-sfx-269 (2026-11-03) ---
// The owner, 11-03: "make a lot better sounds for everything ... all the special moodes". Each entry closes a class the
// audit found (world-sfx-269, kept outside the repository): one sound covering moments that should differ (a
// pivot on mud screeching like steel, a crash gearbox and an automatic, a BMP and a 60 t tank landing, a barn and a
// concrete wall, every roof as clay tiles, every vehicle exploding as an MBT, a night full of songbirds), a moment that
// played nothing (another hull's ford, the water leaving a hull, an APS intercept, a drone shot down, a counter-attack,
// a ball struck by anyone else) and the modes that opened on the generic battle sting.
const VEH = `No engine sound, ${NO_MUSIC}`;
const BLD40 = `Recorded about 40 metres away outdoors. Realistic documentary field recording, not cinematic, no explosion, no gunfire, ${NO_MUSIC}`;
const runningGear = [
  // the pivot on soft ground (RUNNING_SURFACE in vehicleRig.ts): steel only squeals on hard ground
  sfx('track_scrub_soft_loop', 'vehicle', `Seamless loop of a heavy tank pivoting on the spot in soft earth: its steel tracks scrubbing sideways and ploughing the ground, dirt and turf churning and tearing, a deep grinding rumble. Continuous at an even level from start to end, no metallic screech, ${VEH}.`, 5, { loop: true, variants: 1, takes: 6, proc: 'loop' }),
  // a hydraulic turret drive's own start and stop (TURRET_DRIVE_SOUND), beside the electric drive's
  sfx('turret_start_hydraulic', 'vehicle', `One-shot of a heavy tank turret starting to traverse on a hydraulic drive: the hydraulic pump note rising under load, a short pressurised hiss and the turret ring taking up the weight with a deep clunk. ${NO_MUSIC}.`, 1.2, { variants: 4, takes: 8, proc: 'foley' }),
  sfx('turret_stop_hydraulic', 'vehicle', `One-shot of a heavy tank turret braking to a stop on a hydraulic drive: the pump note falling away, a short hiss of the relief valve and a solid, weighty clunk of the turret ring. ${NO_MUSIC}.`, 1.2, { variants: 4, takes: 8, proc: 'foley' }),
  // an automatic gearbox's shift (SHIFT_SOUND); gear_shift stays the manual box's clunk
  sfx('gear_shift_auto', 'vehicle', `One-shot of a modern tank's automatic transmission changing gear under load, heard close beside the hull: a short soft hydraulic thump and the click of the next gear engaging, smooth, no grinding. ${VEH}.`, 0.8, { variants: 3, takes: 6, proc: 'foley' }),
  // a light hull's suspension (SUSPENSION_SOUND by track class)
  sfx('susp_bump_light', 'vehicle', `One-shot of a light tracked infantry fighting vehicle's suspension hitting a bump at speed: a quick hollow thud, the road wheels bouncing and the track slapping, lighter and tinnier than a tank. ${VEH}.`, 0.8, { variants: 3, takes: 6, proc: 'foley' }),
  sfx('susp_land_light', 'vehicle', `One-shot of a light tracked armoured vehicle landing hard after leaving the ground: a hollow thud of the thin hull, the suspension slamming and the tracks rattling, lighter than a heavy tank. ${VEH}.`, 1.3, { variants: 3, takes: 6, proc: 'impact' }),
  // water under any hull (the rig's water entry and exit): a ford's splash and the water leaving the hull
  sfx('water_splash_in', 'vehicle', `One-shot of a tank driving fast into a shallow river ford: a big heavy splash as the bow ploughs into the water, a bow wave surging and water slapping against the steel hull. ${VEH}.`, 2.2, { variants: 3, takes: 6, proc: 'impact', punch: false }),
  sfx('water_exit', 'vehicle', `One-shot of a tank climbing out of a river onto the bank: water pouring and cascading off the steel hull and the tracks, draining and dripping. ${VEH}.`, 3, { variants: 3, takes: 6, proc: 'foley' }),
];
const hullStrikes = [
  // a crash by what it struck (STRUCK_SOUND in audioEngine.ts): beside rock, steel and masonry
  sfx('hit_timber', 'collisions', `One-shot of a tank hull ramming into the timber wall of a barn: a deep hollow wooden boom, heavy planks cracking and splintering. ${VEH}.`, 1.3, { variants: 3, takes: 6, proc: 'impact' }),
  sfx('hit_earth', 'collisions', `One-shot of a tank hull ramming into an earth bank faced with sandbags: a deep, dull, heavy thump, soil and sand spilling and pattering down. ${VEH}.`, 1.3, { variants: 3, takes: 6, proc: 'impact' }),
];
const worldBreaks = [
  // a light vehicle going up (EXPLOSION_BY_MASS): not a 60 t tank's blast
  sfx('vehicle_explode_light', 'destruction', `One-shot of a light armoured vehicle destroyed by an internal explosion: a sharp, violent explosion, thin metal tearing, a smaller secondary explosion, light debris falling. ${FIELD}, ${NO_MUSIC}.`, 4, { variants: 3, takes: 10, proc: 'impact', critic: 'explosion' }),
  // a roof by what it is made of (ROOF_FALL in destructionSounds.ts): roof_fall stays the tiled roof
  sfx('roof_fall_concrete', 'buildings', `One-shot of the flat reinforced concrete roof slab of a building caving in: a deep crack of breaking concrete, the heavy slab crashing down with a thunderous thud, concrete chunks and rebar clattering. ${BLD40}.`, 3.5, { variants: 2, takes: 5, proc: 'debris', punch: false }),
  sfx('roof_fall_earth', 'buildings', `One-shot of the flat earth roof of a mud-brick desert house caving in: wooden roof beams cracking, a heavy soft thump of packed earth and clay falling in, a long pouring hiss of dust, sand and clods. ${BLD40}.`, 3.5, { variants: 2, takes: 5, proc: 'debris', punch: false }),
  sfx('roof_fall_timber', 'buildings', `One-shot of the shingled roof of a wooden barn caving in: rafters cracking and snapping, wooden shingles and planks sliding off and clattering down in a long cascade. ${BLD40}.`, 3.5, { variants: 2, takes: 5, proc: 'debris', punch: false }),
  // the moments that played nothing: an active protection system's intercept (aps:intercept), a drone shot down
  sfx('aps_intercept', 'destruction', `One-shot of a tank's active protection system defeating an incoming anti-tank missile a few metres from the vehicle: one sharp, violent bang of the interceptor charge, the missile's warhead blown apart in mid-air, fragments rattling off steel armour. ${FIELD}, ${NO_MUSIC}.`, 2, { variants: 3, takes: 8, proc: 'impact', critic: 'explosion' }),
  sfx('drone_shot_down', 'aerial', `One-shot of a small quadcopter drone hit by gunfire in mid-air: a sharp crack of carbon fibre and plastic shattering, its electric motors sputtering and whining down, pieces clattering onto the ground. ${NO_MUSIC}.`, 2, { variants: 3, takes: 6, proc: 'impact', punch: false }),
];
const modeSounds = [
  // openers for the modes that opened on the generic battle sting (MODE_OPENER, exhaustive over the mode ids): field
  // sounds, not music, so each mode is recognisable by ear
  sfx('mode_ctf_opener', 'stingers', `Sound effect: a large flag snapping open in a strong wind on a tall steel flagpole, the halyard and its clips clanging against the pole, heard close by. ${NO_MUSIC}.`, 3.5, { variants: 1, takes: 4, proc: 'sting', ch: 'stereo' }),
  sfx('mode_zone_opener', 'stingers', `Sound effect: a position being dug in on open ground: shovels biting into earth, heavy sandbags thrown down with dull thumps, a steel picket hammered into the ground. ${NO_MUSIC}.`, 4, { variants: 1, takes: 4, proc: 'sting', ch: 'stereo' }),
  sfx('mode_mars_opener', 'stingers', `Sound effect: the airlock of a sealed armoured vehicle cycling on another planet: a heavy hatch seal locking with a deep thud, air hissing out through a pressure valve, a low hollow rumble. ${NO_MUSIC}.`, 4, { variants: 1, takes: 4, proc: 'sting', ch: 'stereo' }),
  sfx('mode_drone_opener', 'stingers', `Sound effect: several small quadcopter combat drones spinning up together on the ground close by and lifting off, a rising swarm of buzzing propeller whines climbing away into the sky. ${NO_MUSIC}.`, 4, { variants: 1, takes: 4, proc: 'sting', ch: 'stereo' }),
  sfx('mode_range_opener', 'stingers', `Sound effect: a military firing range's warning siren sounding two long low blasts across open ground, heard from a few hundred metres. ${FIELD}, ${NO_MUSIC}.`, 4, { variants: 1, takes: 4, proc: 'sting', ch: 'stereo' }),
  // mode events that played nothing (MODE_EVENT_SOUND): the Horde's special waves, the Frontline's counter-attack
  sfx('mode_horde_swarm', 'stingers', `Sound effect: an attack warning siren over a ruined town rising and falling rapidly in a fast, urgent warble, heard from far away. ${FIELD}, ${NO_MUSIC}.`, 5, { variants: 1, takes: 4, proc: 'sting', ch: 'stereo' }),
  sfx('mode_counter_attack', 'stingers', `Sound effect: a signal flare fired from a flare pistol far across a battlefield, about 400 metres away: a hollow pop and a long fizzing hiss as the flare climbs and burns. ${FIELD}, ${NO_MUSIC}.`, 4, { variants: 2, takes: 6, proc: 'oneshot' }),
  // Turbo Ball's steel mooring buoy struck by anyone, heard where it is (it was a flat interface sound for the striker only)
  sfx('ball_strike', 'props', `One-shot of a huge hollow welded steel mooring buoy struck hard by a tank: a deep, hollow, resonant boom of thick steel plate and a short ringing clang that dies quickly. ${NO_MUSIC}.`, 1.5, { variants: 4, takes: 8, proc: 'impact' }),
  // capture the flag by perspective (FLAG_CUE): their flag in our hands is not our flag lost
  sfx('ui_flag_seized', 'ui', `One-shot ${UI_BRASS}: the enemy flag seized, a firm rising low two-note brass call over one deep drum hit.`, 1.4, { variants: 1, takes: 4, proc: 'ui' }),
];
// Air Support's call-ins (air-support-270, 2026-11-05; the owner: "call in 3 differennt kinnds of airstrikes with their own
// special effects annd sounnt", "keep and add artillery annd recon"). The strike jets are engine loops the aircraft rig
// flies along each call-in's path (src/audio/airSupportAudio.ts: its distance law, air, pan and Doppler give the pass);
// the A-10's GAU-8 is one burst per run, heard before the jet's roar arrives; a falling round or bomb whistles down to its
// landing; the GBU-12 lands on its own blast; the targeted crew's hull warns it; a downed aircraft crashes where it falls.
// Each names its ear-proxy class (tools/audio/sfx-critic.py: jet, gau8, incoming, alarm, explosion).
const AIR_LOOP = `Continuous at an even level from start to end. ${FIELD}, ${NO_MUSIC}.`;
const airSupport = [
  sfx('air_jet_attack_loop', 'aerial', `Seamless loop of a twin-engine military ground-attack jet flying low and fast past the listener, heard from the ground: the steady high whine of its turbofan engines over a deep roaring rush of air. ${AIR_LOOP}`, 6, { loop: true, variants: 1, takes: 4, proc: 'loop', critic: 'jet' }),
  // (a "deep jet engine roar with a tearing rumble" was heard as wind, 0 of 4 as shipped: the engine's own whine is named)
  sfx('air_jet_fast_loop', 'aerial', `Seamless loop of a single-engine military fighter jet flying fast a few hundred metres up, heard from the ground: the loud, high whine of its jet engine over a powerful deep roar. ${AIR_LOOP}`, 6, { loop: true, variants: 1, takes: 6, proc: 'loop', critic: 'jet' }),
  sfx('air_jet_recon_loop', 'aerial', `Seamless loop of a military reconnaissance jet flying fast and high overhead, heard from the ground: a distant, rushing jet engine roar with a thin hiss and a low rumble. ${AIR_LOOP}`, 6, { loop: true, variants: 1, takes: 4, proc: 'loop', critic: 'jet' }),
  sfx('air_gau8_close', 'weapons', `Field recording of an A-10 attack jet firing its 30 mm rotary cannon in one long burst while diving low overhead: a deep, ripping, tearing BRRRT, the rounds firing so fast they blur into one continuous roar, the burst stopping sharply. ${DOCUMENTARY}`, 3, { inf: 0.6, variants: 3, takes: 8, proc: 'cannon', critic: 'gau8' }),
  sfx('air_gau8_far', 'weapons', `Field recording of an A-10 attack jet firing its 30 mm rotary cannon in one long burst about two kilometres away, heard on the ground: a deep, growling, ripping BRRRT, the rounds blurring into one low continuous tearing burst, echoing off the hills. ${DOCUMENTARY}`, 3.5, { inf: 0.6, variants: 2, takes: 6, proc: 'weapon-far', critic: 'gau8' }),
  // (the first prompts, "falling … toward the listener … cut off suddenly at the end", came back with their landing:
  // 1 of 8 shells and 1 of 6 bombs passed, the rest heard as an explosion or as music; the flight alone is asked for. A
  // shell's "scream" was heard as a siren, 1 of 8; the bomb's own wording, a whistle and a rush of air, is the shell's too)
  sfx('air_shell_incoming', 'flyby', `Sound effect: the whistle of a heavy artillery shell falling through the air: one falling whistle and a fast, tearing rush of air, getting louder and louder. Only the shell's whistle in the air. ${DOCUMENTARY}`, 3, { inf: 0.55, variants: 3, takes: 10, proc: 'oneshot', critic: 'incoming' }),
  sfx('air_bomb_fall', 'flyby', `Sound effect: the whistle of a heavy bomb falling through the air from a great height: one long, deep, falling whistle and a rushing roar of air, getting louder and louder. Only the bomb's whistle in the air. ${DOCUMENTARY}`, 4.5, { inf: 0.55, variants: 2, takes: 8, proc: 'oneshot', critic: 'incoming' }),
  sfx('air_bomb_blast', 'destruction', `One-shot of a 500-pound aircraft bomb exploding on open ground about a hundred metres away: one enormous, deep, concussive blast, a shock wave that shakes the ground, earth and debris raining down, deep thunder rolling away. ${FIELD}, ${NO_MUSIC}.`, 6, { variants: 3, takes: 8, proc: 'impact', critic: 'explosion' }),
  sfx('air_crash', 'destruction', `One-shot of a military jet aircraft crashing into the ground at high speed a few hundred metres away: a violent impact of tearing metal and a huge explosion, burning wreckage tumbling and scattering. ${FIELD}, ${NO_MUSIC}.`, 5, { variants: 2, takes: 6, proc: 'impact', critic: 'explosion' }),
  sfx('air_strike_warning', 'edge', `One-shot inside a tank's steel crew compartment: the vehicle's laser warning receiver alarm going off, a fast repeated two-tone electronic warble, urgent and insistent, muffled by the hull. ${NO_MUSIC}.`, 2, { variants: 1, takes: 6, proc: 'ui', critic: 'alarm' }),
];
// The night's own life (SPOT_HOURS in environmentScenes.ts): a night battle no longer hears songbirds, larks and roosters.
const SPOTS_NIGHT = [
  ['owl', 'a tawny owl hooting twice in the dark', 2.5, 2],
  ['crickets', 'a short burst of field crickets chirping in the grass at night, then falling quiet', 4, 2],
  ['nightjar', 'a nightjar churring in the dark, a long low purring trill', 4, 2],
  ['night_insects', 'tropical frogs and insects calling in a humid jungle at night, a short swell and then quiet', 4, 2],
  ['fox', 'a red fox barking twice in the distance at night', 2, 2],
];
const nightSpots = SPOTS_NIGHT.map(([id, desc, dur, variants]) => sfx(`spot_${id}`, 'spots',
  `One-shot of ${desc}, outdoors at a distance, natural. ${NO_MUSIC}.`, dur, { variants, takes: variants + 2, proc: 'spot' }));

// impact-materials-269 (owner 2026-11-03: "ricochets off ground shouldnt sound like metal"): every impact sounds of the
// material it struck (src/audio/impactMaterials.ts). The ground's skips, the running gear, skirts, cages, racks and wrecks
// a round strikes, the steel ricochet's whine alone (under a steel strike, never anywhere else), the spall of the driver's
// station and the engine bay, the near misses of autocannon and supersonic full-bore rounds, bullets and debris by the
// ground. Nothing here rings or whines but the whine itself: every other prompt excludes them.
const NO_RING = 'No metal, no ring, no clang, no ricochet whine, no explosion';
const SKIP = 'One-shot of a solid tank shell skipping off';
const STRIKE = 'One-shot of a tank shell';
const impactMaterials = [
  // a ground graze: the round skips off the ground at a shallow angle (impactAngleDeg >= 72)
  sfx('graze_earth', 'impacts', `${SKIP} flat open ground at a shallow angle, recorded 30 metres away: a dull heavy thump into the earth, a spray of dirt and torn turf thrown forward, the round tumbling away with a low flutter. ${NO_RING}, ${NO_MUSIC}.`, 1.6, { inf: 0.6, variants: 3, takes: 8, proc: 'impact' }),
  // graze_sand, graze_snow, strike_wreck and spall_driver were re-prompted under the ear proxy (gun-reports-269's YAMNet,
  // 2026-11-04): a 'low flutter' was heard as a motorcycle, a fart or a zipper, a 'hissing sheet' of sand as spray paint
  // and tools, a wreck's 'hollow boom' and the driver's 'deafening bang' as a drum.
  sfx('graze_sand', 'impacts', `${SKIP} loose desert sand at a shallow angle, recorded 30 metres away: a heavy dull thud into the sand, a sheet of sand thrown forward and raining back down, the round whooshing away. ${NO_RING}, ${NO_MUSIC}.`, 1.6, { inf: 0.6, variants: 3, takes: 12, proc: 'impact' }),
  sfx('graze_mud', 'impacts', `${SKIP} wet muddy ground at a shallow angle, recorded 30 metres away: a heavy wet slap into the mud, mud and water spattering, the round tumbling away with a low flutter. ${NO_RING}, ${NO_MUSIC}.`, 1.6, { inf: 0.6, variants: 3, takes: 8, proc: 'impact' }),
  sfx('graze_snow', 'impacts', `${SKIP} deep snow at a shallow angle, recorded 30 metres away: a heavy muffled thud into packed snow, a crunching spray of snow and ice chunks thrown forward and falling back, the round whooshing away. ${NO_RING}, ${NO_MUSIC}.`, 1.6, { inf: 0.6, variants: 3, takes: 8, proc: 'impact' }),
  sfx('graze_paved', 'impacts', `${SKIP} an asphalt road at a shallow angle, recorded 30 metres away: a hard flat crack on the road surface, chips of asphalt and grit scattering across it, the round tumbling away with a low flutter. ${NO_RING}, ${NO_MUSIC}.`, 1.6, { inf: 0.6, variants: 3, takes: 8, proc: 'impact' }),
  sfx('graze_water', 'impacts', `${SKIP} the flat surface of a lake at a shallow angle, recorded 30 metres away: a sharp slapping splash and a long tearing sheet of spray as the round skips on across the water. ${NO_RING}, ${NO_MUSIC}.`, 1.8, { inf: 0.6, variants: 3, takes: 8, proc: 'impact' }),
  // what a round strikes on a tank besides its armour plate (sim/plateMaterial.ts)
  sfx('strike_track', 'impacts', `${STRIKE} smashing into a tank's steel track at close range: a heavy hard clank of steel track links, link pins and broken links rattling and slapping against the road wheels. A short dull steel blow, no bell-like ring, no ricochet whine, no explosion, ${NO_MUSIC}.`, 1.6, { inf: 0.6, variants: 3, takes: 8, proc: 'impact' }),
  sfx('strike_wheel', 'impacts', `${STRIKE} smashing into a tank's road wheel at close range: a heavy deep dull blow of a steel wheel and its rubber tyre, the suspension arm clunking hard. No bell-like ring, no ricochet whine, no explosion, ${NO_MUSIC}.`, 1.6, { inf: 0.6, variants: 3, takes: 8, proc: 'impact' }),
  sfx('strike_rubber', 'impacts', `${STRIKE} tearing through a tank's thick rubber side skirt at close range: a flat heavy slap and a ripping tear of rubber and fabric, the torn skirt flapping. ${NO_RING}, ${NO_MUSIC}.`, 1.4, { inf: 0.6, variants: 3, takes: 8, proc: 'impact' }),
  sfx('strike_cage', 'impacts', `${STRIKE} smashing into the slat armour cage of steel bars around a tank's turret: a loud clattering crash of steel bars bending and rattling, bolts snapping. No bell-like ring, no ricochet whine, no explosion, ${NO_MUSIC}.`, 1.6, { inf: 0.6, variants: 3, takes: 8, proc: 'impact' }),
  sfx('strike_stowage', 'impacts', `${STRIKE} tearing through a tank turret's bustle rack full of stowed kit: a heavy thump into packed canvas bags, tarpaulins and jerrycans, the steel mesh basket rattling, kit tumbling out. ${NO_RING}, ${NO_MUSIC}.`, 1.6, { inf: 0.6, variants: 3, takes: 8, proc: 'impact' }),
  sfx('strike_wreck', 'impacts', `${STRIKE} slamming into the side of a burnt-out tank wreck, recorded 20 metres away: one heavy, dull, dead thud of thick scorched steel struck hard, like a sledgehammer on heavy steel plate, loose burnt fittings rattling, ash and grit pouring down. No bright ring, no ricochet whine, no explosion, ${NO_MUSIC}.`, 1.6, { inf: 0.6, variants: 3, takes: 8, proc: 'impact' }),
  // the deflected round leaving a steel face: under a steel strike only (impactMaterials.ts WHINE)
  sfx('ricochet_whine', 'impacts', `Sound effect: the ricochet whine of a heavy round deflected off steel armour, heard close by: one single high whistling whine that bends down in pitch as the tumbling round flies off, fading away fast. Only the whine: no impact, no clang, no explosion. ${NO_MUSIC}.`, 1.4, { inf: 0.7, variants: 3, takes: 8, proc: 'oneshot' }),
  // a penetration's spall by the compartment it bursts into (the fighting compartment's is pen_interior)
  sfx('spall_driver', 'impacts', `One-shot recorded in the driver's seat inside a tank as an enemy shell punches through the front armour just ahead: one violent crash of steel tearing open in a cramped steel space, a shower of steel fragments clattering and rattling off the walls all around, then the hiss of a burst hydraulic line. ${NO_MUSIC}.`, 2.2, { inf: 0.6, variants: 2, takes: 6, proc: 'impact' }),
  sfx('spall_engine', 'impacts', `One-shot heard inside a tank's crew compartment as an enemy shell punches into the engine compartment behind the bulkhead: a heavy muffled bang through the steel bulkhead, metal tearing in the engine bay, a burst of hissing coolant and steam. ${NO_MUSIC}.`, 2.2, { inf: 0.6, variants: 2, takes: 6, proc: 'impact' }),
  // near misses by calibre and speed (impactMaterials.ts nearMissAsset)
  sfx('flyby_autocannon', 'flyby', `Sound effect: a single 30 mm autocannon round snapping past very close to the listener: one sharp loud supersonic crack with a short tearing whizz. One isolated sound. ${NO_MUSIC}.`, 1, { inf: 0.7, variants: 3, takes: 8, proc: 'oneshot' }),
  sfx('flyby_shell_crack', 'flyby', `Sound effect: a single large tank shell snapping past very close to the listener at supersonic speed: one extremely sharp, loud crack of its shock wave like a whip, at once a short heavy tearing rush of air that fades. One isolated sound. No explosion, ${NO_MUSIC}.`, 1.4, { inf: 0.7, variants: 3, takes: 8, proc: 'oneshot' }),
  // machine-gun bullets into the ground and the soft parts of a tank (no ricochet whine: the 2026-10-03 lesson)
  sfx('bullet_sand', 'impacts', `Sound effect: one single heavy machine-gun bullet striking loose dry sand: a soft short thud and a hiss of sand grains, no ricochet whine. ${NO_MUSIC}. Very loud, with an immediate hard attack.`, 1, { inf: 0.7, variants: 4, takes: 8, proc: 'impact' }),
  sfx('bullet_snow', 'impacts', `Sound effect: one single heavy machine-gun bullet striking deep snow: a muffled soft puff and a crunch of snow, no ricochet whine. ${NO_MUSIC}. Very loud, with an immediate hard attack.`, 1, { inf: 0.7, variants: 4, takes: 8, proc: 'impact' }),
  sfx('bullet_mud', 'impacts', `Sound effect: one single heavy machine-gun bullet striking wet mud: a short wet splat and a spatter of mud, no ricochet whine. ${NO_MUSIC}. Very loud, with an immediate hard attack.`, 1, { inf: 0.7, variants: 4, takes: 8, proc: 'impact' }),
  sfx('bullet_paved', 'impacts', `Sound effect: one single heavy machine-gun bullet striking an asphalt road: one sharp hard crack with a soft gritty hiss of fine dust after it, a single hit, no ricochet whine. ${NO_MUSIC}. Very loud, with an immediate hard attack.`, 1, { inf: 0.7, variants: 4, takes: 8, proc: 'impact' }),
  sfx('bullet_rubber', 'impacts', `Sound effect: one single heavy machine-gun bullet striking a tank's thick rubber side skirt: a short dull flat slap of heavy rubber, no metallic ping, no ricochet whine. ${NO_MUSIC}. Very loud, with an immediate hard attack.`, 1, { inf: 0.7, variants: 4, takes: 8, proc: 'impact' }),
  sfx('bullet_stowage', 'impacts', `Sound effect: one single heavy machine-gun bullet striking a tank turret's stowage basket full of canvas bags and tarpaulins: one short dull thump into packed canvas with a soft rustle after it, a single hit, no ricochet whine. ${NO_MUSIC}. Very loud, with an immediate hard attack.`, 1, { inf: 0.7, variants: 4, takes: 8, proc: 'impact' }),
  // what a close burst throws, by the ground it dug: on the ground round it, and on our hull
  sfx('debris_sand', 'impacts', `One-shot of sand and fine grit raining down onto desert ground after an explosion nearby: a long hiss and patter of falling sand and small stones. ${NO_MUSIC}.`, 3, { variants: 2, takes: 5, proc: 'debris' }),
  sfx('debris_mud', 'impacts', `One-shot of clods of wet mud and water splattering down onto soft ground after an explosion nearby: wet slaps, splats and drips. ${NO_MUSIC}.`, 3, { variants: 2, takes: 5, proc: 'debris' }),
  sfx('debris_snow', 'impacts', `One-shot of snow and frozen clods falling back onto deep snow after an explosion nearby: soft dull thumps and a powdery hiss. ${NO_MUSIC}.`, 3, { variants: 2, takes: 5, proc: 'debris' }),
  sfx('debris_grit', 'impacts', `One-shot of chunks of asphalt, concrete grit and small stones raining down onto a hard road after an explosion nearby: clattering chips and gravel. ${NO_MUSIC}.`, 3, { variants: 2, takes: 5, proc: 'debris' }),
  sfx('hull_patter_sand', 'edge', `One-shot of sand and grit raining down onto a steel tank hull after a near miss: a hissing patter of sand and small stones on steel. ${NO_MUSIC}.`, 2, { variants: 2, takes: 5, proc: 'foley' }),
  sfx('hull_patter_mud', 'edge', `One-shot of wet mud clods slapping down onto a steel tank hull after a near miss: heavy wet splats and drips on steel. ${NO_MUSIC}.`, 2, { variants: 2, takes: 5, proc: 'foley' }),
  sfx('hull_patter_snow', 'edge', `One-shot of snow and frozen clods thumping down onto a steel tank hull after a near miss: soft dull thumps and a powdery hiss on steel. ${NO_MUSIC}.`, 2, { variants: 2, takes: 5, proc: 'foley' }),
  sfx('hull_patter_grit', 'edge', `One-shot of chips of asphalt, gravel and concrete grit rattling down onto a steel tank hull after a near miss on a road: hard clattering stones on steel. ${NO_MUSIC}.`, 2, { variants: 2, takes: 5, proc: 'foley' }),
  sfx('hull_patter_water', 'edge', `One-shot of a heavy shower of water spray falling back onto a steel tank hull after a shell landed in the water close by: a rushing downpour drumming on steel. ${NO_MUSIC}.`, 2, { variants: 2, takes: 5, proc: 'foley' }),
];

// ------------------------------------------------------------- sfx-coverage-283 ---
// Every action a player hears has its own sound (the owner, 2026-12-08: "make sure we have sound effects for stuff like
// our rockets in rocket modes, swinging swords, etc made using our elevenlabs generation pipeline. check all modes and
// possibilities"). The census (src/audio/soundCensus.ts) found each of these silent or borrowing another thing's sound.

// The rocket-boost modes (Turbo Ball, Gravity, Sword Tanks): the jump, the Turbo leap and the air spin's thrusters had
// all played `jump_launch`, a hydraulic hiss and clunk. A tank's boost is a rocket motor strapped to its hull.
const BOOST = `heard 20 metres away outdoors, no engine, no explosion, no gunshot, ${NO_MUSIC}`;
const rocketBoosts = [
  short(sfx('rocket_jump', 'vehicle', `Sound effect: a solid rocket booster strapped under a heavy steel tank igniting for one short kick that throws it into the air: a hard thump of ignition, a fierce roaring rush of rocket exhaust for a second, then cut off. ${BOOST}.`, 1.6, { inf: 0.55, variants: 3, takes: 8, proc: 'weapon-close', critic: 'rocket' })),
  short(sfx('rocket_turbo', 'vehicle', `Sound effect: a big rocket motor on the back of a heavy steel tank firing a full burn that hurls it forward: a deep thump of ignition, a long tearing roar and hiss of rocket exhaust rushing past, fading as it flies away. ${BOOST}.`, 2.2, { inf: 0.55, variants: 3, takes: 8, proc: 'weapon-close', critic: 'rocket' })),
  short(sfx('thruster_burn', 'vehicle', `Sound effect: a steering rocket thruster on a heavy steel vehicle firing one short burst: a sharp hissing roar of rocket exhaust, half a second long, that cuts off cleanly. ${BOOST}.`, 0.8, { inf: 0.55, variants: 3, takes: 8, proc: 'weapon-close', critic: 'rocket' })),
  sfx('thruster_puff', 'vehicle', `One-shot of a small cold-gas thruster on a steel vehicle giving one brief puff: a short sharp pressurised gas jet hiss with a soft pop, very short. No engine, no clunk, ${NO_MUSIC}.`, 0.5, { variants: 3, takes: 6, proc: 'foley' }),
];

// Unguided rockets (the TOS-1A): each rocket is its own launch, so a ripple is heard as the rockets leave one by one (the
// salvo recording, a whole ripple, had played once per rocket: 24 ripples overlapping).
const rockets = [
  short(sfx('rocket_launch', 'weapons', `Sound effect: one single heavy unguided artillery rocket fired from a launcher tube 50 metres away: a deep thump of ignition and a fierce tearing roar of its motor as it screams away overhead and fades. Only one rocket. ${MOTOR}`, 2.5, { inf: 0.6, variants: 3, takes: 10, proc: 'weapon-close', critic: 'rocket' })),
  short(sfx('rocket_launch_far', 'weapons', `Sound effect: far off, about two kilometres away, one single heavy artillery rocket launched: a distant dull thump and the long rushing roar of its motor crossing the sky and fading. Only one rocket. ${FLIGHT}`, 3, { inf: 0.6, variants: 2, takes: 8, proc: 'weapon-far', critic: 'rocket' })),
  sfx('rocket_flight_loop', 'weapons', `Seamless loop of a heavy unguided artillery rocket motor in flight close by: a harsh, rough, constant roaring rush with a deep rumble, no whistle, constant intensity. ${NO_MUSIC}.`, 4, { loop: true, variants: 1, takes: 3, proc: 'loop' }),
];

// Sword Tanks: a tank's sword is a steel blade metres long on the gun, swung by the turret. Each family of moves is heard
// by its weight (the rapier's light cuts, the sabre's, the greatsword's), a thrust by its own, and the blade meeting
// armour, a blade or a guard as steel. Never a shell's sound (the blade had played the shell penetration bank).
const BLADE = `a huge steel sword blade several metres long, heard close by outdoors. No engine, no gunshot, no explosion, no voices, ${NO_MUSIC}`;
const swords = [
  sfx('sword_swing_light', 'melee', `One-shot of a fast light cut through the air by ${BLADE}: one quick thin whooshing swish with a high steel whistle, short.`, 0.6, { variants: 3, takes: 6, proc: 'foley' }),
  sfx('sword_swing_medium', 'melee', `One-shot of a full sweeping cut through the air by ${BLADE}: one strong whooshing swing with a ringing steel edge, rising and falling.`, 0.8, { variants: 3, takes: 6, proc: 'foley' }),
  sfx('sword_swing_heavy', 'melee', `One-shot of a slow, massive sweeping cleave through the air by ${BLADE}: one deep heavy whoom of air pushed aside by a great weight of steel, low and powerful.`, 1.1, { variants: 3, takes: 6, proc: 'foley' }),
  sfx('sword_thrust_light', 'melee', `One-shot of a quick straight jab forward by ${BLADE}: one short sharp zip of the point through the air and a tight steel slide.`, 0.5, { variants: 3, takes: 6, proc: 'foley' }),
  sfx('sword_thrust_heavy', 'melee', `One-shot of a powerful lunge straight forward by ${BLADE}: a sharp steel slide as the blade drives out and one fast piercing rush of air.`, 0.8, { variants: 3, takes: 6, proc: 'foley' }),
  sfx('sword_chop', 'melee', `One-shot of a heavy overhead chop brought straight down by ${BLADE}: a rising wind-up and a fast deep downward whoosh, heavy and committed.`, 1, { variants: 3, takes: 6, proc: 'foley' }),
  sfx('sword_whirl', 'melee', `One-shot of ${BLADE} spun round in one full circle: a deep rotating whooshing that sweeps past twice, doppler round and round, then stops.`, 1.2, { variants: 2, takes: 4, proc: 'foley' }),
  sfx('sword_guard_raise', 'melee', `One-shot of ${BLADE} snapped up into a guard: a short steel slide and a firm metal set, the blade humming.`, 0.7, { variants: 2, takes: 4, proc: 'foley' }),
  sfx('sword_parry', 'melee', `Sound effect: ${BLADE} parrying another huge blade: a loud bright steel-on-steel clang with a scraping slide and a long ringing shimmer of the steel.`, 1.2, { variants: 3, takes: 6, proc: 'impact', punch: false }),
  sfx('sword_guard_break', 'melee', `Sound effect: a guard smashed aside by a crushing blow of ${BLADE}: a violent heavy steel clang, a grinding scrape and a jarring metal shudder.`, 1.5, { variants: 2, takes: 4, proc: 'impact', punch: false }),
  sfx('sword_strike_light', 'melee', `Sound effect: the edge of ${BLADE} slicing into the steel armour plate of a tank: a sharp biting clang and a short scraping cut along the plate.`, 0.9, { variants: 3, takes: 6, proc: 'impact', punch: false }),
  sfx('sword_strike_heavy', 'melee', `Sound effect: ${BLADE} hacking hard into the thick armour of a tank: a heavy crunching steel chop, a deep clang of the hull and grinding metal.`, 1.4, { variants: 3, takes: 6, proc: 'impact', punch: false }),
  sfx('sword_streak', 'melee', `One-shot of a bright metallic shing of ${BLADE} ringing after a clean hit: a clear high steel ring that shimmers and fades, no impact.`, 1, { variants: 2, takes: 4, proc: 'foley' }),
  sfx('sword_refused', 'melee', `One-shot of a turret's heavy blade drive straining and stalling, too tired to swing: a servo motor whining up and dying, a dull clunk of the blade sagging. No whoosh, ${NO_MUSIC}.`, 0.9, { variants: 2, takes: 4, proc: 'foley' }),
  sfx('sword_stance_swap', 'melee', `One-shot of ${BLADE} re-gripped on its mount: a steel slide, a heavy ratchet and a locking clack.`, 0.8, { variants: 2, takes: 4, proc: 'foley' }),
  sfx('sword_clash', 'melee', `Sound effect: two huge steel blades several metres long glancing off each other in passing: a hard ringing clang and a fast grinding scrape of edge along edge. No engine, ${NO_MUSIC}.`, 1.2, { variants: 3, takes: 6, proc: 'impact', punch: false }),
  sfx('sword_draw', 'melee', `One-shot of ${BLADE} sliding out of its housing along a gun barrel: a long smooth steel scrape that rings as it locks out.`, 1, { variants: 2, takes: 4, proc: 'foley' }),
];

// Equipment by item (the engine had chosen by slot: ammunition restocked in slot 3 discharged the fire suppression).
const CREW = `close-miked inside and around a tank, ${NO_MUSIC}`;
const items = [
  sfx('track_links_fit', 'equipment', `One-shot of a tank crew refitting a broken track: heavy steel track links dragged, a track pin hammered home with a sledgehammer, a final clank. ${CREW}.`, 2.2, { variants: 2, takes: 4, proc: 'foley' }),
  sfx('rations_open', 'equipment', `One-shot of a tank crew breaking out field rations: a ration tin opened, foil packets torn, a canteen cap unscrewed. ${CREW}.`, 1.8, { variants: 2, takes: 4, proc: 'foley' }),
  sfx('fire_suppression_arm', 'equipment', `One-shot of a tank's automatic fire suppression system being armed: a heavy relay clack, a pressure valve opening with a short hiss and a steady electronic tick. No discharge, ${CREW}.`, 1.5, { variants: 2, takes: 4, proc: 'foley' }),
  sfx('governor_override', 'equipment', `One-shot of a tank's engine governor being overridden: a throttle linkage clack, then the diesel engine surging up to a strained high rev and holding there. ${NO_MUSIC}.`, 2, { variants: 2, takes: 4, proc: 'foley' }),
  sfx('ammo_restock', 'equipment', `One-shot of a tank crew restocking ammunition: heavy brass shells handed in and slid one after another into steel racks, each seating with a dull clunk, a rack strap pulled tight. ${CREW}.`, 2.2, { variants: 2, takes: 4, proc: 'foley' }),
  sfx('smoke_reload', 'equipment', `One-shot of a tank crewman reloading the smoke grenade dischargers on the turret: metal grenade canisters slid into short launch tubes, each seating with a hollow clunk, a cover snapped shut. ${CREW}.`, 1.8, { variants: 2, takes: 4, proc: 'foley' }),
  sfx('foliage_camo', 'equipment', `One-shot of a tank crew throwing leafy branches and brush over a steel hull for camouflage: rustling leaves, snapping twigs, branches scraping on steel. ${NO_MUSIC}.`, 2, { variants: 2, takes: 4, proc: 'foley' }),
  sfx('aps_charge', 'equipment', `One-shot of a tank's active protection system powering up: relays clacking, a radar unit spinning up with a low rising electronic hum, a ready click. No beeps, ${CREW}.`, 1.6, { variants: 2, takes: 4, proc: 'foley' }),
  sfx('ir_jammer', 'equipment', `One-shot of an infrared jammer on a tank switched on: a switch thrown, a lamp unit spinning up with a whirring motor and a soft steady pulsing buzz. No beeps, ${CREW}.`, 1.6, { variants: 2, takes: 4, proc: 'foley' }),
];

// The other actions the census found silent or borrowed.
const actions = [
  sfx('drone_recall', 'aerial', `Sound effect: a small quadcopter drone's four electric motors pitching up as it turns and climbs away to fly home, a rising buzzing whine moving off. ${NO_MUSIC}.`, 1.2, { variants: 2, takes: 4, proc: 'foley' }),
  sfx('drone_dock', 'aerial', `One-shot of a small quadcopter drone landing on a steel rack on a tank: its buzzing motors winding down to a stop, a light plastic tap and a latch clicking shut. ${NO_MUSIC}.`, 1.8, { variants: 2, takes: 4, proc: 'foley' }),
  sfx('drone_battery_dead', 'aerial', `Sound effect: a small quadcopter drone's battery dying in flight: its buzzing electric motors stuttering, sputtering and whining down to silence. No explosion, ${NO_MUSIC}.`, 1.6, { variants: 2, takes: 4, proc: 'foley' }),
  sfx('scuttle_arm', 'equipment', `One-shot of a demolition charge being armed inside a tank: a safety pin pulled with a metal ping, a firing device twisted with a heavy click, a fuse starting to fizz. ${CREW}.`, 1.6, { variants: 2, takes: 4, proc: 'foley' }),
  sfx('boost_ready', 'ui', `One-shot ${UI}: a rocket booster's igniter charging up and arming, a short rising electric whine ending in a solid clack.`, 0.6, { variants: 1, takes: 4, proc: 'ui' }),
  sfx('range_reset', 'props', `One-shot of a firing range's steel pop-up targets resetting: pneumatic cylinders hissing, heavy steel target plates swinging back up one after another with clanks. ${FIELD}, ${NO_MUSIC}.`, 2.2, { variants: 2, takes: 4, proc: 'foley' }),
  sfx('supply_chute_open', 'aerial', `One-shot of a supply crate dropped from an aircraft overhead: its parachute snapping open with a loud fabric crack and the canopy rustling as it fills with air. ${FIELD}, ${NO_MUSIC}.`, 1.6, { variants: 2, takes: 4, proc: 'foley' }),
  sfx('pickup_medical', 'ui', `One-shot ${UI}: a heavy steel medical kit case snapped open, a dull latch and bandage packets rustling.`, 1.2, { variants: 1, takes: 4, proc: 'ui' }),
  sfx('camera_mode_switch', 'equipment', `One-shot of a military targeting camera switching between daylight and thermal view: a solid relay click and a short soft rising whine of a cooled sensor. No beeps, ${NO_MUSIC}.`, 0.6, { variants: 2, takes: 4, proc: 'foley' }),
  sfx('drum_reload', 'mechanism', `One-shot of a tank's revolving drum autoloader being refilled: heavy shells slid into a steel drum one after another, the drum indexing round with a ratchet, a heavy lock, ${TURRET}. ${NO_MUSIC}.`, 1.8, { variants: 2, takes: 4, proc: 'foley' }),
];

export const SFX_CATALOG = Object.freeze([
  ...weapons, ...autocannons, ...machineGuns, ...launchers, ...mechanisms, ...flybys,
  ...impacts, ...destruction, ...props, ...collisions, ...foley, ...engines, ...tracks,
  ...equipment, ...ambience, ...spots, ...edgeCases, ...radio, ...ui, ...aerial, ...stingers,
  ...structures, ...breakables, ...hullEvents, ...missileLaunches, ...bulletStrikes, ...netting, ...impactMaterials,
  ...runningGear, ...hullStrikes, ...worldBreaks, ...modeSounds, ...nightSpots, ...airSupport,
  ...rocketBoosts, ...rockets, ...swords, ...items, ...actions,
]);

/** Generated seconds (credits ≈ 10 per second on the sound-effects model). */
export function catalogSeconds(entries = SFX_CATALOG) {
  return entries.reduce((sum, e) => sum + e.dur * e.takes, 0);
}

const ids = new Set();
for (const entry of SFX_CATALOG) {
  if (ids.has(entry.id)) throw new Error(`duplicate sfx id ${entry.id}`);
  ids.add(entry.id);
  if (entry.takes < entry.variants) throw new Error(`${entry.id}: takes < variants`);
  if (entry.dur < 0.5 || entry.dur > 30) throw new Error(`${entry.id}: duration out of range`);
}
