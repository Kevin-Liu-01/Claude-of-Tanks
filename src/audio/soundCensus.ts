/**
 * The sound census (sfx-coverage-283): every event a player can hear, in every mode, and the recordings it starts.
 *
 * A row is one of three things:
 * - heard: `ids` are the recordings the event starts (all of them, or the ones its handler picks between), or `table`
 *   names the code table that holds them (the census reads the table, so the two never drift);
 * - quiet: the event has no sound of its own, and `heardAs` names the event that carries it, or `why` says why nothing
 *   should sound (a setting, a menu command, bookkeeping), or `voice` names the crew's call that is its sound;
 * - pending: the event's own recordings are built (`ids`) but another lane wires them (`pending`); `current` is what
 *   plays until then. The census counts pending rows, and counts them as silent once both lanes have merged.
 *
 * A row with `ability` sounds only in the modes whose rules give that ability; `modes` lists them, and the census
 * checks the list against each mode's ruleset (sim/matchRuleset.ts).
 *
 * soundCensus.selftest.mjs derives the event list from the code (the engine's and the crew's subscriptions, every bus
 * emit, the mode and Air Support event types, the battle facts, the round motors) and fails on an event with no row, a
 * row that names a recording the manifest lacks, a heard row with nothing to play, or a mode list its rulesets disagree
 * with.
 */
import type { GameModeId } from '../sim/gameModeCatalog.ts';

/** A ruleset ability that decides where an event can happen at all (soundCensus.selftest.mjs reads it per mode). */
export type CensusAbility = 'jump' | 'turbo' | 'airSpin' | 'sword' | 'airSupport' | 'drone' | 'gunship' | 'consumables'
  | 'respawn' | 'infection' | 'gunGame' | 'horde' | 'assault' | 'ball';

/** A code table a row's recordings come from (the census expands it). */
export type CensusTable = 'WEAPON_ROWS' | 'MODE_EVENT_SOUND' | 'AIR_EVENT_SOUND' | 'CONSUMABLE_CUE';

export interface CensusRow {
  readonly events: readonly string[];
  readonly ids?: readonly string[];
  readonly table?: CensusTable;
  readonly ability?: CensusAbility | readonly CensusAbility[];
  readonly modes?: readonly GameModeId[];
  readonly heardAs?: string;
  readonly why?: string;
  readonly voice?: readonly string[];
  readonly pending?: 'sword-combos-283';
  readonly current?: readonly string[];
  readonly note?: string;
}

const ROCKET_MODES = ['turbo_ball', 'mars', 'sword_tanks'] as const;
const CONSUMABLE_MODES = ['standard', 'capture_the_flag', 'zone_control', 'endless_horde', 'frontline_assault', 'mars', 'juggernaut',
  'infected', 'gun_game', 'drone', 'air_support', 'combined_arms', 'proving_ground', 'training', 'sword_tanks'] as const;
const RESPAWN_MODES = ['capture_the_flag', 'zone_control', 'turbo_ball', 'mars', 'juggernaut', 'infected', 'gun_game', 'drone',
  'air_support', 'combined_arms', 'sword_tanks', 'proving_ground', 'training'] as const;

