/**
 * botSword.ts — how a bot fights in Sword Tanks (sword-tanks-281's drive; sword-combos-283's moves, DESIGN.md Bots): close
 * on the target's flank or stern, lay the blade on it, and press moves the way a player does (SWORD_LIGHT, SWORD_HEAVY
 * through the action bits; the lean through the throttle): an opener inside reach, the stance's combos timed by skill,
 * a guard on an enemy windup aimed at it, and a stand-off to regain stamina under the floor. The stance is picked by
 * target. The turret only aims: a bot no longer whips it (281's swing), the move does the cutting.
 *
 * Stateless: every choice is a function of the two hulls (their blades' move state included, which the migration
 * keyframe copies), the clock and the skill, so a migrated brain fights as the old host's did with nothing more to carry.
 * The skill (0 easy .. 1 hard) sets how far a combo runs, in which window the bot presses, and how often it guards.
 */
import type { Vector3 } from 'three';
import * as detMath from '../sim/detMath.ts';
import { swordTokens, type SwordMoveState } from '../sim/swordMoves.ts';
import type { SwordRules } from '../sim/swordRules.ts';

export const BOT_SWORD = Object.freeze({
  /** Inside this (centre to centre, a target in sight) the sword drive takes the hull from the hunt: a gun's engagement
   *  stands off and fires, which a blade cannot (the probe: engaged bots stood at 100-200 m). */
  engageM: 250,
  /** ... and stands within this of the hull's own height: a target up a cliff or down a gorge is the routed hunt's
   *  (a straight drive at it from Cliffbridge's gorge floor never climbed out: a T-90 below its foes for six minutes). */
  levelM: 6,
  /** The point the drive closes on: this far from the target's centre, on the near side turned toward its stern. */
  flankM: 6.4,
  rearBias: 0.8,
  /** The drive's pace: `paceGain` per metre to the flank point, between the close and the run pace (m/s). */
  closePaceMps: 6,
  runPaceMps: 40,
  paceGain: 0.7,
  /** The stand-off a bot under the regen floor drives to, centre to centre (outside every move's reach). */
  regenStandoffM: 14,
  /** Under this stamina an idle bot opens nothing and stands off to regain it (DESIGN.md: "backs off ... under 25"). */
  regenFloor: 25,
  /** Inside this (centre to centre) the drive closes straight in and holds this gap off the target's hull. */
  closeInM: 18,
  /** Alongside: this gap between the two hulls' flanks, the point this share of the target's half-length toward its
   *  stern; within `alongsideM` of the point the bot lies parallel, otherwise it makes for the point at no less than
   *  `alongsidePaceMps`. */
  sideGapM: 1.2,
  sternBias: 0.3,
  alongsideM: 2.5,
  alongsidePaceMps: 2,
  /** Under this speed a hull's contact is no ram (game/ai.ts holdOffEnemyHulls lets a sword hull creep in). */
  creepMps: 3,
  /** A target's footprint when its dims are not known (an MBT's). */
  defaultLengthM: 7.6,
  defaultWidthM: 3.6,
  /** The gap to the target's hull inside which an opener lands: the blade's guard and length less this margin. */
  reachMarginM: 0.4,
  /** The lay is on the target within this (the turret slews at the mode's rate; a move commits it at a third). */
  laidDeg: 25,
  /** A forward-leaned thrust from this far past reach, driving in. */
  lungeExtraM: 1.5,
  /** Skills: from `chainSkill` a bot chains two presses (in the recovery), from `finishSkill` it plays whole combos,
   *  pressing in the active frames so the chain plays at the cancel point. */
  chainSkill: 0.3,
  finishSkill: 0.7,
  /** A held beat (`~`) is pressed this share of the recovery past the rules' late share (a tick's slack). */
  lateMarginShare: 0.1,
  /** The chance (times the skill) a bot guards an enemy windup laid on it within `guardConeDeg`; zero at easy. */
  guardChance: 0.75,
  guardConeDeg: 30,
  /** ... raised from this long before the enemy's windup ends to this long into its active frames (a guard raised at
   *  the windup's first tick closed before a swipe's blow arrived: the 283 match probe). */
  guardLeadS: 0.08,
  guardLateS: 0.1,
  /** The chance a tick an easy bot opens when it could (1 at full skill): its slower reaction. */
  openChance: 0.08,
  /** Stance by target: a target this much heavier gets the Greatsword, this much faster or this much lighter the Rapier. */
  heavierRatio: 1.2,
  fasterRatio: 1.1,
  lighterRatio: 0.8,
  /** The stroke's height over the target's ground: its hull, under the turret. */
  strikeHeightM: 1.0,
});

