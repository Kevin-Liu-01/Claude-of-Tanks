/**
 * photoSky.ts — the photographed skies (288): the visible sky and its clouds are one CC0 panorama (Poly Haven's "pure
 * skies", docs/ATTRIBUTION.md), drawn by the atmosphere dome (sky.ts) in place of its clear sky and of the marched clouds.
 *
 * The physically based atmosphere (atmosphere.ts) still owns the light, the haze and the environment bake; the photo takes
 * its level from it. A texture holds the upper hemisphere, equirectangular (u the azimuth, v the elevation 0..90), as
 * (r / (r + PHOTO_SKY_SHOULDER))^(1/2.2) with r the radiance over the photo's own anti-sun horizon, so a gain of the
 * atmosphere's anti-sun horizon puts the photo's horizon at the haze's level. The photo turns until its sun stands at the
 * map's azimuth, and is pulled in elevation around the sun alone (PHOTO_SKY_SUN_PULL) until it stands at the map's height:
 * the horizon's clouds keep their shapes. The clouds drift by a two-phase flow along the wind, the sun's surroundings held.
 */
import * as THREE from 'three';

/** One photo: where its sun stands (degrees; azimuth along +u), whether the sun's disc shows in it, and its brightness over the common level. */
export interface PhotoSkySpec { readonly sunEl: number; readonly sunAz: number; readonly disc: boolean; readonly level?: number }

export const PHOTO_SKIES = {
  aristea_wreck: { sunEl: 47.3, sunAz: 225.2, disc: false },
  belfast_sunset: { sunEl: 2.6, sunAz: 216.4, disc: false },
  citrus_orchard: { sunEl: 7.6, sunAz: 254.4, disc: false },
  citrus_orchard_road: { sunEl: 3.3, sunAz: 208.7, disc: false },
  evening_road_01: { sunEl: 9.3, sunAz: 218.9, disc: false },
  farm_field: { sunEl: 50.8, sunAz: 216.7, disc: false },
  kloofendal_38d_partly_cloudy: { sunEl: 37.8, sunAz: 216.0, disc: true },
  kloofendal_48d_partly_cloudy: { sunEl: 48.0, sunAz: 214.3, disc: true },
  kloofendal_overcast: { sunEl: 23.0, sunAz: 209.4, disc: false },
  kloppenheim_03: { sunEl: 58.5, sunAz: 216.0, disc: true },
  kloppenheim_06: { sunEl: 4.8, sunAz: 220.6, disc: false },
  kloppenheim_07: { sunEl: 38.1, sunAz: 215.7, disc: false },
  mud_road: { sunEl: 61.4, sunAz: 91.9, disc: false },
  overcast_soil: { sunEl: 34.6, sunAz: 168.2, disc: false },
  qwantani_sunset: { sunEl: 6.2, sunAz: 216.0, disc: true },
  rocky_ridge: { sunEl: 5.8, sunAz: 230.1, disc: true },
  rustig_koppie: { sunEl: 28.3, sunAz: 215.0, disc: true },
  scythian_tombs: { sunEl: 13.2, sunAz: 215.7, disc: false },
  snow_field: { sunEl: 16.7, sunAz: 223.4, disc: false },
  snow_field_2: { sunEl: 6.9, sunAz: 220.6, disc: false },
  sunflowers: { sunEl: 43.1, sunAz: 216.0, disc: true },
  wasteland_clouds: { sunEl: 7.6, sunAz: 216.0, disc: false },
  grasslands_sunset: { sunEl: 4, sunAz: 215.5, disc: false },
  umhlanga_sunrise: { sunEl: 5.4, sunAz: 231.5, disc: false },
  klippad_dawn_2: { sunEl: 4, sunAz: 215.5, disc: false },
  minedump_flats: { sunEl: 4, sunAz: 217.4, disc: false },
  industrial_sunset: { sunEl: 4.0, sunAz: 216.4, disc: false },
  clarens_midday: { sunEl: 26.9, sunAz: 216.0, disc: false },
  ingwe_beach_sunny: { sunEl: 67.3, sunAz: 216.0, disc: false },
  rural_landscape: { sunEl: 4.4, sunAz: 215.7, disc: false },
  waterkloof_farm: { sunEl: 35.3, sunAz: 216.0, disc: true, level: 1.4 },
  ystervarkpunt_rocky_beach: { sunEl: 56.8, sunAz: 216.4, disc: true },
  quarry_cloudy: { sunEl: 56.8, sunAz: 267.7, disc: false, level: 0.68 },
} as const satisfies Record<string, PhotoSkySpec>;
export type PhotoSkyId = keyof typeof PHOTO_SKIES;
export const isPhotoSkyId = (id: unknown): id is PhotoSkyId => typeof id === 'string' && Object.hasOwn(PHOTO_SKIES, id);

/** The encoding's shoulder (the encoder writes the same). */
export const PHOTO_SKY_SHOULDER = 3;
/** Half width (radians) of the elevation pull around the sun. */
export const PHOTO_SKY_SUN_PULL = 0.62;

export function createPhotoSkyUniforms(): Record<string, THREE.IUniform> {
  return {
    tPhotoSky: { value: null },
    // the photo's sun azimuth over its width (0..1), the pull in elevation at the sun (rad), the gain, on (0 / 1)
    uPhotoSky: { value: new THREE.Vector4(0, 0, 1, 0) },
    // the wind along the dome's xz, the flow's phase time (s), whether the game draws the disc over the photo
    uPhotoFlow: { value: new THREE.Vector4(1, 0, 0, 1) },
    // the horizon's melt into the haze: its scale height (sin of the elevation) and its share at the horizon
    uPhotoMelt: { value: new THREE.Vector2(0.06, 0.92) },
  };
}

