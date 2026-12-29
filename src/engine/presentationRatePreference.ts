/**
 * presentationRatePreference.ts — the player's Frame rate choice (Settings › Graphics). Copyright © 2026 Kevin B. Liu.
 *
 * (fps-292) "Match screen" or "60". A desktop matches its screen by default; a phone or a tablet holds 60 for
 * its battery and heat, and its player can still turn the screen's rate on. An untouched choice follows the device.
 * Node-safe: a blocked or missing storage keeps the session's choice.
 */
import { getDeviceTier } from './quality.ts';

export const PRESENTATION_RATE_STORAGE_KEY = 'cot.graphics.frameRate.v1';
export type PresentationRateChoice = 'match' | '60';
type PreferenceStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

export interface PresentationRatePreference {
  get(): PresentationRateChoice;
  set(choice: PresentationRateChoice): void;
  /** Settings' reset: the device's own default again. */
  reset(): void;
}

export function createPresentationRatePreference(
  getStorage: () => PreferenceStorage | undefined = () => globalThis.localStorage,
  isDesktop: () => boolean = () => getDeviceTier() === 'desktop',
): PresentationRatePreference {
  let chosen: PresentationRateChoice | null = null;
  let read = false;
  return {
    get() {
      if (!read) {
        read = true;
        try {
          const stored = getStorage()?.getItem(PRESENTATION_RATE_STORAGE_KEY);
          if (stored === 'match' || stored === '60') chosen = stored;
        } catch { /* blocked storage: the default */ }
      }
      return chosen ?? (isDesktop() ? 'match' : '60');
    },
    set(choice) {
      read = true;
      chosen = choice;
      try { getStorage()?.setItem(PRESENTATION_RATE_STORAGE_KEY, choice); }
      catch { /* the session keeps the choice */ }
    },
    reset() {
      read = true;
      chosen = null;
      try { getStorage()?.removeItem(PRESENTATION_RATE_STORAGE_KEY); }
      catch { /* the session keeps the default */ }
    },
  };
}

export const presentationRatePreference = createPresentationRatePreference();
