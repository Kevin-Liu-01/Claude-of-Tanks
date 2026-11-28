import type { RuntimeValue } from '../runtimeTypes.ts';
type MaybePromise<T> = T | PromiseLike<T>;

interface MinimapWorldRef {
  mapId: string;
}

export interface MinimapLoadTrace {
  mapId: string;
  state: 'queued' | 'loading' | 'ready' | 'stale' | 'fallback';
  startedAt: number;
  totalMs?: number;
  error?: string;
}

interface MinimapAssetRuntimeOptions<World extends MinimapWorldRef> {
  isReady(): boolean;
  getActiveWorld(): World | null;
  isPrepared(mapId: string): boolean;
  loadAsset(world: World, url: string): MaybePromise<boolean>;
  buildFallback(world: World): void;
  assetUrl(mapId: string): string;
  now(): number;
  publishTrace?(trace: MinimapLoadTrace): void;
}

interface MinimapAssetRuntime<World extends MinimapWorldRef> {
  queue(world?: World | null): Promise<boolean> | null;
  /** (roster-growth-279) A released world is no longer the installed one (and a pending install of it is dropped). */
  forget(world: World): void;
  dispose(): void;
}

/**
 * Own the asynchronous upgrade from procedural cartography to a baked minimap.
 * World activation and HUD rendering stay outside; this boundary owns only
 * coalescing, stale-result rejection, trace state, and the exact fallback edge.
 */
export function createMinimapAssetRuntime<World extends MinimapWorldRef>({
  isReady,
  getActiveWorld,
  isPrepared,
  loadAsset,
  buildFallback,
  assetUrl,
  now,
  publishTrace = () => undefined,
}: MinimapAssetRuntimeOptions<World>): MinimapAssetRuntime<World> {
  const required = [isReady, getActiveWorld, isPrepared, loadAsset,
    buildFallback, assetUrl, now, publishTrace];
  if (required.some((entry) => typeof entry !== 'function')) {
    throw new TypeError('minimap asset runtime requires every lifecycle port');
  }

  // (roster-growth-279) the world installed, not its map: the install hands the HUD the world's height field, so a world
  // rebuilt on the same map installs its own (keyed by map id it kept the released world's field for the whole next
  // battle); the decoded plate stays cached per map where it is decoded (hud.ts preloadMinimapAsset)
  let installedWorld: World | null = null;
  let generation = 0;
  let pending: {
    world: World;
    generation: number;
    promise: Promise<boolean>;
  } | null = null;
  let disposed = false;

  const isCurrent = (world: World, candidateGeneration: number) => (
    !disposed
    && candidateGeneration === generation
    && getActiveWorld() === world
    && isPrepared(world.mapId)
  );

  const queue = (world: World | null = getActiveWorld()) => {
    if (disposed || !isReady() || !world || getActiveWorld() !== world
      || installedWorld === world) return null;
    if (pending?.world === world) return pending.promise;

    const candidateGeneration = ++generation;
    const trace: MinimapLoadTrace = {
      mapId: world.mapId,
      state: 'queued',
      startedAt: now(),
    };
    publishTrace(trace);

    let promise: Promise<boolean>;
    promise = (async () => {
      if (!isCurrent(world, candidateGeneration)) return false;
      trace.state = 'loading';
      const installed = await loadAsset(world, assetUrl(world.mapId));
      if (!installed || !isCurrent(world, candidateGeneration)) {
        trace.state = 'stale';
        return false;
      }
      installedWorld = world;
      trace.state = 'ready';
      trace.totalMs = Math.round(now() - trace.startedAt);
      return true;
    })().catch((error: RuntimeValue) => {
      trace.state = 'fallback';
      trace.error = String(error);
      if (isCurrent(world, candidateGeneration)) buildFallback(world);
      return false;
    }).finally(() => {
      if (pending?.generation === candidateGeneration) pending = null;
    });

    pending = { world, generation: candidateGeneration, promise };
    return promise;
  };

  const dispose = () => {
    disposed = true;
    generation++;
    pending = null;
    installedWorld = null;
  };

  const forget = (world: World) => {
    if (installedWorld === world) installedWorld = null;
    if (pending?.world === world) { generation++; pending = null; }
  };

  return { queue, forget, dispose };
}