export const PHOTO_SKY_GLSL = /* glsl */`
uniform sampler2D tPhotoSky;
uniform vec4 uPhotoSky;
uniform vec4 uPhotoFlow;
uniform vec2 uPhotoMelt;
vec3 photoTexel( vec2 uv ) {
	// Catmull-Rom in five reads: a photo texel spans several screen pixels in a sight, and bilinear shows its grid
	vec2 size = vec2( textureSize( tPhotoSky, 0 ) );
	vec2 p = uv * size, c = floor( p - 0.5 ) + 0.5, f = p - c;
	vec2 w0 = f * ( -0.5 + f * ( 1.0 - 0.5 * f ) ), w1 = 1.0 + f * f * ( -2.5 + 1.5 * f );
	vec2 w2 = f * ( 0.5 + f * ( 2.0 - 1.5 * f ) ), w3 = f * f * ( -0.5 + 0.5 * f ), w12 = w1 + w2;
	vec2 a = ( c - 1.0 ) / size, b = ( c + w2 / w12 ) / size, d = ( c + 2.0 ) / size;
	vec3 s = textureLod( tPhotoSky, vec2( b.x, a.y ), 0.0 ).rgb * ( w12.x * w0.y )
		+ textureLod( tPhotoSky, vec2( a.x, b.y ), 0.0 ).rgb * ( w0.x * w12.y )
		+ textureLod( tPhotoSky, b, 0.0 ).rgb * ( w12.x * w12.y )
		+ textureLod( tPhotoSky, vec2( d.x, b.y ), 0.0 ).rgb * ( w3.x * w12.y )
		+ textureLod( tPhotoSky, vec2( b.x, d.y ), 0.0 ).rgb * ( w12.x * w3.y );
	float w = w12.x * w0.y + w0.x * w12.y + w12.x * w12.y + w3.x * w12.y + w12.x * w3.y;
	return pow( clamp( s / w, 0.0, 0.992 ), vec3( 2.2 ) );
}
vec3 photoAt( vec3 d, vec3 sun ) {
	float el = asin( clamp( d.y, 0.0, 1.0 ) );
	float away = acos( clamp( dot( d, sun ), -1.0, 1.0 ) ) / ${PHOTO_SKY_SUN_PULL.toFixed(3)};
	el = clamp( el + uPhotoSky.y * exp( -0.5 * away * away ) * min( el / asin( clamp( sun.y, 0.02, 1.0 ) ), 1.0 ), 0.0, 1.5706 );
	// the game's azimuth grows to the viewer's left, a panorama's u to the right
	float turn = ( atan( d.x, d.z ) - atan( sun.x, sun.z ) ) / 6.2831853;
	return photoTexel( vec2( fract( uPhotoSky.x - turn ), el / 1.5707963 ) );
}
vec3 photoSky( vec3 d, vec3 sun ) {
	d = normalize( vec3( d.x, max( d.y, 0.0 ), d.z ) );
	// two phases of one displacement along the wind, each fading out before it jumps back; the sun's own surroundings stay
	const float PERIOD = 150.0;
	float hold = 1.0 - exp( -3.0 * ( 1.0 - dot( d, sun ) ) );
	float a = fract( uPhotoFlow.z / PERIOD ), b = fract( a + 0.5 );
	vec3 drift = vec3( uPhotoFlow.x, 0.0, uPhotoFlow.y ) * ( 0.045 * hold * ( 0.25 + d.y ) );
	vec3 v = mix( photoAt( normalize( d - drift * ( a - 0.5 ) ), sun ), photoAt( normalize( d - drift * ( b - 0.5 ) ), sun ),
		smoothstep( 0.25, 0.75, abs( 2.0 * a - 1.0 ) ) );
	return v * ${PHOTO_SKY_SHOULDER.toFixed(1)} / ( 1.0 - v );
}
`;

const DEG = Math.PI / 180;
/** Loads and binds the photo a preset names; the dome draws its clear sky until the texture is up. */
export class PhotoSky {
  readonly uniforms = createPhotoSkyUniforms();
  private id: PhotoSkyId | null = null;
  private readonly textures = new Map<PhotoSkyId, Promise<THREE.Texture>>();
  get current(): PhotoSkyId | null { return this.id; }
  get level(): number { return (this.id && (PHOTO_SKIES[this.id] as PhotoSkySpec).level) || 1; }
  load(id: PhotoSkyId): Promise<THREE.Texture> {
    let job = this.textures.get(id);
    if (!job) {
      job = new THREE.TextureLoader().loadAsync(`/textures/sky/${id}.webp`).then((t) => {
        t.colorSpace = THREE.NoColorSpace;
        t.generateMipmaps = false;
        t.minFilter = t.magFilter = THREE.LinearFilter;
        t.wrapS = THREE.RepeatWrapping;
        t.wrapT = THREE.ClampToEdgeWrapping;
        t.needsUpdate = true;
        return t;
      });
      this.textures.set(id, job);
      job.catch(() => { this.textures.delete(id); });
    }
    return job;
  }
  async show(id: PhotoSkyId | null, sunDir: THREE.Vector3): Promise<void> {
    this.id = id;
    const u = this.uniforms, k = u.uPhotoSky!.value as THREE.Vector4;
    if (!id) { k.w = 0; return; }
    const texture = await this.load(id);
    if (this.id !== id) return;
    const spec = PHOTO_SKIES[id];
    u.tPhotoSky!.value = texture;
    k.set(spec.sunAz / 360, spec.sunEl * DEG - Math.asin(Math.min(1, Math.max(0, sunDir.y))), k.z, 1);
    (u.uPhotoFlow!.value as THREE.Vector4).w = spec.disc ? 1 : 0;
  }
}
