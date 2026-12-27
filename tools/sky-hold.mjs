// The sky held for a capture: the photographed sky's drift and the clouds' ground shade (src/engine/photoSky.ts) stand at
// one instant, so both arms of a before/after pair draw one sky, and the grass's wind and pressure field with them. The
// still tools (building-style, built-env, ground-surface, landmark, ground-banding, map-ambience, visual census) share it.
// Each function runs in the page (`page.evaluate(holdSky, HOLD)`) and is self-contained.

import { photoSkyOf } from '../src/world/mapPhotoSkies.ts';

/** The drift's clock (s) every still is taken at. */
export const SKY_HOLD_TIME_S = 0;

/** Hold the sky at `timeS`, or let it run (`release`: the settle between poses). */
export function holdSky({ timeS = 0, release = false } = {}) {
  const D = window.__DEBUG, sky = D.scene.userData.photoSky, grass = D.world?._tallGrass;
  if (sky) {
    // (ground-269's ab19 A/A: the near blades swayed between two base frames) the grass's wind stands with the sky
    if (!Object.hasOwn(sky, 'beforeSceneRender')) {
      const live = sky.beforeSceneRender;
      sky.beforeSceneRender = function (dt) {
        if (this.frozen) window.__DEBUG.world?._tallGrass?.setWindTime?.(0);
        return live.call(this, dt);
      };
    }
    sky.frozen = !release;
    if (!release) sky.setTime(timeS);
  }
  if (release) return true;
  // (ab20 A/A: 2.5 % of an urban chase frame, the near blades round the hull) the grass's pressure field springs back
  // from the staging drive for a minute; cleared at each hold, the standing hulls stamp the same field in every arm
  grass?.pressure?.clear();
  grass?.pressureFine?.clear();
  return true;
}

/** The map's own photo on the dome (or none wanted): a still taken before it lands shows the clear sky. */
export function skySettled() {
  const sky = window.__DEBUG.scene.userData.photoSky;
  return !sky || sky.settled;
}

/** The staged map and the photo it shows; `sky` false on a build without photographed skies (a pair's older arm). */
function skyShown() {
  const D = window.__DEBUG, sky = D.scene.userData.photoSky;
  return { sky: !!sky, mapId: D.world?.mapId ?? null, photo: sky?.current ?? null };
}

/** Wait for the photo, then hold it; throws with `what` when it does not land, or when a map that has photos shows none. Returns the hold for a still's receipt. */
export async function holdSkyFor(page, what, timeoutMs = 60_000) {
  const landed = await page.waitForFunction(skySettled, { timeout: timeoutMs, polling: 250 }).then(() => true, () => false);
  if (!landed) throw new Error(`${what}: the photographed sky did not land within ${timeoutMs / 1000} s`);
  const shown = await page.evaluate(skyShown);
  if (shown.sky && !shown.photo && 'photoSky' in photoSkyOf(shown.mapId)) throw new Error(`${what}: ${shown.mapId} shows no photographed sky`);
  await page.evaluate(holdSky, { timeS: SKY_HOLD_TIME_S });
  // the shade map refreshes every fourth frame and the temporal AA forgets the moving sky in a few more
  await page.evaluate(() => new Promise((resolve) => {
    let left = 24;
    const tick = () => { if (--left <= 0) resolve(true); else requestAnimationFrame(tick); };
    requestAnimationFrame(tick);
  }));
  return { timeS: SKY_HOLD_TIME_S, photo: shown.photo };
}

/** The hold and the release as source, for the pose scripts built as strings. */
export const HOLD_SKY_SCRIPT = `(${holdSky.toString()})({ timeS: ${SKY_HOLD_TIME_S} })`;
export const RELEASE_SKY_SCRIPT = `(${holdSky.toString()})({ release: true })`;
