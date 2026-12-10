/**
 * One-shot voices: every positioned or flat sample the engine fires.
 *
 * A world voice is placed in the listener frame (equal-power stereo pan),
 * attenuated by its cue's distance law and the battlefield's atmosphere,
 * darkened by air absorption and terrain occlusion, delayed by the speed of
 * sound, admitted (or culled) by the HDR window, and sent to the reverb in
 * proportion to distance. Instance caps, re-trigger cooldowns and a global
 * voice budget with priority stealing keep a 14v14 volley legible.
 */

import {
  airAbsorptionCutoffHz, clamp, dbToGain, distanceAttenuationDb, panFromRelative,
  propagationDelayS, toListenerFrame, ATMOSPHERES,
  type AtmosphereProfile, type ListenerFrame, type RelativePosition,
} from './audioMath.ts';
import { cueProfile, type BusId, type CueProfile, type CueSpace } from './soundCues.ts';
import type { AssetLibrary } from './assetLibrary.ts';
import { WORLD_BUSES, type Mixer } from './mixer.ts';
import { OWN_HIT_FOCUS } from './mixPolicy.ts';

export interface PlayOptions {
  x?: number;
  y?: number;
  z?: number;
  gainDb?: number;
  rate?: number;
  delayS?: number;
  bus?: BusId;
  space?: CueSpace;
  loudDb?: number;
  priority?: number;
  /** Apply the speed-of-sound delay (world voices; default true). */
  propagate?: boolean;
  lowpassHz?: number;
  send?: number;
  offsetS?: number;
  /** Cut the voice after this long (with a short fade; a loop fades over its last 0.4 s). */
  maxDurS?: number;
  /** (276) A state toggle's settled sound (toggleSettle.ts debounces it): it never waits on its id's cooldown. */
  toggle?: boolean;
  /** (276) A one-shot's fade in (s): a grain started inside a recording (`offsetS`) rises instead of clicking on. */
  fadeInS?: number;
  pan?: number;
  /** Whether this voice may raise the HDR window (default: world buses + own). */
  drivesWindow?: boolean;
  /** The listener's own hit: carried by the gentler OWN_HIT_FOCUS law and protected from culling. */
  focus?: boolean;
  /** Play this exact buffer instead of picking a variant. */
  buffer?: AudioBuffer;
  /** Loop the asset between its manifest loop points until stopped. */
  loop?: boolean;
}

export interface ActiveVoice {
  readonly id: string;
  readonly start: number;
  end: number;
  readonly priority: number;
  readonly source: AudioBufferSourceNode;
  readonly gain: GainNode;
  readonly output: GainNode;
  dead: boolean;
}

/** One started voice: asset, start time, linear gain, rate, distance (m) and bus. */
interface SfxLogEntry {
  seq: number;
  n: string;
  t: number;
  g: number;
  r: number;
  d: number;
  b: BusId;
}

interface VoicePoolOptions {
  mixer: Mixer;
  library: AssetLibrary;
  random: () => number;
  budget: number;
  reverb: boolean;
}

export interface VoicePool {
  play(id: string, options?: PlayOptions): ActiveVoice | null;
  setListener(frame: ListenerFrame): void;
  setAtmosphere(atmosphere: AtmosphereProfile): void;
  /** 0 (clear) .. 1 (fully behind terrain) for a world position. */
  setOcclusionProbe(probe: ((x: number, y: number, z: number) => number) | null): void;
  stop(filter: (voice: ActiveVoice) => boolean, fadeS?: number): void;
  /** (276) Fades one voice out from `atS` (audio clock; now if earlier) over `fadeS`: a held layer's scheduled end. */
  releaseAt(voice: ActiveVoice, atS: number, fadeS?: number): void;
  prune(now: number): void;
  readonly active: readonly ActiveVoice[];
  readonly log: readonly SfxLogEntry[];
  /** (sfx-coverage-283) the last asks the pool turned down and why: a receipt names a silent moment's cause */
  readonly refused: readonly { n: string; why: string; t: number }[];
  readonly culled: number;
}

