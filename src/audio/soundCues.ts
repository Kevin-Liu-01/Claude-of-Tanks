/**
 * Playback policy for every shipped sound-effect asset: which bus it mixes
 * on, how it attenuates and darkens with distance, its HDR loudness, voice
 * priority, instance cap, re-trigger cooldown and pitch variation.
 *
 * Defaults come from the asset's group (the directory the build writes it
 * to); a short override table tunes the assets that differ. Pure data.
 */

import { WEAPON_ROWS } from './weaponAudio.ts';

export type BusId =
  | 'weapons' | 'impacts' | 'vehicles' | 'own' | 'ownCombat' | 'interior' | 'environment'
  | 'ambience' | 'ui' | 'music' | 'voice' | 'alarm' | 'cinematic';

/** How a cue is placed: world-positioned, attached to the occupied hull, or flat. */
export type CueSpace = 'world' | 'hull' | 'flat';

export interface CueProfile {
  readonly bus: BusId;
  readonly space: CueSpace;
  /** 0..100; higher survives voice stealing. */
  readonly priority: number;
  readonly maxInstances: number;
  readonly cooldownS: number;
  readonly refM: number;
  readonly rolloff: number;
  readonly maxM: number;
  /** Air-absorption sensitivity (1 = nominal). */
  readonly absorb: number;
  /** Base reverb send 0..1 (grows with distance). */
  readonly send: number;
  /** HDR logical loudness at 1 m (dB). */
  readonly loudDb: number;
  readonly gainDb: number;
  readonly pitch: readonly [number, number];
}

type ProfileSeed = Omit<CueProfile, 'pitch'> & { pitch?: readonly [number, number] };

const seed = (value: ProfileSeed): CueProfile => Object.freeze({ pitch: [0.97, 1.03] as const, ...value });