export const SOUND_CENSUS: readonly CensusRow[] = Object.freeze([
  // ---------------------------------------------------------------- weapons: every mode, every gun
  { events: ['shell:fired', 'weapon:predicted', 'killcam:shot', 'auxiliary:fired'], table: 'WEAPON_ROWS',
    note: 'each weapon row\'s close and far reports, its mechanism and tail (weaponCensus.selftest keys every weapon the fleet fires; a roof gun is heard while its hull is out of sight)' },
  { events: ['motor:missile'], ids: ['missile_flight_loop', 'missile_warning'],
    note: 'a guided missile\'s motor heard along its flight (aerialRig world rig, Doppler), and its warning on the hull it flies at' },
  { events: ['motor:rocket'], ids: ['rocket_flight_loop'], note: 'an unguided rocket\'s motor heard along its flight (a TOS-1A\'s each, a strike\'s rockets)' },
  { events: ['shell:hit'], ids: ['pen_heavy', 'pen_light', 'nonpen_heavy', 'ricochet_heavy', 'ricochet_light', 'bullet_armor', 'impact_far_pen', 'tinnitus'],
    note: 'by result, calibre and material (impactMaterials.ts; impactMaterials.selftest)' },
  { events: ['shell:expired'], ids: ['rubble_crunch', 'blast_masonry', 'ground_metal'], note: 'a round ending in the ground, a wall or the air (impactMaterials.ts)' },
  { events: ['ammo:empty'], ids: ['dry_fire'], voice: ['ammo_empty'] },
  { events: ['ammo:depleted'], why: 'the last round of a type is the loader\'s call', voice: ['ammo_out_all', 'ammo_empty'] },
  { events: ['player:reload'], ids: ['latch_ready'], note: 'the loader\'s work by gun and loader make (crewProcedure.ts, onReload)' },
  { events: ['ui:shellSelected', 'ui:shellSelectionChanged'], ids: ['ammo_select', 'autoloader_carousel', 'basket_turn', 'bustle_index', 'dual_feed_switch', 'gunship_weapon_select'],
    note: 'a round picked: the loader\'s work by loader make, or the gunship\'s weapon change' },
  { events: ['ui:ammoSelectionDenied'], ids: ['ui_error'], voice: ['ammo_empty'] },
  { events: ['ui:magazineReloadStarted'], ids: ['magazine_swap', 'drum_reload'], voice: ['reloading'], note: 'an autocannon\'s box, else the main gun\'s drum (actionSounds.ts magazineReloadAsset)' },
  { events: ['ui:magazineReloadDenied', 'ui:specialActionDenied', 'ui:consumableDenied', 'ui:actionRefused', 'ui:seatBusy', 'ui:strikeDenied'], ids: ['ui_error'],
    note: 'a press the rules refused: a reload, a special action, an item, a Turbo, boost, jump, self-right or smoke with none ready, the binoculars while the drone flies, a strike' },
  { events: ['ui:specialActionResult'], ids: ['hydro_susp', 'missile_mode', 'magazine_swap'], voice: ['suspension_set', 'load_missile'] },
  { events: ['auxiliary:smokeScreens'], ids: ['smoke_launcher', 'smoke_burst'], voice: ['smoke_out'] },
  { events: ['aps:intercept'], ids: ['aps_intercept', 'hull_debris_patter'] },

  // ---------------------------------------------------------------- hulls: every mode
  { events: ['tank:destroyed', 'killcam:impact'], ids: ['burnout_blast', 'blast_sub', 'ammo_explode_far', 'expl_far', 'debris_metal', 'cookoff_loop', 'wreck_fire_loop'] },
  { events: ['tank:impact'], ids: ['hull_land', 'ram_light', 'nonpen_interior'] },
  { events: ['tank:ram', 'killcam:collision'], ids: ['ram_heavy', 'ram_light', 'hit_metal', 'nonpen_interior'] },
  { events: ['tank:fire'], ids: ['fire_ignite', 'alarm_fire_loop'], voice: ['fire', 'fire_out'] },
  { events: ['module:state'], ids: ['track_break', 'alarm_ammo'] },
  { events: ['tank:selfRight', 'tank:autoflip'], ids: ['self_right'], voice: ['back_on_tracks'] },
  { events: ['ui:scuttleHold'], ids: ['scuttle_arm'], note: 'the demolition charge armed under the crew while the key is held' },
  { events: ['ui:consumableUsed'], table: 'CONSUMABLE_CUE', ability: 'consumables', modes: CONSUMABLE_MODES,
    note: 'each item as itself, whichever slot it rides in' },
  { events: ['prop:crushed', 'prop:destroyed'], ids: ['crate_break', 'fence_wood', 'car_crush', 'wall_brick', 'glass_shatter', 'hit_metal'], note: 'by prop kind (propSounds.ts)' },
  { events: ['structure:stage', 'structure:breach'], ids: ['wall_break_brick', 'wall_break_concrete', 'collapse_brick', 'collapse_concrete'], note: 'by wall material (destructionSounds.ts)' },

  // ---------------------------------------------------------------- the rocket-boost modes: Turbo Ball, Mars, Sword Tanks
  { events: ['tank:jump'], ids: ['rocket_jump'], ability: 'jump', modes: ROCKET_MODES, note: 'the booster kick, from every hull that fires it' },
  { events: ['tank:turbo'], ids: ['rocket_turbo'], ability: 'turbo', modes: ROCKET_MODES, note: 'the full burn along the hull, from every hull' },
  { events: ['tank:thrust'], ids: ['thruster_burn', 'thruster_puff'], ability: 'airSpin', modes: ROCKET_MODES,
    note: 'the air spin\'s main burn, a counter-burn or ground dodge\'s lift puff' },
  { events: ['tank:airSpin', 'ui:airSpin'], heardAs: 'tank:thrust', ability: 'airSpin', modes: ROCKET_MODES },
  { events: ['ui:turbo'], heardAs: 'tank:turbo', ability: 'turbo', modes: ROCKET_MODES },
  { events: ['ui:modeMoves'], ids: ['boost_ready'], ability: 'turbo', modes: ROCKET_MODES, note: 'Turbo recharged: its igniter armed again' },

  // ---------------------------------------------------------------- Sword Tanks (wired at the 283 merge, Main 2026-12-10)
  { events: ['tank:blade'], ids: ['sword_strike_light', 'sword_strike_heavy', 'sword_streak'],
    ability: 'sword', modes: ['sword_tanks'], note: 'a blade landing on a hull, by weight; the combo streak\'s finisher' },
  { events: ['tank:clash'], ids: ['sword_clash'], ability: 'sword', modes: ['sword_tanks'] },
  { events: ['tank:move'], ids: ['sword_swing_light', 'sword_swing_medium', 'sword_swing_heavy', 'sword_thrust_light', 'sword_thrust_heavy',
    'sword_chop', 'sword_whirl', 'sword_stance_swap', 'sword_draw'], ability: 'sword', modes: ['sword_tanks'],
  note: 'each stance\'s moves through the air (sabre, rapier, greatsword; actionSounds.ts swordMoveSound), another hull\'s stance changed (heard ahead of its next move), the blade drawn (a hull\'s first move in a battle)' },
  { events: ['ui:stanceSelect'], ids: ['sword_stance_swap'], ability: 'sword', modes: ['sword_tanks'], note: 'our own stance key, heard as it is pressed when it changes the stance' },
  { events: ['ui:swordPress'], heardAs: 'tank:move', ability: 'sword', modes: ['sword_tanks'] },
  { events: ['tank:parry'], ids: ['sword_guard_raise', 'sword_parry', 'sword_guard_break'], ability: 'sword', modes: ['sword_tanks'] },
  { events: ['tank:swordRefused'], ids: ['sword_refused'], ability: 'sword', modes: ['sword_tanks'] },

  // ---------------------------------------------------------------- aerial: Drone, Combined Arms, AC-130, Air Support
  { events: ['aerial:drone'], ids: ['drone_spinup', 'drone_recall', 'drone_dock', 'drone_battery_dead', 'drone_link_lost'], ability: 'drone', modes: ['drone', 'combined_arms'],
    note: 'our drone\'s launch, recall, docking and flat battery; another crew\'s launch from its carrier' },
  { events: ['ui:drone'], ids: ['ui_error'], ability: 'drone', modes: ['drone', 'combined_arms'], note: 'a press while it recharges or flies home; the launch is heard from the flight' },
  { events: ['ui:flightStarted'], heardAs: 'aerial:drone' },
  { events: ['drone:down'], ids: ['drone_shot_down'] },
  { events: ['aerial:gunship'], ids: ['gunship_orbit_loop'], ability: 'gunship', modes: ['ac130'] },
  { events: ['aerial:strike_recon', 'aerial:strike_attack', 'aerial:strike_fast'], ids: ['air_jet_recon_loop', 'air_jet_attack_loop', 'air_jet_fast_loop'],
    ability: 'airSupport', modes: ['air_support', 'combined_arms'] },
  { events: ['aerial:missile'], heardAs: 'motor:missile' },
  { events: ['aerial:rocket'], heardAs: 'motor:rocket' },
  { events: ['mode:strike_called', 'mode:strike_round', 'mode:aircraft_hit', 'mode:aircraft_down', 'mode:recon_pass', 'mode:strike_denied'], table: 'AIR_EVENT_SOUND',
    ability: 'airSupport', modes: ['air_support', 'combined_arms'] },
  { events: ['ui:strikeCall', 'ui:strikeCalled'], heardAs: 'mode:strike_called' },
  { events: ['ui:strikeRefusal'], heardAs: 'ui:strikeDenied' },
  { events: ['ui:aircraftDowned'], heardAs: 'mode:aircraft_down' },
  { events: ['ui:visionChanged'], ids: ['camera_mode_switch'], note: 'the sight, drone or gunship camera changing sensor' },
  { events: ['ui:aerialVision'], heardAs: 'ui:visionChanged' },

  // ---------------------------------------------------------------- modes' objectives
  { events: ['mode:zone_captured', 'mode:zone_contested', 'mode:flag_taken', 'mode:flag_captured', 'mode:flag_returned', 'mode:flag_dropped',
    'mode:destruction_scored', 'mode:pickup_collected', 'mode:pickup_spawned', 'mode:completed'], table: 'MODE_EVENT_SOUND' },
  { events: ['mode:wave_started'], table: 'MODE_EVENT_SOUND', ability: ['horde', 'assault'], modes: ['endless_horde', 'frontline_assault'] },
  { events: ['mode:wave_cleared', 'mode:horde_retired', 'mode:horde_recycled'], table: 'MODE_EVENT_SOUND', ability: 'horde', modes: ['endless_horde'] },
  { events: ['mode:counter_attack', 'mode:line_advanced', 'mode:line_reinforced'], table: 'MODE_EVENT_SOUND', ability: 'assault', modes: ['frontline_assault'] },
  { events: ['mode:goal_scored', 'mode:ball_hit', 'mode:ball_reset'], table: 'MODE_EVENT_SOUND', ability: 'ball', modes: ['turbo_ball'] },
  { events: ['mode:respawn'], table: 'MODE_EVENT_SOUND', ability: 'respawn', modes: RESPAWN_MODES,
    note: 'a life after death; a kick-off\'s reset on the foghorn; a range or tutorial reset on the range\'s own' },
  { events: ['mode:infected'], table: 'MODE_EVENT_SOUND', ability: 'infection', modes: ['infected'] },
  { events: ['mode:weapon_advanced'], table: 'MODE_EVENT_SOUND', ability: 'gunGame', modes: ['gun_game'] },
  { events: ['pickup:ammo', 'pickup:heal'], heardAs: 'mode:pickup_collected' },
  { events: ['ui:supplyAmmo', 'ui:supplyHeal'], heardAs: 'mode:pickup_spawned',
    note: 'a supply call answered by its drop; a call refused while the drop recharges is not known to this seat (owed)' },
  { events: ['ui:rangeReset'], heardAs: 'mode:respawn' },
  { events: ['ui:rangeMoving', 'ui:rangeExit'], why: 'the range\'s own menu commands: the button\'s press is ui:click' },

  // ---------------------------------------------------------------- the battle's frame: every mode
  { events: ['battle:rollout'], ids: ['sting_battle', 'hatch', 'ui_countdown_go'], voice: ['battle_start'], note: 'each mode\'s opener (modeSounds.ts MODE_OPENER)' },
  { events: ['battle:countdown'], ids: ['ui_countdown_tick'] },
  { events: ['battle:presented'], ids: ['sting_victory', 'sting_defeat', 'sting_draw'] },
  { events: ['killcam:begin', 'killcam:done'], ids: ['killcam_in', 'killcam_out'] },
  { events: ['killcam:skip'], heardAs: 'killcam:done' },
  { events: ['battle:ended', 'phase:change', 'ui:pause', 'ending:begin', 'ending:done', 'battle:restarted'],
    why: 'battle state: the result is heard at battle:presented; a pause silences the radio; a phase edge changes the scene' },
  { events: ['spectate:cycle'], ids: ['spectate_switch'] },
  { events: ['spectate:select'], heardAs: 'spectate:cycle' },
  { events: ['spectate:end'], why: 'the spectator view closing as the battle ends: battle:presented is heard' },
  { events: ['player:spotted'], ids: ['ui_alert'], voice: ['sixth_sense'] },
  { events: ['tank:spotted'], why: 'the commander\'s spot call is its sound', voice: ['enemy_spotted', 'spotted_front', 'spotted_multiple'] },
  { events: ['service:medal'], why: 'a medal is the crew\'s remark, now and then (requestThink)' },
  { events: ['atmosphere:artillery', 'atmosphere:flak', 'atmosphere:aa', 'atmosphere:flyover'],
    ids: ['distant_artillery', 'distant_flak', 'distant_mg', 'flyover_piston', 'flyover_bomber', 'jet_flyover'], note: 'the far battle around the map' },

  // ---------------------------------------------------------------- the interface
  { events: ['ui:click'], ids: ['ui_click'] },
  { events: ['ui:armorOverlayState'], ids: ['ui_toggle'] },
  { events: ['ui:lightsToggle'], ids: ['lights_on', 'switch_toggle'],
    note: 'the lights key or the phone\'s lights button: heard as the hull\'s lights settle on (lights_on) or off (switch_toggle), from the auxiliary state (toggleSettle)' },
  { events: ['ui:minimapZoom'], ids: ['ui_tab'] },
  { events: ['ui:autoAimState'], ids: ['lock_on', 'lock_off'], voice: ['target_locked', 'target_lost'] },
  { events: ['ui:autoAimToggle'], heardAs: 'ui:autoAimState' },
  { events: ['ui:atgmToggle', 'ui:shellSelect'], heardAs: 'ui:shellSelected' },
  { events: ['ui:selfRight'], heardAs: 'tank:selfRight' },
  { events: ['ui:consumable'], heardAs: 'ui:consumableUsed' },
  { events: ['ui:magazineReload'], heardAs: 'ui:magazineReloadStarted' },
  { events: ['ui:specialAction'], heardAs: 'ui:specialActionResult' },
  { events: ['ui:scuttleEnd'], heardAs: 'tank:destroyed', note: 'the scuttle goes off as the hull\'s death; a key let go early only takes the notice down' },
  { events: ['ui:strikePick', 'ui:strikeView', 'ui:strikeViewClose', 'ui:strikeViewToggle'], why: 'the strike map opening and its tile picked: the tile\'s press is ui:click' },
  { events: ['ui:volumes', 'ui:difficulty', 'ui:debugHud', 'ui:perfMeter', 'ui:directionalHitValues', 'ui:reloadIndicators', 'ui:shotLog',
    'ui:jumpAvailable', 'ui:playerEngaged', 'ui:consumableReset', 'auxiliary:defaultLights', 'hud:lights'],
  why: 'a setting or a HUD state: a panel\'s control is heard as ui:click where one is pressed' },
  { events: ['ui:openSettings', 'ui:battleAgain', 'ui:battleStart', 'ui:campaignNext', 'ui:replayDownload', 'ui:replayImport', 'ui:replayTutorial',
    'ui:replayWatch', 'ui:roomOpen', 'ui:roomReady', 'ui:roomStart', 'network:roomState', 'watch:change', 'service:battleAwards'],
  why: 'a menu, lobby or replay command: its button\'s press is ui:click' },
  { events: ['shell:unseen'], why: 'a network round leaving this seat\'s view: its flight was heard, and nothing it does unseen is' },
] satisfies readonly CensusRow[]).map((row) => Object.freeze(row));

/** Rows another lane wires (counted as silent once both lanes have merged: soundCensus.selftest.mjs --strict). */
export function pendingRows(rows: readonly CensusRow[] = SOUND_CENSUS): readonly CensusRow[] {
  return rows.filter((row) => row.pending);
}
