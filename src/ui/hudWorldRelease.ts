/**
 * hudWorldRelease.ts (roster-growth-279) — every live HUD lets a released world's height field go.
 *
 * A HUD keeps the battlefield's height field for its line-of-sight test, its pointers' ground heights and the aerial
 * HUD's ground read (hud.ts heightFieldRef, set by the minimap's install). The field is the world's, and through the
 * world build's scope it reaches the whole world, so a HUD holding it kept a released world alive (a heap snapshot's
 * path at the Garage). The world's owner (main.ts, the world build coordinator's onReleased) calls
 * releaseWorldHeightField; each HUD (the battle's and every couch pane's) registers a releaser here, held weakly, so a
 * HUD that is gone takes its entry with it. No imports: the HUD is a lazy chunk and main.ts must not load it to call this.
 */
type HeightFieldReleaser = (heightField: unknown) => void;

const releasers = new Set<WeakRef<HeightFieldReleaser>>();

/** A HUD's releaser (it keeps the function alive as long as it lives; the registry holds it weakly). */
export function registerHudHeightFieldReleaser(release: HeightFieldReleaser): void {
  releasers.add(new WeakRef(release));
}

/** Every live HUD drops `heightField` if it holds it (a released world's). */
export function releaseWorldHeightField(heightField: unknown): void {
  if (!heightField) return;
  for (const ref of releasers) {
    const release = ref.deref();
    if (!release) { releasers.delete(ref); continue; }
    release(heightField);
  }
}