export interface SwordBotHull {
  id: string;
  state: {
    pos: Vector3;
    yaw: number;
    turretYaw: number;
    turretYawRate?: number;
    speed: number;
  };
  /** The blade's move state (sim/swordBlades.ts BladeState.moves): the bot reads its own and its target's. */
  blade?: { moves: SwordMoveState } | null;
  spec?: { weightTons?: number; topSpeedKmh?: number; dims?: { hullLengthM?: number; widthM?: number } };
  combat?: { modules?: Partial<Record<'trackL' | 'trackR', { state?: string } | undefined>> | null };
}

function wrapPi(a: number): number {
  a %= Math.PI * 2;
  if (a > Math.PI) a -= Math.PI * 2;
  else if (a < -Math.PI) a += Math.PI * 2;
  return a;
}

/** The gap from the bot's centre to the target's hull (its footprint, an oriented box from its dims; a default MBT's
 *  without them): what the blade must span. A stern is in reach from about 10 m centre to centre, a flank from 7. */
export function hullGap(bot: SwordBotHull, target: SwordBotHull): number {
  const t = target.state, dims = target.spec?.dims;
  const hl = (dims?.hullLengthM ?? BOT_SWORD.defaultLengthM) / 2, hw = (dims?.widthM ?? BOT_SWORD.defaultWidthM) / 2;
  const dx = bot.state.pos.x - t.pos.x, dz = bot.state.pos.z - t.pos.z;
  const c = detMath.cos(t.yaw), sn = detMath.sin(t.yaw);
  // into the target's frame: forward +Z along its yaw, side +X
  const along = dx * sn + dz * c, side = dx * c - dz * sn;
  const ex = Math.max(0, Math.abs(side) - hw), ez = Math.max(0, Math.abs(along) - hl);
  return detMath.hypot(ex, ez);
}

/** The drive (throttle and steer; positive steer turns the hull's yaw up): far off, onto the target's flank point turned
 *  toward its stern (281's run-in); inside `closeInM`, alongside it, flank to flank, inside the blade's reach (two hulls
 *  each chasing the other's flank point circled at 10-13 m, out of reach: the 283 match probe).
 *  `standoffM` (default the flank point's) holds the hull further out, the regen stand-off. */
