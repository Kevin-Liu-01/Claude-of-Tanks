/**
 * strandTracker.ts — the stranded hull, one rule for the modes that take one (sword-tanks-281, Main's ruling: Sword
 * Tanks reuses the Horde's benching law, 275). A hull that has come no `gainM` nearer its best reach of the enemy, while
 * farther than `contactM` from all of them, for `afterS` is stranded: cut off by the ground or wedged. The mode decides
 * what then: the Horde benches the hostile and queues it again (sim/matchModes.ts recycleStranded), Sword Tanks scuttles
 * the hull, crediting a ring-out to the enemy that knocked it there (MatchRuleset.stranded).
 *
 * Each hull's track is its best reach and since when; the caller reads the reach (its own measure: the Horde's flat
 * distance to the humans, Sword Tanks' 3D distance to any enemy, so a hull down a gorge under its foes is not near them)
 * once a second and passes it in. A migration keyframe carries the tracks whole (capture / restore).
 */

/** The law's thresholds (MatchRuleset.horde's strandedS / strandedGainM / strandedContactM; MatchRuleset.stranded). */
export interface StrandLaw {
  readonly afterS: number;
  readonly gainM: number;
  readonly contactM: number;
}

export interface StrandTracker {
  /**
   * One look at `id` with its reach `nearM` at `timeS`: the moment its stranding began (the last time it came nearer or
   * was in contact) when it has now been stranded `afterS`, its track then forgotten; else null.
   */
  look(id: string, nearM: number, timeS: number, law: StrandLaw): number | null;
  /** A hull off the field or down: its track goes (a new life starts one afresh). */
  forget(id: string): void;
  readonly size: number;
  capture(): [id: string, bestM: number, sinceS: number][];
  restore(entries: readonly (readonly [string, number, number])[]): void;
}

export function createStrandTracker(): StrandTracker {
  const tracks = new Map<string, { bestM: number; sinceS: number }>();
  return {
    look(id, nearM, timeS, law) {
      const track = tracks.get(id);
      if (!track) { tracks.set(id, { bestM: nearM, sinceS: timeS }); return null; }
      // (a hull with no enemy in reach, nearM Infinity, makes no progress; coming into reach from none is progress)
      if (Number.isFinite(nearM) && (nearM <= law.contactM || nearM <= track.bestM - law.gainM)) {
        track.bestM = nearM; track.sinceS = timeS; // reused: the once-a-second look allocates only a new hull's track
        return null;
      }
      if (timeS - track.sinceS < law.afterS) return null;
      tracks.delete(id);
      return track.sinceS;
    },
    forget(id) { tracks.delete(id); },
    get size() { return tracks.size; },
    capture() { return [...tracks].map(([id, track]): [string, number, number] => [id, track.bestM, track.sinceS]); },
    restore(entries) {
      tracks.clear();
      for (const entry of Array.isArray(entries) ? entries : []) {
        if (typeof entry?.[0] === 'string' && Number.isFinite(entry[1]) && Number.isFinite(entry[2])) {
          tracks.set(entry[0], { bestM: entry[1], sinceS: entry[2] });
        }
      }
    },
  };
}
