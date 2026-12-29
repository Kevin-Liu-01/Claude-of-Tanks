/**
 * photoSky.ts — the photographed skies (288): the visible sky and its clouds are one CC0 panorama (photoSkyCatalog.ts),
 * drawn by the sky domes (sky.ts) over their clear sky. The only cloud renderer: no marched layer, no baked decks.
 *
 * The atmosphere (atmosphere.ts) still owns the light, the haze and the environment bake; the photo takes its level from
 * it. A photo holds the upper hemisphere, equirectangular (u the azimuth, v the elevation 0..90), as
 * (r / (r + PHOTO_SKY_SHOULDER))^(1/2.2) with r the radiance over the photo's own anti-sun horizon, so a gain of the
 * atmosphere's anti-sun horizon puts the photo's horizon at the haze's level. The photo turns until its sun stands at the
 * map's azimuth, and is pulled in elevation around the sun alone (PHOTO_SKY_SUN_PULL) until it stands at the map's height:
 * the horizon's clouds keep their shapes. The clouds drift along the map's wind by a two-phase flow, the sun's
 * surroundings held.
 *
 * On the GPU a photo is what its file is: full-size luma (R8) and half-size chroma (RG8), 25 MB in place of an RGBA
 * texture's 67. From it come a small copy (`low`: colour and the cloud mask) and, on the desktop tier,
 *   - the haze lookup: the sky as the dome shows it, blurred, in the atmosphere's sky-view layout. The aerial pass, the
 *     far panorama and the hinterland haze toward it, so a far range fades into the sky that stands behind it;
 *   - the cloud shade map (cloudShadeMap.ts): the photo's overhead clouds laid on the cloud base, moving with the wind.
 */
import * as THREE from 'three';
import { cadenceFrames } from './presentationCadence.ts';
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';
import { ATMOSPHERE_SKY_GLSL, ATMO_GROUND_KM, ATMO_LUT_SIZES } from './atmosphere.ts';
import { publishCloudShade, type CloudShadeUniforms } from './cloudShadeMap.ts';
import { PHOTO_SKIES, PHOTO_SKY_BLUE, PHOTO_SKY_SHOULDER, photoSkyUrl, type PhotoSkyId, type PhotoSkySpec } from './photoSkyCatalog.ts';

/** Half width (radians) of the elevation pull around the sun. */
export const PHOTO_SKY_SUN_PULL = 0.62;
/** The photo's level under the atmosphere's anti-sun horizon: its clouds keep their modelling under the camera's curve. */
export const PHOTO_SKY_GAIN = 0.58;
/** The horizon's melt into the haze: its scale height (the sine of the elevation) and its share at the horizon. */
const PHOTO_SKY_MELT: readonly [number, number] = Object.freeze([0.06, 0.92]);
/** The dome's drift: the flow's period (s) and its reach (radians of arc overhead, at the reference wind aloft): about what a fair-weather
 * cloud covers at 25 degrees up; the two phases stand half a reach apart where they mix, which a cloud's edge hides. */
const DRIFT_PERIOD_S = 90, DRIFT_REACH = 0.06, DRIFT_WIND_MS = 6;
/** The shade map: texels, the square's side (m, centred on the battlefield), the frames between refreshes. */
const SHADE_SIZE = 512, SHADE_SPAN_M = 12000, SHADE_EVERY = 4;
/** A cloud's core takes this share of the sun, over this flow period (s). */
const SHADE_CORE = 0.9, SHADE_PERIOD_S = 360;
/** The small copy's size. */
const LOW_W = 512, LOW_H = 128;
/** A wanted photo nobody loaded ahead is fetched once it has been wanted this long (a browsed Garage asks only its last). */
const UNASKED_LOAD_MS = 400;
/** A covered load is waited for this long; then the scene opens under the clear sky and the photo joins it as it lands. */
export const PHOTO_SKY_WAIT_MS = 12000;