export function swordDrive(bot: SwordBotHull, target: SwordBotHull, out: { throttle: number; steer: number; brake: boolean },
  standoffM: number = BOT_SWORD.flankM): void {
  const s = bot.state, t = target.state;
  let vx = s.pos.x - t.pos.x, vz = s.pos.z - t.pos.z;
  const away = detMath.hypot(vx, vz) || 1;
  if (standoffM <= BOT_SWORD.flankM && away <= BOT_SWORD.closeInM) {
    // alongside: a point off the target's near flank, toward its stern, the two hulls' half-widths and `sideGapM` apart
    // (a blade reaches about 1.4 m past its own bow but 3.4 m past its flank; and a pair each making for the other's
    // flank meets, where a pair each chasing the other's stern circles)
    const c = detMath.cos(t.yaw), sn = detMath.sin(t.yaw);
    const sideOf = vx * c - vz * sn >= 0 ? 1 : -1;
    const tdims = target.spec?.dims, odims = bot.spec?.dims;
    const off = (tdims?.widthM ?? BOT_SWORD.defaultWidthM) / 2 + (odims?.widthM ?? BOT_SWORD.defaultWidthM) / 2 + BOT_SWORD.sideGapM;
    const back = -BOT_SWORD.sternBias * (tdims?.hullLengthM ?? BOT_SWORD.defaultLengthM) / 2;
    const px = t.pos.x + sideOf * off * c + back * sn, pz = t.pos.z - sideOf * off * sn + back * c;
    const dx = px - s.pos.x, dz = pz - s.pos.z, dist = detMath.hypot(dx, dz);
    if (dist > BOT_SWORD.alongsideM) {
      const error = wrapPi(detMath.atan2(dx, dz) - s.yaw);
      out.steer = Math.max(-1, Math.min(1, error * 2.5));
      const pace = Math.max(BOT_SWORD.alongsidePaceMps, Math.min(BOT_SWORD.closePaceMps, dist * BOT_SWORD.paceGain))
        * (Math.abs(error) > 1.2 ? 0.6 : 1);
      out.throttle = Math.abs(error) > 2.2 ? 0 : s.speed < pace ? 1 : 0;
      out.brake = s.speed > pace + 2;
    } else {
      // there: lie parallel and keep station (the target's pace, closing on the point along its line)
      out.steer = Math.max(-1, Math.min(1, wrapPi(t.yaw - s.yaw) * 2.5));
      const ahead = dx * sn + dz * c;
      const pace = Math.max(0, t.speed + ahead * BOT_SWORD.paceGain);
      out.throttle = s.speed < pace ? 1 : 0;
      out.brake = s.speed > pace + 1.5;
    }
    return;
  }
  vx /= away; vz /= away;
  // the near side turned toward the stern (the stern's factor is the dearest: sim/swordBlades.ts zones)
  const bx = vx - BOT_SWORD.rearBias * detMath.sin(t.yaw), bz = vz - BOT_SWORD.rearBias * detMath.cos(t.yaw);
  const blen = detMath.hypot(bx, bz) || 1;
  const px = t.pos.x + standoffM * bx / blen, pz = t.pos.z + standoffM * bz / blen;
  const dx = px - s.pos.x, dz = pz - s.pos.z, dist = detMath.hypot(dx, dz);
  const error = wrapPi(detMath.atan2(dx, dz) - s.yaw);
  out.steer = Math.max(-1, Math.min(1, error * 2.5));
  // run in, then slow to a pace the hull can turn at (a joust at 20 m/s passes in half a second and swings wide); turned
  // away, a pivot until it faces the point (sword-combos-283: at 0.6 of the run pace a pair parted by a pass held 17 m/s
  // at full lock, arced 140 m apart and met again only to pass, 80 s on the pinned sweep's start 0 seed 2; at the close
  // pace the pair circled 30 m apart, each a quarter turn off the other's stern)
  const pace = Math.abs(error) > 1.2 ? BOT_SWORD.alongsidePaceMps
    : Math.max(BOT_SWORD.closePaceMps, Math.min(BOT_SWORD.runPaceMps, dist * BOT_SWORD.paceGain));
  out.throttle = s.speed > pace + 2 ? 0 : 1;
  out.brake = s.speed > pace + 5;
}

/** The blade laid on the target, at hull height under its turret: the turret only aims (sword-combos-283), a move swings. */
export function swordAim(target: SwordBotHull, out: Vector3, targetGroundY: number): void {
  out.set(target.state.pos.x, targetGroundY + BOT_SWORD.strikeHeightM, target.state.pos.z);
}

/** The stance a bot fights a target in (0 Sabre, 1 Rapier, 2 Greatsword; DESIGN.md Bots): the Greatsword on a target
 *  that cannot drive away (a broken track) or that outweighs it, the Rapier on a faster or lighter one, else the Sabre.
 *  A function of the two hulls only, so it changes when a track breaks or mends, not tick to tick. */
