/**
 * What a crew's own actions sound like (sfx-coverage-283, 2026-12-08; the owner: "make sure we have sound effects for
 * stuff like our rockets in rocket modes, swinging swords, etc ... check all modes and possibilities"). Pure data,
 * DOM-free; the engine's handlers play them (audioEngine.ts). Every table is exhaustive over its sim ids, so a new item
 * fails the typecheck until it names its sound.
 */
import type { ConsumableId } from '../sim/consumableRules.ts';
import type { WeaponRow } from './weaponAudio.ts';

/** A crew line the item is called with, and when after the press. */
interface ItemLine { readonly id: string; readonly delayS: number }
interface ItemCue { readonly sound: string; readonly line: ItemLine | null }

const cue = (sound: string, line: ItemLine | null = null): ItemCue => Object.freeze({ sound, line });

/**
 * Each item by what the crew does with it. The engine had chosen by slot (0 the wrench, 1 the medical kit, 2 the
 * extinguisher), while any of the thirteen items rides in any slot: ammunition restocked from the third slot discharged
 * the fire suppression and called "Extinguishing!". An item with no call of its own is heard without one, never with
 * another item's.
 */
export const CONSUMABLE_CUE: Readonly<Record<ConsumableId, ItemCue>> = Object.freeze({
  repair: cue('repair_kit', { id: 'repairs', delayS: 1.4 }),
  repair_large: cue('repair_kit', { id: 'repairs', delayS: 1.4 }),
  track_links: cue('track_links_fit', { id: 'repairs', delayS: 1.8 }),
  first_aid: cue('first_aid', { id: 'crew_recovered', delayS: 1.2 }),
  rations: cue('rations_open'),
  extinguisher: cue('extinguisher', { id: 'extinguishing', delayS: 0.05 }),
  fire_suppression: cue('fire_suppression_arm'),
  governor_override: cue('governor_override'),
  ammo_restock: cue('ammo_restock'),
  smoke_reload: cue('smoke_reload'),
  foliage: cue('foliage_camo'),
  aps_charge: cue('aps_charge'),
  ir_jammer: cue('ir_jammer'),
});

/** The item's cue, or null for an id the catalog does not have (an older peer's). */
export function consumableCue(item: unknown): ItemCue | null {
  return typeof item === 'string' && Object.hasOwn(CONSUMABLE_CUE, item) ? CONSUMABLE_CUE[item as ConsumableId] : null;
}

/** Every recording an item may play (our hull's set pins them). */
export const CONSUMABLE_SOUNDS: readonly string[] = Object.freeze([...new Set(Object.values(CONSUMABLE_CUE).map((c) => c.sound))].sort());

/**
 * A magazine reload by the gun it feeds: a box latched into an autocannon's or a machine gun's feed, else the main gun's
 * drum or magazine refilled round by round (the autocannon's box had stood in for both).
 */
export function magazineReloadAsset(row: WeaponRow | null | undefined): string {
  return !row || row.family === 'autocannon' || row.family === 'mg' ? 'magazine_swap' : 'drum_reload';
}

/**
 * How long an AC-130's supply drop falls from its release to the ground: the authority's (sim/matchModes.ts requestSupply,
 * `landAtS: timeS + 6`; soundCensus.selftest.mjs fails when the two part). Its chute opens at release, its landing is heard
 * this long after.
 */
export const AIR_DROP_FALL_S = 6;