/** The domes' uniforms; shared by reference with every material that draws the photo. */
export function createPhotoSkyUniforms(): Record<string, THREE.IUniform> {
  return {
    tPhotoY: { value: null },
    tPhotoC: { value: null },
    // the photo's sun azimuth over its width (0..1), the pull in elevation at the sun (rad), the gain, on (0 / 1)
    uPhotoSky: { value: new THREE.Vector4(0, 0, PHOTO_SKY_GAIN, 0) },
    // the drift at its reach along the dome's xz, the flow's phase (0..1), whether the game draws the disc over the photo
    uPhotoFlow: { value: new THREE.Vector4(0, 0, 0, 1) },
    // the melt's scale height and share, the photo's clear blue
    uPhotoMelt: { value: new THREE.Vector3(PHOTO_SKY_MELT[0], PHOTO_SKY_MELT[1], PHOTO_SKY_BLUE) },
  };
}

const DECODE_GLSL = /* glsl */`
vec3 photoRgb( float y, vec2 c ) {
	c -= 0.5;
	return vec3( y + 1.402 * c.y, y - 0.344136 * c.x - 0.714136 * c.y, y + 1.772 * c.x );
}
vec3 photoRadiance( vec3 rgb ) {
	vec3 v = pow( clamp( rgb, 0.0, 0.992 ), vec3( 2.2 ) );
	return v * ${PHOTO_SKY_SHOULDER.toFixed(1)} / ( 1.0 - v );
}
`;
const PLACE_GLSL = /* glsl */`
uniform vec4 uPhotoSky;
uniform vec4 uPhotoFlow;
uniform vec3 uPhotoMelt;
vec2 photoUv( vec3 d, vec3 sun ) {
	float el = asin( clamp( d.y, 0.0, 1.0 ) );
	float away = acos( clamp( dot( d, sun ), -1.0, 1.0 ) ) / ${PHOTO_SKY_SUN_PULL.toFixed(3)};
	el = clamp( el + uPhotoSky.y * exp( -0.5 * away * away ) * min( el / asin( clamp( sun.y, 0.02, 1.0 ) ), 1.0 ), 0.0, 1.5706 );
	// the game's azimuth grows to the viewer's left, a panorama's u to the right
	float turn = ( atan( d.x, d.z ) - atan( sun.x, sun.z ) ) / 6.2831853;
	return vec2( fract( uPhotoSky.x - turn ), el / 1.5707963 );
}
// clear blue (1) against white and grey (0)
float photoClearOf( vec3 photo ) { return 1.0 - smoothstep( uPhotoMelt.z, uPhotoMelt.z + 0.27, photo.r / max( photo.b, 1e-4 ) ); }
// the photo at the dome's level; moonlight has no colour of its own to give a cloud: by night it takes one cold blue
vec3 photoLit( vec3 photo, float level, float night, float clear ) {
	photo *= level * uPhotoSky.z;
	float l = dot( photo, vec3( 0.2126, 0.7152, 0.0722 ) );
	return mix( photo, l * mix( vec3( 0.42, 0.72, 1.55 ), vec3( 0.72, 0.92, 1.30 ), 1.0 - clear ), 0.85 * night );
}
// what the horizon's haze leaves of the photo
float photoMelt( float y ) { return uPhotoMelt.y * exp( -max( y, 0.0 ) / uPhotoMelt.x ); }
`;