export function swordStance(bot: SwordBotHull, target: SwordBotHull): number {
  const modules = target.combat?.modules;
  if (modules?.trackL?.state === 'red' || modules?.trackR?.state === 'red') return 2;
  const own = bot.spec, them = target.spec;
  const ownT = own?.weightTons ?? 0, themT = them?.weightTons ?? 0;
  const ownV = own?.topSpeedKmh ?? 0, themV = them?.topSpeedKmh ?? 0;
  if (ownT > 0 && themT >= ownT * BOT_SWORD.heavierRatio) return 2;
  if ((ownV > 0 && themV >= ownV * BOT_SWORD.fasterRatio) || (ownT > 0 && themT > 0 && themT <= ownT * BOT_SWORD.lighterRatio)) return 1;
  return 0;
}

/** The combos a bot plays in each stance, a key of the stance's table (sim/swordRules.ts SwordStance: tokens
 *  `[lean][~]button`): the plain chains and the branches (owner 2026-12-08: "a larger variety of moves"), a side cut,
 *  a held beat, a forward press mid-chain. */
export const BOT_SWORD_COMBOS: readonly (readonly string[])[] = Object.freeze([
  Object.freeze(['LLL', 'LLH', 'LH', 'H', 'LL', 'L~LH', 'LfL', 'LL~H', 'lLH', 'rLH']),
  Object.freeze(['LLLL', 'LLH', 'LH', 'H', 'LL', 'L~LL', 'LfL', 'LL~L', 'lLL', 'rLL']),
  Object.freeze(['LLL', 'LH', 'H', 'LLH', 'L', 'L~LH', 'LfL', 'LL~H', 'lLH', 'rLH']),
]);

/** (sword-combos-283 rule 9; owner: combos pay "if you know them well enough") The combos a bot from `finishSkill` plays:
 *  the stance's that pay, by the duel traces (sabre, per landing: an opening swipe 420, the held beat's overhead 430 and
 *  cross 470, against an immediate slash 220, a chop 300, a lunge 220; the rising cut landed one press in four), with
 *  the side cuts for its variety, an opener in four (a draw landed 205 against a swipe's 372: at two in five they were
 *  two openers in five and hard won 74 of 100 on the five-seed sweep). The slow chop, the lone slash, the rising cut and the costly whirl and thrust finishers
 *  are left to the lower tiers, which play the whole table. */
export const BOT_SWORD_SKILLED_COMBOS: readonly (readonly string[])[] = Object.freeze([
  Object.freeze(['L~LH', 'LL~H', 'L~LH', 'lL', 'LL~H', 'L~LH', 'rL', 'LL~H']),
  Object.freeze(['LLL', 'lLL', 'rLL', 'L~LL', 'LH']),
  Object.freeze(['L~LH', 'LL~H', 'lLH', 'rLH', 'LH']),
]);

/** murmur3's finalizer: a 32-bit integer well mixed. */
function fmix(n: number): number {
  let h = n | 0;
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return (h ^ (h >>> 16)) >>> 0;
}

/** A bot's sword key: its id under the match seed (sword-combos-283). Every roll the fighting layer makes is the key's,
 *  so two bots roll apart and no id rolls the same in every match: hashed with the id alone, one bot slot was luckier
 *  in every match (the pinned sweep, seats swapped: bot-a 18 of 20); keyed on serials alone, two like bots made like
 *  choices and the bot the sim stepped first won (10 of 10). */
export function swordBotKey(id: string, matchSeed: number): number {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 16777619);
  return fmix(h ^ fmix(matchSeed | 0));
}

/** The key's roll in [0, 1) for `n` (a serial, a tick) on the roll stream `salt`. */
function roll(key: number, n: number, salt: number): number {
  return fmix(key ^ Math.imul(n | 0, 0x9e3779b1) ^ Math.imul(salt, 0x5bd1e995)) / 4294967296;
}

/** The combo a bot plays from the opener numbered `serial`: one of the stance's, by its key (swordBotKey); an easy bot's is the
 *  opener alone (it single-hits), a normal bot's is cut at two presses, a skilled bot's is one that pays. */
