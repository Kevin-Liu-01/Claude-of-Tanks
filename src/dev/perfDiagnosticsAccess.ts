import type { RuntimeValue } from '../runtimeTypes.ts';
import { createLazyChunk } from '../lazy/lazyChunk.ts';
interface PerfHudRuntime {
  update(dtMs: number): void;
  toggle(): void;
  setVisible(visible: boolean): void;
  isVisible(): boolean;
  setTelemetryProvider(provider: (() => RuntimeValue) | null): void;
  setCaptureHidden(hidden: boolean): void;
  stats(): RuntimeValue;
  snapshot(): RuntimeValue;
}

interface DebugTelemetryRuntime {
  collect(): Record<string, RuntimeValue>;
  sampleShadowContribution(): Promise<Record<string, RuntimeValue>>;
}

interface PerfDiagnosticsRuntime {
  hud: PerfHudRuntime;
  telemetry: DebugTelemetryRuntime;
}

export interface PerfDiagnosticsFacade extends PerfHudRuntime {
  preload(): Promise<PerfDiagnosticsRuntime>;
  isReady(): boolean;
  collectTelemetry(): Record<string, RuntimeValue> | null;
  sampleShadowContribution(): Promise<Record<string, RuntimeValue>>;
}

/**
 * Stable zero-work facade for the engineering dashboard. Ordinary players do
 * not transfer or construct diagnostics; explicit QA/automation can acquire
 * the exact existing HUD and telemetry owner through one retryable request.
 */
export function createPerfDiagnosticsAccess(
  load: () => Promise<PerfDiagnosticsRuntime>,
): PerfDiagnosticsFacade {
  if (typeof load !== 'function') throw new TypeError('performance diagnostics require a loader');

  let runtime: PerfDiagnosticsRuntime | null = null;
  let captureHidden = false;
  let desiredVisible = false;
  let telemetryProvider: (() => RuntimeValue) | null = null;

  // (2026-11-02 audit R6, round 2 U35) one lazy/lazyChunk.ts chunk: a failed transfer is asked again under the one policy
  // (at once after one failure, then past its backoff; a removed chunk shows the reload action), not at once by every call
  const chunk = createLazyChunk(() => load().then((loaded) => {
    runtime = loaded;
    loaded.hud.setCaptureHidden(captureHidden);
    loaded.hud.setVisible(desiredVisible);
    if (telemetryProvider) loaded.hud.setTelemetryProvider(telemetryProvider);
    return loaded;
  }));
  const preload = (): Promise<PerfDiagnosticsRuntime> => chunk.load();

  const setVisible = (visible: boolean): void => {
    desiredVisible = !!visible;
    if (runtime) {
      runtime.hud.setVisible(desiredVisible);
      return;
    }
    if (!desiredVisible) return;
    void preload().catch((error: RuntimeValue) => {
      console.warn('[diagnostics] optional engineering runtime failed to load', error);
    });
  };

  return {
    preload,
    isReady: () => runtime !== null,
    update: (dtMs) => runtime?.hud.update(dtMs),
    toggle: () => setVisible(!desiredVisible),
    setVisible,
    isVisible: () => desiredVisible,
    setTelemetryProvider(provider) {
      telemetryProvider = typeof provider === 'function' ? provider : null;
      runtime?.hud.setTelemetryProvider(telemetryProvider);
    },
    setCaptureHidden(hidden) {
      captureHidden = !!hidden;
      runtime?.hud.setCaptureHidden(captureHidden);
    },
    stats: () => runtime?.hud.stats() ?? null,
    snapshot: () => runtime?.hud.snapshot() ?? { stats: null, telemetry: null },
    collectTelemetry: () => runtime?.telemetry.collect() ?? null,
    sampleShadowContribution: () => runtime?.telemetry.sampleShadowContribution()
      ?? Promise.resolve({ skipped: true, reason: 'diagnostics_not_loaded' }),
  };
}