/** The domes' chunk: `photoSky( d, sun )` is the drifting photo's radiance along a view ray. */
export const PHOTO_SKY_GLSL = /* glsl */`
uniform sampler2D tPhotoY;
uniform sampler2D tPhotoC;
${DECODE_GLSL}${PLACE_GLSL}
vec3 photoTexel( vec2 uv ) {
	// Catmull-Rom in five reads: a photo texel spans several screen pixels in a sight, and bilinear shows its grid
	vec2 size = vec2( textureSize( tPhotoY, 0 ) );
	vec2 p = uv * size, c = floor( p - 0.5 ) + 0.5, f = p - c;
	vec2 w0 = f * ( -0.5 + f * ( 1.0 - 0.5 * f ) ), w1 = 1.0 + f * f * ( -2.5 + 1.5 * f );
	vec2 w2 = f * ( 0.5 + f * ( 2.0 - 1.5 * f ) ), w3 = f * f * ( -0.5 + 0.5 * f ), w12 = w1 + w2;
	vec2 a = ( c - 1.0 ) / size, b = ( c + w2 / w12 ) / size, d = ( c + 2.0 ) / size;
	float s = textureLod( tPhotoY, vec2( b.x, a.y ), 0.0 ).r * ( w12.x * w0.y )
		+ textureLod( tPhotoY, vec2( a.x, b.y ), 0.0 ).r * ( w0.x * w12.y )
		+ textureLod( tPhotoY, b, 0.0 ).r * ( w12.x * w12.y )
		+ textureLod( tPhotoY, vec2( d.x, b.y ), 0.0 ).r * ( w3.x * w12.y )
		+ textureLod( tPhotoY, vec2( b.x, d.y ), 0.0 ).r * ( w12.x * w3.y );
	float w = w12.x * w0.y + w0.x * w12.y + w12.x * w12.y + w3.x * w12.y + w12.x * w3.y;
	return photoRgb( s / w, textureLod( tPhotoC, uv, 0.0 ).rg );
}
vec3 photoSky( vec3 d, vec3 sun ) {
	d = normalize( vec3( d.x, max( d.y, 0.0 ), d.z ) );
	// two phases of one displacement along the wind, each fading out before it jumps back; the sun's own surroundings stay
	float hold = 1.0 - exp( -3.0 * ( 1.0 - dot( d, sun ) ) );
	float a = uPhotoFlow.z, b = fract( a + 0.5 );
	vec3 drift = vec3( uPhotoFlow.x, 0.0, uPhotoFlow.y ) * ( hold * ( 0.25 + d.y ) );
	float w = smoothstep( 0.25, 0.75, abs( 2.0 * a - 1.0 ) );
	vec3 v = vec3( 0.0 );
	if ( w < 0.999 ) v += photoTexel( photoUv( normalize( d - drift * ( a - 0.5 ) ), sun ) ) * ( 1.0 - w );
	if ( w > 0.001 ) v += photoTexel( photoUv( normalize( d - drift * ( b - 0.5 ) ), sun ) ) * w;
	return photoRadiance( v );
}
`;