export function swordCombo(key: number, stance: number, serial: number, skill: number): string {
  const table = skill >= BOT_SWORD.finishSkill ? BOT_SWORD_SKILLED_COMBOS : BOT_SWORD_COMBOS;
  const combos = table[stance] ?? table[0]!;
  const tokens = swordTokens(combos[Math.floor(roll(key, serial, 1) * combos.length)]!);
  const presses = skill >= BOT_SWORD.finishSkill ? tokens.length : skill >= BOT_SWORD.chainSkill ? 2 : 1;
  return tokens.slice(0, presses).join('');
}

/** The stamina a combo costs from its `from`th press on. */
function comboCost(rules: SwordRules, stance: number, combo: string, from: number): number {
  const table = rules.stances[stance]!;
  const tokens = swordTokens(combo);
  let cost = 0;
  for (let i = Math.max(1, from + 1); i <= tokens.length; i++) {
    const index = table.table[tokens.slice(0, i).join('')];
    if (index !== undefined) cost += table.moves[index]!.cost;
  }
  return cost;
}

/** A press token's drive lean (sim/swordMoves.ts swordLean reads it back): the throttle for forward and back, the steer
 *  for a side, and neither for a plain press. (sword-combos-283) The press tick's steer is the token's alone: left to the
 *  drive's, a plain press read back as a side cut (the drive steering onto the flank), so the move played was not the
 *  combo's, its chain never matched and no bot chained in a duel. */
function leanDrive(token: string, out: SwordFightOut): void {
  const lean = token.length > 1 && token[0] !== '~' ? token[0] : '';
  out.throttle = lean === 'f' ? 1 : lean === 'b' ? -1 : 0;
  out.steer = lean === 'l' ? 1 : lean === 'r' ? -1 : 0;
}

/** What the fighting layer chose this tick. */
export type SwordFightChoice = 'guard' | 'lunge' | 'open' | 'chain' | 'regen' | 'wait';

export interface SwordFightOut {
  actionBits: number;
  throttle: number;
  steer?: number;
  stanceSlot?: number;
}

/**
 * The bot's fighting layer (DESIGN.md Bots): the stance by target; a guard on an enemy attack about to swing at it (a chance that
 * grows with skill, never at easy); inside reach and laid on the target an opener, the combo's next press in its window
 * (a hard bot presses in the active frames so the chain plays at the cancel point, a normal bot in the recovery, an easy
 * bot only opens), never a combo it cannot pay for; a forward-leaned thrust from just outside reach; and under the regen
 * floor no opener (the caller's drive stands off). Stateless: a function of the two hulls, the clock and the skill, the
 * move state it reads riding the blade (which the migration keyframe copies), so a migrated brain fights on unchanged.
 * Writes the press into `out.actionBits` (the bits given) and the lean into `out.throttle`.
 */
