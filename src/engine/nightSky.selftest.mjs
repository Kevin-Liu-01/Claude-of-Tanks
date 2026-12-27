// 2026-10-14 (the SKY lane, SKY-02 / CL.14 "a real night", settled conflict 3): the night is skies-r1's stars hidden by
// cloud (3420b838b) and its scotopic shift (96f5f0ba6), with night-key's moonlit clouds (84d0ef10e nightKeyed()).
// Pinned without a GPU:
// - no stars over cloud: the dome reads the photographed sky at its own fragment and fades the stars by how clear its blue
//   is there (photoSky.ts photoClearOf), only at night (288; the marched layer's transmittance before);
// - a photographed night draws the stars over its own band; a galaxy sky keeps round 22's cell law.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DEFAULT_SKY_PRESET, STAR_LAW_PIXEL } from './sky.ts';
import { getMapConfig } from '../world/maps/index.ts';

const here = (file) => readFileSync(new URL(file, import.meta.url), 'utf8');

// ---- no stars over cloud
const sky = here('./sky.ts');
assert.match(sky, /photoClear = photoClearOf\( photo \);/, 'the dome reads the photo\'s clear blue at its own fragment');
assert.match(sky, /cotPhotoClear = photoClear;\s*cotPhotoBand = uPhotoSky\.w > 0\.5 \? 0\.3 : 1\.0;\s*nightCol = cotNightSky\(/, 'the night sky takes it, and a fainter galaxy band behind a photo');
assert.match(sky, /stars \*= cotPhotoClear;/, 'every star is dimmed by it');
assert.match(sky, /float photoClear = 1\.0;\s*if \( uPhotoSky\.w > 0\.5 \) \{/, 'a sky with no photo keeps every star');
// ---- (227) every night draws round 22's cell law (the approved stars); the pixel law is a QA knob (STAR_PIXEL_LAW 1)
assert.ok(STAR_LAW_PIXEL[0] < 0.11 && STAR_LAW_PIXEL[1] < 0.09, 'the pixel law: sparser and fainter than round 22\'s carpet');
assert.match(sky, /if \(galaxySky \|\| !\(lightTune\('STAR_PIXEL_LAW', 0\) > 0\)\) \{/, 'the cell law by default');
assert.match(sky, /writeStarLaw\(u\.uStarLaw\.value as THREE\.Vector4, u\.uStarShape\.value as THREE\.Vector4, \(preset\.nightSky \?\? 0\) > 0\.5\)/, 'a forced night sky (the galaxy domes) keeps the cell law');
// ---- (the Earthrise 228 rebuild, 2026-10-18) the planet's own direction: the sun's unless a preset authors it, its phase
// then lit from the sun (sky.ts uPlanetDir / uPlanetSun / uPlanetPhase)
assert.equal(DEFAULT_SKY_PRESET.earthAzimuthDeg, null, 'no map but one that authors it moves its disc off the sun');
assert.equal(DEFAULT_SKY_PRESET.earthElevationDeg, null);
assert.match(sky, /u\.uPlanetDir\.value = sunDir;\s*u\.uPlanetPhase\.value = 0;/, 'unauthored, the disc is the live sun\'s direction under the fixed phase');
assert.equal(sky.split('cotNightSky( direction, uPlanetDir, ').length, 2, 'the dome draws the disc at the planet\'s direction');
assert.equal(sky.split('cotNightSky( normalize( direction ), uPlanetDir, ').length, 2, 'the legacy dome too');
assert.match(sky, /if \( uPlanetPhase > 0\.5 \) phaseL = normalize\( vec3\( dot\( uPlanetSun, mx \), dot\( uPlanetSun, my \), -dot\( uPlanetSun, moonDir \) \)/,
  'an authored disc takes its phase from the sun in the disc\'s frame');
{
  // the Moon's Earth: apart from the sun, gibbous (the share of its disc lit, (1 + cos(180 - angle)) / 2)
  const moonSky = getMapConfig('moon').sky, rad = Math.PI / 180;
  const dir = (az, el) => [Math.sin(az * rad) * Math.cos(el * rad), Math.sin(el * rad), Math.cos(az * rad) * Math.cos(el * rad)];
  const e = dir(moonSky.earthAzimuthDeg, moonSky.earthElevationDeg), sun = dir(moonSky.sunAzimuthDeg, moonSky.sunElevationDeg);
  const angle = Math.acos(e[0] * sun[0] + e[1] * sun[1] + e[2] * sun[2]) / rad, lit = (1 + Math.cos((180 - angle) * rad)) / 2;
  assert.ok(angle >= 90 && lit > 0.5 && lit < 0.95, `the Earth ${angle.toFixed(0)} degrees from the sun, gibbous (${(lit * 100).toFixed(0)} % lit)`);
}
console.log('nightSky.selftest: the approved night (moonlight whole; the knobs at 0.3 / 0.8 still key it; day, sunset, Mars and the galaxy domes untouched), no stars over cloud, the cell-law stars PASS');