export const GROUP_PROFILES: Readonly<Record<string, CueProfile>> = Object.freeze({
  // Gunfire, impacts and destruction use a compressed distance law (a game mix,
  // not inverse-square): a battle stays audible across the map instead of
  // sinking under the idling engine at a hundred metres.
  weapons: seed({ bus: 'weapons', space: 'world', priority: 85, maxInstances: 10, cooldownS: 0, refM: 35, rolloff: 0.55, maxM: 1800, absorb: 0.9, send: 0.1, loudDb: 145, gainDb: 0, pitch: [0.96, 1.04] }),
  mechanism: seed({ bus: 'interior', space: 'hull', priority: 70, maxInstances: 4, cooldownS: 0.05, refM: 1, rolloff: 0, maxM: 1e9, absorb: 0, send: 0.04, loudDb: 105, gainDb: -3 }),
  flyby: seed({ bus: 'impacts', space: 'world', priority: 80, maxInstances: 4, cooldownS: 0.08, refM: 6, rolloff: 1.1, maxM: 120, absorb: 1, send: 0.1, loudDb: 128, gainDb: -1 }),
  impacts: seed({ bus: 'impacts', space: 'world', priority: 78, maxInstances: 12, cooldownS: 0, refM: 15, rolloff: 0.75, maxM: 1400, absorb: 1, send: 0.2, loudDb: 138, gainDb: 0 }),
  destruction: seed({ bus: 'impacts', space: 'world', priority: 88, maxInstances: 6, cooldownS: 0, refM: 30, rolloff: 0.6, maxM: 2500, absorb: 0.7, send: 0.26, loudDb: 152, gainDb: 0, pitch: [0.95, 1.04] }),
  // Buildings breaking and coming down (2026-10-13): big events that carry across the map (a collapse is heard as far
  // as a gun), though under the guns' weight; the distant recordings take over past a few hundred metres.
  buildings: seed({ bus: 'impacts', space: 'world', priority: 80, maxInstances: 8, cooldownS: 0.04, refM: 24, rolloff: 0.66, maxM: 1600, absorb: 0.8, send: 0.26, loudDb: 146, gainDb: 0, pitch: [0.95, 1.04] }),
  // Small clutter stays local: a battle of fourteen tanks is otherwise a wall of foley.
  props: seed({ bus: 'environment', space: 'world', priority: 55, maxInstances: 6, cooldownS: 0.05, refM: 10, rolloff: 1.05, maxM: 260, absorb: 1, send: 0.2, loudDb: 128, gainDb: -2 }),
  collisions: seed({ bus: 'impacts', space: 'world', priority: 70, maxInstances: 4, cooldownS: 0.12, refM: 9, rolloff: 1.05, maxM: 320, absorb: 1, send: 0.16, loudDb: 132, gainDb: -1 }),
  vehicle: seed({ bus: 'vehicles', space: 'world', priority: 40, maxInstances: 6, cooldownS: 0.08, refM: 8, rolloff: 1.1, maxM: 140, absorb: 1, send: 0.12, loudDb: 118, gainDb: -3 }),
  engines: seed({ bus: 'vehicles', space: 'world', priority: 45, maxInstances: 4, cooldownS: 0.5, refM: 10, rolloff: 1, maxM: 900, absorb: 0.8, send: 0.1, loudDb: 120, gainDb: -2 }),
  tracks: seed({ bus: 'vehicles', space: 'world', priority: 40, maxInstances: 4, cooldownS: 0.5, refM: 8, rolloff: 1.1, maxM: 600, absorb: 1, send: 0.08, loudDb: 115, gainDb: -3 }),
  equipment: seed({ bus: 'interior', space: 'hull', priority: 60, maxInstances: 2, cooldownS: 0.3, refM: 1, rolloff: 0, maxM: 1e9, absorb: 0, send: 0.04, loudDb: 104, gainDb: -5 }),
  ambience: seed({ bus: 'ambience', space: 'flat', priority: 20, maxInstances: 3, cooldownS: 0, refM: 1, rolloff: 0, maxM: 1e9, absorb: 0, send: 0, loudDb: 80, gainDb: 0 }),
  spots: seed({ bus: 'ambience', space: 'world', priority: 10, maxInstances: 3, cooldownS: 1.5, refM: 25, rolloff: 1, maxM: 700, absorb: 1, send: 0.3, loudDb: 96, gainDb: -2, pitch: [0.95, 1.05] }),
  edge: seed({ bus: 'interior', space: 'hull', priority: 62, maxInstances: 2, cooldownS: 0.2, refM: 1, rolloff: 0, maxM: 1e9, absorb: 0, send: 0.04, loudDb: 104, gainDb: -6 }),
  radio: seed({ bus: 'voice', space: 'flat', priority: 95, maxInstances: 2, cooldownS: 0, refM: 1, rolloff: 0, maxM: 1e9, absorb: 0, send: 0, loudDb: 100, gainDb: -12, pitch: [0.98, 1.02] }),
  ui: seed({ bus: 'ui', space: 'flat', priority: 90, maxInstances: 3, cooldownS: 0.03, refM: 1, rolloff: 0, maxM: 1e9, absorb: 0, send: 0, loudDb: 100, gainDb: -6, pitch: [0.99, 1.01] }),
  stingers: seed({ bus: 'music', space: 'flat', priority: 92, maxInstances: 1, cooldownS: 0.5, refM: 1, rolloff: 0, maxM: 1e9, absorb: 0, send: 0, loudDb: 100, gainDb: -5, pitch: [1, 1] }),
  // Drone and AC-130 aircraft: their engine loops run in aerialRig; these place the one-shots.
  aerial: seed({ bus: 'vehicles', space: 'world', priority: 65, maxInstances: 3, cooldownS: 0.3, refM: 6, rolloff: 1, maxM: 500, absorb: 1, send: 0.12, loudDb: 118, gainDb: -3 }),
  // Sword Tanks' blades (sfx-coverage-283): a swing is heard across a duel, a strike or a clang of steel a little further,
  // far less than a gun; a fast exchange of cuts never fills the voice budget.
  melee: seed({ bus: 'impacts', space: 'world', priority: 76, maxInstances: 6, cooldownS: 0.04, refM: 12, rolloff: 0.9, maxM: 450, absorb: 1, send: 0.14, loudDb: 128, gainDb: -2, pitch: [0.96, 1.04] }),
});

const o = (value: Partial<ProfileSeed>): Partial<CueProfile> => Object.freeze(value);