export function swordFight(bot: SwordBotHull, target: SwordBotHull, rules: SwordRules, timeS: number, skill: number,
  bits: { light: number; heavy: number }, out: SwordFightOut, key: number): SwordFightChoice {
  const moves = bot.blade?.moves;
  const stance = swordStance(bot, target);
  out.stanceSlot = stance;
  if (!moves) return 'wait';
  const s = bot.state, t = target.state;
  const dx = t.pos.x - s.pos.x, dz = t.pos.z - s.pos.z;
  const gap = hullGap(bot, target);
  const reachM = rules.guardM + rules.lengthM - BOT_SWORD.reachMarginM;
  const laid = Math.abs(wrapPi(detMath.atan2(dx, dz) - s.yaw - s.turretYaw)) <= BOT_SWORD.laidDeg * Math.PI / 180;
  const idle = moves.move < 0 && moves.staggerS <= 0 && moves.swapS <= 0 && moves.stance === stance;
  const tick = Math.floor(timeS * 60);
  // the guard: the enemy's attack in its windup, its blade laid on this hull, within its reach
  const theirs = target.blade?.moves;
  // (a threat only: the attack's blade can reach this hull from where it stands, a thrust's reach past its length)
  const threatM = reachM + (theirs && theirs.seq.startsWith('f') ? BOT_SWORD.lungeExtraM : 0);
  if (idle && theirs && theirs.move >= 0 && hullGap(target, bot) <= threatM
    && theirs.moveT >= theirs.windupS - BOT_SWORD.guardLeadS && theirs.moveT < theirs.windupS + BOT_SWORD.guardLateS) {
    const their = rules.stances[theirs.stance]?.moves[theirs.move];
    const bladeYaw = t.yaw + t.turretYaw;
    const atMe = Math.abs(wrapPi(detMath.atan2(-dx, -dz) - bladeYaw)) <= BOT_SWORD.guardConeDeg * Math.PI / 180;
    const guard = rules.stances[stance]!.moves[rules.stances[stance]!.table.bH ?? -1];
    if (their && !their.guard && atMe && guard && moves.stamina >= guard.cost
      && roll(key, theirs.serial, 7) < skill * BOT_SWORD.guardChance) {
      out.actionBits |= bits.heavy;
      out.throttle = -1;
      return 'guard';
    }
  }
  // the chain: the combo's next press, in the window the skill reaches
  if (moves.move >= 0) {
    const move = rules.stances[moves.stance]?.moves[moves.move];
    if (!move || move.finisher || moves.buffered) return 'wait';
    const combo = swordCombo(key, moves.stance, moves.serial - moves.step, skill);
    if (!combo.startsWith(moves.seq) || combo.length <= moves.seq.length) return 'wait';
    const next = swordTokens(combo.slice(moves.seq.length))[0]!;
    // (sword-combos-283 rule 9) a skilled bot branches off a chain whose next press would miss: the target knocked out
    // of reach or off the lay by the last landing (its follow-ups landed one in three, the opener's swipe two in three)
    if (skill >= BOT_SWORD.finishSkill && (!laid || gap > reachM)) return 'wait';
    const cancel = moves.windupS + move.activeS;
    const active = moves.moveT >= moves.windupS && moves.moveT < cancel;
    const recovery = moves.moveT >= cancel;
    // a held beat waits into the recovery past the late share; any other press in the skill's window
    if (next.includes('~')) {
      if (moves.moveT < cancel + move.recoveryS * (rules.latePressShare + BOT_SWORD.lateMarginShare)) return 'wait';
    } else if (!(skill >= BOT_SWORD.finishSkill ? active : recovery)) return 'wait';
    leanDrive(next, out);
    out.actionBits |= next.endsWith('H') ? bits.heavy : bits.light;
    return 'chain';
  }
  if (!idle) return 'wait';
  if (moves.stamina < BOT_SWORD.regenFloor) return 'regen';
  // an easy bot is slow to see its opening: a press a tick at a chance that grows with skill
  if (roll(key, tick, 3) > BOT_SWORD.openChance + skill * (1 - BOT_SWORD.openChance)) return 'wait';
  // the combo the chain will read back (serial − step once the opener has started: this serial + 1)
  const combo = swordCombo(key, stance, moves.serial + 1, skill);
  if (moves.stamina < comboCost(rules, stance, combo, 0)) return 'regen';
  if (!laid) return 'wait';
  if (gap <= reachM) {
    const opener = swordTokens(combo)[0]!;
    leanDrive(opener, out); // the combo's own lean (a side cut), else none: the plain opener, not the forward thrust
    out.actionBits |= opener.endsWith('H') ? bits.heavy : bits.light;
    return 'open';
  }
  // just outside reach, driving in: the stance's forward thrust (a skilled bot drives on into reach: the thrust pays
  // half a swipe's landing for more stamina)
  const lunge = rules.stances[stance]!.table.fL;
  if (lunge !== undefined && skill < BOT_SWORD.finishSkill && gap <= reachM + BOT_SWORD.lungeExtraM && s.speed > 2
    && moves.stamina >= rules.stances[stance]!.moves[lunge]!.cost) {
    out.actionBits |= bits.light;
    out.throttle = 1;
    return 'lunge';
  }
  return 'wait';
}