export function createVoicePool({ mixer, library, random, budget, reverb }: VoicePoolOptions): VoicePool {
  const ctx = mixer.ctx;
  const voices: ActiveVoice[] = [];
  const lastStart = new Map<string, number>();
  const log: SfxLogEntry[] = [];
  const refused: { n: string; why: string; t: number }[] = [];
  let seq = 0;
  let culled = 0;
  const refuse = (id: string, why: string, cull = true): null => {
    if (cull) culled++;
    refused.push({ n: id, why, t: +ctx.currentTime.toFixed(3) });
    if (refused.length > 128) refused.shift();
    return null;
  };
  const frame: ListenerFrame = { x: 0, y: 0, z: 0, fx: 0, fz: 1 };
  const rel: RelativePosition = { right: 0, up: 0, ahead: 0, distance: 0 };
  let atmosphere: AtmosphereProfile = ATMOSPHERES.earth;
  let occlusion: ((x: number, y: number, z: number) => number) | null = null;

  function release(voice: ActiveVoice, at: number, fadeS: number): void {
    if (voice.dead) return;
    voice.dead = true;
    try {
      voice.output.gain.cancelScheduledValues(at);
      voice.output.gain.setValueAtTime(voice.output.gain.value, at);
      voice.output.gain.linearRampToValueAtTime(0, at + fadeS);
      voice.source.stop(at + fadeS + 0.01);
    } catch { /* already stopped */ }
  }

  function prune(now: number): void {
    for (let i = voices.length - 1; i >= 0; i--) {
      const voice = voices[i];
      if (voice.dead || voice.end <= now) {
        voices.splice(i, 1);
      }
    }
  }

  function makeRoom(id: string, profile: CueProfile, priority: number, now: number): boolean {
    let same = 0;
    let oldestSame: ActiveVoice | null = null;
    for (const voice of voices) {
      if (voice.dead || voice.id !== id) continue;
      same++;
      if (!oldestSame || voice.start < oldestSame.start) oldestSame = voice;
    }
    if (same >= profile.maxInstances && oldestSame) release(oldestSame, now, 0.02);
    prune(now);
    if (voices.length < budget) return true;
    let victim: ActiveVoice | null = null;
    for (const voice of voices) {
      // Loops (beds, fires) are few and restart audibly: steal one-shots only.
      if (voice.end === Infinity || voice.priority > priority) continue;
      if (!victim || voice.priority < victim.priority || (voice.priority === victim.priority && voice.start < victim.start)) victim = voice;
    }
    if (!victim) return false;
    release(victim, now, 0.025);
    prune(now);
    return true;
  }

  function play(id: string, options: PlayOptions = {}): ActiveVoice | null {
    const record = library.record(id);
    if (!record && !options.buffer) return refuse(id, 'unknown', false);
    const cue = cueProfile(id, record?.g ?? 'impacts');
    const base = options.focus
      ? { ...cue, refM: cue.refM * OWN_HIT_FOCUS.refScale, rolloff: Math.min(cue.rolloff, OWN_HIT_FOCUS.maxRolloff), maxM: Math.max(cue.maxM, OWN_HIT_FOCUS.minRangeM), priority: Math.max(cue.priority, OWN_HIT_FOCUS.priority) }
      : cue;
    const bus = options.bus ?? base.bus;
    const space = options.space ?? base.space;
    const priority = options.priority ?? base.priority;
    const now = ctx.currentTime;
    const previous = lastStart.get(id);
    if (!options.toggle && previous != null && now - previous < base.cooldownS) return refuse(id, 'cooldown', false);
    const buffer = options.buffer ?? library.pick(id, random);
    if (!buffer) return refuse(id, 'undecoded', false);

    let levelDb = base.gainDb + (options.gainDb ?? 0);
    let delay = Math.max(0, options.delayS ?? 0);
    let cutoff = options.lowpassHz ?? 22000;
    let pan = options.pan ?? 0;
    let distance = 0;
    let send = options.send ?? base.send;
    if (space === 'world' && options.x != null && options.z != null) {
      // A non-finite emitter (a NaN pose upstream) would carry NaN into the AudioParams below, which throw.
      if (!Number.isFinite(options.x) || !Number.isFinite(options.z) || (options.y != null && !Number.isFinite(options.y))) return refuse(id, 'pose');
      toListenerFrame(frame, options.x, options.y ?? frame.y, options.z, rel);
      distance = rel.distance;
      if (distance > base.maxM) return refuse(id, 'range');
      const attenuation = distanceAttenuationDb(distance, base.refM, base.rolloff) + atmosphere.transmissionDb;
      levelDb += attenuation;
      const occluded = occlusion ? occlusion(options.x, options.y ?? frame.y, options.z) : 0;
      if (occluded > 0) {
        levelDb -= 9 * occluded;
        cutoff = Math.min(cutoff, 20000 * Math.pow(0.06, occluded));
      }
      if (levelDb < -72) return refuse(id, 'quiet');
      const loud = (options.loudDb ?? base.loudDb) + (options.gainDb ?? 0) + attenuation - 9 * occluded;
      const hdrBus = WORLD_BUSES.has(bus) || bus === 'own' || bus === 'ownCombat';
      if (hdrBus) {
        // The HDR window trims what falls well below the loudest recent event; the loudest plays in full.
        const trim = mixer.admit(loud, priority, options.drivesWindow ?? true);
        if (trim == null) return refuse(id, 'hdr');
        levelDb += trim;
      }
      if (options.propagate !== false) delay += propagationDelayS(distance, atmosphere);
      cutoff = Math.min(cutoff, airAbsorptionCutoffHz(distance, atmosphere, base.absorb));
      pan = panFromRelative(rel, 0.92);
      send = clamp(send * (1 + distance / 180), 0, 0.95);
    } else if (bus === 'own' || bus === 'ownCombat') {
      const trim = mixer.admit((options.loudDb ?? base.loudDb) + (options.gainDb ?? 0), priority, options.drivesWindow ?? true);
      if (trim != null) levelDb += trim;
    }
    const [lo, hi] = base.pitch;
    const rate = (options.rate ?? 1) * (lo + (hi - lo) * random());
    // AudioParam setters throw on NaN/Infinity: drop the cue rather than the frame.
    if (!Number.isFinite(levelDb) || !Number.isFinite(delay) || !Number.isFinite(cutoff) || !Number.isFinite(pan) || !Number.isFinite(send) || !Number.isFinite(rate) || rate <= 0) return refuse(id, 'nan');
    if (!makeRoom(id, base, priority, now)) return refuse(id, 'budget');

    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.playbackRate.value = rate;
    const gain = ctx.createGain();
    gain.gain.value = dbToGain(levelDb);
    const output = ctx.createGain();
    source.connect(gain);
    let tail: AudioNode = gain;
    if (cutoff < 20000) {
      const lowpass = ctx.createBiquadFilter();
      lowpass.type = 'lowpass';
      lowpass.frequency.value = clamp(cutoff, 80, 20000);
      lowpass.Q.value = 0.5;
      tail.connect(lowpass);
      tail = lowpass;
    }
    if (pan !== 0 && typeof ctx.createStereoPanner === 'function') {
      const panner = ctx.createStereoPanner();
      panner.pan.value = clamp(pan, -1, 1);
      tail.connect(panner);
      tail = panner;
    }
    tail.connect(output);
    output.connect(mixer.input(bus));
    if (reverb && send > 0.01) {
      const sendGain = ctx.createGain();
      sendGain.gain.value = send;
      output.connect(sendGain);
      sendGain.connect(mixer.reverbSend(bus));
    }
    const when = now + 0.004 + delay;
    let offset = clamp(Number.isFinite(options.offsetS) ? options.offsetS as number : 0, 0, Math.max(0, buffer.duration - 0.01));
    let end: number;
    if (options.loop) {
      const loop = record?.l;
      source.loop = true;
      if (loop) {
        source.loopStart = loop[0];
        source.loopEnd = Math.min(loop[1], buffer.duration);
      }
      const lo0 = loop ? loop[0] : 0;
      const span = (loop ? Math.min(loop[1], buffer.duration) : buffer.duration) - lo0;
      offset = lo0 + random() * Math.max(0.01, span);
      // Fade in so a loop never starts on a click.
      output.gain.setValueAtTime(0, when);
      output.gain.linearRampToValueAtTime(1, when + 0.25);
      source.start(when, offset);
      end = Infinity;
      // A loop with a length (the critical-damage heartbeat) fades out at its end instead of waiting for a stop.
      if (options.maxDurS != null) {
        const dur = Math.max(0.5, options.maxDurS);
        output.gain.setValueAtTime(1, when + dur - 0.4);
        output.gain.linearRampToValueAtTime(0, when + dur);
        source.stop(when + dur + 0.02);
        end = when + dur + 0.05;
      }
    } else {
      const playable = (buffer.duration - offset) / rate;
      const dur = options.maxDurS != null ? Math.min(playable, options.maxDurS) : playable;
      source.start(when, offset);
      const fadeInS = Number.isFinite(options.fadeInS) ? Math.min(Math.max(0, options.fadeInS as number), dur / 2) : 0;
      if (fadeInS > 0) {
        output.gain.setValueAtTime(0, when);
        output.gain.linearRampToValueAtTime(1, when + fadeInS);
      }
      if (options.maxDurS != null && options.maxDurS < playable) {
        output.gain.setValueAtTime(1, when + Math.max(0, dur - 0.06));
        output.gain.linearRampToValueAtTime(0, when + dur);
        source.stop(when + dur + 0.02);
      }
      end = when + dur + 0.05;
    }
    const voice: ActiveVoice = { id, start: when, end, priority, source, gain, output, dead: false };
    source.onended = () => {
      voice.dead = true;
      try { output.disconnect(); } catch { /* detached */ }
    };
    voices.push(voice);
    lastStart.set(id, now);
    library.touch(id);
    log.push({ seq: ++seq, n: id, t: +when.toFixed(3), g: +dbToGain(levelDb).toFixed(4), r: +rate.toFixed(3), d: +distance.toFixed(1), b: bus });
    if (log.length > 256) log.shift();
    return voice;
  }

  return {
    play,
    setListener(next) {
      frame.x = next.x; frame.y = next.y; frame.z = next.z;
      frame.fx = next.fx; frame.fz = next.fz;
    },
    setAtmosphere(next) { atmosphere = next; },
    setOcclusionProbe(probe) { occlusion = probe; },
    stop(filter, fadeS = 0.05) {
      const now = ctx.currentTime;
      for (const voice of voices) if (!voice.dead && filter(voice)) release(voice, now, fadeS);
      prune(now);
    },
    releaseAt(voice, atS, fadeS = 0.05) {
      release(voice, Math.max(ctx.currentTime, atS), fadeS);
    },
    prune,
    get active() { return voices; },
    get log() { return log; },
    get refused() { return refused; },
    get culled() { return culled; },
  };
}