/**
 * The policies a family shares (impact-materials-269): a strike on a new surface keeps the policy of the one it
 * replaced, so the moment changes its sound, not its level, reach or weight in the HDR window. A member left out falls
 * to its group's default: a bullet into sand then carried like a shell's strike, 10 dB hot, uncapped, and loud enough
 * in the HDR window to duck the battle. impactMaterials.selftest.mjs holds every strike the resolver names to its role.
 */
const BULLET_ON_ARMOUR = o({ maxInstances: 4, refM: 4, maxM: 180, loudDb: 112, cooldownS: 0.05, gainDb: -3 });
const BULLET_IN_DIRT = o({ maxInstances: 4, refM: 4, maxM: 120, loudDb: 106, cooldownS: 0.05, priority: 30, gainDb: -3 });
const BULLET_ON_MASONRY = o({ maxInstances: 4, refM: 4, maxM: 140, loudDb: 108, cooldownS: 0.05, priority: 30, gainDb: -3 });
const DEBRIS_RAIN = o({ priority: 40, maxM: 250, loudDb: 112, gainDb: -5 });
const HULL_PATTER = o({ bus: 'ownCombat', gainDb: -4 });
const SPALL = o({ bus: 'ownCombat', space: 'hull', priority: 92, loudDb: 140 });