const QUAD_VERTEX = 'varying vec2 vUv;\nvoid main(){ vUv = uv; gl_Position = vec4( position.xy, 0.0, 1.0 ); }';
// the file's top row is the zenith: v turned so that it grows with the elevation
const SPLIT_FRAGMENT = /* glsl */`
uniform sampler2D tSource;
uniform float uPart;
varying vec2 vUv;
void main() {
	vec3 c = textureLod( tSource, vec2( vUv.x, 1.0 - vUv.y ), 0.0 ).rgb;
	float y = dot( c, vec3( 0.299, 0.587, 0.114 ) );
	gl_FragColor = uPart < 0.5 ? vec4( y, 0.0, 0.0, 1.0 ) : vec4( ( c.b - y ) * 0.564334 + 0.5, ( c.r - y ) * 0.713267 + 0.5, 0.0, 1.0 );
}`;
const LOW_FRAGMENT = /* glsl */`
uniform sampler2D tPhotoY;
uniform sampler2D tPhotoC;
${DECODE_GLSL}${PLACE_GLSL}
varying vec2 vUv;
void main() {
	vec3 sum = vec3( 0.0 );
	float cloud = 0.0;
	for ( int j = 0; j < 4; j++ ) for ( int i = 0; i < 4; i++ ) {
		vec2 uv = vUv + ( vec2( float( i ), float( j ) ) - 1.5 ) * 0.25 / vec2( ${LOW_W.toFixed(1)}, ${LOW_H.toFixed(1)} );
		vec3 c = photoRgb( textureLod( tPhotoY, uv, 0.0 ).r, textureLod( tPhotoC, uv, 0.0 ).rg );
		sum += c;
		cloud += 1.0 - photoClearOf( photoRadiance( c ) );
	}
	gl_FragColor = vec4( sum / 16.0, cloud / 16.0 );
}`;
const HAZE_FRAGMENT = /* glsl */`
uniform sampler2D tPhotoLow;
uniform float uPhotoNight;
${ATMOSPHERE_SKY_GLSL}
${DECODE_GLSL}${PLACE_GLSL}
varying vec2 vUv;
const vec3 LUM = vec3( 0.2126, 0.7152, 0.0722 );
void main() {
	// the direction atmoSky() reads this texel for (atmosphere.ts): u the azimuth off the sun, v the elevation
	vec2 size = vec2( ${ATMO_LUT_SIZES.skyView[0].toFixed(1)}, ${ATMO_LUT_SIZES.skyView[1].toFixed(1)} );
	vec2 q = clamp( ( vUv * size - 0.5 ) / ( size - 1.0 ), 0.0, 1.0 );
	vec4 clearSky = texture2D( tAtmoSky, vUv );
	gl_FragColor = clearSky;
	if ( q.y >= 0.5 ) return;
	float rg = sqrt( max( uAtmoViewH * uAtmoViewH - ${(ATMO_GROUND_KM * ATMO_GROUND_KM).toFixed(1)}, 0.0 ) );
	float zenithHorizon = 3.14159265 - acos( clamp( rg / uAtmoViewH, -1.0, 1.0 ) );
	float k = 1.0 - 2.0 * q.y, el = 1.5707963 - ( 1.0 - k * k ) * zenithHorizon;
	float away = acos( clamp( 1.0 - 2.0 * q.x * q.x, -1.0, 1.0 ) ), at = atan( uAtmoSun.x, uAtmoSun.z );
	float level = dot( atmoSky( normalize( vec3( -uAtmoSun.x, 0.12, -uAtmoSun.z ) ) ), LUM );
	// both sides of the sun, blurred: the lookup is one side's, and the haze takes the sky's broad light, not its clouds
	vec3 sum = vec3( 0.0 );
	float cloud = 0.0;
	for ( int s = 0; s < 2; s++ ) for ( int i = 0; i < 9; i++ ) {
		float az = at + ( s == 0 ? away : -away ) + ( float( i ) - 4.0 ) * 0.09;
		float e = max( el, 0.0 ) + ( mod( float( i ), 3.0 ) - 1.0 ) * 0.02;
		vec4 t = textureLod( tPhotoLow, photoUv( vec3( sin( az ) * cos( e ), sin( max( e, 0.0 ) ), cos( az ) * cos( e ) ), uAtmoSun ), 0.0 );
		sum += photoRadiance( t.rgb );
		cloud += t.a;
	}
	vec3 photo = photoLit( sum / 18.0, level, uPhotoNight, 1.0 - cloud / 18.0 );
	gl_FragColor = vec4( mix( photo, clearSky.rgb, photoMelt( sin( max( el, 0.0 ) ) ) ), 1.0 );
}`;
const SHADE_FRAGMENT = /* glsl */`
uniform sampler2D tPhotoLow;
// the cloud base (m), the square's side (m), the core's share of the sun, the photo's own sun (its elevation, rad)
uniform vec4 uShade;
// the wind aloft over the flow's period (m, world xz), the phase
uniform vec4 uShadeFlow;
${PLACE_GLSL}
varying vec2 vUv;
// the photo's overhead clouds, laid on the plane of the cloud base with the zenith over the battlefield's middle; none
// from the horizon's haze nor from the glare around the photo's sun, which the mask reads as white
float cloudOver( vec2 p, float sunAz ) {
	vec3 d = normalize( vec3( p.x, uShade.x, p.y ) );
	float az = atan( d.x, d.z );
	float mask = textureLod( tPhotoLow, vec2( fract( uPhotoSky.x - ( az - sunAz ) / 6.2831853 ), asin( d.y ) / 1.5707963 ), 0.0 ).a;
	vec3 sun = vec3( sin( sunAz ) * cos( uShade.w ), sin( uShade.w ), cos( sunAz ) * cos( uShade.w ) );
	return mask * smoothstep( 0.18, 0.4, d.y ) * ( 1.0 - exp( -14.0 * ( 1.0 - dot( d, sun ) ) ) );
}
uniform vec3 uShadeSun;
void main() {
	vec2 p = ( vUv - 0.5 ) * uShade.y;
	float a = uShadeFlow.z, b = fract( a + 0.5 ), w = smoothstep( 0.25, 0.75, abs( 2.0 * a - 1.0 ) );
	float az = atan( uShadeSun.x, uShadeSun.z );
	float cloud = mix( cloudOver( p - uShadeFlow.xy * ( a - 0.5 ), az ), cloudOver( p - uShadeFlow.xy * ( b - 0.5 ), az ), w );
	gl_FragColor = vec4( uShade.z * smoothstep( 0.25, 0.85, cloud ), 0.0, 0.0, 1.0 );
}`;

const DEG = Math.PI / 180;

