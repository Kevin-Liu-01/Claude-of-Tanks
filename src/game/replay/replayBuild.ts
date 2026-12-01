/**
 * The build a recording names (replay-system-275, docs/REPLAY.md §7). Vite defines both at build time
 * (vite.config.ts; tools/matchBuild.ts resolveMatchBuild and resolveReplayDigest); a dev server, Node and the headless
 * tools read 'dev'. The local driver may not import src/mp, so the build line is read from its define here, not from
 * mp/wire/matchBuild.ts.
 */
declare const __COT_MATCH_BUILD__: string | undefined;
declare const __COT_REPLAY_DIGEST__: string | undefined;

export const REPLAY_BUILD: string = typeof __COT_MATCH_BUILD__ === 'string' && __COT_MATCH_BUILD__ ? __COT_MATCH_BUILD__ : 'dev';
export const REPLAY_DIGEST: string = typeof __COT_REPLAY_DIGEST__ === 'string' && __COT_REPLAY_DIGEST__ ? __COT_REPLAY_DIGEST__ : 'dev';

/** The release a recording of `digest` came from when this build cannot replay it, or null when it can ('dev' on either
 *  side is admitted: the checksums still stop a replay that drifts). The viewer words the refusal to the player, so it
 *  names the release alone ("v280"): the build line's commit metadata (+g<sha>) stays out of the player's words. */
export function replayRefusal(digest: string, build: string, local: string = REPLAY_DIGEST): { recordedOn: string } | null {
  if (digest === 'dev' || local === 'dev' || digest === local) return null;
  return { recordedOn: (build.split(' ')[0] || '').split('+')[0] };
}