/** Assets that differ from their group default. */
const CUE_OVERRIDES: Readonly<Record<string, Partial<CueProfile>>> = Object.freeze({
  // The punch under a close report keeps the report's own distance law, and the air takes the slam's top first.
  blast_punch_light: o({ priority: 84, maxInstances: 16, refM: 15, rolloff: 0.69, maxM: 700, absorb: 1.1, loudDb: 124, pitch: [0.97, 1.03] }),
  blast_punch_medium: o({ priority: 85, maxInstances: 12, absorb: 1.1, pitch: [0.97, 1.03] }),
  blast_punch_heavy: o({ priority: 86, maxInstances: 10, maxM: 2400, absorb: 1.1, pitch: [0.98, 1.02] }),
  // A6 (2026-10-13): the 125 mm crack carries a little further (refM 35 → 56: +2.2 dB at 150 m, the same inside 56 m,
  // faded out by 400 m by the class's close fade), with its distant thunder joining earlier (weaponAudio gun_125).
  gun_125_close: o({ refM: 56 }),
  // A heavy rocket's distant launch (every gun's distant bank is placed by its row: WEAPON_BANK_CUES; sfx-coverage-283: one
  // rocket's launch in place of the whole salvo's, which had played once per rocket).
  rocket_launch_far: o({ refM: 100, rolloff: 0.62, maxM: 3000, absorb: 0.4, send: 0.3, loudDb: 146 }),
  mg_rifle_close: o({ maxInstances: 8, refM: 14, rolloff: 0.7, maxM: 500, loudDb: 120, gainDb: -2, pitch: [0.95, 1.05] }),
  mg_heavy_close: o({ maxInstances: 8, refM: 16, rolloff: 0.68, maxM: 700, loudDb: 126, gainDb: -1, pitch: [0.95, 1.05] }),
  tail_open: o({ refM: 60, rolloff: 0.7, maxM: 2500, absorb: 0.4, send: 0.1, gainDb: -4 }),
  tail_forest: o({ refM: 60, rolloff: 0.7, maxM: 2500, absorb: 0.45, send: 0.1, gainDb: -4 }),
  tail_urban: o({ refM: 60, rolloff: 0.7, maxM: 2500, absorb: 0.4, send: 0.1, gainDb: -3 }),
  tail_mountain: o({ refM: 70, rolloff: 0.65, maxM: 3000, absorb: 0.35, send: 0.1, gainDb: -3 }),
  missile_flight_loop: o({ priority: 70, maxM: 900, loudDb: 128 }),
  // a heavy rocket's motor in flight (sfx-coverage-283), rougher and louder than a missile's
  rocket_flight_loop: o({ priority: 70, maxM: 1200, loudDb: 134 }),
  rocket_launch: o({ loudDb: 148, maxM: 3000 }),
  // The rocket-boost modes' motors (sfx-coverage-283): a hull's boost is heard across the arena like a gun's report, a
  // thruster burn nearer, a cold-gas puff only close by.
  rocket_jump: o({ bus: 'weapons', priority: 74, maxInstances: 6, cooldownS: 0.05, refM: 18, rolloff: 0.8, maxM: 900, loudDb: 132, gainDb: -2 }),
  rocket_turbo: o({ bus: 'weapons', priority: 74, maxInstances: 6, cooldownS: 0.05, refM: 18, rolloff: 0.8, maxM: 900, loudDb: 134, gainDb: -2 }),
  thruster_burn: o({ bus: 'weapons', priority: 66, maxInstances: 8, cooldownS: 0.03, refM: 12, rolloff: 0.9, maxM: 500, loudDb: 124, gainDb: -4 }),
  thruster_puff: o({ priority: 50, maxInstances: 8, cooldownS: 0.03, refM: 6, maxM: 160, loudDb: 112, gainDb: -6 }),
  smoke_launcher: o({ priority: 60, refM: 8, maxM: 400, loudDb: 120, gainDb: -2 }),
  smoke_burst: o({ priority: 40, refM: 8, maxM: 300, loudDb: 112, gainDb: -4 }),
  // Interior and hull-attached impacts: the receiving end of a hit.
  pen_interior: SPALL,
  spall_driver: SPALL, spall_engine: SPALL,
  nonpen_interior: o({ bus: 'ownCombat', space: 'hull', priority: 90, loudDb: 134 }),
  bullet_armor: BULLET_ON_ARMOUR,
  bullet_rubber: BULLET_ON_ARMOUR, bullet_stowage: BULLET_ON_ARMOUR,
  bullet_dirt: BULLET_IN_DIRT,
  bullet_sand: BULLET_IN_DIRT, bullet_snow: BULLET_IN_DIRT, bullet_mud: BULLET_IN_DIRT,
  bullet_water: o({ maxInstances: 3, refM: 4, maxM: 120, loudDb: 104, priority: 28 }),
  // a bullet's strike on a wall, a steel body or timber: as local as one in the dirt (2026-10-13)
  bullet_masonry: BULLET_ON_MASONRY,
  bullet_paved: BULLET_ON_MASONRY,
  bullet_metal: o({ maxInstances: 4, refM: 4, maxM: 150, loudDb: 110, cooldownS: 0.05, priority: 32, gainDb: -3 }),
  bullet_wood: o({ maxInstances: 4, refM: 4, maxM: 120, loudDb: 106, cooldownS: 0.05, priority: 30, gainDb: -3 }),
  ricochet_light: o({ refM: 6, maxM: 220, loudDb: 116, gainDb: -3 }),
  // Distant armour hits carry their distance in the recording: the close banks' slope,
  // shifted by their quieter master so the range crossfade stays level, with less air loss.
  impact_far_pen: o({ refM: 35, maxM: 2600, absorb: 0.5, send: 0.3, loudDb: 132 }),
  impact_far_nonpen: o({ refM: 35, maxM: 2400, absorb: 0.5, send: 0.3, loudDb: 130 }),
  impact_far_ricochet: o({ refM: 35, maxM: 2400, absorb: 0.5, send: 0.3, loudDb: 130 }),
  expl_he_small: o({ loudDb: 136 }),
  // round 1 (2026-10-13): the distant recordings carry their distance (a quieter master, little air loss); a round
  // through a wall is an impact, not a collapse; the glass and the heavy pieces stay nearer
  collapse_far: o({ priority: 70, refM: 120, rolloff: 0.8, maxM: 3500, absorb: 0.4, send: 0.3, loudDb: 150 }),
  wall_break_far: o({ priority: 60, refM: 60, rolloff: 0.75, maxM: 2600, absorb: 0.45, send: 0.3, loudDb: 140 }),
  impact_far_building: o({ refM: 35, maxM: 2400, absorb: 0.5, send: 0.3, loudDb: 130 }),
  impact_far_ground: o({ priority: 50, refM: 35, maxM: 2200, absorb: 0.5, send: 0.3, loudDb: 126 }),
  shell_hit_masonry: o({ priority: 76, refM: 15, rolloff: 0.75, maxM: 1200, loudDb: 136 }),
  shell_hit_adobe: o({ priority: 76, refM: 15, rolloff: 0.75, maxM: 1200, loudDb: 134 }),
  blast_masonry: o({ priority: 77, refM: 20, rolloff: 0.7, maxM: 1600, loudDb: 142 }),
  glass_cascade: o({ priority: 50, refM: 12, rolloff: 0.95, maxM: 500, loudDb: 128, gainDb: -2 }),
  rubble_chunk_land: o({ priority: 45, refM: 12, rolloff: 0.95, maxM: 500, loudDb: 126, gainDb: -2 }),
  ammo_explode_far: o({ refM: 140, rolloff: 0.8, maxM: 4000, absorb: 0.35, send: 0.3, loudDb: 154 }),
  launch_far: o({ refM: 50, rolloff: 0.68, maxM: 1800, absorb: 0.55, send: 0.26, loudDb: 130 }),
  hull_land: o({ priority: 72, maxInstances: 4, cooldownS: 0.15, refM: 10, maxM: 450, loudDb: 132 }),
  hit_metal: o({ priority: 70, refM: 9, maxM: 400, loudDb: 132 }),
  // the big breakables carry further than clutter: a mining truck or an aircraft going is heard across a few hundred metres
  machine_wreck: o({ priority: 66, refM: 16, rolloff: 0.85, maxM: 700, loudDb: 136 }),
  aircraft_crush: o({ priority: 62, refM: 14, rolloff: 0.9, maxM: 600, loudDb: 132 }),
  truck_crush: o({ priority: 60, refM: 12, rolloff: 0.95, maxM: 450, loudDb: 130 }),
  stone_fall: o({ priority: 58, refM: 12, rolloff: 0.95, maxM: 450, loudDb: 130 }),
  expl_he_medium: o({ refM: 22, rolloff: 0.68, maxM: 2200, absorb: 0.75, send: 0.24, loudDb: 148 }),
  expl_he_large: o({ refM: 28, rolloff: 0.62, maxM: 3000, absorb: 0.6, send: 0.28, loudDb: 154 }),
  expl_far: o({ refM: 120, rolloff: 0.8, maxM: 3500, absorb: 0.4, send: 0.3, loudDb: 150 }),
  // The ground shock under a blast: the low end barely loses to the air, on the compressed law of the synthesized
  // sweep it replaced (level matched to it); the shock of a hit on our own hull is felt inside it.
  blast_sub: o({ priority: 72, maxInstances: 6, refM: 22, rolloff: 0.7, maxM: 1800, absorb: 0.2, send: 0.12, loudDb: 146, gainDb: -8, pitch: [0.96, 1.04] }),
  hull_thud_sub: o({ bus: 'ownCombat', space: 'hull', priority: 91, loudDb: 136 }),
  debris_dirt: DEBRIS_RAIN,
  debris_sand: DEBRIS_RAIN, debris_mud: DEBRIS_RAIN, debris_snow: DEBRIS_RAIN, debris_grit: DEBRIS_RAIN,
  ground_dirt: o({ loudDb: 130 }),
  water_small: o({ priority: 35, maxM: 300, loudDb: 112 }),
  // Fires and cook-off loops ride the vehicle bus.
  cookoff_loop: o({ bus: 'environment', priority: 50, maxM: 900, loudDb: 128 }),
  wreck_fire_loop: o({ bus: 'environment', priority: 35, maxM: 500, loudDb: 116 }),
  fire_small_loop: o({ bus: 'environment', priority: 40, maxM: 400, loudDb: 112 }),
  metal_creak: o({ bus: 'environment', priority: 20, maxM: 160, loudDb: 100, gainDb: -6 }),
  // Own-hull foley that must stay intimate.
  gear_shift: o({ maxM: 120, loudDb: 108, gainDb: -6 }),
  susp_creak: o({ maxM: 100, loudDb: 102, gainDb: -6 }),
  brake_squeal: o({ maxM: 150, loudDb: 120, gainDb: -6 }),
  track_break: o({ priority: 70, maxM: 500, loudDb: 128 }),
  turret_stop: o({ bus: 'own', space: 'hull', gainDb: -8 }),
  hydro_susp: o({ maxM: 150, loudDb: 108 }),
  water_enter: o({ priority: 60, maxM: 500, loudDb: 126 }),
  jump_launch: o({ loudDb: 120 }),
  self_right: o({ loudDb: 124 }),
  // Equipment cues ring through the radio net as well as the hull.
  extinguisher: o({ gainDb: -3 }),
  // Edge-case cues: world-placed ones.
  rollover: o({ bus: 'impacts', space: 'world', priority: 70, refM: 10, rolloff: 1.05, maxM: 500, absorb: 1, send: 0.15, loudDb: 128, gainDb: -1 }),
  hull_debris_patter: HULL_PATTER,
  hull_patter_sand: HULL_PATTER, hull_patter_mud: HULL_PATTER, hull_patter_snow: HULL_PATTER, hull_patter_grit: HULL_PATTER,
  hull_patter_water: HULL_PATTER,
  missile_warning: o({ bus: 'alarm', space: 'flat', priority: 94, gainDb: -8 }),
  lock_on: o({ bus: 'alarm', space: 'flat', gainDb: -10 }),
  lock_off: o({ bus: 'alarm', space: 'flat', gainDb: -12 }),
  killcam_in: o({ bus: 'cinematic', space: 'flat', priority: 80, gainDb: -6 }),
  killcam_out: o({ bus: 'cinematic', space: 'flat', priority: 80, gainDb: -8 }),
  spectate_switch: o({ bus: 'ui', space: 'flat', gainDb: -8 }),
  tinnitus: o({ bus: 'alarm', space: 'flat', priority: 96, gainDb: -14 }),
  // Cabin alarms and the heartbeat sound in the crew's ears, matched in level to the synthesized ones they replaced.
  alarm_fire_loop: o({ bus: 'alarm', space: 'flat', priority: 93, maxInstances: 2, gainDb: -3 }),
  alarm_ammo: o({ bus: 'alarm', space: 'flat', priority: 93, gainDb: -9 }),
  heartbeat_loop: o({ bus: 'alarm', space: 'flat', priority: 90, maxInstances: 2, gainDb: -17 }),
  interior_hum_loop: o({ bus: 'interior', gainDb: -10 }),
  interior_rattle_loop: o({ bus: 'interior', gainDb: -8 }),
  bubbles_loop: o({ bus: 'own', gainDb: -6 }),
  ui_hover: o({ gainDb: -14, cooldownS: 0.07 }),
  loading_bed_loop: o({ maxInstances: 2, gainDb: -13 }),
  ui_slider: o({ gainDb: -12, cooldownS: 0.04 }),
  ui_ball_hit: o({ bus: 'impacts', space: 'world', refM: 10, rolloff: 1, maxM: 600, absorb: 1, send: 0.2, loudDb: 128, gainDb: -2 }),
  // Distant war beyond the map edge carries much further than combat.
  distant_artillery: o({ bus: 'environment', space: 'world', priority: 15, refM: 300, rolloff: 0.6, maxM: 6000, absorb: 0.25, send: 0.35, loudDb: 158, gainDb: -6 }),
  distant_flak: o({ bus: 'environment', space: 'world', priority: 12, refM: 200, rolloff: 0.6, maxM: 5000, absorb: 0.3, send: 0.3, loudDb: 150, gainDb: -8 }),
  distant_mg: o({ bus: 'environment', space: 'world', priority: 10, refM: 150, rolloff: 0.6, maxM: 4000, absorb: 0.35, send: 0.3, loudDb: 140, gainDb: -8 }),
  jet_flyover: o({ bus: 'environment', space: 'world', priority: 30, refM: 200, rolloff: 0.7, maxM: 6000, absorb: 0.3, send: 0.2, loudDb: 160, gainDb: -6 }),
  // The Second World War fronts' aircraft (2026-10-06): piston engines carry a little less far than a jet's roar.
  flyover_piston: o({ bus: 'environment', space: 'world', priority: 30, refM: 180, rolloff: 0.7, maxM: 5000, absorb: 0.3, send: 0.2, loudDb: 154, gainDb: -6 }),
  flyover_bomber: o({ bus: 'environment', space: 'world', priority: 30, refM: 200, rolloff: 0.7, maxM: 5500, absorb: 0.3, send: 0.2, loudDb: 156, gainDb: -6 }),
  // A landmark's bell (2026-10-06): heard across the map, as bells are, but on the ambience bus under everything else.
  // The director tolls it only in a quiet stretch and schedules a toll's strokes together (a cooldown, checked when a
  // stroke is scheduled, would swallow the second and third); each stroke's hum may overlap the next.
  bell_toll: o({ bus: 'ambience', space: 'world', priority: 12, maxInstances: 3, cooldownS: 0, refM: 90, rolloff: 0.85, maxM: 2200, absorb: 0.6, send: 0.35, loudDb: 112, gainDb: -7, pitch: [0.99, 1.01] }),
  bell_orthodox: o({ bus: 'ambience', space: 'world', priority: 12, maxInstances: 2, cooldownS: 0, refM: 90, rolloff: 0.85, maxM: 2200, absorb: 0.6, send: 0.35, loudDb: 112, gainDb: -7, pitch: [0.99, 1.01] }),
  // A loose drum knocked about clangs once per shove, not on every contact of a hull pushing it along.
  can_knock: o({ maxInstances: 3, cooldownS: 0.3, maxM: 200 }),
  // The red fuel drum's blast carries like a small shell's.
  fuel_drum_blast: o({ loudDb: 136 }),
  heli_loop: o({ bus: 'environment', space: 'world', priority: 25, refM: 120, rolloff: 0.7, maxM: 5000, absorb: 0.35, send: 0.2, loudDb: 150, gainDb: -6 }),
  // Workshop sounds inside the hangar: placed a few metres away (indoor scene).
  garage_clank: o({ bus: 'ambience', space: 'world', refM: 6, rolloff: 0.9, maxM: 80, absorb: 0.3, send: 0.45, loudDb: 100, gainDb: -2 }),
  // world-sfx-269 (2026-11-03): the hydraulic drive's stop sits where the electric's does; an automatic's shift under the
  // manual box's clunk; water under any hull heard across a river; crashes by material on the steel strike's law; a
  // light vehicle's end under a tank's; an intercept like a small shell; a drone breaking up short-ranged; the
  // counter-attack's flare carrying across the field; the Turbo Ball buoy across its pitch.
  turret_stop_hydraulic: o({ bus: 'own', space: 'hull', gainDb: -8 }),
  gear_shift_auto: o({ maxM: 120, loudDb: 106, gainDb: -6 }),
  water_splash_in: o({ priority: 58, maxM: 400, loudDb: 124 }),
  water_exit: o({ priority: 40, maxM: 220, loudDb: 112, gainDb: -4 }),
  hit_timber: o({ priority: 70, refM: 9, maxM: 400, loudDb: 130 }),
  hit_earth: o({ priority: 68, refM: 9, maxM: 350, loudDb: 128 }),
  vehicle_explode_light: o({ loudDb: 146 }),
  aps_intercept: o({ priority: 84, refM: 20, rolloff: 0.7, maxM: 1600, loudDb: 140 }),
  drone_shot_down: o({ priority: 60, refM: 8, maxM: 500, loudDb: 120 }),
  mode_counter_attack: o({ bus: 'environment', space: 'world', priority: 70, maxInstances: 2, refM: 60, rolloff: 0.7, maxM: 3000, absorb: 0.5, send: 0.3, loudDb: 132, gainDb: -2 }),
  ball_strike: o({ priority: 72, maxInstances: 3, refM: 15, rolloff: 0.8, maxM: 900, loudDb: 134, gainDb: 0 }),
  // Air Support's call-ins (air-support-270): the targeted crew's alarm is an alarm like the missile warning; the A-10's
  // burst carries for kilometres; a barrage's ten whistles overlap and are heard a few hundred metres round their
  // landings; a 500 lb bomb is the loudest thing on the field; a crashed jet as far as a tank going up
  air_strike_warning: o({ bus: 'alarm', space: 'flat', priority: 94, maxInstances: 1, cooldownS: 0.4, gainDb: -6 }),
  // (276) also the roar of a rotary or floor-rate gun (weaponAudio.ts ROAR): two overlapping grains a gun, a few guns
  air_gau8_close: o({ priority: 88, maxInstances: 6, refM: 150, rolloff: 0.6, maxM: 3000, absorb: 0.6, send: 0.2, loudDb: 152 }),
  air_gau8_far: o({ priority: 80, maxInstances: 6, refM: 400, rolloff: 0.6, maxM: 6000, absorb: 0.3, send: 0.3, loudDb: 150 }),
  air_shell_incoming: o({ priority: 82, maxInstances: 6, cooldownS: 0, refM: 40, rolloff: 0.9, maxM: 700, absorb: 0.8, loudDb: 132 }),
  air_bomb_fall: o({ priority: 84, maxInstances: 2, cooldownS: 0, refM: 60, rolloff: 0.9, maxM: 900, absorb: 0.8, loudDb: 134 }),
  air_bomb_blast: o({ priority: 92, maxInstances: 2, refM: 60, rolloff: 0.6, maxM: 4000, absorb: 0.5, send: 0.32, loudDb: 158 }),
  air_crash: o({ priority: 86, maxInstances: 2, refM: 40, rolloff: 0.65, maxM: 3000, absorb: 0.6, loudDb: 150 }),
});