/** What the sky rig hands the photo with a preset: the photo, the wind, and the sky the haze and the shade follow. */
export interface PhotoSkyScene {
  readonly id: PhotoSkyId | null;
  /** The clouds' drift (degrees from +X toward +Z) and its speed aloft (m/s). */
  readonly windDeg: number;
  readonly windMs: number;
  readonly night: number;
  /** The clouds' shadows: their base (m), and the share of the pattern a deck leaves (0 under a closed one). */
  readonly baseM: number;
  readonly shade: number;
}

/** The atmosphere's lookup the haze starts from (the desktop dome's uniforms). */
export interface PhotoSkyAtmosphere {
  readonly skyView: THREE.Texture;
  readonly sun: THREE.Vector3;
  readonly viewH: number;
}

interface PhotoTextures {
  readonly id: PhotoSkyId;
  readonly half: boolean;
  readonly luma: THREE.WebGLRenderTarget;
  readonly chroma: THREE.WebGLRenderTarget;
  readonly low: THREE.WebGLRenderTarget;
}

function target(width: number, height: number, name: string, format: THREE.PixelFormat, type: THREE.TextureDataType, wrap: boolean): THREE.WebGLRenderTarget {
  const t = new THREE.WebGLRenderTarget(width, height, { depthBuffer: false, stencilBuffer: false, format, type, generateMipmaps: false });
  t.texture.name = name;
  t.texture.colorSpace = THREE.NoColorSpace;
  t.texture.minFilter = t.texture.magFilter = THREE.LinearFilter;
  t.texture.wrapS = wrap ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  return t;
}
const material = (name: string, fragmentShader: string, uniforms: Record<string, THREE.IUniform>): THREE.ShaderMaterial =>
  new THREE.ShaderMaterial({ name, vertexShader: QUAD_VERTEX, fragmentShader, uniforms, depthTest: false, depthWrite: false });
function disposePhoto(p: PhotoTextures | null): void {
  if (!p) return;
  p.luma.dispose(); p.chroma.dispose(); p.low.dispose();
}