/**
 * The per-bore report banks (gun-reports-269), placed from their row's loudness (weaponAudio.ts WEAPON_ROWS): the
 * closed turret's report on our own hull, a roof machine gun's own report as local as its close one, and each distant
 * bank carrying across the battlefield as the grouped banks it replaced did (a 120 mm's as gun_far_medium's, a 130 mm's
 * as the grouped heavy bank had). An explicit override above still wins.
 */
const WEAPON_BANK_CUES: Readonly<Record<string, Partial<CueProfile>>> = (() => {
  const out: Record<string, Partial<CueProfile>> = {};
  const unit = (v: number): number => Math.max(0, Math.min(1, v));
  for (const row of Object.values(WEAPON_ROWS)) {
    if (row.interior) out[row.interior] = o({ bus: 'ownCombat', space: 'hull', loudDb: Math.max(112, Math.min(147, row.loudDb - 5)) });
    if (row.family === 'mg' && row.own) {
      out[row.own] = o({ maxInstances: 8, refM: row.boreMm < 9 ? 14 : 16, rolloff: 0.7, maxM: 600, loudDb: row.boreMm < 9 ? 120 : 126, gainDb: -1, pitch: [0.95, 1.05] });
    }
    if (!/^(gun_\w+|ac_\d+|mg_(rifle|heavy))_far$/.test(row.far)) continue;
    if (row.family === 'cannon') {
      const t = unit((row.loudDb - 138) / 14);
      out[row.far] = o({ refM: 78 + 24 * t, rolloff: 0.62, maxM: 2500 + 500 * t, absorb: 0.52 - 0.12 * t, send: 0.3, loudDb: Math.max(135, Math.min(149, row.loudDb - 3)) });
    } else if (row.family === 'autocannon') {
      const t = unit((row.loudDb - 128) / 9);
      out[row.far] = o({ refM: 50 + 10 * t, rolloff: 0.68, maxM: 1600 + 300 * t, absorb: 0.55, send: 0.26, loudDb: row.loudDb - 2 });
    } else {
      const heavy = row.boreMm >= 9;
      out[row.far] = o({ refM: heavy ? 45 : 40, rolloff: 0.72, maxM: heavy ? 1100 : 900, absorb: 0.6, send: 0.24, loudDb: heavy ? 120 : 116, gainDb: -2 });
    }
  }
  return Object.freeze(out);
})();

const profileCache = new Map<string, CueProfile>();

/** Effective playback profile of one asset id within its manifest group. */
export function cueProfile(assetId: string, group: string): CueProfile {
  const key = `${group}:${assetId}`;
  let profile = profileCache.get(key);
  if (!profile) {
    const base = GROUP_PROFILES[group] ?? GROUP_PROFILES.impacts;
    profile = Object.freeze({ ...base, ...(WEAPON_BANK_CUES[assetId] ?? {}), ...(CUE_OVERRIDES[assetId] ?? {}) });
    profileCache.set(key, profile);
  }
  return profile;
}