/** The photo's pixels, decoded off the main thread where the browser can; an image element where it cannot. */
async function decodePhoto(url: string): Promise<ImageBitmap | HTMLImageElement> {
  if (typeof createImageBitmap === 'function') {
    const response = await fetch(url);
    if (!response.ok) throw new Error(`sky photo ${url}: HTTP ${response.status}`);
    const blob = await response.blob();
    try {
      return await createImageBitmap(blob, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
    } catch { /* an engine without these options: the image element below */ }
  }
  return new THREE.ImageLoader().loadAsync(url);
}

/**
 * The rig's photo: which one the preset wants, its textures, and the two maps cut from it. sky.ts owns one; post.ts calls
 * beforeSceneRender each frame (scene.userData.photoSky).
 */
export class PhotoSky {
  readonly uniforms = createPhotoSkyUniforms();
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene: THREE.Scene;
  private readonly half: () => boolean;
  /** Called when a photo lands after its preset was applied (or a lost context took it): the rig re-cuts the haze. */
  private readonly landed: () => void;
  private readonly quad = new FullScreenQuad();
  private wanted: PhotoSkyScene | null = null;
  private shown: PhotoTextures | null = null;
  /** A photo loaded ahead of its preset (a covered entry's). */
  private ahead: PhotoTextures | null = null;
  private job: { readonly id: PhotoSkyId; readonly done: Promise<void> } | null = null;
  private failedId: PhotoSkyId | null = null;
  private rendererInfo: THREE.WebGLRenderer['info'];
  private time = 0;
  /** The drift and the shade stand still (a capture's hold: tools/sky-hold.mjs). */
  frozen = false;
  /** Frames since the cloud shade was drawn (SHADE_EVERY counts frames at 60). */
  private sinceShade = Infinity;
  private readonly sunDir: THREE.Vector3;
  private hazeTarget: THREE.WebGLRenderTarget | null = null;
  private hazeMaterial: THREE.ShaderMaterial | null = null;
  private shadeTarget: THREE.WebGLRenderTarget | null = null;
  private shadeMaterial: THREE.ShaderMaterial | null = null;
  private readonly shadeRect = new THREE.Vector3(0, 0, SHADE_SPAN_M);

  constructor(renderer: THREE.WebGLRenderer, scene: THREE.Scene, sunDir: THREE.Vector3, half: () => boolean, landed: () => void) {
    this.renderer = renderer;
    this.scene = scene;
    this.sunDir = sunDir;
    this.half = half;
    this.landed = landed;
    this.rendererInfo = renderer.info;
  }

  /** The photo on the dome, null under a clear or a galaxy sky (and until a photo lands). */
  get current(): PhotoSkyId | null { return this.active ? this.shown!.id : null; }
  /** Whether a photo is on the dome (what the ranges' shade binder asks: horizonCloudShade.ts). */
  get active(): boolean { return (this.uniforms.uPhotoSky!.value as THREE.Vector4).w > 0.5; }
  /** How openly the sun shines through the photo: the lens flare and the sun shafts take this share (1 with no photo). */
  get sunOpen(): number {
    if (!this.active || !this.shown) return 1;
    const spec: PhotoSkySpec = PHOTO_SKIES[this.shown.id];
    return spec.open ?? (spec.disc ? 1 : 0);
  }
  /** True once the wanted photo shows, or cannot. */
  get settled(): boolean { return !this.wanted?.id || this.current === this.wanted.id || this.failedId === this.wanted.id; }

  /** Load a photo ahead of its preset. Never rejects: a photo that fails leaves the clear sky. */
  load(id: PhotoSkyId | null, waitMs = PHOTO_SKY_WAIT_MS): Promise<void> {
    if (!id || this.has(this.shown, id) || this.has(this.ahead, id)) return Promise.resolve();
    if (this.job?.id !== id) {
      const half = this.half();
      const job = { id, done: this.fetchPhoto(id, half).then(() => undefined, (error: unknown) => {
        this.failedId = id;
        console.warn('[sky] the photographed sky did not load; the clear sky stays:', error instanceof Error ? error.message : String(error));
      }).then(() => { if (this.job === job) this.job = null; }) };
      this.job = job;
    }
    return Promise.race([this.job.done, new Promise<void>((resolve) => { setTimeout(resolve, waitMs); })]);
  }
  /** Run work with the photo off the domes (the environment bakes share their materials). */
  without<Result>(work: () => Result): Result {
    const v = this.uniforms.uPhotoSky!.value as THREE.Vector4, on = v.w;
    v.w = 0;
    try { return work(); } finally { v.w = on; }
  }
  /** Resolves once the wanted photo shows, or cannot (a failed one is asked again by the next load, not here). */
  ready(): Promise<void> { return this.settled ? Promise.resolve() : this.load(this.wanted?.id ?? null); }

  private has(p: PhotoTextures | null, id: PhotoSkyId): boolean { return p?.id === id; }

  private async fetchPhoto(id: PhotoSkyId, half: boolean): Promise<void> {
    const blue = (PHOTO_SKIES[id] as PhotoSkySpec).blue ?? PHOTO_SKY_BLUE;
    const full = !half && this.renderer.capabilities.maxTextureSize >= 8192;
    const image = await decodePhoto(photoSkyUrl(id, !full));
    const source = new THREE.Texture(image as TexImageSource as HTMLImageElement);
    source.colorSpace = THREE.NoColorSpace;
    source.generateMipmaps = false;
    source.flipY = false;
    source.minFilter = source.magFilter = THREE.LinearFilter;
    source.needsUpdate = true;
    const { width, height } = image;
    const luma = target(width, height, `sky:${id}:luma`, THREE.RedFormat, THREE.UnsignedByteType, true);
    const chroma = target(width / 2, height / 2, `sky:${id}:chroma`, THREE.RGFormat, THREE.UnsignedByteType, true);
    const low = target(LOW_W, LOW_H, `sky:${id}:low`, THREE.RGBAFormat, THREE.UnsignedByteType, true);
    const split = material('photo-sky-split', SPLIT_FRAGMENT, { tSource: { value: source }, uPart: { value: 0 } });
    const small = material('photo-sky-low', LOW_FRAGMENT, {
      ...createPhotoSkyUniforms(), tPhotoY: { value: luma.texture }, tPhotoC: { value: chroma.texture },
    });
    try {
      this.draw(split, luma);
      split.uniforms.uPart!.value = 1;
      this.draw(split, chroma);
      (small.uniforms.uPhotoMelt!.value as THREE.Vector3).z = blue;
      this.draw(small, low);
    } finally {
      source.dispose(); split.dispose(); small.dispose();
      if ('close' in image) image.close();
    }
    const photo: PhotoTextures = { id, half: !full, luma, chroma, low };
    this.failedId = null;
    if (this.wanted?.id === id) {
      this.bind(photo);
      this.landed();
    } else {
      if (this.ahead !== this.shown) disposePhoto(this.ahead);
      this.ahead = photo;
    }
  }

  /** The preset's photo: shown at once when it is loaded, else when it lands; the clear sky meanwhile. */
  show(scene: PhotoSkyScene): void {
    this.wanted = scene;
    const loaded = scene.id === null ? null : this.has(this.shown, scene.id) ? this.shown : this.has(this.ahead, scene.id) ? this.ahead : null;
    if (loaded) this.bind(loaded);
    else (this.uniforms.uPhotoSky!.value as THREE.Vector4).w = 0;
    const reach = DRIFT_REACH * Math.min(1.4, Math.max(0.5, scene.windMs / DRIFT_WIND_MS));
    const flow = this.uniforms.uPhotoFlow!.value as THREE.Vector4;
    flow.x = Math.cos(scene.windDeg * DEG) * reach;
    flow.y = Math.sin(scene.windDeg * DEG) * reach;
    this.sinceShade = Infinity;
    if (!loaded && scene.id !== null) this.askLater(scene);
  }

  /** The photo nobody loaded ahead of its preset; a sealed Garage bay sees no sky and asks for none. */
  private askLater(scene: PhotoSkyScene): void {
    setTimeout(() => {
      if (this.wanted === scene && !this.scene.userData.lightEnclosed) void this.ready();
    }, UNASKED_LOAD_MS);
  }

  private bind(photo: PhotoTextures): void {
    if (this.shown !== photo) disposePhoto(this.shown);
    if (this.ahead === photo) this.ahead = null;
    this.shown = photo;
    const spec: PhotoSkySpec = PHOTO_SKIES[photo.id], u = this.uniforms;
    u.tPhotoY!.value = photo.luma.texture;
    u.tPhotoC!.value = photo.chroma.texture;
    (u.uPhotoSky!.value as THREE.Vector4).set(spec.sunAz / 360, spec.sunEl * DEG - Math.asin(Math.min(1, Math.max(0, this.sunDir.y))),
      PHOTO_SKY_GAIN * (spec.level ?? 1), 1);
    (u.uPhotoFlow!.value as THREE.Vector4).w = spec.disc ? 1 : 0;
    (u.uPhotoMelt!.value as THREE.Vector3).z = spec.blue ?? PHOTO_SKY_BLUE;
    this.sinceShade = Infinity;
  }

  /**
   * The atmosphere's sky-view lookup with the photo laid over its upper half: what the haze fades the far country toward.
   * The clear lookup itself while no photo shows.
   */
  hazeView(from: PhotoSkyAtmosphere): THREE.Texture {
    if (!this.active || !this.shown) return from.skyView;
    this.hazeTarget ??= target(ATMO_LUT_SIZES.skyView[0], ATMO_LUT_SIZES.skyView[1], 'sky:haze', THREE.RGBAFormat, THREE.HalfFloatType, false);
    this.hazeMaterial ??= material('photo-sky-haze', HAZE_FRAGMENT, {
      ...this.uniforms, tPhotoLow: { value: null }, uPhotoNight: { value: 0 }, tAtmoSky: { value: null }, uAtmoSun: { value: new THREE.Vector3(0, 1, 0) },
      uAtmoViewH: { value: ATMO_GROUND_KM + 0.05 }, uAtmoKnee: { value: new THREE.Vector3(1, 1, 1) }, uAtmoIntensity: { value: 1 },
    });
    const u = this.hazeMaterial.uniforms;
    u.tPhotoLow!.value = this.shown.low.texture;
    u.uPhotoNight!.value = this.wanted?.night ?? 0;
    u.tAtmoSky!.value = from.skyView;
    (u.uAtmoSun!.value as THREE.Vector3).copy(from.sun);
    u.uAtmoViewH!.value = from.viewH;
    this.draw(this.hazeMaterial, this.hazeTarget);
    return this.hazeTarget.texture;
  }

  /** Per frame, before the scene draws (post.ts): the drift, a late load, the cloud shade. */
  beforeSceneRender(dt: number): void {
    // a restored context lost the photo's targets with everything else the GPU alone held
    if (this.renderer.info !== this.rendererInfo) {
      this.rendererInfo = this.renderer.info;
      disposePhoto(this.shown); disposePhoto(this.ahead);
      this.shown = this.ahead = null;
      (this.uniforms.uPhotoSky!.value as THREE.Vector4).w = 0;
      this.landed();
      if (this.wanted?.id) this.askLater(this.wanted);
    }
    if (dt > 0 && !this.frozen) this.time += Math.min(dt, 0.25);
    (this.uniforms.uPhotoFlow!.value as THREE.Vector4).z = (this.time / DRIFT_PERIOD_S) % 1;
    this.updateShade();
  }

  /** The drift's clock at an authored instant (s): a film's frames depend on its timeline, never on when they rendered. */
  setTime(seconds: number): void {
    this.time = Math.max(0, seconds);
    this.sinceShade = Infinity;
  }

  private updateShade(): void {
    const shared = this.scene.userData.cloudShadeUniforms as CloudShadeUniforms | undefined;
    if (!shared) return;
    const wanted = this.wanted;
    if (!this.active || !this.shown || !wanted || !(wanted.shade > 0)) {
      if (shared.uCotCloudShade.value.w !== 0) publishCloudShade(shared, null, this.sunDir);
      return;
    }
    if (++this.sinceShade < cadenceFrames(SHADE_EVERY)) return;
    this.sinceShade = 0;
    this.shadeTarget ??= target(SHADE_SIZE, SHADE_SIZE, 'sky:cloud-shade', THREE.RedFormat, THREE.UnsignedByteType, false);
    this.shadeMaterial ??= material('photo-sky-shade', SHADE_FRAGMENT, {
      ...this.uniforms, tPhotoLow: { value: null }, uShade: { value: new THREE.Vector4() }, uShadeFlow: { value: new THREE.Vector4() },
      uShadeSun: { value: this.sunDir },
    });
    const spec: PhotoSkySpec = PHOTO_SKIES[this.shown.id];
    const u = this.shadeMaterial.uniforms, windM = wanted.windMs * SHADE_PERIOD_S;
    u.tPhotoLow!.value = this.shown.low.texture;
    (u.uShade!.value as THREE.Vector4).set(wanted.baseM, SHADE_SPAN_M, SHADE_CORE * wanted.shade * (spec.shade ?? 1), spec.sunEl * DEG);
    (u.uShadeFlow!.value as THREE.Vector4).set(Math.cos(wanted.windDeg * DEG) * windM, Math.sin(wanted.windDeg * DEG) * windM,
      (this.time / SHADE_PERIOD_S) % 1, 0);
    this.draw(this.shadeMaterial, this.shadeTarget);
    publishCloudShade(shared, { texture: this.shadeTarget.texture, rect: this.shadeRect, baseM: wanted.baseM }, this.sunDir);
  }

  /** The shared cloud-shade uniforms while the clouds cast shadows (the far country reads the same map: horizonCloudShade.ts). */
  get cloudShade(): CloudShadeUniforms | null {
    const shared = this.scene.userData.cloudShadeUniforms as CloudShadeUniforms | undefined;
    return shared && shared.uCotCloudShade.value.w > 0.5 ? shared : null;
  }

  private draw(pass: THREE.ShaderMaterial, into: THREE.WebGLRenderTarget): void {
    const r = this.renderer, previous = r.getRenderTarget(), face = r.getActiveCubeFace(), mip = r.getActiveMipmapLevel();
    const autoClear = r.autoClear, xr = r.xr.enabled, toneMapping = r.toneMapping;
    r.autoClear = false;
    r.xr.enabled = false;
    r.toneMapping = THREE.NoToneMapping;
    try {
      this.quad.material = pass;
      r.setRenderTarget(into);
      this.quad.render(r);
    } finally {
      r.setRenderTarget(previous, face, mip);
      r.autoClear = autoClear;
      r.xr.enabled = xr;
      r.toneMapping = toneMapping;
    }
  }
}
